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
import type {
  AdminAccessContext,
  AdminHierarchyMember,
  BannerAudience,
  BannerCtaAction,
  BannerSlot,
  BannerTheme,
  BroadcastBanner,
  ChatbotFaqItem,
  CouponCode,
  ExamCategory,
  PricingPlan,
  SiteSettings,
} from '../types/platform';

export const CONTROL_SHEET_TITLE = 'Score Vault - Website Control';
export const HANDBOOK_DOC_TITLE = 'Score Vault - Admin Handbook & Policies';

export const CONTROL_TABS = {
  guide: 'Start Here',
  plans: 'Plans',
  coupons: 'Coupons',
  announcements: 'Announcements',
  features: 'Features',
  settings: 'Settings',
  faqs: 'FAQs',
  team: 'Team',
} as const;

export interface CreatedGoogleControlBundle {
  sheetId: string;
  sheetUrl: string;
  docId: string;
  docUrl: string;
}

export interface GoogleControlSyncSummary {
  plansUpdated: number;
  couponsUpdated: number;
  announcementsUpdated: number;
  featuresUpdated: number;
  faqsUpdated: number;
  settingsUpdated: number;
  teamUpdated: number;
  policiesUpdated: boolean;
  warnings: string[];
}

function makeSlug(raw: string, prefix: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean ? `${prefix}_${clean}` : `${prefix}_${Date.now().toString(36)}`;
}

function isYes(raw: unknown, fallback = true): boolean {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return fallback;
  if (['no', 'n', 'off', 'false', '0', 'hide', 'hidden', 'paused'].includes(s)) return false;
  if (['yes', 'y', 'on', 'true', '1', 'show', 'live', 'active'].includes(s)) return true;
  return fallback;
}

function toNumber(raw: unknown, fallback = 0): number {
  const cleaned = String(raw ?? '').replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function mapWhereToSlot(raw: string): BannerSlot {
  const s = raw.trim().toLowerCase();
  if (s.includes('popup') || s.includes('welcome') || s.includes('entry')) return 'welcome_ad';
  if (s.includes('corner') || s.includes('bottom') || s.includes('card') || s.includes('float')) return 'floating_offer';
  if (s.includes('alert') || s.includes('urgent')) return 'urgent_alert';
  if (s.includes('spotlight') || s.includes('bell') || s.includes('notice') || s.includes('notification')) return 'promo_spotlight';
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

function mapExamGroupToScope(raw: string): { isAllAccess: boolean; allowedCategories: ExamCategory[]; allowedExams: string[] } {
  const s = raw.trim().toLowerCase();
  if (!s || s === 'all' || s.includes('all exam') || s.includes('everything')) {
    return { isAllAccess: true, allowedCategories: [], allowedExams: [] };
  }
  const allowedCategories: ExamCategory[] = [];
  if (s.includes('bank') || s.includes('sbi') || s.includes('ibps') || s.includes('rrb') || s.includes('rbi')) {
    allowedCategories.push('banking');
  }
  if (s.includes('ssc')) allowedCategories.push('ssc');
  if (s.includes('rail') || s.includes('insur')) allowedCategories.push('railways_insurance');
  if (s.includes('upsc') || s.includes('civil')) allowedCategories.push('upsc_psc');
  if (s.includes('capf')) allowedCategories.push('capf_ac');
  if (s.includes('defen')) allowedCategories.push('defence');
  if (s.includes('state')) allowedCategories.push('state_psc');
  return {
    isAllAccess: allowedCategories.length === 0,
    allowedCategories,
    allowedExams: [],
  };
}

function extractDocId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const m = trimmed.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  if (m?.[1]) return m[1];
  if (/^[a-zA-Z0-9_-]{16,}$/.test(trimmed)) return trimmed;
  return '';
}

export function buildOwnerDocUrl(rawUrlOrId?: string | null): string {
  const id = extractDocId(rawUrlOrId || '');
  const authQ = `authuser=${encodeURIComponent(REQUIRED_WORKSPACE_OWNER_EMAIL)}`;
  if (id) return `https://docs.google.com/document/d/${encodeURIComponent(id)}/edit?${authQ}`;
  return `https://docs.google.com/document/?${authQ}`;
}

export function buildOwnerControlSheetUrl(rawUrlOrId?: string | null): string {
  const id = extractDriveOrSheetId(rawUrlOrId || '');
  const authQ = `authuser=${encodeURIComponent(REQUIRED_WORKSPACE_OWNER_EMAIL)}`;
  if (id) return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit?${authQ}`;
  return `https://docs.google.com/spreadsheets/?${authQ}`;
}

async function googleFetchJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  assertWorkspaceOwnerSession();
  const token = getWorkspaceAccessToken();
  if (!token) throw new WorkspaceAuthExpiredError();

  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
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

async function googleFetchText(url: string): Promise<string> {
  assertWorkspaceOwnerSession();
  const token = getWorkspaceAccessToken();
  if (!token) throw new WorkspaceAuthExpiredError();
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) throw new WorkspaceAuthExpiredError();
  if (!res.ok) throw new Error(`Could not read Google Doc (${res.status}).`);
  return res.text();
}

