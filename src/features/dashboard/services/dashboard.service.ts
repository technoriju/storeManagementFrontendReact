import { getLocalDateString } from '../../../shared/utils/dateUtils';
import { db } from '../../../core/database/db';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { format } from 'date-fns';

export interface RecentSaleItem {
  id: number;
  invoiceNumber: string;
  customerName: string;
  total: number;
  paymentStatus: string;
  date: string;
}

export interface ChartPoint {
  label: string;
  sales: number;
  purchase: number;
}

export interface CustomerDistribution {
  firstTime: number;
  returnCount: number;
}

export interface DashboardMetrics {
  selectedDate?: string;
  todaySales: number;
  todayPurchases: number;
  todayCogs?: number;
  currentStockValue: number;
  outstanding: number;
  profit: number;
  netProfit?: number;
  profitMargin?: number;
  expenses: number;
  todayOrdersCount: number;
  totalSales: number;
  totalPurchases: number;
  totalSalesReturn: number;
  totalPurchaseReturn: number;
  totalCustomers: number;
  totalSuppliers: number;
  totalProducts: number;
  lowStockCount: number;
  recentSales: RecentSaleItem[];
  hourlySalesData: ChartPoint[];
  weeklySalesData: ChartPoint[];
  monthlySalesData: ChartPoint[];
  customerDistribution?: CustomerDistribution;
}

const cachedMetricsMap = new Map<string, { timestamp: number; data: DashboardMetrics }>();
const CACHE_TTL = 10000; // 10 seconds memory cache

export class DashboardService {
  /**
   * Returns dashboard metrics.
   * Fetches from backend API first; falls back to local SQLite if offline or network error.
   * Uses stale-while-revalidate caching for instant rendering.
   */
  static async getMetrics(forceRefresh = false, selectedDate?: string): Promise<DashboardMetrics> {
    const cacheKey = selectedDate || 'today';
    const now = Date.now();
    const cached = cachedMetricsMap.get(cacheKey);
    if (!forceRefresh && cached && now - cached.timestamp < CACHE_TTL) {
      return cached.data;
    }

    // 1. Try Backend API first for complete, aggregated real data
    try {
      const response = await apiClient.get(API_ENDPOINTS.DASHBOARD.METRICS, {
        params: selectedDate ? { date: selectedDate } : undefined,
        timeout: 4000,
      });
      const resData = response.data?.data || response.data;
      if (resData && typeof resData === 'object' && resData.totalProducts !== undefined) {
        const metrics: DashboardMetrics = {
          selectedDate: resData.selectedDate || selectedDate,
          todaySales: Number(resData.todaySales || 0),
          todayPurchases: Number(resData.todayPurchases || 0),
          todayCogs: resData.todayCogs !== undefined ? Number(resData.todayCogs) : undefined,
          currentStockValue: Number(resData.currentStockValue || 0),
          outstanding: Number(resData.outstanding || 0),
          profit: Number(resData.profit || 0),
          netProfit: resData.netProfit !== undefined ? Number(resData.netProfit) : undefined,
          profitMargin: resData.profitMargin !== undefined ? Number(resData.profitMargin) : undefined,
          expenses: Number(resData.expenses || 0),
          todayOrdersCount: Number(resData.todayOrdersCount || 0),
          totalSales: Number(resData.totalSales || 0),
          totalPurchases: Number(resData.totalPurchases || 0),
          totalSalesReturn: Number(resData.totalSalesReturn || 0),
          totalPurchaseReturn: Number(resData.totalPurchaseReturn || 0),
          totalCustomers: Number(resData.totalCustomers || 0),
          totalSuppliers: Number(resData.totalSuppliers || 0),
          totalProducts: Number(resData.totalProducts || 0),
          lowStockCount: Number(resData.lowStockCount || 0),
          recentSales: Array.isArray(resData.recentSales) ? resData.recentSales : [],
          hourlySalesData: Array.isArray(resData.hourlySalesData) ? resData.hourlySalesData : [],
          weeklySalesData: Array.isArray(resData.weeklySalesData) ? resData.weeklySalesData : [],
          monthlySalesData: Array.isArray(resData.monthlySalesData) ? resData.monthlySalesData : [],
          customerDistribution: resData.customerDistribution || { firstTime: 0, returnCount: 0 },
        };
        cachedMetricsMap.set(cacheKey, { timestamp: Date.now(), data: metrics });
        return metrics;
      }
    } catch (apiError) {
      // Backend offline or unreachable, fall through to local SQLite
      console.warn('Dashboard: API unavailable, calculating from local database...', apiError);
    }

    // 2. Fallback to Local SQLite (Optimized with Promise.all)
    const localData = await this.getMetricsFromLocalDb(selectedDate);
    cachedMetricsMap.set(cacheKey, { timestamp: Date.now(), data: localData });
    return localData;
  }

