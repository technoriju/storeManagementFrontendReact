import { StockTransfer, StockTransferItem } from '../../types/models';
import { isLocalId, nextLocalId } from '../../shared/utils/localId';
import { getLocalDateString } from '../../shared/utils/dateUtils';
import { db } from '../database/db';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { isSurelyUnsent, outboxRepo, tombstoneRepo, OutboxItem } from '../sync/outbox';
import { changeWarehouseStock, warehouseRef } from './warehouseStock';
import { assertYearOpen } from './yearLock';

const TABLE = 'stock_transfers';

const rowsOf = (res: any): any[] => (Array.isArray(res?.rows) ? res.rows : res?.rows?._array || []);

/** The server answered and refused: sending the same again cannot help */
const isRefused = (e: any) => [400, 403, 404, 409, 422].includes(Number(e?.response?.status));

/** Goods moved between two warehouses. The total stock of a product never changes. */
class StockTransferRepository {
  async getAll(): Promise<StockTransfer[]> {
    const rows = rowsOf(await db.execute(`SELECT * FROM ${TABLE} ORDER BY createdAt DESC, id DESC`));
    return rows.map((r) => ({ ...r, items: JSON.parse(r.items || '[]') }));
  }

  private async save(t: StockTransfer) {
    await db.execute(
      `INSERT OR REPLACE INTO ${TABLE} (id, backendId, fromWarehouseId, toWarehouseId, fromWarehouseName, toWarehouseName, transferDate, notes, items, createdAt, updatedAt, syncStatus)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        t.id,
        isLocalId(t.id) ? null : t.id,
        t.fromWarehouseId,
        t.toWarehouseId,
        t.fromWarehouseName || null,
        t.toWarehouseName || null,
        t.transferDate,
        t.notes || null,
        JSON.stringify(t.items),
        t.createdAt,
        t.updatedAt,
        t.syncStatus || 'synced',
      ],
    );
  }

  private async moveLocally(t: Pick<StockTransfer, 'fromWarehouseId' | 'toWarehouseId' | 'items'>, sign: 1 | -1) {
    for (const item of t.items) {
      await changeWarehouseStock(item.productId, -sign * item.baseQuantity, t.fromWarehouseId);
      await changeWarehouseStock(item.productId, sign * item.baseQuantity, t.toWarehouseId);
    }
  }

  private body(t: StockTransfer) {
    if (t.items.some((i) => isLocalId(i.productId))) {
      throw new Error('Stock transfer: a new product in it is not on the server yet; will retry');
    }
    return {
      fromWarehouseId: warehouseRef(t.fromWarehouseId),
      toWarehouseId: warehouseRef(t.toWarehouseId),
      transferDate: getLocalDateString(t.createdAt) === t.transferDate ? t.createdAt : `${t.transferDate}T12:00:00.000Z`,
      notes: t.notes || undefined,
      items: t.items.map(({ productId, quantity, unitType }) => ({ productId, quantity, unitType })),
      clientRequestId: `stock-transfer:${t.createdAt}:${t.id}`,
    };
  }

  /** Sent at once, so a refusal (not enough stock) is shown in the form; without internet it is queued. */
  async create(data: Omit<StockTransfer, 'id' | 'createdAt' | 'updatedAt' | 'syncStatus'>): Promise<StockTransfer> {
    await assertYearOpen(data.transferDate);
    const now = new Date().toISOString();
    const transfer: StockTransfer = { ...data, id: nextLocalId(), createdAt: now, updatedAt: now, syncStatus: 'pending_insert' };
    try {
      const res = await apiClient.post(API_ENDPOINTS.STOCK_TRANSFERS.BASE, this.body(transfer));
      Object.assign(transfer, { id: Number((res.data?.data || res.data).id), syncStatus: 'synced' });
      await this.save(transfer);
      await this.moveLocally(transfer, 1);
    } catch (e: any) {
      if (isRefused(e)) throw e;
      await this.save(transfer);
      await this.moveLocally(transfer, 1);
      const item = await outboxRepo.add(TABLE, transfer.id, 'CREATE', transfer);
      await outboxRepo.updateStatus(item.id, 'PENDING', String(e?.message || e));
      await this.refreshCount();
    }
    return transfer;
  }

  /** Undo: the goods go back. */
  async delete(id: number): Promise<void> {
    const transfer = (await this.getAll()).find((t) => Number(t.id) === Number(id));
    // Synced or undone elsewhere since the list was loaded
    if (!transfer) throw new Error('The list has changed. Close this window and try again.');
    await assertYearOpen(transfer.transferDate);
    const create = await outboxRepo.getCreate(TABLE, id);
    if (create && !isSurelyUnsent(create)) {
      throw new Error('This transfer is still being sent to the server. Try again after it is synced.');
    }
    let queue = false;
    if (create) await outboxRepo.removeForEntity(TABLE, id);
    else {
      try {
        await apiClient.delete(API_ENDPOINTS.STOCK_TRANSFERS.BY_ID(id));
      } catch (e: any) {
        if (Number(e?.response?.status) !== 404) {
          if (isRefused(e)) throw e;
          queue = true;
        }
      }
    }
    await this.moveLocally(transfer, -1);
    await db.execute(`DELETE FROM ${TABLE} WHERE id = ?`, [id]);
    if (queue) {
      await tombstoneRepo.add(TABLE, id);
      await outboxRepo.add(TABLE, id, 'DELETE', { id });
      await this.refreshCount();
    }
  }

  async syncOutboxItem(item: OutboxItem): Promise<void> {
    if (item.operation === 'DELETE') {
      try {
        await apiClient.delete(API_ENDPOINTS.STOCK_TRANSFERS.BY_ID(item.entityId));
      } catch (e: any) {
        if (Number(e?.response?.status) !== 404) throw e;
      }
      return;
    }
    const transfer: StockTransfer = JSON.parse(item.payload || '{}');
    const res = await apiClient.post(API_ENDPOINTS.STOCK_TRANSFERS.BASE, this.body(transfer));
    const id = Number((res.data?.data || res.data).id);
    await db.execute(`DELETE FROM ${TABLE} WHERE id IN (?, ?)`, [item.entityId, id]);
    await this.save({ ...transfer, id, syncStatus: 'synced' });
  }

  async fetchFromApi(): Promise<StockTransfer[]> {
    const res = await apiClient.get<any>(API_ENDPOINTS.STOCK_TRANSFERS.BASE);
    const list: any[] = res.data?.data || res.data || [];
    await db.execute(`DELETE FROM ${TABLE} WHERE syncStatus = 'synced'`);
    for (const t of list) {
      if (await tombstoneRepo.isDeleted(TABLE, Number(t.id))) continue;
      await this.save({
        id: Number(t.id),
        fromWarehouseId: t.fromWarehouseId,
        toWarehouseId: t.toWarehouseId,
        fromWarehouseName: t.fromWarehouse?.name,
        toWarehouseName: t.toWarehouse?.name,
        transferDate: getLocalDateString(t.transferDate),
        notes: t.notes || undefined,
        items: t.items.map(
          (i: any): StockTransferItem => ({
            productId: Number(i.productId),
            productName: i.product?.name || `Product #${i.productId}`,
            quantity: Number(i.quantity),
            unitType: i.unitType === 'sub' ? 'sub' : 'base',
            unit: (i.unitType === 'sub' ? i.product?.subUnit?.name : i.product?.baseUnit?.shortName || i.product?.baseUnit?.name) || undefined,
            baseQuantity: Number(i.baseQuantity),
          }),
        ),
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        syncStatus: 'synced',
      });
    }
    return this.getAll();
  }

  private async refreshCount() {
    const { syncEngine } = await import('../sync/SyncEngine');
    await syncEngine.refreshPendingCount();
  }
}

export const stockTransferRepository = new StockTransferRepository();
