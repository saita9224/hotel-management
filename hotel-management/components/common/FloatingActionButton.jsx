// components/common/FloatingActionButton.jsx
// Compact FAB. Respects safe-area bottom inset via `bottomOffset`.
// Parent list should add bottom padding so content scrolls clear.

import React from "react";
import { TouchableOpacity, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../hooks/useTheme";
import { Spacing, Radius } from "../../theme/tokens";

export default function FloatingActionButton({
  label,
  icon = "add",
  onPress,
  bottomOffset = 0,
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <TouchableOpacity
      style={[
        styles.fab,
        {
          backgroundColor: colors.accent,
          bottom: insets.bottom + Spacing.lg + bottomOffset,
          right: Spacing.lg,
        },
      ]}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <Ionicons name={icon} size={18} color="#fff" />
      {label ? <Text style={styles.label}>{label}</Text> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: "absolute",
    height: 48,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.pill,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  label: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 14,
  },
});
