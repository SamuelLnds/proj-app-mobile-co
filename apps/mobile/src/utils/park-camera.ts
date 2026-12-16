// Caméra orbitale de la vue 3D (bonus #154, D013) : fonctions pures, bornées. La scène lit l'état
// et place la caméra ; les gestes (un doigt, deux doigts, double appui) le modifient.

import { sceneNodes } from "./park-flows";

export interface CameraView {
  /** Angle horizontal autour du parc (rad) ; 0 = depuis le sud. */
  azimuth: number;
  /** Hauteur angulaire au-dessus du sol (rad). */
  elevation: number;
  /** Distance au point visé (m). */
  distance: number;
}

export interface CameraLimits {
  minElevation: number;
  maxElevation: number;
  minDistance: number;
  maxDistance: number;
}

/** Point visé par la caméra : un peu au-dessus du sol, au centre du parc. */
export const CAMERA_TARGET: [number, number, number] = [0, 0.6, 0];
/** Plancher de la hauteur de la caméra (m) : jamais sous le sol. */
export const MIN_CAMERA_HEIGHT = 0.5;
/** Champ vertical de la caméra (°) et rapport largeur/hauteur supposé de la vue 3D. */
export const CAMERA_FOV_DEG = 55;
export const VIEW_ASPECT = 1.05;
/** Marge autour de la scène dans le cadre (1,06 = 6 %). */
const FRAME_MARGIN = 1.06;
/** Hauteur angulaire de la vue de départ (rad, ≈ 17°) : laisse un cinquième de ciel. */
const HOME_ELEVATION = 0.3;
/** Radians de rotation par pixel de glissement. */
const ORBIT_SPEED = 0.008;

