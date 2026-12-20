// services/syncService.js

import { Q } from "@nozbe/watermelondb";
import { graphqlRequest } from "../lib/graphql";
import { SyncQueue } from "../database/syncQueue";
import { uploadBusinessLogo } from "./businessService";
import { saveBusinessInfo, getBusinessInfo } from "./businessInfoStore";
import { ProductRepository } from "../database/repositories/productRepository";
import { ExpenseRepository } from "../database/repositories/expenseRepository";
import { ReceiptRepository } from "../database/repositories/receiptRepository";
import { PaymentRepository } from "../database/repositories/paymentRepository";
import { OrderRepository } from "../database/repositories/orderRepository";
import { OrderItemRepository } from "../database/repositories/orderItemRepository";
import { MenuRepository } from "../database/repositories/menuRepository";
import { SessionRepository } from "../database/repositories/sessionRepository";
import { CreditAccountRepository } from "../database/repositories/creditAccountRepository";
import { EmployeeContractRepository } from "../database/repositories/employeeContractRepository";
import { database } from "../database";
import AsyncStorage from "@react-native-async-storage/async-storage";

const PUSH_SYNC_MUTATION = `
  mutation PushSync($mutations: [SyncMutationInput!]!) {
    pushSync(mutations: $mutations) {
      results {
        clientId
        mutationType
        status
        error
        payloadResponse
      }
    }
  }
`;

const PUSH_BATCH_SIZE = 50;

// Dependency generations. The backend runs each pushSync batch concurrently
// with no ordering guarantee, so a mutation that references a row created by
// another mutation MUST be sent in a later generation (a separate pushSync
// call whose results are awaited), not merely sorted earlier in the same
// batch. Within a generation there are no dependencies, so chunking by
// PUSH_BATCH_SIZE is safe.
const GENERATION_MAP = {
  OPEN_POS_SESSION: 0,
  CREATE_CATEGORY: 0,
  CREATE_EXPENSE: 0,
  CREATE_EMPLOYEE: 0,
  SELF_CHECK_IN: 0,
  SELF_CHECK_OUT: 0,
  REQUEST_LEAVE: 0,
  CHECK_IN_ATTENDANCE: 0,
  CREATE_RECEIPT: 1,
  CREATE_PRODUCT: 1,
  CREATE_MENU_ITEM: 1,
  PAY_BALANCE: 1,
  ADD_STOCK_FROM_EXPENSE: 1,
  RECORD_SALARY_PAYMENT: 1,
  CREATE_ORDER: 2,
  CREATE_PRODUCT_WITH_STOCK: 2,
  UPDATE_PRODUCT_COST: 2,
  ADD_STOCK: 2,
  REMOVE_STOCK: 2,
  SUBMIT_STOCK_COUNT: 2,
  UPDATE_MENU_ITEM: 2,
  DELETE_MENU_ITEM: 2,
  ADD_ORDER_ITEM: 3,
  ADD_MENU_ORDER_ITEM: 3,
  SET_MENU_ITEM_INGREDIENTS: 3,
  SUBMIT_ORDER: 4,
  SUBMIT_POS_ORDER: 4,
  RECALL_ORDER: 4,
  ACCEPT_PAYMENT: 5,
  CREATE_CREDIT: 5,
  REFUND_RECEIPT: 5,
  RECORD_CASH_MOVEMENT: 5,
  SETTLE_CREDIT: 6,
  CLOSE_POS_SESSION: 7,
};

function groupByGeneration(items) {
  const byGen = new Map();
  for (const item of items) {
    const gen = GENERATION_MAP[item.mutationType] ?? 99;
    if (!byGen.has(gen)) byGen.set(gen, []);
    byGen.get(gen).push(item);
  }
  return [...byGen.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, genItems]) =>
      genItems.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    );
}

// Backend "not found" validation errors usually mean a dependency mutation
// hasn't been pushed yet (or failed). Treat them as retryable so the item
// stays PENDING and self-heals on the next sync cycle instead of parking as
// FAILED for manual review.
const MISSING_DEPENDENCY_RE = /not found|does not exist|no active/i;

function isMissingDependencyError(status, error) {
  return status === "VALIDATION_ERROR" && MISSING_DEPENDENCY_RE.test(String(error || ""));
}

function chunk(array, size) {
  const out = [];
  for (let i = 0; i < array.length; i += size) out.push(array.slice(i, i + size));
  return out;
}

/**
 * Process all pending offline mutations in batches via pushSync.
 */
