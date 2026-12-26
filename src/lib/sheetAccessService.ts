import type { AccessScope, ActiveUserPass } from './accessControl';
import { auth, getAppCheckTokenHeader } from './firebase';
import { parseDateToIstStartMs } from './istTime';
import { fetchWithRetry, fetchWithTimeout } from './resilientFetch';
import { getWorkspaceAccessToken } from './workspaceDriveService';

export interface ExamSheetSource {
  id: string;
  examKey: string;
  label: string;
  sheetUrlOrId: string;
  driveFolderUrlOrId: string;
  docUrlOrId?: string;
  imagesFolderUrlOrId?: string;
  tabNames?: string[];
  storageMode?: 'master_tab' | 'dedicated_sheet';
  examNodeId?: string;
  lastSyncedAt?: string;
  lastSchemaWarnings?: string[];
}

export interface MasterSheetConfig {
  sheetUrlOrId: string;
  masterDriveFolderUrlOrId?: string;
  controlSheetUrlOrId?: string;
  handbookDocUrlOrId?: string;
  googleModules?: Record<string, string>;
  tabs: string[];
  examSources?: ExamSheetSource[];
  studentAccessTab: string;
  accessPassesTab: string;
  autoSyncEnabled: boolean;
  autoSyncIntervalSeconds: number;
  autoSyncPausedUntil?: string;
  appsScriptWebhookUrl: string;
  reminderDaysBefore: number[]; // e.g. [7, 1, 0]
  autoEmailEnabled: boolean;
  emailCheckIntervalHours: number; // e.g. 6, 12, 24
  lastSyncedAt?: string;
  lastEmailRunAt?: string;
  lastTabHashes?: Record<string, string>;
}

export interface SyncDiffSummary {
  added: number;
  edited: number;
  removed: number;
  addedTitles: string[];
  editedTitles: string[];
  removedTitles: string[];
  computedAt: string;
}

export interface SheetHealthWarning {
  severity: 'error' | 'warning';
  kind:
    | 'missing_correct_index'
    | 'invalid_unlock_date'
    | 'broken_passage_id'
    | 'broken_table_data'
    | 'missing_column'
    | 'question_cap'
    | 'auto_aligned_columns'
    | 'answer_matched_option';
  tabName: string;
  rowNumber: number;
  testId?: string;
  message: string;
}

export interface SyncSnapshotMeta {
  id: string;
  createdAt: string;
  summary: string;
  testCount: number;
  recallCount: number;
}

export interface ArchivedTestRecord {
  id: string;
  title: string;
  sectionTag?: string;
  archivedAt: string;
  reason: 'removed_from_sheet' | 'manual';
}

export interface HeaderLockError {
  tabName: string;
  missingHeaders: string[];
  reason: string;
}

export interface SyncWorkbookDiagnostic {
  examSourceId?: string;
  label: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  discoveredTabs: string[];
  catalogFound: boolean;
  rowsPerTab: Array<{ tabName: string; rows: number; ok: boolean; error?: string }>;
  warnings: string[];
  errors: string[];
  syncedAt: string;
}

export interface SyncStatusOverviewResponse {
  ok: boolean;
  autoSyncPausedUntil: string;
  autoSyncEnabled: boolean;
  lastSyncedAt: string;
  syncedTestCount?: number;
  lastDiff: SyncDiffSummary | null;
  lastDefaultsAppliedCount: number;
  lastHealthWarnings: SheetHealthWarning[];
  lastHeaderLockErrors?: HeaderLockError[];
  lastDiagnostics?: SyncWorkbookDiagnostic[];
  examSources: Array<{
    id: string;
    examKey: string;
    label: string;
    sheetUrlOrId: string;
    driveFolderUrlOrId: string;
    lastSyncedAt?: string;
  }>;
  syncSnapshots: SyncSnapshotMeta[];
  archivedTests: ArchivedTestRecord[];
}

export interface StudentAccessRow {
  id: string;
  studentEmail: string;
  studentName: string;
  scope: string;
  accessScope: AccessScope;
  purchasedOn: string;
  expiresAt: string;
  expiresAtMs: number;
  isActive: boolean;
  status: 'active' | 'expiring_soon' | 'expires_today' | 'expired' | 'revoked';
  daysRemaining: number;
  reminderSent: string[];
  source: 'google_sheet' | 'access_pass_code';
}

