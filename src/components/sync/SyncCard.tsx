import React, { useEffect, useState } from 'react';
import { Cloud, Copy, Eye, EyeOff, RefreshCw, Undo2 } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { isSyncError, type SyncStatus } from '../../db/syncEngine';
import { Card } from '../common/Card';
import { Badge, type BadgeVariant } from '../common/Badge';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { formatSyncInstant, useSync } from './SyncProvider';

const STATUS_BADGE: Record<SyncStatus, BadgeVariant> = {
  off: 'neutral',
  synced: 'success',
  pending: 'info',
  syncing: 'info',
  offline: 'warning',
  conflict: 'warning',
  error: 'danger',
};

type ConfirmTarget = 'disconnect' | 'delete' | 'restore';

const CONFIRM_RESET_MS = 5_000;

/** Settings card that turns sync on (new key or typed key), shows its state and turns it off. */
export const SyncCard: React.FC = () => {
  const { t, language } = useTranslation();
  const { view, activate, join, disconnect, deleteRemote, syncNow, restoreSafetyCopy } = useSync();
  const [isJoinOpen, setIsJoinOpen] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [isKeyVisible, setIsKeyVisible] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ConfirmTarget | null>(null);

  // A first tap arms a destructive button; it disarms itself when left alone.
  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(null), CONFIRM_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  const errorMessage = (err: unknown): string =>
    isSyncError(err) ? t(`sync.err.${err.code}`) : t('sync.err.GENERIC');

  const run = async (action: () => Promise<string | null>) => {
    setIsBusy(true);
    setError(null);
    setMessage(null);
    setConfirming(null);
    try {
      const done = await action();
      if (done) setMessage(done);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleActivate = () =>
    void run(async () => {
      await activate();
      setIsKeyVisible(true);
      return t('sync.activated_msg');
    });

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await join(keyInput);
      setKeyInput('');
      setIsJoinOpen(false);
      return t('sync.joined_msg');
    });
  };

  /** Two-tap guard: the first tap asks, the second runs. */
  const confirmThen = (target: ConfirmTarget, action: () => Promise<string | null>) => {
    if (confirming !== target) {
      setConfirming(target);
      return;
    }
    void run(action);
  };

  const handleCopyKey = () =>
    void run(async () => {
      if (!view.formattedKey) return null;
      await navigator.clipboard.writeText(view.formattedKey);
      return t('sync.key_copied');
    });

  const lastSync = formatSyncInstant(view.lastSyncAt, language);
  const safetyWhen = formatSyncInstant(view.safetyCopy?.savedAt ?? null, language);
  const statusProblem =
    view.connected && view.status === 'error' && view.errorCode ? t(`sync.err.${view.errorCode}`) : null;

  return (
    <Card
      data-testid="settings-sync-card"
      title={
        <div className="flex items-center gap-2">
          <Cloud className="w-4 h-4 text-brand" />
          <span>{t('sync.title')}</span>
          <Badge variant={STATUS_BADGE[view.status]} size="sm" pill dot data-testid="sync-status-badge">
            {t(`sync.status.${view.status}`)}
          </Badge>
        </div>
      }
      subtitle={t('sync.desc')}
    >
      <div className="space-y-3 mt-2">
        {!view.connected && !isJoinOpen && (
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Button
                variant="primary"
                size="sm"
                isLoading={isBusy}
                onClick={handleActivate}
                leadingIcon={<Cloud className="w-4 h-4" />}
                data-testid="sync-activate-button"
              >
                {t('sync.activate_btn')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => {
                  setIsJoinOpen(true);
                  setError(null);
                  setMessage(null);
                }}
                data-testid="sync-join-open-button"
              >
                {t('sync.join_btn')}
              </Button>
            </div>
            <p className="text-[11px] text-text-secondary leading-relaxed">{t('sync.activate_help')}</p>
          </div>
        )}

        {!view.connected && isJoinOpen && (
          <form onSubmit={handleJoin} className="space-y-3">
            <Input
              type="text"
              label={t('sync.join_label')}
              placeholder={t('sync.join_placeholder')}
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              className="font-mono"
              data-testid="sync-join-input"
            />
            <p className="text-[11px] text-text-secondary leading-relaxed" data-testid="sync-join-warning">
              {t('sync.join_warning')}
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <Button
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={() => {
                  setIsJoinOpen(false);
                  setKeyInput('');
                  setError(null);
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="primary" size="sm" isLoading={isBusy} data-testid="sync-join-button">
                {t('sync.join_confirm_btn')}
              </Button>
            </div>
          </form>
        )}

        {view.connected && (
          <>
            <div className="text-[11px] text-text-secondary leading-relaxed space-y-1">
              {lastSync && <p data-testid="sync-last-sync">{t('sync.last_sync', { when: lastSync })}</p>}
              {view.hasLocalChanges && <p data-testid="sync-local-changes">{t('sync.local_changes_waiting')}</p>}
              {statusProblem && (
                <p role="alert" className="text-danger" data-testid="sync-status-problem">
                  {statusProblem}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-border-subtle bg-surface-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-semibold text-text-primary">{t('sync.key_title')}</p>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsKeyVisible((visible) => !visible)}
                    leadingIcon={isKeyVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    data-testid="sync-key-toggle"
                  >
                    {isKeyVisible ? t('sync.hide_key_btn') : t('sync.show_key_btn')}
                  </Button>
                  {isKeyVisible && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleCopyKey}
                      leadingIcon={<Copy className="w-4 h-4" />}
                      data-testid="sync-key-copy"
                    >
                      {t('sync.copy_key_btn')}
                    </Button>
                  )}
                </div>
              </div>
              {isKeyVisible && (
                <p className="font-mono text-sm text-text-primary break-all select-all" data-testid="sync-key-value">
                  {view.formattedKey}
                </p>
              )}
              <p className="text-[11px] text-text-secondary leading-relaxed">{t('sync.key_help')}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Button
                variant="secondary"
                size="sm"
                isLoading={isBusy || view.status === 'syncing'}
                onClick={() => void run(async () => (await syncNow(), null))}
                leadingIcon={<RefreshCw className="w-4 h-4" />}
                data-testid="sync-now-button"
              >
                {t('sync.sync_now_btn')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() =>
                  confirmThen('disconnect', async () => {
                    disconnect();
                    return t('sync.disconnected_msg');
                  })
                }
                data-testid="sync-disconnect-button"
              >
                {confirming === 'disconnect' ? t('sync.confirm_again') : t('sync.disconnect_btn')}
              </Button>
              <Button
                variant={confirming === 'delete' ? 'danger' : 'outline'}
                size="sm"
                disabled={isBusy}
                onClick={() =>
                  confirmThen('delete', async () => {
                    await deleteRemote();
                    return t('sync.remote_deleted_msg');
                  })
                }
                data-testid="sync-delete-remote-button"
              >
                {confirming === 'delete' ? t('sync.confirm_again') : t('sync.delete_remote_btn')}
              </Button>
            </div>
            <p className="text-[11px] text-text-secondary leading-relaxed">{t('sync.delete_remote_help')}</p>
          </>
        )}

        {view.safetyCopy && safetyWhen && (
          <div
            className="rounded-xl border border-border-subtle bg-surface-muted/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            data-testid="sync-safety-copy"
          >
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-text-primary">{t('sync.safety_title')}</p>
              <p className="text-[11px] text-text-secondary leading-relaxed">
                {t(`sync.safety_holds.${view.safetyCopy.holds}`, { when: safetyWhen })}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() =>
                confirmThen('restore', async () => {
                  await restoreSafetyCopy();
                  return null;
                })
              }
              leadingIcon={<Undo2 className="w-4 h-4" />}
              data-testid="sync-safety-restore-button"
            >
              {confirming === 'restore' ? t('sync.confirm_again') : t('sync.safety_restore_btn')}
            </Button>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-danger" data-testid="sync-error">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="text-xs text-success" data-testid="sync-message">
            {message}
          </p>
        )}
      </div>
    </Card>
  );
};
