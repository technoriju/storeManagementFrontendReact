import { apiClient } from '../api/api-client';

/**
 * Server id of a bill that the user named by its number. The number is searched and not put into the
 * address: it can contain "/", which many web servers refuse there.
 */
export async function idOnServer(base: string, idOrNumber: number | string): Promise<number | string | null> {
  const term = String(idOrNumber).trim();
  if (/^-?\d+$/.test(term)) return term;
  const body = (await apiClient.get<any>(base, { params: { search: term } })).data;
  const list = [body, body?.data, body?.data?.data].find(Array.isArray) || [];
  const ids = list
    .filter((bill: any) => String(bill.invoiceNumber || '').trim().toUpperCase() === term.toUpperCase())
    .map((bill: any) => Number(bill.id));
  // A supplier can use a number again in the next financial year: the newest bill is meant
  return ids.length > 0 ? Math.max(...ids) : null;
}
