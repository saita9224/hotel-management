// components/POS/CloseSessionModal.jsx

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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "../../hooks/useTheme";
import { usePOS } from "../../context/POSContext";
import MoneyInput from "../common/MoneyInput";

const formatKES = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export default function CloseSessionModal({ visible, onClose }) {
  const { colors } = useTheme();
  const { session, closeSession, getSummary, loadCashPosition } = usePOS();
  const insets = useSafeAreaInsets();
  const [closingCash, setClosingCash] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cashPos, setCashPos] = useState(null);
  const [loadingPosition, setLoadingPosition] = useState(false);

  const { totalSales } = getSummary();

  useEffect(() => {
    if (!visible || !session?.id) {
      setCashPos(null);
      return;
    }
    let cancelled = false;
    setLoadingPosition(true);
    loadCashPosition({ posSessionId: session.id })
      .then((report) => { if (!cancelled) setCashPos(report); })
      .catch(() => { if (!cancelled) setCashPos(null); })
      .finally(() => { if (!cancelled) setLoadingPosition(false); });
    return () => { cancelled = true; };
  }, [visible, session?.id]);

  const countedCash = Number(closingCash || 0);
  // variance = closing_cash - expected_cash (positive = overage)
  const variance = cashPos ? countedCash - Number(cashPos.expected_cash || 0) : null;
  const hasVariance = variance != null && Math.abs(variance) > 0.005;

  const handleCloseModal = () => {
    if (submitting) return;
    setClosingCash("");
    onClose();
  };

  const handleClose = async () => {
    const cash = Number(closingCash || 0);
    if (cash < 0) return Alert.alert("Invalid", "Closing cash cannot be negative.");

    Alert.alert(
      "Close Session?",
      `You are about to close this session with KES ${formatKES(cash)} in closing cash.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Close Session",
          style: "destructive",
          onPress: async () => {
            try {
              setSubmitting(true);
              await closeSession(cash);
              setClosingCash("");
              onClose();
            } catch (err) {
              Alert.alert("Error", err?.message || "Failed to close session.");
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  };

  if (!session) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={handleCloseModal}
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
          <TouchableWithoutFeedback onPress={handleCloseModal}>
            <View style={styles.backdropTouchArea} />
          </TouchableWithoutFeedback>

          <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(insets.bottom + 12, Platform.OS === "ios" ? 34 : 24) }]}>
            <View style={styles.handleRow}>
              <View style={[styles.handle, { backgroundColor: colors.border }]} />
            </View>

            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.text }]}>Close Session</Text>
              <TouchableOpacity onPress={handleCloseModal} disabled={submitting}>
                <Ionicons name="close" size={22} color={colors.tabBarInactive} />
              </TouchableOpacity>
            </View>

            {/* Cash-up summary */}
            <View style={[styles.summaryBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
              {cashPos ? (
                <>
                  <View style={styles.summaryRow}>
                    <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Opening Cash</Text>
                    <Text style={{ color: colors.text, fontWeight: "600" }}>
                      KES {formatKES(cashPos.opening_cash)}
                    </Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Cash Sales</Text>
                    <Text style={{ color: "#30D158", fontWeight: "600" }}>
                      KES {formatKES(cashPos.cash_sales)}
                    </Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Cash In / Out</Text>
                    <Text style={{ color: colors.text, fontWeight: "600" }}>
                      +{formatKES(cashPos.cash_in_movements)} / −{formatKES(cashPos.cash_out_movements)}
                    </Text>
                  </View>
                  {cashPos.salary_cash_out > 0 && (
                    <View style={styles.summaryRow}>
                      <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Salary Cash Out</Text>
                      <Text style={{ color: colors.text, fontWeight: "600" }}>
                        −KES {formatKES(cashPos.salary_cash_out)}
                      </Text>
                    </View>
                  )}
                  {(cashPos.expense_cash_out ?? 0) > 0 && (
                    <View style={styles.summaryRow}>
                      <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Expense Cash Out</Text>
                      <Text style={{ color: colors.text, fontWeight: "600" }}>
                        −KES {formatKES(cashPos.expense_cash_out)}
                      </Text>
                    </View>
                  )}
                  {(cashPos.out_by_category || []).length > 0 && (
                    <View style={[styles.summaryRow, { flexDirection: "column", alignItems: "flex-start", gap: 4 }]}>
                      <Text style={{ color: colors.tabBarInactive, fontSize: 12 }}>Cash Out by Category</Text>
                      {cashPos.out_by_category.map((c) => (
                        <View key={c.category} style={{ flexDirection: "row", justifyContent: "space-between", width: "100%", paddingLeft: 8 }}>
                          <Text style={{ color: colors.tabBarInactive, fontSize: 12 }}>{c.category.replace(/_/g, " ")}</Text>
                          <Text style={{ color: colors.text, fontSize: 12 }}>KES {formatKES(c.amount)}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                  <View style={[styles.summaryRow, { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }]}>
                    <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>Expected Cash</Text>
                    <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 16 }}>
                      KES {formatKES(cashPos.expected_cash)}
                    </Text>
                  </View>
                  {cashPos._localEstimate && (
                    <Text style={{ color: colors.tabBarInactive, fontSize: 11, textAlign: "right" }}>
                      Estimated locally (no reports.view_cash / offline)
                    </Text>
                  )}
                </>
              ) : (
                <>
                  <View style={styles.summaryRow}>
                    <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Opening Cash</Text>
                    <Text style={{ color: colors.text, fontWeight: "600" }}>
                      KES {formatKES(session.opening_cash)}
                    </Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Total Sales</Text>
                    <Text style={{ color: "#30D158", fontWeight: "600" }}>
                      KES {formatKES(totalSales)}
                    </Text>
                  </View>
                  {loadingPosition && (
                    <Text style={{ color: colors.tabBarInactive, fontSize: 12 }}>
                      Loading cash position…
                    </Text>
                  )}
                </>
              )}
              <View style={styles.summaryRow}>
                <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Opened At</Text>
                <Text style={{ color: colors.text, fontSize: 13 }}>
                  {new Date(session.opened_at).toLocaleString("en-KE", {
                    hour: "2-digit",
                    minute: "2-digit",
                    day: "numeric",
                    month: "short",
                  })}
                </Text>
              </View>
            </View>

            {/* Live variance: counted - expected (positive = overage) */}
            {cashPos && closingCash !== "" && (
              <View style={[styles.varianceBox, {
                borderColor: hasVariance ? "#FF9F0A" : "#30D158",
                backgroundColor: (hasVariance ? "#FF9F0A" : "#30D158") + "12",
              }]}>
                <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>
                  Variance (counted − expected)
                </Text>
                <Text style={{
                  color: hasVariance ? "#FF9F0A" : "#30D158",
                  fontWeight: "700",
                  fontSize: 16,
                }}>
                  {variance >= 0 ? "+" : "−"}KES {formatKES(Math.abs(variance))}
                  {hasVariance ? "  (over/short)" : "  ✓ balanced"}
                </Text>
              </View>
            )}

            <Text style={[styles.label, { color: colors.tabBarInactive }]}>Closing Cash Count (KES)</Text>
            <MoneyInput
              autoFocus
              icon="cash-outline"
              placeholder="0.00"
              value={closingCash}
              onChangeText={setClosingCash}
              returnKeyType="done"
              onSubmitEditing={handleClose}
            />

            <TouchableOpacity
              style={[styles.btn, { backgroundColor: submitting ? colors.border : "#FF453A" }]}
              onPress={handleClose}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>
                  Close Session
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
  sheet:             { paddingHorizontal: 24, paddingTop: 12, paddingBottom: Platform.OS === "ios" ? 34 : 24, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1 },
  handleRow:         { alignItems: "center", paddingBottom: 12 },
  handle:            { width: 40, height: 4, borderRadius: 2 },
  header:            { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  title:             { fontSize: 18, fontWeight: "700" },
  summaryBox:        { borderWidth: 1, borderRadius: 10, padding: 14, marginBottom: 18, gap: 10 },
  summaryRow:        { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  varianceBox:       { borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label:             { fontSize: 13, marginBottom: 6 },
  input:             { borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 15, marginBottom: 20 },
  btn:               { padding: 14, borderRadius: 10, alignItems: "center" },
});