import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  GOOGLE_ADMIN_MODULES,
  provisionAllGoogleModules,
  quickCreateModuleItem,
  syncAllGoogleModules,
  withOwnerAuth,
  type GoogleModuleGroup,
  type GoogleModulesDataContext,
  type QuickCreateKind,
} from '../../lib/googleAdminModules';
import {
  generateExamBlueprint,
  saveMasterSheetConfig,
  triggerSheetAutoSync,
  type MasterSheetConfig,
} from '../../lib/sheetAccessService';
import {
  saveUpscBoardNode,
  saveUpscExamNode,
  UPSC_BOARD_ID,
} from '../../lib/upscTreeService';
import {
  connectGoogleWorkspace,
  createExamSheetAndDriveBundle,
  extractDriveOrSheetId,
  getWorkspaceAccessToken,
  getWorkspaceConnectedEmail,
  GOOGLE_APIS_LIBRARY_URL,
  GOOGLE_OAUTH_CONSENT_FIX_URL,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
  subscribeWorkspaceSession,
  WorkspaceAuthExpiredError,
} from '../../lib/workspaceDriveService';
import { setSyncIndicatorState } from '../../lib/offlineCbtStore';
import type {
  ActiveRecallGame,
  AdminAccessContext,
  AdminHierarchyMember,
  BroadcastBanner,
  CouponCode,
  DonationRecord,
  HubButtonConfig,
  PricingPlan,
  ScoreVaultPaymentRecord,
  SiteSettings,
  TestComment,
  UserProfile,
} from '../../types/platform';

interface AdminGoogleControlTabProps {
  adminAccess: AdminAccessContext;
  hierarchyMembers: AdminHierarchyMember[];
  siteSettings: SiteSettings;
  pricingPlans: PricingPlan[];
  coupons: CouponCode[];
  banners: BroadcastBanner[];
  hubButtons?: HubButtonConfig[];
  recallGames?: ActiveRecallGame[];
  users?: UserProfile[];
  payments?: ScoreVaultPaymentRecord[];
  donations?: DonationRecord[];
  comments?: TestComment[];
  masterConfig: MasterSheetConfig | null;
  onRefreshMasterConfig: () => Promise<void>;
  examCount: number;
  linkedExamCount: number;
  onOpenExamsTab: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const OWNER_AUTH_QUERY = `authuser=${encodeURIComponent(REQUIRED_WORKSPACE_OWNER_EMAIL)}`;
const CALENDAR_URL = `https://calendar.google.com/calendar/r?${OWNER_AUTH_QUERY}`;
const GMAIL_URL = `https://mail.google.com/mail/?${OWNER_AUTH_QUERY}`;
const FORMS_URL = `https://docs.google.com/forms/?${OWNER_AUTH_QUERY}`;
const FIREBASE_CONSOLE_URL = 'https://console.firebase.google.com/project/score-vault-edtech/overview';
const ANALYTICS_URL = `https://analytics.google.com/analytics/web/?${OWNER_AUTH_QUERY}`;
const LOOKER_URL = `https://lookerstudio.google.com/?${OWNER_AUTH_QUERY}`;

const GROUP_ORDER: GoogleModuleGroup[] = ['Content', 'Money', 'People', 'Website'];

const QUICK_OPTIONS: Array<{ value: QuickCreateKind; label: string; placeholder: string }> = [
  { value: 'exam', label: 'Exam', placeholder: 'e.g. SQL, SBI Clerk' },
  { value: 'coupon', label: 'Coupon', placeholder: 'e.g. SAVE20' },
  { value: 'pass', label: 'Pass', placeholder: 'e.g. Banking Pass' },
  { value: 'offer', label: 'Offer / Alert', placeholder: 'e.g. Weekend 20% Off' },
  { value: 'faq', label: 'FAQ', placeholder: 'e.g. How to reset test?' },
  { value: 'button', label: 'Home Button', placeholder: 'e.g. SSC CGL' },
  { value: 'team', label: 'Team Email', placeholder: 'e.g. helper@gmail.com' },
];

function buildExamSheetUrl(raw: string): string {
  const id = extractDriveOrSheetId(raw);
  if (id) return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit?${OWNER_AUTH_QUERY}`;
  return withOwnerAuth(raw);
}

function buildExamDriveUrl(raw: string): string {
  const id = extractDriveOrSheetId(raw);
  if (id) return `https://drive.google.com/drive/folders/${encodeURIComponent(id)}?${OWNER_AUTH_QUERY}`;
  return withOwnerAuth(raw);
}

function buildExamDocUrl(raw: string): string {
  const match = raw.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  const id = match?.[1] || (/^[a-zA-Z0-9_-]{16,120}$/.test(raw.trim()) ? raw.trim() : '');
  if (id) return `https://docs.google.com/document/d/${encodeURIComponent(id)}/edit?${OWNER_AUTH_QUERY}`;
  return withOwnerAuth(raw);
}

export function AdminGoogleControlTab({
  adminAccess,
  hierarchyMembers,
  siteSettings,
  pricingPlans,
  coupons,
  banners,
  hubButtons = [],
  recallGames = [],
  users = [],
  payments = [],
  donations = [],
  comments = [],
  masterConfig,
  onRefreshMasterConfig,
  examCount,
  linkedExamCount,
  onOpenExamsTab,
  onNotify,
}: AdminGoogleControlTabProps) {
  const [wsConnected, setWsConnected] = useState(() => Boolean(getWorkspaceAccessToken()));
  const [wsEmail, setWsEmail] = useState<string | null>(() => getWorkspaceConnectedEmail());
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [creatingAll, setCreatingAll] = useState(false);
  const [createProgress, setCreateProgress] = useState('');

  const [syncingAll, setSyncingAll] = useState(false);
  const [lastSyncText, setLastSyncText] = useState<string | null>(null);
  const [lastWarnings, setLastWarnings] = useState<string[]>([]);

  // 1-word Quick Create bar
  const [quickKind, setQuickKind] = useState<QuickCreateKind>('exam');
  const [quickText, setQuickText] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);

