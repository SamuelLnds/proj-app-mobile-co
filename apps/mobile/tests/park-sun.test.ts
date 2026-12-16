import { simulatedShadow, skyDiscDirection, skyMix, sunState } from "../src/utils/park-sun";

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
    expect(sunState(at(13), 0).intensity).toBeCloseTo(0.4);
    expect(sunState(at(13), 5000).intensity).toBeCloseTo(1.6);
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

  it("l'éclairage de base ne dépend jamais de la mesure ni de l'heure", () => {
    for (const h of [0, 7, 13, 21]) {
      for (const irradiance of [0, 55, 1000]) {
        const sun = sunState(at(h), irradiance);
        expect(sun.ambient).toBeGreaterThanOrEqual(0.5);
        expect(sun.hemisphere).toBeGreaterThanOrEqual(0.55);
      }
    }
    expect(sunState(at(13), 0).ambient).toBe(sunState(at(13), 1000).ambient);
  });

  it("le ciel est clair le jour, orangé au crépuscule, bleu nuit la nuit", () => {
    const mix = (h: number, m = 0) => skyMix(sunState(at(h, m)));
    expect(mix(13).day).toBeGreaterThan(0.95);
    expect(mix(2).night).toBeGreaterThan(0.9);
    const dusk = mix(20, 15);
    expect(dusk.dusk).toBeGreaterThan(0.4);
    for (const h of [0, 6, 8, 13, 19, 20, 22]) {
      const { day, dusk: d, night } = mix(h);
      expect(day + d + night).toBeCloseTo(1);
      expect(Math.min(day, d, night)).toBeGreaterThanOrEqual(0);
    }
  });

  it("le disque du ciel traverse la vue de l'est à l'ouest le jour, et disparaît la nuit", () => {
    expect(skyDiscDirection(at(2), 0)).toBeNull();
    const morning = skyDiscDirection(at(7), Math.PI)!;
    const evening = skyDiscDirection(at(19), Math.PI)!;
    // La vue regarde vers -z : l'est (matin) est à droite (+x), l'ouest (soir) à gauche.
    expect(morning[0]).toBeGreaterThan(0);
    expect(evening[0]).toBeLessThan(0);
    expect(morning[1]).toBeGreaterThan(0);
  });
});
