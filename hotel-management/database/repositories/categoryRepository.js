// database/repositories/categoryRepository.js
import { database } from '../index';

const normalize = (c) => ({
  id: c.id,
  name: c.name || '',
  updated_at: c.updatedAt ? new Date(c.updatedAt).toISOString() : null,
  synced: Boolean(c.synced),
});

export const CategoryRepository = {
  async findAll() {
    const rows = await database.get('categories').query().fetch();
    return rows.map(normalize);
  },

  async findById(id) {
    try {
      const record = await database.get('categories').find(String(id));
      return record ? normalize(record) : null;
    } catch {
      return null;
    }
  },

  async create(data) {
    const id = String(data.id);
    return await database.write(async () => {
      const record = await database.get('categories').create((r) => {
        r._raw.id = id;
        r.name = data.name ?? '';
        r.updatedAt = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
        r.synced = Boolean(data.synced ?? false);
      });
      return normalize(record);
    });
  },

  async update(id, updates) {
    return await database.write(async () => {
      const record = await database.get('categories').find(String(id));
      await record.update((r) => {
        if (updates.name !== undefined) r.name = updates.name;
        r.updatedAt = Date.now();
        if (updates.synced !== undefined) r.synced = Boolean(updates.synced);
      });
      return normalize(record);
    });
  },

  async delete(id) {
    await database.write(async () => {
      const record = await database.get('categories').find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
