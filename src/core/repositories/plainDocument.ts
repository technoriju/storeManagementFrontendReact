import { db } from '../database/db';
import { apiClient } from '../api/api-client';
import { isLocalId } from '../../shared/utils/localId';
import { isSurelyUnsent, outboxRepo, tombstoneRepo, OutboxItem } from '../sync/outbox';

/** Quotations and purchase orders: records without effect on stock or balances. */
interface PlainDocument {
  table: string;
  itemTable: string;
  parentKey: string;
  numberKey: string;
  partyKey: string;
  endpoint: { BASE: string; BY_ID: (id: string | number) => string };
}

const syncNow = async () => {
  const { syncEngine } = await import('../sync/SyncEngine');
  await syncEngine.syncNow();
};

export const queuePlainDocument = async (doc: PlainDocument, id: number, body: any) => {
  await outboxRepo.add(doc.table, id, 'CREATE', body);
  await syncNow();
};

/** Lines as the server has them, so the document can be shown and converted offline too. */
export const saveServerItems = async (doc: PlainDocument, id: number, items: any[] = []) => {
  await db.execute(`DELETE FROM ${doc.itemTable} WHERE ${doc.parentKey} = ?`, [id]);
  for (const i of items) {
    await db.execute(
      `INSERT OR REPLACE INTO ${doc.itemTable} (
        id, ${doc.parentKey}, productId, productName, quantity, unitPrice, discount, taxAmount, unit, unitType, conversionRate, total, createdAt, updatedAt, syncStatus
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')`,
      [
        Number(i.id),
        id,
        Number(i.productId),
        i.product?.name || null,
        Number(i.quantity),
        Number(i.unitPrice),
        Number(i.discount || 0),
        Number(i.taxAmount || 0),
        i.unit || null,
        i.unitType || 'base',
        Number(i.conversionRate || 1),
        Number(i.total),
        i.createdAt || new Date().toISOString(),
        i.updatedAt || new Date().toISOString(),
      ],
    );
  }
};

export const deletePlainDocument = async (doc: PlainDocument, id: number) => {
  const local = await db.execute(`SELECT id FROM ${doc.table} WHERE id = ?`, [id]);
  // It got its server id after the list was loaded
  if (!local.rows?.length) throw new Error('This list is out of date. Refresh it and try again.');

  await db.execute(`DELETE FROM ${doc.itemTable} WHERE ${doc.parentKey} = ?`, [id]);
  await db.execute(`DELETE FROM ${doc.table} WHERE id = ?`, [id]);
  const create = await outboxRepo.getCreate(doc.table, id);
  if (create && isSurelyUnsent(create)) {
    await outboxRepo.removeForEntity(doc.table, id);
    return;
  }
  if (!create && isLocalId(id)) return;
  await tombstoneRepo.add(doc.table, id);
  await outboxRepo.add(doc.table, id, 'DELETE');
  await syncNow();
};

export const sendPlainDocument = async (doc: PlainDocument, item: OutboxItem) => {
  if (item.operation === 'DELETE') {
    try {
      await apiClient.delete(doc.endpoint.BY_ID(item.entityId));
    } catch (e: any) {
      const status = Number(e?.response?.status || 0);
      if (status === 404) return;
      // Refused: the record still exists, show it again
      if (status >= 400 && status < 500) await tombstoneRepo.remove(doc.table, item.entityId);
      throw e;
    }
    return;
  }

  const body = JSON.parse(item.payload || '{}');
  if (isLocalId(body[doc.partyKey]) || body.items.some((i: any) => isLocalId(i.productId))) {
    throw new Error(`${body[doc.numberKey]}: its customer, supplier or product is not on the server yet; will retry`);
  }
  let saved: any;
  if (item.lastError) {
    // The server can have saved it although its answer was lost
    const list = await apiClient.get<any>(doc.endpoint.BASE);
    saved = (list.data?.data || list.data || []).find(
      (x: any) => x[doc.numberKey] === body[doc.numberKey] && Number(x.grandTotal) === Number(body.grandTotal),
    );
  }
  if (!saved) {
    const response = await apiClient.post<any>(doc.endpoint.BASE, body);
    saved = response.data?.data || response.data;
  }

  const serverId = Number(saved.id);
  // The list can have loaded the same record in between
  await db.execute(`DELETE FROM ${doc.itemTable} WHERE ${doc.parentKey} = ?`, [serverId]);
  await db.execute(`DELETE FROM ${doc.table} WHERE id = ?`, [serverId]);
  await db.execute(`UPDATE ${doc.table} SET id = ?, syncStatus = 'synced' WHERE id = ?`, [serverId, item.entityId]);
  await db.execute(`UPDATE ${doc.itemTable} SET ${doc.parentKey} = ?, syncStatus = 'synced' WHERE ${doc.parentKey} = ?`, [
    serverId,
    item.entityId,
  ]);
  await outboxRepo.rebaseEntity(doc.table, item.entityId, serverId, serverId);
};
