// database/repositories/menuRepository.js
import { Q } from '@nozbe/watermelondb';
import { database } from '../index';

const normalizeMenuItem = (m) => ({
  id:            m.id,
  name:          m.name || "",
  emoji:         m.emoji || null,
  price:         Number(m.price ?? 0),
  is_available:  Boolean(m.isAvailable),
  is_pinned:     Boolean(m.isPinned),
  category:      m.category || "other",
  has_inventory: Boolean(m.hasInventory),
  product_id:    m.productId || null,
  client_id:     m.clientId || null,
  stock_reason_id: m.stockReasonId || null,
  is_recipe:     Boolean(m.isRecipe),
  recipe_cost:   m.recipeCost != null ? Number(m.recipeCost) : null,
  order_count:   Number(m.orderCount ?? 0),
  synced:        Boolean(m.synced),
});

const normalizeIngredient = (i) => ({
  id:           i.id,
  item_id:      i.itemId,
  product_id:   i.productId,
  client_id:    i.clientId || null,
  product_name: i.productName || "",
  unit:         i.unit || "",
  quantity:     Number(i.quantity ?? 0),
});

export const MenuRepository = {
  async getAll() {
    const records = await database.get('menu_items')
      .query()
      .fetch();
    return records.map(normalizeMenuItem);
  },

  async findById(id) {
    try {
      const record = await database.get('menu_items').find(id);
      return record ? normalizeMenuItem(record) : null;
    } catch {
      return null;
    }
  },

  async findByClientId(clientId) {
    if (!clientId) return null;
    const records = await database.get('menu_items')
      .query(Q.where('client_id', String(clientId)))
      .fetch();
    return records[0] ? normalizeMenuItem(records[0]) : null;
  },

  async getIngredients(itemId) {
    const records = await database.get('menu_item_ingredients')
      .query(Q.where('item_id', String(itemId)))
      .fetch();
    return records.map(normalizeIngredient);
  },

  async upsert(itemData) {
    const id = String(itemData.id);
    const existing = await this.findById(id);
    const payload = {
      name:          itemData.name,
      emoji:         itemData.emoji ?? null,
      price:         Number(itemData.price ?? 0),
      is_available:  itemData.is_available ?? itemData.isAvailable ?? true,
      is_pinned:     itemData.is_pinned ?? itemData.isPinned ?? false,
      category:      itemData.category || "other",
      has_inventory: itemData.has_inventory ?? itemData.hasInventory ?? false,
      product_id:    itemData.product_id ?? itemData.productId ?? null,
      client_id:     itemData.client_id ?? itemData.clientId ?? null,
      stock_reason_id: itemData.stock_reason_id ?? itemData.stockReasonId ?? itemData.stock_reason?.id ?? null,
      is_recipe:     itemData.is_recipe ?? itemData.isRecipe ?? false,
      recipe_cost:   itemData.recipe_cost ?? itemData.recipeCost ?? null,
      order_count:   Number(itemData.order_count ?? itemData.orderCount ?? 0),
      synced:        itemData.synced !== undefined ? Boolean(itemData.synced) : true,
    };

    if (existing) {
      return await database.write(async () => {
        const record = await database.get('menu_items').find(id);
        await record.update((r) => {
          r.name = payload.name;
          r.emoji = payload.emoji;
          r.price = payload.price;
          r.isAvailable = payload.is_available;
          r.isPinned = payload.is_pinned;
          r.category = payload.category;
          r.hasInventory = payload.has_inventory;
          r.productId = payload.product_id;
          r.clientId = payload.client_id;
          r.stockReasonId = payload.stock_reason_id;
          r.isRecipe = payload.is_recipe;
          r.recipeCost = payload.recipe_cost;
          r.orderCount = payload.order_count;
          r.updatedAt = Date.now();
          r.synced = payload.synced;
        });
        return normalizeMenuItem(record);
      });
    }

    return await database.write(async () => {
      const record = await database.get('menu_items').create((r) => {
        r._raw.id = id;
        r.name = payload.name;
        r.emoji = payload.emoji;
        r.price = payload.price;
        r.isAvailable = payload.is_available;
        r.isPinned = payload.is_pinned;
        r.category = payload.category;
        r.hasInventory = payload.has_inventory;
        r.productId = payload.product_id;
        r.clientId = payload.client_id;
        r.stockReasonId = payload.stock_reason_id;
        r.isRecipe = payload.is_recipe;
        r.recipeCost = payload.recipe_cost;
        r.orderCount = payload.order_count;
        r.createdAt = Date.now();
        r.updatedAt = Date.now();
        r.synced = payload.synced;
      });
      return normalizeMenuItem(record);
    });
  },

  async upsertMany(items) {
    for (const item of items || []) {
      try {
        await this.upsert({ ...item, synced: true });
      } catch (e) {
        console.warn("Failed to upsert menu item:", item?.id, e);
      }
    }
  },

  async replaceIngredients(itemId, ingredients = []) {
    await database.write(async () => {
      const existing = await database.get('menu_item_ingredients')
        .query(Q.where('item_id', String(itemId)))
        .fetch();
      for (const ing of existing) {
        await ing.markAsDeleted();
      }
      for (const ing of ingredients) {
        await database.get('menu_item_ingredients').create((r) => {
          r.itemId = String(itemId);
          r.productId = String(ing.product_id ?? ing.productId ?? "");
          r.clientId = ing.client_id ?? ing.clientId ?? null;
          r.productName = ing.product_name ?? ing.productName ?? "";
          r.unit = ing.unit || "";
          r.quantity = Number(ing.quantity ?? 0);
        });
      }
    });
  },

  async update(id, updates) {
    return await database.write(async () => {
      const record = await database.get('menu_items').find(id);
      await record.update((r) => {
        if (updates.name !== undefined) r.name = updates.name;
        if (updates.emoji !== undefined) r.emoji = updates.emoji;
        if (updates.price !== undefined) r.price = Number(updates.price);
        if (updates.is_available !== undefined || updates.isAvailable !== undefined) {
          r.isAvailable = Boolean(updates.is_available ?? updates.isAvailable);
        }
        if (updates.is_pinned !== undefined || updates.isPinned !== undefined) {
          r.isPinned = Boolean(updates.is_pinned ?? updates.isPinned);
        }
        if (updates.category !== undefined) r.category = updates.category;
        if (updates.has_inventory !== undefined || updates.hasInventory !== undefined) {
          r.hasInventory = Boolean(updates.has_inventory ?? updates.hasInventory);
        }
        if (updates.product_id !== undefined || updates.productId !== undefined) {
          r.productId = updates.product_id ?? updates.productId ?? null;
        }
        if (updates.client_id !== undefined || updates.clientId !== undefined) {
          r.clientId = updates.client_id ?? updates.clientId ?? null;
        }
        if (updates.stock_reason_id !== undefined || updates.stockReasonId !== undefined || updates.stock_reason !== undefined) {
          r.stockReasonId = updates.stock_reason_id ?? updates.stockReasonId ?? updates.stock_reason?.id ?? null;
        }
        if (updates.is_recipe !== undefined || updates.isRecipe !== undefined) {
          r.isRecipe = Boolean(updates.is_recipe ?? updates.isRecipe);
        }
        if (updates.recipe_cost !== undefined || updates.recipeCost !== undefined) {
          const v = updates.recipe_cost ?? updates.recipeCost;
          r.recipeCost = v != null ? Number(v) : null;
        }
        if (updates.order_count !== undefined || updates.orderCount !== undefined) {
          r.orderCount = Number(updates.order_count ?? updates.orderCount);
        }
        r.updatedAt = Date.now();
        if (updates.synced !== undefined) r.synced = Boolean(updates.synced);
      });
      return normalizeMenuItem(record);
    });
  },

  async getUnsynced() {
    const records = await database.get('menu_items')
      .query(Q.where('synced', false))
      .fetch();
    return records.map(normalizeMenuItem);
  },

  async markAsSynced(id) {
    return await database.write(async () => {
      const record = await database.get('menu_items').find(id);
      await record.update((r) => { r.synced = true; });
      return normalizeMenuItem(record);
    });
  },

  async delete(id) {
    return await database.write(async () => {
      try {
        const record = await database.get('menu_items').find(id);
        await record.markAsDeleted();
      } catch {
        // already gone
      }
    });
  },
};
