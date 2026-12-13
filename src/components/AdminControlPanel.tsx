import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Brain,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Crown,
  Gift,
  GitBranch,
  Layers,
  LayoutDashboard,
  Megaphone,
  MessageCircle,
  Palette,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Tag,
  Ticket,
  Trophy,
  Users,
  X,
  XCircle,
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
  Exam,
  type HubButtonConfig,
  MockTest,
  PassPlan,
  PassPurchase,
  ReferralRecord,
  SiteSettings,
  Subject,
  TestAttempt,
  TestComment,
  UpscTreeNode,
  UserProfile,
} from '../types/platform';
import { AdminActiveRecallTab } from './admin/AdminActiveRecallTab';
import { AdminAiArchitectTab } from './admin/AdminAiArchitectTab';
import { AdminAppearanceTab } from './admin/AdminAppearanceTab';
import { AdminBannersTab } from './admin/AdminBannersTab';
import { AdminCommentsTab } from './admin/AdminCommentsTab';
import { AdminCouponsTab } from './admin/AdminCouponsTab';
import { AdminCurriculumTab } from './admin/AdminCurriculumTab';
import { AdminGamificationTab } from './admin/AdminGamificationTab';
import { AdminHierarchyTab } from './admin/AdminHierarchyTab';
import { AdminHubButtonsTab } from './admin/AdminHubButtonsTab';
import { AdminOverviewTab } from './admin/AdminOverviewTab';
import { AdminPassPlansTab } from './admin/AdminPassPlansTab';
import { AdminPushNotificationsTab } from './admin/AdminPushNotificationsTab';
import { AdminQuestionBankTab } from './admin/AdminQuestionBankTab';
import { AdminCalendarScheduleTab } from './admin/AdminCalendarScheduleTab';
import { AdminQuestionFactoryTab } from './admin/AdminQuestionFactoryTab';
import { AdminReferralsTab } from './admin/AdminReferralsTab';
import { AdminUpscTreeTab } from './admin/AdminUpscTreeTab';
import { AdminUsersTab } from './admin/AdminUsersTab';

export type AdminTabId =
  | 'overview'
  | 'hub_buttons'
  | 'upsc_tree'
  | 'active_recall'
  | 'test_calendar'
  | 'ai_architect'
  | 'curriculum'
  | 'questions'
  | 'ai_factory'
  | 'plans'
  | 'coupons'
  | 'referrals'
  | 'push_alerts'
  | 'banners'
  | 'comments'
  | 'users'
  | 'hierarchy'
  | 'gamification'
  | 'appearance';

type AdminWorkspaceId =
  | 'overview'
  | 'catalog'
  | 'monetization'
  | 'people'
  | 'settings';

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
  attempts: TestAttempt[];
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

