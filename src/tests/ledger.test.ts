import { describe, it, expect, beforeEach } from 'vitest';
import { KerooDatabase } from '../db';
import {
  balanceEffectCents,
  canDeleteTransaction,
  canEditTransaction,
  createTransfer,
  deleteTransaction,
  LedgerError,
  updateTransaction,
} from '../db/ledger';
import { decodeStatementBytes } from '../core/importParser';
import type { Account, Transaction } from '../types';

const NOW = '2026-12-26T12:00:00.000Z';

const makeAccount = (id: string, balanceCents: number, type: Account['type'] = 'checking'): Account => ({
  id,
  name: id,
  type,
  currency: 'BRL',
  initialBalanceCents: 0,
  currentBalanceCents: balanceCents,
  isArchived: false,
  createdAt: NOW,
  updatedAt: NOW,
});

const makeTx = (id: string, accountId: string, patch: Partial<Transaction> = {}): Transaction => ({
  id,
  accountId,
  date: '2026-12-20',
  amountCents: 1000,
  type: 'expense',
  categoryId: null,
  payee: 'Padaria',
  notes: '',
  status: 'cleared',
  createdAt: NOW,
  updatedAt: NOW,
  ...patch,
});

describe('Ledger corrections (edit, delete, transfer)', () => {
  let db: KerooDatabase;

  const balanceOf = async (id: string) => (await db.accounts.get(id))?.currentBalanceCents;

  beforeEach(async () => {
    db = new KerooDatabase(`keroo_ledger_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await db.open();
    await db.accounts.bulkAdd([
      makeAccount('bank', 100_000),
      makeAccount('wallet', 5_000, 'cash'),
      makeAccount('card', -30_000, 'credit_card'),
    ]);
  });

  describe('which rows can be corrected', () => {
    it('allows plain income and expense rows', () => {
      expect(canEditTransaction(makeTx('a', 'bank'))).toBe(true);
      expect(canEditTransaction(makeTx('b', 'bank', { type: 'income' }))).toBe(true);
      expect(canDeleteTransaction(makeTx('a', 'bank'))).toBe(true);
    });

    it('refuses rows that are part of a larger record', () => {
      const linked: Partial<Transaction>[] = [
        { type: 'cc_installment', installmentPlanId: 'plan' },
        { subscriptionId: 'bill' },
        { splitExpenseId: 'split' },
        { type: 'split_share' },
        // A piggy bank movement: a transfer with no counterpart row.
        { type: 'transfer' },
      ];
      for (const patch of linked) {
        const tx = makeTx('x', 'bank', patch);
        expect(canEditTransaction(tx)).toBe(false);
        expect(canDeleteTransaction(tx)).toBe(false);
        expect(balanceEffectCents(tx)).toBeNull();
      }
    });

    it('reports the signed balance effect of a row', () => {
      expect(balanceEffectCents(makeTx('a', 'bank', { amountCents: 250 }))).toBe(-250);
      expect(balanceEffectCents(makeTx('a', 'bank', { amountCents: 250, type: 'income' }))).toBe(250);
    });
  });

  describe('updateTransaction', () => {
    it('moves only the difference when the amount changes', async () => {
      await db.transactions.add(makeTx('t1', 'bank', { amountCents: 1000 }));
      await db.accounts.update('bank', { currentBalanceCents: 99_000 });

      const updated = await updateTransaction(db, 't1', {
        accountId: 'bank',
        date: '2026-12-21',
        amountCents: 1550,
        type: 'expense',
        categoryId: 'cat-food',
        payee: '  Mercado  ',
        notes: ' compra do mês ',
      });

      expect(await balanceOf('bank')).toBe(98_450);
      expect(updated.payee).toBe('Mercado');
      expect(updated.notes).toBe('compra do mês');
      const stored = await db.transactions.get('t1');
      expect(stored).toMatchObject({ amountCents: 1550, date: '2026-12-21', categoryId: 'cat-food' });
      expect(stored?.createdAt).toBe(NOW);
    });

    it('flips the effect when an expense becomes income', async () => {
      await db.transactions.add(makeTx('t1', 'bank', { amountCents: 1000 }));
      await db.accounts.update('bank', { currentBalanceCents: 99_000 });

      await updateTransaction(db, 't1', {
        accountId: 'bank',
        date: '2026-12-20',
        amountCents: 1000,
        type: 'income',
        categoryId: null,
        payee: 'Reembolso',
        notes: '',
      });

      expect(await balanceOf('bank')).toBe(101_000);
    });

    it('takes the amount back from the old account and applies it to the new one', async () => {
      await db.transactions.add(makeTx('t1', 'bank', { amountCents: 1000 }));
      await db.accounts.update('bank', { currentBalanceCents: 99_000 });

      await updateTransaction(db, 't1', {
        accountId: 'wallet',
        date: '2026-12-20',
        amountCents: 1000,
        type: 'expense',
        categoryId: null,
        payee: 'Padaria',
        notes: '',
      });

      expect(await balanceOf('bank')).toBe(100_000);
      expect(await balanceOf('wallet')).toBe(4_000);
      expect((await db.transactions.get('t1'))?.accountId).toBe('wallet');
    });

    it('rejects invalid input and leaves everything untouched', async () => {
      await db.transactions.add(makeTx('t1', 'bank'));
      const edit = {
        accountId: 'bank',
        date: '2026-12-20',
        amountCents: 1000,
        type: 'expense' as const,
        categoryId: null,
        payee: 'x',
        notes: '',
      };

      await expect(updateTransaction(db, 't1', { ...edit, amountCents: 0 })).rejects.toMatchObject({
        code: 'INVALID_AMOUNT',
      });
      await expect(updateTransaction(db, 't1', { ...edit, amountCents: 10.5 })).rejects.toMatchObject({
        code: 'INVALID_AMOUNT',
      });
      await expect(updateTransaction(db, 't1', { ...edit, date: '20/12/2026' })).rejects.toMatchObject({
        code: 'INVALID_DATE',
      });
      await expect(updateTransaction(db, 'missing', edit)).rejects.toMatchObject({ code: 'TX_NOT_FOUND' });
      await expect(updateTransaction(db, 't1', { ...edit, accountId: 'nope' })).rejects.toMatchObject({
        code: 'ACCOUNT_NOT_FOUND',
      });

      expect(await balanceOf('bank')).toBe(100_000);
      expect((await db.transactions.get('t1'))?.payee).toBe('Padaria');
    });

    it('refuses rows tied to an installment plan', async () => {
      await db.transactions.add(
        makeTx('t1', 'card', { type: 'cc_installment', installmentPlanId: 'plan-1' })
      );
      await expect(
        updateTransaction(db, 't1', {
          accountId: 'card',
          date: '2026-12-20',
          amountCents: 1,
          type: 'expense',
          categoryId: null,
          payee: 'x',
          notes: '',
        })
      ).rejects.toBeInstanceOf(LedgerError);
      expect(await balanceOf('card')).toBe(-30_000);
    });
  });

  describe('deleteTransaction', () => {
    it('removes an expense and gives the money back to the account', async () => {
      await db.transactions.add(makeTx('t1', 'bank', { amountCents: 1234 }));
      await db.accounts.update('bank', { currentBalanceCents: 98_766 });

      await deleteTransaction(db, 't1');

      expect(await db.transactions.get('t1')).toBeUndefined();
      expect(await balanceOf('bank')).toBe(100_000);
    });

    it('removes an income and takes the money back', async () => {
      await db.transactions.add(makeTx('t1', 'bank', { amountCents: 500, type: 'income' }));
      await db.accounts.update('bank', { currentBalanceCents: 100_500 });

      await deleteTransaction(db, 't1');

      expect(await balanceOf('bank')).toBe(100_000);
    });

    it('refuses bill payments and unknown rows', async () => {
      await db.transactions.add(makeTx('t1', 'bank', { subscriptionId: 'bill-1' }));
      await expect(deleteTransaction(db, 't1')).rejects.toMatchObject({ code: 'TX_NOT_EDITABLE' });
      await expect(deleteTransaction(db, 'missing')).rejects.toMatchObject({ code: 'TX_NOT_FOUND' });
      expect(await db.transactions.get('t1')).toBeDefined();
      expect(await balanceOf('bank')).toBe(100_000);
    });

    it('still removes a row whose account is gone', async () => {
      await db.transactions.add(makeTx('t1', 'ghost'));
      await deleteTransaction(db, 't1');
      expect(await db.transactions.count()).toBe(0);
    });
  });

  describe('createTransfer', () => {
    it('writes two linked rows and moves the money', async () => {
      const { outgoing, incoming } = await createTransfer(db, {
        fromAccountId: 'bank',
        toAccountId: 'wallet',
        amountCents: 20_000,
        date: '2026-12-22',
      });

      expect(await balanceOf('bank')).toBe(80_000);
      expect(await balanceOf('wallet')).toBe(25_000);
      expect(outgoing).toMatchObject({
        type: 'transfer',
        accountId: 'bank',
        transferAccountId: 'wallet',
        transferTransactionId: incoming.id,
        transferDirection: 'out',
        categoryId: null,
        payee: 'wallet',
      });
      expect(incoming).toMatchObject({
        accountId: 'wallet',
        transferAccountId: 'bank',
        transferTransactionId: outgoing.id,
        transferDirection: 'in',
        payee: 'bank',
      });
      expect(balanceEffectCents(outgoing)).toBe(-20_000);
      expect(balanceEffectCents(incoming)).toBe(20_000);
      // The total across accounts never changes with a transfer.
      const total = (await db.accounts.toArray()).reduce((sum, a) => sum + a.currentBalanceCents, 0);
      expect(total).toBe(100_000 + 5_000 - 30_000);
    });

    it('pays a card statement by transferring into the card', async () => {
      await createTransfer(db, {
        fromAccountId: 'bank',
        toAccountId: 'card',
        amountCents: 30_000,
        date: '2026-12-22',
        description: 'Fatura',
      });

      expect(await balanceOf('card')).toBe(0);
      expect(await balanceOf('bank')).toBe(70_000);
      const rows = await db.transactions.toArray();
      expect(rows.map((r) => r.payee)).toEqual(['Fatura', 'Fatura']);
    });

    it('rejects the same account, missing accounts and bad amounts without writing', async () => {
      const base = { fromAccountId: 'bank', toAccountId: 'wallet', amountCents: 100, date: '2026-12-22' };
      await expect(createTransfer(db, { ...base, toAccountId: 'bank' })).rejects.toMatchObject({
        code: 'SAME_ACCOUNT',
      });
      await expect(createTransfer(db, { ...base, toAccountId: 'nope' })).rejects.toMatchObject({
        code: 'ACCOUNT_NOT_FOUND',
      });
      await expect(createTransfer(db, { ...base, amountCents: -5 })).rejects.toMatchObject({
        code: 'INVALID_AMOUNT',
      });
      expect(await db.transactions.count()).toBe(0);
      expect(await balanceOf('bank')).toBe(100_000);
    });

    it('deleting either leg removes both and restores both balances', async () => {
      const { incoming } = await createTransfer(db, {
        fromAccountId: 'bank',
        toAccountId: 'card',
        amountCents: 12_345,
        date: '2026-12-22',
      });
      expect(canEditTransaction(incoming)).toBe(false);
      expect(canDeleteTransaction(incoming)).toBe(true);

      await deleteTransaction(db, incoming.id);

      expect(await db.transactions.count()).toBe(0);
      expect(await balanceOf('bank')).toBe(100_000);
      expect(await balanceOf('card')).toBe(-30_000);
    });
  });
});

describe('decodeStatementBytes', () => {
  it('reads UTF-8 files and drops the byte order mark', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Data;Descrição')]);
    expect(decodeStatementBytes(bytes)).toBe('Data;Descrição');
  });

  it('falls back to Windows-1252 for files from Brazilian banks', () => {
    // "Padaria São João" in Latin-1: ã = 0xE3, which is invalid as UTF-8 here.
    const latin1 = Uint8Array.from('Padaria S\u00e3o Jo\u00e3o', (ch) => ch.charCodeAt(0));
    expect(decodeStatementBytes(latin1)).toBe('Padaria São João');
  });
});
