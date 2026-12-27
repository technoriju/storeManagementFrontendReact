import React, { useState } from 'react';
import { Text } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { BankAccount } from '../../../types/models';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { useTheme } from '../../../shared/theme/theme';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { RecordDialog } from '../../settings/components/RecordDialog';
import { BANK_ACCOUNTS_QUERY_KEY } from '../api/useBankAccounts';

/** The counted balance of an account. The opening balance, and with it the balance sheet, stays as it is. */
export const RealBalanceDialog = ({ account, onClose }: { account: BankAccount; onClose: () => void }) => {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');

  const save = async () => {
    if (!/^-?\d+(\.\d{1,2})?$/.test(amount.trim())) throw new Error('Enter the amount, for example 12500.50');
    try {
      await apiClient.patch(API_ENDPOINTS.BANKING.ACCOUNT_BY_ID(account.id), { realBalance: Number(amount) });
    } catch (e: any) {
      // Not queued: sent later, it would swallow what other devices entered in between
      if (!e?.response) throw new Error('The server is not reached. A counted balance can only be saved online, because entries of all devices belong to it.');
      throw e;
    }
    await queryClient.invalidateQueries({ queryKey: BANK_ACCOUNTS_QUERY_KEY });
  };

  return (
    <RecordDialog title={`Real balance: ${account.accountName}`} onSave={save} onClose={onClose}>
      <Text style={{ color: theme.colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 12 }}>
        Shown now: ₹{Number(account.currentBalance || 0).toFixed(2)}. The balance starts again from the amount you type; entries made after this moment
        are added to it.
      </Text>
      <AppInput label="Real balance now (₹) *" accessibilityLabel="Real balance" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" autoFocus />
    </RecordDialog>
  );
};
