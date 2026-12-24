import type React from 'react';
import type { SiteSettings } from '../../types/platform';

export function ChartCard({
  title,
  empty,
  emptyText,
  actionLabel,
  onAction,
  children,
  className = '',
}: {
  title: string;
  empty?: boolean;
  emptyText?: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-3.5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{title}</h3>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
          >
            {actionLabel}
          </button>
        )}
      </div>
      {empty ? (
        <p className="h-44 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center">
          {emptyText || 'No data yet.'}
        </p>
      ) : (
        <div className="h-48 w-full">{children}</div>
      )}
    </div>
  );
}

export function countEnabledSiteFeatures(s: SiteSettings): { on: number; off: number; total: number } {
  const flags = [
    s.dailyQuizEnabled !== false,
    s.calendarEnabled !== false,
    s.leaderboardEnabled !== false,
    s.passesEnabled !== false,
    s.doubtSolverEnabled !== false,
    s.chatbotEnabled !== false,
    s.mistakeVaultEnabled !== false,
    s.friendsEnabled !== false,
    s.activeRecallEnabled !== false,
    s.dailySprintEnabled !== false,
    s.focusVaultEnabled !== false,
    s.donationsEnabled !== false,
    s.faqDrawerEnabled !== false,
    s.queryWidgetEnabled !== false,
    s.notificationsEnabled !== false,
    s.showSidebarFeedbackButton !== false,
    s.gamificationEnabled !== false,
    Boolean(s.pointsToCashEnabled),
    s.freeSampleEnabled !== false,
    s.razorpayEnabled !== false,
    Boolean(s.manualQrModeEnabled),
    !s.maintenanceMode,
  ];
  const on = flags.filter(Boolean).length;
  return { on, off: flags.length - on, total: flags.length };
}
