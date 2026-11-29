// components/common/StatusBadge.jsx
// Small status pill: paid, pending, open, closed, low-stock, etc.
// tone: "success" | "warning" | "danger" | "info" | "neutral"

import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { SemanticColors, Radius } from "../../theme/tokens";

const TONE_COLORS = {
  success: SemanticColors.success,
  warning: SemanticColors.warning,
  danger: SemanticColors.danger,
  info: SemanticColors.info,
  neutral: "#8E8E93",
};

export default function StatusBadge({ label, tone = "neutral" }) {
  const color = TONE_COLORS[tone] || TONE_COLORS.neutral;
  return (
    <View style={[styles.badge, { backgroundColor: color + "22", borderColor: color + "55" }]}>
      <Text style={[styles.text, { color }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignSelf: "flex-start",
  },
  text: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
});