export interface AccessPassCodeRow {
  code: string;
  scope: string;
  accessScope: AccessScope;
  isActive: boolean;
  maxUses: number;
  usedCount: number;
  remainingUses: number;
  expiresAt: string;
  expiresAtMs: number;
  isExpired: boolean;
}

export interface SheetAutoSyncResult {
  ok: boolean;
  dryRun?: boolean;
  paused?: boolean;
  pausedUntil?: string;
  diff?: SyncDiffSummary;
  changed: boolean;
  skippedTabs: string[];
  updatedTabs: string[];
  generatedButtonsCount: number;
  savedTests: number;
  savedRecallSheets: number;
  removedTests: number;
  removedRecallSheets: number;
  studentAccessCount: number;
  accessPassesCount: number;
  skippedMalformedRows?: number;
  defaultsAppliedCount?: number;
  healthWarnings?: SheetHealthWarning[];
  headerLockErrors?: HeaderLockError[];
  abortedTabs?: string[];
  schemaWarnings?: string[];
  diagnostics?: SyncWorkbookDiagnostic[];
  lastSyncedAt: string;
  tabSummaries: Array<{
    tabName: string;
    ok: boolean;
    changed: boolean;
    rows: number;
    skippedRows?: number;
    error?: string;
    warnings?: string[];
  }>;
  note?: string;
}

export interface AdminAccessOverviewResponse {
  ok: boolean;
  config: MasterSheetConfig;
  studentAccess: StudentAccessRow[];
  accessPasses: AccessPassCodeRow[];
  emailConfigured: boolean;
  lastEmailRunAt?: string;
  lastSyncedAt?: string;
  stats: {
    totalActive: number;
    expiringWithin7Days: number;
    expiresToday: number;
    expiredOrRevoked: number;
    activeCodes: number;
  };
}

export interface ExpiryReminderRunResult {
  ok: boolean;
  sentCount: number;
  skippedCount: number;
  failedCount: number;
  emailConfigured: boolean;
  details: Array<{
    email: string;
    scope: string;
    tag: string;
    status: 'sent' | 'skipped' | 'failed';
    reason?: string;
  }>;
  note?: string;
}

async function getBearerHeaders(requireAuth = true): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user && requireAuth) {
    throw new Error('Please sign in first.');
  }
  const appCheckHeaders = await getAppCheckTokenHeader();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...appCheckHeaders,
  };
  if (user) {
    const idToken = await user.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}

