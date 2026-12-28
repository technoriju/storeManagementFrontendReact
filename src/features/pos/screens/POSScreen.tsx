import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  FlatList,
  Alert,
  Modal,
  ScrollView,
} from 'react-native';
import { User, Phone, Search, X, AlertCircle } from 'lucide-react-native';
import { usePOSStore } from '../store/posStore';
import { useCustomers } from '../../customers/api/useCustomer';
import { customerRepository } from '../../../core/repositories/CustomerRepository';
import { useCustomerStore } from '../../customers/store/customerStore';
import { useKeyboardShortcut } from '../../../shared/hooks/useKeyboardShortcut';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { Product } from '../../products/types';
import { useProductStore } from '../../products/store/productStore';
import { useCreateSale } from '../api/useSales';
import { saleRepository } from '../../../core/repositories/SaleRepository';
import { ReceiptPrintPreviewModal, ReceiptPrintData } from '../components/ReceiptPrintPreviewModal';
import { getProductPriceByType } from '../utils/priceUtils';
import { getLocalDateString } from '../../../shared/utils/dateUtils';
import { discountError } from '../../../shared/utils/discountCheck';
import { contactError } from '../../../shared/utils/contactCheck';
import { takeBillNumber } from '../../../core/device/billSeries';
import { useAuthStore } from '../../../core/auth/auth.store';
import { usePermissions } from '../../../core/auth/usePermissions';
import { describeShortages, findOversold, OVERSELL_PERMISSION } from '../utils/oversell';
import { OversellPrompt, OversellPromptState } from '../components/OversellPrompt';
import { AddSalesReturnModal } from '../components/AddSalesReturnModal';
import { billPayment } from '../../../shared/utils/editPaymentState';
import { useUnits } from '../../units/api/useUnit';
import { useSubUnits } from '../../sub_units/api/useSubUnit';
import { WarehouseSelect } from '../../../shared/components/forms/WarehouseSelect';
import { useWarehouses } from '../../settings/api/useMasters';
import { getWarehouseStock } from '../../../core/repositories/warehouseStock';
import { useTheme } from '../../../shared/theme/theme';

const PAYMENT_METHODS = ['CASH', 'UPI', 'CARD'] as const;

