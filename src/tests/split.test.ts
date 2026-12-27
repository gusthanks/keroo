import { describe, it, expect } from 'vitest';
import {
  split50_50,
  calculateBilateralSummary,
  createSettlement,
} from '../core/split';
import { halfAndHalf, netBalance } from './helpers';
import type { SplitExpense } from '../types';

describe('Bilateral Split & IOU Ledger Engine (src/core/split.ts)', () => {
  describe('Odd-Cent Payer Absorption Invariant (Invariant 7)', () => {
    it('absorbs odd cent by payer on 1 cent total', () => {
      // 1 cent: payer = ceil(1/2) = 1, counterpart = floor(1/2) = 0
      const shares = split50_50(1, 'USER', 'party_camila');
      expect(shares).toEqual([
        { partyId: 'USER', shareCents: 1, percentage: 50 },
        { partyId: 'party_camila', shareCents: 0, percentage: 50 },
      ]);
      expect(shares[0].shareCents + shares[1].shareCents).toBe(1);
    });

    it('absorbs odd cent by payer on 3 cents total', () => {
      // 3 cents: payer = ceil(3/2) = 2, counterpart = floor(3/2) = 1
      const shares = split50_50(3, 'USER', 'party_camila');
      expect(shares).toEqual([
        { partyId: 'USER', shareCents: 2, percentage: 50 },
        { partyId: 'party_camila', shareCents: 1, percentage: 50 },
      ]);
      expect(shares[0].shareCents + shares[1].shareCents).toBe(3);
    });

    it('absorbs odd cent by payer on 10001 cents (R$ 100,01) total', () => {
      // 10001 cents: payer = ceil(10001/2) = 5001, counterpart = floor(10001/2) = 5000
      const shares = split50_50(10001, 'USER', 'party_camila');
      expect(shares).toEqual([
        { partyId: 'USER', shareCents: 5001, percentage: 50 },
        { partyId: 'party_camila', shareCents: 5000, percentage: 50 },
      ]);
      expect(shares[0].shareCents + shares[1].shareCents).toBe(10001);
    });

    it('splits even cent amounts exactly 50/50', () => {
      // 100 cents (R$ 1,00): 50 and 50
      const shares = split50_50(100, 'USER', 'party_camila');
      expect(shares).toEqual([
        { partyId: 'USER', shareCents: 50, percentage: 50 },
        { partyId: 'party_camila', shareCents: 50, percentage: 50 },
      ]);

      // 240000 cents (R$ 2.400,00): 120000 and 120000
      const rentShares = split50_50(240000, 'USER', 'party_camila');
      expect(rentShares).toEqual([
        { partyId: 'USER', shareCents: 120000, percentage: 50 },
        { partyId: 'party_camila', shareCents: 120000, percentage: 50 },
      ]);
    });
  });

  describe('Bilateral Netting Invariance & Continuous Offsetting', () => {
    it('satisfies zero-sum anti-symmetry: netBalance(A, B) === -netBalance(B, A)', () => {
      const exp1: SplitExpense = {
        id: 'e1',
        description: 'Dinner',
        totalAmountCents: 20000,
        currency: 'BRL',
        date: '2026-10-10',
        paidByPartyId: 'USER',
        splitMethod: 'equal_50_50',
        shares: [
          { partyId: 'USER', shareCents: 10000 },
          { partyId: 'party_camila', shareCents: 10000 },
        ],
        createdAt: '',
      };

      const exp2: SplitExpense = {
        id: 'e2',
        description: 'Groceries',
        totalAmountCents: 6000,
        currency: 'BRL',
        date: '2026-10-12',
        paidByPartyId: 'party_camila',
        splitMethod: 'equal_50_50',
        shares: [
          { partyId: 'USER', shareCents: 3000 },
          { partyId: 'party_camila', shareCents: 3000 },
        ],
        createdAt: '',
      };

      // USER paid 20000 (Camila owes 10000)
      // Camila paid 6000 (USER owes 3000)
      // Net for USER: +10000 - 3000 = +7000 (Camila owes USER R$ 70,00)
      const balanceUser = netBalance([exp1, exp2], [], 'USER', 'party_camila');
      const balanceCamila = netBalance([exp1, exp2], [], 'party_camila', 'USER');

      expect(balanceUser).toBe(7000);
      expect(balanceCamila).toBe(-7000);
      expect(balanceUser).toBe(-balanceCamila);
    });

    it('offsets mutual expenses and settlements continuously', () => {
      // USER pays electricity: R$ 300,00 -> Camila owes 15000
      const exp1 = halfAndHalf('Electricity bill', 30000, '2026-10-01', 'USER', 'party_camila');

      // Camila pays water: R$ 100,00 -> USER owes 5000
      const exp2 = halfAndHalf('Water bill', 10000, '2026-10-05', 'party_camila', 'USER');

      // Net balance before settlement: 15000 - 5000 = 10000 (Camila owes USER R$ 100,00)
      let net = netBalance([exp1, exp2], [], 'USER', 'party_camila');
      expect(net).toBe(10000);

      // Camila sends partial PIX of R$ 60,00 (6000 cents) to USER
      const partialSettlement = createSettlement('party_camila', 'USER', 6000, '2026-10-08', 'Partial PIX');

      // Net balance after partial settlement: 10000 - 6000 = 4000 (Camila still owes 4000 cents)
      net = netBalance([exp1, exp2], [partialSettlement], 'USER', 'party_camila');
      expect(net).toBe(4000);

      // Provide detailed summary
      const summary = calculateBilateralSummary(
        [exp1, exp2],
        [partialSettlement],
        'USER',
        'party_camila'
      );
      expect(summary.netBalanceCents).toBe(4000);
      expect(summary.aPaidForBCents).toBe(15000);
      expect(summary.bPaidForACents).toBe(5000);
      expect(summary.bSettledToACents).toBe(6000);
      expect(summary.aSettledToBCents).toBe(0);
      expect(summary.direction).toBe('B_OWES_A');
      expect(summary.settlementAmountCents).toBe(4000);
    });

    it('reconciles net balance exactly to R$ 0,00 when the debtor pays the suggested amount', () => {
      const exp1 = halfAndHalf('Rent & Condo', 240000, '2026-10-01', 'USER', 'party_camila');

      // Camila owes USER 120000 cents
      const initialBalance = netBalance([exp1], [], 'USER', 'party_camila');
      expect(initialBalance).toBe(120000);

      const { direction, settlementAmountCents } = calculateBilateralSummary([exp1], [], 'USER', 'party_camila');
      expect(direction).toBe('B_OWES_A');
      expect(settlementAmountCents).toBe(120000);
      const fullSettlement = createSettlement('party_camila', 'USER', settlementAmountCents, '2026-10-16', 'PIX');

      // Adding the full settlement to the ledger nets balance to 0
      const reconciledBalance = netBalance(
        [exp1],
        [fullSettlement],
        'USER',
        'party_camila'
      );
      expect(reconciledBalance).toBe(0);
    });
  });
  describe('Regression: party validation', () => {
    it('rejects payer === counterpart', () => {
      expect(() => split50_50(1000, 'USER', 'USER')).toThrow(RangeError);
    });
  });
});
