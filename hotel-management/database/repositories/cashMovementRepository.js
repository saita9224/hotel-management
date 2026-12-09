// database/repositories/cashMovementRepository.js
import { Q } from '@nozbe/watermelondb';
import { database } from '../index';

const normalize = (m) => ({
  id: m.id,
  pos_session_id: m.posSessionId || null,
  recorded_by_id: m.recordedById || null,
  direction: m.direction,
  category: m.category,
  amount: Number(m.amount ?? 0),
  method: m.method || null,
  reference: m.reference || null,
  notes: m.notes || null,
  receipt_id: m.receiptId || null,
  expense_payment_id: m.expensePaymentId || null,
  salary_payment_id: m.salaryPaymentId || null,
  occurred_at: m.occurredAt ? new Date(m.occurredAt).toISOString() : null,
  is_backdated: Boolean(m.isBackdated),
  created_at: m.createdAt ? new Date(m.createdAt).toISOString() : null,
  synced: Boolean(m.synced),
});

export const CashMovementRepository = {
  async findAll() {
    const rows = await database.get('cash_movements').query().fetch();
    return rows.map(normalize);
  },

  async findBySession(sessionId) {
    const rows = await database.get('cash_movements')
      .query(Q.where('pos_session_id', String(sessionId)))
      .fetch();
    return rows.map(normalize);
  },

  async create(data) {
    const id = String(data.id);
    return await database.write(async () => {
      const record = await database.get('cash_movements').create((r) => {
        r._raw.id = id;
        r.posSessionId = data.pos_session_id ? String(data.pos_session_id) : null;
        r.recordedById = data.recorded_by_id ? String(data.recorded_by_id) : null;
        r.direction = data.direction;
        r.category = data.category;
        r.amount = Number(data.amount ?? 0);
        r.method = data.method ?? null;
        r.reference = data.reference ?? null;
        r.notes = data.notes ?? null;
        r.receiptId = data.receipt_id ? String(data.receipt_id) : null;
        r.expensePaymentId = data.expense_payment_id ? String(data.expense_payment_id) : null;
        r.salaryPaymentId = data.salary_payment_id ? String(data.salary_payment_id) : null;
        r.occurredAt = data.occurred_at ? new Date(data.occurred_at).getTime() : Date.now();
        r.isBackdated = Boolean(data.is_backdated ?? data.isBackdated ?? false);
        r.createdAt = Date.now();
        r.synced = Boolean(data.synced ?? false);
      });
      return normalize(record);
    });
  },

  async delete(id) {
    await database.write(async () => {
      const record = await database.get('cash_movements').find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
