// Géométrie des suiveurs mono-axe de la vue 3D (bonus #154) : fonctions pures.
import { TRACKER_MAX_ANGLE_DEG } from "@solar/contracts";

/** Largeur de la table (perpendiculaire à l'axe nord-sud : deux modules côte à côte), profondeur le long de l'axe (m). */
export const TABLE_WIDTH = 3.6;
export const TABLE_DEPTH = 1.3;
/** Épaisseur du cadre (m). */
export const TABLE_THICKNESS = 0.08;
/** Garde au sol minimale du bord bas à l'inclinaison maximale (m). */
export const MIN_GROUND_CLEARANCE = 0.3;

/**
 * Hauteur minimale de l'axe de rotation (m) pour que le bord bas de la table reste à `clearance`
 * du sol à l'angle maximal : demi-largeur × sin(angle) + demi-épaisseur × cos(angle) + garde.
 */
export function minAxisHeight(
  halfWidth: number,
  maxAngleDeg: number,
  clearance: number = MIN_GROUND_CLEARANCE,
  thickness: number = TABLE_THICKNESS,
): number {
  const a = (Math.abs(maxAngleDeg) * Math.PI) / 180;
  return halfWidth * Math.sin(a) + (thickness / 2) * Math.cos(a) + clearance;
}

/** Hauteur de l'axe : au moins 1,5 m, relevée au besoin pour garder la garde au sol. */
export const TABLE_AXIS_HEIGHT = Math.max(
  1.5,
  minAxisHeight(TABLE_WIDTH / 2, TRACKER_MAX_ANGLE_DEG),
);

/** Hauteur du point le plus bas de la table (m) pour un angle donné (°), axe à `axisHeight`. */
export function lowestPoint(angleDeg: number, axisHeight: number = TABLE_AXIS_HEIGHT): number {
  const a = (Math.abs(angleDeg) * Math.PI) / 180;
  return axisHeight - ((TABLE_WIDTH / 2) * Math.sin(a) + (TABLE_THICKNESS / 2) * Math.cos(a));
}
