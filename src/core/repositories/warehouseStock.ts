import { db } from '../database/db';
import { serverIdOf } from '../../shared/utils/localId';

/**
 * Stock of each warehouse on this device. The product keeps the total; these rows say where it lies.
 * They come with the product list and follow every bill, return, adjustment and transfer made here.
 */

const DEFAULT_WAREHOUSE = '(SELECT id FROM warehouses ORDER BY isDefault DESC, id ASC LIMIT 1)';

const rowsOf = (res: any): any[] => (Array.isArray(res?.rows) ? res.rows : res?.rows?._array || []);

/** `warehouseId` empty = the default warehouse, as on the server. */
export async function changeWarehouseStock(productId: any, delta: number, warehouseId?: number | null): Promise<void> {
  if (!Number(productId) || !Number(delta)) return;
  try {
    await db.execute(
      `INSERT INTO warehouse_stock (productId, warehouseId, quantity)
       SELECT ?, w.id, ? FROM warehouses w WHERE w.id = COALESCE(?, ${DEFAULT_WAREHOUSE})
       ON CONFLICT(productId, warehouseId) DO UPDATE SET quantity = ROUND(quantity + excluded.quantity, 4)`,
      [Number(productId), Number(delta), Number(warehouseId) || null],
    );
  } catch (e) {
    console.warn('Failed to update the stock of the warehouse:', e);
  }
}

/** Warehouse of a saved bill: its returns go to the same one. */
export async function warehouseOfBill(table: 'sales' | 'purchases', id: any): Promise<number | null> {
  if (!Number(id)) return null;
  const row = rowsOf(await db.execute(`SELECT warehouseId FROM ${table} WHERE id = ?`, [Number(id)]))[0];
  return Number(row?.warehouseId) || null;
}

export async function getWarehouseStock(warehouseId: number): Promise<Record<number, number>> {
  const rows = rowsOf(await db.execute(`SELECT productId, quantity FROM warehouse_stock WHERE warehouseId = ?`, [warehouseId]));
  return Object.fromEntries(rows.map((r) => [Number(r.productId), Number(r.quantity)]));
}

/** What lies in the warehouse that is counted: the whole stock while there is only one. */
export async function countedStock(productId: number, total: number, warehouseId?: number | null): Promise<number> {
  const count = rowsOf(await db.execute('SELECT COUNT(*) as n FROM warehouses'))[0];
  if (!(Number(count?.n) > 1)) return total;
  const row = rowsOf(
    await db.execute(
      `SELECT quantity FROM warehouse_stock WHERE productId = ? AND warehouseId = COALESCE(?, ${DEFAULT_WAREHOUSE})`,
      [productId, Number(warehouseId) || null],
    ),
  )[0];
  return Number(row?.quantity || 0);
}

/** Take over the stock per warehouse that the server sent with the full product list. */
export async function saveWarehouseStock(products: any[]): Promise<void> {
  const rows = products.flatMap((p) =>
    (p.stockBalances || [])
      .filter((b: any) => !b.deletedAt)
      .map((b: any) => [Number(p.id), Number(b.warehouseId), Number(b.quantity || 0)]),
  );
  await db.execute('DELETE FROM warehouse_stock');
  for (let i = 0; i < rows.length; i += 200) {
    const part = rows.slice(i, i + 200);
    await db.execute(
      `INSERT OR REPLACE INTO warehouse_stock (productId, warehouseId, quantity) VALUES ${part.map(() => '(?, ?, ?)').join(', ')}`,
      part.flat(),
    );
  }
}

export const warehouseRef = (warehouseId: unknown) => serverIdOf(warehouseId, 'warehouse');
