import { saveHubButton } from './hubButtonsService';
import {
  saveSiteSettings,
  upsertAdminHierarchyMember,
  upsertBroadcastBanner,
  upsertCoupon,
} from './platformService';
import { savePricingPlan } from './pricingService';
import {
  assertWorkspaceOwnerSession,
  disconnectGoogleWorkspace,
  ensureCoOwnerEditorAccess,
  extractDriveOrSheetId,
  getWorkspaceAccessToken,
  markWorkspaceConsentNeeded,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
  WorkspaceAuthExpiredError,
} from './workspaceDriveService';
import { captureMonitorEvent, type MonitorAlertRecord } from './errorMonitor';
import type {
  ActiveRecallGame,
  AdminAccessContext,
  AdminHierarchyMember,
  AdminPermission,
  BannerAudience,
  BannerCtaAction,
  BannerSlot,
  BannerTheme,
  BroadcastBanner,
  ChatbotFaqItem,
  CouponCode,
  DonationRecord,
  ExamCategory,
  HubButtonConfig,
  HubButtonIconKey,
  HubButtonTargetType,
  PricingPlan,
  ScoreVaultPaymentRecord,
  SiteSettings,
  TestComment,
  UserProfile,
} from '../types/platform';

export const ADMIN_ROOT_FOLDER_NAME = 'Score Vault - Admin';
export const EXAMS_ROOT_FOLDER_NAME = 'Score Vault - Exams';

export type GoogleModuleGroup = 'Content' | 'Money' | 'People' | 'Website';
export type GoogleModuleProduct = 'sheet' | 'doc' | 'slides' | 'folder';
export type GoogleModuleSyncMode = 'import' | 'export' | 'both' | 'manual';

export interface GoogleAdminModuleDef {
  key: string;
  label: string;
  fileName: string;
  product: GoogleModuleProduct;
  group: GoogleModuleGroup;
  syncMode: GoogleModuleSyncMode;
  hint: string;
}

/**
 * Consolidated Admin structure: 2 Drive folders + 4 multi-tab Google Sheets (down from 22 separate files).
 * Similar features live together as cleanly named tabs inside the same Sheet.
 * Legacy standalone Sheet links saved in Firestore remain readable as fallbacks.
 */
export const GOOGLE_ADMIN_MODULES: readonly GoogleAdminModuleDef[] = [
  // Content
  { key: 'exams_folder', label: 'Exams Folder', fileName: EXAMS_ROOT_FOLDER_NAME, product: 'folder', group: 'Content', syncMode: 'manual', hint: '1 Sheet + 1 folder per exam (all sections & Free/Sample/Paid)' },
  { key: 'hub_buttons', label: 'Content & Home', fileName: 'Score Vault - Content & Home', product: 'sheet', group: 'Content', syncMode: 'both', hint: 'Home Buttons · Memory Games · Help FAQs' },

  // Money
  { key: 'plans', label: 'Money & Offers', fileName: 'Score Vault - Money & Offers', product: 'sheet', group: 'Money', syncMode: 'both', hint: 'Passes · Coupons · Referrals · UPI QR · Payments' },

  // People & Alerts
  { key: 'students', label: 'Students & Alerts', fileName: 'Score Vault - Students & Alerts', product: 'sheet', group: 'People', syncMode: 'both', hint: 'Students · Locations · Alerts · Comments · Team' },

  // Website & System
  { key: 'settings', label: 'Website & Settings', fileName: 'Score Vault - Website & Settings', product: 'sheet', group: 'Website', syncMode: 'both', hint: 'Settings · Features · Contact · Errors' },
  { key: 'admin_root', label: 'Admin Root Folder', fileName: ADMIN_ROOT_FOLDER_NAME, product: 'folder', group: 'Website', syncMode: 'manual', hint: 'Single Drive folder holding all 4 Sheets' },
];

export const WORKBOOK_TABS_BY_KEY: Record<string, Array<{ moduleKey: string; tabName: string }>> = {
  hub_buttons: [
    { moduleKey: 'hub_buttons', tabName: 'Home Buttons' },
    { moduleKey: 'memory_games', tabName: 'Memory Games' },
    { moduleKey: 'faqs', tabName: 'Help FAQs' },
  ],
  plans: [
    { moduleKey: 'plans', tabName: 'Passes' },
    { moduleKey: 'coupons', tabName: 'Coupons' },
    { moduleKey: 'referrals', tabName: 'Referrals' },
    { moduleKey: 'manual_qr', tabName: 'UPI QR' },
    { moduleKey: 'payments', tabName: 'Payments' },
  ],
  students: [
    { moduleKey: 'students', tabName: 'Students' },
    { moduleKey: 'locations', tabName: 'Locations' },
    { moduleKey: 'notifications', tabName: 'Alerts' },
    { moduleKey: 'comments', tabName: 'Comments' },
    { moduleKey: 'team', tabName: 'Team' },
  ],
  settings: [
    { moduleKey: 'settings', tabName: 'Settings' },
    { moduleKey: 'features', tabName: 'Features' },
    { moduleKey: 'contact', tabName: 'Contact' },
    { moduleKey: 'error_logs', tabName: 'Errors' },
  ],
};

export const MODULE_WORKBOOK_TARGET: Record<string, { workbookKey: string; tabName: string }> =
  Object.entries(WORKBOOK_TABS_BY_KEY).reduce<Record<string, { workbookKey: string; tabName: string }>>(
    (acc, [workbookKey, tabs]) => {
      for (const t of tabs) {
        acc[t.moduleKey] = { workbookKey, tabName: t.tabName };
      }
      return acc;
    },
    {}
  );

export function resolveWorkbookKey(moduleKey: string): string {
  return MODULE_WORKBOOK_TARGET[moduleKey]?.workbookKey || moduleKey;
}

export function resolveModuleSheetTarget(
  modules: Record<string, string>,
  moduleKey: string
): { url: string; tabName?: string } | null {
  const mapped = MODULE_WORKBOOK_TARGET[moduleKey];
  if (mapped && modules[mapped.workbookKey]?.trim()) {
    // Prefer the consolidated workbook when present and distinct, or if no legacy standalone sheet exists
    if (mapped.workbookKey === moduleKey || !modules[moduleKey]?.trim()) {
      return { url: modules[mapped.workbookKey].trim(), tabName: mapped.tabName };
    }
  }
  const legacyUrl = modules[moduleKey]?.trim();
  if (legacyUrl) return { url: legacyUrl };
  if (mapped && modules[mapped.workbookKey]?.trim()) {
    return { url: modules[mapped.workbookKey].trim(), tabName: mapped.tabName };
  }
  return null;
}

export interface GoogleModulesDataContext {
  siteSettings: SiteSettings;
  pricingPlans: PricingPlan[];
  coupons: CouponCode[];
  banners: BroadcastBanner[];
  hubButtons: HubButtonConfig[];
  recallGames: ActiveRecallGame[];
  hierarchyMembers: AdminHierarchyMember[];
  users: UserProfile[];
  payments: ScoreVaultPaymentRecord[];
  donations: DonationRecord[];
  comments: TestComment[];
  errorLogs?: MonitorAlertRecord[];
  actor?: AdminAccessContext;
}

export interface GoogleModulesSyncSummary {
  updatedModules: number;
  exportedModules: number;
  rowsImported: number;
  warnings: string[];
}

export type QuickCreateKind =
  | 'exam'
  | 'pass'
  | 'coupon'
  | 'offer'
  | 'faq'
  | 'button'
  | 'team';

const STRICT_EMAIL_RE = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

export function isValidEmailStrict(raw: string): boolean {
  const email = raw.trim().toLowerCase();
  return email.length >= 6 && email.length <= 120 && STRICT_EMAIL_RE.test(email);
}

export const TEAM_LEVEL_PRESETS: Record<
  0 | 1 | 2 | 3,
  {
    label: string;
    sheetLabel: string;
    defaultRole: string;
    permissions: AdminPermission[];
    defaultDrive: 'none' | 'view' | 'comment' | 'edit';
  }
> = {
  0: {
    label: 'Co-Owner',
    sheetLabel: 'Co-Owner',
    defaultRole: 'Co-Owner',
    permissions: [
      'view_overview',
      'manage_curriculum',
      'manage_questions',
      'manage_calendar',
      'manage_plans',
      'manage_coupons',
      'manage_referrals',
      'manage_users',
      'manage_banners',
      'manage_push',
      'manage_chatbot',
      'manage_appearance',
      'manage_gamification',
      'view_user_locations',
      'drive_sheet_view',
      'drive_sheet_comment',
      'drive_sheet_edit',
      'manage_team',
    ],
    defaultDrive: 'edit',
  },
  1: {
    label: 'Level 3 Admin (Highest)',
    sheetLabel: 'Level 3',
    defaultRole: 'Chief Commander',
    permissions: [
      'view_overview',
      'manage_curriculum',
      'manage_questions',
      'manage_calendar',
      'manage_plans',
      'manage_coupons',
      'manage_banners',
      'manage_users',
      'drive_sheet_view',
      'drive_sheet_comment',
      'drive_sheet_edit',
      'manage_team',
    ],
    defaultDrive: 'edit',
  },
  2: {
    label: 'Level 2 Admin',
    sheetLabel: 'Level 2',
    defaultRole: 'Operations Director',
    permissions: [
      'view_overview',
      'manage_curriculum',
      'manage_questions',
      'manage_calendar',
      'manage_banners',
      'drive_sheet_view',
      'drive_sheet_comment',
    ],
    defaultDrive: 'comment',
  },
  3: {
    label: 'Level 1 Admin (Lowest)',
    sheetLabel: 'Level 1',
    defaultRole: 'Track Moderator',
    permissions: ['view_overview', 'manage_questions', 'drive_sheet_view'],
    defaultDrive: 'view',
  },
};

export function parseTeamTierFromSheet(raw: unknown, fallback: 0 | 1 | 2 | 3 = 3): 0 | 1 | 2 | 3 {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return fallback;
  if (s.includes('co-owner') || s.includes('coowner') || s === 'owner' || s === '0') return 0;
  if (s === '3' || s === 'l3' || s.includes('level 3') || s.includes('highest') || s.includes('senior') || s.includes('commander')) return 1;
  if (s === '2' || s === 'l2' || s.includes('level 2') || s.includes('manager') || s.includes('director')) return 2;
  if (s === '1' || s === 'l1' || s.includes('level 1') || s.includes('lowest') || s.includes('helper') || s.includes('moderator')) return 3;
  return fallback;
}

const TAB_ALIASES: Record<string, string[]> = {
  passes: ['passes', 'plans', 'pricing', 'prices', 'prices & passes'],
  coupons: ['coupons', 'coupon', 'discounts', 'discount codes', 'promo codes', 'promo'],
  referrals: ['referrals', 'referral', 'refer & earn', 'rewards'],
  'upi qr': ['upi qr', 'manual qr', 'qr settings', 'upi qr settings', 'manual payment'],
  payments: ['payments', 'payment ledger', 'orders', 'transactions', 'receipts'],
  students: ['students', 'users', 'learners', 'student directory'],
  locations: ['locations', 'student locations', 'location history', 'cities'],
  alerts: ['alerts', 'notifications', 'banners', 'offers & banners'],
  comments: ['comments', 'feedback', 'reviews'],
  team: ['team', 'admin team', 'admins', 'hierarchy', 'co-owners'],
  settings: ['settings', 'website settings', 'general', 'site settings'],
  features: ['features', 'feature switches', 'toggles', 'features on/off'],
  contact: ['contact', 'social', 'contact & social', 'contact links'],
  errors: ['errors', 'error logs', 'error flags', 'logs'],
  'home buttons': ['home buttons', 'hub buttons', 'navigation buttons'],
  'memory games': ['memory games', 'active recall', 'flashcards'],
  'help faqs': ['help faqs', 'faqs', 'faq'],
};

