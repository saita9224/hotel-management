// context/OfflineContext.jsx

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { useNetworkStatus } from "../hooks/useNetworkStatus";
import { processOfflineQueue, pullAndApplyServerChanges } from "../services/syncService";
import { SyncQueue } from "../database/syncQueue";

const OfflineContext = createContext({
  isOnline: true,
  pendingCount: 0,
  failedCount: 0,
  isSyncing: false,
  syncNow: async () => {},
  refreshQueueCount: async () => {},
});

export function OfflineProvider({ children }) {
  const { isOnline } = useNetworkStatus();
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  const refreshQueueCount = useCallback(async () => {
    const { pending, failed } = await SyncQueue.getStatusCounts();
    setPendingCount(pending);
    setFailedCount(failed);
  }, []);

  const syncNow = useCallback(async () => {
    if (isSyncing || !isOnline) return;
    try {
      setIsSyncing(true);
      await processOfflineQueue();
      await pullAndApplyServerChanges();
    } catch (err) {
      console.warn("Manual sync error:", err);
    } finally {
      setIsSyncing(false);
      await refreshQueueCount();
    }
  }, [isOnline, isSyncing, refreshQueueCount]);

  // Initial queue count load
  useEffect(() => {
    refreshQueueCount();
  }, [refreshQueueCount]);

  // Auto-sync when coming back online if pending items exist
  useEffect(() => {
    if (isOnline && pendingCount > 0 && !isSyncing) {
      syncNow();
    }
  }, [isOnline, pendingCount, isSyncing, syncNow]);

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        pendingCount,
        failedCount,
        isSyncing,
        syncNow,
        refreshQueueCount,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline() {
  return useContext(OfflineContext);
}
