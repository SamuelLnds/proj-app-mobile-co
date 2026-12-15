// Algorithme du suiveur (bonus #59, section 8 de docs/conception/02-uml.md).
import {
  TRACKER_MAX_ANGLE_DEG,
  TRACKER_REPORT_STEP_DEG,
  TrackerStateSchema,
} from "@solar/contracts";
import { describe, expect, it } from "vitest";
import { irradianceAt } from "../src/device/sun";
import { nextTrackerAngle, sensorLight, sunAngleAt, Tracker } from "../src/device/tracker";

const NOW = new Date("2026-11-27T10:00:00Z");
const ID = "6d2b0f8a-3c4e-4b7a-9f1d-8e2c5a7b9d10";

describe("nextTrackerAngle", () => {
  it("tourne d'un degré vers la photorésistance la plus éclairée, au-delà de la zone morte", () => {
    expect(nextTrackerAngle(10, "tracking", 400, 600)).toBe(11);
    expect(nextTrackerAngle(10, "tracking", 600, 400)).toBe(9);
    // Écart relatif de 0,04 : dans la zone morte.
    expect(nextTrackerAngle(10, "tracking", 480, 520)).toBe(10);
  });

  it("reste dans les bornes, ne bouge pas la nuit et revient à plat en position de sécurité", () => {
    expect(nextTrackerAngle(TRACKER_MAX_ANGLE_DEG, "tracking", 0, 1000)).toBe(
      TRACKER_MAX_ANGLE_DEG,
    );
    expect(nextTrackerAngle(-TRACKER_MAX_ANGLE_DEG, "tracking", 1000, 0)).toBe(
      -TRACKER_MAX_ANGLE_DEG,
    );
    expect(nextTrackerAngle(-20, "tracking", 0, 0)).toBe(-20);
    expect(nextTrackerAngle(-20, "stow", 0, 1000)).toBe(0);
  });
});

describe("soleil et photorésistances simulés", () => {
  it("le soleil va de l'est (−90°) à l'ouest (+90°), à midi aux deux tiers de son arc", () => {
    expect(sunAngleAt(5)).toBe(-90);
    expect(sunAngleAt(6)).toBe(-90);
    expect(sunAngleAt(13)).toBe(0);
    expect(sunAngleAt(21)).toBe(90);
  });

  it("les deux photorésistances reçoivent autant quand les panneaux font face au soleil", () => {
    const facing = sensorLight(800, 30, 30);
    expect(facing.east).toBeCloseTo(facing.west, 6);
    const behind = sensorLight(800, 30, 0);
    expect(behind.west).toBeGreaterThan(behind.east);
  });
});

describe("Tracker", () => {
  it("suit le soleil au fil de la journée simulée, en publiant par pas d'au moins 5°", () => {
    const tracker = new Tracker();
    const published: number[] = [];
    // De 9 h à 17 h simulées, un tick par minute simulée.
    for (let minute = 9 * 60; minute <= 17 * 60; minute += 1) {
      const hour = minute / 60;
      const state = tracker.tick(irradianceAt(hour), hour, NOW);
      if (state) published.push(TrackerStateSchema.parse(state).angle);
    }
    const final = tracker.state(NOW).angle;
    // À 17 h, le soleil est à +51° : l'écart restant tient dans la zone morte (environ 3°).
    expect(Math.abs(final - sunAngleAt(17))).toBeLessThanOrEqual(4);
    for (let i = 1; i < published.length; i += 1) {
      expect(Math.abs(published[i]! - published[i - 1]!)).toBeGreaterThanOrEqual(
        TRACKER_REPORT_STEP_DEG,
      );
    }
  });

  it("la position de sécurité met les panneaux à plat et le confirme avec l'identifiant", () => {
    const tracker = new Tracker();
    for (let i = 0; i < 30; i += 1) tracker.tick(600, 8, NOW);
    expect(tracker.state(NOW).angle).toBeLessThan(0);
    const state = tracker.receiveCommand(
      { v: 1, id: ID, mode: "stow", issuedAt: NOW.toISOString() },
      NOW,
    );
    expect(state).toMatchObject({ commandId: ID, mode: "stow", angle: 0 });
    expect(tracker.tick(600, 8, NOW)).toBeNull();
  });
});
