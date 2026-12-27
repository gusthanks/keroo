import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Trash2 } from 'lucide-react';
import { db } from '../../db';
import { addTransaction, createTransfer, updateTransaction } from '../../db/ledger';
import { ensureAccount, removeEntry } from '../../db/records';
import { useTranslation } from '../../i18n';
import { accountDefaults } from '../../i18n/accountDefaults';
import type { Account, Category, SupportedCurrency, Transaction, TransactionType } from '../../types';
import { formatCurrency, parseCurrencyToCents } from '../../core/currency';
import { applyAutoRules } from '../../core/autoRules';
import { getLocalTodayISO } from '../../core/dates';
import { getCurrencySymbol } from '../../core/accountForms';
import { Button } from '../common/Button';
import { centsToText } from '../common/EditDialog';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';
import { SelectField } from '../common/SelectField';
import { ledgerErrorMessage } from './ledgerErrorMessage';

export interface TransactionDialogProps {
  currency: SupportedCurrency;
  accounts: Account[];
  categories: Category[];
  /** Row to correct (plain income or expense); null to create one. */
  editing: Transaction | null;
  /** Account preselected for a new row. */
  defaultAccountId: string;
  onClose: () => void;
}

/** Creates income, expenses and transfers, and corrects plain rows. Mount it only while open. */
export const TransactionDialog: React.FC<TransactionDialogProps> = ({
  currency,
  accounts,
  categories,
  editing,
  defaultAccountId,
  onClose,
}) => {
  const { t, language } = useTranslation();
  const currencySymbol = getCurrencySymbol(currency, language);
  const autoRules = useLiveQuery(() => db.auto_rules.toArray(), [], []);

  const [payee, setPayee] = useState(editing?.payee ?? '');
  const [amountText, setAmountText] = useState(editing ? centsToText(editing.amountCents, language) : '');
  const [date, setDate] = useState(editing?.date ?? getLocalTodayISO());
  const [type, setType] = useState<TransactionType>(editing?.type ?? 'expense');
  const [accountId, setAccountId] = useState(editing?.accountId ?? defaultAccountId);
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [autoRuleApplied, setAutoRuleApplied] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Instant Auto-Rules Evaluation on Payee input
  const handlePayeeChange = (val: string) => {
    setPayee(val);
    if (!val.trim()) {
      setAutoRuleApplied(null);
      return;
    }

    const cents = parseCurrencyToCents(amountText, { locale: language, currency });
    const applied = applyAutoRules(
      {
        payee: val,
        amountCents: cents,
        accountId: accountId || (accounts[0]?.id ?? ''),
        date,
        type,
        categoryId: categoryId || null,
        notes,
        status: 'cleared',
      },
      autoRules,
      'first_match_stop'
    );

    if (applied.categoryId && applied.categoryId !== categoryId) {
      setCategoryId(applied.categoryId);
      setAutoRuleApplied(applied.appliedRuleNames?.[0] || t('accounts.auto_rule_fallback'));
    }
  };

  // Submit the transaction form: create, edit or transfer
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let amountCents = 0;
    try {
      amountCents = parseCurrencyToCents(amountText, { locale: language, currency });
    } catch {
      amountCents = 0;
    }
    if (amountCents <= 0) {
      setError(t('accounts.err_invalid_value'));
      return;
    }

    if (type === 'transfer' && accounts.length < 2) {
      setError(t('accounts.ledger_err.SAME_ACCOUNT'));
      return;
    }

    try {
      const accId =
        accountId || accounts[0]?.id || (await ensureAccount(db, 'pix', accountDefaults(t, currency))).id;
      if (editing) {
        await updateTransaction(db, editing.id, {
          accountId: accId,
          date,
          amountCents,
          type: type === 'income' ? 'income' : 'expense',
          categoryId: categoryId || null,
          payee,
          notes,
        });
      } else if (type === 'transfer') {
        const toId = toAccountId || accounts.find((a) => a.id !== accId)?.id || '';
        await createTransfer(db, {
          fromAccountId: accId,
          toAccountId: toId || accId,
          amountCents,
          date,
          description: payee,
          notes,
        });
      } else {
        await addTransaction(db, {
          accountId: accId,
          date,
          amountCents,
          type: type === 'income' ? 'income' : 'expense',
          categoryId: categoryId || null,
          payee,
          notes,
        });
      }
    } catch (err) {
      setError(ledgerErrorMessage(err, t));
      return;
    }

    onClose();
  };

  // Delete asks twice: the first press arms the button, the second one removes the row.
  const handleDelete = async (tx: Transaction) => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await removeEntry(db, tx.id);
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
      title={editing ? t('accounts.edit_transaction') : t('accounts.new_transaction')}
      subtitle={editing ? t('accounts.tx_edit_subtitle') : t('accounts.tx_modal_subtitle')}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          className={`grid ${editing ? 'grid-cols-2' : 'grid-cols-3'} gap-2 p-1 bg-surface-muted/50 rounded-xl`}
        >
          <button
            type="button"
            onClick={() => setType('expense')}
            className={`py-1.5 text-xs font-medium rounded-lg transition-colors ${
              type === 'expense'
                ? 'bg-surface-card text-danger shadow-xs'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {t('common.tx_type.expense')}
          </button>
          <button
            type="button"
            onClick={() => setType('income')}
            className={`py-1.5 text-xs font-medium rounded-lg transition-colors ${
              type === 'income'
                ? 'bg-surface-card text-success shadow-xs'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            {t('common.tx_type.income')}
          </button>
          {!editing && (
            <button
              type="button"
              onClick={() => setType('transfer')}
              data-testid="tx-type-transfer"
              className={`py-1.5 text-xs font-medium rounded-lg transition-colors ${
                type === 'transfer'
                  ? 'bg-surface-card text-brand shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {t('common.tx_type.transfer')}
            </button>
          )}
        </div>

        {type === 'transfer' ? (
          <>
            <p className="text-[11px] text-text-secondary leading-relaxed">{t('accounts.transfer_hint')}</p>
            <Input
              label={t('accounts.transfer_description_label')}
              placeholder={t('accounts.transfer_description_placeholder')}
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
            />
          </>
        ) : (
          <Input
            label={t('common.payee_description')}
            placeholder={t('accounts.payee_placeholder')}
            value={payee}
            onChange={(e) => handlePayeeChange(e.target.value)}
            required
            helperText={
              autoRuleApplied ? t('accounts.auto_categorized', { rule: autoRuleApplied }) : undefined
            }
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t('common.amount_with_symbol', { symbol: currencySymbol })}
            placeholder={t('common.amount_placeholder')}
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            required
          />
          <Input
            type="date"
            label={t('accounts.tx_date_label')}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SelectField
            label={type === 'transfer' ? t('accounts.transfer_from_label') : t('accounts.bank_account_label')}
            data-testid="tx-account-select"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({formatCurrency(a.currentBalanceCents, a.currency || currency, language)})
              </option>
            ))}
          </SelectField>

          {type === 'transfer' ? (
            <SelectField
              label={t('accounts.transfer_to_label')}
              data-testid="tx-to-account-select"
              value={toAccountId || accounts.find((a) => a.id !== (accountId || accounts[0]?.id))?.id || ''}
              onChange={(e) => setToAccountId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatCurrency(a.currentBalanceCents, a.currency || currency, language)})
                </option>
              ))}
            </SelectField>
          ) : (
            <SelectField
              label={t('common.category')}
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">{t('common.no_category')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          )}
        </div>

        <Input
          label={t('common.notes_optional')}
          placeholder={t('common.notes_placeholder')}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        {error && (
          <p role="alert" data-testid="tx-error" className="text-xs text-danger font-medium">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-2.5 pt-2">
          <div>
            {editing && (
              <Button
                variant={confirmDelete ? 'danger' : 'ghost'}
                size="sm"
                data-testid="tx-delete"
                onClick={() => handleDelete(editing)}
                leadingIcon={<Trash2 className="w-3.5 h-3.5" />}
              >
                {confirmDelete ? t('accounts.delete_confirm') : t('accounts.delete_transaction')}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary">
              {editing ? t('common.save') : t('common.save_transaction')}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
