import { describeShortages, findOversold, lineStockQty } from '../src/features/pos/utils/oversell';

describe('POS oversell check (SAL-09)', () => {
  const stock: Record<number, number> = { 1: 24, 2: 5 };
  const stockOf = (id: number) => stock[id];

  it('converts base-unit lines with the conversion rate', () => {
    expect(lineStockQty({ productId: 1, quantity: 2, unitType: 'base', conversionRate: 12 })).toBe(24);
    expect(lineStockQty({ productId: 1, quantity: 7, unitType: 'sub', conversionRate: 12 })).toBe(7);
    expect(lineStockQty({ productId: 1, quantity: 3, baseQuantity: 36 })).toBe(36);
  });

  it('passes when stock covers the sale', () => {
    expect(findOversold([{ productId: 1, quantity: 2, unitType: 'base', conversionRate: 12 }], stockOf)).toEqual([]);
  });

  it('adds up several lines of the same product', () => {
    const res = findOversold(
      [
        { productId: 1, productName: 'Soap', quantity: 2, unitType: 'base', conversionRate: 12 },
        { productId: 1, productName: 'Soap', quantity: 1, unitType: 'sub', conversionRate: 12 },
      ],
      stockOf,
    );
    expect(res).toEqual([{ productId: 1, productName: 'Soap', requested: 25, available: 24 }]);
    expect(describeShortages(res)).toEqual(['Soap: selling 25, in stock 24']);
  });

  it('counts the edited sale\'s own quantity as available again', () => {
    const lines = [{ productId: 2, quantity: 8 }];
    expect(findOversold(lines, stockOf)).toHaveLength(1);
    expect(findOversold(lines, stockOf, [{ productId: 2, quantity: 3 }])).toEqual([]);
  });

  it('skips products with unknown stock', () => {
    expect(findOversold([{ productId: 99, quantity: 1000 }], stockOf)).toEqual([]);
  });

  it('shows negative stock as 0 in the message', () => {
    const res = findOversold([{ productId: 3, productName: 'Tea', quantity: 1 }], () => -4);
    expect(describeShortages(res)).toEqual(['Tea: selling 1, in stock 0']);
  });
});
