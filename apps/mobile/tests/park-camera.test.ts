import {
  CAMERA_FOV_DEG,
  cameraLimits,
  cameraTarget,
  fitDistance,
  homeAzimuth,
  sceneBounds,
  VIEW_ASPECT,
  cameraPosition,
  dampView,
  homeView,
  introView,
  MIN_CAMERA_HEIGHT,
  orbit,
  zoom,
} from "../src/utils/park-camera";

const extent = 12;
const limits = cameraLimits(extent);

describe("caméra de la vue 3D", () => {
  it("un glissement fait tourner la caméra autour du parc", () => {
    const home = homeView(extent);
    const turned = orbit(home, 100, 0, limits);
    expect(turned.azimuth).not.toBe(home.azimuth);
    expect(turned.elevation).toBe(home.elevation);
    expect(turned.distance).toBe(home.distance);
  });

  it("l'angle vertical est borné : jamais sous le sol, jamais à la verticale", () => {
    let view = homeView(extent);
    view = orbit(view, 0, -100000, limits);
    expect(view.elevation).toBe(limits.minElevation);
    // Au moins 15° : la caméra ne rase jamais l'horizon.
    expect(limits.minElevation).toBeGreaterThanOrEqual(0.26);
    expect(cameraPosition(view)[1]).toBeGreaterThanOrEqual(MIN_CAMERA_HEIGHT);
    view = orbit(view, 0, 100000, limits);
    expect(view.elevation).toBe(limits.maxElevation);
  });

  it("le zoom est borné des deux côtés et ignore une échelle invalide", () => {
    const home = homeView(extent);
    expect(zoom(home, 100, limits).distance).toBe(limits.minDistance);
    expect(zoom(home, 0.001, limits).distance).toBe(limits.maxDistance);
    expect(zoom(home, 2, limits).distance).toBeCloseTo(home.distance / 2);
    expect(zoom(home, 0, limits)).toEqual(home);
  });

  it("la caméra ne passe jamais sous le sol, quelle que soit la vue", () => {
    for (const elevation of [-1, 0, 0.05, 0.3, 1.5]) {
      for (const azimuth of [0, 1.5, 3.1, -2]) {
        const view = orbit({ azimuth, elevation, distance: 20 }, 0, 0, limits);
        expect(cameraPosition(view)[1]).toBeGreaterThanOrEqual(MIN_CAMERA_HEIGHT);
      }
    }
  });

  it("la vue de départ place la caméra au sud-est, en plongée, dans les bornes", () => {
    const [x, y, z] = cameraPosition(homeView(extent));
    expect(x).toBeGreaterThan(0);
    expect(z).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
    const intro = introView(extent);
    expect(intro.distance).toBeGreaterThan(homeView(extent).distance);
  });

  it("l'amortissement converge vers la cible sans la dépasser", () => {
    const target = homeView(extent);
    let view = introView(extent);
    const first = dampView(view, target, 0.016, 3);
    expect(Math.abs(first.distance - target.distance)).toBeLessThan(
      Math.abs(view.distance - target.distance),
    );
    for (let i = 0; i < 600; i++) view = dampView(view, target, 0.016, 3);
    expect(view).toEqual(target);
  });

  it("la vue de départ se place du côté vers lequel regardent les faces", () => {
    // À plat : depuis le sud (z > 0), un peu de côté.
    const flat = cameraPosition(homeView(extent, 0), cameraTarget(extent));
    expect(flat[2]).toBeGreaterThan(cameraTarget(extent)[2]);
    // Angle négatif = est (-x) ; positif = ouest (+x).
    const east = cameraPosition(homeView(extent, -60), cameraTarget(extent));
    const west = cameraPosition(homeView(extent, 60), cameraTarget(extent));
    expect(east[0]).toBeLessThan(cameraTarget(extent)[0]);
    expect(west[0]).toBeGreaterThan(cameraTarget(extent)[0]);
    expect(homeAzimuth(-60)).toBeCloseTo(-homeAzimuth(60) + 0, 5);
  });

  it("la vue de départ cadre le parc, la batterie et le poste réseau avec une marge", () => {
    for (const angle of [-60, 0, 45]) {
      const view = homeView(extent, angle);
      const target = cameraTarget(extent);
      const [cx, cy, cz] = cameraPosition(view, target);
      const b = sceneBounds(extent);
      const tanV = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
      // Base de la caméra : avant (vers la cible), droite, haut.
      const f = [target[0] - cx, target[1] - cy, target[2] - cz];
      const n = Math.hypot(...f);
      const fw = f.map((v) => v / n);
      const right = [Math.cos(view.azimuth), 0, -Math.sin(view.azimuth)];
      const up = [
        fw[1]! * right[2]! - fw[2]! * right[1]!,
        fw[2]! * right[0]! - fw[0]! * right[2]!,
        fw[0]! * right[1]! - fw[1]! * right[0]!,
      ];
      const dot = (a: number[], v: number[]) => a[0]! * v[0]! + a[1]! * v[1]! + a[2]! * v[2]!;
      for (const x of [b.minX, b.maxX]) {
        for (const z of [b.minZ, b.maxZ]) {
          for (const y of [0, b.maxY]) {
            const p = [x - cx, y - cy, z - cz];
            const depth = dot(p, fw);
            expect(Math.abs(dot(p, right)) / depth).toBeLessThan(tanV * VIEW_ASPECT);
            expect(Math.abs(dot(p, up)) / depth).toBeLessThan(tanV);
          }
        }
      }
      expect(view.distance).toBeCloseTo(
        Math.min(fitDistance(extent, view.azimuth, view.elevation), limits.maxDistance),
      );
    }
  });
});
