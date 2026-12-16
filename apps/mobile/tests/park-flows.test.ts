import {
  batteryFill,
  batteryState,
  flowEndpoints,
  gridShare,
  MAX_FLOW_SPEED,
  MIN_FLOW_SPEED,
  describeEnergy,
  energyFlows,
  MAX_PARTICLES_PER_FLOW,
  productionRatio,
} from "../src/utils/park-flows";

const PEAK = 4000;

describe("flux d'énergie de la vue 3D", () => {
  it("charge de la batterie : des panneaux vers la batterie, proportionnel à la puissance", () => {
    const flows = energyFlows({ batteryPower: 2000, gridPower: 0 }, PEAK);
    expect(flows).toHaveLength(1);
    expect(flows[0]).toMatchObject({ id: "panelsToBattery", from: "panels", to: "battery" });
    expect(flows[0]!.share).toBeCloseTo(0.5);
    const full = energyFlows({ batteryPower: 4000, gridPower: 0 }, PEAK)[0]!;
    expect(full.particles).toBe(MAX_PARTICLES_PER_FLOW);
    expect(full.particles).toBeGreaterThan(flows[0]!.particles);
    expect(full.speed).toBeGreaterThan(flows[0]!.speed);
  });

  it("décharge : de la batterie vers le réseau, le reste de l'injection vient des panneaux", () => {
    const flows = energyFlows({ batteryPower: -1000, gridPower: 1800 }, PEAK);
    const byId = Object.fromEntries(flows.map((f) => [f.id, f]));
    expect(byId.batteryToGrid).toMatchObject({ from: "battery", to: "grid", watts: 1000 });
    expect(byId.panelsToGrid).toMatchObject({ from: "panels", to: "grid", watts: 800 });
    expect(byId.panelsToBattery).toBeUndefined();
  });

  it("charge et injection en même temps : deux flux depuis les panneaux", () => {
    const flows = energyFlows({ batteryPower: 1000, gridPower: 500 }, PEAK);
    expect(flows.map((f) => f.id)).toEqual(["panelsToBattery", "panelsToGrid"]);
  });

  it("ignore les puissances négligeables et plafonne la proportion", () => {
    expect(energyFlows({ batteryPower: 5, gridPower: 10 }, PEAK)).toEqual([]);
    expect(energyFlows({ batteryPower: 9000, gridPower: 0 }, PEAK)[0]!.share).toBe(1);
    const total = energyFlows({ batteryPower: 9000, gridPower: 9000 }, PEAK).reduce(
      (n, f) => n + f.particles,
      0,
    );
    expect(total).toBeLessThanOrEqual(60);
  });

  it("niveau de batterie borné de 0 à 1", () => {
    expect(batteryFill(63.4)).toBeCloseTo(0.634);
    expect(batteryFill(-5)).toBe(0);
    expect(batteryFill(130)).toBe(1);
  });

  it("teinte selon la production du panneau rapportée à sa puissance nominale", () => {
    expect(productionRatio(null)).toBe(0);
    expect(productionRatio(0)).toBe(0);
    expect(productionRatio(100, 200)).toBe(0.5);
    expect(productionRatio(500, 200)).toBe(1);
  });

  it("décrit l'énergie pour le lecteur d'écran", () => {
    expect(describeEnergy(63.4, { batteryPower: 2000, gridPower: 500 })).toBe(
      "Batterie à 63 %, en charge à 2,00 kilowatts. Réseau : 500 watts injectés.",
    );
    expect(describeEnergy(20, { batteryPower: -300, gridPower: 0 })).toBe(
      "Batterie à 20 %, en décharge à 300 watts. Réseau : aucune injection.",
    );
    expect(describeEnergy(50, { batteryPower: 0, gridPower: 0 })).toContain("au repos");
  });

  it("la vitesse reste lente et bornée, plus rapide quand la puissance monte", () => {
    const slow = energyFlows({ batteryPower: 100, gridPower: 0 }, PEAK)[0]!;
    const fast = energyFlows({ batteryPower: 99999, gridPower: 0 }, PEAK)[0]!;
    expect(slow.speed).toBeGreaterThanOrEqual(MIN_FLOW_SPEED);
    expect(fast.speed).toBeCloseTo(MAX_FLOW_SPEED);
    expect(fast.speed).toBeGreaterThan(slow.speed);
    expect(MAX_FLOW_SPEED).toBeLessThanOrEqual(0.2);
  });

  it("état de la batterie et part de production injectée", () => {
    expect(batteryState(500)).toBe("charge");
    expect(batteryState(-500)).toBe("discharge");
    expect(batteryState(3)).toBe("idle");
    expect(gridShare(500, 2000)).toBe(25);
    expect(gridShare(3000, 2000)).toBe(100);
    expect(gridShare(100, 0)).toBeNull();
  });

  it("les câbles relient le centre du parc aux éléments, au ras du sol", () => {
    for (const id of ["panelsToBattery", "batteryToGrid", "panelsToGrid"] as const) {
      const [from, to] = flowEndpoints(id, 20);
      expect(from[1]).toBeLessThan(1);
      expect(to[1]).toBeLessThan(1);
      expect(from).not.toEqual(to);
    }
    expect(flowEndpoints("panelsToBattery", 20)[1][0]).toBeLessThan(-20);
  });
});
