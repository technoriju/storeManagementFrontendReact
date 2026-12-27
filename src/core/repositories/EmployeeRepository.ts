import { HrmRepository, serverRef } from './HrmRepository';
import { Employee } from '../../types/models';
import { API_ENDPOINTS } from '../api/api-urls';
import { getLocalDateString } from '../../shared/utils/dateUtils';

export class EmployeeRepository extends HrmRepository<Employee> {
  protected tableName = 'employees';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.EMPLOYEES, BY_ID: API_ENDPOINTS.HRM.EMPLOYEE_BY_ID };
  protected override references = [
    { table: 'attendances', column: 'employeeId' },
    { table: 'leaves', column: 'employeeId' },
    { table: 'payrolls', column: 'employeeId' },
  ];

  async getAll(): Promise<Employee[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (a.firstName || '').localeCompare(b.firstName || ''));
  }

  protected payload(entity: Employee): Record<string, unknown> {
    return {
      employeeCode: entity.employeeCode,
      firstName: entity.firstName,
      lastName: entity.lastName,
      email: entity.email,
      phone: entity.phone,
      departmentId: serverRef(entity.departmentId, 'Department'),
      departmentName: entity.departmentName,
      designationId: serverRef(entity.designationId, 'Designation'),
      designationName: entity.designationName,
      shiftId: serverRef(entity.shiftId, 'Shift'),
      shiftName: entity.shiftName,
      joiningDate: entity.joiningDate,
      salary: entity.salary,
      employmentType: entity.employmentType,
      status: entity.status,
      address: entity.address,
      emergencyContact: entity.emergencyContact,
    };
  }

  protected normalize(item: any): Employee {
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      employeeCode: item.employeeCode || '',
      firstName: item.firstName || '',
      lastName: item.lastName || '',
      email: item.email || '',
      phone: item.phone || '',
      departmentId: item.departmentId ? Number(item.departmentId) : undefined,
      departmentName: item.departmentName || '',
      designationId: item.designationId ? Number(item.designationId) : undefined,
      designationName: item.designationName || '',
      shiftId: item.shiftId ? Number(item.shiftId) : undefined,
      shiftName: item.shiftName || '',
      joiningDate: item.joiningDate ? String(item.joiningDate).split('T')[0] : '',
      salary: Number(item.salary || 0),
      employmentType: item.employmentType || 'FULL_TIME',
      status: item.status || 'ACTIVE',
      address: item.address || '',
      emergencyContact: item.emergencyContact || '',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, employeeCode, firstName, lastName, email, phone, departmentId, departmentName, designationId, designationName, shiftId, shiftName, joiningDate, salary, employmentType, status, address, emergencyContact, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, employeeCode = ?, firstName = ?, lastName = ?, email = ?, phone = ?, departmentId = ?, departmentName = ?, designationId = ?, designationName = ?, shiftId = ?, shiftName = ?, joiningDate = ?, salary = ?, employmentType = ?, status = ?, address = ?, emergencyContact = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Employee): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.employeeCode || '',
      entity.firstName || '',
      entity.lastName || '',
      entity.email || '',
      entity.phone || '',
      entity.departmentId || null,
      entity.departmentName || '',
      entity.designationId || null,
      entity.designationName || '',
      entity.shiftId || null,
      entity.shiftName || '',
      entity.joiningDate || getLocalDateString(),
      Number(entity.salary || 0),
      entity.employmentType || 'FULL_TIME',
      entity.status || 'ACTIVE',
      entity.address || '',
      entity.emergencyContact || '',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): Employee {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      employeeCode: row.employeeCode || '',
      firstName: row.firstName || '',
      lastName: row.lastName || '',
      email: row.email || '',
      phone: row.phone || '',
      departmentId: row.departmentId ? Number(row.departmentId) : undefined,
      departmentName: row.departmentName || '',
      designationId: row.designationId ? Number(row.designationId) : undefined,
      designationName: row.designationName || '',
      shiftId: row.shiftId ? Number(row.shiftId) : undefined,
      shiftName: row.shiftName || '',
      joiningDate: row.joiningDate || '',
      salary: Number(row.salary || 0),
      employmentType: row.employmentType || 'FULL_TIME',
      status: row.status || 'ACTIVE',
      address: row.address || '',
      emergencyContact: row.emergencyContact || '',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export const employeeRepository = new EmployeeRepository();
