// Caméra orbitale de la vue 3D (bonus #154, D013) : fonctions pures, bornées. La scène lit l'état
// et place la caméra ; les gestes (un doigt, deux doigts, double appui) le modifient.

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
/** Azimut de la vue de départ (rad) : sud-sud-est. */
export const HOME_AZIMUTH = 0.55;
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
export function homeView(extent: number): CameraView {
  return clampView(
    { azimuth: HOME_AZIMUTH, elevation: 0.42, distance: (extent + 5) * 1.6 },
    cameraLimits(extent),
  );
}

/** Vue d'où part l'arrivée animée : plus loin et plus haut, de l'autre côté du parc. */
export function introView(extent: number): CameraView {
  const home = homeView(extent);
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
export function cameraPosition(view: CameraView): [number, number, number] {
  const horizontal = view.distance * Math.cos(view.elevation);
  return [
    CAMERA_TARGET[0] + horizontal * Math.sin(view.azimuth),
    Math.max(CAMERA_TARGET[1] + view.distance * Math.sin(view.elevation), MIN_CAMERA_HEIGHT),
    CAMERA_TARGET[2] + horizontal * Math.cos(view.azimuth),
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
