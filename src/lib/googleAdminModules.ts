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
  extractDriveOrSheetId,
  getWorkspaceAccessToken,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
  WorkspaceAuthExpiredError,
} from './workspaceDriveService';
import type { MonitorAlertRecord } from './errorMonitor';
import type {
  ActiveRecallGame,
  AdminAccessContext,
  AdminHierarchyMember,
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
 * Every single Admin Panel button / feature gets its own separate,
 * neatly named Google Drive folder, Google Sheet, or Google Doc.
 */
export const GOOGLE_ADMIN_MODULES: readonly GoogleAdminModuleDef[] = [
  // Content
  { key: 'exams_folder', label: 'Exams & Sheets', fileName: EXAMS_ROOT_FOLDER_NAME, product: 'folder', group: 'Content', syncMode: 'manual', hint: '1 folder, Sheet, Doc & Images per exam' },
  { key: 'memory_games', label: 'Memory Games', fileName: 'Score Vault - Memory Games', product: 'sheet', group: 'Content', syncMode: 'export', hint: 'Active recall games list & ideas' },
  { key: 'free_mocks', label: 'Free Sample Tests', fileName: 'Score Vault - Free Sample Tests', product: 'sheet', group: 'Content', syncMode: 'both', hint: 'Free sample & monthly live mock switches' },
  { key: 'hub_buttons', label: 'Home Buttons', fileName: 'Score Vault - Home Buttons', product: 'sheet', group: 'Content', syncMode: 'both', hint: 'Main buttons shown on student home' },

  // Money
  { key: 'plans', label: 'Prices & Passes', fileName: 'Score Vault - Prices & Passes', product: 'sheet', group: 'Money', syncMode: 'both', hint: 'Pass names, ₹ prices, days & groups' },
  { key: 'coupons', label: 'Discount Codes', fileName: 'Score Vault - Discount Codes', product: 'sheet', group: 'Money', syncMode: 'both', hint: 'Coupon codes, % or flat, expiry' },
  { key: 'referrals', label: 'Refer & Earn', fileName: 'Score Vault - Refer & Earn', product: 'sheet', group: 'Money', syncMode: 'both', hint: 'Referral rewards & points rules' },
  { key: 'payments', label: 'Payments & Orders', fileName: 'Score Vault - Payments & Orders', product: 'sheet', group: 'Money', syncMode: 'export', hint: 'Payment ledger snapshot & donations' },
  { key: 'manual_qr', label: 'UPI QR Settings', fileName: 'Score Vault - UPI QR Settings', product: 'sheet', group: 'Money', syncMode: 'both', hint: 'Payee name, UPI ID & QR mode On/Off' },

  // People & Alerts
  { key: 'notifications', label: 'Notifications & Offers', fileName: 'Score Vault - Notifications & Offers', product: 'sheet', group: 'People', syncMode: 'both', hint: 'Top bars, popups, alerts & spotlight' },
  { key: 'faqs', label: 'Help FAQs', fileName: 'Score Vault - Help FAQs', product: 'sheet', group: 'People', syncMode: 'both', hint: 'Common student questions & answers' },
  { key: 'students', label: 'Students Directory', fileName: 'Score Vault - Students Directory', product: 'sheet', group: 'People', syncMode: 'export', hint: 'All students, emails, points & streaks' },
  { key: 'locations', label: 'Student Locations', fileName: 'Score Vault - Student Locations', product: 'sheet', group: 'People', syncMode: 'export', hint: 'City/state counts (feeds Looker Studio)' },
  { key: 'comments', label: 'Comments & Reviews', fileName: 'Score Vault - Comments & Reviews', product: 'sheet', group: 'People', syncMode: 'export', hint: 'Recent test comments & feedback' },
  { key: 'team', label: 'Admin Team', fileName: 'Score Vault - Admin Team', product: 'sheet', group: 'People', syncMode: 'both', hint: 'Owner-only helper roles & emails' },

  // Website & Docs
  { key: 'features', label: 'Features On/Off', fileName: 'Score Vault - Features On & Off', product: 'sheet', group: 'Website', syncMode: 'both', hint: 'All 23 website switches On or Off' },
  { key: 'settings', label: 'Website Settings', fileName: 'Score Vault - Website Settings', product: 'sheet', group: 'Website', syncMode: 'both', hint: 'Title, home text, footer & business info' },
  { key: 'contact', label: 'Contact & Social', fileName: 'Score Vault - Contact & Social', product: 'sheet', group: 'Website', syncMode: 'both', hint: 'Support email, phone & social links' },
  { key: 'policies_doc', label: 'Terms, Privacy & Refund', fileName: 'Score Vault - Terms, Privacy & Refund', product: 'doc', group: 'Website', syncMode: 'both', hint: 'Edit legal policies under headings' },
  { key: 'handbook_doc', label: 'Admin Handbook', fileName: 'Score Vault - Admin Handbook', product: 'doc', group: 'Website', syncMode: 'manual', hint: 'Simple guide for any new teammate' },
  { key: 'guide_slides', label: 'Admin Slides Deck', fileName: 'Score Vault - Admin Deck', product: 'slides', group: 'Website', syncMode: 'manual', hint: 'Google Slides deck for plans & team training' },
  { key: 'admin_root', label: 'All Google Files Folder', fileName: ADMIN_ROOT_FOLDER_NAME, product: 'folder', group: 'Website', syncMode: 'manual', hint: 'Main Drive folder holding every file' },
  { key: 'error_logs', label: 'Error Audit Log', fileName: 'Score Vault - Error Audit Log', product: 'sheet', group: 'Website', syncMode: 'export', hint: 'Auto-saved crashes, test failures, date/time, user & reason' },
];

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

async function wsJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  assertWorkspaceOwnerSession();
  const token = getWorkspaceAccessToken();
  if (!token) throw new WorkspaceAuthExpiredError();
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) throw new WorkspaceAuthExpiredError();
  if (!res.ok) {
    let msg = `Google request failed (${res.status}).`;
    try {
      const body = await res.json();
      if (body?.error?.message) msg = String(body.error.message);
    } catch {
      // keep fallback
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

async function wsText(url: string): Promise<string> {
  assertWorkspaceOwnerSession();
  const token = getWorkspaceAccessToken();
  if (!token) throw new WorkspaceAuthExpiredError();
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new WorkspaceAuthExpiredError();
  if (!res.ok) throw new Error(`Could not read Google Doc (${res.status}).`);
  return res.text();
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
    } catch {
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
  return created.id;
}

async function createStyledSheet(params: {
  title: string;
  parentFolderId: string;
  rows: string[][];
}): Promise<{ id: string; url: string }> {
  const created = await wsJson<{
    spreadsheetId: string;
    sheets?: Array<{ properties?: { sheetId?: number } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: params.title, locale: 'en_IN', timeZone: 'Asia/Kolkata' },
      sheets: [
        {
          properties: {
            title: 'Data',
            gridProperties: {
              frozenRowCount: 1,
              columnCount: Math.max(4, (params.rows[0]?.length || 4) + 1),
              rowCount: Math.max(100, params.rows.length + 50),
            },
          },
        },
      ],
    }),
  });
  const id = created.spreadsheetId;
  const firstSheetId = created.sheets?.[0]?.properties?.sheetId ?? 0;

  // Move neatly into Score Vault - Admin folder
  try {
    await wsJson(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?addParents=${encodeURIComponent(params.parentFolderId)}&removeParents=root&fields=id`,
      { method: 'PATCH' }
    );
  } catch {
    // Non-fatal
  }

  // Write initial rows
  if (params.rows.length > 0) {
    await wsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent("'Data'!A1")}?valueInputOption=RAW`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: params.rows }),
      }
    );
  }

  // Bold royal-blue header row
  try {
    await wsJson(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            repeatCell: {
              range: {
                sheetId: firstSheetId,
                startRowIndex: 0,
                endRowIndex: 1,
                startColumnIndex: 0,
                endColumnIndex: Math.max(1, params.rows[0]?.length || 3),
              },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.118, green: 0.227, blue: 0.541 },
                  textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          },
        ],
      }),
    });
  } catch {
    // Cosmetic only
  }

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

  const res = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (res.status === 401) throw new WorkspaceAuthExpiredError();
  if (!res.ok) throw new Error(`Could not create Doc "${params.title}" (${res.status}).`);
  const data = (await res.json()) as { id: string };
  return { id: data.id, url: buildDirectFileUrl('doc', data.id) };
}

