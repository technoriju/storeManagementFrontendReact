import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Text, Pressable, ScrollView } from 'react-native';
import { useTheme } from '../../../shared/theme/theme';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { AdvancedTable } from '../../../shared/components/data-display/AdvancedTable';
import { useStockList } from '../api/useStock';
import { AddStockModal } from '../components/AddStockModal';
import { AdjustStockModal } from '../components/AdjustStockModal';
import { StockHistoryModal } from '../components/StockHistoryModal';
import { useWarehouses } from '../../settings/api/useMasters';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { StockItem } from '../../../core/repositories/StockRepository';
import { categoryRepository } from '../../../core/repositories/CategoryRepository';
import { brandRepository } from '../../../core/repositories/BrandRepository';
import {
  RefreshCw,
  PlusCircle,
  SlidersHorizontal,
  History,
  Box,
  Layers,
  AlertTriangle,
  Scale,
  TrendingDown,
  CircleDollarSign,
  Plus,
  Edit2,
} from 'lucide-react-native';

interface Props {
  /** Filter the list opens with (Low Stocks menu) */
  initialStatus?: string;
  onNavigate?: (screen: any, id?: any) => void;
}

/** Cost of one piece in the stock value: the average of what was paid */
const unitCost = (item: StockItem) =>
  (item.currentStock > 0 ? item.stockValue / item.currentStock : Number(item.purchasePrice || 0)).toFixed(2);