export const POSScreen = () => {
  const { colors: c } = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const {
    cart,
    customer,
    priceType,
    setPriceType,
    addToCart,
    toggleCartItemUnit,
    updateCartItem,
    removeFromCart,
    clearCart,
    holdCurrentSale,
    holdSales,
    resumeSale,
    getSubtotal,
    getTotalDiscount,
    getTotalGST,
    getGrandTotal,
    setCustomer,
  } = usePOSStore();

  const { products: storedProducts, fetchProducts } = useProductStore();
  const { data: units = [] } = useUnits();
  const { data: subUnits = [] } = useSubUnits();
  // A product read from this device carries only the ids of its units
  const products = useMemo(
    () =>
      storedProducts.map((p) => ({
        ...p,
        baseUnitName: p.baseUnitName || p.baseUnit?.name || units.find((u) => Number(u.id) === Number(p.unitId || p.baseUnitId))?.name,
        subUnitName: p.subUnitName || p.subUnit?.name || subUnits.find((u) => Number(u.id) === Number(p.subUnitId || p.subunitId))?.name,
      })),
    [storedProducts, units, subUnits],
  );
  const { data: customerList = [] } = useCustomers();
  const createSaleMutation = useCreateSale();
  const { can } = usePermissions();
  const user = useAuthStore((state) => state.user);
  const biller = user?.fullName || user?.name || user?.username || 'Cashier';
  const [oversellPrompt, setOversellPrompt] = useState<OversellPromptState | null>(null);
  const { isMobile, isTablet, isDesktop, windowWidth } = useResponsive();

  const productColumns = useMemo(() => {
    if (isMobile) return 2;
    if (isTablet) return 3;
    if (windowWidth >= 1360) return 4;
    return 3;
  }, [isMobile, isTablet, windowWidth]);

  const [mobileTab, setMobileTab] = useState<'products' | 'cart'>('products');
  const [searchQuery, setSearchQuery] = useState('');
  const [filteredProducts, setFilteredProducts] = useState<Product[]>([]);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [billDiscount, setBillDiscount] = useState('');
  // Empty = the exact amount was received
  const [amountReceived, setAmountReceived] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<(typeof PAYMENT_METHODS)[number]>('CASH');
  // Ledger balance of the selected customer: > 0 due, < 0 advance
  const [customerBalance, setCustomerBalance] = useState(0);
  const [printReceiptData, setPrintReceiptData] = useState<ReceiptPrintData | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [warehouseId, setWarehouseId] = useState<number | undefined>(undefined);
  const { rows: warehouses } = useWarehouses();
  const searchInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const discountInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const receivedInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  // Customer Selection & Quick Add State
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [customerMobileInput, setCustomerMobileInput] = useState('');
  const [customerNameInput, setCustomerNameInput] = useState('');
  const [customerSearchFilter, setCustomerSearchFilter] = useState('');
  const [customerModalError, setCustomerModalError] = useState<string | null>(null);
  const [isProcessingCustomer, setIsProcessingCustomer] = useState(false);

  const filteredCustomerList = useMemo(() => {
    if (!customerSearchFilter.trim()) return customerList.slice(0, 30);
    const q = customerSearchFilter.toLowerCase();
    return customerList.filter(
      (c) =>
        c.name?.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q))
    ).slice(0, 30);
  }, [customerList, customerSearchFilter]);

  const totalCartCount = useMemo(() => {
    return cart.reduce((sum, item) => sum + (parseFloat(String(item.quantity)) || 0), 0);
  }, [cart]);

  useEffect(() => {
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      setFilteredProducts(
        products.filter(
          (p) =>
            p.name.toLowerCase().includes(query) ||
            (p.barcode && p.barcode.includes(query)) ||
            (p.sku && p.sku.toLowerCase().includes(query))
        )
      );
    } else {
      setFilteredProducts(products);
    }
  }, [searchQuery, products]);

  useEffect(() => {
    fetchProducts().catch(() => {});
  }, [fetchProducts]);

  // A scanner types the code and presses Enter, faster than the list is filtered
  const handleSearchSubmit = () => {
    const code = searchQuery.trim().toLowerCase();
    const scanned = code && products.find((p) => p.barcode?.toLowerCase() === code || p.sku?.toLowerCase() === code);
    const found = scanned || (filteredProducts.length === 1 ? filteredProducts[0] : undefined);
    if (found) {
      addToCart(found, 1);
      setSearchQuery(''); // clear after scan
      searchInputRef.current?.focus();
    }
  };

  const isWalkIn = !customer?.id || !customer.name || customer.name.toLowerCase().includes('walk-in');

  const loadCustomerBalance = async (): Promise<number> => {
    if (isWalkIn || !customer) return 0;
    const b = await saleRepository.getCustomerPreviousBalance(customer.id, customer.name);
    return b.totalDue > 0 ? b.totalDue : -b.advance;
  };

  useEffect(() => {
    let isCurrent = true;
    setCustomerBalance(0);
    loadCustomerBalance()
      .then((b) => isCurrent && setCustomerBalance(b))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [customer?.id]);

  // What to collect now: this bill less the customer's advance. A previous due stays in the ledger.
  const discountOnBill = Math.min(parseFloat(billDiscount) || 0, Math.max(0, getSubtotal() - getTotalDiscount()));
  const billTotal = Number((getGrandTotal() - discountOnBill).toFixed(2));
  const toCollect = billPayment({
    total: billTotal,
    previousDue: 0,
    advancePayment: Math.max(0, -customerBalance),
    status: 'Unpaid',
    amount: 0,
  }).payable;
  const received = amountReceived.trim() === '' ? toCollect : parseFloat(amountReceived) || 0;
  const cash = Math.min(received, toCollect);
  const changeToReturn = Number((received - cash).toFixed(2));
  const leftDue = Number((toCollect - cash).toFixed(2));

  const resetPayment = () => {
    setBillDiscount('');
    setAmountReceived('');
    setPaymentMethod('CASH');
  };

  const handleCompleteSale = async (opts?: { confirmedOversell?: boolean }) => {
    if (isSubmitting || createSaleMutation.isPending) return;
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Please add items to cart first.');
      return;
    }
    const wrongDiscount = discountError(
      cart.map((item) => ({ productName: item.product.name, quantity: item.quantity, unitPrice: item.price, discount: item.discount })),
      billDiscount,
    );
    if (wrongDiscount) {
      Alert.alert('Discount not possible', wrongDiscount);
      return;
    }
    if (isWalkIn && leftDue > 0.005) {
      Alert.alert('Payment required', `₹${leftDue.toFixed(2)} is still unpaid. Select a customer to sell on credit.`);
      return;
    }

    // More than the local stock (SAL-09): users with sales:oversell confirm, others are stopped
    if (opts?.confirmedOversell !== true) {
      const warehouse = warehouses.find((w) => w.id === warehouseId) || warehouses.find((w) => w.isDefault) || warehouses[0];
      const inWarehouse = warehouses.length > 1 ? await getWarehouseStock(warehouse.id) : null;
      const shortages = findOversold(
        cart.map((item) => ({
          productId: item.product.id,
          productName: item.product.name,
          quantity: parseFloat(String(item.quantity)) > 0 ? parseFloat(String(item.quantity)) : 1,
          unitType: item.unitType,
          conversionRate: item.conversionRate ?? (item.product as any).conversionRate,
          baseUnitName: item.baseUnitName || (item.product as any).baseUnitName,
        })),
        (id) => (inWarehouse ? inWarehouse[id] || 0 : products.find((p) => Number(p.id) === id)?.stockQuantity),
      );
      if (shortages.length > 0) {
        setOversellPrompt({ lines: describeShortages(shortages), allowed: can(OVERSELL_PERMISSION) });
        return;
      }
    }

    try {
      setIsSubmitting(true);
      const sub = getSubtotal();
      const disc = Number((getTotalDiscount() + discountOnBill).toFixed(2));
      const gTax = getTotalGST();
      const gTotal = billTotal;

      const receiptItems = cart.map((item) => {
        const qty = parseFloat(String(item.quantity)) > 0 ? parseFloat(String(item.quantity)) : 1;
        const price = Number(item.price) || 0;
        const discount = Number(item.discount) || 0;
        const rawSubtotal = price * qty;
        const netSubtotal = Math.max(0, rawSubtotal - discount);
        const taxAmt = netSubtotal * ((item.gstRate || 0) / 100);
        const prod = item.product;
        const brand = prod.brandName || prod.brand?.name || (prod as any).brand;
        const validBrand = brand && brand !== 'N/A' ? brand : undefined;
        const subUnit = item.subUnitName || (prod as any).subUnitName || prod.subUnit?.name;
        const hasSubUnit = Boolean(prod.subUnitId || prod.subunitId || prod.subUnit || item.subUnitName);
        const validSubUnit = hasSubUnit ? subUnit : undefined;

        return {
          productId: prod.id,
          productName: prod.name,
          quantity: qty,
          unitPrice: price,
          discount: discount,
          gst: item.gstRate || 0,
          taxAmount: taxAmt,
          unitCost: item.unitCost || 0,
          total: netSubtotal + taxAmt,
          unit: item.unit,
          unitType: item.unitType,
          baseUnitName: item.baseUnitName || (prod as any).baseUnitName || prod.baseUnit?.name || item.unit,
          conversionRate: item.conversionRate !== undefined ? Number(item.conversionRate) : ((prod as any).conversionRate ? Number((prod as any).conversionRate) : undefined),
          brand: validBrand,
          brandName: validBrand,
          subUnit: validSubUnit,
          subUnitName: validSubUnit,
          hsn: prod.hsn || '',
        };
      });

      // The balance can have changed since the customer was selected (another till, a payment)
      const balance = await loadCustomerBalance();
      if (Math.abs(balance - customerBalance) > 0.005) {
        setCustomerBalance(balance);
        Alert.alert('Balance required', 'The balance of this customer was just updated. Check the amount to collect and complete the sale again.');
        return;
      }
      // POS takes the money of this bill only. A real advance of the customer is used first; a
      // previous due stays in the ledger and is shown on the receipt.
      const prevDue = Math.max(0, balance);
      const advPay = Math.max(0, -balance);
      const billPaid = Number((gTotal - leftDue).toFixed(2));
      const billStatus: 'Paid' | 'Partial' | 'Unpaid' = leftDue < 0.005 ? 'Paid' : billPaid > 0 ? 'Partial' : 'Unpaid';

      const invNum = await takeBillNumber('S', getLocalDateString());
      const savedSale = await createSaleMutation.mutateAsync({
        sale: {
          invoiceNumber: invNum,
          reference: invNum,
          customerId: (!isWalkIn && customer?.id) ? customer.id : undefined,
          customerName: customer?.name || 'Walk-in Customer',
          date: getLocalDateString(),
          subtotal: sub,
          discount: disc,
          gst: gTax,
          total: gTotal,
          paid: billPaid,
          due: leftDue,
          cashReceived: cash,
          status: 'Completed',
          paymentStatus: billStatus,
          paymentMethod,
          warehouseId,
          orderTax: 0,
          shipping: 0,
          biller,
          previousDue: prevDue,
          advancePayment: advPay,
          showPreviousBalance: Boolean(prevDue > 0 || advPay > 0),
          notes: `[${priceType === 'wholesale' ? 'Wholesale' : 'Retail'}]`,
        },
        items: receiptItems,
      });

      // Prepare receipt data for print preview
      const receiptData: ReceiptPrintData = {
        invoiceNumber: invNum,
        reference: invNum,
        date: getLocalDateString(),
        customerName: customer?.name || 'Walk-in Customer',
        customerPhone: customer?.phone || '',
        customerGstin: customerList.find((c) => Number(c.id) === Number(customer?.id))?.gstin || '',
        customerType: priceType,
        isInterState: savedSale.isInterState,
        biller,
        subtotal: sub,
        discount: disc,
        gst: gTax,
        total: gTotal,
        paid: billPaid,
        due: leftDue,
        previousDue: prevDue,
        advancePayment: advPay,
        showPreviousBalance: Boolean(prevDue > 0 || advPay > 0),
        paymentMethod,
        items: receiptItems,
      };

      setPrintReceiptData(receiptData);
      setShowPrintModal(true);
      clearCart();
      resetPayment();
      fetchProducts().catch(() => {});
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to complete sale');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectWalkIn = () => {
    setCustomer(null);
    setShowCustomerModal(false);
    setCustomerMobileInput('');
    setCustomerNameInput('');
    setCustomerModalError(null);
  };

  const handleSelectCustomer = (c: any) => {
    setCustomer({
      id: Number(c.id),
      name: c.name,
      phone: c.phone,
    });
    setShowCustomerModal(false);
    setCustomerMobileInput('');
    setCustomerNameInput('');
    setCustomerModalError(null);
  };

  const handleApplyCustomerByMobile = async () => {
    const trimmedPhone = customerMobileInput.trim();
    if (!trimmedPhone) {
      setCustomerModalError('Please enter a mobile number.');
      return;
    }
    const wrong = contactError(trimmedPhone);
    if (wrong) {
      setCustomerModalError(wrong);
      return;
    }

    try {
      setIsProcessingCustomer(true);
      setCustomerModalError(null);

      // Check existing customer list by phone
      const matched = customerList.find((c) =>
        customerRepository.isPhoneMatch(c.phone, trimmedPhone)
      );

      if (matched) {
        setCustomer({
          id: Number(matched.id),
          name: matched.name,
          phone: matched.phone,
        });
        setShowCustomerModal(false);
        setCustomerMobileInput('');
        setCustomerNameInput('');
        return;
      }

      // Not found: create customer with unique mobile number
      const cust = await customerRepository.findOrCreateByPhone(
        trimmedPhone,
        customerNameInput.trim() || `Customer ${trimmedPhone}`
      );
      try {
        useCustomerStore.getState().addCustomer(cust);
      } catch {}

      setCustomer({
        id: Number(cust.id),
        name: cust.name,
        phone: cust.phone,
      });
      setShowCustomerModal(false);
      setCustomerMobileInput('');
      setCustomerNameInput('');
    } catch (err: any) {
      setCustomerModalError(err?.message || 'Failed to process customer');
    } finally {
      setIsProcessingCustomer(false);
    }
  };

  // The keys belong to the bill: with a window open on top they must not act on the bill behind it
  const isWindowOpen = showCustomerModal || showReturnModal || showPrintModal || !!oversellPrompt;

  useKeyboardShortcut('F2', () => {
    if (isWindowOpen) return;
    setShowCustomerModal(true);
  });

  useKeyboardShortcut('F4', () => {
    if (isWindowOpen) return;
    if (!isDesktop) setMobileTab('cart');
    setTimeout(() => discountInputRef.current?.focus(), 0);
  });

  useKeyboardShortcut('F8', () => {
    if (isWindowOpen) return;
    if (!isDesktop) setMobileTab('cart');
    setTimeout(() => receivedInputRef.current?.focus(), 0);
  });

  useKeyboardShortcut('F12', () => {
    if (isWindowOpen) return;
    handleCompleteSale();
  });

  const renderProduct = ({ item }: { item: Product }) => {
    const activePrice = getProductPriceByType(item, priceType);
    const cRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : 1;
    const hasSubUnit = !!(item.subUnitId || item.subunitId || cRate > 1);
    const subUnitName = item.subUnitName || 'Pcs';
    const baseUnitName = item.baseUnitName || item.unit || 'Unit';
    const subPrice = cRate > 0 ? (activePrice / cRate).toFixed(2) : activePrice.toFixed(2);

    return (
      <TouchableOpacity
        style={[styles.productCard, isMobile && { padding: 10, margin: 4, minWidth: 130 }]}
        onPress={() => addToCart(item, 1)}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <Text style={[styles.productName, isMobile && { fontSize: 14, marginBottom: 4 }, { flex: 1, marginRight: 6 }]} numberOfLines={1}>{item.name}</Text>
          <View
            style={{
              backgroundColor: priceType === 'wholesale' ? '#DCFCE7' : '#DBEAFE',
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 4,
            }}
          >
            <Text
              style={{
                color: priceType === 'wholesale' ? '#15803D' : '#1D4ED8',
                fontSize: 10,
                fontWeight: '700',
              }}
            >
              {priceType === 'wholesale' ? 'Wholesale' : 'Retail'}
            </Text>
          </View>
        </View>
        <Text style={[styles.productPrice, isMobile && { fontSize: 13 }]}>
          ₹{activePrice.toFixed(2)} / {baseUnitName}
        </Text>
        {hasSubUnit && (
          <Text style={{ fontSize: isMobile ? 10 : 11, color: c.primary, marginBottom: 2 }}>
            ₹{subPrice} / {subUnitName}
          </Text>
        )}
        <Text style={[styles.productStock, isMobile && { fontSize: 11 }]}>
          Stock: {Number(Number(item.stockQuantity || 0).toFixed(4))} {baseUnitName}
          {hasSubUnit ? ` (${Number((Number(item.stockQuantity || 0) * cRate).toFixed(2))} ${subUnitName})` : ''}
        </Text>
      </TouchableOpacity>
    );
  };

  const renderCartItem = ({ item }: { item: any; index: number }) => (
    <View style={[styles.cartItem, isMobile && { padding: 10 }]}>
      <View style={styles.cartItemInfo}>
        <Text style={[styles.cartItemName, isMobile && { fontSize: 14 }]} numberOfLines={2}>{item.product.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 6 }}>
          <Text style={styles.cartItemPrice}>
            ₹{item.price.toFixed(2)}
          </Text>
          <TouchableOpacity
            style={{
              backgroundColor: item.unitType === 'sub' ? '#3B82F6' : '#F97316',
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 4,
            }}
            disabled={!item.subUnitName}
            onPress={() => toggleCartItemUnit(item.id)}
          >
            <Text style={{ color: 'white', fontSize: 10, fontWeight: '700' }}>
              {item.unit || 'Unit'}{item.subUnitName ? ' ⇄' : ''}
            </Text>
          </TouchableOpacity>
        </View>
        {item.conversionRate && item.conversionRate > 1 ? (
          <Text style={{ color: c.textSecondary, fontSize: 9, marginTop: 2 }}>
            1 {item.baseUnitName || 'Unit'} = {item.conversionRate} {item.subUnitName || 'Pcs'}
          </Text>
        ) : null}
      </View>
      <View style={[styles.cartItemControls, isMobile && { marginHorizontal: 6 }]}>
        <TouchableOpacity
          style={styles.qtyBtn}
          onPress={() => {
            const current = parseFloat(String(item.quantity)) || 1;
            if (current > 1) {
              updateCartItem(item.id, { quantity: Number((current - 1).toFixed(4)) });
            } else {
              removeFromCart(item.id);
            }
          }}
        >
          <Text style={styles.qtyBtnText}>-</Text>
        </TouchableOpacity>
        <TextInput
          style={[
            styles.qtyText,
            {
              width: 52,
              height: 28,
              textAlign: 'center',
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 4,
              paddingVertical: 0,
              paddingHorizontal: 2,
              color: c.text,
              backgroundColor: c.surface,
              fontSize: 13,
              fontWeight: '600',
              marginHorizontal: 4,
            },
          ]}
          keyboardType="decimal-pad"
          selectTextOnFocus
          value={item.quantity === 0 || item.quantity === '' ? '' : String(item.quantity)}
          placeholder="1"
          onChangeText={(v) => {
            const clean = v.replace(/[^0-9.]/g, '');
            const parts = clean.split('.');
            const sanitized = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean;
            updateCartItem(item.id, { quantity: sanitized });
          }}
          onBlur={() => {
            const parsed = parseFloat(String(item.quantity));
            if (isNaN(parsed) || parsed <= 0) {
              updateCartItem(item.id, { quantity: 1 });
            } else {
              updateCartItem(item.id, { quantity: parsed });
            }
          }}
        />
        <TouchableOpacity
          style={styles.qtyBtn}
          onPress={() => {
            const current = parseFloat(String(item.quantity)) || 0;
            updateCartItem(item.id, { quantity: Number((current + 1).toFixed(4)) });
          }}
        >
          <Text style={styles.qtyBtnText}>+</Text>
        </TouchableOpacity>
      </View>
      <Text style={[styles.cartItemTotal, isMobile && { width: 68, fontSize: 14 }]}>
        ₹{(((Number(item.price) || 0) * (parseFloat(String(item.quantity)) || 0)) - (Number(item.discount) || 0)).toFixed(2)}
      </Text>
    </View>
  );


  return (
    <View style={[styles.container, { flexDirection: isDesktop ? 'row' : 'column' }]}>
      {/* Mobile/Tablet Tab Switcher */}
      {!isDesktop && (
        <View style={styles.mobileTabBar}>
          <TouchableOpacity
            style={[styles.mobileTabBtn, mobileTab === 'products' && styles.mobileTabBtnActive]}
            onPress={() => setMobileTab('products')}
          >
            <Text style={[styles.mobileTabBtnText, mobileTab === 'products' && styles.mobileTabBtnTextActive]}>
              Products ({filteredProducts.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.mobileTabBtn, mobileTab === 'cart' && styles.mobileTabBtnActive]}
            onPress={() => setMobileTab('cart')}
          >
            <Text style={[styles.mobileTabBtnText, mobileTab === 'cart' && styles.mobileTabBtnTextActive]}>
              Cart ({totalCartCount}) • ₹{getGrandTotal().toFixed(2)}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Left side: Products (visible on desktop or when mobileTab === 'products') */}
      {(isDesktop || mobileTab === 'products') && (
        <View style={[styles.productsSection, { padding: isMobile ? 8 : 16 }]}>
          {/* Wholesale vs Retailer Mode Switcher */}
          <View style={styles.priceTypeSelectorRow}>
            <Text style={styles.priceTypeLabel}>Prices</Text>
            <View style={styles.priceTypeGroup}>
              <TouchableOpacity
                style={[
                  styles.priceTypeBtn,
                  priceType === 'wholesale' && styles.priceTypeBtnActiveWholesale,
                ]}
                onPress={() => setPriceType('wholesale')}
              >
                <Text
                  style={[
                    styles.priceTypeBtnText,
                    priceType === 'wholesale' && styles.priceTypeBtnTextActive,
                  ]}
                >
                  Wholesale
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.priceTypeBtn,
                  priceType === 'retail' && styles.priceTypeBtnActiveRetail,
                ]}
                onPress={() => setPriceType('retail')}
              >
                <Text
                  style={[
                    styles.priceTypeBtnText,
                    priceType === 'retail' && styles.priceTypeBtnTextActive,
                  ]}
                >
                  Retail
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <WarehouseSelect label="Sell from" value={warehouseId} onSelect={setWarehouseId} />

          <View style={[styles.searchContainer, isMobile && { marginBottom: 8 }]}>
            <TextInput
              ref={searchInputRef}
              style={[styles.searchInput, isMobile && { padding: 10, fontSize: 14 }]}
              placeholder={`Search product (${priceType} price) or scan barcode...`}
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleSearchSubmit}
              autoFocus
            />
          </View>
          <FlatList
            key={`pos-prod-grid-${productColumns}`}
            data={filteredProducts}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderProduct}
            numColumns={productColumns}
            contentContainerStyle={styles.productList}
          />

          {/* Quick Floating Cart Bar on Mobile when on Products tab */}
          {!isDesktop && cart.length > 0 && (
            <TouchableOpacity
              style={styles.mobileFloatingCartBtn}
              onPress={() => setMobileTab('cart')}
              activeOpacity={0.9}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={styles.cartCountPill}>
                  <Text style={styles.cartCountPillText}>{totalCartCount}</Text>
                </View>
                <Text style={styles.mobileFloatingCartText}>View Cart</Text>
              </View>
              <Text style={styles.mobileFloatingCartTotal}>
                ₹{getGrandTotal().toFixed(2)} →
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Right side: Cart (visible on desktop or when mobileTab === 'cart') */}
      {(isDesktop || mobileTab === 'cart') && (
        <View
          style={[
            styles.cartSection,
            {
              width: isDesktop ? 380 : '100%',
              flex: isDesktop ? undefined : 1,
              borderLeftWidth: isDesktop ? 1 : 0,
              borderTopWidth: isDesktop ? 0 : 1,
            },
          ]}
        >
          <View style={[styles.cartHeader, isMobile && { padding: 10 }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {!isDesktop && (
                <TouchableOpacity
                  style={styles.backToProductsBtn}
                  onPress={() => setMobileTab('products')}
                >
                  <Text style={styles.backToProductsBtnText}>←</Text>
                </TouchableOpacity>
              )}
              <Text style={[styles.cartTitle, isMobile && { fontSize: 16 }]}>
                Current Sale
              </Text>
            </View>
            <View style={styles.cartActions}>
              <TouchableOpacity style={[styles.actionBtn, isMobile && { padding: 6, marginLeft: 4 }]} onPress={() => setShowReturnModal(true)}>
                <Text style={[styles.actionBtnText, isMobile && { fontSize: 12 }]}>Return</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionBtn, isMobile && { padding: 6, marginLeft: 4 }]} onPress={() => { holdCurrentSale(customer?.name || 'Walk-in Customer'); resetPayment(); }}>
                <Text style={[styles.actionBtnText, isMobile && { fontSize: 12 }]}>Hold</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionBtn, isMobile && { padding: 6, marginLeft: 4 }]} onPress={() => { clearCart(); resetPayment(); }}>
                <Text style={[styles.actionBtnText, isMobile && { fontSize: 12 }]}>Clear</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Sales on hold: tap to continue. The current cart goes on hold first. */}
          {holdSales.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingBottom: 8 }}>
              {holdSales.map((h) => (
                <TouchableOpacity
                  key={h.id}
                  style={{ backgroundColor: '#FEF3C7', borderColor: '#F59E0B', borderWidth: 1, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 5 }}
                  onPress={() => {
                    if (cart.length > 0) holdCurrentSale(customer?.name || 'Walk-in Customer');
                    resumeSale(h.id);
                    resetPayment();
                  }}
                >
                  <Text style={{ fontSize: 11, color: '#92400E', fontWeight: '600' }}>
                    On hold: {h.name} ({h.items.length}) {new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* POS Customer Bar */}
          <View style={styles.posCustomerBar}>
            <TouchableOpacity
              style={styles.posCustomerBarLeft}
              onPress={() => setShowCustomerModal(true)}
              activeOpacity={0.7}
            >
              <View style={[styles.posCustomerAvatar, customer ? styles.posCustomerAvatarActive : null]}>
                <User size={14} color={customer ? '#2563EB' : '#64748B'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.posCustomerName} numberOfLines={1}>
                  {customer ? customer.name : 'Walk-in Customer (Cash)'}
                </Text>
                <Text style={styles.posCustomerSubText} numberOfLines={1}>
                  {customer?.phone ? customer.phone : 'No info required • Tap or F2 to change'}
                </Text>
              </View>
            </TouchableOpacity>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {customer && (
                <TouchableOpacity
                  style={styles.posCustomerResetBtn}
                  onPress={handleSelectWalkIn}
                >
                  <X size={14} color="#64748B" />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                style={styles.posCustomerChangeBtn}
                onPress={() => setShowCustomerModal(true)}
              >
                <Text style={styles.posCustomerChangeBtnText}>
                  {customer ? 'Change' : '+ Customer'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <FlatList
            data={cart}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderCartItem}
            style={styles.cartList}
          />

          <View style={[styles.totalsContainer, isMobile && { padding: 10 }]}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Subtotal</Text>
              <Text style={styles.totalValue}>₹{getSubtotal().toFixed(2)}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Discount</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={styles.totalValue}>-₹</Text>
                <TextInput
                  ref={discountInputRef}
                  style={styles.amountInput}
                  keyboardType="decimal-pad"
                  placeholder={getTotalDiscount().toFixed(2)}
                  accessibilityLabel="Bill discount"
                  value={billDiscount}
                  onChangeText={(v) => setBillDiscount(v.replace(/[^0-9.]/g, ''))}
                />
              </View>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>GST</Text>
              <Text style={styles.totalValue}>₹{getTotalGST().toFixed(2)}</Text>
            </View>
            <View style={[styles.totalRow, styles.grandTotalRow]}>
              <Text style={styles.grandTotalLabel}>TOTAL</Text>
              <Text style={styles.grandTotalValue}>₹{billTotal.toFixed(2)}</Text>
            </View>
            {customerBalance < 0 && (
              <View style={styles.totalRow}>
                <Text style={[styles.totalLabel, { color: '#16A34A' }]}>Advance used (of ₹{Math.abs(customerBalance).toFixed(2)})</Text>
                <Text style={[styles.totalValue, { color: '#16A34A' }]}>-₹{(billTotal - toCollect).toFixed(2)}</Text>
              </View>
            )}
            {customerBalance > 0 && (
              <View style={styles.totalRow}>
                <Text style={[styles.totalLabel, { color: '#DC2626' }]}>Previous due (not in this bill)</Text>
                <Text style={[styles.totalValue, { color: '#DC2626' }]}>₹{customerBalance.toFixed(2)}</Text>
              </View>
            )}
            <View style={styles.totalRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {PAYMENT_METHODS.map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4, backgroundColor: paymentMethod === m ? '#2563EB' : c.border }}
                    onPress={() => setPaymentMethod(m)}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: paymentMethod === m ? '#fff' : c.text }}>{m}</Text>
                  </TouchableOpacity>
                ))}
                <Text style={styles.totalLabel}>Received ₹</Text>
              </View>
              <TextInput
                ref={receivedInputRef}
                style={styles.amountInput}
                keyboardType="decimal-pad"
                placeholder={toCollect.toFixed(2)}
                accessibilityLabel="Amount received"
                value={amountReceived}
                onChangeText={(v) => setAmountReceived(v.replace(/[^0-9.]/g, ''))}
              />
            </View>
            {(changeToReturn > 0 || leftDue > 0) && cart.length > 0 && (
              <View style={styles.totalRow}>
                <Text style={[styles.totalLabel, { fontWeight: '700', color: leftDue > 0 ? '#DC2626' : '#16A34A' }]}>
                  {leftDue > 0 ? 'Stays due' : 'Change to return'}
                </Text>
                <Text style={[styles.totalValue, { fontWeight: '700', color: leftDue > 0 ? '#DC2626' : '#16A34A' }]}>
                  ₹{(leftDue > 0 ? leftDue : changeToReturn).toFixed(2)}
                </Text>
              </View>
            )}
          </View>

          {isDesktop && (
            <View style={styles.shortcutsContainer}>
              <View style={styles.shortcutRow}>
                <Text style={styles.shortcutText}>F2 Customer</Text>
                <Text style={styles.shortcutText}>F4 Discount</Text>
              </View>
              <View style={styles.shortcutRow}>
                <Text style={styles.shortcutText}>F8 Payment</Text>
                <Text style={styles.shortcutText}>F12 Complete</Text>
              </View>
            </View>
          )}

          <TouchableOpacity
            style={[
              styles.checkoutBtn,
              isMobile && { paddingVertical: 12, borderRadius: 0 },
              (isSubmitting || createSaleMutation.isPending) && { opacity: 0.6 },
            ]}
            onPress={() => handleCompleteSale()}
            disabled={isSubmitting || createSaleMutation.isPending}
          >
            <Text style={[styles.checkoutBtnText, isMobile && { fontSize: 15 }]}>
              {isSubmitting || createSaleMutation.isPending
                ? 'Processing...'
                : isDesktop
                ? 'Checkout (F12)'
                : `Checkout (₹${toCollect.toFixed(2)})`}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <OversellPrompt
        state={oversellPrompt}
        onClose={() => setOversellPrompt(null)}
        onConfirm={() => {
          setOversellPrompt(null);
          handleCompleteSale({ confirmedOversell: true });
        }}
      />
      <ReceiptPrintPreviewModal
        visible={showPrintModal}
        data={printReceiptData}
        onClose={() => {
          setShowPrintModal(false);
          setPrintReceiptData(null);
        }}
      />

      {showReturnModal && <AddSalesReturnModal visible onClose={() => setShowReturnModal(false)} />}

      {/* POS Customer Selection Modal */}
      <Modal
        visible={showCustomerModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCustomerModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.customerModalCard, isMobile && { width: '94%', maxHeight: '90%' }]}>
            {/* Header */}
            <View style={styles.customerModalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <User size={20} color="#2563EB" />
                <Text style={styles.customerModalTitle}>Customer Selection</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowCustomerModal(false)}
                style={styles.customerModalCloseBtn}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ padding: 16 }} keyboardShouldPersistTaps="handled">
              {/* Option 1: Walk-in / Cash Customer */}
              <TouchableOpacity
                style={styles.walkInOptionCard}
                onPress={handleSelectWalkIn}
                activeOpacity={0.8}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.walkInTitle}>Walk-in Customer (Cash Sale)</Text>
                  <Text style={styles.walkInSubtitle}>
                    Proceed without customer info or mobile number
                  </Text>
                </View>
                <View style={styles.walkInSelectBadge}>
                  <Text style={styles.walkInSelectBadgeText}>Select</Text>
                </View>
              </TouchableOpacity>

              {/* Option 2: Mobile Number Lookup / Quick Add */}
              <View style={styles.mobileSectionCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <Phone size={15} color="#2563EB" />
                  <Text style={styles.sectionHeading}>Enter Mobile Number</Text>
                </View>
                <Text style={styles.sectionSubtitle}>
                  Auto-selects existing customer, or creates new one with mobile number.
                </Text>

                {customerModalError && (
                  <View style={styles.modalErrorBanner}>
                    <AlertCircle size={14} color="#DC2626" />
                    <Text style={styles.modalErrorText}>{customerModalError}</Text>
                  </View>
                )}

                <View style={{ gap: 10, marginTop: 10 }}>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Mobile number (e.g. 9876543210)"
                    value={customerMobileInput}
                    onChangeText={(val) => {
                      setCustomerMobileInput(val);
                      if (customerModalError) setCustomerModalError(null);
                    }}
                    keyboardType="phone-pad"
                  />
                  {customerMobileInput.trim().length >= 4 && (() => {
                    const match = customerList.find((c) =>
                      customerRepository.isPhoneMatch(c.phone, customerMobileInput.trim())
                    );
                    if (match) {
                      return (
                        <Text style={{ color: '#16A34A', fontSize: 12, fontWeight: '600' }}>
                          Found existing customer: {match.name}
                        </Text>
                      );
                    }
                    return null;
                  })()}

                  <TextInput
                    style={styles.modalInput}
                    placeholder="Customer Name (optional if mobile given)"
                    value={customerNameInput}
                    onChangeText={setCustomerNameInput}
                  />

                  <TouchableOpacity
                    style={[styles.applyMobileBtn, isProcessingCustomer && { opacity: 0.6 }]}
                    onPress={handleApplyCustomerByMobile}
                    disabled={isProcessingCustomer}
                  >
                    <Text style={styles.applyMobileBtnText}>
                      {isProcessingCustomer ? 'Checking...' : 'Apply Customer'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Option 3: Search Existing Customers */}
              <View style={styles.existingSectionCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <Search size={15} color="#475569" />
                  <Text style={styles.sectionHeading}>Select Existing Customer</Text>
                </View>
                <TextInput
                  style={[styles.modalInput, { marginBottom: 10 }]}
                  placeholder="Search by name or mobile..."
                  value={customerSearchFilter}
                  onChangeText={setCustomerSearchFilter}
                />

                <View style={{ maxHeight: 220, borderWidth: 1, borderColor: c.border, borderRadius: 8 }}>
                  <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                    {filteredCustomerList.length === 0 ? (
                      <View style={{ padding: 16, alignItems: 'center' }}>
                        <Text style={{ color: c.textSecondary, fontSize: 13 }}>No customers found</Text>
                      </View>
                    ) : (
                      filteredCustomerList.map((c) => {
                        const bal = Number(c.outstandingBalance || 0);
                        return (
                          <TouchableOpacity
                            key={c.id}
                            style={styles.customerListItem}
                            onPress={() => handleSelectCustomer(c)}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={styles.customerListItemName}>{c.name}</Text>
                              {c.phone && <Text style={styles.customerListItemPhone}>{c.phone}</Text>}
                            </View>
                            {bal !== 0 && (
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '600',
                                  color: bal > 0 ? '#DC2626' : '#16A34A',
                                }}
                              >
                                {bal > 0 ? `Due: ₹${bal.toFixed(2)}` : `Adv: ₹${Math.abs(bal).toFixed(2)}`}
                              </Text>
                            )}
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.background,
  },
  productsSection: {
    flex: 1,
    padding: 16,
  },
  priceTypeSelectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: c.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.border,
    marginBottom: 12,
  },
  priceTypeLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: c.text,
  },
  priceTypeGroup: {
    flexDirection: 'row',
    gap: 8,
  },
  priceTypeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.background,
  },
  priceTypeBtnActiveWholesale: {
    backgroundColor: '#10b981',
    borderColor: '#10b981',
  },
  priceTypeBtnActiveRetail: {
    backgroundColor: '#3b82f6',
    borderColor: '#3b82f6',
  },
  priceTypeBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: c.textSecondary,
  },
  priceTypeBtnTextActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  searchContainer: {
    marginBottom: 16,
  },
  searchInput: {
    color: c.text,
    backgroundColor: c.surface,
    padding: 16,
    borderRadius: 8,
    fontSize: 16,
    borderWidth: 1,
    borderColor: c.border,
  },
  productList: {
    paddingBottom: 20,
  },
  productCard: {
    flex: 1,
    backgroundColor: c.surface,
    padding: 16,
    margin: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.border,
    elevation: 2,
    minWidth: 120,
  },
  productName: {
    color: c.text,
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  productPrice: {
    fontSize: 14,
    color: c.success,
    marginBottom: 4,
  },
  productStock: {
    fontSize: 12,
    color: c.textSecondary,
  },
  cartSection: {
    backgroundColor: c.surface,
    borderColor: c.border,
    flexDirection: 'column',
  },
  cartHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderColor: c.border,
  },
  cartTitle: {
    color: c.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  cartActions: {
    flexDirection: 'row',
  },
  actionBtn: {
    marginLeft: 8,
    padding: 8,
    backgroundColor: c.border,
    borderRadius: 4,
  },
  actionBtnText: {
    fontSize: 14,
    color: c.text,
  },
  cartList: {
    flex: 1,
  },
  cartItem: {
    flexDirection: 'row',
    padding: 16,
    borderBottomWidth: 1,
    borderColor: c.border,
    alignItems: 'center',
  },
  cartItemInfo: {
    flex: 1,
  },
  cartItemName: {
    color: c.text,
    fontSize: 16,
    fontWeight: '500',
  },
  cartItemPrice: {
    fontSize: 12,
    color: c.textSecondary,
    marginTop: 4,
  },
  cartItemControls: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
  },
  qtyBtn: {
    backgroundColor: c.border,
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 16,
  },
  qtyBtnText: {
    color: c.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  qtyText: {
    color: c.text,
    marginHorizontal: 12,
    fontSize: 16,
  },
  cartItemTotal: {
    color: c.text,
    fontSize: 16,
    fontWeight: 'bold',
    width: 80,
    textAlign: 'right',
  },
  totalsContainer: {
    padding: 16,
    borderTopWidth: 1,
    borderColor: c.border,
    backgroundColor: c.background,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  amountInput: {
    minWidth: 90,
    height: 28,
    paddingVertical: 0,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 4,
    backgroundColor: c.surface,
    textAlign: 'right',
    fontSize: 14,
    color: c.text,
  },
  totalLabel: {
    fontSize: 14,
    color: c.textSecondary,
  },
  totalValue: {
    fontSize: 14,
    color: c.text,
  },
  grandTotalRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: c.border,
  },
  grandTotalLabel: {
    color: c.text,
    fontSize: 18,
    fontWeight: 'bold',
  },
  grandTotalValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: c.success,
  },
  shortcutsContainer: {
    padding: 16,
    backgroundColor: c.border,
  },
  shortcutRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 8,
  },
  shortcutText: {
    fontSize: 12,
    color: c.textSecondary,
    backgroundColor: c.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  checkoutBtn: {
    backgroundColor: '#1976d2',
    paddingVertical: 12,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
  },
  checkoutBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
  },
  mobileTabBar: {
    flexDirection: 'row',
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderColor: c.border,
  },
  mobileTabBtn: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  mobileTabBtnActive: {
    borderBottomColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  mobileTabBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: c.textSecondary,
  },
  mobileTabBtnTextActive: {
    color: '#2563EB',
    fontWeight: '700',
  },
  mobileFloatingCartBtn: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 8,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  cartCountPill: {
    backgroundColor: c.surface,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  cartCountPillText: {
    color: '#2563EB',
    fontSize: 12,
    fontWeight: '700',
  },
  mobileFloatingCartText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  mobileFloatingCartTotal: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  backToProductsBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: c.background,
    borderRadius: 6,
    marginRight: 4,
  },
  backToProductsBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: c.text,
  },
  posCustomerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: c.background,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderColor: c.border,
    gap: 8,
  },
  posCustomerBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  posCustomerAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: c.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  posCustomerAvatarActive: {
    backgroundColor: '#DBEAFE',
  },
  posCustomerName: {
    fontSize: 13,
    fontWeight: '700',
    color: c.text,
  },
  posCustomerSubText: {
    fontSize: 11,
    color: c.textSecondary,
  },
  posCustomerResetBtn: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: c.background,
  },
  posCustomerChangeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 6,
  },
  posCustomerChangeBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  customerModalCard: {
    backgroundColor: c.surface,
    borderRadius: 12,
    width: 480,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  customerModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderColor: c.border,
  },
  customerModalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: c.text,
  },
  customerModalCloseBtn: {
    padding: 6,
  },
  walkInOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  walkInTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#166534',
  },
  walkInSubtitle: {
    fontSize: 11,
    color: '#15803D',
    marginTop: 2,
  },
  walkInSelectBadge: {
    backgroundColor: '#16A34A',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  walkInSelectBadgeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  mobileSectionCard: {
    backgroundColor: c.background,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  sectionHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: c.text,
  },
  sectionSubtitle: {
    fontSize: 11,
    color: c.textSecondary,
    marginBottom: 4,
  },
  modalInput: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    color: c.text,
  },
  modalErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 6,
    padding: 8,
    marginTop: 6,
  },
  modalErrorText: {
    color: '#DC2626',
    fontSize: 12,
    flex: 1,
  },
  applyMobileBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyMobileBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  existingSectionCard: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    padding: 12,
    marginBottom: 14,
  },
  customerListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderColor: c.border,
  },
  customerListItemName: {
    fontSize: 13,
    fontWeight: '600',
    color: c.text,
  },
  customerListItemPhone: {
    fontSize: 11,
    color: c.textSecondary,
    marginTop: 1,
  },
});