function buildHandbookHtml(siteSettings: SiteSettings): string {
  const terms = (siteSettings.policyTermsNote || 'Use Score Vault for your personal exam preparation. Do not share accounts or copy paid questions.').replace(/</g, '&lt;');
  const privacy = (siteSettings.policyPrivacyNote || 'We only use your email and name to save your test scores, active passes, and send important exam updates.').replace(/</g, '&lt;');
  const refund = (siteSettings.policyRefundNote || 'Digital exam passes are activated immediately after payment. For wrong or duplicate payments, contact support within 48 hours.').replace(/</g, '&lt;');
  const brand = (siteSettings.siteTitle || 'Score Vault').replace(/</g, '&lt;');

  return `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
  <h1 style="color: #1e3a8a;">${brand} — Admin Handbook &amp; Policies</h1>
  <p><b>Welcome!</b> Any new admin can learn how to run ${brand} in 2 minutes using this page.</p>

  <h2 style="color: #1e3a8a;">How ${brand} Works (4 Simple Rules)</h2>
  <ol>
    <li><b>Questions &amp; Exams:</b> Each exam (like SBI Clerk, SBI PO, SBI CPO) has its <b>own separate Google Sheet and Drive folder</b>. Never mix two exams in one file.</li>
    <li><b>Plans, Coupons, Offers, Refer &amp; Earn, Contact, FAQs:</b> Edit these directly inside the <b>Score Vault - Website Control</b> Google Sheet.</li>
    <li><b>Terms, Privacy &amp; Refund Policies:</b> Edit the text under the headings below. Keep the headings the same so syncing finds them.</li>
    <li><b>Make Changes Live:</b> After editing any Google file, open ${brand} Admin → click <b>Sync Everything From Google</b>.</li>
  </ol>

  <hr />
  <h2 style="color: #059669;">TERMS</h2>
  <p>${terms}</p>

  <h2 style="color: #059669;">PRIVACY</h2>
  <p>${privacy}</p>

  <h2 style="color: #059669;">REFUND</h2>
  <p>${refund}</p>
</body>
</html>`;
}

async function createGoogleDocFromHtml(title: string, html: string): Promise<{ id: string; url: string }> {
  assertWorkspaceOwnerSession();
  const token = getWorkspaceAccessToken();
  if (!token) throw new WorkspaceAuthExpiredError();

  const boundary = `sv_doc_${Date.now()}`;
  const metadata = JSON.stringify({
    name: title,
    mimeType: 'application/vnd.google-apps.document',
  });
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    '',
    html,
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );
    if (res.status === 401) {
      disconnectGoogleWorkspace();
      throw new WorkspaceAuthExpiredError();
    }
    if (!res.ok) {
      let msg = `Could not create Google Doc (${res.status}).`;
      try {
        const err = await res.json();
        if (err?.error?.message) msg = String(err.error.message);
      } catch {
        // keep fallback
      }
      if (res.status === 403 && /insufficient authentication scopes|insufficient permission/i.test(msg)) {
        markWorkspaceConsentNeeded();
        disconnectGoogleWorkspace(false);
        throw new WorkspaceAuthExpiredError(
          `Missing Drive permission. Reconnect ${REQUIRED_WORKSPACE_OWNER_EMAIL} and approve all checkboxes.`
        );
      }
      throw new Error(msg);
    }
    const data = (await res.json()) as { id: string; webViewLink?: string };
    return {
      id: data.id,
      url: data.webViewLink || buildOwnerDocUrl(data.id),
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Creating Google Doc timed out. Check your internet and retry.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Creates BOTH:
 * 1) "Score Vault - Website Control" (plain-English Google Sheet with 6 simple tabs)
 * 2) "Score Vault - Admin Handbook & Policies" (plain-English Google Doc)
 * Pre-filled with current live website data so nothing is blank or confusing.
 */
