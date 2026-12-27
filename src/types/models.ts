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
  status?: string;
}

export interface Supplier extends BaseEntity {
  backendId?: number;
  name: string;
  contactName?: string;
  email?: string;
  phone?: string;
  address?: string;
  status?: string;
  outstandingBalance?: number;
}

export type PaymentMethod = 'cash' | 'card' | 'upi' | 'other' | 'split';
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
  clientRequestId?: string;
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
  paymentMethod?: string;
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
  status: 'Sent' | 'Ordered' | 'Pending' | 'Expired' | 'Accepted';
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
  status?: string;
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





