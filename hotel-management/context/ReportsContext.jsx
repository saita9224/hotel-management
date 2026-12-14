// context/ReportsContext.jsx

import React, {
  createContext,
  useContext,
  useState,
  useMemo,
  useEffect,
  useRef,
  useCallback,
} from "react";

import { database } from "../database";
import {
  localSalesReport,
  localProductPerformance,
  localExpenseReport,
  localStockHealth,
  localPayrollReport,
  localAttendanceReport,
  localCreditExposure,
  localCashPositionReport,
  localSessionCashPositions,
} from "../services/localReportsService";

const ReportsContext = createContext();
export const useReports = () => useContext(ReportsContext);

export const ReportsProvider = ({ children }) => {

  // ── Data state ─────────────────────────────────────
  const [salesReport,       setSalesReport]       = useState(null);
  const [productReport,     setProductReport]     = useState([]);
  const [expenseReport,     setExpenseReport]     = useState(null);
  const [stockReport,       setStockReport]       = useState([]);
  const [payrollReport,     setPayrollReport]     = useState(null);
  const [attendanceReport,  setAttendanceReport]  = useState(null);
  const [creditReport,      setCreditReport]      = useState(null);
  const [cashPositionReport, setCashPositionReport] = useState(null);
  const [sessionCashPositions, setSessionCashPositions] = useState(null);

  // ── Loading state per report ────────────────────────
  const [salesLoading,      setSalesLoading]      = useState(false);
  const [productLoading,    setProductLoading]    = useState(false);
  const [expenseLoading,    setExpenseLoading]    = useState(false);
  const [stockLoading,      setStockLoading]      = useState(false);
  const [payrollLoading,    setPayrollLoading]    = useState(false);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [creditLoading,     setCreditLoading]     = useState(false);
  const [cashPositionLoading, setCashPositionLoading] = useState(false);
  const [sessionCashPositionsLoading, setSessionCashPositionsLoading] = useState(false);

  // Bumped whenever any table backing a report changes (local writes or
  // sync pulls). Report tabs include this in their fetch effect deps.
  const [dataVersion, setDataVersion] = useState(0);
  const debounceRef = useRef(null);

  useEffect(() => {
    const subscription = database.withChangesForTables(
      [
        "receipts", "orders", "order_items", "payments",
        "expenses", "expense_payments", "products", "stock_movements",
        "salary_records", "salary_payments",
        "attendance", "leave_requests", "employees", "employee_contracts",
        "credit_accounts", "pos_sessions", "cash_movements", "menu_items",
      ],
      () => {
        clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => {
          setDataVersion((v) => v + 1);
        }, 400);
      }
    );
    return () => {
      if (typeof subscription === "function") subscription();
      else subscription?.unsubscribe?.();
      clearTimeout(debounceRef.current);
    };
  }, []);


  // ======================================================
  // LOADERS
  // ======================================================

  const loadSalesReport = useCallback(async (startDate, endDate) => {
    try {
      setSalesLoading(true);
      const data = await localSalesReport(startDate, endDate);
      setSalesReport(data);
    } catch (err) {
      ("Sales Report Error:", err);
      throw err;
    } finally {
      setSalesLoading(false);
    }
  }, []);

  const loadProductReport = useCallback(async (startDate, endDate, limit = 20) => {
    try {
      setProductLoading(true);
      const data = await localProductPerformance(startDate, endDate, limit);
      setProductReport(data);
    } catch (err) {
      ("Product Report Error:", err);
      throw err;
    } finally {
      setProductLoading(false);
    }
  }, []);

  const loadExpenseReport = useCallback(async (startDate, endDate) => {
    try {
      setExpenseLoading(true);
      const data = await localExpenseReport(startDate, endDate);
      setExpenseReport(data);
    } catch (err) {
      ("Expense Report Error:", err);
      throw err;
    } finally {
      setExpenseLoading(false);
    }
  }, []);

  const loadStockReport = useCallback(async (startDate, endDate) => {
    try {
      setStockLoading(true);
      const data = await localStockHealth(startDate, endDate);
      setStockReport(data);
    } catch (err) {
      ("Stock Report Error:", err);
      throw err;
    } finally {
      setStockLoading(false);
    }
  }, []);

  const loadPayrollReport = useCallback(async (year, month) => {
    try {
      setPayrollLoading(true);
      const data = await localPayrollReport(year, month);
      setPayrollReport(data);
    } catch (err) {
      ("Payroll Report Error:", err);
      throw err;
    } finally {
      setPayrollLoading(false);
    }
  }, []);

  const loadAttendanceReport = useCallback(async (year, month) => {
    try {
      setAttendanceLoading(true);
      const data = await localAttendanceReport(year, month);
      setAttendanceReport(data);
    } catch (err) {
      ("Attendance Report Error:", err);
      throw err;
    } finally {
      setAttendanceLoading(false);
    }
  }, []);

  const loadCreditReport = useCallback(async () => {
    try {
      setCreditLoading(true);
      const data = await localCreditExposure();
      setCreditReport(data);
    } catch (err) {
      ("Credit Report Error:", err);
      throw err;
    } finally {
      setCreditLoading(false);
    }
  }, []);

  const loadCashPositionReport = useCallback(async (startDate, endDate) => {
    try {
      setCashPositionLoading(true);
      const data = await localCashPositionReport(startDate, endDate);
      setCashPositionReport(data);
    } catch (err) {
      ("Cash Position Report Error:", err);
      throw err;
    } finally {
      setCashPositionLoading(false);
    }
  }, []);


  const loadSessionCashPositions = useCallback(async (startDate, endDate) => {
    try {
      setSessionCashPositionsLoading(true);
      const data = await localSessionCashPositions(startDate, endDate);
      setSessionCashPositions(data);
    } catch (err) {
      ("Session Cash Positions Error:", err);
      throw err;
    } finally {
      setSessionCashPositionsLoading(false);
    }
  }, []);


  // ======================================================
  // CONTEXT VALUE
  // ======================================================

  const value = useMemo(() => ({
    // Data
    salesReport,
    productReport,
    expenseReport,
    stockReport,
    payrollReport,
    attendanceReport,
    creditReport,
    cashPositionReport,
    sessionCashPositions,

    // Loading
    salesLoading,
    productLoading,
    expenseLoading,
    stockLoading,
    payrollLoading,
    attendanceLoading,
    creditLoading,
    cashPositionLoading,
    sessionCashPositionsLoading,

    // Invalidation
    dataVersion,

    // Loaders
    loadSalesReport,
    loadProductReport,
    loadExpenseReport,
    loadStockReport,
    loadPayrollReport,
    loadAttendanceReport,
    loadCreditReport,
    loadCashPositionReport,
    loadSessionCashPositions,
  }), [
    salesReport,
    productReport,
    expenseReport,
    stockReport,
    payrollReport,
    attendanceReport,
    creditReport,
    cashPositionReport,
    sessionCashPositions,
    salesLoading,
    productLoading,
    expenseLoading,
    stockLoading,
    payrollLoading,
    attendanceLoading,
    creditLoading,
    cashPositionLoading,
    sessionCashPositionsLoading,
    dataVersion,
    loadSalesReport,
    loadProductReport,
    loadExpenseReport,
    loadStockReport,
    loadPayrollReport,
    loadAttendanceReport,
    loadCreditReport,
    loadCashPositionReport,
    loadSessionCashPositions,
  ]);

  return (
    <ReportsContext.Provider value={value}>
      {children}
    </ReportsContext.Provider>
  );
};