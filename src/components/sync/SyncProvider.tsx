import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { CloudAlert, Monitor, Smartphone, X } from 'lucide-react';
import { db } from '../../db';
import {
  SYNC_POLL_MS,
  SyncEngine,
  createDexieSafetyStore,
  type SyncDeviceKind,
  type SyncSideInfo,
  type SyncView,
} from '../../db/syncEngine';
import { useTranslation } from '../../i18n';
import type { SupportedLocale } from '../../types';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

export interface SyncContextValue {
  view: SyncView;
  /** First device: makes the key, uploads, and returns the key as shown to the person. */
  activate: () => Promise<string>;
  /** Another device: connects with a typed key and replaces local data with the copy. */
  join: (key: string) => Promise<void>;
  disconnect: () => void;
  deleteRemote: () => Promise<void>;
  syncNow: () => Promise<void>;
  resolveConflict: (choice: 'local' | 'remote') => Promise<void>;
  restoreSafetyCopy: () => Promise<void>;
  dismissNotice: () => void;
}

const OFF_VIEW: SyncView = {
  connected: false,
  status: 'off',
  errorCode: null,
  lastSyncAt: null,
  hasLocalChanges: false,
  conflict: null,
  notice: null,
  safetyCopy: null,
  formattedKey: null,
};

const notMounted = async (): Promise<never> => {
  throw new Error('SyncProvider is not mounted');
};

/** Outside a provider (unit tests of single views) sync simply reads as off. */
const SyncContext = createContext<SyncContextValue>({
  view: OFF_VIEW,
  activate: notMounted,
  join: notMounted,
  disconnect: () => {},
  deleteRemote: async () => {},
  syncNow: async () => {},
  resolveConflict: async () => {},
  restoreSafetyCopy: async () => {},
  dismissNotice: () => {},
});

export const useSync = (): SyncContextValue => useContext(SyncContext);

let defaultEngine: SyncEngine | null = null;

/** The one engine of this page, on the real database, localStorage and fetch. */
function getDefaultEngine(): SyncEngine {
  if (!defaultEngine) {
    let storage: Storage | null = null;
    try {
      storage = typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      storage = null;
    }
    defaultEngine = new SyncEngine({
      db,
      storage,
      fetchFn: (input, init) => globalThis.fetch(input, init),
      safety: createDexieSafetyStore(),
    });
  }
  return defaultEngine;
}

/** Short local date and time for an instant, in the app's language. */
export function formatSyncInstant(iso: string | null, language: SupportedLocale): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  return new Intl.DateTimeFormat(language, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(time));
}

const DEVICE_ICON: Record<SyncDeviceKind, React.ComponentType<{ className?: string }>> = {
  mobile: Smartphone,
  desktop: Monitor,
};

const NOTICE_AUTO_CLOSE_MS = 6_000;

export interface SyncProviderProps {
  children: React.ReactNode;
  /** Tests pass their own engine; the app uses the page-wide one. */
  engine?: SyncEngine;
}

/**
 * Runs the sync engine for the page: watches the database, syncs when Keroo opens, comes
 * back to the front, goes back online and after each change, and shows the two things
 * that must never be missed: a conflict (both devices changed) and data being replaced.
 */