export async function processOfflineQueue() {
  const pendingItems = await SyncQueue.getPending();
  if (!pendingItems || pendingItems.length === 0) {
    return { syncedCount: 0, failedCount: 0 };
  }

  // Separate logo upload mutations from standard data pushSync mutations
  const logoItems = pendingItems.filter((item) => item.mutationType === "UPDATE_BUSINESS_LOGO");
  const standardItems = pendingItems.filter((item) => item.mutationType !== "UPDATE_BUSINESS_LOGO");

  let syncedCount = 0;
  let failedCount = 0;

  // Process offline logo uploads
  for (const item of logoItems) {
    try {
      await SyncQueue.markSyncing([item.clientId]);
      const payload = typeof item.payload === "string" ? JSON.parse(item.payload) : item.payload;
      const fileObj = {
        uri: payload.uri,
        name: payload.name || "logo.png",
        type: payload.type || "image/png",
      };

      const { logoUrl } = await uploadBusinessLogo(fileObj);
      if (logoUrl) {
        const schemaName = payload.schema_name || (await AsyncStorage.getItem("schemaName"));
        if (schemaName) {
          const stored = await getBusinessInfo(schemaName);
          await saveBusinessInfo(schemaName, {
            name: stored?.name || null,
            logo: logoUrl,
            logoLocalUri: null,
            logoPending: false,
          });
        }
      }
      await SyncQueue.removeSucceeded([item.clientId]);
      syncedCount++;
    } catch (err) {
      console.error("Failed to sync offline business logo upload:", err);
      failedCount++;
      await SyncQueue.markRetryable(item.clientId, err.message || "Logo upload sync failed");
    }
  }

  if (standardItems.length === 0) {
    return { syncedCount, failedCount };
  }

  // Push generation by generation, awaiting each before the next, so
  // cross-mutation references (session -> orders -> payments -> close)
  // always resolve on the backend.
  const generations = groupByGeneration(standardItems);

  for (const generation of generations) {
    for (const batch of chunk(generation, PUSH_BATCH_SIZE)) {
    const clientIds = batch.map((item) => item.clientId);

    // 1. Mark items as SYNCING
    await SyncQueue.markSyncing(clientIds);

    // 2. Prepare payload for backend pushSync mutation
    const pushPayload = batch.map((item) => ({
      clientId: item.clientId,
      mutationType: item.mutationType,
      payload: typeof item.payload === "string" ? JSON.parse(item.payload) : item.payload,
    }));

    try {
      const data = await graphqlRequest(PUSH_SYNC_MUTATION, { mutations: pushPayload });
      const results = data?.pushSync?.results || [];

      const succeededIds = [];
      let batchFailed = 0;

      for (const res of results) {
        if (res.status === "SUCCESS" || res.status === "DUPLICATE_IGNORED") {
          succeededIds.push(res.clientId);
          if (res.status === "DUPLICATE_IGNORED" && res.mutationType === "CREATE_CREDIT") {
            await upsertDuplicateCredit(res, batch).catch((e) =>
              console.warn("Failed to upsert duplicate credit locally:", e)
            );
          }
          await stampPushResult(res, batch).catch((e) =>
            console.warn("Failed to stamp push result locally:", e)
          );
        } else if (isMissingDependencyError(res.status, res.error)) {
          // Dependency not synced yet — keep PENDING, retry next cycle
          batchFailed++;
          await SyncQueue.markRetryable(res.clientId, res.error || "Dependency not synced yet");
        } else if (res.status === "VALIDATION_ERROR" || res.status === "PERMISSION_DENIED") {
          // Permanent failures — park for user review, no auto-retry
          batchFailed++;
          await SyncQueue.markFailed(res.clientId, res.error || "Server rejected mutation");
        } else {
          // CONFLICT / INTERNAL_ERROR / unknown — retryable with backoff
          batchFailed++;
          await SyncQueue.markRetryable(res.clientId, res.error || "Server processing failed");
        }
      }

      // Remove succeeded/duplicate items from local offline queue
      if (succeededIds.length > 0) {
        await SyncQueue.removeSucceeded(succeededIds);
      }

      syncedCount += succeededIds.length;
      failedCount += batchFailed;
    } catch (error) {
      console.error("pushSync network execution failed:", error);
      // Reset items back to PENDING so they can retry when connection recovers
      await SyncQueue.resetToPending(clientIds);
      throw error;
    }
    }
  }

  return { syncedCount, failedCount };
}

// Stamp server-returned fields onto the local row right after a successful
// push, so the UI shows real receipt numbers/totals before the next pull
// delta swaps the client_id row for the server row. The local row keeps
// synced=false — pull still owns the id swap.
async function stampPushResult(res, batchItems) {
  const pr = typeof res.payloadResponse === "string"
    ? JSON.parse(res.payloadResponse)
    : res.payloadResponse;
  if (!pr || typeof pr !== "object") return;

  if (res.mutationType !== "SUBMIT_POS_ORDER") return;

  const queued = batchItems.find((i) => i.clientId === res.clientId);
  const qp = queued
    ? (typeof queued.payload === "string" ? JSON.parse(queued.payload) : queued.payload)
    : {};
  // New receipts: queue client_id IS the local receipt id. Existing receipts:
  // the payload carries the local receipt UUID.
  const localReceiptId = qp.receiptId ?? qp.receipt_id ?? res.clientId;

  const updates = {};
  const receiptNumber = pr.receipt_number ?? pr.receiptNumber;
  if (receiptNumber != null) updates.receipt_number = receiptNumber;
  if (pr.total != null) updates.total = Number(pr.total);
  if (pr.cogs != null) updates.cogs = Number(pr.cogs);
  if (pr.status) updates.status = pr.status;
  const submittedAt = pr.submitted_at ?? pr.submittedAt;
  if (submittedAt != null) updates.submitted_at = submittedAt;

  if (Object.keys(updates).length > 0) {
    await ReceiptRepository.update(String(localReceiptId), updates);
  }
}

// Backend returns DUPLICATE_IGNORED + payloadResponse when a CREATE_CREDIT
// retry finds an existing credit. Upsert the server row locally so the UI
// doesn't wait for the next pull delta.
async function upsertDuplicateCredit(res, batchItems) {
  const pr = typeof res.payloadResponse === "string"
    ? JSON.parse(res.payloadResponse)
    : res.payloadResponse;
  if (!pr?.credit_id) return;

  const queued = batchItems.find((i) => i.clientId === res.clientId);
  const qp = queued
    ? (typeof queued.payload === "string" ? JSON.parse(queued.payload) : queued.payload)
    : {};

  const existing = await CreditAccountRepository.findById(String(pr.credit_id));
  if (existing) return;

  await CreditAccountRepository.create({
    id: String(pr.credit_id),
    receipt_id: pr.receipt_id ?? qp.receipt_id ?? null,
    customer_name: qp.customer_name ?? "",
    customer_phone: qp.customer_phone ?? null,
    credit_amount: Number(pr.credit_amount ?? 0),
    due_date: qp.due_date ?? null,
    is_settled: Boolean(pr.is_settled ?? false),
    settled_at: pr.settled_at ?? null,
    synced: true,
  });
}

const PULL_CHANGES_QUERY = `
  query PullChanges($lastPulledAt: Float, $schemaVersion: Int) {
    pullChanges(lastPulledAt: $lastPulledAt, schemaVersion: $schemaVersion) {
      changes
      timestamp
    }
  }
`;

