// database/repositories/stockMovementRepository.js
import { database } from '../index';

const normalize = (m) => ({
  id: m.id,
  product_id: m.productId || null,
  quantity: Number(m.quantity ?? 0),
  movement_type: m.movementType || null,
  reason: m.reason || null,
  notes: m.notes || null,
  occurred_at: m.occurredAt ? new Date(m.occurredAt).toISOString() : null,
  is_backdated: Boolean(m.isBackdated),
  created_at: m.createdAt ? new Date(m.createdAt).toISOString() : null,
  synced: Boolean(m.synced),
});

export const StockMovementRepository = {
  async findAll() {
    const rows = await database.get('stock_movements').query().fetch();
    return rows.map(normalize);
  },

  async create(data) {
    const id = String(data.id);
    return await database.write(async () => {
      const record = await database.get('stock_movements').create((r) => {
        r._raw.id = id;
        r.productId = data.product_id ? String(data.product_id) : null;
        r.quantity = Number(data.quantity ?? 0);
        r.movementType = data.movement_type ?? null;
        r.reason = data.reason ?? null;
        r.notes = data.notes ?? null;
        r.occurredAt = data.occurred_at ? new Date(data.occurred_at).getTime() : null;
        r.isBackdated = Boolean(data.is_backdated ?? data.isBackdated ?? false);
        r.createdAt = data.created_at ? new Date(data.created_at).getTime() : Date.now();
        r.synced = Boolean(data.synced ?? false);
      });
      return normalize(record);
    });
  },

  async delete(id) {
    await database.write(async () => {
      const record = await database.get('stock_movements').find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
