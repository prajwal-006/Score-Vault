import {
  ArrowUpRight,
  BookOpen,
  CreditCard,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  Users,
} from 'lucide-react';
import { GOOGLE_ADMIN_MODULES } from '../../lib/googleAdminModules';
import { buildExactProductFileUrl } from '../../lib/googleProductLinks';

export type CleanHomeActionId =
  | 'exams'
  | 'sync_status'
  | 'students'
  | 'payments'
  | 'points_rate'
  | 'switches'
  | 'errors'
  | 'plans'
  | 'sheet_access'
  | 'manual_qr'
  | 'notifications'
  | 'memory_games'
  | 'hub_buttons'
  | 'team'
  | 'locations'
  | 'analytics'
  | 'settings'
  | 'env_vars'
  | 'policies'
  | 'handbook'
  | 'google_files';

interface AdminCleanHomeProps {
  counts: {
    exams: number;
    tests: number;
    students: number;
    orders: number;
    revenueInr: number;
    openErrors: number;
    plans: number;
    featuresEnabled: number;
    featuresTotal: number;
    pointsPerUnit: number;
    rupeesPerUnit: number;
    pointsEnabled: boolean;
  };
  modulesMap: Record<string, string>;
  withOwnerAuth: (url: string) => string;
  isOwnerLevel: boolean;
  wsConnected: boolean;
  wsEmail: string | null;
  syncing: boolean;
  settingUp: boolean;
  onAction: (id: CleanHomeActionId) => void;
  onConnectGoogle: () => void;
  onSetupGoogle: () => void;
  onSyncNow: () => void;
}

export function AdminCleanHome({
  counts,
  modulesMap,
  withOwnerAuth,
  isOwnerLevel,
  syncing,
  settingUp,
  onAction,
  onSetupGoogle,
}: AdminCleanHomeProps) {
  const formatInr = (n: number) =>
    `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

  const primaryButtons: Array<{
    id: CleanHomeActionId;
    label: string;
    value: string;
    icon: typeof BookOpen;
  }> = [
    {
      id: 'exams',
      label: 'Exams',
      value: `${counts.exams}`,
      icon: BookOpen,
    },
    {
      id: 'students',
      label: 'Students',
      value: counts.students.toLocaleString('en-IN'),
      icon: Users,
    },
    {
      id: 'payments',
      label: 'Payments',
      value: `${counts.orders}`,
      icon: CreditCard,
    },
    {
      id: 'sync_status',
      label: 'Sync',
      value: syncing ? 'Syncing' : 'Status',
      icon: RefreshCw,
    },
  ];

  const folderModules = GOOGLE_ADMIN_MODULES.filter((m) => m.product === 'folder');

  return (
    <div className="max-w-4xl space-y-8 pt-1">
      {/* 4 Quiet Numbers */}
      <section
        aria-label="Summary"
        className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 pb-6"
      >
        <div className="pr-4 py-2 sm:py-0 sm:pl-0 sm:pr-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Students</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white">
            {counts.students.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="pl-4 py-2 sm:py-0 sm:px-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tests</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white">
            {counts.tests.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="pr-4 pt-4 sm:py-0 sm:px-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Revenue</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-white">
            {formatInr(counts.revenueInr)}
          </p>
        </div>

        <div className="pl-4 pt-4 sm:py-0 sm:pl-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Errors</p>
          <p
            className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${
              counts.openErrors > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {counts.openErrors}
          </p>
        </div>
      </section>

      {/* Only 4 Main Buttons */}
      <section aria-label="Quick actions" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {primaryButtons.map((btn) => {
          const Icon = btn.icon;
          return (
            <button
              key={btn.id}
              type="button"
              onClick={() => onAction(btn.id)}
              className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-800/60 cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-4.5 h-4.5 text-slate-600 dark:text-slate-300 shrink-0" />
                <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {btn.label}
                </span>
              </span>
              <span className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                  {btn.value}
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-colors" />
              </span>
            </button>
          );
        })}
      </section>

      {/* Direct Folder Links (1 Button = 1 Folder) */}
      <section aria-label="Folders" className="flex flex-wrap items-center gap-2.5 pt-2">
        {folderModules.map((mod) => {
          const href = buildExactProductFileUrl(mod.product, modulesMap[mod.key]?.trim() || '') ||
            (modulesMap[mod.key]?.trim() ? withOwnerAuth(modulesMap[mod.key].trim()) : '');
          if (href) {
            return (
              <a
                key={mod.key}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                {mod.label}
                <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
              </a>
            );
          }
          if (!isOwnerLevel) return null;
          return (
            <button
              key={mod.key}
              type="button"
              disabled={settingUp}
              onClick={onSetupGoogle}
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-emerald-400 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              Create {mod.label}
            </button>
          );
        })}
        <span className="text-xs text-slate-400 dark:text-slate-500 ml-1">
          All tools are in the left sidebar.
        </span>
      </section>
    </div>
  );
}
