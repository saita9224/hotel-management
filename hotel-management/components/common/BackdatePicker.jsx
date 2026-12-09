// components/common/BackdatePicker.jsx
// Date/time picker for backdating business transactions.
// Emits an ISO-8601 datetime via onChange(isoString | null).
// null = "now" (no backdating). Past dates require the caller to have
// already gated on the relevant *.backdate permission.

import React, { useMemo, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, TextInput } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";

const MAX_BACKDATE_DAYS = 31;

const pad = (n) => String(n).padStart(2, "0");

const parseISODate = (iso) => {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const isSameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

// Quick time presets for backdated entries (24h "HH:MM")
const TIME_PRESETS = [
  { label: "Morning", time: "09:00" },
  { label: "Midday",  time: "13:00" },
  { label: "Evening", time: "18:00" },
  { label: "Night",   time: "21:00" },
];

/**
 * @param {object} props
 * @param {string|null} props.value - ISO datetime string or null (= now)
 * @param {(iso: string|null) => void} props.onChange
 * @param {boolean} [props.allowTime=true] - show time presets (false for date-only fields like expense_date)
 * @param {string} [props.label]
 */
export default function BackdatePicker({ value, onChange, allowTime = true, label }) {
  const { colors } = useTheme();
  const [customDate, setCustomDate] = useState("");
  const [customTime, setCustomTime] = useState("");
  const [showCustom, setShowCustom] = useState(false);

  const today = useMemo(() => startOfDay(new Date()), []);
  const yesterday = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() - 1);
    return d;
  }, [today]);
  const minDate = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() - MAX_BACKDATE_DAYS);
    return d;
  }, [today]);

  const selectedDate = useMemo(() => {
    if (!value) return null;
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : startOfDay(d);
  }, [value]);

  const selectedTime = useMemo(() => {
    if (!value) return null;
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }, [value]);

  const emit = (date, time) => {
    if (!date) {
      onChange(null);
      return;
    }
    const [hh, mm] = (time || "12:00").split(":").map(Number);
    const dt = new Date(date);
    dt.setHours(Number.isFinite(hh) ? hh : 12, Number.isFinite(mm) ? mm : 0, 0, 0);
    // Clamp: never emit a future timestamp
    if (dt > new Date()) {
      const now = new Date();
      dt.setHours(now.getHours(), now.getMinutes(), 0, 0);
    }
    onChange(dt.toISOString());
  };

  const pickPreset = (date, time) => {
    setShowCustom(false);
    setCustomDate("");
    setCustomTime("");
    emit(date, time);
  };

  const applyCustom = () => {
    const trimmed = customDate.trim();
    if (!trimmed) return;
    const parsed = parseISODate(trimmed);
    if (isNaN(parsed.getTime())) return;
    if (parsed > today) return; // no future dates
    if (parsed < minDate) return; // beyond 31-day window
    emit(parsed, customTime.trim() || "12:00");
  };

  const isActive = (date) => selectedDate && isSameDay(selectedDate, date);

  const chip = (active) => [
    styles.chip,
    {
      borderColor: active ? colors.accent : colors.border,
      backgroundColor: active ? colors.accent + "18" : "transparent",
    },
  ];

  const chipText = (active) => ({
    color: active ? colors.accent : colors.tabBarInactive,
    fontWeight: active ? "700" : "500",
    fontSize: 13,
  });

  return (
    <View style={styles.wrap}>
      {label ? <Text style={[styles.label, { color: colors.tabBarInactive }]}>{label}</Text> : null}

      <View style={styles.row}>
        <TouchableOpacity style={chip(!selectedDate)} onPress={() => pickPreset(null, null)}>
          <Text style={chipText(!selectedDate)}>Now</Text>
        </TouchableOpacity>
        <TouchableOpacity style={chip(isActive(today))} onPress={() => pickPreset(today, selectedTime || "12:00")}>
          <Text style={chipText(isActive(today))}>Today</Text>
        </TouchableOpacity>
        <TouchableOpacity style={chip(isActive(yesterday))} onPress={() => pickPreset(yesterday, selectedTime || "12:00")}>
          <Text style={chipText(isActive(yesterday))}>Yesterday</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={chip(showCustom || (selectedDate && !isActive(today) && !isActive(yesterday)))}
          onPress={() => setShowCustom((s) => !s)}
        >
          <Ionicons name="calendar-outline" size={14} color={colors.tabBarInactive} />
          <Text style={[chipText(showCustom), { marginLeft: 4 }]}>Pick date</Text>
        </TouchableOpacity>
      </View>

      {allowTime && selectedDate ? (
        <View style={[styles.row, { marginTop: 8 }]}>
          {TIME_PRESETS.map((t) => {
            const active = selectedTime === t.time;
            return (
              <TouchableOpacity key={t.time} style={chip(active)} onPress={() => emit(selectedDate, t.time)}>
                <Text style={chipText(active)}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      {showCustom ? (
        <View style={[styles.customBox, { borderColor: colors.border, backgroundColor: colors.background }]}>
          <Text style={[styles.customHint, { color: colors.tabBarInactive }]}>
            Date (YYYY-MM-DD, up to {MAX_BACKDATE_DAYS} days back)
          </Text>
          <TextInput
            style={[styles.input, { borderColor: colors.border, color: colors.text }]}
            placeholder="2026-12-05"
            placeholderTextColor={colors.tabBarInactive}
            value={customDate}
            onChangeText={setCustomDate}
            autoCapitalize="none"
            keyboardType="numbers-and-punctuation"
          />
          {allowTime ? (
            <>
              <Text style={[styles.customHint, { color: colors.tabBarInactive, marginTop: 8 }]}>Time (HH:MM, optional)</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.border, color: colors.text }]}
                placeholder="18:30"
                placeholderTextColor={colors.tabBarInactive}
                value={customTime}
                onChangeText={setCustomTime}
                autoCapitalize="none"
                keyboardType="numbers-and-punctuation"
              />
            </>
          ) : null}
          <TouchableOpacity
            style={[styles.applyBtn, { backgroundColor: colors.accent }]}
            onPress={applyCustom}
          >
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}>Apply</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {selectedDate ? (
        <View style={[styles.backdatedNote, { backgroundColor: "#FF9F0A18" }]}>
          <Ionicons name="time-outline" size={13} color="#FF9F0A" />
          <Text style={{ color: "#FF9F0A", fontSize: 12, marginLeft: 6, flex: 1 }}>
            Backdated to {selectedDate.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" })}
            {allowTime && selectedTime ? ` · ${selectedTime}` : ""} — will update that day&apos;s reports &amp; cash-up.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 14 },
  label: { fontSize: 13, marginBottom: 6 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  customBox: { marginTop: 10, borderWidth: 1, borderRadius: 10, padding: 12 },
  customHint: { fontSize: 12, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 14 },
  applyBtn: { marginTop: 10, paddingVertical: 10, borderRadius: 8, alignItems: "center" },
  backdatedNote: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
  },
});
