// app/(tabs)/orders.jsx

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  BackHandler,
  Animated,
  Dimensions,
  TouchableWithoutFeedback,
  ActivityIndicator,
  Modal,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";

import { useTheme } from "../../hooks/useTheme";
import { usePOS } from "../../context/POSContext";
import { useAuth } from "../../context/AuthContext";
import { useInventory } from "../../context/InventoryContext";
import { useMenu } from "../../context/MenuContext";

import POSScreen from "../../components/POS/POSScreen";
import NonPosSaleSheet from "../../components/POS/NonPosSaleSheet";
import ReceiptDetailSheet from "../../components/POS/ReceiptDetailSheet";
import OpenSessionModal from "../../components/POS/OpenSessionModal";
import CloseSessionModal from "../../components/POS/CloseSessionModal";
import CashierPaymentSheet from "../../components/POS/CashierPaymentSheet";
import CashMovementSheet from "../../components/POS/CashMovementSheet";
import SessionStatusCard from "../../components/POS/SessionStatusCard";
import EmptyState from "../../components/common/EmptyState";

const SCREEN_HEIGHT = Dimensions.get("window").height;

const STATUS_COLORS = {
  DRAFT:    "#8E8E93",
  PENDING:  "#FF9F0A",
  OPEN:     "#0A84FF",
  PAID:     "#30D158",
  CREDIT:   "#BF5AF2",
  REFUNDED: "#FF453A",
};

const EDITABLE_STATUSES = new Set(["DRAFT", "PENDING"]);