  useEffect(() => {
    const syncState = () => {
      setWsConnected(Boolean(getWorkspaceAccessToken()));
      setWsEmail(getWorkspaceConnectedEmail());
    };
    syncState();
    return subscribeWorkspaceSession(syncState);
  }, []);

  const modulesMap = useMemo(() => masterConfig?.googleModules || {}, [masterConfig?.googleModules]);
  const createdCount = useMemo(
    () => GOOGLE_ADMIN_MODULES.filter((m) => Boolean(modulesMap[m.key]?.trim())).length,
    [modulesMap]
  );
  const missingCount = GOOGLE_ADMIN_MODULES.length - createdCount;

  const examSources = useMemo(
    () =>
      (Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : []).filter((s) =>
        Boolean(s.sheetUrlOrId?.trim() || s.driveFolderUrlOrId?.trim())
      ),
    [masterConfig?.examSources]
  );

  const dataCtx = useMemo<GoogleModulesDataContext>(
    () => ({
      siteSettings,
      pricingPlans,
      coupons,
      banners,
      hubButtons,
      recallGames,
      hierarchyMembers,
      users,
      payments,
      donations,
      comments,
      actor: adminAccess,
    }),
    [
      siteSettings,
      pricingPlans,
      coupons,
      banners,
      hubButtons,
      recallGames,
      hierarchyMembers,
      users,
      payments,
      donations,
      comments,
      adminAccess,
    ]
  );

  const show403Help = useMemo(() => {
    const text = (connectError || '').toLowerCase();
    return (
      text.includes('403') ||
      text.includes('access_denied') ||
      text.includes('test user') ||
      text.includes('verification')
    );
  }, [connectError]);

