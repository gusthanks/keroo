import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { shiftMonth } from '../../core/spending';
import { useTranslation } from '../../i18n';
import type { YearMonth } from '../../types';

export function monthName(ym: YearMonth, locale: string, style: 'long' | 'short' = 'long'): string {
  const [y, m] = ym.split('-').map(Number);
  const name = new Intl.DateTimeFormat(locale, { month: style, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
  return name.replace('.', '');
}

export const MonthSwitcher: React.FC<{ value: YearMonth; onChange: (ym: YearMonth) => void }> = ({ value, onChange }) => {
  const { t, language } = useTranslation();
  const arrow = 'w-11 h-11 flex items-center justify-center rounded-xl text-text-secondary hover:bg-surface-hover';
  return (
    <div className="flex items-center justify-between">
      <button type="button" className={arrow} aria-label={t('home.previous_month')} onClick={() => onChange(shiftMonth(value, -1))}>
        <ChevronLeft className="w-5 h-5" />
      </button>
      <h1 className="text-base font-semibold text-text-primary capitalize">
        {monthName(value, language)} {value.slice(0, 4)}
      </h1>
      <button type="button" className={arrow} aria-label={t('home.next_month')} onClick={() => onChange(shiftMonth(value, 1))}>
        <ChevronRight className="w-5 h-5" />
      </button>
    </div>
  );
};
