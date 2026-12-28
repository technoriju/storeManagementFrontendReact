import { db } from '../../../core/database/db';
import { financialYearDates, financialYearLabel } from '../../../shared/utils/financialYear';

/**
 * Profit & Loss and Annual Report from the records of this device, with the rules of the server
 * (reports.service.ts, profitRows / getProfitReport / getAnnualReport). The cost of a sold line comes
 * from the server; a bill that was not sent yet uses today's average cost and counts as estimated.
 */

const rowsOf = (res: any): any[] => (Array.isArray(res?.rows) ? res.rows : res?.rows?._array || []);
const query = async (sql: string, args: any[] = []) => rowsOf(await db.execute(sql, args));
const r2 = (n: number) => Number(n.toFixed(2));
const percent = (part: number, of: number, digits: number) => (of > 0 ? Number(((part / of) * 100).toFixed(digits)) : 0);

const POSTED = "LOWER(status) IN ('completed', 'received')";
const DAY = "SUBSTR(COALESCE(NULLIF(date, ''), createdAt), 1, 10)";
const baseQuantity = (i: any) =>
  Number(i.quantity) / (i.unitType === 'sub' && Number(i.conversionRate) > 0 ? Number(i.conversionRate) : 1);

const byKey = (rows: any[], key: string) => {
  const map = new Map<number, any[]>();
  for (const r of rows) map.set(Number(r[key]), [...(map.get(Number(r[key])) || []), r]);
  return map;
};

/**
 * A row for each sale of the period and one that takes it back for each return of the period: a return
 * counts on the day of the return, also when its bill is older.
 */
async function profitRows(from: string, to: string) {
  const inPeriod = `SELECT id FROM sales WHERE ${POSTED} AND ${DAY} BETWEEN ? AND ?`;
  const returned = `SELECT id, saleId, ${DAY} as day, totalAmount, taxTotal FROM sale_returns
    WHERE saleId IN (SELECT id FROM sales WHERE ${POSTED}) AND ${DAY} BETWEEN ? AND ?`;
  const [sales, items, returns, returnItems] = await Promise.all([
    query(`SELECT id, ${DAY} as day, total, COALESCE(gst, 0) + COALESCE(orderTax, 0) as tax FROM sales WHERE ${POSTED} AND ${DAY} BETWEEN ? AND ?`, [from, to]),
    query(
      `SELECT i.*, COALESCE(p.averageCost, p.purchasePrice, p.cost) as todaysCost FROM sale_items i LEFT JOIN products p ON p.id = i.productId
       WHERE i.saleId IN (${inPeriod}) OR i.saleId IN (SELECT saleId FROM (${returned}))`,
      [from, to, from, to],
    ),
    query(returned, [from, to]),
    query(`SELECT * FROM sale_return_items WHERE saleReturnId IN (SELECT id FROM (${returned}))`, [from, to]),
  ]);
  const itemsOf = byKey(items, 'saleId');
  const returnItemsOf = byKey(returnItems, 'saleReturnId');
  const isKnown = (i: any) => i.costAmount !== null && i.costAmount !== undefined;
  const lineCost = (i: any) =>
    isKnown(i)
      ? Number(i.costAmount)
      : Number(i.todaysCost) > 0
      ? baseQuantity(i) * Number(i.todaysCost)
      : Number(i.quantity) * Number(i.unitPrice) * 0.7;
  const add = (list: any[], of: (i: any) => number) => list.reduce((a, i) => a + of(i), 0);

  let estimatedLines = 0;
  const saleRows = sales.map((sale) => {
    const lines = itemsOf.get(Number(sale.id)) || [];
    estimatedLines += lines.filter((i) => !isKnown(i) || i.costEstimated).length;
    const revenue = r2(Number(sale.total) - Number(sale.tax));
    const cost = r2(add(lines, lineCost));
    return { day: String(sale.day), orders: 1, total: Number(sale.total), tax: Number(sale.tax), revenue, returns: 0, returnedTotal: 0, cost, grossProfit: r2(revenue - cost) };
  });
  const returnRows = returns.map((r) => {
    const returnedTotal = Number(r.totalAmount || 0);
    const net = r2(returnedTotal - Number(r.taxTotal || 0));
    // The goods come back at the cost they were sold with
    const cost = r2(
      add(returnItemsOf.get(Number(r.id)) || [], (ri) => {
        const sold = (itemsOf.get(Number(r.saleId)) || []).filter((i) => Number(i.productId) === Number(ri.productId));
        const base = add(sold, baseQuantity);
        return base > 0 ? (add(sold, lineCost) / base) * baseQuantity(ri) : 0;
      }),
    );
    return { day: String(r.day), orders: 0, total: 0, tax: 0, revenue: -net, returns: net, returnedTotal, cost: -cost, grossProfit: r2(cost - net) };
  });
  return { rows: [...saleRows, ...returnRows], estimatedLines };
}

