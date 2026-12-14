// services/reportsService.js

import { graphqlRequest } from "../lib/graphql";


// ======================================================
// NORMALIZERS
// ======================================================

const normalizeSalesSummary = (d) => ({
  total_revenue:   Number(d.totalRevenue ?? 0),
  order_count:     d.orderCount ?? 0,
  avg_order_value: Number(d.avgOrderValue ?? 0),
  refund_total:    Number(d.refundTotal ?? 0),
  credit_total:    Number(d.creditTotal ?? 0),
  net_revenue:     Number(d.netRevenue ?? 0),
  payment_breakdown: (d.paymentBreakdown ?? []).map((p) => ({
    method: p.method,
    total:  Number(p.total ?? 0),
    count:  p.count ?? 0,
  })),
  daily_breakdown: (d.dailyBreakdown ?? []).map((day) => ({
    date:            day.date,
    revenue:         Number(day.revenue ?? 0),
    order_count:     day.orderCount ?? 0,
    avg_order_value: Number(day.avgOrderValue ?? 0),
  })),
});

const normalizeProductPerformance = (p) => ({
  product_id:   p.productId,
  product_name: p.productName,
  units_sold:   Number(p.unitsSold ?? 0),
  revenue:      Number(p.revenue ?? 0),
  order_count:  p.orderCount ?? 0,
});

const normalizeExpenseSummary = (d) => ({
  total_expenses:    Number(d.totalExpenses ?? 0),
  total_paid:        Number(d.totalPaid ?? 0),
  total_outstanding: Number(d.totalOutstanding ?? 0),
  daily_breakdown: (d.dailyBreakdown ?? []).map((day) => ({
    date:        day.date,
    total_spent: Number(day.totalSpent ?? 0),
    item_count:  day.itemCount ?? 0,
  })),
  supplier_breakdown: (d.supplierBreakdown ?? []).map((s) => ({
    supplier_name: s.supplierName,
    total_spent:   Number(s.totalSpent ?? 0),
    item_count:    s.itemCount ?? 0,
  })),
});

const normalizeStockHealth = (p) => ({
  product_id:          p.productId,
  product_name:        p.productName,
  unit:                p.unit,
  current_stock:       Number(p.currentStock ?? 0),
  status:              p.status,
  reorder_level:       p.reorderLevel != null ? Number(p.reorderLevel) : null,
  avg_daily_usage:     p.avgDailyUsage != null ? Number(p.avgDailyUsage) : 0,
  stock_coverage_days: p.stockCoverageDays != null ? Number(p.stockCoverageDays) : null,
  total_in:            Number(p.totalIn ?? 0),
  total_out:           Number(p.totalOut ?? 0),
  total_adjustments:   Number(p.totalAdjustments ?? 0),
});

const normalizePayrollSummary = (d) => ({
  total_gross:       Number(d.totalGross ?? 0),
  total_net:         Number(d.totalNet ?? 0),
  total_paid:        Number(d.totalPaid ?? 0),
  total_outstanding: Number(d.totalOutstanding ?? 0),
  per_employee: (d.perEmployee ?? []).map((e) => ({
    employee_id:   e.employeeId,
    employee_name: e.employeeName,
    gross_amount:  Number(e.grossAmount ?? 0),
    net_amount:    Number(e.netAmount ?? 0),
    total_paid:    Number(e.totalPaid ?? 0),
    balance:       Number(e.balance ?? 0),
    status:        e.status,
  })),
});

const normalizeAttendanceReport = (d) => ({
  year:  d.year,
  month: d.month,
  per_employee: (d.perEmployee ?? []).map((e) => ({
    employee_id:        e.employeeId,
    employee_name:      e.employeeName,
    present:            e.present ?? 0,
    absent:             e.absent ?? 0,
    late:               e.late ?? 0,
    half_day:           e.halfDay ?? 0,
    on_leave:           e.onLeave ?? 0,
    total_working_days: e.totalWorkingDays ?? 0,
  })),
});

const normalizeCreditExposure = (d) => ({
  total_credit:   Number(d.totalCredit ?? 0),
  overdue_count:  d.overdueCount ?? 0,
  overdue_amount: Number(d.overdueAmount ?? 0),
  accounts: (d.accounts ?? []).map((a) => ({
    receipt_number: a.receiptNumber,
    customer_name:  a.customerName,
    customer_phone: a.customerPhone ?? null,
    credit_amount:  Number(a.creditAmount ?? 0),
    due_date:       a.dueDate,
    is_overdue:     a.isOverdue,
  })),
});

