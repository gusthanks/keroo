import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Delete, Minus, Plus } from 'lucide-react';
import { db } from '../../db';
import {
  accountFitsMethod,
  addExpense,
  canRemoveEntry,
  removeEntry,
  updateExpense,
  type ExpenseInput,
} from '../../db/records';
import { isLedgerError } from '../../db/ledger';
import { allocateInstallmentCents } from '../../core/installments';
import { applyAutoRules } from '../../core/autoRules';
import { formatCurrency } from '../../core/currency';
import { getLocalTodayISO } from '../../core/dates';
import { useTranslation } from '../../i18n';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import type { PaymentMethod, SupportedCurrency, Transaction } from '../../types';

const METHODS: PaymentMethod[] = ['pix', 'debit', 'cash', 'credit'];
const MAX_CENTS = 99_999_999_99;
const CHIPS_SHOWN = 8;

export interface ExpenseSheetProps {
  isOpen: boolean;
  onClose: () => void;
  currency: SupportedCurrency;
  /** Ledger row being corrected; omit to add a new expense. */
  editId?: string | null;
}

export const ExpenseSheet: React.FC<ExpenseSheetProps> = (props) =>
  props.isOpen ? <ExpenseForm key={props.editId ?? 'new'} {...props} /> : null;

const chip = (on: boolean) =>
  `min-h-[40px] shrink-0 whitespace-nowrap px-3 rounded-xl border text-sm transition-colors ${
    on
      ? 'border-brand bg-brand-subtle text-brand-text font-medium'
      : 'border-border-subtle text-text-secondary hover:text-text-primary'
  }`;

const field =
  'w-full bg-surface-card border border-border-subtle rounded-xl px-3 py-2 text-base text-text-primary focus:border-brand';

