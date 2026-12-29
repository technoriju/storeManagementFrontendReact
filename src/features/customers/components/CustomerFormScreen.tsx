import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity, ScrollView, Alert, Platform, Modal } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { customerRepository } from '../../../core/repositories/CustomerRepository';
import { useCustomerStore } from '../store/customerStore';
import { CUSTOMER_QUERY_KEY } from '../api/useCustomer';
import { Customer } from '../../../types/models';
import { gstStateCode } from '../../settings/store/invoiceSettings.store';
import { contactError } from '../../../shared/utils/contactCheck';
import { useOnce } from '../../../shared/hooks/useOnce';
import { NO_OPENING, OpeningBalanceField, openingFrom, openingValue } from '../../../shared/components/forms/OpeningBalanceField';
import { usePermissions } from '../../../core/auth/usePermissions';
import { assertYearOpen } from '../../../core/repositories/yearLock';
import { X } from 'lucide-react-native';
import { useResponsive } from '../../../shared/hooks/useResponsive';

interface CustomerFormScreenProps {
  customerId?: number | string | null;
  onNavigate: (screen: 'list') => void;
}

export const CustomerFormScreen: React.FC<CustomerFormScreenProps> = ({ customerId, onNavigate }) => {
  const queryClient = useQueryClient();
  const { isMobile } = useResponsive();
  const { addCustomer, updateCustomer } = useCustomerStore();
  
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [country, setCountry] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [gstin, setGstin] = useState('');
  const [savedGstin, setSavedGstin] = useState('');
  const [savedContact, setSavedContact] = useState({ phone: '', email: '' });
  const [isActive, setIsActive] = useState(true);
  const [opening, setOpening] = useState(NO_OPENING);
  const { can } = usePermissions();

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setAddress('');
    setCity('');
    setState('');
    setCountry('');
    setPostalCode('');
    setGstin('');
    setSavedGstin('');
    setSavedContact({ phone: '', email: '' });
    setIsActive(true);
    setOpening(NO_OPENING);
  };

  useEffect(() => {
    if (customerId) {
      loadCustomer();
    } else {
      resetForm();
    }
  }, [customerId]);

  const loadCustomer = async () => {
    try {
      const customer = await customerRepository.getById(Number(customerId!));
      if (customer) {
        const parts = customer.name.split(' ');
        setFirstName(parts[0] || '');
        setLastName(parts.slice(1).join(' ') || '');
        setEmail(customer.email || '');
        setPhone(customer.phone || '');
        setAddress(customer.address || '');
        setGstin(customer.gstin || '');
        setSavedGstin(customer.gstin || '');
        setSavedContact({ phone: customer.phone || '', email: customer.email || '' });
        setOpening(openingFrom(customer.openingBalance));
        setIsActive(customer.status ? customer.status.toUpperCase() === 'ACTIVE' : true);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleClose = () => {
    resetForm();
    onNavigate('list');
  };

  const handleSave = useOnce(async () => {
    if (!firstName.trim()) {
      Alert.alert('First Name is required');
      return;
    }
    // It decides between IGST and CGST + SGST on new bills
    if (gstin.trim() && gstin !== savedGstin && !gstStateCode(gstin)) {
      Alert.alert('GSTIN is not correct', 'A GSTIN has 15 characters and starts with the state code, e.g. 19ABCDE1234F1Z5');
      return;
    }

    const newPhone = phone.trim() === savedContact.phone.trim() ? '' : phone.trim();
    const wrong = contactError(newPhone, email.trim() === savedContact.email.trim() ? '' : email);
    if (wrong) {
      Alert.alert('Not saved', wrong);
      return;
    }
    // The server keeps one customer per phone number: a second one would become the first
    const samePhone = newPhone ? await customerRepository.findByPhone(newPhone) : null;
    if (samePhone && Number(samePhone.id) !== Number(customerId)) {
      Alert.alert('Not saved', `The phone number ${newPhone} already belongs to the customer "${samePhone.name}"`);
      return;
    }

    const fullName = lastName.trim() ? `${firstName} ${lastName}` : firstName;
    const fullAddress = [address, city, state, country, postalCode].filter(Boolean).join(', ');
    const customerStatus = isActive ? 'ACTIVE' : 'INACTIVE';

    try {
      const openingBalance = openingValue(opening);
      const now = new Date().toISOString();
      if (customerId) {
        const existing = await customerRepository.getById(Number(customerId));
        if (existing) {
          const openingChange = openingBalance - (existing.openingBalance || 0);
          // It is part of the balance of the year in which the customer was added
          if (openingChange) await assertYearOpen(existing.createdAt);
          const updated: Customer = {
            ...existing,
            openingBalance,
            openingChanged: openingChange !== 0,
            outstandingBalance: Number(((existing.outstandingBalance || 0) + openingChange).toFixed(2)),
            name: fullName,
            email: email.trim(),
            phone: phone.trim(),
            address: fullAddress,
            gstin: gstin.trim().toUpperCase(),
            status: customerStatus,
            updatedAt: now,
            syncStatus: 'pending_update'
          };
          await customerRepository.update(updated);
          updateCustomer(updated);
        }
      } else {
        const newCustomer: Customer = {
          id: Math.floor(Math.random() * -1000000000),
          name: fullName,
          email: email.trim(),
          phone: phone.trim(),
          address: fullAddress,
          gstin: gstin.trim().toUpperCase(),
          status: customerStatus,
          openingBalance,
          openingChanged: openingBalance !== 0,
          outstandingBalance: openingBalance,
          createdAt: now,
          updatedAt: now,
          syncStatus: 'pending_insert'
        };
        await customerRepository.insert(newCustomer);
        addCustomer(newCustomer);
      }
      queryClient.invalidateQueries({ queryKey: CUSTOMER_QUERY_KEY });
      resetForm();
      onNavigate('list');
    } catch (e: any) {
      console.error(e);
      Alert.alert('Failed to save customer', e?.message);
    }
  });

  return (
    <Modal transparent visible animationType="fade">
      <View style={[styles.backdrop, isMobile && { padding: 8 }]}>
        <View style={[styles.modalContainer, isMobile && { width: '96%', maxHeight: '95%' }]}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{customerId ? 'Edit Customer' : 'Add Customer'}</Text>
            <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
              <X size={16} color="white" />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={[styles.content, isMobile && { padding: 14 }]}>
            {/* Form Fields */}
            <View style={[styles.row, isMobile && { flexDirection: 'column', marginHorizontal: 0, gap: 12 }]}>
              <View style={[styles.halfCol, isMobile && { paddingHorizontal: 0 }]}>
                <Text style={styles.label}>First Name <Text style={styles.asterisk}>*</Text></Text>
                <TextInput style={styles.input} value={firstName} onChangeText={setFirstName} />
              </View>
              <View style={[styles.halfCol, isMobile && { paddingHorizontal: 0 }]}>
                <Text style={styles.label}>Last Name</Text>
                <TextInput style={styles.input} value={lastName} onChangeText={setLastName} />
              </View>
            </View>

            <View style={styles.fullCol}>
              <Text style={styles.label}>Email</Text>
              <TextInput style={styles.input} value={email} onChangeText={setEmail} keyboardType="email-address" />
            </View>

            <View style={styles.fullCol}>
              <Text style={styles.label}>Phone</Text>
              <TextInput style={styles.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
            </View>

            <View style={styles.fullCol}>
              <Text style={styles.label}>Address</Text>
              <TextInput style={styles.input} value={address} onChangeText={setAddress} />
            </View>

            <View style={[styles.row, isMobile && { flexDirection: 'column', marginHorizontal: 0, gap: 12 }]}>
              <View style={[styles.halfCol, isMobile && { paddingHorizontal: 0 }]}>
                <Text style={styles.label}>City</Text>
                <TextInput style={styles.input} value={city} onChangeText={setCity} />
              </View>
              <View style={[styles.halfCol, isMobile && { paddingHorizontal: 0 }]}>
                <Text style={styles.label}>State</Text>
                <TextInput style={styles.input} value={state} onChangeText={setState} />
              </View>
            </View>

            <View style={[styles.row, isMobile && { flexDirection: 'column', marginHorizontal: 0, gap: 12 }]}>
              <View style={[styles.halfCol, isMobile && { paddingHorizontal: 0 }]}>
                <Text style={styles.label}>Country</Text>
                <TextInput style={styles.input} value={country} onChangeText={setCountry} />
              </View>
              <View style={[styles.halfCol, isMobile && { paddingHorizontal: 0 }]}>
                <Text style={styles.label}>Postal Code</Text>
                <TextInput style={styles.input} value={postalCode} onChangeText={setPostalCode} />
              </View>
            </View>

            <View style={styles.fullCol}>
              <Text style={styles.label}>GSTIN</Text>
              <TextInput style={styles.input} value={gstin} onChangeText={setGstin} autoCapitalize="characters" />
            </View>

            {can('customers:adjust_balance') && (
              <OpeningBalanceField
                value={opening}
                onChange={setOpening}
                dueLabel="Customer owes us"
                advanceLabel="We owe the customer (advance)"
                labelStyle={styles.label}
                inputStyle={styles.input}
              />
            )}

            {/* Status Toggle */}
            <View style={styles.statusRow}>
              <Text style={styles.statusLabel}>Status</Text>
              <TouchableOpacity 
                style={[styles.toggle, isActive ? styles.toggleActive : null]}
                onPress={() => setIsActive(!isActive)}
              >
                <View style={[styles.toggleThumb, isActive ? styles.toggleThumbActive : null]} />
              </TouchableOpacity>
            </View>
          </ScrollView>

          {/* Footer Actions */}
          <View style={[styles.footer, isMobile && { flexDirection: 'column-reverse', gap: 8 }]}>
            <TouchableOpacity 
              style={[styles.cancelBtn, isMobile && { width: '100%', alignItems: 'center' }]} 
              onPress={handleClose}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={[styles.submitBtn, isMobile && { width: '100%', alignItems: 'center' }]} 
              onPress={handleSave}
            >
              <Text style={styles.submitBtnText}>{customerId ? 'Save Customer' : 'Add Customer'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { 
    flex: 1, 
    backgroundColor: 'rgba(0,0,0,0.4)', 
    justifyContent: 'center', 
    alignItems: 'center',
    padding: 16
  },
  modalContainer: {
    backgroundColor: '#fff',
    borderRadius: 8,
    width: '100%',
    maxWidth: 600,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
  },
  closeButton: {
    backgroundColor: 'red',
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: 24,
  },
  row: {
    flexDirection: 'row',
    marginHorizontal: -8,
    marginBottom: 16,
  },
  halfCol: {
    flex: 1,
    paddingHorizontal: 8,
  },
  fullCol: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    color: '#333',
    marginBottom: 6,
    fontWeight: '500',
  },
  asterisk: {
    color: 'red',
  },
  input: {
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 6,
    paddingHorizontal: 12,
    height: 40,
    backgroundColor: '#fff',
    ...(Platform.OS === 'web' && { outlineStyle: 'none' } as any),
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#eee',
    marginTop: 8,
  },
  statusLabel: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
  toggle: {
    width: 44,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#ccc',
    padding: 2,
  },
  toggleActive: {
    backgroundColor: '#10B981',
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'white',
  },
  toggleThumbActive: {
    transform: [{ translateX: 20 }],
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#eee',
    gap: 12,
  },
  cancelBtn: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
  },
  cancelBtnText: {
    color: 'white',
    fontWeight: '500',
  },
  submitBtn: {
    backgroundColor: '#F97316',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 6,
  },
  submitBtnText: {
    color: 'white',
    fontWeight: '500',
  }
});



