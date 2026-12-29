import { Alert } from 'react-native';
import { BaseRepository } from './BaseRepository';
import { Product } from '../../types/models';
import { apiClient } from '../api/api-client';
import { API_ENDPOINTS } from '../api/api-urls';
import { db } from '../database/db';
import { isSurelyUnsent, outboxRepo, syncMetadataRepo, tombstoneRepo, OutboxItem } from '../sync/outbox';
import { isLocalId, nextLocalId } from '../../shared/utils/localId';
import { saveWarehouseStock } from './warehouseStock';

/** The server answered and did not save it. Without an answer, or when it is down, the entry waits on this device. */
const isRefused = (err: any): boolean => {
  const status = Number(err?.response?.status || 0);
  return status >= 400 && ![502, 503, 504].includes(status);
};

export class ProductRepository extends BaseRepository<Product> {
  protected tableName = 'products';

  private async syncNow(): Promise<void> {
    const { syncEngine } = await import('../sync/SyncEngine');
    await syncEngine.syncNow();
  }

  protected getInsertColumns(): string {
    return 'id, name, sku, barcode, hsn, gst, description, price, cost, purchasePrice, wholesalePrice, retailPrice, mrp, categoryId, subCategoryId, brandId, categoryName, brandName, unitId, subunitId, conversionRate, openingStock, stockQuantity, lowStockThreshold, createdAt, updatedAt, syncStatus, isPriceInclusive, averageCost';
  }

  protected getInsertPlaceholders(): string {
    return '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
  }

  protected getUpdateSet(): string {
    return 'name = ?, sku = ?, barcode = ?, hsn = ?, gst = ?, description = ?, price = ?, cost = ?, purchasePrice = ?, wholesalePrice = ?, retailPrice = ?, mrp = ?, categoryId = ?, subCategoryId = ?, brandId = ?, categoryName = ?, brandName = ?, unitId = ?, subunitId = ?, conversionRate = ?, openingStock = ?, stockQuantity = ?, lowStockThreshold = ?, createdAt = ?, updatedAt = ?, syncStatus = ?, isPriceInclusive = ?, averageCost = ?';
  }

  protected toRow(entity: Product): any[] {
    return [
      entity.id,
      entity.name,
      entity.sku,
      entity.barcode || null,
      entity.hsn || null,
      entity.gst !== undefined ? entity.gst : null,
      entity.description || null,
      entity.price,
      entity.cost,
      entity.purchasePrice !== undefined ? entity.purchasePrice : null,
      entity.wholesalePrice !== undefined ? entity.wholesalePrice : null,
      entity.retailPrice !== undefined ? entity.retailPrice : null,
      entity.mrp !== undefined ? entity.mrp : null,
      entity.categoryId || null,
      entity.subCategoryId || null,
      entity.brandId || null,
      entity.categoryName || entity.category?.name || null,
      entity.brandName || entity.brand?.name || null,
      entity.unitId || null,
      (entity.subunitId || (entity as any).subUnitId) ? Number(entity.subunitId || (entity as any).subUnitId) : null,
      entity.conversionRate !== undefined ? Number(entity.conversionRate) : 1,
      entity.openingStock !== undefined ? entity.openingStock : 0,
      entity.stockQuantity !== undefined ? entity.stockQuantity : 0,
      entity.lowStockThreshold || null,
      entity.createdAt,
      entity.updatedAt,
      entity.syncStatus || 'synced',
      entity.isPriceInclusive ? 1 : 0,
      entity.averageCost ?? null,
    ];
  }

