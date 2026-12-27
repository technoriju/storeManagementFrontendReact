import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, Trash2, Undo2 } from 'lucide-react-native';
import { stockTransferRepository } from '../../../core/repositories/StockTransferRepository';
import { getWarehouseStock } from '../../../core/repositories/warehouseStock';
import { useSyncStore } from '../../../core/sync/useSyncStore';
import { StockTransfer } from '../../../types/models';
import { AdvancedTable } from '../../../shared/components/data-display/AdvancedTable';
import { SyncBadge } from '../../../shared/components/data-display/SyncBadge';
import { AppDialog } from '../../../shared/components/feedback/AppDialog';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { ProductSearchSelect } from '../../../shared/components/inputs/ProductSearchSelect';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { useTheme } from '../../../shared/theme/theme';
import { dateError, getLocalDateString, showDate } from '../../../shared/utils/dateUtils';
import { formatApiErrorMessage } from '../../../shared/utils/errorUtils';
import { Product } from '../../products/types';
import { useUnits } from '../../units/api/useUnit';
import { useSubUnits } from '../../sub_units/api/useSubUnit';
import { RecordDialog } from '../../settings/components/RecordDialog';
import { Notice } from '../../settings/components/SettingsKit';
import { useWarehouses } from '../../settings/api/useMasters';
import { STOCK_QUERY_KEY, STOCK_TRANSACTIONS_KEY } from '../api/useStock';

interface Line {
  product: Product;
  quantity: string;
  unitType: 'base' | 'sub';
}

const KEY = ['stock_transfers'];

const baseQuantityOf = (l: Line) =>
  Number((l.unitType === 'sub' ? Number(l.quantity) / Number(l.product.conversionRate) : Number(l.quantity)).toFixed(4)) || 0;
const goodsOf = (t: StockTransfer) => t.items.map((i) => `${i.productName}: ${i.quantity} ${i.unit || ''}`.trim()).join(', ');

export const StockTransferScreen = ({ onOpenWarehouses }: { onOpenWarehouses?: () => void }) => {
  const theme = useTheme();
  const { isMobile } = useResponsive();
  const queryClient = useQueryClient();
  const { rows: warehouses, isLoading: warehousesLoading } = useWarehouses();
  const [open, setOpen] = useState(false);
  const [undo, setUndo] = useState<StockTransfer | null>(null);
  const [search, setSearch] = useState('');

  const { data: transfers = [], isLoading, refetch } = useQuery({
    queryKey: KEY,
    queryFn: () => stockTransferRepository.fetchFromApi().catch(() => stockTransferRepository.getAll()),
  });
  // A transfer gets its final number when it is synced
  const lastSyncedAt = useSyncStore((s) => s.lastSyncedAt);
  useEffect(() => {
    if (lastSyncedAt) void refetch();
  }, [lastSyncedAt, refetch]);
  const onSuccess = () => {
    for (const queryKey of [KEY, STOCK_QUERY_KEY, STOCK_TRANSACTIONS_KEY, ['products']]) void queryClient.invalidateQueries({ queryKey });
  };
  const remove = useMutation({ mutationFn: (id: number) => stockTransferRepository.delete(id), onSuccess });

  const onlyOne = !warehousesLoading && warehouses.length < 2;
  const q = search.trim().toLowerCase();
  const shown = transfers.filter((t) =>
    `${t.fromWarehouseName} ${t.toWarehouseName} ${t.notes || ''} ${goodsOf(t)}`.toLowerCase().includes(q),
  );

  const route = (t: StockTransfer) => (
    <View style={styles.route}>
      <Text style={[styles.strong, { color: theme.colors.text }]}>{t.fromWarehouseName}</Text>
      <ArrowRight size={14} color={theme.colors.textSecondary} />
      <Text style={[styles.strong, { color: theme.colors.text }]}>{t.toWarehouseName}</Text>
    </View>
  );
  const undoButton = (t: StockTransfer) => (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Undo transfer" onPress={() => setUndo(t)} style={styles.icon}>
      <Undo2 size={16} color={theme.colors.error} />
    </TouchableOpacity>
  );

  return (
    <View style={[styles.page, { backgroundColor: theme.colors.background, padding: isMobile ? 8 : 16 }]}>
      {onlyOne && (
        <Notice>
          Goods can be moved when there are two warehouses.{' '}
          {onOpenWarehouses && (
            <Text style={{ color: theme.colors.primary, fontWeight: '600' }} onPress={onOpenWarehouses}>
              Add a warehouse
            </Text>
          )}
        </Notice>
      )}
      <View style={styles.table}>
        <AdvancedTable
          title="Stock Transfer"
          subtitle="Move goods between warehouses. The total stock stays the same."
          headerActions={
            <AppButton
              title="New transfer"
              size="small"
              icon={<Plus size={15} color="#FFFFFF" />}
              disabled={warehouses.length < 2}
              onPress={() => setOpen(true)}
            />
          }
          data={shown}
          isLoading={isLoading}
          onSearch={setSearch}
          searchPlaceholder="Search warehouse or product..."
          hasCheckbox={false}
          columns={[
            { key: 'transferDate', title: 'Date', width: 110, render: (v: string) => <Text style={{ color: theme.colors.text }}>{showDate(v)}</Text> },
            { key: 'fromWarehouseName', title: 'From and to', flex: 1.4, minWidth: 220, render: (_: any, t: StockTransfer) => route(t) },
            {
              key: 'items',
              title: 'Goods',
              flex: 2,
              minWidth: 220,
              render: (_: any, t: StockTransfer) => <Text style={{ color: theme.colors.text }}>{goodsOf(t)}</Text>,
            },
            { key: 'notes', title: 'Note', flex: 1, minWidth: 120 },
            { key: 'syncStatus', title: 'Sync', width: 90, render: (value: string) => <SyncBadge status={value} /> },
            { key: 'undo', title: '', width: 60, render: (_: any, t: StockTransfer) => undoButton(t) },
          ]}
          renderMobileCard={(t: StockTransfer) => (
            <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
              <View style={styles.cardHead}>
                {route(t)}
                <SyncBadge status={t.syncStatus} />
              </View>
              <Text style={{ color: theme.colors.text }}>{goodsOf(t)}</Text>
              {!!t.notes && <Text style={{ color: theme.colors.textSecondary }}>{t.notes}</Text>}
              <View style={styles.cardHead}>
                <Text style={{ color: theme.colors.textSecondary }}>{showDate(t.transferDate)}</Text>
                {undoButton(t)}
              </View>
            </View>
          )}
        />
      </View>

      {open && <TransferDialog warehouses={warehouses} onSaved={onSuccess} onClose={() => setOpen(false)} />}
      {undo && (
        <RecordDialog title="Undo this transfer?" saveLabel="Undo transfer" onSave={() => remove.mutateAsync(undo.id)} onClose={() => setUndo(null)}>
          <Text style={{ color: theme.colors.text, lineHeight: 20 }}>
            {goodsOf(undo)} {undo.items.length > 1 ? 'go' : 'goes'} back from {undo.toWarehouseName} to {undo.fromWarehouseName}.
          </Text>
        </RecordDialog>
      )}
    </View>
  );
};