  /**
   * Fast parallel calculation from local SQLite database
   */
  private static async getMetricsFromLocalDb(selectedDate?: string): Promise<DashboardMetrics> {
    const targetDateStr = selectedDate || format(new Date(), 'yyyy-MM-dd');
    const todayStr = targetDateStr;
    // Same rules as the server: completed bills only, on the date of the bill
    const POSTED = "LOWER(status) IN ('completed', 'received')";
    const billedToday = `COALESCE(NULLIF(date, ''), createdAt) LIKE '${todayStr}%'`;

    const [
      salesRes,
      allSalesRes,
      purchasesRes,
      allPurchasesRes,
      sReturnRes,
      pReturnRes,
      stockRes,
      custOutRes,
      suppRes,
      expRes,
      cogsRes,
      returnedRes,
      recRes,
      weeklySalesRes,
      weeklyPurchasesRes,
      monthlySalesRes,
      monthlyPurchasesRes,
    ] = await Promise.all([
      db.execute(`
        SELECT SUM(total) as total, SUM(gst) as tax, COUNT(*) as count FROM sales 
        WHERE ${billedToday} AND ${POSTED}
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(total) as total FROM sales WHERE ${POSTED}
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(total) as total FROM purchases 
        WHERE ${billedToday} AND ${POSTED}
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(total) as total FROM purchases WHERE ${POSTED}
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(totalAmount) as total FROM sale_returns
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(totalAmount) as total FROM purchase_returns
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT 
          SUM(stockQuantity * cost) as totalValue,
          COUNT(*) as count,
          SUM(CASE WHEN lowStockThreshold IS NOT NULL AND stockQuantity <= lowStockThreshold THEN 1 ELSE 0 END) as lowCount
        FROM products
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(CASE WHEN outstandingBalance > 0 THEN outstandingBalance ELSE 0 END) as total, COUNT(*) as count FROM customers
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT COUNT(*) as count FROM suppliers
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(amount) as total FROM expenses
        WHERE date LIKE '${todayStr}%'
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(
          si.quantity * CASE 
            WHEN si.unitCost IS NOT NULL AND si.unitCost > 0 THEN si.unitCost
            WHEN p.purchasePrice IS NOT NULL AND p.purchasePrice > 0 THEN (
              CASE
                WHEN p.conversionRate > 1 AND (si.unitType = 'sub' OR si.unitPrice < p.purchasePrice * 0.6) THEN (p.purchasePrice / p.conversionRate)
                ELSE p.purchasePrice
              END
            )
            WHEN p.cost IS NOT NULL AND p.cost > 0 THEN (
              CASE
                WHEN p.conversionRate > 1 AND (si.unitType = 'sub' OR si.unitPrice < p.cost * 0.6) THEN (p.cost / p.conversionRate)
                ELSE p.cost
              END
            )
            ELSE 0
          END
        ) as total 
        FROM sale_items si
        JOIN products p ON si.productId = p.id
        JOIN sales s ON si.saleId = s.id
        WHERE COALESCE(NULLIF(s.date, ''), s.createdAt) LIKE '${todayStr}%' AND LOWER(s.status) IN ('completed', 'received')
      `).catch(() => ({ rows: [] })),

      // Goods given back from today's bills
      db.execute(`
        SELECT 
          SUM(ri.total - COALESCE(ri.taxAmount, 0)) as revenue,
          SUM(ri.quantity * COALESCE(p.purchasePrice, p.cost, 0) / (CASE WHEN ri.unitType = 'sub' AND ri.conversionRate > 0 THEN ri.conversionRate ELSE 1 END)) as cost
        FROM sale_return_items ri
        JOIN sale_returns r ON ri.saleReturnId = r.id
        JOIN sales s ON r.saleId = s.id
        JOIN products p ON ri.productId = p.id
        WHERE COALESCE(NULLIF(s.date, ''), s.createdAt) LIKE '${todayStr}%' AND LOWER(s.status) IN ('completed', 'received')
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT id, invoiceNumber, customerName, total, paymentStatus, date, createdAt
        FROM sales 
        WHERE LOWER(status) != 'cancelled'
        ORDER BY createdAt DESC LIMIT 5
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT date, createdAt, total FROM sales
        WHERE ${POSTED} AND (date >= date('now', '-7 days') OR createdAt >= date('now', '-7 days'))
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT date, createdAt, total FROM purchases
        WHERE ${POSTED} AND (date >= date('now', '-7 days') OR createdAt >= date('now', '-7 days'))
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT date, createdAt, total FROM sales
        WHERE ${POSTED} AND (date >= date('now', '-6 months') OR createdAt >= date('now', '-6 months'))
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT date, createdAt, total FROM purchases
        WHERE ${POSTED} AND (date >= date('now', '-6 months') OR createdAt >= date('now', '-6 months'))
      `).catch(() => ({ rows: [] })),
    ]);

    const todaySales = Number(salesRes.rows?.[0]?.total || 0);
    const todayOrdersCount = Number(salesRes.rows?.[0]?.count || 0);
    const totalSales = Number(allSalesRes.rows?.[0]?.total || 0);
    const todayPurchases = Number(purchasesRes.rows?.[0]?.total || 0);
    const totalPurchases = Number(allPurchasesRes.rows?.[0]?.total || 0);
    const totalSalesReturn = Number(sReturnRes.rows?.[0]?.total || 0);
    const totalPurchaseReturn = Number(pReturnRes.rows?.[0]?.total || 0);
    const currentStockValue = Number(stockRes.rows?.[0]?.totalValue || 0);
    const totalProducts = Number(stockRes.rows?.[0]?.count || 0);
    const lowStockCount = Number(stockRes.rows?.[0]?.lowCount || 0);
    const outstanding = Number(custOutRes.rows?.[0]?.total || 0);
    const totalCustomers = Number(custOutRes.rows?.[0]?.count || 0);
    const totalSuppliers = Number(suppRes.rows?.[0]?.count || 0);
    const expenses = Number(expRes.rows?.[0]?.total || 0);

    const returned = returnedRes.rows?.[0];
    const cogs = Math.round((Number(cogsRes.rows?.[0]?.total || 0) - Number(returned?.cost || 0)) * 100) / 100;
    // Tax collected is not income
    const todayNet = todaySales - Number(salesRes.rows?.[0]?.tax || 0) - Number(returned?.revenue || 0);
    const profit = Math.round((todayNet - cogs) * 100) / 100;
    const netProfit = Math.round((profit - expenses) * 100) / 100;
    const profitMargin = todayNet > 0 ? Math.round(((profit / todayNet) * 100) * 10) / 10 : 0;

    const recentSales: RecentSaleItem[] = (recRes.rows || []).map((row: any) => ({
      id: row.id,
      invoiceNumber: row.invoiceNumber || `INV-${row.id}`,
      customerName: row.customerName || 'Walk-in Customer',
      total: Number(row.total || 0),
      paymentStatus: row.paymentStatus || 'Paid',
      date: row.date || row.createdAt || todayStr,
    }));

    // Build real weekly chart points from local DB
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const weeklyMap = new Map<string, { sales: number; purchase: number }>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = format(d, 'yyyy-MM-dd');
      weeklyMap.set(key, { sales: 0, purchase: 0 });
    }

