// services/financeService.js

import { database } from "../database";
import { Q } from "@nozbe/watermelondb";
import { restRequest } from "../lib/graphql";

const API_ENV = process.env.EXPO_PUBLIC_API_ENV ?? "production";
const IS_LOCAL = API_ENV === "local";

const BASE_HOST = IS_LOCAL
  ? "172.22.236.69:8000"
  : "api.bizzman.hoppers.ink";

const PROTOCOL = IS_LOCAL ? "http" : "https";
const BASE_URL = `${PROTOCOL}://${BASE_HOST}`;

export class FinancePermissionError extends Error {
  constructor(message = "You do not have permission to view finance reports.") {
    super(message);
    this.name = "FinancePermissionError";
    this.status = 403;
  }
}

// ============================================================================
// 1. API CALLS
// ============================================================================

export async function fetchPnLFromApi(startDate, endDate) {
  const url = `${BASE_URL}/finance/pnl/?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`;

  const response = await restRequest(url, { method: "GET" });

  if (response.status === 403) {
    throw new FinancePermissionError();
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch P&L: ${response.status}`);
  }

  const data = await response.json();
  return {
    revenue: Number(data.revenue ?? 0),
    cogs: Number(data.cogs ?? 0),
    expenses: Number(data.expenses ?? 0),
    net_income: Number(data.net_income ?? 0),
    period_start: startDate,
    period_end: endDate,
  };
}

export async function fetchBalanceFromApi(asOfDate) {
  const url = `${BASE_URL}/finance/balance/?as_of=${encodeURIComponent(asOfDate)}`;

  const response = await restRequest(url, { method: "GET" });

  if (response.status === 403) {
    throw new FinancePermissionError();
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch Balance: ${response.status}`);
  }

  const data = await response.json();
  return {
    as_of: asOfDate,
    assets: typeof data.assets === "object" ? data.assets : {},
    liabilities: typeof data.liabilities === "object" ? data.liabilities : {},
    equity: Number(data.equity ?? 0),
  };
}

