import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardCopy,
  CreditCard,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Gamepad2,
  Gift,
  HelpCircle,
  Layers,
  LayoutGrid,
  Link2,
  Loader2,
  MapPin,
  Menu,
  MessageSquare,
  Plus,
  Presentation,
  QrCode,
  RefreshCw,
  Settings,
  Shield,
  Sliders,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  Users,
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
  AdminAllAnalytics,
  ChartCard,
  countEnabledSiteFeatures,
} from './admin/AdminAllAnalytics';
import { AdminErrorFlagsTab } from './admin/AdminErrorFlagsTab';
import {
  loadLocalMonitorEvents,
  type MonitorAlertRecord,
} from '../lib/errorMonitor';
import { auth, getAppCheckTokenHeader } from '../lib/firebase';
import {
  exportSingleModuleToSheet,
  GOOGLE_ADMIN_MODULES,
  provisionAllGoogleModules,
  quickCreateModuleItem,
  syncAllGoogleModules,
  withOwnerAuth,
  type GoogleAdminModuleDef,
  type GoogleModuleGroup,
  type GoogleModuleProduct,
  type GoogleModulesDataContext,
} from '../lib/googleAdminModules';
import { setSyncIndicatorState } from '../lib/offlineCbtStore';
import {
  formatConversionRate,
  formatPoints,
  pointsToInr,
  resolveReferralPointsConfig,
} from '../lib/referralPoints';
import { saveSiteSettings } from '../lib/platformService';
import {
  fetchMasterSheetConfig,
  saveMasterSheetConfig,
  triggerSheetAutoSync,
  type ExamSheetSource,
  type MasterSheetConfig,
} from '../lib/sheetAccessService';
import { setAdminTranslationLock } from '../lib/siteTranslation';
import {
  deleteUpscTreeNodeCascade,
  saveUpscBoardNode,
  saveUpscCategoryNode,
  saveUpscExamNode,
  saveUpscTestNodeChunked,
  UPSC_BOARD_ID,
} from '../lib/upscTreeService';
import {
  connectGoogleWorkspace,
  createExamSheetAndDriveBundle,
  extractDriveOrSheetId,
  getWorkspaceAccessToken,
  getWorkspaceConnectedEmail,
  GOOGLE_APIS_LIBRARY_URL,
  GOOGLE_OAUTH_CONSENT_FIX_URL,
  readExamFlowAndQuestionsFromSheet,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
  SIMPLE_EXAM_SHEET_HEADERS,
  subscribeWorkspaceSession,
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
  | 'locations'
  | 'comments'
  | 'team'
  | 'features'
  | 'settings'
  | 'contact'
  | 'policies'
  | 'google_files'
  | 'errors';

function mapInitialTabToSection(tab?: AdminTabId): SectionId {
  switch (tab) {
    case 'handbook':
      return 'handbook';
    case 'upsc_tree':
      return 'exams';
    case 'active_recall':
      return 'memory_games';
    case 'free_mocks':
      return 'free_mocks';
    case 'hub_buttons':
      return 'hub_buttons';
    case 'plans':
      return 'plans';
    case 'coupons':
      return 'coupons';
    case 'referrals':
      return 'referrals';
    case 'payments_ledger':
    case 'access_expiry':
      return 'payments';
    case 'manual_qr':
      return 'manual_qr';
    case 'push_alerts':
    case 'banners':
      return 'notifications';
    case 'faq_manager':
    case 'queries_inbox':
      return 'faqs';
    case 'users':
      return 'students';
    case 'locations':
      return 'locations';
    case 'comments':
      return 'comments';
    case 'hierarchy':
      return 'team';
    case 'feature_switches':
      return 'features';
    case 'appearance':
      return 'settings';
    case 'contact_links':
      return 'contact';
    case 'google_control':
    case 'website_hub':
    case 'sync_status':
      return 'google_files';
    case 'error_flags':
      return 'errors';
    default:
      return 'overview';
  }
}

const AUTH_Q = `authuser=${encodeURIComponent(REQUIRED_WORKSPACE_OWNER_EMAIL)}`;
const DRIVE_HOME_URL = `https://drive.google.com/drive/my-drive?${AUTH_Q}`;
const MAPS_URL = `https://www.google.com/maps?${AUTH_Q}`;
const CALENDAR_URL = `https://calendar.google.com/calendar/r?${AUTH_Q}`;
const GMAIL_URL = `https://mail.google.com/mail/?${AUTH_Q}`;
const FORMS_URL = `https://docs.google.com/forms/?${AUTH_Q}`;
const LOOKER_URL = `https://lookerstudio.google.com/?${AUTH_Q}`;
const ANALYTICS_URL = `https://analytics.google.com/analytics/web/?${AUTH_Q}`;
const FIREBASE_URL = 'https://console.firebase.google.com/project/score-vault-edtech/overview';

interface LinkedProductChip {
  label: string;
  product: 'sheet' | 'doc' | 'slides' | 'folder' | 'maps' | 'calendar' | 'gmail' | 'forms' | 'looker' | 'analytics' | 'firebase';
  href: string;
  hint?: string;
}

const SECTION_EXTRA_PRODUCTS: Partial<Record<SectionId, LinkedProductChip[]>> = {
  overview: [
    { label: 'Google Analytics', product: 'analytics', href: ANALYTICS_URL },
    { label: 'Looker Studio', product: 'looker', href: LOOKER_URL },
  ],
  exams: [{ label: 'Google Calendar', product: 'calendar', href: CALENDAR_URL }],
  free_mocks: [{ label: 'Google Calendar', product: 'calendar', href: CALENDAR_URL }],
  payments: [
    { label: 'Looker Studio', product: 'looker', href: LOOKER_URL },
    { label: 'Firebase', product: 'firebase', href: FIREBASE_URL },
  ],
  notifications: [{ label: 'Gmail', product: 'gmail', href: GMAIL_URL }],
  faqs: [{ label: 'Google Forms', product: 'forms', href: FORMS_URL }],
  students: [{ label: 'Google Analytics', product: 'analytics', href: ANALYTICS_URL }],
  locations: [
    { label: 'Google Maps', product: 'maps', href: MAPS_URL },
    { label: 'Looker Studio', product: 'looker', href: LOOKER_URL },
  ],
  comments: [{ label: 'Google Forms', product: 'forms', href: FORMS_URL }],
  team: [{ label: 'Gmail', product: 'gmail', href: GMAIL_URL }],
  contact: [{ label: 'Gmail', product: 'gmail', href: GMAIL_URL }],
  handbook: [],
  google_files: [
    { label: 'Google Maps', product: 'maps', href: MAPS_URL },
    { label: 'Google Calendar', product: 'calendar', href: CALENDAR_URL },
    { label: 'Gmail', product: 'gmail', href: GMAIL_URL },
    { label: 'Google Forms', product: 'forms', href: FORMS_URL },
    { label: 'Looker Studio', product: 'looker', href: LOOKER_URL },
    { label: 'Google Analytics', product: 'analytics', href: ANALYTICS_URL },
    { label: 'Firebase', product: 'firebase', href: FIREBASE_URL },
  ],
};

function chipBadgeClass(product: LinkedProductChip['product']): string {
  switch (product) {
    case 'sheet':
      return 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200';
    case 'doc':
      return 'border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200';
    case 'slides':
      return 'border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200';
    case 'folder':
      return 'border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200';
    case 'maps':
      return 'border-teal-200 dark:border-teal-800/70 bg-teal-50/70 dark:bg-teal-950/30 text-teal-800 dark:text-teal-200';
    case 'gmail':
      return 'border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200';
    case 'forms':
      return 'border-violet-200 dark:border-violet-800/70 bg-violet-50/70 dark:bg-violet-950/30 text-violet-800 dark:text-violet-200';
    default:
      return 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200';
  }
}

function ProductChipIcon({ product }: { product: LinkedProductChip['product'] }) {
  if (product === 'sheet') return <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
  if (product === 'doc') return <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />;
  if (product === 'slides') return <Presentation className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
  if (product === 'folder') return <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />;
  if (product === 'maps') return <MapPin className="w-3.5 h-3.5 text-teal-600 shrink-0" />;
  if (product === 'gmail') return <MessageSquare className="w-3.5 h-3.5 text-rose-600 shrink-0" />;
  if (product === 'forms') return <HelpCircle className="w-3.5 h-3.5 text-violet-600 shrink-0" />;
  if (product === 'looker' || product === 'analytics') return <BarChart3 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />;
  return <ExternalLink className="w-3.5 h-3.5 text-slate-500 shrink-0" />;
}

const TOOLTIP_STYLE = {
  backgroundColor: '#0f172a',
  border: 'none',
  borderRadius: '10px',
  color: '#fff',
  fontSize: '12px',
};

interface SidebarItem {
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  moduleKey?: string;
}

const SIDEBAR_GROUPS: ReadonlyArray<{ heading: string; items: SidebarItem[] }> = [
  {
    heading: 'Analytics & Guide',
    items: [
      { id: 'overview', label: 'Overview', icon: BarChart3 },
      { id: 'handbook', label: 'Handbook', icon: BookOpen, moduleKey: 'handbook_doc' },
    ],
  },
  {
    heading: 'Content',
    items: [
      { id: 'exams', label: 'Exams & Tests', icon: Layers, moduleKey: 'exams_folder' },
      { id: 'memory_games', label: 'Memory Games', icon: Gamepad2, moduleKey: 'memory_games' },
      { id: 'free_mocks', label: 'Free Sample Tests', icon: Sparkles, moduleKey: 'free_mocks' },
      { id: 'hub_buttons', label: 'Home Buttons', icon: LayoutGrid, moduleKey: 'hub_buttons' },
    ],
  },
  {
    heading: 'Money',
    items: [
      { id: 'plans', label: 'Prices & Passes', icon: Tag, moduleKey: 'plans' },
      { id: 'coupons', label: 'Discount Codes', icon: Ticket, moduleKey: 'coupons' },
      { id: 'referrals', label: 'Refer & Earn', icon: Gift, moduleKey: 'referrals' },
      { id: 'payments', label: 'Payments & Orders', icon: CreditCard, moduleKey: 'payments' },
      { id: 'manual_qr', label: 'UPI QR Settings', icon: QrCode, moduleKey: 'manual_qr' },
    ],
  },
  {
    heading: 'People & Alerts',
    items: [
      { id: 'notifications', label: 'Notifications & Offers', icon: Bell, moduleKey: 'notifications' },
      { id: 'faqs', label: 'Help FAQs', icon: HelpCircle, moduleKey: 'faqs' },
      { id: 'students', label: 'Students', icon: Users, moduleKey: 'students' },
      { id: 'locations', label: 'Locations', icon: MapPin, moduleKey: 'locations' },
      { id: 'comments', label: 'Comments & Reviews', icon: MessageSquare, moduleKey: 'comments' },
      { id: 'team', label: 'Admin Team', icon: Shield, moduleKey: 'team' },
    ],
  },
  {
    heading: 'Website & Google',
    items: [
      { id: 'features', label: 'Features On/Off', icon: Sliders, moduleKey: 'features' },
      { id: 'settings', label: 'Website Settings', icon: Settings, moduleKey: 'settings' },
      { id: 'contact', label: 'Contact & Social', icon: Link2, moduleKey: 'contact' },
      { id: 'policies', label: 'Policies Doc', icon: FileText, moduleKey: 'policies_doc' },
      { id: 'google_files', label: 'All Google Files', icon: FolderOpen, moduleKey: 'admin_root' },
      { id: 'errors', label: 'Error Audit Log', icon: AlertTriangle, moduleKey: 'error_logs' },
    ],
  },
];

const FEATURE_SWITCHES: ReadonlyArray<{
  key: keyof SiteSettings;
  label: string;
  defaultOn: boolean;
  invert?: boolean;
}> = [
  { key: 'dailyQuizEnabled', label: 'Daily Quiz', defaultOn: true },
  { key: 'calendarEnabled', label: 'Test Calendar', defaultOn: true },
  { key: 'leaderboardEnabled', label: 'Leaderboard', defaultOn: true },
  { key: 'passesEnabled', label: 'Paid Passes Page', defaultOn: true },
  { key: 'doubtSolverEnabled', label: 'Doubt Solver', defaultOn: true },
  { key: 'chatbotEnabled', label: 'Help Bot', defaultOn: true },
  { key: 'mistakeVaultEnabled', label: 'Mistake Vault', defaultOn: true },
  { key: 'friendsEnabled', label: 'Friends', defaultOn: true },
  { key: 'activeRecallEnabled', label: 'Memory Games', defaultOn: true },
  { key: 'dailySprintEnabled', label: 'Daily Sprint', defaultOn: true },
  { key: 'focusVaultEnabled', label: 'Focus Room', defaultOn: true },
  { key: 'donationsEnabled', label: 'Donations', defaultOn: true },
  { key: 'faqDrawerEnabled', label: 'FAQ Helper', defaultOn: true },
  { key: 'queryWidgetEnabled', label: 'Ask Question Box', defaultOn: true },
  { key: 'notificationsEnabled', label: 'Notifications Bell', defaultOn: true },
  { key: 'showSidebarFeedbackButton', label: 'Feedback Button', defaultOn: true },
  { key: 'gamificationEnabled', label: 'Points & Levels', defaultOn: true },
  { key: 'pointsToCashEnabled', label: 'Points to Cash', defaultOn: false },
  { key: 'freeSampleEnabled', label: 'Free Sample Test', defaultOn: true },
  { key: 'monthlyFreeMockEnabled', label: 'Monthly Live Mock', defaultOn: false },
  { key: 'razorpayEnabled', label: 'Razorpay Payments', defaultOn: true },
  { key: 'manualQrModeEnabled', label: 'Manual QR Payments', defaultOn: false },
  { key: 'maintenanceMode', label: 'Maintenance Mode (ON hides site)', defaultOn: false },
];

const MODULE_STEPS: Record<string, string[]> = {
  exams_folder: ['Add exam name', 'Folder + Sheet + Doc auto-created', 'Open Sheet & paste into Gemini externally if needed', 'Click Sync'],
  memory_games: ['Click Sync', 'Review games Sheet', 'Plan updates'],
  free_mocks: ['Flip switch or edit Sheet', 'Click Save / Sync'],
  hub_buttons: ['Type title + subtitle', 'Auto-added to Sheet', 'Edit more in Sheet → Sync'],
  plans: ['Type name + ₹ + days', 'Auto-added to Sheet', 'Edit scope in Sheet → Sync'],
  coupons: ['Type code + %/Flat amount', 'Auto-added to Sheet', 'Edit expiry in Sheet → Sync'],
  referrals: ['Set ₹ rewards + On/Off', 'Auto-saved to Sheet'],
  payments: ['Click Sync', 'Sheet updates with latest payments'],
  manual_qr: ['Enter UPI ID + Name + On/Off', 'Auto-saved to Sheet'],
  notifications: ['Type title + message + slot', 'Auto-added to Sheet', 'Edit anytime → Sync'],
  faqs: ['Type question + short answer', 'Auto-added to Sheet', 'Click Sync'],
  students: ['Click Sync', 'Latest student directory exports to Sheet'],
  locations: ['Click Sync', 'State/city counts export for Looker Studio'],
  comments: ['Click Sync', 'Latest feedback & ratings export to Sheet'],
  team: ['Type Gmail + Role (Owner only)', 'Auto-added to Admin Team Sheet'],
  features: ['Flip any On/Off switch', 'Click Save & Sync Sheet'],
  settings: ['Edit title / headline / notice', 'Auto-saved to Sheet'],
  contact: ['Edit email / phone / WhatsApp', 'Auto-saved to Sheet'],
  policies_doc: ['Click Open Doc', 'Edit under TERMS / PRIVACY / REFUND', 'Click Sync'],
  handbook_doc: ['Open Google Doc', 'Share with any new teammate'],
  guide_slides: ['Open Slides Deck', 'Keep training & roadmap slides'],
  admin_root: ['Open Drive Folder', 'All 23 separate files live neatly inside'],
  error_logs: ['Crashes & test failures auto-log', 'Auto-saves to Sheet when connected', 'Open Sheet for date, time, user & reason'],
};

const EXTRA_TOOLS: ReadonlyArray<{ name: string; url: string; steps: string[] }> = [
  { name: 'Calendar', url: CALENDAR_URL, steps: ['Open Calendar', 'Schedule exam dates & reminders'] },
  { name: 'Gmail', url: GMAIL_URL, steps: ['Open Gmail', 'Reply to students & check receipts'] },
  { name: 'Forms', url: FORMS_URL, steps: ['Open Forms', 'Collect surveys & feedback'] },
  { name: 'Looker Studio', url: LOOKER_URL, steps: ['Open Looker Studio', 'Connect Locations/Payments Sheets'] },
  { name: 'Analytics', url: ANALYTICS_URL, steps: ['Open Analytics', 'Track live visitors & pages'] },
  { name: 'Firebase', url: FIREBASE_URL, steps: ['Open Firebase', 'Monitor auth & database'] },
];

const HANDBOOK_GROUP_ORDER: readonly GoogleModuleGroup[] = ['Content', 'Money', 'People', 'Website'];

function buildDirectSheetUrl(raw: string): string {
  const id = extractDriveOrSheetId(raw);
  if (id) {
    const gidMatch = raw.match(/[#&?]gid=(\d+)/i);
    const gidFragment = gidMatch?.[1] ? `#gid=${gidMatch[1]}` : '';
    return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit?${AUTH_Q}${gidFragment}`;
  }
  return withOwnerAuth(raw);
}

function buildDirectDocUrl(raw: string): string {
  const m = raw.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  const id = m?.[1] || (/^[a-zA-Z0-9_-]{16,120}$/.test(raw.trim()) ? raw.trim() : '');
  if (id) return `https://docs.google.com/document/d/${encodeURIComponent(id)}/edit?${AUTH_Q}`;
  return withOwnerAuth(raw);
}

function buildDirectFolderUrl(raw: string): string {
  const id = extractDriveOrSheetId(raw);
  if (id) return `https://drive.google.com/drive/folders/${encodeURIComponent(id)}?${AUTH_Q}`;
  return withOwnerAuth(raw);
}

function toEpochMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    return (raw as { toMillis: () => number }).toMillis();
  }
  return 0;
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

function ArrowSteps({ steps }: { steps: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
      {steps.map((step, i) => (
        <span key={`${step}-${i}`} className="inline-flex items-center gap-1.5">
          {i > 0 && <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />}
          <span>{step}</span>
        </span>
      ))}
    </div>
  );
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

function ToggleRow({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="w-full px-4 py-2.5 flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-left cursor-pointer disabled:opacity-50"
    >
      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{label}</span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}

export function AdminControlPanel({
  adminAccess,
  initialTab,
  siteSettings,
  pricingPlans = [],
  coupons,
  referrals,
  banners,
  comments,
  hierarchyMembers,
  tests,
  upscNodes,
  hubButtons = [],
  activeRecallGames = [],
  users,
  passes,
  payments = [],
  subscriptions = [],
  attempts,
  donations = [],
  onExitAdmin,
}: AdminControlPanelProps) {
  const [section, setSection] = useState<SectionId>(() => mapInitialTabToSection(initialTab));
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [masterConfig, setMasterConfig] = useState<MasterSheetConfig | null>(null);
  const [wsConnected, setWsConnected] = useState(() => Boolean(getWorkspaceAccessToken()));
  const [wsEmail, setWsEmail] = useState<string | null>(() => getWorkspaceConnectedEmail());

  const [connecting, setConnecting] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [setupProgress, setSetupProgress] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  // Short 2–3 line inputs per section (minimal typing!)
  const [examName, setExamName] = useState('');
  const [examNote, setExamNote] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [passName, setPassName] = useState('');
  const [passPrice, setPassPrice] = useState('199');
  const [passDays, setPassDays] = useState('90');

  const [couponCode, setCouponCode] = useState('');
  const [couponType, setCouponType] = useState<'percent' | 'flat'>('percent');
  const [couponValue, setCouponValue] = useState('20');

  const [offerTitle, setOfferTitle] = useState('');
  const [offerMsg, setOfferMsg] = useState('');
  const [offerSlot, setOfferSlot] = useState<BannerSlot>('top_bar');

  const [faqQ, setFaqQ] = useState('');
  const [faqA, setFaqA] = useState('');

  const [btnTitle, setBtnTitle] = useState('');
  const [btnSubtitle, setBtnSubtitle] = useState('');

  const [teamEmail, setTeamEmail] = useState('');
  const [teamRole, setTeamRole] = useState('Question Manager');

  // Simple 2–3 line settings drafts
  const [refEnabled, setRefEnabled] = useState(Boolean(siteSettings.referralEnabled));
  const [refPoints, setRefPoints] = useState(() =>
    String(resolveReferralPointsConfig(siteSettings).rewardPoints)
  );

  const [qrEnabled, setQrEnabled] = useState(Boolean(siteSettings.manualQrModeEnabled));
  const [qrPayee, setQrPayee] = useState(siteSettings.manualQrPayeeName || '');
  const [qrUpi, setQrUpi] = useState(siteSettings.manualQrUpiId || '');

  const [freeSampleOn, setFreeSampleOn] = useState(siteSettings.freeSampleEnabled !== false);
  const [monthlyMockOn, setMonthlyMockOn] = useState(Boolean(siteSettings.monthlyFreeMockEnabled));
  const [mockNote, setMockNote] = useState(siteSettings.announcementText || '');

  const [setTitle, setSetTitle] = useState(siteSettings.siteTitle || 'Score Vault');
  const [setHeadline, setSetHeadline] = useState(siteSettings.heroHeadline || '');
  const [siteAnnouncement, setSiteAnnouncement] = useState(siteSettings.announcementText || '');

  const [conEmail, setConEmail] = useState(siteSettings.supportEmail || REQUIRED_WORKSPACE_OWNER_EMAIL);
  const [conPhone, setConPhone] = useState(siteSettings.supportPhone || '');
  const [conWhatsapp, setConWhatsapp] = useState(siteSettings.socialWhatsappUrl || '');
  const [errorLogs, setErrorLogs] = useState<MonitorAlertRecord[]>(() => loadLocalMonitorEvents());
  const [lastExportedErrSig, setLastExportedErrSig] = useState('');
  const [configLoaded, setConfigLoaded] = useState(false);
  const autoProvisionAttemptedRef = useRef(false);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setAdminTranslationLock(true);
    return () => setAdminTranslationLock(false);
  }, []);

  useEffect(() => {
    const sync = () => {
      setWsConnected(Boolean(getWorkspaceAccessToken()));
      setWsEmail(getWorkspaceConnectedEmail());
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
      // ignore initial auth race
    }
  }, []);

  useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  const showNotice = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setNotice({ message, tone });
  }, []);

  const modulesMap = useMemo(() => masterConfig?.googleModules || {}, [masterConfig?.googleModules]);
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

  // Auto-save captured errors into the "Score Vault - Error Audit Log" Google Sheet whenever connected (deduped)
  useEffect(() => {
    if (!wsConnected || !modulesMap.error_logs?.trim() || errorLogs.length === 0) return;
    const sig = `${errorLogs.length}:${errorLogs.slice(0, 10).map((e) => `${e.fingerprint}_${e.occurrenceCount}_${e.status}`).join('|')}`;
    if (sig === lastExportedErrSig) return;
    const timer = window.setTimeout(() => {
      void exportSingleModuleToSheet({
        moduleKey: 'error_logs',
        sheetUrlOrId: modulesMap.error_logs,
        ctx: dataCtx,
      })
        .then(() => setLastExportedErrSig(sig))
        .catch(() => null);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [wsConnected, modulesMap.error_logs, errorLogs, lastExportedErrSig, dataCtx]);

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
      const targetUrl = modulesMap.error_logs?.trim();
      if (!targetUrl) {
        throw new Error('Click "Setup Google" first to create Score Vault - Error Audit Log Sheet.');
      }
      const latest = await refreshErrorLogs();
      await exportSingleModuleToSheet({
        moduleKey: 'error_logs',
        sheetUrlOrId: targetUrl,
        ctx: { ...dataCtx, errorLogs: latest },
      });
      const sig = `${latest.length}:${latest.slice(0, 10).map((e) => `${e.fingerprint}_${e.occurrenceCount}_${e.status}`).join('|')}`;
      setLastExportedErrSig(sig);
      showNotice(`Saved ${latest.length} error audit log row(s) to Google Sheet.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not export Error Audit Log.', 'error');
    } finally {
      setBusyKey(null);
    }
  }, [ensureWorkspaceReady, modulesMap.error_logs, refreshErrorLogs, dataCtx, showNotice]);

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
    const sources = Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : [];
    return upscNodes.filter((n) => {
      if (n.nodeType !== 'exam') return false;
      const linked = sources.find(
        (s) =>
          (s.examNodeId && s.examNodeId === n.id) ||
          s.label.trim().toLowerCase() === n.title.trim().toLowerCase()
      );
      return !linked?.sheetUrlOrId?.trim();
    });
  }, [upscNodes, masterConfig?.examSources]);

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
      const nextMap = await provisionAllGoogleModules({
        existingModules: modulesMap,
        ctx: dataCtx,
        onProgress: (done, total, label) => setSetupProgress(`${done}/${total} · ${label}`),
        onModuleReady: async (key, url, partialMap) => {
          liveMap = { ...liveMap, ...partialMap, [key]: url };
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
      });
      await saveMasterSheetConfig({
        googleModules: nextMap,
        ...(nextMap.handbook_doc ? { handbookDocUrlOrId: nextMap.handbook_doc } : {}),
        ...(nextMap.exams_folder ? { masterDriveFolderUrlOrId: nextMap.exams_folder } : {}),
      });

      // Also automatically create missing Google bundles for any existing exams without a Sheet yet
      let nextExamSources = Array.isArray(masterConfig?.examSources) ? [...masterConfig.examSources] : [];
      let createdExamsCount = 0;
      for (let i = 0; i < missingExamNodes.length; i += 1) {
        const exam = missingExamNodes[i];
        setSetupProgress(`Exam ${i + 1}/${missingExamNodes.length} · ${exam.title}`);
        const examKey = exam.title.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'EXAM';
        const desc = exam.description || `${exam.title} practice mock tests and question bank.`;
        try {
          const bundle = await createExamSheetAndDriveBundle({
            examKey,
            label: exam.title,
            makePublicReadable: true,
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
          nextExamSources = [
            ...nextExamSources.filter(
              (s) => s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() && s.examNodeId !== exam.id
            ),
            {
              id: `exam_${examKey.toLowerCase()}`,
              examKey: bundle.examKey,
              label: bundle.label,
              sheetUrlOrId: bundle.sheetUrl,
              driveFolderUrlOrId: bundle.folderUrl,
              ...(bundle.docUrl ? { docUrlOrId: bundle.docUrl } : {}),
              tabNames: [bundle.tabName],
              storageMode: 'dedicated_sheet',
              examNodeId: exam.id,
            },
          ];
          await saveMasterSheetConfig({ examSources: nextExamSources });
          createdExamsCount += 1;
        } catch {
          // Keep going for remaining exams
        }
      }

      await refreshConfig();
      showNotice(
        createdExamsCount > 0
          ? `All ${GOOGLE_ADMIN_MODULES.length} Google files and ${createdExamsCount} exam folder(s) are ready inside "Score Vault - Admin".`
          : `All ${GOOGLE_ADMIN_MODULES.length} separate Google Sheets, Docs, Slides & Folders are ready inside "Score Vault - Admin".`
      );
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

  // Automatically create any missing Google Sheets, Docs, Slides, Folders & Exam bundles once connected
  useEffect(() => {
    if (!configLoaded || !wsConnected || settingUp || autoProvisionAttemptedRef.current) return;
    if (missingModulesCount === 0 && missingExamNodes.length === 0) return;
    void handleSetupGoogle();
  }, [configLoaded, wsConnected, settingUp, missingModulesCount, missingExamNodes.length, handleSetupGoogle]);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    setNotice(null);
    setSyncIndicatorState('syncing');
    try {
      if (createdModulesCount > 0) {
        await ensureWorkspaceReady();
        await syncAllGoogleModules({ modules: modulesMap, ctx: dataCtx });
      }
      await triggerSheetAutoSync({ force: true }).catch(() => null);
      setSyncIndicatorState('synced', new Date().toISOString());
      showNotice('Synced everything between Website and Google.');
      await refreshConfig();
    } catch (err) {
      setSyncIndicatorState('synced');
      showNotice(err instanceof Error ? err.message : 'Sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  }, [createdModulesCount, ensureWorkspaceReady, modulesMap, dataCtx, refreshConfig, showNotice]);

  const patchSiteSettingsAndPush = useCallback(
    async (moduleKey: string, patch: Partial<Omit<SiteSettings, 'updatedAt'>>, successMsg: string) => {
      setBusyKey(moduleKey);
      setNotice(null);
      try {
        const { updatedAt: _omit, ...base } = siteSettings;
        void _omit;
        const next: Omit<SiteSettings, 'updatedAt'> = { ...base, ...patch };
        await saveSiteSettings(next);
        const sheetUrl = modulesMap[moduleKey];
        if (sheetUrl && getWorkspaceAccessToken()) {
          await exportSingleModuleToSheet({
            moduleKey,
            sheetUrlOrId: sheetUrl,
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

  // Automatic, zero-AI Exam creation: node + Drive Folder + Questions Sheet + Rules Doc + Images folder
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
        const bundle = await createExamSheetAndDriveBundle({
          examKey,
          label: name,
          makePublicReadable: true,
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
        const existingSources = Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : [];
        await saveMasterSheetConfig({
          examSources: [
            ...existingSources.filter(
              (s) => s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() && s.examNodeId !== nodeId
            ),
            {
              id: `exam_${examKey.toLowerCase()}`,
              examKey: bundle.examKey,
              label: bundle.label,
              sheetUrlOrId: bundle.sheetUrl,
              driveFolderUrlOrId: bundle.folderUrl,
              ...(bundle.docUrl ? { docUrlOrId: bundle.docUrl } : {}),
              tabNames: [bundle.tabName],
              storageMode: 'dedicated_sheet',
              examNodeId: nodeId,
            },
          ],
        });
        await refreshConfig();
        setExamName('');
        setExamNote('');
        showNotice(`Created "${name}" in Google Drive (Sheet, Rules Doc & Images). Copy its link into Gemini to build the flow, then click Sync Flow.`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not create exam.', 'error');
      } finally {
        setBusyKey(null);
      }
    },
    [examName, examNote, ensureWorkspaceReady, masterConfig?.examSources, refreshConfig, showNotice]
  );

  // Pulls flow (sections) + tests + questions directly from that exact exam's Google Sheet
  const handleSyncExamFlow = useCallback(
    async (exam: UpscTreeNode, src?: ExamSheetSource) => {
      if (!src?.sheetUrlOrId) {
        showNotice(`"${exam.title}" does not have a Google Sheet link yet.`, 'error');
        return;
      }
      setBusyKey(`flow_${exam.id}`);
      setNotice(null);
      try {
        await ensureWorkspaceReady();
        const sheetFlow = await readExamFlowAndQuestionsFromSheet(src.sheetUrlOrId, exam.title);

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

        // Create/update grouped tests & questions inside their exact section (auto-create section if missing in Rules & Flow tab)
        let savedTests = 0;
        for (let t = 0; t < sheetFlow.testsBySection.length; t += 1) {
          const grp = sheetFlow.testsBySection[t];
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
          const existingTest = upscNodes.find(
            (n) =>
              n.parentId === parentCatId &&
              n.nodeType === 'test' &&
              n.title.trim().toLowerCase() === grp.testName.trim().toLowerCase()
          );
          await saveUpscTestNodeChunked({
            id: existingTest?.id,
            parentId: parentCatId,
            title: grp.testName,
            description: `${exam.title} · ${grp.section} (${grp.questions.length} Qs)`,
            sectionTag: grp.section,
            durationMinutes: grp.durationMinutes,
            marksPerCorrect: grp.positiveMarks,
            negativeMarks: grp.negativeMarks,
            isFree: grp.isFree,
            isPublished: true,
            sortOrder: t + 1,
            existingCreatedAt: existingTest?.createdAt,
            questions: grp.questions.map((q, qi) => ({
              id: `q_${qi + 1}`,
              topic: q.topic,
              prompt: q.prompt,
              options: q.options,
              correctIndex: q.correctIndex,
              explanation: q.explanation,
              ...(q.shortcutTip ? { shortcutTip: q.shortcutTip } : {}),
              ...(q.imageUrl ? { imageUrl: q.imageUrl } : {}),
            })),
          });
          savedTests += 1;
        }

        showNotice(
          sheetFlow.sections.length === 0 && savedTests === 0
            ? `Connected to "${exam.title}" Sheet, no flow or questions found yet. Fill the "Rules & Flow" / "Questions" tab and click Sync Flow again.`
            : `Synced "${exam.title}" from Google Sheet: ${sheetFlow.sections.length} sections & ${savedTests} tests (${sheetFlow.questions.length} questions) are now live!`
        );
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not sync exam flow.', 'error');
      } finally {
        setBusyKey(null);
      }
    },
    [ensureWorkspaceReady, upscNodes, showNotice]
  );

  const copyAnyLink = useCallback(
    async (url: string, label: string) => {
      try {
        await navigator.clipboard.writeText(url);
        showNotice(`Copied ${label} link.`);
      } catch {
        showNotice('Could not copy link.', 'error');
      }
    },
    [showNotice]
  );

  const handleDeleteExam = useCallback(
    async (exam: UpscTreeNode) => {
      setDeletingId(exam.id);
      setNotice(null);
      try {
        await deleteUpscTreeNodeCascade(exam.id, upscNodes);
        const existingSources = Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : [];
        const filtered = existingSources.filter(
          (s) => s.examNodeId !== exam.id && s.label.toLowerCase() !== exam.title.toLowerCase()
        );
        if (filtered.length !== existingSources.length) {
          await saveMasterSheetConfig({ examSources: filtered });
          await refreshConfig();
        }
        setConfirmDeleteId(null);
        showNotice(`Removed "${exam.title}" from the website (its Google files stay safe in Drive).`);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not delete exam.', 'error');
      } finally {
        setDeletingId(null);
      }
    },
    [upscNodes, masterConfig?.examSources, refreshConfig, showNotice]
  );

  const copyHeadersToClipboard = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(SIMPLE_EXAM_SHEET_HEADERS.join(' | '));
      showNotice('Copied sheet headings! Paste into Gemini externally if you want to generate rows.');
    } catch {
      showNotice('Could not copy automatically. Headings are in Row 1 of your Sheet.', 'error');
    }
  }, [showNotice]);

  // Derived data for feature-level mini-analyses
  const topExamsList = useMemo(
    () => upscNodes.filter((n) => n.nodeType === 'exam').sort((a, b) => a.title.localeCompare(b.title)),
    [upscNodes]
  );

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

  const groupedModules = useMemo(() => {
    const map = new Map<GoogleModuleGroup, GoogleAdminModuleDef[]>();
    for (const g of HANDBOOK_GROUP_ORDER) map.set(g, []);
    for (const m of GOOGLE_ADMIN_MODULES) map.get(m.group)?.push(m);
    return map;
  }, []);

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

  const activeNavMeta = useMemo(() => {
    for (const g of SIDEBAR_GROUPS) {
      const hit = g.items.find((i) => i.id === section);
      if (hit) return hit;
    }
    return SIDEBAR_GROUPS[0].items[0];
  }, [section]);

  const activeModuleHref = activeNavMeta.moduleKey && modulesMap[activeNavMeta.moduleKey]
    ? withOwnerAuth(modulesMap[activeNavMeta.moduleKey])
    : '';
  const driveRootHref = modulesMap.admin_root ? withOwnerAuth(modulesMap.admin_root) : DRIVE_HOME_URL;

  const selectSection = useCallback((id: SectionId) => {
    setSection(id);
    setMobileNavOpen(false);
    setNotice(null);
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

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

  const buildChipsForSection = (secId: SectionId, primaryModuleKey?: string): LinkedProductChip[] => {
    const chips: LinkedProductChip[] = [];
    if (primaryModuleKey) {
      const def = GOOGLE_ADMIN_MODULES.find((m) => m.key === primaryModuleKey);
      const raw = modulesMap[primaryModuleKey]?.trim();
      if (def && raw) {
        chips.push({
          label: `${def.label} (${productLabel(def.product)})`,
          product: def.product,
          href: withOwnerAuth(raw),
        });
      }
    }
    if (secId === 'overview' || secId === 'handbook' || secId === 'settings') {
      if (modulesMap.guide_slides?.trim()) {
        chips.push({ label: 'Admin Deck (Slides)', product: 'slides', href: withOwnerAuth(modulesMap.guide_slides) });
      }
    }
    if (secId === 'overview' && modulesMap.admin_root?.trim()) {
      chips.push({ label: 'Score Vault - Admin (Drive)', product: 'folder', href: withOwnerAuth(modulesMap.admin_root) });
    }
    const extras = SECTION_EXTRA_PRODUCTS[secId] || [];
    for (const ex of extras) {
      if (!chips.some((c) => c.label === ex.label)) chips.push(ex);
    }
    return chips;
  };

  const renderProductLinkStrip = (secId: SectionId, primaryModuleKey?: string) => {
    const chips = buildChipsForSection(secId, primaryModuleKey);
    const modDef = primaryModuleKey ? GOOGLE_ADMIN_MODULES.find((m) => m.key === primaryModuleKey) : undefined;
    const missingPrimary = Boolean(primaryModuleKey && modDef && !modulesMap[primaryModuleKey]?.trim());

    if (chips.length === 0 && !missingPrimary) return null;

    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
          Google Links
        </span>
        {chips.map((chip) => (
          <div
            key={`${chip.product}-${chip.label}`}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${chipBadgeClass(chip.product)}`}
          >
            <a
              href={chip.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:underline"
            >
              <ProductChipIcon product={chip.product} />
              <span>{chip.label}</span>
              <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
            </a>
            <button
              type="button"
              onClick={() => void copyAnyLink(chip.href, chip.label)}
              aria-label={`Copy ${chip.label} link`}
              className="ml-0.5 opacity-60 hover:opacity-100 cursor-pointer"
              title="Copy direct link"
            >
              <ClipboardCopy className="w-3 h-3" />
            </button>
          </div>
        ))}
        {missingPrimary && modDef && (
          settingUp ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <Loader2 className="w-3 h-3 animate-spin" />
              Creating {setupProgress || `${modDef.label}…`}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void handleSetupGoogle()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-emerald-400 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Finish Auto-Setup ({missingModulesCount + missingExamNodes.length} left)
            </button>
          )
        )}
      </div>
    );
  };

  const renderSectionHeader = (title: string, subtitle: string, moduleKey?: string, extra?: React.ReactNode) => {
    const raw = moduleKey ? modulesMap[moduleKey]?.trim() : '';
    const href = raw ? withOwnerAuth(raw) : '';
    const modDef = moduleKey ? GOOGLE_ADMIN_MODULES.find((m) => m.key === moduleKey) : undefined;
    return (
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">{title}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {extra}
            {href && (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
              >
                {modDef && <ProductIcon product={modDef.product} />}
                Open {modDef ? productLabel(modDef.product) : 'File'}
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            )}
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync
            </button>
          </div>
        </div>
        {renderProductLinkStrip(section, moduleKey)}
      </div>
    );
  };

  const renderSectionBody = () => {
    switch (section) {
      case 'overview':
        return (
          <div className="space-y-5">
            {renderProductLinkStrip('overview', 'admin_root')}
            <AdminAllAnalytics
              siteSettings={siteSettings}
              pricingPlans={pricingPlans}
              coupons={coupons}
              referrals={referrals}
              banners={banners}
              comments={comments}
              hierarchyMembers={hierarchyMembers}
              tests={tests}
              upscNodes={upscNodes}
              hubButtons={hubButtons}
              activeRecallGames={activeRecallGames}
              users={users}
              passes={passes}
              payments={payments}
              subscriptions={subscriptions}
              attempts={attempts}
              donations={donations}
              googleLinkedCount={createdModulesCount}
              googleTotalCount={GOOGLE_ADMIN_MODULES.length}
              openErrorCount={errorLogs.filter((e) => e.status === 'open' || e.status === 'investigating').length}
              onJumpToTab={(tab) => selectSection(tab as SectionId)}
            />
          </div>
        );

      case 'handbook':
        return (
          <div className="space-y-5">
            {renderSectionHeader(
              'Admin Handbook',
              'Simple Step → Step guide for every button and Google file.',
              'handbook_doc'
            )}
            <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-slate-900 px-5 py-4">
              <ArrowSteps
                steps={[
                  'Type 1–3 short lines in any tab',
                  'Auto-saves to Google file',
                  'Edit more inside Google anytime',
                  'Click Sync once',
                ]}
              />
            </div>

            {HANDBOOK_GROUP_ORDER.map((group) => {
              const items = groupedModules.get(group) || [];
              return (
                <section key={group} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">{group}</h3>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((mod) => {
                      const href = modulesMap[mod.key] ? withOwnerAuth(modulesMap[mod.key]) : '';
                      return (
                        <div key={mod.key} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4 min-w-0">
                            <div className="flex items-center gap-2 sm:w-52 shrink-0 min-w-0">
                              <ProductIcon product={mod.product} />
                              <span className="text-sm font-semibold truncate">{mod.label}</span>
                            </div>
                            <ArrowSteps steps={MODULE_STEPS[mod.key] || ['Open file', mod.hint, 'Click Sync']} />
                          </div>
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 inline-flex items-center gap-1">
                              Open <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-[11px] text-slate-400 shrink-0">Click Setup Google</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}

            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Other Google Tools</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {EXTRA_TOOLS.map((t) => (
                  <div key={t.name} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-4">
                      <span className="text-sm font-semibold sm:w-52 shrink-0">{t.name}</span>
                      <ArrowSteps steps={t.steps} />
                    </div>
                    <a href={t.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 inline-flex items-center gap-1">
                      Open <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                ))}
              </div>
            </section>
          </div>
        );

      case 'exams':
        return (
          <div className="space-y-5">
            {renderSectionHeader(
              'Exams & Tests',
              'Type just an exam name to create its own Drive folder, Google Sheet, Rules Doc & Images folder.',
              'exams_folder',
              <button
                type="button"
                onClick={() => void copyHeadersToClipboard()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
              >
                <ClipboardCopy className="w-3.5 h-3.5 text-indigo-600" />
                Copy Headers
              </button>
            )}
            <MiniStats
              items={[
                { label: 'Exams', value: topExamsList.length },
                { label: 'Mock Tests', value: tests.length },
                { label: 'Attempts', value: attempts.length },
                { label: 'Avg Accuracy', value: `${miniAnalytics.avgAccuracy}%`, accent: 'text-blue-700 dark:text-blue-400' },
              ]}
            />
            <form onSubmit={(e) => void handleCreateExam(e)} className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
                placeholder="Exam name (e.g. SQL, SBI Clerk)"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
              <input
                type="text"
                value={examNote}
                onChange={(e) => setExamNote(e.target.value)}
                placeholder="Short note (optional)"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
              <button
                type="submit"
                disabled={busyKey === 'exams' || examName.trim().length < 2}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {busyKey === 'exams' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Create in Google
              </button>
            </form>

            {miniAnalytics.topExams.length > 0 && (
              <ChartCard title="Top Exams by Attempts">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={miniAnalytics.topExams} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="count" fill="#2563eb" radius={[0, 6, 6, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            )}

            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500 uppercase tracking-wider">
                Step 1: Open Sheet (or Copy Link → give to Gemini) · Step 2: Click Sync Flow to build sections &amp; tests
              </div>
              {topExamsList.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No exams yet. Type an exam name above to create its Google Drive folder, Sheet &amp; Doc.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topExamsList.map((exam) => {
                    const src = findSourceForExam(exam);
                    const sheetHref = src?.sheetUrlOrId ? buildDirectSheetUrl(src.sheetUrlOrId) : '';
                    const docHref = src?.docUrlOrId ? buildDirectDocUrl(src.docUrlOrId) : '';
                    const folderHref = src?.driveFolderUrlOrId ? buildDirectFolderUrl(src.driveFolderUrlOrId) : '';
                    const confirming = confirmDeleteId === exam.id;
                    const deleting = deletingId === exam.id;
                    const syncingFlow = busyKey === `flow_${exam.id}`;
                    const childSections = upscNodes.filter((n) => n.parentId === exam.id && n.nodeType === 'category');
                    const childSecIds = new Set(childSections.map((c) => c.id));
                    const childTests = upscNodes.filter((n) => n.nodeType === 'test' && childSecIds.has(n.parentId));

                    return (
                      <div key={exam.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          {sheetHref ? (
                            <a href={sheetHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold hover:text-blue-600 hover:underline truncate max-w-full">
                              <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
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
                            {childSections.length} sections · {childTests.length} tests on website
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold shrink-0">
                          {sheetHref && (
                            <>
                              <button
                                type="button"
                                onClick={() => void copyAnyLink(sheetHref, `${exam.title} Sheet`)}
                                className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
                              >
                                <ClipboardCopy className="w-3 h-3" />
                                Copy Link
                              </button>
                              <button
                                type="button"
                                disabled={syncingFlow}
                                onClick={() => void handleSyncExamFlow(exam, src)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 ${syncingFlow ? 'animate-spin' : ''}`} />
                                {syncingFlow ? 'Syncing…' : 'Sync Flow'}
                              </button>
                            </>
                          )}
                          {docHref && <a href={docHref} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline">Doc</a>}
                          {folderHref && <a href={folderHref} target="_blank" rel="noopener noreferrer" className="text-amber-600 dark:text-amber-400 hover:underline">Folder</a>}
                          {confirming ? (
                            <div className="flex items-center gap-2">
                              <button type="button" disabled={deleting} onClick={() => void handleDeleteExam(exam)} className="text-rose-600 hover:underline cursor-pointer">
                                {deleting ? '…' : 'Confirm'}
                              </button>
                              <button type="button" disabled={deleting} onClick={() => setConfirmDeleteId(null)} className="text-slate-500 hover:underline cursor-pointer">
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button type="button" onClick={() => setConfirmDeleteId(exam.id)} aria-label={`Delete ${exam.title}`} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        );

      case 'memory_games':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Memory Games', 'Active recall games synced cleanly to Google Sheets.', 'memory_games')}
            <MiniStats
              items={[
                { label: 'Total Games', value: activeRecallGames.length },
                { label: 'Live', value: activeRecallGames.filter((g) => g.isPublished).length, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Drafts', value: activeRecallGames.filter((g) => !g.isPublished).length },
                { label: 'Feature', value: siteSettings.activeRecallEnabled !== false ? 'ON' : 'OFF' },
              ]}
            />
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {activeRecallGames.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No memory games yet. Edit in the Memory Games Sheet and click Sync.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeRecallGames.slice(0, 30).map((g) => (
                    <div key={g.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{g.title}</p>
                        <p className="text-xs text-slate-500 truncate">{g.examTitle} · {g.subject} · {g.gameType}</p>
                      </div>
                      <span className={`text-[11px] font-bold ${g.isPublished ? 'text-emerald-600' : 'text-slate-400'}`}>
                        {g.isPublished ? 'LIVE' : 'DRAFT'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );

      case 'free_mocks':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Free Sample Tests', '2 quick switches + 1 note line — auto-updates Free Sample Tests Sheet.', 'free_mocks')}
            <MiniStats
              items={[
                { label: 'Free Sample', value: siteSettings.freeSampleEnabled !== false ? 'ON' : 'OFF', accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Monthly Live', value: siteSettings.monthlyFreeMockEnabled ? 'ON' : 'OFF' },
                { label: 'Free Tests', value: tests.filter((t) => t.isFreeSample).length },
                { label: 'Total Tests', value: tests.length },
              ]}
            />
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ToggleRow label="Free Sample Test (Home Page)" checked={freeSampleOn} onChange={setFreeSampleOn} />
                <ToggleRow label="Monthly All-India Live Mock" checked={monthlyMockOn} onChange={setMonthlyMockOn} />
              </div>
              <input
                type="text"
                value={mockNote}
                onChange={(e) => setMockNote(e.target.value)}
                placeholder="Short live mock notice (optional)"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
              <button
                type="button"
                disabled={busyKey === 'free_mocks'}
                onClick={() =>
                  void patchSiteSettingsAndPush(
                    'free_mocks',
                    { freeSampleEnabled: freeSampleOn, monthlyFreeMockEnabled: monthlyMockOn, announcementText: mockNote.trim() },
                    'Saved Free Sample settings & updated Google Sheet.'
                  )
                }
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyKey === 'free_mocks' ? 'Saving…' : 'Save & Update Sheet'}
              </button>
            </div>
          </div>
        );

      case 'hub_buttons':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Home Buttons', 'Add a button in 2 lines → auto-writes to Home Buttons Sheet.', 'hub_buttons')}
            <MiniStats
              items={[
                { label: 'Total', value: hubButtons.length },
                { label: 'Live', value: hubButtons.filter((b) => b.isPublished).length, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Hidden', value: hubButtons.filter((b) => !b.isPublished).length },
                { label: 'Sheet Sync', value: modulesMap.hub_buttons ? 'Linked' : 'Setup' },
              ]}
            />
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!btnTitle.trim()) return;
                setBusyKey('hub_buttons');
                try {
                  const msg = await quickCreateModuleItem({
                    kind: 'button',
                    text: btnTitle,
                    extra: { subtitle: btnSubtitle },
                    modules: modulesMap,
                  });
                  setBtnTitle('');
                  setBtnSubtitle('');
                  showNotice(msg);
                } catch (err) {
                  showNotice(err instanceof Error ? err.message : 'Failed.', 'error');
                } finally {
                  setBusyKey(null);
                }
              }}
              className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-2"
            >
              <input value={btnTitle} onChange={(e) => setBtnTitle(e.target.value)} placeholder="Button title" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <input value={btnSubtitle} onChange={(e) => setBtnSubtitle(e.target.value)} placeholder="Short subtitle" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <button type="submit" disabled={busyKey === 'hub_buttons' || !btnTitle.trim()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap">
                {busyKey === 'hub_buttons' ? 'Adding…' : 'Add & Send to Sheet'}
              </button>
            </form>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {hubButtons.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No home buttons yet.</p>
              ) : (
                hubButtons.map((b) => (
                  <div key={b.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{b.title}</p>
                      <p className="text-xs text-slate-500 truncate">{b.subtitle}</p>
                    </div>
                    <span className={`text-[11px] font-bold ${b.isPublished ? 'text-emerald-600' : 'text-slate-400'}`}>
                      {b.isPublished ? 'LIVE' : 'OFF'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        );

      case 'plans':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Prices & Passes', 'Type name, ₹ price & days → auto-saved to site & Sheet.', 'plans')}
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
          </div>
        );

      case 'coupons':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Discount Codes', 'Type code & amount → auto-saved to Discount Codes Sheet.', 'coupons')}
            <MiniStats
              items={[
                { label: 'Active Coupons', value: miniAnalytics.activeCoupons },
                { label: 'Total Coupons', value: coupons.length },
                { label: 'Total Uses', value: miniAnalytics.totalCouponUses, accent: 'text-indigo-700 dark:text-indigo-400' },
                { label: 'Sheet Sync', value: modulesMap.coupons ? 'Linked' : 'Setup' },
              ]}
            />
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!couponCode.trim()) return;
                setBusyKey('coupons');
                try {
                  const msg = await quickCreateModuleItem({
                    kind: 'coupon',
                    text: couponCode,
                    extra: { discountType: couponType, discountValue: Number(couponValue) || 10 },
                    modules: modulesMap,
                  });
                  setCouponCode('');
                  showNotice(msg);
                } catch (err) {
                  showNotice(err instanceof Error ? err.message : 'Failed.', 'error');
                } finally {
                  setBusyKey(null);
                }
              }}
              className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-2"
            >
              <input value={couponCode} onChange={(e) => setCouponCode(e.target.value)} placeholder="Code (e.g. SAVE20)" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm uppercase" />
              <select value={couponType} onChange={(e) => setCouponType(e.target.value as 'percent' | 'flat')} className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm">
                <option value="percent">% Off</option>
                <option value="flat">₹ Flat</option>
              </select>
              <input type="number" value={couponValue} onChange={(e) => setCouponValue(e.target.value)} placeholder="Value" className="w-full sm:w-24 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <button type="submit" disabled={busyKey === 'coupons' || !couponCode.trim()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap">
                {busyKey === 'coupons' ? 'Adding…' : 'Add & Send to Sheet'}
              </button>
            </form>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {coupons.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No coupons yet.</p>
              ) : (
                coupons.map((c) => (
                  <div key={c.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                    <span className="font-mono font-bold">{c.code}</span>
                    <div className="flex items-center gap-4 text-xs shrink-0">
                      <span className="font-semibold">{c.discountType === 'flat' ? `₹${c.discountValue}` : `${c.discountValue}%`} off</span>
                      <span className="text-slate-500 tabular-nums">{c.usedCount} used</span>
                      <span className={`font-bold ${c.isActive ? 'text-emerald-600' : 'text-slate-400'}`}>{c.isActive ? 'ON' : 'OFF'}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        );

      case 'referrals': {
        const draftPts = Math.max(0, Math.min(100000, Math.round(Number(refPoints) || 0)));
        const draftInrEach = pointsToInr(draftPts, siteSettings);
        const liveRefCfg = resolveReferralPointsConfig(siteSettings);
        return (
          <div className="space-y-5">
            {renderSectionHeader('Refer & Earn', 'Equal points awarded to BOTH the referrer and the new user.', 'referrals')}
            <MiniStats
              items={[
                { label: 'Claims', value: referrals.length },
                { label: 'Rewards Paid', value: `₹${miniAnalytics.refRewards.toLocaleString('en-IN')}`, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Reward Each', value: `${formatPoints(liveRefCfg.rewardPoints)}` },
                { label: 'Program', value: siteSettings.referralEnabled ? 'ON' : 'OFF' },
              ]}
            />
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <ToggleRow label="Refer & Earn Program" checked={refEnabled} onChange={setRefEnabled} />
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  Points per Referral (credited equally to BOTH friends)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={refPoints}
                    onChange={(e) => setRefPoints(e.target.value)}
                    placeholder="e.g. 250"
                    className="h-9 w-44 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono font-bold"
                  />
                  <span className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                    = ₹{draftInrEach} discount each ({formatConversionRate(siteSettings)})
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={busyKey === 'referrals'}
                onClick={() =>
                  void patchSiteSettingsAndPush(
                    'referrals',
                    {
                      referralEnabled: refEnabled,
                      referralRewardPoints: draftPts,
                      referralReferrerRewardInr: draftInrEach,
                      referralFriendRewardInr: draftInrEach,
                    },
                    `Saved! Both friends now earn ${formatPoints(draftPts)} (₹${draftInrEach} each).`
                  )
                }
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyKey === 'referrals' ? 'Saving…' : 'Save & Update Sheet'}
              </button>
            </div>
          </div>
        );
      }

      case 'payments':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Payments & Orders', 'Live revenue breakdown exported automatically to Payments & Orders Sheet.', 'payments')}
            <MiniStats
              items={[
                { label: 'Total Revenue', value: `₹${miniAnalytics.totalRev.toLocaleString('en-IN')}`, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Pass Orders', value: miniAnalytics.passOrders },
                { label: 'Donations', value: miniAnalytics.donationCount },
                { label: 'Subscriptions', value: subscriptions.length },
              ]}
            />
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {payments.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No payments recorded yet.</p>
              ) : (
                payments.slice(0, 25).map((p) => {
                  const ms = toEpochMs(p.createdAt);
                  return (
                    <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{p.planTitle || p.title}</p>
                        <p className="text-xs text-slate-500 truncate">{p.userEmail || 'Student'} {ms > 0 ? `· ${new Date(ms).toLocaleDateString('en-IN')}` : ''}</p>
                      </div>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0 tabular-nums">₹{p.amountINR}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        );

      case 'manual_qr':
        return (
          <div className="space-y-5">
            {renderSectionHeader('UPI QR Settings', '3 quick fields — auto-updates UPI QR Settings Sheet.', 'manual_qr')}
            <MiniStats
              items={[
                { label: 'Manual QR', value: siteSettings.manualQrModeEnabled ? 'ON' : 'OFF' },
                { label: 'Razorpay', value: siteSettings.razorpayEnabled !== false ? 'ON' : 'OFF', accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'UPI ID', value: siteSettings.manualQrUpiId ? 'Set' : 'Missing' },
                { label: 'Payee', value: siteSettings.manualQrPayeeName ? 'Set' : 'Missing' },
              ]}
            />
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <ToggleRow label="Show UPI QR Checkout Option" checked={qrEnabled} onChange={setQrEnabled} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input value={qrPayee} onChange={(e) => setQrPayee(e.target.value)} placeholder="Payee name" className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                <input value={qrUpi} onChange={(e) => setQrUpi(e.target.value)} placeholder="UPI ID (name@upi)" className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              </div>
              <button
                type="button"
                disabled={busyKey === 'manual_qr'}
                onClick={() =>
                  void patchSiteSettingsAndPush(
                    'manual_qr',
                    { manualQrModeEnabled: qrEnabled, manualQrPayeeName: qrPayee.trim(), manualQrUpiId: qrUpi.trim() },
                    'Saved UPI QR settings & updated Sheet.'
                  )
                }
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyKey === 'manual_qr' ? 'Saving…' : 'Save & Update Sheet'}
              </button>
            </div>
          </div>
        );

      case 'notifications':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Notifications & Offers', 'Add an offer in 2 lines → auto-saves to site & Sheet.', 'notifications')}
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
                    extra: { subtitle: offerMsg, slot: offerSlot },
                    modules: modulesMap,
                  });
                  setOfferTitle('');
                  setOfferMsg('');
                  showNotice(msg);
                } catch (err) {
                  showNotice(err instanceof Error ? err.message : 'Failed.', 'error');
                } finally {
                  setBusyKey(null);
                }
              }}
              className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-2"
            >
              <select value={offerSlot} onChange={(e) => setOfferSlot(e.target.value as BannerSlot)} className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm">
                <option value="top_bar">Top Bar</option>
                <option value="welcome_ad">Popup</option>
                <option value="floating_offer">Corner Card</option>
                <option value="urgent_alert">Alert</option>
              </select>
              <input value={offerTitle} onChange={(e) => setOfferTitle(e.target.value)} placeholder="Title" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <input value={offerMsg} onChange={(e) => setOfferMsg(e.target.value)} placeholder="Short message" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <button type="submit" disabled={busyKey === 'notifications' || !offerTitle.trim()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap">
                {busyKey === 'notifications' ? 'Adding…' : 'Publish & Send'}
              </button>
            </form>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {banners.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No banners or alerts yet.</p>
              ) : (
                banners.map((b) => (
                  <div key={b.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{b.title}</p>
                      <p className="text-xs text-slate-500 truncate">{b.slot.replace(/_/g, ' ')} · {b.message}</p>
                    </div>
                    <span className={`text-[11px] font-bold ${b.isActive ? 'text-emerald-600' : 'text-slate-400'}`}>{b.isActive ? 'ON' : 'OFF'}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        );

      case 'faqs': {
        const faqs = siteSettings.chatbotFaqs || [];
        return (
          <div className="space-y-5">
            {renderSectionHeader('Help FAQs', 'Add Question & Answer in 2 lines → auto-added to Help FAQs Sheet.', 'faqs')}
            <MiniStats
              items={[
                { label: 'Total FAQs', value: faqs.length },
                { label: 'Active', value: faqs.filter((f) => f.isActive).length, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Help Bot', value: siteSettings.chatbotEnabled !== false ? 'ON' : 'OFF' },
                { label: 'FAQ Drawer', value: siteSettings.faqDrawerEnabled !== false ? 'ON' : 'OFF' },
              ]}
            />
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!faqQ.trim()) return;
                setBusyKey('faqs');
                try {
                  const ans = faqA.trim() || 'Answer coming soon.';
                  const nextFaqs = [...faqs, { id: `faq_${Date.now().toString(36)}`, question: faqQ.trim(), answer: ans, keywords: [], isActive: true }];
                  await patchSiteSettingsAndPush('faqs', { chatbotFaqs: nextFaqs }, `Added FAQ "${faqQ.trim()}" & updated Sheet.`);
                  setFaqQ('');
                  setFaqA('');
                } finally {
                  setBusyKey(null);
                }
              }}
              className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-2"
            >
              <input value={faqQ} onChange={(e) => setFaqQ(e.target.value)} placeholder="Question" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <input value={faqA} onChange={(e) => setFaqA(e.target.value)} placeholder="Short answer" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <button type="submit" disabled={busyKey === 'faqs' || !faqQ.trim()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap">
                {busyKey === 'faqs' ? 'Adding…' : 'Add & Send to Sheet'}
              </button>
            </form>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {faqs.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No FAQs yet.</p>
              ) : (
                faqs.map((f) => (
                  <div key={f.id} className="px-5 py-3 text-sm">
                    <p className="font-semibold">{f.question}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{f.answer}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        );
      }

      case 'students':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Students', 'Click Sync to export the full student directory to Google Sheets.', 'students')}
            <MiniStats
              items={[
                { label: 'Total Students', value: users.length },
                { label: 'All-Access / Pass', value: users.filter((u) => u.hasAllAccessPass || toEpochMs(u.validUntil) > Date.now()).length, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Avg Streak', value: `${miniAnalytics.avgStreak}d` },
                { label: 'States', value: miniAnalytics.topStates.length },
              ]}
            />
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {users.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No students yet.</p>
              ) : (
                users.slice(0, 30).map((u) => (
                  <div key={u.uid} className="px-5 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{u.displayName || 'Student'}</p>
                      <p className="text-xs text-slate-500 truncate">{u.email} {u.state ? `· ${u.state}` : ''}</p>
                    </div>
                    <span className="text-xs font-mono text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">{u.xp || 0} XP</span>
                  </div>
                ))
              )}
            </div>
          </div>
        );

      case 'locations':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Locations', 'City & state breakdown exports straight to Google Sheets for Looker Studio.', 'locations')}
            <MiniStats
              items={[
                { label: 'States', value: miniAnalytics.topStates.length },
                { label: 'Cities', value: miniAnalytics.citiesCount },
                { label: 'Top State', value: miniAnalytics.topStates[0]?.name || '—' },
                { label: 'Students', value: users.length },
              ]}
            />
            <ChartCard title="Students by State" empty={miniAnalytics.topStates.length === 0} emptyText="State data appears as students complete profiles.">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={miniAnalytics.topStates} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="count" fill="#d97706" radius={[0, 6, 6, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        );

      case 'comments':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Comments & Reviews', 'Ratings & feedback analysis synced straight to Google Sheets.', 'comments')}
            <MiniStats
              items={[
                { label: 'Comments', value: comments.length },
                { label: 'Avg Rating', value: miniAnalytics.ratingCount > 0 ? `${miniAnalytics.avgRating}★` : '—', accent: 'text-amber-600' },
                { label: 'Pinned', value: comments.filter((c) => c.isPinned).length },
                { label: 'Issues', value: comments.filter((c) => c.category === 'question_issue').length },
              ]}
            />
            <ChartCard title="Ratings Distribution (1★ – 5★)" empty={miniAnalytics.ratingCount === 0} emptyText="No ratings yet.">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={miniAnalytics.ratingBuckets} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="rating" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="count" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {comments.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 text-center">No comments yet.</p>
              ) : (
                comments.slice(0, 20).map((c) => (
                  <div key={c.id} className="px-5 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold truncate">{c.authorName || 'Student'}</span>
                      <span className="text-xs text-amber-600 font-bold shrink-0">{c.rating ? `${c.rating}★` : c.category.replace(/_/g, ' ')}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">{c.body}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        );

      case 'team':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Admin Team', 'Owner-only: add helper Gmail + role → auto-added to Admin Team Sheet.', 'team')}
            <MiniStats
              items={[
                { label: 'Members', value: hierarchyMembers.length },
                { label: 'Active', value: hierarchyMembers.filter((m) => m.isActive).length, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Owners', value: hierarchyMembers.filter((m) => m.level === 0).length },
                { label: 'Helpers', value: hierarchyMembers.filter((m) => m.level > 0).length },
              ]}
            />
            {adminAccess.isRootOwner && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!teamEmail.trim()) return;
                  setBusyKey('team');
                  try {
                    const msg = await quickCreateModuleItem({
                      kind: 'team',
                      text: teamEmail,
                      extra: { roleTitle: teamRole },
                      modules: modulesMap,
                      actor: adminAccess,
                    });
                    setTeamEmail('');
                    showNotice(msg);
                  } catch (err) {
                    showNotice(err instanceof Error ? err.message : 'Failed.', 'error');
                  } finally {
                    setBusyKey(null);
                  }
                }}
                className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row gap-2"
              >
                <input type="email" value={teamEmail} onChange={(e) => setTeamEmail(e.target.value)} placeholder="Teammate Gmail" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                <input value={teamRole} onChange={(e) => setTeamRole(e.target.value)} placeholder="Role (e.g. Question Manager)" className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
                <button type="submit" disabled={busyKey === 'team' || !teamEmail.trim()} className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap">
                  {busyKey === 'team' ? 'Adding…' : 'Add & Send to Sheet'}
                </button>
              </form>
            )}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
              {hierarchyMembers.map((m) => (
                <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{m.displayName || m.email}</p>
                    <p className="text-xs text-slate-500 truncate">{m.email} · {m.roleTitle}</p>
                  </div>
                  <span className={`text-[11px] font-bold ${m.isActive ? 'text-emerald-600' : 'text-slate-400'}`}>L{m.level}</span>
                </div>
              ))}
            </div>
          </div>
        );

      case 'features':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Features On/Off', 'Toggle any of the 23 website switches → auto-updates Features Sheet.', 'features')}
            <MiniStats
              items={[
                { label: 'Total Switches', value: miniAnalytics.featuresStats.total },
                { label: 'ON', value: miniAnalytics.featuresStats.on, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'OFF', value: miniAnalytics.featuresStats.off },
                { label: 'Maintenance', value: siteSettings.maintenanceMode ? 'ON' : 'OFF' },
              ]}
            />
            <ChartCard title="Features Health (ON vs OFF)">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={[
                    { name: 'ON', count: miniAnalytics.featuresStats.on, fill: '#059669' },
                    { name: 'OFF', count: miniAnalytics.featuresStats.off, fill: '#94a3b8' },
                  ]}
                  margin={{ top: 10, right: 16, left: -20, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={56}>
                    <Cell fill="#059669" />
                    <Cell fill="#94a3b8" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {FEATURE_SWITCHES.map((sw) => {
                const raw = siteSettings[sw.key];
                const isOn = typeof raw === 'boolean' ? raw : sw.defaultOn;
                return (
                  <ToggleRow
                    key={String(sw.key)}
                    label={sw.label}
                    checked={isOn}
                    disabled={busyKey === 'features'}
                    onChange={(next) =>
                      void patchSiteSettingsAndPush(
                        'features',
                        { [sw.key]: next } as Partial<Omit<SiteSettings, 'updatedAt'>>,
                        `${sw.label} turned ${next ? 'ON' : 'OFF'} & synced to Sheet.`
                      )
                    }
                  />
                );
              })}
            </div>
          </div>
        );

      case 'settings':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Website Settings', '3 main lines here — full details live inside Website Settings Sheet.', 'settings')}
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
          </div>
        );

      case 'contact':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Contact & Social', '3 quick lines here — all social links live in Contact & Social Sheet.', 'contact')}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <input type="email" value={conEmail} onChange={(e) => setConEmail(e.target.value)} placeholder="Support email" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <input value={conPhone} onChange={(e) => setConPhone(e.target.value)} placeholder="Support phone (optional)" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <input value={conWhatsapp} onChange={(e) => setConWhatsapp(e.target.value)} placeholder="WhatsApp link (https://...)" className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm" />
              <button
                type="button"
                disabled={busyKey === 'contact'}
                onClick={() =>
                  void patchSiteSettingsAndPush(
                    'contact',
                    { supportEmail: conEmail.trim(), supportPhone: conPhone.trim(), socialWhatsappUrl: conWhatsapp.trim() },
                    'Saved Contact details & updated Sheet.'
                  )
                }
                className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyKey === 'contact' ? 'Saving…' : 'Save & Update Sheet'}
              </button>
            </div>
          </div>
        );

      case 'policies':
        return (
          <div className="space-y-5">
            {renderSectionHeader('Terms, Privacy & Refund', 'Edit full policies directly inside Google Docs under TERMS / PRIVACY / REFUND.', 'policies_doc')}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-sm">
              <div>
                <p className="text-xs font-bold uppercase text-emerald-600">TERMS</p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{siteSettings.policyTermsNote || 'Managed inside Google Doc.'}</p>
              </div>
              <div>
                <p className="text-xs font-bold uppercase text-emerald-600">PRIVACY</p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{siteSettings.policyPrivacyNote || 'Managed inside Google Doc.'}</p>
              </div>
              <div>
                <p className="text-xs font-bold uppercase text-emerald-600">REFUND</p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{siteSettings.policyRefundNote || 'Managed inside Google Doc.'}</p>
              </div>
            </div>
          </div>
        );

      case 'google_files':
        return (
          <div className="space-y-5">
            {renderSectionHeader('All Google Files', 'Every admin feature has its own separate Sheet, Doc, Slides Deck, or Drive Folder.', 'admin_root')}
            <MiniStats
              items={[
                { label: 'Created Files', value: `${createdModulesCount}/${GOOGLE_ADMIN_MODULES.length}`, accent: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Missing', value: missingModulesCount },
                { label: 'Connection', value: wsConnected ? 'Connected' : 'Off' },
                { label: 'Exams Linked', value: masterConfig?.examSources?.length || 0 },
              ]}
            />
            {HANDBOOK_GROUP_ORDER.map((group) => (
              <section key={group} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-500">
                  {group}
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(groupedModules.get(group) || []).map((mod) => {
                    const href = modulesMap[mod.key] ? withOwnerAuth(modulesMap[mod.key]) : '';
                    return (
                      <div key={mod.key} className="px-5 py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ProductIcon product={mod.product} />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{mod.label}</p>
                            <p className="text-xs text-slate-500 truncate">{mod.hint}</p>
                          </div>
                        </div>
                        {href ? (
                          <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 inline-flex items-center gap-1">
                            Open <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400 shrink-0">Setup Google</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => selectSection('errors')}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-100 cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Error Audit Log ({errorLogs.length})
              </button>
              {EXTRA_TOOLS.map((t) => (
                <a
                  key={t.name}
                  href={t.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:border-blue-400"
                >
                  {t.name} <ExternalLink className="w-3 h-3 text-slate-400" />
                </a>
              ))}
            </div>
          </div>
        );

      case 'errors':
        return (
          <div className="space-y-5">
            {renderSectionHeader(
              'Error Audit Log',
              'Every crash, broken image, or test failure with exact date, time (IST), user & likely reason — auto-saved to Google Sheet.',
              'error_logs',
              <button
                type="button"
                onClick={() => void handleExportErrorLogSheet()}
                disabled={busyKey === 'error_logs'}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyKey === 'error_logs' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                Save to Sheet
              </button>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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
            <AdminErrorFlagsTab
              adminEmail={adminAccess.email}
              tests={tests}
              upscNodes={upscNodes}
              onNotify={(msg, tone) => showNotice(msg, tone || 'success')}
            />
          </div>
        );
    }
  };

  const renderSidebarContent = () => (
    <nav className="p-3 pb-16 space-y-5 overflow-y-auto overscroll-contain h-full">
      {SIDEBAR_GROUPS.map((group) => (
        <div key={group.heading} className="space-y-1">
          <p className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {group.heading}
          </p>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const rawDirect = item.moduleKey ? modulesMap[item.moduleKey]?.trim() : '';
            const directHref = rawDirect
              ? withOwnerAuth(rawDirect)
              : item.id === 'locations'
              ? MAPS_URL
              : item.id === 'overview'
              ? ANALYTICS_URL
              : '';
            const modDef = item.moduleKey ? GOOGLE_ADMIN_MODULES.find((m) => m.key === item.moduleKey) : undefined;
            const directTitle = modDef
              ? `Open ${modDef.label} (${productLabel(modDef.product)})`
              : item.id === 'locations'
              ? 'Open Google Maps'
              : item.id === 'overview'
              ? 'Open Google Analytics'
              : 'Open Google';

            return (
              <div
                key={item.id}
                className={`group flex items-center gap-1 rounded-lg transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className="flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold cursor-pointer text-left"
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
                {directHref && (
                  <a
                    href={directHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={directTitle}
                    aria-label={directTitle}
                    onClick={(e) => e.stopPropagation()}
                    className={`mr-1 p-1 rounded shrink-0 transition-opacity ${
                      active
                        ? 'text-white/80 hover:text-white hover:bg-white/15'
                        : 'text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
                    }`}
                  >
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="h-full min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col notranslate" translate="no">
      {/* Minimal Top Bar */}
      <header className="z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-4 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((prev) => !prev)}
            aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileNavOpen}
            title={mobileNavOpen ? 'Close menu' : 'Open menu'}
            className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onExitAdmin}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Site
          </button>
          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 shrink-0" />
          <h1 className="text-sm font-bold tracking-tight truncate">{activeNavMeta.label}</h1>
          {wsConnected && (
            <span className="hidden xl:inline text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate">
              · {wsEmail || REQUIRED_WORKSPACE_OWNER_EMAIL}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!wsConnected && (
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={connecting}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {connecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Connect
            </button>
          )}
          {(missingModulesCount > 0 || missingExamNodes.length > 0 || settingUp) && (
            <button
              type="button"
              onClick={() => void handleSetupGoogle()}
              disabled={settingUp}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {settingUp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {settingUp ? setupProgress || 'Setting up…' : `Auto-Setup (${missingModulesCount + missingExamNodes.length})`}
            </button>
          )}
          {activeModuleHref && (
            <a
              href={activeModuleHref}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden md:inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold whitespace-nowrap"
            >
              Open File <ExternalLink className="w-3 h-3 text-slate-400" />
            </a>
          )}
          <button
            type="button"
            onClick={() => void handleSync()}
            disabled={syncing || settingUp}
            className="inline-flex items-center gap-1 h-8 px-2.5 sm:px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
            aria-label="Sync"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Sync</span>
          </button>
          <a
            href={driveRootHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 h-8 px-2.5 sm:px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold whitespace-nowrap"
            aria-label="Drive"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
            <span className="hidden sm:inline">Drive</span>
          </a>
        </div>
      </header>

      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Slide-Out Left Drawer (all screen sizes — opens only on 3-line toggle, closes on toggle or outside click) */}
        <div
          className={`absolute inset-0 z-40 flex transition-opacity duration-200 ${
            mobileNavOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          aria-hidden={!mobileNavOpen}
        >
          <div
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-[1px] cursor-pointer"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside
            className={`relative w-64 max-w-[82vw] bg-white dark:bg-slate-900 h-full border-r border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col z-10 pb-safe transition-transform duration-200 ease-out ${
              mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            <div className="h-12 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
              <span className="text-sm font-bold">Score Vault Admin</span>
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
                className={`rounded-xl border px-4 py-2.5 flex items-start gap-2 text-xs ${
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
                  <p className="font-medium">{notice.message}</p>
                  {show403Help && (
                    <div className="flex gap-3 font-semibold underline">
                      <a href={GOOGLE_OAUTH_CONSENT_FIX_URL} target="_blank" rel="noopener noreferrer">Test Users</a>
                      <a href={GOOGLE_APIS_LIBRARY_URL} target="_blank" rel="noopener noreferrer">Cloud APIs</a>
                    </div>
                  )}
                </div>
                <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="opacity-60 hover:opacity-100 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {renderSectionBody()}
          </div>
        </main>
      </div>
    </div>
  );
}
