import React, { useState } from 'react';
import { View, StyleSheet, Text, Pressable } from 'react-native';
import { RefreshCw } from 'lucide-react-native';
import { useTheme } from '../../../shared/theme/theme';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { AdvancedTable } from '../../../shared/components/data-display/AdvancedTable';
import { ExportButtons } from '../../../shared/components/data-display/ExportButtons';
import { getLocalDateString, showDate } from '../../../shared/utils/dateUtils';
import { AsOnDay } from '../components/AsOnDay';
import { useBalanceSheet } from '../api/useAccountingReports';

const rupees = (n: any) => {
  const value = Number(n || 0);
  const text = Math.abs(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}₹${text}`;
};

export const BalanceSheetScreen = () => {
  const theme = useTheme();
  const { isMobile } = useResponsive();
  const [day, setDay] = useState(getLocalDateString());
  const { data, isLoading, isError, refetch } = useBalanceSheet(day);

  const rows: any[] = (!isError && data?.data) || [];
  const isTotal = (row: any) => row.type === 'Total';
  const cards = [
    { label: 'Total Assets', value: data?.summary?.totalAssets, color: '#1E40AF' },
    { label: 'Total Liabilities', value: data?.summary?.totalLiabilities, color: '#DC2626' },
    { label: 'Equity (Assets - Liabilities)', value: data?.summary?.netEquity, color: '#15803D' },
  ];

  const columns = [
    {
      key: 'category',
      title: 'Section',
      width: 130,
      render: (value: string) => <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>{value}</Text>,
    },
    {
      key: 'item',
      title: 'Account',
      flex: 2.5,
      minWidth: 220,
      render: (value: string, row: any) => (
        <Text style={{ color: theme.colors.text, fontWeight: isTotal(row) ? '700' : '500', fontSize: 14 }}>{value}</Text>
      ),
    },
    {
      key: 'amount',
      title: 'Amount (₹)',
      flex: 1.5,
      minWidth: 140,
      render: (value: number, row: any) => (
        <Text style={{ color: value < 0 ? '#DC2626' : theme.colors.text, fontWeight: isTotal(row) ? '700' : '500', fontSize: 14 }}>
          {rupees(value)}
        </Text>
      ),
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.header, isMobile && styles.headerMobile]}>
        <View>
          <Text style={[styles.title, { color: theme.colors.text }]}>Balance Sheet</Text>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 13, marginTop: 2 }}>
            {isError
              ? 'Could not be loaded. It needs the server: check the connection and refresh.'
              : `What the shop owns and owes on ${showDate(day)}`}
          </Text>
        </View>
        <View style={styles.actions}>
          <ExportButtons
            title={`Balance Sheet on ${showDate(day)}`}
            columns={[
              { key: 'category', title: 'Section' },
              { key: 'item', title: 'Account' },
              { key: 'amount', title: 'Amount', align: 'right' },
            ]}
            getRows={() => rows}
          />
          <Pressable
            style={[styles.iconButton, { borderColor: theme.colors.border }]}
            onPress={() => refetch()}
            accessibilityLabel="Refresh"
          >
            <RefreshCw size={16} color={theme.colors.text} />
          </Pressable>
        </View>
      </View>

      <AsOnDay value={day} onChange={setDay} />

      <View style={[styles.cards, isMobile && styles.cardsMobile]}>
        {cards.map((c) => (
          <View key={c.label} style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>{c.label}</Text>
            <Text style={{ color: c.color, fontSize: 16, fontWeight: '700', marginTop: 2 }}>{isError ? '-' : rupees(c.value)}</Text>
          </View>
        ))}
      </View>

      <View style={styles.table}>
        <AdvancedTable columns={columns} data={rows} isLoading={isLoading} searchPlaceholder="Search account..." />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  headerMobile: { flexDirection: 'column', alignItems: 'flex-start', gap: 12 },
  title: { fontSize: 22, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8 },
  iconButton: { width: 36, height: 36, borderWidth: 1, borderRadius: 6, justifyContent: 'center', alignItems: 'center' },
  cards: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  cardsMobile: { flexWrap: 'wrap' },
  card: { flex: 1, minWidth: 140, padding: 12, borderRadius: 10, borderWidth: 1 },
  table: { flex: 1 },
});
