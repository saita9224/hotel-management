// services/menuService.js

import { graphqlRequest } from "../lib/graphql";


// ── Normalizers ──────────────────────────────────────────

const normalizeMenuItemIngredient = (ing) => ({
  id:           ing.id,
  client_id:    ing.clientId ?? ing.client_id ?? null,
  product_id:   ing.productId ?? ing.product_id ?? null,
  product_client_id: ing.productClientId ?? ing.product_client_id ?? null,
  product_name: ing.productName ?? ing.product_name ?? "",
  unit:         ing.unit ?? "",
  quantity:     Number(ing.quantity ?? 0),
});

const normalizeStockReason = (r) => {
  if (!r) return null;
  return {
    id:              r.id,
    code:            r.code ?? null,
    name:            r.name ?? null,
    consumption_type: r.consumptionType ?? r.consumption_type ?? null,
    applies_to_out:  r.appliesToOut ?? r.applies_to_out ?? false,
    is_active:       r.isActive ?? r.is_active ?? true,
  };
};

const normalizeMenuItem = (m) => ({
  id:            m.id,
  client_id:     m.clientId ?? m.client_id ?? null,
  name:          m.name,
  emoji:         m.emoji,
  price:         Number(m.price ?? 0),
  is_available:  m.isAvailable,
  is_pinned:     m.isPinned,
  category:      m.category ?? "other",   // ← was missing; caused the crash
  has_inventory: m.hasInventory,
  product_id:    m.productId ?? null,
  stock_reason_id: m.stockReasonId ?? m.stock_reason_id ?? null,
  stock_reason:  normalizeStockReason(m.stockReason ?? m.stock_reason ?? null),
  order_count:   m.orderCount ?? 0,
  is_recipe:     m.isRecipe ?? false,
  recipe_cost:   m.recipeCost != null ? Number(m.recipeCost) : null,
  ingredients:   (m.ingredients ?? []).map(normalizeMenuItemIngredient),
});

const normalizeMenuCategory = (c) => ({
  key:        c.key,
  name:       c.label ?? c.name,
  item_count: Number(c.count ?? c.itemCount ?? c.item_count ?? 0),
});

const normalizeUnpricedProduct = (p) => ({
  product_id:   p.productId,
  product_name: p.productName,
  unit:         p.unit ?? "",
});

// category and orderCount added so the waiter POS and Menu Manager
// both have everything they need from a single fetch.
const MENU_ITEM_FIELDS = `
  id
  clientId
  name
  emoji
  price
  isAvailable
  isPinned
  category
  hasInventory
  productId
  stockReasonId
  stockReason {
    id
    code
    name
    consumptionType
    appliesToOut
    isActive
  }
  isRecipe
  recipeCost
  ingredients {
    id
    clientId
    productId
    productName
    unit
    quantity
  }
`;

const MENU_ITEM_INGREDIENT_FIELDS = `
  id
  clientId
  productId
  productName
  unit
  quantity
`;


// ── Queries ──────────────────────────────────────────────

export const fetchMenuItems = async () => {
  const data = await graphqlRequest(`
    query {
      menuItems {
        ${MENU_ITEM_FIELDS}
      }
    }
  `);
  return (data?.menuItems ?? []).map(normalizeMenuItem);
};

export const fetchAllMenuItems = async () => {
  const data = await graphqlRequest(`
    query {
      allMenuItems {
        ${MENU_ITEM_FIELDS}
      }
    }
  `);
  return (data?.allMenuItems ?? []).map(normalizeMenuItem);
};

export const fetchMenuItemRecipe = async (itemId) => {
  const data = await graphqlRequest(
    `query($itemId: ID!) {
      menuItemRecipe(itemId: $itemId) {
        ${MENU_ITEM_INGREDIENT_FIELDS}
      }
    }`,
    { itemId: String(itemId) }
  );
  return (data?.menuItemRecipe ?? []).map(normalizeMenuItemIngredient);
};