export async function fetchAgingFromApi() {
  const url = `${BASE_URL}/finance/aging/`;

  const response = await restRequest(url, { method: "GET" });

  if (response.status === 403) {
    throw new FinancePermissionError();
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch Aging: ${response.status}`);
  }

  const data = await response.json();
  return {
    timestamp: new Date().toISOString(),
    credits: data.credits ?? data.receivables ?? data,
    payables: data.payables ?? data.suppliers ?? {},
  };
}

// ============================================================================
// 2. WATERMELONDB LOCAL CACHING
// ============================================================================

export async function saveFinanceCache({ pnl, balance, aging, startDate, endDate, asOfDate }) {
  await database.write(async () => {
    // 1. Cache PnL
    if (pnl) {
      const pnlCollection = database.get("pnls");
      const existingPnLs = await pnlCollection
        .query(
          Q.where("period_start", startDate),
          Q.where("period_end", endDate)
        )
        .fetch();

      if (existingPnLs.length > 0) {
        await existingPnLs[0].update((record) => {
          record.revenue = pnl.revenue;
          record.cogs = pnl.cogs;
          record.expenses = pnl.expenses;
          record.netIncome = pnl.net_income;
        });
      } else {
        await pnlCollection.create((record) => {
          record.periodStartStr = startDate;
          record.periodEndStr = endDate;
          record.revenue = pnl.revenue;
          record.cogs = pnl.cogs;
          record.expenses = pnl.expenses;
          record.netIncome = pnl.net_income;
        });
      }
    }

    // 2. Cache Balance
    if (balance) {
      const balanceCollection = database.get("balances");
      const existingBalances = await balanceCollection
        .query(Q.where("as_of", asOfDate))
        .fetch();

      const assetsStr = JSON.stringify(balance.assets || {});
      const liabilitiesStr = JSON.stringify(balance.liabilities || {});

      if (existingBalances.length > 0) {
        await existingBalances[0].update((record) => {
          record.assets = assetsStr;
          record.liabilities = liabilitiesStr;
          record.equity = balance.equity;
        });
      } else {
        await balanceCollection.create((record) => {
          record.asOfStr = asOfDate;
          record.assets = assetsStr;
          record.liabilities = liabilitiesStr;
          record.equity = balance.equity;
        });
      }
    }

    // 3. Cache Aging
    if (aging) {
      const agingCollection = database.get("agings");
      const creditsStr = JSON.stringify(aging.credits || {});
      const payablesStr = JSON.stringify(aging.payables || {});
      const nowStr = new Date().toISOString();

      const existingAgings = await agingCollection.query().fetch();
      if (existingAgings.length > 0) {
        await existingAgings[0].update((record) => {
          record.timestampStr = nowStr;
          record.credits = creditsStr;
          record.payables = payablesStr;
        });
      } else {
        await agingCollection.create((record) => {
          record.timestampStr = nowStr;
          record.credits = creditsStr;
          record.payables = payablesStr;
        });
      }
    }
  });
}

export async function getCachedFinanceData(startDate, endDate, asOfDate) {
  try {
    // 1. Query PnL
    const pnlCollection = database.get("pnls");
    const pnlMatches = await pnlCollection
      .query(
        Q.where("period_start", startDate),
        Q.where("period_end", endDate)
      )
      .fetch();

    let pnl = null;
    if (pnlMatches.length > 0) {
      const row = pnlMatches[0];
      pnl = {
        revenue: row.revenue,
        cogs: row.cogs,
        expenses: row.expenses,
        net_income: row.netIncome,
        period_start: row.periodStartStr,
        period_end: row.periodEndStr,
      };
    }

    // 2. Query Balance
    const balanceCollection = database.get("balances");
    const balanceMatches = await balanceCollection
      .query(Q.where("as_of", asOfDate))
      .fetch();

    let balance = null;
    if (balanceMatches.length > 0) {
      const row = balanceMatches[0];
      balance = {
        as_of: row.asOfStr,
        assets: row.assets ? JSON.parse(row.assets) : {},
        liabilities: row.liabilities ? JSON.parse(row.liabilities) : {},
        equity: row.equity,
      };
    }

    // 3. Query Aging
    const agingCollection = database.get("agings");
    const agings = await agingCollection.query().fetch();

    let aging = null;
    if (agings.length > 0) {
      const row = agings[0];
      aging = {
        timestamp: row.timestampStr,
        credits: row.credits ? JSON.parse(row.credits) : {},
        payables: row.payables ? JSON.parse(row.payables) : {},
      };
    }

    return { pnl, balance, aging };
  } catch (err) {
    console.error("Error reading cached finance data:", err);
    return { pnl: null, balance: null, aging: null };
  }
}

// ============================================================================
// 4. OFFLINE CASH POSITION (active POS session)
// ============================================================================

export async function calculateLocalCashPosition(sessionId = null) {
  try {
    // Resolve session: explicit id, else the active local session
    let session = null;
    if (sessionId) {
      const rows = await database.get("pos_sessions").query().fetch();
      session = rows.find((r) => String(r.id) === String(sessionId)) || null;
    } else {
      const rows = await database.get("pos_sessions")
        .query(Q.where("is_active", true))
        .fetch();
      session = rows.find((r) => !r.closedAt) || rows[0] || null;
    }
    if (!session) return null;

    const sid = String(session.id);
    const openingCash = Number(session.openingCash ?? 0);

    // Cash payments on receipts belonging to this session
    const receipts = await database.get("receipts").query().fetch();
    const sessionReceipts = receipts.filter((r) => String(r.sessionId) === sid);
    const receiptIds = new Set(sessionReceipts.map((r) => String(r.id)));

    const payments = await database.get("payments").query().fetch();
    let cashIn = 0;
    for (const p of payments) {
      if (String(p.method).toUpperCase() !== "CASH") continue;
      if (!receiptIds.has(String(p.receiptId))) continue;
      cashIn += Number(p.amount ?? 0);
    }

    // Cash movements tagged to this session
    let movementsIn = 0;
    let movementsOut = 0;
    try {
      const movements = await database.get("cash_movements").query().fetch();
      for (const m of movements) {
        if (String(m.posSessionId) !== sid) continue;
        const amt = Number(m.amount ?? 0);
        if (String(m.direction).toUpperCase() === "IN") movementsIn += amt;
        else movementsOut += amt;
      }
    } catch {}

    // Cash expense payments tagged to this session
    let expenseCashOut = 0;
    try {
      const expensePayments = await database.get("expense_payments").query().fetch();
      for (const ep of expensePayments) {
        if (String(ep.posSessionId) !== sid) continue;
        if (String(ep.method || "CASH").toUpperCase() !== "CASH") continue;
        expenseCashOut += Number(ep.amount ?? 0);
      }
    } catch {}

    // Salary payments are not session-tagged locally; skip for session view.

    const expectedCash =
      openingCash + cashIn + movementsIn - movementsOut - expenseCashOut;

    return {
      session_id: sid,
      opening_cash: openingCash,
      cash_sales: cashIn,
      cash_movements_in: movementsIn,
      cash_movements_out: movementsOut,
      cash_expenses: expenseCashOut,
      expected_cash: expectedCash,
      is_offline_estimate: true,
    };
  } catch (err) {
    console.error("Local cash position calculation failed:", err);
    return null;
  }
}

const toMsLocal = (v) => {
  if (v == null) return null;
  if (v instanceof Date) return v.getTime();
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const numLocal = (v) => Number(v ?? 0) || 0;

const dayKeyLocal = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// ============================================================================
// 3. LOCAL CALCULATION FROM WATERMELONDB (PRIMARY PATH)
// Revenue mirrors the sales report: receipts PAID+CREDIT by submitted_at.
// COGS uses product cost_per_unit / menu recipe_cost on sold items.
// Balance/aging use credit_accounts, expenses, cash_movements, salary_payments.
// ============================================================================

export async function calculateLocalFinanceData(startDate, endDate) {
  try {
    const startMs = new Date(`${startDate}T00:00:00`).getTime();
    const endMs = new Date(`${endDate}T00:00:00`).getTime() + 24 * 60 * 60 * 1000;
    const inRange = (ms) => ms != null && ms >= startMs && ms < endMs;

    const [receipts, orders, orderItems, expenses, products, menuItems, movements, salaryPayments, creditAccounts, payments] =
      await Promise.all([
        database.get("receipts").query().fetch(),
        database.get("orders").query().fetch(),
        database.get("order_items").query().fetch(),
        database.get("expenses").query().fetch(),
        database.get("products").query().fetch(),
        database.get("menu_items").query().fetch(),
        database.get("cash_movements").query().fetch(),
        database.get("salary_payments").query().fetch(),
        database.get("credit_accounts").query().fetch(),
        database.get("payments").query().fetch(),
      ]);

    const productById = new Map(products.map((p) => [String(p.id), p]));
    const menuById = new Map(menuItems.map((m) => [String(m.id), m]));
    const orderById = new Map(orders.map((o) => [String(o.id), o]));
    const receiptById = new Map(receipts.map((r) => [String(r.id), r]));

    // ── P&L ──────────────────────────────────────────────────────────
    let revenue = 0;
    let cogs = 0;
    const saleReceiptIds = new Set();

    for (const r of receipts) {
      if (!["PAID", "CREDIT"].includes(r.status)) continue;
      const submitted = toMsLocal(r.submittedAt);
      if (!inRange(submitted)) continue;
      revenue += numLocal(r.total);
      saleReceiptIds.add(String(r.id));
    }

    for (const item of orderItems) {
      const order = orderById.get(String(item.orderId));
      if (!order) continue;
      const receipt = receiptById.get(String(order.receiptId));
      if (!receipt || !saleReceiptIds.has(String(receipt.id))) continue;

      const qty = numLocal(item.quantity);
      let unitCost = 0;
      if (item.productId != null && String(item.productId) !== "0") {
        unitCost = numLocal(productById.get(String(item.productId))?.costPerUnit);
      } else if (item.menuItemId != null) {
        unitCost = numLocal(menuById.get(String(item.menuItemId))?.recipeCost);
      }
      cogs += qty * unitCost;
    }

    let expensesTotal = 0;
    for (const e of expenses) {
      const created = toMsLocal(e.createdAt);
      if (inRange(created)) expensesTotal += numLocal(e.totalPrice);
    }

    const netIncome = revenue - cogs - expensesTotal;

    const pnl = {
      revenue,
      cogs,
      expenses: expensesTotal,
      net_income: netIncome,
      period_start: startDate,
      period_end: endDate,
    };

    // ── Balance sheet (as of endDate) ────────────────────────────────
    const now = Date.now();
    const DAY = 86400000;

    // Cash: all-time CASH receipts payments + cash movements IN/OUT
    // - salary cash payments not already recorded as movements.
    const receiptStatusCash = new Set(["PAID", "CREDIT", "OPEN", "REFUNDED"]);
    let cashSales = 0;
    for (const p of payments) {
      if (String(p.method).toUpperCase() !== "CASH") continue;
      const receipt = receiptById.get(String(p.receiptId));
      if (!receipt || !receiptStatusCash.has(receipt.status)) continue;
      cashSales += numLocal(p.amount);
    }

    let movementsIn = 0;
    let movementsOut = 0;
    const linkedSalaryPaymentIds = new Set();
    for (const m of movements) {
      const method = m.method != null ? String(m.method).toUpperCase() : "CASH";
      if (method !== "CASH") continue;
      const amt = numLocal(m.amount);
      if (String(m.direction).toUpperCase() === "IN") movementsIn += amt;
      else movementsOut += amt;
      if (m.salaryPaymentId) linkedSalaryPaymentIds.add(String(m.salaryPaymentId));
    }

    let salaryCashOut = 0;
    for (const sp of salaryPayments) {
      if (String(sp.paymentMethod || "").toUpperCase() !== "CASH") continue;
      if (linkedSalaryPaymentIds.has(String(sp.id))) continue;
      salaryCashOut += numLocal(sp.amount);
    }

    const cash = cashSales + movementsIn - movementsOut - salaryCashOut;

    let inventoryVal = 0;
    for (const p of products) {
      const stock = numLocal(p.currentStock);
      const cost = numLocal(p.costPerUnit);
      if (stock > 0 && cost > 0) inventoryVal += stock * cost;
    }

    let accountsReceivable = 0;
    for (const a of creditAccounts) {
      if (!a.isSettled) accountsReceivable += numLocal(a.creditAmount);
    }

    let accountsPayable = 0;
    for (const e of expenses) {
      accountsPayable += numLocal(e.balance);
    }

    const balance = {
      as_of: endDate,
      assets: {
        cash,
        inventory: inventoryVal,
        accounts_receivable: accountsReceivable,
      },
      liabilities: {
        accounts_payable: accountsPayable,
      },
      equity: cash + inventoryVal + accountsReceivable - accountsPayable,
    };

    // ── Aging ────────────────────────────────────────────────────────
    const todayKey = dayKeyLocal(now);
    const bucketFor = (days) =>
      days <= 0 ? "current" : days <= 7 ? "days_1_7" : days <= 30 ? "days_8_30" : "days_30_plus";

    const agingCredits = { current: 0, days_1_7: 0, days_8_30: 0, days_30_plus: 0 };
    for (const a of creditAccounts) {
      if (a.isSettled) continue;
      const amount = numLocal(a.creditAmount);
      let days = 0;
      if (a.dueDate) {
        days = Math.floor((new Date(`${todayKey}T00:00:00`) - new Date(`${a.dueDate}T00:00:00`)) / DAY);
      }
      agingCredits[bucketFor(days)] += amount;
    }

    const agingPayables = { current: 0, days_1_7: 0, days_8_30: 0, days_30_plus: 0 };
    for (const e of expenses) {
      const bal = numLocal(e.balance);
      if (bal <= 0) continue;
      const created = toMsLocal(e.createdAt) || now;
      const days = Math.floor((now - created) / DAY);
      agingPayables[bucketFor(days)] += bal;
    }

    const aging = {
      timestamp: new Date().toISOString(),
      credits: agingCredits,
      payables: agingPayables,
    };

    return { pnl, balance, aging };
  } catch (err) {
    console.error("Local calculation failed:", err);
    return {
      pnl: { revenue: 0, cogs: 0, expenses: 0, net_income: 0, period_start: startDate, period_end: endDate },
      balance: { as_of: endDate, assets: {}, liabilities: {}, equity: 0 },
      aging: { timestamp: new Date().toISOString(), credits: {}, payables: {} },
    };
  }
}
