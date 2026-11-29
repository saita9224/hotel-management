// components/common/SummaryCard.jsx
// Stat card: optional icon, prominent value, descriptive label.
// Tappable when onPress is provided.

import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import { Spacing, Radius, Typography } from "../../theme/tokens";

export default function SummaryCard({ icon, iconColor, value, label, onPress, style }) {
  const { colors } = useTheme();

  const content = (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }, style]}>
      {icon ? (
        <View style={[styles.iconWrap, { backgroundColor: (iconColor || colors.accent) + "22" }]}>
          <Ionicons name={icon} size={18} color={iconColor || colors.accent} />
        </View>
      ) : null}
      <Text style={[Typography.primaryValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={[Typography.label, { color: colors.tabBarInactive }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity onPress={onPress} activeOpacity={0.7} style={styles.flex}>
        {content}
      </TouchableOpacity>
    );
  }
  return content;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
    alignItems: "flex-start",
    gap: Spacing.xs,
    minHeight: 96,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: Spacing.xs,
  },
});
