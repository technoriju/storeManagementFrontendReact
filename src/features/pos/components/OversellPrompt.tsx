import React from 'react';
import { SweetConfirmModal } from '../../../shared/components/feedback/SweetConfirmModal';

export interface OversellPromptState {
  lines: string[]; // from describeShortages()
  allowed: boolean; // user has sales:oversell
}

interface Props {
  state: OversellPromptState | null;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * Shown when a sale needs more than the stock on this device (SAL-09).
 * With sales:oversell: "Sell anyway" / "Change quantity". Without: blocked, Dismiss only.
 */
export const OversellPrompt: React.FC<Props> = ({ state, onConfirm, onClose }) => (
  <SweetConfirmModal
    visible={!!state}
    type="warning"
    title="Not enough stock"
    subtitle="This sale needs more than the stock on this device. Stock will show negative until a purchase or stock adjustment is entered."
    sideEffects={(state?.lines || []).map((title) => ({ icon: 'stock' as const, title }))}
    errorMessage={
      state && !state.allowed
        ? `Not enough stock:\n${state.lines.join('\n')}\n\nReduce the quantity, or ask a user with oversell permission to complete this sale.`
        : null
    }
    confirmText="Sell anyway"
    cancelText="Change quantity"
    onConfirm={onConfirm}
    onClose={onClose}
  />
);
