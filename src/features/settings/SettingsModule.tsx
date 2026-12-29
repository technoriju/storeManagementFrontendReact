import React from 'react';
import { SettingsLayout } from './screens/SettingsLayout';

interface SettingsModuleProps {
  initialRoute?: string;
  onNavigateTab?: (tab: string) => void;
}

export const SettingsModule: React.FC<SettingsModuleProps> = ({ initialRoute, onNavigateTab }) => {
  return <SettingsLayout initialRoute={initialRoute} onNavigateTab={onNavigateTab} />;
};
