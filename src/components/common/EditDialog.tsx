import React, { useState } from 'react';
import { Modal } from './Modal';
import { Input } from './Input';
import { Button } from './Button';
import { useTranslation } from '../../i18n';

export interface EditField {
  key: string;
  label: string;
  value: string;
  type?: 'text' | 'money' | 'date' | 'day';
  optional?: boolean;
}

export interface EditDialogProps {
  title: string;
  fields: EditField[];
  onClose: () => void;
  /** Return a message to keep the dialog open and show it. */
  onSave: (values: Record<string, string>) => Promise<string | void>;
  onDelete?: () => Promise<void>;
  deleteHint?: string;
}

/** Small form for renaming, correcting or removing a record. Mount it only while editing. */
export const EditDialog: React.FC<EditDialogProps> = ({ title, fields, onClose, onSave, onDelete, deleteHint }) => {
  const { t } = useTranslation();
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = await onSave(values);
    if (message) setError(message);
    else onClose();
  };

  return (
    <Modal isOpen onClose={onClose} title={title} maxWidth="sm">
      <form onSubmit={submit} className="space-y-4">
        {fields.map((f) => (
          <Input
            key={f.key}
            label={f.label}
            type={f.type === 'date' ? 'date' : 'text'}
            inputMode={f.type === 'money' ? 'decimal' : f.type === 'day' ? 'numeric' : undefined}
            value={values[f.key]}
            onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            required={!f.optional}
          />
        ))}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {armed && deleteHint && <p className="text-xs text-text-secondary">{deleteHint}</p>}
        <div className="flex items-center justify-between gap-2 pt-1">
          {onDelete ? (
            <Button
              variant={armed ? 'danger' : 'ghost'}
              onClick={async () => {
                if (!armed) return setArmed(true);
                await onDelete();
                onClose();
              }}
            >
              {armed ? t('manage.confirm_delete') : t('manage.delete')}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit">{t('manage.save')}</Button>
        </div>
      </form>
    </Modal>
  );
};

/** Plain decimal text for a money field ("1234,56" / "1234.56"). */
export const centsToText = (cents: number, locale: string): string =>
  `${Math.trunc(cents / 100)}${locale === 'pt-BR' ? ',' : '.'}${String(Math.abs(cents % 100)).padStart(2, '0')}`;
