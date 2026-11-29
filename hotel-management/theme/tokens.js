// theme/tokens.js
// Design tokens: spacing, radius, typography, semantic colors.
// Colors here are scheme-aware helpers; base palette stays in colors.js.

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
};

export const Typography = {
  screenTitle: { fontSize: 22, fontWeight: "700" },
  sectionHeading: { fontSize: 18, fontWeight: "700" },
  cardHeading: { fontSize: 16, fontWeight: "600" },
  primaryValue: { fontSize: 22, fontWeight: "700" },
  body: { fontSize: 14, fontWeight: "400" },
  secondary: { fontSize: 13, fontWeight: "400" },
  label: { fontSize: 12, fontWeight: "500" },
};

// Semantic colors — used for status, not branding.
// These work on both light and dark schemes.
export const SemanticColors = {
  success: "#30D158",
  warning: "#FF9F0A",
  danger: "#FF453A",
  info: "#0A84FF",
};

export const touchTarget = 44; // minimum accessible touch size (dp)
