import React from 'react';
import { FolderOpen } from 'lucide-react';

interface ComingSoonStateProps {
  /** Short 1–3 word context label (e.g. "Banking Mocks", "PYQ Archive") */
  label?: string;
  /** Compact inline style for tight panels, cards, or tables */
  compact?: boolean;
  /** Optional custom className on the outer container */
  className?: string;
  /** Optional action button */
  action?: React.ReactNode;
}

/**
 * Calm empty-state card used when no published items match the current view.
 */
export function ComingSoonState({
  label,
  compact = false,
  className = '',
  action,
}: ComingSoonStateProps) {
  if (compact) {
    return (
      <div
        className={`rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-4 py-4 text-center ${className}`}
      >
        <div className="inline-flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
            <FolderOpen className="w-3.5 h-3.5" />
          </span>
          <div className="text-left min-w-0">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
              {label ? `No ${label} published yet` : 'No items published yet'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Items appear here automatically after publishing.
            </p>
          </div>
        </div>
        {action && <div className="mt-3">{action}</div>}
      </div>
    );
  }

  return (
    <div className={`sv-card p-7 sm:p-9 text-center space-y-2 ${className}`}>
      <div className="mx-auto w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center">
        <FolderOpen className="w-5 h-5" />
      </div>
      <h3 className="font-display text-base sm:text-lg font-extrabold tracking-tight text-[var(--sv-ink)]">
        {label ? `No ${label} published yet` : 'No items published yet'}
      </h3>
      <p className="text-xs sm:text-sm text-[var(--sv-ink-muted)] max-w-sm mx-auto">
        Published tests and study sets appear here automatically as soon as they are synced live.
      </p>
      {action && <div className="pt-2 flex justify-center">{action}</div>}
    </div>
  );
}
