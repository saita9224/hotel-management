// database/models/EmployeeContract.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class EmployeeContractModel extends Model {
  static table = 'employee_contracts';

  @field('employee_id') employeeId;
  @field('department') department;
  @field('position') position;
  @field('employment_type') employmentType;
  @field('date_hired') dateHired;
  @field('check_in_time') checkInTime;
  @field('late_threshold_mins') lateThresholdMins;
  @field('working_days_per_week') workingDaysPerWeek;
  @field('leave_pay_policy') leavePayPolicy;
  @field('is_active') isActive;
  @date('created_at') createdAt;
  @date('updated_at') updatedAt;
  @field('synced') synced;
}
