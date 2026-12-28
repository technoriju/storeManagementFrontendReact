import { db } from '../database/db';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { outboxRepo } from '../sync/outbox';
import { changeWarehouseStock, countedStock, getWarehouseStock } from './warehouseStock';

export interface StockItem {
  id: string | number;
  name: string;
  sku: string;
  productCode?: string;
  barcode?: string;
  categoryId?: number;
  categoryName?: string;
  brandId?: number;
  brandName?: string;
  unit?: string;
  purchasePrice: number;
  retailPrice: number;
  currentStock: number;
  lowStockThreshold: number;
  stockValue: number;
  /** More was sold than was there, in at least one warehouse */
  belowZero: boolean;
  /** Which warehouses, e.g. "Shop B: -3" */
  belowZeroIn?: string;
  status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  updatedAt?: string;
}

export interface StockSummary {
  totalProducts: number;
  totalStockQuantity: number;
  totalStockValue: number;
  lowStockCount: number;
  outOfStockCount: number;
  inStockCount: number;
  belowZeroCount: number;
}

export interface StockTransactionRecord {
  id: string | number;
  productId: number | string;
  productName: string;
  sku?: string;
  type: string;
  /** Change of the stock: negative when goods went out */
  quantity: number;
  previousStock: number;
  newStock: number;
  reason?: string;
  reference?: string;
  notes?: string;
  createdAt: string;
}

export interface AddStockPayload {
  productId: number | string;
  warehouseId?: number | string;
  quantity: number;
  reason?: string;
  reference?: string;
  unitCost?: number;
  notes?: string;
}

export interface AdjustStockPayload {
  productId: number | string;
  warehouseId?: number | string;
  adjustmentType: 'ADD' | 'SUBTRACT' | 'SET';
  quantity: number;
  reason?: string;
  notes?: string;
}

class StockRepository {
  private extractRows(res: any): any[] {
    if (!res) return [];
    if (Array.isArray(res.rows)) return res.rows;
    if (res.rows && typeof res.rows === 'object') {
      if ('_array' in res.rows && Array.isArray((res.rows as any)._array)) {
        return (res.rows as any)._array;
      }
      if ('item' in res.rows && typeof (res.rows as any).length === 'number') {
        const arr = [];
        for (let i = 0; i < (res.rows as any).length; i++) {
          arr.push((res.rows as any).item(i));
        }
        return arr;
      }
    }
    if (Array.isArray(res)) return res;
    return [];
  }

