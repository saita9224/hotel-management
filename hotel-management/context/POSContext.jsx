// context/POSContext.jsx

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
} from "react";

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
  recallOrderService,
  acceptPaymentService,
  createCreditService,
  settleCreditService,
  refundReceiptService,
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
      SessionRepository.upsert({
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
      const { clientId } = await enqueueMutation("ACCEPT_PAYMENT", input);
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
    try {
      const payment = await acceptPaymentService(input);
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
      if (isNetworkError(err)) return acceptPayment(input, true);
      throw err;
    }
  };

  const createCredit = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("CREATE_CREDIT", {
        receipt_id: String(input.receipt_id),
        customer_name: input.customer_name,
        customer_phone: input.customer_phone ?? null,
        due_date: input.due_date ?? null,
      });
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
    try {
      const credit = await createCreditService(input);
      await Promise.all([loadCashierData(), loadReceipts(), loadProducts(), refreshMenu()]);
      return credit;
    } catch (err) {
      if (isNetworkError(err)) return createCredit(input, true);
      throw err;
    }
  };

  const settleCredit = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("SETTLE_CREDIT", {
        credit_id: String(input.credit_id),
        amount: Number(input.amount),
        method: input.method,
      });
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
    try {
      const payment = await settleCreditService(input);
      await Promise.all([loadUnsettledCredits(), loadReceipts()]);
      return payment;
    } catch (err) {
      if (isNetworkError(err)) return settleCredit(input, true);
      throw err;
    }
  };

  const recordCashMovement = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("RECORD_CASH_MOVEMENT", {
        pos_session_id: input.pos_session_id ? String(input.pos_session_id) : (session?.id ? String(session.id) : null),
        direction: input.direction,
        category: input.category,
        amount: Number(input.amount),
        method: input.method ?? null,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
      });
      await refreshQueueCount();
      const local = await CashMovementRepository.create({
        id: clientId,
        pos_session_id: input.pos_session_id ? String(input.pos_session_id) : (session?.id ? String(session.id) : null),
        recorded_by_id: null,
        direction: input.direction,
        category: input.category,
        amount: Number(input.amount),
        method: input.method ?? null,
        reference: input.reference ?? null,
        notes: input.notes ?? null,
        occurred_at: new Date().toISOString(),
        synced: false,
      }).catch((e) => {
        console.warn("Failed to persist offline cash movement:", e);
        return null;
      });
      return local;
    }
    // Online path: no dedicated REST/GraphQL service exists yet in posService;
    // route through the same sync mutation so behavior is consistent.
    return recordCashMovement(input, true);
  };

  const refundReceipt = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      await enqueueMutation("REFUND_RECEIPT", {
        receipt_id: input.receipt_id,
        reason: input.reason,
        restock_inventory: Boolean(input.restock_inventory),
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
      const updated = await refundReceiptService(input);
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
      submitOrder, recallOrder,
      acceptPayment, createCredit, settleCredit, refundReceipt, recordCashMovement,
      getSummary, getCashierSummary,
    }),
    [
      session, receipts, cashierQueue, openReceipts,
      unsettledCredits, activeReceipt, loading, cashierLoading,
    ]
  );

  return (
    <POSContext.Provider value={value}>
      {children}
    </POSContext.Provider>
  );
};