const AUTH_Q = `authuser=${encodeURIComponent(REQUIRED_WORKSPACE_OWNER_EMAIL)}`;

export function withOwnerAuth(url: string): string {
  const raw = url.trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return '';
  const hashIdx = raw.indexOf('#');
  const hash = hashIdx >= 0 ? raw.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
  // Strip /u/0/ style slot overrides so authuser=scorevault47@gmail.com always wins
  const normalized = withoutHash
    .replace(/^(https:\/\/(?:docs|drive|mail|calendar)\.google\.com\/(?:spreadsheets|document|presentation|forms|drive|mail|calendar))\/u\/\d+\//i, '$1/')
    .replace(/([?&])authuser=[^&]*&?/gi, '$1')
    .replace(/[?&]+$/, '')
    .replace(/\?&/, '?');
  return `${normalized}${normalized.includes('?') ? '&' : '?'}${AUTH_Q}${hash}`;
}

function escapeDriveQ(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function makeSlug(raw: string, prefix: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);
  return clean ? `${prefix}_${clean}` : `${prefix}_${Date.now().toString(36)}`;
}

function isYes(raw: unknown, fallback = true): boolean {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return fallback;
  if (['no', 'n', 'off', 'false', '0', 'hide', 'hidden', 'paused'].includes(s)) return false;
  if (['yes', 'y', 'on', 'true', '1', 'show', 'live', 'active'].includes(s)) return true;
  return fallback;
}

function toNum(raw: unknown, fallback = 0): number {
  const n = Number(String(raw ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

function extractDocId(raw: string): string {
  const m = raw.trim().match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  if (m?.[1]) return m[1];
  return /^[a-zA-Z0-9_-]{16,120}$/.test(raw.trim()) ? raw.trim() : '';
}

function buildDirectFileUrl(product: GoogleModuleProduct, id: string): string {
  if (product === 'sheet') return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`;
  if (product === 'doc') return `https://docs.google.com/document/d/${encodeURIComponent(id)}/edit`;
  if (product === 'slides') return `https://docs.google.com/presentation/d/${encodeURIComponent(id)}/edit`;
  return `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`;
}

export function buildGeminiModulePrompt(_mod: GoogleAdminModuleDef, rawUrl: string): string {
  return withOwnerAuth(rawUrl);
}

function handleGoogleModuleHttpError(status: number, rawMessage: string): never {
  if (status === 401) {
    disconnectGoogleWorkspace();
    throw new WorkspaceAuthExpiredError(
      `Your Google session expired. Please click "Connect Google" with ${REQUIRED_WORKSPACE_OWNER_EMAIL} again.`
    );
  }
  if (status === 403) {
    if (/has not been used in project|is disabled/i.test(rawMessage)) {
      throw new Error(
        `Google Drive or Sheets API is turned off in your Google Cloud project. Open "Cloud APIs", turn on Google Drive API & Google Sheets API, then click Retry.`
      );
    }
    if (/insufficient authentication scopes|insufficient permission/i.test(rawMessage)) {
      markWorkspaceConsentNeeded();
      disconnectGoogleWorkspace(false);
      throw new WorkspaceAuthExpiredError(
        `Missing Google Drive/Sheets permission. Click "Connect Google" with ${REQUIRED_WORKSPACE_OWNER_EMAIL} and keep all permission boxes ticked.`
      );
    }
  }
  if (status === 404) {
    throw new Error(
      'A linked Google file could not be found (it may have been moved or deleted). Click "Create Missing Files" to repair it automatically.'
    );
  }
  throw new Error(rawMessage || `Google request failed (${status}).`);
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function parseRetryAfterMs(headerVal: string | null, attempt: number): number {
  if (headerVal) {
    const secs = Number(headerVal.trim());
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(18000, Math.max(1500, Math.round(secs * 1000)));
    }
    const dateMs = Date.parse(headerVal);
    if (Number.isFinite(dateMs)) {
      const diff = dateMs - Date.now();
      if (diff > 0) return Math.min(18000, Math.max(1500, diff));
    }
  }
  const schedule = [2200, 5000, 10000];
  return schedule[Math.min(attempt, schedule.length - 1)];
}

function isQuotaOrTransientStatus(status: number, rawMessage: string): boolean {
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return /quota exceeded|rate limit|read requests per minute|backend error|temporarily unavailable/i.test(rawMessage);
}

async function wsJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  assertWorkspaceOwnerSession();
  const token = getWorkspaceAccessToken();
  if (!token) throw new WorkspaceAuthExpiredError();
  const maxRetries = 3;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers || {}),
        },
      });
      if (!res.ok) {
        let msg = `Google request failed (${res.status}).`;
        try {
          const body = await res.json();
          if (body?.error?.message) msg = String(body.error.message);
        } catch {
          // keep fallback
        }
        if (attempt < maxRetries && isQuotaOrTransientStatus(res.status, msg)) {
          const delay = parseRetryAfterMs(res.headers.get('Retry-After'), attempt);
          window.clearTimeout(timer);
          await sleepMs(delay);
          continue;
        }
        if (res.status === 429 || /quota exceeded|read requests per minute/i.test(msg)) {
          throw new Error('Google Sheets read limit hit temporarily. Please wait 30 seconds and click Sync again.');
        }
        handleGoogleModuleHttpError(res.status, msg);
      }
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (attempt < maxRetries) {
          window.clearTimeout(timer);
          await sleepMs(1500);
          continue;
        }
        throw new Error('Google Drive/Sheets took too long to respond. Check your internet and try again.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw new Error('Google request failed after retries.');
}

async function wsText(url: string): Promise<string> {
  assertWorkspaceOwnerSession();
  const token = getWorkspaceAccessToken();
  if (!token) throw new WorkspaceAuthExpiredError();
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        let msg = `Could not read Google Doc (${res.status}).`;
        try {
          const body = await res.json();
          if (body?.error?.message) msg = String(body.error.message);
        } catch {
          // keep fallback
        }
        if (attempt < maxRetries && isQuotaOrTransientStatus(res.status, msg)) {
          const delay = parseRetryAfterMs(res.headers.get('Retry-After'), attempt);
          window.clearTimeout(timer);
          await sleepMs(delay);
          continue;
        }
        handleGoogleModuleHttpError(res.status, msg);
      }
      return await res.text();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('Reading the Google Doc timed out. Check your internet and try again.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw new Error('Could not read Google Doc after retries.');
}

async function findDriveItem(name: string, mimeType: string, parentId?: string): Promise<string | null> {
  const runSearch = async (restrictParent: boolean): Promise<string | null> => {
    const parts = [`name='${escapeDriveQ(name)}'`, `mimeType='${mimeType}'`, 'trashed=false'];
    if (restrictParent && parentId) parts.push(`'${escapeDriveQ(parentId)}' in parents`);
    const q = new URLSearchParams({
      q: parts.join(' and '),
      fields: 'files(id,name,parents)',
      pageSize: '3',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    try {
      const res = await wsJson<{ files?: Array<{ id: string; parents?: string[] }> }>(`https://www.googleapis.com/drive/v3/files?${q.toString()}`);
      const hit = res.files?.[0];
      if (!hit?.id) return null;
      // If found globally outside the target folder, move it neatly inside instead of creating a duplicate
      if (!restrictParent && parentId && !hit.parents?.includes(parentId)) {
        await wsJson(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(hit.id)}?addParents=${encodeURIComponent(parentId)}&fields=id`,
          { method: 'PATCH' }
        ).catch(() => null);
      }
      return hit.id;
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|permission|unauthenticated|forbidden/i.test(msg)) throw err;
      return null;
    }
  };
  const inParent = await runSearch(true);
  if (inParent) return inParent;
  if (parentId) return runSearch(false);
  return null;
}

async function findOrCreateFolder(name: string, parentId?: string): Promise<string> {
  const mime = 'application/vnd.google-apps.folder';
  const existing = await findDriveItem(name, mime, parentId);
  if (existing) return existing;
  const created = await wsJson<{ id: string }>('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    body: JSON.stringify({
      name,
      mimeType: mime,
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  await ensureCoOwnerEditorAccess(created.id);
  return created.id;
}

async function createStyledSheet(params: {
  title: string;
  parentFolderId: string;
  rows: string[][];
  tabs?: Array<{ title: string; rows: string[][] }>;
}): Promise<{ id: string; url: string }> {
  const effectiveTabs =
    params.tabs && params.tabs.length > 0
      ? params.tabs
      : [{ title: 'Data', rows: params.rows }];

  const created = await wsJson<{
    spreadsheetId: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: params.title, locale: 'en_US', timeZone: 'Asia/Kolkata' },
      sheets: effectiveTabs.map((t) => ({
        properties: {
          title: t.title,
          gridProperties: {
            frozenRowCount: 1,
            columnCount: Math.max(4, (t.rows[0]?.length || 4) + 1),
            rowCount: Math.max(100, t.rows.length + 50),
          },
        },
      })),
    }),
  });
  const id = created.spreadsheetId;

  // Move neatly into Score Vault - Admin folder
  try {
    await wsJson(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?addParents=${encodeURIComponent(params.parentFolderId)}&removeParents=root&fields=id`,
      { method: 'PATCH' }
    );
  } catch {
    // Non-fatal
  }

  // Write initial rows for every tab
  const valueData = effectiveTabs
    .filter((t) => t.rows.length > 0)
    .map((t) => ({
      range: `'${t.title.replace(/'/g, "''")}'!A1`,
      values: t.rows,
    }));
  if (valueData.length > 0) {
    await wsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: valueData,
        }),
      }
    );
  }

  // Bold royal-blue header row on every tab
  try {
    const requests = effectiveTabs.map((t, idx) => {
      const matchedSheet =
        created.sheets?.find((s) => s.properties?.title === t.title) || created.sheets?.[idx];
      const sheetId = matchedSheet?.properties?.sheetId ?? 0;
      return {
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: 0,
            endRowIndex: 1,
            startColumnIndex: 0,
            endColumnIndex: Math.max(1, t.rows[0]?.length || 3),
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.118, green: 0.227, blue: 0.541 },
              textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat)',
        },
      };
    });
    if (requests.length > 0) {
      await wsJson(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({ requests }),
      });
    }
  } catch {
    // Cosmetic only
  }

  await ensureCoOwnerEditorAccess(id);
  return { id, url: buildDirectFileUrl('sheet', id) };
}

async function createDocInFolder(params: {
  title: string;
  parentFolderId: string;
  html: string;
}): Promise<{ id: string; url: string }> {
  assertWorkspaceOwnerSession();
  const token = getWorkspaceAccessToken();
  if (!token) throw new WorkspaceAuthExpiredError();

  const boundary = `sv_mod_doc_${Date.now()}`;
  const metadata = JSON.stringify({
    name: params.title,
    mimeType: 'application/vnd.google-apps.document',
    parents: [params.parentFolderId],
  });
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    '',
    params.html,
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      }
    );
    if (!res.ok) {
      let msg = `Could not create Doc "${params.title}" (${res.status}).`;
      try {
        const errBody = await res.json();
        if (errBody?.error?.message) msg = String(errBody.error.message);
      } catch {
        // keep fallback
      }
      handleGoogleModuleHttpError(res.status, msg);
    }
    const data = (await res.json()) as { id: string };
    await ensureCoOwnerEditorAccess(data.id);
    return { id: data.id, url: buildDirectFileUrl('doc', data.id) };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Creating Doc "${params.title}" timed out. Check your internet and retry.`);
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

const SHEET_META_TTL_MS = 5 * 60 * 1000;
const sheetTabTitleCache = new Map<string, { title: string; ts: number }>();

async function resolveFirstSheetTab(id: string): Promise<string> {
  const cached = sheetTabTitleCache.get(id);
  if (cached && Date.now() - cached.ts < SHEET_META_TTL_MS) return cached.title;
  try {
    const meta = await wsJson<{ sheets?: Array<{ properties?: { title?: string } }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets.properties.title`
    );
    const titles = (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean);
    const title = titles[0] || 'Data';
    sheetTabTitleCache.set(id, { title, ts: Date.now() });
    if (titles.length > 0) {
      sheetTabsListCache.set(id, { titles, ts: Date.now() });
    }
    return title;
  } catch {
    return 'Data';
  }
}

