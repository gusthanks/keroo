import React from 'react';
import { db } from '../../db';
import { useTranslation } from '../../i18n';
import type { SplitExpense, SplitSettlement, SupportedCurrency } from '../../types';
import { parseCurrencyToCents } from '../../core/currency';
import { split50_50 } from '../../core/split';
import { EditDialog, centsToText } from '../common/EditDialog';

export interface EntryEditDialogProps {
  currency: SupportedCurrency;
  /** The entry to correct: exactly one of the two is given. */
  expense?: SplitExpense;
  settlement?: SplitSettlement;
  onClose: () => void;
}

/** Corrects or removes a shared expense or a settlement. Mount it only while open. */
export const EntryEditDialog: React.FC<EntryEditDialogProps> = ({
  currency,
  expense,
  settlement,
  onClose,
}) => {
  const { t, language } = useTranslation();

  const record = expense ?? settlement;
  if (!record) return null;
  const total = expense ? expense.totalAmountCents : settlement!.amountCents;

  return (
    <EditDialog
      title={t('manage.edit', { name: expense?.description ?? t('split.settlement_default') })}
      fields={[
        ...(expense ? [{ key: 'description', label: t('common.description'), value: expense.description }] : []),
        { key: 'amount', label: t('split.total_label'), type: 'money' as const, value: centsToText(total, language) },
        { key: 'date', label: t('common.date'), type: 'date' as const, value: record.date },
      ]}
      onClose={onClose}
      onSave={async (v) => {
        const cents = parseCurrencyToCents(v.amount, { locale: language, currency });
        if (cents <= 0) return t('manage.err_value');
        if (!expense) {
          await db.split_settlements.update(record.id, { amountCents: cents, date: v.date });
          return;
        }
        const other = expense.shares.find((s) => s.partyId !== 'USER')?.partyId;
        if (!v.description.trim() || !other) return t('manage.err_value');
        await db.split_expenses.update(record.id, {
          description: v.description.trim(),
          totalAmountCents: cents,
          date: v.date,
          // The amount only changes the shares when it changes.
          ...(cents === total
            ? {}
            : { shares: split50_50(cents, expense.paidByPartyId, other), splitMethod: 'equal_50_50' as const }),
        });
      }}
      onDelete={() => (expense ? db.split_expenses.delete(record.id) : db.split_settlements.delete(record.id))}
    />
  );
};
