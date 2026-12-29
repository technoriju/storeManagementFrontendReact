import { BaseRepository } from './BaseRepository';
import { MoneyTransfer } from '../../types/models';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { db } from '../database/db';
import { outboxRepo, tombstoneRepo, OutboxItem } from '../sync/outbox';
import { getLocalDateString } from '../../shared/utils/dateUtils';
import { assertYearOpen } from './yearLock';

export class MoneyTransferRepository extends BaseRepository<MoneyTransfer> {
  protected tableName = 'money_transfers';

  private requestSync(): void {
    void import('../sync/SyncEngine').then(({ syncEngine }) => syncEngine.syncNow());
  }

  async getAll(): Promise<MoneyTransfer[]> {
    const items = await super.getAll();
    return items
      .filter((item) => !item.deletedAt)
      .sort((a, b) => String(b.transferDate || b.createdAt || '').localeCompare(String(a.transferDate || a.createdAt || '')));
  }

  async insert(entity: MoneyTransfer, shouldSync = true): Promise<void> {
    if (shouldSync) await assertYearOpen(entity.transferDate);
    const localEntity: MoneyTransfer = { ...entity, syncStatus: shouldSync ? 'pending_insert' : 'synced' };
    await super.insert(localEntity, false);

    // Adjust local account balances
    try {
      const amt = Number(entity.amount || 0);
      await db.execute(
        `UPDATE bank_accounts SET currentBalance = currentBalance - ? WHERE id = ?`,
        [amt, entity.fromAccountId]
      );
      await db.execute(
        `UPDATE bank_accounts SET currentBalance = currentBalance + ? WHERE id = ?`,
        [amt, entity.toAccountId]
      );
    } catch (e) {
      console.warn('Failed to adjust local bank balances for transfer:', e);
    }

    if (shouldSync) {
      await outboxRepo.add('money_transfers', localEntity.id, 'CREATE', localEntity);
      this.requestSync();
    }
  }

  async update(entity: MoneyTransfer, shouldSync = true): Promise<void> {
    const localEntity: MoneyTransfer = { ...entity, syncStatus: shouldSync ? 'pending_update' : 'synced' };
    await super.update(localEntity, false);
    if (shouldSync) {
      await outboxRepo.add('money_transfers', localEntity.id, 'UPDATE', localEntity);
      this.requestSync();
    }
  }

  async delete(itemOrId: number | MoneyTransfer, shouldSync = true): Promise<void> {
    const id = typeof itemOrId === 'number' ? itemOrId : itemOrId.id;
    const entity = typeof itemOrId === 'number' ? await this.getById(id) : itemOrId;
    if (shouldSync) await assertYearOpen(entity?.transferDate);
    const syncEntity = entity || ({ id, backendId: id } as MoneyTransfer);

    // Reverse local balances if entity found
    if (entity) {
      try {
        const amt = Number(entity.amount || 0);
        await db.execute(
          `UPDATE bank_accounts SET currentBalance = currentBalance + ? WHERE id = ?`,
          [amt, entity.fromAccountId]
        );
        await db.execute(
          `UPDATE bank_accounts SET currentBalance = currentBalance - ? WHERE id = ?`,
          [amt, entity.toAccountId]
        );
      } catch {}
    }

    await db.execute(`DELETE FROM money_transfers WHERE id = ?`, [id]);
    if (shouldSync) {
      await tombstoneRepo.add('money_transfers', id);
      await outboxRepo.removeForEntity('money_transfers', id);
      if (!/^\d+$/.test(String(id))) return;
      await outboxRepo.add('money_transfers', id, 'DELETE', syncEntity);
      this.requestSync();
    }
  }

  protected getInsertColumns(): string {
    return 'id, backendId, fromAccountId, toAccountId, fromAccountName, toAccountName, amount, transferDate, reference, description, status, createdAt, updatedAt, deletedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'backendId = ?, fromAccountId = ?, toAccountId = ?, fromAccountName = ?, toAccountName = ?, amount = ?, transferDate = ?, reference = ?, description = ?, status = ?, createdAt = ?, updatedAt = ?, deletedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: MoneyTransfer): any[] {
    return [
      entity.id || Math.floor(Math.random() * -1000000000),
      entity.backendId || null,
      entity.fromAccountId,
      entity.toAccountId,
      entity.fromAccountName || null,
      entity.toAccountName || null,
      Number(entity.amount || 0),
      entity.transferDate || getLocalDateString(),
      entity.reference || null,
      entity.description || null,
      entity.status || 'COMPLETED',
      entity.createdAt || new Date().toISOString(),
      entity.updatedAt || new Date().toISOString(),
      entity.deletedAt || null,
      entity.syncStatus || 'synced',
    ];
  }

  protected fromRow(row: any): MoneyTransfer {
    return {
      id: row.id,
      backendId: row.backendId || undefined,
      fromAccountId: row.fromAccountId,
      toAccountId: row.toAccountId,
      fromAccountName: row.fromAccountName,
      toAccountName: row.toAccountName,
      amount: Number(row.amount),
      transferDate: row.transferDate,
      reference: row.reference,
      description: row.description,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
      syncStatus: row.syncStatus,
    };
  }

