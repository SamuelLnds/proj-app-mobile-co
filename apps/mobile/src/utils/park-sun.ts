// Soleil de la vue 3D (bonus #154, D013) : fonctions pures, la scène ne fait que les afficher.

/** Heure locale du lever (h) : arc simplifié, identique tous les jours. */
export const SUNRISE_H = 6;
/** Heure locale du coucher (h). */
export const SUNSET_H = 20;
/** Hauteur maximale du soleil au zénith (rad, ≈ 65°). */
const MAX_ELEVATION = 1.13;
/** Hauteur minimale de la nuit (rad) : le soleil descend sous l'horizon sans disparaître. */
const NIGHT_ELEVATION = -0.5;
/** Éclairage ambiant : de nuit, de jour. */
const AMBIENT_NIGHT = 0.28;
const AMBIENT_DAY = 0.7;
/** Intensité maximale de la lumière directionnelle, à 1 000 W/m². */
const SUN_INTENSITY_MAX = 1.3;
/** Ensoleillement de référence (W/m²) : plein soleil. */
export const FULL_SUN_W_M2 = 1000;

export interface SunState {
  /** Hauteur du soleil au-dessus de l'horizon (rad, négative de nuit). */
  elevation: number;
  /** Direction unitaire vers le soleil : x vers l'ouest, y vers le haut, z vers le sud. */
  direction: [number, number, number];
  /** Vrai entre le lever et le coucher. */
  isDay: boolean;
  /** Intensité de la lumière directionnelle (0 de nuit). */
  intensity: number;
  /** Intensité de la lumière ambiante. */
  ambient: number;
}

/** Heure locale décimale (14,5 = 14 h 30). */
export function localHours(date: Date): number {
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

/**
 * Soleil à l'heure locale donnée. L'arc va de l'est (lever) au sud (midi) puis à l'ouest (coucher) ;
 * de nuit, le soleil repasse sous l'horizon. `irradiance` (W/m²) règle l'intensité de la lumière ;
 * absente, on suppose un ciel dégagé.
 */
export function sunState(date: Date, irradiance?: number): SunState {
  const h = localHours(date);
  const isDay = h >= SUNRISE_H && h <= SUNSET_H;
  let elevation: number;
  let azimuth: number;
  if (isDay) {
    const t = (h - SUNRISE_H) / (SUNSET_H - SUNRISE_H);
    elevation = MAX_ELEVATION * Math.sin(Math.PI * t);
    azimuth = Math.PI * t;
  } else {
    const nightLength = 24 - (SUNSET_H - SUNRISE_H);
    const since = h > SUNSET_H ? h - SUNSET_H : h + 24 - SUNSET_H;
    const t = since / nightLength;
    elevation = NIGHT_ELEVATION * Math.sin(Math.PI * t);
    azimuth = Math.PI * (1 + t);
  }
  const horizontal = Math.cos(elevation);
  // Est à -x, ouest à +x (comme l'angle des suiveurs) ; le sud est +z, vers la caméra de départ.
  const direction: [number, number, number] = [
    -Math.cos(azimuth) * horizontal,
    Math.sin(elevation),
    Math.sin(azimuth) * horizontal,
  ];
  const clear = isDay ? Math.sin(Math.PI * ((h - SUNRISE_H) / (SUNSET_H - SUNRISE_H))) : 0;
  const level =
    irradiance === undefined ? clear : Math.min(Math.max(irradiance, 0) / FULL_SUN_W_M2, 1);
  const intensity = isDay ? SUN_INTENSITY_MAX * level : 0;
  const ambient =
    AMBIENT_NIGHT + (AMBIENT_DAY - AMBIENT_NIGHT) * (isDay ? Math.max(level, 0.3) : 0);
  return { elevation, direction, isDay, intensity, ambient };
}

export interface SimulatedShadow {
  /** Décalage de l'ombre par rapport au pied du panneau (m), à l'opposé du soleil. */
  dx: number;
  dz: number;
  /** Étirement de l'ombre le long de sa direction (1 = taille du panneau). */
  stretch: number;
  /** Rotation autour de l'axe vertical (rad) qui aligne la longueur du plan sur l'ombre. */
  rotation: number;
  /** Opacité (0 de nuit ou soleil rasant). */
  opacity: number;
}

/** Hauteur de référence (m) du plan du panneau, pour décaler son ombre. */
const SHADOW_CASTER_HEIGHT = 0.9;
const SHADOW_MAX_OPACITY = 0.55;
const SHADOW_MAX_STRETCH = 3.5;

/**
 * Ombre simulée sous un panneau (sans shadow map, instable sur `expo-gl`) : un plan sombre décalé
 * à l'opposé du soleil, d'autant plus long et pâle que le soleil est bas.
 */
export function simulatedShadow(sun: Pick<SunState, "direction" | "intensity">): SimulatedShadow {
  const [sx, sy, sz] = sun.direction;
  if (sy <= 0.02 || sun.intensity <= 0) {
    return { dx: 0, dz: 0, stretch: 1, rotation: 0, opacity: 0 };
  }
  const reach = Math.min(SHADOW_CASTER_HEIGHT / sy, SHADOW_MAX_STRETCH);
  const norm = Math.hypot(sx, sz) || 1;
  const dx = (-sx / norm) * reach * 0.5;
  const dz = (-sz / norm) * reach * 0.5;
  const strength = Math.min(sun.intensity / SUN_INTENSITY_MAX, 1);
  return {
    dx,
    dz,
    stretch: Math.min(1 + reach * 0.5, SHADOW_MAX_STRETCH),
    rotation: Math.atan2(-dz, dx),
    opacity: SHADOW_MAX_OPACITY * strength * Math.min(sy * 3, 1),
  };
}
