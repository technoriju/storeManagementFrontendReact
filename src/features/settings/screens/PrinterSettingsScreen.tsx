import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
import { Eye, Printer } from 'lucide-react-native';
import { useTheme } from '../../../shared/theme/theme';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { printHtmlViaIframe, ReceiptPrintPreviewModal } from '../../pos/components/ReceiptPrintPreviewModal';
import { useInvoiceSettingsStore } from '../store/invoiceSettings.store';
import { ChoiceCards, Segmented, SettingsCard, SettingsPage } from '../components/SettingsKit';
import { BillKind, billHtml, PAPER_SIZES, sampleBill } from '../utils/sampleBill';

export const PrinterSettingsScreen = () => {
  const theme = useTheme();
  const { settings, updateSetting } = useInvoiceSettingsStore();
  const [kind, setKind] = useState<BillKind>('retail');
  const [showBill, setShowBill] = useState(false);

  const printTest = () => {
    if (Platform.OS !== 'web') {
      Alert.alert('Test bill', 'Printing works in the web version. Here you can look at the bill.');
      return;
    }
    printHtmlViaIframe(billHtml(sampleBill(kind), settings, settings.paperSize, kind));
  };

  return (
    <SettingsPage title="Printers" description="Only for this device, because every counter can have another printer. A choice is saved at once.">
      <SettingsCard title="Paper size" hint="Bills open and print in this size. It can still be changed for a single bill.">
        <ChoiceCards options={PAPER_SIZES} value={settings.paperSize} onChange={(v) => updateSetting('paperSize', v)} />
      </SettingsCard>

      <SettingsCard title="Colour">
        <ChoiceCards
          options={[
            { value: 'bw', label: 'Black and white', hint: 'Sharp on every printer, saves ink' },
            { value: 'color', label: 'Colour', hint: 'Coloured title, status and total' },
          ]}
          value={settings.printColorMode}
          onChange={(v) => updateSetting('printColorMode', v)}
        />
      </SettingsCard>

      <SettingsCard title="Test print" hint="Prints a sample bill with invented goods. Nothing is saved.">
        <View style={styles.row}>
          <Segmented options={[{ value: 'retail', label: 'Retail' }, { value: 'wholesale', label: 'Wholesale' }]} value={kind} onChange={setKind} />
          <AppButton title="Print test bill" icon={<Printer size={15} color={theme.colors.background} />} onPress={printTest} />
          <AppButton title="Look at it first" variant="outline" icon={<Eye size={15} color={theme.colors.primary} />} onPress={() => setShowBill(true)} />
        </View>
      </SettingsCard>

      <ReceiptPrintPreviewModal
        visible={showBill}
        data={showBill ? sampleBill(kind) : null}
        initialFormat={settings.paperSize}
        initialCustomerType={kind}
        initialColorMode={settings.printColorMode}
        onClose={() => setShowBill(false)}
      />
    </SettingsPage>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
});
