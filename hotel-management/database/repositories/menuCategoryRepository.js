// database/repositories/menuCategoryRepository.js
import { database } from '../index';

const normalize = (mc) => ({
  id: mc.id,
  key: mc.key || '',
  label: mc.label || '',
  created_at: mc.createdAt ? new Date(mc.createdAt).toISOString() : null,
  updated_at: mc.updatedAt ? new Date(mc.updatedAt).toISOString() : null,
  synced: Boolean(mc.synced),
});

export const MenuCategoryRepository = {
  async findAll() {
    const rows = await database.get('menu_categories').query().fetch();
    return rows.map(normalize);
  },

  async create(data) {
    const id = String(data.id);
    return await database.write(async () => {
      const record = await database.get('menu_categories').create((r) => {
        r._raw.id = id;
        r.key = data.key ?? '';
        r.label = data.label ?? '';
        r.createdAt = data.created_at ? new Date(data.created_at).getTime() : Date.now();
        r.updatedAt = data.updated_at ? new Date(data.updated_at).getTime() : Date.now();
        r.synced = Boolean(data.synced ?? false);
      });
      return normalize(record);
    });
  },

  async delete(id) {
    await database.write(async () => {
      const record = await database.get('menu_categories').find(String(id)).catch(() => null);
      if (record) await record.markAsDeleted();
    });
  },
};
