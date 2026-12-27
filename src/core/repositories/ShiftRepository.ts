import { HrmRepository } from './HrmRepository';
import { Shift } from '../../types/models';
import { API_ENDPOINTS } from '../api/api-urls';

export class ShiftRepository extends HrmRepository<Shift> {
  protected tableName = 'shifts';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.SHIFTS, BY_ID: API_ENDPOINTS.HRM.SHIFT_BY_ID };
  protected override references = [
    { table: 'employees', column: 'shiftId' },
  ];

  async getAll(): Promise<Shift[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  protected payload(entity: Shift): Record<string, unknown> {
    return {
      name: entity.name,
      code: entity.code,
      startTime: entity.startTime,
      endTime: entity.endTime,
      lateToleranceMinutes: entity.lateToleranceMinutes,
      breakDurationMinutes: entity.breakDurationMinutes,
      status: entity.status,
    };
  }

  protected normalize(item: any): Shift {
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      name: item.name || '',
      code: item.code || '',
      startTime: item.startTime || '09:00',
      endTime: item.endTime || '18:00',
      lateToleranceMinutes: item.lateToleranceMinutes ?? 15,
      breakDurationMinutes: item.breakDurationMinutes ?? 60,
      status: item.status || 'ACTIVE',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, name, code, startTime, endTime, lateToleranceMinutes, breakDurationMinutes, status, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, name = ?, code = ?, startTime = ?, endTime = ?, lateToleranceMinutes = ?, breakDurationMinutes = ?, status = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Shift): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.name || '',
      entity.code || '',
      entity.startTime || '09:00',
      entity.endTime || '18:00',
      entity.lateToleranceMinutes ?? 15,
      entity.breakDurationMinutes ?? 60,
      entity.status || 'ACTIVE',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): Shift {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      name: row.name || '',
      code: row.code || '',
      startTime: row.startTime || '09:00',
      endTime: row.endTime || '18:00',
      lateToleranceMinutes: Number(row.lateToleranceMinutes || 15),
      breakDurationMinutes: Number(row.breakDurationMinutes || 60),
      status: row.status || 'ACTIVE',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export const shiftRepository = new ShiftRepository();
