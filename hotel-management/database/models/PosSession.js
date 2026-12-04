// database/models/PosSession.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class PosSessionModel extends Model {
  static table = 'pos_sessions';

  @field('employee_id') employeeId;
  @field('employee_name') employeeName;
  @date('opened_at') openedAt;
  @date('closed_at') closedAt;
  @field('opening_cash') openingCash;
  @field('closing_cash') closingCash;
  @field('is_active') isActive;
  @field('synced') synced;
}
