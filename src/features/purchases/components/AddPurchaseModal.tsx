import React, { useState, useEffect, useMemo, useRef } from 'react';
import { generateDocumentNumber } from '../../../shared/utils/documentNumber';
import { usePermissions } from '../../../core/auth/usePermissions';
import { dateError, getLocalDateString } from '../../../shared/utils/dateUtils';
import { discountError } from '../../../shared/utils/discountCheck';
import { billPayment, editPaymentState } from '../../../shared/utils/editPaymentState';
import { SweetConfirmModal } from '../../../shared/components/feedback/SweetConfirmModal';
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
import { WarehouseSelect } from '../../../shared/components/forms/WarehouseSelect';
import { documentAsBill } from '../../../shared/utils/convertDocument';
import { useQueryClient } from '@tanstack/react-query';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { ProductSearchSelect } from '../../../shared/components/inputs/ProductSearchSelect';
import {
  X,
  Plus,
  Calendar,
  Trash2,
  PackageCheck,
  AlertCircle,
  Truck,
  Check,
  Package,
} from 'lucide-react-native';
import { useSuppliers, useAddSupplier } from '../../suppliers/api/useSupplier';
import { useSupplierStore } from '../../suppliers/store/supplierStore';
import { PurchaseOrder, Supplier } from '../../../types/models';
import { useProductStore } from '../../products/store/productStore';
import { useCreatePurchase, useUpdatePurchase } from '../api/usePurchases';
import { purchaseRepository } from '../../../core/repositories/PurchaseRepository';
import { productRepository } from '../../../core/repositories/ProductRepository';
import { useUnits } from '../../units/api/useUnit';
import { useSubUnits } from '../../sub_units/api/useSubUnit';
import { resolveRealPurchaseUnit, resolveRealPurchaseSubUnit } from '../utils/purchaseUnitUtils';
import { Product } from '../../products/types';
import { billGst } from '../../../shared/utils/billGst';

interface PurchaseItemRow {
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
  conversionRate?: number;
  basePrice?: number;
  subPrice?: number;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  editPurchaseId?: number | string | null;
  /** The new purchase starts with these lines; saving marks the order as received */
  fromOrder?: PurchaseOrder | null;
}

