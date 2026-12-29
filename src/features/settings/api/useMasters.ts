import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { db } from '../../../core/database/db';
import { branchRepository } from '../../../core/repositories/BranchRepository';
import { OfflineCrudRepository } from '../../../core/repositories/OfflineCrudRepository';
import { taxRateRepository } from '../../../core/repositories/TaxRateRepository';
import { warehouseRepository } from '../../../core/repositories/WarehouseRepository';
import { BaseEntity, Branch, TaxRate, Warehouse } from '../../../types/models';

/** List, save and delete of a small master table. What the server refuses is thrown, so the page can show it. */
const useMaster = <T extends BaseEntity>(key: string, repository: OfflineCrudRepository<T>, byId: (id: number) => string) => {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: [key],
    queryFn: async () => {
      try {
        await repository.fetchFromApi();
      } catch {
        // offline: the records of this device
      }
      return repository.getAll();
    },
  });
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: [key] });
  const save = useMutation({
    mutationFn: (record: Partial<T>) =>
      record.id ? repository.updateDirect(record as T) : repository.createDirect(record),
    onSuccess,
  });
  const remove = useMutation({
    mutationFn: async (id: number) => {
      let sent = true;
      try {
        await apiClient.delete(byId(id));
      } catch (e: any) {
        if (e?.response && e.response.status !== 404) throw e;
        sent = Boolean(e?.response);
      }
      await repository.delete(id, !sent);
    },
    onSuccess,
  });
  return { rows: list.data || [], isLoading: list.isLoading, save: save.mutateAsync, remove: remove.mutateAsync };
};

export const useTaxRates = () => useMaster<TaxRate>('tax_rates', taxRateRepository, API_ENDPOINTS.TAX_RATES.BY_ID);

export const useBranches = () => useMaster<Branch>('branches', branchRepository, API_ENDPOINTS.BRANCHES.BY_ID);

export const useWarehouses = () => {
  const master = useMaster<Warehouse>('warehouses', warehouseRepository, API_ENDPOINTS.WAREHOUSES.BY_ID);
  return {
    ...master,
    save: async (record: Partial<Warehouse>) => {
      const saved = await master.save(record);
      // Only one can be the default
      if (record.isDefault) await db.execute('UPDATE warehouses SET isDefault = 0 WHERE id != ?', [saved.id]);
      return saved;
    },
  };
};
