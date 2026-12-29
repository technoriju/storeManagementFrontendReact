import React from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';
import { FileSpreadsheet, FileText } from 'lucide-react-native';
import { useTheme } from '../../theme/theme';
import { ReportColumnDef, exportReportToExcel, exportReportToPdf } from '../../../features/reports/utils/reportExportUtils';

interface ExportButtonsProps {
  title: string;
  columns: ReportColumnDef[];
  /** All rows of the list with its current search and filters, not only the page on screen */
  getRows: () => any[] | Promise<any[]>;
}

/** Every row of a list that is loaded page by page. */
export const loadAllPages = async (
  loadPage: (page: number, limit: number) => Promise<{ data: any[]; totalPages: number }>,
): Promise<any[]> => {
  const rows: any[] = [];
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page++) {
    const res = await loadPage(page, 200);
    rows.push(...res.data);
    totalPages = res.totalPages;
  }
  return rows;
};

/** PDF and Excel buttons in the header of a list. */
export const ExportButtons: React.FC<ExportButtonsProps> = ({ title, columns, getRows }) => {
  const theme = useTheme();

  const run = async (save: typeof exportReportToPdf | typeof exportReportToExcel) => {
    try {
      const data = await getRows();
      if (data.length === 0) {
        Alert.alert('Nothing to export', 'The list is empty.');
        return;
      }
      await save({ title, columns, data });
    } catch (e: any) {
      Alert.alert('Export failed', e?.message || 'Could not create the file.');
    }
  };

  const buttonStyle = [styles.button, { borderColor: theme.colors.border }];
  return (
    <>
      <Pressable style={buttonStyle} onPress={() => run(exportReportToPdf)} accessibilityLabel="Export PDF">
        <FileText size={16} color="#E11D48" />
      </Pressable>
      <Pressable style={buttonStyle} onPress={() => run(exportReportToExcel)} accessibilityLabel="Export Excel">
        <FileSpreadsheet size={16} color="#10B981" />
      </Pressable>
    </>
  );
};

const styles = StyleSheet.create({
  button: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