const sumOf = async (table: 'expenses' | 'incomes', from: string, to: string) =>
  Number(
    (await query(`SELECT COALESCE(SUM(amount), 0) as v FROM ${table} WHERE deletedAt IS NULL AND SUBSTR(date, 1, 10) BETWEEN ? AND ?`, [from, to]))[0]?.v || 0,
  );

export async function offlineProfitSummary(startDate?: string, endDate?: string) {
  const from = (startDate || '0000-01-01').slice(0, 10);
  const to = (endDate || '9999-12-31').slice(0, 10);
  const [{ rows, estimatedLines }, expenses, incomes] = await Promise.all([
    profitRows(from, to),
    sumOf('expenses', from, to),
    sumOf('incomes', from, to),
  ]);
  const add = (key: 'revenue' | 'cost' | 'tax' | 'returns') => r2(rows.reduce((a, r) => a + r[key], 0));
  const totalRevenue = add('revenue');
  const costOfGoodsSold = add('cost');
  const grossProfit = r2(totalRevenue - costOfGoodsSold);
  const netProfit = r2(grossProfit + incomes - expenses);
  return {
    totalRevenue,
    taxCollected: add('tax'),
    totalReturns: add('returns'),
    costOfGoodsSold,
    estimatedCostLines: estimatedLines,
    grossProfit,
    grossProfitMargin: percent(grossProfit, totalRevenue, 2),
    otherIncome: r2(incomes),
    totalExpenses: r2(expenses),
    netProfit,
    netProfitMargin: percent(netProfit, totalRevenue, 2),
  };
}

const MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];

/** One financial year: 2026 is April 2026 to March 2027. */
export async function offlineAnnualReport(year: number) {
  const { startDate: from, endDate: to } = financialYearDates(year);
  const before = financialYearDates(year - 1);
  const monthly = (table: string, column: string, where: string, day: string) =>
    query(`SELECT SUBSTR(${day}, 6, 2) as m, SUM(${column}) as v FROM ${table} WHERE ${where} AND ${day} BETWEEN ? AND ? GROUP BY m`, [from, to]);
  const [{ rows, estimatedLines }, purchases, purchaseReturns, expenses, incomes, lastYear] = await Promise.all([
    profitRows(from, to),
    monthly('purchases', 'total', POSTED, DAY),
    // Returns count in the month of the return, as in the net profit
    monthly('purchase_returns', 'totalAmount', `purchaseId IN (SELECT id FROM purchases WHERE ${POSTED})`, DAY),
    monthly('expenses', 'amount', 'deletedAt IS NULL', 'SUBSTR(date, 1, 10)'),
    monthly('incomes', 'amount', 'deletedAt IS NULL', 'SUBSTR(date, 1, 10)'),
    query(`SELECT COALESCE(SUM(total), 0) as v FROM sales WHERE ${POSTED} AND ${DAY} BETWEEN ? AND ?`, [before.startDate, before.endDate]),
  ]);
  const months = MONTHS.map((name, idx) => {
    const m = String(((idx + 3) % 12) + 1).padStart(2, '0');
    const of = (list: any[]) => r2(Number(list.find((x) => x.m === m)?.v || 0));
    const sold = rows.filter((r) => r.day.slice(5, 7) === m);
    const sales = r2(sold.reduce((a, r) => a + r.total, 0));
    const salesReturned = r2(sold.reduce((a, r) => a + r.returnedTotal, 0));
    const grossProfit = r2(sold.reduce((a, r) => a + r.grossProfit, 0));
    const netProfit = r2(grossProfit + of(incomes) - of(expenses));
    return {
      month: `${name} ${idx < 9 ? year : year + 1}`,
      sales,
      salesReturned,
      purchases: of(purchases),
      purchasesReturned: of(purchaseReturns),
      expenses: of(expenses),
      otherIncome: of(incomes),
      grossProfit,
      netProfit,
      // The net profit is without returns, so the sales it is measured on are too
      margin: percent(netProfit, sales - salesReturned, 1),
      orders: sold.reduce((a, r) => a + r.orders, 0),
    };
  });
  const add = (key: 'sales' | 'salesReturned' | 'purchases' | 'purchasesReturned' | 'expenses' | 'netProfit' | 'orders') => r2(months.reduce((a, m) => a + m[key], 0));
  const salesBefore = Number(lastYear[0]?.v || 0);
  return {
    summary: {
      year,
      yearLabel: financialYearLabel(year),
      totalTurnover: add('sales'),
      totalSalesReturned: add('salesReturned'),
      totalPurchases: add('purchases'),
      totalPurchasesReturned: add('purchasesReturned'),
      totalExpenses: add('expenses'),
      totalNetProfit: add('netProfit'),
      totalOrders: add('orders'),
      avgNetMargin: percent(add('netProfit'), add('sales') - add('salesReturned'), 1),
      growthRate: percent(add('sales') - salesBefore, salesBefore, 1),
      estimatedCostLines: estimatedLines,
    },
    months,
  };
}
