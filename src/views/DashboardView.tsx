/** Home: what was spent this month and on what, what is coming due, what installments claim. */
import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { DatabaseBackup } from 'lucide-react';
import { db } from '../db';
import { useTranslation } from '../i18n';
import type { RecurringBill, SupportedCurrency } from '../types';
import { handleBillPaymentAction } from '../core/kerooMood';
import {
  billsDueCents,
  committedInstallments,
  monthEntries,
  monthOutlook,
  totalsByCategory,
} from '../core/spending';
import { formatCurrency, defaultCurrencyFor, parseCurrencyToCents } from '../core/currency';
import { diffCalendarDays, getLocalTodayISO } from '../core/dates';
import { selectRadarBills } from '../core/accountForms';
import { ensureAccount } from '../db/records';
import { evaluateBackupReminder, readLastBackupAt } from '../core/backup';
import { useSync } from '../components/sync';
import { Button } from '../components/common/Button';
import { MonthSwitcher, monthName } from '../components/common/MonthSwitcher';
import { EditDialog, centsToText } from '../components/common/EditDialog';
import { ExpenseSheet } from '../components/expense/ExpenseSheet';
import { EntryRow } from './ExpensesView';
import type { ViewId } from '../components/layout/Sidebar';

export interface DashboardViewProps {
  onNavigate?: (view: ViewId) => void;
  onQuickAdd?: () => void;
  currency?: SupportedCurrency;
}

