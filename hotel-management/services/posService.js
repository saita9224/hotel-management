// services/posService.js

import { graphqlRequest } from "../lib/graphql";


// ======================================================
// NORMALIZERS
// ======================================================

const normalizeSession = (s) => ({
  id:           s.id,
  opened_at:    s.openedAt,
  closed_at:    s.closedAt ?? null,
  opening_cash: Number(s.openingCash ?? 0),
  closing_cash: s.closingCash ? Number(s.closingCash) : null,
  is_active:    s.isActive,
  employee:     s.employee,
});

const normalizeReceipt = (r) => ({
  id:             r.id,
  client_id:      r.clientId ?? null,
  receipt_number: r.receiptNumber,
  subtotal:       Number(r.subtotal ?? 0),
  discount:       Number(r.discount ?? 0),
  total:          Number(r.total ?? 0),
  balance:        Number(r.balance ?? 0),
  status:         r.status,
  table_note:     r.tableNote ?? "",
  created_at:     r.createdAt,
  submitted_at:   r.submittedAt ?? null,
  cogs:           r.cogs != null ? Number(r.cogs) : null,
  created_by:     r.createdBy ?? null,
  orders:         (r.orders ?? []).map(normalizeOrder),
  payments:       (r.payments ?? []).map(normalizePayment),
  credit:         r.credit ? normalizeCredit(r.credit) : null,
});

const normalizeOrder = (o) => ({
  id:          o.id,
  client_id:   o.clientId ?? null,
  is_saved:    o.isSaved,
  is_refunded: o.isRefunded,
  created_at:  o.createdAt,
  created_by:  o.createdBy ?? null,
  items:       (o.items ?? []).map(normalizeOrderItem),
});

const normalizeOrderItem = (i) => ({
  id:                   i.id,
  client_id:            i.clientId ?? null,
  product_id:           i.productId,
  product_name:         i.productName,
  quantity:             Number(i.quantity ?? 0),
  listed_price:         Number(i.listedPrice ?? 0),
  final_price:          Number(i.finalPrice ?? 0),
  line_total:           Number(i.lineTotal ?? 0),
  price_overridden:     i.priceOverridden,
  price_override_reason: i.priceOverrideReason ?? null,
  menu_item_id:         i.menuItemId ?? null,
});

const normalizePayment = (p) => ({
  id:          p.id,
  method:      p.method,
  amount:      Number(p.amount ?? 0),
  created_at:  p.createdAt,
  received_by: p.receivedBy ?? null,
});

const normalizeCredit = (c) => ({
  id:             c.id,
  customer_name:  c.customerName,
  customer_phone: c.customerPhone ?? null,
  credit_amount:  Number(c.creditAmount ?? 0),
  due_date:       c.dueDate,
  is_settled:     c.isSettled,
  settled_at:     c.settledAt ?? null,
  approved_by:    c.approvedBy ?? null,
  settled_by:     c.settledBy ?? null,
});

const RECEIPT_FIELDS = `
  id
  clientId
  receiptNumber
  subtotal
  discount
  total
  balance
  status
  tableNote
  createdAt
  submittedAt
  cogs
  createdBy { id name }
  orders {
    id
    clientId
    isSaved
    isRefunded
    createdAt
    items {
      id
      clientId
      productId
      productName
      quantity
      listedPrice
      finalPrice
      lineTotal
      priceOverridden
      priceOverrideReason
      menuItemId
    }
  }
  payments {
    id
    method
    amount
    createdAt
    receivedBy { id name }
  }
  credit {
    id
    customerName
    customerPhone
    creditAmount
    dueDate
    isSettled
    settledAt
    approvedBy { id name }
    settledBy  { id name }
  }
`;

const normalizeCashMovement = (m) => ({
  id:             m.id,
  client_id:      m.clientId ?? null,
  pos_session_id: m.posSessionId ?? null,
  direction:      m.direction,
  category:       m.category,
  amount:         Number(m.amount ?? 0),
  method:         m.method ?? null,
  reference:      m.reference ?? null,
  notes:          m.notes ?? null,
  receipt_id:     m.receiptId ?? null,
  occurred_at:    m.occurredAt ?? null,
  is_backdated:   Boolean(m.isBackdated),
  recorded_by:    m.recordedBy ?? null,
});

