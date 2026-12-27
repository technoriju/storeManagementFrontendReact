import { outboxRepo } from '../src/core/sync/outbox';
import { db } from '../src/core/database/db';

jest.mock('../src/core/database/db', () => ({ db: { execute: jest.fn() } }));

describe('outboxRepo.rebaseEntity', () => {
  it('gives the server id to bills on the device and to bills waiting to be sent', async () => {
    const waiting = {
      id: 9,
      payload: JSON.stringify({ sale: { id: 5, total: 20 }, items: [{ productId: -7, quantity: 2 }, { productId: 3, quantity: -7 }] }),
    };
    const execute = db.execute as jest.Mock;
    execute.mockImplementation(async (sql: string) => ({ rows: sql.includes('payload LIKE') ? [waiting] : [] }));

    await outboxRepo.rebaseEntity('products', -7, 41, 41);

    expect(execute).toHaveBeenCalledWith('UPDATE sale_items SET productId = ? WHERE productId = ?', [41, -7]);
    expect(execute).toHaveBeenCalledWith('UPDATE purchase_items SET productId = ? WHERE productId = ?', [41, -7]);
    const [, [payload, id]] = execute.mock.calls.find(([sql]) => sql.startsWith('UPDATE outbox SET payload'))!;
    expect(id).toBe(9);
    expect(JSON.parse(payload).items).toEqual([
      { productId: 41, quantity: 2 },
      { productId: 3, quantity: -7 },
    ]);
  });
});
