// services/inventoryService.js

import { graphqlRequest } from "../lib/graphql";


// ======================================================
// NORMALIZERS
// ======================================================

const normalizeCategory = (c) => ({
  id:   c.id,
  name: c.name,
});

const normalizePackaging = (pk) => ({
  id:              pk.id,
  label:           pk.label,
  quantity_in_base: Number(pk.quantityInBase ?? 0),
  is_purchase_unit: Boolean(pk.isPurchaseUnit),
  is_sale_unit:     Boolean(pk.isSaleUnit),
});

const normalizeProduct = (p) => ({
  id:                  p.id,
  name:                p.name,
  category:            p.category ? normalizeCategory(p.category) : null,
  unit:                p.unit,
  current_stock:       Number(p.currentStock ?? 0),
  cost_per_unit:       p.costPerUnit != null ? Number(p.costPerUnit) : null,
  reorder_level:       p.reorderLevel != null ? Number(p.reorderLevel) : null,
  auto_deduct_on_sale: p.autoDeductOnSale ?? false,
  packagings:          (p.packagings || []).map(normalizePackaging),
  created_at:          p.createdAt,
});

const normalizeMovement = (m) => ({
  id:            m.id,
  movement_type: m.movementType,
  reason:        m.reason, // Now an object { id, code, name, ... } or null
  reasonCode:    m.reasonCode, // Legacy string fallback
  quantity:      Number(m.quantity ?? 0),
  notes:         m.notes || "",
  occurred_at:   m.occurredAt ?? null,
  is_backdated:  Boolean(m.isBackdated),
  created_at:    m.createdAt,
  performed_by:  m.performedBy?.name || "Unknown",
  menu_item_id:  m.menuItemId ?? null,
  order_item_id: m.orderItemId ?? null,
  menu_item:     m.menuItem ? { id: m.menuItem.id, name: m.menuItem.name } : null,
  order_item:    m.orderItem ? { id: m.orderItem.id, product_name: m.orderItem.productName } : null,
});

const normalizeReconciliation = (r) => ({
  id:               r.id,
  product:          normalizeProduct(r.product),
  system_quantity:  Number(r.systemQuantity ?? 0),
  counted_quantity: Number(r.countedQuantity ?? 0),
  difference:       Number(r.difference ?? 0),
  status:           r.status,
  counted_at:       r.countedAt,
  counted_by:       r.countedBy?.name || "Unknown",
  notes:            r.notes || null,
  client_id:        r.clientId || null,
  occurred_at:      r.occurredAt || null,
  is_backdated:     Boolean(r.isBackdated),
});

// Category fields used in product queries
const CATEGORY_FIELDS = `
  category { id name }
`;

const PACKAGING_FIELDS = `
  packagings { id label quantityInBase isPurchaseUnit isSaleUnit }
`;

const PRODUCT_FIELDS = `
  id name unit currentStock costPerUnit reorderLevel autoDeductOnSale createdAt
  ${CATEGORY_FIELDS}
  ${PACKAGING_FIELDS}
`;

const RECONCILIATION_FIELDS = `
  id
  product { ${PRODUCT_FIELDS} }
  systemQuantity
  countedQuantity
  difference
  status
  countedAt
  countedBy { name }
  notes
  clientId
  occurredAt
  isBackdated
`;


// ======================================================
// FETCH ALL CATEGORIES
// ======================================================

export const fetchCategories = async () => {
  const data = await graphqlRequest(`
    query {
      categories {
        id
        name
      }
    }
  `);
  return (data?.categories || []).map(normalizeCategory);
};


// ======================================================
// CREATE CATEGORY
// ======================================================

export const createCategoryService = async (name) => {
  const data = await graphqlRequest(
    `
    mutation($input: CreateCategoryInput!) {
      createCategory(input: $input) {
        id
        name
      }
    }
  `,
    { input: { name: name.trim() } }
  );
  return normalizeCategory(data.createCategory);
};


// ======================================================
// SUGGEST CATEGORY BY PRODUCT NAME
// Called when item name has 3+ characters to auto-select
// the category based on existing products.
// ======================================================

export const suggestCategoryService = async (productName) => {
  if (!productName || productName.trim().length < 3) return null;

  const data = await graphqlRequest(
    `
    query($productName: String!) {
      suggestCategory(productName: $productName) {
        category { id name }
        matchedProductName
      }
    }
  `,
    { productName: productName.trim() }
  );

  if (!data?.suggestCategory) return null;

  return {
    category:             normalizeCategory(data.suggestCategory.category),
    matched_product_name: data.suggestCategory.matchedProductName,
  };
};


// ======================================================
// FETCH ALL PRODUCTS
// ======================================================

