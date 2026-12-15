// Commandes d'orientation des panneaux (bonus #59, D038) : envoi (séquence 4.10 de l'UML),
// confirmation par l'objet et délai de réponse (diagramme 5.5).
import {
  MESSAGE_VERSION,
  TRACKER_RESPONSE_TIMEOUT_S,
  TRACKER_STOW_ANGLE_DEG,
  trackerCommandTopic,
  type CreateTrackerCommandRequest,
  type TrackerCommand,
  type TrackerCommandRecord,
  type TrackerState,
} from "@solar/contracts";
import { AppError, DEFAULT_MESSAGES } from "../../errors";
import type { PublishFn } from "../setpoints/service";
import type { TrackerCommandRow, TrackerRepository } from "./repository";
import type { TrackerStateStore } from "./states";

/** Commande en vigueur et dernier état du suiveur, ajoutés à `SiteDetail`. */
export interface TrackerView {
  currentTrackerCommand: TrackerCommandRecord | null;
  trackerState: TrackerState | null;
}

export interface TrackerService {
  /** `POST /v1/sites/{id}/tracker-commands` (rôle `operator`). */
  create: (
    siteId: string,
    authorId: string,
    body: CreateTrackerCommandRequest,
  ) => Promise<TrackerCommandRecord>;
  /** État du suiveur reçu de l'objet (topic `tracker/state`). */
  recordState: (siteCode: string, state: TrackerState, receivedAt: Date) => Promise<void>;
  /** Passe en `no_response` les commandes sans confirmation après le délai ; renvoie leur nombre. */
  checkResponseTimeouts: (now: Date) => Promise<number>;
  view: (siteId: string, siteCode: string) => Promise<TrackerView>;
}

export function toTrackerCommandRecord(row: TrackerCommandRow): TrackerCommandRecord {
  return {
    id: row.id,
    mode: row.mode,
    status: row.status,
    author: { id: row.authorId, name: row.authorName },
    createdAt: row.createdAt.toISOString(),
    respondedAt: row.respondedAt?.toISOString() ?? null,
  };
}

/** L'état confirme la commande : même identifiant, même mode, et panneaux à plat pour `stow`. */
export function confirmsCommand(state: TrackerState, command: TrackerCommandRow): boolean {
  return (
    state.commandId === command.id &&
    state.mode === command.mode &&
    (command.mode !== "stow" || state.angle === TRACKER_STOW_ANGLE_DEG)
  );
}

export function createTrackerService(
  repository: TrackerRepository,
  states: TrackerStateStore,
  publish: PublishFn,
): TrackerService {
  return {
    async create(siteId, authorId, body) {
      const site = await repository.findSite(siteId);
      if (!site) throw new AppError("NOT_FOUND", DEFAULT_MESSAGES.NOT_FOUND);
      if ((await repository.findDeviceStatus(siteId)) !== "online") {
        throw new AppError(
          "DEVICE_OFFLINE",
          "L'objet du site est hors ligne, la commande d'orientation ne peut pas être envoyée.",
        );
      }
      const row = await repository.insert({ siteId, authorId, mode: body.mode });
      const message: TrackerCommand = {
        v: MESSAGE_VERSION,
        id: row.id,
        mode: row.mode,
        issuedAt: row.createdAt.toISOString(),
      };
      // Retained : l'objet retrouve la commande en vigueur après une reconnexion.
      await publish(trackerCommandTopic(site.code), message, { qos: 1, retain: true });
      return toTrackerCommandRecord(row);
    },

    async recordState(siteCode, state, receivedAt) {
      states.set(siteCode, state);
      const site = await repository.findSiteByCode(siteCode);
      if (!site || state.commandId === null) return;
      // Seule la commande en vigueur (la plus récente) peut être confirmée.
      const current = await repository.findLatest(site.id);
      if (!current || !confirmsCommand(state, current)) return;
      await repository.confirm(current.id, receivedAt);
    },

    async checkResponseTimeouts(now) {
      return repository.markNoResponse(new Date(now.getTime() - TRACKER_RESPONSE_TIMEOUT_S * 1000));
    },

    async view(siteId, siteCode) {
      const latest = await repository.findLatest(siteId);
      return {
        currentTrackerCommand: latest ? toTrackerCommandRecord(latest) : null,
        trackerState: states.get(siteCode),
      };
    },
  };
}
