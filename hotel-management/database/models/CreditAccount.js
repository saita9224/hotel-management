// database/models/CreditAccount.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class CreditAccountModel extends Model {
  static table = 'credit_accounts';

  @field('receipt_id') receiptId;
  @field('customer_name') customerName;
  @field('customer_phone') customerPhone;
  @field('credit_amount') creditAmount;
  @field('due_date') dueDate;
  @field('is_settled') isSettled;
  @date('settled_at') settledAt;
  @date('created_at') createdAt;
  @date('updated_at') updatedAt;
  @field('synced') synced;
}
