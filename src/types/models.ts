export interface BaseEntity {
  id: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  syncStatus?: 'synced' | 'pending_insert' | 'pending_update' | 'pending_delete';
}

export interface Permission {
  id: number;
  action: string;
  description?: string;
  module?: string;
}

export interface RolePermissionItem {
  id: number;
  roleId: number;
  permissionId: number;
  permission?: Permission;
}

export interface Role extends BaseEntity {
  name: string;
  description?: string;
  status?: string;
  permissions?: (RolePermissionItem | Permission | string)[];
  permissionCount?: number;
  userCount?: number;
}

export interface User extends BaseEntity {
  username: string;
  email?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  role?: string;
  roleId?: number;
  branchId?: number | null;
  branch?: { id: number; name: string } | null;
  companyId?: number;
  phone?: string;
  isActive?: boolean;
  roleData?: Role;
  permissions?: string[];
}

export interface Category extends BaseEntity {
  name: string;
  description?: string;
  parentId?: number;
  /** Backend primary key. Local id can be temporary while offline. */
  backendId?: number;
}

export interface SubCategory extends BaseEntity {
  name: string;
  description?: string;
  categoryId: number;
  status?: 'active' | 'inactive';
  backendId?: number;
}

export interface Unit extends BaseEntity {
  name: string;
  shortName: string;
  backendId?: number;
}

export interface Brand extends BaseEntity {
  name: string;
  description?: string;
  status?: string;
  backendId?: number;
}

export interface SubUnit extends BaseEntity {
  name: string;
  parentUnitId?: number;
  multiplier?: number;
  status?: string;
  backendId?: number;
}

export interface Product extends BaseEntity {
  name: string;
  productCode?: string;
  sku: string;
  barcode?: string;
  hsn?: string;
  gst?: number;
  /** The prices already contain the GST: bills must not add it */
  isPriceInclusive?: boolean;
  description?: string;
  price: number;
  cost: number;
  purchasePrice?: number;
  /** What the stock cost on average; the stock value uses it */
  averageCost?: number;
  wholesalePrice?: number;
  retailPrice?: number;
  mrp?: number;
  categoryId?: number;
  subCategoryId?: number;
  brandId?: number;
  categoryName?: string;
  brandName?: string;
  category?: { id?: number; name?: string };
  brand?: { id?: number; name?: string };
  unitId?: number;
  baseUnitId?: number;
  baseUnit?: { id?: number; name?: string; shortName?: string };
  baseUnitName?: string;
  subUnit?: { id?: number; name?: string };
  subUnitName?: string;
  subunitId?: number;
  subUnitId?: number | string;
  conversionRate?: number;
  openingStock?: number;
  stockQuantity: number;
  lowStockThreshold?: number;
  backendId?: number;
}

export interface Customer extends BaseEntity {
  backendId?: number;
  name: string;
  email?: string;
  phone?: string;
  address?: string;
  taxId?: string;
  gstin?: string;
  outstandingBalance?: number;
  /** Before the first entry: plus = owes us, minus = advance */
  openingBalance?: number;
  /** The user changed it in this edit; only then it is sent */
  openingChanged?: boolean;
  status?: string;
}

export interface Supplier extends BaseEntity {
  backendId?: number;
  name: string;
  contactName?: string;
  email?: string;
  phone?: string;
  address?: string;
  gstin?: string;
  status?: string;
  outstandingBalance?: number;
  /** Before the first entry: plus = we owe, minus = advance */
  openingBalance?: number;
  /** The user changed it in this edit; only then it is sent */
  openingChanged?: boolean;
}

export type PaymentMethod = 'cash' | 'card' | 'upi' | 'bank' | 'cheque' | 'other' | 'split';
export type PaymentType = 'receive' | 'pay';

export interface Payment extends BaseEntity {
  backendId?: number;
  amount: number;
  method: PaymentMethod;
  type: PaymentType;
  reference?: string;
  notes?: string;
  customerId?: number;
  supplierId?: number;
  /** Purchase bill it was made with; a supplier uses the same number again next year */
  purchaseId?: number;
  /** When the money was paid; `createdAt` is when it was entered */
  paidAt?: string;
}

