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
 * Clean, Well-Organized Left Slide-Bar (Desktop) + Slide-Over Drawer (Mobile/Tablet).
 * Groups:
 * - Explore & Prep: Courses & Pricing, Mistake Vault, Calendar, Find Friends
 * - Rewards & Community: Refer & Earn, Public Feed (admin toggleable)
 * - Support: FAQs, Back the Vault
 * - Account: Admin Panel (mobile drawer), Profile, Settings (no Sign-In in sidebar)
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
  onToggleCollapse,
  onCloseMobile,
  onNavigate,
  onOpenFuelVault,
  onOpenFaqDrawer,
  onOpenFeedback,
}: EdTechSidebarProps) {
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
  if (user && mistakeVaultEnabled) {
    studyItems.push({
      id: 'revision',
      label: 'Mistake Vault',
      icon: BookMarked,
      active: route.view === 'revision',
      onClick: () => go({ view: 'revision' }),
    });
  }
  if (calendarEnabled) {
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
  if (user && friendsEnabled) {
    studyItems.push({
      id: 'friends',
      label: 'Find Friends',
      icon: Users,
      active: route.view === 'rivals',
      onClick: () => go({ view: 'rivals' }),
    });
  }

  const communityItems: SidebarActionItem[] = [];
  if (referralEnabled) {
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
  if (publicFeedEnabled && onOpenFeedback) {
    communityItems.push({
      id: 'sidebar_feedback',
      label: 'Public Feed',
      icon: MessageSquarePlus,
      active: false,
      onClick: () => {
        onCloseMobile();
        onOpenFeedback();
      },
    });
  }

  const supportItems: SidebarActionItem[] = [];
  if (onOpenFaqDrawer && faqDrawerEnabled) {
    supportItems.push({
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
  if (onOpenFuelVault && donationsEnabled) {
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

  const buildAccountItems = (isMobileDrawer: boolean): SidebarActionItem[] => {
    const list: SidebarActionItem[] = [];
    if (isMobileDrawer && isAdmin) {
      list.push({
        id: 'admin',
        label: 'Admin Panel',
        icon: ShieldCheck,
        active: route.view === 'admin',
        onClick: () => go({ view: 'admin' }),
      });
    }
    if (user) {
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
          isMobileDrawer ? 'h-10' : 'h-9'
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
            className={`w-[17px] h-[17px] shrink-0 ${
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

  const renderSection = (
    title: string,
    items: SidebarActionItem[],
    compact: boolean,
    isMobileDrawer: boolean,
    withTopDivider: boolean
  ) => {
    if (items.length === 0) return null;
    return (
      <div
        className={`space-y-0.5 ${
          withTopDivider ? 'pt-3 border-t border-slate-100 dark:border-slate-800/80' : ''
        }`}
      >
        {!compact && (
          <p className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 dark:text-slate-500">
            {title}
          </p>
        )}
        {items.map((item) => renderActionButton(item, compact, isMobileDrawer))}
      </div>
    );
  };

  const renderSidebarBody = (compact: boolean, isMobileDrawer: boolean) => {
    const accountItems = buildAccountItems(isMobileDrawer);

    return (
      <div
        className={`sv-scroll-pane flex-1 min-h-0 flex flex-col justify-between overflow-y-auto overscroll-contain px-2.5 py-3.5 gap-4 ${
          isMobileDrawer ? 'pb-safe' : ''
        }`}
      >
        <div className="space-y-3.5">
          {renderSection('Explore & Prep', studyItems, compact, isMobileDrawer, false)}
          {renderSection(
            'Rewards & Community',
            communityItems,
            compact,
            isMobileDrawer,
            studyItems.length > 0
          )}
          {renderSection(
            'Support',
            supportItems,
            compact,
            isMobileDrawer,
            studyItems.length > 0 || communityItems.length > 0
          )}
        </div>

        {renderSection('Account', accountItems, compact, isMobileDrawer, true)}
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
