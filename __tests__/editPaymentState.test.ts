import { billPayment, editPaymentState } from '../src/shared/utils/editPaymentState';

describe('editPaymentState (bill opened for edit)', () => {
  it('SL-369750: bill 460 + previous due 1660, paid 660 -> Partial 660 (server says Paid)', () => {
    expect(editPaymentState({ paid: 660, total: 460, previousDue: 1660, advancePayment: 0 })).toEqual({
      status: 'Partial',
      amountReceived: '660',
      otherReceipts: 0,
    });
  });

  it('bill + previous due paid in full -> Paid', () => {
    expect(editPaymentState({ paid: 2120, total: 460, previousDue: 1660, advancePayment: 0 }).status).toBe('Paid');
  });

  it('plain partial bill keeps its paid amount', () => {
    expect(editPaymentState({ paid: 300, total: 1000, previousDue: 0, advancePayment: 0 })).toEqual({
      status: 'Partial',
      amountReceived: '300',
      otherReceipts: 0,
    });
  });

  it('unpaid bill -> Unpaid, empty amount', () => {
    expect(editPaymentState({ paid: 0, total: 500, previousDue: 0, advancePayment: 0 })).toEqual({
      status: 'Unpaid',
      amountReceived: '',
      otherReceipts: 0,
    });
  });

  it('advance is not counted again in the cash field', () => {
    // paid 500 = advance 300 + cash 200; the form adds the advance back on save
    expect(editPaymentState({ paid: 500, total: 1000, previousDue: 0, advancePayment: 300 })).toEqual({
      status: 'Partial',
      amountReceived: '200',
      otherReceipts: 0,
    });
    expect(editPaymentState({ paid: 300, total: 1000, previousDue: 0, advancePayment: 300 }).status).toBe('Unpaid');
  });

  it('advance covering the whole bill -> Paid', () => {
    expect(editPaymentState({ paid: 400, total: 400, previousDue: 0, advancePayment: 600 }).status).toBe('Paid');
  });

  it('money received later through Payments is not collected again', () => {
    // bill 1000, 200 with the bill, 300 later: 500 is left
    const state = editPaymentState({ paid: 500, cashReceived: 200, total: 1000, previousDue: 0, advancePayment: 0 });
    expect(state).toEqual({ status: 'Partial', amountReceived: '200', otherReceipts: 300 });
    expect(
      billPayment({ total: 1000, previousDue: 0, advancePayment: 0, otherReceipts: 300, status: 'Paid', amount: '' }).cash,
    ).toBe(700);
  });
});

describe('billPayment (payment part of the bill form)', () => {
  const bill = { total: 1000, previousDue: 0, advancePayment: 0 };

  it('Paid means the bill and the previous due, less the advance', () => {
    expect(billPayment({ ...bill, previousDue: 500, status: 'Paid', amount: '' })).toMatchObject({ cash: 1500, due: 0 });
    expect(billPayment({ ...bill, advancePayment: 400, status: 'Paid', amount: '' })).toMatchObject({ cash: 600, due: 0 });
  });

  it('uses only the part of an advance the bill needs', () => {
    expect(billPayment({ ...bill, advancePayment: 1500, status: 'Paid', amount: '' })).toMatchObject({
      cash: 0,
      payable: 0,
      received: 1000,
    });
  });

  it('part payment leaves the rest due, unpaid takes no cash', () => {
    expect(billPayment({ ...bill, status: 'Partial', amount: '250.5' })).toMatchObject({ cash: 250.5, due: 749.5 });
    expect(billPayment({ ...bill, status: 'Unpaid', amount: '250' })).toMatchObject({ cash: 0, due: 1000 });
  });
});