export interface Setting {
  key: string;
  value: string;
  updatedAt: string;
}

export interface PurchaseItem {
  id?: number;
  purchaseId?: number;
  productId: number;
  productName?: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  gst: number;
  taxAmount: number;
  unitCost?: number;
  unit?: string;
  unitType?: string;
  baseUnitName?: string;
  conversionRate?: number;
  total: number;
  createdAt?: string;
  updatedAt?: string;
  syncStatus?: 'synced' | 'pending_insert' | 'pending_update' | 'pending_delete';
}

export interface Purchase extends BaseEntity {
  invoiceNumber: string;
  reference?: string;
  supplierId: number;
  supplierName?: string;
  date: string;
  subtotal: number;
  discount: number;
  orderTax: number;
  shipping: number;
  gst: number;
  total: number;
  paid: number;
  due: number;
  status: 'Received' | 'Pending' | 'Ordered';
  paymentStatus: 'Paid' | 'Unpaid' | 'Overdue' | 'Partial';
  notes?: string;
  previousDue?: number;
  advancePayment?: number;
  showPreviousBalance?: boolean;
  /** Cash taken with the bill itself (an advance or a later receipt is not included). */
  cashReceived?: number;
  balanceAdjustment?: number;
  /** GST of this bill is IGST (party in another state); otherwise CGST + SGST */
  isInterState?: boolean;
  /** Empty = the default warehouse */
  warehouseId?: number;
  /** Date with the time of the bill, as the server has it */
  billAt?: string;
  clientRequestId?: string;
  /** Purchase order this bill was made from; only sent when the bill is created */
  purchaseOrderId?: number;
  items?: PurchaseItem[];
}

export interface SaleItem {
  id?: number;
  saleId?: number;
  productId: number;
  productName?: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  gst: number;
  taxAmount: number;
  unitCost?: number;
  /** Cost of the goods of this line; estimated for old lines and for bills not on the server yet */
  costAmount?: number;
  costEstimated?: boolean;
  hsn?: string;
  unit?: string;
  unitType?: string;
  baseUnitName?: string;
  conversionRate?: number;
  brand?: string;
  brandName?: string;
  subUnit?: string;
  subUnitName?: string;
  total: number;
  createdAt?: string;
  updatedAt?: string;
  syncStatus?: 'synced' | 'pending_insert' | 'pending_update' | 'pending_delete';
}

export interface Sale extends BaseEntity {
  invoiceNumber: string;
  reference?: string;
  customerId?: number;
  customer?: Customer;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerGstin?: string;
  supplierId?: number;
  supplierName?: string;
  date: string;
  subtotal: number;
  discount: number;
  orderTax: number;
  shipping: number;
  gst: number;
  total: number;
  paid: number;
  due: number;
  status: 'Completed' | 'Pending' | 'Ordered';
  paymentStatus: 'Paid' | 'Unpaid' | 'Overdue' | 'Partial';
  biller?: string;
  notes?: string;
  previousDue?: number;
  advancePayment?: number;
  showPreviousBalance?: boolean;
  /** Cash taken with the bill itself (an advance or a later receipt is not included). */
  cashReceived?: number;
  balanceAdjustment?: number;
  /** GST of this bill is IGST (party in another state); otherwise CGST + SGST */
  isInterState?: boolean;
  /** Empty = the default warehouse */
  warehouseId?: number;
  /** Date with the time of the bill, as the server has it */
  billAt?: string;
  paymentMethod?: string;
  /** Quotation this bill was made from; only sent when the bill is created */
  quotationId?: number;
  items?: SaleItem[];
}

export interface SaleReturnItem {
  id?: number;
  saleReturnId?: number;
  productId: number;
  productUnitId?: number;
  productName?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  taxAmount?: number;
  unit?: string;
  unitType?: string;
  conversionRate?: number;
  total: number;
  createdAt?: string;
  updatedAt?: string;
  syncStatus?: 'synced' | 'pending_insert' | 'pending_update' | 'pending_delete';
}

