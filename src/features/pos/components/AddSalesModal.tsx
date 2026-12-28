import React, { useState, useEffect, useMemo, useRef } from 'react';
import { usePermissions } from '../../../core/auth/usePermissions';
import { useAuthStore } from '../../../core/auth/auth.store';
import { describeShortages, findOversold, OversellLine, OVERSELL_PERMISSION } from '../utils/oversell';
import { OversellPrompt, OversellPromptState } from './OversellPrompt';
import { dateError, getLocalDateString } from '../../../shared/utils/dateUtils';
import { discountError } from '../../../shared/utils/discountCheck';
import { billPayment, editPaymentState } from '../../../shared/utils/editPaymentState';
import { SweetConfirmModal } from '../../../shared/components/feedback/SweetConfirmModal';
import {
  Alert,
  View,
  StyleSheet,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Platform,
} from 'react-native';
import { useTheme } from '../../../shared/theme/theme';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { WarehouseSelect } from '../../../shared/components/forms/WarehouseSelect';
import { documentAsBill } from '../../../shared/utils/convertDocument';
import { contactError } from '../../../shared/utils/contactCheck';
import { useWarehouses } from '../../settings/api/useMasters';
import { getWarehouseStock } from '../../../core/repositories/warehouseStock';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { ProductSearchSelect } from '../../../shared/components/inputs/ProductSearchSelect';
import {
  X,
  Plus,
  Minus,
  Calendar,
  Trash2,
  ShoppingCart,
  AlertCircle,
  User,
  Check,
  Package,
} from 'lucide-react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useCustomers, useAddCustomer, CUSTOMER_QUERY_KEY } from '../../customers/api/useCustomer';
import { useCustomerStore } from '../../customers/store/customerStore';
import { Customer, Quotation, Sale } from '../../../types/models';
import { saleRepository } from '../../../core/repositories/SaleRepository';
import { customerRepository } from '../../../core/repositories/CustomerRepository';
import { productRepository } from '../../../core/repositories/ProductRepository';
import { useSuppliers } from '../../suppliers/api/useSupplier';
import { useProductStore } from '../../products/store/productStore';
import { useCreateSale, useUpdateSale } from '../api/useSales';
import { useUnits } from '../../units/api/useUnit';
import { useSubUnits } from '../../sub_units/api/useSubUnit';
import { useBrands } from '../../brands/api/useBrand';
import { Product } from '../../products/types';
import { ReceiptPrintPreviewModal, ReceiptPrintData } from './ReceiptPrintPreviewModal';
import { PriceType, getProductPriceByType } from '../utils/priceUtils';
import { billGst } from '../../../shared/utils/billGst';
import { useBillNumber } from '../../../core/device/useBillNumber';

interface SaleItemRow {
  productId: number;
  productName: string;
  sku?: string;
  quantity: number | string;
  unitPrice: number | string;
  discount: number | string;
  gst: number | string;
  unit?: string;
  unitType?: 'base' | 'sub';
  baseUnitName?: string;
  subUnitName?: string;
  subUnit?: string;
  brand?: string;
  brandName?: string;
  conversionRate?: number;
  basePrice?: number;
  subPrice?: number;
  baseCost?: number;
  subCost?: number;
  unitCost?: number;
  wholesalePrice?: number;
  retailPrice?: number;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  editSaleId?: number | string | null;
  /** The new bill starts with these lines; saving marks the quotation as billed */
  fromQuotation?: Quotation | null;
}