export const fetchProducts = async () => {
  const data = await graphqlRequest(
    `
    query {
      products {
        ${PRODUCT_FIELDS}
      }
    }
  `);
  return (data?.products || []).map(normalizeProduct);
};


// ======================================================
// FETCH STOCK MOVEMENTS FOR A PRODUCT
// ======================================================

export const fetchStockMovements = async (productId) => {
  const data = await graphqlRequest(
    `
    query($productId: ID) {
      stockMovements(productId: $productId) {
        id movementType reasonCode quantity notes createdAt occurredAt isBackdated
        reason { id code name category consumptionType }
        performedBy { name }
        menuItemId orderItemId
        menuItem { id name }
        orderItem { id productName }
      }
    }
  `,
    { productId }
  );
  return (data?.stockMovements || []).map(normalizeMovement);
};


// ======================================================
// FETCH PENDING RECONCILIATIONS
// ======================================================

export const fetchPendingReconciliations = async () => {
  const data = await graphqlRequest(`
    query {
      pendingReconciliations {
        ${RECONCILIATION_FIELDS}
      }
    }
  `);
  return (data?.pendingReconciliations || []).map(normalizeReconciliation);
};


// ======================================================
// CREATE PRODUCT (standalone — no stock)
// Now sends categoryId instead of category string
// ======================================================

export const createProductService = async (input) => {
  return graphqlRequest(
    `
    mutation($input: CreateProductInput!) {
      createProduct(input: $input) {
        ${PRODUCT_FIELDS}
      }
    }
  `,
    {
      input: {
        name:               input.name,
        unit:               input.unit,
        categoryId:         input.category_id || null,
        autoDeductOnSale:   input.auto_deduct_on_sale ?? false,
        ...(input.cost_per_unit != null || input.costPerUnit != null
          ? { costPerUnit: Number(input.cost_per_unit ?? input.costPerUnit) }
          : {}),
        ...(input.cost_packaging || input.costPackaging
          ? { costPackaging: input.cost_packaging ?? input.costPackaging }
          : {}),
      },
    }
  );
};


// ======================================================
// ADD STOCK FROM EXPENSE — ATOMIC
// ======================================================

export const addStockFromExpenseService = async ({
  product_id,
  quantity,
  expense_item_id,
  packaging,
}) => {
  return graphqlRequest(
    `
    mutation($input: AddStockFromExpenseInput!) {
      addStockFromExpense(input: $input) {
        id movementType reason quantity createdAt
      }
    }
  `,
    {
      input: {
        productId:      product_id,
        quantity:       Number(quantity),
        expenseItemId:  expense_item_id,
        packaging:      packaging || null,
      },
    }
  );
};


// ======================================================
// CREATE PRODUCT WITH STOCK — ATOMIC
// Now sends categoryId instead of category string
// ======================================================

export const createProductWithStockService = async ({
  name,
  unit,
  category_id,
  quantity,
  expense_item_id,
  auto_deduct_on_sale,
  packaging,
}) => {
  return graphqlRequest(
    `
    mutation($input: CreateProductWithStockInput!) {
      createProductWithStock(input: $input) {
        ${PRODUCT_FIELDS}
      }
    }
  `,
    {
      input: {
        name:               name,
        unit:               unit,
        categoryId:         category_id || null,
        quantity:           Number(quantity),
        expenseItemId:      expense_item_id,
        autoDeductOnSale:   auto_deduct_on_sale ?? false,
        packaging:          packaging || null,
      },
    }
  );
};


// ======================================================
// ADD STOCK (IN)
// ======================================================

export const addStockService = async (input) => {
  return graphqlRequest(
    `
    mutation($input: AddStockInput!) {
      addStock(input: $input) {
        id movementType reason quantity createdAt occurredAt isBackdated
      }
    }
  `,
    {
      input: {
        productId:         input.product_id,
        quantity:          Number(input.quantity),
        reason:            input.reason,
        fundedByBusiness:  input.funded_by_business ?? true,
        expenseItemId:     input.expense_item_id || null,
        notes:             input.notes || null,
        packaging:         input.packaging || null,
        occurredAt:        input.occurred_at || null,
        balanceReturnForReasonId:
          input.balance_return_for_reason_id ?? input.balanceReturnForReasonId ?? null,
        clientId:          input.client_id ?? input.clientId ?? null,
      },
    }
  );
};


// ======================================================
// REMOVE STOCK (OUT)
// ======================================================

export const removeStockService = async (input) => {
  return graphqlRequest(
    `
    mutation($input: RemoveStockInput!) {
      removeStock(input: $input) {
        id movementType reason quantity createdAt occurredAt isBackdated
      }
    }
  `,
    {
      input: {
        productId: input.product_id,
        quantity:  Number(input.quantity),
        reason:    input.reason,
        notes:     input.notes || null,
        packaging: input.packaging || null,
        occurredAt: input.occurred_at || null,
      },
    }
  );
};


