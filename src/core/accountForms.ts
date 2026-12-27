/**
 * src/core/accountForms.ts
 *
 * Small pure helpers shared by the Accounts / Credit Cards / Subscriptions /
 * Dashboard views: form-field parsing (day of month, percentage rates),
 * currency symbol lookup, the lists behind the bill form and badges and the
 * dashboard bills-radar selector. No UI, no DB access, no money floats.
 */

import type {
  ISODate,
  RecurringBill,
  SubscriptionCadence,
  SubscriptionPaymentStatus,
  SupportedCurrency,
  SupportedLocale,
} from '../types';
import { evaluateSubscriptionStatus } from './subscriptions';
import { diffCalendarDays } from './dates';

/** Every billing cadence, in the order the form offers them. Labels: i18n `subscriptions.cadence.*`. */
export const BILL_CADENCES: readonly SubscriptionCadence[] = [
  'weekly',
  'biweekly',
  'monthly',
  'bimonthly',
  'quarterly',
  'semi_annually',
  'annually',
];

/** Badge colour of each bill status. Labels: i18n `subscriptions.status.*`. */
export const BILL_STATUS_VARIANT: Record<
  SubscriptionPaymentStatus,
  'success' | 'info' | 'warning' | 'danger'
> = {
  PAID_OK: 'success',
  UPCOMING_SAFE: 'info',
  DUE_SOON: 'warning',
  DUE_TODAY: 'warning',
  OVERDUE: 'danger',
};

/** Currency symbol for labels, e.g. 'R$', '$', '€'. */
export function getCurrencySymbol(currency: SupportedCurrency, locale: SupportedLocale): string {
  try {
    const part = new Intl.NumberFormat(locale, { style: 'currency', currency })
      .formatToParts(0)
      .find((p) => p.type === 'currency');
    return part?.value ?? currency;
  } catch {
    return currency;
  }
}

/**
 * Parses a user-typed percentage accepting a decimal comma ('1,99' → 1.99) or
 * dot ('1.99'). Returns null for empty, non-finite or malformed input.
 * (A rate is not money, so a JS number is fine here.)
 */
export function parsePercentInput(raw: string): number | null {
  const s = (raw ?? '').trim().replace(/\s|%/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Parses a day-of-month field (integer 1..31). Returns null when invalid. */
export function parseDayOfMonth(raw: string | number): number | null {
  const s = String(raw ?? '').trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 31 ? n : null;
}

export interface RadarBill {
  bill: RecurringBill;
  status: SubscriptionPaymentStatus;
  daysUntilDue: number;
}

/**
 * Dashboard bills radar: ACTIVE bills that are overdue or due within
 * `windowDays` days (default 3), sorted by nextDueDate ascending (so overdue
 * bills come first). Status is computed from the due date relative to today.
 */
export function selectRadarBills(
  bills: RecurringBill[],
  today: ISODate,
  windowDays = 3
): RadarBill[] {
  const out: RadarBill[] = [];
  for (const bill of bills) {
    if (!bill.isActive) continue;
    const daysUntilDue = diffCalendarDays(today, bill.nextDueDate);
    if (daysUntilDue > windowDays) continue;
    const status = evaluateSubscriptionStatus({ nextDueDate: bill.nextDueDate }, today);
    out.push({ bill, status, daysUntilDue });
  }
  return out.sort((a, b) =>
    a.bill.nextDueDate < b.bill.nextDueDate ? -1 : a.bill.nextDueDate > b.bill.nextDueDate ? 1 : 0
  );
}
