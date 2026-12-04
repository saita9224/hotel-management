// database/models/Attendance.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class AttendanceModel extends Model {
  static table = 'attendance';

  @field('employee_id') employeeId;
  @field('employee_name') employeeName;
  @field('date') date; // ISO date string
  @field('check_in_time') checkInTime;
  @field('check_out_time') checkOutTime;
  @field('checkin_client_id') checkinClientId;
  @field('checkout_client_id') checkoutClientId;
  @field('time_in') timeIn;
  @field('time_out') timeOut;
  @field('source') source;
  @field('notes') notes;
  @field('recorded_by_id') recordedById;
  @field('status') status; // PRESENT, ABSENT, LATE, etc.
  @date('created_at') createdAt;
  @date('updated_at') updatedAt;
  @field('synced') synced;
}
