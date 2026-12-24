import { useEffect } from 'react';
import type { User } from 'firebase/auth';
import {
  BookMarked,
  BookOpen,
  Download,
  FileText,
  Gift,
  HeartHandshake,
  HelpCircle,
  Home,
  MessageSquarePlus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShoppingBag,
  Sun,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { TAB_SPRING, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import { formatPoints, inrToPoints } from '../lib/referralPoints';
import {
  hasActivePass,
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
  effectiveTheme?: 'light' | 'dark';
  canInstallApp?: boolean;
  onToggleTheme?: () => void;
  onInstallApp?: () => void;
  onToggleCollapse: () => void;
  onOpenMobile?: () => void;
  onCloseMobile: () => void;
  onNavigate: (route: AppRoute) => void;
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
 * Adaptive Left Navigation Bar:
 * - Mobile (< md): Slide-over drawer with Study, Help, Account, Theme toggle, Install App, and Policies.
 * - Tablet (md..lg-1): Clean slide-over drawer (Policies move to Settings; Theme & Install live in top bar).
 * - Laptop (lg..xl-1): Clean slide-over drawer (Policies move to compact single-row footer).
 * - Desktop (xl+): Quiet docked collapsible rail (w-56 expanded / w-16 icon rail) with full footer Policies.
 */
export function EdTechSidebar({
  siteSettings,
  route,
  user = null,
  profile,
  isAdmin,
  walletBalanceInr,
  collapsed,
  mobileOpen,
  hideDesktopSidebar = false,
  userTier,
  effectiveTheme = 'light',
  canInstallApp = false,
  onToggleTheme,
  onInstallApp,
  onToggleCollapse,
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

  const passesEnabled = siteSettings.passesEnabled !== false;
  const mistakeVaultEnabled = siteSettings.mistakeVaultEnabled !== false;
  const friendsEnabled = siteSettings.friendsEnabled !== false;
  const referralEnabled = siteSettings.referralEnabled !== false;
  const faqDrawerEnabled = siteSettings.faqDrawerEnabled !== false;
  const donationsEnabled = siteSettings.donationsEnabled !== false;
  const publicFeedEnabled = Boolean(onOpenFeedback && siteSettings.showSidebarFeedbackButton !== false);
  const activePass = hasActivePass(profile);
  const referralPts = inrToPoints(walletBalanceInr, siteSettings);
  const displayName = (
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Student'
  ).trim();
  const brandName = siteSettings.businessBrandName?.trim() || siteSettings.siteTitle || 'Score Vault';

  const go = (target: AppRoute) => {
    onNavigate(target);
    onCloseMobile();
  };

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  // Primary navigation (compact, uncluttered)
  const primaryItems: SidebarActionItem[] = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      active: route.view === 'home' || route.view === 'exam' || route.view === 'analysis',
      onClick: () => go({ view: 'home' }),
    },
  ];
  if (!isGuest && passesEnabled) {
    primaryItems.push({
      id: 'store',
      label: 'Passes',
      icon: ShoppingBag,
      active: route.view === 'passes',
      onClick: () => go({ view: 'passes' }),
    });
  }
  if (isPaidOrAdmin && user && mistakeVaultEnabled) {
    primaryItems.push({
      id: 'revision',
      label: 'Mistakes',
      icon: BookMarked,
      active: route.view === 'revision',
      onClick: () => go({ view: 'revision' }),
    });
  }
  if (isPaidOrAdmin && user && friendsEnabled) {
    primaryItems.push({
      id: 'friends',
      label: 'Friends',
      icon: Users,
      active: route.view === 'rivals',
      onClick: () => go({ view: 'rivals' }),
    });
  }
  if (!isGuest && referralEnabled) {
    primaryItems.push({
      id: 'refer',
      label: 'Refer & Earn',
      icon: Gift,
      active: route.view === 'refer',
      metaText: referralPts > 0 ? formatPoints(referralPts) : undefined,
      metaTone: 'emerald',
      onClick: () => go({ view: 'refer' }),
    });
  }

  // Help & community group
  const helpItems: SidebarActionItem[] = [];
  if (!isGuest && onOpenFaqDrawer && faqDrawerEnabled) {
    helpItems.push({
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
  if (!isGuest && publicFeedEnabled) {
    helpItems.push({
      id: 'sidebar_feedback',
      label: 'Feedback',
      icon: MessageSquarePlus,
      active: route.view === 'feedback',
      onClick: () => go({ view: 'feedback' }),
    });
  }
  if (isPaidOrAdmin && onOpenFuelVault && donationsEnabled) {
    helpItems.push({
      id: 'donate',
      label: 'Support',
      icon: HeartHandshake,
      active: false,
      onClick: () => {
        onCloseMobile();
        onOpenFuelVault();
      },
    });
  }

  // Account group
  const accountItems: SidebarActionItem[] = [];
  if (!isGuest && user) {
    accountItems.push({
      id: 'profile',
      label: 'Profile',
      icon: UserIcon,
      active: route.view === 'profile',
      onClick: () => go({ view: 'profile' }),
    });
  }
  accountItems.push({
    id: 'settings',
    label: 'Settings',
    englishOnly: true,
    icon: Settings,
    active: route.view === 'settings',
    onClick: () => go({ view: 'settings' }),
  });

  const renderActionButton = (
    item: SidebarActionItem,
    compact: boolean,
    isOverlayDrawer: boolean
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
        aria-label={item.label}
        className={`relative ${
          isOverlayDrawer ? 'h-10' : 'h-9'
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
            layoutId={isOverlayDrawer ? 'overlay-sidebar-active' : 'rail-sidebar-active'}
            transition={TAB_SPRING}
            className="absolute inset-0 rounded-xl bg-[#FACC15] shadow-xs"
          />
        )}

        <span className="relative z-10 inline-flex items-center gap-2.5 min-w-0">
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
    items: SidebarActionItem[],
    compact: boolean,
    isOverlayDrawer: boolean,
    label?: string,
    withTopDivider = false
  ) => {
    if (items.length === 0) return null;
    return (
      <div
        className={`space-y-0.5 ${
          withTopDivider ? 'pt-3 border-t border-slate-100 dark:border-slate-800/80' : ''
        }`}
      >
        {!compact && label && (
          <p className="px-3 pb-1 text-[11px] font-medium text-slate-400 dark:text-slate-500 select-none">
            {label}
          </p>
        )}
        {items.map((item) => renderActionButton(item, compact, isOverlayDrawer))}
      </div>
    );
  };

  const renderAccountHeader = (compact: boolean) => {
    if (!user || compact) return null;
    return (
      <button
        type="button"
        onClick={() => go({ view: 'profile' })}
        className="w-full px-3 py-2.5 rounded-xl bg-slate-50/90 dark:bg-slate-900/70 hover:bg-slate-100 dark:hover:bg-slate-800/80 text-left transition-colors cursor-pointer flex items-center gap-2.5 min-w-0"
      >
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt={displayName}
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-cover shrink-0"
          />
        ) : (
          <span className="w-8 h-8 rounded-full bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-bold inline-flex items-center justify-center shrink-0">
            {displayName.charAt(0).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
            {displayName}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {activePass ? profile?.activePassName || 'Active pass' : 'Free learner'}
            {referralPts > 0 && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono tabular-nums">{formatPoints(referralPts)}</span>
              </>
            )}
          </p>
        </div>
      </button>
    );
  };

  const renderSidebarBody = (compact: boolean, isOverlayDrawer: boolean) => {
    return (
      <div
        className={`sv-scroll-pane flex-1 min-h-0 flex flex-col justify-between overflow-y-auto overscroll-contain ${
          compact ? 'px-2' : 'px-3'
        } py-3.5 gap-3 ${isOverlayDrawer ? 'pb-safe' : ''}`}
      >
        <div className="space-y-3">
          {renderAccountHeader(compact)}
          {renderSection(primaryItems, compact, isOverlayDrawer, isOverlayDrawer ? 'Menu' : undefined, false)}
          {renderSection(helpItems, compact, isOverlayDrawer, 'Help', true)}
        </div>

        <div className="space-y-3">
          {renderSection(accountItems, compact, isOverlayDrawer, 'Account', true)}

          {/* Mobile-only utilities inside the slide drawer to keep the phone top bar airy */}
          {isOverlayDrawer && (onToggleTheme || (canInstallApp && onInstallApp)) && (
            <div className="md:hidden pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="w-full h-10 px-3 rounded-xl flex items-center justify-between text-[13px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    {effectiveTheme === 'dark' ? (
                      <Sun className="w-[17px] h-[17px] text-[#FACC15]" />
                    ) : (
                      <Moon className="w-[17px] h-[17px] text-[#0F766E]" />
                    )}
                    <span>{effectiveTheme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
                  </span>
                </button>
              )}
              {canInstallApp && onInstallApp && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseMobile();
                    onInstallApp();
                  }}
                  className="w-full h-10 px-3 rounded-xl flex items-center gap-2.5 text-[13px] font-semibold text-[#0F172A] dark:text-[#FACC15] hover:bg-amber-50 dark:hover:bg-[#FACC15]/10 transition-colors cursor-pointer"
                >
                  <Download className="w-[17px] h-[17px] shrink-0" />
                  <span>Install app</span>
                </button>
              )}
            </div>
          )}

          {/* Mobile-only Policies inside the slide drawer (Tablet uses Settings; Laptop/Desktop use Footer) */}
          {isOverlayDrawer && (
            <div className="md:hidden pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5">
              {renderActionButton(
                {
                  id: 'legal_policies',
                  label: 'Policies',
                  icon: FileText,
                  active: route.view === 'legal',
                  onClick: () => go({ view: 'legal', section: user ? 'about' : 'terms' }),
                },
                false,
                true
              )}
              <p className="px-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                © {new Date().getFullYear()} {brandName}
              </p>
            </div>
          )}

          {/* Desktop-only quiet collapse trigger at bottom of docked rail */}
          {!isOverlayDrawer && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <button
                type="button"
                onClick={onToggleCollapse}
                title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
                className={`h-9 rounded-xl flex items-center text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer ${
                  compact ? 'w-10 mx-auto justify-center' : 'w-full gap-2.5 px-3'
                }`}
              >
                {compact ? (
                  <PanelLeftOpen className="w-4 h-4 shrink-0" />
                ) : (
                  <>
                    <PanelLeftClose className="w-4 h-4 shrink-0" />
                    <span className="truncate whitespace-nowrap">Collapse</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop (>= 1280px / xl+): Quiet docked collapsible left rail */}
      {!hideDesktopSidebar && (
        <aside
          aria-label="Primary navigation"
          className={`hidden xl:flex shrink-0 flex-col h-full min-h-0 border-r border-[var(--sv-border)] bg-[var(--sv-surface)]/95 transition-[width] duration-200 ease-out overflow-hidden ${
            collapsed ? 'w-16' : 'w-56'
          }`}
        >
          {renderSidebarBody(collapsed, false)}
        </aside>
      )}

      {/* Mobile, Tablet & Laptop (< 1280px / xl): Smooth uncluttered slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div
            className="xl:hidden absolute inset-0 z-40 flex"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="absolute inset-0 bg-slate-950/45 backdrop-blur-[1.5px] cursor-pointer"
            />

            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 38 }}
              className="relative w-68 sm:w-72 max-w-[82vw] h-full bg-[var(--sv-surface)] border-r border-[var(--sv-border)] shadow-2xl flex flex-col z-10 overflow-hidden pb-safe"
              aria-label="Account navigation"
            >
              <div className="px-4 h-12 border-b border-[var(--sv-border)] flex items-center justify-between shrink-0">
                <span className="font-display text-sm font-bold text-[var(--sv-ink)] dark:text-[#FACC15] truncate">
                  {siteSettings.siteTitle || 'Score Vault'}
                </span>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Close menu"
                  className="h-8 w-8 inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderSidebarBody(false, true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
