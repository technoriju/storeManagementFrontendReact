import { useEffect, useState } from 'react';
import { BillSeries, showBillNumber, takeBillNumber } from './billSeries';

/** Number field of a new bill: the next number of this device, unless the user types another one. */
export function useBillNumber(series: BillSeries, date: string, active: boolean) {
  const [typed, setTyped] = useState<string | null>(null);
  const [next, setNext] = useState('');

  useEffect(() => {
    if (!active) return;
    let current = true;
    showBillNumber(series, date).then((n) => current && setNext(n), () => undefined);
    return () => {
      current = false;
    };
  }, [series, date, active]);

  return {
    number: typed ?? next,
    setNumber: setTyped,
    /** Offer the next number again */
    reset: () => setTyped(null),
    /** The number to save: what the user typed, or the next one, which is then used up */
    take: async () => (typed?.trim() ? typed : takeBillNumber(series, date, next)),
  };
}
