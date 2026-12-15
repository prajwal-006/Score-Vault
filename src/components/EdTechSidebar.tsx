import type { User } from 'firebase/auth';
import {
  BookMarked,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Gift,
  GraduationCap,
  HeartHandshake,
  HelpCircle,
  MessageSquarePlus,
  Settings,
  ShieldCheck,
  ShoppingBag,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { TAB_SPRING, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import {
  getActivePassScopes,
  type ActiveUserPass,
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
  activeUserPasses?: ActiveUserPass[];
  exams: Exam[];
  unreadNotificationsCount?: number;
  totalNotificationsCount?: number;
  isAdmin: boolean;
  walletBalanceInr: number;
  collapsed: boolean;
  mobileOpen: boolean;
  hideDesktopSidebar?: boolean;
  userTier?: 'guest' | 'free' | 'paid';
  hasDailyQuiz: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onNavigate: (route: AppRoute) => void;
  onSignIn?: () => void;
  onLaunchDailyQuiz: () => void;
  onOpenSearch?: () => void;
  onOpenPermissions?: () => void;
  onOpenFuelVault?: () => void;
  onOpenFaqDrawer?: () => void;
  onOpenFeedback?: () => void;
}

interface SidebarActionItem {
  id: string;
  label: string;
  englishOnly?: boolean;
  icon: typeof BookOpen;
  active?: boolean;
  metaText?: string;
  metaTone?: 'emerald' | 'muted';
  onClick: () => void;
}

/**
 * Clean, Intentional Left Slide-Bar (Desktop) + Slide-Over Drawer (Mobile/Tablet).
 * Strictly includes ONLY:
 * - Courses & Pricing
 * - My Unlocked Exams
 * - Mistake Vault
 * - Find Friends (NO Rivals, NO Attempt History)
 * - Calendar (upcoming schedules/updates/notifications — NO timers)
 * - FAQs
 * - Donate (simple preset amounts ₹100, ₹250, ₹500 or custom amount checkout)
 * - Profile & Settings
 */
export function EdTechSidebar({
  siteSettings,
  route,
  user = null,
  profile,
  userPasses,
  activeUserPasses = [],
  unreadNotificationsCount = 0,
  isAdmin,
  walletBalanceInr,
  collapsed,
  mobileOpen,
  hideDesktopSidebar = false,
  onToggleCollapse,
  onCloseMobile,
  onNavigate,
  onOpenFuelVault,
  onOpenFaqDrawer,
  onOpenFeedback,
}: EdTechSidebarProps) {
  const calendarEnabled = siteSettings.calendarEnabled !== false;
  const passesEnabled = siteSettings.passesEnabled !== false;
  const referralEnabled = siteSettings.referralEnabled !== false;
  const nowMs = Date.now();
  const liveDirectPassesCount = activeUserPasses.filter((p) => {
    if (p.status !== 'active' || !p.expiresAt) return false;
    const ms = typeof p.expiresAt === 'number' ? p.expiresAt : p.expiresAt.toMillis();
    return ms > nowMs;
  }).length;
  const legacyActive = getActivePassScopes(profile, userPasses).hasAnyActive;
  const activePassesBadge =
    liveDirectPassesCount > 0
      ? String(liveDirectPassesCount)
      : legacyActive
      ? '1'
      : undefined;

  const go = (target: AppRoute) => {
    onNavigate(target);
    onCloseMobile();
  };

  const buildMainItems = (isMobileDrawer: boolean): SidebarActionItem[] => {
    const list: SidebarActionItem[] = [];

    if (passesEnabled) {
      list.push({
        id: 'store',
        label: 'Courses & Pricing',
        icon: ShoppingBag,
        active: route.view === 'passes',
        onClick: () => go({ view: 'passes' }),
      });
    }

    if (user) {
      list.push(
        {
          id: 'purchased_courses',
          label: 'My Unlocked Exams',
          icon: GraduationCap,
          active: route.view === 'purchased_courses',
          metaText: activePassesBadge,
          metaTone: 'emerald',
          onClick: () => go({ view: 'purchased_courses' }),
        },
        {
          id: 'revision',
          label: 'Mistake Vault',
          icon: BookMarked,
          active: route.view === 'revision',
          onClick: () => go({ view: 'revision' }),
        },
        {
          id: 'friends',
          label: 'Find Friends',
          icon: Users,
          active: route.view === 'rivals',
          onClick: () => go({ view: 'rivals' }),
        }
      );
    }

    if (referralEnabled || walletBalanceInr > 0) {
      list.push({
        id: 'refer',
        label: 'Refer & Earn',
        icon: Gift,
        active: route.view === 'refer',
        metaText: walletBalanceInr > 0 ? `₹${walletBalanceInr}` : undefined,
        metaTone: 'emerald',
        onClick: () => go({ view: 'refer' }),
      });
    }

    if (calendarEnabled) {
      list.push({
        id: 'calendar',
        label: 'Calendar',
        icon: Calendar,
        active: route.view === 'planner',
        metaText: unreadNotificationsCount > 0 ? String(unreadNotificationsCount) : undefined,
        metaTone: 'emerald',
        onClick: () => go({ view: 'planner' }),
      });
    }

    if (isMobileDrawer && isAdmin) {
      list.push({
        id: 'admin',
        label: 'Admin Panel',
        icon: ShieldCheck,
        active: route.view === 'admin',
        onClick: () => go({ view: 'admin' }),
      });
    }

    return list;
  };

  const buildSupportItems = (): SidebarActionItem[] => {
    const list: SidebarActionItem[] = [];

    if (onOpenFaqDrawer) {
      list.push({
        id: 'faqs_drawer',
        label: 'FAQs',
        icon: HelpCircle,
        active: false,
        onClick: () => {
          onCloseMobile();
          onOpenFaqDrawer();
        },
      });
    }

    if (onOpenFeedback && siteSettings.showSidebarFeedbackButton !== false) {
      list.push({
        id: 'sidebar_feedback',
        label: 'Feedback',
        icon: MessageSquarePlus,
        active: false,
        onClick: () => {
          onCloseMobile();
          onOpenFeedback();
        },
      });
    }

    if (onOpenFuelVault) {
      list.push({
        id: 'donate',
        label: 'Back the Vault',
        icon: HeartHandshake,
        active: false,
        onClick: () => {
          onCloseMobile();
          onOpenFuelVault();
        },
      });
    }

    return list;
  };

  const accountItems: SidebarActionItem[] = !user
    ? [
        {
          id: 'settings',
          label: 'Settings',
          englishOnly: true,
          icon: Settings,
          active: route.view === 'settings',
          onClick: () => go({ view: 'settings' }),
        },
      ]
    : [
        {
          id: 'profile',
          label: 'Profile',
          icon: UserIcon,
          active: route.view === 'profile',
          onClick: () => go({ view: 'profile' }),
        },
        {
          id: 'settings',
          label: 'Settings',
          englishOnly: true,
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
    return (
      <motion.button
        key={item.id}
        type="button"
        whileHover={TACTILE_HOVER}
        whileTap={TACTILE_TAP}
        onClick={item.onClick}
        title={compact ? item.label : undefined}
        className={`relative ${
          isMobileDrawer ? 'h-11' : 'h-10'
        } flex items-center rounded-xl text-[13px] font-semibold transition-colors cursor-pointer group ${
          compact ? 'w-10 mx-auto justify-center px-0' : 'w-full justify-between px-3'
        } ${
          item.active
            ? 'text-[#0F172A] font-bold'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-950 dark:hover:text-white'
        }`}
      >
        {item.active && (
          <motion.span
            layoutId={isMobileDrawer ? 'mobile-sidebar-active' : 'desktop-sidebar-active'}
            transition={TAB_SPRING}
            className="absolute inset-0 rounded-xl bg-[#FACC15] shadow-xs"
          />
        )}

        <span className="relative z-10 inline-flex items-center gap-3 min-w-0">
          <Icon
            className={`w-[18px] h-[18px] shrink-0 ${
              item.active
                ? 'text-[#0F172A]'
                : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-[#FACC15]'
            }`}
          />
          {!compact && (
            <span
              className={`truncate whitespace-nowrap ${item.englishOnly ? 'notranslate' : ''}`}
              translate={item.englishOnly ? 'no' : undefined}
            >
              {item.label}
            </span>
          )}
        </span>

        {!compact && item.metaText && (
          <span
            className={`relative z-10 font-mono text-[11px] font-bold tabular-nums shrink-0 ${
              item.active
                ? 'text-[#0F172A]'
                : item.metaTone === 'emerald'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {item.metaText}
          </span>
        )}
      </motion.button>
    );
  };

  const renderSidebarBody = (compact: boolean, isMobileDrawer: boolean) => {
    const mainItems = buildMainItems(isMobileDrawer);
    const supportItems = buildSupportItems();

    return (
      <div
        className={`sv-scroll-pane flex-1 min-h-0 flex flex-col justify-between overflow-y-auto overscroll-contain px-3 py-4 gap-5 ${
          isMobileDrawer ? 'pb-safe' : ''
        }`}
      >
        <div className="space-y-5">
          {mainItems.length > 0 && (
            <div className="space-y-1">
              {!compact && (
                <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  Workspace
                </p>
              )}
              {mainItems.map((item) => renderActionButton(item, compact, isMobileDrawer))}
            </div>
          )}

          {supportItems.length > 0 && (
            <div className="space-y-1 pt-3 border-t border-slate-100 dark:border-slate-800/80">
              {!compact && (
                <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  Support
                </p>
              )}
              {supportItems.map((item) => renderActionButton(item, compact, isMobileDrawer))}
            </div>
          )}
        </div>

        <div className="space-y-1 pt-3 border-t border-slate-100 dark:border-slate-800/80">
          {!compact && (
            <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              Account
            </p>
          )}
          {accountItems.map((item) => renderActionButton(item, compact, isMobileDrawer))}
        </div>
      </div>
    );
  };

  return (
    <>
      {!hideDesktopSidebar && (
        <aside
          className={`hidden lg:flex flex-col shrink-0 h-full min-h-0 overflow-hidden bg-white/95 dark:bg-[#090C14]/95 backdrop-blur-sm border-r border-slate-200/80 dark:border-slate-800/80 transition-[width] duration-200 z-20 ${
            collapsed ? 'w-[70px]' : 'w-60'
          }`}
          aria-label="Account navigation"
        >
          {renderSidebarBody(collapsed, false)}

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
                  <span className="whitespace-nowrap">Collapse</span>
                </>
              )}
            </button>
          </div>
        </aside>
      )}

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px] transition-opacity duration-150"
          />
          <aside className="relative w-72 max-w-[84vw] bg-white dark:bg-[#090C14] h-[100dvh] overflow-hidden shadow-2xl flex flex-col z-10 transition-transform duration-150">
            <div className="px-4 h-14 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <span className="font-display text-base font-bold text-slate-950 dark:text-white">
                {siteSettings.siteTitle || 'SCORE VAULT'}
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
