import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, Platform } from 'react-native';
import { useTheme } from '../../../shared/theme/theme';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { ReceiptPaperFormat, ReceiptPrintPreviewModal } from '../../pos/components/ReceiptPrintPreviewModal';
import { billSettingsOf, useInvoiceSettingsStore } from '../store/invoiceSettings.store';
import { FieldRow, SaveBar, Segmented, SettingsCard, SettingsPage, SettingToggle, useDraft } from '../components/SettingsKit';
import { BillPreview } from '../components/BillPreview';
import { BillKind, billHtml, PAPER_SIZES, sampleBill } from '../utils/sampleBill';

const TERMS_LIMIT = 300;

export const InvoiceSettingsScreen = ({ onNavigate }: { onNavigate: (routeId: string) => void }) => {
  const theme = useTheme();
  const { windowWidth } = useResponsive();
  const { settings, savedKeys, saveShared } = useInvoiceSettingsStore();
  const { draft, dirty, set, reset } = useDraft(billSettingsOf(settings));

  const [kind, setKind] = useState<BillKind>('retail');
  const [paper, setPaper] = useState<ReceiptPaperFormat>(settings.paperSize);
  const [showBill, setShowBill] = useState(false);
  const bill = useMemo(() => sampleBill(kind), [kind]);
  const html = billHtml(bill, { ...settings, ...draft }, paper, kind);
  const sideBySide = windowWidth >= 1000;

  return (
    <SettingsPage
      title="Invoice"
      description="What is printed on a bill. The bill on this page is the one that comes out of the printer."
      footer={
        <SaveBar
          dirty={dirty}
          savedBefore={savedKeys.includes('invoice_settings')}
          onDiscard={reset}
          onSave={async () => {
            await saveShared('invoice_settings', { ...draft, footerMessage: draft.footerMessage.trim(), termsText: draft.termsText.trim() });
            reset();
          }}
        />
      }
    >
      <View style={sideBySide ? styles.columns : styles.previewFirst}>
        <View style={sideBySide ? styles.options : styles.stack}>
          <SettingsCard title="Shown on the bill">
            <SettingToggle
              label="GST lines"
              hint="CGST and SGST, or IGST for a customer in another state"
              value={draft.taxDisplay !== 'none'}
              onChange={(v) => set({ taxDisplay: v ? 'exclusive' : 'none' })}
            />
            <SettingToggle label="UPI QR code" hint="Needs a UPI ID in the Business Profile" value={draft.showQrCode} onChange={(v) => set({ showQrCode: v })} />
            <SettingToggle label="Bank details" hint="On wholesale bills, not on the 80 mm roll" value={draft.showBankDetails} onChange={(v) => set({ showBankDetails: v })} />
            <SettingToggle label="Signature line" hint="Not on the 80 mm roll" value={draft.showSignature} onChange={(v) => set({ showSignature: v })} />
            <SettingToggle label="Terms and closing message" value={draft.showTerms} onChange={(v) => set({ showTerms: v })} />
          </SettingsCard>

          <SettingsCard title="Texts">
            <AppInput
              label="Terms and conditions"
              accessibilityLabel="Terms and conditions"
              value={draft.termsText}
              onChangeText={(t: string) => set({ termsText: t.slice(0, TERMS_LIMIT) })}
              placeholder="Empty: the standard terms of each paper size"
              multiline
              numberOfLines={4}
              style={styles.textArea}
              containerStyle={styles.noMargin}
            />
            <Text style={[styles.small, { color: theme.colors.textSecondary }]}>
              One term per line. {draft.termsText.length} of {TERMS_LIMIT} characters.
            </Text>
            <AppInput
              label="Closing message (80 mm roll)"
              accessibilityLabel="Closing message"
              value={draft.footerMessage}
              onChangeText={(t: string) => set({ footerMessage: t.slice(0, 120) })}
              placeholder="Thank you for your business! Visit Again."
              containerStyle={styles.noMargin}
            />
          </SettingsCard>

          <SettingsCard title="More for the bill">
            <FieldRow>
              <Link text="Name, address, bank, UPI" target="Business Profile" onPress={() => onNavigate('business')} />
              <Link text="Paper size and colour" target="Printers" onPress={() => onNavigate('printers')} />
              <Link text="GST rates and IGST" target="GST" onPress={() => onNavigate('gst')} />
            </FieldRow>
          </SettingsCard>
        </View>

        <View style={sideBySide ? styles.preview : styles.stack}>
          <SettingsCard
            title="Preview"
            hint="Sample bill, with invented goods"
            action={
              Platform.OS === 'web' ? undefined : <AppButton title="Open the bill" size="small" variant="outline" onPress={() => setShowBill(true)} />
            }
          >
            <View style={styles.switches}>
              <Segmented options={[{ value: 'retail', label: 'Retail' }, { value: 'wholesale', label: 'Wholesale' }]} value={kind} onChange={setKind} />
              <Segmented options={PAPER_SIZES.map(({ value, label }) => ({ value, label }))} value={paper} onChange={setPaper} />
            </View>
            <BillPreview html={html} paperFormat={paper} />
          </SettingsCard>
        </View>
      </View>

      <ReceiptPrintPreviewModal
        visible={showBill}
        data={bill}
        initialFormat={paper}
        initialCustomerType={kind}
        onClose={() => setShowBill(false)}
      />
    </SettingsPage>
  );
};

const Link = ({ text, target, onPress }: { text: string; target: string; onPress: () => void }) => {
  const theme = useTheme();
  return (
    <TouchableOpacity accessibilityRole="link" onPress={onPress} style={styles.link}>
      <Text style={[styles.small, { color: theme.colors.textSecondary }]}>{text}</Text>
      <Text style={[styles.linkText, { color: theme.colors.primary }]}>{target} →</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  columns: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  stack: { gap: 16, width: '100%' },
  previewFirst: { gap: 16, width: '100%', flexDirection: 'column-reverse' },
  options: { width: 320, gap: 16 },
  preview: { flex: 1 },
  switches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  textArea: { height: 96, paddingTop: 10, paddingBottom: 10, textAlignVertical: 'top' },
  noMargin: { marginBottom: 0 },
  small: { fontSize: 12, lineHeight: 17 },
  link: { paddingVertical: 4 },
  linkText: { fontSize: 14, fontWeight: '600', marginTop: 1 },
});
