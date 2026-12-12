import {
  Bell,
  BookOpen,
  Brain,
  Menu,
  Ticket,
  TrendingUp,
} from 'lucide-react';
import {
  hasActivePass,
  type AppRoute,
  type SiteSettings,
  type UserProfile,
} from '../types/platform';

interface MobileBottomNavProps {
  siteSettings: SiteSettings;
  route: AppRoute;
  profile: UserProfile | null;
  isAdmin: boolean;
  unreadNotificationsCount: number;
  onNavigate: (route: AppRoute) => void;
  onOpenDrawer: () => void;
}

/**
 * Thumb-zone Bottom Navigation Bar for Phone & Tablet (< lg).
 * Keeps every primary section 1 tap away while leaving full access to
 * AI Doubt Solver, Revision Notebook, Refer & Earn, Admin,
 * Profile & Settings inside the slide-over drawer.
 */
export function MobileBottomNav({
  siteSettings,
  route,
  profile,
  isAdmin,
  unreadNotificationsCount,
  onNavigate,
  onOpenDrawer,
}: MobileBottomNavProps) {
  const hasCourseAccess = isAdmin || hasActivePass(profile);
  const passesEnabled = siteSettings.passesEnabled !== false;

  const isExamsActive =
    route.view === 'home' || route.view === 'exam' || route.view === 'analysis';
  const isRecallActive = route.view === 'active_recall';
  const isProgressActive = route.view === 'progress' || route.view === 'history';
  const isNotifActive = route.view === 'notifications';

  const items: Array<{
    id: string;
    label: string;
    icon: typeof BookOpen;
    active: boolean;
    badge?: string;
    onClick: () => void;
  }> = [
    {
      id: 'exams',
      label: 'Exams',
      icon: BookOpen,
      active: isExamsActive,
      onClick: () => onNavigate({ view: 'home' }),
    },
    {
      id: 'recall',
      label: 'Recall',
      icon: Brain,
      active: isRecallActive,
      onClick: () => onNavigate({ view: 'active_recall' }),
    },
    {
      id: 'progress',
      label: 'Progress',
      icon: TrendingUp,
      active: isProgressActive,
      onClick: () => onNavigate({ view: 'progress' }),
    },
  ];

  if (!hasCourseAccess && passesEnabled) {
    items.push({
      id: 'passes',
      label: 'Passes',
      icon: Ticket,
      active: route.view === 'passes',
      onClick: () => onNavigate({ view: 'passes' }),
    });
  } else {
    items.push({
      id: 'notifications',
      label: 'Alerts',
      icon: Bell,
      active: isNotifActive,
      badge:
        unreadNotificationsCount > 0
          ? unreadNotificationsCount > 9
            ? '9+'
            : String(unreadNotificationsCount)
          : undefined,
      onClick: () => onNavigate({ view: 'notifications' }),
    });
  }

  items.push({
    id: 'menu',
    label: 'All Tools',
    icon: Menu,
    active: false,
    onClick: onOpenDrawer,
  });

  const gridColsClass =
    items.length === 5
      ? 'grid-cols-5'
      : items.length === 4
      ? 'grid-cols-4'
      : 'grid-cols-3';

  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
    >
      <div className={`grid ${gridColsClass} h-14 max-w-2xl mx-auto px-1`}>
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors cursor-pointer ${
                item.active
                  ? 'text-[#0F172A] dark:text-[#FACC15]'
                  : 'text-slate-500 dark:text-slate-400 active:text-slate-900 dark:active:text-white'
              }`}
            >
              {item.active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-[2.5px] rounded-b-full bg-[#EAB308]"
                />
              )}
              <span className="relative inline-flex items-center justify-center">
                <Icon className="w-5 h-5" />
                {item.badge && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white font-mono text-[9px] font-extrabold tabular-nums flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className={`text-[10px] leading-none whitespace-nowrap ${item.active ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
