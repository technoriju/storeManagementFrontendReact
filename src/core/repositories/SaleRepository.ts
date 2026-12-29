import { BaseRepository } from './BaseRepository';
import { isLocalId, nextLocalId, serverIdOf } from '../../shared/utils/localId';
import { Sale, SaleItem } from '../../types/models';
import { db } from '../database/db';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { Alert } from 'react-native';
import { isSurelyUnsent, outboxRepo, tombstoneRepo, OutboxItem } from '../sync/outbox';
import { billMoneyDate, getLocalDateString } from '../../shared/utils/dateUtils';
import { useProductStore } from '../../features/products/store/productStore';
import {
  advanceOnBill,
  billImpact,
  billState,
  cashOnBill,
  changePartyBalance,
  isPosted,
  money,
  partiesWithUnsyncedMoney,
  payOpenBills,
  setPartyBalanceFromServer,
} from './partyLedger';
import { changeWarehouseStock, warehouseRef } from './warehouseStock';
import { idOnServer } from './idOnServer';
import { isInterStateBill } from './interState';
import { assertYearOpen } from './yearLock';

/**
 * Cost of a sold line for the profit reports of this device: the cost the server stored with the sale.
 * Old lines have none; they get the same estimate as in the server's report.
 */
function costOfLine(it: any, quantity: number, unitPrice: number): Pick<SaleItem, 'costAmount' | 'costEstimated'> {
  if (it.costAmount !== null && it.costAmount !== undefined) return { costAmount: Number(it.costAmount) };
  if (!it.product) return {};
  const known = Number(it.product.averageCost) || Number(it.product.purchasePrice);
  const factor = Number(it.productUnit?.conversionFactor) || 1;
  return { costAmount: quantity * (known || unitPrice * 0.7) * factor, costEstimated: true };
}

/** Both devices sold the last piece while offline: the server keeps both bills and names what is short. */
function warnAboutShortages(sale: Sale, shortages?: Array<{ productName: string; quantity: number }>) {
  if (!shortages?.length) return;
  Alert.alert(
    'Stock is below 0',
    `Bill ${sale.invoiceNumber} is saved, but these products were already sold elsewhere:\n` +
      shortages.map((s) => `${s.productName}: ${s.quantity}`).join('\n') +
      '\n\nCheck the goods and correct the stock in Manage Stock.',
  );
}

export class SaleRepository extends BaseRepository<Sale> {
  protected tableName = 'sales';

  protected getInsertColumns(): string {
    return 'id, invoiceNumber, reference, customerId, customerName, supplierId, supplierName, date, subtotal, discount, orderTax, shipping, gst, total, paid, due, status, paymentStatus, biller, notes, previousDue, advancePayment, showPreviousBalance, cashReceived, isInterState, warehouseId, billAt, createdAt, updatedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'invoiceNumber = ?, reference = ?, customerId = ?, customerName = ?, supplierId = ?, supplierName = ?, date = ?, subtotal = ?, discount = ?, orderTax = ?, shipping = ?, gst = ?, total = ?, paid = ?, due = ?, status = ?, paymentStatus = ?, biller = ?, notes = ?, previousDue = ?, advancePayment = ?, showPreviousBalance = ?, cashReceived = ?, isInterState = ?, warehouseId = ?, billAt = ?, createdAt = ?, updatedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Sale): any[] {
    return [
      entity.id,
      entity.invoiceNumber,
      entity.reference || null,
      entity.customerId || null,
      entity.customerName || null,
      entity.supplierId || null,
      entity.supplierName || null,
      entity.date,
      entity.subtotal || 0,
      entity.discount || 0,
      entity.orderTax || 0,
      entity.shipping || 0,
      entity.gst || 0,
      entity.total || 0,
      entity.paid || 0,
      entity.due || 0,
      entity.status || 'Completed',
      entity.paymentStatus || 'Unpaid',
      entity.biller || null,
      entity.notes || null,
      entity.previousDue || 0,
      entity.advancePayment || 0,
      entity.showPreviousBalance ? 1 : 0,
      entity.cashReceived ?? null,
      entity.isInterState ? 1 : 0,
      entity.warehouseId || null,
      entity.billAt || null,
      entity.createdAt,
      entity.updatedAt,
      entity.syncStatus || 'synced'
    ];
  }

  protected fromRow(row: any): Sale {
    const rawName = row.customerName ? String(row.customerName).trim() : '';
    const resolvedName = (rawName && rawName.toLowerCase() !== 'walk-in customer')
      ? rawName
      : (row.resolvedCustomerName || rawName || undefined);

    return {
      id: Number(row.id),
      invoiceNumber: String(row.invoiceNumber || ''),
      reference: row.reference ? String(row.reference) : undefined,
      customerId: row.customerId ? Number(row.customerId) : undefined,
      customerName: resolvedName,
      customerPhone: row.resolvedCustomerPhone || row.customerPhone || undefined,
      customerAddress: row.resolvedCustomerAddress || row.customerAddress || undefined,
      customerGstin: row.resolvedCustomerGstin || row.customerGstin || undefined,
      supplierId: row.supplierId ? Number(row.supplierId) : undefined,
      supplierName: row.supplierName ? String(row.supplierName) : undefined,
      date: String(row.date || ''),
      subtotal: Number(row.subtotal || 0),
      discount: Number(row.discount || 0),
      orderTax: Number(row.orderTax || 0),
      shipping: Number(row.shipping || 0),
      gst: Number(row.gst || 0),
      total: Number(row.total || 0),
      paid: Number(row.paid || 0),
      due: Number(row.due || 0),
      status: (row.status as any) || 'Completed',
      paymentStatus: (row.paymentStatus as any) || 'Unpaid',
      biller: row.biller ? String(row.biller) : undefined,
      notes: row.notes ? String(row.notes) : undefined,
      previousDue: Number(row.previousDue || 0),
      advancePayment: Number(row.advancePayment || 0),
      showPreviousBalance: Boolean(row.showPreviousBalance),
      cashReceived: row.cashReceived === null || row.cashReceived === undefined ? undefined : Number(row.cashReceived),
      isInterState: Boolean(row.isInterState),
      warehouseId: Number(row.warehouseId) || undefined,
      billAt: row.billAt || undefined,
      createdAt: String(row.createdAt || new Date().toISOString()),
      updatedAt: String(row.updatedAt || new Date().toISOString()),
      syncStatus: (row.syncStatus as any) || 'synced'
    };
  }