const normalizeProfitLossReport = (d) => {
  const warnings = d.warnings ?? {};
  const salesRevenue = Number(d.salesRevenue ?? d.netRevenue ?? d.revenue ?? 0);
  const netRevenue = Number(d.netRevenue ?? d.salesRevenue ?? d.revenue ?? 0);
  const salesCogs = Number(d.salesCogs ?? d.cogs ?? 0);
  const netCogs = Number(d.netCogs ?? d.cogs ?? salesCogs);
  const inventoryLoss = Number(d.inventoryLossTotal ?? d.inventoryLoss ?? 0);
  const operatingExpenses = Number(d.operatingExpenses ?? d.expenses ?? 0);
  const payrollTotal = Number(d.payrollTotal ?? 0);
  const grossProfit = d.grossProfit != null
    ? Number(d.grossProfit)
    : netRevenue - netCogs;
  const grossProfitAfterLosses =
    d.grossProfitAfterInventoryLosses != null
      ? Number(d.grossProfitAfterInventoryLosses)
      : d.grossProfitAfterLosses != null
        ? Number(d.grossProfitAfterLosses)
        : grossProfit - inventoryLoss;
  const netIncome =
    d.netProfit != null
      ? Number(d.netProfit)
      : d.netIncome != null
        ? Number(d.netIncome)
        : grossProfitAfterLosses - operatingExpenses - payrollTotal;

  return {
    revenue: netRevenue,
    net_revenue: netRevenue,
    gross_revenue: salesRevenue,
    refund_total: Math.max(salesRevenue - netRevenue, 0),
    cogs: netCogs,
    sales_cogs: salesCogs,
    refund_cogs: Math.max(salesCogs - netCogs, 0),
    gross_profit: grossProfit,
    gross_margin_percent:
      d.grossMarginPercent != null
        ? Number(d.grossMarginPercent)
        : netRevenue > 0
          ? (grossProfit / netRevenue) * 100
          : 0,
    inventory_loss: inventoryLoss,
    gross_profit_after_losses: grossProfitAfterLosses,
    expenses: operatingExpenses,
    inventory_purchases: Number(d.inventoryPurchases ?? 0),
    payroll_total: payrollTotal,
    net_income: netIncome,
    warnings: {
      receipts_with_zero_cogs: Number(warnings.receiptsWithZeroCogs ?? d.receiptsWithZeroCogs ?? 0),
      uncosted_revenue: Number(warnings.uncostedRevenue ?? d.uncostedRevenue ?? 0),
      uncosted_loss_quantity: Number(warnings.uncostedLossQuantity ?? d.uncostedLossQuantity ?? 0),
    },
    inventory_loss_breakdown: (warnings.inventoryLossBreakdown ?? d.inventoryLossBreakdown ?? []).map((b) => ({
      reason_code: b.reasonCode ?? null,
      reason_name: b.reasonName ?? b.reasonCode ?? "Other",
      quantity: Number(b.quantity ?? 0),
      cost: Number(b.cost ?? 0),
      uncosted_quantity: Number(b.uncostedQuantity ?? 0),
    })),
    daily_breakdown: (d.dailyBreakdown ?? []).map((day) => ({
      date: day.date,
      revenue: Number(day.netRevenue ?? day.revenue ?? 0),
      cogs: Number(day.cogs ?? day.netCogs ?? 0),
      expenses: Number(day.operatingExpenses ?? day.expenses ?? 0),
      inventory_loss: Number(day.inventoryLoss ?? day.inventoryLossTotal ?? 0),
      net_profit: Number(day.netProfit ?? day.netIncome ?? 0),
    })),
  };
};


// ======================================================
// SALES REPORT
// ======================================================

export const fetchSalesReportService = async (startDate, endDate) => {
  const data = await graphqlRequest(
    `
    query($startDate: Date!, $endDate: Date!) {
      salesReport(startDate: $startDate, endDate: $endDate) {
        totalRevenue
        orderCount
        avgOrderValue
        refundTotal
        creditTotal
        netRevenue
        paymentBreakdown { method total count }
        dailyBreakdown   { date revenue orderCount avgOrderValue }
      }
    }
  `,
    { startDate, endDate }
  );
  return normalizeSalesSummary(data.salesReport);
};