const Section: React.FC<{ title: string; action?: React.ReactNode; children: React.ReactNode }> = ({
  title,
  action,
  children,
}) => (
  <section className="border-t border-border-subtle pt-4">
    <div className="flex items-center justify-between gap-2 mb-1">
      <h2 className="text-sm font-semibold text-text-primary">{title}</h2>
      {action}
    </div>
    {children}
  </section>
);

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate, onQuickAdd, currency: currencyProp }) => {
  const { t, language } = useTranslation();
  const currency: SupportedCurrency = currencyProp ?? defaultCurrencyFor(language);
  const today = getLocalTodayISO();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [editId, setEditId] = useState<string | null>(null);
  const [editingLimit, setEditingLimit] = useState(false);
  const [busyBill, setBusyBill] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const transactions = useLiveQuery(() => db.transactions.toArray(), [], []);
  const plans = useLiveQuery(() => db.installment_plans.toArray(), [], []);
  const categories = useLiveQuery(() => db.categories.toArray(), [], []);
  const accounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const bills = useLiveQuery(() => db.recurring_bills.toArray(), [], []);
  const settings = useLiveQuery(() => db.user_settings.get('global'));

  // With sync on, another device and the server hold copies too, so the nudge stays quiet.
  const { view: syncView } = useSync();
  const backupReminder = useMemo(() => evaluateBackupReminder(readLastBackupAt()), []);
  const showBackupReminder = backupReminder.due && transactions.length > 0 && !syncView.connected;

  const money = (cents: number) => formatCurrency(cents, currency, language);
  const entries = useMemo(() => monthEntries(transactions, plans, month), [transactions, plans, month]);
  const limit = settings?.monthlyLimitCents || undefined;
  const outlook = monthOutlook(entries, bills, month, today, limit);
  const byCategory = totalsByCategory(entries);
  const future = committedInstallments(plans, month);
  const futureMax = Math.max(...future.map((f) => f.cents), 1);
  const dueSoon = selectRadarBills(bills, today).map((r) => r.bill);

  const pay = async (bill: RecurringBill) => {
    if (busyBill) return;
    setBusyBill(bill.id);
    setError(null);
    try {
      const accountId =
        accounts.find((a) => a.id === bill.paymentAccountId && !a.isArchived)?.id ??
        (await ensureAccount(db, 'pix', { currency, names: { cash: t('sheet.method.cash'), bank: t('sheet.bank_name'), card: t('sheet.card_name') } })).id;
      await handleBillPaymentAction({
        bill,
        paymentDate: today,
        paymentAccountId: accountId,
        db,
        note: t('dashboard.bill_payment_note', { name: bill.name }),
      });
    } catch (err) {
      console.error(err);
      setError(t('sheet.err_save'));
    } finally {
      setBusyBill(null);
    }
  };

  const dueLabel = (date: string) => {
    const days = diffCalendarDays(today, date);
    if (days < 0) return t('home.overdue');
    if (days === 0) return t('home.due_today');
    return t('home.due_in', { count: days });
  };

  // The ruler shows spent, then still due, against the limit (or their total without one).
  const scale = Math.max(limit ?? 0, outlook.spentCents + outlook.dueCents, 1);
  const width = (cents: number) => `${Math.min(100, (cents / scale) * 100)}%`;
  const over = outlook.remainingCents !== null && outlook.remainingCents < 0;
  const name = monthName(month, language);

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <MonthSwitcher value={month} onChange={setMonth} />

      <section data-testid="month-summary">
        <p className="text-sm text-text-secondary">
          {outlook.remainingCents === null
            ? t('home.spent_in', { month: name })
            : over
              ? t('home.over_in', { month: name })
              : t('home.left_in', { month: name })}
        </p>
        <p className={`text-4xl font-semibold tabular-nums ${over ? 'text-danger' : 'text-text-primary'}`}>
          {money(outlook.remainingCents === null ? outlook.spentCents : Math.abs(outlook.remainingCents))}
        </p>
        {outlook.perDayCents !== null && (
          <p className="text-sm text-text-secondary tabular-nums">{t('home.per_day', { amount: money(outlook.perDayCents) })}</p>
        )}
        <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-surface-muted" aria-hidden="true">
          <span className="bg-brand" style={{ width: width(outlook.spentCents) }} />
          <span className="bg-warning" style={{ width: width(outlook.dueCents) }} />
        </div>
        <dl className="mt-2 flex flex-wrap gap-x-4 text-xs text-text-secondary tabular-nums">
          <div className="flex gap-1">
            <dt>{t('home.spent')}</dt>
            <dd className="text-text-primary">{money(outlook.spentCents)}</dd>
          </div>
          <div className="flex gap-1">
            <dt>{t('home.still_due')}</dt>
            <dd className="text-text-primary">{money(outlook.dueCents)}</dd>
          </div>
          <div className="ml-auto flex gap-1">
            <dt className="sr-only">{t('home.limit')}</dt>
            <dd>
              <button type="button" onClick={() => setEditingLimit(true)} className="underline underline-offset-2 text-brand-text">
                {limit ? t('home.limit_of', { amount: money(limit) }) : t('home.set_limit')}
              </button>
            </dd>
          </div>
        </dl>
      </section>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <Section title={t('home.due_title')}>
        {dueSoon.length === 0 ? (
          <p className="text-sm text-text-secondary py-2" data-testid="bills-radar-empty">
            {billsDueCents(bills, today.slice(0, 7)) > 0 ? t('home.due_later') : t('home.due_none')}
          </p>
        ) : (
          <ul className="divide-y divide-border-subtle" data-testid="bills-radar">
            {dueSoon.map((bill) => (
              <li key={bill.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-text-primary">{bill.name}</span>
                  <span className={`block text-xs tabular-nums ${bill.nextDueDate < today ? 'text-danger' : 'text-text-secondary'}`}>
                    {dueLabel(bill.nextDueDate)} · {money(bill.amountCents)}
                  </span>
                </span>
                <Button variant="outline" onClick={() => pay(bill)} disabled={busyBill === bill.id}>
                  {t('home.paid_button')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('home.by_category')}>
        {byCategory.length === 0 ? (
          <div className="py-2 space-y-2">
            <p className="text-sm text-text-secondary">{t('home.no_entries')}</p>
            {onQuickAdd && <Button onClick={onQuickAdd}>{t('home.first_expense')}</Button>}
          </div>
        ) : (
          <ul className="space-y-2 pt-1">
            {byCategory.slice(0, 5).map(({ categoryId, cents }) => (
              <li key={categoryId ?? 'none'}>
                <div className="flex justify-between gap-3 text-sm">
                  <span className="truncate text-text-primary">
                    {categories.find((c) => c.id === categoryId)?.name ?? t('common.no_category')}
                  </span>
                  <span className="tabular-nums text-text-secondary">{money(cents)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-brand" style={{ width: `${(cents / byCategory[0].cents) * 100}%` }} aria-hidden="true" />
              </li>
            ))}
          </ul>
        )}
      </Section>

      {future.some((f) => f.cents > 0) && (
        <Section title={t('home.committed_title')}>
          <ul className="grid grid-cols-6 gap-1 pt-2 items-end" data-testid="committed">
            {future.map((f) => (
              <li key={f.yearMonth} className="text-center">
                <span className="block text-[10px] tabular-nums text-text-secondary">
                  {new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(Math.round(f.cents / 100))}
                </span>
                <span className="mx-auto block w-5 rounded-t bg-warning" style={{ height: `${Math.round((f.cents / futureMax) * 48)}px` }} aria-hidden="true" />
                <span className="block text-xs text-text-secondary">{monthName(f.yearMonth, language, 'short')}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {entries.length > 0 && (
        <Section
          title={t('home.latest')}
          action={
            onNavigate && (
              <Button variant="ghost" size="sm" onClick={() => onNavigate('expenses')}>
                {t('home.see_all')}
              </Button>
            )
          }
        >
          <ul className="divide-y divide-border-subtle">
            {entries.slice(0, 5).map((e) => (
              <EntryRow key={e.key} entry={e} categories={categories} currency={currency} onOpen={setEditId} />
            ))}
          </ul>
        </Section>
      )}

      {showBackupReminder && (
        <div className="flex items-center justify-between gap-3 text-xs text-text-secondary border-t border-border-subtle pt-4" data-testid="backup-reminder">
          <DatabaseBackup className="w-4 h-4 shrink-0" aria-hidden="true" />
          <p className="flex-1">
            {backupReminder.daysSince === null
              ? t('dashboard.backup_reminder_never')
              : t('dashboard.backup_reminder_days', { days: backupReminder.daysSince })}
          </p>
          {onNavigate && (
            <Button variant="outline" size="sm" onClick={() => onNavigate('settings')}>
              {t('dashboard.backup_reminder_btn')}
            </Button>
          )}
        </div>
      )}

      {editingLimit && (
        <EditDialog
          title={t('home.limit_title')}
          fields={[{ key: 'limit', label: t('home.limit'), type: 'money', value: limit ? centsToText(limit, language) : '' }]}
          onClose={() => setEditingLimit(false)}
          onSave={async (v) => {
            const cents = parseCurrencyToCents(v.limit, { locale: language, currency });
            if (cents <= 0) return t('sheet.err_amount');
            await db.user_settings.update('global', { monthlyLimitCents: cents, updatedAt: new Date().toISOString() });
          }}
          onDelete={
            limit
              ? async () => {
                  await db.user_settings.update('global', { monthlyLimitCents: 0, updatedAt: new Date().toISOString() });
                }
              : undefined
          }
        />
      )}
      <ExpenseSheet isOpen={editId !== null} editId={editId} currency={currency} onClose={() => setEditId(null)} />
    </div>
  );
};
