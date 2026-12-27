import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, DatabaseBackup, Download, HardDrive, Upload } from 'lucide-react';
import { db } from '../../db';
import { useTranslation } from '../../i18n';
import {
  backupRowCounts,
  evaluateBackupReminder,
  exportBackup,
  formatStorageMegabytes,
  isBackupError,
  markBackupExported,
  parseBackup,
  readLastBackupAt,
  restoreBackup,
  serializeBackup,
  suggestBackupFilename,
  type KerooBackup,
} from '../../core/backup';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import { Modal } from '../common/Modal';
import { ErrorNote } from './ErrorNote';

/** How long the "restored" confirmation stays visible before the app reloads. */
const RESTORE_RELOAD_DELAY_MS = 1200;

/** Reads a picked file as text (Blob.text() with a FileReader fallback for older engines). */
function readFileAsText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export interface BackupCardProps {
  /** Shows a short confirmation at the top of the page. */
  onFeedback: (message: string) => void;
  /** Runs after a successful restore, once the confirmation has been readable for a moment. */
  onRestoreComplete: () => void;
}

/** Saves every table to a file and restores one, after showing what it holds. */
export const BackupCard: React.FC<BackupCardProps> = ({ onFeedback, onRestoreComplete }) => {
  const { t, language, setLanguage } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingBackup, setPendingBackup] = useState<KerooBackup | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => readLastBackupAt());
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [storageEstimate, setStorageEstimate] = useState<{ usage: number; quota: number } | null>(null);

  // Storage usage line: every API is optional (Safari < 17, jsdom, private windows).
  useEffect(() => {
    let cancelled = false;
    try {
      const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
      if (storage && typeof storage.estimate === 'function') {
        storage
          .estimate()
          .then((est) => {
            if (cancelled) return;
            if (typeof est.usage === 'number' && typeof est.quota === 'number' && est.quota > 0) {
              setStorageEstimate({ usage: est.usage, quota: est.quota });
            }
          })
          .catch(() => {});
      }
    } catch {
      // Storage estimate unavailable: the line stays hidden.
    }
    return () => {
      cancelled = true;
    };
  }, []);

  /** Translated message for a backup failure: BackupError codes, else the generic fallback. */
  const backupErrorMessage = (err: unknown): string =>
    isBackupError(err) ? t(`settings.backup_err_${err.code}`) : t('settings.backup_err_GENERIC');

  // Backup: export every table to a JSON file download.
  const handleExportBackup = async () => {
    setBackupError(null);
    setIsBusy(true);
    try {
      const backup = await exportBackup(db);
      const blob = new Blob([serializeBackup(backup)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = suggestBackupFilename(new Date());
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Revoke on the next tick: some browsers (iOS Safari) still read the URL after click().
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const exportedAt = new Date();
      markBackupExported(exportedAt);
      setLastBackupAt(exportedAt.toISOString());
      onFeedback(t('settings.backup_exported'));
    } catch (err) {
      console.error(err);
      setBackupError(t('settings.err_generic'));
    } finally {
      setIsBusy(false);
    }
  };

  // Restore step 1: read + validate the picked file, then ask for confirmation.
  const handleBackupFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    // Reset so picking the same file again still fires a change event.
    input.value = '';
    if (!file) return;
    setBackupError(null);
    setRestoreError(null);
    setIsBusy(true);
    try {
      const backup = parseBackup(await readFileAsText(file));
      setPendingBackup(backup);
    } catch (err) {
      setBackupError(backupErrorMessage(err));
    } finally {
      setIsBusy(false);
    }
  };

  const closeRestoreConfirm = () => {
    setPendingBackup(null);
    setRestoreError(null);
  };

  // Restore step 2: one atomic replace of every table, then reload the app.
  const handleExecuteRestore = async () => {
    if (!pendingBackup) return;
    setIsRestoring(true);
    setRestoreError(null);
    try {
      await restoreBackup(db, pendingBackup, { mode: 'replace' });
      // The UI language is a per-device choice kept in localStorage: align it with the backup.
      const restored = await db.user_settings.get('global');
      if (
        restored &&
        (restored.language === 'pt-BR' || restored.language === 'en-US') &&
        restored.language !== language
      ) {
        setLanguage(restored.language);
      }
      setPendingBackup(null);
      onFeedback(t('settings.backup_success'));
      setTimeout(() => onRestoreComplete(), RESTORE_RELOAD_DELAY_MS);
    } catch (err) {
      console.error(err);
      setRestoreError(backupErrorMessage(err));
    } finally {
      setIsRestoring(false);
    }
  };

  const pendingCounts = pendingBackup ? backupRowCounts(db, pendingBackup) : null;
  const pendingDate = (() => {
    if (!pendingBackup?.exportedAt) return null;
    const d = new Date(pendingBackup.exportedAt);
    if (Number.isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
  })();

  return (
    <>
      <Card
        data-testid="settings-backup-card"
        title={
          <div className="flex items-center gap-2">
            <DatabaseBackup className="w-4 h-4 text-brand" />
            <span>{t('settings.backup_title')}</span>
          </div>
        }
        subtitle={t('settings.backup_desc')}
      >
        <div className="space-y-3 mt-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportBackup}
              isLoading={isBusy}
              leadingIcon={<Download className="w-4 h-4" />}
              data-testid="backup-export-button"
            >
              {t('settings.backup_export_btn')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={isBusy || isRestoring}
              leadingIcon={<Upload className="w-4 h-4" />}
              data-testid="backup-import-button"
            >
              {t('settings.backup_import_btn')}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleBackupFileChange}
              data-testid="backup-file-input"
              aria-label={t('settings.backup_import_btn')}
            />
          </div>

          {backupError && <ErrorNote message={backupError} testId="backup-error" />}

          <p
            className={`text-[11px] ${
              evaluateBackupReminder(lastBackupAt).due ? 'text-warning font-medium' : 'text-text-secondary'
            }`}
            data-testid="backup-last-export"
          >
            {lastBackupAt
              ? t('settings.backup_last_export', {
                  date: new Date(lastBackupAt).toLocaleDateString(language),
                  days: evaluateBackupReminder(lastBackupAt).daysSince ?? 0,
                })
              : t('settings.backup_never')}
          </p>

          {storageEstimate && (
            <p
              className="text-[11px] text-text-secondary flex items-center gap-1.5"
              data-testid="backup-storage-usage"
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span>
                {t('settings.backup_storage_usage', {
                  used: formatStorageMegabytes(storageEstimate.usage, language),
                  quota: formatStorageMegabytes(storageEstimate.quota, language),
                })}
              </span>
            </p>
          )}
        </div>
      </Card>

      <Modal
        isOpen={pendingBackup !== null}
        onClose={() => {
          if (!isRestoring) closeRestoreConfirm();
        }}
        title={t('settings.backup_confirm_title')}
        subtitle={pendingDate ? t('settings.backup_file_date', { date: pendingDate }) : undefined}
        maxWidth="md"
      >
        <div className="space-y-4" data-testid="backup-confirm-modal">
          <div className="p-3 rounded-xl bg-danger-subtle/30 border border-danger/20 text-xs text-danger flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>{t('settings.backup_confirm_desc')}</span>
          </div>

          {pendingCounts && (
            <div>
              <h4 className="text-xs font-semibold text-text-primary mb-2">
                {t('settings.backup_rows_title')}
              </h4>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
                {Object.entries(pendingCounts).map(([table, count]) => (
                  <li
                    key={table}
                    data-testid={`backup-count-${table}`}
                    className="flex items-center justify-between text-[11px] text-text-secondary"
                  >
                    <span>{t(`settings.backup_tables.${table}`)}</span>
                    <span className="tabular-nums text-text-primary">{count}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {restoreError && <ErrorNote message={restoreError} testId="restore-error" />}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="ghost" onClick={closeRestoreConfirm} disabled={isRestoring}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              onClick={handleExecuteRestore}
              isLoading={isRestoring}
              data-testid="backup-confirm-button"
            >
              {t('settings.backup_confirm_btn')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
};
