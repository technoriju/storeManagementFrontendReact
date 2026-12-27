import { HrmRepository, serverRef } from './HrmRepository';
import { Attendance } from '../../types/models';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { getLocalDateString } from '../../shared/utils/dateUtils';

export class AttendanceRepository extends HrmRepository<Attendance> {
  protected tableName = 'attendances';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.ATTENDANCE, BY_ID: API_ENDPOINTS.HRM.ATTENDANCE_BY_ID };

  async getAll(): Promise<Attendance[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }

  protected payload(entity: Attendance): Record<string, unknown> {
    return {
      employeeId: serverRef(entity.employeeId, 'Employee'),
      date: entity.date,
      clockIn: entity.clockIn,
      clockOut: entity.clockOut,
      status: entity.status,
      totalHours: entity.totalHours,
      notes: entity.notes,
    };
  }

  // One record per employee and day: the server updates it when it is posted again
  protected override sendUpdate(entity: Attendance) {
    return apiClient.post(API_ENDPOINTS.HRM.ATTENDANCE, this.payload(entity));
  }

  protected normalize(item: any): Attendance {
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      employeeId: Number(item.employeeId),
      employeeName: item.employeeName || (item.employee ? `${item.employee.firstName} ${item.employee.lastName}` : ''),
      departmentName: item.departmentName || '',
      date: item.date ? String(item.date).split('T')[0] : getLocalDateString(),
      clockIn: item.clockIn || undefined,
      clockOut: item.clockOut || undefined,
      status: item.status || 'PRESENT',
      totalHours: item.totalHours !== null ? Number(item.totalHours) : undefined,
      notes: item.notes || '',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, employeeId, employeeName, departmentName, date, clockIn, clockOut, status, totalHours, notes, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, employeeId = ?, employeeName = ?, departmentName = ?, date = ?, clockIn = ?, clockOut = ?, status = ?, totalHours = ?, notes = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Attendance): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.employeeId,
      entity.employeeName || '',
      entity.departmentName || '',
      entity.date || getLocalDateString(),
      entity.clockIn || null,
      entity.clockOut || null,
      entity.status || 'PRESENT',
      entity.totalHours !== undefined ? Number(entity.totalHours) : null,
      entity.notes || '',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): Attendance {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      employeeId: Number(row.employeeId || 0),
      employeeName: row.employeeName || '',
      departmentName: row.departmentName || '',
      date: row.date || '',
      clockIn: row.clockIn,
      clockOut: row.clockOut,
      status: row.status || 'PRESENT',
      totalHours: row.totalHours !== null && row.totalHours !== undefined ? Number(row.totalHours) : undefined,
      notes: row.notes || '',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export const attendanceRepository = new AttendanceRepository();
