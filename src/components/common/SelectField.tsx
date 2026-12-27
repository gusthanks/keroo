import React, { useId } from 'react';

export interface SelectFieldProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
}

/** A labelled dropdown, the companion of `Input`. Pass the `<option>` elements as children. */
export const SelectField: React.FC<SelectFieldProps> = ({ label, children, ...rest }) => {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-text-primary">
        {label}
      </label>
      {/* text-base below 640px keeps iOS Safari from zooming into the field. */}
      <select
        id={id}
        className="w-full bg-surface-card border border-border-subtle rounded-xl px-3 py-2 text-base sm:text-sm text-text-primary outline-none focus:border-brand"
        {...rest}
      >
        {children}
      </select>
    </div>
  );
};
