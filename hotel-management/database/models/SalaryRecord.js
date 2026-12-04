// database/models/SalaryRecord.js
import { Model } from '@nozbe/watermelondb';
import { field, date } from '@nozbe/watermelondb/decorators';

export class SalaryRecordModel extends Model {
  static table = 'salary_records';

  @field('employee_id') employeeId;
  @field('employee_name') employeeName;
  @field('month') month;
  @field('year') year;
  @field('basic_salary') basicSalary;
  @field('allowances') allowances;
  @field('deductions') deductions;
  @field('net_salary') netSalary;
  @field('period_year') periodYear;
  @field('period_month') periodMonth;
  @field('base_monthly') baseMonthly;
  @field('working_days') workingDays;
  @field('days_present') daysPresent;
  @field('days_on_leave') daysOnLeave;
  @field('gross_amount') grossAmount;
  @field('net_amount') netAmount;
  @field('total_paid') totalPaid;
  @field('balance') balance;
  @field('approved_by_id') approvedById;
  @date('approved_at') approvedAt;
  @field('status') status; // DRAFT, APPROVED, PAID
  @date('created_at') createdAt;
  @date('updated_at') updatedAt;
  @field('synced') synced;
}
