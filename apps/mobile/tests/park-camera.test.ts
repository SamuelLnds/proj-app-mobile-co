import {
  cameraLimits,
  fitDistance,
  homeFocus,
  projectToScreen,
  homeAzimuth,
  sceneCorners,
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
    const pos = (angle: number) =>
      cameraPosition(homeView(extent, angle), homeFocus(extent, angle));
    // À plat : depuis le sud (z > 0) ; angle négatif = est (-x), positif = ouest (+x).
    expect(pos(0)[2]).toBeGreaterThan(homeFocus(extent, 0)[2]);
    expect(pos(-60)[0]).toBeLessThan(homeFocus(extent, -60)[0]);
    expect(pos(60)[0]).toBeGreaterThan(homeFocus(extent, 60)[0]);
    expect(homeAzimuth(-60)).toBeCloseTo(-homeAzimuth(60), 5);
  });

  it("la vue de départ remplit le cadre : scène projetée centrée, 85 à 95 % de la largeur", () => {
    for (const angle of [-60, 0, 45]) {
      const view = homeView(extent, angle);
      const focus = homeFocus(extent, angle);
      const screen = sceneCorners(extent).map((c) => projectToScreen(c, view, focus));
      const xs = screen.map((s) => s[0]);
      const ys = screen.map((s) => s[1]);
      // Tout est dans le cadre.
      expect(Math.max(...xs, ...ys)).toBeLessThanOrEqual(1);
      expect(Math.min(...xs, ...ys)).toBeGreaterThanOrEqual(-1);
      // Le plus grand côté projeté occupe au moins 85 % du cadre (bords à ±1, soit 2 de large).
      const fill =
        Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2;
      expect(fill).toBeGreaterThan(0.85);
      // Centrée : pas de grande étendue vide d'un seul côté.
      expect(Math.abs(Math.max(...xs) + Math.min(...xs))).toBeLessThan(0.1);
      expect(Math.abs(Math.max(...ys) + Math.min(...ys))).toBeLessThan(0.1);
    }
  });

  it("fitDistance est serrée : un sommet touche le bord du cadre (à la marge près)", () => {
    const view = homeView(extent, 0);
    const focus = homeFocus(extent, 0);
    const d = fitDistance(extent, view.azimuth, view.elevation, focus);
    const screen = sceneCorners(extent).map((c) =>
      projectToScreen(c, { ...view, distance: d }, focus),
    );
    const widest = Math.max(...screen.flat().map(Math.abs));
    expect(widest).toBeGreaterThan(0.9);
    expect(widest).toBeLessThanOrEqual(1);
  });
});
