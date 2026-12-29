import React from 'react';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { GST_STATES } from '../../../shared/utils/gstStates';
import { BusinessProfile, gstStateCode, useInvoiceSettingsStore } from '../store/invoiceSettings.store';
import { FieldRow, SaveBar, SettingsCard, SettingsPage, useDraft } from '../components/SettingsKit';
import { cleanProfile, profileErrors } from '../utils/businessProfile';

export const BusinessSettingsScreen = () => {
  const { settings, savedKeys, saveShared } = useInvoiceSettingsStore();
  const { draft, dirty, set, reset } = useDraft<BusinessProfile>(settings.businessProfile);
  const clean = cleanProfile(draft);
  const errors = profileErrors(clean);
  const fromGstin = Boolean(gstStateCode(clean.gstin));

  const field = (key: keyof BusinessProfile, label: string, more: object = {}) => (
    <AppInput
      label={label}
      accessibilityLabel={label}
      value={draft[key] || ''}
      onChangeText={(t: string) => set({ [key]: t })}
      error={errors[key]}
      {...more}
    />
  );

  return (
    <SettingsPage
      title="Business Profile"
      description="Printed at the top of every bill, on all devices."
      footer={
        <SaveBar
          dirty={dirty}
          savedBefore={savedKeys.includes('business_profile')}
          onDiscard={reset}
          onSave={async () => {
            if (Object.keys(errors).length > 0) throw new Error('Please correct the fields marked red');
            await saveShared('business_profile', clean);
            reset();
          }}
        />
      }
    >
      <SettingsCard title="Shop">
        <FieldRow>
          {field('businessName', 'Business name *')}
          {field('tagline', 'Line under the name')}
        </FieldRow>
        {field('address', 'Address')}
        <FieldRow>
          {field('phone', 'Phone')}
          {field('email', 'Email', { keyboardType: 'email-address', autoCapitalize: 'none' })}
        </FieldRow>
      </SettingsCard>

      <SettingsCard title="GST" hint="PAN and state are part of the GSTIN and are filled in from it.">
        <FieldRow>
          {field('gstin', 'GSTIN', { autoCapitalize: 'characters', maxLength: 15, placeholder: 'Empty if not registered' })}
          {fromGstin
            ? field('pan', 'PAN', { value: clean.pan, editable: false })
            : field('pan', 'PAN', { autoCapitalize: 'characters', maxLength: 10 })}
          <AppSelect
            label="State"
            value={fromGstin ? clean.stateCode : draft.stateCode}
            options={Object.entries(GST_STATES).map(([value, name]) => ({ value, label: `${name} (${value})` }))}
            onSelect={(code: string) => set({ stateCode: code, state: GST_STATES[code] || '' })}
            disabled={fromGstin}
            searchable
          />
        </FieldRow>
      </SettingsCard>

      <SettingsCard title="Bank and UPI" hint="The bank is printed on wholesale bills, the UPI ID makes the QR code.">
        <FieldRow>
          {field('bankName', 'Bank name')}
          {field('branch', 'Bank branch')}
        </FieldRow>
        <FieldRow>
          {field('accountNumber', 'Account number', { keyboardType: 'number-pad' })}
          {field('ifscCode', 'IFSC', { autoCapitalize: 'characters', maxLength: 11 })}
          {field('upiId', 'UPI ID', { autoCapitalize: 'none' })}
        </FieldRow>
      </SettingsCard>
    </SettingsPage>
  );
};
