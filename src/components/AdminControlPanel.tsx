import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Menu,
  Pencil,
  Plus,
  Presentation,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChartCard,
  countEnabledSiteFeatures,
} from './admin/adminAnalyticsHelpers';
import {
  buildExactDocUrl,
  buildExactFolderUrl,
  buildExactProductFileUrl,
  buildExactSheetUrl,
  buildSearchConsoleUrl,
  GOOGLE_PRODUCT_LINKS,
} from '../lib/googleProductLinks';
import { AdminCleanHome, type CleanHomeActionId } from './admin/AdminCleanHome';
import {
  AdminOrganizedSidebar,
  type SidebarNavTarget,
} from './admin/AdminOrganizedSidebar';
import type { AnalysisPageId } from './admin/AdminAnalysisPages';
import {
  findTreeItem,
  type TreeFolderId,
} from './admin/AdminFolderTree';
import { DoubleConfirmModal, useDoubleConfirm } from './admin/DoubleConfirmModal';

const AdminAnalysisPages = lazy(() =>
  import('./admin/AdminAnalysisPages').then((m) => ({ default: m.AdminAnalysisPages }))
);
const AdminActiveRecallTab = lazy(() =>
  import('./admin/AdminActiveRecallTab').then((m) => ({ default: m.AdminActiveRecallTab }))
);
const AdminAppearanceTab = lazy(() =>
  import('./admin/AdminAppearanceTab').then((m) => ({ default: m.AdminAppearanceTab }))
);
const AdminCommentsTab = lazy(() =>
  import('./admin/AdminCommentsTab').then((m) => ({ default: m.AdminCommentsTab }))
);
const AdminContactLinksTab = lazy(() =>
  import('./admin/AdminContactLinksTab').then((m) => ({ default: m.AdminContactLinksTab }))
);
const AdminCouponsTab = lazy(() =>
  import('./admin/AdminCouponsTab').then((m) => ({ default: m.AdminCouponsTab }))
);
const AdminEnvVarsTab = lazy(() =>
  import('./admin/AdminEnvVarsTab').then((m) => ({ default: m.AdminEnvVarsTab }))
);
const AdminErrorFlagsTab = lazy(() =>
  import('./admin/AdminErrorFlagsTab').then((m) => ({ default: m.AdminErrorFlagsTab }))
);
const AdminFaqManagerTab = lazy(() =>
  import('./admin/AdminFaqManagerTab').then((m) => ({ default: m.AdminFaqManagerTab }))
);
const AdminFeatureSwitchesTab = lazy(() =>
  import('./admin/AdminFeatureSwitchesTab').then((m) => ({ default: m.AdminFeatureSwitchesTab }))
);
const AdminHierarchyTab = lazy(() =>
  import('./admin/AdminHierarchyTab').then((m) => ({ default: m.AdminHierarchyTab }))
);
const AdminHubButtonsTab = lazy(() =>
  import('./admin/AdminHubButtonsTab').then((m) => ({ default: m.AdminHubButtonsTab }))
);
const AdminLocationsTab = lazy(() =>
  import('./admin/AdminLocationsTab').then((m) => ({ default: m.AdminLocationsTab }))
);
const AdminManualQrTab = lazy(() =>
  import('./admin/AdminManualQrTab').then((m) => ({ default: m.AdminManualQrTab }))
);
const AdminPaymentsTab = lazy(() =>
  import('./admin/AdminPaymentsTab').then((m) => ({ default: m.AdminPaymentsTab }))
);
const AdminPushNotificationsTab = lazy(() =>
  import('./admin/AdminPushNotificationsTab').then((m) => ({ default: m.AdminPushNotificationsTab }))
);
const AdminQueriesInboxTab = lazy(() =>
  import('./admin/AdminQueriesInboxTab').then((m) => ({ default: m.AdminQueriesInboxTab }))
);
const AdminReferralsTab = lazy(() =>
  import('./admin/AdminReferralsTab').then((m) => ({ default: m.AdminReferralsTab }))
);
const AdminSheetAccessPanel = lazy(() =>
  import('./admin/AdminSheetAccessPanel').then((m) => ({ default: m.AdminSheetAccessPanel }))
);
const AdminSyncStatusTab = lazy(() =>
  import('./admin/AdminSyncStatusTab').then((m) => ({ default: m.AdminSyncStatusTab }))
);
const AdminUpscTreeTab = lazy(() =>
  import('./admin/AdminUpscTreeTab').then((m) => ({ default: m.AdminUpscTreeTab }))
);
const AdminUsersTab = lazy(() =>
  import('./admin/AdminUsersTab').then((m) => ({ default: m.AdminUsersTab }))
);
import {
  captureMonitorEvent,
  loadLocalMonitorEvents,
  type MonitorAlertRecord,
} from '../lib/errorMonitor';
import { DEFAULT_POLICY_NOTES } from '../data/legalPolicies';
import { auth, getAppCheckTokenHeader } from '../lib/firebase';
import {
  exportSingleModuleToSheet,
  GOOGLE_ADMIN_MODULES,
  isValidEmailStrict,
  provisionAllGoogleModules,
  quickCreateModuleItem,
  resolveModuleSheetTarget,
  resolveWorkbookKey,
  syncAllGoogleModules,
  TEAM_LEVEL_PRESETS,
  withOwnerAuth,
  type GoogleModuleProduct,
  type GoogleModulesDataContext,
} from '../lib/googleAdminModules';
import { clearStaleCachesForFreshSync, setSyncIndicatorState } from '../lib/offlineCbtStore';
import {
  completeSyncJob,
  failSyncJob,
  startSyncJob,
  updateSyncJob,
} from '../lib/syncProgress';
import { FloatingSyncProgressDock } from './RealTimeProgressBar';
import {
  deleteBroadcastBanner,
  deleteExamCascade,
  saveSiteSettings,
  upsertAdminHierarchyMember,
  upsertBroadcastBanner,
} from '../lib/platformService';
import { deleteActiveRecallGame, deleteActiveRecallTreeNodeCascade } from '../lib/activeRecallService';
import { deleteCustomHubButtonWithBoard } from '../lib/hubButtonsService';
import { savePricingPlan } from '../lib/pricingService';
import {
  fetchMasterSheetConfig,
  readCachedMasterSheetConfig,
  saveMasterSheetConfig,
  triggerSheetAutoSync,
  type ExamSheetSource,
  type MasterSheetConfig,
} from '../lib/sheetAccessService';
import { setAdminTranslationLock } from '../lib/siteTranslation';
import { extractTestExtendedMeta } from '../lib/testDisplayState';
import {
  deleteUpscTreeNodeCascade,
  saveUpscBoardNode,
  saveUpscCategoryNode,
  saveUpscExamNode,
  saveUpscTestNodeChunked,
  setUpscTestVisibility,
  UPSC_BOARD_ID,
} from '../lib/upscTreeService';
import {
  CO_OWNER_EMAIL,
  connectGoogleWorkspace,
  createExamSheetAndDriveBundle,
  getWorkspaceAccessToken,
  getWorkspaceConnectedEmail,
  getWorkspaceLinkedEmail,
  grantCoOwnerEditorToAllFiles,
  isWorkspaceAccountLinked,
  readExamFlowFromFolderAndSheets,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
  SIMPLE_EXAM_SHEET_HEADERS,
  subscribeWorkspaceSession,
  trashExamWorkspaceBundle,
  verifyWorkspaceConnection,
  WorkspaceAuthExpiredError,
} from '../lib/workspaceDriveService';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  AdminAccessContext,
  AdminAuditLog,
  AdminHierarchyMember,
  BannerSlot,
  BroadcastBanner,
  CouponCode,
  DonationRecord,
  Exam,
  HubButtonConfig,
  MockTest,
  PassPlan,
  PassPurchase,
  PricingPlan,
  ReferralRecord,
  ScoreVaultPaymentRecord,
  SiteSettings,
  Subject,
  TestAttempt,
  TestComment,
  UpscTreeNode,
  UserProfile,
  UserSubscriptionRecord,
} from '../types/platform';

export type AdminTabId =
  | 'google_control'
  | 'website_hub'
  | 'handbook'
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
  onExamsChanged?: () => void;
}

type SectionId =
  | 'overview'
  | 'handbook'
  | 'exams'
  | 'memory_games'
  | 'free_mocks'
  | 'hub_buttons'
  | 'plans'
  | 'coupons'
  | 'referrals'
  | 'payments'
  | 'manual_qr'
  | 'notifications'
  | 'faqs'
  | 'students'
  | 'points_rate'
  | 'analysis'
  | 'locations'
  | 'comments'
  | 'team'
  | 'features'
  | 'settings'
  | 'contact'
  | 'policies'
  | 'google_files'
  | 'env_vars'
  | 'errors';

function mapInitialTabToSection(tab?: AdminTabId): SectionId {
  switch (tab) {
    case 'handbook':
    case 'google_control':
    case 'website_hub':
    case 'sync_status':
      return 'google_files';
    case 'upsc_tree':
    case 'free_mocks':
      return 'exams';
    case 'active_recall':
      return 'memory_games';
    case 'hub_buttons':
      return 'hub_buttons';
    case 'plans':
    case 'coupons':
    case 'referrals':
      return 'plans';
    case 'payments_ledger':
    case 'access_expiry':
    case 'manual_qr':
      return 'payments';
    case 'push_alerts':
    case 'banners':
    case 'faq_manager':
    case 'queries_inbox':
    case 'comments':
      return 'notifications';
    case 'users':
    case 'locations':
      return 'students';
    case 'hierarchy':
      return 'team';
    case 'feature_switches':
    case 'appearance':
    case 'contact_links':
      return 'settings';
    case 'error_flags':
      return 'errors';
    default:
      return 'google_files';
  }
}

const CALENDAR_URL = GOOGLE_PRODUCT_LINKS.calendar;
const GMAIL_URL = GOOGLE_PRODUCT_LINKS.gmail;
const FORMS_URL = GOOGLE_PRODUCT_LINKS.forms;
const LOOKER_URL = GOOGLE_PRODUCT_LINKS.lookerStudio;
const ANALYTICS_URL = GOOGLE_PRODUCT_LINKS.googleAnalytics;
const GOOGLE_APIS_LIBRARY_URL = GOOGLE_PRODUCT_LINKS.cloudApis;
const GOOGLE_OAUTH_CONSENT_FIX_URL = GOOGLE_PRODUCT_LINKS.oauthConsent;

interface AdminNavSnapshot {
  section: SectionId;
  overviewTab: 'folders' | 'analytics';
  examsTab: 'sheets' | 'tree';
  teamTab: 'simple' | 'tree';
  moneyTab: 'plans' | 'coupons' | 'referrals';
  paymentsTab: 'orders' | 'qr';
  studentsTab: 'directory' | 'locations';
  alertsTab: 'banners' | 'push' | 'queries' | 'faqs' | 'reviews';
  settingsTab: 'general' | 'features' | 'appearance' | 'contact';
  docsTab: 'files' | 'sync_status' | 'access' | 'policies' | 'handbook';
  analysisPage: AnalysisPageId;
  examTierFilter: 'all' | 'free' | 'sample' | 'paid';
  folderHomeId: TreeFolderId | null;
  scrollTop: number;
}

function areNavSnapshotsEqual(a: AdminNavSnapshot, b: AdminNavSnapshot): boolean {
  return (
    a.section === b.section &&
    a.overviewTab === b.overviewTab &&
    a.examsTab === b.examsTab &&
    a.teamTab === b.teamTab &&
    a.moneyTab === b.moneyTab &&
    a.paymentsTab === b.paymentsTab &&
    a.studentsTab === b.studentsTab &&
    a.alertsTab === b.alertsTab &&
    a.settingsTab === b.settingsTab &&
    a.docsTab === b.docsTab &&
    a.analysisPage === b.analysisPage &&
    a.examTierFilter === b.examTierFilter &&
    a.folderHomeId === b.folderHomeId
  );
}

/**
 * Strictly preserves already-saved Google URLs/IDs so links never change or shift.
 */
function mergeFixedModulesMap(
  existing: Record<string, string>,
  incoming: Record<string, string>
): Record<string, string> {
  const merged: Record<string, string> = { ...incoming };
  for (const [k, v] of Object.entries(existing)) {
    if (typeof v === 'string' && v.trim()) {
      merged[k] = v.trim();
    }
  }
  return merged;
}

function classifyTestTier(
  node: UpscTreeNode,
  freeSampleTestId?: string
): 'free' | 'sample' | 'paid' {
  if (node.isFree === false) return 'paid';
  const hay = `${node.title || ''} ${node.sectionTag || ''}`;
  if (
    (freeSampleTestId && node.id === freeSampleTestId) ||
    /\b(sample|demo|trial|preview)\b/i.test(hay)
  ) {
    return 'sample';
  }
  return 'free';
}

