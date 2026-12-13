import type { User } from 'firebase/auth';
import {
  BarChart3,
  BookMarked,
  BookOpen,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Timer,
  TrendingUp,
  User as UserIcon,
  Users,
  X,
  Zap,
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
 * Left Slide-Bar (Desktop) + Phone/Tablet Slide-Over Drawer.
 * Strictly follows the 3-Tier Visibility System:
 * - guest: Pricing (Pass Store) & Settings only (no Sign In duplicate, no personal dashboards).
 * - free : Dashboard/Progress, Focus Vault (basic), Friends/Connect, Attempt History, Pass Store, Profile & Settings.
 * - paid : Full workspace including Purchased Courses, Mistake/Revision Vault, and Focus & Calendar.
 */
export function EdTechSidebar({
  siteSettings,
  route,
  user = null,
  profile,
  userPasses,
  activeUserPasses = [],
  isAdmin,
  collapsed,
  mobileOpen,
  hideDesktopSidebar = false,
  userTier,
  onToggleCollapse,
  onCloseMobile,
  onNavigate,
  onOpenFuelVault,
}: EdTechSidebarProps) {
  const calendarEnabled = siteSettings.calendarEnabled !== false;
  const passesEnabled = siteSettings.passesEnabled !== false;
  const nowMs = Date.now();
  const liveDirectPassesCount = activeUserPasses.filter((p) => {
    if (p.status !== 'active' || !p.expiresAt) return false;
    const ms = typeof p.expiresAt === 'number' ? p.expiresAt : p.expiresAt.toMillis();
    return ms > nowMs;
  }).length;
  const legacyActive = getActivePassScopes(profile, userPasses).hasAnyActive;
  const resolvedTier: 'guest' | 'free' | 'paid' =
    userTier ??
    (!user ? 'guest' : isAdmin || liveDirectPassesCount > 0 || legacyActive ? 'paid' : 'free');
  const hasCourseAccess = resolvedTier === 'paid';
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

  const buildPrimaryItems = (): SidebarActionItem[] => {
    const list: SidebarActionItem[] = [];

    if (passesEnabled) {
      list.push({
        id: 'store',
        label: resolvedTier === 'paid' ? 'Explore More Passes' : 'Pricing & Passes',
        icon: ShoppingBag,
        active: route.view === 'passes',
        onClick: () => go({ view: 'passes' }),
      });
    }

    if (resolvedTier === 'paid') {
      list.push({
        id: 'purchased_courses',
        label: 'My Unlocked Exams',
        icon: GraduationCap,
        active: route.view === 'purchased_courses',
        metaText: activePassesBadge,
        metaTone: 'emerald',
        onClick: () => go({ view: 'purchased_courses' }),
      });
    }

    return list;
  };

  const buildStudyItems = (isMobileDrawer: boolean): SidebarActionItem[] => {
    // Level 1 (guest): Hide personal dashboards, Mistake Vault, Rivals/Duels, Focus Vault
    if (resolvedTier === 'guest') return [];

    const list: SidebarActionItem[] = [];

    if (!isMobileDrawer) {
      list.push({
        id: 'progress',
        label: 'Progress',
        icon: TrendingUp,
        active: route.view === 'progress',
        onClick: () => go({ view: 'progress' }),
      });
    }

    list.push(
      {
        id: 'focus',
        label: 'Focus Study Vault',
        icon: Timer,
        active: route.view === 'focus',
        onClick: () => go({ view: 'focus' }),
      },
      {
        id: 'rivals',
        label: resolvedTier === 'free' ? 'Friends & Connect' : 'Rivals & Friends',
        icon: Users,
        active: route.view === 'rivals',
        onClick: () => go({ view: 'rivals' }),
      }
    );

    // Level 3 (paid) ONLY: Full Mistake / Revision Vault drills & Focus Calendar workspace
    if (resolvedTier === 'paid') {
      list.push({
        id: 'revision',
        label: 'Mistake Vault',
        icon: BookMarked,
        active: route.view === 'revision',
        onClick: () => go({ view: 'revision' }),
      });
    }

    list.push({
      id: 'history',
      label: 'Attempt History',
      icon: BarChart3,
      active: route.view === 'history',
      onClick: () => go({ view: 'history' }),
    });

    if (hasCourseAccess && calendarEnabled) {
      list.push({
        id: 'planner',
        label: 'Focus & Calendar',
        icon: CalendarCheck,
        active: route.view === 'planner',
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

  const accountItems: SidebarActionItem[] =
    resolvedTier === 'guest'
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

  const renderFuelVaultCard = (compact: boolean) => {
    if (!user || !onOpenFuelVault) return null;
    if (compact) {
      return (
        <motion.button
          type="button"
          whileHover={TACTILE_HOVER}
          whileTap={TACTILE_TAP}
          onClick={() => {
            onCloseMobile();
            onOpenFuelVault();
          }}
          title="Fuel the Vault ⚡ · Unlock Patron Perks"
          aria-label="Fuel the Vault"
          className="w-10 h-10 mx-auto rounded-xl bg-[#4A7C59] text-white flex items-center justify-center shadow-xs hover:bg-[#3d674a] transition-colors cursor-pointer"
        >
          <Zap className="w-[18px] h-[18px] fill-current" />
        </motion.button>
      );
    }

    return (
      <motion.button
        type="button"
        whileHover={TACTILE_HOVER}
        whileTap={TACTILE_TAP}
        onClick={() => {
          onCloseMobile();
          onOpenFuelVault();
        }}
        className="w-full text-left rounded-2xl bg-[#0F172A] dark:bg-slate-900 border border-[#4A7C59]/45 p-3.5 text-white hover:border-[#4A7C59] transition-colors cursor-pointer group space-y-2 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-300">
            <Zap className="w-3.5 h-3.5 fill-current shrink-0" />
            <span>Vault Patron</span>
          </span>
          <span className="text-xs">⚡</span>
        </div>
        <p className="text-xs font-extrabold text-white leading-snug">
          Fuel the Vault ⚡
        </p>
        <p className="text-[11px] text-slate-300 leading-snug">
          Voluntary server support — unlock badges, Rainy Library &amp; themes.
        </p>
      </motion.button>
    );
  };

  const renderSidebarBody = (compact: boolean, isMobileDrawer: boolean) => {
    const primaryItems = buildPrimaryItems();
    const studyItems = buildStudyItems(isMobileDrawer);

    return (
      <div
        className={`flex-1 flex flex-col justify-between overflow-y-auto overscroll-contain px-3 py-4 gap-5 ${
          isMobileDrawer ? 'pb-safe' : ''
        }`}
      >
        <div className="space-y-5">
          {primaryItems.length > 0 && (
            <div className="space-y-1">
              {!compact && (
                <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  Passes
                </p>
              )}
              {primaryItems.map((item) => renderActionButton(item, compact, isMobileDrawer))}
            </div>
          )}

          {studyItems.length > 0 && (
            <div className="space-y-1">
              {!compact && (
                <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  Study
                </p>
              )}
              {studyItems.map((item) => renderActionButton(item, compact, isMobileDrawer))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          {renderFuelVaultCard(compact)}

          {accountItems.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
              {!compact && (
                <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  Account
                </p>
              )}
              {accountItems.map((item) => renderActionButton(item, compact, isMobileDrawer))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {!hideDesktopSidebar && (
        <aside
          className={`hidden lg:flex flex-col shrink-0 bg-white dark:bg-slate-950 border-r border-slate-200/80 dark:border-slate-800 sticky top-16 h-[calc(100vh-4rem)] transition-[width] duration-200 z-20 ${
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
