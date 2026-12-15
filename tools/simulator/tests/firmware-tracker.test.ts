// Équivalence entre le suiveur du firmware (firmware/site-device/include/tracker.h, compilé sur le poste) et
// l'implémentation de référence du simulateur (src/device/tracker.ts), bonus #59 :
// - nextTrackerAngle sur une grille d'entrées ;
// - lecture des commandes d'orientation : mêmes verdicts que TrackerCommandSchema ;
// - messages TrackerState validés par le schéma ; position de sécurité appliquée et signalée aussitôt.
// Sans compilateur C++ (poste Windows nu), ces tests sont ignorés ; la CI en dispose.
import { TrackerCommandSchema, TrackerStateSchema, type TrackerMode } from "@solar/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nextTrackerAngle } from "../src/device/tracker";
import { compileProgram, findCompiler, type CompiledProgram } from "./helpers/cpp";

const compiler = findCompiler();
const itWithCompiler = compiler ? it : it.skip;

const ID = "6d2b0f8a-3c4e-4b7a-9f1d-8e2c5a7b9d10";
const ISSUED_AT = "2026-11-27T10:16:00Z";
const command = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({ v: 1, id: ID, mode: "stow", issuedAt: ISSUED_AT, ...overrides });

/** Verdict attendu, déduit du schéma Zod. */
function reference(line: string): string {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return "ignored";
  }
  const parsed = TrackerCommandSchema.safeParse(json);
  return parsed.success ? `valid ${parsed.data.id} ${parsed.data.mode}` : "ignored";
}

const handWritten: string[] = [
  // valides
  command(),
  command({ mode: "tracking" }),
  command({ id: ID.toUpperCase() }),
  command({ issuedAt: "2026-11-27T10:16:00.123Z" }),
  command({ extra: { nested: [1, { a: "}" }] } }),
  `  {"v":1 , "id":"${ID}",\t"mode":"stow","issuedAt":"${ISSUED_AT}"}  `,
  `{"v":1.0,"id":"${ID}","mode":"st\\u006fw","issuedAt":"${ISSUED_AT}"}`,
  `{"v":1,"id":"${ID}","mode":"tracking","mode":"stow","issuedAt":"${ISSUED_AT}"}`,
  // ignorées
  command({ mode: "flat" }),
  command({ mode: "automatic" }),
  command({ mode: null }),
  command({ mode: 1 }),
  command({ v: 2 }),
  command({ v: "1" }),
  command({ id: "pas-un-uuid" }),
  command({ id: null }),
  command({ issuedAt: "hier" }),
  command({ issuedAt: "2026-11-27T10:16:00+01:00" }),
  JSON.stringify({ v: 1, id: ID, issuedAt: ISSUED_AT }),
  JSON.stringify({ v: 1, mode: "stow", issuedAt: ISSUED_AT }),
  JSON.stringify({ id: ID, mode: "stow", issuedAt: ISSUED_AT }),
  JSON.stringify({ v: 1, id: ID, mode: "stow" }),
  "",
  "{",
  "{}",
  "[]",
  "null",
  `${command()} x`,
  command().slice(0, -1),
  command().replace(",", ",,"),
];

describe("suiveur du firmware et du simulateur (bonus #59)", () => {
  let program: CompiledProgram | null = null;
  beforeAll(() => {
    if (compiler) program = compileProgram(compiler, "test/tracker/dump_tracker.cpp");
  });
  afterAll(() => program?.dispose());

  itWithCompiler("nextTrackerAngle donne le même angle sur toute la grille d'entrées", () => {
    const lines = program!.run(["grid"]);
    expect(lines.length).toBe(2 * 9 * 11 * 11);
    const mismatches = lines.filter((line) => {
      const [mode, angle, east, west, next] = line.split(" ") as [
        TrackerMode,
        string,
        string,
        string,
        string,
      ];
      return nextTrackerAngle(Number(angle), mode, Number(east), Number(west)) !== Number(next);
    });
    expect(mismatches.slice(0, 5)).toEqual([]);
  });

  itWithCompiler("lit les commandes d'orientation comme TrackerCommandSchema", () => {
    const actual = program!.run(["parse"], handWritten.join("\n") + "\n");
    const expected = handWritten.map(reference);
    expect(actual).toEqual(expected);
    expect(expected.filter((line) => line.startsWith("valid")).length).toBeGreaterThan(5);
    expect(expected.filter((line) => line === "ignored").length).toBeGreaterThan(10);
  });

  itWithCompiler(
    "publie des TrackerState conformes au schéma, et refuse un angle hors bornes",
    () => {
      const [noCommand, stow, max, outOfBounds] = program!.run(["state"]);
      expect(TrackerStateSchema.parse(JSON.parse(noCommand!))).toEqual({
        v: 1,
        commandId: null,
        mode: "tracking",
        angle: -35,
        timestamp: "2026-11-27T10:16:00Z",
      });
      expect(TrackerStateSchema.parse(JSON.parse(stow!))).toMatchObject({
        commandId: ID,
        mode: "stow",
        angle: 0,
      });
      expect(TrackerStateSchema.parse(JSON.parse(max!)).angle).toBe(60);
      expect(outOfBounds).toBe("refused");
    },
  );

  itWithCompiler("la position de sécurité met les panneaux à plat et l'état part aussitôt", () => {
    const [before, after, message, later] = program!.run(["stow"]);
    // Soleil à l'est : 20 ticks d'un degré vers l'est, état à publier.
    expect(before).toBe("angle -20 pending 1");
    expect(after).toBe("angle 0 pending 1");
    expect(TrackerStateSchema.parse(JSON.parse(message!))).toMatchObject({
      commandId: ID,
      mode: "stow",
      angle: 0,
    });
    // À plat, il ne bouge plus.
    expect(later).toBe("angle 0 pending 0");
  });
});
