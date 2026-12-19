import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Brain,
  CheckCircle2,
  ChevronRight,
  Crown,
  Gift,
  GitBranch,
  HelpCircle,
  Inbox,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  MapPin,
  MessageCircle,
  Palette,
  PlayCircle,
  QrCode,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Ticket,
  Users,
  Wallet,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { FIXED_BANKING_PRICING_PLANS } from '../data/scoreVaultCatalog';
import { pricingPlanToPassPlan } from '../lib/accessControl';
import { saveSiteSettings } from '../lib/platformService';
import { setAdminTranslationLock } from '../lib/siteTranslation';
import {
  getGovernanceTierMeta,
  type ActiveRecallGame,
  type ActiveRecallTreeNode,
  type AdminAccessContext,
  AdminAuditLog,
  AdminHierarchyMember,
  AdminPermission,
  BroadcastBanner,
  CouponCode,
  type DonationRecord,
  Exam,
  type HubButtonConfig,
  MockTest,
  PassPlan,
  PassPurchase,
  PricingPlan,
  ReferralRecord,
  type ScoreVaultPaymentRecord,
  SiteSettings,
  Subject,
  TestAttempt,
  TestComment,
  UpscTreeNode,
  UserProfile,
  type UserSubscriptionRecord,
} from '../types/platform';
import { AdminActiveRecallTab } from './admin/AdminActiveRecallTab';
import { AdminAppearanceTab } from './admin/AdminAppearanceTab';
import { AdminNotificationsHubTab } from './admin/AdminNotificationsHubTab';
import { AdminCommentsTab } from './admin/AdminCommentsTab';
import { AdminCouponsTab } from './admin/AdminCouponsTab';
import { AdminFaqManagerTab } from './admin/AdminFaqManagerTab';
import { AdminFeatureSwitchesTab } from './admin/AdminFeatureSwitchesTab';
import { AdminFreeMocksTab } from './admin/AdminFreeMocksTab';
import { AdminHierarchyTab } from './admin/AdminHierarchyTab';
import { AdminHubButtonsTab } from './admin/AdminHubButtonsTab';
import { AdminLocationsTab } from './admin/AdminLocationsTab';
import { AdminOverviewTab } from './admin/AdminOverviewTab';
import { AdminPassPlansTab } from './admin/AdminPassPlansTab';
import { AdminPaymentsHubTab } from './admin/AdminPaymentsHubTab';
import { AdminQueriesInboxTab } from './admin/AdminQueriesInboxTab';
import { AdminReferralsTab } from './admin/AdminReferralsTab';
import { AdminUpscTreeTab } from './admin/AdminUpscTreeTab';
import { AdminUsersTab } from './admin/AdminUsersTab';

export type AdminTabId =
  | 'overview'
  | 'feature_switches'
  | 'hub_buttons'
  | 'upsc_tree'
  | 'free_mocks'
  | 'active_recall'
  | 'plans'
  | 'manual_qr'
  | 'payments_ledger'
  | 'coupons'
  | 'referrals'
  | 'push_alerts'
  | 'banners'
  | 'comments'
  | 'queries_inbox'
  | 'faq_manager'
  | 'users'
  | 'locations'
  | 'hierarchy'
  | 'appearance';

type SimpleNavGroupId =
  | 'overview'
  | 'feature_switches'
  | 'exams_group'
  | 'passes_pay_group'
  | 'users_group'
  | 'feed_support_group'
  | 'appearance';

interface ToastMessage {
  id: number;
  message: string;
  tone: 'success' | 'error';
}

interface AdminControlPanelProps {
  adminAccess: AdminAccessContext;
  initialTab?: AdminTabId;
  siteSettings: SiteSettings;
  passPlans: PassPlan[];
  pricingPlans?: PricingPlan[];
  coupons: CouponCode[];
  referrals: ReferralRecord[];
  banners: BroadcastBanner[];
  comments: TestComment[];
  hierarchyMembers: AdminHierarchyMember[];
  auditLogs: AdminAuditLog[];
  exams: Exam[];
  subjects: Subject[];
  tests: MockTest[];
  upscNodes: UpscTreeNode[];
  hubButtons?: HubButtonConfig[];
  activeRecallNodes?: ActiveRecallTreeNode[];
  activeRecallGames?: ActiveRecallGame[];
  users: UserProfile[];
  passes: PassPurchase[];
  payments?: ScoreVaultPaymentRecord[];
  subscriptions?: UserSubscriptionRecord[];
  attempts: TestAttempt[];
  donations?: DonationRecord[];
  seeding: boolean;
  onExitAdmin: () => void;
  onSeedDemoData: () => void;
  onSeedUpscTree: () => void;
  onResetToBankHierarchy: () => void;
}

