import React from 'react';
import { AlertTriangle } from 'lucide-react';

/** Inline error, announced by screen readers. */
export const ErrorNote: React.FC<{ message: string; testId?: string }> = ({ message, testId }) => (
  <div
    role="alert"
    data-testid={testId}
    className="p-3 rounded-xl bg-danger-subtle/30 border border-danger/20 text-xs text-danger flex items-center gap-2"
  >
    <AlertTriangle className="w-4 h-4 shrink-0" />
    <span>{message}</span>
  </div>
);
