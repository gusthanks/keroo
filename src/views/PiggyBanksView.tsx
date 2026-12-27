import React, { useState, useMemo, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useTranslation } from '../i18n';
import type { Cents, PiggyBank, SupportedCurrency } from '../types';
import { formatCurrency, parseCurrencyToCents } from '../core/currency';
import { getLocalTodayISO } from '../core/dates';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { ProgressBar } from '../components/common/ProgressBar';
import { KerooMascot } from '../components/keroo/KerooMascot';
import {
  PiggyBank as PiggyBankIcon,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
} from 'lucide-react';
import { EditDialog, centsToText } from '../components/common/EditDialog';
import { EditButton } from '../components/common/EditButton';
import { GoalDialog } from '../components/savings/GoalDialog';
import { MovementDialog } from '../components/savings/MovementDialog';

export interface PiggyBanksViewProps {
  currency?: SupportedCurrency;
  /** Opens the "new piggy bank" modal on mount (command palette deep-link). */
  initialOpenCreate?: boolean;
  /** Called once initialOpenCreate has been consumed. */
  onInitialOpenCreateHandled?: () => void;
}

export const PiggyBanksView: React.FC<PiggyBanksViewProps> = ({
  currency = 'BRL',
  initialOpenCreate = false,
  onInitialOpenCreateHandled,
}) => {
  const { t, language } = useTranslation();
  const today = getLocalTodayISO();

  // Queries
  const piggyBanks = useLiveQuery(() => db.piggy_banks.toArray(), [], []);
  const [managed, setManaged] = useState<PiggyBank | null>(null);
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.isArchived).toArray(), [], []);

  // Dialogs
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [movement, setMovement] = useState<{ goal: PiggyBank; action: 'deposit' | 'withdraw' } | null>(null);

  useEffect(() => {
    if (!initialOpenCreate) return;
    setIsCreateOpen(true);
    onInitialOpenCreateHandled?.();
  }, [initialOpenCreate, onInitialOpenCreateHandled]);

  // Mascot celebratory state
  const [celebratingPiggyId, setCelebratingPiggyId] = useState<string | null>(null);

  // Totals
  const { totalSavedCents, totalTargetCents } = useMemo(() => {
    let saved = 0;
    let target = 0;
    for (const pb of piggyBanks) {
      saved += pb.savedCents;
      target += pb.targetCents;
    }
    return { totalSavedCents: saved, totalTargetCents: target };
  }, [piggyBanks]);

  // Monthly Pacing Calculator helper
  const calculatePacing = (pb: PiggyBank): { monthsRemaining: number; monthlyRequiredCents: Cents } | null => {
    if (!pb.targetDate || pb.targetDate <= today) return null;

    const [curY, curM] = today.split('-').map(Number);
    const [tarY, tarM] = pb.targetDate.split('-').map(Number);
    const months = Math.max(1, (tarY - curY) * 12 + (tarM - curM));
    const remainingCents = Math.max(0, pb.targetCents - pb.savedCents);
    const monthlyRequiredCents = Math.ceil(remainingCents / months);

    return { monthsRemaining: months, monthlyRequiredCents };
  };

  // Keroo swallows a coin over the goal that just received money.
  const celebrate = (goalId: string) => {
    setCelebratingPiggyId(goalId);
    setTimeout(() => setCelebratingPiggyId(null), 3500);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="hidden md:block">
          <h2 className="text-xl font-semibold text-text-primary tracking-tight flex items-center gap-2">
            <PiggyBankIcon className="w-5 h-5 text-brand" />
            <span>{t('nav.piggy_banks')}</span>
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            {t('piggy_banks.subtitle')}
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => setIsCreateOpen(true)}
          leadingIcon={<Plus className="w-4 h-4" />}
        >
          {t('piggy_banks.new_piggy')}
        </Button>
      </div>

      {/* Summary KPI Banner */}
      <Card>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <span className="text-xs text-text-secondary block font-medium">{t('piggy_banks.total_saved')}</span>
            <span className="text-2xl font-semibold tabular-nums text-text-primary mt-1 block">
              {formatCurrency(totalSavedCents, currency, language)}
            </span>
            <span className="text-[11px] text-text-secondary mt-0.5 block">
              {t('piggy_banks.active_count', { count: piggyBanks.length })}
            </span>
          </div>

          <div>
            <span className="text-xs text-text-secondary block font-medium">{t('piggy_banks.global_target')}</span>
            <span className="text-xl font-semibold tabular-nums text-coin-text mt-1 block">
              {formatCurrency(totalTargetCents, currency, language)}
            </span>
            <span className="text-[11px] text-text-secondary mt-0.5 block">
              {totalTargetCents > 0
                ? t('piggy_banks.global_progress', {
                    percent: Math.round((totalSavedCents / totalTargetCents) * 100),
                  })
                : t('piggy_banks.set_goals')}
            </span>
          </div>
        </div>
      </Card>

      {/* Cofrinhos Grid */}
      {piggyBanks.length === 0 ? (
        <Card className="text-center py-12">
          <PiggyBankIcon className="w-10 h-10 text-text-muted mx-auto mb-2" />
          <h3 className="text-base font-semibold text-text-primary">{t('piggy_banks.empty_title')}</h3>
          <p className="text-xs text-text-secondary mt-1 max-w-sm mx-auto">
            {t('piggy_banks.empty_desc')}
          </p>
          <Button
            variant="primary"
            size="sm"
            className="mt-4"
            onClick={() => setIsCreateOpen(true)}
            leadingIcon={<Plus className="w-4 h-4" />}
          >
            {t('piggy_banks.create_first')}
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {piggyBanks.map((pb) => {
            const percentage = Math.min(100, (pb.savedCents / pb.targetCents) * 100);
            const isCompleted = pb.savedCents >= pb.targetCents;
            const pacing = calculatePacing(pb);
            const isCelebrating = celebratingPiggyId === pb.id;

            return (
              <Card
                key={pb.id}
                hoverable
                className={`relative flex flex-col justify-between overflow-hidden transition-all duration-300 ${
                  isCelebrating ? 'ring-2 ring-brand bg-brand-subtle/20' : ''
                }`}
              >
                {/* Floating Coin Swallowing Mascot celebration */}
                {isCelebrating && (
                  <div className="absolute top-2 right-2 flex items-center gap-1.5 bg-brand text-surface-card px-2.5 py-1 rounded-full text-xs font-semibold shadow-md animate-bounce">
                    <KerooMascot pose="coin_swallowing" size="xs" />
                    <span>{t('piggy_banks.lucky_coin')}</span>
                  </div>
                )}

                <div>
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="text-2xl p-2 bg-surface-muted/50 rounded-xl border border-border-subtle">
                        {pb.icon || '🎯'}
                      </span>
                      <div>
                        <h3 className="text-base font-semibold text-text-primary leading-tight">
                          {pb.name}
                        </h3>
                        {pb.targetDate && (
                          <span className="text-[11px] text-text-secondary flex items-center gap-1 mt-0.5 font-mono">
                            <Calendar className="w-3 h-3" />
                            {t('piggy_banks.target_date', { date: pb.targetDate })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <Badge variant={isCompleted ? 'success' : 'coin'} size="sm">
                        {isCompleted ? t('piggy_banks.completed') : `${Math.round(percentage)}%`}
                      </Badge>
                      <EditButton name={pb.name} onClick={() => setManaged(pb)} />
                    </div>
                  </div>

                  {/* Balances */}
                  <div className="space-y-1.5 my-3">
                    <div className="flex justify-between items-baseline">
                      <span className="text-xl font-bold tabular-nums text-text-primary">
                        {formatCurrency(pb.savedCents, currency, language)}
                      </span>
                      <span className="text-xs text-text-secondary tabular-nums">
                        {t('piggy_banks.of_target', {
                          amount: formatCurrency(pb.targetCents, currency, language),
                        })}
                      </span>
                    </div>

                    <ProgressBar
                      value={pb.savedCents}
                      max={pb.targetCents}
                      variant={isCompleted ? 'success' : 'coin'}
                      size="md"
                    />
                  </div>

                  {/* Monthly Pacing Calculator */}
                  {pacing && !isCompleted && (
                    <div className="p-2.5 rounded-xl bg-surface-muted/30 border border-border-subtle text-xs text-text-secondary flex items-center justify-between mb-4">
                      <span>{t('piggy_banks.suggested_pace')}</span>
                      <span className="tabular-nums font-semibold text-brand-text">
                        {t('piggy_banks.per_month', {
                          amount: formatCurrency(pacing.monthlyRequiredCents, currency, language),
                        })}
                      </span>
                    </div>
                  )}
                </div>

                {/* Actions: Deposit & Withdraw */}
                <div className="flex items-center gap-2 pt-2 border-t border-border-subtle">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={() => setMovement({ goal: pb, action: 'withdraw' })}
                    leadingIcon={<ArrowDownLeft className="w-3.5 h-3.5 text-danger" />}
                  >
                    {t('piggy_banks.withdraw')}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    className="flex-1"
                    onClick={() => setMovement({ goal: pb, action: 'deposit' })}
                    leadingIcon={<ArrowUpRight className="w-3.5 h-3.5" />}
                  >
                    {t('piggy_banks.deposit')}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <MovementDialog
        currency={currency}
        accounts={accounts}
        goal={movement?.goal ?? null}
        action={movement?.action ?? 'deposit'}
        onClose={() => setMovement(null)}
        onDeposited={celebrate}
      />
      <GoalDialog currency={currency} isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} />

      {managed && (
        <EditDialog
          title={t('manage.edit', { name: managed.name })}
          fields={[
            { key: 'name', label: t('manage.name'), value: managed.name },
            { key: 'target', label: t('piggy_banks.target_label'), type: 'money', value: centsToText(managed.targetCents, language) },
            { key: 'date', label: t('piggy_banks.deadline_label'), type: 'date', value: managed.targetDate ?? '', optional: true },
          ]}
          onClose={() => setManaged(null)}
          onSave={async (v) => {
            const targetCents = parseCurrencyToCents(v.target, { locale: language, currency });
            if (!v.name.trim() || targetCents <= 0) return t('manage.err_value');
            await db.piggy_banks.update(managed.id, {
              name: v.name.trim(),
              targetCents,
              targetDate: v.date || undefined,
              updatedAt: new Date().toISOString(),
            });
          }}
          onDelete={() => db.piggy_banks.delete(managed.id)}
          deleteHint={t('manage.keeps_history')}
        />
      )}
    </div>
  );
};
