import { gstStateCode, isInterStateParty, useInvoiceSettingsStore } from '../src/features/settings/store/invoiceSettings.store';
import { cleanProfile, profileErrors } from '../src/features/settings/utils/businessProfile';

jest.mock('../src/core/repositories/SettingRepository', () => ({
  settingRepository: { set: jest.fn().mockResolvedValue(undefined), get: jest.fn().mockResolvedValue(null) },
}));

const own = '19ABCDE1234F1Z5';
const other = '27ABCDE1234F1Z5';
const state = (gstin: string, igstEnabled = true) => {
  const s = useInvoiceSettingsStore.getState();
  useInvoiceSettingsStore.setState({
    settings: { ...s.settings, businessProfile: { ...s.settings.businessProfile, gstin } },
    gst: { ...s.gst, igstEnabled },
  });
};

describe('IGST', () => {
  it('only between two valid GSTINs of different states, and only when switched on', () => {
    state(own);
    expect(isInterStateParty(other)).toBe(true);
    expect(isInterStateParty('19AAAAA0000A1Z1')).toBe(false);
    expect(isInterStateParty('')).toBe(false);
    expect(isInterStateParty('27XYZ')).toBe(false);
    state('');
    expect(isInterStateParty(other)).toBe(false);
    state(own, false);
    expect(isInterStateParty(other)).toBe(false);
  });

  it('reads the state code', () => {
    expect(gstStateCode(' 27abcde1234f1z5 ')).toBe('27');
    expect(gstStateCode('ABCDE')).toBeNull();
  });
});

describe('business profile', () => {
  const base = { ...useInvoiceSettingsStore.getState().settings.businessProfile, businessName: 'Shop' };

  it('takes PAN and state from the GSTIN', () => {
    expect(cleanProfile({ ...base, gstin: '27abcde1234f1z5' })).toMatchObject({
      gstin: other,
      pan: 'ABCDE1234F',
      stateCode: '27',
      state: 'Maharashtra',
    });
  });

  it('names the wrong fields', () => {
    const wrong = { ...base, businessName: ' ', gstin: '99', ifscCode: 'SBI', upiId: 'shop', email: 'a@b' };
    expect(Object.keys(profileErrors(cleanProfile(wrong))).sort()).toEqual(['businessName', 'email', 'gstin', 'ifscCode', 'upiId']);
  });
});
