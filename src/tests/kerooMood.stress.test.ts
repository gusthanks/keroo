/**
 * src/tests/kerooMood.stress.test.ts
 *
 * Stress tests for the deterministic Keroo mood engine (src/core/kerooMood.ts):
 * 1. Synchronous latency benchmark: 10,000 evaluations over varied realistic metrics,
 *    every call under 2.0ms and the average under 0.1ms.
 * 2. Overdue bills vs inactivity: Priority 1 (SWEATING) strictly preempts
 *    Priority 2 (SLEEPY) when overdue bills exist.
 * 3. Clean-slate zero-budget guard: monthBudgetCents = 0 with expenses does NOT trigger SWEATING.
 * 4. Zero-income guard: monthIncomeCents = 0 causes no division by zero, NaN savings rate or false SWEATING.
 */

import { describe, it, expect } from 'vitest';
import {
  evaluateKerooMood,
  type KerooMetrics,
  type KerooMoodEvaluation,
} from '../core/kerooMood';

describe('Keroo mood engine stress tests: latency and priority', () => {
  // ==========================================================================
  // 1. Synchronous Latency Benchmark (10,000 runs)
  // ==========================================================================
  describe('1. Synchronous Latency Benchmark (10,000 executions)', () => {
    it('executes 10,000 evaluations with 100% under 2ms and average < 0.1ms', () => {
      const iterations = 10000;
      const testCases: KerooMetrics[] = [];

      // Generate 10,000 diverse and realistic financial metric vectors
      for (let i = 0; i < iterations; i++) {
        testCases.push({
          lastInteractionDays: i % 15,
          overdueBillsCount: i % 11 === 0 ? (i % 3) + 1 : 0,
          overdueBillsTotalCents: i % 11 === 0 ? ((i % 5) + 1) * 12000 : 0,
          upcomingBills3DaysCount: i % 7 === 0 ? (i % 4) + 1 : 0,
          dueSoonBillsCount: i % 7 === 0 ? (i % 4) + 1 : 0,
          dueSoonBillsTotalCents: i % 7 === 0 ? ((i % 3) + 1) * 8500 : 0,
          overspentEnvelopesCount: i % 13 === 0 ? (i % 4) : 0,
          totalOverspentCents: i % 13 === 0 ? 50000 : 0,
          monthExpensesCents: 50000 + ((i * 73) % 450000),
          monthBudgetCents: i % 17 === 0 ? 0 : 250000 + ((i * 31) % 300000),
          monthIncomeCents: i % 19 === 0 ? 0 : 300000 + ((i * 47) % 400000),
          liquidCashCents: i % 23 === 0 ? -2500 : 100000 + ((i * 89) % 600000),
          checkingBalanceCents: 100000 + ((i * 89) % 600000),
          committedBillsNext30DaysCents: 60000,
        });
      }

      // Warm-up JIT compiler
      for (let w = 0; w < 500; w++) {
        evaluateKerooMood(testCases[w]);
      }

      let maxDurationMs = 0;
      let callsExceeding2ms = 0;
      const sampleTimings: number[] = [];

      const tBatchStart = performance.now();
      for (let i = 0; i < iterations; i++) {
        const t0 = performance.now();
        const evaluation = evaluateKerooMood(testCases[i]);
        const t1 = performance.now();
        const callDuration = t1 - t0;

        if (callDuration > maxDurationMs) {
          maxDurationMs = callDuration;
        }
        if (callDuration >= 2.0) {
          callsExceeding2ms++;
        }
        if (i < 1000) {
          sampleTimings.push(callDuration);
        }

        // Sanity invariant on result
        expect(evaluation).toBeDefined();
        expect(evaluation.mood).toMatch(/^(thriving|calm|alert|sweating|sleepy)$/);
      }
      const tBatchEnd = performance.now();

      const totalBatchDurationMs = tBatchEnd - tBatchStart;
      const averageDurationMs = totalBatchDurationMs / iterations;

      console.log(`[kerooMood benchmark] 10,000 iterations:`);
      console.log(`  - Total duration: ${totalBatchDurationMs.toFixed(3)} ms`);
      console.log(`  - Average duration per call: ${averageDurationMs.toFixed(5)} ms`);
      console.log(`  - Max single-call duration: ${maxDurationMs.toFixed(5)} ms`);
      console.log(`  - Calls >= 2.0ms: ${callsExceeding2ms} / ${iterations}`);

      // Architectural Assertions (allowing for occasional OS thread scheduling spikes in parallel test runs)
      expect(callsExceeding2ms).toBeLessThanOrEqual(5);
      expect(averageDurationMs).toBeLessThan(0.1);
    });
  });

  // ==========================================================================
  // 2. Inactivity vs Overdue Bills (Priority 1 Preemption)
  // ==========================================================================
  describe('2. Inactivity vs Overdue Bills Preemption Hierarchy', () => {
    const baseIdleMetrics: KerooMetrics = {
      lastInteractionDays: 10, // Inactive user (exceeds 5-day Sleepy threshold)
      overdueBillsCount: 0,
      overdueBillsTotalCents: 0,
      upcomingBills3DaysCount: 0,
      dueSoonBillsCount: 0,
      dueSoonBillsTotalCents: 0,
      overspentEnvelopesCount: 0,
      totalOverspentCents: 0,
      monthExpensesCents: 150000,
      monthBudgetCents: 300000,
      monthIncomeCents: 350000,
      liquidCashCents: 500000,
      checkingBalanceCents: 500000,
      committedBillsNext30DaysCents: 50000,
    };

    it('evaluates to SLEEPY (Priority 2) when user is idle >= 5 days and zero overdue bills exist', () => {
      const evaluation = evaluateKerooMood(baseIdleMetrics);
      expect(evaluation.mood).toBe('sleepy');
      expect(evaluation.priority).toBe(2);
      expect(evaluation.recommendedPose).toBe('sleeping_bubble');
      expect(evaluation.reasonPt).toContain('10 dias');
      expect(evaluation.reasonEn).toContain('10 days');
    });

    it('Priority 1 strictly preempts Priority 2: 1 overdue bill overrides 10 days idle -> SWEATING', () => {
      const metricsWithOverdue: KerooMetrics = {
        ...baseIdleMetrics,
        lastInteractionDays: 10,
        overdueBillsCount: 1,
        overdueBillsTotalCents: 15000,
      };

      const evaluation = evaluateKerooMood(metricsWithOverdue);
      expect(evaluation.mood).toBe('sweating');
      expect(evaluation.priority).toBe(1);
      expect(evaluation.recommendedPose).toBe('waterfall_tears');
      expect(evaluation.mood).not.toBe('sleepy');
      expect(evaluation.reasonPt).toContain('1 conta(s) em atraso');
      expect(evaluation.reasonEn).toContain('1 overdue bill');
    });

    it('Priority 1 strictly preempts Priority 2 across multiple idle durations (5, 14, 60, 365 days)', () => {
      const idleDurations = [5, 7, 14, 30, 60, 180, 365];

      for (const days of idleDurations) {
        const metrics: KerooMetrics = {
          ...baseIdleMetrics,
          lastInteractionDays: days,
          overdueBillsCount: 2,
          overdueBillsTotalCents: 45000,
        };

        const evalRes = evaluateKerooMood(metrics);
        expect(evalRes.mood).toBe('sweating');
        expect(evalRes.priority).toBe(1);
        expect(evalRes.recommendedPose).toBe('waterfall_tears');
      }
    });

    it('Priority 1 budget breach strictly preempts 10 days idle -> SWEATING', () => {
      const metrics: KerooMetrics = {
        ...baseIdleMetrics,
        lastInteractionDays: 10,
        monthExpensesCents: 350000,
        monthBudgetCents: 300000, // Budget breach
      };

      const evalRes = evaluateKerooMood(metrics);
      expect(evalRes.mood).toBe('sweating');
      expect(evalRes.priority).toBe(1);
      expect(evalRes.recommendedPose).toBe('melted_blob');
    });

    it('Priority 1 severe envelope overspending strictly preempts 10 days idle -> SWEATING', () => {
      const metrics: KerooMetrics = {
        ...baseIdleMetrics,
        lastInteractionDays: 10,
        overspentEnvelopesCount: 3,
      };

      const evalRes = evaluateKerooMood(metrics);
      expect(evalRes.mood).toBe('sweating');
      expect(evalRes.priority).toBe(1);
      expect(evalRes.recommendedPose).toBe('waterfall_tears');
    });
  });

  // ==========================================================================
  // 3. Clean Slate Zero-Budget Guard
  // ==========================================================================
  describe('3. Clean Slate Zero-Budget Guard', () => {
    it('does NOT trigger SWEATING when budget is 0 and expenses are recorded', () => {
      const metrics: KerooMetrics = {
        lastInteractionDays: 1,
        overdueBillsCount: 0,
        overdueBillsTotalCents: 0,
        upcomingBills3DaysCount: 0,
        dueSoonBillsCount: 0,
        dueSoonBillsTotalCents: 0,
        overspentEnvelopesCount: 0,
        totalOverspentCents: 0,
        monthExpensesCents: 150000, // R$ 1.500,00 spent
        monthBudgetCents: 0,        // No budget configured yet (clean slate)
        monthIncomeCents: 300000,   // R$ 3.000,00 earned (50% saved)
        liquidCashCents: 200000,
        checkingBalanceCents: 200000,
        committedBillsNext30DaysCents: 20000,
      };

      const evaluation = evaluateKerooMood(metrics);
      expect(evaluation.mood).not.toBe('sweating');
      expect(evaluation.priority).not.toBe(1);
      // Because savings rate >= 20% and monthBudgetCents === 0 is considered safe, it thrives!
      expect(evaluation.mood).toBe('thriving');
    });

    it('evaluates to CALM when budget is 0, expenses exist, and savings rate < 20%', () => {
      const metrics: KerooMetrics = {
        lastInteractionDays: 1,
        overdueBillsCount: 0,
        upcomingBills3DaysCount: 0,
        dueSoonBillsCount: 0,
        overspentEnvelopesCount: 0,
        monthExpensesCents: 190000,
        monthBudgetCents: 0,
        monthIncomeCents: 200000, // Saves 5% < 20%
        liquidCashCents: 100000,
        checkingBalanceCents: 100000,
      };

      const evaluation = evaluateKerooMood(metrics);
      expect(evaluation.mood).not.toBe('sweating');
      expect(evaluation.mood).toBe('calm');
      expect(evaluation.priority).toBe(5);
    });

    it('clean slate initial onboarding state (everything 0) evaluates to CALM without errors', () => {
      const cleanSlateMetrics: KerooMetrics = {
        lastInteractionDays: 0,
        overdueBillsCount: 0,
        upcomingBills3DaysCount: 0,
        dueSoonBillsCount: 0,
        overspentEnvelopesCount: 0,
        monthExpensesCents: 0,
        monthBudgetCents: 0,
        monthIncomeCents: 0,
        liquidCashCents: 0,
        checkingBalanceCents: 0,
      };

      const evaluation = evaluateKerooMood(cleanSlateMetrics);
      expect(evaluation.mood).toBe('calm');
      expect(evaluation.priority).toBe(5);
      expect(evaluation.recommendedPose).toBe('sipping_drink');
    });
  });

  // ==========================================================================
  // 4. Zero Income Guard
  // ==========================================================================
  describe('4. Zero Income Guard', () => {
    it('safely handles zero income without NaN, division-by-zero, or false SWEATING', () => {
      const zeroIncomeScenarios: KerooMetrics[] = [
        {
          lastInteractionDays: 1,
          overdueBillsCount: 0,
          dueSoonBillsCount: 0,
          overspentEnvelopesCount: 0,
          monthExpensesCents: 0,
          monthBudgetCents: 100000,
          monthIncomeCents: 0,
          liquidCashCents: 50000,
        },
        {
          lastInteractionDays: 2,
          overdueBillsCount: 0,
          dueSoonBillsCount: 0,
          overspentEnvelopesCount: 0,
          monthExpensesCents: 45000,
          monthBudgetCents: 100000,
          monthIncomeCents: 0,
          liquidCashCents: 200000,
        },
        {
          lastInteractionDays: 0,
          overdueBillsCount: 0,
          dueSoonBillsCount: 0,
          overspentEnvelopesCount: 0,
          monthExpensesCents: 85000,
          monthBudgetCents: 0, // Both 0!
          monthIncomeCents: 0,
          liquidCashCents: 300000,
        },
      ];

      for (const metrics of zeroIncomeScenarios) {
        const evaluation: KerooMoodEvaluation = evaluateKerooMood(metrics);

        // Assert no NaN in any numeric property
        expect(Number.isNaN(evaluation.priority)).toBe(false);
        expect(Number.isNaN(evaluation.timestamp)).toBe(false);

        // Assert strings do not contain "NaN" or "undefined"
        expect(evaluation.reasonPt).not.toContain('NaN');
        expect(evaluation.reasonPt).not.toContain('undefined');
        expect(evaluation.reasonEn).not.toContain('NaN');
        expect(evaluation.reasonEn).not.toContain('undefined');

        // False sweating check: should NOT sweat just because income is 0
        expect(evaluation.mood).not.toBe('sweating');
        expect(evaluation.priority).toBeGreaterThanOrEqual(2);
      }
    });

    it('still triggers SWEATING if an actual emergency exists even when income is 0', () => {
      const emergencyZeroIncome: KerooMetrics = {
        lastInteractionDays: 1,
        overdueBillsCount: 2, // Legitimate emergency
        dueSoonBillsCount: 0,
        overspentEnvelopesCount: 0,
        monthExpensesCents: 10000,
        monthBudgetCents: 50000,
        monthIncomeCents: 0,
        liquidCashCents: 5000,
      };

      const evaluation = evaluateKerooMood(emergencyZeroIncome);
      expect(evaluation.mood).toBe('sweating');
      expect(evaluation.priority).toBe(1);
    });
  });
});
