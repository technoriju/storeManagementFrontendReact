import AsyncStorage from '@react-native-async-storage/async-storage';

/** A real SQLite database in memory, with the tables of the app */
const mockSql: { db?: any } = {};
jest.mock('@op-engineering/op-sqlite', () => ({
  open: () => ({
    execute: async (sql: string, params: any[] = []) => {
      const statement = mockSql.db.prepare(sql);
      statement.bind(params.map((p: any) => (p === undefined ? null : typeof p === 'boolean' ? Number(p) : p)));
      const rows: any[] = [];
      while (statement.step()) rows.push(statement.getAsObject());
      statement.free();
      return { rows };
    },
  }),
  openAsync: jest.fn(),
}));
jest.mock('../src/core/api/api-client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() },
}));

import { apiClient } from '../src/core/api/api-client';
import { db, initializeDatabase } from '../src/core/database/db';
import { registerDevice, showBillNumber, takeBillNumber } from '../src/core/device/billSeries';
import { expenseRepository } from '../src/core/repositories/ExpenseRepository';
import { idOnServer } from '../src/core/repositories/idOnServer';
import { paymentRepository } from '../src/core/repositories/PaymentRepository';
import { purchaseRepository } from '../src/core/repositories/PurchaseRepository';
import { saleRepository } from '../src/core/repositories/SaleRepository';
import { settingRepository, YEAR_LOCK_KEY } from '../src/core/repositories/SettingRepository';
import { assertYearOpen } from '../src/core/repositories/yearLock';
import { computePresetDates } from '../src/features/reports/components/DateFilterBar';
import { offlineAnnualReport, offlineProfitSummary } from '../src/features/reports/services/offlineProfit';
import { ReportsService } from '../src/features/reports/services/reports.service';
import { withBalance } from '../src/features/reports/utils/statementRows';
import { openingValue } from '../src/shared/components/forms/OpeningBalanceField';
import { getLocalDateString } from '../src/shared/utils/dateUtils';
import { financialYearDates, financialYearLabel, financialYearOf } from '../src/shared/utils/financialYear';

const api = apiClient as unknown as Record<'get' | 'post' | 'put' | 'delete', jest.Mock>;
const rows = async (sql: string, params: any[] = []) => (await db.execute(sql, params)).rows as any[];

