import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { customerRepository } from '../../../core/repositories/CustomerRepository';
import { Customer } from '../../../types/models';

export const CUSTOMER_QUERY_KEY = ['customers'] as const;

export const useCustomers = () => {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: CUSTOMER_QUERY_KEY,
    staleTime: 0,
    queryFn: async () => {
      const localItems = await customerRepository.getAll();

      void customerRepository.fetchFromApi().then(async () => {
          queryClient.setQueryData(CUSTOMER_QUERY_KEY, await customerRepository.getAll());
        }).catch(() => undefined);

      return localItems;
    },
  });
};

export const useAddCustomer = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: Omit<Customer, 'id' | 'createdAt' | 'updatedAt' | 'syncStatus'>) => {
      return await customerRepository.createDirect(data);
    },
    onSuccess: (newItem) => {
      queryClient.setQueryData(CUSTOMER_QUERY_KEY, (old: Customer[] | undefined) => {
        if (!old) return [newItem];
        const filtered = old.filter(
          item => String(item.id) !== String(newItem.id) && item.name?.trim().toLowerCase() !== newItem.name?.trim().toLowerCase()
        );
        return [newItem, ...filtered];
      });
      queryClient.invalidateQueries({ queryKey: CUSTOMER_QUERY_KEY, refetchType: 'none' });
    },
  });
};

export const useFindOrCreateCustomerByPhone = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ phone, name }: { phone: string; name?: string }) => {
      return await customerRepository.findOrCreateByPhone(phone, name);
    },
    onSuccess: (newItem) => {
      queryClient.setQueryData(CUSTOMER_QUERY_KEY, (old: Customer[] | undefined) => {
        if (!old) return [newItem];
        const filtered = old.filter(
          item => String(item.id) !== String(newItem.id) &&
            (!item.phone || item.phone !== newItem.phone)
        );
        return [newItem, ...filtered];
      });
      queryClient.invalidateQueries({ queryKey: CUSTOMER_QUERY_KEY, refetchType: 'none' });
    },
  });
};

export const useUpdateCustomer = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: Customer) => {
      const updatedEntity = {
        ...data,
        updatedAt: new Date().toISOString(),
        syncStatus: 'pending_update' as const,
      };
      await customerRepository.update(updatedEntity, true);
      return updatedEntity;
    },
    onSuccess: (updatedItem) => {
      queryClient.setQueryData(CUSTOMER_QUERY_KEY, (old: Customer[] | undefined) => {
        return old ? old.map(item => item.id === updatedItem.id ? updatedItem : item) : [updatedItem];
      });
      queryClient.invalidateQueries({ queryKey: CUSTOMER_QUERY_KEY, refetchType: 'none' });
    },
  });
};

export const useDeleteCustomer = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      // Same rule as the server, so the reason shows at once and also offline
      const customer = await customerRepository.getById(id);
      const balance = Number(customer?.outstandingBalance || 0);
      if (Math.abs(balance) >= 0.01) {
        throw new Error(
          `${customer?.name} has ${balance > 0 ? 'a due' : 'an advance'} of ₹${Math.abs(balance).toFixed(2)}. Settle it before deleting.`,
        );
      }
      await customerRepository.delete(id, true);
      return id;
    },
    onSuccess: (deletedId) => {
      queryClient.setQueryData(CUSTOMER_QUERY_KEY, (old: Customer[] | undefined) => {
        return old ? old.filter(item => item.id !== deletedId) : [];
      });
      queryClient.invalidateQueries({ queryKey: CUSTOMER_QUERY_KEY, refetchType: 'none' });
    },
  });
};