export const fetchUnpricedInventoryItems = async () => {
  const data = await graphqlRequest(`
    query {
      unpricedInventoryItems {
        productId
        productName
        unit
      }
    }
  `);
  return (data?.unpricedInventoryItems ?? []).map(normalizeUnpricedProduct);
};

export const fetchMenuCategories = async () => {
  const data = await graphqlRequest(`
    query {
      menuCategories {
        key
        label
        count
      }
    }
  `);
  return (data?.menuCategories ?? []).map(normalizeMenuCategory);
};


// ── Mutations ─────────────────────────────────────────────

export const createMenuItemService = async ({
  name,
  emoji,
  price,
  category   = "other",   // ← new
  is_pinned  = false,
  is_available = true,
  product_id = null,
  stock_reason_id = null,
  client_id = null,
}) => {
  const data = await graphqlRequest(
    `mutation($input: CreateMenuItemInput!) {
      createMenuItem(input: $input) {
        ${MENU_ITEM_FIELDS}
      }
    }`,
    {
      input: {
        name,
        emoji,
        price:       Number(price),
        category,                          // ← new
        isPinned:    is_pinned,
        isAvailable: is_available,
        productId:   product_id ? String(product_id) : null,
        ...(stock_reason_id != null ? { stockReasonId: String(stock_reason_id) } : {}),
        ...(client_id ? { clientId: String(client_id) } : {}),
      },
    }
  );
  return normalizeMenuItem(data.createMenuItem);
};

export const createMenuCategoryService = async (name) => {
  const data = await graphqlRequest(
    `mutation($input: CreateMenuCategoryInput!) {
      createMenuCategory(input: $input) {
        key
        label
        count
      }
    }`,
    { input: { name: name.trim() } }
  );
  return normalizeMenuCategory(data.createMenuCategory);
};

export const updateMenuItemService = async ({
  item_id,
  name         = null,
  emoji        = null,
  price        = null,
  category     = null,   // ← new
  is_pinned    = null,
  is_available = null,
  stock_reason_id = undefined,
  clear_stock_reason = false,
}) => {
  const input = {
    itemId:      String(item_id),
    name,
    emoji,
    price:       price !== null ? Number(price) : null,
    category,                          // ← new
    isPinned:    is_pinned,
    isAvailable: is_available,
  };

  if (clear_stock_reason === true) {
    input.clearStockReason = true;
    input.stockReasonId = null;
  } else if (stock_reason_id !== undefined) {
    input.stockReasonId = stock_reason_id === null ? null : String(stock_reason_id);
  }

  const data = await graphqlRequest(
    `mutation($input: UpdateMenuItemInput!) {
      updateMenuItem(input: $input) {
        ${MENU_ITEM_FIELDS}
      }
    }`,
    { input }
  );
  return normalizeMenuItem(data.updateMenuItem);
};

export const deleteMenuItemService = async (itemId) => {
  const data = await graphqlRequest(
    `mutation($itemId: ID!) {
      deleteMenuItem(itemId: $itemId)
    }`,
    { itemId: String(itemId) }
  );
  return data.deleteMenuItem;
};

export const setMenuItemIngredientsService = async ({ item_id, ingredients }) => {
  const data = await graphqlRequest(
    `mutation($input: SetMenuItemIngredientsInput!) {
      setMenuItemIngredients(input: $input) {
        ${MENU_ITEM_INGREDIENT_FIELDS}
      }
    }`,
    {
      input: {
        itemId: String(item_id),
        ingredients: (ingredients ?? []).map((ing) => {
          const productClientId = ing.product_client_id ?? ing.productClientId ?? null;
          const productId = ing.product_id ?? ing.productId ?? null;
          return {
            productId: productClientId ? null : (productId ? String(productId) : null),
            ...(productClientId ? { productClientId: String(productClientId) } : {}),
            quantity: Number(ing.quantity),
            ...(ing.client_id || ing.clientId
              ? { clientId: String(ing.client_id ?? ing.clientId) }
              : {}),
          };
        }),
      },
    }
  );
  return (data?.setMenuItemIngredients ?? []).map(normalizeMenuItemIngredient);
};
