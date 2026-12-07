// hooks/useFinance.js

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import { calculateLocalFinanceData } from "../services/financeService";

export function useFinance(startDate, endDate, dataVersion = 0) {
  const { permissions = [], roles = [] } = useAuth();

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
    // If permissions array contains FINANCE_VIEW or user is Admin/Owner/Manager/Finance Viewer
    if (permissions && Array.isArray(permissions)) {
      if (permissions.includes("FINANCE_VIEW") || permissions.includes("all")) {
        return true;
      }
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

    // Local-first: compute from WatermelonDB (kept fresh by sync pulls
    //    and local writes via dataVersion invalidation).
    try {
      const local = await calculateLocalFinanceData(startDate, endDate);
      setPnL(local.pnl);
      setBalance(local.balance);
      setAging(local.aging);
      setIsOfflineData(true);
      setLastSynced(new Date());
    } catch (localErr) {
      console.error("Local finance calculation failed:", localErr);
      setError("Failed to load local financial records.");
      setLoading(false);
      return;
    }

    setLoading(false);
  }, [startDate, endDate, hasFinancePermission, dataVersion]);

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