const ExpenseForm: React.FC<ExpenseSheetProps> = ({ onClose, currency, editId }) => {
  const { t, language } = useTranslation();
  const money = (cents: number) => formatCurrency(cents, currency, language);

  const categories = useLiveQuery(() => db.categories.toArray(), [], []);
  const accounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const recent = useLiveQuery(() => db.transactions.orderBy('date').reverse().limit(200).toArray(), [], []);
  const rules = useLiveQuery(() => db.auto_rules.toArray(), [], []);

  const [cents, setCents] = useState(0);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [accountId, setAccountId] = useState('');
  const [parcels, setParcels] = useState(1);
  const [date, setDate] = useState(getLocalTodayISO());
  const [payee, setPayee] = useState('');
  const [notes, setNotes] = useState('');
  const [closing, setClosing] = useState('');
  const [due, setDue] = useState('');
  const [allCategories, setAllCategories] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [original, setOriginal] = useState<Transaction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!editId) return;
    let live = true;
    (async () => {
      const row = await db.transactions.get(editId);
      if (!row || !live) return;
      const plan = row.installmentPlanId ? await db.installment_plans.get(row.installmentPlanId) : undefined;
      const account = await db.accounts.get(row.accountId);
      setOriginal(row);
      setCents(plan ? plan.originalPrincipalCents : row.amountCents);
      setCategoryId(plan?.categoryId ?? row.categoryId);
      setMethod(
        row.paymentMethod ??
          (account?.type === 'credit_card' ? 'credit' : account?.type === 'cash' ? 'cash' : 'debit')
      );
      setAccountId(row.accountId);
      setParcels(plan?.totalInstallments ?? 1);
      setDate(plan?.purchaseDate ?? row.date);
      setPayee(plan?.description ?? row.payee);
      setNotes(plan ? '' : row.notes);
    })();
    return () => {
      live = false;
    };
  }, [editId]);

  // Categories used most come first; the rest stay behind "more".
  const sorted = useMemo(() => {
    const uses = new Map<string, number>();
    for (const tx of recent) if (tx.categoryId) uses.set(tx.categoryId, (uses.get(tx.categoryId) ?? 0) + 1);
    return categories
      .filter((c) => !c.isArchived)
      .sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0));
  }, [categories, recent]);
  const shown = allCategories ? sorted : sorted.slice(0, CHIPS_SHOWN);
  if (categoryId && !shown.some((c) => c.id === categoryId)) {
    const picked = sorted.find((c) => c.id === categoryId);
    if (picked) shown.push(picked);
  }

  const fitting = accounts.filter((a) => accountFitsMethod(a, method));
  const account = fitting.find((a) => a.id === accountId) ?? fitting[0];
  const installments = method === 'credit' ? parcels : 1;
  const needsCycle = installments > 1 && !(account?.closingDay && account?.dueDay);
  const split = installments > 1 && cents >= installments ? allocateInstallmentCents(cents, installments) : null;

  const press = (digits: string) =>
    setCents((value) => {
      let next = value;
      for (const d of digits) if (next * 10 + Number(d) <= MAX_CENTS) next = next * 10 + Number(d);
      return next;
    });
  const erase = () => setCents((value) => Math.floor(value / 10));

  // Physical keyboards type the amount too, unless a text field has the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, select') || e.metaKey || e.ctrlKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') erase();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const describe = (value: string) => {
    setPayee(value);
    const applied = applyAutoRules(
      {
        payee: value,
        amountCents: cents,
        accountId: account?.id ?? '',
        date,
        type: 'expense',
        categoryId,
        notes,
        status: 'cleared',
      },
      rules,
      'first_match_stop'
    );
    if (value.trim() && applied.categoryId) setCategoryId(applied.categoryId);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (cents <= 0) return setError(t('sheet.err_amount'));
    if (split === null && installments > 1) return setError(t('sheet.err_parcels'));
    const day = (v: string) => (/^\d{1,2}$/.test(v) && +v >= 1 && +v <= 31 ? +v : 0);
    if (needsCycle && (!day(closing) || !day(due))) return setError(t('sheet.err_cycle'));

    const category = categories.find((c) => c.id === categoryId);
    const input: ExpenseInput = {
      amountCents: cents,
      date,
      categoryId,
      payee: payee.trim() || category?.name || t('sheet.default_payee'),
      notes,
      method,
      accountId: account?.id,
      installments,
      cycle: needsCycle ? { closingDay: day(closing), dueDay: day(due) } : undefined,
    };
    const defaults = {
      currency,
      names: { cash: t('sheet.method.cash'), bank: t('sheet.bank_name'), card: t('sheet.card_name') },
    };
    setBusy(true);
    try {
      if (editId) await updateExpense(db, editId, input, defaults);
      else await addExpense(db, input, defaults);
      onClose();
    } catch (err) {
      console.error(err);
      setError(t(isLedgerError(err) && err.code === 'PLAN_HAS_INTEREST' ? 'sheet.err_interest' : 'sheet.err_save'));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!editId) return;
    if (!confirmDelete) return setConfirmDelete(true);
    try {
      await removeEntry(db, editId);
      onClose();
    } catch (err) {
      setError(t(isLedgerError(err) && err.code === 'GOAL_WOULD_GO_NEGATIVE' ? 'sheet.err_goal' : 'sheet.err_save'));
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t(editId ? 'sheet.edit_title' : 'sheet.title')} maxWidth="sm">
      <form onSubmit={save} className="space-y-3">
        <output
          className={`block text-center text-4xl font-semibold tabular-nums ${cents ? 'text-text-primary' : 'text-text-muted'}`}
          aria-label={t('sheet.amount')}
          aria-live="polite"
        >
          {money(cents)}
        </output>

        <div
          role="group"
          aria-label={t('common.category')}
          className={allCategories ? 'flex flex-wrap gap-2' : '-mx-5 px-5 flex gap-2 overflow-x-auto'}
        >
          {shown.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={categoryId === c.id}
              onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}
              className={chip(categoryId === c.id)}
            >
              {c.name}
            </button>
          ))}
          {sorted.length > CHIPS_SHOWN && (
            <button type="button" onClick={() => setAllCategories((v) => !v)} className={chip(false)}>
              {t(allCategories ? 'sheet.fewer' : 'sheet.more')}
            </button>
          )}
        </div>

        <div role="group" aria-label={t('sheet.paid_with')} className="grid grid-cols-4 gap-1.5">
          {METHODS.map((m) => (
            <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={chip(method === m)}>
              {t(`sheet.method.${m}`)}
            </button>
          ))}
        </div>

        {fitting.length > 1 && (
          <label className="block text-xs text-text-secondary">
            {t(method === 'credit' ? 'sheet.which_card' : 'sheet.which_account')}
            <select value={account?.id} onChange={(e) => setAccountId(e.target.value)} className={`${field} mt-1`}>
              {fitting.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {method === 'credit' && (
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm">
              <span className="text-text-primary">{t('sheet.parcels', { count: parcels })}</span>
              {split && (
                <span className="block text-xs text-text-secondary tabular-nums">
                  {split[0] === split[1]
                    ? t('sheet.parcel_each', { amount: money(split[0]) })
                    : t('sheet.parcel_first', { first: money(split[0]), rest: money(split[1]) })}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" aria-label={t('sheet.parcel_less')} onClick={() => setParcels((p) => Math.max(1, p - 1))} className={chip(false)}>
                <Minus className="w-4 h-4" />
              </button>
              <button type="button" aria-label={t('sheet.parcel_more')} onClick={() => setParcels((p) => Math.min(24, p + 1))} className={chip(false)}>
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {needsCycle && (
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['closing', closing, setClosing],
                ['due', due, setDue],
              ] as const
            ).map(([key, value, set]) => (
              <label key={key} className="text-xs text-text-secondary">
                {t(`sheet.card_${key}`)}
                <input inputMode="numeric" value={value} onChange={(e) => set(e.target.value)} className={`${field} mt-1`} />
              </label>
            ))}
          </div>
        )}

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input
            aria-label={t('sheet.description')}
            placeholder={t('sheet.description_placeholder')}
            value={payee}
            onChange={(e) => describe(e.target.value)}
            className={field}
          />
          <input type="date" aria-label={t('common.date')} value={date} onChange={(e) => setDate(e.target.value)} required className={field} />
        </div>

        <div className="grid grid-cols-3 gap-1.5 select-none">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map((k) => (
            <button key={k} type="button" onClick={() => press(k)} className="h-11 rounded-xl bg-surface-muted text-xl tabular-nums text-text-primary active:bg-surface-hover">
              {k}
            </button>
          ))}
          <button type="button" onClick={erase} aria-label={t('sheet.erase')} className="h-11 rounded-xl flex items-center justify-center text-text-secondary active:bg-surface-hover">
            <Delete className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <Button type="submit" size="lg" className="w-full" isLoading={busy}>
          {editId ? t('manage.save') : t('sheet.save', { amount: money(cents) })}
        </Button>
        {editId && original && canRemoveEntry(original) && (
          <Button variant={confirmDelete ? 'danger' : 'ghost'} className="w-full" onClick={remove}>
            {confirmDelete ? t('manage.confirm_delete') : t('sheet.delete')}
          </Button>
        )}
        {confirmDelete && original?.installmentPlanId && (
          <p className="text-xs text-text-secondary text-center">{t('sheet.delete_plan_hint')}</p>
        )}
      </form>
    </Modal>
  );
};
