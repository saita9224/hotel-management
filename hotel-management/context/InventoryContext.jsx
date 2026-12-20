// context/InventoryContext.jsx

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
} from "react";

import { useAuth } from "./AuthContext";
import { useMenu } from "./MenuContext";
import { useOffline } from "./OfflineContext";
import { enqueueMutation } from "../database/syncQueue";
import { ProductRepository } from "../database/repositories/productRepository";
import { CategoryRepository } from "../database/repositories/categoryRepository";
import { StockMovementReasonRepository } from "../database/repositories/stockMovementReasonRepository";
import { StockReconciliationRepository } from "../database/repositories/stockReconciliationRepository";
import * as Crypto from "expo-crypto";
import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  fetchProducts,
  fetchCategories,
  fetchStockMovements,
  fetchPendingReconciliations,
  createProductService,
  createCategoryService,
  addStockService,
  removeStockService,
  addStockFromExpenseService,
  createProductWithStockService,
  submitReconciliationService,
  approveReconciliationService,
  rejectReconciliationService,
  createProductPackagingService,
  deleteProductPackagingService,
  fetchStockMovementReasons,
  createStockMovementReasonService,
  updateStockMovementReasonService,
  deleteStockMovementReasonService,
  updateProductReorderLevelService,
  updateProductCostService,
} from "../services/inventoryService";

const InventoryContext = createContext();

export const useInventory = () => useContext(InventoryContext);

const isNetworkError = (error) =>
  /network|failed to fetch|timed?\s*out|unreachable/i.test(String(error?.message || ""));

// Resolve a packaging label to its base-unit factor using the
// product's cached packagings. Returns 1 when no packaging.
const packagingFactor = (product, packagingLabel) => {
  if (!packagingLabel) return 1;
  const pk = (product?.packagings || []).find(
    (p) => String(p.label).toLowerCase() === String(packagingLabel).toLowerCase()
  );
  return pk ? Number(pk.quantity_in_base) || 1 : 1;
};

