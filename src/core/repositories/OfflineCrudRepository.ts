import { BaseRepository } from './BaseRepository';
import { apiClient } from '../api/api-client';
import { db } from '../database/db';
import { API_ENDPOINTS } from '../api/api-urls';
import { outboxRepo, tombstoneRepo, OutboxItem } from '../sync/outbox';
import { BaseEntity } from '../../types/models';
import { partiesWithUnsyncedMoney } from './partyLedger';

type Operation = 'insert' | 'update' | 'delete';

export type CrudConfig<T extends BaseEntity> = {
  tableName: string;
  entityType: string;
  endpoint: { BASE: string; BY_ID: (id: number | number) => string };
  columns: string;
  placeholders: string;
  updateSet: string;
  toRow: (entity: T) => any[];
  fromRow: (row: any) => T;
  normalize: (item: any) => T;
  payload: (entity: T) => Record<string, unknown>;
};

export class OfflineCrudRepository<T extends BaseEntity> extends BaseRepository<T> {
  protected tableName: string;
  private config: CrudConfig<T>;

  constructor(config: CrudConfig<T>) {
    super();
    this.config = config;
    this.tableName = config.tableName;
  }

  protected getInsertColumns() { return this.config.columns; }
  protected getInsertPlaceholders() { return this.config.placeholders; }
  protected getUpdateSet() { return this.config.updateSet; }
  protected toRow(entity: T) { return this.config.toRow(entity); }
  protected fromRow(row: any) { return this.config.fromRow(row); }

