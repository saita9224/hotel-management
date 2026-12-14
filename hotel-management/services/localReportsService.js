// services/localReportsService.js
// Local-first report calculations from WatermelonDB.
// Replicates backend reports/queries.py semantics exactly where the
// local schema allows.
//
// Known divergences from the backend (accepted):
// - Day buckets use device-local dates; backend uses server-local dates.
// - supplier_name / employee_name are denormalized snapshots — a rename
//   on the server won't propagate until the row itself is re-synced
//   (expense/employee deltas are effectively create-only).
// - net_revenue = total_revenue - refund_total mixes periods (revenue
//   excludes REFUNDED receipts by status, refunds counted by refund
//   date) — identical quirk on the backend.
// - Attendance on_leave counts calendar days incl. weekends — same as
//   backend.
// - Stock current_stock is a locally maintained balance (includes
//   offline deductions); backend derives it from the movement ledger.
//   applyProducts guards against server overwrites while local stock
//   mutations are pending.

import { database } from "../database";

// ── Helpers ────────────────────────────────────────────────────────────

const toMs = (v) => {
  if (v == null) return null;
  if (v instanceof Date) return v.getTime();
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const num = (v) => Number(v ?? 0) || 0;

// Backend uses [start_dt, end_dt) where end = end_date + 1 day, in server tz.
// We use the device's local timezone — same semantics, local clock.
const rangeBounds = (startDate, endDate) => {
  const startMs = new Date(`${startDate}T00:00:00`).getTime();
  const endMs = new Date(`${endDate}T00:00:00`).getTime() + 24 * 60 * 60 * 1000;
  return [startMs, endMs];
};

const dayKey = (ms) => {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const inRange = (ms, startMs, endMs) => ms != null && ms >= startMs && ms < endMs;

const RECEIPT_SALE_STATUSES = ["PAID", "CREDIT"];
const RECEIPT_PAYMENT_STATUSES = ["PAID", "CREDIT", "OPEN"];
const RECEIPT_CASH_STATUSES = ["PAID", "CREDIT", "OPEN", "REFUNDED"];

// ── Shared fetchers ───────────────────────────────────────────────────

async function fetchAll(table) {
  return database.get(table).query().fetch();
}

async function fetchReceipts() {
  return fetchAll("receipts");
}

// ── SALES REPORT ──────────────────────────────────────────────────────
// Parity: revenue = receipts PAID+CREDIT by submitted_at;
// credit_total = CREDIT receipts total; refunds = REFUNDED receipts by
// refunded_at (local proxy: updated_at — refunded_at is not synced);
// payment_breakdown = payments on PAID/CREDIT/OPEN receipts by created_at;
// daily_breakdown grouped by local date of submitted_at.

export async function localSalesReport(startDate, endDate) {
  const [startMs, endMs] = rangeBounds(startDate, endDate);
  const receipts = await fetchReceipts();
  const payments = await fetchAll("payments");

  const receiptById = new Map(receipts.map((r) => [String(r.id), r]));

  let totalRevenue = 0;
  let orderCount = 0;
  let creditTotal = 0;
  let refundTotal = 0;
  const daily = new Map();

  for (const r of receipts) {
    const submitted = toMs(r.submittedAt);
    const status = r.status;

    if (status === "REFUNDED") {
      // Prefer the synced refunded_at; fall back to updated_at for rows
      // synced before the column existed (updated_at is auto_now, so it
      // can drift if the receipt is touched again later).
      const refundedAt = toMs(r.refundedAt) ?? toMs(r.updatedAt);
      if (inRange(refundedAt, startMs, endMs)) {
        refundTotal += num(r.total);
      }
      continue;
    }

    if (!RECEIPT_SALE_STATUSES.includes(status)) continue;
    if (!inRange(submitted, startMs, endMs)) continue;

    const total = num(r.total);
    totalRevenue += total;
    orderCount += 1;
    if (status === "CREDIT") creditTotal += total;

    const key = dayKey(submitted);
    const bucket = daily.get(key) || { revenue: 0, order_count: 0 };
    bucket.revenue += total;
    bucket.order_count += 1;
    daily.set(key, bucket);
  }

  const paymentAgg = new Map();
  for (const p of payments) {
    const receipt = receiptById.get(String(p.receiptId));
    if (!receipt || !RECEIPT_PAYMENT_STATUSES.includes(receipt.status)) continue;
    const created = toMs(p.createdAt);
    if (!inRange(created, startMs, endMs)) continue;
    const method = p.method || "UNKNOWN";
    const bucket = paymentAgg.get(method) || { total: 0, count: 0 };
    bucket.total += num(p.amount);
    bucket.count += 1;
    paymentAgg.set(method, bucket);
  }

  const paymentBreakdown = [...paymentAgg.entries()]
    .map(([method, v]) => ({ method, total: v.total, count: v.count }))
    .sort((a, b) => b.total - a.total);

  const dailyBreakdown = [...daily.entries()]
    .map(([date, v]) => ({
      date,
      revenue: v.revenue,
      order_count: v.order_count,
      avg_order_value: v.order_count > 0 ? v.revenue / v.order_count : 0,
    }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));

  return {
    total_revenue: totalRevenue,
    order_count: orderCount,
    avg_order_value: orderCount > 0 ? totalRevenue / orderCount : 0,
    refund_total: refundTotal,
    credit_total: creditTotal,
    net_revenue: totalRevenue - refundTotal,
    payment_breakdown: paymentBreakdown,
    daily_breakdown: dailyBreakdown,
  };
}

// ── PRODUCT PERFORMANCE REPORT ────────────────────────────────────────
// Parity: order_items → orders → receipts status PAID/CREDIT,
// receipt.submitted_at in range, exclude product_id null/"0";
// group by product_id+product_name; order by -revenue,-units; limit.

export async function localProductPerformance(startDate, endDate, limit = 20) {
  const [startMs, endMs] = rangeBounds(startDate, endDate);
  const receipts = await fetchReceipts();
  const orders = await fetchAll("orders");
  const items = await fetchAll("order_items");

  const receiptById = new Map(receipts.map((r) => [String(r.id), r]));
  const orderById = new Map(orders.map((o) => [String(o.id), o]));

  const agg = new Map();
  for (const item of items) {
    const order = orderById.get(String(item.orderId));
    if (!order) continue;
    const receipt = receiptById.get(String(order.receiptId));
    if (!receipt || !RECEIPT_SALE_STATUSES.includes(receipt.status)) continue;
    const submitted = toMs(receipt.submittedAt);
    if (!inRange(submitted, startMs, endMs)) continue;

    const pid = item.productId != null ? String(item.productId) : "";
    if (!pid || pid === "0") continue;

    const key = `${pid}::${item.productName || ""}`;
    const bucket = agg.get(key) || {
      product_id: pid,
      product_name: item.productName || "",
      units_sold: 0,
      revenue: 0,
      receipts: new Set(),
    };
    bucket.units_sold += num(item.quantity);
    bucket.revenue += num(item.lineTotal);
    bucket.receipts.add(String(receipt.id));
    agg.set(key, bucket);
  }

  return [...agg.values()]
    .map((b) => ({
      product_id: b.product_id,
      product_name: b.product_name,
      units_sold: b.units_sold,
      revenue: b.revenue,
      order_count: b.receipts.size,
    }))
    .sort((a, b) => b.revenue - a.revenue || b.units_sold - a.units_sold)
    .slice(0, limit);
}

// ── EXPENSE REPORT ────────────────────────────────────────────────────
// Parity: expenses by expense_date (business date) in range, falling back
// to created_at; total_paid = expense_payments by paid_at in range
// (independent of expense date); outstanding = total_expenses - total_paid;
// supplier null → "No Supplier".

// expense_date is a YYYY-MM-DD string; convert to ms at local midnight.
const expenseDateMs = (e) => {
  const d = e.expenseDate || e.expense_date;
  if (d) {
    const ms = new Date(`${String(d).slice(0, 10)}T00:00:00`).getTime();
    if (Number.isFinite(ms)) return ms;
  }
  return toMs(e.createdAt);
};

export async function localExpenseReport(startDate, endDate) {
  const [startMs, endMs] = rangeBounds(startDate, endDate);
  const expenses = await fetchAll("expenses");
  const expensePayments = await fetchAll("expense_payments");

  let totalExpenses = 0;
  const daily = new Map();
  const suppliers = new Map();

  for (const e of expenses) {
    const created = expenseDateMs(e);
    if (!inRange(created, startMs, endMs)) continue;
    const total = num(e.totalPrice);
    totalExpenses += total;

    const day = dayKey(created);
    const d = daily.get(day) || { total_spent: 0, item_count: 0 };
    d.total_spent += total;
    d.item_count += 1;
    daily.set(day, d);

    const supplier = e.supplierName || "No Supplier";
    const s = suppliers.get(supplier) || { total_spent: 0, item_count: 0 };
    s.total_spent += total;
    s.item_count += 1;
    suppliers.set(supplier, s);
  }

  let totalPaid = 0;
  for (const p of expensePayments) {
    const paidAt = toMs(p.paidAt);
    if (!inRange(paidAt, startMs, endMs)) continue;
    totalPaid += num(p.amount);
  }

  return {
    total_expenses: totalExpenses,
    total_paid: totalPaid,
    total_outstanding: totalExpenses - totalPaid,
    daily_breakdown: [...daily.entries()]
      .map(([date, v]) => ({ date, total_spent: v.total_spent, item_count: v.item_count }))
      .sort((a, b) => (a.date < b.date ? -1 : 1)),
    supplier_breakdown: [...suppliers.entries()]
      .map(([supplier_name, v]) => ({
        supplier_name,
        total_spent: v.total_spent,
        item_count: v.item_count,
      }))
      .sort((a, b) => b.total_spent - a.total_spent),
  };
}

// ── STOCK HEALTH REPORT ───────────────────────────────────────────────
// Parity: status rule (OUT ≤0; LOW ≤ reorder_level; LOW <10; else OK);
// period totals from stock_movements in range; adjustments = reason
// "ADJUSTMENT"; avg_daily_usage = OUT over trailing 30d ÷ 30;
// coverage = stock ÷ avg (1 decimal) or null.
// Deviation: current_stock uses products.current_stock (maintained
// balance incl. offline deductions) rather than all-time movement sum.

export async function localStockHealth(startDate, endDate) {
  const [startMs, endMs] = rangeBounds(startDate, endDate);
  const usageStartMs = endMs - 30 * 24 * 60 * 60 * 1000;

  const products = await fetchAll("products");
  const movements = await fetchAll("stock_movements");
  const queueItems = await fetchAll("mutation_queue");
  const orderItems = await fetchAll("order_items");
  const orders = await fetchAll("orders");
  const receipts = await fetchReceipts();

  const productById = new Map(products.map((p) => [String(p.id), p]));

  // Packaging label → base-unit factor (mirrors InventoryContext.packagingFactor)
  const packagingFactorFor = (product, label) => {
    if (!label || !product) return 1;
    let packagings = product.packagings;
    if (typeof packagings === "string") {
      try { packagings = JSON.parse(packagings); } catch { packagings = []; }
    }
    if (!Array.isArray(packagings)) return 1;
    const pk = packagings.find(
      (p) => String(p.label).toLowerCase() === String(label).toLowerCase()
    );
    return pk ? Number(pk.quantity_in_base) || 1 : 1;
  };

  // ── Pending offline stock mutations ──────────────────────────────
  // Local stock was already adjusted when these were enqueued, but no
  // stock_movements row exists until the server delta arrives. Count
  // them so period totals / usage aren't undercounted offline.
  // PENDING + FAILED still reflect local stock; SYNCING/UNSUPPORTED excluded.
  for (const q of queueItems) {
    if (q.status !== "PENDING" && q.status !== "FAILED") continue;
    const type = q.mutationType;
    if (!["ADD_STOCK", "REMOVE_STOCK", "ADD_STOCK_FROM_EXPENSE"].includes(type)) continue;
    let payload;
    try { payload = JSON.parse(q.payload); } catch { continue; }
    const pid = payload.product_id != null ? String(payload.product_id) : null;
    if (!pid) continue;
    const qty = Number(payload.quantity ?? 0) * packagingFactorFor(productById.get(pid), payload.packaging);
    if (!qty) continue;
    movements.push({
      productId: pid,
      quantity: qty,
      movementType: type === "REMOVE_STOCK" ? "OUT" : "IN",
      reason: payload.reason ?? null,
      occurredAt: toMs(payload.occurred_at) ?? toMs(q.createdAt),
      createdAt: toMs(q.createdAt),
    });
  }

  // ── Pending offline POS deductions ───────────────────────────────
  // Mirrors POSContext.submitOrder's offline path: stock is decremented
  // for auto_deduct_on_sale products. Count unsynced order_items while
  // their receipt is still unsynced (appliers delete pending locals on sync).
  const orderById = new Map(orders.map((o) => [String(o.id), o]));
  const receiptById = new Map(receipts.map((r) => [String(r.id), r]));
  for (const item of orderItems) {
    if (item.synced !== false) continue;
    const order = orderById.get(String(item.orderId));
    if (!order) continue;
    const receipt = receiptById.get(String(order.receiptId));
    if (!receipt || receipt.synced !== false) continue;
    const pid = item.productId != null ? String(item.productId) : null;
    if (!pid || pid === "0") continue;
    const product = productById.get(pid);
    if (!product || !product.autoDeductOnSale) continue;
    const qty = Number(item.quantity ?? 0);
    if (!qty) continue;
    movements.push({
      productId: pid,
      quantity: qty,
      movementType: "OUT",
      reason: "SALE",
      createdAt: toMs(order.createdAt),
    });
  }

  const period = new Map();
  const usage = new Map();
  for (const m of movements) {
    const created = toMs(m.occurredAt) ?? toMs(m.createdAt);
    const pid = m.productId != null ? String(m.productId) : null;
    if (!pid) continue;
    const qty = num(m.quantity);
    const type = String(m.movementType || "").toUpperCase();
    // reason may be a string code or a { id, code, name } object
    const reasonRaw = m.reason;
    const reasonCode = reasonRaw && typeof reasonRaw === "object"
      ? String(reasonRaw.code ?? reasonRaw.name ?? "")
      : String(reasonRaw ?? "");

    if (inRange(created, startMs, endMs)) {
      const b = period.get(pid) || { in: 0, out: 0, adj: 0 };
      if (type === "IN") b.in += qty;
      else if (type === "OUT") b.out += qty;
      if (reasonCode.toUpperCase() === "ADJUSTMENT") b.adj += qty;
      period.set(pid, b);
    }

    if (type === "OUT" && created != null && created >= usageStartMs && created < endMs) {
      usage.set(pid, (usage.get(pid) || 0) + qty);
    }
  }

  return products
    .map((p) => {
      const stock = num(p.currentStock);
      const reorder = p.reorderLevel != null ? num(p.reorderLevel) : null;
      const avgDaily = (usage.get(String(p.id)) || 0) / 30;
      const per = period.get(String(p.id)) || { in: 0, out: 0, adj: 0 };

      let status;
      if (stock <= 0) status = "OUT";
      else if (reorder != null) status = stock <= reorder ? "LOW" : "OK";
      else status = stock < 10 ? "LOW" : "OK";

      return {
        product_id: String(p.id),
        product_name: p.name || "",
        unit: p.unit || "",
        current_stock: stock,
        status,
        reorder_level: reorder,
        avg_daily_usage: avgDaily,
        stock_coverage_days: avgDaily > 0 ? Math.round((stock / avgDaily) * 10) / 10 : null,
        total_in: per.in,
        total_out: per.out,
        total_adjustments: per.adj,
      };
    })
    .sort((a, b) => (a.product_name < b.product_name ? -1 : a.product_name > b.product_name ? 1 : 0));
}

// ── PAYROLL REPORT ────────────────────────────────────────────────────
// Parity: salary_records by period_year/period_month; sums of
// gross/net/paid/balance; per-employee sorted by name.

export async function localPayrollReport(year, month) {
  const records = await fetchAll("salary_records");
  const rows = records.filter((r) => {
    const y = num(r.periodYear) || num(r.year);
    const m = num(r.periodMonth) || num(r.month);
    return y === year && m === month;
  });

  let totalGross = 0;
  let totalNet = 0;
  let totalPaid = 0;
  let totalOutstanding = 0;

  const perEmployee = rows.map((r) => {
    const gross = num(r.grossAmount) || num(r.basicSalary) + num(r.allowances);
    const net = num(r.netAmount) || num(r.netSalary);
    const paid = num(r.totalPaid);
    const balance = num(r.balance) || Math.max(net - paid, 0);
    totalGross += gross;
    totalNet += net;
    totalPaid += paid;
    totalOutstanding += balance;
    return {
      employee_id: String(r.employeeId ?? ""),
      employee_name: r.employeeName || "",
      gross_amount: gross,
      net_amount: net,
      total_paid: paid,
      balance,
      status: r.status,
    };
  });

  perEmployee.sort((a, b) => (a.employee_name < b.employee_name ? -1 : 1));

  return {
    total_gross: totalGross,
    total_net: totalNet,
    total_paid: totalPaid,
    total_outstanding: totalOutstanding,
    per_employee: perEmployee,
  };
}

// ── ATTENDANCE REPORT ─────────────────────────────────────────────────
// Parity: active employees; attendance status counts for the month;
// on_leave = approved leave days overlapping the month;
// total_working_days via contract working_days_per_week (fallback 5),
// counting days where weekday <= days_per_week - 1.

function workingDaysInMonth(year, month, daysPerWeek) {
  const weekdayLimit = (daysPerWeek || 5) - 1;
  const totalDays = new Date(year, month, 0).getDate();
  let count = 0;
  for (let day = 1; day <= totalDays; day++) {
    const jsDay = new Date(year, month - 1, day).getDay(); // 0=Sun
    const pyWeekday = (jsDay + 6) % 7; // 0=Mon..6=Sun, matches Python weekday()
    if (pyWeekday <= weekdayLimit) count += 1;
  }
  return count;
}

export async function localAttendanceReport(year, month) {
  const employees = await fetchAll("employees");
  const attendance = await fetchAll("attendance");
  const contracts = await fetchAll("employee_contracts");
  const leaves = await fetchAll("leave_requests");

  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;
  const totalDays = new Date(year, month, 0).getDate();
  const monthStart = `${monthPrefix}-01`;
  const monthEnd = `${monthPrefix}-${String(totalDays).padStart(2, "0")}`;

  const activeEmployees = employees
    .filter((e) => e.isActive !== false)
    .sort((a, b) => (a.name || "") < (b.name || "") ? -1 : 1);

  const empRecords = new Map();
  for (const rec of attendance) {
    const d = rec.date;
    if (typeof d !== "string" || !d.startsWith(monthPrefix)) continue;
    const key = String(rec.employeeId);
    if (!empRecords.has(key)) empRecords.set(key, []);
    empRecords.get(key).push(rec);
  }

  const contractMap = new Map();
  for (const c of contracts) {
    if (c.isActive === false) continue;
    contractMap.set(String(c.employeeId), c);
  }

  const leaveDays = new Map();
  for (const leave of leaves) {
    if (leave.status !== "APPROVED") continue;
    const start = leave.startDate > monthStart ? leave.startDate : monthStart;
    const end = leave.endDate < monthEnd ? leave.endDate : monthEnd;
    if (!start || !end || start > end) continue;
    const days =
      Math.floor((new Date(`${end}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000) + 1;
    const key = String(leave.employeeId);
    leaveDays.set(key, (leaveDays.get(key) || 0) + days);
  }

  const perEmployee = activeEmployees.map((emp) => {
    const recs = empRecords.get(String(emp.id)) || [];
    const contract = contractMap.get(String(emp.id));
    const count = (s) => recs.filter((r) => r.status === s).length;
    return {
      employee_id: String(emp.id),
      employee_name: emp.name || "",
      present: count("PRESENT"),
      absent: count("ABSENT"),
      late: count("LATE"),
      half_day: count("HALF_DAY"),
      on_leave: leaveDays.get(String(emp.id)) || 0,
      total_working_days: workingDaysInMonth(
        year,
        month,
        contract?.workingDaysPerWeek ?? 5
      ),
    };
  });

  return { year, month, per_employee: perEmployee };
}

// ── CASH POSITION REPORT ──────────────────────────────────────────────
// Parity: reports/queries.py cash_position_report, period mode
// (no pos_session_id filter). Sessions opened in range; payments/movements
// filtered by created_at/occurred_at in range; salary/expense cash out
// excludes payments already recorded as cash_movements. Local deviation:
// movement method null is treated as CASH (unsynced rows may lack method);
// expense_payments method null is also treated as CASH for the same reason.

export async function localCashPositionReport(startDate, endDate) {
  const [startMs, endMs] = rangeBounds(startDate, endDate);
  const inRange = (ms) => ms != null && ms >= startMs && ms < endMs;

  const [sessions, receipts, payments, movements, salaryPayments, expensePayments] = await Promise.all([
    fetchAll("pos_sessions"),
    fetchReceipts(),
    fetchAll("payments"),
    fetchAll("cash_movements"),
    fetchAll("salary_payments"),
    fetchAll("expense_payments"),
  ]);

  const receiptById = new Map(receipts.map((r) => [String(r.id), r]));
  const receiptStatusCash = new Set(["PAID", "CREDIT", "OPEN", "REFUNDED"]);

  const periodSessions = sessions.filter((s) => inRange(toMs(s.openedAt)));
  const openingCash = periodSessions.reduce((sum, s) => sum + num(s.openingCash), 0);
  const closedSessions = periodSessions.filter((s) => s.closedAt != null && s.closingCash != null);
  const closingCash = closedSessions.length
    ? closedSessions.reduce((sum, s) => sum + num(s.closingCash), 0)
    : null;

  let cashSales = 0;
  for (const p of payments) {
    if (String(p.method || "").toUpperCase() !== "CASH") continue;
    const receipt = receiptById.get(String(p.receiptId));
    if (!receipt || !receiptStatusCash.has(receipt.status)) continue;
    if (!inRange(toMs(p.createdAt))) continue;
    cashSales += num(p.amount);
  }

  const isCashMethod = (m) => {
    const method = m.method != null ? String(m.method).toUpperCase() : "CASH";
    return method === "CASH";
  };
  const movementTime = (m) => toMs(m.occurredAt) ?? toMs(m.createdAt);

  let cashInMovements = 0;
  let cashOutMovements = 0;
  const linkedSalaryPaymentIds = new Set();
  const linkedExpensePaymentIds = new Set();
  const outByCategory = new Map();

  for (const m of movements) {
    if (!isCashMethod(m)) continue;
    if (!inRange(movementTime(m))) continue;
    const amt = num(m.amount);
    const dir = String(m.direction || "").toUpperCase();
    if (dir === "IN") {
      cashInMovements += amt;
    } else {
      cashOutMovements += amt;
      const cat = m.category || "UNCATEGORIZED";
      const b = outByCategory.get(cat) || { category: cat, total: 0, count: 0 };
      b.total += amt;
      b.count += 1;
      outByCategory.set(cat, b);
    }
    if (m.salaryPaymentId) linkedSalaryPaymentIds.add(String(m.salaryPaymentId));
    if (m.expensePaymentId) linkedExpensePaymentIds.add(String(m.expensePaymentId));
  }

  let salaryCashOut = 0;
  for (const sp of salaryPayments) {
    if (String(sp.paymentMethod || "").toUpperCase() !== "CASH") continue;
    if (linkedSalaryPaymentIds.has(String(sp.id))) continue;
    if (!inRange(toMs(sp.paidAt))) continue;
    salaryCashOut += num(sp.amount);
  }

  let expenseCashOut = 0;
  for (const ep of expensePayments) {
    if (linkedExpensePaymentIds.has(String(ep.id))) continue;
    const method = ep.method != null && ep.method !== ""
      ? String(ep.method).toUpperCase()
      : "CASH";
    if (method !== "CASH") continue;
    if (!inRange(toMs(ep.paidAt))) continue;
    expenseCashOut += num(ep.amount);
  }

  const expectedCash = openingCash + cashSales + cashInMovements - cashOutMovements - salaryCashOut - expenseCashOut;
  const variance = closingCash != null ? closingCash - expectedCash : null;

  return {
    opening_cash: openingCash,
    cash_sales: cashSales,
    cash_in_movements: cashInMovements,
    cash_out_movements: cashOutMovements,
    salary_cash_out: salaryCashOut,
    expense_cash_out: expenseCashOut,
    expected_cash: expectedCash,
    closing_cash: closingCash,
    variance,
    out_by_category: [...outByCategory.values()].sort((a, b) => b.total - a.total),
  };
}

// ── SESSION CASH POSITIONS ────────────────────────────────────────────
// Per-session expected-vs-counted cash for cashier accountability.
// Mirrors localCashPositionReport but scoped to each pos_session:
// cash sales = CASH payments on the session's receipts; movements are
// attributed by pos_session_id; expense/salary cash-outs use
// pos_session_id when present, else paid_at inside the session window.
// Payments already recorded as cash_movements (expense_payment_id /
// salary_payment_id) are excluded to avoid double counting.
// Local deviations: expense_payments method null is treated as CASH
// (unsynced rows lack method); salary payments require explicit CASH,
// matching localCashPositionReport. Overlapping sessions can both claim
// a window-attributed payment — sessions are expected to be sequential.

export async function localSessionCashPositions(startDate, endDate) {
  const [startMs, endMs] = rangeBounds(startDate, endDate);
  const inRange = (ms) => ms != null && ms >= startMs && ms < endMs;

  const [sessions, receipts, payments, movements, salaryPayments, expensePayments] = await Promise.all([
    fetchAll("pos_sessions"),
    fetchReceipts(),
    fetchAll("payments"),
    fetchAll("cash_movements"),
    fetchAll("salary_payments"),
    fetchAll("expense_payments"),
  ]);

  const receiptById = new Map(receipts.map((r) => [String(r.id), r]));
  const receiptStatusCash = new Set(RECEIPT_CASH_STATUSES);
  const isCashMovement = (m) => {
    const method = m.method != null ? String(m.method).toUpperCase() : "CASH";
    return method === "CASH";
  };

  // Payments already represented as cash_movements — exclude from direct sums.
  const linkedExpensePaymentIds = new Set();
  const linkedSalaryPaymentIds = new Set();
  for (const m of movements) {
    if (m.expensePaymentId) linkedExpensePaymentIds.add(String(m.expensePaymentId));
    if (m.salaryPaymentId) linkedSalaryPaymentIds.add(String(m.salaryPaymentId));
  }

  const periodSessions = sessions
    .filter((s) => inRange(toMs(s.openedAt)))
    .sort((a, b) => toMs(b.openedAt) - toMs(a.openedAt));

  const now = Date.now();
  // Precompute each session's cash window once — reused for attribution
  // and for detecting payments that fall outside every session.
  const sessionWindows = periodSessions.map((s) => {
    const openedMs = toMs(s.openedAt);
    const closedMs = toMs(s.closedAt);
    return {
      sid: String(s.id),
      openedMs,
      closedMs,
      windowEnd: closedMs ?? now,
    };
  });

  const results = [];

  for (const s of periodSessions) {
    const sid = String(s.id);
    const win = sessionWindows.find((w) => w.sid === sid);
    const openedMs = win.openedMs;
    const closedMs = win.closedMs;
    const windowEnd = win.windowEnd;

    let cashSales = 0;
    for (const p of payments) {
      if (String(p.method || "").toUpperCase() !== "CASH") continue;
      const receipt = receiptById.get(String(p.receiptId));
      if (!receipt || String(receipt.sessionId) !== sid) continue;
      if (!receiptStatusCash.has(receipt.status)) continue;
      cashSales += num(p.amount);
    }

    let cashIn = 0;
    let cashOut = 0;
    for (const m of movements) {
      if (String(m.posSessionId) !== sid) continue;
      if (!isCashMovement(m)) continue;
      const amt = num(m.amount);
      if (String(m.direction || "").toUpperCase() === "IN") cashIn += amt;
      else cashOut += amt;
    }

    let expenseCashOut = 0;
    for (const ep of expensePayments) {
      if (linkedExpensePaymentIds.has(String(ep.id))) continue;
      const method = ep.method != null && ep.method !== ""
        ? String(ep.method).toUpperCase()
        : "CASH";
      if (method !== "CASH") continue;
      const paidMs = toMs(ep.paidAt);
      // pos_session_id is authoritative when it matches, but fall back to
      // the session time window — the stored id can reference a session
      // outside this period or a stale client id, which would otherwise
      // drop the payment entirely.
      const attributed = String(ep.posSessionId) === sid
        || (paidMs != null && paidMs >= openedMs && paidMs < windowEnd);
      if (attributed) expenseCashOut += num(ep.amount);
    }

    let salaryCashOut = 0;
    for (const sp of salaryPayments) {
      if (linkedSalaryPaymentIds.has(String(sp.id))) continue;
      if (String(sp.paymentMethod || "").toUpperCase() !== "CASH") continue;
      const paidMs = toMs(sp.paidAt);
      if (paidMs == null || paidMs < openedMs || paidMs >= windowEnd) continue;
      salaryCashOut += num(sp.amount);
    }

    const openingCash = num(s.openingCash);
    const closingCash = s.closingCash != null ? num(s.closingCash) : null;
    const expectedCash = openingCash + cashSales + cashIn - cashOut - expenseCashOut - salaryCashOut;
    const variance = closingCash != null ? closingCash - expectedCash : null;

    results.push({
      id: sid,
      employee_id: s.employeeId ?? null,
      employee_name: s.employeeName ?? null,
      is_active: Boolean(s.isActive) && closedMs == null,
      opened_at: openedMs,
      closed_at: closedMs,
      opening_cash: openingCash,
      cash_sales: cashSales,
      cash_in_movements: cashIn,
      cash_out_movements: cashOut,
      expense_cash_out: expenseCashOut,
      salary_cash_out: salaryCashOut,
      expected_cash: expectedCash,
      closing_cash: closingCash,
      variance,
    });
  }

  // CASH expense/salary payments inside the period range that no listed
  // session claims (paid outside every session window, or tagged to a
  // session outside this period). Surfaced so the tab reconciles with
  // the period Cash Position report instead of silently dropping them.
  const inPeriodRange = (ms) => ms != null && ms >= startMs && ms < endMs;
  const matchesAnySession = (paidMs, posSessionId) =>
    sessionWindows.some((w) =>
      String(posSessionId) === w.sid
      || (paidMs != null && paidMs >= w.openedMs && paidMs < w.windowEnd)
    );

  let unattributedExpenseCash = 0;
  for (const ep of expensePayments) {
    if (linkedExpensePaymentIds.has(String(ep.id))) continue;
    const method = ep.method != null && ep.method !== ""
      ? String(ep.method).toUpperCase()
      : "CASH";
    if (method !== "CASH") continue;
    const paidMs = toMs(ep.paidAt);
    if (!inPeriodRange(paidMs)) continue;
    if (matchesAnySession(paidMs, ep.posSessionId)) continue;
    unattributedExpenseCash += num(ep.amount);
  }

  let unattributedSalaryCash = 0;
  for (const sp of salaryPayments) {
    if (linkedSalaryPaymentIds.has(String(sp.id))) continue;
    if (String(sp.paymentMethod || "").toUpperCase() !== "CASH") continue;
    const paidMs = toMs(sp.paidAt);
    if (!inPeriodRange(paidMs)) continue;
    if (matchesAnySession(paidMs, null)) continue;
    unattributedSalaryCash += num(sp.amount);
  }

  const closed = results.filter((r) => r.variance != null);
  const summary = {
    session_count: results.length,
    closed_count: closed.length,
    open_count: results.length - closed.length,
    total_expected: results.reduce((a, r) => a + r.expected_cash, 0),
    total_counted: closed.reduce((a, r) => a + (r.closing_cash || 0), 0),
    total_variance: closed.reduce((a, r) => a + r.variance, 0),
    short_count: closed.filter((r) => r.variance < -0.005).length,
    unattributed_expense_cash: unattributedExpenseCash,
    unattributed_salary_cash: unattributedSalaryCash,
  };

  return { sessions: results, summary };
}

// ── CREDIT EXPOSURE REPORT ────────────────────────────────────────────
// Parity: credit_accounts is_settled=false ordered by due_date;
// receipt_number via receipt join; is_overdue = due_date < today.

export async function localCreditExposure() {
  const accounts = await fetchAll("credit_accounts");
  const receipts = await fetchReceipts();
  const receiptById = new Map(receipts.map((r) => [String(r.id), r]));

  const today = dayKey(Date.now());
  const open = accounts.filter((a) => !a.isSettled);

  let totalCredit = 0;
  let overdueCount = 0;
  let overdueAmount = 0;

  const items = open.map((a) => {
    const amount = num(a.creditAmount);
    const dueDate = a.dueDate || null;
    const isOverdue = dueDate != null && dueDate < today;
    totalCredit += amount;
    if (isOverdue) {
      overdueCount += 1;
      overdueAmount += amount;
    }
    const receipt = a.receiptId ? receiptById.get(String(a.receiptId)) : null;
    return {
      receipt_number: receipt?.receiptNumber || "",
      customer_name: a.customerName || "",
      customer_phone: a.customerPhone || null,
      credit_amount: amount,
      due_date: dueDate,
      is_overdue: isOverdue,
    };
  });

  items.sort((a, b) => {
    if (a.due_date == null && b.due_date == null) return 0;
    if (a.due_date == null) return 1;
    if (b.due_date == null) return -1;
    return a.due_date < b.due_date ? -1 : 1;
  });

  return {
    total_credit: totalCredit,
    overdue_count: overdueCount,
    overdue_amount: overdueAmount,
    accounts: items,
  };
}
