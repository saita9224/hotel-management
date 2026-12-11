// components/Inventory/AddItemSheet.jsx

import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Switch,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Modal,
  TouchableWithoutFeedback,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useInventory } from "../../context/InventoryContext";
import { useOffline }   from "../../context/OfflineContext";
import { useTheme }     from "../../hooks/useTheme";
import { useAuth }      from "../../context/AuthContext";
import { hasPermission } from "../../utils/permissions";
import { suggestCategoryService } from "../../services/inventoryService";

const UNITS = ["kg", "g", "liters", "ml", "pcs", "bags", "boxes"];

export default function AddItemSheet({ onClose }) {
  const { createProduct, serverCategories, createCategory, getReasonsForDirection, updateReorderLevel } = useInventory();
  const { isOnline } = useOffline();
  const { permissions } = useAuth();
  const { colors } = useTheme();

  // Get IN reasons for stock addition
  const inReasons = getReasonsForDirection("IN");

  const [form, setForm] = useState({
    name:                "",
    supplier:            "",
    category_id:         null,
    unit:                "kg",
    quantity:            0,
    reason:              null, // Will store reason object
    funded_by_business:  true,
    auto_deduct_on_sale: false,
    low_stock_alert:     true,
    alert_threshold:     10,
    cost_price:          "",
    notes:               "",
  });

  // Separate string state for the quantity input so the user
  // can clear it and type freely without NaN flickering
  const [quantityText,     setQuantityText]     = useState("0");
  const [submitting,       setSubmitting]       = useState(false);
  const [suggestionBanner, setSuggestionBanner] = useState(null);
  const [suggestLoading,   setSuggestLoading]   = useState(false);

  const [newCatModalVisible, setNewCatModalVisible] = useState(false);
  const [newCatName,         setNewCatName]         = useState("");
  const [newCatSaving,       setNewCatSaving]       = useState(false);

  // ── Packaging (optional, defined at creation) ──────
  const [pkgLabel,       setPkgLabel]       = useState("");
  const [pkgQtyInBase,   setPkgQtyInBase]   = useState("");
  const [pkgPurchase,    setPkgPurchase]    = useState(true);
  const [pkgSale,        setPkgSale]        = useState(true);
  const [stockUnit,      setStockUnit]      = useState("base"); // "base" | packaging label
  const [costUnit,       setCostUnit]       = useState("base"); // "base" | packaging label
  const [customUnit,     setCustomUnit]     = useState("");
  const [showCustomUnit, setShowCustomUnit] = useState(false);

  const nameRef      = useRef(null);
  const supplierRef  = useRef(null);
  const thresholdRef = useRef(null);
  const costRef      = useRef(null);
  const notesRef     = useRef(null);
  const qtyInputRef  = useRef(null);
  const suggestTimer = useRef(null);

  // Set default reason when inReasons loads
  useEffect(() => {
    if (inReasons.length > 0 && !form.reason) {
      const defaultReason = inReasons.find((r) => r.code === "PURCHASE") || inReasons[0];
      update("reason", defaultReason);
    }
  }, [inReasons, form.reason]);

  const update = (key, value) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // ── Quantity helpers ──────────────────────────────────

  const applyQuantity = (raw) => {
    const n = parseFloat(raw);
    const safe = isNaN(n) || n < 0 ? 0 : n;
    setQuantityText(String(safe));
    update("quantity", safe);
  };

  const incrementQty = () => {
    const next = form.quantity + 1;
    setQuantityText(String(next));
    update("quantity", next);
  };

  const decrementQty = () => {
    const next = Math.max(0, form.quantity - 1);
    setQuantityText(String(next));
    update("quantity", next);
  };

  const onQtyChange = (v) => {
    // Allow free typing — only strip non-numeric chars
    const cleaned = v.replace(/[^0-9.]/g, "");
    setQuantityText(cleaned);
  };

  const onQtyBlur = () => {
    applyQuantity(quantityText);
  };

  // ── Auto-suggest category ─────────────────────────────

  useEffect(() => {
    if (suggestTimer.current) clearTimeout(suggestTimer.current);

    if (form.category_id || form.name.trim().length < 3) {
      setSuggestionBanner(null);
      return;
    }

    suggestTimer.current = setTimeout(async () => {
      setSuggestLoading(true);
      try {
        const result = await suggestCategoryService(form.name);
        if (result && !form.category_id) {
          setSuggestionBanner({
            categoryId:   result.category.id,
            categoryName: result.category.name,
            matchedName:  result.matched_product_name,
          });
        } else {
          setSuggestionBanner(null);
        }
      } catch (_) {
        setSuggestionBanner(null);
      } finally {
        setSuggestLoading(false);
      }
    }, 600);

    return () => clearTimeout(suggestTimer.current);
  }, [form.name]);

  const acceptSuggestion = () => {
    if (!suggestionBanner) return;
    update("category_id", suggestionBanner.categoryId);
    setSuggestionBanner(null);
  };

  const dismissSuggestion = () => setSuggestionBanner(null);

  const selectedCategory = serverCategories.find(
    (c) => c.id === form.category_id
  ) || null;

  // ── Create new category ───────────────────────────────

  const saveNewCategory = async () => {
    const name = newCatName.trim();
    if (!name) return;
    setNewCatSaving(true);
    try {
      const cat = await createCategory(name);
      update("category_id", cat.id);
      setNewCatModalVisible(false);
      setNewCatName("");
    } catch (err) {
      Alert.alert("Error", err?.message || "Failed to create category.");
    } finally {
      setNewCatSaving(false);
    }
  };

  // ── Submit ────────────────────────────────────────────

  const pkgLabelTrim = pkgLabel.trim();
  const pkgQtyNum    = Number(pkgQtyInBase);
  const hasPackaging = pkgLabelTrim.length > 0;
  const packagingDef = hasPackaging
    ? {
        label:            pkgLabelTrim,
        quantity_in_base: pkgQtyNum,
        is_purchase_unit: pkgPurchase,
        is_sale_unit:     pkgSale,
      }
    : null;
  const costValue = form.cost_price.trim() === "" ? null : Number(form.cost_price);
  const costPackaging = hasPackaging && costUnit === pkgLabelTrim ? pkgLabelTrim : null;

  const submit = async () => {
    if (!form.name.trim())
      return Alert.alert("Validation", "Item name is required.");
    if (!form.category_id)
      return Alert.alert("Validation", "Please select a category.");
    if (hasQuantity && !form.reason)
      return Alert.alert("Validation", "Please select a reason for stock.");
    if (hasQuantity && form.reason?.requiresVerification && form.reason?.verificationPermission) {
      if (!hasPermission(permissions, form.reason.verificationPermission)) {
        return Alert.alert(
          "Permission Required",
          `This reason requires ${form.reason.verificationPermission} permission.`
        );
      }
    }
    if (hasPackaging) {
      if (!pkgQtyNum || pkgQtyNum <= 0)
        return Alert.alert("Validation", "Packaging quantity in base units must be greater than zero.");
      if (pkgLabelTrim.toLowerCase() === String(form.unit).toLowerCase())
        return Alert.alert("Validation", `Packaging label can't be the same as the base unit (${form.unit}).`);
      if (!pkgPurchase && !pkgSale)
        return Alert.alert("Validation", "Enable at least one of Purchase or Sale unit.");
    }
    if (form.cost_price.trim() !== "" && (costValue == null || isNaN(costValue) || costValue < 0)) {
      return Alert.alert("Validation", "Cost price must be a valid number.");
    }

    try {
      setSubmitting(true);
      const productId = await createProduct({
        name:                form.name.trim(),
        category_id:         form.category_id,
        unit:                form.unit,
        quantity:            form.quantity,
        reason:              form.reason?.code || null,
        funded_by_business:  form.funded_by_business,
        auto_deduct_on_sale: form.auto_deduct_on_sale,
        cost_per_unit:       costValue,
        cost_packaging:      costPackaging,
        notes:               form.notes.trim() || null,
        packaging_def:       packagingDef,
        stock_unit:          hasPackaging && stockUnit === pkgLabelTrim ? pkgLabelTrim : null,
      });

      // Par level is online-only (not in the sync registry) — best-effort
      // after creation; failure shouldn't block the item being saved.
      if (isOnline && productId && form.low_stock_alert && Number(form.alert_threshold) > 0) {
        try {
          await updateReorderLevel(productId, Number(form.alert_threshold));
        } catch (reorderErr) {
          console.warn("Failed to set reorder level:", reorderErr?.message);
        }
      }

      onClose?.();
    } catch (err) {
      Alert.alert("Error", err?.message || "Failed to add item.");
    } finally {
      setSubmitting(false);
    }
  };

  const hasQuantity = form.quantity > 0;

  return (
    <>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 20 : 0}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* ── HEADER ── */}
          <View style={styles.header}>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { color: colors.text }]}>
              Add Inventory Item
            </Text>
            <View style={{ width: 22 }} />
          </View>

          {/* ══════════════════════════════════════
              SECTION 1 — ITEM DETAILS
          ══════════════════════════════════════ */}
          <Text style={[styles.sectionHeader, { color: colors.accent }]}>
            Item Details
          </Text>

          {/* Item Name */}
          <Text style={[styles.fieldLabel, { color: colors.tabBarInactive }]}>
            Item Name
          </Text>
          <View style={[styles.fieldRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <Ionicons name="pricetag-outline" size={15} color={colors.tabBarInactive} style={styles.fieldIcon} />
            <TextInput
              ref={nameRef}
              style={[styles.fieldInput, { color: colors.text }]}
              placeholder="e.g. Basmati Rice"
              placeholderTextColor={colors.tabBarInactive}
              value={form.name}
              onChangeText={(v) => update("name", v)}
              returnKeyType="next"
              onSubmitEditing={() => supplierRef.current?.focus()}
              blurOnSubmit={false}
            />
            {suggestLoading && (
              <ActivityIndicator size="small" color={colors.accent} style={{ marginRight: 8 }} />
            )}
          </View>

          {/* Auto-suggest banner */}
          {suggestionBanner && (
            <View style={[styles.suggestionBanner, { backgroundColor: colors.accent + "15", borderColor: colors.accent }]}>
              <Ionicons name="bulb-outline" size={15} color={colors.accent} />
              <Text style={[styles.suggestionText, { color: colors.accent }]}>
                Similar to {'"'}{suggestionBanner.matchedName}{'"'} — use category{" "}
                <Text style={{ fontWeight: "700" }}>{suggestionBanner.categoryName}</Text>?
              </Text>
              <TouchableOpacity onPress={acceptSuggestion} style={styles.suggestionAccept}>
                <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 12 }}>Yes</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={dismissSuggestion} style={{ padding: 4 }}>
                <Ionicons name="close" size={14} color={colors.tabBarInactive} />
              </TouchableOpacity>
            </View>
          )}

          {/* Category */}
          <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 12 }]}>
            Category
          </Text>

          {selectedCategory && (
            <View style={[styles.selectedCatRow, { backgroundColor: colors.accent + "15", borderColor: colors.accent }]}>
              <Ionicons name="checkmark-circle" size={16} color={colors.accent} />
              <Text style={{ color: colors.accent, fontWeight: "600", fontSize: 13, flex: 1, marginLeft: 6 }}>
                {selectedCategory.name}
              </Text>
              <TouchableOpacity onPress={() => update("category_id", null)}>
                <Ionicons name="close-circle" size={18} color={colors.tabBarInactive} />
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.categoryGrid}>
            {serverCategories.map((cat) => {
              const active = form.category_id === cat.id;
              return (
                <TouchableOpacity
                  key={cat.id}
                  onPress={() => update("category_id", active ? null : cat.id)}
                  style={[
                    styles.categoryCard,
                    {
                      backgroundColor: active ? colors.accent : colors.background,
                      borderColor:     active ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name={active ? "checkmark-circle" : "folder-outline"}
                    size={22}
                    color={active ? "#fff" : colors.tabBarInactive}
                  />
                  <Text style={[styles.categoryCardLabel, { color: active ? "#fff" : colors.text }]}>
                    {cat.name}
                  </Text>
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              onPress={() => setNewCatModalVisible(true)}
              style={[
                styles.categoryCard,
                styles.newCatCard,
                { borderColor: colors.border, backgroundColor: colors.background },
              ]}
            >
              <Ionicons name="add-circle-outline" size={22} color={colors.tabBarInactive} />
              <Text style={[styles.categoryCardLabel, { color: colors.tabBarInactive }]}>New</Text>
            </TouchableOpacity>
          </View>

          {/* Supplier */}
          <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 12 }]}>
            Supplier <Text style={{ fontSize: 11, fontWeight: "400" }}>(optional)</Text>
          </Text>
          <View style={[styles.fieldRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <Ionicons name="business-outline" size={15} color={colors.tabBarInactive} style={styles.fieldIcon} />
            <TextInput
              ref={supplierRef}
              style={[styles.fieldInput, { color: colors.text }]}
              placeholder="Supplier name"
              placeholderTextColor={colors.tabBarInactive}
              value={form.supplier}
              onChangeText={(v) => update("supplier", v)}
              returnKeyType="next"
              blurOnSubmit
            />
          </View>

          {/* Unit of Measure */}
          <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 12 }]}>
            Unit of Measure
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillRow}>
            {UNITS.map((u) => {
              const active = !showCustomUnit && form.unit === u;
              return (
                <TouchableOpacity
                  key={u}
                  onPress={() => { setShowCustomUnit(false); update("unit", u); }}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active ? colors.accent : colors.background,
                      borderColor:     active ? colors.accent : colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: active ? "#fff" : colors.text, fontWeight: "600", fontSize: 13 }}>
                    {u}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              onPress={() => setShowCustomUnit(true)}
              style={[
                styles.pill,
                {
                  backgroundColor: showCustomUnit ? colors.accent : colors.background,
                  borderColor:     showCustomUnit ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: showCustomUnit ? "#fff" : colors.text, fontWeight: "600", fontSize: 13 }}>
                Other
              </Text>
            </TouchableOpacity>
          </ScrollView>

          {showCustomUnit && (
            <View style={[styles.fieldRow, { borderColor: colors.border, backgroundColor: colors.background, marginTop: 8 }]}>
              <Ionicons name="create-outline" size={15} color={colors.tabBarInactive} style={styles.fieldIcon} />
              <TextInput
                style={[styles.fieldInput, { color: colors.text }]}
                placeholder='Custom unit (e.g. "bunch", "tray", "dozen")'
                placeholderTextColor={colors.tabBarInactive}
                value={customUnit}
                onChangeText={(v) => {
                  setCustomUnit(v);
                  update("unit", v.trim() || "pcs");
                }}
                autoCapitalize="none"
                returnKeyType="done"
              />
            </View>
          )}

          {/* ══════════════════════════════════════
              SECTION 2 — STOCK & COST
          ══════════════════════════════════════ */}
          <Text style={[styles.sectionHeader, { color: colors.accent, marginTop: 20 }]}>
            Stock & Cost
          </Text>

          {/* ── Packaging (optional) ── */}
          <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 14 }]}>
            Packaging <Text style={{ fontSize: 11, fontWeight: "400" }}>(optional — e.g. bag, crate)</Text>
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              style={[styles.fieldRow, { flex: 1, borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
              placeholder='Label (e.g. "bag")'
              placeholderTextColor={colors.tabBarInactive}
              value={pkgLabel}
              onChangeText={setPkgLabel}
              autoCapitalize="none"
            />
            <TextInput
              style={[styles.fieldRow, { width: 110, borderColor: colors.border, color: colors.text, backgroundColor: colors.background }]}
              placeholder={`= ? ${form.unit}`}
              placeholderTextColor={colors.tabBarInactive}
              keyboardType="decimal-pad"
              value={pkgQtyInBase}
              onChangeText={setPkgQtyInBase}
            />
          </View>
          {hasPackaging && (
            <>
              <View style={styles.toggleRow}>
                <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>Purchase unit</Text>
                <Switch
                  value={pkgPurchase}
                  onValueChange={setPkgPurchase}
                  trackColor={{ false: colors.border, true: colors.accent + "80" }}
                  thumbColor={pkgPurchase ? colors.accent : colors.tabBarInactive}
                />
              </View>
              <View style={[styles.toggleRow, { marginTop: 8 }]}>
                <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>Sale unit</Text>
                <Switch
                  value={pkgSale}
                  onValueChange={setPkgSale}
                  trackColor={{ false: colors.border, true: colors.accent + "80" }}
                  thumbColor={pkgSale ? colors.accent : colors.tabBarInactive}
                />
              </View>
            </>
          )}

          {/* ── STOCK QUANTITY — hybrid stepper + direct input ── */}
          <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 14 }]}>
            Stock Quantity
          </Text>

          {/* Unit selector — only when a packaging was defined above */}
          {hasPackaging && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
              <TouchableOpacity
                onPress={() => setStockUnit("base")}
                style={{
                  paddingVertical: 6, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1,
                  backgroundColor: stockUnit === "base" ? colors.accent : colors.background,
                  borderColor: stockUnit === "base" ? colors.accent : colors.border,
                }}
              >
                <Text style={{ color: stockUnit === "base" ? "#fff" : colors.text, fontWeight: "600", fontSize: 12 }}>
                  {form.unit}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setStockUnit(pkgLabelTrim)}
                style={{
                  paddingVertical: 6, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1,
                  backgroundColor: stockUnit === pkgLabelTrim ? colors.accent : colors.background,
                  borderColor: stockUnit === pkgLabelTrim ? colors.accent : colors.border,
                }}
              >
                <Text style={{ color: stockUnit === pkgLabelTrim ? "#fff" : colors.text, fontWeight: "600", fontSize: 12 }}>
                  {pkgLabelTrim}
                </Text>
              </TouchableOpacity>
            </View>
          )}
          {hasPackaging && stockUnit !== "base" && form.quantity > 0 && pkgQtyNum > 0 && (
            <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginBottom: 6 }}>
              {form.quantity} {pkgLabelTrim} = {form.quantity * pkgQtyNum} {form.unit}
            </Text>
          )}
          <View style={[styles.stepper, { borderColor: colors.border, backgroundColor: colors.background }]}>

            {/* Decrement */}
            <TouchableOpacity
              onPress={decrementQty}
              style={[styles.stepBtn, { borderRightColor: colors.border }]}
            >
              <Ionicons name="remove" size={22} color={form.quantity > 0 ? colors.text : colors.tabBarInactive} />
            </TouchableOpacity>

            {/* Editable centre — tap to type directly */}
            <TextInput
              ref={qtyInputRef}
              style={[styles.stepInput, { color: colors.text }]}
              value={quantityText}
              onChangeText={onQtyChange}
              onBlur={onQtyBlur}
              keyboardType="decimal-pad"
              textAlign="center"
              returnKeyType="done"
              onSubmitEditing={onQtyBlur}
              selectTextOnFocus
            />

            {/* Unit label beside the number */}
            <Text style={[styles.stepUnit, { color: colors.tabBarInactive }]}>
              {hasPackaging && stockUnit !== "base" ? pkgLabelTrim : form.unit}
            </Text>

            {/* Increment */}
            <TouchableOpacity
              onPress={incrementQty}
              style={[styles.stepBtn, { borderLeftColor: colors.border }]}
            >
              <Ionicons name="add" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>
          <Text style={{ color: colors.tabBarInactive, fontSize: 11, marginTop: 4 }}>
            Tap the number to type directly, or use − / + to adjust.
          </Text>

          {/* Cost Price */}
          <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 14 }]}>
            Cost Price (per {hasPackaging && costUnit === pkgLabelTrim ? pkgLabelTrim : form.unit}){" "}
            <Text style={{ fontSize: 11, fontWeight: "400" }}>(optional)</Text>
          </Text>
          <View style={[styles.fieldRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <Text style={[styles.currencySymbol, { color: colors.tabBarInactive }]}>KES</Text>
            <TextInput
              ref={costRef}
              keyboardType="decimal-pad"
              style={[styles.fieldInput, { color: colors.text }]}
              placeholder="0.00"
              placeholderTextColor={colors.tabBarInactive}
              value={form.cost_price}
              onChangeText={(v) => update("cost_price", v)}
              returnKeyType="next"
              onSubmitEditing={() => notesRef.current?.focus()}
              blurOnSubmit={false}
            />
          </View>

          {hasPackaging && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
              <TouchableOpacity
                onPress={() => setCostUnit("base")}
                style={{
                  paddingVertical: 6, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1,
                  backgroundColor: costUnit === "base" ? colors.accent : colors.background,
                  borderColor: costUnit === "base" ? colors.accent : colors.border,
                }}
              >
                <Text style={{ color: costUnit === "base" ? "#fff" : colors.text, fontWeight: "600", fontSize: 12 }}>
                  per {form.unit}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setCostUnit(pkgLabelTrim)}
                style={{
                  paddingVertical: 6, paddingHorizontal: 12, borderRadius: 20, borderWidth: 1,
                  backgroundColor: costUnit === pkgLabelTrim ? colors.accent : colors.background,
                  borderColor: costUnit === pkgLabelTrim ? colors.accent : colors.border,
                }}
              >
                <Text style={{ color: costUnit === pkgLabelTrim ? "#fff" : colors.text, fontWeight: "600", fontSize: 12 }}>
                  per {pkgLabelTrim}
                </Text>
              </TouchableOpacity>
            </View>
          )}
          {hasPackaging && costUnit === pkgLabelTrim && Number(form.cost_price) > 0 && pkgQtyNum > 0 && (
            <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 6 }}>
              KES {Number(form.cost_price).toLocaleString("en-KE", { maximumFractionDigits: 2 })}/{pkgLabelTrim} = KES{" "}
              {(Number(form.cost_price) / pkgQtyNum).toLocaleString("en-KE", { maximumFractionDigits: 2 })}/{form.unit}
            </Text>
          )}

          {/* Reason + Funded — only when quantity > 0 */}
          {hasQuantity && (
            <>
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 12 }]}>
                Reason for Stock
              </Text>
              {inReasons.length === 0 ? (
                <Text style={{ color: colors.tabBarInactive, fontSize: 13, marginBottom: 12 }}>
                  No reasons available. Please check your connection or contact admin.
                </Text>
              ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillRow}>
                  {inReasons.map((r) => {
                    const active = form.reason?.id === r.id;
                    const requiresVerification = r.requiresVerification && r.verificationPermission &&
                      !hasPermission(permissions, r.verificationPermission);
                    return (
                      <TouchableOpacity
                        key={r.id}
                        onPress={() => !requiresVerification && update("reason", r)}
                        disabled={requiresVerification}
                        style={[
                          styles.pill,
                          {
                            backgroundColor: active ? colors.accent : colors.background,
                            borderColor:     active ? colors.accent : colors.border,
                            opacity: requiresVerification ? 0.5 : 1,
                          },
                        ]}
                      >
                        <Text style={{ color: active ? "#fff" : colors.text, fontWeight: "600", fontSize: 13 }}>
                          {r.name}
                          {requiresVerification && " 🔒"}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              <View style={[styles.toggleRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: "600", fontSize: 14 }}>
                    Funded by Business
                  </Text>
                  <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
                    Was this stock paid for by the business?
                  </Text>
                </View>
                <Switch
                  value={form.funded_by_business}
                  onValueChange={(v) => update("funded_by_business", v)}
                  trackColor={{ false: colors.border, true: colors.accent + "80" }}
                  thumbColor={form.funded_by_business ? colors.accent : colors.tabBarInactive}
                />
              </View>
            </>
          )}

          {/* ══════════════════════════════════════
              SECTION 3 — SETTINGS
          ══════════════════════════════════════ */}
          <Text style={[styles.sectionHeader, { color: colors.accent, marginTop: 20 }]}>
            Settings
          </Text>

          {/* Low Stock Alert */}
          <View style={[styles.toggleRow, { borderColor: colors.border, backgroundColor: colors.background, marginTop: 14 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: "600", fontSize: 14 }}>
                Low Stock Alert
              </Text>
              <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
                Notify when below threshold
              </Text>
            </View>
            <Switch
              value={form.low_stock_alert}
              onValueChange={(v) => update("low_stock_alert", v)}
              trackColor={{ false: colors.border, true: colors.accent + "80" }}
              thumbColor={form.low_stock_alert ? colors.accent : colors.tabBarInactive}
            />
          </View>

          {form.low_stock_alert && (
            <>
              <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 12 }]}>
                Alert Threshold
              </Text>
              <View style={[styles.fieldRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
                <Ionicons name="warning-outline" size={15} color={colors.tabBarInactive} style={styles.fieldIcon} />
                <TextInput
                  ref={thresholdRef}
                  keyboardType="numeric"
                  style={[styles.fieldInput, { color: colors.text }]}
                  placeholder="10"
                  placeholderTextColor={colors.tabBarInactive}
                  value={String(form.alert_threshold)}
                  onChangeText={(v) => update("alert_threshold", Number(v) || 0)}
                  returnKeyType="next"
                  blurOnSubmit
                />
              </View>
            </>
          )}

          {/* Track as POS Item */}
          <View style={[styles.toggleRow, { borderColor: colors.border, backgroundColor: colors.background, marginTop: 12 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: "600", fontSize: 14 }}>
                Track as POS Item
              </Text>
              <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
                Auto-deduct stock on Point of Sale transactions
              </Text>
            </View>
            <Switch
              value={form.auto_deduct_on_sale}
              onValueChange={(v) => update("auto_deduct_on_sale", v)}
              trackColor={{ false: colors.border, true: colors.accent + "80" }}
              thumbColor={form.auto_deduct_on_sale ? colors.accent : colors.tabBarInactive}
            />
          </View>

          {/* Notes */}
          <Text style={[styles.fieldLabel, { color: colors.tabBarInactive, marginTop: 12 }]}>
            Notes <Text style={{ fontSize: 11, fontWeight: "400" }}>(optional)</Text>
          </Text>
          <TextInput
            ref={notesRef}
            style={[
              styles.fieldRow,
              styles.textArea,
              { borderColor: colors.border, color: colors.text, backgroundColor: colors.background },
            ]}
            placeholder="e.g. Opening stock, delivered by supplier..."
            placeholderTextColor={colors.tabBarInactive}
            value={form.notes}
            onChangeText={(v) => update("notes", v)}
            multiline
            numberOfLines={3}
            returnKeyType="done"
            blurOnSubmit
          />

          {/* Submit */}
          <TouchableOpacity
            style={[styles.submitBtn, { backgroundColor: submitting ? colors.border : colors.accent }]}
            onPress={submit}
            disabled={submitting}
          >
            <Ionicons name="save-outline" size={18} color="#fff" style={{ marginRight: 8 }} />
            <Text style={styles.submitText}>
              {submitting ? "Saving..." : "Save Inventory Item"}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ══════════════════════════════════════════════════
          NEW CATEGORY MODAL
      ══════════════════════════════════════════════════ */}
      <Modal
        visible={newCatModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => { setNewCatModalVisible(false); setNewCatName(""); }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={catModal.overlay}
        >
          <ScrollView
            contentContainerStyle={catModal.scrollContainer}
            keyboardShouldPersistTaps="handled"
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            <TouchableWithoutFeedback onPress={() => { setNewCatModalVisible(false); setNewCatName(""); }}>
              <View style={catModal.backdropTouchArea} />
            </TouchableWithoutFeedback>
            <View style={[catModal.sheet, { backgroundColor: colors.card }]}>
              <View style={catModal.handleRow}>
                <View style={[catModal.handle, { backgroundColor: colors.border }]} />
              </View>
              <View style={[catModal.iconCircle, { backgroundColor: colors.accent + "20" }]}>
                <Ionicons name="folder-open-outline" size={26} color={colors.accent} />
              </View>
              <Text style={[catModal.title, { color: colors.text }]}>New Category</Text>
              <Text style={[catModal.subtitle, { color: colors.tabBarInactive }]}>
                Give your new category a name. It will be available across all products.
              </Text>

              <View style={[styles.fieldRow, { borderColor: colors.accent, backgroundColor: colors.background, marginBottom: 20 }]}>
                <Ionicons name="folder-outline" size={15} color={colors.accent} style={styles.fieldIcon} />
                <TextInput
                  autoFocus
                  placeholder="e.g. Cleaning Supplies, Snacks..."
                  placeholderTextColor={colors.tabBarInactive}
                  value={newCatName}
                  onChangeText={setNewCatName}
                  style={[styles.fieldInput, { color: colors.text }]}
                  returnKeyType="done"
                  onSubmitEditing={saveNewCategory}
                />
              </View>

              <TouchableOpacity
                style={[catModal.primaryBtn, {
                  backgroundColor: newCatSaving || !newCatName.trim()
                    ? colors.border
                    : colors.accent,
                }]}
                onPress={saveNewCategory}
                disabled={newCatSaving || !newCatName.trim()}
              >
                {newCatSaving
                  ? <ActivityIndicator color="#fff" />
                  : <Text style={catModal.primaryBtnText}>Create Category</Text>
                }
              </TouchableOpacity>

              <TouchableOpacity
                style={[catModal.secondaryBtn, { borderColor: colors.border }]}
                onPress={() => { setNewCatModalVisible(false); setNewCatName(""); }}
              >
                <Text style={[catModal.secondaryBtnText, { color: colors.tabBarInactive }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

// ─────────────────────────────────────────────────────────
// STYLES
// ─────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  scroll:        { paddingBottom: 48, flexGrow: 1 },
  header:        { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  headerTitle:   { fontSize: 16, fontWeight: "700" },
  sectionHeader: { fontSize: 14, fontWeight: "700", letterSpacing: 0.5, marginTop: 20, marginBottom: 12 },
  fieldLabel:    { fontSize: 13, marginBottom: 6, marginTop: 4 },

  fieldRow:  { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, minHeight: 44 },
  fieldIcon: { marginRight: 8 },
  fieldInput:{ flex: 1, fontSize: 14, paddingVertical: Platform.OS === "ios" ? 10 : 8 },
  textArea:  { minHeight: 80, textAlignVertical: "top", alignItems: "flex-start", paddingTop: 10 },

  currencySymbol: { fontSize: 13, fontWeight: "600", marginRight: 4 },

  suggestionBanner: {
    flexDirection: "row",
    alignItems:    "center",
    gap:           6,
    borderWidth:   1,
    borderRadius:  8,
    padding:       10,
    marginTop:     6,
  },
  suggestionText:   { flex: 1, fontSize: 12 },
  suggestionAccept: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },

  selectedCatRow: {
    flexDirection: "row",
    alignItems:    "center",
    borderWidth:   1,
    borderRadius:  8,
    padding:       10,
    marginBottom:  8,
  },

  categoryGrid:     { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 4 },
  categoryCard:     { width: "47%", borderWidth: 1, borderRadius: 12, paddingVertical: 14, alignItems: "center", gap: 6 },
  categoryCardLabel:{ fontSize: 12, fontWeight: "600", textAlign: "center" },
  newCatCard:       { borderStyle: "dashed" },

  pillRow: { marginVertical: 4 },
  pill:    { paddingVertical: 7, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, marginRight: 8 },

  toggleRow: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 10, gap: 12 },

  // ── Hybrid stepper ──────────────────────────────────
  stepper: {
    flexDirection:  "row",
    alignItems:     "center",
    borderWidth:    1,
    borderRadius:   10,
    overflow:       "hidden",
    height:         56,
  },
  stepBtn: {
    width:           52,
    height:          "100%",
    alignItems:      "center",
    justifyContent:  "center",
    borderRightWidth: 0,
    borderLeftWidth:  0,
  },
  stepInput: {
    flex:       1,
    fontSize:   22,
    fontWeight: "700",
    textAlign:  "center",
    paddingVertical: 0,
    height:     "100%",
  },
  stepUnit: {
    fontSize:    13,
    fontWeight:  "500",
    marginRight: 10,
  },

  submitBtn:  { marginTop: 24, padding: 14, borderRadius: 12, alignItems: "center", flexDirection: "row", justifyContent: "center" },
  submitText: { color: "#fff", fontWeight: "700", fontSize: 15 },
});

const catModal = StyleSheet.create({
  overlay:           { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  scrollContainer:   { flexGrow: 1, justifyContent: "flex-end" },
  backdropTouchArea: { flex: 1, minHeight: 60 },
  backdrop:          { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet:             { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 24, paddingBottom: Platform.OS === "ios" ? 34 : 24 },
  handleRow:         { alignItems: "center", paddingVertical: 12 },
  handle:            { width: 40, height: 4, borderRadius: 2 },
  iconCircle:        { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", alignSelf: "center", marginBottom: 14 },
  title:             { fontSize: 18, fontWeight: "700", textAlign: "center", marginBottom: 6 },
  subtitle:          { fontSize: 13, textAlign: "center", lineHeight: 20, marginBottom: 18 },
  primaryBtn:        { padding: 14, borderRadius: 12, alignItems: "center", marginBottom: 10 },
  primaryBtnText:    { color: "#fff", fontWeight: "700", fontSize: 15 },
  secondaryBtn:      { padding: 14, borderRadius: 12, alignItems: "center", borderWidth: 1 },
  secondaryBtnText:  { fontWeight: "600", fontSize: 15 },
});