  protected fromRow(row: any): Product {
    return {
      id: row.id,
      name: row.name,
      sku: row.sku,
      barcode: row.barcode,
      hsn: row.hsn,
      gst: row.gst,
      isPriceInclusive: Boolean(row.isPriceInclusive),
      description: row.description,
      price: row.price,
      cost: row.cost,
      purchasePrice: row.purchasePrice !== null && row.purchasePrice !== undefined ? Number(row.purchasePrice) : Number(row.cost ?? 0),
      averageCost: row.averageCost ?? undefined,
      wholesalePrice: row.wholesalePrice !== null && row.wholesalePrice !== undefined ? Number(row.wholesalePrice) : 0,
      retailPrice: row.retailPrice !== null && row.retailPrice !== undefined ? Number(row.retailPrice) : Number(row.price ?? 0),
      mrp: row.mrp,
      categoryId: row.categoryId,
      subCategoryId: row.subCategoryId,
      brandId: row.brandId,
      categoryName: row.categoryName,
      brandName: row.brandName,
      category: row.categoryName ? { id: row.categoryId, name: row.categoryName } : undefined,
      brand: row.brandName ? { id: row.brandId, name: row.brandName } : undefined,
      unitId: row.unitId,
      baseUnitId: row.unitId,
      subunitId: row.subunitId ? Number(row.subunitId) : undefined,
      subUnitId: row.subunitId ? String(row.subunitId) : undefined,
      conversionRate: row.conversionRate !== undefined && row.conversionRate !== null ? Number(row.conversionRate) : 1,
      openingStock: row.openingStock,
      stockQuantity: row.stockQuantity !== undefined && row.stockQuantity !== null ? Number(row.stockQuantity) : 0,
      lowStockThreshold: row.lowStockThreshold,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      syncStatus: row.syncStatus,
    };
  }

  private toApiPayload(entity: Product): any {
    const unitId = entity.unitId || (entity as any).baseUnitId;
    const baseUnitId = unitId ? Number(unitId) : undefined;
    const sku = entity.sku || (entity as any).productCode || `SKU-${Date.now()}`;
    const productCode = (entity as any).productCode || sku;

    const payload: any = {
      name: entity.name,
      sku,
      productCode,
      baseUnitId,
      unitId: baseUnitId,
    };

    if (entity.barcode) payload.barcode = entity.barcode;
    if (entity.description) payload.description = entity.description;
    // Also when it was emptied
    if (entity.hsn !== undefined && entity.hsn !== null) payload.hsnCode = entity.hsn;
    if (entity.gst !== undefined && entity.gst !== null) {
      payload.gst = Number(entity.gst);
      payload.isPriceInclusive = Boolean(entity.isPriceInclusive);
    }
    // Also when they were emptied
    payload.categoryId = entity.categoryId ? Number(entity.categoryId) : null;
    payload.subCategoryId = entity.subCategoryId ? Number(entity.subCategoryId) : null;
    payload.brandId = entity.brandId ? Number(entity.brandId) : null;

    if (entity.purchasePrice !== undefined && entity.purchasePrice !== null) {
      payload.purchasePrice = Number(entity.purchasePrice);
    } else if (entity.cost !== undefined && entity.cost !== null) {
      payload.purchasePrice = Number(entity.cost);
    }

    if (entity.wholesalePrice !== undefined && entity.wholesalePrice !== null) {
      payload.wholesalePrice = Number(entity.wholesalePrice);
    }

    if (entity.retailPrice !== undefined && entity.retailPrice !== null) {
      payload.retailPrice = Number(entity.retailPrice);
    } else if (entity.price !== undefined && entity.price !== null) {
      payload.retailPrice = Number(entity.price);
    }

    if (entity.price !== undefined && entity.price !== null) payload.price = Number(entity.price);
    if (entity.cost !== undefined && entity.cost !== null) payload.cost = Number(entity.cost);
    if (entity.lowStockThreshold !== undefined && entity.lowStockThreshold !== null) {
      payload.lowStockThreshold = Number(entity.lowStockThreshold);
      payload.lowStockLevel = Number(entity.lowStockThreshold);
    }
    if (entity.stockQuantity !== undefined && entity.stockQuantity !== null) {
      payload.stockQuantity = Number(entity.stockQuantity);
    }
    const subUnitId = entity.subUnitId || entity.subunitId || (entity as any).sub_unit_id;
    payload.subUnitId = payload.subunitId = subUnitId ? Number(subUnitId) : null;
    if (entity.conversionRate !== undefined && entity.conversionRate !== null) {
      payload.conversionRate = Number(entity.conversionRate);
    }

    return payload;
  }

