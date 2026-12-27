import { TaxRate } from '../../types/models';
import { OfflineCrudRepository, endpointFor, idOf, now } from './OfflineCrudRepository';

export const taxRateRepository = new OfflineCrudRepository<TaxRate>({
  tableName: 'tax_rates',
  entityType: 'tax_rates',
  endpoint: endpointFor('TAX_RATES'),
  columns: 'id, backendId, name, rate, status, productCount, createdAt, updatedAt, syncStatus',
  placeholders: '?, ?, ?, ?, ?, ?, ?, ?, ?',
  updateSet: 'backendId = ?, name = ?, rate = ?, status = ?, productCount = ?, createdAt = ?, updatedAt = ?, syncStatus = ?',
  toRow: (e) => [e.id, e.backendId || null, e.name, Number(e.rate), e.status || 'ACTIVE', e.productCount || 0, e.createdAt || now(), e.updatedAt || now(), e.syncStatus || 'synced'],
  fromRow: (r) => ({ id: r.id, backendId: r.backendId || undefined, name: r.name, rate: Number(r.rate), status: r.status, productCount: Number(r.productCount || 0), createdAt: r.createdAt, updatedAt: r.updatedAt, syncStatus: r.syncStatus }),
  normalize: (r) => ({ id: idOf(r), backendId: idOf(r), name: r.name, rate: Number(r.rate), status: r.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE', productCount: Number(r.productCount || 0), createdAt: r.createdAt || now(), updatedAt: r.updatedAt || now(), syncStatus: 'synced' }),
  payload: (e) => ({ name: e.name, rate: Number(e.rate), status: e.status }),
});