  protected async syncWithApi(entity: MoneyTransfer, operation: 'insert' | 'update' | 'delete'): Promise<void> {
    try {
      const { syncStatus, id, backendId, createdAt, updatedAt, deletedAt, fromAccountName, toAccountName, ...rest } = entity as any;
      const apiPayload = {
        ...rest,
        amount: Number(entity.amount),
        fromAccountId: Number(entity.fromAccountId),
        toAccountId: Number(entity.toAccountId),
        transferDate: entity.transferDate ? new Date(entity.transferDate).toISOString() : new Date().toISOString(),
      };

      let syncSuccess = false;

      if (operation === 'insert') {
        const response = await apiClient.post(API_ENDPOINTS.BANKING.TRANSFERS, {
          ...apiPayload,
          clientRequestId: `transfer:${entity.createdAt}:${entity.id}`,
        });
        const serverId = response.data?.id || (response.data?.data && response.data.data.id);
        if (serverId && serverId.toString() !== entity.id.toString()) {
          // The list can have loaded the same record in between
          await db.execute(`DELETE FROM money_transfers WHERE id = ?`, [Number(serverId)]);
          await db.execute(
            `UPDATE money_transfers SET id = ?, syncStatus = 'synced' WHERE id = ?`,
            [serverId.toString(), entity.id]
          );
          await outboxRepo.rebaseEntity('money_transfers', entity.id, Number(serverId), Number(serverId));
          syncSuccess = true;
        } else if (response.status >= 200 && response.status < 300) {
          syncSuccess = true;
        }
      } else if (operation === 'delete') {
        const targetId = entity.backendId || entity.id;
        const response = await apiClient.delete(API_ENDPOINTS.BANKING.TRANSFER_BY_ID(targetId));
        if (response.status >= 200 && response.status < 300) syncSuccess = true;
      }

      if (operation !== 'delete' && syncSuccess && entity.syncStatus !== 'synced') {
        entity.syncStatus = 'synced';
        await this.update(entity, false);
      }
    } catch (error: any) {
      const responseStatus = error?.response?.status ?? error?.statusCode;
      if (operation === 'delete' && responseStatus === 404) return;
      console.error(`Failed to sync transfer ${entity.id}:`, error);
      throw error;
    }
  }

  async syncOutboxItem(item: OutboxItem): Promise<void> {
    if (item.operation !== 'DELETE' && (await tombstoneRepo.isDeleted('money_transfers', item.entityId))) {
      return;
    }
    const entity = item.payload ? (JSON.parse(item.payload) as MoneyTransfer) : await this.getById(item.entityId);
    if (item.operation === 'DELETE') {
      if (!/^\d+$/.test(String(item.entityId))) return;
      await this.syncWithApi(entity || ({ id: item.entityId } as MoneyTransfer), 'delete');
      return;
    }
    if (!entity) throw new Error(`Money transfer ${item.entityId} not found`);
    await this.syncWithApi(entity, item.operation === 'CREATE' ? 'insert' : 'update');
  }

  public async fetchFromApi(): Promise<MoneyTransfer[]> {
    try {
      const response = await apiClient.get(API_ENDPOINTS.BANKING.TRANSFERS);
      const findItems = (payload: any): any[] => {
        if (Array.isArray(payload)) return payload;
        if (!payload || typeof payload !== 'object') return [];
        for (const key of ['transfers', 'data', 'items', 'results']) {
          const found = findItems(payload[key]);
          if (found.length > 0) return found;
        }
        for (const value of Object.values(payload)) {
          if (Array.isArray(value)) return value;
        }
        return [];
      };

      const items = findItems(response.data);
      const normalizedItems: MoneyTransfer[] = [];

      for (const item of items) {
        const id = item.id;
        if (!id) continue;
        const normalized: MoneyTransfer = {
          id: Number(id),
          backendId: Number(id),
          fromAccountId: Number(item.fromAccountId),
          toAccountId: Number(item.toAccountId),
          fromAccountName: item.fromAccount?.accountName || `Account #${item.fromAccountId}`,
          toAccountName: item.toAccount?.accountName || `Account #${item.toAccountId}`,
          amount: Number(item.amount || 0),
          transferDate: item.transferDate ? getLocalDateString(item.transferDate) : getLocalDateString(),
          reference: item.reference || null,
          description: item.description || null,
          status: item.status || 'COMPLETED',
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: item.updatedAt || new Date().toISOString(),
          deletedAt: item.deletedAt || null,
          syncStatus: 'synced',
        };
        normalizedItems.push(normalized);

        const existing = await this.getById(Number(id));
        if (existing) {
          if (existing.syncStatus === 'synced') {
            await super.update(normalized, false);
          }
        } else {
          await super.insert(normalized, false);
        }
      }

      // Cleanup local deleted
      const allLocal = await super.getAll();
      const serverIds = new Set(items.map((i) => String(i.id)));
      for (const local of allLocal) {
        if (local.syncStatus === 'synced' && !serverIds.has(String(local.id))) {
          await db.execute(`DELETE FROM money_transfers WHERE id = ?`, [local.id]);
        }
      }

      return normalizedItems;
    } catch (error) {
      console.warn('Failed to fetch transfers from API, using local DB:', error);
      return this.getAll();
    }
  }
}

export const moneyTransferRepository = new MoneyTransferRepository();