interface SimpleTabDef {
  id: AdminTabId;
  label: string;
  helperText: string;
  keywords: string[];
  icon: typeof LayoutDashboard;
  requiredPerms: AdminPermission[];
}

interface SimpleNavItem {
  id: SimpleNavGroupId;
  label: string;
  icon: typeof LayoutDashboard;
  section?: 'Content' | 'Money' | 'People' | 'Messages' | 'Settings';
  tabs: SimpleTabDef[];
}

function normalizeInitialTab(tab?: AdminTabId): AdminTabId | undefined {
  if (tab === 'manual_qr') return 'payments_ledger';
  return tab;
}

const SIMPLE_NAV_ITEMS: SimpleNavItem[] = [
  {
    id: 'overview',
    label: 'Home',
    icon: LayoutDashboard,
    tabs: [
      {
        id: 'overview',
        label: 'Home',
        helperText: 'Quick shortcuts, payment switches, and your website numbers at a glance.',
        keywords: ['dashboard', 'summary', 'stats', 'revenue', 'start', 'home', 'overview'],
        icon: LayoutDashboard,
        requiredPerms: ['view_overview'],
      },
    ],
  },
  {
    id: 'exams_group',
    label: 'Exams & Tests',
    icon: Layers,
    section: 'Content',
    tabs: [
      {
        id: 'upsc_tree',
        label: 'Courses & Tests',
        helperText: 'Add exams, subjects, and mock tests, then upload or edit questions (including CSV).',
        keywords: ['exam', 'test', 'mock', 'question', 'csv', 'upload', 'subject', 'upsc', 'bank', 'folder', 'tree', 'syllabus'],
        icon: Layers,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
      },
      {
        id: 'active_recall',
        label: 'Memory Games',
        helperText: 'Create and edit Active Recall flashcards and quick practice games.',
        keywords: ['recall', 'flashcard', 'game', 'quiz', 'memory', 'practice'],
        icon: Brain,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
      },
      {
        id: 'hub_buttons',
        label: 'Home Screen Buttons',
        helperText: 'Manage the main category cards students see when they open Explore.',
        keywords: ['explore', 'button', 'card', 'hub', 'page 2', 'home', 'tile', 'shortcut'],
        icon: LayoutGrid,
        requiredPerms: ['manage_curriculum', 'manage_appearance'],
      },
      {
        id: 'free_mocks',
        label: 'Free Sample Tests',
        helperText: 'Choose which tests any student can try for free without buying a pass.',
        keywords: ['free', 'sample', 'demo', 'trial', 'open'],
        icon: PlayCircle,
        requiredPerms: ['manage_curriculum', 'manage_appearance'],
      },
    ],
  },
  {
    id: 'passes_pay_group',
    label: 'Pricing & Pay',
    icon: Ticket,
    section: 'Money',
    tabs: [
      {
        id: 'plans',
        label: 'Prices & Passes',
        helperText: 'Set plan prices, validity days, and which exams each paid pass unlocks.',
        keywords: ['price', 'plan', 'pass', 'subscription', 'rupee', 'inr', 'validity', 'unlock'],
        icon: Ticket,
        requiredPerms: ['manage_plans'],
      },
      {
        id: 'payments_ledger',
        label: 'Payments & Refunds',
        helperText: 'View orders, approve manual QR payments, issue refunds, or switch payment modes.',
        keywords: ['payment', 'order', 'qr', 'upi', 'razorpay', 'refund', 'ledger', 'receipt', 'money'],
        icon: Wallet,
        requiredPerms: ['view_overview', 'manage_users', 'manage_plans'],
      },
      {
        id: 'coupons',
        label: 'Discount Codes',
        helperText: 'Create promo codes for percentage or flat discounts at checkout.',
        keywords: ['coupon', 'promo', 'discount', 'offer', 'code', 'sale'],
        icon: Tag,
        requiredPerms: ['manage_coupons'],
      },
      {
        id: 'referrals',
        label: 'Refer & Earn',
        helperText: 'Control referral rewards given when students invite friends to join.',
        keywords: ['refer', 'referral', 'invite', 'friend', 'reward', 'bonus', 'earn'],
        icon: Gift,
        requiredPerms: ['manage_referrals', 'manage_plans', 'manage_coupons'],
      },
    ],
  },
  {
    id: 'users_group',
    label: 'Students & Team',
    icon: Users,
    section: 'People',
    tabs: [
      {
        id: 'users',
        label: 'Students',
        helperText: 'Find any student account, view test history, or grant and revoke pass access.',
        keywords: ['user', 'student', 'account', 'grant', 'block', 'ban', 'email', 'member'],
        icon: Users,
        requiredPerms: ['manage_users'],
      },
      {
        id: 'hierarchy',
        label: 'Admin Team',
        helperText: 'Invite team members and choose exactly which admin pages each person can open.',
        keywords: ['admin', 'team', 'staff', 'role', 'permission', 'access', 'owner', 'manager', 'audit'],
        icon: GitBranch,
        requiredPerms: ['manage_team'],
      },
      {
        id: 'locations',
        label: 'Student Map',
        helperText: 'See active student locations grouped by state and city.',
        keywords: ['map', 'location', 'city', 'state', 'live', 'geo'],
        icon: MapPin,
        requiredPerms: ['view_user_locations'],
      },
    ],
  },
  {
    id: 'feed_support_group',
    label: 'Alerts & Help',
    icon: Bell,
    section: 'Messages',
    tabs: [
      {
        id: 'banners',
        label: 'Notifications',
        helperText: 'Create entry popups, top bars, urgent alerts, corner cards, and bell notifications.',
        keywords: ['notification', 'popup', 'alert', 'banner', 'bell', 'push', 'post', 'announcement', 'offer', 'welcome'],
        icon: Bell,
        requiredPerms: ['manage_banners', 'manage_appearance', 'manage_calendar'],
      },
      {
        id: 'queries_inbox',
        label: 'Student Questions',
        helperText: 'Read and reply to support messages submitted by students.',
        keywords: ['query', 'queries', 'inbox', 'support', 'ticket', 'message', 'help', 'contact'],
        icon: Inbox,
        requiredPerms: ['manage_users', 'manage_chatbot', 'manage_appearance'],
      },
      {
        id: 'comments',
        label: 'Feed & Comments',
        helperText: 'Review, hide, or delete student comments and public feed posts.',
        keywords: ['comment', 'feed', 'discussion', 'post', 'moderate', 'spam', 'delete'],
        icon: MessageCircle,
        requiredPerms: ['manage_curriculum', 'manage_questions', 'manage_users'],
      },
      {
        id: 'faq_manager',
        label: 'Help FAQs',
        helperText: 'Write clear answers to common student questions shown on the Help page.',
        keywords: ['faq', 'question', 'answer', 'help', 'guide'],
        icon: HelpCircle,
        requiredPerms: ['manage_chatbot', 'manage_appearance'],
      },
    ],
  },
  {
    id: 'feature_switches',
    label: 'Features On/Off',
    icon: SlidersHorizontal,
    section: 'Settings',
    tabs: [
      {
        id: 'feature_switches',
        label: 'Features On/Off',
        helperText: 'Turn whole sections of the website on or off without deleting any data.',
        keywords: ['switch', 'toggle', 'enable', 'disable', 'hide', 'show', 'feature', 'module', 'maintenance'],
        icon: SlidersHorizontal,
        requiredPerms: ['manage_appearance', 'manage_plans', 'manage_users'],
      },
    ],
  },
  {
    id: 'appearance',
    label: 'Website Settings',
    icon: Palette,
    tabs: [
      {
        id: 'appearance',
        label: 'Website Settings',
        helperText: 'Edit the website name, logo, colors, contact info, and legal policy pages.',
        keywords: ['site', 'setting', 'logo', 'brand', 'color', 'theme', 'policy', 'terms', 'privacy', 'email', 'contact', 'footer'],
        icon: Palette,
        requiredPerms: ['manage_appearance'],
      },
    ],
  },
];

