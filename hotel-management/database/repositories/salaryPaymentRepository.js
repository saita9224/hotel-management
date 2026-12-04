// database/repositories/salaryPaymentRepository.js
import { database } from '../index';

const normalize = (p) => ({
  id: p.id,
  salary_record_id: p.salaryRecordId || null,
  amount: Number(p.amount ?? 0),
  payment_method: p.paymentMethod || null,
  reference: p.reference || null,
  notes: p.notes || null,
  paid_by_id: p.paidById || null,
  paid_at: p.paidAt ? new Date(p.paidAt).toISOString() : null,
  synced: Boolean(p.synced),
});

export const SalaryPaymentRepository = {
  async findAll() {
    const rows = await database.get('salary_payments').query().fetch();
    return rows.map(normalize);
  },

  async findByRecord(salaryRecordId) {
    const rows = await database.get('salary_payments').query().fetch();
    return rows.filter((r) => String(r.salaryRecordId) === String(salaryRecordId)).map(normalize);
  },

  async create(data) {
    const id = String(data.id);
    return await database.write(async () => {
      const record = await database.get('salary_payments').create((r) => {
        r._raw.id = id;
        r.salaryRecordId = data.salary_record_id ? String(data.salary_record_id) : null;
        r.amount = Number(data.amount ?? 0);
        r.paymentMethod = data.payment_method ?? data.paymentMethod ?? null;
        r.reference = data.reference ?? null;
        r.notes = data.notes ?? null;
        r.paidById = data.paid_by_id ? String(data.paid_by_id) : null;
        r.paidAt = data.paid_at ? new Date(data.paid_at).getTime() : Date.now();
        r.synced = Boolean(data.synced ?? false);
      });
      return normalize(record);
    });
  },

  async delete(id) {
    await database.write(async () => {
      const record = await database.get('salary_payments').find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
