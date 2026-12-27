import React from 'react';
import { Badge } from '../common/Badge';

export interface OptionButtonProps {
  isSelected: boolean;
  /** Text of the badge shown on the selected option. */
  selectedLabel: string;
  onClick: () => void;
  children: React.ReactNode;
  'data-testid'?: string;
}

/** One choice in a group where a single option is active (language, currency, theme). */
export const OptionButton: React.FC<OptionButtonProps> = ({
  isSelected,
  selectedLabel,
  onClick,
  children,
  ...rest
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-medium transition-all ${
      isSelected
        ? 'border-brand bg-brand-subtle text-brand-text font-semibold shadow-xs'
        : 'border-border-subtle hover:border-border-strong text-text-primary'
    }`}
    {...rest}
  >
    {children}
    {isSelected && (
      <Badge variant="brand" size="sm">
        {selectedLabel}
      </Badge>
    )}
  </button>
);
