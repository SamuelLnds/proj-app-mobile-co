import { simulatedShadow, sunState } from "../src/utils/park-sun";

const at = (h: number, m = 0) => new Date(2026, 5, 21, h, m, 0);

describe("soleil de la vue 3D", () => {
  it("se lève à l'est, culmine au sud à midi et se couche à l'ouest", () => {
    const morning = sunState(at(8));
    const noon = sunState(at(13));
    const evening = sunState(at(18));
    // Est à -x, ouest à +x, sud à +z.
    expect(morning.direction[0]).toBeLessThan(0);
    expect(evening.direction[0]).toBeGreaterThan(0);
    expect(Math.abs(noon.direction[0])).toBeLessThan(0.1);
    expect(noon.direction[2]).toBeGreaterThan(0);
    expect(noon.elevation).toBeGreaterThan(morning.elevation);
    expect(noon.elevation).toBeGreaterThan(evening.elevation);
    expect(noon.direction[1]).toBeGreaterThan(0.8);
  });

  it("de nuit, le soleil est sous l'horizon et la lumière directionnelle éteinte", () => {
    for (const h of [0, 3, 22, 23]) {
      const night = sunState(at(h), 800);
      expect(night.isDay).toBe(false);
      expect(night.direction[1]).toBeLessThan(0);
      expect(night.intensity).toBe(0);
    }
    expect(sunState(at(0)).ambient).toBeLessThan(sunState(at(13)).ambient);
  });

  it("l'intensité suit l'ensoleillement mesuré, bornée à plein soleil", () => {
    const dim = sunState(at(13), 200);
    const bright = sunState(at(13), 900);
    expect(bright.intensity).toBeGreaterThan(dim.intensity);
    expect(sunState(at(13), 5000).intensity).toBeCloseTo(sunState(at(13), 1000).intensity);
    expect(sunState(at(13), 0).intensity).toBe(0);
  });

  it("sans mesure, suppose un ciel dégagé : plus fort à midi qu'au lever", () => {
    expect(sunState(at(13)).intensity).toBeGreaterThan(sunState(at(7)).intensity);
  });

  it("l'ombre est à l'opposé du soleil, plus longue et plus pâle quand il est bas", () => {
    const noon = simulatedShadow(sunState(at(13), 1000));
    const morning = simulatedShadow(sunState(at(6, 30), 1000));
    // Le matin le soleil est à l'est (-x) : l'ombre part vers l'ouest (+x).
    expect(morning.dx).toBeGreaterThan(0);
    expect(morning.stretch).toBeGreaterThan(noon.stretch);
    expect(noon.opacity).toBeGreaterThan(morning.opacity);
    expect(simulatedShadow(sunState(at(2), 800)).opacity).toBe(0);
  });
});
