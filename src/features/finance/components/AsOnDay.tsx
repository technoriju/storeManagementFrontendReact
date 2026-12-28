import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../shared/theme/theme';
import { getLocalDateString, showDate } from '../../../shared/utils/dateUtils';
import { financialYearOf } from '../../../shared/utils/financialYear';

/** The day an account report is for: now, or the end of one of the last two financial years. */
export const AsOnDay = ({ value, onChange }: { value: string; onChange: (day: string) => void }) => {
  const theme = useTheme();
  const today = getLocalDateString();
  const year = financialYearOf();
  return (
    <View style={styles.row}>
      {[today, `${year}-03-31`, `${year - 1}-03-31`].map((day) => {
        const active = day === value;
        return (
          <Pressable
            key={day}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            onPress={() => onChange(day)}
            style={[
              styles.day,
              { borderColor: active ? theme.colors.primary : theme.colors.border, backgroundColor: active ? theme.colors.primary : theme.colors.surface },
            ]}
          >
            <Text style={[styles.text, { color: active ? '#FFFFFF' : theme.colors.text }]}>{day === today ? 'Today' : showDate(day)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  day: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, borderWidth: 1 },
  text: { fontSize: 13, fontWeight: '600' },
});
