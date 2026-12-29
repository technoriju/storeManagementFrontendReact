import React, { useState } from 'react';
import { Text } from 'react-native';
import { Plus } from 'lucide-react-native';
import { Branch, Warehouse } from '../../../types/models';
import { usePermissions } from '../../../core/auth/usePermissions';
import { useTheme } from '../../../shared/theme/theme';
import { AppInput } from '../../../shared/components/forms/AppInput';
import { AppSelect } from '../../../shared/components/forms/AppSelect';
import { AppButton } from '../../../shared/components/inputs/AppButton';
import { useBranches, useWarehouses } from '../api/useMasters';
import { FieldRow, SettingsCard, SettingsPage, SettingToggle } from '../components/SettingsKit';
import { RecordDialog, RecordRows } from '../components/RecordDialog';

type Kind = 'branch' | 'warehouse';
type Form = { kind: Kind; id?: number; name: string; code: string; address: string; phone: string; branchId?: number; isDefault: boolean; wasDefault: boolean };

const emptyForm = (kind: Kind, branchId?: number): Form => ({ kind, name: '', code: '', address: '', phone: '', branchId, isDefault: false, wasDefault: false });
const byName = <T extends { name: string }>(rows: T[]) => [...rows].sort((a, b) => a.name.localeCompare(b.name));

export const LocationsScreen = () => {
  const theme = useTheme();
  const { can } = usePermissions();
  const branches = useBranches();
  const warehouses = useWarehouses();
  const [form, setForm] = useState<Form | null>(null);
  const [deleting, setDeleting] = useState<{ kind: Kind; id: number; name: string } | null>(null);

  const save = async () => {
    const { kind, id, code, address, phone, branchId, isDefault } = form!;
    const name = form!.name.trim();
    if (!name) throw new Error('Enter a name');
    if (kind === 'branch') await branches.save({ id, name, code: code.trim(), address: address.trim(), phone: phone.trim() });
    else {
      await warehouses.save({
        id,
        name,
        code: code.trim(),
        address: address.trim(),
        branchId,
        branchName: branches.rows.find((b) => b.id === branchId)?.name,
        isDefault,
      });
    }
  };
  const edit = (kind: Kind, r: Branch & Warehouse) =>
    setForm({
      ...emptyForm(kind, r.branchId),
      id: r.id,
      name: r.name,
      code: r.code || '',
      address: r.address || '',
      phone: r.phone || '',
      isDefault: Boolean(r.isDefault),
      wasDefault: Boolean(r.isDefault),
    });
  const addButton = (title: string, onPress: () => void) => (
    <AppButton title={title} size="small" icon={<Plus size={14} color={theme.colors.background} />} onPress={onPress} />
  );

  return (
    <SettingsPage
      title="Branches & Warehouses"
      description="All branches share the same customers and GSTIN. Every device counts its own bill numbers. Stock is counted for each warehouse."
    >
      {can('warehouses:manage') && (
        <SettingsCard
          title="Warehouses"
          hint="With more than one, sales, purchases and stock changes ask for the warehouse. Move goods with Stock > Stock Transfer."
          action={addButton('Add warehouse', () => setForm(emptyForm('warehouse', byName(branches.rows)[0]?.id)))}
        >
          <RecordRows
            rows={byName(warehouses.rows)}
            isLoading={warehouses.isLoading}
            empty="No warehouse found. They load when the server is reached."
            name={(w) => w.name}
            details={(w) => [w.code, w.branchName, w.address].filter(Boolean).join(' · ')}
            badge={(w) => (w.isDefault ? 'Standard' : undefined)}
            onEdit={(w) => edit('warehouse', w as Branch & Warehouse)}
            onDelete={(w) => setDeleting({ kind: 'warehouse', id: w.id, name: w.name })}
          />
        </SettingsCard>
      )}
      {can('branches:manage') && (
        <SettingsCard title="Branches" hint="A branch groups warehouses." action={addButton('Add branch', () => setForm(emptyForm('branch')))}>
          <RecordRows
            rows={byName(branches.rows)}
            isLoading={branches.isLoading}
            empty="No branch found. They load when the server is reached."
            name={(b) => b.name}
            details={(b) => [b.code, b.address, b.phone].filter(Boolean).join(' · ')}
            onEdit={(b) => edit('branch', b)}
            onDelete={(b) => setDeleting({ kind: 'branch', id: b.id, name: b.name })}
          />
        </SettingsCard>
      )}

      {form && (
        <RecordDialog title={`${form.id ? 'Change' : 'Add'} ${form.kind}`} onSave={save} onClose={() => setForm(null)}>
          <AppInput label="Name *" accessibilityLabel="Name" value={form.name} onChangeText={(name: string) => setForm({ ...form, name })} autoFocus />
          <FieldRow>
            <AppInput label="Short code" accessibilityLabel="Short code" value={form.code} onChangeText={(code: string) => setForm({ ...form, code })} />
            {form.kind === 'branch' ? (
              <AppInput label="Phone" accessibilityLabel="Phone" value={form.phone} onChangeText={(phone: string) => setForm({ ...form, phone })} keyboardType="phone-pad" />
            ) : (
              <AppSelect
                label="Branch"
                value={form.branchId}
                options={byName(branches.rows).map((b) => ({ value: b.id, label: b.name }))}
                onSelect={(branchId: number) => setForm({ ...form, branchId })}
              />
            )}
          </FieldRow>
          <AppInput label="Address" accessibilityLabel="Address" value={form.address} onChangeText={(address: string) => setForm({ ...form, address })} />
          {form.kind === 'warehouse' && !form.wasDefault && (
            <SettingToggle
              label="Standard warehouse"
              hint="Used when a sale or purchase names no other"
              value={form.isDefault}
              onChange={(isDefault) => setForm({ ...form, isDefault })}
            />
          )}
        </RecordDialog>
      )}
      {deleting && (
        <RecordDialog
          title={`Delete ${deleting.kind}`}
          saveLabel="Delete"
          onSave={() => (deleting.kind === 'branch' ? branches : warehouses).remove(deleting.id)}
          onClose={() => setDeleting(null)}
        >
          <Text style={{ color: theme.colors.text, fontSize: 14 }}>
            Delete {deleting.name}? This works only when nothing belongs to it{deleting.kind === 'warehouse' ? ': no stock and no bills' : ''}.
          </Text>
        </RecordDialog>
      )}
    </SettingsPage>
  );
};
