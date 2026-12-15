import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Brain,
  Calendar,
  CheckCircle2,
  Crown,
  Gift,
  GitBranch,
  HelpCircle,
  Inbox,
  Layers,
  LayoutDashboard,
  MapPin,
  Megaphone,
  MessageCircle,
  Palette,
  PenLine,
  QrCode,
  Radio,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Ticket,
  Users,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { FIXED_BANKING_PRICING_PLANS } from '../data/scoreVaultCatalog';
import { pricingPlanToPassPlan } from '../lib/accessControl';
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
import { AdminAutoBatchGeneratorTab } from './admin/AdminAutoBatchGeneratorTab';
import { AdminBannersTab } from './admin/AdminBannersTab';
import { AdminCalendarScheduleTab } from './admin/AdminCalendarScheduleTab';
import { AdminCommentsTab } from './admin/AdminCommentsTab';
import { AdminCouponsTab } from './admin/AdminCouponsTab';
import { AdminFaqManagerTab } from './admin/AdminFaqManagerTab';
import { AdminFreeMocksTab } from './admin/AdminFreeMocksTab';
import { AdminHierarchyTab } from './admin/AdminHierarchyTab';
import { AdminLocationsTab } from './admin/AdminLocationsTab';
import { AdminManualQrTab } from './admin/AdminManualQrTab';
import { AdminOverviewTab } from './admin/AdminOverviewTab';
import { AdminPassPlansTab } from './admin/AdminPassPlansTab';
import { AdminPaymentsTab } from './admin/AdminPaymentsTab';
import { AdminPushNotificationsTab } from './admin/AdminPushNotificationsTab';
import { AdminQueriesInboxTab } from './admin/AdminQueriesInboxTab';
import { AdminQuestionStudioTab } from './admin/AdminQuestionStudioTab';
import { AdminReferralsTab } from './admin/AdminReferralsTab';
import { AdminUpscTreeTab } from './admin/AdminUpscTreeTab';
import { AdminUsersTab } from './admin/AdminUsersTab';

export type AdminTabId =
  | 'overview'
  | 'hub_buttons'
  | 'upsc_tree'
  | 'question_studio'
  | 'batch_generator'
  | 'free_mocks'
  | 'active_recall'
  | 'active_recall_create'
  | 'active_recall_tree'
  | 'test_calendar'
  | 'ai_architect'
  | 'curriculum'
  | 'questions'
  | 'ai_factory'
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

type AdminWorkspaceId =
  | 'overview'
  | 'content'
  | 'commerce'
  | 'users_team'
  | 'support'
  | 'site';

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

interface SubTabDef {
  id: AdminTabId;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  requiredPerms: AdminPermission[];
  rootOwnerOnly?: boolean;
  keywords: string;
}

interface WorkspaceDef {
  id: AdminWorkspaceId;
  title: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
  tabs: SubTabDef[];
}

function normalizeInitialTab(tab?: AdminTabId): AdminTabId | undefined {
  if (!tab) return undefined;
  if (tab === 'active_recall_create' || tab === 'active_recall_tree' || tab === 'hub_buttons') {
    return 'active_recall';
  }
  if (tab === 'questions' || tab === 'ai_factory') {
    return 'question_studio';
  }
  if (tab === 'curriculum' || tab === 'ai_architect') {
    return 'upsc_tree';
  }
  return tab;
}