// ======================================================
// PRODUCT PACKAGING (unit conversion)
// createProductPackaging is an upsert by label —
// reuse it for edits.
// ======================================================

export const createProductPackagingService = async ({
  product_id,
  label,
  quantity_in_base,
  is_purchase_unit,
  is_sale_unit,
}) => {
  const data = await graphqlRequest(
    `
    mutation($input: CreateProductPackagingInput!) {
      createProductPackaging(input: $input) {
        id label quantityInBase isPurchaseUnit isSaleUnit
      }
    }
  `,
    {
      input: {
        productId:       String(product_id),
        label:           String(label).trim(),
        quantityInBase:  Number(quantity_in_base),
        isPurchaseUnit:  Boolean(is_purchase_unit),
        isSaleUnit:      Boolean(is_sale_unit),
      },
    }
  );
  return normalizePackaging(data.createProductPackaging);
};

export const deleteProductPackagingService = async (packagingId) => {
  await graphqlRequest(
    `
    mutation($packagingId: ID!) {
      deleteProductPackaging(packagingId: $packagingId)
    }
  `,
    { packagingId: String(packagingId) }
  );
  return true;
};


// ======================================================
// SUBMIT STOCK RECONCILIATION (BULK)
// ======================================================

export const submitReconciliationService = async (counts, occurredAt = null) => {
  const data = await graphqlRequest(
    `
    mutation($input: SubmitReconciliationInput!) {
      submitReconciliation(input: $input) {
        ${RECONCILIATION_FIELDS}
      }
    }
  `,
    {
      input: {
        counts: counts.map((c) => ({
          productId:       c.product_id,
          countedQuantity: Number(c.counted_quantity),
          clientId:        c.client_id || null,
        })),
        occurredAt: occurredAt || null,
      },
    }
  );
  return (data?.submitReconciliation || []).map(normalizeReconciliation);
};


// ======================================================
// APPROVE RECONCILIATION
// ======================================================

export const approveReconciliationService = async (reconciliationId) => {
  const data = await graphqlRequest(
    `
    mutation($reconciliationId: ID!) {
      approveReconciliation(reconciliationId: $reconciliationId) {
        ${RECONCILIATION_FIELDS}
      }
    }
  `,
    { reconciliationId }
  );
  return normalizeReconciliation(data.approveReconciliation);
};


// ======================================================
// REJECT RECONCILIATION
// ======================================================

export const rejectReconciliationService = async (reconciliationId, notes) => {
  const data = await graphqlRequest(
    `
    mutation($reconciliationId: ID!, $notes: String) {
      rejectReconciliation(reconciliationId: $reconciliationId, notes: $notes) {
        ${RECONCILIATION_FIELDS}
      }
    }
  `,
    { reconciliationId, notes: notes || null }
  );
  return normalizeReconciliation(data.rejectReconciliation);
};


// ======================================================
// STOCK MOVEMENT REASONS
// ======================================================

const normalizeReasonProduct = (rp) => ({
  id:           rp.id,
  product_id:   rp.productId ?? rp.product_id,
  product_name: rp.productName ?? rp.product_name ?? "",
  unit:         rp.unit ?? "",
  quantity:     Number(rp.quantity ?? 0),
});

const normalizeReasonProductsInput = (products) => {
  if (!Array.isArray(products)) return undefined;
  return products
    .map((p) => {
      const productId = p.product_id ?? p.productId;
      if (productId == null) return null;
      return {
        productId: String(productId),
        quantity:  Number(p.quantity),
      };
    })
    .filter((p) => p && Number.isFinite(p.quantity) && p.quantity > 0);
};

const normalizeReason = (r) => ({
  id:                    r.id,
  code:                  r.code,
  name:                  r.name,
  appliesToIn:           r.appliesToIn ?? false,
  appliesToOut:          r.appliesToOut ?? false,
  requiresExpense:       r.requiresExpense ?? false,
  isSaleRelated:         r.isSaleRelated ?? false,
  requiresVerification:  r.requiresVerification ?? false,
  verificationPermission: r.verificationPermission || null,
  category:              r.category || null,
  consumptionType:       r.consumptionType || null,
  reason_products:       (r.reasonProducts ?? r.reason_products ?? []).map(normalizeReasonProduct),
  sortOrder:             Number(r.sortOrder ?? 0),
  isSystem:              r.isSystem ?? false,
  isActive:              r.isActive ?? true,
  createdAt:             r.createdAt,
  updatedAt:             r.updatedAt,
});

const REASON_FIELDS = `
  id code name appliesToIn appliesToOut requiresExpense
  isSaleRelated requiresVerification verificationPermission
  category consumptionType sortOrder isSystem isActive
  reasonProducts {
    id
    productId
    productName
    unit
    quantity
  }
  createdAt updatedAt
`;

