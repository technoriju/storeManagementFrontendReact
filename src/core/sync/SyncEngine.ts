import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncStore } from './useSyncStore';
import { outboxRepo, tombstoneRepo, OutboxItem } from './outbox';
import { db } from '../database/db';
import { useAuthStore } from '../auth/auth.store';
import { hasPermission } from '../auth/usePermissions';
import { Alert, AppState, AppStateStatus } from 'react-native';
import { categoryRepository } from '../repositories/CategoryRepository';
import { subCategoryRepository } from '../repositories/SubCategoryRepository';
import { brandRepository } from '../repositories/BrandRepository';
import { unitRepository } from '../repositories/UnitRepository';
import { subUnitRepository } from '../repositories/SubUnitRepository';
import { customerRepository } from '../repositories/CustomerRepository';
import { supplierRepository } from '../repositories/SupplierRepository';
import { productRepository } from '../repositories/ProductRepository';
import { saleRepository } from '../repositories/SaleRepository';
import { purchaseRepository } from '../repositories/PurchaseRepository';
import { purchaseReturnRepository } from '../repositories/PurchaseReturnRepository';
import { saleReturnRepository } from '../repositories/SaleReturnRepository';
import { purchaseOrderRepository } from '../repositories/PurchaseOrderRepository';
import { quotationRepository } from '../repositories/QuotationRepository';
import { paymentRepository } from '../repositories/PaymentRepository';
import { expenseRepository } from '../repositories/ExpenseRepository';
import { expenseCategoryRepository } from '../repositories/ExpenseCategoryRepository';
import { incomeRepository } from '../repositories/IncomeRepository';
import { incomeCategoryRepository } from '../repositories/IncomeCategoryRepository';
import { bankAccountRepository } from '../repositories/BankAccountRepository';
import { moneyTransferRepository } from '../repositories/MoneyTransferRepository';
import { stockRepository } from '../repositories/StockRepository';
import { departmentRepository } from '../repositories/DepartmentRepository';
import { designationRepository } from '../repositories/DesignationRepository';
import { shiftRepository } from '../repositories/ShiftRepository';
import { employeeRepository } from '../repositories/EmployeeRepository';
import { attendanceRepository } from '../repositories/AttendanceRepository';
import { leaveRepository, leaveTypeRepository } from '../repositories/LeaveRepository';
import { holidayRepository } from '../repositories/HolidayRepository';
import { payrollRepository } from '../repositories/PayrollRepository';
import { branchRepository } from '../repositories/BranchRepository';
import { warehouseRepository } from '../repositories/WarehouseRepository';
import { taxRateRepository } from '../repositories/TaxRateRepository';
import { stockTransferRepository } from '../repositories/StockTransferRepository';
import { settingRepository } from '../repositories/SettingRepository';

const OUTBOX_REPOSITORIES: Record<string, { syncOutboxItem: (item: OutboxItem) => Promise<void> }> = {
  departments: departmentRepository,
  designations: designationRepository,
  shifts: shiftRepository,
  employees: employeeRepository,
  attendances: attendanceRepository,
  leave_types: leaveTypeRepository,
  leaves: leaveRepository,
  holidays: holidayRepository,
  payrolls: payrollRepository,
  quotations: quotationRepository,
  purchase_orders: purchaseOrderRepository,
  branches: branchRepository,
  warehouses: warehouseRepository,
  tax_rates: taxRateRepository,
  stock_transfers: stockTransferRepository,
  settings: settingRepository,
};

const REPOSITORIES: Record<string, { delete: (id: number) => Promise<void>; fetchFromApi?: () => Promise<unknown> }> = {
  ...(OUTBOX_REPOSITORIES as any),
  categories: categoryRepository,
  sub_categories: subCategoryRepository,
  brands: brandRepository,
  units: unitRepository,
  sub_units: subUnitRepository,
  customers: customerRepository,
  suppliers: supplierRepository,
  products: productRepository,
  sales: saleRepository,
  purchases: purchaseRepository,
  purchase_returns: purchaseReturnRepository,
  sale_returns: saleReturnRepository,
  payments: paymentRepository,
  expenses: expenseRepository,
  expense_categories: expenseCategoryRepository,
  incomes: incomeRepository,
  income_categories: incomeCategoryRepository,
  bank_accounts: bankAccountRepository,
  money_transfers: moneyTransferRepository,
};