const LAST_SYNC_KEY = "@last_pulled_at";

export async function fetchServerChanges(lastPulledAt = null) {
  try {
    const ts = lastPulledAt ?? (await AsyncStorage.getItem(LAST_SYNC_KEY));
    const variables = {
      lastPulledAt: ts ? Number(ts) : null,
      schemaVersion: 1,
    };
    const data = await graphqlRequest(PULL_CHANGES_QUERY, variables);
    return data?.pullChanges || null;
  } catch (err) {
    console.warn("fetchServerChanges failed:", err);
    return null;
  }
}

// ── Generic pull helpers ──────────────────────────────────────────────

const toMs = (v) => (v == null ? null : Number(v));

async function findLocalById(table, id) {
  try {
    return await database.get(table).find(String(id));
  } catch {
    return null;
  }
}

// Upsert a synced row by server id, then remove the pending local row that
// was created offline under the same client_id (if different from server id).
async function applySyncedRow(table, row, assign) {
  if (!row || row.id == null) return;
  const serverId = String(row.id);
  const clientId = row.client_id ? String(row.client_id) : null;

  const collection = database.get(table);
  const existing = await findLocalById(table, serverId);

  await database.write(async () => {
    if (existing) {
      await existing.update((r) => assign(r, true));
    } else {
      await collection.create((r) => {
        r._raw.id = serverId;
        assign(r, false);
      });
    }
  });

  // Swap: remove the offline-created local row now that the server row exists
  if (clientId && clientId !== serverId) {
    const pendingLocal = await findLocalById(table, clientId);
    if (pendingLocal) {
      await database.write(async () => {
        await pendingLocal.markAsDeleted();
      });
    }
  }
}

async function applyDeletedRows(table, ids = []) {
  for (const id of ids) {
    try {
      const record = await database.get(table).find(String(id));
      await database.write(async () => {
        await record.markAsDeleted();
      });
    } catch {
      // already gone locally
    }
  }
}

// ── Table-driven registry for simple appliers ─────────────────────────
// Each entry describes one synced table: the WatermelonDB table name, the
// changes key, whether deleted ids are handled, and how to map a server
// row onto a local record. Complex appliers (products, receipts, orders,
// payments, expenses, menu items, sessions, reasons, contracts, and the
// aggregate-recomputing payment appliers) stay as dedicated functions.