  public async getItemsForSale(saleId: number): Promise<SaleItem[]> {
    try {
      const res = await db.execute(
        `SELECT si.*, 
                p.name as fallbackProductName, 
                p.sku as productSku,
                p.hsn as productHsn,
                COALESCE(NULLIF(si.brandName, ''), NULLIF(p.brandName, ''), b.name) as fallbackBrandName,
                COALESCE(NULLIF(si.subUnitName, ''), su.name) as fallbackSubUnitName,
                u.name as fallbackBaseUnitName
         FROM sale_items si
         LEFT JOIN products p ON (si.productId = p.id OR (si.productId IS NULL AND si.productName = p.name))
         LEFT JOIN brands b ON (p.brandId = b.id OR p.brandId = b.backendId)
         LEFT JOIN sub_units su ON (p.subunitId = su.id OR p.subunitId = su.backendId)
         LEFT JOIN units u ON (p.unitId = u.id OR p.unitId = u.backendId)
         WHERE si.saleId = ?
         ORDER BY si.id ASC`,
        [saleId]
      );
      const items: SaleItem[] = [];
      let rawRows: any[] = [];
      if (res.rows && Array.isArray(res.rows)) {
        rawRows = res.rows;
      } else if (res.rows && typeof res.rows === 'object') {
        if ('_array' in res.rows && Array.isArray((res.rows as any)._array)) {
          rawRows = (res.rows as any)._array;
        } else if ('item' in res.rows && typeof (res.rows as any).length === 'number') {
          for (let i = 0; i < (res.rows as any).length; i++) {
            rawRows.push((res.rows as any).item(i));
          }
        }
      }
      for (const row of rawRows) {
        if (!row) continue;
        // Strictly verify item belongs to this sale
        if (row.saleId !== undefined && row.saleId !== null && Number(row.saleId) !== Number(saleId)) {
          continue;
        }
        const qty = Number(row.quantity || 1);
        if (qty <= 0) continue;

        const pId = Number(row.productId);
        const brand = (row.brandName || row.fallbackBrandName || '').trim() || undefined;
        const subUnit = (row.subUnitName || row.fallbackSubUnitName || '').trim() || undefined;

        let resolvedProdName = row.productName || row.fallbackProductName;
        try {
          const storeProd = useProductStore.getState().products?.find((p: any) => Number(p.id) === pId);
          if (storeProd?.name) {
            resolvedProdName = storeProd.name;
          }
        } catch {}

        const newItem: SaleItem = {
          id: Number(row.id),
          saleId: Number(row.saleId || saleId),
          productId: pId,
          productName: resolvedProdName || `Product #${row.productId}`,
          quantity: qty,
          unitPrice: Number(row.unitPrice || 0),
          discount: Number(row.discount || 0),
          gst: Number(row.gst || 0),
          taxAmount: Number(row.taxAmount || 0),
          unitCost: Number(row.unitCost || 0),
          hsn: row.productHsn || undefined,
          unit: (() => {
            const rUnit = row.unit ? String(row.unit).trim() : undefined;
            const rType = row.unitType;
            if (rUnit) return rUnit;
            if (rType === 'sub' && subUnit) return subUnit;
            if (rType === 'base' && (row.baseUnitName || row.fallbackBaseUnitName)) return String(row.baseUnitName || row.fallbackBaseUnitName).trim();
            return (rType === 'sub' ? subUnit : undefined) || (row.baseUnitName || row.fallbackBaseUnitName ? String(row.baseUnitName || row.fallbackBaseUnitName).trim() : undefined);
          })(),
          unitType: row.unitType || 'base',
          baseUnitName: (row.baseUnitName || row.fallbackBaseUnitName || '').trim() || undefined,
          conversionRate: row.conversionRate ? Number(row.conversionRate) : 1,
          brand: brand && brand !== 'N/A' ? brand : undefined,
          brandName: brand && brand !== 'N/A' ? brand : undefined,
          subUnit: subUnit && subUnit !== 'N/A' ? subUnit : undefined,
          subUnitName: subUnit && subUnit !== 'N/A' ? subUnit : undefined,
          total: Number(row.total || 0),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          syncStatus: row.syncStatus,
        };

        // The same product can be on the bill twice (box and pieces): keep every line
        items.push(newItem);
      }

      // Fallback: If 0 items returned by saleId, check if items exist under matching invoiceNumber
      if (items.length === 0 && Number(saleId) > 0) {
        try {
          const altRes = await db.execute(
            `SELECT si.*, 
                    p.name as fallbackProductName, 
                    p.sku as productSku,
                    COALESCE(NULLIF(si.brandName, ''), NULLIF(p.brandName, ''), b.name) as fallbackBrandName,
                    COALESCE(NULLIF(si.subUnitName, ''), su.name) as fallbackSubUnitName
             FROM sale_items si
             LEFT JOIN products p ON (si.productId = p.id OR (si.productId IS NULL AND si.productName = p.name))
             LEFT JOIN brands b ON (p.brandId = b.id OR p.brandId = b.backendId)
             LEFT JOIN sub_units su ON (p.subunitId = su.id OR p.subunitId = su.backendId)
             WHERE si.saleId IN (
               SELECT id FROM sales WHERE (invoiceNumber IS NOT NULL AND invoiceNumber != '' AND invoiceNumber = (SELECT invoiceNumber FROM sales WHERE id = ? LIMIT 1))
               OR (reference IS NOT NULL AND reference != '' AND reference = (SELECT reference FROM sales WHERE id = ? LIMIT 1))
             )
             ORDER BY si.id ASC`,
            [saleId, saleId]
          );
          const altRows = this.extractRows(altRes);
          for (const row of altRows) {
            if (!row) continue;
            const qty = Number(row.quantity || 1);
            if (qty <= 0) continue;
            const pId = Number(row.productId);
            const existingIdx = items.findIndex((it) => it.productId === pId);
            const brand = (row.brandName || row.fallbackBrandName || '').trim() || undefined;
            const subUnit = (row.subUnitName || row.fallbackSubUnitName || '').trim() || undefined;

            const newItem: SaleItem = {
              id: Number(row.id),
              saleId: Number(row.saleId || saleId),
              productId: pId,
              productName: row.productName || row.fallbackProductName || `Product #${row.productId}`,
              quantity: qty,
              unitPrice: Number(row.unitPrice || 0),
              discount: Number(row.discount || 0),
              gst: Number(row.gst || 0),
              taxAmount: Number(row.taxAmount || 0),
              unitCost: Number(row.unitCost || 0),
              unit: row.unit ? String(row.unit) : undefined,
              unitType: row.unitType || 'sub',
              conversionRate: row.conversionRate ? Number(row.conversionRate) : 1,
              brand: brand && brand !== 'N/A' ? brand : undefined,
              brandName: brand && brand !== 'N/A' ? brand : undefined,
              subUnit: subUnit && subUnit !== 'N/A' ? subUnit : undefined,
              subUnitName: subUnit && subUnit !== 'N/A' ? subUnit : undefined,
              total: Number(row.total || 0),
              createdAt: row.createdAt,
              updatedAt: row.updatedAt,
              syncStatus: row.syncStatus,
            };

            if (existingIdx >= 0) {
              if (newItem.syncStatus === 'synced' || newItem.total > items[existingIdx].total) {
                items[existingIdx] = newItem;
              }
            } else {
              items.push(newItem);
            }
          }
        } catch {}
      }

      return items;
    } catch (e) {
      console.error('Failed to get sale items:', e);
      return [];
    }
  }

  public override async getById(id: number): Promise<Sale | null> {
    const sale = await super.getById(id);
    if (!sale) return null;
    const items = await this.getItemsForSale(id);
    return { ...sale, items };
  }

  public async getByInvoiceNumber(invoiceNumber: string): Promise<Sale | null> {
    const term = (invoiceNumber || '').trim();
    if (!term) return null;
    try {
      // 1. Fetch verified sale from server first
      try {
        const serverSale = await this.fetchByIdFromApi(term);
        if (serverSale) return serverSale;
      } catch {}

      // 2. Fallback to local SQLite
      const res = await db.execute(
        `SELECT * FROM sales WHERE UPPER(invoiceNumber) = UPPER(?) OR UPPER(reference) = UPPER(?) LIMIT 1`,
        [term, term]
      );
      const rows = res.rows && Array.isArray(res.rows) ? res.rows : (res.rows?._array || []);
      if (rows.length > 0) {
        const sale = this.fromRow(rows[0]);
        sale.items = await this.getItemsForSale(sale.id);
        return sale;
      }
    } catch (e) {
      console.warn('Failed to get sale by invoiceNumber:', e);
    }
    return null;
  }

  public override async getAll(): Promise<Sale[]> {
    try {
      // Rows of an older app version that the server knows under its own id. A bill that still waits to be
      // sent is not one of them, even when another till used the same number.
      const stale = `id > 1000000000000
        AND id NOT IN (SELECT entityId FROM outbox WHERE entityType = 'sales' AND operation = 'CREATE')
        AND invoiceNumber IN (SELECT invoiceNumber FROM sales WHERE id < 1000000000000)`;
      try {
        await db.execute(`DELETE FROM sale_items WHERE saleId IN (SELECT id FROM sales WHERE ${stale})`);
        await db.execute(`DELETE FROM sales WHERE ${stale}`);
      } catch (dupErr) {
        console.warn('Error during sales deduplication:', dupErr);
      }

      const res = await db.execute(`SELECT * FROM ${this.tableName} ORDER BY id DESC`);
      const sales: Sale[] = [];
      let rawRows: any[] = [];
      if (res.rows && Array.isArray(res.rows)) {
        rawRows = res.rows;
      } else if (res.rows && typeof res.rows === 'object') {
        if ('_array' in res.rows && Array.isArray((res.rows as any)._array)) {
          rawRows = (res.rows as any)._array;
        } else if ('item' in res.rows && typeof (res.rows as any).length === 'number') {
          for (let i = 0; i < (res.rows as any).length; i++) {
            rawRows.push((res.rows as any).item(i));
          }
        }
      }
      for (const row of rawRows) {
        if (row) sales.push(this.fromRow(row));
      }

      // Batch load items for all sales
      try {
        const itemsRes = await db.execute(`
          SELECT si.*, 
                 p.name as fallbackProductName, 
                 p.sku as productSku,
                 COALESCE(NULLIF(si.brandName, ''), NULLIF(p.brandName, ''), b.name) as fallbackBrandName,
                 COALESCE(NULLIF(si.subUnitName, ''), su.name) as fallbackSubUnitName
          FROM sale_items si
          LEFT JOIN products p ON (si.productId = p.id OR (si.productId IS NULL AND si.productName = p.name))
          LEFT JOIN brands b ON (p.brandId = b.id OR p.brandId = b.backendId)
          LEFT JOIN sub_units su ON (p.subunitId = su.id OR p.subunitId = su.backendId)
          ORDER BY si.id ASC
        `);
        let itemRows: any[] = [];
        if (itemsRes.rows && Array.isArray(itemsRes.rows)) {
          itemRows = itemsRes.rows;
        } else if (itemsRes.rows && typeof itemsRes.rows === 'object') {
          if ('_array' in itemsRes.rows && Array.isArray((itemsRes.rows as any)._array)) {
            itemRows = (itemsRes.rows as any)._array;
          } else if ('item' in itemsRes.rows && typeof (itemsRes.rows as any).length === 'number') {
            for (let i = 0; i < (itemsRes.rows as any).length; i++) {
              itemRows.push((itemsRes.rows as any).item(i));
            }
          }
        }

        const itemsBySaleId: Record<number, SaleItem[]> = {};
        for (const r of itemRows) {
          if (!r) continue;
          const sId = Number(r.saleId);
          if (!sId) continue;
          if (!itemsBySaleId[sId]) itemsBySaleId[sId] = [];

          const pId = Number(r.productId);
          const qty = Number(r.quantity || 1);
          if (qty <= 0) continue;

          const brand = (r.brandName || r.fallbackBrandName || '').trim() || undefined;
          const subUnit = (r.subUnitName || r.fallbackSubUnitName || '').trim() || undefined;

          const newItem: SaleItem = {
            id: Number(r.id),
            saleId: sId,
            productId: pId,
            productName: r.productName || r.fallbackProductName || `Product #${r.productId}`,
            quantity: qty,
            unitPrice: Number(r.unitPrice || 0),
            discount: Number(r.discount || 0),
            gst: Number(r.gst || 0),
            taxAmount: Number(r.taxAmount || 0),
            unitCost: Number(r.unitCost || 0),
            unit: r.unit ? String(r.unit) : undefined,
            unitType: r.unitType || 'sub',
            conversionRate: r.conversionRate ? Number(r.conversionRate) : 1,
            brand: brand && brand !== 'N/A' ? brand : undefined,
            brandName: brand && brand !== 'N/A' ? brand : undefined,
            subUnit: subUnit && subUnit !== 'N/A' ? subUnit : undefined,
            subUnitName: subUnit && subUnit !== 'N/A' ? subUnit : undefined,
            total: Number(r.total || 0),
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            syncStatus: r.syncStatus,
          };

          itemsBySaleId[sId].push(newItem);
        }

        for (const sale of sales) {
          sale.items = itemsBySaleId[sale.id] || [];
        }
      } catch (itemsErr) {
        console.warn('Failed to load items in getAll():', itemsErr);
      }

      // Memory deduplication by invoiceNumber/reference
      const seen = new Set<string>();
      const uniqueSales: Sale[] = [];
      for (const s of sales) {
        const key = (s.invoiceNumber || s.reference || String(s.id)).trim();
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        uniqueSales.push(s);
      }

      return uniqueSales;
    } catch (error) {
      console.error('Failed to get all sales:', error);
      return [];
    }
  }

