// database/index.js
import { Database } from '@nozbe/watermelondb';
import SQLiteAdapter from '@nozbe/watermelondb/adapters/sqlite';
import { schemaMigrations, createTable, addColumns } from '@nozbe/watermelondb/Schema/migrations';

import schema from './schema';
import { ProductModel } from './models/Product';
import { ReceiptModel } from './models/Receipt';
import { OrderModel } from './models/Order';
import { OrderItemModel } from './models/OrderItem';
import { ExpenseModel } from './models/Expense';
import { EmployeeModel } from './models/Employee';
import { MutationQueueModel } from './models/MutationQueue';
import { AttendanceModel } from './models/Attendance';
import { LeaveRequestModel } from './models/LeaveRequest';
import { SalaryRecordModel } from './models/SalaryRecord';
import { PnL } from './models/PnL';
import { Balance } from './models/Balance';
import { Aging } from './models/Aging';
import { BusinessInfo } from './models/BusinessInfo';
import { StockMovementReasonModel } from './models/StockMovementReason';
import { PosSessionModel } from './models/PosSession';
import { PaymentModel } from './models/Payment';
import { MenuItemModel } from './models/MenuItem';
import { MenuItemIngredientModel } from './models/MenuItemIngredient';
import { CategoryModel } from './models/Category';
import { MenuCategoryModel } from './models/MenuCategory';
import { CreditAccountModel } from './models/CreditAccount';
import { CashMovementModel } from './models/CashMovement';
import { ExpensePaymentModel } from './models/ExpensePayment';
import { StockMovementModel } from './models/StockMovement';
import { SalaryPaymentModel } from './models/SalaryPayment';
import { EmployeeContractModel } from './models/EmployeeContract';
import { StockReconciliationModel } from './models/StockReconciliation';

