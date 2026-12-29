import { BaseRepository } from './BaseRepository';
import { BaseEntity } from '../../types/models';
import { db } from '../database/db';
import { apiClient } from '../api/api-client';
import { outboxRepo, tombstoneRepo, OutboxItem } from '../sync/outbox';

const rowsOf = (res: any): any[] => (Array.isArray(res?.rows) ? res.rows : res?.rows?._array || []);

/** The server answered and refused the request, so sending it again later cannot help. */
const isRefused = (e: any): boolean => {
  const status = Number(e?.response?.status || 0);
  return status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429;
};

/** Id of a related record; one created offline has no server id yet and is sent first. */
export const serverRef = (id: any, what: string): number | undefined => {
  if (id === undefined || id === null || id === '') return undefined;
  if (Number(id) <= 0) throw new Error(`${what} is not synced yet; will retry`);
  return Number(id);
};

/**
 * HRM records. Saved on the server right away; without a connection the change is kept locally and
 * goes through the sync queue. A change the server refuses is an error for the screen: it used to be
 * swallowed, so the record looked saved and disappeared at the next refresh.
 */
export abstract class HrmRepository<T extends BaseEntity> extends BaseRepository<T> {
  protected abstract endpoint: { BASE: string; BY_ID: (id: number) => string };
  protected abstract payload(entity: T): Record<string, unknown>;
  protected abstract normalize(item: any): T;
  /** Columns of other HRM tables that hold the id of this record */
  protected references: Array<{ table: string; column: string }> = [];

  protected sendUpdate(entity: T, serverId: number): Promise<any> {
    return apiClient.patch(this.endpoint.BY_ID(serverId), this.payload(entity));
  }

  override async insert(entity: T, shouldSync = true): Promise<void> {
    if (!shouldSync) return super.insert(entity, false);
    try {
      const created = await this.sendCreate(entity);
      Object.assign(entity, created);
      const existing = await this.getById(entity.id);
      if (existing) await super.update(entity, false);
      else await super.insert(entity, false);
    } catch (e) {
      if (isRefused(e)) throw e;
      entity.syncStatus = 'pending_insert';
      await super.insert(entity, false);
      await this.queue(entity.id, 'CREATE', entity);
    }
  }

  override async update(entity: T, shouldSync = true): Promise<void> {
    if (!shouldSync) return super.update(entity, false);
    if (entity.id <= 0) {
      // Still waiting to be created on the server: send the new values with it
      entity.syncStatus = 'pending_insert';
      await super.update(entity, false);
      await outboxRepo.removeForEntity(this.tableName, entity.id);
      await this.queue(entity.id, 'CREATE', entity);
      return;
    }
    try {
      await this.sendUpdate(entity, entity.id);
      entity.syncStatus = 'synced';
      await super.update(entity, false);
    } catch (e) {
      if (isRefused(e)) throw e;
      entity.syncStatus = 'pending_update';
      await super.update(entity, false);
      await outboxRepo.removeForEntity(this.tableName, entity.id);
      await this.queue(entity.id, 'UPDATE', entity);
    }
  }

  override async delete(itemOrId: any, shouldSync = true): Promise<void> {
    const id = Number(typeof itemOrId === 'object' ? itemOrId.id : itemOrId);
    if (shouldSync && id > 0) {
      try {
        await apiClient.delete(this.endpoint.BY_ID(id));
      } catch (e: any) {
        if (Number(e?.response?.status) !== 404) {
          if (isRefused(e)) throw e;
          await tombstoneRepo.add(this.tableName, id);
          await outboxRepo.removeForEntity(this.tableName, id);
          await this.queue(id, 'DELETE', { id });
        }
      }
    } else if (shouldSync) {
      await outboxRepo.removeForEntity(this.tableName, id);
    }
    await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [id]);
  }

  async syncOutboxItem(item: OutboxItem): Promise<void> {
    const id = Number(item.entityId);
    if (item.operation === 'DELETE') {
      try {
        await apiClient.delete(this.endpoint.BY_ID(id));
      } catch (e: any) {
        if (Number(e?.response?.status) === 404) return;
        // Refused: the record still exists, show it again
        if (isRefused(e)) await tombstoneRepo.remove(this.tableName, id);
        throw e;
      }
      return;
    }
    const entity: T | null = item.payload ? JSON.parse(item.payload) : await this.getById(id);
    if (!entity) return;
    if (item.operation === 'UPDATE') {
      await this.sendUpdate(entity, id);
      await db.execute(`UPDATE ${this.tableName} SET syncStatus = 'synced' WHERE id = ?`, [id]);
      return;
    }
    const created = await this.sendCreate(entity);
    await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [id]);
    if (await this.getById(created.id)) await super.update(created, false);
    else await super.insert(created, false);
    await this.rebaseReferences(id, created.id);
  }

  override async fetchFromApi(): Promise<T[]> {
    try {
      const res = await apiClient.get(this.endpoint.BASE);
      const items = res.data?.data || res.data || [];
      if (Array.isArray(items)) {
        const ids: number[] = [];
        for (const raw of items) {
          const item = this.normalize(raw);
          if (await tombstoneRepo.isDeleted(this.tableName, item.id)) continue;
          ids.push(item.id);
          const local = await this.getById(item.id);
          if (!local) await super.insert(item, false);
          else if (local.syncStatus === 'synced') await super.update(item, false);
        }
        await db.execute(
          `DELETE FROM ${this.tableName} WHERE (syncStatus IS NULL OR syncStatus = 'synced')` +
            (ids.length > 0 ? ` AND id NOT IN (${ids.map(() => '?').join(',')})` : ''),
          ids
        );
      }
    } catch (e: any) {
      console.warn(`[HRM] ${this.tableName} refresh failed (offline):`, e?.message || e);
    }
    return (await this.getAll()) as T[];
  }

  private async sendCreate(entity: T): Promise<T> {
    const res = await apiClient.post(this.endpoint.BASE, this.payload(entity));
    const data = res.data?.data || res.data;
    if (!data?.id) throw new Error('The server did not return the saved record');
    return { ...entity, ...this.normalize(data) };
  }

  private async queue(id: number, operation: 'CREATE' | 'UPDATE' | 'DELETE', payload: any) {
    await outboxRepo.add(this.tableName, id, operation, payload);
    void import('../sync/SyncEngine').then(({ syncEngine }) => syncEngine.refreshPendingCount());
  }

  private async rebaseReferences(oldId: number, newId: number): Promise<void> {
    for (const { table, column } of this.references) {
      await db.execute(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, [newId, oldId]);
      const waiting = rowsOf(await db.execute(`SELECT id, payload FROM outbox WHERE entityType = ?`, [table]));
      for (const row of waiting) {
        const payload = row.payload ? JSON.parse(row.payload) : null;
        if (payload && Number(payload[column]) === Number(oldId)) {
          payload[column] = newId;
          await db.execute(`UPDATE outbox SET payload = ? WHERE id = ?`, [JSON.stringify(payload), row.id]);
        }
      }
    }
  }
}