  async getStocks(filters?: {
    search?: string;
    categoryId?: number;
    brandId?: number;
    status?: string;
    warehouseId?: number;
  }): Promise<{ items: StockItem[]; summary: StockSummary }> {
    // 1. Try fetching from Backend API
    try {
      const params: any = {};
      if (filters?.search) params.search = filters.search;
      if (filters?.categoryId) params.categoryId = filters.categoryId;
      if (filters?.brandId) params.brandId = filters.brandId;
      if (filters?.status) params.status = filters.status;
      if (filters?.warehouseId) params.warehouseId = filters.warehouseId;

      const res = await apiClient.get(API_ENDPOINTS.INVENTORY.STOCKS, { params });
      const data = res.data?.data || res.data;
      if (data && Array.isArray(data.items)) {
        const mappedItems: StockItem[] = data.items.map((item: any) => ({
          id: item.id,
          name: item.name,
          sku: item.sku || '',
          productCode: item.productCode,
          barcode: item.barcode,
          categoryId: item.categoryId,
          categoryName: item.category?.name || item.categoryName,
          brandId: item.brandId,
          brandName: item.brand?.name || item.brandName,
          unit: item.unit || item.baseUnit?.shortName || 'pcs',
          purchasePrice: Number(item.purchasePrice || 0),
          retailPrice: Number(item.retailPrice || 0),
          currentStock: Number(item.currentStock || 0),
          lowStockThreshold: Number(item.lowStockLevel || 10),
          stockValue: Number(item.stockValue || 0),
          belowZero: Boolean(item.belowZero),
          belowZeroIn: (item.warehouses || [])
            .filter((w: any) => Number(w.quantity) < 0)
            .map((w: any) => `${w.warehouseName}: ${Number(w.quantity)}`)
            .join(', '),
          status: item.status || 'IN_STOCK',
          updatedAt: item.updatedAt,
        }));

        const summary: StockSummary = { belowZeroCount: 0, ...(data.summary || this.calculateSummary(mappedItems)) };
        return { items: mappedItems, summary };
      }
    } catch {
      // Backend unavailable or offline, continue to local SQLite
    }

    // 2. Query Local SQLite DB
    try {
      const res = await db.execute(`SELECT * FROM products ORDER BY name ASC`);
      const rawRows = this.extractRows(res);
      const inWarehouse = filters?.warehouseId ? await getWarehouseStock(filters.warehouseId) : null;
      const belowZeroIn = new Map<number, string>(
        this.extractRows(
          await db.execute(
            `SELECT s.productId, GROUP_CONCAT(w.name || ': ' || s.quantity, ', ') as places
             FROM warehouse_stock s JOIN warehouses w ON w.id = s.warehouseId WHERE s.quantity < 0 GROUP BY s.productId`,
          ),
        ).map((r) => [Number(r.productId), String(r.places)]),
      );

      let items: StockItem[] = rawRows.map((row: any) => {
        const currentStock = inWarehouse
          ? inWarehouse[Number(row.id)] || 0
          : Number(row.stockQuantity ?? row.openingStock ?? 0);
        const lowStockThreshold = Number(row.lowStockThreshold || 10);
        const purchasePrice = Number(row.purchasePrice ?? row.cost ?? 0);
        const retailPrice = Number(row.retailPrice ?? row.price ?? 0);
        const stockValue = Number((currentStock * Number(row.averageCost ?? purchasePrice)).toFixed(2));

        let status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' = 'IN_STOCK';
        if (currentStock <= 0) {
          status = 'OUT_OF_STOCK';
        } else if (lowStockThreshold > 0 && currentStock <= lowStockThreshold) {
          status = 'LOW_STOCK';
        }

        return {
          id: row.id,
          name: row.name || 'Unnamed Product',
          sku: row.sku || '',
          productCode: row.productCode,
          barcode: row.barcode,
          categoryId: row.categoryId,
          categoryName: row.categoryName,
          brandId: row.brandId,
          brandName: row.brandName,
          unit: row.unit || 'pcs',
          purchasePrice,
          retailPrice,
          currentStock,
          lowStockThreshold,
          stockValue,
          belowZero: currentStock < 0 || (!inWarehouse && belowZeroIn.has(Number(row.id))),
          belowZeroIn: belowZeroIn.get(Number(row.id)),
          status,
          updatedAt: row.updatedAt,
        };
      });

      // Apply client-side filters on SQLite results
      if (filters?.search && filters.search.trim()) {
        const q = filters.search.toLowerCase().trim();
        items = items.filter(
          (i) =>
            i.name.toLowerCase().includes(q) ||
            i.sku.toLowerCase().includes(q) ||
            (i.categoryName && i.categoryName.toLowerCase().includes(q)) ||
            (i.brandName && i.brandName.toLowerCase().includes(q)),
        );
      }
      if (filters?.categoryId) {
        items = items.filter((i) => i.categoryId === Number(filters.categoryId));
      }
      if (filters?.brandId) {
        items = items.filter((i) => i.brandId === Number(filters.brandId));
      }

      // The cards count every product, also when only the low ones are listed
      const summary = this.calculateSummary(items);
      if (filters?.status) {
        const s = filters.status.toUpperCase();
        items = items.filter((i) => (s === 'BELOW_ZERO' ? i.belowZero : i.status === s));
      }
      return { items, summary };
    } catch (e) {
      console.warn('Failed to query local products for stock:', e);
      return {
        items: [],
        summary: {
          totalProducts: 0,
          totalStockQuantity: 0,
          totalStockValue: 0,
          lowStockCount: 0,
          outOfStockCount: 0,
          inStockCount: 0,
          belowZeroCount: 0,
        },
      };
    }
  }