const formatKES = (v) =>
  Number(v || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatCategory = (key) =>
  String(key || "")
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

const CASH_MOVEMENT_COLORS = {
  IN:  "#30D158",
  OUT: "#FF453A",
};

// ── RECEIPT CARD ──────────────────────────────────────────

function ReceiptCard({ item, onPress, onLongPress, showEditHint = false, colors }) {
  const statusColor = STATUS_COLORS[item.status] ?? colors.tabBarInactive;
  const itemCount   = item.orders?.reduce(
    (sum, o) => sum + (o.items?.length ?? 0), 0
  ) ?? 0;
  const isEditable  = showEditHint && EDITABLE_STATUSES.has(item.status);

  return (
    <TouchableOpacity
      style={[styles.receiptCard, { backgroundColor: colors.card, borderColor: colors.border }]}
      onPress={() => onPress(item)}
      onLongPress={item.status === "DRAFT" ? () => onLongPress?.(item) : undefined}
      delayLongPress={450}
      activeOpacity={0.75}
    >
      <View style={styles.rowBetween}>
        <Text style={[styles.receiptNumber, { color: colors.text }]}>
          {item.receipt_number}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {isEditable && (
            <View style={[styles.editPill, { backgroundColor: colors.accent + "20", borderColor: colors.accent }]}>
              <Ionicons name="create-outline" size={12} color={colors.accent} />
              <Text style={{ color: colors.accent, fontWeight: "700", fontSize: 11 }}>Edit</Text>
            </View>
          )}
          <View style={[styles.statusBadge, { backgroundColor: statusColor + "20" }]}>
            <Text style={{ color: statusColor, fontWeight: "700", fontSize: 11 }}>
              {item.status}
            </Text>
          </View>
        </View>
      </View>

      <Text style={{ color: colors.tabBarInactive, fontSize: 13, marginTop: 6 }}>
        {new Date(item.created_at).toLocaleString("en-KE", {
          hour: "2-digit", minute: "2-digit",
          day: "numeric", month: "short",
        })}
        {"  •  "}
        {itemCount} {itemCount === 1 ? "item" : "items"}
        {item.table_note ? `  •  ${item.table_note}` : ""}
      </Text>

      <View style={styles.rowBetween}>
        <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16, marginTop: 6 }}>
          KES {formatKES(item.total)}
        </Text>
        {item.status === "CREDIT" && item.credit && (
          <Text style={{ color: "#BF5AF2", fontSize: 13, marginTop: 6 }}>
            {item.credit.customer_name}
          </Text>
        )}
        {item.status === "PENDING" && item.submitted_at && (
          <Text style={{ color: "#FF9F0A", fontSize: 12, marginTop: 6 }}>
            {new Date(item.submitted_at).toLocaleTimeString("en-KE", {
              hour: "2-digit", minute: "2-digit",
            })}
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

function DraftReceiptActions({ visible, receipt, deleting, onClose, onDelete, colors }) {
  if (!receipt) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.actionSheetBackdrop} />
      </TouchableWithoutFeedback>
      <View style={[styles.actionSheet, { backgroundColor: colors.card }]}>
        <View style={styles.handleRow}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
        </View>
        <Text style={[styles.actionSheetTitle, { color: colors.text }]}>
          {receipt.receipt_number}
        </Text>
        <Text style={{ color: colors.tabBarInactive, fontSize: 13, textAlign: "center", marginTop: 4 }}>
          Draft receipt
        </Text>

        <TouchableOpacity
          style={[styles.deleteDraftBtn, { backgroundColor: deleting ? colors.border : "#FF453A" }]}
          onPress={onDelete}
          disabled={deleting}
        >
          {deleting ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="trash-outline" size={18} color="#fff" />
              <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>
                Delete Draft
              </Text>
            </View>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.cancelActionBtn, { borderColor: colors.border }]}
          onPress={onClose}
          disabled={deleting}
        >
          <Text style={{ color: colors.tabBarInactive, fontWeight: "600", fontSize: 15 }}>
            Cancel
          </Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

// ── WAITER VIEW ───────────────────────────────────────────

function WaiterView({
  colors,
  onEditReceipt,
  onViewReceipt,
  onDeleteDraftPress,
  onNewOrder,
}) {
  const { receipts, loading, getSummary } = usePOS();
  const { totalSales, pendingCount, todayCount } = getSummary();
  const [statusFilter, setStatusFilter] = useState(null); // null | "PENDING"

  const myReceipts = receipts.filter(
    (r) => !["PAID", "REFUNDED"].includes(r.status)
  );

  const visibleReceipts = statusFilter
    ? myReceipts.filter((r) => r.status === statusFilter)
    : myReceipts;

  const handlePress = (receipt) => {
    if (EDITABLE_STATUSES.has(receipt.status)) {
      onEditReceipt(receipt);
    } else {
      onViewReceipt(receipt);
    }
  };

  const togglePendingFilter = () =>
    setStatusFilter((f) => (f === "PENDING" ? null : "PENDING"));

  return (
    <>
      <View style={[styles.summaryContainer, { paddingHorizontal: 20 }]}>
        <TouchableOpacity
          style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={() => setStatusFilter(null)}
          activeOpacity={0.7}
        >
          <Ionicons name="receipt-outline" size={22} color={colors.accent} />
          <Text style={[styles.summaryValue, { color: colors.text }]}>
            {todayCount}
          </Text>
          <Text style={[styles.summaryLabel, { color: colors.tabBarInactive }]}>
            Orders today
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.summaryCard, {
            backgroundColor: colors.card,
            borderColor: statusFilter === "PENDING" ? "#FF9F0A" : colors.border,
          }]}
          onPress={togglePendingFilter}
          activeOpacity={0.7}
        >
          <Ionicons name="hourglass-outline" size={22} color="#FF9F0A" />
          <Text style={[styles.summaryValue, { color: colors.text }]}>
            {pendingCount}
          </Text>
          <Text style={[styles.summaryLabel, { color: colors.tabBarInactive }]}>
            Pending orders
          </Text>
        </TouchableOpacity>

        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="cash-outline" size={22} color="#30D158" />
          <Text style={[styles.summaryValue, { color: colors.text }]}>
            KES {formatKES(totalSales)}
          </Text>
          <Text style={[styles.summaryLabel, { color: colors.tabBarInactive }]}>
            Sales today
          </Text>
        </View>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.text, paddingHorizontal: 20 }]}>
        Recent Orders
      </Text>

      {loading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={visibleReceipts}
          keyExtractor={(item) => item.id?.toString()}
          renderItem={({ item }) => (
            <ReceiptCard
              item={item}
              onPress={handlePress}
              onLongPress={onDeleteDraftPress}
              showEditHint
              colors={colors}
            />
          )}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 120, paddingHorizontal: 20 }}
          ListEmptyComponent={
            statusFilter ? (
              <EmptyState
                icon="hourglass-outline"
                title="No pending orders"
                description="Orders waiting for payment will appear here."
              />
            ) : (
              <EmptyState
                icon="receipt-outline"
                title="No orders yet"
                description="Your recent sales and orders will appear here once transactions are created."
                actionLabel="Create your first order"
                onAction={onNewOrder}
              />
            )
          }
        />
      )}
    </>
  );
}