const normalizeCashPosition = (r) => ({
  opening_cash:      Number(r.openingCash ?? 0),
  cash_sales:        Number(r.cashSales ?? 0),
  cash_in_movements: Number(r.cashInMovements ?? 0),
  cash_out_movements: Number(r.cashOutMovements ?? 0),
  salary_cash_out:   Number(r.salaryCashOut ?? 0),
  expense_cash_out:  Number(r.expenseCashOut ?? 0),
  expected_cash:     Number(r.expectedCash ?? 0),
  closing_cash:      Number(r.closingCash ?? 0),
  // variance = closing_cash - expected_cash (positive = overage)
  variance:          Number(r.variance ?? 0),
  out_by_category:   (r.outByCategory ?? []).map((c) => ({
    category: c.category,
    amount:   Number(c.amount ?? 0),
  })),
});

const CREDIT_FIELDS = `
  id
  customerName
  customerPhone
  creditAmount
  dueDate
  isSettled
  settledAt
  approvedBy { id name }
  settledBy  { id name }
`;


// ======================================================
// SESSION
// ======================================================

export const fetchActiveSession = async () => {
  const data = await graphqlRequest(`
    query {
      activePosSession {
        id openedAt closedAt openingCash closingCash isActive
        employee { id name }
      }
    }
  `);
  return data?.activePosSession ? normalizeSession(data.activePosSession) : null;
};

export const openSessionService = async (openingCash = 0) => {
  const data = await graphqlRequest(
    `mutation($input: OpenSessionInput!) {
      openPosSession(input: $input) {
        id openedAt openingCash isActive
        employee { id name }
      }
    }`,
    { input: { openingCash: Number(openingCash) } }
  );
  return normalizeSession(data.openPosSession);
};

export const closeSessionService = async (sessionId, closingCash) => {
  const data = await graphqlRequest(
    `mutation($input: CloseSessionInput!) {
      closePosSession(input: $input) {
        id closedAt closingCash isActive
      }
    }`,
    { input: { sessionId: String(sessionId), closingCash: Number(closingCash) } }
  );
  return normalizeSession(data.closePosSession);
};


// ======================================================
// RECEIPTS
// ======================================================

export const createReceiptService = async ({
  session_id,
  discount   = 0,
  table_note = "",
}) => {
  const data = await graphqlRequest(
    `mutation($input: CreateReceiptInput!) {
      createReceipt(input: $input) { ${RECEIPT_FIELDS} }
    }`,
    {
      input: {
        sessionId:  String(session_id),
        discount:   Number(discount),
        tableNote:  table_note,
      },
    }
  );
  return normalizeReceipt(data.createReceipt);
};

export const fetchReceiptsBySession = async (sessionId) => {
  const data = await graphqlRequest(
    `query($sessionId: ID!) {
      receiptsBySession(sessionId: $sessionId) { ${RECEIPT_FIELDS} }
    }`,
    { sessionId: String(sessionId) }
  );
  return (data?.receiptsBySession ?? []).map(normalizeReceipt);
};

export const fetchMyPendingReceipts = async (sessionId) => {
  const data = await graphqlRequest(
    `query($sessionId: ID!) {
      myPendingReceipts(sessionId: $sessionId) { ${RECEIPT_FIELDS} }
    }`,
    { sessionId: String(sessionId) }
  );
  return (data?.myPendingReceipts ?? []).map(normalizeReceipt);
};

export const fetchReceiptByNumber = async (receiptNumber) => {
  const data = await graphqlRequest(
    `query($receiptNumber: String!) {
      receiptByNumber(receiptNumber: $receiptNumber) { ${RECEIPT_FIELDS} }
    }`,
    { receiptNumber }
  );
  return data?.receiptByNumber ? normalizeReceipt(data.receiptByNumber) : null;
};

export const fetchReceiptById = async (receiptId) => {
  const data = await graphqlRequest(
    `query($receiptId: ID!) {
      receipt(receiptId: $receiptId) { ${RECEIPT_FIELDS} }
    }`,
    { receiptId: String(receiptId) }
  );
  return data?.receipt ? normalizeReceipt(data.receipt) : null;
};

export const fetchCashierQueue = async (sessionId = null) => {
  const data = await graphqlRequest(
    `query($sessionId: ID) {
      cashierQueue(sessionId: $sessionId) { ${RECEIPT_FIELDS} }
    }`,
    { sessionId: sessionId ? String(sessionId) : null }
  );
  return (data?.cashierQueue ?? []).map(normalizeReceipt);
};

