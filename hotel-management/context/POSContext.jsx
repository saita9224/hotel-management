// context/POSContext.jsx

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
} from "react";
import * as Crypto from "expo-crypto";

import {
  fetchActiveSession,
  openSessionService,
  closeSessionService,
  createReceiptService,
  fetchReceiptsBySession,
  fetchMyPendingReceipts,
  fetchCashierQueue,
  fetchOpenReceipts,
  fetchUnsettledCredits,
  deleteDraftReceiptService,
  createOrderService,
  addOrderItemService,
  addMenuOrderItemService,
  submitOrderService,
  submitPosOrderService,
  submitNonPosSaleService,
  recallOrderService,
  acceptPaymentService,
  createCreditService,
  settleCreditService,
  refundReceiptService,
  recordCashMovementService,
  fetchCashMovements,
  fetchCashPositionReport,
} from "../services/posService";
import { useInventory } from "./InventoryContext";
import { useMenu } from "./MenuContext";
import { useOffline } from "./OfflineContext";
import { useAuth } from "./AuthContext";
import { enqueueMutation } from "../database/syncQueue";
import { ReceiptRepository } from "../database/repositories/receiptRepository";
import { ProductRepository } from "../database/repositories/productRepository";
import { SessionRepository } from "../database/repositories/sessionRepository";
import { PaymentRepository } from "../database/repositories/paymentRepository";
import { OrderRepository } from "../database/repositories/orderRepository";
import { OrderItemRepository } from "../database/repositories/orderItemRepository";
import { MenuRepository } from "../database/repositories/menuRepository";
import { CreditAccountRepository } from "../database/repositories/creditAccountRepository";
import { CashMovementRepository } from "../database/repositories/cashMovementRepository";
import { SalaryPaymentRepository } from "../database/repositories/salaryPaymentRepository";
import { ExpensePaymentRepository } from "../database/repositories/expensePaymentRepository";
import { EmployeeRepository } from "../database/repositories/employeeRepository";

const POSContext = createContext();
export const usePOS = () => useContext(POSContext);

const isNetworkError = (error) =>
  /network|failed to fetch|timed?\s*out|unreachable/i.test(String(error?.message || ""));

const isToday = (value) => {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;

  const today = new Date();
  return (
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate()
  );
};