function CashMovementRow({ item, colors }) {
  const isIn = item.direction === "IN";
  const color = CASH_MOVEMENT_COLORS[item.direction] ?? colors.tabBarInactive;
  const when = item.occurred_at || item.created_at;

  return (
    <View style={[styles.receiptCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.rowBetween}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Ionicons
            name={isIn ? "arrow-down-circle" : "arrow-up-circle"}
            size={20}
            color={color}
          />
          <Text style={[styles.receiptNumber, { color: colors.text }]}>
            {formatCategory(item.category)}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {item._pendingSync && (
            <View style={[styles.statusBadge, { backgroundColor: "#FF9F0A20" }]}>
              <Text style={{ color: "#FF9F0A", fontWeight: "700", fontSize: 10 }}>SYNC</Text>
            </View>
          )}
          {(item.is_backdated || item.isBackdated) && (
            <View style={[styles.statusBadge, { backgroundColor: "#FF9F0A20" }]}>
              <Text style={{ color: "#FF9F0A", fontWeight: "700", fontSize: 10 }}>BACKDATED</Text>
            </View>
          )}
          <Text style={{ color, fontWeight: "700", fontSize: 15 }}>
            {isIn ? "+" : "−"}KES {formatKES(item.amount)}
          </Text>
        </View>
      </View>

      <Text style={{ color: colors.tabBarInactive, fontSize: 13, marginTop: 6 }}>
        {when ? new Date(when).toLocaleString("en-KE", {
          hour: "2-digit", minute: "2-digit",
          day: "numeric", month: "short",
        }) : ""}
        {item.method ? `  •  ${item.method}` : ""}
        {item.reference ? `  •  ${item.reference}` : ""}
      </Text>
      {item.notes ? (
        <Text style={{ color: colors.tabBarInactive, fontSize: 12, marginTop: 4 }} numberOfLines={2}>
          {item.notes}
        </Text>
      ) : null}
    </View>
  );
}

// ── CASHIER VIEW ──────────────────────────────────────────

function CashierView({ colors, session, onOpenReceipt, onOpenSession, onCloseSession }) {
  const {
    cashierQueue,
    openReceipts,
    unsettledCredits,
    cashierLoading,
    loadCashierData,
    loadUnsettledCredits,
    getCashierSummary,
    cashMovements,
    cashPosition,
    loadCashMovements,
    loadCashPosition,
  } = usePOS();

  const [tab, setTab] = useState("queue");

  useEffect(() => {
    loadCashierData();
    loadUnsettledCredits();
    loadCashMovements();
  }, []);

  useEffect(() => {
    if (tab === "cash") {
      loadCashMovements();
      loadCashPosition();
    }
  }, [tab]);

  const { queueCount, openCount, paidToday } = getCashierSummary();

  const currentData =
    tab === "queue"  ? cashierQueue :
    tab === "open"   ? openReceipts :
    unsettledCredits;

  return (
    <>
      <SessionStatusCard
        session={session}
        onOpenSession={onOpenSession}
        onCloseSession={onCloseSession}
      />

      <View style={[styles.summaryContainer, { paddingHorizontal: 20 }]}>
        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="time-outline" size={22} color="#FF9F0A" />
          <Text style={[styles.summaryValue, { color: colors.text }]}>{queueCount}</Text>
          <Text style={[styles.summaryLabel, { color: colors.tabBarInactive }]}>Queue</Text>
        </View>

        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="card-outline" size={22} color="#0A84FF" />
          <Text style={[styles.summaryValue, { color: colors.text }]}>{openCount}</Text>
          <Text style={[styles.summaryLabel, { color: colors.tabBarInactive }]}>Open</Text>
        </View>

        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Ionicons name="cash-outline" size={22} color="#30D158" />
          <Text style={[styles.summaryValue, { color: colors.text }]}>
            KES {formatKES(paidToday)}
          </Text>
          <Text style={[styles.summaryLabel, { color: colors.tabBarInactive }]}>Paid Today</Text>
        </View>
      </View>

      {/* Sub-tabs */}
      <View style={[styles.subTabRow, { paddingHorizontal: 20, marginBottom: 12 }]}>
        {[
          { key: "queue",  label: "Queue",  count: queueCount },
          { key: "open",   label: "Open",   count: openCount },
          { key: "credit", label: "Credit", count: unsettledCredits.length },
          { key: "cash",   label: "Cash",   count: cashMovements.length },
        ].map((t) => (
          <TouchableOpacity
            key={t.key}
            style={[
              styles.subTab,
              {
                borderBottomWidth: tab === t.key ? 2 : 0,
                borderBottomColor: colors.accent,
              },
            ]}
            onPress={() => setTab(t.key)}
          >
            <Text style={{
              color: tab === t.key ? colors.accent : colors.tabBarInactive,
              fontWeight: tab === t.key ? "700" : "400",
              fontSize: 14,
            }}>
              {t.label}{t.count > 0 ? ` (${t.count})` : ""}
            </Text>
          </TouchableOpacity>
        ))}

        <TouchableOpacity
          onPress={() => { loadCashierData(); loadUnsettledCredits(); loadCashMovements(); }}
          style={[styles.refreshPill, { borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel="Refresh"
        >
          <Ionicons name="refresh-outline" size={14} color={colors.tabBarInactive} />
          <Text style={{ color: colors.tabBarInactive, fontSize: 12, fontWeight: "600" }}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {cashierLoading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} />
      ) : tab === "cash" ? (
        <>
          {cashPosition && (
            <View style={[styles.cashPositionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.rowBetween}>
                <Text style={{ color: colors.tabBarInactive, fontSize: 13 }}>Expected Cash</Text>
                <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>
                  KES {formatKES(cashPosition.expected_cash)}
                </Text>
              </View>
              <View style={styles.rowBetween}>
                <Text style={{ color: colors.tabBarInactive, fontSize: 12 }}>
                  Opening {formatKES(cashPosition.opening_cash)}
                  {"  •  "}Sales {formatKES(cashPosition.cash_sales)}
                  {"  •  "}In {formatKES(cashPosition.cash_in_movements)}
                  {"  •  "}Out {formatKES(cashPosition.cash_out_movements)}
                </Text>
                {cashPosition._localEstimate && (
                  <Text style={{ color: colors.tabBarInactive, fontSize: 10 }}>est.</Text>
                )}
              </View>
            </View>
          )}
          <FlatList
            data={cashMovements}
            keyExtractor={(item) => item.id?.toString()}
            renderItem={({ item }) => <CashMovementRow item={item} colors={colors} />}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 120, paddingHorizontal: 20 }}
            ListEmptyComponent={
              <Text style={{ color: colors.tabBarInactive, textAlign: "center", marginTop: 20, opacity: 0.6 }}>
                No cash movements this session.
              </Text>
            }
          />
        </>
      ) : tab === "credit" ? (
        <FlatList
          data={unsettledCredits}
          keyExtractor={(item) => item.id?.toString()}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.receiptCard, {
                backgroundColor: colors.card,
                borderColor: colors.border,
                marginHorizontal: 20,
              }]}
              onPress={() => onOpenReceipt({ _creditSettlement: true, credit: item })}
              activeOpacity={0.75}
            >
              <View style={styles.rowBetween}>
                <Text style={[styles.receiptNumber, { color: colors.text }]}>
                  {item.customer_name}
                </Text>
                <View style={[styles.statusBadge, { backgroundColor: "#BF5AF220" }]}>
                  <Text style={{ color: "#BF5AF2", fontWeight: "700", fontSize: 11 }}>
                    CREDIT
                  </Text>
                </View>
              </View>
              {item.customer_phone ? (
                <Text style={{ color: colors.tabBarInactive, fontSize: 13, marginTop: 4 }}>
                  {item.customer_phone}
                </Text>
              ) : null}
              <View style={styles.rowBetween}>
                <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16, marginTop: 6 }}>
                  KES {formatKES(item.credit_amount)}
                </Text>
                <Text style={{
                  color: new Date(item.due_date) < new Date() ? "#FF453A" : colors.tabBarInactive,
                  fontSize: 12, marginTop: 6,
                }}>
                  Due: {item.due_date}
                </Text>
              </View>
            </TouchableOpacity>
          )}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 120 }}
          ListEmptyComponent={
            <Text style={{ color: colors.tabBarInactive, textAlign: "center", marginTop: 20, opacity: 0.6 }}>
              No unsettled credits.
            </Text>
          }
        />
      ) : (
        <FlatList
          data={currentData}
          keyExtractor={(item) => item.id?.toString()}
          renderItem={({ item }) => (
            <ReceiptCard item={item} onPress={onOpenReceipt} colors={colors} />
          )}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 120, paddingHorizontal: 20 }}
          ListEmptyComponent={
            <Text style={{ color: colors.tabBarInactive, textAlign: "center", marginTop: 20, opacity: 0.6 }}>
              {tab === "queue" ? "No orders waiting." : "No open receipts."}
            </Text>
          }
        />
      )}
    </>
  );
}

