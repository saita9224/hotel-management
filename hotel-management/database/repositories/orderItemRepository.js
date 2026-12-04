// database/repositories/orderItemRepository.js
import { Q } from '@nozbe/watermelondb';
import { database } from '../index';

const normalizeItem = (i) => ({
  id:                    i.id,
  order_id:              i.orderId,
  product_id:            i.productId || null,
  product_name:          i.productName || "",
  quantity:              Number(i.quantity ?? 0),
  listed_price:          Number(i.listedPrice ?? 0),
  final_price:           Number(i.finalPrice ?? 0),
  line_total:            Number(i.lineTotal ?? 0),
  price_overridden:      Boolean(i.priceOverridden),
  price_override_reason: i.priceOverrideReason || null,
  menu_item_id:          i.menuItemId || null,
  synced:                i.synced == null ? true : Boolean(i.synced),
});

export const OrderItemRepository = {
  async findByOrder(orderId) {
    const records = await database.get('order_items')
      .query(Q.where('order_id', String(orderId)))
      .fetch();
    return records.map(normalizeItem);
  },

  async findById(id) {
    try {
      const record = await database.get('order_items').find(id);
      return record ? normalizeItem(record) : null;
    } catch {
      return null;
    }
  },

  async create(itemData) {
    const record = await database.write(async () => {
      return await database.get('order_items').create((r) => {
        if (itemData.id) r._raw.id = String(itemData.id);
        r.orderId = String(itemData.order_id ?? itemData.orderId);
        r.productId = itemData.product_id ?? itemData.productId ?? null;
        r.productName = itemData.product_name ?? itemData.productName ?? "";
        r.quantity = Number(itemData.quantity ?? 0);
        r.listedPrice = Number(itemData.listed_price ?? itemData.listedPrice ?? 0);
        r.finalPrice = Number(itemData.final_price ?? itemData.finalPrice ?? 0);
        r.lineTotal = Number(itemData.line_total ?? itemData.lineTotal ?? 0);
        r.priceOverridden = Boolean(itemData.price_overridden ?? itemData.priceOverridden ?? false);
        r.priceOverrideReason = itemData.price_override_reason ?? itemData.priceOverrideReason ?? null;
        r.menuItemId = itemData.menu_item_id ?? itemData.menuItemId ?? null;
        r.synced = Boolean(itemData.synced ?? false);
      });
    });
    return normalizeItem(record);
  },

  async update(id, updates) {
    return await database.write(async () => {
      const record = await database.get('order_items').find(id);
      await record.update((r) => {
        if (updates.order_id !== undefined) r.orderId = String(updates.order_id);
        if (updates.product_id !== undefined) r.productId = updates.product_id ?? null;
        if (updates.product_name !== undefined) r.productName = updates.product_name;
        if (updates.quantity !== undefined) r.quantity = Number(updates.quantity);
        if (updates.listed_price !== undefined) r.listedPrice = Number(updates.listed_price);
        if (updates.final_price !== undefined) r.finalPrice = Number(updates.final_price);
        if (updates.line_total !== undefined) r.lineTotal = Number(updates.line_total);
        if (updates.price_overridden !== undefined) r.priceOverridden = Boolean(updates.price_overridden);
        if (updates.price_override_reason !== undefined) r.priceOverrideReason = updates.price_override_reason ?? null;
        if (updates.menu_item_id !== undefined) r.menuItemId = updates.menu_item_id ?? null;
        if (updates.synced !== undefined) r.synced = Boolean(updates.synced);
      });
      return normalizeItem(record);
    });
  },

  async getUnsynced() {
    const records = await database.get('order_items')
      .query(Q.where('synced', false))
      .fetch();
    return records.map(normalizeItem);
  },

  async delete(id) {
    return await database.write(async () => {
      try {
        const record = await database.get('order_items').find(id);
        await record.markAsDeleted();
      } catch {
        // already gone
      }
    });
  },
};
