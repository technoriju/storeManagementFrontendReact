import { documentAsBill, gstRateOfLine } from '../src/shared/utils/convertDocument';

describe('quotation or order as a new bill', () => {
  it('finds the GST rate of a line from its tax amount', () => {
    expect(gstRateOfLine({ quantity: 3, unitPrice: 100, taxAmount: 54 }, 18)).toBe(18);
    expect(gstRateOfLine({ quantity: 3, unitPrice: 100, discount: 100, taxAmount: 10 }, 18)).toBe(5);
    expect(gstRateOfLine({ quantity: 1, unitPrice: 9.99, taxAmount: 1.8 }, 18)).toBe(18);
    expect(gstRateOfLine({ quantity: 3, unitPrice: 100 }, 18)).toBe(0);
  });

  it('keeps the total and starts unpaid, without old line ids', () => {
    const { bill, items } = documentAsBill(
      {
        id: 7,
        customerId: 4,
        discount: 10,
        taxTotal: 54,
        grandTotal: 349,
        items: [{ id: 90, productId: 2, quantity: 3, unitPrice: 100, discount: 5, taxAmount: 53.1, total: 348.1 }],
      } as any,
      [{ id: 2, gst: 18 }],
    );
    expect(bill).toMatchObject({ customerId: 4, total: 349, discount: 15, paid: 0, previousDue: 0, advancePayment: 0 });
    expect(items[0]).toMatchObject({ id: undefined, productId: 2, gst: 18 });
  });
});
