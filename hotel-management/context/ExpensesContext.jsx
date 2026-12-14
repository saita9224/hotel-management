// context/ExpensesContext.jsx

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
} from "react";

import { useMenu } from "./MenuContext";
import { useOffline } from "./OfflineContext";
import { enqueueMutation } from "../database/syncQueue";
import { ExpenseRepository } from "../database/repositories/expenseRepository";
import { ProductRepository } from "../database/repositories/productRepository";
import { ExpensePaymentRepository } from "../database/repositories/expensePaymentRepository";
import { SessionRepository } from "../database/repositories/sessionRepository";

import {
  fetchAllExpenses,
  fetchAllPayments,
  fetchSuppliers,
  fetchExpensesBySupplier,
  fetchExpensesByItem,
  fetchExpensesByProduct,
  fetchExpenseDetails,
  createExpenseService,
  payBalanceService,
} from "../services/expenseService";

const ExpensesContext = createContext();

export const useExpenses = () => useContext(ExpensesContext);

const isNetworkError = (error) =>
  /network|failed to fetch|timed?\s*out|unreachable/i.test(String(error?.message || ""));

// Expense cash must come out of an open POS session's drawer so that
// per-session variance and cash position stay accurate.
const NO_SESSION_MESSAGE =
  "No POS session is open. Open a session before recording expense payments.";

const requireActiveSession = async () => {
  const session = await SessionRepository.getActive().catch(() => null);
  if (!session) throw new Error(NO_SESSION_MESSAGE);
  return session;
};

