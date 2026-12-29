import React, { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react-native';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../../shared/theme/theme';
import { AppDialog } from '../../../shared/components/feedback/AppDialog';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { formatApiErrorMessage } from '../../../shared/utils/errorUtils';
import { Notice } from './SettingsKit';

interface DialogProps {
  title: string;
  saveLabel?: string;
  onSave: () => Promise<unknown>;
  onClose: () => void;
  children: React.ReactNode;
}

/** Small form or question. Closes when the action worked, otherwise it shows why not. */
export const RecordDialog = ({ title, saveLabel = 'Save', onSave, onClose, children }: DialogProps) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await onSave();
      onClose();
    } catch (e: any) {
      setError(formatApiErrorMessage(e, 'Not saved'));
      setBusy(false);
    }
  };
  return (
    <AppDialog
      visible
      title={title}
      onClose={onClose}
      actions={
        <>
          <AppButton title="Cancel" variant="outline" onPress={onClose} />
          <AppButton title={saveLabel} onPress={() => void submit()} isLoading={busy} />
        </>
      }
    >
      {children}
      {!!error && <Notice kind="error">{error}</Notice>}
    </AppDialog>
  );
};

interface RowsProps<T> {
  rows: T[];
  isLoading: boolean;
  empty: string;
  name: (row: T) => string;
  details: (row: T) => string;
  badge?: (row: T) => string | undefined;
  onEdit: (row: T) => void;
  onDelete: (row: T) => void;
}

/** The records of a small table with edit and delete */
export function RecordRows<T extends { id: number }>({ rows, isLoading, empty, name, details, badge, onEdit, onDelete }: RowsProps<T>) {
  const theme = useTheme();
  if (isLoading) return <ActivityIndicator color={theme.colors.primary} />;
  if (rows.length === 0) return <Text style={[styles.details, { color: theme.colors.textSecondary }]}>{empty}</Text>;
  return (
    <View>
      {rows.map((row, i) => {
        const mark = badge?.(row);
        const text = details(row);
        return (
          <View key={row.id} style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: theme.colors.divider }]}>
            <View style={styles.text}>
              <View style={styles.nameRow}>
                <Text style={[styles.name, { color: theme.colors.text }]}>{name(row)}</Text>
                {!!mark && <Text style={[styles.badge, { color: theme.colors.primary, backgroundColor: theme.colors.primary + '1A' }]}>{mark}</Text>}
              </View>
              {!!text && <Text style={[styles.details, { color: theme.colors.textSecondary }]}>{text}</Text>}
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Edit ${name(row)}`} onPress={() => onEdit(row)} style={styles.icon}>
              <Pencil size={16} color={theme.colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Delete ${name(row)}`} onPress={() => onDelete(row)} style={styles.icon}>
              <Trash2 size={16} color={theme.colors.error} />
            </TouchableOpacity>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 10 },
  text: { flex: 1 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  name: { fontSize: 14, fontWeight: '600' },
  badge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, overflow: 'hidden' },
  details: { fontSize: 13, lineHeight: 18, marginTop: 1 },
  icon: { padding: 9 },
});
