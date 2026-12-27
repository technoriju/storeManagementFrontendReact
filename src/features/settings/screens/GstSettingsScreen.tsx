import React, { useState } from 'react';
import { Text } from 'react-native';
import { Plus } from 'lucide-react-native';
import { TaxRate } from '../../../types/models';
import { useTheme } from '../../../shared/theme/theme';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { GST_STATES } from '../../../shared/utils/gstStates';
import { gstStateCode, useInvoiceSettingsStore } from '../store/invoiceSettings.store';
import { useTaxRates } from '../api/useMasters';
import { FieldRow, Notice, SaveBar, SettingsCard, SettingsPage, SettingToggle, useDraft } from '../components/SettingsKit';
import { RecordDialog, RecordRows } from '../components/RecordDialog';

type RateForm = { id?: number; name: string; rate: string; active: boolean };

export const isHsn = (text: string) => /^(\d{4}|\d{6}|\d{8})$/.test(text);

export const GstSettingsScreen = ({ onNavigate }: { onNavigate: (routeId: string) => void }) => {
  const theme = useTheme();
  const { settings, gst, savedKeys, saveShared } = useInvoiceSettingsStore();
  const { draft, dirty, set, reset } = useDraft(gst);
  const { rows, isLoading, save, remove } = useTaxRates();
  const [form, setForm] = useState<RateForm | null>(null);
  const [deleting, setDeleting] = useState<TaxRate | null>(null);

  const rates = [...rows].sort((a, b) => a.rate - b.rate);
  const active = rates.filter((r) => r.status === 'ACTIVE');
  const ownState = gstStateCode(settings.businessProfile.gstin);
  const hsnError = draft.defaultHsn && !isHsn(draft.defaultHsn) ? 'An HSN code has 4, 6 or 8 digits' : undefined;

  const saveRate = async () => {
    const rate = Number(form!.rate);
    if (!form!.rate.trim() || !(rate >= 0 && rate <= 100)) throw new Error('Enter a rate between 0 and 100');
    await save({ id: form!.id, name: form!.name.trim() || `GST ${rate}%`, rate, status: form!.active ? 'ACTIVE' : 'INACTIVE' });
  };

  return (
    <SettingsPage
      title="GST"
      description="Rates and rules for new products and new bills. Saved bills never change."
      footer={
        <SaveBar
          dirty={dirty}
          savedBefore={savedKeys.includes('gst_settings')}
          onDiscard={reset}
          onSave={async () => {
            if (hsnError) throw new Error(hsnError);
            await saveShared('gst_settings', draft);
            reset();
          }}
        />
      }
    >
      <SettingsCard
        title="Your GST registration"
        action={<AppButton title="Change" size="small" variant="outline" onPress={() => onNavigate('business')} />}
      >
        <Text style={{ color: theme.colors.text, fontSize: 14 }}>
          {ownState
            ? `${settings.businessProfile.gstin} · ${GST_STATES[ownState] || 'State'} (${ownState})`
            : 'No valid GSTIN in the Business Profile.'}
        </Text>
      </SettingsCard>

      <SettingsCard
        title="GST rates"
        hint="Offered in the product form. A rate that is switched off stays on the products that use it."
        action={
          <AppButton
            title="Add rate"
            size="small"
            icon={<Plus size={14} color={theme.colors.background} />}
            onPress={() => setForm({ name: '', rate: '', active: true })}
          />
        }
      >
        <RecordRows
          rows={rates}
          isLoading={isLoading}
          empty="No rates yet. Add the ones you use, for example 5, 12 and 18."
          name={(r) => `${r.rate}%`}
          details={(r) =>
            [r.name, `CGST ${r.rate / 2}% + SGST ${r.rate / 2}% or IGST ${r.rate}%`, r.productCount ? `used by ${r.productCount} product${r.productCount > 1 ? 's' : ''}` : '']
              .filter(Boolean)
              .join(' · ')
          }
          badge={(r) => (r.status === 'INACTIVE' ? 'Switched off' : undefined)}
          onEdit={(r) => setForm({ id: r.id, name: r.name, rate: String(r.rate), active: r.status === 'ACTIVE' })}
          onDelete={setDeleting}
        />
      </SettingsCard>

      <SettingsCard title="New products" hint="Filled in when you add a product; you can change it there.">
        <FieldRow>
          <AppSelect
            label="GST rate"
            value={String(draft.defaultRate)}
            options={[
              ...(active.some((r) => r.rate === 0) ? [] : [{ value: '0', label: 'No GST (0%)' }]),
              ...active.map((r) => ({ value: String(r.rate), label: `${r.name} (${r.rate}%)` })),
              ...(draft.defaultRate && !active.some((r) => r.rate === draft.defaultRate)
                ? [{ value: String(draft.defaultRate), label: `${draft.defaultRate}%` }]
                : []),
            ]}
            onSelect={(v: string) => set({ defaultRate: Number(v) || 0 })}
          />
          <AppInput
            label="HSN code"
            accessibilityLabel="Default HSN code"
            value={draft.defaultHsn}
            onChangeText={(t: string) => set({ defaultHsn: t.replace(/\D/g, '').slice(0, 8) })}
            placeholder="4, 6 or 8 digits, can stay empty"
            keyboardType="number-pad"
            error={hsnError}
          />
        </FieldRow>
        <SettingToggle
          label="Prices include GST"
          hint="The price you type is what the customer pays. Bills then show no separate GST for the product"
          value={draft.pricesIncludeGst}
          onChange={(v) => set({ pricesIncludeGst: v })}
        />
      </SettingsCard>

      <SettingsCard title="Customers and suppliers in another state">
        <SettingToggle
          label="Use IGST"
          hint="A new bill carries IGST instead of CGST and SGST when the GSTIN of the other side is from another state. The amount of tax is the same."
          value={draft.igstEnabled}
          onChange={(v) => set({ igstEnabled: v })}
        />
        {draft.igstEnabled && !ownState && (
          <Notice kind="warning">IGST works only when your own GSTIN is in the Business Profile.</Notice>
        )}
      </SettingsCard>

      {form && (
        <RecordDialog title={form.id ? 'Change GST rate' : 'Add GST rate'} onSave={saveRate} onClose={() => setForm(null)}>
          <AppInput
            label="Rate in % *"
            accessibilityLabel="Rate"
            value={form.rate}
            onChangeText={(t: string) => setForm({ ...form, rate: t.replace(/[^0-9.]/g, '') })}
            keyboardType="decimal-pad"
            autoFocus
          />
          <AppInput
            label="Name"
            accessibilityLabel="Rate name"
            value={form.name}
            onChangeText={(name: string) => setForm({ ...form, name })}
            placeholder={`GST ${form.rate || '18'}%`}
          />
          <SettingToggle label="In use" value={form.active} onChange={(v) => setForm({ ...form, active: v })} />
        </RecordDialog>
      )}
      {deleting && (
        <RecordDialog title="Delete GST rate" saveLabel="Delete" onSave={() => remove(deleting.id)} onClose={() => setDeleting(null)}>
          <Text style={{ color: theme.colors.text, fontSize: 14 }}>Delete {deleting.name} ({deleting.rate}%)?</Text>
        </RecordDialog>
      )}
    </SettingsPage>
  );
};
