import { Warehouse } from '../../types/models';
import { serverIdOf } from '../../shared/utils/localId';
import { OfflineCrudRepository, endpointFor, idOf, now } from './OfflineCrudRepository';

export const warehouseRepository = new OfflineCrudRepository<Warehouse>({
  tableName: 'warehouses',
  entityType: 'warehouses',
  endpoint: endpointFor('WAREHOUSES'),
  columns: 'id, backendId, name, code, address, branchId, branchName, isDefault, createdAt, updatedAt, syncStatus',
  placeholders: '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?',
  updateSet: 'backendId = ?, name = ?, code = ?, address = ?, branchId = ?, branchName = ?, isDefault = ?, createdAt = ?, updatedAt = ?, syncStatus = ?',
  toRow: (e) => [e.id, e.backendId || null, e.name, e.code || null, e.address || null, e.branchId || null, e.branchName || null, e.isDefault ? 1 : 0, e.createdAt || now(), e.updatedAt || now(), e.syncStatus || 'synced'],
  fromRow: (r) => ({ id: r.id, backendId: r.backendId || undefined, name: r.name, code: r.code || '', address: r.address || '', branchId: r.branchId || undefined, branchName: r.branchName || '', isDefault: Boolean(r.isDefault), createdAt: r.createdAt, updatedAt: r.updatedAt, syncStatus: r.syncStatus }),
  normalize: (r) => ({ id: idOf(r), backendId: idOf(r), name: r.name, code: r.code || '', address: r.address || '', branchId: r.branchId || undefined, branchName: r.branchName || '', isDefault: Boolean(r.isDefault), createdAt: r.createdAt || now(), updatedAt: r.updatedAt || now(), syncStatus: 'synced' }),
  payload: (e) => ({ name: e.name, code: e.code || '', address: e.address || '', branchId: serverIdOf(e.branchId, 'branch'), isDefault: e.isDefault ? true : undefined }),
});
