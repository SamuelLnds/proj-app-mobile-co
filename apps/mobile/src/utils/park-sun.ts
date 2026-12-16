// Soleil de la vue 3D (bonus #154, D013) : fonctions pures, la scène ne fait que les afficher.

import { TABLE_AXIS_HEIGHT } from "./park-tracker";

/** Heure locale du lever (h) : arc simplifié, identique tous les jours. */
export const SUNRISE_H = 6;
/** Heure locale du coucher (h). */
export const SUNSET_H = 20;
/** Hauteur maximale du soleil au zénith (rad, ≈ 65°). */
const MAX_ELEVATION = 1.13;
/** Hauteur minimale de la nuit (rad) : le soleil descend sous l'horizon sans disparaître. */
const NIGHT_ELEVATION = -0.5;
/** Éclairage ambiant : de nuit, de jour. */
// La lisibilité ne dépend jamais de la mesure : éclairages de base fixes, de jour comme de nuit.
const AMBIENT_NIGHT = 0.5;
const AMBIENT_DAY = 0.6;
const HEMISPHERE_NIGHT = 0.55;
const HEMISPHERE_DAY = 0.9;
/** Intensité de la lumière directionnelle de jour : de 0,4 (ciel couvert) à 1,6 (plein soleil). */
const SUN_INTENSITY_MIN = 0.4;
const SUN_INTENSITY_MAX = 1.6;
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
  /** Intensité de la lumière ambiante (jamais sous 0,5). */
  ambient: number;
  /** Intensité de la lumière hémisphérique ciel/sol (jamais sous 0,55). */
  hemisphere: number;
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
  const intensity = isDay ? SUN_INTENSITY_MIN + (SUN_INTENSITY_MAX - SUN_INTENSITY_MIN) * level : 0;
  // Seule la position du soleil (jamais la mesure) règle l'éclairage de base.
  const ambient = AMBIENT_NIGHT + (AMBIENT_DAY - AMBIENT_NIGHT) * clear;
  const hemisphere = HEMISPHERE_NIGHT + (HEMISPHERE_DAY - HEMISPHERE_NIGHT) * clear;
  return { elevation, direction, isDay, intensity, ambient, hemisphere };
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
const SHADOW_CASTER_HEIGHT = TABLE_AXIS_HEIGHT;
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

export interface SkyMix {
  /** Poids du ciel de jour, du crépuscule (ou de l'aube) et de la nuit ; leur somme vaut 1. */
  day: number;
  dusk: number;
  night: number;
}

const smooth = (value: number, from: number, to: number) => {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Teinte du ciel selon la hauteur du soleil : jour clair, aube ou crépuscule orangé, nuit bleue. */
export function skyMix(sun: Pick<SunState, "elevation">): SkyMix {
  const day = smooth(sun.elevation, 0.08, 0.4);
  const night = smooth(-sun.elevation, 0.02, 0.3) * (1 - day);
  return { day, dusk: 1 - day - night, night };
}

/**
 * Direction du disque solaire dessiné dans le ciel : il garde la course est-ouest du vrai soleil
 * mais reste dans le champ de la vue de départ (une caméra qui regarde le parc depuis le sud a le
 * vrai soleil dans le dos). `heading` : azimut vers lequel regarde la vue de départ (rad, comme
 * l'azimut de la caméra + π). `null` de nuit. La lumière et les ombres, elles, suivent le vrai soleil.
 */
export function skyDiscDirection(date: Date, heading: number): [number, number, number] | null {
  const h = localHours(date);
  if (h < SUNRISE_H || h > SUNSET_H) return null;
  const t = (h - SUNRISE_H) / (SUNSET_H - SUNRISE_H);
  // Le matin à droite (est), le soir à gauche (ouest) de la vue.
  const yaw = heading - (0.5 - t) * 0.8;
  const elevation = 0.08 + 0.025 * Math.sin(Math.PI * t);
  const horizontal = Math.cos(elevation);
  return [Math.sin(yaw) * horizontal, Math.sin(elevation), Math.cos(yaw) * horizontal];
}