export const POSProvider = ({ children }) => {
  const { loadProducts } = useInventory();
  const { refreshMenu }  = useMenu();
  const { isOnline, isSyncing, refreshQueueCount } = useOffline();
  const { name: userName } = useAuth();

  const [session, setSession]                   = useState(null);
  const [receipts, setReceipts]                 = useState([]);
  const [cashierQueue, setCashierQueue]         = useState([]);
  const [openReceipts, setOpenReceipts]         = useState([]);
  const [unsettledCredits, setUnsettledCredits] = useState([]);
  const [cashMovements, setCashMovements] = useState([]);
  const [cashPosition, setCashPosition] = useState(null);
  const [activeReceipt, setActiveReceipt]       = useState(null);
  const [loading, setLoading]                   = useState(false);
  const [cashierLoading, setCashierLoading]     = useState(false);

  const replaceReceipt = useCallback((updated) => {
    setReceipts((prev) =>
      prev.map((r) => (String(r.id) === String(updated.id) ? updated : r))
    );
  }, []);

  // ── Session ───────────────────────────────────────────

  // Server is source of truth, but pending offline receipts
  // (synced=false in WatermelonDB) must stay visible until pushed.
  // Orders, items and payments are hydrated from local tables so the
  // cart survives an app restart while offline.
  const hydrateLocalReceipt = async (receiptId) => {
    try {
      const localOrders = await OrderRepository.findByReceipt(receiptId);
      const orders = [];
      for (const o of localOrders) {
        const items = await OrderItemRepository.findByOrder(o.id);
        orders.push({
          id:          o.id,
          is_saved:    o.is_saved,
          is_refunded: o.is_refunded,
          created_at:  o.created_at,
          created_by:  null,
          items:       items.map((i) => ({
            id:                    i.id,
            product_id:            i.product_id,
            product_name:          i.product_name,
            quantity:              i.quantity,
            listed_price:          i.listed_price,
            final_price:           i.final_price,
            line_total:            i.line_total,
            price_overridden:      i.price_overridden,
            price_override_reason: i.price_override_reason,
            menu_item_id:          i.menu_item_id,
          })),
        });
      }
      const payments = (await PaymentRepository.findByReceipt(receiptId)).map((p) => ({
        id:          p.id,
        method:      p.method,
        amount:      p.amount,
        created_at:  p.created_at,
        received_by: p.received_by ? { id: p.received_by, name: null } : null,
      }));
      return { orders, payments };
    } catch (e) {
      console.warn("Failed to hydrate local receipt:", e);
      return { orders: [], payments: [] };
    }
  };

  const mergePendingReceipts = async (serverReceipts) => {
    try {
      const pending = await ReceiptRepository.getUnsynced();
      const pendingMapped = [];
      for (const r of pending) {
        if (serverReceipts.some((s) => String(s.id) === String(r.id))) continue;
        const { orders, payments } = await hydrateLocalReceipt(r.id);
        pendingMapped.push({
          id:             r.id,
          receipt_number: r.receiptNumber,
          subtotal:       Number(r.subtotal ?? 0),
          discount:       Number(r.discount ?? 0),
          total:          Number(r.total ?? 0),
          balance:        Number(r.balance ?? 0),
          status:         r.status,
          table_note:     r.tableNote || "",
          created_at:     r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
          submitted_at:   r.submittedAt ? new Date(r.submittedAt).toISOString() : null,
          created_by:     null,
          orders,
          payments,
          credit:         null,
          _pendingSync:   true,
        });
      }
      return [...serverReceipts, ...pendingMapped];
    } catch (e) {
      console.warn("Failed to merge pending receipts:", e);
      return serverReceipts;
    }
  };

  // Recompute subtotal/total/balance on the local receipt row from
  // its order_items and payments. Used by offline order/payment flows.
  const recalculateReceiptTotals = async (receiptId) => {
    try {
      const receipt = await ReceiptRepository.findById(String(receiptId));
      if (!receipt) return null;
      const localOrders = await OrderRepository.findByReceipt(receiptId);
      let subtotal = 0;
      for (const o of localOrders) {
        const items = await OrderItemRepository.findByOrder(o.id);
        subtotal += items.reduce((sum, i) => sum + Number(i.line_total || 0), 0);
      }
      const payments = await PaymentRepository.findByReceipt(receiptId);
      const paid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const discount = Number(receipt.discount ?? 0);
      const total = Math.max(0, subtotal - discount);
      const balance = Math.max(0, total - paid);
      await ReceiptRepository.update(String(receiptId), {
        subtotal,
        total,
        balance,
        synced: false,
      });
      return { subtotal, total, balance };
    } catch (e) {
      console.warn("Failed to recalculate receipt totals:", e);
      return null;
    }
  };

  // Cashier-on-duty gate: server session first, then the local
  // pos_sessions row so offline payments can be verified.
  const getActiveSessionLocal = async () => {
    if (session?.is_active) return session;
    const local = await SessionRepository.getActive();
    if (!local) return null;
    return {
      id:            local.id,
      opened_at:     local.opened_at,
      closed_at:     local.closed_at,
      opening_cash:  local.opening_cash,
      closing_cash:  local.closing_cash,
      is_active:     local.is_active,
      employee:      local.employee_id || local.employee_name
        ? { id: local.employee_id, name: local.employee_name }
        : null,
    };
  };

  const loadSession = async () => {
    try {
      setLoading(true);
      const s = await fetchActiveSession();
      setSession(s);
      if (s) {
        // Persist session locally so the cashier-on-duty check works offline
        SessionRepository.upsert({
          id: s.id,
          employee_id: s.employee?.id ?? null,
          employee_name: s.employee?.name ?? null,
          opened_at: s.opened_at,
          closed_at: s.closed_at,
          opening_cash: s.opening_cash,
          closing_cash: s.closing_cash,
          is_active: s.is_active,
          synced: true,
        }).catch((e) => console.warn("Failed to persist session locally:", e));
        const r = await fetchReceiptsBySession(s.id);
        setReceipts(await mergePendingReceipts(r));
      } else {
        setReceipts([]);
      }
    } catch (err) {
      // Offline fallback: use the last known local session
      if (!isOnline) {
        try {
          const local = await SessionRepository.getActive();
          if (local) {
            setSession({
              id: local.id,
              opened_at: local.opened_at,
              closed_at: local.closed_at,
              opening_cash: local.opening_cash,
              closing_cash: local.closing_cash,
              is_active: local.is_active,
              employee: local.employee_id || local.employee_name
                ? { id: local.employee_id, name: local.employee_name }
                : null,
            });
          }
        } catch (e) {
          console.warn("Failed to load local session:", e);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const loadReceipts = async () => {
    if (!session) return;
    try {
      const r = await fetchReceiptsBySession(session.id);
      setReceipts(await mergePendingReceipts(r));
    } catch (err) {
      // Error handling
    }
  };

  const loadCashierData = useCallback(async () => {
    try {
      setCashierLoading(true);
      const [queue, open] = await Promise.all([
        fetchCashierQueue(session?.id ?? null),
        fetchOpenReceipts(session?.id ?? null),
      ]);
      setCashierQueue(queue);
      setOpenReceipts(open);
    } catch (err) {
      // Error handling
    } finally {
      setCashierLoading(false);
    }
  }, [session?.id]);

  const loadUnsettledCredits = useCallback(async (overdueOnly = false) => {
    try {
      const credits = await fetchUnsettledCredits(overdueOnly);
      setUnsettledCredits(credits);
      return credits;
    } catch (err) {
      // Error handling
      return [];
    }
  }, []);

  const openSession = async (openingCash = 0) => {
    const existing = await SessionRepository.getActive().catch(() => null);
    if (existing?.is_active) {
      throw new Error("A POS session is already open.");
    }
    if (!isOnline) {
      const { clientId } = await enqueueMutation("OPEN_POS_SESSION", {
        opening_cash: Number(openingCash ?? 0),
      });
      await refreshQueueCount();
      // Match the logged-in user to a local employee record by name so
      // offline payments record a real employee id for received_by.
      let matchedEmployee = null;
      if (userName) {
        try {
          const employees = await EmployeeRepository.findAll();
          matchedEmployee =
            employees.find(
              (e) => String(e.name || "").trim().toLowerCase() === String(userName).trim().toLowerCase()
            ) || null;
        } catch (e) {
          console.warn("Failed to match employee by name:", e);
        }
      }
      const localSession = {
        id: clientId,
        employee: matchedEmployee || (userName ? { id: null, name: userName } : null),
        opened_at: new Date().toISOString(),
        closed_at: null,
        opening_cash: Number(openingCash ?? 0),
        closing_cash: null,
        is_active: true,
      };
      await SessionRepository.upsert({
        id: clientId,
        employee_id: matchedEmployee?.id ?? null,
        employee_name: matchedEmployee?.name ?? userName ?? null,
        opened_at: localSession.opened_at,
        opening_cash: localSession.opening_cash,
        is_active: true,
        synced: false,
      }).catch((e) => console.warn("Failed to persist offline session locally:", e));
      setSession(localSession);
      setReceipts([]);
      setCashierQueue([]);
      setOpenReceipts([]);
      return localSession;
    }
    try {
      const s = await openSessionService(openingCash);
      setSession(s);
      setReceipts([]);
      setCashierQueue([]);
      setOpenReceipts([]);
      await SessionRepository.upsert({
        id: s.id,
        employee_id: s.employee?.id ?? null,
        employee_name: s.employee?.name ?? null,
        opened_at: s.opened_at,
        opening_cash: s.opening_cash,
        is_active: s.is_active,
        synced: true,
      }).catch((e) => console.warn("Failed to persist session locally:", e));
      return s;
    } catch (err) {
      // Error handling
      throw err;
    }
  };

  const closeSession = async (closingCash) => {
    if (!session) throw new Error("No active session");
    if (!isOnline) {
      await enqueueMutation("CLOSE_POS_SESSION", {
        session_id: String(session.id),
        closing_cash: Number(closingCash ?? 0),
      });
      await refreshQueueCount();
      await SessionRepository.close(session.id, closingCash).catch((e) =>
        console.warn("Failed to close local session:", e)
      );
      setSession(null);
      setReceipts([]);
      setCashierQueue([]);
      setOpenReceipts([]);
      setActiveReceipt(null);
      return;
    }
    try {
      await closeSessionService(session.id, closingCash);
      SessionRepository.close(session.id, closingCash).catch((e) =>
        console.warn("Failed to close local session:", e)
      );
      setSession(null);
      setReceipts([]);
      setCashierQueue([]);
      setOpenReceipts([]);
      setActiveReceipt(null);
    } catch (err) {
      // Error handling
      throw err;
    }
  };

  // ── Receipt ───────────────────────────────────────────

  const createReceipt = async ({ session_id, discount = 0, table_note = "" }) => {
    if (!isOnline) {
      const { clientId } = await enqueueMutation("CREATE_RECEIPT", { session_id, discount, table_note });
      await refreshQueueCount();
      
      const mockReceipt = {
        id: clientId,
        receipt_number: `OFFLINE-${clientId.slice(0, 6)}`,
        subtotal: 0,
        discount: Number(discount),
        total: 0,
        balance: 0,
        status: "OPEN",
        table_note,
        created_at: new Date().toISOString(),
        orders: [],
        payments: [],
        credit: null,
      };
      
      // Store in local database
      await ReceiptRepository.create({
        id: clientId,
        session_id,
        receipt_number: mockReceipt.receipt_number,
        subtotal: 0,
        discount: Number(discount),
        total: 0,
        balance: 0,
        status: "OPEN",
        table_note,
        synced: false,
      });
      
      setReceipts((prev) => [mockReceipt, ...prev]);
      return mockReceipt;
    }

    try {
      const receipt = await createReceiptService({ session_id, discount, table_note });
      
      // Store in local database
      await ReceiptRepository.create({
        ...receipt,
        synced: true,
      });
      
      setReceipts((prev) => [receipt, ...prev]);
      return receipt;
    } catch (err) {
      if (isNetworkError(err)) {
        const { clientId } = await enqueueMutation("CREATE_RECEIPT", { session_id, discount, table_note });
        await refreshQueueCount();
        
        const mockReceipt = {
          id: clientId,
          receipt_number: `OFFLINE-${clientId.slice(0, 6)}`,
          subtotal: 0,
          discount: Number(discount),
          total: 0,
          balance: 0,
          status: "OPEN",
          table_note,
          created_at: new Date().toISOString(),
          orders: [],
          payments: [],
          credit: null,
        };
        
        await ReceiptRepository.create({
          id: clientId,
          session_id,
          receipt_number: mockReceipt.receipt_number,
          subtotal: 0,
          discount: Number(discount),
          total: 0,
          balance: 0,
          status: "OPEN",
          table_note,
          synced: false,
        });
        
        setReceipts((prev) => [mockReceipt, ...prev]);
        return mockReceipt;
      }
      throw err;
    }
  };

  const startNewReceipt  = (receipt) => setActiveReceipt(receipt);
  const clearActiveReceipt = () => setActiveReceipt(null);

  const getMyPendingReceipts = async () => {
    if (!session) return [];
    try {
      return await fetchMyPendingReceipts(session.id);
    } catch (err) {
      return [];
    }
  };

  const deleteDraftReceipt = async (receiptId) => {
    try {
      await deleteDraftReceiptService(receiptId);
      setReceipts((prev) => prev.filter((r) => String(r.id) !== String(receiptId)));
      setCashierQueue((prev) => prev.filter((r) => String(r.id) !== String(receiptId)));
      setOpenReceipts((prev) => prev.filter((r) => String(r.id) !== String(receiptId)));
      setActiveReceipt((prev) => (String(prev?.id) === String(receiptId) ? null : prev));
      return true;
    } catch (err) {
      throw err;
    }
  };

  // ── Orders ────────────────────────────────────────────

  const createOrder = async (receiptId, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("CREATE_ORDER", { receipt_id: receiptId });
      await refreshQueueCount();
      const localOrder = await OrderRepository.create({
        id: clientId,
        receipt_id: receiptId,
        is_saved: false,
        is_refunded: false,
        synced: false,
      });
      return {
        id: localOrder.id,
        is_saved: false,
        is_refunded: false,
        created_at: localOrder.created_at,
        items: [],
      };
    }
    try {
      const order = await createOrderService(receiptId);
      // Persist locally so the order survives offline viewing
      try {
        const localOrder = await OrderRepository.create({
          id: order.id,
          receipt_id: receiptId,
          is_saved: order.is_saved,
          is_refunded: order.is_refunded,
          created_at: order.created_at,
          synced: true,
        });
        for (const item of order.items || []) {
          await OrderItemRepository.create({
            id: item.id,
            order_id: localOrder.id,
            product_id: item.product_id,
            product_name: item.product_name,
            quantity: item.quantity,
            listed_price: item.listed_price,
            final_price: item.final_price,
            line_total: item.line_total,
            price_overridden: item.price_overridden,
            price_override_reason: item.price_override_reason,
            synced: true,
          });
        }
      } catch (e) {
        console.warn("Failed to persist order locally:", e);
      }
      return order;
    } catch (err) {
      if (isNetworkError(err)) return createOrder(receiptId, true);
      throw err;
    }
  };

  const addOrderItem = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("ADD_ORDER_ITEM", input);
      await refreshQueueCount();
      const qty = Number(input.quantity);
      const price = Number(input.final_price);
      const product = input.product_id
        ? await ProductRepository.findById(String(input.product_id))
        : null;
      const localItem = await OrderItemRepository.create({
        id: clientId,
        order_id: input.order_id,
        product_id: input.product_id,
        product_name: input.product_name || product?.name || "Item",
        quantity: qty,
        listed_price: price,
        final_price: price,
        line_total: qty * price,
        price_overridden: Boolean(input.price_override_reason),
        price_override_reason: input.price_override_reason || null,
        synced: false,
      });
      await recalculateReceiptTotals(
        (await OrderRepository.findById(String(input.order_id)))?.receipt_id
      );
      return {
        id: localItem.id,
        product_id: localItem.product_id,
        product_name: localItem.product_name,
        quantity: localItem.quantity,
        listed_price: localItem.listed_price,
        final_price: localItem.final_price,
        line_total: localItem.line_total,
        price_overridden: localItem.price_overridden,
        price_override_reason: localItem.price_override_reason,
      };
    }
    try {
      const item = await addOrderItemService(input);
      OrderItemRepository.create({
        id: item.id,
        order_id: input.order_id,
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.quantity,
        listed_price: item.listed_price,
        final_price: item.final_price,
        line_total: item.line_total,
        price_overridden: item.price_overridden,
        price_override_reason: item.price_override_reason,
        synced: true,
      }).catch((e) => console.warn("Failed to persist order item locally:", e));
      return item;
    } catch (err) {
      if (isNetworkError(err)) return addOrderItem(input, true);
      throw err;
    }
  };

  const addMenuOrderItem = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("ADD_MENU_ORDER_ITEM", input);
      await refreshQueueCount();
      const qty = Number(input.quantity);
      const menuItem = await MenuRepository.findById(String(input.menu_item_id));
      const price = Number(menuItem?.price ?? 0);
      const localItem = await OrderItemRepository.create({
        id: clientId,
        order_id: input.order_id,
        product_id: menuItem?.product_id ?? null,
        product_name: menuItem?.name || "Menu Item",
        quantity: qty,
        listed_price: price,
        final_price: price,
        line_total: qty * price,
        price_overridden: false,
        menu_item_id: input.menu_item_id,
        synced: false,
      });
      await recalculateReceiptTotals(
        (await OrderRepository.findById(String(input.order_id)))?.receipt_id
      );
      return {
        id: localItem.id,
        product_id: localItem.product_id,
        product_name: localItem.product_name,
        quantity: localItem.quantity,
        listed_price: localItem.listed_price,
        final_price: localItem.final_price,
        line_total: localItem.line_total,
        price_overridden: false,
      };
    }
    try {
      const item = await addMenuOrderItemService(input);
      OrderItemRepository.create({
        id: item.id,
        order_id: input.order_id,
        product_id: item.product_id,
        product_name: item.product_name,
        quantity: item.quantity,
        listed_price: item.listed_price,
        final_price: item.final_price,
        line_total: item.line_total,
        price_overridden: item.price_overridden,
        price_override_reason: item.price_override_reason,
        menu_item_id: input.menu_item_id,
        synced: true,
      }).catch((e) => console.warn("Failed to persist menu order item locally:", e));
      return item;
    } catch (err) {
      if (isNetworkError(err)) return addMenuOrderItem(input, true);
      throw err;
    }
  };

  // ── Submit / Recall ───────────────────────────────────

  const replaceLocalReceiptOrders = async (receipt, synced = true) => {
    const receiptId = String(receipt.id);
    const localOrders = await OrderRepository.findByReceipt(receiptId);
    for (const order of localOrders) {
      const items = await OrderItemRepository.findByOrder(order.id);
      for (const item of items) {
        await OrderItemRepository.delete(item.id);
      }
      await OrderRepository.delete(order.id);
    }

    for (const order of receipt.orders ?? []) {
      const localOrder = await OrderRepository.create({
        id: order.id,
        receipt_id: receiptId,
        is_saved: order.is_saved ?? true,
        is_refunded: order.is_refunded ?? false,
        created_at: order.created_at,
        synced,
      });
      for (const item of order.items ?? []) {
        await OrderItemRepository.create({
          id: item.id,
          order_id: localOrder.id,
          product_id: item.product_id && String(item.product_id) !== "0"
            ? String(item.product_id)
            : null,
          product_name: item.product_name,
          quantity: item.quantity,
          listed_price: item.listed_price,
          final_price: item.final_price,
          line_total: item.line_total,
          price_overridden: item.price_overridden,
          price_override_reason: item.price_override_reason,
          menu_item_id: item.menu_item_id ?? null,
          synced,
        });
      }
    }
  };

  const persistSubmittedReceipt = async (receipt, { sessionId = null, synced = true } = {}) => {
    const receiptId = String(receipt.id);
    const existing = await ReceiptRepository.findById(receiptId);
    const createdById = receipt.created_by?.id ?? receipt.created_by ?? existing?.createdBy ?? null;
    const clientReceiptId = receipt.client_id ? String(receipt.client_id) : null;

    if (clientReceiptId && clientReceiptId !== receiptId) {
      const pendingLocal = await ReceiptRepository.findById(clientReceiptId);
      if (pendingLocal) {
        const pendingOrders = await OrderRepository.findByReceipt(clientReceiptId);
        for (const pendingOrder of pendingOrders) {
          const pendingItems = await OrderItemRepository.findByOrder(pendingOrder.id);
          for (const pendingItem of pendingItems) {
            await OrderItemRepository.delete(pendingItem.id);
          }
          await OrderRepository.delete(pendingOrder.id);
        }
        const pendingPayments = await PaymentRepository.findByReceipt(clientReceiptId);
        for (const pendingPayment of pendingPayments) {
          await PaymentRepository.delete(pendingPayment.id);
        }
        await ReceiptRepository.delete(clientReceiptId);
      }
    }

    if (existing) {
      await ReceiptRepository.update(receiptId, {
        status: receipt.status,
        subtotal: receipt.subtotal,
        discount: receipt.discount,
        total: receipt.total,
        balance: receipt.balance,
        table_note: receipt.table_note,
        submitted_at: receipt.submitted_at,
        cogs: receipt.cogs,
        created_by: createdById,
        synced,
      });
    } else {
      await ReceiptRepository.create({
        id: receipt.id,
        session_id: sessionId ?? receipt.session_id ?? null,
        receipt_number: receipt.receipt_number,
        subtotal: receipt.subtotal,
        discount: receipt.discount,
        total: receipt.total,
        balance: receipt.balance,
        status: receipt.status,
        table_note: receipt.table_note,
        submitted_at: receipt.submitted_at,
        cogs: receipt.cogs,
        created_by: createdById,
        created_at: receipt.created_at,
        synced,
      });
    }

    await replaceLocalReceiptOrders(receipt, synced);
  };

  const buildSubmitPosOrderItems = (cartItems = [], itemClientIds = {}) => {
    return cartItems.map((item) => {
      const key = item.key ?? `${item.menu_item_id ?? item.product_id ?? "item"}:${item.product_name}`;
      const clientId = itemClientIds[key] || Crypto.randomUUID();
      const menuItemId = item.menu_item_id && String(item.menu_item_id) !== "0"
        ? String(item.menu_item_id)
        : null;
      const cartProductId = item.product_id && String(item.product_id) !== "0"
        ? String(item.product_id)
        : null;
      const productId = menuItemId ? null : cartProductId;

      if (!menuItemId && !productId) {
        throw new Error(`Cannot submit "${item.product_name}": missing menu item or product.`);
      }

      const quantity = Number(item.quantity || 0);
      const finalPrice = Number(item.final_price ?? item.finalPrice ?? 0);
      const priceOverrideReason = item.price_override_reason ?? item.priceOverrideReason ?? null;
      const submitItem = { clientId, quantity };

      if (menuItemId) {
        submitItem.menuItemId = menuItemId;
        if (priceOverrideReason) {
          submitItem.finalPrice = finalPrice;
          submitItem.priceOverrideReason = priceOverrideReason;
        }
      } else {
        submitItem.productId = productId;
        submitItem.finalPrice = finalPrice;
        if (priceOverrideReason) submitItem.priceOverrideReason = priceOverrideReason;
      }

      return {
        submitItem,
        localItem: {
          id: clientId,
          client_id: clientId,
          product_id: cartProductId,
          product_name: item.product_name,
          quantity,
          listed_price: finalPrice,
          final_price: finalPrice,
          line_total: quantity * finalPrice,
          price_overridden: Boolean(priceOverrideReason),
          price_override_reason: priceOverrideReason,
          menu_item_id: menuItemId,
        },
      };
    });
  };

  const submitPosOrderOffline = async ({
    sessionId,
    receiptId = null,
    cartItems = [],
    discount = 0,
    tableNote = "",
    ids,
  }) => {
    const built = buildSubmitPosOrderItems(cartItems, ids.itemClientIds || {});
    const items = built.map((entry) => entry.submitItem);
    const localItems = built.map((entry) => entry.localItem);
    const subtotal = localItems.reduce((sum, item) => sum + Number(item.line_total || 0), 0);
    const numericDiscount = Number(discount || 0);
    const total = Math.max(0, subtotal - numericDiscount);
    const now = new Date().toISOString();

    let localReceipt;
    let queueClientId;

    if (receiptId) {
      const orderClientId = ids.orderClientId || Crypto.randomUUID();
      queueClientId = ids.queueClientId || Crypto.randomUUID();
      const existingReceipt = receipts.find((r) => String(r.id) === String(receiptId));
      localReceipt = {
        id: String(receiptId),
        receipt_number: existingReceipt?.receipt_number || `OFFLINE-${String(receiptId).slice(0, 6)}`,
        subtotal,
        discount: numericDiscount,
        total,
        balance: total,
        status: "PENDING",
        table_note: tableNote,
        created_at: existingReceipt?.created_at || now,
        submitted_at: now,
        created_by: existingReceipt?.created_by ?? null,
        orders: [{
          id: orderClientId,
          is_saved: true,
          is_refunded: false,
          created_at: now,
          created_by: null,
          items: localItems,
        }],
        payments: [],
        credit: null,
        _pendingSync: true,
      };

      await enqueueMutation("SUBMIT_POS_ORDER", {
        receiptId: String(receiptId),
        discount: numericDiscount,
        tableNote,
        orderClientId,
        items,
      }, { clientId: queueClientId });
    } else {
      const receiptClientId = ids.receiptClientId || Crypto.randomUUID();
      const orderClientId = ids.orderClientId || Crypto.randomUUID();
      queueClientId = receiptClientId;
      localReceipt = {
        id: receiptClientId,
        receipt_number: `OFFLINE-${receiptClientId.slice(0, 6)}`,
        subtotal,
        discount: numericDiscount,
        total,
        balance: total,
        status: "PENDING",
        table_note: tableNote,
        created_at: now,
        submitted_at: now,
        created_by: null,
        orders: [{
          id: orderClientId,
          is_saved: true,
          is_refunded: false,
          created_at: now,
          created_by: null,
          items: localItems,
        }],
        payments: [],
        credit: null,
        _pendingSync: true,
      };

      await enqueueMutation("SUBMIT_POS_ORDER", {
        sessionId: String(sessionId),
        discount: numericDiscount,
        tableNote,
        orderClientId,
        items,
      }, { clientId: receiptClientId });
    }

    await refreshQueueCount();
    await persistSubmittedReceipt(localReceipt, { sessionId, synced: false });

    if (cartItems.length > 0) {
      for (const item of cartItems) {
        if (item.product_id && item.product_id !== "0") {
          try {
            const localProduct = await ProductRepository.findById(String(item.product_id));
            if (localProduct?.auto_deduct_on_sale) {
              await ProductRepository.updateStock(String(item.product_id), -Number(item.quantity || 1));
            }
          } catch (err) {
            console.warn("Could not update local product stock offline:", err);
          }
        }
      }
      loadProducts().catch((err) => console.warn("Failed to refresh products after offline POS submit:", err));
    }

    setReceipts((prev) => {
      const exists = prev.some((r) => String(r.id) === String(localReceipt.id));
      if (exists) return prev.map((r) => (String(r.id) === String(localReceipt.id) ? localReceipt : r));
      return [localReceipt, ...prev];
    });

    return localReceipt;
  };

  const submitPosOrder = async ({
    sessionId,
    receiptId = null,
    cartItems = [],
    discount = 0,
    tableNote = "",
    clientIds = null,
  } = {}, forceOffline = false) => {
    if (!cartItems?.length) throw new Error("Cart is empty.");

    const ids = {
      receiptClientId: clientIds?.receiptClientId || Crypto.randomUUID(),
      orderClientId: clientIds?.orderClientId || Crypto.randomUUID(),
      queueClientId: clientIds?.queueClientId || Crypto.randomUUID(),
      itemClientIds: clientIds?.itemClientIds || {},
    };

    const offlineReceiptRef = receiptId && !/^\d+$/.test(String(receiptId));
    if (forceOffline || !isOnline || offlineReceiptRef) {
      return submitPosOrderOffline({ sessionId, receiptId, cartItems, discount, tableNote, ids });
    }

    const built = buildSubmitPosOrderItems(cartItems, ids.itemClientIds);
    const items = built.map((entry) => entry.submitItem);

    try {
      const receipt = await submitPosOrderService({
        sessionId: receiptId ? null : sessionId,
        receiptId,
        discount,
        tableNote,
        clientId: receiptId ? null : ids.receiptClientId,
        orderClientId: ids.orderClientId,
        items,
      });

      await persistSubmittedReceipt(receipt, { sessionId, synced: true })
        .catch((err) => console.warn("Failed to persist submitted POS receipt locally:", err));

      const pendingClientId = receipt.client_id ? String(receipt.client_id) : null;
      setReceipts((prev) => {
        const withoutPending = prev.filter((r) =>
          String(r.id) !== String(receipt.id) &&
          (!pendingClientId || String(r.id) !== pendingClientId)
        );
        const exists = withoutPending.some((r) => String(r.id) === String(receipt.id));
        if (exists) return withoutPending.map((r) => (String(r.id) === String(receipt.id) ? receipt : r));
        return [receipt, ...withoutPending];
      });

      Promise.all([loadProducts(), refreshMenu()])
        .catch((err) => console.warn("Background POS refresh failed:", err));

      return receipt;
    } catch (err) {
      if (isNetworkError(err)) {
        return submitPosOrderOffline({ sessionId, receiptId, cartItems, discount, tableNote, ids });
      }
      throw err;
    }
  };

  // ── Non-POS Sale ─────────────────────────────────────
  // Requires connectivity — the backend infers COGS from live
  // stock movement data, so there is no offline equivalent.

  const submitNonPosSale = async ({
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
  } = {}) => {
    if (!isOnline) {
      throw new Error("Non-POS sales require an internet connection.");
    }
    if (!sessionId) throw new Error("No active POS session.");

    const result = await submitNonPosSaleService({
      sessionId,
      totalAmount,
      stockReasonId,
      stockMovementIds,
      occurredAfter,
      occurredBefore,
      discount,
      tableNote,
      clientId: clientId || Crypto.randomUUID(),
      orderClientId: orderClientId || Crypto.randomUUID(),
      allowVariance,
    });

    // The backend created a real receipt — reflect it locally so it
    // shows up in the session's receipt list / cashier queue.
    const receipt = result.receipt;
    if (receipt) {
      await persistSubmittedReceipt(receipt, { sessionId, synced: true })
        .catch((err) => console.warn("Failed to persist non-POS receipt locally:", err));
      setReceipts((prev) => {
        const exists = prev.some((r) => String(r.id) === String(receipt.id));
        if (exists) return prev.map((r) => (String(r.id) === String(receipt.id) ? receipt : r));
        return [receipt, ...prev];
      });
    }

    return result;
  };

  const submitOrder = async (receiptId, cartItems = [], forceOffline = false) => {
    if (forceOffline || !isOnline) {
      await enqueueMutation("SUBMIT_ORDER", { receipt_id: receiptId });
      await refreshQueueCount();

      // Deduct local stock for inventory-tracked products while offline
      if (cartItems && cartItems.length > 0) {
        for (const item of cartItems) {
          if (item.product_id && item.product_id !== "0") {
            try {
              const localProduct = await ProductRepository.findById(String(item.product_id));
              if (localProduct?.auto_deduct_on_sale) {
                await ProductRepository.updateStock(String(item.product_id), -Number(item.quantity || 1));
              }
            } catch (err) {
              console.warn("Could not update local product stock offline:", err);
            }
          }
        }
        await loadProducts();
      }

      // Mark local orders as saved and receipt as PENDING
      const localOrders = await OrderRepository.findByReceipt(receiptId);
      for (const o of localOrders) {
        await OrderRepository.markSaved(o.id);
      }
      await ReceiptRepository.update(String(receiptId), {
        status: "PENDING",
        submitted_at: new Date().toISOString(),
        synced: false,
      });
      const totals = await recalculateReceiptTotals(receiptId);

      const localReceipt = receipts.find((r) => String(r.id) === String(receiptId));
      const updatedReceipt = localReceipt
        ? {
            ...localReceipt,
            status: "PENDING",
            balance: totals?.balance ?? localReceipt.balance,
          }
        : null;
      setReceipts((prev) =>
        prev.map((r) =>
          String(r.id) === String(receiptId)
            ? { ...r, status: "PENDING", balance: updatedReceipt?.balance ?? r.balance }
            : r
        )
      );
      return updatedReceipt;
    }
    try {
      const updated = await submitOrderService(receiptId);
      setReceipts((prev) => {
        const exists = prev.some((r) => String(r.id) === String(updated.id));
        if (exists) return prev.map((r) => (String(r.id) === String(updated.id) ? updated : r));
        return [updated, ...prev.filter((r) => String(r.id) !== String(updated.id))];
      });
      await Promise.all([loadProducts(), refreshMenu()]);
      return updated;
    } catch (err) {
      if (isNetworkError(err)) return submitOrder(receiptId, cartItems, true);
      throw err;
    }
  };

  const recallOrder = async (receiptId, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      await enqueueMutation("RECALL_ORDER", { receipt_id: String(receiptId) });
      await refreshQueueCount();
      const localOrders = await OrderRepository.findByReceipt(receiptId);
      for (const o of localOrders) {
        await OrderRepository.markUnsaved?.(o.id).catch(() => {});
      }
      await ReceiptRepository.update(String(receiptId), {
        status: "OPEN",
        submitted_at: null,
        synced: false,
      }).catch((e) => console.warn("Failed to update local receipt recall:", e));
      const localReceipt = receipts.find((r) => String(r.id) === String(receiptId));
      if (localReceipt) {
        replaceReceipt({ ...localReceipt, status: "OPEN" });
        setCashierQueue((prev) => prev.filter((r) => String(r.id) !== String(receiptId)));
      }
      return localReceipt ? { ...localReceipt, status: "OPEN" } : null;
    }
    try {
      const updated = await recallOrderService(receiptId);
      replaceReceipt(updated);
      setCashierQueue((prev) => prev.filter((r) => String(r.id) !== String(updated.id)));
      return updated;
    } catch (err) {
      if (isNetworkError(err)) return recallOrder(receiptId, true);
      throw err;
    }
  };

  // ── Payment ───────────────────────────────────────────

  const acceptPayment = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      // Cashier must be on duty — verified against local pos_sessions
      const activeSession = await getActiveSessionLocal();
      if (!activeSession?.is_active) {
        throw new Error("No active POS session. Cashier must be on duty to accept payments.");
      }
      const clientId = input.clientId || Crypto.randomUUID();
      await enqueueMutation("ACCEPT_PAYMENT", input, { clientId });
      await refreshQueueCount();
      const localPayment = await PaymentRepository.create({
        id: clientId,
        receipt_id: input.receipt_id,
        method: input.method,
        amount: Number(input.amount),
        received_by: activeSession.employee?.id ?? null,
        synced: false,
      });
      const totals = await recalculateReceiptTotals(input.receipt_id);
      const newStatus = totals && totals.balance <= 0 ? "PAID" : "PENDING";
      if (totals) {
        await ReceiptRepository.update(String(input.receipt_id), {
          status: newStatus,
          synced: false,
        });
      }
      const offlinePayment = {
        id: localPayment.id,
        method: localPayment.method,
        amount: localPayment.amount,
        created_at: localPayment.created_at,
        received_by: activeSession.employee
          ? { id: activeSession.employee.id, name: activeSession.employee.name }
          : null,
      };
      setReceipts((prev) =>
        prev.map((r) =>
          String(r.id) === String(input.receipt_id)
            ? { ...r, status: newStatus, balance: totals?.balance ?? r.balance }
            : r
        )
      );
      return offlinePayment;
    }
    const clientId = input.clientId || Crypto.randomUUID();
    try {
      const payment = await acceptPaymentService({
        ...input,
        clientId,
      });
      // Persist payment locally and update the receipt row
      PaymentRepository.create({
        id: payment.id,
        receipt_id: input.receipt_id,
        method: payment.method,
        amount: payment.amount,
        received_by: payment.received_by?.id ?? null,
        created_at: payment.created_at,
        synced: true,
      }).catch((e) => console.warn("Failed to persist payment locally:", e));
      ReceiptRepository.findById(String(input.receipt_id))
        .then((r) => {
          if (r) {
            const newBalance = Math.max(0, Number(r.balance ?? 0) - Number(payment.amount ?? 0));
            return ReceiptRepository.update(String(input.receipt_id), {
              balance: newBalance,
              status: newBalance <= 0 ? "PAID" : r.status,
            });
          }
        })
        .catch((e) => console.warn("Failed to update local receipt after payment:", e));
      await Promise.all([loadCashierData(), loadReceipts(), loadProducts(), refreshMenu()]);
      return payment;
    } catch (err) {
      if (isNetworkError(err)) return acceptPayment({ ...input, clientId }, true);
      throw err;
    }
  };

  const createCredit = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const clientId = input.clientId || Crypto.randomUUID();
      await enqueueMutation("CREATE_CREDIT", {
        receipt_id: String(input.receipt_id),
        customer_name: input.customer_name,
        customer_phone: input.customer_phone ?? null,
        due_date: input.due_date ?? null,
      }, { clientId });
      await refreshQueueCount();
      const localCredit = await CreditAccountRepository.create({
        id: clientId,
        receipt_id: String(input.receipt_id),
        customer_name: input.customer_name,
        customer_phone: input.customer_phone ?? null,
        credit_amount: 0,
        due_date: input.due_date ?? null,
        is_settled: false,
        synced: false,
      }).catch((e) => {
        console.warn("Failed to persist offline credit locally:", e);
        return null;
      });
      // Reflect credit status on the local receipt
      await ReceiptRepository.update(String(input.receipt_id), {
        status: "CREDIT",
        synced: false,
      }).catch(() => {});
      setReceipts((prev) =>
        prev.map((r) => (String(r.id) === String(input.receipt_id) ? { ...r, status: "CREDIT" } : r))
      );
      return localCredit;
    }
    const clientId = input.clientId || Crypto.randomUUID();
    try {
      const credit = await createCreditService({
        ...input,
        clientId,
      });
      await Promise.all([loadCashierData(), loadReceipts(), loadProducts(), refreshMenu()]);
      return credit;
    } catch (err) {
      if (isNetworkError(err)) return createCredit({ ...input, clientId }, true);
      throw err;
    }
  };

  const settleCredit = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const clientId = input.clientId || Crypto.randomUUID();
      await enqueueMutation("SETTLE_CREDIT", {
        credit_id: String(input.credit_id),
        amount: Number(input.amount),
        method: input.method,
      }, { clientId });
      await refreshQueueCount();
      const credit = await CreditAccountRepository.findById(String(input.credit_id));
      if (credit) {
        await CreditAccountRepository.update(String(input.credit_id), {
          is_settled: true,
          settled_at: new Date().toISOString(),
          synced: false,
        }).catch((e) => console.warn("Failed to update local credit:", e));
      }
      // Record a local payment row so cash position reflects the settlement
      if (credit?.receipt_id) {
        await PaymentRepository.create({
          id: clientId,
          receipt_id: credit.receipt_id,
          method: input.method,
          amount: Number(input.amount),
          received_by: null,
          created_at: new Date().toISOString(),
          synced: false,
        }).catch((e) => console.warn("Failed to persist offline credit payment:", e));
      }
      setUnsettledCredits((prev) =>
        prev.filter((c) => String(c.id) !== String(input.credit_id))
      );
      return { id: clientId, method: input.method, amount: Number(input.amount) };
    }
    const clientId = input.clientId || Crypto.randomUUID();
    try {
      const payment = await settleCreditService({
        ...input,
        clientId,
      });
      await Promise.all([loadUnsettledCredits(), loadReceipts()]);
      return payment;
    } catch (err) {
      if (isNetworkError(err)) return settleCredit({ ...input, clientId }, true);
      throw err;
    }
  };

  // ── Cash movements / cash position ────────────────

  const loadCashMovements = useCallback(async (sessionId = session?.id) => {
    if (!sessionId) {
      setCashMovements([]);
      return [];
    }
    try {
      const server = await fetchCashMovements({ posSessionId: sessionId, limit: 200 });
      const local = await CashMovementRepository.findBySession(sessionId).catch(() => []);
      const pending = local.filter(
        (l) => !l.synced &&
          !server.some((s) => String(s.id) === String(l.id) || (s.client_id && String(s.client_id) === String(l.id)))
      );
      const merged = [
        ...server.map((m) => ({ ...m, _pendingSync: false })),
        ...pending.map((m) => ({ ...m, _pendingSync: true })),
      ];
      merged.sort(
        (a, b) =>
          new Date(b.occurred_at || b.created_at || 0).getTime() -
          new Date(a.occurred_at || a.created_at || 0).getTime()
      );
      setCashMovements(merged);
      return merged;
    } catch (err) {
      // Offline / permission failure — show local rows only
      try {
        const local = await CashMovementRepository.findBySession(sessionId);
        const mapped = local
          .map((m) => ({ ...m, _pendingSync: !m.synced }))
          .sort(
            (a, b) =>
              new Date(b.occurred_at || b.created_at || 0).getTime() -
              new Date(a.occurred_at || a.created_at || 0).getTime()
          );
        setCashMovements(mapped);
        return mapped;
      } catch (e) {
        console.warn("Failed to load local cash movements:", e);
        setCashMovements([]);
        return [];
      }
    }
  }, [session?.id]);

  // Local approximation of the backend cashPositionReport for offline /
  // missing reports.view_cash permission. Mirrors backend filters:
  // CASH payments on session receipts + CASH movements IN - OUT
  // - CASH salary/expense payments not already recorded as movements.
  const computeLocalCashPosition = async (sessionId) => {
    const sess = await SessionRepository.findById(String(sessionId));
    const openingCash = Number(sess?.opening_cash ?? session?.opening_cash ?? 0);
    const closingCash = sess?.closing_cash != null
      ? Number(sess.closing_cash)
      : (session?.id && String(session.id) === String(sessionId) ? Number(session.closing_cash ?? 0) : 0);

    const receipts = await ReceiptRepository.findBySession(String(sessionId)).catch(() => []);
    const eligibleStatuses = new Set(["PAID", "OPEN", "CREDIT", "REFUNDED"]);

    let cashSales = 0;
    for (const r of receipts) {
      if (!eligibleStatuses.has(r.status)) continue;
      const payments = await PaymentRepository.findByReceipt(r.id).catch(() => []);
      cashSales += payments
        .filter((p) => String(p.method).toUpperCase() === "CASH")
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    }

    const movements = await CashMovementRepository.findBySession(String(sessionId)).catch(() => []);
    let cashIn = 0;
    let cashOut = 0;
    const outByCategory = {};
    const linkedExpensePaymentIds = new Set();
    const linkedSalaryPaymentIds = new Set();
    for (const m of movements) {
      if (String(m.method || "CASH").toUpperCase() !== "CASH") continue;
      const amt = Number(m.amount || 0);
      if (m.direction === "IN") {
        cashIn += amt;
      } else {
        cashOut += amt;
        outByCategory[m.category] = (outByCategory[m.category] || 0) + amt;
      }
      if (m.expense_payment_id) linkedExpensePaymentIds.add(String(m.expense_payment_id));
      if (m.salary_payment_id) linkedSalaryPaymentIds.add(String(m.salary_payment_id));
    }

    // Salary/expense cash-outs have no pos_session_id — attribute by
    // paid_at inside the session window, excluding payments already
    // represented as cash_movements.
    const openedMs = sess?.opened_at ? new Date(sess.opened_at).getTime() : null;
    const closedMs = sess?.closed_at ? new Date(sess.closed_at).getTime() : Date.now();
    const inWindow = (iso) => {
      const t = iso ? new Date(iso).getTime() : null;
      return t != null && openedMs != null && t >= openedMs && t < closedMs;
    };

    const [salaryPayments, expensePayments] = await Promise.all([
      SalaryPaymentRepository.findAll().catch(() => []),
      ExpensePaymentRepository.findAll().catch(() => []),
    ]);

    let salaryCashOut = 0;
    for (const sp of salaryPayments) {
      if (linkedSalaryPaymentIds.has(String(sp.id))) continue;
      if (String(sp.payment_method || "").toUpperCase() !== "CASH") continue;
      if (!inWindow(sp.paid_at)) continue;
      salaryCashOut += Number(sp.amount || 0);
    }

    let expenseCashOut = 0;
    for (const ep of expensePayments) {
      if (linkedExpensePaymentIds.has(String(ep.id))) continue;
      const method = ep.method != null && ep.method !== ""
        ? String(ep.method).toUpperCase()
        : "CASH";
      if (method !== "CASH") continue;
      const attributed = String(ep.pos_session_id) === String(sessionId)
        || inWindow(ep.paid_at);
      if (attributed) expenseCashOut += Number(ep.amount || 0);
    }

    const expectedCash = openingCash + cashSales + cashIn - cashOut - salaryCashOut - expenseCashOut;
    return {
      opening_cash: openingCash,
      cash_sales: cashSales,
      cash_in_movements: cashIn,
      cash_out_movements: cashOut,
      salary_cash_out: salaryCashOut,
      expense_cash_out: expenseCashOut,
      expected_cash: expectedCash,
      closing_cash: closingCash,
      // variance = closing_cash - expected_cash (positive = overage)
      variance: closingCash - expectedCash,
      out_by_category: Object.entries(outByCategory).map(([category, amount]) => ({
        category,
        amount,
      })),
      _localEstimate: true,
    };
  };

  const loadCashPosition = useCallback(async ({ posSessionId = null, startDate = null, endDate = null } = {}) => {
    const sid = posSessionId ?? session?.id;
    if (!sid) {
      setCashPosition(null);
      return null;
    }
    if (isOnline) {
      try {
        const report = await fetchCashPositionReport({
          posSessionId: sid,
          startDate,
          endDate,
        });
        if (report) {
          setCashPosition(report);
          return report;
        }
      } catch (err) {
        // reports.view_cash permission missing or network error — fall back
        console.warn("cashPositionReport unavailable, using local estimate:", err);
      }
    }
    const local = await computeLocalCashPosition(sid);
    setCashPosition(local);
    return local;
  }, [session?.id, isOnline]);

  const recordCashMovement = async (input, forceOffline = false) => {
    // One clientId per logical movement — reused if we fall back to the
    // offline queue so the backend dedupes on client_id.
    const clientId = input.clientId || Crypto.randomUUID();
    const posSessionId = input.pos_session_id
      ? String(input.pos_session_id)
      : (session?.id ? String(session.id) : null);

    if (forceOffline || !isOnline) {
      await enqueueMutation("RECORD_CASH_MOVEMENT", {
        pos_session_id: posSessionId,
        direction: input.direction,
        category: input.category,
        amount: Number(input.amount),
        method: input.method ?? null,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        occurred_at: input.occurred_at || null,
      }, { clientId });
      await refreshQueueCount();
      const local = await CashMovementRepository.create({
        id: clientId,
        pos_session_id: posSessionId,
        recorded_by_id: null,
        direction: input.direction,
        category: input.category,
        amount: Number(input.amount),
        method: input.method ?? null,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        occurred_at: input.occurred_at || new Date().toISOString(),
        is_backdated: Boolean(input.is_backdated),
        synced: false,
      }).catch((e) => {
        console.warn("Failed to persist offline cash movement:", e);
        return null;
      });
      if (local) {
        setCashMovements((prev) => [{ ...local, _pendingSync: true }, ...prev]);
      }
      return local;
    }

    try {
      const movement = await recordCashMovementService({
        direction:     input.direction,
        category:      input.category,
        amount:        Number(input.amount),
        method:        input.method ?? "CASH",
        pos_session_id: posSessionId,
        reference:     input.reference ?? null,
        notes:         input.notes ?? null,
        occurred_at:   input.occurred_at || null,
        clientId,
      });
      const local = await CashMovementRepository.create({
        id: movement.id,
        pos_session_id: movement.pos_session_id ?? posSessionId,
        recorded_by_id: movement.recorded_by?.id ?? null,
        direction: movement.direction,
        category: movement.category,
        amount: movement.amount,
        method: movement.method ?? null,
        reference: movement.reference ?? null,
        notes: movement.notes ?? null,
        occurred_at: movement.occurred_at ?? new Date().toISOString(),
        is_backdated: Boolean(movement.is_backdated),
        synced: true,
      }).catch((e) => {
        console.warn("Failed to persist cash movement locally:", e);
        return null;
      });
      const row = local
        ? { ...local, client_id: movement.client_id ?? clientId, _pendingSync: false }
        : { ...movement, _pendingSync: false };
      setCashMovements((prev) => {
        const exists = prev.some((m) => String(m.id) === String(row.id));
        if (exists) return prev.map((m) => (String(m.id) === String(row.id) ? row : m));
        return [row, ...prev];
      });
      return movement;
    } catch (err) {
      if (isNetworkError(err)) return recordCashMovement({ ...input, clientId }, true);
      throw err;
    }
  };

  const refundReceipt = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      await enqueueMutation("REFUND_RECEIPT", {
        receipt_id: input.receipt_id,
        reason: input.reason,
        restock_inventory: Boolean(input.restock_inventory),
        refund_method: input.refund_method ?? input.refundMethod ?? null,
      });
      await refreshQueueCount();
      if (input.restock_inventory) {
        const receipt = receipts.find((r) => String(r.id) === String(input.receipt_id));
        for (const item of receipt?.orders?.flatMap((order) => order.items || []) || []) {
          const product = item.product_id && await ProductRepository.findById(String(item.product_id));
          if (product?.auto_deduct_on_sale) {
            await ProductRepository.updateStock(String(item.product_id), Number(item.quantity || 0));
          }
        }
      }
      const localReceipt = receipts.find((r) => String(r.id) === String(input.receipt_id));
      if (localReceipt) replaceReceipt({ ...localReceipt, status: "REFUNDED" });
      ReceiptRepository.update(String(input.receipt_id), {
        status: "REFUNDED",
        synced: false,
      }).catch((e) => console.warn("Failed to update local receipt refund:", e));
      await loadProducts();
      return;
    }
    try {
      const updated = await refundReceiptService({
        ...input,
        refund_method: input.refund_method ?? input.refundMethod ?? null,
      });
      replaceReceipt(updated);
      setCashierQueue((prev) => prev.filter((r) => String(r.id) !== String(updated.id)));
      setOpenReceipts((prev) => prev.filter((r) => String(r.id) !== String(updated.id)));
      await Promise.all([loadProducts(), refreshMenu()]);
      return updated;
    } catch (err) {
      if (isNetworkError(err)) return refundReceipt(input, true);
      throw err;
    }
  };

  // ── Summaries ─────────────────────────────────────────

  const getSummary = useCallback(() => {
    const todayReceipts = receipts.filter((r) => isToday(r.created_at));
    const totalSales   = todayReceipts
      .filter((r) => r.status === "PAID")
      .reduce((sum, r) => sum + r.total, 0);
    const pendingCount = todayReceipts.filter((r) => r.status === "PENDING").length;
    const openCount    = todayReceipts.filter((r) => r.status === "OPEN").length;
    const creditCount  = todayReceipts.filter((r) => r.status === "CREDIT").length;
    const todayCount   = todayReceipts.length;
    return { totalSales, pendingCount, openCount, creditCount, todayCount };
  }, [receipts]);

  const getCashierSummary = useCallback(() => {
    const queueCount = cashierQueue.filter((r) => isToday(r.created_at)).length;
    const openCount  = openReceipts.filter((r) => isToday(r.created_at)).length;
    const paidToday  = receipts
      .filter((r) => isToday(r.created_at))
      .filter((r) => r.status === "PAID")
      .reduce((sum, r) => sum + r.total, 0);
    return { queueCount, openCount, paidToday };
  }, [cashierQueue, openReceipts, receipts]);

  useEffect(() => { loadSession(); }, []);

  useEffect(() => {
    if (isOnline && !isSyncing) {
      loadSession();
      loadCashierData();
      loadUnsettledCredits();
    }
  }, [isOnline, isSyncing]);

  const value = useMemo(
    () => ({
      session, receipts, cashierQueue, openReceipts,
      unsettledCredits, activeReceipt, loading, cashierLoading,
      loadSession, loadReceipts, loadCashierData, loadUnsettledCredits,
      openSession, closeSession,
      createReceipt, startNewReceipt, clearActiveReceipt, getMyPendingReceipts,
      deleteDraftReceipt,
      createOrder, addOrderItem, addMenuOrderItem,
      submitOrder, submitPosOrder, submitNonPosSale, recallOrder,
      acceptPayment, createCredit, settleCredit, refundReceipt, recordCashMovement,
      cashMovements, cashPosition, loadCashMovements, loadCashPosition,
      getSummary, getCashierSummary, getActiveSession: getActiveSessionLocal,
    }),
    [
      session, receipts, cashierQueue, openReceipts,
      unsettledCredits, activeReceipt, loading, cashierLoading,
      cashMovements, cashPosition,
    ]
  );

  return (
    <POSContext.Provider value={value}>
      {children}
    </POSContext.Provider>
  );
};
