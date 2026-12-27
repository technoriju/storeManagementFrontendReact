import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BankAccount } from '../../../types/models';
import { useTheme } from '../../../shared/theme/theme';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { ACCOUNT_METHODS } from '../../../shared/components/forms/PaymentMethodSelect';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { useBankAccounts } from '../../finance/api/useBankAccounts';
import { useInvoiceSettingsStore } from '../store/invoiceSettings.store';
import { FieldRow, Notice, SaveBar, SettingsCard, SettingsPage, useDraft } from '../components/SettingsKit';
import { RealBalanceDialog } from '../../finance/components/RealBalanceDialog';

const NOT_LINKED = 0;

export const PaymentAccountsScreen = () => {
  const theme = useTheme();
  const { paymentAccounts, savedKeys, saveShared } = useInvoiceSettingsStore();
  const { draft, dirty, set, reset } = useDraft<Record<string, number>>(paymentAccounts);
  const { data: accounts = [] } = useBankAccounts();
  const [counted, setCounted] = useState<BankAccount | null>(null);

  // An account that is not on the server yet cannot be used there
  const usable = accounts.filter((a) => a.id > 0 && a.status !== 'INACTIVE');
  const linked = accounts.filter((a) => Object.values(paymentAccounts).includes(a.id));

  return (
    <SettingsPage
      title="Payment Accounts"
      description="Which account the money goes to. Every new sale, purchase, payment, expense, income and salary then changes its balance."
      footer={
        <SaveBar
          dirty={dirty}
          savedBefore={savedKeys.includes('payment_accounts') || Object.keys(paymentAccounts).length === 0}
          onDiscard={reset}
          onSave={async () => {
            await saveShared('payment_accounts', Object.fromEntries(Object.entries(draft).filter(([, id]) => id > 0)));
            reset();
          }}
        />
      }
    >
      <SettingsCard title="Money received or paid by" hint="Entries made before you link an account are not counted.">
        {usable.length === 0 && <Notice>Add a cash or bank account first: Finance & Accounts, Bank Accounts.</Notice>}
        <FieldRow>
          {ACCOUNT_METHODS.map((m) => (
            <AppSelect
              key={m.value}
              label={m.label}
              value={draft[m.value] || NOT_LINKED}
              options={[
                { value: NOT_LINKED, label: 'Not linked' },
                ...usable.map((a) => ({ value: a.id, label: a.accountName })),
              ]}
              onSelect={(id: number) => set({ [m.value]: id || NOT_LINKED })}
            />
          ))}
        </FieldRow>
      </SettingsCard>

      {linked.length > 0 && (
        <SettingsCard
          title="Today's balance"
          hint="Count the cash or look at the bank statement and type the real amount once. From then on the balance follows your entries."
        >
          {linked.map((a) => (
            <View key={a.id} style={styles.account}>
              <Text style={[styles.name, { color: theme.colors.text }]}>{a.accountName}</Text>
              <Text style={[styles.amount, { color: theme.colors.text }]}>₹{Number(a.currentBalance || 0).toFixed(2)}</Text>
              <AppButton title="Set real balance" size="small" variant="outline" onPress={() => setCounted(a)} />
            </View>
          ))}
        </SettingsCard>
      )}
      {counted && <RealBalanceDialog account={counted} onClose={() => setCounted(null)} />}
    </SettingsPage>
  );
};

const styles = StyleSheet.create({
  account: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, minHeight: 36 },
  name: { flexGrow: 1, flexShrink: 1, fontSize: 14, fontWeight: '600' },
  amount: { fontSize: 14 },
});