const APPLIERS = [
  {
    key: "categories",
    table: "categories",
    deleted: true,
    label: "category",
    assign: (r, c) => {
      r.name = c.name;
      r.updatedAt = toMs(c.updated_at);
      r.synced = true;
    },
  },
  {
    key: "menu_categories",
    table: "menu_categories",
    deleted: true,
    label: "menu category",
    assign: (r, mc) => {
      r.key = mc.key;
      r.label = mc.label;
      r.createdAt = toMs(mc.created_at);
      r.updatedAt = toMs(mc.updated_at);
      r.synced = true;
    },
  },
  {
    key: "credit_accounts",
    table: "credit_accounts",
    deleted: true,
    label: "credit account",
    assign: (r, c) => {
      r.receiptId = c.receipt_id ? String(c.receipt_id) : null;
      r.customerName = c.customer_name ?? "";
      r.customerPhone = c.customer_phone ?? null;
      r.creditAmount = Number(c.credit_amount ?? 0);
      r.dueDate = c.due_date ?? null;
      r.isSettled = Boolean(c.is_settled);
      r.settledAt = toMs(c.settled_at);
      r.createdAt = toMs(c.created_at);
      r.updatedAt = toMs(c.updated_at);
      r.synced = true;
    },
  },
  {
    key: "cash_movements",
    table: "cash_movements",
    deleted: false,
    label: "cash movement",
    assign: (r, cm) => {
      r.posSessionId = cm.pos_session_id ? String(cm.pos_session_id) : null;
      r.recordedById = cm.recorded_by_id ? String(cm.recorded_by_id) : null;
      r.direction = cm.direction;
      r.category = cm.category;
      r.amount = Number(cm.amount ?? 0);
      r.method = cm.method ?? null;
      r.reference = cm.reference ?? null;
      r.notes = cm.notes ?? null;
      r.receiptId = cm.receipt_id ? String(cm.receipt_id) : null;
      r.expensePaymentId = cm.expense_payment_id ? String(cm.expense_payment_id) : null;
      r.salaryPaymentId = cm.salary_payment_id ? String(cm.salary_payment_id) : null;
      r.occurredAt = toMs(cm.occurred_at);
      r.isBackdated = Boolean(cm.is_backdated);
      r.createdAt = toMs(cm.created_at);
      r.synced = true;
    },
  },
  {
    key: "stock_movements",
    table: "stock_movements",
    deleted: false,
    label: "stock movement",
    assign: (r, sm) => {
      r.productId = sm.product_id ? String(sm.product_id) : null;
      r.quantity = Number(sm.quantity ?? 0);
      r.movementType = sm.movement_type ?? null;
      r.reason = sm.reason ?? null;
      r.notes = sm.notes ?? null;
      r.occurredAt = toMs(sm.occurred_at);
      r.isBackdated = Boolean(sm.is_backdated);
      r.createdAt = toMs(sm.created_at);
      r.synced = true;
    },
  },
  {
    key: "attendance_records",
    table: "attendance",
    deleted: false,
    label: "attendance",
    assign: (r, ar) => {
      r.employeeId = ar.employee_id ? String(ar.employee_id) : null;
      r.employeeName = ar.employee_name ?? r.employeeName ?? "";
      r.date = ar.date ?? null;
      r.checkInTime = ar.time_in ?? ar.check_in_time ?? null;
      r.checkOutTime = ar.time_out ?? ar.check_out_time ?? null;
      r.checkinClientId = ar.checkin_client_id ?? null;
      r.checkoutClientId = ar.checkout_client_id ?? null;
      r.timeIn = ar.time_in ?? null;
      r.timeOut = ar.time_out ?? null;
      r.source = ar.source ?? null;
      r.notes = ar.notes ?? null;
      r.recordedById = ar.recorded_by_id ? String(ar.recorded_by_id) : null;
      r.status = ar.status ?? "PRESENT";
      r.createdAt = toMs(ar.created_at) ?? Date.now();
      r.updatedAt = toMs(ar.updated_at) ?? Date.now();
      r.synced = true;
    },
  },
  {
    key: "leave_requests",
    table: "leave_requests",
    deleted: false,
    label: "leave request",
    assign: (r, lr) => {
      r.employeeId = lr.employee_id ? String(lr.employee_id) : null;
      r.employeeName = lr.employee_name ?? r.employeeName ?? "";
      r.leaveType = lr.leave_type ?? null;
      r.startDate = lr.start_date ?? null;
      r.endDate = lr.end_date ?? null;
      r.reason = lr.reason ?? null;
      r.reviewedById = lr.reviewed_by_id ? String(lr.reviewed_by_id) : null;
      r.reviewedAt = toMs(lr.reviewed_at);
      r.reviewNotes = lr.review_notes ?? null;
      r.status = lr.status ?? "PENDING";
      r.createdAt = toMs(lr.created_at) ?? Date.now();
      r.updatedAt = toMs(lr.updated_at) ?? Date.now();
      r.synced = true;
    },
  },
  {
    key: "salary_records",
    table: "salary_records",
    deleted: false,
    label: "salary record",
    assign: (r, sr) => {
      r.employeeId = sr.employee_id ? String(sr.employee_id) : null;
      r.employeeName = sr.employee_name ?? r.employeeName ?? "";
      r.periodYear = sr.period_year ?? r.periodYear ?? null;
      r.periodMonth = sr.period_month ?? r.periodMonth ?? null;
      r.baseMonthly = Number(sr.base_monthly ?? r.baseMonthly ?? 0);
      r.workingDays = Number(sr.working_days ?? r.workingDays ?? 0);
      r.daysPresent = Number(sr.days_present ?? r.daysPresent ?? 0);
      r.daysOnLeave = Number(sr.days_on_leave ?? r.daysOnLeave ?? 0);
      r.grossAmount = Number(sr.gross_amount ?? r.grossAmount ?? 0);
      r.deductions = Number(sr.deductions ?? r.deductions ?? 0);
      r.netAmount = Number(sr.net_amount ?? r.netAmount ?? 0);
      r.totalPaid = Number(sr.total_paid ?? r.totalPaid ?? 0);
      r.balance = Number(sr.balance ?? r.balance ?? 0);
      r.approvedById = sr.approved_by_id ? String(sr.approved_by_id) : null;
      r.approvedAt = toMs(sr.approved_at);
      r.status = sr.status ?? "DRAFT";
      r.createdAt = toMs(sr.created_at) ?? Date.now();
      r.updatedAt = toMs(sr.updated_at) ?? Date.now();
      r.synced = true;
    },
  },
  {
    key: "employees",
    table: "employees",
    deleted: true,
    label: "employee",
    assign: (r, e, isUpdate) => {
      if (e.name != null) r.name = e.name;
      r.email = e.email ?? null;
      r.phone = e.phone ?? null;
      r.isActive = e.is_active != null ? Boolean(e.is_active) : (isUpdate ? r.isActive : true);
      if (!isUpdate) {
        r.role = e.role || "EMPLOYEE";
        r.permissions = JSON.stringify(e.permissions || []);
      }
      r.createdAt = toMs(e.created_at) ?? Date.now();
      r.updatedAt = Date.now();
      r.synced = true;
    },
  },
  {
    key: "stock_reconciliations",
    table: "stock_reconciliations",
    deleted: false,
    label: "stock reconciliation",
    assign: (r, sr) => {
      r.productId = sr.product_id ? String(sr.product_id) : null;
      r.systemQuantity = Number(sr.system_quantity ?? 0);
      r.countedQuantity = Number(sr.counted_quantity ?? 0);
      r.difference = Number(sr.difference ?? 0);
      r.status = sr.status ?? "PENDING";
      r.countedAt = toMs(sr.counted_at) ?? Date.now();
      r.countedById = sr.counted_by_id ? String(sr.counted_by_id) : null;
      r.approvedById = sr.approved_by_id ? String(sr.approved_by_id) : null;
      r.approvedAt = toMs(sr.approved_at);
      r.notes = sr.notes ?? null;
      r.clientId = sr.client_id ? String(sr.client_id) : null;
      r.occurredAt = toMs(sr.occurred_at);
      r.isBackdated = Boolean(sr.is_backdated);
      r.createdAt = toMs(sr.created_at) ?? Date.now();
      r.updatedAt = toMs(sr.updated_at) ?? Date.now();
      r.synced = true;
    },
  },
];

// Generic applier for registry entries: upsert each created/updated row via
// applySyncedRow, then apply deletes when the entry opts in.
async function applySimpleDelta(changes, def) {
  const t = changes[def.key];
  if (!t) return;
  for (const row of [...(t.created || []), ...(t.updated || [])]) {
    try {
      await applySyncedRow(def.table, row, (r, isUpdate) => def.assign(r, row, isUpdate));
    } catch (e) {
      console.warn(`Failed to apply ${def.label} delta:`, row.id, e);
    }
  }
  if (def.deleted) {
    await applyDeletedRows(def.table, t.deleted || []);
  }
}

// ── Per-table appliers ────────────────────────────────────────────────

