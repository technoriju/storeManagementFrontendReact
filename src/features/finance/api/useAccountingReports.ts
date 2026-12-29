import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { db } from '../../../core/database/db';
import { getLocalDateString } from '../../../shared/utils/dateUtils';

export const useTrialBalance = (filters: { startDate?: string; endDate?: string } = {}) => {
  return useQuery({
    queryKey: ['trial_balance', filters],
    // Needs every entry of the shop, which only the server has: no figures while offline
    queryFn: async () => {
      const res = await apiClient.get(API_ENDPOINTS.ACCOUNTING_REPORTS.TRIAL_BALANCE, {
        params: filters,
      });
      return res.data?.data || res.data;
    },
  });
};

export const useBalanceSheet = (endDate?: string) => {
  return useQuery({
    queryKey: ['balance_sheet', endDate],
    // Same rule as the trial balance: only the server has every entry
    queryFn: async () => {
      const res = await apiClient.get(API_ENDPOINTS.ACCOUNTING_REPORTS.BALANCE_SHEET, { params: { endDate } });
      return res.data?.data?.summary ? res.data.data : res.data;
    },
  });
};

export const useCashFlow = (filters: { startDate?: string; endDate?: string } = {}) => {
  return useQuery({
    queryKey: ['cash_flow', filters],
    queryFn: async () => {
      try {
        const res = await apiClient.get(API_ENDPOINTS.ACCOUNTING_REPORTS.CASH_FLOW, {
          params: filters,
        });
        if (res.data?.data) return res.data.data;
        if (res.data) return res.data;
      } catch {}

      // Fallback: local SQLite calculation
      const extractSum = (res: any, field: string): number => {
        try {
          if (Array.isArray(res.rows) && res.rows[0]) return Number(res.rows[0][field] || 0);
          if (res.rows?._array?.[0]) return Number(res.rows._array[0][field] || 0);
        } catch {}
        return 0;
      };

      const [salesPaidRes, purchPaidRes, expRes, incRes, bankRes] = await Promise.all([
        db.execute(`SELECT SUM(amount) as paid FROM payments WHERE LOWER(type) = 'receive' AND LOWER(method) != 'adjustment'`),
        db.execute(`SELECT SUM(amount) as paid FROM payments WHERE LOWER(type) = 'pay' AND LOWER(method) != 'adjustment'`),
        db.execute(`SELECT SUM(amount) as total FROM expenses WHERE deletedAt IS NULL`),
        db.execute(`SELECT SUM(amount) as total FROM incomes WHERE deletedAt IS NULL`),
        db.execute(`SELECT * FROM bank_accounts WHERE deletedAt IS NULL`),
      ]);

      const salesPaid = extractSum(salesPaidRes, 'paid');
      const purchPaid = extractSum(purchPaidRes, 'paid');
      const expTotal = extractSum(expRes, 'total');
      const incTotal = extractSum(incRes, 'total');

      const totalInflow = Number((salesPaid + incTotal).toFixed(2));
      const totalOutflow = Number((purchPaid + expTotal).toFixed(2));
      const netCashFlow = Number((totalInflow - totalOutflow).toFixed(2));

      let bankList: any[] = [];
      if (Array.isArray(bankRes.rows)) bankList = bankRes.rows;
      else if (bankRes.rows?._array) bankList = bankRes.rows._array;

      return {
        asOfDate: filters.endDate || getLocalDateString(),
        summary: {
          totalInflow,
          totalOutflow,
          netCashFlow,
          bankAccountsTotal: bankList.reduce((sum, b) => sum + Number(b.currentBalance || 0), 0),
        },
        breakdown: [
          { category: 'OPERATING INFLOW', title: 'Customer Sales Collections', amount: salesPaid, type: 'INFLOW' },
          { category: 'OPERATING INFLOW', title: 'Miscellaneous Income', amount: incTotal, type: 'INFLOW' },
          { category: 'OPERATING OUTFLOW', title: 'Supplier Purchases Paid', amount: purchPaid, type: 'OUTFLOW' },
          { category: 'OPERATING OUTFLOW', title: 'Operating Expenses & Overheads', amount: expTotal, type: 'OUTFLOW' },
        ],
        bankAccounts: bankList.map((b) => ({
          id: b.id,
          name: b.accountName,
          type: b.accountType,
          balance: Number(b.currentBalance || 0),
        })),
        recentTransfers: [],
      };
    },
  });
};