  protected async syncWithApi(entity: Product, operation: 'insert' | 'update'): Promise<void> {
    // Taken away by releaseInventedChoices
    if (operation === 'insert' && entity.unitId === null) {
      throw new Error('Open the product under Products, choose its unit again and save.');
    }
    const payload = this.toApiPayload(entity);
    const { baseUnitId, categoryId, subCategoryId, brandId, subUnitId } = payload;
    if ([baseUnitId, categoryId, subCategoryId, brandId, subUnitId].some(isLocalId)) {
      throw new Error(`Product ${entity.name}: its category, brand or unit is not on the server yet; will retry`);
    }
    if (operation === 'update') {
      if (isLocalId(entity.id)) throw new Error(`Product ${entity.name} is not on the server yet; will retry`);
      await apiClient.put(API_ENDPOINTS.PRODUCTS.BY_ID(entity.id), payload);
      await db.execute(`UPDATE products SET syncStatus = 'synced' WHERE id = ?`, [entity.id]);
      return;
    }

    // Bills made since then are sent on their own, so the stock starts from the opening stock
    payload.openingStock = payload.stockQuantity = Number(entity.openingStock || 0);
    const response = await apiClient.post(API_ENDPOINTS.PRODUCTS.BASE, payload).catch(async (err) => {
      // Made offline, and its SKU was taken in the meantime: bills with it must not wait for a new one
      const reason = String(err?.response?.data?.message || '');
      if (err?.response?.status !== 409 || !reason.startsWith('SKU')) throw err;
      const sku = `${payload.sku}-${String(Date.now()).slice(-4)}`;
      const saved = await apiClient.post(API_ENDPOINTS.PRODUCTS.BASE, { ...payload, sku, productCode: sku });
      await db.execute(`UPDATE products SET sku = ? WHERE id = ?`, [sku, entity.id]);
      Alert.alert('SKU not free', `${payload.sku} belongs to another product now. "${entity.name}" was saved with the SKU ${sku}.`);
      return saved;
    });
    const serverId = Number((response.data?.data || response.data)?.id);
    // The list can have loaded the same product in between
    await db.execute(`DELETE FROM products WHERE id = ?`, [serverId]);
    await db.execute(`UPDATE products SET id = ?, syncStatus = 'synced' WHERE id = ?`, [serverId, entity.id]);
    await outboxRepo.rebaseEntity(this.tableName, entity.id, serverId, serverId);
  }

  /**
   * Once after the update: the product form used to offer categories and units that do not exist
   * (Electronics, Box, ...). Unsent products with such a choice would get the first real category and
   * unit with the same number, so the choice is taken away and the user is asked to make it again.
   */
  public async releaseInventedChoices(): Promise<void> {
    const DONE = 'invented_choices_released';
    if (await syncMetadataRepo.getCursor(DONE)) return;
    const res = await db.execute(`SELECT id, payload FROM outbox WHERE entityType = 'products' AND operation = 'CREATE'`);
    for (const row of (res.rows as any[]) || []) {
      const product = JSON.parse(row.payload || '{}');
      const madeAt = Date.parse(product.createdAt) || 0;
      const missing: string[] = [];
      for (const [table, field, column, word] of [
        ['units', 'unitId', 'unitId', 'unit'],
        ['categories', 'categoryId', 'categoryId', 'category'],
        ['sub_categories', 'subCategoryId', 'subCategoryId', 'sub category'],
      ]) {
        const id = Number(product[field] || 0);
        if (!id) continue;
        const found = await db.execute(`SELECT createdAt FROM ${table} WHERE id = ?`, [id]);
        const createdAt = found.rows?.[0]?.createdAt as string | undefined;
        // One made after the product cannot be the one that was chosen
        if (createdAt && (isLocalId(id) || !(Date.parse(createdAt) > madeAt))) continue;
        product[field] = null;
        missing.push(word);
        await db.execute(`UPDATE products SET ${column} = NULL WHERE id = ?`, [product.id]);
      }
      if (missing.length === 0) continue;
      if (missing.includes('unit')) product.baseUnitId = null;
      if (missing.includes('category')) {
        product.category = product.categoryName = undefined;
        await db.execute(`UPDATE products SET categoryName = NULL WHERE id = ?`, [product.id]);
      }
      await db.execute(`UPDATE outbox SET payload = ? WHERE id = ?`, [JSON.stringify(product), row.id]);
      await outboxRepo.markFailed(
        row.id,
        `The ${missing.join(' and ')} of this product did not exist. Open the product under Products, choose ${missing.length > 1 ? 'them' : 'it'} again and save.`,
      );
    }
    await syncMetadataRepo.setCursor(DONE, new Date().toISOString());
  }