  private requestSync(): void {
    void import('../sync/SyncEngine').then(({ syncEngine }) => syncEngine.syncNow());
  }

  /** The sale in the shape the sales API expects (POST and PUT). */
  private async toApiPayload(entity: Sale) {
    const items = entity.items || (await this.getItemsForSale(entity.id));
    let customerId: number | null = null;
    if (entity.customerId) {
      const numId = Number(entity.customerId);
      if (numId > 0 && numId < 1000000000000) {
        customerId = numId;
      } else {
        // Temporary (offline) customer id. Use the server id recorded for that exact local
        // customer row. Never match by name and never fall back to walk-in: a credit sale posted
        // without its customer loses the due (audit MOB-02). If the customer is not on the
        // server yet, fail so the outbox retries after the customer has synced (and been rebased).
        const custRes = await db.execute(`SELECT id, backendId FROM customers WHERE id = ? LIMIT 1`, [numId]);
        const rows = Array.isArray(custRes.rows) ? custRes.rows : [];
        const serverCustomerId = rows.length > 0 ? Number(rows[0].backendId || 0) : 0;
        if (serverCustomerId > 0 && serverCustomerId < 1000000000000) {
          customerId = serverCustomerId;
          await db.execute(`UPDATE sales SET customerId = ? WHERE id = ?`, [customerId, entity.id]);
        } else {
          throw new Error(
            `Sale ${entity.invoiceNumber || entity.id}: customer ${entity.customerName || numId} is not synced yet; will retry`,
          );
        }
      }
    }
    if (items.some((it) => isLocalId(it.productId))) {
      throw new Error(`Sale ${entity.invoiceNumber || entity.id}: a new product in it is not on the server yet; will retry`);
    }
    const effDate = getLocalDateString(entity.date);
    // Use the warehouse/branch/payment method chosen for the sale when the entity carries them.
    // When unknown, omit the ids so the server applies its default instead of forcing id 1.
    const entityBranchId = Number((entity as any).branchId);
    return {
      branchId: entityBranchId > 0 ? entityBranchId : undefined,
      warehouseId: warehouseRef(entity.warehouseId),
      isInterState: Boolean(entity.isInterState),
      quotationId: serverIdOf(entity.quotationId, 'quotation'),
      // Stable idempotency key: a retried sync can never create the same sale twice
      clientRequestId: `sale:${entity.invoiceNumber || entity.reference || entity.id}:${entity.id}`,
      customerId,
      invoiceNumber: entity.invoiceNumber || entity.reference || `INV-${entity.id}`,
      // Keep the time of the sale when it was created on the same day (audit MOB-08)
      saleDate: (() => {
        const created = (entity as any).createdAt ? new Date((entity as any).createdAt) : null;
        return created && !isNaN(created.getTime()) && getLocalDateString(created.toISOString()) === effDate
          ? created.toISOString()
          : `${effDate}T12:00:00.000Z`;
      })(),
      status: entity.status || 'Completed',
      subTotal: Number(entity.subtotal || 0),
      taxTotal: Number((entity.orderTax || 0) + (entity.gst || 0)),
      discountTotal: Number(entity.discount || 0),
      shipping: Number(entity.shipping || 0),
      grandTotal: Number(entity.total || 0),
      // Cash taken with this bill. The server works out the advance and what the bill still owes.
      cashReceived: cashOnBill(entity),
      paymentAmount: money(cashOnBill(entity) + advanceOnBill(entity)),
      paymentMethod: String((entity as any).paymentMethod || 'CASH').toUpperCase(),
      paid: money(cashOnBill(entity) + advanceOnBill(entity)),
      due: Number(entity.due || 0),
      previousDue: Number(entity.previousDue || 0),
      advancePayment: Number(entity.advancePayment || 0),
      showPreviousBalance: Boolean(entity.showPreviousBalance),
      balanceAdjustment: (entity as any).balanceAdjustment !== undefined ? Number((entity as any).balanceAdjustment) : undefined,
      notes: entity.notes || undefined,
      paymentStatus: entity.paymentStatus || 'Unpaid',
      items: items.map((it) => ({
        productId: Number(it.productId),
        quantity: Number(it.quantity),
        unitPrice: Number(it.unitPrice),
        discount: Number(it.discount || 0),
        taxAmount: Number(it.taxAmount || 0),
        total: Number(it.total),
        unit: it.unitType === 'sub' ? (it.subUnit || it.subUnitName || it.unit) : (it.unit || it.baseUnitName),
        unitType: it.unitType,
        conversionRate: Number(it.conversionRate || 1),
      })),
    };
  }

  /** How the server finds this bill: by its id. Two bills can have the same number. */
  private async serverRef(entity: Sale): Promise<string | number> {
    if (!isLocalId(entity.id)) return entity.id;
    if (await outboxRepo.getCreate(this.tableName, entity.id)) {
      throw new Error(`Sale ${entity.invoiceNumber || entity.id} is not on the server yet; will retry`);
    }
    // Row of an older app version, saved without the id of the server
    return encodeURIComponent(String(entity.invoiceNumber || entity.reference || entity.id));
  }

  protected async syncWithApi(entity: Sale, operation: 'insert' | 'update' | 'delete'): Promise<void> {
    try {
      if (operation === 'delete') {
        if (/^\d+$/.test(String(entity.id)) && entity.id > 0) {
          await apiClient.delete(API_ENDPOINTS.SALES.BY_ID(entity.id));
        }
        return;
      }

      const apiPayload = await this.toApiPayload(entity);
      const customerId = apiPayload.customerId;

      let response: any;
      if (operation === 'update') {
        response = await apiClient.put(API_ENDPOINTS.SALES.BY_ID(await this.serverRef(entity)), apiPayload);
      } else {
        response = await apiClient.post(API_ENDPOINTS.SALES.BASE, apiPayload);
      }

      if (response && response.status >= 200 && response.status < 300) {
        const body = response?.data?.data || response?.data || {};
        const returnedId = Number(body.id || body._id);
        if (returnedId && returnedId !== entity.id && Number(entity.id) > 1000000000000) {
          // The list can have loaded the same bill in between
          await db.execute(`DELETE FROM sale_items WHERE saleId = ?`, [returnedId]);
          await db.execute(`DELETE FROM sales WHERE id = ?`, [returnedId]);
          await db.execute(`UPDATE sales SET id = ?, syncStatus = 'synced' WHERE id = ?`, [returnedId, entity.id]);
          await db.execute(`UPDATE sale_items SET saleId = ?, syncStatus = 'synced' WHERE saleId = ?`, [returnedId, entity.id]);
          // Returns recorded against the offline sale now point at its server id
          await db.execute(`UPDATE sale_returns SET saleId = ? WHERE saleId = ?`, [returnedId, entity.id]);
          await outboxRepo.rebaseEntity(this.tableName, entity.id, returnedId, returnedId);
        } else {
          await db.execute(`UPDATE sales SET syncStatus = 'synced' WHERE id = ?`, [entity.id]);
          await db.execute(`UPDATE sale_items SET syncStatus = 'synced' WHERE saleId = ?`, [entity.id]);
        }

        warnAboutShortages(entity, body.stockShortages);

        if (body.customer) {
          await setPartyBalanceFromServer(
            'customer',
            body.customer.id || customerId,
            body.customer.outstandingBalance,
            { entityType: this.tableName, entityId: returnedId || entity.id },
          ).catch(() => undefined);
        }
      }
    } catch (error) {
      console.error(`Failed to sync sale ${entity.id} with API:`, error);
      throw error;
    }
  }

  async syncOutboxItem(item: OutboxItem): Promise<void> {
    if (item.operation !== 'DELETE' && (await tombstoneRepo.isDeleted(this.tableName, item.entityId))) {
      return;
    }
    if (item.operation === 'DELETE') {
      if (/^\d+$/.test(String(item.entityId)) && item.entityId > 0) {
        try {
          await apiClient.delete(API_ENDPOINTS.SALES.BY_ID(item.entityId));
        } catch (e: any) {
          // Keep the delete queued unless the sale is already gone on the server (audit MOB-05)
          if (Number(e?.response?.status) !== 404) throw e;
          console.warn('Sale already deleted on API:', e);
        }
      }
      return;
    }

    let payloadData: { sale: Sale; items: SaleItem[] } | null = null;
    if (item.payload) {
      try {
        payloadData = JSON.parse(item.payload);
      } catch {}
    }

    const sale = payloadData?.sale || (await this.getById(item.entityId));
    if (!sale) return;
    const items = payloadData?.items || (await this.getItemsForSale(sale.id));
    sale.items = items;

    if (item.operation === 'UPDATE') {
      // The bill can have got its server id after this edit was queued
      sale.id = item.entityId;
      await this.syncWithApi(sale, 'update');
    } else {
      await this.syncWithApi(sale, 'insert');
    }
  }

  private extractList(data: any): any[] {
    if (Array.isArray(data)) return data;
    if (!data || typeof data !== 'object') return [];
    for (const key of ['data', 'items', 'results', 'rows', 'records']) {
      if (data[key]) {
        const found = this.extractList(data[key]);
        if (found.length) return found;
      }
    }
    for (const val of Object.values(data)) {
      if (Array.isArray(val)) return val;
    }
    return [];
  }

