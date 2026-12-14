import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Brain,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Crown,
  GitBranch,
  HelpCircle,
  Inbox,
  Layers,
  LayoutDashboard,
  MapPin,
  Megaphone,
  MessageCircle,
  Palette,
  Radio,
  Search,
  ShieldCheck,
  Tag,
  Ticket,
  Users,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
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
import { AdminBannersTab } from './admin/AdminBannersTab';
import { AdminCalendarScheduleTab } from './admin/AdminCalendarScheduleTab';
import { AdminCommentsTab } from './admin/AdminCommentsTab';
import { AdminCouponsTab } from './admin/AdminCouponsTab';
import { AdminFaqManagerTab } from './admin/AdminFaqManagerTab';
import { AdminFreeMocksTab } from './admin/AdminFreeMocksTab';
import { AdminHierarchyTab } from './admin/AdminHierarchyTab';
import { AdminLocationsTab } from './admin/AdminLocationsTab';
import { AdminOverviewTab } from './admin/AdminOverviewTab';
import { AdminPassPlansTab } from './admin/AdminPassPlansTab';
import { AdminPaymentsTab } from './admin/AdminPaymentsTab';
import { AdminPushNotificationsTab } from './admin/AdminPushNotificationsTab';
import { AdminQueriesInboxTab } from './admin/AdminQueriesInboxTab';
import { AdminUpscTreeTab } from './admin/AdminUpscTreeTab';
import { AdminUsersTab } from './admin/AdminUsersTab';

export type AdminTabId =
  | 'overview'
  | 'hub_buttons'
  | 'upsc_tree'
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
  | 'test_series'
  | 'active_recall_panel'
  | 'passes_store'
  | 'students_site';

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
  whereItShows: string;
  plainSummary: string;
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
  if (
    tab === 'curriculum' ||
    tab === 'ai_factory' ||
    tab === 'questions' ||
    tab === 'ai_architect'
  ) {
    return 'upsc_tree';
  }
  if (tab === 'referrals') {
    return 'plans';
  }
  return tab;
}