export const InventoryProvider = ({ children }) => {
  const [products,               setProducts]               = useState([]);
  const [serverCategories,       setServerCategories]       = useState([]);
  const [pendingReconciliations, setPendingReconciliations] = useState([]);
  const [stockReasons,           setStockReasons]           = useState([]);
  const [reasonsLoading,         setReasonsLoading]         = useState(false);
  const [loading,                setLoading]                = useState(false);

  const { isAuthenticated } = useAuth();
  const { refreshMenu }     = useMenu();
  const { isOnline, isSyncing, refreshQueueCount } = useOffline();

  // =====================================================
  // LOAD PRODUCTS
  // =====================================================

  const loadProducts = async () => {
    try {
      setLoading(true);
      // Try to load from server first if online
      if (isOnline) {
        try {
          const data = await fetchProducts();
          const localProducts = await ProductRepository.findAll();
          for (const product of data) {
            const normName = String(product.name || "").trim().toLowerCase();
            const prodIdStr = String(product.id);

            const matches = localProducts.filter(
              (p) =>
                String(p.id) === prodIdStr ||
                (p.name && p.name.trim().toLowerCase() === normName)
            );

            // Server is source of truth EXCEPT for records with pending
            // local changes (offline stock moves / creations) — never
            // clobber or purge those during a pull.
            const syncedMatches = matches.filter((p) => p.synced !== false);

            if (syncedMatches.length > 0) {
              const primary =
                syncedMatches.find((p) => String(p.id) === prodIdStr) || syncedMatches[0];
              await ProductRepository.update(primary.id, {
                ...product,
                synced: true,
              });

              // Purge extra duplicate local records from WatermelonDB SQLite
              for (const extra of syncedMatches) {
                if (extra.id !== primary.id) {
                  await ProductRepository.delete(extra.id);
                }
              }
            } else {
              await ProductRepository.create({ ...product, synced: true });
            }
          }
        } catch (serverError) {
          console.warn("Failed to fetch products from server:", serverError);
        }
      }

      // Load from local database and deduplicate
      const localData = await ProductRepository.findAll();
      const seenNames = new Map();
      const seenIds = new Set();
      const uniqueProductsList = [];
      const duplicatesToDelete = [];

      for (const p of localData) {
        const normName = String(p.name || "").trim().toLowerCase();
        const pIdStr = String(p.id).toLowerCase();

        const duplicateByName = normName ? seenNames.get(normName) : null;
        const duplicateById = seenIds.has(pIdStr);

        if (!duplicateByName && !duplicateById) {
          if (normName) seenNames.set(normName, p);
          seenIds.add(pIdStr);
          uniqueProductsList.push(p);
        } else {
          const existing = duplicateByName;
          if (existing) {
            if (p.synced && !existing.synced) {
              duplicatesToDelete.push(existing.id);
              const idx = uniqueProductsList.indexOf(existing);
              if (idx !== -1) uniqueProductsList[idx] = p;
              if (normName) seenNames.set(normName, p);
              seenIds.add(pIdStr);
            } else {
              duplicatesToDelete.push(p.id);
            }
          } else {
            duplicatesToDelete.push(p.id);
          }
        }
      }

      for (const dupId of duplicatesToDelete) {
        try {
          await ProductRepository.delete(dupId);
        } catch (e) {
          console.warn("Error purging duplicate product record:", dupId, e);
        }
      }

      setProducts(uniqueProductsList);
    } catch (error) {
      console.error("Failed to load products:", error);
    } finally {
      setLoading(false);
    }
  };

  // =====================================================
  // LOAD CATEGORIES FROM BACKEND
  // =====================================================

  const loadCategories = async () => {
    try {
      let serverData = [];
      if (isOnline) {
        try {
          serverData = await fetchCategories();
          // Persist server categories locally so they survive offline
          for (const c of serverData) {
            const existing = await CategoryRepository.findById(c.id);
            if (existing) {
              await CategoryRepository.update(c.id, { name: c.name, synced: true });
            } else {
              await CategoryRepository.create({ id: c.id, name: c.name, synced: true });
            }
          }
        } catch (error) {
          console.warn("Failed to fetch categories from server:", error);
        }
      }
      // Merge with local rows — covers offline mode and categories
      // created offline that haven't synced yet (client_id rows).
      const localData = await CategoryRepository.findAll();
      const merged = new Map();
      for (const c of serverData) merged.set(String(c.id), c);
      for (const c of localData) {
        if (!merged.has(String(c.id))) {
          merged.set(String(c.id), { id: c.id, name: c.name });
        }
      }
      setServerCategories(
        [...merged.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))
      );
    } catch (error) {
      console.error("Failed to load categories:", error);
    }
  };

  // =====================================================
  // LOAD STOCK MOVEMENT REASONS (local-first)
  // =====================================================

  const PENDING_REASON_DELETES_KEY = "@pending_reason_deletes";

  const refreshReasonState = async () => {
    const rows = await StockMovementReasonRepository.findAll();
    setStockReasons(rows);
    return rows;
  };

  // Push locally-created/updated/deleted reasons to the server via direct
  // GraphQL mutations (pushSync has no reason mutation type). Called before
  // every online refresh so pending work drains as soon as we're back online.
  const flushPendingReasons = async () => {
    if (!isOnline) return;

    // Pending deletes (tombstones in AsyncStorage)
    try {
      const raw = await AsyncStorage.getItem(PENDING_REASON_DELETES_KEY);
      const ids = raw ? JSON.parse(raw) : [];
      if (ids.length) {
        const remaining = [];
        for (const id of ids) {
          try {
            await deleteStockMovementReasonService(id);
          } catch (e) {
            if (isNetworkError(e)) {
              remaining.push(...ids.slice(ids.indexOf(id)));
              break;
            }
            console.warn("Failed to sync reason delete:", id, e?.message);
          }
        }
        if (remaining.length) {
          await AsyncStorage.setItem(PENDING_REASON_DELETES_KEY, JSON.stringify(remaining));
        } else {
          await AsyncStorage.removeItem(PENDING_REASON_DELETES_KEY);
        }
      }
    } catch (e) {
      console.warn("Failed to process pending reason deletes:", e);
    }

    // Pending creates (client_id set) and updates (synced=false, server id)
    const local = await StockMovementReasonRepository.findAll();
    for (const r of local.filter((x) => x.synced === false)) {
      try {
        const input = reasonToServiceInput(r);
        if (r.client_id) {
          const created = await createStockMovementReasonService(input);
          await StockMovementReasonRepository.remove(r.id);
          await StockMovementReasonRepository.upsert(created);
        } else {
          const updated = await updateStockMovementReasonService(r.id, input);
          await StockMovementReasonRepository.upsert(updated);
        }
      } catch (e) {
        console.warn("Pending reason sync failed:", r.code, e?.message);
      }
    }
  };

  const reasonToServiceInput = (r) => ({
    code:                  r.code,
    name:                  r.name,
    appliesToIn:           r.appliesToIn,
    appliesToOut:          r.appliesToOut,
    requiresExpense:       r.requiresExpense,
    isSaleRelated:         r.isSaleRelated,
    requiresVerification:  r.requiresVerification,
    verificationPermission: r.verificationPermission,
    category:              r.category,
    consumptionType:       r.consumptionType,
    reasonProducts:        (r.reason_products || []).map((p) => ({
      productId: p.product_id ?? p.productId,
      quantity:  Number(p.quantity),
    })),
    sortOrder:             r.sortOrder,
    isActive:              r.isActive,
  });

  const loadStockReasons = async () => {
    try {
      setReasonsLoading(true);
      // Local-first: render cached reasons instantly (works fully offline)
      await refreshReasonState();
      if (!isOnline) return;

      // Drain pending offline writes, then refresh from server
      await flushPendingReasons();
      const data = await fetchStockMovementReasons();
      for (const r of data) {
        await StockMovementReasonRepository.upsert(r);
      }
      // Drop stale local copies: synced rows missing from the server response,
      // and pending local creates whose code now exists on the server
      // (e.g. created on another device or already flushed).
      const serverIds = new Set(data.map((r) => String(r.id)));
      const serverCodes = new Set(data.map((r) => String(r.code || "").toUpperCase()));
      const allLocal = await StockMovementReasonRepository.findAll();
      for (const r of allLocal) {
        if (r.synced && !serverIds.has(String(r.id))) {
          await StockMovementReasonRepository.remove(r.id);
        } else if (r.client_id && serverCodes.has(String(r.code || "").toUpperCase())) {
          await StockMovementReasonRepository.remove(r.id);
        }
      }
      await refreshReasonState();
    } catch (error) {
      console.error("Failed to load stock movement reasons:", error);
    } finally {
      setReasonsLoading(false);
    }
  };

  // Get reasons filtered by direction (IN or OUT)
  const getReasonsForDirection = (direction) => {
    if (!stockReasons.length) return [];
    return stockReasons
      .filter((r) => r.isActive)
      .filter((r) => {
        if (direction === "IN") return r.appliesToIn;
        if (direction === "OUT") return r.appliesToOut;
        return true;
      })
      .sort((a, b) => a.sortOrder - b.sortOrder);
  };

  const createReasonLocally = async (input) => {
    const clientId = Crypto.randomUUID();
    const now = new Date().toISOString();
    const local = {
      id:                    clientId,
      client_id:             clientId,
      code:                  input.code,
      name:                  input.name,
      appliesToIn:           Boolean(input.appliesToIn),
      appliesToOut:          Boolean(input.appliesToOut),
      requiresExpense:       Boolean(input.requiresExpense),
      isSaleRelated:         Boolean(input.isSaleRelated),
      requiresVerification:  Boolean(input.requiresVerification),
      verificationPermission: input.verificationPermission || null,
      category:              input.category || null,
      consumptionType:       input.consumptionType || null,
      reason_products:       input.reason_products ?? input.reasonProducts ?? [],
      sortOrder:             input.sortOrder ?? 0,
      isSystem:              false,
      isActive:              input.isActive !== undefined ? Boolean(input.isActive) : true,
      synced:                false,
      createdAt:             now,
      updatedAt:             now,
    };
    await StockMovementReasonRepository.create(local);
    await refreshReasonState();
    return local;
  };

  // Create a new stock movement reason
  const createReason = async (input) => {
    if (!isOnline) return createReasonLocally(input);
    try {
      const result = await createStockMovementReasonService(input);
      await StockMovementReasonRepository.upsert(result);
      await refreshReasonState();
      return result;
    } catch (error) {
      if (isNetworkError(error)) return createReasonLocally(input);
      throw error;
    }
  };

  const updateReasonLocally = async (id, input) => {
    const existing = await StockMovementReasonRepository.findById(id);
    if (!existing) throw new Error("Reason not found");
    const merged = {
      ...existing,
      code:                  input.code ?? existing.code,
      name:                  input.name ?? existing.name,
      appliesToIn:           input.appliesToIn ?? existing.appliesToIn,
      appliesToOut:          input.appliesToOut ?? existing.appliesToOut,
      requiresExpense:       input.requiresExpense ?? existing.requiresExpense,
      isSaleRelated:         input.isSaleRelated ?? existing.isSaleRelated,
      requiresVerification:  input.requiresVerification ?? existing.requiresVerification,
      verificationPermission: input.verificationPermission ?? existing.verificationPermission,
      category:              input.category ?? existing.category,
      consumptionType:       input.consumptionType ?? existing.consumptionType,
      reason_products:       input.reason_products ?? input.reasonProducts ?? existing.reason_products,
      sortOrder:             input.sortOrder ?? existing.sortOrder,
      isActive:              input.isActive ?? existing.isActive,
      // Pending creates keep their client_id; synced rows become pending updates
      client_id:             existing.client_id,
      synced:                false,
      updatedAt:             new Date().toISOString(),
    };
    await StockMovementReasonRepository.update(id, merged);
    await refreshReasonState();
    return merged;
  };

  // Update an existing stock movement reason
  const updateReason = async (id, input) => {
    const existing = await StockMovementReasonRepository.findById(id);
    // Pending creates are local-only until flushed — never hit the server with a local id
    if (existing?.client_id || !isOnline) {
      return updateReasonLocally(id, input);
    }
    try {
      const result = await updateStockMovementReasonService(id, input);
      await StockMovementReasonRepository.upsert(result);
      await refreshReasonState();
      return result;
    } catch (error) {
      if (isNetworkError(error)) return updateReasonLocally(id, input);
      throw error;
    }
  };

  const addPendingReasonDelete = async (id) => {
    const raw = await AsyncStorage.getItem(PENDING_REASON_DELETES_KEY);
    const ids = raw ? JSON.parse(raw) : [];
    if (!ids.includes(String(id))) {
      ids.push(String(id));
      await AsyncStorage.setItem(PENDING_REASON_DELETES_KEY, JSON.stringify(ids));
    }
  };

  // Delete a stock movement reason
  const deleteReason = async (id) => {
    const existing = await StockMovementReasonRepository.findById(id);
    if (!existing) return;
    // Pending creates never reached the server — just remove locally
    if (existing.client_id) {
      await StockMovementReasonRepository.remove(id);
      await refreshReasonState();
      return;
    }
    // Everything else exists on the server (including pending updates) —
    // remove locally and tombstone so the delete flushes on reconnect
    await StockMovementReasonRepository.remove(id);
    if (!isOnline) {
      await addPendingReasonDelete(id);
      await refreshReasonState();
      return;
    }
    try {
      await deleteStockMovementReasonService(id);
      await refreshReasonState();
    } catch (error) {
      if (isNetworkError(error)) {
        await addPendingReasonDelete(id);
        await refreshReasonState();
        return;
      }
      throw error;
    }
  };

  // =====================================================
  // CREATE CATEGORY
  // =====================================================

  const createCategory = async (name) => {
    const enqueueOffline = async () => {
      const item = await enqueueMutation("CREATE_CATEGORY", { name });
      await refreshQueueCount();
      const mockCategory = { id: item.clientId, name: name.trim() };
      await CategoryRepository.create({
        id: item.clientId,
        name: name.trim(),
        synced: false,
      }).catch((e) => console.warn("Failed to persist offline category:", e));
      setServerCategories((prev) => [...prev, mockCategory].sort((a, b) => a.name.localeCompare(b.name)));
      return mockCategory;
    };

    if (!isOnline) {
      return enqueueOffline();
    }
    try {
      const cat = await createCategoryService(name);
      setServerCategories((prev) => [...prev, cat].sort((a, b) => a.name.localeCompare(b.name)));
      return cat;
    } catch (error) {
      const msg = String(error?.message || "");
      const isNetworkError =
        !isOnline ||
        /network|failed to fetch|timed?\s*out|unreachable/i.test(msg);
      if (isNetworkError) {
        return enqueueOffline();
      }
      throw error;
    }
  };

  // =====================================================
  // LOAD PENDING RECONCILIATIONS
  // =====================================================

  const loadPendingReconciliations = async () => {
    try {
      // Load from server if online
      let serverData = [];
      if (isOnline) {
        try {
          serverData = await fetchPendingReconciliations();
        } catch (e) {
          console.warn("Failed to fetch pending reconciliations from server:", e);
        }
      }

      // Load from local DB for offline support
      const localData = await StockReconciliationRepository.findAll();
      
      // Merge: server data takes precedence, but keep local pending items
      const merged = [...serverData];
      const serverIds = new Set(serverData.map((r) => String(r.id)));
      const serverClientIds = new Set(serverData.map((r) => String(r.client_id)).filter(Boolean));

      for (const local of localData) {
        // Skip if already in server data by id or client_id
        if (serverIds.has(String(local.id)) || (local.client_id && serverClientIds.has(String(local.client_id)))) {
          continue;
        }
        // Only include local items that are pending or not synced
        if (local.status === "PENDING" || !local.synced) {
          merged.push({
            id: local.id,
            product: products.find((p) => String(p.id) === String(local.product_id)),
            system_quantity: local.system_quantity,
            counted_quantity: local.counted_quantity,
            difference: local.difference,
            status: local.status,
            counted_at: local.counted_at,
            counted_by: local.counted_by_id || "You",
            notes: local.notes,
            client_id: local.client_id,
            occurred_at: local.occurred_at,
            is_backdated: local.is_backdated,
          });
        }
      }

      setPendingReconciliations(merged);
    } catch (error) {
      console.warn("Failed to load pending reconciliations:", error);
    }
  };

  // =====================================================
  // CREATE PRODUCT + INITIAL STOCK
  // =====================================================

  const createProduct = async (args, forceOffline = false) => {
    const {
      name,
      category_id,
      unit,
      quantity,
      reason,
      funded_by_business,
      notes,
      auto_deduct_on_sale,
      cost_per_unit,
      cost_packaging,
      packaging_def,   // { label, quantity_in_base, is_purchase_unit, is_sale_unit } | null
      stock_unit,       // packaging label the quantity is expressed in | null = base
    } = args;
    const pkgFactor = packaging_def && stock_unit === packaging_def.label
      ? Number(packaging_def.quantity_in_base) || 1
      : 1;
    const baseQty = Number(quantity || 0) * pkgFactor;
    const costPackagingLabel = cost_packaging || null;
    const costFactor = costPackagingLabel
      ? (packaging_def?.label && String(packaging_def.label).toLowerCase() === String(costPackagingLabel).toLowerCase()
          ? Number(packaging_def.quantity_in_base) || 1
          : null)
      : 1;
    const localCostPerUnit = cost_per_unit != null && cost_per_unit !== "" && costFactor
      ? Number(cost_per_unit) / costFactor
      : null;
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("CREATE_PRODUCT", {
        name,
        category_id,
        unit,
        quantity: baseQty, // base units — packaging defs aren't synced for new offline products
        reason,
        funded_by_business,
        notes,
        auto_deduct_on_sale,
        cost_per_unit: cost_per_unit ?? null,
        cost_packaging: costPackagingLabel,
      });
      await refreshQueueCount();
      
      const mockProduct = {
        id: clientId,
        name,
        category: serverCategories.find((c) => c.id === category_id) || null,
        unit,
        current_stock: baseQty,
        auto_deduct_on_sale: auto_deduct_on_sale ?? false,
        packagings: packaging_def
          ? [{
              id: `local-${Date.now()}`,
              label: packaging_def.label,
              quantity_in_base: Number(packaging_def.quantity_in_base) || 1,
              is_purchase_unit: Boolean(packaging_def.is_purchase_unit),
              is_sale_unit: Boolean(packaging_def.is_sale_unit),
            }]
          : [],
        created_at: new Date().toISOString(),
      };
      
      // Store in local database
      await ProductRepository.create({
        id: clientId,
        name,
        category_id,
        unit,
        current_stock: baseQty,
        auto_deduct_on_sale: auto_deduct_on_sale ?? false,
        cost_per_unit: localCostPerUnit,
        packagings: mockProduct.packagings,
        synced: false,
      });
      
      setProducts((prev) => [mockProduct, ...prev]);
      return clientId;
    }
    try {
      const result = await createProductService({
        name,
        category_id,
        unit,
        auto_deduct_on_sale: auto_deduct_on_sale ?? false,
        cost_per_unit: cost_per_unit ?? null,
        cost_packaging: costPackagingLabel,
      });

      const productId = result?.createProduct?.id;
      if (!productId) throw new Error("Product creation failed");

      // Define packaging BEFORE the stock add so the backend can
      // resolve the packaging label on addStock.
      if (packaging_def?.label) {
        try {
          await createProductPackagingService({
            product_id:        productId,
            label:             packaging_def.label,
            quantity_in_base:  packaging_def.quantity_in_base,
            is_purchase_unit:  packaging_def.is_purchase_unit,
            is_sale_unit:      packaging_def.is_sale_unit,
          });
        } catch (pkgErr) {
          console.warn("Packaging creation failed (stock will use base units):", pkgErr?.message);
        }
      }

      if (quantity && Number(quantity) > 0) {
        await addStockService({
          product_id:         productId,
          quantity:           Number(quantity),
          reason:             reason || "PURCHASE",
          funded_by_business: funded_by_business ?? true,
          notes:              notes || null,
          packaging:          stock_unit || null,
        });
      }

      await loadProducts();

      if (auto_deduct_on_sale) {
        await refreshMenu();
      }

      return productId;
    } catch (error) {
      if (isNetworkError(error)) return createProduct(args, true);
      throw error;
    }
  };

  // =====================================================
  // ADD STOCK
  // =====================================================

  const addStock = async (productId, quantity, reason, funded_by_business, notes, packaging = null, occurredAt = null, forceOffline = false, balanceReturnForReasonId = null) => {
    const product = products.find((p) => String(p.id) === String(productId));
    const factor = packagingFactor(product, packaging);
    const baseQty = Number(quantity) * factor;
    if (forceOffline || !isOnline) {
      await enqueueMutation("ADD_STOCK", {
        product_id: productId,
        quantity: Number(quantity),
        reason,
        funded_by_business,
        notes,
        packaging: packaging || null,
        occurred_at: occurredAt || null,
        balance_return_for_reason_id: balanceReturnForReasonId || null,
      });
      await refreshQueueCount();
      
      // Update local database (stock is stored in base units)
      await ProductRepository.updateStock(productId, baseQty);
      
      setProducts((prev) =>
        prev.map((p) =>
          p.id === productId
            ? { ...p, current_stock: p.current_stock + baseQty }
            : p
        )
      );
      return;
    }
    try {
      await addStockService({
        product_id:         productId,
        quantity,
        reason,
        funded_by_business: funded_by_business ?? true,
        notes,
        packaging:          packaging || null,
        occurred_at:        occurredAt || null,
        balance_return_for_reason_id: balanceReturnForReasonId || null,
      });
      await loadProducts();
    } catch (error) {
      if (isNetworkError(error)) return addStock(productId, quantity, reason, funded_by_business, notes, packaging, occurredAt, true, balanceReturnForReasonId);
      throw error;
    }
  };

  // =====================================================
  // KITCHEN BALANCE RETURN
  // Records unused issued stock back as IN, linked to the
  // consumption reason via balanceReturnForReasonId so
  // non-POS inference and the variance report net correctly.
  // Supports offline mode via ADD_STOCK sync mutations.
  // =====================================================

  const recordKitchenReturns = async ({
    consumption_reason_id,
    items,               // [{ product_id, quantity }]
    notes = null,
    occurred_at = null,
  }) => {
    if (!items?.length) {
      throw new Error("No return quantities entered.");
    }

    // Resolve the KITCHEN_RETURN IN reason code from cached reasons;
    // fall back to the literal code the backend expects.
    const inReasons = getReasonsForDirection("IN");
    const returnReason =
      inReasons.find((r) => String(r.code).toUpperCase() === "KITCHEN_RETURN") || null;

    const results = [];
    for (const item of items) {
      const qty = Number(item.quantity);
      if (!qty || qty <= 0) continue;
      // Use addStock which now supports offline mode with balance_return_for_reason_id
      await addStock(
        item.product_id,
        qty,
        returnReason?.code || "KITCHEN_RETURN",
        false, // funded_by_business
        notes || "Balance return",
        null, // packaging
        occurred_at,
        false, // forceOffline
        consumption_reason_id // balanceReturnForReasonId
      );
      results.push({ product_id: item.product_id, quantity: qty });
    }

    await loadProducts();
    return results;
  };

  const recordKitchenReturn = async ({
    product_id,
    quantity,
    consumption_reason_id,
    notes = null,
    occurred_at = null,
  }) => {
    return recordKitchenReturns({
      consumption_reason_id,
      items: [{ product_id, quantity }],
      notes,
      occurred_at,
    });
  };

  // =====================================================
  // DEDUCT STOCK
  // =====================================================

  const deductStock = async (productId, quantity, reason, notes, packaging = null, occurredAt = null, forceOffline = false) => {
    const product = products.find((p) => String(p.id) === String(productId));
    const factor = packagingFactor(product, packaging);
    const baseQty = Number(quantity) * factor;
    if (forceOffline || !isOnline) {
      await enqueueMutation("REMOVE_STOCK", {
        product_id: productId,
        quantity: Number(quantity),
        reason,
        notes,
        packaging: packaging || null,
        occurred_at: occurredAt || null,
      });
      await refreshQueueCount();
      
      // Update local database (stock is stored in base units)
      await ProductRepository.updateStock(productId, -baseQty);
      
      setProducts((prev) =>
        prev.map((p) =>
          p.id === productId
            ? { ...p, current_stock: Math.max(0, p.current_stock - baseQty) }
            : p
        )
      );
      return;
    }
    try {
      await removeStockService({ product_id: productId, quantity, reason, notes, packaging: packaging || null, occurred_at: occurredAt || null });
      await loadProducts();
    } catch (error) {
      if (isNetworkError(error)) return deductStock(productId, quantity, reason, notes, packaging, occurredAt, true);
      throw error;
    }
  };

  // =====================================================
  // SEARCH PRODUCTS (for recipe ingredient picker)
  // =====================================================

  const searchProducts = async (search, { autoDeductOnly = false } = {}) => {
    try {
      // Use cached products state which includes both server and local DB products.
      // This ensures offline-created products are searchable before they sync.
      let filtered = products ?? [];

      // Client-side search filter
      if (search && search.trim()) {
        const query = search.trim().toLowerCase();
        filtered = filtered.filter((p) =>
          p.name?.toLowerCase().includes(query) ||
          p.category?.name?.toLowerCase().includes(query)
        );
      }

      // Filter by auto_deduct_on_sale if requested
      if (autoDeductOnly) {
        filtered = filtered.filter((p) => p.auto_deduct_on_sale);
      }

      return filtered.slice(0, 50); // Limit results
    } catch (error) {
      console.error("Failed to search products:", error);
      return [];
    }
  };

  // =====================================================
  // GET MOVEMENTS FOR A PRODUCT
  // =====================================================

  const getProductMovements = async (productId) => {
    return await fetchStockMovements(productId);
  };

  // =====================================================
  // SUBMIT RECONCILIATION
  // =====================================================

  const submitReconciliation = async (counts, occurredAt = null) => {
    // Generate client_id for each count line for idempotency
    const countsWithClientId = counts.map((c) => ({
      ...c,
      client_id: c.client_id || Crypto.randomUUID(),
    }));

    if (!isOnline) {
      // Offline: enqueue SUBMIT_STOCK_COUNT mutation
      const batchClientId = Crypto.randomUUID();
      await enqueueMutation("SUBMIT_STOCK_COUNT", {
        occurred_at: occurredAt || null,
        counts: countsWithClientId.map((c) => ({
          product_id: c.product_id,
          counted_quantity: c.counted_quantity,
          client_id: c.client_id,
        })),
      }, { clientId: batchClientId });
      await refreshQueueCount();
      // Return mock results for UI
      return countsWithClientId.map((c) => ({
        id: c.client_id,
        product: products.find((p) => String(p.id) === String(c.product_id)),
        system_quantity: products.find((p) => String(p.id) === String(c.product_id))?.current_stock || 0,
        counted_quantity: c.counted_quantity,
        difference: c.counted_quantity - (products.find((p) => String(p.id) === String(c.product_id))?.current_stock || 0),
        status: "PENDING",
        counted_at: new Date().toISOString(),
        counted_by: "You",
        notes: null,
        client_id: c.client_id,
        occurred_at: occurredAt,
        is_backdated: occurredAt ? new Date(occurredAt) < new Date() : false,
      }));
    }

    try {
      const results = await submitReconciliationService(countsWithClientId, occurredAt);
      await loadPendingReconciliations();
      return results;
    } catch (error) {
      if (isNetworkError(error)) {
        // Fallback to offline on network error
        return submitReconciliation(counts, occurredAt);
      }
      throw error;
    }
  };

  // =====================================================
  // APPROVE RECONCILIATION
  // =====================================================

  const approveReconciliation = async (reconciliationId) => {
    try {
      const result = await approveReconciliationService(reconciliationId);
      await Promise.all([loadProducts(), loadPendingReconciliations()]);
      return result;
    } catch (error) {
      throw error;
    }
  };

  // =====================================================
  // REJECT RECONCILIATION
  // =====================================================

  const rejectReconciliation = async (reconciliationId, notes) => {
    try {
      const result = await rejectReconciliationService(reconciliationId, notes);
      await loadPendingReconciliations();
      return result;
    } catch (error) {
      throw error;
    }
  };

  // =====================================================
  // ENRICH PRODUCTS — WatermelonDB only stores
  // category_id, so resolve the display name from
  // serverCategories here.
  // =====================================================

  const enrichedProducts = useMemo(() => {
    return products.map((p) => {
      if (!p.category?.id || p.category.name) return p;
      const match = serverCategories.find(
        (c) => String(c.id) === String(p.category.id)
      );
      return match
        ? { ...p, category: { ...p.category, name: match.name } }
        : p;
    });
  }, [products, serverCategories]);

  // =====================================================
  // FILTER CATEGORIES — derived from products for the
  // inventory list pill filter ("All", "Beverages", ...)
  // Separate from serverCategories which is used in forms.
  // =====================================================

  const categories = useMemo(() => {
    const unique = new Set(
      enrichedProducts
        .map((p) => p.category?.name)
        .filter(Boolean)
    );
    return ["All", ...Array.from(unique).sort()];
  }, [enrichedProducts]);

  // =====================================================
  // INIT
  // =====================================================

  useEffect(() => {
    if (isAuthenticated) {
      loadProducts();
      loadCategories();
      loadPendingReconciliations();
      loadStockReasons();
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated && isOnline && !isSyncing) {
      loadProducts();
      loadCategories();
      loadStockReasons();
    }
  }, [isAuthenticated, isOnline, isSyncing]);

  // =====================================================
  // ADD STOCK FROM EXPENSE
  // =====================================================

  const addStockFromExpense = async ({ product_id, quantity, expense_item_id, packaging = null }, forceOffline = false) => {
    const product = products.find((p) => String(p.id) === String(product_id));
    const factor = packagingFactor(product, packaging);
    const baseQty = Number(quantity) * factor;
    if (forceOffline || !isOnline) {
      await enqueueMutation("ADD_STOCK_FROM_EXPENSE", {
        product_id,
        quantity: Number(quantity),
        expense_item_id,
        packaging: packaging || null,
      });
      await refreshQueueCount();

      await ProductRepository.updateStock(product_id, baseQty);

      setProducts((prev) =>
        prev.map((p) =>
          p.id === product_id
            ? { ...p, current_stock: p.current_stock + baseQty }
            : p
        )
      );
      return;
    }
    try {
      await addStockFromExpenseService({
        product_id,
        quantity,
        expense_item_id,
        packaging: packaging || null,
      });
      await loadProducts();
    } catch (error) {
      if (isNetworkError(error)) return addStockFromExpense({ product_id, quantity, expense_item_id, packaging }, true);
      throw error;
    }
  };

  // =====================================================
  // CREATE PRODUCT WITH STOCK
  // =====================================================

  const createProductWithStock = async (args, forceOffline = false) => {
    const {
      name,
      unit,
      category_id,
      quantity,
      expense_item_id,
      auto_deduct_on_sale,
      packaging,
    } = args;
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("CREATE_PRODUCT_WITH_STOCK", {
        name,
        unit,
        category_id,
        quantity: Number(quantity),
        expense_item_id,
        auto_deduct_on_sale: auto_deduct_on_sale ?? false,
        packaging: packaging || null,
      });
      await refreshQueueCount();

      const mockProduct = {
        id: clientId,
        name,
        category: serverCategories.find((c) => c.id === category_id) || null,
        unit,
        current_stock: Number(quantity || 0),
        auto_deduct_on_sale: auto_deduct_on_sale ?? false,
        created_at: new Date().toISOString(),
      };

      await ProductRepository.create({
        id: clientId,
        name,
        category_id,
        unit,
        current_stock: Number(quantity || 0),
        auto_deduct_on_sale: auto_deduct_on_sale ?? false,
        synced: false,
      });

      setProducts((prev) => [mockProduct, ...prev]);
      return clientId;
    }
    try {
      const result = await createProductWithStockService({
        name,
        unit,
        category_id,
        quantity,
        expense_item_id,
        auto_deduct_on_sale,
        packaging: packaging || null,
      });
      await loadProducts();
      return result;
    } catch (error) {
      if (isNetworkError(error)) return createProductWithStock(args, true);
      throw error;
    }
  };

  // =====================================================
  // UPDATE REORDER LEVEL (par level)
  // Online-only — not part of the offline sync registry.
  // =====================================================

  const updateReorderLevel = async (productId, reorderLevel) => {
    const result = await updateProductReorderLevelService(productId, reorderLevel);
    const value = result?.reorder_level !== undefined
      ? result.reorder_level
      : (reorderLevel != null ? Number(reorderLevel) : null);
    await ProductRepository.update(String(productId), { reorder_level: value });
    setProducts((prev) =>
      prev.map((p) =>
        String(p.id) === String(productId) ? { ...p, reorder_level: value } : p
      )
    );
    return value;
  };

  // =====================================================
  // UPDATE PRODUCT COST
  // =====================================================

  const updateProductCost = async (productId, costPerUnit, costPackaging = null, forceOffline = false) => {
    const product = products.find((p) => String(p.id) === String(productId));
    const factor = costPackaging ? packagingFactor(product, costPackaging) : 1;
    const baseCost = costPerUnit != null && costPerUnit !== ""
      ? Number(costPerUnit) / factor
      : null;

    if (forceOffline || !isOnline) {
      await enqueueMutation("UPDATE_PRODUCT_COST", {
        product_id: productId,
        cost_per_unit: costPerUnit ?? null,
        cost_packaging: costPackaging || null,
      });
      await refreshQueueCount();
      await ProductRepository.update(String(productId), { cost_per_unit: baseCost });
      setProducts((prev) =>
        prev.map((p) =>
          String(p.id) === String(productId) ? { ...p, cost_per_unit: baseCost } : p
        )
      );
      return baseCost;
    }

    try {
      const result = await updateProductCostService({
        product_id: productId,
        cost_per_unit: costPerUnit ?? null,
        cost_packaging: costPackaging || null,
      });
      const value = result?.cost_per_unit !== undefined ? result.cost_per_unit : baseCost;
      await ProductRepository.update(String(productId), { cost_per_unit: value });
      setProducts((prev) =>
        prev.map((p) =>
          String(p.id) === String(productId) ? { ...p, cost_per_unit: value } : p
        )
      );
      return value;
    } catch (error) {
      if (isNetworkError(error)) {
        return updateProductCost(productId, costPerUnit, costPackaging, true);
      }
      throw error;
    }
  };

  // =====================================================
  // PRODUCT PACKAGING (unit conversion)
  // =====================================================

  const createPackaging = async (productId, { label, quantity_in_base, is_purchase_unit, is_sale_unit }) => {
    const result = await createProductPackagingService({
      product_id:        productId,
      label,
      quantity_in_base,
      is_purchase_unit,
      is_sale_unit,
    });
    await loadProducts();
    return result;
  };

  const deletePackaging = async (packagingId) => {
    await deleteProductPackagingService(packagingId);
    await loadProducts();
  };

  const value = useMemo(
    () => ({
      products: enrichedProducts,
      categories,
      serverCategories,   // full { id, name } objects for forms
      stockReasons,
      reasonsLoading,
      loading,
      pendingReconciliations,
      loadProducts,
      loadCategories,
      loadStockReasons,
      getReasonsForDirection,
      createReason,
      updateReason,
      deleteReason,
      createCategory,
      loadPendingReconciliations,
      createProduct,
      createProductWithStock,
      addStock,
      addStockFromExpense,
      recordKitchenReturn,
      recordKitchenReturns,
      deductStock,
      searchProducts,
      getProductMovements,
      submitReconciliation,
      approveReconciliation,
      rejectReconciliation,
      createPackaging,
      deletePackaging,
      updateReorderLevel,
      updateProductCost,
    }),
    [enrichedProducts, categories, serverCategories, stockReasons, reasonsLoading, loading, pendingReconciliations]
  );

  return (
    <InventoryContext.Provider value={value}>
      {children}
    </InventoryContext.Provider>
  );
};
