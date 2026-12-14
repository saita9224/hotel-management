// components/Reports/SessionsReportTab.jsx
// Per-session cash positions: expected drawer cash vs counted cash,
// so the owner can see which cashier session ran short.

import React, { useEffect } from "react";
import {
  View, Text, StyleSheet, ScrollView,
  ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import { useReports } from "../../context/ReportsContext";
import StatCard from "./StatCard";

const formatKES = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatSigned = (v) =>
  `${v < 0 ? "−" : "+"}KES ${formatKES(Math.abs(v))}`;

const formatDateTime = (ms) =>
  ms == null
    ? "—"
    : new Date(ms).toLocaleString("en-KE", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });

const varianceState = (s) => {
  if (s.is_active || s.variance == null) return { key: "open", label: "Open", color: "#64D2FF" };
  if (s.variance < -0.005) return { key: "short", label: "Short", color: "#FF453A" };
  if (s.variance > 0.005) return { key: "over", label: "Over", color: "#FF9F0A" };
  return { key: "balanced", label: "Balanced", color: "#30D158" };
};

function SessionCard({ session, colors }) {
  const state = varianceState(session);
  const rows = [
    { label: "Opening Cash", value: session.opening_cash, color: colors.text },
    { label: "Cash Sales", value: session.cash_sales, color: "#30D158" },
    { label: "Cash In", value: session.cash_in_movements, color: "#30D158" },
    { label: "Cash Out", value: -session.cash_out_movements, color: "#FF453A" },
    { label: "Expense Cash Paid", value: -session.expense_cash_out, color: "#FF453A" },
    { label: "Salary Cash Paid", value: -session.salary_cash_out, color: "#FF453A" },
  ];

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.cardHeader}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>
            {session.employee_name || "Unknown Cashier"}
          </Text>
          <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 2 }}>
            {formatDateTime(session.opened_at)} → {session.closed_at ? formatDateTime(session.closed_at) : "now"}
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: state.color + "22", borderColor: state.color }]}>
          <Text style={{ color: state.color, fontWeight: "700", fontSize: 12 }}>
            {state.label}
          </Text>
        </View>
      </View>

      {rows.map((r) => (
        <View key={r.label} style={styles.row}>
          <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>{r.label}</Text>
          <Text style={{ color: r.color, fontWeight: "600", fontSize: 13 }}>
            {r.value < 0 ? "−" : ""}KES {formatKES(Math.abs(r.value))}
          </Text>
        </View>
      ))}

      <View style={[styles.row, styles.totalRow, { borderTopColor: colors.border }]}>
        <Text style={{ color: colors.text, fontWeight: "700", fontSize: 13 }}>Expected Cash</Text>
        <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 14 }}>
          KES {formatKES(session.expected_cash)}
        </Text>
      </View>

      {session.variance != null && (
        <View style={styles.row}>
          <Text style={{ color: colors.text, fontWeight: "700", fontSize: 13 }}>Counted / Variance</Text>
          <Text style={{ fontWeight: "700", fontSize: 13, color: state.color }}>
            KES {formatKES(session.closing_cash)} · {formatSigned(session.variance)}
          </Text>
        </View>
      )}
    </View>
  );
}

export default function SessionsReportTab({ startDate, endDate }) {
  const { colors } = useTheme();
  const {
    sessionCashPositions,
    sessionCashPositionsLoading,
    loadSessionCashPositions,
    dataVersion,
  } = useReports();

  useEffect(() => {
    if (startDate && endDate) {
      loadSessionCashPositions(startDate, endDate);
    }
  }, [startDate, endDate, dataVersion, loadSessionCashPositions]);

  if (sessionCashPositionsLoading) {
    return <ActivityIndicator color={colors.accent} style={{ marginTop: 60 }} />;
  }

  if (!sessionCashPositions) {
    return (
      <Text style={{ color: colors.tabBarInactive, textAlign: "center", marginTop: 60 }}>
        Select a date range to load the report.
      </Text>
    );
  }

  const { sessions, summary } = sessionCashPositions;

  if (sessions.length === 0) {
    return (
      <Text style={{ color: colors.tabBarInactive, textAlign: "center", marginTop: 60 }}>
        No POS sessions in this period.
      </Text>
    );
  }

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
    >
      {/* ── Summary ── */}
      <View style={styles.cardRow}>
        <StatCard
          label="Sessions"
          value={String(summary.session_count)}
          icon="people-outline"
          color={colors.accent}
          subtitle={summary.open_count > 0 ? `${summary.open_count} open` : null}
        />
        <StatCard
          label="Net Variance"
          value={formatSigned(summary.total_variance)}
          icon="scale-outline"
          color={summary.total_variance < -0.005 ? "#FF453A" : summary.total_variance > 0.005 ? "#FF9F0A" : "#30D158"}
        />
        <StatCard
          label="Short Sessions"
          value={String(summary.short_count)}
          icon="warning-outline"
          color={summary.short_count > 0 ? "#FF453A" : "#30D158"}
        />
      </View>

      {summary.short_count > 0 && (
        <View style={[styles.callout, { backgroundColor: "#FF453A20", borderColor: "#FF453A" }]}>
          <Ionicons name="warning" size={16} color="#FF453A" />
          <Text style={{ color: "#FF453A", fontWeight: "700", fontSize: 13, flex: 1 }}>
            {summary.short_count} session{summary.short_count > 1 ? "s" : ""} closed short — counted cash below expected.
          </Text>
        </View>
      )}

      {(summary.unattributed_expense_cash > 0 || summary.unattributed_salary_cash > 0) && (
        <View style={[styles.callout, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="information-circle-outline" size={16} color={colors.accent} />
          <Text style={{ color: colors.text, fontSize: 12, flex: 1 }}>
            KES {formatKES(summary.unattributed_expense_cash + summary.unattributed_salary_cash)} expense/salary cash paid outside the listed sessions — see Cash Position for period totals.
          </Text>
        </View>
      )}

      {/* ── Per-session cards ── */}
      <Text style={[styles.sectionLabel, { color: colors.text }]}>
        Cash Sessions
      </Text>
      {sessions.map((s) => (
        <SessionCard key={s.id} session={s} colors={colors} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  cardRow:      { flexDirection: "row", gap: 8 },
  callout:      { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  sectionLabel: { fontSize: 14, fontWeight: "700", marginTop: 20, marginBottom: 10 },
  card:         { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 10 },
  cardHeader:   { flexDirection: "row", alignItems: "center", marginBottom: 10 },
  badge:        { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  row:          { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 3 },
  totalRow:     { borderTopWidth: 1, paddingTop: 8, marginTop: 6 },
});
