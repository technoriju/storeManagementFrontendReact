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
import { settingRepository, YEAR_LOCK_KEY } from '../src/core/repositories/SettingRepository';
import { assertYearOpen } from '../src/core/repositories/yearLock';
import { computePresetDates } from '../src/features/reports/components/DateFilterBar';
import { openingRow } from '../src/features/reports/utils/openingRow';
import { openingValue } from '../src/shared/components/forms/OpeningBalanceField';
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
    const year = { startDate: '2026-04-01', endDate: '2027-03-31' };
    expect(openingRow(party, year, 'debit')).toMatchObject([{ debit: 500, credit: null }]);
    expect(openingRow(party, year, 'credit')).toMatchObject([{ debit: null, credit: 500 }]);
    expect(openingRow({ ...party, openingBalance: -500 }, {}, 'debit')).toMatchObject([{ debit: null, credit: 500 }]);
    expect(openingRow(party, { startDate: '2027-04-01', endDate: '2028-03-31' }, 'debit')).toEqual([]);
    expect(openingRow({ openingBalance: 0 }, year, 'debit')).toEqual([]);
  });

  it('refuses changes of a payment of a closed year', async () => {
    await settingRepository.set(YEAR_LOCK_KEY, JSON.stringify({ closedYear: 2025 }));
    await db.execute(`INSERT INTO payments (id, amount, method, type, reference, customerId, createdAt, updatedAt, syncStatus) VALUES (3, 80, 'cash', 'receive', 'x', 2, '2026-02-01T10:00:00.000Z', 'x', 'synced')`);
    await expect(paymentRepository.delete(3)).rejects.toThrow('closed');
    expect(await rows('SELECT amount FROM payments')).toEqual([{ amount: 80 }]);
  });
});
