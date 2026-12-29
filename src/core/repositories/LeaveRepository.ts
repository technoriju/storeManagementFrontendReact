import { HrmRepository, serverRef } from './HrmRepository';
import { LeaveRequest, LeaveType } from '../../types/models';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { getLocalDateString } from '../../shared/utils/dateUtils';

export class LeaveRepository extends HrmRepository<LeaveRequest> {
  protected tableName = 'leaves';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.LEAVES, BY_ID: API_ENDPOINTS.HRM.LEAVE_BY_ID };

  async getAll(): Promise<LeaveRequest[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  protected payload(entity: LeaveRequest): Record<string, unknown> {
    return {
      employeeId: serverRef(entity.employeeId, 'Employee'),
      leaveTypeId: serverRef(entity.leaveTypeId, 'Leave type'),
      startDate: entity.startDate,
      endDate: entity.endDate,
      days: entity.totalDays,
      reason: entity.reason,
      status: entity.status,
    };
  }

  // Only the decision on a request can change
  protected override sendUpdate(entity: LeaveRequest, serverId: number) {
    return apiClient.patch(`${API_ENDPOINTS.HRM.LEAVES}/${serverId}/status`, {
      status: entity.status,
      approvedBy: entity.approvedBy,
    });
  }

  protected normalize(item: any): LeaveRequest {
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      employeeId: Number(item.employeeId),
      employeeName: item.employeeName || (item.employee ? `${item.employee.firstName} ${item.employee.lastName}` : ''),
      departmentName: item.departmentName || '',
      leaveTypeId: Number(item.leaveTypeId),
      leaveTypeName: item.leaveTypeName || (item.leaveType ? item.leaveType.name : ''),
      startDate: item.startDate ? String(item.startDate).split('T')[0] : '',
      endDate: item.endDate ? String(item.endDate).split('T')[0] : '',
      totalDays: Number(item.days || 1),
      reason: item.reason || '',
      status: item.status || 'PENDING',
      appliedAt: item.appliedAt || item.createdAt || new Date().toISOString(),
      approvedBy: item.approvedBy,
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, employeeId, employeeName, departmentName, leaveTypeId, leaveTypeName, startDate, endDate, totalDays, reason, status, appliedAt, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, employeeId = ?, employeeName = ?, departmentName = ?, leaveTypeId = ?, leaveTypeName = ?, startDate = ?, endDate = ?, totalDays = ?, reason = ?, status = ?, appliedAt = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: LeaveRequest): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.employeeId,
      entity.employeeName || '',
      entity.departmentName || '',
      entity.leaveTypeId,
      entity.leaveTypeName || '',
      entity.startDate || getLocalDateString(),
      entity.endDate || getLocalDateString(),
      Number(entity.totalDays || 1),
      entity.reason || '',
      entity.status || 'PENDING',
      entity.appliedAt || new Date().toISOString(),
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): LeaveRequest {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      employeeId: Number(row.employeeId || 0),
      employeeName: row.employeeName || '',
      departmentName: row.departmentName || '',
      leaveTypeId: Number(row.leaveTypeId || 0),
      leaveTypeName: row.leaveTypeName || '',
      startDate: row.startDate || '',
      endDate: row.endDate || '',
      totalDays: Number(row.totalDays || 1),
      reason: row.reason || '',
      status: row.status || 'PENDING',
      appliedAt: row.appliedAt || '',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export class LeaveTypeRepository extends HrmRepository<LeaveType> {
  protected tableName = 'leave_types';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.LEAVE_TYPES, BY_ID: API_ENDPOINTS.HRM.LEAVE_TYPE_BY_ID };
  protected override references = [
    { table: 'leaves', column: 'leaveTypeId' },
  ];

  async getAll(): Promise<LeaveType[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  protected payload(entity: LeaveType): Record<string, unknown> {
    return {
      name: entity.name,
      daysAllowed: entity.daysAllowed,
      description: entity.description,
      status: entity.status,
    };
  }

  protected normalize(item: any): LeaveType {
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      name: item.name || '',
      daysAllowed: Number(item.daysAllowed || 12),
      description: item.description || '',
      status: item.status || 'ACTIVE',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, name, daysAllowed, description, status, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, name = ?, daysAllowed = ?, description = ?, status = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: LeaveType): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.name || '',
      Number(entity.daysAllowed || 12),
      entity.description || '',
      entity.status || 'ACTIVE',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): LeaveType {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      name: row.name || '',
      daysAllowed: Number(row.daysAllowed || 12),
      description: row.description || '',
      status: row.status || 'ACTIVE',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export const leaveRepository = new LeaveRepository();
export const leaveTypeRepository = new LeaveTypeRepository();