const migrations = schemaMigrations({
  migrations: [
    {
      toVersion: 3,
      steps: [
        createTable({
          name: 'business_info',
          columns: [
            { name: 'schema_name',    type: 'string', isIndexed: true },
            { name: 'name',           type: 'string', isOptional: true },
            { name: 'logo',           type: 'string', isOptional: true },
            { name: 'logo_local_uri', type: 'string', isOptional: true },
            { name: 'logo_pending',   type: 'boolean' },
            { name: 'updated_at',     type: 'number' },
          ],
        }),
      ],
    },
    {
      toVersion: 4,
      steps: [
        addColumns({
          table: 'products',
          columns: [
            { name: 'packagings', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 5,
      steps: [
        createTable({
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
    },
    {
      toVersion: 6,
      steps: [
        addColumns({
          table: 'receipts',
          columns: [
            { name: 'submitted_at', type: 'number', isOptional: true },
            { name: 'created_by',   type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'order_items',
          columns: [
            { name: 'menu_item_id', type: 'string', isOptional: true },
            { name: 'synced',       type: 'boolean', isOptional: true },
          ],
        }),
        createTable({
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
        createTable({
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
        createTable({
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
        createTable({
          name: 'menu_item_ingredients',
          columns: [
            { name: 'item_id',      type: 'string', isIndexed: true },
            { name: 'product_id',   type: 'string' },
            { name: 'product_name', type: 'string' },
            { name: 'unit',         type: 'string', isOptional: true },
            { name: 'quantity',     type: 'number' },
          ],
        }),
      ],
    },
    {
      toVersion: 7,
      steps: [
        addColumns({
          table: 'mutation_queue',
          columns: [
            { name: 'attempts', type: 'number' },
          ],
        }),
        addColumns({
          table: 'attendance',
          columns: [
            { name: 'checkin_client_id',  type: 'string', isOptional: true },
            { name: 'checkout_client_id', type: 'string', isOptional: true },
            { name: 'time_in',            type: 'string', isOptional: true },
            { name: 'time_out',           type: 'string', isOptional: true },
            { name: 'source',             type: 'string', isOptional: true },
            { name: 'notes',              type: 'string', isOptional: true },
            { name: 'recorded_by_id',     type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'leave_requests',
          columns: [
            { name: 'reviewed_by_id', type: 'string', isOptional: true },
            { name: 'reviewed_at',    type: 'number', isOptional: true },
            { name: 'review_notes',   type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'salary_records',
          columns: [
            { name: 'period_year',    type: 'number', isOptional: true },
            { name: 'period_month',   type: 'number', isOptional: true },
            { name: 'base_monthly',   type: 'number', isOptional: true },
            { name: 'working_days',   type: 'number', isOptional: true },
            { name: 'days_present',   type: 'number', isOptional: true },
            { name: 'days_on_leave',  type: 'number', isOptional: true },
            { name: 'gross_amount',   type: 'number', isOptional: true },
            { name: 'net_amount',     type: 'number', isOptional: true },
            { name: 'total_paid',     type: 'number', isOptional: true },
            { name: 'balance',        type: 'number', isOptional: true },
            { name: 'approved_by_id', type: 'string', isOptional: true },
            { name: 'approved_at',    type: 'number', isOptional: true },
          ],
        }),
        createTable({
          name: 'categories',
          columns: [
            { name: 'name',       type: 'string' },
            { name: 'updated_at', type: 'number' },
            { name: 'synced',     type: 'boolean' },
          ],
        }),
        createTable({
          name: 'menu_categories',
          columns: [
            { name: 'key',        type: 'string', isIndexed: true },
            { name: 'label',      type: 'string' },
            { name: 'created_at', type: 'number' },
            { name: 'updated_at', type: 'number' },
            { name: 'synced',     type: 'boolean' },
          ],
        }),
        createTable({
          name: 'credit_accounts',
          columns: [
            { name: 'receipt_id',     type: 'string', isIndexed: true },
            { name: 'customer_name',  type: 'string' },
            { name: 'customer_phone', type: 'string', isOptional: true },
            { name: 'credit_amount',  type: 'number' },
            { name: 'due_date',       type: 'string', isOptional: true },
            { name: 'is_settled',    type: 'boolean', isIndexed: true },
            { name: 'settled_at',     type: 'number', isOptional: true },
            { name: 'created_at',     type: 'number' },
            { name: 'updated_at',     type: 'number' },
            { name: 'synced',         type: 'boolean' },
          ],
        }),
        createTable({
          name: 'cash_movements',
          columns: [
            { name: 'pos_session_id',     type: 'string', isOptional: true, isIndexed: true },
            { name: 'recorded_by_id',     type: 'string', isOptional: true },
            { name: 'direction',          type: 'string' },
            { name: 'category',           type: 'string' },
            { name: 'amount',             type: 'number' },
            { name: 'method',             type: 'string', isOptional: true },
            { name: 'reference',          type: 'string', isOptional: true },
            { name: 'notes',              type: 'string', isOptional: true },
            { name: 'receipt_id',         type: 'string', isOptional: true },
            { name: 'expense_payment_id', type: 'string', isOptional: true },
            { name: 'salary_payment_id',  type: 'string', isOptional: true },
            { name: 'occurred_at',        type: 'number', isOptional: true },
            { name: 'created_at',         type: 'number' },
            { name: 'synced',             type: 'boolean' },
          ],
        }),
        createTable({
          name: 'expense_payments',
          columns: [
            { name: 'expense_id',     type: 'string', isIndexed: true },
            { name: 'amount',         type: 'number' },
            { name: 'method',         type: 'string', isOptional: true },
            { name: 'reference',      type: 'string', isOptional: true },
            { name: 'paid_by_id',     type: 'string', isOptional: true },
            { name: 'pos_session_id', type: 'string', isOptional: true },
            { name: 'paid_at',        type: 'number', isOptional: true },
            { name: 'synced',         type: 'boolean' },
          ],
        }),
        createTable({
          name: 'stock_movements',
          columns: [
            { name: 'product_id',    type: 'string', isIndexed: true },
            { name: 'quantity',      type: 'number' },
            { name: 'movement_type', type: 'string' },
            { name: 'reason',        type: 'string', isOptional: true },
            { name: 'notes',         type: 'string', isOptional: true },
            { name: 'created_at',    type: 'number' },
            { name: 'synced',        type: 'boolean' },
          ],
        }),
        createTable({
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
      ],
    },
    {
      toVersion: 8,
      steps: [
        addColumns({
          table: 'products',
          columns: [
            { name: 'cost_per_unit', type: 'number', isOptional: true },
            { name: 'reorder_level', type: 'number', isOptional: true },
          ],
        }),
        addColumns({
          table: 'employees',
          columns: [
            { name: 'email',      type: 'string', isOptional: true },
            { name: 'phone',      type: 'string', isOptional: true },
            { name: 'is_active',  type: 'boolean', isOptional: true },
          ],
        }),
        createTable({
          name: 'employee_contracts',
          columns: [
            { name: 'employee_id',          type: 'string', isIndexed: true },
            { name: 'department',           type: 'string', isOptional: true },
            { name: 'position',             type: 'string', isOptional: true },
            { name: 'employment_type',      type: 'string', isOptional: true },
            { name: 'date_hired',           type: 'string', isOptional: true },
            { name: 'check_in_time',        type: 'string', isOptional: true },
            { name: 'late_threshold_mins',  type: 'number', isOptional: true },
            { name: 'working_days_per_week', type: 'number', isOptional: true },
            { name: 'leave_pay_policy',     type: 'string', isOptional: true },
            { name: 'is_active',            type: 'boolean', isOptional: true },
            { name: 'created_at',           type: 'number' },
            { name: 'updated_at',           type: 'number' },
            { name: 'synced',               type: 'boolean' },
          ],
        }),
      ],
    },
    {
      toVersion: 9,
      steps: [
        addColumns({
          table: 'receipts',
          columns: [
            { name: 'refunded_at', type: 'number', isOptional: true },
            { name: 'cogs',        type: 'number', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 10,
      steps: [
        addColumns({
          table: 'stock_movement_reasons',
          columns: [
            { name: 'reason_products', type: 'string', isOptional: true },
            { name: 'client_id',       type: 'string', isOptional: true, isIndexed: true },
          ],
        }),
      ],
    },
    {
      toVersion: 11,
      steps: [
        addColumns({
          table: 'expenses',
          columns: [
            { name: 'expense_date', type: 'string', isOptional: true },
            { name: 'is_backdated', type: 'boolean', isOptional: true },
          ],
        }),
        addColumns({
          table: 'stock_movements',
          columns: [
            { name: 'occurred_at',  type: 'number', isOptional: true },
            { name: 'is_backdated', type: 'boolean', isOptional: true },
          ],
        }),
        addColumns({
          table: 'cash_movements',
          columns: [
            { name: 'is_backdated', type: 'boolean', isOptional: true },
          ],
        }),
        addColumns({
          table: 'expense_payments',
          columns: [
            { name: 'is_backdated', type: 'boolean', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 12,
      steps: [
        addColumns({
          table: 'menu_items',
          columns: [
            { name: 'client_id',       type: 'string', isOptional: true, isIndexed: true },
            { name: 'stock_reason_id', type: 'string', isOptional: true },
          ],
        }),
        addColumns({
          table: 'menu_item_ingredients',
          columns: [
            { name: 'client_id', type: 'string', isOptional: true },
          ],
        }),
      ],
    },
    {
      toVersion: 13,
      steps: [
        createTable({
          name: 'stock_reconciliations',
          columns: [
            { name: 'product_id',       type: 'string', isIndexed: true },
            { name: 'system_quantity',  type: 'number' },
            { name: 'counted_quantity', type: 'number' },
            { name: 'difference',       type: 'number' },
            { name: 'status',           type: 'string' },
            { name: 'counted_at',       type: 'number' },
            { name: 'counted_by_id',    type: 'string', isOptional: true },
            { name: 'approved_by_id',   type: 'string', isOptional: true },
            { name: 'approved_at',      type: 'number', isOptional: true },
            { name: 'notes',            type: 'string', isOptional: true },
            { name: 'client_id',        type: 'string', isOptional: true, isIndexed: true },
            { name: 'occurred_at',      type: 'number', isOptional: true },
            { name: 'is_backdated',     type: 'boolean', isOptional: true },
            { name: 'created_at',       type: 'number' },
            { name: 'updated_at',       type: 'number' },
            { name: 'synced',           type: 'boolean' },
          ],
        }),
      ],
    },
  ],
});

// JSI is opt-in: enable with EXPO_PUBLIC_WATERMELON_JSI=true in a
// dev-client/production build after verifying stability. Defaults to false
// to avoid JSI fallback warnings during JS dev bundling (Expo Go / Metro).
const WATERMELON_JSI = process.env.EXPO_PUBLIC_WATERMELON_JSI === "true";

const adapter = new SQLiteAdapter({
  schema,
  migrations,
  jsi: WATERMELON_JSI,
  onSetUpError: (error) => {
    console.error("WatermelonDB setup failed (migration/schema error):", error);
  },
});

export const database = new Database({
  adapter,
  modelClasses: [
    ProductModel,
    ReceiptModel,
    OrderModel,
    OrderItemModel,
    ExpenseModel,
    EmployeeModel,
    MutationQueueModel,
    AttendanceModel,
    LeaveRequestModel,
    SalaryRecordModel,
    PnL,
    Balance,
    BusinessInfo,
    Aging,
    StockMovementReasonModel,
    PosSessionModel,
    PaymentModel,
    MenuItemModel,
    MenuItemIngredientModel,
    CategoryModel,
    MenuCategoryModel,
    CreditAccountModel,
    CashMovementModel,
    ExpensePaymentModel,
    StockMovementModel,
    SalaryPaymentModel,
    EmployeeContractModel,
    StockReconciliationModel,
  ],
});

export default database;
