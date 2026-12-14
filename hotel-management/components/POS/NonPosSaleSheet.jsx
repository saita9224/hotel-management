// components/POS/NonPosSaleSheet.jsx
// Supervisor flow for revenue that never went through the itemized POS
// flow (e.g. end-of-day total known, but kitchen only logged stock OUT
// movements). Backend infers COGS from the unreconciled sale-related
// stock usage and creates a single "Non-POS sale" receipt.
// Requires connectivity — no offline equivalent.

import React, { useState, useEffect, useRef } from "react";
import {
  Modal,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Crypto from "expo-crypto";

import { useTheme } from "../../hooks/useTheme";
import { usePOS } from "../../context/POSContext";
import { useOffline } from "../../context/OfflineContext";
import MoneyInput from "../common/MoneyInput";
import CashierPaymentSheet from "./CashierPaymentSheet";

const formatKES = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const VARIANCE_ERROR_RE = /differ|variance/i;

// ── FORM STEP ──────────────────────────────────────────────

function NonPosSaleForm({
  session,
  onSubmit,
  submitting,
  colors,
}) {
  const [totalAmount, setTotalAmount]       = useState("");
  const [discount, setDiscount]             = useState("");
  const [tableNote, setTableNote]           = useState("");
  const [occurredAfter, setOccurredAfter]   = useState("");
  const [occurredBefore, setOccurredBefore] = useState("");

  const handleSubmit = () => {
    const total = Number(totalAmount);
    if (!total || total <= 0) {
      Alert.alert("Invalid amount", "Enter a total sales amount greater than zero.");
      return;
    }

    const parseDate = (str) => {
      const trimmed = (str || "").trim();
      if (!trimmed) return null;
      const d = new Date(trimmed);
      return isNaN(d.getTime()) ? null : d.toISOString();
    };

    onSubmit({
      sessionId: session.id,
      totalAmount: total,
      occurredAfter: parseDate(occurredAfter),
      occurredBefore: parseDate(occurredBefore),
      discount: Number(discount || 0),
      tableNote: tableNote.trim(),
    });
  };

  return (
    <>
      <Text style={[styles.hint, { color: colors.tabBarInactive }]}>
        Enter the actual sales total for the period. The system will automatically
        include all unreconciled sale-related stock OUT movements (recipe and
        direct consumption), infer what was likely sold, and create a single receipt.
      </Text>

      <MoneyInput
        label="Actual sales total (KES)"
        icon="cash-outline"
        placeholder="0.00"
        value={totalAmount}
        onChangeText={setTotalAmount}
      />

      <MoneyInput
        label="Discount (optional)"
        icon="pricetag-outline"
        placeholder="0.00"
        value={discount}
        onChangeText={setDiscount}
      />

      <Text style={[styles.label, { color: colors.tabBarInactive }]}>Date range (optional)</Text>
      <Text style={[styles.subHint, { color: colors.tabBarInactive }]}>
        Leave blank to include all unreconciled sale-related movements.
      </Text>
      <View style={styles.dateRow}>
        <TextInput
          style={[styles.dateInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
          placeholder="After (YYYY-MM-DD)"
          placeholderTextColor={colors.tabBarInactive}
          value={occurredAfter}
          onChangeText={setOccurredAfter}
          autoCapitalize="none"
        />
        <TextInput
          style={[styles.dateInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
          placeholder="Before (YYYY-MM-DD)"
          placeholderTextColor={colors.tabBarInactive}
          value={occurredBefore}
          onChangeText={setOccurredBefore}
          autoCapitalize="none"
        />
      </View>

      <Text style={[styles.label, { color: colors.tabBarInactive }]}>Note (optional)</Text>
      <TextInput
        style={[styles.input, styles.inputMultiline, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
        placeholder="e.g. End of day kitchen reconciliation"
        placeholderTextColor={colors.tabBarInactive}
        value={tableNote}
        onChangeText={setTableNote}
        multiline
      />

      <TouchableOpacity
        style={[styles.btn, { backgroundColor: submitting ? colors.border : colors.accent }]}
        onPress={handleSubmit}
        disabled={submitting}
      >
        {submitting ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Ionicons name="receipt-outline" size={18} color="#fff" />
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>
              Reconcile Sale
            </Text>
          </View>
        )}
      </TouchableOpacity>
    </>
  );
}

// ── RESULT STEP ────────────────────────────────────────────

function ResultStep({ result, onCollectPayment, onClose, colors }) {
  const { receipt, inferred_items, stock_usage, variance, ambiguous, uncosted_products, already_existed } = result;

  return (
    <>
      <View style={[styles.successBanner, { backgroundColor: "#30D15818", borderColor: "#30D15840" }]}>
        <Ionicons name="checkmark-circle" size={22} color="#30D158" />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={{ color: "#30D158", fontWeight: "700", fontSize: 15 }}>
            {already_existed ? "Already Recorded" : "Non-POS Sale Created"}
          </Text>
          <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
            {receipt?.receipt_number}
          </Text>
        </View>
      </View>

      {ambiguous && (
        <View style={[styles.warningBox, { backgroundColor: "#FF9F0A18", borderColor: "#FF9F0A40", marginTop: 10 }]}>
          <Ionicons name="git-compare-outline" size={16} color="#FF9F0A" />
          <Text style={{ color: "#FF9F0A", fontSize: 12, flex: 1, marginLeft: 8 }}>
            Multiple recipes could explain this stock usage — quantities below are averaged.
          </Text>
        </View>
      )}

      {uncosted_products?.length > 0 && (
        <View style={[styles.warningBox, { backgroundColor: "#FF453A18", borderColor: "#FF453A40", marginTop: 10 }]}>
          <Ionicons name="alert-circle-outline" size={16} color="#FF453A" />
          <Text style={{ color: "#FF453A", fontSize: 12, flex: 1, marginLeft: 8 }}>
            No cost set for: {uncosted_products.join(", ")} — COGS is understated. Set costs in Inventory.
          </Text>
        </View>
      )}

      {inferred_items?.length > 0 && (
        <>
          <Text style={[styles.sectionLabel, { color: colors.tabBarInactive }]}>INFERRED SALES</Text>
          <View style={[styles.summaryBox, { borderColor: colors.border, backgroundColor: colors.background }]}>
            {inferred_items.map((item, idx) => (
              <View key={idx} style={styles.summaryRow}>
                <Text style={{ color: colors.text, flex: 1 }}>
                  {Math.round(item.quantity)}× {item.name}
                  {item.assumed ? "  (assumed)" : ""}
                </Text>
                <Text style={{ color: colors.tabBarInactive }}>KES {formatKES(item.line_total)}</Text>
              </View>
            ))}
          </View>
        </>
      )}

      {stock_usage?.length > 0 && (
        <>
          <Text style={[styles.sectionLabel, { color: colors.tabBarInactive }]}>STOCK CONSUMED</Text>
          <View style={[styles.summaryBox, { borderColor: colors.border, backgroundColor: colors.background }]}>
            {stock_usage.map((s, idx) => (
              <View key={idx} style={styles.summaryRow}>
                <Text style={{ color: colors.text, flex: 1 }}>
                  {s.quantity} {s.unit} {s.name}
                </Text>
                <Text style={{ color: colors.tabBarInactive }}>KES {formatKES(s.extended_cost)}</Text>
              </View>
            ))}
          </View>
        </>
      )}

      <View style={[styles.summaryBox, { borderColor: colors.border, backgroundColor: colors.background, marginTop: 12 }]}>
        <View style={styles.summaryRow}>
          <Text style={{ color: colors.tabBarInactive }}>Estimated revenue</Text>
          <Text style={{ color: colors.text, fontWeight: "700" }}>KES {formatKES(result.estimated_revenue)}</Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={{ color: colors.tabBarInactive }}>Implied COGS</Text>
          <Text style={{ color: colors.text, fontWeight: "700" }}>KES {formatKES(result.implied_cogs)}</Text>
        </View>
        {variance != null && (
          <View style={styles.summaryRow}>
            <Text style={{ color: colors.tabBarInactive }}>Variance</Text>
            <Text style={{
              color: Math.abs(variance) <= 2 ? "#30D158" : "#FF9F0A",
              fontWeight: "700",
            }}>
              {variance >= 0 ? "+" : ""}KES {formatKES(variance)}
            </Text>
          </View>
        )}
      </View>

      <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
        <TouchableOpacity
          style={[styles.btnSecondary, { borderColor: colors.border, flex: 1 }]}
          onPress={onClose}
        >
          <Text style={{ color: colors.tabBarInactive, fontWeight: "700", fontSize: 15 }}>Done</Text>
        </TouchableOpacity>
        {receipt && (
          <TouchableOpacity
            style={[styles.btn, { flex: 1, backgroundColor: colors.accent }]}
            onPress={() => onCollectPayment(receipt)}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Ionicons name="cash-outline" size={16} color="#fff" />
              <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>Collect Payment</Text>
            </View>
          </TouchableOpacity>
        )}
      </View>
    </>
  );
}

// ── MAIN SHEET ─────────────────────────────────────────────

export default function NonPosSaleSheet({ visible, onClose, onRequireSession }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { session, submitNonPosSale, getActiveSession } = usePOS();
  const { isOnline } = useOffline();

  const [step, setStep]               = useState("form"); // form | result
  const [submitting, setSubmitting]   = useState(false);
  const [result, setResult]           = useState(null);
  const [paymentReceipt, setPaymentReceipt] = useState(null);

  // One clientId per sale attempt — regenerated only when the form
  // inputs change, reused on retry/variance-resubmit of the same attempt.
  const attemptRef = useRef(null);

  useEffect(() => {
    if (visible) {
      setStep("form");
      setResult(null);
      setPaymentReceipt(null);
      attemptRef.current = null;
    }
  }, [visible]);

  const getAttemptIds = () => {
    if (!attemptRef.current) {
      attemptRef.current = {
        clientId: Crypto.randomUUID(),
        orderClientId: Crypto.randomUUID(),
      };
    }
    return attemptRef.current;
  };

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const doSubmit = async (input, allowVariance) => {
    const ids = getAttemptIds();
    return submitNonPosSale({
      ...input,
      clientId: ids.clientId,
      orderClientId: ids.orderClientId,
      allowVariance,
    });
  };

  const handleFormSubmit = async (input) => {
    if (!isOnline) {
      Alert.alert("Offline", "Non-POS sales require an internet connection.");
      return;
    }
    const activeSession = session?.is_active ? session : await getActiveSession().catch(() => null);
    if (!activeSession?.id) {
      if (onRequireSession) {
        onRequireSession();
        return;
      }
      Alert.alert("No active session", "Open a POS session before recording a non-POS sale.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await doSubmit({ ...input, sessionId: activeSession.id }, false);
      setResult(res);
      setStep("result");
    } catch (err) {
      const msg = err?.message || "Failed to submit non-POS sale.";
      if (VARIANCE_ERROR_RE.test(msg)) {
        // The backend rejects when |entered − stock-implied revenue| > 2.
        // The error doesn't carry the implied figure, so explain the
        // mismatch and offer to save anyway (resubmit with allowVariance).
        Alert.alert(
          "Variance Detected",
          `${msg}\n\nThe amount entered differs from what the linked stock usage implies was sold. You can save anyway — the variance will be recorded on the receipt.`,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Save Anyway",
              onPress: async () => {
                setSubmitting(true);
                try {
                  const res = await doSubmit({ ...input, sessionId: activeSession.id }, true);
                  setResult(res);
                  setStep("result");
                } catch (e2) {
                  Alert.alert("Error", e2?.message || "Failed to submit non-POS sale.");
                } finally {
                  setSubmitting(false);
                }
              },
            },
          ]
        );
      } else {
        Alert.alert("Error", msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Modal
        visible={visible && !paymentReceipt}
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
            <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={handleClose} />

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
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Ionicons name="document-text-outline" size={20} color={colors.accent} />
                  <Text style={[styles.title, { color: colors.text }]}>Non-POS Sale</Text>
                </View>
                <TouchableOpacity onPress={handleClose} disabled={submitting}>
                  <Ionicons name="close" size={22} color={colors.tabBarInactive} />
                </TouchableOpacity>
              </View>

              {step === "form" && (
                <NonPosSaleForm
                  session={session}
                  onSubmit={handleFormSubmit}
                  submitting={submitting}
                  colors={colors}
                />
              )}

              {step === "result" && result && (
                <ResultStep
                  result={result}
                  onCollectPayment={(receipt) => setPaymentReceipt(receipt)}
                  onClose={handleClose}
                  colors={colors}
                />
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {paymentReceipt && (
        <CashierPaymentSheet
          visible={!!paymentReceipt}
          receipt={paymentReceipt}
          onClose={() => {
            setPaymentReceipt(null);
            handleClose();
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  overlay:         { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  scrollContainer: { flexGrow: 1, justifyContent: "flex-end" },
  backdrop:        { flex: 1, minHeight: 60 },
  sheet:           { paddingHorizontal: 24, paddingTop: 12, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderWidth: 1 },
  handleRow:       { alignItems: "center", paddingBottom: 12 },
  handle:          { width: 40, height: 4, borderRadius: 2 },
  header:          { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  title:           { fontSize: 18, fontWeight: "700" },
  hint:            { fontSize: 13, lineHeight: 18, marginBottom: 14 },
  label:           { fontSize: 13, marginBottom: 6 },
  subHint:         { fontSize: 12, marginBottom: 8 },
  dateRow:         { flexDirection: "row", gap: 10, marginBottom: 14 },
  dateInput:       { flex: 1, borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 14 },
  input:           { borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 15, marginBottom: 14 },
  inputMultiline:  { minHeight: 70, textAlignVertical: "top" },
  btn:             { padding: 14, borderRadius: 10, alignItems: "center", marginTop: 4 },
  btnSecondary:    { padding: 14, borderRadius: 10, alignItems: "center", borderWidth: 1 },
  warningBox:      { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 14 },
  successBanner:   { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 12, padding: 14 },
  summaryBox:      { borderWidth: 1, borderRadius: 10, padding: 14, gap: 8, marginBottom: 14 },
  summaryRow:      { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionLabel:    { fontSize: 11, fontWeight: "700", letterSpacing: 1, marginTop: 8, marginBottom: 8 },
});
