import React from 'react';
import { AppSelect } from './AppSelect';

/** Methods that can be linked to a bank or cash account (Settings > Payment Accounts) */
export const ACCOUNT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK', label: 'Bank transfer' },
  { value: 'CHEQUE', label: 'Cheque' },
];

export const methodLabel = (method?: string) =>
  ACCOUNT_METHODS.find((m) => m.value === String(method || '').toUpperCase().replace('BANK_TRANSFER', 'BANK'))?.label || method;

export const PaymentMethodSelect = ({ label, value, onSelect }: { label: string; value?: string; onSelect: (method: string) => void }) => (
  <AppSelect label={label} placeholder="Not given" value={String(value || '').toUpperCase()} options={ACCOUNT_METHODS} onSelect={onSelect} />
);