beforeEach(async () => {
  const SQL = await require('sql.js')();
  mockSql.db = new SQL.Database();
  initializeDatabase();
  await AsyncStorage.clear();
  for (const call of Object.values(api)) call.mockReset().mockRejectedValue(new Error('no internet'));
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  // Jest cannot load the sync engine while a test runs
  jest.spyOn(purchaseRepository as any, 'requestSync').mockImplementation(() => undefined);
  jest.spyOn(saleRepository as any, 'requestSync').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('financial year', () => {
  it('runs from 1 April to 31 March', () => {
    expect(financialYearOf('2027-03-31')).toBe(2026);
    expect(financialYearOf('2027-04-01')).toBe(2027);
    expect(financialYearLabel(2026)).toBe('2026-27');
    expect(financialYearLabel(2099)).toBe('2099-00');
    expect(financialYearDates(2026)).toEqual({ startDate: '2026-04-01', endDate: '2027-03-31' });
  });

  it('is what the date filter means with a year', () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-02-10T12:00:00'));
    expect(computePresetDates('year')).toMatchObject({ startDate: '2026-04-01', endDate: '2027-03-31' });
    expect(computePresetDates('last_year')).toMatchObject({ startDate: '2025-04-01', endDate: '2026-03-31' });
  });
});

describe('bill numbers of a device', () => {
  const register = async (number: number) => {
    api.post.mockResolvedValueOnce({ data: { data: { number } } });
    await registerDevice();
  };
  const bill = (invoiceNumber: string) =>
    db.execute(
      `INSERT INTO sales (invoiceNumber, date, subtotal, discount, gst, total, status, paymentStatus, createdAt, updatedAt) VALUES (?, '2027-04-01', 1, 0, 0, 1, 'Completed', 'Paid', 'x', 'x')`,
      [invoiceNumber],
    );

  it('go up by one, start again on 1 April and fit into 16 letters', async () => {
    await register(3);
    expect(await takeBillNumber('S', '2027-03-31')).toBe('S3/26-27/00001');
    expect(await takeBillNumber('S', '2027-03-31')).toBe('S3/26-27/00002');
    expect(await takeBillNumber('S', '2027-04-01')).toBe('S3/27-28/00001');
    expect(await takeBillNumber('S', '2027-03-30')).toBe('S3/26-27/00003');
    expect(await takeBillNumber('SR', '2027-04-01')).toBe('SR3/27-28/00001');
    await register(999);
    expect((await takeBillNumber('SR', '2027-04-01')).length).toBeLessThanOrEqual(16);
  });

  it('are only shown in the form until the bill is saved', async () => {
    await register(1);
    expect(await showBillNumber('S', '2027-04-01')).toBe('S1/27-28/00001');
    expect(await showBillNumber('S', '2027-04-01')).toBe('S1/27-28/00001');
    expect(await takeBillNumber('S', '2027-04-01')).toBe('S1/27-28/00001');
    expect(await showBillNumber('S', '2027-04-01')).toBe('S1/27-28/00002');
  });

  it('are never given twice: not at the same moment, not after a bill was deleted or the browser was cleared', async () => {
    await register(1);
    const both = await Promise.all([takeBillNumber('S', '2027-04-01'), takeBillNumber('S', '2027-04-01')]);
    expect(both).toEqual(['S1/27-28/00001', 'S1/27-28/00002']);
    // No bill 2 in the table, as after deleting it
    expect(await takeBillNumber('S', '2027-04-01')).toBe('S1/27-28/00003');
    await bill('S1/27-28/00007');
    await bill('S11/27-28/00090');
    expect(await takeBillNumber('S', '2027-04-01')).toBe('S1/27-28/00008');
  });

  it('stay the old random ones until the server gave this device its number', async () => {
    const shown = await showBillNumber('S', '2027-04-01');
    expect(shown).toMatch(/^SL/);
    expect(await takeBillNumber('S', '2027-04-01', shown)).toBe(shown);
  });

  it('keep the same device number when the server is asked again', async () => {
    await register(4);
    await register(4);
    const [first, second] = api.post.mock.calls.map(([, body]) => body.deviceToken);
    expect(first).toBe(second);
    await registerDevice(); // no internet
    expect(await takeBillNumber('S', '2027-04-01')).toBe('S4/27-28/00001');
  });
});

describe('closed year on this device', () => {
  beforeEach(() => settingRepository.set(YEAR_LOCK_KEY, JSON.stringify({ closedYear: 2025 })));

  it('refuses the days up to 31 March, also when only the old date is in it', async () => {
    await expect(assertYearOpen('2026-03-31')).rejects.toThrow('2025-26 is closed');
    await expect(assertYearOpen('2024-05-01')).rejects.toThrow('2024-25 is closed');
    await expect(assertYearOpen('2026-04-01', '2026-03-31')).rejects.toThrow('closed');
    await expect(assertYearOpen('2026-04-01', null, undefined)).resolves.toBeUndefined();
  });

  it('saves nothing of a refused entry', async () => {
    const expense = { title: 'Rent', amount: 100, date: '2026-03-10', category: 'Rent', paymentMethod: 'cash' } as any;
    await expect(expenseRepository.insert(expense)).rejects.toThrow('closed');
    const purchase = { invoiceNumber: 'A-1', supplierId: 7, date: '2026-03-10', subtotal: 10, discount: 0, gst: 0, total: 10, paid: 0, due: 10, status: 'Received', paymentStatus: 'Unpaid' } as any;
    await expect(purchaseRepository.createPurchaseWithItems(purchase, [])).rejects.toThrow('closed');
    expect(await rows('SELECT id FROM expenses')).toEqual([]);
    expect(await rows('SELECT id FROM purchases')).toEqual([]);
    expect(await rows('SELECT id FROM outbox')).toEqual([]);
  });

  it('uses up no bill number', async () => {
    api.post.mockResolvedValueOnce({ data: { data: { number: 1 } } });
    await registerDevice();
    await expect(takeBillNumber('S', '2026-03-31')).rejects.toThrow('closed');
    await settingRepository.set(YEAR_LOCK_KEY, JSON.stringify({ closedYear: null }));
    expect(await takeBillNumber('S', '2026-03-31')).toBe('S1/25-26/00001');
  });

  it('is open again without the setting', async () => {
    await settingRepository.set(YEAR_LOCK_KEY, JSON.stringify({ closedYear: null }));
    await expect(assertYearOpen('2020-01-01')).resolves.toBeUndefined();
  });
});

describe('the same supplier bill number in two years', () => {
  const buy = (date: string, paid: number) =>
    purchaseRepository.createPurchaseWithItems(
      { invoiceNumber: '101', supplierId: 7, date, subtotal: 500, discount: 0, gst: 0, total: 500, paid, due: 500 - paid, cashReceived: paid, status: 'Received', paymentStatus: 'Partial' } as any,
      [],
    );

  it('keeps the payments apart', async () => {
    await db.execute(
      `INSERT INTO purchases (id, invoiceNumber, supplierId, date, subtotal, discount, gst, total, paid, due, status, paymentStatus, createdAt, updatedAt) VALUES (5, '101', 7, '2026-01-10', 500, 0, 0, 500, 200, 300, 'Received', 'Partial', '2026-01-10', '2026-01-10')`,
    );
    // From before this version: it does not name its bill
    await db.execute(`INSERT INTO payments (id, amount, method, type, reference, supplierId, createdAt, updatedAt) VALUES (1, 200, 'cash', 'pay', '101', 7, 'x', 'x')`);

    const second = await buy('2026-05-10', 50);
    expect(await rows('SELECT amount, purchaseId FROM payments ORDER BY amount')).toEqual([
      { amount: 50, purchaseId: second.id },
      { amount: 200, purchaseId: null },
    ]);

    await db.execute(`UPDATE outbox SET status = 'PENDING', lastError = NULL`); // not sent yet
    await purchaseRepository.delete(second.id);
    expect(await rows('SELECT amount FROM payments')).toEqual([{ amount: 200 }]);
  });
});

describe('money taken with a bill (HT-28)', () => {
  const today = getLocalDateString();
  const days = async () => (await rows(`SELECT reference, date(COALESCE(paidAt, createdAt), 'localtime') as day FROM payments ORDER BY reference, day`)).map((p) => `${p.reference} ${p.day}`);
  const bill = (invoiceNumber: string, date: string, paid: number, status: string) =>
    ({ invoiceNumber, date, subtotal: 500, discount: 0, gst: 0, total: 500, paid, due: 500 - paid, cashReceived: paid, status, paymentStatus: 'Partial' }) as any;

  it.each([
    ['sale', (b: any) => saleRepository.createSaleWithItems({ ...b, customerId: 7 }, []), (id: number, b: any) => saleRepository.updateSaleWithItems(id, { ...b, customerId: 7 }, []), 'Completed', 'customerId', 'receive'],
    ['purchase', (b: any) => purchaseRepository.createPurchaseWithItems({ ...b, supplierId: 7 }, []), (id: number, b: any) => purchaseRepository.updatePurchaseWithItems(id, { ...b, supplierId: 7 }, []), 'Received', 'supplierId', 'pay'],
  ] as const)('of a %s has the date of the bill', async (_, create, edit, status, party, type) => {
    await create(bill('LATE', '2026-03-30', 200, status));
    const typo = await create(bill('TYPO', today, 100, status));
    const credit = await create(bill('CREDIT', '2026-03-28', 0, status));
    // Paid later on this bill
    await db.execute(`INSERT INTO payments (id, amount, method, type, reference, ${party}, paidAt, createdAt, updatedAt) VALUES (900, 50, 'cash', ?, 'TYPO', 7, '2026-05-05', 'x', 'x')`, [type]);
    expect(await days()).toEqual(['LATE 2026-03-30', 'TYPO 2026-05-05', `TYPO ${today}`]);

    await edit(typo.id, bill('TYPO', '2026-03-29', 100, status));
    await edit(credit.id, bill('CREDIT', '2026-03-28', 500, status));
    expect(await days()).toEqual(['CREDIT 2026-03-28', 'LATE 2026-03-30', 'TYPO 2026-03-29', 'TYPO 2026-05-05']);
  });
});

describe('goods of last year that come back this year', () => {
  const last = { startDate: '2025-04-01', endDate: '2026-03-31' };
  const now = { startDate: '2026-04-01', endDate: '2027-03-31' };

  beforeEach(async () => {
    await db.execute(`INSERT INTO products (id, name, sku, price, cost, stockQuantity, createdAt, updatedAt) VALUES (7, 'Rice', 'R', 100, 80, 5, 'x', 'x')`);
    await db.execute(`INSERT INTO sales (id, invoiceNumber, date, subtotal, discount, gst, total, status, createdAt, updatedAt) VALUES (1, 'S1/25-26/00001', '2026-03-20', 200, 0, 36, 236, 'Completed', 'x', 'x')`);
    // Two lines of one product: a piece cost 55 on average
    for (const cost of [50, 60])
      await db.execute(`INSERT INTO sale_items (saleId, productId, quantity, unitPrice, discount, gst, taxAmount, total, costAmount, createdAt, updatedAt) VALUES (1, 7, 1, 100, 0, 18, 18, 118, ?, 'x', 'x')`, [cost]);
    await db.execute(`INSERT INTO sale_returns (id, saleId, returnNumber, date, taxTotal, totalAmount, createdAt, updatedAt) VALUES (1, 1, 'SR1/26-27/00001', '2026-05-10', 18, 118, 'x', 'x')`);
    await db.execute(`INSERT INTO sale_return_items (saleReturnId, productId, quantity, unitPrice, taxAmount, total, createdAt, updatedAt) VALUES (1, 7, 1, 100, 18, 118, 'x', 'x')`);
    await db.execute(`INSERT INTO purchases (id, invoiceNumber, date, subtotal, discount, gst, total, status, createdAt, updatedAt) VALUES (1, 'P1', '2026-03-01', 500, 0, 0, 500, 'Received', 'x', 'x')`);
    await db.execute(`INSERT INTO purchase_returns (id, purchaseId, returnNumber, date, totalAmount, createdAt, updatedAt) VALUES (1, 1, 'PR1', '2026-06-01', 40, 'x', 'x')`);
  });

  it('lower the profit of this year, last year stays as it was', async () => {
    expect(await offlineProfitSummary(last.startDate, last.endDate)).toMatchObject({ totalRevenue: 200, totalReturns: 0, costOfGoodsSold: 110, grossProfit: 90 });
    expect(await offlineProfitSummary(now.startDate, now.endDate)).toMatchObject({ totalRevenue: -100, totalReturns: 100, costOfGoodsSold: -55, grossProfit: -45 });
    expect(await offlineProfitSummary()).toMatchObject({ totalRevenue: 100, grossProfit: 45, estimatedCostLines: 0 });
  });

  it('are in the month of the return in the annual report', async () => {
    const before = await offlineAnnualReport(2025);
    expect(before.summary).toMatchObject({ totalTurnover: 236, totalSalesReturned: 0, totalPurchasesReturned: 0, totalNetProfit: 90, totalOrders: 1 });
    const { summary, months } = await offlineAnnualReport(2026);
    expect(summary).toMatchObject({ totalTurnover: 0, totalSalesReturned: 118, totalPurchasesReturned: 40, totalNetProfit: -45, totalOrders: 0 });
    expect(months[1]).toMatchObject({ month: 'May 2026', salesReturned: 118, netProfit: -45, orders: 0 });
    expect(months[2]).toMatchObject({ month: 'Jun 2026', purchasesReturned: 40 });
  });

  it('are in the same year in the product report', async () => {
    expect((await ReportsService.getProductReport(last)).data[0]).toMatchObject({ unitsSold: 2, revenue: 200, cost: 110, profit: 90 });
    expect((await ReportsService.getProductReport(now)).data[0]).toMatchObject({ unitsSold: -1, revenue: -100, cost: -55, profit: -45 });
  });
});

describe('the year before, without internet', () => {
  it('a statement starts with everything before its first day', async () => {
    const at = `'x', 'x'`;
    await db.execute(`INSERT INTO customers (id, backendId, name, openingBalance, createdAt, updatedAt) VALUES (2, 12, 'Rahim', 50, ${at})`);
    await db.execute(`INSERT INTO suppliers (id, backendId, name, openingBalance, createdAt, updatedAt) VALUES (3, 13, 'Karim', 70, ${at})`);
    // One bill has the id of this device, the other the id of the server
    for (const [id, party, date, total, status] of [
      [1, 2, '2026-03-20', 600, 'Completed'],
      [2, 12, '2026-04-02', 400, 'Completed'],
      [3, 2, '2026-03-21', 999, 'Draft'],
    ])
      await db.execute(`INSERT INTO sales (id, customerId, invoiceNumber, date, subtotal, discount, gst, total, status, createdAt, updatedAt) VALUES (?, ?, 'S' || ?, ?, ?, 0, 0, ?, ?, ${at})`, [id, party, id, date, total, total, status]);
    for (const [id, date] of [[1, '2026-03-25'], [2, '2026-05-10']])
      await db.execute(`INSERT INTO sale_returns (id, saleId, returnNumber, date, totalAmount, createdAt, updatedAt) VALUES (?, 1, 'R' || ?, ?, 200, ${at})`, [id, id, date]);
    await db.execute(`INSERT INTO purchases (id, supplierId, invoiceNumber, date, subtotal, discount, gst, total, status, createdAt, updatedAt) VALUES (1, 13, 'P1', '2026-03-01', 500, 0, 0, 500, 'Received', ${at})`);
    for (const [id, column, party, type, amount, paidAt] of [
      [1, 'customerId', 2, 'receive', 80, '2026-03-30T06:00:00.000Z'],
      [2, 'customerId', 12, 'pay', 5, '2026-03-30T06:00:00.000Z'],
      // Half past midnight on 1 April in India, still 31 March in UTC
      [3, 'customerId', 2, 'receive', 30, '2026-03-31T19:00:00.000Z'],
      [4, 'supplierId', 3, 'pay', 400, '2026-03-30T06:00:00.000Z'],
    ])
      await db.execute(`INSERT INTO payments (id, ${column}, amount, method, type, reference, paidAt, createdAt, updatedAt) VALUES (?, ?, ?, 'cash', ?, '-', ?, ?, 'x')`, [id, party, amount, type, paidAt, paidAt]);

    const year = { startDate: '2026-04-01', endDate: '2027-03-31' };
    const statement = await ReportsService.getCustomerWiseStatement(2, year);
    expect(statement.customer.balanceBefore).toBe(50 + 600 - 200 - 80 + 5);
    expect(statement.payments.map((p: any) => p.id)).toEqual([3]);
    // Money counts in the year in which it was paid, in the statement and in the list of all parties
    expect(statement.summary).toMatchObject({ totalBilled: 400, totalReturned: 200, totalPaid: 30 });
    const last = { startDate: '2025-04-01', endDate: '2026-03-31' };
    expect((await ReportsService.getCustomerReport(last)).data).toMatchObject([{ totalBilled: 600, totalReturned: 200, totalPaid: 80 - 5 }]);
    expect((await ReportsService.getSupplierReport(last)).data).toMatchObject([{ totalPurchased: 500, totalPaid: 400 }]);
    expect((await ReportsService.getSupplierWiseStatement(3, year)).supplier.balanceBefore).toBe(70 + 500 - 400);
    // The whole history starts with the opening balance of the party
    expect((await ReportsService.getCustomerWiseStatement(2, {})).customer.balanceBefore).toBe(50);
  });

  it('the stock of a past day is not made up from the stock of now', async () => {
    await db.execute(`INSERT INTO products (id, name, sku, price, cost, stockQuantity, createdAt, updatedAt) VALUES (7, 'Rice', 'R', 100, 80, 5, 'x', 'x')`);
    expect(await ReportsService.getInventoryReport({ startDate: '2025-04-01', endDate: '2026-03-31' })).toMatchObject({ data: [], total: 0 });
    expect(api.get).toHaveBeenLastCalledWith('/reports/stock', { params: expect.objectContaining({ endDate: '2026-03-31' }) });
    // A period that goes on after today shows the stock of now
    const { endDate } = financialYearDates(financialYearOf());
    expect((await ReportsService.getInventoryReport({ endDate })).data).toMatchObject([{ stockQuantity: 5 }]);
    expect(api.get.mock.calls.at(-1)?.[1].params.endDate).toBeUndefined();
  });
});

describe('small rules', () => {
  it('finds a bill on the server by its number without putting it into the address', async () => {
    api.get.mockResolvedValue({ data: { data: [{ id: 4, invoiceNumber: 'S1/26-27/00001' }, { id: 9, invoiceNumber: 's1/26-27/00001' }, { id: 12, invoiceNumber: 'S1/26-27/000011' }] } });
    expect(await idOnServer('/sales', 'S1/26-27/00001')).toBe(9);
    expect(api.get).toHaveBeenCalledWith('/sales', { params: { search: 'S1/26-27/00001' } });
    expect(await idOnServer('/sales', 'unknown')).toBeNull();
    expect(await idOnServer('/sales', 15)).toBe('15');
  });

  it('reads the opening balance with its direction', () => {
    expect(openingValue({ amount: ' 1250.50 ', advance: false })).toBe(1250.5);
    expect(openingValue({ amount: '300', advance: true })).toBe(-300);
    expect(openingValue({ amount: '', advance: true })).toBe(0);
    for (const amount of ['-5', '1.234', 'abc', '1,250']) expect(() => openingValue({ amount, advance: false })).toThrow('opening balance');
  });

  it('starts a statement with the opening balance', () => {
    const party = { openingBalance: 500, createdAt: '2026-06-10T08:00:00.000Z' };
    const year = { startDate: '2026-04-01' };
    const entry = (debit: number | null, credit: number | null) => ({ id: 'x', date: '2026-07-01', particulars: '', debit, credit, kind: 'bill', order: 0 });
    // A customer owes the debit side, a supplier gets the credit side
    expect(withBalance([entry(100, null), entry(null, 700)], party, year, 'debit')).toMatchObject([
      { date: '2026-04-01', debit: 500, credit: null, balance: 500 },
      { balance: 600 },
      { balance: -100 },
    ]);
    expect(withBalance([entry(null, 100), entry(700, null)], party, year, 'credit')).toMatchObject([
      { debit: null, credit: 500, balance: 500 },
      { balance: 600 },
      { balance: -100 },
    ]);
    // Later periods start with everything before them, not with the opening balance of the party
    expect(withBalance([], { ...party, balanceBefore: -40 }, year, 'debit')).toMatchObject([{ debit: null, credit: 40, balance: -40 }]);
    expect(withBalance([], party, {}, 'debit')).toMatchObject([{ date: '2026-06-10' }]);
    expect(withBalance([], { ...party, balanceBefore: 0 }, year, 'debit')).toEqual([]);
  });

  it('refuses changes of a payment of a closed year', async () => {
    await settingRepository.set(YEAR_LOCK_KEY, JSON.stringify({ closedYear: 2025 }));
    await db.execute(`INSERT INTO payments (id, amount, method, type, reference, customerId, createdAt, updatedAt, syncStatus) VALUES (3, 80, 'cash', 'receive', 'x', 2, '2026-02-01T10:00:00.000Z', 'x', 'synced')`);
    await expect(paymentRepository.delete(3)).rejects.toThrow('closed');
    expect(await rows('SELECT amount FROM payments')).toEqual([{ amount: 80 }]);
  });
});
