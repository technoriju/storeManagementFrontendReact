import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

export interface OpeningBalance {
  amount: string;
  /** The other way round: money paid in advance */
  advance: boolean;
}

export const NO_OPENING: OpeningBalance = { amount: '', advance: false };

export const openingFrom = (balance?: number): OpeningBalance =>
  balance ? { amount: String(Math.abs(balance)), advance: balance < 0 } : NO_OPENING;

/** Plus = due, minus = advance. Throws when the amount cannot be read. */
export function openingValue({ amount, advance }: OpeningBalance): number {
  const text = amount.trim();
  if (!text) return 0;
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(text)) throw new Error('Enter the opening balance as an amount, for example 1250.50');
  return advance ? -Number(text) : Number(text);
}

interface Props {
  value: OpeningBalance;
  onChange: (value: OpeningBalance) => void;
  dueLabel: string;
  advanceLabel: string;
  labelStyle: any;
  inputStyle: any;
}

/** What a customer or supplier owed on the day the shop started with this software. */
export const OpeningBalanceField = ({ value, onChange, dueLabel, advanceLabel, labelStyle, inputStyle }: Props) => (
  <View style={styles.field}>
    <Text style={labelStyle}>Opening Balance (₹)</Text>
    <TextInput
      style={inputStyle}
      accessibilityLabel="Opening balance"
      value={value.amount}
      onChangeText={(amount) => onChange({ ...value, amount })}
      keyboardType="decimal-pad"
      placeholder="0.00"
      placeholderTextColor="#999"
    />
    <View style={styles.choices}>
      {[false, true].map((advance) => {
        const active = value.advance === advance;
        return (
          <TouchableOpacity
            key={String(advance)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            onPress={() => onChange({ ...value, advance })}
            style={[styles.choice, active && styles.choiceActive]}
          >
            <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{advance ? advanceLabel : dueLabel}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
    <Text style={styles.hint}>Only what was open before the first bill in this software. Later bills and payments change the balance by themselves.</Text>
  </View>
);

const styles = StyleSheet.create({
  field: { marginBottom: 16 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  choice: { borderWidth: 1, borderColor: '#ddd', borderRadius: 6, paddingHorizontal: 12, paddingVertical: 8 },
  choiceActive: { borderColor: '#2563eb', backgroundColor: '#2563eb14' },
  choiceText: { fontSize: 13, color: '#333' },
  choiceTextActive: { color: '#2563eb', fontWeight: '600' },
  hint: { fontSize: 12, color: '#666', marginTop: 6 },
});
