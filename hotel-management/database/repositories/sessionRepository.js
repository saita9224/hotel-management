// database/repositories/sessionRepository.js
import { Q } from '@nozbe/watermelondb';
import { database } from '../index';

const normalizeSession = (s) => ({
  id:            s.id,
  employee_id:   s.employeeId || null,
  employee_name: s.employeeName || null,
  opened_at:     s.openedAt ? new Date(s.openedAt).toISOString() : null,
  closed_at:     s.closedAt ? new Date(s.closedAt).toISOString() : null,
  opening_cash:  Number(s.openingCash ?? 0),
  closing_cash:  s.closingCash != null ? Number(s.closingCash) : null,
  is_active:     Boolean(s.isActive),
  synced:        Boolean(s.synced),
});

export const SessionRepository = {
  async getActive() {
    const records = await database.get('pos_sessions')
      .query(Q.where('is_active', true))
      .fetch();
    const active = records.find((r) => !r.closedAt) || records[0];
    return active ? normalizeSession(active) : null;
  },

  async findById(id) {
    try {
      const record = await database.get('pos_sessions').find(id);
      return record ? normalizeSession(record) : null;
    } catch {
      return null;
    }
  },

  async upsert(sessionData) {
    const id = String(sessionData.id);
    const existing = await this.findById(id);
    if (existing) {
      return await this.update(id, sessionData);
    }
    return await database.write(async () => {
      const record = await database.get('pos_sessions').create((r) => {
        r._raw.id = id;
        r.employeeId = sessionData.employee_id ?? sessionData.employee?.id ?? null;
        r.employeeName = sessionData.employee_name ?? sessionData.employee?.name ?? null;
        r.openedAt = sessionData.opened_at ? new Date(sessionData.opened_at).getTime() : Date.now();
        r.closedAt = sessionData.closed_at ? new Date(sessionData.closed_at).getTime() : null;
        r.openingCash = Number(sessionData.opening_cash ?? sessionData.openingCash ?? 0);
        r.closingCash = sessionData.closing_cash != null || sessionData.closingCash != null
          ? Number(sessionData.closing_cash ?? sessionData.closingCash)
          : null;
        r.isActive = Boolean(sessionData.is_active ?? sessionData.isActive ?? true);
        r.synced = Boolean(sessionData.synced ?? true);
      });
      return normalizeSession(record);
    });
  },

  async update(id, updates) {
    return await database.write(async () => {
      const record = await database.get('pos_sessions').find(id);
      await record.update((r) => {
        if (updates.employee_id !== undefined || updates.employeeId !== undefined) {
          r.employeeId = updates.employee_id ?? updates.employeeId ?? null;
        }
        if (updates.employee_name !== undefined || updates.employeeName !== undefined) {
          r.employeeName = updates.employee_name ?? updates.employeeName ?? null;
        }
        if (updates.is_active !== undefined || updates.isActive !== undefined) {
          r.isActive = Boolean(updates.is_active ?? updates.isActive);
        }
        if (updates.closed_at !== undefined || updates.closedAt !== undefined) {
          const v = updates.closed_at ?? updates.closedAt;
          r.closedAt = v ? new Date(v).getTime() : null;
        }
        if (updates.closing_cash !== undefined || updates.closingCash !== undefined) {
          const v = updates.closing_cash ?? updates.closingCash;
          r.closingCash = v != null ? Number(v) : null;
        }
        if (updates.synced !== undefined) r.synced = Boolean(updates.synced);
      });
      return normalizeSession(record);
    });
  },

  async close(id, closingCash) {
    return await this.update(id, {
      is_active: false,
      closed_at: new Date().toISOString(),
      closing_cash: closingCash,
      synced: false,
    });
  },
};
