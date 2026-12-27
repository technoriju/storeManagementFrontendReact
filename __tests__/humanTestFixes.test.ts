import { db } from '../src/core/database/db';
import { productRepository } from '../src/core/repositories/ProductRepository';
import { amountToWords, gstLines } from '../src/features/pos/components/ReceiptPrintPreviewModal';
import { contactError } from '../src/shared/utils/contactCheck';
import { dateError, showDate } from '../src/shared/utils/dateUtils';
import { discountError } from '../src/shared/utils/discountCheck';

jest.mock('../src/core/database/db', () => ({ db: { execute: jest.fn().mockResolvedValue({ rows: [] }) } }));

describe('amount in words', () => {
  it('says the paise', () => {
    expect(amountToWords(158.15)).toBe('One Hundred Fifty Eight Rupees and Fifteen Paise Only');
    expect(amountToWords(99.6)).toBe('Ninety Nine Rupees and Sixty Paise Only');
    expect(amountToWords(100)).toBe('One Hundred Rupees Only');
    expect(amountToWords(0.5)).toBe('Fifty Paise Only');
    expect(amountToWords(0)).toBe('Zero Rupees Only');
  });
});

describe('CGST and SGST', () => {
  const sum = (gst: number) => Number(gstLines(gst).reduce((s, l) => s + l.amount, 0).toFixed(2));

  it('add up to the GST, an odd paisa as round off', () => {
    for (const gst of [21.15, 21.16, 0.01, 1234.57, 18]) expect(sum(gst)).toBe(gst);
    expect(gstLines(18).map((l) => l.label)).toEqual(['CGST', 'SGST']);
    expect(gstLines(21.15).map((l) => l.label)).toEqual(['CGST', 'SGST', 'Round off']);
    expect(gstLines(21.15)[0].amount).toBe(gstLines(21.15)[1].amount);
    expect(gstLines(21.15, true)).toEqual([{ label: 'IGST', amount: 21.15 }]);
  });
});

describe('checks of typed values', () => {
  it('knows impossible dates', () => {
    expect(dateError('2026-12-27')).toBeNull();
    expect(dateError('2028-02-29')).toBeNull();
    for (const wrong of ['2026-13-45', '2026-02-29', '27-12-2026', '', '0026-01-01']) expect(dateError(wrong)).toContain('YYYY-MM-DD');
    expect(showDate('2026-12-07')).toBe('07 Dec 2026');
  });

  it('knows phone numbers and e-mail addresses', () => {
    for (const phone of ['', '9876543210', '+91 98765 43210', '033-24567890']) expect(contactError(phone)).toBeNull();
    for (const phone of ['12ab', '123', '98765x3210']) expect(contactError(phone)).toContain('phone number');
    expect(contactError('', 'a@b.in')).toBeNull();
    expect(contactError('', 'nomail')).toContain('e-mail');
  });

  it('refuses a discount above the price', () => {
    const line = { productName: 'Rice', quantity: '2', unitPrice: 50, discount: '100' };
    expect(discountError([line])).toBeNull();
    expect(discountError([{ ...line, discount: 101 }])).toContain('Rice');
    expect(discountError([{ ...line, discount: 0 }], 118, 18)).toBeNull();
    expect(discountError([{ ...line, discount: 0 }], 119, 18)).toContain('amount of the bill');
  });
});

describe('unsent products with a category or unit that never existed', () => {
  const release = async (tables: Record<string, any[]>, product: any) => {
    const execute = db.execute as jest.Mock;
    execute.mockReset();
    execute.mockImplementation(async (sql: string, params: any[] = []) => {
      if (sql.startsWith('SELECT id, payload FROM outbox')) return { rows: [{ id: 1, payload: JSON.stringify(product) }] };
      const table = /SELECT createdAt FROM (\w+)/.exec(sql)?.[1];
      return { rows: table ? (tables[table] || []).filter((r) => r.id === params[0]) : [] };
    });
    await productRepository.releaseInventedChoices();
    return execute.mock.calls;
  };
  const product = { id: -5, name: 'Rice', unitId: 1, baseUnitId: 1, categoryId: 1, categoryName: 'Electronics', createdAt: '2026-12-27T10:00:00.000Z' };

  it('lose it and wait for the user', async () => {
    // The first real unit got the number 1 afterwards
    const calls = await release({ units: [{ id: 1, createdAt: '2026-12-27T12:00:00.000Z' }] }, product);
    const payload = JSON.parse(calls.find(([sql]) => sql.startsWith('UPDATE outbox SET payload'))![1][0]);
    expect(payload).toMatchObject({ unitId: null, baseUnitId: null, categoryId: null });
    expect(payload.categoryName).toBeUndefined();
    expect(calls.some(([sql]) => sql.includes("SET status = 'FAILED'"))).toBe(true);
  });

  it('are left alone when the choice is real', async () => {
    const real = [{ id: 1, createdAt: '2026-01-01T00:00:00.000Z' }];
    const calls = await release({ units: real, categories: real }, product);
    expect(calls.some(([sql]) => sql.startsWith('UPDATE outbox'))).toBe(false);
  });
});
