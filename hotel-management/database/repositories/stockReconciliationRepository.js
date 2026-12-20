// database/repositories/stockReconciliationRepository.js
import { database } from '../index';

const normalize = (r) => ({
  id: r.id,
  product_id: r.productId || null,
  system_quantity: Number(r.systemQuantity ?? 0),
  counted_quantity: Number(r.countedQuantity ?? 0),
  difference: Number(r.difference ?? 0),
  status: r.status || null,
  counted_at: r.countedAt ? new Date(r.countedAt).toISOString() : null,
  counted_by_id: r.countedById || null,
  approved_by_id: r.approvedById || null,
  approved_at: r.approvedAt ? new Date(r.approvedAt).toISOString() : null,
  notes: r.notes || null,
  client_id: r.clientId || null,
  occurred_at: r.occurredAt ? new Date(r.occurredAt).toISOString() : null,
  is_backdated: Boolean(r.isBackdated),
  created_at: r.createdAt ? new Date(r.createdAt).toISOString() : null,
  updated_at: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
  synced: Boolean(r.synced),
});

export const StockReconciliationRepository = {
  async findAll() {
    const rows = await database.get('stock_reconciliations').query().fetch();
    return rows.map(normalize);
  },

  async findById(id) {
    try {
      const record = await database.get('stock_reconciliations').find(String(id));
      return normalize(record);
    } catch {
      return null;
    }
  },

  async findByClientId(clientId) {
    const rows = await database.get('stock_reconciliations')
      .query()
      .fetch();
    return rows
      .filter((r) => r.clientId === String(clientId))
      .map(normalize);
  },

  async create(data) {
    const id = String(data.id || data.client_id || Date.now());
    return await database.write(async () => {
      const record = await database.get('stock_reconciliations').create((r) => {
        r._raw.id = id;
        r.productId = data.product_id ? String(data.product_id) : null;
        r.systemQuantity = Number(data.system_quantity ?? 0);
        r.countedQuantity = Number(data.counted_quantity ?? 0);
        r.difference = Number(data.difference ?? 0);
        r.status = data.status ?? 'PENDING';
        r.countedAt = data.counted_at ? new Date(data.counted_at).getTime() : Date.now();
        r.countedById = data.counted_by_id || null;
        r.approvedById = data.approved_by_id || null;
        r.approvedAt = data.approved_at ? new Date(data.approved_at).getTime() : null;
        r.notes = data.notes || null;
        r.clientId = data.client_id || null;
        r.occurredAt = data.occurred_at ? new Date(data.occurred_at).getTime() : null;
        r.isBackdated = Boolean(data.is_backdated ?? data.isBackdated ?? false);
        r.createdAt = data.created_at ? new Date(data.created_at).getTime() : Date.now();
        r.updatedAt = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
        r.synced = Boolean(data.synced ?? false);
      });
      return normalize(record);
    });
  },

  async update(id, data) {
    return await database.write(async () => {
      const record = await database.get('stock_reconciliations').find(String(id));
      await record.update((r) => {
        if (data.product_id !== undefined) r.productId = data.product_id ? String(data.product_id) : null;
        if (data.system_quantity !== undefined) r.systemQuantity = Number(data.system_quantity ?? 0);
        if (data.counted_quantity !== undefined) r.countedQuantity = Number(data.counted_quantity ?? 0);
        if (data.difference !== undefined) r.difference = Number(data.difference ?? 0);
        if (data.status !== undefined) r.status = data.status;
        if (data.counted_at !== undefined) r.countedAt = data.counted_at ? new Date(data.counted_at).getTime() : null;
        if (data.counted_by_id !== undefined) r.countedById = data.counted_by_id || null;
        if (data.approved_by_id !== undefined) r.approvedById = data.approved_by_id || null;
        if (data.approved_at !== undefined) r.approvedAt = data.approved_at ? new Date(data.approved_at).getTime() : null;
        if (data.notes !== undefined) r.notes = data.notes || null;
        if (data.client_id !== undefined) r.clientId = data.client_id || null;
        if (data.occurred_at !== undefined) r.occurredAt = data.occurred_at ? new Date(data.occurred_at).getTime() : null;
        if (data.is_backdated !== undefined) r.isBackdated = Boolean(data.is_backdated);
        if (data.created_at !== undefined) r.createdAt = data.created_at ? new Date(data.created_at).getTime() : null;
        if (data.updated_at !== undefined) r.updatedAt = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
        if (data.synced !== undefined) r.synced = Boolean(data.synced);
      });
      return normalize(record);
    });
  },

  async delete(id) {
    await database.write(async () => {
      const record = await database.get('stock_reconciliations').find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
