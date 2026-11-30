// components/POS/SessionStatusCard.jsx
// Clearly labelled cashier-session status component.
// Replaces the ambiguous floating lock/eye icon.

import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import StatusBadge from "../common/StatusBadge";
import { Spacing, Radius, Typography, SemanticColors } from "../../theme/tokens";

const formatKES = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export default function SessionStatusCard({ session, onOpenSession, onCloseSession }) {
  const { colors } = useTheme();
  const isOpen = !!session;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={[Typography.label, { color: colors.tabBarInactive }]}>
            CASHIER SESSION
          </Text>
          <View style={styles.statusRow}>
            <StatusBadge label={isOpen ? "Open" : "Closed"} tone={isOpen ? "success" : "neutral"} />
          </View>
        </View>
        {isOpen ? (
          <TouchableOpacity
            style={[styles.actionBtn, { borderColor: SemanticColors.danger + "55" }]}
            onPress={onCloseSession}
            activeOpacity={0.7}
          >
            <Ionicons name="lock-closed-outline" size={14} color={SemanticColors.danger} />
            <Text style={{ color: SemanticColors.danger, fontWeight: "700", fontSize: 13 }}>
              Close
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
            onPress={onOpenSession}
            activeOpacity={0.8}
          >
            <Ionicons name="lock-open-outline" size={14} color="#fff" />
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}>
              Open Session
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {isOpen ? (
        <View style={[styles.detailsRow, { borderTopColor: colors.border }]}>
          <View style={styles.detail}>
            <Text style={[Typography.label, { color: colors.tabBarInactive }]}>OPENING FLOAT</Text>
            <Text style={[Typography.cardHeading, { color: colors.text }]}>
              KES {formatKES(session.opening_cash)}
            </Text>
          </View>
          <View style={styles.detail}>
            <Text style={[Typography.label, { color: colors.tabBarInactive }]}>STARTED</Text>
            <Text style={[Typography.cardHeading, { color: colors.text }]}>
              {session.opened_at
                ? new Date(session.opened_at).toLocaleTimeString("en-KE", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "—"}
            </Text>
          </View>
        </View>
      ) : (
        <Text style={[Typography.secondary, { color: colors.tabBarInactive, marginTop: Spacing.sm }]}>
          No active session. Open one to start taking orders.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.lg,
    marginTop: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  statusRow: { marginTop: Spacing.xs },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.sm,
    borderWidth: 1,
  },
  detailsRow: {
    flexDirection: "row",
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.xl,
  },
  detail: { flex: 1 },
});
