import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { saleRepository } from '../../../core/repositories/SaleRepository';
import { productRepository } from '../../../core/repositories/ProductRepository';
import { Sale, SaleItem } from '../../../types/models';
import { useProductStore } from '../../products/store/productStore';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { CUSTOMER_QUERY_KEY } from '../../customers/api/useCustomer';

export const SALE_QUERY_KEY = ['sales'] as const;

export interface PaginatedSalesResult {
  data: Sale[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const normalizePaginatedSale = (s: any): Sale => {
  const prevDue = Number(s.previousDue ?? s.previous_due ?? s.previousBalance ?? 0);
  const advPay = Number(s.advancePayment ?? s.advance_payment ?? 0);
  const showPrev = s.showPreviousBalance !== undefined
    ? Boolean(s.showPreviousBalance)
    : (s.show_previous_balance !== undefined
      ? Boolean(s.show_previous_balance)
      : (prevDue > 0 || advPay > 0));

  return {
    ...s,
    // The day of the bill, not the day it was typed in
    date: s.date || s.saleDate,
    customerName: s.customer?.name || s.customerName || 'Walk-in Customer',
    customerPhone: (s as any).customer?.phone || (s as any).customerPhone || '',
    customerAddress: (s as any).customer?.address || (s as any).customerAddress || '',
    customerGstin: (s as any).customer?.taxNumber || (s as any).customer?.taxId || (s as any).customer?.gstin || (s as any).customerGstin || '',
    subtotal: Number(s.subtotal ?? s.subTotal ?? 0),
    total: Number(s.total ?? s.grandTotal ?? 0),
    discount: Number(s.discount ?? s.discountTotal ?? 0),
    gst: Number(s.gst ?? s.taxTotal ?? 0),
    paid: Number(s.paid ?? s.paymentAmount ?? 0),
    due: Number(s.due ?? 0),
    previousDue: prevDue,
    advancePayment: advPay,
    showPreviousBalance: showPrev,
  };
};

/** Page of the server, with the bills it does not have yet on top of the first page */
export const fetchPaginatedSales = async (params: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<PaginatedSalesResult> => {
  const result = await fetchSalesPage(params);
  if (!result.fromServer || result.page > 1) return result;
  // A bill can be in both lists while it is being sent
  const unsent = (await saleRepository.getUnsent(params.search)).filter(
    (sale) => !result.data.some((s: any) => s.clientRequestId?.endsWith(`:${sale.id}`)),
  );
  return { ...result, data: [...unsent, ...result.data], total: result.total + unsent.length };
};

const fetchSalesPage = async (params: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<PaginatedSalesResult & { fromServer?: boolean }> => {
  const page = params.page || 1;
  const limit = params.limit || 10;
  const search = params.search || '';

  try {
    const response = await apiClient.get(API_ENDPOINTS.SALES.BASE, {
      params: {
        page,
        limit,
        search: search.trim() || undefined,
      },
    });

    const raw = response.data;
    if (raw?.data && typeof raw.data === 'object' && Array.isArray(raw.data.data)) {
      const p = raw.data;
      return {
        fromServer: true,
        data: p.data.map(normalizePaginatedSale),
        total: Number(p.total ?? p.data.length),
        page: Number(p.page ?? page),
        limit: Number(p.limit ?? limit),
        totalPages: Number(p.totalPages ?? Math.max(1, Math.ceil((p.total ?? p.data.length) / limit))),
      };
    }

    if (raw && typeof raw === 'object' && Array.isArray(raw.data) && (raw.total !== undefined || raw.totalPages !== undefined)) {
      return {
        fromServer: true,
        data: raw.data.map(normalizePaginatedSale),
        total: Number(raw.total ?? raw.data.length),
        page: Number(raw.page ?? page),
        limit: Number(raw.limit ?? limit),
        totalPages: Number(raw.totalPages ?? Math.max(1, Math.ceil((raw.total ?? raw.data.length) / limit))),
      };
    }

    const list = Array.isArray(raw?.data) ? raw.data : (Array.isArray(raw) ? raw : null);
    if (Array.isArray(list)) {
      const offset = (page - 1) * limit;
      return {
        fromServer: true,
        data: list.slice(offset, offset + limit).map(normalizePaginatedSale),
        total: list.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(list.length / limit)),
      };
    }
  } catch (err: any) {
    console.warn('[fetchPaginatedSales] API failed, falling back to SQLite:', err.message);
  }

  return await saleRepository.getPaginated({ page, limit, search });
};

export const useSales = () => {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: SALE_QUERY_KEY,
    queryFn: async () => {
      const local = await saleRepository.getAll();
      void saleRepository
        .fetchFromApi()
        .then(async () => {
          const fresh = await saleRepository.getAll();
          queryClient.setQueryData(SALE_QUERY_KEY, fresh);
        })
        .catch((err) => {
          console.warn('[useSales] fetchFromApi error (offline):', err);
        });
      return local;
    },
    refetchOnMount: 'always',
    staleTime: 0,
  });
};

export const useSale = (id: number | null | undefined) => {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...SALE_QUERY_KEY, id],
    queryFn: async () => {
      if (!id) return null;
      const local = await saleRepository.getById(id);
      if (/^\d+$/.test(String(id)) && Number(id) > 0) {
        void saleRepository
          .fetchByIdFromApi(id)
          .then((fresh) => {
            if (fresh) {
              queryClient.setQueryData([...SALE_QUERY_KEY, id], fresh);
            }
          })
          .catch(() => undefined);
      }
      return local;
    },
    enabled: !!id,
    refetchOnMount: 'always',
    staleTime: 0,
  });
};

