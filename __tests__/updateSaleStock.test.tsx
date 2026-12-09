import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useUpdateSale } from '../src/features/pos/api/useSales';
import { useProductStore } from '../src/features/products/store/productStore';
import { saleRepository } from '../src/core/repositories/SaleRepository';
import { productRepository } from '../src/core/repositories/ProductRepository';

jest.mock('../src/core/database/db', () => ({ db: { execute: jest.fn() } }));
jest.mock('../src/core/api/api-client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));
jest.mock('../src/core/repositories/SaleRepository', () => ({
  saleRepository: { getItemsForSale: jest.fn(), updateSaleWithItems: jest.fn() },
}));
jest.mock('../src/core/repositories/ProductRepository', () => ({
  productRepository: { getById: jest.fn(), getAll: jest.fn(), saveRawProducts: jest.fn() },
}));

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('useUpdateSale (edit sale freeze)', () => {
  it('refreshes only the stock of the edited lines and does not reload every product', async () => {
    useProductStore.setState({
      products: [
        { id: 1, name: 'Old line', stockQuantity: 5 },
        { id: 2, name: 'New line', stockQuantity: 8 },
        { id: 3, name: 'Untouched', stockQuantity: 4 },
      ] as any,
    });
    const fetchSpy = jest.spyOn(useProductStore.getState(), 'fetchProducts');
    (saleRepository.getItemsForSale as jest.Mock).mockResolvedValue([{ productId: 1, quantity: 1 }]);
    (saleRepository.updateSaleWithItems as jest.Mock).mockResolvedValue({ id: 10, items: [] });
    (productRepository.getById as jest.Mock).mockImplementation(async (id: number) =>
      id === 1 ? { id: 1, stockQuantity: 6 } : id === 2 ? { id: 2, stockQuantity: 7.5 } : null
    );

    let mutation: ReturnType<typeof useUpdateSale> | null = null;
    const Probe = () => {
      mutation = useUpdateSale();
      return null;
    };
    const client = new QueryClient();
    await act(async () => {
      TestRenderer.create(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>
      );
    });

    await act(async () => {
      await mutation!.mutateAsync({ id: 10, sale: {}, items: [{ productId: 2, quantity: 45 } as any] });
      await flush();
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect((productRepository.getById as jest.Mock).mock.calls.map((c) => c[0]).sort()).toEqual([1, 2]);
    const stock = Object.fromEntries(useProductStore.getState().products.map((p: any) => [p.id, p.stockQuantity]));
    expect(stock).toEqual({ 1: 6, 2: 7.5, 3: 4 });
    client.clear();
  });
});
