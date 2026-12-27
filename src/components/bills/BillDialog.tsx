import React, { useState } from 'react';
import { db } from '../../db';
import { ensureAccount } from '../../db/records';
import { useTranslation } from '../../i18n';
import { accountDefaults } from '../../i18n/accountDefaults';
import type { Account, Category, RecurringBill, SubscriptionCadence, SupportedCurrency } from '../../types';
import { BILL_CADENCES, getCurrencySymbol } from '../../core/accountForms';
import { parseCurrencyToCents } from '../../core/currency';
import { getLocalTodayISO, splitISODate } from '../../core/dates';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';
import { SelectField } from '../common/SelectField';

export interface BillDialogProps {
  currency: SupportedCurrency;
  accounts: Account[];
  categories: Category[];
  isOpen: boolean;
  onClose: () => void;
}

/** Creates a recurring bill. Keep it mounted: what was typed survives closing the dialog. */
export const BillDialog: React.FC<BillDialogProps> = ({
  currency,
  accounts,
  categories,
  isOpen,
  onClose,
}) => {
  const { t, language } = useTranslation();
  const currencySymbol = getCurrencySymbol(currency, language);

  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [cadence, setCadence] = useState<SubscriptionCadence>('monthly');
  const [startDate, setStartDate] = useState(getLocalTodayISO());
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Every cadence is anchored on the day of the start date, so the two can never disagree.
  const anchorDay = splitISODate(startDate)?.day ?? null;

  // The next bill starts from the first account and category again.
  const close = () => {
    setAccountId('');
    setCategoryId('');
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseCurrencyToCents(amountText, { locale: language, currency });
    if (amountCents <= 0 || !name.trim()) return;
    if (anchorDay === null) {
      setError(t('subscriptions.err_invalid_start'));
      return;
    }

    const accId = accountId || accounts[0]?.id || (await ensureAccount(db, 'pix', accountDefaults(t, currency))).id;
    const catId = categoryId || (categories[0]?.id ?? '');

    const newBill: RecurringBill = {
      id: crypto.randomUUID(),
      name: name.trim(),
      amountCents,
      currency,
      cadence,
      anchorDay,
      startDate,
      nextDueDate: startDate,
      paymentStatus: 'UPCOMING_SAFE',
      categoryId: catId,
      paymentAccountId: accId,
      isActive: true,
      autoRenew: true,
      reminderDaysBefore: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      await db.recurring_bills.add(newBill);
    } catch (err: any) {
      setError(err?.message || t('subscriptions.err_save'));
      return;
    }
    setError(null);

    // Reset Form
    setName('');
    setAmountText('');
    close();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={t('subscriptions.new_subscription')}
      subtitle={t('subscriptions.modal_subtitle')}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label={t('subscriptions.name_label')}
          placeholder={t('subscriptions.name_placeholder')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t('common.amount_with_symbol', { symbol: currencySymbol })}
            placeholder={t('common.amount_placeholder')}
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            required
          />
          <SelectField
            label={t('subscriptions.cadence_label')}
            value={cadence}
            onChange={(e) => setCadence(e.target.value as SubscriptionCadence)}
          >
            {BILL_CADENCES.map((c) => (
              <option key={c} value={c}>
                {t(`subscriptions.cadence.${c}`)}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            type="date"
            label={t('subscriptions.start_date_label')}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            helperText={
              anchorDay !== null
                ? t('subscriptions.anchor_helper', { day: anchorDay })
                : undefined
            }
            required
          />
        </div>

        {error && (
          <p className="text-xs text-danger font-medium" role="alert">
            {error}
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            label={t('subscriptions.pay_account_label')}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </SelectField>

          <SelectField
            label={t('common.category')}
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary">
            {t('subscriptions.save_button')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