// ======================================================
// PRODUCT PERFORMANCE REPORT
// ======================================================

export const fetchProductPerformanceService = async (
  startDate,
  endDate,
  limit = 20,
) => {
  const data = await graphqlRequest(
    `
    query($startDate: Date!, $endDate: Date!, $limit: Int!) {
      productPerformanceReport(
        startDate: $startDate
        endDate: $endDate
        limit: $limit
      ) {
        productId
        productName
        unitsSold
        revenue
        orderCount
      }
    }
  `,
    { startDate, endDate, limit }
  );
  return (data?.productPerformanceReport ?? []).map(normalizeProductPerformance);
};


// ======================================================
// EXPENSE REPORT
// ======================================================

export const fetchExpenseReportService = async (startDate, endDate) => {
  const data = await graphqlRequest(
    `
    query($startDate: Date!, $endDate: Date!) {
      expenseReport(startDate: $startDate, endDate: $endDate) {
        totalExpenses
        totalPaid
        totalOutstanding
        dailyBreakdown    { date totalSpent itemCount }
        supplierBreakdown { supplierName totalSpent itemCount }
      }
    }
  `,
    { startDate, endDate }
  );
  return normalizeExpenseSummary(data.expenseReport);
};


// ======================================================
// STOCK HEALTH REPORT
// ======================================================

export const fetchStockHealthService = async (startDate, endDate) => {
  const data = await graphqlRequest(
    `
    query($startDate: Date!, $endDate: Date!) {
      stockHealthReport(startDate: $startDate, endDate: $endDate) {
        productId
        productName
        unit
        currentStock
        status
        reorderLevel
        avgDailyUsage
        stockCoverageDays
        totalIn
        totalOut
        totalAdjustments
      }
    }
  `,
    { startDate, endDate }
  );
  return (data?.stockHealthReport ?? []).map(normalizeStockHealth);
};


// ======================================================
// PAYROLL REPORT
// ======================================================

export const fetchPayrollReportService = async (year, month) => {
  const data = await graphqlRequest(
    `
    query($year: Int!, $month: Int!) {
      payrollReport(year: $year, month: $month) {
        totalGross
        totalNet
        totalPaid
        totalOutstanding
        perEmployee {
          employeeId
          employeeName
          grossAmount
          netAmount
          totalPaid
          balance
          status
        }
      }
    }
  `,
    { year, month }
  );
  return normalizePayrollSummary(data.payrollReport);
};


// ======================================================
// ATTENDANCE REPORT
// ======================================================

export const fetchAttendanceReportService = async (year, month) => {
  const data = await graphqlRequest(
    `
    query($year: Int!, $month: Int!) {
      attendanceReport(year: $year, month: $month) {
        year
        month
        perEmployee {
          employeeId
          employeeName
          present
          absent
          late
          halfDay
          onLeave
          totalWorkingDays
        }
      }
    }
  `,
    { year, month }
  );
  return normalizeAttendanceReport(data.attendanceReport);
};


// ======================================================
// CREDIT EXPOSURE REPORT
// ======================================================

export const fetchCreditExposureService = async () => {
  const data = await graphqlRequest(`
    query {
      creditExposureReport {
        totalCredit
        overdueCount
        overdueAmount
        accounts {
          receiptNumber
          customerName
          customerPhone
          creditAmount
          dueDate
          isOverdue
        }
      }
    }
  `);
  return normalizeCreditExposure(data.creditExposureReport);
};


// ======================================================
// POS VARIANCE & STOCK HEALTH REPORT
// Remote-only — requires pos_stock_movements data that is
// not synced to the local WatermelonDB schema.
// ======================================================

