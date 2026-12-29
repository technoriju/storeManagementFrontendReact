import { HrmRepository } from './HrmRepository';
import { Holiday } from '../../types/models';
import { API_ENDPOINTS } from '../api/api-urls';
import { getLocalDateString } from '../../shared/utils/dateUtils';

export class HolidayRepository extends HrmRepository<Holiday> {
  protected tableName = 'holidays';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.HOLIDAYS, BY_ID: API_ENDPOINTS.HRM.HOLIDAY_BY_ID };

  async getAll(): Promise<Holiday[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  }

  protected payload(entity: Holiday): Record<string, unknown> {
    return {
      name: entity.name,
      date: entity.date,
      type: entity.type,
      description: entity.description,
      status: entity.status,
    };
  }

  protected normalize(item: any): Holiday {
    const dateStr = item.date ? String(item.date).split('T')[0] : '';
    const dayOfWeek = dateStr ? new Date(dateStr).toLocaleDateString('en-US', { weekday: 'long' }) : 'Weekday';
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      name: item.name || '',
      date: dateStr,
      dayOfWeek,
      type: item.type || 'PUBLIC',
      description: item.description || '',
      status: item.status || 'ACTIVE',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, name, date, dayOfWeek, type, description, status, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, name = ?, date = ?, dayOfWeek = ?, type = ?, description = ?, status = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Holiday): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.name || '',
      entity.date || getLocalDateString(),
      entity.dayOfWeek || '',
      entity.type || 'PUBLIC',
      entity.description || '',
      entity.status || 'ACTIVE',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): Holiday {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      name: row.name || '',
      date: row.date || '',
      dayOfWeek: row.dayOfWeek || '',
      type: row.type || 'PUBLIC',
      description: row.description || '',
      status: row.status || 'ACTIVE',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export const holidayRepository = new HolidayRepository();
