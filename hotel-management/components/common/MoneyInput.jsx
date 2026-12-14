// components/common/MoneyInput.jsx
// Currency input with decimal-pad keyboard, live thousand separators,
// currency prefix, and optional quick-amount chips.
// Parent always receives the RAW numeric string (e.g. "12500.50") —
// commas are display-only.

import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";

// Strip everything except digits and at most one decimal point.
const sanitize = (text) => {
  const cleaned = String(text).replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned;
  return cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, "");
};

// "12500.50" -> "12,500.50" ; preserves a trailing "." while typing.
const formatDisplay = (raw) => {
  if (raw === "" || raw == null) return "";
  const str = String(raw);
  const dotIndex = str.indexOf(".");
  const intPart = dotIndex === -1 ? str : str.slice(0, dotIndex);
  const decPart = dotIndex === -1 ? null : str.slice(dotIndex); // includes "."
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart === null ? grouped : grouped + decPart;
};

export default function MoneyInput({
  value,
  onChangeText,
  label,
  placeholder = "0.00",
  currency = "KES",
  optional = false,
  editable = true,
  error = null,
  icon = "cash-outline",
  onSubmitEditing,
  returnKeyType = "done",
  inputRef,
  autoFocus = false,
  blurOnSubmit = true,
  maxValue = null,
  quickAmounts = null, // array of numbers or { label, value }
  onQuickAmount,
  containerStyle,
  inputStyle,
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);

  const handleChange = (text) => {
    const raw = sanitize(text);
    onChangeText?.(raw);
  };

  const displayValue = focused || value ? formatDisplay(value) : "";

  const borderColor = error ? "#E74C3C" : focused ? colors.accent : colors.border;

  return (
    <View style={containerStyle}>
      {label != null && (
        <Text style={[styles.label, { color: colors.tabBarInactive }]}>
          {label}
          {optional && <Text style={styles.optionalTag}> (optional)</Text>}
        </Text>
      )}

      <View
        style={[
          styles.fieldRow,
          {
            borderColor,
            backgroundColor: colors.background,
            opacity: editable ? 1 : 0.6,
          },
        ]}
      >
        {icon && (
          <Ionicons
            name={icon}
            size={16}
            color={colors.tabBarInactive}
            style={styles.fieldIcon}
          />
        )}
        <Text style={[styles.currency, { color: colors.tabBarInactive }]}>{currency}</Text>
        <TextInput
          ref={inputRef}
          style={[styles.fieldInput, { color: colors.text }, inputStyle]}
          placeholder={placeholder}
          placeholderTextColor={colors.tabBarInactive}
          keyboardType="decimal-pad"
          inputMode="decimal"
          value={displayValue}
          onChangeText={handleChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={returnKeyType}
          editable={editable}
          selectTextOnFocus
          autoFocus={autoFocus}
          blurOnSubmit={blurOnSubmit}
        />
      </View>

      {error != null && error !== "" && (
        <Text style={styles.errorText}>{error}</Text>
      )}

      {quickAmounts && quickAmounts.length > 0 && (
        <View style={styles.chipsRow}>
          {quickAmounts.map((item, idx) => {
            const chipValue = typeof item === "object" ? item.value : item;
            const chipLabel = typeof item === "object" ? item.label : formatDisplay(String(item));
            return (
              <TouchableOpacity
                key={idx}
                style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.card }]}
                onPress={() => {
                  const raw = String(chipValue);
                  onChangeText?.(raw);
                  onQuickAmount?.(raw);
                }}
              >
                <Text style={{ color: colors.text, fontWeight: "600", fontSize: 12 }}>
                  {chipLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  optionalTag: {
    fontSize: 11,
    fontWeight: "400",
    textTransform: "none",
  },
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 46,
  },
  fieldIcon: {
    marginRight: 8,
  },
  currency: {
    fontSize: 13,
    fontWeight: "700",
    marginRight: 8,
  },
  fieldInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  errorText: {
    color: "#E74C3C",
    fontSize: 12,
    marginTop: 4,
  },
  chipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
  },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
});
