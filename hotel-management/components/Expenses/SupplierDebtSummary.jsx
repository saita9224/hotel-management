// components/Expenses/SupplierDebtSummary.jsx
// Supplier debt overview: prominent total, filterable supplier cards.

import React, { useMemo, useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "../../hooks/useTheme";
import { useExpenses } from "../../context/ExpensesContext";
import FilterChips from "../common/FilterChips";
import StatusBadge from "../common/StatusBadge";
import EmptyState from "../common/EmptyState";
import { Spacing, Radius, Typography, SemanticColors } from "../../theme/tokens";

const formatKES = (value) =>
  Number(value || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const FILTERS = [
  { key: "outstanding", label: "Outstanding" },
  { key: "partial",     label: "Partially paid" },
  { key: "paid",        label: "Fully paid" },
];

export default function SupplierDebtSummary({ onSupplierPress }) {
  const { expenses } = useExpenses();
  const { colors } = useTheme();
  const [filter, setFilter] = useState(null); // null = all

  const summary = useMemo(() => {
    const map = {};
    expenses.forEach((expense) => {
      const supplier = expense.supplier_name || "Unknown";
      if (!map[supplier]) {
        map[supplier] = { supplier, total: 0, paid: 0, balance: 0 };
      }
      map[supplier].total   += Number(expense.total_price || 0);
      map[supplier].paid    += Number(expense.amount_paid || 0);
      map[supplier].balance += Number(expense.balance || 0);
    });

    return Object.values(map)
      .map((s) => {
        const outstanding = s.balance > 0;
        const fullyPaid   = s.total > 0 && s.balance <= 0;
        const status = fullyPaid ? "paid" : outstanding && s.paid > 0 ? "partial" : "outstanding";
        const paidPct = s.total > 0 ? Math.min(100, (s.paid / s.total) * 100) : 0;
        return { ...s, status, paidPct };
      })
      .filter((s) => !filter || s.status === filter)
      .sort((a, b) => b.balance - a.balance || a.supplier.localeCompare(b.supplier));
  }, [expenses, filter]);

  const totalDebt = summary.reduce((sum, s) => sum + Math.max(0, s.balance), 0);
  const suppliersWithDebt = summary.filter((s) => s.balance > 0).length;

  const statusBadge = (status) => {
    if (status === "paid")        return <StatusBadge label="Paid" tone="success" />;
    if (status === "partial")     return <StatusBadge label="Partial" tone="warning" />;
    return <StatusBadge label="Outstanding" tone="danger" />;
  };

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: Spacing.lg, paddingBottom: 120 }}
      showsVerticalScrollIndicator={false}
    >
      {/* Prominent total */}
      <View style={[styles.totalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[Typography.label, { color: colors.tabBarInactive }]}>
          TOTAL OUTSTANDING DEBT
        </Text>
        <Text style={[styles.totalValue, { color: totalDebt > 0 ? SemanticColors.danger : SemanticColors.success }]}>
          KES {formatKES(totalDebt)}
        </Text>
        <Text style={[Typography.secondary, { color: colors.tabBarInactive, marginTop: Spacing.xs }]}>
          {suppliersWithDebt} supplier{suppliersWithDebt === 1 ? "" : "s"} with outstanding balances
          {"  •  "}
          {summary.length} total
        </Text>
      </View>

      {/* Filters */}
      <FilterChips options={FILTERS} selected={filter} onSelect={setFilter} allLabel="All suppliers" />

      {/* Supplier cards */}
      {summary.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title="No suppliers"
          description={filter ? "No suppliers match this filter." : "Supplier debts will appear here once expenses are recorded."}
        />
      ) : (
        summary.map((row) => (
          <TouchableOpacity
            key={row.supplier}
            style={[styles.supplierCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => onSupplierPress?.(row.supplier)}
            activeOpacity={0.75}
          >
            <View style={styles.cardTopRow}>
              <Text style={[Typography.cardHeading, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                {row.supplier}
              </Text>
              {statusBadge(row.status)}
            </View>

            {/* Payment progress — only when there is a meaningful total */}
            {row.total > 0 && (
              <View style={styles.progressWrap}>
                <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: row.status === "paid" ? SemanticColors.success : colors.accent,
                        width: `${row.paidPct}%`,
                      },
                    ]}
                  />
                </View>
                <Text style={[Typography.label, { color: colors.tabBarInactive }]}>
                  {Math.round(row.paidPct)}% paid
                </Text>
              </View>
            )}

            <View style={styles.amountsRow}>
              <View style={styles.amountCol}>
                <Text style={[Typography.label, { color: colors.tabBarInactive }]}>PURCHASES</Text>
                <Text style={[Typography.body, { color: colors.text, fontWeight: "600" }]}>
                  KES {formatKES(row.total)}
                </Text>
              </View>
              <View style={styles.amountCol}>
                <Text style={[Typography.label, { color: colors.tabBarInactive }]}>PAID</Text>
                <Text style={[Typography.body, { color: SemanticColors.success, fontWeight: "600" }]}>
                  KES {formatKES(row.paid)}
                </Text>
              </View>
              <View style={styles.amountCol}>
                <Text style={[Typography.label, { color: colors.tabBarInactive }]}>OUTSTANDING</Text>
                <Text
                  style={[
                    Typography.body,
                    { color: row.balance > 0 ? SemanticColors.danger : SemanticColors.success, fontWeight: "700" },
                  ]}
                >
                  KES {formatKES(Math.max(0, row.balance))}
                </Text>
              </View>
            </View>

            <View style={[styles.ledgerLink, { borderTopColor: colors.border }]}>
              <Text style={{ color: colors.accent, fontSize: 13, fontWeight: "600" }}>
                View supplier ledger
              </Text>
              <Ionicons name="chevron-forward" size={14} color={colors.accent} />
            </View>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  totalCard: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.lg,
    alignItems: "center",
    marginBottom: Spacing.md,
  },
  totalValue: {
    fontSize: 28,
    fontWeight: "800",
    marginTop: Spacing.xs,
  },
  supplierCard: {
    borderRadius: Radius.md,
    borderWidth: 1,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  progressWrap: {
    marginTop: Spacing.md,
    gap: Spacing.xs,
  },
  progressTrack: {
    height: 6,
    borderRadius: Radius.pill,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: Radius.pill,
  },
  amountsRow: {
    flexDirection: "row",
    marginTop: Spacing.md,
    gap: Spacing.md,
  },
  amountCol: {
    flex: 1,
    gap: 2,
  },
  ledgerLink: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 2,
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
