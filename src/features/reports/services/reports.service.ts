import { db } from '../../../core/database/db';
import { apiClient } from '../../../core/api/api-client';
import { getLocalDateString } from '../../../shared/utils/dateUtils';
import { financialYearOf } from '../../../shared/utils/financialYear';
import { offlineAnnualReport, offlineProfitSummary } from './offlineProfit';

export interface ReportFilters {
  startDate?: string;
  endDate?: string;
  branchId?: string;
  productId?: string;
  customerId?: string;
  supplierId?: string;
  search?: string;
  status?: string;
  paymentStatus?: string;
  category?: string;
  page?: number;
  limit?: number;
  year?: number;
}

export interface PaginatedReportResult<T = any> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary?: any;
}

/** Last day of a period that is over, for reports of a state (stock). Undefined: the state of now. */
export const pastDay = (endDate?: string): string | undefined =>
  endDate && endDate.slice(0, 10) < getLocalDateString() ? endDate.slice(0, 10) : undefined;

export class ReportsService {
  /** Date of a bill; the time of entry only when it has none */
  private static billDate(alias: string) {
    return `COALESCE(NULLIF(${alias}.date, ''), ${alias}.createdAt)`;
  }

  /** Local day of a payment. The time is UTC: cut to 10 characters it is the day before until 05:30 in India */
  private static readonly PAY_DATE = "COALESCE(date(COALESCE(p.paidAt, p.createdAt), 'localtime'), '')";

  /** Bills of a party in the local database, by its own id or the id on the server. */
  private static billsOf(party: 'customer' | 'supplier', partyRow: string) {
    const bills = party === 'customer' ? 'sales' : 'purchases';
    return `SELECT b.id FROM ${bills} b WHERE (b.${party}Id = ${partyRow}.id OR (${partyRow}.backendId IS NOT NULL AND b.${party}Id = ${partyRow}.backendId)) AND LOWER(b.status) IN ('completed', 'received')`;
  }

  /** Returns of a party by the day of the return, like the server. */
  private static returnedTotal(party: 'customer' | 'supplier', partyRow: string, filters: ReportFilters) {
    const [returns, billId] = party === 'customer' ? ['sale_returns', 'saleId'] : ['purchase_returns', 'purchaseId'];
    return `COALESCE((SELECT SUM(r.totalAmount) FROM ${returns} r
            WHERE r.${billId} IN (${this.billsOf(party, partyRow)}) AND ${this.buildDateCondition('r.date', filters)}), 0) as totalReturned`;
  }

  /** Money of a party by the day it was paid, refunds taken off, like the server. */
  private static paidTotal(party: 'customer' | 'supplier', partyRow: string, filters: ReportFilters) {
    return `COALESCE((SELECT SUM(${this.paidAmount(party)}) FROM payments p
            WHERE (p.${party}Id = ${partyRow}.id OR (${partyRow}.backendId IS NOT NULL AND p.${party}Id = ${partyRow}.backendId))
              AND LOWER(COALESCE(p.method, '')) != 'adjustment' AND ${this.buildDateCondition(this.PAY_DATE, filters)}), 0) as totalPaid`;
  }

  /** Money from a customer and money to a supplier lower what is open; a refund adds to it */
  private static paidAmount(party: 'customer' | 'supplier') {
    const usual = party === 'customer' ? "'receive', 'received'" : "'pay', 'paid'";
    return `CASE WHEN LOWER(COALESCE(NULLIF(p.type, ''), ${party === 'customer' ? "'receive'" : "'pay'"})) IN (${usual}) THEN p.amount ELSE -p.amount END`;
  }

  /** Returns of one party in the local database, for its statement. */
  private static async localReturns(party: 'customer' | 'supplier', partyId: string, filters: ReportFilters) {
    const [returns, billId, bills] =
      party === 'customer' ? ['sale_returns', 'saleId', 'sales'] : ['purchase_returns', 'purchaseId', 'purchases'];
    const res = await db.execute(`
        SELECT r.id, r.returnNumber, SUBSTR(r.date, 1, 10) as date, r.totalAmount as amount,
          (SELECT b.invoiceNumber FROM ${bills} b WHERE b.id = r.${billId}) as invoiceNumber
        FROM ${returns} r JOIN ${party}s x ON (x.id = '${partyId}' OR x.backendId = '${partyId}')
        WHERE r.${billId} IN (${this.billsOf(party, 'x')}) AND ${this.buildDateCondition('r.date', filters)}
        ORDER BY r.id DESC
      `);
    return this.extractDbRows(res);
  }

  /** What was open with one party in the local database before the first day of a statement. */
  private static async localBalanceBefore(party: 'customer' | 'supplier', partyId: string, startDate?: string): Promise<number> {
    const [bills, returns, billId] =
      party === 'customer' ? ['sales', 'sale_returns', 'saleId'] : ['purchases', 'purchase_returns', 'purchaseId'];
    const before = (day: string) => (startDate ? `${day} < '${startDate}'` : '1 = 0');
    const res = await db.execute(`
        SELECT COALESCE(x.openingBalance, 0)
          + COALESCE((SELECT SUM(b.total) FROM ${bills} b
              WHERE b.id IN (${this.billsOf(party, 'x')}) AND ${before(`SUBSTR(${this.billDate('b')}, 1, 10)`)}), 0)
          - COALESCE((SELECT SUM(r.totalAmount) FROM ${returns} r
              WHERE r.${billId} IN (${this.billsOf(party, 'x')}) AND ${before('SUBSTR(r.date, 1, 10)')}), 0)
          - COALESCE((SELECT SUM(${this.paidAmount(party)}) FROM payments p
              WHERE (p.${party}Id = x.id OR (x.backendId IS NOT NULL AND p.${party}Id = x.backendId)) AND ${before(this.PAY_DATE)}), 0) as balance
        FROM ${party}s x WHERE x.id = '${partyId}' OR x.backendId = '${partyId}'
      `);
    return Number(Number(this.extractDbRows(res)[0]?.balance || 0).toFixed(2));
  }

  /** Returns of one party as the server sends them. */
  private static mapReturns(returns: any): any[] {
    return (Array.isArray(returns) ? returns : []).map((r: any) => ({
      id: r.id,
      returnNumber: r.returnNumber || '',
      date: r.returnDate ? getLocalDateString(r.returnDate) : '',
      invoiceNumber: r.invoiceNumber || '',
      amount: Number(r.totalAmount || 0),
    }));
  }

  private static buildDateCondition(field: string, filters: ReportFilters) {
    let condition = '1=1';
    if (filters.startDate) {
      condition += ` AND ((${field} >= '${filters.startDate}') OR (SUBSTR(${field}, 1, 10) >= '${filters.startDate}'))`;
    }
    if (filters.endDate) {
      const dateOnly = filters.endDate.split('T')[0];
      condition += ` AND ((${field} <= '${dateOnly}') OR (SUBSTR(${field}, 1, 10) <= '${dateOnly}') OR (${field} <= '${filters.endDate}'))`;
    }
    return condition;
  }

  static parsePaginatedApiResponse<T = any>(
    apiRes: any,
    filters: ReportFilters,
    mapper?: (item: any, index: number) => T
  ): PaginatedReportResult<T> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    if (!apiRes) {
      return { data: [], total: 0, page, limit, totalPages: 1 };
    }

    const body = apiRes.data !== undefined ? apiRes.data : apiRes;
    const inner =
      body?.data !== undefined && typeof body.data === 'object' && !Array.isArray(body.data)
        ? body.data
        : body;

    let rawList: any[] = [];
    if (Array.isArray(inner?.data)) {
      rawList = inner.data;
    } else if (Array.isArray(inner)) {
      rawList = inner;
    } else if (Array.isArray(body?.data)) {
      rawList = body.data;
    } else if (Array.isArray(body?.items)) {
      rawList = body.items;
    } else if (Array.isArray(body?.rows)) {
      rawList = body.rows;
    }

    const pagination = inner?.pagination || body?.pagination;
    const total = Number(
      pagination?.totalRecords ?? pagination?.total ?? inner?.total ?? body?.total ?? rawList.length
    );
    const totalPages = Number(
      pagination?.totalPages ?? inner?.totalPages ?? body?.totalPages ?? Math.max(1, Math.ceil(total / limit))
    );
    const summary = inner?.summary || body?.summary;

    const data = mapper ? rawList.map(mapper) : rawList;

