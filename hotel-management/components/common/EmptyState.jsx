// components/common/EmptyState.jsx
// Consistent no-data presentation with optional CTA.

import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import { Spacing, Radius, Typography } from "../../theme/tokens";

export default function EmptyState({
  icon = "file-tray-outline",
  title,
  description,
  actionLabel,
  onAction,
}) {
  const { colors } = useTheme();

  return (
    <View style={styles.container}>
      <View style={[styles.iconWrap, { backgroundColor: colors.card }]}>
        <Ionicons name={icon} size={36} color={colors.tabBarInactive} />
      </View>
      {title ? (
        <Text style={[Typography.cardHeading, { color: colors.text, marginTop: Spacing.md, textAlign: "center" }]}>
          {title}
        </Text>
      ) : null}
      {description ? (
        <Text
          style={[Typography.secondary, { color: colors.tabBarInactive, marginTop: Spacing.xs, textAlign: "center", maxWidth: 280 }]}
        >
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <TouchableOpacity
          style={[styles.action, { backgroundColor: colors.accent }]}
          onPress={onAction}
          activeOpacity={0.8}
        >
          <Text style={{ color: "#fff", fontWeight: "700", fontSize: 14 }}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.xl,
  },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: Radius.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  action: {
    marginTop: Spacing.lg,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.xl,
    borderRadius: Radius.md,
  },
});
