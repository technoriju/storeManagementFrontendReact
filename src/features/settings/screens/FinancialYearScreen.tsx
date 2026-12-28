import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react-native';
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
import { Figure, YearFigures } from '../components/YearFigures';
import { downloadBackup } from '../utils/downloadBackup';
import { formatApiErrorMessage } from '../../../shared/utils/errorUtils';
import { showDateTime } from '../../../shared/utils/dateUtils';

const lastDay = (year: number) => `31 March ${year + 1}`;

interface YearEnd {
  year: number;
  label: string;
  closed: boolean;
  checks: { key: string; ok: boolean; required: boolean; text: string }[];
  figures: Figure[];
  closing: { closedAt: string; figures: Figure[] } | null;
}

/** Close a year after the accounts are checked, or open it again. Owner only, and only online. */
export const FinancialYearScreen = () => {
  const theme = useTheme();
  const [closed, setClosed] = useState<number | null>(null);
  const [dialog, setDialog] = useState<'close' | 'open' | null>(null);
  const [reason, setReason] = useState('');
  const [yearEnd, setYearEnd] = useState<YearEnd | null>(null);
  const [busy, setBusy] = useState<'check' | 'backup' | null>(null);
  const [error, setError] = useState('');
  const [backupFile, setBackupFile] = useState('');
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

  /** Checks and figures of a year; they are counted on the server, which has the entries of all devices */
  const prepare = async (year: number, first?: () => Promise<void>) => {
    setBusy(first ? 'backup' : 'check');
    setError('');
    try {
      await first?.();
      const res = await apiClient.get(API_ENDPOINTS.SETTINGS.YEAR_END(year), { timeout: 5 * 60 * 1000 });
      const data = res.data?.data;
      if (!data?.figures) throw new Error('The server still has an older version of the software.');
      setYearEnd(data);
    } catch (e: any) {
      setError(e?.response || !e?.request ? formatApiErrorMessage(e) : 'The server is not reached. This works only online.');
    } finally {
      setBusy(null);
    }
  };
  const backup = (year: number) =>
    prepare(year, async () => {
      setBackupFile(await downloadBackup());
    });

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
    setYearEnd(null);
    if (dialog === 'close' && year !== null) await prepare(year);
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
          <AppButton
            title={yearEnd && !yearEnd.closed ? 'Check again' : `Prepare closing ${financialYearLabel(lastEnded)}`}
            variant={yearEnd && !yearEnd.closed ? 'outline' : 'primary'}
            onPress={() => prepare(lastEnded)}
            isLoading={busy === 'check'}
            style={styles.button}
          />
        )}
        {closed !== null && !yearEnd?.closed && (
          <AppButton
            title={`Figures of ${financialYearLabel(closed)}`}
            variant="outline"
            onPress={() => prepare(closed)}
            isLoading={busy === 'check'}
            style={[styles.button, styles.next]}
          />
        )}
        {closed !== null && (
          <AppButton
            title={`Open ${financialYearLabel(closed)} again`}
            variant="outline"
            onPress={() => show('open')}
            style={[styles.button, styles.next]}
          />
        )}
        {!!error && (
          <View style={styles.next}>
            <Notice kind="error">{error}</Notice>
          </View>
        )}
      </SettingsCard>

      {yearEnd && !yearEnd.closed && (
        <>
          <SettingsCard title={`1. Checks of ${yearEnd.label}`} hint="Red: must be right before the year can be closed. Orange: look at it with the accountant.">
            {yearEnd.checks.map((c) => {
              const Icon = c.ok ? CheckCircle2 : c.required ? XCircle : AlertTriangle;
              return (
                <View key={c.key} style={styles.check}>
                  <Icon size={18} color={c.ok ? '#16A34A' : c.required ? theme.colors.error : '#D97706'} />
                  <Text style={[styles.checkText, { color: theme.colors.text }]}>{c.text}</Text>
                </View>
              );
            })}
          </SettingsCard>
          <SettingsCard title={`2. Figures on ${lastDay(yearEnd.year)}`} hint="They are saved when the year is closed. Compare them with the accountant.">
            <YearFigures figures={yearEnd.figures} />
          </SettingsCard>
          <SettingsCard
            title="3. Backup"
            hint="A file with all data of the shop, also the passwords in coded form. Keep it on a pen drive or in your own cloud storage and do not send it to anyone."
          >
            {!!backupFile && <Text style={text}>Saved: {backupFile}</Text>}
            <AppButton title="Download backup" variant="outline" onPress={() => backup(yearEnd.year)} isLoading={busy === 'backup'} style={styles.button} />
          </SettingsCard>
          <SettingsCard title="4. Close the year">
            <AppButton
              title={`Close ${yearEnd.label}`}
              onPress={() => show('close')}
              disabled={busy !== null || yearEnd.checks.some((c) => c.required && !c.ok)}
              style={styles.button}
            />
          </SettingsCard>
        </>
      )}
      {yearEnd?.closed && (
        <SettingsCard
          title={`Figures of ${yearEnd.label}`}
          hint={yearEnd.closing ? `Saved when the year was closed: ${showDateTime(yearEnd.closing.closedAt)}` : 'This year was closed before figures were saved. These are counted now.'}
        >
          {yearEnd.closing && JSON.stringify(yearEnd.closing.figures) !== JSON.stringify(yearEnd.figures) && (
            <Notice kind="warning">Some figures are different when they are counted now. They are marked in red.</Notice>
          )}
          <YearFigures figures={yearEnd.closing?.figures ?? yearEnd.figures} now={yearEnd.figures} />
        </SettingsCard>
      )}
      {busy === 'check' && !yearEnd && <ActivityIndicator color={theme.colors.primary} />}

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

const styles = StyleSheet.create({
  button: { alignSelf: 'flex-start' },
  next: { marginTop: 10 },
  check: { flexDirection: 'row', gap: 10, paddingVertical: 5 },
  checkText: { flex: 1, fontSize: 14, lineHeight: 20 },
});
