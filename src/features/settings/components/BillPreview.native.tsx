import React from 'react';
import { Text } from 'react-native';
import { useTheme } from '../../../shared/theme/theme';

/** The app has no web view: the page offers "Open the bill" instead. */
export const BillPreview = (_props: { html: string; paperFormat: string }) => {
  const theme = useTheme();
  return <Text style={{ color: theme.colors.textSecondary }}>Press "Open the bill" to see it as it is printed.</Text>;
};
