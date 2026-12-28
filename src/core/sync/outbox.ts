import { db } from '../database/db';
import { nextLocalId } from '../../shared/utils/localId';


/** An item with this count was refused by the server and is no longer sent automatically. */
export const MAX_TOTAL_ATTEMPTS = 10;

export type OutboxOperation = 'CREATE' | 'UPDATE' | 'DELETE';
export type OutboxStatus = 'PENDING' | 'IN_FLIGHT' | 'FAILED';

export interface OutboxItem {
  id: number;
  entityType: string;
  entityId: number;
  operation: OutboxOperation;
  payload?: string; // JSON string
  createdAt: string;
  status: OutboxStatus;
  retryCount: number;
  lastError?: string;
}

/** Where the id of a record is used: when the server gives its own id, these follow. */
const REFERENCES: Record<string, { fields: string[]; columns: Array<[table: string, column: string]> }> = {
  suppliers: {
    fields: ['supplierId'],
    columns: [
      ['purchases', 'supplierId'],
      ['payments', 'supplierId'],
      ['purchase_orders', 'supplierId'],
      ['purchase_returns', 'supplierId'],
    ],
  },
  customers: {
    fields: ['customerId'],
    columns: [
      ['sales', 'customerId'],
      ['payments', 'customerId'],
      ['quotations', 'customerId'],
      ['sale_returns', 'customerId'],
    ],
  },
  categories: {
    fields: ['categoryId'],
    columns: [
      ['products', 'categoryId'],
      ['sub_categories', 'categoryId'],
    ],
  },
  sub_categories: { fields: ['subCategoryId'], columns: [['products', 'subCategoryId']] },
  brands: { fields: ['brandId'], columns: [['products', 'brandId']] },
  units: {
    fields: ['unitId', 'baseUnitId', 'parentUnitId'],
    columns: [
      ['products', 'unitId'],
      ['sub_units', 'parentUnitId'],
    ],
  },
  sub_units: { fields: ['subUnitId', 'subunitId'], columns: [['products', 'subunitId']] },
  products: {
    fields: ['productId'],
    columns: [
      ['sale_items', 'productId'],
      ['purchase_items', 'productId'],
      ['sale_return_items', 'productId'],
      ['purchase_return_items', 'productId'],
      ['quotation_items', 'productId'],
      ['purchase_order_items', 'productId'],
      ['stock_transactions', 'productId'],
    ],
  },
  bank_accounts: {
    fields: ['fromAccountId', 'toAccountId'],
    columns: [
      ['money_transfers', 'fromAccountId'],
      ['money_transfers', 'toAccountId'],
    ],
  },
  branches: { fields: ['branchId'], columns: [['warehouses', 'branchId']] },
  warehouses: {
    fields: ['warehouseId', 'fromWarehouseId', 'toWarehouseId'],
    columns: [
      ['sales', 'warehouseId'],
      ['purchases', 'warehouseId'],
      ['stock_transfers', 'fromWarehouseId'],
      ['stock_transfers', 'toWarehouseId'],
      ['warehouse_stock', 'warehouseId'],
    ],
  },
  quotations: { fields: ['quotationId'], columns: [] },
  purchase_orders: { fields: ['purchaseOrderId'], columns: [] },
  sales: { fields: [], columns: [['quotations', 'saleId']] },
  purchases: {
    fields: [],
    columns: [
      ['purchase_orders', 'purchaseId'],
      ['payments', 'purchaseId'],
    ],
  },
};

/** Never sent, or refused. After a lost answer the server can have the record all the same. */
export const isSurelyUnsent = (create: OutboxItem): boolean =>
  create.status === 'FAILED' || (create.status === 'PENDING' && !create.lastError);