  private normalizeApiSale(s: any, existingSale?: Sale | null): { sale: Sale; items: SaleItem[] } {
    const saleId = Number(s.id);
    const total = Number(s.grandTotal ?? s.total ?? 0);
    const paid = Number(s.paid ?? existingSale?.paid ?? 0);
    const due = Number(s.due ?? Math.max(0, total - paid));
    let paymentStatus = s.paymentStatus || existingSale?.paymentStatus;
    if (!paymentStatus) {
      if (paid >= total && total > 0) paymentStatus = 'Paid';
      else if (paid > 0) paymentStatus = 'Partial';
      else paymentStatus = 'Unpaid';
    }

    const dateStr = s.saleDate
      ? getLocalDateString(s.saleDate)
      : s.date
      ? getLocalDateString(s.date)
      : (s.createdAt ? getLocalDateString(s.createdAt) : getLocalDateString());

    // The server's figures win, also when they are 0
    const prevDue = Number(s.previousDue ?? s.previous_due ?? existingSale?.previousDue ?? 0);
    const advPay = Number(s.advancePayment ?? s.advance_payment ?? existingSale?.advancePayment ?? 0);

    const showPrev = s.showPreviousBalance !== undefined
      ? Boolean(s.showPreviousBalance)
      : (s.show_previous_balance !== undefined
        ? Boolean(s.show_previous_balance)
        : Boolean(existingSale?.showPreviousBalance || (prevDue > 0 || advPay > 0)));

    const shippingVal = Number(s.shipping ?? existingSale?.shipping ?? 0);

    // The server stores one tax total: split it into the tax of the lines and the order tax, so
    // opening the bill for editing does not count the tax of the lines twice
    const taxTotal = Number(s.taxTotal ?? s.orderTax ?? 0);
    const itemsTax = Array.isArray(s.items)
      ? money(s.items.reduce((sum: number, it: any) => sum + Number(it.taxAmount || 0), 0))
      : 0;

    const sale: Sale = {
      id: saleId,
      invoiceNumber: String(s.invoiceNumber || `INV-${saleId}`),
      reference: s.reference ? String(s.reference) : String(s.invoiceNumber || `INV-${saleId}`),
      customerId: Number(s.customerId || s.customer?.id || 0),
      customerName: s.customer?.name || s.customerName || 'Walk-in Customer',
      supplierId: s.supplierId ? Number(s.supplierId) : undefined,
      supplierName: s.supplier?.name || s.supplierName,
      date: dateStr,
      subtotal: Number(s.subTotal ?? s.subtotal ?? 0),
      discount: Number(s.discountTotal ?? s.discount ?? 0),
      orderTax: Math.max(0, money(taxTotal - itemsTax)),
      shipping: shippingVal,
      gst: itemsTax,
      total,
      paid,
      due,
      status: (s.status === 'COMPLETED' ? 'Completed' : s.status || 'Completed') as any,
      paymentStatus: paymentStatus as any,
      biller: s.biller || existingSale?.biller || 'Admin',
      notes: s.notes || existingSale?.notes,
      previousDue: prevDue,
      advancePayment: advPay,
      showPreviousBalance: showPrev,
      cashReceived: s.cashReceived !== undefined && s.cashReceived !== null ? Number(s.cashReceived) : undefined,
      isInterState: Boolean(s.isInterState ?? existingSale?.isInterState),
      warehouseId: Number(s.warehouseId) || undefined,
      billAt: s.saleDate ? String(s.saleDate) : existingSale?.billAt,
      createdAt: s.createdAt ? String(s.createdAt) : (existingSale?.createdAt || new Date().toISOString()),
      updatedAt: s.updatedAt ? String(s.updatedAt) : new Date().toISOString(),
      syncStatus: 'synced',
    };

    const items: SaleItem[] = [];
    if (Array.isArray(s.items)) {
      for (const it of s.items) {
        const itemId = Number(it.id || nextLocalId());
        const conversionRate = Number(it.conversionRate || it.productUnit?.conversionFactor || 1);
        const existingItem =
          existingSale?.items?.find((x) => x.id && it.id && Number(x.id) === Number(it.id)) ||
          existingSale?.items?.find((x) => x.productId === Number(it.productId));
        const unitPrice = Number(it.unitPrice || 0);
        const quantity = Number(it.quantity || 1);
        const discount = Number(it.discount || 0);
        const taxAmount = Number(it.taxAmount || 0);
        const itemTotal = Number(it.total || quantity * unitPrice - discount + taxAmount);
        const productName = it.product?.name || it.productName || undefined;

        const rawBrand =
          it.brandName ||
          (typeof it.brand === 'string' ? it.brand : it.brand?.name) ||
          it.product?.brandName ||
          (typeof it.product?.brand === 'string' ? it.product?.brand : it.product?.brand?.name) ||
          existingItem?.brandName ||
          existingItem?.brand;
        const brand = rawBrand && String(rawBrand).trim() !== 'N/A' ? String(rawBrand).trim() : undefined;

        const rawSubUnit =
          it.subUnitName ||
          (typeof it.subUnit === 'string' ? it.subUnit : it.subUnit?.name) ||
          it.sub_unit ||
          it.product?.subUnitName ||
          (typeof it.product?.subUnit === 'string' ? it.product?.subUnit : it.product?.subUnit?.name) ||
          it.product?.subunit?.name ||
          it.productUnit?.name ||
          it.productUnit?.unit?.name ||
          existingItem?.subUnitName ||
          existingItem?.subUnit;
        const subUnit = rawSubUnit && String(rawSubUnit).trim() !== 'N/A' ? String(rawSubUnit).trim() : undefined;

        const baseUnitName = (typeof it.baseUnitName === 'string' && it.baseUnitName) ? it.baseUnitName : (existingItem?.baseUnitName || it.product?.baseUnitName || it.product?.baseUnit?.name || undefined);
        let effectiveUnitType: 'base' | 'sub' | undefined = (it.unitType === 'base' || it.unitType === 'sub') ? it.unitType : (existingItem?.unitType === 'base' || existingItem?.unitType === 'sub' ? existingItem.unitType : undefined);
        let unit: string | undefined = (typeof it.unit === 'string' && it.unit) ? it.unit : (existingItem?.unit || undefined);

        if (!effectiveUnitType) {
          if (unit && subUnit && unit.trim().toLowerCase() === subUnit.trim().toLowerCase()) {
            effectiveUnitType = 'sub';
          } else if (unit && baseUnitName && unit.trim().toLowerCase() === baseUnitName.trim().toLowerCase()) {
            effectiveUnitType = 'base';
          } else if (conversionRate > 1 && subUnit) {
            try {
              const prodList = useProductStore.getState().products || [];
              const matchedProd = prodList.find((p: any) => p.id === Number(it.productId));
              const baseRef = Number(matchedProd?.wholesalePrice || matchedProd?.retailPrice || matchedProd?.price || it.product?.wholesalePrice || it.product?.retailPrice || it.product?.price || 0);
              const subRef = conversionRate > 0 ? baseRef / conversionRate : baseRef;
              if (baseRef > 0 && Math.abs(unitPrice - subRef) < Math.abs(unitPrice - baseRef)) {
                effectiveUnitType = 'sub';
              } else {
                effectiveUnitType = 'base';
              }
            } catch {
              effectiveUnitType = 'base';
            }
          } else {
            effectiveUnitType = 'base';
          }
        }

        if (!unit) {
          unit = effectiveUnitType === 'sub' ? (subUnit || 'Pcs') : (baseUnitName || 'Unit');
        }
        const unitType = effectiveUnitType;

        items.push({
          id: itemId,
          saleId,
          productId: Number(it.productId),
          productName,
          quantity,
          unitPrice,
          discount,
          // The server keeps the tax amount of a line, not its rate
          gst: Number(
            it.gst ||
              (taxAmount > 0 && quantity * unitPrice - discount > 0
                ? ((taxAmount / (quantity * unitPrice - discount)) * 100).toFixed(2)
                : 0),
          ),
          taxAmount,
          unitCost: Number(it.unitCost || 0),
          ...costOfLine(it, quantity, unitPrice),
          hsn: it.product?.hsnCode || existingItem?.hsn || undefined,
          unit,
          unitType,
          baseUnitName,
          conversionRate,
          brand,
          brandName: brand,
          subUnit,
          subUnitName: subUnit,
          total: itemTotal,
          createdAt: it.createdAt ? String(it.createdAt) : sale.createdAt,
          updatedAt: it.updatedAt ? String(it.updatedAt) : sale.updatedAt,
          syncStatus: 'synced',
        });
      }
    }

    return { sale, items };
  }

