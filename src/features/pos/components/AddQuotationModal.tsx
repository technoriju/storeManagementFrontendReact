import React, { useState, useEffect, useMemo, useRef } from 'react';
import { dateError, getLocalDateString } from '../../../shared/utils/dateUtils';
import { discountError } from '../../../shared/utils/discountCheck';
import {
  View,
  StyleSheet,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  Platform,
} from 'react-native';
import { useTheme } from '../../../shared/theme/theme';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { ProductSearchSelect } from '../../../shared/components/inputs/ProductSearchSelect';
import {
  X,
  Trash2,
  FileText,
  AlertCircle,
} from 'lucide-react-native';
import { useCustomers } from '../../customers/api/useCustomer';
import { useCreateQuotation } from '../api/useQuotations';
import { Product } from '../../products/types';
import { billGst } from '../../../shared/utils/billGst';
import { generateBillNumber } from '../../../shared/utils/documentNumber';

interface QuotationItemRow {
  productId: number;
  productName: string;
  sku?: string;
  quantity: number | string;
  unitPrice: number;
  discount: number;
  taxAmount: number;
  gstRate?: number;
  total: number;
}

interface Props {
  visible: boolean;
  onClose: () => void;
}

export const AddQuotationModal: React.FC<Props> = ({ visible, onClose }) => {
  const theme = useTheme();
  const { isMobile } = useResponsive();

  const { data: customers = [] } = useCustomers();
  const createQuotationMutation = useCreateQuotation();

  const [customerId, setCustomerId] = useState<string>('');
  const [date, setDate] = useState<string>(() => getLocalDateString());
  const [expiryDate, setExpiryDate] = useState<string>('');
  const [reference, setReference] = useState<string>(() => generateBillNumber('QT'));
  const [status, setStatus] = useState<'Sent' | 'Ordered' | 'Pending'>('Sent');
  const [shipping, setShipping] = useState<string>('0');
  const [discountTotal, setDiscountTotal] = useState<string>('0');
  const [notes, setNotes] = useState<string>('');

  const [items, setItems] = useState<QuotationItemRow[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const qtyInputRefs = useRef<(React.ComponentRef<typeof TextInput> | null)[]>([]);

  const focusQtyInput = (index: number) => {
    const target = qtyInputRefs.current[index];
    if (target) {
      target.focus();
      try {
        (target as any)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      } catch {}
      setTimeout(() => {
        try {
          (target as any)?.select?.();
        } catch {}
      }, 0);
    }
  };

  const handleQtyKeyPress = (index: number, e: any) => {
    const key = e?.nativeEvent?.key || e?.key;
    if (key === 'ArrowUp' || key === 'Up') {
      e?.preventDefault?.();
      e?.nativeEvent?.preventDefault?.();
      if (index > 0) {
        focusQtyInput(index - 1);
      }
    } else if (key === 'ArrowDown' || key === 'Down') {
      e?.preventDefault?.();
      e?.nativeEvent?.preventDefault?.();
      if (index < items.length - 1) {
        focusQtyInput(index + 1);
      }
    }
  };

  useEffect(() => {
    if (visible) {
      setDate(getLocalDateString());
      setReference(generateBillNumber('QT'));
      setErrorMessage(null);
    }
  }, [visible]);

  const customerOptions = useMemo(() => {
    return customers.map((c) => ({
      label: c.name,
      value: String(c.id),
    }));
  }, [customers]);

  const selectedCustomer = useMemo(() => {
    return customers.find((c) => String(c.id) === String(customerId));
  }, [customers, customerId]);

  const statusOptions = [
    { label: 'Sent', value: 'Sent' },
    { label: 'Ordered', value: 'Ordered' },
    { label: 'Pending', value: 'Pending' },
  ];

  const handleSelectProduct = (product: Product) => {
    const existingIndex = items.findIndex((i) => i.productId === product.id);
    const unitPrice = Number(product.retailPrice || product.price || 0);
    const taxRate = billGst(product);

    if (existingIndex >= 0) {
      const updated = [...items];
      const row = updated[existingIndex];
      const currQty = parseFloat(String(row.quantity)) || 0;
      const newQty = Number((currQty + 1).toFixed(4));
      const sub = newQty * row.unitPrice - row.discount;
      const tax = (Math.max(0, sub) * taxRate) / 100;
      updated[existingIndex] = {
        ...row,
        quantity: newQty,
        taxAmount: tax,
        gstRate: taxRate,
        total: Math.max(0, sub) + tax,
      };
      setItems(updated);
    } else {
      const sub = 1 * unitPrice;
      const tax = (sub * taxRate) / 100;
      setItems((prev) => [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantity: 1,
          unitPrice,
          discount: 0,
          taxAmount: tax,
          gstRate: taxRate,
          total: sub + tax,
        },
      ]);
    }
  };

  const handleUpdateQuantityRaw = (index: number, val: string) => {
    const updated = [...items];
    const row = updated[index];
    const qtyNum = parseFloat(val);
    const sub = (!isNaN(qtyNum) && qtyNum > 0 ? qtyNum : 0) * row.unitPrice - row.discount;
    const taxRate = Number(row.gstRate || 0);
    const tax = (Math.max(0, sub) * taxRate) / 100;
    updated[index] = {
      ...row,
      quantity: val,
      taxAmount: tax,
      total: Math.max(0, sub) + tax,
    };
    setItems(updated);
  };

  const handleUpdateQuantity = (index: number, qty: number | string) => {
    const qtyNum = parseFloat(String(qty));
    if (isNaN(qtyNum) || qtyNum <= 0) return;
    const updated = [...items];
    const row = updated[index];
    const sub = qtyNum * row.unitPrice - row.discount;
    const taxRate = Number(row.gstRate || 0);
    const tax = (Math.max(0, sub) * taxRate) / 100;
    updated[index] = {
      ...row,
      quantity: qtyNum,
      taxAmount: tax,
      total: Math.max(0, sub) + tax,
    };
    setItems(updated);
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const itemsSubtotal = useMemo(() => {
    return items.reduce((acc, row) => {
      const q = parseFloat(String(row.quantity));
      return acc + (!isNaN(q) && q > 0 ? q : 0) * row.unitPrice;
    }, 0);
  }, [items]);

  const itemsTax = useMemo(() => {
    return items.reduce((acc, row) => acc + row.taxAmount, 0);
  }, [items]);

  const grandTotal = useMemo(() => {
    const ship = parseFloat(shipping) || 0;
    const disc = parseFloat(discountTotal) || 0;
    return Math.max(0, itemsSubtotal - disc + itemsTax + ship);
  }, [itemsSubtotal, itemsTax, shipping, discountTotal]);

  const handleSubmit = async () => {
    if (!customerId) {
      setErrorMessage(customers.length > 0 ? 'Please select a customer.' : 'There is no customer yet. Add one under Customers first.');
      return;
    }
    if (items.length === 0) {
      setErrorMessage('Please add at least one product to the quotation.');
      return;
    }
    const wrong =
      dateError(date, 'date') || (expiryDate && dateError(expiryDate, 'expiry date')) || discountError(items, discountTotal, itemsTax + (parseFloat(shipping) || 0));
    if (wrong) {
      setErrorMessage(wrong);
      return;
    }

    try {
      await createQuotationMutation.mutateAsync({
        quotation: {
          quotationNumber: reference || generateBillNumber('QT'),
          customerId: Number(customerId),
          customerName: selectedCustomer?.name || 'Walk-in Customer',
          date: date || getLocalDateString(),
          expiryDate: expiryDate || undefined,
          subtotal: itemsSubtotal,
          discount: parseFloat(discountTotal) || 0,
          taxTotal: itemsTax,
          shipping: parseFloat(shipping) || 0,
          grandTotal,
          status,
          notes,
        },
        items: items.map((i) => ({
          productId: i.productId,
          productName: i.productName,
          quantity: parseFloat(String(i.quantity)) > 0 ? parseFloat(String(i.quantity)) : 1,
          unitPrice: i.unitPrice,
          discount: i.discount,
          taxAmount: i.taxAmount,
          total: i.total,
        })),
      });

      Alert.alert('Success', 'Quotation created successfully');
      setItems([]);
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to create quotation');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.5)', padding: isMobile ? 8 : 16 }]}>
        <View style={[styles.dialog, { backgroundColor: theme.colors.surface, width: isMobile ? '96%' : '80%', maxWidth: 900 }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <FileText size={20} color={theme.colors.primary} />
              <Text style={[styles.title, { color: theme.colors.text }]}>Add Quotation</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={{ padding: isMobile ? 12 : 20 }}>
            {errorMessage && (
              <View style={[styles.errorBox, { backgroundColor: '#FEE2E2', borderColor: '#EF4444' }]}>
                <AlertCircle size={16} color="#DC2626" />
                <Text style={{ color: '#DC2626', fontSize: 13, flex: 1 }}>{errorMessage}</Text>
              </View>
            )}

            {/* Row 1: Customer, Date, Reference */}
            <View style={[styles.formRow, isMobile && styles.formRowCol]}>
              <View style={styles.formCol}>
                <AppSelect
                  label="Customer *"
                  placeholder="Select Customer"
                  options={customerOptions}
                  value={customerId}
                  onSelect={setCustomerId}
                />
              </View>
              <View style={styles.formCol}>
                <AppInput
                  label="Quotation Date *"
                  value={date}
                  onChangeText={setDate}
                  placeholder="YYYY-MM-DD"
                />
              </View>
              <View style={styles.formCol}>
                <AppInput
                  label="Reference / Quotation No *"
                  value={reference}
                  onChangeText={setReference}
                />
              </View>
            </View>

            {/* Row 2: Expiry Date & Status */}
            <View style={[styles.formRow, isMobile && styles.formRowCol]}>
              <View style={styles.formCol}>
                <AppInput
                  label="Expiry Date"
                  value={expiryDate}
                  onChangeText={setExpiryDate}
                  placeholder="YYYY-MM-DD"
                />
              </View>
              <View style={styles.formCol}>
                <AppSelect
                  label="Status"
                  options={statusOptions}
                  value={status}
                  onSelect={(v: any) => setStatus(v)}
                />
              </View>
            </View>

            {/* Product Search */}
            <View style={{ marginTop: 12, zIndex: 100, elevation: Platform.OS === 'android' ? 5 : undefined }}>
              <ProductSearchSelect
                label="Add Products *"
                priceType="retail"
                placeholder="Scan barcode or type product name/sku..."
                onSelectProduct={handleSelectProduct}
              />
            </View>

            {/* Items Table */}
            <View style={{ marginTop: 16 }}>
              <Text style={[styles.label, { color: theme.colors.text, marginBottom: 8 }]}>Quotation Items</Text>
              {items.length === 0 ? (
                <View style={[styles.emptyBox, { borderColor: theme.colors.border }]}>
                  <Text style={{ color: theme.colors.textSecondary }}>No products added yet</Text>
                </View>
              ) : (
                <View style={[styles.tableContainer, { borderColor: theme.colors.border }]}>
                  <ScrollView horizontal showsHorizontalScrollIndicator>
                    <View style={{ minWidth: 540 }}>
                      <View style={[styles.tableHeader, { backgroundColor: theme.colors.background }]}>
                        <Text style={[styles.th, { flex: 2, minWidth: 160, color: theme.colors.text }]}>Product</Text>
                        <Text style={[styles.th, { flex: 1, minWidth: 90, color: theme.colors.text }]}>Price (₹)</Text>
                        <Text style={[styles.th, { flex: 1, minWidth: 110, color: theme.colors.text }]}>Qty</Text>
                        <Text style={[styles.th, { flex: 1, minWidth: 80, color: theme.colors.text }]}>Tax (₹)</Text>
                        <Text style={[styles.th, { flex: 1, minWidth: 90, color: theme.colors.text }]}>Total (₹)</Text>
                        <Text style={[styles.th, { width: 40 }]}></Text>
                      </View>

                      {items.map((row, idx) => (
                        <View key={idx} style={[styles.tableRow, { borderBottomColor: theme.colors.border }]}>
                          <View style={{ flex: 2, minWidth: 160 }}>
                            <Text style={{ color: theme.colors.text, fontWeight: '500' }}>{row.productName}</Text>
                          </View>
                          <Text style={{ flex: 1, minWidth: 90, color: theme.colors.textSecondary }}>₹{row.unitPrice.toFixed(2)}</Text>
                          <View style={{ flex: 1, minWidth: 110, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <TouchableOpacity
                              style={[styles.qtyBtn, { borderColor: theme.colors.border }]}
                              onPress={() => {
                                const current = parseFloat(String(row.quantity)) || 1;
                                const next = Math.max(0.001, Number((current - 1).toFixed(4)));
                                handleUpdateQuantity(idx, next);
                              }}
                            >
                              <Text style={{ color: theme.colors.text }}>-</Text>
                            </TouchableOpacity>
                            <TextInput
                              ref={(el) => {
                                qtyInputRefs.current[idx] = el;
                              }}
                              style={{
                                minWidth: 44,
                                height: 28,
                                textAlign: 'center',
                                borderWidth: 1,
                                borderColor: theme.colors.border,
                                borderRadius: 4,
                                color: theme.colors.text,
                                backgroundColor: theme.colors.surface,
                                paddingVertical: 0,
                                paddingHorizontal: 4,
                                fontWeight: '600',
                                fontSize: 13,
                              }}
                              keyboardType="decimal-pad"
                              selectTextOnFocus
                              value={row.quantity === 0 || row.quantity === '' ? '' : String(row.quantity)}
                              placeholder="1"
                              placeholderTextColor={theme.colors.textSecondary}
                              onKeyPress={(e) => handleQtyKeyPress(idx, e)}
                              onChangeText={(v) => {
                                const clean = v.replace(/[^0-9.]/g, '');
                                const parts = clean.split('.');
                                const sanitized = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean;
                                handleUpdateQuantityRaw(idx, sanitized);
                              }}
                              onBlur={() => {
                                const parsed = parseFloat(String(row.quantity));
                                if (isNaN(parsed) || parsed <= 0) {
                                  handleUpdateQuantity(idx, 1);
                                } else {
                                  handleUpdateQuantity(idx, parsed);
                                }
                              }}
                            />
                            <TouchableOpacity
                              style={[styles.qtyBtn, { borderColor: theme.colors.border }]}
                              onPress={() => {
                                const current = parseFloat(String(row.quantity)) || 0;
                                const next = Number((current + 1).toFixed(4));
                                handleUpdateQuantity(idx, next);
                              }}
                            >
                              <Text style={{ color: theme.colors.text }}>+</Text>
                            </TouchableOpacity>
                          </View>
                          <Text style={{ flex: 1, minWidth: 80, color: theme.colors.textSecondary }}>₹{row.taxAmount.toFixed(2)}</Text>
                          <Text style={{ flex: 1, minWidth: 90, color: theme.colors.text, fontWeight: '600' }}>₹{row.total.toFixed(2)}</Text>
                          <TouchableOpacity style={{ width: 40 }} onPress={() => handleRemoveItem(idx)}>
                            <Trash2 size={16} color="#EF4444" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                </View>
              )}
            </View>

            {/* Totals & Notes */}
            <View style={[styles.formRow, isMobile && styles.formRowCol, { marginTop: 16 }]}>
              <View style={{ flex: 1, gap: 12 }}>
                <AppInput
                  label="Discount (₹)"
                  placeholder="0.00"
                  value={discountTotal}
                  onChangeText={(v: string) => {
                    const clean = v.replace(/[^0-9.]/g, '');
                    const parts = clean.split('.');
                    setDiscountTotal(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean);
                  }}
                  keyboardType="decimal-pad"
                />
                <AppInput
                  label="Shipping (₹)"
                  placeholder="0.00"
                  value={shipping}
                  onChangeText={(v: string) => {
                    const clean = v.replace(/[^0-9.]/g, '');
                    const parts = clean.split('.');
                    setShipping(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean);
                  }}
                  keyboardType="decimal-pad"
                />
                <AppInput
                  label="Notes"
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Terms, valid for 30 days, etc."
                />
              </View>

              <View style={[styles.totalsCard, { backgroundColor: theme.colors.background, borderColor: theme.colors.border }]}>
                <View style={styles.totalRow}>
                  <Text style={{ color: theme.colors.textSecondary }}>Subtotal:</Text>
                  <Text style={{ color: theme.colors.text, fontWeight: '500' }}>₹{itemsSubtotal.toFixed(2)}</Text>
                </View>
                <View style={styles.totalRow}>
                  <Text style={{ color: theme.colors.textSecondary }}>Tax:</Text>
                  <Text style={{ color: theme.colors.text, fontWeight: '500' }}>₹{itemsTax.toFixed(2)}</Text>
                </View>
                <View style={styles.totalRow}>
                  <Text style={{ color: theme.colors.textSecondary }}>Discount:</Text>
                  <Text style={{ color: '#EF4444', fontWeight: '500' }}>-₹{(parseFloat(discountTotal) || 0).toFixed(2)}</Text>
                </View>
                <View style={styles.totalRow}>
                  <Text style={{ color: theme.colors.textSecondary }}>Shipping:</Text>
                  <Text style={{ color: theme.colors.text, fontWeight: '500' }}>+₹{(parseFloat(shipping) || 0).toFixed(2)}</Text>
                </View>
                <View style={[styles.totalRow, { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 8, marginTop: 4 }]}>
                  <Text style={{ color: theme.colors.text, fontWeight: '700', fontSize: 16 }}>Grand Total:</Text>
                  <Text style={{ color: theme.colors.primary, fontWeight: '700', fontSize: 18 }}>₹{grandTotal.toFixed(2)}</Text>
                </View>
              </View>
            </View>
          </ScrollView>

          {/* Footer */}
          <View style={[styles.footer, { borderTopColor: theme.colors.border }, isMobile && { flexDirection: 'column-reverse', gap: 8 }]}>
            <AppButton
              title="Cancel"
              variant="outline"
              size="small"
              onPress={onClose}
              style={[isMobile && { width: '100%' }, { minWidth: 80, height: 34 }]}
            />
            <AppButton
              title={createQuotationMutation.isPending ? 'Saving...' : 'Submit Quotation'}
              size="small"
              onPress={handleSubmit}
              disabled={createQuotationMutation.isPending}
              style={[isMobile && { width: '100%' }, { minWidth: 120, height: 34 }]}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  dialog: { borderRadius: 12, maxHeight: '90%', overflow: 'hidden' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  title: { fontSize: 18, fontWeight: 'bold' },
  closeBtn: { padding: 4 },
  body: { flex: 1 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 6, borderWidth: 1, marginBottom: 12 },
  formRow: { flexDirection: 'row', gap: 12, marginBottom: 8 },
  formRowCol: { flexDirection: 'column', gap: 8 },
  formCol: { flex: 1 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 4 },
  emptyBox: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 8, padding: 24, alignItems: 'center' },
  tableContainer: { borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  tableHeader: { flexDirection: 'row', padding: 10, borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  th: { fontSize: 12, fontWeight: '600' },
  tableRow: { flexDirection: 'row', alignItems: 'center', padding: 10, borderBottomWidth: 1 },
  qtyBtn: { width: 24, height: 24, borderWidth: 1, borderRadius: 4, justifyContent: 'center', alignItems: 'center' },
  totalsCard: { flex: 1, borderWidth: 1, borderRadius: 8, padding: 16, gap: 8 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, paddingVertical: 12, paddingHorizontal: 16, borderTopWidth: 1 },
});
