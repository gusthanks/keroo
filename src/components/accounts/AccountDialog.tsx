import React, { useState } from 'react';
import { db } from '../../db';
import { useTranslation } from '../../i18n';
import type { Account, AccountType, SupportedCurrency } from '../../types';
import { parseCurrencyToCents } from '../../core/currency';
import { getCurrencySymbol, parseDayOfMonth } from '../../core/accountForms';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';
import { SelectField } from '../common/SelectField';

export interface AccountDialogProps {
  currency: SupportedCurrency;
  isOpen: boolean;
  onClose: () => void;
}

/** Creates an account or card. Keep it mounted: what was typed survives closing the dialog. */
export const AccountDialog: React.FC<AccountDialogProps> = ({ currency, isOpen, onClose }) => {
  const { t, language } = useTranslation();
  const currencySymbol = getCurrencySymbol(currency, language);

  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('checking');
  const [balanceText, setBalanceText] = useState('0,00');
  const [closingDayText, setClosingDayText] = useState('');
  const [dueDayText, setDueDayText] = useState('');
  const [limitText, setLimitText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);

    let balanceCents: number;
    try {
      balanceCents = parseCurrencyToCents(balanceText, { locale: language, currency });
    } catch {
      setError(t('accounts.err_invalid_value'));
      return;
    }

    const nowIso = new Date().toISOString();
    let acc: Account;

    if (type === 'credit_card') {
      const closingDay = parseDayOfMonth(closingDayText);
      const dueDay = parseDayOfMonth(dueDayText);
      if (closingDay === null || dueDay === null) {
        setError(t('accounts.err_days'));
        return;
      }
      let creditLimitCents: number | undefined;
      if (limitText.trim()) {
        try {
          creditLimitCents = parseCurrencyToCents(limitText, {
            locale: language,
            currency,
            allowNegative: false,
          });
        } catch {
          setError(t('accounts.err_limit_negative'));
          return;
        }
      }
      // Entered amount = current card debt → stored as a negative balance
      acc = {
        id: crypto.randomUUID(),
        name: name.trim(),
        type,
        currency,
        initialBalanceCents: 0,
        currentBalanceCents: -Math.abs(balanceCents),
        creditLimitCents,
        closingDay,
        dueDay,
        isArchived: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    } else {
      if (balanceCents < 0) {
        setError(t('accounts.err_balance_negative'));
        return;
      }
      acc = {
        id: crypto.randomUUID(),
        name: name.trim(),
        type,
        currency,
        initialBalanceCents: balanceCents,
        currentBalanceCents: balanceCents,
        isArchived: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    }

    try {
      await db.accounts.add(acc);
    } catch (err: any) {
      setError(err?.message || t('accounts.err_create'));
      return;
    }
    setName('');
    setBalanceText('0,00');
    setClosingDayText('');
    setDueDayText('');
    setLimitText('');
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('accounts.modal_account_title')}
      subtitle={t('accounts.modal_account_subtitle')}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label={t('accounts.account_name_label')}
          placeholder={t('accounts.account_name_placeholder')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />

        <SelectField
          label={t('accounts.account_type_label')}
          value={type}
          onChange={(e) => setType(e.target.value as AccountType)}
        >
          <option value="checking">{t('accounts.type_option.checking')}</option>
          <option value="savings">{t('accounts.type_option.savings')}</option>
          <option value="credit_card">{t('accounts.type_option.credit_card')}</option>
          <option value="investment">{t('accounts.type_option.investment')}</option>
          <option value="cash">{t('accounts.type_option.cash')}</option>
        </SelectField>

        <Input
          label={
            type === 'credit_card'
              ? t('accounts.open_statement_label', { symbol: currencySymbol })
              : t('accounts.initial_balance_label', { symbol: currencySymbol })
          }
          placeholder={t('common.amount_placeholder')}
          inputMode="decimal"
          value={balanceText}
          onChange={(e) => setBalanceText(e.target.value)}
        />

        {type === 'credit_card' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              type="number"
              min={1}
              max={31}
              label={t('accounts.closing_day_label')}
              value={closingDayText}
              onChange={(e) => setClosingDayText(e.target.value)}
              required
            />
            <Input
              type="number"
              min={1}
              max={31}
              label={t('accounts.due_day_label')}
              value={dueDayText}
              onChange={(e) => setDueDayText(e.target.value)}
              required
            />
            <Input
              label={t('accounts.limit_label', { symbol: currencySymbol })}
              placeholder={t('common.amount_placeholder')}
              inputMode="decimal"
              value={limitText}
              onChange={(e) => setLimitText(e.target.value)}
            />
          </div>
        )}

        {error && (
          <p className="text-xs text-danger font-medium" role="alert">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary">
            {t('accounts.create_account')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
