import { useEffect } from 'react';
import type { User } from 'firebase/auth';
import {
  BookMarked,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Gift,
  HeartHandshake,
  HelpCircle,
  Info,
  Mail,
  MessageSquarePlus,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { TAB_SPRING, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import { formatPoints, inrToPoints } from '../lib/referralPoints';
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
 * - guest : Settings only (Sign In lives strictly in the top-right corner)
 * - free  : Courses & Pricing, Refer & Earn, Feedback, FAQs, Profile, Settings
 * - paid  : Full set (Admin lives strictly in the top bar switcher)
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

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const studyItems: SidebarActionItem[] = [];
  if (!isGuest && passesEnabled) {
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
  void isGuest;
  void unreadNotificationsCount;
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
  if (!isGuest && referralEnabled) {
    const referralPts = inrToPoints(walletBalanceInr, siteSettings);
    communityItems.push({
      id: 'refer',
      label: 'Refer & Earn',
      icon: Gift,
      active: route.view === 'refer',
      metaText: referralPts > 0 ? formatPoints(referralPts) : undefined,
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
  if (!isGuest && onOpenFaqDrawer && faqDrawerEnabled) {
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

  const legalItems: SidebarActionItem[] = user
    ? [
        {
          id: 'legal_about',
          label: 'About Us',
          icon: Info,
          active: route.view === 'legal' && route.section === 'about',
          onClick: () => go({ view: 'legal', section: 'about' }),
        },
        {
          id: 'legal_contact',
          label: 'Contact Us',
          icon: Mail,
          active: route.view === 'legal' && route.section === 'contact',
          onClick: () => go({ view: 'legal', section: 'contact' }),
        },
        {
          id: 'legal_terms',
          label: 'Terms & Conditions',
          icon: FileText,
          active: route.view === 'legal' && route.section === 'terms',
          onClick: () => go({ view: 'legal', section: 'terms' }),
        },
        {
          id: 'legal_privacy',
          label: 'Privacy Policy',
          icon: ShieldCheck,
          active: route.view === 'legal' && route.section === 'privacy',
          onClick: () => go({ view: 'legal', section: 'privacy' }),
        },
        {
          id: 'legal_refund',
          label: 'Refund Policy',
          icon: RotateCcw,
          active: route.view === 'legal' && route.section === 'refund',
          onClick: () => go({ view: 'legal', section: 'refund' }),
        },
      ]
    : [
        {
          id: 'legal_terms',
          label: 'Terms & Conditions',
          icon: FileText,
          active: route.view === 'legal' && route.section === 'terms',
          onClick: () => go({ view: 'legal', section: 'terms' }),
        },
        {
          id: 'legal_privacy',
          label: 'Privacy Policy',
          icon: ShieldCheck,
          active: route.view === 'legal' && route.section === 'privacy',
          onClick: () => go({ view: 'legal', section: 'privacy' }),
        },
      ];

  const buildAccountItems = (): SidebarActionItem[] => {
    const list: SidebarActionItem[] = [];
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
    const accountItems = buildAccountItems();
    const hasTopSections =
      studyItems.length > 0 || communityItems.length > 0 || supportItems.length > 0;

    return (
      <div
        className={`sv-scroll-pane flex-1 min-h-0 flex flex-col ${
          hasTopSections ? 'justify-between' : 'justify-end'
        } overflow-y-auto overscroll-contain ${
          compactBelowMd ? 'px-1.5 md:px-2.5' : 'px-2.5'
        } py-3.5 gap-4 ${isOverlayDrawer ? 'pb-safe' : ''}`}
      >
        {hasTopSections && (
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
        )}

        <div className="space-y-3.5">
          <div className="lg:hidden">
            {renderSection(
              'Legal & Policies',
              legalItems,
              compact,
              isOverlayDrawer,
              hasTopSections,
              compactBelowMd
            )}
          </div>

          {renderSection(
            'Account',
            accountItems,
            compact,
            isOverlayDrawer,
            hasTopSections,
            compactBelowMd
          )}

          <div className="lg:hidden px-3 pt-2 pb-1 border-t border-slate-100 dark:border-slate-800/80 space-y-0.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              © {new Date().getFullYear()} {siteSettings.businessBrandName?.trim() || siteSettings.siteTitle || 'Score Vault'}
            </p>
            {user && siteSettings.showPublicContactInfo !== false && siteSettings.supportEmail?.trim() && (
              <a
                href={`mailto:${siteSettings.supportEmail.trim()}`}
                className="block text-[11px] text-slate-500 dark:text-slate-400 underline decoration-slate-300 dark:decoration-slate-700 truncate"
              >
                {siteSettings.supportEmail.trim()}
              </a>
            )}
          </div>
        </div>
      </div>
    );
  };

  // Keep unused legacy props acknowledged for compatibility with App.tsx
  void collapsed;
  void hideDesktopSidebar;
  void onToggleCollapse;
  void onOpenMobile;
  void ChevronLeft;
  void ChevronRight;

  return (
    <AnimatePresence>
      {mobileOpen && (
        <div
          className="absolute inset-0 z-40 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          {/* Clicking anywhere on the main screen outside the drawer closes it */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-[1.5px] cursor-pointer"
          />

          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 38 }}
            className="relative w-64 sm:w-72 max-w-[82vw] h-full bg-[var(--sv-surface)] border-r border-[var(--sv-border)] shadow-2xl flex flex-col z-10 overflow-hidden pb-safe"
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
            {renderSidebarBody(false, true, false)}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
