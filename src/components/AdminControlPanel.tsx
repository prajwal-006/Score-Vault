import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Brain,
  CheckCircle2,
  ChevronRight,
  Crown,
  Flag,
  Gift,
  GitBranch,
  HelpCircle,
  Inbox,
  Layers,
  LayoutDashboard,
  MapPin,
  MessageCircle,
  Palette,
  PlayCircle,
  QrCode,
  RefreshCw,
  Search,
  Share2,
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
  fetchMasterSheetConfig,
  triggerSheetAutoSync,
  type MasterSheetConfig,
} from '../lib/sheetAccessService';
import { setSyncIndicatorState } from '../lib/offlineCbtStore';
import { REQUIRED_WORKSPACE_OWNER_EMAIL } from '../lib/workspaceDriveService';
import {
  buildOwnerDriveFolderUrl,
  buildOwnerSheetUrl,
  GoogleWorkspaceHubCard,
} from './admin/GoogleWorkspaceHubCard';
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
import { lazyWithRetry } from '../lib/lazyWithRetry';

const AdminActiveRecallTab = lazyWithRetry(() =>
  import('./admin/AdminActiveRecallTab').then((m) => ({ default: m.AdminActiveRecallTab }))
);
const AdminAppearanceTab = lazyWithRetry(() =>
  import('./admin/AdminAppearanceTab').then((m) => ({ default: m.AdminAppearanceTab }))
);
const AdminContactLinksTab = lazyWithRetry(() =>
  import('./admin/AdminContactLinksTab').then((m) => ({ default: m.AdminContactLinksTab }))
);
const AdminNotificationsHubTab = lazyWithRetry(() =>
  import('./admin/AdminNotificationsHubTab').then((m) => ({ default: m.AdminNotificationsHubTab }))
);
const AdminCommentsTab = lazyWithRetry(() =>
  import('./admin/AdminCommentsTab').then((m) => ({ default: m.AdminCommentsTab }))
);
const AdminCouponsTab = lazyWithRetry(() =>
  import('./admin/AdminCouponsTab').then((m) => ({ default: m.AdminCouponsTab }))
);
const AdminErrorFlagsTab = lazyWithRetry(() =>
  import('./admin/AdminErrorFlagsTab').then((m) => ({ default: m.AdminErrorFlagsTab }))
);
const AdminFaqManagerTab = lazyWithRetry(() =>
  import('./admin/AdminFaqManagerTab').then((m) => ({ default: m.AdminFaqManagerTab }))
);
const AdminFeatureSwitchesTab = lazyWithRetry(() =>
  import('./admin/AdminFeatureSwitchesTab').then((m) => ({ default: m.AdminFeatureSwitchesTab }))
);
const AdminFreeMocksTab = lazyWithRetry(() =>
  import('./admin/AdminFreeMocksTab').then((m) => ({ default: m.AdminFreeMocksTab }))
);
const AdminHierarchyTab = lazyWithRetry(() =>
  import('./admin/AdminHierarchyTab').then((m) => ({ default: m.AdminHierarchyTab }))
);
const AdminHubButtonsTab = lazyWithRetry(() =>
  import('./admin/AdminHubButtonsTab').then((m) => ({ default: m.AdminHubButtonsTab }))
);
const AdminLocationsTab = lazyWithRetry(() =>
  import('./admin/AdminLocationsTab').then((m) => ({ default: m.AdminLocationsTab }))
);
const AdminOverviewTab = lazyWithRetry(() =>
  import('./admin/AdminOverviewTab').then((m) => ({ default: m.AdminOverviewTab }))
);
const AdminPassPlansTab = lazyWithRetry(() =>
  import('./admin/AdminPassPlansTab').then((m) => ({ default: m.AdminPassPlansTab }))
);
const AdminPaymentsHubTab = lazyWithRetry(() =>
  import('./admin/AdminPaymentsHubTab').then((m) => ({ default: m.AdminPaymentsHubTab }))
);
const AdminQueriesInboxTab = lazyWithRetry(() =>
  import('./admin/AdminQueriesInboxTab').then((m) => ({ default: m.AdminQueriesInboxTab }))
);
const AdminReferralsTab = lazyWithRetry(() =>
  import('./admin/AdminReferralsTab').then((m) => ({ default: m.AdminReferralsTab }))
);
const AdminSheetAccessPanel = lazyWithRetry(() =>
  import('./admin/AdminSheetAccessPanel').then((m) => ({ default: m.AdminSheetAccessPanel }))
);
const AdminSyncStatusTab = lazyWithRetry(() =>
  import('./admin/AdminSyncStatusTab').then((m) => ({ default: m.AdminSyncStatusTab }))
);
const AdminUpscTreeTab = lazyWithRetry(() =>
  import('./admin/AdminUpscTreeTab').then((m) => ({ default: m.AdminUpscTreeTab }))
);
const AdminUsersTab = lazyWithRetry(() =>
  import('./admin/AdminUsersTab').then((m) => ({ default: m.AdminUsersTab }))
);

function AdminTabSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading section">
      <div className="h-8 w-56 rounded-[10px] sv-shimmer" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="h-24 rounded-[12px] sv-shimmer" />
        <div className="h-24 rounded-[12px] sv-shimmer" />
        <div className="h-24 rounded-[12px] sv-shimmer" />
      </div>
      <div className="h-64 rounded-[12px] sv-shimmer" />
    </div>
  );
}

export type AdminTabId =
  | 'sync_status'
  | 'access_expiry'
  | 'error_flags'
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
  | 'contact_links'
  | 'appearance';

type SimpleNavGroupId =
  | 'overview'
  | 'feature_switches'
  | 'exams_group'
  | 'passes_pay_group'
  | 'users_group'
  | 'feed_support_group'
  | 'contact_links'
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
  googleProduct?: 'Google Sheets' | 'Google Drive' | 'Google Docs' | 'Google Calendar';
}

interface SimpleNavItem {
  id: SimpleNavGroupId;
  label: string;
  icon: typeof LayoutDashboard;
  section?: 'Content' | 'Money' | 'People & Alerts' | 'Site';
  tabs: SimpleTabDef[];
}

function normalizeInitialTab(tab?: AdminTabId): AdminTabId | undefined {
  if (tab === 'manual_qr') return 'payments_ledger';
  return tab;
}

