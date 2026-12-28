import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../../shared/theme/theme';
import { financialYearDates, financialYearOf } from '../../../shared/utils/financialYear';
import { getLocalDateString, showDate } from '../../../shared/utils/dateUtils';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { pastDay, ReportsService, ReportFilters } from '../services/reports.service';
import { AdvancedTable } from '../../../shared/components/data-display/AdvancedTable';
import { ProfitLossView } from '../components/ProfitLossView';
import { AnnualReportView } from '../components/AnnualReportView';
import { OfflineNote } from '../../../shared/components/data-display/OfflineNote';
import { ReportExportModal } from '../components/ReportExportModal';
import { useInvoiceSettingsStore } from '../../settings/store/invoiceSettings.store';
import { DateFilterBar, DateRangeState, computePresetDates } from '../components/DateFilterBar';
import { CustomerWiseReportView } from '../components/CustomerWiseReportView';
import { SupplierWiseReportView } from '../components/SupplierWiseReportView';
import {
  BarChart2,
  ShoppingBag,
  Filter,
  FileText,
  Users,
  UserCheck,
  Box,
  DollarSign,
  FileMinus,
  FilePlus,
  Activity,
  PieChart,
  Calendar,
  RefreshCw,
  Printer,
  FileSpreadsheet,
  ArrowUpRight,
  ArrowDownLeft,
  TrendingUp,
  RotateCcw,
  Layers,
  AlertTriangle,
  CheckCircle,
  Clock,
  ChevronRight,
  MessageCircle,
} from 'lucide-react-native';
import {
  exportReportToExcel,
  exportReportToPdf,
  printOrSavePdfReport,
  shareReportToWhatsApp,
} from '../utils/reportExportUtils';

interface ReportsScreenProps {
  initialReport?: string;
  onNavigateReport?: (reportId: string) => void;
}

interface ReportTabConfig {
  id: string;
  label: string;
  subtitle: string;
  icon: any;
  category: 'core' | 'accounting' | 'strategic';
}

const REPORT_TABS: ReportTabConfig[] = [
  { id: 'sales_report', label: 'Sales Report', subtitle: 'Detailed customer sales register, tax invoices, and collections', icon: BarChart2, category: 'core' },
  { id: 'customer_wise', label: 'Customer-Wise', subtitle: 'Detailed customer sales register, invoices, and ledger breakdown', icon: Users, category: 'core' },
  { id: 'purchase_report', label: 'Purchase Report', subtitle: 'Procurement bills, purchase orders, and supplier payables', icon: ShoppingBag, category: 'core' },
  { id: 'supplier_wise', label: 'Supplier-Wise', subtitle: 'Detailed supplier purchase bills, payments, and payable breakdown', icon: UserCheck, category: 'core' },
  { id: 'inventory_report', label: 'Inventory Report', subtitle: 'Current stock balances, unit conversions, and inventory valuation', icon: Filter, category: 'core' },
  { id: 'customer_report', label: 'Customer Report', subtitle: 'Customer ledger, lifetime billing, and receivables due balances', icon: Users, category: 'core' },
  { id: 'supplier_report', label: 'Supplier Report', subtitle: 'Supplier ledger, total procurement, and outstanding payables', icon: UserCheck, category: 'core' },
  { id: 'product_report', label: 'Product Report', subtitle: 'SKU sales volume, revenue breakdown, margins, and profit performance', icon: Box, category: 'core' },
  { id: 'invoice_report', label: 'Invoice Report', subtitle: 'Complete invoice log with tax components and payment methods', icon: FileText, category: 'accounting' },
  { id: 'payment_report', label: 'Payment Report', subtitle: 'Cash receipts, bank disbursements, and net cash flow transactions', icon: DollarSign, category: 'accounting' },
  { id: 'expense_report', label: 'Expense Report', subtitle: 'Store operational costs, utilities, rent, salaries, and logistics', icon: FileMinus, category: 'accounting' },
  { id: 'income_report', label: 'Income Report', subtitle: 'Operating sales inflows and miscellaneous revenue sources', icon: FilePlus, category: 'accounting' },
  { id: 'tax_report', label: 'Tax Report', subtitle: 'GST output tax, input tax credit (ITC), and net GST liability', icon: Activity, category: 'accounting' },
  { id: 'profit_loss', label: 'Profit & Loss', subtitle: 'Gross revenue, cost of goods, overhead expenses, and net profit', icon: PieChart, category: 'strategic' },
  { id: 'annual_report', label: 'Annual Report', subtitle: '12-month comparative financial statement and YoY business growth', icon: Calendar, category: 'strategic' },
];

const largestCategory = (byCategory?: Record<string, { total: number }>) =>
  Object.entries(byCategory || {})
    .map(([name, group]) => ({ name, amount: Number(group.total || 0) }))
    .sort((a, b) => b.amount - a.amount)[0];

