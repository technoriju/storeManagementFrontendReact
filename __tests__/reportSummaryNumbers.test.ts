import { formatSummaryNumber } from '../src/features/reports/utils/reportExportUtils';

const show = (key: string, value = 11) => formatSummaryNumber(key, value, 'Rs. ', 'en-IN');

describe('numbers in the summary boxes of an exported report', () => {
  it('writes counts without a currency', () => {
    for (const key of [
      'totalSalesCount', 'totalPurchasesCount', 'totalPaymentsCount', 'totalExpenseCount', 'totalExpensesCount', 'totalIncomeCount',
      'paidCount', 'lowStockCount', 'outOfStockCount', 'totalRecords', 'totalQuantity', 'totalTransactions', 'totalQuantityIn',
      'totalQuantityOut', 'netChange', 'totalCustomers', 'customersWithOutstanding', 'totalSuppliers', 'suppliersWithPayable',
      'totalInvoices', 'totalOrders', 'totalDays', 'totalMonths', 'totalUniqueProductsSold', 'totalQuantitySold',
      'totalAlertProducts', 'totalProducts', 'totalSKUs', 'totalUnitsSold', 'totalItems', 'Total Items', 'estimatedCostLines',
    ]) expect([key, show(key)]).toEqual([key, '11']);
  });

  it('keeps the currency on money', () => {
    for (const key of [
      'totalSubTotal', 'totalTaxTotal', 'totalDiscountTotal', 'totalDiscount', 'discount', 'totalGrandTotal', 'grandTotal', 'totalReturned',
      'totalReturns', 'totalPaid', 'paidAmount', 'totalDue', 'currentDue', 'totalBilled', 'totalPurchased', 'totalPurchases',
      'totalOutstanding', 'totalOutstandingPayable', 'outstandingBalance', 'advancePayment', 'totalReceived', 'totalAmount',
      'averageAmount', 'estimatedStockValue', 'totalRevenue', 'totalProfit', 'totalCost', 'averageDailySales', 'averageMonthlySales',
      'netGstLiability', 'bankAccountsTotal', 'netCashFlow', 'totalDebit', 'totalCredit', 'difference', 'grossProfit', 'netProfit',
    ]) expect([key, show(key)]).toEqual([key, 'Rs. 11']);
    expect(show('totalPaid', 123456.5)).toBe('Rs. 1,23,456.5');
  });

  it('writes margins in percent and a year as it is', () => {
    for (const key of ['averageMargin', 'avgNetMargin', 'grossProfitMargin', 'netProfitMargin', 'growthRate']) expect(show(key, 12.5)).toBe('12.5%');
    expect(show('year', 2026)).toBe('2026');
  });
});