  /** Products the server does not have yet: waiting to be sent, or refused by it */
  public async getUnsent(search = ''): Promise<Product[]> {
    const like = `%${search.trim()}%`;
    const res = await db.execute(
      `SELECT * FROM products
       WHERE id IN (SELECT entityId FROM outbox WHERE entityType = 'products' AND operation = 'CREATE')
         AND (name LIKE ? OR sku LIKE ? OR barcode LIKE ?)
       ORDER BY createdAt DESC`,
      [like, like, like],
    );
    return ((res.rows as any[]) || []).map((row) => this.fromRow(row));
  }

  /**
   * @param stockChanging an unsent bill or return existed when the list was requested: the server's
   * stock may not contain it, so the stock on this device (which does) is kept until the next refresh.
   */
  public async saveRawProducts(rawProducts: any[], stockChanging = false): Promise<Product[]> {
    const normalizedProducts: Product[] = [];
    const keepStock = stockChanging || (await outboxRepo.hasUnsentStockChange());

    for (const item of rawProducts) {
      const purchasePrice = item.purchasePrice !== undefined && item.purchasePrice !== null ? Number(item.purchasePrice) : Number(item.cost ?? 0);
      const wholesalePrice = item.wholesalePrice !== undefined && item.wholesalePrice !== null ? Number(item.wholesalePrice) : 0;
      const retailPrice = item.retailPrice !== undefined && item.retailPrice !== null ? Number(item.retailPrice) : Number(item.price ?? 0);
      const stockQuantity = Number(item.stockQuantity ?? item.openingStock ?? 0);
      const categoryName = item.category?.name || item.categoryName || undefined;
      const brandName = item.brand?.name || item.brandName || undefined;

      const product: Product = {
        id: Number(item.id),
        name: item.name,
        sku: item.sku || item.productCode || '',
        barcode: item.barcode || undefined,
        hsn: item.hsnCode || item.hsn || undefined,
        gst: Number(item.gst || 0),
        isPriceInclusive: Boolean(item.isPriceInclusive),
        description: item.description || undefined,
        price: retailPrice,
        cost: purchasePrice,
        purchasePrice,
        averageCost: item.averageCost !== undefined && item.averageCost !== null ? Number(item.averageCost) : undefined,
        wholesalePrice,
        retailPrice,
        categoryId: item.categoryId ? Number(item.categoryId) : undefined,
        subCategoryId: item.subCategoryId ? Number(item.subCategoryId) : undefined,
        brandId: item.brandId ? Number(item.brandId) : undefined,
        categoryName,
        brandName,
        category: item.category ? { id: Number(item.category.id), name: item.category.name } : (categoryName ? { id: Number(item.categoryId), name: categoryName } : undefined),
        brand: item.brand ? { id: Number(item.brand.id), name: item.brand.name } : (brandName ? { id: Number(item.brandId), name: brandName } : undefined),
        unitId: item.baseUnitId ? Number(item.baseUnitId) : (item.unitId ? Number(item.unitId) : undefined),
        baseUnitId: item.baseUnitId ? Number(item.baseUnitId) : (item.unitId ? Number(item.unitId) : undefined),
        subunitId: item.subUnitId ? Number(item.subUnitId) : (item.subunitId ? Number(item.subunitId) : undefined),
        subUnitId: item.subUnitId ? String(item.subUnitId) : (item.subunitId ? String(item.subunitId) : undefined),
        baseUnitName: item.baseUnit?.name || item.baseUnitName || item.unit?.name || item.unitName || undefined,
        baseUnit: item.baseUnit || undefined,
        subUnitName: item.subUnit?.name || item.subUnitName || undefined,
        subUnit: item.subUnit || undefined,
        conversionRate: item.conversionRate ? Number(item.conversionRate) : (item.subUnit?.multiplier || 1),
        lowStockThreshold: item.lowStockLevel !== undefined ? Number(item.lowStockLevel) : (item.lowStockThreshold !== undefined ? Number(item.lowStockThreshold) : undefined),
        stockQuantity,
        createdAt: item.createdAt || new Date().toISOString(),
        updatedAt: item.updatedAt || new Date().toISOString(),
        syncStatus: 'synced',
      };

      if (await tombstoneRepo.isDeleted(this.tableName, product.id)) {
        continue;
      }

      const existing = await this.getById(product.id);
      if (existing) {
        if (keepStock) product.stockQuantity = existing.stockQuantity;
        await this.update(product, false);
        const duplicateResult = await db.execute(
          `SELECT id FROM products WHERE syncStatus = 'pending_insert' AND sku = ? AND name = ? AND id != ?`,
          [product.sku, product.name, product.id],
        );
        const duplicateRow = Array.isArray(duplicateResult.rows) ? duplicateResult.rows[0] : undefined;
        if (duplicateRow) {
          await db.execute(`DELETE FROM products WHERE id = ?`, [duplicateRow.id]);
          await outboxRepo.removeForEntity('products', Number(duplicateRow.id));
          // Bills saved for the local copy belong to the server record
          await outboxRepo.rebaseEntity('products', Number(duplicateRow.id), product.id, product.id);
        }
      } else {
        const pendingResult = await db.execute(
          `SELECT id FROM products WHERE syncStatus = 'pending_insert' AND sku = ? AND name = ? LIMIT 1`,
          [product.sku, product.name],
        );
        const pendingRow = Array.isArray(pendingResult.rows) ? pendingResult.rows[0] : undefined;
        if (pendingRow && String(pendingRow.id) !== String(product.id)) {
          await db.execute(`DELETE FROM products WHERE id = ?`, [product.id]);
          await db.execute(
            `UPDATE products SET id = ?, syncStatus = 'synced' WHERE id = ?`,
            [product.id, pendingRow.id],
          );
          await outboxRepo.removeForEntity('products', Number(pendingRow.id));
          await outboxRepo.rebaseEntity('products', Number(pendingRow.id), product.id, product.id);
        } else {
          await this.insert(product, false);
        }
      }
      normalizedProducts.push(product);
    }

    if (!keepStock) await saveWarehouseStock(rawProducts);

    // Cleanup local records deleted from server
    const serverIds = rawProducts.map((x: any) => Number(x.id)).filter((id: number) => !isNaN(id) && id > 0);
    if (serverIds.length > 0) {
      const placeholders = serverIds.map(() => '?').join(',');
      await db.execute(
        `DELETE FROM products WHERE syncStatus = 'synced' AND id NOT IN (${placeholders})`,
        serverIds
      );
    }

    normalizedProducts.sort((a, b) => {
      const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
      if (timeB !== timeA) return timeB - timeA;
      return Number(b.id || 0) - Number(a.id || 0);
    });

    return [...(await this.getUnsent()), ...normalizedProducts];
  }

