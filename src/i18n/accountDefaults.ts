import type { ExpenseDefaults } from '../db/records';
import type { SupportedCurrency } from '../types';

/** Names and currency for an account the app creates by itself, in the user's language. */
export function accountDefaults(
  t: (key: string) => string,
  currency: SupportedCurrency
): ExpenseDefaults {
  return {
    currency,
    names: { cash: t('sheet.method.cash'), bank: t('sheet.bank_name'), card: t('sheet.card_name') },
  };
}
