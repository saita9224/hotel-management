// database/repositories/employeeContractRepository.js
import { Q } from '@nozbe/watermelondb';
import { database } from '../index';

const toMs = (v) => (v == null ? null : Number(v));

export const EmployeeContractRepository = {
  async findAll() {
    return await database.get('employee_contracts').query().fetch();
  },

  async findByEmployeeId(employeeId) {
    const rows = await database.get('employee_contracts')
      .query(Q.where('employee_id', String(employeeId)))
      .fetch();
    return rows;
  },

  async upsert(contractData) {
    const id = String(contractData.id);
    return await database.write(async () => {
      const collection = database.get('employee_contracts');
      let record = null;
      try {
        record = await collection.find(id);
      } catch {
        record = null;
      }
      const assign = (r) => {
        r.employeeId = contractData.employee_id ?? contractData.employeeId ?? null;
        r.department = contractData.department ?? null;
        r.position = contractData.position ?? null;
        r.employmentType = contractData.employment_type ?? contractData.employmentType ?? null;
        r.dateHired = contractData.date_hired ?? contractData.dateHired ?? null;
        r.checkInTime = contractData.check_in_time ?? contractData.checkInTime ?? null;
        r.lateThresholdMins = contractData.late_threshold_mins ?? contractData.lateThresholdMins ?? null;
        r.workingDaysPerWeek = contractData.working_days_per_week ?? contractData.workingDaysPerWeek ?? null;
        r.leavePayPolicy = contractData.leave_pay_policy ?? contractData.leavePayPolicy ?? null;
        r.isActive = contractData.is_active ?? contractData.isActive ?? true;
        r.createdAt = toMs(contractData.created_at ?? contractData.createdAt) ?? Date.now();
        r.updatedAt = toMs(contractData.updated_at ?? contractData.updatedAt) ?? Date.now();
        r.synced = true;
      };
      if (record) {
        await record.update(assign);
        return record;
      }
      return await collection.create((r) => {
        r._raw.id = id;
        assign(r);
      });
    });
  },
};
