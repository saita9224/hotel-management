// components/common/FilterChips.jsx
// Horizontally scrollable filter chips with a clear selected state.

import React from "react";
import { ScrollView, TouchableOpacity, Text, StyleSheet } from "react-native";
import { useTheme } from "../../hooks/useTheme";
import { Spacing, Radius } from "../../theme/tokens";

export default function FilterChips({ options, selected, onSelect, allLabel = "All" }) {
  const { colors } = useTheme();

  // options: [{ key, label }] — "all" is implicit via allLabel
  const chips = [{ key: "all", label: allLabel }, ...options];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}
      style={styles.scroll}
    >
      {chips.map((chip) => {
        const active = selected === chip.key || (!selected && chip.key === "all");
        return (
          <TouchableOpacity
            key={chip.key}
            style={[
              styles.chip,
              {
                backgroundColor: active ? colors.accent : colors.card,
                borderColor: active ? colors.accent : colors.border,
              },
            ]}
            onPress={() => onSelect(chip.key === "all" ? null : chip.key)}
            activeOpacity={0.7}
          >
            <Text
              style={{
                color: active ? "#fff" : colors.text,
                fontSize: 13,
                fontWeight: active ? "700" : "500",
              }}
              numberOfLines={1}
            >
              {chip.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  content: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  chip: {
    height: 34,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});
