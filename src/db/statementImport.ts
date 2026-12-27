/**
 * Writing an imported bank statement: skips rows the account already has, then adds the rest
 * and moves the account balance in one IndexedDB transaction.
 */
import type { KerooDatabase } from './index';
import type { Transaction } from '../types';
import { filterDuplicateTransactions } from '../core/autoRules';
import type { ImportTransactionDraft } from '../core/importParser';

/**
 * Drops drafts already present in the target account (FITID or content hash).
 * Both sides are hashed with the same rules-engine scheme (the parser's own
 * importHash uses a different algorithm), and drafts are keyed by index so
 * identical rows inside one file stay distinct.
 */
export async function withoutDuplicates(
  db: KerooDatabase,
  accountId: string,
  drafts: ImportTransactionDraft[]
): Promise<{ unique: ImportTransactionDraft[]; duplicatesCount: number }> {
  const existing = await db.transactions.where('accountId').equals(accountId).toArray();
  const result = filterDuplicateTransactions(
    drafts.map((d, i) => ({
      id: String(i),
      accountId,
      date: d.date,
      amountCents: d.amountCents,
      type: d.type,
      payee: d.payee,
      notes: d.notes,
      fitid: d.fitid,
    })),
    existing.map((t) => ({ ...t, importHash: undefined }))
  );
  const keep = new Set(result.unique.map((u) => u.id));
  return {
    unique: drafts.filter((_, i) => keep.has(String(i))),
    duplicatesCount: result.duplicatesCount,
  };
}

export async function importTransactions(
  db: KerooDatabase,
  accountId: string,
  drafts: ImportTransactionDraft[]
): Promise<void> {
  // Checked again here: the account may have changed since the preview.
  const { unique } = await withoutDuplicates(db, accountId, drafts);
  await db.transaction('rw', [db.transactions, db.accounts], async () => {
    let netDelta = 0;
    for (const draft of unique) {
      const row: Transaction = {
        id: draft.id,
        accountId,
        date: draft.date,
        amountCents: draft.amountCents,
        type: draft.type,
        categoryId: draft.categoryId,
        payee: draft.payee,
        notes: draft.notes,
        status: draft.status,
        importHash: draft.importHash,
        fitid: draft.fitid,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await db.transactions.add(row);
      netDelta += row.type === 'income' ? row.amountCents : -row.amountCents;
    }

    const account = await db.accounts.get(accountId);
    if (account) {
      await db.accounts.update(accountId, {
        currentBalanceCents: account.currentBalanceCents + netDelta,
        updatedAt: new Date().toISOString(),
      });
    }
  });
}
