// context/MenuContext.jsx

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
} from "react";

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

const MenuContext = createContext();
export const useMenu = () => useContext(MenuContext);

const DEFAULT_MENU_CATEGORIES = [
  { key: "food",   name: "Food",   item_count: 0 },
  { key: "drinks", name: "Drinks", item_count: 0 },
  { key: "snacks", name: "Snacks", item_count: 0 },
  { key: "other",  name: "Other",  item_count: 0 },
];

export const MenuProvider = ({ children }) => {
  const { isOnline } = useOffline();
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
    } catch (err) {
      // Network failure — fall back to the local WatermelonDB cache
      try {
        setMenuItems(await loadLocalMenu());
      } catch (e) {
        // Keep existing state on error rather than blowing up the UI
      }
    } finally {
      setLoading(false);
    }
  };

  const createMenuItem = async (input) => {
    if (!isOnline) {
      throw new Error("Menu changes require an internet connection. Reconnect and try again.");
    }
    const item = await createMenuItemService(input);
    await MenuRepository.upsert({ ...item, synced: true }).catch(() => {});
    setMenuItems((prev) => [...prev, item]);
    await refreshMenu();
    if (input.product_id) {
      setUnpricedItems((prev) =>
        prev.filter((p) => String(p.product_id) !== String(input.product_id))
      );
    }
    return item;
  };

  const updateMenuItem = async (input) => {
    if (!isOnline) {
      throw new Error("Menu changes require an internet connection. Reconnect and try again.");
    }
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
  };

  const deleteMenuItem = async (itemId) => {
    if (!isOnline) {
      throw new Error("Menu changes require an internet connection. Reconnect and try again.");
    }
    await deleteMenuItemService(itemId);
    await MenuRepository.delete(String(itemId)).catch(() => {});
    setMenuItems((prev) => prev.filter((m) => m.id !== String(itemId)));
    await refreshMenu();
  };

  const getMenuItemRecipe = async (itemId) => {
    if (!isOnline) {
      const ings = await MenuRepository.getIngredients(itemId);
      return ings.map((i) => ({
        id: i.id,
        product_id: i.product_id,
        product_name: i.product_name,
        unit: i.unit,
        quantity: i.quantity,
      }));
    }
    const recipe = await fetchMenuItemRecipe(itemId);
    await MenuRepository.replaceIngredients(itemId, recipe).catch(() => {});
    return recipe;
  };

  const setMenuItemIngredients = async ({ item_id, ingredients }) => {
    if (!isOnline) {
      throw new Error("Recipe changes require an internet connection. Reconnect and try again.");
    }

    const result = await setMenuItemIngredientsService({ item_id, ingredients });
    await MenuRepository.replaceIngredients(item_id, result).catch(() => {});
    await refreshMenu();
    return result;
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
