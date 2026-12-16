import type { SiteDetail, TrackerCommandRecord, TrackerMode } from "@solar/contracts";
import { StyleSheet, Text, View } from "react-native";

import { spacing, typography, useTheme } from "../theme";
import { formatTime } from "../utils/format";
import { Button, Card, SectionTitle, StatusChip, type Tone } from "./primitives";

const MODE_LABEL: Record<TrackerMode, string> = {
  tracking: "Suivi du soleil",
  stow: "Position de sécurité",
};

/** Inclinaison des panneaux, en toutes lettres (« 25° vers l'ouest », « à plat (0°) »). */
export function describeAngle(angle: number): string {
  if (angle > 0) return `inclinés de ${angle}° vers l'ouest`;
  if (angle < 0) return `inclinés de ${-angle}° vers l'est`;
  return "à plat (0°)";
}

/** Bandeau du résultat d'une commande envoyée depuis cet écran, une fois l'objet fixé. */
export function trackerResultBanner(record: TrackerCommandRecord) {
  if (record.status === "applied") {
    return {
      tone: "normal" as Tone,
      title:
        record.mode === "stow"
          ? "Position de sécurité confirmée par l'objet"
          : "Suivi du soleil confirmé par l'objet",
      text:
        record.mode === "stow"
          ? "Les panneaux sont à plat."
          : "Les panneaux suivent de nouveau le soleil.",
    };
  }
  if (record.status === "no_response") {
    return {
      tone: "critical" as Tone,
      title: "L'objet n'a pas confirmé la commande",
      text: "Elle sera appliquée à son retour.",
    };
  }
  return null;
}

type TrackerCardProps = {
  site: SiteDetail;
  /** Exploitant : les boutons sont affichés. */
  canCommand: boolean;
  /** Réseau absent, objet hors ligne ou consigne en attente : boutons désactivés. */
  disabled: boolean;
  sending: boolean;
  onCommand: (mode: TrackerMode) => void;
};

/**
 * Orientation des panneaux (bonus #59, D038) : mode et angle du suiveur, et pour l'exploitant les
 * commandes « Suivre le soleil » et « Position de sécurité », confirmées par l'objet.
 */
export function TrackerCard({ site, canCommand, disabled, sending, onCommand }: TrackerCardProps) {
  const { colors } = useTheme();
  const state = site.trackerState;
  const command = site.currentTrackerCommand;
  const pending = command?.status === "sent";
  const offline = site.deviceStatus !== "online";

  const chip: { tone: Tone; label: string; icon?: "Sun" | "Lock" | "Clock" } | null = offline
    ? { tone: "nodata", label: "Dernier état connu", icon: "Clock" }
    : pending
      ? { tone: "neutral", label: "En attente", icon: "Clock" }
      : state?.mode === "stow"
        ? { tone: "neutral", label: MODE_LABEL.stow, icon: "Lock" }
        : state
          ? { tone: "normal", label: MODE_LABEL.tracking, icon: "Sun" }
          : null;

  const line = pending
    ? `Commande envoyée à ${formatTime(command.createdAt)} (${MODE_LABEL[command.mode].toLowerCase()}). En attente de la confirmation de l'objet.`
    : state
      ? `Panneaux ${describeAngle(state.angle)}.`
      : "Aucun état reçu du suiveur.";

  const current = state?.mode;
  const buttonsDisabled = disabled || pending || sending;

  return (
    <Card>
      <View style={[styles.row, styles.between]}>
        <SectionTitle>Orientation des panneaux</SectionTitle>
        {chip ? <StatusChip tone={chip.tone} label={chip.label} icon={chip.icon} /> : null}
      </View>
      <Text style={[typography.body, { color: colors.ink }]}>{line}</Text>
      {canCommand ? (
        <View style={styles.row}>
          <View style={styles.flex}>
            <Button
              label="Suivre le soleil"
              variant="secondary"
              disabled={buttonsDisabled || current === "tracking"}
              onPress={() => onCommand("tracking")}
            />
          </View>
          <View style={styles.flex}>
            <Button
              label="Position de sécurité"
              variant="secondary"
              disabled={buttonsDisabled || current === "stow"}
              onPress={() => onCommand("stow")}
            />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing[2] },
  between: { justifyContent: "space-between", flexWrap: "wrap" },
  flex: { flex: 1 },
});
