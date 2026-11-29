// components/Inventory/VerificationBadge.jsx
// Displays verification status for stock movements

import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";

export default function VerificationBadge({ requiresVerification, isVerified, colors }) {
  if (!requiresVerification) return null;

  const statusColor = isVerified ? "#30D158" : "#FF9F0A";
  const statusText = isVerified ? "Verified" : "Pending";
  const iconName = isVerified ? "checkmark-circle" : "time-outline";

  return (
    <View style={[styles.badge, { backgroundColor: statusColor + "20" }]}>
      <Ionicons name={iconName} size={12} color={statusColor} />
      <Text style={[styles.text, { color: statusColor }]}>{statusText}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: "flex-start",
    marginTop: 4,
  },
  text: {
    fontSize: 11,
    fontWeight: "600",
    marginLeft: 4,
  },
});
