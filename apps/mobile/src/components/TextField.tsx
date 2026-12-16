import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

import { Icon, radius, typography, useTheme } from "../theme";

type TextFieldProps = TextInputProps & {
  label: string;
  invalid?: boolean;
  /** Message d'erreur affiché sous le champ (avec une icône) : l'erreur n'est jamais signalée par la bordure seule. */
  errorMessage?: string;
};

/**
 * Champ de saisie avec libellé visible. En cas d'erreur, la bordure est renforcée et, si un
 * `errorMessage` est donné, il est écrit sous le champ et lu par le lecteur d'écran (React Native
 * n'a pas d'état « invalide » : le message sert d'indication d'accessibilité du champ).
 */
export function TextField({ label, invalid, errorMessage, style, ...props }: TextFieldProps) {
  const { colors } = useTheme();
  const hasError = !!invalid || !!errorMessage;
  return (
    <View style={styles.field}>
      <Text style={[typography.label, { color: colors.ink }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={errorMessage}
        placeholderTextColor={colors.inkMuted}
        style={[
          styles.input,
          typography.body,
          {
            color: colors.ink,
            backgroundColor: colors.surfaceRaised,
            borderColor: hasError ? colors.statusCritical : colors.lineStrong,
            borderWidth: hasError ? 2 : 1,
          },
          style,
        ]}
        {...props}
      />
      {errorMessage ? (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
          <Icon name="WarningOctagon" color={colors.statusCritical} size={16} />
          <Text style={[typography.label, styles.errorText, { color: colors.statusCritical }]}>
            {errorMessage}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  error: { flexDirection: "row", alignItems: "center", gap: 6 },
  errorText: { flex: 1 },
  input: { minHeight: 52, paddingHorizontal: 14, borderRadius: radius.sm },
});