interface DialogProps {
  warehouses: { id: number; name: string; isDefault?: boolean }[];
  onSaved: () => void;
  onClose: () => void;
}

const TransferDialog = ({ warehouses, onSaved, onClose }: DialogProps) => {
  const theme = useTheme();
  const { isMobile } = useResponsive();
  // A product read from this device carries only the ids of its units
  const { data: units = [] } = useUnits();
  const { data: subUnits = [] } = useSubUnits();
  const baseUnitOf = (p: Product) => {
    const unit = p.baseUnit || units.find((u) => Number(u.id) === Number(p.unitId || p.baseUnitId));
    return unit?.shortName || unit?.name || p.baseUnitName || p.unit || 'pcs';
  };
  const subUnitOf = (p: Product) =>
    Number(p.conversionRate) > 1
      ? p.subUnit?.name || p.subUnitName || subUnits.find((u) => Number(u.id) === Number(p.subUnitId || p.subunitId))?.name
      : undefined;
  const unitOf = (l: Line) => (l.unitType === 'sub' ? subUnitOf(l.product) : baseUnitOf(l.product));
  const standard = warehouses.find((w) => w.isDefault) || warehouses[0];
  const [from, setFrom] = useState(standard.id);
  const [to, setTo] = useState(warehouses.find((w) => w.id !== standard.id)!.id);
  const [date, setDate] = useState(getLocalDateString());
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [stock, setStock] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void getWarehouseStock(from).then(setStock);
  }, [from]);

  const options = warehouses.map((w) => ({ label: w.name, value: w.id }));
  const nameOf = (id: number) => warehouses.find((w) => w.id === id)?.name;
  const here = (l: Line) => stock[Number(l.product.id)] || 0;
  const change = (index: number, part: Partial<Line>) => setLines((all) => all.map((l, i) => (i === index ? { ...l, ...part } : l)));

  const problem = () => {
    if (from === to) return 'Choose two different warehouses';
    const wrongDate = dateError(date);
    if (wrongDate) return wrongDate;
    if (lines.length === 0) return 'Add at least one product';
    for (const l of lines) {
      if (!(baseQuantityOf(l) > 0)) return `Enter how much of ${l.product.name} is moved`;
      if (baseQuantityOf(l) > here(l)) return `${nameOf(from)} has only ${here(l)} ${baseUnitOf(l.product)} of ${l.product.name}`;
    }
    return '';
  };

  const save = async () => {
    const wrong = problem();
    setError(wrong);
    if (wrong) return;
    setBusy(true);
    try {
      await stockTransferRepository.create({
        fromWarehouseId: from,
        toWarehouseId: to,
        fromWarehouseName: nameOf(from),
        toWarehouseName: nameOf(to),
        transferDate: date,
        notes: notes.trim() || undefined,
        items: lines.map((l) => ({
          productId: Number(l.product.id),
          productName: l.product.name,
          quantity: Number(l.quantity),
          unitType: l.unitType,
          unit: unitOf(l),
          baseQuantity: baseQuantityOf(l),
        })),
      });
      onSaved();
      onClose();
    } catch (e: any) {
      setError(formatApiErrorMessage(e, 'Not saved'));
      setBusy(false);
    }
  };

  return (
    <AppDialog
      visible
      title="New stock transfer"
      maxWidth={680}
      onClose={onClose}
      actions={
        <>
          <AppButton title="Cancel" variant="outline" onPress={onClose} />
          <AppButton title="Move goods" onPress={() => void save()} isLoading={busy} />
        </>
      }
    >
      <View style={[styles.fields, isMobile && styles.fieldsPhone]}>
        <AppSelect label="From" value={from} options={options} onSelect={setFrom} containerStyle={styles.field} />
        <AppSelect label="To" value={to} options={options} onSelect={setTo} containerStyle={styles.field} />
        <AppInput label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" containerStyle={styles.field} />
      </View>
      <View style={styles.search}>
        <ProductSearchSelect
          label="Products"
          onSelectProduct={(product) =>
            setLines((all) =>
              all.some((l) => String(l.product.id) === String(product.id)) ? all : [...all, { product, quantity: '', unitType: 'base' }],
            )
          }
        />
      </View>
      <ScrollView style={styles.lines} nestedScrollEnabled>
        {lines.map((l, i) => {
          const short = baseQuantityOf(l) > here(l);
          const sub = subUnitOf(l.product);
          return (
            <View key={l.product.id} style={[styles.line, { borderColor: theme.colors.border }]}>
              <View style={styles.lineName}>
                <Text style={[styles.strong, { color: theme.colors.text }]}>{l.product.name}</Text>
                <Text style={{ fontSize: 12, color: short ? theme.colors.error : theme.colors.textSecondary }}>
                  {here(l)} {baseUnitOf(l.product)} in {nameOf(from)}
                </Text>
              </View>
              <AppInput
                accessibilityLabel={`Quantity of ${l.product.name}`}
                value={l.quantity}
                onChangeText={(quantity: string) => change(i, { quantity })}
                keyboardType="decimal-pad"
                placeholder="0"
                containerStyle={styles.quantity}
              />
              {sub ? (
                <AppSelect
                  value={l.unitType}
                  options={[
                    { label: baseUnitOf(l.product), value: 'base' },
                    { label: sub, value: 'sub' },
                  ]}
                  onSelect={(unitType) => change(i, { unitType })}
                  containerStyle={styles.unit}
                />
              ) : (
                <Text style={[styles.unitText, { color: theme.colors.textSecondary }]}>{baseUnitOf(l.product)}</Text>
              )}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Remove ${l.product.name}`}
                onPress={() => setLines((all) => all.filter((_, n) => n !== i))}
                style={styles.icon}
              >
                <Trash2 size={16} color={theme.colors.error} />
              </TouchableOpacity>
            </View>
          );
        })}
      </ScrollView>
      <AppInput label="Note" value={notes} onChangeText={setNotes} placeholder="Optional" />
      {!!error && <Notice kind="error">{error}</Notice>}
    </AppDialog>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, gap: 12 },
  table: { flex: 1 },
  route: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flexShrink: 1 },
  strong: { fontSize: 14, fontWeight: '600' },
  icon: { padding: 8 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 6 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  fields: { flexDirection: 'row', gap: 12 },
  fieldsPhone: { flexDirection: 'column', gap: 0 },
  field: { flex: 1 },
  search: { zIndex: 100, marginBottom: 10 },
  lines: { maxHeight: 260, marginBottom: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 6 },
  lineName: { flex: 1 },
  quantity: { width: 84, marginBottom: 0 },
  unit: { width: 100, marginBottom: 0 },
  unitText: { width: 60, fontSize: 13 },
});