export const AddSalesModal: React.FC<Props> = ({ visible, onClose, editSaleId, fromQuotation }) => {
  // Changing a party's previous balance needs 'customers:adjust_balance'; the server rejects it otherwise (audit SAL-02)
  const { can } = usePermissions();
  const canAdjustBalance = can('customers:adjust_balance');
  const theme = useTheme();
  const { isMobile, windowHeight } = useResponsive();

  // Queries & Mutations
  const queryClient = useQueryClient();
  const { data: customers = [], refetch: refetchCustomers } = useCustomers();
  const { data: suppliers = [] } = useSuppliers();
  const { products, fetchProducts } = useProductStore();
  const { data: unitList = [] } = useUnits();
  const { data: subUnitList = [] } = useSubUnits();
  const { data: brandsList = [] } = useBrands();
  const createSaleMutation = useCreateSale();
  const [oversellPrompt, setOversellPrompt] = useState<OversellPromptState | null>(null);
  // Lines of the sale being edited that already took stock (completed): available again on save
  const editReleasedLinesRef = useRef<OversellLine[]>([]);
  const updateSaleMutation = useUpdateSale();
  const addCustomerMutation = useAddCustomer();

  // Form State
  const [customerId, setCustomerId] = useState<string>('');
  const [supplierId, setSupplierId] = useState<string>('');
  const [warehouseId, setWarehouseId] = useState<number | undefined>(undefined);
  const { rows: warehouses } = useWarehouses();
  const [date, setDate] = useState<string>(() => getLocalDateString());
  const { number: reference, setNumber: setReference, reset: offerNextNumber, take: takeNumber } = useBillNumber('S', date, visible);
  const [status, setStatus] = useState<'Completed' | 'Pending' | 'Ordered'>('Completed');
  const [orderTax, setOrderTax] = useState<string>('0');
  const [orderDiscount, setOrderDiscount] = useState<string>('0');
  const [shipping, setShipping] = useState<string>('0');
  const user = useAuthStore((state) => state.user);
  const userName = user?.fullName || user?.name || user?.username || 'Admin';
  const [biller, setBiller] = useState<string>(userName);
  const [notes, setNotes] = useState<string>('');
  const [priceType, setPriceType] = useState<PriceType>('wholesale');

  // Quick Add Customer State
  const [showAddCustomerModal, setShowAddCustomerModal] = useState<boolean>(false);
  const [newCustomerName, setNewCustomerName] = useState<string>('');
  const [newCustomerPhone, setNewCustomerPhone] = useState<string>('');
  const [customerModalError, setCustomerModalError] = useState<string | null>(null);
  const [isSavingCustomer, setIsSavingCustomer] = useState<boolean>(false);
  const [localAddedCustomers, setLocalAddedCustomers] = useState<Customer[]>([]);

  // Quick Add Product State
  const [showAddProductModal, setShowAddProductModal] = useState<boolean>(false);
  const [newProductName, setNewProductName] = useState<string>('');
  const [newProductSku, setNewProductSku] = useState<string>('');
  const [newProductRetailPrice, setNewProductRetailPrice] = useState<string>('');
  const [newProductWholesalePrice, setNewProductWholesalePrice] = useState<string>('');
  const [newProductPurchasePrice, setNewProductPurchasePrice] = useState<string>('');
  const [newProductUnitId, setNewProductUnitId] = useState<string>('');
  const [newProductStock, setNewProductStock] = useState<string>('0');
  const [productModalError, setProductModalError] = useState<string | null>(null);
  const [isSavingProduct, setIsSavingProduct] = useState<boolean>(false);

  // Customer Previous Balance / Advance in Invoice State
  const [showPreviousBalance, setShowPreviousBalance] = useState<boolean>(false);
  const [balanceType, setBalanceType] = useState<'due' | 'advance'>('due');
  const [previousBalanceAmount, setPreviousBalanceAmount] = useState<string>('0');
  const [customerRawBalance, setCustomerRawBalance] = useState<number>(0);
  const [unpaidInvoicesCount, setUnpaidInvoicesCount] = useState<number>(0);
  const [isLoadingBalance, setIsLoadingBalance] = useState<boolean>(false);
  const loadedEditCustomerRef = useRef<string | null>(null);
  const loadedWarehouseRef = useRef<number | undefined>(undefined);
  // Balance shown on the bill being edited, to put back when its own customer is selected again
  const loadedEditBalanceRef = useRef<{ show: boolean; type: 'due' | 'advance'; amount: string; raw: number } | null>(null);
  // Received for the edited bill through the Payments screen
  const [otherReceipts, setOtherReceipts] = useState<number>(0);
  const [balanceChangePrompt, setBalanceChangePrompt] = useState<string | null>(null);

  // Payment Status & Received Amount State
  const [paymentStatus, setPaymentStatus] = useState<'Paid' | 'Unpaid' | 'Partial'>('Paid');
  const paymentChosenRef = useRef<boolean>(false);
  const [amountReceived, setAmountReceived] = useState<string>('');

  // Product Search & Items Table
  const [, setSearchQuery] = useState<string>('');
  const [, setIsSearching] = useState<boolean>(false);
  const [items, setItems] = useState<SaleItemRow[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [printData, setPrintData] = useState<ReceiptPrintData | null>(null);
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const qtyInputRefs = useRef<(any | null)[]>([]);

  const focusQtyInput = (idx: number) => {
    const target = qtyInputRefs.current[idx];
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
      refetchCustomers();
      // Current stock for the "not enough stock" check
      fetchProducts().catch(() => {});
      setErrorMessage(null);
      setPriceType('wholesale');
      setShowAddCustomerModal(false);
      setNewCustomerName('');
      setNewCustomerPhone('');
      setCustomerModalError(null);
      setShowAddProductModal(false);
      setNewProductName('');
      setNewProductSku('');
      setNewProductRetailPrice('');
      setNewProductWholesalePrice('');
      setNewProductPurchasePrice('');
      setNewProductUnitId('');
      setNewProductStock('0');
      setProductModalError(null);

      editReleasedLinesRef.current = [];
      setOtherReceipts(0);
      setBalanceChangePrompt(null);
      if (editSaleId || fromQuotation) {
        const numericId = Number(editSaleId);
        (async () => {
          try {
            let existingSale: any = null;
            let existingItems: any[] = [];
            if (fromQuotation) {
              const filled = documentAsBill(fromQuotation, useProductStore.getState().products);
              existingSale = filled.bill;
              existingItems = filled.items;
            }
            if (/^\d+$/.test(String(editSaleId)) && numericId > 0 && numericId < 1000000000000) {
              try {
                existingSale = await saleRepository.fetchByIdFromApi(numericId);
                if (existingSale?.items && existingSale.items.length > 0) {
                  existingItems = existingSale.items;
                }
              } catch (e) {
                console.warn('API fetch for edit sale fallback:', e);
              }
            }
            if (!existingSale) {
              existingSale = await saleRepository.getById(numericId);
            }
            if (!fromQuotation && (!existingItems || existingItems.length === 0)) {
              existingItems = await saleRepository.getItemsForSale(numericId);
            }
            if ((!existingItems || existingItems.length === 0) && existingSale?.items && existingSale.items.length > 0) {
              existingItems = existingSale.items;
            }

            if (existingSale) {
              const custIdStr = existingSale.customerId ? String(existingSale.customerId) : '';
              loadedEditCustomerRef.current = custIdStr || 'walkin';
              setCustomerId(custIdStr);
              setSupplierId(existingSale.supplierId ? String(existingSale.supplierId) : '');
              setWarehouseId(existingSale.warehouseId);
              loadedWarehouseRef.current = existingSale.warehouseId;
              setDate(existingSale.date && !fromQuotation ? getLocalDateString(existingSale.date) : getLocalDateString());
              if (fromQuotation) offerNextNumber();
              else setReference(existingSale.reference || existingSale.invoiceNumber || `SL-${numericId}`);
              setStatus(fromQuotation ? 'Completed' : (existingSale.status as any) || 'Completed');
              const oldStatus = String(existingSale.status || 'Completed').toUpperCase();
              editReleasedLinesRef.current =
                !fromQuotation && oldStatus === 'COMPLETED' ? (existingItems || []).map((it: any) => ({
                  productId: it.productId,
                  quantity: it.quantity,
                  unitType: it.unitType || 'base',
                  conversionRate: it.conversionRate,
                  baseQuantity: it.baseQuantity,
                })) : [];
              setOrderTax(String(existingSale.orderTax || 0));
              // `discount` is the total; the item discounts are filled in on their lines
              const lineDiscounts = (existingItems || []).reduce((sum: number, it: any) => sum + Number(it.discount || 0), 0);
              setOrderDiscount(String(Math.max(0, Number((Number(existingSale.discount || 0) - lineDiscounts).toFixed(2)))));
              setShipping(String(existingSale.shipping || 0));
              setBiller(existingSale.biller || userName);

              // Detect price tier from notes or customer
              let detectedPriceType: PriceType = 'wholesale';
              const rawNotes = String(existingSale.notes || '');
              if (rawNotes.includes('[Retail]')) {
                detectedPriceType = 'retail';
              } else if (rawNotes.includes('[Wholesale]')) {
                detectedPriceType = 'wholesale';
              } else if ((existingSale as any).customerType === 'retail') {
                detectedPriceType = 'retail';
              }
              setPriceType(detectedPriceType);
              setNotes(rawNotes.replace(/\s*\[(Wholesale|Retail)\]\s*/gi, '').trim());

              const prevDueVal = Number(existingSale.previousDue ?? (existingSale as any).previous_due ?? 0);
              const advVal = Number(existingSale.advancePayment ?? (existingSale as any).advance_payment ?? 0);
              const isShowBal = Boolean(
                existingSale.showPreviousBalance ??
                (existingSale as any).show_previous_balance ??
                (prevDueVal > 0 || advVal > 0)
              );

              const loadedBalance = {
                show: isShowBal && (prevDueVal > 0 || advVal > 0),
                type: (isShowBal && prevDueVal <= 0 && advVal > 0 ? 'advance' : 'due') as 'due' | 'advance',
                amount: String(isShowBal ? prevDueVal || advVal : 0),
                raw: isShowBal ? prevDueVal || -advVal : 0,
              };
              loadedEditBalanceRef.current = loadedBalance;
              setShowPreviousBalance(loadedBalance.show);
              setBalanceType(loadedBalance.type);
              setPreviousBalanceAmount(loadedBalance.amount);
              setCustomerRawBalance(loadedBalance.raw);

              // Same basis the form saves with (bill + previous due), not the server's per-bill status
              const editPay = editPaymentState({
                paid: Number(existingSale.paid || 0),
                cashReceived: existingSale.cashReceived,
                total: Number(existingSale.total || 0),
                previousDue: isShowBal ? prevDueVal : 0,
                advancePayment: isShowBal ? advVal : 0,
              });
              setPaymentStatus(editPay.status);
              setAmountReceived(editPay.amountReceived);
              setOtherReceipts(editPay.otherReceipts);

              if (existingItems && existingItems.length > 0) {
                const latestProds = useProductStore.getState().products;
                const mappedItems: SaleItemRow[] = existingItems.map((item: any) => {
                  const prod = latestProds.find((p) => p.id === Number(item.productId)) || products.find((p) => p.id === Number(item.productId));
                  const wholesaleP = prod ? getProductPriceByType(prod, 'wholesale') : Number(item.unitPrice || 0);
                  const retailP = prod ? getProductPriceByType(prod, 'retail') : Number(item.unitPrice || 0);
                  const cRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : (prod?.conversionRate ? Number(prod.conversionRate) : 1);
                  const brandRaw = item.brandName || item.brand || (prod ? getBrandName(prod) : undefined);
                  const brandName = brandRaw && brandRaw !== 'N/A' ? brandRaw : undefined;

                  const baseUnit = unitList.find((u: any) => 
                    String(u.id) === String(prod?.unitId || prod?.baseUnitId) || 
                    String(u.backendId) === String(prod?.unitId || prod?.baseUnitId)
                  );
                  const subUnit = subUnitList.find((s: any) => 
                    (prod?.subUnitId && (String(s.id) === String(prod?.subUnitId) || String(s.backendId) === String(prod?.subUnitId))) ||
                    (prod?.subunitId && (String(s.id) === String(prod?.subunitId) || String(s.backendId) === String(prod?.subunitId)))
                  );

                  const resolvedBaseUnitName = (item.baseUnitName && item.baseUnitName !== 'Box')
                    ? item.baseUnitName
                    : (baseUnit?.name || baseUnit?.shortName || (prod as any)?.baseUnitName || (prod as any)?.unit || (prod as any)?.unitName || (item.unit && item.unit !== 'Box' && item.unit !== 'Pcs' ? item.unit : 'Unit'));

                  const resolvedSubUnitName = item.subUnitName || subUnit?.name || (subUnit as any)?.shortName || (prod as any)?.subUnitName || prod?.subUnit?.name || undefined;
                  const fallbackSubName = resolvedSubUnitName || 'Pcs';

                  // Accurately determine whether item was originally in base or sub unit
                  const rawItemUnit = (item.unit || '').trim().toLowerCase();
                  const isSubByName = Boolean(rawItemUnit && (
                    (resolvedSubUnitName && rawItemUnit === resolvedSubUnitName.toLowerCase()) ||
                    (subUnit?.name && rawItemUnit === subUnit.name.toLowerCase()) ||
                    ((subUnit as any)?.shortName && rawItemUnit === (subUnit as any).shortName.toLowerCase())
                  ));
                  const isBaseByName = Boolean(rawItemUnit && (
                    (resolvedBaseUnitName && rawItemUnit === resolvedBaseUnitName.toLowerCase()) ||
                    (baseUnit?.name && rawItemUnit === baseUnit.name.toLowerCase()) ||
                    (baseUnit?.shortName && rawItemUnit === baseUnit.shortName.toLowerCase())
                  ));

                  const baseRef = detectedPriceType === 'retail' ? retailP : wholesaleP;
                  const subRef = cRate > 0 ? baseRef / cRate : baseRef;
                  const isPriceCloserToSub = cRate > 1 && baseRef > 0 && Math.abs(Number(item.unitPrice) - subRef) < Math.abs(Number(item.unitPrice) - baseRef);

                  let effectiveUnitType: 'base' | 'sub';
                  if (item.unitType === 'sub' || item.unitType === 'base') {
                    effectiveUnitType = item.unitType;
                  } else if (isPriceCloserToSub) {
                    effectiveUnitType = 'sub';
                  } else if (isSubByName) {
                    effectiveUnitType = 'sub';
                  } else if (isBaseByName) {
                    effectiveUnitType = 'base';
                  } else {
                    effectiveUnitType = 'base';
                  }

                  const effectiveUnit = effectiveUnitType === 'sub' ? fallbackSubName : resolvedBaseUnitName;
                  const effectivePrice = Number(item.unitPrice || 0);

                  let basePrice: number;
                  let subPrice: number;
                  if (effectiveUnitType === 'base') {
                    basePrice = effectivePrice;
                    subPrice = cRate > 0 ? Number((effectivePrice / cRate).toFixed(2)) : effectivePrice;
                  } else {
                    subPrice = effectivePrice;
                    basePrice = cRate > 0 ? Number((effectivePrice * cRate).toFixed(2)) : effectivePrice;
                    if (prod && Math.abs(retailP - basePrice) < 0.05) basePrice = retailP;
                    if (prod && Math.abs(wholesaleP - basePrice) < 0.05) basePrice = wholesaleP;
                  }

                  const itemCost = Number(item.unitCost || prod?.cost || prod?.purchasePrice || 0);
                  const baseCost = effectiveUnitType === 'base' ? itemCost : (cRate > 0 ? Number((itemCost * cRate).toFixed(4)) : itemCost);
                  const subCost = effectiveUnitType === 'sub' ? itemCost : (cRate > 0 ? Number((itemCost / cRate).toFixed(4)) : itemCost);

                  return {
                    productId: Number(item.productId),
                    productName: item.productName || prod?.name || `Product #${item.productId}`,
                    sku: item.sku || prod?.sku,
                    brand: brandName,
                    brandName: brandName,
                    subUnit: resolvedSubUnitName,
                    subUnitName: resolvedSubUnitName || (cRate > 1 ? 'Pcs' : undefined),
                    quantity: Number(item.quantity || 1),
                    unitPrice: effectivePrice,
                    discount: Number(item.discount || 0),
                    gst: Number(item.gst || item.taxRate || item.tax || 0),
                    unit: effectiveUnit,
                    unitType: effectiveUnitType,
                    baseUnitName: resolvedBaseUnitName,
                    conversionRate: cRate,
                    basePrice,
                    subPrice,
                    baseCost,
                    subCost,
                    wholesalePrice: wholesaleP,
                    retailPrice: retailP,
                    unitCost: itemCost,
                  };
                });
                setItems(mappedItems);
              } else {
                setItems([]);
              }
            }
          } catch (err) {
            console.warn('Error loading sale for editing:', err);
          }
        })();
      } else {
        setDate(getLocalDateString());
        offerNextNumber();
        setItems([]);
        setCustomerId('');
        setSupplierId('');
        setWarehouseId(undefined);
        setStatus('Completed');
        setOrderTax('0');
        setOrderDiscount('0');
        setShipping('0');
        setNotes('');
        setBiller(userName);
        setPaymentStatus('Paid');
        paymentChosenRef.current = false;
        setAmountReceived('');
        setShowPreviousBalance(false);
        setPreviousBalanceAmount('0');
        setCustomerRawBalance(0);
        setUnpaidInvoicesCount(0);
      }
    }
  }, [visible, editSaleId, fromQuotation, fetchProducts]);

  // A walk-in customer pays at once, a known one can buy on credit. The user's own choice stays.
  const chooseCustomer = (id: string) => {
    setCustomerId(id);
    if (editSaleId || paymentChosenRef.current || status !== 'Completed') return;
    setPaymentStatus(!id || id === 'walkin' ? 'Paid' : 'Unpaid');
  };

  // Handle Wholesale vs Retail Price Type Switching
  const handlePriceTypeChange = (newType: PriceType) => {
    if (newType === priceType) return;
    setPriceType(newType);

    setItems((prevItems) =>
      prevItems.map((item) => {
        const prod = products.find((p) => p.id === item.productId);
        const wholesaleP = prod ? getProductPriceByType(prod, 'wholesale') : (item.wholesalePrice || item.basePrice || 0);
        const retailP = prod ? getProductPriceByType(prod, 'retail') : (item.retailPrice || item.basePrice || 0);
        const newBasePrice = newType === 'wholesale' ? wholesaleP : retailP;
        const cRate = item.conversionRate && item.conversionRate > 0 ? item.conversionRate : 1;
        const newSubPrice = cRate > 0 ? Number((newBasePrice / cRate).toFixed(2)) : newBasePrice;
        const newUnitPrice = item.unitType === 'sub' ? newSubPrice : newBasePrice;

        return {
          ...item,
          wholesalePrice: wholesaleP,
          retailPrice: retailP,
          basePrice: newBasePrice,
          subPrice: newSubPrice,
          unitPrice: newUnitPrice,
        };
      })
    );
  };

  // Quick Add Customer Handler
  const handleQuickAddCustomer = async () => {
    const trimmedName = newCustomerName.trim();
    const trimmedPhone = newCustomerPhone.trim();

    if (!trimmedName && !trimmedPhone) {
      setCustomerModalError('Please enter customer mobile number or name.');
      return;
    }

    const wrong = contactError(trimmedPhone);
    if (wrong) {
      setCustomerModalError(wrong);
      return;
    }

    try {
      setIsSavingCustomer(true);
      setCustomerModalError(null);

      let targetCustomer: Customer | null = null;

      // 1. If mobile number is provided, check unique phone first
      if (trimmedPhone) {
        const existingPhone = allCustomers.find((c) =>
          customerRepository.isPhoneMatch(c.phone, trimmedPhone)
        );
        if (existingPhone) {
          targetCustomer = existingPhone;
        } else {
          targetCustomer = await customerRepository.findOrCreateByPhone(
            trimmedPhone,
            trimmedName || `Customer ${trimmedPhone}`
          );
        }
      } else if (trimmedName) {
        // 2. Check by name
        const existingName = allCustomers.find(
          (c) => c.name?.trim().toLowerCase() === trimmedName.toLowerCase()
        );
        if (existingName) {
          targetCustomer = existingName;
        } else {
          targetCustomer = await addCustomerMutation.mutateAsync({
            name: trimmedName,
          });
        }
      }

      if (targetCustomer && targetCustomer.id) {
        setLocalAddedCustomers((prev) => {
          const filtered = prev.filter(
            (p) =>
              String(p.id) !== String(targetCustomer!.id) &&
              p.name?.trim().toLowerCase() !== targetCustomer!.name?.trim().toLowerCase()
          );
          return [...filtered, targetCustomer!];
        });
        try {
          useCustomerStore.getState().addCustomer(targetCustomer);
        } catch {}

        chooseCustomer(String(targetCustomer.id));
        if (trimmedPhone && trimmedName && targetCustomer.name?.trim().toLowerCase() !== trimmedName.toLowerCase()) {
          Alert.alert('Existing customer selected', `The phone number ${trimmedPhone} already belongs to "${targetCustomer.name}"`);
        }
      }
      setNewCustomerName('');
      setNewCustomerPhone('');
      setShowAddCustomerModal(false);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to add customer.';
      setCustomerModalError(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setIsSavingCustomer(false);
    }
  };

  // Quick Add Product Handler
  const handleQuickAddProduct = async () => {
    const trimmed = newProductName.trim();
    if (!trimmed) {
      setProductModalError('Please enter product name.');
      return;
    }

    const retailP = parseFloat(newProductRetailPrice);
    const wholesaleP = parseFloat(newProductWholesalePrice);

    if ((isNaN(retailP) || retailP <= 0) && (isNaN(wholesaleP) || wholesaleP <= 0)) {
      setProductModalError('Please enter a valid price (Retailer or Wholesale).');
      return;
    }

    try {
      setIsSavingProduct(true);
      setProductModalError(null);

      const finalRetail = !isNaN(retailP) && retailP > 0 ? retailP : wholesaleP;
      const finalWholesale = !isNaN(wholesaleP) && wholesaleP > 0 ? wholesaleP : retailP;
      const finalPurchase = parseFloat(newProductPurchasePrice) || 0;
      const finalStock = parseFloat(newProductStock) || 0;
      const finalSku = newProductSku.trim() || `SKU-${Math.floor(100000 + Math.random() * 900000)}`;
      const selectedUnit = newProductUnitId || (unitList.length > 0 ? String(unitList[0].id) : undefined);
      if (finalPurchase < 0 || finalStock < 0 || wholesaleP < 0 || retailP < 0) {
        throw new Error('Prices and stock cannot be negative');
      }

      const created = await productRepository.createDirect({
        name: trimmed,
        sku: finalSku,
        productCode: finalSku,
        retailPrice: finalRetail,
        wholesalePrice: finalWholesale,
        purchasePrice: finalPurchase,
        price: finalRetail,
        cost: finalPurchase,
        unitId: selectedUnit ? Number(selectedUnit) : undefined,
        baseUnitId: selectedUnit ? Number(selectedUnit) : undefined,
        baseUnitName: unitList.find((u) => String(u.id) === selectedUnit)?.name,
        stockQuantity: finalStock,
        openingStock: finalStock,
      });

      if (created && created.id) {
        try {
          useProductStore.getState().addProduct(created as any);
        } catch {}

        // Directly add newly created product to the sale items list with proper ID
        handleAddProduct(created as any);
      }

      setNewProductName('');
      setNewProductSku('');
      setNewProductRetailPrice('');
      setNewProductWholesalePrice('');
      setNewProductPurchasePrice('');
      setNewProductUnitId('');
      setNewProductStock('0');
      setProductModalError(null);
      setShowAddProductModal(false);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to add product.';
      setProductModalError(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setIsSavingProduct(false);
    }
  };

  // Merged Customer Options
  const allCustomers = useMemo(() => {
    const list = [...customers];
    for (const c of localAddedCustomers) {
      if (
        !list.some(
          (existing) =>
            String(existing.id) === String(c.id) ||
            existing.name?.trim().toLowerCase() === c.name?.trim().toLowerCase()
        )
      ) {
        list.push(c);
      }
    }
    return list;
  }, [customers, localAddedCustomers]);

  // Keep customerId in sync if a temp negative customer ID resolves to positive server ID in customers
  useEffect(() => {
    if (!customerId) return;
    const num = Number(customerId);
    if (num < 0) {
      const local = localAddedCustomers.find((l) => String(l.id) === customerId);
      if (local && local.name) {
        const matched = customers.find(
          (c) =>
            c.name?.trim().toLowerCase() === local.name.trim().toLowerCase() &&
            Number(c.id) > 0
        );
        if (matched) {
          setCustomerId(String(matched.id));
        }
      }
    }
  }, [customers, customerId, localAddedCustomers]);

  const customerOptions = useMemo(() => {
    const list = [
      {
        label: 'Walk-in Customer (No info / Cash)',
        value: 'walkin',
      },
      ...allCustomers.map((c) => {
        const phoneDisplay = c.phone ? ` (${c.phone})` : '';
        const bal = Number(c.outstandingBalance || 0);
        let balText = '';
        if (bal > 0) balText = ` (Due: ₹${bal.toFixed(2)})`;
        else if (bal < 0) balText = ` (Advance: ₹${Math.abs(bal).toFixed(2)})`;
        return {
          label: `${c.name}${phoneDisplay}${balText}`,
          value: String(c.id),
        };
      }),
    ];
    return list;
  }, [allCustomers]);

  const supplierOptions = useMemo(() => {
    return suppliers.map((s) => ({
      label: s.name,
      value: String(s.id),
    }));
  }, [suppliers]);

  const unitOptions = useMemo(() => {
    return unitList.map((u: any) => ({
      label: u.name || u.shortName || 'Unit',
      value: String(u.id ?? u.backendId),
    }));
  }, [unitList]);

  const selectedCustomer = useMemo(() => {
    if (!customerId || customerId === 'walkin') return null;
    return allCustomers.find((c) => String(c.id) === String(customerId));
  }, [allCustomers, customerId]);

  useEffect(() => {
    // If editSaleId is active and we are loading the initial customer of the existing sale,
    // do not wipe out or overwrite the existing sale's stored previous balance
    if (editSaleId && loadedEditCustomerRef.current === String(customerId)) {
      setIsLoadingBalance(false);
      const loaded = loadedEditBalanceRef.current;
      if (loaded) {
        setShowPreviousBalance(loaded.show);
        setBalanceType(loaded.type);
        setPreviousBalanceAmount(loaded.amount);
        setCustomerRawBalance(loaded.raw);
      }
      return;
    }

    // Immediately clear previous balance states so new customer doesn't show old customer's dues
    setShowPreviousBalance(false);
    setPreviousBalanceAmount('0');
    setCustomerRawBalance(0);
    setUnpaidInvoicesCount(0);

    if (!customerId || !selectedCustomer) {
      setIsLoadingBalance(false);
      return;
    }

    let isCurrent = true;
    setIsLoadingBalance(true);

    saleRepository
      .getCustomerPreviousBalance(
        selectedCustomer.id,
        selectedCustomer.name,
        editSaleId ? Number(editSaleId) : undefined
      )
      .then((res) => {
        if (!isCurrent) return;
        setUnpaidInvoicesCount(res.unpaidCount || 0);

        const computedBal = res.totalDue > 0 ? res.totalDue : (res.advance > 0 ? -res.advance : 0);
        queryClient.setQueryData<Customer[]>(CUSTOMER_QUERY_KEY, (old) => {
          if (!old) return old;
          return old.map((c) =>
            String(c.id) === String(selectedCustomer.id)
              ? { ...c, outstandingBalance: computedBal }
              : c
          );
        });

        if (res.totalDue > 0) {
          setCustomerRawBalance(res.totalDue);
          setBalanceType('due');
          setPreviousBalanceAmount(String(res.totalDue));
          setShowPreviousBalance(true);
        } else if (res.advance > 0) {
          setCustomerRawBalance(-res.advance);
          setBalanceType('advance');
          setPreviousBalanceAmount(String(res.advance));
          setShowPreviousBalance(true);
        } else {
          // Cleared. The customer in the list can still show an older balance: never use that one
          setCustomerRawBalance(0);
          setBalanceType('due');
          setPreviousBalanceAmount('0');
          setShowPreviousBalance(false);
        }
      })
      .catch((err) => {
        if (!isCurrent) return;
        console.warn('Failed to fetch customer invoice dues:', err);
        setCustomerRawBalance(0);
        setBalanceType('due');
        setPreviousBalanceAmount('0');
        setShowPreviousBalance(false);
      })
      .finally(() => {
        if (isCurrent) {
          setIsLoadingBalance(false);
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [customerId, selectedCustomer?.id, editSaleId]);

  const selectedSupplier = useMemo(() => {
    return suppliers.find((s) => String(s.id) === String(supplierId));
  }, [suppliers, supplierId]);

  const statusOptions = [
    { label: 'Completed', value: 'Completed' },
    { label: 'Pending', value: 'Pending' },
    { label: 'Ordered', value: 'Ordered' },
  ];

  const paymentStatusOptions = [
    { label: 'Paid (Cash / Full)', value: 'Paid' },
    { label: 'Unpaid (Due / Udhar)', value: 'Unpaid' },
    { label: 'Partial (Partial Due)', value: 'Partial' },
  ];

  const brandsMap = useMemo(() => {
    const map: Record<string, string> = {};
    brandsList.forEach((b: any) => {
      if (b && b.id && b.name) map[String(b.id)] = b.name;
    });
    return map;
  }, [brandsList]);

  const getBrandName = (p: Product) => {
    return p.brandName || p.brand?.name || (p.brandId ? brandsMap[String(p.brandId)] : undefined) || 'N/A';
  };



  // Add Product to Table
  const handleAddProduct = (product: Product, initialQuantity: number = 1) => {
    const qtyToAdd = typeof initialQuantity === 'number' && initialQuantity > 0 ? initialQuantity : 1;
    const existingIndex = items.findIndex((i) => i.productId === product.id);
    if (existingIndex >= 0) {
      const updated = [...items];
      const curr = parseFloat(String(updated[existingIndex].quantity)) || 0;
      updated[existingIndex].quantity = Number((curr + qtyToAdd).toFixed(4));
      setItems(updated);
    } else {
      const wholesaleP = getProductPriceByType(product, 'wholesale');
      const retailP = getProductPriceByType(product, 'retail');
      const basePrice = priceType === 'wholesale' ? wholesaleP : retailP;
      const baseCost = product.cost || product.purchasePrice || 0;
      const cRate = product.conversionRate && Number(product.conversionRate) > 0 ? Number(product.conversionRate) : 1;

      const baseUnit = unitList.find((u: any) => String(u.id) === String(product.unitId || product.baseUnitId) || String(u.backendId) === String(product.unitId || product.baseUnitId));
      const subUnit = subUnitList.find((s: any) => 
        (product.subUnitId && (String(s.id) === String(product.subUnitId) || String(s.backendId) === String(product.subUnitId))) ||
        (product.subunitId && (String(s.id) === String(product.subunitId) || String(s.backendId) === String(product.subunitId)))
      );

      const baseUnitName = baseUnit?.name || baseUnit?.shortName || (product as any).baseUnitName || 'Unit';
      const resolvedSubUnitName = subUnit?.name || (product as any).subUnitName || product.subUnit?.name || undefined;

      // Default for sales: base unit unless explicitly chosen
      const initialType: 'base' | 'sub' = 'base';
      const initialUnit = baseUnitName;

      const subPrice = cRate > 0 ? Number((basePrice / cRate).toFixed(2)) : basePrice;
      const subCost = cRate > 0 ? Number((baseCost / cRate).toFixed(4)) : baseCost;

      const initialPrice = basePrice;
      const initialCost = baseCost;
      const brandRaw = getBrandName(product);
      const brandName = brandRaw && brandRaw !== 'N/A' ? brandRaw : undefined;

      setItems((prev) => [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          brand: brandName,
          brandName: brandName,
          subUnit: resolvedSubUnitName,
          subUnitName: resolvedSubUnitName || (cRate > 1 ? 'Pcs' : undefined),
          quantity: qtyToAdd,
          unitPrice: initialPrice,
          basePrice,
          subPrice,
          baseCost,
          subCost,
          unitCost: initialCost,
          discount: 0,
          gst: billGst(product),
          unit: initialUnit,
          unitType: initialType,
          baseUnitName,
          conversionRate: cRate,
          wholesalePrice: wholesaleP,
          retailPrice: retailP,
        },
      ]);
    }
    setSearchQuery('');
    setIsSearching(false);
  };

  const handleToggleUnit = (index: number) => {
    const item = items[index];
    // The product is sold in one unit only
    if (item.unitType === 'base' && !item.subUnitName) return;
    const nextType: 'base' | 'sub' = item.unitType === 'base' ? 'sub' : 'base';
    const nextUnit = nextType === 'base' ? (item.baseUnitName || 'Unit') : (item.subUnitName || 'Pcs');
    const nextPrice = nextType === 'base' ? (item.basePrice || Number(item.unitPrice)) : (item.subPrice || Number(((parseFloat(String(item.unitPrice)) || 0) / (item.conversionRate || 1)).toFixed(2)));
    const nextCost = nextType === 'base' ? (item.baseCost || 0) : (item.subCost || Number(((item.baseCost || 0) / (item.conversionRate || 1)).toFixed(4)));

    const updated = [...items];
    updated[index] = {
      ...item,
      unitType: nextType,
      unit: nextUnit,
      unitPrice: nextPrice,
      unitCost: nextCost,
    };
    setItems(updated);
  };

  // Update item field
  const handleUpdateItem = (index: number, field: keyof SaleItemRow, value: any) => {
    const updated = [...items];
    updated[index] = { ...updated[index], [field]: value };
    setItems(updated);
  };

  // Remove item
  const handleRemoveItem = (index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  // Calculated Line Items
  const calculatedItems = useMemo(() => {
    return items.map((item) => {
      const parsedQty = parseFloat(String(item.quantity));
      const effectiveQty = !isNaN(parsedQty) && parsedQty > 0 ? parsedQty : 0;
      const unitPriceNum = parseFloat(String(item.unitPrice)) || 0;
      const discountNum = parseFloat(String(item.discount)) || 0;
      const gstNum = parseFloat(String(item.gst)) || 0;
      const rawSubtotal = effectiveQty * unitPriceNum;
      const netSubtotal = Math.max(0, rawSubtotal - discountNum);
      const taxAmount = netSubtotal * (gstNum / 100);
      const total = netSubtotal + taxAmount;
      return {
        ...item,
        quantity: item.quantity,
        taxAmount,
        total,
      };
    });
  }, [items]);

  // Order Totals Calculations
  const itemsSubtotal = useMemo(() => {
    return items.reduce((sum, item) => {
      const parsedQty = parseFloat(String(item.quantity));
      const effectiveQty = !isNaN(parsedQty) && parsedQty > 0 ? parsedQty : 0;
      const unitPriceNum = parseFloat(String(item.unitPrice)) || 0;
      return sum + effectiveQty * unitPriceNum;
    }, 0);
  }, [items]);

  const itemsDiscount = useMemo(() => {
    return items.reduce((sum, item) => sum + (parseFloat(String(item.discount)) || 0), 0);
  }, [items]);

  const itemsTax = useMemo(() => {
    return calculatedItems.reduce((sum, item) => sum + item.taxAmount, 0);
  }, [calculatedItems]);

  const orderTaxNum = parseFloat(orderTax) || 0;
  const orderDiscountNum = parseFloat(orderDiscount) || 0;
  const shippingNum = parseFloat(shipping) || 0;

  const totalDiscount = itemsDiscount + orderDiscountNum;
  const grandTotal = Math.max(
    0,
    itemsSubtotal - totalDiscount + itemsTax + orderTaxNum + shippingNum
  );

  // The amount belongs to one side only: a due of 500 must not turn into an advance of 500
  const handleBalanceTypeChange = (type: 'due' | 'advance') => {
    if (type === balanceType || !canAdjustBalance) return;
    setBalanceType(type);
    const isRealSide = type === 'due' ? customerRawBalance > 0 : customerRawBalance < 0;
    setPreviousBalanceAmount(isRealSide ? String(Math.abs(customerRawBalance)) : '0');
  };

  // Submit Handler
  const handleSubmit = async (opts?: { confirmedOversell?: boolean; confirmedBalanceChange?: boolean }) => {
    if (isSubmitting || createSaleMutation.isPending || updateSaleMutation.isPending) return;
    setErrorMessage(null);
    if (items.length === 0) {
      setErrorMessage('Please add at least one product to the sale.');
      return;
    }
    const wrong = dateError(date, 'date of the bill') || discountError(items, orderDiscount, itemsTax + orderTaxNum + shippingNum);
    if (wrong) {
      setErrorMessage(wrong);
      return;
    }

    // More than the local stock (SAL-09); only completed sales take stock
    if (opts?.confirmedOversell !== true && status === 'Completed') {
      // With several warehouses the goods must lie in the chosen one
      const warehouse = warehouses.find((w) => w.id === warehouseId) || warehouses.find((w) => w.isDefault) || warehouses[0];
      const inWarehouse = warehouses.length > 1 ? await getWarehouseStock(warehouse.id) : null;
      const shortages = findOversold(
        calculatedItems.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          quantity: parseFloat(String(item.quantity)) > 0 ? parseFloat(String(item.quantity)) : 1,
          unitType: item.unitType,
          conversionRate: item.conversionRate,
          baseUnitName: item.baseUnitName,
        })),
        (id) => (inWarehouse ? inWarehouse[id] || 0 : products.find((p) => Number(p.id) === id)?.stockQuantity),
        editSaleId && warehouseId === loadedWarehouseRef.current ? editReleasedLinesRef.current : [],
      );
      if (shortages.length > 0) {
        setOversellPrompt({ lines: describeShortages(shortages), allowed: can(OVERSELL_PERMISSION) });
        return;
      }
    }

    const parsedBalanceAmt = Math.abs(parseFloat(previousBalanceAmount) || 0);
    const prevDueVal = showPreviousBalance && balanceType === 'due' ? parsedBalanceAmt : 0;
    const advPaymentVal = showPreviousBalance && balanceType === 'advance' ? parsedBalanceAmt : 0;
    const enteredBalance = prevDueVal > 0 ? prevDueVal : (advPaymentVal > 0 ? -advPaymentVal : 0);
    const balanceAdjustment = showPreviousBalance && canAdjustBalance ? Number((enteredBalance - customerRawBalance).toFixed(2)) : 0;
    const payment = billPayment({
      total: grandTotal,
      previousDue: prevDueVal,
      advancePayment: advPaymentVal,
      otherReceipts,
      status: paymentStatus,
      amount: amountReceived,
    });
    if (payment.cash > payment.payable + 0.005) {
      setErrorMessage(
        `Amount paid ₹${payment.cash.toFixed(2)} is more than the payable amount ₹${payment.payable.toFixed(2)}. Enter the payable amount here and record the extra money as an advance with "Receive Payment".`
      );
      return;
    }
    if (status === 'Completed' && (!customerId || customerId === 'walkin') && payment.due > 0.005) {
      setErrorMessage(`₹${payment.due.toFixed(2)} is still unpaid. Select a customer to sell on credit, or set Payment Status to Paid.`);
      return;
    }

    // A changed previous balance changes the customer's ledger without any money: ask first
    if (Math.abs(balanceAdjustment) > 0.001 && opts?.confirmedBalanceChange !== true) {
      const label = (n: number) => (n > 0 ? `₹${n.toFixed(2)} due` : n < 0 ? `₹${Math.abs(n).toFixed(2)} advance` : '₹0.00');
      setBalanceChangePrompt(
        `You changed the previous balance of ${selectedCustomer?.name || 'this customer'} from ${label(customerRawBalance)} to ${label(enteredBalance)}. This is saved in the customer's ledger as a correction, without any payment.`
      );
      return;
    }

    try {
      setIsSubmitting(true);
      const finalPaid = payment.received;
      const finalDue = payment.due;
      // What this bill itself has got; money above it pays the previous due
      const billPaid = Math.min(grandTotal, finalPaid);

      const isWalkIn = !customerId || customerId === 'walkin';
      let effectiveCustomerId: number | undefined = undefined;
      let custName = 'Walk-in Customer';

      if (!isWalkIn) {
        const numId = Number(customerId);
        effectiveCustomerId = !isNaN(numId) ? numId : undefined;
        custName = selectedCustomer?.name || 'Walk-in Customer';
        if (effectiveCustomerId !== undefined && effectiveCustomerId < 0 && custName) {
          const positiveMatch = customers.find(
            (c) =>
              c.name?.trim().toLowerCase() === custName.trim().toLowerCase() &&
              Number(c.id) > 0
          );
          if (positiveMatch) {
            effectiveCustomerId = Number(positiveMatch.id);
          }
        }
      }

      const docNumber = await takeNumber();
      const salePayload = {
        invoiceNumber: docNumber,
        reference: docNumber,
        customerId: effectiveCustomerId,
        customerName: isWalkIn ? 'Walk-in Customer' : (custName || 'Walk-in Customer'),
        supplierId: supplierId ? Number(supplierId) : undefined,
        supplierName: selectedSupplier?.name || undefined,
        warehouseId,
        quotationId: editSaleId ? undefined : fromQuotation?.id,
        date: date || getLocalDateString(),
        subtotal: itemsSubtotal,
        discount: totalDiscount,
        orderTax: orderTaxNum,
        shipping: shippingNum,
        gst: itemsTax,
        total: grandTotal,
        paid: billPaid,
        due: Math.max(0, Number((grandTotal - billPaid).toFixed(2))),
        cashReceived: payment.cash,
        status,
        paymentStatus: (billPaid >= grandTotal - 0.005 && grandTotal > 0
          ? 'Paid'
          : billPaid > 0
          ? 'Partial'
          : 'Unpaid') as 'Paid' | 'Partial' | 'Unpaid',
        biller: biller || 'Admin',
        notes: notes || undefined,
        previousDue: prevDueVal,
        advancePayment: advPaymentVal,
        showPreviousBalance: Boolean(showPreviousBalance && (prevDueVal > 0 || advPaymentVal > 0)),
        balanceAdjustment,
      };

      const itemsPayload = calculatedItems.map((item) => {
        const prod = products.find((p) => p.id === Number(item.productId));
        const brand = item.brandName || item.brand || (prod ? getBrandName(prod) : undefined);
        const validBrand = brand && brand !== 'N/A' ? brand : undefined;
        const validSubUnit = item.subUnitName || item.subUnit || (prod as any)?.subUnitName || prod?.subUnit?.name || undefined;

        return {
          productId: item.productId,
          productName: item.productName,
          brand: validBrand,
          brandName: validBrand,
          subUnit: validSubUnit,
          subUnitName: validSubUnit,
          quantity: parseFloat(String(item.quantity)) > 0 ? parseFloat(String(item.quantity)) : 1,
          unitPrice: parseFloat(String(item.unitPrice)) || 0,
          discount: parseFloat(String(item.discount)) || 0,
          gst: parseFloat(String(item.gst)) || 0,
          taxAmount: item.taxAmount,
          unitCost: item.unitCost,
          total: item.total,
          unit: item.unitType === 'sub' ? (validSubUnit || item.unit || 'Pcs') : (item.unit || item.baseUnitName || 'Unit'),
          unitType: item.unitType,
          conversionRate: item.conversionRate,
        };
      });

      let savedSale: Sale;
      if (editSaleId) {
        savedSale = await updateSaleMutation.mutateAsync({
          id: Number(editSaleId),
          sale: salePayload,
          items: itemsPayload,
        });
      } else {
        savedSale = await createSaleMutation.mutateAsync({
          sale: salePayload,
          items: itemsPayload,
        });
        if (fromQuotation) void queryClient.invalidateQueries({ queryKey: ['quotations'] });
      }

      const customerObj =
        allCustomers.find((c) => String(c.id) === String(effectiveCustomerId)) ||
        allCustomers.find((c) => String(c.id) === customerId) ||
        selectedCustomer;

      const receiptData: ReceiptPrintData = {
        invoiceNumber: docNumber,
        reference: docNumber,
        date,
        customerName: customerObj?.name || 'Walk-in Customer',
        customerPhone: customerObj?.phone || '',
        customerAddress: customerObj?.address || '',
        customerGstin: customerObj?.gstin || '',
        customerType: priceType, // 'wholesale' | 'retail' based on user selection
        isInterState: savedSale.isInterState,
        biller,
        subtotal: itemsSubtotal,
        discount: totalDiscount,
        gst: itemsTax + orderTaxNum,
        shipping: shippingNum,
        total: grandTotal,
        paid: finalPaid,
        due: finalDue,
        paymentMethod: 'Cash',
        previousDue: prevDueVal,
        advancePayment: advPaymentVal,
        showPreviousBalance: Boolean(showPreviousBalance && (prevDueVal > 0 || advPaymentVal > 0)),
        notes: notes ? `${notes} [${priceType === 'wholesale' ? 'Wholesale' : 'Retail'}]` : `[${priceType === 'wholesale' ? 'Wholesale' : 'Retail'}]`,
        items: calculatedItems.map((item) => {
          const prod = products.find((p) => p.id === Number(item.productId));
          const brand = item.brandName || item.brand || (prod ? getBrandName(prod) : undefined);
          const validBrand = brand && brand !== 'N/A' ? brand : undefined;
          const validSubUnit = item.subUnitName || item.subUnit || (prod as any)?.subUnitName || prod?.subUnit?.name || undefined;

          return {
            productId: item.productId,
            productName: item.productName,
            sku: item.sku,
            hsn: prod?.hsn,
            brand: validBrand,
            brandName: validBrand,
            subUnit: validSubUnit,
            subUnitName: validSubUnit,
            unitType: item.unitType,
            baseUnitName: item.baseUnitName,
            conversionRate: item.conversionRate,
            quantity: parseFloat(String(item.quantity)) > 0 ? parseFloat(String(item.quantity)) : 1,
            unitPrice: parseFloat(String(item.unitPrice)) || 0,
            discount: parseFloat(String(item.discount)) || 0,
            gst: parseFloat(String(item.gst)) || 0,
            taxAmount: item.taxAmount,
            total: item.total,
            unit: item.unit,
          };
        }),
      };

      // Reset & Close
      setItems([]);
      setCustomerId('');
      setSupplierId('');
      setSearchQuery('');
      setNotes('');
      setShowPreviousBalance(false);
      setPreviousBalanceAmount('0');
      setCustomerRawBalance(0);
      setUnpaidInvoicesCount(0);
      setPaymentStatus('Paid');
      setStatus('Completed');
      setAmountReceived('');
      onClose();

      setPrintData(receiptData);
      setShowPrintModal(true);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save sale.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Modal visible={visible} transparent animationType="fade">
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.5)', padding: isMobile ? 8 : 16 }]}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: theme.colors.surface,
              borderRadius: theme.borderRadius.lg,
              width: isMobile ? '98%' : '85%',
              maxWidth: 1050,
              maxHeight: isMobile ? Math.floor((windowHeight || 800) * 0.95) : Math.min(Math.floor((windowHeight || 800) * 0.90), 850),
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ShoppingCart size={20} color="#F97316" />
              <Text style={{ color: theme.colors.text, fontSize: 18, fontWeight: '700' }}>
                {editSaleId ? 'Edit Sales' : fromQuotation ? `Sale from ${fromQuotation.quotationNumber}` : 'Add Sales'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={16} color="white" />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.modalBody}
            nestedScrollEnabled={true}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={true}
          >
            <View style={{ padding: isMobile ? 12 : 20, gap: isMobile ? 12 : 16 }}>
              {/* Error banner */}
              {errorMessage && (
                <View style={styles.errorBanner}>
                  <AlertCircle size={16} color="#DC2626" />
                  <Text style={styles.errorText}>{errorMessage}</Text>
                </View>
              )}

              {/* Row 1: Customer Name, Date, Supplier */}
              <View style={[styles.row, isMobile && { flexDirection: 'column' }]}>
                {/* Customer */}
                <View style={{ flex: 1.2, flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <AppSelect
                      label="Customer (Walk-in by default)"
                      placeholder={allCustomers.length === 0 ? 'Walk-in Customer (Cash)' : 'Select / Walk-in Customer'}
                      options={customerOptions}
                      value={customerId}
                      onSelect={(val) => chooseCustomer(String(val))}
                      searchable
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.plusBtn, { marginTop: 24 }]}
                    onPress={() => {
                      setNewCustomerName('');
                      setCustomerModalError(null);
                      setShowAddCustomerModal(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <Plus size={18} color="white" />
                  </TouchableOpacity>
                </View>

                {/* Date */}
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="Date *"
                    placeholder="YYYY-MM-DD"
                    value={date}
                    onChangeText={setDate}
                    style={{ paddingRight: 36 }}
                  />
                  <View style={styles.inputIcon}>
                    <Calendar size={18} color={theme.colors.textSecondary} />
                  </View>
                </View>

                <WarehouseSelect value={warehouseId} onSelect={setWarehouseId} containerStyle={{ flex: 1 }} />

                {/* Supplier */}
                <View style={{ flex: 1 }}>
                  <AppSelect
                    label="Supplier (Optional)"
                    placeholder="Select Supplier"
                    options={supplierOptions}
                    value={supplierId}
                    onSelect={(val) => setSupplierId(String(val))}
                    searchable
                  />
                </View>
              </View>

              {/* Customer Previous Due / Advance Invoice Option */}
              {selectedCustomer && (
                <View
                  style={[
                    styles.balanceCard,
                    {
                      borderColor: showPreviousBalance
                        ? (balanceType === 'due' ? '#FCA5A5' : '#86EFAC')
                        : theme.colors.border,
                      backgroundColor: showPreviousBalance
                        ? (balanceType === 'due' ? '#FFF5F5' : '#F0FDF4')
                        : '#F8FAFC',
                    },
                  ]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 240 }}>
                      <View
                        style={[
                          styles.balanceIndicatorDot,
                          {
                            backgroundColor: customerRawBalance > 0
                              ? '#DC2626'
                              : customerRawBalance < 0
                              ? '#16A34A'
                              : '#64748B',
                          },
                        ]}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.text }}>
                          {selectedCustomer.name} Balance:{' '}
                          <Text
                            style={{
                              color: customerRawBalance > 0
                                ? '#DC2626'
                                : customerRawBalance < 0
                                ? '#16A34A'
                                : '#64748B',
                            }}
                          >
                            {customerRawBalance > 0
                              ? `₹${customerRawBalance.toFixed(2)} Due`
                              : customerRawBalance < 0
                              ? `₹${Math.abs(customerRawBalance).toFixed(2)} Advance`
                              : '₹0.00 (Cleared)'}
                          </Text>
                        </Text>
                        <Text style={{ fontSize: 11, color: theme.colors.textSecondary, marginTop: 1 }}>
                          {isLoadingBalance
                            ? 'Fetching previous invoice dues...'
                            : customerRawBalance > 0
                            ? unpaidInvoicesCount > 0
                              ? `Fetched ₹${customerRawBalance.toFixed(2)} due from ${unpaidInvoicesCount} previous invoice(s)`
                              : 'Customer has outstanding due from prior transactions'
                            : customerRawBalance < 0
                            ? 'Customer has excess advance credit available'
                            : 'No prior balance recorded for this customer'}
                        </Text>
                      </View>
                    </View>

                    {/* Toggle: Show on invoice or not */}
                    <TouchableOpacity
                      style={[
                        styles.invoiceOptionToggle,
                        showPreviousBalance && styles.invoiceOptionToggleActive,
                      ]}
                      onPress={() => setShowPreviousBalance(!showPreviousBalance)}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.checkboxBox, showPreviousBalance && styles.checkboxBoxActive]}>
                        {showPreviousBalance && <Check size={12} color="#FFFFFF" />}
                      </View>
                      <Text style={[styles.invoiceOptionToggleText, showPreviousBalance && { color: '#2563EB', fontWeight: '700' }]}>
                        Show on Invoice
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Config details when toggled ON */}
                  {showPreviousBalance && (
                    <View style={[styles.balanceConfigRow, { borderTopColor: theme.colors.border }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          {/* Due vs Advance Selector */}
                          <View style={styles.miniSegmentGroup}>
                            <TouchableOpacity
                              style={[styles.miniSegmentBtn, balanceType === 'due' && styles.miniSegmentBtnRedActive]}
                              onPress={() => handleBalanceTypeChange('due')}
                            >
                              <Text style={[styles.miniSegmentText, balanceType === 'due' && styles.miniSegmentTextActive]}>
                                Previous Due
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.miniSegmentBtn, balanceType === 'advance' && styles.miniSegmentBtnGreenActive]}
                              onPress={() => handleBalanceTypeChange('advance')}
                            >
                              <Text style={[styles.miniSegmentText, balanceType === 'advance' && styles.miniSegmentTextActive]}>
                                Advance Payment
                              </Text>
                            </TouchableOpacity>
                          </View>

                          {/* Editable Amount */}
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary }}>Amount:</Text>
                            <View style={[styles.miniAmountInputContainer, { borderColor: theme.colors.border }]}>
                              <Text style={{ fontSize: 12, fontWeight: '700', color: theme.colors.textSecondary }}>₹</Text>
                              <TextInput
                                style={[styles.miniAmountInput, { color: theme.colors.text }]}
                                keyboardType="decimal-pad"
                                value={previousBalanceAmount}
                                editable={canAdjustBalance}
                                onChangeText={(v) => {
                                  const clean = v.replace(/[^0-9.]/g, '');
                                  const parts = clean.split('.');
                                  setPreviousBalanceAmount(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean);
                                }}
                                placeholder="0.00"
                              />
                            </View>
                          </View>
                        </View>

                        {/* Live calculation preview */}
                        <View
                          style={[
                            styles.livePreviewBadge,
                            { backgroundColor: balanceType === 'due' ? '#FEE2E2' : '#DCFCE7' },
                          ]}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: balanceType === 'due' ? '#991B1B' : '#166534' }}>
                            {balanceType === 'due'
                              ? `Current Bill ₹${grandTotal.toFixed(2)} + Prev Due ₹${(parseFloat(previousBalanceAmount) || 0).toFixed(2)} = Total ₹${(grandTotal + (parseFloat(previousBalanceAmount) || 0)).toFixed(2)}`
                              : `Current Bill ₹${grandTotal.toFixed(2)} - Advance ₹${(parseFloat(previousBalanceAmount) || 0).toFixed(2)} = Net ₹${Math.max(0, grandTotal - (parseFloat(previousBalanceAmount) || 0)).toFixed(2)}`}
                          </Text>
                        </View>
                      </View>
                    </View>
                  )}
                </View>
              )}

              {/* Pricing Mode Toggle (Wholesale vs Retailer) */}
              <View style={[styles.tierRow, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                  <View>
                    <Text style={{ color: theme.colors.text, fontWeight: '700', fontSize: 13 }}>
                      Pricing Mode *
                    </Text>
                    <Text style={{ color: theme.colors.textSecondary, fontSize: 11, marginTop: 2 }}>
                      By default, wholesale price is applied. Toggle anytime to switch.
                    </Text>
                  </View>
                  <View style={styles.tierButtonGroup}>
                    <TouchableOpacity
                      style={[
                        styles.tierButton,
                        priceType === 'wholesale' && styles.tierButtonActiveWholesale,
                      ]}
                      onPress={() => handlePriceTypeChange('wholesale')}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.tierButtonText,
                          priceType === 'wholesale' && styles.tierButtonTextActive,
                        ]}
                      >
                        Wholesale (Default)
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.tierButton,
                        priceType === 'retail' && styles.tierButtonActiveRetail,
                      ]}
                      onPress={() => handlePriceTypeChange('retail')}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.tierButtonText,
                          priceType === 'retail' && styles.tierButtonTextActive,
                        ]}
                      >
                        Retailer
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              {/* Row 2: Live Product Search & Quick Add Button */}
              <View
                style={{
                  zIndex: 9999,
                  elevation: Platform.OS === 'android' ? 50 : undefined,
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1 }}>
                  <ProductSearchSelect
                    label={`Search & Add Product * (${priceType === 'wholesale' ? 'Wholesale Price' : 'Retailer Price'})`}
                    priceType={priceType}
                    placeholder={`Search by product name, SKU or barcode (${priceType} price)...`}
                    onSelectProduct={handleAddProduct}
                    enableQtyPrompt={true}
                  />
                </View>
                <TouchableOpacity
                  style={[styles.plusBtn, { marginTop: 24 }]}
                  onPress={() => {
                    setNewProductName('');
                    setNewProductSku(`SKU-${Math.floor(100000 + Math.random() * 900000)}`);
                    setNewProductRetailPrice('');
                    setNewProductWholesalePrice('');
                    setNewProductPurchasePrice('');
                    setNewProductUnitId(unitList.length > 0 ? String(unitList[0].id) : '');
                    setNewProductStock('0');
                    setProductModalError(null);
                    setShowAddProductModal(true);
                  }}
                  activeOpacity={0.8}
                >
                  <Plus size={18} color="white" />
                </TouchableOpacity>
              </View>

              {/* Table Area: Added Products List */}
              <View
                style={[
                  styles.tableContainer,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <ScrollView horizontal showsHorizontalScrollIndicator>
                  <View style={{ minWidth: 880 }}>
                    {/* Table Header */}
                    <View style={styles.tableHeaderRow}>
                      <Text style={[styles.th, { width: 170 }]}>Product</Text>
                      <Text style={[styles.th, { width: 120 }]}>Unit</Text>
                      <Text style={[styles.th, { width: 85 }]}>Qty</Text>
                      <Text style={[styles.th, { width: 105 }]}>{priceType === 'wholesale' ? 'Wholesale (₹)' : 'Retailer (₹)'}</Text>
                      <Text style={[styles.th, { width: 85 }]}>Discount (₹)</Text>
                      <Text style={[styles.th, { width: 75 }]}>Tax (%)</Text>
                      <Text style={[styles.th, { width: 85 }]}>Tax Amt (₹)</Text>
                      <Text style={[styles.th, { width: 95 }]}>Total (₹)</Text>
                      <Text style={[styles.th, { width: 50, textAlign: 'center' }]}>Act</Text>
                    </View>

                    {/* Table Rows */}
                    {calculatedItems.length === 0 ? (
                      <View style={styles.emptyTable}>
                        <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>
                          No products added yet. Use the search bar above to add products.
                        </Text>
                      </View>
                    ) : (
                      <ScrollView
                        style={{ maxHeight: isMobile ? 240 : 300 }}
                        nestedScrollEnabled={true}
                        showsVerticalScrollIndicator={true}
                        keyboardShouldPersistTaps="handled"
                      >
                        {calculatedItems.map((item, index) => (
                        <View
                          key={`${item.productId}-${index}`}
                          style={[
                            styles.tableRow,
                            { borderBottomColor: theme.colors.border },
                          ]}
                        >
                          {/* Product */}
                          <View style={{ width: 170, paddingRight: 8 }}>
                            <Text
                              style={{ color: theme.colors.text, fontWeight: '600', fontSize: 13 }}
                              numberOfLines={1}
                            >
                              {item.productName}
                            </Text>
                            {item.sku && (
                              <Text style={{ color: theme.colors.textSecondary, fontSize: 11 }}>
                                {item.sku}
                              </Text>
                            )}
                          </View>

                          {/* Unit Selector Toggle */}
                          <View style={{ width: 120, paddingRight: 6, justifyContent: 'center' }}>
                            <TouchableOpacity
                              style={{
                                backgroundColor: item.unitType === 'sub' ? '#3B82F6' : '#F97316',
                                paddingHorizontal: 6,
                                paddingVertical: 4,
                                borderRadius: 4,
                                alignItems: 'center',
                              }}
                              onPress={() => handleToggleUnit(index)}
                            >
                              <Text style={{ color: 'white', fontSize: 11, fontWeight: '700' }}>
                                {item.unit || item.baseUnitName || 'Unit'}{item.subUnitName ? ' ⇄' : ''}
                              </Text>
                              {item.conversionRate && item.conversionRate > 1 ? (
                                <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 9 }}>
                                  1 {item.baseUnitName || 'Unit'} = {item.conversionRate} {item.subUnitName || 'Pcs'}
                                </Text>
                              ) : null}
                            </TouchableOpacity>
                          </View>

                          {/* Qty */}
                          <View style={{ width: 85, paddingRight: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                            <TouchableOpacity
                              style={[
                                styles.qtyStepperBtn,
                                {
                                  borderColor: theme.colors.border,
                                  backgroundColor: theme.colors.background,
                                },
                              ]}
                              onPress={() => {
                                const current = parseFloat(String(item.quantity)) || 1;
                                const next = Math.max(0.001, Number((current - 1).toFixed(4)));
                                handleUpdateItem(index, 'quantity', next);
                              }}
                              activeOpacity={0.7}
                            >
                              <Minus size={11} color={theme.colors.text} />
                            </TouchableOpacity>

                            <TextInput
                              ref={(el) => {
                                qtyInputRefs.current[index] = el;
                              }}
                              style={[
                                styles.cellInput,
                                styles.qtyInput,
                                {
                                  borderColor: theme.colors.border,
                                  color: theme.colors.text,
                                  backgroundColor: theme.colors.surface,
                                },
                              ]}
                              keyboardType="decimal-pad"
                              selectTextOnFocus
                              value={item.quantity === 0 || item.quantity === '' ? '' : String(item.quantity)}
                              placeholder="1"
                              placeholderTextColor={theme.colors.textSecondary}
                              onKeyPress={(e) => handleQtyKeyPress(index, e)}
                              onChangeText={(v) => {
                                const clean = v.replace(/[^0-9.]/g, '');
                                const parts = clean.split('.');
                                const sanitized = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean;
                                handleUpdateItem(index, 'quantity', sanitized);
                              }}
                              onBlur={() => {
                                const parsed = parseFloat(String(item.quantity));
                                if (isNaN(parsed) || parsed <= 0) {
                                  handleUpdateItem(index, 'quantity', 1);
                                } else {
                                  handleUpdateItem(index, 'quantity', parsed);
                                }
                              }}
                            />

                            <TouchableOpacity
                              style={[
                                styles.qtyStepperBtn,
                                {
                                  borderColor: theme.colors.border,
                                  backgroundColor: theme.colors.background,
                                },
                              ]}
                              onPress={() => {
                                const current = parseFloat(String(item.quantity)) || 0;
                                const next = Number((current + 1).toFixed(4));
                                handleUpdateItem(index, 'quantity', next);
                              }}
                              activeOpacity={0.7}
                            >
                              <Plus size={11} color={theme.colors.text} />
                            </TouchableOpacity>
                          </View>

                          {/* Sale Price */}
                          <View style={{ width: 105, paddingRight: 6 }}>
                            <TextInput
                              style={[
                                styles.cellInput,
                                {
                                  borderColor: theme.colors.border,
                                  color: theme.colors.text,
                                  backgroundColor: theme.colors.surface,
                                },
                              ]}
                              keyboardType="decimal-pad"
                              selectTextOnFocus
                              value={item.unitPrice === 0 || item.unitPrice === '' ? '' : String(item.unitPrice)}
                              placeholder="0.00"
                              placeholderTextColor={theme.colors.textSecondary}
                              onChangeText={(v) => {
                                const clean = v.replace(/[^0-9.]/g, '');
                                const parts = clean.split('.');
                                const sanitized = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean;
                                handleUpdateItem(index, 'unitPrice', sanitized);
                              }}
                              onBlur={() => {
                                const parsed = parseFloat(String(item.unitPrice));
                                handleUpdateItem(index, 'unitPrice', isNaN(parsed) ? 0 : parsed);
                              }}
                            />
                          </View>

                          {/* Discount */}
                          <View style={{ width: 85, paddingRight: 6 }}>
                            <TextInput
                              style={[
                                styles.cellInput,
                                {
                                  borderColor: theme.colors.border,
                                  color: theme.colors.text,
                                  backgroundColor: theme.colors.surface,
                                },
                              ]}
                              keyboardType="decimal-pad"
                              selectTextOnFocus
                              value={item.discount === 0 || item.discount === '' ? '' : String(item.discount)}
                              placeholder="0.00"
                              placeholderTextColor={theme.colors.textSecondary}
                              onChangeText={(v) => {
                                const clean = v.replace(/[^0-9.]/g, '');
                                const parts = clean.split('.');
                                const sanitized = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean;
                                handleUpdateItem(index, 'discount', sanitized);
                              }}
                              onBlur={() => {
                                const parsed = parseFloat(String(item.discount));
                                handleUpdateItem(index, 'discount', isNaN(parsed) ? 0 : parsed);
                              }}
                            />
                          </View>

                          {/* Tax % */}
                          <View style={{ width: 75, paddingRight: 6 }}>
                            <TextInput
                              style={[
                                styles.cellInput,
                                {
                                  borderColor: theme.colors.border,
                                  color: theme.colors.text,
                                  backgroundColor: theme.colors.surface,
                                },
                              ]}
                              keyboardType="decimal-pad"
                              selectTextOnFocus
                              value={item.gst === 0 || item.gst === '' ? '' : String(item.gst)}
                              placeholder="0"
                              placeholderTextColor={theme.colors.textSecondary}
                              onChangeText={(v) => {
                                const clean = v.replace(/[^0-9.]/g, '');
                                const parts = clean.split('.');
                                const sanitized = parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean;
                                handleUpdateItem(index, 'gst', sanitized);
                              }}
                              onBlur={() => {
                                const parsed = parseFloat(String(item.gst));
                                handleUpdateItem(index, 'gst', isNaN(parsed) ? 0 : parsed);
                              }}
                            />
                          </View>

                          {/* Tax Amount */}
                          <View style={{ width: 85, justifyContent: 'center' }}>
                            <Text style={{ color: theme.colors.text, fontSize: 13 }}>
                              ₹{item.taxAmount.toFixed(2)}
                            </Text>
                          </View>

                          {/* Total */}
                          <View style={{ width: 95, justifyContent: 'center' }}>
                            <Text style={{ color: '#F97316', fontWeight: '700', fontSize: 13 }}>
                              ₹{item.total.toFixed(2)}
                            </Text>
                          </View>

                          {/* Delete Action */}
                          <View style={{ width: 50, justifyContent: 'center', alignItems: 'center' }}>
                            <TouchableOpacity onPress={() => handleRemoveItem(index)}>
                              <Trash2 size={16} color="#EF4444" />
                            </TouchableOpacity>
                          </View>
                        </View>
                      ))}
                    </ScrollView>
                  )}
                </View>
              </ScrollView>
              </View>

              {/* Row 3: Order Tax, Discount, Shipping, Status */}
              <View style={[styles.row, isMobile && { flexDirection: 'column' }]}>
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="Order Tax (₹)"
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    value={orderTax}
                    onChangeText={(v: string) => {
                      const clean = v.replace(/[^0-9.]/g, '');
                      const parts = clean.split('.');
                      setOrderTax(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean);
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="Order Discount (₹)"
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    value={orderDiscount}
                    onChangeText={(v: string) => {
                      const clean = v.replace(/[^0-9.]/g, '');
                      const parts = clean.split('.');
                      setOrderDiscount(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean);
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="Shipping (₹)"
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    value={shipping}
                    onChangeText={(v: string) => {
                      const clean = v.replace(/[^0-9.]/g, '');
                      const parts = clean.split('.');
                      setShipping(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean);
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppSelect
                    label="Status *"
                    placeholder="Select Status"
                    options={statusOptions}
                    value={status}
                    onSelect={(val) => {
                      setStatus(val);
                      if (val === 'Pending') setPaymentStatus('Unpaid');
                      else if (val === 'Completed' && !paymentChosenRef.current && !editSaleId) {
                        setPaymentStatus(!customerId || customerId === 'walkin' ? 'Paid' : 'Unpaid');
                      }
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppSelect
                    label="Payment Status *"
                    placeholder="Select Payment"
                    options={paymentStatusOptions}
                    value={paymentStatus}
                    onSelect={(val) => {
                      paymentChosenRef.current = true;
                      setPaymentStatus(val as any);
                    }}
                  />
                </View>
                {paymentStatus === 'Partial' && (
                  <View style={{ flex: 1 }}>
                    <AppInput
                      label="Amount Paid (₹) *"
                      placeholder="0.00"
                      keyboardType="decimal-pad"
                      value={amountReceived}
                      onChangeText={(v: string) => {
                        const clean = v.replace(/[^0-9.]/g, '');
                        const parts = clean.split('.');
                        setAmountReceived(parts.length > 2 ? parts[0] + '.' + parts.slice(1).join('') : clean);
                      }}
                    />
                  </View>
                )}
              </View>

              {/* Bottom Section: Notes & Live Grand Total Summary */}
              <View style={[styles.summarySection, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
                {/* Notes & Reference */}
                <View style={isMobile ? { gap: 10 } : { flex: 1.5, gap: 10 }}>
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    <View style={{ flex: 1 }}>
                      <AppInput
                        label="Reference / Invoice #"
                        placeholder="e.g. SL-001"
                        value={reference}
                        onChangeText={setReference}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AppInput
                        label="Biller / Cashier"
                        placeholder="Admin"
                        value={biller}
                        onChangeText={setBiller}
                      />
                    </View>
                  </View>
                  <Text style={{ color: theme.colors.text, marginBottom: 4, fontWeight: '500' }}>
                    Sale Notes
                  </Text>
                  <TextInput
                    style={[
                      styles.notesInput,
                      {
                        borderColor: theme.colors.border,
                        color: theme.colors.text,
                        backgroundColor: theme.colors.background,
                      },
                    ]}
                    placeholder="Add sale notes..."
                    placeholderTextColor={theme.colors.textSecondary}
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    numberOfLines={3}
                  />
                </View>

                {/* Calculation Summary Card */}
                <View
                  style={[
                    styles.summaryCard,
                    {
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.background,
                    },
                  ]}
                >
                  <View style={styles.summaryLine}>
                    <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Items Subtotal</Text>
                    <Text style={{ color: theme.colors.text, fontWeight: '600', fontSize: 13 }}>
                      ₹{itemsSubtotal.toFixed(2)}
                    </Text>
                  </View>
                  <View style={styles.summaryLine}>
                    <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Total Discount</Text>
                    <Text style={{ color: '#EF4444', fontWeight: '600', fontSize: 13 }}>
                      -₹{totalDiscount.toFixed(2)}
                    </Text>
                  </View>
                  <View style={styles.summaryLine}>
                    <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Tax (Items + Order)</Text>
                    <Text style={{ color: theme.colors.text, fontWeight: '600', fontSize: 13 }}>
                      +₹{(itemsTax + orderTaxNum).toFixed(2)}
                    </Text>
                  </View>
                  <View style={styles.summaryLine}>
                    <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Shipping</Text>
                    <Text style={{ color: theme.colors.text, fontWeight: '600', fontSize: 13 }}>
                      +₹{shippingNum.toFixed(2)}
                    </Text>
                  </View>
                  {showPreviousBalance && (
                    <View style={styles.summaryLine}>
                      <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>
                        {balanceType === 'due' ? 'Previous Due' : 'Advance Credit Adjusted'}
                      </Text>
                      <Text
                        style={{
                          color: balanceType === 'due' ? '#DC2626' : '#16A34A',
                          fontWeight: '600',
                          fontSize: 13,
                        }}
                      >
                        {balanceType === 'due' ? '+' : '-'}₹{(
                          balanceType === 'due'
                            ? (parseFloat(previousBalanceAmount) || 0)
                            : Math.min((parseFloat(previousBalanceAmount) || 0), grandTotal)
                        ).toFixed(2)}
                      </Text>
                    </View>
                  )}
                  {showPreviousBalance && balanceType === 'advance' && (parseFloat(previousBalanceAmount) || 0) > grandTotal && (
                    <View style={styles.summaryLine}>
                      <Text style={{ color: '#2563EB', fontSize: 13, fontWeight: '600' }}>
                        Remaining Advance
                      </Text>
                      <Text style={{ color: '#2563EB', fontWeight: '700', fontSize: 13 }}>
                        ₹{((parseFloat(previousBalanceAmount) || 0) - grandTotal).toFixed(2)}
                      </Text>
                    </View>
                  )}
                  {otherReceipts > 0 && (
                    <View style={styles.summaryLine}>
                      <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Already received (Payments)</Text>
                      <Text style={{ color: '#16A34A', fontWeight: '600', fontSize: 13 }}>
                        -₹{Math.min(otherReceipts, grandTotal).toFixed(2)}
                      </Text>
                    </View>
                  )}
                  <View
                    style={[
                      styles.summaryLine,
                      {
                        borderTopWidth: 1,
                        borderTopColor: theme.colors.border,
                        paddingTop: 8,
                        marginTop: 4,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.colors.text, fontWeight: '700', fontSize: 15 }}>
                      {showPreviousBalance
                        ? balanceType === 'due'
                          ? 'Net Total Payable (with Due)'
                          : 'Net Payable (after Advance)'
                        : 'Grand Total'}
                    </Text>
                    <Text style={{ color: '#F97316', fontWeight: '800', fontSize: 17 }}>
                      ₹{billPayment({
                        total: grandTotal,
                        previousDue: showPreviousBalance && balanceType === 'due' ? parseFloat(previousBalanceAmount) || 0 : 0,
                        advancePayment: showPreviousBalance && balanceType === 'advance' ? parseFloat(previousBalanceAmount) || 0 : 0,
                        otherReceipts,
                        status: 'Unpaid',
                        amount: 0,
                      }).payable.toFixed(2)}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </ScrollView>

          {/* Footer Actions */}
          <View style={[
            styles.footer,
            { borderTopColor: theme.colors.border, padding: isMobile ? 12 : 14 },
            isMobile && { flexDirection: 'column-reverse', gap: 8, alignItems: 'stretch' },
          ]}>
            <AppButton
              title="Cancel"
              variant="outline"
              size="small"
              onPress={onClose}
              style={[{ backgroundColor: '#0F172A', minWidth: isMobile ? 90 : 80, height: 34 }, isMobile && { width: '100%' }]}
              textStyle={{ color: 'white', fontSize: 13 }}
            />
            <AppButton
              title={
                isSubmitting || createSaleMutation.isPending || updateSaleMutation.isPending
                  ? 'Saving...'
                  : editSaleId
                  ? 'Update Sale'
                  : 'Submit Sale'
              }
              size="small"
              onPress={() => handleSubmit()}
              disabled={isSubmitting || createSaleMutation.isPending || updateSaleMutation.isPending}
              style={[{ backgroundColor: '#F97316', borderWidth: 0, minWidth: isMobile ? 120 : 120, height: 34 }, isMobile && { width: '100%' }]}
              textStyle={{ fontSize: 13 }}
            />
          </View>
        </View>
      </View>
      <OversellPrompt
        state={oversellPrompt}
        onClose={() => setOversellPrompt(null)}
        onConfirm={() => {
          setOversellPrompt(null);
          handleSubmit({ confirmedOversell: true });
        }}
      />
      <SweetConfirmModal
        visible={!!balanceChangePrompt}
        type="warning"
        title="Change previous balance?"
        subtitle={balanceChangePrompt || ''}
        confirmText="Yes, change it"
        cancelText="Go back"
        onConfirm={() => {
          setBalanceChangePrompt(null);
          handleSubmit({ confirmedOversell: true, confirmedBalanceChange: true });
        }}
        onClose={() => setBalanceChangePrompt(null)}
      />
    </Modal>

    {/* Quick Add Customer Modal */}
    <Modal
      visible={showAddCustomerModal}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isSavingCustomer) {
          setShowAddCustomerModal(false);
          setNewCustomerName('');
          setCustomerModalError(null);
        }
      }}
    >
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.6)' }]}>
        <View
          style={[
            styles.quickCustomerModal,
            {
              backgroundColor: theme.colors.surface,
              borderRadius: theme.borderRadius.lg,
              width: isMobile ? '92%' : 440,
            },
          ]}
        >
          {/* Modal Header */}
          <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <User size={18} color="#F97316" />
              <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '700' }}>
                Add Customer
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setShowAddCustomerModal(false);
                setNewCustomerName('');
                setCustomerModalError(null);
              }}
              style={styles.closeBtn}
              disabled={isSavingCustomer}
            >
              <X size={16} color="white" />
            </TouchableOpacity>
          </View>

          {/* Modal Body */}
          <View style={{ padding: 20, gap: 16 }}>
            {customerModalError && (
              <View style={styles.errorBanner}>
                <AlertCircle size={14} color="#DC2626" />
                <Text style={[styles.errorText, { fontSize: 12 }]}>{customerModalError}</Text>
              </View>
            )}

            {/* Mobile / Phone Input */}
            <View>
              <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 8 }}>
                Mobile Number
              </Text>
              <TextInput
                style={[
                  styles.customerInput,
                  {
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                    backgroundColor: theme.colors.background,
                  },
                ]}
                placeholder="Enter mobile number"
                placeholderTextColor={theme.colors.textSecondary}
                value={newCustomerPhone}
                keyboardType="phone-pad"
                onChangeText={(val) => {
                  setNewCustomerPhone(val);
                  if (customerModalError) setCustomerModalError(null);
                }}
                autoFocus
              />
              {newCustomerPhone.trim().length >= 4 && (() => {
                const matched = allCustomers.find((c) =>
                  customerRepository.isPhoneMatch(c.phone, newCustomerPhone.trim())
                );
                if (matched) {
                  return (
                    <Text style={{ color: '#16A34A', fontSize: 12, marginTop: 4, fontWeight: '600' }}>
                      Existing customer found: {matched.name} (will auto-select)
                    </Text>
                  );
                }
                return null;
              })()}
            </View>

            <View>
              <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 8 }}>
                Customer Name (Optional if mobile entered)
              </Text>
              <TextInput
                style={[
                  styles.customerInput,
                  {
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                    backgroundColor: theme.colors.background,
                  },
                ]}
                placeholder="Enter customer name"
                placeholderTextColor={theme.colors.textSecondary}
                value={newCustomerName}
                onChangeText={(val) => {
                  setNewCustomerName(val);
                  if (customerModalError) setCustomerModalError(null);
                }}
              />
            </View>

            {/* Action Buttons */}
            <View style={[
              { flexDirection: isMobile ? 'column-reverse' : 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
              isMobile && { width: '100%', alignItems: 'stretch' }
            ]}>
              <TouchableOpacity
                style={[
                  styles.modalCancelBtn,
                  { borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
                  isMobile && { width: '100%' },
                ]}
                onPress={() => {
                  setShowAddCustomerModal(false);
                  setNewCustomerName('');
                  setCustomerModalError(null);
                }}
                disabled={isSavingCustomer}
              >
                <Text style={{ color: theme.colors.textSecondary, fontWeight: '600', fontSize: 13 }}>
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalSaveBtn,
                  { backgroundColor: '#F97316' },
                  isSavingCustomer && { opacity: 0.7 },
                  isMobile && { width: '100%' },
                ]}
                onPress={handleQuickAddCustomer}
                disabled={isSavingCustomer}
              >
                <Text style={{ color: 'white', fontWeight: '700', fontSize: 13 }}>
                  {isSavingCustomer ? 'Saving...' : 'Add Customer'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>

    {/* Quick Add Product Modal */}
    <Modal
      visible={showAddProductModal}
      transparent={true}
      animationType="fade"
      onRequestClose={() => {
        if (!isSavingProduct) {
          setShowAddProductModal(false);
          setProductModalError(null);
        }
      }}
    >
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.6)' }]}>
        <View
          style={[
            styles.dialog,
            styles.quickCustomerModal,
            {
              backgroundColor: theme.colors.surface,
              borderRadius: 12,
              maxHeight: '92%',
              width: isMobile ? '94%' : 480,
            },
          ]}
        >
          {/* Modal Header */}
          <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Package size={18} color="#F97316" />
              <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '700' }}>
                Quick Add Product
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setShowAddProductModal(false);
                setProductModalError(null);
              }}
              style={styles.closeBtn}
              disabled={isSavingProduct}
            >
              <X size={16} color="white" />
            </TouchableOpacity>
          </View>

          {/* Modal Body */}
          <ScrollView
            contentContainerStyle={{ padding: 20, gap: 14 }}
            keyboardShouldPersistTaps="handled"
          >
            {productModalError && (
              <View style={styles.errorBanner}>
                <AlertCircle size={14} color="#DC2626" />
                <Text style={[styles.errorText, { fontSize: 12 }]}>{productModalError}</Text>
              </View>
            )}

            {/* Product Name */}
            <View>
              <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                Product Name *
              </Text>
              <TextInput
                style={[
                  styles.customerInput,
                  {
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                    backgroundColor: theme.colors.background,
                  },
                ]}
                placeholder="e.g. Basmati Rice 1kg"
                placeholderTextColor={theme.colors.textSecondary}
                value={newProductName}
                onChangeText={(val) => {
                  setNewProductName(val);
                  if (productModalError) setProductModalError(null);
                }}
                autoFocus
              />
            </View>

            {/* Prices Row: Retail & Wholesale */}
            <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  Retailer Price (₹) *
                </Text>
                <TextInput
                  style={[
                    styles.customerInput,
                    {
                      borderColor: theme.colors.border,
                      color: theme.colors.text,
                      backgroundColor: theme.colors.background,
                    },
                  ]}
                  placeholder="0.00"
                  placeholderTextColor={theme.colors.textSecondary}
                  keyboardType="decimal-pad"
                  value={newProductRetailPrice}
                  onChangeText={(v) => {
                    const clean = v.replace(/[^0-9.]/g, '');
                    setNewProductRetailPrice(clean);
                    if (!newProductWholesalePrice) {
                      setNewProductWholesalePrice(clean);
                    }
                    if (productModalError) setProductModalError(null);
                  }}
                />
              </View>

              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  Wholesale Price (₹)
                </Text>
                <TextInput
                  style={[
                    styles.customerInput,
                    {
                      borderColor: theme.colors.border,
                      color: theme.colors.text,
                      backgroundColor: theme.colors.background,
                    },
                  ]}
                  placeholder="0.00"
                  placeholderTextColor={theme.colors.textSecondary}
                  keyboardType="decimal-pad"
                  value={newProductWholesalePrice}
                  onChangeText={(v) => setNewProductWholesalePrice(v.replace(/[^0-9.]/g, ''))}
                />
              </View>
            </View>

            {/* Purchase Cost & Opening Stock Row */}
            <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  Purchase Cost (₹)
                </Text>
                <TextInput
                  style={[
                    styles.customerInput,
                    {
                      borderColor: theme.colors.border,
                      color: theme.colors.text,
                      backgroundColor: theme.colors.background,
                    },
                  ]}
                  placeholder="0.00"
                  placeholderTextColor={theme.colors.textSecondary}
                  keyboardType="decimal-pad"
                  value={newProductPurchasePrice}
                  onChangeText={(v) => setNewProductPurchasePrice(v.replace(/[^0-9.]/g, ''))}
                />
              </View>

              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  Opening Stock Qty
                </Text>
                <TextInput
                  style={[
                    styles.customerInput,
                    {
                      borderColor: theme.colors.border,
                      color: theme.colors.text,
                      backgroundColor: theme.colors.background,
                    },
                  ]}
                  placeholder="0"
                  placeholderTextColor={theme.colors.textSecondary}
                  keyboardType="decimal-pad"
                  value={newProductStock}
                  onChangeText={(v) => setNewProductStock(v.replace(/[^0-9.]/g, ''))}
                />
              </View>
            </View>

            {/* SKU & Unit Row */}
            <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  SKU / Code
                </Text>
                <TextInput
                  style={[
                    styles.customerInput,
                    {
                      borderColor: theme.colors.border,
                      color: theme.colors.text,
                      backgroundColor: theme.colors.background,
                    },
                  ]}
                  placeholder="Auto-generated"
                  placeholderTextColor={theme.colors.textSecondary}
                  value={newProductSku}
                  onChangeText={setNewProductSku}
                />
              </View>

              {unitOptions.length > 0 && (
                <View style={{ flex: 1 }}>
                  <AppSelect
                    label="Unit"
                    placeholder="Select Unit"
                    options={unitOptions}
                    value={newProductUnitId || String(unitList[0]?.id || '')}
                    onSelect={(val) => setNewProductUnitId(String(val))}
                  />
                </View>
              )}
            </View>

            {/* Action Buttons */}
            <View
              style={[
                { flexDirection: isMobile ? 'column-reverse' : 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 },
                isMobile && { width: '100%', alignItems: 'stretch' },
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.modalCancelBtn,
                  { borderColor: theme.colors.border, backgroundColor: theme.colors.surface },
                  isMobile && { width: '100%' },
                ]}
                onPress={() => {
                  setShowAddProductModal(false);
                  setProductModalError(null);
                }}
                disabled={isSavingProduct}
              >
                <Text style={{ color: theme.colors.textSecondary, fontWeight: '600', fontSize: 13 }}>
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalSaveBtn,
                  { backgroundColor: '#F97316' },
                  isSavingProduct && { opacity: 0.7 },
                  isMobile && { width: '100%' },
                ]}
                onPress={handleQuickAddProduct}
                disabled={isSavingProduct}
              >
                <Text style={{ color: 'white', fontWeight: '700', fontSize: 13 }}>
                  {isSavingProduct ? 'Saving...' : 'Add & Select Product'}
                </Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>

    <ReceiptPrintPreviewModal
      visible={showPrintModal}
      data={printData}
      onClose={() => {
        setShowPrintModal(false);
        setPrintData(null);
      }}
    />
  </>
);
};

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  dialog: { overflow: 'hidden', flexDirection: 'column' },
  modalBody: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    flexShrink: 0,
  },
  closeBtn: {
    backgroundColor: '#EF4444',
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  row: { flexDirection: 'row', gap: 14 },
  tierRow: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
  },
  tierButtonGroup: {
    flexDirection: 'row',
    gap: 8,
  },
  tierButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    height: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tierButtonActiveWholesale: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  tierButtonActiveRetail: {
    backgroundColor: '#3B82F6',
    borderColor: '#3B82F6',
  },
  tierButtonText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  tierButtonTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  plusBtn: {
    width: 40,
    height: 40,
    backgroundColor: '#0F172A',
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inputIcon: { position: 'absolute', right: 12, top: 35 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
    height: 42,
  },
  searchInput: { flex: 1, height: 40, fontSize: 14 },
  searchResultsDropdown: {
    position: 'absolute',
    top: 68,
    left: 0,
    right: 0,
    borderWidth: 1,
    borderRadius: 6,
    zIndex: 9999,
    maxHeight: 260,
    overflow: 'hidden',
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
  },
  searchResultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 52,
    borderBottomWidth: 1,
  },
  tableContainer: { borderRadius: 8, overflow: 'hidden' },
  tableHeaderRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#F1F5F9',
  },
  th: { fontSize: 12, fontWeight: '700', color: '#475569' },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  emptyTable: { padding: 24, alignItems: 'center', justifyContent: 'center' },
  cellInput: {
    borderWidth: 1,
    borderRadius: 4,
    height: 30,
    paddingHorizontal: 6,
    fontSize: 12,
    minWidth: 0,
  },
  summarySection: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  notesInput: {
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    height: 70,
    textAlignVertical: 'top',
    fontSize: 13,
  },
  summaryCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    gap: 8,
  },
  summaryLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 10,
    borderRadius: 6,
  },
  errorText: { color: '#DC2626', fontSize: 13, fontWeight: '500' },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    gap: 10,
    flexShrink: 0,
  },
  qtyStepperBtn: {
    width: 20,
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyInput: {
    width: 32,
    minWidth: 0,
    maxWidth: 34,
    height: 28,
    textAlign: 'center',
    paddingHorizontal: 1,
    fontSize: 12,
    fontWeight: '600',
    marginHorizontal: 2,
  },
  quickCustomerModal: {
    overflow: 'hidden',
  },
  customerInput: {
    borderWidth: 1,
    borderRadius: 6,
    height: 40,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  modalCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSaveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 6,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    marginBottom: 4,
  },
  balanceIndicatorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  invoiceOptionToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  invoiceOptionToggleActive: {
    borderColor: '#2563EB',
    backgroundColor: '#EFF6FF',
  },
  checkboxBox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  checkboxBoxActive: {
    borderColor: '#2563EB',
    backgroundColor: '#2563EB',
  },
  invoiceOptionToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  balanceConfigRow: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  miniSegmentGroup: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 6,
    padding: 2,
  },
  miniSegmentBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
  },
  miniSegmentBtnRedActive: {
    backgroundColor: '#DC2626',
  },
  miniSegmentBtnGreenActive: {
    backgroundColor: '#16A34A',
  },
  miniSegmentText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  miniSegmentTextActive: {
    color: '#FFFFFF',
  },
  miniAmountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    height: 32,
    backgroundColor: '#FFFFFF',
  },
  miniAmountInput: {
    fontSize: 12,
    fontWeight: '700',
    minWidth: 60,
    height: 30,
    padding: 0,
    marginLeft: 2,
  },
  livePreviewBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
});