export const SyncProvider: React.FC<SyncProviderProps> = ({ children, engine: givenEngine }) => {
  const { t, language } = useTranslation();
  const engine = useMemo(() => givenEngine ?? getDefaultEngine(), [givenEngine]);
  const view = useSyncExternalStore(engine.subscribe, engine.getView, engine.getView);
  const [isConflictHidden, setIsConflictHidden] = useState(false);
  const [isResolving, setIsResolving] = useState(false);

  useEffect(() => {
    const detach = engine.attach();
    void engine.sync();

    const onVisibilityChange = () => {
      // Coming back: look for a newer copy. Leaving: send what is waiting right away,
      // because the next thing the person opens may be the other device.
      if (document.visibilityState === 'hidden') void engine.flush();
      else void engine.sync();
    };
    const onOnline = () => void engine.sync();
    const onPageHide = () => void engine.flush();

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void engine.sync();
    }, SYNC_POLL_MS);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      window.clearInterval(poll);
      detach();
    };
  }, [engine]);

  // A new conflict always shows itself, even if an earlier one was put off.
  const hasConflict = view.conflict !== null;
  useEffect(() => {
    if (hasConflict) setIsConflictHidden(false);
  }, [hasConflict]);

  // "Received" and "restored" are confirmations; "deleted elsewhere" stays until closed.
  useEffect(() => {
    if (view.notice !== 'received' && view.notice !== 'safety_restored') return;
    const timer = window.setTimeout(() => engine.dismissNotice(), NOTICE_AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [engine, view.notice]);

  const resolveConflict = useCallback(
    async (choice: 'local' | 'remote') => {
      setIsResolving(true);
      try {
        await engine.resolveConflict(choice);
      } finally {
        setIsResolving(false);
      }
    },
    [engine]
  );

  const value = useMemo<SyncContextValue>(
    () => ({
      view,
      activate: () => engine.activate(),
      join: (key) => engine.join(key),
      disconnect: () => engine.disconnect(),
      deleteRemote: () => engine.deleteRemote(),
      syncNow: () => engine.sync(),
      resolveConflict,
      restoreSafetyCopy: () => engine.restoreSafetyCopy(),
      dismissNotice: () => engine.dismissNotice(),
    }),
    [engine, view, resolveConflict]
  );

  const renderSide = (titleKey: string, side: SyncSideInfo, testId: string) => {
    const Icon = side.deviceKind ? DEVICE_ICON[side.deviceKind] : Monitor;
    const when = formatSyncInstant(side.savedAt, language);
    return (
      <div className="rounded-xl border border-border-subtle bg-surface-muted/30 p-3 space-y-1" data-testid={testId}>
        <p className="flex items-center gap-2 text-xs font-semibold text-text-primary">
          <Icon className="w-4 h-4 text-text-secondary" />
          <span>
            {t(titleKey)}
            {side.deviceKind ? ` (${t(`sync.device.${side.deviceKind}`)})` : ''}
          </span>
        </p>
        <p className="text-[11px] text-text-secondary">
          {t('sync.conflict_side_detail', { transactions: side.transactions, accounts: side.accounts })}
        </p>
        <p className="text-[11px] text-text-secondary">
          {when ? t('sync.conflict_changed_at', { when }) : t('sync.conflict_when_unknown')}
        </p>
      </div>
    );
  };

  return (
    <SyncContext.Provider value={value}>
      {children}

      {view.conflict && isConflictHidden && (
        <div
          role="alert"
          data-testid="sync-conflict-banner"
          className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md flex items-center justify-between gap-3 rounded-2xl border border-warning bg-warning-subtle px-4 py-3 shadow-lg"
        >
          <p className="flex items-start gap-2 text-xs text-text-primary leading-relaxed">
            <CloudAlert className="w-4 h-4 mt-0.5 shrink-0 text-warning" />
            <span>{t('sync.conflict_banner')}</span>
          </p>
          <Button size="sm" variant="outline" onClick={() => setIsConflictHidden(false)}>
            {t('sync.conflict_banner_btn')}
          </Button>
        </div>
      )}

      {view.notice && !view.conflict && (
        <div
          role="status"
          data-testid="sync-notice"
          className="fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md flex items-start justify-between gap-3 rounded-2xl border border-border-strong bg-surface-card px-4 py-3 shadow-lg"
        >
          <p className="text-xs text-text-primary leading-relaxed">{t(`sync.notice.${view.notice}`)}</p>
          <button
            type="button"
            onClick={() => engine.dismissNotice()}
            className="p-1 rounded-lg text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
            aria-label={t('sync.notice_close')}
            data-testid="sync-notice-close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <Modal
        isOpen={view.conflict !== null && !isConflictHidden}
        onClose={() => setIsConflictHidden(true)}
        title={t('sync.conflict_title')}
        subtitle={t('sync.conflict_desc')}
        maxWidth="md"
        closeOnOutsideClick={false}
      >
        {view.conflict && (
          <div className="space-y-4" data-testid="sync-conflict-dialog">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {renderSide('sync.conflict_this', view.conflict.local, 'sync-conflict-local')}
              {renderSide('sync.conflict_other', view.conflict.remote, 'sync-conflict-remote')}
            </div>
            <p className="text-[11px] text-text-secondary leading-relaxed">{t('sync.conflict_safety_note')}</p>
            <div className="flex flex-col gap-2">
              <Button
                variant="primary"
                disabled={isResolving}
                onClick={() => void resolveConflict('local')}
                data-testid="sync-conflict-keep-local"
              >
                {t('sync.conflict_keep_local_btn')}
              </Button>
              <Button
                variant="outline"
                disabled={isResolving}
                onClick={() => void resolveConflict('remote')}
                data-testid="sync-conflict-keep-remote"
              >
                {t('sync.conflict_keep_remote_btn')}
              </Button>
              <Button
                variant="ghost"
                disabled={isResolving}
                onClick={() => setIsConflictHidden(true)}
                data-testid="sync-conflict-later"
              >
                {t('sync.conflict_later_btn')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </SyncContext.Provider>
  );
};
