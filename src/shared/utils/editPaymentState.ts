type PaymentStatus = 'Paid' | 'Partial' | 'Unpaid';

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const positive = (n: any) => Math.max(0, Number(n) || 0);

/**
 * Payment part of the sale / purchase form. The form measures payment against the bill plus the
 * previous due shown on it, less the advance it uses and less what was already received for the
 * bill through the Payments screen.
 */
export function billPayment(o: {
  total: number;
  previousDue: number;
  advancePayment: number;
  otherReceipts?: number;
  status: PaymentStatus;
  amount: string | number;
}): { cash: number; payable: number; received: number; due: number } {
  const total = positive(o.total);
  const advanceUsed = Math.min(positive(o.advancePayment), total);
  const other = Math.min(positive(o.otherReceipts), round(total - advanceUsed));
  const payable = round(total + positive(o.previousDue) - advanceUsed - other);
  const cash = o.status === 'Paid' ? payable : o.status === 'Partial' ? round(positive(o.amount)) : 0;
  return {
    cash,
    payable,
    received: round(cash + advanceUsed + other),
    due: Math.max(0, round(payable - cash)),
  };
}

/**
 * Payment status / amount to show when a saved sale or purchase is opened for editing.
 *
 * "Amount Paid" is the cash taken with the bill. The stored paymentStatus cannot be used: the
 * server rates the bill alone, so a bill whose payment also covered previous due comes back
 * "Paid" although the form's total is still partly due. What later receipts paid on the bill is
 * returned as `otherReceipts`: choosing "Paid" must not collect that money a second time.
 */
export function editPaymentState(o: {
  paid: number;
  cashReceived?: number | null;
  total: number;
  previousDue: number;
  advancePayment: number;
}): { status: PaymentStatus; amountReceived: string; otherReceipts: number } {
  const paid = positive(o.paid);
  const total = positive(o.total);
  const advanceUsed = Math.min(positive(o.advancePayment), total);
  const cash =
    o.cashReceived !== undefined && o.cashReceived !== null
      ? round(positive(o.cashReceived))
      : Math.max(0, round(paid - advanceUsed));
  const otherReceipts = Math.max(0, round(Math.min(paid, total) - Math.min(total, cash + advanceUsed)));
  const { payable } = billPayment({ ...o, otherReceipts, status: 'Unpaid', amount: 0 });

  const status = total + positive(o.previousDue) > 0 && cash >= payable - 0.005 ? 'Paid' : cash > 0 ? 'Partial' : 'Unpaid';
  return { status, amountReceived: cash > 0 ? String(cash) : '', otherReceipts };
}
