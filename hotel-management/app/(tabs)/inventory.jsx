// app/(tabs)/inventory.jsx

import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  BackHandler,
  Animated,
  Dimensions,
  TouchableWithoutFeedback,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import { useNavigation } from "expo-router";

import { useInventory } from "../../context/InventoryContext";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../hooks/useTheme";
import { hasPermission, PERMISSIONS } from "../../utils/permissions";

import AddItemSheet      from "../../components/Inventory/AddItemSheet";
import DeductStockModal  from "../../components/Inventory/DeductStockModal";
import PackagingSheet    from "../../components/Inventory/PackagingSheet";
import ProductCostSheet  from "../../components/Inventory/ProductCostSheet";
import StockHistorySheet from "../../components/Inventory/StockHistorySheet";
import StockCountScreen  from "../../components/Inventory/StockCountScreen";
import SearchBar         from "../../components/common/SearchBar";
import SearchSuggestions from "../../components/common/SearchSuggestions";
import FilterChips       from "../../components/common/FilterChips";
import EmptyState        from "../../components/common/EmptyState";
import { SemanticColors } from "../../theme/tokens";

const SCREEN_HEIGHT = Dimensions.get("window").height;
const SHEET_HEIGHT  = SCREEN_HEIGHT * 0.82;

const STOCK_COLORS = {
  ok:  SemanticColors.success,
  low: SemanticColors.warning,
  out: SemanticColors.danger,
};

const TABS = [
  { key: "inventory",  label: "Inventory"   },
  { key: "stockcount", label: "Stock Count" },
];

