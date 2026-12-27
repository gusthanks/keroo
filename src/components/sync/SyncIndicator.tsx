import React from 'react';
import { Cloud, CloudAlert, CloudOff, CloudUpload, RefreshCw } from 'lucide-react';
import { useTranslation } from '../../i18n';
import type { SyncStatus } from '../../db/syncEngine';
import { useSync } from './SyncProvider';

const STATUS_ICON: Record<SyncStatus, React.ComponentType<{ className?: string }>> = {
  off: CloudOff,
  synced: Cloud,
  pending: CloudUpload,
  syncing: RefreshCw,
  offline: CloudOff,
  conflict: CloudAlert,
  error: CloudAlert,
};

const STATUS_TONE: Record<SyncStatus, string> = {
  off: 'text-text-secondary',
  synced: 'text-success',
  pending: 'text-info',
  syncing: 'text-info',
  offline: 'text-warning',
  conflict: 'text-warning',
  error: 'text-danger',
};

export interface SyncIndicatorProps {
  /** Opens the place where sync is managed (Settings). */
  onOpen?: () => void;
}

/**
 * Header chip that says, at a glance, whether this device's changes are already on the
 * server. It only shows while sync is on. "Sent" here is what makes it safe to pick up
 * the other device.
 */
export const SyncIndicator: React.FC<SyncIndicatorProps> = ({ onOpen }) => {
  const { t } = useTranslation();
  const { view } = useSync();
  if (!view.connected) return null;

  const Icon = STATUS_ICON[view.status];
  const label = t(`sync.chip.${view.status}`);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl border border-border-subtle hover:border-border-strong bg-surface-muted/40 hover:bg-surface-hover text-xs transition-colors"
      title={t('sync.chip_title', { status: t(`sync.status.${view.status}`) })}
      aria-label={t('sync.chip_title', { status: t(`sync.status.${view.status}`) })}
      data-testid="sync-indicator"
      data-sync-status={view.status}
    >
      <Icon className={`w-4 h-4 ${STATUS_TONE[view.status]} ${view.status === 'syncing' ? 'animate-spin' : ''}`} />
      <span className="hidden sm:inline text-text-secondary">{label}</span>
    </button>
  );
};
