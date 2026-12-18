import type { User } from 'firebase/auth';
import {
  BookMarked,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Gift,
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
  onOpenMobile?: () => void;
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
 * Constant Left Navigation Rail rendered identically across Phone, Tablet, Laptop & Desktop.
 * On narrow screens (< md), it sits as a sleek compact icon rail (52px) that expands into an overlay
 * drawer on tap, preserving the exact same shell silhouette without switching to bottom tabs.
 *
 * Strict 3-tier item visibility:
 * - guest : Courses & Pricing, FAQs, Settings
 * - free  : Courses & Pricing, Calendar, Feedback, FAQs, Profile, Settings
 * - paid  : Full set (plus Admin Panel for admins inside expanded drawer)
 */
export function EdTechSidebar({
  siteSettings,
  route,
  user = null,
  unreadNotificationsCount = 0,
  isAdmin,
  walletBalanceInr,
  collapsed,
  mobileOpen,
  hideDesktopSidebar = false,
  userTier,
  onToggleCollapse,
  onOpenMobile,
  onCloseMobile,
  onNavigate,
  onOpenFuelVault,
  onOpenFaqDrawer,
  onOpenFeedback,
}: EdTechSidebarProps) {
  const effectiveTier: 'guest' | 'free' | 'paid' =
    isAdmin ? 'paid' : userTier || (user ? 'free' : 'guest');
  const isGuest = effectiveTier === 'guest';
  const isPaidOrAdmin = effectiveTier === 'paid' || isAdmin;

  const calendarEnabled = siteSettings.calendarEnabled !== false;
  const passesEnabled = siteSettings.passesEnabled !== false;
  const mistakeVaultEnabled = siteSettings.mistakeVaultEnabled !== false;
  const friendsEnabled = siteSettings.friendsEnabled !== false;
  const referralEnabled = siteSettings.referralEnabled !== false;
  const faqDrawerEnabled = siteSettings.faqDrawerEnabled !== false;
  const donationsEnabled = siteSettings.donationsEnabled !== false;
  const publicFeedEnabled = Boolean(onOpenFeedback && siteSettings.showSidebarFeedbackButton !== false);

  const go = (target: AppRoute) => {
    onNavigate(target);
    onCloseMobile();
  };

  const studyItems: SidebarActionItem[] = [];
  if (passesEnabled) {
    studyItems.push({
      id: 'store',
      label: 'Courses & Pricing',
      icon: ShoppingBag,
      active: route.view === 'passes',
      onClick: () => go({ view: 'passes' }),
    });
  }
  if (isPaidOrAdmin && user && mistakeVaultEnabled) {
    studyItems.push({
      id: 'revision',
      label: 'Mistake Vault',
      icon: BookMarked,
      active: route.view === 'revision',
      onClick: () => go({ view: 'revision' }),
    });
  }
  if (!isGuest && calendarEnabled) {
    studyItems.push({
      id: 'calendar',
      label: 'Calendar',
      icon: Calendar,
      active: route.view === 'planner',
      metaText: unreadNotificationsCount > 0 ? String(unreadNotificationsCount) : undefined,
      metaTone: 'emerald',
      onClick: () => go({ view: 'planner' }),
    });
  }
  if (isPaidOrAdmin && user && friendsEnabled) {
    studyItems.push({
      id: 'friends',
      label: 'Find Friends',
      icon: Users,
      active: route.view === 'rivals',
      onClick: () => go({ view: 'rivals' }),
    });
  }

  const communityItems: SidebarActionItem[] = [];
  if (isPaidOrAdmin && referralEnabled) {
    communityItems.push({
      id: 'refer',
      label: 'Refer & Earn',
      icon: Gift,
      active: route.view === 'refer',
      metaText: walletBalanceInr > 0 ? `₹${walletBalanceInr}` : undefined,
      metaTone: 'emerald',
      onClick: () => go({ view: 'refer' }),
    });
  }
  if (!isGuest && publicFeedEnabled) {
    communityItems.push({
      id: 'sidebar_feedback',
      label: 'Feedback',
      icon: MessageSquarePlus,
      active: route.view === 'feedback',
      onClick: () => go({ view: 'feedback' }),
    });
  }

  const supportItems: SidebarActionItem[] = [];
  if (onOpenFaqDrawer && faqDrawerEnabled) {
    supportItems.push({
      id: 'faqs_drawer',
      label: 'FAQs',
      icon: HelpCircle,
      active: route.view === 'faq',
      onClick: () => {
        onCloseMobile();
        onOpenFaqDrawer();
      },
    });
  }
  if (isPaidOrAdmin && onOpenFuelVault && donationsEnabled) {
    supportItems.push({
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

  const buildAccountItems = (isOverlayDrawer: boolean): SidebarActionItem[] => {
    const list: SidebarActionItem[] = [];
    if (isOverlayDrawer && isAdmin) {
      list.push({
        id: 'admin',
        label: 'Admin Panel',
        icon: ShieldCheck,
        active: route.view === 'admin',
        onClick: () => go({ view: 'admin' }),
      });
    }
    if (!isGuest && user) {
      list.push({
        id: 'profile',
        label: 'Profile',
        icon: UserIcon,
        active: route.view === 'profile',
        onClick: () => go({ view: 'profile' }),
      });
    }
    list.push({
      id: 'settings',
      label: 'Settings',
      englishOnly: true,
      icon: Settings,
      active: route.view === 'settings',
      onClick: () => go({ view: 'settings' }),
    });
    return list;
  };

  const renderActionButton = (
    item: SidebarActionItem,
    compact: boolean,
    isOverlayDrawer: boolean,
    compactBelowMd = false
  ) => {
    const Icon = item.icon;
    const hideLabelClass = compact
      ? 'hidden'
      : compactBelowMd
      ? 'hidden md:inline'
      : 'inline';
    const buttonSizingClass = compact
      ? 'w-9 sm:w-10 mx-auto justify-center px-0'
      : compactBelowMd
      ? 'w-9 mx-auto justify-center px-0 md:w-full md:mx-0 md:justify-between md:px-3'
      : 'w-full justify-between px-3';

    return (
      <motion.button
        key={item.id}
        type="button"
        whileHover={TACTILE_HOVER}
        whileTap={TACTILE_TAP}
        onClick={item.onClick}
        title={compact || compactBelowMd ? item.label : undefined}
        aria-label={item.label}
        className={`relative ${
          isOverlayDrawer ? 'h-10' : 'h-9'
        } flex items-center rounded-xl text-[13px] font-semibold transition-colors cursor-pointer group ${buttonSizingClass} ${
          item.active
            ? 'text-[#0F172A] font-bold'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-950 dark:hover:text-white'
        }`}
      >
        {item.active && (
          <motion.span
            layoutId={isOverlayDrawer ? 'overlay-sidebar-active' : 'rail-sidebar-active'}
            transition={TAB_SPRING}
            className="absolute inset-0 rounded-xl bg-[#FACC15] shadow-xs"
          />
        )}

        <span className="relative z-10 inline-flex items-center gap-3 min-w-0">
          <Icon
            className={`w-[17px] h-[17px] shrink-0 ${
              item.active
                ? 'text-[#0F172A]'
                : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-[#FACC15]'
            }`}
          />
          <span
            className={`${hideLabelClass} truncate whitespace-nowrap ${
              item.englishOnly ? 'notranslate' : ''
            }`}
            translate={item.englishOnly ? 'no' : undefined}
          >
            {item.label}
          </span>
        </span>

        {!compact && item.metaText && (
          <span
            className={`${
              compactBelowMd ? 'hidden md:inline' : 'inline'
            } relative z-10 font-mono text-[11px] font-bold tabular-nums shrink-0 ${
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

  const renderSection = (
    title: string,
    items: SidebarActionItem[],
    compact: boolean,
    isOverlayDrawer: boolean,
    withTopDivider: boolean,
    compactBelowMd = false
  ) => {
    if (items.length === 0) return null;
    return (
      <div
        className={`space-y-0.5 ${
          withTopDivider ? 'pt-3 border-t border-slate-100 dark:border-slate-800/80' : ''
        }`}
      >
        {!compact && (
          <p
            className={`${
              compactBelowMd ? 'hidden md:block' : 'block'
            } px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 dark:text-slate-500 truncate`}
          >
            {title}
          </p>
        )}
        {items.map((item) =>
          renderActionButton(item, compact, isOverlayDrawer, compactBelowMd)
        )}
      </div>
    );
  };

  const renderSidebarBody = (
    compact: boolean,
    isOverlayDrawer: boolean,
    compactBelowMd = false
  ) => {
    const accountItems = buildAccountItems(isOverlayDrawer);

    return (
      <div
        className={`sv-scroll-pane flex-1 min-h-0 flex flex-col justify-between overflow-y-auto overscroll-contain ${
          compactBelowMd ? 'px-1.5 md:px-2.5' : 'px-2.5'
        } py-3.5 gap-4 ${isOverlayDrawer ? 'pb-safe' : ''}`}
      >
        <div className="space-y-3.5">
          {renderSection(
            'Explore & Prep',
            studyItems,
            compact,
            isOverlayDrawer,
            false,
            compactBelowMd
          )}
          {renderSection(
            'Rewards & Community',
            communityItems,
            compact,
            isOverlayDrawer,
            studyItems.length > 0,
            compactBelowMd
          )}
          {renderSection(
            'Support',
            supportItems,
            compact,
            isOverlayDrawer,
            studyItems.length > 0 || communityItems.length > 0,
            compactBelowMd
          )}
        </div>

        {renderSection(
          'Account',
          accountItems,
          compact,
          isOverlayDrawer,
          true,
          compactBelowMd
        )}
      </div>
    );
  };

  const handleFooterExpandAction = () => {
    if (
      typeof window !== 'undefined' &&
      window.innerWidth < 768 &&
      onOpenMobile
    ) {
      onOpenMobile();
      return;
    }
    onToggleCollapse();
  };

  return (
    <>
      {!hideDesktopSidebar && (
        <aside
          className={`flex flex-col shrink-0 h-full min-h-0 overflow-hidden bg-white/95 dark:bg-[#05070B]/95 backdrop-blur-sm border-r border-slate-200/80 dark:border-slate-800/80 transition-[width] duration-200 z-20 ${
            collapsed
              ? 'w-[52px] md:w-[68px]'
              : 'w-[52px] md:w-[208px] lg:w-60'
          }`}
          aria-label="Account navigation"
        >
          {renderSidebarBody(collapsed, false, !collapsed)}

          <div className="px-1.5 md:px-3 py-2.5 border-t border-slate-100 dark:border-slate-800/80 shrink-0">
            <button
              type="button"
              onClick={handleFooterExpandAction}
              className={`h-9 flex items-center justify-center gap-2 rounded-xl text-xs font-medium text-slate-500 dark:text-[#FACC15] hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer ${
                collapsed ? 'w-9 md:w-10 mx-auto px-0' : 'w-9 mx-auto md:w-full md:px-3'
              }`}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <ChevronRight className="w-4 h-4 shrink-0" />
              ) : (
                <>
                  <ChevronRight className="w-4 h-4 shrink-0 md:hidden" />
                  <ChevronLeft className="w-4 h-4 shrink-0 hidden md:inline" />
                  <span className="hidden md:inline whitespace-nowrap">Collapse</span>
                </>
              )}
            </button>
          </div>
        </aside>
      )}

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px] transition-opacity duration-150"
          />
          <aside className="relative w-64 max-w-[82vw] bg-white dark:bg-[#05070B] border-r border-slate-200 dark:border-slate-800 h-[100dvh] overflow-hidden shadow-2xl flex flex-col z-10 transition-transform duration-150">
            <div className="px-4 h-14 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <span className="font-display text-sm font-bold text-slate-950 dark:text-[#FACC15] truncate">
                {siteSettings.siteTitle || 'Score Vault'}
              </span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close menu"
                className="h-9 w-9 inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarBody(false, true, false)}
          </aside>
        </div>
      )}
    </>
  );
}
