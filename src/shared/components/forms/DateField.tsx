import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Calendar } from 'lucide-react-native';
import { useTheme } from '../../theme/theme';
import { getLocalDateString, showDate } from '../../utils/dateUtils';
import { DatePickerModal } from './DatePickerModal';

interface DateFieldProps {
  label?: string;
  /** YYYY-MM-DD */
  value: string;
  onChange: (value: string) => void;
  /** Days after this one cannot be picked */
  maxDate?: Date;
  disabled?: boolean;
  containerStyle?: any;
  accessibilityLabel?: string;
}

/** A date chosen from a calendar, never typed: a typed date was easy to get wrong */
export const DateField: React.FC<DateFieldProps> = ({
  label,
  value,
  onChange,
  maxDate,
  disabled,
  containerStyle,
  accessibilityLabel,
}) => {
  const theme = useTheme();
  const [open, setOpen] = useState(false);

  const [y, m, d] = String(value || '').split('-').map(Number);
  const selected = y && m && d ? new Date(y, m - 1, d) : new Date();

  return (
    <View style={[styles.container, { marginBottom: theme.spacing.md }, containerStyle]}>
      {label && (
        <Text style={{ color: theme.colors.text, marginBottom: theme.spacing.xs, fontWeight: theme.typography.weights.medium as any }}>
          {label}
        </Text>
      )}
      <TouchableOpacity
        style={[
          styles.box,
          {
            backgroundColor: disabled ? theme.colors.background : theme.colors.surface,
            borderColor: theme.colors.border,
            borderRadius: theme.borderRadius.md,
          },
        ]}
        onPress={() => setOpen(true)}
        disabled={disabled}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || label || 'Choose date'}
      >
        <Text style={{ color: disabled ? theme.colors.textSecondary : theme.colors.text }}>{showDate(value)}</Text>
        <Calendar size={18} color={theme.colors.textSecondary} />
      </TouchableOpacity>
      <DatePickerModal
        visible={open}
        selectedDate={selected}
        maxDate={maxDate}
        onSelectDate={(day) => onChange(getLocalDateString(day))}
        onClose={() => setOpen(false)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { width: '100%' },
  box: {
    borderWidth: 1,
    height: 40,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
