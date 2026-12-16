import type { LatestMeasurement } from "@solar/contracts";
import { Text } from "react-native";

import { radius, typography, useTheme } from "../theme";
import { formatPercent, formatPower, speakPower } from "../utils/format";
import { BATTERY_STATE_LABEL, batteryState, gridShare, type EnergyNode } from "../utils/park-flows";
import { Card } from "./primitives";

/**
 * Fiche de la batterie ou du poste réseau, affichée sous la vue 3D quand on touche l'un d'eux
 * (bonus #154), dans le même style que la fiche d'un panneau. Les mêmes valeurs sont ailleurs dans
 * l'app (écrans Supervision et Pilotage) : rien n'est propre à la 3D.
 */
export function EnergyCard({
  node,
  measurement,
}: {
  node: EnergyNode;
  measurement: LatestMeasurement | null | undefined;
}) {
  const { colors } = useTheme();
  const title = node === "battery" ? "Batterie" : "Poste réseau";
  let lines: string[] = [];
  let spoken = "Aucune mesure récente.";
  if (measurement) {
    if (node === "battery") {
      const state = batteryState(measurement.batteryPower);
      const power = Math.abs(measurement.batteryPower);
      lines = [
        `Niveau : ${formatPercent(measurement.batteryLevel)}`,
        state === "idle"
          ? `État : ${BATTERY_STATE_LABEL.idle}`
          : `État : ${BATTERY_STATE_LABEL[state]} à ${formatPower(power)}`,
      ];
      spoken = `Niveau ${Math.round(measurement.batteryLevel)} %. ${BATTERY_STATE_LABEL[state]}${
        state === "idle" ? "" : ` à ${speakPower(power)}`
      }.`;
    } else {
      const share = gridShare(measurement.gridPower, measurement.production);
      lines = [
        `Injection sur le réseau : ${formatPower(measurement.gridPower)}`,
        share === null
          ? "Part de la production : sans production"
          : `Part de la production : ${share} %`,
      ];
      spoken =
        `Injection sur le réseau : ${speakPower(measurement.gridPower)}. ` +
        (share === null ? "Aucune production." : `${share} % de la production.`);
    }
  }
  return (
    <Card
      accessibilityLabel={`${title}. ${spoken}`}
      style={{ borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg }}
    >
      <Text accessibilityRole="header" style={[typography.heading, { color: colors.ink }]}>
        {title}
      </Text>
      {measurement ? (
        lines.map((line) => (
          <Text key={line} style={[typography.body, { color: colors.ink }]}>
            {line}
          </Text>
        ))
      ) : (
        <Text style={[typography.body, { color: colors.ink }]}>Aucune mesure récente.</Text>
      )}
    </Card>
  );
}