function HeaderToggle({ activeTab, onPress, colors }) {
  return (
    <View style={[toggle.wrapper, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {TABS.map((t) => {
        const active = activeTab === t.key;
        return (
          <TouchableOpacity
            key={t.key}
            style={[toggle.btn, active && { backgroundColor: colors.accent }]}
            onPress={() => onPress(t.key)}
          >
            <Text style={{
              color:      active ? "#fff" : colors.tabBarInactive,
              fontWeight: "600",
              fontSize:   14,
            }}>
              {t.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const toggle = StyleSheet.create({
  wrapper: { flexDirection: "row", borderRadius: 8, borderWidth: 1, padding: 3, gap: 3 },
  btn:     { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6, alignItems: "center", justifyContent: "center" },
});

export default function InventoryScreen() {
  const { colors } = useTheme();
  const { permissions = [] } = useAuth();
  const canUpdateCost = hasPermission(permissions, PERMISSIONS.INVENTORY_PRODUCT_UPDATE);
  const {
    products,
    categories,
    loading,
    loadProducts,
    loadCategories,
    loadPendingReconciliations,
  } = useInventory();
  const navigation = useNavigation();

  const [activeTab,        setActiveTab]        = useState("inventory");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [searchQuery,      setSearchQuery]      = useState("");
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [showAddSheet,     setShowAddSheet]     = useState(false);
  const [selectedProduct,  setSelectedProduct]  = useState(null);
  const [showDeduct,       setShowDeduct]       = useState(false);
  const [showHistory,      setShowHistory]      = useState(false);
  const [showPackaging,    setShowPackaging]    = useState(false);
  const [showCost,         setShowCost]         = useState(false);

  const slideAnim    = useRef(new Animated.Value(SHEET_HEIGHT)).current;
  const backdropAnim = useRef(new Animated.Value(0)).current;
  const focusRefreshRef = useRef({
    loadProducts,
    loadCategories,
    loadPendingReconciliations,
  });

  focusRefreshRef.current = {
    loadProducts,
    loadCategories,
    loadPendingReconciliations,
  };

  useFocusEffect(
    useCallback(() => {
      focusRefreshRef.current.loadProducts();
      focusRefreshRef.current.loadCategories();
      focusRefreshRef.current.loadPendingReconciliations();
    }, [])
  );

  useEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <HeaderToggle activeTab={activeTab} onPress={setActiveTab} colors={colors} />
      ),
      headerStyle: { backgroundColor: colors.background, height: 58 },
    });
  }, [activeTab, colors]);

  const openSheet = () => {
    setShowAddSheet(true);
    Animated.parallel([
      Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, bounciness: 4 }),
      Animated.timing(backdropAnim, { toValue: 1, duration: 250, useNativeDriver: true }),
    ]).start();
  };

  const closeSheet = () => {
    Animated.parallel([
      Animated.timing(slideAnim, { toValue: SHEET_HEIGHT, duration: 220, useNativeDriver: true }),
      Animated.timing(backdropAnim, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start(() => setShowAddSheet(false));
  };

  useEffect(() => {
    const onBackPress = () => {
      if (showAddSheet) { closeSheet(); return true; }
      if (showDeduct)   { setShowDeduct(false); return true; }
      if (showHistory)  { setShowHistory(false); return true; }
      if (showPackaging) { setShowPackaging(false); return true; }
      if (showCost)     { setShowCost(false); return true; }
      return false;
    };
    const sub = BackHandler.addEventListener("hardwareBackPress", onBackPress);
    return () => sub.remove();
  }, [showAddSheet, showDeduct, showHistory, showPackaging, showCost]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      // category is now an object — compare against category.name
      const categoryName = p.category?.name || "Uncategorized";
      const matchCategory =
        selectedCategory === "All" ||
        categoryName.toLowerCase() === selectedCategory.toLowerCase();
      const matchSearch =
        !searchQuery.trim() ||
        p.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCategory && matchSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  const searchSuggestions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (query.length < 2) return [];

    const rank = (name) => {
      if (name === query) return 0;
      if (name.startsWith(query)) return 1;
      return 2;
    };

    return products
      .map((product) => ({ product, name: String(product.name || "").toLowerCase() }))
      .filter(({ name }) => name.includes(query))
      .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
      .slice(0, 6)
      .map(({ product }) => ({
        id: product.id,
        title: product.name,
        subtitle: `${product.category?.name || "Uncategorized"} • ${Number(product.current_stock ?? 0)} ${product.unit || ""}`,
        icon: "cube-outline",
        product,
      }));
  }, [products, searchQuery]);

  const categoryGroups = useMemo(() => {
    const groups = {};
    filteredProducts.forEach((p) => {
      const key = p.category?.name || "Uncategorized";
      if (!groups[key]) groups[key] = { category: key, items: [] };
      groups[key].items.push(p);
    });
    return Object.values(groups).sort((a, b) => a.category.localeCompare(b.category));
  }, [filteredProducts]);

  const getStockColor = (qty) => {
    if (qty <= 0) return STOCK_COLORS.out;
    if (qty < 10) return STOCK_COLORS.low;
    return STOCK_COLORS.ok;
  };

  const getStockLabel = (qty) => {
    if (qty <= 0) return "Out of Stock";
    if (qty < 10) return "Low Stock";
    return null;
  };

  const renderProduct = (product) => {
    const stockColor = getStockColor(product.current_stock);
    const stockLabel = getStockLabel(product.current_stock);
    return (
      <View key={product.id} style={[styles.productCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
            <Text style={[styles.productName, { color: colors.text }]} numberOfLines={1}>
              {product.name}
            </Text>
            {product.auto_deduct_on_sale && (
              <View style={[styles.posBadge, { backgroundColor: colors.accent + "20" }]}>
                <Text style={{ color: colors.accent, fontSize: 10, fontWeight: "700" }}>POS</Text>
              </View>
            )}
          </View>
          {stockLabel && (
            <View style={[styles.stockBadge, { backgroundColor: stockColor + "20" }]}>
              <Text style={{ color: stockColor, fontSize: 11, fontWeight: "700" }}>{stockLabel}</Text>
            </View>
          )}
        </View>

        {/* Show category name as a subtle tag */}
        {product.category?.name && (
          <Text style={{ color: colors.tabBarInactive, fontSize: 11, marginTop: 2 }} numberOfLines={1}>
            {product.category.name}
          </Text>
        )}

        <Text style={{ color: stockColor, fontWeight: "700", fontSize: 18, marginTop: 6 }}>
          {product.current_stock} {product.unit}
          {(() => {
            const salePkgs = (product.packagings || []).filter((pk) => pk.is_sale_unit && pk.quantity_in_base > 0);
            if (!salePkgs.length || !product.current_stock) return null;
            const eq = salePkgs
              .map((pk) => {
                const n = product.current_stock / pk.quantity_in_base;
                return n >= 1 ? `≈ ${parseFloat(n.toFixed(1))} ${pk.label}` : null;
              })
              .filter(Boolean)
              .join(", ");
            return eq ? <Text style={{ color: colors.tabBarInactive, fontWeight: "400", fontSize: 12 }}>{"  (" + eq + ")"}</Text> : null;
          })()}
        </Text>

        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.actionBtnPrimary, { backgroundColor: colors.accent }]}
            onPress={() => { setSelectedProduct(product); setShowDeduct(true); }}
          >
            <Ionicons name="remove-circle-outline" size={14} color="#fff" />
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 12 }}>Deduct</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.border }]}
            onPress={() => { setSelectedProduct(product); setShowHistory(true); }}
          >
            <Ionicons name="time-outline" size={14} color={colors.tabBarInactive} />
            <Text style={{ color: colors.tabBarInactive, fontWeight: "600", fontSize: 12 }}>History</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: colors.border }]}
            onPress={() => { setSelectedProduct(product); setShowPackaging(true); }}
          >
            <Ionicons name="pricetags-outline" size={14} color={colors.tabBarInactive} />
            <Text style={{ color: colors.tabBarInactive, fontWeight: "600", fontSize: 12 }}>Units</Text>
          </TouchableOpacity>
          {canUpdateCost && (
            <TouchableOpacity
              style={[styles.actionBtn, { borderColor: colors.border }]}
              onPress={() => { setSelectedProduct(product); setShowCost(true); }}
            >
              <Ionicons name="cash-outline" size={14} color={colors.tabBarInactive} />
              <Text style={{ color: colors.tabBarInactive, fontWeight: "600", fontSize: 12 }}>Cost</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const renderGroup = ({ item }) => (
    <View style={styles.group}>
      <Text style={[styles.categoryLabel, { color: colors.tabBarInactive }]}>
        {item.category.toUpperCase()}
      </Text>
      {item.items.map((product) => renderProduct(product))}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        {activeTab === "inventory" && (
          <>
            <SearchBar
              value={searchQuery}
              onChangeText={(value) => {
                setSearchQuery(value);
                setSuggestionsDismissed(false);
              }}
              placeholder="Search products..."
              style={{ marginBottom: 8, marginHorizontal: 12 }}
            />
            <SearchSuggestions
              visible={!suggestionsDismissed}
              suggestions={searchSuggestions}
              onSelect={(suggestion) => {
                setSearchQuery(suggestion.title);
                setSelectedCategory("All");
                setSuggestionsDismissed(true);
              }}
              style={{ marginBottom: 8, marginHorizontal: 12 }}
            />
            <FilterChips
              options={categories
                .filter((c) => c !== "All")
                .map((c) => ({ key: c, label: c }))}
              selected={selectedCategory === "All" ? null : selectedCategory}
              onSelect={(key) => setSelectedCategory(key ?? "All")}
            />
            <FlatList
              data={categoryGroups}
              keyExtractor={(item) => item.category}
              renderItem={renderGroup}
              contentContainerStyle={{ paddingBottom: 120, paddingHorizontal: 16, paddingTop: 4 }}
              ListEmptyComponent={
                <EmptyState
                  icon="cube-outline"
                  title="No items found"
                  description="Try a different search or category."
                />
              }
            />
          </>
        )}
        {activeTab === "stockcount" && <StockCountScreen />}
      </SafeAreaView>

      {activeTab === "inventory" && (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: colors.accent }]}
          onPress={openSheet}
          accessibilityRole="button"
          accessibilityLabel="Add item"
        >
          <Ionicons name="add" size={18} color="#fff" />
          <Text style={styles.fabLabel}>Add Item</Text>
        </TouchableOpacity>
      )}

      {showAddSheet && (
        <>
          <TouchableWithoutFeedback onPress={closeSheet}>
            <Animated.View style={[styles.backdrop, { opacity: backdropAnim }]} />
          </TouchableWithoutFeedback>

          <Animated.View style={[styles.sheet, { backgroundColor: colors.card, transform: [{ translateY: slideAnim }] }]}>
            <View style={styles.dragHandleRow}>
              <View style={[styles.dragHandle, { backgroundColor: colors.border }]} />
            </View>
            <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
              <ScrollView
                contentContainerStyle={{ paddingBottom: 32 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <AddItemSheet onClose={closeSheet} />
              </ScrollView>
            </KeyboardAvoidingView>
          </Animated.View>
        </>
      )}

      <DeductStockModal
        visible={showDeduct}
        product={selectedProduct}
        onClose={() => { setShowDeduct(false); setSelectedProduct(null); }}
      />
      <PackagingSheet
        visible={showPackaging}
        product={selectedProduct}
        onClose={() => { setShowPackaging(false); setSelectedProduct(null); }}
      />
      <StockHistorySheet
        visible={showHistory}
        product={selectedProduct}
        onClose={() => { setShowHistory(false); setSelectedProduct(null); }}
      />
      <ProductCostSheet
        visible={showCost}
        product={selectedProduct}
        onClose={() => { setShowCost(false); setSelectedProduct(null); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root:              { flex: 1 },
  safeArea:          { flex: 1, paddingHorizontal: 16 },
  group:             { marginBottom: 16 },
  categoryLabel:     { fontSize: 11, fontWeight: "700", letterSpacing: 1, marginBottom: 8, marginTop: 4 },
  productCard:       { borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 8 },
  productName:       { fontSize: 15, fontWeight: "600", flex: 1 },
  stockBadge:        { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 12 },
  posBadge:          { paddingVertical: 2, paddingHorizontal: 6, borderRadius: 6 },
  rowBetween:        { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  actions:           { flexDirection: "row", gap: 8, marginTop: 10 },
  actionBtnPrimary:  { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 7, paddingHorizontal: 14, borderRadius: 8 },
  actionBtn:         { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1 },
  fab:               { position: "absolute", bottom: 24, right: 16, height: 48, borderRadius: 24, flexDirection: "row", gap: 6, paddingHorizontal: 18, justifyContent: "center", alignItems: "center", elevation: 5, zIndex: 5 },
  fabLabel:          { color: "#fff", fontWeight: "700", fontSize: 14 },
  backdrop:          { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.45)", zIndex: 10 },
  sheet:             { position: "absolute", bottom: 0, left: 0, right: 0, height: SHEET_HEIGHT, borderTopLeftRadius: 20, borderTopRightRadius: 20, zIndex: 11, elevation: 16, paddingHorizontal: 16, paddingBottom: 16 },
  dragHandleRow:     { alignItems: "center", paddingVertical: 10 },
  dragHandle:        { width: 40, height: 4, borderRadius: 2 },
});
