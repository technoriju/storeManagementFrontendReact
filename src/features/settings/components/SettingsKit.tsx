import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { useTheme } from '../../../shared/theme/theme';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { formatApiErrorMessage } from '../../../shared/utils/errorUtils';

/** The parts every settings page is built from, so that all of them look and work the same. */

interface PageProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const SettingsPage = ({ title, description, action, footer, children }: PageProps) => {
  const theme = useTheme();
  const { isMobile } = useResponsive();
  return (
    <View style={[styles.page, { backgroundColor: theme.colors.background }]}>
      <ScrollView style={styles.page} contentContainerStyle={[styles.content, isMobile && styles.contentMobile]} keyboardShouldPersistTaps="handled">
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <Text style={[styles.title, isMobile && styles.titleMobile, { color: theme.colors.text }]}>{title}</Text>
            {!!description && <Text style={[styles.description, { color: theme.colors.textSecondary }]}>{description}</Text>}
          </View>
          {action}
        </View>
        {children}
      </ScrollView>
      {footer}
    </View>
  );
};

interface CardProps {
  title?: string;
  hint?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  style?: any;
}

export const SettingsCard = ({ title, hint, action, children, style }: CardProps) => {
  const theme = useTheme();
  const { isMobile } = useResponsive();
  return (
    <View style={[styles.card, isMobile && styles.cardMobile, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }, style]}>
      {(!!title || !!action) && (
        <View style={styles.cardHeader}>
          <View style={styles.headerText}>
            <Text style={[styles.cardTitle, { color: theme.colors.text }]}>{title}</Text>
            {!!hint && <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>{hint}</Text>}
          </View>
          {action}
        </View>
      )}
      {children}
    </View>
  );
};

/** Fields side by side; one below the other where there is no room. */
export const FieldRow = ({ children }: { children: React.ReactNode }) => (
  <View style={styles.fieldRow}>
    {React.Children.toArray(children).map((child, i) => (
      <View key={i} style={styles.field}>{child}</View>
    ))}
  </View>
);

export const SettingToggle = ({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) => {
  const theme = useTheme();
  const web = { activeThumbColor: '#FFFFFF' } as any;
  return (
    <View style={styles.toggleRow}>
      <View style={styles.headerText}>
        <Text style={[styles.toggleLabel, { color: theme.colors.text }]}>{label}</Text>
        {!!hint && <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>{hint}</Text>}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: theme.colors.textDisabled, true: theme.colors.primary }}
        thumbColor="#FFFFFF"
        {...web}
      />
    </View>
  );
};

export interface Choice<T> {
  value: T;
  label: string;
  hint?: string;
}

/** Cards to choose one from */
export function ChoiceCards<T extends string>({ options, value, onChange }: { options: Choice<T>[]; value: T; onChange: (v: T) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.choices}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            onPress={() => onChange(o.value)}
            style={[
              styles.choice,
              { borderColor: active ? theme.colors.primary : theme.colors.border },
              active && { backgroundColor: theme.colors.primary + '14' },
            ]}
          >
            <View style={styles.choiceTop}>
              <Text style={[styles.choiceLabel, { color: theme.colors.text }]}>{o.label}</Text>
              {active && <CheckCircle2 size={17} color={theme.colors.primary} />}
            </View>
            {!!o.hint && <Text style={[styles.hint, { color: theme.colors.textSecondary }]}>{o.hint}</Text>}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** A small switch between views, e.g. Retail / Wholesale */
export function Segmented<T extends string>({ options, value, onChange }: { options: Choice<T>[]; value: T; onChange: (v: T) => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.segmented, { backgroundColor: theme.colors.background, borderColor: theme.colors.border }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o.value)}
            style={[styles.segment, active && { backgroundColor: theme.colors.primary }]}
          >
            <Text style={[styles.segmentText, { color: active ? '#FFFFFF' : theme.colors.textSecondary }]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export const Notice = ({ kind = 'info', children }: { kind?: 'info' | 'warning' | 'error'; children: React.ReactNode }) => {
  const theme = useTheme();
  const color = kind === 'error' ? theme.colors.error : kind === 'warning' ? '#D97706' : theme.colors.primary;
  return (
    <View style={[styles.notice, { backgroundColor: color + '14', borderColor: color + '55' }]}>
      <Text style={[styles.noticeText, { color: theme.colors.text }]}>{children}</Text>
    </View>
  );
};

/** The saved values with the changes made on the page; the page follows the saved values until something is changed. */
export function useDraft<T extends object>(saved: T) {
  const [changes, setChanges] = useState<Partial<T>>({});
  return {
    draft: { ...saved, ...changes } as T,
    dirty: (Object.keys(changes) as (keyof T)[]).some((k) => (changes[k] ?? '') !== (saved[k] ?? '')),
    set: (patch: Partial<T>) => setChanges((c) => ({ ...c, ...patch })),
    reset: () => setChanges({}),
  };
}

interface SaveBarProps {
  dirty: boolean;
  /** Saved once, here or on another device. Before that only this device knows the values. */
  savedBefore: boolean;
  onSave: () => Promise<void>;
  onDiscard: () => void;
}

export const SaveBar = ({ dirty, savedBefore, onSave, onDiscard }: SaveBarProps) => {
  const theme = useTheme();
  const { isMobile } = useResponsive();
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave();
      setJustSaved(true);
    } catch (e: any) {
      setError(formatApiErrorMessage(e, 'Not saved'));
    } finally {
      setSaving(false);
    }
  };

  const text = error
    ? error
    : dirty
    ? 'Unsaved changes'
    : justSaved
    ? 'Saved for all devices'
    : savedBefore
    ? 'All changes saved'
    : 'Not saved yet: only this device uses these values. Check them and press Save.';
  return (
    <View style={[styles.saveBar, isMobile && styles.saveBarMobile, { backgroundColor: theme.colors.surface, borderTopColor: theme.colors.border }]}>
      <Text style={[styles.saveText, { color: error ? theme.colors.error : dirty || !savedBefore ? '#D97706' : theme.colors.textSecondary }]}>{text}</Text>
      {dirty && <AppButton title="Discard" variant="outline" onPress={onDiscard} />}
      <AppButton title="Save" onPress={() => void save()} isLoading={saving} disabled={!dirty && savedBefore} />
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: 20, gap: 16, maxWidth: 1240, width: '100%' },
  contentMobile: { padding: 12, gap: 12 },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headerText: { flex: 1, minWidth: 180 },
  title: { fontSize: 22, fontWeight: '700' },
  titleMobile: { fontSize: 19 },
  description: { fontSize: 13, lineHeight: 19, marginTop: 3 },
  card: { borderWidth: 1, borderRadius: 12, padding: 18, gap: 12 },
  cardMobile: { padding: 14 },
  cardHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  hint: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  fieldRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 220 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 },
  toggleLabel: { fontSize: 14, fontWeight: '500' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  choice: { flexGrow: 1, flexShrink: 1, flexBasis: 200, borderWidth: 1.5, borderRadius: 10, padding: 14 },
  choiceTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 20 },
  choiceLabel: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  segmented: { flexDirection: 'row', alignSelf: 'flex-start', borderWidth: 1, borderRadius: 8, padding: 2 },
  segment: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  segmentText: { fontSize: 12, fontWeight: '600' },
  notice: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10 },
  noticeText: { fontSize: 13, lineHeight: 19 },
  saveBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1 },
  saveBarMobile: { paddingHorizontal: 12, paddingVertical: 10 },
  saveText: { flex: 1, fontSize: 13 },
});
