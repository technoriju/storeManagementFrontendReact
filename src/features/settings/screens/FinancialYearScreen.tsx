import React, { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { useTheme } from '../../../shared/theme/theme';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { financialYearLabel, financialYearOf } from '../../../shared/utils/financialYear';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { outboxRepo } from '../../../core/sync/outbox';
import { settingRepository } from '../../../core/repositories/SettingRepository';
import { closedYear } from '../../../core/repositories/yearLock';
import { Notice, SettingsCard, SettingsPage } from '../components/SettingsKit';
import { RecordDialog } from '../components/RecordDialog';

const lastDay = (year: number) => `31 March ${year + 1}`;

/** Close a year after the accounts are checked, or open it again. Owner only, and only online. */
export const FinancialYearScreen = () => {
  const theme = useTheme();
  const [closed, setClosed] = useState<number | null>(null);
  const [dialog, setDialog] = useState<'close' | 'open' | null>(null);
  const [reason, setReason] = useState('');
  const text = { color: theme.colors.text, fontSize: 14, lineHeight: 21, marginBottom: 12 };

  const load = useCallback(async () => {
    await settingRepository.fetchFromApi().catch(() => undefined);
    setClosed(await closedYear());
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const running = financialYearOf();
  const lastEnded = running - 1;

  const save = async (year: number | null) => {
    if (dialog === 'close' && (await outboxRepo.getAll()).length > 0) {
      throw new Error('Some entries of this device are not on the server yet. Open Sync Queue and send them first: they are refused when the year is closed.');
    }
    if (dialog === 'open' && !reason.trim()) throw new Error('Write the reason');
    try {
      await apiClient.put(API_ENDPOINTS.SETTINGS.YEAR_LOCK, { closedYear: year, reason: reason.trim() || undefined });
    } catch (e: any) {
      if (!e?.response) throw new Error('The server is not reached. A year can only be closed or opened online.');
      throw e;
    }
    await load();
  };

  const show = (which: 'close' | 'open') => {
    setReason('');
    setDialog(which);
  };

  return (
    <SettingsPage
      title="Financial Year"
      description={`April to March. Now running: ${financialYearLabel(running)}. Stock, dues and account balances go on by themselves; nothing has to be cleared when a new year starts.`}
    >
      <SettingsCard
        title="Close a year"
        hint="Do this after the accountant has checked the year. From then on nobody can add, change or delete a bill, return, payment, expense, income, salary or transfer of that year."
      >
        {closed === null ? (
          <Text style={text}>No year is closed.</Text>
        ) : (
          <Text style={text}>Closed up to {lastDay(closed)}.</Text>
        )}
        {(closed === null || closed < lastEnded) && (
          <AppButton title={`Close ${financialYearLabel(lastEnded)}`} onPress={() => show('close')} style={{ alignSelf: 'flex-start' }} />
        )}
        {closed !== null && (
          <AppButton
            title={`Open ${financialYearLabel(closed)} again`}
            variant="outline"
            onPress={() => show('open')}
            style={{ alignSelf: 'flex-start', marginTop: closed < lastEnded ? 10 : 0 }}
          />
        )}
      </SettingsCard>

      {dialog === 'close' && (
        <RecordDialog title={`Close ${financialYearLabel(lastEnded)}?`} saveLabel="Close year" onSave={() => save(lastEnded)} onClose={() => setDialog(null)}>
          <Text style={text}>Everything up to {lastDay(lastEnded)} is closed for all users and devices.</Text>
          <Notice kind="warning">Sync every device first. A bill of that year that was made without internet and is not sent yet will be refused.</Notice>
        </RecordDialog>
      )}
      {dialog === 'open' && closed !== null && (
        <RecordDialog title={`Open ${financialYearLabel(closed)} again?`} saveLabel="Open year" onSave={() => save(closed - 1)} onClose={() => setDialog(null)}>
          <Text style={text}>Changes in a year that was already reported make the accounts differ from the tax return. Close it again when you are done.</Text>
          <AppInput label="Reason *" accessibilityLabel="Reason" value={reason} onChangeText={setReason} placeholder="Stays in the activity log" autoFocus />
        </RecordDialog>
      )}
    </SettingsPage>
  );
};
