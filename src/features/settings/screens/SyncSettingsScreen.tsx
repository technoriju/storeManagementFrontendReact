import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { RefreshCw } from 'lucide-react-native';
import { useTheme } from '../../../shared/theme/theme';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { outboxRepo, OutboxItem, OutboxStatus } from '../../../core/sync/outbox';
import { syncEngine } from '../../../core/sync/SyncEngine';
import { useSyncStore } from '../../../core/sync/useSyncStore';
import { showDateTime } from '../../../shared/utils/dateUtils';
import { SettingsCard, SettingsPage } from '../components/SettingsKit';

const STATUS: Record<OutboxStatus, { label: string; color: string }> = {
  PENDING: { label: 'Waiting', color: '#D97706' },
  IN_FLIGHT: { label: 'Sending', color: '#0284C7' },
  FAILED: { label: 'Not accepted', color: '#EF4444' },
};
// Existing databases can contain rows written before status was set.
const UNKNOWN_STATUS = { label: 'Unknown', color: '#64748B' };

const OPERATION: Record<string, string> = { CREATE: 'New', UPDATE: 'Change of', DELETE: 'Delete' };

const kindOf = (item: OutboxItem) => item.entityType.replace(/_/g, ' ');

/** The kind of record with its name or bill number, e.g. products "Basmati Rice 5 kg" */
const nameOf = (item: OutboxItem) => {
  let entry: any = {};
  try {
    entry = JSON.parse(item.payload || '{}');
  } catch {
    // Shown without a name
  }
  const record = entry.sale || entry.purchase || entry.saleReturn || entry.purchaseReturn || entry;
  const name =
    record.name ||
    record.invoiceNumber ||
    record.returnNumber ||
    record.quotationNumber ||
    record.orderNumber ||
    record.transferNumber ||
    record.referenceNumber ||
    record.reference ||
    record.accountName ||
    record.employeeName ||
    record.productName ||
    [record.firstName, record.lastName].filter(Boolean).join(' ') ||
    record.category;
  return typeof name === 'string' && name ? `${kindOf(item)} "${name}"` : kindOf(item);
};

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '-' : showDateTime(value);
};

export const SyncSettingsScreen = () => {
  const theme = useTheme();
  const syncStatus = useSyncStore((state) => state.status);
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadItems = useCallback(async () => {
    setItems(await outboxRepo.getAll());
  }, []);

  useEffect(() => {
    void loadItems();
    const timer = setInterval(() => void loadItems(), 2000);
    return () => clearInterval(timer);
  }, [loadItems]);

  const refresh = async () => {
    setIsRefreshing(true);
    await syncEngine.syncNow();
    await loadItems();
    setIsRefreshing(false);
  };

  const retryItem = async (item: OutboxItem) => {
    await outboxRepo.retry(item.id);
    await syncEngine.syncNow();
    await loadItems();
  };

  const removeItem = (item: OutboxItem) => {
    const name = nameOf(item);
    const question =
      item.operation === 'CREATE'
        ? `This new record (${name}) is not on the server. Removing it deletes it from this device too. Remove it?`
        : `Give up this change (${item.operation.toLowerCase()} ${name})? The version on the server stays.`;
    const remove = async () => {
      try {
        await syncEngine.discard(item);
      } catch (e: any) {
        Alert.alert('Not removed', String(e?.message || e));
      }
      await syncEngine.refreshPendingCount();
      await loadItems();
    };

    if (Platform.OS === 'web') {
      if ((globalThis as any).confirm(question)) void remove();
      return;
    }

    Alert.alert('Remove queue item', question, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void remove() },
    ]);
  };

  const count = (status: OutboxStatus) => items.filter((item) => item.status === status).length;
  const failed = count('FAILED');
  const figures = [
    { label: 'State', value: syncStatus.charAt(0).toUpperCase() + syncStatus.slice(1), color: theme.colors.primary },
    { label: 'Not sent yet', value: String(items.length), color: theme.colors.text },
    { label: 'Waiting', value: String(count('PENDING')), color: theme.colors.text },
    { label: 'Not accepted', value: String(failed), color: failed > 0 ? theme.colors.error : theme.colors.text },
  ];

  return (
    <SettingsPage
      title="Sync Queue"
      description="Entries of this device that are not on the server yet. They are sent by themselves as soon as the server is reached."
      action={
        <AppButton
          title={isRefreshing ? 'Syncing' : 'Sync now'}
          variant="outline"
          icon={<RefreshCw size={15} color={theme.colors.primary} />}
          onPress={() => void refresh()}
          disabled={isRefreshing}
        />
      }
    >
      <View style={styles.figures}>
        {figures.map((f) => (
          <View key={f.label} style={[styles.figure, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
            <Text style={[styles.small, { color: theme.colors.textSecondary }]}>{f.label}</Text>
            <Text style={[styles.value, { color: f.color }]}>{f.value}</Text>
          </View>
        ))}
      </View>

      <SettingsCard title="Entries">
        {items.length === 0 && <Text style={{ color: theme.colors.textSecondary }}>Nothing is waiting. Everything is on the server.</Text>}
        {items.map((item, i) => {
          const status = STATUS[item.status] ?? UNKNOWN_STATUS;
          return (
            <View key={item.id} style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: theme.colors.divider }]}>
              <View style={styles.text}>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, { color: theme.colors.text }]}>
                    {OPERATION[item.operation] || item.operation} {nameOf(item)}
                  </Text>
                  <Text style={[styles.badge, { color: status.color, backgroundColor: status.color + '1F' }]}>{status.label}</Text>
                </View>
                <Text style={[styles.small, { color: theme.colors.textSecondary }]}>
                  No. {String(item.entityId)} · {formatDate(item.createdAt)}
                  {item.retryCount > 0 ? ` · tried ${item.retryCount} times` : ''}
                </Text>
                {!!item.lastError && <Text style={[styles.small, { color: status.color }]}>{item.lastError}</Text>}
              </View>
              {item.status === 'FAILED' && <AppButton title="Retry" size="small" variant="outline" onPress={() => void retryItem(item)} />}
              <AppButton title="Remove" size="small" variant="text" textStyle={{ color: theme.colors.error }} onPress={() => removeItem(item)} />
            </View>
          );
        })}
      </SettingsCard>
    </SettingsPage>
  );
};

const styles = StyleSheet.create({
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  figure: { flexGrow: 1, flexBasis: 140, borderWidth: 1, borderRadius: 12, padding: 14 },
  value: { fontSize: 19, fontWeight: '700', marginTop: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingTop: 10 },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: 220 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  name: { fontSize: 14, fontWeight: '600' },
  small: { fontSize: 12, lineHeight: 18 },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
});