export function sortByExpiryAsc<T extends { expiresAtMs?: number; expiresAt?: unknown }>(
  items: T[]
): T[] {
  const toMs = (item: T): number => {
    if (typeof item.expiresAtMs === 'number' && Number.isFinite(item.expiresAtMs)) {
      return item.expiresAtMs;
    }
    const raw = item.expiresAt;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (raw && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
      return (raw as { toMillis: () => number }).toMillis();
    }
    if (typeof raw === 'string' && raw.trim()) {
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
    return Number.MAX_SAFE_INTEGER;
  };
  return [...items].sort((a, b) => toMs(a) - toMs(b));
}

export function studentAccessRowToActivePass(row: StudentAccessRow): ActiveUserPass {
  return {
    id: `sheet_${row.id}`,
    planId: `sheet_${row.scope.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || 'access'}`,
    planTitle: row.scope,
    accessScope: row.accessScope,
    paymentId: row.source === 'access_pass_code' ? 'PASS_CODE' : 'GOOGLE_SHEET',
    orderId: row.purchasedOn || 'SHEET',
    purchasedAt: row.purchasedOn ? parseDateToIstStartMs(row.purchasedOn) || null : null,
    expiresAt: row.expiresAtMs > 0 ? row.expiresAtMs : null,
    status: row.status === 'expired' ? 'expired' : row.status === 'revoked' ? 'revoked' : 'active',
  };
}

const MASTER_CONFIG_CACHE_KEY = 'sv_master_sheet_config_v1';

function mergeExamSourceLists(
  existing: ExamSheetSource[] = [],
  incoming: ExamSheetSource[] = []
): ExamSheetSource[] {
  const result = incoming.map((inc) => {
    const prev = existing.find(
      (p) =>
        (inc.examNodeId && p.examNodeId && p.examNodeId === inc.examNodeId) ||
        p.examKey.toLowerCase() === inc.examKey.toLowerCase() ||
        p.id === inc.id
    );
    if (!prev) return inc;
    return {
      ...prev,
      ...inc,
      sheetUrlOrId: prev.sheetUrlOrId?.trim() || inc.sheetUrlOrId,
      driveFolderUrlOrId: prev.driveFolderUrlOrId?.trim() || inc.driveFolderUrlOrId,
      ...(prev.docUrlOrId || inc.docUrlOrId
        ? { docUrlOrId: prev.docUrlOrId?.trim() || inc.docUrlOrId }
        : {}),
      ...(prev.imagesFolderUrlOrId || inc.imagesFolderUrlOrId
        ? { imagesFolderUrlOrId: prev.imagesFolderUrlOrId?.trim() || inc.imagesFolderUrlOrId }
        : {}),
      tabNames: inc.tabNames && inc.tabNames.length > 0 ? inc.tabNames : prev.tabNames,
      examNodeId: inc.examNodeId || prev.examNodeId,
    };
  });
  for (const prev of existing) {
    const present = result.some(
      (r) =>
        (r.examNodeId && prev.examNodeId && r.examNodeId === prev.examNodeId) ||
        r.examKey.toLowerCase() === prev.examKey.toLowerCase() ||
        r.id === prev.id
    );
    if (!present) result.push(prev);
  }
  return result;
}

export function readCachedMasterSheetConfig(): MasterSheetConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MASTER_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MasterSheetConfig | null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCachedMasterSheetConfig(
  cfg: MasterSheetConfig,
  options?: { replaceExamSources?: boolean }
): MasterSheetConfig {
  if (typeof window === 'undefined') return cfg;
  try {
    const prev = readCachedMasterSheetConfig();
    const nextExamSources = options?.replaceExamSources
      ? Array.isArray(cfg.examSources)
        ? cfg.examSources
        : []
      : mergeExamSourceLists(
          Array.isArray(prev?.examSources) ? prev!.examSources : [],
          Array.isArray(cfg.examSources) ? cfg.examSources : []
        );
    const merged: MasterSheetConfig = {
      ...prev,
      ...cfg,
      examSources: nextExamSources,
    };
    window.localStorage.setItem(MASTER_CONFIG_CACHE_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return cfg;
  }
}

export async function fetchMasterSheetConfig(): Promise<MasterSheetConfig> {
  const headers = await getBearerHeaders(true);
  const resp = await fetchWithRetry(
    '/api/admin/sheets/config',
    {
      method: 'GET',
      headers,
    },
    { timeoutMs: 10000, retries: 2, baseDelayMs: 1000 }
  );
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    config?: MasterSheetConfig;
    error?: string;
  };
  if (!resp.ok || !json.ok || !json.config) {
    throw new Error(json.error || 'Could not load master Google Sheet settings.');
  }
  return writeCachedMasterSheetConfig(json.config, { replaceExamSources: false });
}

export async function saveMasterSheetConfig(
  patch: Partial<MasterSheetConfig>,
  options?: { allowRemoveExamSources?: boolean }
): Promise<MasterSheetConfig> {
  const headers = await getBearerHeaders(true);
  const bodyPayload = options?.allowRemoveExamSources
    ? { ...patch, allowRemoveExamSources: true }
    : patch;
  const resp = await fetchWithRetry(
    '/api/admin/sheets/config',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
    },
    { timeoutMs: 12000, retries: 1, baseDelayMs: 1000 }
  );
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    config?: MasterSheetConfig;
    error?: string;
  };
  if (!resp.ok || !json.ok || !json.config) {
    throw new Error(json.error || 'Could not save master Google Sheet settings.');
  }
  return writeCachedMasterSheetConfig(json.config, {
    replaceExamSources: Boolean(options?.allowRemoveExamSources),
  });
}

export async function triggerSheetAutoSync(options?: {
  force?: boolean;
  dryRun?: boolean;
  sheetUrlOrId?: string;
  tabs?: string[];
  examSources?: ExamSheetSource[];
  studentAccessTab?: string;
  accessPassesTab?: string;
}): Promise<SheetAutoSyncResult> {
  const headers = await getBearerHeaders(true);
  const wsToken = getWorkspaceAccessToken();
  if (wsToken) {
    headers['x-workspace-token'] = wsToken;
  }
  const resp = await fetchWithTimeout(
    '/api/admin/sheets/auto-sync',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(options || {}),
    },
    150000
  );
  const json = (await resp.json().catch(() => ({}))) as SheetAutoSyncResult & { error?: string };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || `Google Sheet sync failed (${resp.status}).`);
  }
  return json;
}

