// database/models/ExpensePayment.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class ExpensePaymentModel extends Model {
  static table = 'expense_payments';

  @field('expense_id') expenseId;
  @field('amount') amount;
  @field('method') method;
  @field('reference') reference;
  @field('paid_by_id') paidById;
  @field('pos_session_id') posSessionId;
  @date('paid_at') paidAt;
  @field('is_backdated') isBackdated;
  @field('synced') synced;
}