export const fetchOpenReceipts = async (sessionId = null) => {
  const data = await graphqlRequest(
    `query($sessionId: ID) {
      openReceipts(sessionId: $sessionId) { ${RECEIPT_FIELDS} }
    }`,
    { sessionId: sessionId ? String(sessionId) : null }
  );
  return (data?.openReceipts ?? []).map(normalizeReceipt);
};

export const deleteDraftReceiptService = async (receiptId) => {
  const data = await graphqlRequest(
    `mutation($receiptId: ID!) {
      deleteDraftReceipt(receiptId: $receiptId)
    }`,
    { receiptId: String(receiptId) }
  );
  return data.deleteDraftReceipt;
};


// ======================================================
// ORDERS
// ======================================================

export const createOrderService = async (receiptId) => {
  const data = await graphqlRequest(
    `mutation($receiptId: ID!) {
      createOrder(receiptId: $receiptId) {
        id isSaved isRefunded createdAt
        items {
          id productId productName quantity
          listedPrice finalPrice lineTotal
        }
      }
    }`,
    { receiptId: String(receiptId) }
  );
  return normalizeOrder(data.createOrder);
};

export const addOrderItemService = async ({
  order_id,
  product_id,
  quantity,
  final_price,
  price_override_reason = null,
}) => {
  const data = await graphqlRequest(
    `mutation($input: AddOrderItemInput!) {
      addOrderItem(input: $input) {
        id productId productName quantity
        listedPrice finalPrice lineTotal
        priceOverridden priceOverrideReason
      }
    }`,
    {
      input: {
        orderId:              String(order_id),
        productId:            String(product_id),
        quantity:             Number(quantity),
        finalPrice:           Number(final_price),
        priceOverrideReason:  price_override_reason,
      },
    }
  );
  return normalizeOrderItem(data.addOrderItem);
};

export const addMenuOrderItemService = async ({
  order_id,
  menu_item_id,
  quantity,
}) => {
  const data = await graphqlRequest(
    `mutation($input: AddMenuOrderItemInput!) {
      addMenuOrderItem(input: $input) {
        id productId productName quantity
        listedPrice finalPrice lineTotal
        priceOverridden priceOverrideReason
      }
    }`,
    {
      input: {
        orderId:    String(order_id),
        menuItemId: String(menu_item_id),
        quantity:   Number(quantity),
      },
    }
  );
  return normalizeOrderItem(data.addMenuOrderItem);
};


// ======================================================
// SUBMIT ORDER
// Two-step: mutate (side effects) then re-fetch (fresh dataloader)
// ======================================================

export const submitOrderService = async (receiptId) => {
  await graphqlRequest(
    `mutation($receiptId: ID!) {
      submitOrder(receiptId: $receiptId) {
        id status subtotal total submittedAt
      }
    }`,
    { receiptId: String(receiptId) }
  );
  return fetchReceiptById(receiptId);
};

export const submitPosOrderService = async ({
  sessionId = null,
  receiptId = null,
  discount = 0,
  tableNote = "",
  clientId = null,
  orderClientId = null,
  items = [],
}) => {
  const data = await graphqlRequest(
    `mutation($input: SubmitPosOrderInput!) {
      submitPosOrder(input: $input) { ${RECEIPT_FIELDS} }
    }`,
    {
      input: {
        sessionId: sessionId ? String(sessionId) : null,
        receiptId: receiptId ? String(receiptId) : null,
        discount: Number(discount ?? 0),
        tableNote: tableNote ?? "",
        clientId: clientId ?? null,
        orderClientId: orderClientId ?? null,
        items: (items ?? []).map((item) => ({
          clientId: item.clientId ?? item.client_id ?? null,
          productId: item.productId ?? item.product_id ?? null,
          menuItemId: item.menuItemId ?? item.menu_item_id ?? null,
          quantity: Number(item.quantity ?? 0),
          finalPrice: item.finalPrice ?? item.final_price ?? null,
          priceOverrideReason:
            item.priceOverrideReason ?? item.price_override_reason ?? null,
        })),
      },
    }
  );
  return normalizeReceipt(data.submitPosOrder);
};


// ======================================================
// NON-POS SALE
// Reconciles supervisor-reported revenue against unreconciled
// sale-related stock OUT movements (e.g. KITCHEN usage) to
// infer COGS and create a single "Non-POS sale" receipt.
// Requires an active POS session and pos.non_pos_sale permission.
// ======================================================

const normalizeNonPosInferredItem = (i) => ({
  menu_item_id: i.menuItemId,
  name:         i.name,
  quantity:     Number(i.quantity ?? 0),
  price:        Number(i.price ?? 0),
  line_total:   Number(i.lineTotal ?? 0),
  assumed:      Boolean(i.assumed),
});

