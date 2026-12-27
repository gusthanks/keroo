/**
 * src/db/ledger.ts
 *
 * Atomic ledger corrections: edit or delete a transaction and move money between two of
 * the user's own accounts.
 *
 * Keroo stores each account's balance (`currentBalanceCents`) and updates it with every
 * write, so a correction has to undo the old effect and apply the new one in the same
 * IndexedDB transaction as the row change. Each function here does exactly that.
 *
 * What can be corrected:
 * - Plain income and expense rows (typed by hand or imported from a statement).
 * - Transfers created by {@link createTransfer} (both legs are removed together).
 *
 * What cannot, because the row is only one part of a larger record whose other parts
 * (installment plan, bill due date, envelope activity, piggy bank balance, split ledger)
 * would be left out of step:
 * - Card installments, bill payments, split shares and piggy bank movements.
 *
 * This module is UI-free: failures throw a {@link LedgerError} with a machine `code`
 * that the view translates.
 */
import type { KerooDatabase } from './index';
import type { Cents, ISODate, Transaction } from '../types';

export type LedgerErrorCode =
  | 'TX_NOT_FOUND'
  | 'TX_NOT_EDITABLE'
  | 'ACCOUNT_NOT_FOUND'
  | 'INVALID_AMOUNT'
  | 'INVALID_DATE'
  | 'SAME_ACCOUNT'
  | 'CARD_CYCLE_MISSING'
  | 'GOAL_WOULD_GO_NEGATIVE'
  | 'PLAN_HAS_INTEREST';

export class LedgerError extends Error {
  readonly code: LedgerErrorCode;

  constructor(code: LedgerErrorCode) {
    super(`[LedgerError] ${code}`);
    this.name = 'LedgerError';
    this.code = code;
  }
}

export const isLedgerError = (err: unknown): err is LedgerError => err instanceof LedgerError;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function assertAmount(amountCents: Cents): void {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new LedgerError('INVALID_AMOUNT');
  }
}

function assertDate(date: ISODate): void {
  if (!ISO_DATE.test(date)) throw new LedgerError('INVALID_DATE');
}

/** A plain income or expense row: no installment plan, bill, split or transfer attached. */
export function isPlainTransaction(tx: Transaction): boolean {
  return (
    (tx.type === 'income' || tx.type === 'expense') &&
    !tx.installmentPlanId &&
    !tx.subscriptionId &&
    !tx.splitExpenseId &&
    !tx.transferTransactionId
  );
}

/** One leg of a transfer between two accounts created by {@link createTransfer}. */
export function isLinkedTransfer(tx: Transaction): boolean {
  return (
    tx.type === 'transfer' &&
    !!tx.transferTransactionId &&
    !!tx.transferAccountId &&
    (tx.transferDirection === 'in' || tx.transferDirection === 'out')
  );
}

/** True when the ledger screen may offer "edit" for this row. */
export const canEditTransaction = isPlainTransaction;

/** True when the ledger screen may offer "delete" for this row. */
export function canDeleteTransaction(tx: Transaction): boolean {
  return isPlainTransaction(tx) || isLinkedTransfer(tx);
}

/**
 * How much this row changed its account's balance, in cents (positive = money in).
 * Returns null for rows whose effect cannot be derived from the row alone.
 */
export function balanceEffectCents(tx: Transaction): Cents | null {
  if (isPlainTransaction(tx)) return tx.type === 'income' ? tx.amountCents : -tx.amountCents;
  if (isLinkedTransfer(tx) || (tx.piggyBankId && tx.transferDirection)) {
    return tx.transferDirection === 'in' ? tx.amountCents : -tx.amountCents;
  }
  return null;
}

async function shiftBalance(
  db: KerooDatabase,
  accountId: string,
  deltaCents: Cents,
  nowIso: string,
  options: { required: boolean }
): Promise<void> {
  const account = await db.accounts.get(accountId);
  if (!account) {
    // A row whose account no longer exists can still be removed; nothing to adjust.
    if (options.required) throw new LedgerError('ACCOUNT_NOT_FOUND');
    return;
  }
  if (deltaCents === 0) return;
  await db.accounts.update(accountId, {
    currentBalanceCents: account.currentBalanceCents + deltaCents,
    updatedAt: nowIso,
  });
}

export interface TransactionEdit {
  accountId: string;
  date: ISODate;
  amountCents: Cents;
  type: 'income' | 'expense';
  categoryId: string | null;
  payee: string;
  notes: string;
}

