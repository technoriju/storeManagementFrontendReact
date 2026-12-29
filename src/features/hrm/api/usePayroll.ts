import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { payrollRepository } from '../../../core/repositories/PayrollRepository';
import { Payroll } from '../../../types/models';
import { getLocalDateString } from '../../../shared/utils/dateUtils';
import { EXPENSES_QUERY_KEY } from '../../finance/api/useExpenses';

export const PAYROLL_QUERY_KEY = ['hrm_payroll'];

export const usePayroll = () => {
  return useQuery({
    queryKey: PAYROLL_QUERY_KEY,
    queryFn: async () => {
      try {
        return await payrollRepository.fetchFromApi();
      } catch {
        return payrollRepository.getAll();
      }
    },
  });
};

export const useAddPayroll = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: Partial<Payroll>) => {
      const basic = Number(data.basicSalary || 0);
      const allowances = Number(data.allowances || 0);
      const deductions = Number(data.deductions || 0);
      const net = basic + allowances - deductions;

      const newPay: Payroll = {
        employeeId: data.employeeId || 0,
        employeeName: data.employeeName || '',
        departmentName: data.departmentName || '',
        designationName: data.designationName || '',
        month: data.month || new Date().toLocaleDateString('en-US', { month: 'long' }),
        year: Number(data.year || new Date().getFullYear()),
        basicSalary: basic,
        allowances,
        deductions,
        netSalary: net,
        paymentDate: data.paymentDate || undefined,
        paymentMethod: data.paymentMethod || undefined,
        status: data.status || 'PENDING',
        notes: data.notes || '',
        id: data.id || Math.floor(Math.random() * -1000000000),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        syncStatus: 'synced',
      };
      await payrollRepository.insert(newPay);
      return newPay;
    },
    onSuccess: (newPay) => {
      queryClient.setQueryData(PAYROLL_QUERY_KEY, (old: Payroll[] = []) => [newPay, ...old]);
      queryClient.invalidateQueries({ queryKey: PAYROLL_QUERY_KEY });
    },
  });
};

export const useMarkPayrollPaid = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, paymentMethod }: { id: number; paymentMethod: string }) => {
      const existing = await payrollRepository.getById(id);
      if (!existing) throw new Error('Payroll entry not found');
      const updated: Payroll = {
        ...existing,
        status: 'PAID',
        paymentMethod,
        paymentDate: getLocalDateString(),
        updatedAt: new Date().toISOString(),
      };
      await payrollRepository.update(updated);
      return updated;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(PAYROLL_QUERY_KEY, (old: Payroll[] = []) =>
        old.map((p) => (p.id === updated.id ? updated : p))
      );
      // The server enters the salary as an expense
      queryClient.invalidateQueries({ queryKey: EXPENSES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: PAYROLL_QUERY_KEY });
    },
  });
};

export const useDeletePayroll = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await payrollRepository.delete(id);
      return id;
    },
    onSuccess: (deletedId) => {
      queryClient.setQueryData(PAYROLL_QUERY_KEY, (old: Payroll[] = []) =>
        old.filter((p) => p.id !== deletedId)
      );
      queryClient.invalidateQueries({ queryKey: EXPENSES_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: PAYROLL_QUERY_KEY });
    },
  });
};
