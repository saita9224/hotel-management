// components/common/ScreenHeader.jsx
// Consistent screen title + optional subtitle spacing.

import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useTheme } from "../../hooks/useTheme";
import { Spacing, Typography } from "../../theme/tokens";

export default function ScreenHeader({ title, subtitle, right }) {
  const { colors } = useTheme();

  return (
    <View style={styles.container}>
      <View style={styles.textWrap}>
        <Text style={[Typography.screenTitle, { color: colors.text }]}>{title}</Text>
        {subtitle ? (
          <Text style={[Typography.secondary, { color: colors.tabBarInactive, marginTop: Spacing.xs }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  textWrap: { flex: 1 },
});
