export interface Product {
  id: number;
  name: string;
  productCode?: string;
  sku: string;
  barcode?: string;
  hsn?: string;
  gst?: number;
  /** The prices already contain the GST: bills must not add it */
  isPriceInclusive?: boolean;
  description?: string;
  price: number;
  cost: number;
  purchasePrice?: number;
  wholesalePrice?: number;
  retailPrice?: number;
  mrp?: number;
  categoryId?: string | number;
  subCategoryId?: string | number;
  brandId?: string | number;
  categoryName?: string;
  brandName?: string;
  category?: { id?: number; name?: string };
  brand?: { id?: number; name?: string };
  unitId?: string | number;
  baseUnitId?: number | string;
  subUnitId?: number | string;
  subunitId?: number | string;
  unit?: string;
  baseUnit?: { id?: number; name?: string; shortName?: string };
  subUnit?: { id?: number; name?: string };
  baseUnitName?: string;
  subUnitName?: string;
  conversionRate?: number;
  openingStock?: number;
  stockQuantity: number;
  lowStockThreshold?: number;
  createdAt: string;
  updatedAt: string;
  syncStatus: string;
}

export interface Category {
  id: number;
  name: string;
  description?: string;
  parentId?: string; // For subcategories
  createdAt: string;
  updatedAt: string;
  syncStatus: string;
}

export interface Brand {
  id: number;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  syncStatus: string;
}

export interface Unit {
  id: number;
  name: string;
  shortName: string;
  createdAt: string;
  updatedAt: string;
  syncStatus: string;
}

export interface UnitConversion {
  id: number;
  fromUnitid: number;
  toUnitid: number;
  multiplier: number;
  createdAt: string;
  updatedAt: string;
  syncStatus: string;
}

