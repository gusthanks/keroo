/**
 * Creating, correcting and removing whole records.
 *
 * A ledger row is often one part of something larger (an installment plan, a paid bill, a
 * savings goal movement). Every function here changes all the parts in one IndexedDB
 * transaction, so balances, due dates and goals never drift apart.
 */
import type { KerooDatabase } from './index';
import type {
  Account,
  Cents,
  InstallmentPlan,
  ISODate,
  PaymentMethod,
  RecurringBill,
  SupportedCurrency,
  Transaction,
} from '../types';
import { addDaysISO, addMonths, formatISODate, parseISODate } from '../core/dates';
import { createInstallmentPlan } from '../core/installments';
import { getCadenceMonthDelta, recordBillPayment } from '../core/subscriptions';
import en from '../i18n/en-US.json';
import pt from '../i18n/pt-BR.json';
import { LedgerError, deleteTransaction, isPlainTransaction, updateTransaction } from './ledger';

export interface ExpenseInput {
  amountCents: Cents;
  date: ISODate;
  categoryId: string | null;
  payee: string;
  notes: string;
  method: PaymentMethod;
  /** Account or card to use; when missing, a fitting one is picked or created. */
  accountId?: string;
  /** 1 to 24; above 1 only for credit. */
  installments: number;
  /** Needed for installments on a card that has no statement cycle yet. */
  cycle?: { closingDay: number; dueDay: number };
}

export interface ExpenseDefaults {
  currency: SupportedCurrency;
  names: Record<'cash' | 'bank' | 'card', string>;
}

export const accountKindFor = (method: PaymentMethod): 'cash' | 'bank' | 'card' =>
  method === 'cash' ? 'cash' : method === 'credit' ? 'card' : 'bank';

export function accountFitsMethod(account: Account, method: PaymentMethod): boolean {
  if (account.isArchived) return false;
  const kind = accountKindFor(method);
  if (kind === 'card') return account.type === 'credit_card';
  if (kind === 'cash') return account.type === 'cash';
  return account.type === 'checking' || account.type === 'savings';
}

async function shift(db: KerooDatabase, accountId: string, deltaCents: Cents): Promise<void> {
  const account = await db.accounts.get(accountId);
  if (!account) return;
  await db.accounts.update(accountId, {
    currentBalanceCents: account.currentBalanceCents + deltaCents,
    updatedAt: new Date().toISOString(),
  });
}