export const ExpensesProvider = ({ children }) => {
  const [expenses, setExpenses]   = useState([]);
  const [payments, setPayments]   = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading]     = useState(false);

  const { refreshMenu } = useMenu();
  const { isOnline, isSyncing, refreshQueueCount } = useOffline();

  // =====================================================
  // LOAD ALL EXPENSES + PAYMENTS
  // =====================================================

  const loadExpenses = async () => {
    try {
      setLoading(true);
      // Try to load from server first if online
      if (isOnline) {
        try {
          const expenseData = await fetchAllExpenses();
          // Sync server data to local database — isolate per-record failures
          for (const expense of expenseData) {
            try {
              const existing = await ExpenseRepository.findById(expense.id);
              if (existing) {
                // Server is source of truth EXCEPT for records with
                // pending local changes (offline payment/creation) —
                // those must not be clobbered by a stale server pull.
                if (existing.synced === false) continue;
                await ExpenseRepository.update(expense.id, expense);
              } else {
                await ExpenseRepository.create({ ...expense, synced: true });
              }
            } catch (recordErr) {
              console.warn("Failed to sync expense record:", expense?.id, recordErr);
            }
          }
        } catch (expenseErr) {
          console.error("Failed to fetch/sync expenses from server:", expenseErr);
        }
        try {
          const paymentData = await fetchAllPayments();
          setPayments(paymentData);
          // Persist payments locally — cash position / session variance
          // reports read expense_payments from WatermelonDB.
          await ExpensePaymentRepository.syncFromServer(paymentData);
        } catch (paymentErr) {
          console.error("Failed to fetch payments:", paymentErr);
        }
      }
      // Load from local database
      const localData = await ExpenseRepository.findAll();
      setExpenses(localData);
    } catch (error) {
      console.error("loadExpenses failed:", error);
      // Fallback to local data if server fails
      try {
        const localData = await ExpenseRepository.findAll();
        setExpenses(localData);
      } catch (localError) {
        console.error("Failed to load expenses from local database:", localError);
      }
    } finally {
      setLoading(false);
    }
  };

  // =====================================================
  // LOAD SUPPLIERS
  // =====================================================

  const loadSuppliers = async () => {
    try {
      const data = await fetchSuppliers();
      setSuppliers(data);
    } catch (error) {
      // Error handling
    }
  };

  useEffect(() => {
    if (isOnline && !isSyncing) loadExpenses();
  }, [isOnline, isSyncing]);

  // =====================================================
  // SEARCH FUNCTIONS
  // =====================================================

  const getExpensesBySupplier = async (supplierId) =>
    await fetchExpensesBySupplier(supplierId);

  const getExpensesByItem = async (itemName) =>
    await fetchExpensesByItem(itemName);

  const getExpensesByProduct = async (productId) =>
    await fetchExpensesByProduct(productId);

  const getExpenseDetails = async (expenseId) =>
    await fetchExpenseDetails(expenseId);

  // =====================================================
  // CREATE EXPENSE
  // =====================================================

  const createExpense = async (input, forceOffline = false) => {
    if (forceOffline || !isOnline) {
      const total = Number(input.quantity) * Number(input.unit_price);
      const paid = input.amount_paid !== undefined ? Number(input.amount_paid) : total;
      const balance = Math.max(0, total - paid);
      const isFullyPaid = balance <= 0;

      // Cash paid at creation must come out of an open session's drawer.
      let posSessionId = null;
      if (paid > 0) {
        const session = await requireActiveSession();
        posSessionId = session.id;
      }

      const payload = {
        ...input,
        amount_paid: paid,
        ...(posSessionId ? { pos_session_id: posSessionId } : {}),
      };

      const { clientId } = await enqueueMutation("CREATE_EXPENSE", payload);
      await refreshQueueCount();
      
      let matchedProduct = null;
      if (!input.is_overhead && input.inventory_action === "ADD_EXISTING") {
        try {
          const localProducts = await ProductRepository.findAll();
          const normName = String(input.item_name || "").trim().toLowerCase();
          matchedProduct = localProducts.find(
            (p) => p.name && p.name.trim().toLowerCase() === normName
          ) || null;
        } catch (e) {
          console.warn("Failed to match product locally:", e);
        }
      }

      if (input.inventory_action === "ADD_EXISTING" && input.inventory_product_id) {
        // Stock is stored in base units — convert when a packaging
        // label was selected (e.g. 2 crates × 30 = 60 pieces).
        let baseQty = Number(input.quantity);
        if (input.packaging) {
          try {
            const prod = await ProductRepository.findById(input.inventory_product_id);
            const pk = (prod?.packagings || []).find(
              (p) => String(p.label).toLowerCase() === String(input.packaging).toLowerCase()
            );
            if (pk) baseQty = Number(input.quantity) * (Number(pk.quantity_in_base) || 1);
          } catch (e) {
            console.warn("Failed to resolve packaging factor:", e);
          }
        }
        await ProductRepository.updateStock(input.inventory_product_id, baseQty);
      } else if (input.inventory_action === "CREATE_PRODUCT") {
        const createdProduct = await ProductRepository.create({
          id: clientId,
          name: input.product_name || input.item_name,
          category_id: input.category_id || null,
          unit: input.product_unit || "pcs",
          current_stock: Number(input.quantity),
          auto_deduct_on_sale: Boolean(input.auto_deduct_on_sale),
          reorder_level: input.reorder_level != null ? Number(input.reorder_level) : null,
          synced: false,
        });
        matchedProduct = createdProduct;
      }

      const mockExpense = {
        id: clientId,
        product_id: matchedProduct?.id || null,
        item_name: input.item_name,
        quantity: Number(input.quantity),
        unit_price: Number(input.unit_price),
        total_price: total,
        amount_paid: paid,
        balance: balance,
        is_fully_paid: isFullyPaid,
        created_at: new Date().toISOString(),
        expense_date: input.expense_date || null,
        is_backdated: Boolean(input.is_backdated),
        supplier_name: input.supplier_name || "",
      };

      // Store in local database
      await ExpenseRepository.create({
        id: clientId,
        product_id: matchedProduct?.id || null,
        item_name: input.item_name,
        quantity: Number(input.quantity),
        unit_price: Number(input.unit_price),
        total_price: total,
        amount_paid: paid,
        balance: balance,
        is_fully_paid: isFullyPaid,
        supplier_name: input.supplier_name || "",
        expense_date: input.expense_date || null,
        is_backdated: Boolean(input.is_backdated),
        synced: false,
      });
      
      setExpenses((prev) => [mockExpense, ...prev]);
      return { expense: mockExpense, matchedProduct };
    }
    try {
      // Online path defaults amount_paid to 0 when omitted — only enforce
      // the session requirement when cash actually changes hands.
      if (Number(input.amount_paid || 0) > 0) await requireActiveSession();
      const result = await createExpenseService(input);

      // Store in local database
      await ExpenseRepository.create({
        ...result.expense,
        synced: true,
      });

      await loadExpenses();
      return result;
    } catch (error) {
      if (isNetworkError(error)) return createExpense(input, true);
      throw error;
    }
  };

  // =====================================================
  // PAY BALANCE
  // =====================================================

  const payBalance = async (expenseId, amount, paidAt = null, forceOffline = false) => {
    // Every balance payment moves cash — require an open session.
    const session = await requireActiveSession();
    if (forceOffline || !isOnline) {
      const { clientId } = await enqueueMutation("PAY_BALANCE", {
        expenseId,
        amount,
        paid_at: paidAt || null,
        pos_session_id: session.id,
      });
      await refreshQueueCount();

      // Record a local expense_payments row so pull-applied aggregates stay consistent
      await ExpensePaymentRepository.create({
        id: clientId,
        expense_id: String(expenseId),
        amount: Number(amount),
        pos_session_id: session.id,
        paid_at: paidAt || new Date().toISOString(),
        is_backdated: Boolean(paidAt && new Date(paidAt).toDateString() !== new Date().toDateString()),
        synced: false,
      }).catch((e) => console.warn("Failed to persist offline expense payment:", e));

      // Update local database
      await ExpenseRepository.updatePayment(expenseId, Number(amount));
      
      setExpenses((prev) =>
        prev.map((e) =>
          e.id === expenseId
            ? { ...e, amount_paid: e.amount_paid + Number(amount), balance: Math.max(0, e.balance - Number(amount)) }
            : e
        )
      );
      return;
    }
    try {
      await payBalanceService(expenseId, amount, paidAt);
      await loadExpenses();
    } catch (error) {
      if (isNetworkError(error)) return payBalance(expenseId, amount, paidAt, true);
      throw error;
    }
  };

  // =====================================================
  // NOTIFY MENU — called by ExpenseForm after a new
  // product is created via the expense flow with
  // auto_deduct_on_sale=True, so it immediately appears
  // in the Menu Manager's unpriced list.
  // =====================================================

  const notifyMenuOfNewProduct = async (auto_deduct_on_sale) => {
    if (auto_deduct_on_sale) {
      try {
        await refreshMenu();
      } catch (err) {
        // Error handling
      }
    }
  };

  // =====================================================
  // SUMMARY HELPERS
  // =====================================================

  const getExpensesSummary = () => {
    const totalExpense     = expenses.reduce((sum, e) => sum + e.total_price, 0);
    const totalPaid        = expenses.reduce((sum, e) => sum + e.amount_paid, 0);
    const totalOutstanding = expenses.reduce((sum, e) => sum + e.balance, 0);
    return { totalExpense, totalPaid, totalOutstanding };
  };

  // =====================================================
  // INIT
  // =====================================================

  useEffect(() => {
    loadExpenses();
    loadSuppliers();
  }, []);

  const value = useMemo(
    () => ({
      expenses,
      payments,
      suppliers,
      loading,
      loadExpenses,
      loadSuppliers,
      getExpensesBySupplier,
      getExpensesByItem,
      getExpensesByProduct,
      getExpenseDetails,
      createExpense,
      payBalance,
      notifyMenuOfNewProduct,
      getExpensesSummary,
    }),
    [expenses, payments, suppliers, loading]
  );

  return (
    <ExpensesContext.Provider value={value}>
      {children}
    </ExpensesContext.Provider>
  );
};
