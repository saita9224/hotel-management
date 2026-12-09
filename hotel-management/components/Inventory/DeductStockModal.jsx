// components/Inventory/DeductStockModal.jsx

import React, { useState } from "react";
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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useInventory } from "../../context/InventoryContext";
import { useTheme } from "../../hooks/useTheme";
import { useAuth } from "../../context/AuthContext";
import { hasPermission, canBackdate, PERMISSIONS } from "../../utils/permissions";
import BackdatePicker from "../common/BackdatePicker";

export default function DeductStockModal({ visible, product, onClose }) {
  const { deductStock, getReasonsForDirection } = useInventory();
  const { permissions, roles } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const canBackdateStock = canBackdate(permissions, roles, PERMISSIONS.INVENTORY_BACKDATE);

  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState(null); // Will store reason object
  const [notes, setNotes] = useState("");
  const [packaging, setPackaging] = useState(null); // sale-unit label or null = base
  const [occurredAt, setOccurredAt] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Get OUT reasons from context
  const outReasons = getReasonsForDirection("OUT");

  // Set default reason when modal opens or reasons load
  React.useEffect(() => {
    if (visible && outReasons.length > 0 && !reason) {
      // Default to first reason or COOKING if it exists
      const defaultReason = outReasons.find((r) => r.code === "COOKING") || outReasons[0];
      setReason(defaultReason);
    }
  }, [visible, outReasons, reason]);

  const salePackagings = (product?.packagings || []).filter((pk) => pk.is_sale_unit);
  const selectedPk = salePackagings.find((pk) => pk.label === packaging) || null;
  const factor = selectedPk ? Number(selectedPk.quantity_in_base) || 1 : 1;
  const maxInUnit = Math.floor((product?.current_stock || 0) / factor);

  const handleClose = () => {
    setQuantity("");
    setReason(null);
    setNotes("");
    setPackaging(null);
    setOccurredAt(null);
    onClose?.();
  };

  const submit = async () => {
    const qty = Number(quantity);
    if (!qty || qty <= 0)
      return Alert.alert("Validation", "Enter a valid quantity.");
    if (qty > maxInUnit)
      return Alert.alert(
        "Insufficient Stock",
        `Only ${maxInUnit} ${selectedPk ? selectedPk.label : product.unit} available.`
      );
    if (!reason)
      return Alert.alert("Validation", "Please select a reason.");

    // Check if reason requires verification and user has permission
    if (reason.requiresVerification && reason.verificationPermission) {
      if (!hasPermission(permissions, reason.verificationPermission)) {
        return Alert.alert(
          "Permission Required",
          `This reason requires ${reason.verificationPermission} permission.`
        );
      }
    }

    try {
      setSubmitting(true);
      await deductStock(product.id, qty, reason.code, notes || null, packaging, occurredAt);
      handleClose();
    } catch (err) {
      Alert.alert("Error", err?.message || "Failed to deduct stock.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!product) return null;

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
            <Text style={[styles.title, { color: colors.text }]}>Deduct Stock</Text>
            <TouchableOpacity onPress={handleClose}>
              <Text style={{ color: colors.tabBarInactive, fontSize: 18 }}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
          {/* Product info */}
          <View style={[styles.infoBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
              {product.name}
            </Text>
            <Text style={{ color: colors.tabBarInactive, marginTop: 4 }}>
              Available: {product.current_stock} {product.unit}
            </Text>
          </View>

          {/* Unit selector (sale packagings) */}
          {salePackagings.length > 0 && (
            <>
              <Text style={[styles.label, { color: colors.tabBarInactive }]}>Unit</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                <TouchableOpacity
                  onPress={() => setPackaging(null)}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: !packaging ? colors.accent : colors.background,
                      borderColor: !packaging ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: !packaging ? "#fff" : colors.text, fontWeight: "600" }}>
                    {product.unit}
                  </Text>
                </TouchableOpacity>
                {salePackagings.map((pk) => {
                  const active = packaging === pk.label;
                  return (
                    <TouchableOpacity
                      key={pk.id}
                      onPress={() => setPackaging(active ? null : pk.label)}
                      style={[
                        styles.pill,
                        {
                          backgroundColor: active ? colors.accent : colors.background,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}
                    >
                      <Text style={{ color: active ? "#fff" : colors.text, fontWeight: "600" }}>
                        {pk.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          )}

          {/* Quantity */}
          <Text style={[styles.label, { color: colors.tabBarInactive }]}>Quantity to Deduct</Text>
          <TextInput
            keyboardType="numeric"
            style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
            placeholder={`Max ${maxInUnit}`}
            placeholderTextColor={colors.tabBarInactive}
            value={quantity}
            onChangeText={setQuantity}
            returnKeyType="next"
            blurOnSubmit={false}
          />
          {selectedPk && Number(quantity) > 0 && (
            <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 4 }}>
              {Number(quantity)} {selectedPk.label} = {Number(quantity) * factor} {product.unit}
            </Text>
          )}

          {/* Reason */}
          <Text style={[styles.label, { color: colors.tabBarInactive }]}>Reason</Text>
          {outReasons.length === 0 ? (
            <Text style={{ color: colors.tabBarInactive, fontSize: 13, marginBottom: 14 }}>
              No reasons available. Please check your connection or contact admin.
            </Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
              {outReasons.map((r) => {
                const isSelected = reason?.id === r.id;
                const requiresVerification = r.requiresVerification && r.verificationPermission &&
                  !hasPermission(permissions, r.verificationPermission);
                return (
                  <TouchableOpacity
                    key={r.id}
                    onPress={() => !requiresVerification && setReason(r)}
                    disabled={requiresVerification}
                    style={[
                      styles.pill,
                      {
                        backgroundColor: isSelected ? colors.accent : colors.background,
                        borderColor: isSelected ? colors.accent : colors.border,
                        opacity: requiresVerification ? 0.5 : 1,
                      },
                    ]}
                  >
                    <Text style={{ color: isSelected ? "#fff" : colors.text, fontWeight: "600" }}>
                      {r.name}
                      {requiresVerification && " 🔒"}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {/* Backdate */}
          {canBackdateStock && (
            <BackdatePicker
              label="Movement date"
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
            placeholder="e.g. Used for lunch service"
            placeholderTextColor={colors.tabBarInactive}
            value={notes}
            onChangeText={setNotes}
            returnKeyType="done"
            onSubmitEditing={submit}
          />
          </ScrollView>

          {/* Submit */}
          <TouchableOpacity
            style={[styles.button, { backgroundColor: submitting ? colors.border : colors.accent }]}
            onPress={submit}
            disabled={submitting}
          >
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>
              {submitting ? "Processing..." : "Confirm Deduction"}
            </Text>
          </TouchableOpacity>

        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { padding: 20, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, maxHeight: "85%" },
  scroll: { flexShrink: 1 },
  scrollContent: { paddingBottom: 4 },
  handleRow: { alignItems: "center", marginBottom: 8 },
  handle: { width: 40, height: 4, borderRadius: 2 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 16 },
  title: { fontSize: 18, fontWeight: "700" },
  infoBox: { padding: 12, borderRadius: 10, borderWidth: 1, marginBottom: 16 },
  label: { fontSize: 13, marginBottom: 4, marginTop: 8 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, fontSize: 14 },
  pill: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, marginRight: 8 },
  button: { marginTop: 20, padding: 13, borderRadius: 10, alignItems: "center" },
});
