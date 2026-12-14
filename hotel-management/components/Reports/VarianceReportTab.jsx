// components/Reports/VarianceReportTab.jsx
// POS variance & stock health report — remote-only.
// Compares what POS recipes/menu items imply was consumed
// (posImpliedQty) against what inventory actually deducted
// (inventoryDeductedQty) for itemized POS receipts, plus
// non-POS reconciliation backlog and shared-reason risks.
// Remote-only — pos_stock_movements is not synced to the local
// WatermelonDB schema. The last successful report per date range
// is cached in AsyncStorage and shown (with a staleness banner)
// when offline or when a refresh fails.

import React, { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";
import { useOffline } from "../../context/OfflineContext";
import { fetchPosVarianceReportService } from "../../services/reportsService";
import StatCard from "./StatCard";

const formatKES = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

// Variance amounts can be small — keep 2 decimals so minor leaks
// don't round to whole shillings.
const formatKES2 = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatQty = (v) => {
  const n = Number(v || 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
};

const formatCachedAt = (ts) => {
  try {
    return new Date(ts).toLocaleString("en-KE", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "";
  }
};

const PRODUCT_STATUS_COLORS = {
  OK:         "#30D158",
  VARIANCE:   "#FF453A",
  NOT_DEDUCTED: "#FF9F0A",
  UN_COSTED:  "#BF5AF2",
};

const REASON_STATUS_COLORS = {
  POS_ONLY:    "#0A84FF",
  MANUAL_ONLY: "#FF9F0A",
  SHARED:      "#FF453A",
};

const ISSUE_ICONS = {
  STOCK_VARIANCE:    "alert-circle-outline",
  UN_COSTED_PRODUCT: "pricetag-outline",
  ZERO_COGS_RECEIPT: "receipt-outline",
  SHARED_REASON:     "git-compare-outline",
};

const ISSUE_COLORS = {
  STOCK_VARIANCE:    "#FF453A",
  UN_COSTED_PRODUCT: "#BF5AF2",
  ZERO_COGS_RECEIPT: "#FF9F0A",
  SHARED_REASON:     "#FF9F0A",
};

const CACHE_PREFIX = "@pos_variance_report:";

const PRODUCT_FILTERS = ["ALL", "VARIANCE", "NOT_DEDUCTED", "UN_COSTED", "OK"];

function StatusBadge({ status, colors, palette }) {
  const color = palette[status] ?? colors.accent;
  return (
    <View style={[styles.statusPill, { backgroundColor: color + "20" }]}>
      <Text style={{ color, fontSize: 10, fontWeight: "700" }}>
        {status?.replace(/_/g, " ")}
      </Text>
    </View>
  );
}

export default function VarianceReportTab({ startDate, endDate }) {
  const { colors } = useTheme();
  const { isOnline } = useOffline();

  const [report, setReport]     = useState(null);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState(null);
  const [cachedAt, setCachedAt] = useState(null);
  const [filter, setFilter]     = useState("ALL");

  const cacheKey = startDate && endDate
    ? `${CACHE_PREFIX}${startDate}:${endDate}`
    : null;

  useEffect(() => {
    if (!cacheKey) return;
    let cancelled = false;

    const readCache = async () => {
      try {
        const raw = await AsyncStorage.getItem(cacheKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed?.report ? parsed : null;
      } catch {
        return null;
      }
    };

    // Show the last-known report for this range, if we have one.
    const applyCached = async (fallbackError) => {
      const cached = await readCache();
      if (cancelled) return;
      setLoading(false);
      if (cached) {
        setReport(cached.report);
        setCachedAt(cached.fetchedAt ?? null);
        setError(null);
      } else {
        setReport(null);
        setCachedAt(null);
        setError(fallbackError);
      }
    };

    if (!isOnline) {
      setLoading(true);
      setError(null);
      applyCached("Variance & health reporting requires an internet connection.");
      return () => { cancelled = true; };
    }

    setLoading(true);
    setError(null);
    setCachedAt(null);

    fetchPosVarianceReportService(startDate, endDate)
      .then(async (data) => {
        if (cancelled) return;
        setReport(data);
        setCachedAt(null);
        try {
          await AsyncStorage.setItem(
            cacheKey,
            JSON.stringify({ fetchedAt: Date.now(), report: data })
          );
        } catch {}
      })
      .catch(async (err) => {
        if (cancelled) return;
        // Refresh failed — fall back to the last-known report if cached.
        await applyCached(err?.message || "Failed to load variance report.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, startDate, endDate, isOnline]);

  if (loading && !report) {
    return <ActivityIndicator color={colors.accent} style={{ marginTop: 60 }} />;
  }

  if (!report) {
    if (error) {
      return (
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={40} color="#FF453A" />
          <Text style={[styles.emptyText, { color: colors.tabBarInactive }]}>
            {error}
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.centered}>
        <Text style={{ color: colors.tabBarInactive, textAlign: "center" }}>
          Select a date range to load the report.
        </Text>
      </View>
    );
  }

  const varianceCostColor = report.variance_cost === 0 ? "#30D158" : "#FF453A";

  const filteredProducts = filter === "ALL"
    ? report.product_rows
    : report.product_rows.filter((p) => p.status === filter);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      >
        {cachedAt ? (
          <View style={[styles.cacheBanner, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Ionicons
              name={isOnline ? "cloud-done-outline" : "cloud-offline-outline"}
              size={14}
              color={colors.tabBarInactive}
            />
            <Text style={{ color: colors.tabBarInactive, fontSize: 11, flex: 1, marginLeft: 6 }}>
              {isOnline
                ? `Showing cached report — last updated ${formatCachedAt(cachedAt)}`
                : `Offline — report from ${formatCachedAt(cachedAt)}`}
            </Text>
          </View>
        ) : null}

        {/* ── Headline cards ── */}
        <View style={styles.cardRow}>
          <StatCard
            label="Variance Cost"
            value={`KES ${formatKES2(report.variance_cost)}`}
            icon="scale-outline"
            color={varianceCostColor}
            subtitle={report.variance_cost === 0 ? "balanced" : "needs review"}
          />
          <StatCard
            label="Variance Qty"
            value={formatQty(report.variance_qty)}
            icon="swap-horizontal-outline"
            color={report.variance_qty === 0 ? "#30D158" : "#FF9F0A"}
          />
        </View>
        <View style={[styles.cardRow, { marginTop: 8 }]}>
          <StatCard
            label="Unreconciled"
            value={report.unreconciled_movement_count}
            icon="time-outline"
            color={report.unreconciled_movement_count > 0 ? "#FF9F0A" : "#30D158"}
            subtitle="pending non-POS"
          />
          <StatCard
            label="Zero COGS"
            value={report.zero_cogs_receipt_count}
            icon="alert-outline"
            color={report.zero_cogs_receipt_count > 0 ? "#FF453A" : "#30D158"}
            subtitle="receipts"
          />
        </View>
        <View style={[styles.cardRow, { marginTop: 8 }]}>
          <StatCard
            label="Uncosted Products"
            value={report.uncosted_product_count}
            icon="pricetag-outline"
            color={report.uncosted_product_count > 0 ? "#BF5AF2" : "#30D158"}
          />
          <StatCard
            label="Shared Reasons"
            value={report.shared_reason_count}
            icon="git-compare-outline"
            color={report.shared_reason_count > 0 ? "#FF9F0A" : "#30D158"}
            subtitle="double-count risk"
          />
        </View>

        {/* ── Implied vs deducted totals ── */}
        <View style={[styles.totalsBox, { borderColor: colors.border, backgroundColor: colors.card }]}>
          <View style={styles.totalsRow}>
            <Text style={{ color: colors.tabBarInactive, fontSize: 12 }}>POS implied</Text>
            <Text style={{ color: colors.text, fontWeight: "600", fontSize: 12 }}>
              {formatQty(report.pos_implied_qty)} units · KES {formatKES(report.pos_implied_cost)}
            </Text>
          </View>
          <View style={styles.totalsRow}>
            <Text style={{ color: colors.tabBarInactive, fontSize: 12 }}>Inventory deducted</Text>
            <Text style={{ color: colors.text, fontWeight: "600", fontSize: 12 }}>
              {formatQty(report.inventory_deducted_qty)} units · KES {formatKES(report.inventory_cost)}
            </Text>
          </View>
        </View>

        {/* ── Issues ── */}
        {report.issues.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: colors.text }]}>
              Issues ({report.issues.length})
            </Text>
            {report.issues.map((issue, idx) => {
              const color = ISSUE_COLORS[issue.kind] ?? colors.accent;
              return (
                <View
                  key={idx}
                  style={[styles.issueRow, { borderColor: colors.border, backgroundColor: colors.card }]}
                >
                  <Ionicons
                    name={ISSUE_ICONS[issue.kind] ?? "alert-circle-outline"}
                    size={18}
                    color={color}
                    style={{ marginTop: 2 }}
                  />
                  <Text style={{ color: colors.text, fontSize: 13, flex: 1, marginLeft: 10, lineHeight: 18 }}>
                    {issue.message}
                  </Text>
                </View>
              );
            })}
          </>
        )}

        {/* ── Product variance table ── */}
        <Text style={[styles.sectionLabel, { color: colors.text }]}>
          Product Variance
          {report.product_rows.length >= 100 ? " (top 100 by variance)" : ""}
        </Text>

        <View style={styles.filterRow}>
          {PRODUCT_FILTERS.map((f) => (
            <TouchableOpacity
              key={f}
              style={[
                styles.filterPill,
                {
                  backgroundColor: filter === f ? colors.accent : colors.background,
                  borderColor:     filter === f ? colors.accent : colors.border,
                },
              ]}
              onPress={() => setFilter(f)}
            >
              <Text style={{
                color:      filter === f ? "#fff" : colors.tabBarInactive,
                fontSize:   11,
                fontWeight: filter === f ? "700" : "400",
              }}>
                {f.replace(/_/g, " ")}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {filteredProducts.length === 0 ? (
          <Text style={{ color: colors.tabBarInactive, textAlign: "center", marginTop: 20 }}>
            No products match this filter.
          </Text>
        ) : (
          filteredProducts.map((p) => {
            const varianceColor = p.variance_cost > 0 ? "#FF453A" : p.variance_cost < 0 ? "#0A84FF" : colors.tabBarInactive;
            return (
              <View
                key={p.product_id}
                style={[styles.rowCard, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <View style={styles.rowBetween}>
                  <Text style={{ color: colors.text, fontWeight: "600", fontSize: 14, flex: 1 }} numberOfLines={1}>
                    {p.product_name}
                  </Text>
                  <StatusBadge status={p.status} colors={colors} palette={PRODUCT_STATUS_COLORS} />
                </View>

                <View style={[styles.qtyRow, { marginTop: 8 }]}>
                  <Text style={{ color: colors.tabBarInactive, fontSize: 12, flex: 1 }}>
                    Implied {formatQty(p.pos_implied_qty)} {p.unit} · Deducted {formatQty(p.inventory_deducted_qty)} {p.unit}
                  </Text>
                  <Text style={{ color: varianceColor, fontWeight: "700", fontSize: 12 }}>
                    {p.variance_qty >= 0 ? "+" : ""}{formatQty(p.variance_qty)} {p.unit}
                  </Text>
                </View>

                <View style={styles.rowBetween}>
                  <Text style={{ color: colors.tabBarInactive, fontSize: 11 }}>
                    KES {formatKES(p.pos_implied_cost)} vs KES {formatKES(p.inventory_cost)}
                    {p.cost_per_unit == null ? " · no cost" : ""}
                    {p.not_deducted_movements > 0 ? ` · ${p.not_deducted_movements} not deducted` : ""}
                  </Text>
                  <Text style={{ color: varianceColor, fontWeight: "700", fontSize: 12 }}>
                    {p.variance_cost >= 0 ? "+" : ""}KES {formatKES2(p.variance_cost)}
                  </Text>
                </View>
              </View>
            );
          })
        )}

        {/* ── Reason rows ── */}
        {report.reason_rows.length > 0 && (
          <>
            <Text style={[styles.sectionLabel, { color: colors.text, marginTop: 20 }]}>
              Stock Reasons
            </Text>
            {report.reason_rows.map((r) => {
              const statusColor = REASON_STATUS_COLORS[r.status] ?? colors.accent;
              return (
                <View
                  key={r.reason_id}
                  style={[styles.rowCard, { borderColor: colors.border, backgroundColor: colors.card }]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={{ color: colors.text, fontWeight: "600", fontSize: 14, flex: 1 }} numberOfLines={1}>
                      {r.reason_name}
                    </Text>
                    <StatusBadge status={r.status} colors={colors} palette={REASON_STATUS_COLORS} />
                  </View>
                  <View style={[styles.qtyRow, { marginTop: 6 }]}>
                    <Text style={{ color: colors.tabBarInactive, fontSize: 12, flex: 1 }}>
                      {r.pos_menu_items} POS item{r.pos_menu_items === 1 ? "" : "s"} · manual OUT {formatQty(r.manual_out_qty)} · KES {formatKES(r.manual_out_cost)}
                    </Text>
                  </View>
                  {r.status === "SHARED" && (
                    <Text style={{ color: statusColor, fontSize: 11, marginTop: 4 }}>
                      Used by both POS and manual/kitchen flows — double-counting risk.
                    </Text>
                  )}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  centered:    { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 12 },
  cacheBanner: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 12 },
  emptyText:   { fontSize: 14, textAlign: "center", lineHeight: 20 },
  cardRow:     { flexDirection: "row", gap: 8 },
  totalsBox:   { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 12, gap: 6 },
  totalsRow:   { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionLabel:{ fontSize: 14, fontWeight: "700", marginTop: 20, marginBottom: 10 },
  issueRow:    { flexDirection: "row", borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 8 },
  filterRow:   { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  filterPill:  { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1 },
  rowCard:     { borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 8 },
  rowBetween:  { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  qtyRow:      { flexDirection: "row", alignItems: "center" },
  statusPill:  { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10 },
});
