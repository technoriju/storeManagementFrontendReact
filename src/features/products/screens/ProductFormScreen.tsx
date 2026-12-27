import React, { useState, useEffect, useMemo } from 'react';
import { View, StyleSheet, Text, ScrollView, TouchableOpacity, Platform, Alert } from 'react-native';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { useProductStore } from '../store/productStore';
import { ProductScreenType } from '../ProductsModule';

import { Product } from '../types';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { FormErrorBanner } from '../../../shared/components/feedback/FormErrorBanner';
import { formatApiErrorMessage } from '../../../shared/utils/errorUtils';
import { AddCategoryModal } from '../components/AddCategoryModal';
import { AddBrandModal } from '../components/AddBrandModal';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import {
  Info,
  ChevronDown,
  Plus,
  LayoutGrid,
  ArrowLeft,
  Tag,
  Layers,
  Calculator,
} from 'lucide-react-native';
import { apiClient } from '../../../core/api/api-client';
import { API_ENDPOINTS } from '../../../core/api/api-urls';
import { productRepository } from '../../../core/repositories/ProductRepository';
import { categoryRepository } from '../../../core/repositories/CategoryRepository';
import { brandRepository } from '../../../core/repositories/BrandRepository';
import { subCategoryRepository } from '../../../core/repositories/SubCategoryRepository';
import { unitRepository } from '../../../core/repositories/UnitRepository';
import { subUnitRepository } from '../../../core/repositories/SubUnitRepository';

import { useInvoiceSettingsStore } from '../../settings/store/invoiceSettings.store';
import { useTaxRates } from '../../settings/api/useMasters';
import { isHsn } from '../../settings/screens/GstSettingsScreen';

interface Props {
  productId?: string | number | null;
  onNavigate: (screen: ProductScreenType, productId?: string | number) => void;
}

const ORANGE = '#FF9F43';
const BORDER = '#EBEBEB';
const TEXT_MAIN = '#333333';
const TEXT_MUTED = '#888888';

const Card = ({ title, icon, children }: any) => {
  const { isMobile } = useResponsive();
  return (
    <View style={styles.card}>
      <View style={[styles.cardHeader, isMobile && styles.cardHeaderMobile]}>
        <View style={styles.cardTitleRow}>
          {icon}
          <Text style={styles.cardTitle}>{title}</Text>
        </View>
        <ChevronDown size={20} color={TEXT_MUTED} />
      </View>
      <View style={[styles.cardBody, isMobile && styles.cardBodyMobile]}>
        {children}
      </View>
    </View>
  );
};

const FormGroup = ({ label, children, actionRight, width }: any) => (
  <View style={[styles.formGroup, width ? { width } : null]}>
    <View style={styles.labelRow}>
      <Text style={styles.label}>
        {label} 
      </Text>
      {actionRight}
    </View>
    {children}
  </View>
);

const EditorField = ({ value, onChangeText }: { value?: string; onChangeText?: (text: string) => void }) => (
  <View style={styles.editorContainer}>
    <ScrollView 
      horizontal 
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.editorToolbar}
    >
      <Text style={styles.toolbarText}>Normal</Text>
      <ChevronDown size={14} color={TEXT_MAIN} style={{marginRight: 16}} />
      <Text style={styles.toolbarIcon}>B</Text>
      <Text style={[styles.toolbarIcon, {fontStyle: 'italic'}]}>I</Text>
      <Text style={[styles.toolbarIcon, {textDecorationLine: 'underline'}]}>U</Text>
      <Text style={styles.toolbarIcon}>🔗</Text>
      <Text style={styles.toolbarIcon}>≣</Text>
      <Text style={styles.toolbarIcon}>≡</Text>
      <Text style={styles.toolbarIcon}>Tx</Text>
    </ScrollView>
    <AppInput 
      style={styles.editorInput} 
      multiline={true} 
      containerStyle={{ marginBottom: 0 }} 
      value={value}
      onChangeText={onChangeText}
      placeholder="Type product description..."
    />
  </View>
);

const dedupeOptions = <T extends { label: string; value: string }>(list: T[]): T[] => {
  const seen = new Set<string>();
  return list.filter(item => {
    if (!item || item.value === undefined || item.value === null) return false;
    const str = String(item.value);
    if (seen.has(str)) return false;
    seen.add(str);
    return true;
  });
};