  public override async delete(id: number, shouldSync = true): Promise<void> {
    await db.execute(`DELETE FROM ${this.tableName} WHERE id = ?`, [id]);
    if (!shouldSync) return;
    await outboxRepo.removeForEntity(this.tableName, id);
    if (isLocalId(id)) return;
    await tombstoneRepo.add(this.tableName, id);
    await outboxRepo.add(this.tableName, id, 'DELETE');
    await this.syncNow();
  }

  async syncOutboxItem(item: OutboxItem): Promise<void> {
    if (item.operation === 'DELETE') {
      try {
        await apiClient.delete(API_ENDPOINTS.PRODUCTS.BY_ID(item.entityId));
      } catch (e: any) {
        const status = Number(e?.response?.status || 0);
        if (status === 404) return;
        // Refused: the product still exists, show it again
        if (status >= 400 && status < 500) await tombstoneRepo.remove(this.tableName, item.entityId);
        throw e;
      }
      return;
    }
    if (await tombstoneRepo.isDeleted(this.tableName, item.entityId)) return;
    const entity = item.payload ? (JSON.parse(item.payload) as Product) : await this.getById(item.entityId);
    if (!entity) throw new Error(`Product ${item.entityId} not found`);
    if (item.operation === 'CREATE' && item.lastError) {
      // The server can have saved it although its answer was lost: loading the list links the two
      await this.fetchFromApi();
      if (!(await this.getById(entity.id))) return;
    }
    await this.syncWithApi(entity, item.operation === 'CREATE' ? 'insert' : 'update');
  }

  public async fetchFromApi(): Promise<Product[]> {
    try {
      const stockChanging = await outboxRepo.hasUnsentStockChange();
      const response = await apiClient.get(API_ENDPOINTS.PRODUCTS.BASE);
      const rawProducts: any[] = response.data?.data || response.data || [];

      if (!Array.isArray(rawProducts)) return [];

      return await this.saveRawProducts(rawProducts, stockChanging);
    } catch (error) {
      console.error('Failed to fetch products from API:', error);
      return [];
    }
  }

