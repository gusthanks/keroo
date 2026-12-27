import React from 'react';
import { db } from '../../db';
import { useTranslation } from '../../i18n';
import type { SplitParty, SupportedCurrency } from '../../types';
import { formatCurrency } from '../../core/currency';
import { getLocalTodayISO } from '../../core/dates';
import { createSettlement, type BilateralSummary } from '../../core/split';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

export interface SettleDialogProps {
  currency: SupportedCurrency;
  contact: SplitParty;
  /** Summary with the user as side A and the contact as side B. */
  balance: BilateralSummary;
  onClose: () => void;
}

/** Settles the whole balance with a contact, bringing it to zero. Mount it only while open. */
export const SettleDialog: React.FC<SettleDialogProps> = ({ currency, contact, balance, onClose }) => {
  const { t, language } = useTranslation();

  const handleSettle = async () => {
    if (balance.direction === 'SETTLED') return;
    const userOwes = balance.direction === 'A_OWES_B';
    await db.split_settlements.add(
      createSettlement(
        userOwes ? 'USER' : contact.id,
        userOwes ? contact.id : 'USER',
        balance.settlementAmountCents,
        getLocalTodayISO(),
        // Saved in the active language and not translated again later.
        t('split.settle_note', { name: contact.name })
      )
    );
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('split.settle_balance')}
      subtitle={t('split.settle_modal_subtitle', { name: contact.name })}
      maxWidth="md"
    >
      <div className="space-y-4">
        <p className="text-sm text-text-secondary leading-relaxed">
          {t('split.settle_desc_pre')}{' '}
          <strong className="text-text-primary tabular-nums">
            {formatCurrency(balance.settlementAmountCents, currency, language)}
          </strong>
          {t('split.settle_desc_post', { amount: formatCurrency(0, currency, language) })}
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={handleSettle}>
            {t('split.confirm_settle')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
