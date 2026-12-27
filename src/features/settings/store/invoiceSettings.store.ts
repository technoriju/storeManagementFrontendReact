import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type PaperSize = '80mm' | '140x210mm' | 'halfA4Landscape';
export type DefaultPreviewType = 'receipt' | '140x210mm' | 'halfA4Landscape' | 'invoice';
export type TaxDisplay = 'exclusive' | 'none';

import { settingRepository } from '../../../core/repositories/SettingRepository';

export interface BusinessProfile {
  businessName: string;
  tagline?: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  pan?: string;
  state?: string;
  stateCode?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  branch?: string;
  upiId?: string;
}

export interface InvoiceSettings {
  defaultPreviewType: DefaultPreviewType;
  paperSize: PaperSize;
  taxDisplay: TaxDisplay;
  footerMessage: string;
  /** Empty = the standard text of each paper size */
  termsText: string;
  showSignature: boolean;
  showTerms: boolean;
  showBankDetails: boolean;
  showQrCode: boolean;
  printColorMode: 'bw' | 'color';
  businessProfile: BusinessProfile;
}

/** GST rules of the shop */
export interface GstSettings {
  /** IGST on new bills for a party in another state */
  igstEnabled: boolean;
  /** Suggested for new products */
  defaultRate: number;
  pricesIncludeGst: boolean;
  defaultHsn: string;
}

/** What the server keeps for every device */
export interface SharedSettings {
  business_profile: BusinessProfile;
  invoice_settings: Pick<InvoiceSettings, (typeof BILL_FIELDS)[number]>;
  gst_settings: GstSettings;
  payment_accounts: Record<string, number>;
}

interface InvoiceSettingsState {
  settings: InvoiceSettings;
  gst: GstSettings;
  /** Bank or cash account of each payment method, e.g. {"CASH": 1} */
  paymentAccounts: Record<string, number>;
  /** Shared settings that were saved once, here or on another device */
  savedKeys: string[];
  /** Paper and colour: only this device, because printers differ */
  updateSetting: (key: 'paperSize' | 'printColorMode' | 'defaultPreviewType', value: any) => void;
  setDefaultPreviewType: (type: DefaultPreviewType) => void;
  /** "Save" on a settings page: this device and, through the sync queue, all others */
  saveShared: <K extends keyof SharedSettings>(key: K, value: SharedSettings[K]) => Promise<void>;
  applyShared: (key: keyof SharedSettings, value: any) => void;
}

const BILL_FIELDS = [
  'taxDisplay',
  'footerMessage',
  'termsText',
  'showSignature',
  'showTerms',
  'showBankDetails',
  'showQrCode',
] as const;

export const billSettingsOf = (s: InvoiceSettings): SharedSettings['invoice_settings'] =>
  Object.fromEntries(BILL_FIELDS.map((k) => [k, s[k]])) as any;

const defaultBusinessProfile: BusinessProfile = {
  businessName: 'Tarama Enterprise',
  tagline: 'Wholesale & Retail Distributors',
  address: 'Hanidhara Mansatala(Saoraberia) Joypur, Howrah, West Bengal - 711401',
  phone: '+91 9732513820 / 8617633023',
  email: 'taramaenterprise41@gmail.com',
  gstin: '19BOBPP9698M1ZR',
  pan: 'BOBPP9698M',
  state: 'West Bengal',
  stateCode: '19',
  bankName: 'SBI Bank',
  accountNumber: '34184788509',
  ifscCode: 'SBIN0008923',
  branch: 'Thalia Branch',
  upiId: '8617633023@okbizaxis',
};

/** PAN and state code are part of the GSTIN, so a printed bill can never show ones that contradict it. */
export const taxIdsOf = (b: BusinessProfile): { pan: string; stateCode: string } =>
  /^\d{2}[A-Z]{5}\d{4}[A-Z]/i.test(b.gstin || '')
    ? { pan: b.gstin.slice(2, 12).toUpperCase(), stateCode: b.gstin.slice(0, 2) }
    : { pan: b.pan || '', stateCode: b.stateCode || '' };

const defaultSettings: InvoiceSettings = {
  defaultPreviewType: '140x210mm',
  paperSize: '140x210mm',
  taxDisplay: 'exclusive',
  footerMessage: 'Thank you for your business! Visit Again.',
  termsText: '',
  showSignature: true,
  showTerms: true,
  showBankDetails: true,
  showQrCode: true,
  printColorMode: 'bw',
  businessProfile: defaultBusinessProfile,
};

const defaultGst: GstSettings = { igstEnabled: true, defaultRate: 0, pricesIncludeGst: false, defaultHsn: '' };