async function ensureNamedTab(id: string, tabName: string): Promise<string> {
  try {
    const cached = sheetTabsListCache.get(id);
    const titles =
      cached && Date.now() - cached.ts < SHEET_META_TTL_MS
        ? cached.titles
        : await listSheetTabs(id);
    const exact = titles.find((t) => t.toLowerCase() === tabName.toLowerCase());
    if (exact) return exact;
    await wsJson(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: { title: tabName, gridProperties: { frozenRowCount: 1, rowCount: 200, columnCount: 16 } },
            },
          },
        ],
      }),
    });
    sheetTabsListCache.set(id, { titles: [...titles, tabName], ts: Date.now() });
    return tabName;
  } catch {
    return resolveFirstSheetTab(id);
  }
}

async function writeSheetRows(sheetUrlOrId: string, rows: string[][], preferredTab?: string): Promise<void> {
  const id = extractDriveOrSheetId(sheetUrlOrId);
  if (!id || rows.length === 0) return;
  const tab = preferredTab ? await ensureNamedTab(id, preferredTab) : await resolveFirstSheetTab(id);
  await wsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${tab}'!A1`)}?valueInputOption=RAW`,
    { method: 'PUT', body: JSON.stringify({ values: rows }) }
  );
  // Clear only trailing stale rows sequentially to stay gentle on quota
  await wsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${tab}'!A${rows.length + 1}:Z`)}:clear`,
    { method: 'POST', body: JSON.stringify({}) }
  ).catch(() => {});
}

async function batchWriteWorkbookTabs(
  sheetUrlOrId: string,
  entries: Array<{ tabName?: string; rows: string[][] }>
): Promise<number> {
  const id = extractDriveOrSheetId(sheetUrlOrId);
  if (!id || entries.length === 0) return 0;
  // Ensure tab metadata is loaded once
  const existingTitles = await listSheetTabs(id);
  const resolved: Array<{ tab: string; rows: string[][] }> = [];
  for (const entry of entries) {
    if (!entry.rows.length) continue;
    const tab = entry.tabName
      ? existingTitles.find((t) => t.toLowerCase() === entry.tabName!.toLowerCase()) ||
        (await ensureNamedTab(id, entry.tabName))
      : existingTitles[0] || (await resolveFirstSheetTab(id));
    resolved.push({ tab, rows: entry.rows });
  }
  if (resolved.length === 0) return 0;
  await wsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: resolved.map((r) => ({
          range: `'${r.tab.replace(/'/g, "''")}'!A1`,
          values: r.rows,
        })),
      }),
    }
  );
  // Clear trailing stale rows in one single batchClear call
  await wsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values:batchClear`,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: resolved.map((r) => `'${r.tab.replace(/'/g, "''")}'!A${r.rows.length + 1}:Z`),
      }),
    }
  ).catch(() => {});
  return resolved.length;
}

const sheetTabsListCache = new Map<string, { titles: string[]; ts: number }>();

