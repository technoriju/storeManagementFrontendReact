import { GST_STATES } from '../../../shared/utils/gstStates';
import { BusinessProfile, gstStateCode, taxIdsOf } from '../store/invoiceSettings.store';

export type ProfileErrors = Partial<Record<keyof BusinessProfile, string>>;

const RULES: Partial<Record<keyof BusinessProfile, [RegExp, string]>> = {
  email: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'This is not an email address'],
  pan: [/^[A-Z]{5}\d{4}[A-Z]$/, 'A PAN has 5 letters, 4 digits and 1 letter'],
  accountNumber: [/^\d{6,18}$/, 'An account number has 6 to 18 digits'],
  ifscCode: [/^[A-Z]{4}0[A-Z0-9]{6}$/, 'An IFSC has 11 characters, e.g. SBIN0001234'],
  upiId: [/^[\w.-]{2,}@[A-Za-z][A-Za-z0-9]+$/, 'A UPI ID looks like name@bank'],
};

export const profileErrors = (b: BusinessProfile): ProfileErrors => {
  const errors: ProfileErrors = {};
  if (!b.businessName?.trim()) errors.businessName = 'The bill needs a business name';
  if (b.gstin && !(gstStateCode(b.gstin) && GST_STATES[b.gstin.slice(0, 2)])) {
    errors.gstin = 'A GSTIN has 15 characters and starts with the state code, e.g. 19ABCDE1234F1Z5';
  }
  for (const [key, [pattern, message]] of Object.entries(RULES) as [keyof BusinessProfile, [RegExp, string]][]) {
    if (b[key] && !pattern.test(String(b[key]))) errors[key] = message;
  }
  return errors;
};

/** The profile as it is saved: codes in capitals, PAN and state as the GSTIN says */
export const cleanProfile = (b: BusinessProfile): BusinessProfile => {
  const trimmed = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, String(v ?? '').trim()])) as unknown as BusinessProfile;
  const profile = {
    ...trimmed,
    gstin: trimmed.gstin.replace(/\s/g, '').toUpperCase(),
    pan: trimmed.pan?.toUpperCase(),
    ifscCode: trimmed.ifscCode?.replace(/\s/g, '').toUpperCase(),
    accountNumber: trimmed.accountNumber?.replace(/\s/g, ''),
  };
  const code = gstStateCode(profile.gstin);
  return code ? { ...profile, ...taxIdsOf(profile), state: GST_STATES[code] || profile.state } : profile;
};
