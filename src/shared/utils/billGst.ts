/** GST % a bill line of this product starts with: 0 when the product's prices already contain it. */
export const billGst = (product: { gst?: number | null; isPriceInclusive?: boolean | null }): number =>
  product.isPriceInclusive ? 0 : Number(product.gst || 0);
