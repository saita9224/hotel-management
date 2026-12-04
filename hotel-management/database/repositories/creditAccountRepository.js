// database/repositories/creditAccountRepository.js
import { Q } from '@nozbe/watermelondb';
import { database } from '../index';

const normalize = (c) => ({
  id: c.id,
  receipt_id: c.receiptId || null,
  customer_name: c.customerName || '',
  customer_phone: c.customerPhone || null,
  credit_amount: Number(c.creditAmount ?? 0),
  due_date: c.dueDate || null,
  is_settled: Boolean(c.isSettled),
  settled_at: c.settledAt ? new Date(c.settledAt).toISOString() : null,
  created_at: c.createdAt ? new Date(c.createdAt).toISOString() : null,
  updated_at: c.updatedAt ? new Date(c.updatedAt).toISOString() : null,
  synced: Boolean(c.synced),
});

export const CreditAccountRepository = {
  async findAll() {
    const rows = await database.get('credit_accounts').query().fetch();
    return rows.map(normalize);
  },

  async findById(id) {
    try {
      const record = await database.get('credit_accounts').find(String(id));
      return record ? normalize(record) : null;
    } catch {
      return null;
    }
  },

  async findUnsettled() {
    const rows = await database.get('credit_accounts')
      .query(Q.where('is_settled', false))
      .fetch();
    return rows.map(normalize);
  },

  async create(data) {
    const id = String(data.id);
    return await database.write(async () => {
      const record = await database.get('credit_accounts').create((r) => {
        r._raw.id = id;
        r.receiptId = data.receipt_id ? String(data.receipt_id) : null;
        r.customerName = data.customer_name ?? '';
        r.customerPhone = data.customer_phone ?? null;
        r.creditAmount = Number(data.credit_amount ?? 0);
        r.dueDate = data.due_date ?? null;
        r.isSettled = Boolean(data.is_settled ?? false);
        r.settledAt = data.settled_at ? new Date(data.settled_at).getTime() : null;
        r.createdAt = data.created_at ? new Date(data.created_at).getTime() : Date.now();
        r.updatedAt = Date.now();
        r.synced = Boolean(data.synced ?? false);
      });
      return normalize(record);
    });
  },

  async update(id, updates) {
    return await database.write(async () => {
      const record = await database.get('credit_accounts').find(String(id));
      await record.update((r) => {
        if (updates.is_settled !== undefined) r.isSettled = Boolean(updates.is_settled);
        if (updates.settled_at !== undefined || updates.settledAt !== undefined) {
          const v = updates.settled_at ?? updates.settledAt;
          r.settledAt = v ? new Date(v).getTime() : null;
        }
        if (updates.credit_amount !== undefined) r.creditAmount = Number(updates.credit_amount);
        r.updatedAt = Date.now();
        if (updates.synced !== undefined) r.synced = Boolean(updates.synced);
      });
      return normalize(record);
    });
  },

  async delete(id) {
    await database.write(async () => {
      const record = await database.get('credit_accounts').find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
