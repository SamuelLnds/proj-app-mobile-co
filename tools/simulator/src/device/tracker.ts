// Suiveur des panneaux (bonus #59, D038) : implémentation de référence de l'algorithme de la
// section 8 de docs/conception/02-uml.md, comparée au firmware compilé sur le poste. Aucune horloge :
// le temps et l'ensoleillement sont fournis par l'appelant.
import {
  MESSAGE_VERSION,
  TRACKER_LIGHT_DEADBAND,
  TRACKER_MAX_ANGLE_DEG,
  TRACKER_REPORT_STEP_DEG,
  TRACKER_STEP_DEG,
  TRACKER_STOW_ANGLE_DEG,
  type TrackerCommand,
  type TrackerMode,
  type TrackerState,
} from "@solar/contracts";

/** Lever et coucher du soleil simulés (h), comme la courbe d'ensoleillement (sun.ts). */
const SUNRISE_HOUR = 6;
const SUNSET_HOUR = 20;
/** Éclairement (lux) par W/m² d'ensoleillement, comme l'étalonnage du firmware. */
export const LUX_PER_W_M2 = 100;

/** Angle suivant, en degrés entiers, après un tick (section 8 de l'UML). */
export function nextTrackerAngle(
  angle: number,
  mode: TrackerMode,
  eastLux: number,
  westLux: number,
): number {
  if (mode === "stow") return TRACKER_STOW_ANGLE_DEG;
  const total = eastLux + westLux;
  if (!(total > 0)) return angle; // nuit : rien ne bouge
  const difference = (westLux - eastLux) / total;
  let next = angle;
  if (difference > TRACKER_LIGHT_DEADBAND) next += TRACKER_STEP_DEG;
  else if (difference < -TRACKER_LIGHT_DEADBAND) next -= TRACKER_STEP_DEG;
  return Math.max(-TRACKER_MAX_ANGLE_DEG, Math.min(TRACKER_MAX_ANGLE_DEG, next));
}

/** Position du soleil (°) : −90 à l'est au lever, +90 à l'ouest au coucher. */
export function sunAngleAt(hour: number): number {
  const ratio = (hour - SUNRISE_HOUR) / (SUNSET_HOUR - SUNRISE_HOUR);
  return Math.max(-90, Math.min(90, -90 + 180 * ratio));
}

/** Éclairement des photorésistances est et ouest pour un soleil et un angle de panneaux donnés. */
export function sensorLight(
  irradiance: number,
  sunAngle: number,
  panelAngle: number,
): { east: number; west: number } {
  const offset = Math.max(-90, Math.min(90, sunAngle - panelAngle));
  const sin = Math.sin((offset * Math.PI) / 180);
  const total = irradiance * LUX_PER_W_M2;
  return { east: (total * (1 - sin)) / 2, west: (total * (1 + sin)) / 2 };
}

/** Suiveur simulé : mode, commande en vigueur, angle et dernier angle publié. */
export class Tracker {
  private mode: TrackerMode = "tracking";
  private commandId: string | null = null;
  private angle = TRACKER_STOW_ANGLE_DEG;
  private lastReported = TRACKER_STOW_ANGLE_DEG;

  /** État à publier (retained). */
  state(now: Date): TrackerState {
    return {
      v: MESSAGE_VERSION,
      commandId: this.commandId,
      mode: this.mode,
      angle: this.angle,
      timestamp: now.toISOString(),
    };
  }

  /** Adopte une commande valide, applique aussitôt l'angle et renvoie l'état à publier. */
  receiveCommand(command: TrackerCommand, now: Date): TrackerState {
    this.mode = command.mode;
    this.commandId = command.id;
    if (this.mode === "stow") this.angle = TRACKER_STOW_ANGLE_DEG;
    this.lastReported = this.angle;
    return this.state(now);
  }

  /**
   * Avance d'un tick avec l'ensoleillement et l'heure simulés ; renvoie l'état à publier si l'angle
   * s'est écarté d'au moins TRACKER_REPORT_STEP_DEG du dernier publié.
   */
  tick(irradiance: number, hour: number, now: Date): TrackerState | null {
    const { east, west } = sensorLight(irradiance, sunAngleAt(hour), this.angle);
    this.angle = nextTrackerAngle(this.angle, this.mode, east, west);
    if (Math.abs(this.angle - this.lastReported) < TRACKER_REPORT_STEP_DEG) return null;
    this.lastReported = this.angle;
    return this.state(now);
  }
}
