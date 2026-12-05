// components/common/SearchSuggestions.jsx
// Dropdown suggestions for search fields. Suggestions are supplied by the
// parent from already-loaded local/server data.

import React from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Keyboard,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "../../hooks/useTheme";
import { Radius, Spacing, touchTarget } from "../../theme/tokens";

export default function SearchSuggestions({
  suggestions = [],
  onSelect,
  visible = true,
  style,
}) {
  const { colors } = useTheme();

  if (!visible || suggestions.length === 0) return null;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.card,
          borderColor: colors.border,
        },
        style,
      ]}
    >
      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
      >
        {suggestions.map((item, index) => {
          const isLast = index === suggestions.length - 1;
          return (
            <TouchableOpacity
              key={item.id ?? item.title}
              style={[
                styles.row,
                !isLast && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: colors.border,
                },
              ]}
              onPress={() => {
                Keyboard.dismiss();
                onSelect?.(item);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Use ${item.title}`}
            >
              <Ionicons
                name={item.icon ?? "search-outline"}
                size={18}
                color={colors.accent}
                style={styles.icon}
              />
              <View style={styles.textWrap}>
                <Text
                  style={[styles.title, { color: colors.text }]}
                  numberOfLines={1}
                >
                  {item.title}
                </Text>
                {item.subtitle ? (
                  <Text
                    style={[styles.subtitle, { color: colors.tabBarInactive }]}
                    numberOfLines={1}
                  >
                    {item.subtitle}
                  </Text>
                ) : null}
              </View>
              {item.rightLabel ? (
                <Text style={[styles.rightLabel, { color: colors.accent }]}>
                  {item.rightLabel}
                </Text>
              ) : (
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={colors.tabBarInactive}
                />
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderRadius: Radius.md,
    overflow: "hidden",
  },
  scroll: {
    maxHeight: 220,
  },
  row: {
    minHeight: touchTarget,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    gap: Spacing.sm,
  },
  icon: {
    width: 22,
    textAlign: "center",
  },
  textWrap: {
    flex: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: "700",
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  rightLabel: {
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
  },
});
