/**
 * src/core/split.ts
 *
 * Bilateral Zero-Sum Utility & IOU Split Ledger Engine for Keroo.
 * Implements:
 * 1. 50/50 utility splits with odd-cent absorption by payer (Invariant 7).
 * 2. Continuous zero-sum bilateral debt offsetting between parties.
 * 3. Running IOU balances & atomic settlement reconciliation to R$ 0,00.
 */

import type {
  Cents,
  ISODate,
  SplitExpense,
  SplitSettlement,
  SplitShare,
} from '../types';
import { assertNonNegativeCents, assertPositiveCents } from './currency';

// ============================================================================
// Types
// ============================================================================

export interface BilateralSummary {
  partyAId: string;
  partyBId: string;
  netBalanceCents: number; // >0: B owes A; <0: A owes B; 0: settled
  aPaidForBCents: Cents;
  bPaidForACents: Cents;
  bSettledToACents: Cents;
  aSettledToBCents: Cents;
  direction: 'A_OWES_B' | 'B_OWES_A' | 'SETTLED';
  settlementAmountCents: Cents; // abs(netBalanceCents)
}

// ============================================================================
// Split Algorithms (Invariants 3 & 7)
// ============================================================================

/**
 * Bilateral 50/50 Split with Odd-Cent Payer Absorption (Invariant 7).
 * In a 50/50 bilateral split of an odd cent total A (A % 2 !== 0),
 * the paying party absorbs the odd cent remainder:
 *   share_payer = ceil(A / 2) = floor(A / 2) + (A % 2)
 *   share_counterpart = floor(A / 2)
 *   share_payer + share_counterpart === A
 */
export function split50_50(
  totalAmountCents: Cents,
  payerPartyId: string,
  counterpartPartyId: string
): SplitShare[] {
  assertNonNegativeCents(totalAmountCents, 'split50_50: totalAmountCents');

  if (!payerPartyId || !counterpartPartyId) {
    throw new TypeError('[SplitError] Both payerPartyId and counterpartPartyId must be provided');
  }
  if (payerPartyId === counterpartPartyId) {
    throw new RangeError('[SplitError] payerPartyId and counterpartPartyId must be different parties');
  }

  const payerShare = Math.ceil(totalAmountCents / 2);
  const counterpartShare = Math.floor(totalAmountCents / 2);

  // Invariant verification
  if (payerShare + counterpartShare !== totalAmountCents) {
    throw new Error('[SplitError] Invariant violation: 50/50 shares do not conserve total amount');
  }

  return [
    { partyId: payerPartyId, shareCents: payerShare, percentage: 50 },
    { partyId: counterpartPartyId, shareCents: counterpartShare, percentage: 50 },
  ];
}

// ============================================================================
// Split Expense Factory
// ============================================================================

// ============================================================================
// Bilateral Debt Netting & Continuous Offsetting
// ============================================================================

/**
 * Returns a complete bilateral breakdown between partyA and partyB.
 */
export function calculateBilateralSummary(
  expenses: SplitExpense[],
  settlements: SplitSettlement[],
  partyAId: string,
  partyBId: string
): BilateralSummary {
  let aPaidForB = 0;
  let bPaidForA = 0;
  let bSettledToA = 0;
  let aSettledToB = 0;

  for (const exp of expenses) {
    if (exp.paidByPartyId === partyAId) {
      const bShare = exp.shares.find((s) => s.partyId === partyBId);
      if (bShare) aPaidForB += bShare.shareCents;
    } else if (exp.paidByPartyId === partyBId) {
      const aShare = exp.shares.find((s) => s.partyId === partyAId);
      if (aShare) bPaidForA += aShare.shareCents;
    }
  }

  for (const set of settlements) {
    if (set.fromPartyId === partyBId && set.toPartyId === partyAId) {
      bSettledToA += set.amountCents;
    } else if (set.fromPartyId === partyAId && set.toPartyId === partyBId) {
      aSettledToB += set.amountCents;
    }
  }

  const netBalanceCents = (aPaidForB - bPaidForA) - (bSettledToA - aSettledToB);

  let direction: BilateralSummary['direction'];
  if (netBalanceCents > 0) {
    direction = 'B_OWES_A';
  } else if (netBalanceCents < 0) {
    direction = 'A_OWES_B';
  } else {
    direction = 'SETTLED';
  }

  return {
    partyAId,
    partyBId,
    netBalanceCents,
    aPaidForBCents: aPaidForB,
    bPaidForACents: bPaidForA,
    bSettledToACents: bSettledToA,
    aSettledToBCents: aSettledToB,
    direction,
    settlementAmountCents: Math.abs(netBalanceCents),
  };
}

// ============================================================================
// Settlement Reconciliation
// ============================================================================

/**
 * Creates a SplitSettlement record representing payment from one party to another.
 */
export function createSettlement(
  fromPartyId: string,
  toPartyId: string,
  amountCents: Cents,
  date: ISODate,
  notes?: string,
  id?: string
): SplitSettlement {
  assertPositiveCents(amountCents, 'createSettlement: amountCents');

  if (fromPartyId === toPartyId) {
    throw new TypeError('[SplitError] fromPartyId cannot be the same as toPartyId');
  }

  return {
    id: id || `split_settle_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fromPartyId,
    toPartyId,
    amountCents,
    date,
    notes,
    createdAt: new Date().toISOString(),
  };
}
