import React from 'react';
import { useWarehouses } from '../../../features/settings/api/useMasters';
import { AppSelect } from './AppSelect';

interface Props {
  label?: string;
  /** Empty = the standard warehouse */
  value?: number | null;
  onSelect: (warehouseId: number) => void;
  disabled?: boolean;
  containerStyle?: any;
}

/** Asks for the warehouse. A shop with only one is not asked. */
export const WarehouseSelect = ({ label = 'Warehouse', value, onSelect, disabled, containerStyle }: Props) => {
  const { rows } = useWarehouses();
  if (rows.length < 2) return null;
  const standard = rows.find((w) => w.isDefault) || rows[0];
  return (
    <AppSelect
      label={label}
      value={value || standard.id}
      options={rows.map((w) => ({ label: w.name, value: w.id }))}
      onSelect={onSelect}
      disabled={disabled}
      containerStyle={containerStyle}
    />
  );
};
