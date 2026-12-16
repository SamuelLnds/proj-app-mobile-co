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
/** Marge autour de la scène dans le cadre (1,12 = 12 %). */
const FRAME_MARGIN = 1.12;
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

/** Vue de départ : en plongée depuis le sud-est (celle de la vue 3D d'origine). */
export function homeView(extent: number, trackerAngle = 0): CameraView {
  const azimuth = homeAzimuth(trackerAngle);
  const distance = fitDistance(extent, azimuth, HOME_ELEVATION);
  return clampView({ azimuth, elevation: HOME_ELEVATION, distance }, cameraLimits(extent));
}

/**
 * Azimut de la vue de départ : du côté vers lequel regardent les faces des panneaux. Un suiveur à
 * plat (ou presque) regarde vers le sud, un angle négatif vers l'est (-x), positif vers l'ouest.
 * Un léger décalage évite la vue pile de face quand l'angle est faible.
 */
export function homeAzimuth(trackerAngle: number): number {
  const angle = (trackerAngle * Math.PI) / 180;
  // Normale du panneau incliné de 30° vers le sud : composante est-ouest sin(angle), nord-sud cos(angle)/2.
  const facing = Math.atan2(Math.sin(angle), 0.5 * Math.cos(angle));
  return facing + 0.35 * Math.max(0, 1 - Math.abs(trackerAngle) / 30);
}

export interface SceneBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

/** Boîte englobante du parc, de la batterie et du poste réseau (m). */
export function sceneBounds(extent: number): SceneBounds {
  const { battery, grid } = sceneNodes(extent);
  return {
    minX: Math.min(battery[0], grid[0]) - 3.4,
    maxX: extent,
    minZ: Math.min(-extent, battery[2] - 3),
    maxZ: Math.max(extent, grid[2] + 3),
    maxY: 6.8,
  };
}

/** Point visé : le centre de la boîte englobante, un peu au-dessus du sol. */
export function cameraTarget(extent: number): [number, number, number] {
  const b = sceneBounds(extent);
  return [(b.minX + b.maxX) / 2, 1.5, (b.minZ + b.maxZ) / 2];
}

/** Distance à laquelle toute la boîte englobante tient dans le champ, avec une marge. */
export function fitDistance(extent: number, azimuth: number, elevation: number): number {
  const b = sceneBounds(extent);
  const target = cameraTarget(extent);
  const tanV = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);
  const tanH = tanV * VIEW_ASPECT;
  const [sa, ca, se, ce] = [
    Math.sin(azimuth),
    Math.cos(azimuth),
    Math.sin(elevation),
    Math.cos(elevation),
  ];
  let distance = 0;
  for (const x of [b.minX, b.maxX]) {
    for (const z of [b.minZ, b.maxZ]) {
      for (const y of [0, b.maxY]) {
        const p = [x - target[0], y - target[1], z - target[2]] as const;
        const toward = p[0] * ce * sa + p[1] * se + p[2] * ce * ca;
        const right = Math.abs(p[0] * ca - p[2] * sa);
        const up = Math.abs(-p[0] * se * sa + p[1] * ce - p[2] * se * ca);
        distance = Math.max(
          distance,
          toward + (right * FRAME_MARGIN) / tanH,
          toward + (up * FRAME_MARGIN) / tanV,
        );
      }
    }
  }
  return distance;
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
