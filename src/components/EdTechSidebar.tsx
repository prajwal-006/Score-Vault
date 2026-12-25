import { useEffect } from 'react';
import type { User } from 'firebase/auth';
import {
  BookMarked,
  Download,
  Home,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShoppingBag,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { TAB_SPRING, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import type {
  ActiveUserPass,
  AppRoute,
  Exam,
  PassPurchase,
  SiteSettings,
  UserProfile,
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
  icon: typeof Home;
  active?: boolean;
  onClick: () => void;
}

/**
 * Simple, minimal left navigation bar with only a few core buttons.
 * Theme toggle lives in the top header right next to Notifications.
 */
export function EdTechSidebar({
  siteSettings,
  route,
  user = null,
  isAdmin,
  collapsed,
  mobileOpen,
  hideDesktopSidebar = false,
  userTier,
  canInstallApp = false,
  onInstallApp,
  onToggleCollapse,
  onCloseMobile,
  onNavigate,
}: EdTechSidebarProps) {
  const effectiveTier: 'guest' | 'free' | 'paid' =
    isAdmin ? 'paid' : userTier || (user ? 'free' : 'guest');
  const isGuest = effectiveTier === 'guest';
  const isPaidOrAdmin = effectiveTier === 'paid' || isAdmin;

  const passesEnabled = siteSettings.passesEnabled !== false;
  const mistakeVaultEnabled = siteSettings.mistakeVaultEnabled !== false;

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

  const topItems: SidebarActionItem[] = [];
  if (route.view !== 'home') {
    topItems.push({
      id: 'home',
      label: 'Home',
      icon: Home,
      active: route.view === 'exam' || route.view === 'analysis',
      onClick: () => go({ view: 'home' }),
    });
  }
  if (!isGuest && passesEnabled) {
    topItems.push({
      id: 'store',
      label: 'Passes',
      icon: ShoppingBag,
      active: route.view === 'passes',
      onClick: () => go({ view: 'passes' }),
    });
  }
  if (isPaidOrAdmin && user && mistakeVaultEnabled) {
    topItems.push({
      id: 'revision',
      label: 'Mistakes',
      icon: BookMarked,
      active: route.view === 'revision',
      onClick: () => go({ view: 'revision' }),
    });
  }

  const bottomItems: SidebarActionItem[] = [];
  if (!isGuest && user) {
    bottomItems.push({
      id: 'profile',
      label: 'Profile',
      icon: UserIcon,
      active: route.view === 'profile',
      onClick: () => go({ view: 'profile' }),
    });
  }
  bottomItems.push({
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
          isOverlayDrawer ? 'h-11' : 'h-10'
        } flex items-center rounded-xl text-sm font-semibold transition-colors cursor-pointer group ${
          compact ? 'w-10 mx-auto justify-center px-0' : 'w-full px-3.5'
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
      </motion.button>
    );
  };

  const renderSidebarBody = (compact: boolean, isOverlayDrawer: boolean) => (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Scrollable top buttons */}
      <nav
        aria-label="Sidebar links"
        className={`sv-scroll-pane flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1 ${
          compact ? 'px-2' : 'px-3'
        } py-4`}
      >
        {topItems.map((item) => renderActionButton(item, compact, isOverlayDrawer))}

        {isOverlayDrawer && canInstallApp && onInstallApp && (
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onInstallApp();
            }}
            className="w-full h-11 px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold text-[#0F172A] dark:text-[#FACC15] hover:bg-amber-50 dark:hover:bg-[#FACC15]/10 transition-colors cursor-pointer"
          >
            <Download className="w-[18px] h-[18px] shrink-0" />
            <span>Install app</span>
          </button>
        )}
      </nav>

      {/* Fixed bottom section: Profile & Settings (never scrolls) */}
      <div
        className={`shrink-0 border-t border-slate-100 dark:border-slate-800/80 space-y-1 ${
          compact ? 'px-2' : 'px-3'
        } py-3 ${isOverlayDrawer ? 'pb-safe' : ''}`}
      >
        {bottomItems.map((item) => renderActionButton(item, compact, isOverlayDrawer))}

        {!isOverlayDrawer && (
          <div className="pt-2 mt-1 border-t border-slate-100 dark:border-slate-800/80">
            <button
              type="button"
              onClick={onToggleCollapse}
              title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`h-9 rounded-xl flex items-center text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer ${
                compact ? 'w-10 mx-auto justify-center' : 'w-full gap-2.5 px-3.5'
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

  return (
    <>
      {/* Desktop (>= 1280px / xl+): Simple docked left rail */}
      {!hideDesktopSidebar && (
        <aside
          aria-label="Primary navigation"
          className={`hidden xl:flex shrink-0 flex-col h-full min-h-0 border-r border-[var(--sv-border)] bg-[var(--sv-surface)]/95 transition-[width] duration-200 ease-out overflow-hidden ${
            collapsed ? 'w-16' : 'w-52'
          }`}
        >
          {renderSidebarBody(collapsed, false)}
        </aside>
      )}

      {/* Mobile, Tablet & Laptop (< 1280px / xl): Simple slide-over drawer */}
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
              className="relative w-64 max-w-[78vw] h-full bg-[var(--sv-surface)] border-r border-[var(--sv-border)] shadow-2xl flex flex-col z-10 overflow-hidden pb-safe"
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