// Returns the set of product IDs that have local stock impact the server
// doesn't know about yet: pending/failed stock mutations in the queue,
// or unsynced POS sale deductions (order_items with synced=false).
// Built ONCE per pull — previously this scanned the whole mutation_queue
// and order_items tables for every product in the delta (O(products ×
// queue size)). In that case the server-sent current_stock would regress
// the local balance, so applyProducts keeps the local value instead.
async function buildPendingStockImpactSet() {
  const impacted = new Set();
  try {
    const queueItems = await database
      .get("mutation_queue")
      .query(Q.where("status", Q.oneOf(["PENDING", "FAILED"])))
      .fetch();
    for (const q of queueItems) {
      if (!["ADD_STOCK", "REMOVE_STOCK", "ADD_STOCK_FROM_EXPENSE"].includes(q.mutationType)) continue;
      try {
        const payload = JSON.parse(q.payload);
        if (payload.product_id != null) impacted.add(String(payload.product_id));
      } catch {}
    }
    const unsyncedItems = await database
      .get("order_items")
      .query(Q.where("synced", false))
      .fetch();
    for (const item of unsyncedItems) {
      if (item.product_id != null) impacted.add(String(item.product_id));
    }
  } catch (e) {
    console.warn("Failed to build pending stock impact set:", e);
  }
  return impacted;
}

async function applyProducts(changes, ctx = {}) {
  const t = changes.products;
  if (!t) return;
  // Per-pull lookups built once in applyServerChanges: pending stock
  // impact set and expenses grouped by product_id (for pendingLocal FK
  // rewrites). Fall back to building them here if called standalone.
  const pendingStockIds = ctx.pendingStockIds ?? await buildPendingStockImpactSet();
  let expensesByProductId = ctx.expensesByProductId;
  if (!expensesByProductId) {
    expensesByProductId = new Map();
    try {
      const allExpenses = await ExpenseRepository.findAll();
      for (const expense of allExpenses) {
        if (expense.product_id == null) continue;
        const key = String(expense.product_id);
        if (!expensesByProductId.has(key)) expensesByProductId.set(key, []);
        expensesByProductId.get(key).push(expense);
      }
    } catch (e) {
      console.warn("Failed to preload expenses for product swap:", e);
    }
  }
  for (const p of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const existing = await ProductRepository.findById(p.id);
      const pendingLocal = !existing && p.client_id
        ? await ProductRepository.findById(p.client_id)
        : null;
      // Guard: don't let the server balance clobber local stock that
      // already reflects offline deductions not yet pushed.
      const pendingStock = pendingStockIds.has(String(p.id))
        || (pendingLocal ? pendingStockIds.has(String(pendingLocal.id)) : false);
      const serverStock = Number(p.current_stock ?? 0);
      const safeStock = pendingStock
        ? (existing?.current_stock ?? pendingLocal?.current_stock ?? serverStock)
        : serverStock;
      if (existing) {
        await ProductRepository.update(p.id, {
          name: p.name,
          category_id: p.category_id,
          unit: p.unit,
          current_stock: safeStock,
          auto_deduct_on_sale: p.auto_deduct_on_sale,
          cost_per_unit: p.cost_per_unit !== undefined
            ? (p.cost_per_unit != null ? Number(p.cost_per_unit) : null)
            : undefined,
          reorder_level: p.reorder_level !== undefined
            ? (p.reorder_level != null ? Number(p.reorder_level) : null)
            : undefined,
          synced: true,
        });
      } else {
        await ProductRepository.create({
          id: p.id,
          name: p.name,
          category_id: p.category_id,
          unit: p.unit,
          current_stock: safeStock,
          auto_deduct_on_sale: p.auto_deduct_on_sale,
          cost_per_unit: p.cost_per_unit != null ? Number(p.cost_per_unit) : null,
          reorder_level: p.reorder_level != null ? Number(p.reorder_level) : null,
          synced: true,
        });
      }
      if (pendingLocal) {
        const linkedExpenses = expensesByProductId.get(String(pendingLocal.id)) || [];
        for (const expense of linkedExpenses) {
          await ExpenseRepository.update(expense.id, { product_id: p.id });
        }
        await ProductRepository.delete(pendingLocal.id);
      }
    } catch (e) {
      console.warn("Failed to apply product delta:", p.id, e);
    }
  }
}

async function applyMenuItems(changes) {
  const t = changes.menu_items;
  if (!t) return;
  for (const m of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const existing = await MenuRepository.findById(m.id);
      const pendingLocal = !existing && m.client_id
        ? (await MenuRepository.findById(m.client_id)) || (await MenuRepository.findByClientId(m.client_id))
        : null;
      const base = existing || pendingLocal;
      const hasIngredientsSnapshot = Array.isArray(m.ingredients);
      const isRecipe = m.is_recipe ?? m.isRecipe ?? (
        hasIngredientsSnapshot ? m.ingredients.length > 0 : (base?.is_recipe ?? false)
      );

      await MenuRepository.upsert({
        id: m.id,
        client_id: m.client_id ?? m.clientId ?? base?.client_id ?? null,
        name: m.name,
        emoji: m.emoji ?? null,
        price: Number(m.price ?? 0),
        is_available: m.is_available ?? m.isAvailable ?? true,
        is_pinned: m.is_pinned ?? m.isPinned ?? false,
        category: m.category || "other",
        has_inventory: base?.has_inventory ?? Boolean(m.product_id ?? m.productId),
        product_id: m.product_id ?? m.productId ?? null,
        stock_reason_id: m.stock_reason_id ?? m.stockReasonId ?? base?.stock_reason_id ?? null,
        is_recipe: Boolean(isRecipe),
        recipe_cost: m.recipe_cost ?? m.recipeCost ?? base?.recipe_cost ?? null,
        order_count: Number(m.order_count ?? m.orderCount ?? base?.order_count ?? 0),
        synced: true,
      });

      if (hasIngredientsSnapshot) {
        await MenuRepository.replaceIngredients(m.id, m.ingredients);
      }

      if (pendingLocal && String(pendingLocal.id) !== String(m.id)) {
        await MenuRepository.replaceIngredients(pendingLocal.id, []);
        await MenuRepository.delete(pendingLocal.id);
      }
    } catch (err) {
      console.warn("Failed to apply menu item delta:", m.id, err);
    }
  }
  await applyDeletedRows("menu_items", t.deleted || []);
}