export interface SaleReturn extends BaseEntity {
  saleId?: number;
  saleInvoiceNumber?: string;
  returnNumber: string;
  /** Money handed back in cash with this return (the rest stays as credit) */
  refundAmount?: number;
  reference?: string;
  customerId?: number;
  customerName?: string;
  date: string;
  subtotal?: number;
  taxTotal?: number;
  discountTotal?: number;
  totalAmount: number;
  status: 'Received' | 'Pending';
  reason?: string;
  items?: SaleReturnItem[];
}

export interface PurchaseReturnItem {
  id?: number;
  purchaseReturnId?: number;
  productId: number;
  productName?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  taxAmount?: number;
  unit?: string;
  unitType?: string;
  conversionRate?: number;
  total: number;
  createdAt?: string;
  updatedAt?: string;
  syncStatus?: 'synced' | 'pending_insert' | 'pending_update' | 'pending_delete';
}

export interface PurchaseReturn extends BaseEntity {
  purchaseId?: number;
  returnNumber: string;
  /** Money handed back in cash with this return (the rest stays as credit) */
  refundAmount?: number;
  reference?: string;
  supplierId?: number;
  supplierName?: string;
  date: string;
  subtotal?: number;
  taxTotal?: number;
  discountTotal?: number;
  totalAmount: number;
  status: 'Received' | 'Pending';
  reason?: string;
  items?: PurchaseReturnItem[];
}

export interface QuotationItem {
  id?: number;
  quotationId?: number;
  productId: number;
  productName?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  taxAmount?: number;
  unit?: string;
  unitType?: string;
  conversionRate?: number;
  total: number;
  createdAt?: string;
  updatedAt?: string;
  syncStatus?: 'synced' | 'pending_insert' | 'pending_update' | 'pending_delete';
}

export interface Quotation extends BaseEntity {
  quotationNumber: string;
  customerId: number;
  customerName?: string;
  date: string;
  expiryDate?: string;
  subtotal: number;
  discount: number;
  taxTotal: number;
  shipping: number;
  grandTotal: number;
  status: 'Sent' | 'Ordered' | 'Pending' | 'Expired' | 'Accepted' | 'Converted';
  /** Bill made from it */
  saleId?: number;
  notes?: string;
  items?: QuotationItem[];
}

export interface PurchaseOrderItem {
  id?: number;
  purchaseOrderId?: number;
  productId: number;
  productName?: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  taxAmount?: number;
  unit?: string;
  unitType?: string;
  conversionRate?: number;
  total: number;
  createdAt?: string;
  updatedAt?: string;
  syncStatus?: 'synced' | 'pending_insert' | 'pending_update' | 'pending_delete';
}

export interface PurchaseOrder extends BaseEntity {
  orderNumber: string;
  supplierId: number;
  supplierName?: string;
  orderDate: string;
  expectedDate?: string;
  subtotal: number;
  discount: number;
  taxTotal: number;
  shipping: number;
  grandTotal: number;
  status: 'Ordered' | 'Pending' | 'Received' | 'Cancelled';
  /** Purchase bill made from it */
  purchaseId?: number;
  notes?: string;
  items?: PurchaseOrderItem[];
}

export interface ExpenseCategory extends BaseEntity {
  name: string;
  description?: string;
  status?: string;
  backendId?: number;
}

export interface Expense extends BaseEntity {
  category: string;
  amount: number;
  date: string;
  description?: string;
  reference?: string;
  /** cash, upi, card, bank ... decides which account the money leaves or enters */
  paymentMethod?: string;
  userName?: string;
  /** Salary slip this expense was made from; it changes only with the slip */
  payrollId?: number;
  branchId?: number;
  userId?: number;
  status?: string;
  backendId?: number;
}

export interface IncomeCategory extends BaseEntity {
  name: string;
  description?: string;
  status?: string;
  backendId?: number;
}

export interface Income extends BaseEntity {
  category: string;
  amount: number;
  date: string;
  description?: string;
  reference?: string;
  /** cash, upi, card, bank ... decides which account the money leaves or enters */
  paymentMethod?: string;
  userName?: string;
  branchId?: number;
  userId?: number;
  status?: string;
  backendId?: number;
}

