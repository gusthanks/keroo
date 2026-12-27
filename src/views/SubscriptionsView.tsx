import React, { useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useTranslation } from '../i18n';
import { accountDefaults } from '../i18n/accountDefaults';
import type {
  RecurringBill,
  SubscriptionCadence,
  SupportedCurrency,
} from '../types';
import {
  calculateAnnualCommitment,
  evaluateSubscriptionStatus,
  snoozeBillReminder,
} from '../core/subscriptions';
import { formatCurrency, parseCurrencyToCents } from '../core/currency';
import { addDaysISO, getLocalTodayISO, formatDateForLocale } from '../core/dates';
import { BILL_CADENCES, BILL_STATUS_VARIANT } from '../core/accountForms';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import {
  CalendarClock,
  Plus,
  CheckCircle,
  Repeat,
  Calendar,
  Trash2,
} from 'lucide-react';
import { payBill } from '../db/records';
import { EditDialog, centsToText } from '../components/common/EditDialog';
import { EditButton } from '../components/common/EditButton';
import { BillDialog } from '../components/bills/BillDialog';

export interface SubscriptionsViewProps {
  currency?: SupportedCurrency;
}

export const SubscriptionsView: React.FC<SubscriptionsViewProps> = ({ currency = 'BRL' }) => {
  const { t, language } = useTranslation();
  const today = getLocalTodayISO();

  // Queries
  const bills = useLiveQuery(() => db.recurring_bills.toArray(), [], []);
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.isArchived).toArray(), [], []);
  const categories = useLiveQuery(() => db.categories.toArray(), [], []);

  // Modal State
  const [isAddBillOpen, setIsAddBillOpen] = useState(false);
  const [managed, setManaged] = useState<RecurringBill | null>(null);
  const [confirmDeleteBillId, setConfirmDeleteBillId] = useState<string | null>(null);

  // In-flight Pay/Snooze guard + inline action error
  const [busyBillId, setBusyBillId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Annual Commitment
  const annualSummary = useMemo(() => {
    return calculateAnnualCommitment(bills);
  }, [bills]);

  // Evaluated bills with current status
  const evaluatedBills = useMemo(() => {
    return bills.map((b) => {
      const status = evaluateSubscriptionStatus(b, today);
      return {
        ...b,
        currentStatus: status,
      };
    });
  }, [bills, today]);

  // Original DB row (without the derived currentStatus) for the core helpers
  const findOriginalBill = (billId: string): RecurringBill | undefined =>
    bills.find((b) => b.id === billId);

  // Handle Quick Pay Action
  const handleQuickPay = async (billId: string) => {
    if (busyBillId) return;
    const bill = findOriginalBill(billId);
    if (!bill) return;

    setActionError(null);
    setBusyBillId(billId);
    try {
      const note = t('dashboard.bill_payment_note', { name: bill.name });
      await payBill(db, bill, { date: today, note }, accountDefaults(t, currency));
    } catch (err: any) {
      setActionError(err?.message || t('subscriptions.err_pay'));
    } finally {
      setBusyBillId(null);
    }
  };

  // Remove a bill from the radar. Asks twice: the first press arms the button. Payments
  // already recorded stay in the ledger.
  const handleDeleteBill = async (billId: string) => {
    if (busyBillId) return;
    if (confirmDeleteBillId !== billId) {
      setConfirmDeleteBillId(billId);
      return;
    }
    setActionError(null);
    setBusyBillId(billId);
    try {
      await db.recurring_bills.delete(billId);
    } catch (err: any) {
      setActionError(err?.message || t('subscriptions.err_delete'));
    } finally {
      setBusyBillId(null);
      setConfirmDeleteBillId(null);
    }
  };

  // Handle Snooze Action
  const handleSnooze = async (billId: string) => {
    if (busyBillId) return;
    const bill = findOriginalBill(billId);
    if (!bill) return;
    setActionError(null);
    setBusyBillId(billId);
    try {
      const updated = snoozeBillReminder(bill, addDaysISO(today, 1));
      await db.recurring_bills.put(updated);
    } catch (err: any) {
      setActionError(err?.message || t('subscriptions.err_snooze'));
    } finally {
      setBusyBillId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="hidden md:block">
          <h2 className="text-xl font-semibold text-text-primary tracking-tight flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-brand" />
            <span>{t('nav.subscriptions')}</span>
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            {t('subscriptions.subtitle')}
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => setIsAddBillOpen(true)}
          leadingIcon={<Plus className="w-4 h-4" />}
        >
          {t('subscriptions.new_subscription')}
        </Button>
      </div>

      {/* Annual Commitment Summary Banner */}
      <Card>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <span className="text-xs text-text-secondary block font-medium">
              {t('subscriptions.annual_impact')}
            </span>
            <span className="text-2xl font-semibold tabular-nums text-text-primary mt-1 block">
              {formatCurrency(annualSummary.totalAnnualCents, currency, language)}
            </span>
            <span className="text-[11px] text-text-secondary mt-0.5 block">
              {t('subscriptions.active_count', { count: annualSummary.activeCount })}
            </span>
          </div>

          <div>
            <span className="text-xs text-text-secondary block font-medium">
              {t('subscriptions.monthly_equiv')}
            </span>
            <span className="text-xl font-semibold tabular-nums text-coin-text mt-1 block">
              {formatCurrency(annualSummary.totalMonthlyEquivalentCents, currency, language)}
            </span>
            <span className="text-[11px] text-text-secondary mt-0.5 block">
              {t('subscriptions.budget_weight')}
            </span>
          </div>
        </div>
      </Card>

      {/* Subscriptions List */}
      <Card
        title={t('subscriptions.list_title')}
        subtitle={t('subscriptions.list_count', { count: evaluatedBills.length })}
      >
        {actionError && (
          <p className="text-xs text-danger font-medium mb-3" role="alert">
            {actionError}
          </p>
        )}
        {evaluatedBills.length === 0 ? (
          <p className="text-xs text-text-secondary py-8 text-center">
            {t('subscriptions.empty')}
          </p>
        ) : (
          <div className="space-y-3">
            {evaluatedBills.map((bill) => {
              const cadenceKey: SubscriptionCadence = BILL_CADENCES.includes(bill.cadence)
                ? bill.cadence
                : 'monthly';
              const isOverdue = bill.currentStatus === 'OVERDUE';
              const isDueToday = bill.currentStatus === 'DUE_TODAY';
              const isPaid = bill.currentStatus === 'PAID_OK';

              return (
                <div
                  key={bill.id}
                  className={`p-4 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition-colors ${
                    isOverdue
                      ? 'bg-danger-subtle/20 border-danger/30'
                      : isDueToday
                      ? 'bg-warning-subtle/20 border-warning/30'
                      : 'bg-surface-muted/20 border-border-subtle'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2.5 rounded-xl bg-surface-card border border-border-subtle shrink-0">
                      <Repeat className="w-4 h-4 text-brand" />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-semibold text-text-primary truncate">
                          {bill.name}
                        </h4>
                        <EditButton name={bill.name} onClick={() => setManaged(findOriginalBill(bill.id) ?? null)} />
                        <Badge variant={BILL_STATUS_VARIANT[bill.currentStatus]} size="sm">
                          {t(`subscriptions.status.${bill.currentStatus.toLowerCase()}`)}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-text-secondary">
                        <span className="flex items-center gap-1 tabular-nums">
                          <Calendar className="w-3.5 h-3.5" />
                          {t('subscriptions.next_due', {
                            date: formatDateForLocale(bill.nextDueDate, language),
                          })}
                        </span>
                        <span>•</span>
                        <span>
                          {t('subscriptions.anchor_day', {
                            day: bill.anchorDay,
                            cadence: t(`subscriptions.cadence.${cadenceKey}`),
                          })}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
                    <span className="tabular-nums font-semibold text-base text-text-primary">
                      {formatCurrency(bill.amountCents, bill.currency || currency, language)}
                    </span>

                    {!isPaid && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleSnooze(bill.id)}
                          disabled={busyBillId !== null}
                          title={t('subscriptions.snooze_title')}
                        >
                          {t('subscriptions.snooze')}
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleQuickPay(bill.id)}
                          disabled={busyBillId !== null}
                          leadingIcon={<CheckCircle className="w-3.5 h-3.5" />}
                        >
                          {t('subscriptions.quick_pay')}
                        </Button>
                      </div>
                    )}
                    <Button
                      size="sm"
                      variant={confirmDeleteBillId === bill.id ? 'danger' : 'ghost'}
                      onClick={() => handleDeleteBill(bill.id)}
                      onBlur={() => setConfirmDeleteBillId((id) => (id === bill.id ? null : id))}
                      disabled={busyBillId !== null}
                      data-testid={`bill-delete-${bill.id}`}
                      aria-label={t('subscriptions.delete_aria', { name: bill.name })}
                      title={t('subscriptions.delete_aria', { name: bill.name })}
                    >
                      {confirmDeleteBillId === bill.id ? (
                        t('subscriptions.delete_confirm')
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <BillDialog
        currency={currency}
        accounts={accounts}
        categories={categories}
        isOpen={isAddBillOpen}
        onClose={() => setIsAddBillOpen(false)}
      />

      {managed && (
        <EditDialog
          title={t('manage.edit', { name: managed.name })}
          fields={[
            { key: 'name', label: t('manage.name'), value: managed.name },
            { key: 'amount', label: t('common.value'), type: 'money', value: centsToText(managed.amountCents, language) },
            { key: 'due', label: t('manage.next_due'), type: 'date', value: managed.nextDueDate },
          ]}
          onClose={() => setManaged(null)}
          onSave={async (v) => {
            const amountCents = parseCurrencyToCents(v.amount, { locale: language, currency });
            if (!v.name.trim() || amountCents <= 0 || !v.due) return t('manage.err_value');
            await db.recurring_bills.update(managed.id, {
              name: v.name.trim(),
              amountCents,
              nextDueDate: v.due,
              anchorDay: v.due === managed.nextDueDate ? managed.anchorDay : Number(v.due.slice(8, 10)),
              updatedAt: new Date().toISOString(),
            });
          }}
        />
      )}
    </div>
  );
};
