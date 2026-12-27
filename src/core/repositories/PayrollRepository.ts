import { HrmRepository, serverRef } from './HrmRepository';
import { Payroll } from '../../types/models';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';

export class PayrollRepository extends HrmRepository<Payroll> {
  protected tableName = 'payrolls';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.PAYROLLS, BY_ID: API_ENDPOINTS.HRM.PAYROLL_BY_ID };

  async getAll(): Promise<Payroll[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  protected payload(entity: Payroll): Record<string, unknown> {
    return {
      employeeId: serverRef(entity.employeeId, 'Employee'),
      month: entity.month,
      year: entity.year,
      basicSalary: entity.basicSalary,
      allowances: entity.allowances,
      deductions: entity.deductions,
      netSalary: entity.netSalary,
      status: entity.status,
      notes: entity.notes,
    };
  }

  // A slip only changes by being paid
  protected override sendUpdate(entity: Payroll, serverId: number) {
    return apiClient.patch(API_ENDPOINTS.HRM.PAYROLL_PAY(serverId), {
      paymentDate: entity.paymentDate,
      paymentMethod: entity.paymentMethod,
    });
  }

  protected normalize(item: any): Payroll {
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      employeeId: Number(item.employeeId),
      employeeName: item.employeeName || (item.employee ? `${item.employee.firstName} ${item.employee.lastName}` : ''),
      departmentName: item.departmentName || '',
      designationName: item.designationName || '',
      month: item.month || '',
      year: Number(item.year || new Date().getFullYear()),
      basicSalary: Number(item.basicSalary || 0),
      allowances: Number(item.allowances || 0),
      deductions: Number(item.deductions || 0),
      netSalary: Number(item.netSalary || 0),
      paymentDate: item.paymentDate ? String(item.paymentDate).split('T')[0] : undefined,
      paymentMethod: item.paymentMethod || undefined,
      status: item.status || 'PENDING',
      notes: item.notes || '',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, employeeId, employeeName, departmentName, designationName, month, year, basicSalary, allowances, deductions, netSalary, paymentDate, paymentMethod, status, notes, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, employeeId = ?, employeeName = ?, departmentName = ?, designationName = ?, month = ?, year = ?, basicSalary = ?, allowances = ?, deductions = ?, netSalary = ?, paymentDate = ?, paymentMethod = ?, status = ?, notes = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Payroll): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.employeeId,
      entity.employeeName || '',
      entity.departmentName || '',
      entity.designationName || '',
      entity.month || '',
      Number(entity.year || new Date().getFullYear()),
      Number(entity.basicSalary || 0),
      Number(entity.allowances || 0),
      Number(entity.deductions || 0),
      Number(entity.netSalary || 0),
      entity.paymentDate || null,
      entity.paymentMethod || null,
      entity.status || 'PENDING',
      entity.notes || '',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): Payroll {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      employeeId: Number(row.employeeId || 0),
      employeeName: row.employeeName || '',
      departmentName: row.departmentName || '',
      designationName: row.designationName || '',
      month: row.month || '',
      year: Number(row.year || new Date().getFullYear()),
      basicSalary: Number(row.basicSalary || 0),
      allowances: Number(row.allowances || 0),
      deductions: Number(row.deductions || 0),
      netSalary: Number(row.netSalary || 0),
      paymentDate: row.paymentDate,
      paymentMethod: row.paymentMethod,
      status: row.status || 'PENDING',
      notes: row.notes || '',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export const payrollRepository = new PayrollRepository();
