import { isLedgerError } from '../../db/ledger';

/** Translated message for a ledger failure: LedgerError codes, else the generic fallback. */
export function ledgerErrorMessage(err: unknown, t: (key: string) => string): string {
  if (isLedgerError(err)) {
    const key = `accounts.ledger_err.${err.code}`;
    const text = t(key);
    if (text !== key) return text;
  }
  return t('accounts.ledger_err.GENERIC');
}
