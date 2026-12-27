/**
 * What was spent in a month, what is still due and what installments already claim.
 *
 * An installment purchase counts one parcel per month, starting in the month of the purchase;
 * everything else counts on its own date. Pure functions, integer cents only.
 */
import type { Cents, ISODate, InstallmentPlan, RecurringBill, Transaction, YearMonth } from '../types';
import { addMonths, formatISODate, formatYearMonth, getDaysInMonth, parseYearMonth } from './installments';
import { advanceNextDueDate } from './subscriptions';

export interface SpendingEntry {
  key: string;
  /** Ledger row to open when the user taps the entry; missing if the row is gone. */
  txId?: string;
  date: ISODate;
  payee: string;
  amountCents: Cents;
  categoryId: string | null;
  installment?: { index: number; total: number };
}

export function shiftMonth(ym: YearMonth, delta: number): YearMonth {
  const { year, month } = parseYearMonth(ym);
  const next = addMonths(year, month, delta);
  return formatYearMonth(next.year, next.month);
}

function monthsBetween(from: YearMonth, to: YearMonth): number {
  const a = parseYearMonth(from);
  const b = parseYearMonth(to);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

/** Newest first. Transfers and income are not spending. */
export function monthEntries(
  transactions: Transaction[],
  plans: InstallmentPlan[],
  ym: YearMonth
): SpendingEntry[] {
  const planRows = new Map<string, string>();
  const entries: SpendingEntry[] = [];

  for (const tx of transactions) {
    if (tx.installmentPlanId) {
      planRows.set(tx.installmentPlanId, tx.id);
    } else if (tx.type === 'expense' && tx.date.startsWith(ym)) {
      entries.push({
        key: tx.id,
        txId: tx.id,
        date: tx.date,
        payee: tx.payee,
        amountCents: tx.amountCents,
        categoryId: tx.categoryId,
      });
    }
  }

  const { year, month } = parseYearMonth(ym);
  for (const plan of plans) {
    const offset = monthsBetween(plan.purchaseDate.slice(0, 7), ym);
    const parcel = plan.installments[offset];
    if (offset < 0 || !parcel) continue;
    entries.push({
      key: `${plan.id}:${parcel.index}`,
      txId: planRows.get(plan.id),
      date: formatISODate(year, month, Number(plan.purchaseDate.slice(8, 10))),
      payee: plan.description,
      amountCents: parcel.amountCents,
      categoryId: plan.categoryId ?? null,
      installment: { index: parcel.index, total: plan.totalInstallments },
    });
  }

  return entries.sort((a, b) => b.date.localeCompare(a.date));
}

export const sumEntries = (entries: SpendingEntry[]): Cents =>
  entries.reduce((sum, e) => sum + e.amountCents, 0);

/** Totals per category, largest first. */
export function totalsByCategory(entries: SpendingEntry[]): { categoryId: string | null; cents: Cents }[] {
  const totals = new Map<string | null, Cents>();
  for (const e of entries) totals.set(e.categoryId, (totals.get(e.categoryId) ?? 0) + e.amountCents);
  return [...totals]
    .map(([categoryId, cents]) => ({ categoryId, cents }))
    .sort((a, b) => b.cents - a.cents);
}

/** Installment money already promised in each of the `count` months after `ym`. */
export function committedInstallments(
  plans: InstallmentPlan[],
  ym: YearMonth,
  count = 6
): { yearMonth: YearMonth; cents: Cents }[] {
  return Array.from({ length: count }, (_, i) => {
    const target = shiftMonth(ym, i + 1);
    return { yearMonth: target, cents: sumEntries(monthEntries([], plans, target)) };
  });
}

/** Unpaid bill charges up to the end of `ym`, overdue ones included. */
export function billsDueCents(bills: RecurringBill[], ym: YearMonth): Cents {
  const { year, month } = parseYearMonth(ym);
  const end = formatISODate(year, month, getDaysInMonth(year, month));
  let sum = 0;
  for (const bill of bills) {
    if (!bill.isActive) continue;
    let due = bill.nextDueDate;
    for (let guard = 0; due <= end && guard < 60; guard++) {
      sum += bill.amountCents;
      due = advanceNextDueDate(due, bill.cadence, bill.anchorDay);
    }
  }
  return sum;
}

export interface MonthOutlook {
  spentCents: Cents;
  dueCents: Cents;
  /** Limit minus spent and still due. Null until the user sets a limit. */
  remainingCents: Cents | null;
  /** Only for the current month, today included. */
  perDayCents: Cents | null;
}

export function monthOutlook(
  entries: SpendingEntry[],
  bills: RecurringBill[],
  ym: YearMonth,
  today: ISODate,
  limitCents: Cents | undefined
): MonthOutlook {
  const current = today.slice(0, 7);
  const spentCents = sumEntries(entries);
  const dueCents = ym >= current ? billsDueCents(bills, ym) - (ym > current ? billsDueCents(bills, shiftMonth(ym, -1)) : 0) : 0;
  const remainingCents = limitCents ? limitCents - spentCents - dueCents : null;
  let perDayCents: Cents | null = null;
  if (ym === current && remainingCents !== null && remainingCents > 0) {
    const { year, month } = parseYearMonth(ym);
    perDayCents = Math.floor(remainingCents / (getDaysInMonth(year, month) - Number(today.slice(8, 10)) + 1));
  }
  return { spentCents, dueCents, remainingCents, perDayCents };
}
