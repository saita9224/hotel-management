// context/MenuContext.jsx

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
} from "react";
import * as Crypto from "expo-crypto";

import {
  fetchAllMenuItems,
  fetchMenuCategories,
  fetchMenuItemRecipe,
  fetchUnpricedInventoryItems,
  createMenuCategoryService,
  createMenuItemService,
  updateMenuItemService,
  deleteMenuItemService,
  setMenuItemIngredientsService,
} from "../services/menuService";
import { useOffline } from "./OfflineContext";
import { MenuRepository } from "../database/repositories/menuRepository";
import { ProductRepository } from "../database/repositories/productRepository";

const isNetworkError = (err) => {
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("network") || msg.includes("fetch") || msg.includes("timeout") || msg.includes("offline");
};

// Server product ids are not reliably distinguishable from client UUIDs by
// format, so use the local synced flag: unsynced local products must be sent
// as product_client_id, while synced/server products use product_id.
const resolveProductPayloadRef = async (productId) => {
  if (productId == null || productId === "") {
    return { product_id: null, product_client_id: null };
  }
  const pid = String(productId);
  try {
    const product = await ProductRepository.findById(pid);
    if (product && product.synced === false) {
      return { product_id: null, product_client_id: pid };
    }
  } catch {}
  return { product_id: pid, product_client_id: null };
};

// Menu items created offline live locally under their client UUID with
// synced=false. Once synced they get a server id and synced=true, so the
// server id must be sent as item_id even when it is UUID-shaped.
const resolveMenuItemPayloadRef = (itemId, existing) => {
  const idStr = String(itemId);
  if (existing?.synced === false) {
    return { item_id: null, item_client_id: existing.client_id || idStr };
  }
  return { item_id: idStr, item_client_id: null };
};

const MenuContext = createContext();
export const useMenu = () => useContext(MenuContext);

const DEFAULT_MENU_CATEGORIES = [
  { key: "food",   name: "Food",   item_count: 0 },
  { key: "drinks", name: "Drinks", item_count: 0 },
  { key: "snacks", name: "Snacks", item_count: 0 },
  { key: "other",  name: "Other",  item_count: 0 },
];