function SubTabBar<T extends string>({
  items,
  active,
  onChange,
}: {
  items: ReadonlyArray<{ id: T; label: string; count?: number }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80"
    >
      {items.map((it) => {
        const isActive = it.id === active;
        return (
          <button
            key={it.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(it.id)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              isActive
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {it.label}
            {typeof it.count === 'number' && (
              <span
                className={`text-[10px] tabular-nums px-1.5 py-0.5 rounded-full ${
                  isActive
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    : 'bg-white/60 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400'
                }`}
              >
                {it.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const TOOLTIP_STYLE = {
  backgroundColor: '#0f172a',
  border: 'none',
  borderRadius: '10px',
  color: '#fff',
  fontSize: '12px',
};

function GoogleLinkBtn({
  label,
  href,
  title,
}: {
  label: string;
  href: string;
  title?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title || label}
      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
    >
      <span>{label}</span>
      <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
    </a>
  );
}

function buildDirectSheetUrl(raw: string): string {
  return buildExactSheetUrl(raw) || withOwnerAuth(raw);
}

function buildDirectFolderUrl(raw: string): string {
  return buildExactFolderUrl(raw) || withOwnerAuth(raw);
}

function buildDirectDocUrl(raw: string): string {
  return buildExactDocUrl(raw) || withOwnerAuth(raw);
}

/**
 * Single Smart Link Rule:
 * - If an exam has more than 1 file/folder (e.g. Drive folder holding Sheet + Images/Doc), return ONE link to the parent Folder.
 * - If it only has 1 file, link directly to that single file.
 */
function resolveSingleExamLink(src?: ExamSheetSource): {
  href: string;
  kind: 'folder' | 'sheet' | 'doc';
  label: string;
} | null {
  if (!src) return null;
  const sheetHref = src.sheetUrlOrId?.trim() ? buildDirectSheetUrl(src.sheetUrlOrId) : '';
  const docHref = src.docUrlOrId?.trim() ? buildDirectDocUrl(src.docUrlOrId) : '';
  const folderHref = src.driveFolderUrlOrId?.trim() ? buildDirectFolderUrl(src.driveFolderUrlOrId) : '';
  if (folderHref) {
    return { href: folderHref, kind: 'folder', label: 'Open Folder' };
  }
  if (sheetHref && docHref) {
    return { href: sheetHref, kind: 'sheet', label: 'Open Sheet' };
  }
  if (sheetHref) {
    return { href: sheetHref, kind: 'sheet', label: 'Open Sheet' };
  }
  if (docHref) {
    return { href: docHref, kind: 'doc', label: 'Open Doc' };
  }
  return null;
}

function ProductIcon({ product }: { product: GoogleModuleProduct }) {
  if (product === 'sheet') return <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />;
  if (product === 'doc') return <FileText className="w-4 h-4 text-blue-600 shrink-0" />;
  if (product === 'slides') return <Presentation className="w-4 h-4 text-amber-600 shrink-0" />;
  return <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />;
}

function productLabel(product: GoogleModuleProduct): string {
  if (product === 'sheet') return 'Sheet';
  if (product === 'doc') return 'Doc';
  if (product === 'slides') return 'Slides';
  return 'Folder';
}

function MiniStats({ items }: { items: Array<{ label: string; value: string | number; accent?: string }> }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {items.map((it) => (
        <div key={it.label} className="px-4 py-3">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{it.label}</p>
          <p className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${it.accent || ''}`}>{it.value}</p>
        </div>
      ))}
    </div>
  );
}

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
  onSeedUpscTree,
  onExitAdmin,
  onExamsChanged,
}: AdminControlPanelProps) {
  const [section, setSection] = useState<SectionId>(() => mapInitialTabToSection(initialTab));
  const [overviewTab, setOverviewTab] = useState<'folders' | 'analytics'>('folders');
  const [examsTab, setExamsTab] = useState<'sheets' | 'tree'>('sheets');
  const [teamTab, setTeamTab] = useState<'simple' | 'tree'>('simple');
  const [examTierFilter, setExamTierFilter] = useState<'all' | 'free' | 'sample' | 'paid'>(() =>
    initialTab === 'free_mocks' ? 'sample' : 'all'
  );
  const [moneyTab, setMoneyTab] = useState<'plans' | 'coupons' | 'referrals'>(() =>
    initialTab === 'coupons' ? 'coupons' : initialTab === 'referrals' ? 'referrals' : 'plans'
  );
  const [paymentsTab, setPaymentsTab] = useState<'orders' | 'qr'>(() =>
    initialTab === 'manual_qr' ? 'qr' : 'orders'
  );
  const [studentsTab, setStudentsTab] = useState<'directory' | 'locations'>(() =>
    initialTab === 'locations' ? 'locations' : 'directory'
  );
  const [alertsTab, setAlertsTab] = useState<'banners' | 'push' | 'queries' | 'faqs' | 'reviews'>(() =>
    initialTab === 'push_alerts'
      ? 'push'
      : initialTab === 'queries_inbox'
      ? 'queries'
      : initialTab === 'faq_manager'
      ? 'faqs'
      : initialTab === 'comments'
      ? 'reviews'
      : 'banners'
  );
  const [settingsTab, setSettingsTab] = useState<'general' | 'features' | 'appearance' | 'contact'>(() =>
    initialTab === 'feature_switches'
      ? 'features'
      : initialTab === 'appearance'
      ? 'appearance'
      : initialTab === 'contact_links'
      ? 'contact'
      : 'general'
  );
  const [docsTab, setDocsTab] = useState<'files' | 'sync_status' | 'access' | 'policies' | 'handbook'>(() =>
    initialTab === 'handbook'
      ? 'handbook'
      : 'sync_status'
  );
  const [analysisPage, setAnalysisPage] = useState<AnalysisPageId>('overview');
  const [folderHomeId, setFolderHomeId] = useState<TreeFolderId | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [desktopNavOpen, setDesktopNavOpen] = useState(true);
  const [canGoBackInAdmin, setCanGoBackInAdmin] = useState(false);

  const [masterConfig, setMasterConfig] = useState<MasterSheetConfig | null>(() =>
    readCachedMasterSheetConfig()
  );
  const [wsConnected, setWsConnected] = useState(() => Boolean(getWorkspaceAccessToken()));
  const [wsEmail, setWsEmail] = useState<string | null>(() => getWorkspaceConnectedEmail());

  const [connecting, setConnecting] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [setupProgress, setSetupProgress] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [liveConnStatus, setLiveConnStatus] = useState<'checking' | 'live' | 'offline'>(() =>
    getWorkspaceAccessToken() ? 'checking' : 'offline'
  );
  const lastLiveCheckRef = useRef<number>(0);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  // Short 2–3 line inputs per section (minimal typing!)
  const [examName, setExamName] = useState('');
  const [examNote, setExamNote] = useState('');
  const [lastCreatedExam, setLastCreatedExam] = useState<{
    label: string;
    folderUrl: string;
  } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const { doubleConfirmRequest, requestDoubleConfirm, closeDoubleConfirm } = useDoubleConfirm();
  const [headerWarnings, setHeaderWarnings] = useState<Record<string, string[]>>({});

  const [passName, setPassName] = useState('');
  const [passPrice, setPassPrice] = useState('199');
  const [passDays, setPassDays] = useState('90');

  const [offerTitle, setOfferTitle] = useState('');
  const [offerMsg, setOfferMsg] = useState('');
  const [offerSlot, setOfferSlot] = useState<BannerSlot>('welcome_ad');
  const [offerUrl, setOfferUrl] = useState('');
  const [offerImageUrl, setOfferImageUrl] = useState('');

  const [teamEmail, setTeamEmail] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamRole, setTeamRole] = useState('Track Moderator');
  const [teamLevel, setTeamLevel] = useState<0 | 1 | 2 | 3>(3);
  const [teamDrive, setTeamDrive] = useState<'none' | 'view' | 'comment' | 'edit'>('view');
  const [teamParent, setTeamParent] = useState('');

  const [ptsCashEnabled, setPtsCashEnabled] = useState(siteSettings.pointsToCashEnabled !== false);
  const [ptsPerUnit, setPtsPerUnit] = useState(
    Math.max(1, Math.min(10000, Math.floor(Number(siteSettings.pointsPerCashUnit) || 10)))
  );
  const [rsPerUnit, setRsPerUnit] = useState(
    Math.max(1, Math.min(1000, Math.floor(Number(siteSettings.rupeesPerCashUnit) || 1)))
  );
  useEffect(() => {
    setPtsCashEnabled(siteSettings.pointsToCashEnabled !== false);
    setPtsPerUnit(
      Math.max(1, Math.min(10000, Math.floor(Number(siteSettings.pointsPerCashUnit) || 10)))
    );
    setRsPerUnit(
      Math.max(1, Math.min(1000, Math.floor(Number(siteSettings.rupeesPerCashUnit) || 1)))
    );
  }, [siteSettings.pointsToCashEnabled, siteSettings.pointsPerCashUnit, siteSettings.rupeesPerCashUnit]);
  const [setTitle, setSetTitle] = useState(siteSettings.siteTitle || 'Score Vault');
  const [setHeadline, setSetHeadline] = useState(siteSettings.heroHeadline || '');
  const [siteAnnouncement, setSiteAnnouncement] = useState(siteSettings.announcementText || '');
  const [errorLogs, setErrorLogs] = useState<MonitorAlertRecord[]>(() => loadLocalMonitorEvents());
  const [lastExportedErrSig, setLastExportedErrSig] = useState('');
  const [configLoaded, setConfigLoaded] = useState(false);
  const autoProvisionAttemptedRef = useRef(false);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const adminHistoryDepthRef = useRef(0);
  const pendingScrollTopRef = useRef<number | null>(null);
  const mobileNavOpenRef = useRef(false);

  useEffect(() => {
    mobileNavOpenRef.current = mobileNavOpen;
  }, [mobileNavOpen]);

  useEffect(() => {
    setAdminTranslationLock(true);
    return () => setAdminTranslationLock(false);
  }, []);

  useEffect(() => {
    const sync = () => {
      setWsConnected(Boolean(getWorkspaceAccessToken()));
      setWsEmail(getWorkspaceConnectedEmail() || getWorkspaceLinkedEmail());
    };
    sync();
    return subscribeWorkspaceSession(sync);
  }, []);

  const refreshConfig = useCallback(async () => {
    try {
      const cfg = await fetchMasterSheetConfig();
      setMasterConfig(cfg);
      setConfigLoaded(true);
    } catch {
      // Keep cached permanent exam links intact while retrying initial auth race
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    let retryTimer: number | null = null;
    const load = async () => {
      try {
        const cfg = await fetchMasterSheetConfig();
        if (cancelled) return;
        setMasterConfig(cfg);
        setConfigLoaded(true);
      } catch {
        if (cancelled) return;
        attempt += 1;
        if (attempt <= 4) {
          retryTimer = window.setTimeout(() => void load(), attempt * 1200);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, []);

  const humanizeAdminNotice = useCallback((raw: string): string => {
    const text = String(raw || '').trim();
    if (!text) return '';
    // Condense nested Firestore JSON payloads (including truncated blobs containing authInfo)
    const jsonStart = text.search(/\{\s*"error"\s*:/i);
    if (jsonStart >= 0) {
      const prefix = text.slice(0, jsonStart).trim().replace(/:\s*$/, '');
      const blob = text.slice(jsonStart);
      let err = '';
      let path = '';
      try {
        const parsed = JSON.parse(blob) as { error?: string; path?: string };
        err = String(parsed.error || '').replace(/\.$/, '');
        path = String(parsed.path || '');
      } catch {
        err = (blob.match(/"error"\s*:\s*"([^"]+)"/)?.[1] || 'Request failed').replace(/\.$/, '');
        path = blob.match(/"path"\s*:\s*"([^"]+)"/)?.[1] || '';
      }
      const target = path ? ` (${path})` : '';
      const friendly = /insufficient permissions|permission/i.test(err)
        ? `Permission denied${target} — verify rules and try Sync again.`
        : `${err || 'Request failed'}${target}`;
      return prefix ? `${prefix}: ${friendly}` : friendly;
    }
    return text.replace(/\s*\{[\s\S]*"authInfo"[\s\S]*$/i, ' (permission denied — verify rules and try Sync again).');
  }, []);

  const showNotice = useCallback(
    (message: string, tone: 'success' | 'error' = 'success') => {
      setNotice({ message: humanizeAdminNotice(message), tone });
    },
    [humanizeAdminNotice]
  );

  const modulesMap = useMemo(() => masterConfig?.googleModules || {}, [masterConfig?.googleModules]);
  const isOwnerLevel = Boolean(adminAccess.isRootOwner || adminAccess.level === 0);
  const createdModulesCount = useMemo(
    () => GOOGLE_ADMIN_MODULES.filter((m) => Boolean(modulesMap[m.key]?.trim())).length,
    [modulesMap]
  );
  const missingModulesCount = GOOGLE_ADMIN_MODULES.length - createdModulesCount;

  const dataCtx = useMemo<GoogleModulesDataContext>(
    () => ({
      siteSettings,
      pricingPlans,
      coupons,
      banners,
      hubButtons,
      recallGames: activeRecallGames,
      hierarchyMembers,
      users,
      payments,
      donations,
      comments,
      errorLogs,
      actor: adminAccess,
    }),
    [
      siteSettings,
      pricingPlans,
      coupons,
      banners,
      hubButtons,
      activeRecallGames,
      hierarchyMembers,
      users,
      payments,
      donations,
      comments,
      errorLogs,
      adminAccess,
    ]
  );

  const refreshErrorLogs = useCallback(async () => {
    const local = loadLocalMonitorEvents();
    let merged = local;
    try {
      const user = auth.currentUser;
      if (user) {
        const idToken = await user.getIdToken();
        const appCheck = await getAppCheckTokenHeader();
        const resp = await fetch('/api/admin/monitoring/flags', {
          headers: { Authorization: `Bearer ${idToken}`, ...appCheck },
        });
        if (resp.ok) {
          const json = (await resp.json()) as { ok?: boolean; alerts?: MonitorAlertRecord[] };
          if (json.ok && Array.isArray(json.alerts)) {
            const byFp = new Map<string, MonitorAlertRecord>();
            for (const a of local) byFp.set(a.fingerprint, a);
            for (const a of json.alerts) {
              const prev = byFp.get(a.fingerprint);
              if (!prev || (a.lastSeenMs || 0) >= (prev.lastSeenMs || 0) || (a.occurrenceCount || 0) >= (prev.occurrenceCount || 0)) {
                byFp.set(a.fingerprint, a);
              }
            }
            merged = Array.from(byFp.values()).sort((x, y) => (y.lastSeenMs || 0) - (x.lastSeenMs || 0));
          }
        }
      }
    } catch {
      // Keep local alerts if offline
    }
    setErrorLogs(merged);
    return merged;
  }, []);

  useEffect(() => {
    void refreshErrorLogs();
  }, [refreshErrorLogs]);

  // Auto-save captured errors into the "Errors" tab of Website & Settings workbook (or legacy error_logs Sheet)
  useEffect(() => {
    const errUrl = modulesMap.error_logs?.trim() || modulesMap.settings?.trim() || '';
    if (!wsConnected || !errUrl || errorLogs.length === 0) return;
    const useTab = modulesMap.error_logs?.trim() ? undefined : 'Errors';
    const sig = `${errorLogs.length}:${errorLogs.slice(0, 10).map((e) => `${e.fingerprint}_${e.occurrenceCount}_${e.status}`).join('|')}`;
    if (sig === lastExportedErrSig) return;
    const timer = window.setTimeout(() => {
      void exportSingleModuleToSheet({
        moduleKey: 'error_logs',
        sheetUrlOrId: errUrl,
        preferredTab: useTab,
        ctx: dataCtx,
      })
        .then(() => setLastExportedErrSig(sig))
        .catch(() => null);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [wsConnected, modulesMap.error_logs, modulesMap.settings, errorLogs, lastExportedErrSig, dataCtx]);

  // Direct reflection of admin edits & deletions into the matching Google Sheet tabs whenever Workspace is live.
  // Baseline signatures are captured without writing so initial load uses zero extra quota.
  const autoMirrorSigsRef = useRef<Record<string, string>>({});
  const moduleMirrorSigs = useMemo<Record<string, string>>(
    () => ({
      plans: JSON.stringify(
        pricingPlans.map((p) => [p.id, p.title, p.priceINR, p.validityDays, p.isActive, p.accessScope?.allowedExams?.length || 0])
      ),
      coupons: JSON.stringify(
        coupons.map((c) => [c.id, c.code, c.discountValue, c.isActive, c.usedCount, c.usageLimit])
      ),
      referrals: JSON.stringify([
        siteSettings.referralEnabled !== false,
        siteSettings.referralRewardPoints,
        siteSettings.referralReferrerRewardInr,
        siteSettings.referralFriendRewardInr,
        siteSettings.pointsPerCashUnit,
        siteSettings.rupeesPerCashUnit,
        siteSettings.pointsToCashEnabled,
      ]),
      notifications: JSON.stringify(
        banners.map((b) => [b.id, b.title, b.slot, b.isActive, b.message, b.ctaUrl || ''])
      ),
      hub_buttons: JSON.stringify(
        hubButtons.map((b) => [b.id, b.title, b.isPublished, b.sortOrder, b.targetType, b.targetRoute || '', b.rootNodeId || ''])
      ),
      memory_games: JSON.stringify(
        activeRecallGames.map((g) => [g.id, g.title, g.examId, g.isPublished, g.payloadJson?.length || 0])
      ),
      team: JSON.stringify(
        hierarchyMembers.map((m) => [m.id, m.email, m.level, m.isActive, m.driveAccessLevel || ''])
      ),
      settings: JSON.stringify([
        siteSettings.siteTitle,
        siteSettings.heroHeadline,
        siteSettings.announcementText,
        siteSettings.policyTermsNote || '',
        siteSettings.policyPrivacyNote || '',
        siteSettings.policyRefundNote || '',
        siteSettings.maxAttemptsPerTest,
      ]),
      features: JSON.stringify([
        siteSettings.passesEnabled,
        siteSettings.activeRecallEnabled,
        siteSettings.mistakeVaultEnabled,
        siteSettings.focusVaultEnabled,
        siteSettings.dailySprintEnabled,
        siteSettings.freeSampleEnabled,
        siteSettings.friendsEnabled,
        siteSettings.showSidebarFeedbackButton,
        siteSettings.referralEnabled,
        siteSettings.gamificationEnabled,
        siteSettings.leaderboardEnabled,
        siteSettings.notificationsEnabled,
        siteSettings.donationsEnabled,
        siteSettings.faqDrawerEnabled,
        siteSettings.queryWidgetEnabled,
        siteSettings.voiceInputEnabled,
        siteSettings.showAnnouncement,
        siteSettings.maintenanceMode,
      ]),
      contact: JSON.stringify([
        siteSettings.supportEmail || '',
        siteSettings.supportPhone || '',
        siteSettings.socialWhatsappUrl || '',
        siteSettings.socialInstagramUrl || '',
        siteSettings.socialTelegramUrl || '',
        siteSettings.socialYouTubeUrl || '',
        siteSettings.socialTwitterUrl || '',
        siteSettings.socialLinkedInUrl || '',
      ]),
      comments: JSON.stringify(
        comments.map((c) => [c.id, c.isPinned, c.rating ?? null, c.body?.slice(0, 60) || '', c.facultyReply?.slice(0, 60) || ''])
      ),
    }),
    [pricingPlans, coupons, banners, hubButtons, activeRecallGames, hierarchyMembers, siteSettings, comments]
  );

  useEffect(() => {
    const changedKeys: string[] = [];
    for (const [modKey, sig] of Object.entries(moduleMirrorSigs)) {
      const prev = autoMirrorSigsRef.current[modKey];
      if (prev === undefined) {
        autoMirrorSigsRef.current[modKey] = sig;
        continue;
      }
      if (prev !== sig) {
        changedKeys.push(modKey);
      }
    }
    if (changedKeys.length === 0 || !wsConnected) return;
    const timer = window.setTimeout(() => {
      for (const modKey of changedKeys) {
        const target = resolveModuleSheetTarget(modulesMap, modKey);
        if (!target) {
          autoMirrorSigsRef.current[modKey] = moduleMirrorSigs[modKey];
          continue;
        }
        const sigToCommit = moduleMirrorSigs[modKey];
        void exportSingleModuleToSheet({
          moduleKey: modKey,
          sheetUrlOrId: target.url,
          preferredTab: target.tabName,
          ctx: dataCtx,
        })
          .then(() => {
            autoMirrorSigsRef.current[modKey] = sigToCommit;
          })
          .catch(() => null);
      }
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [moduleMirrorSigs, wsConnected, modulesMap, dataCtx]);

  const ensureWorkspaceReady = useCallback(async () => {
    if (!getWorkspaceAccessToken()) {
      await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
    }
  }, []);

  const handleExportErrorLogSheet = useCallback(async () => {
    setBusyKey('error_logs');
    setNotice(null);
    try {
      await ensureWorkspaceReady();
      const targetUrl = modulesMap.error_logs?.trim() || modulesMap.settings?.trim() || '';
      if (!targetUrl) {
        throw new Error('Click "Create Missing" first to create Website & Settings Sheet.');
      }
      const useTab = modulesMap.error_logs?.trim() ? undefined : 'Errors';
      const latest = await refreshErrorLogs();
      await exportSingleModuleToSheet({
        moduleKey: 'error_logs',
        sheetUrlOrId: targetUrl,
        preferredTab: useTab,
        ctx: { ...dataCtx, errorLogs: latest },
      });
      const sig = `${latest.length}:${latest.slice(0, 10).map((e) => `${e.fingerprint}_${e.occurrenceCount}_${e.status}`).join('|')}`;
      setLastExportedErrSig(sig);
      showNotice(`Saved ${latest.length} error log row(s) to Sheet.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not export Error Audit Log.', 'error');
    } finally {
      setBusyKey(null);
    }
  }, [ensureWorkspaceReady, modulesMap.error_logs, modulesMap.settings, refreshErrorLogs, dataCtx, showNotice]);

  const errorChartData = useMemo(() => {
    const byCat = new Map<string, number>();
    const bySev = new Map<string, number>([
      ['CRITICAL', 0],
      ['WARNING', 0],
      ['INFO', 0],
    ]);
    for (const a of errorLogs) {
      byCat.set(a.category || 'Frontend', (byCat.get(a.category || 'Frontend') || 0) + (a.occurrenceCount || 1));
      const sev = a.severity || 'INFO';
      bySev.set(sev, (bySev.get(sev) || 0) + (a.occurrenceCount || 1));
    }
    return {
      byCategory: Array.from(byCat.entries()).map(([name, count]) => ({ name, count })),
      bySeverity: [
        { name: 'Critical', count: bySev.get('CRITICAL') || 0, fill: '#e11d48' },
        { name: 'Warning', count: bySev.get('WARNING') || 0, fill: '#d97706' },
        { name: 'Info', count: bySev.get('INFO') || 0, fill: '#0284c7' },
      ],
    };
  }, [errorLogs]);

  const missingExamNodes = useMemo(() => {
    if (!configLoaded) return [];
    const sources = Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : [];
    return upscNodes.filter((n) => {
      if (n.nodeType !== 'exam') return false;
      const linked = sources.find(
        (s) =>
          (s.examNodeId && s.examNodeId === n.id) ||
          s.label.trim().toLowerCase() === n.title.trim().toLowerCase()
      );
      return !linked?.sheetUrlOrId?.trim() && !linked?.driveFolderUrlOrId?.trim();
    });
  }, [configLoaded, upscNodes, masterConfig?.examSources]);

  const handleConnect = useCallback(async () => {
    setConnecting(true);
    setNotice(null);
    try {
      const s = await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
      setWsConnected(true);
      setWsEmail(s.email);
      autoProvisionAttemptedRef.current = false;
      showNotice(`Connected to ${s.email}. Setting up any missing Google files automatically…`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not connect Google.', 'error');
    } finally {
      setConnecting(false);
    }
  }, [showNotice]);

  const handleSetupGoogle = useCallback(async () => {
    setSettingUp(true);
    setNotice(null);
    setSetupProgress('Starting...');
    autoProvisionAttemptedRef.current = true;
    try {
      await ensureWorkspaceReady();
      let liveMap: Record<string, string> = { ...modulesMap };
      const failedModules: Array<{ label: string; message: string }> = [];
      const nextMap = await provisionAllGoogleModules({
        existingModules: modulesMap,
        ctx: dataCtx,
        onProgress: (done, total, label) => setSetupProgress(`${done}/${total} · ${label}`),
        onModuleReady: async (key, url, partialMap) => {
          liveMap = mergeFixedModulesMap(liveMap, { ...partialMap, [key]: url });
          setMasterConfig((prev) => ({
            ...(prev || {}),
            googleModules: liveMap,
          }) as MasterSheetConfig);
          await saveMasterSheetConfig({
            googleModules: liveMap,
            ...(liveMap.handbook_doc ? { handbookDocUrlOrId: liveMap.handbook_doc } : {}),
            ...(liveMap.exams_folder ? { masterDriveFolderUrlOrId: liveMap.exams_folder } : {}),
          });
        },
        onModuleError: (label, message) => {
          failedModules.push({ label, message });
        },
      });
      const fixedFinalMap = mergeFixedModulesMap(modulesMap, nextMap);
      await saveMasterSheetConfig({
        googleModules: fixedFinalMap,
        ...(fixedFinalMap.handbook_doc ? { handbookDocUrlOrId: fixedFinalMap.handbook_doc } : {}),
        ...(fixedFinalMap.exams_folder ? { masterDriveFolderUrlOrId: fixedFinalMap.exams_folder } : {}),
      });

      // Also automatically create missing Google bundles for any existing exams without a Sheet/Folder yet
      let nextExamSources = Array.isArray(masterConfig?.examSources) ? [...masterConfig.examSources] : [];
      let createdExamsCount = 0;
      const failedExams: Array<{ label: string; message: string }> = [];
      for (let i = 0; i < missingExamNodes.length; i += 1) {
        const exam = missingExamNodes[i];
        setSetupProgress(`Exam ${i + 1}/${missingExamNodes.length} · ${exam.title}`);
        const examKey = exam.title.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'EXAM';
        const desc = exam.description || `${exam.title} practice mock tests and question bank.`;
        const prevSrc = nextExamSources.find(
          (s) =>
            (s.examNodeId && s.examNodeId === exam.id) ||
            s.examKey.toLowerCase() === examKey.toLowerCase() ||
            s.label.trim().toLowerCase() === exam.title.trim().toLowerCase()
        );
        try {
          const bundle = await createExamSheetAndDriveBundle({
            examKey,
            label: exam.title,
            makePublicReadable: true,
            ...(prevSrc?.driveFolderUrlOrId ? { existingFolderUrlOrId: prevSrc.driveFolderUrlOrId } : {}),
            ...(prevSrc?.imagesFolderUrlOrId ? { existingImagesFolderUrlOrId: prevSrc.imagesFolderUrlOrId } : {}),
            ...(prevSrc?.sheetUrlOrId ? { existingSheetUrlOrId: prevSrc.sheetUrlOrId } : {}),
            blueprint: {
              description: desc,
              durationMinutes: 60,
              positiveMarks: exam.marksPerCorrect || 1,
              negativeMarks: exam.negativeMarks ?? 0.25,
              passPercentage: 50,
              flow: [
                `Open "${exam.title} - Questions" Sheet.`,
                'Add rows under Row 1 (keep headings exact).',
                'Click Sync Flow in Score Vault to publish live.',
              ],
              rules: [
                `+${exam.marksPerCorrect || 1} mark for each correct answer.`,
                `-${exam.negativeMarks ?? 0.25} penalty for each wrong answer.`,
                'Never mix two exams in one Sheet.',
              ],
            },
          });
          const savedSheet = prevSrc?.sheetUrlOrId?.trim() || bundle.sheetUrl;
          const savedFolder = prevSrc?.driveFolderUrlOrId?.trim() || bundle.folderUrl;
          const savedImagesFolder = prevSrc?.imagesFolderUrlOrId?.trim() || bundle.imagesFolderUrl;
          nextExamSources = [
            ...nextExamSources.filter(
              (s) => s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() && s.examNodeId !== exam.id
            ),
            {
              id: prevSrc?.id || `exam_${examKey.toLowerCase()}`,
              examKey: prevSrc?.examKey || bundle.examKey,
              label: prevSrc?.label || bundle.label,
              sheetUrlOrId: savedSheet,
              driveFolderUrlOrId: savedFolder,
              ...(prevSrc?.docUrlOrId ? { docUrlOrId: prevSrc.docUrlOrId } : {}),
              ...(savedImagesFolder ? { imagesFolderUrlOrId: savedImagesFolder } : {}),
              tabNames: prevSrc?.tabNames?.length ? prevSrc.tabNames : [],
              storageMode: 'dedicated_sheet',
              examNodeId: exam.id,
            },
          ];
          await saveMasterSheetConfig({ examSources: nextExamSources });
          createdExamsCount += 1;
        } catch (err) {
          failedExams.push({
            label: exam.title,
            message: err instanceof Error ? err.message : 'Failed to create exam folder.',
          });
        }
      }

      await refreshConfig();
      const totalFailed = failedModules.length + failedExams.length;
      if (totalFailed > 0) {
        const firstIssue = failedModules[0] || failedExams[0];
        const linkedCount = GOOGLE_ADMIN_MODULES.filter((m) => Boolean(nextMap[m.key]?.trim())).length;
        showNotice(
          `${linkedCount}/${GOOGLE_ADMIN_MODULES.length} files ready, but ${totalFailed} item(s) failed (${firstIssue.label}: ${firstIssue.message}). Click "Create Missing Files" to retry.`,
          'error'
        );
      } else {
        showNotice(
          createdExamsCount > 0
            ? `All ${GOOGLE_ADMIN_MODULES.length} Google files and ${createdExamsCount} exam folder(s) are ready inside "Score Vault - Admin".`
            : `All ${GOOGLE_ADMIN_MODULES.length} separate Google Sheets, Docs, Slides & Folders are ready inside "Score Vault - Admin".`
        );
      }
    } catch (err) {
      showNotice(
        err instanceof WorkspaceAuthExpiredError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Google setup failed.',
        'error'
      );
    } finally {
      setSettingUp(false);
      setSetupProgress('');
    }
  }, [ensureWorkspaceReady, modulesMap, dataCtx, masterConfig?.examSources, missingExamNodes, refreshConfig, showNotice]);

  // Automatically create any missing Google Sheets, Docs, Slides, Folders & Exam bundles once connected (Owner/Co-Owner only)
  useEffect(() => {
    if (!isOwnerLevel || !configLoaded || !wsConnected || settingUp || autoProvisionAttemptedRef.current) return;
    if (missingModulesCount === 0 && missingExamNodes.length === 0) return;
    void handleSetupGoogle();
  }, [isOwnerLevel, configLoaded, wsConnected, settingUp, missingModulesCount, missingExamNodes.length, handleSetupGoogle]);

  const checkLiveConnectionSilently = useCallback(async (force = false) => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setLiveConnStatus('offline');
      return;
    }
    const now = Date.now();
    if (!force && now - lastLiveCheckRef.current < 45000) return;
    lastLiveCheckRef.current = now;
    setLiveConnStatus('checking');
    try {
      const verified = await verifyWorkspaceConnection();
      setWsConnected(true);
      setWsEmail(verified.email);
      setLiveConnStatus('live');
    } catch {
      setWsConnected(Boolean(getWorkspaceAccessToken()));
      setLiveConnStatus('offline');
    }
  }, []);

  useEffect(() => {
    if (!wsConnected) {
      setLiveConnStatus('offline');
      return;
    }
    void checkLiveConnectionSilently(true);
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkLiveConnectionSilently(false);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [wsConnected, checkLiveConnectionSilently]);

  const handleSync = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    setNotice(null);
    setSyncIndicatorState('syncing');
    startSyncJob({
      id: 'sheets_sync',
      label: 'Workspace Sync',
      stage: 'Reading Workbooks',
      total: Math.max(1, createdModulesCount),
      unit: 'items',
      onRetry: () => {
        void handleSync();
      },
    });
    const startedAt = performance.now();
    try {
      const warnings: string[] = [];
      let syncedCount = 0;
      let savedTestsCount = 0;

      // 1. Sync Workspace workbooks first (never block exam sheet sync if OAuth isn't connected yet)
      if (createdModulesCount > 0) {
        try {
          await ensureWorkspaceReady();
          setLiveConnStatus('live');
          const summary = await syncAllGoogleModules({
            modules: modulesMap,
            ctx: dataCtx,
            onProgress: (p) => {
              updateSyncJob('sheets_sync', {
                stage: p.stage,
                completed: p.completed,
                total: p.total,
                percent: Math.min(82, Math.round(p.percent * 0.82)),
                unit: 'items',
              });
            },
          });
          if (summary.warnings?.length) warnings.push(...summary.warnings);
          syncedCount = summary.updatedModules + summary.exportedModules;
        } catch (wsErr) {
          if (wsErr instanceof WorkspaceAuthExpiredError) {
            setLiveConnStatus('offline');
          }
          warnings.push(
            wsErr instanceof Error ? `Workspace: ${wsErr.message}` : 'Workspace sync skipped.'
          );
        }
      }

      // 2. Sync Exam Catalog & Question Tabs sequentially (never compete on the same Google quota)
      updateSyncJob('sheets_sync', {
        stage: 'Syncing Exams & Tests',
        percent: 88,
      });
      try {
        const examSources = masterConfig?.examSources;
        const sheetUrlOrId = masterConfig?.sheetUrlOrId?.trim();
        const examRes = await triggerSheetAutoSync({
          force: true,
          ...(sheetUrlOrId ? { sheetUrlOrId } : {}),
          ...(examSources && examSources.length > 0 ? { examSources } : {}),
        });
        savedTestsCount = examRes.savedTests || 0;
        const examAborted = examRes.abortedTabs?.length || 0;
        if (examAborted > 0) {
          const lockDetail = (examRes.headerLockErrors || [])
            .slice(0, 2)
            .map((e) =>
              e.missingHeaders && e.missingHeaders.length > 0
                ? `${e.tabName} (missing: ${e.missingHeaders.join(', ')})`
                : e.tabName
            )
            .join('; ');
          warnings.push(
            lockDetail
              ? `Header Lock skipped ${lockDetail}`
              : `Header Lock skipped ${examAborted} exam tab(s)`
          );
        }
        for (const diag of examRes.diagnostics || []) {
          if (diag.errors && diag.errors.length > 0) {
            warnings.push(`${diag.spreadsheetTitle || diag.label}: ${diag.errors[0]}`);
          }
        }
        if (examRes.ok === false) {
          warnings.push(examRes.note || 'Exam sync did not complete.');
        }
        // Refresh IndexedDB & Service Worker caches so synced tests appear immediately
        await clearStaleCachesForFreshSync().catch(() => undefined);
      } catch (examErr) {
        const examMsg = examErr instanceof Error ? examErr.message : 'Exam Sheet sync failed.';
        warnings.push(`Exams: ${examMsg}`);
      }

      void refreshConfig();
      const secs = ((performance.now() - startedAt) / 1000).toFixed(1);
      setSyncIndicatorState('synced', new Date().toISOString());
      if (warnings.length > 0) {
        failSyncJob(
          'sheets_sync',
          `${warnings.length} issue(s): ${warnings[0]}`,
          {
            partial: true,
            stage: 'Partial Sync',
            logToErrorFlags: false,
            onRetry: () => {
              void handleSync();
            },
          }
        );
        showNotice(
          `Synced ${savedTestsCount} test(s) & ${syncedCount} file(s) in ${secs}s · ${warnings.length} issue(s): ${warnings[0]}`,
          'error'
        );
      } else {
        completeSyncJob('sheets_sync', 'Sync Complete');
        showNotice(
          savedTestsCount > 0
            ? `Synced ${savedTestsCount} test(s) & workspace cleanly in ${secs}s.`
            : `Synced cleanly in ${secs}s.`
        );
      }
    } catch (err) {
      setSyncIndicatorState('synced');
      if (err instanceof WorkspaceAuthExpiredError) {
        setLiveConnStatus('offline');
      }
      const msg = err instanceof Error ? err.message : 'Sync failed.';
      failSyncJob('sheets_sync', msg, {
        stage: 'Sync Paused',
        onRetry: () => {
          void handleSync();
        },
      });
      showNotice(msg, 'error');
    } finally {
      setSyncing(false);
    }
  }, [
    syncing,
    createdModulesCount,
    ensureWorkspaceReady,
    modulesMap,
    dataCtx,
    masterConfig?.examSources,
    masterConfig?.sheetUrlOrId,
    refreshConfig,
    showNotice,
  ]);

  const patchSiteSettingsAndPush = useCallback(
    async (moduleKey: string, patch: Partial<Omit<SiteSettings, 'updatedAt'>>, successMsg: string) => {
      setBusyKey(moduleKey);
      setNotice(null);
      try {
        const { updatedAt: _omit, ...base } = siteSettings;
        void _omit;
        const next: Omit<SiteSettings, 'updatedAt'> = { ...base, ...patch };
        await saveSiteSettings(next);
        const sheetTarget = resolveModuleSheetTarget(modulesMap, moduleKey);
        if (sheetTarget && getWorkspaceAccessToken()) {
          await exportSingleModuleToSheet({
            moduleKey,
            sheetUrlOrId: sheetTarget.url,
            preferredTab: sheetTarget.tabName,
            ctx: { ...dataCtx, siteSettings: { ...next, updatedAt: siteSettings.updatedAt } },
          }).catch(() => null);
        }
        showNotice(successMsg);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not save.', 'error');
      } finally {
        setBusyKey(null);
      }
    },
    [siteSettings, modulesMap, dataCtx, showNotice]
  );

  // Automatic, zero-AI Exam creation: node + Drive Folder + single Questions Sheet (SBI Clerk layout)
  const handleCreateExam = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const name = examName.trim();
      if (name.length < 2) return;
      setBusyKey('exams');
      setNotice(null);
      try {
        await ensureWorkspaceReady();
        const shortCode = name.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 8) || 'EXAM';
        const desc = examNote.trim() || `${name} practice mock tests and question bank.`;
        await saveUpscBoardNode();
        const nodeId = await saveUpscExamNode({
          parentId: UPSC_BOARD_ID,
          nodeType: 'exam',
          title: name,
          shortCode,
          description: desc,
          positiveMarks: 1,
          negativeMarks: 0.25,
          isPublished: true,
        });
        const examKey = name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'EXAM';
        const existingSources = Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : [];
        const prevSrc = existingSources.find(
          (s) =>
            (s.examNodeId && s.examNodeId === nodeId) ||
            s.examKey.toLowerCase() === examKey.toLowerCase() ||
            s.label.trim().toLowerCase() === name.toLowerCase()
        );
        const bundle = await createExamSheetAndDriveBundle({
          examKey,
          label: name,
          makePublicReadable: true,
          ...(prevSrc?.driveFolderUrlOrId ? { existingFolderUrlOrId: prevSrc.driveFolderUrlOrId } : {}),
          ...(prevSrc?.imagesFolderUrlOrId ? { existingImagesFolderUrlOrId: prevSrc.imagesFolderUrlOrId } : {}),
          ...(prevSrc?.sheetUrlOrId ? { existingSheetUrlOrId: prevSrc.sheetUrlOrId } : {}),
          blueprint: {
            description: desc,
            durationMinutes: 60,
            positiveMarks: 1,
            negativeMarks: 0.25,
            passPercentage: 50,
            flow: [
              `Open "${name} - Questions" Sheet.`,
              'Add rows under Row 1 (keep headings exact).',
              'Click Sync in Score Vault to publish live.',
            ],
            rules: [
              '+1 mark for each correct answer.',
              '-0.25 penalty for each wrong answer.',
              'Never mix two exams in one Sheet.',
            ],
          },
        });
        const savedSheet = prevSrc?.sheetUrlOrId?.trim() || bundle.sheetUrl;
        const savedFolder = prevSrc?.driveFolderUrlOrId?.trim() || bundle.folderUrl;
        const savedImagesFolder = prevSrc?.imagesFolderUrlOrId?.trim() || bundle.imagesFolderUrl;
        await saveMasterSheetConfig({
          examSources: [
            ...existingSources.filter(
              (s) => s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() && s.examNodeId !== nodeId
            ),
            {
              id: prevSrc?.id || `exam_${examKey.toLowerCase()}`,
              examKey: prevSrc?.examKey || bundle.examKey,
              label: prevSrc?.label || bundle.label,
              sheetUrlOrId: savedSheet,
              driveFolderUrlOrId: savedFolder,
              ...(prevSrc?.docUrlOrId ? { docUrlOrId: prevSrc.docUrlOrId } : {}),
              ...(savedImagesFolder ? { imagesFolderUrlOrId: savedImagesFolder } : {}),
              tabNames: prevSrc?.tabNames?.length ? prevSrc.tabNames : [],
              storageMode: 'dedicated_sheet',
              examNodeId: nodeId,
            },
          ],
        });
        await refreshConfig();
        void triggerSheetAutoSync({ force: true }).catch(() => undefined);
        onExamsChanged?.();
        setExamName('');
        setExamNote('');
        setLastCreatedExam({
          label: name,
          folderUrl: savedFolder,
        });
        showNotice(`Created "${name}" Drive folder (1 subfolder + 1 Sheet). Link ready below.`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not create exam.', 'error');
      } finally {
        setBusyKey(null);
      }
    },
    [examName, examNote, ensureWorkspaceReady, masterConfig?.examSources, refreshConfig, onExamsChanged, showNotice]
  );

  // One-click setup: creates the single Drive folder & Questions Sheet if an exam doesn't have one yet
  const handleCreateExamFiles = useCallback(
    async (exam: UpscTreeNode, prevSrc?: ExamSheetSource) => {
      setBusyKey(`files_${exam.id}`);
      setNotice(null);
      try {
        await ensureWorkspaceReady();
        const examKey = exam.title.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'EXAM';
        const desc = exam.description || `${exam.title} practice mock tests and question bank.`;
        const bundle = await createExamSheetAndDriveBundle({
          examKey,
          label: exam.title,
          makePublicReadable: true,
          ...(prevSrc?.driveFolderUrlOrId ? { existingFolderUrlOrId: prevSrc.driveFolderUrlOrId } : {}),
          ...(prevSrc?.imagesFolderUrlOrId ? { existingImagesFolderUrlOrId: prevSrc.imagesFolderUrlOrId } : {}),
          ...(prevSrc?.sheetUrlOrId ? { existingSheetUrlOrId: prevSrc.sheetUrlOrId } : {}),
          blueprint: {
            description: desc,
            durationMinutes: 60,
            positiveMarks: exam.marksPerCorrect ?? 1,
            negativeMarks: exam.negativeMarks ?? 0.25,
            passPercentage: 50,
            flow: [
              `Open "${exam.title} - Questions" Sheet.`,
              'Add rows under Row 1 (keep headings exact).',
              'Click Sync in Score Vault to publish live.',
            ],
            rules: [
              `+${exam.marksPerCorrect ?? 1} mark for each correct answer.`,
              `-${exam.negativeMarks ?? 0.25} penalty for each wrong answer.`,
              'Never mix two exams in one Sheet.',
            ],
          },
        });
        const existingSources = Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : [];
        const savedSheet = prevSrc?.sheetUrlOrId?.trim() || bundle.sheetUrl;
        const savedFolder = prevSrc?.driveFolderUrlOrId?.trim() || bundle.folderUrl;
        const savedImagesFolder = prevSrc?.imagesFolderUrlOrId?.trim() || bundle.imagesFolderUrl;
        await saveMasterSheetConfig({
          examSources: [
            ...existingSources.filter(
              (s) => s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() && s.examNodeId !== exam.id
            ),
            {
              id: prevSrc?.id || `exam_${examKey.toLowerCase()}`,
              examKey: prevSrc?.examKey || bundle.examKey,
              label: prevSrc?.label || bundle.label,
              sheetUrlOrId: savedSheet,
              driveFolderUrlOrId: savedFolder,
              ...(prevSrc?.docUrlOrId ? { docUrlOrId: prevSrc.docUrlOrId } : {}),
              ...(savedImagesFolder ? { imagesFolderUrlOrId: savedImagesFolder } : {}),
              tabNames: prevSrc?.tabNames?.length ? prevSrc.tabNames : [],
              storageMode: 'dedicated_sheet',
              examNodeId: exam.id,
            },
          ],
        });
        await refreshConfig();
        setLastCreatedExam({
          label: exam.title,
          folderUrl: savedFolder,
        });
        showNotice(`Drive folder (1 subfolder + 1 Sheet) is ready for "${exam.title}".`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : `Could not create files for "${exam.title}".`, 'error');
      } finally {
        setBusyKey(null);
      }
    },
    [ensureWorkspaceReady, masterConfig?.examSources, refreshConfig, showNotice]
  );

  // Pulls flow (sections) + tests + questions directly from that exact exam's Google Sheet
  const handleSyncExamFlow = useCallback(
    async (exam: UpscTreeNode, src?: ExamSheetSource) => {
      if (!src?.sheetUrlOrId && !src?.driveFolderUrlOrId) {
        showNotice(`"${exam.title}" does not have a Google Drive folder or Sheet link yet.`, 'error');
        return;
      }
      setBusyKey(`flow_${exam.id}`);
      setNotice(null);
      startSyncJob({
        id: 'exam_flow',
        label: exam.title,
        stage: 'Reading Exam Catalog',
        total: 0,
        unit: 'tabs',
        onRetry: () => {
          void handleSyncExamFlow(exam, src);
        },
      });
      try {
        await ensureWorkspaceReady();
        const sheetFlow = await readExamFlowFromFolderAndSheets({
          sheetUrlOrId: src.sheetUrlOrId,
          driveFolderUrlOrId: src.driveFolderUrlOrId,
          fallbackExamName: exam.title,
          onProgress: (p) => {
            updateSyncJob('exam_flow', {
              stage: p.stage,
              completed: p.completed,
              total: p.total,
              unit: p.unit,
              percent: p.percent,
            });
          },
        });

        // If the original Sheet was deleted/replaced inside the exam Drive folder, permanently auto-heal the link
        if (
          sheetFlow.autoHealedSheetUrl &&
          sheetFlow.autoHealedSheetUrl.trim() !== (src.sheetUrlOrId || '').trim() &&
          Array.isArray(masterConfig?.examSources)
        ) {
          const updatedSources = masterConfig.examSources.map((item) =>
            item.id === src.id ? { ...item, sheetUrlOrId: sheetFlow.autoHealedSheetUrl! } : item
          );
          await saveMasterSheetConfig({ examSources: updatedSources }).catch(() => undefined);
          void refreshConfig().catch(() => undefined);
        }

        // STRICT HEADER LOCK: Abort sync cleanly if any required A1:V1 header is missing/renamed
        if (sheetFlow.headerValidationFailed) {
          const missing = sheetFlow.missingRequiredHeaders;
          setHeaderWarnings((prev) => ({ ...prev, [exam.id]: missing }));
          failSyncJob(
            'exam_flow',
            `Missing required columns: ${missing.join(', ')}. Live tests untouched.`,
            {
              stage: 'Header Lock Aborted',
              onRetry: () => {
                void handleSyncExamFlow(exam, src);
              },
            }
          );
          showNotice(
            `Sync paused for "${exam.title}": missing or renamed required columns (${missing.join(', ')}). Live tests were kept untouched.`,
            'error'
          );
          return;
        }
        setHeaderWarnings((prev) => {
          if (!prev[exam.id]) return prev;
          const next = { ...prev };
          delete next[exam.id];
          return next;
        });

        // Log optional Exam Catalog warnings non-blockingly to Admin -> Error Flags
        if (sheetFlow.catalogWarnings.length > 0) {
          captureMonitorEvent({
            severity: 'WARNING',
            category: 'Sheet',
            source: 'exam_catalog_sync',
            errorCode: 'EXAM_CATALOG_WARNING',
            summary: `${exam.title}: ${sheetFlow.catalogWarnings.join(' · ')}`,
            affected: { exam: exam.title, tabName: 'Exam Catalog' },
            role: 'Admin',
          });
        }

        // Update exam node metadata from Rules & Flow tab
        await saveUpscExamNode({
          id: exam.id,
          parentId: exam.parentId || UPSC_BOARD_ID,
          nodeType: 'exam',
          title: exam.title,
          shortCode: exam.shortCode || exam.title.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 8) || 'EXAM',
          description: sheetFlow.flowSteps.length > 0
            ? sheetFlow.flowSteps.join(' → ').slice(0, 340)
            : exam.description || `${exam.title} mock tests.`,
          positiveMarks: sheetFlow.positiveMarks,
          negativeMarks: sheetFlow.negativeMarks,
          isPublished: true,
          existingCreatedAt: exam.createdAt,
        });

        // Create/update each section node from the Sheet
        const sectionIdByName = new Map<string, string>();
        const existingChildren = upscNodes.filter((n) => n.parentId === exam.id && n.nodeType === 'category');
        for (let i = 0; i < sheetFlow.sections.length; i += 1) {
          const sec = sheetFlow.sections[i];
          const existing = existingChildren.find((c) => c.title.trim().toLowerCase() === sec.name.trim().toLowerCase());
          const secId = await saveUpscCategoryNode({
            id: existing?.id,
            parentId: exam.id,
            title: sec.name,
            categoryType: 'sectional',
            description: sec.topics.length > 0 ? sec.topics.join(', ') : `${sec.name} (${sec.minutes} mins)`,
            sortOrder: i + 1,
            isPublished: true,
            existingCreatedAt: existing?.createdAt,
          });
          sectionIdByName.set(sec.name.toLowerCase(), secId);
        }

        // Create/update grouped tests anchored strictly to immutable Test ID so renaming Test Name never breaks saved progress
        let savedTests = 0;
        let uploadedQuestions = 0;
        const rawTotalQuestions = sheetFlow.testsBySection.reduce(
          (sum, g) => sum + g.questions.length,
          0
        );
        const totalQuestionsToUpload = Math.max(1, rawTotalQuestions);
        const syncedTestIds = new Set<string>();
        for (let t = 0; t < sheetFlow.testsBySection.length; t += 1) {
          const grp = sheetFlow.testsBySection[t];
          updateSyncJob('exam_flow', {
            stage: `Uploading ${grp.testName}`,
            completed: uploadedQuestions,
            total: totalQuestionsToUpload,
            unit: 'questions',
            percent: 50 + Math.round((uploadedQuestions / totalQuestionsToUpload) * 44),
          });
          let parentCatId = sectionIdByName.get(grp.section.toLowerCase());
          if (!parentCatId) {
            const existingSec = existingChildren.find(
              (c) => c.title.trim().toLowerCase() === grp.section.trim().toLowerCase()
            );
            parentCatId = await saveUpscCategoryNode({
              id: existingSec?.id,
              parentId: exam.id,
              title: grp.section,
              categoryType: 'sectional',
              description: `${grp.section} (${grp.durationMinutes} mins)`,
              sortOrder: sectionIdByName.size + 1,
              isPublished: true,
              existingCreatedAt: existingSec?.createdAt,
            });
            sectionIdByName.set(grp.section.toLowerCase(), parentCatId);
          }

          const safeTestSlug = grp.testId
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 64);
          const deterministicId = safeTestSlug
            ? `tst_${exam.id.slice(0, 20)}_${safeTestSlug}`.slice(0, 100)
            : undefined;
          const existingTest =
            (deterministicId ? upscNodes.find((n) => n.id === deterministicId) : undefined) ||
            upscNodes.find(
              (n) =>
                n.parentId === parentCatId &&
                n.nodeType === 'test' &&
                n.title.trim().toLowerCase() === grp.testName.trim().toLowerCase()
            );

          const resolvedTestId = existingTest?.id || deterministicId;
          if (resolvedTestId) syncedTestIds.add(resolvedTestId);

          const metaParts = [
            `${exam.title} · ${grp.section} (${grp.questions.length} Qs)`,
            grp.badgeText ? `[${grp.badgeText}]` : '',
            grp.difficulty ? grp.difficulty : '',
            grp.unlockDate ? `Opens ${grp.unlockDate} IST` : '',
            grp.sectionLockOneWay ? 'Section Lock' : '',
          ].filter(Boolean);

          await saveUpscTestNodeChunked(
            {
              id: resolvedTestId,
              parentId: parentCatId,
              title: grp.testName,
              description: metaParts.join(' · ').slice(0, 390),
              sectionTag:
                grp.accessTier === 'sample' && !/\b(sample|demo|trial|preview)\b/i.test(`${grp.testName} ${grp.section}`)
                  ? `${grp.section} (Sample)`.slice(0, 80)
                  : grp.section,
              durationMinutes: grp.durationMinutes,
              marksPerCorrect: grp.positiveMarks,
              negativeMarks: grp.negativeMarks,
              isFree: grp.isFree,
              isPublished: grp.catalogStatus !== 'hidden',
              sortOrder: grp.displayOrder ?? t + 1,
              ...(grp.unlockDate ? { unlockDate: grp.unlockDate } : {}),
              ...(grp.difficulty ? { difficulty: grp.difficulty } : {}),
              ...(grp.badgeText ? { badgeText: grp.badgeText } : {}),
              ...(grp.category ? { catalogCategory: grp.category } : {}),
              ...(grp.examName ? { catalogExam: grp.examName } : {}),
              ...(grp.subExam ? { catalogSubExam: grp.subExam } : {}),
              ...(grp.stage ? { catalogStage: grp.stage } : {}),
              ...(grp.division ? { catalogDivision: grp.division } : {}),
              ...(grp.access ? { catalogAccess: grp.access } : {}),
              ...(typeof grp.displayOrder === 'number'
                ? { catalogDisplayOrder: grp.displayOrder }
                : {}),
              ...(grp.catalogStatus ? { catalogStatus: grp.catalogStatus } : {}),
              existingCreatedAt: existingTest?.createdAt,
              questions: grp.questions.map((q, qi) => ({
                id: `q_${qi + 1}`,
                topic: q.topic,
                prompt: q.prompt,
                options: q.options,
                correctIndex: q.correctIndex,
                explanation: q.explanation,
                questionOrder: q.qNo,
                sectionName: q.section,
                ...(q.sectionDurationMins ? { sectionDurationMins: q.sectionDurationMins } : {}),
                ...(q.sectionLockOneWay ? { sectionLockOneWay: true } : {}),
                ...(q.passageId ? { passageId: q.passageId } : {}),
                ...(q.tableData ? { tableData: q.tableData } : {}),
                ...(q.difficulty ? { difficulty: q.difficulty } : {}),
                ...(q.shortcutTip ? { shortcutTip: q.shortcutTip } : {}),
                ...(q.imageUrl ? { imageUrl: q.imageUrl } : {}),
              })),
            },
            ({ partIndex, totalParts }) => {
              if (totalParts > 1) {
                showNotice(
                  `Saving "${grp.testName}" (${grp.questions.length} questions) · Part ${partIndex} of ${totalParts}…`
                );
              }
            }
          );
          savedTests += 1;
          uploadedQuestions += grp.questions.length;
          updateSyncJob('exam_flow', {
            stage: `Uploaded ${grp.testName}`,
            completed: uploadedQuestions,
            total: totalQuestionsToUpload,
            unit: 'questions',
            percent: 50 + Math.round((uploadedQuestions / totalQuestionsToUpload) * 44),
          });
        }
        updateSyncJob('exam_flow', {
          stage: 'Saving Offline Cache',
          completed: uploadedQuestions,
          total: rawTotalQuestions,
          unit: 'questions',
          percent: 96,
        });

        // Non-destructive catalog enforcement: safely hide tests absent from an active Exam Catalog (never delete attempts!)
        if (sheetFlow.catalogEntries.length > 0 && savedTests > 0) {
          const descendantIds = new Set<string>();
          const queue = [exam.id];
          while (queue.length > 0) {
            const curId = queue.shift()!;
            for (const node of upscNodes) {
              if (node.parentId === curId && !descendantIds.has(node.id)) {
                descendantIds.add(node.id);
                if (node.nodeType !== 'test') queue.push(node.id);
              }
            }
          }
          const stalePublishedTests = upscNodes.filter(
            (n) =>
              n.nodeType === 'test' &&
              descendantIds.has(n.id) &&
              n.isPublished !== false &&
              !syncedTestIds.has(n.id)
          );
          for (const stale of stalePublishedTests) {
            await setUpscTestVisibility(stale.id, false).catch(() => undefined);
          }
        }

        const catWarnSuffix =
          sheetFlow.catalogWarnings.length > 0
            ? ` · ${sheetFlow.catalogWarnings[0]}${sheetFlow.catalogWarnings.length > 1 ? ` (+${sheetFlow.catalogWarnings.length - 1} more in Error Flags)` : ''}`
            : '';

        const sheetCountSuffix =
          (sheetFlow.discoveredSheetCount ?? 0) > 1
            ? ` from ${sheetFlow.discoveredSheetCount} Sheets`
            : '';

        const tabSuffix =
          sheetFlow.discoveredQuestionTabs.length > 1
            ? ` across ${sheetFlow.discoveredQuestionTabs.length} tabs`
            : '';

        if (sheetFlow.catalogWarnings.length > 0) {
          const warnSummary =
            sheetFlow.catalogWarnings.length === 1
              ? sheetFlow.catalogWarnings[0]
              : `${sheetFlow.catalogWarnings[0]} (+${sheetFlow.catalogWarnings.length - 1} more in Error Flags)`;
          failSyncJob(
            'exam_flow',
            warnSummary,
            {
              partial: true,
              stage: 'Partial Sync',
              logToErrorFlags: false,
              onRetry: () => {
                void handleSyncExamFlow(exam, src);
              },
            }
          );
        } else {
          completeSyncJob('exam_flow', 'Sync Complete', sheetFlow.questions.length, sheetFlow.questions.length);
        }

        // Clear stale IndexedDB test bundles & Service Worker API cache so Stage hierarchy and 100-Q tests appear immediately
        const { clearStaleCachesForFreshSync } = await import('../lib/offlineCbtStore');
        await clearStaleCachesForFreshSync();

        const rowsSummary = (sheetFlow.rowsByTab || [])
          .map((rt) => `${rt.tabName}: ${rt.rows} Q`)
          .join(', ');
        const wbLabel = sheetFlow.spreadsheetTitle
          ? `${sheetFlow.spreadsheetTitle}${sheetFlow.spreadsheetId && (sheetFlow.discoveredSheetCount ?? 1) <= 1 ? ` (${sheetFlow.spreadsheetId})` : ''}`
          : exam.title;

        onExamsChanged?.();
        showNotice(
          sheetFlow.sections.length === 0 && savedTests === 0
            ? `Connected to "${wbLabel}", no flow or questions found yet. Check "Exam Catalog" and its "Sheet Tab Name" rows.`
            : `Synced "${wbLabel}"${sheetCountSuffix}${tabSuffix}: ${savedTests} tests (${rowsSummary || `${sheetFlow.questions.length} Q`}) live & cache refreshed!${catWarnSuffix}`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not sync exam flow.';
        failSyncJob('exam_flow', msg, {
          stage: 'Sync Paused',
          onRetry: () => {
            void handleSyncExamFlow(exam, src);
          },
        });
        showNotice(msg, 'error');
      } finally {
        setBusyKey(null);
      }
    },
    [ensureWorkspaceReady, masterConfig?.examSources, refreshConfig, upscNodes, onExamsChanged, showNotice]
  );

  const handleDeleteExam = useCallback(
    async (exam: UpscTreeNode) => {
      setDeletingId(exam.id);
      setNotice(null);
      try {
        const examTitleLower = exam.title.trim().toLowerCase();
        const examSlug = examTitleLower.replace(/[^a-z0-9]+/g, '_');
        const codeSlug = (exam.shortCode || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');

        // 1. Collect all matching ExamSheetSource links (Drive folder, Sheet, Doc)
        const existingSources = Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : [];
        const matchingSources = existingSources.filter(
          (s) =>
            (s.examNodeId && s.examNodeId === exam.id) ||
            s.examKey.toLowerCase() === examSlug ||
            (codeSlug && s.examKey.toLowerCase() === codeSlug) ||
            s.label.trim().toLowerCase() === examTitleLower
        );

        // 2. Collect ALL descendant upscTree nodes (sub-exams, sections, tests, chunked parts)
        const idsToDelete = new Set<string>([exam.id]);
        let expanded = true;
        while (expanded) {
          expanded = false;
          for (const n of upscNodes) {
            if (!idsToDelete.has(n.id) && idsToDelete.has(n.parentId)) {
              idsToDelete.add(n.id);
              expanded = true;
            }
          }
        }
        // Also catch any orphaned test node tagged with this exact catalogExam name
        const extraOrphanTestIds = upscNodes
          .filter((n) => {
            if (n.nodeType !== 'test' || idsToDelete.has(n.id)) return false;
            const meta = extractTestExtendedMeta(n);
            return (
              typeof meta.catalogExam === 'string' &&
              meta.catalogExam.trim().toLowerCase() === examTitleLower
            );
          })
          .map((n) => n.id);
        extraOrphanTestIds.forEach((id) => idsToDelete.add(id));

        const deletedTestsCount = upscNodes.filter(
          (n) => n.nodeType === 'test' && idsToDelete.has(n.id)
        ).length;

        // 3. Trash complete Google Drive folder (+ Sheet, Images, Doc inside) FIRST when explicitly deleting the exam
        let driveTrashedCount = 0;
        const driveWarnings: string[] = [];
        const hasDriveLinks = matchingSources.some(
          (s) => Boolean(s.driveFolderUrlOrId?.trim() || s.sheetUrlOrId?.trim() || s.docUrlOrId?.trim())
        );
        if (hasDriveLinks || getWorkspaceAccessToken()) {
          try {
            if (!getWorkspaceAccessToken()) {
              await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
            }
            if (matchingSources.length > 0) {
              for (const src of matchingSources) {
                const res = await trashExamWorkspaceBundle({
                  examTitle: src.label || exam.title,
                  folderUrlOrId: src.driveFolderUrlOrId,
                  sheetUrlOrId: src.sheetUrlOrId,
                  docUrlOrId: src.docUrlOrId,
                  imagesFolderUrlOrId: src.imagesFolderUrlOrId,
                });
                driveTrashedCount += res.trashedCount;
                driveWarnings.push(...res.errors);
              }
            } else {
              const res = await trashExamWorkspaceBundle({ examTitle: exam.title });
              driveTrashedCount += res.trashedCount;
              driveWarnings.push(...res.errors);
            }
          } catch (driveErr) {
            driveWarnings.push(
              driveErr instanceof Error ? driveErr.message : 'Google Drive folder could not be trashed.'
            );
          }
        }

        // 4. Delete complete upscTree exam hierarchy + any orphan test nodes
        await deleteUpscTreeNodeCascade(exam.id, upscNodes);
        for (const orphanId of extraOrphanTestIds) {
          await deleteUpscTreeNodeCascade(orphanId, upscNodes).catch(() => undefined);
        }

        // 5. Delete every Home Button linked to this exam (never remove the 2 core default tabs)
        const matchingButtons = hubButtons.filter((btn) => {
          if (btn.id === 'hub_btn_test_series' || btn.id === 'hub_btn_active_recall') return false;
          if (btn.rootNodeId && idsToDelete.has(btn.rootNodeId)) return true;
          const btnTitle = btn.title.trim().toLowerCase();
          const btnIdLower = btn.id.toLowerCase();
          if (
            btn.targetType === 'custom_tree' &&
            (btnTitle === examTitleLower ||
              btnTitle.replace(/[^a-z0-9]+/g, '_') === examSlug ||
              btnIdLower.includes(examSlug) ||
              (codeSlug && btnIdLower.endsWith(`_${codeSlug}`)))
          ) {
            return true;
          }
          return false;
        });
        for (const btn of matchingButtons) {
          await deleteCustomHubButtonWithBoard(btn).catch(() => undefined);
        }

        // 6. Delete linked Active Recall nodes & games for this exam
        const recallIdsToDelete = new Set<string>();
        for (const rn of activeRecallNodes) {
          if (
            idsToDelete.has(rn.id) ||
            idsToDelete.has(rn.parentId) ||
            rn.title.trim().toLowerCase() === examTitleLower
          ) {
            recallIdsToDelete.add(rn.id);
          }
        }
        const matchingRecallGames = activeRecallGames.filter(
          (g) =>
            idsToDelete.has(g.examId) ||
            (g.nodeId && recallIdsToDelete.has(g.nodeId)) ||
            (g.examTitle || '').trim().toLowerCase() === examTitleLower
        );
        for (const g of matchingRecallGames) {
          await deleteActiveRecallGame(g.id).catch(() => undefined);
        }
        for (const rnId of recallIdsToDelete) {
          await deleteActiveRecallTreeNodeCascade(rnId, activeRecallNodes).catch(() => undefined);
        }

        // 7. Delete matching legacy exams/subjects/tests/questions if any exist
        const matchingLegacyExams = exams.filter(
          (ex) => ex.id === exam.id || ex.name.trim().toLowerCase() === examTitleLower
        );
        for (const leg of matchingLegacyExams) {
          await deleteExamCascade(leg.id, exams, subjects, tests).catch(() => undefined);
        }

        // 8. Clear freeSampleTestId if it pointed to one of the deleted tests
        if (siteSettings.freeSampleTestId && idsToDelete.has(siteSettings.freeSampleTestId)) {
          const { updatedAt: _omit, ...base } = siteSettings;
          void _omit;
          await saveSiteSettings({ ...base, freeSampleTestId: '' }).catch(() => undefined);
        }

        // 9. Remove deleted exam IDs from PricingPlan accessScopes (deactivate if a single-exam plan becomes empty)
        let updatedPlansCount = 0;
        for (const plan of pricingPlans) {
          const scope = plan.accessScope;
          if (!scope || scope.isAllAccess || !Array.isArray(scope.allowedExams) || scope.allowedExams.length === 0) {
            continue;
          }
          const filteredExams = scope.allowedExams.filter(
            (exRef) => !idsToDelete.has(exRef) && exRef.trim().toLowerCase() !== examTitleLower
          );
          if (filteredExams.length !== scope.allowedExams.length) {
            const hasRemainingCategories =
              Array.isArray(scope.allowedCategories) && scope.allowedCategories.length > 0;
            await savePricingPlan({
              ...plan,
              isActive: filteredExams.length === 0 && !hasRemainingCategories ? false : plan.isActive,
              accessScope: {
                ...scope,
                allowedExams: filteredExams,
              },
            }).catch(() => undefined);
            updatedPlansCount += 1;
          }
        }

        // 10. Explicitly remove matching examSources links & clear header warnings on delete
        const filteredSources = existingSources.filter((s) => !matchingSources.includes(s));
        if (filteredSources.length !== existingSources.length) {
          await saveMasterSheetConfig(
            { examSources: filteredSources },
            { allowRemoveExamSources: true }
          );
          await refreshConfig();
        }
        setHeaderWarnings((prev) => {
          if (!prev[exam.id]) return prev;
          const next = { ...prev };
          delete next[exam.id];
          return next;
        });

        try {
          window.sessionStorage.removeItem('sv_catalog_trail_v1');
        } catch {
          // ignore storage errors
        }
        onExamsChanged?.();

        const parts = [
          `${deletedTestsCount} test(s)`,
          ...(matchingButtons.length > 0 ? [`${matchingButtons.length} button(s)`] : []),
          ...(matchingRecallGames.length > 0 ? [`${matchingRecallGames.length} game(s)`] : []),
          ...(updatedPlansCount > 0 ? [`${updatedPlansCount} plan link(s) cleaned`] : []),
          ...(driveTrashedCount > 0 ? [`${driveTrashedCount} Drive item(s) moved to Trash`] : []),
        ];
        if (driveWarnings.length > 0) {
          showNotice(
            `Deleted "${exam.title}" and links (${parts.join(', ')}), but Drive had an issue: ${driveWarnings[0]}`,
            'error'
          );
        } else {
          showNotice(`Deleted "${exam.title}" completely (${parts.join(', ')}).`);
        }
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not delete exam.', 'error');
      } finally {
        setDeletingId(null);
      }
    },
    [
      masterConfig?.examSources,
      upscNodes,
      hubButtons,
      activeRecallNodes,
      activeRecallGames,
      pricingPlans,
      exams,
      subjects,
      tests,
      siteSettings,
      refreshConfig,
      onExamsChanged,
      showNotice,
    ]
  );

  const copyHeadersToClipboard = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(SIMPLE_EXAM_SHEET_HEADERS.join(' | '));
      showNotice('Copied all 22 clean headers (A1:V1: Test ID | Test Name | ... | Tip).');
    } catch {
      showNotice('Could not copy automatically. Headings are in Row 1 (A1:V1) of your Sheet.', 'error');
    }
  }, [showNotice]);

  // Derived data for feature-level mini-analyses
  const topExamsList = useMemo(
    () =>
      upscNodes
        .filter((n) => n.nodeType === 'exam' && Boolean(n.title?.trim()))
        .sort((a, b) => a.title.localeCompare(b.title)),
    [upscNodes]
  );

  const handleShareAllWithCoOwner = useCallback(async () => {
    setBusyKey('share_co_owner');
    setNotice(null);
    try {
      await ensureWorkspaceReady();
      const urls: string[] = [];
      for (const v of Object.values(modulesMap)) {
        if (typeof v === 'string' && v.trim()) urls.push(v.trim());
      }
      if (masterConfig?.masterDriveFolderUrlOrId) urls.push(masterConfig.masterDriveFolderUrlOrId);
      if (masterConfig?.sheetUrlOrId) urls.push(masterConfig.sheetUrlOrId);
      if (masterConfig?.controlSheetUrlOrId) urls.push(masterConfig.controlSheetUrlOrId);
      if (masterConfig?.handbookDocUrlOrId) urls.push(masterConfig.handbookDocUrlOrId);
      for (const s of masterConfig?.examSources || []) {
        if (s.sheetUrlOrId) urls.push(s.sheetUrlOrId);
        if (s.driveFolderUrlOrId) urls.push(s.driveFolderUrlOrId);
        if (s.docUrlOrId) urls.push(s.docUrlOrId);
      }
      const res = await grantCoOwnerEditorToAllFiles(urls);
      if (res.total === 0) {
        showNotice('No Google files linked yet.');
      } else {
        showNotice(
          `Editor access checked for ${CO_OWNER_EMAIL} across ${res.total} file(s): ${res.granted} newly shared, ${res.already} already active.`
        );
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        showNotice(`Reconnect ${REQUIRED_WORKSPACE_OWNER_EMAIL} to share files.`, 'error');
      } else {
        showNotice(err instanceof Error ? err.message : 'Failed to share Google files.', 'error');
      }
    } finally {
      setBusyKey(null);
    }
  }, [ensureWorkspaceReady, modulesMap, masterConfig, showNotice]);

  const findSourceForExam = useCallback(
    (exam: UpscTreeNode): ExamSheetSource | undefined => {
      const sources = masterConfig?.examSources || [];
      const slug = exam.title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const codeSlug = (exam.shortCode || '').toLowerCase().replace(/[^a-z0-9]+/g, '_');
      return sources.find(
        (s) =>
          (s.examNodeId && s.examNodeId === exam.id) ||
          s.examKey.toLowerCase() === slug ||
          (codeSlug && s.examKey.toLowerCase() === codeSlug) ||
          s.label.toLowerCase() === exam.title.toLowerCase()
      );
    },
    [masterConfig?.examSources]
  );

  const miniAnalytics = useMemo(() => {
    const validPayments = payments.filter((p) => p.status === 'captured' || p.status === 'test_captured');
    const totalRev = Math.round(
      validPayments.reduce((s, p) => s + (Number(p.amountINR) || 0), 0) +
        donations.reduce((s, d) => s + (Number(d.amountInr) || 0), 0)
    );
    const examAttemptMap = new Map<string, number>();
    for (const a of attempts) {
      const name = (a.examName || 'General').trim();
      examAttemptMap.set(name, (examAttemptMap.get(name) || 0) + 1);
    }
    const topExams = Array.from(examAttemptMap.entries())
      .map(([name, count]) => ({ name: name.slice(0, 18), count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const stateMap = new Map<string, number>();
    const citySet = new Set<string>();
    for (const u of users) {
      if (u.state?.trim()) stateMap.set(u.state.trim(), (stateMap.get(u.state.trim()) || 0) + 1);
      if (u.city?.trim()) citySet.add(u.city.trim());
    }
    const topStates = Array.from(stateMap.entries())
      .map(([name, count]) => ({ name: name.slice(0, 18), count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const revByPlanMap = new Map<string, number>();
    for (const p of validPayments) {
      const k = (p.planTitle || p.title || 'Pass').slice(0, 18);
      revByPlanMap.set(k, (revByPlanMap.get(k) || 0) + (Number(p.amountINR) || 0));
    }
    const revByPlan = Array.from(revByPlanMap.entries())
      .map(([name, amount]) => ({ name, amount: Math.round(amount) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);

    const ratingBuckets = [1, 2, 3, 4, 5].map((r) => ({ rating: `${r}★`, count: 0 }));
    let rSum = 0;
    let rCnt = 0;
    for (const c of comments) {
      const r = Number(c.rating);
      if (r >= 1 && r <= 5) {
        ratingBuckets[Math.round(r) - 1].count += 1;
        rSum += r;
        rCnt += 1;
      }
    }

    const activeBannersBySlot = new Map<string, number>();
    for (const b of banners) {
      if (!b.isActive) continue;
      const k = b.slot.replace(/_/g, ' ');
      activeBannersBySlot.set(k, (activeBannersBySlot.get(k) || 0) + 1);
    }

    const refRewards = referrals.reduce(
      (s, r) => s + (Number(r.referrerRewardInr) || 0) + (Number(r.refereeRewardInr) || 0),
      0
    );

    return {
      totalRev,
      passOrders: validPayments.length,
      donationCount: donations.length,
      topExams,
      topStates,
      citiesCount: citySet.size,
      revByPlan,
      ratingBuckets,
      avgRating: rCnt > 0 ? Number((rSum / rCnt).toFixed(1)) : 0,
      ratingCount: rCnt,
      activeCoupons: coupons.filter((c) => c.isActive).length,
      totalCouponUses: coupons.reduce((s, c) => s + (Number(c.usedCount) || 0), 0),
      refRewards: Math.round(refRewards),
      activeBannersBySlot: Array.from(activeBannersBySlot.entries()).map(([name, count]) => ({ name, count })),
      featuresStats: countEnabledSiteFeatures(siteSettings),
      avgAccuracy: attempts.length > 0 ? Math.round(attempts.reduce((s, a) => s + (Number(a.accuracyPct) || 0), 0) / attempts.length) : 0,
      avgStreak: users.length > 0 ? Math.round(users.reduce((s, u) => s + (Number(u.currentStreakDays) || 0), 0) / users.length) : 0,
    };
  }, [payments, donations, attempts, users, comments, coupons, referrals, banners, siteSettings]);

  const activeTreeItem = useMemo(
    () => (section === 'points_rate' || section === 'analysis' ? undefined : findTreeItem(section)),
    [section]
  );

  const currentNavSnapshot = useCallback(
    (): AdminNavSnapshot => ({
      section,
      overviewTab,
      examsTab,
      teamTab,
      moneyTab,
      paymentsTab,
      studentsTab,
      alertsTab,
      settingsTab,
      docsTab,
      analysisPage,
      examTierFilter,
      folderHomeId,
      scrollTop: mainScrollRef.current?.scrollTop || 0,
    }),
    [
      section,
      overviewTab,
      examsTab,
      teamTab,
      moneyTab,
      paymentsTab,
      studentsTab,
      alertsTab,
      settingsTab,
      docsTab,
      analysisPage,
      examTierFilter,
      folderHomeId,
    ]
  );

  const applyNavSnapshot = useCallback((snap: AdminNavSnapshot) => {
    setSection(snap.section);
    setOverviewTab(snap.overviewTab);
    setExamsTab(snap.examsTab);
    setTeamTab(snap.teamTab);
    setMoneyTab(snap.moneyTab);
    setPaymentsTab(snap.paymentsTab);
    setStudentsTab(snap.studentsTab);
    setAlertsTab(snap.alertsTab);
    setSettingsTab(snap.settingsTab);
    setDocsTab(snap.docsTab);
    setAnalysisPage(snap.analysisPage || 'overview');
    setExamTierFilter(snap.examTierFilter);
    setFolderHomeId(snap.folderHomeId);
    pendingScrollTopRef.current = snap.scrollTop || 0;
    setMobileNavOpen(false);
    setNotice(null);
  }, []);

  // Restore exact scroll offset after Back/Forward re-renders the view
  useEffect(() => {
    if (pendingScrollTopRef.current === null) return;
    const targetTop = pendingScrollTopRef.current;
    pendingScrollTopRef.current = null;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        mainScrollRef.current?.scrollTo({ top: targetTop, behavior: 'auto' });
      });
    });
  }, [
    section,
    overviewTab,
    examsTab,
    teamTab,
    moneyTab,
    paymentsTab,
    studentsTab,
    alertsTab,
    settingsTab,
    docsTab,
    analysisPage,
    examTierFilter,
    folderHomeId,
  ]);

  // Seed initial history entry with Admin snapshot so even the first Back step restores accurately
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const curState = (window.history.state || {}) as Record<string, unknown>;
    if (!curState.svAdmin) {
      const snap = currentNavSnapshot();
      window.history.replaceState({ ...curState, svAdmin: snap, svAdminDepth: 0 }, '');
      adminHistoryDepthRef.current = 0;
    } else if (typeof curState.svAdminDepth === 'number') {
      adminHistoryDepthRef.current = curState.svAdminDepth;
      setCanGoBackInAdmin(curState.svAdminDepth > 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen to browser/device Back & Forward buttons to restore exact Admin state & scroll
  useEffect(() => {
    const onPopState = (ev: PopStateEvent) => {
      if (mobileNavOpenRef.current) {
        setMobileNavOpen(false);
      }
      const state = ev.state as { svAdmin?: AdminNavSnapshot; svAdminDepth?: number } | null;
      if (state?.svAdmin) {
        const depth = typeof state.svAdminDepth === 'number' ? state.svAdminDepth : 0;
        adminHistoryDepthRef.current = depth;
        setCanGoBackInAdmin(depth > 0);
        applyNavSnapshot(state.svAdmin);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyNavSnapshot]);

  const navigateNav = useCallback(
    (patch: Partial<Omit<AdminNavSnapshot, 'scrollTop'>>, resetScroll = false) => {
      const current = currentNavSnapshot();
      const next: AdminNavSnapshot = {
        ...current,
        ...patch,
        scrollTop: resetScroll ? 0 : current.scrollTop,
      };
      if (areNavSnapshotsEqual(current, next)) return;

      // Save exact outgoing scroll position into the current history entry before pushing
      const existingState = (window.history.state || {}) as Record<string, unknown>;
      window.history.replaceState(
        { ...existingState, svAdmin: current, svAdminDepth: adminHistoryDepthRef.current },
        ''
      );

      const nextDepth = adminHistoryDepthRef.current + 1;
      adminHistoryDepthRef.current = nextDepth;
      setCanGoBackInAdmin(true);
      window.history.pushState(
        { ...existingState, svAdmin: next, svAdminDepth: nextDepth },
        ''
      );
      applyNavSnapshot(next);
    },
    [currentNavSnapshot, applyNavSnapshot]
  );

  const handleAdminBack = useCallback(() => {
    if (mobileNavOpen) {
      setMobileNavOpen(false);
      return;
    }
    if (adminHistoryDepthRef.current > 0) {
      window.history.back();
      return;
    }
    if (section !== 'overview' || folderHomeId !== null || overviewTab !== 'folders') {
      navigateNav({ section: 'overview', folderHomeId: null, overviewTab: 'folders' }, true);
      return;
    }
    onExitAdmin();
  }, [mobileNavOpen, section, folderHomeId, overviewTab, navigateNav, onExitAdmin]);

  const selectSection = useCallback(
    (id: SectionId) => {
      if (id === 'free_mocks') {
        navigateNav({ section: 'exams', examTierFilter: 'sample', examsTab: 'sheets' }, true);
      } else if (id === 'coupons') {
        navigateNav({ section: 'plans', moneyTab: 'coupons' }, true);
      } else if (id === 'referrals') {
        navigateNav({ section: 'plans', moneyTab: 'referrals' }, true);
      } else if (id === 'manual_qr') {
        navigateNav({ section: 'payments', paymentsTab: 'qr' }, true);
      } else if (id === 'locations') {
        navigateNav({ section: 'students', studentsTab: 'locations' }, true);
      } else if (id === 'faqs') {
        navigateNav({ section: 'notifications', alertsTab: 'faqs' }, true);
      } else if (id === 'comments') {
        navigateNav({ section: 'notifications', alertsTab: 'reviews' }, true);
      } else if (id === 'features') {
        navigateNav({ section: 'settings', settingsTab: 'features' }, true);
      } else if (id === 'contact') {
        navigateNav({ section: 'settings', settingsTab: 'contact' }, true);
      } else if (id === 'policies') {
        navigateNav({ section: 'google_files', docsTab: 'policies' }, true);
      } else if (id === 'handbook') {
        navigateNav({ section: 'google_files', docsTab: 'handbook' }, true);
      } else if (id === 'overview') {
        navigateNav({ section: 'overview', folderHomeId: null, overviewTab: 'folders' }, true);
      } else {
        navigateNav({ section: id }, true);
      }
    },
    [navigateNav]
  );

  const handleCleanHomeAction = useCallback(
    (id: CleanHomeActionId) => {
      switch (id) {
        case 'exams':
          navigateNav({ section: 'exams', examsTab: 'sheets' }, true);
          break;
        case 'sync_status':
          navigateNav({ section: 'google_files', docsTab: 'sync_status' }, true);
          break;
        case 'students':
          navigateNav({ section: 'students', studentsTab: 'directory' }, true);
          break;
        case 'payments':
          navigateNav({ section: 'payments', paymentsTab: 'orders' }, true);
          break;
        case 'points_rate':
          navigateNav({ section: 'points_rate' }, true);
          break;
        case 'switches':
          navigateNav({ section: 'settings', settingsTab: 'features' }, true);
          break;
        case 'errors':
          navigateNav({ section: 'errors' }, true);
          break;
        case 'plans':
          navigateNav({ section: 'plans', moneyTab: 'plans' }, true);
          break;
        case 'sheet_access':
          navigateNav({ section: 'google_files', docsTab: 'access' }, true);
          break;
        case 'manual_qr':
          navigateNav({ section: 'payments', paymentsTab: 'qr' }, true);
          break;
        case 'notifications':
          navigateNav({ section: 'notifications', alertsTab: 'banners' }, true);
          break;
        case 'memory_games':
          navigateNav({ section: 'memory_games' }, true);
          break;
        case 'hub_buttons':
          navigateNav({ section: 'hub_buttons' }, true);
          break;
        case 'team':
          navigateNav({ section: 'team' }, true);
          break;
        case 'locations':
          navigateNav({ section: 'students', studentsTab: 'locations' }, true);
          break;
        case 'analytics':
          navigateNav({ section: 'analysis', analysisPage: 'overview' }, true);
          break;
        case 'settings':
          navigateNav({ section: 'settings', settingsTab: 'general' }, true);
          break;
        case 'env_vars':
          navigateNav({ section: 'env_vars' }, true);
          break;
        case 'policies':
          navigateNav({ section: 'google_files', docsTab: 'policies' }, true);
          break;
        case 'handbook':
          navigateNav({ section: 'google_files', docsTab: 'handbook' }, true);
          break;
        case 'google_files':
          navigateNav({ section: 'google_files', docsTab: 'files' }, true);
          break;
      }
    },
    [navigateNav]
  );

  const activeSidebarTarget = useMemo((): SidebarNavTarget => {
    if (section === 'overview') return overviewTab === 'analytics' ? 'analysis_overview' : 'overview';
    if (section === 'exams') {
      if (examsTab === 'tree') return 'exams_tree';
      if (examTierFilter === 'free' || examTierFilter === 'sample') return 'exams_free';
      return 'exams_sheets';
    }
    if (section === 'memory_games') return 'memory_games';
    if (section === 'hub_buttons') return 'hub_buttons';
    if (section === 'students') return studentsTab === 'locations' ? 'locations' : 'students_list';
    if (section === 'points_rate') return 'points_rate';
    if (section === 'plans') {
      if (moneyTab === 'coupons') return 'coupons';
      if (moneyTab === 'referrals') return 'referrals';
      return 'plans';
    }
    if (section === 'payments') return paymentsTab === 'qr' ? 'payments_qr' : 'payments_orders';
    if (section === 'notifications') {
      if (alertsTab === 'push') return 'alerts_push';
      if (alertsTab === 'queries') return 'alerts_queries';
      if (alertsTab === 'faqs') return 'alerts_faqs';
      if (alertsTab === 'reviews') return 'alerts_reviews';
      return 'alerts_banners';
    }
    if (section === 'analysis') {
      if (analysisPage === 'revenue') return 'analysis_revenue';
      if (analysisPage === 'students') return 'analysis_students';
      if (analysisPage === 'tests') return 'analysis_tests';
      if (analysisPage === 'offers') return 'analysis_offers';
      if (analysisPage === 'features') return 'analysis_features';
      if (analysisPage === 'errors') return 'analysis_errors';
      return 'analysis_overview';
    }
    if (section === 'google_files') {
      if (docsTab === 'access') return 'sheet_access';
      if (docsTab === 'policies') return 'policies';
      if (docsTab === 'handbook') return 'handbook';
      if (docsTab === 'files') return 'google_files';
      return 'sync_status';
    }
    if (section === 'settings') {
      if (settingsTab === 'features') return 'switches';
      if (settingsTab === 'appearance') return 'settings_appearance';
      if (settingsTab === 'contact') return 'settings_contact';
      return 'settings_general';
    }
    if (section === 'team') return teamTab === 'tree' ? 'team_tree' : 'team_simple';
    if (section === 'errors') return 'errors';
    if (section === 'env_vars') return 'env_vars';
    return 'overview';
  }, [
    section,
    overviewTab,
    examsTab,
    examTierFilter,
    studentsTab,
    moneyTab,
    paymentsTab,
    alertsTab,
    analysisPage,
    docsTab,
    settingsTab,
    teamTab,
  ]);

  const handleSidebarSelect = useCallback(
    (target: SidebarNavTarget) => {
      switch (target) {
        case 'overview':
          navigateNav({ section: 'overview', overviewTab: 'folders', folderHomeId: null }, true);
          break;
        case 'exams_sheets':
          navigateNav({ section: 'exams', examsTab: 'sheets', examTierFilter: 'all' }, true);
          break;
        case 'exams_tree':
          navigateNav({ section: 'exams', examsTab: 'tree' }, true);
          break;
        case 'exams_free':
          navigateNav({ section: 'exams', examsTab: 'sheets', examTierFilter: 'free' }, true);
          break;
        case 'memory_games':
          navigateNav({ section: 'memory_games' }, true);
          break;
        case 'hub_buttons':
          navigateNav({ section: 'hub_buttons' }, true);
          break;
        case 'students_list':
          navigateNav({ section: 'students', studentsTab: 'directory' }, true);
          break;
        case 'sheet_access':
          navigateNav({ section: 'google_files', docsTab: 'access' }, true);
          break;
        case 'points_rate':
          navigateNav({ section: 'points_rate' }, true);
          break;
        case 'locations':
          navigateNav({ section: 'students', studentsTab: 'locations' }, true);
          break;
        case 'plans':
          navigateNav({ section: 'plans', moneyTab: 'plans' }, true);
          break;
        case 'coupons':
          navigateNav({ section: 'plans', moneyTab: 'coupons' }, true);
          break;
        case 'referrals':
          navigateNav({ section: 'plans', moneyTab: 'referrals' }, true);
          break;
        case 'payments_orders':
          navigateNav({ section: 'payments', paymentsTab: 'orders' }, true);
          break;
        case 'payments_qr':
          navigateNav({ section: 'payments', paymentsTab: 'qr' }, true);
          break;
        case 'alerts_banners':
          navigateNav({ section: 'notifications', alertsTab: 'banners' }, true);
          break;
        case 'alerts_push':
          navigateNav({ section: 'notifications', alertsTab: 'push' }, true);
          break;
        case 'alerts_queries':
          navigateNav({ section: 'notifications', alertsTab: 'queries' }, true);
          break;
        case 'alerts_faqs':
          navigateNav({ section: 'notifications', alertsTab: 'faqs' }, true);
          break;
        case 'alerts_reviews':
          navigateNav({ section: 'notifications', alertsTab: 'reviews' }, true);
          break;
        case 'analysis_overview':
          navigateNav({ section: 'analysis', analysisPage: 'overview' }, true);
          break;
        case 'analysis_revenue':
          navigateNav({ section: 'analysis', analysisPage: 'revenue' }, true);
          break;
        case 'analysis_students':
          navigateNav({ section: 'analysis', analysisPage: 'students' }, true);
          break;
        case 'analysis_tests':
          navigateNav({ section: 'analysis', analysisPage: 'tests' }, true);
          break;
        case 'analysis_offers':
          navigateNav({ section: 'analysis', analysisPage: 'offers' }, true);
          break;
        case 'analysis_features':
          navigateNav({ section: 'analysis', analysisPage: 'features' }, true);
          break;
        case 'analysis_errors':
          navigateNav({ section: 'analysis', analysisPage: 'errors' }, true);
          break;
        case 'sync_status':
          navigateNav({ section: 'google_files', docsTab: 'sync_status' }, true);
          break;
        case 'google_files':
          navigateNav({ section: 'google_files', docsTab: 'files' }, true);
          break;
        case 'switches':
          navigateNav({ section: 'settings', settingsTab: 'features' }, true);
          break;
        case 'settings_general':
          navigateNav({ section: 'settings', settingsTab: 'general' }, true);
          break;
        case 'settings_appearance':
          navigateNav({ section: 'settings', settingsTab: 'appearance' }, true);
          break;
        case 'settings_contact':
          navigateNav({ section: 'settings', settingsTab: 'contact' }, true);
          break;
        case 'team_simple':
          navigateNav({ section: 'team', teamTab: 'simple' }, true);
          break;
        case 'team_tree':
          navigateNav({ section: 'team', teamTab: 'tree' }, true);
          break;
        case 'errors':
          navigateNav({ section: 'errors' }, true);
          break;
        case 'env_vars':
          navigateNav({ section: 'env_vars' }, true);
          break;
        case 'policies':
          navigateNav({ section: 'google_files', docsTab: 'policies' }, true);
          break;
        case 'handbook':
          navigateNav({ section: 'google_files', docsTab: 'handbook' }, true);
          break;
      }
      setMobileNavOpen(false);
    },
    [navigateNav]
  );

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const show403Help = Boolean(
    notice?.tone === 'error' && /403|access_denied|test user|verification/i.test(notice.message)
  );

  const renderGoogleConnectionCard = () => {
    const missingTotal = missingModulesCount + missingExamNodes.length;
    const hasPermanentLinks = createdModulesCount > 0;

    const isLive = liveConnStatus === 'live';
    const isChecking = liveConnStatus === 'checking';
    const isLinked = isLive || isWorkspaceAccountLinked() || hasPermanentLinks;

    return (
      <div
        className={`rounded-xl border px-3.5 py-2.5 ${
          isLive
            ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/25'
            : isLinked
            ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/25'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                isLive
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : isChecking
                  ? 'text-slate-600 dark:text-slate-300'
                  : isLinked
                  ? 'text-slate-700 dark:text-slate-200'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {isChecking ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <span
                  className={`w-2 h-2 rounded-full ${
                    isLive ? 'bg-emerald-500' : isLinked ? 'bg-blue-500' : 'bg-amber-500'
                  }`}
                />
              )}
              {isLive ? 'Live' : isChecking ? 'Checking…' : isLinked ? 'Linked' : 'Offline'}
            </span>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
              {wsEmail || getWorkspaceLinkedEmail() || REQUIRED_WORKSPACE_OWNER_EMAIL}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {createdModulesCount}/{GOOGLE_ADMIN_MODULES.length} linked
              {missingExamNodes.length > 0 ? ` · ${missingExamNodes.length} pending` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isOwnerLevel && !isLive && (
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={connecting || settingUp}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A] hover:opacity-90 text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {connecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isLinked ? 'Refresh Session' : 'Connect Google'}
              </button>
            )}

            {isOwnerLevel && missingTotal > 0 && (
              <button
                type="button"
                onClick={() => void handleSetupGoogle()}
                disabled={settingUp || connecting}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {settingUp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {settingUp ? setupProgress || 'Creating…' : `Create Missing (${missingTotal})`}
              </button>
            )}

          </div>
        </div>
      </div>
    );
  };

  const renderSectionHeader = (title: string, _subtitle: string, moduleKey?: string, extra?: React.ReactNode) => {
    const isPoliciesDoc = moduleKey === 'policies_doc';
    const sheetTarget = !isPoliciesDoc && moduleKey ? resolveModuleSheetTarget(modulesMap, moduleKey) : null;
    const resolvedKey = !isPoliciesDoc && moduleKey ? resolveWorkbookKey(moduleKey) : undefined;
    const modDef = resolvedKey ? GOOGLE_ADMIN_MODULES.find((m) => m.key === resolvedKey) : undefined;

    let href = '';
    let label = '';
    let linkTitle = '';
    let iconProduct: GoogleModuleProduct = 'sheet';

    if (isPoliciesDoc) {
      const rawDoc = masterConfig?.handbookDocUrlOrId?.trim() || modulesMap.handbook_doc?.trim() || '';
      href = rawDoc ? buildExactDocUrl(rawDoc) : '';
      label = 'Open Policies Doc';
      linkTitle = 'Open Score Vault - Admin Handbook & Policies in Google Docs';
      iconProduct = 'doc';
    } else if (moduleKey) {
      const raw = sheetTarget?.url || (resolvedKey ? modulesMap[resolvedKey]?.trim() || modulesMap[moduleKey]?.trim() : '');
      iconProduct = modDef?.product || 'sheet';
      href = raw ? buildExactProductFileUrl(iconProduct, raw) : '';
      if (sheetTarget?.tabName) {
        label = `Open "${sheetTarget.tabName}" Tab`;
        linkTitle = `Open ${modDef?.fileName || 'Google Sheet'} — switch to the "${sheetTarget.tabName}" tab`;
      } else {
        label = `Open ${modDef ? productLabel(modDef.product) : 'File'}`;
        linkTitle = modDef?.fileName ? `Open ${modDef.fileName}` : label;
      }
    }

    return (
      <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{title}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {extra}
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                title={linkTitle}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
              >
                <ProductIcon product={iconProduct} />
                {label}
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            ) : modDef && isOwnerLevel ? (
              <button
                type="button"
                onClick={() => void handleSetupGoogle()}
                disabled={settingUp}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-dashed border-emerald-400 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {settingUp ? 'Creating…' : `Create ${productLabel(modDef.product)}`}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  };

  const renderSectionBody = () => {
    switch (section) {
      case 'analysis': {
        const analysisModKey =
          analysisPage === 'tests'
            ? 'exams_folder'
            : analysisPage === 'students'
            ? 'students'
            : analysisPage === 'revenue'
            ? 'payments'
            : analysisPage === 'offers'
            ? 'coupons'
            : analysisPage === 'features'
            ? 'features'
            : analysisPage === 'errors'
            ? 'error_logs'
            : undefined;
        const analysisExtra =
          analysisPage === 'overview' ? (
            <>
              <GoogleLinkBtn label="Firebase Analytics" href={GOOGLE_PRODUCT_LINKS.firebaseAnalytics} />
              <GoogleLinkBtn label="Google Analytics" href={ANALYTICS_URL} />
            </>
          ) : analysisPage === 'revenue' ? (
            <GoogleLinkBtn label="Looker Studio" href={LOOKER_URL} title="Connect Payments Sheet in Looker Studio" />
          ) : analysisPage === 'students' ? (
            <GoogleLinkBtn label="Firebase Auth" href={GOOGLE_PRODUCT_LINKS.firebaseAuthUsers} />
          ) : undefined;
        return (
          <div className="space-y-4">
            {renderSectionHeader('Reports', '', analysisModKey, analysisExtra)}
            <SubTabBar
              items={[
                { id: 'overview', label: 'Overview' },
                { id: 'tests', label: 'Tests' },
                { id: 'students', label: 'Students' },
                { id: 'revenue', label: 'Revenue' },
                { id: 'offers', label: 'Offers' },
                { id: 'features', label: 'Features' },
                { id: 'errors', label: 'Errors', count: errorLogs.filter((e) => e.status === 'open').length || undefined },
              ]}
              active={analysisPage}
              onChange={(nextPage) => navigateNav({ analysisPage: nextPage }, true)}
            />
            <AdminAnalysisPages
              page={analysisPage}
              users={users}
              tests={tests}
              passes={passes}
              payments={payments}
              donations={donations}
              attempts={attempts}
              coupons={coupons}
              referrals={referrals}
              comments={comments}
              errorLogs={errorLogs}
              siteSettings={siteSettings}
              upscNodes={upscNodes}
              activeRecallGames={activeRecallGames}
              hubButtons={hubButtons}
              pricingPlans={pricingPlans}
              banners={banners}
              hierarchyMembers={hierarchyMembers}
              googleLinkedCount={createdModulesCount}
              googleTotalCount={GOOGLE_ADMIN_MODULES.length}
              onOpenPage={(nextPage) => navigateNav({ analysisPage: nextPage }, true)}
            />
          </div>
        );
      }

      case 'overview':
        return overviewTab === 'analytics' ? (
          <div className="space-y-5">
            {renderSectionHeader(
              'Summary & Goals',
              '',
              undefined,
              <>
                <GoogleLinkBtn label="Firebase Analytics" href={GOOGLE_PRODUCT_LINKS.firebaseAnalytics} />
                <GoogleLinkBtn label="Google Analytics" href={ANALYTICS_URL} />
              </>
            )}
            <AdminAnalysisPages
              page="overview"
              users={users}
              tests={tests}
              passes={passes}
              payments={payments}
              donations={donations}
              attempts={attempts}
              coupons={coupons}
              referrals={referrals}
              comments={comments}
              errorLogs={errorLogs}
              siteSettings={siteSettings}
              upscNodes={upscNodes}
              activeRecallGames={activeRecallGames}
              hubButtons={hubButtons}
              pricingPlans={pricingPlans}
              banners={banners}
              hierarchyMembers={hierarchyMembers}
              googleLinkedCount={createdModulesCount}
              googleTotalCount={GOOGLE_ADMIN_MODULES.length}
              onOpenPage={(nextPage) => navigateNav({ section: 'analysis', analysisPage: nextPage }, true)}
            />
          </div>
        ) : (
          <AdminCleanHome
            counts={{
              exams: topExamsList.length,
              tests: tests.length,
              students: users.length,
              orders: miniAnalytics.passOrders,
              revenueInr: miniAnalytics.totalRev,
              openErrors: errorLogs.filter((e) => e.status === 'open').length,
              plans: pricingPlans.length || passPlans.length,
              featuresEnabled: miniAnalytics.featuresStats.on,
              featuresTotal: miniAnalytics.featuresStats.total,
              pointsPerUnit: Math.max(1, Math.floor(Number(ptsPerUnit) || 1)),
              rupeesPerUnit: Math.max(1, Math.floor(Number(rsPerUnit) || 1)),
              pointsEnabled: ptsCashEnabled,
            }}
            modulesMap={modulesMap}
            withOwnerAuth={withOwnerAuth}
            isOwnerLevel={isOwnerLevel}
            wsConnected={wsConnected}
            wsEmail={wsEmail}
            syncing={syncing}
            settingUp={settingUp}
            onAction={handleCleanHomeAction}
            onConnectGoogle={() => void handleConnect()}
            onSetupGoogle={() => void handleSetupGoogle()}
            onSyncNow={() => void handleSync()}
          />
        );

      case 'exams': {
        const allTestNodes = upscNodes.filter((n) => n.nodeType === 'test');
        const tierCounts = { free: 0, sample: 0, paid: 0 };
        for (const t of allTestNodes) {
          tierCounts[classifyTestTier(t, siteSettings.freeSampleTestId)] += 1;
        }
        const examRows = topExamsList.map((exam) => {
          const childSections = upscNodes.filter((n) => n.parentId === exam.id && n.nodeType === 'category');
          const childSecIds = new Set(childSections.map((c) => c.id));
          const childTests = allTestNodes.filter((n) => childSecIds.has(n.parentId) || n.parentId === exam.id);
          const counts = { free: 0, sample: 0, paid: 0 };
          for (const t of childTests) {
            counts[classifyTestTier(t, siteSettings.freeSampleTestId)] += 1;
          }
          const matchingTests =
            examTierFilter === 'all'
              ? childTests
              : childTests.filter((t) => classifyTestTier(t, siteSettings.freeSampleTestId) === examTierFilter);
          return { exam, childSections, childTests, counts, matchingTests };
        });

        const visibleExamRows =
          examTierFilter === 'all'
            ? examRows
            : examRows.filter((row) => row.matchingTests.length > 0);

        return (
          <div className="space-y-4">
            {renderSectionHeader('Exams', '', 'exams_folder')}
            <SubTabBar
              items={[
                { id: 'sheets', label: 'Exams', count: topExamsList.length },
                { id: 'tree', label: 'Edit Catalog', count: allTestNodes.length },
              ]}
              active={examsTab}
              onChange={(id) => navigateNav({ examsTab: id }, true)}
            />

            {examsTab === 'tree' ? (
              <AdminUpscTreeTab
                nodes={upscNodes}
                recallNodes={activeRecallNodes}
                recallGames={activeRecallGames}
                hubButtons={hubButtons}
                seeding={seeding}
                onSeedUpscTree={onSeedUpscTree}
                onDeleteExam={handleDeleteExam}
                onNotify={showNotice}
              />
            ) : (
            <>
            <form onSubmit={(e) => void handleCreateExam(e)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
                placeholder="New exam name (e.g. SBI Clerk, UPSC)"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
              <input
                type="text"
                value={examNote}
                onChange={(e) => setExamNote(e.target.value)}
                placeholder="Note (optional)"
                className="sm:w-52 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
              <button
                type="submit"
                disabled={busyKey === 'exams' || examName.trim().length < 2}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {busyKey === 'exams' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Add Exam
              </button>
            </form>

            {lastCreatedExam && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{lastCreatedExam.label} — Drive folder ready</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setLastCreatedExam(null)}
                    aria-label="Dismiss created links"
                    className="text-emerald-700/70 hover:text-emerald-900 dark:text-emerald-300/70 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <a
                    href={buildDirectFolderUrl(lastCreatedExam.folderUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Open Drive Folder
                    <ExternalLink className="w-3 h-3 opacity-80" />
                  </a>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <SubTabBar
                items={[
                  { id: 'all', label: 'All Exams', count: allTestNodes.length },
                  { id: 'free', label: 'Free', count: tierCounts.free },
                  { id: 'sample', label: 'Sample', count: tierCounts.sample },
                  { id: 'paid', label: 'Paid', count: tierCounts.paid },
                ]}
                active={examTierFilter}
                onChange={(id) => navigateNav({ examTierFilter: id }, false)}
              />
            </div>

            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500">
                {examTierFilter === 'all'
                  ? `All Exam Files (${visibleExamRows.length})`
                  : `${examTierFilter.charAt(0).toUpperCase() + examTierFilter.slice(1)} Exams (${visibleExamRows.length})`}
              </div>
              {visibleExamRows.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">
                  {examTierFilter === 'all'
                    ? 'No exams yet. Enter an exam name above to create its single Sheet and Drive folder.'
                    : `No ${examTierFilter} tests found yet. Set "${examTierFilter.charAt(0).toUpperCase() + examTierFilter.slice(1)}" in an exam's Sheet and click Sync Flow.`}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleExamRows.map(({ exam, childSections, childTests, counts, matchingTests }) => {
                    const src = findSourceForExam(exam);
                    const hasSheet = Boolean(
                      src?.sheetUrlOrId?.trim() || src?.driveFolderUrlOrId?.trim()
                    );
                    const singleLink = resolveSingleExamLink(src);
                    const deleting = deletingId === exam.id;
                    const syncingFlow = busyKey === `flow_${exam.id}`;
                    const missingCols = headerWarnings[exam.id] || [];

                    return (
                      <div key={exam.id} className="px-5 py-3.5 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="min-w-0">
                            {singleLink ? (
                              <a
                                href={singleLink.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={singleLink.label}
                                className="inline-flex items-center gap-2 text-sm font-semibold hover:text-blue-600 hover:underline truncate max-w-full"
                              >
                                {singleLink.kind === 'folder' ? (
                                  <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                                ) : singleLink.kind === 'doc' ? (
                                  <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                                ) : (
                                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                                )}
                                <span className="truncate">{exam.title}</span>
                                <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 dark:text-slate-300 truncate">
                                <FileSpreadsheet className="w-4 h-4 text-slate-400 shrink-0" />
                                <span className="truncate">{exam.title}</span>
                              </span>
                            )}
                            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                              {childSections.length} sections · {childTests.length} tests
                              {childTests.length > 0 && (
                                <>
                                  {' · '}
                                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{counts.free} Free</span>
                                  {' · '}
                                  <span className="text-indigo-700 dark:text-indigo-400 font-semibold">{counts.sample} Sample</span>
                                  {' · '}
                                  <span className="text-amber-700 dark:text-amber-400 font-semibold">{counts.paid} Paid</span>
                                </>
                              )}
                            </p>
                            {missingCols.length > 0 && (
                              <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                <span>Header Lock: sync aborted — missing {missingCols.join(', ')}</span>
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold shrink-0">
                            {singleLink && (
                              <a
                                href={singleLink.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={
                                  singleLink.kind === 'folder'
                                    ? `Open ${exam.title} Google Drive folder`
                                    : singleLink.label
                                }
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap"
                              >
                                <FolderOpen className="w-3 h-3" />
                                Drive
                              </a>
                            )}
                            {!src?.driveFolderUrlOrId?.trim() && !src?.sheetUrlOrId?.trim() && (
                              configLoaded ? (
                                <button
                                  type="button"
                                  disabled={busyKey === `files_${exam.id}`}
                                  onClick={() => void handleCreateExamFiles(exam, src)}
                                  title="Create Google Drive folder (1 subfolder + 1 Sheet)"
                                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                >
                                  {busyKey === `files_${exam.id}` ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Plus className="w-3 h-3" />
                                  )}
                                  {busyKey === `files_${exam.id}` ? 'Creating…' : 'Create Files'}
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-slate-400 whitespace-nowrap">
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                  Loading…
                                </span>
                              )
                            )}
                            {hasSheet && (
                              <button
                                type="button"
                                disabled={syncingFlow}
                                onClick={() => void handleSyncExamFlow(exam, src)}
                                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 ${syncingFlow ? 'animate-spin' : ''}`} />
                                {syncingFlow ? 'Syncing…' : 'Sync'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => navigateNav({ section: 'exams', examsTab: 'tree' }, true)}
                              aria-label={`Edit ${exam.title}`}
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() =>
                                requestDoubleConfirm({
                                  title: exam.title,
                                  message: `This will permanently delete "${exam.title}", all ${childSections.length} section(s), ${childTests.length} test(s), all linked Google Drive folder & Sheet files, and all links attached to this exam.`,
                                  confirmLabel: 'Yes, Delete Exam (2/2)',
                                  onConfirm: () => handleDeleteExam(exam),
                                })
                              }
                              aria-label={`Delete ${exam.title}`}
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                            >
                              {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>

                        {examTierFilter !== 'all' && matchingTests.length > 0 && (
                          <div className="pl-6 flex flex-wrap gap-1.5">
                            {matchingTests.slice(0, 12).map((t) => (
                              <span
                                key={t.id}
                                className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                                  examTierFilter === 'paid'
                                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                                    : examTierFilter === 'sample'
                                    ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300'
                                    : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                                }`}
                              >
                                {t.title}
                              </span>
                            ))}
                            {matchingTests.length > 12 && (
                              <span className="text-[11px] text-slate-400">+{matchingTests.length - 12} more</span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            </>
            )}
          </div>
        );
      }

      case 'memory_games':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Memory Games', 'Manage flashcards & active recall games.', 'memory_games')}
            <AdminActiveRecallTab
              treeNodes={activeRecallNodes}
              games={activeRecallGames}
              upscNodes={upscNodes}
              hubButtons={hubButtons}
              onNotify={showNotice}
            />
          </div>
        );

      case 'hub_buttons':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Home Buttons', 'Manage homepage & hub navigation cards.', 'hub_buttons')}
            <AdminHubButtonsTab
              hubButtons={hubButtons}
              upscNodes={upscNodes}
              activeRecallNodes={activeRecallNodes}
              activeRecallGames={activeRecallGames}
              onOpenTree={(target) => {
                if (target === 'active_recall') selectSection('memory_games');
                else navigateNav({ section: 'exams', examsTab: 'tree' }, true);
              }}
              onNotify={showNotice}
            />
          </div>
        );

      case 'plans': {
        const headerMeta =
          moneyTab === 'coupons'
            ? { title: 'Discount Codes', desc: 'Type code & amount → auto-saved to Discount Codes Sheet.', modKey: 'coupons' }
            : moneyTab === 'referrals'
            ? { title: 'Refer & Earn', desc: 'Equal points awarded to BOTH the referrer and the new user.', modKey: 'referrals' }
            : { title: 'Passes & Offers', desc: 'Manage passes, discount codes & Refer & Earn in one place.', modKey: 'plans' };

        return (
          <div className="space-y-4">
            {renderSectionHeader('Payments', '', headerMeta.modKey)}
            <SubTabBar
              items={[
                { id: 'orders', label: 'Orders', count: payments.length },
                { id: 'plans', label: 'Plans', count: pricingPlans.length },
                { id: 'qr', label: 'QR' },
                { id: 'coupons', label: 'Coupons', count: coupons.length },
                { id: 'referrals', label: 'Referrals' },
              ]}
              active={moneyTab}
              onChange={(id) => {
                if (id === 'orders') navigateNav({ section: 'payments', paymentsTab: 'orders' }, true);
                else if (id === 'qr') navigateNav({ section: 'payments', paymentsTab: 'qr' }, true);
                else navigateNav({ section: 'plans', moneyTab: id as 'plans' | 'coupons' | 'referrals' }, true);
              }}
            />

            {moneyTab === 'plans' && (
              <>
                <MiniStats
                  items={[
                    { label: 'Active Plans', value: pricingPlans.filter((p) => p.isActive).length },
                    { label: 'Revenue', value: `₹${miniAnalytics.totalRev.toLocaleString('en-IN')}`, accent: 'text-emerald-700 dark:text-emerald-400' },
                    { label: 'Orders', value: miniAnalytics.passOrders },
                    { label: 'Total Plans', value: pricingPlans.length },
                  ]}
                />
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!passName.trim()) return;
                    setBusyKey('plans');
                    try {
                      const msg = await quickCreateModuleItem({
                        kind: 'pass',
                        text: passName,
                        extra: { priceInr: Number(passPrice) || 199, days: Number(passDays) || 90 },
                        modules: modulesMap,
                      });
                      setPassName('');
                      showNotice(msg);
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Failed.', 'error');
                    } finally {
                      setBusyKey(null);
                    }
                  }}
                  className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-2"
                >
                  <input value={passName} onChange={(e) => setPassName(e.target.value)} placeholder="Pass name (e.g. All Exams 90d)" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                  <input type="number" value={passPrice} onChange={(e) => setPassPrice(e.target.value)} placeholder="₹ Price" className="w-full sm:w-28 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                  <input type="number" value={passDays} onChange={(e) => setPassDays(e.target.value)} placeholder="Days" className="w-full sm:w-24 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                  <button type="submit" disabled={busyKey === 'plans' || !passName.trim()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap">
                    {busyKey === 'plans' ? 'Adding…' : 'Add & Send to Sheet'}
                  </button>
                </form>
                {miniAnalytics.revByPlan.length > 0 && (
                  <ChartCard title="Revenue by Plan">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={miniAnalytics.revByPlan} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(val) => [`₹${Number(val || 0).toLocaleString('en-IN')}`, 'Revenue']} contentStyle={TOOLTIP_STYLE} />
                        <Bar dataKey="amount" fill="#059669" radius={[0, 6, 6, 0]} maxBarSize={22} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                )}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                  {pricingPlans.length === 0 ? (
                    <p className="p-6 text-xs text-slate-500 text-center">No plans yet.</p>
                  ) : (
                    pricingPlans.map((p) => (
                      <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                        <span className="font-semibold truncate">{p.title}</span>
                        <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0">
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">₹{p.priceINR}</span>
                          <span className="text-slate-500">{p.validityDays}d</span>
                          <span className={`font-sans font-bold ${p.isActive ? 'text-emerald-600' : 'text-slate-400'}`}>{p.isActive ? 'ON' : 'OFF'}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {moneyTab === 'coupons' && (
              <AdminCouponsTab
                coupons={coupons}
                plans={passPlans}
                exams={exams}
                onNotify={showNotice}
              />
            )}

            {moneyTab === 'referrals' && (
              <AdminReferralsTab
                siteSettings={siteSettings}
                referrals={referrals}
                onNotify={showNotice}
              />
            )}
          </div>
        );
      }

      case 'payments':
        return (
          <div className="space-y-4">
            {renderSectionHeader(
              'Payments',
              '',
              paymentsTab === 'qr' ? 'manual_qr' : 'payments',
              paymentsTab === 'orders' ? (
                <GoogleLinkBtn label="Firestore Data" href={GOOGLE_PRODUCT_LINKS.firestoreData} title="Inspect live payment records in Firestore" />
              ) : undefined
            )}
            <SubTabBar
              items={[
                { id: 'orders', label: 'Orders', count: payments.length },
                { id: 'plans', label: 'Plans', count: pricingPlans.length },
                { id: 'qr', label: 'QR' },
                { id: 'coupons', label: 'Coupons', count: coupons.length },
                { id: 'referrals', label: 'Referrals' },
              ]}
              active={paymentsTab}
              onChange={(id) => {
                if (id === 'orders' || id === 'qr') navigateNav({ section: 'payments', paymentsTab: id }, true);
                else navigateNav({ section: 'plans', moneyTab: id as 'plans' | 'coupons' | 'referrals' }, true);
              }}
            />

            {paymentsTab === 'orders' ? (
              <AdminPaymentsTab
                payments={payments}
                subscriptions={subscriptions}
                users={users}
                onNotify={showNotice}
              />
            ) : (
              <AdminManualQrTab
                siteSettings={siteSettings}
                adminAccess={adminAccess}
                users={users}
                pricingPlans={pricingPlans}
                coupons={coupons}
                onNotify={showNotice}
                embeddedMode
              />
            )}
          </div>
        );

      case 'notifications': {
        const alertHeader =
          alertsTab === 'faqs'
            ? { title: 'Help FAQs', desc: 'Add Question & Answer in 2 lines → auto-added to Help FAQs Sheet.', modKey: 'faqs' }
            : alertsTab === 'reviews'
            ? { title: 'Comments & Reviews', desc: 'Ratings & feedback analysis synced straight to Google Sheets.', modKey: 'comments' }
            : { title: 'Alerts, FAQs & Reviews', desc: 'Manage front-page banners, FAQs & student reviews in one place.', modKey: 'notifications' };
        return (
          <div className="space-y-4">
            {renderSectionHeader(
              'Alerts',
              '',
              alertHeader.modKey,
              alertsTab === 'banners' ? (
                <GoogleLinkBtn label="Calendar" href={CALENDAR_URL} title="Schedule campaign & exam reminders in Google Calendar" />
              ) : alertsTab === 'queries' ? (
                <>
                  <GoogleLinkBtn label="Forms" href={FORMS_URL} title="Manage feedback forms in Google Forms" />
                  <GoogleLinkBtn label="Gmail" href={GMAIL_URL} title={`Reply from ${REQUIRED_WORKSPACE_OWNER_EMAIL}`} />
                </>
              ) : undefined
            )}
            <SubTabBar
              items={[
                { id: 'banners', label: 'Banners', count: banners.length },
                { id: 'push', label: 'Push' },
                { id: 'queries', label: 'Queries' },
                { id: 'faqs', label: 'FAQs' },
                { id: 'reviews', label: 'Reviews' },
              ]}
              active={alertsTab}
              onChange={(id) => navigateNav({ alertsTab: id }, true)}
            />

            {alertsTab === 'banners' && (
              <>
                <MiniStats
                  items={[
                    { label: 'Active', value: banners.filter((b) => b.isActive).length, accent: 'text-emerald-700 dark:text-emerald-400' },
                    { label: 'Total', value: banners.length },
                    { label: 'Bell Switch', value: siteSettings.notificationsEnabled !== false ? 'ON' : 'OFF' },
                    { label: 'Slots Used', value: miniAnalytics.activeBannersBySlot.length },
                  ]}
                />
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!offerTitle.trim()) return;
                    setBusyKey('notifications');
                    try {
                      const msg = await quickCreateModuleItem({
                        kind: 'offer',
                        text: offerTitle,
                        extra: {
                          subtitle: offerMsg,
                          slot: offerSlot,
                          ctaUrl: offerUrl.trim(),
                          imageUrl: offerImageUrl.trim(),
                        },
                        modules: modulesMap,
                      });
                      setOfferTitle('');
                      setOfferMsg('');
                      setOfferUrl('');
                      setOfferImageUrl('');
                      showNotice(msg);
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Failed.', 'error');
                    } finally {
                      setBusyKey(null);
                    }
                  }}
                  className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select value={offerSlot} onChange={(e) => setOfferSlot(e.target.value as BannerSlot)} className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm">
                      <option value="welcome_ad">Front-Page Banner Popup</option>
                      <option value="top_bar">Top Bar</option>
                      <option value="floating_offer">Corner Card</option>
                      <option value="urgent_alert">Urgent Alert</option>
                    </select>
                    <input value={offerTitle} onChange={(e) => setOfferTitle(e.target.value)} placeholder="Banner title" className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                    <input value={offerMsg} onChange={(e) => setOfferMsg(e.target.value)} placeholder="Short message" className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      value={offerUrl}
                      onChange={(e) => setOfferUrl(e.target.value)}
                      placeholder="Link URL (opens on click & X close — e.g. https://... or /passes)"
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                    />
                    <input
                      value={offerImageUrl}
                      onChange={(e) => setOfferImageUrl(e.target.value)}
                      placeholder="Banner image URL (optional)"
                      className="sm:w-64 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                    />
                    <button type="submit" disabled={busyKey === 'notifications' || !offerTitle.trim()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap">
                      {busyKey === 'notifications' ? 'Publishing…' : 'Publish Banner'}
                    </button>
                  </div>
                </form>
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                  {banners.length === 0 ? (
                    <p className="p-6 text-xs text-slate-500 text-center">No banners or alerts yet.</p>
                  ) : (
                    banners.map((b) => (
                      <div key={b.id} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold truncate">{b.title}</p>
                          <p className="text-xs text-slate-500 truncate">
                            {b.slot === 'welcome_ad' ? 'Front-Page Popup' : b.slot.replace(/_/g, ' ')} · {b.message}
                            {b.ctaUrl ? ` · → ${b.ctaUrl}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void upsertBroadcastBanner({
                                id: b.id,
                                slot: b.slot,
                                badgeText: b.badgeText,
                                title: b.title,
                                message: b.message,
                                ctaLabel: b.ctaLabel,
                                ctaAction: b.ctaAction,
                                ctaUrl: b.ctaUrl,
                                imageUrl: b.imageUrl,
                                highlightCode: b.highlightCode,
                                theme: b.theme,
                                audience: b.audience,
                                priority: b.priority,
                                isActive: !b.isActive,
                                dismissible: b.dismissible,
                              })
                                .then(() => showNotice(`${b.title} turned ${!b.isActive ? 'ON' : 'OFF'}.`))
                                .catch((err) => showNotice(err instanceof Error ? err.message : 'Failed.', 'error'))
                            }
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                              b.isActive
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                            }`}
                          >
                            {b.isActive ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              requestDoubleConfirm({
                                title: b.title,
                                message: `This will permanently remove the banner "${b.title}" from the website.`,
                                confirmLabel: 'Yes, Delete Banner (2/2)',
                                onConfirm: () =>
                                  deleteBroadcastBanner(b.id)
                                    .then(() => showNotice(`Deleted "${b.title}".`))
                                    .catch((err) => showNotice(err instanceof Error ? err.message : 'Failed.', 'error')),
                              })
                            }
                            aria-label={`Delete ${b.title}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {alertsTab === 'push' && (
              <AdminPushNotificationsTab onNotify={showNotice} />
            )}

            {alertsTab === 'queries' && (
              <AdminQueriesInboxTab
                adminEmail={adminAccess.email}
                onNotify={showNotice}
              />
            )}

            {alertsTab === 'faqs' && (
              <AdminFaqManagerTab
                siteSettings={siteSettings}
                onNotify={showNotice}
              />
            )}

            {alertsTab === 'reviews' && (
              <AdminCommentsTab
                siteSettings={siteSettings}
                comments={comments}
                onNotify={showNotice}
              />
            )}
          </div>
        );
      }

      case 'points_rate': {
        return (
          <div className="space-y-4">
            {renderSectionHeader('Payments', '', 'referrals')}
            <SubTabBar
              items={[
                { id: 'orders', label: 'Orders', count: payments.length },
                { id: 'plans', label: 'Plans', count: pricingPlans.length },
                { id: 'qr', label: 'QR' },
                { id: 'coupons', label: 'Coupons', count: coupons.length },
                { id: 'referrals', label: 'Referrals' },
              ]}
              active="referrals"
              onChange={(id) => {
                if (id === 'orders' || id === 'qr') navigateNav({ section: 'payments', paymentsTab: id }, true);
                else navigateNav({ section: 'plans', moneyTab: id as 'plans' | 'coupons' | 'referrals' }, true);
              }}
            />
            <AdminReferralsTab
              siteSettings={siteSettings}
              referrals={referrals}
              onNotify={showNotice}
            />
          </div>
        );
      }

      case 'students':
        return (
          <div className="space-y-4">
            {renderSectionHeader(
              'Students',
              '',
              studentsTab === 'locations' ? 'locations' : 'students',
              studentsTab === 'locations' ? (
                <GoogleLinkBtn label="Google Maps API" href={GOOGLE_PRODUCT_LINKS.mapsPlatform} title="Google Maps Platform API & quotas" />
              ) : (
                <GoogleLinkBtn label="Firebase Auth" href={GOOGLE_PRODUCT_LINKS.firebaseAuthUsers} title="Manage student accounts in Firebase Auth" />
              )
            )}
            <SubTabBar
              items={[
                { id: 'directory', label: 'Students', count: users.length },
                { id: 'locations', label: 'Locations' },
              ]}
              active={studentsTab}
              onChange={(id) => navigateNav({ studentsTab: id }, true)}
            />

            {studentsTab === 'directory' ? (
              <AdminUsersTab
                users={users}
                plans={passPlans}
                pricingPlans={pricingPlans}
                passes={passes}
                payments={payments}
                attempts={attempts}
                donations={donations}
                hierarchyMembers={hierarchyMembers}
                siteSettings={siteSettings}
                adminAccess={adminAccess}
                onNotify={showNotice}
              />
            ) : (
              <AdminLocationsTab
                adminAccess={adminAccess}
                siteSettings={siteSettings}
                users={users}
                hierarchyMembers={hierarchyMembers}
                onNotify={showNotice}
              />
            )}
          </div>
        );

      case 'team': {
        const canManageTeam = Boolean(adminAccess.isRootOwner || adminAccess.level === 0);
        // Co-Owner separate; strictly 3 Admin Levels: Level 3 (Highest) -> Level 2 -> Level 1 (Lowest)
        const levelGroups: Array<{
          level: 0 | 1 | 2 | 3;
          title: string;
          tierTag: string;
          badgeClass: string;
        }> = [
          {
            level: 0,
            title: 'Owners & Co-Owners (Separate)',
            tierTag: 'Co-Owner',
            badgeClass:
              'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-[#FACC15] dark:border-amber-400/40',
          },
          {
            level: 1,
            title: 'Level 3 Admin — Highest Admin',
            tierTag: 'Level 3',
            badgeClass:
              'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-400/40',
          },
          {
            level: 2,
            title: 'Level 2 Admin — Middle Admin',
            tierTag: 'Level 2',
            badgeClass:
              'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-400/40',
          },
          {
            level: 3,
            title: 'Level 1 Admin — Lowest Admin',
            tierTag: 'Level 1',
            badgeClass:
              'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/40',
          },
        ];

        const parentCandidates = hierarchyMembers.filter((m) => m.isActive && m.level < teamLevel);

        return (
          <div className="space-y-4">
            {renderSectionHeader(
              'Team',
              '',
              'team',
              <GoogleLinkBtn label="Firebase Auth" href={GOOGLE_PRODUCT_LINKS.firebaseAuthUsers} title="Check admin accounts in Firebase Auth" />
            )}
            <SubTabBar
              items={[
                { id: 'simple', label: 'Members', count: hierarchyMembers.length },
                { id: 'tree', label: 'Org & Log' },
              ]}
              active={teamTab}
              onChange={(id) => navigateNav({ teamTab: id }, true)}
            />

            {teamTab === 'tree' ? (
              <AdminHierarchyTab
                adminAccess={adminAccess}
                members={hierarchyMembers}
                auditLogs={auditLogs}
                onNotify={showNotice}
              />
            ) : (
            <>
            <MiniStats
              items={[
                {
                  label: 'Owners / Co-Owners',
                  value: hierarchyMembers.filter((m) => m.level === 0).length,
                  accent: 'text-amber-600 dark:text-[#FACC15]',
                },
                {
                  label: 'Level 3 (Highest)',
                  value: hierarchyMembers.filter((m) => m.level === 1).length,
                  accent: 'text-indigo-600 dark:text-indigo-300',
                },
                {
                  label: 'Level 2 (Middle)',
                  value: hierarchyMembers.filter((m) => m.level === 2).length,
                  accent: 'text-sky-600 dark:text-sky-300',
                },
                {
                  label: 'Level 1 (Lowest)',
                  value: hierarchyMembers.filter((m) => m.level === 3).length,
                  accent: 'text-emerald-700 dark:text-emerald-400',
                },
              ]}
            />

            {canManageTeam && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const cleanEmail = teamEmail.trim().toLowerCase();
                  if (!isValidEmailStrict(cleanEmail)) {
                    showNotice(
                      'Enter a valid email address (for example: name@gmail.com).',
                      'error'
                    );
                    return;
                  }
                  setBusyKey('team');
                  try {
                    const msg = await quickCreateModuleItem({
                      kind: 'team',
                      text: cleanEmail,
                      extra: {
                        displayName: teamName.trim() || undefined,
                        roleTitle: teamRole.trim() || TEAM_LEVEL_PRESETS[teamLevel].defaultRole,
                        targetLevel: teamLevel,
                        driveAccessLevel: teamDrive,
                        parentMember:
                          hierarchyMembers.find(
                            (p) => p.email.toLowerCase() === teamParent.toLowerCase()
                          ) || null,
                      },
                      modules: modulesMap,
                      actor: adminAccess,
                    });
                    setTeamEmail('');
                    setTeamName('');
                    showNotice(msg);
                  } catch (err) {
                    showNotice(err instanceof Error ? err.message : 'Failed.', 'error');
                  } finally {
                    setBusyKey(null);
                  }
                }}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <input
                    type="email"
                    required
                    value={teamEmail}
                    onChange={(e) => setTeamEmail(e.target.value)}
                    placeholder="Gmail (name@gmail.com)"
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                  <input
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    placeholder="Display Name"
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                  <input
                    value={teamRole}
                    onChange={(e) => setTeamRole(e.target.value)}
                    placeholder="Role Title"
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  />
                  <select
                    value={teamLevel}
                    onChange={(e) => {
                      const lv = Number(e.target.value) as 0 | 1 | 2 | 3;
                      setTeamLevel(lv);
                      setTeamRole(TEAM_LEVEL_PRESETS[lv].defaultRole);
                      setTeamDrive(TEAM_LEVEL_PRESETS[lv].defaultDrive);
                      setTeamParent('');
                    }}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  >
                    <option value={0}>Co-Owner (Separate · Full Power)</option>
                    <option value={1}>Level 3 Admin (Highest)</option>
                    <option value={2}>Level 2 Admin (Middle)</option>
                    <option value={3}>Level 1 Admin (Lowest)</option>
                  </select>
                  <select
                    value={teamDrive}
                    onChange={(e) =>
                      setTeamDrive(e.target.value as 'none' | 'view' | 'comment' | 'edit')
                    }
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  >
                    <option value="edit">Drive: Edit</option>
                    <option value="comment">Drive: Comment</option>
                    <option value="view">Drive: View</option>
                    <option value="none">Drive: None</option>
                  </select>
                  <select
                    value={teamParent}
                    onChange={(e) => setTeamParent(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                  >
                    <option value="">Reports To: Me</option>
                    {parentCandidates.map((pc) => {
                      const pLv = (pc.level <= 0 ? 0 : pc.level === 1 ? 1 : pc.level === 2 ? 2 : 3) as 0 | 1 | 2 | 3;
                      return (
                        <option key={pc.id} value={pc.email}>
                          {pc.displayName || pc.email} ({TEAM_LEVEL_PRESETS[pLv].sheetLabel})
                        </option>
                      );
                    })}
                  </select>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busyKey === 'team' || !teamEmail.trim()}
                    className="h-9 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {busyKey === 'team'
                      ? 'Adding…'
                      : `Add ${TEAM_LEVEL_PRESETS[teamLevel].label}`}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-4">
              {levelGroups.map((grp) => {
                const members = hierarchyMembers
                  .filter((m) => m.level === grp.level)
                  .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.email.localeCompare(b.email));
                if (members.length === 0) return null;
                return (
                  <div
                    key={grp.level}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                        {grp.title}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${grp.badgeClass}`}>
                        {grp.tierTag} · {members.length}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {members.map((m) => {
                        const isRoot = m.email.toLowerCase() === REQUIRED_WORKSPACE_OWNER_EMAIL;
                        const canToggle =
                          canManageTeam &&
                          !isRoot &&
                          m.email.toLowerCase() !== adminAccess.email.toLowerCase();
                        return (
                          <div
                            key={m.id}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="font-semibold truncate">
                                  {m.displayName || m.email}
                                </p>
                                {isRoot && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-[10px] font-bold text-amber-800 dark:text-[#FACC15]">
                                    Root
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 truncate">
                                {m.email} · {m.roleTitle} · Drive: {m.driveAccessLevel || 'view'}
                                {m.parentEmail ? ` · Under ${m.parentEmail}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {canToggle ? (
                                <button
                                  type="button"
                                  disabled={busyKey === `toggle_${m.id}`}
                                  onClick={async () => {
                                    setBusyKey(`toggle_${m.id}`);
                                    try {
                                      await upsertAdminHierarchyMember({
                                        actor: adminAccess,
                                        email: m.email,
                                        displayName: m.displayName,
                                        roleTitle: m.roleTitle,
                                        targetLevel: m.level as 0 | 1 | 2 | 3,
                                        parentMember:
                                          hierarchyMembers.find(
                                            (p) =>
                                              p.email.toLowerCase() === m.parentEmail?.toLowerCase()
                                          ) || null,
                                        permissions: m.permissions,
                                        driveAccessLevel: m.driveAccessLevel || 'view',
                                        isActive: !m.isActive,
                                        existingMember: m,
                                      });
                                      showNotice(
                                        `${m.displayName || m.email} marked ${!m.isActive ? 'Active' : 'Paused'}.`
                                      );
                                    } catch (err) {
                                      showNotice(
                                        err instanceof Error ? err.message : 'Update failed.',
                                        'error'
                                      );
                                    } finally {
                                      setBusyKey(null);
                                    }
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                                    m.isActive
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                      : 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                  }`}
                                >
                                  {m.isActive ? 'Active' : 'Paused'}
                                </button>
                              ) : (
                                <span
                                  className={`text-[11px] font-bold ${
                                    m.isActive ? 'text-emerald-600' : 'text-slate-400'
                                  }`}
                                >
                                  {m.isActive ? 'Active' : 'Paused'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            </>
            )}
          </div>
        );
      }

      case 'settings': {
        const settingsHeader =
          settingsTab === 'features'
            ? { title: 'Feature Switches', desc: 'Turn any platform feature On or Off cleanly.', modKey: 'features' }
            : settingsTab === 'appearance'
            ? { title: 'Appearance & Theme', desc: 'Customize site colors, brand visuals, and layout.', modKey: 'settings' }
            : settingsTab === 'contact'
            ? { title: 'Contact & Social Links', desc: 'Support details & social handles shown across the site.', modKey: 'contact' }
            : { title: 'Website Settings', desc: 'General branding, feature switches, appearance & contact details.', modKey: 'settings' };
        return (
          <div className="space-y-4">
            {renderSectionHeader(
              'Settings',
              '',
              settingsTab === 'appearance' ? 'policies_doc' : settingsHeader.modKey,
              settingsTab === 'general' ? (
                <GoogleLinkBtn
                  label="Search Console"
                  href={buildSearchConsoleUrl(siteSettings.publicWebsiteUrl)}
                  title="Indexing & SEO in Google Search Console"
                />
              ) : settingsTab === 'contact' ? (
                <GoogleLinkBtn
                  label="Gmail"
                  href={GMAIL_URL}
                  title={`Open ${REQUIRED_WORKSPACE_OWNER_EMAIL} in Gmail`}
                />
              ) : undefined
            )}
            <SubTabBar
              items={[
                { id: 'features', label: 'Switches' },
                { id: 'general', label: 'General' },
                { id: 'appearance', label: 'Theme' },
                { id: 'contact', label: 'Contact' },
              ]}
              active={settingsTab}
              onChange={(id) => navigateNav({ settingsTab: id }, true)}
            />

            {settingsTab === 'general' && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <input value={setTitle} onChange={(e) => setSetTitle(e.target.value)} placeholder="Website name" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                <input value={setHeadline} onChange={(e) => setSetHeadline(e.target.value)} placeholder="Home headline" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                <input value={siteAnnouncement} onChange={(e) => setSiteAnnouncement(e.target.value)} placeholder="Top announcement message" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                <button
                  type="button"
                  disabled={busyKey === 'settings'}
                  onClick={() =>
                    void patchSiteSettingsAndPush(
                      'settings',
                      { siteTitle: setTitle.trim() || 'Score Vault', heroHeadline: setHeadline.trim(), announcementText: siteAnnouncement.trim() },
                      'Saved Website Settings & updated Sheet.'
                    )
                  }
                  className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busyKey === 'settings' ? 'Saving…' : 'Save & Update Sheet'}
                </button>
              </div>
            )}

            {settingsTab === 'features' && (
              <AdminFeatureSwitchesTab
                siteSettings={siteSettings}
                hubButtons={hubButtons}
                onNotify={showNotice}
              />
            )}

            {settingsTab === 'appearance' && (
              <AdminAppearanceTab
                siteSettings={siteSettings}
                tests={tests}
                upscNodes={upscNodes}
                onNotify={showNotice}
              />
            )}

            {settingsTab === 'contact' && (
              <AdminContactLinksTab
                siteSettings={siteSettings}
                onNotify={showNotice}
              />
            )}
          </div>
        );
      }

      case 'google_files': {
        return (
          <div className="space-y-4">
            {renderSectionHeader(
              'Sync & Links',
              '',
              docsTab === 'policies' ? 'policies_doc' : undefined,
              docsTab === 'sync_status' ? (
                <>
                  <GoogleLinkBtn label="Cloud APIs" href={GOOGLE_APIS_LIBRARY_URL} title="Enable Drive, Sheets & Maps APIs" />
                  <GoogleLinkBtn label="OAuth Consent" href={GOOGLE_OAUTH_CONSENT_FIX_URL} title="Manage Workspace test users & login" />
                  <GoogleLinkBtn label="Apps Script" href={GOOGLE_PRODUCT_LINKS.appsScript} title="Manage sheet automation scripts" />
                </>
              ) : undefined
            )}
            {(docsTab === 'sync_status' || docsTab === 'files' || docsTab === 'access') && (
              <SubTabBar
                items={[
                  { id: 'sync_status', label: 'Sync' },
                  { id: 'files', label: 'Links' },
                  { id: 'access', label: 'Access' },
                ]}
                active={docsTab}
                onChange={(id) => navigateNav({ docsTab: id }, true)}
              />
            )}

            {docsTab === 'sync_status' && (
              <AdminSyncStatusTab
                adminAccess={adminAccess}
                tests={tests}
                upscNodes={upscNodes}
                examSources={masterConfig?.examSources}
                sheetUrlOrId={masterConfig?.sheetUrlOrId}
                onSyncSuccess={() => {
                  void refreshConfig();
                }}
                onNotify={showNotice}
              />
            )}

            {docsTab === 'access' && (
              <AdminSheetAccessPanel onNotify={showNotice} />
            )}

            {docsTab === 'files' && (
              <div className="space-y-3">
                {renderGoogleConnectionCard()}
                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Google Links ({GOOGLE_ADMIN_MODULES.length})
                  </span>
                  <div className="flex items-center gap-2">
                    {isOwnerLevel && (
                      <button
                        type="button"
                        onClick={() => void handleShareAllWithCoOwner()}
                        disabled={busyKey === 'share_co_owner'}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 text-[11px] font-semibold cursor-pointer hover:bg-emerald-100 disabled:opacity-50"
                      >
                        {busyKey === 'share_co_owner' ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                        Share Co-Owner
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-slate-100 dark:bg-slate-800">
                  {GOOGLE_ADMIN_MODULES.map((mod) => {
                    const rawVal = modulesMap[mod.key]?.trim() || '';
                    const href = rawVal ? buildExactProductFileUrl(mod.product, rawVal) : '';
                    return (
                      <div key={mod.key} className="px-4 py-3 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ProductIcon product={mod.product} />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{mod.label}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{mod.hint}</p>
                          </div>
                        </div>
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Open ${mod.fileName}`}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-semibold shrink-0 whitespace-nowrap"
                          >
                            Open {productLabel(mod.product)} <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : isOwnerLevel ? (
                          <button
                            type="button"
                            onClick={() => void handleSetupGoogle()}
                            disabled={settingUp}
                            className="h-8 px-3 rounded-lg border border-emerald-300 dark:border-emerald-800 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 shrink-0 cursor-pointer"
                          >
                            Create
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400 shrink-0">Pending</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
              </div>
            )}

            {docsTab === 'policies' && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-sm">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Terms, Privacy &amp; Refund Policies
                  </h3>
                  <button
                    type="button"
                    onClick={() => navigateNav({ section: 'settings', settingsTab: 'appearance' }, true)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Terms &amp; Conditions
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {siteSettings.policyTermsNote?.trim() || DEFAULT_POLICY_NOTES.terms}
                  </p>
                </div>
                <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Privacy Policy
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {siteSettings.policyPrivacyNote?.trim() || DEFAULT_POLICY_NOTES.privacy}
                  </p>
                </div>
                <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Refund &amp; Cancellation Policy
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {siteSettings.policyRefundNote?.trim() || DEFAULT_POLICY_NOTES.refund}
                  </p>
                </div>
              </div>
            )}

            {docsTab === 'handbook' && (
              <div className="space-y-4">
                <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Questions Header (A1:V1)</h3>
                    <button
                      type="button"
                      onClick={() => void copyHeadersToClipboard()}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <ClipboardCopy className="w-3.5 h-3.5" />
                      Copy
                    </button>
                  </div>
                  <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 break-words">
                    Test ID | Test Name | Section | Q No | Passage ID | Access | Visible | Unlock Date | Section Lock | Difficulty | Badge | Topic | Question | Table | Image | Option A | Option B | Option C | Option D | Answer | Solution | Tip
                  </p>
                </section>
              </div>
            )}
          </div>
        );
      }

      case 'env_vars':
        return <AdminEnvVarsTab onNotify={showNotice} />;

      case 'errors':
        return (
          <div className="space-y-5">
            {renderSectionHeader(
              'Errors',
              '',
              'error_logs',
              <>
                <GoogleLinkBtn label="Firestore Data" href={GOOGLE_PRODUCT_LINKS.firestoreData} title="Inspect live database in Firestore" />
                <button
                  type="button"
                  onClick={() => void handleExportErrorLogSheet()}
                  disabled={busyKey === 'error_logs'}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busyKey === 'error_logs' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                  Save to Sheet
                </button>
              </>
            )}
            <AdminErrorFlagsTab
              adminEmail={adminAccess.email}
              tests={tests}
              upscNodes={upscNodes}
              onNotify={(msg, tone) => showNotice(msg, tone || 'success')}
            />
            {errorLogs.length > 0 && (
              <details className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <summary className="px-4 py-3 text-xs font-extrabold text-slate-700 dark:text-slate-200 cursor-pointer list-none hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  Error Breakdown Charts ({errorLogs.length})
                </summary>
                <div className="p-4 pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ChartCard title="Errors by Type" empty={errorChartData.byCategory.length === 0}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={errorChartData.byCategory}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#2563eb" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                  <ChartCard title="Errors by Severity" empty={errorLogs.length === 0}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={errorChartData.bySeverity}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                          {errorChartData.bySeverity.map((entry) => (
                            <Cell key={entry.name} fill={entry.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                </div>
              </details>
            )}
          </div>
        );
    }
  };

  const renderSidebarContent = () => (
    <AdminOrganizedSidebar
      activeTarget={activeSidebarTarget}
      onSelect={handleSidebarSelect}
      modulesMap={modulesMap}
      withOwnerAuth={withOwnerAuth}
      counts={{
        exams: topExamsList.length,
        students: users.length,
        payments: payments.length,
        plans: pricingPlans.length || passPlans.length,
        openErrors: errorLogs.filter((e) => e.status === 'open').length,
        banners: banners.length,
      }}
    />
  );

  return (
    <div className="h-full min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col notranslate" translate="no">
      {/* Minimal Top Bar */}
      <header className="z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-4 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth >= 1024) setDesktopNavOpen((prev) => !prev);
              else setMobileNavOpen((prev) => !prev);
            }}
            aria-label="Toggle admin menu"
            title="Toggle admin menu"
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={canGoBackInAdmin || section !== 'overview' || folderHomeId !== null || overviewTab !== 'folders' ? handleAdminBack : onExitAdmin}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {canGoBackInAdmin || section !== 'overview' || folderHomeId !== null || overviewTab !== 'folders' ? 'Back' : 'Site'}
          </button>
          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 shrink-0" />
          <h1 className="text-sm font-semibold tracking-tight truncate">
            {section === 'overview'
              ? overviewTab === 'analytics'
                ? 'Analysis'
                : 'Admin'
              : section === 'points_rate'
              ? 'Points Rate'
              : section === 'analysis'
              ? analysisPage === 'overview'
                ? 'Summary & Goals'
                : analysisPage === 'revenue'
                ? 'Revenue Analysis'
                : analysisPage === 'students'
                ? 'Students Analysis'
                : analysisPage === 'tests'
                ? 'Tests & Scores Analysis'
                : analysisPage === 'offers'
                ? 'Offers & Ratings Analysis'
                : analysisPage === 'features'
                ? 'Website & Features Analysis'
                : 'Errors Analysis'
              : activeTreeItem?.label || 'Admin'}
          </h1>
          {wsConnected && (
            <span className="hidden xl:inline text-xs text-slate-400 dark:text-slate-500 truncate">
              · {wsEmail || REQUIRED_WORKSPACE_OWNER_EMAIL}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!wsConnected && isOwnerLevel && !(section === 'google_files' && docsTab === 'files') && (
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={connecting}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {connecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {createdModulesCount > 0 ? 'Enable Edit' : 'Connect'}
            </button>
          )}
          {isOwnerLevel && !(section === 'google_files' && docsTab === 'files') && (missingModulesCount > 0 || missingExamNodes.length > 0 || settingUp) && (
            <button
              type="button"
              onClick={() => void handleSetupGoogle()}
              disabled={settingUp}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {settingUp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {settingUp ? setupProgress || 'Setting up…' : `Setup (${missingModulesCount + missingExamNodes.length})`}
            </button>
          )}
          {!(section === 'google_files' && docsTab === 'sync_status') && (
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing || settingUp}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
              aria-label="Sync"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync</span>
            </button>
          )}
        </div>
      </header>

      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Docked Folder Tree Sidebar on Desktop (lg+) */}
        {desktopNavOpen && (
          <aside className="hidden lg:flex w-64 xl:w-72 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 min-h-0 overflow-hidden">
            {renderSidebarContent()}
          </aside>
        )}

        {/* Slide-Out Folder Tree Drawer on Mobile (< lg) */}
        <div
          className={`lg:hidden absolute inset-0 z-40 flex transition-opacity duration-200 ${
            mobileNavOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          aria-hidden={!mobileNavOpen}
        >
          <div
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-[1px] cursor-pointer"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside
            className={`relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full border-r border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col z-10 pb-safe transition-transform duration-200 ease-out ${
              mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            <div className="h-12 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <span className="text-sm font-bold">Folders &amp; Files</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close menu"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">{renderSidebarContent()}</div>
          </aside>
        </div>

        {/* Main Scrollable Content */}
        <main
          ref={mainScrollRef}
          className="flex-1 min-w-0 min-h-0 h-full overflow-y-auto overscroll-contain sv-scroll-pane"
        >
          <div className="max-w-6xl mx-auto w-full p-4 sm:p-6 pb-24 space-y-5">
            {notice && (
              <div
                className={`rounded-xl border px-4 py-2.5 flex items-start gap-2.5 text-xs overflow-hidden max-w-full ${
                  notice.tone === 'error'
                    ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                    : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                {notice.tone === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                )}
                <div className="space-y-1 flex-1 min-w-0">
                  <p className="font-medium leading-relaxed break-words [overflow-wrap:anywhere]">
                    {notice.message}
                  </p>
                  {show403Help && (
                    <div className="flex flex-wrap gap-3 font-semibold underline">
                      <a href={GOOGLE_OAUTH_CONSENT_FIX_URL} target="_blank" rel="noopener noreferrer">Test Users</a>
                      <a href={GOOGLE_APIS_LIBRARY_URL} target="_blank" rel="noopener noreferrer">Cloud APIs</a>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  aria-label="Dismiss"
                  className="shrink-0 opacity-60 hover:opacity-100 cursor-pointer p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <Suspense
              fallback={
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 flex items-center justify-center gap-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  Loading panel…
                </div>
              }
            >
              {renderSectionBody()}
            </Suspense>
          </div>
        </main>
      </div>
      <FloatingSyncProgressDock hidden={section === 'google_files' && docsTab === 'sync_status'} />
      <DoubleConfirmModal request={doubleConfirmRequest} onClose={closeDoubleConfirm} />
    </div>
  );
}
