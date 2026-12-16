// Flux d'énergie et teintes de la vue 3D (bonus #154, D013) : fonctions pures.
import { DEFAULT_PANEL_RATED_POWER_W } from "@solar/contracts";

import { speakPower } from "./format";

/** Puissance en dessous de laquelle un flux n'est pas affiché (W). */
export const MIN_FLOW_W = 20;
/** Particules par flux à pleine puissance ; trois flux au plus, soit 60 particules. */
export const MAX_PARTICLES_PER_FLOW = 20;

export type FlowId = "panelsToBattery" | "batteryToGrid" | "panelsToGrid";

export interface EnergyFlow {
  id: FlowId;
  from: "panels" | "battery";
  to: "battery" | "grid";
  watts: number;
  /** Part de la puissance de référence (0 à 1). */
  share: number;
  /** Nombre de particules affichées. */
  particles: number;
  /** Vitesse du flux (parcours complets par seconde). */
  speed: number;
}

export interface FlowInput {
  /** Positif = charge de la batterie, négatif = décharge. */
  batteryPower: number;
  /** Puissance injectée sur le réseau (≥ 0). */
  gridPower: number;
}

function makeFlow(
  id: FlowId,
  from: EnergyFlow["from"],
  to: EnergyFlow["to"],
  watts: number,
  referenceW: number,
): EnergyFlow | null {
  if (!(watts >= MIN_FLOW_W)) return null;
  const share = Math.min(watts / Math.max(referenceW, 1), 1);
  return {
    id,
    from,
    to,
    watts,
    share,
    particles: Math.max(3, Math.ceil(share * MAX_PARTICLES_PER_FLOW)),
    speed: 0.25 + share * 0.45,
  };
}

/**
 * Flux de la dernière mesure : les panneaux chargent la batterie (`batteryPower` > 0) ; une
 * décharge (`batteryPower` < 0) part de la batterie vers le réseau ; le reste de l'injection
 * (`gridPower`) vient des panneaux. `referenceW` (puissance crête du site) donne la proportion.
 */
export function energyFlows(input: FlowInput, referenceW: number): EnergyFlow[] {
  const charge = Math.max(input.batteryPower, 0);
  const discharge = Math.max(-input.batteryPower, 0);
  const fromPanelsToGrid = Math.max(input.gridPower - discharge, 0);
  return [
    makeFlow("panelsToBattery", "panels", "battery", charge, referenceW),
    makeFlow("batteryToGrid", "battery", "grid", discharge, referenceW),
    makeFlow("panelsToGrid", "panels", "grid", fromPanelsToGrid, referenceW),
  ].filter((flow): flow is EnergyFlow => flow !== null);
}

/** Niveau de la batterie (0 à 1) pour la hauteur du remplissage du conteneur. */
export function batteryFill(levelPct: number): number {
  return Math.min(Math.max(levelPct, 0), 100) / 100;
}

/** Production d'un panneau rapportée à sa puissance nominale (0 à 1) : teinte des cellules. */
export function productionRatio(
  watts: number | null,
  ratedW: number = DEFAULT_PANEL_RATED_POWER_W,
): number {
  if (watts === null || !(watts > 0)) return 0;
  return Math.min(watts / ratedW, 1);
}

/** Positions des éléments de la scène (m), selon l'étendue du parc. */
export function sceneNodes(extent: number) {
  const x = -(extent + 3);
  return {
    battery: [x, 0, -extent * 0.35] as [number, number, number],
    grid: [x, 0, extent * 0.35] as [number, number, number],
    panels: [0, 1.4, 0] as [number, number, number],
  };
}

/** Phrase lue par le lecteur d'écran : niveau de batterie et sens des flux. */
export function describeEnergy(batteryLevel: number, input: FlowInput): string {
  const level = `Batterie à ${Math.round(batteryLevel)} %`;
  const battery =
    input.batteryPower >= MIN_FLOW_W
      ? `en charge à ${speakPower(input.batteryPower)}`
      : input.batteryPower <= -MIN_FLOW_W
        ? `en décharge à ${speakPower(-input.batteryPower)}`
        : "au repos";
  const grid =
    input.gridPower >= MIN_FLOW_W
      ? `Réseau : ${speakPower(input.gridPower)} injectés`
      : "Réseau : aucune injection";
  return `${level}, ${battery}. ${grid}.`;
}
