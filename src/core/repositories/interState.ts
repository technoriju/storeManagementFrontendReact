import { db } from '../database/db';
import { isInterStateParty } from '../../features/settings/store/invoiceSettings.store';

/** Does a new bill of this customer or supplier carry IGST? */
export async function isInterStateBill(kind: 'customer' | 'supplier', partyId: unknown): Promise<boolean> {
  if (!Number(partyId)) return false;
  const [table, column] = kind === 'customer' ? ['customers', 'taxId'] : ['suppliers', 'gstin'];
  const res: any = await db.execute(`SELECT ${column} as gstin FROM ${table} WHERE id = ? OR backendId = ? LIMIT 1`, [
    Number(partyId),
    Number(partyId),
  ]);
  const row = (Array.isArray(res?.rows) ? res.rows : res?.rows?._array || [])[0];
  return isInterStateParty(row?.gstin);
}
