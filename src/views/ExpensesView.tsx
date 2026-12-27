import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { monthEntries, sumEntries, type SpendingEntry } from '../core/spending';
import { formatCurrency } from '../core/currency';
import { formatDateForLocale, getLocalYearMonth } from '../core/dates';
import { useTranslation } from '../i18n';
import { MonthSwitcher } from '../components/common/MonthSwitcher';
import { ExpenseSheet } from '../components/expense/ExpenseSheet';
import type { Category, SupportedCurrency } from '../types';

/** One expense; tapping opens it for correction. */
export const EntryRow: React.FC<{
  entry: SpendingEntry;
  categories: Category[];
  currency: SupportedCurrency;
  onOpen: (txId: string) => void;
}> = ({ entry, categories, currency, onOpen }) => {
  const { t, language } = useTranslation();
  const category = categories.find((c) => c.id === entry.categoryId)?.name ?? t('common.no_category');
  return (
    <li>
      <button
        type="button"
        disabled={!entry.txId}
        onClick={() => entry.txId && onOpen(entry.txId)}
        className="w-full min-h-[52px] flex items-center justify-between gap-3 py-2 text-left"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-text-primary">{entry.payee}</span>
          <span className="block truncate text-xs text-text-secondary">
            {formatDateForLocale(entry.date, language, { year: undefined })}
            {' · '}
            {category}
            {entry.installment && ` · ${entry.installment.index}/${entry.installment.total}`}
          </span>
        </span>
        <span className="shrink-0 text-sm tabular-nums text-text-primary">
          {formatCurrency(entry.amountCents, currency, language)}
        </span>
      </button>
    </li>
  );
};

export const ExpensesView: React.FC<{ currency: SupportedCurrency }> = ({ currency }) => {
  const { t, language } = useTranslation();
  const [month, setMonth] = useState(getLocalYearMonth());
  const [editId, setEditId] = useState<string | null>(null);
  const transactions = useLiveQuery(() => db.transactions.toArray(), [], []);
  const plans = useLiveQuery(() => db.installment_plans.toArray(), [], []);
  const categories = useLiveQuery(() => db.categories.toArray(), [], []);
  const entries = monthEntries(transactions, plans, month);

  return (
    <div className="max-w-xl mx-auto space-y-4">
      <MonthSwitcher value={month} onChange={setMonth} />
      <p className="text-center text-2xl font-semibold tabular-nums text-text-primary">
        {formatCurrency(sumEntries(entries), currency, language)}
      </p>
      {entries.length === 0 ? (
        <p className="text-center text-sm text-text-secondary py-8">{t('home.no_entries')}</p>
      ) : (
        <ul className="divide-y divide-border-subtle" data-testid="expense-list">
          {entries.map((e) => (
            <EntryRow key={e.key} entry={e} categories={categories} currency={currency} onOpen={setEditId} />
          ))}
        </ul>
      )}
      <ExpenseSheet isOpen={editId !== null} editId={editId} currency={currency} onClose={() => setEditId(null)} />
    </div>
  );
};
