/**
 * Oversell check for the POS (SAL-09 decision): the server accepts oversold sales so
 * offline sales always sync, so the guard lives here, before the sale is saved.
 * Stock is counted in the product's BASE unit (e.g. Box), the same way the local
 * repository deducts it: base-unit line = qty, sub-unit line = qty / conversionRate.
 */

export const OVERSELL_PERMISSION = 'sales:oversell';

export interface OversellLine {
  productId: number | string;
  productName?: string;
  quantity: number | string;
  unitType?: 'base' | 'sub' | string;
  conversionRate?: number | string;
  baseQuantity?: number | string | null;
  /** Base unit name (e.g. Box), shown in the warning */
  baseUnitName?: string;
}

export interface OversellShortage {
  productId: number;
  productName: string;
  unitName?: string;
  requested: number; // stock units
  available: number; // stock units (can be negative)
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Stock units moved by one line. Prefers the stored baseQuantity (server lines). */
export function lineStockQty(line: OversellLine): number {
  const stored = Number(line.baseQuantity);
  if (line.baseQuantity !== undefined && line.baseQuantity !== null && Number.isFinite(stored) && stored > 0) {
    return stored;
  }
  const qty = Number(line.quantity) || 0;
  const rate = Number(line.conversionRate) > 0 ? Number(line.conversionRate) : 1;
  return round4(line.unitType === 'sub' ? qty / rate : qty);
}

/**
 * Products whose requested quantity is more than the local stock.
 * @param lines       lines of the sale being saved
 * @param stockOf     current local stock in stock units; undefined = unknown (skipped)
 * @param releasedLines lines of the sale being edited that already took stock
 *                    (a completed sale): their quantity is available again
 */
export function findOversold(
  lines: OversellLine[],
  stockOf: (productId: number) => number | undefined,
  releasedLines: OversellLine[] = [],
): OversellShortage[] {
  const requested = new Map<number, { qty: number; name: string; unitName?: string }>();
  for (const l of lines) {
    const id = Number(l.productId);
    if (!Number.isFinite(id)) continue;
    const cur = requested.get(id) || { qty: 0, name: l.productName || `Product ${id}`, unitName: l.baseUnitName };
    cur.qty += lineStockQty(l);
    requested.set(id, cur);
  }
  const released = new Map<number, number>();
  for (const l of releasedLines) {
    const id = Number(l.productId);
    if (!Number.isFinite(id)) continue;
    released.set(id, (released.get(id) || 0) + lineStockQty(l));
  }

  const out: OversellShortage[] = [];
  for (const [id, { qty, name, unitName }] of requested) {
    const stock = stockOf(id);
    if (stock === undefined || stock === null || !Number.isFinite(Number(stock))) continue;
    const available = round4(Number(stock) + (released.get(id) || 0));
    const req = round4(qty);
    if (req > available + 0.0001) {
      out.push({ productId: id, productName: name, unitName, requested: req, available });
    }
  }
  return out;
}

/** One line per product, e.g. "Soap: selling 12 Box, in stock 5 Box". */
export function describeShortages(shortages: OversellShortage[]): string[] {
  const fmt = (n: number, unit?: string) => (unit ? `${round4(n)} ${unit}` : String(round4(n)));
  return shortages.map(
    (s) =>
      `${s.productName}: selling ${fmt(s.requested, s.unitName)}, in stock ${fmt(Math.max(0, s.available), s.unitName)}`,
  );
}
