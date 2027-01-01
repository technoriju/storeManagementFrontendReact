import { Payment } from '../../types/models';
import { CrudConfig, OfflineCrudRepository, endpointFor, idOf, now } from './OfflineCrudRepository';
import { db } from '../database/db';
import { apiClient } from '../api/api-client';
import { isSurelyUnsent, outboxRepo, tombstoneRepo } from '../sync/outbox';
import { isLocalId } from '../../shared/utils/localId';
import { assertYearOpen } from './yearLock';
import { PartyKind, changePartyBalance, payOpenBills, paymentImpact } from './partyLedger';

const config: CrudConfig<Payment> = {
  tableName: 'payments',
  entityType: 'payments',
  endpoint: endpointFor('PAYMENTS'),
  columns: 'id, backendId, amount, method, type, reference, notes, customerId, supplierId, purchaseId, paidAt, createdAt, updatedAt, syncStatus',
  placeholders: '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?',
  updateSet: 'backendId = ?, amount = ?, method = ?, type = ?, reference = ?, notes = ?, customerId = ?, supplierId = ?, purchaseId = ?, paidAt = ?, createdAt = ?, updatedAt = ?, syncStatus = ?',
  toRow: (e) => [
    e.id,
    e.backendId || null,
    e.amount,
    e.method,
    e.type,
    e.reference || null,
    e.notes || null,
    e.customerId || null,
    e.supplierId || null,
    e.purchaseId || null,
    e.paidAt || null,
    e.createdAt || now(),
    e.updatedAt || now(),
    e.syncStatus || 'synced',
  ],
  fromRow: (r) => ({
    id: r.id,
    backendId: r.backendId || undefined,
    amount: Number(r.amount),
    method: r.method,
    type: r.type,
    reference: r.reference || undefined,
    notes: r.notes || undefined,
    customerId: r.customerId || undefined,
    supplierId: r.supplierId || undefined,
    purchaseId: r.purchaseId || undefined,
    paidAt: r.paidAt || undefined,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    syncStatus: r.syncStatus,
  }),
  normalize: (r) => ({
    id: idOf(r),
    backendId: idOf(r),
    amount: Number(r.amount || 0),
    method: (r.method || r.paymentMethod || 'cash').toLowerCase(),
    type: r.type || 'receive',
    reference: r.reference || r.referenceNumber || undefined,
    notes: r.notes || undefined,
    customerId: r.customerId ? Number(r.customerId) : undefined,
    supplierId: r.supplierId ? Number(r.supplierId) : undefined,
    purchaseId: r.purchaseId ? Number(r.purchaseId) : undefined,
    paidAt: r.paymentDate || undefined,
    createdAt: r.createdAt || r.paymentDate || now(),
    updatedAt: r.updatedAt || now(),
    syncStatus: 'synced',
  }),
  payload: (e) => {
    // A payment for a customer/supplier created offline waits until that party is on the server
    // (its id is rebased then); it must not be sent with a temporary id (audit MOB-02/MOB-09)
    const isTemp = (v: any) => v !== undefined && v !== null && v !== '' && (Number(v) <= 0 || Number(v) >= 1000000000000);
    if (isTemp(e.customerId) || isTemp(e.supplierId)) {
      throw new Error(`Payment ${e.id}: customer/supplier is not synced yet; will retry`);
    }
    return {
    amount: Number(e.amount),
    paymentMethod: e.method,
    method: e.method,
    type: e.type,
    referenceNumber: e.reference,
    reference: e.reference,
    notes: e.notes,
    customerId: e.customerId,
    supplierId: e.supplierId,
    // The day the money was paid, not the day it reached the server (a payment saved offline on
    // 31 March must not land in the next financial year)
    paymentDate: e.paidAt || e.createdAt,
    // Idempotency key: a retried create never records the same payment twice (audit MOB-06)
    clientRequestId: (e as any).clientRequestId || `pay:${e.id}`,
    };
  },
};

export class PaymentRepository extends OfflineCrudRepository<Payment> {
  constructor() {
    super(config);
  }

  /**
   * The one place where a payment changes the local balance. Screens must not do it again: the
   * payment form did, so receiving 500 on a due of 500 showed an advance of 500.
   */
  public override async insert(entity: Payment, shouldSync = true) {
    // Before the payment is queued: once it is sent, the balance from the server includes it
    if (shouldSync) await this.applyToLedger(entity, 1);
    await super.insert(entity, shouldSync);
  }

  /** Amount, method, reference or notes of a saved payment. The party and the direction stay. */
  public override async update(entity: Payment, shouldSync = true) {
    if (!shouldSync) return super.update(entity, false);
    const stored = await this.getById(entity.id);
    if (!stored) throw new Error('This list is out of date. Refresh it and try again.');
    await assertYearOpen(stored.paidAt || stored.createdAt);
    const create = await outboxRepo.getCreate(config.entityType, entity.id);
    if (create && !isSurelyUnsent(create)) {
      throw new Error('This payment is still being sent to the server. Change it after it is synced.');
    }
    if (!create && isLocalId(entity.id)) {
      throw new Error('This payment belongs to a bill that is not on the server yet. Change it on the bill.');
    }

    const changed: Payment = { ...stored, ...entity, updatedAt: now() };
    for (const [kind, partyId] of [['customer', stored.customerId], ['supplier', stored.supplierId]] as Array<[PartyKind, any]>) {
      if (!partyId) continue;
      const more = paymentImpact(kind, changed) - paymentImpact(kind, stored);
      await changePartyBalance(kind, partyId, more);
      // A smaller payment leaves a bill open again: the server knows which one, the next refresh shows it
      if (more < 0) await payOpenBills(kind, partyId, -more);
    }
    if (!create) return super.update(changed, true);
    await super.update({ ...changed, syncStatus: 'pending_insert' }, false);
    await outboxRepo.replaceCreate(create, changed);
  }

