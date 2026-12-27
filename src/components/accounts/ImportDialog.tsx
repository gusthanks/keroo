import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { db } from '../../db';
import { importTransactions, withoutDuplicates } from '../../db/statementImport';
import { useTranslation } from '../../i18n';
import type { Account, SupportedCurrency } from '../../types';
import { formatCurrency } from '../../core/currency';
import { formatDateForLocale } from '../../core/dates';
import {
  decodeStatementBytes,
  parseImportFile,
  type ImportRowWarning,
  type ImportTransactionDraft,
} from '../../core/importParser';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { SelectField } from '../common/SelectField';

/** Reads a picked statement file as raw bytes (the text encoding is detected afterwards). */
function readFileAsBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
}

export interface ImportDialogProps {
  currency: SupportedCurrency;
  accounts: Account[];
  isOpen: boolean;
  onClose: () => void;
}

/** Bank statement import (CSV / OFX): paste or pick a file, preview, confirm. Keep it mounted. */
export const ImportDialog: React.FC<ImportDialogProps> = ({ currency, accounts, isOpen, onClose }) => {
  const { t, language } = useTranslation();

  const [content, setContent] = useState('');
  const [accountId, setAccountId] = useState('');
  const [drafts, setDrafts] = useState<ImportTransactionDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<{ duplicates: number; invalid: number } | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Statement file picked from the device: decode it and show its text in the import box.
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    // Reset so picking the same file again still fires a change event.
    input.value = '';
    if (!file) return;
    try {
      setError(null);
      setDrafts([]);
      setStats(null);
      setContent(decodeStatementBytes(await readFileAsBytes(file)));
      setFileName(file.name);
    } catch {
      setFileName(null);
      setError(t('accounts.err_import_file_read'));
    }
  };

  // The parser is locale-free: render its warning from the machine code + params, never from
  // its English developer message. Unknown codes fall back to a generic, translated message.
  const describeWarning = (warning: ImportRowWarning): string => {
    const key = `accounts.import_warn.${warning.code}`;
    const text = t(key, { row: warning.rowIndex, ...warning.params });
    return text === key ? t('accounts.import_warn.GENERIC') : text;
  };

  // Parse Bank Statement Preview
  const handlePreview = async () => {
    if (!content.trim()) {
      setError(t('accounts.err_import_empty'));
      return;
    }
    const accId = accountId || accounts[0]?.id;
    if (!accId) {
      setError(t('accounts.err_import_no_account'));
      return;
    }

    try {
      setError(null);
      setStats(null);
      const res = await parseImportFile(content, 'auto', accId, {
        fallbackPayee: t('accounts.import_no_description'),
      });
      const invalid = res.metadata?.invalidRowsCount ?? 0;
      if (!res.success || res.transactions.length === 0) {
        setDrafts([]);
        const firstWarning = res.warnings[0];
        setError(firstWarning ? describeWarning(firstWarning) : t('accounts.err_import_none'));
        return;
      }
      const { unique, duplicatesCount } = await withoutDuplicates(db, accId, res.transactions);
      setStats({ duplicates: duplicatesCount, invalid });
      if (unique.length === 0) {
        setDrafts([]);
        setError(t('accounts.err_import_all_dupes', { count: duplicatesCount }));
        return;
      }
      setDrafts(unique);
    } catch (err: any) {
      setError(err.message || t('accounts.err_import_process'));
    }
  };

  // Commit Bank Import
  const handleConfirm = async () => {
    if (drafts.length === 0) return;
    const accId = accountId || accounts[0]?.id;
    if (!accId) return;

    try {
      setError(null);
      await importTransactions(db, accId, drafts);
    } catch (err: any) {
      setError(err?.message || t('accounts.err_import_save'));
      return;
    }

    setDrafts([]);
    setStats(null);
    setContent('');
    setFileName(null);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        onClose();
        setDrafts([]);
        setError(null);
        setStats(null);
      }}
      title={t('accounts.import_title')}
      subtitle={t('accounts.import_subtitle')}
      maxWidth="xl"
    >
      <div className="space-y-4">
        <SelectField
          label={t('accounts.import_dest_label')}
          value={accountId}
          onChange={(e) => setAccountId(e.target.value)}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.ofx,.qfx,.txt,text/csv,text/plain,application/x-ofx"
            className="hidden"
            data-testid="import-file-input"
            onChange={handleFileChange}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileRef.current?.click()}
            leadingIcon={<Upload className="w-3.5 h-3.5" />}
          >
            {t('accounts.import_pick_file')}
          </Button>
          {fileName && (
            <span className="text-[11px] text-text-secondary truncate" data-testid="import-file-name">
              {t('accounts.import_file_loaded', { name: fileName })}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-text-primary">
            {t('accounts.import_content_label')}
          </label>
          <textarea
            rows={6}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t('accounts.import_placeholder')}
            className="w-full bg-surface-card border border-border-subtle rounded-xl p-3 font-mono text-xs text-text-primary outline-none focus:border-brand"
          />
        </div>

        {error && (
          <p className="text-xs text-danger font-medium">{error}</p>
        )}

        {drafts.length > 0 ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-medium text-text-primary">
              <span>{t('accounts.import_ready', { count: drafts.length })}</span>
              <span className="text-brand font-mono" data-testid="import-stats">
                {t('accounts.import_stats', {
                  duplicates: stats?.duplicates ?? 0,
                  invalid: stats?.invalid ?? 0,
                })}
              </span>
            </div>

            <div className="max-h-48 overflow-y-auto border border-border-subtle rounded-xl divide-y divide-border-subtle/40">
              {drafts.slice(0, 10).map((d, i) => (
                <div key={i} className="p-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-medium text-text-primary">{d.payee}</span>
                    <span className="text-[10px] text-text-secondary block font-mono">
                      {formatDateForLocale(d.date, language)} • {t(`common.tx_type.${d.type}`)}
                    </span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrency(
                      d.amountCents,
                      (accounts.find((a) => a.id === accountId) ?? accounts[0])?.currency || currency,
                      language
                    )}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setDrafts([])}>
                {t('common.back')}
              </Button>
              <Button variant="primary" onClick={handleConfirm}>
                {t('accounts.import_confirm', { count: drafts.length })}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={handlePreview}>
              {t('accounts.import_preview')}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
};