    return {
      data,
      total,
      page,
      limit,
      totalPages,
      summary,
    };
  }

  static formatDbResult<T = any>(
    rows: any[],
    filters: ReportFilters,
    mapper?: (item: any, index: number) => T,
    customSummary?: any
  ): PaginatedReportResult<T> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const paged = rows.slice(offset, offset + limit);
    const data = mapper ? paged.map(mapper) : paged;

    return {
      data,
      total,
      page,
      limit,
      totalPages,
      summary: customSummary,
    };
  }

  static unpackApiArray(res: any): any[] {
    if (!res) return [];
    const body = res.data !== undefined ? res.data : res;
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    if (Array.isArray(body?.data?.data)) return body.data.data;
    if (Array.isArray(body?.items)) return body.items;
    if (Array.isArray(body?.data?.items)) return body.data.items;
    if (Array.isArray(body?.rows)) return body.rows;
    if (Array.isArray(body?.data?.rows)) return body.data.rows;
    return [];
  }

  static extractDbRows(res: any): any[] {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (res.rows) {
      if (Array.isArray(res.rows)) return res.rows;
      if (Array.isArray(res.rows._array)) return res.rows._array;
      if (typeof res.rows.length === 'number') {
        const arr = [];
        for (let i = 0; i < res.rows.length; i++) {
          arr.push(typeof res.rows.item === 'function' ? res.rows.item(i) : res.rows[i]);
        }
        return arr;
      }
    }
    if (Array.isArray(res._array)) return res._array;
    return [];
  }

  // 1. Sales Report
  static async getSalesReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/sales', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          startDate: filters.startDate,
          endDate: filters.endDate,
          customerId: filters.customerId,
          branchId: filters.branchId,
          status: filters.status,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => {
        const grandTotal = item.grandTotal !== undefined ? item.grandTotal : item.total || 0;
        const paid = item.paidAmount !== undefined ? item.paidAmount : item.paid || 0;
        const due = item.dueAmount !== undefined ? item.dueAmount : Math.max(0, grandTotal - paid);
        const custName = (item.customerName && String(item.customerName).trim()) ||
          item.customer?.name ||
          item.partyName ||
          (item.customerId ? `Customer #${item.customerId}` : 'Walk-in Customer');

        return {
          ...item,
          customerName: custName,
          date: item.saleDate ? getLocalDateString(item.saleDate) : (item.date ? getLocalDateString(item.date) : ''),
          subtotal: item.subTotal !== undefined ? item.subTotal : item.subtotal || grandTotal,
          tax: item.taxTotal !== undefined ? item.taxTotal : item.tax || 0,
          discount: item.discountTotal !== undefined ? item.discountTotal : item.discount || 0,
          total: grandTotal,
          returned: item.returnedAmount || 0,
          paid,
          due,
          paymentStatus: item.paymentStatus || (Number(due) <= 0 ? 'Paid' : Number(paid) > 0 ? 'Partial' : 'Unpaid'),
          paymentMethod: String(item.paymentMethod || '-').toUpperCase(),
        };
      });
      return parsed;
    } catch {}

    try {
      let query = `
        SELECT 
          s.id, 
          s.invoiceNumber, 
          COALESCE(s.date, SUBSTR(s.createdAt, 1, 10)) as date, 
          CASE 
            WHEN s.customerName IS NOT NULL AND TRIM(s.customerName) != '' THEN s.customerName
            WHEN c.name IS NOT NULL AND TRIM(c.name) != '' THEN c.name
            WHEN s.customerId IS NOT NULL THEN 'Customer #' || s.customerId
            ELSE 'Walk-in Customer'
          END as customerName,
          COALESCE(s.subtotal, s.total) as subtotal,
          COALESCE(s.gst, 0) + COALESCE(s.orderTax, 0) as tax,
          COALESCE(s.discount, 0) as discount,
          s.total, 
          COALESCE((SELECT SUM(r.totalAmount) FROM sale_returns r WHERE r.saleId = s.id), 0) as returned,
          COALESCE(s.paid, 0) as paid, 
          COALESCE(s.due, 0) as due, 
          COALESCE(s.paymentStatus, 'Unpaid') as paymentStatus, 
          COALESCE((SELECT UPPER(p.method) FROM payments p WHERE p.reference = s.invoiceNumber LIMIT 1), '-') as paymentMethod,
          s.status
        FROM sales s
        LEFT JOIN customers c ON (s.customerId = c.id OR (c.backendId IS NOT NULL AND s.customerId = c.backendId))
        WHERE ${this.buildDateCondition(this.billDate('s'), filters)} AND LOWER(s.status) IN ('completed', 'received')
      `;

      if (filters.customerId) {
        query += ` AND s.customerId = '${filters.customerId}'`;
      }
      if (filters.search) {
        const safeSearch = filters.search.replace(/'/g, "''");
        query += ` AND (s.invoiceNumber LIKE '%${safeSearch}%' OR s.customerName LIKE '%${safeSearch}%' OR c.name LIKE '%${safeSearch}%')`;
      }
      query += ' ORDER BY s.id DESC';

      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalSalesCount: rows.length,
        totalGrandTotal: rows.reduce((acc, r) => acc + Number(r.total || 0), 0),
        totalReturned: rows.reduce((acc, r) => acc + Number(r.returned || 0), 0),
        totalPaid: rows.reduce((acc, r) => acc + Number(r.paid || 0), 0),
        totalDue: rows.reduce((acc, r) => acc + Number(r.due || 0), 0),
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  // 2. Purchase Report
  static async getPurchasesReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/purchases', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          startDate: filters.startDate,
          endDate: filters.endDate,
          supplierId: filters.supplierId,
          branchId: filters.branchId,
          status: filters.status,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => {
        const grandTotal = item.grandTotal !== undefined ? item.grandTotal : item.total || 0;
        const paid = item.paidAmount !== undefined ? item.paidAmount : item.paid || 0;
        const due = item.dueAmount !== undefined ? item.dueAmount : Math.max(0, grandTotal - paid);
        const suppName = (item.supplierName && String(item.supplierName).trim()) ||
          item.supplier?.name ||
          item.partyName ||
          (item.supplierId ? `Supplier #${item.supplierId}` : 'Supplier');

        return {
          ...item,
          supplierName: suppName,
          date: item.purchaseDate ? getLocalDateString(item.purchaseDate) : (item.date ? getLocalDateString(item.date) : ''),
          itemsCount: item.itemCount !== undefined ? item.itemCount : item.itemsCount || 1,
          subtotal: item.subTotal !== undefined ? item.subTotal : item.subtotal || grandTotal,
          tax: item.taxTotal !== undefined ? item.taxTotal : item.tax || 0,
          total: grandTotal,
          returned: item.returnedAmount || 0,
          paid,
          due,
          paymentStatus: item.paymentStatus || (Number(due) <= 0 ? 'Paid' : Number(paid) > 0 ? 'Partial' : 'Unpaid'),
          status: item.status || 'Received',
        };
      });
      return parsed;
    } catch {}

    try {
      let query = `
        SELECT 
          p.id, 
          p.invoiceNumber, 
          COALESCE(p.date, SUBSTR(p.createdAt, 1, 10)) as date, 
          CASE 
            WHEN p.supplierName IS NOT NULL AND TRIM(p.supplierName) != '' THEN p.supplierName
            WHEN s.name IS NOT NULL AND TRIM(s.name) != '' THEN s.name
            WHEN p.supplierId IS NOT NULL THEN 'Supplier #' || p.supplierId
            ELSE 'Supplier'
          END as supplierName,
          COALESCE(p.subtotal, p.total) as subtotal,
          COALESCE(p.gst, 0) as tax,
          p.total, 
          COALESCE((SELECT SUM(r.totalAmount) FROM purchase_returns r WHERE r.purchaseId = p.id), 0) as returned,
          COALESCE(p.paid, 0) as paid, 
          COALESCE(p.due, 0) as due, 
          COALESCE(p.paymentStatus, 'Unpaid') as paymentStatus, 
          COALESCE(p.status, 'Received') as status,
          (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchaseId = p.id) as itemsCount
        FROM purchases p
        LEFT JOIN suppliers s ON (p.supplierId = s.id OR (s.backendId IS NOT NULL AND p.supplierId = s.backendId))
        WHERE ${this.buildDateCondition(this.billDate('p'), filters)} AND LOWER(p.status) IN ('completed', 'received')
      `;

      if (filters.supplierId) {
        query += ` AND p.supplierId = '${filters.supplierId}'`;
      }
      if (filters.search) {
        const safeSearch = filters.search.replace(/'/g, "''");
        query += ` AND (p.invoiceNumber LIKE '%${safeSearch}%' OR p.supplierName LIKE '%${safeSearch}%' OR s.name LIKE '%${safeSearch}%')`;
      }
      query += ' ORDER BY p.id DESC';

      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalPurchasesCount: rows.length,
        totalGrandTotal: rows.reduce((acc, r) => acc + Number(r.total || 0), 0),
        totalReturned: rows.reduce((acc, r) => acc + Number(r.returned || 0), 0),
        totalPaid: rows.reduce((acc, r) => acc + Number(r.paid || 0), 0),
        totalDue: rows.reduce((acc, r) => acc + Number(r.due || 0), 0),
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  // 3. Inventory Report
  static async getInventoryReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    const day = pastDay(filters.endDate);
    try {
      const apiRes = await apiClient.get('/reports/stock', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          productId: filters.productId,
          categoryId: filters.category,
          endDate: day,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => {
        const cat = (item.category && String(item.category).trim()) ||
          (item.categoryName && String(item.categoryName).trim()) ||
          (typeof item.category === 'object' ? item.category?.name : '') ||
          'General';

        return {
          ...item,
          sku: item.sku || item.productCode || `SKU-${item.productId || item.id}`,
          name: item.productName || item.name || 'Product',
          category: cat,
          stockQuantity: item.quantity !== undefined ? item.quantity : item.stockQuantity || 0,
          stockWithUnits: item.formattedStock || `${item.quantity || 0} ${item.unit || 'Units'}`,
          cost: item.unitCost !== undefined ? item.unitCost : item.cost || 0,
          price: item.price || 0,
          stockValuation: item.stockValue !== undefined ? item.stockValue : Number(((item.quantity || 0) * (item.unitCost || 0)).toFixed(2)),
        };
      });
      return parsed;
    } catch {}
    // This device knows only the stock of now
    if (day) return { data: [], total: 0, page, limit, totalPages: 1 };

    try {
      let query = `
        SELECT 
          p.id, 
          p.name, 
          p.sku, 
          CASE 
            WHEN p.categoryName IS NOT NULL AND TRIM(p.categoryName) != '' THEN p.categoryName
            WHEN c.name IS NOT NULL AND TRIM(c.name) != '' THEN c.name
            ELSE 'General'
          END as category,
          p.stockQuantity,
          COALESCE(u.shortName, u.name, 'Unit') as baseUnit,
          p.conversionRate,
          COALESCE(su.name, 'Pcs') as subUnit,
          COALESCE(p.averageCost, p.cost, 0) as cost,
          COALESCE(p.price, 0) as price,
          ROUND(p.stockQuantity * COALESCE(p.averageCost, p.cost, 0), 2) as stockValuation,
          CASE 
            WHEN p.stockQuantity <= 0 THEN 'OUT_OF_STOCK'
            WHEN p.stockQuantity <= COALESCE(p.lowStockThreshold, 5) THEN 'LOW_STOCK'
            ELSE 'IN_STOCK'
          END as status
        FROM products p
        LEFT JOIN categories c ON (p.categoryId = c.id OR (c.backendId IS NOT NULL AND p.categoryId = c.backendId))
        LEFT JOIN units u ON (p.unitId = u.id OR (u.backendId IS NOT NULL AND p.unitId = u.backendId))
        LEFT JOIN sub_units su ON (p.subUnitId = su.id OR p.subunitId = su.id OR (su.backendId IS NOT NULL AND (p.subUnitId = su.backendId OR p.subunitId = su.backendId)))
        WHERE 1=1
      `;

      if (filters.productId) {
        query += ` AND p.id = '${filters.productId}'`;
      }
      if (filters.search) {
        const safeSearch = filters.search.replace(/'/g, "''");
        query += ` AND (p.name LIKE '%${safeSearch}%' OR p.sku LIKE '%${safeSearch}%' OR c.name LIKE '%${safeSearch}%')`;
      }
      query += ' ORDER BY p.name ASC';

      const res = await db.execute(query);
      const rows = this.extractDbRows(res).map((r: any) => ({
        ...r,
        stockWithUnits: `${Number(r.stockQuantity)} ${r.baseUnit}${
          r.conversionRate > 1 ? ` (${Number((r.stockQuantity * r.conversionRate).toFixed(2))} ${r.subUnit})` : ''
        }`,
      }));
      const summary = {
        totalRecords: rows.length,
        totalQuantity: rows.reduce((acc, r) => acc + Number(r.stockQuantity || 0), 0),
        estimatedStockValue: rows.reduce((acc, r) => acc + Number(r.stockValuation || 0), 0),
        lowStockCount: rows.filter((r) => r.status === 'LOW_STOCK' || r.status === 'OUT_OF_STOCK').length,
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  // 4. Customer Report
  static async getCustomerReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/customer-outstanding', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          customerId: filters.customerId,
          startDate: filters.startDate,
          endDate: filters.endDate,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => {
        const cName = (item.customerName && String(item.customerName).trim()) ||
          (item.name && String(item.name).trim()) ||
          item.customer?.name ||
          'Customer';

        return {
          ...item,
          id: item.id || item.customerId,
          customerCode: item.customerCode || `CU-${String(item.customerId || item.id).padStart(3, '0')}`,
          customerName: cName,
          phone: item.phone || 'N/A',
          totalSalesCount: item.totalSalesCount || 0,
          totalBilled: item.totalBilled || 0,
          totalReturned: item.totalReturned || 0,
          totalPaid: item.totalPaid || 0,
          outstandingBalance: item.outstandingBalance || 0,
          status: item.status || (Number(item.outstandingBalance || 0) > 0 ? 'Overdue' : 'Clear'),
        };
      });
      return parsed;
    } catch {}

    try {
      let salesDateCondition = "LOWER(s.status) IN ('completed', 'received')";
      if (filters.startDate) {
        salesDateCondition += ` AND SUBSTR(${this.billDate('s')}, 1, 10) >= '${filters.startDate}'`;
      }
      if (filters.endDate) {
        const dateOnly = filters.endDate.split('T')[0];
        salesDateCondition += ` AND SUBSTR(${this.billDate('s')}, 1, 10) <= '${dateOnly}'`;
      }

      let whereClause = '1=1';
      if (filters.customerId) {
        whereClause += ` AND (c.id = '${filters.customerId}' OR c.backendId = '${filters.customerId}')`;
      }
      if (filters.search && filters.search.trim()) {
        const s = filters.search.trim().replace(/'/g, "''");
        whereClause += ` AND (c.name LIKE '%${s}%' OR c.phone LIKE '%${s}%' OR c.taxId LIKE '%${s}%')`;
      }

      const query = `
        SELECT 
          c.id,
          'CU-' || SUBSTR('000' || c.id, -3) as customerCode,
          CASE
            WHEN c.name IS NOT NULL AND TRIM(c.name) != '' THEN c.name
            ELSE 'Customer #' || c.id
          END as customerName,
          COALESCE(c.phone, 'N/A') as phone,
          COUNT(s.id) as totalSalesCount,
          COALESCE(SUM(s.total), 0) as totalBilled,
          ${this.returnedTotal('customer', 'c', filters)},
          ${this.paidTotal('customer', 'c', filters)},
          COALESCE(c.outstandingBalance, SUM(s.due), 0) as outstandingBalance,
          CASE 
            WHEN COALESCE(c.outstandingBalance, SUM(s.due), 0) > 0 THEN 'Overdue'
            ELSE 'Clear'
          END as status
        FROM customers c
        LEFT JOIN sales s ON ((s.customerId = c.id OR (c.backendId IS NOT NULL AND s.customerId = c.backendId)) AND ${salesDateCondition})
        WHERE ${whereClause}
        GROUP BY c.id
        ORDER BY outstandingBalance DESC, totalBilled DESC
      `;
      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalCustomers: rows.length,
        totalBilled: rows.reduce((acc, r) => acc + Number(r.totalBilled || 0), 0),
        totalReturned: rows.reduce((acc, r) => acc + Number(r.totalReturned || 0), 0),
        totalPaid: rows.reduce((acc, r) => acc + Number(r.totalPaid || 0), 0),
        totalOutstanding: rows.reduce((acc, r) => acc + Number(r.outstandingBalance || 0), 0),
        customersWithOutstanding: rows.filter((r) => Number(r.outstandingBalance || 0) > 0).length,
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  static async getCustomerOutstandingReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    return this.getCustomerReport(filters);
  }

  // 5. Supplier Report
  static async getSupplierReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/supplier-outstanding', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          supplierId: filters.supplierId,
          startDate: filters.startDate,
          endDate: filters.endDate,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => {
        const sName = (item.supplierName && String(item.supplierName).trim()) ||
          (item.name && String(item.name).trim()) ||
          item.supplier?.name ||
          'Supplier';

        return {
          ...item,
          id: item.id || item.supplierId,
          supplierCode: item.supplierCode || `SU-${String(item.supplierId || item.id).padStart(3, '0')}`,
          supplierName: sName,
          phone: item.phone || 'N/A',
          totalPurchasesCount: item.totalPurchasesCount || 0,
          totalPurchased: item.totalPurchased || 0,
          totalReturned: item.totalReturned || 0,
          totalPaid: item.totalPaid || 0,
          outstandingBalance: item.outstandingBalance || 0,
          status: item.status || (Number(item.outstandingBalance || 0) > 0 ? 'Pending' : 'Clear'),
        };
      });
      return parsed;
    } catch {}

    try {
      let purDateCondition = "LOWER(p.status) IN ('completed', 'received')";
      if (filters.startDate) {
        purDateCondition += ` AND SUBSTR(${this.billDate('p')}, 1, 10) >= '${filters.startDate}'`;
      }
      if (filters.endDate) {
        const dateOnly = filters.endDate.split('T')[0];
        purDateCondition += ` AND SUBSTR(${this.billDate('p')}, 1, 10) <= '${dateOnly}'`;
      }

      let whereClause = '1=1';
      if (filters.supplierId) {
        whereClause += ` AND (s.id = '${filters.supplierId}' OR s.backendId = '${filters.supplierId}')`;
      }
      if (filters.search && filters.search.trim()) {
        const s = filters.search.trim().replace(/'/g, "''");
        whereClause += ` AND (s.name LIKE '%${s}%' OR s.phone LIKE '%${s}%' OR s.contactName LIKE '%${s}%')`;
      }

      const query = `
        SELECT 
          s.id, 
          'SU-' || SUBSTR('000' || s.id, -3) as supplierCode,
          CASE 
            WHEN s.name IS NOT NULL AND TRIM(s.name) != '' THEN s.name
            ELSE 'Supplier #' || s.id
          END as supplierName,
          COALESCE(s.phone, 'N/A') as phone,
          COUNT(p.id) as totalPurchasesCount,
          COALESCE(SUM(p.total), 0) as totalPurchased,
          ${this.returnedTotal('supplier', 's', filters)},
          ${this.paidTotal('supplier', 's', filters)},
          COALESCE(s.outstandingBalance, SUM(p.due), 0) as outstandingBalance,
          CASE 
            WHEN COALESCE(s.outstandingBalance, SUM(p.due), 0) > 0 THEN 'Pending'
            ELSE 'Clear'
          END as status
        FROM suppliers s
        LEFT JOIN purchases p ON ((p.supplierId = s.id OR (s.backendId IS NOT NULL AND p.supplierId = s.backendId)) AND ${purDateCondition})
        WHERE ${whereClause}
        GROUP BY s.id
        ORDER BY outstandingBalance DESC, totalPurchased DESC
      `;
      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalSuppliers: rows.length,
        totalPurchased: rows.reduce((acc, r) => acc + Number(r.totalPurchased || 0), 0),
        totalReturned: rows.reduce((acc, r) => acc + Number(r.totalReturned || 0), 0),
        totalPaid: rows.reduce((acc, r) => acc + Number(r.totalPaid || 0), 0),
        totalOutstanding: rows.reduce((acc, r) => acc + Number(r.outstandingBalance || 0), 0),
        suppliersWithPayable: rows.filter((r) => Number(r.outstandingBalance || 0) > 0).length,
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  static async getSupplierOutstandingReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    return this.getSupplierReport(filters);
  }

  // 6. Product Report
  static async getProductReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/products', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          startDate: filters.startDate,
          endDate: filters.endDate,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => {
        const cat = (item.category && String(item.category).trim()) ||
          (item.categoryName && String(item.categoryName).trim()) ||
          (typeof item.category === 'object' ? item.category?.name : '') ||
          'General';

        return {
          ...item,
          sku: item.sku || `SKU-${item.id}`,
          name: item.name || item.productName || 'Product',
          category: cat,
          unitsSold: item.unitsSold || 0,
          revenue: item.revenue || 0,
          cost: item.cost || 0,
          profit: item.profit || 0,
          margin: item.margin || 0,
          currentStock: item.currentStock || 0,
        };
      });
      return parsed;
    } catch {}

    try {
      let salesDateCondition = "LOWER(s.status) IN ('completed', 'received')";
      // A return counts on the day of the return
      let returnsDateCondition = salesDateCondition;
      if (filters.startDate) {
        salesDateCondition += ` AND SUBSTR(${this.billDate('s')}, 1, 10) >= '${filters.startDate}'`;
        returnsDateCondition += ` AND SUBSTR(${this.billDate('r')}, 1, 10) >= '${filters.startDate}'`;
      }
      if (filters.endDate) {
        const dateOnly = filters.endDate.split('T')[0];
        salesDateCondition += ` AND SUBSTR(${this.billDate('s')}, 1, 10) <= '${dateOnly}'`;
        returnsDateCondition += ` AND SUBSTR(${this.billDate('r')}, 1, 10) <= '${dateOnly}'`;
      }

      let whereClause = '1=1';
      if (filters.search) {
        const safeSearch = filters.search.replace(/'/g, "''");
        whereClause += ` AND (p.name LIKE '%${safeSearch}%' OR p.sku LIKE '%${safeSearch}%')`;
      }

      // Like the server: loose pieces as part of a box, without tax, less returns
      const baseUnits = (a: string) =>
        `${a}.quantity / (CASE WHEN ${a}.unitType = 'sub' AND ${a}.conversionRate > 0 THEN ${a}.conversionRate ELSE 1 END)`;
      // The cost stored with the bill; today's cost only for lines without one
      const lineCost = (a: string, p: string) => `COALESCE(${a}.costAmount, ${baseUnits(a)} * ${p}.cost, 0)`;
      const query = `
        SELECT 
          p.id,
          p.sku,
          p.name,
          CASE 
            WHEN p.categoryName IS NOT NULL AND TRIM(p.categoryName) != '' THEN p.categoryName
            WHEN c.name IS NOT NULL AND TRIM(c.name) != '' THEN c.name
            ELSE 'General'
          END as category,
          COALESCE(SUM(l.units), 0) as unitsSold,
          COALESCE(SUM(l.revenue), 0) as revenue,
          ROUND(COALESCE(SUM(l.cost), 0), 2) as cost,
          ROUND(COALESCE(SUM(l.revenue - l.cost), 0), 2) as profit,
          CASE 
            WHEN SUM(l.revenue) > 0 THEN ROUND((SUM(l.revenue - l.cost) / SUM(l.revenue)) * 100, 1)
            ELSE 0
          END as margin,
          p.stockQuantity as currentStock
        FROM products p
        LEFT JOIN categories c ON (p.categoryId = c.id OR (c.backendId IS NOT NULL AND p.categoryId = c.backendId))
        LEFT JOIN (
          SELECT si.productId, ${baseUnits('si')} as units, si.total - COALESCE(si.taxAmount, 0) as revenue, ${lineCost('si', 'q')} as cost
          FROM sale_items si JOIN sales s ON si.saleId = s.id LEFT JOIN products q ON q.id = si.productId
          WHERE ${salesDateCondition}
          UNION ALL
          SELECT ri.productId, -${baseUnits('ri')}, -(ri.total - COALESCE(ri.taxAmount, 0)),
            -${baseUnits('ri')} * COALESCE(
              (SELECT SUM(${lineCost('b', 'q')}) / SUM(${baseUnits('b')}) FROM sale_items b WHERE b.saleId = r.saleId AND b.productId = ri.productId),
              q.cost, 0)
          FROM sale_return_items ri JOIN sale_returns r ON ri.saleReturnId = r.id JOIN sales s ON r.saleId = s.id LEFT JOIN products q ON q.id = ri.productId
          WHERE ${returnsDateCondition}
        ) l ON l.productId = p.id
        WHERE ${whereClause}
        GROUP BY p.id
        ORDER BY revenue DESC
      `;
      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalSKUs: rows.length,
        totalUnitsSold: rows.reduce((acc, r) => acc + Number(r.unitsSold || 0), 0),
        totalRevenue: rows.reduce((acc, r) => acc + Number(r.revenue || 0), 0),
        totalProfit: rows.reduce((acc, r) => acc + Number(r.profit || 0), 0),
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  // 7. Invoice Report
  static async getInvoiceReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/invoices', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          startDate: filters.startDate,
          endDate: filters.endDate,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => {
        const custName = (item.customerName && String(item.customerName).trim()) ||
          item.customer?.name ||
          item.partyName ||
          (item.customerId ? `Customer #${item.customerId}` : 'Walk-in Customer');

        return {
          ...item,
          invoiceNumber: item.invoiceNumber,
          date: item.date || (item.saleDate ? getLocalDateString(item.saleDate) : ''),
          customerName: custName,
          taxableAmount: item.taxableAmount !== undefined ? item.taxableAmount : item.subTotal || 0,
          taxAmount: item.taxAmount !== undefined ? item.taxAmount : item.taxTotal || 0,
          grandTotal: item.grandTotal !== undefined ? item.grandTotal : item.total || 0,
          returned: item.returnedAmount || 0,
          paymentMethod: String(item.paymentMethod || '-').toUpperCase(),
          paymentStatus: item.paymentStatus || 'Paid',
        };
      });
      return parsed;
    } catch {}

    try {
      let query = `
        SELECT 
          s.id,
          s.invoiceNumber,
          COALESCE(s.date, SUBSTR(s.createdAt, 1, 10)) as date,
          CASE 
            WHEN s.customerName IS NOT NULL AND TRIM(s.customerName) != '' THEN s.customerName
            WHEN c.name IS NOT NULL AND TRIM(c.name) != '' THEN c.name
            WHEN s.customerId IS NOT NULL THEN 'Customer #' || s.customerId
            ELSE 'Walk-in Customer'
          END as customerName,
          COALESCE(s.subtotal, s.total) as taxableAmount,
          COALESCE(s.gst, 0) + COALESCE(s.orderTax, 0) as taxAmount,
          s.total as grandTotal,
          COALESCE((SELECT SUM(r.totalAmount) FROM sale_returns r WHERE r.saleId = s.id), 0) as returned,
          COALESCE(s.paid, 0) as paid,
          COALESCE(s.due, 0) as due,
          COALESCE((SELECT UPPER(p.method) FROM payments p WHERE p.reference = s.invoiceNumber LIMIT 1), '-') as paymentMethod,
          COALESCE(s.paymentStatus, 'Paid') as paymentStatus
        FROM sales s
        LEFT JOIN customers c ON (s.customerId = c.id OR (c.backendId IS NOT NULL AND s.customerId = c.backendId))
        WHERE ${this.buildDateCondition(this.billDate('s'), filters)} AND LOWER(s.status) IN ('completed', 'received')
      `;

      if (filters.search) {
        const safeSearch = filters.search.replace(/'/g, "''");
        query += ` AND (s.invoiceNumber LIKE '%${safeSearch}%' OR s.customerName LIKE '%${safeSearch}%' OR c.name LIKE '%${safeSearch}%')`;
      }
      query += ' ORDER BY s.id DESC';

      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalInvoices: rows.length,
        totalTaxable: rows.reduce((acc, r) => acc + Number(r.taxableAmount || 0), 0),
        totalTax: rows.reduce((acc, r) => acc + Number(r.taxAmount || 0), 0),
        totalGrandTotal: rows.reduce((acc, r) => acc + Number(r.grandTotal || 0), 0),
        totalReturned: rows.reduce((acc, r) => acc + Number(r.returned || 0), 0),
        paidCount: rows.filter((r) => r.paymentStatus === 'Paid').length,
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  // 8. Payment Report
  static async getPaymentReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/payments', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          startDate: filters.startDate,
          endDate: filters.endDate,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => {
        const isReceived = String(item.type).toUpperCase() === 'RECEIVED' || String(item.type).toLowerCase() === 'receive';
        const pName = (item.partyName && String(item.partyName).trim()) ||
          (item.customerName && String(item.customerName).trim()) ||
          (item.supplierName && String(item.supplierName).trim()) ||
          item.party?.name ||
          item.customer?.name ||
          item.supplier?.name ||
          (isReceived ? 'Customer' : 'Supplier');

        return {
          ...item,
          voucherNo: item.voucherNo || (item.referenceNumber ? `PAY-${item.referenceNumber}` : `PAY-${String(item.id).padStart(3, '0')}`),
          date: item.paymentDate ? getLocalDateString(item.paymentDate) : (item.date || ''),
          type: isReceived ? 'Receipt' : 'Payment',
          partyName: pName,
          paymentMethod: item.paymentMethod || item.method || 'Cash',
          reference: item.referenceNumber || item.reference || '-',
          inflow: isReceived ? (Number(item.amount) || 0) : 0,
          outflow: !isReceived ? (Number(item.amount) || 0) : 0,
        };
      });
      return parsed;
    } catch {}

    try {
      let query = `
        SELECT 
          p.id, 
          'PAY-' || COALESCE(NULLIF(p.reference, ''), CASE WHEN p.id < 0 OR p.id > 1000000000000 THEN 'NEW' ELSE PRINTF('%03d', p.id) END) as voucherNo, 
          ${this.PAY_DATE} as date, 
          CASE WHEN LOWER(p.type) = 'pay' THEN 'Payment' ELSE 'Receipt' END as type, 
          CASE 
            WHEN c.name IS NOT NULL AND TRIM(c.name) != '' THEN c.name 
            WHEN s.name IS NOT NULL AND TRIM(s.name) != '' THEN s.name 
            ELSE 'Walk-in Customer' 
          END as partyName, 
          COALESCE(p.method, 'Cash') as paymentMethod, 
          COALESCE(NULLIF(p.reference, ''), '-') as reference, 
          p.amount, 
          CASE WHEN LOWER(p.type) = 'receive' THEN p.amount ELSE 0 END as inflow, 
          CASE WHEN LOWER(p.type) = 'pay' THEN p.amount ELSE 0 END as outflow 
        FROM payments p 
        LEFT JOIN customers c ON (p.customerId = c.id OR (c.backendId IS NOT NULL AND p.customerId = c.backendId)) 
        LEFT JOIN suppliers s ON (p.supplierId = s.id OR (s.backendId IS NOT NULL AND p.supplierId = s.backendId)) 
        WHERE ${this.buildDateCondition(this.PAY_DATE, filters)} 
      `;

      if (filters.search) {
        const safeSearch = filters.search.replace(/'/g, "''");
        query += ` AND (p.reference LIKE '%${safeSearch}%' OR c.name LIKE '%${safeSearch}%' OR s.name LIKE '%${safeSearch}%')`;
      }
      query += ' ORDER BY p.id DESC';

      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalTransactions: rows.length,
        totalReceived: rows.reduce((acc, r) => acc + Number(r.inflow || 0), 0),
        totalPaid: rows.reduce((acc, r) => acc + Number(r.outflow || 0), 0),
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  // 9. Expense Report
  static async getExpenseReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/expenses', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          startDate: filters.startDate,
          endDate: filters.endDate,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => ({
        ...item,
        voucherNo: item.voucherNo || `EXP-${String(item.id).padStart(3, '0')}`,
        date: item.expenseDate ? getLocalDateString(item.expenseDate) : (item.date || ''),
        category: (item.category && String(item.category).trim()) || (item.categoryName && String(item.categoryName).trim()) || (typeof item.category === 'object' ? item.category?.name : '') || 'General Expense',
        description: item.description || '',
        amount: Number(item.amount) || 0,
      }));
      return parsed;
    } catch {}

    try {
      let query = `
        SELECT 
          id, 
          'EXP-' || CASE WHEN id < 0 OR id > 1000000000000 THEN 'NEW' ELSE PRINTF('%03d', id) END as voucherNo, 
          date, 
          CASE 
            WHEN category IS NOT NULL AND TRIM(category) != '' THEN category 
            ELSE 'General Expense' 
          END as category, 
          description, 
          reference, 
          COALESCE(userName, '') as userName, 
          amount 
        FROM expenses 
        WHERE ${this.buildDateCondition('date', filters)} 
      `;

      if (filters.search) {
        const safeSearch = filters.search.replace(/'/g, "''");
        query += ` AND (category LIKE '%${safeSearch}%' OR description LIKE '%${safeSearch}%')`;
      }
      query += ' ORDER BY date DESC';

      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalExpensesCount: rows.length,
        totalAmount: rows.reduce((acc, r) => acc + Number(r.amount || 0), 0),
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  static async getExpensesReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    return this.getExpenseReport(filters);
  }

  // 10. Income Report
  static async getIncomeReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/income', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          startDate: filters.startDate,
          endDate: filters.endDate,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any) => ({
        ...item,
        voucherNo: item.voucherNo || `INC-${String(item.id).padStart(3, '0')}`,
        date: item.incomeDate ? getLocalDateString(item.incomeDate) : (item.date || ''),
        category: (item.category && String(item.category).trim()) || (item.categoryName && String(item.categoryName).trim()) || 'General Income',
        description: item.description || '',
        amount: Number(item.amount) || 0,
      }));
      return parsed;
    } catch {}

    try {
      let query = `
        SELECT 
          id, 
          'INC-' || CASE WHEN id < 0 OR id > 1000000000000 THEN 'NEW' ELSE PRINTF('%03d', id) END as voucherNo, 
          date, 
          CASE 
            WHEN category IS NOT NULL AND TRIM(category) != '' THEN category 
            ELSE 'General Income' 
          END as category, 
          description, 
          reference, 
          COALESCE(userName, '') as userName, 
          amount 
        FROM incomes 
        WHERE ${this.buildDateCondition('date', filters)} 
      `;

      if (filters.search) {
        const safeSearch = filters.search.replace(/'/g, "''");
        query += ` AND (category LIKE '%${safeSearch}%' OR description LIKE '%${safeSearch}%' OR reference LIKE '%${safeSearch}%')`;
      }
      query += ' ORDER BY date DESC';

      const res = await db.execute(query);
      const rows = this.extractDbRows(res);
      const summary = {
        totalIncomeCount: rows.length,
        totalAmount: rows.reduce((acc, r) => acc + Number(r.amount || 0), 0),
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  // 11. Tax (GST) Report
  static async getTaxReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    try {
      const apiRes = await apiClient.get('/reports/gst-summary', {
        params: {
          page,
          limit,
          search: filters.search?.trim() || undefined,
          startDate: filters.startDate,
          endDate: filters.endDate,
        },
      });
      const parsed = this.parsePaginatedApiResponse(apiRes, filters, (item: any, idx: number) => {
        const partyName = (item.partyName && String(item.partyName).trim()) ||
          (item.customerName && String(item.customerName).trim()) ||
          (item.supplierName && String(item.supplierName).trim()) ||
          item.customer?.name ||
          item.supplier?.name ||
          (item.type === 'PURCHASE' ? 'Supplier' : 'Customer');

        return {
          ...item,
          id: item.id || idx + 1,
          invoiceNumber: item.invoiceNumber || `INV-${idx + 1}`,
          date: item.date ? getLocalDateString(item.date) : item.saleDate ? getLocalDateString(item.saleDate) : 'N/A',
          partyName,
          gstin: item.gstin || item.taxId || 'Unregistered',
          type: item.type || 'SALE',
          taxableValue: Number(item.taxableValue ?? item.subtotal ?? item.taxableAmount ?? 0),
          cgst: Number(item.cgst ?? 0),
          sgst: Number(item.sgst ?? 0),
          igst: Number(item.igst ?? 0),
          totalGst: Number(item.totalGst ?? item.totalTax ?? (Number(item.cgst || 0) + Number(item.sgst || 0) + Number(item.igst || 0))),
        };
      });
      return parsed;
    } catch {}

    // The GST of a bill is IGST, or CGST and SGST in equal halves
    const gstSplit = (tax: string, inter: string) => {
      const half = `CASE WHEN ${inter} THEN 0 ELSE ROUND((${tax}) / 2.0, 2) END`;
      return `${half} as cgst, ${half} as sgst, CASE WHEN ${inter} THEN ROUND(${tax}, 2) ELSE 0 END as igst, ROUND(${tax}, 2) as totalGst`;
    };
    try {
      let query = `
        SELECT * FROM (SELECT 
          s.invoiceNumber, 
          COALESCE(s.date, SUBSTR(s.createdAt, 1, 10)) as date, 
          CASE 
            WHEN s.customerName IS NOT NULL AND TRIM(s.customerName) != '' THEN s.customerName 
            WHEN c.name IS NOT NULL AND TRIM(c.name) != '' THEN c.name 
            ELSE 'Walk-in Customer' 
          END as partyName, 
          CASE 
            WHEN c.taxId IS NOT NULL AND TRIM(c.taxId) != '' THEN c.taxId 
            ELSE 'Unregistered' 
          END as gstin, 
          'SALE' as type, 
          COALESCE(s.subtotal, s.total) as taxableValue, 
          ${gstSplit('COALESCE(s.gst, 0) + COALESCE(s.orderTax, 0)', 's.isInterState')},
          COALESCE(s.billAt, s.createdAt) as at 
        FROM sales s 
        LEFT JOIN customers c ON (s.customerId = c.id OR (c.backendId IS NOT NULL AND s.customerId = c.backendId)) 
        WHERE ${this.buildDateCondition(this.billDate('s'), filters)} AND LOWER(s.status) IN ('completed', 'received') 
        UNION ALL 
        SELECT 
          p.invoiceNumber, 
          COALESCE(p.date, SUBSTR(p.createdAt, 1, 10)) as date, 
          CASE 
            WHEN p.supplierName IS NOT NULL AND TRIM(p.supplierName) != '' THEN p.supplierName 
            WHEN sp.name IS NOT NULL AND TRIM(sp.name) != '' THEN sp.name 
            ELSE 'Supplier' 
          END as partyName, 
          COALESCE(NULLIF(TRIM(sp.gstin), ''), 'Unregistered') as gstin, 
          'PURCHASE' as type, 
          COALESCE(p.subtotal, p.total) as taxableValue, 
          ${gstSplit('COALESCE(p.gst, 0) + COALESCE(p.orderTax, 0)', 'p.isInterState')}, COALESCE(p.date, p.createdAt) 
        FROM purchases p 
        LEFT JOIN suppliers sp ON (p.supplierId = sp.id OR (sp.backendId IS NOT NULL AND p.supplierId = sp.backendId)) 
        WHERE ${this.buildDateCondition(this.billDate('p'), filters)} AND LOWER(p.status) IN ('completed', 'received') 
        ${(
          [
            ['sale_returns', 'customerName', 'SALE RETURN', 'customers', 'customerId', "COALESCE(NULLIF(TRIM(x.taxId), ''), 'Unregistered')", 'sales', 'saleId'],
            ['purchase_returns', 'supplierName', 'PURCHASE RETURN', 'suppliers', 'supplierId', "COALESCE(NULLIF(TRIM(x.gstin), ''), 'Unregistered')", 'purchases', 'purchaseId'],
          ] as const
        )
          .map(
            ([table, party, type, parties, partyId, gstin, bills, billId]) => `UNION ALL
        SELECT r.returnNumber, r.date, COALESCE(NULLIF(TRIM(r.${party}), ''), x.name, 'Walk-in'), ${gstin}, '${type}',
          -COALESCE(r.subtotal, r.totalAmount), ${gstSplit('-COALESCE(r.taxTotal, 0)', `(SELECT b.isInterState FROM ${bills} b WHERE b.id = r.${billId})`)}, COALESCE(r.createdAt, r.date)
        FROM ${table} r
        LEFT JOIN ${parties} x ON (r.${partyId} = x.id OR (x.backendId IS NOT NULL AND r.${partyId} = x.backendId))
        WHERE ${this.buildDateCondition('r.date', filters)}`,
          )
          .join('\n')})
        ORDER BY SUBSTR(date, 1, 10) DESC, at DESC
      `;

      const res = await db.execute(query);
      let rows = this.extractDbRows(res);
      if (filters.search) {
        const s = filters.search.toLowerCase();
        rows = rows.filter((r: any) =>
          (r.invoiceNumber && r.invoiceNumber.toLowerCase().includes(s)) ||
          (r.partyName && r.partyName.toLowerCase().includes(s)) ||
          (r.gstin && r.gstin.toLowerCase().includes(s))
        );
      }
      const summary = {
        totalRecords: rows.length,
        outputGst: { totalTax: rows.filter((r) => r.type.startsWith('SALE')).reduce((acc, r) => acc + Number(r.totalGst || 0), 0) },
        inputGst: { totalTax: rows.filter((r) => r.type.startsWith('PURCHASE')).reduce((acc, r) => acc + Number(r.totalGst || 0), 0) },
      };
      return this.formatDbResult(rows, filters, undefined, summary);
    } catch {}

    return { data: [], total: 0, page, limit, totalPages: 1 };
  }

  static async getGSTReport(filters: ReportFilters = {}): Promise<PaginatedReportResult<any>> {
    return this.getTaxReport(filters);
  }

  // 12. Profit & Loss Report
  static async getProfitAndLossReport(filters: ReportFilters = {}): Promise<any> {
    const s = await this.orOffline(
      async () => {
        const apiRes = await apiClient.get('/reports/profit', { params: filters });
        return (apiRes.data?.data || apiRes.data).summary;
      },
      () => offlineProfitSummary(filters.startDate, filters.endDate),
    );
    const netSales = Number(s.totalRevenue || 0);
    const returns = Number(s.totalReturns || 0);
    const cogs = Number(s.costOfGoodsSold || 0);
    const grossProfit = Number(s.grossProfit || 0);
    const otherIncome = Number(s.otherIncome || 0);
    const totalExpenses = Number(s.totalExpenses || 0);
    const netProfit = Number(s.netProfit || 0);

    return {
      summary: { netSales, cogs, grossProfit, totalExpenses, netProfit, estimatedCostLines: Number(s.estimatedCostLines || 0) },
      items: [
        { category: 'Operating Revenue', metric: 'Sales', amount: Number((netSales + returns).toFixed(2)), type: 'credit', notes: 'Without GST, after discounts' },
        { category: 'Operating Revenue', metric: 'Sales Returns', amount: returns, type: 'debit', notes: 'Without GST' },
        { category: 'Operating Revenue', metric: 'Net Sales Revenue', amount: netSales, type: 'subtotal', notes: 'Sales less returns' },
        { category: 'Cost of Goods', metric: 'Cost of Goods Sold (COGS)', amount: cogs, type: 'debit', notes: 'Direct product acquisition cost' },
        { category: 'Profitability', metric: 'GROSS PROFIT', amount: grossProfit, type: 'highlight', notes: `Gross Margin: ${Number(s.grossProfitMargin || 0)}%` },
        { category: 'Other Income', metric: 'Other Income', amount: otherIncome, type: 'credit', notes: 'Entries of the Income page' },
        { category: 'Operating Overhead', metric: 'Store Operating Expenses', amount: totalExpenses, type: 'debit', notes: 'Entries of the Expenses page' },
        { category: 'Profitability', metric: 'NET PROFIT / (LOSS)', amount: netProfit, type: 'highlight', notes: `Net Margin: ${Number(s.netProfitMargin || 0)}%` },
      ],
    };
  }

  // 13. Annual Report
  static async getAnnualReport(filters: ReportFilters = {}): Promise<any> {
    return this.orOffline(
      async () => {
        const apiRes = await apiClient.get('/reports/annual', { params: filters });
        return apiRes.data?.data || apiRes.data;
      },
      () => offlineAnnualReport(filters.year || financialYearOf()),
    );
  }

  /** The server's figures; the records of this device only when it cannot be reached, not when it refuses. */
  private static async orOffline<T>(online: () => Promise<T>, offline: () => Promise<T>): Promise<T> {
    try {
      return await online();
    } catch (e: any) {
      if (e?.response) throw e;
      return offline();
    }
  }

  // Customer List for Dropdown Picker
  static async getAllCustomersList(): Promise<any[]> {
    try {
      const apiRes = await apiClient.get('/reports/customer-outstanding', { params: { limit: 500 } });
      const rawList = this.unpackApiArray(apiRes);
      if (rawList.length > 0) {
        return rawList.map((c: any) => ({
          id: c.id || c.customerId,
          name: (c.customerName && String(c.customerName).trim()) || (c.name && String(c.name).trim()) || `Customer #${c.id || c.customerId}`,
          phone: c.phone || '',
          gstin: c.gstin || '',
          customerCode: c.customerCode || `CU-${String(c.id || c.customerId).padStart(3, '0')}`,
          outstandingBalance: Number(c.outstandingBalance || 0),
        }));
      }
    } catch {}

    try {
      const res = await db.execute(`
        SELECT 
          id, 
          CASE 
            WHEN name IS NOT NULL AND TRIM(name) != '' THEN name 
            ELSE 'Customer #' || id 
          END as name, 
          phone, 
          COALESCE(taxId, '') as gstin, 
          'CU-' || SUBSTR('000' || id, -3) as customerCode, 
          COALESCE(outstandingBalance, 0) as outstandingBalance
        FROM customers
        WHERE syncStatus != 'deleted'
        ORDER BY name ASC
      `);
      return this.extractDbRows(res);
    } catch {}

    return [];
  }

  // Supplier List for Dropdown Picker
  static async getAllSuppliersList(): Promise<any[]> {
    try {
      const apiRes = await apiClient.get('/reports/supplier-outstanding', { params: { limit: 500 } });
      const rawList = this.unpackApiArray(apiRes);
      if (rawList.length > 0) {
        return rawList.map((s: any) => ({
          id: s.id || s.supplierId,
          name: (s.supplierName && String(s.supplierName).trim()) || (s.name && String(s.name).trim()) || `Supplier #${s.id || s.supplierId}`,
          phone: s.phone || '',
          contactName: s.contactName || '',
          supplierCode: s.supplierCode || `SU-${String(s.id || s.supplierId).padStart(3, '0')}`,
          outstandingBalance: Number(s.outstandingBalance || 0),
        }));
      }
    } catch {}

    try {
      const res = await db.execute(`
        SELECT 
          id, 
          CASE 
            WHEN name IS NOT NULL AND TRIM(name) != '' THEN name 
            ELSE 'Supplier #' || id 
          END as name, 
          phone, 
          COALESCE(contactName, '') as contactName, 
          'SU-' || SUBSTR('000' || id, -3) as supplierCode, 
          COALESCE(outstandingBalance, 0) as outstandingBalance
        FROM suppliers
        WHERE syncStatus != 'deleted'
        ORDER BY name ASC
      `);
      return this.extractDbRows(res);
    } catch {}

    return [];
  }

  // Detailed Customer-Wise Statement (Sales & Payments)
  static async getCustomerWiseStatement(customerId: string | number, filters: ReportFilters = {}): Promise<any> {
    const custIdStr = String(customerId);

    try {
      const apiRes = await apiClient.get('/reports/sales', {
        params: { ...filters, customerId: custIdStr, limit: filters.limit || 5000 },
      });
      const rawSales = this.unpackApiArray(apiRes);
      const sales = rawSales.map((s: any) => {
        const grandTotal = Number(s.grandTotal ?? s.total ?? 0);
        const paidAmount = Number(s.paidAmount ?? s.paid ?? 0);
        const dueAmount = Number(s.dueAmount ?? (grandTotal - paidAmount));
        return {
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          date: s.saleDate ? getLocalDateString(s.saleDate) : (s.date ? getLocalDateString(s.date) : ''),
          returned: Number(s.returnedAmount ?? 0),
          subtotal: Number(s.subTotal ?? s.subtotal ?? grandTotal),
          tax: Number(s.taxTotal ?? s.tax ?? 0),
          discount: Number(s.discountTotal ?? s.discount ?? 0),
          total: grandTotal,
          paid: paidAmount,
          due: dueAmount,
          paymentStatus: dueAmount <= 0 ? 'Paid' : (paidAmount > 0 ? 'Partial' : 'Unpaid'),
          status: s.status || 'Completed',
        };
      });

      let custInfo: any = null;
      let partyReport: any = null;
      try {
        const custApi = await apiClient.get('/reports/customer-outstanding', {
          params: { customerId: custIdStr, startDate: filters.startDate, endDate: filters.endDate },
        });
        const clist = this.unpackApiArray(custApi);
        if (clist.length > 0) {
          const found = clist.find((c: any) => String(c.id || c.customerId) === custIdStr) || clist[0];
          partyReport = found;
          custInfo = {
            id: found.id || found.customerId,
            name: (found.customerName && String(found.customerName).trim()) || (found.name && String(found.name).trim()) || `Customer #${found.id || found.customerId}`,
            phone: found.phone || '',
            gstin: found.gstin || '',
            customerCode: found.customerCode || `CU-${String(custIdStr).padStart(3, '0')}`,
            outstandingBalance: Number(found.outstandingBalance || 0),
            openingBalance: Number(found.openingBalance || 0),
            balanceBefore: found.balanceBefore,
            createdAt: found.createdAt,
          };
        }
      } catch {}

      if (!custInfo) {
        try {
          const cRes = await apiClient.get(`/customers/${custIdStr}`);
          const cData = cRes.data?.data || cRes.data;
          if (cData) {
            custInfo = {
              id: cData.id,
              name: cData.name,
              phone: cData.phone || '',
              gstin: cData.gstin || '',
              customerCode: cData.customerCode || `CU-${String(custIdStr).padStart(3, '0')}`,
              outstandingBalance: Number(cData.outstandingBalance || 0),
              openingBalance: Number(cData.openingBalance || 0),
              createdAt: cData.createdAt,
            };
          }
        } catch {}
      }

      if (!custInfo) {
        custInfo = {
          id: custIdStr,
          name: rawSales[0]?.customerName || `Customer #${custIdStr}`,
          customerCode: `CU-${String(custIdStr).padStart(3, '0')}`,
          outstandingBalance: sales.reduce((sum: number, s: any) => sum + Number(s.due || 0), 0),
        };
      }

      const totalBilled = sales.reduce((sum: number, s: any) => sum + Number(s.total || 0), 0);
      // Same totals as the list of all customers: money paid less refunds, returns by the day of the return
      const totalPaid = Number(partyReport?.totalPaid ?? sales.reduce((sum: number, s: any) => sum + Number(s.paid || 0), 0));
      const totalReturned = Number(partyReport?.totalReturned ?? sales.reduce((sum: number, s: any) => sum + s.returned, 0));
      const returns = this.mapReturns(partyReport?.returns);
      const totalDue = sales.reduce((sum: number, s: any) => sum + Number(s.due || 0), 0);

      let payments: any[] = [];
      try {
        const payApi = await apiClient.get('/payments', {
          params: { customerId: custIdStr, startDate: filters.startDate, endDate: filters.endDate },
        });
        const rawPayments = this.unpackApiArray(payApi);
        payments = rawPayments
          .filter((p: any) => {
            const pCustId = String(p.customerId || p.customer?.id || '');
            return pCustId === custIdStr;
          })
          .map((p: any) => ({
            id: p.id,
            voucherNo: p.voucherNo || `PAY-${String(p.id).padStart(3, '0')}`,
            date: p.paymentDate ? getLocalDateString(p.paymentDate) : (p.date ? getLocalDateString(p.date) : (p.createdAt ? getLocalDateString(p.createdAt) : '')),
            amount: Number(p.amount || 0),
            paymentMethod: p.method || p.paymentMethod || 'Cash',
            reference: p.reference || p.referenceNumber || '-',
            type: p.type || 'receive',
          }));
      } catch {}

      if (payments.length === 0) {
        try {
          const payRes = await db.execute(`
            SELECT
              p.id,
              'PAY-' || SUBSTR('000' || p.id, -3) as voucherNo,
              ${this.PAY_DATE} as date,
              p.amount,
              COALESCE(p.method, 'Cash') as paymentMethod,
              COALESCE(p.reference, '-') as reference,
              COALESCE(p.type, 'receive') as type
            FROM payments p
            WHERE (p.customerId = '${custIdStr}' 
               OR p.customerId = (SELECT id FROM customers WHERE backendId = '${custIdStr}')
               OR p.customerId = (SELECT backendId FROM customers WHERE id = '${custIdStr}'))
            ORDER BY p.id DESC
          `);
          payments = this.extractDbRows(payRes);
        } catch {}
      }

      // /payments has no date params: apply the report date range here
      const payStart = filters.startDate ? String(filters.startDate).slice(0, 10) : '';
      const payEnd = filters.endDate ? String(filters.endDate).slice(0, 10) : '';
      if (payStart || payEnd) {
        payments = payments.filter((p: any) => {
          const d = (p.date ? getLocalDateString(p.date) : '');
          if (!d) return true;
          if (payStart && d < payStart) return false;
          if (payEnd && d > payEnd) return false;
          return true;
        });
      }

      return {
        customer: custInfo,
        sales,
        returns,
        payments,
        summary: {
          totalOrders: sales.length,
          totalBilled,
          totalReturned,
          totalPaid,
          totalDue,
          outstandingBalance: Number(custInfo.outstandingBalance !== undefined ? custInfo.outstandingBalance : totalDue),
        },
      };
    } catch {}

    try {
      const custRes = await db.execute(`
        SELECT id, name, phone, email, address, taxId as gstin, COALESCE(outstandingBalance, 0) as outstandingBalance, openingBalance, createdAt,
          ${this.returnedTotal('customer', 'x', filters)},
          ${this.paidTotal('customer', 'x', filters)}
        FROM customers x WHERE id = '${custIdStr}' OR backendId = '${custIdStr}'
      `);
      const custRows = this.extractDbRows(custRes);
      const customer = custRows[0] || null;

      let salesDateCondition = "LOWER(s.status) IN ('completed', 'received')";
      let payDateCondition = '1=1';
      if (filters.startDate) {
        salesDateCondition += ` AND SUBSTR(${this.billDate('s')}, 1, 10) >= '${filters.startDate}'`;
        payDateCondition += ` AND (${this.PAY_DATE} >= '${filters.startDate}')`;
      }
      if (filters.endDate) {
        const dateOnly = filters.endDate.split('T')[0];
        salesDateCondition += ` AND SUBSTR(${this.billDate('s')}, 1, 10) <= '${dateOnly}'`;
        payDateCondition += ` AND (${this.PAY_DATE} <= '${dateOnly}')`;
      }

      const salesRes = await db.execute(`
        SELECT 
          s.id,
          s.invoiceNumber,
          COALESCE(s.date, SUBSTR(s.createdAt, 1, 10)) as date,
          COALESCE(s.subtotal, s.total) as subtotal,
          COALESCE(s.gst, 0) + COALESCE(s.orderTax, 0) as tax,
          COALESCE(s.discount, 0) as discount,
          s.total,
          COALESCE((SELECT SUM(r.totalAmount) FROM sale_returns r WHERE r.saleId = s.id), 0) as returned,
          COALESCE(s.paid, 0) as paid,
          COALESCE(s.due, 0) as due,
          COALESCE(s.paymentStatus, 'Unpaid') as paymentStatus,
          s.status
        FROM sales s
        WHERE (s.customerId = '${custIdStr}' 
           OR s.customerId = (SELECT id FROM customers WHERE backendId = '${custIdStr}')
           OR s.customerId = (SELECT backendId FROM customers WHERE id = '${custIdStr}')) AND ${salesDateCondition}
        ORDER BY s.id DESC
      `);

      const payRes = await db.execute(`
        SELECT
          p.id,
          'PAY-' || SUBSTR('000' || p.id, -3) as voucherNo,
          ${this.PAY_DATE} as date,
          p.amount,
          COALESCE(p.method, 'Cash') as paymentMethod,
          COALESCE(p.reference, '-') as reference,
          COALESCE(p.type, 'receive') as type
        FROM payments p
        WHERE (p.customerId = '${custIdStr}' 
           OR p.customerId = (SELECT id FROM customers WHERE backendId = '${custIdStr}')
           OR p.customerId = (SELECT backendId FROM customers WHERE id = '${custIdStr}')) AND ${payDateCondition}
        ORDER BY p.id DESC
      `);

      const sales = this.extractDbRows(salesRes);
      const payments = this.extractDbRows(payRes);

      if (customer) {
        const totalBilled = sales.reduce((sum: number, s: any) => sum + Number(s.total || 0), 0);
        const totalPaid = Number(customer.totalPaid || 0);
        const totalReturned = Number(customer.totalReturned || 0);
        const returns = await this.localReturns('customer', custIdStr, filters);
        const balanceBefore = await this.localBalanceBefore('customer', custIdStr, filters.startDate);
        const totalDue = sales.reduce((sum: number, s: any) => sum + Number(s.due || 0), 0);

        return {
          customer: {
            ...customer,
            balanceBefore,
            customerCode: 'CU-' + String(customer.id).padStart(3, '0'),
          },
          sales,
          returns,
          payments,
          summary: {
            totalOrders: sales.length,
            totalBilled,
            totalReturned,
            totalPaid,
            totalDue,
            outstandingBalance: Number(customer.outstandingBalance !== undefined ? customer.outstandingBalance : totalDue),
          },
        };
      }
    } catch {}

    return {
      customer: null,
      sales: [],
      returns: [],
      payments: [],
      summary: {
        totalOrders: 0,
        totalBilled: 0,
        totalReturned: 0,
        totalPaid: 0,
        totalDue: 0,
        outstandingBalance: 0,
      },
    };
  }

  // Detailed Supplier-Wise Statement (Purchases & Payments)
  static async getSupplierWiseStatement(supplierId: string | number, filters: ReportFilters = {}): Promise<any> {
    const suppIdStr = String(supplierId);

    try {
      const apiRes = await apiClient.get('/reports/purchases', {
        params: { ...filters, supplierId: suppIdStr, limit: filters.limit || 5000 },
      });
      const rawPurchases = this.unpackApiArray(apiRes);
      const purchases = rawPurchases.map((p: any) => {
        const grandTotal = Number(p.grandTotal ?? p.total ?? 0);
        const paidAmount = Number(p.paidAmount ?? p.paid ?? 0);
        const dueAmount = Number(p.dueAmount ?? (grandTotal - paidAmount));
        return {
          id: p.id,
          invoiceNumber: p.invoiceNumber,
          date: p.purchaseDate ? getLocalDateString(p.purchaseDate) : (p.date || ''),
          returned: Number(p.returnedAmount ?? 0),
          subtotal: Number(p.subTotal ?? p.subtotal ?? grandTotal),
          tax: Number(p.taxTotal ?? p.tax ?? 0),
          total: grandTotal,
          paid: paidAmount,
          due: dueAmount,
          paymentStatus: dueAmount <= 0 ? 'Paid' : (paidAmount > 0 ? 'Partial' : 'Unpaid'),
          status: p.status || 'Received',
          itemsCount: p.itemCount || 1,
        };
      });

      let suppInfo: any = null;
      let partyReport: any = null;
      try {
        const suppApi = await apiClient.get('/reports/supplier-outstanding', {
          params: { supplierId: suppIdStr, startDate: filters.startDate, endDate: filters.endDate },
        });
        const slist = this.unpackApiArray(suppApi);
        if (slist.length > 0) {
          const found = slist.find((s: any) => String(s.id || s.supplierId) === suppIdStr) || slist[0];
          partyReport = found;
          suppInfo = {
            id: found.id || found.supplierId,
            name: (found.supplierName && String(found.supplierName).trim()) || (found.name && String(found.name).trim()) || `Supplier #${found.id || found.supplierId}`,
            phone: found.phone || '',
            contactName: found.contactName || '',
            supplierCode: found.supplierCode || `SU-${String(suppIdStr).padStart(3, '0')}`,
            outstandingBalance: Number(found.outstandingBalance || 0),
            openingBalance: Number(found.openingBalance || 0),
            balanceBefore: found.balanceBefore,
            createdAt: found.createdAt,
          };
        }
      } catch {}

      if (!suppInfo) {
        try {
          const sRes = await apiClient.get(`/suppliers/${suppIdStr}`);
          const sData = sRes.data?.data || sRes.data;
          if (sData) {
            suppInfo = {
              id: sData.id,
              name: sData.name,
              phone: sData.phone || '',
              contactName: sData.contactName || '',
              supplierCode: sData.supplierCode || `SU-${String(suppIdStr).padStart(3, '0')}`,
              outstandingBalance: Number(sData.outstandingBalance || 0),
              openingBalance: Number(sData.openingBalance || 0),
              createdAt: sData.createdAt,
            };
          }
        } catch {}
      }

      if (!suppInfo) {
        suppInfo = {
          id: suppIdStr,
          name: rawPurchases[0]?.supplierName || 'Supplier',
          supplierCode: `SU-${String(suppIdStr).padStart(3, '0')}`,
          outstandingBalance: purchases.reduce((sum: number, p: any) => sum + Number(p.due || 0), 0),
        };
      }

      const totalPurchased = purchases.reduce((sum: number, p: any) => sum + Number(p.total || 0), 0);
      // Same totals as the list of all suppliers: money paid less refunds, returns by the day of the return
      const totalPaid = Number(partyReport?.totalPaid ?? purchases.reduce((sum: number, p: any) => sum + Number(p.paid || 0), 0));
      const totalReturned = Number(partyReport?.totalReturned ?? purchases.reduce((sum: number, p: any) => sum + p.returned, 0));
      const returns = this.mapReturns(partyReport?.returns);
      const totalDue = purchases.reduce((sum: number, p: any) => sum + Number(p.due || 0), 0);

      let payments: any[] = [];
      try {
        const payApi = await apiClient.get('/payments', {
          params: { supplierId: suppIdStr, startDate: filters.startDate, endDate: filters.endDate },
        });
        const rawPayments = this.unpackApiArray(payApi);
        payments = rawPayments
          .filter((p: any) => {
            const pSuppId = String(p.supplierId || p.supplier?.id || '');
            return pSuppId === suppIdStr;
          })
          .map((p: any) => ({
            id: p.id,
            voucherNo: p.voucherNo || `PAY-${String(p.id).padStart(3, '0')}`,
            date: p.paymentDate ? getLocalDateString(p.paymentDate) : (p.date || (p.createdAt ? getLocalDateString(p.createdAt) : '')),
            amount: Number(p.amount || 0),
            paymentMethod: p.method || p.paymentMethod || 'Cash',
            reference: p.reference || p.referenceNumber || '-',
            type: p.type || 'pay',
          }));
      } catch {}

      if (payments.length === 0) {
        try {
          const payRes = await db.execute(`
            SELECT
              p.id,
              'PAY-' || SUBSTR('000' || p.id, -3) as voucherNo,
              ${this.PAY_DATE} as date,
              p.amount,
              COALESCE(p.method, 'Cash') as paymentMethod,
              COALESCE(p.reference, '-') as reference,
              COALESCE(p.type, 'pay') as type
            FROM payments p
            WHERE (p.supplierId = '${suppIdStr}'
               OR p.supplierId = (SELECT id FROM suppliers WHERE backendId = '${suppIdStr}')
               OR p.supplierId = (SELECT backendId FROM suppliers WHERE id = '${suppIdStr}'))
            ORDER BY p.id DESC
          `);
          payments = this.extractDbRows(payRes);
        } catch {}
      }

      // /payments has no date params: apply the report date range here
      const payStart = filters.startDate ? String(filters.startDate).slice(0, 10) : '';
      const payEnd = filters.endDate ? String(filters.endDate).slice(0, 10) : '';
      if (payStart || payEnd) {
        payments = payments.filter((p: any) => {
          const d = (p.date ? getLocalDateString(p.date) : '');
          if (!d) return true;
          if (payStart && d < payStart) return false;
          if (payEnd && d > payEnd) return false;
          return true;
        });
      }

      return {
        supplier: suppInfo,
        purchases,
        returns,
        payments,
        summary: {
          totalOrders: purchases.length,
          totalPurchased,
          totalReturned,
          totalPaid,
          totalDue,
          outstandingBalance: Number(suppInfo.outstandingBalance ?? totalDue),
        },
      };
    } catch {}

    try {
      const suppRes = await db.execute(`
        SELECT id, name, phone, email, address, contactName, COALESCE(outstandingBalance, 0) as outstandingBalance, openingBalance, createdAt,
          ${this.returnedTotal('supplier', 'x', filters)},
          ${this.paidTotal('supplier', 'x', filters)}
        FROM suppliers x WHERE id = '${suppIdStr}' OR backendId = '${suppIdStr}'
      `);
      const suppRows = this.extractDbRows(suppRes);
      const supplier = suppRows[0] || null;

      let purDateCondition = "LOWER(p.status) IN ('completed', 'received')";
      let payDateCondition = '1=1';
      if (filters.startDate) {
        purDateCondition += ` AND SUBSTR(${this.billDate('p')}, 1, 10) >= '${filters.startDate}'`;
        payDateCondition += ` AND (${this.PAY_DATE} >= '${filters.startDate}')`;
      }
      if (filters.endDate) {
        const dateOnly = filters.endDate.split('T')[0];
        purDateCondition += ` AND SUBSTR(${this.billDate('p')}, 1, 10) <= '${dateOnly}'`;
        payDateCondition += ` AND (${this.PAY_DATE} <= '${dateOnly}')`;
      }

      const purRes = await db.execute(`
        SELECT 
          p.id,
          p.invoiceNumber,
          COALESCE(p.date, SUBSTR(p.createdAt, 1, 10)) as date,
          COALESCE(p.subtotal, p.total) as subtotal,
          COALESCE(p.gst, 0) as tax,
          p.total,
          COALESCE((SELECT SUM(r.totalAmount) FROM purchase_returns r WHERE r.purchaseId = p.id), 0) as returned,
          COALESCE(p.paid, 0) as paid,
          COALESCE(p.due, 0) as due,
          COALESCE(p.paymentStatus, 'Unpaid') as paymentStatus,
          COALESCE(p.status, 'Received') as status,
          (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchaseId = p.id) as itemsCount
        FROM purchases p
        WHERE (p.supplierId = '${suppIdStr}'
           OR p.supplierId = (SELECT id FROM suppliers WHERE backendId = '${suppIdStr}')
           OR p.supplierId = (SELECT backendId FROM suppliers WHERE id = '${suppIdStr}')) AND ${purDateCondition}
        ORDER BY p.id DESC
      `);

      const payRes = await db.execute(`
        SELECT
          p.id,
          'PAY-' || SUBSTR('000' || p.id, -3) as voucherNo,
          ${this.PAY_DATE} as date,
          p.amount,
          COALESCE(p.method, 'Cash') as paymentMethod,
          COALESCE(p.reference, '-') as reference,
          COALESCE(p.type, 'pay') as type
        FROM payments p
        WHERE (p.supplierId = '${suppIdStr}'
           OR p.supplierId = (SELECT id FROM suppliers WHERE backendId = '${suppIdStr}')
           OR p.supplierId = (SELECT backendId FROM suppliers WHERE id = '${suppIdStr}')) AND ${payDateCondition}
        ORDER BY p.id DESC
      `);

      const purchases = this.extractDbRows(purRes);
      const payments = this.extractDbRows(payRes);

      if (supplier) {
        const totalPurchased = purchases.reduce((sum: number, p: any) => sum + Number(p.total || 0), 0);
        const totalPaid = Number(supplier.totalPaid || 0);
        const totalReturned = Number(supplier.totalReturned || 0);
        const returns = await this.localReturns('supplier', suppIdStr, filters);
        const balanceBefore = await this.localBalanceBefore('supplier', suppIdStr, filters.startDate);
        const totalDue = purchases.reduce((sum: number, p: any) => sum + Number(p.due || 0), 0);

        return {
          supplier: {
            ...supplier,
            balanceBefore,
            supplierCode: 'SU-' + String(supplier.id).padStart(3, '0'),
          },
          purchases,
          returns,
          payments,
          summary: {
            totalOrders: purchases.length,
            totalPurchased,
            totalReturned,
            totalPaid,
            totalDue,
            outstandingBalance: Number(supplier.outstandingBalance ?? totalDue),
          },
        };
      }
    } catch {}

    return {
      supplier: null,
      purchases: [],
      returns: [],
      payments: [],
      summary: {
        totalOrders: 0,
        totalPurchased: 0,
        totalReturned: 0,
        totalPaid: 0,
        totalDue: 0,
        outstandingBalance: 0,
      },
    };
  }
}