const ADMIN_WORKSPACES: WorkspaceDef[] = [
  {
    id: 'overview',
    title: 'Home Tree',
    subtitle: 'Pick a branch to manage',
    icon: LayoutDashboard,
    tabs: [
      {
        id: 'overview',
        label: 'Control Tree & Summary',
        shortLabel: 'Home Tree',
        whereItShows: 'Overview of your entire ScoreVault site',
        plainSummary:
          'Pick a branch below to open the exact control you need — no hunting through menus.',
        icon: LayoutDashboard,
        requiredPerms: ['view_overview'],
        keywords: 'home tree overview stats revenue students quick actions',
      },
    ],
  },
  {
    id: 'test_series',
    title: 'Test Series',
    subtitle: 'Exam tree, test creator & calendar',
    icon: Layers,
    tabs: [
      {
        id: 'upsc_tree',
        label: 'Exam Tree & Test Creator',
        shortLabel: 'Exam Tree',
        whereItShows: 'Student Test Series & Page 2 Hub',
        plainSummary:
          'Manage exams, sub-exams, sections, and create tests using AI Generator, CSV upload (with sample CSV), or manual entry.',
        icon: Layers,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'test series upsc banking ssc exams sub exams sections tabs tests tree order ai csv upload manual',
      },
      {
        id: 'free_mocks',
        label: 'Free Sample & Monthly Live Mock',
        shortLabel: 'Free Mocks',
        whereItShows: 'Homepage & Courses Free Offerings section',
        plainSummary:
          'Manage the permanent Free Sample Mock Test and schedule the Monthly Free All-India Live Mock window.',
        icon: Radio,
        requiredPerms: ['manage_curriculum', 'manage_appearance'],
        keywords: 'free sample mock monthly all india live schedule test window results',
      },
      {
        id: 'test_calendar',
        label: 'Calendar & Schedule',
        shortLabel: 'Calendar',
        whereItShows: 'Student Calendar & Updates page + Push Alerts',
        plainSummary:
          'Add or edit Calendar dates, exam events, and push live updates/notifications to learners.',
        icon: Calendar,
        requiredPerms: ['manage_calendar'],
        keywords: 'calendar schedule date event update push notification reminder monthly mock',
      },
      {
        id: 'push_alerts',
        label: 'Push Updates & Notifications',
        shortLabel: 'Notifications',
        whereItShows: 'Student Calendar Updates Feed & Notification Bell',
        plainSummary:
          'Send instant or scheduled updates and announcements straight to students.',
        icon: BellRing,
        requiredPerms: ['manage_calendar', 'manage_appearance'],
        keywords: 'push alert notification announcement update broadcast bell calendar',
      },
    ],
  },
  {
    id: 'active_recall_panel',
    title: 'Active Recall',
    subtitle: 'Page 2 tree & AI puzzles',
    icon: Brain,
    tabs: [
      {
        id: 'active_recall',
        label: 'Active Recall Tree & AI',
        shortLabel: 'Recall Tree',
        whereItShows: 'Page 2 Active Recall Hub & Practice Games',
        plainSummary:
          'Manage Page 2 buttons, exam folders, and generate Crosswords, Puzzles, Match Pairs, Flashcards & Cloze with AI.',
        icon: Brain,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'active recall tree buttons page 2 games crossword puzzle flashcards match pairs cloze ai gemini',
      },
    ],
  },
  {
    id: 'passes_store',
    title: 'Passes & Store',
    subtitle: 'Plans, student grants & codes',
    icon: Ticket,
    tabs: [
      {
        id: 'plans',
        label: 'Pass Controls',
        shortLabel: 'Passes',
        whereItShows: 'Student Store / Pricing & Exam Locks',
        plainSummary:
          'Create or edit passes step-by-step, preview the Store card, and grant or revoke student passes directly.',
        icon: Ticket,
        requiredPerms: ['manage_plans'],
        keywords: 'pricing subscription pass checkout plans price grant revoke student unlock',
      },
      {
        id: 'payments_ledger',
        label: 'Payments & Vault Fuel',
        shortLabel: 'Payments & Fuel',
        whereItShows: 'Live Razorpay Ledger (Passes, Single Unlocks, Vault Fuel & Duel Flair)',
        plainSummary:
          'Filter all Razorpay transactions across Exam Passes, Single Unlocks, Vault Fuel Patron tiers, and Golden Challenge Frames.',
        icon: Zap,
        requiredPerms: ['view_overview', 'manage_users', 'manage_plans'],
        keywords: 'payments razorpay revenue ledger vault fuel patron single unlock duel flair passes',
      },
      {
        id: 'coupons',
        label: 'Discount Codes',
        shortLabel: 'Discount Codes',
        whereItShows: 'Checkout promo code box',
        plainSummary:
          'Create or pause promo codes students enter during checkout.',
        icon: Tag,
        requiredPerms: ['manage_coupons'],
        keywords: 'promo discount voucher coupon code offer',
      },
    ],
  },
  {
    id: 'students_site',
    title: 'Students & Site',
    subtitle: 'Users, map, team & alerts',
    icon: Users,
    tabs: [
      {
        id: 'users',
        label: 'Students',
        shortLabel: 'Students',
        whereItShows: 'Registered learner accounts',
        plainSummary:
          'Search learners, inspect test history, or manage individual accounts.',
        icon: Users,
        requiredPerms: ['manage_users'],
        keywords: 'students learners accounts pass phone email',
      },
      {
        id: 'locations',
        label: 'Live Map',
        shortLabel: 'Live Map',
        whereItShows: 'Global live student locations (Admin view)',
        plainSummary:
          'See where students are learning live worldwide on Google Maps.',
        icon: MapPin,
        requiredPerms: ['view_user_locations'],
        keywords: 'map live location country city global gps world google maps',
      },
      {
        id: 'hierarchy',
        label: 'Team Tree',
        shortLabel: 'Team Tree',
        whereItShows: 'Admin access & permissions',
        plainSummary:
          'Add sub-admins in a tree and choose which sections each person can control.',
        icon: GitBranch,
        requiredPerms: ['manage_team'],
        keywords: 'sub admin permissions tree roles audit logs team hierarchy',
      },
      {
        id: 'queries_inbox',
        label: 'Queries & Reports Inbox',
        shortLabel: 'Queries Inbox',
        whereItShows: 'Bottom-corner Query / Report button submissions',
        plainSummary:
          'View visitor queries by Reference ID (#SV-xxxx), filter by category/status, add notes, and mark resolved.',
        icon: Inbox,
        requiredPerms: ['manage_users', 'manage_chatbot', 'manage_appearance'],
        keywords: 'support query report ticket reference id inbox issue payment technical resolved',
      },
      {
        id: 'faq_manager',
        label: 'Left Slide-Bar FAQs',
        shortLabel: 'FAQ Sidebar',
        whereItShows: 'Left slide-out FAQs drawer & FAQ page',
        plainSummary:
          'Add, edit, reorder, hide, or delete common FAQs synced live to the left slide-bar drawer.',
        icon: HelpCircle,
        requiredPerms: ['manage_chatbot', 'manage_appearance'],
        keywords: 'faq drawer sidebar questions answers help support',
      },
      {
        id: 'appearance',
        label: 'Site & Policy Settings',
        shortLabel: 'Site & Policies',
        whereItShows: 'Business identity, legal footer, policy pages & homepage hero',
        plainSummary:
          'Update SCORE VAULT business details, support email, payment gateway status, policy notes, and site switches.',
        icon: Palette,
        requiredPerms: ['manage_appearance'],
        keywords: 'hero tagline branding business policy terms privacy refund udyam payment gateway settings',
      },
      {
        id: 'banners',
        label: 'Notices',
        shortLabel: 'Notices',
        whereItShows: 'Top announcement strip on student pages',
        plainSummary:
          'Publish or pause announcement bars and urgent notices.',
        icon: Megaphone,
        requiredPerms: ['manage_banners'],
        keywords: 'announcement urgent ticker banner notice',
      },
      {
        id: 'comments',
        label: 'Comments & Feedback',
        shortLabel: 'Comments',
        whereItShows: 'Website footer feedback, post-test feedback & exam comments',
        plainSummary:
          'Read all learner feedback and comments across the website and post official team replies.',
        icon: MessageCircle,
        requiredPerms: ['manage_curriculum', 'manage_questions', 'manage_users'],
        keywords: 'student discussions replies moderation feedback reviews comments',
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
  const [selectedTreeBranch, setSelectedTreeBranch] = useState<AdminWorkspaceId>('test_series');
  const [showFullAnalytics, setShowFullAnalytics] = useState(false);

  const isOwnerLevel = adminAccess.isRootOwner || adminAccess.level === 0;
  const canEditCalendar = isOwnerLevel || permSet.has('manage_calendar');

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

  const selectTab = useCallback(
    (tabId: AdminTabId) => {
      const normalized = normalizeInitialTab(tabId) || tabId;
      const targetWs = allowedWorkspaces.find((ws) => ws.tabs.some((t) => t.id === normalized));
      if (!targetWs) return;
      setActiveTab(normalized);
      setLastTabByWorkspace((prev) => ({ ...prev, [targetWs.id]: normalized }));
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
        t.whereItShows.toLowerCase().includes(q) ||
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

  const activePlansCount = useMemo(() => {
    if (pricingPlans.length > 0) return pricingPlans.filter((p) => p.isActive).length;
    return passPlans.filter((p) => p.isActive).length;
  }, [pricingPlans, passPlans]);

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
      comments: unrepliedCommentsCount || comments.length,
      banners: banners.filter((b) => b.isActive).length,
      plans: activePlansCount,
      payments_ledger: payments.length,
      coupons: coupons.filter((c) => c.isActive).length,
      users: users.length,
      hierarchy: hierarchyMembers.length,
    }),
    [
      upscTestsCount,
      activeRecallGames.length,
      unrepliedCommentsCount,
      comments.length,
      banners,
      activePlansCount,
      payments.length,
      coupons,
      users.length,
      hierarchyMembers.length,
    ]
  );

  const workspaceCountMap: Partial<Record<AdminWorkspaceId, { value: number; alert?: boolean }>> =
    useMemo(
      () => ({
        test_series: { value: upscTestsCount },
        active_recall_panel: { value: activeRecallGames.length },
        passes_store: { value: activePlansCount },
        students_site:
          unrepliedCommentsCount > 0
            ? { value: unrepliedCommentsCount, alert: true }
            : { value: users.length },
      }),
      [upscTestsCount, activeRecallGames.length, activePlansCount, unrepliedCommentsCount, users.length]
    );

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // Branches shown in the Home Decision Tree (all workspaces except 'overview' itself)
  const treeBranches = useMemo(
    () => allowedWorkspaces.filter((ws) => ws.id !== 'overview'),
    [allowedWorkspaces]
  );

  const activeTreeBranch = useMemo(
    () => treeBranches.find((b) => b.id === selectedTreeBranch) || treeBranches[0],
    [treeBranches, selectedTreeBranch]
  );

  return (
    <div className="w-full min-h-[calc(100vh-4rem)] flex flex-col lg:flex-row items-stretch bg-[#FFFDF7] dark:bg-slate-950">
      {/* FIXED DESKTOP ADMIN RAIL — 5 PLAIN-ENGLISH WORKSPACES */}
      <aside
        className="hidden lg:flex lg:flex-col w-68 shrink-0 bg-[#0F172A] text-slate-200 border-r border-slate-800 sticky top-16 h-[calc(100vh-4rem)] z-20"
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

              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-slate-100 truncate">
                  {adminAccess.roleTitle || tierMeta.uniqueName}
                </p>
                <p className="text-[11px] font-mono text-slate-400 truncate">{adminAccess.email}</p>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={navSearch}
                  onChange={(e) => setNavSearch(e.target.value)}
                  placeholder="Jump to any control..."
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

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
          {navSearch.trim() ? (
            searchMatches.length === 0 ? (
              <p className="px-3 py-5 text-xs text-slate-400 text-center">
                No controls match &ldquo;{navSearch}&rdquo;
              </p>
            ) : (
              <div className="space-y-1">
                <p className="px-2.5 pb-1 text-[11px] font-semibold text-slate-400">
                  Matching controls ({searchMatches.length})
                </p>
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
                          {item.whereItShows}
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
            Back to Student Website
          </button>
        </div>
      </aside>

      {/* STICKY MOBILE / TABLET ADMIN BAR */}
      <div className="lg:hidden sticky top-14 z-20 w-full bg-[#0F172A] text-white border-b border-slate-800">
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#FACC15] truncate">
              {activeWorkspace?.title}
              {activeSubTab && activeWorkspace && activeWorkspace.tabs.length > 1
                ? ` · ${activeSubTab.shortLabel}`
                : ''}
            </p>
            {activeSubTab?.whereItShows && (
              <p className="text-[11px] text-slate-300 truncate">
                Shows in: {activeSubTab.whereItShows}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <select
              value={activeWorkspace?.id || 'overview'}
              onChange={(e) => selectWorkspace(e.target.value as AdminWorkspaceId)}
              aria-label="Switch admin section"
              className="min-h-[38px] max-w-[148px] px-2.5 py-1.5 text-xs font-bold bg-white/10 text-white border border-white/15 rounded-lg"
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
              aria-label="Back to Student Website"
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

      {/* MAIN ADMIN CONTENT CANVAS */}
      <main className="flex-1 min-w-0 flex flex-col">
        <div className="hidden lg:block bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200/80 dark:border-slate-800 sticky top-16 z-10">
          <div className="flex items-start justify-between gap-6 px-8 py-3.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 text-sm">
                <h2 className="font-extrabold text-[#0F172A] dark:text-white truncate">
                  {activeSubTab?.label || activeWorkspace?.title || 'Admin Panel'}
                </h2>
              </div>
              {activeSubTab && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-800 dark:text-slate-200">
                    Where students see this:
                  </strong>{' '}
                  {activeSubTab.whereItShows} · {activeSubTab.plainSummary}
                </p>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0 pt-0.5">
              <span>
                Tests: <strong className="text-[#0F172A] dark:text-white">{publishedTestsCount}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Students: <strong className="text-[#0F172A] dark:text-white">{users.length}</strong>
              </span>
              {unrepliedCommentsCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => selectTab('comments')}
                    className="text-amber-700 dark:text-[#FACC15] hover:underline font-sans font-bold cursor-pointer"
                  >
                    {unrepliedCommentsCount} New Comment{unrepliedCommentsCount === 1 ? '' : 's'}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Sub-Tab Strip (only when workspace has 2+ tools) */}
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

        {/* Active Module Viewport */}
        <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* INTERACTIVE HOME DECISION TREE (Click Branch -> See Exact Actions -> Open) */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* 5 Crisp Headline KPIs */}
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
                        Vault Fuel ({vaultFuelPayments.length + donations.length})
                      </p>
                      <p className="font-mono text-2xl font-extrabold text-[#4A7C59] dark:text-emerald-400 tabular-nums mt-1">
                        ₹{totalVaultFuelInr.toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>

                  {/* Two-Column Click-to-Expand Admin Decision Tree */}
                  <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
                          What do you want to manage?
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Step 1: Pick a branch on the left · Step 2: Click the exact control on the
                          right.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowFullAnalytics((v) => !v)}
                        className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-[#FACC15] cursor-pointer whitespace-nowrap"
                      >
                        {showFullAnalytics ? 'Hide Detailed Stats' : 'Show Detailed Stats'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-100 dark:divide-slate-800">
                      {/* Step 1: Branches */}
                      <div className="md:col-span-5 p-4 space-y-2 bg-slate-50/40 dark:bg-slate-950/30">
                        <p className="text-[11px] font-mono font-bold text-slate-400 px-2 pb-1">
                          1. CHOOSE AREA
                        </p>
                        {treeBranches.map((branch) => {
                          const Icon = branch.icon;
                          const selected = activeTreeBranch?.id === branch.id;
                          return (
                            <button
                              key={branch.id}
                              type="button"
                              onClick={() => setSelectedTreeBranch(branch.id)}
                              className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                                selected
                                  ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
                                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:border-amber-400'
                              }`}
                            >
                              <span className="flex items-center gap-3 min-w-0">
                                <Icon className="w-4 h-4 shrink-0" />
                                <span className="min-w-0">
                                  <span className="block text-sm font-extrabold truncate">
                                    {branch.title}
                                  </span>
                                  <span
                                    className={`block text-[11px] truncate ${
                                      selected
                                        ? 'text-white/75 dark:text-[#0F172A]/75'
                                        : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {branch.subtitle}
                                  </span>
                                </span>
                              </span>
                              <ChevronRight className="w-4 h-4 shrink-0" />
                            </button>
                          );
                        })}
                      </div>

                      {/* Step 2: Leaf Actions with Where-It-Shows */}
                      <div className="md:col-span-7 p-4 space-y-2.5">
                        <p className="text-[11px] font-mono font-bold text-slate-400 px-1 pb-1">
                          2. OPEN ACTION IN {activeTreeBranch?.title.toUpperCase()}
                        </p>
                        {activeTreeBranch?.tabs.map((tab) => {
                          const Icon = tab.icon;
                          const count = tabCountMap[tab.id];
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => selectTab(tab.id)}
                              className="group w-full p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-950/60 text-left flex items-center justify-between gap-4 transition-all cursor-pointer"
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <Icon className="w-4 h-4 text-amber-600 dark:text-[#FACC15] shrink-0" />
                                  <span className="text-sm font-extrabold text-slate-950 dark:text-white">
                                    {tab.label}
                                  </span>
                                  {typeof count === 'number' && count > 0 && (
                                    <span className="text-xs font-mono tabular-nums text-slate-400">
                                      · {count}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-600 dark:text-slate-400">
                                  {tab.plainSummary}
                                </p>
                                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  Shows on site: {tab.whereItShows}
                                </p>
                              </div>
                              <span className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 group-hover:bg-[#FACC15] text-slate-700 dark:text-slate-200 group-hover:text-[#0F172A] flex items-center justify-center shrink-0 transition-colors">
                                <ArrowRight className="w-4 h-4" />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {showFullAnalytics && (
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
                  )}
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

              {activeTab === 'queries_inbox' && (
                <AdminQueriesInboxTab
                  adminEmail={adminAccess.email}
                  onNotify={notify}
                />
              )}

              {activeTab === 'faq_manager' && (
                <AdminFaqManagerTab
                  siteSettings={siteSettings}
                  onNotify={notify}
                />
              )}

              {activeTab === 'comments' && (
                <AdminCommentsTab comments={comments} onNotify={notify} />
              )}

              {activeTab === 'push_alerts' && (
                <AdminPushNotificationsTab onNotify={notify} />
              )}

              {activeTab === 'banners' && (
                <AdminBannersTab banners={banners} coupons={coupons} onNotify={notify} />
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

              {activeTab === 'payments_ledger' && (
                <AdminPaymentsTab
                  payments={payments}
                  subscriptions={subscriptions}
                  users={users}
                  onNotify={notify}
                />
              )}

              {activeTab === 'coupons' && (
                <AdminCouponsTab
                  coupons={coupons}
                  plans={passPlans}
                  exams={exams}
                  onNotify={notify}
                />
              )}

              {activeTab === 'users' && (
                <AdminUsersTab
                  adminAccess={adminAccess}
                  siteSettings={siteSettings}
                  users={users}
                  plans={passPlans}
                  passes={passes}
                  payments={payments}
                  attempts={attempts}
                  donations={donations}
                  hierarchyMembers={hierarchyMembers}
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

              {activeTab === 'hierarchy' && (
                <AdminHierarchyTab
                  adminAccess={adminAccess}
                  members={hierarchyMembers}
                  auditLogs={auditLogs}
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
