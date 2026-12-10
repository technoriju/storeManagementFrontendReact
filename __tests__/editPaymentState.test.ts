import { editPaymentState } from '../src/shared/utils/editPaymentState';

describe('editPaymentState (bill opened for edit)', () => {
  it('SL-369750: bill 460 + previous due 1660, paid 660 -> Partial 660 (server says Paid)', () => {
    expect(editPaymentState({ paid: 660, total: 460, previousDue: 1660, advancePayment: 0 })).toEqual({
      status: 'Partial',
      amountReceived: '660',
    });
  });

  it('bill + previous due paid in full -> Paid', () => {
    expect(editPaymentState({ paid: 2120, total: 460, previousDue: 1660, advancePayment: 0 }).status).toBe('Paid');
  });

  it('plain partial bill keeps its paid amount', () => {
    expect(editPaymentState({ paid: 300, total: 1000, previousDue: 0, advancePayment: 0 })).toEqual({
      status: 'Partial',
      amountReceived: '300',
    });
  });

  it('unpaid bill -> Unpaid, empty amount', () => {
    expect(editPaymentState({ paid: 0, total: 500, previousDue: 0, advancePayment: 0 })).toEqual({
      status: 'Unpaid',
      amountReceived: '',
    });
  });

  it('advance is not counted again in the cash field', () => {
    // paid 500 = advance 300 + cash 200; the form adds the advance back on save
    expect(editPaymentState({ paid: 500, total: 1000, previousDue: 0, advancePayment: 300 })).toEqual({
      status: 'Partial',
      amountReceived: '200',
    });
    expect(editPaymentState({ paid: 300, total: 1000, previousDue: 0, advancePayment: 300 }).status).toBe('Unpaid');
  });

  it('advance covering the whole bill -> Paid', () => {
    expect(editPaymentState({ paid: 400, total: 400, previousDue: 0, advancePayment: 600 }).status).toBe('Paid');
  });
});