export const fetchStockMovementReasons = async (direction = null, activeOnly = true) => {
  const data = await graphqlRequest(
    `
    query($direction: String, $activeOnly: Boolean!) {
      stockMovementReasons(direction: $direction, activeOnly: $activeOnly) {
        ${REASON_FIELDS}
      }
    }
  `,
    { direction, activeOnly }
  );
  return (data?.stockMovementReasons || []).map(normalizeReason);
};

export const fetchStockMovementReason = async (id) => {
  const data = await graphqlRequest(
    `
    query($id: ID!) {
      stockMovementReason(id: $id) {
        ${REASON_FIELDS}
      }
    }
  `,
    { id }
  );
  return data?.stockMovementReason ? normalizeReason(data.stockMovementReason) : null;
};

export const createStockMovementReasonService = async (input) => {
  const reasonProducts = normalizeReasonProductsInput(input.reasonProducts ?? input.reason_products);
  const data = await graphqlRequest(
    `
    mutation($input: CreateStockMovementReasonInput!) {
      createStockMovementReason(input: $input) {
        ${REASON_FIELDS}
      }
    }
  `,
    {
      input: {
        code:                  input.code,
        name:                  input.name,
        appliesToIn:           input.appliesToIn ?? false,
        appliesToOut:          input.appliesToOut ?? false,
        requiresExpense:       input.requiresExpense ?? false,
        isSaleRelated:         input.isSaleRelated ?? false,
        requiresVerification:  input.requiresVerification ?? false,
        verificationPermission: input.verificationPermission || null,
        category:              input.category || "OTHER",
        consumptionType:       input.consumptionType || undefined,
        reasonProducts,
        sortOrder:             input.sortOrder ?? 0,
      },
    }
  );
  return normalizeReason(data.createStockMovementReason);
};

export const updateStockMovementReasonService = async (id, input) => {
  const reasonProducts = normalizeReasonProductsInput(input.reasonProducts ?? input.reason_products);
  const data = await graphqlRequest(
    `
    mutation($input: UpdateStockMovementReasonInput!) {
      updateStockMovementReason(input: $input) {
        ${REASON_FIELDS}
      }
    }
  `,
    {
      input: {
        reasonId:             String(id),
        name:                  input.name,
        appliesToIn:           input.appliesToIn,
        appliesToOut:          input.appliesToOut,
        requiresExpense:       input.requiresExpense,
        isSaleRelated:         input.isSaleRelated,
        requiresVerification:  input.requiresVerification,
        verificationPermission: input.verificationPermission,
        category:              input.category,
        consumptionType:       input.consumptionType,
        reasonProducts,
        sortOrder:             input.sortOrder,
        isActive:              input.isActive,
      },
    }
  );
  return normalizeReason(data.updateStockMovementReason);
};

export const deleteStockMovementReasonService = async (id) => {
  await graphqlRequest(
    `
    mutation($reasonId: ID!) {
      deleteStockMovementReason(reasonId: $reasonId)
    }
  `,
    { reasonId: String(id) }
  );
  return true;
};


// ======================================================
// UPDATE PRODUCT REORDER LEVEL (par level)
// Online-only — not part of the offline sync registry.
// Pass null to clear back to the default <10 rule.
// ======================================================

export const updateProductReorderLevelService = async (productId, reorderLevel) => {
  const data = await graphqlRequest(
    `
    mutation($input: UpdateProductReorderLevelInput!) {
      updateProductReorderLevel(input: $input) {
        id
        reorderLevel
      }
    }
  `,
    {
      input: {
        productId:    String(productId),
        reorderLevel: reorderLevel != null ? Number(reorderLevel) : null,
      },
    }
  );
  const result = data?.updateProductReorderLevel;
  return result
    ? { id: result.id, reorder_level: result.reorderLevel != null ? Number(result.reorderLevel) : null }
    : null;
};


// ======================================================
// UPDATE PRODUCT COST
// ======================================================

export const updateProductCostService = async ({
  product_id,
  cost_per_unit,
  cost_packaging = null,
}) => {
  const data = await graphqlRequest(
    `
    mutation($input: UpdateProductCostInput!) {
      updateProductCost(input: $input) {
        id
        costPerUnit
      }
    }
  `,
    {
      input: {
        productId:    String(product_id),
        costPerUnit:  cost_per_unit != null ? Number(cost_per_unit) : null,
        costPackaging: cost_packaging || null,
      },
    }
  );
  const result = data?.updateProductCost;
  return result
    ? { id: result.id, cost_per_unit: result.costPerUnit != null ? Number(result.costPerUnit) : null }
    : null;
};