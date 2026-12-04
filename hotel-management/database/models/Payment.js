// database/models/Payment.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class PaymentModel extends Model {
  static table = 'payments';
  static associations = {
    receipts: { type: 'belongs_to', key: 'receipt_id' },
  };

  @field('receipt_id') receiptId;
  @field('method') method;
  @field('amount') amount;
  @field('received_by') receivedBy;
  @date('created_at') createdAt;
  @field('synced') synced;
}
