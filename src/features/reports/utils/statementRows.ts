import { getLocalDateString } from '../../../shared/utils/dateUtils';

interface Party {
  /** Opening balance of the customer or supplier itself */
  openingBalance?: number;
  /** The same with everything before the first day of the period */
  balanceBefore?: number;
  createdAt?: string;
}

interface Entry {
  id: string;
  date: string;
  particulars: string;
  debit: number | null;
  credit: number | null;
  kind: string;
  order: number;
}

/**
 * A customer or supplier statement: first what was open before the period, then every entry with the
 * balance after it. The last balance of a period is the first line of the next one. A balance below 0
 * is an advance.
 */
export function withBalance(
  rows: Entry[],
  party: Party | null | undefined,
  range: { startDate?: string },
  dueSide: 'debit' | 'credit',
): (Entry & { balance: number })[] {
  const amount = Number(party?.balanceBefore ?? party?.openingBalance ?? 0);
  // A customer that was added after its first bill was typed: the line still comes first
  const created = party?.createdAt ? getLocalDateString(party.createdAt) : '';
  const first = rows[0]?.date && rows[0].date < created ? rows[0].date : created;
  const isDebit = amount > 0 === (dueSide === 'debit');
  const opening: Entry[] = amount
    ? [
        {
          id: 'opening',
          date: range.startDate || first,
          particulars: amount > 0 ? 'Opening balance' : 'Opening balance (advance)',
          debit: isDebit ? Math.abs(amount) : null,
          credit: isDebit ? null : Math.abs(amount),
          kind: 'opening',
          order: -1,
        },
      ]
    : [];
  let balance = 0;
  return [...opening, ...rows].map((r) => {
    const change = Number(r.debit || 0) - Number(r.credit || 0);
    balance = Number((balance + (dueSide === 'debit' ? change : -change)).toFixed(2));
    return { ...r, balance };
  });
}

export const balanceText = (balance: number): string =>
  `₹${Math.abs(balance || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}${balance < 0 ? ' (advance)' : ''}`;