  public override async delete(entityOrId: number | string | Payment, shouldSync = true) {
    if (shouldSync) {
      const id = typeof entityOrId === 'object' ? entityOrId.id : Number(entityOrId);
      const stored = await this.getById(Number(id));
      if (stored) {
        await assertYearOpen(stored.paidAt || stored.createdAt);
        await this.applyToLedger(stored, -1);
      }
    }
    await super.delete(entityOrId, shouldSync);
  }

  private async applyToLedger(entity: Payment, sign: 1 | -1): Promise<void> {
    if (!(Number(entity.amount || 0) > 0)) return;
    for (const [kind, partyId] of [['customer', entity.customerId], ['supplier', entity.supplierId]] as Array<[PartyKind, any]>) {
      if (!partyId) continue;
      try {
        const impact = paymentImpact(kind, entity);
        await changePartyBalance(kind, partyId, sign * impact);
        if (sign === 1 && impact < 0) await payOpenBills(kind, partyId, -impact);
      } catch (err) {
        console.warn(`Failed to apply local ${kind} ledger adjustment:`, err);
      }
    }
  }

  private extractRows(results: any): any[] {
    let rawRows: any[] = [];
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
        try { rawRows = Array.from(results.rows as any); } catch {}
      }
    } else if (Array.isArray(results)) {
      rawRows = results;
    }
    return rawRows;
  }

  public async getByCustomerId(customerId: string | number): Promise<Payment[]> {
    try {
      const results = await db.execute(
        `SELECT * FROM ${this.tableName} WHERE customerId = ? ORDER BY createdAt DESC`,
        [customerId]
      );
      return this.extractRows(results).map((row) => this.fromRow(row));
    } catch (error) {
      throw error;
    }
  }

  public async getBySupplierId(supplierId: string | number): Promise<Payment[]> {
    try {
      const results = await db.execute(
        `SELECT * FROM ${this.tableName} WHERE supplierId = ? ORDER BY createdAt DESC`,
        [supplierId]
      );
      return this.extractRows(results).map((row) => this.fromRow(row));
    } catch (error) {
      throw error;
    }
  }

  public async getCustomerPayments(): Promise<Payment[]> {
    try {
      const results = await db.execute(
        `SELECT * FROM ${this.tableName} WHERE customerId IS NOT NULL OR type = 'receive' ORDER BY createdAt DESC`
      );
      return this.extractRows(results).map((row) => this.fromRow(row));
    } catch (error) {
      throw error;
    }
  }

  public async getSupplierPayments(): Promise<Payment[]> {
    try {
      const results = await db.execute(
        `SELECT * FROM ${this.tableName} WHERE supplierId IS NOT NULL OR type = 'pay' ORDER BY createdAt DESC`
      );
      return this.extractRows(results).map((row) => this.fromRow(row));
    } catch (error) {
      throw error;
    }
  }

  public override async fetchFromApi(): Promise<Payment[]> {
    try {
      const response = await apiClient.get<any>(config.endpoint.BASE);
      const extractList = (data: any): any[] => {
        if (Array.isArray(data)) return data;
        if (!data || typeof data !== 'object') return [];
        for (const key of ['data', 'items', 'results', 'rows', 'records']) {
          if (data[key]) {
            const found = extractList(data[key]);
            if (found.length) return found;
          }
        }
        for (const val of Object.values(data)) {
          if (Array.isArray(val)) return val;
        }
        return [];
      };

      const rawList = extractList(response.data);
      if (!Array.isArray(rawList)) return await this.getAll();

      const waiting = new Set(
        (await outboxRepo.getAll()).filter((i) => i.entityType === config.entityType).map((i) => Number(i.entityId)),
      );
      const serverIds: number[] = [];
      for (const raw of rawList) {
        if (!raw.id) continue;
        if (raw.deletedAt) continue;
        const item = config.normalize(raw);
        const serverId = Number(item.id);
        serverIds.push(serverId);

        // Deleted here, the server does not know yet
        if (await tombstoneRepo.isDeleted(config.entityType, serverId)) continue;

        const existing = await super.getById(serverId);

        if (existing) {
          // Changed here, the server does not know yet
          if (!waiting.has(serverId)) await super.update(item, false);
        } else {
          await super.insert(item, false);
        }
      }

      // Cleanup local records marked synced that were deleted from server
      if (serverIds.length > 0) {
        const placeholders = serverIds.map(() => '?').join(',');
        await db.execute(
          `DELETE FROM ${this.tableName} WHERE syncStatus = 'synced' AND id NOT IN (${placeholders})`,
          serverIds
        );
      } else {
        await db.execute(`DELETE FROM ${this.tableName} WHERE syncStatus = 'synced'`);
      }

      // Payments of a bill saved on this device are only shown until the bill is on the server,
      // which then sends the real payment. Payments waiting in the outbox stay.
      await db.execute(
        `DELETE FROM ${this.tableName} WHERE syncStatus != 'synced'
         AND id NOT IN (SELECT entityId FROM outbox WHERE entityType = 'payments')
         AND NOT EXISTS (SELECT 1 FROM sales s WHERE s.invoiceNumber = ${this.tableName}.reference AND s.syncStatus != 'synced')
         AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.invoiceNumber = ${this.tableName}.reference AND p.syncStatus != 'synced')`
      );

      return await this.getAll();
    } catch (error) {
      console.warn('[PaymentRepository] fetchFromApi error (offline):', error);
      return await this.getAll();
    }
  }
}

export const paymentRepository = new PaymentRepository();