export const useInvoiceSettingsStore = create<InvoiceSettingsState>()(
  persist(
    (set, get) => ({
      settings: defaultSettings,
      gst: defaultGst,
      paymentAccounts: {},
      savedKeys: [],
      saveShared: async (key, value) => {
        get().applyShared(key, value);
        await settingRepository.saveShared(key, value);
      },
      applyShared: (key, value) =>
        set((state) => ({
          savedKeys: [...new Set([...state.savedKeys, key])],
          ...(key === 'business_profile' ? { settings: { ...state.settings, businessProfile: value } } : {}),
          ...(key === 'invoice_settings' ? { settings: { ...state.settings, ...value } } : {}),
          ...(key === 'gst_settings' ? { gst: { ...defaultGst, ...value } } : {}),
          ...(key === 'payment_accounts' ? { paymentAccounts: value || {} } : {}),
        })),
      updateSetting: (key, value) =>
        set((state) => {
          const newSettings: InvoiceSettings = {
            ...state.settings,
            [key]: value,
          };
          if (key === 'paperSize') {
            const paperVal = value as PaperSize;
            if (paperVal === '140x210mm') {
              newSettings.defaultPreviewType = '140x210mm';
            } else if (paperVal === 'halfA4Landscape') {
              newSettings.defaultPreviewType = 'halfA4Landscape';
            } else if (paperVal === '80mm') {
              newSettings.defaultPreviewType = 'receipt';
            }
            settingRepository.set('paper_size', String(value)).catch(console.error);
            settingRepository.set('default_invoice_template', String(newSettings.defaultPreviewType)).catch(console.error);
          } else if (key === 'defaultPreviewType') {
            const typeVal = value as DefaultPreviewType;
            if (typeVal === '140x210mm') {
              newSettings.paperSize = '140x210mm';
            } else if (typeVal === 'halfA4Landscape' || typeVal === 'invoice') {
              newSettings.paperSize = 'halfA4Landscape';
            } else {
              newSettings.paperSize = '80mm';
            }
            settingRepository.set('default_invoice_template', String(typeVal)).catch(console.error);
            settingRepository.set('paper_size', String(newSettings.paperSize)).catch(console.error);
          } else if (key === 'printColorMode') {
            settingRepository.set('print_color_mode', String(value)).catch(console.error);
          }
          return { settings: newSettings };
        }),
      setDefaultPreviewType: (type: DefaultPreviewType) => {
        let paperSize: PaperSize = '80mm';
        if (type === '140x210mm') {
          paperSize = '140x210mm';
        } else if (type === 'halfA4Landscape' || type === 'invoice') {
          paperSize = 'halfA4Landscape';
        }

        // Persist to local SQLite DB settings table
        settingRepository.set('default_invoice_template', type).catch(console.error);
        settingRepository.set('paper_size', paperSize).catch(console.error);

        set((state) => ({
          settings: {
            ...state.settings,
            defaultPreviewType: type,
            paperSize,
          },
        }));
      },
    }),
    {
      name: 'billing_invoice_settings',
      storage: createJSONStorage(() => AsyncStorage),
      // Settings added in a newer version start with their default
      merge: (saved: any, current) => ({
        ...current,
        ...saved,
        settings: { ...current.settings, ...saved?.settings },
        gst: { ...current.gst, ...saved?.gst },
      }),
    }
  )
);

settingRepository.onShared = (key, value) => useInvoiceSettingsStore.getState().applyShared(key, value);

/** State code of a GSTIN (its first two digits); null when it is not a GSTIN. Same rule as on the server. */
export const gstStateCode = (gstin?: string | null): string | null => {
  const g = String(gstin || '').trim().toUpperCase();
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]{3}$/.test(g) ? g.slice(0, 2) : null;
};

/** A new bill to this party carries IGST. Without a valid GSTIN the party counts as inside the state. */
export const isInterStateParty = (partyGstin?: string | null): boolean => {
  const { gst, settings } = useInvoiceSettingsStore.getState();
  const own = gstStateCode(settings.businessProfile.gstin);
  const party = gstStateCode(partyGstin);
  return Boolean(gst.igstEnabled && own && party && own !== party);
};

export const initSettingsFromDb = async () => {
  try {
    const defaultTemplateRow = await settingRepository.get('default_invoice_template');
    const paperSizeRow = await settingRepository.get('paper_size');
    const printColorModeRow = await settingRepository.get('print_color_mode');

    if (defaultTemplateRow?.value) {
      useInvoiceSettingsStore.getState().setDefaultPreviewType(defaultTemplateRow.value as any);
    }
    if (paperSizeRow?.value) {
      useInvoiceSettingsStore.getState().updateSetting('paperSize', paperSizeRow.value as any);
    }
    if (printColorModeRow?.value) {
      useInvoiceSettingsStore.getState().updateSetting('printColorMode', printColorModeRow.value as any);
    }
  } catch (err) {
    console.error('Failed to load invoice settings from local SQLite DB:', err);
  }
};
