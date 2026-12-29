import {
  advanceOnBill,
  billImpact,
  billState,
  cashOnBill,
  changePartyBalance,
  partiesWithUnsyncedMoney,
  payOpenBills,
  paymentImpact,
  receivedOnBill,
  setPartyBalanceFromServer,
} from '../src/core/repositories/partyLedger';
import { db } from '../src/core/database/db';

jest.mock('../src/core/database/db', () => ({ db: { execute: jest.fn() } }));
const execute = db.execute as jest.Mock;

describe('party balance rules', () => {
  beforeEach(() => execute.mockReset().mockResolvedValue({ rows: [] }));

  it('due 500 and 500 paid gives 0, not an advance of 500', () => {
    const due = billImpact({ total: 500, paid: 0, status: 'Completed' });
    expect(due + paymentImpact('customer', { amount: 500, type: 'receive' })).toBe(0);
    expect(due + paymentImpact('supplier', { amount: 500, type: 'pay' })).toBe(0);
  });

  it('an advance used on a bill is not cash', () => {
    const bill = { total: 1000, paid: 1000, advancePayment: 400, showPreviousBalance: true, status: 'Completed' };
    expect(advanceOnBill(bill)).toBe(400);
    expect(cashOnBill(bill)).toBe(600);
    // The advance of 400 (balance -400) is used up: -400 + 400 = 0
    expect(billImpact(bill)).toBe(400);
  });

  it('an unticked advance is not used', () => {
    const bill = { total: 1000, paid: 1000, advancePayment: 400, showPreviousBalance: false, status: 'Completed' };
    expect(cashOnBill(bill)).toBe(1000);
    expect(billImpact(bill)).toBe(0);
  });

  it('money for the previous due lowers the balance although the bill is only 460', () => {
    const bill = { total: 460, paid: 460, cashReceived: 660, previousDue: 1660, showPreviousBalance: true, status: 'Completed' };
    expect(billImpact(bill)).toBe(-200);
    expect(receivedOnBill(bill)).toBe(660);
  });

  it('a draft or quotation does not change the balance', () => {
    expect(billImpact({ total: 900, paid: 0, status: 'Pending' })).toBe(0);
  });

  it('a bill is never paid above its total', () => {
    expect(billState(400, 600)).toEqual({ paid: 400, due: 0, paymentStatus: 'Paid' });
    expect(billState(400, 100)).toEqual({ paid: 100, due: 300, paymentStatus: 'Partial' });
    expect(billState(400, 0)).toEqual({ paid: 0, due: 400, paymentStatus: 'Unpaid' });
  });

  it('changes the balance by a difference and never resets it', async () => {
    await changePartyBalance('customer', 7, -250);
    expect(execute.mock.calls[0][0]).toContain('COALESCE(outstandingBalance, 0) + ?');
    expect(execute.mock.calls[0][1]).toEqual([-250, 7, 7]);
    execute.mockClear();
    await changePartyBalance('customer', 7, 0);
    expect(execute).not.toHaveBeenCalled();
  });

  it('extra money pays the oldest open bills first', async () => {
    execute.mockResolvedValueOnce({
      rows: [
        { id: 1, total: 300, paid: 0, due: 300, status: 'Completed' },
        { id: 2, total: 100, paid: 0, due: 100, status: 'Pending' },
        { id: 3, total: 500, paid: 100, due: 400, status: 'Completed' },
      ],
    });
    await payOpenBills('customer', 7, 350);
    expect(execute.mock.calls.slice(1).map((c) => c[1])).toEqual([
      [300, 0, 'Paid', 1],
      [150, 350, 'Partial', 3],
    ]);
  });

  it('keeps the local balance while a bill of that customer is still unsent', async () => {
    execute.mockImplementation(async (sql: string) =>
      sql.includes('FROM outbox')
        ? { rows: [{ entityType: 'sales', entityId: -5, payload: JSON.stringify({ sale: { customerId: 7 } }) }] }
        : { rows: [] },
    );
    expect(await partiesWithUnsyncedMoney('customer')).toEqual(new Set([7]));
    await setPartyBalanceFromServer('customer', 7, 0);
    expect(execute.mock.calls.some((c) => String(c[0]).startsWith('UPDATE'))).toBe(false);
    await setPartyBalanceFromServer('customer', 8, 0);
    expect(execute.mock.calls.some((c) => String(c[0]).startsWith('UPDATE'))).toBe(true);
  });
});
