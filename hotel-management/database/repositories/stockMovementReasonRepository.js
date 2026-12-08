// database/repositories/stockMovementReasonRepository.js
import { Q } from "@nozbe/watermelondb";
import { database } from "../index";

const TABLE = "stock_movement_reasons";

const parseJson = (raw, fallback = []) => {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

// Normalizes a WatermelonDB record into the camelCase shape used by
// InventoryContext / inventoryService.normalizeReason.
const normalize = (r) => ({
  id:                    String(r.id),
  client_id:             r.clientId || null,
  code:                  r.code,
  name:                  r.name,
  appliesToIn:           Boolean(r.appliesToIn),
  appliesToOut:          Boolean(r.appliesToOut),
  requiresExpense:       Boolean(r.requiresExpense),
  isSaleRelated:         Boolean(r.isSaleRelated),
  requiresVerification:  Boolean(r.requiresVerification),
  verificationPermission: r.verificationPermission || null,
  category:              r.category || null,
  consumptionType:       r.consumptionType || null,
  reason_products:       parseJson(r.reasonProducts),
  sortOrder:             Number(r.sortOrder ?? 0),
  isSystem:              Boolean(r.isSystem),
  isActive:              Boolean(r.isActive),
  synced:                Boolean(r.synced),
  createdAt:             r.createdAt ? new Date(r.createdAt).toISOString() : null,
  updatedAt:             r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
});

const toRecord = (data) => ({
  code:                  data.code,
  name:                  data.name,
  appliesToIn:           Boolean(data.appliesToIn),
  appliesToOut:          Boolean(data.appliesToOut),
  requiresExpense:       Boolean(data.requiresExpense),
  isSaleRelated:         Boolean(data.isSaleRelated),
  requiresVerification:  Boolean(data.requiresVerification),
  verificationPermission: data.verificationPermission || null,
  category:              data.category || null,
  consumptionType:       data.consumptionType || null,
  reasonProducts:        JSON.stringify(data.reason_products ?? data.reasonProducts ?? []),
  sortOrder:             Number(data.sortOrder ?? 0),
  isSystem:              Boolean(data.isSystem),
  isActive:              data.isActive !== undefined ? Boolean(data.isActive) : true,
  clientId:              data.client_id ?? data.clientId ?? null,
  synced:                data.synced !== undefined ? Boolean(data.synced) : true,
  createdAt:             data.createdAt ? new Date(data.createdAt).getTime() : Date.now(),
  updatedAt:             data.updatedAt ? new Date(data.updatedAt).getTime() : Date.now(),
});

export const StockMovementReasonRepository = {
  async findAll() {
    const rows = await database
      .get(TABLE)
      .query(Q.sortBy("sort_order", Q.asc), Q.sortBy("name", Q.asc))
      .fetch();
    return rows.map(normalize);
  },

  async findById(id) {
    try {
      const record = await database.get(TABLE).find(String(id));
      return normalize(record);
    } catch {
      return null;
    }
  },

  async findByCode(code) {
    const rows = await database
      .get(TABLE)
      .query(Q.where("code", String(code || "").toUpperCase()))
      .fetch();
    return rows.length ? normalize(rows[0]) : null;
  },

  async create(data) {
    const id = String(data.id);
    return await database.write(async () => {
      const record = await database.get(TABLE).create((r) => {
        r._raw.id = id;
        Object.assign(r, toRecord(data));
      });
      return normalize(record);
    });
  },

  async update(id, data) {
    return await database.write(async () => {
      const record = await database.get(TABLE).find(String(id));
      await record.update((r) => {
        const full = { ...normalize(record), ...data };
        const patch = toRecord(full);
        patch.createdAt = record.createdAt instanceof Date
          ? record.createdAt.getTime()
          : record.createdAt;
        Object.assign(r, patch);
      });
      return normalize(record);
    });
  },

  // Insert or update by id — used for both local writes and server pulls.
  async upsert(data) {
    const existing = await this.findById(data.id);
    if (existing) {
      return await this.update(data.id, data);
    }
    return await this.create(data);
  },

  async remove(id) {
    await database.write(async () => {
      const record = await database.get(TABLE).find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
