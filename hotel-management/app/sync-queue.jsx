// app/sync-queue.jsx
// Review screen for offline mutations that failed or are unsupported.

import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SyncQueue } from "../database/syncQueue";
import { useOffline } from "../context/OfflineContext";
import { useTheme } from "../hooks/useTheme";
import { SemanticColors } from "../theme/tokens";

const STATUS_META = {
  FAILED: { label: "Failed", color: SemanticColors.danger, icon: "alert-circle" },
  UNSUPPORTED: { label: "Unsupported", color: SemanticColors.warning, icon: "construct" },
};

const formatTime = (ms) => {
  if (!ms) return "";
  const d = new Date(ms);
  return d.toLocaleString();
};

export default function SyncQueueScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isOnline, syncNow, refreshQueueCount } = useOffline();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [failed, unsupported] = await Promise.all([
        SyncQueue.getFailed(),
        SyncQueue.getUnsupported(),
      ]);
      const merged = [...failed, ...unsupported]
        .map((r) => ({
          clientId: r.clientId,
          mutationType: r.mutationType,
          status: r.status,
          error: r.error,
          attempts: r.attempts ?? 0,
          createdAt: r.createdAt,
        }))
        .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      setItems(merged);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleRetry = async (clientId) => {
    setBusyId(clientId);
    try {
      await SyncQueue.retry(clientId);
      await load();
      await refreshQueueCount();
      if (isOnline) await syncNow();
    } finally {
      setBusyId(null);
    }
  };

  const handleDiscard = (item) => {
    Alert.alert(
      "Discard change?",
      `This will permanently drop the queued ${item.mutationType} change. The local data will remain but will not sync.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: async () => {
            setBusyId(item.clientId);
            try {
              await SyncQueue.discard(item.clientId);
              await load();
              await refreshQueueCount();
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const handleRetryAll = async () => {
    setBusyId("__all__");
    try {
      await SyncQueue.retryAllFailed();
      await load();
      await refreshQueueCount();
      if (isOnline) await syncNow();
    } finally {
      setBusyId(null);
    }
  };

  const failedCount = items.filter((i) => i.status === "FAILED").length;

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.backBtn}
        >
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Sync Queue</Text>
        <View style={styles.backBtn} />
      </View>

      {failedCount > 0 && (
        <TouchableOpacity
          style={[styles.retryAllBtn, { backgroundColor: SemanticColors.info }]}
          onPress={handleRetryAll}
          disabled={busyId === "__all__" || !isOnline}
        >
          {busyId === "__all__" ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <Text style={styles.retryAllText}>Retry all failed ({failedCount})</Text>
          )}
        </TouchableOpacity>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name="checkmark-circle" size={48} color={SemanticColors.success} />
          <Text style={[styles.emptyText, { color: colors.tabBarInactive }]}>
            No failed or unsupported changes
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {items.map((item) => {
            const meta = STATUS_META[item.status] || STATUS_META.FAILED;
            const busy = busyId === item.clientId;
            return (
              <View
                key={item.clientId}
                style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={styles.cardHeader}>
                  <Ionicons name={meta.icon} size={18} color={meta.color} />
                  <Text style={[styles.mutationType, { color: colors.text }]}>
                    {item.mutationType}
                  </Text>
                  <View style={[styles.badge, { backgroundColor: meta.color + "22" }]}>
                    <Text style={[styles.badgeText, { color: meta.color }]}>{meta.label}</Text>
                  </View>
                </View>
                {!!item.error && (
                  <Text style={[styles.error, { color: SemanticColors.danger }]} numberOfLines={3}>
                    {item.error}
                  </Text>
                )}
                <Text style={[styles.meta, { color: colors.tabBarInactive }]}>
                  {formatTime(item.createdAt)}
                  {item.attempts > 0 ? ` · ${item.attempts} attempt${item.attempts > 1 ? "s" : ""}` : ""}
                </Text>
                <View style={styles.actions}>
                  {item.status === "FAILED" && (
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: SemanticColors.info }]}
                      onPress={() => handleRetry(item.clientId)}
                      disabled={busy || !isOnline}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Text style={styles.actionText}>Retry</Text>
                      )}
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: SemanticColors.danger }]}
                    onPress={() => handleDiscard(item)}
                    disabled={busy}
                  >
                    <Text style={styles.actionText}>Discard</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 40, alignItems: "center" },
  title: { fontSize: 17, fontWeight: "700" },
  retryAllBtn: {
    margin: 16,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  retryAllText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  emptyText: { fontSize: 14 },
  list: { padding: 16, gap: 12 },
  card: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 8,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  mutationType: { fontSize: 15, fontWeight: "700", flex: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  badgeText: { fontSize: 11, fontWeight: "700" },
  error: { fontSize: 12 },
  meta: { fontSize: 11 },
  actions: { flexDirection: "row", gap: 10, marginTop: 4 },
  actionBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    minWidth: 80,
    alignItems: "center",
  },
  actionText: { color: "#fff", fontWeight: "700", fontSize: 13 },
});