// Offline-created rows reference the session by its client UUID. Once the
// server session row arrives, repoint unsynced children at the server id so
// session-scoped local queries (receipts, cash position) keep working after
// the pending session row is removed.
async function rewriteSessionReferences(clientId, serverId) {
  const cid = String(clientId);
  const sid = String(serverId);
  const rewrite = async (table, column, prop) => {
    const rows = await database
      .get(table)
      .query(Q.where(column, cid), Q.where('synced', false))
      .fetch();
    for (const row of rows) {
      await database.write(async () => {
        await row.update((r) => { r[prop] = sid; });
      });
    }
  };
  await rewrite('receipts', 'session_id', 'sessionId');
  await rewrite('cash_movements', 'pos_session_id', 'posSessionId');
  await rewrite('expense_payments', 'pos_session_id', 'posSessionId');
}

async function applyPosSessions(changes) {
  const t = changes.pos_sessions;
  if (!t) return;
  for (const s of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const existing = await SessionRepository.findById(s.id);
      await SessionRepository.upsert({
        id: s.id,
        employee_id: s.employee_id ?? null,
        employee_name: s.employee_name ?? existing?.employee_name ?? null,
        opened_at: toMs(s.opened_at),
        closed_at: toMs(s.closed_at),
        opening_cash: Number(s.opening_cash ?? 0),
        closing_cash: s.closing_cash != null ? Number(s.closing_cash) : null,
        is_active: s.is_active ?? true,
        synced: true,
      });
      // Swap pending local session created offline under client_id
      if (s.client_id && String(s.client_id) !== String(s.id)) {
        await rewriteSessionReferences(s.client_id, s.id).catch((e) =>
          console.warn("Failed to rewrite session references:", e)
        );
        const pendingLocal = await SessionRepository.findById(s.client_id);
        if (pendingLocal) {
          await database.write(async () => {
            const rec = await database.get('pos_sessions').find(String(s.client_id)).catch(() => null);
            if (rec) await rec.markAsDeleted();
          });
        }
      }
    } catch (err) {
      console.warn("Failed to apply pos session delta:", s.id, err);
    }
  }
}

async function applyReceipts(changes) {
  const t = changes.receipts;
  if (!t) return;
  for (const r of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const existing = await ReceiptRepository.findById(r.id);
      const pendingLocal = !existing && r.client_id
        ? await ReceiptRepository.findById(r.client_id)
        : null;
      const receiptData = {
        id: r.id,
        session_id: r.session_id,
        receipt_number: r.receipt_number,
        subtotal: Number(r.subtotal ?? 0),
        discount: Number(r.discount ?? 0),
        total: Number(r.total ?? 0),
        balance: r.balance != null ? Number(r.balance) : (existing?.balance ?? 0),
        status: r.status,
        table_note: r.table_note ?? "",
        submitted_at: toMs(r.submitted_at),
        refunded_at: r.refunded_at != null ? toMs(r.refunded_at) : undefined,
        cogs: r.cogs != null ? Number(r.cogs) : undefined,
        created_at: toMs(r.created_at),
        synced: true,
      };
      if (existing) {
        await ReceiptRepository.update(r.id, receiptData);
      } else {
        await ReceiptRepository.create(receiptData);
      }
      if (pendingLocal && pendingLocal.id !== r.id) {
        await ReceiptRepository.delete(pendingLocal.id).catch(() => {});
      }
    } catch (err) {
      console.warn("Failed to apply receipt delta:", r.id, err);
    }
  }
}

async function applyOrders(changes) {
  const t = changes.orders;
  if (!t) return;
  for (const o of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const existing = await OrderRepository.findById(o.id);
      const pendingLocal = !existing && o.client_id
        ? await OrderRepository.findById(o.client_id)
        : null;
      const orderData = {
        id: o.id,
        receipt_id: o.receipt_id ?? o.receiptId,
        is_saved: o.is_saved ?? o.isSaved ?? false,
        is_refunded: o.is_refunded ?? o.isRefunded ?? false,
        created_at: toMs(o.created_at ?? o.createdAt),
        synced: true,
      };
      if (existing) {
        await OrderRepository.update(o.id, orderData);
      } else {
        await OrderRepository.create(orderData);
      }
      if (pendingLocal && pendingLocal.id !== o.id) {
        await OrderRepository.delete(pendingLocal.id).catch(() => {});
      }
    } catch (err) {
      console.warn("Failed to apply order delta:", o.id, err);
    }
  }
}

async function applyOrderItems(changes) {
  const t = changes.order_items;
  if (!t) return;
  for (const i of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const existing = await OrderItemRepository.findById(i.id);
      const pendingLocal = !existing && i.client_id
        ? await OrderItemRepository.findById(i.client_id)
        : null;
      const itemData = {
        id: i.id,
        order_id: i.order_id ?? i.orderId,
        product_id: i.product_id ?? i.productId ?? null,
        product_name: i.product_name ?? i.productName ?? "",
        quantity: Number(i.quantity ?? 0),
        listed_price: Number(i.listed_price ?? i.listedPrice ?? 0),
        final_price: Number(i.final_price ?? i.finalPrice ?? 0),
        line_total: Number(i.line_total ?? i.lineTotal ?? 0),
        price_overridden: Boolean(i.price_overridden ?? i.priceOverridden),
        price_override_reason: i.price_override_reason ?? i.priceOverrideReason ?? null,
        menu_item_id: i.menu_item_id ?? i.menuItemId ?? null,
        synced: true,
      };
      if (existing) {
        await OrderItemRepository.update(i.id, itemData);
      } else {
        await OrderItemRepository.create(itemData);
      }
      if (pendingLocal && pendingLocal.id !== i.id) {
        await OrderItemRepository.delete(pendingLocal.id).catch(() => {});
      }
    } catch (err) {
      console.warn("Failed to apply order item delta:", i.id, err);
    }
  }
}

