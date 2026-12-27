import React, { useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { balanceEffectCents, canDeleteTransaction, canEditTransaction } from '../db/ledger';
import { useTranslation } from '../i18n';
import type {
  Account,
  AccountType,
  Transaction,
  SupportedCurrency,
} from '../types';
import { formatCurrency } from '../core/currency';
import { formatDateForLocale } from '../core/dates';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import {
  Plus,
  Upload,
  Wallet,
  PiggyBank,
  TrendingUp,
  Coins,
  FileText,
  Building2,
  Pencil,
} from 'lucide-react';
import { removeAccount } from '../db/records';
import { EditDialog } from '../components/common/EditDialog';
import { AccountDialog } from '../components/accounts/AccountDialog';
import { ImportDialog } from '../components/accounts/ImportDialog';
import { TransactionDialog } from '../components/accounts/TransactionDialog';
import { TransferDialog } from '../components/accounts/TransferDialog';
import { ExpenseSheet } from '../components/expense/ExpenseSheet';
import { EditButton } from '../components/common/EditButton';

export interface AccountsViewProps {
  currency?: SupportedCurrency;
}

// Display labels live in the dictionaries (accounts.type.<type>); only the icons are defined here.
const ACCOUNT_TYPE_ICONS: Record<AccountType, React.ReactNode> = {
  checking: <Wallet className="w-4 h-4 text-brand" />,
  savings: <PiggyBank className="w-4 h-4 text-coin" />,
  credit_card: <Building2 className="w-4 h-4 text-warning" />,
  investment: <TrendingUp className="w-4 h-4 text-info" />,
  cash: <Coins className="w-4 h-4 text-success" />,
};

export const AccountsView: React.FC<AccountsViewProps> = ({ currency = 'BRL' }) => {
  const { t, language } = useTranslation();

  // Queries
  const allAccounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  // Removed accounts stay only to name old entries.
  const accounts = useMemo(() => allAccounts.filter((a) => !a.isArchived), [allAccounts]);
  const [managed, setManaged] = useState<Account | null>(null);
  const [sheetTxId, setSheetTxId] = useState<string | null>(null);
  const transactions = useLiveQuery(() => db.transactions.orderBy('date').reverse().toArray(), [], []);
  const categories = useLiveQuery(() => db.categories.toArray(), [], []);

  // Filter state
  const [selectedAccountId, setSelectedAccountId] = useState<string | 'all'>('all');

  // Dialogs. `form` holds the transaction dialog: null closed, `editing` null while creating.
  const [form, setForm] = useState<{ editing: Transaction | null } | null>(null);
  const [transferDetail, setTransferDetail] = useState<Transaction | null>(null);
  const [isAddAccountOpen, setIsAddAccountOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);

  // Filtered transactions
  const filteredTransactions = useMemo(() => {
    if (selectedAccountId === 'all') return transactions;
    return transactions.filter((t) => t.accountId === selectedAccountId);
  }, [transactions, selectedAccountId]);

  // Category map
  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  // Account map
  const accountMap = useMemo(() => {
    const map = new Map<string, Account>();
    for (const a of allAccounts) map.set(a.id, a);
    return map;
  }, [allAccounts]);

  // Installments and bill payments open their own sheet, plain rows the form, transfers a summary.
  const openTransaction = (tx: Transaction) => {
    if (tx.installmentPlanId || tx.subscriptionId) setSheetTxId(tx.id);
    else if (canEditTransaction(tx)) setForm({ editing: tx });
    else setTransferDetail(tx);
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Actions Bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="hidden md:block">
          <h2 className="text-xl font-semibold text-text-primary tracking-tight">
            {t('nav.accounts')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-stretch sm:self-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsImportOpen(true)}
            leadingIcon={<Upload className="w-4 h-4" />}
          >
            {t('accounts.import_statement')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setIsAddAccountOpen(true)}
            leadingIcon={<Building2 className="w-4 h-4" />}
          >
            {t('accounts.new_account')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setForm({ editing: null })}
            leadingIcon={<Plus className="w-4 h-4" />}
          >
            {t('accounts.new_transaction')}
          </Button>
        </div>
      </div>

      {/* Account Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* All Accounts Selector card */}
        <div
          onClick={() => setSelectedAccountId('all')}
          className={`p-4 rounded-2xl border cursor-pointer transition-all ${
            selectedAccountId === 'all'
              ? 'bg-brand-subtle border-brand shadow-xs'
              : 'bg-surface-card border-border-subtle hover:border-border-strong'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-text-secondary">{t('accounts.all_accounts')}</span>
            <Wallet className="w-4 h-4 text-brand" />
          </div>
          <span className="text-[11px] text-text-secondary mt-1 block">
            {t('accounts.accounts_count', { count: accounts.length })}
          </span>
        </div>

        {accounts.map((acc) => {
          const isSelected = selectedAccountId === acc.id;
          const typeKey: AccountType = ACCOUNT_TYPE_ICONS[acc.type] ? acc.type : 'checking';

          return (
            <div
              key={acc.id}
              onClick={() => setSelectedAccountId(acc.id)}
              className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                isSelected
                  ? 'bg-brand-subtle border-brand shadow-xs'
                  : 'bg-surface-card border-border-subtle hover:border-border-strong'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-text-primary truncate">
                  {acc.name}
                </span>
                {ACCOUNT_TYPE_ICONS[typeKey]}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-text-secondary block truncate">
                  {t(`accounts.type.${typeKey}`)}
                </span>
                <EditButton name={acc.name} onClick={() => setManaged(acc)} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Transaction Ledger Table */}
      <Card
        title={
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-brand" />
            <span>
              {selectedAccountId === 'all'
                ? t('accounts.ledger_all')
                : t('accounts.ledger_for', { name: accountMap.get(selectedAccountId)?.name || '' })}
            </span>
          </div>
        }
        subtitle={t('accounts.entries_count', { count: filteredTransactions.length })}
      >
        {filteredTransactions.length === 0 ? (
          <p className="text-xs text-text-secondary py-8 text-center">
            {t('accounts.no_transactions')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-text-secondary text-xs">
                  <th className="py-2.5 px-3">{t('common.date')}</th>
                  <th className="py-2.5 px-3">{t('common.payee_description')}</th>
                  <th className="hidden sm:table-cell py-2.5 px-3">{t('common.account')}</th>
                  <th className="hidden sm:table-cell py-2.5 px-3">{t('common.category')}</th>
                  <th className="py-2.5 px-3 text-right">{t('common.value')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle/50">
                {filteredTransactions.map((tx) => {
                  const isIncome = tx.type === 'income';
                  const effect = balanceEffectCents(tx);
                  const isMoneyIn = isIncome || (effect !== null && effect > 0);
                  const rowLabel = tx.payee || tx.notes || t('common.no_description');
                  const catName = tx.categoryId
                    ? categoryMap.get(tx.categoryId) || t('common.category_general')
                    : tx.type === 'transfer'
                    ? t('common.tx_type.transfer')
                    : t('common.no_category');
                  const txAccount = accountMap.get(tx.accountId);
                  const accName = txAccount?.name || t('common.account');

                  return (
                    <tr key={tx.id} className="hover:bg-surface-hover/50 transition-colors">
                      <td className="py-2.5 px-3 tabular-nums text-text-secondary whitespace-nowrap">
                        {formatDateForLocale(tx.date, language)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-text-primary max-w-[10rem] sm:max-w-xs truncate">
                        {canDeleteTransaction(tx) || tx.installmentPlanId || tx.subscriptionId || tx.type === 'transfer' ? (
                          <button
                            type="button"
                            onClick={() => openTransaction(tx)}
                            aria-label={t('accounts.open_tx_aria', { name: rowLabel })}
                            data-testid={`ledger-open-${tx.id}`}
                            className="flex max-w-full items-center gap-1.5 text-left font-medium text-text-primary hover:text-brand focus-visible:text-brand outline-none"
                          >
                            <span className="truncate">{rowLabel}</span>
                            <Pencil className="w-3 h-3 shrink-0 text-text-secondary" aria-hidden="true" />
                          </button>
                        ) : (
                          rowLabel
                        )}
                        {tx.notes && tx.payee && (
                          <span className="block text-[10px] text-text-secondary font-normal truncate">
                            {tx.notes}
                          </span>
                        )}
                      </td>
                      <td className="hidden sm:table-cell py-2.5 px-3 whitespace-nowrap text-text-secondary">
                        {accName}
                      </td>
                      <td className="hidden sm:table-cell py-2.5 px-3 whitespace-nowrap">
                        <Badge variant="neutral" size="sm">
                          {catName}
                        </Badge>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right tabular-nums font-semibold whitespace-nowrap ${
                          isIncome ? 'text-success' : 'text-text-primary'
                        }`}
                      >
                        {isMoneyIn ? '+' : '-'}
                        {formatCurrency(tx.amountCents, txAccount?.currency || currency, language)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {form && (
        <TransactionDialog
          currency={currency}
          accounts={accounts}
          categories={categories}
          editing={form.editing}
          defaultAccountId={selectedAccountId !== 'all' ? selectedAccountId : accounts[0]?.id || ''}
          onClose={() => setForm(null)}
        />
      )}
      {transferDetail && (
        <TransferDialog
          currency={currency}
          transfer={transferDetail}
          accountMap={accountMap}
          onClose={() => setTransferDetail(null)}
        />
      )}
      <AccountDialog currency={currency} isOpen={isAddAccountOpen} onClose={() => setIsAddAccountOpen(false)} />
      <ImportDialog
        currency={currency}
        accounts={accounts}
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
      />
      {managed && (
        <EditDialog
          title={t('manage.edit', { name: managed.name })}
          fields={[{ key: 'name', label: t('manage.name'), value: managed.name }]}
          onClose={() => setManaged(null)}
          onSave={async ({ name }) => {
            if (!name.trim()) return t('manage.err_name');
            await db.accounts.update(managed.id, { name: name.trim(), updatedAt: new Date().toISOString() });
          }}
          deleteHint={t('manage.keeps_history')}
          onDelete={async () => {
            await removeAccount(db, managed.id);
            setSelectedAccountId('all');
          }}
        />
      )}
      <ExpenseSheet isOpen={sheetTxId !== null} editId={sheetTxId} currency={currency} onClose={() => setSheetTxId(null)} />
    </div>
  );
};
