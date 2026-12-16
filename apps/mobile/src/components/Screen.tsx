import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useBrokerDown } from "../api";
import { spacing, typography, useTheme } from "../theme";
import { BrokerBanner } from "./BrokerBanner";

type ScreenProps = {
  title: string;
  subtitle?: string;
  /** Action à droite du titre (par exemple la déconnexion). */
  headerRight?: ReactNode;
  /** Contenu placé sous le titre, hors défilement (bandeau hors ligne, sélecteur). */
  headerBelow?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  /**
   * Tirer l'écran vers le bas relance **toutes** les requêtes affichées (#127) : celles de
   * l'écran, de la barre d'onglets et des onglets déjà ouverts. L'indicateur ne s'affiche que
   * pendant ce geste, jamais pendant les rafraîchissements automatiques, et reste visible jusqu'à
   * la fin de toutes les requêtes. En cas d'échec, chaque requête garde ses dernières données.
   */
  refreshable?: boolean;
  /** Action de plus pendant le geste (par exemple recharger une liste depuis sa première page). */
  onRefresh?: () => Promise<unknown>;
  /** Élément superposé (feuille du bas, dialogue). */
  overlay?: ReactNode;
  /** Appelé quand le défilement approche du bas de l'écran (chargement de la page suivante). */
  onEndReached?: () => void;
};

/** Distance du bas (px) à partir de laquelle `onEndReached` est appelé. */
const END_REACHED_THRESHOLD = 200;

/** Gabarit d'écran : marges de la charte, titre, défilement, tirer pour rafraîchir. */
export function Screen({
  title,
  subtitle,
  headerRight,
  headerBelow,
  children,
  scroll = true,
  refreshable = false,
  onRefresh,
  overlay,
  onEndReached,
}: ScreenProps) {
  const { colors } = useTheme();
  const client = useQueryClient();
  const [pulling, setPulling] = useState(false);
  const brokerDown = useBrokerDown();
  const canRefresh = refreshable || !!onRefresh;
  const refresh = () => {
    if (!canRefresh) return;
    setPulling(true);
    void Promise.allSettled([
      refreshable ? client.refetchQueries({ type: "active" }) : null,
      onRefresh?.(),
    ]).finally(() => setPulling(false));
  };
  const content = <View style={styles.content}>{children}</View>;
  return (
    <SafeAreaView edges={["top"]} style={[styles.root, { backgroundColor: colors.surface }]}>
      <View style={styles.header}>
        <View style={styles.titles}>
          <Text accessibilityRole="header" style={[typography.title, { color: colors.ink }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[typography.label, { color: colors.inkMuted }]}>{subtitle}</Text>
          ) : null}
        </View>
        {headerRight}
      </View>
      {brokerDown || headerBelow ? (
        <View style={styles.below}>
          {brokerDown ? <BrokerBanner /> : null}
          {headerBelow}
        </View>
      ) : null}
      {scroll ? (
        <ScrollView
          testID="screen-scroll"
          contentContainerStyle={styles.scroll}
          scrollEventThrottle={100}
          onScroll={
            onEndReached
              ? ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
                  if (
                    contentOffset.y + layoutMeasurement.height >=
                    contentSize.height - END_REACHED_THRESHOLD
                  ) {
                    onEndReached();
                  }
                }
              : undefined
          }
          refreshControl={
            canRefresh ? (
              <RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={colors.primary} />
            ) : undefined
          }
        >
          {content}
        </ScrollView>
      ) : (
        <View style={[styles.flex, styles.scroll]}>{content}</View>
      )}
      {overlay}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[2],
    paddingHorizontal: spacing[4],
    paddingTop: spacing[4],
    paddingBottom: spacing[2],
  },
  titles: { flex: 1, gap: 2 },
  below: { paddingHorizontal: spacing[4], paddingBottom: spacing[2], gap: spacing[2] },
  scroll: { paddingHorizontal: spacing[4], paddingTop: spacing[2], paddingBottom: spacing[6] },
  content: { gap: spacing[4], flexGrow: 1 },
});