  public override async getAll(): Promise<Product[]> {
    const res = await db.execute(
      `SELECT * FROM ${this.tableName} ORDER BY COALESCE(updatedAt, createdAt, '') DESC, id DESC`
    );
    let rawRows: any[] = [];
    if (res.rows && Array.isArray(res.rows)) {
      rawRows = res.rows;
    } else if (res.rows && typeof res.rows === 'object') {
      if ('_array' in res.rows && Array.isArray((res.rows as any)._array)) {
        rawRows = (res.rows as any)._array;
      } else if ('item' in res.rows && typeof (res.rows as any).length === 'number') {
        const len = (res.rows as any).length;
        for (let i = 0; i < len; i++) {
          rawRows.push((res.rows as any).item(i));
        }
      }
    }
    return rawRows.map((r) => this.fromRow(r));
  }

  public override async insert(entity: Product, shouldSync = true): Promise<void> {
    const now = new Date().toISOString();
    if (!entity.createdAt) entity.createdAt = now;
    entity.updatedAt = now;
    return super.insert(entity, shouldSync);
  }

  public override async update(entity: Product, shouldSync = true): Promise<void> {
    entity.updatedAt = new Date().toISOString();
    await super.update(entity, false);
    if (!shouldSync) return;
    const create = await outboxRepo.getCreate(this.tableName, entity.id);
    if (create && isSurelyUnsent(create)) {
      const { openingStock } = JSON.parse(create.payload || '{}');
      await outboxRepo.replaceCreate(create, { ...entity, openingStock });
    } else {
      await outboxRepo.add(this.tableName, entity.id, 'UPDATE', entity);
    }
    await this.syncNow();
  }

  public async getPaginated(params: {
    page?: number;
    limit?: number;
    search?: string;
    categoryId?: number;
    brandId?: number;
  }): Promise<{ data: Product[]; total: number; page: number; limit: number; totalPages: number }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.max(1, params.limit || 10);
    const offset = (page - 1) * limit;
    const search = (params.search || '').trim();
    const categoryId = params.categoryId ? Number(params.categoryId) : undefined;
    const brandId = params.brandId ? Number(params.brandId) : undefined;