  public async fetchFromApi(): Promise<Sale[]> {
    try {
      const response = await apiClient.get<any>(API_ENDPOINTS.SALES.BASE);
      const rawList = this.extractList(response.data);
      if (!Array.isArray(rawList)) return await this.getAll();

      for (const raw of rawList) {
        if (!raw.id) continue;
        const rawId = Number(raw.id);
        if (await tombstoneRepo.isDeleted(this.tableName, rawId)) {
          continue;
        }

        // Check if existing locally by server ID first
        let existing = await super.getById(rawId);

        // If not found by server ID, check if a local row exists with the same invoiceNumber or reference
        if (!existing && (raw.invoiceNumber || raw.reference)) {
          const matchRes = await db.execute(
            `SELECT id FROM sales WHERE invoiceNumber = ? OR (reference IS NOT NULL AND reference = ?)`,
            [raw.invoiceNumber, raw.invoiceNumber]
          );
          let matchedRows: any[] = [];
          if (matchRes.rows && Array.isArray(matchRes.rows)) matchedRows = matchRes.rows;
          else if (matchRes.rows && typeof matchRes.rows === 'object' && '_array' in matchRes.rows) matchedRows = (matchRes.rows as any)._array;

          for (const m of matchedRows) {
            const oldId = Number(m.id);
            // Another bill can have the same number. Only an old row without the id of the server is this bill;
            // one that still waits to be sent gets its id when it arrives.
            if (!isLocalId(oldId) || (await outboxRepo.getCreate(this.tableName, oldId))) continue;
            if (oldId && oldId !== rawId) {
              const oldSale = await super.getById(oldId);
              if (oldSale && !existing) existing = oldSale;
              // Rebase sale_items to rawId instead of deleting them
              await db.execute(`UPDATE sale_items SET saleId = ?, syncStatus = 'synced' WHERE saleId = ?`, [rawId, oldId]);
              await db.execute(`DELETE FROM sales WHERE id = ?`, [oldId]);
              await outboxRepo.removeForEntity(this.tableName, oldId);
            }
          }
        }

        const { sale, items } = this.normalizeApiSale(raw, existing);

        if (existing) {
          if (existing.syncStatus === 'synced') {
            await super.update(sale, false);
          }
        } else {
          await super.insert(sale, false);
        }

        if (items.length > 0 && (!existing || existing.syncStatus === 'synced')) {
          await db.execute(
            'DELETE FROM sale_items WHERE saleId = ?',
            [sale.id]
          );

          for (const it of items) {
            await db.execute(
              `INSERT OR REPLACE INTO sale_items (
                id, saleId, productId, productName, quantity, unitPrice, discount, gst, taxAmount, unitCost, costAmount, costEstimated, unit, unitType, conversionRate, brandName, subUnitName, total, createdAt, updatedAt, syncStatus
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                it.id,
                it.saleId,
                it.productId,
                it.productName || null,
                it.quantity,
                it.unitPrice,
                it.discount,
                it.gst,
                it.taxAmount,
                it.unitCost || 0,
                it.costAmount ?? null,
                it.costEstimated ? 1 : 0,
                it.unit || null,
                it.unitType || 'base',
                it.conversionRate || 1,
                it.brandName || it.brand || null,
                it.subUnitName || it.subUnit || null,
                it.total,
                it.createdAt,
                it.updatedAt,
                'synced',
              ]
            );
          }
        }
      }

      // Cleanup local records deleted from server
      const serverIds = rawList.map((x: any) => Number(x.id)).filter((id: number) => !isNaN(id) && id > 0);
      if (serverIds.length > 0) {
        const placeholders = serverIds.map(() => '?').join(',');
        await db.execute(
          `DELETE FROM sale_items WHERE saleId IN (SELECT id FROM sales WHERE syncStatus = 'synced' AND id NOT IN (${placeholders}))`,
          serverIds
        );
        await db.execute(
          `DELETE FROM sales WHERE syncStatus = 'synced' AND id NOT IN (${placeholders})`,
          serverIds
        );
      }

      return await this.getAll();
    } catch (error) {
      console.warn('[SaleRepository] fetchFromApi error (offline):', error);
      return await this.getAll();
    }
  }

  public async fetchByIdFromApi(id: number | string): Promise<Sale | null> {
    try {
      const serverId = await idOnServer(API_ENDPOINTS.SALES.BASE, id);
      if (!serverId) return null;
      const response = await apiClient.get<any>(API_ENDPOINTS.SALES.BY_ID(serverId));
      const raw = response.data?.data || response.data;
      if (!raw || !raw.id) {
        if (/^\d+$/.test(String(id))) return await this.getById(Number(id));
        return null;
      }

      const numericId = Number(raw.id);
      const existing = await super.getById(numericId);
      if (existing) {
        existing.items = await this.getItemsForSale(numericId);
      }
      const { sale, items } = this.normalizeApiSale(raw, existing);
      if (!existing || existing.syncStatus === 'synced') {
        if (existing) {
          await super.update(sale, false);
        } else {
          await super.insert(sale, false);
        }

        if (items.length > 0) {
          await db.execute(
            'DELETE FROM sale_items WHERE saleId = ?',
            [sale.id]
          );

          for (const it of items) {
            await db.execute(
              `INSERT OR REPLACE INTO sale_items (
                id, saleId, productId, productName, quantity, unitPrice, discount, gst, taxAmount, unitCost, costAmount, costEstimated, unit, unitType, conversionRate, brandName, subUnitName, total, createdAt, updatedAt, syncStatus
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                it.id,
                it.saleId,
                it.productId,
                it.productName || null,
                it.quantity,
                it.unitPrice,
                it.discount,
                it.gst,
                it.taxAmount,
                it.unitCost || 0,
                it.costAmount ?? null,
                it.costEstimated ? 1 : 0,
                it.unit || null,
                it.unitType || 'base',
                it.conversionRate || 1,
                it.brandName || it.brand || null,
                it.subUnitName || it.subUnit || null,
                it.total,
                it.createdAt,
                it.updatedAt,
                'synced',
              ]
            );
          }
        }
      }
      return { ...sale, items: items.length > 0 ? items : (existing?.items || []) };
    } catch (e) {
      console.warn(`[SaleRepository] fetchByIdFromApi(${id}) error:`, e);
      if (/^\d+$/.test(String(id))) return await this.getById(Number(id));
      return null;
    }
  }

