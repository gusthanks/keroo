/**
 * Small builders shared by the engine tests, made only from functions the app
 * itself uses, so what they prove is what the app does.
 */

import { split50_50, calculateBilateralSummary } from '../core/split';
import { advanceNextDueDate } from '../core/subscriptions';
import type { ISODate, SplitExpense, SplitSettlement, SubscriptionCadence } from '../types';

/** The first `count` due dates of a bill, each one advanced from the previous. */
export function billCycles(
  startDate: ISODate,
  cadence: SubscriptionCadence,
  anchorDay: number,
  count: number
): ISODate[] {
  const dates: ISODate[] = [startDate];
  while (dates.length < count) {
    dates.push(advanceNextDueDate(dates[dates.length - 1], cadence, anchorDay));
  }
  return dates;
}

/** A 50/50 expense, with the shares the Split screen would store. */
export function halfAndHalf(
  description: string,
  totalAmountCents: number,
  date: ISODate,
  paidByPartyId: string,
  counterpartPartyId: string
): SplitExpense {
  return {
    id: `exp_${description}`,
    description,
    totalAmountCents,
    currency: 'BRL',
    date,
    paidByPartyId,
    splitMethod: 'equal_50_50',
    shares: split50_50(totalAmountCents, paidByPartyId, counterpartPartyId),
    createdAt: '',
  };
}

/** Net balance between two people: positive when B owes A. */
export function netBalance(
  expenses: SplitExpense[],
  settlements: SplitSettlement[],
  partyAId: string,
  partyBId: string
): number {
  return calculateBilateralSummary(expenses, settlements, partyAId, partyBId).netBalanceCents;
}
