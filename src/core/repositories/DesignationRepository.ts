import { HrmRepository, serverRef } from './HrmRepository';
import { Designation } from '../../types/models';
import { API_ENDPOINTS } from '../api/api-urls';

export class DesignationRepository extends HrmRepository<Designation> {
  protected tableName = 'designations';
  protected endpoint = { BASE: API_ENDPOINTS.HRM.DESIGNATIONS, BY_ID: API_ENDPOINTS.HRM.DESIGNATION_BY_ID };
  protected override references = [
    { table: 'employees', column: 'designationId' },
  ];

  async getAll(): Promise<Designation[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  protected payload(entity: Designation): Record<string, unknown> {
    return {
      name: entity.name,
      code: entity.code,
      departmentId: serverRef(entity.departmentId, 'Department'),
      departmentName: entity.departmentName,
      description: entity.description,
      status: entity.status,
    };
  }

  protected normalize(item: any): Designation {
    return {
      id: Number(item.id),
      backendId: Number(item.id),
      name: item.name || '',
      code: item.code || '',
      departmentId: item.departmentId ? Number(item.departmentId) : undefined,
      departmentName: item.departmentName || '',
      description: item.description || '',
      status: item.status || 'ACTIVE',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
      deletedAt: item.deletedAt || null,
      syncStatus: 'synced',
    };
  }

  protected getInsertColumns(): string {
    return 'id, backendId, name, code, departmentId, departmentName, description, status, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, name = ?, code = ?, departmentId = ?, departmentName = ?, description = ?, status = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Designation): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.name || '',
      entity.code || '',
      entity.departmentId || null,
      entity.departmentName || '',
      entity.description || '',
      entity.status || 'ACTIVE',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): Designation {
    return {
      id: Number(row.id || 0),
      backendId: row.backendId,
      name: row.name || '',
      code: row.code || '',
      departmentId: row.departmentId ? Number(row.departmentId) : undefined,
      departmentName: row.departmentName || '',
      description: row.description || '',
      status: row.status || 'ACTIVE',
      createdAt: row.createdAt || new Date().toISOString(),
      updatedAt: row.updatedAt || new Date().toISOString(),
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }
}

export const designationRepository = new DesignationRepository();