export const ReportsScreen: React.FC<ReportsScreenProps> = ({
  initialReport = 'sales_report',
  onNavigateReport,
}) => {
  const theme = useTheme();
  const { isMobile } = useResponsive();
  const { settings } = useInvoiceSettingsStore();
  const business = settings?.businessProfile;

  // Normalize initial report ID
  const normalizedInitial = useMemo(() => {
    if (!initialReport || initialReport === 'reports') return 'sales_report';
    return initialReport;
  }, [initialReport]);

  const [activeReportId, setActiveReportId] = useState<string>(normalizedInitial);
  const [data, setData] = useState<any[]>([]);
  const [statementData, setStatementData] = useState<any>(null);
  const [summaryData, setSummaryData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [searchQuery, setSearchQuery] = useState('');
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedFilterStatus, setSelectedFilterStatus] = useState<string | undefined>(undefined);
  const [isExportModalVisible, setIsExportModalVisible] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportModalData, setExportModalData] = useState<any[] | null>(null);

  // Dynamic Date Range Filter State
  const [dateRange, setDateRange] = useState<DateRangeState>(() => {
    const init = computePresetDates('month');
    return {
      preset: 'month',
      startDate: init.startDate,
      endDate: init.endDate,
      label: init.label,
    };
  });

  // Selected customer / supplier for direct drill-down
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | string | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | string | null>(null);

  // Sync when initialReport changes from parent / sidebar
  useEffect(() => {
    if (initialReport && initialReport !== 'reports') {
      setActiveReportId(initialReport);
    }
  }, [initialReport]);

  // Stock is the state of one day: the end of a period that is over, otherwise now
  const stockDay = activeReportId === 'inventory_report' ? pastDay(dateRange.endDate) ?? getLocalDateString() : undefined;
  const dateRangeLabel = stockDay ? `Stock on ${showDate(stockDay)}` : dateRange.label;
  const printedDates = stockDay ? {} : { startDate: dateRange.startDate, endDate: dateRange.endDate };

  const activeTabConfig = useMemo(() => {
    return REPORT_TABS.find((t) => t.id === activeReportId) || REPORT_TABS[0];
  }, [activeReportId]);

  // Fetch report data
  const loadReportData = async (targetPage = page, targetLimit = rowsPerPage, targetSearch = searchQuery) => {
    setIsLoading(true);
    try {
      const filters: ReportFilters = {
        page: targetPage,
        limit: targetLimit,
        search: targetSearch.trim() || undefined,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      };

      if (activeReportId === 'customer_wise' || activeReportId === 'supplier_wise') {
        // Handled by dedicated CustomerWiseReportView and SupplierWiseReportView
        setData([]);
        setSummaryData(null);
        setTotalItems(0);
        setIsLoading(false);
        return;
      }

      switch (activeReportId) {
        case 'sales_report': {
          const res = await ReportsService.getSalesReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'purchase_report': {
          const res = await ReportsService.getPurchasesReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'inventory_report': {
          const res = await ReportsService.getInventoryReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'customer_report': {
          const res = await ReportsService.getCustomerReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'supplier_report': {
          const res = await ReportsService.getSupplierReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'product_report': {
          const res = await ReportsService.getProductReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'invoice_report': {
          const res = await ReportsService.getInvoiceReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'payment_report': {
          const res = await ReportsService.getPaymentReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'expense_report': {
          const res = await ReportsService.getExpenseReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'income_report': {
          const res = await ReportsService.getIncomeReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'tax_report': {
          const res = await ReportsService.getTaxReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
        case 'profit_loss': {
          const res = await ReportsService.getProfitAndLossReport(filters);
          setStatementData(res);
          break;
        }
        case 'annual_report': {
          // The financial year of the chosen period
          const year = dateRange.endDate ? financialYearOf(dateRange.endDate) : undefined;
          const res = await ReportsService.getAnnualReport({ year });
          setStatementData(res);
          break;
        }
        default: {
          const res = await ReportsService.getSalesReport(filters);
          setData(res.data);
          setTotalItems(res.total);
          setTotalPages(res.totalPages);
          setSummaryData(res.summary);
          break;
        }
      }
    } catch (e) {
      console.error('Error loading report', e);
      setStatementData(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadReportData(page, rowsPerPage, searchQuery);
  }, [activeReportId, dateRange.startDate, dateRange.endDate, page, rowsPerPage, searchQuery]);

  const handleSelectTab = (tabId: string) => {
    setActiveReportId(tabId);
    setStatementData(null);
    setSearchQuery('');
    setPage(1);
    setSelectedFilterStatus(undefined);
    if (onNavigateReport) {
      onNavigateReport(tabId);
    }
  };

  const handleSearch = (text: string) => {
    setSearchQuery(text);
    setPage(1);
  };

  // Client-side filtering (status)
  const filteredData = useMemo(() => {
    if (!Array.isArray(data)) return [];
    let items = [...data];

    if (selectedFilterStatus) {
      items = items.filter((item) => {
        const statusVal = item.paymentStatus || item.status || item.type;
        return String(statusVal).toLowerCase() === selectedFilterStatus.toLowerCase();
      });
    }

    return items;
  }, [data, selectedFilterStatus]);

  // Contextual KPI cards calculation
  const reportKPIs = useMemo(() => {
    if (activeReportId === 'sales_report') {
      const invoiceCount = totalItems || filteredData.length;
      const totalSales = invoiceCount === 0 ? 0 : (summaryData?.totalGrandTotal ?? filteredData.reduce((sum, i) => sum + Number(i.total || 0), 0));
      const totalReturned = invoiceCount === 0 ? 0 : (summaryData?.totalReturned ?? filteredData.reduce((sum, i) => sum + Number(i.returned || 0), 0));
      const totalPaid = invoiceCount === 0 ? 0 : (summaryData?.totalPaid ?? filteredData.reduce((sum, i) => sum + Number(i.paid || 0), 0));
      const totalDue = invoiceCount === 0 ? 0 : (summaryData?.totalDue ?? filteredData.reduce((sum, i) => sum + Number(i.due || 0), 0));
      const avgValue = invoiceCount > 0 ? Math.round(totalSales / invoiceCount) : 0;

      return [
        { title: 'Total Sales Volume', value: `₹${totalSales.toLocaleString()}`, sub: `${invoiceCount} total invoices`, icon: DollarSign, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Returned', value: `₹${totalReturned.toLocaleString()}`, sub: 'By customers', icon: RotateCcw, color: '#F97316', bg: '#FFF7ED' },
        { title: 'Collections Paid', value: `₹${totalPaid.toLocaleString()}`, sub: 'Settled receipts', icon: CheckCircle, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Outstanding Due', value: `₹${totalDue.toLocaleString()}`, sub: 'Receivables pending', icon: AlertTriangle, color: '#EF4444', bg: '#FEF2F2' },
        { title: 'Avg Invoice Value', value: `₹${avgValue.toLocaleString()}`, sub: 'Per transaction', icon: TrendingUp, color: '#7C3AED', bg: '#F5F3FF' },
      ];
    }

    if (activeReportId === 'purchase_report') {
      const orderCount = totalItems || filteredData.length;
      const totalPurchase = orderCount === 0 ? 0 : (summaryData?.totalGrandTotal ?? filteredData.reduce((sum, i) => sum + Number(i.total || 0), 0));
      const totalReturned = orderCount === 0 ? 0 : (summaryData?.totalReturned ?? filteredData.reduce((sum, i) => sum + Number(i.returned || 0), 0));
      const totalPaid = orderCount === 0 ? 0 : (summaryData?.totalPaid ?? filteredData.reduce((sum, i) => sum + Number(i.paid || 0), 0));
      const totalDue = orderCount === 0 ? 0 : (summaryData?.totalDue ?? filteredData.reduce((sum, i) => sum + Number(i.due || 0), 0));

      return [
        { title: 'Total Procurement', value: `₹${totalPurchase.toLocaleString()}`, sub: `${orderCount} purchase orders`, icon: ShoppingBag, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Returned', value: `₹${totalReturned.toLocaleString()}`, sub: 'To suppliers', icon: RotateCcw, color: '#F97316', bg: '#FFF7ED' },
        { title: 'Paid to Suppliers', value: `₹${totalPaid.toLocaleString()}`, sub: 'Disbursed payments', icon: CheckCircle, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Supplier Payables Due', value: `₹${totalDue.toLocaleString()}`, sub: 'Balance pending', icon: AlertTriangle, color: '#EF4444', bg: '#FEF2F2' },
        { title: 'Purchase Orders', value: String(orderCount), sub: 'Active vendor POs', icon: Layers, color: '#7C3AED', bg: '#F5F3FF' },
      ];
    }

    if (activeReportId === 'inventory_report') {
      const totalSKUs = totalItems || filteredData.length;
      const totalUnits = totalSKUs === 0 ? 0 : (summaryData?.totalQuantity ?? filteredData.reduce((sum, i) => sum + Number(i.stockQuantity || 0), 0));
      const totalValuation = totalSKUs === 0 ? 0 : (summaryData?.estimatedStockValue ?? filteredData.reduce((sum, i) => sum + Number(i.stockValuation || 0), 0));
      const lowStockCount = totalSKUs === 0 ? 0 : summaryData?.lowStockCount ?? filteredData.filter((i) => i.status === 'LOW_STOCK' || i.status === 'OUT_OF_STOCK').length;

      return [
        { title: 'Total Active SKUs', value: String(totalSKUs), sub: 'Catalogued products', icon: Box, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Stock In Hand', value: `${totalUnits} Units`, sub: 'Physical count', icon: Layers, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Inventory Valuation', value: `₹${totalValuation.toLocaleString()}`, sub: 'At purchase cost', icon: DollarSign, color: '#7C3AED', bg: '#F5F3FF' },
        { title: 'Low / Out of Stock', value: String(lowStockCount), sub: 'Requires replenishment', icon: AlertTriangle, color: '#D97706', bg: '#FFFBEB' },
      ];
    }

    if (activeReportId === 'customer_report') {
      const totalCust = totalItems || filteredData.length;
      const totalBilled = totalCust === 0 ? 0 : summaryData?.totalBilled ?? filteredData.reduce((sum, i) => sum + Number(i.totalBilled || 0), 0);
      const totalDue = totalCust === 0 ? 0 : (summaryData?.totalOutstanding ?? filteredData.reduce((sum, i) => sum + Number(i.outstandingBalance || 0), 0));
      const overdueCust = totalCust === 0 ? 0 : summaryData?.customersWithOutstanding ?? filteredData.filter((i) => Number(i.outstandingBalance || 0) > 0).length;

      return [
        { title: 'Total Customers', value: String(totalCust), sub: 'Registered accounts', icon: Users, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Lifetime Billed', value: `₹${totalBilled.toLocaleString()}`, sub: 'Gross invoice volume', icon: TrendingUp, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Total Receivables Due', value: `₹${totalDue.toLocaleString()}`, sub: 'Owed by buyers', icon: AlertTriangle, color: '#EF4444', bg: '#FEF2F2' },
        { title: 'Customers with Due', value: String(overdueCust), sub: 'Pending settlement', icon: Clock, color: '#D97706', bg: '#FFFBEB' },
      ];
    }

    if (activeReportId === 'supplier_report') {
      const totalSupp = totalItems || filteredData.length;
      const totalPurchased = totalSupp === 0 ? 0 : summaryData?.totalPurchased ?? filteredData.reduce((sum, i) => sum + Number(i.totalPurchased || 0), 0);
      const totalDue = totalSupp === 0 ? 0 : (summaryData?.totalOutstandingPayable ?? summaryData?.totalOutstanding ?? filteredData.reduce((sum, i) => sum + Number(i.outstandingBalance || 0), 0));
      const pendingSupp = totalSupp === 0 ? 0 : summaryData?.suppliersWithPayable ?? filteredData.filter((i) => Number(i.outstandingBalance || 0) > 0).length;

      return [
        { title: 'Total Suppliers', value: String(totalSupp), sub: 'Active vendors', icon: UserCheck, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Total Purchased', value: `₹${totalPurchased.toLocaleString()}`, sub: 'Procurement turnover', icon: ShoppingBag, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Accounts Payable Due', value: `₹${totalDue.toLocaleString()}`, sub: 'Owed to vendors', icon: AlertTriangle, color: '#EF4444', bg: '#FEF2F2' },
        { title: 'Vendors with Due', value: String(pendingSupp), sub: 'Payment pending', icon: Clock, color: '#D97706', bg: '#FFFBEB' },
      ];
    }

    if (activeReportId === 'product_report') {
      const prodCount = totalItems || filteredData.length;
      const totalRevenue = prodCount === 0 ? 0 : (summaryData?.totalRevenue ?? filteredData.reduce((sum, i) => sum + Number(i.revenue || 0), 0));
      const totalProfit = prodCount === 0 ? 0 : (summaryData?.totalProfit ?? filteredData.reduce((sum, i) => sum + Number(i.profit || 0), 0));
      const totalUnits = prodCount === 0 ? 0 : (summaryData?.totalUnitsSold ?? filteredData.reduce((sum, i) => sum + Number(i.unitsSold || 0), 0));
      const avgMargin = totalRevenue > 0 ? Number(((totalProfit / totalRevenue) * 100).toFixed(1)) : 0;

      return [
        { title: 'Total Sold Units', value: `${totalUnits} Pcs`, sub: 'Across all SKUs', icon: Box, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Product Sales Revenue', value: `₹${totalRevenue.toLocaleString()}`, sub: 'Gross merchandise value', icon: TrendingUp, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Gross Product Profit', value: `₹${totalProfit.toLocaleString()}`, sub: 'Revenue minus cost', icon: DollarSign, color: '#7C3AED', bg: '#F5F3FF' },
        { title: 'Average Margin', value: `${avgMargin}%`, sub: 'Weighted gross margin', icon: ArrowUpRight, color: '#10B981', bg: '#ECFDF5' },
      ];
    }

    if (activeReportId === 'invoice_report') {
      const invCount = totalItems || filteredData.length;
      const grandTotal = invCount === 0 ? 0 : (summaryData?.totalGrandTotal ?? filteredData.reduce((sum, i) => sum + Number(i.grandTotal || 0), 0));
      const totalReturned = invCount === 0 ? 0 : (summaryData?.totalReturned ?? filteredData.reduce((sum, i) => sum + Number(i.returned || 0), 0));
      const taxAmount = invCount === 0 ? 0 : (summaryData?.totalTax ?? filteredData.reduce((sum, i) => sum + Number(i.taxAmount || 0), 0));
      const paidCount = invCount === 0 ? 0 : summaryData?.paidCount ?? filteredData.filter((i) => i.paymentStatus === 'Paid').length;
      const unpaidCount = Math.max(0, invCount - paidCount);

      return [
        { title: 'Invoiced Amount', value: `₹${grandTotal.toLocaleString()}`, sub: `${invCount} tax bills`, icon: FileText, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Returned', value: `₹${totalReturned.toLocaleString()}`, sub: 'By customers', icon: RotateCcw, color: '#F97316', bg: '#FFF7ED' },
        { title: 'GST Collected', value: `₹${taxAmount.toLocaleString()}`, sub: 'Total tax component', icon: Activity, color: '#7C3AED', bg: '#F5F3FF' },
        { title: 'Paid Invoices', value: String(paidCount), sub: 'Settled receipts', icon: CheckCircle, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Unpaid / Partial', value: String(unpaidCount), sub: 'Pending collection', icon: AlertTriangle, color: '#EF4444', bg: '#FEF2F2' },
      ];
    }

    if (activeReportId === 'payment_report') {
      const txCount = totalItems || filteredData.length;
      const totalInflow = txCount === 0 ? 0 : (summaryData?.totalReceived ?? filteredData.reduce((sum, i) => sum + Number(i.inflow || 0), 0));
      const totalOutflow = txCount === 0 ? 0 : summaryData?.totalPaid ?? filteredData.reduce((sum, i) => sum + Number(i.outflow || 0), 0);
      const netCash = totalInflow - totalOutflow;

      return [
        { title: 'Total Collections (In)', value: `₹${totalInflow.toLocaleString()}`, sub: 'Receipts from customers', icon: ArrowUpRight, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Total Payouts (Out)', value: `₹${totalOutflow.toLocaleString()}`, sub: 'Vendor & expense payouts', icon: ArrowDownLeft, color: '#EF4444', bg: '#FEF2F2' },
        { title: 'Net Cash Flow', value: `₹${netCash.toLocaleString()}`, sub: 'Inflow minus outflow', icon: DollarSign, color: netCash >= 0 ? '#10B981' : '#EF4444', bg: netCash >= 0 ? '#ECFDF5' : '#FEF2F2' },
        { title: 'Total Transactions', value: String(txCount), sub: 'Vouchers recorded', icon: Layers, color: '#2563EB', bg: '#EFF6FF' },
      ];
    }

    if (activeReportId === 'expense_report') {
      const expCount = totalItems || filteredData.length;
      const totalExp = expCount === 0 ? 0 : (summaryData?.totalAmount ?? filteredData.reduce((sum, i) => sum + Number(i.amount || 0), 0));
      const topCat = expCount === 0 ? 'None' : (largestCategory(summaryData?.byCategory)?.name || filteredData[0]?.category || 'General');

      return [
        { title: 'Total Expenses', value: `₹${totalExp.toLocaleString()}`, sub: `${expCount} cost vouchers`, icon: FileMinus, color: '#EF4444', bg: '#FEF2F2' },
        { title: 'Top Category', value: topCat, sub: expCount === 0 ? 'No expense in range' : 'Primary cost centre', icon: PieChart, color: '#D97706', bg: '#FFFBEB' },
        { title: 'Operational Overhead', value: `₹${totalExp.toLocaleString()}`, sub: 'Direct business costs', icon: DollarSign, color: '#7C3AED', bg: '#F5F3FF' },
      ];
    }

    if (activeReportId === 'income_report') {
      const incCount = totalItems || filteredData.length;
      const totalInc = incCount === 0 ? 0 : summaryData?.totalAmount ?? filteredData.reduce((sum, i) => sum + Number(i.amount || 0), 0);
      const topSource = largestCategory(summaryData?.byCategory);
      const primarySource = incCount === 0 ? 'None' : (topSource?.name || filteredData[0]?.source || filteredData[0]?.category || 'Sales Operations');
      const otherInc = incCount === 0 ? 0 : Math.max(0, totalInc - Number(topSource?.amount ?? filteredData[0]?.amount ?? 0));

      return [
        { title: 'Total Inflow Recorded', value: `₹${totalInc.toLocaleString()}`, sub: `${incCount} credit entries`, icon: FilePlus, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Primary Source', value: primarySource, sub: incCount === 0 ? 'No inflow in range' : 'Core store revenues', icon: TrendingUp, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Other Inflows', value: `₹${otherInc.toLocaleString()}`, sub: 'Secondary receipts', icon: DollarSign, color: '#7C3AED', bg: '#F5F3FF' },
      ];
    }

    if (activeReportId === 'tax_report') {
      const taxCount = totalItems || filteredData.length;
      const salesTax = summaryData?.outputGst ? Number(summaryData.outputGst.totalTax || 0) : filteredData.filter((i) => i.type?.startsWith('SALE')).reduce((sum, i) => sum + Number(i.totalGst || 0), 0);
      const purchaseTax = summaryData?.inputGst ? Number(summaryData.inputGst.totalTax || 0) : filteredData.filter((i) => i.type?.startsWith('PURCHASE')).reduce((sum, i) => sum + Number(i.totalGst || 0), 0);
      const netTaxPayable = Number((salesTax - purchaseTax).toFixed(2));

      return [
        { title: 'Output GST (Sales)', value: `₹${salesTax.toLocaleString()}`, sub: 'Sales less returns', icon: ArrowUpRight, color: '#2563EB', bg: '#EFF6FF' },
        { title: 'Input Tax Credit (ITC)', value: `₹${purchaseTax.toLocaleString()}`, sub: 'Purchases less returns', icon: ArrowDownLeft, color: '#10B981', bg: '#ECFDF5' },
        { title: 'Net GST Payable', value: `₹${netTaxPayable.toLocaleString()}`, sub: 'Government tax liability', icon: Activity, color: '#EF4444', bg: '#FEF2F2' },
        { title: 'Tax Documents', value: String(taxCount), sub: 'Bills and returns', icon: FileText, color: '#7C3AED', bg: '#F5F3FF' },
      ];
    }

    return [];
  }, [activeReportId, filteredData, summaryData, totalItems]);

  // Helper status badge renderer
  const renderStatusBadge = (status: string) => {
    const raw = status ? String(status).trim() : '';
    if (!raw || raw === '-') {
      return (
        <View style={[styles.badge, { backgroundColor: '#F1F5F9' }]}>
          <View style={[styles.badgeDot, { backgroundColor: '#94A3B8' }]} />
          <Text style={[styles.badgeText, { color: '#64748B' }]}>-</Text>
        </View>
      );
    }
    const s = raw.toUpperCase();
    if (s === 'PAID' || s === 'COMPLETED' || s === 'RECEIVED' || s === 'CLEAR' || s === 'IN_STOCK' || s === 'RECEIPT') {
      return (
        <View style={[styles.badge, { backgroundColor: '#ECFDF5' }]}>
          <View style={[styles.badgeDot, { backgroundColor: '#10B981' }]} />
          <Text style={[styles.badgeText, { color: '#10B981' }]}>{raw}</Text>
        </View>
      );
    }
    if (s === 'PARTIAL' || s === 'PENDING' || s === 'ORDERED' || s === 'LOW_STOCK') {
      return (
        <View style={[styles.badge, { backgroundColor: '#FFFBEB' }]}>
          <View style={[styles.badgeDot, { backgroundColor: '#F59E0B' }]} />
          <Text style={[styles.badgeText, { color: '#D97706' }]}>{raw}</Text>
        </View>
      );
    }
    return (
      <View style={[styles.badge, { backgroundColor: '#FEF2F2' }]}>
        <View style={[styles.badgeDot, { backgroundColor: '#EF4444' }]} />
        <Text style={[styles.badgeText, { color: '#EF4444' }]}>{raw}</Text>
      </View>
    );
  };

  // Define table columns tailored to each report type
  const tableColumns = useMemo(() => {
    switch (activeReportId) {
      case 'sales_report':
        return [
          { key: 'invoiceNumber', title: 'Invoice #', width: 115, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.text }}>{val}</Text> },
          { key: 'date', title: 'Date', width: 105, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val}</Text> },
          {
            key: 'customerName',
            title: 'Customer',
            flex: 2,
            minWidth: 130,
            render: (val: string, item: any) => {
              const name = (val && String(val).trim()) || (item.customerName && String(item.customerName).trim()) || (item.customer?.name && String(item.customer?.name).trim()) || (item.customerId ? `Customer #${item.customerId}` : 'Walk-in Customer');
              return (
                <Pressable
                  onPress={() => {
                    if (item.customerId) setSelectedCustomerId(item.customerId);
                    handleSelectTab('customer_wise');
                  }}
                >
                  <Text style={{ fontWeight: '600', color: theme.colors.primary }}>{name}</Text>
                </Pressable>
              );
            },
          },
          { key: 'paymentMethod', title: 'Payment Mode', width: 115, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || 'Cash'}</Text> },
          { key: 'subtotal', title: 'Subtotal', width: 90, render: (val: number) => <Text style={{ color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'tax', title: 'GST', width: 75, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'total', title: 'Total (₹)', width: 105, render: (val: number) => <Text style={{ fontWeight: '700', color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'returned', title: 'Returned (₹)', width: 105, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#F97316' : theme.colors.textSecondary, fontWeight: '600' }}>{Number(val) > 0 ? `-₹${Number(val).toLocaleString()}` : '₹0'}</Text> },
          { key: 'paid', title: 'Paid (₹)', width: 95, render: (val: number) => <Text style={{ color: '#10B981', fontWeight: '600' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'due', title: 'Due (₹)', width: 90, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#EF4444' : theme.colors.textSecondary, fontWeight: '600' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'paymentStatus', title: 'Status', width: 100, render: (val: string) => renderStatusBadge(val) },
        ];

      case 'purchase_report':
        return [
          { key: 'invoiceNumber', title: 'Bill / PO #', width: 115, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.text }}>{val}</Text> },
          { key: 'date', title: 'Date', width: 105, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val}</Text> },
          {
            key: 'supplierName',
            title: 'Supplier Name',
            flex: 2,
            minWidth: 150,
            render: (val: string, item: any) => {
              const name = (val && String(val).trim()) || (item.supplierName && String(item.supplierName).trim()) || (item.supplier?.name && String(item.supplier?.name).trim()) || (item.supplierId ? `Supplier #${item.supplierId}` : 'Supplier');
              return (
                <Pressable
                  onPress={() => {
                    if (item.supplierId) setSelectedSupplierId(item.supplierId);
                    handleSelectTab('supplier_wise');
                  }}
                >
                  <Text style={{ fontWeight: '600', color: theme.colors.primary }}>{name}</Text>
                </Pressable>
              );
            },
          },
          { key: 'itemsCount', title: 'Items', width: 65, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>{val || 1}</Text> },
          { key: 'subtotal', title: 'Subtotal', width: 100, render: (val: number) => <Text style={{ color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'tax', title: 'Tax', width: 80, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'total', title: 'Total (₹)', width: 105, render: (val: number) => <Text style={{ fontWeight: '700', color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'returned', title: 'Returned (₹)', width: 105, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#F97316' : theme.colors.textSecondary, fontWeight: '600' }}>{Number(val) > 0 ? `-₹${Number(val).toLocaleString()}` : '₹0'}</Text> },
          { key: 'paid', title: 'Paid (₹)', width: 95, render: (val: number) => <Text style={{ color: '#10B981', fontWeight: '600' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'due', title: 'Due (₹)', width: 95, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#EF4444' : theme.colors.textSecondary, fontWeight: '600' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'paymentStatus', title: 'Payment', width: 100, render: (val: string) => renderStatusBadge(val) },
        ];

      case 'inventory_report':
        return [
          { key: 'sku', title: 'SKU Code', width: 130, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.text }}>{val}</Text> },
          { key: 'name', title: 'Product Name', flex: 2, minWidth: 200, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.text }}>{val}</Text> },
          {
            key: 'category',
            title: 'Category',
            width: 130,
            render: (val: any, item: any) => {
              const cat = (val && String(val).trim()) || (item.categoryName && String(item.categoryName).trim()) || (item.category?.name && String(item.category?.name).trim()) || 'General';
              return <Text style={{ color: theme.colors.textSecondary }}>{cat}</Text>;
            },
          },
          { key: 'stockWithUnits', title: 'Stock Available', width: 180, render: (val: string) => <Text style={{ color: theme.colors.text, fontWeight: '500' }}>{val}</Text> },
          { key: 'cost', title: 'Cost (₹)', width: 100, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toFixed(2)}</Text> },
          { key: 'price', title: 'Price (₹)', width: 100, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toFixed(2)}</Text> },
          { key: 'stockValuation', title: 'Valuation (₹)', width: 130, render: (val: number) => <Text style={{ fontWeight: '700', color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'status', title: 'Stock Status', width: 130, render: (val: string) => renderStatusBadge(val) },
        ];

      case 'customer_report':
        return [
          { key: 'customerCode', title: 'Customer ID', width: 100, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.textSecondary }}>{val}</Text> },
          {
            key: 'customerName',
            title: 'Customer Name',
            flex: 2,
            minWidth: 160,
            render: (val: string, item: any) => {
              const name = (val && String(val).trim()) || (item.name && String(item.name).trim()) || (item.customerId ? `Customer #${item.customerId}` : 'Customer');
              return <Text style={{ fontWeight: '600', color: theme.colors.text }}>{name}</Text>;
            },
          },
          { key: 'phone', title: 'Contact Phone', width: 110, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || 'N/A'}</Text> },
          { key: 'totalSalesCount', title: 'Orders', width: 70, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>{val || 0}</Text> },
          { key: 'totalBilled', title: 'Total Billed (₹)', width: 115, render: (val: number) => <Text style={{ color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'totalReturned', title: 'Returned (₹)', width: 110, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#F97316' : theme.colors.textSecondary, fontWeight: '500' }}>{Number(val) > 0 ? `-₹${Number(val).toLocaleString()}` : '₹0'}</Text> },
          { key: 'totalPaid', title: 'Total Paid (₹)', width: 110, render: (val: number) => <Text style={{ color: '#10B981', fontWeight: '500' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'outstandingBalance', title: 'Balance Due (₹)', width: 125, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#EF4444' : theme.colors.textSecondary, fontWeight: '700' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'status', title: 'Status', width: 100, render: (val: string) => renderStatusBadge(val) },
          {
            key: 'action',
            title: 'Action',
            width: 130,
            render: (_: any, item: any) => (
              <Pressable
                style={[styles.outlineActionBtn, { borderColor: theme.colors.primary, paddingVertical: 4, paddingHorizontal: 8 }]}
                onPress={() => {
                  setSelectedCustomerId(item.id);
                  handleSelectTab('customer_wise');
                }}
              >
                <Text style={{ color: theme.colors.primary, fontSize: 11, fontWeight: '700' }}>Statement</Text>
                <ChevronRight size={12} color={theme.colors.primary} />
              </Pressable>
            ),
          },
        ];

      case 'supplier_report':
        return [
          { key: 'supplierCode', title: 'Supplier ID', width: 95, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.textSecondary }}>{val}</Text> },
          {
            key: 'supplierName',
            title: 'Supplier Name',
            flex: 2,
            minWidth: 160,
            render: (val: string, item: any) => {
              const name = (val && String(val).trim()) || (item.name && String(item.name).trim()) || (item.supplierId ? `Supplier #${item.supplierId}` : 'Supplier');
              return <Text style={{ fontWeight: '600', color: theme.colors.text }}>{name}</Text>;
            },
          },
          { key: 'phone', title: 'Phone', width: 110, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || 'N/A'}</Text> },
          { key: 'totalPurchasesCount', title: 'Orders', width: 70, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>{val || 0}</Text> },
          { key: 'totalPurchased', title: 'Purchased (₹)', width: 115, render: (val: number) => <Text style={{ color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'totalReturned', title: 'Returned (₹)', width: 110, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#F97316' : theme.colors.textSecondary, fontWeight: '500' }}>{Number(val) > 0 ? `-₹${Number(val).toLocaleString()}` : '₹0'}</Text> },
          { key: 'totalPaid', title: 'Paid (₹)', width: 110, render: (val: number) => <Text style={{ color: '#10B981', fontWeight: '500' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'outstandingBalance', title: 'Payable Due (₹)', width: 125, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#EF4444' : theme.colors.textSecondary, fontWeight: '700' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'status', title: 'Status', width: 100, render: (val: string) => renderStatusBadge(val) },
          {
            key: 'action',
            title: 'Action',
            width: 130,
            render: (_: any, item: any) => (
              <Pressable
                style={[styles.outlineActionBtn, { borderColor: theme.colors.primary, paddingVertical: 4, paddingHorizontal: 8 }]}
                onPress={() => {
                  setSelectedSupplierId(item.id);
                  handleSelectTab('supplier_wise');
                }}
              >
                <Text style={{ color: theme.colors.primary, fontSize: 11, fontWeight: '700' }}>Statement</Text>
                <ChevronRight size={12} color={theme.colors.primary} />
              </Pressable>
            ),
          },
        ];

      case 'product_report':
        return [
          { key: 'sku', title: 'SKU', width: 120, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.textSecondary }}>{val}</Text> },
          { key: 'name', title: 'Product Name', flex: 2, minWidth: 190, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.text }}>{val}</Text> },
          {
            key: 'category',
            title: 'Category',
            width: 120,
            render: (val: any, item: any) => {
              const cat = (val && String(val).trim()) || (item.categoryName && String(item.categoryName).trim()) || (item.category?.name && String(item.category?.name).trim()) || 'General';
              return <Text style={{ color: theme.colors.textSecondary }}>{cat}</Text>;
            },
          },
          { key: 'unitsSold', title: 'Sold (Qty)', width: 90, render: (val: number) => <Text style={{ color: theme.colors.text, fontWeight: '500' }}>{val || 0}</Text> },
          { key: 'revenue', title: 'Revenue (₹)', width: 120, render: (val: number) => <Text style={{ color: theme.colors.text, fontWeight: '600' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'cost', title: 'Cost (₹)', width: 100, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'profit', title: 'Profit (₹)', width: 110, render: (val: number) => <Text style={{ color: '#10B981', fontWeight: '700' }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'margin', title: 'Margin %', width: 90, render: (val: number) => <Text style={{ color: '#10B981', fontWeight: '600' }}>{val || 0}%</Text> },
          { key: 'currentStock', title: 'In Stock', width: 90, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>{val || 0}</Text> },
        ];

      case 'invoice_report':
        return [
          { key: 'invoiceNumber', title: 'Invoice No', width: 130, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.text }}>{val}</Text> },
          { key: 'date', title: 'Date & Time', width: 140, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val}</Text> },
          {
            key: 'customerName',
            title: 'Customer',
            flex: 2,
            minWidth: 180,
            render: (val: string, item: any) => {
              const name = (val && String(val).trim()) || (item.customerName && String(item.customerName).trim()) || (item.customer?.name && String(item.customer?.name).trim()) || (item.customerId ? `Customer #${item.customerId}` : 'Walk-in Customer');
              return <Text style={{ fontWeight: '500', color: theme.colors.text }}>{name}</Text>;
            },
          },
          { key: 'taxableAmount', title: 'Taxable (₹)', width: 110, render: (val: number) => <Text style={{ color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'taxAmount', title: 'GST (₹)', width: 90, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'grandTotal', title: 'Grand Total', width: 120, render: (val: number) => <Text style={{ fontWeight: '700', color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'returned', title: 'Returned (₹)', width: 105, render: (val: number) => <Text style={{ color: Number(val) > 0 ? '#F97316' : theme.colors.textSecondary, fontWeight: '600' }}>{Number(val) > 0 ? `-₹${Number(val).toLocaleString()}` : '₹0'}</Text> },
          { key: 'paymentMethod', title: 'Mode', width: 100, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || 'Cash'}</Text> },
          { key: 'paymentStatus', title: 'Status', width: 110, render: (val: string) => renderStatusBadge(val) },
        ];

      case 'payment_report':
        return [
          { key: 'voucherNo', title: 'Voucher #', width: 120, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.textSecondary }}>{val}</Text> },
          { key: 'date', title: 'Date', width: 110, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val}</Text> },
          { key: 'type', title: 'Type', width: 100, render: (val: string) => renderStatusBadge(val) },
          {
            key: 'partyName',
            title: 'Party (Customer/Supplier)',
            flex: 2,
            minWidth: 190,
            render: (val: string, item: any) => {
              const name = (val && String(val).trim()) || (item.partyName && String(item.partyName).trim()) || (item.customerName && String(item.customerName).trim()) || (item.supplierName && String(item.supplierName).trim()) || (item.type === 'Receipt' ? 'Customer' : 'Supplier');
              return <Text style={{ fontWeight: '600', color: theme.colors.text }}>{name}</Text>;
            },
          },
          { key: 'paymentMethod', title: 'Mode', width: 120, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || 'Cash'}</Text> },
          { key: 'reference', title: 'Reference / UTR', width: 140, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || '-'}</Text> },
          { key: 'inflow', title: 'Inflow (+) (₹)', width: 120, render: (val: number) => <Text style={{ color: '#10B981', fontWeight: '700' }}>{Number(val) > 0 ? `+₹${Number(val).toLocaleString()}` : '-'}</Text> },
          { key: 'outflow', title: 'Outflow (-) (₹)', width: 120, render: (val: number) => <Text style={{ color: '#EF4444', fontWeight: '700' }}>{Number(val) > 0 ? `-₹${Number(val).toLocaleString()}` : '-'}</Text> },
        ];

      case 'expense_report':
        return [
          { key: 'voucherNo', title: 'Voucher #', width: 120, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.textSecondary }}>{val}</Text> },
          { key: 'date', title: 'Date', width: 110, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val}</Text> },
          {
            key: 'category',
            title: 'Category',
            width: 150,
            render: (val: any, item: any) => {
              const cat = (val && String(val).trim()) || (item.categoryName && String(item.categoryName).trim()) || 'General Expense';
              return <Text style={{ fontWeight: '600', color: theme.colors.text }}>{cat}</Text>;
            },
          },
          { key: 'description', title: 'Description', flex: 2, minWidth: 200, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || '-'}</Text> },
          { key: 'userName', title: 'Entered By', width: 160, render: (val: string) => <Text style={{ color: theme.colors.text }}>{val || '-'}</Text> },
          { key: 'reference', title: 'Reference', width: 120, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || '-'}</Text> },
          { key: 'amount', title: 'Amount (₹)', width: 120, render: (val: number) => <Text style={{ color: '#EF4444', fontWeight: '700' }}>₹{Number(val || 0).toLocaleString()}</Text> },
        ];

      case 'income_report':
        return [
          { key: 'voucherNo', title: 'Voucher #', width: 120, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.textSecondary }}>{val}</Text> },
          { key: 'date', title: 'Date', width: 110, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val}</Text> },
          { key: 'category', title: 'Category', width: 160, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.text }}>{val || 'Revenue'}</Text> },
          { key: 'description', title: 'Description', flex: 2, minWidth: 200, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || '-'}</Text> },
          { key: 'userName', title: 'Entered By', width: 170, render: (val: string) => <Text style={{ color: theme.colors.text }}>{val || '-'}</Text> },
          { key: 'reference', title: 'Reference', width: 130, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val || '-'}</Text> },
          { key: 'amount', title: 'Amount (₹)', width: 120, render: (val: number) => <Text style={{ color: '#10B981', fontWeight: '700' }}>₹{Number(val || 0).toLocaleString()}</Text> },
        ];

      case 'tax_report':
        return [
          { key: 'invoiceNumber', title: 'Bill / INV #', width: 130, render: (val: string) => <Text style={{ fontWeight: '600', color: theme.colors.text }}>{val}</Text> },
          { key: 'date', title: 'Date', width: 110, render: (val: string) => <Text style={{ color: theme.colors.textSecondary }}>{val}</Text> },
          { key: 'type', title: 'Type', width: 100, render: (val: string) => renderStatusBadge(val) },
          {
            key: 'partyName',
            title: 'Party Name',
            flex: 2,
            minWidth: 180,
            render: (val: string, item: any) => {
              const name = (val && String(val).trim()) || (item.partyName && String(item.partyName).trim()) || (item.customerName && String(item.customerName).trim()) || (item.supplierName && String(item.supplierName).trim()) || (item.type?.startsWith('PURCHASE') ? 'Supplier' : 'Customer');
              return <Text style={{ fontWeight: '500', color: theme.colors.text }}>{name}</Text>;
            },
          },
          { key: 'gstin', title: 'GSTIN', width: 160, render: (val: string) => <Text style={{ color: theme.colors.textSecondary, fontFamily: 'monospace' }}>{val || 'Unregistered'}</Text> },
          { key: 'taxableValue', title: 'Taxable (₹)', width: 110, render: (val: number) => <Text style={{ color: theme.colors.text }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'cgst', title: 'CGST (₹)', width: 90, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'sgst', title: 'SGST (₹)', width: 90, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'igst', title: 'IGST (₹)', width: 90, render: (val: number) => <Text style={{ color: theme.colors.textSecondary }}>₹{Number(val || 0).toLocaleString()}</Text> },
          { key: 'totalGst', title: 'Total GST (₹)', width: 120, render: (val: number) => <Text style={{ fontWeight: '700', color: '#7C3AED' }}>₹{Number(val || 0).toLocaleString()}</Text> },
        ];

      default:
        return [
          { key: 'id', title: 'ID', width: 80 },
          { key: 'name', title: 'Name', flex: 1 },
        ];
    }
  }, [activeReportId, theme]);

  const renderReportCard = (item: any) => {
    switch (activeReportId) {
      case 'sales_report':
      case 'invoice_report': {
        const invNum = item.invoiceNumber || `INV-${item.id || ''}`;
        const total = Number(item.total ?? item.grandTotal ?? 0);
        const paid = Number(item.paid ?? item.paidAmount ?? 0);
        const due = Number(item.due ?? item.dueAmount ?? 0);
        const customerName = item.customerName || item.customer?.name || (item.customerId ? `Customer #${item.customerId}` : 'Walk-in Customer');
        const mode = item.paymentMethod || 'Cash';
        const date = item.date || '';

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{invNum}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]} numberOfLines={1}>{customerName}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.cardAmount, { color: theme.colors.text }]}>₹{total.toLocaleString()}</Text>
                {renderStatusBadge(item.paymentStatus || (due > 0 ? 'PARTIAL' : 'PAID'))}
              </View>
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>{date} • {mode}</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                {Number(item.returned || 0) > 0 ? (
                  <Text style={{ fontSize: 11, color: '#F97316', fontWeight: '600' }}>Returned: ₹{Number(item.returned).toLocaleString()}</Text>
                ) : null}
                <Text style={{ fontSize: 11, color: '#10B981', fontWeight: '600' }}>Paid: ₹{paid.toLocaleString()}</Text>
                {due > 0 ? (
                  <Text style={{ fontSize: 11, color: '#EF4444', fontWeight: '600' }}>Due: ₹{due.toLocaleString()}</Text>
                ) : null}
              </View>
            </View>
          </View>
        );
      }

      case 'purchase_report': {
        const billNum = item.invoiceNumber || `PO-${item.id || ''}`;
        const total = Number(item.total || 0);
        const paid = Number(item.paid || 0);
        const due = Number(item.due || 0);
        const supplierName = item.supplierName || item.supplier?.name || (item.supplierId ? `Supplier #${item.supplierId}` : 'Supplier');
        const date = item.date || '';

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{billNum}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]} numberOfLines={1}>{supplierName}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.cardAmount, { color: theme.colors.text }]}>₹{total.toLocaleString()}</Text>
                {renderStatusBadge(item.paymentStatus || (due > 0 ? 'PENDING' : 'PAID'))}
              </View>
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>{date} • {item.itemsCount || 1} items</Text>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                {Number(item.returned || 0) > 0 ? (
                  <Text style={{ fontSize: 11, color: '#F97316', fontWeight: '600' }}>Returned: ₹{Number(item.returned).toLocaleString()}</Text>
                ) : null}
                <Text style={{ fontSize: 11, color: '#10B981', fontWeight: '600' }}>Paid: ₹{paid.toLocaleString()}</Text>
                {due > 0 ? (
                  <Text style={{ fontSize: 11, color: '#EF4444', fontWeight: '600' }}>Due: ₹{due.toLocaleString()}</Text>
                ) : null}
              </View>
            </View>
          </View>
        );
      }

      case 'inventory_report': {
        const sku = item.sku || 'N/A';
        const name = item.name || 'Product';
        const stock = item.stockWithUnits || `${item.stockQuantity || 0} Units`;
        const valuation = Number(item.stockValuation || 0);
        const category = item.category || item.categoryName || 'General';

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{name}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]}>SKU: {sku} • {category}</Text>
              </View>
              {renderStatusBadge(item.status || 'IN_STOCK')}
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.text }}>Stock: {stock}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.primary }}>Val: ₹{valuation.toLocaleString()}</Text>
            </View>
          </View>
        );
      }

      case 'customer_report': {
        const name = item.customerName || item.name || 'Customer';
        const code = item.customerCode || (item.id ? `CU-${item.id}` : '');
        const billed = Number(item.totalBilled || 0);
        const due = Number(item.outstandingBalance || 0);

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{name}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]}>{code} {item.phone ? `• ${item.phone}` : ''}</Text>
              </View>
              <Pressable
                style={[styles.outlineActionBtn, { borderColor: theme.colors.primary, paddingVertical: 3, paddingHorizontal: 6 }]}
                onPress={() => {
                  if (item.id) setSelectedCustomerId(item.id);
                  handleSelectTab('customer_wise');
                }}
              >
                <Text style={{ color: theme.colors.primary, fontSize: 10.5, fontWeight: '700' }}>Statement</Text>
                <ChevronRight size={11} color={theme.colors.primary} />
              </Pressable>
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>Billed: ₹{billed.toLocaleString()}{Number(item.totalReturned || 0) > 0 ? ` • Returned: ₹${Number(item.totalReturned).toLocaleString()}` : ''}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: due > 0 ? '#EF4444' : '#10B981' }}>
                Due: ₹{due.toLocaleString()}
              </Text>
            </View>
          </View>
        );
      }

      case 'supplier_report': {
        const name = item.supplierName || item.name || 'Supplier';
        const code = item.supplierCode || (item.id ? `SU-${item.id}` : '');
        const purchased = Number(item.totalPurchased || 0);
        const due = Number(item.outstandingBalance || 0);

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{name}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]}>{code} {item.phone ? `• ${item.phone}` : ''}</Text>
              </View>
              <Pressable
                style={[styles.outlineActionBtn, { borderColor: theme.colors.primary, paddingVertical: 3, paddingHorizontal: 6 }]}
                onPress={() => {
                  if (item.id) setSelectedSupplierId(item.id);
                  handleSelectTab('supplier_wise');
                }}
              >
                <Text style={{ color: theme.colors.primary, fontSize: 10.5, fontWeight: '700' }}>Statement</Text>
                <ChevronRight size={11} color={theme.colors.primary} />
              </Pressable>
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>Purchased: ₹{purchased.toLocaleString()}{Number(item.totalReturned || 0) > 0 ? ` • Returned: ₹${Number(item.totalReturned).toLocaleString()}` : ''}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: due > 0 ? '#EF4444' : '#10B981' }}>
                Due: ₹{due.toLocaleString()}
              </Text>
            </View>
          </View>
        );
      }

      case 'product_report': {
        const name = item.name || 'Product';
        const sku = item.sku || 'N/A';
        const revenue = Number(item.revenue || 0);
        const profit = Number(item.profit || 0);
        const margin = item.margin || 0;
        const sold = item.unitsSold || 0;

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{name}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]}>SKU: {sku} • Sold: {sold}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#10B981' }}>+₹{profit.toLocaleString()}</Text>
                <Text style={{ fontSize: 10, color: '#10B981', fontWeight: '600' }}>{margin}% margin</Text>
              </View>
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>Revenue: ₹{revenue.toLocaleString()}</Text>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>Stock: {item.currentStock || 0}</Text>
            </View>
          </View>
        );
      }

      case 'payment_report': {
        const voucher = item.voucherNo || `PAY-${item.id || ''}`;
        const date = item.date || '';
        const party = item.partyName || (item.type === 'Receipt' ? 'Customer' : 'Supplier');
        const inflow = Number(item.inflow || 0);
        const outflow = Number(item.outflow || 0);
        const mode = item.paymentMethod || 'Cash';

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{voucher}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]} numberOfLines={1}>{party} • {mode}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: inflow > 0 ? '#10B981' : '#EF4444' }}>
                  {inflow > 0 ? `+₹${inflow.toLocaleString()}` : `-₹${outflow.toLocaleString()}`}
                </Text>
                {renderStatusBadge(item.type || (inflow > 0 ? 'Receipt' : 'Payment'))}
              </View>
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>{date}</Text>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>Ref: {item.reference || '-'}</Text>
            </View>
          </View>
        );
      }

      case 'expense_report':
      case 'income_report': {
        const voucher = item.voucherNo || `VOUCH-${item.id || ''}`;
        const date = item.date || '';
        const cat = item.category || 'General';
        const party = item.userName || '';
        const amount = Number(item.amount || 0);
        const isIncome = activeReportId === 'income_report';

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{cat}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]} numberOfLines={1}>{voucher} {party ? `• ${party}` : ''}</Text>
              </View>
              <Text style={{ fontSize: 14, fontWeight: '700', color: isIncome ? '#10B981' : '#EF4444' }}>
                {isIncome ? `+₹${amount.toLocaleString()}` : `₹${amount.toLocaleString()}`}
              </Text>
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>{date}{item.reference ? ` • ${item.reference}` : ''}</Text>
              {item.description ? (
                <Text style={{ fontSize: 11, color: theme.colors.textSecondary, maxWidth: 140 }} numberOfLines={1}>{item.description}</Text>
              ) : null}
            </View>
          </View>
        );
      }

      case 'tax_report': {
        const invNum = item.invoiceNumber || `INV-${item.id || ''}`;
        const date = item.date || '';
        const party = item.partyName || 'Party';
        const totalGst = Number(item.totalGst || 0);
        const taxable = Number(item.taxableValue || 0);

        return (
          <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.cardTopRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>{invNum}</Text>
                <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]} numberOfLines={1}>{party} • {item.type || 'SALE'}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: '#7C3AED' }}>GST: ₹{totalGst.toLocaleString()}</Text>
                {renderStatusBadge(item.type || 'SALE')}
              </View>
            </View>
            <View style={[styles.cardBottomRow, { borderTopColor: theme.colors.divider }]}>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>{date}</Text>
              <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>Taxable: ₹{taxable.toLocaleString()}</Text>
            </View>
          </View>
        );
      }

      default:
        return null;
    }
  };

  // Fetch complete dataset for active date range and filters for exporting
  const fetchFullReportData = async (): Promise<any[]> => {
    // If total items already fits within visible page data and single page, use filteredData
    if (totalItems <= data.length && totalPages <= 1 && !selectedFilterStatus) {
      return filteredData;
    }

    try {
      const fullFilters: ReportFilters = {
        page: 1,
        limit: 10000,
        search: searchQuery.trim() || undefined,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      };

      let res: any = null;
      switch (activeReportId) {
        case 'sales_report':
          res = await ReportsService.getSalesReport(fullFilters);
          break;
        case 'purchase_report':
          res = await ReportsService.getPurchasesReport(fullFilters);
          break;
        case 'inventory_report':
          res = await ReportsService.getInventoryReport(fullFilters);
          break;
        case 'customer_report':
          res = await ReportsService.getCustomerReport(fullFilters);
          break;
        case 'supplier_report':
          res = await ReportsService.getSupplierReport(fullFilters);
          break;
        case 'product_report':
          res = await ReportsService.getProductReport(fullFilters);
          break;
        case 'invoice_report':
          res = await ReportsService.getInvoiceReport(fullFilters);
          break;
        case 'payment_report':
          res = await ReportsService.getPaymentReport(fullFilters);
          break;
        case 'expense_report':
          res = await ReportsService.getExpenseReport(fullFilters);
          break;
        case 'income_report':
          res = await ReportsService.getIncomeReport(fullFilters);
          break;
        case 'tax_report':
          res = await ReportsService.getTaxReport(fullFilters);
          break;
        default:
          return filteredData;
      }

      let allItems = Array.isArray(res?.data) ? res.data : [];
      if (selectedFilterStatus) {
        allItems = allItems.filter((item: any) => {
          const statusVal = item.paymentStatus || item.status || item.type;
          return String(statusVal).toLowerCase() === selectedFilterStatus.toLowerCase();
        });
      }
      return allItems.length > 0 ? allItems : filteredData;
    } catch (err) {
      console.warn('Failed to load full dataset for export, falling back to visible page data:', err);
      return filteredData;
    }
  };

  // Rows and columns of the two statement reports, which have no table of their own
  const statementExport = () => {
    if (activeReportId === 'profit_loss') {
      return {
        columns: [
          { key: 'metric', title: 'Particulars' },
          { key: 'category', title: 'Category' },
          { key: 'notes', title: 'Notes' },
          { key: 'amount', title: 'Amount (₹)' },
        ],
        data: statementData.items.map((i: any) => ({ ...i, amount: i.type === 'debit' ? -i.amount || 0 : i.amount })),
      };
    }
    const { summary, months } = statementData;
    return {
      // The table is the whole year, whatever period is chosen
      dateRangeLabel: `Year ${summary.yearLabel ?? summary.year}`,
      ...financialYearDates(summary.year),
      columns: [
        { key: 'month', title: 'Month' },
        { key: 'sales', title: 'Sales (₹)' },
        { key: 'salesReturned', title: 'Sales Returned (₹)' },
        { key: 'purchases', title: 'Purchases (₹)' },
        { key: 'purchasesReturned', title: 'Purchase Returned (₹)' },
        { key: 'expenses', title: 'Expenses (₹)' },
        { key: 'netProfit', title: 'Net Profit (₹)' },
        { key: 'margin', title: 'Margin %' },
        { key: 'orders', title: 'Orders' },
      ],
      data: [
        ...months,
        {
          month: 'TOTAL',
          sales: summary.totalTurnover,
          salesReturned: summary.totalSalesReturned,
          purchases: summary.totalPurchases,
          purchasesReturned: summary.totalPurchasesReturned,
          expenses: summary.totalExpenses,
          netProfit: summary.totalNetProfit,
          margin: summary.avgNetMargin,
          orders: summary.totalOrders,
        },
      ],
    };
  };

  const handleExportAction = async (action: 'pdf' | 'excel' | 'whatsapp' | 'print') => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const isStatement = activeReportId === 'profit_loss' || activeReportId === 'annual_report';
      const exportOptions = {
        title: activeTabConfig.label,
        dateRangeLabel,
        ...printedDates,
        ...(isStatement
          ? statementExport()
          : {
              columns: tableColumns.map((c) => ({ key: c.key, title: c.title })),
              data: await fetchFullReportData(),
              summary: summaryData,
            }),
        businessName: business?.businessName,
      };

      if (action === 'pdf') {
        await exportReportToPdf(exportOptions);
      } else if (action === 'excel') {
        exportReportToExcel(exportOptions);
      } else if (action === 'whatsapp') {
        await shareReportToWhatsApp(exportOptions);
      } else if (action === 'print') {
        printOrSavePdfReport(exportOptions);
      }
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // Sync full data into export modal when opened
  useEffect(() => {
    if (isExportModalVisible) {
      fetchFullReportData().then((full) => {
        setExportModalData(full);
      });
    } else {
      setExportModalData(null);
    }
  }, [isExportModalVisible]);

  // Header action buttons
  const headerActions = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={isMobile ? { width: '100%' } : undefined}
      contentContainerStyle={[styles.actionButtonsRow, isMobile && styles.actionButtonsRowMobile]}
    >
      <Pressable
        style={[styles.iconButton, isMobile && styles.iconButtonMobile, { borderColor: theme.colors.border }]}
        onPress={() => loadReportData()}
      >
        <RefreshCw size={isMobile ? 12 : 14} color={theme.colors.textSecondary} />
      </Pressable>

      <Pressable
        style={[styles.outlineActionBtn, isMobile && styles.outlineActionBtnMobile, { borderColor: theme.colors.border, opacity: isExporting ? 0.6 : 1 }]}
        onPress={() => handleExportAction('pdf')}
        disabled={isExporting}
      >
        {isExporting ? <ActivityIndicator size={12} color="#EF4444" /> : <FileText size={isMobile ? 12 : 14} color="#EF4444" />}
        <Text style={[styles.outlineActionText, isMobile && styles.outlineActionTextMobile, { color: theme.colors.text }]}>PDF</Text>
      </Pressable>

      <Pressable
        style={[styles.outlineActionBtn, isMobile && styles.outlineActionBtnMobile, { borderColor: theme.colors.border, opacity: isExporting ? 0.6 : 1 }]}
        onPress={() => handleExportAction('excel')}
        disabled={isExporting}
      >
        {isExporting ? <ActivityIndicator size={12} color="#10B981" /> : <FileSpreadsheet size={isMobile ? 12 : 14} color="#10B981" />}
        <Text style={[styles.outlineActionText, isMobile && styles.outlineActionTextMobile, { color: theme.colors.text }]}>Excel</Text>
      </Pressable>

      <Pressable
        style={[styles.outlineActionBtn, isMobile && styles.outlineActionBtnMobile, { borderColor: '#16A34A', backgroundColor: '#DCFCE720', opacity: isExporting ? 0.6 : 1 }]}
        onPress={() => handleExportAction('whatsapp')}
        disabled={isExporting}
      >
        {isExporting ? <ActivityIndicator size={12} color="#16A34A" /> : <MessageCircle size={isMobile ? 12 : 14} color="#16A34A" />}
        <Text style={[styles.outlineActionText, isMobile && styles.outlineActionTextMobile, { color: '#16A34A' }]}>WhatsApp</Text>
      </Pressable>

      <Pressable
        style={[styles.primaryActionBtn, isMobile && styles.primaryActionBtnMobile, { backgroundColor: '#2563EB', opacity: isExporting ? 0.6 : 1 }]}
        onPress={() => handleExportAction('print')}
        disabled={isExporting}
      >
        {isExporting ? <ActivityIndicator size={12} color="#FFF" /> : <Printer size={isMobile ? 12 : 14} color="#FFF" />}
        <Text style={[styles.primaryActionText, isMobile && styles.primaryActionTextMobile]}>Print</Text>
      </Pressable>
    </ScrollView>
  );

  // Date Range filter control
  const dateFilters = (
    <DateFilterBar
      currentRange={dateRange}
      onChangeRange={(newRange) => {
        setDateRange(newRange);
        setPage(1);
      }}
    />
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      
      {/* 1. Top Report Category / Tabs Scrollbar */}
      <View style={[styles.topTabsBar, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.divider }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.topTabsContent, isMobile && styles.topTabsContentMobile]}>
          {REPORT_TABS.map((tab) => {
            const isSelected = activeReportId === tab.id;
            const TabIcon = tab.icon;

            return (
              <Pressable
                key={tab.id}
                style={[
                  styles.tabChip,
                  isMobile && styles.tabChipMobile,
                  isSelected && {
                    backgroundColor: '#FFF4EC',
                    borderColor: '#F89344',
                  }
                ]}
                onPress={() => handleSelectTab(tab.id)}
              >
                <TabIcon
                  size={isMobile ? 13 : 15}
                  color={isSelected ? '#F89344' : theme.colors.textSecondary}
                />
                <Text
                  style={[
                    styles.tabChipText,
                    isMobile && styles.tabChipTextMobile,
                    { color: isSelected ? '#F89344' : theme.colors.textSecondary },
                    isSelected && styles.tabChipTextActive,
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Date Range Filter Bar (Visible for ALL Report Modules) */}
      <View style={[styles.globalDateBar, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.divider }]}>
        {dateFilters}
      </View>

      {/* Main Content Area */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.scrollContent, isMobile && styles.scrollContentMobile]} showsVerticalScrollIndicator={false}>
        
        <OfflineNote
          needsServer={stockDay && pastDay(dateRange.endDate) ? 'The stock of a past day' : undefined}
          estimatedLines={(activeReportId === 'profit_loss' || activeReportId === 'annual_report') ? Number((statementData?.summary as any)?.estimatedCostLines || 0) : 0}
        />

        {/* 2. Contextual KPI Cards Bar (Reduced height up to 50%) */}
        {reportKPIs.length > 0 &&
          activeReportId !== 'profit_loss' &&
          activeReportId !== 'annual_report' &&
          activeReportId !== 'customer_wise' &&
          activeReportId !== 'supplier_wise' && (
          <View style={[styles.kpiGrid, isMobile && styles.kpiGridMobile]}>
            {reportKPIs.map((kpi, idx) => {
              const IconComp = kpi.icon;
              return (
                <View
                  key={idx}
                  style={[
                    styles.kpiCard,
                    isMobile && styles.kpiCardMobile,
                    { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }
                  ]}
                >
                  <View style={[styles.kpiIconBox, isMobile && styles.kpiIconBoxMobile, { backgroundColor: kpi.bg }]}>
                    <IconComp size={isMobile ? 12 : 14} color={kpi.color} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.kpiLabel, isMobile && styles.kpiLabelMobile, { color: theme.colors.textSecondary }]} numberOfLines={1}>{kpi.title}</Text>
                    <Text style={[styles.kpiValue, isMobile && styles.kpiValueMobile, { color: theme.colors.text }]} numberOfLines={1}>{kpi.value}</Text>
                    <Text style={[styles.kpiSub, isMobile && styles.kpiSubMobile, { color: theme.colors.textSecondary }]} numberOfLines={1}>{kpi.sub}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* 3. Conditional Screen Views */}
        {activeReportId === 'customer_wise' ? (
          <CustomerWiseReportView
            filters={{
              startDate: dateRange.startDate,
              endDate: dateRange.endDate,
              customerId: selectedCustomerId ? String(selectedCustomerId) : undefined,
              search: searchQuery,
            }}
            dateRangeLabel={dateRangeLabel}
            dateRange={dateRange}
            onChangeDateRange={(newRange) => {
              setDateRange(newRange);
              setPage(1);
            }}
            selectedCustomerId={selectedCustomerId}
            onSelectCustomer={setSelectedCustomerId}
            onOpenExport={() => setIsExportModalVisible(true)}
          />
        ) : activeReportId === 'supplier_wise' ? (
          <SupplierWiseReportView
            filters={{
              startDate: dateRange.startDate,
              endDate: dateRange.endDate,
              supplierId: selectedSupplierId ? String(selectedSupplierId) : undefined,
              search: searchQuery,
            }}
            dateRangeLabel={dateRangeLabel}
            dateRange={dateRange}
            onChangeDateRange={(newRange) => {
              setDateRange(newRange);
              setPage(1);
            }}
            selectedSupplierId={selectedSupplierId}
            onSelectSupplier={setSelectedSupplierId}
            onOpenExport={() => setIsExportModalVisible(true)}
          />
        ) : activeReportId === 'profit_loss' || activeReportId === 'annual_report' ? (
          !statementData ? (
            <Text style={{ padding: 24, textAlign: 'center', color: theme.colors.textSecondary }}>
              {isLoading ? 'Loading...' : 'Could not be loaded. It needs the server: check the connection and try again.'}
            </Text>
          ) : (
            <View style={{ gap: 12 }}>
              <View style={{ alignItems: 'flex-end' }}>{headerActions}</View>
              {activeReportId === 'profit_loss' ? (
                <ProfitLossView data={statementData} dateRangeLabel={dateRangeLabel} />
              ) : (
                <AnnualReportView data={statementData} dateRangeLabel={`Year ${statementData.summary?.yearLabel ?? statementData.summary?.year}`} />
              )}
            </View>
          )
        ) : (
          <View style={styles.tableWrapper}>
            <AdvancedTable
              title={activeTabConfig.label}
              subtitle={!isMobile ? `${dateRangeLabel} • ${totalItems || filteredData.length} records` : undefined}
              hideSubtitleOnMobile
              headerActions={headerActions}
              columns={tableColumns}
              data={filteredData}
              searchPlaceholder={`Search in ${activeTabConfig.label.toLowerCase()}...`}
              searchValue={searchQuery}
              onSearch={handleSearch}
              debounceSearchMs={400}
              isLoading={isLoading}
              hasCheckbox={false}
              renderMobileCard={renderReportCard}
              page={page}
              rowsPerPage={rowsPerPage}
              totalItems={totalItems}
              totalPages={totalPages}
              onPageChange={(newPage) => setPage(newPage)}
              onRowsPerPageChange={(newRows) => {
                setRowsPerPage(newRows);
                setPage(1);
              }}
            />
          </View>
        )}

      </ScrollView>

      {/* 4. Export & Print Dialog Modal */}
      <ReportExportModal
        visible={isExportModalVisible}
        onClose={() => setIsExportModalVisible(false)}
        reportTitle={activeTabConfig.label}
        totalRecords={exportModalData ? exportModalData.length : totalItems || filteredData.length}
        dateRangeLabel={dateRangeLabel}
        {...printedDates}
        businessName={business?.businessName}
        data={exportModalData || filteredData}
        columns={tableColumns.map((c) => ({ key: c.key, title: c.title }))}
        summary={summaryData}
      />

    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topTabsBar: {
    borderBottomWidth: 1,
  },
  topTabsContent: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    flexDirection: 'row',
  },
  topTabsContentMobile: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
  },
  tabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'transparent',
    gap: 8,
  },
  tabChipMobile: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    gap: 5,
  },
  tabChipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  tabChipTextMobile: {
    fontSize: 11.5,
  },
  tabChipTextActive: {
    fontWeight: '700',
  },
  globalDateBar: {
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  scrollContent: {
    padding: 12,
    gap: 10,
  },
  scrollContentMobile: {
    padding: 6,
    gap: 8,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiGridMobile: {
    gap: 6,
  },
  kpiCard: {
    flex: 1,
    minWidth: 150,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 7,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  kpiCardMobile: {
    minWidth: '47%',
    paddingVertical: 5,
    paddingHorizontal: 7,
    borderRadius: 6,
    gap: 6,
  },
  kpiIconBox: {
    width: 26,
    height: 26,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  kpiIconBoxMobile: {
    width: 22,
    height: 22,
    borderRadius: 5,
  },
  kpiLabel: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  kpiLabelMobile: {
    fontSize: 9.5,
  },
  kpiValue: {
    fontSize: 13.5,
    fontWeight: '700',
    marginTop: 0,
  },
  kpiValueMobile: {
    fontSize: 12,
    marginTop: 0,
  },
  kpiSub: {
    fontSize: 9.5,
    marginTop: 0,
  },
  kpiSubMobile: {
    fontSize: 8.5,
    marginTop: 0,
  },
  tableWrapper: {
    flex: 1,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionButtonsRowMobile: {
    gap: 6,
    flexWrap: 'nowrap',
    paddingVertical: 2,
  },
  iconButton: {
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconButtonMobile: {
    padding: 6,
    borderRadius: 6,
  },
  outlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    gap: 6,
  },
  outlineActionBtnMobile: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    gap: 4,
  },
  outlineActionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  outlineActionTextMobile: {
    fontSize: 11.5,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  primaryActionBtnMobile: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    gap: 4,
  },
  primaryActionText: {
    color: '#FFF',
    fontSize: 13,
    fontWeight: '600',
  },
  primaryActionTextMobile: {
    fontSize: 11.5,
  },
  dateChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterGroupLabel: {
    fontSize: 11,
    fontWeight: '700',
    marginRight: 4,
    letterSpacing: 0.5,
  },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: 'flex-start',
    gap: 6,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  mobileCard: {
    borderRadius: 6,
    borderWidth: 1,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  cardTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  cardSubtitle: {
    fontSize: 10.5,
    marginTop: 1,
  },
  cardAmount: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  cardBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 4,
    marginTop: 4,
  },
});
