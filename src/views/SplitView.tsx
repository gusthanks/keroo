import React, { useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useTranslation } from '../i18n';
import type {
  SplitParty,
  SupportedCurrency,
} from '../types';
import {
  calculateBilateralSummary,
  type BilateralSummary,
} from '../core/split';
import { formatCurrency } from '../core/currency';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import {
  Users,
  Plus,
  HandCoins,
  CheckCircle2,
  ArrowRightLeft,
  UserPlus,
} from 'lucide-react';
import { removeContact } from '../db/records';
import { EditDialog } from '../components/common/EditDialog';
import { ContactDialog } from '../components/split/ContactDialog';
import { EntryEditDialog } from '../components/split/EntryEditDialog';
import { SettleDialog } from '../components/split/SettleDialog';
import { SharedExpenseDialog } from '../components/split/SharedExpenseDialog';

export interface SplitViewProps {
  currency?: SupportedCurrency;
}

export const SplitView: React.FC<SplitViewProps> = ({ currency = 'BRL' }) => {
  const { t, language } = useTranslation();

  // Queries
  const allContacts = useLiveQuery(() => db.split_parties.toArray(), [], []);
  const contacts = useMemo(() => allContacts.filter((c) => !c.isArchived), [allContacts]);
  const [managedContact, setManagedContact] = useState<SplitParty | null>(null);
  const [managedEntry, setManagedEntry] = useState<{ id: string; type: 'expense' | 'settlement' } | null>(null);
  const allExpenses = useLiveQuery(() => db.split_expenses.toArray(), [], []);
  const allSettlements = useLiveQuery(() => db.split_settlements.toArray(), [], []);

  // Selected Contact State
  const [selectedContactId, setSelectedContactId] = useState<string>('');

  // Modals State
  const [isAddExpenseOpen, setIsAddExpenseOpen] = useState(false);
  const [isSettleOpen, setIsSettleOpen] = useState(false);
  const [isAddContactOpen, setIsAddContactOpen] = useState(false);

  // Active contact object
  const activeContact = useMemo(() => {
    if (contacts.length === 0) return null;
    return contacts.find((c) => c.id === selectedContactId) || contacts[0];
  }, [contacts, selectedContactId]);

  // Bilateral summary calculation between 'USER' and selected contact
  const bilateralBalance: BilateralSummary | null = useMemo(() => {
    if (!activeContact) return null;
    return calculateBilateralSummary(
      allExpenses,
      allSettlements,
      'USER',
      activeContact.id
    );
  }, [activeContact, allExpenses, allSettlements]);

  // Filtered expense & settlement history for the active contact
  const contactHistory = useMemo(() => {
    if (!activeContact) return [];

    const expList = allExpenses
      .filter((e) => e.shares.some((s) => s.partyId === activeContact.id))
      .map((e) => ({
        id: e.id,
        type: 'expense' as const,
        date: e.date,
        description: e.description,
        totalCents: e.totalAmountCents,
        paidBy: e.paidByPartyId === 'USER' ? t('split.you') : activeContact.name,
      }));

    const setList = allSettlements
      .filter(
        (s) =>
          (s.fromPartyId === 'USER' && s.toPartyId === activeContact.id) ||
          (s.fromPartyId === activeContact.id && s.toPartyId === 'USER')
      )
      .map((s) => ({
        id: s.id,
        type: 'settlement' as const,
        date: s.date,
        description: s.notes || t('split.settlement_default'),
        totalCents: s.amountCents,
        paidBy: s.fromPartyId === 'USER' ? t('split.you') : activeContact.name,
      }));

    return [...expList, ...setList].sort((a, b) => b.date.localeCompare(a.date));
  }, [activeContact, allExpenses, allSettlements, t]);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="hidden md:block">
          <h2 className="text-xl font-semibold text-text-primary tracking-tight flex items-center gap-2">
            <Users className="w-5 h-5 text-brand" />
            <span>{t('nav.split')}</span>
          </h2>
          <p className="text-xs text-text-secondary mt-0.5">
            {t('split.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsAddContactOpen(true)}
            leadingIcon={<UserPlus className="w-4 h-4" />}
          >
            {t('split.new_contact')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsAddExpenseOpen(true)}
            leadingIcon={<Plus className="w-4 h-4" />}
            disabled={!activeContact}
          >
            {t('split.new_expense')}
          </Button>
        </div>
      </div>

      {contacts.length === 0 ? (
        <Card className="text-center py-12">
          <Users className="w-10 h-10 text-text-muted mx-auto mb-2" />
          <h3 className="text-base font-semibold text-text-primary">{t('split.no_contacts_title')}</h3>
          <p className="text-xs text-text-secondary mt-1 max-w-sm mx-auto">
            {t('split.no_contacts_desc')}
          </p>
          <Button
            variant="primary"
            size="sm"
            className="mt-4"
            onClick={() => setIsAddContactOpen(true)}
            leadingIcon={<UserPlus className="w-4 h-4" />}
          >
            {t('split.add_contact')}
          </Button>
        </Card>
      ) : (
        <>
          {/* Contacts Switcher Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {contacts.map((c) => {
              const isSelected = activeContact?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedContactId(c.id)}
                  className={`px-4 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-all border ${
                    isSelected
                      ? 'bg-brand-subtle text-brand-text border-brand font-semibold shadow-xs'
                      : 'bg-surface-card text-text-secondary border-border-subtle hover:border-border-strong'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>

          {/* Bilateral Net Balance Banner */}
          {activeContact && bilateralBalance && (
            <Card
              className={`border transition-colors ${
                bilateralBalance.direction === 'B_OWES_A'
                  ? 'bg-success-subtle/30 border-success/30'
                  : bilateralBalance.direction === 'A_OWES_B'
                  ? 'bg-danger-subtle/30 border-danger/30'
                  : 'bg-surface-card border-border-subtle'
              }`}
            >
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div>
                  <button
                    type="button"
                    onClick={() => setManagedContact(activeContact)}
                    className="mb-2 text-xs text-brand-text underline underline-offset-4"
                  >
                    {t('manage.edit', { name: activeContact.name })}
                  </button>
                  <span className="text-xs font-medium text-text-secondary block">
                    {t('split.balance_with', { name: activeContact.name })}
                  </span>

                  <div className="flex items-center gap-2.5 mt-1">
                    <span className="text-2xl sm:text-3xl font-bold tabular-nums text-text-primary">
                      {bilateralBalance.direction === 'SETTLED' ? (
                        formatCurrency(0, currency, language)
                      ) : (
                        formatCurrency(bilateralBalance.settlementAmountCents, currency, language)
                      )}
                    </span>
                    <Badge
                      variant={
                        bilateralBalance.direction === 'B_OWES_A'
                          ? 'success'
                          : bilateralBalance.direction === 'A_OWES_B'
                          ? 'danger'
                          : 'neutral'
                      }
                      size="md"
                    >
                      {bilateralBalance.direction === 'B_OWES_A'
                        ? t('split.to_receive')
                        : bilateralBalance.direction === 'A_OWES_B'
                        ? t('split.you_owe')
                        : t('split.settled')}
                    </Badge>
                  </div>

                  <p className="text-xs text-text-secondary mt-1">
                    {bilateralBalance.direction === 'B_OWES_A'
                      ? t('split.contact_owes_you', {
                          name: activeContact.name,
                          amount: formatCurrency(
                            bilateralBalance.settlementAmountCents,
                            currency,
                            language
                          ),
                        })
                      : bilateralBalance.direction === 'A_OWES_B'
                      ? t('split.you_owe_contact', {
                          name: activeContact.name,
                          amount: formatCurrency(
                            bilateralBalance.settlementAmountCents,
                            currency,
                            language
                          ),
                        })
                      : t('split.no_pending')}
                  </p>
                </div>

                {bilateralBalance.direction !== 'SETTLED' && (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => setIsSettleOpen(true)}
                    leadingIcon={<HandCoins className="w-4 h-4" />}
                  >
                    {t('split.settle_balance')}
                  </Button>
                )}
              </div>
            </Card>
          )}

          {/* Shared History Ledger Table */}
          <Card
            title={t('split.history_title', { name: activeContact?.name ?? '' })}
            subtitle={t('split.history_count', { count: contactHistory.length })}
          >
            {contactHistory.length === 0 ? (
              <p className="text-xs text-text-secondary py-6 text-center">
                {t('split.history_empty')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-text-secondary text-xs">
                      <th className="py-2.5 px-3">{t('common.date')}</th>
                      <th className="py-2.5 px-3">{t('common.description')}</th>
                      <th className="hidden sm:table-cell py-2.5 px-3">{t('split.col_paid_by')}</th>
                      <th className="py-2.5 px-3 text-right">{t('split.col_total')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle/50">
                    {contactHistory.map((item) => (
                      <tr key={item.id} className="hover:bg-surface-hover/50 transition-colors">
                        <td className="py-2.5 px-3 tabular-nums text-text-secondary whitespace-nowrap">
                          {item.date}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-text-primary">
                          <div className="flex items-center gap-1.5">
                            {item.type === 'settlement' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                            ) : (
                              <ArrowRightLeft className="w-3.5 h-3.5 text-brand" />
                            )}
                            <button
                              type="button"
                              onClick={() => setManagedEntry({ id: item.id, type: item.type })}
                              aria-label={t('manage.edit', { name: item.description })}
                              className="min-h-[36px] text-left underline decoration-border-strong underline-offset-4"
                            >
                              {item.description}
                            </button>
                          </div>
                        </td>
                        <td className="hidden sm:table-cell py-2.5 px-3 text-text-secondary whitespace-nowrap">
                          {item.paidBy}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-semibold whitespace-nowrap">
                          {formatCurrency(item.totalCents, currency, language)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {activeContact && (
        <SharedExpenseDialog
          currency={currency}
          contact={activeContact}
          isOpen={isAddExpenseOpen}
          onClose={() => setIsAddExpenseOpen(false)}
        />
      )}
      {isSettleOpen && activeContact && bilateralBalance && (
        <SettleDialog
          currency={currency}
          contact={activeContact}
          balance={bilateralBalance}
          onClose={() => setIsSettleOpen(false)}
        />
      )}
      <ContactDialog
        isOpen={isAddContactOpen}
        onClose={() => setIsAddContactOpen(false)}
        onCreated={setSelectedContactId}
      />

      {managedContact && (
        <EditDialog
          title={t('manage.edit', { name: managedContact.name })}
          fields={[{ key: 'name', label: t('manage.name'), value: managedContact.name }]}
          onClose={() => setManagedContact(null)}
          onSave={async ({ name }) => {
            if (!name.trim()) return t('manage.err_name');
            await db.split_parties.update(managedContact.id, { name: name.trim() });
          }}
          onDelete={() => removeContact(db, managedContact.id)}
          deleteHint={t('manage.keeps_history')}
        />
      )}
      {managedEntry && (
        <EntryEditDialog
          currency={currency}
          expense={managedEntry.type === 'expense' ? allExpenses.find((e) => e.id === managedEntry.id) : undefined}
          settlement={managedEntry.type === 'settlement' ? allSettlements.find((s) => s.id === managedEntry.id) : undefined}
          onClose={() => setManagedEntry(null)}
        />
      )}
    </div>
  );
};