export const ManageStockScreen: React.FC<Props> = ({ initialStatus, onNavigate: _onNavigate }) => {
  const theme = useTheme();
  const { isMobile, windowWidth } = useResponsive();

  // Filter States
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory] = useState<number | undefined>(undefined);
  const [selectedBrand] = useState<number | undefined>(undefined);
  const [selectedStatus, setSelectedStatus] = useState<string | undefined>(initialStatus);

  const [warehouseId, setWarehouseId] = useState<number | undefined>(undefined);
  const { rows: warehouses } = useWarehouses();

  // Lookups
  const [, setCategories] = useState<{ id: number; name: string }[]>([]);
  const [, setBrands] = useState<{ id: number; name: string }[]>([]);

  // Modals
  const [isAddStockVisible, setIsAddStockVisible] = useState(false);
  const [isAdjustStockVisible, setIsAdjustStockVisible] = useState(false);
  const [isHistoryVisible, setIsHistoryVisible] = useState(false);
  const [activeProductId, setActiveProductId] = useState<string | number | null>(null);
  const [activeProductName, setActiveProductName] = useState<string>('');

  // Fetch Stocks
  const { data, isLoading, refetch } = useStockList({
    search: searchQuery,
    categoryId: selectedCategory,
    brandId: selectedBrand,
    status: selectedStatus,
    warehouseId,
  });

  const stockItems = data?.items || [];
  const summary = data?.summary || {
    totalProducts: 0,
    totalStockQuantity: 0,
    totalStockValue: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    inStockCount: 0,
    belowZeroCount: 0,
  };

  useEffect(() => {
    const loadLookups = async () => {
      try {
        const catList = await categoryRepository.getAll();
        setCategories(catList.map((c: any) => ({ id: Number(c.id), name: c.name })));
      } catch {}

      try {
        const brList = await brandRepository.getAll();
        setBrands(brList.map((b: any) => ({ id: Number(b.id), name: b.name })));
      } catch {}
    };
    loadLookups();
  }, []);

  const openAddStock = (item?: StockItem) => {
    if (item) {
      setActiveProductId(item.id);
      setActiveProductName(item.name);
    } else {
      setActiveProductId(null);
      setActiveProductName('');
    }
    setIsAddStockVisible(true);
  };

  const openAdjustStock = (item?: StockItem) => {
    if (item) {
      setActiveProductId(item.id);
      setActiveProductName(item.name);
    } else {
      setActiveProductId(null);
      setActiveProductName('');
    }
    setIsAdjustStockVisible(true);
  };

  const openHistory = (item?: StockItem) => {
    if (item) {
      setActiveProductId(item.id);
      setActiveProductName(item.name);
    } else {
      setActiveProductId(null);
      setActiveProductName('');
    }
    setIsHistoryVisible(true);
  };

  // Status Badge Helper
  const renderStatusBadge = (status: string) => {
    if (status === 'OUT_OF_STOCK') {
      return (
        <View style={[styles.badgeContainer, { backgroundColor: '#FEF2F2' }]}>
          <View style={[styles.badgeDot, { backgroundColor: '#EF4444' }]} />
          <Text style={[styles.badgeText, { color: '#EF4444' }]}>Out of Stock</Text>
        </View>
      );
    }
    if (status === 'LOW_STOCK') {
      return (
        <View style={[styles.badgeContainer, { backgroundColor: '#FFFBEB' }]}>
          <View style={[styles.badgeDot, { backgroundColor: '#F59E0B' }]} />
          <Text style={[styles.badgeText, { color: '#D97706' }]}>Low Stock</Text>
        </View>
      );
    }
    return (
      <View style={[styles.badgeContainer, { backgroundColor: '#ECFDF5' }]}>
        <View style={[styles.badgeDot, { backgroundColor: '#10B981' }]} />
        <Text style={[styles.badgeText, { color: '#10B981' }]}>In Stock</Text>
      </View>
    );
  };

  // Columns definition
  const columns = [
    { key: 'sku', title: 'SKU', width: 110 },
    {
      key: 'name',
      title: 'Product Name',
      flex: 2,
      minWidth: 190,
      render: (value: string, item: StockItem) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View
            style={[
              styles.productThumb,
              { backgroundColor: theme.colors.background }
            ]}
          >
            <Box size={16} color={theme.colors.textSecondary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: theme.colors.text, fontWeight: '600' }} numberOfLines={1}>
              {value || item.name}
            </Text>
            <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>
              {item.categoryName || 'General'}
            </Text>
          </View>
        </View>
      ),
    },
    {
      key: 'brandName',
      title: 'Brand',
      flex: 1,
      minWidth: 110,
      render: (value: string) => (
        <Text style={{ color: theme.colors.textSecondary }}>{value || 'None'}</Text>
      ),
    },
    {
      key: 'unit',
      title: 'Unit',
      width: 75,
      render: (value: string) => (
        <Text style={{ color: theme.colors.textSecondary }}>{value || 'pcs'}</Text>
      ),
    },
    {
      key: 'purchasePrice',
      title: 'Avg Cost (₹)',
      width: 110,
      render: (_value: number, item: StockItem) => (
        <Text style={{ color: theme.colors.textSecondary }}>₹{unitCost(item)}</Text>
      ),
    },
    {
      key: 'currentStock',
      title: 'Stock Qty',
      width: warehouses.length > 1 ? 170 : 110,
      render: (value: number, item: StockItem) => {
        const qty = Number(value || 0);
        const isOut = qty <= 0;
        const isLow = !isOut && qty <= item.lowStockThreshold;

        return (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text
              style={{
                fontSize: 14,
                fontWeight: '700',
                color: isOut ? '#EF4444' : isLow ? '#D97706' : theme.colors.text,
              }}
            >
              {qty}
            </Text>
            <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>
              {item.unit || 'pcs'}
            </Text>
            {warehouses.length > 1 && !!item.belowZeroIn && (
              <Text style={{ flex: 1, fontSize: 11, color: '#EF4444' }}>{item.belowZeroIn}</Text>
            )}
          </View>
        );
      },
    },
    {
      key: 'stockValue',
      title: 'Stock Value',
      width: 120,
      render: (value: number) => (
        <Text style={{ color: theme.colors.text, fontWeight: '600' }}>
          ₹{Number(value || 0).toFixed(2)}
        </Text>
      ),
    },
    {
      key: 'status',
      title: 'Status',
      width: 130,
      render: (value: string) => renderStatusBadge(value),
    },
  ];

  const isSmallMobile = isMobile && windowWidth < 380;
  const actionIconSize = isMobile ? (isSmallMobile ? 14 : 15) : 16;
  const addStockLabel = !isMobile ? 'Add Stock' : (windowWidth >= 480 ? 'Add Stock' : 'Add');
  const adjustStockLabel = !isMobile ? 'Adjust Stock' : (windowWidth >= 480 ? 'Adjust Stock' : 'Adjust');
  const historyLabel = !isMobile ? 'Stock Log' : 'Log';

  // Header Actions
  const headerActions = (
    <View style={[styles.headerActionsWrapper, isMobile && styles.headerActionsWrapperMobile]}>
      <Pressable
        style={[
          styles.iconButton,
          isMobile && styles.iconButtonMobile,
          { borderColor: theme.colors.border }
        ]}
        onPress={() => refetch()}
      >
        <RefreshCw size={actionIconSize} color={theme.colors.textSecondary} />
      </Pressable>

      <Pressable
        style={[
          styles.primaryActionBtn,
          { backgroundColor: '#F97316' },
          isMobile && styles.primaryActionBtnMobile,
        ]}
        onPress={() => openAddStock()}
      >
        <PlusCircle size={actionIconSize} color="white" />
        <Text style={[styles.primaryActionText, isMobile && styles.primaryActionTextMobile]}>{addStockLabel}</Text>
      </Pressable>

      <Pressable
        style={[
          styles.primaryActionBtn,
          { backgroundColor: '#1E3A8A' },
          isMobile && styles.primaryActionBtnMobile,
        ]}
        onPress={() => openAdjustStock()}
      >
        <SlidersHorizontal size={actionIconSize} color="white" />
        <Text style={[styles.primaryActionText, isMobile && styles.primaryActionTextMobile]}>{adjustStockLabel}</Text>
      </Pressable>

      <Pressable
        style={[
          styles.outlineActionBtn,
          { borderColor: theme.colors.border },
          isMobile && styles.outlineActionBtnMobile,
        ]}
        onPress={() => openHistory()}
      >
        <History size={actionIconSize} color={theme.colors.text} />
        <Text style={[styles.outlineActionText, isMobile && styles.outlineActionTextMobile, { color: theme.colors.text }]}>{historyLabel}</Text>
      </Pressable>
    </View>
  );

  // Filter toolbar chips
  const filters = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxWidth: '100%' }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        {warehouses.length > 1 && (
          <AppSelect
            value={warehouseId || 0}
            options={[{ label: 'All warehouses', value: 0 }, ...warehouses.map((w) => ({ label: w.name, value: w.id }))]}
            onSelect={(id) => setWarehouseId(id || undefined)}
            containerStyle={{ marginBottom: 0, width: 170 }}
          />
        )}
        {/* Status Pills */}
        <Pressable
          style={[
            styles.filterPill,
            !selectedStatus
              ? { backgroundColor: '#1E3A8A', borderColor: '#1E3A8A' }
              : { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }
          ]}
          onPress={() => setSelectedStatus(undefined)}
        >
          <Text style={[styles.filterPillText, !selectedStatus ? { color: '#FFF' } : { color: theme.colors.text }]}>
            All
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.filterPill,
            selectedStatus === 'IN_STOCK'
              ? { backgroundColor: '#10B981', borderColor: '#10B981' }
              : { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }
          ]}
          onPress={() => setSelectedStatus(selectedStatus === 'IN_STOCK' ? undefined : 'IN_STOCK')}
        >
          <Text style={[styles.filterPillText, selectedStatus === 'IN_STOCK' ? { color: '#FFF' } : { color: '#10B981' }]}>
            In Stock ({summary.inStockCount})
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.filterPill,
            selectedStatus === 'LOW_STOCK'
              ? { backgroundColor: '#F59E0B', borderColor: '#F59E0B' }
              : { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }
          ]}
          onPress={() => setSelectedStatus(selectedStatus === 'LOW_STOCK' ? undefined : 'LOW_STOCK')}
        >
          <Text style={[styles.filterPillText, selectedStatus === 'LOW_STOCK' ? { color: '#FFF' } : { color: '#D97706' }]}>
            Low Stock ({summary.lowStockCount})
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.filterPill,
            selectedStatus === 'OUT_OF_STOCK'
              ? { backgroundColor: '#EF4444', borderColor: '#EF4444' }
              : { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }
          ]}
          onPress={() => setSelectedStatus(selectedStatus === 'OUT_OF_STOCK' ? undefined : 'OUT_OF_STOCK')}
        >
          <Text style={[styles.filterPillText, selectedStatus === 'OUT_OF_STOCK' ? { color: '#FFF' } : { color: '#EF4444' }]}>
            Out of Stock ({summary.outOfStockCount})
          </Text>
        </Pressable>

        {summary.belowZeroCount > 0 && (
          <Pressable
            style={[
              styles.filterPill,
              selectedStatus === 'BELOW_ZERO'
                ? { backgroundColor: '#EF4444', borderColor: '#EF4444' }
                : { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }
            ]}
            onPress={() => setSelectedStatus(selectedStatus === 'BELOW_ZERO' ? undefined : 'BELOW_ZERO')}
          >
            <Text style={[styles.filterPillText, selectedStatus === 'BELOW_ZERO' ? { color: '#FFF' } : { color: '#EF4444' }]}>
              Below 0 ({summary.belowZeroCount})
            </Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
  );

  // Row Action buttons
  const renderRowActions = (item: StockItem) => (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {/* Quick Add Stock */}
      <Pressable
        style={[styles.rowActionBtn, { borderColor: '#FED7AA', backgroundColor: '#FFF7ED' }]}
        onPress={() => openAddStock(item)}
      >
        <Plus size={15} color="#F97316" />
      </Pressable>

      {/* Quick Adjust */}
      <Pressable
        style={[styles.rowActionBtn, { borderColor: '#DBEAFE', backgroundColor: '#EFF6FF' }]}
        onPress={() => openAdjustStock(item)}
      >
        <Edit2 size={14} color="#1E3A8A" />
      </Pressable>

      {/* View Log */}
      <Pressable
        style={[styles.rowActionBtn, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
        onPress={() => openHistory(item)}
      >
        <History size={14} color={theme.colors.textSecondary} />
      </Pressable>
    </View>
  );

  const renderStockCard = (item: StockItem) => {
    const qty = Number(item.currentStock || 0);
    const isOut = qty <= 0;
    const isLow = !isOut && qty <= item.lowStockThreshold;
    const qtyColor = isOut ? '#EF4444' : isLow ? '#D97706' : '#10B981';

    return (
      <View style={[styles.mobileCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
        {/* Header */}
        <View style={styles.cardHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginRight: 8 }}>
            <View style={[styles.productThumb, { backgroundColor: theme.colors.background }]}>
              <Box size={16} color={theme.colors.textSecondary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: theme.colors.text }]} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={[styles.cardSubtitle, { color: theme.colors.textSecondary }]}>
                {item.categoryName || 'General'} • SKU: {item.sku || 'N/A'}
              </Text>
            </View>
          </View>
          {renderStatusBadge(item.status)}
        </View>

        {/* Meta row: Brand, Unit, Cost */}
        <View style={styles.cardMetaRow}>
          <View style={styles.metaCol}>
            <Text style={styles.metaKey}>Brand</Text>
            <Text style={[styles.metaVal, { color: theme.colors.text }]}>{item.brandName || 'None'}</Text>
          </View>
          <View style={styles.metaCol}>
            <Text style={styles.metaKey}>Avg Cost</Text>
            <Text style={[styles.metaVal, { color: theme.colors.text }]}>₹{unitCost(item)}</Text>
          </View>
          <View style={styles.metaCol}>
            <Text style={styles.metaKey}>Valuation</Text>
            <Text style={[styles.metaVal, { color: theme.colors.text, fontWeight: '700' }]}>₹{Number(item.stockValue || 0).toFixed(2)}</Text>
          </View>
        </View>

        {/* Footer */}
        <View style={[styles.cardFooter, { borderTopColor: theme.colors.divider }]}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
            <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>Stock:</Text>
            <Text style={[styles.cardQty, { color: qtyColor }]}>
              {qty}
            </Text>
            <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>{item.unit || 'pcs'}</Text>
          </View>

          <View style={styles.cardActions}>
            <Pressable
              style={[styles.rowActionBtn, { borderColor: '#FED7AA', backgroundColor: '#FFF7ED' }]}
              onPress={() => openAddStock(item)}
            >
              <Plus size={15} color="#F97316" />
            </Pressable>
            <Pressable
              style={[styles.rowActionBtn, { borderColor: '#DBEAFE', backgroundColor: '#EFF6FF' }]}
              onPress={() => openAdjustStock(item)}
            >
              <Edit2 size={14} color="#1E3A8A" />
            </Pressable>
            <Pressable
              style={[styles.rowActionBtn, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface }]}
              onPress={() => openHistory(item)}
            >
              <History size={14} color={theme.colors.textSecondary} />
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background, padding: isMobile ? 8 : 16 }]}>
      {/* KPI Counters Bar */}
      <View style={styles.kpiGrid}>
        {/* Total Products */}
        <View style={[styles.kpiCard, isMobile && styles.kpiCardMobile, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <View style={[styles.kpiIconBox, { backgroundColor: '#EFF6FF' }]}>
            <Box size={20} color="#2563EB" />
          </View>
          <View>
            <Text style={styles.kpiLabel}>Total Products</Text>
            <Text style={[styles.kpiValue, { color: theme.colors.text }]}>
              {summary.totalProducts}
            </Text>
          </View>
        </View>

        {/* Total Stock Units */}
        <View style={[styles.kpiCard, isMobile && styles.kpiCardMobile, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <View style={[styles.kpiIconBox, { backgroundColor: '#ECFDF5' }]}>
            <Layers size={20} color="#10B981" />
          </View>
          <View>
            <Text style={styles.kpiLabel}>Stock in Hand</Text>
            <Text style={[styles.kpiValue, { color: theme.colors.text }]}>
              {summary.totalStockQuantity}
            </Text>
          </View>
        </View>

        {/* Low Stock Alert */}
        <View style={[styles.kpiCard, isMobile && styles.kpiCardMobile, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <View style={[styles.kpiIconBox, { backgroundColor: '#FFFBEB' }]}>
            <TrendingDown size={20} color="#D97706" />
          </View>
          <View>
            <Text style={styles.kpiLabel}>Low Stock Items</Text>
            <Text style={[styles.kpiValue, { color: '#D97706' }]}>
              {summary.lowStockCount}
            </Text>
          </View>
        </View>

        {/* Out of Stock Alert */}
        <View style={[styles.kpiCard, isMobile && styles.kpiCardMobile, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <View style={[styles.kpiIconBox, { backgroundColor: '#FEF2F2' }]}>
            <AlertTriangle size={20} color="#EF4444" />
          </View>
          <View>
            <Text style={styles.kpiLabel}>Out of Stock</Text>
            <Text style={[styles.kpiValue, { color: '#EF4444' }]}>
              {summary.outOfStockCount}
            </Text>
          </View>
        </View>

        {summary.belowZeroCount > 0 && (
          // Sold more than was there, e.g. on two devices without internet
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show products below 0"
            onPress={() => setSelectedStatus(selectedStatus === 'BELOW_ZERO' ? undefined : 'BELOW_ZERO')}
            style={[styles.kpiCard, isMobile && styles.kpiCardMobile, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={[styles.kpiIconBox, { backgroundColor: '#FEF2F2' }]}>
              <Scale size={20} color="#EF4444" />
            </View>
            <View>
              <Text style={styles.kpiLabel}>Below 0, please count</Text>
              <Text style={[styles.kpiValue, { color: '#EF4444' }]}>
                {summary.belowZeroCount}
              </Text>
            </View>
          </Pressable>
        )}

        {/* Total Valuation */}
        <View style={[styles.kpiCard, isMobile && styles.kpiCardMobile, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <View style={[styles.kpiIconBox, { backgroundColor: '#F5F3FF' }]}>
            <CircleDollarSign size={20} color="#7C3AED" />
          </View>
          <View>
            <Text style={styles.kpiLabel}>Inventory Valuation</Text>
            <Text style={[styles.kpiValue, { color: theme.colors.text }]}>
              ₹{Number(summary.totalStockValue || 0).toLocaleString()}
            </Text>
          </View>
        </View>
      </View>

      {/* Main Stock Table */}
      <View style={{ flex: 1 }}>
        <AdvancedTable
          title={initialStatus === 'LOW_STOCK' ? 'Low Stocks' : 'Manage Stock'}
          subtitle="Real-time stock balance, inward receipts, and adjustments"
          headerActions={headerActions}
          columns={columns}
          data={stockItems}
          onSearch={setSearchQuery}
          filters={filters}
          renderRowActions={renderRowActions}
          renderMobileCard={renderStockCard}
          isLoading={isLoading}
        />
      </View>

      {/* Modals */}
      <AddStockModal
        visible={isAddStockVisible}
        onClose={() => setIsAddStockVisible(false)}
        preselectedProductId={activeProductId}
        preselectedWarehouseId={warehouseId}
        onSuccess={() => refetch()}
      />

      <AdjustStockModal
        visible={isAdjustStockVisible}
        onClose={() => setIsAdjustStockVisible(false)}
        preselectedProductId={activeProductId}
        preselectedWarehouseId={warehouseId}
        onSuccess={() => refetch()}
      />

      <StockHistoryModal
        visible={isHistoryVisible}
        onClose={() => setIsHistoryVisible(false)}
        productId={activeProductId}
        productName={activeProductName}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    gap: 14,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  kpiCard: {
    flex: 1,
    minWidth: 160,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  kpiIconBox: {
    width: 40,
    height: 40,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  kpiLabel: {
    fontSize: 12,
    color: '#6B7280',
    fontWeight: '500',
  },
  kpiValue: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 2,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'white',
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    height: 36,
    borderRadius: 6,
    gap: 8,
  },
  primaryActionText: {
    color: 'white',
    fontWeight: '600',
    fontSize: 13,
  },
  outlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 6,
    borderWidth: 1,
    backgroundColor: 'white',
    gap: 6,
  },
  outlineActionText: {
    fontSize: 13,
    fontWeight: '500',
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  productThumb: {
    width: 32,
    height: 32,
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 6,
    alignSelf: 'flex-start',
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  rowActionBtn: {
    width: 30,
    height: 30,
    borderWidth: 1,
    borderRadius: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerActionsWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'nowrap',
  },
  headerActionsWrapperMobile: {
    gap: 6,
  },
  iconButtonMobile: {
    width: 32,
    height: 32,
  },
  primaryActionBtnMobile: {
    paddingHorizontal: 8,
    height: 32,
    gap: 4,
  },
  primaryActionTextMobile: {
    fontSize: 12,
  },
  outlineActionBtnMobile: {
    paddingHorizontal: 8,
    height: 32,
    gap: 4,
  },
  outlineActionTextMobile: {
    fontSize: 12,
  },
  kpiCardMobile: {
    minWidth: '47%',
    padding: 10,
  },
  mobileCard: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  cardSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 8,
  },
  metaCol: {
    flex: 1,
  },
  metaKey: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: '600',
    marginBottom: 2,
  },
  metaVal: {
    fontSize: 12,
    fontWeight: '500',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 8,
  },
  cardQty: {
    fontSize: 14,
    fontWeight: '800',
  },
  cardActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
