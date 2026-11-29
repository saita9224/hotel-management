// components/common/ModuleTabs.jsx
// Reusable module tab selector. Consistent height/padding across modules.
// Supports horizontal scrolling for many/long tabs.

import React from "react";
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from "react-native";
import { useTheme } from "../../hooks/useTheme";
import { Spacing, Radius } from "../../theme/tokens";

export default function ModuleTabs({ tabs, activeKey, onChange }) {
  const { colors } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {tabs.map((tab) => {
          const active = tab.key === activeKey;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[
                styles.tab,
                {
                  backgroundColor: active ? colors.accent : "transparent",
                },
              ]}
              onPress={() => onChange(tab.key)}
              activeOpacity={0.7}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: active ? "#fff" : colors.tabBarInactive },
                ]}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    height: 44,
    justifyContent: "center",
  },
  scrollContent: {
    paddingHorizontal: Spacing.sm,
    alignItems: "center",
    gap: Spacing.sm,
  },
  tab: {
    height: 32,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.sm,
    justifyContent: "center",
    alignItems: "center",
    minWidth: 72,
  },
  tabText: {
    fontSize: 14,
    fontWeight: "600",
  },
});
