import { db } from '../../../core/database/db';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { offlineProfitSummary } from '../../reports/services/offlineProfit';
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
  /** Last 30 days, day by day */
  dailySalesData: ChartPoint[];
  /** Last 12 months */
  yearlySalesData: ChartPoint[];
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
          dailySalesData: Array.isArray(resData.dailySalesData) ? resData.dailySalesData : [],
          yearlySalesData: Array.isArray(resData.yearlySalesData) ? resData.yearlySalesData : [],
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
    const BILL_DAY = "SUBSTR(COALESCE(NULLIF(date, ''), createdAt), 1, 10)";
    const [year, month, day] = todayStr.split('-').map(Number);
    const chartStart = format(new Date(year, month - 12, 1), 'yyyy-MM-dd');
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
      todayProfit,
      recRes,
      chartSalesRes,
      chartPurchasesRes,
    ] = await Promise.all([
      db.execute(`
        SELECT SUM(total) as total, COUNT(*) as count FROM sales 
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
          SUM(stockQuantity * COALESCE(averageCost, cost)) as totalValue,
          COUNT(*) as count,
          SUM(CASE WHEN lowStockThreshold IS NOT NULL AND stockQuantity <= lowStockThreshold THEN 1 ELSE 0 END) as lowCount
        FROM products
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT COALESCE(SUM(CASE WHEN outstandingBalance > 0 THEN outstandingBalance ELSE 0 END), 0)
            + (SELECT COALESCE(SUM(due), 0) FROM sales WHERE ${POSTED} AND COALESCE(customerId, 0) = 0) as total,
          COUNT(*) as count
        FROM customers
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT COUNT(*) as count FROM suppliers
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT SUM(amount) as total FROM expenses
        WHERE date LIKE '${todayStr}%'
      `).catch(() => ({ rows: [] })),

      // The rules of the Profit & Loss report, so both show the same
      offlineProfitSummary(todayStr, todayStr),

      db.execute(`
        SELECT id, invoiceNumber, customerName, total, paymentStatus, date, createdAt
        FROM sales 
        WHERE LOWER(status) != 'cancelled'
        ORDER BY createdAt DESC LIMIT 5
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT ${BILL_DAY} as day, billAt, createdAt, total FROM sales
        WHERE ${POSTED} AND ${BILL_DAY} BETWEEN '${chartStart}' AND '${todayStr}'
      `).catch(() => ({ rows: [] })),

      db.execute(`
        SELECT ${BILL_DAY} as day, createdAt, total FROM purchases
        WHERE ${POSTED} AND ${BILL_DAY} BETWEEN '${chartStart}' AND '${todayStr}'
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

    const cogs = todayProfit.costOfGoodsSold;
    const profit = todayProfit.grossProfit;
    const netProfit = Math.round((profit - expenses) * 100) / 100;
    const profitMargin = Math.round(todayProfit.grossProfitMargin * 10) / 10;

    const recentSales: RecentSaleItem[] = (recRes.rows || []).map((row: any) => ({
      id: row.id,
      invoiceNumber: row.invoiceNumber || `INV-${row.id}`,
      customerName: row.customerName || 'Walk-in Customer',
      total: Number(row.total || 0),
      paymentStatus: row.paymentStatus || 'Paid',
      date: row.date || row.createdAt || todayStr,
    }));

    // Charts, up to the chosen day
    const chartSales = (chartSalesRes.rows || []) as any[];
    const chartPurchases = (chartPurchasesRes.rows || []) as any[];
    const points = (slots: { key: string; label: string }[], salesKey: (r: any) => string, purchaseKey = salesKey): ChartPoint[] => {
      const bySlot = new Map(slots.map((slot) => [slot.key, { label: slot.label, sales: 0, purchase: 0 }]));
      for (const r of chartSales) {
        const point = bySlot.get(salesKey(r));
        if (point) point.sales += Number(r.total || 0);
      }
      for (const r of chartPurchases) {
        const point = bySlot.get(purchaseKey(r));
        if (point) point.purchase += Number(r.total || 0);
      }
      return Array.from(bySlot.values()).map((p) => ({
        label: p.label,
        sales: Math.round(p.sales),
        purchase: Math.round(p.purchase),
      }));
    };
    const lastDays = (count: number, label: string) =>
      Array.from({ length: count }, (_, i) => {
        const d = new Date(year, month - 1, day - (count - 1 - i));
        return { key: format(d, 'yyyy-MM-dd'), label: format(d, label) };
      });
    const dayKey = (r: any) => String(r.day);
    const weeklySalesData = points(lastDays(7, 'EEE'), dayKey);
    const dailySalesData = points(lastDays(30, 'd MMM'), dayKey);
    const yearlySalesData = points(
      Array.from({ length: 12 }, (_, i) => {
        const d = new Date(year, month - 12 + i, 1);
        return { key: format(d, 'yyyy-MM'), label: format(d, 'MMM') };
      }),
      (r) => String(r.day).slice(0, 7),
    );
    // Slots of two hours. A purchase has no time of day, so the time it was entered counts
    const hourKey = (r: any, at: string) =>
      r.day === todayStr ? String(Math.min(6, Math.max(0, Math.floor((new Date(at).getHours() - 7) / 2)))) : '';
    const hourlySalesData = points(
      ['8 am', '10 am', '12 pm', '2 pm', '4 pm', '6 pm', '8 pm'].map((label, i) => ({ key: String(i), label })),
      (r) => hourKey(r, r.billAt || r.createdAt),
      (r) => hourKey(r, r.createdAt),
    );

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
      dailySalesData,
      yearlySalesData,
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
