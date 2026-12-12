import type { User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  BookMarked,
  BookOpen,
  Brain,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Flame,
  Gift,
  HelpCircle,
  LogIn,
  Settings,
  ShieldCheck,
  Ticket,
  TrendingUp,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  type AppRoute,
  type Exam,
  type PassPurchase,
  type SiteSettings,
  type UserProfile,
} from '../types/platform';

interface EdTechSidebarProps {
  siteSettings: SiteSettings;
  route: AppRoute;
  user?: User | null;
  profile: UserProfile | null;
  userPasses: PassPurchase[];
  exams: Exam[];
  unreadNotificationsCount?: number;
  totalNotificationsCount?: number;
  isAdmin: boolean;
  walletBalanceInr: number;
  collapsed: boolean;
  mobileOpen: boolean;
  hideDesktopSidebar?: boolean;
  hasDailyQuiz: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onNavigate: (route: AppRoute) => void;
  onSignIn?: () => void;
  onLaunchDailyQuiz: () => void;
  onOpenFormulaSheet: () => void;
  onOpenSearch?: () => void;
  onOpenPermissions?: () => void;
}

interface SidebarActionItem {
  id: string;
  label: string;
  icon: typeof BookOpen;
  active?: boolean;
  metaText?: string;
  metaTone?: 'emerald' | 'alert' | 'muted';
  onClick: () => void;
}

/**
 * Symmetrical Left Sidebar (Desktop) + Complete All-Features Slide-Over Drawer (Phone & Tablet).
 * - Desktop keeps zero duplication with the top header (Study & Tools + Account, Settings last).
 * - Phone & Tablet drawer includes ALL primary navigation links (Exams, AI Doubt Solver,
 *   Revision Notebook, Analytics, Passes, Admin) + Study & Tools + Account so zero features are skipped.
 */
