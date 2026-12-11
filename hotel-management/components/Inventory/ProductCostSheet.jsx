// components/Inventory/ProductCostSheet.jsx

import React, { useState, useEffect, useMemo } from "react";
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
import { Ionicons } from "@expo/vector-icons";

import { useInventory } from "../../context/InventoryContext";
import { useOffline } from "../../context/OfflineContext";
import { useTheme } from "../../hooks/useTheme";

const formatKES = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export default function ProductCostSheet({ visible, product, onClose }) {
  const { updateProductCost } = useInventory();
  const { isOnline } = useOffline();
  const { colors } = useTheme();

  const [costText, setCostText] = useState("");
  const [costUnit, setCostUnit] = useState("base");
  const [saving, setSaving] = useState(false);

  const packagings = useMemo(() => product?.packagings || [], [product]);

  useEffect(() => {
    if (!visible || !product) return;
    setCostText(
      product.cost_per_unit != null ? String(product.cost_per_unit) : ""
    );
    setCostUnit("base");
  }, [visible, product]);

  const selectedPkg = useMemo(() => {
    if (costUnit === "base") return null;
    return packagings.find(
      (pk) => String(pk.label).toLowerCase() === String(costUnit).toLowerCase()
    ) || null;
  }, [costUnit, packagings]);

  const parsedCost = costText.trim() === "" ? null : Number(costText);
  const computedBaseCost = useMemo(() => {
    if (parsedCost == null || !Number.isFinite(parsedCost) || parsedCost < 0) {
      return null;
    }
    const factor = selectedPkg ? Number(selectedPkg.quantity_in_base) || 1 : 1;
    return parsedCost / factor;
  }, [parsedCost, selectedPkg]);

  const handleSave = async () => {
    if (!product) return;
    const trimmed = costText.trim();
    const num = trimmed === "" ? null : Number(trimmed);
    if (trimmed !== "" && (!Number.isFinite(num) || num < 0)) {
      Alert.alert("Validation", "Cost must be a valid non-negative number (or empty to clear).");
      return;
    }

    try {
      setSaving(true);
      await updateProductCost(
        product.id,
        num,
        selectedPkg ? selectedPkg.label : null
      );
      onClose?.();
    } catch (err) {
      Alert.alert("Error", err?.message || "Failed to update product cost.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={Boolean(visible)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                Unit Cost · {product?.name || ""}
              </Text>
              <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
                Current:{" "}
                {product?.cost_per_unit != null
                  ? `KES ${formatKES(product.cost_per_unit)} / ${product.unit || "unit"}`
                  : "Not set"}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Ionicons name="close" size={22} color={colors.tabBarInactive} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={[styles.label, { color: colors.tabBarInactive }]}>
              Cost Price (per {selectedPkg ? selectedPkg.label : product?.unit || "unit"})
            </Text>
            <View style={[styles.inputRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
              <Text style={[styles.currency, { color: colors.tabBarInactive }]}>KES</Text>
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="0.00 (leave empty to clear)"
                placeholderTextColor={colors.tabBarInactive}
                keyboardType="decimal-pad"
                value={costText}
                onChangeText={setCostText}
                selectTextOnFocus
              />
            </View>

            {packagings.length > 0 && (
              <View style={styles.unitRow}>
                <TouchableOpacity
                  onPress={() => setCostUnit("base")}
                  style={[
                    styles.unitPill,
                    {
                      backgroundColor: costUnit === "base" ? colors.accent : colors.background,
                      borderColor: costUnit === "base" ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: costUnit === "base" ? "#fff" : colors.text, fontWeight: "600", fontSize: 12 }}>
                    per {product?.unit || "unit"}
                  </Text>
                </TouchableOpacity>

                {packagings.map((pk) => {
                  const active = String(costUnit).toLowerCase() === String(pk.label).toLowerCase();
                  return (
                    <TouchableOpacity
                      key={pk.id || pk.label}
                      onPress={() => setCostUnit(pk.label)}
                      style={[
                        styles.unitPill,
                        {
                          backgroundColor: active ? colors.accent : colors.background,
                          borderColor: active ? colors.accent : colors.border,
                        },
                      ]}
                    >
                      <Text style={{ color: active ? "#fff" : colors.text, fontWeight: "600", fontSize: 12 }}>
                        per {pk.label} ({pk.quantity_in_base} {product?.unit || ""})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {selectedPkg && parsedCost != null && parsedCost > 0 && computedBaseCost != null && (
              <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 8 }}>
                KES {formatKES(parsedCost)}/{selectedPkg.label} = KES {formatKES(computedBaseCost)}/{product?.unit || "unit"}
              </Text>
            )}

            {!isOnline && (
              <Text style={{ color: "#FF9F0A", fontSize: 11, marginTop: 10 }}>
                Offline mode: cost change will sync automatically when reconnected.
              </Text>
            )}

            <View style={styles.footer}>
              <TouchableOpacity
                style={[styles.cancelBtn, { borderColor: colors.border }]}
                onPress={onClose}
                disabled={saving}
              >
                <Text style={{ color: colors.text, fontWeight: "600" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.accent, opacity: saving ? 0.6 : 1 }]}
                onPress={handleSave}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={{ color: "#fff", fontWeight: "700" }}>Save Cost</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    padding: 20,
    maxHeight: "75%",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
    gap: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: "700",
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 6,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  currency: {
    fontSize: 13,
    fontWeight: "600",
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
  },
  unitRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  unitPill: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
  },
  footer: {
    flexDirection: "row",
    gap: 10,
    marginTop: 20,
    marginBottom: 8,
  },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
