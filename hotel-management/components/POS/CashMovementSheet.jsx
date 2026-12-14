// components/POS/CashMovementSheet.jsx

import React, { useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ScrollView,
  TouchableWithoutFeedback,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../../hooks/useTheme";
import { usePOS } from "../../context/POSContext";
import { useAuth } from "../../context/AuthContext";
import BackdatePicker from "../common/BackdatePicker";
import MoneyInput from "../common/MoneyInput";
import { canBackdate, PERMISSIONS } from "../../utils/permissions";

const formatKES = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const OUT_CATEGORIES = [
  { key: "OWNER_DRAW",       label: "Owner Draw" },
  { key: "PETTY_CASH",       label: "Petty Cash" },
  { key: "SUPPLIER_PAYMENT", label: "Supplier Payment" },
  { key: "SALARY_PAYMENT",   label: "Salary Payment" },
  { key: "SAFE_DROP",        label: "Safe Drop" },
  { key: "OTHER",            label: "Other" },
];

const IN_CATEGORIES = [
  { key: "SAFE_DROP", label: "Safe Drop" },
  { key: "OTHER",     label: "Other" },
];

const METHODS = [
  { key: "CASH",          label: "Cash" },
  { key: "MPESA",         label: "M-Pesa" },
  { key: "BANK_TRANSFER", label: "Bank" },
  { key: "CARD",          label: "Card" },
];

export default function CashMovementSheet({ visible, onClose, initialDirection = "OUT", onRequireSession }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { recordCashMovement, loadCashMovements, loadCashPosition, getActiveSession } = usePOS();
  const { permissions, roles } = useAuth();
  const canBackdateCash = canBackdate(permissions, roles, PERMISSIONS.POS_BACKDATE);

  const [direction, setDirection]   = useState(initialDirection);
  const [category, setCategory]     = useState(initialDirection === "IN" ? "SAFE_DROP" : "OWNER_DRAW");
  const [amount, setAmount]         = useState("");
  const [method, setMethod]         = useState("CASH");
  const [reference, setReference]   = useState("");
  const [notes, setNotes]           = useState("");
  const [occurredAt, setOccurredAt] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const categories = direction === "IN" ? IN_CATEGORIES : OUT_CATEGORIES;
  const isOut = direction === "OUT";

  useEffect(() => {
    if (visible) {
      setDirection(initialDirection);
      const list = initialDirection === "IN" ? IN_CATEGORIES : OUT_CATEGORIES;
      setCategory(list[0].key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const reset = () => {
    setDirection(initialDirection);
    setCategory(initialDirection === "IN" ? "SAFE_DROP" : "OWNER_DRAW");
    setAmount("");
    setMethod("CASH");
    setReference("");
    setNotes("");
    setOccurredAt(null);
  };

  const handleClose = () => {
    if (submitting) return;
    reset();
    onClose();
  };

  const handleDirectionChange = (dir) => {
    setDirection(dir);
    const list = dir === "IN" ? IN_CATEGORIES : OUT_CATEGORIES;
    if (!list.some((c) => c.key === category)) {
      setCategory(list[0].key);
    }
  };

  const handleSubmit = async () => {
    const value = Number(amount);
    if (!value || value <= 0) {
      Alert.alert("Invalid amount", "Enter an amount greater than zero.");
      return;
    }
    const activeSession = await getActiveSession().catch(() => null);
    if (!activeSession?.id) {
      if (onRequireSession) {
        onRequireSession();
        return;
      }
      Alert.alert("No active session", "Open a POS session before recording cash movements.");
      return;
    }

    Alert.alert(
      isOut ? "Record cash out?" : "Record cash in?",
      `KES ${formatKES(value)} — ${categories.find((c) => c.key === category)?.label ?? category}`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Confirm",
          onPress: async () => {
            try {
              setSubmitting(true);
              await recordCashMovement({
                direction,
                category,
                amount: value,
                method,
                pos_session_id: activeSession.id,
                reference: reference.trim() || null,
                notes: notes.trim() || null,
                occurred_at: occurredAt || null,
                is_backdated: Boolean(occurredAt),
              });
              reset();
              onClose();
              loadCashMovements().catch(() => {});
              loadCashPosition().catch(() => {});
            } catch (err) {
              Alert.alert("Error", err?.message || "Failed to record cash movement.");
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.overlay}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContainer}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          <TouchableWithoutFeedback onPress={handleClose}>
            <View style={styles.backdropTouchArea} />
          </TouchableWithoutFeedback>

          <View style={[
            styles.sheet,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, 12) + 16,
            },
          ]}>
            <View style={styles.handleRow}>
              <View style={[styles.handle, { backgroundColor: colors.border }]} />
            </View>

            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.text }]}>
                {isOut ? "Cash Out" : "Cash In"}
              </Text>
              <TouchableOpacity onPress={handleClose} disabled={submitting}>
                <Ionicons name="close" size={22} color={colors.tabBarInactive} />
              </TouchableOpacity>
            </View>

            {/* Direction toggle */}
            <View style={[styles.toggleRow, { borderColor: colors.border }]}>
              {[
                { key: "OUT", label: "Cash Out", icon: "arrow-up-circle-outline", color: "#FF453A" },
                { key: "IN",  label: "Cash In",  icon: "arrow-down-circle-outline", color: "#30D158" },
              ].map((t) => (
                <TouchableOpacity
                  key={t.key}
                  style={[
                    styles.toggleBtn,
                    direction === t.key && { backgroundColor: colors.accent },
                  ]}
                  onPress={() => handleDirectionChange(t.key)}
                >
                  <Ionicons
                    name={t.icon}
                    size={16}
                    color={direction === t.key ? "#fff" : colors.tabBarInactive}
                  />
                  <Text style={{
                    color: direction === t.key ? "#fff" : colors.tabBarInactive,
                    fontWeight: "600",
                    fontSize: 14,
                    marginLeft: 6,
                  }}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Category */}
            <Text style={[styles.label, { color: colors.tabBarInactive }]}>Category</Text>
            <View style={styles.chipRow}>
              {categories.map((c) => (
                <TouchableOpacity
                  key={c.key}
                  style={[
                    styles.chip,
                    {
                      borderColor: category === c.key ? colors.accent : colors.border,
                      backgroundColor: category === c.key ? colors.accent + "18" : "transparent",
                    },
                  ]}
                  onPress={() => setCategory(c.key)}
                >
                  <Text style={{
                    color: category === c.key ? colors.accent : colors.tabBarInactive,
                    fontWeight: category === c.key ? "700" : "500",
                    fontSize: 13,
                  }}>
                    {c.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Amount */}
            <Text style={[styles.label, { color: colors.tabBarInactive }]}>Amount (KES)</Text>
            <MoneyInput
              icon="cash-outline"
              placeholder="0.00"
              value={amount}
              onChangeText={setAmount}
            />

            {/* Method */}
            <Text style={[styles.label, { color: colors.tabBarInactive }]}>Method</Text>
            <View style={styles.chipRow}>
              {METHODS.map((m) => (
                <TouchableOpacity
                  key={m.key}
                  style={[
                    styles.chip,
                    {
                      borderColor: method === m.key ? colors.accent : colors.border,
                      backgroundColor: method === m.key ? colors.accent + "18" : "transparent",
                    },
                  ]}
                  onPress={() => setMethod(m.key)}
                >
                  <Text style={{
                    color: method === m.key ? colors.accent : colors.tabBarInactive,
                    fontWeight: method === m.key ? "700" : "500",
                    fontSize: 13,
                  }}>
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Reference */}
            <Text style={[styles.label, { color: colors.tabBarInactive }]}>Reference (optional)</Text>
            <TextInput
              style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
              placeholder="e.g. M-Pesa code, receipt #"
              placeholderTextColor={colors.tabBarInactive}
              value={reference}
              onChangeText={setReference}
              autoCapitalize="none"
            />

            {/* Backdate */}
            {canBackdateCash && (
              <BackdatePicker
                label="Movement date"
                value={occurredAt}
                onChange={setOccurredAt}
              />
            )}

            {/* Notes */}
            <Text style={[styles.label, { color: colors.tabBarInactive }]}>Notes (optional)</Text>
            <TextInput
              style={[styles.input, styles.inputMultiline, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
              placeholder="Reason / details"
              placeholderTextColor={colors.tabBarInactive}
              value={notes}
              onChangeText={setNotes}
              multiline
            />

            <TouchableOpacity
              style={[styles.btn, { backgroundColor: submitting ? colors.border : (isOut ? "#FF453A" : "#30D158") }]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>
                  {isOut ? "Record Cash Out" : "Record Cash In"}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay:           { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  scrollContainer:   { flexGrow: 1, justifyContent: "flex-end" },
  backdropTouchArea: { flex: 1, minHeight: 60 },
  sheet:             { paddingHorizontal: 24, paddingTop: 12, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1 },
  handleRow:         { alignItems: "center", paddingBottom: 12 },
  handle:            { width: 40, height: 4, borderRadius: 2 },
  header:            { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  title:             { fontSize: 18, fontWeight: "700" },
  toggleRow:         { flexDirection: "row", borderWidth: 1, borderRadius: 10, padding: 4, marginBottom: 16, gap: 4 },
  toggleBtn:         { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 10, borderRadius: 8 },
  label:             { fontSize: 13, marginBottom: 6 },
  chipRow:           { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  chip:              { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1 },
  input:             { borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 15, marginBottom: 14 },
  inputMultiline:    { minHeight: 70, textAlignVertical: "top" },
  btn:               { padding: 14, borderRadius: 10, alignItems: "center", marginTop: 4 },
});
