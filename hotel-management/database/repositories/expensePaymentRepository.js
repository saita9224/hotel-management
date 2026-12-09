// database/repositories/expensePaymentRepository.js
import { database } from '../index';

const normalize = (p) => ({
  id: p.id,
  expense_id: p.expenseId || null,
  amount: Number(p.amount ?? 0),
  method: p.method || null,
  reference: p.reference || null,
  paid_by_id: p.paidById || null,
  pos_session_id: p.posSessionId || null,
  paid_at: p.paidAt ? new Date(p.paidAt).toISOString() : null,
  is_backdated: Boolean(p.isBackdated),
  synced: Boolean(p.synced),
});

export const ExpensePaymentRepository = {
  async findAll() {
    const rows = await database.get('expense_payments').query().fetch();
    return rows.map(normalize);
  },

  async findByExpense(expenseId) {
    const rows = await database.get('expense_payments').query().fetch();
    return rows.filter((r) => String(r.expenseId) === String(expenseId)).map(normalize);
  },

  async create(data) {
    const id = String(data.id);
    return await database.write(async () => {
      const record = await database.get('expense_payments').create((r) => {
        r._raw.id = id;
        r.expenseId = data.expense_id ? String(data.expense_id) : null;
        r.amount = Number(data.amount ?? 0);
        r.method = data.method ?? null;
        r.reference = data.reference ?? null;
        r.paidById = data.paid_by_id ? String(data.paid_by_id) : null;
        r.posSessionId = data.pos_session_id ? String(data.pos_session_id) : null;
        r.paidAt = data.paid_at ? new Date(data.paid_at).getTime() : Date.now();
        r.isBackdated = Boolean(data.is_backdated ?? data.isBackdated ?? false);
        r.synced = Boolean(data.synced ?? false);
      });
      return normalize(record);
    });
  },

  async delete(id) {
    await database.write(async () => {
      const record = await database.get('expense_payments').find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
