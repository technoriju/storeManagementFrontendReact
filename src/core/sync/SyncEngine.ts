import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { useSyncStore } from './useSyncStore';
import { outboxRepo, syncMetadataRepo, tombstoneRepo, OutboxItem } from './outbox';
import { db } from '../database/db';
import { AppState, AppStateStatus } from 'react-native';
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

class SyncEngine {
  private isSyncing = false;
  private isOnline = false;
  private appStateSubscription: any;
  private netInfoSubscription: any;
  private syncInterval: any;

  init() {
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
    if (this.isSyncing || !this.isOnline) return;

    this.isSyncing = true;
    useSyncStore.getState().setStatus('syncing');

    try {
      await this.processOutbox();
      if (options?.pullServer) {
        await this.pullServerChanges();
      }

      useSyncStore.getState().setLastSyncedAt(new Date().toISOString());
      await this.updatePendingCount();
    } catch (error) {
      console.error('[Sync] Sync failed:', error);
      useSyncStore.getState().setStatus('failed');
    } finally {
      this.isSyncing = false;
      await this.updateSyncStatus();
    }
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

    for (const item of pendingItems) {
      if (!this.isOnline) break;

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
        if ([400, 403, 404, 409, 422].includes(status)) {
          // The server refused it: retrying the same request cannot succeed
          await outboxRepo.markFailed(item.id, `HTTP ${status}: ${message}`);
        } else {
          await outboxRepo.incrementRetry(item.id, 3, message);
        }
      }
    }
    await this.updatePendingCount();
  }

  public async pullServerChanges() {
    try {
      await Promise.allSettled([
        categoryRepository.fetchFromApi(),
        subCategoryRepository.fetchFromApi(),
        brandRepository.fetchFromApi(),
        unitRepository.fetchFromApi(),
        subUnitRepository.fetchFromApi(),
        customerRepository.fetchFromApi(),
        supplierRepository.fetchFromApi(),
        productRepository.fetchFromApi(),
        purchaseRepository.fetchFromApi(),
        purchaseReturnRepository.fetchFromApi(),
        saleRepository.fetchFromApi(),
        saleReturnRepository.fetchFromApi(),
        purchaseOrderRepository.fetchFromApi(),
        quotationRepository.fetchFromApi(),
        paymentRepository.fetchFromApi(),
        expenseRepository.fetchFromApi(),
        expenseCategoryRepository.fetchFromApi(),
        incomeRepository.fetchFromApi(),
        incomeCategoryRepository.fetchFromApi(),
        bankAccountRepository.fetchFromApi(),
        moneyTransferRepository.fetchFromApi(),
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