async function applyPayments(changes) {
  const t = changes.payments;
  if (!t) return;
  for (const p of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const existing = await PaymentRepository.findById(p.id);
      const pendingLocal = !existing && p.client_id
        ? await PaymentRepository.findById(p.client_id)
        : null;
      const paymentData = {
        id: p.id,
        receipt_id: p.receipt_id ?? p.receiptId,
        method: p.method,
        amount: Number(p.amount ?? 0),
        received_by: p.received_by ?? p.receivedBy ?? null,
        created_at: toMs(p.created_at ?? p.createdAt),
        synced: true,
      };
      if (existing) {
        await PaymentRepository.update(p.id, paymentData);
      } else {
        await PaymentRepository.create(paymentData);
      }
      if (pendingLocal && pendingLocal.id !== p.id) {
        await PaymentRepository.delete(pendingLocal.id).catch(() => {});
      }
    } catch (err) {
      console.warn("Failed to apply payment delta:", p.id, err);
    }
  }
}

async function applyExpensePayments(changes) {
  const t = changes.expense_payments;
  if (!t) return;
  const touchedExpenses = new Set();
  for (const ep of [...(t.created || []), ...(t.updated || [])]) {
    try {
      await applySyncedRow("expense_payments", ep, (r) => {
        r.expenseId = ep.expense_id ? String(ep.expense_id) : null;
        r.amount = Number(ep.amount ?? 0);
        r.method = ep.method ?? null;
        r.reference = ep.reference ?? null;
        r.paidById = ep.paid_by_id ? String(ep.paid_by_id) : null;
        r.posSessionId = ep.pos_session_id ? String(ep.pos_session_id) : null;
        r.paidAt = toMs(ep.paid_at);
        r.isBackdated = Boolean(ep.is_backdated);
        r.synced = true;
      });
      if (ep.expense_id) touchedExpenses.add(String(ep.expense_id));
    } catch (e) {
      console.warn("Failed to apply expense payment delta:", ep.id, e);
    }
  }
  // Recompute expense payment aggregates — one batched query for all
  // touched expenses instead of fetching the whole table per expense.
  const touchedIds = [...touchedExpenses];
  const paymentsByExpense = new Map();
  if (touchedIds.length > 0) {
    try {
      const rows = await database
        .get("expense_payments")
        .query(Q.where("expense_id", Q.oneOf(touchedIds)))
        .fetch();
      for (const row of rows) {
        const key = String(row.expenseId);
        if (!paymentsByExpense.has(key)) paymentsByExpense.set(key, []);
        paymentsByExpense.get(key).push(row);
      }
    } catch (e) {
      console.warn("Failed to batch-fetch expense payments:", e);
    }
  }
  for (const expenseId of touchedExpenses) {
    try {
      const expense = await ExpenseRepository.findById(expenseId);
      if (!expense) continue;
      const payments = paymentsByExpense.get(expenseId) || [];
      const paid = payments.reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
      const total = Number(expense.total_price ?? expense.totalPrice ?? 0);
      await ExpenseRepository.update(expenseId, {
        amount_paid: paid,
        balance: Math.max(total - paid, 0),
        is_fully_paid: paid >= total,
        synced: true,
      });
    } catch (e) {
      console.warn("Failed to recompute expense totals:", expenseId, e);
    }
  }
}

async function applyExpenses(changes) {
  const t = changes.expenses;
  if (!t) return;
  for (const e of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const existing = await ExpenseRepository.findById(e.id);
      const pendingLocal = !existing && e.client_id
        ? await ExpenseRepository.findById(e.client_id)
        : null;
      if (existing) {
        await ExpenseRepository.update(e.id, {
          ...e,
          expense_date: e.expense_date ?? null,
          is_backdated: e.is_backdated !== undefined ? Boolean(e.is_backdated) : undefined,
          synced: true,
        });
      } else {
        await ExpenseRepository.create({ ...e, synced: true });
      }
      if (pendingLocal) await ExpenseRepository.delete(pendingLocal.id);
    } catch (err) {
      console.warn("Failed to apply expense delta:", e.id, err);
    }
  }
}

async function applyStockMovementReasons(changes) {
  const t = changes.stock_movement_reasons;
  if (!t) return;
  const collection = database.get("stock_movement_reasons");

  const toRecord = (r) => ({
    code:                  r.code,
    name:                  r.name,
    appliesToIn:           Boolean(r.applies_to_in),
    appliesToOut:          Boolean(r.applies_to_out),
    requiresExpense:       Boolean(r.requires_expense),
    isSaleRelated:         Boolean(r.is_sale_related),
    requiresVerification:  Boolean(r.requires_verification),
    verificationPermission: r.verification_permission ?? null,
    category:              r.category ?? null,
    consumptionType:       r.consumption_type ?? null,
    reasonProducts:        JSON.stringify(r.reason_products || []),
    sortOrder:             Number(r.sort_order ?? 0),
    isSystem:              Boolean(r.is_system),
    isActive:              r.is_active !== undefined ? Boolean(r.is_active) : true,
    clientId:              null,
    synced:                true,
    createdAt:             toMs(r.created_at) ?? Date.now(),
    updatedAt:             toMs(r.updated_at) ?? Date.now(),
  });

  // Index local pending creates by code for dedupe, and track unsynced
  // rows so server updates don't clobber local edits.
  const localRows = await collection.query().fetch();
  const pendingCreateByCode = new Map();
  for (const row of localRows) {
    if (row.synced === false && row.clientId) {
      pendingCreateByCode.set(String(row.code || "").toUpperCase(), row);
    }
  }

  for (const id of t.deleted || []) {
    try {
      const rec = await collection.find(String(id)).catch(() => null);
      if (rec) {
        await database.write(async () => {
          await rec.markAsDeleted();
        });
      }
    } catch (e) {
      console.warn("Failed to apply reason delete:", id, e);
    }
  }

  for (const r of [...(t.created || []), ...(t.updated || [])]) {
    try {
      const serverId = String(r.id);
      const codeKey = String(r.code || "").toUpperCase();

      // A pending local create with the same code means this server row is
      // its synced counterpart — drop the local copy and keep the server row.
      const pendingDup = pendingCreateByCode.get(codeKey);
      if (pendingDup && String(pendingDup.id) !== serverId) {
        await database.write(async () => {
          await pendingDup.markAsDeleted();
        });
      }

      // Never clobber a row with unsynced local edits.
      const existing = await collection.find(serverId).catch(() => null);
      if (existing && existing.synced === false) continue;

      const data = toRecord(r);
      if (existing) {
        await database.write(async () => {
          await existing.update((rec) => Object.assign(rec, data));
        });
      } else {
        await database.write(async () => {
          await collection.create((rec) => {
            rec._raw.id = serverId;
            Object.assign(rec, data);
          });
        });
      }
    } catch (e) {
      console.warn("Failed to apply stock movement reason delta:", r.id, e);
    }
  }
}

