import {
  ErrorResponseSchema,
  LoginResponseSchema,
  MESSAGE_VERSION,
  TRACKER_RESPONSE_TIMEOUT_S,
  TrackerCommandRecordSchema,
  TrackerCommandSchema,
  type DeviceStatusValue,
  type TrackerState,
} from "@solar/contracts";
import argon2 from "argon2";
import type { FastifyBaseLogger } from "fastify";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createMessageHandler } from "../../mqtt/handlers";
import { buildServer } from "../../server";
import type { AuthRepository, UserRow } from "../auth/repository";
import { createAuthService } from "../auth/service";
import { deviceAcl } from "../enrollment/broker";
import type { TrackerCommandRow, TrackerRepository, TrackerSiteRef } from "./repository";
import { createTrackerService } from "./service";
import { createTrackerStateStore } from "./states";

const START = new Date("2026-11-27T10:00:00Z");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE: TrackerSiteRef = { id: id(1), code: "SITE01" };
const OPERATOR = { id: id(10), name: "Exploitant" };
const at = (seconds: number) => new Date(START.getTime() + seconds * 1000);

/** Dépôt en mémoire qui reproduit les conditions SQL du dépôt réel. */
function fakeRepository(deviceStatus: DeviceStatusValue | null) {
  const rows: TrackerCommandRow[] = [];
  let counter = 1000;
  const repository: TrackerRepository = {
    findSite: async (siteId) => (siteId === SITE.id ? SITE : null),
    findSiteByCode: async (code) => (code === SITE.code ? SITE : null),
    findDeviceStatus: async () => deviceStatus,
    insert: async (command) => {
      const row: TrackerCommandRow = {
        id: id(counter++),
        ...command,
        status: "sent",
        createdAt: at(rows.length),
        respondedAt: null,
        authorName: OPERATOR.name,
      };
      rows.push(row);
      return row;
    },
    findLatest: async (siteId) =>
      rows
        .filter((r) => r.siteId === siteId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null,
    confirm: async (commandId, respondedAt) => {
      const row = rows.find((r) => r.id === commandId);
      if (!row || row.status === "applied") return false;
      row.status = "applied";
      row.respondedAt = respondedAt;
      return true;
    },
    markNoResponse: async (before) => {
      const expired = rows.filter((r) => r.status === "sent" && r.createdAt < before);
      for (const row of expired) row.status = "no_response";
      return expired.length;
    },
  };
  return { repository, rows };
}

let USERS: UserRow[];
beforeAll(async () => {
  const passwordHash = await argon2.hash("secret", { type: argon2.argon2id });
  USERS = [
    { ...OPERATOR, email: "operator@demo.local", role: "operator", passwordHash, createdAt: START },
    {
      id: id(11),
      email: "viewer@demo.local",
      name: "Lecteur",
      role: "viewer",
      passwordHash,
      createdAt: START,
    },
  ];
});

async function setup(deviceStatus: DeviceStatusValue | null = "online") {
  const fake = fakeRepository(deviceStatus);
  const published: Array<{ topic: string; message: unknown; options: unknown }> = [];
  const states = createTrackerStateStore();
  const service = createTrackerService(fake.repository, states, async (topic, message, options) => {
    published.push({ topic, message, options });
  });
  const auth: AuthRepository = {
    findUserByEmail: async (email) => USERS.find((u) => u.email === email) ?? null,
    findUserById: async (userId) => USERS.find((u) => u.id === userId) ?? null,
  };
  const app = buildServer({
    config: { LOG_LEVEL: "silent", NODE_ENV: "test" },
    checkDatabase: async () => true,
    auth: { service: createAuthService(auth), jwtSecret: "x".repeat(32) },
    tracker: service,
  });
  const token = async (role: "operator" | "viewer") => {
    const response = await app.inject({
      method: "POST",
      url: "/v1/auth/login",
      payload: { email: `${role}@demo.local`, password: "secret" },
    });
    return { authorization: `Bearer ${LoginResponseSchema.parse(response.json()).token}` };
  };
  const ctx = {
    ...fake,
    app,
    service,
    states,
    published,
    operator: await token("operator"),
    viewer: await token("viewer"),
  };
  const post = (
    payload: Record<string, unknown>,
    headers: Record<string, string> = ctx.operator,
    siteId = SITE.id,
  ) =>
    app.inject({ method: "POST", url: `/v1/sites/${siteId}/tracker-commands`, headers, payload });
  return { ...ctx, post };
}

const code = (response: { json: () => unknown }) =>
  ErrorResponseSchema.parse(response.json()).error.code;

const state = (commandId: string | null, overrides: Partial<TrackerState> = {}): TrackerState => ({
  v: MESSAGE_VERSION,
  commandId,
  mode: "stow",
  angle: 0,
  timestamp: at(2).toISOString(),
  ...overrides,
});

describe("POST /v1/sites/{id}/tracker-commands (#59)", () => {
  it("enregistre la commande (sent), la publie en retained et répond 202", async () => {
    const ctx = await setup();
    const response = await ctx.post({ mode: "stow" });
    expect(response.statusCode).toBe(202);
    const record = TrackerCommandRecordSchema.parse(response.json());
    expect(record).toMatchObject({ mode: "stow", status: "sent", author: OPERATOR });

    expect(ctx.published).toHaveLength(1);
    const [message] = ctx.published;
    expect(message?.topic).toBe("solar/SITE01/tracker/command");
    expect(message?.options).toEqual({ qos: 1, retain: true });
    expect(TrackerCommandSchema.parse(message?.message)).toMatchObject({
      id: record.id,
      mode: "stow",
    });
  });

  it("401 sans jeton, 403 pour un lecteur", async () => {
    const ctx = await setup();
    const anonymous = await ctx.post({ mode: "stow" }, {});
    expect(anonymous.statusCode).toBe(401);
    const viewer = await ctx.post({ mode: "stow" }, ctx.viewer);
    expect(viewer.statusCode).toBe(403);
    expect(code(viewer)).toBe("FORBIDDEN");
    expect(ctx.published).toHaveLength(0);
  });

  it("422 sur un mode inconnu", async () => {
    const ctx = await setup();
    const response = await ctx.post({ mode: "automatic" });
    expect(response.statusCode).toBe(422);
    expect(code(response)).toBe("INVALID_REQUEST");
  });

  it("404 si le site n'existe pas", async () => {
    const ctx = await setup();
    const response = await ctx.post({ mode: "stow" }, ctx.operator, id(99));
    expect(response.statusCode).toBe(404);
    expect(code(response)).toBe("NOT_FOUND");
  });

  it("409 DEVICE_OFFLINE si l'objet est hors ligne, sans rien publier", async () => {
    const ctx = await setup("offline");
    const response = await ctx.post({ mode: "stow" });
    expect(response.statusCode).toBe(409);
    expect(code(response)).toBe("DEVICE_OFFLINE");
    expect(ErrorResponseSchema.parse(response.json()).error.message).toMatch(/orientation/);
    expect(ctx.rows).toHaveLength(0);
    expect(ctx.published).toHaveLength(0);
  });
});

describe("confirmation par l'objet (diagramme 5.5)", () => {
  it("la position de sécurité est confirmée par un état stow à 0° portant son identifiant", async () => {
    const ctx = await setup();
    const { id: commandId } = TrackerCommandRecordSchema.parse(
      (await ctx.post({ mode: "stow" })).json(),
    );
    await ctx.service.recordState("SITE01", state(commandId), at(3));
    expect(ctx.rows[0]).toMatchObject({ status: "applied", respondedAt: at(3) });
    expect((await ctx.service.view(SITE.id, SITE.code)).trackerState).toMatchObject({
      mode: "stow",
      angle: 0,
    });
  });

  it("ne confirme pas un état qui n'est pas à plat, d'un autre mode ou d'une autre commande", async () => {
    const ctx = await setup();
    const { id: commandId } = TrackerCommandRecordSchema.parse(
      (await ctx.post({ mode: "stow" })).json(),
    );
    await ctx.service.recordState("SITE01", state(commandId, { angle: 12 }), at(2));
    await ctx.service.recordState("SITE01", state(commandId, { mode: "tracking" }), at(2));
    await ctx.service.recordState("SITE01", state(id(5000)), at(2));
    await ctx.service.recordState("SITE01", state(null), at(2));
    await ctx.service.recordState("OTHER1", state(commandId), at(2));
    expect(ctx.rows[0]?.status).toBe("sent");
    // L'état reçu reste l'état courant, même sans confirmation.
    expect(ctx.states.get("SITE01")).toMatchObject({ commandId: null });
  });

  it("le suivi du soleil est confirmé quel que soit l'angle", async () => {
    const ctx = await setup();
    const { id: commandId } = TrackerCommandRecordSchema.parse(
      (await ctx.post({ mode: "tracking" })).json(),
    );
    await ctx.service.recordState(
      "SITE01",
      state(commandId, { mode: "tracking", angle: -35 }),
      at(1),
    );
    expect(ctx.rows[0]?.status).toBe("applied");
  });

  it("seule la commande en vigueur peut être confirmée", async () => {
    const ctx = await setup();
    const first = TrackerCommandRecordSchema.parse((await ctx.post({ mode: "stow" })).json());
    await ctx.post({ mode: "tracking" });
    await ctx.service.recordState("SITE01", state(first.id), at(3));
    expect(ctx.rows.map((r) => r.status)).toEqual(["sent", "sent"]);
  });

  it("sans réponse après le délai : no_response, puis confirmation tardive", async () => {
    const ctx = await setup();
    const { id: commandId } = TrackerCommandRecordSchema.parse(
      (await ctx.post({ mode: "stow" })).json(),
    );
    expect(await ctx.service.checkResponseTimeouts(at(TRACKER_RESPONSE_TIMEOUT_S - 1))).toBe(0);
    expect(await ctx.service.checkResponseTimeouts(at(TRACKER_RESPONSE_TIMEOUT_S + 1))).toBe(1);
    expect(ctx.rows[0]?.status).toBe("no_response");

    await ctx.service.recordState("SITE01", state(commandId), at(60));
    expect(ctx.rows[0]?.status).toBe("applied");
    const view = await ctx.service.view(SITE.id, SITE.code);
    expect(view.currentTrackerCommand).toMatchObject({ id: commandId, status: "applied" });
  });

  it("view : ni commande ni état tant que rien n'a été envoyé ni reçu", async () => {
    const ctx = await setup();
    expect(await ctx.service.view(SITE.id, SITE.code)).toEqual({
      currentTrackerCommand: null,
      trackerState: null,
    });
  });
});

describe("messages tracker/state reçus par l'API", () => {
  it("sont validés puis transmis au service ; un message hors bornes est ignoré", async () => {
    const trackerState = vi.fn(async () => undefined);
    const warn = vi.fn();
    const logger = { warn, error: vi.fn() } as unknown as FastifyBaseLogger;
    const handle = createMessageHandler({ trackerState }, logger, () => at(1));

    await handle("solar/SITE01/tracker/state", Buffer.from(JSON.stringify(state(null))));
    expect(trackerState).toHaveBeenCalledWith("SITE01", state(null), at(1), false);

    await handle(
      "solar/SITE01/tracker/state",
      Buffer.from(JSON.stringify(state(null, { angle: 90 }))),
    );
    expect(trackerState).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.anything(), "Message MQTT ignoré : format invalide");

    // La commande est publiée par l'API elle-même : rien à traiter.
    await handle("solar/SITE01/tracker/command", Buffer.from("{}"));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("l'ACL des objets autorise l'état du suiveur et la lecture des commandes", () => {
    expect(deviceAcl([{ deviceName: "device-site01", siteCode: "SITE01" }])).toContain(
      "topic write solar/SITE01/tracker/state\ntopic read solar/SITE01/tracker/command",
    );
  });
});
