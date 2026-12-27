import React, { useState } from 'react';
import { db } from '../../db';
import { useTranslation } from '../../i18n';
import type { SplitExpense, SplitParty, SupportedCurrency } from '../../types';
import { parseCurrencyToCents } from '../../core/currency';
import { getLocalTodayISO } from '../../core/dates';
import { split50_50 } from '../../core/split';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';

export interface SharedExpenseDialogProps {
  currency: SupportedCurrency;
  contact: SplitParty;
  isOpen: boolean;
  onClose: () => void;
}

/** Records an expense split in half with a contact. Keep it mounted: what was typed survives closing. */
export const SharedExpenseDialog: React.FC<SharedExpenseDialogProps> = ({
  currency,
  contact,
  isOpen,
  onClose,
}) => {
  const { t, language } = useTranslation();
  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [paidBy, setPaidBy] = useState('USER');
  const [date, setDate] = useState(getLocalTodayISO());

  // The next expense starts as paid by the user again.
  const close = () => {
    setPaidBy('USER');
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalCents = parseCurrencyToCents(amountText, { locale: language, currency });
    if (totalCents <= 0 || !description.trim()) return;

    const shares = split50_50(totalCents, paidBy, contact.id);

    const expense: SplitExpense = {
      id: crypto.randomUUID(),
      description: description.trim(),
      totalAmountCents: totalCents,
      currency,
      date,
      paidByPartyId: paidBy,
      splitMethod: 'equal_50_50',
      shares,
      createdAt: new Date().toISOString(),
    };

    await db.split_expenses.add(expense);

    setDescription('');
    setAmountText('');
    close();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={t('split.expense_modal_title', { name: contact.name })}
      subtitle={t('split.expense_modal_subtitle')}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label={t('split.expense_desc_label')}
          placeholder={t('split.expense_desc_placeholder')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t('split.total_label')}
            placeholder={t('common.amount_placeholder')}
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            required
          />

          <Input
            type="date"
            label={t('split.expense_date_label')}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-text-primary">{t('split.who_paid')}</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPaidBy('USER')}
              className={`p-2.5 rounded-xl border text-xs font-medium transition-colors ${
                paidBy === 'USER'
                  ? 'border-brand bg-brand-subtle text-brand-text'
                  : 'border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              {t('split.i_paid')}
            </button>
            <button
              type="button"
              onClick={() => setPaidBy(contact.id)}
              className={`p-2.5 rounded-xl border text-xs font-medium transition-colors ${
                paidBy !== 'USER'
                  ? 'border-brand bg-brand-subtle text-brand-text'
                  : 'border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              {t('split.contact_paid', { name: contact.name })}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary">
            {t('split.save_split')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
