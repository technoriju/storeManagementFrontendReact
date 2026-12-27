interface Line {
  productName?: string;
  quantity: number | string;
  unitPrice: number | string;
  discount?: number | string;
}

const num = (value: any) => parseFloat(String(value)) || 0;

/**
 * What is wrong with the discounts of a bill, or null. A discount above the price made the bill
 * total 0 while the full discount was stored. `extras` = tax and shipping of the bill.
 */
export const discountError = (lines: Line[], billDiscount: number | string = 0, extras = 0): string | null => {
  let left = extras;
  for (const line of lines) {
    const price = num(line.quantity) * num(line.unitPrice);
    const discount = num(line.discount);
    if (discount > price + 0.005) {
      return `${line.productName || 'A product'}: the discount ₹${discount.toFixed(2)} is more than its price ₹${price.toFixed(2)}`;
    }
    left += price - discount;
  }
  if (num(billDiscount) > left + 0.005) {
    return `The discount ₹${num(billDiscount).toFixed(2)} is more than the amount of the bill ₹${left.toFixed(2)}`;
  }
  return null;
};
