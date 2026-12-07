import { BaseRepository } from './BaseRepository';
import { nextLocalId } from '../../shared/utils/localId';
import { Purchase, PurchaseItem } from '../../types/models';
import { db } from '../database/db';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { outboxRepo, tombstoneRepo, OutboxItem } from '../sync/outbox';
import { useProductStore } from '../../features/products/store/productStore';
import { useUnitStore } from '../../features/units/store/unitStore';
import { useSubUnitStore } from '../../features/sub_units/store/subUnitStore';

export class PurchaseRepository extends BaseRepository<Purchase> {
  protected tableName = 'purchases';

  protected getInsertColumns(): string {
    return 'id, invoiceNumber, reference, supplierId, supplierName, date, subtotal, discount, orderTax, shipping, gst, total, paid, due, status, paymentStatus, notes, previousDue, advancePayment, showPreviousBalance, clientRequestId, createdAt, updatedAt, syncStatus';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'invoiceNumber = ?, reference = ?, supplierId = ?, supplierName = ?, date = ?, subtotal = ?, discount = ?, orderTax = ?, shipping = ?, gst = ?, total = ?, paid = ?, due = ?, status = ?, paymentStatus = ?, notes = ?, previousDue = ?, advancePayment = ?, showPreviousBalance = ?, clientRequestId = ?, createdAt = ?, updatedAt = ?, syncStatus = ?';
  }

  protected toRow(entity: Purchase): any[] {
    return [
      entity.id,
      entity.invoiceNumber,
      entity.reference || null,
      entity.supplierId,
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
      entity.status || 'Received',
      entity.paymentStatus || 'Unpaid',
      entity.notes || null,
      entity.previousDue || 0,
      entity.advancePayment || 0,
      entity.showPreviousBalance ? 1 : 0,
      entity.clientRequestId || null,
      entity.createdAt,
      entity.updatedAt,
      entity.syncStatus || 'synced'
    ];
  }

  protected fromRow(row: any): Purchase {
    return {
      id: Number(row.id),
      invoiceNumber: String(row.invoiceNumber || ''),
      reference: row.reference ? String(row.reference) : undefined,
      supplierId: Number(row.supplierId || 0),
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
      status: (row.status as any) || 'Received',
      paymentStatus: (row.paymentStatus as any) || 'Unpaid',
      notes: row.notes ? String(row.notes) : undefined,
      previousDue: Number(row.previousDue || 0),
      advancePayment: Number(row.advancePayment || 0),
      showPreviousBalance: Boolean(row.showPreviousBalance),
      clientRequestId: row.clientRequestId ? String(row.clientRequestId) : undefined,
      createdAt: String(row.createdAt || new Date().toISOString()),
      updatedAt: String(row.updatedAt || new Date().toISOString()),
      syncStatus: (row.syncStatus as any) || 'synced'
    };
  }