  private calculateSummary(items: StockItem[]): StockSummary {
    const totalProducts = items.length;
    const totalStockQuantity = Number(
      items.reduce((sum, item) => sum + item.currentStock, 0).toFixed(4),
    );
    const totalStockValue = Number(
      items.reduce((sum, item) => sum + item.stockValue, 0).toFixed(2),
    );
    const lowStockCount = items.filter((i) => i.status === 'LOW_STOCK').length;
    const outOfStockCount = items.filter((i) => i.status === 'OUT_OF_STOCK').length;
    const inStockCount = items.filter((i) => i.status === 'IN_STOCK').length;

    return {
      totalProducts,
      totalStockQuantity,
      totalStockValue,
      lowStockCount,
      outOfStockCount,
      inStockCount,
      belowZeroCount: items.filter((i) => i.belowZero).length,
    };
  }

  async addStock(payload: AddStockPayload): Promise<any> {
    const numProductId = Number(payload.productId);
    const qtyToAdd = Number(payload.quantity);
    const nowIso = new Date().toISOString();
    const reference = payload.reference || `STK-${Date.now()}`;
    // Idempotency key: the server applies a retried addition only once
    const clientRequestId = `add:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
    let before: any = null;

    // 1. Update local SQLite DB
    try {
      const getRes = await db.execute(`SELECT * FROM products WHERE id = ?`, [numProductId]);
      const rawRows = this.extractRows(getRes);
      const product = rawRows[0];
      before = product;
      const prevStock = product ? Number(product.stockQuantity || 0) : 0;
      const newStock = prevStock + qtyToAdd;

      if (payload.unitCost !== undefined && Number(payload.unitCost) > 0) {
        await db.execute(
          `UPDATE products SET stockQuantity = ?, purchasePrice = ?, updatedAt = ? WHERE id = ?`,
          [newStock, Number(payload.unitCost), nowIso, numProductId],
        );
      } else {
        await db.execute(
          `UPDATE products SET stockQuantity = ?, updatedAt = ? WHERE id = ?`,
          [newStock, nowIso, numProductId],
        );
      }

      await db.execute(
        `INSERT INTO stock_transactions (productId, productName, sku, type, quantity, previousStock, newStock, reason, reference, notes, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          numProductId,
          product?.name || 'Product',
          product?.sku || '',
          'ADD_STOCK',
          qtyToAdd,
          prevStock,
          newStock,
          payload.reason || 'Direct Stock Addition',
          reference,
          payload.notes || null,
          nowIso,
          nowIso,
        ],
      );
      await changeWarehouseStock(numProductId, qtyToAdd, Number(payload.warehouseId));
    } catch (localErr) {
      console.warn('Local SQLite update error on addStock:', localErr);
    }

    // 2. Sync to Backend API (only for positive server-synced product IDs)
    if (numProductId > 0) {
      try {
        const apiRes = await apiClient.post(API_ENDPOINTS.INVENTORY.ADD_STOCK, {
          productId: numProductId,
          quantity: qtyToAdd,
          reason: payload.reason,
          reference,
          unitCost: payload.unitCost,
          notes: payload.notes,
          warehouseId: payload.warehouseId,
          clientRequestId,
        });
        return apiRes.data?.data || apiRes.data;
      } catch (apiErr: any) {
        if (apiErr?.response) {
          // The server answered and refused: undo the local change and show the reason (as adjustStock does)
          if (before) {
            try {
              await db.execute(`UPDATE products SET stockQuantity = ?, purchasePrice = ? WHERE id = ?`, [
                before.stockQuantity,
                before.purchasePrice,
                numProductId,
              ]);
              await changeWarehouseStock(numProductId, -qtyToAdd, Number(payload.warehouseId));
            } catch {
              // best effort: the next product pull restores the server figure
            }
          }
          throw apiErr;
        }
        console.warn('Backend sync deferred for addStock, queuing in outbox:', apiErr);
        await outboxRepo.add('stock_adjustments', Date.now(), 'CREATE', {
          ...payload,
          reference,
          clientRequestId,
          isAddStock: true,
        });
        void import('../sync/SyncEngine').then(({ syncEngine }) => syncEngine.refreshPendingCount());
      }
    }
    return {
      success: true,
      productId: String(numProductId),
      quantityAdded: qtyToAdd,
      offline: true,
    };
  }

  async adjustStock(payload: AdjustStockPayload): Promise<any> {
    const numProductId = Number(payload.productId);
    const qty = Number(payload.quantity);
    const nowIso = new Date().toISOString();
    const reference = payload.reason || `ADJ-${Date.now()}`;
    // Idempotency key: the server applies a retried adjustment only once (audit STK-01)
    const clientRequestId = `adj:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`;
    let prevStock = 0;
    let newStock = 0;
    let localApplied = false;

    // 1. Update local SQLite DB
    try {
      const getRes = await db.execute(`SELECT * FROM products WHERE id = ?`, [numProductId]);
      const rawRows = this.extractRows(getRes);
      const product = rawRows[0];
      prevStock = product ? Number(product.stockQuantity || 0) : 0;

      // Counted is one warehouse; the product keeps the total of all
      const here = await countedStock(numProductId, prevStock, Number(payload.warehouseId));
      let counted = here;
      if (payload.adjustmentType === 'ADD') {
        counted = here + qty;
      } else if (payload.adjustmentType === 'SUBTRACT') {
        counted = Math.max(0, here - qty);
      } else if (payload.adjustmentType === 'SET') {
        counted = Math.max(0, qty);
      }
      newStock = Number((prevStock + counted - here).toFixed(4));

      await db.execute(
        `UPDATE products SET stockQuantity = ?, updatedAt = ? WHERE id = ?`,
        [newStock, nowIso, numProductId],
      );
      await changeWarehouseStock(numProductId, newStock - prevStock, Number(payload.warehouseId));
      localApplied = true;

      await db.execute(
        `INSERT INTO stock_transactions (productId, productName, sku, type, quantity, previousStock, newStock, reason, reference, notes, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          numProductId,
          product?.name || 'Product',
          product?.sku || '',
          payload.adjustmentType === 'SUBTRACT'
            ? 'ADJUSTMENT_SUB'
            : `ADJUSTMENT_${payload.adjustmentType}`,
          Math.abs(newStock - prevStock),
          prevStock,
          newStock,
          payload.reason || 'Manual Adjustment',
          reference,
          payload.notes || null,
          nowIso,
          nowIso,
        ],
      );
    } catch (localErr) {
      console.warn('Local SQLite error on adjustStock:', localErr);
    }

    // 2. Sync to Backend API (only for positive server-synced product IDs)
    if (numProductId > 0) {
      try {
        const apiRes = await apiClient.post(API_ENDPOINTS.INVENTORY.ADJUST_STOCK, {
          productId: numProductId,
          adjustmentType: payload.adjustmentType,
          quantity: qty,
          reason: payload.reason,
          notes: payload.notes,
          warehouseId: payload.warehouseId,
          clientRequestId,
        });
        return apiRes.data?.data || apiRes.data;
      } catch (apiErr: any) {
        if (apiErr?.response) {
          // The server answered and refused (validation, permission, not found): do not queue a
          // request that can never succeed. Undo the local change and surface the error.
          if (localApplied) {
            try {
              await db.execute(`UPDATE products SET stockQuantity = ? WHERE id = ?`, [prevStock, numProductId]);
              await changeWarehouseStock(numProductId, prevStock - newStock, Number(payload.warehouseId));
            } catch {
              // best effort: the next product pull restores the server figure
            }
          }
          throw apiErr;
        }

        // Network failure: queue for later. A SET (absolute count) replayed later would wipe out
        // sales synced in between, so it is queued as the delta the user actually made.
        const delta = Number((newStock - prevStock).toFixed(4));
        const queued =
          payload.adjustmentType === 'SET'
            ? { ...payload, adjustmentType: delta >= 0 ? 'ADD' : 'SUBTRACT', quantity: Math.abs(delta) }
            : payload;
        console.warn('Backend sync deferred for adjustStock, queuing in outbox:', apiErr);
        if (payload.adjustmentType !== 'SET' || delta !== 0) {
          try {
            await outboxRepo.add('stock_adjustments', Date.now(), 'CREATE', { ...queued, clientRequestId });
            void import('../sync/SyncEngine').then(({ syncEngine }) => syncEngine.refreshPendingCount());
          } catch (queueErr) {
            console.warn('Failed to queue adjustStock in outbox:', queueErr);
          }
        }
      }
    }
    return {
      success: true,
      productId: String(numProductId),
      adjustmentType: payload.adjustmentType,
      offline: true,
    };
  }

  async syncOutboxAdjustment(item: any): Promise<void> {
    const payload = typeof item.payload === 'string' ? JSON.parse(item.payload) : item.payload;
    if (!payload || !payload.productId) return;
    if (payload.isAddStock) {
      await apiClient.post(API_ENDPOINTS.INVENTORY.ADD_STOCK, {
        productId: Number(payload.productId),
        quantity: Number(payload.quantity),
        reason: payload.reason,
        reference: payload.reference,
        unitCost: payload.unitCost,
        notes: payload.notes,
        warehouseId: payload.warehouseId,
        clientRequestId: payload.clientRequestId,
      });
      return;
    }
    await apiClient.post(API_ENDPOINTS.INVENTORY.ADJUST_STOCK, {
      productId: Number(payload.productId),
      adjustmentType: payload.adjustmentType,
      quantity: Number(payload.quantity),
      reason: payload.reason,
      notes: payload.notes,
      warehouseId: payload.warehouseId,
      clientRequestId: payload.clientRequestId,
    });
  }

  async getTransactions(productId?: number | string): Promise<StockTransactionRecord[]> {
    // 1. Try Backend API (only if no productId or positive server product ID)
    if (!productId || Number(productId) > 0) {
      try {
        const params: any = {};
        if (productId) params.productId = productId;
        const res = await apiClient.get(API_ENDPOINTS.INVENTORY.TRANSACTIONS, { params });
        const data = res.data?.data || res.data;
        if (Array.isArray(data)) {
          return data.map((tx: any) => ({
            id: tx.id,
            productId: tx.productId,
            productName: tx.productName,
            sku: tx.sku,
            type: tx.transactionType,
            quantity: Number(tx.baseQuantity || 0),
            previousStock: 0,
            newStock: 0,
            reason: tx.referenceId,
            reference: tx.referenceId,
            createdAt: tx.createdAt,
          }));
        }
      } catch {}
    }

    // 2. Fallback to SQLite
    try {
      let query = `SELECT * FROM stock_transactions`;
      const params: any[] = [];
      if (productId) {
        query += ` WHERE productId = ?`;
        params.push(Number(productId));
      }
      query += ` ORDER BY id DESC LIMIT 50`;

      const res = await db.execute(query, params);
      const rows = this.extractRows(res);
      return rows.map((r: any) => ({
        id: r.id,
        productId: r.productId,
        productName: r.productName,
        sku: r.sku,
        type: r.type,
        quantity: Number(r.newStock || 0) - Number(r.previousStock || 0),
        previousStock: Number(r.previousStock || 0),
        newStock: Number(r.newStock || 0),
        reason: r.reason,
        reference: r.reference,
        notes: r.notes,
        createdAt: r.createdAt,
      }));
    } catch {
      return [];
    }
  }
}

export const stockRepository = new StockRepository();
