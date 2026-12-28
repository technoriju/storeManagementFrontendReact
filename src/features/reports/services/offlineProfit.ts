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

async function profitRows(from: string, to: string) {
  const inPeriod = `SELECT id FROM sales WHERE ${POSTED} AND ${DAY} BETWEEN ? AND ?`;
  const [sales, items, returns, returnItems] = await Promise.all([
    query(`SELECT id, ${DAY} as day, total, COALESCE(gst, 0) + COALESCE(orderTax, 0) as tax FROM sales WHERE ${POSTED} AND ${DAY} BETWEEN ? AND ?`, [from, to]),
    query(
      `SELECT i.*, COALESCE(p.averageCost, p.purchasePrice, p.cost) as todaysCost FROM sale_items i LEFT JOIN products p ON p.id = i.productId WHERE i.saleId IN (${inPeriod})`,
      [from, to],
    ),
    query(`SELECT id, saleId, totalAmount, taxTotal FROM sale_returns WHERE saleId IN (${inPeriod})`, [from, to]),
    query(
      `SELECT i.*, r.saleId FROM sale_return_items i JOIN sale_returns r ON r.id = i.saleReturnId WHERE r.saleId IN (${inPeriod})`,
      [from, to],
    ),
  ]);
  const itemsOf = byKey(items, 'saleId');
  const returnsOf = byKey(returns, 'saleId');
  const returnItemsOf = byKey(returnItems, 'saleId');

  let estimatedLines = 0;
  const rows = sales.map((sale) => {
    let cost = 0;
    const perBase = new Map<number, { cost: number; base: number }>();
    for (const i of itemsOf.get(Number(sale.id)) || []) {
      const known = i.costAmount !== null && i.costAmount !== undefined;
      if (!known || i.costEstimated) estimatedLines++;
      const c = known
        ? Number(i.costAmount)
        : Number(i.todaysCost) > 0
        ? baseQuantity(i) * Number(i.todaysCost)
        : Number(i.quantity) * Number(i.unitPrice) * 0.7;
      cost += c;
      const e = perBase.get(Number(i.productId)) || { cost: 0, base: 0 };
      e.cost += c;
      e.base += baseQuantity(i);
      perBase.set(Number(i.productId), e);
    }
    const saleReturns = returnsOf.get(Number(sale.id)) || [];
    const returnedTotal = saleReturns.reduce((a, r) => a + Number(r.totalAmount || 0), 0);
    const returned = returnedTotal - saleReturns.reduce((a, r) => a + Number(r.taxTotal || 0), 0);
    let returnedCost = 0;
    for (const ri of returnItemsOf.get(Number(sale.id)) || []) {
      const e = perBase.get(Number(ri.productId));
      if (e && e.base > 0) returnedCost += (e.cost / e.base) * baseQuantity(ri);
    }
    const revenue = r2(Number(sale.total) - Number(sale.tax) - returned);
    const net = r2(cost - returnedCost);
    return { day: String(sale.day), total: Number(sale.total), tax: Number(sale.tax), revenue, returns: r2(returned), returnedTotal, cost: net, grossProfit: r2(revenue - net) };
  });
  return { rows, estimatedLines };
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
    // Returns count in the month of the bill, as in the net profit
    query(
      `SELECT SUBSTR(p.day, 6, 2) as m, SUM(r.totalAmount) as v FROM purchase_returns r
       JOIN (SELECT id, ${DAY} as day FROM purchases WHERE ${POSTED}) p ON p.id = r.purchaseId
       WHERE p.day BETWEEN ? AND ? GROUP BY m`,
      [from, to],
    ),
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
      orders: sold.length,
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