export async function previewSheetSyncDiff(options?: {
  sheetUrlOrId?: string;
  examSources?: ExamSheetSource[];
}): Promise<SheetAutoSyncResult> {
  return triggerSheetAutoSync({
    dryRun: true,
    force: true,
    ...(options?.sheetUrlOrId ? { sheetUrlOrId: options.sheetUrlOrId } : {}),
    ...(options?.examSources && options.examSources.length > 0
      ? { examSources: options.examSources }
      : {}),
  });
}

export async function fetchSyncStatusOverview(): Promise<SyncStatusOverviewResponse> {
  const headers = await getBearerHeaders(true);
  const resp = await fetchWithRetry(
    '/api/admin/sheets/snapshots',
    {
      method: 'GET',
      headers,
    },
    { timeoutMs: 7000, retries: 2, baseDelayMs: 1000 }
  );
  const json = (await resp.json().catch(() => ({}))) as SyncStatusOverviewResponse & {
    error?: string;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Could not load sync status overview.');
  }
  return json;
}

export async function pauseSheetAutoSync(pausedMinutes: number): Promise<string> {
  const headers = await getBearerHeaders(true);
  const resp = await fetch('/api/admin/sheets/pause', {
    method: 'POST',
    headers,
    body: JSON.stringify({ pausedMinutes }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    autoSyncPausedUntil?: string;
    error?: string;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Could not update auto-sync pause timer.');
  }
  return json.autoSyncPausedUntil || '';
}

export async function rollbackToSnapshot(snapshotId: string): Promise<{
  ok: boolean;
  restoredCount: number;
  autoSyncPausedUntil: string;
}> {
  const headers = await getBearerHeaders(true);
  const resp = await fetch('/api/admin/sheets/rollback', {
    method: 'POST',
    headers,
    body: JSON.stringify({ snapshotId }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    restoredCount?: number;
    autoSyncPausedUntil?: string;
    error?: string;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Rollback failed.');
  }
  return {
    ok: true,
    restoredCount: json.restoredCount || 0,
    autoSyncPausedUntil: json.autoSyncPausedUntil || '',
  };
}

export async function toggleArchiveTest(params: {
  testId: string;
  title?: string;
  sectionTag?: string;
  action: 'archive' | 'restore';
}): Promise<void> {
  const headers = await getBearerHeaders(true);
  const resp = await fetch('/api/admin/sheets/archive-test', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const json = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Could not update test archive state.');
  }
}

export const SHEET_CONDITIONAL_FORMATTING_RULES_TEXT = [
  'SCORE VAULT — Google Sheets Conditional Formatting Rules',
  '(Apply via Format → Conditional formatting → Custom formula is)',
  '',
  '1) RED — Missing/Invalid correctIndex (apply to column AH / correctIndex range AH2:AH):',
  '   =AND($V2<>"", NOT(REGEXMATCH(UPPER(TRIM($AH2)), "^(A|B|C|D|0|1|2|3)$")))',
  '',
  '2) AMBER — Invalid unlockDate (apply to column O / unlockDate range O2:O):',
  '   =AND($O2<>"", NOT(REGEXMATCH(TRIM($O2), "^\\d{4}-\\d{2}-\\d{2}$")))',
  '',
  '3) RED — Broken tableData (apply to column X / tableData range X2:X):',
  '   =AND($X2<>"", NOT(OR(AND(LEFT(TRIM($X2),1)="{", REGEXMATCH($X2,"headers"), REGEXMATCH($X2,"rows")), REGEXMATCH($X2,"\\|"))))',
  '',
  '4) AMBER — Single-row passageId without table/image (apply to column L / passageId range L2:L):',
  '   =AND($L2<>"", COUNTIF($L$2:$L, $L2)=1, $X2="", $Y2="")',
  '',
  'Smart defaults filled automatically on import when blank:',
  '• durationMins → 60  • positiveMarks → 1  • negativeMarks → 0.25  • isVisible → Yes',
].join('\n');

export async function fetchMySheetEntitlements(): Promise<{
  ok: boolean;
  entitlements: StudentAccessRow[];
  activePasses: ActiveUserPass[];
  lastSyncedAt?: string;
}> {
  const user = auth.currentUser;
  if (!user) return { ok: true, entitlements: [], activePasses: [] };
  const headers = await getBearerHeaders(true);
  const resp = await fetch('/api/access/my-entitlements', {
    method: 'GET',
    headers,
  });
  if (!resp.ok) {
    return { ok: false, entitlements: [], activePasses: [] };
  }
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    entitlements?: StudentAccessRow[];
    lastSyncedAt?: string;
  };
  const sorted = sortByExpiryAsc(Array.isArray(json.entitlements) ? json.entitlements : []);
  const activePasses = sorted
    .filter((r) => r.status === 'active' || r.status === 'expiring_soon' || r.status === 'expires_today')
    .map(studentAccessRowToActivePass);
  return {
    ok: true,
    entitlements: sorted,
    activePasses,
    lastSyncedAt: json.lastSyncedAt,
  };
}

export async function redeemAccessPassCode(code: string): Promise<{
  ok: boolean;
  message: string;
  entitlement?: StudentAccessRow;
  alreadyRedeemed?: boolean;
}> {
  const cleanCode = code.trim().toUpperCase();
  if (cleanCode.length < 3) {
    throw new Error('Please enter a valid access pass code.');
  }
  const headers = await getBearerHeaders(true);
  const resp = await fetch('/api/access/redeem-code', {
    method: 'POST',
    headers,
    body: JSON.stringify({ code: cleanCode }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
    entitlement?: StudentAccessRow;
    alreadyRedeemed?: boolean;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Could not redeem access pass code.');
  }
  return {
    ok: true,
    message: json.message || 'Access pass unlocked!',
    entitlement: json.entitlement,
    alreadyRedeemed: json.alreadyRedeemed,
  };
}

export async function fetchAdminAccessOverview(): Promise<AdminAccessOverviewResponse> {
  const headers = await getBearerHeaders(true);
  const resp = await fetch('/api/admin/access/overview', {
    method: 'GET',
    headers,
  });
  const json = (await resp.json().catch(() => ({}))) as AdminAccessOverviewResponse & {
    error?: string;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Could not load Google Sheet access tracker.');
  }
  return {
    ...json,
    studentAccess: sortByExpiryAsc(json.studentAccess || []),
  };
}

export function formatDaysRemainingLabel(row: StudentAccessRow): string {
  if (row.status === 'revoked') return 'Revoked';
  if (row.status === 'expired') return 'Expired';
  if (row.status === 'expires_today' || row.daysRemaining === 0) return 'Expires Today';
  return `${row.daysRemaining}d left`;
}

export function parseReminderDaysInput(raw: string): number[] {
  const nums = raw
    .split(/[,\s]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 365)
    .map((n) => Math.floor(n));
  const unique = Array.from(new Set(nums)).sort((a, b) => b - a);
  return unique.length > 0 ? unique.slice(0, 8) : [7, 1, 0];
}

export interface GeneratedExamQuestion {
  section: string;
  testName: string;
  topic: string;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  answer: 'A' | 'B' | 'C' | 'D';
  solution: string;
  tip: string;
}

export interface GeneratedExamBlueprint {
  examName: string;
  shortCode: string;
  description: string;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  passPercentage: number;
  sections: Array<{
    name: string;
    minutes: number;
    questionCount: number;
    topics: string[];
  }>;
  flow: string[];
  rules: string[];
  geminiPrompt: string;
  questions: GeneratedExamQuestion[];
  generatedBy: 'gemini' | 'smart_template';
}

export async function generateExamBlueprint(params: {
  examName: string;
  note?: string;
  questionCount?: number;
}): Promise<GeneratedExamBlueprint> {
  const headers = await getBearerHeaders(true);
  const resp = await fetchWithTimeout(
    '/api/admin/exams/generate-blueprint',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    },
    35000
  );
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    blueprint?: GeneratedExamBlueprint;
    error?: string;
  };
  if (!resp.ok || !json.ok || !json.blueprint) {
    throw new Error(json.error || 'Could not generate exam blueprint.');
  }
  return json.blueprint;
}

export async function generateExamQuestions(params: {
  examName: string;
  note?: string;
  section?: string;
  testName?: string;
  count?: number;
}): Promise<{
  generatedBy: 'gemini' | 'prompt_only';
  prompt: string;
  questions: GeneratedExamQuestion[];
}> {
  const headers = await getBearerHeaders(true);
  const resp = await fetchWithTimeout(
    '/api/admin/exams/generate-questions',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    },
    35000
  );
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    generatedBy?: 'gemini' | 'prompt_only';
    prompt?: string;
    questions?: GeneratedExamQuestion[];
    error?: string;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || 'Could not generate questions.');
  }
  return {
    generatedBy: json.generatedBy === 'gemini' ? 'gemini' : 'prompt_only',
    prompt: json.prompt || '',
    questions: Array.isArray(json.questions) ? json.questions : [],
  };
}