class SyncEngine {
  private isSyncing = false;
  private syncAgain = false;
  private hadRefusal = false;
  private isOnline = false;
  private appStateSubscription: any;
  private netInfoSubscription: any;
  private syncInterval: any;
  private ready: Promise<void> = Promise.resolve();

  init() {
    this.ready = productRepository.releaseInventedChoices().catch((e) => console.error('[Sync] Check of unsent products failed:', e));

    // Anything still IN_FLIGHT was interrupted (app killed mid-sync): send it again (audit MOB-03)
    outboxRepo.resetInFlight().catch(() => {});

    NetInfo.fetch().then((state) => {
      this.handleConnectivityChange(state);
    });

    this.netInfoSubscription = NetInfo.addEventListener(this.handleConnectivityChange.bind(this));
    this.appStateSubscription = AppState.addEventListener('change', this.handleAppStateChange.bind(this));

    this.syncInterval = setInterval(async () => {
      if (this.isOnline) {
        const count = await outboxRepo.getPendingCount();
        if (count > 0) this.syncNow();
      }
    }, 30000);
    
    this.updatePendingCount();
  }

  destroy() {
    if (this.netInfoSubscription) this.netInfoSubscription();
    if (this.appStateSubscription) this.appStateSubscription.remove();
    if (this.syncInterval) clearInterval(this.syncInterval);
  }

  private async handleConnectivityChange(state: NetInfoState) {
    this.isOnline = !!state.isConnected && !!state.isInternetReachable;
    
    if (this.isOnline) {
      await this.updatePendingCount();
      const count = await outboxRepo.getPendingCount();
      if (count > 0) {
        await this.syncNow();
      }
    } else {
      useSyncStore.getState().setStatus('offline');
    }
  }

  private async handleAppStateChange(nextAppState: AppStateStatus) {
    if (nextAppState === 'active' && this.isOnline) {
      const count = await outboxRepo.getPendingCount();
      if (count > 0) {
        await this.syncNow();
      }
    }
  }
  
  private async updatePendingCount() {
    const count = await outboxRepo.getPendingCount();
    useSyncStore.getState().setPendingCount(count);
    this.updateSyncStatus();
  }

  async refreshPendingCount() {
    await this.updatePendingCount();
  }

  private async updateSyncStatus() {
    const store = useSyncStore.getState();
    if (!this.isOnline) {
      store.setStatus('offline');
      return;
    }
    const count = await outboxRepo.getPendingCount();
    if (this.isSyncing) {
      store.setStatus('syncing');
    } else if (count > 0) {
      store.setStatus('pending');
    } else {
      store.setStatus('synced');
    }
  }

  async syncNow(options?: { pullServer?: boolean }) {
    if (!this.isOnline) return;
    await this.ready;
    // On the login page: everything waits for the next login
    if (!(await AsyncStorage.getItem('accessToken'))) return;
    if (this.isSyncing) {
      // Something was saved while a sync runs: send it right after, not at the next 30 s check
      this.syncAgain = true;
      return;
    }

    this.isSyncing = true;
    this.syncAgain = false;
    useSyncStore.getState().setStatus('syncing');

    try {
      await this.processOutbox();
      if (options?.pullServer) {
        await this.pullServerChanges();
      }

      useSyncStore.getState().setLastSyncedAt(new Date().toISOString());
      await this.updatePendingCount();
      // Server stock and balances taken over while a record was refused do not contain it
      if (this.hadRefusal && (await outboxRepo.getPendingCount()) === 0) {
        this.hadRefusal = false;
        await Promise.allSettled([
          customerRepository.fetchFromApi(),
          supplierRepository.fetchFromApi(),
          productRepository.fetchFromApi(),
        ]);
      }
    } catch (error) {
      console.error('[Sync] Sync failed:', error);
      useSyncStore.getState().setStatus('failed');
    } finally {
      this.isSyncing = false;
      await this.updateSyncStatus();
    }
    if (this.syncAgain) await this.syncNow();
  }