export const outboxRepo = {
  add: async (
    entityType: string,
    entityId: number,
    operation: OutboxOperation,
    payload?: any
  ): Promise<OutboxItem> => {
    const item: OutboxItem = {
      id: nextLocalId(),
      entityType,
      entityId,
      operation,
      payload: payload ? JSON.stringify(payload) : undefined,
      createdAt: new Date().toISOString(),
      status: 'PENDING',
      retryCount: 0,
    };

    await db.execute(
      `INSERT INTO outbox (id, entityType, entityId, operation, payload, createdAt, status, retryCount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.entityType,
        item.entityId,
        item.operation,
        item.payload || null,
        item.createdAt,
        item.status,
        item.retryCount,
      ]
    );

    return item;
  },

  getPendingItems: async (): Promise<OutboxItem[]> => {
    const res = await db.execute(
      `SELECT * FROM outbox WHERE status = 'PENDING' OR (status = 'FAILED' AND retryCount < ?) ORDER BY createdAt ASC, id ASC`,
      [MAX_TOTAL_ATTEMPTS]
    );
    return (res.rows as unknown as OutboxItem[]) || [];
  },

  getById: async (id: number): Promise<OutboxItem | null> => {
    const res = await db.execute(`SELECT * FROM outbox WHERE id = ?`, [id]);
    return (res.rows?.[0] as unknown as OutboxItem) || null;
  },

  getAll: async (): Promise<OutboxItem[]> => {
    const res = await db.execute(`SELECT * FROM outbox ORDER BY createdAt ASC`);
    return (res.rows as unknown as OutboxItem[]) || [];
  },

  updateStatus: async (id: number, status: OutboxStatus, lastError?: string) => {
    await db.execute(
      `UPDATE outbox SET status = ?, lastError = ? WHERE id = ?`,
      [status, lastError || null, id]
    );
  },

  /**
   * A server error, or a record that waits for another one. Shown as FAILED after some attempts, but still
   * sent with every sync: only a refusal (markFailed) reaches MAX_TOTAL_ATTEMPTS.
   */
  incrementRetry: async (id: number, maxRetries: number = 3, lastError?: string) => {
    await db.execute(
      `UPDATE outbox SET retryCount = MIN(retryCount + 1, ?), lastError = ?, status = CASE WHEN retryCount + 1 >= ? THEN 'FAILED' ELSE 'PENDING' END WHERE id = ?`,
      [MAX_TOTAL_ATTEMPTS - 1, lastError ? String(lastError).slice(0, 500) : null, maxRetries, id]
    );
  },

  /** The server refused the change (validation / permission): retrying cannot help (audit MOB-04). */
  markFailed: async (id: number, lastError: string) => {
    await db.execute(
      `UPDATE outbox SET status = 'FAILED', retryCount = ?, lastError = ? WHERE id = ?`,
      [MAX_TOTAL_ATTEMPTS, String(lastError).slice(0, 500), id]
    );
  },

  /** Manual retry from the Sync Queue screen. */
  retry: async (id: number) => {
    await db.execute(`UPDATE outbox SET status = 'PENDING', retryCount = 0, lastError = NULL WHERE id = ?`, [id]);
  },

  /** The waiting CREATE of a record that is not known to be on the server yet */
  getCreate: async (entityType: string, entityId: number): Promise<OutboxItem | null> => {
    const res = await db.execute(
      `SELECT * FROM outbox WHERE entityType = ? AND entityId = ? AND operation = 'CREATE' LIMIT 1`,
      [entityType, entityId],
    );
    return (res.rows?.[0] as unknown as OutboxItem) || null;
  },

  /** Edit of a record the server surely does not have: its CREATE now sends the new version. */
  replaceCreate: async (create: OutboxItem, payload: any) => {
    await db.execute(`DELETE FROM outbox WHERE entityType = ? AND entityId = ? AND id != ?`, [
      create.entityType,
      create.entityId,
      create.id,
    ]);
    await db.execute(`UPDATE outbox SET payload = ?, status = 'PENDING', retryCount = 0, lastError = NULL WHERE id = ?`, [
      JSON.stringify(payload),
      create.id,
    ]);
  },

  /** Items left IN_FLIGHT by a crash or app kill are sent again (audit MOB-03). */
  resetInFlight: async () => {
    await db.execute(`UPDATE outbox SET status = 'PENDING', lastError = 'Sending was interrupted' WHERE status = 'IN_FLIGHT'`);
  },

  /** Items that need the user's attention (gave up retrying). */
  getStuck: async (): Promise<OutboxItem[]> => {
    const res = await db.execute(
      `SELECT * FROM outbox WHERE status = 'FAILED' AND retryCount >= ? ORDER BY createdAt ASC`,
      [MAX_TOTAL_ATTEMPTS]
    );
    return (res.rows as unknown as OutboxItem[]) || [];
  },

  remove: async (id: number) => {
    await db.execute(`DELETE FROM outbox WHERE id = ?`, [id]);
  },

  removeForEntity: async (entityType: string, entityId: number) => {
    await db.execute(
      `DELETE FROM outbox WHERE entityType = ? AND entityId = ?`,
      [entityType, entityId]
    );
  },

  rebaseEntity: async (entityType: string, oldId: number, newId: number, backendId: number) => {
    const res = await db.execute(
      `SELECT id, payload FROM outbox WHERE entityType = ? AND entityId = ?`,
      [entityType, oldId],
    );
    const rows = (res.rows as any[]) || [];
    for (const row of rows) {
      let payload: string | null = row.payload || null;
      if (payload) {
        try {
          const value = JSON.parse(payload);
          value.id = newId;
          value.backendId = backendId;
          payload = JSON.stringify(value);
        } catch {
          // Keep invalid legacy payload unchanged.
        }
      }
      await db.execute(
        `UPDATE outbox SET entityId = ?, payload = ? WHERE id = ?`,
        [newId, payload, row.id],
      );
    }

    // Records on this device, and changes still waiting to be sent, that point at it
    const reference = REFERENCES[entityType];
    if (!reference) return;
    for (const [table, column] of reference.columns) {
      try {
        await db.execute(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`, [newId, oldId]);
      } catch (e) {
        console.warn(`Failed to update ${table}.${column} on rebase:`, e);
      }
    }
    const waiting = await db.execute(`SELECT id, payload FROM outbox WHERE payload LIKE ?`, [`%${oldId}%`]);
    for (const row of (waiting.rows as any[]) || []) {
      try {
        const payload = JSON.stringify(JSON.parse(row.payload), (key, value) =>
          reference.fields.includes(key) && Number(value) === Number(oldId) ? newId : value,
        );
        await db.execute(`UPDATE outbox SET payload = ? WHERE id = ?`, [payload, row.id]);
      } catch {
        // Keep invalid legacy payload unchanged.
      }
    }
  },

  removeDeletedInvalidIds: async (entityType: string) => {
    await db.execute(
      `DELETE FROM outbox
       WHERE entityType = ?
         AND entityId GLOB '*[^0-9]*'
         AND NOT EXISTS (
           SELECT 1 FROM ${entityType} c
           WHERE c.id = outbox.entityId
         )`,
      [entityType]
    );
  },
  
  /** A bill, return, stock adjustment or transfer is still on its way to the server (refused ones do not count). */
  hasUnsentStockChange: async (): Promise<boolean> => {
    const res = await db.execute(
      `SELECT COUNT(*) as count FROM outbox
       WHERE entityType IN ('sales', 'purchases', 'sale_returns', 'purchase_returns', 'stock_adjustments', 'stock_transfers') AND retryCount < ?`,
      [MAX_TOTAL_ATTEMPTS]
    );
    return Number(res.rows?.[0]?.count || 0) > 0;
  },

  getPendingCount: async (): Promise<number> => {
    const res = await db.execute(`SELECT COUNT(*) as count FROM outbox WHERE status IN ('PENDING', 'FAILED', 'IN_FLIGHT')`);
    return (res.rows?.[0]?.count as number) || 0;
  }
};

