import { describeShortages, findOversold, lineStockQty } from '../src/features/pos/utils/oversell';

describe('POS oversell check (SAL-09)', () => {
  // Stock is counted in the base unit (e.g. Box)
  const stock: Record<number, number> = { 1: 2, 2: 5 };
  const stockOf = (id: number) => stock[id];

  it('counts base-unit lines as is and divides sub-unit lines by the conversion rate', () => {
    expect(lineStockQty({ productId: 1, quantity: 2, unitType: 'base', conversionRate: 12 })).toBe(2);
    expect(lineStockQty({ productId: 1, quantity: 6, unitType: 'sub', conversionRate: 12 })).toBe(0.5);
    expect(lineStockQty({ productId: 1, quantity: 3, baseQuantity: 3 })).toBe(3);
  });

  it('selling 1 Box (= 90 packets) with 12 Box in stock is not an oversell', () => {
    const lines = [{ productId: 78, quantity: 1, unitType: 'base', conversionRate: 90, baseUnitName: 'Box' }];
    expect(findOversold(lines, () => 12)).toEqual([]);
  });

  it('passes when stock covers the sale', () => {
    expect(findOversold([{ productId: 1, quantity: 2, unitType: 'base', conversionRate: 12 }], stockOf)).toEqual([]);
  });

  it('adds up several lines of the same product and names the unit', () => {
    const res = findOversold(
      [
        { productId: 1, productName: 'Soap', quantity: 2, unitType: 'base', conversionRate: 12, baseUnitName: 'Box' },
        { productId: 1, productName: 'Soap', quantity: 6, unitType: 'sub', conversionRate: 12 },
      ],
      stockOf,
    );
    expect(res).toEqual([{ productId: 1, productName: 'Soap', unitName: 'Box', requested: 2.5, available: 2 }]);
    expect(describeShortages(res)).toEqual(['Soap: selling 2.5 Box, in stock 2 Box']);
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
