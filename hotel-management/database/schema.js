// database/schema.js
import { appSchema, tableSchema } from '@nozbe/watermelondb';

export default appSchema({
  version: 7, // v7: sync contract tables (categories, menu_categories, credit_accounts, cash_movements, expense_payments, stock_movements, salary_payments) + queue attempts + HR/POS column alignment

  tables: [
    tableSchema({
      name: 'products',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'category_id', type: 'string', isOptional: true },
        { name: 'unit', type: 'string' },
        { name: 'current_stock', type: 'number' },
        { name: 'auto_deduct_on_sale', type: 'boolean' },
        { name: 'packagings', type: 'string', isOptional: true }, // JSON array of {id,label,quantity_in_base,is_purchase_unit,is_sale_unit}
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'receipts',
      columns: [
        { name: 'session_id', type: 'string' },
        { name: 'receipt_number', type: 'string' },
        { name: 'subtotal', type: 'number' },
        { name: 'discount', type: 'number' },
        { name: 'total', type: 'number' },
        { name: 'balance', type: 'number' },
        { name: 'status', type: 'string' }, // OPEN, PENDING, PAID, CREDIT
        { name: 'table_note', type: 'string', isOptional: true },
        { name: 'submitted_at', type: 'number', isOptional: true },
        { name: 'created_by', type: 'string', isOptional: true },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'orders',
      columns: [
        { name: 'receipt_id', type: 'string', isIndexed: true },
        { name: 'is_saved', type: 'boolean' },
        { name: 'is_refunded', type: 'boolean' },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'order_items',
      columns: [
        { name: 'order_id', type: 'string', isIndexed: true },
        { name: 'product_id', type: 'string' },
        { name: 'product_name', type: 'string' },
        { name: 'quantity', type: 'number' },
        { name: 'listed_price', type: 'number' },
        { name: 'final_price', type: 'number' },
        { name: 'line_total', type: 'number' },
        { name: 'price_overridden', type: 'boolean' },
        { name: 'price_override_reason', type: 'string', isOptional: true },
        { name: 'menu_item_id', type: 'string', isOptional: true },
        { name: 'synced', type: 'boolean', isOptional: true },
      ],
    }),
    tableSchema({
      name: 'expenses',
      columns: [
        { name: 'product_id', type: 'string', isOptional: true, isIndexed: true },
        { name: 'item_name', type: 'string' },
        { name: 'quantity', type: 'number' },
        { name: 'unit_price', type: 'number' },
        { name: 'total_price', type: 'number' },
        { name: 'amount_paid', type: 'number' },
        { name: 'balance', type: 'number' },
        { name: 'is_fully_paid', type: 'boolean' },
        { name: 'supplier_name', type: 'string', isOptional: true },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'employees',
      columns: [
        { name: 'name', type: 'string' },
        { name: 'role', type: 'string' },
        { name: 'permissions', type: 'string' }, // JSON string
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'mutation_queue',
      columns: [
        { name: 'client_id', type: 'string', isIndexed: true },
        { name: 'mutation_type', type: 'string' },
        { name: 'payload', type: 'string' }, // JSON string
        { name: 'status', type: 'string', isIndexed: true }, // PENDING, SYNCING, FAILED
        { name: 'created_at', type: 'number' },
        { name: 'attempts', type: 'number' },
        { name: 'error', type: 'string', isOptional: true },
      ],
    }),
    tableSchema({
      name: 'attendance',
      columns: [
        { name: 'employee_id', type: 'string', isIndexed: true },
        { name: 'employee_name', type: 'string' },
        { name: 'date', type: 'string' }, // ISO date string
        { name: 'check_in_time', type: 'string', isOptional: true },
        { name: 'check_out_time', type: 'string', isOptional: true },
        { name: 'checkin_client_id', type: 'string', isOptional: true },
        { name: 'checkout_client_id', type: 'string', isOptional: true },
        { name: 'time_in', type: 'string', isOptional: true },
        { name: 'time_out', type: 'string', isOptional: true },
        { name: 'source', type: 'string', isOptional: true },
        { name: 'notes', type: 'string', isOptional: true },
        { name: 'recorded_by_id', type: 'string', isOptional: true },
        { name: 'status', type: 'string' }, // PRESENT, ABSENT, LATE, etc.
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'leave_requests',
      columns: [
        { name: 'employee_id', type: 'string', isIndexed: true },
        { name: 'employee_name', type: 'string' },
        { name: 'leave_type', type: 'string' },
        { name: 'start_date', type: 'string' },
        { name: 'end_date', type: 'string' },
        { name: 'reason', type: 'string', isOptional: true },
        { name: 'reviewed_by_id', type: 'string', isOptional: true },
        { name: 'reviewed_at', type: 'number', isOptional: true },
        { name: 'review_notes', type: 'string', isOptional: true },
        { name: 'status', type: 'string' }, // PENDING, APPROVED, REJECTED
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced', type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'pnls',
      columns: [
        { name: 'period_start', type: 'string' },
        { name: 'period_end',   type: 'string' },
        { name: 'revenue',      type: 'number' },
        { name: 'cogs',         type: 'number' },
        { name: 'expenses',     type: 'number' },
        { name: 'net_income',   type: 'number' },
      ],
    }),
    tableSchema({
      name: 'balances',
      columns: [
        { name: 'as_of',        type: 'string' },
        { name: 'assets',       type: 'string' },
        { name: 'liabilities',  type: 'string' },
        { name: 'equity',       type: 'number' },
      ],
    }),
    tableSchema({
      name: 'agings',
      columns: [
        { name: 'timestamp', type: 'string' },
        { name: 'credits',   type: 'string' },
        { name: 'payables',  type: 'string' },
      ],
    }),
    tableSchema({
      name: 'business_info',
      columns: [
        { name: 'schema_name',     type: 'string', isIndexed: true },
        { name: 'name',            type: 'string', isOptional: true },
        { name: 'logo',            type: 'string', isOptional: true }, // remote URL from server
        { name: 'logo_local_uri',  type: 'string', isOptional: true }, // local file URI while upload pending
        { name: 'logo_pending',    type: 'boolean' },
        { name: 'updated_at',      type: 'number' },
      ],
    }),
    tableSchema({
      name: 'salary_records',
      columns: [
        { name: 'employee_id',   type: 'string' },
        { name: 'employee_name', type: 'string' },
        { name: 'month',         type: 'number' },
        { name: 'year',          type: 'number' },
        { name: 'basic_salary',  type: 'number' },
        { name: 'allowances',    type: 'number' },
        { name: 'deductions',    type: 'number' },
        { name: 'net_salary',    type: 'number' },
        { name: 'period_year',   type: 'number', isOptional: true },
        { name: 'period_month',  type: 'number', isOptional: true },
        { name: 'base_monthly',  type: 'number', isOptional: true },
        { name: 'working_days',  type: 'number', isOptional: true },
        { name: 'days_present',  type: 'number', isOptional: true },
        { name: 'days_on_leave', type: 'number', isOptional: true },
        { name: 'gross_amount',  type: 'number', isOptional: true },
        { name: 'net_amount',    type: 'number', isOptional: true },
        { name: 'total_paid',    type: 'number', isOptional: true },
        { name: 'balance',       type: 'number', isOptional: true },
        { name: 'approved_by_id', type: 'string', isOptional: true },
        { name: 'approved_at',   type: 'number', isOptional: true },
        { name: 'status',        type: 'string' }, // DRAFT, APPROVED, PAID
        { name: 'created_at',    type: 'number' }, // Unix timestamp (ms)
        { name: 'updated_at',    type: 'number' }, // Unix timestamp (ms)
        { name: 'synced',        type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'pos_sessions',
      columns: [
        { name: 'employee_id',   type: 'string', isOptional: true },
        { name: 'employee_name', type: 'string', isOptional: true },
        { name: 'opened_at',     type: 'number' },
        { name: 'closed_at',     type: 'number', isOptional: true },
        { name: 'opening_cash',  type: 'number' },
        { name: 'closing_cash',  type: 'number', isOptional: true },
        { name: 'is_active',     type: 'boolean', isIndexed: true },
        { name: 'synced',        type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'payments',
      columns: [
        { name: 'receipt_id',  type: 'string', isIndexed: true },
        { name: 'method',      type: 'string' },
        { name: 'amount',      type: 'number' },
        { name: 'received_by', type: 'string', isOptional: true },
        { name: 'created_at',  type: 'number' },
        { name: 'synced',      type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'menu_items',
      columns: [
        { name: 'name',           type: 'string' },
        { name: 'emoji',          type: 'string', isOptional: true },
        { name: 'price',          type: 'number' },
        { name: 'is_available',   type: 'boolean' },
        { name: 'is_pinned',      type: 'boolean' },
        { name: 'category',       type: 'string' },
        { name: 'has_inventory',  type: 'boolean' },
        { name: 'product_id',     type: 'string', isOptional: true },
        { name: 'is_recipe',      type: 'boolean' },
        { name: 'recipe_cost',    type: 'number', isOptional: true },
        { name: 'order_count',    type: 'number' },
        { name: 'created_at',     type: 'number' },
        { name: 'updated_at',     type: 'number' },
        { name: 'synced',         type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'menu_item_ingredients',
      columns: [
        { name: 'item_id',      type: 'string', isIndexed: true },
        { name: 'product_id',   type: 'string' },
        { name: 'product_name', type: 'string' },
        { name: 'unit',         type: 'string', isOptional: true },
        { name: 'quantity',     type: 'number' },
      ],
    }),
    tableSchema({
      name: 'categories',
      columns: [
        { name: 'name',       type: 'string' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced',     type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'menu_categories',
      columns: [
        { name: 'key',        type: 'string', isIndexed: true },
        { name: 'label',      type: 'string' },
        { name: 'created_at', type: 'number' },
        { name: 'updated_at', type: 'number' },
        { name: 'synced',     type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'credit_accounts',
      columns: [
        { name: 'receipt_id',      type: 'string', isIndexed: true },
        { name: 'customer_name',   type: 'string' },
        { name: 'customer_phone',  type: 'string', isOptional: true },
        { name: 'credit_amount',   type: 'number' },
        { name: 'due_date',        type: 'string', isOptional: true },
        { name: 'is_settled',     type: 'boolean', isIndexed: true },
        { name: 'settled_at',      type: 'number', isOptional: true },
        { name: 'created_at',      type: 'number' },
        { name: 'updated_at',      type: 'number' },
        { name: 'synced',          type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'cash_movements',
      columns: [
        { name: 'pos_session_id',      type: 'string', isOptional: true, isIndexed: true },
        { name: 'recorded_by_id',      type: 'string', isOptional: true },
        { name: 'direction',           type: 'string' }, // IN, OUT
        { name: 'category',            type: 'string' },
        { name: 'amount',              type: 'number' },
        { name: 'method',              type: 'string', isOptional: true },
        { name: 'reference',           type: 'string', isOptional: true },
        { name: 'notes',               type: 'string', isOptional: true },
        { name: 'receipt_id',          type: 'string', isOptional: true },
        { name: 'expense_payment_id',  type: 'string', isOptional: true },
        { name: 'salary_payment_id',   type: 'string', isOptional: true },
        { name: 'occurred_at',         type: 'number', isOptional: true },
        { name: 'created_at',          type: 'number' },
        { name: 'synced',              type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'expense_payments',
      columns: [
        { name: 'expense_id',    type: 'string', isIndexed: true },
        { name: 'amount',        type: 'number' },
        { name: 'method',        type: 'string', isOptional: true },
        { name: 'reference',     type: 'string', isOptional: true },
        { name: 'paid_by_id',    type: 'string', isOptional: true },
        { name: 'pos_session_id', type: 'string', isOptional: true },
        { name: 'paid_at',       type: 'number', isOptional: true },
        { name: 'synced',        type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'stock_movements',
      columns: [
        { name: 'product_id',    type: 'string', isIndexed: true },
        { name: 'quantity',      type: 'number' },
        { name: 'movement_type', type: 'string' }, // IN, OUT
        { name: 'reason',        type: 'string', isOptional: true },
        { name: 'notes',         type: 'string', isOptional: true },
        { name: 'created_at',    type: 'number' },
        { name: 'synced',        type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'salary_payments',
      columns: [
        { name: 'salary_record_id', type: 'string', isIndexed: true },
        { name: 'amount',           type: 'number' },
        { name: 'payment_method',   type: 'string', isOptional: true },
        { name: 'reference',        type: 'string', isOptional: true },
        { name: 'notes',            type: 'string', isOptional: true },
        { name: 'paid_by_id',       type: 'string', isOptional: true },
        { name: 'paid_at',          type: 'number', isOptional: true },
        { name: 'synced',           type: 'boolean' },
      ],
    }),
    tableSchema({
      name: 'stock_movement_reasons',
      columns: [
        { name: 'code',                  type: 'string', isIndexed: true },
        { name: 'name',                  type: 'string' },
        { name: 'applies_to_in',         type: 'boolean' },
        { name: 'applies_to_out',        type: 'boolean' },
        { name: 'requires_expense',      type: 'boolean' },
        { name: 'is_sale_related',       type: 'boolean' },
        { name: 'requires_verification', type: 'boolean' },
        { name: 'verification_permission', type: 'string', isOptional: true },
        { name: 'category',              type: 'string', isOptional: true },
        { name: 'consumption_type',      type: 'string', isOptional: true },
        { name: 'sort_order',            type: 'number' },
        { name: 'is_system',             type: 'boolean' },
        { name: 'is_active',             type: 'boolean' },
        { name: 'created_at',            type: 'number' },
        { name: 'updated_at',            type: 'number' },
        { name: 'synced',                type: 'boolean' },
      ],
    }),
  ],
});
