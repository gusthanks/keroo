import React from 'react';
import { Pencil } from 'lucide-react';
import { useTranslation } from '../../i18n';

/** The pencil that opens a record's edit dialog, announced as "Edit <name>". */
export const EditButton: React.FC<{ name: string; onClick: () => void }> = ({ name, onClick }) => {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={t('manage.edit', { name })}
      className="w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-lg text-text-secondary hover:text-text-primary hover:bg-surface-hover"
    >
      <Pencil className="w-4 h-4" aria-hidden="true" />
    </button>
  );
};
