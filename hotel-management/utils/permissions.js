// utils/permissions.js
// Permission checking utilities for role-based UI gating.

/**
 * Check if user has a specific permission.
 * @param {string[]} permissions - Array of permission strings from AuthContext
 * @param {string} required - Required permission string (e.g., "pos.manage_menu")
 * @returns {boolean}
 */
export const hasPermission = (permissions, required) => {
  if (!permissions || !Array.isArray(permissions)) return false;
  return permissions.includes(required);
};

/**
 * Check if user has ANY of the specified permissions.
 * @param {string[]} permissions - Array of permission strings
 * @param {string[]} required - Array of permission strings to check
 * @returns {boolean}
 */
export const hasAnyPermission = (permissions, required) => {
  if (!permissions || !Array.isArray(permissions)) return false;
  return required.some((perm) => permissions.includes(perm));
};

/**
 * Check if user has ALL of the specified permissions.
 * @param {string[]} permissions - Array of permission strings
 * @param {string[]} required - Array of permission strings to check
 * @returns {boolean}
 */
export const hasAllPermissions = (permissions, required) => {
  if (!permissions || !Array.isArray(permissions)) return false;
  return required.every((perm) => permissions.includes(perm));
};

// Common permission constants
export const PERMISSIONS = {
  POS_VIEW_ORDERS: "pos.view_orders",
  POS_MANAGE_MENU: "pos.manage_menu",
  POS_BACKDATE: "pos.backdate",
  EXPENSES_BACKDATE: "expenses.backdate",
  INVENTORY_BACKDATE: "inventory.backdate",
  INVENTORY_PRODUCT_VIEW: "inventory.product.view",
  INVENTORY_PRODUCT_MANAGE: "inventory.product.manage",
  INVENTORY_PRODUCT_UPDATE: "inventory.product.update",
  INVENTORY_STOCK_VIEW: "inventory.stock.view",
  INVENTORY_STOCK_IN: "inventory.stock.in",
  INVENTORY_STOCK_MANAGE_REASONS: "inventory.stock.manage_reasons",
  INVENTORY_STOCK_VERIFY_MOVEMENTS: "inventory.stock.verify_movements",
  REPORTS_VIEW_SALES: "reports.view_sales",
};

/**
 * Check whether the user may record a transaction on a past business date.
 * Mirrors the backend rule: the app's "*.backdate" permission, or Admin role.
 * @param {string[]} permissions - permission codes from AuthContext
 * @param {string[]} roles - role names from AuthContext
 * @param {string} permissionCode - e.g. PERMISSIONS.EXPENSES_BACKDATE
 * @returns {boolean}
 */
export const canBackdate = (permissions, roles, permissionCode) => {
  const isAdmin = Array.isArray(roles) &&
    roles.some((r) => String(r).toLowerCase() === "admin");
  return isAdmin || hasPermission(permissions, permissionCode);
};

/**
 * Generate a verification permission string for a stock movement reason.
 * Follows the domain.resource.action convention, e.g. reason code "WASTE"
 * -> "inventory.stock.verify_reason_waste".
 * @param {string} code - Reason code (e.g., "WASTE", "BREAKAGE")
 * @returns {string}
 */
export const generateReasonPermission = (code) => {
  const slug = String(code || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `inventory.stock.verify_reason_${slug || "custom"}`;
};
