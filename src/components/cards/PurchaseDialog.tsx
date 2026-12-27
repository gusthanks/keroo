import React, { useState } from 'react';
import { db } from '../../db';
import { isLedgerError } from '../../db/ledger';
import { addInstallmentPurchase } from '../../db/records';
import { useTranslation } from '../../i18n';
import type { Account, InterestType, SupportedCurrency } from '../../types';
import { createInstallmentPlan } from '../../core/installments';
import { parseCurrencyToCents } from '../../core/currency';
import { getLocalTodayISO } from '../../core/dates';
import { parsePercentInput } from '../../core/accountForms';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';
import { SelectField } from '../common/SelectField';

export interface PurchaseDialogProps {
  currency: SupportedCurrency;
  cards: Account[];
  isOpen: boolean;
  onClose: () => void;
}

/** Records an installment purchase, with or without interest. Keep it mounted: what was typed survives closing. */
export const PurchaseDialog: React.FC<PurchaseDialogProps> = ({ currency, cards, isOpen, onClose }) => {
  const { t, language } = useTranslation();
  const [cardId, setCardId] = useState('');
  const [description, setDescription] = useState('');
  const [amountText, setAmountText] = useState('');
  const [numInstallments, setNumInstallments] = useState<number>(3);
  const [purchaseDate, setPurchaseDate] = useState(getLocalTodayISO());
  const [interestType, setInterestType] = useState<InterestType>('none');
  const [rateText, setRateText] = useState('1,99');
  const [rateError, setRateError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The next purchase starts from the first card again.
  const close = () => {
    setCardId('');
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRateError(null);
    setError(null);
    const principalCents = parseCurrencyToCents(amountText, { locale: language, currency });
    if (principalCents <= 0) return;

    const targetCard =
      cards.find((c) => c.id === cardId) || cards[0];
    if (!targetCard) return;

    // No silent 10/17 defaults: the statement cycle must be configured on the card
    if (!targetCard.closingDay || !targetCard.dueDay) {
      setError(t('credit_cards.err_no_cycle'));
      return;
    }
    const closingDay = targetCard.closingDay;
    const dueDay = targetCard.dueDay;

    let rate: number | undefined;
    if (interestType === 'compound_monthly') {
      const percent = parsePercentInput(rateText);
      if (percent === null || !(percent > 0)) {
        setRateError(t('credit_cards.err_rate'));
        return;
      }
      rate = percent / 100;
    }

    const plan = createInstallmentPlan({
      accountId: targetCard.id,
      description: description.trim(),
      principalCents,
      totalInstallments: numInstallments,
      purchaseDate,
      closingDay,
      dueDay,
      interestType,
      monthlyInterestRate: rate,
    });

    try {
      await addInstallmentPurchase(
        db,
        plan,
        // Saved in the active language, with the same wording as the demo data.
        t('credit_cards.installment_note', {
          index: 1,
          total: numInstallments,
          description: description.trim(),
        })
      );
    } catch (err) {
      setError(isLedgerError(err) ? t('credit_cards.err_card_not_found') : t('credit_cards.err_save'));
      return;
    }

    // Reset Form
    setDescription('');
    setAmountText('');
    setNumInstallments(3);
    close();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={t('credit_cards.modal_title')}
      subtitle={t('credit_cards.modal_subtitle')}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label={t('credit_cards.desc_label')}
          placeholder={t('credit_cards.desc_placeholder')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t('credit_cards.principal_label')}
            placeholder={t('common.amount_placeholder')}
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            required
          />
          <SelectField
            label={t('credit_cards.num_installments_label')}
            value={numInstallments}
            onChange={(e) => setNumInstallments(parseInt(e.target.value, 10))}
          >
            {[1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24].map((n) => (
              <option key={n} value={n}>
                {n}x {n === 1 ? t('credit_cards.upfront_hint') : ''}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            label={t('accounts.type.credit_card')}
            value={cardId}
            onChange={(e) => setCardId(e.target.value)}
          >
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {t('credit_cards.card_option', { name: c.name, day: c.closingDay ?? '—' })}
              </option>
            ))}
          </SelectField>

          <Input
            type="date"
            label={t('credit_cards.purchase_date_label')}
            value={purchaseDate}
            onChange={(e) => setPurchaseDate(e.target.value)}
            required
          />
        </div>

        <div className="space-y-2 pt-2 border-t border-border-subtle">
          <label className="text-xs font-medium text-text-primary block">
            {t('credit_cards.interest_type_label')}
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setInterestType('none')}
              className={`p-2.5 rounded-xl border text-xs font-medium transition-colors ${
                interestType === 'none'
                  ? 'border-brand bg-brand-subtle text-brand-text'
                  : 'border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              {t('credit_cards.interest_none_button')}
            </button>
            <button
              type="button"
              onClick={() => setInterestType('compound_monthly')}
              className={`p-2.5 rounded-xl border text-xs font-medium transition-colors ${
                interestType === 'compound_monthly'
                  ? 'border-warning bg-warning-subtle text-warning'
                  : 'border-border-subtle text-text-secondary hover:text-text-primary'
              }`}
            >
              {t('credit_cards.interest_monthly_button')}
            </button>
          </div>

          {interestType === 'compound_monthly' && (
            <Input
              label={t('credit_cards.rate_label')}
              placeholder={t('credit_cards.rate_placeholder')}
              inputMode="decimal"
              value={rateText}
              onChange={(e) => setRateText(e.target.value)}
              error={rateError ?? undefined}
              helperText={t('credit_cards.rate_helper')}
            />
          )}
        </div>

        {error && (
          <p className="text-xs text-danger font-medium" role="alert">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary">
            {t('credit_cards.save_button')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