const ADMIN_WORKSPACES: WorkspaceDef[] = [
  {
    id: 'overview',
    title: 'Home & Stats',
    subtitle: 'Students, tests & earnings',
    icon: LayoutDashboard,
    tabs: [
      {
        id: 'overview',
        label: 'Website Summary',
        shortLabel: 'Summary',
        plainSummary:
          'See how many students joined, how many tests were completed, and your total pass earnings.',
        icon: LayoutDashboard,
        requiredPerms: ['view_overview'],
        keywords: 'dashboard metrics stats revenue summary home',
      },
    ],
  },
  {
    id: 'catalog',
    title: 'Exams & Tests',
    subtitle: 'Add, edit & change order',
    icon: Layers,
    tabs: [
      {
        id: 'hub_buttons',
        label: 'Page 2 Buttons',
        shortLabel: 'Page 2 Buttons',
        plainSummary:
          'Control Active Recall, Test Series, and add new buttons shown on Page 2. Every button takes students to its dedicated next page.',
        icon: Sliders,
        requiredPerms: ['manage_curriculum', 'manage_appearance'],
        keywords: 'page 2 hub buttons active recall test series custom button order add edit',
      },
      {
        id: 'upsc_tree',
        label: 'Exam Tree & Order',
        shortLabel: 'Exam Tree & Order',
        plainSummary:
          'Add exams, sub-exams, horizontal section tabs, and tests — and use arrows to change their exact order on the website.',
        icon: Layers,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'upsc banking ssc exams sub exams sections tabs tests reorder position order questions tree',
      },
      {
        id: 'active_recall',
        label: 'Active Recall & Gemini AI',
        shortLabel: 'Active Recall AI',
        plainSummary:
          'Build Exam → Sub-Exam → Section trees and use Gemini 4 AI to turn topics or pasted study notes into Crosswords, Puzzles, Match Pairs, Flashcards, and Cloze drills.',
        icon: Brain,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'active recall gemini ai crossword puzzle flashcards match pairs cloze notes games banking ssc upsc',
      },
      {
        id: 'ai_architect',
        label: 'AI Test Builder',
        shortLabel: 'AI Test Builder',
        plainSummary:
          'Describe the test you want in plain words and let AI draft questions you can review and publish.',
        icon: Sparkles,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
        keywords: 'ai builder draft create generate questions gemini',
      },
      {
        id: 'test_calendar',
        label: 'Test Calendar & Push Alerts',
        shortLabel: 'Test Calendar',
        plainSummary:
          'Owners and permitted admins can add, edit, or delete official test dates. Every date or note posted automatically notifies all users via push notification.',
        icon: Calendar,
        requiredPerms: ['manage_calendar'],
        keywords: 'google calendar schedule mark test date invite reminder push notification',
      },
    ],
  },
  {
    id: 'monetization',
    title: 'Pricing & Offers',
    subtitle: 'Passes, discounts & invites',
    icon: Ticket,
    tabs: [
      {
        id: 'plans',
        label: 'Pass Plans & Prices',
        shortLabel: 'Pass Plans',
        plainSummary:
          'Control Pro Pass pricing, validity days, and benefits shown on the checkout page.',
        icon: Ticket,
        requiredPerms: ['manage_plans'],
        keywords: 'pricing subscription pass checkout plans price',
      },
      {
        id: 'coupons',
        label: 'Discount Codes',
        shortLabel: 'Discount Codes',
        plainSummary:
          'Create promo codes students can enter to get a discount on Pro Pass purchases.',
        icon: Tag,
        requiredPerms: ['manage_coupons'],
        keywords: 'promo discount voucher coupon code offer',
      },
      {
        id: 'referrals',
        label: 'Invite Rewards',
        shortLabel: 'Invite Rewards',
        plainSummary:
          'Choose how much wallet bonus students earn when they invite friends to join.',
        icon: Gift,
        requiredPerms: ['manage_referrals'],
        keywords: 'referral invite reward wallet bonus friend',
      },
    ],
  },
  {
    id: 'people',
    title: 'Students & Team',
    subtitle: 'Accounts, passes & admins',
    icon: Users,
    tabs: [
      {
        id: 'users',
        label: 'Students & Passes',
        shortLabel: 'Students & Passes',
        plainSummary:
          'Search any student account, check their test history, or manually grant or remove a Pro Pass.',
        icon: Users,
        requiredPerms: ['manage_users'],
        keywords: 'students learners accounts grant pass revoke phone email',
      },
      {
        id: 'hierarchy',
        label: 'Admin Team Tree',
        shortLabel: 'Admin Team Tree',
        plainSummary:
          'Add sub-admins in an organization tree and choose exactly which parts of this panel each person can access.',
        icon: GitBranch,
        requiredPerms: ['manage_team'],
        keywords: 'sub admin permissions tree roles audit logs team hierarchy',
      },
    ],
  },
  {
    id: 'settings',
    title: 'Website Controls',
    subtitle: 'Look, notices, chat & points',
    icon: Palette,
    tabs: [
      {
        id: 'appearance',
        label: 'Site Look & Features',
        shortLabel: 'Site & Features',
        plainSummary:
          'Control the First Page Daily Quiz, website name, top notice bar, and student permission switches.',
        icon: Palette,
        requiredPerms: ['manage_appearance'],
        keywords: 'hero tagline branding daily quiz daily dose first page appearance permissions settings',
      },
      {
        id: 'push_alerts',
        label: 'Push & Phone Alerts',
        shortLabel: 'Push Alerts',
        plainSummary:
          'Send instant notifications directly to users’ website bell and phones — even when they are logged out or offline.',
        icon: BellRing,
        requiredPerms: ['manage_push', 'manage_banners'],
        keywords: 'push notification phone mobile offline alert bell message broadcast',
      },
      {
        id: 'banners',
        label: 'Notices & Banners',
        shortLabel: 'Notices & Banners',
        plainSummary:
          'Show announcements, sale alerts, or important updates on the student website.',
        icon: Megaphone,
        requiredPerms: ['manage_banners'],
        keywords: 'announcement urgent ticker popup ad broadcast banner notice',
      },
      {
        id: 'comments',
        label: 'Student Doubts',
        shortLabel: 'Student Doubts',
        plainSummary:
          'Read student comments posted on tests and send clear answers directly from here.',
        icon: MessageCircle,
        requiredPerms: ['manage_curriculum', 'manage_questions', 'manage_users'],
        keywords: 'student discussions replies moderation doubts comments',
      },
      {
        id: 'gamification',
        label: 'Points & Rewards',
        shortLabel: 'Points & Rewards',
        plainSummary:
          'Set how many points students earn per test and control points-to-cash reward rules.',
        icon: Trophy,
        requiredPerms: ['manage_gamification'],
        keywords: 'gamification track level points rewards cash',
      },
    ],
  },
];

