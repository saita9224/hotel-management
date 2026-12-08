// app/inventory/reasons.jsx
// Manage Stock Movement Reasons screen

import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  ActivityIndicator,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useInventory, InventoryProvider } from "../../context/InventoryContext";
import { MenuProvider } from "../../context/MenuContext";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../hooks/useTheme";
import { hasPermission, PERMISSIONS, generateReasonPermission } from "../../utils/permissions";

// ── Reason product BOM editor ─────────────────────────────

function ReasonProductRow({ product, onQuantityChange, onRemove, colors }) {
  const [qtyText, setQtyText] = useState(String(product.quantity));

  useEffect(() => {
    setQtyText(String(product.quantity));
  }, [product.quantity]);

  const handleQtyChange = (text) => {
    setQtyText(text);
    const num = parseFloat(text);
    onQuantityChange(product.product_id, isNaN(num) ? 0 : num);
  };

  return (
    <View style={[styles.reasonProductRow, { borderBottomColor: colors.border }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: "600", fontSize: 14 }}>
          {product.product_name}
        </Text>
        <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
          {product.unit || "units"} · base units per sale
        </Text>
      </View>
      <View style={styles.qtyInputWrap}>
        <TextInput
          style={[styles.qtyInput, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
          placeholder="0.000"
          placeholderTextColor={colors.tabBarInactive}
          keyboardType="decimal-pad"
          value={qtyText}
          onChangeText={handleQtyChange}
          selectTextOnFocus
        />
        <Text style={{ color: colors.tabBarInactive, fontSize: 11, marginLeft: 4 }}>
          {product.unit || ""}
        </Text>
      </View>
      <TouchableOpacity onPress={() => onRemove(product.product_id)} style={styles.removeBtn}>
        <Ionicons name="close-circle" size={20} color="#FF453A" />
      </TouchableOpacity>
    </View>
  );
}

function ReasonProductPicker({ onSelect, onClose, colors }) {
  const { searchProducts } = useInventory();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      setSearching(true);
      try {
        const data = await searchProducts(query);
        setResults(data);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query, searchProducts]);

  return (
    <View style={[styles.pickerBox, { borderColor: colors.border, backgroundColor: colors.background }]}>
      <View style={styles.pickerHeader}>
        <Ionicons name="search-outline" size={16} color={colors.tabBarInactive} />
        <TextInput
          style={[styles.pickerInput, { color: colors.text }]}
          placeholder="Search products..."
          placeholderTextColor={colors.tabBarInactive}
          value={query}
          onChangeText={setQuery}
          autoFocus
        />
        <TouchableOpacity onPress={onClose}>
          <Ionicons name="close" size={18} color={colors.tabBarInactive} />
        </TouchableOpacity>
      </View>

      {searching && <ActivityIndicator color={colors.accent} style={{ marginVertical: 12 }} />}

      <ScrollView style={{ maxHeight: 200 }} showsVerticalScrollIndicator={false}>
        {results.map((product) => (
          <TouchableOpacity
            key={product.id}
            style={[styles.pickerResult, { borderBottomColor: colors.border }]}
            onPress={() => onSelect(product)}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: "600", fontSize: 14 }}>
                {product.name}
              </Text>
              <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
                {product.unit || "units"} · Stock: {product.current_stock ?? 0}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
        {!searching && query.trim() && results.length === 0 && (
          <Text style={{ color: colors.tabBarInactive, textAlign: "center", paddingVertical: 16, fontSize: 13 }}>
            No products found
          </Text>
        )}
      </ScrollView>
    </View>
  );
}

function ReasonProductsEditor({ products, onChange, colors }) {
  const [showPicker, setShowPicker] = useState(false);

  const handleAddProduct = (product) => {
    if (products.some((p) => String(p.product_id) === String(product.id))) {
      Alert.alert("Duplicate", "This product is already in the list.");
      return;
    }
    onChange([
      ...products,
      {
        product_id:   product.id,
        product_name: product.name,
        unit:         product.unit || "",
        quantity:     1,
      },
    ]);
    setShowPicker(false);
  };

  const handleQuantityChange = (productId, quantity) => {
    onChange(
      products.map((p) =>
        String(p.product_id) === String(productId) ? { ...p, quantity } : p
      )
    );
  };

  const handleRemove = (productId) => {
    onChange(products.filter((p) => String(p.product_id) !== String(productId)));
  };

  return (
    <View>
      {products.map((product) => (
        <ReasonProductRow
          key={product.product_id}
          product={product}
          onQuantityChange={handleQuantityChange}
          onRemove={handleRemove}
          colors={colors}
        />
      ))}

      {products.length === 0 && (
        <Text style={{ color: colors.tabBarInactive, fontSize: 13, marginBottom: 8 }}>
          No products added.
        </Text>
      )}

      <TouchableOpacity
        style={[styles.addProductBtn, { borderColor: colors.border }]}
        onPress={() => setShowPicker((v) => !v)}
      >
        <Ionicons name={showPicker ? "remove-circle-outline" : "add-circle-outline"} size={16} color={colors.accent} />
        <Text style={{ color: colors.accent, fontWeight: "600", fontSize: 13, marginLeft: 6 }}>
          {showPicker ? "Close product search" : "Add product"}
        </Text>
      </TouchableOpacity>

      {showPicker && (
        <ReasonProductPicker
          onSelect={handleAddProduct}
          onClose={() => setShowPicker(false)}
          colors={colors}
        />
      )}
    </View>
  );
}

const CONSUMPTION_TYPES = [
  { key: "DIRECT", label: "Direct", hint: "Consume the products below per sale." },
  { key: "RECIPE", label: "Recipe", hint: "Consume linked recipe items' ingredients." },
  { key: "MIXED",  label: "Mixed",  hint: "Consume products below plus linked recipes." },
];

export default function ManageReasonsScreen() {
  return (
    <MenuProvider>
      <InventoryProvider>
        <ManageReasonsScreenContent />
      </InventoryProvider>
    </MenuProvider>
  );
}

function ManageReasonsScreenContent() {
  const { stockReasons, reasonsLoading, createReason, updateReason, deleteReason } = useInventory();
  const { permissions } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [modalVisible, setModalVisible] = useState(false);
  const [editingReason, setEditingReason] = useState(null);
  const [form, setForm] = useState({
    code: "",
    name: "",
    appliesToIn: false,
    appliesToOut: false,
    requiresExpense: false,
    isSaleRelated: false,
    requiresVerification: false,
    verificationPermission: "",
    category: "",
    consumptionType: "MIXED",
    reason_products: [],
    sortOrder: 0,
    isActive: true,
  });
  const [saving, setSaving] = useState(false);

  const canManage = hasPermission(permissions, PERMISSIONS.INVENTORY_STOCK_MANAGE_REASONS);

  useEffect(() => {
    if (!canManage) {
      Alert.alert("Access Denied", "You don't have permission to manage stock movement reasons.");
      router.back();
    }
  }, [canManage, router]);

  const resetForm = () => {
    setForm({
      code: "",
      name: "",
      appliesToIn: false,
      appliesToOut: false,
      requiresExpense: false,
      isSaleRelated: false,
      requiresVerification: false,
      verificationPermission: "",
      category: "",
      consumptionType: "MIXED",
      reason_products: [],
      sortOrder: 0,
      isActive: true,
    });
    setEditingReason(null);
  };

  const openCreateModal = () => {
    resetForm();
    setModalVisible(true);
  };

  const openEditModal = (reason) => {
    setEditingReason(reason);
    setForm({
      code: reason.code,
      name: reason.name,
      appliesToIn: reason.appliesToIn,
      appliesToOut: reason.appliesToOut,
      requiresExpense: reason.requiresExpense,
      isSaleRelated: reason.isSaleRelated,
      requiresVerification: reason.requiresVerification,
      verificationPermission: reason.verificationPermission || "",
      category: reason.category || "",
      consumptionType: reason.consumptionType || "MIXED",
      reason_products: reason.reason_products ?? [],
      sortOrder: reason.sortOrder,
      isActive: reason.isActive,
    });
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!form.code.trim() || !form.name.trim()) {
      Alert.alert("Validation", "Code and name are required.");
      return;
    }
    if (!form.appliesToIn && !form.appliesToOut) {
      Alert.alert("Validation", "Reason must apply to at least one direction (IN or OUT).");
      return;
    }
    if ((form.reason_products ?? []).some((p) => !(Number(p.quantity) > 0))) {
      Alert.alert("Validation", "Each consumed product needs a quantity greater than 0.");
      return;
    }

    // Auto-generate the verification permission from the reason code so it
    // always follows the inventory.stock.verify_reason_<code> convention.
    const payload = {
      ...form,
      verificationPermission: form.requiresVerification
        ? (form.verificationPermission || generateReasonPermission(form.code))
        : form.verificationPermission,
    };

    try {
      setSaving(true);
      if (editingReason) {
        await updateReason(editingReason.id, payload);
      } else {
        await createReason(payload);
      }
      setModalVisible(false);
      resetForm();
    } catch (err) {
      Alert.alert("Error", err?.message || "Failed to save reason.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (reason) => {
    if (reason.isSystem) {
      Alert.alert("Cannot Delete", "System reasons cannot be deleted.");
      return;
    }
    Alert.alert(
      "Delete Reason",
      `Are you sure you want to delete "${reason.name}"?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteReason(reason.id);
            } catch (err) {
              Alert.alert("Error", err?.message || "Failed to delete reason.");
            }
          },
        },
      ]
    );
  };

  const renderReason = (reason) => (
    <View
      key={reason.id}
      style={[styles.reasonCard, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      <View style={styles.reasonHeader}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.reasonName, { color: colors.text }]}>{reason.name}</Text>
          <Text style={[styles.reasonCode, { color: colors.tabBarInactive }]}>{reason.code}</Text>
        </View>
        {reason.isSystem && (
          <View style={[styles.badge, { backgroundColor: colors.accent + "20" }]}>
            <Text style={[styles.badgeText, { color: colors.accent }]}>System</Text>
          </View>
        )}
        {!reason.isActive && (
          <View style={[styles.badge, { backgroundColor: "#FF453A20" }]}>
            <Text style={[styles.badgeText, { color: "#FF453A" }]}>Inactive</Text>
          </View>
        )}
      </View>

      <View style={styles.reasonMeta}>
        {reason.appliesToIn && (
          <View style={[styles.tag, { backgroundColor: "#30D15820" }]}>
            <Text style={[styles.tagText, { color: "#30D158" }]}>IN</Text>
          </View>
        )}
        {reason.appliesToOut && (
          <View style={[styles.tag, { backgroundColor: "#FF453A20" }]}>
            <Text style={[styles.tagText, { color: "#FF453A" }]}>OUT</Text>
          </View>
        )}
        {reason.requiresExpense && (
          <View style={[styles.tag, { backgroundColor: colors.accent + "20" }]}>
            <Text style={[styles.tagText, { color: colors.accent }]}>Expense</Text>
          </View>
        )}
        {reason.isSaleRelated && (
          <View style={[styles.tag, { backgroundColor: "#5856D620" }]}>
            <Text style={[styles.tagText, { color: "#5856D6" }]}>Sale</Text>
          </View>
        )}
        {reason.requiresVerification && (
          <View style={[styles.tag, { backgroundColor: "#FF9F0A20" }]}>
            <Text style={[styles.tagText, { color: "#FF9F0A" }]}>Verify</Text>
          </View>
        )}
      </View>

      {reason.category && (
        <Text style={[styles.reasonCategory, { color: colors.tabBarInactive }]}>
          Category: {reason.category}
        </Text>
      )}
      <Text style={[styles.reasonCategory, { color: colors.tabBarInactive }]}>
        Consumption: {reason.consumptionType || "MIXED"}
      </Text>
      {(reason.reason_products?.length ?? 0) > 0 && (
        <Text style={[styles.reasonCategory, { color: colors.tabBarInactive }]}>
          Products: {reason.reason_products.length}
        </Text>
      )}

      <View style={styles.reasonActions}>
        <TouchableOpacity
          style={[styles.actionBtn, { borderColor: colors.border }]}
          onPress={() => openEditModal(reason)}
        >
          <Ionicons name="create-outline" size={18} color={colors.accent} />
          <Text style={[styles.actionText, { color: colors.accent }]}>Edit</Text>
        </TouchableOpacity>
        {!reason.isSystem && (
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.border }]}
            onPress={() => handleDelete(reason)}
          >
            <Ionicons name="trash-outline" size={18} color="#FF453A" />
            <Text style={[styles.actionText, { color: "#FF453A" }]}>Delete</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  if (!canManage) {
    return null;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.backBtn}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Stock Movement Reasons</Text>
        <TouchableOpacity
          onPress={openCreateModal}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Add reason"
          style={styles.addBtn}
        >
          <Ionicons name="add" size={24} color={colors.accent} />
        </TouchableOpacity>
      </View>

      {/* Content */}
      {reasonsLoading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          {stockReasons.length === 0 ? (
            <Text style={[styles.emptyText, { color: colors.tabBarInactive }]}>
              No reasons found. Tap + to create one.
            </Text>
          ) : (
            stockReasons.map(renderReason)
          )}
        </ScrollView>
      )}

      {/* Create/Edit Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => { setModalVisible(false); resetForm(); }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={[
            styles.modalContent,
            { backgroundColor: colors.card, paddingBottom: insets.bottom + 20 },
          ]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {editingReason ? "Edit Reason" : "New Reason"}
              </Text>
              <TouchableOpacity onPress={() => { setModalVisible(false); resetForm(); }}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="none"
              showsVerticalScrollIndicator={false}
            >
              {/* Code */}
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>Code</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
                value={form.code}
                onChangeText={(v) => setForm({ ...form, code: v.toUpperCase() })}
                placeholder="e.g. PURCHASE"
                placeholderTextColor={colors.tabBarInactive}
                editable={!editingReason} // Code can't be changed after creation
                autoCapitalize="characters"
              />

              {/* Name */}
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>Name</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
                value={form.name}
                onChangeText={(v) => setForm({ ...form, name: v })}
                placeholder="e.g. Purchase from supplier"
                placeholderTextColor={colors.tabBarInactive}
              />

              {/* Direction */}
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>Applies To</Text>
              <View style={styles.switchRow}>
                <Text style={{ color: colors.text }}>Stock In (IN)</Text>
                <Switch
                  value={form.appliesToIn}
                  onValueChange={(v) => setForm({ ...form, appliesToIn: v })}
                  trackColor={{ false: colors.border, true: colors.accent + "80" }}
                  thumbColor={form.appliesToIn ? colors.accent : colors.tabBarInactive}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={{ color: colors.text }}>Stock Out (OUT)</Text>
                <Switch
                  value={form.appliesToOut}
                  onValueChange={(v) => setForm({ ...form, appliesToOut: v })}
                  trackColor={{ false: colors.border, true: colors.accent + "80" }}
                  thumbColor={form.appliesToOut ? colors.accent : colors.tabBarInactive}
                />
              </View>

              {/* Flags */}
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>Options</Text>
              <View style={styles.switchRow}>
                <Text style={{ color: colors.text }}>Requires Expense</Text>
                <Switch
                  value={form.requiresExpense}
                  onValueChange={(v) => setForm({ ...form, requiresExpense: v })}
                  trackColor={{ false: colors.border, true: colors.accent + "80" }}
                  thumbColor={form.requiresExpense ? colors.accent : colors.tabBarInactive}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={{ color: colors.text }}>Sale Related</Text>
                <Switch
                  value={form.isSaleRelated}
                  onValueChange={(v) => setForm({ ...form, isSaleRelated: v })}
                  trackColor={{ false: colors.border, true: colors.accent + "80" }}
                  thumbColor={form.isSaleRelated ? colors.accent : colors.tabBarInactive}
                />
              </View>
              <View style={styles.switchRow}>
                <Text style={{ color: colors.text }}>Requires Verification</Text>
                <Switch
                  value={form.requiresVerification}
                  onValueChange={(v) => setForm({ ...form, requiresVerification: v })}
                  trackColor={{ false: colors.border, true: colors.accent + "80" }}
                  thumbColor={form.requiresVerification ? colors.accent : colors.tabBarInactive}
                />
              </View>

              {form.requiresVerification && (
                <>
                  <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>
                    Verification Permission
                  </Text>
                  <View
                    style={[
                      styles.input,
                      {
                        borderColor: colors.border,
                        backgroundColor: colors.background,
                        justifyContent: "center",
                      },
                    ]}
                  >
                    <Text style={{ color: colors.tabBarInactive, fontSize: 14 }}>
                      {form.verificationPermission || generateReasonPermission(form.code)}
                    </Text>
                  </View>
                  <Text style={[styles.consumptionHint, { color: colors.tabBarInactive }]}>
                    Auto-generated from the reason code.
                  </Text>
                </>
              )}

              {/* Category */}
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>Category (optional)</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
                value={form.category}
                onChangeText={(v) => setForm({ ...form, category: v })}
                placeholder="e.g. Operations, Waste, etc."
                placeholderTextColor={colors.tabBarInactive}
              />

              {/* Consumption Type */}
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>Consumption Type</Text>
              <View style={styles.consumptionRow}>
                {CONSUMPTION_TYPES.map((type) => {
                  const active = form.consumptionType === type.key;
                  return (
                    <TouchableOpacity
                      key={type.key}
                      style={[
                        styles.consumptionChip,
                        {
                          borderColor: active ? colors.accent : colors.border,
                          backgroundColor: active ? colors.accent + "18" : colors.background,
                        },
                      ]}
                      onPress={() => setForm({ ...form, consumptionType: type.key })}
                    >
                      <Text style={{ color: active ? colors.accent : colors.text, fontWeight: "700", fontSize: 13 }}>
                        {type.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[styles.consumptionHint, { color: colors.tabBarInactive }]}>
                {CONSUMPTION_TYPES.find((t) => t.key === form.consumptionType)?.hint}
              </Text>

              {/* Consumed products */}
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>
                Consumed products (base units per sale)
              </Text>
              <ReasonProductsEditor
                products={form.reason_products}
                onChange={(reason_products) => setForm({ ...form, reason_products })}
                colors={colors}
              />

              {/* Sort Order */}
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>Sort Order</Text>
              <TextInput
                style={[styles.input, { borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
                value={String(form.sortOrder)}
                onChangeText={(v) => setForm({ ...form, sortOrder: parseInt(v) || 0 })}
                placeholder="0"
                placeholderTextColor={colors.tabBarInactive}
                keyboardType="numeric"
              />

              {/* Active */}
              {editingReason && (
                <View style={styles.switchRow}>
                  <Text style={{ color: colors.text }}>Active</Text>
                  <Switch
                    value={form.isActive}
                    onValueChange={(v) => setForm({ ...form, isActive: v })}
                    trackColor={{ false: colors.border, true: colors.accent + "80" }}
                    thumbColor={form.isActive ? colors.accent : colors.tabBarInactive}
                  />
                </View>
              )}
            </ScrollView>

            {/* Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, { borderColor: colors.border }]}
                onPress={() => { setModalVisible(false); resetForm(); }}
              >
                <Text style={{ color: colors.text }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, { backgroundColor: colors.accent }]}
                onPress={handleSave}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={{ color: "#fff", fontWeight: "600" }}>
                    {editingReason ? "Update" : "Create"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 40, alignItems: "center" },
  addBtn: { width: 40, alignItems: "center" },
  title: { fontSize: 17, fontWeight: "700" },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, paddingBottom: 40 },
  emptyText: { textAlign: "center", marginTop: 40, fontSize: 14 },
  reasonCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
  },
  reasonHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 8,
  },
  reasonName: { fontSize: 16, fontWeight: "700" },
  reasonCode: { fontSize: 12, marginTop: 2 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginLeft: 8,
  },
  badgeText: { fontSize: 11, fontWeight: "700" },
  reasonMeta: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  tagText: { fontSize: 11, fontWeight: "600" },
  reasonCategory: { fontSize: 12, marginBottom: 4 },
  reasonActions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(128,128,128,0.2)",
  },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  actionText: { fontSize: 13, fontWeight: "600" },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalContent: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: "90%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(128,128,128,0.2)",
  },
  modalTitle: { fontSize: 18, fontWeight: "700" },
  modalScroll: { padding: 20, flexShrink: 1 },
  modalScrollContent: { paddingBottom: 8 },
  fieldLabel: { fontSize: 13, marginBottom: 6, marginTop: 12 },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
  },
  switchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
  },
  modalActions: {
    flexDirection: "row",
    gap: 12,
    padding: 20,
    paddingTop: 12,
  },
  modalBtn: {
    flex: 1,
    padding: 14,
    borderRadius: 10,
    alignItems: "center",
    borderWidth: 1,
  },
  consumptionRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 6,
  },
  consumptionChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
  },
  consumptionHint: {
    fontSize: 12,
    marginBottom: 8,
  },
  reasonProductRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  qtyInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    marginLeft: 8,
  },
  qtyInput: {
    width: 76,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    textAlign: "right",
  },
  removeBtn: {
    marginLeft: 8,
    padding: 4,
  },
  addProductBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 8,
  },
  pickerBox: {
    borderWidth: 1,
    borderRadius: 10,
    marginTop: 8,
    padding: 10,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  pickerInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 6,
  },
  pickerResult: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
