import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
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
  LayoutGrid,
  MapPin,
  Megaphone,
  MessageCircle,
  Palette,
  QrCode,
  Radio,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Ticket,
  Users,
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
import { AdminBannersTab } from './admin/AdminBannersTab';
import { AdminCalendarScheduleTab } from './admin/AdminCalendarScheduleTab';
import { AdminCommentsTab } from './admin/AdminCommentsTab';
import { AdminCouponsTab } from './admin/AdminCouponsTab';
import { AdminFaqManagerTab } from './admin/AdminFaqManagerTab';
import { AdminFeatureSwitchesTab } from './admin/AdminFeatureSwitchesTab';
import { AdminFreeMocksTab } from './admin/AdminFreeMocksTab';
import { AdminHierarchyTab } from './admin/AdminHierarchyTab';
import { AdminHubButtonsTab } from './admin/AdminHubButtonsTab';
import { AdminLocationsTab } from './admin/AdminLocationsTab';
import { AdminManualQrTab } from './admin/AdminManualQrTab';
import { AdminOverviewTab } from './admin/AdminOverviewTab';
import { AdminPassPlansTab } from './admin/AdminPassPlansTab';
import { AdminPaymentsTab } from './admin/AdminPaymentsTab';
import { AdminPushNotificationsTab } from './admin/AdminPushNotificationsTab';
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
  | 'test_calendar'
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
  icon: typeof LayoutDashboard;
  requiredPerms: AdminPermission[];
}

interface SimpleNavItem {
  id: SimpleNavGroupId;
  label: string;
  icon: typeof LayoutDashboard;
  section?: 'Workspace' | 'Community';
  tabs: SimpleTabDef[];
}

function normalizeInitialTab(tab?: AdminTabId): AdminTabId | undefined {
  return tab;
}

