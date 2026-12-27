import { HrmRepository } from './HrmRepository';
import { Department } from '../../types/models';
import { API_ENDPOINTS } from '../api/api-urls';

export class DepartmentRepository extends HrmRepository<Department> {
  protected tableName = 'departments';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.DEPARTMENTS, BY_ID: API_ENDPOINTS.HRM.DEPARTMENT_BY_ID };
  protected override references = [
    { table: 'designations', column: 'departmentId' },
    { table: 'employees', column: 'departmentId' },
  ];

  async getAll(): Promise<Department[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  protected payload(entity: Department): Record<string, unknown> {
    return {
      name: entity.name,
      code: entity.code,
      description: entity.description,
      managerName: entity.managerName,
      status: entity.status,
    };
  }

  protected normalize(item: any): Department {
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      name: item.name || '',
      code: item.code || '',
      description: item.description || '',
      managerName: item.managerName || '',
      status: item.status || 'ACTIVE',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, name, code, description, managerName, status, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, name = ?, code = ?, description = ?, managerName = ?, status = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Department): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.name || '',
      entity.code || '',
      entity.description || '',
      entity.managerName || '',
      entity.status || 'ACTIVE',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): Department {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      name: row.name || '',
      code: row.code || '',
      description: row.description || '',
      managerName: row.managerName || '',
      status: row.status || 'ACTIVE',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export const departmentRepository = new DepartmentRepository();
