// components/Inventory/BalanceReturnSheet.jsx
// Balance return: pick a sale-related OUT reason (KITCHEN, COOKING, ...),
// see the stock issued under it per product, and enter how much came back.
// Each return is recorded as IN with reason KITCHEN_RETURN and
// balanceReturnForReasonId = the OUT reason, so non-POS inference and the
// POS variance report net correctly. Online-only — pushSync has no handler.

import React, { useMemo, useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { useInventory } from "../../context/InventoryContext";
import { useAuth } from "../../context/AuthContext";
import { useOffline } from "../../context/OfflineContext";
import { useTheme } from "../../hooks/useTheme";
import { canBackdate, PERMISSIONS } from "../../utils/permissions";
import { StockMovementRepository } from "../../database/repositories/stockMovementRepository";
import BackdatePicker from "../common/BackdatePicker";
import NumberInput from "../common/NumberInput";

const formatQty = (v) => Number(v || 0).toLocaleString("en-KE", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 3,
});

export default function KitchenReturnSheet({ visible, onClose }) {
  const { products, getReasonsForDirection, recordKitchenReturns } = useInventory();
  const { permissions, roles } = useAuth();
  const { isOnline } = useOffline();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const canBackdateStock = canBackdate(permissions, roles, PERMISSIONS.INVENTORY_BACKDATE);

  const [selectedReason, setSelectedReason] = useState(null);
  const [usage,          setUsage]          = useState([]);   // [{ product, issued, returned }]
  const [loadingUsage,   setLoadingUsage]   = useState(false);
  const [notes,          setNotes]          = useState("");
  const [occurredAt,     setOccurredAt]     = useState(null);
  const [submitting,     setSubmitting]     = useState(false);

  // Consumption reasons = active OUT reasons flagged sale-related
  // (KITCHEN, COOKING, or any custom recipe-linked reason).
  const consumptionReasons = useMemo(() => {
    const all = getReasonsForDirection("OUT");
    const saleRelated = all.filter((r) => r.isSaleRelated);
    return saleRelated.length ? saleRelated : all;
  }, [getReasonsForDirection]);

  const productById = useMemo(() => {
    const map = new Map();
    for (const p of products) map.set(String(p.id), p);
    return map;
  }, [products]);

  const loadUsageForReason = async (reason) => {
    setSelectedReason(reason);
    setUsage([]);
    setLoadingUsage(true);
    try {
      const movements = await StockMovementRepository.findAll();
      const code = String(reason.code || "").toUpperCase();
      const byProduct = new Map();
      for (const m of movements) {
        if (m.movement_type !== "OUT") continue;
        if (String(m.reason || "").toUpperCase() !== code) continue;
        const pid = String(m.product_id || "");
        if (!pid) continue;
        byProduct.set(pid, (byProduct.get(pid) || 0) + Number(m.quantity || 0));
      }
      const rows = [...byProduct.entries()]
        .map(([pid, issued]) => {
          const product = productById.get(pid) || { id: pid, name: `Product ${pid}`, unit: "" };
          return { product, issued, returned: "" };
        })
        .sort((a, b) => String(a.product.name).localeCompare(String(b.product.name)));
      setUsage(rows);
    } catch (e) {
      console.warn("Failed to load stock usage:", e);
      setUsage([]);
    } finally {
      setLoadingUsage(false);
    }
  };

  const handleClose = () => {
    setSelectedReason(null);
    setUsage([]);
    setNotes("");
    setOccurredAt(null);
    onClose?.();
  };

  const setReturned = (productId, value) => {
    setUsage((prev) =>
      prev.map((u) =>
        String(u.product.id) === String(productId) ? { ...u, returned: value } : u
      )
    );
  };

  const submit = async () => {
    const items = usage
      .map((u) => ({ product_id: u.product.id, quantity: Number(u.returned) }))
      .filter((i) => i.quantity > 0);

    if (!selectedReason) return Alert.alert("Validation", "Select a consumption reason.");
    if (!items.length) return Alert.alert("Validation", "Enter a return quantity for at least one product.");
    if (!isOnline) {
      return Alert.alert("Offline", "Balance return requires an internet connection.");
    }

    try {
      setSubmitting(true);
      await recordKitchenReturns({
        consumption_reason_id: selectedReason.id,
        items,
        notes: notes || null,
        occurred_at: occurredAt || null,
      });
      Alert.alert(
        "Done",
        `${items.length} product${items.length > 1 ? "s" : ""} recorded as balance return under ${selectedReason.name}.`
      );
      handleClose();
    } catch (err) {
      Alert.alert("Error", err?.message || "Failed to record balance return.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.overlay}
      >
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(insets.bottom + 12, 20) }]}>

          {/* Handle */}
          <View style={styles.handleRow}>
            <View style={[styles.handle, { backgroundColor: colors.border }]} />
          </View>

          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={[styles.title, { color: colors.text }]}>Balance Return</Text>
              <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
                Record unused issued stock back into inventory
              </Text>
            </View>
            <TouchableOpacity onPress={handleClose}>
              <Text style={{ color: colors.tabBarInactive, fontSize: 18 }}>✕</Text>
            </TouchableOpacity>
          </View>

          {!isOnline && (
            <View style={[styles.offlineBanner, { backgroundColor: "#FF9F0A20", borderColor: "#FF9F0A40" }]}>
              <Ionicons name="cloud-offline-outline" size={16} color="#FF9F0A" />
              <Text style={{ color: "#FF9F0A", fontSize: 12, fontWeight: "600", marginLeft: 6, flex: 1 }}>
                Requires internet connection
              </Text>
            </View>
          )}

          <ScrollView
            style={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* Step 1 — consumption reason */}
            <Text style={[styles.label, { color: colors.tabBarInactive }]}>
              Issued under reason <Text style={{ fontSize: 11 }}>(sale-related OUT reason)</Text>
            </Text>
            {consumptionReasons.length === 0 ? (
              <Text style={{ color: colors.tabBarInactive, fontSize: 13, marginBottom: 14 }}>
                No consumption reasons available. Check your connection or contact admin.
              </Text>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
                {consumptionReasons.map((r) => {
                  const isSelected = selectedReason?.id === r.id;
                  return (
                    <TouchableOpacity
                      key={r.id}
                      onPress={() => loadUsageForReason(r)}
                      style={[
                        styles.pill,
                        {
                          backgroundColor: isSelected ? colors.accent : colors.background,
                          borderColor: isSelected ? colors.accent : colors.border,
                        },
                      ]}
                    >
                      <Text style={{ color: isSelected ? "#fff" : colors.text, fontWeight: "600" }}>
                        {r.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Step 2 — per-product issued vs returned */}
            {selectedReason && (
              <>
                <Text style={[styles.label, { color: colors.tabBarInactive }]}>
                  Stock issued under {selectedReason.name}
                </Text>
                {loadingUsage ? (
                  <ActivityIndicator color={colors.accent} style={{ marginVertical: 16 }} />
                ) : usage.length === 0 ? (
                  <Text style={{ color: colors.tabBarInactive, fontSize: 13, marginBottom: 14 }}>
                    No OUT movements found for this reason.
                  </Text>
                ) : (
                  usage.map((u) => (
                    <View
                      key={String(u.product.id)}
                      style={[styles.usageRow, { borderColor: colors.border, backgroundColor: colors.background }]}
                    >
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={{ color: colors.text, fontWeight: "600", fontSize: 14 }} numberOfLines={1}>
                          {u.product.name}
                        </Text>
                        <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
                          Issued: {formatQty(u.issued)} {u.product.unit}
                        </Text>
                      </View>
                      <View style={{ width: 110 }}>
                        <NumberInput
                          unit={u.product.unit}
                          placeholder="0"
                          value={u.returned}
                          onChangeText={(v) => setReturned(u.product.id, v)}
                          max={u.issued}
                        />
                      </View>
                    </View>
                  ))
                )}
              </>
            )}

            {/* Backdate */}
            {canBackdateStock && (
              <BackdatePicker
                label="Return date"
                value={occurredAt}
                onChange={setOccurredAt}
              />
            )}

            {/* Notes */}
            <Text style={[styles.label, { color: colors.tabBarInactive }]}>
              Notes <Text style={{ fontSize: 11 }}>(optional)</Text>
            </Text>
            <TextInput
              style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
              placeholder="e.g. End-of-day balance check"
              placeholderTextColor={colors.tabBarInactive}
              value={notes}
              onChangeText={setNotes}
              returnKeyType="done"
              onSubmitEditing={submit}
            />
          </ScrollView>

          {/* Submit */}
          <TouchableOpacity
            style={[styles.button, { backgroundColor: submitting || !isOnline ? colors.border : colors.accent }]}
            onPress={submit}
            disabled={submitting || !isOnline}
          >
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>
              {submitting ? "Processing..." : "Record Return"}
            </Text>
          </TouchableOpacity>

        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { padding: 20, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, maxHeight: "90%" },
  scroll: { flexShrink: 1 },
  scrollContent: { paddingBottom: 4 },
  handleRow: { alignItems: "center", marginBottom: 8 },
  handle: { width: 40, height: 4, borderRadius: 2 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 },
  title: { fontSize: 18, fontWeight: "700" },
  offlineBanner: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 8, padding: 10, marginBottom: 12 },
  label: { fontSize: 13, marginBottom: 4, marginTop: 8 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 14 },
  pill: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1 },
  usageRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 8 },
  button: { marginTop: 20, padding: 13, borderRadius: 10, alignItems: "center" },
});