const SIMPLE_NAV_ITEMS: SimpleNavItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    icon: LayoutDashboard,
    tabs: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard, requiredPerms: ['view_overview'] },
    ],
  },
  {
    id: 'feature_switches',
    label: 'Feature Switches',
    icon: SlidersHorizontal,
    tabs: [
      {
        id: 'feature_switches',
        label: 'Feature Switches',
        icon: SlidersHorizontal,
        requiredPerms: ['manage_appearance', 'manage_plans', 'manage_users'],
      },
    ],
  },
  {
    id: 'exams_group',
    label: 'Exams & Tests',
    icon: Layers,
    section: 'Workspace',
    tabs: [
      {
        id: 'upsc_tree',
        label: 'Exams & Tests',
        icon: Layers,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
      },
      {
        id: 'active_recall',
        label: 'Active Recall',
        icon: Brain,
        requiredPerms: ['manage_curriculum', 'manage_questions'],
      },
      {
        id: 'hub_buttons',
        label: 'Page 2 Buttons',
        icon: LayoutGrid,
        requiredPerms: ['manage_curriculum', 'manage_appearance'],
      },
      {
        id: 'free_mocks',
        label: 'Free Mocks',
        icon: Radio,
        requiredPerms: ['manage_curriculum', 'manage_appearance'],
      },
      { id: 'test_calendar', label: 'Calendar', icon: Calendar, requiredPerms: ['manage_calendar'] },
    ],
  },
  {
    id: 'passes_pay_group',
    label: 'Passes & Pay',
    icon: Ticket,
    tabs: [
      { id: 'plans', label: 'Exam Passes', icon: Ticket, requiredPerms: ['manage_plans'] },
      {
        id: 'manual_qr',
        label: 'Manual QR & Access',
        icon: QrCode,
        requiredPerms: ['manage_plans', 'manage_users'],
      },
      { id: 'coupons', label: 'Coupons', icon: Tag, requiredPerms: ['manage_coupons'] },
      {
        id: 'referrals',
        label: 'Refer & Earn',
        icon: Gift,
        requiredPerms: ['manage_referrals', 'manage_plans', 'manage_coupons'],
      },
      {
        id: 'payments_ledger',
        label: 'Payments',
        icon: Zap,
        requiredPerms: ['view_overview', 'manage_users', 'manage_plans'],
      },
    ],
  },
  {
    id: 'users_group',
    label: 'Students & Team',
    icon: Users,
    section: 'Community',
    tabs: [
      { id: 'users', label: 'Students', icon: Users, requiredPerms: ['manage_users'] },
      { id: 'hierarchy', label: 'Team & Roles', icon: GitBranch, requiredPerms: ['manage_team'] },
      {
        id: 'locations',
        label: 'Live Map',
        icon: MapPin,
        requiredPerms: ['view_user_locations'],
      },
    ],
  },
  {
    id: 'feed_support_group',
    label: 'Community & Alerts',
    icon: MessageCircle,
    tabs: [
      {
        id: 'comments',
        label: 'Public Feed & Comments',
        icon: MessageCircle,
        requiredPerms: ['manage_curriculum', 'manage_questions', 'manage_users'],
      },
      {
        id: 'queries_inbox',
        label: 'Queries',
        icon: Inbox,
        requiredPerms: ['manage_users', 'manage_chatbot', 'manage_appearance'],
      },
      {
        id: 'faq_manager',
        label: 'FAQs',
        icon: HelpCircle,
        requiredPerms: ['manage_chatbot', 'manage_appearance'],
      },
      {
        id: 'banners',
        label: 'Notices & Alerts',
        icon: Megaphone,
        requiredPerms: ['manage_banners'],
      },
      {
        id: 'push_alerts',
        label: 'Push Alerts',
        icon: Radio,
        requiredPerms: ['manage_calendar', 'manage_appearance'],
      },
    ],
  },
  {
    id: 'appearance',
    label: 'Site & Policies',
    icon: Palette,
    tabs: [
      {
        id: 'appearance',
        label: 'Site & Policies',
        icon: Palette,
        requiredPerms: ['manage_appearance'],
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
  onResetToBankHierarchy,
}: AdminControlPanelProps) {
  const permSet = useMemo(() => new Set(adminAccess.permissions), [adminAccess.permissions]);
  const isOwnerLevel = adminAccess.isRootOwner || adminAccess.level === 0;
  const canEditCalendar = isOwnerLevel || permSet.has('manage_calendar');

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

  const upscTestsCount = useMemo(
    () => upscNodes.filter((n) => n.nodeType === 'test').length,
    [upscNodes]
  );
  const publishedTestsCount = useMemo(
    () => upscTestsCount || tests.filter((t) => t.isPublished).length,
    [upscTestsCount, tests]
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

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const canManagePaymentMode = useMemo(
    () => flatAllowedTabs.some((t) => t.id === 'manual_qr'),
    [flatAllowedTabs]
  );
  const [paymentModeSaving, setPaymentModeSaving] = useState(false);
  const isManualQrActive = Boolean(siteSettings.manualQrModeEnabled);

  const handleToggleManualQrMode = useCallback(async () => {
    if (paymentModeSaving) return;
    const next = !isManualQrActive;
    setPaymentModeSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        manualQrModeEnabled: next,
      });
      notify(
        next
          ? 'Manual QR Mode activated! Checkouts now show your QR / UPI details.'
          : 'Manual QR Mode switched OFF. Checkouts now use Razorpay.'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to switch payment mode.', 'error');
    } finally {
      setPaymentModeSaving(false);
    }
  }, [paymentModeSaving, isManualQrActive, siteSettings, notify]);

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
        className="hidden lg:flex lg:flex-col w-56 shrink-0 h-full min-h-0 overflow-hidden bg-[#0F172A] text-slate-200 border-r border-slate-800 z-20"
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
        </div>

        <nav className="sv-scroll-pane flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-3 space-y-1">
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            const isSelected = activeNavItem?.id === item.id;
            return (
              <div key={item.id}>
                {item.section && (
                  <p className="px-3 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {item.section}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => selectNavItem(item)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-[13px] font-semibold transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#FACC15] text-[#0F172A] font-bold'
                      : 'text-slate-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isSelected ? 'text-[#0F172A]' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              </div>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white bg-white/8 hover:bg-white/14 rounded-xl transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Exit Admin
          </button>
        </div>
      </aside>

      {/* MOBILE / TABLET ADMIN HEADER */}
      <div className="lg:hidden shrink-0 z-20 w-full bg-[#0F172A] text-white border-b border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
        <select
          value={activeNavItem?.id || 'overview'}
          onChange={(e) => {
            const found = allowedNavItems.find((i) => i.id === e.target.value);
            if (found) selectNavItem(found);
          }}
          aria-label="Switch admin section"
          className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1.5 text-xs font-bold bg-white/10 text-white border border-white/15 rounded-lg"
        >
          {allowedNavItems.map((item) => (
            <option key={item.id} value={item.id} className="bg-[#0F172A] text-white">
              {item.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onExitAdmin}
          className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 rounded-lg cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Exit
        </button>
      </div>

      {/* MAIN ADMIN CONTENT */}
      <main className="flex-1 min-w-0 h-full min-h-0 flex flex-col overflow-hidden">
        <div className="shrink-0 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200/80 dark:border-slate-800 px-5 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white truncate">
            {activeTabDef?.label || activeNavItem?.label || 'Admin'}
          </h2>

          {activeNavItem && activeNavItem.tabs.length > 1 && (
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs overflow-x-auto max-w-full">
              {activeNavItem.tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => selectTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg font-bold whitespace-nowrap cursor-pointer transition-colors ${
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
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {canManagePaymentMode && (
                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-col justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                isManualQrActive
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <QrCode className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-extrabold text-slate-950 dark:text-white truncate">
                                {isManualQrActive
                                  ? 'Manual QR: ON (Razorpay Paused)'
                                  : 'Razorpay: ON (Manual QR OFF)'}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {isManualQrActive
                                  ? 'Approve student UTR requests in Manual QR.'
                                  : 'Switch ON if Razorpay is temporarily down.'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => selectTab('manual_qr')}
                              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Open Manual QR
                            </button>
                            <button
                              type="button"
                              disabled={paymentModeSaving}
                              onClick={() => void handleToggleManualQrMode()}
                              className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${
                                isManualQrActive
                                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              }`}
                            >
                              {paymentModeSaving
                                ? 'Saving...'
                                : isManualQrActive
                                ? 'Switch OFF'
                                : 'Activate Manual QR'}
                            </button>
                          </div>
                        </div>
                      )}

                      {flatAllowedTabs.some((t) => t.id === 'feature_switches') && (
                        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-col justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-[#FACC15] flex items-center justify-center shrink-0">
                              <SlidersHorizontal className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-extrabold text-slate-950 dark:text-white truncate">
                                Feature Switches
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                Turn Public Feed, Active Recall, Friends, FAQs &amp; modules ON or OFF in 1 tap.
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => selectTab('feature_switches')}
                              className="px-3.5 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-bold cursor-pointer"
                            >
                              Manage Feature Switches
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Students
                        </p>
                        <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums mt-1">
                          {users.length}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Mock Tests
                        </p>
                        <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums mt-1">
                          {publishedTestsCount}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Active Passes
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
                    </div>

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