export const ProductFormScreen: React.FC<Props> = ({ productId, onNavigate }) => {
  const { isMobile, isTablet } = useResponsive();
  const col2 = isMobile ? '100%' : '50%';
  const col3 = isMobile ? '100%' : (isTablet ? '50%' : '33.33%');
  const { products, addProduct, updateProduct, fetchProducts } = useProductStore();

  // Basic Information
  const [productName, setProductName] = useState('');
  const [sku, setSku] = useState('');
  const [itemBarcode, setItemBarcode] = useState('');
  const [description, setDescription] = useState('');

  // Dropdown lists - initialized with store memory for instant rendering without flash
  const [categories, setCategories] = useState<{label: string, value: string}[]>(() => {
    const storeCats = useProductStore.getState().categories || [];
    if (storeCats.length > 0) {
      return dedupeOptions(storeCats.filter((c: any) => c && c.name).map((c: any) => ({
        label: c.name,
        value: String(c.id ?? (c as any).backendId)
      })));
    }
    return [];
  });
  const [subCategories, setSubCategories] = useState<{label: string, value: string}[]>([]);
  const [brands, setBrands] = useState<{label: string, value: string}[]>(() => {
    const storeBrands = useProductStore.getState().brands || [];
    if (storeBrands.length > 0) {
      return dedupeOptions(storeBrands.filter((b: any) => b && (b.name || (b as any).brandName || (b as any).title)).map((b: any) => ({
        label: b.name || (b as any).brandName || (b as any).title,
        value: String(b.id ?? (b as any).backendId)
      })));
    }
    return [];
  });
  const [units, setUnits] = useState<{label: string, value: string}[]>(() => {
    const storeUnits = useProductStore.getState().units || [];
    if (storeUnits.length > 0) {
      return dedupeOptions(storeUnits.filter((u: any) => u && (u.name || (u as any).shortName)).map((u: any) => ({
        label: u.name || (u as any).shortName,
        value: String(u.id ?? (u as any).backendId)
      })));
    }
    return [];
  });
  const [subUnitsList, setSubUnitsList] = useState<{label: string, value: string; multiplier?: number}[]>([]);
  const [rawSubUnits, setRawSubUnits] = useState<any[]>([]);

  // Selected values
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedSubCategory, setSelectedSubCategory] = useState<string>('');
  const [selectedBrand, setSelectedBrand] = useState<string>('');

  const categoriesRef = React.useRef(categories);
  categoriesRef.current = categories;

  const selectedSubCategoryRef = React.useRef(selectedSubCategory);
  selectedSubCategoryRef.current = selectedSubCategory;

  const selectedSubUnitRef = React.useRef<string>('');

  // PRICING (1. Purchase Price, Wholesale Price, Retail Price)
  const [purchasePrice, setPurchasePrice] = useState('');
  const [wholesalePrice, setWholesalePrice] = useState('');
  const [retailPrice, setRetailPrice] = useState('');

  // UNITS & SUB UNITS (Must be after sales related price!)
  const [selectedUnit, setSelectedUnit] = useState<string>('');
  // Name of the product's unit when it is missing from the unit list (e.g. the unit was deleted)
  const [currentUnitLabel, setCurrentUnitLabel] = useState<string>('');
  // The same for its category
  const [currentCategoryLabel, setCurrentCategoryLabel] = useState<string>('');
  const [selectedSubUnit, setSelectedSubUnit] = useState<string>('');
  selectedSubUnitRef.current = selectedSubUnit;

  const [conversionRate, setConversionRate] = useState<string>('1');

  // Stock & Inventory
  const [quantity, setQuantity] = useState('0');
  const [quantityAlert, setQuantityAlert] = useState('5');
  // A new product starts with the choices of Settings > GST
  const gstDefaults = useInvoiceSettingsStore((s) => s.gst);
  const { rows: taxRates } = useTaxRates();
  const [taxType, setTaxType] = useState(productId || gstDefaults.pricesIncludeGst ? 'Inclusive' : 'Exclusive');
  const [tax, setTax] = useState(productId ? '0' : String(Number(gstDefaults.defaultRate) || 0));
  const [hsn, setHsn] = useState(productId ? '' : gstDefaults.defaultHsn);
  const rateOptions = [...new Set([0, Number(tax) || 0, ...taxRates.filter((r) => r.status === 'ACTIVE').map((r) => Number(r.rate))])]
    .sort((a, b) => a - b)
    .map((rate) => ({ label: rate ? `${rate}%` : 'No GST (0%)', value: String(rate) }));

  const [isCategoryModalVisible, setCategoryModalVisible] = useState(false);
  const [isBrandModalVisible, setBrandModalVisible] = useState(false);
  const [isUnitModalVisible, setUnitModalVisible] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const scrollViewRef = React.useRef<any>(null);

  const hasPopulatedRef = React.useRef<string | number | null>(null);

  // Load existing product if editing
  useEffect(() => {
    if (!productId) {
      hasPopulatedRef.current = null;
      return;
    }
    if (hasPopulatedRef.current === productId) return;

    const populateForm = (prod: any) => {
      setProductName(prod.name || '');
      setSku(prod.sku || prod.productCode || '');
      setPurchasePrice(
        prod.purchasePrice !== undefined && prod.purchasePrice !== null ? String(prod.purchasePrice) :
        (prod.cost !== undefined && prod.cost !== null ? String(prod.cost) : '')
      );
      setWholesalePrice(
        prod.wholesalePrice !== undefined && prod.wholesalePrice !== null ? String(prod.wholesalePrice) : ''
      );
      setRetailPrice(
        prod.retailPrice !== undefined && prod.retailPrice !== null ? String(prod.retailPrice) :
        (prod.price !== undefined && prod.price !== null ? String(prod.price) : '')
      );
      setSelectedCategory(prod.categoryId ? String(prod.categoryId) : '');
      setCurrentCategoryLabel(prod.categoryName || prod.category?.name || '');
      setSelectedSubCategory(
        prod.subCategoryId ? String(prod.subCategoryId) : 
        (prod.sub_category_id ? String(prod.sub_category_id) : '')
      );
      const brandVal = prod.brandId ? String(prod.brandId) : (prod.brand_id ? String(prod.brand_id) : (prod.brand?.id ? String(prod.brand?.id) : ''));
      setSelectedBrand(brandVal);
      const bName = prod.brandName || prod.brand?.name;
      if (brandVal && bName) {
        setBrands(prev => {
          if (!prev.some(b => String(b.value) === String(brandVal))) {
            return dedupeOptions([{ label: bName, value: String(brandVal) }, ...prev]);
          }
          return prev;
        });
      }
      
      const unitVal = prod.unitId || prod.baseUnitId || prod.unit_id || prod.base_unit_id;
      setSelectedUnit(unitVal ? String(unitVal) : '');
      setCurrentUnitLabel(prod.baseUnit?.name || prod.baseUnitName || '');
      
      const subUnitVal = prod.subUnitId || prod.subunitId || prod.sub_unit_id;
      setSelectedSubUnit(subUnitVal ? String(subUnitVal) : '');
      
      setConversionRate(prod.conversionRate ? String(prod.conversionRate) : '1');
      setQuantity(
        prod.stockQuantity !== undefined && prod.stockQuantity !== null ? String(prod.stockQuantity) :
        (prod.openingStock !== undefined && prod.openingStock !== null ? String(prod.openingStock) : '0')
      );
      setQuantityAlert(
        prod.lowStockThreshold !== undefined && prod.lowStockThreshold !== null ? String(prod.lowStockThreshold) :
        (prod.lowStockLevel !== undefined && prod.lowStockLevel !== null ? String(prod.lowStockLevel) : '5')
      );
      setItemBarcode(prod.barcode || prod.itemBarcode || '');
      setDescription(prod.description || '');

      setTaxType(prod.isPriceInclusive ? 'Inclusive' : 'Exclusive');
      setTax(String(Number(prod.gst) || 0));
      setHsn(prod.hsn || prod.hsnCode || '');
      hasPopulatedRef.current = productId;
    };

    const found = products.find(p => String(p.id) === String(productId) || (p as any)._id === productId);
    if (found) {
      populateForm(found);
    } else {
      const fetchById = async () => {
        try {
          const res = await apiClient.get(API_ENDPOINTS.PRODUCTS.BY_ID(productId));
          const prodData = res.data?.data || res.data;
          if (prodData) {
            populateForm(prodData);
            return;
          }
        } catch {}

        try {
          const localProd = await productRepository.getById(Number(productId));
          if (localProd) {
            populateForm(localProd);
          }
        } catch {}
      };
      fetchById();
    }
  }, [productId, products]);

  // Fetch initial dropdown data
  useEffect(() => {
    let isMounted = true;

    const extractList = (raw: any): any[] => {
      if (Array.isArray(raw)) return raw;
      if (!raw || typeof raw !== 'object') return [];
      if (Array.isArray(raw.data)) return raw.data;
      if (Array.isArray(raw.items)) return raw.items;
      if (Array.isArray(raw.results)) return raw.results;
      if (Array.isArray(raw.brands)) return raw.brands;
      if (Array.isArray(raw.categories)) return raw.categories;
      if (Array.isArray(raw.units)) return raw.units;
      for (const v of Object.values(raw)) {
        if (Array.isArray(v)) return v;
      }
      return [];
    };

    const loadDropdownData = async () => {
      // 1. Instant local read from SQLite repositories (Fast offline-first load)
      try {
        const [localCats, localBrands, localUnits] = await Promise.all([
          categoryRepository.getAll().catch(() => []),
          brandRepository.getAll().catch(() => []),
          unitRepository.getAll().catch(() => []),
        ]);

        if (isMounted) {
          if (localCats && localCats.length > 0) {
            setCategories(dedupeOptions(localCats.filter((c: any) => c && c.name).map((c: any) => ({
              label: c.name,
              value: String(c.id ?? c.backendId)
            }))));
          }
          if (localBrands && localBrands.length > 0) {
            setBrands(dedupeOptions(localBrands.filter((b: any) => b && b.name).map((b: any) => ({
              label: b.name,
              value: String(b.id ?? b.backendId)
            }))));
          }
          if (localUnits && localUnits.length > 0) {
            setUnits(dedupeOptions(localUnits.filter((u: any) => u && (u.name || u.shortName)).map((u: any) => ({
              label: u.name || u.shortName,
              value: String(u.id ?? u.backendId)
            }))));
          }
        }
      } catch (localErr) {
        console.warn('Error loading local dropdown data:', localErr);
      }

      // 2. Non-blocking background network fetch & sync
      try {
        const [catRes, brandRes, unitRes] = await Promise.allSettled([
          apiClient.get(API_ENDPOINTS.CATEGORIES.BASE),
          apiClient.get(API_ENDPOINTS.BRANDS.BASE),
          apiClient.get(API_ENDPOINTS.UNITS.BASE)
        ]);

        if (!isMounted) return;

        // Categories
        const catItems = catRes.status === 'fulfilled' ? extractList(catRes.value.data) : [];
        if (catItems.length > 0) {
          const apiCats = catItems
            .filter((c: any) => c && c.name)
            .map((c: any) => ({ label: c.name, value: String(c.id ?? c.backendId) }));
          if (apiCats.length > 0) {
            // The first of two with the same id stays: the names of the server win
            setCategories(prev => dedupeOptions([...apiCats, ...prev]));
          }
        }

        // Brands
        const brandItems = brandRes.status === 'fulfilled' ? extractList(brandRes.value.data) : [];
        if (brandItems.length > 0) {
          const apiBrands = brandItems
            .filter((b: any) => b && (b.name || b.brandName || b.title))
            .map((b: any) => ({ label: b.name || b.brandName || b.title, value: String(b.id ?? b.backendId) }));
          if (apiBrands.length > 0) {
            setBrands(prev => dedupeOptions([...apiBrands, ...prev]));
          }
        }

        // Units
        const unitItems = unitRes.status === 'fulfilled' ? extractList(unitRes.value.data) : [];
        if (unitItems.length > 0) {
          const apiUnits = unitItems
            .filter((u: any) => u && (u.name || u.shortName))
            .map((u: any) => ({ label: u.name || u.shortName, value: String(u.id ?? u.backendId) }));
          if (apiUnits.length > 0) {
            setUnits(prev => dedupeOptions([...apiUnits, ...prev]));
          }
        }
      } catch {
        // Silently catch background network errors
      }
    };

    loadDropdownData();

    return () => {
      isMounted = false;
    };
  }, []);

  // Handle category change
  const handleSelectCategory = (val: string) => {
    setSelectedCategory(val);
    setSelectedSubCategory('');
  };

  // Fetch subcategories when category changes
  useEffect(() => {
    if (!selectedCategory) {
      setSubCategories([]);
      return;
    }

    let isCurrent = true;

    const fetchSub = async () => {
      let allSubs: any[] = [];
      try {
        allSubs = await subCategoryRepository.getAll();
      } catch {}

      // Determine selected category label for name-based matching
      const currentCat = categoriesRef.current.find(c => String(c.value) === String(selectedCategory));
      const currentCatName = (currentCat?.label || '').trim().toLowerCase();

      const filterSubCats = (subsList: any[]) => {
        const matched = subsList.filter((item: any) => {
          const itemCatId = item.categoryId ?? item.category_id ?? item.parentId ?? item.parent_id ?? 
            (typeof item.category === 'object' && item.category !== null ? (item.category.id ?? item.category._id) : undefined);

          if (itemCatId !== undefined && itemCatId !== null && String(itemCatId).trim() !== '') {
            return String(itemCatId).trim() === String(selectedCategory).trim();
          }

          if (currentCatName) {
            const itemCatName = (
              typeof item.category === 'string' ? item.category :
              (typeof item.category === 'object' && item.category?.name ? item.category.name :
              item.categoryName || item.category_name || '')
            ).trim().toLowerCase();

            return itemCatName === currentCatName;
          }

          return false;
        });

        const subCategoryOptions = matched.map((c: any) => ({
          label: c.name || c.subCategory || c.sub_category_name || c.title || 'Unnamed SubCategory',
          value: String(c.id || c.backendId || c.subcategoryId || '')
        }));

        const curSubVal = selectedSubCategoryRef.current;
        if (curSubVal && !subCategoryOptions.some(opt => String(opt.value) === String(curSubVal))) {
          const found = subsList.find((c: any) => String(c.id) === String(curSubVal) || String(c.backendId) === String(curSubVal));
          if (found) {
            subCategoryOptions.unshift({
              label: found.name || 'SubCategory',
              value: String(found.id || found.backendId)
            });
          }
        }

        return dedupeOptions(subCategoryOptions);
      };

      // Set immediately from local data, also when this category has none
      if (isCurrent) {
        setSubCategories(filterSubCats(allSubs));
      }

      // Background network fetch
      try {
        const res = await apiClient.get(`${API_ENDPOINTS.SUBCATEGORIES.BASE}?category_id=${selectedCategory}&categoryId=${selectedCategory}`);
        const parsed = res.data?.data || res.data?.subcategories || res.data || [];
        if (Array.isArray(parsed) && parsed.length > 0 && isCurrent) {
          setSubCategories(filterSubCats(parsed));
        }
      } catch {
        // Offline: the local list stays
      }
    };

    fetchSub();

    return () => {
      isCurrent = false;
    };
  }, [selectedCategory]);

  // Fetch sub-units when base unit changes
  useEffect(() => {
    if (!selectedUnit) {
      setSubUnitsList([]);
      setRawSubUnits([]);
      return;
    }

    let isCurrent = true;

    const fetchSubUnits = async () => {
      let subs: any[] = [];
      try {
        const localSubs = await subUnitRepository.getAll();
        const filtered = localSubs.filter((u: any) => 
          String(u.parentUnitId) === String(selectedUnit) || 
          String(u.backendId) === String(selectedUnit)
        );
        subs = filtered.length > 0 ? filtered : localSubs;
      } catch {}

      const applySubs = (rawList: any[]) => {
        setRawSubUnits(rawList);
        const subOptions = rawList.map((u: any) => ({ 
          label: u.name, 
          value: u.id?.toString(),
          multiplier: u.multiplier || 1
        }));

        const curSubUnit = selectedSubUnitRef.current;
        if (curSubUnit && !subOptions.some(opt => String(opt.value) === String(curSubUnit))) {
          const foundSub = rawList.find((u: any) => String(u.id) === String(curSubUnit));
          if (foundSub) {
            subOptions.unshift({
              label: foundSub.name,
              value: String(foundSub.id),
              multiplier: foundSub.multiplier || 1
            });
          }
        }

        setSubUnitsList(dedupeOptions(subOptions));
      };

      if (subs.length > 0 && isCurrent) {
        applySubs(subs);
      }

      // Background API fetch
      try {
        const res = await apiClient.get(`${API_ENDPOINTS.SUBUNITS.BASE}?unit_id=${selectedUnit}`);
        const apiSubs = res.data?.data || res.data || [];
        if (Array.isArray(apiSubs) && apiSubs.length > 0 && isCurrent) {
          applySubs(apiSubs);
        }
      } catch {}
    };

    fetchSubUnits();

    return () => {
      isCurrent = false;
    };
  }, [selectedUnit]);

  // Handle SKU Generation
  const handleGenerateSku = () => {
    const randomCode = Math.floor(100000 + Math.random() * 900000);
    setSku(`SKU-${randomCode}`);
  };

  // Handle Barcode Generation
  const handleGenerateBarcode = () => {
    const randomCode = Math.floor(100000000000 + Math.random() * 900000000000);
    setItemBarcode(`${randomCode}`);
  };

  // When choosing sub-unit, automatically retrieve multiplier & calculate price
  const handleSelectSubUnit = (val: string) => {
    setSelectedSubUnit(val);
    if (!val) {
      setConversionRate('1');
      return;
    }
    const sub = rawSubUnits.find(u => String(u.id) === String(val) || String(u.backendId) === String(val));
    if (sub && sub.multiplier && sub.multiplier > 0) {
      setConversionRate(String(sub.multiplier));
    } else if (!conversionRate || conversionRate === '1') {
      setConversionRate('1');
    }
  };

  // The product's unit is not in the list (deleted unit): keep showing its name, not its id
  const unitSelectOptions = useMemo(() => {
    if (!selectedUnit || units.some(u => String(u.value) === String(selectedUnit))) return units;
    return [{ label: currentUnitLabel || `Unit #${selectedUnit}`, value: String(selectedUnit) }, ...units];
  }, [units, selectedUnit, currentUnitLabel]);

  const categorySelectOptions = useMemo(() => {
    if (!selectedCategory || categories.some(c => String(c.value) === String(selectedCategory))) return categories;
    return [{ label: currentCategoryLabel || `Category #${selectedCategory}`, value: String(selectedCategory) }, ...categories];
  }, [categories, selectedCategory, currentCategoryLabel]);

  // Store products (loaded from SQLite) carry no unit name: ask the server, which returns the unit even when deleted
  const unitMissing = Boolean(productId && selectedUnit && !currentUnitLabel && !units.some(u => String(u.value) === String(selectedUnit)));
  useEffect(() => {
    if (!unitMissing || !productId) return;
    let active = true;
    apiClient
      .get(API_ENDPOINTS.PRODUCTS.BY_ID(productId))
      .then((res) => {
        const name = (res.data?.data || res.data)?.baseUnit?.name;
        if (active && name) setCurrentUnitLabel(name);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [unitMissing, productId]);

  // Calculations for auto-displaying sub-unit price
  const selectedUnitObj = unitSelectOptions.find(u => String(u.value) === String(selectedUnit));
  const selectedSubUnitObj = rawSubUnits.find(u => String(u.id) === String(selectedSubUnit) || String(u.backendId) === String(selectedSubUnit));
  const baseUnitName = selectedUnitObj?.label || 'Base Unit';
  const subUnitName = selectedSubUnitObj?.name || subUnitsList.find(s => String(s.value) === String(selectedSubUnit))?.label || 'Sub Unit';

  const rateNumber = parseFloat(conversionRate) > 0 ? parseFloat(conversionRate) : 1;
  const pPriceNum = parseFloat(purchasePrice) || 0;
  const wPriceNum = parseFloat(wholesalePrice) || 0;
  const rPriceNum = parseFloat(retailPrice) || 0;

  // Sub Unit Prices (Auto-calculated)
  const autoSubPurchasePrice = rateNumber > 0 ? (pPriceNum / rateNumber).toFixed(2) : '0.00';
  const autoSubWholesalePrice = rateNumber > 0 ? (wPriceNum / rateNumber).toFixed(2) : '0.00';
  const autoSubRetailPrice = rateNumber > 0 ? (rPriceNum / rateNumber).toFixed(2) : '0.00';

  // Save product
  const handleSaveProduct = async () => {
    if (!productName.trim()) {
      setFormError('Please enter product name');
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    if (!sku.trim()) {
      setFormError('Please enter or generate SKU');
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    if (!retailPrice && !purchasePrice) {
      setFormError('Please enter Retail Price or Purchase Price');
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    const badNumber = [
      ['Purchase Price', purchasePrice],
      ['Wholesale Price', wholesalePrice],
      ['Retail Price', retailPrice],
      ['Opening Stock', productId ? '' : quantity],
      ['Quantity Alert', quantityAlert],
      ['Conversion', conversionRate],
    ].find(([, value]) => value.trim() && !(Number(value) >= 0));
    if (badNumber) {
      setFormError(`${badNumber[0]} must be a number and cannot be negative`);
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    if (!selectedUnit) {
      setFormError(
        units.length === 0
          ? 'There is no unit yet. Add one with "Add New" next to Base Unit, for example Piece or Kg'
          : 'Please choose the Base Unit',
      );
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    if (hsn.trim() && !isHsn(hsn.trim())) {
      setFormError('An HSN code has 4, 6 or 8 digits');
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      const pPrice = parseFloat(purchasePrice) || 0;
      const wPrice = parseFloat(wholesalePrice) || 0;
      const rPrice = parseFloat(retailPrice) || 0;
      const cRate = parseFloat(conversionRate) || 1;

      const selectedCatObj = categorySelectOptions.find(c => String(c.value) === String(selectedCategory));
      const selectedBrandObj = brands.find(b => String(b.value) === String(selectedBrand));
      const stockQty = parseFloat(quantity) || 0;

      const now = new Date().toISOString();
      const existingProduct = productId ? products.find((p) => String(p.id) === String(productId)) : null;

      const productData: Product = {
        id: productId ? (isNaN(Number(productId)) ? Math.floor(Math.random() * -1000000000) : Number(productId)) : Math.floor(Math.random() * -1000000000),
        name: productName.trim(),
        productCode: sku.trim(),
        sku: sku.trim(),
        barcode: itemBarcode.trim() || undefined,
        description: description.trim() || undefined,
        price: rPrice || pPrice,
        cost: pPrice,
        purchasePrice: pPrice,
        wholesalePrice: wPrice,
        retailPrice: rPrice,
        categoryId: selectedCategory || undefined,
        subCategoryId: selectedSubCategory || undefined,
        brandId: selectedBrand || undefined,
        categoryName: selectedCatObj?.label,
        brandName: selectedBrandObj?.label,
        category: selectedCatObj ? { id: Number(selectedCatObj.value), name: selectedCatObj.label } : undefined,
        brand: selectedBrandObj ? { id: Number(selectedBrandObj.value), name: selectedBrandObj.label } : undefined,
        unitId: selectedUnit || undefined,
        baseUnitId: Number(selectedUnit),
        baseUnitName: unitSelectOptions.find(u => String(u.value) === String(selectedUnit))?.label,
        subUnitName: subUnitsList.find(u => String(u.value) === String(selectedSubUnit))?.label,
        subUnitId: selectedSubUnit || undefined,
        subunitId: selectedSubUnit ? Number(selectedSubUnit) : undefined,
        conversionRate: cRate,
        openingStock: stockQty,
        stockQuantity: stockQty,
        lowStockThreshold: quantityAlert.trim() === '' ? 5 : parseFloat(quantityAlert) || 0,
        gst: parseFloat(tax) || 0,
        hsn: hsn.trim(),
        isPriceInclusive: taxType === 'Inclusive',
        createdAt: existingProduct?.createdAt || now,
        updatedAt: now,
        syncStatus: 'pending'
      };

      const saved = productId
        ? await productRepository.updateDirect(Number(productId), productData as any)
        : await productRepository.createDirect(productData as any);
      if (productId) updateProduct(saved as any);
      else addProduct(saved as any);

      fetchProducts(true).catch(() => {});

      if (saved.syncStatus === 'synced') {
        Alert.alert('Success', `Product ${productId ? 'updated' : 'added'} successfully!`);
      } else {
        Alert.alert('Saved on this device', 'The product is not on the server yet. It is sent by itself, see Sync Queue.');
      }
      onNavigate('list');
    } catch (error: any) {
      const msg = formatApiErrorMessage(error, 'Failed to save product');
      setFormError(msg);
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={styles.container} nativeID="product-form">
      <ScrollView 
        ref={scrollViewRef}
        style={styles.scrollArea} 
        contentContainerStyle={[styles.scrollContent, isMobile && styles.scrollContentMobile]}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled={true}
        keyboardDismissMode="on-drag"
      >
        
        {/* Back Button */}
        <TouchableOpacity style={styles.backButton} onPress={() => onNavigate('list')}>
          <ArrowLeft size={20} color={TEXT_MAIN} />
          <Text style={styles.backButtonText}>Back to Product List</Text>
        </TouchableOpacity>

        <FormErrorBanner message={formError} style={{ marginBottom: 16 }} />

        {/* 1. PRODUCT INFORMATION CARD */}
        <Card title="Product Information" icon={<Info size={18} color={ORANGE} />}>
          <View style={styles.grid2}>
            <FormGroup width={col2} label="Product Name *">
              <AppInput 
                placeholder="e.g. Basmati Rice" 
                value={productName}
                onChangeText={setProductName}
                containerStyle={{ marginBottom: 0 }} 
              />
            </FormGroup>

            <FormGroup width={col2} label="SKU *">
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <AppInput 
                    placeholder="e.g. SKU-12345" 
                    value={sku}
                    onChangeText={setSku}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </View>
                <AppButton 
                  title="Generate" 
                  onPress={handleGenerateSku}
                  style={{ borderRadius: 6, height: 40 }} 
                />
              </View>
            </FormGroup>

            <FormGroup 
              width={col2}
              label="Category" 
              actionRight={
                <TouchableOpacity style={{flexDirection: 'row', alignItems: 'center'}} onPress={() => setCategoryModalVisible(true)}>
                  <Plus size={14} color={ORANGE} />
                  <Text style={{color: ORANGE, fontSize: 13, marginLeft: 4}}>Add New</Text>
                </TouchableOpacity>
              }
            >
              <AppSelect 
                options={categorySelectOptions} 
                placeholder={categorySelectOptions.length > 0 ? "Select Category" : "No category yet, use Add New"} 
                containerStyle={{ marginBottom: 0 }} 
                value={selectedCategory}
                onSelect={handleSelectCategory}
                searchable
                clearable
              />
            </FormGroup>

            {Boolean(selectedCategory) && (
              <FormGroup width={col2} label="Sub Category">
                <AppSelect 
                  options={subCategories} 
                  placeholder={subCategories.length > 0 ? "Select Subcategory" : "No Subcategory Found"} 
                  containerStyle={{ marginBottom: 0 }} 
                  value={selectedSubCategory}
                  onSelect={setSelectedSubCategory}
                  searchable
                  clearable
                />
              </FormGroup>
            )}

            <FormGroup 
              width={col2} 
              label="Brand"
              actionRight={
                <TouchableOpacity style={{flexDirection: 'row', alignItems: 'center'}} onPress={() => setBrandModalVisible(true)}>
                  <Plus size={14} color={ORANGE} />
                  <Text style={{color: ORANGE, fontSize: 13, marginLeft: 4}}>Add New</Text>
                </TouchableOpacity>
              }
            >
              <AppSelect 
                options={brands} 
                placeholder="Select Brand" 
                containerStyle={{ marginBottom: 0 }} 
                value={selectedBrand}
                onSelect={setSelectedBrand}
                searchable
                clearable
              />
            </FormGroup>

            <FormGroup width={col2} label="Item Barcode">
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <AppInput 
                    placeholder="Scan or enter barcode" 
                    value={itemBarcode}
                    onChangeText={setItemBarcode}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </View>
                <AppButton 
                  title="Generate" 
                  onPress={handleGenerateBarcode}
                  style={{ borderRadius: 6, height: 40 }} 
                />
              </View>
            </FormGroup>
          </View>

          <FormGroup label="Description">
            <EditorField value={description} onChangeText={setDescription} />
            <Text style={styles.hintText}>Maximum 60 Words</Text>
          </FormGroup>
        </Card>

        {/* 2. PRICING, UNITS & STOCKS CARD */}
        <Card title="Pricing & Stocks" icon={<LayoutGrid size={18} color={ORANGE} />}>
            <View>
              {/* SECTION: 1. PURCHASE PRICE, WHOLESALE PRICE, RETAIL PRICE */}
              <View style={styles.sectionHeaderRow}>
                <Tag size={16} color={ORANGE} />
                <Text style={styles.sectionHeaderText}>Price Settings</Text>
              </View>

              <View style={styles.grid3}>
                <FormGroup width={col3} label="Purchase Price (₹) *">
                  <AppInput 
                    placeholder="₹ 0.00" 
                    keyboardType="numeric"
                    value={purchasePrice}
                    onChangeText={setPurchasePrice}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </FormGroup>

                <FormGroup width={col3} label="Wholesale Price (Sales) (₹) *">
                  <AppInput 
                    placeholder="₹ 0.00" 
                    keyboardType="numeric"
                    value={wholesalePrice}
                    onChangeText={setWholesalePrice}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </FormGroup>

                <FormGroup width={col3} label="Retail Price (Sales) (₹) *">
                  <AppInput 
                    placeholder="₹ 0.00" 
                    keyboardType="numeric"
                    value={retailPrice}
                    onChangeText={setRetailPrice}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </FormGroup>
              </View>

              {/* SECTION: 2. UNIT MUST BE AFTER SALES RELATED PRICE */}
              <View style={[styles.sectionHeaderRow, { marginTop: 16 }]}>
                <Layers size={16} color={ORANGE} />
                <Text style={styles.sectionHeaderText}>Units & Sub Units</Text>
              </View>

              <View style={styles.grid3}>
                <FormGroup
                  width={col3}
                  label="Base Unit *"
                  actionRight={
                    <TouchableOpacity style={{flexDirection: 'row', alignItems: 'center'}} onPress={() => setUnitModalVisible(true)}>
                      <Plus size={14} color={ORANGE} />
                      <Text style={{color: ORANGE, fontSize: 13, marginLeft: 4}}>Add New</Text>
                    </TouchableOpacity>
                  }
                >
                  <AppSelect 
                    options={unitSelectOptions} 
                    placeholder={unitSelectOptions.length > 0 ? "Select Base Unit" : "No unit yet, use Add New"} 
                    containerStyle={{ marginBottom: 0 }} 
                    value={selectedUnit}
                    onSelect={setSelectedUnit}
                    searchable
                  />
                </FormGroup>

                <FormGroup width={col3} label="Sub Unit">
                  <AppSelect 
                    options={subUnitsList} 
                    placeholder={selectedUnit ? "Select Sub Unit" : "Select Base Unit First"} 
                    containerStyle={{ marginBottom: 0 }} 
                    value={selectedSubUnit}
                    onSelect={handleSelectSubUnit}
                    searchable
                    clearable
                  />
                </FormGroup>

                <FormGroup width={col3} label={`Conversion (1 ${baseUnitName} = ? ${subUnitName})`}>
                  <AppInput 
                    placeholder="e.g. 10" 
                    keyboardType="numeric"
                    value={conversionRate}
                    onChangeText={setConversionRate}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </FormGroup>
              </View>

              {/* 3. WHEN CHOOSE SUB UNIT THEN AUTOMATICALLY SHOW PRICE */}
              {selectedSubUnit ? (
                <View style={[styles.subUnitPriceCard, isMobile && styles.subUnitPriceCardMobile]}>
                  <View style={styles.subUnitPriceHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Calculator size={16} color="#0D9488" />
                      <Text style={styles.subUnitPriceTitle}>
                        Automatically Calculated Sub Unit Prices ({subUnitName})
                      </Text>
                    </View>
                    <View style={styles.conversionBadge}>
                      <Text style={styles.conversionBadgeText}>
                        1 {baseUnitName} = {rateNumber} {subUnitName}
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.subUnitPriceGrid, isMobile && styles.subUnitPriceGridMobile]}>
                    <View style={[styles.priceStatBox, isMobile && styles.priceStatBoxMobile]}>
                      <Text style={styles.priceStatLabel}>Sub Unit Purchase Price</Text>
                      <Text style={styles.priceStatValue}>₹{autoSubPurchasePrice}</Text>
                      <Text style={styles.priceStatFormula}>(₹{purchasePrice || '0'} / {rateNumber})</Text>
                    </View>

                    <View style={[styles.priceStatBox, styles.priceStatBoxWholesale, isMobile && styles.priceStatBoxMobile]}>
                      <Text style={styles.priceStatLabel}>Sub Unit Wholesale Price</Text>
                      <Text style={[styles.priceStatValue, { color: '#0369A1' }]}>₹{autoSubWholesalePrice}</Text>
                      <Text style={styles.priceStatFormula}>(₹{wholesalePrice || '0'} / {rateNumber})</Text>
                    </View>

                    <View style={[styles.priceStatBox, styles.priceStatBoxRetail, isMobile && styles.priceStatBoxMobile]}>
                      <Text style={styles.priceStatLabel}>Sub Unit Retail Price</Text>
                      <Text style={[styles.priceStatValue, { color: '#15803D' }]}>₹{autoSubRetailPrice}</Text>
                      <Text style={styles.priceStatFormula}>(₹{retailPrice || '0'} / {rateNumber})</Text>
                    </View>
                  </View>
                </View>
              ) : null}

              {/* INVENTORY & TAXES */}
              <View style={[styles.sectionHeaderRow, { marginTop: 16 }]}>
                <Layers size={16} color={ORANGE} />
                <Text style={styles.sectionHeaderText}>Stock & Taxes</Text>
              </View>

              <View style={styles.grid3}>
                <FormGroup width={col3} label={productId ? 'Current Stock (change it in Stock Adjustment)' : 'Quantity / Opening Stock'}>
                  <AppInput 
                    placeholder="0" 
                    editable={!productId}
                    keyboardType="decimal-pad"
                    value={quantity}
                    onChangeText={setQuantity}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </FormGroup>

                <FormGroup width={col3} label="Quantity Alert">
                  <AppInput 
                    placeholder="5" 
                    keyboardType="decimal-pad"
                    value={quantityAlert}
                    onChangeText={setQuantityAlert}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </FormGroup>

                <FormGroup width={col3} label="Prices and GST">
                  <AppSelect 
                    options={[
                      {label: 'GST is added to the price', value: 'Exclusive'}, 
                      {label: 'Price includes GST', value: 'Inclusive'}
                    ]} 
                    placeholder="Select" 
                    value={taxType}
                    onSelect={setTaxType}
                    containerStyle={{ marginBottom: 0 }} 
                    searchable
                  />
                </FormGroup>
                
                <FormGroup width={col3} label="GST rate">
                  <AppSelect 
                    options={rateOptions}
                    placeholder="Select" 
                    value={tax}
                    onSelect={setTax}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                  {rateOptions.length === 1 && <Text style={styles.hintText}>Add your GST rates under Settings &gt; GST</Text>}
                </FormGroup>

                <FormGroup width={col3} label="HSN code">
                  <AppInput 
                    placeholder="4, 6 or 8 digits" 
                    keyboardType="number-pad"
                    value={hsn}
                    onChangeText={setHsn}
                    containerStyle={{ marginBottom: 0 }} 
                  />
                </FormGroup>

              </View>
            </View>
        </Card>

        {/* SUBMIT / ACTIONS ROW */}
        <View style={[styles.submitRow, isMobile && styles.submitRowMobile]}>
          <AppButton 
            title={isSaving ? "Saving..." : (productId ? "Update Product" : "Save Product")} 
            onPress={handleSaveProduct} 
            isLoading={isSaving}
            style={[styles.saveBtn, isMobile && styles.btnFullMobile]}
          />
          <AppButton 
            title="Cancel" 
            variant="outline" 
            onPress={() => onNavigate('list')} 
            style={[styles.cancelBtn, isMobile && styles.btnFullMobile]}
          />
        </View>

        <View style={{height: 60}} />
        <AddCategoryModal 
          visible={isCategoryModalVisible} 
          onClose={() => setCategoryModalVisible(false)} 
          onSubmit={async (name) => {
            const saved = await categoryRepository.createDirect({ name });
            const val = String(saved.id);
            setCategories(prev => dedupeOptions([...prev, { label: saved.name, value: val }]));
            setSelectedCategory(val);
          }} 
        />
        <AddCategoryModal 
          noun="Unit"
          visible={isUnitModalVisible} 
          onClose={() => setUnitModalVisible(false)} 
          onSubmit={async (name) => {
            const saved = await unitRepository.createDirect({ name, shortName: name.slice(0, 10).toLowerCase() });
            const val = String(saved.id);
            setUnits(prev => dedupeOptions([...prev, { label: saved.name, value: val }]));
            setSelectedUnit(val);
          }} 
        />
        <AddBrandModal 
          visible={isBrandModalVisible} 
          onClose={() => setBrandModalVisible(false)} 
          onSubmit={async (name) => {
            const saved = await brandRepository.createDirect({ name, status: 'Active' });
            const val = String(saved.id);
            setBrands(prev => dedupeOptions([...prev, { label: saved.name, value: val }]));
            setSelectedBrand(val);
          }} 
        />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F4F6',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    alignSelf: 'flex-start',
  },
  backButtonText: {
    marginLeft: 8,
    fontSize: 16,
    color: TEXT_MAIN,
    fontWeight: '500',
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 24,
    marginHorizontal: 'auto',
    width: '100%',
  },
  scrollContentMobile: {
    padding: 12,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: 'white',
    borderRadius: 8,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: BORDER,
    overflow: 'hidden',
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },
  cardHeaderMobile: {
    padding: 12,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111',
  },
  cardBody: {
    padding: 20,
  },
  cardBodyMobile: {
    padding: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  sectionHeaderText: {
    fontSize: 14,
    fontWeight: '600',
    color: TEXT_MAIN,
  },
  grid2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -10,
  },
  grid3: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -10,
  },
  formGroup: {
    paddingHorizontal: 10,
    marginBottom: 20,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  label: {
    fontSize: 14,
    color: TEXT_MAIN,
    fontWeight: '400',
  },
  hintText: {
    fontSize: 12,
    color: '#A0A0A0',
    marginTop: 8,
  },
  editorContainer: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 6,
    overflow: 'hidden',
  },
  editorToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
    backgroundColor: '#FAFAFA',
  },
  toolbarText: {
    fontSize: 14,
    marginRight: 4,
  },
  toolbarIcon: {
    fontSize: 16,
    fontWeight: 'bold',
    marginHorizontal: 8,
    color: '#555',
  },
  editorInput: {
    height: 100,
    padding: 14,
    textAlignVertical: 'top',
    fontSize: 14,
    backgroundColor: 'white',
    ...(Platform.OS === 'web' && { outlineStyle: 'none' as any }),
  },
  // SUB UNIT PRICE CARD
  subUnitPriceCard: {
    marginHorizontal: 10,
    marginBottom: 20,
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 8,
    padding: 16,
  },
  subUnitPriceCardMobile: {
    marginHorizontal: 0,
    padding: 12,
  },
  subUnitPriceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    flexWrap: 'wrap',
    gap: 8,
  },
  subUnitPriceTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F766E',
  },
  conversionBadge: {
    backgroundColor: '#CCFBF1',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#5EEAD4',
  },
  conversionBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0F766E',
  },
  subUnitPriceGrid: {
    flexDirection: 'row',
    gap: 12,
    flexWrap: 'wrap',
  },
  subUnitPriceGridMobile: {
    flexDirection: 'column',
  },
  priceStatBox: {
    flex: 1,
    minWidth: 130,
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 6,
    padding: 12,
  },
  priceStatBoxMobile: {
    width: '100%',
    minWidth: '100%',
  },
  priceStatBoxWholesale: {
    borderColor: '#BAE6FD',
  },
  priceStatBoxRetail: {
    borderColor: '#BBF7D0',
  },
  priceStatLabel: {
    fontSize: 12,
    color: TEXT_MUTED,
    marginBottom: 4,
    fontWeight: '500',
  },
  priceStatValue: {
    fontSize: 18,
    fontWeight: '700',
    color: TEXT_MAIN,
  },
  priceStatFormula: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
  },
  // IMAGES
  submitRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
    paddingHorizontal: 0,
  },
  submitRowMobile: {
    flexDirection: 'row',
    width: '100%',
    gap: 8,
  },
  saveBtn: {
    backgroundColor: ORANGE,
    borderRadius: 6,
    paddingHorizontal: 24,
    height: 44,
  },
  cancelBtn: {
    borderRadius: 6,
    paddingHorizontal: 20,
    height: 44,
  },
  btnFullMobile: {
    flex: 1,
    paddingHorizontal: 0,
    justifyContent: 'center',
    alignItems: 'center',
  }
});