  async getAll(): Promise<T[]> {
    return (await super.getAll()).filter(item => !item.deletedAt)
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  async insert(entity: T, shouldSync = true) {
    const local = { ...entity, syncStatus: shouldSync ? 'pending_insert' : 'synced' } as T;
    await super.insert(local, false);
    if (shouldSync) {
      await outboxRepo.add(this.config.entityType, local.id, 'CREATE', local);
      this.requestSync();
    }
  }

  async createDirect(data: Partial<T>): Promise<T> {
    const payload = this.config.payload(data as T);
    try {
      const response = await apiClient.post(this.config.endpoint.BASE, payload);
      const body = response?.data?.data || response?.data || {};
      const entityName = this.config.tableName.slice(0, -1);
      const camelEntityName = entityName.replace(/_([a-z])/g, (g) => g[1].toUpperCase());
      const returnedId = body.id || body._id || body[`${entityName}Id`] || body[`${camelEntityName}Id`] || data.id || Math.floor(Math.random() * -1000000000);

      const normalized = this.config.normalize ? this.config.normalize(body) : ({
        ...data,
        ...body,
      } as any);

      const entityToSave = {
        ...data,
        ...normalized,
        id: Number(returnedId),
        backendId: Number(returnedId),
        syncStatus: 'synced' as const,
        createdAt: normalized.createdAt || new Date().toISOString(),
        updatedAt: normalized.updatedAt || new Date().toISOString(),
      } as T;

      await super.insert(entityToSave, false);
      return entityToSave;
    } catch (error: any) {
      if (error?.response && error.response.status >= 400 && error.response.status < 500) {
        throw error;
      }
      if (!error?.response || error.code === 'ERR_NETWORK') {
        const fallbackEntity = {
          ...data,
          id: data.id || Math.floor(Math.random() * -1000000000),
          syncStatus: 'pending_insert' as const,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as T;
        await super.insert(fallbackEntity, false);
        const item = await outboxRepo.add(this.config.entityType, fallbackEntity.id, 'CREATE', fallbackEntity);
        await outboxRepo.updateStatus(item.id, 'PENDING', String(error?.message || error));
        this.requestSync();
        return fallbackEntity;
      }
      throw error;
    }
  }

  async updateDirect(entity: T): Promise<T> {
    const id = Number(entity.id);
    const existing = await this.getById(id);
    const serverId = Number((existing as any)?.backendId || id);
    const merged = { ...(existing || {}), ...entity };
    const payload = this.config.payload(merged as T);

    try {
      const response = await apiClient.patch(this.config.endpoint.BY_ID(serverId), payload);
      const body = response?.data?.data || response?.data || {};
      const updated = {
        ...merged,
        ...body,
        id,
        backendId: serverId,
        syncStatus: 'synced' as const,
        updatedAt: new Date().toISOString(),
      } as T;
      await super.update(updated, false);
      return updated;
    } catch (error: any) {
      if (error?.response && error.response.status >= 400 && error.response.status < 500) {
        throw error;
      }
      if (!error?.response || error.code === 'ERR_NETWORK') {
        const fallback = {
          ...merged,
          syncStatus: 'pending_update' as const,
          updatedAt: new Date().toISOString(),
        } as T;
        await this.update(fallback, true);
        return fallback;
      }
      throw error;
    }
  }

  async update(entity: T, shouldSync = true) {
    // Keep fields omitted by edit forms, especially backendId and createdAt.
    const existing = await this.getById(entity.id);
    const local = { ...(existing || {}), ...entity, syncStatus: shouldSync ? 'pending_update' : 'synced' } as T;
    await super.update(local, false);
    if (shouldSync) {
      await outboxRepo.add(this.config.entityType, local.id, 'UPDATE', local);
      this.requestSync();
    }
  }

  async delete(entityOrId: number | string | T, shouldSync = true) {
    const id = typeof entityOrId === 'object' && entityOrId !== null ? (entityOrId as any).id : entityOrId;
    const entity = typeof entityOrId === 'object' && entityOrId !== null ? entityOrId : await this.getById(Number(id));
    const syncEntity = entity || ({ id: Number(id), backendId: Number(id) } as any);
    await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [id]);
    if (!shouldSync) return;
    await tombstoneRepo.add(this.config.entityType, Number(id));
    await outboxRepo.removeForEntity(this.config.entityType, Number(id));
    if (/^\d+$/.test(String((syncEntity as any).backendId || syncEntity.id))) {
      await outboxRepo.add(this.config.entityType, Number(id), 'DELETE', syncEntity);
      this.requestSync();
    }
  }

  protected async syncWithApi(entity: T, operation: Operation) {
    try {
      const payload = this.config.payload(entity);
      const serverId = Number((entity as any).backendId || entity.id);
      let response: any;
      if (operation === 'insert') response = await apiClient.post(this.config.endpoint.BASE, payload);
      if (operation === 'update') response = await apiClient.patch(this.config.endpoint.BY_ID(serverId), payload);
      if (operation === 'delete') response = await apiClient.delete(this.config.endpoint.BY_ID(serverId));

      if (operation === 'insert') {
        const body = response?.data?.data || response?.data || {};
        const entityName = this.config.tableName.slice(0, -1);
        const camelEntityName = entityName.replace(/_([a-z])/g, (g) => g[1].toUpperCase());
        const returnedId = body.id || body._id || body[`${entityName}Id`] || body[`${camelEntityName}Id`];
        if (returnedId && String(returnedId) !== String(entity.id)) {
          // The list can have loaded the same record in between
          await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [Number(returnedId)]);
          await db.execute(`UPDATE ${this.tableName} SET id = ?, backendId = ?, syncStatus = 'synced' WHERE id = ?`, [Number(returnedId), Number(returnedId), entity.id]);
          await outboxRepo.rebaseEntity(this.config.entityType, entity.id as number, Number(returnedId), Number(returnedId));
          return;
        }
      }
      if (operation !== 'delete') await super.update({ ...entity, syncStatus: 'synced' } as T, false);
    } catch (error: any) {
      const status = error?.response?.status ?? error?.response?.data?.statusCode ?? error?.status;
      if (operation === 'delete') {
        // DELETE is idempotent. Missing server row is already deleted.
        if (status === 404 || status === 410) return;
        // Refused (for example a customer that still has bills): the record stays, so show it again
        if (status >= 400 && status < 500) await tombstoneRepo.remove(this.config.entityType, Number(entity.id));
      }
      throw error;
    }
  }

  async syncOutboxItem(item: OutboxItem) {
    if (item.operation !== 'DELETE' && await tombstoneRepo.isDeleted(this.config.entityType, item.entityId)) return;
    if (item.operation === 'DELETE' && !/^\d+$/.test(String(item.entityId))) return;
    const entity = item.payload ? JSON.parse(item.payload) as T : await this.getById(item.entityId);
    if (!entity && item.operation !== 'DELETE') throw new Error(`${this.config.entityType} ${item.entityId} not found`);
    if (item.operation === 'CREATE' && item.lastError) {
      // The server can have saved it although its answer was lost: loading the list links the two
      await this.fetchFromApi();
      if (!(await this.getById(item.entityId))) return;
    }
    await this.syncWithApi(entity || ({ id: item.entityId } as T), item.operation === 'CREATE' ? 'insert' : item.operation === 'UPDATE' ? 'update' : 'delete');
  }

