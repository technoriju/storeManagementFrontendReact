import { SaleRepository } from '../src/core/repositories/SaleRepository';
import { apiClient } from '../src/core/api/api-client';

jest.mock('../src/core/database/db', () => ({ db: { execute: jest.fn(async () => ({ rows: [] })) } }));
jest.mock('../src/core/api/api-client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));
jest.mock('../src/core/sync/outbox', () => ({
  outboxRepo: {
    add: jest.fn(async () => ({ id: 1 })),
    updateStatus: jest.fn(),
    remove: jest.fn(),
    removeForEntity: jest.fn(),
    rebaseEntity: jest.fn(),
    getCreate: jest.fn(async () => undefined),
  },
  tombstoneRepo: { isDeleted: jest.fn(async () => false) },
}));

describe('SaleRepository.updateSaleWithItems direct PUT (edit sale 400)', () => {
  it('sends the new totals in API shape, not the old subTotal', async () => {
    const repo = new SaleRepository();
    // Server-side sale: 2 x 460 = 920 (the old subTotal)
    jest.spyOn(repo, 'getById').mockResolvedValue({
      id: 262,
      invoiceNumber: 'SL-129026',
      status: 'Completed',
      subtotal: 920,
      total: 920,
      paid: 0,
      due: 920,
      subTotal: 920, // stale API field carried on the local row
    } as any);
    jest.spyOn(repo, 'getItemsForSale').mockResolvedValue([
      { productId: 1009, quantity: 2, unitPrice: 460, total: 920, unitType: 'base', conversionRate: 1 } as any,
    ]);
    jest.spyOn(repo, 'update').mockResolvedValue(undefined as any);
    (apiClient.put as jest.Mock).mockResolvedValue({ status: 200, data: { data: { id: 262 } } });

    await repo.updateSaleWithItems(
      262,
      { subtotal: 1380, total: 1380, paid: 0, due: 1380, status: 'Completed' } as any,
      [{ productId: 1009, quantity: 3, unitPrice: 460, total: 1380, unitType: 'base', conversionRate: 1 } as any]
    );

    expect(apiClient.put).toHaveBeenCalledTimes(1);
    const [url, body] = (apiClient.put as jest.Mock).mock.calls[0];
    expect(url).toContain('/262');
    expect(body).toMatchObject({ subTotal: 1380, grandTotal: 1380, paymentAmount: 0 });
    expect(body.items).toEqual([expect.objectContaining({ productId: 1009, quantity: 3, unitPrice: 460, total: 1380 })]);
    // Local-only field names are not sent
    expect(body).not.toHaveProperty('subtotal');
    expect(body).not.toHaveProperty('total');
  });
});