  const handleConnect = useCallback(async () => {
    setConnecting(true);
    setConnectError(null);
    try {
      const session = await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
      setWsConnected(true);
      setWsEmail(session.email);
      onNotify(`Connected to ${session.email}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Could not connect ${REQUIRED_WORKSPACE_OWNER_EMAIL}.`;
      setConnectError(msg);
      onNotify(msg, 'error');
    } finally {
      setConnecting(false);
    }
  }, [onNotify]);

  // Creates ALL 20 separate Google files neatly inside "Score Vault - Admin/"
  const handleCreateAllFiles = useCallback(async () => {
    setCreatingAll(true);
    setConnectError(null);
    setCreateProgress('Starting...');
    try {
      if (!getWorkspaceAccessToken()) {
        await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
      }
      const nextMap = await provisionAllGoogleModules({
        existingModules: modulesMap,
        ctx: dataCtx,
        onProgress: (done, total, label) => {
          setCreateProgress(`Creating ${done}/${total}: ${label}`);
        },
      });
      await saveMasterSheetConfig({
        googleModules: nextMap,
        ...(nextMap.handbook_doc ? { handbookDocUrlOrId: nextMap.handbook_doc } : {}),
        ...(nextMap.exams_folder ? { masterDriveFolderUrlOrId: nextMap.exams_folder } : {}),
      });
      await onRefreshMasterConfig();
      onNotify(`All ${GOOGLE_ADMIN_MODULES.length} separate Google files are ready inside "Score Vault - Admin"!`);
    } catch (err) {
      const msg =
        err instanceof WorkspaceAuthExpiredError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Could not create Google files.';
      setConnectError(msg);
      onNotify(msg, 'error');
    } finally {
      setCreatingAll(false);
      setCreateProgress('');
    }
  }, [modulesMap, dataCtx, onRefreshMasterConfig, onNotify]);

  // Syncs ALL separate Google files in both directions + exam question sheets
  const handleSyncAll = useCallback(async () => {
    if (createdCount === 0 && linkedExamCount === 0) {
      onNotify('Click "Create All Files" first to generate your separate Google files.', 'error');
      return;
    }
    setSyncingAll(true);
    setConnectError(null);
    setLastWarnings([]);
    setSyncIndicatorState('syncing');
    try {
      if (createdCount > 0 && !getWorkspaceAccessToken()) {
        await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
      }

      let modSummary = null;
      if (createdCount > 0) {
        modSummary = await syncAllGoogleModules({
          modules: modulesMap,
          ctx: dataCtx,
        });
      }

      let examSynced = false;
      if (linkedExamCount > 0 || masterConfig?.sheetUrlOrId) {
        try {
          await triggerSheetAutoSync({ force: true });
          examSynced = true;
        } catch {
          setLastWarnings((prev) => [...prev, 'Exam sheets could not finish syncing. Retry from Exams.']);
        }
      }

      const parts: string[] = [];
      if (modSummary) {
        if (modSummary.updatedModules > 0) parts.push(`${modSummary.updatedModules} imported`);
        if (modSummary.exportedModules > 0) parts.push(`${modSummary.exportedModules} live snapshots updated`);
        if (modSummary.warnings.length > 0) setLastWarnings((prev) => [...prev, ...modSummary.warnings]);
      }
      if (examSynced) parts.push('exams synced');

      const msg = parts.length > 0 ? `Synced from Google (${parts.join(', ')}).` : 'Everything is already up to date.';
      setLastSyncText(msg);
      setSyncIndicatorState('synced', new Date().toISOString());
      onNotify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed.';
      setConnectError(msg);
      setSyncIndicatorState('synced');
      onNotify(msg, 'error');
    } finally {
      setSyncingAll(false);
    }
  }, [createdCount, linkedExamCount, modulesMap, dataCtx, masterConfig?.sheetUrlOrId, onNotify]);

  // 1-word Quick Create for ANY admin button type
  const handleQuickCreate = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const text = quickText.trim();
      if (text.length < 2) return;
      setQuickBusy(true);
      setConnectError(null);
      try {
        if (!getWorkspaceAccessToken()) {
          await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
        }

        if (quickKind === 'exam') {
          const blueprint = await generateExamBlueprint({ examName: text, questionCount: 8 });
          await saveUpscBoardNode();
          const nodeId = await saveUpscExamNode({
            parentId: UPSC_BOARD_ID,
            nodeType: 'exam',
            title: text,
            shortCode: blueprint.shortCode,
            description: blueprint.description,
            positiveMarks: blueprint.positiveMarks,
            negativeMarks: blueprint.negativeMarks,
            isPublished: true,
          });
          const examKey = text.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'EXAM';
          const bundle = await createExamSheetAndDriveBundle({
            examKey,
            label: text,
            makePublicReadable: true,
            blueprint,
          });
          const existingSources = Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : [];
          await saveMasterSheetConfig({
            examSources: [
              ...existingSources.filter((s) => s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() && s.examNodeId !== nodeId),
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
          await onRefreshMasterConfig();
          setQuickText('');
          onNotify(`Created "${text}" folder, Sheet, Rules Doc & Images inside Google Drive!`);
        } else {
          const msg = await quickCreateModuleItem({
            kind: quickKind,
            text,
            modules: modulesMap,
            actor: adminAccess,
          });
          setQuickText('');
          onNotify(msg);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not create item.';
        setConnectError(msg);
        onNotify(msg, 'error');
      } finally {
        setQuickBusy(false);
      }
    },
    [quickKind, quickText, masterConfig?.examSources, modulesMap, adminAccess, onRefreshMasterConfig, onNotify]
  );

  const selectedQuickOption = QUICK_OPTIONS.find((o) => o.value === quickKind) || QUICK_OPTIONS[0];

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Clean Single Top Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Google Control
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {wsConnected
              ? `Connected · ${wsEmail || REQUIRED_WORKSPACE_OWNER_EMAIL}`
              : `Every button has its own separate file under ${REQUIRED_WORKSPACE_OWNER_EMAIL}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!wsConnected && (
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={connecting}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-900 dark:text-white cursor-pointer disabled:opacity-60"
            >
              {connecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {connecting ? 'Connecting…' : 'Sign in'}
            </button>
          )}
          {missingCount > 0 && (
            <button
              type="button"
              onClick={() => void handleCreateAllFiles()}
              disabled={creatingAll}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              {creatingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {creatingAll
                ? createProgress || 'Creating…'
                : createdCount === 0
                ? `Create All ${GOOGLE_ADMIN_MODULES.length} Files`
                : `Create Missing (${missingCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSyncAll()}
            disabled={syncingAll || creatingAll || (createdCount === 0 && linkedExamCount === 0)}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold cursor-pointer transition-colors"
          >
            {syncingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {syncingAll ? 'Syncing…' : 'Sync All'}
          </button>
        </div>
      </div>

      {/* 1-Word Quick Create Bar (Any Button Type) */}
      <form
        onSubmit={(e) => void handleQuickCreate(e)}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-col sm:flex-row gap-2"
      >
        <select
          value={quickKind}
          onChange={(e) => setQuickKind(e.target.value as QuickCreateKind)}
          disabled={quickBusy}
          aria-label="What to create"
          className="sm:w-36 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          {QUICK_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={quickText}
          onChange={(e) => setQuickText(e.target.value)}
          disabled={quickBusy}
          placeholder={selectedQuickOption.placeholder}
          className="flex-1 h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          type="submit"
          disabled={quickBusy || quickText.trim().length < 2}
          className="inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap transition-colors"
        >
          {quickBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {quickBusy ? 'Creating…' : 'Create'}
        </button>
      </form>

      {/* Errors / 403 help (only shown when needed) */}
      {connectError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 space-y-2">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <p className="font-medium leading-relaxed">{connectError}</p>
          </div>
          {show403Help && (
            <div className="flex flex-wrap items-center gap-3 pl-6">
              <a href={GOOGLE_OAUTH_CONSENT_FIX_URL} target="_blank" rel="noopener noreferrer" className="underline font-semibold">
                Test Users
              </a>
              <a href={GOOGLE_APIS_LIBRARY_URL} target="_blank" rel="noopener noreferrer" className="underline font-semibold">
                Cloud APIs
              </a>
            </div>
          )}
        </div>
      )}

      {/* Sync Result */}
      {lastSyncText && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 flex items-start gap-2.5 text-sm text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">{lastSyncText}</p>
            {lastWarnings.length > 0 && (
              <ul className="text-xs list-disc pl-4 space-y-0.5 opacity-90">
                {lastWarnings.slice(0, 4).map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ALL 20 Separate Google Files (Grouped Cleanly — Click Name to Open Exact File) */}
      <div className="space-y-4">
        {GROUP_ORDER.map((group) => {
          const items = GOOGLE_ADMIN_MODULES.filter((m) => m.group === group);
          return (
            <section
              key={group}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
            >
              <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {group}
                </h2>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {items.filter((m) => Boolean(modulesMap[m.key])).length}/{items.length}
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((mod) => {
                  const rawUrl = modulesMap[mod.key]?.trim() || '';
                  const href = rawUrl ? withOwnerAuth(rawUrl) : '';
                  const Icon =
                    mod.product === 'doc'
                      ? FileText
                      : mod.product === 'folder'
                      ? FolderOpen
                      : FileSpreadsheet;
                  const iconColor =
                    mod.product === 'doc'
                      ? 'text-blue-600 dark:text-blue-400'
                      : mod.product === 'folder'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400';

                  return (
                    <div
                      key={mod.key}
                      className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
                        <div className="min-w-0">
                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Open "${mod.fileName}" directly`}
                              className="text-sm font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 hover:underline truncate block"
                            >
                              {mod.label}
                            </a>
                          ) : (
                            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 truncate">
                              {mod.label}
                            </p>
                          )}
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {mod.hint}
                          </p>
                        </div>
                      </div>

                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-900 dark:text-white shrink-0 transition-colors"
                        >
                          Open
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                        </a>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-400 shrink-0">
                          Pending
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Individual Exam Files (1 separate Folder + Sheet + Rules Doc per exam) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            Your Exams{' '}
            <span className="ml-1 font-mono text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {linkedExamCount}/{examCount}
            </span>
          </p>
          <button
            type="button"
            onClick={onOpenExamsTab}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Manage
          </button>
        </div>

        {examSources.length === 0 ? (
          <p className="px-5 py-5 text-xs text-slate-500 dark:text-slate-400">
            Pick <strong>Exam</strong> in the bar above and type a name like <strong>SQL</strong>.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {examSources.map((src) => {
              const sheetHref = src.sheetUrlOrId ? buildExamSheetUrl(src.sheetUrlOrId) : '';
              const docHref = src.docUrlOrId ? buildExamDocUrl(src.docUrlOrId) : '';
              const driveHref = src.driveFolderUrlOrId ? buildExamDriveUrl(src.driveFolderUrlOrId) : '';
              return (
                <div key={src.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  {sheetHref ? (
                    <a
                      href={sheetHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 hover:underline truncate"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span className="truncate">{src.label || src.examKey}</span>
                    </a>
                  ) : (
                    <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {src.label || src.examKey}
                    </span>
                  )}
                  <div className="flex items-center gap-3 text-xs font-semibold shrink-0">
                    {docHref && (
                      <a href={docHref} target="_blank" rel="noopener noreferrer" className="text-blue-700 dark:text-blue-400 hover:underline">
                        Doc
                      </a>
                    )}
                    {driveHref && (
                      <a href={driveHref} target="_blank" rel="noopener noreferrer" className="text-amber-700 dark:text-amber-400 hover:underline">
                        Folder
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quiet Single-Line Links to Other Google Products */}
      <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pt-1 pb-2 text-xs text-slate-500 dark:text-slate-400">
        <a href={CALENDAR_URL} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600 dark:hover:text-blue-400">
          Google Calendar
        </a>
        <a href={GMAIL_URL} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600 dark:hover:text-blue-400">
          Gmail
        </a>
        <a href={FORMS_URL} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600 dark:hover:text-blue-400">
          Google Forms
        </a>
        <a href={LOOKER_URL} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600 dark:hover:text-blue-400">
          Looker Studio
        </a>
        <a href={ANALYTICS_URL} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600 dark:hover:text-blue-400">
          Google Analytics
        </a>
        <a href={FIREBASE_CONSOLE_URL} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600 dark:hover:text-blue-400">
          Firebase Console
        </a>
        <a href={GOOGLE_APIS_LIBRARY_URL} target="_blank" rel="noopener noreferrer" className="hover:text-blue-600 dark:hover:text-blue-400">
          Cloud APIs
        </a>
      </footer>
    </div>
  );
}