export const MenuProvider = ({ children }) => {
  const { isOnline, enqueueMutation, refreshQueueCount } = useOffline();
  const [menuItems, setMenuItems]         = useState([]);
  const [unpricedItems, setUnpricedItems] = useState([]);
  const [menuCategories, setMenuCategories] = useState(DEFAULT_MENU_CATEGORIES);
  const [loading, setLoading]             = useState(false);

  // frequentItems — available, price > 0, pinned first then by order_count.
  // Derives from menuItems so it's always in sync without a separate fetch.
  const frequentItems = useMemo(() => {
    return [...menuItems]
      .filter((m) => m.is_available && m.price > 0)
      .sort((a, b) => {
        if (b.is_pinned !== a.is_pinned) return b.is_pinned ? 1 : -1;
        return (b.order_count ?? 0) - (a.order_count ?? 0);
      })
      .slice(0, 12);
  }, [menuItems]);

  const loadLocalMenu = async () => {
    const local = await MenuRepository.getAll();
    return await Promise.all(
      local.map(async (m) => ({
        ...m,
        ingredients: await MenuRepository.getIngredients(m.id),
      }))
    );
  };

  const cacheMenuItems = async (items) => {
    for (const item of items || []) {
      try {
        await MenuRepository.upsert({ ...item, synced: true });
        if (Array.isArray(item.ingredients)) {
          await MenuRepository.replaceIngredients(item.id, item.ingredients);
        }
      } catch (e) {
        console.warn("Failed to cache menu item:", item?.id, e);
      }
    }
  };

  const refreshMenu = async () => {
    try {
      setLoading(true);
      if (!isOnline) {
        setMenuItems(await loadLocalMenu());
        return;
      }
      const [items, unpriced, categories] = await Promise.all([
        fetchAllMenuItems(),
        fetchUnpricedInventoryItems(),
        fetchMenuCategories(),
      ]);
      const safeItems = Array.isArray(items) ? items : [];
      await cacheMenuItems(safeItems);
      // Defensive: guarantee arrays even if the service returns null/undefined
      setMenuItems(safeItems);
      setUnpricedItems(Array.isArray(unpriced) ? unpriced : []);
      setMenuCategories(Array.isArray(categories) && categories.length ? categories : DEFAULT_MENU_CATEGORIES);
    } catch (_err) {
      // Network failure — fall back to the local WatermelonDB cache
      try {
        setMenuItems(await loadLocalMenu());
      } catch (_e) {
        // Keep existing state on error rather than blowing up the UI
      }
    } finally {
      setLoading(false);
    }
  };

  const createMenuItem = async (input, forceOffline = false) => {
    const clientId = input.client_id || Crypto.randomUUID();
    const isAvailable = input.is_available ?? true;
    const productId = input.product_id ? String(input.product_id) : null;
    const productRef = await resolveProductPayloadRef(productId);

    if (forceOffline || !isOnline || productRef.product_client_id) {
      await enqueueMutation(
        "CREATE_MENU_ITEM",
        {
          client_id: clientId,
          name: input.name,
          emoji: input.emoji ?? null,
          price: Number(input.price ?? 0),
          category: input.category || "other",
          is_pinned: Boolean(input.is_pinned),
          is_available: Boolean(isAvailable),
          product_id: productRef.product_id,
          ...(productRef.product_client_id ? { product_client_id: productRef.product_client_id } : {}),
          ...(input.stock_reason_id != null ? { stock_reason_id: String(input.stock_reason_id) } : {}),
        },
        { clientId }
      );
      await refreshQueueCount?.();

      const localItem = await MenuRepository.upsert({
        id: clientId,
        client_id: clientId,
        name: input.name,
        emoji: input.emoji ?? null,
        price: Number(input.price ?? 0),
        category: input.category || "other",
        is_pinned: Boolean(input.is_pinned),
        is_available: Boolean(isAvailable),
        has_inventory: Boolean(productId),
        product_id: productId,
        stock_reason_id: input.stock_reason_id ?? null,
        is_recipe: false,
        recipe_cost: null,
        order_count: 0,
        synced: false,
      });
      const itemWithIngredients = { ...localItem, ingredients: [] };
      setMenuItems((prev) => [...prev, itemWithIngredients]);
      if (productId) {
        setUnpricedItems((prev) =>
          prev.filter((p) => String(p.product_id) !== productId)
        );
      }
      return itemWithIngredients;
    }

    try {
      const item = await createMenuItemService({
        ...input,
        client_id: clientId,
        is_available: isAvailable,
      });
      await MenuRepository.upsert({ ...item, synced: true }).catch(() => {});
      setMenuItems((prev) => [...prev, item]);
      await refreshMenu();
      if (input.product_id) {
        setUnpricedItems((prev) =>
          prev.filter((p) => String(p.product_id) !== String(input.product_id))
        );
      }
      return item;
    } catch (err) {
      if (isNetworkError(err)) {
        return createMenuItem({ ...input, client_id: clientId }, true);
      }
      throw err;
    }
  };

  const updateMenuItem = async (input, forceOffline = false) => {
    const itemId = String(input.item_id);
    const existing = menuItems.find((m) => String(m.id) === itemId) || (await MenuRepository.findById(itemId));

    if (forceOffline || !isOnline || existing?.synced === false) {
      const itemRef = resolveMenuItemPayloadRef(itemId, existing);
      const payload = {
        ...(itemRef.item_id ? { item_id: itemRef.item_id } : {}),
        ...(itemRef.item_client_id ? { item_client_id: itemRef.item_client_id } : {}),
        ...(input.name !== undefined && input.name !== null ? { name: input.name } : {}),
        ...(input.emoji !== undefined ? { emoji: input.emoji } : {}),
        ...(input.price !== undefined && input.price !== null ? { price: Number(input.price) } : {}),
        ...(input.category !== undefined && input.category !== null ? { category: input.category } : {}),
        ...(input.is_pinned !== undefined && input.is_pinned !== null ? { is_pinned: Boolean(input.is_pinned) } : {}),
        ...(input.is_available !== undefined && input.is_available !== null ? { is_available: Boolean(input.is_available) } : {}),
        ...(input.clear_stock_reason === true
          ? { clear_stock_reason: true, stock_reason_id: null }
          : input.stock_reason_id !== undefined
            ? { stock_reason_id: input.stock_reason_id === null ? null : String(input.stock_reason_id) }
            : {}),
      };

      await enqueueMutation("UPDATE_MENU_ITEM", payload);
      await refreshQueueCount?.();

      const localUpdates = {
        ...(input.name !== undefined && input.name !== null ? { name: input.name } : {}),
        ...(input.emoji !== undefined ? { emoji: input.emoji } : {}),
        ...(input.price !== undefined && input.price !== null ? { price: Number(input.price) } : {}),
        ...(input.category !== undefined && input.category !== null ? { category: input.category } : {}),
        ...(input.is_pinned !== undefined && input.is_pinned !== null ? { is_pinned: Boolean(input.is_pinned) } : {}),
        ...(input.is_available !== undefined && input.is_available !== null ? { is_available: Boolean(input.is_available) } : {}),
        ...(input.clear_stock_reason === true
          ? { stock_reason_id: null }
          : input.stock_reason_id !== undefined
            ? { stock_reason_id: input.stock_reason_id }
            : {}),
        synced: false,
      };
      const updated = await MenuRepository.update(itemId, localUpdates);
      const merged = { ...updated, ingredients: existing?.ingredients || [] };
      setMenuItems((prev) =>
        prev.map((m) => (String(m.id) === itemId ? merged : m))
      );
      if (merged.price > 0 && merged.product_id) {
        setUnpricedItems((prev) =>
          prev.filter((p) => String(p.product_id) !== String(merged.product_id))
        );
      }
      return merged;
    }

    try {
      const updated = await updateMenuItemService(input);
      await MenuRepository.upsert({ ...updated, synced: true }).catch(() => {});
      setMenuItems((prev) =>
        prev.map((m) => (m.id === updated.id ? updated : m))
      );
      await refreshMenu();
      if (updated.price > 0 && updated.product_id) {
        setUnpricedItems((prev) =>
          prev.filter((p) => String(p.product_id) !== String(updated.product_id))
        );
      }
      return updated;
    } catch (err) {
      if (isNetworkError(err)) {
        return updateMenuItem(input, true);
      }
      throw err;
    }
  };

  const deleteMenuItem = async (itemId, forceOffline = false) => {
    const idStr = String(itemId);
    const existing = menuItems.find((m) => String(m.id) === idStr) || (await MenuRepository.findById(idStr));

    if (forceOffline || !isOnline || existing?.synced === false) {
      const itemRef = resolveMenuItemPayloadRef(idStr, existing);
      await enqueueMutation("DELETE_MENU_ITEM", {
        ...(itemRef.item_id ? { item_id: itemRef.item_id } : {}),
        ...(itemRef.item_client_id ? { item_client_id: itemRef.item_client_id } : {}),
      });
      await refreshQueueCount?.();
      await MenuRepository.replaceIngredients(idStr, []).catch(() => {});
      await MenuRepository.delete(idStr).catch(() => {});
      setMenuItems((prev) => prev.filter((m) => String(m.id) !== idStr));
      return;
    }

    try {
      await deleteMenuItemService(itemId);
      await MenuRepository.delete(idStr).catch(() => {});
      setMenuItems((prev) => prev.filter((m) => String(m.id) !== idStr));
      await refreshMenu();
    } catch (err) {
      if (isNetworkError(err)) {
        return deleteMenuItem(itemId, true);
      }
      throw err;
    }
  };

  const getMenuItemRecipe = async (itemId) => {
    const idStr = String(itemId);
    const existing = menuItems.find((m) => String(m.id) === idStr) || (await MenuRepository.findById(idStr));
    if (!isOnline || existing?.synced === false) {
      const ings = await MenuRepository.getIngredients(idStr);
      return ings.map((i) => ({
        id: i.id,
        client_id: i.client_id || null,
        product_id: i.product_id,
        product_client_id: i.product_client_id || null,
        product_name: i.product_name,
        unit: i.unit,
        quantity: i.quantity,
      }));
    }
    const recipe = await fetchMenuItemRecipe(idStr);
    await MenuRepository.replaceIngredients(idStr, recipe).catch(() => {});
    return recipe;
  };

  const setMenuItemIngredients = async ({ item_id, ingredients }, forceOffline = false) => {
    const idStr = String(item_id);
    const enrichedIngredients = (ingredients ?? []).map((ing) => ({
      ...ing,
      client_id: ing.client_id || Crypto.randomUUID(),
    }));

    const existing = menuItems.find((m) => String(m.id) === idStr) || (await MenuRepository.findById(idStr));

    if (forceOffline || !isOnline || existing?.synced === false) {
      const itemRef = resolveMenuItemPayloadRef(idStr, existing);
      const payloadIngredients = await Promise.all(
        enrichedIngredients.map(async (ing) => {
          const productRef = await resolveProductPayloadRef(ing.product_id);
          return {
            client_id: ing.client_id,
            ...(productRef.product_id ? { product_id: productRef.product_id } : {}),
            ...(productRef.product_client_id ? { product_client_id: productRef.product_client_id } : {}),
            quantity: Number(ing.quantity),
          };
        })
      );
      await enqueueMutation("SET_MENU_ITEM_INGREDIENTS", {
        ...(itemRef.item_id ? { item_id: itemRef.item_id } : {}),
        ...(itemRef.item_client_id ? { item_client_id: itemRef.item_client_id } : {}),
        ingredients: payloadIngredients,
      });
      await refreshQueueCount?.();
      await MenuRepository.replaceIngredients(idStr, enrichedIngredients);
      await MenuRepository.update(idStr, {
        is_recipe: enrichedIngredients.length > 0,
        synced: false,
      }).catch(() => {});
      setMenuItems((prev) =>
        prev.map((m) =>
          String(m.id) === idStr
            ? { ...m, is_recipe: enrichedIngredients.length > 0, ingredients: enrichedIngredients }
            : m
        )
      );
      return enrichedIngredients;
    }

    try {
      const result = await setMenuItemIngredientsService({
        item_id,
        ingredients: enrichedIngredients,
      });
      await MenuRepository.replaceIngredients(item_id, result).catch(() => {});
      await refreshMenu();
      return result;
    } catch (err) {
      if (isNetworkError(err)) {
        return setMenuItemIngredients({ item_id, ingredients: enrichedIngredients }, true);
      }
      throw err;
    }
  };

  const createMenuCategory = async (name) => {
    const category = await createMenuCategoryService(name);
    await refreshMenu();
    return category;
  };

  useEffect(() => {
    refreshMenu();
  }, []);

  const value = useMemo(
    () => ({
      menuItems,
      frequentItems,
      unpricedItems,
      menuCategories,
      loading,
      refreshMenu,
      createMenuCategory,
      createMenuItem,
      updateMenuItem,
      deleteMenuItem,
      getMenuItemRecipe,
      setMenuItemIngredients,
    }),
    [menuItems, frequentItems, unpricedItems, menuCategories, loading]
  );

  return (
    <MenuContext.Provider value={value}>
      {children}
    </MenuContext.Provider>
  );
};