async function listSheetTabs(id: string): Promise<string[]> {
  const cached = sheetTabsListCache.get(id);
  if (cached && Date.now() - cached.ts < SHEET_META_TTL_MS) return cached.titles;
  try {
    const meta = await wsJson<{ sheets?: Array<{ properties?: { title?: string } }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets.properties.title`
    );
    const titles = (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean);
    sheetTabsListCache.set(id, { titles, ts: Date.now() });
    if (titles[0]) sheetTabTitleCache.set(id, { title: titles[0], ts: Date.now() });
    return titles;
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    const msg = err instanceof Error ? err.message : '';
    if (/401|403|permission|unauthenticated|forbidden/i.test(msg)) throw err;
    return [];
  }
}

function matchTabFromTitles(titles: string[], preferredTab: string): string | null {
  if (titles.length === 0) return null;
  const targetLow = preferredTab.trim().toLowerCase();
  const exact = titles.find((t) => t.trim().toLowerCase() === targetLow);
  if (exact) return exact;
  const aliases = TAB_ALIASES[targetLow] || [targetLow];
  const exactAlias = titles.find((t) => aliases.includes(t.trim().toLowerCase()));
  if (exactAlias) return exactAlias;
  const fuzzyAlias = titles.find((t) => {
    const tl = t.trim().toLowerCase();
    return aliases.some((a) => a.length >= 4 && tl.includes(a));
  });
  if (fuzzyAlias) return fuzzyAlias;
  if (titles.length === 1) return titles[0];
  return null;
}

async function resolveMatchingSheetTab(id: string, preferredTab: string): Promise<string | null> {
  const titles = await listSheetTabs(id);
  return matchTabFromTitles(titles, preferredTab);
}

/**
 * Reads ALL requested tabs of a single Google Spreadsheet in ONE values:batchGet API call.
 * Cuts Google Sheets read quota consumption by ~85%.
 */
async function batchReadWorkbookTabs(
  sheetUrlOrId: string,
  desiredTabs: Array<string | undefined>
): Promise<{ rowsByKey: Map<string, string[][]>; missingTabs: Set<string> }> {
  const id = extractDriveOrSheetId(sheetUrlOrId);
  const rowsByKey = new Map<string, string[][]>();
  const missingTabs = new Set<string>();
  if (!id || desiredTabs.length === 0) return { rowsByKey, missingTabs };

  // Fast path for legacy standalone single-tab sheets: 1 single values/A:Z call (no metadata read needed!)
  const allUnnamed = desiredTabs.every((t) => !t);
  if (allUnnamed) {
    const res = await wsJson<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/A:Z?valueRenderOption=FORMATTED_VALUE`
    );
    rowsByKey.set('__first__', Array.isArray(res.values) ? res.values : []);
    return { rowsByKey, missingTabs };
  }

  const titles = await listSheetTabs(id);
  const rangeEntries: Array<{ key: string; range: string; actualTab: string }> = [];
  const seenRanges = new Set<string>();

  for (const desired of desiredTabs) {
    const key = desired ? desired.trim().toLowerCase() : '__first__';
    if (rowsByKey.has(key)) continue;
    const actualTab = desired ? matchTabFromTitles(titles, desired) : titles[0] || null;
    if (!actualTab) {
      missingTabs.add(key);
      continue;
    }
    const range = `'${actualTab.replace(/'/g, "''")}'!A:Z`;
    rangeEntries.push({ key, range, actualTab });
    seenRanges.add(range);
  }

  const uniqueRanges = Array.from(seenRanges);
  if (uniqueRanges.length === 0) return { rowsByKey, missingTabs };

  const params = new URLSearchParams({ valueRenderOption: 'FORMATTED_VALUE' });
  for (const r of uniqueRanges) params.append('ranges', r);

  const res = await wsJson<{ valueRanges?: Array<{ range?: string; values?: string[][] }> }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values:batchGet?${params.toString()}`
  );
  const vrList = Array.isArray(res.valueRanges) ? res.valueRanges : [];
  const byRangeIdx = new Map<string, string[][]>();
  for (let i = 0; i < uniqueRanges.length; i += 1) {
    const vr = vrList[i];
    byRangeIdx.set(uniqueRanges[i], Array.isArray(vr?.values) ? vr.values : []);
  }
  for (const entry of rangeEntries) {
    rowsByKey.set(entry.key, byRangeIdx.get(entry.range) || []);
  }
  return { rowsByKey, missingTabs };
}

async function readSheetRows(sheetUrlOrId: string, preferredTab?: string): Promise<string[][]> {
  const id = extractDriveOrSheetId(sheetUrlOrId);
  if (!id) return [];
  const valOpts = 'valueRenderOption=FORMATTED_VALUE';
  if (preferredTab) {
    const cached = sheetTabsListCache.get(id);
    const cachedTabs = cached && Date.now() - cached.ts < SHEET_META_TTL_MS ? cached.titles : undefined;
    const effectiveTab = cachedTabs
      ? matchTabFromTitles(cachedTabs, preferredTab)
      : preferredTab;
    if (!effectiveTab) {
      throw new Error(`Tab "${preferredTab}" not found in this Google Sheet.`);
    }
    try {
      const res = await wsJson<{ values?: string[][] }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${effectiveTab}'!A:Z`)}?${valOpts}`
      );
      return Array.isArray(res.values) ? res.values : [];
    } catch (err) {
      // Never swallow auth/permission errors — surface immediately
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|permission|unauthenticated|forbidden|read limit/i.test(msg)) throw err;
      // Fallback: inspect actual sheet tabs for renamed or alias tabs (e.g. Plans vs Passes, Sheet1)
      sheetTabsListCache.delete(id);
      const resolvedTab = await resolveMatchingSheetTab(id, preferredTab);
      if (!resolvedTab) {
        throw new Error(`Tab "${preferredTab}" not found in this Google Sheet.`);
      }
      if (resolvedTab.toLowerCase() === effectiveTab.toLowerCase()) {
        return [];
      }
      const retry = await wsJson<{ values?: string[][] }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${resolvedTab}'!A:Z`)}?${valOpts}`
      );
      return Array.isArray(retry.values) ? retry.values : [];
    }
  }
  const tab = await resolveFirstSheetTab(id);
  try {
    const res = await wsJson<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${tab}'!A:Z`)}?${valOpts}`
    );
    return Array.isArray(res.values) ? res.values : [];
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    // If cached tab title was renamed by the user, invalidate once and retry
    if (sheetTabTitleCache.has(id)) {
      sheetTabTitleCache.delete(id);
      const freshTab = await resolveFirstSheetTab(id);
      if (freshTab !== tab) {
        const res = await wsJson<{ values?: string[][] }>(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${freshTab}'!A:Z`)}?${valOpts}`
        );
        return Array.isArray(res.values) ? res.values : [];
      }
    }
    throw err;
  }
}

async function appendSheetRow(sheetUrlOrId: string, row: string[], preferredTab?: string): Promise<void> {
  const id = extractDriveOrSheetId(sheetUrlOrId);
  if (!id) throw new Error('Sheet file link is missing. Click Create Missing first.');
  const tab = preferredTab ? await ensureNamedTab(id, preferredTab) : await resolveFirstSheetTab(id);
  await wsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${tab}'!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    { method: 'POST', body: JSON.stringify({ values: [row] }) }
  );
}

function buildRowsForModule(key: string, ctx: GoogleModulesDataContext): string[][] {
  const s = ctx.siteSettings;
  switch (key) {
    case 'memory_games':
      return [
        ['Title', 'Exam', 'Subject', 'Type', 'Minutes', 'On/Off'],
        ...(ctx.recallGames.length > 0
          ? ctx.recallGames.map((g) => [g.title, g.examTitle, g.subject, g.gameType, String(g.estimatedMinutes || 5), g.isPublished ? 'On' : 'Off'])
          : [['Sample Flashcards', 'SQL', 'Queries', 'flashcards', '5', 'Off']]),
      ];
    case 'free_mocks':
      return [
        ['Setting', 'Value', 'Simple Hint'],
        ['Free Sample Test', s.freeSampleEnabled !== false ? 'On' : 'Off', 'Always-free sample test on home page'],
      ];
    case 'hub_buttons':
      return [
        ['Title', 'Subtitle', 'Badge', 'Target', 'Order', 'On/Off'],
        ...(ctx.hubButtons.length > 0
          ? ctx.hubButtons.map((b) => [b.title, b.subtitle || '', b.badgeText || '', b.targetType, String(b.sortOrder ?? 1), b.isPublished ? 'On' : 'Off'])
          : [['Mock Tests', 'Practice all exams', '', 'test_series', '1', 'On']]),
      ];
    case 'plans':
      return [
        ['Name', 'Price (Rs)', 'Days', 'Short Note', 'Exam Group', 'On/Off'],
        ...(ctx.pricingPlans.length > 0
          ? ctx.pricingPlans.map((p) => [
              p.title,
              String(p.priceINR),
              String(p.validityDays),
              p.description || `${p.title} pass`,
              p.accessScope?.isAllAccess ? 'All Exams' : (p.accessScope?.allowedCategories || []).join(', ') || 'All Exams',
              p.isActive ? 'On' : 'Off',
            ])
          : [['All Exams Pass', '199', '90', 'Full access to all mock tests', 'All Exams', 'Off']]),
      ];
    case 'coupons':
      return [
        ['Code', 'Type (Percent or Flat)', 'Amount', 'Min Bill (Rs)', 'Max Uses', 'Expiry Date', 'Note', 'On/Off'],
        ...(ctx.coupons.length > 0
          ? ctx.coupons.map((c) => [
              c.code,
              c.discountType === 'flat' ? 'Flat' : 'Percent',
              String(c.discountValue),
              String(c.minOrderInr || 0),
              String(c.usageLimit || 0),
              c.expiresAt?.toDate ? c.expiresAt.toDate().toISOString().slice(0, 10) : '',
              c.description || '',
              c.isActive ? 'On' : 'Off',
            ])
          : [['SAVE20', 'Percent', '20', '99', '100', '2027-12-31', 'Example 20% off coupon', 'Off']]),
      ];
    case 'referrals':
      return [
        ['Setting', 'Value', 'Simple Hint'],
        ['Refer & Earn', s.referralEnabled ? 'On' : 'Off', 'Turn referral program On or Off'],
        ['Your Reward (Rs)', String(s.referralReferrerRewardInr ?? 0), 'Rupees earned by referrer'],
        ['Friend Reward (Rs)', String(s.referralFriendRewardInr ?? 0), 'Rupees given to new friend'],
        ['Points per Referral', String(s.referralRewardPoints ?? 0), 'Bonus XP per referral'],
        ['Points per Test', String(s.pointsPerTestCompletion ?? 20), 'XP after completing a test'],
        ['Pass Bonus Points', String(s.pointsPassBonus ?? 30), 'Bonus XP when clearing cutoff'],
        ['Points per Correct', String(s.pointsPerCorrectAnswer ?? 2), 'XP per right answer'],
        ['Min Pass Percent', String(s.minPassPercentage ?? 50), 'Cutoff % for pass bonus'],
        ['Convert Points to Cash', s.pointsToCashEnabled ? 'On' : 'Off', 'Let XP discount passes'],
      ];
    case 'payments':
      return [
        ['Date', 'Student Email', 'Item', 'Amount (Rs)', 'Type', 'Status', 'Payment ID'],
        ...ctx.payments.slice(0, 300).map((p) => {
          const ms =
            typeof p.createdAt === 'number'
              ? p.createdAt
              : p.createdAt && typeof (p.createdAt as { toMillis?: () => number }).toMillis === 'function'
              ? (p.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          return [
            ms > 0 ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '',
            p.userEmail || '',
            p.planTitle || p.title || '',
            String(p.amountINR || 0),
            p.paymentType || 'pass',
            p.status || '',
            p.paymentId || '',
          ];
        }),
        ...ctx.donations.slice(0, 50).map((d) => [
          d.createdAt?.toDate ? d.createdAt.toDate().toISOString().slice(0, 16).replace('T', ' ') : '',
          d.donorEmail || '',
          `Donation: ${d.message || 'Support'}`.slice(0, 80),
          String(d.amountInr || 0),
          'donation',
          'captured',
          d.receiptId || d.id,
        ]),
      ];
    case 'manual_qr':
      return [
        ['Setting', 'Value', 'Simple Hint'],
        ['Manual QR Payments', s.manualQrModeEnabled ? 'On' : 'Off', 'Show UPI QR checkout option'],
        ['Razorpay Payments', s.razorpayEnabled !== false ? 'On' : 'Off', 'Online card/UPI checkout'],
        ['QR Payee Name', s.manualQrPayeeName || '', 'Name shown above UPI QR'],
        ['QR UPI ID', s.manualQrUpiId || '', 'Your UPI ID (e.g. name@upi)'],
      ];
    case 'notifications':
      return [
        ['Where to Show', 'Title', 'Message', 'Button Text', 'Coupon Code', 'On/Off'],
        ...(ctx.banners.length > 0
          ? ctx.banners.map((b) => [
              b.slot === 'welcome_ad'
                ? 'Popup'
                : b.slot === 'floating_offer'
                ? 'Corner Card'
                : b.slot === 'urgent_alert'
                ? 'Alert'
                : b.slot === 'promo_spotlight'
                ? 'Spotlight'
                : 'Top Bar',
              b.title,
              b.message,
              b.ctaLabel || 'View Passes',
              b.highlightCode || '',
              b.isActive ? 'On' : 'Off',
            ])
          : [['Top Bar', 'Welcome Offer', 'Use SAVE20 for 20% off any pass.', 'View Passes', 'SAVE20', 'Off']]),
      ];
    case 'faqs':
      return [
        ['Question', 'Answer', 'On/Off'],
        ...((s.chatbotFaqs && s.chatbotFaqs.length > 0)
          ? s.chatbotFaqs.map((f) => [f.question, f.answer, f.isActive ? 'On' : 'Off'])
          : [['How do I start a free test?', 'Sign in and click any Free Test inside your exam.', 'On']]),
      ];
    case 'students':
      return [
        ['Name', 'Email', 'Active Pass', 'Points', 'Streak Days', 'City', 'State'],
        ...ctx.users.slice(0, 400).map((u) => [
          u.displayName || '',
          u.email || '',
          u.activePassName || 'Free',
          String(u.xp || 0),
          String(u.currentStreakDays || 0),
          u.city || '',
          u.state || '',
        ]),
      ];
    case 'locations': {
      const counts = new Map<string, { city: string; state: string; count: number }>();
      for (const u of ctx.users) {
        const state = (u.state || 'Unknown').trim() || 'Unknown';
        const city = (u.city || 'Not set').trim() || 'Not set';
        const k = `${state}__${city}`;
        const prev = counts.get(k);
        if (prev) prev.count += 1;
        else counts.set(k, { city, state, count: 1 });
      }
      const sorted = Array.from(counts.values()).sort((a, b) => b.count - a.count);
      return [
        ['State', 'City', 'Students'],
        ...sorted.slice(0, 300).map((row) => [row.state, row.city, String(row.count)]),
      ];
    }
    case 'comments':
      return [
        ['Student', 'Test / Area', 'Comment', 'Category', 'Rating', 'Pinned'],
        ...ctx.comments.slice(0, 300).map((c) => [
          c.authorName || '',
          c.scopeTitle || c.scopeType,
          (c.body || '').replace(/\s+/g, ' ').slice(0, 300),
          c.category || '',
          c.rating ? String(c.rating) : '',
          c.isPinned ? 'Yes' : 'No',
        ]),
      ];
    case 'team':
      return [
        ['Email', 'Name', 'Role', 'Tier (Co-Owner / 3 / 2 / 1)', 'Drive Access', 'On/Off'],
        ...(ctx.hierarchyMembers.length > 0
          ? ctx.hierarchyMembers.map((m) => {
              const lv = (m.level <= 0 ? 0 : m.level === 1 ? 1 : m.level === 2 ? 2 : 3) as 0 | 1 | 2 | 3;
              return [
                m.email,
                m.displayName,
                m.roleTitle,
                TEAM_LEVEL_PRESETS[lv].sheetLabel,
                m.driveAccessLevel || 'view',
                m.isActive ? 'On' : 'Off',
              ];
            })
          : [['helper@example.com', 'Example Helper', 'Track Moderator', 'Level 1', 'view', 'Off']]),
      ];
    case 'features':
      return [
        ['Feature', 'On/Off', 'Simple Hint'],
        ['Daily Quiz', s.dailyQuizEnabled !== false ? 'On' : 'Off', 'Daily quiz card on home page'],
        ['Test Calendar', s.calendarEnabled !== false ? 'On' : 'Off', 'Upcoming test dates calendar'],
        ['Leaderboard', s.leaderboardEnabled !== false ? 'On' : 'Off', 'Student rank table'],
        ['Paid Passes Page', s.passesEnabled !== false ? 'On' : 'Off', 'Shows pass plans & checkout'],
        ['Doubt Solver', s.doubtSolverEnabled !== false ? 'On' : 'Off', 'Question help section'],
        ['Help Bot', s.chatbotEnabled !== false ? 'On' : 'Off', 'Quick FAQ chat button'],
        ['Mistake Vault', s.mistakeVaultEnabled !== false ? 'On' : 'Off', 'Saved wrong questions notebook'],
        ['Friends', s.friendsEnabled !== false ? 'On' : 'Off', 'Compare progress with friends'],
        ['Memory Games', s.activeRecallEnabled !== false ? 'On' : 'Off', 'Flashcards & active recall'],
        ['Daily Sprint', s.dailySprintEnabled !== false ? 'On' : 'Off', 'Fast practice sprint mode'],
        ['Focus Room', s.focusVaultEnabled !== false ? 'On' : 'Off', 'Study timer room'],
        ['Donations', s.donationsEnabled !== false ? 'On' : 'Off', 'Optional support button'],
        ['FAQ Helper', s.faqDrawerEnabled !== false ? 'On' : 'Off', 'Common questions drawer'],
        ['Ask Question Box', s.queryWidgetEnabled !== false ? 'On' : 'Off', 'Student support message box'],
        ['Notifications Bell', s.notificationsEnabled !== false ? 'On' : 'Off', 'Top bar alerts bell'],
        ['Feedback Button', s.showSidebarFeedbackButton !== false ? 'On' : 'Off', 'Sidebar feedback link'],
        ['Points & Levels', s.gamificationEnabled !== false ? 'On' : 'Off', 'XP track & levels'],
        ['Convert Points to Cash', s.pointsToCashEnabled ? 'On' : 'Off', 'Let points discount passes'],
        ['Free Sample Test', s.freeSampleEnabled !== false ? 'On' : 'Off', 'Always-free sample mock'],
        ['Razorpay Payments', s.razorpayEnabled !== false ? 'On' : 'Off', 'Online card/UPI checkout'],
        ['Manual QR Payments', s.manualQrModeEnabled ? 'On' : 'Off', 'Scan UPI QR + enter UTR'],
        ['Maintenance Mode', s.maintenanceMode ? 'On' : 'Off', 'On hides site temporarily'],
      ];
    case 'settings':
      return [
        ['Setting', 'Value', 'Simple Hint'],
        ['Website Name', s.siteTitle || 'Score Vault', 'Shown in header and titles'],
        ['Home Headline', s.heroHeadline || '', 'Big title on homepage'],
        ['Home Subtitle', s.heroSubtitle || '', 'Short text under headline'],
        ['Home Button Text', s.heroCtaLabel || '', 'Main button label'],
        ['Footer Note', s.footerDisclaimer || '', 'Small disclaimer at bottom'],
        ['Top Message', s.announcementText || '', 'Short notice bar at top'],
        ['Show Top Message', s.showAnnouncement ? 'Yes' : 'No', 'Type Yes or No'],
        ['Business Name', s.businessBrandName || '', 'Legal name on receipts'],
        ['Owner Name', s.businessProprietor || '', 'Proprietor name'],
        ['Business Address', s.businessAddress || '', 'Address on legal page'],
        ['Points per Unit', String(Math.max(1, Number(s.pointsPerCashUnit) || 10)), 'Points needed for cash unit'],
        ['Rupees per Unit', String(Math.max(1, Number(s.rupeesPerCashUnit) || 1)), '₹ value per points unit'],
      ];
    case 'contact':
      return [
        ['Setting', 'Value', 'Simple Hint'],
        ['Support Email', s.supportEmail || REQUIRED_WORKSPACE_OWNER_EMAIL, 'Shown on Help & Contact'],
        ['Support Phone', s.supportPhone || '', 'Optional phone number'],
        ['Support Hours', s.supportHours || '9 AM – 8 PM', 'Reply hours'],
        ['Website Link', s.publicWebsiteUrl || '', 'Full https:// link'],
        ['WhatsApp Link', s.socialWhatsappUrl || '', 'Full https:// link'],
        ['Telegram Link', s.socialTelegramUrl || '', 'Full https:// link'],
        ['YouTube Link', s.socialYouTubeUrl || '', 'Full https:// link'],
        ['Instagram Link', s.socialInstagramUrl || '', 'Full https:// link'],
        ['Facebook Link', s.socialFacebookUrl || '', 'Full https:// link'],
        ['Twitter Link', s.socialTwitterUrl || '', 'Full https:// link'],
        ['LinkedIn Link', s.socialLinkedInUrl || '', 'Full https:// link'],
      ];
    case 'error_logs': {
      const logs = ctx.errorLogs || [];
      return [
        [
          'Date (IST)',
          'Time (IST)',
          'User',
          'Email',
          'Role',
          'Severity',
          'Type',
          'Exam / Test',
          'Error',
          'Likely Reason',
          'Count',
          'Status',
          'Device',
          'Route',
        ],
        ...(logs.length > 0
          ? logs.slice(0, 500).map((a) => {
              const lastRaw = String(a.lastSeenIST || '');
              const datePart = a.dateIST || lastRaw.slice(0, 10) || '';
              const timePart = lastRaw.replace(datePart, '').trim() || lastRaw;
              const userLabel =
                a.actor?.username
                  ? `@${a.actor.username}`
                  : a.actor?.displayName || a.actor?.email || a.actor?.role || a.role || 'Guest';
              const affected = [
                a.affected?.exam || '',
                a.affected?.testId || '',
                a.affected?.questionNumber ? `Q${a.affected.questionNumber}` : '',
                a.affected?.tabName || '',
                a.affected?.rowNumber ? `Row ${a.affected.rowNumber}` : '',
              ]
                .filter(Boolean)
                .join(' · ');
              return [
                datePart,
                timePart,
                userLabel,
                a.actor?.email || '',
                a.actor?.role || a.role || 'Guest',
                a.severity || 'INFO',
                a.category || 'Frontend',
                affected || 'General',
                String(a.summary || a.errorCode || '').replace(/\s+/g, ' ').slice(0, 280),
                String(a.likelyReason || '').replace(/\s+/g, ' ').slice(0, 200),
                String(a.occurrenceCount || 1),
                String(a.status || 'open').toUpperCase(),
                a.context?.deviceLabel || '',
                a.context?.url || '',
              ];
            })
          : []),
      ];
    }
    default:
      return [['Name', 'Value']];
  }
}

function buildPoliciesDocHtml(s: SiteSettings): string {
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;line-height:1.55;color:#1e293b;">
  <h1 style="color:#1e3a8a;">${esc(s.siteTitle || 'Score Vault')} — Terms, Privacy &amp; Refund</h1>
  <p>Edit the text under each green heading. Keep the heading names exact so syncing updates the website.</p>
  <h2 style="color:#059669;">TERMS</h2>
  <p>${esc(s.policyTermsNote || 'Use Score Vault for personal exam preparation only. Do not share accounts or copy paid questions.')}</p>
  <h2 style="color:#059669;">PRIVACY</h2>
  <p>${esc(s.policyPrivacyNote || 'We only store your name, email, test scores, and pass status to run your account and send important updates.')}</p>
  <h2 style="color:#059669;">REFUND</h2>
  <p>${esc(s.policyRefundNote || 'Digital exam passes activate instantly. For duplicate or accidental payments, message support within 48 hours.')}</p>
</body></html>`;
}

