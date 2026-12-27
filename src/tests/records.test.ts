import { describe, it, expect, beforeEach } from 'vitest';
import { db } from '../db';
import { seedCleanSlate } from '../db/seed';
import { addExpense, payBill, removeAccount, removeEntry, updateExpense, type ExpenseInput } from '../db/records';
import { billsDueCents, committedInstallments, monthEntries, monthOutlook, sumEntries } from '../core/spending';
import type { RecurringBill } from '../types';

const defaults = { currency: 'BRL' as const, names: { cash: 'Dinheiro', bank: 'Conta', card: 'Cartão' } };
const input = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({
  amountCents: 10_000,
  date: '2026-12-10',
  categoryId: 'cat_2_1',
  payee: 'Mercado',
  notes: '',
  method: 'pix',
  installments: 1,
  ...over,
});
const onCard = input({ method: 'credit', installments: 3, payee: 'Fone', cycle: { closingDay: 5, dueDay: 12 } });
const balances = async () => (await db.accounts.toArray()).map((a) => a.currentBalanceCents);
const month = async (ym: string) =>
  sumEntries(monthEntries(await db.transactions.toArray(), await db.installment_plans.toArray(), ym));

beforeEach(async () => {
  await seedCleanSlate(db, 'pt-BR', 'BRL', 'Keroo');
});

describe('installment purchases count one parcel per month', () => {
  it('spreads R$ 100,00 in 3x from the purchase month, remainder on the 1st', async () => {
    await addExpense(db, onCard, defaults);
    expect(await month('2026-12')).toBe(3334);
    expect(await month('2027-01')).toBe(3333);
    expect(await month('2027-02')).toBe(3333);
    expect(await month('2027-03')).toBe(0);
    expect(await balances()).toEqual([-10_000]);
    const committed = committedInstallments(await db.installment_plans.toArray(), '2026-12', 3);
    expect(committed.map((c) => c.cents)).toEqual([3333, 3333, 0]);
  });

  it('can be corrected and removed from its ledger row, restoring the card', async () => {
    const row = await addExpense(db, onCard, defaults);
    await updateExpense(db, row.id, { ...onCard, amountCents: 9_000, installments: 2, accountId: row.accountId }, defaults);
    expect(await month('2027-01')).toBe(4500);
    expect(await balances()).toEqual([-9_000]);

    const [edited] = await db.transactions.toArray();
    await removeEntry(db, edited.id);
    expect(await db.installment_plans.count()).toBe(0);
    expect(await db.transactions.count()).toBe(0);
    expect(await balances()).toEqual([0]);
  });

  it('refuses to rewrite a purchase with interest, which this form cannot express', async () => {
    const row = await addExpense(db, onCard, defaults);
    await db.installment_plans.update(row.installmentPlanId!, { interestType: 'compound_monthly' });
    await expect(updateExpense(db, row.id, onCard, defaults)).rejects.toMatchObject({ code: 'PLAN_HAS_INTEREST' });
    expect(await db.installment_plans.count()).toBe(1);
  });

  it('can become a single payment', async () => {
    const row = await addExpense(db, onCard, defaults);
    await updateExpense(db, row.id, input({ accountId: undefined }), defaults);
    expect(await db.installment_plans.count()).toBe(0);
    expect(await month('2026-12')).toBe(10_000);
    expect((await balances()).sort()).toEqual([-10_000, 0]);
  });
});