const normalizeNonPosStockUsage = (s) => ({
  product_id:    s.productId,
  name:          s.name,
  unit:          s.unit,
  quantity:      Number(s.quantity ?? 0),
  cost_per_unit: s.costPerUnit != null ? Number(s.costPerUnit) : null,
  extended_cost: Number(s.extendedCost ?? 0),
});

const normalizeNonPosSaleResult = (r) => ({
  receipt:            normalizeReceipt(r.receipt),
  estimated_revenue:  Number(r.estimatedRevenue ?? 0),
  estimated_quantity: Number(r.estimatedQuantity ?? 0),
  implied_cogs:       Number(r.impliedCogs ?? 0),
  variance:           r.variance != null ? Number(r.variance) : null,
  assumed:            Boolean(r.assumed),
  ambiguous:          Boolean(r.ambiguous),
  invariant:          Boolean(r.invariant),
  uncosted_products:  r.uncostedProducts ?? [],
  inferred_items:     (r.inferredItems ?? []).map(normalizeNonPosInferredItem),
  stock_usage:        (r.stockUsage ?? []).map(normalizeNonPosStockUsage),
  already_existed:    Boolean(r.alreadyExisted),
});

export const submitNonPosSaleService = async ({
  sessionId,
  totalAmount,
  stockReasonId = null,
  stockMovementIds = null,
  occurredAfter = null,
  occurredBefore = null,
  discount = 0,
  tableNote = "",
  clientId = null,
  orderClientId = null,
  allowVariance = true,
}) => {
  const data = await graphqlRequest(
    `mutation($input: SubmitNonPosSaleInput!) {
      submitNonPosSale(input: $input) {
        receipt { ${RECEIPT_FIELDS} }
        estimatedRevenue
        estimatedQuantity
        impliedCogs
        variance
        assumed
        ambiguous
        invariant
        uncostedProducts
        inferredItems {
          menuItemId
          name
          quantity
          price
          lineTotal
          assumed
        }
        stockUsage {
          productId
          name
          unit
          quantity
          costPerUnit
          extendedCost
        }
        alreadyExisted
      }
    }`,
    {
      input: {
        sessionId:        sessionId ? String(sessionId) : null,
        totalAmount:      Number(totalAmount),
        stockReasonId:    stockReasonId ? String(stockReasonId) : null,
        stockMovementIds: Array.isArray(stockMovementIds) && stockMovementIds.length > 0
          ? stockMovementIds.map(String)
          : null,
        occurredAfter:    occurredAfter || null,
        occurredBefore:   occurredBefore || null,
        discount:         Number(discount ?? 0),
        tableNote:        tableNote ?? "",
        clientId:         clientId ?? null,
        orderClientId:    orderClientId ?? null,
        allowVariance:    Boolean(allowVariance),
      },
    }
  );
  return normalizeNonPosSaleResult(data.submitNonPosSale);
};


// ======================================================
// RECALL ORDER
// ======================================================

export const recallOrderService = async (receiptId) => {
  await graphqlRequest(
    `mutation($receiptId: ID!) {
      recallOrder(receiptId: $receiptId) {
        id status submittedAt
      }
    }`,
    { receiptId: String(receiptId) }
  );
  return fetchReceiptById(receiptId);
};


// ======================================================
// PAYMENT
// ======================================================

export const acceptPaymentService = async ({ receipt_id, amount, method, clientId = null }) => {
  const data = await graphqlRequest(
    `mutation($input: AcceptPaymentInput!) {
      acceptPayment(input: $input) {
        id method amount createdAt
        receivedBy { id name }
      }
    }`,
    {
      input: {
        receiptId: String(receipt_id),
        amount:    Number(amount),
        method,
        clientId:  clientId ?? null,
      },
    }
  );
  return normalizePayment(data.acceptPayment);
};


// ======================================================
// CREDIT
// ======================================================

export const createCreditService = async ({
  receipt_id,
  customer_name,
  customer_phone = null,
  due_date,
  clientId = null,
}) => {
  const data = await graphqlRequest(
    `mutation($input: CreateCreditInput!) {
      createCredit(input: $input) { ${CREDIT_FIELDS} }
    }`,
    {
      input: {
        receiptId:     String(receipt_id),
        customerName:  customer_name,
        customerPhone: customer_phone,
        dueDate:       due_date,
        clientId:      clientId ?? null,
      },
    }
  );
  return normalizeCredit(data.createCredit);
};


