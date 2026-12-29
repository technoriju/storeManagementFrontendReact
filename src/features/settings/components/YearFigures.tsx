import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../shared/theme/theme';

export interface Figure {
  group: string;
  item: string;
  amount: number;
}

const rupees = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Totals of a year and its Balance Sheet. `now` = the same counted again: a figure that changed since closing is marked. */
export const YearFigures = ({ figures, now }: { figures: Figure[]; now?: Figure[] }) => {
  const theme = useTheme();
  return (
    <View style={styles.table}>
      {figures.map((f, i) => {
        const today = now?.find((n) => n.group === f.group && n.item === f.item)?.amount ?? f.amount;
        const strong = f.item.startsWith('TOTAL') || f.item === 'Net profit';
        const color = theme.colors.text;
        return (
          <View key={`${f.group}-${f.item}`}>
            {f.group !== figures[i - 1]?.group && <Text style={[styles.group, { color: theme.colors.textSecondary }]}>{f.group}</Text>}
            <View style={[styles.row, { borderTopColor: theme.colors.divider }]}>
              <Text style={[styles.item, { color }, strong && styles.strong]}>{f.item}</Text>
              <View>
                <Text style={[styles.amount, { color }, strong && styles.strong]}>{rupees(f.amount)}</Text>
                {today !== f.amount && <Text style={[styles.amount, { color: theme.colors.error }]}>now {rupees(today)}</Text>}
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  table: { maxWidth: 620 },
  group: { fontSize: 12, fontWeight: '700', marginTop: 12, marginBottom: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 6, borderTopWidth: 1 },
  item: { flex: 1, fontSize: 14 },
  amount: { fontSize: 14, textAlign: 'right' },
  strong: { fontWeight: '700' },
});