export const AddPurchaseModal: React.FC<Props> = ({ visible, onClose, editPurchaseId, fromOrder }) => {
  // Changing a party's previous balance needs 'suppliers:adjust_balance'; the server rejects it otherwise (audit SAL-02)
  const { can } = usePermissions();
  const canAdjustBalance = can('suppliers:adjust_balance');
  const theme = useTheme();
  const { isMobile, windowHeight } = useResponsive();

  // Suppliers & Products
  const { data: suppliers = [], refetch: refetchSuppliers } = useSuppliers();
  const { products, fetchProducts } = useProductStore();
  const { data: unitList = [] } = useUnits();
  const { data: subUnitList = [] } = useSubUnits();
  const createPurchaseMutation = useCreatePurchase();
  const updatePurchaseMutation = useUpdatePurchase();
  const addSupplierMutation = useAddSupplier();

  // Form State
  const queryClient = useQueryClient();
  const [supplierId, setSupplierId] = useState<string>('');
  const [warehouseId, setWarehouseId] = useState<number | undefined>(undefined);
  const [date, setDate] = useState<string>(() => getLocalDateString());
  const [reference, setReference] = useState<string>(() => generateDocumentNumber('PO'));
  const [status, setStatus] = useState<'Received' | 'Pending' | 'Ordered'>('Received');
  const [orderTax, setOrderTax] = useState<string>('0');
  const [orderDiscount, setOrderDiscount] = useState<string>('0');
  const [shipping, setShipping] = useState<string>('0');
  const [description, setDescription] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Quick Add Supplier State
  const [showAddSupplierModal, setShowAddSupplierModal] = useState<boolean>(false);
  const [newSupplierName, setNewSupplierName] = useState<string>('');
  const [supplierModalError, setSupplierModalError] = useState<string | null>(null);
  const [isSavingSupplier, setIsSavingSupplier] = useState<boolean>(false);
  const [localAddedSuppliers, setLocalAddedSuppliers] = useState<Supplier[]>([]);

  // Quick Add Product State
  const [showAddProductModal, setShowAddProductModal] = useState<boolean>(false);
  const [newProductName, setNewProductName] = useState<string>('');
  const [newProductSku, setNewProductSku] = useState<string>('');
  const [newProductPurchasePrice, setNewProductPurchasePrice] = useState<string>('');
  const [newProductRetailPrice, setNewProductRetailPrice] = useState<string>('');
  const [newProductWholesalePrice, setNewProductWholesalePrice] = useState<string>('');
  const [newProductUnitId, setNewProductUnitId] = useState<string>('');
  const [newProductStock, setNewProductStock] = useState<string>('0');
  const [productModalError, setProductModalError] = useState<string | null>(null);
  const [isSavingProduct, setIsSavingProduct] = useState<boolean>(false);

  // Supplier Previous Balance / Advance in Purchase State
  const [showPreviousBalance, setShowPreviousBalance] = useState<boolean>(false);
  const [balanceType, setBalanceType] = useState<'due' | 'advance'>('due');
  const [previousBalanceAmount, setPreviousBalanceAmount] = useState<string>('0');
  const [supplierRawBalance, setSupplierRawBalance] = useState<number>(0);
  // Supplier and balance of the purchase being edited, to put back when its supplier is selected again
  const loadedEditRef = useRef<{ supplierId: string; show: boolean; type: 'due' | 'advance'; amount: string; raw: number } | null>(null);
  // Paid on the edited purchase through the Payments screen
  const [otherPayments, setOtherPayments] = useState<number>(0);
  const [balanceChangePrompt, setBalanceChangePrompt] = useState<string | null>(null);
  const [unpaidPurchasesCount, setUnpaidPurchasesCount] = useState<number>(0);
  const [isLoadingBalance, setIsLoadingBalance] = useState<boolean>(false);

  // Payment Status & Paid Amount State
  const [paymentStatus, setPaymentStatus] = useState<'Paid' | 'Unpaid' | 'Partial'>('Paid');
  const [amountReceived, setAmountReceived] = useState<string>('');

  // Product Search & Items Table
  const [, setSearchQuery] = useState<string>('');
  const [, setIsSearching] = useState<boolean>(false);
  const [items, setItems] = useState<PurchaseItemRow[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
      refetchSuppliers?.();
      fetchProducts().catch(() => {});
      setErrorMessage(null);
      setShowAddSupplierModal(false);
      setNewSupplierName('');
      setSupplierModalError(null);
      setShowAddProductModal(false);
      setNewProductName('');
      setNewProductSku('');
      setNewProductPurchasePrice('');
      setNewProductRetailPrice('');
      setNewProductWholesalePrice('');
      setNewProductUnitId('');
      setNewProductStock('0');
      setProductModalError(null);

      loadedEditRef.current = null;
      setOtherPayments(0);
      setBalanceChangePrompt(null);

      if (editPurchaseId || fromOrder) {
        const numericId = Number(editPurchaseId);
        (async () => {
          try {
            let existingPurchase: any = null;
            let existingItems: any[] = [];
            if (fromOrder) {
              const filled = documentAsBill(fromOrder, useProductStore.getState().products);
              existingPurchase = filled.bill;
              existingItems = filled.items;
            }
            if (/^\d+$/.test(String(editPurchaseId)) && numericId > 0 && numericId < 1000000000000) {
              try {
                existingPurchase = await purchaseRepository.fetchByIdFromApi(numericId);
                if (existingPurchase?.items && existingPurchase.items.length > 0) {
                  existingItems = existingPurchase.items;
                }
              } catch (e) {
                console.warn('API fetch for edit purchase fallback:', e);
              }
            }
            if (!existingPurchase) {
              existingPurchase = await purchaseRepository.getById(numericId);
            }
            if (!fromOrder && (!existingItems || existingItems.length === 0)) {
              existingItems = await purchaseRepository.getItemsForPurchase(numericId);
            }

            if (existingPurchase) {
              setSupplierId(existingPurchase.supplierId ? String(existingPurchase.supplierId) : '');
              setWarehouseId(existingPurchase.warehouseId);
              setDate(fromOrder ? getLocalDateString() : getLocalDateString(existingPurchase.date));
              setReference(fromOrder ? generateDocumentNumber('PO') : existingPurchase.reference || existingPurchase.invoiceNumber || `PO-${numericId}`);

              // Populate Status
              const rawStatus = fromOrder ? 'Received' : String(existingPurchase.status || 'Received');
              const mappedStatus = (rawStatus.toUpperCase() === 'COMPLETED' || rawStatus === 'Received')
                ? 'Received'
                : (rawStatus === 'Ordered' ? 'Ordered' : 'Pending');
              setStatus(mappedStatus);

              // Populate Payment Status & Amount
              const paidNum = Number(existingPurchase.paid || 0);
              const totalNum = Number(existingPurchase.total || existingPurchase.grandTotal || 0);

              // Populate Shipping & Description
              setShipping(existingPurchase.shipping ? String(existingPurchase.shipping) : '0');
              setDescription(existingPurchase.notes || '');

              // Populate Previous Balance
              const prevDueVal = Number(existingPurchase.previousDue || 0);
              const advVal = Number(existingPurchase.advancePayment || 0);
              const isDue = Boolean(existingPurchase.showPreviousBalance && prevDueVal > 0);
              const isAdvance = Boolean(existingPurchase.showPreviousBalance && !isDue && advVal > 0);
              const loadedPrevDue = isDue ? prevDueVal : 0;
              const loadedAdvance = isAdvance ? advVal : 0;
              loadedEditRef.current = {
                supplierId: existingPurchase.supplierId ? String(existingPurchase.supplierId) : '',
                show: isDue || isAdvance,
                type: isAdvance ? 'advance' : 'due',
                amount: String(loadedPrevDue || loadedAdvance),
                raw: loadedPrevDue || -loadedAdvance,
              };
              setShowPreviousBalance(isDue || isAdvance);
              setBalanceType(isAdvance ? 'advance' : 'due');
              setPreviousBalanceAmount(String(loadedPrevDue || loadedAdvance));
              setSupplierRawBalance(loadedPrevDue || -loadedAdvance);

              // Same basis the form saves with (bill + previous due), not the server's per-bill status
              const editPay = editPaymentState({
                paid: paidNum,
                cashReceived: existingPurchase.cashReceived,
                total: totalNum,
                previousDue: loadedPrevDue,
                advancePayment: loadedAdvance,
              });
              setPaymentStatus(editPay.status);
              setAmountReceived(editPay.amountReceived);
              setOtherPayments(editPay.otherReceipts);
              if (existingItems && existingItems.length > 0) {
                const latestProds = useProductStore.getState().products;
                const mappedItems: PurchaseItemRow[] = existingItems.map((item: any) => {
                  const prod = latestProds.find((p) => p.id === Number(item.productId)) ||
                               products.find((p) => p.id === Number(item.productId)) ||
                               item.product;
                  const cRate = item.conversionRate && Number(item.conversionRate) > 0 ? Number(item.conversionRate) : (prod?.conversionRate ? Number(prod.conversionRate) : 1);
                  const q = Number(item.quantity || 1);
                  const p = Number(item.unitPrice || 0);
                  const d = Number(item.discount || 0);
                  const net = Math.max(0, q * p - d);

                  let effectiveGst = Number(item.gst || 0);
                  if (!effectiveGst && Number(item.taxAmount || 0) > 0 && net > 0) {
                    effectiveGst = Number(((Number(item.taxAmount) / net) * 100).toFixed(2));
                  }

                  const baseUnit = (unitList || []).find((u: any) =>
                    String(u.id) === String(prod?.unitId || prod?.baseUnitId) ||
                    String(u.backendId) === String(prod?.unitId || prod?.baseUnitId)
                  ) || prod?.baseUnit || item?.product?.baseUnit;
                  const subUnit = (subUnitList || []).find((s: any) =>
                    (prod?.subUnitId && (String(s.id) === String(prod?.subUnitId) || String(s.backendId) === String(prod?.subUnitId))) ||
                    (prod?.subunitId && (String(s.id) === String(prod?.subunitId) || String(s.backendId) === String(prod?.subunitId)))
                  ) || prod?.subUnit || item?.product?.subUnit;

                  const resolvedBaseUnitName = resolveRealPurchaseUnit(item, prod, baseUnit);
                  const resolvedSubUnitName = resolveRealPurchaseSubUnit(item, prod, subUnit);

                  const rawItemUnit = (item.unit || '').trim().toLowerCase();
                  const isPieceMismatch = rawItemUnit === 'piece' && resolvedBaseUnitName.toLowerCase() === 'pices';
                  const isSubByName = !isPieceMismatch && Boolean(rawItemUnit && (
                    rawItemUnit === resolvedSubUnitName.toLowerCase() ||
                    (subUnit?.name && rawItemUnit === subUnit.name.toLowerCase()) ||
                    ((subUnit as any)?.shortName && rawItemUnit === (subUnit as any).shortName.toLowerCase())
                  ));
                  const isBaseByName = isPieceMismatch || Boolean(rawItemUnit && (
                    rawItemUnit === resolvedBaseUnitName.toLowerCase() ||
                    (baseUnit?.name && rawItemUnit === baseUnit.name.toLowerCase()) ||
                    (baseUnit?.shortName && rawItemUnit === baseUnit.shortName.toLowerCase())
                  ));

                  let effectiveUnitType: 'base' | 'sub';
                  if (item.unitType === 'sub' || item.unitType === 'base') {
                    effectiveUnitType = item.unitType;
                  } else if (isSubByName) {
                    effectiveUnitType = 'sub';
                  } else if (isBaseByName) {
                    effectiveUnitType = 'base';
                  } else {
                    effectiveUnitType = 'base';
                  }

                  const effectiveUnit = effectiveUnitType === 'sub' ? resolvedSubUnitName : resolvedBaseUnitName;

                  return {
                    productId: Number(item.productId),
                    productName: item.productName || prod?.name || `Product #${item.productId}`,
                    sku: item.sku || prod?.sku,
                    quantity: q,
                    unitPrice: p,
                    discount: d,
                    gst: effectiveGst,
                    unit: effectiveUnit,
                    unitType: effectiveUnitType,
                    baseUnitName: resolvedBaseUnitName,
                    subUnitName: resolvedSubUnitName,
                    conversionRate: cRate,
                    basePrice: effectiveUnitType === 'base' ? p : Number((p * cRate).toFixed(2)),
                    subPrice: effectiveUnitType === 'sub' ? p : (cRate > 0 ? Number((p / cRate).toFixed(2)) : p),
                  };
                });
                setItems(mappedItems);

                // Isolate order-level discount so item discounts are not counted twice
                const itemsDiscountTotal = mappedItems.reduce((sum, it) => sum + Number(it.discount || 0), 0);
                const totalStoredDiscount = Number(existingPurchase.discount || 0);
                const effectiveOrderDiscount = Math.max(0, Number((totalStoredDiscount - itemsDiscountTotal).toFixed(2)));
                setOrderDiscount(effectiveOrderDiscount > 0 ? String(effectiveOrderDiscount) : '0');

                // Isolate order-level tax so line item tax is not doubled
                const itemsTaxTotal = mappedItems.reduce((sum, it) => {
                  const net = Math.max(0, Number(it.quantity || 0) * Number(it.unitPrice || 0) - Number(it.discount || 0));
                  return sum + (net * Number(it.gst || 0) / 100);
                }, 0);
                let effectiveOrderTax = Number(existingPurchase.orderTax || 0);
                if (itemsTaxTotal > 0 && effectiveOrderTax >= itemsTaxTotal && (!existingPurchase.gst || Number(existingPurchase.gst) === 0)) {
                  effectiveOrderTax = Math.max(0, Number((effectiveOrderTax - itemsTaxTotal).toFixed(2)));
                }
                setOrderTax(effectiveOrderTax > 0 ? String(effectiveOrderTax) : '0');
              } else {
                setItems([]);
                setOrderTax(String(existingPurchase.orderTax || 0));
                setOrderDiscount(String(existingPurchase.discount || 0));
              }
            }
          } catch (err) {
            console.warn('Error loading purchase for editing:', err);
          }
        })();
      } else {
        setDate(getLocalDateString());
        setReference(generateDocumentNumber('PO'));
        setItems([]);
        setSupplierId('');
        setWarehouseId(undefined);
        setOrderTax('0');
        setOrderDiscount('0');
        setShipping('0');
        setDescription('');
        setPaymentStatus('Paid');
        setAmountReceived('');
        setShowPreviousBalance(false);
        setPreviousBalanceAmount('0');
        setSupplierRawBalance(0);
        setUnpaidPurchasesCount(0);
      }
    }
  }, [visible, editPurchaseId, fromOrder, fetchProducts]);

  // Quick Add Supplier Handler
  const handleQuickAddSupplier = async () => {
    const trimmed = newSupplierName.trim();
    if (!trimmed) {
      setSupplierModalError('Please enter supplier name.');
      return;
    }

    try {
      setIsSavingSupplier(true);
      setSupplierModalError(null);

      // 1. If supplier already exists in list, select immediately
      const existing = allSuppliers.find(
        (s) => s.name?.trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (existing) {
        setSupplierId(String(existing.id));
        setNewSupplierName('');
        setShowAddSupplierModal(false);
        return;
      }

      const created = await addSupplierMutation.mutateAsync({
        name: trimmed,
      });

      if (created && created.id) {
        setLocalAddedSuppliers((prev) => {
          const filtered = prev.filter(
            (p) =>
              String(p.id) !== String(created.id) &&
              p.name?.trim().toLowerCase() !== created.name?.trim().toLowerCase()
          );
          return [...filtered, created];
        });
        try {
          useSupplierStore.getState().addSupplier(created);
        } catch {}

        setSupplierId(String(created.id));
      }
      setNewSupplierName('');
      setShowAddSupplierModal(false);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to add supplier.';
      setSupplierModalError(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } finally {
      setIsSavingSupplier(false);
    }
  };

  // Quick Add Product Handler
  const handleQuickAddProduct = async () => {
    const trimmed = newProductName.trim();
    if (!trimmed) {
      setProductModalError('Please enter product name.');
      return;
    }

    const purchaseP = parseFloat(newProductPurchasePrice);
    const retailP = parseFloat(newProductRetailPrice);
    const wholesaleP = parseFloat(newProductWholesalePrice);

    if ((isNaN(purchaseP) || purchaseP <= 0) && (isNaN(retailP) || retailP <= 0)) {
      setProductModalError('Please enter a valid price (Purchase Cost or Retail Price).');
      return;
    }

    try {
      setIsSavingProduct(true);
      setProductModalError(null);

      const finalPurchase = !isNaN(purchaseP) && purchaseP > 0 ? purchaseP : (retailP || 0);
      const finalRetail = !isNaN(retailP) && retailP > 0 ? retailP : finalPurchase;
      const finalWholesale = !isNaN(wholesaleP) && wholesaleP > 0 ? wholesaleP : finalRetail;
      const finalStock = parseFloat(newProductStock) || 0;
      const finalSku = newProductSku.trim() || `SKU-${Math.floor(100000 + Math.random() * 900000)}`;
      const selectedUnit = newProductUnitId || (unitList.length > 0 ? String(unitList[0].id) : undefined);
      if (finalStock < 0 || purchaseP < 0 || wholesaleP < 0 || retailP < 0) {
        throw new Error('Prices and stock cannot be negative');
      }

      const created = await productRepository.createDirect({
        name: trimmed,
        sku: finalSku,
        productCode: finalSku,
        purchasePrice: finalPurchase,
        cost: finalPurchase,
        retailPrice: finalRetail,
        price: finalRetail,
        wholesalePrice: finalWholesale,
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

        // Directly add newly created product to the purchase items list with live DB ID
        handleAddProduct(created as any);
      }

      setNewProductName('');
      setNewProductSku('');
      setNewProductPurchasePrice('');
      setNewProductRetailPrice('');
      setNewProductWholesalePrice('');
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

  // Merged Supplier Options
  const allSuppliers = useMemo(() => {
    const list = [...suppliers];
    for (const s of localAddedSuppliers) {
      if (
        !list.some(
          (existing) =>
            String(existing.id) === String(s.id) ||
            existing.name?.trim().toLowerCase() === s.name?.trim().toLowerCase()
        )
      ) {
        list.push(s);
      }
    }
    return list;
  }, [suppliers, localAddedSuppliers]);

  // Keep supplierId in sync if a temp negative supplier ID resolves to positive server ID in suppliers
  useEffect(() => {
    if (!supplierId) return;
    const num = Number(supplierId);
    if (num < 0) {
      const local = localAddedSuppliers.find((l) => String(l.id) === supplierId);
      if (local && local.name) {
        const matched = suppliers.find(
          (s) =>
            s.name?.trim().toLowerCase() === local.name.trim().toLowerCase() &&
            Number(s.id) > 0
        );
        if (matched) {
          setSupplierId(String(matched.id));
        }
      }
    }
  }, [suppliers, supplierId, localAddedSuppliers]);

  const supplierOptions = useMemo(() => {
    return allSuppliers.map((s) => {
      const bal = Number(s.outstandingBalance || 0);
      let balText = '';
      if (bal > 0) balText = ` (Due: ₹${bal.toFixed(2)})`;
      else if (bal < 0) balText = ` (Advance: ₹${Math.abs(bal).toFixed(2)})`;
      return {
        label: `${s.name}${balText}`,
        value: String(s.id),
      };
    });
  }, [allSuppliers]);

  const unitOptions = useMemo(() => {
    return unitList.map((u: any) => ({
      label: u.name || u.shortName || 'Unit',
      value: String(u.id ?? u.backendId),
    }));
  }, [unitList]);

  const selectedSupplier = useMemo(() => {
    return allSuppliers.find((s) => String(s.id) === String(supplierId));
  }, [allSuppliers, supplierId]);

  useEffect(() => {
    // The purchase being edited keeps the balance it was saved with, as long as its supplier stays
    if (editPurchaseId && (!loadedEditRef.current || loadedEditRef.current.supplierId === String(supplierId))) {
      setIsLoadingBalance(false);
      const loaded = loadedEditRef.current;
      if (loaded) {
        setShowPreviousBalance(loaded.show);
        setBalanceType(loaded.type);
        setPreviousBalanceAmount(loaded.amount);
        setSupplierRawBalance(loaded.raw);
      }
      return;
    }

    // Immediately clear previous balance states so new supplier doesn't show old supplier's dues
    setShowPreviousBalance(false);
    setPreviousBalanceAmount('0');
    setSupplierRawBalance(0);
    setUnpaidPurchasesCount(0);

    if (!supplierId || !selectedSupplier) {
      setIsLoadingBalance(false);
      return;
    }

    let isCurrent = true;
    setIsLoadingBalance(true);

    purchaseRepository
      .getSupplierPreviousBalance(
        selectedSupplier.id,
        selectedSupplier.name,
        editPurchaseId ? Number(editPurchaseId) : undefined
      )
      .then((res) => {
        if (!isCurrent) return;
        setUnpaidPurchasesCount(res.unpaidCount || 0);
        if (res.totalDue > 0) {
          setSupplierRawBalance(res.totalDue);
          setBalanceType('due');
          setPreviousBalanceAmount(String(res.totalDue));
          setShowPreviousBalance(true);
        } else if (res.advance > 0) {
          setSupplierRawBalance(-res.advance);
          setBalanceType('advance');
          setPreviousBalanceAmount(String(res.advance));
          setShowPreviousBalance(true);
        } else {
          // Cleared. The supplier in the list can still show an older balance: never use that one
          setSupplierRawBalance(0);
          setBalanceType('due');
          setPreviousBalanceAmount('0');
          setShowPreviousBalance(false);
        }
      })
      .catch((err) => {
        if (!isCurrent) return;
        console.warn('Failed to fetch supplier purchase dues:', err);
        setSupplierRawBalance(0);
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
  }, [supplierId, selectedSupplier?.id, editPurchaseId]);

  const statusOptions = [
    { label: 'Received', value: 'Received' },
    { label: 'Pending', value: 'Pending' },
    { label: 'Ordered', value: 'Ordered' },
  ];

  const paymentStatusOptions = [
    { label: 'Paid (Cash / Full)', value: 'Paid' },
    { label: 'Unpaid (Due / Udhar)', value: 'Unpaid' },
    { label: 'Partial (Partial Due)', value: 'Partial' },
  ];



  // Filtered products for live search

  // Add Product to Table
  const handleAddProduct = (product: Product, initialQuantity: number = 1) => {
    const qtyToAdd = typeof initialQuantity === 'number' && initialQuantity > 0 ? initialQuantity : 1;
    const basePrice = product.purchasePrice || product.cost || product.price || 0;
    const cRate = product.conversionRate && Number(product.conversionRate) > 0 ? Number(product.conversionRate) : 1;
    const subPrice = cRate > 0 ? Number((basePrice / cRate).toFixed(2)) : basePrice;

    const baseUnit = (unitList || []).find((u: any) => String(u.id) === String(product.unitId || product.baseUnitId) || String(u.backendId) === String(product.unitId || product.baseUnitId)) || (product as any).baseUnit;
    const subUnit = (subUnitList || []).find((s: any) => String(s.id) === String(product.subUnitId || product.subunitId) || String(s.backendId) === String(product.subUnitId || product.subunitId)) || (product as any).subUnit;

    const baseUnitName = resolveRealPurchaseUnit(product, product, baseUnit);
    const subUnitName = resolveRealPurchaseSubUnit(product, product, subUnit);

    setItems((prev) => {
      const existingIndex = prev.findIndex((i) => Number(i.productId) === Number(product.id));
      if (existingIndex >= 0) {
        const updated = [...prev];
        const curr = parseFloat(String(updated[existingIndex].quantity)) || 0;
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: Number((curr + qtyToAdd).toFixed(4)),
        };
        return updated;
      }

      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantity: qtyToAdd,
          unitPrice: basePrice,
          basePrice,
          subPrice,
          discount: 0,
          gst: billGst(product),
          unit: baseUnitName,
          unitType: 'base',
          baseUnitName,
          subUnitName,
          conversionRate: cRate,
        },
      ];
    });

    setSearchQuery('');
    setIsSearching(false);
  };

  const handleToggleUnit = (index: number) => {
    const item = items[index];
    // The product is bought in one unit only
    if (item.unitType === 'base' && !(Number(item.conversionRate) > 1)) return;
    const nextType: 'base' | 'sub' = item.unitType === 'base' ? 'sub' : 'base';
    const nextUnit = nextType === 'base'
      ? (item.baseUnitName || resolveRealPurchaseUnit(item))
      : (item.subUnitName || resolveRealPurchaseSubUnit(item));
    const nextPrice = nextType === 'base' ? (item.basePrice || Number(item.unitPrice)) : (item.subPrice || Number(((parseFloat(String(item.unitPrice)) || 0) / (item.conversionRate || 1)).toFixed(2)));
    const updated = [...items];
    updated[index] = {
      ...item,
      unitType: nextType,
      unit: nextUnit,
      unitPrice: nextPrice,
    };
    setItems(updated);
  };

  // Update item field
  const handleUpdateItem = (index: number, field: keyof PurchaseItemRow, value: any) => {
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
      const unitCost = effectiveQty > 0 ? total / effectiveQty : 0;
      return {
        ...item,
        quantity: item.quantity,
        taxAmount,
        unitCost,
        total,
      };
    });
  }, [items]);

  // Calculated Order Totals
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

  // Bill plus previous due, less the advance used and what was already paid on this bill
  const payableNow = billPayment({
    total: grandTotal,
    previousDue: showPreviousBalance && balanceType === 'due' ? parseFloat(previousBalanceAmount) || 0 : 0,
    advancePayment: showPreviousBalance && balanceType === 'advance' ? parseFloat(previousBalanceAmount) || 0 : 0,
    otherReceipts: otherPayments,
    status: 'Unpaid',
    amount: 0,
  }).payable;

  // The amount belongs to one side only: a due of 500 must not turn into an advance of 500
  const handleBalanceTypeChange = (type: 'due' | 'advance') => {
    if (type === balanceType || !canAdjustBalance) return;
    setBalanceType(type);
    const isRealSide = type === 'due' ? supplierRawBalance > 0 : supplierRawBalance < 0;
    setPreviousBalanceAmount(isRealSide ? String(Math.abs(supplierRawBalance)) : '0');
  };

  // Submit Handler
  const handleSubmit = async (opts?: { confirmedBalanceChange?: boolean }) => {
    if (isSubmitting || createPurchaseMutation.isPending || updatePurchaseMutation.isPending) {
      return;
    }
    setErrorMessage(null);
    if (!supplierId) {
      setErrorMessage('Please select a supplier.');
      return;
    }
    if (items.length === 0) {
      setErrorMessage('Please add at least one product to the purchase.');
      return;
    }
    const wrong = dateError(date, 'date of the bill') || discountError(items, orderDiscount, itemsTax + orderTaxNum + shippingNum);
    if (wrong) {
      setErrorMessage(wrong);
      return;
    }

    const parsedBalanceAmt = Math.abs(parseFloat(previousBalanceAmount) || 0);
    const prevDueVal = showPreviousBalance && balanceType === 'due' ? parsedBalanceAmt : 0;
    const advPaymentVal = showPreviousBalance && balanceType === 'advance' ? parsedBalanceAmt : 0;
    const enteredBalance = showPreviousBalance ? (balanceType === 'due' ? parsedBalanceAmt : -parsedBalanceAmt) : 0;
    const balanceAdjustment = showPreviousBalance && canAdjustBalance ? Number((enteredBalance - supplierRawBalance).toFixed(2)) : 0;
    const payment = billPayment({
      total: grandTotal,
      previousDue: prevDueVal,
      advancePayment: advPaymentVal,
      otherReceipts: otherPayments,
      status: paymentStatus,
      amount: amountReceived,
    });
    if (payment.cash > payment.payable + 0.005) {
      setErrorMessage(
        `Amount paid ₹${payment.cash.toFixed(2)} is more than the payable amount ₹${payment.payable.toFixed(2)}. Enter the payable amount here and record the extra money as an advance with "Add Payment".`
      );
      return;
    }

    // A changed previous balance changes the supplier's ledger without any money: ask first
    if (Math.abs(balanceAdjustment) > 0.001 && opts?.confirmedBalanceChange !== true) {
      const label = (n: number) => (n > 0 ? `₹${n.toFixed(2)} due` : n < 0 ? `₹${Math.abs(n).toFixed(2)} advance` : '₹0.00');
      setBalanceChangePrompt(
        `You changed the previous balance of ${selectedSupplier?.name || 'this supplier'} from ${label(supplierRawBalance)} to ${label(enteredBalance)}. This is saved in the supplier's ledger as a correction, without any payment.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      // What this bill itself has got; money above it pays the previous due
      const billPaid = Math.min(grandTotal, payment.received);

      let effectiveSupplierId = Number(supplierId);
      const suppName = selectedSupplier?.name;
      if (effectiveSupplierId < 0 && suppName) {
        const positiveMatch = suppliers.find(
          (s) =>
            s.name?.trim().toLowerCase() === suppName.trim().toLowerCase() &&
            Number(s.id) > 0
        );
        if (positiveMatch) {
          effectiveSupplierId = Number(positiveMatch.id);
        }
      }

      const clientRequestId = `req_pur_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const docNumberFallback = generateDocumentNumber('PO');
      const purchasePayload = {
        invoiceNumber: reference || docNumberFallback,
        reference: reference || docNumberFallback,
        clientRequestId,
        supplierId: effectiveSupplierId,
        supplierName: suppName || 'Unknown Supplier',
        warehouseId,
        purchaseOrderId: editPurchaseId ? undefined : fromOrder?.id,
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
        notes: description || undefined,
        previousDue: prevDueVal,
        advancePayment: advPaymentVal,
        showPreviousBalance: Boolean(showPreviousBalance && (prevDueVal > 0 || advPaymentVal > 0)),
        balanceAdjustment,
      };

      const itemsPayload = calculatedItems.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        quantity: parseFloat(String(item.quantity)) > 0 ? parseFloat(String(item.quantity)) : 1,
        unitPrice: parseFloat(String(item.unitPrice)) || 0,
        discount: parseFloat(String(item.discount)) || 0,
        gst: parseFloat(String(item.gst)) || 0,
        taxAmount: item.taxAmount,
        unitCost: item.unitCost,
        unit: item.unit,
        unitType: item.unitType,
        conversionRate: item.conversionRate,
        total: item.total,
      }));

      if (editPurchaseId) {
        await updatePurchaseMutation.mutateAsync({
          id: Number(editPurchaseId),
          purchase: purchasePayload,
          items: itemsPayload,
        });
      } else {
        await createPurchaseMutation.mutateAsync({
          purchase: purchasePayload,
          items: itemsPayload,
        });
        if (fromOrder) void queryClient.invalidateQueries({ queryKey: ['purchase_orders'] });
      }

      // Reset & Close
      setItems([]);
      setSupplierId('');
      setSearchQuery('');
      setDescription('');
      setShowPreviousBalance(false);
      setPreviousBalanceAmount('0');
      setSupplierRawBalance(0);
      setUnpaidPurchasesCount(0);
      setPaymentStatus('Paid');
      setAmountReceived('');
      onClose();
      Alert.alert('Success', editPurchaseId ? 'Purchase updated successfully!' : 'Purchase created successfully!');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save purchase.');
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
              <PackageCheck size={20} color="#F97316" />
              <Text style={{ color: theme.colors.text, fontSize: 18, fontWeight: '700' }}>
                {editPurchaseId ? 'Edit Purchase' : fromOrder ? `Purchase from ${fromOrder.orderNumber}` : 'Add Purchase'}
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

              {/* Row 1: Supplier, Date, Reference */}
              <View style={[styles.row, isMobile && { flexDirection: 'column' }]}>
                {/* Supplier */}
                <View style={{ flex: 1.2, flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <AppSelect
                      label="Supplier Name *"
                      placeholder={allSuppliers.length === 0 ? 'No suppliers available' : 'Select Supplier'}
                      options={supplierOptions}
                      value={supplierId}
                      onSelect={(val) => setSupplierId(String(val))}
                      searchable
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.plusBtn, { marginTop: 24 }]}
                    onPress={() => {
                      setNewSupplierName('');
                      setSupplierModalError(null);
                      setShowAddSupplierModal(true);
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

                {/* Reference */}
                <View style={{ flex: 1 }}>
                  <AppInput
                    label="Reference / Invoice #"
                    placeholder="e.g. PO-001"
                    value={reference}
                    onChangeText={setReference}
                  />
                </View>
              </View>

              {/* Supplier Previous Due / Advance Purchase Option */}
              {selectedSupplier && (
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
                            backgroundColor: supplierRawBalance > 0
                              ? '#DC2626'
                              : supplierRawBalance < 0
                              ? '#16A34A'
                              : '#64748B',
                          },
                        ]}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: theme.colors.text }}>
                          {selectedSupplier.name} Balance:{' '}
                          <Text
                            style={{
                              color: supplierRawBalance > 0
                                ? '#DC2626'
                                : supplierRawBalance < 0
                                ? '#16A34A'
                                : '#64748B',
                            }}
                          >
                            {supplierRawBalance > 0
                              ? `₹${supplierRawBalance.toFixed(2)} Due`
                              : supplierRawBalance < 0
                              ? `₹${Math.abs(supplierRawBalance).toFixed(2)} Advance`
                              : '₹0.00 (Cleared)'}
                          </Text>
                        </Text>
                        <Text style={{ fontSize: 11, color: theme.colors.textSecondary, marginTop: 1 }}>
                          {isLoadingBalance
                            ? 'Fetching previous purchase dues...'
                            : supplierRawBalance > 0
                            ? unpaidPurchasesCount > 0
                              ? `Fetched ₹${supplierRawBalance.toFixed(2)} due from ${unpaidPurchasesCount} previous purchase bill(s)`
                              : 'Supplier has outstanding due from prior transactions'
                            : supplierRawBalance < 0
                            ? 'Supplier has excess advance credit available'
                            : 'No prior balance recorded for this supplier'}
                        </Text>
                      </View>
                    </View>

                    {/* Toggle: Show on invoice / bill or not */}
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
                        Show on Bill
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

              {/* Row 2: Live Product Search & Quick Add Button */}
              <View
                style={{
                  zIndex: 100,
                  elevation: Platform.OS === 'android' ? 5 : undefined,
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1 }}>
                  <ProductSearchSelect
                    label="Search & Add Product *"
                    priceType="purchase"
                    placeholder="Search by product name, SKU or barcode..."
                    onSelectProduct={handleAddProduct}
                    enableQtyPrompt={true}
                  />
                </View>
                <TouchableOpacity
                  style={[styles.plusBtn, { marginTop: 24 }]}
                  onPress={() => {
                    setNewProductName('');
                    setNewProductSku(`SKU-${Math.floor(100000 + Math.random() * 900000)}`);
                    setNewProductPurchasePrice('');
                    setNewProductRetailPrice('');
                    setNewProductWholesalePrice('');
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
                  <View style={{ minWidth: 990 }}>
                    {/* Table Header */}
                    <View style={styles.tableHeaderRow}>
                      <Text style={[styles.th, { width: 170 }]}>Product</Text>
                      <Text style={[styles.th, { width: 110 }]}>Unit</Text>
                      <Text style={[styles.th, { width: 70 }]}>Qty</Text>
                      <Text style={[styles.th, { width: 110 }]}>Price (₹)</Text>
                      <Text style={[styles.th, { width: 90 }]}>Discount (₹)</Text>
                      <Text style={[styles.th, { width: 80 }]}>Tax (%)</Text>
                      <Text style={[styles.th, { width: 100 }]}>Tax Amt (₹)</Text>
                      <Text style={[styles.th, { width: 100 }]}>Unit Cost (₹)</Text>
                      <Text style={[styles.th, { width: 100 }]}>Total Cost (₹)</Text>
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
                          {/* Product Name */}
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
                          <View style={{ width: 110, paddingRight: 6, justifyContent: 'center' }}>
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
                                {item.unit || item.baseUnitName || 'Pcs'}{Number(item.conversionRate) > 1 ? ' ⇄' : ''}
                              </Text>
                              {item.conversionRate && item.conversionRate > 1 ? (
                                <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 9 }}>
                                  1 {item.baseUnitName || 'Pcs'} = {item.conversionRate} {item.subUnitName || 'Pcs'}
                                </Text>
                              ) : null}
                            </TouchableOpacity>
                          </View>

                          {/* Qty */}
                          <View style={{ width: 70, paddingRight: 6 }}>
                            <TextInput
                              ref={(el) => {
                                qtyInputRefs.current[index] = el;
                              }}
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
                          </View>

                          {/* Purchase Price */}
                          <View style={{ width: 110, paddingRight: 6 }}>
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
                          <View style={{ width: 90, paddingRight: 6 }}>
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
                          <View style={{ width: 80, paddingRight: 6 }}>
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

                          {/* Tax Amount (Calculated) */}
                          <View style={{ width: 100, justifyContent: 'center' }}>
                            <Text style={{ color: theme.colors.text, fontSize: 13 }}>
                              ₹{item.taxAmount.toFixed(2)}
                            </Text>
                          </View>

                          {/* Unit Cost (Calculated) */}
                          <View style={{ width: 100, justifyContent: 'center' }}>
                            <Text style={{ color: theme.colors.text, fontSize: 13 }}>
                              ₹{item.unitCost.toFixed(2)}
                            </Text>
                          </View>

                          {/* Total Cost (Calculated) */}
                          <View style={{ width: 100, justifyContent: 'center' }}>
                            <Text style={{ color: '#F97316', fontWeight: '700', fontSize: 13 }}>
                              ₹{item.total.toFixed(2)}
                            </Text>
                          </View>

                          {/* Action Delete */}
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

              {/* Row 3: Order Tax, Discount, Shipping, Status, Payment Status */}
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
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppSelect
                    label="Payment Status *"
                    placeholder="Select Payment"
                    options={paymentStatusOptions}
                    value={paymentStatus}
                    onSelect={(val) => setPaymentStatus(val as any)}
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
                {/* Notes */}
                <View style={!isMobile && { flex: 1.5 }}>
                  <Text style={{ color: theme.colors.text, marginBottom: 8, fontWeight: '500' }}>
                    Notes / Description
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
                    placeholder="Add purchase notes..."
                    placeholderTextColor={theme.colors.textSecondary}
                    value={description}
                    onChangeText={setDescription}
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
                        {balanceType === 'due' ? 'Previous Due' : 'Advance Payment'}
                      </Text>
                      <Text
                        style={{
                          color: balanceType === 'due' ? '#DC2626' : '#16A34A',
                          fontWeight: '600',
                          fontSize: 13,
                        }}
                      >
                        {balanceType === 'due' ? '+' : '-'}₹{(balanceType === 'due' ? parseFloat(previousBalanceAmount) || 0 : Math.min(parseFloat(previousBalanceAmount) || 0, grandTotal)).toFixed(2)}
                      </Text>
                    </View>
                  )}
                  {otherPayments > 0 && (
                    <View style={styles.summaryLine}>
                      <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Already paid (Payments)</Text>
                      <Text style={{ color: '#16A34A', fontWeight: '600', fontSize: 13 }}>
                        -₹{Math.min(otherPayments, grandTotal).toFixed(2)}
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
                          ? 'Net Payable (with Prev Due)'
                          : 'Net Payable (after Advance)'
                        : 'Grand Total'}
                    </Text>
                    <Text style={{ color: '#F97316', fontWeight: '800', fontSize: 17 }}>
                      ₹{payableNow.toFixed(2)}
                    </Text>
                  </View>
                  {paymentStatus === 'Partial' && (
                    <>
                      <View style={[styles.summaryLine, { marginTop: 4 }]}>
                        <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Amount Paid</Text>
                        <Text style={{ color: '#10B981', fontWeight: '600', fontSize: 13 }}>
                          ₹{(parseFloat(amountReceived) || 0).toFixed(2)}
                        </Text>
                      </View>
                      <View style={styles.summaryLine}>
                        <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Remaining Due</Text>
                        <Text style={{ color: '#EF4444', fontWeight: '700', fontSize: 13 }}>
                          ₹{Math.max(0, payableNow - (parseFloat(amountReceived) || 0)).toFixed(2)}
                        </Text>
                      </View>
                    </>
                  )}
                  {paymentStatus === 'Unpaid' && (
                    <View style={[styles.summaryLine, { marginTop: 4 }]}>
                      <Text style={{ color: theme.colors.textSecondary, fontSize: 13 }}>Total Due</Text>
                      <Text style={{ color: '#EF4444', fontWeight: '700', fontSize: 13 }}>
                        ₹{payableNow.toFixed(2)}
                      </Text>
                    </View>
                  )}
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
                isSubmitting || createPurchaseMutation.isPending || updatePurchaseMutation.isPending
                  ? 'Saving...'
                  : editPurchaseId
                  ? 'Update Purchase'
                  : 'Submit Purchase'
              }
              size="small"
              onPress={() => handleSubmit()}
              disabled={isSubmitting || createPurchaseMutation.isPending || updatePurchaseMutation.isPending}
              style={[{ backgroundColor: '#F97316', borderWidth: 0, minWidth: isMobile ? 120 : 120, height: 34 }, isMobile && { width: '100%' }]}
              textStyle={{ fontSize: 13 }}
            />
          </View>
        </View>
      </View>
      <SweetConfirmModal
        visible={!!balanceChangePrompt}
        type="warning"
        title="Change previous balance?"
        subtitle={balanceChangePrompt || ''}
        confirmText="Yes, change it"
        cancelText="Go back"
        onConfirm={() => {
          setBalanceChangePrompt(null);
          handleSubmit({ confirmedBalanceChange: true });
        }}
        onClose={() => setBalanceChangePrompt(null)}
      />
    </Modal>

    {/* Quick Add Supplier Modal */}
    <Modal
      visible={showAddSupplierModal}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isSavingSupplier) {
          setShowAddSupplierModal(false);
          setNewSupplierName('');
          setSupplierModalError(null);
        }
      }}
    >
      <View style={[styles.overlay, { backgroundColor: 'rgba(0,0,0,0.6)' }]}>
        <View
          style={[
            styles.quickSupplierModal,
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
              <Truck size={18} color="#F97316" />
              <Text style={{ color: theme.colors.text, fontSize: 16, fontWeight: '700' }}>
                Add Supplier
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setShowAddSupplierModal(false);
                setNewSupplierName('');
                setSupplierModalError(null);
              }}
              style={styles.closeBtn}
              disabled={isSavingSupplier}
            >
              <X size={16} color="white" />
            </TouchableOpacity>
          </View>

          {/* Modal Body */}
          <View style={{ padding: 20, gap: 16 }}>
            {supplierModalError && (
              <View style={styles.errorBanner}>
                <AlertCircle size={14} color="#DC2626" />
                <Text style={[styles.errorText, { fontSize: 12 }]}>{supplierModalError}</Text>
              </View>
            )}

            <View>
              <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 8 }}>
                Supplier Name *
              </Text>
              <TextInput
                style={[
                  styles.supplierInput,
                  {
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                    backgroundColor: theme.colors.background,
                  },
                ]}
                placeholder="Enter supplier name"
                placeholderTextColor={theme.colors.textSecondary}
                value={newSupplierName}
                onChangeText={(val) => {
                  setNewSupplierName(val);
                  if (supplierModalError) setSupplierModalError(null);
                }}
                autoFocus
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
                  setShowAddSupplierModal(false);
                  setNewSupplierName('');
                  setSupplierModalError(null);
                }}
                disabled={isSavingSupplier}
              >
                <Text style={{ color: theme.colors.textSecondary, fontWeight: '600', fontSize: 13 }}>
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalSaveBtn,
                  { backgroundColor: '#F97316' },
                  isSavingSupplier && { opacity: 0.7 },
                  isMobile && { width: '100%' },
                ]}
                onPress={handleQuickAddSupplier}
                disabled={isSavingSupplier}
              >
                <Text style={{ color: 'white', fontWeight: '700', fontSize: 13 }}>
                  {isSavingSupplier ? 'Saving...' : 'Add Supplier'}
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
            styles.quickSupplierModal,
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
                  styles.supplierInput,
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

            {/* Prices Row: Purchase Cost & Retail Price */}
            <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  Purchase Cost (₹) *
                </Text>
                <TextInput
                  style={[
                    styles.supplierInput,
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
                  onChangeText={(v) => {
                    const clean = v.replace(/[^0-9.]/g, '');
                    setNewProductPurchasePrice(clean);
                    if (!newProductRetailPrice) {
                      setNewProductRetailPrice(clean);
                    }
                    if (productModalError) setProductModalError(null);
                  }}
                />
              </View>

              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  Retailer Price (₹)
                </Text>
                <TextInput
                  style={[
                    styles.supplierInput,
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
                  onChangeText={(v) => setNewProductRetailPrice(v.replace(/[^0-9.]/g, ''))}
                />
              </View>
            </View>

            {/* Wholesale Price & Opening Stock Row */}
            <View style={{ flexDirection: isMobile ? 'column' : 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  Wholesale Price (₹)
                </Text>
                <TextInput
                  style={[
                    styles.supplierInput,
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

              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.text, fontSize: 13, fontWeight: '600', marginBottom: 6 }}>
                  Opening Stock Qty
                </Text>
                <TextInput
                  style={[
                    styles.supplierInput,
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
                    styles.supplierInput,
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
    height: 32,
    paddingHorizontal: 8,
    fontSize: 12,
  },
  summarySection: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  notesInput: {
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    height: 90,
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
  quickSupplierModal: {
    overflow: 'hidden',
  },
  supplierInput: {
    borderWidth: 1,
    borderRadius: 6,
    height: 42,
    paddingHorizontal: 12,
    fontSize: 14,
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
});