export const syncMetadataRepo = {
  getCursor: async (entityType: string): Promise<string | null> => {
    const res = await db.execute(`SELECT value FROM sync_metadata WHERE key = ?`, [
      `cursor_${entityType}`,
    ]);
    return (res.rows?.[0]?.value as string) || null;
  },
  setCursor: async (entityType: string, cursor: string) => {
    await db.execute(
      `INSERT OR REPLACE INTO sync_metadata (key, value, updatedAt) VALUES (?, ?, ?)`,
      [`cursor_${entityType}`, cursor, new Date().toISOString()]
    );
  },
};

export const tombstoneRepo = {
  add: async (entityType: string, entityId: number) => {
    await db.execute(
      `INSERT OR IGNORE INTO tombstones (entityType, entityId, deletedAt) VALUES (?, ?, ?)`,
      [entityType, entityId, new Date().toISOString()]
    );
  },
  /** The server refused the delete: the record still exists and must be shown again. */
  remove: async (entityType: string, entityId: number) => {
    await db.execute(`DELETE FROM tombstones WHERE entityType = ? AND entityId = ?`, [entityType, entityId]);
  },
  isDeleted: async (entityType: string, entityId: number): Promise<boolean> => {
    try {
      const res = await db.execute(
        `SELECT 1 FROM tombstones WHERE entityType = ? AND entityId = ?`,
        [entityType, entityId]
      );
      if (!res) return false;
      if (Array.isArray(res.rows)) return res.rows.length > 0;
      if (res.rows && typeof res.rows === 'object') {
        if ('_array' in res.rows && Array.isArray((res.rows as any)._array)) {
          return (res.rows as any)._array.length > 0;
        }
        if (typeof (res.rows as any).length === 'number') {
          return (res.rows as any).length > 0;
        }
      }
      if (Array.isArray(res)) return res.length > 0;
      return false;
    } catch {
      return false;
    }
  },
};


