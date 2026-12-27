import { Branch } from '../../types/models';
import { OfflineCrudRepository, endpointFor, idOf, now } from './OfflineCrudRepository';

export const branchRepository = new OfflineCrudRepository<Branch>({
  tableName: 'branches',
  entityType: 'branches',
  endpoint: endpointFor('BRANCHES'),
  columns: 'id, backendId, name, code, address, phone, createdAt, updatedAt, syncStatus',
  placeholders: '?, ?, ?, ?, ?, ?, ?, ?, ?',
  updateSet: 'backendId = ?, name = ?, code = ?, address = ?, phone = ?, createdAt = ?, updatedAt = ?, syncStatus = ?',
  toRow: (e) => [e.id, e.backendId || null, e.name, e.code || null, e.address || null, e.phone || null, e.createdAt || now(), e.updatedAt || now(), e.syncStatus || 'synced'],
  fromRow: (r) => ({ id: r.id, backendId: r.backendId || undefined, name: r.name, code: r.code || '', address: r.address || '', phone: r.phone || '', createdAt: r.createdAt, updatedAt: r.updatedAt, syncStatus: r.syncStatus }),
  normalize: (r) => ({ id: idOf(r), backendId: idOf(r), name: r.name, code: r.code || '', address: r.address || '', phone: r.phone || '', createdAt: r.createdAt || now(), updatedAt: r.updatedAt || now(), syncStatus: 'synced' }),
  payload: (e) => ({ name: e.name, code: e.code || '', address: e.address || '', phone: e.phone || '' }),
});