function buildHandbookDocHtml(s: SiteSettings): string {
  const brand = (s.siteTitle || 'Score Vault').replace(/</g, '&lt;');
  const items = GOOGLE_ADMIN_MODULES.map(
    (m) => `<li><b>${m.fileName}:</b> ${m.hint}</li>`
  ).join('');
  return `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;line-height:1.55;color:#1e293b;">
  <h1 style="color:#1e3a8a;">${brand} — Admin Handbook</h1>
  <p><b>One Rule:</b> Analyze inside Score Vault → Edit everything inside Google files → Click <b>Sync</b>.</p>
  <h2 style="color:#1e3a8a;">Daily Flow</h2>
  <ol>
    <li>Open the Admin screen → check Revenue, Students, Attempts &amp; Feedback graphs.</li>
    <li>Need to change something? Open its Google Sheet or Doc → edit rows → save.</li>
    <li>Click <b>Sync</b> once → website updates automatically.</li>
  </ol>
  <h2 style="color:#1e3a8a;">Every Separate File Inside Score Vault - Admin</h2>
  <ul>${items}</ul>
</body></html>`;
}

/**
 * Creates ALL 20 separate neatly named Google files inside "Score Vault - Admin/"
 * (reusing any already-created file so there are never duplicates).
 */
export async function provisionAllGoogleModules(params: {
  existingModules?: Record<string, string>;
  ctx: GoogleModulesDataContext;
  onProgress?: (done: number, total: number, currentLabel: string) => void;
  onModuleReady?: (key: string, url: string, partialMap: Record<string, string>) => Promise<void> | void;
  onModuleError?: (label: string, message: string) => void;
}): Promise<Record<string, string>> {
  assertWorkspaceOwnerSession();
  const nextMap: Record<string, string> = { ...(params.existingModules || {}) };
  const adminRootId = await findOrCreateFolder(ADMIN_ROOT_FOLDER_NAME);

  const total = GOOGLE_ADMIN_MODULES.length;
  let done = 0;

  for (const mod of GOOGLE_ADMIN_MODULES) {
    params.onProgress?.(done, total, mod.label);
    const existingUrl = nextMap[mod.key]?.trim() || '';
    if (existingUrl) {
      done += 1;
      continue;
    }

    try {
      if (mod.key === 'admin_root') {
        nextMap[mod.key] = buildDirectFileUrl('folder', adminRootId);
      } else if (mod.product === 'folder') {
        const folderId = await findOrCreateFolder(mod.fileName);
        nextMap[mod.key] = buildDirectFileUrl('folder', folderId);
      } else if (mod.product === 'sheet') {
        const existingId = await findDriveItem(
          mod.fileName,
          'application/vnd.google-apps.spreadsheet',
          adminRootId
        );
        if (existingId) {
          nextMap[mod.key] = buildDirectFileUrl('sheet', existingId);
        } else {
          const tabSpecs = WORKBOOK_TABS_BY_KEY[mod.key];
          const created = await createStyledSheet({
            title: mod.fileName,
            parentFolderId: adminRootId,
            rows: buildRowsForModule(mod.key, params.ctx),
            ...(tabSpecs
              ? {
                  tabs: tabSpecs.map((t) => ({
                    title: t.tabName,
                    rows: buildRowsForModule(t.moduleKey, params.ctx),
                  })),
                }
              : {}),
          });
          nextMap[mod.key] = created.url;
        }
      } else if (mod.product === 'doc') {
        const existingId = await findDriveItem(
          mod.fileName,
          'application/vnd.google-apps.document',
          adminRootId
        );
        if (existingId) {
          nextMap[mod.key] = buildDirectFileUrl('doc', existingId);
        } else {
          const html =
            mod.key === 'policies_doc'
              ? buildPoliciesDocHtml(params.ctx.siteSettings)
              : buildHandbookDocHtml(params.ctx.siteSettings);
          const created = await createDocInFolder({
            title: mod.fileName,
            parentFolderId: adminRootId,
            html,
          });
          nextMap[mod.key] = created.url;
        }
      } else if (mod.product === 'slides') {
        const mime = 'application/vnd.google-apps.presentation';
        const existingId = await findDriveItem(mod.fileName, mime, adminRootId);
        if (existingId) {
          nextMap[mod.key] = buildDirectFileUrl('slides', existingId);
        } else {
          const created = await wsJson<{ id: string }>('https://www.googleapis.com/drive/v3/files?fields=id', {
            method: 'POST',
            body: JSON.stringify({
              name: mod.fileName,
              mimeType: mime,
              parents: [adminRootId],
            }),
          });
          nextMap[mod.key] = buildDirectFileUrl('slides', created.id);
        }
      }

      if (nextMap[mod.key]) {
        await ensureCoOwnerEditorAccess(nextMap[mod.key]);
      }

      if (nextMap[mod.key] && params.onModuleReady) {
        await Promise.resolve(params.onModuleReady(mod.key, nextMap[mod.key], { ...nextMap })).catch(() => null);
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : 'Failed to create file.';
      params.onModuleError?.(mod.label, msg);
    }

    done += 1;
    params.onProgress?.(done, total, mod.label);
  }

  return nextMap;
}

function mapWhereToSlot(raw: string): BannerSlot {
  const s = raw.trim().toLowerCase();
  if (s.includes('popup') || s.includes('welcome') || s.includes('entry')) return 'welcome_ad';
  if (s.includes('corner') || s.includes('bottom') || s.includes('float')) return 'floating_offer';
  if (s.includes('alert') || s.includes('urgent')) return 'urgent_alert';
  if (s.includes('spotlight') || s.includes('notice') || s.includes('bell')) return 'promo_spotlight';
  return 'top_bar';
}

function mapButtonAction(raw: string): BannerCtaAction {
  const s = raw.trim().toLowerCase();
  if (s.includes('refer')) return 'refer';
  if (s.includes('test') || s.includes('exam') || s.includes('mock')) return 'exams';
  if (s.includes('plan') || s.includes('calendar')) return 'planner';
  if (s.includes('none') || s.includes('close')) return 'none';
  return 'passes';
}

function mapExamGroup(raw: string): { isAllAccess: boolean; allowedCategories: ExamCategory[]; allowedExams: string[] } {
  const s = raw.trim().toLowerCase();
  if (!s || s === 'all' || s.includes('all exam') || s.includes('everything')) {
    return { isAllAccess: true, allowedCategories: [], allowedExams: [] };
  }
  const cats: ExamCategory[] = [];
  if (s.includes('bank') || s.includes('sbi') || s.includes('ibps') || s.includes('rrb')) cats.push('banking');
  if (s.includes('ssc')) cats.push('ssc');
  if (s.includes('rail') || s.includes('insur')) cats.push('railways_insurance');
  if (s.includes('upsc') || s.includes('civil')) cats.push('upsc_psc');
  if (s.includes('capf')) cats.push('capf_ac');
  if (s.includes('defen')) cats.push('defence');
  if (s.includes('state')) cats.push('state_psc');
  return { isAllAccess: cats.length === 0, allowedCategories: cats, allowedExams: [] };
}

/**
 * Syncs ALL separate Google files in both directions:
 * - Imports edits from Sheets/Docs into Firestore
 * - Exports fresh live snapshots to Payments, Students, Locations, Comments & Memory Games Sheets
 */
export async function syncAllGoogleModules(params: {
  modules: Record<string, string>;
  ctx: GoogleModulesDataContext;
  onProgress?: (p: { stage: string; completed: number; total: number; percent: number }) => void;
}): Promise<GoogleModulesSyncSummary> {
  const { modules, ctx, onProgress } = params;
  const summary: GoogleModulesSyncSummary = {
    updatedModules: 0,
    exportedModules: 0,
    rowsImported: 0,
    warnings: [],
  };

  const { updatedAt: _omit, ...baseSettings } = ctx.siteSettings;
  void _omit;
  const nextSettings: Omit<SiteSettings, 'updatedAt'> = { ...baseSettings };
  let dirtySettings = false;

  // Prefetch ALL tabs per workbook in ONE values:batchGet call (cuts ~55 API reads down to ~4!)
  const importKeys = [
    'plans',
    'coupons',
    'notifications',
    'hub_buttons',
    'features',
    'settings',
    'contact',
    'referrals',
    'manual_qr',
    'free_mocks',
    'faqs',
    ...(ctx.actor?.isRootOwner || ctx.actor?.level === 0 ? ['team'] : []),
  ];
  const tabsBySheetId = new Map<string, { url: string; tabs: Array<string | undefined> }>();
  for (const modKey of importKeys) {
    const tgt = resolveModuleSheetTarget(modules, modKey);
    if (!tgt) continue;
    const sheetId = extractDriveOrSheetId(tgt.url);
    if (!sheetId) continue;
    const entry = tabsBySheetId.get(sheetId) || { url: tgt.url, tabs: [] };
    entry.tabs.push(tgt.tabName);
    tabsBySheetId.set(sheetId, entry);
  }

  const prefetchedRows = new Map<string, string[][]>();
  const prefetchedMissing = new Set<string>();
  const prefetchedErrors = new Map<string, string>();
  const workbookEntries = Array.from(tabsBySheetId.entries());
  onProgress?.({
    stage: 'Reading Workbooks',
    completed: 0,
    total: Math.max(1, workbookEntries.length + 1),
    percent: 8,
  });
  for (let wi = 0; wi < workbookEntries.length; wi += 1) {
    const [sheetId, info] = workbookEntries[wi];
    try {
      const { rowsByKey, missingTabs } = await batchReadWorkbookTabs(info.url, info.tabs);
      for (const [tabKey, vals] of rowsByKey.entries()) {
        prefetchedRows.set(`${sheetId}::${tabKey}`, vals);
      }
      for (const mKey of missingTabs) {
        prefetchedMissing.add(`${sheetId}::${mKey}`);
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : 'Could not read workbook';
      prefetchedErrors.set(sheetId, msg);
    }
    onProgress?.({
      stage: 'Reading Workbooks',
      completed: wi + 1,
      total: Math.max(1, workbookEntries.length + 1),
      percent: Math.min(48, Math.round(((wi + 1) / Math.max(1, workbookEntries.length)) * 45) + 5),
    });
    if (wi < workbookEntries.length - 1) await sleepMs(120);
  }

  const readCachedRows = async (url: string, tabName?: string): Promise<string[][]> => {
    const sheetId = extractDriveOrSheetId(url);
    if (!sheetId) return [];
    const wbErr = prefetchedErrors.get(sheetId);
    if (wbErr) throw new Error(wbErr);
    const key = tabName ? tabName.trim().toLowerCase() : '__first__';
    const fullKey = `${sheetId}::${key}`;
    if (prefetchedRows.has(fullKey)) return prefetchedRows.get(fullKey) || [];
    if (prefetchedMissing.has(fullKey)) {
      throw new Error(`Tab "${tabName || 'Data'}" not found in this Google Sheet.`);
    }
    return readSheetRows(url, tabName);
  };

  async function runTasks(tasks: Array<() => Promise<void>>, concurrency = 2): Promise<void> {
    let idx = 0;
    const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
      while (idx < tasks.length) {
        const current = idx++;
        await tasks[current]();
      }
    });
    await Promise.all(workers);
  }

  // Build all import jobs to run concurrently (6-10x faster than sequential!)
  const kvMap: Record<string, (val: string) => void> = {
    'daily quiz': (v) => { nextSettings.dailyQuizEnabled = isYes(v, true); },
    'test calendar': (v) => { nextSettings.calendarEnabled = isYes(v, true); },
    leaderboard: (v) => { nextSettings.leaderboardEnabled = isYes(v, true); },
    'paid passes page': (v) => { nextSettings.passesEnabled = isYes(v, true); },
    'doubt solver': (v) => { nextSettings.doubtSolverEnabled = isYes(v, true); },
    'help bot': (v) => { nextSettings.chatbotEnabled = isYes(v, true); },
    'mistake vault': (v) => { nextSettings.mistakeVaultEnabled = isYes(v, true); },
    friends: (v) => { nextSettings.friendsEnabled = isYes(v, true); },
    'memory games': (v) => { nextSettings.activeRecallEnabled = isYes(v, true); },
    'daily sprint': (v) => { nextSettings.dailySprintEnabled = isYes(v, true); },
    'focus room': (v) => { nextSettings.focusVaultEnabled = isYes(v, true); },
    donations: (v) => { nextSettings.donationsEnabled = isYes(v, true); },
    'faq helper': (v) => { nextSettings.faqDrawerEnabled = isYes(v, true); },
    'ask question box': (v) => { nextSettings.queryWidgetEnabled = isYes(v, true); },
    'notifications bell': (v) => { nextSettings.notificationsEnabled = isYes(v, true); },
    'feedback button': (v) => { nextSettings.showSidebarFeedbackButton = isYes(v, true); },
    'points & levels': (v) => { nextSettings.gamificationEnabled = isYes(v, true); },
    'convert points to cash': (v) => { nextSettings.pointsToCashEnabled = isYes(v, false); },
    'free sample test': (v) => { nextSettings.freeSampleEnabled = isYes(v, true); },
    'razorpay payments': (v) => { nextSettings.razorpayEnabled = isYes(v, true); },
    'manual qr payments': (v) => { nextSettings.manualQrModeEnabled = isYes(v, false); },
    'maintenance mode': (v) => { nextSettings.maintenanceMode = isYes(v, false); },
    'website name': (v) => { if (v) nextSettings.siteTitle = v.slice(0, 80); },
    'home headline': (v) => { if (v) nextSettings.heroHeadline = v.slice(0, 160); },
    'home subtitle': (v) => { if (v) nextSettings.heroSubtitle = v.slice(0, 400); },
    'home button text': (v) => { nextSettings.heroCtaLabel = v.slice(0, 60); },
    'footer note': (v) => { nextSettings.footerDisclaimer = v.slice(0, 300); },
    'top message': (v) => { nextSettings.announcementText = v.slice(0, 220); },
    'show top message': (v) => { nextSettings.showAnnouncement = isYes(v, false); },
    'business name': (v) => { nextSettings.businessBrandName = v.slice(0, 120); },
    'owner name': (v) => { nextSettings.businessProprietor = v.slice(0, 100); },
    'business address': (v) => { nextSettings.businessAddress = v.slice(0, 260); },
    'refer & earn': (v) => { nextSettings.referralEnabled = isYes(v, true); },
    'your reward (rs)': (v) => {
      const inr = Math.max(0, Math.round(toNum(v, 0)));
      const rate = Math.max(1, Number(nextSettings.pointsPerCashUnit) || 10);
      const unit = Math.max(1, Number(nextSettings.rupeesPerCashUnit) || 1);
      nextSettings.referralReferrerRewardInr = inr;
      nextSettings.referralFriendRewardInr = inr;
      nextSettings.referralRewardPoints = Math.round((inr * rate) / unit);
    },
    'friend reward (rs)': (v) => {
      const inr = Math.max(0, Math.round(toNum(v, 0)));
      const rate = Math.max(1, Number(nextSettings.pointsPerCashUnit) || 10);
      const unit = Math.max(1, Number(nextSettings.rupeesPerCashUnit) || 1);
      nextSettings.referralReferrerRewardInr = inr;
      nextSettings.referralFriendRewardInr = inr;
      nextSettings.referralRewardPoints = Math.round((inr * rate) / unit);
    },
    'points per referral': (v) => {
      const pts = Math.max(0, Math.round(toNum(v, 0)));
      const rate = Math.max(1, Number(nextSettings.pointsPerCashUnit) || 10);
      const unit = Math.max(1, Number(nextSettings.rupeesPerCashUnit) || 1);
      const inr = Math.floor((pts * unit) / rate);
      nextSettings.referralRewardPoints = pts;
      nextSettings.referralReferrerRewardInr = inr;
      nextSettings.referralFriendRewardInr = inr;
    },
    'points per test': (v) => { nextSettings.pointsPerTestCompletion = Math.max(0, Math.round(toNum(v, 20))); },
    'pass bonus points': (v) => { nextSettings.pointsPassBonus = Math.max(0, Math.round(toNum(v, 30))); },
    'points per correct': (v) => { nextSettings.pointsPerCorrectAnswer = Math.max(0, Math.round(toNum(v, 2))); },
    'min pass percent': (v) => { nextSettings.minPassPercentage = Math.max(0, Math.min(100, Math.round(toNum(v, 50)))); },
    'points per unit': (v) => { nextSettings.pointsPerCashUnit = Math.max(1, Math.min(10000, Math.floor(toNum(v, 10)))); },
    'points per rs 1': (v) => { nextSettings.pointsPerCashUnit = Math.max(1, Math.min(10000, Math.floor(toNum(v, 10)))); nextSettings.rupeesPerCashUnit = 1; },
    'points per ₹1': (v) => { nextSettings.pointsPerCashUnit = Math.max(1, Math.min(10000, Math.floor(toNum(v, 10)))); nextSettings.rupeesPerCashUnit = 1; },
    'rupees per unit': (v) => { nextSettings.rupeesPerCashUnit = Math.max(1, Math.min(1000, Math.floor(toNum(v, 1)))); },
    'qr payee name': (v) => { nextSettings.manualQrPayeeName = v.slice(0, 80); },
    'qr upi id': (v) => { nextSettings.manualQrUpiId = v.slice(0, 100); },
    'support email': (v) => { nextSettings.supportEmail = v.slice(0, 120); },
    'support phone': (v) => { nextSettings.supportPhone = v.slice(0, 40); },
    'support hours': (v) => { nextSettings.supportHours = v.slice(0, 80); },
    'website link': (v) => { nextSettings.publicWebsiteUrl = v; },
    'whatsapp link': (v) => { nextSettings.socialWhatsappUrl = v; },
    'telegram link': (v) => { nextSettings.socialTelegramUrl = v; },
    'youtube link': (v) => { nextSettings.socialYouTubeUrl = v; },
    'instagram link': (v) => { nextSettings.socialInstagramUrl = v; },
    'facebook link': (v) => { nextSettings.socialFacebookUrl = v; },
    'twitter link': (v) => { nextSettings.socialTwitterUrl = v; },
    'linkedin link': (v) => { nextSettings.socialLinkedInUrl = v; },
  };

  const syncJobs: Array<() => Promise<void>> = [];

  // 1. Prices & Passes
  const plansTarget = resolveModuleSheetTarget(modules, 'plans');
  if (plansTarget) {
    syncJobs.push(async () => {
      try {
        const rows = (await readCachedRows(plansTarget.url, plansTarget.tabName)).slice(1);
        const byTitle = new Map(ctx.pricingPlans.map((p) => [p.title.trim().toLowerCase(), p]));
        const writes: Array<Promise<unknown>> = [];
        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i] || [];
          const name = String(r[0] || '').trim();
          const price = toNum(r[1], 0);
          const days = Math.max(1, Math.floor(toNum(r[2], 30)));
          const note = String(r[3] || '').trim();
          const group = String(r[4] || 'All Exams').trim();
          const active = isYes(r[5], true);
          if (!name || price <= 0) continue;
          const match = byTitle.get(name.toLowerCase());
          const scope = mapExamGroup(group);
          writes.push(
            savePricingPlan({
              id: match?.id || makeSlug(name, 'plan'),
              title: name,
              description: note.length >= 4 ? note : `${name} pass`,
              priceINR: Math.max(1, Math.round(price)),
              validityDays: days,
              isActive: active,
              sortOrder: match?.sortOrder ?? i + 1,
              passType: scope.isAllAccess ? 'all_access' : scope.allowedCategories.length > 1 ? 'combo' : 'full_category',
              highlights: match?.highlights || [],
              accessScope: scope,
              ...(match?.badgeText ? { badgeText: match.badgeText } : {}),
            })
          );
        }
        await Promise.all(writes);
        if (writes.length > 0) {
          summary.updatedModules += 1;
          summary.rowsImported += writes.length;
        }
      } catch (err) {
        summary.warnings.push(`Prices & Passes: ${err instanceof Error ? err.message : 'skipped'}`);
      }
    });
  }

  // 2. Discount Codes
  const couponsTarget = resolveModuleSheetTarget(modules, 'coupons');
  if (couponsTarget) {
    syncJobs.push(async () => {
      try {
        const rows = (await readCachedRows(couponsTarget.url, couponsTarget.tabName)).slice(1);
        const byCode = new Map(ctx.coupons.map((c) => [c.code.trim().toUpperCase(), c]));
        const writes: Array<Promise<unknown>> = [];
        for (const r of rows) {
          const code = String(r[0] || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
          const typeRaw = String(r[1] || 'Percent').trim().toLowerCase();
          const amount = toNum(r[2], 0);
          const minBill = Math.max(0, Math.floor(toNum(r[3], 0)));
          const maxUses = Math.max(0, Math.floor(toNum(r[4], 0)));
          const expiry = String(r[5] || '').trim();
          const note = String(r[6] || '').trim();
          const active = isYes(r[7], true);
          if (code.length < 3 || amount <= 0) continue;
          if (note.toLowerCase().startsWith('example ') && !active) continue;
          const match = byCode.get(code);
          writes.push(
            upsertCoupon({
              id: match?.id,
              code,
              description: note || `${code} discount`,
              discountType: typeRaw.includes('flat') || typeRaw.includes('rs') ? 'flat' : 'percent',
              discountValue: amount,
              maxDiscountInr: match?.maxDiscountInr ?? 0,
              minOrderInr: minBill,
              usageLimit: maxUses,
              usedCount: match?.usedCount ?? 0,
              expiresAtIso: /^\d{4}-\d{2}-\d{2}$/.test(expiry) ? expiry : null,
              isActive: active,
            })
          );
        }
        await Promise.all(writes);
        if (writes.length > 0) {
          summary.updatedModules += 1;
          summary.rowsImported += writes.length;
        }
      } catch (err) {
        summary.warnings.push(`Discount Codes: ${err instanceof Error ? err.message : 'skipped'}`);
      }
    });
  }

  // 3. Notifications & Offers
  const notifTarget = resolveModuleSheetTarget(modules, 'notifications');
  if (notifTarget) {
    syncJobs.push(async () => {
      try {
        const rows = (await readCachedRows(notifTarget.url, notifTarget.tabName)).slice(1);
        const byTitle = new Map(ctx.banners.map((b) => [b.title.trim().toLowerCase(), b]));
        const writes: Array<Promise<unknown>> = [];
        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i] || [];
          const where = String(r[0] || 'Top Bar').trim();
          const title = String(r[1] || '').trim();
          const msg = String(r[2] || '').trim();
          const btn = String(r[3] || 'View Passes').trim();
          const code = String(r[4] || '').trim();
          const active = isYes(r[5], true);
          if (title.length < 2) continue;
          if (title.toLowerCase() === 'welcome offer' && !active) continue;
          const match = byTitle.get(title.toLowerCase());
          writes.push(
            upsertBroadcastBanner({
              id: match?.id,
              slot: mapWhereToSlot(where),
              title,
              message: msg || title,
              ctaLabel: btn,
              ctaAction: mapButtonAction(btn),
              highlightCode: code,
              theme: (match?.theme || 'royal') as BannerTheme,
              audience: (match?.audience || 'all') as BannerAudience,
              priority: match?.priority ?? (10 + i),
              isActive: active,
              dismissible: match?.dismissible ?? true,
            })
          );
        }
        await Promise.all(writes);
        if (writes.length > 0) {
          summary.updatedModules += 1;
          summary.rowsImported += writes.length;
        }
      } catch (err) {
        summary.warnings.push(`Notifications: ${err instanceof Error ? err.message : 'skipped'}`);
      }
    });
  }

  // 4. Home Buttons
  const hubTarget = resolveModuleSheetTarget(modules, 'hub_buttons');
  if (hubTarget) {
    syncJobs.push(async () => {
      try {
        const rows = (await readCachedRows(hubTarget.url, hubTarget.tabName)).slice(1);
        const byTitle = new Map(ctx.hubButtons.map((b) => [b.title.trim().toLowerCase(), b]));
        const writes: Array<Promise<unknown>> = [];
        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i] || [];
          const title = String(r[0] || '').trim();
          const subtitle = String(r[1] || '').trim();
          const badge = String(r[2] || '').trim();
          const targetRaw = String(r[3] || 'test_series').trim().toLowerCase();
          const order = Math.max(1, Math.floor(toNum(r[4], i + 1)));
          const active = isYes(r[5], true);
          if (title.length < 2) continue;
          const match = byTitle.get(title.toLowerCase());
          const targetType: HubButtonTargetType =
            targetRaw === 'active_recall' || targetRaw === 'route' || targetRaw === 'custom_tree'
              ? targetRaw
              : 'test_series';
          writes.push(
            saveHubButton({
              id: match?.id || makeSlug(title, 'btn'),
              title,
              subtitle: subtitle || `${title} practice`,
              ...(badge ? { badgeText: badge } : {}),
              iconKey: (match?.iconKey || 'layers') as HubButtonIconKey,
              targetType: match?.targetType || targetType,
              ...(match?.targetRoute ? { targetRoute: match.targetRoute } : {}),
              ...(match?.treeMode ? { treeMode: match.treeMode } : {}),
              ...(match?.rootNodeId ? { rootNodeId: match.rootNodeId } : {}),
              isPublished: active,
              sortOrder: order,
            })
          );
        }
        await Promise.all(writes);
        if (writes.length > 0) {
          summary.updatedModules += 1;
          summary.rowsImported += writes.length;
        }
      } catch (err) {
        summary.warnings.push(`Home Buttons: ${err instanceof Error ? err.message : 'skipped'}`);
      }
    });
  }

  // 5. Key-Value Settings sheets (merged tabs or legacy standalone Sheets)
  for (const kvKey of ['features', 'settings', 'contact', 'referrals', 'manual_qr', 'free_mocks']) {
    const target = resolveModuleSheetTarget(modules, kvKey);
    if (!target) continue;
    syncJobs.push(async () => {
      try {
        const rows = (await readCachedRows(target.url, target.tabName)).slice(1);
        let hit = 0;
        for (const r of rows) {
          const label = String(r[0] || '').trim().toLowerCase();
          const fn = kvMap[label];
          if (!fn) continue;
          fn(String(r[1] ?? '').trim());
          dirtySettings = true;
          hit += 1;
        }
        if (hit > 0) {
          summary.updatedModules += 1;
          summary.rowsImported += hit;
        }
      } catch (err) {
        summary.warnings.push(`${kvKey}: ${err instanceof Error ? err.message : 'skipped'}`);
      }
    });
  }

  // 6. Help FAQs
  const faqsTarget = resolveModuleSheetTarget(modules, 'faqs');
  if (faqsTarget) {
    syncJobs.push(async () => {
      try {
        const rows = (await readCachedRows(faqsTarget.url, faqsTarget.tabName)).slice(1);
        const parsed: ChatbotFaqItem[] = [];
        for (let i = 0; i < rows.length; i += 1) {
          const r = rows[i] || [];
          const q = String(r[0] || '').trim();
          const a = String(r[1] || '').trim();
          if (q.length < 3 || a.length < 3) continue;
          parsed.push({
            id: makeSlug(q, `faq_${i + 1}`),
            question: q.slice(0, 200),
            answer: a.slice(0, 600),
            keywords: q.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3).slice(0, 8),
            isActive: isYes(r[2], true),
          });
        }
        if (parsed.length > 0) {
          nextSettings.chatbotFaqs = parsed;
          dirtySettings = true;
          summary.updatedModules += 1;
          summary.rowsImported += parsed.length;
        }
      } catch (err) {
        summary.warnings.push(`Help FAQs: ${err instanceof Error ? err.message : 'skipped'}`);
      }
    });
  }

  // 7. Policies Google Doc
  if (modules.policies_doc) {
    const docId = extractDocId(modules.policies_doc);
    if (docId) {
      syncJobs.push(async () => {
        try {
          const plain = (await wsText(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(docId)}/export?mimeType=text/plain`)).replace(/\r\n/g, '\n');
          const pick = (label: string) => {
            const m = plain.match(new RegExp(`^\\s*${label}\\s*$\\n([\\s\\S]*?)(?=^\\s*(?:TERMS|PRIVACY|REFUND)\\s*$|(?![\\s\\S]))`, 'im'));
            const t = m?.[1]?.trim();
            return t && t.length >= 10 ? t.slice(0, 1200) : undefined;
          };
          const t = pick('TERMS');
          const p = pick('PRIVACY');
          const r = pick('REFUND');
          if (t) { nextSettings.policyTermsNote = t; dirtySettings = true; }
          if (p) { nextSettings.policyPrivacyNote = p; dirtySettings = true; }
          if (r) { nextSettings.policyRefundNote = r; dirtySettings = true; }
          if (t || p || r) summary.updatedModules += 1;
        } catch (err) {
          summary.warnings.push(`Policies Doc: ${err instanceof Error ? err.message : 'skipped'}`);
        }
      });
    }
  }

  // 8. Admin Team (Owner / Co-Owner hierarchy — strict email validation!)
  const teamTarget = resolveModuleSheetTarget(modules, 'team');
  if (teamTarget && (ctx.actor?.isRootOwner || ctx.actor?.level === 0)) {
    syncJobs.push(async () => {
      try {
        const rows = (await readCachedRows(teamTarget.url, teamTarget.tabName)).slice(1);
        const byEmail = new Map(ctx.hierarchyMembers.map((m) => [m.email.trim().toLowerCase(), m]));
        const writes: Array<Promise<unknown>> = [];
        const skippedInvalid: string[] = [];
        for (const r of rows) {
          const email = String(r[0] || '').trim().toLowerCase();
          if (!email || email === 'helper@example.com' || email.endsWith('@example.com')) continue;
          if (!isValidEmailStrict(email)) {
            skippedInvalid.push(email);
            continue;
          }
          if (email === REQUIRED_WORKSPACE_OWNER_EMAIL || email === ctx.actor!.email.toLowerCase()) continue;
          const existing = byEmail.get(email) || null;
          const level = parseTeamTierFromSheet(r[3], (existing?.level ?? 3) as 0 | 1 | 2 | 3);
          const preset = TEAM_LEVEL_PRESETS[level];
          // Support both 5-column legacy sheet (On/Off at index 4) and 6-column sheet (Drive Access at 4, On/Off at 5)
          const has6Cols = r.length >= 6 && /^(none|view|comment|edit)$/i.test(String(r[4] || '').trim());
          const driveRaw = has6Cols ? String(r[4] || '').trim().toLowerCase() : '';
          const driveAccessLevel: 'none' | 'view' | 'comment' | 'edit' =
            driveRaw === 'edit' || driveRaw === 'comment' || driveRaw === 'view' || driveRaw === 'none'
              ? driveRaw
              : existing?.driveAccessLevel || preset.defaultDrive;
          const activeCell = has6Cols ? r[5] : r[4];
          writes.push(
            upsertAdminHierarchyMember({
              actor: ctx.actor!,
              email,
              displayName: String(r[1] || '').trim() || existing?.displayName || email.split('@')[0],
              roleTitle: String(r[2] || '').trim() || existing?.roleTitle || preset.defaultRole,
              targetLevel: level,
              permissions: existing && existing.level === level ? existing.permissions : preset.permissions,
              driveAccessLevel,
              isActive: isYes(activeCell, true),
              existingMember: existing,
            })
          );
        }
        await Promise.all(writes);
        if (skippedInvalid.length > 0) {
          const msg = `Skipped invalid email(s) in Admin Team Sheet: ${skippedInvalid.slice(0, 5).join(', ')}`;
          summary.warnings.push(msg);
          captureMonitorEvent({
            severity: 'WARNING',
            category: 'Sheet',
            source: 'admin_team_sync',
            errorCode: 'INVALID_TEAM_EMAIL',
            summary: msg,
            affected: { tabName: teamTarget.tabName || 'Team' },
            role: 'Admin',
          });
        }
        if (writes.length > 0) {
          summary.updatedModules += 1;
          summary.rowsImported += writes.length;
        }
      } catch (err) {
        summary.warnings.push(`Admin Team: ${err instanceof Error ? err.message : 'skipped'}`);
      }
    });
  }

  const plannedExports = ['payments', 'students', 'locations', 'comments', 'error_logs'].filter(
    (expKey) => {
      if (!resolveModuleSheetTarget(modules, expKey)) return false;
      if (expKey === 'error_logs' && (!ctx.errorLogs || ctx.errorLogs.length === 0)) return false;
      return true;
    }
  );
  const totalOps = Math.max(1, syncJobs.length + plannedExports.length);
  let finishedOps = 0;

  // Run all imports FIRST (reads come from batchGet memory cache — super fast & zero quota spikes!)
  await runTasks(
    syncJobs.map((job) => async () => {
      await job();
      finishedOps += 1;
      onProgress?.({
        stage: 'Syncing Google Sheets',
        completed: finishedOps,
        total: totalOps,
        percent: Math.min(88, Math.max(50, Math.round(50 + (finishedOps / Math.max(1, syncJobs.length)) * 36))),
      });
    }),
    2
  );

  // 9. Export live read-only snapshots AFTER imports finish using ONE values:batchUpdate per workbook!
  const exportsBySheet = new Map<string, { url: string; entries: Array<{ expKey: string; tabName?: string; rows: string[][] }> }>();
  for (const expKey of plannedExports) {
    const target = resolveModuleSheetTarget(modules, expKey);
    if (!target) continue;
    const sheetId = extractDriveOrSheetId(target.url);
    if (!sheetId) continue;
    const bucket = exportsBySheet.get(sheetId) || { url: target.url, entries: [] };
    bucket.entries.push({ expKey, tabName: target.tabName, rows: buildRowsForModule(expKey, ctx) });
    exportsBySheet.set(sheetId, bucket);
  }

  const exportBuckets = Array.from(exportsBySheet.values());
  for (let bi = 0; bi < exportBuckets.length; bi += 1) {
    const bucket = exportBuckets[bi];
    try {
      const written = await batchWriteWorkbookTabs(
        bucket.url,
        bucket.entries.map((e) => ({ tabName: e.tabName, rows: e.rows }))
      );
      summary.exportedModules += written;
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const labels = bucket.entries.map((e) => e.expKey).join(', ');
      summary.warnings.push(`Export ${labels}: ${err instanceof Error ? err.message : 'skipped'}`);
    } finally {
      finishedOps += bucket.entries.length;
      onProgress?.({
        stage: 'Saving Sheet Snapshots',
        completed: finishedOps,
        total: totalOps,
        percent: Math.min(98, Math.round((finishedOps / totalOps) * 96)),
      });
    }
    if (bi < exportBuckets.length - 1) await sleepMs(150);
  }

  if (dirtySettings) {
    try {
      await saveSiteSettings(nextSettings);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Could not save';
      const cleanMsg = /insufficient permissions|permission/i.test(rawMsg)
        ? 'Permission denied (site_settings/global) — check rules & try Sync again.'
        : rawMsg.replace(/\{[\s\S]*$/g, '').trim() || 'Could not save';
      summary.warnings.push(`Site Settings: ${cleanMsg}`);
    }
  }

  return summary;
}

/**
 * Writes the latest data snapshot for one specific admin module straight into its own Google Sheet.
 */
export async function exportSingleModuleToSheet(params: {
  moduleKey: string;
  sheetUrlOrId: string;
  ctx: GoogleModulesDataContext;
  preferredTab?: string;
}): Promise<void> {
  if (!params.sheetUrlOrId.trim()) return;
  const rows = buildRowsForModule(params.moduleKey, params.ctx);
  await writeSheetRows(params.sheetUrlOrId, rows, params.preferredTab);
}

/**
 * 1–3 line quick creation: saves to the website AND immediately appends into that item's own Google Sheet.
 */
export async function quickCreateModuleItem(params: {
  kind: Exclude<QuickCreateKind, 'exam'>;
  text: string;
  modules: Record<string, string>;
  actor?: AdminAccessContext;
  extra?: {
    subtitle?: string;
    priceInr?: number;
    days?: number;
    discountType?: 'percent' | 'flat';
    discountValue?: number;
    slot?: BannerSlot;
    ctaUrl?: string;
    imageUrl?: string;
    answer?: string;
    roleTitle?: string;
    displayName?: string;
    targetLevel?: 0 | 1 | 2 | 3;
    driveAccessLevel?: 'none' | 'view' | 'comment' | 'edit';
    parentMember?: AdminHierarchyMember | null;
  };
}): Promise<string> {
  const clean = params.text.trim();
  if (clean.length < 2) throw new Error('Please type at least 2 letters.');
  const extra = params.extra || {};

  switch (params.kind) {
    case 'coupon': {
      const code = clean.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
      if (code.length < 3) throw new Error('Coupon code needs at least 3 letters/numbers.');
      const dType = extra.discountType === 'flat' ? 'flat' : 'percent';
      const dVal = Math.max(1, Math.round(Number(extra.discountValue) || 10));
      const desc = extra.subtitle?.trim() || `${code} ${dType === 'flat' ? `₹${dVal}` : `${dVal}%`} off`;
      await upsertCoupon({
        code,
        description: desc,
        discountType: dType,
        discountValue: dVal,
        maxDiscountInr: 0,
        minOrderInr: 0,
        usageLimit: 100,
        usedCount: 0,
        expiresAtIso: null,
        isActive: true,
      });
      const couponSheet = resolveModuleSheetTarget(params.modules, 'coupons');
      if (couponSheet) {
        await appendSheetRow(couponSheet.url, [
          code,
          dType === 'flat' ? 'Flat' : 'Percent',
          String(dVal),
          '0',
          '100',
          '',
          desc,
          'On',
        ], couponSheet.tabName);
      }
      return `Created coupon "${code}" (${dType === 'flat' ? `₹${dVal}` : `${dVal}%`} off).`;
    }
    case 'pass': {
      const id = makeSlug(clean, 'plan');
      const price = Math.max(1, Math.round(Number(extra.priceInr) || 199));
      const days = Math.max(1, Math.round(Number(extra.days) || 90));
      const desc = extra.subtitle?.trim() || `${clean} access pass`;
      await savePricingPlan({
        id,
        title: clean,
        description: desc,
        priceINR: price,
        validityDays: days,
        isActive: true,
        sortOrder: 50,
        passType: 'all_access',
        highlights: [],
        accessScope: { isAllAccess: true, allowedCategories: [], allowedExams: [] },
      });
      const passSheet = resolveModuleSheetTarget(params.modules, 'plans');
      if (passSheet) {
        await appendSheetRow(passSheet.url, [clean, String(price), String(days), desc, 'All Exams', 'On'], passSheet.tabName);
      }
      return `Created pass "${clean}" (₹${price} / ${days}d).`;
    }
    case 'offer': {
      const slot: BannerSlot = extra.slot || 'top_bar';
      const message = extra.subtitle?.trim() || clean;
      const slotLabel =
        slot === 'welcome_ad'
          ? 'Popup'
          : slot === 'floating_offer'
          ? 'Corner Card'
          : slot === 'urgent_alert'
          ? 'Alert'
          : slot === 'promo_spotlight'
          ? 'Spotlight'
          : 'Top Bar';
      const ctaUrl = (extra.ctaUrl || '').trim();
      const imageUrl = (extra.imageUrl || '').trim();
      await upsertBroadcastBanner({
        slot,
        title: clean,
        message,
        ctaLabel: ctaUrl ? 'Open Now' : 'View Passes',
        ctaAction: 'passes',
        ctaUrl,
        imageUrl,
        highlightCode: '',
        theme: 'royal',
        audience: 'all',
        priority: 20,
        isActive: true,
        dismissible: true,
      });
      const offerSheet = resolveModuleSheetTarget(params.modules, 'notifications');
      if (offerSheet) {
        await appendSheetRow(offerSheet.url, [slotLabel, clean, message, ctaUrl || 'View Passes', '', 'On'], offerSheet.tabName);
      }
      return `Published "${clean}".`;
    }
    case 'faq': {
      const ans = extra.answer?.trim() || extra.subtitle?.trim() || 'Write the short answer here, then click Sync.';
      const faqSheet = resolveModuleSheetTarget(params.modules, 'faqs');
      if (faqSheet) {
        await appendSheetRow(faqSheet.url, [clean, ans, 'On'], faqSheet.tabName);
      }
      return `Added FAQ "${clean}".`;
    }
    case 'button': {
      const sub = extra.subtitle?.trim() || `${clean} practice`;
      await saveHubButton({
        id: makeSlug(clean, 'btn'),
        title: clean,
        subtitle: sub,
        iconKey: 'layers',
        targetType: 'test_series',
        isPublished: true,
        sortOrder: 50,
      });
      const btnSheet = resolveModuleSheetTarget(params.modules, 'hub_buttons');
      if (btnSheet) {
        await appendSheetRow(btnSheet.url, [clean, sub, '', 'test_series', '50', 'On'], btnSheet.tabName);
      }
      return `Created button "${clean}".`;
    }
    case 'team': {
      if (!params.actor?.isRootOwner && params.actor?.level !== 0) {
        throw new Error('Only an Owner or Co-Owner can add teammates.');
      }
      const email = clean.toLowerCase();
      if (!isValidEmailStrict(email)) {
        throw new Error('Enter a valid email address (for example: name@gmail.com).');
      }
      if (email === REQUIRED_WORKSPACE_OWNER_EMAIL) {
        throw new Error('Root Owner already has full access.');
      }
      const level = (
        extra.targetLevel === 0 || extra.targetLevel === 1 || extra.targetLevel === 2 || extra.targetLevel === 3
          ? extra.targetLevel
          : 3
      ) as 0 | 1 | 2 | 3;
      const preset = TEAM_LEVEL_PRESETS[level];
      const role = extra.roleTitle?.trim() || preset.defaultRole;
      const displayName = extra.displayName?.trim() || email.split('@')[0];
      const driveAccessLevel = extra.driveAccessLevel || preset.defaultDrive;
      await upsertAdminHierarchyMember({
        actor: params.actor,
        email,
        displayName,
        roleTitle: role,
        targetLevel: level,
        parentMember: extra.parentMember || null,
        permissions: preset.permissions,
        driveAccessLevel,
        isActive: true,
        existingMember: null,
      });
      const teamSheet = resolveModuleSheetTarget(params.modules, 'team');
      if (teamSheet) {
        await appendSheetRow(
          teamSheet.url,
          [email, displayName, role, preset.sheetLabel, driveAccessLevel, 'On'],
          teamSheet.tabName
        );
      }
      return `Added ${preset.label} "${displayName}" (${email}).`;
    }
  }
}