async function applyEmployeeContracts(changes) {
  const t = changes.employee_contracts;
  if (!t) return;
  for (const c of [...(t.created || []), ...(t.updated || [])]) {
    try {
      await EmployeeContractRepository.upsert(c);
    } catch (err) {
      console.warn("Failed to apply employee contract delta:", c.id, err);
    }
  }
  await applyDeletedRows("employee_contracts", t.deleted || []);
}

async function applySalaryPayments(changes) {
  const t = changes.salary_payments;
  if (!t) return;
  const touchedRecords = new Set();
  for (const sp of [...(t.created || []), ...(t.updated || [])]) {
    try {
      await applySyncedRow("salary_payments", sp, (r) => {
        r.salaryRecordId = sp.salary_record_id ? String(sp.salary_record_id) : null;
        r.amount = Number(sp.amount ?? 0);
        r.paymentMethod = sp.payment_method ?? null;
        r.reference = sp.reference ?? null;
        r.notes = sp.notes ?? null;
        r.paidById = sp.paid_by_id ? String(sp.paid_by_id) : null;
        r.paidAt = toMs(sp.paid_at);
        r.synced = true;
      });
      if (sp.salary_record_id) touchedRecords.add(String(sp.salary_record_id));
    } catch (e) {
      console.warn("Failed to apply salary payment delta:", sp.id, e);
    }
  }
  // Recompute salary record paid/balance aggregates — one batched query
  // for all touched records instead of fetching the whole table per record.
  const touchedRecordIds = [...touchedRecords];
  const paymentsByRecord = new Map();
  if (touchedRecordIds.length > 0) {
    try {
      const rows = await database
        .get("salary_payments")
        .query(Q.where("salary_record_id", Q.oneOf(touchedRecordIds)))
        .fetch();
      for (const row of rows) {
        const key = String(row.salaryRecordId);
        if (!paymentsByRecord.has(key)) paymentsByRecord.set(key, []);
        paymentsByRecord.get(key).push(row);
      }
    } catch (e) {
      console.warn("Failed to batch-fetch salary payments:", e);
    }
  }
  for (const recordId of touchedRecords) {
    try {
      const payments = paymentsByRecord.get(recordId) || [];
      const paid = payments.reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
      const record = await findLocalById("salary_records", recordId);
      if (record) {
        await database.write(async () => {
          await record.update((r) => {
            r.totalPaid = paid;
            const net = Number(r.netAmount ?? 0);
            r.balance = Math.max(net - paid, 0);
            r.synced = true;
          });
        });
      }
    } catch (e) {
      console.warn("Failed to recompute salary record totals:", recordId, e);
    }
  }
}

export async function applyServerChanges(changes) {
  if (!changes) return;

  // Shared per-pull context: built once, reused by appliers that need
  // cross-row lookups (products stock-impact guard + expense FK rewrites).
  const ctx = {};
  if (changes.products) {
    ctx.pendingStockIds = await buildPendingStockImpactSet();
    const expensesByProductId = new Map();
    try {
      const allExpenses = await ExpenseRepository.findAll();
      for (const expense of allExpenses) {
        if (expense.product_id == null) continue;
        const key = String(expense.product_id);
        if (!expensesByProductId.has(key)) expensesByProductId.set(key, []);
        expensesByProductId.get(key).push(expense);
      }
    } catch (e) {
      console.warn("Failed to preload expenses for product swap:", e);
    }
    ctx.expensesByProductId = expensesByProductId;
  }

  // Registry-driven appliers, invoked at their original positions to
  // preserve foreign-key ordering (e.g. categories before products' FKs,
  // credit_accounts/cash_movements after payments, employees last).
  const byKey = Object.fromEntries(APPLIERS.map((d) => [d.key, d]));
  const applyByKey = (key) => applySimpleDelta(changes, byKey[key]);

  await applyProducts(changes, ctx);
  await applyByKey("categories");
  await applyByKey("menu_categories");
  await applyMenuItems(changes);
  await applyPosSessions(changes);
  await applyReceipts(changes);
  await applyOrders(changes);
  await applyOrderItems(changes);
  await applyPayments(changes);
  await applyByKey("credit_accounts");
  await applyByKey("cash_movements");
  await applyExpenses(changes);
  await applyExpensePayments(changes);
  await applyByKey("stock_movements");
  await applyStockMovementReasons(changes);
  await applyByKey("stock_reconciliations");
  await applyByKey("attendance_records");
  await applyByKey("leave_requests");
  await applyByKey("salary_records");
  await applySalaryPayments(changes);
  await applyByKey("employees");
  await applyEmployeeContracts(changes);
}

export async function pullAndApplyServerChanges() {
  const result = await fetchServerChanges();
  if (result?.changes) {
    await applyServerChanges(result.changes);
  }
  // Only advance the watermark after changes were applied successfully
  if (result?.timestamp) {
    await AsyncStorage.setItem(LAST_SYNC_KEY, String(result.timestamp));
  }
  return result;
}