export interface BankAccount extends BaseEntity {
  accountName: string;
  accountNumber?: string;
  bankName?: string;
  branchName?: string;
  ifscCode?: string;
  accountType?: 'BANK' | 'CASH';
  openingBalance?: number;
  currentBalance?: number;
  /** Balance the owner typed in, and when: from then on sales and purchases move this account */
  linkStartAt?: string | null;
  linkStartBalance?: number | null;
  /** Sent once to set today's balance */
  realBalance?: number;
  status?: string;
  backendId?: number;
}

export interface Branch extends BaseEntity {
  name: string;
  code?: string;
  address?: string;
  phone?: string;
  backendId?: number;
}

export interface Warehouse extends BaseEntity {
  name: string;
  code?: string;
  address?: string;
  branchId?: number;
  branchName?: string;
  /** Used when a document names no warehouse */
  isDefault?: boolean;
  backendId?: number;
}

export interface TaxRate extends BaseEntity {
  name: string;
  rate: number;
  status: 'ACTIVE' | 'INACTIVE';
  productCount?: number;
  backendId?: number;
}

export interface StockTransferItem {
  productId: number;
  productName: string;
  quantity: number;
  unitType: 'base' | 'sub';
  unit?: string;
  /** Quantity in the base unit */
  baseQuantity: number;
}

export interface StockTransfer extends BaseEntity {
  fromWarehouseId: number;
  toWarehouseId: number;
  fromWarehouseName?: string;
  toWarehouseName?: string;
  transferDate: string;
  notes?: string;
  items: StockTransferItem[];
  backendId?: number;
}

export interface MoneyTransfer extends BaseEntity {
  fromAccountId: number;
  toAccountId: number;
  fromAccountName?: string;
  toAccountName?: string;
  amount: number;
  transferDate: string;
  reference?: string;
  description?: string;
  status?: string;
  backendId?: number;
}

export interface Department extends BaseEntity {
  name: string;
  code: string;
  description?: string;
  managerName?: string;
  status: 'ACTIVE' | 'INACTIVE';
  backendId?: number;
}

export interface Designation extends BaseEntity {
  name: string;
  code: string;
  departmentId?: number;
  departmentName?: string;
  description?: string;
  status: 'ACTIVE' | 'INACTIVE';
  backendId?: number;
}

export interface Shift extends BaseEntity {
  name: string;
  code: string;
  startTime: string;
  endTime: string;
  lateToleranceMinutes?: number;
  breakDurationMinutes?: number;
  status: 'ACTIVE' | 'INACTIVE';
  backendId?: number;
}

export interface Employee extends BaseEntity {
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  departmentId?: number;
  departmentName?: string;
  designationId?: number;
  designationName?: string;
  shiftId?: number;
  shiftName?: string;
  joiningDate: string;
  salary: number;
  employmentType: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT';
  status: 'ACTIVE' | 'INACTIVE' | 'ON_LEAVE';
  address?: string;
  emergencyContact?: string;
  backendId?: number;
}

export interface Attendance extends BaseEntity {
  employeeId: number;
  employeeName: string;
  departmentName?: string;
  date: string;
  clockIn?: string;
  clockOut?: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'HALF_DAY' | 'ON_LEAVE';
  totalHours?: number;
  notes?: string;
  backendId?: number;
}

export interface LeaveType extends BaseEntity {
  name: string;
  daysAllowed: number;
  description?: string;
  status: 'ACTIVE' | 'INACTIVE';
  backendId?: number;
}

export interface LeaveRequest extends BaseEntity {
  employeeId: number;
  employeeName: string;
  departmentName?: string;
  leaveTypeId: number;
  leaveTypeName: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  approvedBy?: string;
  appliedAt?: string;
  backendId?: number;
}

export interface Holiday extends BaseEntity {
  name: string;
  date: string;
  dayOfWeek?: string;
  type: 'PUBLIC' | 'COMPANY' | 'OPTIONAL';
  description?: string;
  status: 'ACTIVE' | 'INACTIVE';
  backendId?: number;
}

export interface Payroll extends BaseEntity {
  employeeId: number;
  employeeName: string;
  departmentName?: string;
  designationName?: string;
  month: string;
  year: number;
  basicSalary: number;
  allowances: number;
  deductions: number;
  netSalary: number;
  paymentDate?: string;
  paymentMethod?: string;
  status: 'PAID' | 'GENERATED' | 'PENDING';
  notes?: string;
  backendId?: number;
}