  public async getItemsForPurchase(purchaseId: number): Promise<PurchaseItem[]> {
    try {
      const res = await db.execute(
        `SELECT pi.*, 
                p.name as fallbackProductName, 
                p.sku as productSku,
                p.unitId as productUnitId,
                p.subunitId as productSubunitId,
                COALESCE(NULLIF(pi.unit, ''), '') as rawUnit,
                COALESCE(NULLIF(p.brandName, ''), b.name) as fallbackBrandName,
                su.name as fallbackSubUnitName,
                u.name as fallbackBaseUnitName
         FROM purchase_items pi
         LEFT JOIN products p ON (pi.productId = p.id OR (pi.productId IS NULL AND pi.productName = p.name))
         LEFT JOIN brands b ON (p.brandId = b.id OR p.brandId = b.backendId)
         LEFT JOIN sub_units su ON (p.subunitId = su.id OR p.subunitId = su.backendId)
         LEFT JOIN units u ON (p.unitId = u.id OR p.unitId = u.backendId OR p.baseUnitId = u.id OR p.baseUnitId = u.backendId)
         WHERE pi.purchaseId = ?
         ORDER BY pi.id ASC`,
        [purchaseId]
      );
      const items: PurchaseItem[] = [];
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
        const pId = Number(row.productId);
        let subUnit = (row.subUnitName || row.fallbackSubUnitName || '').trim() || undefined;
        let baseUnit = (row.baseUnitName || row.fallbackBaseUnitName || '').trim() || undefined;

        if (!baseUnit || !subUnit) {
          try {
            const storeProd = useProductStore.getState().products?.find((p: any) => Number(p.id) === pId);
            if (!baseUnit) {
              if (storeProd?.baseUnitName) {
                baseUnit = storeProd.baseUnitName;
              } else if (storeProd?.unitId || storeProd?.baseUnitId) {
                const uId = String(storeProd.unitId || storeProd.baseUnitId);
                const storeUnit = useUnitStore.getState().units?.find((u: any) => String(u.id) === uId || String(u.backendId) === uId);
                if (storeUnit?.name) baseUnit = storeUnit.name;
              }
            }
            if (!subUnit) {
              if (storeProd?.subUnitName) {
                subUnit = storeProd.subUnitName;
              } else if (storeProd?.subunitId || storeProd?.subUnitId) {
                const suId = String(storeProd.subunitId || storeProd.subUnitId);
                const storeSub = useSubUnitStore.getState().subUnits?.find((s: any) => String(s.id) === suId || String(s.backendId) === suId);
                if (storeSub?.name) subUnit = storeSub.name;
              }
            }
          } catch (_) {}
        }

        const unitType = row.unitType || 'base';
        const rawUnit = row.unit ? String(row.unit).trim() : undefined;
        let resolvedUnit = (rawUnit && rawUnit.toLowerCase() !== 'unit') ? rawUnit : undefined;
        if (!resolvedUnit) {
          resolvedUnit = unitType === 'sub' ? (subUnit || 'Pcs') : (baseUnit || 'Pcs');
        }

        const effectiveBaseUnit = baseUnit || (unitType === 'base' && resolvedUnit ? resolvedUnit : undefined);

        items.push({
          id: Number(row.id),
          purchaseId: Number(row.purchaseId),
          productId: pId,
          productName: row.productName ? String(row.productName) : (row.fallbackProductName ? String(row.fallbackProductName) : undefined),
          quantity: Number(row.quantity || 1),
          unitPrice: Number(row.unitPrice || 0),
          discount: Number(row.discount || 0),
          gst: Number(row.gst || 0),
          taxAmount: Number(row.taxAmount || 0),
          unitCost: Number(row.unitCost || 0),
          unit: resolvedUnit,
          unitName: resolvedUnit,
          baseUnitName: effectiveBaseUnit,
          subUnit: subUnit,
          subUnitName: subUnit,
          unitType,
          conversionRate: row.conversionRate ? Number(row.conversionRate) : 1,
          total: Number(row.total || 0),
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          syncStatus: row.syncStatus
        } as any);
      }
      return items;
    } catch (e) {
      console.error('Failed to get purchase items:', e);
      return [];
    }
  }

  public override async getById(id: number): Promise<Purchase | null> {
    const purchase = await super.getById(id);
    if (!purchase) return null;
    const items = await this.getItemsForPurchase(id);
    return { ...purchase, items };
  }

  public override async getAll(): Promise<Purchase[]> {
    try {
      const res = await db.execute(`SELECT * FROM ${this.tableName} ORDER BY date DESC, createdAt DESC, id DESC`);
      const items: Purchase[] = [];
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
        if (row) items.push(this.fromRow(row));
      }
      return items;
    } catch (error) {
      console.error('Failed to get all purchases:', error);
      return [];
    }
  }

  private requestSync(): void {
    void import('../sync/SyncEngine').then(({ syncEngine }) => syncEngine.syncNow());
  }

  protected async syncWithApi(entity: Purchase, operation: 'insert' | 'update' | 'delete'): Promise<void> {
    try {
      if (operation === 'delete') {
        if (/^\d+$/.test(String(entity.id)) && entity.id > 0) {
          await apiClient.delete(API_ENDPOINTS.PURCHASES.BY_ID(entity.id));
        }
        return;
      }

      const items = entity.items || (await this.getItemsForPurchase(entity.id));

      // Resolve valid supplier ID
      let supplierId: number | undefined = undefined;
      const rawSuppId = Number(entity.supplierId);
      if (!isNaN(rawSuppId) && rawSuppId > 0 && rawSuppId < 1000000000000) {
        supplierId = rawSuppId;
      } else {
        try {
          let suppRow: any = null;
          if (!isNaN(rawSuppId) && rawSuppId !== 0) {
            const sRes = await db.execute(`SELECT id, backendId FROM suppliers WHERE id = ? OR backendId = ? LIMIT 1`, [rawSuppId, rawSuppId]);
            const rows = this.extractRows(sRes);
            if (rows.length > 0 && rows[0]) suppRow = rows[0];
          }
          if (suppRow) {
            const bId = Number(suppRow.backendId);
            const lId = Number(suppRow.id);
            if (bId > 0 && bId < 1000000000000) supplierId = bId;
            else if (lId > 0 && lId < 1000000000000) supplierId = lId;
          }
        } catch (_) {}
        // A purchase from a supplier created offline waits until that supplier is on the server;
        // it is never matched by name or sent without its supplier (audit MOB-02 / PUR-04)
        if (!supplierId && !isNaN(rawSuppId) && rawSuppId !== 0) {
          throw new Error(
            `Purchase ${entity.invoiceNumber || entity.id}: supplier ${entity.supplierName || rawSuppId} is not synced yet; will retry`,
          );
        }
      }

      const entityWarehouseId = Number((entity as any).warehouseId);
      const entityBranchId = Number((entity as any).branchId);
      const apiPayload: any = {
        branchId: entityBranchId > 0 ? entityBranchId : undefined,
        warehouseId: entityWarehouseId > 0 ? entityWarehouseId : undefined,
        supplierId: supplierId || undefined,
        supplierName: entity.supplierName || undefined,
        invoiceNumber: entity.invoiceNumber || entity.reference || `PO-${entity.id}`,
        purchaseDate: entity.date ? new Date(entity.date).toISOString() : new Date().toISOString(),
        status: entity.status || 'Received',
        subTotal: Number(entity.subtotal || 0),
        taxTotal: Number((entity.orderTax || 0) + (entity.gst || 0)),
        discountTotal: Number(entity.discount || 0),
        shipping: Number(entity.shipping || 0),
        grandTotal: Number(entity.total || 0),
        paid: Number(entity.paid || 0),
        due: Number(entity.due || 0),
        paymentStatus: entity.paymentStatus || 'Unpaid',
        notes: entity.notes || undefined,
        previousDue: entity.previousDue !== undefined ? Number(entity.previousDue) : 0,
        advancePayment: entity.advancePayment !== undefined ? Number(entity.advancePayment) : 0,
        showPreviousBalance: Boolean(entity.showPreviousBalance),
        clientRequestId: entity.clientRequestId || undefined,
        items: items.map((it: any) => ({
          productId: Number(it.productId),
          quantity: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
          discount: Number(it.discount || 0),
          taxAmount: Number(it.taxAmount || 0),
          total: Number(it.total),
          unitType: it.unitType || 'base',
          conversionRate: Number(it.conversionRate || 1),
          unit: it.unit || (it.unitType === 'sub' ? it.subUnitName : it.baseUnitName),
          unitName: it.unit || (it.unitType === 'sub' ? it.subUnitName : it.baseUnitName),
        })),
      };

      if (operation !== 'update') {
        apiPayload.paymentAmount = Number(entity.paid || 0);
        apiPayload.paymentMethod = 'CASH';
      }

      let response: any;
      if (operation === 'update') {
        const targetServerId = entity.invoiceNumber || entity.reference || entity.id;
        response = await apiClient.put(API_ENDPOINTS.PURCHASES.BY_ID(targetServerId), apiPayload);
      } else {
        response = await apiClient.post(API_ENDPOINTS.PURCHASES.BASE, apiPayload);
      }

      if (response && response.status >= 200 && response.status < 300) {
        const body = response?.data?.data || response?.data || {};
        const returnedId = Number(body.id || body._id);
        if (returnedId && returnedId !== entity.id && Number(entity.id) > 1000000000000) {
          const existingRow = await db.execute(`SELECT id FROM purchases WHERE id = ? LIMIT 1`, [returnedId]);
          const existingRows = this.extractRows(existingRow);
          if (existingRows.length > 0) {
            await db.execute(`DELETE FROM purchases WHERE id = ?`, [entity.id]);
            await db.execute(`DELETE FROM purchase_items WHERE purchaseId = ?`, [entity.id]);
          } else {
            await db.execute(`UPDATE purchases SET id = ?, syncStatus = 'synced' WHERE id = ?`, [returnedId, entity.id]);
            await db.execute(`UPDATE purchase_items SET purchaseId = ?, syncStatus = 'synced' WHERE purchaseId = ?`, [returnedId, entity.id]);
          }
          await db.execute(`UPDATE purchase_returns SET purchaseId = ? WHERE purchaseId = ?`, [returnedId, entity.id]);
          await outboxRepo.rebaseEntity(this.tableName, entity.id, returnedId, returnedId);
        } else {
          await db.execute(`UPDATE purchases SET syncStatus = 'synced' WHERE id = ?`, [entity.id]);
          await db.execute(`UPDATE purchase_items SET syncStatus = 'synced' WHERE purchaseId = ?`, [entity.id]);
        }

        if (body?.supplier?.id) {
          try {
            await db.execute(
              `UPDATE purchases SET supplierId = ?, supplierName = ? WHERE id = ?`,
              [Number(body.supplier.id), body.supplier.name || entity.supplierName, returnedId || entity.id]
            );
          } catch (_) {}
        }

        if (body?.supplier && body.supplier.outstandingBalance !== undefined) {
          try {
            const targetSId = body.supplier.id || entity.supplierId;
            await db.execute(
              `UPDATE suppliers SET outstandingBalance = ?, updatedAt = ? WHERE id = ? OR backendId = ?`,
              [Number(body.supplier.outstandingBalance), new Date().toISOString(), targetSId, targetSId]
            );
          } catch (_) {}
        }
      }
    } catch (error) {
      console.error(`Failed to sync purchase ${entity.id} with API:`, error);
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
          await apiClient.delete(API_ENDPOINTS.PURCHASES.BY_ID(item.entityId));
        } catch (e: any) {
          // Keep the delete queued unless the purchase is already gone on the server (audit MOB-05)
          if (Number(e?.response?.status) !== 404) throw e;
          console.warn('Purchase already deleted on API:', e);
        }
      }
      return;
    }

    let payloadData: { purchase: Purchase; items: PurchaseItem[] } | null = null;
    if (item.payload) {
      try {
        payloadData = JSON.parse(item.payload);
      } catch {}
    }

    const purchase = payloadData?.purchase || (await this.getById(item.entityId));
    if (!purchase) return;
    const items = payloadData?.items || (await this.getItemsForPurchase(purchase.id));
    purchase.items = items;

    if (item.operation === 'UPDATE') {
      await this.syncWithApi(purchase, 'update');
    } else {
      await this.syncWithApi(purchase, 'insert');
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

  private normalizeApiPurchase(p: any): { purchase: Purchase; items: PurchaseItem[] } {
    const purchaseId = Number(p.id);
    const total = Number(p.grandTotal ?? p.total ?? 0);
    const paid = Number(
      p.paymentAmount ??
        p.paid ??
        (Array.isArray(p.payments)
          ? p.payments.reduce((sum: number, pay: any) => sum + Number(pay.amount || pay.payment?.amount || 0), 0)
          : 0)
    );
    const due = Number(p.due ?? Math.max(0, total - paid));
    let paymentStatus = p.paymentStatus;
    if (!paymentStatus) {
      if (paid >= total && total > 0) paymentStatus = 'Paid';
      else if (paid > 0) paymentStatus = 'Partial';
      else paymentStatus = 'Unpaid';
    }

    const dateStr = p.purchaseDate
      ? String(p.purchaseDate).slice(0, 10)
      : p.date
      ? String(p.date).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    const items: PurchaseItem[] = [];
    let itemsTaxSum = 0;
    let itemsDiscountSum = 0;

    if (Array.isArray(p.items)) {
      for (const it of p.items) {
        const itemId = Number(it.id || nextLocalId());
        const conversionRate = Number(it.conversionRate || it.productUnit?.conversionFactor || 1);
        const unitType = it.unitType || 'base';
        const unitPrice = Number(it.unitPrice || 0);
        const quantity = Number(it.quantity || 1);
        const discount = Number(it.discount || 0);
        const taxAmount = Number(it.taxAmount || 0);
        const itemTotal = Number(it.total || quantity * unitPrice - discount + taxAmount);
        const productName = it.product?.name || it.productName || undefined;

        let baseUnitName = (typeof it.baseUnitName === 'string' && it.baseUnitName.trim() && it.baseUnitName.toLowerCase() !== 'unit')
          ? it.baseUnitName.trim()
          : (it.product?.baseUnitName && it.product.baseUnitName.toLowerCase() !== 'unit'
              ? it.product.baseUnitName
              : (it.product?.baseUnit?.name && it.product.baseUnit.name.toLowerCase() !== 'unit'
                  ? it.product.baseUnit.name
                  : (it.product?.unitName && it.product.unitName.toLowerCase() !== 'unit'
                      ? it.product.unitName
                      : undefined)));
        let subUnitName = (typeof it.subUnitName === 'string' && it.subUnitName.trim() && it.subUnitName.toLowerCase() !== 'unit')
          ? it.subUnitName.trim()
          : (it.product?.subUnitName && it.product.subUnitName.toLowerCase() !== 'unit'
              ? it.product.subUnitName
              : (it.product?.subUnit?.name && it.product.subUnit.name.toLowerCase() !== 'unit'
                  ? it.product.subUnit.name
                  : (it.product?.subunit?.name && it.product.subunit.name.toLowerCase() !== 'unit'
                      ? it.product.subunit.name
                      : undefined)));

        if (!baseUnitName || !subUnitName) {
          try {
            const storeProd = useProductStore.getState().products?.find((prod: any) => Number(prod.id) === Number(it.productId));
            if (!baseUnitName) {
              if (storeProd?.baseUnitName && storeProd.baseUnitName.toLowerCase() !== 'unit') {
                baseUnitName = storeProd.baseUnitName;
              } else if (storeProd?.unitId || storeProd?.baseUnitId) {
                const uId = String(storeProd.unitId || storeProd.baseUnitId);
                const storeUnit = useUnitStore.getState().units?.find((u: any) => String(u.id) === uId || String(u.backendId) === uId);
                if (storeUnit?.name && storeUnit.name.toLowerCase() !== 'unit') baseUnitName = storeUnit.name;
              }
            }
            if (!subUnitName) {
              if (storeProd?.subUnitName && storeProd.subUnitName.toLowerCase() !== 'unit') {
                subUnitName = storeProd.subUnitName;
              } else if (storeProd?.subunitId || storeProd?.subUnitId) {
                const suId = String(storeProd.subunitId || storeProd.subUnitId);
                const storeSub = useSubUnitStore.getState().subUnits?.find((s: any) => String(s.id) === suId || String(s.backendId) === suId);
                if (storeSub?.name && storeSub.name.toLowerCase() !== 'unit') subUnitName = storeSub.name;
              }
            }
          } catch (_) {}
        }

        let rawUnit = (it.unit || it.unitName || '').trim();
        let resolvedUnit = (rawUnit && rawUnit.toLowerCase() !== 'unit') ? rawUnit : undefined;
        if (!resolvedUnit) {
          resolvedUnit = unitType === 'sub' ? (subUnitName || 'Pcs') : (baseUnitName || 'Pcs');
        }

        let itemGst = Number(it.gst || 0);
        const netItemSubtotal = Math.max(0, quantity * unitPrice - discount);
        if (!itemGst && taxAmount > 0 && netItemSubtotal > 0) {
          itemGst = Number(((taxAmount / netItemSubtotal) * 100).toFixed(2));
        }

        itemsTaxSum += taxAmount;
        itemsDiscountSum += discount;

        items.push({
          id: itemId,
          purchaseId,
          productId: Number(it.productId),
          productName,
          quantity,
          unitPrice,
          discount,
          gst: itemGst,
          taxAmount,
          unitCost: Number(it.unitCost || unitPrice),
          unit: resolvedUnit,
          unitName: resolvedUnit,
          baseUnitName: baseUnitName || (unitType === 'base' ? resolvedUnit : undefined),
          subUnit: subUnitName,
          subUnitName,
          unitType,
          conversionRate,
          total: itemTotal,
          product: it.product,
          productUnit: it.productUnit,
          createdAt: it.createdAt ? String(it.createdAt) : new Date().toISOString(),
          updatedAt: it.updatedAt ? String(it.updatedAt) : new Date().toISOString(),
          syncStatus: 'synced',
        } as any);
      }
    }

    const totalTaxVal = Number(p.taxTotal ?? p.orderTax ?? 0);
    const orderTax = p.orderTax !== undefined && p.orderTax !== null && Number(p.orderTax) > 0 && Number(p.gst || 0) > 0
      ? Number(p.orderTax)
      : Math.max(0, Number((totalTaxVal - itemsTaxSum).toFixed(2)));
    const gstVal = Number(p.gst ?? itemsTaxSum);

    const purchase: Purchase = {
      id: purchaseId,
      invoiceNumber: String(p.invoiceNumber || `PO-${purchaseId}`),
      reference: p.reference ? String(p.reference) : String(p.invoiceNumber || `PO-${purchaseId}`),
      supplierId: Number(p.supplierId || p.supplier?.id || 0),
      supplierName: p.supplier?.name || p.supplierName || 'Unknown Supplier',
      date: dateStr,
      subtotal: Number(p.subTotal ?? p.subtotal ?? 0),
      discount: Number(p.discountTotal ?? p.discount ?? 0),
      orderTax,
      shipping: Number(p.shipping ?? 0),
      gst: gstVal,
      total,
      paid,
      due,
      status: (p.status === 'COMPLETED' ? 'Received' : p.status || 'Received') as any,
      paymentStatus: paymentStatus as any,
      notes: p.notes ? String(p.notes) : undefined,
      previousDue: p.previousDue !== undefined ? Number(p.previousDue) : 0,
      advancePayment: p.advancePayment !== undefined ? Number(p.advancePayment) : 0,
      showPreviousBalance: Boolean(p.showPreviousBalance),
      createdAt: p.createdAt ? String(p.createdAt) : new Date().toISOString(),
      updatedAt: p.updatedAt ? String(p.updatedAt) : new Date().toISOString(),
      syncStatus: 'synced',
    };

    return { purchase, items };
  }

  public async fetchFromApi(): Promise<Purchase[]> {
    try {
      const response = await apiClient.get<any>(API_ENDPOINTS.PURCHASES.BASE);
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
            `SELECT id FROM purchases WHERE invoiceNumber = ? OR (reference IS NOT NULL AND reference = ?)`,
            [raw.invoiceNumber || raw.reference, raw.invoiceNumber || raw.reference]
          );
          let matchedRows: any[] = [];
          if (matchRes.rows && Array.isArray(matchRes.rows)) matchedRows = matchRes.rows;
          else if (matchRes.rows && typeof matchRes.rows === 'object' && '_array' in matchRes.rows) matchedRows = (matchRes.rows as any)._array;

          for (const m of matchedRows) {
            const oldId = Number(m.id);
            if (oldId && oldId !== rawId) {
              const oldPurchase = await super.getById(oldId);
              if (oldPurchase && !existing) existing = oldPurchase;
              await db.execute(`DELETE FROM purchase_items WHERE purchaseId = ?`, [oldId]);
              await db.execute(`DELETE FROM purchases WHERE id = ?`, [oldId]);
              await outboxRepo.removeForEntity(this.tableName, oldId);
            }
          }
        }

        const { purchase, items } = this.normalizeApiPurchase(raw);
      if (raw?.supplier && raw.supplier.outstandingBalance !== undefined) {
        try {
          const targetSId = raw.supplier.id || purchase.supplierId;
          await db.execute(
            `UPDATE suppliers SET outstandingBalance = ?, updatedAt = ? WHERE id = ? OR backendId = ?`,
            [Number(raw.supplier.outstandingBalance), new Date().toISOString(), targetSId, targetSId]
          );
        } catch (_) {}
      }
        if (existing && existing.syncStatus !== 'synced') {
          // Do not overwrite local pending modifications
          continue;
        }

        if (existing) {
          await super.update(purchase, false);
        } else {
          await super.insert(purchase, false);
        }

        if (items.length > 0) {
          await db.execute(
            'DELETE FROM purchase_items WHERE purchaseId = ? AND (syncStatus = "synced" OR syncStatus IS NULL)',
            [purchase.id]
          );

          for (const it of items) {
            await db.execute(
              `INSERT INTO purchase_items (
                id, purchaseId, productId, productName, quantity, unitPrice, discount, gst, taxAmount, unitCost, unit, unitType, conversionRate, total, createdAt, updatedAt, syncStatus
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                it.id,
                it.purchaseId,
                it.productId,
                it.productName || null,
                it.quantity,
                it.unitPrice,
                it.discount,
                it.gst,
                it.taxAmount,
                it.unitCost || 0,
                it.unit || null,
                it.unitType || 'base',
                it.conversionRate || 1,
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
          `DELETE FROM purchase_items WHERE purchaseId IN (SELECT id FROM purchases WHERE syncStatus = 'synced' AND id NOT IN (${placeholders}))`,
          serverIds
        );
        await db.execute(
          `DELETE FROM purchases WHERE syncStatus = 'synced' AND id NOT IN (${placeholders})`,
          serverIds
        );
      }

      return await this.getAll();
    } catch (error) {
      console.warn('[PurchaseRepository] fetchFromApi error (offline):', error);
      return await this.getAll();
    }
  }

  public async fetchByIdFromApi(id: number | string): Promise<Purchase | null> {
    try {
      const response = await apiClient.get<any>(API_ENDPOINTS.PURCHASES.BY_ID(id));
      const raw = response.data?.data || response.data;
      if (!raw || !raw.id) {
        if (typeof id === 'number' || /^\d+$/.test(String(id))) {
          return await this.getById(Number(id));
        }
        return await this.getByInvoiceNumber(String(id));
      }

      const { purchase, items } = this.normalizeApiPurchase(raw);
      if (raw?.supplier && raw.supplier.outstandingBalance !== undefined) {
        try {
          const targetSId = raw.supplier.id || purchase.supplierId;
          await db.execute(
            `UPDATE suppliers SET outstandingBalance = ?, updatedAt = ? WHERE id = ? OR backendId = ?`,
            [Number(raw.supplier.outstandingBalance), new Date().toISOString(), targetSId, targetSId]
          );
        } catch (_) {}
      }
      const existing = await super.getById(purchase.id);
      if (!existing || existing.syncStatus === 'synced') {
        if (existing) {
          await super.update(purchase, false);
        } else {
          await super.insert(purchase, false);
        }

        if (items.length > 0) {
          await db.execute(
            'DELETE FROM purchase_items WHERE purchaseId = ? AND (syncStatus = "synced" OR syncStatus IS NULL)',
            [purchase.id]
          );

          for (const it of items) {
            await db.execute(
              `INSERT INTO purchase_items (
                id, purchaseId, productId, productName, quantity, unitPrice, discount, gst, taxAmount, unitCost, unit, unitType, conversionRate, total, createdAt, updatedAt, syncStatus
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                it.id,
                it.purchaseId,
                it.productId,
                it.productName || null,
                it.quantity,
                it.unitPrice,
                it.discount,
                it.gst,
                it.taxAmount,
                it.unitCost || 0,
                it.unit || null,
                it.unitType || 'base',
                it.conversionRate || 1,
                it.total,
                it.createdAt,
                it.updatedAt,
                'synced',
              ]
            );
          }
        }
      }

      return { ...purchase, items: items.length > 0 ? items : (existing?.items || []) };
    } catch (e) {
      console.warn(`[PurchaseRepository] fetchByIdFromApi(${id}) error:`, e);
      if (typeof id === 'number' || /^\d+$/.test(String(id))) {
        return await this.getById(Number(id));
      }
      return null;
    }
  }

  public async getByInvoiceNumber(invoiceNumber: string): Promise<Purchase | null> {
    const term = (invoiceNumber || '').trim();
    if (!term) return null;
    try {
      // 1. Fetch verified purchase from server first
      try {
        const serverPurchase = await this.fetchByIdFromApi(term);
        if (serverPurchase) return serverPurchase;
      } catch (_) {}

      // 2. Fallback to local SQLite
      const res = await db.execute(
        `SELECT * FROM purchases WHERE UPPER(invoiceNumber) = UPPER(?) OR UPPER(reference) = UPPER(?) LIMIT 1`,
        [term, term]
      );
      const rows = res.rows && Array.isArray(res.rows) ? res.rows : (res.rows?._array || []);
      if (rows.length > 0) {
        const purchase = this.fromRow(rows[0]);
        purchase.items = await this.getItemsForPurchase(purchase.id);
        return purchase;
      }
      return null;
    } catch (e) {
      console.warn('Failed to get purchase by invoice number:', e);
      return null;
    }
  }

  public async createPurchaseWithItems(
    purchaseData: Omit<Purchase, 'id' | 'createdAt' | 'updatedAt' | 'syncStatus'>,
    items: Array<Omit<PurchaseItem, 'id' | 'purchaseId' | 'createdAt' | 'updatedAt' | 'syncStatus'>>
  ): Promise<Purchase> {
    const now = new Date().toISOString();
    const purchaseId = nextLocalId();
    const clientRequestId = purchaseData.clientRequestId || `pur_req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const purchase: Purchase = {
      ...purchaseData,
      id: purchaseId,
      clientRequestId,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending_insert'
    };

    // Insert purchase
    await this.insert(purchase, false);

    // Insert items & update product stock
    const fullItems: PurchaseItem[] = [];
    for (const item of items) {
      const itemId = nextLocalId();
      const conversionRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : 1;
      const unitType = item.unitType || 'base';

      const fullItem: PurchaseItem = {
        ...item,
        id: itemId,
        purchaseId,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending_insert'
      };
      fullItems.push(fullItem);

      await db.execute(
        `INSERT INTO purchase_items (
          id, purchaseId, productId, productName, quantity, unitPrice, discount, gst, taxAmount, unitCost, unit, unitType, conversionRate, total, createdAt, updatedAt, syncStatus
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          purchaseId,
          item.productId,
          item.productName || null,
          item.quantity,
          item.unitPrice,
          item.discount,
          item.gst,
          item.taxAmount,
          item.unitCost,
          item.unit || null,
          unitType,
          conversionRate,
          item.total,
          now,
          now,
          'pending_insert'
        ]
      );

      // If status is Received, add to product stock (in base unit)
      if (purchase.status === 'Received') {
        const addedBaseQty = unitType === 'base' ? Number(item.quantity) * conversionRate : Number(item.quantity);
        try {
          await db.execute(
            `UPDATE products SET stockQuantity = stockQuantity + ? WHERE id = ?`,
            [addedBaseQty, item.productId]
          );
        } catch (stockErr) {
          console.error(`Failed to update stock for product ${item.productId}:`, stockErr);
        }
      }
    }

    // If purchase has due or advance was applied, update supplier's outstanding balance
    const advUsed = purchase.showPreviousBalance && Number(purchase.advancePayment || 0) > 0
      ? Math.min(Number(purchase.advancePayment), Number(purchase.total || 0))
      : 0;

    if (purchase.supplierId && Number(purchase.supplierId) > 0) {
      try {
        const sId = Number(purchase.supplierId);
        if (purchase.showPreviousBalance) {
          const anchorPrev = Number(purchase.previousDue || 0) - Number(purchase.advancePayment || 0);
          const newBalance = anchorPrev + Number(purchase.total || 0) - Number(purchase.paid || 0);
          await db.execute(
            `UPDATE suppliers SET outstandingBalance = ?, updatedAt = ? WHERE id = ? OR backendId = ?`,
            [newBalance, now, sId, sId]
          );
        } else {
          const purDue = Number(purchase.due || 0);
          const balanceDelta = purDue + advUsed;
          if (balanceDelta !== 0) {
            await db.execute(
              `UPDATE suppliers SET outstandingBalance = COALESCE(outstandingBalance, 0) + ?, updatedAt = ? WHERE id = ? OR backendId = ?`,
              [balanceDelta, now, sId, sId]
            );
          }
        }
      } catch (suppErr) {
        console.warn('Failed to update supplier balance on purchase creation:', suppErr);
      }
    }

    // If purchase has fresh cash paid, record in payments table (type = 'pay')
    const freshCashPaid = Math.max(0, Number(purchase.paid || 0) - advUsed);
    if (freshCashPaid > 0) {
      try {
        const invNum = purchase.invoiceNumber || purchase.reference;
        const existingRes = await db.execute(
          `SELECT id FROM payments WHERE reference = ? AND type = 'pay' LIMIT 1`,
          [invNum]
        );
        let existingRows: any[] = [];
        if (existingRes.rows && Array.isArray(existingRes.rows)) existingRows = existingRes.rows;
        else if (existingRes.rows && typeof existingRes.rows === 'object' && '_array' in existingRes.rows) existingRows = (existingRes.rows as any)._array;

        if (existingRows.length > 0) {
          await db.execute(
            `UPDATE payments SET amount = ?, supplierId = ?, updatedAt = ?, syncStatus = 'pending_update' WHERE id = ?`,
            [freshCashPaid, purchase.supplierId ? Number(purchase.supplierId) : null, now, existingRows[0].id]
          );
        } else {
          const paymentId = nextLocalId();
          await db.execute(
            `INSERT INTO payments (id, backendId, amount, method, type, reference, notes, supplierId, createdAt, updatedAt, syncStatus)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              paymentId,
              null,
              freshCashPaid,
              'cash',
              'pay',
              invNum,
              `Payment for Purchase ${invNum}`,
              purchase.supplierId ? Number(purchase.supplierId) : null,
              now,
              now,
              'pending_insert'
            ]
          );
        }
      } catch (payErr) {
        console.warn('Failed to insert payment for purchase:', payErr);
      }
    }

    // Queue in outbox as IN_FLIGHT so background SyncEngine does not process it concurrently with direct API sync
    const outboxItem = await outboxRepo.add(this.tableName, purchaseId, 'CREATE', { purchase, items: fullItems });
    await outboxRepo.updateStatus(outboxItem.id, 'IN_FLIGHT');

    // Perform direct API sync immediately if online
    try {
      await this.syncWithApi({ ...purchase, items: fullItems }, 'insert');
      await outboxRepo.removeForEntity(this.tableName, purchaseId);
    } catch (e) {
      console.warn('Direct API purchase create error (will sync via outbox):', e);
      await outboxRepo.updateStatus(outboxItem.id, 'PENDING');
      this.requestSync();
    }

    return { ...purchase, items: fullItems };
  }

  public async updatePurchaseWithItems(
    purchaseId: number,
    purchaseData: Partial<Purchase>,
    newItems: Array<Omit<PurchaseItem, 'id' | 'purchaseId' | 'createdAt' | 'updatedAt' | 'syncStatus'>>
  ): Promise<Purchase> {
    const now = new Date().toISOString();
    const existingPurchase =
      (await this.getById(purchaseId)) ||
      (await this.getAll()).find(
        (p) =>
          p.id === purchaseId ||
          String(p.id) === String(purchaseId) ||
          (purchaseData.invoiceNumber && p.invoiceNumber === purchaseData.invoiceNumber)
      );

    let oldItems = await this.getItemsForPurchase(purchaseId);
    if ((!oldItems || oldItems.length === 0) && existingPurchase?.items && existingPurchase.items.length > 0) {
      oldItems = existingPurchase.items;
    }

    // 1. Stock Adjustment:
    // Step A: Reverse old items stock (subtract what previous purchase added)
    const oldStatus = String(existingPurchase?.status || '').toUpperCase();
    const isOldReceived = !existingPurchase || oldStatus === 'RECEIVED' || oldStatus === 'COMPLETED';
    if (isOldReceived && oldItems && oldItems.length > 0) {
      for (const oldItem of oldItems) {
        if (!oldItem.productId) continue;
        const conversionRate =
          oldItem.conversionRate && Number(oldItem.conversionRate) > 0 ? Number(oldItem.conversionRate) : 1;
        const unitType = oldItem.unitType || 'base';
        const baseQty = unitType === 'base' ? Number(oldItem.quantity) * conversionRate : Number(oldItem.quantity);
        try {
          await db.execute(
            `UPDATE products SET stockQuantity = stockQuantity - ?, updatedAt = ? WHERE id = ?`,
            [baseQty, now, oldItem.productId]
          );
        } catch (e) {
          console.warn('Stock reverse err:', e);
        }
      }
    }

    // Step B: Add new items stock (add what is now purchased)
    const newStatus = String(purchaseData.status || existingPurchase?.status || 'Received').toUpperCase();
    const isNewReceived = newStatus === 'RECEIVED' || newStatus === 'COMPLETED';
    if (isNewReceived && newItems && newItems.length > 0) {
      for (const newItem of newItems) {
        if (!newItem.productId) continue;
        const conversionRate =
          newItem.conversionRate && Number(newItem.conversionRate) > 0 ? Number(newItem.conversionRate) : 1;
        const unitType = newItem.unitType || 'base';
        const baseQty = unitType === 'base' ? Number(newItem.quantity) * conversionRate : Number(newItem.quantity);
        try {
          await db.execute(
            `UPDATE products SET stockQuantity = stockQuantity + ?, updatedAt = ? WHERE id = ?`,
            [baseQty, now, newItem.productId]
          );
        } catch (e) {
          console.warn('Stock add err:', e);
        }
      }
    }

    // 2. Adjust Supplier balance difference:
    const oldDue = Number(existingPurchase?.due || 0);
    const newDue = Number(purchaseData.due !== undefined ? purchaseData.due : oldDue);
    const dueDiff = newDue - oldDue;
    const suppId = purchaseData.supplierId || existingPurchase?.supplierId;
    if (suppId && Number(suppId) > 0 && dueDiff !== 0) {
      try {
        await db.execute(
          `UPDATE suppliers SET outstandingBalance = MAX(0, COALESCE(outstandingBalance, 0) + ?), updatedAt = ? WHERE id = ?`,
          [dueDiff, now, Number(suppId)]
        );
      } catch (e) {
        console.warn('Supplier balance update err:', e);
      }
    }

    // 3. Update purchase row in SQLite
    const updatedPurchase: Purchase = {
      ...existingPurchase!,
      ...purchaseData,
      id: purchaseId,
      updatedAt: now,
      syncStatus: 'pending_update',
    };
    await this.update(updatedPurchase, false);

    // 4. Replace purchase items in SQLite
    await db.execute('DELETE FROM purchase_items WHERE purchaseId = ?', [purchaseId]);
    const fullItems: PurchaseItem[] = [];
    for (const item of newItems) {
      const itemId = nextLocalId();
      const conversionRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : 1;
      const unitType = item.unitType || 'base';
      const fullItem: PurchaseItem = {
        ...item,
        id: itemId,
        purchaseId,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending_insert',
      };
      fullItems.push(fullItem);

      await db.execute(
        `INSERT INTO purchase_items (
          id, purchaseId, productId, productName, quantity, unitPrice, discount, gst, taxAmount, unitCost, unit, unitType, conversionRate, total, createdAt, updatedAt, syncStatus
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          itemId,
          purchaseId,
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
          item.total,
          now,
          now,
          'pending_insert'
        ]
      );
    }

    // 5. Update or insert payment record if paid amount is set
    if (purchaseData.paid !== undefined) {
      try {
        const invNum = updatedPurchase.invoiceNumber || updatedPurchase.reference;
        const newPaid = Number(purchaseData.paid || 0);
        const existingRes = await db.execute(
          `SELECT id FROM payments WHERE reference = ? AND type = 'pay' LIMIT 1`,
          [invNum]
        );
        let existingRows: any[] = [];
        if (existingRes.rows && Array.isArray(existingRes.rows)) existingRows = existingRes.rows;
        else if (existingRes.rows && typeof existingRes.rows === 'object' && '_array' in existingRes.rows) existingRows = (existingRes.rows as any)._array;

        if (newPaid > 0) {
          if (existingRows.length > 0) {
            await db.execute(
              `UPDATE payments SET amount = ?, supplierId = ?, updatedAt = ?, syncStatus = 'pending_update' WHERE id = ?`,
              [newPaid, updatedPurchase.supplierId ? Number(updatedPurchase.supplierId) : null, now, existingRows[0].id]
            );
          } else {
            const paymentId = nextLocalId();
            await db.execute(
              `INSERT INTO payments (id, backendId, amount, method, type, reference, notes, supplierId, createdAt, updatedAt, syncStatus)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                paymentId,
                null,
                newPaid,
                'cash',
                'pay',
                invNum,
                `Payment for Purchase ${invNum}`,
                updatedPurchase.supplierId ? Number(updatedPurchase.supplierId) : null,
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
        console.warn('Failed to update payment for purchase update:', payErr);
      }
    }

    // 6. Outbox & API sync
    // Queue in outbox first so we never lose data if network fails
    await outboxRepo.add(this.tableName, purchaseId, 'UPDATE', { purchase: updatedPurchase, items: fullItems });

    // Perform direct API sync immediately if online
    try {
      await this.syncWithApi({ ...updatedPurchase, items: fullItems, id: purchaseId } as Purchase, 'update');
      await outboxRepo.removeForEntity(this.tableName, purchaseId);
    } catch (e) {
      console.warn('Direct API purchase update error (will sync via outbox):', e);
      this.requestSync();
    }

    return { ...updatedPurchase, items: fullItems };
  }

  public override async delete(id: number, shouldSync = true): Promise<void> {
    const purchase = await this.getById(id) || (await this.getAll()).find(p => p.id === id || String(p.id) === String(id));
    const items = await this.getItemsForPurchase(id);

    // If sync enabled, delete from server FIRST to ensure sync with server
    if (shouldSync) {
      const serverTargetId = purchase?.invoiceNumber || id;
      try {
        await apiClient.delete(API_ENDPOINTS.PURCHASES.BY_ID(serverTargetId));
      } catch (apiErr: any) {
        // If 404, record already deleted on server, proceed with local cleanup
        const status = apiErr?.response?.status;
        if (status !== 404) {
          const errMsg = apiErr?.response?.data?.message || apiErr?.message || 'Server failed to delete purchase bill';
          console.error(`Failed to delete purchase ${id} from server:`, errMsg);
          throw new Error(Array.isArray(errMsg) ? errMsg.join(', ') : errMsg);
        }
      }
    }

    // Adjust stock: reverse added stock for received purchase
    if (purchase && (purchase.status === 'Received' || (purchase.status as any) === 'COMPLETED')) {
      for (const item of items) {
        if (!item.productId) continue;
        const conversionRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : 1;
        const unitType = item.unitType || 'base';
        const baseQty = unitType === 'base' ? Number(item.quantity) * conversionRate : Number(item.quantity);
        try {
          await db.execute(
            `UPDATE products SET stockQuantity = MAX(0, stockQuantity - ?) WHERE id = ?`,
            [baseQty, item.productId]
          );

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
              'PURCHASE_CANCELLED',
              -baseQty,
              currStock + baseQty,
              currStock,
              'Purchase Bill Deletion',
              purchase.invoiceNumber || String(id),
              'Deducted stock on purchase deletion',
              new Date().toISOString(),
              new Date().toISOString(),
              'synced'
            ]
          );
        } catch (stockErr) {
          console.warn(`Failed to deduct stock for product ${item.productId}:`, stockErr);
        }
      }
    }

    // Revert supplier balance if due was recorded
    if (purchase && purchase.supplierId && Number(purchase.supplierId) > 0 && Number(purchase.due || 0) > 0) {
      try {
        await db.execute(
          `UPDATE suppliers SET outstandingBalance = MAX(0, COALESCE(outstandingBalance, 0) - ?), updatedAt = ? WHERE id = ?`,
          [Number(purchase.due), new Date().toISOString(), Number(purchase.supplierId)]
        );
      } catch (suppErr) {
        console.warn(`Failed to revert supplier balance:`, suppErr);
      }
    }

    await db.execute('DELETE FROM purchase_items WHERE purchaseId = ?', [id]);
    await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [id]);
    if (purchase?.invoiceNumber || purchase?.reference) {
      try {
        await db.execute(`DELETE FROM payments WHERE reference = ?`, [purchase.invoiceNumber || purchase.reference]);
      } catch (_) {}
    }
    if (shouldSync) {
      await tombstoneRepo.add(this.tableName, id);
      await outboxRepo.removeForEntity(this.tableName, id);
    }
  }

  public async getSupplierPreviousBalance(
    supplierId: number | string,
    supplierName?: string,
    excludePurchaseId?: number | string
  ): Promise<{
    outstandingBalance: number;
    purchasesDue: number;
    totalDue: number;
    advance: number;
    unpaidCount: number;
  }> {
    try {
      const sIdNum = Number(supplierId);
      const sName = supplierName ? supplierName.trim() : '';

      if ((isNaN(sIdNum) || sIdNum <= 0) && !sName) {
        return { outstandingBalance: 0, purchasesDue: 0, totalDue: 0, advance: 0, unpaidCount: 0 };
      }

      // 1. Resolve accurate supplier details from local DB
      let localSupplier: any = null;
      try {
        if (!isNaN(sIdNum) && sIdNum > 0) {
          const sRes = await db.execute(
            `SELECT * FROM suppliers WHERE id = ? OR backendId = ? LIMIT 1`,
            [sIdNum, sIdNum]
          );
          const sRows = this.extractRows(sRes);
          if (sRows.length > 0 && sRows[0]) {
            localSupplier = sRows[0];
          }
        }
        if (!localSupplier && sName) {
          const sRes = await db.execute(
            `SELECT * FROM suppliers WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1`,
            [sName]
          );
          const sRows = this.extractRows(sRes);
          if (sRows.length > 0 && sRows[0]) {
            localSupplier = sRows[0];
          }
        }
      } catch (err) {
        console.warn('Failed to query local supplier info:', err);
      }

      const resolvedLocalId = localSupplier ? Number(localSupplier.id) : (!isNaN(sIdNum) && sIdNum > 0 ? sIdNum : undefined);
      const resolvedBackendId = localSupplier?.backendId ? Number(localSupplier.backendId) : undefined;
      const resolvedName = (localSupplier?.name || sName).trim();
      const serverTargetId = resolvedBackendId || (resolvedLocalId && resolvedLocalId > 0 && resolvedLocalId < 1000000000000 ? resolvedLocalId : undefined);

      let suppBal: number | null = null;

      // 2. Fetch fresh ledger balance from backend if supplier has a server ID
      if (serverTargetId) {
        try {
          const apiRes = await apiClient.get(API_ENDPOINTS.SUPPLIERS.BY_ID(serverTargetId));
          const apiSupp = apiRes?.data?.data || apiRes?.data;
          if (apiSupp && apiSupp.outstandingBalance !== undefined && apiSupp.outstandingBalance !== null) {
            suppBal = Number(apiSupp.outstandingBalance);
            try {
              if (resolvedLocalId) {
                await db.execute('UPDATE suppliers SET outstandingBalance = ? WHERE id = ?', [suppBal, resolvedLocalId]);
              }
            } catch (_) {}
          }
        } catch (_) {}
      }

      if (suppBal === null && localSupplier?.outstandingBalance !== undefined && localSupplier?.outstandingBalance !== null) {
        suppBal = Number(localSupplier.outstandingBalance);
      }

      // 3. Query previous unpaid purchases for THIS specific supplier from local purchases table
      let pDue = 0;
      let unpaidCount = 0;
      try {
        const whereConditions: string[] = [];
        const purchaseArgs: any[] = [];

        const idMatches: string[] = [];
        if (resolvedLocalId && resolvedLocalId > 0) {
          idMatches.push('supplierId = ?');
          purchaseArgs.push(resolvedLocalId);
        }
        if (resolvedBackendId && resolvedBackendId > 0 && resolvedBackendId !== resolvedLocalId) {
          idMatches.push('supplierId = ?');
          purchaseArgs.push(resolvedBackendId);
        }

        if (idMatches.length > 0) {
          whereConditions.push(`(${idMatches.join(' OR ')})`);
        } else if (resolvedName) {
          whereConditions.push(`(supplierName IS NOT NULL AND LOWER(TRIM(supplierName)) = LOWER(TRIM(?)))`);
          purchaseArgs.push(resolvedName);
        }

        if (whereConditions.length > 0) {
          let sql = `SELECT id, invoiceNumber, reference, supplierId, supplierName, total, paid, due, paymentStatus, status 
                     FROM purchases 
                     WHERE ${whereConditions.join(' AND ')}
                     AND (status IS NULL OR LOWER(status) != 'cancelled')`;

          if (excludePurchaseId) {
            const exIdNum = Number(excludePurchaseId);
            sql += ` AND id != ? AND invoiceNumber != ? AND (reference IS NULL OR reference != ?)`;
            purchaseArgs.push(exIdNum, String(excludePurchaseId), String(excludePurchaseId));
          }

          const purchasesRes = await db.execute(sql, purchaseArgs);
          const pRows = this.extractRows(purchasesRes);
          for (const row of pRows) {
            if (!row) continue;
            const total = Number(row.total || 0);
            const paid = Number(row.paid || 0);
            let due = Number(row.due !== undefined && row.due !== null ? row.due : 0);

            if (due <= 0 && total > paid && String(row.paymentStatus || '').toLowerCase() !== 'paid') {
              due = total - paid;
            }

            if (due > 0) {
              pDue += due;
              unpaidCount++;
            }
          }
        }
      } catch (err) {
        console.warn('Failed to query purchases for supplier balance:', err);
      }

      // If editing an existing purchase and we have a server balance, subtract the excluded purchase's net impact (total - paid) from server balance
      if (excludePurchaseId && suppBal !== null) {
        try {
          const exPurchRes = await db.execute(
            `SELECT total, paid, due, paymentStatus, previousDue, advancePayment FROM purchases WHERE (id = ? OR invoiceNumber = ?) LIMIT 1`,
            [Number(excludePurchaseId), String(excludePurchaseId)]
          );
          const exRows = this.extractRows(exPurchRes);
          if (exRows.length > 0 && exRows[0]) {
            const exTot = Number(exRows[0].total || 0);
            const exPaid = Number(exRows[0].paid || 0);
            const netImpact = exTot - exPaid;
            // Subtracting the bill's unpaid portion from supplier balance can reduce due, but must never fabricate advance
            if (suppBal >= netImpact) {
              suppBal = suppBal - netImpact;
            } else {
              suppBal = 0;
            }
          }
        } catch (_) {}
      }

      // 4. Compute effective total due and advance
      let totalDue = 0;
      let advance = 0;

      // Single source of truth: prioritize authoritative supplier balance, fallback to local computation
      const effectiveBal = suppBal !== null ? suppBal : pDue;

      if (effectiveBal > 0) {
        totalDue = effectiveBal;
      } else if (effectiveBal < 0 && !excludePurchaseId) {
        advance = Math.abs(effectiveBal);
      }

      if (resolvedLocalId && !excludePurchaseId) {
        try {
          await db.execute('UPDATE suppliers SET outstandingBalance = ? WHERE id = ?', [effectiveBal, resolvedLocalId]);
        } catch (_) {}
      }

      return {
        outstandingBalance: effectiveBal,
        purchasesDue: effectiveBal,
        totalDue,
        advance,
        unpaidCount,
      };
    } catch {
      return { outstandingBalance: 0, purchasesDue: 0, totalDue: 0, advance: 0, unpaidCount: 0 };
    }
  }

  public async getPaginated(params: {
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<{ data: Purchase[]; total: number; page: number; limit: number; totalPages: number }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.max(1, params.limit || 10);
    const offset = (page - 1) * limit;
    const search = (params.search || '').trim();

    try {
      let whereClause = '';
      const queryParams: any[] = [];
      if (search) {
        whereClause = `WHERE (invoiceNumber LIKE ? OR reference LIKE ? OR supplierName LIKE ? OR status LIKE ? OR paymentStatus LIKE ? OR notes LIKE ?)`;
        const pattern = `%${search}%`;
        queryParams.push(pattern, pattern, pattern, pattern, pattern, pattern);
      }

      const countRes = await db.execute(`SELECT COUNT(*) as totalCount FROM ${this.tableName} ${whereClause}`, queryParams);
      let total = 0;
      const countRows = this.extractRows(countRes);
      if (countRows.length > 0) {
        total = Number(countRows[0].totalCount || 0);
      }

      const dataRes = await db.execute(
        `SELECT * FROM ${this.tableName} ${whereClause} ORDER BY date DESC, createdAt DESC, id DESC LIMIT ? OFFSET ?`,
        [...queryParams, limit, offset]
      );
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
      console.warn('Local SQLite getPaginated purchases failed:', e);
      const all = await this.getAll();
      let filtered = all;
      if (search) {
        const s = search.toLowerCase();
        filtered = all.filter(
          (p) =>
            (p.invoiceNumber && p.invoiceNumber.toLowerCase().includes(s)) ||
            (p.reference && p.reference.toLowerCase().includes(s)) ||
            (p.supplierName && p.supplierName.toLowerCase().includes(s)) ||
            (p.status && p.status.toLowerCase().includes(s)) ||
            (p.paymentStatus && p.paymentStatus.toLowerCase().includes(s))
        );
      }
      filtered.sort((a, b) => {
        const timeA = new Date(a.date || a.createdAt || 0).getTime();
        const timeB = new Date(b.date || b.createdAt || 0).getTime();
        if (timeB !== timeA) return timeB - timeA;
        const cA = new Date(a.createdAt || 0).getTime();
        const cB = new Date(b.createdAt || 0).getTime();
        if (cB !== cA) return cB - cA;
        return Number(b.id || 0) - Number(a.id || 0);
      });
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

  public async getPendingPurchases(search?: string): Promise<Purchase[]> {
    try {
      const s = (search || '').trim();
      const whereClause = s ? `AND (invoiceNumber LIKE ? OR reference LIKE ? OR supplierName LIKE ?)` : '';
      const params = s ? [`%${s}%`, `%${s}%`, `%${s}%`] : [];
      const res = await db.execute(
        `SELECT * FROM ${this.tableName} WHERE (syncStatus != 'synced' OR syncStatus IS NULL) ${whereClause} ORDER BY date DESC, createdAt DESC, id DESC`,
        params
      );
      const rows = this.extractRows(res);
      return rows.map((r) => this.fromRow(r));
    } catch (e) {
      console.warn('Failed to get pending purchases:', e);
      return [];
    }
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
        } catch (e) {}
      }
    }
    return rawRows;
  }
}

export const purchaseRepository = new PurchaseRepository();