// ======================================================
// SETTLE CREDIT
// ======================================================

export const settleCreditService = async ({ credit_id, amount, method, clientId = null }) => {
  const data = await graphqlRequest(
    `mutation($input: SettleCreditInput!) {
      settleCredit(input: $input) {
        id method amount createdAt
        receivedBy { id name }
      }
    }`,
    {
      input: {
        creditId: String(credit_id),
        amount:   Number(amount),
        method,
        clientId: clientId ?? null,
      },
    }
  );
  return normalizePayment(data.settleCredit);
};


// ======================================================
// UNSETTLED CREDITS
// ======================================================

export const fetchUnsettledCredits = async (overdueOnly = false) => {
  const data = await graphqlRequest(
    `query($overdueOnly: Boolean!) {
      unsettledCredits(overdueOnly: $overdueOnly) { ${CREDIT_FIELDS} }
    }`,
    { overdueOnly }
  );
  return (data?.unsettledCredits ?? []).map(normalizeCredit);
};


// ======================================================
// REFUND
// ======================================================

export const refundReceiptService = async ({ receipt_id, reason, restock_inventory = false, refund_method = null }) => {
  await graphqlRequest(
    `mutation($input: RefundReceiptInput!) {
      refundReceipt(input: $input) {
        id status refundReason refundedAt
      }
    }`,
    {
      input: {
        receiptId: String(receipt_id),
        reason,
        restockInventory: Boolean(restock_inventory),
        refundMethod: refund_method ?? null,
      },
    }
  );
  return fetchReceiptById(receipt_id);
};


// ======================================================
// CASH MOVEMENTS (cash-in / cash-out ledger)
// ======================================================

export const recordCashMovementService = async ({
  direction,
  category,
  amount,
  method = "CASH",
  pos_session_id = null,
  reference = null,
  notes = null,
  occurred_at = null,
  clientId = null,
}) => {
  const data = await graphqlRequest(
    `mutation($input: CashMovementInput!) {
      recordCashMovement(input: $input) {
        id clientId direction category amount method
        reference notes occurredAt isBackdated posSessionId receiptId
        recordedBy { id name }
      }
    }`,
    {
      input: {
        direction:     direction,
        category:      category,
        amount:        Number(amount),
        method:        method ?? "CASH",
        posSessionId:  pos_session_id ? String(pos_session_id) : null,
        reference:     reference ?? null,
        notes:         notes ?? "",
        occurredAt:    occurred_at || null,
        clientId:      clientId ?? null,
      },
    }
  );
  return normalizeCashMovement(data.recordCashMovement);
};

export const fetchCashMovements = async ({
  posSessionId = null,
  direction = null,
  category = null,
  limit = 100,
  offset = 0,
} = {}) => {
  const data = await graphqlRequest(
    `query($posSessionId: ID, $direction: String, $category: String, $limit: Int, $offset: Int) {
      cashMovements(posSessionId: $posSessionId, direction: $direction, category: $category, limit: $limit, offset: $offset) {
        id clientId direction category amount method
        reference notes occurredAt isBackdated posSessionId receiptId
        recordedBy { id name }
      }
    }`,
    {
      posSessionId: posSessionId ? String(posSessionId) : null,
      direction:    direction ?? null,
      category:     category ?? null,
      limit:        Number(limit),
      offset:       Number(offset),
    }
  );
  return (data?.cashMovements ?? []).map(normalizeCashMovement);
};


// ======================================================
// CASH POSITION REPORT (cash-up / end-of-day)
// Requires reports.view_cash permission.
// ======================================================

export const fetchCashPositionReport = async ({
  startDate = null,
  endDate = null,
  posSessionId = null,
} = {}) => {
  const data = await graphqlRequest(
    `query($startDate: Date, $endDate: Date, $posSessionId: ID) {
      cashPositionReport(startDate: $startDate, endDate: $endDate, posSessionId: $posSessionId) {
        openingCash
        cashSales
        cashInMovements
        cashOutMovements
        salaryCashOut
        expectedCash
        closingCash
        variance
        outByCategory { category amount }
      }
    }`,
    {
      startDate:    startDate ?? null,
      endDate:      endDate ?? null,
      posSessionId: posSessionId ? String(posSessionId) : null,
    }
  );
  return data?.cashPositionReport ? normalizeCashPosition(data.cashPositionReport) : null;
};
