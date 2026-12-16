import { TRACKER_MAX_ANGLE_DEG } from "@solar/contracts";

import {
  lowestPoint,
  MIN_GROUND_CLEARANCE,
  minAxisHeight,
  TABLE_AXIS_HEIGHT,
} from "../src/utils/park-tracker";

describe("suiveur mono-axe de la vue 3D", () => {
  it("l'axe est assez haut pour que la table ne touche jamais le sol", () => {
    for (const angle of [-TRACKER_MAX_ANGLE_DEG, -30, 0, 30, TRACKER_MAX_ANGLE_DEG]) {
      expect(lowestPoint(angle)).toBeGreaterThanOrEqual(MIN_GROUND_CLEARANCE - 1e-9);
    }
    expect(lowestPoint(TRACKER_MAX_ANGLE_DEG)).toBeCloseTo(MIN_GROUND_CLEARANCE, 5);
  });

  it("calcule la hauteur minimale d'après la demi-largeur et l'angle maximal", () => {
    // 1 m de demi-largeur à 90° : l'axe doit être à 1 m + garde (l'épaisseur ne compte plus).
    expect(minAxisHeight(1, 90, 0.3, 0.08)).toBeCloseTo(1.3, 6);
    expect(minAxisHeight(2, 60, 0.3, 0)).toBeCloseTo(2 * Math.sin(Math.PI / 3) + 0.3, 6);
    expect(TABLE_AXIS_HEIGHT).toBeGreaterThanOrEqual(1.5);
  });
});
