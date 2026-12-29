import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { PosOrdersScreen } from './screens/PosOrdersScreen';
import { InvoicesScreen } from './screens/InvoicesScreen';
import { SalesReturnScreen } from './screens/SalesReturnScreen';
import { QuotationScreen } from './screens/QuotationScreen';
import { POSScreen } from './screens/POSScreen';

export type PosScreenType = 'orders' | 'invoices' | 'sales-return' | 'quotation' | 'fast';

interface Props {
  initialScreen?: string;
}

export const POSModule: React.FC<Props> = ({ initialScreen }) => {
  const [currentScreen, setCurrentScreen] = useState<PosScreenType>('orders');
  const [, setSelectedId] = useState<string | number | null>(null);

  React.useEffect(() => {
    if (initialScreen === 'pos' || initialScreen === 'sales') setCurrentScreen('orders');
    else if (initialScreen === 'invoices') setCurrentScreen('invoices');
    else if (initialScreen === 'sales-return' || initialScreen === 'sales_return') setCurrentScreen('sales-return');
    else if (initialScreen === 'quotation') setCurrentScreen('quotation');
    else if (initialScreen === 'fast_billing') setCurrentScreen('fast');
  }, [initialScreen]);

  const navigateTo = (screen: PosScreenType, id?: string | number) => {
    setSelectedId(id || null);
    setCurrentScreen(screen);
  };

  const renderScreen = () => {
    switch (currentScreen) {
      case 'orders': return <PosOrdersScreen onNavigate={navigateTo} />;
      case 'invoices': return <InvoicesScreen onNavigate={navigateTo} />;
      case 'sales-return': return <SalesReturnScreen onNavigate={navigateTo} />;
      case 'quotation': return <QuotationScreen onNavigate={navigateTo} />;
      case 'fast': return <POSScreen />;
      default: return <PosOrdersScreen onNavigate={navigateTo} />;
    }
  };

  return <View style={styles.container}>{renderScreen()}</View>;
};

const styles = StyleSheet.create({ container: { flex: 1 } });