async function writeSheetRows(sheetUrlOrId: string, rows: string[][]): Promise<void> {
  const id = extractDriveOrSheetId(sheetUrlOrId);
  if (!id || rows.length === 0) return;
  // Detect first sheet title safely
  let tab = 'Data';
  try {
    const meta = await wsJson<{ sheets?: Array<{ properties?: { title?: string } }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets.properties.title`
    );
    tab = meta.sheets?.[0]?.properties?.title || 'Data';
  } catch {
    // keep Data
  }
  await wsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${tab}'!A1:Z5000`)}:clear`,
    { method: 'POST', body: JSON.stringify({}) }
  ).catch(() => {});
  await wsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${tab}'!A1`)}?valueInputOption=RAW`,
    { method: 'PUT', body: JSON.stringify({ values: rows }) }
  );
}

async function readSheetRows(sheetUrlOrId: string): Promise<string[][]> {
  const id = extractDriveOrSheetId(sheetUrlOrId);
  if (!id) return [];
  let tab = 'Data';
  try {
    const meta = await wsJson<{ sheets?: Array<{ properties?: { title?: string } }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets.properties.title`
    );
    tab = meta.sheets?.[0]?.properties?.title || 'Data';
  } catch {
    // keep Data
  }
  const res = await wsJson<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(`'${tab}'!A1:Z2000`)}`
  );
  return Array.isArray(res.values) ? res.values : [];
}

async function appendSheetRow(sheetUrlOrId: string, row: string[]): Promise<void> {
  const id = extractDriveOrSheetId(sheetUrlOrId);
  if (!id) throw new Error('Sheet file link is missing. Click Create All Files first.');
  let tab = 'Data';
  try {
    const meta = await wsJson<{ sheets?: Array<{ properties?: { title?: string } }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=sheets.properties.title`
    );
    tab = meta.sheets?.[0]?.properties?.title || 'Data';
  } catch {
    // keep Data
  }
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
        ['Monthly Live Mock', s.monthlyFreeMockEnabled ? 'On' : 'Off', 'All-India free mock window'],
        ['Monthly Mock Note', s.announcementText || '', 'Short label for live mock'],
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
        ['Email', 'Name', 'Role', 'Level (1 to 3)', 'On/Off'],
        ...(ctx.hierarchyMembers.length > 0
          ? ctx.hierarchyMembers.map((m) => [m.email, m.displayName, m.roleTitle, String(m.level), m.isActive ? 'On' : 'Off'])
          : [['helper@example.com', 'Example Helper', 'Question Manager', '3', 'Off']]),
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
        ['Monthly Live Mock', s.monthlyFreeMockEnabled ? 'On' : 'Off', 'All-India free mock window'],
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
        const created = await createStyledSheet({
          title: mod.fileName,
          parentFolderId: adminRootId,
          rows: buildRowsForModule(mod.key, params.ctx),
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

    if (nextMap[mod.key] && params.onModuleReady) {
      await Promise.resolve(params.onModuleReady(mod.key, nextMap[mod.key], { ...nextMap })).catch(() => null);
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
}): Promise<GoogleModulesSyncSummary> {
  const { modules, ctx } = params;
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

  // 1. Prices & Passes
  if (modules.plans) {
    try {
      const rows = (await readSheetRows(modules.plans)).slice(1);
      const byTitle = new Map(ctx.pricingPlans.map((p) => [p.title.trim().toLowerCase(), p]));
      let count = 0;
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
        await savePricingPlan({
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
        });
        count += 1;
      }
      if (count > 0) {
        summary.updatedModules += 1;
        summary.rowsImported += count;
      }
    } catch (err) {
      summary.warnings.push(`Prices & Passes: ${err instanceof Error ? err.message : 'skipped'}`);
    }
  }

  // 2. Discount Codes
  if (modules.coupons) {
    try {
      const rows = (await readSheetRows(modules.coupons)).slice(1);
      const byCode = new Map(ctx.coupons.map((c) => [c.code.trim().toUpperCase(), c]));
      let count = 0;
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
        await upsertCoupon({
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
        });
        count += 1;
      }
      if (count > 0) {
        summary.updatedModules += 1;
        summary.rowsImported += count;
      }
    } catch (err) {
      summary.warnings.push(`Discount Codes: ${err instanceof Error ? err.message : 'skipped'}`);
    }
  }

  // 3. Notifications & Offers
  if (modules.notifications) {
    try {
      const rows = (await readSheetRows(modules.notifications)).slice(1);
      const byTitle = new Map(ctx.banners.map((b) => [b.title.trim().toLowerCase(), b]));
      let count = 0;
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
        await upsertBroadcastBanner({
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
        });
        count += 1;
      }
      if (count > 0) {
        summary.updatedModules += 1;
        summary.rowsImported += count;
      }
    } catch (err) {
      summary.warnings.push(`Notifications: ${err instanceof Error ? err.message : 'skipped'}`);
    }
  }

  // 4. Home Buttons
  if (modules.hub_buttons) {
    try {
      const rows = (await readSheetRows(modules.hub_buttons)).slice(1);
      const byTitle = new Map(ctx.hubButtons.map((b) => [b.title.trim().toLowerCase(), b]));
      let count = 0;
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
        await saveHubButton({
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
        });
        count += 1;
      }
      if (count > 0) {
        summary.updatedModules += 1;
        summary.rowsImported += count;
      }
    } catch (err) {
      summary.warnings.push(`Home Buttons: ${err instanceof Error ? err.message : 'skipped'}`);
    }
  }

  // 5. Key-Value Settings sheets (Features, Settings, Contact, Referrals, Manual QR, Free Mocks)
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
    'monthly live mock': (v) => { nextSettings.monthlyFreeMockEnabled = isYes(v, false); },
    'monthly mock note': (v) => { nextSettings.announcementText = v.slice(0, 220); },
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

  for (const kvKey of ['features', 'settings', 'contact', 'referrals', 'manual_qr', 'free_mocks']) {
    const url = modules[kvKey];
    if (!url) continue;
    try {
      const rows = (await readSheetRows(url)).slice(1);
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
  }

  // 6. Help FAQs
  if (modules.faqs) {
    try {
      const rows = (await readSheetRows(modules.faqs)).slice(1);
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
  }

  // 7. Policies Google Doc
  if (modules.policies_doc) {
    const docId = extractDocId(modules.policies_doc);
    if (docId) {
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
    }
  }

  // 8. Admin Team (Owner-only!)
  if (modules.team && ctx.actor?.isRootOwner) {
    try {
      const rows = (await readSheetRows(modules.team)).slice(1);
      const byEmail = new Map(ctx.hierarchyMembers.map((m) => [m.email.trim().toLowerCase(), m]));
      let count = 0;
      for (const r of rows) {
        const email = String(r[0] || '').trim().toLowerCase();
        if (!email || !email.includes('@') || email === 'helper@example.com') continue;
        if (email === REQUIRED_WORKSPACE_OWNER_EMAIL || email === ctx.actor.email.toLowerCase()) continue;
        const existing = byEmail.get(email) || null;
        const level = Math.max(1, Math.min(3, Math.round(toNum(r[3], 3)))) as 1 | 2 | 3;
        await upsertAdminHierarchyMember({
          actor: ctx.actor,
          email,
          displayName: String(r[1] || '').trim() || existing?.displayName || email.split('@')[0],
          roleTitle: String(r[2] || '').trim() || existing?.roleTitle || 'Helper Admin',
          targetLevel: existing ? (existing.level as 0 | 1 | 2 | 3) : level,
          permissions: existing?.permissions || ['view_overview', 'manage_questions'],
          driveAccessLevel: existing?.driveAccessLevel || 'view',
          isActive: isYes(r[4], true),
          existingMember: existing,
        });
        count += 1;
      }
      if (count > 0) {
        summary.updatedModules += 1;
        summary.rowsImported += count;
      }
    } catch (err) {
      summary.warnings.push(`Admin Team: ${err instanceof Error ? err.message : 'skipped'}`);
    }
  }

  if (dirtySettings) {
    await saveSiteSettings(nextSettings);
  }

  // 9. Export fresh live snapshots OUT to read-only report Sheets
  for (const expKey of ['payments', 'students', 'locations', 'comments', 'memory_games', 'error_logs']) {
    const url = modules[expKey];
    if (!url) continue;
    if (expKey === 'error_logs' && (!ctx.errorLogs || ctx.errorLogs.length === 0)) continue;
    try {
      await writeSheetRows(url, buildRowsForModule(expKey, ctx));
      summary.exportedModules += 1;
    } catch (err) {
      summary.warnings.push(`Export ${expKey}: ${err instanceof Error ? err.message : 'skipped'}`);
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
}): Promise<void> {
  if (!params.sheetUrlOrId.trim()) return;
  const rows = buildRowsForModule(params.moduleKey, params.ctx);
  await writeSheetRows(params.sheetUrlOrId, rows);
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
    answer?: string;
    roleTitle?: string;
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
      if (params.modules.coupons) {
        await appendSheetRow(params.modules.coupons, [
          code,
          dType === 'flat' ? 'Flat' : 'Percent',
          String(dVal),
          '0',
          '100',
          '',
          desc,
          'On',
        ]);
      }
      return `Created coupon "${code}" (${dType === 'flat' ? `₹${dVal}` : `${dVal}%`} off) & added to Discount Codes Sheet.`;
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
      if (params.modules.plans) {
        await appendSheetRow(params.modules.plans, [clean, String(price), String(days), desc, 'All Exams', 'On']);
      }
      return `Created pass "${clean}" (₹${price} / ${days}d) & added to Prices & Passes Sheet.`;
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
      await upsertBroadcastBanner({
        slot,
        title: clean,
        message,
        ctaLabel: 'View Passes',
        ctaAction: 'passes',
        highlightCode: '',
        theme: 'royal',
        audience: 'all',
        priority: 20,
        isActive: true,
        dismissible: true,
      });
      if (params.modules.notifications) {
        await appendSheetRow(params.modules.notifications, [slotLabel, clean, message, 'View Passes', '', 'On']);
      }
      return `Published offer "${clean}" & added to Notifications & Offers Sheet.`;
    }
    case 'faq': {
      const ans = extra.answer?.trim() || extra.subtitle?.trim() || 'Write the short answer here, then click Sync.';
      if (params.modules.faqs) {
        await appendSheetRow(params.modules.faqs, [clean, ans, 'On']);
      }
      return `Added FAQ "${clean}" to Help FAQs Sheet.`;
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
      if (params.modules.hub_buttons) {
        await appendSheetRow(params.modules.hub_buttons, [clean, sub, '', 'test_series', '50', 'On']);
      }
      return `Created Home Button "${clean}" & added to Home Buttons Sheet.`;
    }
    case 'team': {
      if (!params.actor?.isRootOwner) throw new Error('Only the Owner can add teammates.');
      const email = clean.toLowerCase();
      if (!email.includes('@')) throw new Error('Type a valid Gmail address for the teammate.');
      const role = extra.roleTitle?.trim() || 'Helper Admin';
      await upsertAdminHierarchyMember({
        actor: params.actor,
        email,
        displayName: email.split('@')[0],
        roleTitle: role,
        targetLevel: 3,
        permissions: ['view_overview', 'manage_questions'],
        driveAccessLevel: 'view',
        isActive: true,
        existingMember: null,
      });
      if (params.modules.team) {
        await appendSheetRow(params.modules.team, [email, email.split('@')[0], role, '3', 'On']);
      }
      return `Added teammate "${email}" (${role}) & saved to Admin Team Sheet.`;
    }
  }
}
