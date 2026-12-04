// components/OfflineIndicator.jsx
// Network/sync status bar. States:
//   - Online, synced            → neutral "Synced"
//   - Offline, no pending       → amber "Offline · All changes synced"
//   - Offline, pending          → amber "Offline · N changes pending"
//   - Syncing                   → blue "Syncing..."
//   - Sync failed               → red "Sync failed · Retry"

import React from "react";
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useOffline } from "../context/OfflineContext";
import { useTheme } from "../hooks/useTheme";
import { SemanticColors } from "../theme/tokens";
import { useRouter } from "expo-router";

export default function OfflineIndicator({ position = "top" }) {
  const { isOnline, pendingCount, failedCount, isSyncing, syncNow } = useOffline();
  const { colors } = useTheme();
  const router = useRouter();

  // Determine state
  let bg, fg, icon, label, tappable = false;

  if (isSyncing) {
    bg = SemanticColors.info + "22";
    fg = SemanticColors.info;
    icon = "sync";
    label = "Syncing...";
  } else if (failedCount > 0) {
    bg = SemanticColors.danger + "22";
    fg = SemanticColors.danger;
    icon = "alert-circle";
    label = `Sync failed · ${failedCount} item${failedCount > 1 ? "s" : ""}`;
    tappable = true;
  } else if (!isOnline) {
    bg = SemanticColors.warning + "22";
    fg = SemanticColors.warning;
    icon = "cloud-offline";
    label = pendingCount > 0
      ? `Offline · ${pendingCount} change${pendingCount > 1 ? "s" : ""} pending`
      : "Offline · All changes synced";
  } else if (pendingCount > 0) {
    bg = SemanticColors.info + "22";
    fg = SemanticColors.info;
    icon = "cloud-upload";
    label = `${pendingCount} change${pendingCount > 1 ? "s" : ""} pending sync`;
    tappable = true;
  } else {
    // Online and nothing pending — subtle neutral state
    bg = colors.card;
    fg = colors.tabBarInactive;
    icon = "checkmark-circle";
    label = "Synced";
  }

  const containerStyle = position === "top" ? styles.top : styles.bottom;

  const handlePress = () => {
    if (failedCount > 0) {
      router.push("/sync-queue");
    } else {
      syncNow();
    }
  };

  const inner = (
    <View style={styles.content}>
      {isSyncing ? (
        <ActivityIndicator size="small" color={fg} style={{ marginRight: 6 }} />
      ) : (
        <Ionicons name={icon} size={14} color={fg} style={{ marginRight: 6 }} />
      )}
      <Text style={[styles.text, { color: fg }]}>{label}</Text>
      {tappable && isOnline && !isSyncing ? (
        <Text style={[styles.retry, { color: fg }]}>
          {failedCount > 0 ? " · Review" : " · Retry"}
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={[containerStyle, { backgroundColor: bg }]}>
      {tappable ? (
        <TouchableOpacity onPress={handlePress} activeOpacity={0.7}>
          {inner}
        </TouchableOpacity>
      ) : (
        inner
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(128,128,128,0.3)",
  },
  bottom: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(128,128,128,0.3)",
  },
  content: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    fontSize: 12,
    fontWeight: "600",
  },
  retry: {
    fontSize: 12,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
});
