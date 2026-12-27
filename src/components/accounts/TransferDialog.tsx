import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { db } from '../../db';
import { removeEntry } from '../../db/records';
import { useTranslation } from '../../i18n';
import type { Account, SupportedCurrency, Transaction } from '../../types';
import { formatCurrency } from '../../core/currency';
import { formatDateForLocale } from '../../core/dates';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { ledgerErrorMessage } from './ledgerErrorMessage';

export interface TransferDialogProps {
  currency: SupportedCurrency;
  transfer: Transaction;
  accountMap: Map<string, Account>;
  onClose: () => void;
}

/** Shows a transfer and removes both of its sides together. Mount it only while open. */
export const TransferDialog: React.FC<TransferDialogProps> = ({ currency, transfer, accountMap, onClose }) => {
  const { t, language } = useTranslation();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The first press arms the button, the second one deletes.
  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await removeEntry(db, transfer.id);
    } catch (err) {
      setError(ledgerErrorMessage(err, t));
      return;
    }
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t('common.tx_type.transfer')}
      subtitle={t('accounts.transfer_detail_subtitle')}
      maxWidth="sm"
    >
      <div className="space-y-4">
        <dl className="text-xs space-y-2">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-secondary">{t('accounts.transfer_from_label')}</dt>
            <dd className="font-medium text-text-primary truncate">
              {accountMap.get(
                transfer.transferDirection === 'out'
                  ? transfer.accountId
                  : transfer.transferAccountId || ''
              )?.name || t('common.account')}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-secondary">{t('accounts.transfer_to_label')}</dt>
            <dd className="font-medium text-text-primary truncate">
              {accountMap.get(
                transfer.transferDirection === 'out'
                  ? transfer.transferAccountId || ''
                  : transfer.accountId
              )?.name || t('common.account')}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-secondary">{t('common.date')}</dt>
            <dd className="tabular-nums text-text-primary">
              {formatDateForLocale(transfer.date, language)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-text-secondary">{t('common.value')}</dt>
            <dd className="tabular-nums font-semibold text-text-primary">
              {formatCurrency(
                transfer.amountCents,
                accountMap.get(transfer.accountId)?.currency || currency,
                language
              )}
            </dd>
          </div>
        </dl>

        {error && (
          <p role="alert" className="text-xs text-danger font-medium">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-2.5 pt-2">
          <Button
            variant={confirmDelete ? 'danger' : 'ghost'}
            size="sm"
            data-testid="transfer-delete"
            onClick={handleDelete}
            leadingIcon={<Trash2 className="w-3.5 h-3.5" />}
          >
            {confirmDelete ? t('accounts.delete_confirm') : t('accounts.delete_transfer')}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
