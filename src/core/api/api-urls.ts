export const API_ENDPOINTS = {
  AUTH: {
    LOGIN: '/auth/login',
    REFRESH: '/auth/refresh',
    PERMISSIONS: '/auth/permissions',
    ME: '/auth/me',
  },
  BRANDS: {
    BASE: '/brands',
    BY_ID: (id: string | number) => `/brands/${id}`,
  },
  CATEGORIES: {
    BASE: '/categories',
    BY_ID: (id: string | number) => `/categories/${id}`,
  },
  CUSTOMERS: {
    BASE: '/customers',
    BY_ID: (id: string | number) => `/customers/${id}`,
  },
  PRODUCTS: {
    BASE: '/products',
    BY_ID: (id: string | number) => `/products/${id}`,
    BULK_IMPORT: '/products/bulk-import',
  },
  SETTINGS: {
    BASE: '/settings',
    BY_KEY: (key: string) => `/settings/${key}`,
    YEAR_LOCK: '/settings/year-lock',
    YEAR_END: (year: number) => `/settings/year-end/${year}`,
    BACKUP: '/settings/year-end-backup',
  },
  SUBCATEGORIES: {
    BASE: '/subcategories',
    BY_ID: (id: string | number) => `/subcategories/${id}`,
  },
  SUBUNITS: {
    BASE: '/sub-units',
    BY_ID: (id: string | number) => `/sub-units/${id}`,
  },
  SUPPLIERS: {
    BASE: '/suppliers',
    BY_ID: (id: string | number) => `/suppliers/${id}`,
  },
  UNITS: {
    BASE: '/units',
    BY_ID: (id: string | number) => `/units/${id}`,
  },
  SALES: {
    BASE: '/sales',
    BY_ID: (id: string | number) => `/sales/${id}`,
  },
  PURCHASES: {
    BASE: '/purchases',
    BY_ID: (id: string | number) => `/purchases/${id}`,
  },
  QUOTATIONS: {
    BASE: '/quotations',
    BY_ID: (id: string | number) => `/quotations/${id}`,
  },
  PURCHASE_ORDERS: {
    BASE: '/purchase-orders',
    BY_ID: (id: string | number) => `/purchase-orders/${id}`,
  },
  SALES_RETURNS: {
    BASE: '/sale-returns',
    BY_ID: (id: string | number) => `/sale-returns/${id}`,
  },
  PURCHASE_RETURNS: {
    BASE: '/purchase-returns',
    BY_ID: (id: string | number) => `/purchase-returns/${id}`,
  },
  USERS: {
    BASE: '/users',
    BY_ID: (id: string | number) => `/users/${id}`,
    STATUS: (id: string | number) => `/users/${id}/status`,
  },
  ROLES: {
    BASE: '/roles',
    BY_ID: (id: string | number) => `/roles/${id}`,
  },
  PERMISSIONS: {
    BASE: '/permissions',
    MODULES: '/permissions/modules',
  },
  PAYMENTS: {
    BASE: '/payments',
    BY_ID: (id: string | number) => `/payments/${id}`,
  },
  INVENTORY: {
    BASE: '/inventory',
    STOCKS: '/inventory/stocks',
    SUMMARY: '/inventory/summary',
    ADD_STOCK: '/inventory/add-stock',
    ADJUST_STOCK: '/inventory/adjust-stock',
    TRANSACTIONS: '/inventory/transactions',
  },
  BRANCHES: {
    BASE: '/branches',
    BY_ID: (id: string | number) => `/branches/${id}`,
  },
  WAREHOUSES: {
    BASE: '/warehouses',
    BY_ID: (id: string | number) => `/warehouses/${id}`,
  },
  DEVICES: {
    REGISTER: '/devices/register',
  },
  STOCK_TRANSFERS: {
    BASE: '/stock-transfers',
    BY_ID: (id: string | number) => `/stock-transfers/${id}`,
  },
  TAX_RATES: {
    BASE: '/tax-rates',
    BY_ID: (id: string | number) => `/tax-rates/${id}`,
  },
  DASHBOARD: {
    METRICS: '/dashboard/metrics',
  },
  EXPENSES: {
    BASE: '/expenses',
    BY_ID: (id: string | number) => `/expenses/${id}`,
    CATEGORIES: '/expenses/categories',
    CATEGORY_BY_ID: (id: string | number) => `/expenses/categories/${id}`,
  },
  INCOMES: {
    BASE: '/incomes',
    BY_ID: (id: string | number) => `/incomes/${id}`,
    CATEGORIES: '/incomes/categories',
    CATEGORY_BY_ID: (id: string | number) => `/incomes/categories/${id}`,
  },
  BANKING: {
    ACCOUNTS: '/banking/accounts',
    ACCOUNT_BY_ID: (id: string | number) => `/banking/accounts/${id}`,
    STATEMENT: (id: string | number) => `/banking/accounts/${id}/statement`,
    TRANSFERS: '/banking/transfers',
    TRANSFER_BY_ID: (id: string | number) => `/banking/transfers/${id}`,
  },
  ACCOUNTING_REPORTS: {
    BALANCE_SHEET: '/reports/balance-sheet',
    TRIAL_BALANCE: '/reports/trial-balance',
    CASH_FLOW: '/reports/cash-flow',
  },
  HRM: {
    DEPARTMENTS: '/departments',
    DEPARTMENT_BY_ID: (id: string | number) => `/departments/${id}`,
    DESIGNATIONS: '/designations',
    DESIGNATION_BY_ID: (id: string | number) => `/designations/${id}`,
    SHIFTS: '/shifts',
    SHIFT_BY_ID: (id: string | number) => `/shifts/${id}`,
    EMPLOYEES: '/employees',
    EMPLOYEE_BY_ID: (id: string | number) => `/employees/${id}`,
    ATTENDANCE: '/attendance',
    ATTENDANCE_BY_ID: (id: string | number) => `/attendance/${id}`,
    LEAVES: '/leaves',
    LEAVE_BY_ID: (id: string | number) => `/leaves/${id}`,
    LEAVE_TYPES: '/leaves/types',
    LEAVE_TYPE_BY_ID: (id: string | number) => `/leaves/types/${id}`,
    HOLIDAYS: '/holidays',
    HOLIDAY_BY_ID: (id: string | number) => `/holidays/${id}`,
    PAYROLLS: '/payrolls',
    PAYROLL_BY_ID: (id: string | number) => `/payrolls/${id}`,
    PAYROLL_PAY: (id: string | number) => `/payrolls/${id}/pay`,
  },
  BARCODE: {
    PRESETS: '/barcode/presets',
    PREVIEW_DATA: '/barcode/preview-data',
    GENERATE_UNIQUE: '/barcode/generate-unique',
    ASSIGN: (id: string | number) => `/barcode/assign/${id}`,
  },
};