const QUICK_GUIDE_STEPS = [
  {
    step: '1',
    title: 'Add your exams & tests',
    desc: 'Go to Courses & Tests to create folders, add tests, and upload questions.',
    target: 'upsc_tree' as AdminTabId,
  },
  {
    step: '2',
    title: 'Set prices & payment mode',
    desc: 'Check Prices & Passes, then confirm Razorpay or QR is ON under Payments & Refunds.',
    target: 'plans' as AdminTabId,
  },
  {
    step: '3',
    title: 'Notify & help students',
    desc: 'Post welcome popups in Notifications and reply in Student Questions.',
    target: 'banners' as AdminTabId,
  },
];

export function AdminControlPanel({
  adminAccess,
  initialTab,
  siteSettings,
  passPlans,
  pricingPlans = [],
  coupons,
  referrals,
  banners,
  comments,
  hierarchyMembers,
  auditLogs,
  exams,
  subjects,
  tests,
  upscNodes,
  hubButtons = [],
  activeRecallNodes = [],
  activeRecallGames = [],
  users,
  passes,
  payments = [],
  subscriptions = [],
  attempts,
  donations = [],
  seeding,
  onExitAdmin,
  onSeedDemoData,
  onSeedUpscTree,
  onResetToBankHierarchy,
}: AdminControlPanelProps) {
  const permSet = useMemo(() => new Set(adminAccess.permissions), [adminAccess.permissions]);
  const isOwnerLevel = adminAccess.isRootOwner || adminAccess.level === 0;

  const mergedCouponPlans = useMemo<PassPlan[]>(() => {
    const byId = new Map<string, PassPlan>();
    FIXED_BANKING_PRICING_PLANS.forEach((plan) => byId.set(plan.id, pricingPlanToPassPlan(plan)));
    pricingPlans.forEach((plan) => byId.set(plan.id, pricingPlanToPassPlan(plan)));
    passPlans.forEach((plan) => {
      if (!byId.has(plan.id)) byId.set(plan.id, plan);
    });
    return Array.from(byId.values()).sort((a, b) => a.priceInr - b.priceInr);
  }, [pricingPlans, passPlans]);

  const allowedNavItems = useMemo(() => {
    return SIMPLE_NAV_ITEMS.map((item) => ({
      ...item,
      tabs: item.tabs.filter((tab) => {
        if (tab.id === 'locations') {
          return (
            isOwnerLevel ||
            (siteSettings.allowAdminsViewUserLocations === true &&
              permSet.has('view_user_locations'))
          );
        }
        return isOwnerLevel || tab.requiredPerms.some((p) => permSet.has(p));
      }),
    })).filter((item) => item.tabs.length > 0);
  }, [isOwnerLevel, permSet, siteSettings.allowAdminsViewUserLocations]);

  const flatAllowedTabs = useMemo(
    () => allowedNavItems.flatMap((item) => item.tabs),
    [allowedNavItems]
  );

  const [activeTab, setActiveTab] = useState<AdminTabId>(() => {
    const normalized = normalizeInitialTab(initialTab);
    if (normalized && flatAllowedTabs.some((t) => t.id === normalized)) return normalized;
    return flatAllowedTabs[0]?.id || 'overview';
  });
  const [navQuery, setNavQuery] = useState('');
  const [showQuickGuide, setShowQuickGuide] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const matchingTabs = useMemo(() => {
    const q = navQuery.trim().toLowerCase();
    if (!q) return [];
    return flatAllowedTabs.filter((tab) => {
      if (tab.label.toLowerCase().includes(q)) return true;
      if (tab.helperText.toLowerCase().includes(q)) return true;
      return tab.keywords.some((kw) => kw.includes(q));
    });
  }, [flatAllowedTabs, navQuery]);

  const homeTaskCards = useMemo(
    () => flatAllowedTabs.filter((t) => t.id !== 'overview'),
    [flatAllowedTabs]
  );

  useEffect(() => {
    const normalized = normalizeInitialTab(initialTab);
    if (normalized && flatAllowedTabs.some((t) => t.id === normalized)) {
      setActiveTab(normalized);
    }
  }, [initialTab, flatAllowedTabs]);

  useEffect(() => {
    if (flatAllowedTabs.length === 0) return;
    if (!flatAllowedTabs.some((t) => t.id === activeTab)) {
      setActiveTab(flatAllowedTabs[0].id);
    }
  }, [flatAllowedTabs, activeTab]);

  const activeNavItem = useMemo(
    () =>
      allowedNavItems.find((item) => item.tabs.some((t) => t.id === activeTab)) ||
      allowedNavItems[0],
    [allowedNavItems, activeTab]
  );

  const activeTabDef = useMemo(
    () => activeNavItem?.tabs.find((t) => t.id === activeTab) || activeNavItem?.tabs[0],
    [activeNavItem, activeTab]
  );

  const adminScrollRef = useRef<HTMLDivElement | null>(null);

  const selectTab = useCallback((tabId: AdminTabId) => {
    setActiveTab(tabId);
    adminScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const selectNavItem = useCallback((item: SimpleNavItem) => {
    if (item.tabs.length === 0) return;
    setActiveTab((cur) => (item.tabs.some((t) => t.id === cur) ? cur : item.tabs[0].id));
    adminScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const canManagePaymentMode = useMemo(
    () => flatAllowedTabs.some((t) => t.id === 'payments_ledger'),
    [flatAllowedTabs]
  );
  const [paymentModeSaving, setPaymentModeSaving] = useState(false);
  const isRazorpayActive = siteSettings.razorpayEnabled !== false;
  const isManualQrActive = Boolean(siteSettings.manualQrModeEnabled);

  const handleToggleRazorpayMode = useCallback(async () => {
    if (paymentModeSaving) return;
    const nextRazorpay = !isRazorpayActive;
    const nextManualQr = nextRazorpay ? isManualQrActive : true;
    setPaymentModeSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        razorpayEnabled: nextRazorpay,
        manualQrModeEnabled: nextManualQr,
      });
      notify(
        nextRazorpay
          ? 'Razorpay switched ON.'
          : 'Razorpay switched OFF. Manual QR is active so checkouts keep working.'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to switch Razorpay mode.', 'error');
    } finally {
      setPaymentModeSaving(false);
    }
  }, [paymentModeSaving, isRazorpayActive, isManualQrActive, siteSettings, notify]);

  const handleToggleManualQrMode = useCallback(async () => {
    if (paymentModeSaving) return;
    const nextManualQr = !isManualQrActive;
    const nextRazorpay = nextManualQr ? isRazorpayActive : true;
    setPaymentModeSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        razorpayEnabled: nextRazorpay,
        manualQrModeEnabled: nextManualQr,
      });
      notify(
        nextManualQr
          ? 'Manual QR switched ON.'
          : 'Manual QR switched OFF. Razorpay stays active.'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to switch Manual QR mode.', 'error');
    } finally {
      setPaymentModeSaving(false);
    }
  }, [paymentModeSaving, isManualQrActive, isRazorpayActive, siteSettings, notify]);

  useEffect(() => {
    setAdminTranslationLock(true);
    return () => setAdminTranslationLock(false);
  }, []);

  const tierMeta = getGovernanceTierMeta(
    adminAccess.isRootOwner ? 0 : adminAccess.level,
    Boolean(adminAccess.isPrimaryFounder)
  );

  return (
    <div
      lang="en"
      translate="no"
      data-admin-panel="true"
      className="notranslate w-full h-full min-h-0 flex flex-col lg:flex-row items-stretch overflow-hidden bg-[#FFFDF7] dark:bg-slate-950"
    >
      {/* SIMPLE DESKTOP ADMIN RAIL */}
      <aside
        className="hidden lg:flex lg:flex-col w-60 shrink-0 h-full min-h-0 overflow-hidden bg-[#0F172A] text-slate-200 border-r border-slate-800 z-20"
        aria-label="Admin navigation"
      >
        <div className="px-4 py-3.5 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            {adminAccess.isRootOwner || adminAccess.level === 0 ? (
              <Crown className="w-4 h-4 text-[#FACC15] shrink-0" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-[#FACC15] shrink-0" />
            )}
            <span className="truncate">{tierMeta.shortBadge}</span>
          </div>
          <p className="text-[11px] font-mono text-slate-400 truncate mt-1">{adminAccess.email}</p>

          <div className="relative mt-3">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={navQuery}
              onChange={(e) => setNavQuery(e.target.value)}
              placeholder="Find a setting..."
              aria-label="Find an admin setting"
              className="w-full h-8 pl-8 pr-7 rounded-lg bg-white/8 border border-white/10 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#FACC15]"
            />
            {navQuery && (
              <button
                type="button"
                onClick={() => setNavQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <nav className="sv-scroll-pane flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-3 space-y-1">
          {navQuery.trim() ? (
            matchingTabs.length === 0 ? (
              <div className="px-3 py-6 text-center space-y-2">
                <p className="text-xs text-slate-400">No setting matches &ldquo;{navQuery.trim()}&rdquo;.</p>
                <button
                  type="button"
                  onClick={() => setNavQuery('')}
                  className="text-xs font-semibold text-[#FACC15] hover:underline cursor-pointer"
                >
                  Clear search
                </button>
              </div>
            ) : (
              matchingTabs.map((tab) => {
                const TabIcon = tab.icon;
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      selectTab(tab.id);
                      setNavQuery('');
                    }}
                    className={`w-full flex items-start gap-2.5 px-3 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#FACC15] text-[#0F172A]'
                        : 'text-slate-200 hover:bg-white/8'
                    }`}
                  >
                    <TabIcon
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        isSelected ? 'text-[#0F172A]' : 'text-slate-400'
                      }`}
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-bold truncate">{tab.label}</span>
                      <span
                        className={`block text-[11px] leading-snug line-clamp-2 ${
                          isSelected ? 'text-[#0F172A]/80' : 'text-slate-400'
                        }`}
                      >
                        {tab.helperText}
                      </span>
                    </span>
                  </button>
                );
              })
            )
          ) : (
            allowedNavItems.map((item) => {
              const Icon = item.icon;
              const isSelected = activeNavItem?.id === item.id;
              return (
                <div key={item.id}>
                  {item.section && (
                    <p className="px-3 pt-3.5 pb-1 text-[11px] font-semibold text-slate-400">
                      {item.section}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => selectNavItem(item)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-[13px] font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#FACC15] text-[#0F172A] font-bold'
                        : 'text-slate-200 hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? 'text-[#0F172A]' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.tabs.length > 1 && (
                      <span
                        className={`text-[11px] font-mono tabular-nums shrink-0 ${
                          isSelected ? 'text-[#0F172A]/75' : 'text-slate-500'
                        }`}
                      >
                        {item.tabs.length}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </nav>

        <div className="p-2.5 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white bg-white/8 hover:bg-white/14 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Website
          </button>
        </div>
      </aside>

      {/* MOBILE / TABLET ADMIN HEADER (lists every allowed page directly) */}
      <div className="lg:hidden shrink-0 z-20 w-full bg-[#0F172A] text-white border-b border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
        <select
          value={activeTab}
          onChange={(e) => selectTab(e.target.value as AdminTabId)}
          aria-label="Go to admin page"
          className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 text-xs font-bold bg-white/10 text-white border border-white/15 rounded-xl"
        >
          {allowedNavItems.map((item) =>
            item.tabs.length === 1 ? (
              <option key={item.tabs[0].id} value={item.tabs[0].id} className="bg-[#0F172A] text-white">
                {item.tabs[0].label}
              </option>
            ) : (
              <optgroup key={item.id} label={item.label} className="bg-[#0F172A] text-slate-300">
                {item.tabs.map((tab) => (
                  <option key={tab.id} value={tab.id} className="bg-[#0F172A] text-white">
                    {tab.label}
                  </option>
                ))}
              </optgroup>
            )
          )}
        </select>
        <button
          type="button"
          onClick={onExitAdmin}
          className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 rounded-xl cursor-pointer shrink-0 whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Exit
        </button>
      </div>

      {/* MAIN ADMIN CONTENT */}
      <main className="flex-1 min-w-0 h-full min-h-0 flex flex-col overflow-hidden">
        <div className="shrink-0 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200/80 dark:border-slate-800 px-4 sm:px-8 py-3.5 flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                {activeTab !== 'overview' && flatAllowedTabs.some((t) => t.id === 'overview') && (
                  <button
                    type="button"
                    onClick={() => selectTab('overview')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Home
                  </button>
                )}
                {activeTab !== 'overview' && flatAllowedTabs.some((t) => t.id === 'overview') && (
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 text-xs">
                    /
                  </span>
                )}
                <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white truncate">
                  {activeTabDef?.label || activeNavItem?.label || 'Admin'}
                </h2>
              </div>
              {activeTabDef?.helperText && (
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {activeTabDef.helperText}
                </p>
              )}
            </div>

            {activeTab === 'overview' && (
              <button
                type="button"
                onClick={() => setShowQuickGuide((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {showQuickGuide ? 'Hide Guide' : 'New Admin Guide'}
              </button>
            )}
          </div>

          {activeNavItem && activeNavItem.tabs.length > 1 && (
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs overflow-x-auto max-w-full w-fit">
              {activeNavItem.tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => selectTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div
          ref={adminScrollRef}
          className="sv-scroll-pane flex-1 min-h-0 overflow-y-auto overscroll-contain"
        >
          <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
              >
                {activeTab === 'overview' && (
                  <div className="space-y-6">
                    {showQuickGuide && (
                      <section className="rounded-xl bg-[#0F172A] text-white p-5 space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-bold text-white">
                              Getting started in 3 simple steps
                            </h3>
                            <p className="text-xs text-slate-300 mt-0.5">
                              Click any step below to jump straight to that page.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowQuickGuide(false)}
                            aria-label="Close quick guide"
                            className="text-slate-400 hover:text-white cursor-pointer shrink-0"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {QUICK_GUIDE_STEPS.map((item) => {
                            const canOpen = flatAllowedTabs.some((t) => t.id === item.target);
                            return (
                              <button
                                key={item.step}
                                type="button"
                                disabled={!canOpen}
                                onClick={() => selectTab(item.target)}
                                className="text-left p-3.5 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-50 transition-colors cursor-pointer disabled:cursor-default"
                              >
                                <p className="text-xs font-bold text-[#FACC15]">
                                  {item.step}. {item.title}
                                </p>
                                <p className="text-xs text-slate-200 mt-1 leading-relaxed">
                                  {item.desc}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {/* Compact Quick Payment Mode Bar */}
                    {canManagePaymentMode && (
                      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                            Payment Methods
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            Razorpay {isRazorpayActive ? 'ON' : 'OFF'} · Manual QR {isManualQrActive ? 'ON' : 'OFF'} · At least one always stays active for checkout.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={paymentModeSaving}
                            onClick={() => void handleToggleRazorpayMode()}
                            className={`px-3 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                              isRazorpayActive
                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <Zap className="w-3.5 h-3.5" />
                            Razorpay: {isRazorpayActive ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            disabled={paymentModeSaving}
                            onClick={() => void handleToggleManualQrMode()}
                            className={`px-3 py-2 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                              isManualQrActive
                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            Manual QR: {isManualQrActive ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            onClick={() => selectTab('payments_ledger')}
                            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            View Orders
                          </button>
                        </div>
                      </section>
                    )}

                    {/* All Admin Tools — Plain-English Directory */}
                    {homeTaskCards.length > 0 && (
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                              What would you like to manage?
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              Pick any task below. You can also search from the left menu anytime.
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {homeTaskCards.map((tab) => {
                            const Icon = tab.icon;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => selectTab(tab.id)}
                                className="group text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] px-4 py-3.5 transition-colors cursor-pointer flex items-start gap-3"
                              >
                                <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-[#FACC15] flex items-center justify-center shrink-0">
                                  <Icon className="w-4 h-4" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                                      {tab.label}
                                    </span>
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#0F172A] dark:group-hover:text-[#FACC15] shrink-0 transition-transform group-hover:translate-x-0.5" />
                                  </div>
                                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-snug line-clamp-2">
                                    {tab.helperText}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    <AdminOverviewTab
                      users={users}
                      passes={passes}
                      exams={exams}
                      subjects={subjects}
                      tests={tests}
                      attempts={attempts}
                      siteSettings={siteSettings}
                      allowedTabIds={new Set(flatAllowedTabs.map((t) => t.id))}
                      onJumpToTab={(tab) => selectTab(tab as AdminTabId)}
                      seeding={seeding}
                      onSeedDemoData={onSeedDemoData}
                      onResetToBankHierarchy={onResetToBankHierarchy}
                    />
                  </div>
                )}

                {activeTab === 'feature_switches' && (
                  <AdminFeatureSwitchesTab siteSettings={siteSettings} onNotify={notify} />
                )}

                {activeTab === 'hub_buttons' && (
                  <AdminHubButtonsTab
                    hubButtons={hubButtons}
                    upscNodes={upscNodes}
                    activeRecallNodes={activeRecallNodes}
                    activeRecallGames={activeRecallGames}
                    onOpenTree={(target) => selectTab(target)}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'upsc_tree' && (
                  <AdminUpscTreeTab
                    nodes={upscNodes}
                    recallNodes={activeRecallNodes}
                    recallGames={activeRecallGames}
                    hubButtons={hubButtons}
                    seeding={seeding}
                    onSeedUpscTree={onSeedUpscTree}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'free_mocks' && (
                  <AdminFreeMocksTab
                    siteSettings={siteSettings}
                    tests={tests}
                    upscNodes={upscNodes}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'active_recall' && (
                  <AdminActiveRecallTab
                    games={activeRecallGames}
                    treeNodes={activeRecallNodes}
                    hubButtons={hubButtons}
                    upscNodes={upscNodes}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'plans' && (
                  <AdminPassPlansTab
                    plans={passPlans}
                    pricingPlans={pricingPlans}
                    exams={exams}
                    upscNodes={upscNodes}
                    users={users}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'coupons' && (
                  <AdminCouponsTab
                    coupons={coupons}
                    plans={mergedCouponPlans}
                    exams={exams}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'referrals' && (
                  <AdminReferralsTab
                    siteSettings={siteSettings}
                    referrals={referrals}
                    onNotify={notify}
                  />
                )}

                {(activeTab === 'payments_ledger' || activeTab === 'manual_qr') && (
                  <AdminPaymentsHubTab
                    siteSettings={siteSettings}
                    adminAccess={adminAccess}
                    users={users}
                    pricingPlans={pricingPlans}
                    coupons={coupons}
                    payments={payments}
                    subscriptions={subscriptions}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'users' && (
                  <AdminUsersTab
                    adminAccess={adminAccess}
                    siteSettings={siteSettings}
                    users={users}
                    plans={mergedCouponPlans}
                    pricingPlans={pricingPlans}
                    passes={passes}
                    payments={payments}
                    attempts={attempts}
                    donations={donations}
                    hierarchyMembers={hierarchyMembers}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'hierarchy' && (
                  <AdminHierarchyTab
                    adminAccess={adminAccess}
                    members={hierarchyMembers}
                    auditLogs={auditLogs}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'locations' && (
                  <AdminLocationsTab
                    adminAccess={adminAccess}
                    siteSettings={siteSettings}
                    users={users}
                    hierarchyMembers={hierarchyMembers}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'queries_inbox' && (
                  <AdminQueriesInboxTab adminEmail={adminAccess.email} onNotify={notify} />
                )}

                {activeTab === 'faq_manager' && (
                  <AdminFaqManagerTab siteSettings={siteSettings} onNotify={notify} />
                )}

                {(activeTab === 'banners' || activeTab === 'push_alerts') && (
                  <AdminNotificationsHubTab
                    siteSettings={siteSettings}
                    banners={banners}
                    coupons={coupons}
                    initialSection={initialTab === 'push_alerts' ? 'bell_push' : 'all'}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'comments' && (
                  <AdminCommentsTab
                    siteSettings={siteSettings}
                    comments={comments}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'appearance' && (
                  <AdminAppearanceTab
                    siteSettings={siteSettings}
                    tests={tests}
                    upscNodes={upscNodes}
                    onNotify={notify}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </main>

      <div className="fixed bottom-20 right-5 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-xs font-semibold ${
                t.tone === 'error'
                  ? 'bg-red-50 border-red-200 text-[#DC2626]'
                  : 'bg-[#161E35] border-slate-700/80 text-white'
              }`}
            >
              {t.tone === 'error' ? (
                <XCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#14B8A6] shrink-0" />
              )}
              <span>{t.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