export function cameraLimits(extent: number): CameraLimits {
  return {
    // Environ 15° : la caméra ne descend jamais jusqu'à l'horizon.
    minElevation: 0.27,
    maxElevation: 1.45,
    minDistance: Math.max(extent * 0.5, 6),
    maxDistance: extent * 4 + 20,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Ramène une vue dans les bornes. */
export function clampView(view: CameraView, limits: CameraLimits): CameraView {
  return {
    azimuth: view.azimuth,
    elevation: clamp(view.elevation, limits.minElevation, limits.maxElevation),
    distance: clamp(view.distance, limits.minDistance, limits.maxDistance),
  };
}

/** Vue de départ : du côté des faces, cadrée sur le parc, la batterie et le poste réseau. */
export function homeView(extent: number, trackerAngle = 0): CameraView {
  return clampView(homeFraming(extent, trackerAngle).view, cameraLimits(extent));
}

/** Point visé par la vue de départ (centre de la scène projetée). */
export function homeFocus(extent: number, trackerAngle = 0): Vec3 {
  return homeFraming(extent, trackerAngle).focus;
}

/**
 * Azimut de la vue de départ : du côté vers lequel regardent les faces des panneaux. Un suiveur à
 * plat (ou presque) regarde vers le sud, un angle négatif vers l'est (-x), positif vers l'ouest.
 * Un léger décalage évite la vue pile de face quand l'angle est faible.
 */
export function homeAzimuth(trackerAngle: number): number {
  const angle = (trackerAngle * Math.PI) / 180;
  // Composantes est-ouest sin(angle) et nord-sud cos(angle)/2 : les faces regardent vers le sud
  // sans angle, vers l'est ou l'ouest quand le suiveur tourne.
  const facing = Math.atan2(Math.sin(angle), 0.5 * Math.cos(angle));
  return facing + 0.35 * Math.max(0, 1 - Math.abs(trackerAngle) / 30);
}

export type Vec3 = [number, number, number];

/** Sommets des boîtes englobantes du parc, de la batterie et du poste réseau (m). */
export function sceneCorners(extent: number): Vec3[] {
  const { battery, grid } = sceneNodes(extent);
  // Les tables les plus éloignées du centre sont à `extent - 3` ; elles débordent de leur demi-taille.
  const park = extent - 1.2;
  const boxes: [number, number, number, number, number][] = [
    [-park, park, -park, park, 3],
    [
      Math.min(battery[0], grid[0]) - 3.4,
      Math.min(battery[0], grid[0]) + 3.4,
      battery[2] - 3,
      grid[2] + 3,
      6.8,
    ],
  ];
  const corners: Vec3[] = [];
  for (const [x0, x1, z0, z1, h] of boxes) {
    for (const x of [x0, x1])
      for (const z of [z0, z1]) for (const y of [0, h]) corners.push([x, y, z]);
  }
  return corners;
}

/** Repère de la caméra : direction vers la caméra, droite et haut. */
function cameraBasis(azimuth: number, elevation: number) {
  const [sa, ca, se, ce] = [
    Math.sin(azimuth),
    Math.cos(azimuth),
    Math.sin(elevation),
    Math.cos(elevation),
  ];
  return {
    toward: [ce * sa, se, ce * ca] as Vec3,
    right: [ca, 0, -sa] as Vec3,
    up: [-se * sa, ce, -se * ca] as Vec3,
    forwardGround: [-sa, 0, -ca] as Vec3,
    se,
  };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Distance minimale pour que la scène projetée tienne dans le champ (marge comprise) quand la
 * caméra vise `focus`. Coordonnées d'écran normalisées : abscisse sur la largeur, ordonnée sur la
 * hauteur, bords à ±1.
 */
export function fitDistance(
  extent: number,
  azimuth: number,
  elevation: number,
  focus: Vec3,
): number {
  const basis = cameraBasis(azimuth, elevation);
  const tanV = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
  const tanH = tanV * VIEW_ASPECT;
  let distance = 0;
  for (const corner of sceneCorners(extent)) {
    const p: Vec3 = [corner[0] - focus[0], corner[1] - focus[1], corner[2] - focus[2]];
    distance = Math.max(
      distance,
      dot(p, basis.toward) + (Math.abs(dot(p, basis.right)) * FRAME_MARGIN) / tanH,
      dot(p, basis.toward) + (Math.abs(dot(p, basis.up)) * FRAME_MARGIN) / tanV,
    );
  }
  return distance;
}

/** Position d'un point à l'écran (−1 à 1) pour une caméra qui vise `focus` à `distance`. */
export function projectToScreen(point: Vec3, view: CameraView, focus: Vec3): [number, number] {
  const basis = cameraBasis(view.azimuth, view.elevation);
  const tanV = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
  const tanH = tanV * VIEW_ASPECT;
  const p: Vec3 = [point[0] - focus[0], point[1] - focus[1], point[2] - focus[2]];
  const depth = view.distance - dot(p, basis.toward);
  return [dot(p, basis.right) / (depth * tanH), dot(p, basis.up) / (depth * tanV)];
}

/**
 * Cadrage de départ : le point visé est décalé jusqu'à ce que la boîte projetée soit centrée dans
 * le champ (plus de premier plan vide), puis la distance est resserrée sur cette boîte.
 */
export function homeFraming(extent: number, trackerAngle = 0): { view: CameraView; focus: Vec3 } {
  const azimuth = homeAzimuth(trackerAngle);
  const elevation = HOME_ELEVATION;
  const basis = cameraBasis(azimuth, elevation);
  const tanV = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
  const tanH = tanV * VIEW_ASPECT;
  const corners = sceneCorners(extent);
  let focus: Vec3 = [0, 1.5, 0];
  let distance = fitDistance(extent, azimuth, elevation, focus);
  for (let i = 0; i < 8; i++) {
    const view = { azimuth, elevation, distance };
    const screen = corners.map((c) => projectToScreen(c, view, focus));
    const mx = (Math.max(...screen.map((s) => s[0])) + Math.min(...screen.map((s) => s[0]))) / 2;
    const my = (Math.max(...screen.map((s) => s[1])) + Math.min(...screen.map((s) => s[1]))) / 2;
    // Décaler le point visé vers la droite (+) ou l'avant au sol (+) déplace la scène à l'écran en sens inverse.
    const ground = (my * distance * tanV) / basis.se;
    focus = [
      focus[0] + basis.right[0] * mx * distance * tanH + basis.forwardGround[0] * ground,
      focus[1],
      focus[2] + basis.right[2] * mx * distance * tanH + basis.forwardGround[2] * ground,
    ];
    distance = fitDistance(extent, azimuth, elevation, focus);
  }
  return { view: { azimuth, elevation, distance }, focus };
}

/** Vue d'où part l'arrivée animée : plus loin et plus haut, de l'autre côté du parc. */
export function introView(extent: number, trackerAngle = 0): CameraView {
  const home = homeView(extent, trackerAngle);
  return {
    azimuth: home.azimuth - 1.4,
    elevation: Math.min(home.elevation + 0.5, cameraLimits(extent).maxElevation),
    distance: cameraLimits(extent).maxDistance,
  };
}

/** Un doigt qui glisse de (dx, dy) pixels fait tourner la caméra autour du parc. */
export function orbit(view: CameraView, dx: number, dy: number, limits: CameraLimits): CameraView {
  return clampView(
    {
      azimuth: view.azimuth - dx * ORBIT_SPEED,
      elevation: view.elevation + dy * ORBIT_SPEED,
      distance: view.distance,
    },
    limits,
  );
}

/** Deux doigts : `scale` > 1 (doigts qui s'écartent) rapproche la caméra. */
export function zoom(view: CameraView, scale: number, limits: CameraLimits): CameraView {
  if (!(scale > 0)) return view;
  return clampView({ ...view, distance: view.distance / scale }, limits);
}

/** Position de la caméra dans la scène (y vers le haut, z vers le sud), jamais sous le sol. */
export function cameraPosition(
  view: CameraView,
  target: [number, number, number] = CAMERA_TARGET,
): [number, number, number] {
  const horizontal = view.distance * Math.cos(view.elevation);
  return [
    target[0] + horizontal * Math.sin(view.azimuth),
    Math.max(target[1] + view.distance * Math.sin(view.elevation), MIN_CAMERA_HEIGHT),
    target[2] + horizontal * Math.cos(view.azimuth),
  ];
}

/** Rapproche `current` de `target` (amortissement exponentiel indépendant du rythme d'affichage). */
export function dampView(
  current: CameraView,
  target: CameraView,
  deltaSeconds: number,
  rate: number,
): CameraView {
  const k = 1 - Math.exp(-rate * Math.max(deltaSeconds, 0));
  const step = (a: number, b: number) => (Math.abs(b - a) < 1e-4 ? b : a + (b - a) * k);
  return {
    azimuth: step(current.azimuth, target.azimuth),
    elevation: step(current.elevation, target.elevation),
    distance: step(current.distance, target.distance),
  };
}