const SIMPLE_NAV_ITEMS: SimpleNavItem[] = [
  {
    id: 'overview',
    label: 'Google Hub & Home',
    icon: LayoutDashboard,
    tabs: [
      {
        id: 'overview',
        label: 'Google Hub & Home',
        helperText: 'Direct links to Google Sheets, Drive, Docs & Calendar in scorevault47@gmail.com plus website stats.',
        keywords: ['dashboard', 'summary', 'stats', 'revenue', 'start', 'home', 'overview', 'google', 'hub', 'sheet', 'drive', 'docs', 'calendar'],
        icon: LayoutDashboard,
        requiredPerms: ['view_overview'],
        googleProduct: 'Google Sheets',
      },
    ],
  },
  {
    id: 'exams_group',
    label: 'Content',
    icon: Layers,
    section: 'Content',
    tabs: [
      {
        id: 'upsc_tree',
        label: 'Manage Exams',
        helperText: 'Create exams or sub-exams and link them to your Master Google Sheet & Drive.',
        keywords: ['exam', 'sub', 'create', 'test', 'mock', 'question', 'sheet', 'google', 'drive', 'sync', 'subject', 'upsc', 'bank', 'tree'],
        icon: Layers,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        googleProduct: 'Google Sheets',
      },
      {
        id: 'active_recall',
        label: 'Memory Games',
        helperText: 'Active Recall flashcards and decks synced directly from Google Sheets.',
        keywords: ['recall', 'flashcard', 'game', 'quiz', 'memory', 'practice', 'sheet'],
        icon: Brain,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        googleProduct: 'Google Sheets',
      },
      {
        id: 'free_mocks',
        label: 'Free Sample Tests',
        helperText: 'Choose which tests any signed-in student can try for free.',
        keywords: ['free', 'sample', 'demo', 'trial', 'open'],
        icon: PlayCircle,
        requiredPerms: ['manage_curriculum', 'manage_appearance'],
        googleProduct: 'Google Sheets',
      },
    ],
  },
  {
    id: 'passes_pay_group',
    label: 'Money',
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
    label: 'People & Alerts',
    icon: Users,
    section: 'People & Alerts',
    tabs: [
      {
        id: 'users',
        label: 'Students',
        helperText: 'Google-Sheet-driven student access, QR pass codes, and expiry reminders.',
        keywords: ['user', 'student', 'account', 'grant', 'block', 'ban', 'email', 'member', 'sheet', 'expiry', 'pass'],
        icon: Users,
        requiredPerms: ['manage_users'],
        googleProduct: 'Google Sheets',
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
      {
        id: 'banners',
        label: 'Notifications',
        helperText: 'Create entry popups, top bars, urgent alerts, corner cards, and bell notifications.',
        keywords: ['notification', 'popup', 'alert', 'banner', 'bell', 'push', 'post', 'announcement', 'offer', 'welcome'],
        icon: Bell,
        requiredPerms: ['manage_banners', 'manage_appearance', 'manage_calendar'],
        googleProduct: 'Google Calendar',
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
        helperText: 'Draft answers in Google Docs or update common student FAQs shown on the Help page.',
        keywords: ['faq', 'question', 'answer', 'help', 'guide', 'docs'],
        icon: HelpCircle,
        requiredPerms: ['manage_chatbot', 'manage_appearance'],
        googleProduct: 'Google Docs',
      },
    ],
  },
  {
    id: 'appearance',
    label: 'Site',
    icon: SlidersHorizontal,
    section: 'Site',
    tabs: [
      {
        id: 'contact_links',
        label: 'Contact & Social',
        helperText: 'Manage email, phone, website, and social links in one screen.',
        keywords: ['contact', 'social', 'instagram', 'telegram', 'facebook', 'youtube', 'whatsapp', 'twitter', 'linkedin', 'email', 'phone', 'website', 'link'],
        icon: Share2,
        requiredPerms: ['manage_appearance'],
      },
      {
        id: 'feature_switches',
        label: 'Features On/Off',
        helperText: 'Turn whole sections of the website on or off without deleting any data.',
        keywords: ['switch', 'toggle', 'enable', 'disable', 'hide', 'show', 'feature', 'module', 'maintenance'],
        icon: SlidersHorizontal,
        requiredPerms: ['manage_appearance', 'manage_plans', 'manage_users'],
      },
      {
        id: 'appearance',
        label: 'Website Settings',
        helperText: 'Edit the website name, logo, colors, and legal policy notes.',
        keywords: ['site', 'setting', 'logo', 'brand', 'color', 'theme', 'policy', 'terms', 'privacy', 'footer', 'docs'],
        icon: Palette,
        requiredPerms: ['manage_appearance'],
        googleProduct: 'Google Docs',
      },
    ],
  },
];

const QUICK_GUIDE_STEPS = [
  {
    step: '1',
    title: 'Connect your Master Google Sheet',
    desc: 'Go to Courses & Tests to connect your Sheet URL; buttons, exams, tests, and access sync automatically.',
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
          if (!import.meta.env.VITE_GOOGLE_MAPS_API_KEY) return false;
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
    if (normalized === 'sync_status' || normalized === 'access_expiry' || normalized === 'error_flags') {
      return normalized;
    }
    if (normalized && flatAllowedTabs.some((t) => t.id === normalized)) return normalized;
    return 'sync_status';
  });
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [navQuery, setNavQuery] = useState('');
  const [showQuickGuide, setShowQuickGuide] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [masterSheetConfig, setMasterSheetConfig] = useState<MasterSheetConfig | null>(null);

  const refreshMasterConfig = useCallback(async () => {
    try {
      const cfg = await fetchMasterSheetConfig();
      setMasterSheetConfig(cfg);
    } catch {
      // Keep last known config gracefully
    }
  }, []);

  useEffect(() => {
    void refreshMasterConfig();
  }, [refreshMasterConfig]);

  const matchingTabs = useMemo(() => {
    const q = navQuery.trim().toLowerCase();
    if (!q) return [];
    return flatAllowedTabs.filter((tab) => {
      if (tab.label.toLowerCase().includes(q)) return true;
      if (tab.helperText.toLowerCase().includes(q)) return true;
      if (tab.googleProduct && tab.googleProduct.toLowerCase().includes(q)) return true;
      return tab.keywords.some((kw) => kw.includes(q));
    });
  }, [flatAllowedTabs, navQuery]);

  const homeTaskCards = useMemo(
    () => flatAllowedTabs.filter((t) => t.id !== 'overview'),
    [flatAllowedTabs]
  );

  const isPrimaryTab =
    activeTab === 'sync_status' ||
    activeTab === 'access_expiry' ||
    activeTab === 'error_flags' ||
    activeTab === 'overview';

  useEffect(() => {
    const normalized = normalizeInitialTab(initialTab);
    if (normalized === 'sync_status' || normalized === 'access_expiry' || normalized === 'error_flags') {
      setActiveTab(normalized);
      return;
    }
    if (normalized && flatAllowedTabs.some((t) => t.id === normalized)) {
      setActiveTab(normalized);
    }
  }, [initialTab, flatAllowedTabs]);

  useEffect(() => {
    if (isPrimaryTab) return;
    if (flatAllowedTabs.length === 0) return;
    if (!flatAllowedTabs.some((t) => t.id === activeTab)) {
      setActiveTab('sync_status');
    }
  }, [flatAllowedTabs, activeTab, isPrimaryTab]);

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

  // Fast background auto-sync for the connected Master Google Sheet while Admin Panel is open & visible
  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;
    let inFlight = false;
    let pollMs = 20000;

    const tick = async () => {
      if (cancelled || inFlight) return;
      if (
        typeof document !== 'undefined' &&
        (document.visibilityState !== 'visible' || document.body.classList.contains('sv-test-active'))
      ) {
        timerId = window.setTimeout(() => void tick(), pollMs);
        return;
      }
      inFlight = true;
      try {
        const cfg = await fetchMasterSheetConfig();
        if (cancelled) return;
        setMasterSheetConfig(cfg);
        const clampedSec = Math.max(15, Math.min(300, Number(cfg.autoSyncIntervalSeconds) || 20));
        pollMs = clampedSec * 1000;
        const hasSources = Boolean(
          cfg.sheetUrlOrId?.trim() || (Array.isArray(cfg.examSources) && cfg.examSources.length > 0)
        );
        const isPaused = Boolean(
          cfg.autoSyncPausedUntil && Date.parse(cfg.autoSyncPausedUntil) > Date.now()
        );
        if (cfg.autoSyncEnabled && hasSources && !isPaused) {
          setSyncIndicatorState('syncing');
          const res = await triggerSheetAutoSync({ force: false });
          if (!res.paused) {
            setSyncIndicatorState('synced', res.lastSyncedAt);
          } else {
            setSyncIndicatorState('synced');
          }
        }
      } catch {
        setSyncIndicatorState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      } finally {
        inFlight = false;
        if (!cancelled) {
          timerId = window.setTimeout(() => void tick(), pollMs);
        }
      }
    };

    timerId = window.setTimeout(() => void tick(), 4000);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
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
      className="notranslate w-full h-full min-h-0 flex flex-col items-stretch overflow-hidden bg-[var(--sv-canvas)] relative"
    >
      {/* MINIMAL 3-TAB TOP BAR */}
      <header className="shrink-0 z-20 bg-[#0A1020] text-white border-b border-slate-800 px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-6xl w-full mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Left: Identity + Back */}
          <div className="flex items-center justify-between md:justify-start gap-3 min-w-0">
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-slate-100 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Website
            </button>
            <div className="flex items-center gap-2 min-w-0">
              {adminAccess.isRootOwner || adminAccess.level === 0 ? (
                <Crown className="w-4 h-4 text-[#FACC15] shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#FACC15] shrink-0" />
              )}
              <span className="text-xs font-extrabold tracking-tight truncate">
                Score Vault Admin
              </span>
              <span className="hidden sm:inline text-[11px] font-mono text-slate-400 truncate max-w-[180px]">
                {tierMeta.shortBadge}
              </span>
            </div>
          </div>

          {/* Center: 4 Clean Tabs (3 Core + Google Hub) */}
          <nav
            aria-label="Primary admin tabs"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/10 overflow-x-auto max-w-full"
          >
            {(
              [
                { id: 'sync_status' as const, label: 'Sync & Exams', icon: RefreshCw },
                { id: 'access_expiry' as const, label: 'Access/Expiry', icon: Users },
                { id: 'error_flags' as const, label: 'Error Flags', icon: Flag },
                { id: 'overview' as const, label: 'Google Hub', icon: LayoutDashboard },
              ]
            ).map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    selectTab(tab.id);
                    setAdvancedOpen(false);
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[#FACC15] text-[#050914]'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Right: Collapsed Advanced Drawer Trigger */}
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAdvancedOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                advancedOpen || !isPrimaryTab
                  ? 'border-[#FACC15] bg-[#FACC15]/15 text-[#FACC15]'
                  : 'border-white/20 bg-white/5 hover:bg-white/10 text-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              More Tools
            </button>
          </div>
        </div>
      </header>

      {/* Secondary Sub-View Banner when an item from More Tools drawer is open */}
      {!isPrimaryTab && (
        <div className="shrink-0 bg-[var(--sv-surface)] border-b border-[var(--sv-border)] px-4 sm:px-6 lg:px-8 py-2">
          <div className="max-w-6xl w-full mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => selectTab('sync_status')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[var(--sv-ink-muted)] hover:text-[var(--sv-ink)] cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Sync &amp; Exams
              </button>
              <span className="text-slate-300 dark:text-slate-700 text-xs">/</span>
              <span className="text-xs font-extrabold text-[#0F172A] dark:text-white truncate">
                {activeTabDef?.label || activeNavItem?.label || 'Advanced'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* COLLAPSED ADVANCED DRAWER */}
      <AnimatePresence>
        {advancedOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setAdvancedOpen(false)}
              className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px]"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 280 }}
              aria-label="Advanced admin settings drawer"
              className="fixed top-0 right-0 bottom-0 z-50 w-80 max-w-[92vw] bg-[#0F172A] text-slate-200 border-l border-slate-800 shadow-2xl flex flex-col"
            >
              <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-white">More Tools</p>
                  <p className="text-[11px] text-slate-400 truncate">
                    Exams, passes, team &amp; settings
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAdvancedOpen(false)}
                  aria-label="Close advanced drawer"
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-3.5 pt-3 pb-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={navQuery}
                    onChange={(e) => setNavQuery(e.target.value)}
                    placeholder="Find a tool..."
                    className="w-full h-8 pl-8 pr-7 rounded-lg bg-white/8 border border-white/10 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-[#FACC15]"
                  />
                  {navQuery && (
                    <button
                      type="button"
                      onClick={() => setNavQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <nav className="sv-scroll-pane flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-3">
                {navQuery.trim() ? (
                  matchingTabs.length === 0 ? (
                    <p className="text-xs text-slate-400 px-3 py-6 text-center">
                      No tool matches &ldquo;{navQuery.trim()}&rdquo;.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {matchingTabs.map((tab) => {
                        const TabIcon = tab.icon;
                        const isSelected = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              selectTab(tab.id);
                              setNavQuery('');
                              setAdvancedOpen(false);
                            }}
                            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-bold cursor-pointer ${
                              isSelected
                                ? 'bg-[#FACC15] text-[#0F172A]'
                                : 'text-slate-200 hover:bg-white/10'
                            }`}
                          >
                            <TabIcon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{tab.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )
                ) : (
                  allowedNavItems
                    .filter((item) => item.id !== 'overview')
                    .map((item) => (
                    <div key={item.id} className="space-y-1">
                      <p className="px-3 pt-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {item.section || item.label}
                      </p>
                      {item.tabs.map((tab) => {
                        const TabIcon = tab.icon;
                        const isSelected = activeTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              selectTab(tab.id);
                              setAdvancedOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs font-semibold cursor-pointer ${
                              isSelected
                                ? 'bg-[#FACC15] text-[#050914] font-bold'
                                : 'text-slate-200 hover:bg-white/10'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <TabIcon className="w-4 h-4 shrink-0 opacity-80" />
                              <span className="min-w-0 flex flex-col">
                                <span className="truncate">{tab.label}</span>
                                {tab.googleProduct && (
                                  <span
                                    className={`text-[10px] font-mono font-normal truncate ${
                                      isSelected ? 'text-[#050914]/75' : 'text-emerald-300/80'
                                    }`}
                                  >
                                    {tab.googleProduct}
                                  </span>
                                )}
                              </span>
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 opacity-50 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  ))
                )}
              </nav>

              <div className="p-3 border-t border-white/10 shrink-0 text-[11px] font-mono text-slate-400 truncate">
                {adminAccess.email}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* MAIN ADMIN CONTENT */}
      <main className="flex-1 min-w-0 h-full min-h-0 flex flex-col overflow-hidden">
        <div
          ref={adminScrollRef}
          className="sv-scroll-pane flex-1 min-h-0 overflow-y-auto overscroll-contain"
        >
          <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.12, ease: [0.16, 1, 0.3, 1] }}
            >
              <Suspense fallback={<AdminTabSkeleton />}>
                {activeTab === 'sync_status' && (
                  <AdminSyncStatusTab
                    adminAccess={adminAccess}
                    tests={tests}
                    upscNodes={upscNodes}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'access_expiry' && (
                  <AdminSheetAccessPanel onNotify={notify} />
                )}

                {activeTab === 'error_flags' && (
                  <AdminErrorFlagsTab
                    adminEmail={adminAccess.email}
                    tests={tests}
                    upscNodes={upscNodes}
                    onNotify={notify}
                  />
                )}

                {activeTab === 'overview' && (
                  <div className="space-y-6">
                    <GoogleWorkspaceHubCard
                      masterConfig={masterSheetConfig}
                      onRefreshConfig={refreshMasterConfig}
                      onOpenExamSheetsTab={() => selectTab('upsc_tree')}
                      onNotify={notify}
                    />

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
                      <section className="sv-card px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold text-[var(--sv-ink)]">
                            Payment Methods
                          </h3>
                          <p className="text-xs text-[var(--sv-ink-muted)] mt-0.5">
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
                            className="px-3 py-2 rounded-lg border border-[var(--sv-border)] text-xs font-bold text-[var(--sv-ink)] hover:bg-[var(--sv-surface-soft)] cursor-pointer whitespace-nowrap shrink-0"
                          >
                            View Orders
                          </button>
                        </div>
                      </section>
                    )}

                    {/* All Admin Tools — Clearly Labeled with Google Product Owner */}
                    {homeTaskCards.length > 0 && (
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-[var(--sv-ink)]">
                              All Admin Controls &amp; Where They Live
                            </h3>
                            <p className="text-xs text-[var(--sv-ink-muted)] mt-0.5">
                              Tools backed by Google Sheets, Docs, or Calendar are labeled clearly so you always know where to edit.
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
                                className="group text-left rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)] hover:border-[#0F766E] dark:hover:border-[#FACC15] px-4 py-3.5 transition-colors cursor-pointer flex items-start gap-3"
                              >
                                <div className="w-9 h-9 rounded-lg bg-[var(--sv-surface-soft)] text-[#0F766E] dark:text-[#FACC15] flex items-center justify-center shrink-0">
                                  <Icon className="w-4 h-4" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-sm font-bold text-[var(--sv-ink)] truncate">
                                      {tab.label}
                                    </span>
                                    <ChevronRight className="w-3.5 h-3.5 text-[var(--sv-ink-muted)] group-hover:text-[#0F766E] dark:group-hover:text-[#FACC15] shrink-0 transition-transform group-hover:translate-x-0.5" />
                                  </div>
                                  {tab.googleProduct && (
                                    <p className="text-[10px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                                      Synced with {tab.googleProduct}
                                    </p>
                                  )}
                                  <p className="text-xs text-[var(--sv-ink-muted)] mt-0.5 leading-snug line-clamp-2">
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

                {activeTab === 'contact_links' && (
                  <AdminContactLinksTab siteSettings={siteSettings} onNotify={notify} />
                )}

                {activeTab === 'appearance' && (
                  <AdminAppearanceTab
                    siteSettings={siteSettings}
                    tests={tests}
                    upscNodes={upscNodes}
                    onNotify={notify}
                  />
                )}
              </Suspense>
            </motion.div>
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