  public async createSaleWithItems(
    saleData: Omit<Sale, 'id' | 'createdAt' | 'updatedAt' | 'syncStatus'>,
    items: Array<Omit<SaleItem, 'id' | 'saleId' | 'createdAt' | 'updatedAt' | 'syncStatus'>>
  ): Promise<Sale> {
    await assertYearOpen(saleData.date);
    const now = new Date().toISOString();
    const saleId = nextLocalId();

    // Same split as the server: advance shown on the bill, cash taken with it, and what is left
    const cash = cashOnBill(saleData);
    const advance = advanceOnBill(saleData);
    const sale: Sale = {
      ...saleData,
      isInterState: saleData.isInterState ?? (await isInterStateBill('customer', saleData.customerId)),
      ...billState(saleData.total, cash + advance),
      cashReceived: cash,
      id: saleId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending_insert'
    };

    // Insert sale into local database
    await this.insert(sale, false);

    const fullItems: SaleItem[] = [];
    // Insert items & deduct product stock
    for (const item of items) {
      const itemId = nextLocalId();
      const conversionRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : 1;
      const unitType = item.unitType || 'base';

      const fullItem: SaleItem = {
        ...item,
        id: itemId,
        saleId,
        brand: item.brand || item.brandName || undefined,
        brandName: item.brandName || item.brand || undefined,
        subUnit: item.subUnit || item.subUnitName || undefined,
        subUnitName: item.subUnitName || item.subUnit || undefined,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending_insert',
      };
      fullItems.push(fullItem);

      await db.execute(
        `INSERT INTO sale_items (
          id, saleId, productId, productName, quantity, unitPrice, discount, gst, taxAmount, unitCost, unit, unitType, conversionRate, brandName, subUnitName, total, createdAt, updatedAt, syncStatus
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          saleId,
          item.productId,
          item.productName || null,
          item.quantity,
          item.unitPrice,
          item.discount,
          item.gst,
          item.taxAmount,
          item.unitCost || 0,
          item.unit || null,
          unitType,
          conversionRate,
          item.brandName || item.brand || null,
          item.subUnitName || item.subUnit || null,
          item.total,
          now,
          now,
          'pending_insert'
        ]
      );

      // If status is Completed, deduct from product stock (in base unit)
      if (sale.status === 'Completed') {
        const deductedBaseQty = unitType === 'sub' ? Number(item.quantity) / conversionRate : Number(item.quantity);
        try {
          await db.execute(
            `UPDATE products SET stockQuantity = stockQuantity - ? WHERE id = ?`,
            [deductedBaseQty, item.productId]
          );
          await changeWarehouseStock(item.productId, -deductedBaseQty, sale.warehouseId);
        } catch (stockErr) {
          console.error(`Failed to deduct stock for product ${item.productId}:`, stockErr);
        }
      }
    }

    // This bill changes the customer's balance by its own total and cash only
    const adjDelta = sale.showPreviousBalance ? Number((saleData as any).balanceAdjustment || 0) : 0;
    if (sale.customerId) {
      try {
        await changePartyBalance('customer', sale.customerId, billImpact(sale) + adjDelta);
        await payOpenBills('customer', sale.customerId, cash + advance - sale.paid, saleId);
      } catch (custErr) {
        console.warn('Failed to update customer balance on sale creation:', custErr);
      }
    }

    // Only cash is a payment; an advance was recorded when it was received
    const freshCashPaid = cash;
    if (freshCashPaid > 0) {
      try {
        const invNum = sale.invoiceNumber || sale.reference;
        const existingRes = await db.execute(
          `SELECT id FROM payments WHERE reference = ? AND customerId IS ? AND type = 'receive' AND method != 'adjustment' LIMIT 1`,
          [invNum, Number(sale.customerId) || null]
        );
        let existingRows: any[] = [];
        if (existingRes.rows && Array.isArray(existingRes.rows)) existingRows = existingRes.rows;
        else if (existingRes.rows && typeof existingRes.rows === 'object' && '_array' in existingRes.rows) existingRows = (existingRes.rows as any)._array;

        if (existingRows.length > 0) {
          await db.execute(
            `UPDATE payments SET amount = ?, customerId = ?, updatedAt = ?, syncStatus = 'pending_update' WHERE id = ?`,
            [freshCashPaid, sale.customerId ? Number(sale.customerId) : null, now, existingRows[0].id]
          );
        } else {
          const paymentId = nextLocalId();
          await db.execute(
            `INSERT INTO payments (id, backendId, amount, method, type, reference, notes, customerId, paidAt, createdAt, updatedAt, syncStatus)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              paymentId,
              null,
              freshCashPaid,
              String(sale.paymentMethod || 'cash').toLowerCase(),
              'receive',
              invNum,
              `Payment for Invoice ${invNum}`,
              sale.customerId ? Number(sale.customerId) : null,
              billMoneyDate(sale.date),
              now,
              now,
              'pending_insert'
            ]
          );
        }
      } catch (payErr) {
        console.warn('Failed to insert payment for sale:', payErr);
      }
    }

    // Record explicit balance adjustment payment if manual previous due was adjusted
    if (sale.customerId && Math.abs(adjDelta) > 0.001) {
      try {
        const invNum = sale.invoiceNumber || sale.reference || `SL-${saleId}`;
        const adjPaymentId = nextLocalId();
        const adjAmount = Math.abs(adjDelta);
        const adjType = adjDelta > 0 ? 'pay' : 'receive';
        await db.execute(
          `INSERT INTO payments (id, backendId, amount, method, type, reference, notes, customerId, createdAt, updatedAt, syncStatus)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            adjPaymentId,
            null,
            adjAmount,
            'adjustment',
            adjType,
            invNum,
            `Mutual balance adjustment (${adjDelta > 0 ? '+' : '-'}₹${adjAmount.toFixed(2)}) on ${invNum}`,
            Number(sale.customerId),
            now,
            now,
            'pending_insert'
          ]
        );
      } catch (adjErr) {
        console.warn('Failed to insert adjustment payment for sale:', adjErr);
      }
    }

    // Always queue in outbox for reliable auto-sync
    await outboxRepo.add(this.tableName, saleId, 'CREATE', { sale, items: fullItems });
    if (sale.quotationId) {
      await db.execute(`UPDATE quotations SET saleId = ?, status = 'Accepted' WHERE id = ?`, [saleId, sale.quotationId]);
    }
    this.requestSync();

    return { ...sale, items: fullItems };
  }

  public async updateSaleWithItems(
    saleId: number,
    saleData: Partial<Sale>,
    newItems: Array<Omit<SaleItem, 'id' | 'saleId' | 'createdAt' | 'updatedAt' | 'syncStatus'>>
  ): Promise<Sale> {
    const now = new Date().toISOString();
    const existingSale =
      (await this.getById(saleId)) ||
      (await this.getAll()).find(
        (s) =>
          s.id === saleId ||
          String(s.id) === String(saleId) ||
          (saleData.invoiceNumber && s.invoiceNumber === saleData.invoiceNumber)
      );
    await assertYearOpen(isPosted(existingSale?.status) ? existingSale?.date : null, saleData.date);

    let oldItems = await this.getItemsForSale(saleId);
    if ((!oldItems || oldItems.length === 0) && existingSale?.items && existingSale.items.length > 0) {
      oldItems = existingSale.items;
    }

    // 1. Stock Adjustment:
    // Step A: Reverse old items stock (add back what previous sale deducted)
    const oldStatus = String(existingSale?.status || '').toUpperCase();
    const isOldCompleted = !existingSale || oldStatus === 'COMPLETED' || oldStatus === 'RECEIVED';
    if (isOldCompleted && oldItems && oldItems.length > 0) {
      for (const oldItem of oldItems) {
        if (!oldItem.productId) continue;
        const conversionRate =
          oldItem.conversionRate && Number(oldItem.conversionRate) > 0 ? Number(oldItem.conversionRate) : 1;
        const unitType = oldItem.unitType || 'base';
        const baseQty = unitType === 'sub' ? Number(oldItem.quantity) / conversionRate : Number(oldItem.quantity);
        try {
          await db.execute(
            `UPDATE products SET stockQuantity = stockQuantity + ?, updatedAt = ? WHERE id = ?`,
            [baseQty, now, oldItem.productId]
          );
          await changeWarehouseStock(oldItem.productId, baseQty, existingSale?.warehouseId);
        } catch (e) {
          console.warn('Stock reverse err:', e);
        }
      }
    }

    // Step B: Deduct new items stock (deduct what is now sold)
    const newStatus = String(saleData.status || existingSale?.status || 'Completed').toUpperCase();
    const isNewCompleted = newStatus === 'COMPLETED' || newStatus === 'RECEIVED';
    if (isNewCompleted && newItems && newItems.length > 0) {
      for (const newItem of newItems) {
        if (!newItem.productId) continue;
        const conversionRate =
          newItem.conversionRate && Number(newItem.conversionRate) > 0 ? Number(newItem.conversionRate) : 1;
        const unitType = newItem.unitType || 'base';
        const baseQty = unitType === 'sub' ? Number(newItem.quantity) / conversionRate : Number(newItem.quantity);
        try {
          await db.execute(
            `UPDATE products SET stockQuantity = stockQuantity - ?, updatedAt = ? WHERE id = ?`,
            [baseQty, now, newItem.productId]
          );
          await changeWarehouseStock(newItem.productId, -baseQty, saleData.warehouseId ?? existingSale?.warehouseId);
        } catch (e) {
          console.warn('Stock deduct err:', e);
        }
      }
    }

    // 2. Update sale row in SQLite
    const merged = { ...existingSale!, ...saleData };
    const cash = cashOnBill(
      saleData.cashReceived === undefined && saleData.paid !== undefined
        ? { ...merged, cashReceived: undefined }
        : merged,
    );
    // Later receipts for this bill stay on it
    const otherReceipts = existingSale
      ? Math.max(
          0,
          money(
            Number(existingSale.paid || 0) -
              Math.min(Number(existingSale.total || 0), cashOnBill(existingSale) + advanceOnBill(existingSale)),
          ),
        )
      : 0;
    // The GST of a bill stays as it was printed, unless the bill goes to another customer
    if (saleData.customerId !== undefined && Number(saleData.customerId || 0) !== Number(existingSale?.customerId || 0)) {
      merged.isInterState = await isInterStateBill('customer', saleData.customerId);
    }
    // The time belongs to the old date
    if (saleData.date && saleData.date !== existingSale?.date) merged.billAt = undefined;
    const updatedSale: Sale = {
      ...merged,
      ...billState(merged.total, cash + advanceOnBill(merged) + otherReceipts),
      cashReceived: cash,
      id: saleId,
      updatedAt: now,
      syncStatus: 'pending_update',
    };
    await this.update(updatedSale, false);

    // 3. The customer's balance moves by the difference to the bill as it was before
    const shown = (s: Partial<Sale> | null | undefined) =>
      s?.showPreviousBalance ? Number(s.previousDue || 0) - Number(s.advancePayment || 0) : 0;
    const oldCustomerId = Number(existingSale?.customerId || 0);
    const newCustomerId = Number(updatedSale.customerId || 0);
    const correction = Number((saleData as any).balanceAdjustment || 0);
    try {
      if (oldCustomerId === newCustomerId) {
        const adjusted = Math.abs(correction) > 0.001 ? shown(updatedSale) - shown(existingSale) : 0;
        await changePartyBalance(
          'customer',
          newCustomerId,
          billImpact(updatedSale) - (existingSale ? billImpact(existingSale) : 0) + adjusted,
        );
      } else {
        if (existingSale) await changePartyBalance('customer', oldCustomerId, -billImpact(existingSale));
        await changePartyBalance('customer', newCustomerId, billImpact(updatedSale) + correction);
      }
    } catch (e) {
      console.warn('Customer balance update err:', e);
    }

    // 4. Replace sale items in SQLite
    await db.execute('DELETE FROM sale_items WHERE saleId = ?', [saleId]);
    const fullItems: SaleItem[] = [];
    for (const item of newItems) {
      const itemId = nextLocalId();
      const conversionRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : 1;
      const unitType = item.unitType || 'base';
      const fullItem: SaleItem = {
        ...item,
        id: itemId,
        saleId,
        brand: item.brand || item.brandName || undefined,
        brandName: item.brandName || item.brand || undefined,
        subUnit: item.subUnit || item.subUnitName || undefined,
        subUnitName: item.subUnitName || item.subUnit || undefined,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending_insert',
      };
      fullItems.push(fullItem);

      await db.execute(
        `INSERT INTO sale_items (
          id, saleId, productId, productName, quantity, unitPrice, discount, gst, taxAmount, unitCost, unit, unitType, conversionRate, brandName, subUnitName, total, createdAt, updatedAt, syncStatus
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          saleId,
          item.productId,
          item.productName || null,
          item.quantity,
          item.unitPrice,
          item.discount || 0,
          item.gst || 0,
          item.taxAmount || 0,
          item.unitCost || 0,
          item.unit || null,
          unitType,
          conversionRate,
          item.brandName || item.brand || null,
          item.subUnitName || item.subUnit || null,
          item.total,
          now,
          now,
          'pending_insert'
        ]
      );
    }

    // 5. The payment of the bill is the cash taken with it
    const invNum = updatedSale.invoiceNumber || updatedSale.reference || `SL-${saleId}`;
    if (saleData.paid !== undefined || saleData.cashReceived !== undefined) {
      try {
        // The payments of this bill follow its number and its party
        await db.execute(`UPDATE payments SET reference = ?, customerId = ? WHERE reference = ? AND customerId IS ?`, [
          updatedSale.invoiceNumber || updatedSale.reference,
          Number(updatedSale.customerId) || null,
          existingSale?.invoiceNumber || existingSale?.reference || null,
          Number(existingSale?.customerId) || null,
        ]);
        // Another bill date takes along the cash of that day
        if (existingSale?.date && getLocalDateString(existingSale.date) !== getLocalDateString(updatedSale.date)) {
          await db.execute(
            `UPDATE payments SET paidAt = ? WHERE reference = ? AND customerId IS ? AND type = 'receive' AND method != 'adjustment' AND date(COALESCE(paidAt, createdAt), 'localtime') = ?`,
            [billMoneyDate(updatedSale.date), invNum, Number(updatedSale.customerId) || null, getLocalDateString(existingSale.date)]
          );
        }
        const newPaid = cash;
        const existingRes = await db.execute(
          `SELECT id FROM payments WHERE reference = ? AND customerId IS ? AND type = 'receive' AND method != 'adjustment' LIMIT 1`,
          [invNum, Number(updatedSale.customerId) || null]
        );
        let existingRows: any[] = [];
        if (existingRes.rows && Array.isArray(existingRes.rows)) existingRows = existingRes.rows;
        else if (existingRes.rows && typeof existingRes.rows === 'object' && '_array' in existingRes.rows) existingRows = (existingRes.rows as any)._array;

        if (newPaid > 0) {
          if (existingRows.length > 0) {
            await db.execute(
              `UPDATE payments SET amount = ?, customerId = ?, updatedAt = ?, syncStatus = 'pending_update' WHERE id = ?`,
              [newPaid, updatedSale.customerId ? Number(updatedSale.customerId) : null, now, existingRows[0].id]
            );
          } else {
            const paymentId = nextLocalId();
            await db.execute(
              `INSERT INTO payments (id, backendId, amount, method, type, reference, notes, customerId, paidAt, createdAt, updatedAt, syncStatus)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                paymentId,
                null,
                newPaid,
                'cash',
                'receive',
                invNum,
                `Payment for Invoice ${invNum}`,
                updatedSale.customerId ? Number(updatedSale.customerId) : null,
                billMoneyDate(updatedSale.date),
                now,
                now,
                'pending_insert'
              ]
            );
          }
        } else if (existingRows.length > 0) {
          await db.execute(`DELETE FROM payments WHERE id = ?`, [existingRows[0].id]);
        }
      } catch (payErr) {
        console.warn('Failed to update payment for sale update:', payErr);
      }
    }

    // Record or update explicit balance adjustment payment if manual previous due was adjusted
    const adjDelta = Number((saleData as any).balanceAdjustment || 0);
    if (updatedSale.customerId) {
      try {
        const adjRes = await db.execute(
          `SELECT id FROM payments WHERE reference = ? AND customerId IS ? AND method = 'adjustment' LIMIT 1`,
          [invNum, Number(updatedSale.customerId) || null]
        );
        let adjRows: any[] = [];
        if (adjRes.rows && Array.isArray(adjRes.rows)) adjRows = adjRes.rows;
        else if (adjRes.rows && typeof adjRes.rows === 'object' && '_array' in adjRes.rows) adjRows = (adjRes.rows as any)._array;

        // An earlier correction stays; the server adds the difference to it and the next refresh shows it
        if (Boolean(updatedSale.showPreviousBalance) && Math.abs(adjDelta) > 0.001) {
          const adjAmount = Math.abs(adjDelta);
          const adjType = adjDelta > 0 ? 'pay' : 'receive';
          if (adjRows.length > 0) {
            await db.execute(`UPDATE payments SET customerId = ?, updatedAt = ? WHERE id = ?`, [
              Number(updatedSale.customerId),
              now,
              adjRows[0].id,
            ]);
          } else {
            const adjPaymentId = nextLocalId();
            await db.execute(
              `INSERT INTO payments (id, backendId, amount, method, type, reference, notes, customerId, createdAt, updatedAt, syncStatus)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                adjPaymentId,
                null,
                adjAmount,
                'adjustment',
                adjType,
                invNum,
                `Mutual balance adjustment (${adjDelta > 0 ? '+' : '-'}₹${adjAmount.toFixed(2)}) on ${invNum}`,
                Number(updatedSale.customerId),
                now,
                now,
                'pending_insert'
              ]
            );
          }
        }
      } catch (adjErr) {
        console.warn('Failed to update adjustment payment for sale update:', adjErr);
      }
    }

    // 6. Outbox & API sync. The outbox item stays IN_FLIGHT while the direct PUT runs, so the
    // SyncEngine does not send the same update at the same time (two concurrent PUTs took stock twice).
    const create = await outboxRepo.getCreate(this.tableName, saleId);
    if (create && isSurelyUnsent(create)) {
      const { quotationId } = JSON.parse(create.payload || '{}').sale || {};
      await outboxRepo.replaceCreate(create, { sale: { ...updatedSale, quotationId }, items: fullItems });
      this.requestSync();
      return { ...updatedSale, items: fullItems };
    }
    const outboxItem = await outboxRepo.add(this.tableName, saleId, 'UPDATE', { sale: updatedSale, items: fullItems });
    await outboxRepo.updateStatus(outboxItem.id, 'IN_FLIGHT');
    let sentDirectly = false;

    try {
      // Same API shape as the outbox sync. Spreading the local sale sent `subtotal`/`total`, so the
      // server checked the new items against the old `subTotal` and refused the edit (400).
      const apiPayload = await this.toApiPayload({ ...updatedSale, items: fullItems });
      const putRes = await apiClient.put(API_ENDPOINTS.SALES.BY_ID(await this.serverRef(updatedSale)), apiPayload);
      if (putRes && putRes.status >= 200 && putRes.status < 300) {
        const body = putRes?.data?.data || putRes?.data || {};
        const returnedId = Number(body.id || body._id);
        const finalId = returnedId || saleId;
        if (finalId !== saleId) {
          await db.execute(`UPDATE sales SET id = ?, syncStatus = 'synced' WHERE id = ?`, [finalId, saleId]);
          await db.execute(`UPDATE sale_items SET saleId = ?, syncStatus = 'synced' WHERE saleId = ?`, [finalId, saleId]);
          await outboxRepo.rebaseEntity(this.tableName, saleId, finalId, finalId);
          await outboxRepo.remove(outboxItem.id);
        } else {
          await db.execute(`UPDATE sales SET syncStatus = 'synced' WHERE id = ?`, [saleId]);
          await db.execute(`UPDATE sale_items SET syncStatus = 'synced' WHERE saleId = ?`, [saleId]);
          await outboxRepo.removeForEntity(this.tableName, saleId);
        }
        // The server's figures for this bill and for the customer
        const saved = this.normalizeApiSale(body, updatedSale).sale;
        if (returnedId) {
          Object.assign(updatedSale, {
            paid: saved.paid,
            due: saved.due,
            paymentStatus: saved.paymentStatus,
            cashReceived: saved.cashReceived ?? cash,
            previousDue: saved.previousDue,
            advancePayment: saved.advancePayment,
          });
          await db.execute(
            `UPDATE sales SET paid = ?, due = ?, paymentStatus = ?, cashReceived = ?, previousDue = ?, advancePayment = ? WHERE id = ?`,
            [saved.paid, saved.due, saved.paymentStatus, saved.cashReceived ?? cash, saved.previousDue, saved.advancePayment, finalId],
          );
        }
        if (body.customer) {
          await setPartyBalanceFromServer('customer', body.customer.id, body.customer.outstandingBalance);
        }
        updatedSale.id = finalId;
        updatedSale.syncStatus = 'synced';
        fullItems.forEach((fi) => {
          fi.saleId = finalId;
          fi.syncStatus = 'synced';
        });
        sentDirectly = true;
      }
    } catch (e) {
      console.warn('Direct API sale update error (will sync via outbox):', e);
    }
    if (!sentDirectly) {
      await outboxRepo.updateStatus(outboxItem.id, 'PENDING');
      this.requestSync();
    }

    return { ...updatedSale, items: fullItems };
  }

  private extractRows(results: any): any[] {
    let rawRows: any[] = [];
    if (!results) return rawRows;
    if (Array.isArray(results)) return results;
    if (results.rows && Array.isArray(results.rows)) {
      rawRows = results.rows;
    } else if (results.rows && typeof results.rows === 'object') {
      if ('_array' in results.rows && Array.isArray((results.rows as any)._array)) {
        rawRows = (results.rows as any)._array;
      } else if ('item' in results.rows && typeof (results.rows as any).length === 'number') {
        const len = (results.rows as any).length;
        for (let i = 0; i < len; i++) {
          rawRows.push((results.rows as any).item(i));
        }
      } else {
        try {
          rawRows = Array.from(results.rows as any);
        } catch {}
      }
    }
    return rawRows;
  }

  public async getCustomerPreviousBalance(
    customerId: number | string,
    customerName?: string,
    excludeSaleId?: number | string
  ): Promise<{
    outstandingBalance: number;
    salesDue: number;
    totalDue: number;
    advance: number;
    unpaidCount: number;
  }> {
    try {
      const cIdNum = Number(customerId);
      const cName = customerName ? customerName.trim() : '';

      // Skip unassigned or generic walk-in customers
      const isWalkIn = !cName || cName.toLowerCase() === 'walk-in customer' || cName.toLowerCase() === 'walk-in';
      if (isWalkIn) {
        return { outstandingBalance: 0, salesDue: 0, totalDue: 0, advance: 0, unpaidCount: 0 };
      }

      // 1. Resolve accurate customer details from local DB
      let localCustomer: any = null;
      try {
        if (cIdNum) {
          const cRes = await db.execute(
            `SELECT * FROM customers WHERE id = ? OR backendId = ? LIMIT 1`,
            [cIdNum, cIdNum]
          );
          const cRows = this.extractRows(cRes);
          if (cRows.length > 0 && cRows[0]) {
            localCustomer = cRows[0];
          }
        }
        if (!localCustomer && !cIdNum) {
          const cRes = await db.execute(
            `SELECT * FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1`,
            [cName]
          );
          const cRows = this.extractRows(cRes);
          if (cRows.length > 0 && cRows[0]) {
            localCustomer = cRows[0];
          }
        }
      } catch (err) {
        console.warn('Failed to query local customer info:', err);
      }

      const resolvedLocalId = localCustomer ? Number(localCustomer.id) : (cIdNum || undefined);
      const resolvedBackendId = localCustomer?.backendId ? Number(localCustomer.backendId) : undefined;
      const serverTargetId = resolvedBackendId || (resolvedLocalId && resolvedLocalId > 0 && resolvedLocalId < 1000000000000 ? resolvedLocalId : undefined);
      const ids = [resolvedLocalId, resolvedBackendId].filter((v): v is number => Boolean(v));

      // 2. The balance on the server is the right one, unless this device still has bills or
      // payments of the customer that were not sent yet: those are only in the local balance
      let custBal: number | null = null;
      const unsynced = await partiesWithUnsyncedMoney('customer');
      if (serverTargetId && !ids.some((v) => unsynced.has(v))) {
        try {
          const apiRes = await apiClient.get(API_ENDPOINTS.CUSTOMERS.BY_ID(serverTargetId));
          const apiCust = apiRes?.data?.data || apiRes?.data;
          if (apiCust && apiCust.outstandingBalance !== undefined && apiCust.outstandingBalance !== null) {
            custBal = Number(apiCust.outstandingBalance);
            await db.execute('UPDATE customers SET outstandingBalance = ? WHERE id = ?', [custBal, resolvedLocalId]);
          }
        } catch {}
      }
      const effectiveBal = money(custBal !== null ? custBal : localCustomer?.outstandingBalance);

      // 3. Number of open bills (information for the user)
      let unpaidCount = 0;
      if (ids.length > 0) {
        try {
          const salesRes = await db.execute(
            `SELECT id, invoiceNumber, due, status FROM sales WHERE customerId IN (${ids.map(() => '?').join(', ')}) AND due > 0`,
            ids
          );
          unpaidCount = this.extractRows(salesRes).filter(
            (s: any) =>
              isPosted(s.status) &&
              (!excludeSaleId || (String(s.id) !== String(excludeSaleId) && String(s.invoiceNumber) !== String(excludeSaleId)))
          ).length;
        } catch (err) {
          console.warn('Failed to count unpaid sales:', err);
        }
      }

      // 4. Compute effective total due and advance
      let totalDue = 0;
      let advance = 0;

      if (effectiveBal > 0) {
        totalDue = effectiveBal;
      } else if (effectiveBal < 0) {
        advance = Math.abs(effectiveBal);
      }

      return {
        outstandingBalance: effectiveBal,
        salesDue: effectiveBal,
        totalDue,
        advance,
        unpaidCount,
      };
    } catch {
      return { outstandingBalance: 0, salesDue: 0, totalDue: 0, advance: 0, unpaidCount: 0 };
    }
  }

  public override async delete(id: number, shouldSync = true): Promise<void> {
    const sale = await this.getById(id) || (await this.getAll()).find(s => s.id === id || String(s.id) === String(id));
    const items = await this.getItemsForSale(id);

    // If sync enabled, delete from server FIRST to ensure sync with server
    const create = shouldSync ? await outboxRepo.getCreate(this.tableName, id) : null;
    if (create && !isSurelyUnsent(create)) {
      throw new Error('This bill is still being sent to the server. Delete it after it is synced.');
    }
    if (shouldSync && !create) {
      try {
        await apiClient.delete(API_ENDPOINTS.SALES.BY_ID(sale ? await this.serverRef(sale) : id));
      } catch (apiErr: any) {
        // If 404, record already deleted on server, proceed with local cleanup
        const status = apiErr?.response?.status;
        if (status !== 404) {
          const errMsg = apiErr?.response?.data?.message || apiErr?.message || 'Server failed to delete sale bill';
          console.error(`Failed to delete sale ${id} from server:`, errMsg);
          throw new Error(Array.isArray(errMsg) ? errMsg.join(', ') : errMsg);
        }
      }
    }

    // Adjust stock: restore deducted items back to stock
    if (sale && (sale.status === 'Completed' || (sale.status as any) === 'COMPLETED')) {
      for (const item of items) {
        if (!item.productId) continue;
        const conversionRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : 1;
        const unitType = item.unitType || 'base';
        const baseQty = unitType === 'sub' ? Number(item.quantity) / conversionRate : Number(item.quantity);
        try {
          await db.execute(
            `UPDATE products SET stockQuantity = stockQuantity + ? WHERE id = ?`,
            [baseQty, item.productId]
          );
          await changeWarehouseStock(item.productId, baseQty, sale.warehouseId);

          // Record reversing transaction in stock_transactions
          const prodRes = await db.execute('SELECT stockQuantity, name, sku FROM products WHERE id = ?', [item.productId]);
          const pRows = this.extractRows(prodRes);
          const currStock = pRows.length > 0 ? Number(pRows[0].stockQuantity || 0) : 0;
          await db.execute(
            `INSERT INTO stock_transactions (
              productId, productName, sku, type, quantity, previousStock, newStock, reason, reference, notes, createdAt, updatedAt, syncStatus
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              item.productId,
              item.productName || pRows[0]?.name || null,
              pRows[0]?.sku || null,
              'SALE_CANCELLED',
              baseQty,
              currStock - baseQty,
              currStock,
              'Sale Bill Deletion',
              sale.invoiceNumber || String(id),
              'Restored stock on sale deletion',
              new Date().toISOString(),
              new Date().toISOString(),
              'synced'
            ]
          );
        } catch (stockErr) {
          console.warn(`Failed to restore stock for product ${item.productId}:`, stockErr);
        }
      }
    }

    // Take the bill out of the customer's balance; the server's figure replaces it when there is one
    if (sale && sale.customerId) {
      try {
        await changePartyBalance('customer', sale.customerId, -billImpact(sale));
        if (shouldSync && Number(sale.customerId) > 0) {
          const res = await apiClient.get(API_ENDPOINTS.CUSTOMERS.BY_ID(Number(sale.customerId)));
          await setPartyBalanceFromServer(
            'customer',
            sale.customerId,
            (res?.data?.data || res?.data)?.outstandingBalance,
            { entityType: this.tableName, entityId: id },
          );
        }
      } catch (custErr) {
        console.warn(`Failed to revert customer balance:`, custErr);
      }
    }

    await db.execute('DELETE FROM sale_items WHERE saleId = ?', [id]);
    await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [id]);
    await db.execute(`UPDATE quotations SET saleId = NULL, status = 'Sent' WHERE saleId = ?`, [id]);
    if (sale?.invoiceNumber || sale?.reference) {
      try {
        await db.execute(`DELETE FROM payments WHERE reference = ? AND customerId IS ?`, [
          sale.invoiceNumber || sale.reference,
          Number(sale.customerId) || null,
        ]);
      } catch {}
    }
    if (shouldSync) {
      await tombstoneRepo.add(this.tableName, id);
      await outboxRepo.removeForEntity(this.tableName, id);
    }
  }

  /** Bills the server does not have yet: waiting to be sent, or refused by it */
  public async getUnsent(search = ''): Promise<Sale[]> {
    const like = `%${search.trim()}%`;
    const res = await db.execute(
      `SELECT * FROM sales
       WHERE id IN (SELECT entityId FROM outbox WHERE entityType = 'sales' AND operation = 'CREATE')
         AND (invoiceNumber LIKE ? OR reference LIKE ? OR customerName LIKE ?)
       ORDER BY id DESC`,
      [like, like, like],
    );
    return Promise.all(
      this.extractRows(res).map(async (row) => ({ ...this.fromRow(row), items: await this.getItemsForSale(Number(row.id)) })),
    );
  }

  public async getPaginated(params: {
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<{ data: Sale[]; total: number; page: number; limit: number; totalPages: number }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.max(1, params.limit || 10);
    const offset = (page - 1) * limit;
    const search = (params.search || '').trim();

    try {
      let whereClause = '';
      const queryParams: any[] = [];
      if (search) {
        whereClause = `WHERE (invoiceNumber LIKE ? OR reference LIKE ? OR customerName LIKE ? OR status LIKE ? OR paymentStatus LIKE ? OR notes LIKE ?)`;
        const pattern = `%${search}%`;
        queryParams.push(pattern, pattern, pattern, pattern, pattern, pattern);
      }

      const countRes = await db.execute(`SELECT COUNT(*) as totalCount FROM ${this.tableName} ${whereClause}`, queryParams);
      let total = 0;
      const countRows = this.extractRows(countRes);
      if (countRows.length > 0) {
        total = Number(countRows[0].totalCount || 0);
      }

      const joinClause = `SELECT s.*, 
              c.name AS resolvedCustomerName,
              c.phone AS resolvedCustomerPhone,
              c.address AS resolvedCustomerAddress,
              c.taxId AS resolvedCustomerGstin
       FROM ${this.tableName} s
       LEFT JOIN customers c ON (s.customerId IS NOT NULL AND s.customerId > 0 AND (s.customerId = c.id OR s.customerId = c.backendId))
       ${whereClause ? whereClause.replace(/\b(invoiceNumber|reference|customerName|status|paymentStatus|notes)\b/g, 's.$1') : ''}
       ORDER BY s.id DESC LIMIT ? OFFSET ?`;

      const dataRes = await db.execute(joinClause, [...queryParams, limit, offset]);
      const rows = this.extractRows(dataRes);
      const items = rows.map((r) => this.fromRow(r));

      return {
        data: items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      };
    } catch (e) {
      console.warn('Local SQLite getPaginated sales failed:', e);
      const all = await this.getAll();
      let filtered = all;
      if (search) {
        const s = search.toLowerCase();
        filtered = all.filter(
          (p) =>
            (p.invoiceNumber && p.invoiceNumber.toLowerCase().includes(s)) ||
            (p.reference && p.reference.toLowerCase().includes(s)) ||
            (p.customerName && p.customerName.toLowerCase().includes(s)) ||
            (p.status && p.status.toLowerCase().includes(s)) ||
            (p.paymentStatus && p.paymentStatus.toLowerCase().includes(s))
        );
      }
      const total = filtered.length;
      return {
        data: filtered.slice(offset, offset + limit),
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      };
    }
  }
}

export const saleRepository = new SaleRepository();
