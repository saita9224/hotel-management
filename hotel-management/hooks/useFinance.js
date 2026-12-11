// hooks/useFinance.js

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import { useOffline } from "../context/OfflineContext";
import { calculateLocalFinanceData } from "../services/financeService";
import { fetchProfitLossReportService } from "../services/reportsService";
import { hasPermission, PERMISSIONS } from "../utils/permissions";

export function useFinance(startDate, endDate, dataVersion = 0) {
  const { permissions = [], roles = [] } = useAuth();
  const { isOnline } = useOffline();

  const [pnl, setPnL] = useState(null);
  const [balance, setBalance] = useState(null);
  const [aging, setAging] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [isOfflineData, setIsOfflineData] = useState(false);
  const [lastSynced, setLastSynced] = useState(null);

  // Check if role or permission permits viewing finance data
  const hasFinancePermission = useCallback(() => {
    if (
      hasPermission(permissions, PERMISSIONS.REPORTS_VIEW_SALES) ||
      hasPermission(permissions, "FINANCE_VIEW") ||
      hasPermission(permissions, "all")
    ) {
      return true;
    }
    const roleList = Array.isArray(roles) ? roles.map((r) => String(r).toLowerCase()) : [];
    if (
      roleList.includes("finance viewer") ||
      roleList.includes("finance") ||
      roleList.includes("admin") ||
      roleList.includes("owner") ||
      roleList.includes("manager") ||
      roleList.length === 0 // default allow if roles aren't strictly gated client-side
    ) {
      return true;
    }
    return false;
  }, [permissions, roles]);

  const loadData = useCallback(async () => {
    if (!startDate || !endDate) return;

    if (!hasFinancePermission()) {
      setPermissionDenied(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    setPermissionDenied(false);

    try {
      const local = await calculateLocalFinanceData(startDate, endDate);
      setBalance(local.balance);
      setAging(local.aging);

      if (isOnline) {
        try {
          const remotePnL = await fetchProfitLossReportService(startDate, endDate);
          setPnL({
            ...local.pnl,
            ...remotePnL,
            period_start: startDate,
            period_end: endDate,
          });
          setIsOfflineData(false);
          setLastSynced(new Date());
          setLoading(false);
          return;
        } catch (remoteErr) {
          console.warn("Online profitLossReport failed, falling back to local:", remoteErr?.message);
        }
      }

      setPnL(local.pnl);
      setIsOfflineData(true);
      setLastSynced(new Date());
    } catch (localErr) {
      console.error("Local finance calculation failed:", localErr);
      setError("Failed to load local financial records.");
      setLoading(false);
      return;
    }

    setLoading(false);
  }, [startDate, endDate, hasFinancePermission, isOnline, dataVersion]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return {
    pnl,
    balance,
    aging,
    loading,
    error,
    permissionDenied,
    isOfflineData,
    lastSynced,
    refresh: loadData,
  };
}
