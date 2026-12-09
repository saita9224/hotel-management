// database/models/CashMovement.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class CashMovementModel extends Model {
  static table = 'cash_movements';

  @field('pos_session_id') posSessionId;
  @field('recorded_by_id') recordedById;
  @field('direction') direction;
  @field('category') category;
  @field('amount') amount;
  @field('method') method;
  @field('reference') reference;
  @field('notes') notes;
  @field('receipt_id') receiptId;
  @field('expense_payment_id') expensePaymentId;
  @field('salary_payment_id') salaryPaymentId;
  @date('occurred_at') occurredAt;
  @field('is_backdated') isBackdated;
  @date('created_at') createdAt;
  @field('synced') synced;
}
