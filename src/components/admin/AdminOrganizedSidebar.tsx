import { useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FileText,
  Gamepad2,
  Home,
  KeyRound,
  LayoutGrid,
  MoreHorizontal,
  RefreshCw,
  Settings,
  Shield,
  ShieldAlert,
  Users,
} from 'lucide-react';

export type SidebarNavTarget =
  | 'overview'
  | 'exams_sheets'
  | 'exams_tree'
  | 'exams_free'
  | 'memory_games'
  | 'hub_buttons'
  | 'students_list'
  | 'sheet_access'
  | 'points_rate'
  | 'locations'
  | 'plans'
  | 'coupons'
  | 'referrals'
  | 'payments_orders'
  | 'payments_qr'
  | 'alerts_banners'
  | 'alerts_push'
  | 'alerts_queries'
  | 'alerts_faqs'
  | 'alerts_reviews'
  | 'analysis_overview'
  | 'analysis_revenue'
  | 'analysis_students'
  | 'analysis_tests'
  | 'analysis_offers'
  | 'analysis_features'
  | 'analysis_errors'
  | 'sync_status'
  | 'google_files'
  | 'switches'
  | 'settings_general'
  | 'settings_appearance'
  | 'settings_contact'
  | 'team_simple'
  | 'team_tree'
  | 'errors'
  | 'env_vars'
  | 'policies'
  | 'handbook';

export interface AdminOrganizedSidebarProps {
  activeTarget: SidebarNavTarget;
  onSelect: (target: SidebarNavTarget) => void;
  modulesMap?: Record<string, string>;
  withOwnerAuth?: (url: string) => string;
  counts: {
    exams: number;
    students: number;
    payments: number;
    plans: number;
    openErrors: number;
    queries?: number;
    banners: number;
  };
}

const GROUP_MATCHERS: Record<string, ReadonlyArray<SidebarNavTarget>> = {
  exams_sheets: ['exams_sheets', 'exams_tree', 'exams_free'],
  sync_status: ['sync_status', 'google_files', 'sheet_access'],
  students_list: ['students_list', 'locations'],
  payments_orders: ['payments_orders', 'payments_qr', 'plans', 'coupons', 'referrals', 'points_rate'],
  analysis_overview: [
    'analysis_overview',
    'analysis_tests',
    'analysis_students',
    'analysis_revenue',
    'analysis_offers',
    'analysis_features',
    'analysis_errors',
  ],
  switches: ['switches', 'settings_general', 'settings_appearance', 'settings_contact'],
};

const MORE_TARGETS: ReadonlyArray<SidebarNavTarget> = [
  'errors',
  'team_simple',
  'team_tree',
  'alerts_banners',
  'alerts_push',
  'alerts_queries',
  'alerts_faqs',
  'alerts_reviews',
  'memory_games',
  'hub_buttons',
  'policies',
  'env_vars',
  'handbook',
];

export function AdminOrganizedSidebar({
  activeTarget,
  onSelect,
  counts,
}: AdminOrganizedSidebarProps) {
  const [moreOpen, setMoreOpen] = useState(() => MORE_TARGETS.includes(activeTarget));

  const primaryItems: Array<{
    id: SidebarNavTarget;
    label: string;
    icon: typeof BookOpen;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Home', icon: Home },
    { id: 'exams_sheets', label: 'Exams', icon: BookOpen, badge: counts.exams },
    { id: 'sync_status', label: 'Sync & Links', icon: RefreshCw },
    { id: 'students_list', label: 'Students', icon: Users, badge: counts.students },
    { id: 'payments_orders', label: 'Payments', icon: CreditCard, badge: counts.payments },
    { id: 'analysis_overview', label: 'Reports', icon: BarChart3 },
    { id: 'switches', label: 'Settings', icon: Settings },
  ];

  const moreItems: Array<{
    id: SidebarNavTarget;
    label: string;
    icon: typeof BookOpen;
    badge?: number;
    danger?: boolean;
  }> = [
    {
      id: 'errors',
      label: 'Error Flags',
      icon: ShieldAlert,
      badge: counts.openErrors > 0 ? counts.openErrors : undefined,
      danger: true,
    },
    { id: 'team_simple', label: 'Team & Roles', icon: Shield },
    { id: 'alerts_banners', label: 'Alerts', icon: Bell, badge: counts.banners || undefined },
    { id: 'memory_games', label: 'Memory Games', icon: Gamepad2 },
    { id: 'hub_buttons', label: 'Home Buttons', icon: LayoutGrid },
    { id: 'policies', label: 'Policies', icon: FileText },
    { id: 'env_vars', label: 'API Keys', icon: KeyRound },
  ];

  const isPrimaryActive = (id: SidebarNavTarget) => {
    if (activeTarget === id) return true;
    const group = GROUP_MATCHERS[id];
    return Boolean(group && group.includes(activeTarget));
  };

  const isMoreItemActive = (id: SidebarNavTarget) => {
    if (activeTarget === id) return true;
    if (id === 'team_simple' && activeTarget === 'team_tree') return true;
    if (id === 'alerts_banners' && activeTarget.startsWith('alerts_')) return true;
    return false;
  };

  return (
    <nav
      aria-label="Admin menu"
      className="flex flex-col h-full min-h-0 overflow-y-auto sv-scroll-pane px-2.5 py-3 space-y-1 text-slate-700 dark:text-slate-200 select-none"
    >
      {/* Clean Flat Primary Buttons */}
      {primaryItems.map((item) => {
        const Icon = item.icon;
        const active = isPrimaryActive(item.id);
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={`w-full flex items-center justify-between gap-2.5 h-10 px-3 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer ${
              active
                ? 'bg-slate-900 text-white dark:bg-[#FACC15] dark:text-[#0F172A]'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span
                className={`text-[11px] tabular-nums shrink-0 ${
                  active ? 'opacity-80' : 'text-slate-400'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}

      <div className="h-px bg-slate-200/80 dark:bg-slate-800 my-2 mx-1" />

      {/* Single Collapsed More Menu */}
      <button
        type="button"
        onClick={() => setMoreOpen((v) => !v)}
        aria-expanded={moreOpen}
        className="w-full flex items-center justify-between gap-2 h-9 px-3 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <MoreHorizontal className="w-4 h-4 shrink-0" />
          <span>More</span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {!moreOpen && counts.openErrors > 0 && (
            <span className="text-[11px] font-bold tabular-nums text-rose-600 dark:text-rose-400" aria-label={`${counts.openErrors} open errors`}>
              {counts.openErrors}
            </span>
          )}
          {moreOpen ? (
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          )}
        </span>
      </button>

      {moreOpen && (
        <div className="space-y-0.5 pl-2">
          {moreItems.map((item) => {
            const Icon = item.icon;
            const active = isMoreItemActive(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`w-full flex items-center justify-between gap-2 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white font-semibold dark:bg-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`text-[11px] tabular-nums shrink-0 ${
                      active
                        ? 'opacity-80'
                        : item.danger
                        ? 'text-rose-600 dark:text-rose-400 font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </nav>
  );
}