describe('paid bills', () => {
  const bill: RecurringBill = {
    id: 'bill-1',
    name: 'Internet',
    amountCents: 9_990,
    currency: 'BRL',
    cadence: 'monthly',
    anchorDay: 20,
    startDate: '2026-01-20',
    nextDueDate: '2026-12-20',
    paymentStatus: 'UPCOMING_SAFE',
    categoryId: 'cat_1_4',
    paymentAccountId: 'acc',
    isActive: true,
    autoRenew: true,
    reminderDaysBefore: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const paid = { date: '2026-12-19', note: 'Conta paga' };

  it('book the expense, the balance, the month envelope and the next due date', async () => {
    const { accountId: id } = await addExpense(db, input(), defaults);
    await db.monthly_envelopes.add({
      id: 'cat_1_4_2026-12', categoryId: 'cat_1_4', yearMonth: '2026-12',
      assignedCents: 20_000, activityCents: 1_000, availableCents: 19_000,
    });
    const row = await payBill(db, { ...bill, paymentAccountId: id }, paid, defaults);

    expect(await db.transactions.get(row.id)).toMatchObject({
      accountId: id, date: '2026-12-19', amountCents: 9_990, type: 'expense', payee: 'Internet',
      notes: 'Conta paga', subscriptionId: 'bill-1', billDueDate: '2026-12-20',
    });
    expect(await balances()).toEqual([-19_990]);
    expect(await db.monthly_envelopes.get('cat_1_4_2026-12')).toMatchObject({
      assignedCents: 20_000, activityCents: 10_990, availableCents: 9_010,
    });
    expect(await db.recurring_bills.get('bill-1')).toMatchObject({
      nextDueDate: '2027-01-20', lastPaymentDate: '2026-12-19', amountCents: 9_990,
    });
  });

  it('come out of a fitting account when their own is missing or hidden', async () => {
    const row = await payBill(db, bill, paid, defaults);
    const [account] = await db.accounts.toArray();
    expect(account).toMatchObject({ id: row.accountId, name: 'Conta', type: 'checking', currentBalanceCents: -9_990 });
    expect(await db.monthly_envelopes.get('cat_1_4_2026-12')).toMatchObject({
      assignedCents: 0, activityCents: 9_990, availableCents: -9_990,
    });
  });

  it('are due again, with the money back, when the payment is removed', async () => {
    await addExpense(db, input(), defaults);
    const account = (await db.accounts.toArray())[0];
    await db.recurring_bills.add({ ...bill, paymentAccountId: account.id });
    await payBill(db, { ...bill, paymentAccountId: account.id }, paid, defaults);
    expect((await db.recurring_bills.get('bill-1'))?.nextDueDate).toBe('2027-01-20');

    const payment = (await db.transactions.toArray()).find((t) => t.subscriptionId)!;
    await removeEntry(db, payment.id);
    expect((await db.recurring_bills.get('bill-1'))?.nextDueDate).toBe('2026-12-20');
    expect(await balances()).toEqual([-10_000]);
    const envelope = await db.monthly_envelopes.get('cat_1_4_2026-12');
    expect(envelope?.activityCents).toBe(0);
  });

  it('are subtracted from the limit only while unpaid', () => {
    expect(billsDueCents([bill], '2026-12')).toBe(9_990);
    const outlook = monthOutlook([], [bill], '2026-12', '2026-12-22', 100_000);
    expect(outlook.remainingCents).toBe(90_010);
    expect(outlook.perDayCents).toBe(9_001);
    // A later month counts only its own cycle, not the one still open now.
    expect(monthOutlook([], [bill], '2027-01', '2026-12-22', 100_000).dueCents).toBe(9_990);
  });
});

describe('removing a payment method', () => {
  it('hides it when it has history and deletes it when unused', async () => {
    await addExpense(db, input(), defaults);
    const used = (await db.accounts.toArray())[0];
    await removeAccount(db, used.id);
    expect((await db.accounts.get(used.id))?.isArchived).toBe(true);

    const cash = await addExpense(db, input({ method: 'cash' }), defaults);
    await removeEntry(db, cash.id);
    await removeAccount(db, cash.accountId);
    expect(await db.accounts.get(cash.accountId)).toBeUndefined();
  });
});

describe('savings movements from before rows carried the goal', () => {
  it('are recognised by the note and taken back, returning both balances', async () => {
    const account = await addExpense(db, input(), defaults);
    await removeEntry(db, account.id);
    const before = (await db.accounts.get(account.accountId))!.currentBalanceCents;
    await db.piggy_banks.add({ id: 'goal', name: 'Viagem', targetCents: 100000, savedCents: 5000 } as never);
    await db.accounts.update(account.accountId, { currentBalanceCents: before - 5000 });
    await db.transactions.add({
      ...account,
      id: 'old',
      type: 'transfer',
      paymentMethod: undefined,
      categoryId: null,
      amountCents: 5000,
      payee: 'Viagem',
      notes: 'Aporte (depósito) no cofrinho Viagem',
    });

    await removeEntry(db, 'old');

    expect((await db.piggy_banks.get('goal'))!.savedCents).toBe(0);
    expect((await db.accounts.get(account.accountId))!.currentBalanceCents).toBe(before);
  });
});