export function AdminControlPanel({
  adminAccess,
  initialTab,
  siteSettings,
  passPlans,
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
  attempts,
  seeding,
  onExitAdmin,
  onSeedDemoData,
  onSeedUpscTree,
  onResetToBankHierarchy,
}: AdminControlPanelProps) {
  const permSet = useMemo(() => new Set(adminAccess.permissions), [adminAccess.permissions]);
  const [navSearch, setNavSearch] = useState('');

  const isOwnerLevel = adminAccess.isRootOwner || adminAccess.level === 0;
  const canEditCalendar = isOwnerLevel || permSet.has('manage_calendar');

  // Strictly filter workspaces & sub-tabs to what this admin / sub-admin is authorized to access
  const allowedWorkspaces = useMemo(() => {
    return ADMIN_WORKSPACES.map((ws) => ({
      ...ws,
      tabs: ws.tabs.filter((tab) => {
        if (tab.rootOwnerOnly) {
          return adminAccess.isRootOwner;
        }
        return isOwnerLevel || tab.requiredPerms.some((p) => permSet.has(p));
      }),
    })).filter((ws) => ws.tabs.length > 0);
  }, [adminAccess.isRootOwner, isOwnerLevel, permSet]);

  const flatAllowedTabs = useMemo(
    () => allowedWorkspaces.flatMap((ws) => ws.tabs.map((tab) => ({ ...tab, workspaceId: ws.id, workspaceTitle: ws.title }))),
    [allowedWorkspaces]
  );

  const [activeTab, setActiveTab] = useState<AdminTabId>(() => {
    if (initialTab && flatAllowedTabs.some((t) => t.id === initialTab)) {
      return initialTab;
    }
    return flatAllowedTabs[0]?.id || 'overview';
  });
  const [lastTabByWorkspace, setLastTabByWorkspace] = useState<Partial<Record<AdminWorkspaceId, AdminTabId>>>({});
  const [focusedTestId, setFocusedTestId] = useState<string | undefined>(undefined);
  const [architectCommandSeed, setArchitectCommandSeed] = useState<string>('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Jump to requested initialTab when opened via a quick-edit button on the site
  useEffect(() => {
    if (initialTab && flatAllowedTabs.some((t) => t.id === initialTab)) {
      setActiveTab(initialTab);
    }
  }, [initialTab, flatAllowedTabs]);

  // Ensure activeTab is always within this admin's allowed set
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
      const targetWs = allowedWorkspaces.find((ws) => ws.tabs.some((t) => t.id === tabId));
      if (!targetWs) return;
      setActiveTab(tabId);
      setLastTabByWorkspace((prev) => ({ ...prev, [targetWs.id]: tabId }));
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

  // Clean tabular badge counts per sub-tab and per workspace
  const tabCountMap: Partial<Record<AdminTabId, number>> = useMemo(
    () => ({
      hub_buttons: hubButtons.length || 2,
      upsc_tree: upscTestsCount,
      active_recall: activeRecallGames.length,
      curriculum: tests.length,
      comments: unrepliedCommentsCount || comments.length,
      banners: banners.filter((b) => b.isActive).length,
      plans: passPlans.filter((p) => p.isActive).length,
      coupons: coupons.filter((c) => c.isActive).length,
      referrals: referrals.length,
      users: users.length,
      hierarchy: hierarchyMembers.length,
    }),
    [
      hubButtons.length,
      upscTestsCount,
      activeRecallGames.length,
      tests.length,
      unrepliedCommentsCount,
      comments.length,
      banners,
      passPlans,
      coupons,
      referrals.length,
      users.length,
      hierarchyMembers.length,
    ]
  );

  const workspaceCountMap: Partial<Record<AdminWorkspaceId, { value: number; alert?: boolean }>> =
    useMemo(
      () => ({
        catalog: { value: upscTestsCount },
        monetization: {
          value: passPlans.filter((p) => p.isActive).length + coupons.filter((c) => c.isActive).length,
        },
        people: { value: users.length },
        settings:
          unrepliedCommentsCount > 0
            ? { value: unrepliedCommentsCount, alert: true }
            : { value: banners.filter((b) => b.isActive).length },
      }),
      [upscTestsCount, passPlans, coupons, unrepliedCommentsCount, banners, users.length]
    );

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const handleOpenQuestionBankForTest = (testId: string) => {
    if (!isOwnerLevel && !permSet.has('manage_questions') && !permSet.has('manage_curriculum')) {
      notify('You do not have permission to edit questions.', 'error');
      return;
    }
    setFocusedTestId(testId);
    setActiveTab('questions');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="w-full min-h-[calc(100vh-4rem)] flex flex-col lg:flex-row items-stretch bg-[#FFFDF7] dark:bg-slate-950">
      {/* FIXED / VIEWPORT-LOCKED DESKTOP ADMIN RAIL — 5 PLAIN-ENGLISH WORKSPACES */}
      <aside
        className="hidden lg:flex lg:flex-col w-68 shrink-0 bg-[#0F172A] text-slate-200 border-r border-slate-800 sticky top-16 h-[calc(100vh-4rem)] z-20"
        aria-label="Admin navigation"
      >
        {/* Role & Authority Identity Block */}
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

              {/* Instant Tool Finder */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={navSearch}
                  onChange={(e) => setNavSearch(e.target.value)}
                  placeholder="Find any admin control..."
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

        {/* Clean 5-Workspace Navigation (or Instant Search Results) */}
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

        {/* Bottom Sticky Return to Student Website Button */}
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
            {activeSubTab?.plainSummary && (
              <p className="text-[11px] text-slate-300 truncate">{activeSubTab.plainSummary}</p>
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
              title="Back to Student Website"
              aria-label="Back to Student Website"
              className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Exit</span>
            </button>
          </div>
        </div>

        {/* Live Admin Metrics & Unanswered Doubts Quick-Jump on Phone & Tablet */}
        <div className="px-3.5 pb-2 flex items-center flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-300 font-mono tabular-nums">
          <span>
            Live Tests: <strong className="text-white">{publishedTestsCount}</strong>
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>
            Students: <strong className="text-white">{users.length}</strong>
          </span>
          {unrepliedCommentsCount > 0 &&
            (isOwnerLevel ||
              permSet.has('manage_curriculum') ||
              permSet.has('manage_questions') ||
              permSet.has('manage_users')) && (
              <>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => selectTab('comments')}
                  className="text-[#FACC15] hover:underline font-sans font-bold cursor-pointer"
                >
                  {unrepliedCommentsCount} Unanswered Doubt
                  {unrepliedCommentsCount === 1 ? '' : 's'}
                </button>
              </>
            )}
        </div>

        {/* Mobile Segmented Sub-Tab Strip */}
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

      {/* MAIN ADMIN CONTENT CANVAS WITH PLAIN-ENGLISH GUIDE & SUB-TABS */}
      <main className="flex-1 min-w-0 flex flex-col">
        <div className="hidden lg:block bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200/80 dark:border-slate-800 sticky top-16 z-10">
          {/* Top Breadcrumb, Plain-English Summary & Live Counts */}
          <div className="flex items-start justify-between gap-6 px-8 py-3.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs">
                <span className="font-semibold text-slate-400">Admin Panel</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
                <span className="font-bold text-[#0F172A] dark:text-white">
                  {activeWorkspace?.title}
                </span>
                {activeSubTab && activeWorkspace && activeWorkspace.tabs.length > 1 && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
                    <span className="font-bold text-amber-700 dark:text-[#FACC15] truncate">
                      {activeSubTab.label}
                    </span>
                  </>
                )}
              </div>
              {activeSubTab?.plainSummary && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {activeSubTab.plainSummary}
                </p>
              )}
            </div>

            <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0 pt-0.5">
              <span>
                Live Tests:{' '}
                <strong className="text-[#0F172A] dark:text-white">{publishedTestsCount}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ·
              </span>
              <span>
                Students:{' '}
                <strong className="text-[#0F172A] dark:text-white">{users.length}</strong>
              </span>
              {unrepliedCommentsCount > 0 &&
                (isOwnerLevel ||
                  permSet.has('manage_curriculum') ||
                  permSet.has('manage_questions') ||
                  permSet.has('manage_users')) && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => selectTab('comments')}
                      className="text-amber-700 dark:text-[#FACC15] hover:underline font-sans font-bold cursor-pointer"
                    >
                      {unrepliedCommentsCount} Unanswered Doubt
                      {unrepliedCommentsCount === 1 ? '' : 's'}
                    </button>
                  </>
                )}
            </div>
          </div>

          {/* Sticky Segmented Sub-Tab Bar (only for multi-tool workspaces) */}
          {activeWorkspace && activeWorkspace.tabs.length > 1 && (
            <div className="px-8 pb-3 flex items-center gap-2 overflow-x-auto">
              <div
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700"
                role="tablist"
                aria-label={`${activeWorkspace.title} controls`}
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
                      className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{tab.shortLabel}</span>
                      {typeof count === 'number' && count > 0 && (
                        <span
                          className={`font-mono text-[11px] tabular-nums px-1.5 py-0.2 rounded ${
                            active
                              ? 'bg-white/15 dark:bg-[#0F172A]/15 text-[#FACC15] dark:text-[#0F172A]'
                              : tab.id === 'comments' && unrepliedCommentsCount > 0
                              ? 'bg-amber-50 dark:bg-amber-500/20 text-amber-700 dark:text-[#FACC15] font-bold'
                              : 'bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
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
        <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'overview' && (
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

              {activeTab === 'hub_buttons' && (
                <AdminHubButtonsTab hubButtons={hubButtons} onNotify={notify} />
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

              {activeTab === 'active_recall' && (
                <AdminActiveRecallTab
                  games={activeRecallGames}
                  treeNodes={activeRecallNodes}
                  hubButtons={hubButtons}
                  upscNodes={upscNodes}
                  onNotify={notify}
                />
              )}

              {activeTab === 'ai_architect' && (
                <AdminAiArchitectTab
                  exams={exams}
                  tests={tests}
                  initialCommand={architectCommandSeed}
                  onClearInitialCommand={() => setArchitectCommandSeed('')}
                  onOpenQuestionBankForTest={handleOpenQuestionBankForTest}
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

              {activeTab === 'curriculum' && (
                <AdminCurriculumTab
                  exams={exams}
                  subjects={subjects}
                  tests={tests}
                  onOpenQuestionBankForTest={handleOpenQuestionBankForTest}
                  onCloneAndRegenerateWithAi={(test) => {
                    const parentExam = exams.find((e) => e.id === test.examId);
                    setArchitectCommandSeed(
                      `Create a fresh variant of "${test.title}" for ${parentExam?.name || 'Competitive Exam'} with ${Math.max(10, Math.min(50, test.questionCount || 20))} brand-new questions, ${test.durationMinutes} minutes, +${test.positiveMarks}/-${test.negativeMarks} marking, ${test.allowSectionSwitching === false ? 'strict sectional locks' : 'free section switching'}, and exam-hall shortcuts.`
                    );
                    selectTab('ai_architect');
                  }}
                  onNotify={notify}
                />
              )}

              {activeTab === 'ai_factory' && (
                <AdminQuestionFactoryTab
                  exams={exams}
                  subjects={subjects}
                  tests={tests}
                  onOpenQuestionBankForTest={handleOpenQuestionBankForTest}
                  onNotify={notify}
                />
              )}

              {activeTab === 'questions' && (
                <AdminQuestionBankTab
                  exams={exams}
                  subjects={subjects}
                  tests={tests}
                  initialTestId={focusedTestId}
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
                <AdminPassPlansTab plans={passPlans} onNotify={notify} />
              )}

              {activeTab === 'coupons' && (
                <AdminCouponsTab
                  coupons={coupons}
                  plans={passPlans}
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

              {activeTab === 'users' && (
                <AdminUsersTab
                  adminAccess={adminAccess}
                  users={users}
                  plans={passPlans}
                  passes={passes}
                  attempts={attempts}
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

              {activeTab === 'gamification' && (
                <AdminGamificationTab
                  siteSettings={siteSettings}
                  isOwner={adminAccess.isRootOwner || adminAccess.level === 0}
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