    try {
      const conditions: string[] = [];
      const queryParams: any[] = [];
      if (search) {
        conditions.push(`(name LIKE ? OR sku LIKE ? OR barcode LIKE ? OR categoryName LIKE ? OR brandName LIKE ?)`);
        const pattern = `%${search}%`;
        queryParams.push(pattern, pattern, pattern, pattern, pattern);
      }
      if (categoryId && !isNaN(categoryId)) {
        conditions.push(`categoryId = ?`);
        queryParams.push(categoryId);
      }
      if (brandId && !isNaN(brandId)) {
        conditions.push(`brandId = ?`);
        queryParams.push(brandId);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const countRes = await db.execute(`SELECT COUNT(*) as totalCount FROM ${this.tableName} ${whereClause}`, queryParams);
      let total = 0;
      if (countRes?.rows && Array.isArray(countRes.rows) && countRes.rows.length > 0) {
        total = Number(countRes.rows[0].totalCount || 0);
      } else if (countRes?.rows && typeof countRes.rows === 'object') {
        const item = ('_array' in countRes.rows && countRes.rows._array?.[0]) || (typeof (countRes.rows as any).item === 'function' ? (countRes.rows as any).item(0) : countRes.rows[0]);
        total = Number(item?.totalCount || 0);
      }

      const dataRes = await db.execute(
        `SELECT * FROM ${this.tableName} ${whereClause} ORDER BY COALESCE(updatedAt, createdAt, '') DESC, id DESC LIMIT ? OFFSET ?`,
        [...queryParams, limit, offset]
      );
      
      let rawRows: any[] = [];
      if (dataRes?.rows && Array.isArray(dataRes.rows)) {
        rawRows = dataRes.rows;
      } else if (dataRes?.rows && typeof dataRes.rows === 'object') {
        if ('_array' in dataRes.rows && Array.isArray((dataRes.rows as any)._array)) {
          rawRows = (dataRes.rows as any)._array;
        } else if ('item' in dataRes.rows && typeof (dataRes.rows as any).length === 'number') {
          const len = (dataRes.rows as any).length;
          for (let i = 0; i < len; i++) {
            rawRows.push((dataRes.rows as any).item(i));
          }
        }
      }

      const items = rawRows.map((r) => this.fromRow(r));
      return {
        data: items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      };
    } catch (e) {
      console.warn('Local SQLite getPaginated failed, falling back to in-memory filter:', e);
      const all = await this.getAll();
      let filtered = all;
      if (search) {
        const s = search.toLowerCase();
        filtered = all.filter(
          (p) =>
            (p.name && p.name.toLowerCase().includes(s)) ||
            (p.sku && p.sku.toLowerCase().includes(s)) ||
            (p.barcode && p.barcode.toLowerCase().includes(s)) ||
            (p.categoryName && p.categoryName.toLowerCase().includes(s)) ||
            (p.brandName && p.brandName.toLowerCase().includes(s))
        );
      }
      if (categoryId && !isNaN(categoryId)) {
        filtered = filtered.filter((p) => Number(p.categoryId) === categoryId);
      }
      if (brandId && !isNaN(brandId)) {
        filtered = filtered.filter((p) => Number(p.brandId) === brandId);
      }
      filtered.sort((a, b) => {
        const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
        const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
        if (timeB !== timeA) return timeB - timeA;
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

  public async createDirect(data: Partial<Product>): Promise<Product> {
    const trimmedName = (data.name || '').trim();
    const sku = (data.sku || data.productCode || `SKU-${Date.now().toString().slice(-6)}`).trim();
    const retailPrice = Number(data.retailPrice ?? data.price ?? 0);
    const wholesalePrice = Number(data.wholesalePrice ?? data.retailPrice ?? data.price ?? 0);
    const purchasePrice = Number(data.purchasePrice ?? data.cost ?? 0);
    const unitId = data.unitId ? Number(data.unitId) : (data.baseUnitId ? Number(data.baseUnitId) : undefined);
    const stockQty = Number(data.stockQuantity || 0);
    const cRate = data.conversionRate && Number(data.conversionRate) > 0 ? Number(data.conversionRate) : 1;

    const payload: any = {
      name: trimmedName,
      sku,
      productCode: sku,
      price: retailPrice,
      retailPrice,
      wholesalePrice,
      cost: purchasePrice,
      purchasePrice,
      baseUnitId: unitId,
      unitId,
      conversionRate: cRate,
      stockQuantity: stockQty,
      openingStock: stockQty,
    };

    if (data.barcode) payload.barcode = data.barcode;
    if (data.hsn) payload.hsnCode = data.hsn;
    if (data.description) payload.description = data.description;
    if (data.categoryId) payload.categoryId = Number(data.categoryId);
    if (data.subCategoryId) payload.subCategoryId = Number(data.subCategoryId);
    if (data.brandId) payload.brandId = Number(data.brandId);
    if (data.lowStockThreshold !== undefined) payload.lowStockThreshold = Number(data.lowStockThreshold);
    if (data.gst !== undefined) {
      payload.gst = Number(data.gst);
      payload.isPriceInclusive = Boolean(data.isPriceInclusive);
    }
    if (data.subUnitId || data.subunitId) {
      payload.subUnitId = Number(data.subUnitId || data.subunitId);
    }

    let firstError = '';
    try {
      const response = await apiClient.post(API_ENDPOINTS.PRODUCTS.BASE, payload);
      const serverData = response.data?.data || response.data;
      const serverId = serverData?.id ? Number(serverData.id) : null;

      if (serverId && !isNaN(serverId)) {
        const entity: Product = {
          ...data,
          id: serverId,
          name: serverData.name || trimmedName,
          sku: serverData.sku || serverData.productCode || sku,
          productCode: serverData.productCode || serverData.sku || sku,
          price: serverData.retailPrice !== undefined ? Number(serverData.retailPrice) : retailPrice,
          retailPrice: serverData.retailPrice !== undefined ? Number(serverData.retailPrice) : retailPrice,
          wholesalePrice: serverData.wholesalePrice !== undefined ? Number(serverData.wholesalePrice) : wholesalePrice,
          cost: serverData.purchasePrice !== undefined ? Number(serverData.purchasePrice) : purchasePrice,
          purchasePrice: serverData.purchasePrice !== undefined ? Number(serverData.purchasePrice) : purchasePrice,
          unitId: serverData.baseUnitId ? Number(serverData.baseUnitId) : unitId,
          baseUnitId: serverData.baseUnitId ? Number(serverData.baseUnitId) : unitId,
          subUnitId: serverData.subUnitId ? String(serverData.subUnitId) : (data.subUnitId ? String(data.subUnitId) : undefined),
          subunitId: serverData.subUnitId ? Number(serverData.subUnitId) : (data.subunitId ? Number(data.subunitId) : undefined),
          conversionRate: serverData.conversionRate ? Number(serverData.conversionRate) : cRate,
          stockQuantity: serverData.stockQuantity !== undefined ? Number(serverData.stockQuantity) : stockQty,
          openingStock: serverData.openingStock !== undefined ? Number(serverData.openingStock) : stockQty,
          categoryName: serverData.category?.name || serverData.categoryName || data.categoryName,
          brandName: serverData.brand?.name || serverData.brandName || data.brandName,
          baseUnitName: serverData.baseUnitName || data.baseUnitName,
          createdAt: serverData.createdAt || new Date().toISOString(),
          updatedAt: serverData.updatedAt || new Date().toISOString(),
          syncStatus: 'synced',
        };

        const existing = await this.getById(serverId);
        if (existing) {
          await this.update(entity, false);
        } else {
          await this.insert(entity, false);
        }
        return entity;
      }
    } catch (err: any) {
      if (isRefused(err)) throw err;
      console.warn('[ProductRepository] createDirect API error, fallback to offline:', err?.message);
      firstError = String(err?.message || err);
    }

    // Offline fallback
    const sameSku = await db.execute(`SELECT id FROM products WHERE sku = ?`, [sku]);
    if (sameSku.rows?.length) throw new Error(`A product with the SKU ${sku} already exists`);
    if (data.barcode) {
      const sameBarcode = await db.execute(`SELECT name FROM products WHERE barcode = ?`, [data.barcode]);
      const other: any = sameBarcode.rows?.[0];
      if (other) throw new Error(`Barcode ${data.barcode} already belongs to "${other.name}"`);
    }
    const now = new Date().toISOString();
    const fallbackEntity: Product = {
      ...data,
      id: nextLocalId(),
      name: trimmedName,
      sku,
      productCode: sku,
      price: retailPrice,
      retailPrice,
      wholesalePrice,
      cost: purchasePrice,
      purchasePrice,
      unitId,
      baseUnitId: unitId,
      stockQuantity: stockQty,
      openingStock: stockQty,
      conversionRate: cRate,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending_insert',
    };
    await this.insert(fallbackEntity, false);
    const item = await outboxRepo.add(this.tableName, fallbackEntity.id, 'CREATE', fallbackEntity);
    await outboxRepo.updateStatus(item.id, 'PENDING', firstError);
    await this.syncNow();
    return fallbackEntity;
  }

  public async updateDirect(id: number, data: Partial<Product>): Promise<Product> {
    const existing = await this.getById(id);
    const merged: Product = { ...(existing || {}), ...data, id } as Product;
    if (await outboxRepo.getCreate(this.tableName, id)) {
      const unsent: Product = { ...merged, stockQuantity: existing?.stockQuantity ?? 0, syncStatus: 'pending_insert' };
      await this.update(unsent, true);
      return unsent;
    }
    const payload = this.toApiPayload(merged);

    try {
      const response = await apiClient.put(API_ENDPOINTS.PRODUCTS.BY_ID(id), payload);
      const serverData = response.data?.data || response.data || {};
      const updatedEntity: Product = {
        ...merged,
        ...serverData,
        id,
        updatedAt: new Date().toISOString(),
        syncStatus: 'synced',
      };
      await this.update(updatedEntity, false);
      return updatedEntity;
    } catch (err: any) {
      if (isRefused(err)) throw err;
      const fallbackEntity: Product = {
        ...merged,
        updatedAt: new Date().toISOString(),
        syncStatus: 'pending_update',
      };
      await this.update(fallbackEntity, true);
      return fallbackEntity;
    }
  }
}

export const productRepository = new ProductRepository();