    for (const r of weeklySalesRes.rows || []) {
      const key = getLocalDateString(r.date || r.createdAt);
      const entry = weeklyMap.get(key);
      if (entry) entry.sales += Number(r.total || 0);
    }
    for (const r of weeklyPurchasesRes.rows || []) {
      const key = getLocalDateString(r.date || r.createdAt);
      const entry = weeklyMap.get(key);
      if (entry) entry.purchase += Number(r.total || 0);
    }

    const weeklySalesData: ChartPoint[] = Array.from(weeklyMap.entries()).map(([key, val]) => {
      const d = new Date(key);
      return {
        label: isNaN(d.getTime()) ? key : dayNames[d.getDay()],
        sales: Math.round(val.sales),
        purchase: Math.round(val.purchase),
      };
    });

    // Build real monthly chart points from local DB
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyMap = new Map<string, { label: string; sales: number; purchase: number }>();
    for (let i = 5; i >= 0; i--) {
      const baseDate = selectedDate ? new Date(selectedDate) : new Date();
      const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
      const key = format(d, 'yyyy-MM');
      monthlyMap.set(key, { label: monthNames[d.getMonth()], sales: 0, purchase: 0 });
    }

    for (const r of monthlySalesRes.rows || []) {
      const key = (r.date || r.createdAt || '').slice(0, 7);
      const entry = monthlyMap.get(key);
      if (entry) entry.sales += Number(r.total || 0);
    }
    for (const r of monthlyPurchasesRes.rows || []) {
      const key = (r.date || r.createdAt || '').slice(0, 7);
      const entry = monthlyMap.get(key);
      if (entry) entry.purchase += Number(r.total || 0);
    }