export async function createGoogleControlFiles(params: {
  siteSettings: SiteSettings;
  pricingPlans: PricingPlan[];
  coupons: CouponCode[];
  banners: BroadcastBanner[];
  hierarchyMembers?: AdminHierarchyMember[];
}): Promise<CreatedGoogleControlBundle> {
  const { siteSettings, pricingPlans, coupons, banners, hierarchyMembers = [] } = params;

  // 1. Create the Google Control Sheet
  const createdSheet = await googleFetchJson<{
    spreadsheetId: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: CONTROL_SHEET_TITLE,
        locale: 'en_US',
        timeZone: 'Asia/Kolkata',
      },
      sheets: [
        { properties: { title: CONTROL_TABS.guide, gridProperties: { frozenRowCount: 1, columnCount: 3, rowCount: 30 } } },
        { properties: { title: CONTROL_TABS.plans, gridProperties: { frozenRowCount: 1, columnCount: 6, rowCount: 60 } } },
        { properties: { title: CONTROL_TABS.coupons, gridProperties: { frozenRowCount: 1, columnCount: 8, rowCount: 100 } } },
        { properties: { title: CONTROL_TABS.announcements, gridProperties: { frozenRowCount: 1, columnCount: 6, rowCount: 60 } } },
        { properties: { title: CONTROL_TABS.features, gridProperties: { frozenRowCount: 1, columnCount: 3, rowCount: 50 } } },
        { properties: { title: CONTROL_TABS.settings, gridProperties: { frozenRowCount: 1, columnCount: 3, rowCount: 80 } } },
        { properties: { title: CONTROL_TABS.faqs, gridProperties: { frozenRowCount: 1, columnCount: 3, rowCount: 100 } } },
        { properties: { title: CONTROL_TABS.team, gridProperties: { frozenRowCount: 1, columnCount: 5, rowCount: 40 } } },
      ],
    }),
  });

  const sheetId = createdSheet.spreadsheetId;
  const tabIds = (createdSheet.sheets || []).map((s) => s.properties?.sheetId ?? 0);

  // Build simple pre-filled rows from existing website data
  const planRows: string[][] = [
    ['Name', 'Price (Rs)', 'Days', 'Short Note', 'Exam Group', 'On/Off'],
    ...(pricingPlans.length > 0
      ? pricingPlans.map((p) => [
          p.title,
          String(p.priceINR),
          String(p.validityDays),
          p.description || `${p.title} pass`,
          p.accessScope?.isAllAccess ? 'All Exams' : (p.accessScope?.allowedCategories || []).join(', ') || 'All Exams',
          p.isActive ? 'On' : 'Off',
        ])
      : [['Example Banking Pass', '199', '90', 'Full banking mock tests', 'Banking', 'Off']]),
  ];

  const couponRows: string[][] = [
    ['Code', 'Type (Percent or Flat)', 'Amount', 'Min Bill (Rs)', 'Max Uses', 'Expiry Date', 'Note', 'On/Off'],
    ...(coupons.length > 0
      ? coupons.map((c) => [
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

  const bannerRows: string[][] = [
    ['Where to Show', 'Title', 'Message', 'Button Text', 'Coupon Code', 'On/Off'],
    ...(banners.length > 0
      ? banners.map((b) => [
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

  const featureRows: string[][] = [
    ['Feature', 'On/Off', 'Simple Hint'],
    ['Daily Quiz', siteSettings.dailyQuizEnabled !== false ? 'On' : 'Off', 'Short daily quiz card on home page'],
    ['Test Calendar', siteSettings.calendarEnabled !== false ? 'On' : 'Off', 'Upcoming exam date calendar'],
    ['Leaderboard', siteSettings.leaderboardEnabled !== false ? 'On' : 'Off', 'Student rank table'],
    ['Paid Passes Page', siteSettings.passesEnabled !== false ? 'On' : 'Off', 'Shows pass plans & checkout'],
    ['Doubt Solver', siteSettings.doubtSolverEnabled !== false ? 'On' : 'Off', 'Question help section'],
    ['Help Bot', siteSettings.chatbotEnabled !== false ? 'On' : 'Off', 'Quick FAQ chat button'],
    ['Mistake Vault', siteSettings.mistakeVaultEnabled !== false ? 'On' : 'Off', 'Saved wrong questions notebook'],
    ['Friends', siteSettings.friendsEnabled !== false ? 'On' : 'Off', 'Compare progress with friends'],
    ['Memory Games', siteSettings.activeRecallEnabled !== false ? 'On' : 'Off', 'Flashcards & active recall'],
    ['Daily Sprint', siteSettings.dailySprintEnabled !== false ? 'On' : 'Off', 'Fast practice sprint mode'],
    ['Focus Room', siteSettings.focusVaultEnabled !== false ? 'On' : 'Off', 'Study timer room'],
    ['Donations', siteSettings.donationsEnabled !== false ? 'On' : 'Off', 'Optional support button'],
    ['FAQ Helper', siteSettings.faqDrawerEnabled !== false ? 'On' : 'Off', 'Common questions drawer'],
    ['Ask Question Box', siteSettings.queryWidgetEnabled !== false ? 'On' : 'Off', 'Student support message box'],
    ['Notifications Bell', siteSettings.notificationsEnabled !== false ? 'On' : 'Off', 'Top bar alerts bell'],
    ['Feedback Button', siteSettings.showSidebarFeedbackButton !== false ? 'On' : 'Off', 'Sidebar feedback link'],
    ['Points & Levels', siteSettings.gamificationEnabled !== false ? 'On' : 'Off', 'XP track & levels'],
    ['Convert Points to Cash', siteSettings.pointsToCashEnabled ? 'On' : 'Off', 'Let points discount passes'],
    ['Free Sample Test', siteSettings.freeSampleEnabled !== false ? 'On' : 'Off', 'Always-free sample mock'],
    ['Razorpay Payments', siteSettings.razorpayEnabled !== false ? 'On' : 'Off', 'Online card/UPI checkout'],
    ['Manual QR Payments', siteSettings.manualQrModeEnabled ? 'On' : 'Off', 'Scan UPI QR + enter UTR'],
    ['Maintenance Mode', siteSettings.maintenanceMode ? 'On' : 'Off', 'On hides site temporarily'],
  ];

  const settingsRows: string[][] = [
    ['Setting', 'Value', 'Simple Hint'],
    ['Website Name', siteSettings.siteTitle || 'Score Vault', 'Shown in header and titles'],
    ['Home Headline', siteSettings.heroHeadline || '', 'Big title on homepage'],
    ['Home Subtitle', siteSettings.heroSubtitle || '', 'Short description under headline'],
    ['Home Button Text', siteSettings.heroCtaLabel || '', 'Main button text on homepage'],
    ['Footer Note', siteSettings.footerDisclaimer || '', 'Small disclaimer at bottom'],
    ['Top Message', siteSettings.announcementText || '', 'Short notice bar at top'],
    ['Show Top Message', siteSettings.showAnnouncement ? 'Yes' : 'No', 'Type Yes or No'],
    ['Refer & Earn On/Off', siteSettings.referralEnabled ? 'On' : 'Off', 'Type On or Off'],
    ['Your Reward (Rs)', String(siteSettings.referralReferrerRewardInr ?? 0), 'Rupees earned by referrer'],
    ['Friend Reward (Rs)', String(siteSettings.referralFriendRewardInr ?? 0), 'Rupees given to new friend'],
    ['Points per Referral', String(siteSettings.referralRewardPoints ?? 0), 'Bonus points earned'],
    ['Points per Test', String(siteSettings.pointsPerTestCompletion ?? 20), 'Points after finishing a test'],
    ['Pass Bonus Points', String(siteSettings.pointsPassBonus ?? 30), 'Extra points for clearing cutoff'],
    ['Points per Correct', String(siteSettings.pointsPerCorrectAnswer ?? 2), 'Points for each right answer'],
    ['Min Pass Percent', String(siteSettings.minPassPercentage ?? 50), 'Cutoff % for pass bonus'],
    ['QR Payee Name', siteSettings.manualQrPayeeName || '', 'Name shown above manual QR'],
    ['QR UPI ID', siteSettings.manualQrUpiId || '', 'UPI ID for manual QR payments'],
    ['Support Email', siteSettings.supportEmail || REQUIRED_WORKSPACE_OWNER_EMAIL, 'Shown on Help & Contact page'],
    ['Support Phone', siteSettings.supportPhone || '', 'Optional phone number'],
    ['Support Hours', siteSettings.supportHours || '9 AM – 8 PM', 'When you reply to students'],
    ['Website Link', siteSettings.publicWebsiteUrl || '', 'Full https:// link'],
    ['WhatsApp Link', siteSettings.socialWhatsappUrl || '', 'Full https:// link'],
    ['Telegram Link', siteSettings.socialTelegramUrl || '', 'Full https:// link'],
    ['YouTube Link', siteSettings.socialYouTubeUrl || '', 'Full https:// link'],
    ['Instagram Link', siteSettings.socialInstagramUrl || '', 'Full https:// link'],
    ['Facebook Link', siteSettings.socialFacebookUrl || '', 'Full https:// link'],
    ['Twitter Link', siteSettings.socialTwitterUrl || '', 'Full https:// link'],
    ['LinkedIn Link', siteSettings.socialLinkedInUrl || '', 'Full https:// link'],
    ['Business Name', siteSettings.businessBrandName || '', 'Legal brand name on receipts'],
    ['Owner Name', siteSettings.businessProprietor || '', 'Proprietor name on legal page'],
    ['Business Address', siteSettings.businessAddress || '', 'Office address on legal page'],
  ];

  const existingFaqs = Array.isArray(siteSettings.chatbotFaqs) ? siteSettings.chatbotFaqs : [];
  const faqRows: string[][] = [
    ['Question', 'Answer', 'On/Off'],
    ...(existingFaqs.length > 0
      ? existingFaqs.map((f) => [f.question, f.answer, f.isActive ? 'On' : 'Off'])
      : [
          ['How do I start a free test?', 'Sign in and click any Free Test inside your exam folder.', 'On'],
          ['How long does my pass last?', 'Each pass shows its exact validity days on the Plans page.', 'On'],
        ]),
  ];

  const teamRows: string[][] = [
    ['Email', 'Name', 'Role', 'Level (1 to 3)', 'On/Off'],
    ...(hierarchyMembers.length > 0
      ? hierarchyMembers.map((m) => [
          m.email,
          m.displayName,
          m.roleTitle,
          String(m.level),
          m.isActive ? 'On' : 'Off',
        ])
      : [['helper@example.com', 'Example Helper', 'Question Manager', '3', 'Off']]),
  ];

  const guideRows: string[][] = [
    ['Tab Name', 'What You Control Here', 'After Editing'],
    ['Plans', 'Pass names, prices (Rs), validity days, and exam group.', 'Admin → click Sync From Google'],
    ['Coupons', 'Discount codes (Percent or Flat), limits, and expiry dates.', 'Admin → click Sync From Google'],
    ['Announcements', 'Top bar messages, welcome popups, alerts, and spotlight cards.', 'Admin → click Sync From Google'],
    ['Features', 'Turn any website feature On or Off (Quiz, Calendar, Payments, etc.).', 'Admin → click Sync From Google'],
    ['Settings', 'Website text, Refer & Earn, Points, QR UPI ID, Contact, Social & Business info.', 'Admin → click Sync From Google'],
    ['FAQs', 'Common student questions & answers on the Help page.', 'Admin → click Sync From Google'],
    ['Team', 'Admin teammates (Email, Name, Role, Level 1–3, On/Off). Owner-only sync.', 'Admin → click Sync From Google'],
    ['Exam Sheets', 'Each exam (SBI Clerk, SBI PO, etc.) has its OWN separate Sheet & Drive folder.', 'Admin → Exams tab'],
    ['Handbook Doc', 'Terms, Privacy, and Refund policy text in Google Docs.', 'Admin → click Open on Google Docs'],
  ];

  await googleFetchJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: `'${CONTROL_TABS.guide}'!A1`, values: guideRows },
          { range: `'${CONTROL_TABS.plans}'!A1`, values: planRows },
          { range: `'${CONTROL_TABS.coupons}'!A1`, values: couponRows },
          { range: `'${CONTROL_TABS.announcements}'!A1`, values: bannerRows },
          { range: `'${CONTROL_TABS.features}'!A1`, values: featureRows },
          { range: `'${CONTROL_TABS.settings}'!A1`, values: settingsRows },
          { range: `'${CONTROL_TABS.faqs}'!A1`, values: faqRows },
          { range: `'${CONTROL_TABS.team}'!A1`, values: teamRows },
        ],
      }),
    }
  );

  // Clean bold blue header row across all tabs
  try {
    await googleFetchJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: tabIds.map((sid) => ({
            repeatCell: {
              range: { sheetId: sid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 8 },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.118, green: 0.227, blue: 0.541 },
                  textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
                },
              },
              fields: 'userEnteredFormat(backgroundColor,textFormat)',
            },
          })),
        }),
      }
    );
  } catch {
    // Non-fatal cosmetic formatting
  }

  // 2. Create the plain-English Google Doc Handbook & Policies
  const doc = await createGoogleDocFromHtml(HANDBOOK_DOC_TITLE, buildHandbookHtml(siteSettings));

  // 3. Grant prajwal.gkvk@gmail.com Editor access to both files
  await Promise.allSettled([
    ensureCoOwnerEditorAccess(sheetId),
    ensureCoOwnerEditorAccess(doc.id),
  ]);

  return {
    sheetId,
    sheetUrl: buildOwnerControlSheetUrl(sheetId),
    docId: doc.id,
    docUrl: buildOwnerDocUrl(doc.id),
  };
}

