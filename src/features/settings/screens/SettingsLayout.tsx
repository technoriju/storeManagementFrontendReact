import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useTheme } from '../../../shared/theme/theme';
import { useResponsive } from '../../../shared/hooks/useResponsive';
import { usePermissions } from '../../../core/auth/usePermissions';
import { UsersListScreen } from '../../users-roles/screens/UsersListScreen';
import { RolesListScreen } from '../../users-roles/screens/RolesListScreen';
import { InvoiceSettingsScreen } from './InvoiceSettingsScreen';
import { BusinessSettingsScreen } from './BusinessSettingsScreen';
import { GstSettingsScreen } from './GstSettingsScreen';
import { FinancialYearScreen } from './FinancialYearScreen';
import { LocationsScreen } from './LocationsScreen';
import { PaymentAccountsScreen } from './PaymentAccountsScreen';
import { PrinterSettingsScreen } from './PrinterSettingsScreen';
import { SyncSettingsScreen } from './SyncSettingsScreen';
import { ShortcutSettingsScreen } from './ShortcutSettingsScreen';

type Navigate = (routeId: string) => void;

interface SettingRoute {
  id: string;
  label: string;
  group: string;
  /** One of them is enough */
  permissions: string[];
  render: (navigate: Navigate) => React.ReactNode;
}

const ROUTES: SettingRoute[] = [
  { id: 'invoice', label: 'Invoice', group: 'Bills', permissions: ['settings:general'], render: (go) => <InvoiceSettingsScreen onNavigate={go} /> },
  { id: 'printers', label: 'Printers', group: 'Bills', permissions: ['printers:manage'], render: () => <PrinterSettingsScreen /> },
  { id: 'gst', label: 'GST', group: 'Bills', permissions: ['settings:general'], render: (go) => <GstSettingsScreen onNavigate={go} /> },
  { id: 'business', label: 'Business Profile', group: 'Shop', permissions: ['settings:general'], render: () => <BusinessSettingsScreen /> },
  { id: 'warehouses', label: 'Branches & Warehouses', group: 'Shop', permissions: ['warehouses:manage', 'branches:manage'], render: () => <LocationsScreen /> },
  { id: 'payment_accounts', label: 'Payment Accounts', group: 'Shop', permissions: ['settings:general'], render: () => <PaymentAccountsScreen /> },
  // Only the owner has every permission
  { id: 'financial_year', label: 'Financial Year', group: 'Shop', permissions: ['*'], render: () => <FinancialYearScreen /> },
  { id: 'users', label: 'Users', group: 'People', permissions: ['users:view'], render: () => <UsersListScreen /> },
  { id: 'roles', label: 'Roles', group: 'People', permissions: ['roles:view'], render: () => <RolesListScreen /> },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', group: 'This device', permissions: ['settings:general'], render: () => <ShortcutSettingsScreen /> },
  { id: 'sync', label: 'Sync Queue', group: 'This device', permissions: ['sync:manage'], render: () => <SyncSettingsScreen /> },
];

/** Menu ids of earlier versions and of the main menu */
const ALIASES: Record<string, string> = { invoice_preview: 'invoice', branches: 'warehouses', sync_queue: 'sync', roles_permissions: 'roles' };

/** These also stand in the main menu as pages of their own; here they stay inside the settings */
const OWN_MENU_ENTRY = ['users', 'roles', 'sync'];

const routeOf = (tab: string | undefined, routes: SettingRoute[]) => {
  const id = String(tab || '').replace(/^settings_/, '');
  return routes.find((r) => r.id === (ALIASES[id] || id));
};

interface SettingsLayoutProps {
  initialRoute?: string;
  /** Tells the app which page is open, for the title and the main menu */
  onNavigateTab?: (tab: string) => void;
}