const normalizePosVarianceReport = (d) => ({
  pos_implied_qty:          Number(d.posImpliedQty ?? 0),
  inventory_deducted_qty:   Number(d.inventoryDeductedQty ?? 0),
  variance_qty:             Number(d.varianceQty ?? 0),
  pos_implied_cost:         Number(d.posImpliedCost ?? 0),
  inventory_cost:           Number(d.inventoryCost ?? 0),
  variance_cost:            Number(d.varianceCost ?? 0),
  uncosted_product_count:   d.uncostedProductCount ?? 0,
  zero_cogs_receipt_count:  d.zeroCogsReceiptCount ?? 0,
  unreconciled_movement_count: d.unreconciledMovementCount ?? 0,
  shared_reason_count:      d.sharedReasonCount ?? 0,
  product_rows: (d.productRows ?? []).map((p) => ({
    product_id:            p.productId,
    product_name:          p.productName,
    unit:                  p.unit,
    pos_implied_qty:       Number(p.posImpliedQty ?? 0),
    inventory_deducted_qty: Number(p.inventoryDeductedQty ?? 0),
    variance_qty:          Number(p.varianceQty ?? 0),
    cost_per_unit:         p.costPerUnit != null ? Number(p.costPerUnit) : null,
    pos_implied_cost:      Number(p.posImpliedCost ?? 0),
    inventory_cost:        Number(p.inventoryCost ?? 0),
    variance_cost:         Number(p.varianceCost ?? 0),
    not_deducted_movements: p.notDeductedMovements ?? 0,
    status:                p.status,
  })),
  reason_rows: (d.reasonRows ?? []).map((r) => ({
    reason_id:       r.reasonId,
    reason_code:     r.reasonCode,
    reason_name:     r.reasonName,
    pos_menu_items:  r.posMenuItems ?? 0,
    manual_out_qty:  Number(r.manualOutQty ?? 0),
    manual_out_cost: Number(r.manualOutCost ?? 0),
    status:          r.status,
  })),
  issues: (d.issues ?? []).map((i) => ({
    kind:          i.kind,
    product_id:    i.productId ?? null,
    product_name:  i.productName ?? null,
    menu_item_id:  i.menuItemId ?? null,
    menu_item_name: i.menuItemName ?? null,
    reason_code:   i.reasonCode ?? null,
    receipt_number: i.receiptNumber ?? null,
    quantity:      i.quantity != null ? Number(i.quantity) : null,
    amount:        i.amount != null ? Number(i.amount) : null,
    message:       i.message,
  })),
});

export const fetchPosVarianceReportService = async (startDate, endDate) => {
  const data = await graphqlRequest(
    `
    query($startDate: Date!, $endDate: Date!) {
      posVarianceReport(startDate: $startDate, endDate: $endDate) {
        posImpliedQty
        inventoryDeductedQty
        varianceQty
        posImpliedCost
        inventoryCost
        varianceCost
        uncostedProductCount
        zeroCogsReceiptCount
        unreconciledMovementCount
        sharedReasonCount
        productRows {
          productId
          productName
          unit
          posImpliedQty
          inventoryDeductedQty
          varianceQty
          costPerUnit
          posImpliedCost
          inventoryCost
          varianceCost
          notDeductedMovements
          status
        }
        reasonRows {
          reasonId
          reasonCode
          reasonName
          posMenuItems
          manualOutQty
          manualOutCost
          status
        }
        issues {
          kind
          productId
          productName
          menuItemId
          menuItemName
          reasonCode
          receiptNumber
          quantity
          amount
          message
        }
      }
    }
  `,
    { startDate, endDate }
  );
  return normalizePosVarianceReport(data.posVarianceReport ?? {});
};


// ======================================================
// PROFIT & LOSS REPORT
// ======================================================

export const fetchProfitLossReportService = async (startDate, endDate) => {
  const data = await graphqlRequest(
    `
    query($startDate: Date!, $endDate: Date!) {
      profitLossReport(startDate: $startDate, endDate: $endDate) {
        salesRevenue
        netRevenue
        salesCogs
        netCogs
        grossProfit
        grossMarginPercent
        inventoryLossTotal
        grossProfitAfterInventoryLosses
        operatingExpenses
        inventoryPurchases
        payrollTotal
        netProfit
        warnings {
          receiptsWithZeroCogs
          uncostedRevenue
          uncostedLossQuantity
          inventoryLossBreakdown {
            reasonCode
            reasonName
            quantity
            cost
            uncostedQuantity
          }
        }
      }
    }
  `,
    { startDate, endDate }
  );
  return normalizeProfitLossReport(data.profitLossReport);
};