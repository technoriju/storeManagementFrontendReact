import { NOTHING_RETURNED, returnLineTotal, returnLineUnit, returnableLines, sumReturned } from '../src/shared/utils/returnLines';

const totalOf = (lines: ReturnType<typeof returnableLines>) =>
  Number(lines.reduce((s, l) => s + returnLineTotal({ ...l, maxReturnableQuantity: l.maxReturnable }, l.maxReturnable), 0).toFixed(2));

describe('returns: what can come back and what it is worth', () => {
  it('a full return of a bill with a discount gives back what was billed', () => {
    const lines = returnableLines(
      { total: 900 },
      [
        { productId: 1, quantity: 5, unitPrice: 100 },
        { productId: 2, quantity: 2, unitPrice: 250 },
      ],
      NOTHING_RETURNED,
    );
    expect(totalOf(lines)).toBe(900);
    expect(lines[0].unitNet).toBe(90);
  });

  it('shipping stays, tax on the bill comes back', () => {
    const lines = returnableLines({ total: 1230, shipping: 50 }, [{ productId: 1, quantity: 10, unitPrice: 100 }], NOTHING_RETURNED);
    expect(totalOf(lines)).toBe(1180);
  });

  it('rounding does not leave a few paise on the bill', () => {
    const lines = returnableLines(
      { total: 100 },
      [1, 2, 3].map((productId) => ({ productId, quantity: 3, unitPrice: 11.33 })),
      NOTHING_RETURNED,
    );
    expect(totalOf(lines)).toBe(100);
  });

  it('counts earlier returns in stock units when a product was sold as box and as pieces', () => {
    const sold = [
      { productId: 1, quantity: 2, unitPrice: 100, unitType: 'base', conversionRate: 10 },
      { productId: 1, quantity: 5, unitPrice: 10, unitType: 'sub', conversionRate: 10 },
    ];
    const returned = sumReturned([{ productId: 1, quantity: 20, unitType: 'sub', conversionRate: 10 }], 200);
    expect(returned.baseQuantity[1]).toBe(2);
    const lines = returnableLines({ total: 250 }, sold, returned);
    expect(lines.map((l) => l.maxReturnable)).toEqual([0, 5]);
    expect(totalOf(lines)).toBe(50);
  });

  it('reads the unit of a server line from its stock quantity', () => {
    expect(returnLineUnit({ quantity: 5, baseQuantity: 0.5 })).toEqual({ unitType: 'sub', conversionRate: 10 });
    expect(returnLineUnit({ quantity: 5, baseQuantity: 5 })).toEqual({ unitType: 'base', conversionRate: 1 });
  });
});