    const monthlySalesData: ChartPoint[] = Array.from(monthlyMap.values()).map((m) => ({
      label: m.label,
      sales: Math.round(m.sales),
      purchase: Math.round(m.purchase),
    }));

    const hourlySalesData: ChartPoint[] = [
      { label: '8 am', sales: 0, purchase: 0 },
      { label: '10 am', sales: 0, purchase: 0 },
      { label: '12 pm', sales: 0, purchase: 0 },
      { label: '2 pm', sales: 0, purchase: 0 },
      { label: '4 pm', sales: 0, purchase: 0 },
      { label: '6 pm', sales: 0, purchase: 0 },
      { label: '8 pm', sales: 0, purchase: 0 },
    ];

    // Customers with one bill and with more, as the server counts them
    const billCounts = await db
      .execute(
        `SELECT COUNT(*) as bills FROM sales
         WHERE customerId IS NOT NULL AND LOWER(status) IN ('completed', 'received') GROUP BY customerId`,
      )
      .catch(() => ({ rows: [] }));
    const groups = ((billCounts.rows as any[]) || []).map((row) => Number(row.bills));
    const returnCount = groups.filter((bills) => bills > 1).length;

    return {
      selectedDate: todayStr,
      todaySales,
      todayPurchases,
      todayCogs: cogs,
      currentStockValue,
      outstanding,
      profit,
      netProfit,
      profitMargin,
      expenses,
      todayOrdersCount,
      totalSales,
      totalPurchases,
      totalSalesReturn,
      totalPurchaseReturn,
      totalCustomers,
      totalSuppliers,
      totalProducts,
      lowStockCount,
      recentSales,
      hourlySalesData,
      weeklySalesData,
      monthlySalesData,
      customerDistribution: {
        firstTime: groups.length > 0 ? groups.length - returnCount : totalCustomers,
        returnCount,
      },
    };
  }

  static clearCache(dateStr?: string) {
    if (dateStr) {
      cachedMetricsMap.delete(dateStr);
    } else {
      cachedMetricsMap.clear();
    }
  }
}
