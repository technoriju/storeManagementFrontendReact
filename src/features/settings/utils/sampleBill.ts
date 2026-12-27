import { getLocalDateString } from '../../../shared/utils/dateUtils';
import { generateReceiptHtml, ReceiptPaperFormat, ReceiptPrintData } from '../../pos/components/ReceiptPrintPreviewModal';
import { InvoiceSettings } from '../store/invoiceSettings.store';

export type BillKind = 'retail' | 'wholesale';

const line = (productName: string, hsn: string, unit: string, quantity: number, unitPrice: number, gst: number) => {
  const taxAmount = Number(((quantity * unitPrice * gst) / 100).toFixed(2));
  return { productName, hsn, unit, quantity, unitPrice, gst, taxAmount, total: quantity * unitPrice + taxAmount };
};

/** An invented bill to look at the layout. It is never saved. */
export const sampleBill = (kind: BillKind): ReceiptPrintData => {
  const items =
    kind === 'retail'
      ? [line('Sample Rice 1 kg', '1006', 'Kg', 2, 160, 5), line('Sample Oil 1 L', '1512', 'Bottle', 3, 200, 5)]
      : [line('Sample Flour 30 kg bag', '1101', 'Bag', 10, 950, 5), line('Sample Soap box', '3401', 'Box', 4, 1200, 18)];
  const sum = (key: 'taxAmount' | 'total') => Number(items.reduce((a, i) => a + i[key], 0).toFixed(2));
  const total = sum('total');
  const paid = kind === 'retail' ? total : 10000;
  return {
    invoiceNumber: 'SAMPLE-001',
    date: getLocalDateString(),
    customerName: kind === 'retail' ? 'Sample Customer' : 'Sample Traders',
    customerPhone: '90000 00000',
    customerAddress: kind === 'retail' ? '' : '1 Example Road',
    customerType: kind,
    biller: 'Cashier',
    items,
    subtotal: Number((total - sum('taxAmount')).toFixed(2)),
    discount: 0,
    gst: sum('taxAmount'),
    total,
    paid,
    due: Number((total - paid).toFixed(2)),
    paymentMethod: 'Cash',
  };
};

/** The HTML that is printed for a bill with these settings */
export const billHtml = (
  data: ReceiptPrintData,
  settings: InvoiceSettings,
  paperFormat: ReceiptPaperFormat,
  kind: BillKind,
  colorMode = settings.printColorMode,
) =>
  generateReceiptHtml({
    data,
    business: settings.businessProfile,
    settings,
    paperFormat,
    customerType: kind,
    colorMode,
    showBusinessInfo: true,
    showTaxBreakdown: settings.taxDisplay !== 'none',
    showBankDetails: settings.showBankDetails,
    showQrCode: settings.showQrCode,
    showTerms: settings.showTerms,
    showSignatures: settings.showSignature,
  });

export const PAPER_SIZES: { value: ReceiptPaperFormat; label: string; hint: string }[] = [
  { value: '80mm', label: '80 mm roll', hint: 'Receipt printer' },
  { value: '140x210mm', label: '140 × 210 mm', hint: 'Upright sheet (half A4)' },
  { value: 'halfA4Landscape', label: 'Half A4 landscape', hint: '210 × 148.5 mm, wide sheet' },
];
