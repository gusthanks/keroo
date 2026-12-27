import React, { useEffect, useState } from 'react';
import { AlertTriangle, RotateCcw, Sparkles } from 'lucide-react';
import { db } from '../../db';
import { seedDemoData } from '../../db/demoData';
import { seedCleanSlate } from '../../db/seed';
import { useTranslation } from '../../i18n';
import type { SupportedCurrency, SupportedTheme } from '../../types';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { Modal } from '../common/Modal';
import { useSync } from '../sync';
import { ErrorNote } from './ErrorNote';

export interface DataCardProps {
  currency: SupportedCurrency;
  theme: SupportedTheme;
  nickname: string;
  roamingPetEnabled: boolean;
  /** Shows a short confirmation at the top of the page. */
  onFeedback: (message: string) => void;
  /** Opens one of the confirmations right away (used by the command palette). */
  initialAction?: 'demo' | 'reset' | null;
  /** Called once the initialAction has been consumed so the parent can clear it. */
  onInitialActionHandled?: () => void;
}

/** Loads the demo data or erases everything, each after its own confirmation. */
export const DataCard: React.FC<DataCardProps> = ({
  currency,
  theme,
  nickname,
  roamingPetEnabled,
  onFeedback,
  initialAction = null,
  onInitialActionHandled,
}) => {
  const { t, language } = useTranslation();
  const sync = useSync();
  const [confirming, setConfirming] = useState<'demo' | 'reset' | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // Shown inside the open confirmation, which stays open so the user can retry.
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialAction) return;
    setConfirming(initialAction);
    onInitialActionHandled?.();
  }, [initialAction, onInitialActionHandled]);

  const close = () => {
    setConfirming(null);
    setError(null);
  };

  const replaceEverything = async (action: 'demo' | 'reset') => {
    setIsBusy(true);
    setError(null);
    try {
      // Neither demo rows nor an emptied database may ever replace the real copy on the server.
      if (sync.view.connected) sync.disconnect();
      // Read the saved settings, so the user's theme and roaming pet survive.
      const current = await db.user_settings.get('global');
      const seed = action === 'demo' ? seedDemoData : seedCleanSlate;
      await seed(db, language, currency, nickname, {
        theme: current?.theme ?? theme,
        roamingPetEnabled: current?.roamingPetEnabled ?? roamingPetEnabled,
      });
      setConfirming(null);
      onFeedback(action === 'demo' ? t('settings.demo_loaded') : t('settings.reset_done'));
    } catch (err) {
      console.error(err);
      setError(t('settings.err_generic'));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <>
      <Card
        title={
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-coin" />
            <span>{t('settings.data_title')}</span>
          </div>
        }
        subtitle={t('settings.data_subtitle')}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-2">
          {/* Demo Data Button */}
          <div className="p-4 rounded-xl border border-border-subtle bg-surface-muted/20 flex flex-col justify-between space-y-3">
            <div>
              <h4 className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-coin" />
                <span>{t('settings.demo_title')}</span>
              </h4>
              <p className="text-[11px] text-text-secondary mt-1 leading-relaxed">
                {t('settings.demo_desc')}
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirming('demo')}
            >
              {t('settings.demo_button')}
            </Button>
          </div>

          {/* Clean Slate Reset Button */}
          <div className="p-4 rounded-xl border border-danger/20 bg-danger-subtle/10 flex flex-col justify-between space-y-3">
            <div>
              <h4 className="text-xs font-semibold text-danger flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4" />
                <span>{t('settings.reset_title')}</span>
              </h4>
              <p className="text-[11px] text-text-secondary mt-1 leading-relaxed">
                {t('settings.reset_desc')}
              </p>
            </div>
            <Button
              variant="danger"
              size="sm"
              onClick={() => setConfirming('reset')}
            >
              {t('settings.reset_button')}
            </Button>
          </div>
        </div>
      </Card>

      <Modal
        isOpen={confirming === 'demo'}
        onClose={close}
        title={t('settings.demo_modal_title')}
        subtitle={t('settings.demo_modal_subtitle')}
        maxWidth="md"
      >
        <div className="space-y-4">
          <p className="text-xs text-text-secondary leading-relaxed">
            {t('settings.demo_modal_desc')}
          </p>
          {sync.view.connected && (
            <p className="text-xs text-text-secondary leading-relaxed" data-testid="demo-sync-note">
              {t('settings.sync_off_note')}
            </p>
          )}

          {error && <ErrorNote message={error} />}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="ghost" onClick={close} disabled={isBusy}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={() => replaceEverything('demo')} isLoading={isBusy}>
              {t('settings.confirm_load')}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={confirming === 'reset'}
        onClose={close}
        title={t('settings.reset_modal_title')}
        subtitle={t('settings.reset_modal_subtitle')}
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-danger-subtle/30 border border-danger/20 text-xs text-danger flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>
              {t('settings.reset_modal_warning')}
            </span>
          </div>
          {sync.view.connected && (
            <p className="text-xs text-text-secondary leading-relaxed" data-testid="reset-sync-note">
              {t('settings.sync_off_note')}
            </p>
          )}

          {error && <ErrorNote message={error} />}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="ghost" onClick={close} disabled={isBusy}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => replaceEverything('reset')} isLoading={isBusy}>
              {t('settings.confirm_reset')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
};
