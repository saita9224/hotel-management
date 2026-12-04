// database/repositories/paymentRepository.js
import { Q } from '@nozbe/watermelondb';
import { database } from '../index';

const normalizePayment = (p) => ({
  id:          p.id,
  receipt_id:  p.receiptId,
  method:      p.method,
  amount:      Number(p.amount ?? 0),
  received_by: p.receivedBy || null,
  created_at:  p.createdAt ? new Date(p.createdAt).toISOString() : null,
  synced:      Boolean(p.synced),
});

export const PaymentRepository = {
  async findByReceipt(receiptId) {
    const records = await database.get('payments')
      .query(Q.where('receipt_id', String(receiptId)))
      .fetch();
    return records.map(normalizePayment);
  },

  async findById(id) {
    try {
      const record = await database.get('payments').find(id);
      return record ? normalizePayment(record) : null;
    } catch {
      return null;
    }
  },

  async create(paymentData) {
    const record = await database.write(async () => {
      return await database.get('payments').create((r) => {
        if (paymentData.id) r._raw.id = String(paymentData.id);
        r.receiptId = String(paymentData.receipt_id ?? paymentData.receiptId);
        r.method = paymentData.method;
        r.amount = Number(paymentData.amount ?? 0);
        r.receivedBy = paymentData.received_by ?? paymentData.receivedBy ?? null;
        r.createdAt = paymentData.created_at
          ? new Date(paymentData.created_at).getTime()
          : Date.now();
        r.synced = Boolean(paymentData.synced ?? false);
      });
    });
    return normalizePayment(record);
  },

  async update(id, updates) {
    return await database.write(async () => {
      const record = await database.get('payments').find(id);
      await record.update((r) => {
        if (updates.receipt_id !== undefined) r.receiptId = String(updates.receipt_id);
        if (updates.method !== undefined) r.method = updates.method;
        if (updates.amount !== undefined) r.amount = Number(updates.amount);
        if (updates.received_by !== undefined) r.receivedBy = updates.received_by ?? null;
        if (updates.created_at !== undefined) {
          r.createdAt = updates.created_at ? new Date(updates.created_at).getTime() : r.createdAt;
        }
        if (updates.synced !== undefined) r.synced = Boolean(updates.synced);
      });
      return normalizePayment(record);
    });
  },

  async getUnsynced() {
    const records = await database.get('payments')
      .query(Q.where('synced', false))
      .fetch();
    return records.map(normalizePayment);
  },

  async markAsSynced(id) {
    return await database.write(async () => {
      const record = await database.get('payments').find(id);
      await record.update((r) => { r.synced = true; });
      return normalizePayment(record);
    });
  },

  async delete(id) {
    return await database.write(async () => {
      try {
        const record = await database.get('payments').find(id);
        await record.markAsDeleted();
      } catch {
        // already gone
      }
    });
  },
};
