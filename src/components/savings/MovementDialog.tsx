import React, { useRef, useState } from 'react';
import { db } from '../../db';
import { isLedgerError } from '../../db/ledger';
import { ensureAccount, moveGoalMoney } from '../../db/records';
import { useTranslation } from '../../i18n';
import { accountDefaults } from '../../i18n/accountDefaults';
import type { Account, PiggyBank, SupportedCurrency } from '../../types';
import { formatCurrency, parseCurrencyToCents } from '../../core/currency';
import { getLocalTodayISO } from '../../core/dates';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';
import { SelectField } from '../common/SelectField';

export interface MovementDialogProps {
  currency: SupportedCurrency;
  accounts: Account[];
  /** Goal the money goes to or comes from; null keeps the dialog closed. */
  goal: PiggyBank | null;
  action: 'deposit' | 'withdraw';
  onClose: () => void;
  onDeposited: (goalId: string) => void;
}

/** Puts money in a savings goal or takes it out. Keep it mounted: what was typed survives closing. */
export const MovementDialog: React.FC<MovementDialogProps> = ({
  currency,
  accounts,
  goal,
  action,
  onClose,
  onDeposited,
}) => {
  const { t, language } = useTranslation();
  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const close = () => {
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal) return;
    // Ignore double submits while the previous write is still running.
    if (submittingRef.current) return;
    setError(null);

    const cents = parseCurrencyToCents(amountText, { locale: language, currency });
    if (cents <= 0) return;

    const accId = accountId || (await ensureAccount(db, 'pix', accountDefaults(t, currency))).id;
    const isDeposit = action === 'deposit';

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await moveGoalMoney(db, goal.id, {
        accountId: accId,
        amountCents: cents,
        deposit: isDeposit,
        date: getLocalTodayISO(),
        // Saved in the active language and not translated again later.
        note: (name) => t(isDeposit ? 'piggy_banks.deposit_note' : 'piggy_banks.withdraw_note', { name }),
      });
    } catch (err) {
      if (isLedgerError(err) && err.code === 'GOAL_WOULD_GO_NEGATIVE') {
        setError(t('piggy_banks.err_exceeds', { amount: formatCurrency(goal.savedCents, currency, language) }));
      } else {
        console.error(err);
        setError(t('piggy_banks.err_generic'));
      }
      return;
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }

    if (isDeposit) onDeposited(goal.id);
    setAmountText('');
    onClose();
  };

  return (
    <Modal
      isOpen={goal !== null}
      onClose={close}
      title={
        action === 'deposit'
          ? t('piggy_banks.deposit_title', { name: goal?.name ?? '' })
          : t('piggy_banks.withdraw_title', { name: goal?.name ?? '' })
      }
      subtitle={
        action === 'deposit'
          ? t('piggy_banks.deposit_subtitle')
          : t('piggy_banks.withdraw_subtitle')
      }
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label={
            action === 'deposit'
              ? t('piggy_banks.deposit_amount_label')
              : t('piggy_banks.withdraw_amount_label')
          }
          placeholder={t('common.amount_placeholder')}
          inputMode="decimal"
          value={amountText}
          onChange={(e) => {
            setAmountText(e.target.value);
            setError(null);
          }}
          required
        />

        {error && (
          <p role="alert" data-testid="piggy-movement-error" className="text-xs font-medium text-danger">
            {error}
          </p>
        )}

        <SelectField
          label={action === 'deposit' ? t('piggy_banks.take_from_account') : t('piggy_banks.put_in_account')}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({formatCurrency(a.currentBalanceCents, a.currency || currency, language)})
            </option>
          ))}
        </SelectField>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {action === 'deposit'
              ? t('piggy_banks.confirm_deposit')
              : t('piggy_banks.confirm_withdraw')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