export const useCreateSale = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      sale,
      items,
    }: {
      sale: Omit<Sale, 'id' | 'createdAt' | 'updatedAt' | 'syncStatus'>;
      items: Array<Omit<SaleItem, 'id' | 'saleId' | 'createdAt' | 'updatedAt' | 'syncStatus'>>;
    }) => {
      return await saleRepository.createSaleWithItems(sale, items);
    },
    onSuccess: (newSale) => {
      queryClient.setQueryData(SALE_QUERY_KEY, (old: Sale[] | undefined) => {
        if (!old) return [newSale];
        return [newSale, ...old.filter((item) => item.id !== newSale.id)];
      });
      queryClient.invalidateQueries({ queryKey: SALE_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: CUSTOMER_QUERY_KEY });
    },
  });
};

/**
 * Refresh the stock of the given products in the product store from local SQLite (the sale
 * repository has just adjusted it). A full fetchProducts() here re-downloaded and re-saved every
 * product (thousands of serial SQLite queries) and re-rendered every product list, which froze
 * the app for a few seconds after a sale was edited.
 */
const refreshProductStock = async (productIds: Array<number | string | undefined>) => {
  const ids = Array.from(new Set(productIds.map(Number).filter((n) => Number.isFinite(n) && n > 0)));
  const stock = new Map<number, number>();
  for (const id of ids) {
    const p = await productRepository.getById(id);
    if (p) stock.set(id, Number(p.stockQuantity ?? 0));
  }
  if (stock.size === 0) return;
  useProductStore.setState((state) => ({
    products: state.products.map((p) =>
      stock.has(Number(p.id)) ? { ...p, stockQuantity: stock.get(Number(p.id)) as number } : p
    ),
  }));
};

export const useUpdateSale = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      sale,
      items,
    }: {
      id: number;
      sale: Partial<Sale>;
      items: Array<Omit<SaleItem, 'id' | 'saleId' | 'createdAt' | 'updatedAt' | 'syncStatus'>>;
    }) => {
      const oldItems = await saleRepository.getItemsForSale(id).catch(() => [] as SaleItem[]);
      const updated = await saleRepository.updateSaleWithItems(id, sale, items);
      // Old lines got their stock back, new lines took it: refresh just those products
      refreshProductStock([...oldItems, ...items].map((it) => it.productId)).catch(() => {});
      return updated;
    },
    onSuccess: (updatedSale) => {
      queryClient.setQueryData(SALE_QUERY_KEY, (old: Sale[] | undefined) => {
        if (!old) return [updatedSale];
        return old.map((item) => (item.id === updatedSale.id ? { ...item, ...updatedSale } : item));
      });
      queryClient.invalidateQueries({ queryKey: SALE_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: CUSTOMER_QUERY_KEY });
    },
  });
};

export const useDeleteSale = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      await saleRepository.delete(id);
      return id;
    },
    onSuccess: (deletedId) => {
      queryClient.setQueryData(SALE_QUERY_KEY, (old: Sale[] | undefined) => {
        return old ? old.filter((item) => item.id !== deletedId) : [];
      });
      queryClient.invalidateQueries({ queryKey: SALE_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: CUSTOMER_QUERY_KEY });
      try {
        useProductStore.getState().fetchProducts().catch(() => {});
      } catch {}
    },
  });
};
