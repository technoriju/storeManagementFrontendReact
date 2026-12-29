import { db } from '../database/db';

/**
 * Local (offline) balance of a customer / supplier. Same rule as the server:
 * balance = posted bills - returns - payments, and a balance correction is an amount of its own.
 * Every bill or payment changes the balance by its own effect only; the balance is never reset
 * to the "previous due" shown on a bill, and a negative balance (a real advance) is kept.
 */
export type PartyKind = 'customer' | 'supplier';

const SIDES = {
  customer: {
    table: 'customers',
    partyKey: 'customerId',
    docs: 'sales',
    docPayload: 'sale',
    moneyEntities: ['sales', 'sale_returns', 'payments'],
    // Payment direction that settles what the party owes / is owed
    settles: 'receive',
  },
  supplier: {
    table: 'suppliers',
    partyKey: 'supplierId',
    docs: 'purchases',
    docPayload: 'purchase',
    moneyEntities: ['purchases', 'purchase_returns', 'payments'],
    settles: 'pay',
  },
} as const;

export const money = (n: any): number => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

const rowsOf = (res: any): any[] => {
  const rows = res?.rows;
  if (Array.isArray(rows)) return rows;
  if (Array.isArray(rows?._array)) return rows._array;
  return [];
};

export const isPosted = (status: any): boolean =>
  ['completed', 'received'].includes(String(status || '').toLowerCase());

export interface BillMoney {
  total?: any;
  paid?: any;
  cashReceived?: any;
  status?: any;
  previousDue?: any;
  advancePayment?: any;
  showPreviousBalance?: any;
}

/** Part of the advance shown on a bill that the bill can use. */
export const advanceOnBill = (bill: BillMoney): number =>
  bill.showPreviousBalance
    ? Math.min(Math.max(0, Number(bill.advancePayment || 0)), Math.max(0, Number(bill.total || 0)))
    : 0;

/** Money taken with the bill itself. Rows saved before `cashReceived` existed only have `paid`. */
export const cashOnBill = (bill: BillMoney): number =>
  bill.cashReceived !== undefined && bill.cashReceived !== null
    ? money(bill.cashReceived)
    : Math.max(0, money(Number(bill.paid || 0) - advanceOnBill(bill)));

/**
 * Amount received on a bill together with the previous due / advance shown on it, as printed on
 * the invoice. `paid` alone is what was applied to this bill, so it leaves out money that paid
 * the previous due.
 */
export const receivedOnBill = (bill: BillMoney): number =>
  bill.showPreviousBalance
    ? Math.max(Number(bill.paid || 0), money(cashOnBill(bill) + advanceOnBill(bill)))
    : Number(bill.paid || 0);

/** paid / due / paymentStatus of a bill settled by an advance and by cash. */
export const billState = (total: any, applied: any) => {
  const t = Math.max(0, money(total));
  const paid = Math.min(t, Math.max(0, money(applied)));
  const due = money(t - paid);
  const paymentStatus: 'Paid' | 'Partial' | 'Unpaid' =
    due < 0.005 && t > 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
  return { paid, due, paymentStatus };
};

/** What a bill adds to the balance of its party. */
export const billImpact = (bill: BillMoney): number =>
  money((isPosted(bill.status) ? Number(bill.total || 0) : 0) - cashOnBill(bill));

/** What a payment adds to the balance of its party. */
export const paymentImpact = (kind: PartyKind, payment: { amount?: any; type?: any }): number => {
  const type = String(payment.type || '').toLowerCase();
  const isSettling = type === SIDES[kind].settles || type === `${SIDES[kind].settles}d` || (kind === 'supplier' && type === 'paid');
  return money(isSettling ? -Number(payment.amount || 0) : Number(payment.amount || 0));
};

export async function changePartyBalance(kind: PartyKind, partyId: any, delta: number): Promise<void> {
  const id = Number(partyId || 0);
  if (!id || Math.abs(money(delta)) < 0.005) return;
  await db.execute(
    `UPDATE ${SIDES[kind].table} SET outstandingBalance = ROUND(COALESCE(outstandingBalance, 0) + ?, 2) WHERE id = ? OR backendId = ?`,
    [money(delta), id, id],
  );
}

/** Money without a bill of its own pays the oldest open bills first, like on the server. */
export async function payOpenBills(
  kind: PartyKind,
  partyId: any,
  amount: number,
  exceptBillId?: number,
): Promise<void> {
  const side = SIDES[kind];
  let left = money(amount);
  if (left <= 0 || !partyId) return;
  const res = await db.execute(
    `SELECT id, total, paid, due, status FROM ${side.docs} WHERE ${side.partyKey} = ? AND due > 0 ORDER BY date ASC, id ASC`,
    [Number(partyId)],
  );
  for (const bill of rowsOf(res)) {
    if (left <= 0) break;
    if (!isPosted(bill.status) || Number(bill.id) === Number(exceptBillId)) continue;
    const use = Math.min(money(bill.due), left);
    const paid = money(Number(bill.paid || 0) + use);
    const due = money(Number(bill.due) - use);
    await db.execute(`UPDATE ${side.docs} SET paid = ?, due = ?, paymentStatus = ? WHERE id = ?`, [
      paid,
      due,
      due < 0.005 ? 'Paid' : 'Partial',
      bill.id,
    ]);
    left = money(left - use);
  }
}

/**
 * Customers / suppliers with bills, returns or payments on this device that the server has not
 * received yet. The balance from the server does not include those, so it must not replace the
 * local one until they are sent.
 */
export async function partiesWithUnsyncedMoney(
  kind: PartyKind,
  except?: { entityType: string; entityId: number },
): Promise<Set<number>> {
  const side = SIDES[kind];
  const found = new Set<number>();
  try {
    const res = await db.execute(
      `SELECT entityType, entityId, payload FROM outbox
       WHERE entityType IN (${side.moneyEntities.map(() => '?').join(', ')}) AND status != 'FAILED'`,
      [...side.moneyEntities],
    );
    for (const row of rowsOf(res)) {
      if (except && row.entityType === except.entityType && Number(row.entityId) === Number(except.entityId)) continue;
      try {
        const payload = JSON.parse(row.payload || 'null') || {};
        const doc = payload[side.docPayload] || payload.saleReturn || payload.purchaseReturn || payload.return || payload;
        const id = Number(doc?.[side.partyKey] || 0);
        if (id) found.add(id);
      } catch {}
    }
  } catch {}
  return found;
}

/** Take over the balance the server sent, unless this device still has unsent money for the party. */
export async function setPartyBalanceFromServer(
  kind: PartyKind,
  partyId: any,
  balance: any,
  except?: { entityType: string; entityId: number },
): Promise<void> {
  const id = Number(partyId || 0);
  if (!id || balance === undefined || balance === null || isNaN(Number(balance))) return;
  if ((await partiesWithUnsyncedMoney(kind, except)).has(id)) return;
  await db.execute(`UPDATE ${SIDES[kind].table} SET outstandingBalance = ? WHERE id = ? OR backendId = ?`, [
    Number(balance),
    id,
    id,
  ]);
}
