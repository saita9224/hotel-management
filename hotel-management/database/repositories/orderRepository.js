// database/repositories/orderRepository.js
import { Q } from '@nozbe/watermelondb';
import { database } from '../index';

const normalizeOrder = (o) => ({
  id:          o.id,
  receipt_id:  o.receiptId,
  is_saved:    Boolean(o.isSaved),
  is_refunded: Boolean(o.isRefunded),
  created_at:  o.createdAt ? new Date(o.createdAt).toISOString() : null,
  synced:      o.synced == null ? true : Boolean(o.synced),
});

export const OrderRepository = {
  async findByReceipt(receiptId) {
    const records = await database.get('orders')
      .query(Q.where('receipt_id', String(receiptId)))
      .fetch();
    return records.map(normalizeOrder);
  },

  async findById(id) {
    try {
      const record = await database.get('orders').find(id);
      return record ? normalizeOrder(record) : null;
    } catch {
      return null;
    }
  },

  async create(orderData) {
    const record = await database.write(async () => {
      return await database.get('orders').create((r) => {
        if (orderData.id) r._raw.id = String(orderData.id);
        r.receiptId = String(orderData.receipt_id ?? orderData.receiptId);
        r.isSaved = Boolean(orderData.is_saved ?? orderData.isSaved ?? false);
        r.isRefunded = Boolean(orderData.is_refunded ?? orderData.isRefunded ?? false);
        r.createdAt = orderData.created_at
          ? new Date(orderData.created_at).getTime()
          : Date.now();
        r.updatedAt = Date.now();
        r.synced = Boolean(orderData.synced ?? false);
      });
    });
    return normalizeOrder(record);
  },

  async update(id, updates) {
    return await database.write(async () => {
      const record = await database.get('orders').find(id);
      await record.update((r) => {
        if (updates.is_saved !== undefined || updates.isSaved !== undefined) {
          r.isSaved = Boolean(updates.is_saved ?? updates.isSaved);
        }
        if (updates.is_refunded !== undefined || updates.isRefunded !== undefined) {
          r.isRefunded = Boolean(updates.is_refunded ?? updates.isRefunded);
        }
        r.updatedAt = Date.now();
        if (updates.synced !== undefined) r.synced = Boolean(updates.synced);
      });
      return normalizeOrder(record);
    });
  },

  async markSaved(id) {
    return await this.update(id, { is_saved: true, synced: false });
  },

  async markUnsaved(id) {
    return await this.update(id, { is_saved: false, synced: false });
  },

  async getUnsynced() {
    const records = await database.get('orders')
      .query(Q.where('synced', false))
      .fetch();
    return records.map(normalizeOrder);
  },

  async delete(id) {
    return await database.write(async () => {
      try {
        const record = await database.get('orders').find(id);
        await record.markAsDeleted();
      } catch {
        // already gone
      }
    });
  },
};