// ── MAIN SCREEN ───────────────────────────────────────────

export default function OrdersScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const {
    session,
    loadSession,
    loadCashierData,
    loadUnsettledCredits,
    deleteDraftReceipt,
    getActiveSession,
  } = usePOS();
  const { loadProducts } = useInventory();
  const { refreshMenu }  = useMenu();

  const { permissions, roles } = useAuth();
  // Backend bypasses permission checks for the Admin role, but the login
  // payload's permissions array is built only from RolePermission rows —
  // so mirror the bypass here or Admins won't see the cash FAB.
  const isAdmin = Array.isArray(roles) && roles.some((r) => String(r).toLowerCase() === "admin");
  const canCashMovement = isAdmin || (Array.isArray(permissions) && permissions.includes("pos.cash_movement"));
  const canNonPosSale = isAdmin || (Array.isArray(permissions) && permissions.includes("pos.non_pos_sale"));

  const [activeView, setActiveView]               = useState("waiter");
  const [showPOS, setShowPOS]                     = useState(false);
  const [editReceipt, setEditReceipt]             = useState(null);
  const [showReceipt, setShowReceipt]             = useState(false);
  const [showCashierPayment, setShowCashierPayment] = useState(false);
  const [showOpenSession, setShowOpenSession]     = useState(false);
  const [pendingOpenPOS, setPendingOpenPOS]       = useState(false);
  const [showCloseSession, setShowCloseSession]   = useState(false);
  const [selectedReceipt, setSelectedReceipt]     = useState(null);
  const [draftActionReceipt, setDraftActionReceipt] = useState(null);
  const [deletingDraft, setDeletingDraft]         = useState(false);
  const [cashMovementDir, setCashMovementDir]     = useState(null);
  const [pendingCashMovementDir, setPendingCashMovementDir] = useState(null);
  const [showNonPosSale, setShowNonPosSale]       = useState(false);
  const [pendingNonPosSale, setPendingNonPosSale] = useState(false);

  const slideAnim    = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  const backdropAnim = useRef(new Animated.Value(0)).current;
  const focusRefreshRef = useRef({
    loadSession,
    loadCashierData,
    loadUnsettledCredits,
    loadProducts,
    refreshMenu,
  });

  focusRefreshRef.current = {
    loadSession,
    loadCashierData,
    loadUnsettledCredits,
    loadProducts,
    refreshMenu,
  };

  useFocusEffect(
    useCallback(() => {
      focusRefreshRef.current.loadSession();
      focusRefreshRef.current.loadCashierData();
      focusRefreshRef.current.loadUnsettledCredits();
      focusRefreshRef.current.loadProducts();
      focusRefreshRef.current.refreshMenu();
    }, [])
  );

  // ── Header toggle ─────────────────────────────────────
  useEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <View style={[styles.headerToggle, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {["waiter", "cashier"].map((v) => (
            <TouchableOpacity
              key={v}
              style={[
                styles.headerToggleBtn,
                activeView === v && { backgroundColor: colors.accent },
              ]}
              onPress={() => setActiveView(v)}
            >
              <Text style={{
                color: activeView === v ? "#fff" : colors.tabBarInactive,
                fontWeight: "600",
                fontSize: 14,
              }}>
                {v === "waiter" ? "Orders" : "Cashier"}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ),
    });
  }, [navigation, activeView, colors]);

  // ── POS sheet open/close ──────────────────────────────
  const openPOS = useCallback((receipt = null, activeSession = session) => {
    if (!activeSession) {
      setPendingOpenPOS(true);
      setShowOpenSession(true);
      return;
    }
    setEditReceipt(receipt);
    setShowPOS(true);
    Animated.parallel([
      Animated.spring(slideAnim, { toValue: 0, useNativeDriver: true, bounciness: 4 }),
      Animated.timing(backdropAnim, { toValue: 1, duration: 250, useNativeDriver: true }),
    ]).start();
  }, [session, backdropAnim, slideAnim]);

  const closePOS = useCallback(() => {
    Animated.parallel([
      Animated.timing(slideAnim, { toValue: SCREEN_HEIGHT, duration: 220, useNativeDriver: true }),
      Animated.timing(backdropAnim, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start(() => {
      setShowPOS(false);
      setEditReceipt(null);
    });
  }, []);

  const openCashMovement = useCallback(async (direction = "OUT") => {
    const activeSession = await getActiveSession().catch(() => null);
    if (!activeSession) {
      setPendingCashMovementDir(direction);
      setShowOpenSession(true);
      return;
    }
    setCashMovementDir(direction);
  }, [getActiveSession]);

  const openNonPosSale = useCallback(async () => {
    const activeSession = await getActiveSession().catch(() => null);
    if (!activeSession) {
      setPendingNonPosSale(true);
      setShowOpenSession(true);
      return;
    }
    setShowNonPosSale(true);
  }, [getActiveSession]);

  const requireSessionForNonPosSale = useCallback(() => {
    setPendingNonPosSale(true);
    setShowNonPosSale(false);
    setShowOpenSession(true);
  }, []);

  const requireSessionForCashMovement = useCallback(() => {
    setPendingCashMovementDir(cashMovementDir || "OUT");
    setCashMovementDir(null);
    setShowOpenSession(true);
  }, [cashMovementDir]);

  // ── Waiter receipt handlers ───────────────────────────
  const handleEditReceipt = useCallback((receipt) => {
    openPOS(receipt);
  }, [openPOS]);

  const handleViewReceipt = useCallback((receipt) => {
    setSelectedReceipt(receipt);
    setShowReceipt(true);
  }, []);

  const handleDeleteDraftPress = useCallback((receipt) => {
    if (receipt.status !== "DRAFT") return;
    setDraftActionReceipt(receipt);
  }, []);

  const closeDraftActions = useCallback(() => {
    if (deletingDraft) return;
    setDraftActionReceipt(null);
  }, [deletingDraft]);

  const confirmDeleteDraft = useCallback(() => {
    if (!draftActionReceipt || deletingDraft) return;

    Alert.alert(
      "Delete draft receipt?",
      "This receipt has not been submitted yet. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              setDeletingDraft(true);
              await deleteDraftReceipt(draftActionReceipt.id);
              setDraftActionReceipt(null);
            } catch (err) {
              Alert.alert("Delete Failed", err?.message || "Failed to delete draft receipt.");
            } finally {
              setDeletingDraft(false);
            }
          },
        },
      ]
    );
  }, [deleteDraftReceipt, deletingDraft, draftActionReceipt]);

  // ── Cashier receipt handler ───────────────────────────
  const handleCashierOpenReceipt = useCallback((receipt) => {
    setSelectedReceipt(receipt);
    setShowCashierPayment(true);
  }, []);

  // ── Back handler ──────────────────────────────────────
  useEffect(() => {
    const onBack = () => {
      if (showPOS)            { closePOS(); return true; }
      if (showNonPosSale)     { setShowNonPosSale(false); return true; }
      if (showCashierPayment) { setShowCashierPayment(false); return true; }
      if (showReceipt)        { setShowReceipt(false); return true; }
      if (draftActionReceipt) { closeDraftActions(); return true; }
      return false;
    };
    const sub = BackHandler.addEventListener("hardwareBackPress", onBack);
    return () => sub.remove();
  }, [showPOS, showNonPosSale, showCashierPayment, showReceipt, draftActionReceipt, closeDraftActions]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <SafeAreaView style={{ flex: 1 }} edges={["top"]}>

        {activeView === "waiter" ? (
          <WaiterView
            colors={colors}
            onEditReceipt={handleEditReceipt}
            onViewReceipt={handleViewReceipt}
            onDeleteDraftPress={handleDeleteDraftPress}
            onNewOrder={() => openPOS(null)}
          />
        ) : (
          <CashierView
            colors={colors}
            session={session}
            onOpenReceipt={handleCashierOpenReceipt}
            onOpenSession={() => setShowOpenSession(true)}
            onCloseSession={() => setShowCloseSession(true)}
          />
        )}

      </SafeAreaView>

      {/* FAB — waiter: new order, cashier: non-POS sale + cash movement */}
      {activeView === "waiter" && (
        <View style={styles.fabContainer}>
          <TouchableOpacity
            style={[styles.fab, styles.fabLabeled, { backgroundColor: colors.accent }]}
            onPress={() => openPOS(null)}
            accessibilityRole="button"
            accessibilityLabel="New order"
          >
            <Ionicons name="add" size={24} color="#fff" />
            <Text style={styles.fabLabel}>New Order</Text>
          </TouchableOpacity>
        </View>
      )}
      {activeView === "cashier" && (canCashMovement || canNonPosSale) && (
        <View style={styles.fabContainer}>
          {canNonPosSale && (
            <TouchableOpacity
              style={[styles.fab, styles.fabLabeled, { backgroundColor: "#BF5AF2", marginRight: 12 }]}
              onPress={openNonPosSale}
              accessibilityRole="button"
              accessibilityLabel="Non-POS sale"
            >
              <Ionicons name="document-text-outline" size={22} color="#fff" />
              <Text style={styles.fabLabel}>Non-POS</Text>
            </TouchableOpacity>
          )}
          {canCashMovement && (
            <TouchableOpacity
              style={[styles.fab, styles.fabLabeled, { backgroundColor: "#FF9F0A" }]}
              onPress={() => openCashMovement("OUT")}
              accessibilityRole="button"
              accessibilityLabel="Cash movement"
            >
              <Ionicons name="cash-outline" size={22} color="#fff" />
              <Text style={styles.fabLabel}>Cash</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* POS Sheet */}
      {showPOS && (
        <>
          <TouchableWithoutFeedback onPress={closePOS}>
            <Animated.View style={[styles.backdrop, { opacity: backdropAnim }]} />
          </TouchableWithoutFeedback>
          <Animated.View
            style={[
              styles.sheet,
              { backgroundColor: colors.card, transform: [{ translateY: slideAnim }] },
            ]}
          >
            <View style={styles.handleRow}>
              <View style={[styles.handle, { backgroundColor: colors.border }]} />
            </View>
            {/* editReceipt=null → new order, editReceipt=receipt → edit mode */}
            <POSScreen onClose={closePOS} editReceipt={editReceipt} />
          </Animated.View>
        </>
      )}

      {/* Modals */}
      <ReceiptDetailSheet
        visible={showReceipt}
        receipt={selectedReceipt}
        onClose={() => { setShowReceipt(false); setSelectedReceipt(null); }}
      />
      <CashierPaymentSheet
        visible={showCashierPayment}
        receipt={selectedReceipt}
        onClose={() => { setShowCashierPayment(false); setSelectedReceipt(null); }}
      />
      <OpenSessionModal
        visible={showOpenSession}
        onClose={() => {
          setShowOpenSession(false);
          setPendingOpenPOS(false);
          setPendingCashMovementDir(null);
          setPendingNonPosSale(false);
        }}
        onSuccess={(newSession) => {
          setShowOpenSession(false);
          if (pendingOpenPOS) {
            setPendingOpenPOS(false);
            openPOS(null, newSession);
          }
          if (pendingCashMovementDir) {
            const direction = pendingCashMovementDir;
            setPendingCashMovementDir(null);
            setCashMovementDir(direction);
          }
          if (pendingNonPosSale) {
            setPendingNonPosSale(false);
            setShowNonPosSale(true);
          }
        }}
      />
      <CloseSessionModal
        visible={showCloseSession}
        onClose={() => setShowCloseSession(false)}
      />
      <CashMovementSheet
        visible={!!cashMovementDir}
        initialDirection={cashMovementDir || "OUT"}
        onClose={() => setCashMovementDir(null)}
        onRequireSession={requireSessionForCashMovement}
      />
      <NonPosSaleSheet
        visible={showNonPosSale}
        onClose={() => setShowNonPosSale(false)}
        onRequireSession={requireSessionForNonPosSale}
      />
      <DraftReceiptActions
        visible={!!draftActionReceipt}
        receipt={draftActionReceipt}
        deleting={deletingDraft}
        onClose={closeDraftActions}
        onDelete={confirmDeleteDraft}
        colors={colors}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },

  headerToggle: {
    flexDirection: "row",
    borderRadius: 8,
    borderWidth: 1,
    padding: 3,
    gap: 3,
    overflow: "hidden",
  },
  headerToggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },

  summaryContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 12,
    marginBottom: 20,
    gap: 8,
  },
  summaryCard: {
    flex: 1, alignItems: "center",
    paddingVertical: 10, borderRadius: 12, borderWidth: 1,
  },
  summaryValue: { fontSize: 17, fontWeight: "700", marginTop: 4 },
  summaryLabel: { fontSize: 12, marginTop: 2 },

  sectionTitle: { fontSize: 16, fontWeight: "600", marginBottom: 10 },

  subTabRow: { flexDirection: "row", alignItems: "center", gap: 20 },
  subTab:    { paddingBottom: 8 },

  receiptCard: { padding: 14, borderRadius: 10, borderWidth: 1, marginBottom: 10 },
  receiptNumber: { fontSize: 16, fontWeight: "600" },
  statusBadge: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10 },
  editPill: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingVertical: 3, paddingHorizontal: 8, borderRadius: 10, borderWidth: 1,
  },
  refreshPill: {
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingVertical: 5, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1,
  },
  cashPositionCard: {
    marginHorizontal: 20, marginBottom: 12,
    borderWidth: 1, borderRadius: 12, padding: 14, gap: 8,
  },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },

  fabContainer: { position: "absolute", bottom: 20, right: 20, flexDirection: "row", alignItems: "center" },
  fab: {
    height: 60, borderRadius: 30,
    justifyContent: "center", alignItems: "center", elevation: 5,
  },
  fabLabeled: { flexDirection: "row", gap: 8, paddingHorizontal: 22 },
  fabLabel: { color: "#fff", fontWeight: "700", fontSize: 15 },

  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
    zIndex: 10,
  },
  sheet: {
    position: "absolute", bottom: 0, left: 0, right: 0,
    height: SCREEN_HEIGHT * 0.92,
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    zIndex: 11, elevation: 16,
  },
  handleRow: { alignItems: "center", paddingVertical: 10 },
  handle: { width: 40, height: 4, borderRadius: 2 },
  actionSheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  actionSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingBottom: 34,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  actionSheetTitle: {
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
  },
  deleteDraftBtn: {
    marginTop: 22,
    padding: 14,
    borderRadius: 10,
    alignItems: "center",
  },
  cancelActionBtn: {
    marginTop: 10,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
  },
});