  async fetchFromApi(): Promise<T[]> {
    const response = await apiClient.get(this.config.endpoint.BASE);
    const findItems = (value: any): any[] => {
      if (Array.isArray(value)) return value;
      if (!value || typeof value !== 'object') return [];
      for (const key of ['data', 'items', 'results', 'rows', 'records']) {
        if (value[key]) {
          const found = findItems(value[key]);
          if (found.length) return found;
        }
      }
      for (const val of Object.values(value)) {
        if (Array.isArray(val)) return val;
      }
      return [];
    };

    const extractFirstRow = (res: any) => {
      if (!res) return undefined;
      const rows = res.rows;
      if (Array.isArray(rows)) return rows[0];
      if (rows && Array.isArray((rows as any)._array)) return (rows as any)._array[0];
      if (typeof rows?.item === 'function' && rows.length > 0) return rows.item(0);
      if (Array.isArray(res)) return res[0];
      return undefined;
    };

    // Bills and payments of a party that are not on the server yet are only in the local balance
    const unsyncedParties =
      this.tableName === 'customers'
        ? await partiesWithUnsyncedMoney('customer')
        : this.tableName === 'suppliers'
        ? await partiesWithUnsyncedMoney('supplier')
        : new Set<number>();

    const normalized: T[] = [];
    for (const raw of findItems(response.data)) {
      if (raw.deletedAt) continue;
      try {
        const item = this.config.normalize(raw);
        // Two customers can share a name, their phone tells them apart
        const samePhone =
          this.tableName === 'customers'
            ? { sql: ` AND COALESCE(TRIM(phone), '') = ?`, args: [String((item as any).phone || '').trim()] }
            : { sql: '', args: [] };
        const existing = await super.getById(item.id);
        if (existing) {
          if (
            (existing as any).outstandingBalance !== undefined &&
            ((item as any).outstandingBalance === undefined || unsyncedParties.has(Number(item.id)))
          ) {
            (item as any).outstandingBalance = (existing as any).outstandingBalance;
          }
          // Pull must not overwrite local insert/update waiting in outbox.
          if (existing.syncStatus === 'synced') await super.update(item, false);
          const duplicateResult = await db.execute(
            `SELECT id FROM ${this.tableName} WHERE syncStatus = 'pending_insert' AND name = ? AND id != ?${samePhone.sql}`,
            [(item as any).name, item.id, ...samePhone.args],
          );
          const duplicateRow = extractFirstRow(duplicateResult);
          if (duplicateRow) {
            await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [duplicateRow.id]);
            await outboxRepo.removeForEntity(this.config.entityType, Number(duplicateRow.id));
            // Bills and payments saved for the local copy belong to the server record
            await outboxRepo.rebaseEntity(this.config.entityType, Number(duplicateRow.id), Number(item.id), Number(item.id));
          }
        } else {
          // API returns server ID, local pending row may still use temporary ID.
          // Reuse pending row so pull cannot show one record twice.
          const pendingResult = await db.execute(
            `SELECT id FROM ${this.tableName} WHERE syncStatus = 'pending_insert' AND name = ?${samePhone.sql} LIMIT 1`,
            [(item as any).name, ...samePhone.args],
          );
          const pendingRow = extractFirstRow(pendingResult);
          if (pendingRow && String(pendingRow.id) !== String(item.id)) {
            await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [item.id]);
            await db.execute(
              `UPDATE ${this.tableName} SET id = ?, backendId = ?, syncStatus = 'synced' WHERE id = ?`,
              [item.id, item.id, pendingRow.id],
            );
            await outboxRepo.removeForEntity(this.config.entityType, Number(pendingRow.id));
            await outboxRepo.rebaseEntity(this.config.entityType, Number(pendingRow.id), Number(item.id), Number(item.id));
          } else {
            await this.insert(item, false);
          }
        }
        normalized.push(item);
      } catch (err) {
        console.error(`[OfflineCrudRepository] Error processing item for ${this.tableName}:`, raw, err);
      }
    }
    const ids = normalized.map(item => item.id);
    if (ids.length) await db.execute(`DELETE FROM ${this.tableName} WHERE syncStatus = 'synced' AND id NOT IN (${ids.map(() => '?').join(',')})`, ids);
    else await db.execute(`DELETE FROM ${this.tableName} WHERE syncStatus = 'synced'`);
    return normalized;
  }

  private requestSync() {
    void import('../sync/SyncEngine').then(({ syncEngine }) => syncEngine.syncNow());
  }
}

export const now = () => new Date().toISOString();
export const idOf = (item: any, fallback?: number) => Number(item.id || item._id || item.backendId || fallback || Math.floor(Math.random() * -1000000000));
export const endpointFor = (key: keyof typeof API_ENDPOINTS) => API_ENDPOINTS[key] as { BASE: string; BY_ID: (id: number | number) => string };

