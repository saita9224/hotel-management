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
  ],
});

const adapter = new SQLiteAdapter({
  schema,
  migrations,
  jsi: false, // Set to false to avoid JSI fallback warnings during JS dev bundling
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
  ],
});

export default database;