const ADMIN_WORKSPACES: WorkspaceDef[] = [
  {
    id: 'overview',
    title: 'Overview',
    subtitle: 'Live stats & health',
    icon: LayoutDashboard,
    tabs: [
      {
        id: 'overview',
        label: 'Overview',
        shortLabel: 'Overview',
        icon: LayoutDashboard,
        requiredPerms: ['view_overview'],
        keywords: 'overview summary stats revenue students live analytics',
      },
    ],
  },
  {
    id: 'content',
    title: 'Exams & Content',
    subtitle: 'Tests, free mocks, recall & calendar',
    icon: Layers,
    tabs: [
      {
        id: 'upsc_tree',
        label: 'Exam Tree & Tests',
        shortLabel: 'Exam Tree',
        icon: Layers,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'exams banking upsc ssc pyq sections mock tests ai csv upload manual',
      },
      {
        id: 'question_studio',
        label: 'Question Creation Studio',
        shortLabel: 'Question Studio',
        icon: PenLine,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'question studio create ai csv json paste text pdf excel sheets manual upload loading bar progress',
      },
      {
        id: 'batch_generator',
        label: 'Auto Test Generator',
        shortLabel: 'Auto Generator',
        icon: Sparkles,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'zero touch automated bulk batch queue generator gemini draft review publish pyq sectional full length',
      },
      {
        id: 'free_mocks',
        label: 'Free Mocks',
        shortLabel: 'Free Mocks',
        icon: Radio,
        requiredPerms: ['manage_curriculum', 'manage_appearance'],
        keywords: 'free sample mock monthly all india live schedule test window',
      },
      {
        id: 'active_recall',
        label: 'Active Recall',
        shortLabel: 'Active Recall',
        icon: Brain,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'active recall games crossword puzzle flashcards match pairs cloze ai',
      },
      {
        id: 'test_calendar',
        label: 'Exam Calendar',
        shortLabel: 'Calendar',
        icon: Calendar,
        requiredPerms: ['manage_calendar'],
        keywords: 'calendar schedule exam dates events reminders',
      },
    ],
  },
  {
    id: 'commerce',
    title: 'Passes, Coupons & Referrals',
    subtitle: 'Pricing, promo codes, invites & payments',
    icon: Ticket,
    tabs: [
      {
        id: 'plans',
        label: 'Exam Passes',
        shortLabel: 'Exam Passes',
        icon: Ticket,
        requiredPerms: ['manage_plans'],
        keywords: 'pricing plans pass courses checkout grant revoke unlock',
      },
      {
        id: 'manual_qr',
        label: 'Manual QR & Access',
        shortLabel: 'Manual QR',
        icon: QrCode,
        requiredPerms: ['manage_plans', 'manage_users'],
        keywords: 'manual qr code upi utr payment verification grant access add user razorpay toggle',
      },
      {
        id: 'coupons',
        label: 'Discount Coupons',
        shortLabel: 'Coupons',
        icon: Tag,
        requiredPerms: ['manage_coupons'],
        keywords: 'discount coupon promo voucher code offer percentage flat off',
      },
      {
        id: 'referrals',
        label: 'Refer a Friend',
        shortLabel: 'Referrals',
        icon: Gift,
        requiredPerms: ['manage_referrals', 'manage_plans', 'manage_coupons'],
        keywords: 'refer friend invite referral code whatsapp sms wallet reward bonus',
      },
      {
        id: 'payments_ledger',
        label: 'Payments & Fuel',
        shortLabel: 'Payments',
        icon: Zap,
        requiredPerms: ['view_overview', 'manage_users', 'manage_plans'],
        keywords: 'payments razorpay revenue ledger subscriptions donations vault fuel',
      },
    ],
  },
  {
    id: 'users_team',
    title: 'Users & Team',
    subtitle: 'Students, admin roles & live map',
    icon: Users,
    tabs: [
      {
        id: 'users',
        label: 'Students',
        shortLabel: 'Students',
        icon: Users,
        requiredPerms: ['manage_users'],
        keywords: 'students learners accounts pass email history',
      },
      {
        id: 'hierarchy',
        label: 'Team & Roles',
        shortLabel: 'Team & Roles',
        icon: GitBranch,
        requiredPerms: ['manage_team'],
        keywords: 'sub admin permissions tree roles audit logs team hierarchy',
      },
      {
        id: 'locations',
        label: 'Live Map',
        shortLabel: 'Live Map',
        icon: MapPin,
        requiredPerms: ['view_user_locations'],
        keywords: 'map live location country city global world',
      },
    ],
  },
  {
    id: 'support',
    title: 'Support & Alerts',
    subtitle: 'Queries, FAQs, push alerts & notices',
    icon: Inbox,
    tabs: [
      {
        id: 'queries_inbox',
        label: 'Queries Inbox',
        shortLabel: 'Queries',
        icon: Inbox,
        requiredPerms: ['manage_users', 'manage_chatbot', 'manage_appearance'],
        keywords: 'support query report ticket reference id inbox resolved',
      },
      {
        id: 'faq_manager',
        label: 'FAQs',
        shortLabel: 'FAQs',
        icon: HelpCircle,
        requiredPerms: ['manage_chatbot', 'manage_appearance'],
        keywords: 'faq drawer sidebar questions answers help',
      },
      {
        id: 'push_alerts',
        label: 'Push Alerts',
        shortLabel: 'Push Alerts',
        icon: BellRing,
        requiredPerms: ['manage_calendar', 'manage_appearance'],
        keywords: 'push alert notification announcement broadcast bell',
      },
      {
        id: 'banners',
        label: 'Notices',
        shortLabel: 'Notices',
        icon: Megaphone,
        requiredPerms: ['manage_banners'],
        keywords: 'announcement ticker banner notice strip',
      },
      {
        id: 'comments',
        label: 'Feedback & Comments',
        shortLabel: 'Feedback',
        icon: MessageCircle,
        requiredPerms: ['manage_curriculum', 'manage_questions', 'manage_users'],
        keywords: 'feedback reviews comments replies moderation',
      },
    ],
  },
  {
    id: 'site',
    title: 'Site & Policies',
    subtitle: 'Brand, hero & legal settings',
    icon: Palette,
    tabs: [
      {
        id: 'appearance',
        label: 'Brand, Hero & Policies',
        shortLabel: 'Site & Policies',
        icon: Palette,
        requiredPerms: ['manage_appearance'],
        keywords: 'hero tagline branding business policy terms privacy refund udyam settings',
      },
    ],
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
}: AdminControlPanelProps) {
  const permSet = useMemo(() => new Set(adminAccess.permissions), [adminAccess.permissions]);
  const [navSearch, setNavSearch] = useState('');

  const isOwnerLevel = adminAccess.isRootOwner || adminAccess.level === 0;
  const canEditCalendar = isOwnerLevel || permSet.has('manage_calendar');

  // Merge fixed banking pricing plans, live admin pricing plans, and legacy pass plans
  // so Admin Discount Coupons sees the exact same passes students see in Checkout.
  const mergedCouponPlans = useMemo<PassPlan[]>(() => {
    const byId = new Map<string, PassPlan>();
    FIXED_BANKING_PRICING_PLANS.forEach((plan) => {
      byId.set(plan.id, pricingPlanToPassPlan(plan));
    });
    pricingPlans.forEach((plan) => {
      byId.set(plan.id, pricingPlanToPassPlan(plan));
    });
    passPlans.forEach((plan) => {
      if (!byId.has(plan.id)) {
        byId.set(plan.id, plan);
      }
    });
    return Array.from(byId.values()).sort((a, b) => a.priceInr - b.priceInr);
  }, [pricingPlans, passPlans]);

  const allowedWorkspaces = useMemo(() => {
    return ADMIN_WORKSPACES.map((ws) => ({
      ...ws,
      tabs: ws.tabs.filter((tab) => {
        if (tab.rootOwnerOnly) {
          return adminAccess.isRootOwner;
        }
        if (tab.id === 'locations') {
          return (
            isOwnerLevel ||
            (siteSettings.allowAdminsViewUserLocations === true &&
              permSet.has('view_user_locations'))
          );
        }
        return isOwnerLevel || tab.requiredPerms.some((p) => permSet.has(p));
      }),
    })).filter((ws) => ws.tabs.length > 0);
  }, [
    adminAccess.isRootOwner,
    isOwnerLevel,
    permSet,
    siteSettings.allowAdminsViewUserLocations,
  ]);

  const flatAllowedTabs = useMemo(
    () =>
      allowedWorkspaces.flatMap((ws) =>
        ws.tabs.map((tab) => ({ ...tab, workspaceId: ws.id, workspaceTitle: ws.title }))
      ),
    [allowedWorkspaces]
  );

  const [activeTab, setActiveTab] = useState<AdminTabId>(() => {
    const normalized = normalizeInitialTab(initialTab);
    if (normalized && flatAllowedTabs.some((t) => t.id === normalized)) {
      return normalized;
    }
    return flatAllowedTabs[0]?.id || 'overview';
  });

  const [lastTabByWorkspace, setLastTabByWorkspace] = useState<
    Partial<Record<AdminWorkspaceId, AdminTabId>>
  >({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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

  const activeWorkspace = useMemo(() => {
    return (
      allowedWorkspaces.find((ws) => ws.tabs.some((t) => t.id === activeTab)) ||
      allowedWorkspaces[0]
    );
  }, [allowedWorkspaces, activeTab]);

  const activeSubTab = useMemo(() => {
    return activeWorkspace?.tabs.find((t) => t.id === activeTab) || activeWorkspace?.tabs[0];
  }, [activeWorkspace, activeTab]);

  const adminScrollRef = useRef<HTMLDivElement | null>(null);

  const selectTab = useCallback(
    (tabId: AdminTabId) => {
      const normalized = normalizeInitialTab(tabId) || tabId;
      const targetWs = allowedWorkspaces.find((ws) => ws.tabs.some((t) => t.id === normalized));
      if (!targetWs) return;
      setActiveTab(normalized);
      setLastTabByWorkspace((prev) => ({ ...prev, [targetWs.id]: normalized }));
      adminScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [allowedWorkspaces]
  );

  const selectWorkspace = useCallback(
    (wsId: AdminWorkspaceId) => {
      const ws = allowedWorkspaces.find((item) => item.id === wsId);
      if (!ws || ws.tabs.length === 0) return;
      const remembered = lastTabByWorkspace[wsId];
      const nextTab =
        remembered && ws.tabs.some((t) => t.id === remembered) ? remembered : ws.tabs[0].id;
      setActiveTab(nextTab);
      setLastTabByWorkspace((prev) => ({ ...prev, [wsId]: nextTab }));
      adminScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [allowedWorkspaces, lastTabByWorkspace]
  );

  const searchMatches = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    if (!q) return [];
    return flatAllowedTabs.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.workspaceTitle.toLowerCase().includes(q) ||
        t.keywords.toLowerCase().includes(q)
    );
  }, [flatAllowedTabs, navSearch]);

  const unrepliedCommentsCount = useMemo(
    () => comments.filter((c) => !c.facultyReply?.trim()).length,
    [comments]
  );

  const upscTestsCount = useMemo(
    () => upscNodes.filter((n) => n.nodeType === 'test').length,
    [upscNodes]
  );

  const publishedTestsCount = useMemo(
    () => upscTestsCount || tests.filter((t) => t.isPublished).length,
    [upscTestsCount, tests]
  );

  const activePlansCount = useMemo(
    () => mergedCouponPlans.filter((p) => p.isActive).length,
    [mergedCouponPlans]
  );

  const activeCouponsCount = useMemo(
    () => coupons.filter((c) => c.isActive).length,
    [coupons]
  );

  const activePassHoldersCount = useMemo(() => {
    const now = Date.now();
    return users.filter((u) => u.validUntil && u.validUntil.toMillis() > now).length;
  }, [users]);

  const totalRevenueInr = useMemo(() => {
    const ledgerTotal = payments.reduce((sum, p) => sum + (Number(p.amountINR) || 0), 0);
    if (ledgerTotal > 0) return ledgerTotal;
    return passes.reduce((sum, p) => sum + (Number(p.amountInr) || 0), 0);
  }, [payments, passes]);

  const vaultFuelPayments = useMemo(
    () => payments.filter((p) => p.paymentType === 'vault_fuel'),
    [payments]
  );

  const totalVaultFuelInr = useMemo(
    () =>
      vaultFuelPayments.reduce((sum, p) => sum + (Number(p.amountINR) || 0), 0) +
      donations.reduce((sum, d) => sum + (Number(d.amountInr) || 0), 0),
    [vaultFuelPayments, donations]
  );

  const tabCountMap: Partial<Record<AdminTabId, number>> = useMemo(
    () => ({
      upsc_tree: upscTestsCount,
      active_recall: activeRecallGames.length,
      plans: activePlansCount,
      coupons: activeCouponsCount,
      referrals: referrals.length,
      payments_ledger: payments.length,
      users: users.length,
      hierarchy: hierarchyMembers.length,
      banners: banners.filter((b) => b.isActive).length,
      comments: unrepliedCommentsCount || comments.length,
    }),
    [
      upscTestsCount,
      activeRecallGames.length,
      activePlansCount,
      activeCouponsCount,
      referrals.length,
      payments.length,
      users.length,
      hierarchyMembers.length,
      banners,
      unrepliedCommentsCount,
      comments.length,
    ]
  );

  const workspaceCountMap: Partial<Record<AdminWorkspaceId, { value: number; alert?: boolean }>> =
    useMemo(
      () => ({
        content: { value: publishedTestsCount },
        commerce: { value: activeCouponsCount + activePlansCount },
        users_team: { value: users.length },
        support:
          unrepliedCommentsCount > 0
            ? { value: unrepliedCommentsCount, alert: true }
            : undefined,
      }),
      [publishedTestsCount, activeCouponsCount, activePlansCount, users.length, unrepliedCommentsCount]
    );

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // Permanently lock Admin Panel UI to English while mounted; restore student language on exit
  useEffect(() => {
    setAdminTranslationLock(true);
    return () => {
      setAdminTranslationLock(false);
    };
  }, []);

  return (
    <div
      lang="en"
      translate="no"
      data-admin-panel="true"
      className="notranslate w-full h-full min-h-0 flex flex-col lg:flex-row items-stretch overflow-hidden bg-[#FFFDF7] dark:bg-slate-950"
    >
      {/* UNIFIED DESKTOP ADMIN RAIL — INDEPENDENT SCROLL CONTAINER */}
      <aside
        className="hidden lg:flex lg:flex-col w-68 shrink-0 h-full min-h-0 overflow-hidden bg-[#0F172A] text-slate-200 border-r border-slate-800 z-20"
        aria-label="Admin navigation"
      >
        {(() => {
          const tierMeta = getGovernanceTierMeta(
            adminAccess.isRootOwner ? 0 : adminAccess.level,
            Boolean(adminAccess.isPrimaryFounder)
          );
          return (
            <div className="px-5 py-4 border-b border-white/10 space-y-3 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-white tracking-tight">
                  {adminAccess.isRootOwner || adminAccess.level === 0 ? (
                    <Crown className="w-4 h-4 text-[#FACC15] shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-[#FACC15] shrink-0" />
                  )}
                  {tierMeta.shortBadge}
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white/10 text-[#FACC15] truncate max-w-[110px]">
                  {tierMeta.tierLabel}
                </span>
              </div>

              <p className="text-[11px] font-mono text-slate-400 truncate">{adminAccess.email}</p>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={navSearch}
                  onChange={(e) => setNavSearch(e.target.value)}
                  placeholder="Jump to control..."
                  className="w-full pl-8 pr-8 py-1.5 text-xs bg-white/8 text-white placeholder:text-slate-400 border border-white/10 rounded-lg focus:outline-none focus:border-[#FACC15]"
                />
                {navSearch && (
                  <button
                    type="button"
                    onClick={() => setNavSearch('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        <nav className="sv-scroll-pane flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-4 space-y-1.5">
          {navSearch.trim() ? (
            searchMatches.length === 0 ? (
              <p className="px-3 py-5 text-xs text-slate-400 text-center">
                No controls match &ldquo;{navSearch}&rdquo;
              </p>
            ) : (
              <div className="space-y-1">
                {searchMatches.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        selectTab(item.id);
                        setNavSearch('');
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#FACC15] text-[#0F172A]'
                          : 'text-slate-200 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#0F172A]' : 'text-[#FACC15]'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{item.label}</p>
                        <p
                          className={`text-[10px] truncate ${
                            active ? 'text-[#0F172A]/75' : 'text-slate-400'
                          }`}
                        >
                          {item.workspaceTitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            allowedWorkspaces.map((ws) => {
              const Icon = ws.icon;
              const isSelected = activeWorkspace?.id === ws.id;
              const badge = workspaceCountMap[ws.id];
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => selectWorkspace(ws.id)}
                  className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-3 rounded-xl text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#FACC15] text-[#0F172A] shadow-sm font-bold'
                      : 'text-slate-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isSelected ? 'bg-[#0F172A]/12 text-[#0F172A]' : 'bg-white/6 text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-bold leading-tight truncate">
                        {ws.title}
                      </span>
                      <span
                        className={`block text-[11px] truncate mt-0.5 ${
                          isSelected ? 'text-[#0F172A]/75' : 'text-slate-400'
                        }`}
                      >
                        {ws.subtitle}
                      </span>
                    </span>
                  </span>

                  {badge && badge.value > 0 && (
                    <span
                      className={`font-mono text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-md shrink-0 ${
                        isSelected
                          ? 'bg-[#0F172A]/15 text-[#0F172A]'
                          : badge.alert
                          ? 'bg-[#FACC15]/20 text-[#FACC15]'
                          : 'bg-white/8 text-slate-300'
                      }`}
                    >
                      {badge.value}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </nav>

        <div className="p-3 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/8 hover:bg-white/14 rounded-xl transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Website
          </button>
        </div>
      </aside>

      {/* PINNED MOBILE / TABLET ADMIN BAR */}
      <div className="lg:hidden shrink-0 z-20 w-full bg-[#0F172A] text-white border-b border-slate-800">
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
          <p className="text-xs font-bold text-[#FACC15] truncate">
            {activeWorkspace?.title}
            {activeSubTab && activeWorkspace && activeWorkspace.tabs.length > 1
              ? ` · ${activeSubTab.shortLabel}`
              : ''}
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <select
              value={activeWorkspace?.id || 'overview'}
              onChange={(e) => selectWorkspace(e.target.value as AdminWorkspaceId)}
              aria-label="Switch admin section"
              className="min-h-[38px] max-w-[165px] px-2.5 py-1.5 text-xs font-bold bg-white/10 text-white border border-white/15 rounded-lg"
            >
              {allowedWorkspaces.map((ws) => (
                <option key={ws.id} value={ws.id} className="bg-[#0F172A] text-white">
                  {ws.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onExitAdmin}
              aria-label="Back to Website"
              className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exit</span>
            </button>
          </div>
        </div>

        {activeWorkspace && activeWorkspace.tabs.length > 1 && (
          <div className="px-3.5 pb-2.5 flex items-center gap-1.5 overflow-x-auto">
            {activeWorkspace.tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#FACC15] text-[#0F172A]'
                      : 'bg-white/8 text-slate-300 hover:bg-white/14'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.shortLabel}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* MAIN ADMIN CONTENT CANVAS — INDEPENDENT SCROLL CONTAINER */}
      <main className="flex-1 min-w-0 h-full min-h-0 flex flex-col overflow-hidden">
        <div className="hidden lg:block shrink-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200/80 dark:border-slate-800 z-10">
          <div className="flex items-center justify-between gap-6 px-8 py-3.5">
            <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white truncate">
              {activeWorkspace?.title || 'Admin Panel'}
              {activeSubTab && activeWorkspace && activeWorkspace.tabs.length > 1
                ? ` · ${activeSubTab.label}`
                : ''}
            </h2>

            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
              <span>
                Tests: <strong className="text-[#0F172A] dark:text-white">{publishedTestsCount}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Students: <strong className="text-[#0F172A] dark:text-white">{users.length}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Coupons: <strong className="text-[#0F172A] dark:text-white">{activeCouponsCount}</strong>
              </span>
            </div>
          </div>

          {/* Unified Sub-Tab Strip — keeps all related tools together in one place */}
          {activeWorkspace && activeWorkspace.tabs.length > 1 && (
            <div className="px-8 pb-3 flex items-center gap-2 overflow-x-auto">
              <div
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700"
                role="tablist"
              >
                {activeWorkspace.tabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  const count = tabCountMap[tab.id];
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => selectTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.shortLabel}</span>
                      {typeof count === 'number' && count > 0 && (
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            active ? 'opacity-80' : 'text-slate-400'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Active Module Viewport (Independently Scrollable) */}
        <div
          ref={adminScrollRef}
          className="sv-scroll-pane flex-1 min-h-0 overflow-y-auto overscroll-contain"
        >
          <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* OVERVIEW — Clean Live KPIs & Analytics (No Duplicate Sidebar Navigation Tree) */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Total Students
                      </p>
                      <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums mt-1">
                        {users.length}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Live Mock Tests
                      </p>
                      <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums mt-1">
                        {publishedTestsCount}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Active Pass Holders
                      </p>
                      <p className="font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
                        {activePassHoldersCount}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Total Revenue
                      </p>
                      <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums mt-1">
                        ₹{totalRevenueInr.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 col-span-2 lg:col-span-1">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Back the Vault ({vaultFuelPayments.length + donations.length})
                      </p>
                      <p className="font-mono text-2xl font-extrabold text-[#4A7C59] dark:text-emerald-400 tabular-nums mt-1">
                        ₹{totalVaultFuelInr.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>

                  <AdminOverviewTab
                    users={users}
                    passes={passes}
                    exams={exams}
                    subjects={subjects}
                    tests={tests}
                    attempts={attempts}
                    siteSettings={siteSettings}
                    seeding={seeding}
                    onSeedDemoData={onSeedUpscTree}
                    onResetToBankHierarchy={onSeedDemoData}
                  />
                </div>
              )}

              {activeTab === 'upsc_tree' && (
                <AdminUpscTreeTab
                  nodes={upscNodes}
                  hubButtons={hubButtons}
                  seeding={seeding}
                  onSeedUpscTree={onSeedUpscTree}
                  onNotify={notify}
                />
              )}

              {activeTab === 'question_studio' && (
                <AdminQuestionStudioTab
                  upscNodes={upscNodes}
                  onNotify={notify}
                />
              )}

              {activeTab === 'batch_generator' && (
                <AdminAutoBatchGeneratorTab
                  upscNodes={upscNodes}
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

              {activeTab === 'test_calendar' && canEditCalendar && (
                <AdminCalendarScheduleTab
                  canEditCalendar={canEditCalendar}
                  upscNodes={upscNodes}
                  users={users}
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

              {activeTab === 'manual_qr' && (
                <AdminManualQrTab
                  siteSettings={siteSettings}
                  adminAccess={adminAccess}
                  users={users}
                  pricingPlans={pricingPlans}
                  coupons={coupons}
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

              {activeTab === 'payments_ledger' && (
                <AdminPaymentsTab
                  payments={payments}
                  subscriptions={subscriptions}
                  users={users}
                  onNotify={notify}
                />
              )}

              {activeTab === 'users' && (
                <AdminUsersTab
                  adminAccess={adminAccess}
                  siteSettings={siteSettings}
                  users={users}
                  plans={mergedCouponPlans}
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

              {activeTab === 'push_alerts' && <AdminPushNotificationsTab onNotify={notify} />}

              {activeTab === 'banners' && (
                <AdminBannersTab banners={banners} coupons={coupons} onNotify={notify} />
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

      {/* Instant Inline Toast Stack */}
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
