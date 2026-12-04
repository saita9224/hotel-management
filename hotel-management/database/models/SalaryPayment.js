// database/models/SalaryPayment.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class SalaryPaymentModel extends Model {
  static table = 'salary_payments';

  @field('salary_record_id') salaryRecordId;
  @field('amount') amount;
  @field('payment_method') paymentMethod;
  @field('reference') reference;
  @field('notes') notes;
  @field('paid_by_id') paidById;
  @date('paid_at') paidAt;
  @field('synced') synced;
}
