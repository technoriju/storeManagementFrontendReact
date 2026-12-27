/** Shared maths of sale returns and purchase returns. */

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

export interface BillLine {
  productId: any;
  quantity: any;
  unitPrice?: any;
  discount?: any;
  taxAmount?: any;
  unitType?: any;
  conversionRate?: any;
}

/** How many of the line's own unit make one stock unit: 10 for pieces of a box of 10, else 1. */
const perStockUnit = (line: { unitType?: any; conversionRate?: any }): number => {
  const rate = Number(line.conversionRate || 1);
  return line.unitType === 'sub' && rate > 0 ? rate : 1;
};

/** Unit of a return line from the server: it sends the quantity and the stock quantity only. */
export const returnLineUnit = (it: any): { unitType: 'base' | 'sub'; conversionRate: number } => {
  const base = Number(it.baseQuantity || 0);
  const ratio = base > 0 ? Number(it.quantity || 0) / base : 0;
  if (ratio > 1.0001) return { unitType: 'sub', conversionRate: round4(ratio) };
  return { unitType: it.unitType === 'sub' ? 'sub' : 'base', conversionRate: Number(it.conversionRate || 1) || 1 };
};

export interface Returned {
  /** product id -> quantity already returned, in stock units */
  baseQuantity: Record<number, number>;
  /** value of the returns made so far */
  value: number;
}

export const NOTHING_RETURNED: Returned = { baseQuantity: {}, value: 0 };

export const sumReturned = (
  lines: Array<{ productId: any; quantity: any; unitType?: any; conversionRate?: any }>,
  value: number,
): Returned => {
  const baseQuantity: Record<number, number> = {};
  for (const l of lines) {
    const id = Number(l.productId);
    if (id) baseQuantity[id] = round4((baseQuantity[id] || 0) + Number(l.quantity || 0) / perStockUnit(l));
  }
  return { baseQuantity, value: round2(value) };
};

export interface ReturnableLine {
  alreadyReturned: number;
  maxReturnable: number;
  /** Per unit, after the line's share of a discount or tax given on the whole bill */
  unitDiscount: number;
  unitTax: number;
  unitNet: number;
  /** Value of maxReturnable; the lines add up to what is left of the bill (without shipping) */
  fullTotal: number;
}

/**
 * What can still come back for every line of a bill and what it is worth.
 * - Quantities are compared in stock units, so a product sold as a box and as pieces is right.
 * - A discount or tax on the whole bill is shared over the lines. Without it, returning all goods
 *   of a bill of 1000 with 100 off gave 1000 back, a false advance of 100.
 */
export const returnableLines = (
  bill: { total?: any; shipping?: any },
  lines: BillLine[],
  returned: Returned,
): ReturnableLine[] => {
  const net = lines.map((l) => {
    const qty = Number(l.quantity || 0);
    const goods = Math.max(0, qty * Number(l.unitPrice || 0) - Number(l.discount || 0));
    return { qty, value: goods + Number(l.taxAmount || 0) };
  });
  const linesTotal = net.reduce((s, n) => s + n.value, 0);
  const goodsTotal = Number(bill.total || 0) - Number(bill.shipping || 0);
  const factor = linesTotal > 0 && goodsTotal > 0 ? goodsTotal / linesTotal : 1;

  const left = { ...returned.baseQuantity };
  const result = lines.map((l, i) => {
    const per = perStockUnit(l);
    const id = Number(l.productId);
    const { qty, value } = net[i];
    const taken = Math.min(qty / per, left[id] || 0);
    left[id] = (left[id] || 0) - taken;
    const alreadyReturned = round4(taken * per);
    const maxReturnable = Math.max(0, round4(qty - alreadyReturned));
    const unitNet = qty > 0 ? (value * factor) / qty : 0;
    const share = qty > 0 ? (value * (factor - 1)) / qty : 0;
    return {
      alreadyReturned,
      maxReturnable,
      unitDiscount: (qty > 0 ? Number(l.discount || 0) / qty : 0) + Math.max(0, -share),
      unitTax: (qty > 0 ? Number(l.taxAmount || 0) / qty : 0) + Math.max(0, share),
      unitNet,
      fullTotal: round2(maxReturnable * unitNet),
    };
  });

  // Paise lost by rounding every line go to the last one, so a full return clears the bill exactly
  const last = [...result].reverse().find((r) => r.maxReturnable > 0);
  if (last && goodsTotal > 0) {
    const rest = round2(goodsTotal - returned.value - result.reduce((s, r) => s + r.fullTotal, 0));
    if (rest !== 0 && Math.abs(rest) <= 0.02 * lines.length + 0.005) last.fullTotal = round2(last.fullTotal + rest);
  }
  return result;
};

/** Value of returning `qty` of a line. */
export const returnLineTotal = (
  line: { maxReturnableQuantity: number; unitNet: number; fullTotal: number },
  qty: number,
): number => (qty > 0 && qty === line.maxReturnableQuantity ? line.fullTotal : round2(Math.max(0, qty) * line.unitNet));