async function resolveAccount(
  db: KerooDatabase,
  input: Pick<ExpenseInput, 'method' | 'accountId'>,
  defaults: ExpenseDefaults
): Promise<Account> {
  const all = await db.accounts.toArray();
  const found = input.accountId
    ? all.find((a) => a.id === input.accountId)
    : all.find((a) => accountFitsMethod(a, input.method));
  if (found) return found;

  const kind = accountKindFor(input.method);
  const nowIso = new Date().toISOString();
  const account: Account = {
    id: crypto.randomUUID(),
    name: defaults.names[kind],
    type: kind === 'card' ? 'credit_card' : kind === 'cash' ? 'cash' : 'checking',
    currency: defaults.currency,
    initialBalanceCents: 0,
    currentBalanceCents: 0,
    isArchived: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await db.accounts.add(account);
  return account;
}

/** The account money moves through for this method, creating one if there is none. */
export const ensureAccount = (db: KerooDatabase, method: PaymentMethod, defaults: ExpenseDefaults) =>
  resolveAccount(db, { method }, defaults);

export async function addExpense(
  db: KerooDatabase,
  input: ExpenseInput,
  defaults: ExpenseDefaults,
  keep: { planId?: string } = {}
): Promise<Transaction> {
  return db.transaction('rw', [db.accounts, db.transactions, db.installment_plans], async () => {
    const account = await resolveAccount(db, input, defaults);
    const nowIso = new Date().toISOString();
    const row: Transaction = {
      id: crypto.randomUUID(),
      accountId: account.id,
      date: input.date,
      amountCents: input.amountCents,
      type: 'expense',
      categoryId: input.categoryId,
      payee: input.payee.trim(),
      notes: input.notes.trim(),
      paymentMethod: input.method,
      status: 'cleared',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    let debit = input.amountCents;

    if (input.method === 'credit' && input.installments > 1) {
      const closingDay = account.closingDay ?? input.cycle?.closingDay;
      const dueDay = account.dueDay ?? input.cycle?.dueDay;
      if (!closingDay || !dueDay) throw new LedgerError('CARD_CYCLE_MISSING');
      if (!account.closingDay || !account.dueDay) {
        await db.accounts.update(account.id, { closingDay, dueDay, updatedAt: nowIso });
      }
      const plan = createInstallmentPlan({
        id: keep.planId,
        accountId: account.id,
        description: row.payee,
        principalCents: input.amountCents,
        totalInstallments: input.installments,
        purchaseDate: input.date,
        closingDay,
        dueDay,
      });
      await db.installment_plans.add({ ...plan, categoryId: input.categoryId });
      row.type = 'cc_installment';
      row.amountCents = plan.installments[0].amountCents;
      row.installmentPlanId = plan.id;
      row.installmentIndex = 1;
      row.totalInstallments = input.installments;
      debit = plan.totalAmountCents;
    }

    await db.transactions.add(row);
    await shift(db, account.id, -debit);
    return row;
  });
}

/** Saves an installment plan with its first ledger row, and takes the whole plan off the card. */
export async function addInstallmentPurchase(
  db: KerooDatabase,
  plan: InstallmentPlan,
  note: string
): Promise<void> {
  await db.transaction('rw', [db.installment_plans, db.accounts, db.transactions], async () => {
    if (!(await db.accounts.get(plan.accountId))) throw new LedgerError('ACCOUNT_NOT_FOUND');
    const nowIso = new Date().toISOString();
    await db.installment_plans.add(plan);
    await db.transactions.add({
      id: crypto.randomUUID(),
      accountId: plan.accountId,
      date: plan.purchaseDate,
      amountCents: plan.installments[0].amountCents,
      type: 'cc_installment',
      categoryId: null,
      payee: plan.description,
      notes: note,
      status: 'cleared',
      installmentPlanId: plan.id,
      installmentIndex: 1,
      totalInstallments: plan.totalInstallments,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await shift(db, plan.accountId, -plan.totalAmountCents);
  });
}

async function removePlan(db: KerooDatabase, planId: string): Promise<void> {
  const plan = await db.installment_plans.get(planId);
  if (plan) await shift(db, plan.accountId, plan.totalAmountCents);
  await db.transactions.where('installmentPlanId').equals(planId).delete();
  await db.installment_plans.delete(planId);
}

/** The due date one cycle before `due`, keeping the bill's anchor day. */
function previousDueDate(bill: RecurringBill): ISODate {
  if (bill.cadence === 'weekly') return addDaysISO(bill.nextDueDate, -7);
  if (bill.cadence === 'biweekly') return addDaysISO(bill.nextDueDate, -14);
  const { year, month } = parseISODate(bill.nextDueDate);
  const back = addMonths(year, month, -getCadenceMonthDelta(bill.cadence));
  return formatISODate(back.year, back.month, bill.anchorDay);
}

async function shiftEnvelope(db: KerooDatabase, envelopeId: string | undefined, spentDelta: Cents) {
  const envelope = envelopeId ? await db.monthly_envelopes.get(envelopeId) : undefined;
  if (!envelope) return;
  await db.monthly_envelopes.update(envelope.id, {
    activityCents: envelope.activityCents + spentDelta,
    availableCents: envelope.availableCents - spentDelta,
  });
}

/**
 * Records the payment of a bill's open cycle: the expense, the balance, the category's month
 * envelope and the bill's next due date. The money leaves the bill's own account, or a
 * fitting one when that account is gone or hidden.
 */
export async function payBill(
  db: KerooDatabase,
  bill: RecurringBill,
  payment: { date: ISODate; note: string },
  defaults: ExpenseDefaults
): Promise<Transaction> {
  return db.transaction(
    'rw',
    [db.accounts, db.transactions, db.recurring_bills, db.monthly_envelopes],
    async () => {
      const own = await db.accounts.get(bill.paymentAccountId);
      const account = own && !own.isArchived ? own : await ensureAccount(db, 'pix', defaults);
      const nowIso = new Date().toISOString();
      const envelopeId = bill.categoryId ? `${bill.categoryId}_${payment.date.slice(0, 7)}` : undefined;
      const row: Transaction = {
        id: crypto.randomUUID(),
        accountId: account.id,
        date: payment.date,
        amountCents: bill.amountCents,
        type: 'expense',
        categoryId: bill.categoryId,
        payee: bill.name,
        notes: payment.note,
        status: 'cleared',
        subscriptionId: bill.id,
        billDueDate: bill.nextDueDate,
        envelopeId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await db.recurring_bills.put(recordBillPayment(bill, payment.date));
      await db.transactions.add(row);
      await shift(db, account.id, -bill.amountCents);
      if (envelopeId && !(await db.monthly_envelopes.get(envelopeId))) {
        await db.monthly_envelopes.add({
          id: envelopeId,
          categoryId: bill.categoryId,
          yearMonth: payment.date.slice(0, 7),
          assignedCents: 0,
          activityCents: 0,
          availableCents: 0,
        });
      }
      await shiftEnvelope(db, envelopeId, bill.amountCents);
      return row;
    }
  );
}

/** Takes a payment back: money returns and, for the latest payment, the bill is due again. */
async function undoBillPayment(db: KerooDatabase, row: Transaction): Promise<void> {
  const bill = row.subscriptionId ? await db.recurring_bills.get(row.subscriptionId) : undefined;
  if (bill) {
    const others = (await db.transactions.where('subscriptionId').equals(bill.id).toArray()).filter(
      (t) => t.id !== row.id
    );
    if (!others.some((t) => t.createdAt > row.createdAt)) {
      const last = others.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).pop();
      await db.recurring_bills.put({
        ...bill,
        nextDueDate: row.billDueDate ?? previousDueDate(bill),
        lastPaymentDate: last?.date,
        paymentStatus: 'UPCOMING_SAFE',
        updatedAt: new Date().toISOString(),
      });
    }
  }
  await shiftEnvelope(db, row.envelopeId, -row.amountCents);
  await shift(db, row.accountId, row.amountCents);
  await db.transactions.delete(row.id);
}

/** Moves money between an account and a savings goal: a transfer, never income or expense. */
export async function moveGoalMoney(
  db: KerooDatabase,
  goalId: string,
  move: {
    accountId: string;
    amountCents: Cents;
    deposit: boolean;
    date: ISODate;
    note: (goalName: string) => string;
  }
): Promise<void> {
  await db.transaction('rw', [db.piggy_banks, db.accounts, db.transactions], async () => {
    // Read inside the transaction, so an outdated screen can never create money.
    const goal = await db.piggy_banks.get(goalId);
    const account = await db.accounts.get(move.accountId);
    if (!goal || !account) throw new Error('Savings goal or account not found');
    const deltaCents = move.deposit ? move.amountCents : -move.amountCents;
    const savedCents = goal.savedCents + deltaCents;
    if (savedCents < 0) throw new LedgerError('GOAL_WOULD_GO_NEGATIVE');

    const nowIso = new Date().toISOString();
    await db.piggy_banks.update(goalId, { savedCents, updatedAt: nowIso });
    await shift(db, account.id, -deltaCents);
    await db.transactions.add({
      id: crypto.randomUUID(),
      accountId: account.id,
      date: move.date,
      amountCents: move.amountCents,
      type: 'transfer',
      categoryId: null,
      payee: goal.name,
      piggyBankId: goalId,
      transferDirection: move.deposit ? 'out' : 'in',
      notes: move.note(goal.name),
      status: 'cleared',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });
}

async function undoGoalMovement(db: KerooDatabase, row: Transaction): Promise<void> {
  const goal = await db.piggy_banks.get(row.piggyBankId!);
  const deposit = row.transferDirection === 'out';
  if (goal) {
    const savedCents = goal.savedCents + (deposit ? -row.amountCents : row.amountCents);
    if (savedCents < 0) throw new LedgerError('GOAL_WOULD_GO_NEGATIVE');
    await db.piggy_banks.update(goal.id, { savedCents, updatedAt: new Date().toISOString() });
  }
  await shift(db, row.accountId, deposit ? row.amountCents : -row.amountCents);
  await db.transactions.delete(row.id);
}

/** Movements saved before rows carried the goal id: the payee is the goal, the note says which way. */
async function asGoalMovement(db: KerooDatabase, row: Transaction): Promise<Transaction | null> {
  if (row.type !== 'transfer' || row.transferTransactionId) return null;
  const goal = await db.piggy_banks.where('name').equals(row.payee).first();
  if (!goal) return null;
  for (const dictionary of [en, pt]) {
    const fill = (template: string) => template.replace('{name}', row.payee);
    const deposit = row.notes === fill(dictionary.piggy_banks.deposit_note);
    if (deposit || row.notes === fill(dictionary.piggy_banks.withdraw_note)) {
      return { ...row, piggyBankId: goal.id, transferDirection: deposit ? 'out' : 'in' };
    }
  }
  return null;
}

/** False only for old goal movements, which do not say which goal they belong to. */
export function canRemoveEntry(row: Transaction): boolean {
  return row.type !== 'transfer' || !!row.piggyBankId || !!row.transferTransactionId || !!row.notes;
}

export async function removeEntry(db: KerooDatabase, transactionId: string): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    const row = await db.transactions.get(transactionId);
    if (!row) throw new LedgerError('TX_NOT_FOUND');
    if (row.installmentPlanId) return removePlan(db, row.installmentPlanId);
    if (row.subscriptionId) return undoBillPayment(db, row);
    if (row.piggyBankId) return undoGoalMovement(db, row);
    if (row.type === 'transfer') {
      if (row.transferTransactionId) return deleteTransaction(db, row.id);
      const movement = await asGoalMovement(db, row);
      if (!movement) throw new LedgerError('TX_NOT_EDITABLE');
      return undoGoalMovement(db, movement);
    }
    // Plain rows, and legacy rows with nothing else attached.
    await shift(db, row.accountId, row.type === 'income' ? -row.amountCents : row.amountCents);
    await db.transactions.delete(row.id);
  });
}

/** Rewrites an expense of any shape: plain, installment purchase or bill payment. */
export async function updateExpense(
  db: KerooDatabase,
  transactionId: string,
  input: ExpenseInput,
  defaults: ExpenseDefaults
): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    const row = await db.transactions.get(transactionId);
    if (!row) throw new LedgerError('TX_NOT_FOUND');
    const becomesPlan = input.method === 'credit' && input.installments > 1;

    if (row.subscriptionId) {
      // Stays a payment of its bill; only the row, the balance and the budget move.
      const account = await resolveAccount(db, input, defaults);
      await shift(db, row.accountId, row.amountCents);
      await shift(db, account.id, -input.amountCents);
      await shiftEnvelope(db, row.envelopeId, input.amountCents - row.amountCents);
      await db.transactions.put({
        ...row,
        accountId: account.id,
        date: input.date,
        amountCents: input.amountCents,
        categoryId: input.categoryId,
        payee: input.payee.trim(),
        notes: input.notes.trim(),
        paymentMethod: input.method,
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    if (isPlainTransaction(row) && !becomesPlan) {
      const account = await resolveAccount(db, input, defaults);
      const updated = await updateTransaction(db, row.id, {
        accountId: account.id,
        date: input.date,
        amountCents: input.amountCents,
        type: 'expense',
        categoryId: input.categoryId,
        payee: input.payee,
        notes: input.notes,
      });
      await db.transactions.put({ ...updated, paymentMethod: input.method });
      return;
    }

    const plan = row.installmentPlanId ? await db.installment_plans.get(row.installmentPlanId) : undefined;
    // This form has no interest fields, so rebuilding such a plan would silently drop them.
    if (plan && plan.interestType !== 'none') throw new LedgerError('PLAN_HAS_INTEREST');

    await removeEntry(db, row.id);
    await addExpense(db, input, defaults, { planId: row.installmentPlanId });
  });
}

// ---------------------------------------------------------------------------
// Accounts, cards, contacts, goals
// ---------------------------------------------------------------------------

/** Deletes an unused account; one with history is only hidden, so old entries keep a name. */
export async function removeAccount(db: KerooDatabase, id: string): Promise<void> {
  await db.transaction('rw', [db.accounts, db.transactions, db.installment_plans, db.recurring_bills], async () => {
    const used =
      (await db.transactions.where('accountId').equals(id).count()) +
      (await db.installment_plans.where('accountId').equals(id).count()) +
      (await db.recurring_bills.where('paymentAccountId').equals(id).count());
    if (used) await db.accounts.update(id, { isArchived: true, updatedAt: new Date().toISOString() });
    else await db.accounts.delete(id);
  });
}

export async function removeContact(db: KerooDatabase, id: string): Promise<void> {
  await db.transaction('rw', [db.split_parties, db.split_expenses, db.split_settlements], async () => {
    const used =
      (await db.split_expenses.filter((e) => e.shares.some((s) => s.partyId === id)).count()) +
      (await db.split_settlements.filter((s) => s.fromPartyId === id || s.toPartyId === id).count());
    if (used) await db.split_parties.update(id, { isArchived: true });
    else await db.split_parties.delete(id);
  });
}
