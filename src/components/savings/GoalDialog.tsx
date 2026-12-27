import React, { useState } from 'react';
import { db } from '../../db';
import { useTranslation } from '../../i18n';
import type { PiggyBank, SupportedCurrency } from '../../types';
import { parseCurrencyToCents } from '../../core/currency';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';

export interface GoalDialogProps {
  currency: SupportedCurrency;
  isOpen: boolean;
  onClose: () => void;
}

/** Creates a savings goal. Keep it mounted: what was typed survives closing the dialog. */
export const GoalDialog: React.FC<GoalDialogProps> = ({ currency, isOpen, onClose }) => {
  const { t, language } = useTranslation();
  const [name, setName] = useState('');
  const [targetText, setTargetText] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [icon, setIcon] = useState('🎯');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCents = parseCurrencyToCents(targetText, { locale: language, currency });
    if (targetCents <= 0 || !name.trim()) return;

    const goal: PiggyBank = {
      id: crypto.randomUUID(),
      name: name.trim(),
      targetCents,
      savedCents: 0,
      targetDate: targetDate || undefined,
      color: '#10b981',
      icon,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await db.piggy_banks.add(goal);

    setName('');
    setTargetText('');
    setTargetDate('');
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('piggy_banks.create_title')}
      subtitle={t('piggy_banks.create_subtitle')}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-[60px_1fr] gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-text-primary">{t('piggy_banks.icon_label')}</label>
            <input
              type="text"
              value={icon}
              onChange={(e) => setIcon(e.target.value)}
              className="w-full text-center bg-surface-card border border-border-subtle rounded-xl py-2 text-lg outline-none focus:border-brand"
            />
          </div>

          <Input
            label={t('piggy_banks.name_label')}
            placeholder={t('piggy_banks.name_placeholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label={t('piggy_banks.target_label')}
            placeholder={t('piggy_banks.target_placeholder')}
            value={targetText}
            inputMode="decimal"
            onChange={(e) => setTargetText(e.target.value)}
            required
          />

          <Input
            type="date"
            label={t('piggy_banks.deadline_label')}
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary">
            {t('piggy_banks.create_button')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
