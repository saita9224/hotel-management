// services/financeService.js

import { database } from "../database";

// ============================================================================
// LOCAL CALCULATION FROM WATERMELONDB (PRIMARY PATH)
// Revenue mirrors the sales report: receipts PAID+CREDIT by submitted_at.
// COGS uses product cost_per_unit / menu recipe_cost on sold items.
// Balance/aging use credit_accounts, expenses, cash_movements, salary_payments.
// ============================================================================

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

    const [receipts, orders, orderItems, expenses, products, menuItems, menuItemIngredients, movements, salaryPayments, creditAccounts, payments, stockMovements, stockMovementReasons, mutationQueue] =
      await Promise.all([
        database.get("receipts").query().fetch(),
        database.get("orders").query().fetch(),
        database.get("order_items").query().fetch(),
        database.get("expenses").query().fetch(),
        database.get("products").query().fetch(),
        database.get("menu_items").query().fetch(),
        database.get("menu_item_ingredients").query().fetch(),
        database.get("cash_movements").query().fetch(),
        database.get("salary_payments").query().fetch(),
        database.get("credit_accounts").query().fetch(),
        database.get("payments").query().fetch(),
        database.get("stock_movements").query().fetch(),
        database.get("stock_movement_reasons").query().fetch(),
        database.get("mutation_queue").query().fetch(),
      ]);

    const productById = new Map(products.map((p) => [String(p.id), p]));
    const menuById = new Map(menuItems.map((m) => [String(m.id), m]));
    const orderById = new Map(orders.map((o) => [String(o.id), o]));
    const receiptById = new Map(receipts.map((r) => [String(r.id), r]));
    const ingredientsByMenuId = new Map();
    for (const ing of menuItemIngredients) {
      const key = String(ing.itemId);
      if (!ingredientsByMenuId.has(key)) ingredientsByMenuId.set(key, []);
      ingredientsByMenuId.get(key).push(ing);
    }

    // ── P&L ──────────────────────────────────────────────────────────
    let revenue = 0;
    let cogs = 0;
    const saleReceipts = [];

    for (const r of receipts) {
      if (!["PAID", "CREDIT"].includes(r.status)) continue;
      const submitted = toMsLocal(r.submittedAt);
      if (!inRange(submitted)) continue;
      revenue += numLocal(r.total);
      saleReceipts.push(r);
    }

    // COGS: prefer the stored receipt.cogs (frozen at submit time by the
    // backend, covers recipes/BOM/manual items correctly). Fall back to
    // item-level recompute only for receipts synced before cogs existed.
    const needsRecompute = new Set();
    for (const r of saleReceipts) {
      if (r.cogs != null) {
        cogs += numLocal(r.cogs);
      } else {
        needsRecompute.add(String(r.id));
      }
    }

    if (needsRecompute.size > 0) {
      for (const item of orderItems) {
        const order = orderById.get(String(item.orderId));
        if (!order) continue;
        const receipt = receiptById.get(String(order.receiptId));
        if (!receipt || !needsRecompute.has(String(receipt.id))) continue;

        const qty = numLocal(item.quantity);
        // Best-effort fallback only — receipts with stored cogs skip this.
        // Cannot replicate backend COGS for manual menu items (stock_reason
        // BOM consumption); menu_item_id takes precedence because order items
        // routinely carry both IDs (product_id = menu item's linked product).
        const hasMenu = item.menuItemId != null
          && String(item.menuItemId) !== "0"
          && String(item.menuItemId) !== "";
        const hasProduct = item.productId != null
          && String(item.productId) !== "0"
          && String(item.productId) !== "";
        let unitCost = 0;
        if (hasMenu) {
          const ings = ingredientsByMenuId.get(String(item.menuItemId)) || [];
          if (ings.length > 0) {
            unitCost = ings.reduce(
              (sum, ing) => sum + numLocal(ing.quantity) * numLocal(productById.get(String(ing.productId))?.costPerUnit),
              0
            );
          }
          if (!unitCost) {
            unitCost = numLocal(menuById.get(String(item.menuItemId))?.recipeCost);
          }
          if (!unitCost && hasProduct) {
            unitCost = numLocal(productById.get(String(item.productId))?.costPerUnit);
          }
        } else if (hasProduct) {
          unitCost = numLocal(productById.get(String(item.productId))?.costPerUnit);
        }
        cogs += qty * unitCost;
      }
    }

    let expensesTotal = 0;
    let inventoryPurchases = 0;
    for (const e of expenses) {
      const created = toMsLocal(e.createdAt);
      if (!inRange(created)) continue;
      // Stock purchases (product-linked expenses) are inventory, not P&L
      // expenses — their cost reaches the P&L through COGS as items sell.
      const pid = e.productId != null ? String(e.productId) : "";
      if (pid !== "" && pid !== "0") {
        inventoryPurchases += numLocal(e.totalPrice);
        continue;
      }
      expensesTotal += numLocal(e.totalPrice);
    }

    let payrollTotal = 0;
    for (const sp of salaryPayments) {
      const ms = toMsLocal(sp.paidAt) ?? toMsLocal(sp.createdAt);
      if (inRange(ms)) payrollTotal += numLocal(sp.amount);
    }

    // ── Inventory loss ──────────────────────────────────────────────
    // OUT stock movements that are neither sale-related (already expensed
    // via receipt.cogs) nor requiresExpense (already captured as an expense
    // record). Valued at product cost_per_unit.
    const reasonByCode = new Map(
      stockMovementReasons.map((r) => [String(r.code), r])
    );
    const productCostById = new Map(
      products.map((p) => [String(p.id), numLocal(p.costPerUnit)])
    );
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
    const isLossReason = (reasonCode) => {
      if (reasonCode == null || reasonCode === "") return true;
      const reason = reasonByCode.get(String(reasonCode));
      if (!reason) return true;
      if (reason.isSaleRelated) return false;
      if (reason.requiresExpense) return false;
      return true;
    };

    let inventoryLoss = 0;
    let uncostedLossQuantity = 0;
    for (const m of stockMovements) {
      if (String(m.movementType).toUpperCase() !== "OUT") continue;
      const ms = toMsLocal(m.occurredAt) ?? toMsLocal(m.createdAt);
      if (!inRange(ms)) continue;
      if (!isLossReason(m.reason)) continue;
      const product = productById.get(String(m.productId));
      const qty = numLocal(m.quantity) * packagingFactorFor(product, m.packaging);
      const unitCost = productCostById.get(String(m.productId)) || 0;
      if (unitCost <= 0 && qty > 0) uncostedLossQuantity += qty;
      inventoryLoss += qty * unitCost;
    }

    // Pending offline REMOVE_STOCK mutations have no stock_movements row
    // until the server delta arrives — count them so offline P&L isn't
    // understated (mirrors localReportsService stock health logic).
    for (const q of mutationQueue) {
      if (q.status !== "PENDING" && q.status !== "FAILED") continue;
      if (q.mutationType !== "REMOVE_STOCK") continue;
      let payload;
      try { payload = JSON.parse(q.payload); } catch { continue; }
      const ms = toMsLocal(q.createdAt);
      if (!inRange(ms)) continue;
      if (!isLossReason(payload.reason)) continue;
      const pid = payload.product_id != null ? String(payload.product_id) : null;
      const product = productById.get(pid);
      const qty = numLocal(payload.quantity) * packagingFactorFor(product, payload.packaging);
      const unitCost = productCostById.get(pid) || 0;
      if (unitCost <= 0 && qty > 0) uncostedLossQuantity += qty;
      inventoryLoss += qty * unitCost;
    }

    const grossProfit = revenue - cogs;
    const grossProfitAfterLosses = grossProfit - inventoryLoss;
    const netIncome = grossProfitAfterLosses - expensesTotal - payrollTotal;

    const pnl = {
      revenue,
      net_revenue: revenue,
      cogs,
      sales_cogs: cogs,
      refund_cogs: 0,
      gross_profit: grossProfit,
      gross_margin_percent: revenue > 0 ? (grossProfit / revenue) * 100 : 0,
      expenses: expensesTotal,
      inventory_loss: inventoryLoss,
      gross_profit_after_losses: grossProfitAfterLosses,
      inventory_purchases: inventoryPurchases,
      payroll_total: payrollTotal,
      net_income: netIncome,
      warnings: {
        receipts_with_zero_cogs: 0,
        uncosted_revenue: 0,
        uncosted_loss_quantity: uncostedLossQuantity,
      },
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