export const SettingsLayout = ({ initialRoute, onNavigateTab }: SettingsLayoutProps) => {
  const theme = useTheme();
  const { isMobile, windowWidth } = useResponsive();
  const { can } = usePermissions();
  const routes = ROUTES.filter((r) => r.permissions.some((p) => can(p)));
  const asked = routeOf(initialRoute, routes);
  const [activeId, setActiveId] = useState(asked?.id);
  // On a phone the list comes first, unless a page was asked for
  const [showList, setShowList] = useState(!asked);

  useEffect(() => {
    setActiveId(asked?.id);
    setShowList(!asked);
  }, [asked?.id, initialRoute]);

  if (routes.length === 0) {
    return (
      <View style={[styles.empty, { backgroundColor: theme.colors.background }]}>
        <Text style={{ color: theme.colors.textSecondary, fontSize: 15, textAlign: 'center' }}>Your role has no settings. Ask the owner of the shop.</Text>
      </View>
    );
  }

  const active = routes.find((r) => r.id === activeId) || routes[0];
  const open = (id: string) => {
    if (!routes.some((r) => r.id === id)) return;
    setActiveId(id);
    setShowList(false);
    onNavigateTab?.(OWN_MENU_ENTRY.includes(id) ? `settings_${id}` : id);
  };
  const groups = [...new Set(routes.map((r) => r.group))];
  const page = <View style={styles.page} key={active.id}>{active.render(open)}</View>;

  if (isMobile) {
    if (showList) {
      return (
        <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.phoneList}>
          {groups.map((group) => (
            <View key={group}>
              <Text style={[styles.group, { color: theme.colors.textSecondary }]}>{group}</Text>
              <View style={[styles.phoneCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
                {routes
                  .filter((r) => r.group === group)
                  .map((r, i) => (
                    <TouchableOpacity
                      key={r.id}
                      onPress={() => open(r.id)}
                      style={[styles.phoneItem, i > 0 && { borderTopWidth: 1, borderTopColor: theme.colors.divider }]}
                    >
                      <Text style={{ color: theme.colors.text, fontSize: 15 }}>{r.label}</Text>
                      <ChevronRight size={17} color={theme.colors.textSecondary} />
                    </TouchableOpacity>
                  ))}
              </View>
            </View>
          ))}
        </ScrollView>
      );
    }
    return (
      <View style={[styles.page, { backgroundColor: theme.colors.background }]}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Back to settings"
          onPress={() => setShowList(true)}
          style={[styles.back, { backgroundColor: theme.colors.surface, borderBottomColor: theme.colors.border }]}
        >
          <ChevronLeft size={18} color={theme.colors.primary} />
          <Text style={{ color: theme.colors.primary, fontSize: 14, fontWeight: '600' }}>All settings</Text>
        </TouchableOpacity>
        {page}
      </View>
    );
  }

  if (windowWidth < 1100) {
    return (
      <View style={[styles.page, { backgroundColor: theme.colors.background }]}>
        <View style={{ backgroundColor: theme.colors.surface, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
            {routes.map((r) => (
              <TouchableOpacity
                key={r.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: r.id === active.id }}
                onPress={() => open(r.id)}
                style={[styles.tab, { borderBottomColor: r.id === active.id ? theme.colors.primary : 'transparent' }]}
              >
                <Text style={[styles.tabText, { color: r.id === active.id ? theme.colors.primary : theme.colors.textSecondary }]}>{r.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
        {page}
      </View>
    );
  }

  return (
    <View style={[styles.columns, { backgroundColor: theme.colors.background }]}>
      <View style={[styles.side, { backgroundColor: theme.colors.surface, borderRightColor: theme.colors.border }]}>
        <ScrollView contentContainerStyle={styles.sideContent}>
          {groups.map((group) => (
            <View key={group}>
              <Text style={[styles.group, { color: theme.colors.textSecondary }]}>{group}</Text>
              {routes
                .filter((r) => r.group === group)
                .map((r) => {
                  const isActive = r.id === active.id;
                  return (
                    <TouchableOpacity
                      key={r.id}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: isActive }}
                      onPress={() => open(r.id)}
                      style={[styles.sideItem, isActive && { backgroundColor: theme.colors.primary + '1A' }]}
                    >
                      <Text style={[styles.sideText, { color: isActive ? theme.colors.primary : theme.colors.text }, isActive && styles.bold]}>{r.label}</Text>
                    </TouchableOpacity>
                  );
                })}
            </View>
          ))}
        </ScrollView>
      </View>
      {page}
    </View>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, minWidth: 0 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  columns: { flex: 1, flexDirection: 'row' },
  side: { width: 220, borderRightWidth: 1 },
  sideContent: { paddingVertical: 12, paddingHorizontal: 10 },
  group: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: 10, paddingTop: 12, paddingBottom: 6 },
  sideItem: { paddingHorizontal: 10, paddingVertical: 9, borderRadius: 7 },
  sideText: { fontSize: 14 },
  bold: { fontWeight: '600' },
  tabs: { paddingHorizontal: 12 },
  tab: { paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 2 },
  tabText: { fontSize: 13, fontWeight: '600' },
  phoneList: { padding: 12, paddingTop: 0 },
  phoneCard: { borderWidth: 1, borderRadius: 12 },
  phoneItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 14 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 11, borderBottomWidth: 1 },
});
