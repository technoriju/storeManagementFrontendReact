import { PurchaseOrder, Quotation } from '../../types/models';

interface Line {
  quantity: number;
  unitPrice: number;
  discount?: number;
  taxAmount?: number;
}

/** Quotations and orders keep the tax amount of a line, bills its rate. */
export function gstRateOfLine(line: Line, productGst?: number): number {
  const net = Number(line.quantity) * Number(line.unitPrice) - Number(line.discount || 0);
  const tax = Number(line.taxAmount || 0);
  if (!(net > 0) || !(tax > 0)) return 0;
  const rate = Number(productGst || 0);
  // The rate of the product, unless the document was made with another one
  if (rate > 0 && Math.abs((net * rate) / 100 - tax) < 0.011) return rate;
  return Number(((tax / net) * 100).toFixed(2));
}

/** A quotation or purchase order in the shape the bill forms load, so a new bill starts filled in. */
export function documentAsBill(doc: Quotation | PurchaseOrder, products: Array<{ id: number; gst?: number }>) {
  const items = (doc.items || []).map((item) => ({
    ...item,
    id: undefined,
    gst: gstRateOfLine(item, products.find((p) => Number(p.id) === Number(item.productId))?.gst),
  }));
  const lineDiscounts = items.reduce((sum, i) => sum + Number(i.discount || 0), 0);
  return {
    bill: {
      ...doc,
      discount: Number(doc.discount || 0) + lineDiscounts,
      total: Number(doc.grandTotal || 0),
      gst: Number(doc.taxTotal || 0),
      orderTax: 0,
      paid: 0,
      cashReceived: 0,
      previousDue: 0,
      advancePayment: 0,
      showPreviousBalance: false,
      supplierId: 'supplierId' in doc ? doc.supplierId : undefined,
      customerId: 'customerId' in doc ? doc.customerId : undefined,
      warehouseId: undefined,
      biller: undefined,
    },
    items,
  };
}