  private async processOutbox() {
    // Clear stale jobs for deleted local records with non-server IDs.
    await outboxRepo.removeDeletedInvalidIds('categories');
    await outboxRepo.removeDeletedInvalidIds('sub_categories');
    for (const entityType of [
      'brands',
      'units',
      'sub_units',
      'customers',
      'suppliers',
      'products',
      'sales',
      'purchases',
      'purchase_returns',
      'sale_returns',
      'purchase_orders',
      'quotations',
      'payments',
    ]) {
      await outboxRepo.removeDeletedInvalidIds(entityType);
    }
    const pendingItems = await outboxRepo.getPendingItems();
    if (pendingItems.length === 0) return;
    const refused: string[] = [];
    const refusedDeletes: Array<{ item: OutboxItem; message: string }> = [];

    for (const { id } of pendingItems) {
      if (!this.isOnline) break;

      // Read again: sending an earlier item (a new customer) can have changed the ids inside this one
      const item = await outboxRepo.getById(id);
      if (!item || item.status === 'IN_FLIGHT') continue;

      await outboxRepo.updateStatus(item.id, 'IN_FLIGHT');
      try {
        if (item.entityType === 'categories') {
          await categoryRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'sub_categories') {
          await subCategoryRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'brands') {
          await brandRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'units') {
          await unitRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'sub_units') {
          await subUnitRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'customers') {
          await customerRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'suppliers') {
          await supplierRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'products') {
          await productRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'sales') {
          await saleRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'purchases') {
          await purchaseRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'purchase_returns') {
          await purchaseReturnRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'sale_returns') {
          await saleReturnRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'payments') {
          await paymentRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'expenses') {
          await expenseRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'expense_categories') {
          await expenseCategoryRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'incomes') {
          await incomeRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'income_categories') {
          await incomeCategoryRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'bank_accounts') {
          await bankAccountRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'money_transfers') {
          await moneyTransferRepository.syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else if (item.entityType === 'stock_adjustments') {
          await stockRepository.syncOutboxAdjustment(item);
          await outboxRepo.remove(item.id);
        } else if (OUTBOX_REPOSITORIES[item.entityType]) {
          await OUTBOX_REPOSITORIES[item.entityType].syncOutboxItem(item);
          await outboxRepo.remove(item.id);
        } else {
          // Never drop a change silently (audit MOB-04)
          await outboxRepo.markFailed(item.id, `No sync handler for '${item.entityType}'`);
        }
      } catch (err: any) {
        console.warn(`[SyncEngine] Outbox sync error for ${item.entityType} ${item.id}:`, err);
        const status = Number(err?.response?.status || 0);
        const serverMessage = err?.response?.data?.message;
        const message = Array.isArray(serverMessage)
          ? serverMessage.join('; ')
          : String(serverMessage || err?.message || err || 'Unknown error');
        if ((err?.isAxiosError && !err.response) || [401, 408, 429].includes(status)) {
          // The server could not be reached, or the login ran out. That says nothing about the change
          await outboxRepo.updateStatus(item.id, 'PENDING', message);
          break;
        }
        if ([400, 403, 404, 409, 422].includes(status)) {
          // The server refused it: retrying the same request cannot succeed
          await outboxRepo.markFailed(item.id, `HTTP ${status}: ${message}`);
          if (item.operation === 'DELETE') refusedDeletes.push({ item, message });
          else refused.push(message);
        } else {
          await outboxRepo.incrementRetry(item.id, 3, message);
        }
      }
    }
    await this.updatePendingCount();
    if (refusedDeletes.length > 0) {
      // The records still exist on the server: show them again
      for (const { item } of refusedDeletes) await this.discard(item);
      Alert.alert('Not deleted', `Failed: ${refusedDeletes.map((r) => r.message).join('\n')}`);
    }
    if (refused.length > 0) {
      this.hadRefusal = true;
      Alert.alert(
        'Failed: not accepted by the server',
        `${refused.join('\n')}\n\nCorrect the record and save it again, or remove it in Sync Queue.`,
      );
    }
  }

  /**
   * "Remove" in the Sync Queue: the change is given up, so this device goes back to what the server has.
   * A record that never reached the server is taken away here too, with its effect on stock and balances.
   */
  public async discard(item: OutboxItem) {
    const repository = REPOSITORIES[item.entityType];
    if (item.entityType === 'settings') {
      await outboxRepo.remove(item.id);
      await settingRepository.fetchFromApi();
      return;
    }
    if (item.operation === 'CREATE') {
      await repository?.delete(item.entityId);
      await outboxRepo.removeForEntity(item.entityType, item.entityId);
    } else {
      await outboxRepo.remove(item.id);
      if (item.operation === 'DELETE') await tombstoneRepo.remove(item.entityType, item.entityId);
      else if (repository) {
        await db.execute(`UPDATE ${item.entityType} SET syncStatus = 'synced' WHERE id = ?`, [item.entityId]);
      }
    }
    await repository?.fetchFromApi?.();
    // A transfer had already moved the balances on this device
    if (item.entityType === 'money_transfers') await bankAccountRepository.fetchFromApi();
    await this.pullMasters();
  }

  /** What a new bill needs. Loaded after login, so bills can be made offline without opening every list first. */
  public async pullMasters() {
    // Unsent changes first: the server's stock and balances do not contain them yet
    await this.syncNow();
    await Promise.allSettled([
      categoryRepository.fetchFromApi(),
      subCategoryRepository.fetchFromApi(),
      brandRepository.fetchFromApi(),
      unitRepository.fetchFromApi(),
      subUnitRepository.fetchFromApi(),
      customerRepository.fetchFromApi(),
      supplierRepository.fetchFromApi(),
      // Before the products: their stock is kept per warehouse
      warehouseRepository.fetchFromApi().finally(() => productRepository.fetchFromApi()),
      taxRateRepository.fetchFromApi(),
      settingRepository.fetchFromApi(),
    ]);
  }

  /**
   * After login: master data first, then the bills and payments made on other devices, so they can be
   * used offline too. Only what the screens of this user show.
   */
  public async pullServerChanges() {
    const { user, permissions } = useAuthStore.getState();
    const pull = (view: string, repositories: Array<{ fetchFromApi: () => Promise<unknown> }>) =>
      hasPermission(permissions, [view, 'reports:view'], user?.role) ? repositories.map((r) => r.fetchFromApi()) : [];
    try {
      await this.pullMasters();
      await Promise.allSettled([
        ...pull('sales:view', [saleRepository, saleReturnRepository, quotationRepository]),
        ...pull('purchases:view', [purchaseRepository, purchaseReturnRepository, purchaseOrderRepository]),
        ...pull('customers:manage', [paymentRepository]),
        ...pull('stock:view', [stockTransferRepository]),
        ...pull('settings:general', [branchRepository]),
        ...pull('finance:view', [
          expenseRepository,
          expenseCategoryRepository,
          incomeRepository,
          incomeCategoryRepository,
          bankAccountRepository,
          moneyTransferRepository,
        ]),
      ]);
    } catch (e) {
      console.warn('[SyncEngine] pullServerChanges error:', e);
    }
  }

  private async applyServerChange(entityType: string, item: any) {
    if (await tombstoneRepo.isDeleted(entityType, item.id)) {
      return;
    }

    if (item._deleted) {
      await db.execute(`DELETE FROM ${entityType} WHERE id = ?`, [item.id]);
      return;
    }

    const fields = Object.keys(item).filter(k => k !== 'id' && k !== '_deleted');
    if (fields.length === 0) return;

    const setClause = fields.map(f => `${f} = ?`).join(', ');
    const values = fields.map(f => item[f]);

    const existing = await db.execute(`SELECT updatedAt FROM ${entityType} WHERE id = ?`, [item.id]);
    const localUpdatedAt = (existing.rows?.[0]?.updatedAt as string);

    if (!localUpdatedAt || new Date(item.updatedAt) > new Date(localUpdatedAt)) {
      await db.execute(
        `UPDATE ${entityType} SET ${setClause} WHERE id = ?`,
        [...values, item.id]
      );
      
      const changesRes = await db.execute(`SELECT changes() as c`);
      if (changesRes.rows?.[0].c === 0) {
        const placeholders = ['?', ...fields.map(() => '?')].join(', ');
        const insertFields = ['id', ...fields].join(', ');
        await db.execute(
          `INSERT INTO ${entityType} (${insertFields}) VALUES (${placeholders})`,
          [item.id, ...values]
        );
      }
    }
  }
}

export const syncEngine = new SyncEngine();
