/**
 * Payment status / amount to show when a saved sale or purchase is opened for editing.
 *
 * The form measures payment against the bill plus any previous due it carried, and its
 * "Amount Paid" field holds the cash only (an applied advance is added on save). The stored
 * paymentStatus cannot be used: the server rates the bill alone, so a bill whose payment also
 * covered previous due comes back "Paid" although the form's total is still partly due.
 */
export function editPaymentState(o: {
  paid: number;
  total: number;
  previousDue: number;
  advancePayment: number;
}): { status: 'Paid' | 'Partial' | 'Unpaid'; amountReceived: string } {
  const paid = Number(o.paid) || 0;
  const total = Number(o.total) || 0;
  const prevDue = Math.max(0, Number(o.previousDue) || 0);
  const advanceUsed = prevDue > 0 ? 0 : Math.min(Math.max(0, Number(o.advancePayment) || 0), total);
  const payable = total + prevDue;
  const cash = Math.max(0, Number((paid - advanceUsed).toFixed(2)));

  const status =
    payable > 0 && paid >= payable - 0.005 ? 'Paid' : cash > 0 ? 'Partial' : 'Unpaid';
  return { status, amountReceived: cash > 0 ? String(cash) : '' };
}
