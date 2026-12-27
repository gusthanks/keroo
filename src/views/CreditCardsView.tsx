import React, { useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useTranslation } from '../i18n';
import type { Account, SupportedCurrency } from '../types';
import { formatCurrency, parseCurrencyToCents } from '../core/currency';
import { getLocalYearMonth, formatDateForLocale } from '../core/dates';
import { parseDayOfMonth } from '../core/accountForms';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { ProgressBar } from '../components/common/ProgressBar';
import {
  CreditCard as CreditCardIcon,
  Plus,
  Calendar,
  Clock,
  Layers,
} from 'lucide-react';
import { committedInstallments, monthEntries, shiftMonth, sumEntries } from '../core/spending';
import { monthName } from '../components/common/MonthSwitcher';
import { removeAccount } from '../db/records';
import { EditDialog, centsToText } from '../components/common/EditDialog';
import { EditButton } from '../components/common/EditButton';
import { PurchaseDialog } from '../components/cards/PurchaseDialog';

export interface CreditCardsViewProps {
  currency?: SupportedCurrency;
}

export const CreditCardsView: React.FC<CreditCardsViewProps> = ({ currency = 'BRL' }) => {
  const { t, language } = useTranslation();
  const currentYearMonth = getLocalYearMonth();

  // Queries
  const allAccounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const installmentPlans = useLiveQuery(() => db.installment_plans.toArray(), [], []);
  const transactions = useLiveQuery(() => db.transactions.toArray(), [], []);

  // Filter credit card accounts
  const [managed, setManaged] = useState<Account | null>(null);
  const creditCards = useMemo(() => {
    return allAccounts.filter((a) => a.type === 'credit_card' && !a.isArchived);
  }, [allAccounts]);

  // Modal State
  const [isAddPlanOpen, setIsAddPlanOpen] = useState(false);
  const [selectedMonthsProjection, setSelectedMonthsProjection] = useState<number>(12);

  // What each coming month takes: one parcel per month from the month of the purchase, as on Home.
  const timeline = useMemo(
    () =>
      Array.from({ length: selectedMonthsProjection }, (_, i) => {
        const yearMonth = shiftMonth(currentYearMonth, i);
        const items = monthEntries([], installmentPlans, yearMonth);
        return { yearMonth, items, totalAmountCents: sumEntries(items) };
      }),
    [installmentPlans, currentYearMonth, selectedMonthsProjection]
  );

  // Find max monthly commitment for progress scaling
  const maxMonthLiabilityCents = useMemo(() => {
    return Math.max(1, ...timeline.map((m) => m.totalAmountCents));
  }, [timeline]);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="hidden md:block">
          <h2 className="text-xl font-semibold text-text-primary tracking-tight flex items-center gap-2">
            <CreditCardIcon className="w-5 h-5 text-brand" />
            <span>{t('nav.credit_cards')}</span>
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            {t('credit_cards.subtitle')}
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => setIsAddPlanOpen(true)}
          leadingIcon={<Plus className="w-4 h-4" />}
          disabled={creditCards.length === 0}
        >
          {t('credit_cards.new_plan')}
        </Button>
      </div>

      {/* Credit Cards Summary Cards */}
      {creditCards.length === 0 ? (
        <Card className="text-center py-8">
          <CreditCardIcon className="w-8 h-8 text-text-muted mx-auto mb-2" />
          <p className="text-sm font-medium text-text-primary">
            {t('credit_cards.no_cards_title')}
          </p>
          <p className="text-xs text-text-secondary mt-1">
            {t('credit_cards.no_cards_desc')}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {creditCards.map((card) => {
            const monthCents = sumEntries(
              monthEntries(
                transactions.filter((tx) => tx.accountId === card.id),
                installmentPlans.filter((p) => p.accountId === card.id),
                currentYearMonth
              )
            );
            const laterCents = committedInstallments(
              installmentPlans.filter((p) => p.accountId === card.id),
              currentYearMonth,
              24
            ).reduce((sum, m) => sum + m.cents, 0);
            return (
              <Card key={card.id} hoverable className="space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-base font-semibold text-text-primary">{card.name}</h3>
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-text-secondary">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {t('credit_cards.closes_day', { day: card.closingDay ?? '—' })}
                      </span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {t('credit_cards.due_day', { day: card.dueDay ?? '—' })}
                      </span>
                    </div>
                  </div>
                  <EditButton name={card.name} onClick={() => setManaged(card)} />
                </div>

                <dl className="grid grid-cols-2 gap-3 tabular-nums">
                  <div>
                    <dt className="text-xs text-text-secondary">{t('credit_cards.this_month')}</dt>
                    <dd className="text-lg font-semibold text-text-primary">
                      {formatCurrency(monthCents, currency, language)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-secondary">{t('credit_cards.later_months')}</dt>
                    <dd className="text-lg font-semibold text-text-primary">
                      {formatCurrency(laterCents, currency, language)}
                    </dd>
                  </div>
                </dl>
              </Card>
            );
          })}
        </div>
      )}

      {/* 6 to 24-Month Installment Projection Timeline */}
      <Card
        title={
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-brand" />
              <span>{t('credit_cards.timeline_title')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {[6, 12, 24].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSelectedMonthsProjection(m)}
                  className={`px-2.5 py-1 text-xs tabular-nums rounded-lg border transition-colors ${
                    selectedMonthsProjection === m
                      ? 'bg-brand-subtle border-brand text-brand-text font-medium'
                      : 'border-border-subtle hover:bg-surface-hover text-text-secondary'
                  }`}
                >
                  {m}m
                </button>
              ))}
            </div>
          </div>
        }
        subtitle={t('credit_cards.timeline_subtitle')}
      >
        {timeline.every((m) => m.totalAmountCents === 0) ? (
          <p className="text-xs text-text-secondary py-8 text-center">
            {t('credit_cards.timeline_empty', { months: selectedMonthsProjection })}
          </p>
        ) : (
          <div className="space-y-3 mt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {timeline.map((month) => {
                const isCurrent = month.yearMonth === currentYearMonth;

                return (
                  <div
                    key={month.yearMonth}
                    className={`p-3.5 rounded-xl border flex flex-col justify-between transition-colors ${
                      isCurrent
                        ? 'border-brand bg-brand-subtle/30 shadow-xs'
                        : 'border-border-subtle bg-surface-muted/30'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-text-primary">
                        {monthName(month.yearMonth, language)} {month.yearMonth.slice(0, 4)}
                        {isCurrent && (
                          <span className="ml-1.5 text-[10px] text-brand">
                            {t('credit_cards.current_month')}
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] text-text-secondary">
                        {t('credit_cards.installments_count', { count: month.items.length })}
                      </span>
                    </div>

                    <div className="text-base font-semibold tabular-nums text-text-primary mb-2">
                      {formatCurrency(month.totalAmountCents, currency, language)}
                    </div>

                    <ProgressBar
                      value={month.totalAmountCents}
                      max={maxMonthLiabilityCents}
                      variant={isCurrent ? 'brand' : 'coin'}
                      size="sm"
                    />

                    {month.items.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-border-subtle/60 space-y-1">
                        {month.items.slice(0, 3).map((item) => (
                          <div
                            key={item.key}
                            className="flex items-center justify-between text-[11px] text-text-secondary"
                          >
                            <span className="truncate max-w-[120px]">{item.payee}</span>
                            <span className="tabular-nums text-text-primary">
                              {item.installment?.index}/{item.installment?.total} • {formatCurrency(item.amountCents, currency, language)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* Active Installment Plans Table */}
      <Card
        title={t('credit_cards.active_plans')}
        subtitle={t('credit_cards.plans_count', { count: installmentPlans.length })}
      >
        {installmentPlans.length === 0 ? (
          <p className="text-xs text-text-secondary py-6 text-center">
            {t('credit_cards.plans_empty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-text-secondary text-xs">
                  <th className="py-2.5 px-3">{t('credit_cards.col_purchase')}</th>
                  <th className="py-2.5 px-3">{t('common.date')}</th>
                  <th className="py-2.5 px-3">{t('credit_cards.col_installments')}</th>
                  <th className="py-2.5 px-3">{t('credit_cards.col_total')}</th>
                  <th className="py-2.5 px-3">{t('credit_cards.col_interest')}</th>
                  <th className="py-2.5 px-3 text-right">{t('credit_cards.col_installment_value')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle/50">
                {installmentPlans.map((plan) => {
                  const p1 = plan.installments[0]?.amountCents || 0;
                  return (
                    <tr key={plan.id} className="hover:bg-surface-hover/50 transition-colors">
                      <td className="py-2.5 px-3 font-medium text-text-primary">
                        {plan.description}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-text-secondary whitespace-nowrap">
                        {formatDateForLocale(plan.purchaseDate, language)}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {plan.totalInstallments}x
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-medium">
                        {formatCurrency(plan.totalAmountCents, currency, language)}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant={plan.interestType === 'none' ? 'success' : 'warning'} size="sm">
                          {plan.interestType === 'none' ? t('credit_cards.no_interest') : t('credit_cards.price_table')}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                        {formatCurrency(p1, currency, language)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <PurchaseDialog
        currency={currency}
        cards={creditCards}
        isOpen={isAddPlanOpen}
        onClose={() => setIsAddPlanOpen(false)}
      />

      {managed && (
        <EditDialog
          title={t('manage.edit', { name: managed.name })}
          fields={[
            { key: 'name', label: t('manage.name'), value: managed.name },
            { key: 'closing', label: t('sheet.card_closing'), type: 'day', value: String(managed.closingDay ?? ''), optional: true },
            { key: 'due', label: t('sheet.card_due'), type: 'day', value: String(managed.dueDay ?? ''), optional: true },
            { key: 'limit', label: t('accounts.limit_field'), type: 'money', value: managed.creditLimitCents ? centsToText(managed.creditLimitCents, language) : '', optional: true },
          ]}
          onClose={() => setManaged(null)}
          onSave={async (v) => {
            if (!v.name.trim()) return t('manage.err_name');
            const day = (x: string) => (x === '' ? undefined : parseDayOfMonth(x));
            const closingDay = day(v.closing);
            const dueDay = day(v.due);
            if (closingDay === null || dueDay === null) return t('manage.err_value');
            await db.accounts.update(managed.id, {
              name: v.name.trim(),
              closingDay,
              dueDay,
              creditLimitCents: v.limit ? Math.abs(parseCurrencyToCents(v.limit, { locale: language, currency })) : undefined,
              updatedAt: new Date().toISOString(),
            });
          }}
          deleteHint={t('manage.keeps_history')}
          onDelete={() => removeAccount(db, managed.id)}
        />
      )}
    </div>
  );
};