function parseHandbookPolicies(plainText: string): {
  terms?: string;
  privacy?: string;
  refund?: string;
} {
  const clean = plainText.replace(/\r\n/g, '\n');
  const extractSection = (label: string): string | undefined => {
    const regex = new RegExp(`^\\s*${label}\\s*$\\n([\\s\\S]*?)(?=^\\s*(?:TERMS|PRIVACY|REFUND)\\s*$|(?![\\s\\S]))`, 'im');
    const m = clean.match(regex);
    if (!m?.[1]) return undefined;
    const text = m[1].trim().replace(/\n{3,}/g, '\n\n').slice(0, 1200);
    return text.length >= 10 ? text : undefined;
  };
  return {
    terms: extractSection('TERMS'),
    privacy: extractSection('PRIVACY'),
    refund: extractSection('REFUND'),
  };
}

/**
 * Syncs Plans, Coupons, Announcements, Settings/Refer & Earn, FAQs, and Policy Docs
 * directly from the owner's Google Control Sheet + Google Handbook Doc into Firestore.
 */
export async function syncAllFromGoogleControl(params: {
  controlSheetUrlOrId?: string;
  handbookDocUrlOrId?: string;
  currentSettings: SiteSettings;
  existingPlans: PricingPlan[];
  existingCoupons: CouponCode[];
  existingBanners: BroadcastBanner[];
  actor?: AdminAccessContext;
  existingMembers?: AdminHierarchyMember[];
}): Promise<GoogleControlSyncSummary> {
  const summary: GoogleControlSyncSummary = {
    plansUpdated: 0,
    couponsUpdated: 0,
    announcementsUpdated: 0,
    featuresUpdated: 0,
    faqsUpdated: 0,
    settingsUpdated: 0,
    teamUpdated: 0,
    policiesUpdated: false,
    warnings: [],
  };

  const sheetId = extractDriveOrSheetId(params.controlSheetUrlOrId || '');
  const { updatedAt: _omitUpdatedAt, ...baseSettings } = params.currentSettings;
  void _omitUpdatedAt;
  const nextSettings: Omit<SiteSettings, 'updatedAt'> = {
    ...baseSettings,
  };
  let shouldSaveSettings = false;

  if (sheetId) {
    const ranges = [
      CONTROL_TABS.plans,
      CONTROL_TABS.coupons,
      CONTROL_TABS.announcements,
      CONTROL_TABS.settings,
      CONTROL_TABS.faqs,
    ]
      .map((t) => `ranges=${encodeURIComponent(`'${t}'!A1:H100`)}`)
      .join('&');

    const batch = await googleFetchJson<{
      valueRanges?: Array<{ range?: string; values?: string[][] }>;
    }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${ranges}`
    );
    const vr = batch.valueRanges || [];

    const existingPlanByTitle = new Map(
      params.existingPlans.map((p) => [p.title.trim().toLowerCase(), p])
    );
    const existingCouponByCode = new Map(
      params.existingCoupons.map((c) => [c.code.trim().toUpperCase(), c])
    );
    const existingBannerByTitle = new Map(
      params.existingBanners.map((b) => [b.title.trim().toLowerCase(), b])
    );

    // 1. Plans
    const planRows = (vr[0]?.values || []).slice(1);
    for (let i = 0; i < planRows.length; i += 1) {
      const r = planRows[i] || [];
      const name = String(r[0] || '').trim();
      const price = toNumber(r[1], 0);
      const days = Math.max(1, Math.floor(toNumber(r[2], 30)));
      const note = String(r[3] || '').trim();
      const group = String(r[4] || 'All Exams').trim();
      const active = isYes(r[5], true);
      if (!name || price <= 0) continue;
      if (name.toLowerCase().startsWith('example ') && !active) continue;

      const match = existingPlanByTitle.get(name.toLowerCase());
      const scope = mapExamGroupToScope(group);
      try {
        await savePricingPlan({
          id: match?.id || makeSlug(name, 'plan'),
          title: name,
          description: note.length >= 5 ? note : `${name} access pass`,
          priceINR: Math.max(1, Math.round(price)),
          validityDays: days,
          isActive: active,
          sortOrder: match?.sortOrder ?? i + 1,
          passType: scope.isAllAccess
            ? 'all_access'
            : scope.allowedCategories.length > 1
            ? 'combo'
            : 'full_category',
          highlights: match?.highlights || [],
          accessScope: {
            isAllAccess: scope.isAllAccess,
            allowedCategories: scope.allowedCategories,
            allowedExams: scope.allowedExams,
          },
          ...(match?.badgeText ? { badgeText: match.badgeText } : {}),
        });
        summary.plansUpdated += 1;
      } catch (err) {
        summary.warnings.push(`Plan "${name}": ${err instanceof Error ? err.message : 'skipped'}`);
      }
    }

    // 2. Coupons
    const couponRows = (vr[1]?.values || []).slice(1);
    for (const r of couponRows) {
      const code = String(r[0] || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const typeRaw = String(r[1] || 'Percent').trim().toLowerCase();
      const amount = toNumber(r[2], 0);
      const minBill = Math.max(0, Math.floor(toNumber(r[3], 0)));
      const maxUses = Math.max(0, Math.floor(toNumber(r[4], 0)));
      const expiry = String(r[5] || '').trim();
      const note = String(r[6] || '').trim();
      const active = isYes(r[7], true);
      if (code.length < 3 || amount <= 0) continue;
      if (note.toLowerCase().startsWith('example ') && !active) continue;

      const match = existingCouponByCode.get(code);
      try {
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
        summary.couponsUpdated += 1;
      } catch (err) {
        summary.warnings.push(`Coupon "${code}": ${err instanceof Error ? err.message : 'skipped'}`);
      }
    }

    // 3. Announcements
    const bannerRows = (vr[2]?.values || []).slice(1);
    for (let i = 0; i < bannerRows.length; i += 1) {
      const r = bannerRows[i] || [];
      const where = String(r[0] || 'Top Bar').trim();
      const title = String(r[1] || '').trim();
      const message = String(r[2] || '').trim();
      const btnText = String(r[3] || 'View Passes').trim();
      const code = String(r[4] || '').trim();
      const active = isYes(r[5], true);
      if (title.length < 2) continue;
      if (title.toLowerCase() === 'welcome offer' && !active) continue;

      const match = existingBannerByTitle.get(title.toLowerCase());
      try {
        await upsertBroadcastBanner({
          id: match?.id,
          slot: mapWhereToSlot(where),
          title,
          message: message || title,
          ctaLabel: btnText,
          ctaAction: mapButtonAction(btnText),
          highlightCode: code,
          theme: (match?.theme || 'royal') as BannerTheme,
          audience: (match?.audience || 'all') as BannerAudience,
          priority: match?.priority ?? (10 + i),
          isActive: active,
          dismissible: match?.dismissible ?? true,
        });
        summary.announcementsUpdated += 1;
      } catch (err) {
        summary.warnings.push(`Announcement "${title}": ${err instanceof Error ? err.message : 'skipped'}`);
      }
    }

    // 4. Settings & Refer / Points / Contact / Brand / QR
    const settingRows = (vr[3]?.values || []).slice(1);
    for (const r of settingRows) {
      const label = String(r[0] || '').trim().toLowerCase();
      const val = String(r[1] ?? '').trim();
      if (!label) continue;
      if (label === 'website name' && val) {
        nextSettings.siteTitle = val.slice(0, 80);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'home headline' && val) {
        nextSettings.heroHeadline = val.slice(0, 160);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'home subtitle' && val) {
        nextSettings.heroSubtitle = val.slice(0, 400);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'home button text') {
        nextSettings.heroCtaLabel = val.slice(0, 60);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'footer note') {
        nextSettings.footerDisclaimer = val.slice(0, 300);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'top message') {
        nextSettings.announcementText = val.slice(0, 220);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'show top message') {
        nextSettings.showAnnouncement = isYes(val, false);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label.includes('refer & earn')) {
        nextSettings.referralEnabled = isYes(val, true);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label.includes('your reward') || label.includes('friend reward')) {
        const inr = Math.max(0, Math.round(toNumber(val, 0)));
        const rate = Math.max(1, Number(nextSettings.pointsPerCashUnit) || 10);
        const unit = Math.max(1, Number(nextSettings.rupeesPerCashUnit) || 1);
        nextSettings.referralReferrerRewardInr = inr;
        nextSettings.referralFriendRewardInr = inr;
        nextSettings.referralRewardPoints = Math.round((inr * rate) / unit);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label.includes('points per referral')) {
        const pts = Math.max(0, Math.round(toNumber(val, 0)));
        const rate = Math.max(1, Number(nextSettings.pointsPerCashUnit) || 10);
        const unit = Math.max(1, Number(nextSettings.rupeesPerCashUnit) || 1);
        const inr = Math.floor((pts * unit) / rate);
        nextSettings.referralRewardPoints = pts;
        nextSettings.referralReferrerRewardInr = inr;
        nextSettings.referralFriendRewardInr = inr;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'points per test') {
        nextSettings.pointsPerTestCompletion = Math.max(0, Math.round(toNumber(val, 20)));
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'pass bonus points') {
        nextSettings.pointsPassBonus = Math.max(0, Math.round(toNumber(val, 30)));
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'points per correct') {
        nextSettings.pointsPerCorrectAnswer = Math.max(0, Math.round(toNumber(val, 2)));
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'min pass percent') {
        nextSettings.minPassPercentage = Math.max(0, Math.min(100, Math.round(toNumber(val, 50))));
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'qr payee name') {
        nextSettings.manualQrPayeeName = val.slice(0, 80);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'qr upi id') {
        nextSettings.manualQrUpiId = val.slice(0, 100);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'support email') {
        nextSettings.supportEmail = val.slice(0, 120);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'support phone') {
        nextSettings.supportPhone = val.slice(0, 40);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'support hours') {
        nextSettings.supportHours = val.slice(0, 80);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'website link') {
        nextSettings.publicWebsiteUrl = val;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'whatsapp link') {
        nextSettings.socialWhatsappUrl = val;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'telegram link') {
        nextSettings.socialTelegramUrl = val;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'youtube link') {
        nextSettings.socialYouTubeUrl = val;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'instagram link') {
        nextSettings.socialInstagramUrl = val;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'facebook link') {
        nextSettings.socialFacebookUrl = val;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'twitter link') {
        nextSettings.socialTwitterUrl = val;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'linkedin link') {
        nextSettings.socialLinkedInUrl = val;
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'business name') {
        nextSettings.businessBrandName = val.slice(0, 120);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'owner name') {
        nextSettings.businessProprietor = val.slice(0, 100);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'business address') {
        nextSettings.businessAddress = val.slice(0, 260);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      } else if (label === 'maintenance mode') {
        nextSettings.maintenanceMode = isYes(val, false);
        shouldSaveSettings = true;
        summary.settingsUpdated += 1;
      }
    }

    // 4b. Optional "Features" tab (gracefully skipped on older 6-tab sheets)
    try {
      const featBatch = await googleFetchJson<{
        valueRanges?: Array<{ values?: string[][] }>;
      }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?ranges=${encodeURIComponent(`'${CONTROL_TABS.features}'!A1:C50`)}`
      );
      const featRows = (featBatch.valueRanges?.[0]?.values || []).slice(1);
      const featureKeyMap: Record<string, keyof Omit<SiteSettings, 'updatedAt'>> = {
        'daily quiz': 'dailyQuizEnabled',
        'test calendar': 'calendarEnabled',
        leaderboard: 'leaderboardEnabled',
        'paid passes page': 'passesEnabled',
        'doubt solver': 'doubtSolverEnabled',
        'help bot': 'chatbotEnabled',
        'mistake vault': 'mistakeVaultEnabled',
        friends: 'friendsEnabled',
        'memory games': 'activeRecallEnabled',
        'daily sprint': 'dailySprintEnabled',
        'focus room': 'focusVaultEnabled',
        donations: 'donationsEnabled',
        'faq helper': 'faqDrawerEnabled',
        'ask question box': 'queryWidgetEnabled',
        'notifications bell': 'notificationsEnabled',
        'feedback button': 'showSidebarFeedbackButton',
        'points & levels': 'gamificationEnabled',
        'convert points to cash': 'pointsToCashEnabled',
        'free sample test': 'freeSampleEnabled',
        'razorpay payments': 'razorpayEnabled',
        'manual qr payments': 'manualQrModeEnabled',
        'maintenance mode': 'maintenanceMode',
      };
      for (const r of featRows) {
        const label = String(r[0] || '').trim().toLowerCase();
        const key = featureKeyMap[label];
        if (!key) continue;
        (nextSettings as Record<string, unknown>)[key] = isYes(r[1], true);
        shouldSaveSettings = true;
        summary.featuresUpdated += 1;
      }
    } catch {
      // Older sheet without Features tab — ignore silently
    }

    // 4c. Optional "Team" tab (synced ONLY when an Owner runs sync)
    if (params.actor?.isRootOwner) {
      try {
        const teamBatch = await googleFetchJson<{
          valueRanges?: Array<{ values?: string[][] }>;
        }>(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?ranges=${encodeURIComponent(`'${CONTROL_TABS.team}'!A1:E50`)}`
        );
        const teamRows = (teamBatch.valueRanges?.[0]?.values || []).slice(1);
        const byEmail = new Map(
          (params.existingMembers || []).map((m) => [m.email.trim().toLowerCase(), m])
        );
        for (const r of teamRows) {
          const email = String(r[0] || '').trim().toLowerCase();
          const name = String(r[1] || '').trim();
          const role = String(r[2] || 'Admin').trim();
          const rawLevel = Math.round(toNumber(r[3], 3));
          const active = isYes(r[4], true);
          if (!email || email === 'helper@example.com' || email.endsWith('@example.com')) continue;
          if (!/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/.test(email)) {
            summary.warnings.push(`Skipped invalid email "${email}" in Team tab.`);
            continue;
          }
          if (email === REQUIRED_WORKSPACE_OWNER_EMAIL || email === params.actor.email.toLowerCase()) {
            continue;
          }
          const existing = byEmail.get(email) || null;
          const level = Math.max(1, Math.min(3, rawLevel)) as 1 | 2 | 3;
          try {
            await upsertAdminHierarchyMember({
              actor: params.actor,
              email,
              displayName: name || existing?.displayName || email.split('@')[0],
              roleTitle: role || existing?.roleTitle || 'Helper Admin',
              targetLevel: existing ? (existing.level as 0 | 1 | 2 | 3) : level,
              permissions: existing?.permissions || ['view_overview', 'manage_questions'],
              driveAccessLevel: existing?.driveAccessLevel || 'view',
              isActive: active,
              existingMember: existing,
            });
            summary.teamUpdated += 1;
          } catch (err) {
            summary.warnings.push(`Team "${email}": ${err instanceof Error ? err.message : 'skipped'}`);
          }
        }
      } catch {
        // Older sheet without Team tab — ignore silently
      }
    }

    // 5. FAQs
    const faqRows = (vr[4]?.values || []).slice(1);
    const parsedFaqs: ChatbotFaqItem[] = [];
    for (let i = 0; i < faqRows.length; i += 1) {
      const r = faqRows[i] || [];
      const q = String(r[0] || '').trim();
      const a = String(r[1] || '').trim();
      const active = isYes(r[2], true);
      if (q.length < 3 || a.length < 3) continue;
      parsedFaqs.push({
        id: makeSlug(q, `faq_${i + 1}`),
        question: q.slice(0, 200),
        answer: a.slice(0, 600),
        keywords: q
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((w) => w.length >= 3)
          .slice(0, 8),
        isActive: active,
      });
    }
    if (parsedFaqs.length > 0) {
      nextSettings.chatbotFaqs = parsedFaqs;
      shouldSaveSettings = true;
      summary.faqsUpdated = parsedFaqs.length;
    }
  }

  // 6. Google Doc Handbook & Policies
  const docId = extractDocId(params.handbookDocUrlOrId || '');
  if (docId) {
    try {
      const plain = await googleFetchText(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(docId)}/export?mimeType=text/plain`
      );
      const policies = parseHandbookPolicies(plain);
      if (policies.terms) {
        nextSettings.policyTermsNote = policies.terms;
        shouldSaveSettings = true;
        summary.policiesUpdated = true;
      }
      if (policies.privacy) {
        nextSettings.policyPrivacyNote = policies.privacy;
        shouldSaveSettings = true;
        summary.policiesUpdated = true;
      }
      if (policies.refund) {
        nextSettings.policyRefundNote = policies.refund;
        shouldSaveSettings = true;
        summary.policiesUpdated = true;
      }
    } catch (err) {
      summary.warnings.push(`Handbook Doc: ${err instanceof Error ? err.message : 'could not read'}`);
    }
  }

  if (shouldSaveSettings) {
    await saveSiteSettings(nextSettings);
  }

  return summary;
}
