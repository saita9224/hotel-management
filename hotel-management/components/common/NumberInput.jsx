// components/common/NumberInput.jsx
// Numeric input with decimal-pad keyboard, input sanitizing,
// optional thousand separators, unit suffix, and +/- stepper.
// Parent always receives the RAW numeric string.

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

const sanitize = (text, allowDecimal) => {
  let cleaned = String(text).replace(/[^0-9.]/g, "");
  if (!allowDecimal) {
    cleaned = cleaned.replace(/\./g, "");
    return cleaned;
  }
  const firstDot = cleaned.indexOf(".");
  if (firstDot === -1) return cleaned;
  return cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, "");
};

const formatDisplay = (raw, allowDecimal) => {
  if (raw === "" || raw == null) return "";
  const str = String(raw);
  const dotIndex = allowDecimal ? str.indexOf(".") : -1;
  const intPart = dotIndex === -1 ? str : str.slice(0, dotIndex);
  const decPart = dotIndex === -1 ? null : str.slice(dotIndex);
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart === null ? grouped : grouped + decPart;
};

export default function NumberInput({
  value,
  onChangeText,
  label,
  placeholder = "0",
  unit = null,          // suffix label e.g. "kg", "pcs"
  decimal = true,       // allow decimal point
  min = null,
  max = null,
  step = 1,             // stepper increment
  stepper = false,
  showCommas = false,
  icon = null,
  editable = true,
  error = null,
  onSubmitEditing,
  returnKeyType = "done",
  inputRef,
  autoFocus = false,
  blurOnSubmit = true,
  onFocus,
  borderColor: borderColorProp = null,
  containerStyle,
  inputStyle,
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);

  const handleChange = (text) => {
    onChangeText?.(sanitize(text, decimal));
  };

  const numericValue = parseFloat(String(value).replace(/,/g, "")) || 0;

  const stepBy = (delta) => {
    let next = numericValue + delta * step;
    if (min != null && next < min) next = min;
    if (max != null && next > max) next = max;
    // Avoid floating point noise like 0.30000000000000004
    next = parseFloat(next.toFixed(6));
    onChangeText?.(String(next));
  };

  const displayValue = showCommas ? formatDisplay(value, decimal) : (value ?? "");
  const borderColor = borderColorProp || (error ? "#E74C3C" : focused ? colors.accent : colors.border);

  const input = (
    <View
      style={[
        styles.fieldRow,
        stepper && styles.fieldRowStepper,
        {
          borderColor,
          backgroundColor: colors.background,
          opacity: editable ? 1 : 0.6,
        },
      ]}
    >
      {stepper && (
        <TouchableOpacity
          onPress={() => stepBy(-1)}
          disabled={!editable}
          style={[styles.stepBtn, { borderRightColor: colors.border }]}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="remove" size={20} color={colors.text} />
        </TouchableOpacity>
      )}

      {icon && !stepper && (
        <Ionicons name={icon} size={15} color={colors.tabBarInactive} style={styles.fieldIcon} />
      )}

      <TextInput
        ref={inputRef}
        style={[styles.fieldInput, { color: colors.text }, inputStyle]}
        placeholder={placeholder}
        placeholderTextColor={colors.tabBarInactive}
        keyboardType="decimal-pad"
        inputMode="decimal"
        value={displayValue}
        onChangeText={handleChange}
        onFocus={() => { setFocused(true); onFocus?.(); }}
        onBlur={() => setFocused(false)}
        onSubmitEditing={onSubmitEditing}
        returnKeyType={returnKeyType}
        editable={editable}
        selectTextOnFocus
        autoFocus={autoFocus}
        blurOnSubmit={blurOnSubmit}
      />

      {unit && (
        <Text style={[styles.unit, { color: colors.tabBarInactive }]}>{unit}</Text>
      )}

      {stepper && (
        <TouchableOpacity
          onPress={() => stepBy(1)}
          disabled={!editable}
          style={[styles.stepBtn, { borderLeftColor: colors.border }]}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="add" size={20} color={colors.text} />
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <View style={containerStyle}>
      {label != null && (
        <Text style={[styles.label, { color: colors.tabBarInactive }]}>{label}</Text>
      )}
      {input}
      {error != null && error !== "" && (
        <Text style={styles.errorText}>{error}</Text>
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
  fieldRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 46,
  },
  fieldRowStepper: {
    paddingHorizontal: 0,
  },
  fieldIcon: {
    marginRight: 8,
  },
  fieldInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
    textAlign: "left",
  },
  unit: {
    fontSize: 13,
    fontWeight: "600",
    marginLeft: 8,
  },
  stepBtn: {
    width: 44,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 0,
    borderRightWidth: 1,
  },
  errorText: {
    color: "#E74C3C",
    fontSize: 12,
    marginTop: 4,
  },
});
