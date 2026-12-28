import { getLocalDateString } from '../../../shared/utils/dateUtils';

/**
 * First line of a customer or supplier statement: the balance before the first bill. Only when the
 * period contains the day the party was added.
 */
export function openingRow(
  party: { openingBalance?: number; createdAt?: string } | null | undefined,
  range: { startDate?: string; endDate?: string },
  dueSide: 'debit' | 'credit',
) {
  const amount = Number(party?.openingBalance || 0);
  if (!amount) return [];
  const date = party?.createdAt ? getLocalDateString(party.createdAt) : '';
  if ((range.startDate && date < range.startDate) || (range.endDate && date > range.endDate)) return [];
  const isDebit = amount > 0 === (dueSide === 'debit');
  return [
    {
      id: 'opening',
      date,
      particulars: amount > 0 ? 'Opening balance' : 'Opening balance (advance)',
      debit: isDebit ? Math.abs(amount) : (null as number | null),
      credit: isDebit ? (null as number | null) : Math.abs(amount),
      kind: 'opening',
      order: -1,
    },
  ];
}