/** Adds a plain income or expense and moves its account's balance. */
export async function addTransaction(db: KerooDatabase, input: TransactionEdit): Promise<Transaction> {
  const nowIso = new Date().toISOString();
  const row: Transaction = {
    id: crypto.randomUUID(),
    accountId: input.accountId,
    date: input.date,
    amountCents: input.amountCents,
    type: input.type,
    categoryId: input.categoryId,
    payee: input.payee.trim(),
    notes: input.notes.trim(),
    status: 'cleared',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await db.transaction('rw', [db.transactions, db.accounts], async () => {
    await db.transactions.add(row);
    const effect = input.type === 'income' ? input.amountCents : -input.amountCents;
    await shiftBalance(db, input.accountId, effect, nowIso, { required: false });
  });
  return row;
}

/**
 * Rewrites a plain income/expense row and moves the balance difference: the old amount
 * is taken back from the old account and the new amount is applied to the new one.
 */
export async function updateTransaction(
  db: KerooDatabase,
  transactionId: string,
  edit: TransactionEdit
): Promise<Transaction> {
  assertAmount(edit.amountCents);
  assertDate(edit.date);

  return db.transaction('rw', [db.transactions, db.accounts], async () => {
    const current = await db.transactions.get(transactionId);
    if (!current) throw new LedgerError('TX_NOT_FOUND');
    if (!canEditTransaction(current)) throw new LedgerError('TX_NOT_EDITABLE');

    const nowIso = new Date().toISOString();
    const oldEffect = balanceEffectCents(current) ?? 0;
    const newEffect = edit.type === 'income' ? edit.amountCents : -edit.amountCents;

    if (current.accountId === edit.accountId) {
      await shiftBalance(db, edit.accountId, newEffect - oldEffect, nowIso, { required: true });
    } else {
      await shiftBalance(db, current.accountId, -oldEffect, nowIso, { required: false });
      await shiftBalance(db, edit.accountId, newEffect, nowIso, { required: true });
    }

    const updated: Transaction = {
      ...current,
      accountId: edit.accountId,
      date: edit.date,
      amountCents: edit.amountCents,
      type: edit.type,
      categoryId: edit.categoryId,
      payee: edit.payee.trim(),
      notes: edit.notes.trim(),
      updatedAt: nowIso,
    };
    await db.transactions.put(updated);
    return updated;
  });
}

/**
 * Removes a row and takes its effect back from the account balance. Deleting one leg of
 * a transfer removes the other leg too.
 */
export async function deleteTransaction(db: KerooDatabase, transactionId: string): Promise<void> {
  await db.transaction('rw', [db.transactions, db.accounts], async () => {
    const current = await db.transactions.get(transactionId);
    if (!current) throw new LedgerError('TX_NOT_FOUND');
    if (!canDeleteTransaction(current)) throw new LedgerError('TX_NOT_EDITABLE');

    const nowIso = new Date().toISOString();
    const rows: Transaction[] = [current];
    if (isLinkedTransfer(current) && current.transferTransactionId) {
      const counterpart = await db.transactions.get(current.transferTransactionId);
      if (counterpart && isLinkedTransfer(counterpart)) rows.push(counterpart);
    }

    for (const row of rows) {
      const effect = balanceEffectCents(row) ?? 0;
      await shiftBalance(db, row.accountId, -effect, nowIso, { required: false });
      await db.transactions.delete(row.id);
    }
  });
}

export interface TransferInput {
  fromAccountId: string;
  toAccountId: string;
  amountCents: Cents;
  date: ISODate;
  /** Text shown in the ledger for both legs (for example "Card statement"). */
  description?: string;
  notes?: string;
}

export interface TransferResult {
  outgoing: Transaction;
  incoming: Transaction;
}

/**
 * Moves money between two of the user's own accounts: one "out" row on the source and one
 * "in" row on the destination, linked to each other. Transfers are neither income nor
 * expense, so they never show up in spending. Paying a card statement is a transfer into
 * the card, which brings its negative balance back toward zero.
 */
export async function createTransfer(db: KerooDatabase, input: TransferInput): Promise<TransferResult> {
  assertAmount(input.amountCents);
  assertDate(input.date);
  if (input.fromAccountId === input.toAccountId) throw new LedgerError('SAME_ACCOUNT');

  return db.transaction('rw', [db.transactions, db.accounts], async () => {
    const from = await db.accounts.get(input.fromAccountId);
    const to = await db.accounts.get(input.toAccountId);
    if (!from || !to) throw new LedgerError('ACCOUNT_NOT_FOUND');

    const nowIso = new Date().toISOString();
    const outId = crypto.randomUUID();
    const inId = crypto.randomUUID();
    const notes = (input.notes ?? '').trim();
    const description = (input.description ?? '').trim();

    const outgoing: Transaction = {
      id: outId,
      accountId: from.id,
      date: input.date,
      amountCents: input.amountCents,
      type: 'transfer',
      categoryId: null,
      payee: description || to.name,
      notes,
      status: 'cleared',
      transferAccountId: to.id,
      transferTransactionId: inId,
      transferDirection: 'out',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const incoming: Transaction = {
      id: inId,
      accountId: to.id,
      date: input.date,
      amountCents: input.amountCents,
      type: 'transfer',
      categoryId: null,
      payee: description || from.name,
      notes,
      status: 'cleared',
      transferAccountId: from.id,
      transferTransactionId: outId,
      transferDirection: 'in',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await db.transactions.bulkAdd([outgoing, incoming]);
    await db.accounts.update(from.id, {
      currentBalanceCents: from.currentBalanceCents - input.amountCents,
      updatedAt: nowIso,
    });
    await db.accounts.update(to.id, {
      currentBalanceCents: to.currentBalanceCents + input.amountCents,
      updatedAt: nowIso,
    });

    return { outgoing, incoming };
  });
}