export function EdTechSidebar({
  siteSettings,
  route,
  user = null,
  unreadNotificationsCount = 0,
  totalNotificationsCount = 0,
  isAdmin,
  walletBalanceInr,
  collapsed,
  mobileOpen,
  hideDesktopSidebar = false,
  hasDailyQuiz,
  onToggleCollapse,
  onCloseMobile,
  onNavigate,
  onSignIn,
  onLaunchDailyQuiz,
}: EdTechSidebarProps) {
  const referralEnabled = siteSettings.referralEnabled !== false;
  const calendarEnabled = siteSettings.calendarEnabled !== false;
  const passesEnabled = siteSettings.passesEnabled !== false;

  const go = (target: AppRoute) => {
    onNavigate(target);
    onCloseMobile();
  };

  const notifBadgeText =
    unreadNotificationsCount > 0
      ? unreadNotificationsCount > 9
        ? '9+'
        : String(unreadNotificationsCount)
      : totalNotificationsCount > 0
      ? String(totalNotificationsCount)
      : undefined;

  // Phone & Tablet ONLY: Primary pages that live in the desktop top navbar
  const mobilePrimaryItems: SidebarActionItem[] = [
    {
      id: 'home',
      label: 'Exams',
      icon: BookOpen,
      active: route.view === 'home' || route.view === 'exam' || route.view === 'analysis',
      onClick: () => go({ view: 'home' }),
    },
    {
      id: 'active_recall',
      label: 'Active Recall',
      icon: Brain,
      active: route.view === 'active_recall',
      onClick: () => go({ view: 'active_recall' }),
    },
    {
      id: 'progress',
      label: 'Progress Graphs',
      icon: TrendingUp,
      active: route.view === 'progress',
      onClick: () => go({ view: 'progress' }),
    },
  ];
  mobilePrimaryItems.push({
    id: 'revision',
    label: 'Revision Notebook',
    icon: BookMarked,
    active: route.view === 'revision',
    onClick: () => go({ view: 'revision' }),
  });
  mobilePrimaryItems.push({
    id: 'history',
    label: 'Attempt History',
    icon: BarChart3,
    active: route.view === 'history',
    onClick: () => go({ view: 'history' }),
  });
  if (passesEnabled) {
    mobilePrimaryItems.push({
      id: 'passes',
      label: 'Passes',
      icon: Ticket,
      active: route.view === 'passes',
      onClick: () => go({ view: 'passes' }),
    });
  }
  if (isAdmin) {
    mobilePrimaryItems.push({
      id: 'admin',
      label: 'Admin Panel',
      icon: ShieldCheck,
      active: route.view === 'admin',
      onClick: () => go({ view: 'admin' }),
    });
  }

  // Top zone: Study & daily tools in neat symmetrical order
  const studyItems: SidebarActionItem[] = [];
  if (hasDailyQuiz) {
    studyItems.push({
      id: 'daily',
      label: 'Daily Quiz',
      icon: Flame,
      onClick: () => {
        onCloseMobile();
        onLaunchDailyQuiz();
      },
    });
  }
  if (calendarEnabled) {
    studyItems.push({
      id: 'planner',
      label: 'Test Calendar',
      icon: CalendarCheck,
      active: route.view === 'planner',
      onClick: () => go({ view: 'planner' }),
    });
  }
  studyItems.push({
    id: 'notifications',
    label: 'Notifications',
    icon: Bell,
    active: route.view === 'notifications',
    metaText: notifBadgeText,
    metaTone: unreadNotificationsCount > 0 ? 'alert' : 'muted',
    onClick: () => go({ view: 'notifications' }),
  });
  if (referralEnabled) {
    studyItems.push({
      id: 'refer',
      label: 'Refer & Earn',
      icon: Gift,
      active: route.view === 'refer',
      metaText: walletBalanceInr > 0 ? `₹${walletBalanceInr}` : undefined,
      metaTone: 'emerald',
      onClick: () => go({ view: 'refer' }),
    });
  }
  studyItems.push({
    id: 'faq',
    label: 'FAQ',
    icon: HelpCircle,
    active: route.view === 'faq',
    onClick: () => go({ view: 'faq' }),
  });

  // Bottom zone: Account & preferences — Settings is strictly last
  const accountItems: SidebarActionItem[] = [
    ...(!user && onSignIn
      ? [
          {
            id: 'signin',
            label: 'Sign In / Join',
            icon: LogIn,
            active: false,
            onClick: () => {
              onCloseMobile();
              onSignIn();
            },
          },
        ]
      : []),
    {
      id: 'profile',
      label: 'My Profile',
      icon: UserIcon,
      active: route.view === 'profile',
      onClick: () => go({ view: 'profile' }),
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      active: route.view === 'settings',
      onClick: () => go({ view: 'settings' }),
    },
  ];

  const renderActionButton = (
    item: SidebarActionItem,
    compact: boolean,
    isMobileDrawer: boolean
  ) => {
    const Icon = item.icon;
    const isUnreadAlert = item.metaTone === 'alert';
    return (
      <button
        key={item.id}
        type="button"
        onClick={item.onClick}
        title={compact ? item.label : undefined}
        className={`relative ${
          isMobileDrawer ? 'h-11' : 'h-10'
        } flex items-center rounded-xl text-[13px] font-semibold transition-colors cursor-pointer group ${
          compact ? 'w-10 mx-auto justify-center px-0' : 'w-full justify-between px-3'
        } ${
          item.active
            ? 'bg-[#FACC15] text-[#0F172A] font-bold shadow-xs'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-950 dark:hover:text-white'
        }`}
      >
        <span className="inline-flex items-center gap-3 min-w-0">
          <Icon
            className={`w-[18px] h-[18px] shrink-0 ${
              item.active
                ? 'text-[#0F172A]'
                : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-[#FACC15]'
            }`}
          />
          {!compact && <span className="truncate whitespace-nowrap">{item.label}</span>}
        </span>

        {compact && isUnreadAlert && item.metaText && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white font-mono text-[9px] font-extrabold tabular-nums flex items-center justify-center">
            {item.metaText}
          </span>
        )}

        {!compact && item.metaText && (
          <span
            className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${
              item.active
                ? 'text-[#0F172A]'
                : isUnreadAlert
                ? 'text-red-600 dark:text-red-400'
                : item.metaTone === 'emerald'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {item.metaText}
          </span>
        )}
      </button>
    );
  };

  const renderSidebarBody = (compact: boolean, isMobileDrawer: boolean) => (
    <div
      className={`flex-1 flex flex-col justify-between overflow-y-auto overscroll-contain px-3 py-4 gap-5 ${
        isMobileDrawer ? 'pb-safe' : ''
      }`}
    >
      <div className="space-y-4">
        {/* Phone & Tablet Primary Navigation Group (replaces desktop top nav links cleanly) */}
        {isMobileDrawer && (
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              Navigate
            </p>
            {mobilePrimaryItems.map((item) => renderActionButton(item, false, true))}
          </div>
        )}

        {/* Study & Tools Group */}
        <div
          className={`space-y-1 ${
            isMobileDrawer ? 'pt-3 border-t border-slate-100 dark:border-slate-800/80' : ''
          }`}
        >
          {!compact && (
            <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              Study &amp; Tools
            </p>
          )}
          {studyItems.map((item) => renderActionButton(item, compact, isMobileDrawer))}
        </div>
      </div>

      {/* Lower group: Account — Settings always last */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
        {!compact && (
          <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
            Account
          </p>
        )}
        {accountItems.map((item) => renderActionButton(item, compact, isMobileDrawer))}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Left Sidebar (hidden on Admin view where Admin has its own desktop sidebar) */}
      {!hideDesktopSidebar && (
        <aside
          className={`hidden lg:flex flex-col shrink-0 bg-white dark:bg-slate-950 border-r border-slate-200/80 dark:border-slate-800 sticky top-16 h-[calc(100vh-4rem)] transition-[width] duration-200 z-20 ${
            collapsed ? 'w-[70px]' : 'w-60'
          }`}
          aria-label="Account navigation"
        >
          {renderSidebarBody(collapsed, false)}

          {/* Symmetrical Collapse Toggle */}
          <div className="px-3 py-2.5 border-t border-slate-100 dark:border-slate-800/80 shrink-0">
            <button
              type="button"
              onClick={onToggleCollapse}
              className={`h-9 flex items-center justify-center gap-2 rounded-xl text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer ${
                collapsed ? 'w-10 mx-auto px-0' : 'w-full px-3'
              }`}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <>
                  <ChevronLeft className="w-4 h-4" />
                  <span className="whitespace-nowrap">Collapse Menu</span>
                </>
              )}
            </button>
          </div>
        </aside>
      )}

      {/* Phone & Tablet Complete Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px] transition-opacity duration-150"
          />
          <aside className="relative w-72 max-w-[84vw] bg-white dark:bg-slate-950 h-full shadow-2xl flex flex-col z-10 transition-transform duration-150">
            <div className="px-4 h-14 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <span className="font-display text-base font-bold text-slate-950 dark:text-white">
                {siteSettings.siteTitle || 'Score Vault'}
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close menu"
                className="h-10 w-10 inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarBody(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
