import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useTranslation } from '../i18n';
import type { SupportedCurrency, SupportedTheme } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { AppLockCard } from '../components/lock';
import { BackupCard } from '../components/settings/BackupCard';
import { DataCard } from '../components/settings/DataCard';
import { OptionButton } from '../components/settings/OptionButton';
import { SyncCard } from '../components/sync';
import {
  Settings as SettingsIcon,
  Globe,
  Coins,
  Sun,
  Moon,
  Monitor,
  Bot,
  ShieldCheck,
  CheckCircle,
} from 'lucide-react';

export interface SettingsViewProps {
  theme?: SupportedTheme;
  onToggleTheme?: (theme: SupportedTheme) => void;
  currency?: SupportedCurrency;
  onCurrencyChange?: (curr: SupportedCurrency) => void;
  /** Opens one of the destructive confirmation modals on mount (used by the command palette). */
  initialAction?: 'demo' | 'reset' | null;
  /** Called once the initialAction has been consumed so the parent can clear it. */
  onInitialActionHandled?: () => void;
  /** Runs after a successful backup restore. Defaults to reloading the page. */
  onRestoreComplete?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  theme = 'light',
  onToggleTheme,
  currency = 'BRL',
  onCurrencyChange,
  initialAction = null,
  onInitialActionHandled,
  onRestoreComplete = () => window.location.reload(),
}) => {
  const { t, language, setLanguage } = useTranslation();

  // Settings from DB
  const settings = useLiveQuery(() => db.user_settings.get('global'));
  const mascot = useLiveQuery(() => db.keroo_state.get('current'));

  // Form states
  const [nicknameInput, setNicknameInput] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const showFeedback = (message: string) => {
    setFeedbackMsg(message);
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  const currentNickname = mascot?.nickname || settings?.petNickname || 'Keroo';
  const isRoamingEnabled = settings?.roamingPetEnabled ?? true;

  // Handle Nickname Save
  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = nicknameInput.trim();
    // An empty input must never overwrite the current nickname.
    if (!name) return;

    await db.transaction('rw', [db.user_settings, db.keroo_state], async () => {
      if (settings) {
        await db.user_settings.update('global', {
          petNickname: name,
          updatedAt: new Date().toISOString(),
        });
      }
      if (mascot) {
        await db.keroo_state.update('current', {
          nickname: name,
        });
      }
    });

    setNicknameInput('');
    showFeedback(t('settings.nickname_saved'));
  };

  // Handle Toggle Roaming Pet
  const handleToggleRoaming = async () => {
    const nextVal = !isRoamingEnabled;
    if (settings) {
      await db.user_settings.update('global', {
        roamingPetEnabled: nextVal,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  // Handle Currency Change
  const handleSelectCurrency = async (curr: SupportedCurrency) => {
    onCurrencyChange?.(curr);
    if (settings) {
      await db.user_settings.update('global', {
        currency: curr,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Top Header */}
      <div className="hidden md:block">
        <h2 className="text-xl font-semibold text-text-primary tracking-tight flex items-center gap-2">
          <SettingsIcon className="w-5 h-5 text-brand" />
          <span>{t('settings.title')}</span>
        </h2>
        <p className="text-xs text-text-secondary mt-0.5">
          {t('settings.subtitle')}
        </p>
      </div>

      {feedbackMsg && (
        <div className="p-3.5 rounded-xl bg-brand-subtle text-brand-text border border-brand-border text-xs font-medium flex items-center gap-2 animate-in fade-in">
          <CheckCircle className="w-4 h-4 shrink-0 text-brand" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* 1. Language & Regional Settings */}
      <Card
        title={
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-brand" />
            <span>{t('settings.language_title')}</span>
          </div>
        }
        subtitle={t('settings.language_subtitle')}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
          <OptionButton
            isSelected={language === 'pt-BR'}
            selectedLabel={t('settings.badge_active')}
            onClick={() => setLanguage('pt-BR')}
          >
            <div className="flex items-center gap-2.5">
              <span className="text-xl">🇧🇷</span>
              <span>{t('settings.lang_pt_name')}</span>
            </div>
          </OptionButton>

          <OptionButton
            isSelected={language === 'en-US'}
            selectedLabel={t('settings.badge_active')}
            onClick={() => setLanguage('en-US')}
          >
            <div className="flex items-center gap-2.5">
              <span className="text-xl">🇺🇸</span>
              <span>{t('settings.lang_en_name')}</span>
            </div>
          </OptionButton>
        </div>
      </Card>

      {/* 2. Base Currency Settings */}
      <Card
        title={
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-coin" />
            <span>{t('settings.currency_title')}</span>
          </div>
        }
        subtitle={t('settings.currency_subtitle')}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2">
          {(['BRL', 'USD', 'EUR'] as SupportedCurrency[]).map((c) => {
            const isSelected = currency === c;
            return (
              <OptionButton
                key={c}
                isSelected={isSelected}
                selectedLabel={t('settings.badge_default')}
                onClick={() => handleSelectCurrency(c)}
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold">{c}</span>
                  <span className="text-text-secondary">
                    {t(`settings.currency_names.${c}`)}
                  </span>
                </div>
              </OptionButton>
            );
          })}
        </div>
      </Card>

      {/* 3. Theme & Appearance */}
      <Card
        title={
          <div className="flex items-center gap-2">
            <Sun className="w-4 h-4 text-warning" />
            <span>{t('settings.theme_title')}</span>
          </div>
        }
        subtitle={t('settings.theme_subtitle')}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-2">
          <OptionButton
            isSelected={theme === 'light'}
            selectedLabel={t('settings.badge_active')}
            onClick={() => onToggleTheme?.('light')}
          >
            <div className="flex items-center gap-2.5">
              <Sun className="w-5 h-5 text-warning" />
              <div>
                <span className="block font-semibold">{t('settings.theme_light')}</span>
                <span className="text-[11px] text-text-secondary">{t('settings.theme_light_desc')}</span>
              </div>
            </div>
          </OptionButton>

          <OptionButton
            isSelected={theme === 'dark'}
            selectedLabel={t('settings.badge_active')}
            onClick={() => onToggleTheme?.('dark')}
          >
            <div className="flex items-center gap-2.5">
              <Moon className="w-5 h-5 text-brand" />
              <div>
                <span className="block font-semibold">{t('settings.theme_dark')}</span>
                <span className="text-[11px] text-text-secondary">{t('settings.theme_dark_desc')}</span>
              </div>
            </div>
          </OptionButton>

          <OptionButton
            isSelected={theme === 'system'}
            selectedLabel={t('settings.badge_active')}
            onClick={() => onToggleTheme?.('system')}
            data-testid="theme-option-system"
          >
            <div className="flex items-center gap-2.5">
              <Monitor className="w-5 h-5 text-text-secondary" />
              <div>
                <span className="block font-semibold">{t('settings.theme_system')}</span>
                <span className="text-[11px] text-text-secondary">{t('settings.theme_system_desc')}</span>
              </div>
            </div>
          </OptionButton>
        </div>
      </Card>

      {/* 4. Mascot & Roaming Companion Settings */}
      <Card
        title={
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-brand" />
            <span>{t('settings.mascot_title')}</span>
          </div>
        }
        subtitle={t('settings.mascot_subtitle')}
      >
        <div className="space-y-4 mt-2">
          {/* Roaming Companion Toggle */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-surface-muted/30 border border-border-subtle">
            <div>
              <h4 className="text-xs font-semibold text-text-primary">
                {t('settings.roaming_title')}
              </h4>
              <p className="text-[11px] text-text-secondary mt-0.5">
                {t('settings.roaming_desc')}
              </p>
            </div>

            <button
              type="button"
              onClick={handleToggleRoaming}
              className={`w-12 h-6 rounded-full transition-colors relative p-0.5 ${
                isRoamingEnabled ? 'bg-brand' : 'bg-surface-muted border border-border-subtle'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-surface-card shadow-sm transition-transform ${
                  isRoamingEnabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Nickname Form */}
          <form onSubmit={handleSaveNickname} className="flex gap-2 items-end">
            <div className="flex-1">
              <Input
                label={t('settings.nickname_label')}
                placeholder={currentNickname}
                value={nicknameInput}
                onChange={(e) => setNicknameInput(e.target.value)}
              />
            </div>
            <Button type="submit" variant="secondary" size="md" disabled={!nicknameInput.trim()}>
              {t('common.save')}
            </Button>
          </form>
        </div>
      </Card>

      {/* 5. Local Data Management (Demo & Clean Slate) */}
      <DataCard
        currency={currency}
        theme={theme}
        nickname={currentNickname}
        roamingPetEnabled={isRoamingEnabled}
        onFeedback={showFeedback}
        initialAction={initialAction}
        onInitialActionHandled={onInitialActionHandled}
      />

      {/* 6. Backup & Restore (the only copy of the data lives in this browser) */}
      <BackupCard onFeedback={showFeedback} onRestoreComplete={onRestoreComplete} />

      {/* 7. Sync between devices (optional; needs the deployment's /api/sync endpoint) */}
      <SyncCard />

      {/* 8. App lock (password asked when Keroo opens) */}
      <AppLockCard />

      {/* 9. Privacy & Security Pledge */}
      <Card className="bg-surface-muted/20 border-brand-border/30">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-6 h-6 text-brand shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-xs font-semibold text-text-primary">
              {t('settings.privacy_title')}
            </h4>
            <p className="text-[11px] text-text-secondary leading-relaxed">
              {t('settings.privacy_desc')}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
};
