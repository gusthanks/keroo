import { describe, it, expect } from 'vitest';
import {
  getStatementMonthForPurchase,
  getStatementDueDate,
  allocateInstallmentCents,
  calculateTabelaPrice,
  calculateFlatSurcharge,
  createInstallmentPlan,
} from '../core/installments';

describe('Credit Card Installment Engine (src/core/installments.ts)', () => {

  describe('First-Installment Cent Remainder Allocation (Invariant 2)', () => {
    it('allocates remainder strictly to 1st installment: R$ 100,00 in 3x = 3334, 3333, 3333', () => {
      const parts = allocateInstallmentCents(10000, 3);
      expect(parts).toEqual([3334, 3333, 3333]);
      const sum = parts.reduce((a, b) => a + b, 0);
      expect(sum).toBe(10000);
    });

    it('allocates remainder strictly to 1st installment: R$ 10,00 in 7x', () => {
      // 1000 / 7 = 142 remainder 6 -> 142 + 6 = 148 on 1st, 142 on remaining 6
      const parts = allocateInstallmentCents(1000, 7);
      expect(parts).toHaveLength(7);
      expect(parts[0]).toBe(148);
      for (let i = 1; i < 7; i++) {
        expect(parts[i]).toBe(142);
      }
      const sum = parts.reduce((a, b) => a + b, 0);
      expect(sum).toBe(1000);
    });

    it('allocates remainder strictly to 1st installment: 1 cent in 10x', () => {
      // 1 / 10 = 0 remainder 1 -> 1 on 1st, 0 on remaining 9
      const parts = allocateInstallmentCents(1, 10);
      expect(parts).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const sum = parts.reduce((a, b) => a + b, 0);
      expect(sum).toBe(1);
    });

    it('conserves exact total sum sum(I_k) === A for all N in [1, 24] with various odd amounts', () => {
      const testAmounts = [1, 2, 7, 10, 99, 100, 333, 1000, 10000, 10001, 240000, 999999];

      for (const amount of testAmounts) {
        for (let N = 1; N <= 24; N++) {
          const parts = allocateInstallmentCents(amount, N);
          expect(parts).toHaveLength(N);

          const sum = parts.reduce((a, b) => a + b, 0);
          expect(sum).toBe(amount);

          // Invariant 2 checks
          const base = Math.floor(amount / N);
          const remainder = amount % N;
          expect(parts[0]).toBe(base + remainder);
          for (let k = 1; k < N; k++) {
            expect(parts[k]).toBe(base);
          }
        }
      }
    });

    it('handles 1x (single installment) cleanly with zero remainder', () => {
      const parts = allocateInstallmentCents(5000, 1);
      expect(parts).toEqual([5000]);
    });

    it('handles 0 cents input cleanly', () => {
      const parts = allocateInstallmentCents(0, 5);
      expect(parts).toEqual([0, 0, 0, 0, 0]);
    });

    it('throws RangeError on invalid N (< 1 or > 24)', () => {
      expect(() => allocateInstallmentCents(1000, 0)).toThrow(RangeError);
      expect(() => allocateInstallmentCents(1000, 25)).toThrow(RangeError);
      expect(() => allocateInstallmentCents(1000, 3.5)).toThrow(RangeError);
    });
  });

  describe('Statement Mapping & Closing Day Cutoffs', () => {
    it('lands on current month bill if purchase date <= closing day', () => {
      // Closing day 20: purchase on Oct 16 <= 20 -> Oct bill ('2026-10')
      expect(getStatementMonthForPurchase('2026-10-16', 20)).toBe('2026-10');
      // Purchase exactly on closing day 20 -> Oct bill ('2026-10')
      expect(getStatementMonthForPurchase('2026-10-20', 20)).toBe('2026-10');
      // Purchase on day 1 -> Oct bill ('2026-10')
      expect(getStatementMonthForPurchase('2026-10-01', 20)).toBe('2026-10');
    });

    it('lands on next month bill if purchase date > closing day', () => {
      // Closing day 20: purchase on Oct 21 > 20 -> Nov bill ('2026-11')
      expect(getStatementMonthForPurchase('2026-10-21', 20)).toBe('2026-11');
      // Purchase on Oct 31 > 20 -> Nov bill ('2026-11')
      expect(getStatementMonthForPurchase('2026-10-31', 20)).toBe('2026-11');
    });

    it('advances year boundary when December purchase is made after closing day', () => {
      // Closing day 15: purchase on Dec 20 > 15 -> Jan of next year ('2027-01')
      expect(getStatementMonthForPurchase('2026-12-20', 15)).toBe('2027-01');
      // Purchase on Dec 10 <= 15 -> Dec bill ('2026-12')
      expect(getStatementMonthForPurchase('2026-12-10', 15)).toBe('2026-12');
    });

    it('clamps closing day for February and 30-day months', () => {
      // Closing day 31 in April (30 days): clamped to 30. Purchase on Apr 30 <= 30 -> Apr bill
      expect(getStatementMonthForPurchase('2026-04-30', 31)).toBe('2026-04');

      // Closing day 31 in Feb 2026 (28 days): clamped to 28. Purchase on Feb 28 <= 28 -> Feb bill
      expect(getStatementMonthForPurchase('2026-02-28', 31)).toBe('2026-02');
    });

    it('calculates statement due date with proper month placement and clamping', () => {
      // dueDay (27) >= closingDay (20): same month
      expect(getStatementDueDate('2026-10', 20, 27)).toBe('2026-10-27');

      // dueDay (5) < closingDay (25): next month
      expect(getStatementDueDate('2026-10', 25, 5)).toBe('2026-11-05');

      // dueDay (31) clamped in February
      expect(getStatementDueDate('2026-02', 10, 31)).toBe('2026-02-28');
      expect(getStatementDueDate('2024-02', 10, 31)).toBe('2024-02-29');

      // Year boundary for dueDay < closingDay in December
      expect(getStatementDueDate('2026-12', 25, 5)).toBe('2027-01-05');
    });
  });

  describe('Tabela Price Compound Interest & Surcharge Calculations', () => {
    it('calculates exact Tabela Price amortization with zero balance at end', () => {
      // R$ 1.000,00 (100000 cents) at 1.99% per month for 3 installments
      const schedule = calculateTabelaPrice(100000, 0.0199, 3);
      expect(schedule.items).toHaveLength(3);
      expect(schedule.totalPrincipalCents).toBe(100000);

      // Verify each installment amount = principal + interest
      let accumulatedPrincipal = 0;
      let accumulatedInterest = 0;
      for (const item of schedule.items) {
        expect(item.amountCents).toBe(item.principalCents + item.interestCents);
        accumulatedPrincipal += item.principalCents;
        accumulatedInterest += item.interestCents;
      }

      expect(accumulatedPrincipal).toBe(100000);
      expect(accumulatedInterest).toBe(schedule.totalInterestCents);
      expect(schedule.totalAmountCents).toBe(100000 + accumulatedInterest);
      // Final remaining principal is 0
      expect(schedule.items[2].remainingPrincipalCents).toBe(0);
    });

    it('handles zero interest rate cleanly in calculateTabelaPrice', () => {
      const schedule = calculateTabelaPrice(10000, 0, 3);
      expect(schedule.totalAmountCents).toBe(10000);
      expect(schedule.totalInterestCents).toBe(0);
      expect(schedule.items[0].amountCents).toBe(3334);
      expect(schedule.items[1].amountCents).toBe(3333);
      expect(schedule.items[2].amountCents).toBe(3333);
    });

    it('calculates flat percentage surcharge fees', () => {
      // 5% surcharge on R$ 100,00 (10000 cents) = 500 cents -> total 10500 cents
      const result = calculateFlatSurcharge(10000, { percent: 5 });
      expect(result.surchargeCents).toBe(500);
      expect(result.totalAmountCents).toBe(10500);
    });

    it('calculates fixed fee surcharge', () => {
      const result = calculateFlatSurcharge(10000, { fixedFeeCents: 350 });
      expect(result.surchargeCents).toBe(350);
      expect(result.totalAmountCents).toBe(10350);
    });

    it('calculates combined percent and fixed fee surcharge', () => {
      const result = calculateFlatSurcharge(10000, { percent: 5, fixedFeeCents: 200 });
      expect(result.surchargeCents).toBe(700);
      expect(result.totalAmountCents).toBe(10700);
    });
  });

  describe('Full Installment Plan Generator', () => {
    it('creates a clean 3x installment plan with closing day cutoff and remainder allocation', () => {
      const plan = createInstallmentPlan({
        id: 'plan_test_notebook',
        accountId: 'acc_nubank_card',
        description: 'Notebook Dell Inspiron',
        principalCents: 240001, // R$ 2.400,01 -> 1 cent remainder
        totalInstallments: 3,
        purchaseDate: '2026-10-16', // <= closingDay 20 -> starts 2026-10
        closingDay: 20,
        dueDay: 27,
      });

      expect(plan.id).toBe('plan_test_notebook');
      expect(plan.totalAmountCents).toBe(240001);
      expect(plan.originalPrincipalCents).toBe(240001);
      expect(plan.totalInstallments).toBe(3);
      expect(plan.installments).toHaveLength(3);

      // Remainder cent on 1st installment
      expect(plan.installments[0].amountCents).toBe(80001);
      expect(plan.installments[0].statementMonth).toBe('2026-10');
      expect(plan.installments[0].dueDate).toBe('2026-10-27');
      expect(plan.installments[0].index).toBe(1);

      expect(plan.installments[1].amountCents).toBe(80000);
      expect(plan.installments[1].statementMonth).toBe('2026-11');
      expect(plan.installments[1].dueDate).toBe('2026-11-27');
      expect(plan.installments[1].index).toBe(2);

      expect(plan.installments[2].amountCents).toBe(80000);
      expect(plan.installments[2].statementMonth).toBe('2026-12');
      expect(plan.installments[2].dueDate).toBe('2026-12-27');
      expect(plan.installments[2].index).toBe(3);

      const totalSum = plan.installments.reduce((sum, inst) => sum + inst.amountCents, 0);
      expect(totalSum).toBe(240001);
    });

    it('creates an installment plan with compound interest (Tabela Price)', () => {
      const plan = createInstallmentPlan({
        accountId: 'acc_card',
        description: 'Smartphone 12x Financiado',
        principalCents: 120000, // R$ 1.200,00
        totalInstallments: 12,
        purchaseDate: '2026-10-25', // > closingDay 20 -> starts 2026-11
        closingDay: 20,
        dueDay: 27,
        interestType: 'compound_monthly',
        monthlyInterestRate: 0.02, // 2% / mo
      });

      expect(plan.interestType).toBe('compound_monthly');
      expect(plan.interestRateMonthly).toBe(0.02);
      expect(plan.installments).toHaveLength(12);
      expect(plan.installments[0].statementMonth).toBe('2026-11');

      // Verify total conservation
      const sumAmounts = plan.installments.reduce((acc, i) => acc + i.amountCents, 0);
      expect(sumAmounts).toBe(plan.totalAmountCents);
      expect(plan.totalAmountCents).toBeGreaterThan(120000);
    });

    it('creates an installment plan with flat surcharge', () => {
      const plan = createInstallmentPlan({
        accountId: 'acc_card',
        description: 'Furniture with 10% fee',
        principalCents: 100000,
        totalInstallments: 5,
        purchaseDate: '2026-10-10',
        closingDay: 20,
        dueDay: 27,
        interestType: 'flat_surcharge',
        surchargePercent: 10,
      });

      expect(plan.totalAmountCents).toBe(110000);
      expect(plan.installments).toHaveLength(5);
      const sum = plan.installments.reduce((a, b) => a + b.amountCents, 0);
      expect(sum).toBe(110000);
      expect(plan.installments[0].amountCents).toBe(22000);
    });
  });
  describe('Regression: flat surcharge split & strict date parsing', () => {
    it('never produces negative interest per installment and keeps exact sums', () => {
      // Old code: interest_1 = 10 - 18 = -8 cents.
      const plan = createInstallmentPlan({
        accountId: 'acc_card',
        description: 'Tiny fee',
        principalCents: 99,
        totalInstallments: 10,
        purchaseDate: '2026-10-10',
        closingDay: 20,
        dueDay: 27,
        interestType: 'flat_surcharge',
        surchargeFeeCents: 1,
      });
      const sumAmount = plan.installments.reduce((a, b) => a + b.amountCents, 0);
      const sumInterest = plan.installments.reduce((a, b) => a + b.interestCents, 0);
      const sumPrincipal = plan.installments.reduce((a, b) => a + b.principalCents, 0);
      expect(sumAmount).toBe(plan.totalAmountCents);
      expect(sumInterest).toBe(1);
      expect(sumPrincipal).toBe(99);
      for (const it of plan.installments) {
        expect(it.interestCents).toBeGreaterThanOrEqual(0);
        expect(it.principalCents).toBeGreaterThanOrEqual(0);
        expect(it.principalCents + it.interestCents).toBe(it.amountCents);
      }
    });

    it('keeps exact sums with a percentage surcharge and remainders on the 1st installment', () => {
      const plan = createInstallmentPlan({
        accountId: 'acc_card',
        description: 'Odd fee',
        principalCents: 100001,
        totalInstallments: 7,
        purchaseDate: '2026-10-10',
        closingDay: 20,
        dueDay: 27,
        interestType: 'flat_surcharge',
        surchargePercent: 3,
      });
      const surcharge = plan.totalAmountCents - 100001;
      expect(plan.installments.reduce((a, b) => a + b.interestCents, 0)).toBe(surcharge);
      expect(plan.installments.reduce((a, b) => a + b.amountCents, 0)).toBe(plan.totalAmountCents);
      expect(plan.installments.every((i) => i.interestCents >= 0)).toBe(true);
    });

  });
});
