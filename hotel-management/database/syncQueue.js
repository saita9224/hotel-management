// database/syncQueue.js
import { Q } from '@nozbe/watermelondb';
import { database } from './index';
import * as Crypto from 'expo-crypto';

// Mutation types the backend SyncMutationTypeEnum accepts. Anything else
// enqueued locally would fail GraphQL enum validation for the WHOLE
// pushSync batch, so we never send these — they are parked as UNSUPPORTED.
// Exception: UPDATE_BUSINESS_LOGO is handled by a dedicated upload path in
// syncService.processOfflineQueue and is filtered out before pushSync, so
// it is safe to keep PENDING here.
export const SUPPORTED_MUTATIONS = new Set([
  "UPDATE_BUSINESS_LOGO",
  "CREATE_RECEIPT",
  "CREATE_ORDER",
  "ADD_ORDER_ITEM",
  "ADD_MENU_ORDER_ITEM",
  "SUBMIT_ORDER",
  "SUBMIT_POS_ORDER",
  "ACCEPT_PAYMENT",
  "CREATE_EXPENSE",
  "PAY_BALANCE",
  "ADD_STOCK",
  "REMOVE_STOCK",
  "CREATE_CATEGORY",
  "CREATE_PRODUCT",
  "CREATE_PRODUCT_WITH_STOCK",
  "UPDATE_PRODUCT_COST",
  "CREATE_MENU_ITEM",
  "UPDATE_MENU_ITEM",
  "DELETE_MENU_ITEM",
  "SET_MENU_ITEM_INGREDIENTS",
  "ADD_STOCK_FROM_EXPENSE",
  "REFUND_RECEIPT",
  "SELF_CHECK_IN",
  "SELF_CHECK_OUT",
  "REQUEST_LEAVE",
  "OPEN_POS_SESSION",
  "CLOSE_POS_SESSION",
  "CREATE_CREDIT",
  "SETTLE_CREDIT",
  "RECALL_ORDER",
  "RECORD_CASH_MOVEMENT",
  "RECORD_SALARY_PAYMENT",
  "SUBMIT_STOCK_COUNT",
]);

const MAX_ATTEMPTS = 8;

export const SyncQueue = {
  async enqueue(mutationType, payload, options = {}) {
    const clientId = options.clientId || Crypto.randomUUID();
    const queuedPayload = { ...payload };
    if (mutationType === "CREATE_EXPENSE" && queuedPayload.inventory_action === "CREATE_PRODUCT") {
      queuedPayload.product_client_id = clientId;
    }
    const status = SUPPORTED_MUTATIONS.has(mutationType) ? "PENDING" : "UNSUPPORTED";
    await database.write(async () => {
      await database.get('mutation_queue').create(record => {
        record.clientId = clientId;
        record.mutationType = mutationType;
        record.payload = JSON.stringify(queuedPayload);
        record.status = status;
        record.createdAt = Date.now();
        record.attempts = 0;
        record.error = status === "UNSUPPORTED"
          ? "Backend does not support this mutation type yet"
          : null;
      });
    });
    return { clientId };
  },

  async getPending() {
    const collection = database.get('mutation_queue');
    return await collection
      .query(Q.where('status', 'PENDING'))
      .fetch();
  },

  async getFailed() {
    const collection = database.get('mutation_queue');
    return await collection
      .query(Q.where('status', 'FAILED'))
      .fetch();
  },

  async getUnsupported() {
    const collection = database.get('mutation_queue');
    return await collection
      .query(Q.where('status', 'UNSUPPORTED'))
      .fetch();
  },

  async markSyncing(clientIds) {
    await database.write(async () => {
      const records = await database.get('mutation_queue')
        .query(Q.where('client_id', Q.oneOf(clientIds)))
        .fetch();

      for (const record of records) {
        await record.update(record => {
          record.status = 'SYNCING';
        });
      }
    });
  },

  async resetToPending(clientIds) {
    await database.write(async () => {
      const records = await database.get('mutation_queue')
        .query(Q.where('client_id', Q.oneOf(clientIds)))
        .fetch();

      for (const record of records) {
        await record.update(record => {
          record.status = 'PENDING';
        });
      }
    });
  },

  // Retryable failure: bump attempts, stay PENDING until MAX_ATTEMPTS,
  // then park as FAILED for user review.
  async markRetryable(clientId, error) {
    await database.write(async () => {
      const records = await database.get('mutation_queue')
        .query(Q.where('client_id', clientId))
        .fetch();

      if (records.length > 0) {
        const record = records[0];
        const attempts = (record.attempts ?? 0) + 1;
        await record.update(r => {
          r.attempts = attempts;
          r.error = String(error || 'Sync failed');
          r.status = attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING';
        });
      }
    });
  },

  async markFailed(clientId, error) {
    await database.write(async () => {
      const records = await database.get('mutation_queue')
        .query(Q.where('client_id', clientId))
        .fetch();

      if (records.length > 0) {
        await records[0].update(record => {
          record.status = 'FAILED';
          record.error = String(error || 'Sync failed');
        });
      }
    });
  },

  async retry(clientId) {
    await database.write(async () => {
      const records = await database.get('mutation_queue')
        .query(Q.where('client_id', clientId))
        .fetch();

      if (records.length > 0) {
        await records[0].update(record => {
          record.status = 'PENDING';
          record.attempts = 0;
          record.error = null;
        });
      }
    });
  },

  async retryAllFailed() {
    await database.write(async () => {
      const records = await database.get('mutation_queue')
        .query(Q.where('status', 'FAILED'))
        .fetch();

      for (const record of records) {
        await record.update(r => {
          r.status = 'PENDING';
          r.attempts = 0;
          r.error = null;
        });
      }
    });
  },

  async discard(clientId) {
    await database.write(async () => {
      const records = await database.get('mutation_queue')
        .query(Q.where('client_id', clientId))
        .fetch();

      for (const record of records) {
        await record.markAsDeleted();
      }
    });
  },

  async removeSucceeded(clientIds) {
    await database.write(async () => {
      const records = await database.get('mutation_queue')
        .query(Q.where('client_id', Q.oneOf(clientIds)))
        .fetch();

      for (const record of records) {
        await record.markAsDeleted(); // Soft delete
      }
    });
  },

  async getCount() {
    const { pending, failed } = await this.getStatusCounts();
    return pending + failed;
  },

  async getStatusCounts() {
    const collection = database.get('mutation_queue');
    const [pending, failed, unsupported] = await Promise.all([
      collection.query(Q.where('status', 'PENDING')).fetchCount(),
      collection.query(Q.where('status', 'FAILED')).fetchCount(),
      collection.query(Q.where('status', 'UNSUPPORTED')).fetchCount(),
    ]);
    return { pending, failed, unsupported };
  },

  async clearQueue() {
    await database.write(async () => {
      await database.get('mutation_queue')
        .query()
        .destroyAllPermanently();
    });
  },
};

// Context providers use this small helper; keep all offline writes on the
// WatermelonDB queue consumed by services/syncService.js.
export const enqueueMutation = (mutationType, payload, options = {}) =>
  SyncQueue.enqueue(mutationType, payload, options);
