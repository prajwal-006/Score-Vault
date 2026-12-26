import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { GoogleGenAI } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import * as webPush from 'web-push';
import Razorpay from 'razorpay';
import { FieldValue, getFirestore as getAdminFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase projectId & databaseId (verifyIdToken, AppCheck verifyToken & caller-token REST require NO IAM)
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
  projectId: string;
  firestoreDatabaseId?: string;
};
const FIRESTORE_DB_ID =
  firebaseConfig.firestoreDatabaseId?.trim() || '(default)';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);
const adminAppCheck = getAppCheck(adminApp);

const SERVER_DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  'mailinator.com',
  'mailinator.net',
  'mailinator.org',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'tempmailo.com',
  '10minutemail.com',
  '10minutemail.net',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'trashmail.com',
  'trashmail.net',
  'getnada.com',
  'nada.email',
  'dispostable.com',
  'fakeinbox.com',
  'maildrop.cc',
  'throwawaymail.com',
  'mintemail.com',
  'mohmal.com',
  'emailondeck.com',
  'tempail.com',
  'burnermail.io',
  'mailnesia.com',
  'tmpmail.org',
  'tmpmail.net',
  'crazymailing.com',
  'mytemp.email',
  'inboxkitten.com',
  'moakt.com',
]);

function isDisposableEmailServer(email?: string): boolean {
  if (!email) return false;
  const atIdx = email.lastIndexOf('@');
  if (atIdx < 0) return false;
  const domain = email.slice(atIdx + 1).trim().toLowerCase();
  if (!domain) return false;
  if (SERVER_DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  for (const blocked of SERVER_DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

function isAppCheckEnforced(): boolean {
  return process.env.ENFORCE_APP_CHECK === 'true';
}

async function verifyAppCheckMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = req.header('X-Firebase-AppCheck')?.trim();
  if (token) {
    try {
      await adminAppCheck.verifyToken(token);
      next();
      return;
    } catch {
      res.status(401).json({
        error: 'App verification failed (invalid X-Firebase-AppCheck token).',
      });
      return;
    }
  }
  if (isAppCheckEnforced()) {
    res.status(401).json({
      error: 'Missing X-Firebase-AppCheck verification header.',
    });
    return;
  }
  next();
}

function buildRateLimitKey(req: Request): string {
  const rawIp = req.ip || req.socket.remoteAddress || '127.0.0.1';
  const ip = ipKeyGenerator(rawIp);
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ') && authHeader.length > 20) {
    const tokenHash = crypto
      .createHash('sha256')
      .update(authHeader.slice(7, 128))
      .digest('hex')
      .slice(0, 16);
    return `${ip}:${tokenHash}`;
  }
  return ip;
}

const testStartRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: buildRateLimitKey,
  message: {
    error: 'Too many test start requests from this session. Please wait a few minutes and try again.',
  },
});

const paymentOrderRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: buildRateLimitKey,
  message: {
    error: 'Too many checkout requests detected. Please wait a few minutes before retrying.',
  },
});

const examApiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: buildRateLimitKey,
  message: {
    error: 'Rate limit exceeded for exam session requests. Please slow down.',
  },
});

const translateRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 80,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: buildRateLimitKey,
  message: {
    error: 'Too many translation requests. Please wait a moment and try again.',
  },
});

const locationRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: buildRateLimitKey,
  message: {
    error: 'Too many location requests. Please wait a moment and try again.',
  },
});

// Strict per-user cap: max 3 active test starts per user per rolling hour
const userHourlyTestStarts = new Map<string, number[]>();
const ONE_HOUR_MS = 60 * 60 * 1000;
const MAX_ACTIVE_TEST_STARTS_PER_HOUR = 3;

function consumeHourlyTestStartQuota(uid: string): { allowed: boolean; remaining: number } {
  const now = Date.now();
  if (userHourlyTestStarts.size > 2000) {
    for (const [key, timestamps] of userHourlyTestStarts.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < ONE_HOUR_MS);
      if (fresh.length === 0) userHourlyTestStarts.delete(key);
      else userHourlyTestStarts.set(key, fresh);
    }
  }
  const recent = (userHourlyTestStarts.get(uid) || []).filter((ts) => now - ts < ONE_HOUR_MS);
  if (recent.length >= MAX_ACTIVE_TEST_STARTS_PER_HOUR) {
    userHourlyTestStarts.set(uid, recent);
    return { allowed: false, remaining: 0 };
  }
  recent.push(now);
  userHourlyTestStarts.set(uid, recent);
  return {
    allowed: true,
    remaining: Math.max(0, MAX_ACTIVE_TEST_STARTS_PER_HOUR - recent.length),
  };
}

// Port 3000 in AI Studio preview dev mode; process.env.PORT or 8080 in Cloud Run production
const PORT = Number(process.env.PORT) || (process.env.NODE_ENV === 'production' ? 8080 : 3000);
const BOOTSTRAP_ADMIN_EMAIL = 'scorevault47@gmail.com';
const BOOTSTRAP_CO_OWNER_EMAIL = 'prajwal.gkvk@gmail.com';

function getConfiguredAdminEmails(): Set<string> {
  const list = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  list.push(BOOTSTRAP_ADMIN_EMAIL.toLowerCase());
  return new Set(list);
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isRazorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID?.trim() && process.env.RAZORPAY_KEY_SECRET?.trim()
  );
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const normA = typeof a === 'string' ? a.trim().toLowerCase() : '';
  const normB = typeof b === 'string' ? b.trim().toLowerCase() : '';
  if (
    !normA ||
    !normB ||
    normA.length !== normB.length ||
    normA.length % 2 !== 0 ||
    !/^[0-9a-f]+$/.test(normA) ||
    !/^[0-9a-f]+$/.test(normB)
  ) {
    return false;
  }
  const bufA = Buffer.from(normA, 'hex');
  const bufB = Buffer.from(normB, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hasLiveRazorpaySecret(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_SECRET?.trim());
}

const RZP_SUB_ID_RE = /^sub_[a-zA-Z0-9_-]{4,120}$/;
const RZP_PAY_ID_RE = /^pay_[a-zA-Z0-9_-]{4,120}$/;
const RZP_ORDER_ID_RE = /^order_[a-zA-Z0-9_-]{4,120}$/;

type FirestoreRestValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
};

function decodeFirestoreValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

async function fetchFirestoreDocAsCaller(
  collectionName: string,
  docId: string,
  idToken: string
): Promise<Record<string, unknown> | null> {
  const safeCollection = collectionName.replace(/[^a-zA-Z0-9_]/g, '');
  if (!safeCollection || !docId || docId.includes('/') || docId.includes('..')) {
    return null;
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/${safeCollection}/${encodeURIComponent(
    docId
  )}`;
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { fields?: Record<string, FirestoreRestValue> };
    if (!json.fields) return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  } catch {
    return null;
  }
}

function encodeFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function getFirestoreDocumentsBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents`;
}

function getFirestoreDocResourceName(relativePath: string): string {
  return `projects/${firebaseConfig.projectId}/databases/${FIRESTORE_DB_ID}/documents/${relativePath}`;
}

async function listCollectionDocsAsCaller(
  collectionName: string,
  idToken: string,
  maxDocs = 1500
): Promise<Array<Record<string, unknown> & { __docId: string }>> {
  const safeCol = collectionName.replace(/[^a-zA-Z0-9_]/g, '');
  if (!safeCol) return [];
  const results: Array<Record<string, unknown> & { __docId: string }> = [];
  let pageToken = '';
  const baseUrl = `${getFirestoreDocumentsBaseUrl()}/${safeCol}`;

  while (results.length < maxDocs) {
    const url = pageToken
      ? `${baseUrl}?pageSize=300&pageToken=${encodeURIComponent(pageToken)}`
      : `${baseUrl}?pageSize=300`;
    try {
      const resp = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) break;
      const json = (await resp.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, FirestoreRestValue> }>;
        nextPageToken?: string;
      };
      for (const docItem of json.documents || []) {
        if (!docItem.fields) continue;
        const docId = typeof docItem.name === 'string' ? docItem.name.split('/').pop() || '' : '';
        const decoded: Record<string, unknown> & { __docId: string } = { __docId: docId };
        for (const [k, v] of Object.entries(docItem.fields)) {
          decoded[k] = decodeFirestoreValue(v);
        }
        results.push(decoded);
        if (results.length >= maxDocs) break;
      }
      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    } catch {
      break;
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Web Push VAPID Configuration & Anti-SSRF Endpoint Guard
// ---------------------------------------------------------------------------
const envVapidPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
const envVapidPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
const vapidSubject = (process.env.VAPID_SUBJECT || 'mailto:scorevault47@gmail.com').trim();
const hasEnvVapidKeys = envVapidPublic.length > 20 && envVapidPrivate.length > 20;
const runtimeVapidKeys = hasEnvVapidKeys
  ? { publicKey: envVapidPublic, privateKey: envVapidPrivate }
  : webPush.generateVAPIDKeys();

try {
  webPush.setVapidDetails(vapidSubject, runtimeVapidKeys.publicKey, runtimeVapidKeys.privateKey);
} catch (err) {
  console.warn('Web Push VAPID initialization warning:', err);
}

function isSafeWebPushEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const DAILY_FIRESTORE_QUOTA_MSG =
  'Firestore free daily quota is reached for today (resets at 1:30 PM IST / 00:00 PT). Your Google Sheet data is safe — sync again after reset.';

function isDailyFirestoreQuotaError(errText: string): boolean {
  return /per day|free daily|daily read units|daily write units|cannot exceed free quota/i.test(
    errText
  );
}

async function commitFirestoreWritesAsCaller(
  writes: Array<Record<string, unknown>>,
  idToken: string
): Promise<{ ok: boolean; error?: string }> {
  if (writes.length === 0) return { ok: true };
  const url = `${getFirestoreDocumentsBaseUrl()}:commit`;
  const delays = [0, 1200, 2800, 5500, 9000];
  let lastError = 'Firestore commit failed.';
  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    if (delays[attempt] > 0) {
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
      });
      if (resp.ok) return { ok: true };
      const errText = await resp.text().catch(() => '');
      if (resp.status === 429) {
        if (isDailyFirestoreQuotaError(errText)) {
          return { ok: false, error: DAILY_FIRESTORE_QUOTA_MSG };
        }
        const retryAfterRaw = Number(resp.headers.get('retry-after') || '');
        if (Number.isFinite(retryAfterRaw) && retryAfterRaw > 0 && attempt < delays.length - 1) {
          await new Promise((r) => setTimeout(r, Math.min(15_000, Math.round(retryAfterRaw * 1000))));
        }
        lastError =
          'Firestore quota temporarily busy (429). Please wait 30–60 seconds and click Retry.';
      } else {
        lastError = `Firestore commit failed (${resp.status}): ${errText.slice(0, 200)}`;
      }
      if (resp.status !== 429 && resp.status < 500) {
        return { ok: false, error: lastError };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error committing to Firestore.';
    }
  }
  return { ok: false, error: lastError };
}

async function batchGetRawFirestoreDocFieldsAsCaller(
  collectionName: string,
  docIds: string[],
  idToken: string
): Promise<{ fieldsMap: Map<string, Record<string, FirestoreRestValue>>; dailyQuotaError?: string }> {
  const fieldsMap = new Map<string, Record<string, FirestoreRestValue>>();
  const safeCollection = collectionName.replace(/[^a-zA-Z0-9_]/g, '');
  const uniqueIds = Array.from(new Set(docIds.filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))));
  if (!safeCollection || uniqueIds.length === 0) return { fieldsMap };
  const url = `${getFirestoreDocumentsBaseUrl()}:batchGet`;
  for (let i = 0; i < uniqueIds.length; i += 90) {
    const slice = uniqueIds.slice(i, i + 90);
    const documents = slice.map((id) => getFirestoreDocResourceName(`${safeCollection}/${id}`));
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ documents }),
      });
      if (!resp.ok) {
        if (resp.status === 429) {
          const errText = await resp.text().catch(() => '');
          if (isDailyFirestoreQuotaError(errText)) {
            return { fieldsMap, dailyQuotaError: DAILY_FIRESTORE_QUOTA_MSG };
          }
        }
        continue;
      }
      const items = (await resp.json()) as Array<{
        found?: { name?: string; fields?: Record<string, FirestoreRestValue> };
      }>;
      if (Array.isArray(items)) {
        for (const item of items) {
          const fullName = item.found?.name || '';
          const lastSlash = fullName.lastIndexOf('/');
          const id = lastSlash >= 0 ? fullName.slice(lastSlash + 1) : '';
          if (id && item.found?.fields) {
            fieldsMap.set(id, item.found.fields);
          }
        }
      }
    } catch {
      // Leave missing entries absent so callers treat them safely as new docs
    }
  }
  return { fieldsMap };
}

async function verifyOptionalBearer(
  req: Request
): Promise<{
  uid: string;
  email?: string;
  emailVerified?: boolean;
  phoneNumber?: string;
  rawToken: string;
} | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  if (!token) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified,
      phoneNumber: decoded.phone_number,
      rawToken: token,
    };
  } catch {
    return null;
  }
}

async function verifyAdminBearer(
  req: Request,
  requiredPermission?: string | string[]
): Promise<{ uid: string; email: string; rawToken: string; isOwnerLevel: boolean } | null> {
  const user = await verifyOptionalBearer(req);
  if (!user || !user.email || !user.emailVerified) return null;
  const emailLower = user.email.toLowerCase();
  const allowed = getConfiguredAdminEmails();
  if (allowed.has(emailLower)) {
    return { uid: user.uid, email: user.email, rawToken: user.rawToken, isOwnerLevel: true };
  }

  // Check delegated multi-level admin_hierarchy doc using caller's own verified token
  const member = await fetchFirestoreDocAsCaller('admin_hierarchy', emailLower, user.rawToken);
  if (!member) {
    // Built-in Co-Owner (prajwal.gkvk@gmail.com) is active by default unless explicitly deactivated by Ultimate Owner
    if (emailLower === BOOTSTRAP_CO_OWNER_EMAIL.toLowerCase()) {
      return { uid: user.uid, email: user.email, rawToken: user.rawToken, isOwnerLevel: true };
    }
    return null;
  }
  if (member.isActive !== true) return null;
  if (member.level === 0) {
    return { uid: user.uid, email: user.email, rawToken: user.rawToken, isOwnerLevel: true };
  }
  const perms = Array.isArray(member.permissions) ? (member.permissions as string[]) : [];
  if (requiredPermission) {
    const allowedPerms = Array.isArray(requiredPermission)
      ? requiredPermission
      : [requiredPermission];
    if (!allowedPerms.some((p) => perms.includes(p))) {
      return null;
    }
  }
  return { uid: user.uid, email: user.email, rawToken: user.rawToken, isOwnerLevel: false };
}

interface StoredQuestionKey {
  id: string;
  topic: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  questionType?: 'mcq_single' | 'multi_statement' | 'pair_matching' | 'assertion_reason' | 'di_set' | 'puzzle_set' | 'rc_passage';
  passageOrSetData?: string;
  statements?: string[];
  shortcutTip?: string;
  difficulty?: 'easy' | 'moderate' | 'hard';
  pyqTag?: string;
  sectionName?: string;
  sectionOrder?: number;
  sectionDurationMins?: number;
  sectionLockOneWay?: boolean;
  questionOrder?: number;
  passageId?: string;
  tableData?: string;
  imageUrl?: string;
  promptAltLang?: string;
  optionsAlt?: [string, string, string, string];
}

interface ExamSessionRecord {
  sessionId: string;
  userId?: string;
  testId: string;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  expectedCutoff: number;
  benchmarkAvgScore: number;
  benchmarkTopperScore: number;
  questions: StoredQuestionKey[];
  startedAt: number;
  createdAt: number;
}

interface PendingPaymentOrder {
  orderId: string;
  userId: string;
  planId: string;
  mode: 'razorpay' | 'demo' | 'free_coupon';
  amountPaise: number;
  couponId: string;
  couponCode: string;
  couponDiscountInr: number;
  walletUsedInr: number;
  createdAt: number;
}

const examSessions = new Map<string, ExamSessionRecord>();
const pendingPaymentOrders = new Map<string, PendingPaymentOrder>();
const verifiedWebhookPayments = new Map<
  string,
  { orderId: string; paymentId: string; planId?: string; verifiedAt: number }
>();

// ===========================================================================
// Razorpay Subscriptions SDK & Authoritative Billing Plans Config
// ===========================================================================
interface ServerBillingPlan {
  id: string;
  name: string;
  description: string;
  billingType: 'autopay';
  period: 'monthly';
  interval: number; // 1 = monthly, 3 = quarterly
  validityDays: number;
  amountINR: number;
  amountPaise: number;
  envPlanIdKey: string;
}

const SERVER_BILLING_PLANS: Record<string, ServerBillingPlan> = {
  monthly_starter: {
    id: 'monthly_starter',
    name: 'Monthly Starter',
    description: 'Score Vault Monthly Starter Subscription (AutoPay)',
    billingType: 'autopay',
    period: 'monthly',
    interval: 1,
    validityDays: 30,
    amountINR: 149,
    amountPaise: 14900,
    envPlanIdKey: 'RAZORPAY_PLAN_MONTHLY_STARTER',
  },
  monthly_pro: {
    id: 'monthly_pro',
    name: 'Monthly Pro',
    description: 'Score Vault Monthly Pro All-Access Subscription (AutoPay)',
    billingType: 'autopay',
    period: 'monthly',
    interval: 1,
    validityDays: 30,
    amountINR: 299,
    amountPaise: 29900,
    envPlanIdKey: 'RAZORPAY_PLAN_MONTHLY_PRO',
  },
  quarterly_pro: {
    id: 'quarterly_pro',
    name: 'Quarterly Pro',
    description: 'Score Vault Quarterly Pro All-Access Subscription (Every 3 Months)',
    billingType: 'autopay',
    period: 'monthly',
    interval: 3,
    validityDays: 90,
    amountINR: 699,
    amountPaise: 69900,
    envPlanIdKey: 'RAZORPAY_PLAN_QUARTERLY_PRO',
  },
};

const cachedRazorpayPlanIds = new Map<string, string>();
const processedWebhookEventIds = new Map<string, number>();
const inFlightWebhookEventIds = new Set<string>();

type PaymentAuditAction = 'pause' | 'resume' | 'cancel' | 'refund' | 'manual_grant';
type PaymentAuditTargetType = 'subscription' | 'payment' | 'user';

function buildPaymentAuditLogWrite(params: {
  adminId: string;
  adminEmail: string;
  action: PaymentAuditAction;
  targetType: PaymentAuditTargetType;
  targetId: string;
  reason?: string;
  metadata?: Record<string, string | number | boolean>;
  nowMs?: number;
}) {
  const ts = params.nowMs ?? Date.now();
  const logId = sanitizeIdForFirestore(
    `pal_${params.action}_${ts}_${crypto.randomBytes(3).toString('hex')}`,
    'pal'
  );
  const safeReason = String(params.reason || '').trim().slice(0, 300);
  const docData: Record<string, unknown> = {
    id: logId,
    adminId: String(params.adminId || '').slice(0, 128),
    adminEmail: String(params.adminEmail || '').slice(0, 200),
    action: params.action,
    targetType: params.targetType,
    targetId: String(params.targetId || '').slice(0, 128),
    reason: safeReason,
    createdAt: ts,
  };
  if (params.metadata && Object.keys(params.metadata).length > 0) {
    docData.metadata = params.metadata;
  }
  return {
    logId,
    write: {
      update: {
        name: getFirestoreDocResourceName(`payment_audit_logs/${logId}`),
        fields: encodeDocumentFields(docData),
      },
    },
  };
}
const pendingUnifiedOrders = new Map<
  string,
  {
    orderId: string;
    uid: string;
    paymentType: string;
    itemId: string;
    planId?: string;
    title: string;
    amountINR: number;
    amountPaise: number;
    originalAmountINR?: number;
    couponId?: string;
    couponCode?: string;
    couponDiscountInr?: number;
    walletUsedInr?: number;
    createdAt: number;
  }
>();
const recentlyVerifiedPaymentIds = new Map<
  string,
  {
    uid: string;
    orderId: string;
    periodEndMs?: number;
    verifiedAt: number;
  }
>();
const GRACE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

function prunePaymentCaches(nowMs: number): void {
  if (recentlyVerifiedPaymentIds.size > 2000) {
    for (const [k, v] of recentlyVerifiedPaymentIds.entries()) {
      if (nowMs - v.verifiedAt > 24 * 60 * 60 * 1000) {
        recentlyVerifiedPaymentIds.delete(k);
      }
    }
  }
  if (pendingUnifiedOrders.size > 1000) {
    for (const [k, v] of pendingUnifiedOrders.entries()) {
      if (nowMs - v.createdAt > 2 * 60 * 60 * 1000) {
        pendingUnifiedOrders.delete(k);
      }
    }
  }
}

let cachedRazorpayClient: Razorpay | null = null;
function getRazorpayClient(): Razorpay | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) return null;
  if (!cachedRazorpayClient) {
    cachedRazorpayClient = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });
  }
  return cachedRazorpayClient;
}

function getPublicRazorpayKeyId(): string {
  return (
    process.env.RAZORPAY_KEY_ID?.trim() ||
    process.env.VITE_RAZORPAY_KEY_ID?.trim() ||
    'rzp_test_UBbWfdYGiOeu8N'
  );
}

async function resolveOrCreateRazorpayPlanId(
  rzp: Razorpay,
  plan: ServerBillingPlan
): Promise<string> {
  const envId = process.env[plan.envPlanIdKey]?.trim();
  if (envId) return envId;
  const cached = cachedRazorpayPlanIds.get(plan.id);
  if (cached) return cached;

  const created = await rzp.plans.create({
    period: plan.period,
    interval: plan.interval,
    item: {
      name: `Score Vault ${plan.name}`,
      amount: plan.amountPaise,
      currency: 'INR',
      description: plan.description,
    },
    notes: {
      planId: plan.id,
    },
  });
  const createdId = String((created as { id?: string })?.id || '');
  if (!createdId) {
    throw new Error(`Failed to create Razorpay plan for ${plan.id}.`);
  }
  cachedRazorpayPlanIds.set(plan.id, createdId);
  return createdId;
}

function sanitizeIdForFirestore(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length >= 2 ? cleaned : `${prefix}_${Date.now()}`;
}

function encodeDocumentFields(obj: Record<string, unknown>): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
    }
  }
  return fields;
}

function getSafeAdminFirestore() {
  try {
    return FIRESTORE_DB_ID && FIRESTORE_DB_ID !== '(default)'
      ? getAdminFirestore(adminApp, FIRESTORE_DB_ID)
      : getAdminFirestore(adminApp);
  } catch {
    return null;
  }
}

const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

function prunePendingOrders() {
  const now = Date.now();
  for (const [key, value] of pendingPaymentOrders.entries()) {
    if (now - value.createdAt > 60 * 60 * 1000) {
      pendingPaymentOrders.delete(key);
    }
  }
  for (const [key, value] of verifiedWebhookPayments.entries()) {
    if (now - value.verifiedAt > 24 * 60 * 60 * 1000) {
      verifiedWebhookPayments.delete(key);
    }
  }
}

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [key, value] of examSessions.entries()) {
    if (now - value.createdAt > SESSION_TTL_MS) {
      examSessions.delete(key);
    }
  }
  if (examSessions.size > 1000) {
    const oldestKey = examSessions.keys().next().value;
    if (oldestKey) examSessions.delete(oldestKey);
  }
}

function buildRevisionAdvice(topic: string, accuracyPct: number): string {
  if (accuracyPct === 0) {
    return `Start with foundational notes on ${topic}, then drill 10–15 untimed practice questions before re-testing.`;
  }
  if (accuracyPct < 35) {
    return `Conceptual gaps detected in ${topic}. Review explanations from missed questions in your Revision Notebook and isolate elimination errors.`;
  }
  return `You are close to proficiency in ${topic}. Focus on avoiding negative-marking traps and revising edge-case statements.`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  // Compress HTML, JS, CSS, and JSON payloads (~75% smaller over the wire), skipping SSE streams
  app.use(
    compression({
      threshold: 1024,
      filter(req, res) {
        if (req.path.endsWith('/stream')) return false;
        const ct = String(res.getHeader('Content-Type') || '');
        if (ct.includes('text/event-stream')) return false;
        return compression.filter(req, res);
      },
    })
  );
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(self), microphone=(self)');
    res.removeHeader('X-Powered-By');
    const reqPath = (req.path || '').toLowerCase();
    const isProd = process.env.NODE_ENV === 'production';
    if (
      reqPath.startsWith('/.env') ||
      (isProd &&
        (reqPath.endsWith('.map') ||
          reqPath === '/package.json' ||
          reqPath === '/package-lock.json' ||
          reqPath === '/tsconfig.json' ||
          reqPath === '/vite.config.ts' ||
          reqPath === '/firebase-applet-config.json' ||
          reqPath === '/firestore.rules' ||
          reqPath === '/server.ts'))
    ) {
      res.status(404).end();
      return;
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // 0. Health Check (Cloud Run readiness / liveness — minimal non-leaking payload)
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'scorevault',
      timestamp: new Date().toISOString(),
    });
  });

  // ---------------------------------------------------------------------------
  // 1. Razorpay Raw-Body Webhook (MUST be mounted BEFORE express.json())
  // Verifies X-Razorpay-Signature via HMAC-SHA256 on raw body, deduplicates
  // by event ID, and processes all subscription & refund lifecycle events.
  // ---------------------------------------------------------------------------
  const handleRazorpayWebhook = async (req: Request, res: Response) => {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      res.status(503).json({ error: 'Razorpay webhook secret is not configured.' });
      return;
    }

    const signature = req.headers['x-razorpay-signature'];
    if (typeof signature !== 'string' || !signature) {
      res.status(400).json({ error: 'Missing x-razorpay-signature header.' });
      return;
    }

    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body || ''));
    const expected = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    if (!timingSafeHexEqual(expected, signature)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    try {
      const payload = JSON.parse(rawBody.toString('utf8')) as {
        event?: string;
        created_at?: number;
        payload?: {
          payment?: {
            entity?: {
              id?: string;
              order_id?: string;
              amount?: number;
              status?: string;
              notes?: Record<string, string>;
            };
          };
          subscription?: {
            entity?: {
              id?: string;
              plan_id?: string;
              status?: string;
              current_end?: number;
              charge_at?: number;
              notes?: Record<string, string>;
            };
          };
          refund?: {
            entity?: {
              id?: string;
              payment_id?: string;
              amount?: number;
              status?: string;
            };
          };
        };
      };

      const eventName = payload.event ?? 'unknown';
      const headerEventId =
        typeof req.headers['x-razorpay-event-id'] === 'string'
          ? req.headers['x-razorpay-event-id'].trim()
          : '';
      const subEntity = payload.payload?.subscription?.entity;
      const payEntity = payload.payload?.payment?.entity;
      const refundEntity = payload.payload?.refund?.entity;

      const eventId =
        headerEventId ||
        `${eventName}:${subEntity?.id || payEntity?.id || refundEntity?.id || 'evt'}:${payload.created_at || Date.now()}`;

      // Prune stale in-memory dedupe entries older than 7 days
      const nowMs = Date.now();
      for (const [k, ts] of processedWebhookEventIds.entries()) {
        if (nowMs - ts > 7 * 24 * 60 * 60 * 1000) processedWebhookEventIds.delete(k);
      }

      if (processedWebhookEventIds.has(eventId) || inFlightWebhookEventIds.has(eventId)) {
        res.status(200).json({ received: true, verified: true, duplicate: true, eventId });
        return;
      }

      inFlightWebhookEventIds.add(eventId);
      let releaseLockInFinally = true;
      const adminDb = getSafeAdminFirestore();
      if (adminDb) {
        try {
          const evtRef = adminDb
            .collection('webhook_events')
            .doc(sanitizeIdForFirestore(eventId, 'evt'));
          // Atomic unique-document constraint: concurrent retries fail with ALREADY_EXISTS (code 6)
          await evtRef.create({
            eventId,
            event: eventName,
            processedAt: nowMs,
          });
        } catch (err) {
          const code = (err as { code?: number | string })?.code;
          const msg = err instanceof Error ? err.message : String(err);
          if (code === 6 || code === 'already-exists' || /ALREADY_EXISTS|already exists/i.test(msg)) {
            processedWebhookEventIds.set(eventId, nowMs);
            inFlightWebhookEventIds.delete(eventId);
            releaseLockInFinally = false;
            res.status(200).json({ received: true, verified: true, duplicate: true, eventId });
            return;
          }
          // Non-fatal on environments without Admin IAM; in-memory lock still guards replays
        }
      }
      processedWebhookEventIds.set(eventId, nowMs);
      try {

      // 1A. Legacy order/payment capture tracking
      if (
        (eventName === 'payment.captured' || eventName === 'order.paid') &&
        payEntity?.order_id &&
        payEntity?.id
      ) {
        verifiedWebhookPayments.set(payEntity.order_id, {
          orderId: payEntity.order_id,
          paymentId: payEntity.id,
          planId: payEntity.notes?.planId,
          verifiedAt: nowMs,
        });
      }

      // 1B. Subscription activation / renewal events -> status: 'active', extend currentPeriodEnd & unlock premium
      if (
        (eventName === 'subscription.authenticated' ||
          eventName === 'subscription.activated' ||
          eventName === 'subscription.charged') &&
        subEntity?.id
      ) {
        const subId = sanitizeIdForFirestore(subEntity.id, 'sub');
        const planId = subEntity.notes?.planId || 'monthly_pro';
        const planMeta = SERVER_BILLING_PLANS[planId] || SERVER_BILLING_PLANS.monthly_pro;
        const userId = subEntity.notes?.userId || payEntity?.notes?.userId || '';
        const periodEndMs =
          subEntity.current_end && subEntity.current_end > 0
            ? subEntity.current_end * 1000
            : nowMs + planMeta.validityDays * 24 * 60 * 60 * 1000;

        if (adminDb) {
          try {
            const subRef = adminDb.collection('subscriptions').doc(subId);
            const existingSub = await subRef.get();
            const resolvedUserId =
              userId || String(existingSub.data()?.userId || existingSub.data()?.uid || '');

            await subRef.set(
              {
                id: subId,
                ...(resolvedUserId ? { userId: resolvedUserId, uid: resolvedUserId } : {}),
                razorpaySubscriptionId: subEntity.id,
                ...(payEntity?.id ? { razorpayPaymentId: payEntity.id } : {}),
                ...(subEntity.plan_id ? { razorpayPlanId: subEntity.plan_id } : {}),
                planId: planMeta.id,
                planName: planMeta.name,
                billingType: 'autopay',
                status: 'active',
                currentPeriodEnd: periodEndMs,
                proAccessUntil: periodEndMs,
                graceUntil: null,
                cancelAtCycleEnd: false,
                amountPaise: payEntity?.amount || planMeta.amountPaise,
                amountINR: Math.round((payEntity?.amount || planMeta.amountPaise) / 100),
                webhookEventId: eventId,
                updatedAt: nowMs,
              },
              { merge: true }
            );

            if (resolvedUserId) {
              await adminDb
                .collection('users')
                .doc(resolvedUserId)
                .set(
                  {
                    activePassPlanId: planMeta.id,
                    activePassName: planMeta.name,
                    validUntil: new Date(periodEndMs),
                    proAccessUntil: new Date(periodEndMs),
                    hasAllAccessPass: true,
                    updatedAt: new Date(nowMs),
                  },
                  { merge: true }
                );
            }

            if (payEntity?.id) {
              const payDocId = sanitizeIdForFirestore(payEntity.id, 'pay');
              const amountPaise = Number(payEntity.amount) || planMeta.amountPaise;
              await adminDb.collection('payments').doc(payDocId).set(
                {
                  id: payDocId,
                  paymentId: payDocId,
                  razorpayPaymentId: payEntity.id,
                  razorpaySubscriptionId: subEntity.id,
                  uid: resolvedUserId,
                  userId: resolvedUserId,
                  paymentType: 'subscription',
                  billingType: 'autopay',
                  itemId: planMeta.id,
                  planId: planMeta.id,
                  planTitle: planMeta.name,
                  title: `${planMeta.name} (AutoPay Renewal)`,
                  amountPaise,
                  amountINR: Math.round(amountPaise / 100),
                  currency: 'INR',
                  provider: 'razorpay',
                  status: 'captured',
                  webhookEventId: eventId,
                  createdAt: new Date(nowMs),
                },
                { merge: true }
              );
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const code = (err as { code?: number | string })?.code;
            const isIamOrCredError =
              code === 7 ||
              code === 'permission-denied' ||
              /PERMISSION_DENIED|insufficient permissions|Missing or insufficient|Could not load the default credentials|UNAUTHENTICATED/i.test(
                msg
              );
            if (!isIamOrCredError) {
              console.error('Webhook Firestore sync error:', msg);
            }
          }
        }
      }

      // 1C. subscription.pending -> mark pending with a 3-day grace window
      if (eventName === 'subscription.pending' && subEntity?.id) {
        const subId = sanitizeIdForFirestore(subEntity.id, 'sub');
        const graceUntil = nowMs + GRACE_WINDOW_MS;
        if (adminDb) {
          try {
            await adminDb.collection('subscriptions').doc(subId).set(
              {
                status: 'pending',
                graceUntil,
                webhookEventId: eventId,
                updatedAt: nowMs,
              },
              { merge: true }
            );
          } catch {
            // Non-fatal
          }
        }
      }

      // 1D. subscription.paused / halted / cancelled / completed -> update status; access ends once currentPeriodEnd passes
      if (
        (eventName === 'subscription.paused' ||
          eventName === 'subscription.halted' ||
          eventName === 'subscription.cancelled' ||
          eventName === 'subscription.completed') &&
        subEntity?.id
      ) {
        const subId = sanitizeIdForFirestore(subEntity.id, 'sub');
        const mappedStatus = eventName.split('.')[1] as
          | 'paused'
          | 'halted'
          | 'cancelled'
          | 'completed';
        const periodEndMs =
          subEntity.current_end && subEntity.current_end > 0
            ? subEntity.current_end * 1000
            : undefined;
        if (adminDb) {
          try {
            const subRef = adminDb.collection('subscriptions').doc(subId);
            const existingSnap = await subRef.get();
            const existingData = existingSnap.data() || {};
            const resolvedUserId =
              subEntity.notes?.userId || String(existingData.userId || existingData.uid || '');
            const isHalted = mappedStatus === 'halted';
            const effectivePeriodEnd = isHalted
              ? nowMs
              : periodEndMs ?? Number(existingData.currentPeriodEnd || nowMs);
            await subRef.set(
              {
                status: mappedStatus,
                currentPeriodEnd: effectivePeriodEnd,
                proAccessUntil: effectivePeriodEnd,
                graceUntil: null,
                webhookEventId: eventId,
                updatedAt: nowMs,
              },
              { merge: true }
            );
            if (resolvedUserId && isHalted) {
              await adminDb
                .collection('users')
                .doc(resolvedUserId)
                .set(
                  {
                    validUntil: new Date(nowMs),
                    proAccessUntil: new Date(nowMs),
                    hasAllAccessPass: false,
                    updatedAt: new Date(nowMs),
                  },
                  { merge: true }
                );
            }
          } catch {
            // Non-fatal
          }
        }
      }

      // 1E. payment.refunded -> mark payment refunded; NEVER revoke on partial refunds or manual grants
      if (eventName === 'payment.refunded' && (refundEntity?.payment_id || payEntity?.id)) {
        const targetPaymentId = sanitizeIdForFirestore(
          refundEntity?.payment_id || payEntity?.id || '',
          'pay'
        );
        const refundId = refundEntity?.id || `rfnd_wh_${nowMs}`;
        const refundAmountPaise = Number(refundEntity?.amount || payEntity?.amount || 0);
        const totalPaymentPaise = Number(payEntity?.amount || refundAmountPaise || 0);
        const isPartial =
          totalPaymentPaise > 0 && refundAmountPaise > 0 && refundAmountPaise < totalPaymentPaise;

        if (adminDb) {
          try {
            const payRef = adminDb.collection('payments').doc(targetPaymentId);
            const paySnap = await payRef.get();
            const payData = paySnap.data() || {};
            const storedTotalPaise =
              Number(payData.amountPaise) ||
              Math.round((Number(payData.amountINR) || 0) * 100) ||
              totalPaymentPaise;
            const prevRefunded = Number(payData.refundedAmountPaise) || 0;
            const combinedRefundedPaise = Math.min(
              storedTotalPaise || refundAmountPaise,
              Math.max(refundAmountPaise, prevRefunded)
            );
            const effectivePartial =
              isPartial || (storedTotalPaise > 0 && combinedRefundedPaise < storedTotalPaise);
            const isManualOrZero =
              payData.planId === 'manual_grant' ||
              payData.provider === 'admin_grant' ||
              storedTotalPaise <= 0;

            await payRef.set(
              {
                status: effectivePartial ? 'partially_refunded' : 'refunded',
                refundId,
                refundedAmountPaise: combinedRefundedPaise,
                webhookEventId: eventId,
                updatedAt: nowMs,
              },
              { merge: true }
            );

            // Partial-Refund Guard: only revoke on FULL refund of paid non-manual transaction
            if (!effectivePartial && !isManualOrZero) {
              const linkedSubId = String(payData.razorpaySubscriptionId || '').trim();
              const linkedUserId = String(payData.userId || payData.uid || '').trim();
              if (linkedSubId) {
                const subRef = adminDb
                  .collection('subscriptions')
                  .doc(sanitizeIdForFirestore(linkedSubId, 'sub'));
                const subSnap = await subRef.get();
                const subData = subSnap.data() || {};
                if (subSnap.exists && subData.planId !== 'manual_grant') {
                  await subRef.set(
                    {
                      status: 'cancelled',
                      currentPeriodEnd: nowMs,
                      proAccessUntil: nowMs,
                      graceUntil: null,
                      webhookEventId: eventId,
                      updatedAt: nowMs,
                    },
                    { merge: true }
                  );
                }
              }
              if (linkedUserId) {
                await adminDb
                  .collection('users')
                  .doc(linkedUserId)
                  .set(
                    {
                      validUntil: new Date(nowMs),
                      proAccessUntil: new Date(nowMs),
                      hasAllAccessPass: false,
                      updatedAt: new Date(nowMs),
                    },
                    { merge: true }
                  );
              }
            }
          } catch {
            // Non-fatal
          }
        }
      }

      res.status(200).json({ received: true, verified: true, event: eventName, eventId });
      } finally {
        if (releaseLockInFinally) {
          inFlightWebhookEventIds.delete(eventId);
        }
      }
    } catch {
      res.status(400).json({ error: 'Malformed webhook payload.' });
    }
  };

  app.post(
    '/api/webhooks/razorpay',
    express.raw({ type: 'application/json', limit: '1mb' }),
    (req, res) => {
      void handleRazorpayWebhook(req, res);
    }
  );
  app.post(
    '/api/payments/webhook',
    express.raw({ type: 'application/json', limit: '1mb' }),
    (req, res) => {
      void handleRazorpayWebhook(req, res);
    }
  );

  app.use(express.json({ limit: '10mb' }));

  // ---------------------------------------------------------------------------
  // 1B. Razorpay Subscriptions & Billing APIs (/api/billing/*)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/billing/create-subscription',
    paymentOrderRateLimiter,
    async (req: Request, res: Response) => {
      const user = await verifyOptionalBearer(req);
      if (!user) {
        res.status(401).json({ error: 'Please sign in to start a subscription.' });
        return;
      }
      if (isDisposableEmailServer(user.email)) {
        res.status(403).json({ error: 'Disposable email addresses cannot be used for checkout.' });
        return;
      }

      const { planId } = req.body as { planId?: string };
      const plan = typeof planId === 'string' ? SERVER_BILLING_PLANS[planId.trim()] : undefined;
      if (!plan) {
        res.status(400).json({ error: 'Invalid subscription plan selected.' });
        return;
      }

      const keyId = getPublicRazorpayKeyId();
      const rzp = getRazorpayClient();
      const nowMs = Date.now();

      try {
        let subscriptionId = '';
        let razorpayPlanId = '';
        let mode: 'razorpay_subscription' | 'razorpay_test_direct' = 'razorpay_test_direct';

        if (rzp) {
          razorpayPlanId = await resolveOrCreateRazorpayPlanId(rzp, plan);
          const createdSub = await rzp.subscriptions.create({
            plan_id: razorpayPlanId,
            total_count: 12,
            customer_notify: 1,
            notes: {
              userId: user.uid,
              planId: plan.id,
              userEmail: user.email || '',
              billingType: 'autopay',
            },
          });
          subscriptionId = String((createdSub as { id?: string })?.id || '');
          if (!subscriptionId) {
            throw new Error('Razorpay did not return a subscription_id.');
          }
          mode = 'razorpay_subscription';
        } else {
          subscriptionId = `sub_test_${plan.id}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
          mode = 'razorpay_test_direct';
        }

        // Persist initial 'created' subscription doc via caller's verified Firebase ID token
        const safeSubId = sanitizeIdForFirestore(subscriptionId, 'sub');
        await commitFirestoreWritesAsCaller(
          [
            {
              update: {
                name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
                fields: encodeDocumentFields({
                  id: safeSubId,
                  userId: user.uid,
                  uid: user.uid,
                  userEmail: (user.email || '').slice(0, 200),
                  razorpaySubscriptionId: subscriptionId,
                  razorpayPlanId,
                  planId: plan.id,
                  planName: plan.name,
                  billingType: 'autopay',
                  status: 'created',
                  currentPeriodEnd: 0,
                  graceUntil: null,
                  cancelAtCycleEnd: false,
                  amountPaise: plan.amountPaise,
                  amountINR: plan.amountINR,
                  interval: plan.interval === 3 ? 'quarterly' : 'monthly',
                  webhookEventId: '',
                  createdAt: nowMs,
                  updatedAt: nowMs,
                }),
              },
            },
          ],
          user.rawToken
        ).catch(() => {});

        res.json({
          subscription_id: subscriptionId,
          key_id: keyId,
          planId: plan.id,
          planName: plan.name,
          amountPaise: plan.amountPaise,
          amountINR: plan.amountINR,
          validityDays: plan.validityDays,
          mode,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to create Razorpay subscription.';
        res.status(502).json({ error: msg });
      }
    }
  );

  app.post(
    '/api/billing/verify-subscription',
    paymentOrderRateLimiter,
    async (req: Request, res: Response) => {
      const user = await verifyOptionalBearer(req);
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const rawPlanId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
      const rawSubId =
        typeof req.body?.razorpaySubscriptionId === 'string'
          ? req.body.razorpaySubscriptionId.trim()
          : '';
      const rawPayId =
        typeof req.body?.razorpayPaymentId === 'string' ? req.body.razorpayPaymentId.trim() : '';
      const rawSig =
        typeof req.body?.razorpaySignature === 'string' ? req.body.razorpaySignature.trim() : '';

      const plan = SERVER_BILLING_PLANS[rawPlanId];
      if (!plan || !rawSubId || !rawPayId) {
        res.status(400).json({ error: 'Missing required subscription verification fields.' });
        return;
      }

      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
      const isLiveMode = Boolean(keySecret);
      const isTestSubId = rawSubId.startsWith('sub_test_');

      if (isLiveMode) {
        // Fail-closed in live mode: never allow synthetic sub_test_ IDs or unsigned requests
        if (isTestSubId || !RZP_SUB_ID_RE.test(rawSubId)) {
          res.status(400).json({ error: 'Invalid live Razorpay subscription ID.' });
          return;
        }
        if (!RZP_PAY_ID_RE.test(rawPayId)) {
          res.status(400).json({ error: 'Invalid Razorpay payment ID format.' });
          return;
        }
        if (!rawSig) {
          res.status(401).json({ error: 'Missing Razorpay subscription signature.' });
          return;
        }
        const expected = crypto
          .createHmac('sha256', keySecret)
          .update(`${rawPayId}|${rawSubId}`)
          .digest('hex');
        if (!timingSafeHexEqual(expected, rawSig)) {
          res.status(401).json({ error: 'Invalid Razorpay subscription signature.' });
          return;
        }
      } else {
        // Preview/test mode (no live secret configured): accept only server-shaped test subscriptions
        if (!isTestSubId || rawSubId.length > 128 || !/^[a-zA-Z0-9_-]{4,120}$/.test(rawPayId)) {
          res.status(400).json({ error: 'Invalid test subscription verification payload.' });
          return;
        }
      }

      const nowMs = Date.now();
      prunePaymentCaches(nowMs);
      const safeSubId = sanitizeIdForFirestore(rawSubId, 'sub');
      const safePayId = sanitizeIdForFirestore(rawPayId, 'pay');

      // Fast-path in-memory idempotency check (0ms replay guard)
      const cachedPay = recentlyVerifiedPaymentIds.get(safePayId);
      if (cachedPay) {
        if (cachedPay.uid !== user.uid) {
          res.status(403).json({ error: 'Payment does not belong to this account.' });
          return;
        }
        res.json({
          verified: true,
          alreadyProcessed: true,
          subscriptionId: rawSubId,
          paymentId: rawPayId,
          currentPeriodEnd: cachedPay.periodEndMs || nowMs + plan.validityDays * 24 * 60 * 60 * 1000,
        });
        return;
      }

      const adminDb = getSafeAdminFirestore();

      // Parallelize ownership + idempotency + current expiry lookups into a single round-trip
      let existingUser: Record<string, unknown> | null = null;
      let existingSub: Record<string, unknown> | null = null;
      let existingPayment: Record<string, unknown> | null = null;

      if (adminDb) {
        const [uSnap, sSnap, pSnap] = await Promise.all([
          adminDb.doc(`users/${user.uid}`).get().catch(() => null),
          adminDb.doc(`subscriptions/${safeSubId}`).get().catch(() => null),
          adminDb.doc(`payments/${safePayId}`).get().catch(() => null),
        ]);
        existingUser = uSnap?.exists ? (uSnap.data() as Record<string, unknown>) : null;
        existingSub = sSnap?.exists ? (sSnap.data() as Record<string, unknown>) : null;
        existingPayment = pSnap?.exists ? (pSnap.data() as Record<string, unknown>) : null;
      } else {
        [existingUser, existingSub, existingPayment] = await Promise.all([
          fetchFirestoreDocAsCaller('users', user.uid, user.rawToken),
          fetchFirestoreDocAsCaller('subscriptions', safeSubId, user.rawToken),
          fetchFirestoreDocAsCaller('payments', safePayId, user.rawToken),
        ]);
      }

      const existingSubOwner = String(existingSub?.userId || existingSub?.uid || '');
      if (existingSub && existingSubOwner && existingSubOwner !== user.uid) {
        res.status(403).json({ error: 'Subscription does not belong to this account.' });
        return;
      }

      const existingPayOwner = String(existingPayment?.uid || existingPayment?.userId || '');
      if (existingPayment && existingPayOwner && existingPayOwner !== user.uid) {
        res.status(403).json({ error: 'Payment does not belong to this account.' });
        return;
      }

      // Durable idempotency check: never double-extend validUntil for an already-captured payment
      const existingPayStatus = String(existingPayment?.status || '').toLowerCase();
      if (
        existingPayment &&
        (existingPayStatus === 'captured' || existingPayStatus === 'success' || existingPayStatus === 'paid')
      ) {
        const recordedEnd =
          Number(existingSub?.currentPeriodEnd) ||
          (existingUser?.validUntil &&
          typeof (existingUser.validUntil as { toMillis?: () => number }).toMillis === 'function'
            ? (existingUser.validUntil as { toMillis: () => number }).toMillis()
            : existingUser?.validUntil
              ? Date.parse(String(existingUser.validUntil)) || 0
              : nowMs + plan.validityDays * 24 * 60 * 60 * 1000);
        recentlyVerifiedPaymentIds.set(safePayId, {
          uid: user.uid,
          orderId: safeSubId,
          periodEndMs: recordedEnd,
          verifiedAt: nowMs,
        });
        res.json({
          verified: true,
          alreadyProcessed: true,
          subscriptionId: rawSubId,
          paymentId: rawPayId,
          currentPeriodEnd: recordedEnd,
        });
        return;
      }

      const existingValidRaw = existingUser?.validUntil;
      const existingValidMs =
        existingValidRaw &&
        typeof (existingValidRaw as { toMillis?: () => number }).toMillis === 'function'
          ? (existingValidRaw as { toMillis: () => number }).toMillis()
          : existingValidRaw
            ? Date.parse(String(existingValidRaw)) || 0
            : 0;
      const baseMs = existingValidMs > nowMs ? existingValidMs : nowMs;
      const periodEndMs = baseMs + plan.validityDays * 24 * 60 * 60 * 1000;
      const expiresIso = new Date(periodEndMs).toISOString();

      if (adminDb) {
        try {
          const batch = adminDb.batch();
          batch.set(
            adminDb.doc(`subscriptions/${safeSubId}`),
            {
              id: safeSubId,
              userId: user.uid,
              uid: user.uid,
              userEmail: (user.email || '').slice(0, 200),
              razorpaySubscriptionId: rawSubId,
              razorpayPaymentId: rawPayId,
              planId: plan.id,
              planName: plan.name,
              billingType: 'autopay',
              status: 'active',
              currentPeriodEnd: periodEndMs,
              graceUntil: null,
              cancelAtCycleEnd: false,
              amountPaise: plan.amountPaise,
              amountINR: plan.amountINR,
              interval: plan.interval === 3 ? 'quarterly' : 'monthly',
              webhookEventId: '',
              updatedAt: nowMs,
            },
            { merge: true }
          );
          batch.set(adminDb.doc(`payments/${safePayId}`), {
            id: safePayId,
            paymentId: safePayId,
            razorpayPaymentId: rawPayId,
            razorpaySubscriptionId: rawSubId,
            orderId: safeSubId,
            uid: user.uid,
            userId: user.uid,
            userEmail: (user.email || '').slice(0, 200),
            paymentType: 'subscription',
            billingType: 'autopay',
            itemId: plan.id,
            planId: plan.id,
            planTitle: plan.name,
            title: `${plan.name} (AutoPay)`,
            amountINR: plan.amountINR,
            amountPaise: plan.amountPaise,
            currency: 'INR',
            provider: 'razorpay',
            status: isLiveMode ? 'captured' : 'test_captured',
            webhookEventId: '',
            createdAt: nowMs,
          });
          batch.set(adminDb.doc(`users/${user.uid}/active_passes/${safePayId}`), {
            id: safePayId,
            paymentId: safePayId,
            orderId: safeSubId,
            planId: plan.id,
            planTitle: plan.name,
            accessScope: {
              isAllAccess: true,
              allowedCategories: [],
              allowedExams: [],
            },
            amountINR: plan.amountINR,
            purchasedAt: new Date(nowMs),
            expiresAt: new Date(expiresIso),
            status: 'active',
          });
          batch.set(
            adminDb.doc(`users/${user.uid}`),
            {
              activePassPlanId: plan.id,
              activePassName: plan.name,
              validUntil: new Date(expiresIso),
              lastPassId: safePayId,
              hasAllAccessPass: true,
              updatedAt: new Date(nowMs),
            },
            { merge: true }
          );
          await batch.commit();
        } catch {
          res.status(500).json({ error: 'Could not persist verified subscription.' });
          return;
        }
      } else {
        const writes: Array<Record<string, unknown>> = [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                id: safeSubId,
                userId: user.uid,
                uid: user.uid,
                userEmail: (user.email || '').slice(0, 200),
                razorpaySubscriptionId: rawSubId,
                razorpayPaymentId: rawPayId,
                planId: plan.id,
                planName: plan.name,
                billingType: 'autopay',
                status: 'active',
                currentPeriodEnd: periodEndMs,
                graceUntil: null,
                cancelAtCycleEnd: false,
                amountPaise: plan.amountPaise,
                amountINR: plan.amountINR,
                interval: plan.interval === 3 ? 'quarterly' : 'monthly',
                webhookEventId: '',
                updatedAt: nowMs,
              }),
            },
          },
          {
            update: {
              name: getFirestoreDocResourceName(`payments/${safePayId}`),
              fields: encodeDocumentFields({
                id: safePayId,
                paymentId: safePayId,
                razorpayPaymentId: rawPayId,
                razorpaySubscriptionId: rawSubId,
                orderId: safeSubId,
                uid: user.uid,
                userId: user.uid,
                userEmail: (user.email || '').slice(0, 200),
                paymentType: 'subscription',
                billingType: 'autopay',
                itemId: plan.id,
                planId: plan.id,
                planTitle: plan.name,
                title: `${plan.name} (AutoPay)`,
                amountINR: plan.amountINR,
                amountPaise: plan.amountPaise,
                currency: 'INR',
                provider: 'razorpay',
                status: isLiveMode ? 'captured' : 'test_captured',
                webhookEventId: '',
                createdAt: nowMs,
              }),
            },
          },
          {
            update: {
              name: getFirestoreDocResourceName(`users/${user.uid}/active_passes/${safePayId}`),
              fields: {
                ...encodeDocumentFields({
                  id: safePayId,
                  paymentId: safePayId,
                  orderId: safeSubId,
                  planId: plan.id,
                  planTitle: plan.name,
                  accessScope: {
                    isAllAccess: true,
                    allowedCategories: [],
                    allowedExams: [],
                  },
                  amountINR: plan.amountINR,
                  status: 'active',
                }),
                expiresAt: { timestampValue: expiresIso },
              },
            },
            updateTransforms: [
              { fieldPath: 'purchasedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ];

        if (existingUser) {
          writes.push({
            update: {
              name: getFirestoreDocResourceName(`users/${user.uid}`),
              fields: {
                ...encodeDocumentFields({
                  activePassPlanId: plan.id,
                  activePassName: plan.name,
                  lastPassId: safePayId,
                  hasAllAccessPass: true,
                }),
                validUntil: { timestampValue: expiresIso },
              },
            },
            updateMask: {
              fieldPaths: [
                'activePassPlanId',
                'activePassName',
                'validUntil',
                'lastPassId',
                'hasAllAccessPass',
                'updatedAt',
              ],
            },
            updateTransforms: [
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          });
        }

        const commitResult = await commitFirestoreWritesAsCaller(writes, user.rawToken);
        if (!commitResult.ok) {
          res.status(500).json({ error: 'Could not persist verified subscription.' });
          return;
        }
      }

      recentlyVerifiedPaymentIds.set(safePayId, {
        uid: user.uid,
        orderId: safeSubId,
        periodEndMs,
        verifiedAt: nowMs,
      });

      res.json({
        verified: true,
        alreadyProcessed: false,
        subscriptionId: rawSubId,
        paymentId: rawPayId,
        currentPeriodEnd: periodEndMs,
      });
    }
  );

  app.post(
    '/api/billing/create-order',
    paymentOrderRateLimiter,
    async (req: Request, res: Response) => {
      const user = await verifyOptionalBearer(req);
      if (!user) {
        res.status(401).json({ error: 'Please sign in to purchase an exam pack.' });
        return;
      }
      const rawPlanId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
      const rawPlanTitle =
        typeof req.body?.planTitle === 'string' ? req.body.planTitle.trim() : 'Exam Pack';
      if (!rawPlanId || rawPlanId.length > 120) {
        res.status(400).json({ error: 'Invalid exam pack or amount.' });
        return;
      }

      const cleanPlanId = sanitizeIdForFirestore(rawPlanId, 'plan');
      let authoritativeAmountINR = Math.round(Number(req.body?.amountINR) || 0);
      let resolvedTitle = rawPlanTitle.slice(0, 80);

      // Prefer server-side plan catalog pricing (parallel lookup for speed)
      const serverBillingPlan = SERVER_BILLING_PLANS[rawPlanId];
      if (serverBillingPlan) {
        authoritativeAmountINR = serverBillingPlan.amountINR;
        resolvedTitle = serverBillingPlan.name;
      } else {
        const [pricingDoc, legacyPassDoc] = await Promise.all([
          fetchFirestoreDocAsCaller('pricing_plans', cleanPlanId, user.rawToken),
          fetchFirestoreDocAsCaller('pass_plans', cleanPlanId, user.rawToken),
        ]);
        const catalogPrice = Number(pricingDoc?.priceINR ?? legacyPassDoc?.priceInr ?? 0);
        if (Number.isFinite(catalogPrice) && catalogPrice >= 10) {
          authoritativeAmountINR = Math.round(catalogPrice);
          const catalogTitle = String(pricingDoc?.title || legacyPassDoc?.name || '').trim();
          if (catalogTitle) resolvedTitle = catalogTitle.slice(0, 80);
        }
      }

      const cleanAmountINR = Math.max(10, Math.min(250000, authoritativeAmountINR));
      if (!Number.isFinite(authoritativeAmountINR) || authoritativeAmountINR < 10) {
        res.status(400).json({ error: 'Invalid exam pack or amount.' });
        return;
      }

      const amountPaise = cleanAmountINR * 100;
      const keyId = getPublicRazorpayKeyId();
      const rzp = getRazorpayClient();

      try {
        if (rzp) {
          const order = await rzp.orders.create({
            amount: amountPaise,
            currency: 'INR',
            receipt: `sv_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
            notes: {
              userId: user.uid,
              planId: cleanPlanId,
              planTitle: resolvedTitle,
              billingType: 'one_time',
            },
          });
          const createdOrderId = String((order as { id?: string })?.id || '');
          if (!createdOrderId) {
            throw new Error('Razorpay did not return an order ID.');
          }
          const nowMs = Date.now();
          pendingUnifiedOrders.set(createdOrderId, {
            orderId: createdOrderId,
            uid: user.uid,
            paymentType: 'exam_pass',
            itemId: cleanPlanId,
            planId: cleanPlanId,
            title: resolvedTitle,
            amountINR: cleanAmountINR,
            amountPaise,
            createdAt: nowMs,
          });
          prunePaymentCaches(nowMs);
          res.json({
            order_id: createdOrderId,
            key_id: keyId,
            amountINR: cleanAmountINR,
            amountPaise,
            currency: 'INR',
            mode: 'razorpay_order',
          });
          return;
        }

        res.json({
          order_id: '',
          key_id: keyId,
          amountINR: cleanAmountINR,
          amountPaise,
          currency: 'INR',
          mode: 'razorpay_test_direct',
        });
      } catch {
        res.status(502).json({
          error: 'Unable to create Razorpay order.',
        });
      }
    }
  );

  app.post(
    '/api/billing/verify-order',
    paymentOrderRateLimiter,
    async (req: Request, res: Response) => {
      const user = await verifyOptionalBearer(req);
      if (!user) {
        res.status(401).json({ error: 'Please sign in to verify your exam pack purchase.' });
        return;
      }

      const body = (req.body || {}) as {
        razorpay_order_id?: string;
        razorpay_payment_id?: string;
        razorpay_signature?: string;
        planId?: string;
        planTitle?: string;
        validityDays?: number;
        accessScope?: {
          isAllAccess?: boolean;
          allowedCategories?: string[];
          allowedExams?: string[];
        };
      };

      const rawOrderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id.trim() : '';
      const rawPayId = typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id.trim() : '';
      const rawSig = typeof body.razorpay_signature === 'string' ? body.razorpay_signature.trim() : '';

      if (!rawOrderId || !rawPayId || !rawSig) {
        res.status(400).json({ error: 'Order ID, payment ID, and signature are required.' });
        return;
      }

      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
      if (!keySecret) {
        res.status(503).json({ error: 'Razorpay secret is not configured on the server.' });
        return;
      }

      // Timing-safe HMAC-SHA256 verification of order_id|payment_id
      const expectedSig = crypto
        .createHmac('sha256', keySecret)
        .update(`${rawOrderId}|${rawPayId}`)
        .digest('hex');

      if (!timingSafeHexEqual(expectedSig, rawSig)) {
        res.status(400).json({ error: 'Invalid Razorpay order signature.' });
        return;
      }

      const pending = pendingUnifiedOrders.get(rawOrderId);
      if (pending && pending.uid !== user.uid) {
        res.status(403).json({ error: 'This order does not belong to your account.' });
        return;
      }

      const safePayId = sanitizeIdForFirestore(rawPayId, 'pay');
      const nowMs = Date.now();
      const cached = recentlyVerifiedPaymentIds.get(safePayId);
      if (cached) {
        res.json({
          verified: true,
          alreadyProcessed: true,
          orderId: rawOrderId,
          paymentId: rawPayId,
          expiresAt: cached.periodEndMs,
        });
        return;
      }

      const cleanPlanId = sanitizeIdForFirestore(
        pending?.planId || body.planId || 'exam_pack',
        'plan'
      );
      const cleanTitle = String(pending?.title || body.planTitle || 'Exam Pack').slice(0, 100);
      const amountPaise = pending?.amountPaise || 0;
      const amountINR = pending?.amountINR || Math.round(amountPaise / 100);
      const validityDays = Math.max(1, Math.min(3650, Math.floor(Number(body.validityDays) || 180)));
      const expiresAtMs = nowMs + validityDays * 24 * 60 * 60 * 1000;

      const accessScope = {
        isAllAccess: Boolean(body.accessScope?.isAllAccess ?? true),
        allowedCategories: Array.isArray(body.accessScope?.allowedCategories)
          ? body.accessScope.allowedCategories.slice(0, 20)
          : [],
        allowedExams: Array.isArray(body.accessScope?.allowedExams)
          ? body.accessScope.allowedExams.slice(0, 50)
          : [],
      };

      const commitRes = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`payments/${safePayId}`),
              fields: encodeDocumentFields({
                id: safePayId,
                paymentId: safePayId,
                razorpayPaymentId: rawPayId,
                orderId: rawOrderId,
                uid: user.uid,
                userId: user.uid,
                userEmail: user.email || '',
                paymentType: 'exam_pass',
                billingType: 'one_time',
                itemId: cleanPlanId,
                planId: cleanPlanId,
                planTitle: cleanTitle,
                title: cleanTitle,
                amountINR,
                amountPaise,
                currency: 'INR',
                provider: 'razorpay',
                status: 'captured',
                createdAt: nowMs,
              }),
            },
          },
          {
            update: {
              name: getFirestoreDocResourceName(`users/${user.uid}/active_passes/${safePayId}`),
              fields: {
                ...encodeDocumentFields({
                  id: safePayId,
                  paymentId: safePayId,
                  orderId: rawOrderId,
                  planId: cleanPlanId,
                  planTitle: cleanTitle,
                  accessScope,
                  amountINR,
                  status: 'active',
                }),
                purchasedAt: { timestampValue: new Date(nowMs).toISOString() },
                expiresAt: { timestampValue: new Date(expiresAtMs).toISOString() },
              },
            },
          },
          {
            update: {
              name: getFirestoreDocResourceName(`users/${user.uid}`),
              fields: {
                ...encodeDocumentFields({
                  activePassPlanId: cleanPlanId,
                  activePassName: cleanTitle,
                  lastPassId: safePayId,
                  hasAllAccessPass: accessScope.isAllAccess,
                }),
                validUntil: { timestampValue: new Date(expiresAtMs).toISOString() },
                proAccessUntil: { timestampValue: new Date(expiresAtMs).toISOString() },
              },
            },
            updateMask: {
              fieldPaths: [
                'activePassPlanId',
                'activePassName',
                'validUntil',
                'proAccessUntil',
                'lastPassId',
                'hasAllAccessPass',
                'updatedAt',
              ],
            },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
        user.rawToken
      );

      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Could not record verified exam pack.' });
        return;
      }

      pendingUnifiedOrders.delete(rawOrderId);
      recentlyVerifiedPaymentIds.set(safePayId, {
        uid: user.uid,
        orderId: rawOrderId,
        periodEndMs: expiresAtMs,
        verifiedAt: nowMs,
      });

      res.json({
        verified: true,
        alreadyProcessed: false,
        orderId: rawOrderId,
        paymentId: rawPayId,
        expiresAt: expiresAtMs,
      });
    }
  );

  app.post(
    '/api/billing/cancel-subscription',
    async (req: Request, res: Response) => {
      const user = await verifyOptionalBearer(req);
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const { subscriptionId } = req.body as { subscriptionId?: string };
      if (!subscriptionId || typeof subscriptionId !== 'string') {
        res.status(400).json({ error: 'Subscription ID is required.' });
        return;
      }

      const safeSubId = sanitizeIdForFirestore(subscriptionId, 'sub');
      const existing = await fetchFirestoreDocAsCaller('subscriptions', safeSubId, user.rawToken);
      if (!existing) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }
      if (String(existing.userId || existing.uid || '') !== user.uid) {
        res.status(403).json({ error: 'You can only cancel your own subscription.' });
        return;
      }

      const rzp = getRazorpayClient();
      const rzpSubId = String(existing.razorpaySubscriptionId || subscriptionId);
      if (rzp && rzpSubId.startsWith('sub_') && !rzpSubId.startsWith('sub_test_')) {
        try {
          await rzp.subscriptions.cancel(rzpSubId, true);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Razorpay cancellation failed.';
          res.status(502).json({ error: msg });
          return;
        }
      }

      const nowMs = Date.now();
      const currentPeriodEnd = Number(existing.currentPeriodEnd) || nowMs;
      const commitRes = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                ...existing,
                status: 'cancelled',
                cancelAtCycleEnd: true,
                updatedAt: nowMs,
              }),
            },
          },
        ],
        user.rawToken
      );

      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Could not update subscription status.' });
        return;
      }

      res.json({
        ok: true,
        subscriptionId: safeSubId,
        currentPeriodEnd,
        proAccessUntil: currentPeriodEnd,
        message: 'AutoPay cancelled. Your access stays active until the current billing cycle ends.',
      });
    }
  );

  // Student self-serve: pause own AutoPay mandate
  app.post(
    '/api/billing/pause-subscription',
    async (req: Request, res: Response) => {
      const user = await verifyOptionalBearer(req);
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const { subscriptionId } = req.body as { subscriptionId?: string };
      if (!subscriptionId || typeof subscriptionId !== 'string') {
        res.status(400).json({ error: 'Subscription ID is required.' });
        return;
      }
      const safeSubId = sanitizeIdForFirestore(subscriptionId, 'sub');
      const existing = await fetchFirestoreDocAsCaller('subscriptions', safeSubId, user.rawToken);
      if (!existing) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }
      if (String(existing.userId || existing.uid || '') !== user.uid) {
        res.status(403).json({ error: 'You can only pause your own subscription.' });
        return;
      }
      const rzp = getRazorpayClient();
      const rzpSubId = String(existing.razorpaySubscriptionId || subscriptionId);
      if (rzp && rzpSubId.startsWith('sub_') && !rzpSubId.startsWith('sub_test_')) {
        try {
          await rzp.subscriptions.pause(rzpSubId, { pause_at: 'now' });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Razorpay pause failed.';
          res.status(502).json({ error: msg });
          return;
        }
      }
      const nowMs = Date.now();
      const commitRes = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                ...existing,
                status: 'paused',
                updatedAt: nowMs,
              }),
            },
          },
        ],
        user.rawToken
      );
      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Could not pause subscription.' });
        return;
      }
      res.json({
        ok: true,
        subscriptionId: safeSubId,
        message: 'AutoPay paused. You can resume anytime from your profile.',
      });
    }
  );

  // Student self-serve: resume own paused AutoPay mandate
  app.post(
    '/api/billing/resume-subscription',
    async (req: Request, res: Response) => {
      const user = await verifyOptionalBearer(req);
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const { subscriptionId } = req.body as { subscriptionId?: string };
      if (!subscriptionId || typeof subscriptionId !== 'string') {
        res.status(400).json({ error: 'Subscription ID is required.' });
        return;
      }
      const safeSubId = sanitizeIdForFirestore(subscriptionId, 'sub');
      const existing = await fetchFirestoreDocAsCaller('subscriptions', safeSubId, user.rawToken);
      if (!existing) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }
      if (String(existing.userId || existing.uid || '') !== user.uid) {
        res.status(403).json({ error: 'You can only resume your own subscription.' });
        return;
      }
      const rzp = getRazorpayClient();
      const rzpSubId = String(existing.razorpaySubscriptionId || subscriptionId);
      if (rzp && rzpSubId.startsWith('sub_') && !rzpSubId.startsWith('sub_test_')) {
        try {
          await rzp.subscriptions.resume(rzpSubId, { resume_at: 'now' });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Razorpay resume failed.';
          res.status(502).json({ error: msg });
          return;
        }
      }
      const nowMs = Date.now();
      const commitRes = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                ...existing,
                status: 'active',
                graceUntil: null,
                updatedAt: nowMs,
              }),
            },
          },
        ],
        user.rawToken
      );
      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Could not resume subscription.' });
        return;
      }
      res.json({
        ok: true,
        subscriptionId: safeSubId,
        message: 'AutoPay resumed.',
      });
    }
  );

  // ---------------------------------------------------------------------------
  // 1C. Admin Payments Control Panel APIs (/api/admin/payments/*)
  // Strictly role-protected via verifyAdminBearer.
  // ---------------------------------------------------------------------------
  app.post(
    '/api/admin/payments/subscriptions/:subscriptionId/pause',
    async (req: Request, res: Response) => {
      const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users']);
      if (!admin) {
        res.status(403).json({ error: 'Admin permission required.' });
        return;
      }
      const safeSubId = sanitizeIdForFirestore(String(req.params.subscriptionId || ''), 'sub');
      const existing = await fetchFirestoreDocAsCaller('subscriptions', safeSubId, admin.rawToken);
      if (!existing) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }

      const rzp = getRazorpayClient();
      const rzpSubId = String(existing.razorpaySubscriptionId || safeSubId);
      if (rzp && rzpSubId.startsWith('sub_') && !rzpSubId.startsWith('sub_test_')) {
        try {
          await rzp.subscriptions.pause(rzpSubId, { pause_at: 'now' });
        } catch (err) {
          res.status(502).json({
            error: err instanceof Error ? err.message : 'Razorpay pause call failed.',
          });
          return;
        }
      }

      const nowMs = Date.now();
      const reasonText =
        typeof (req.body as { reason?: string })?.reason === 'string'
          ? (req.body as { reason?: string }).reason!.trim().slice(0, 300)
          : 'Paused via Admin Payments panel';
      const audit = buildPaymentAuditLogWrite({
        adminId: admin.uid,
        adminEmail: admin.email,
        action: 'pause',
        targetType: 'subscription',
        targetId: safeSubId,
        reason: reasonText,
        metadata: {
          previousStatus: String(existing.status || 'active'),
          userId: String(existing.userId || existing.uid || ''),
        },
        nowMs,
      });

      const commitRes = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                ...existing,
                status: 'paused',
                updatedAt: nowMs,
              }),
            },
          },
          audit.write,
        ],
        admin.rawToken
      );
      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Failed to save paused state.' });
        return;
      }
      res.json({ ok: true, status: 'paused', auditLogId: audit.logId, message: 'Subscription paused successfully.' });
    }
  );

  app.post(
    '/api/admin/payments/subscriptions/:subscriptionId/resume',
    async (req: Request, res: Response) => {
      const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users']);
      if (!admin) {
        res.status(403).json({ error: 'Admin permission required.' });
        return;
      }
      const safeSubId = sanitizeIdForFirestore(String(req.params.subscriptionId || ''), 'sub');
      const existing = await fetchFirestoreDocAsCaller('subscriptions', safeSubId, admin.rawToken);
      if (!existing) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }

      const rzp = getRazorpayClient();
      const rzpSubId = String(existing.razorpaySubscriptionId || safeSubId);
      if (rzp && rzpSubId.startsWith('sub_') && !rzpSubId.startsWith('sub_test_')) {
        try {
          await rzp.subscriptions.resume(rzpSubId, { resume_at: 'now' });
        } catch (err) {
          res.status(502).json({
            error: err instanceof Error ? err.message : 'Razorpay resume call failed.',
          });
          return;
        }
      }

      const nowMs = Date.now();
      const currentEnd = Number(existing.currentPeriodEnd) || 0;
      const nextPeriodEnd = currentEnd > nowMs ? currentEnd : nowMs + 30 * 24 * 60 * 60 * 1000;

      const reasonText =
        typeof (req.body as { reason?: string })?.reason === 'string'
          ? (req.body as { reason?: string }).reason!.trim().slice(0, 300)
          : 'Resumed via Admin Payments panel';
      const audit = buildPaymentAuditLogWrite({
        adminId: admin.uid,
        adminEmail: admin.email,
        action: 'resume',
        targetType: 'subscription',
        targetId: safeSubId,
        reason: reasonText,
        metadata: {
          previousStatus: String(existing.status || 'paused'),
          userId: String(existing.userId || existing.uid || ''),
        },
        nowMs,
      });

      const commitRes = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                ...existing,
                status: 'active',
                cancelAtCycleEnd: false,
                currentPeriodEnd: nextPeriodEnd,
                proAccessUntil: nextPeriodEnd,
                updatedAt: nowMs,
              }),
            },
          },
          audit.write,
        ],
        admin.rawToken
      );
      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Failed to save active state.' });
        return;
      }
      res.json({ ok: true, status: 'active', auditLogId: audit.logId, message: 'Subscription resumed successfully.' });
    }
  );

  app.post(
    '/api/admin/payments/subscriptions/:subscriptionId/cancel',
    async (req: Request, res: Response) => {
      const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users']);
      if (!admin) {
        res.status(403).json({ error: 'Admin permission required.' });
        return;
      }
      const safeSubId = sanitizeIdForFirestore(String(req.params.subscriptionId || ''), 'sub');
      const cancelAtCycleEnd = Boolean((req.body as { cancelAtCycleEnd?: boolean })?.cancelAtCycleEnd);
      const existing = await fetchFirestoreDocAsCaller('subscriptions', safeSubId, admin.rawToken);
      if (!existing) {
        res.status(404).json({ error: 'Subscription not found.' });
        return;
      }

      const rzp = getRazorpayClient();
      const rzpSubId = String(existing.razorpaySubscriptionId || safeSubId);
      if (rzp && rzpSubId.startsWith('sub_') && !rzpSubId.startsWith('sub_test_')) {
        try {
          await rzp.subscriptions.cancel(rzpSubId, cancelAtCycleEnd);
        } catch (err) {
          res.status(502).json({
            error: err instanceof Error ? err.message : 'Razorpay cancel call failed.',
          });
          return;
        }
      }

      const nowMs = Date.now();
      const nextPeriodEnd = cancelAtCycleEnd
        ? Number(existing.currentPeriodEnd) || nowMs
        : nowMs;

      const reasonText =
        typeof (req.body as { reason?: string })?.reason === 'string'
          ? (req.body as { reason?: string }).reason!.trim().slice(0, 300)
          : cancelAtCycleEnd
          ? 'Cancelled at cycle end via Admin Payments panel'
          : 'Cancelled immediately via Admin Payments panel';
      const audit = buildPaymentAuditLogWrite({
        adminId: admin.uid,
        adminEmail: admin.email,
        action: 'cancel',
        targetType: 'subscription',
        targetId: safeSubId,
        reason: reasonText,
        metadata: {
          cancelAtCycleEnd,
          userId: String(existing.userId || existing.uid || ''),
        },
        nowMs,
      });

      const commitRes = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                ...existing,
                status: 'cancelled',
                cancelAtCycleEnd,
                currentPeriodEnd: nextPeriodEnd,
                proAccessUntil: nextPeriodEnd,
                graceUntil: null,
                updatedAt: nowMs,
              }),
            },
          },
          audit.write,
        ],
        admin.rawToken
      );
      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Failed to cancel subscription.' });
        return;
      }

      res.json({
        ok: true,
        status: 'cancelled',
        cancelAtCycleEnd,
        auditLogId: audit.logId,
        message: cancelAtCycleEnd
          ? 'Subscription will cancel at the end of the current cycle.'
          : 'Subscription cancelled immediately and access revoked.',
      });
    }
  );

  app.post('/api/admin/payments/refund', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users']);
    if (!admin) {
      res.status(403).json({ error: 'Admin permission required.' });
      return;
    }

    const { paymentId, amountPaise, reason } = req.body as {
      paymentId?: string;
      amountPaise?: number;
      reason?: string;
    };
    if (!paymentId || typeof paymentId !== 'string') {
      res.status(400).json({ error: 'Payment ID is required.' });
      return;
    }

    const safePayId = sanitizeIdForFirestore(paymentId, 'pay');
    const existing = await fetchFirestoreDocAsCaller('payments', safePayId, admin.rawToken);
    if (!existing) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }

    const totalPaise =
      Number(existing.amountPaise) || Math.round((Number(existing.amountINR) || 0) * 100);
    if (totalPaise <= 0) {
      res.status(400).json({ error: 'Cannot refund a zero-value transaction.' });
      return;
    }

    const requestedPaise =
      amountPaise !== undefined && Number.isFinite(Number(amountPaise)) && Number(amountPaise) > 0
        ? Math.round(Number(amountPaise))
        : totalPaise;

    if (requestedPaise < 100 || requestedPaise > totalPaise) {
      res.status(400).json({
        error: `Refund amount must be between ₹1 and ₹${Math.round(totalPaise / 100)}.`,
      });
      return;
    }

    const rzp = getRazorpayClient();
    const rzpPayId = String(existing.razorpayPaymentId || existing.paymentId || safePayId);
    let refundId = `rfnd_admin_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;

    if (rzp && rzpPayId.startsWith('pay_') && !rzpPayId.startsWith('pay_sv_')) {
      try {
        const refundResp = await rzp.payments.refund(rzpPayId, {
          amount: requestedPaise,
          notes: {
            refundedBy: admin.email,
            reason: String(reason || 'Admin refund').slice(0, 120),
          },
        });
        if ((refundResp as { id?: string })?.id) {
          refundId = String((refundResp as { id?: string }).id);
        }
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Razorpay refund API failed.',
        });
        return;
      }
    }

    const nowMs = Date.now();
    const prevRefunded = Number(existing.refundedAmountPaise) || 0;
    const totalRefundedPaise = Math.min(totalPaise, prevRefunded + requestedPaise);
    const nextStatus = totalRefundedPaise >= totalPaise ? 'refunded' : 'partially_refunded';
    const isManualOrComped =
      existing.planId === 'manual_grant' || existing.provider === 'admin_grant';
    const shouldRevokeAccess = nextStatus === 'refunded' && !isManualOrComped;

    const audit = buildPaymentAuditLogWrite({
      adminId: admin.uid,
      adminEmail: admin.email,
      action: 'refund',
      targetType: 'payment',
      targetId: safePayId,
      reason: String(reason || (nextStatus === 'refunded' ? 'Full refund' : 'Partial refund')).slice(0, 300),
      metadata: {
        refundId,
        amountPaise: requestedPaise,
        totalRefundedPaise,
        isPartial: nextStatus === 'partially_refunded',
        revokedAccess: shouldRevokeAccess,
        userId: String(existing.userId || existing.uid || ''),
      },
      nowMs,
    });

    const writes: Array<Record<string, unknown>> = [
      {
        update: {
          name: getFirestoreDocResourceName(`payments/${safePayId}`),
          fields: encodeDocumentFields({
            ...existing,
            status: nextStatus,
            refundId,
            refundedAmountPaise: totalRefundedPaise,
            updatedAt: nowMs,
          }),
        },
      },
      audit.write,
    ];

    // Partial-Refund Guard: ONLY revoke access on FULL refund of paid non-manual pass
    if (shouldRevokeAccess) {
      const linkedSubId = String(existing.razorpaySubscriptionId || '').trim();
      if (linkedSubId) {
        const subDoc = await fetchFirestoreDocAsCaller(
          'subscriptions',
          sanitizeIdForFirestore(linkedSubId, 'sub'),
          admin.rawToken
        );
        if (subDoc && subDoc.planId !== 'manual_grant') {
          const safeLinkedSubId = sanitizeIdForFirestore(linkedSubId, 'sub');
          writes.push({
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeLinkedSubId}`),
              fields: encodeDocumentFields({
                ...subDoc,
                status: 'cancelled',
                currentPeriodEnd: nowMs,
                proAccessUntil: nowMs,
                graceUntil: null,
                updatedAt: nowMs,
              }),
            },
          });
        }
      }
      const linkedUid = String(existing.userId || existing.uid || '').trim();
      if (linkedUid && !linkedUid.includes('/')) {
        writes.push({
          update: {
            name: getFirestoreDocResourceName(`users/${linkedUid}`),
            fields: {
              ...encodeDocumentFields({
                hasAllAccessPass: false,
              }),
              validUntil: { timestampValue: new Date(nowMs).toISOString() },
              proAccessUntil: { timestampValue: new Date(nowMs).toISOString() },
            },
          },
          updateMask: {
            fieldPaths: ['hasAllAccessPass', 'validUntil', 'proAccessUntil', 'updatedAt'],
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }
    }

    const commitRes = await commitFirestoreWritesAsCaller(writes, admin.rawToken);

    if (!commitRes.ok) {
      res.status(500).json({ error: commitRes.error || 'Could not record refund.' });
      return;
    }

    res.json({
      ok: true,
      refundId,
      refundedAmountPaise: totalRefundedPaise,
      status: nextStatus,
      revokedAccess: shouldRevokeAccess,
      auditLogId: audit.logId,
      message:
        nextStatus === 'refunded'
          ? `Full refund of ₹${Math.round(requestedPaise / 100)} issued (${refundId})${
              shouldRevokeAccess ? ' and access revoked.' : '.'
            }`
          : `Partial refund of ₹${Math.round(requestedPaise / 100)} issued (${refundId}). Student access preserved.`,
    });
  });

  app.post('/api/admin/payments/grant-access', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users']);
    if (!admin) {
      res.status(403).json({ error: 'Admin permission required.' });
      return;
    }

    const { userId, userEmail, userName, days, planTitle, reason } = req.body as {
      userId?: string;
      userEmail?: string;
      userName?: string;
      days?: number;
      planTitle?: string;
      reason?: string;
    };

    const cleanUid = typeof userId === 'string' ? userId.trim() : '';
    const cleanDays = Math.floor(Number(days) || 0);
    if (!cleanUid || cleanUid.includes('/') || cleanDays < 1 || cleanDays > 3650) {
      res.status(400).json({ error: 'Valid student ID and duration (1–3650 days) are required.' });
      return;
    }

    const nowMs = Date.now();
    const expiresAtMs = nowMs + cleanDays * 24 * 60 * 60 * 1000;
    const grantId = `grant_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
    const safeTitle = String(planTitle || `Admin Complimentary Access (${cleanDays}d)`).slice(0, 100);
    const safeNote = String(reason || `Granted by ${admin.email}`).slice(0, 160);

    const commitRes = await commitFirestoreWritesAsCaller(
      [
        {
          update: {
            name: getFirestoreDocResourceName(`subscriptions/${grantId}`),
            fields: encodeDocumentFields({
              id: grantId,
              userId: cleanUid,
              uid: cleanUid,
              userEmail: String(userEmail || '').slice(0, 200),
              userName: String(userName || '').slice(0, 100),
              razorpaySubscriptionId: grantId,
              planId: 'manual_grant',
              planName: safeTitle,
              billingType: 'one_time',
              status: 'active',
              currentPeriodEnd: expiresAtMs,
              graceUntil: null,
              cancelAtCycleEnd: false,
              amountPaise: 0,
              amountINR: 0,
              interval: 'one_time',
              manualAccessNote: safeNote,
              createdAt: nowMs,
              updatedAt: nowMs,
            }),
          },
        },
        {
          update: {
            name: getFirestoreDocResourceName(`users/${cleanUid}/active_passes/${grantId}`),
            fields: {
              ...encodeDocumentFields({
                id: grantId,
                paymentId: grantId,
                orderId: grantId,
                planId: 'manual_grant',
                planTitle: safeTitle,
                accessScope: {
                  isAllAccess: true,
                  allowedCategories: [],
                  allowedExams: [],
                },
                amountINR: 0,
                status: 'active',
              }),
              purchasedAt: { timestampValue: new Date(nowMs).toISOString() },
              expiresAt: { timestampValue: new Date(expiresAtMs).toISOString() },
            },
          },
        },
        {
          update: {
            name: getFirestoreDocResourceName(`payments/${grantId}`),
            fields: encodeDocumentFields({
              id: grantId,
              paymentId: grantId,
              orderId: grantId,
              uid: cleanUid,
              userId: cleanUid,
              userEmail: String(userEmail || '').slice(0, 200),
              paymentType: 'manual_grant',
              billingType: 'one_time',
              itemId: 'manual_grant',
              planId: 'manual_grant',
              planTitle: safeTitle,
              title: `${safeTitle} — ${safeNote}`.slice(0, 140),
              amountINR: 0,
              amountPaise: 0,
              currency: 'INR',
              provider: 'admin_grant',
              status: 'captured',
              createdAt: nowMs,
            }),
          },
        },
        buildPaymentAuditLogWrite({
          adminId: admin.uid,
          adminEmail: admin.email,
          action: 'manual_grant',
          targetType: 'user',
          targetId: cleanUid,
          reason: safeNote,
          metadata: {
            grantId,
            days: cleanDays,
            planTitle: safeTitle,
          },
          nowMs,
        }).write,
      ],
      admin.rawToken
    );

    if (!commitRes.ok) {
      res.status(500).json({ error: commitRes.error || 'Could not grant manual access.' });
      return;
    }

    // Sync target user's profile summary so client checks stay consistent with active_passes
    const adminDb = getSafeAdminFirestore();
    if (adminDb) {
      await adminDb
        .doc(`users/${cleanUid}`)
        .set(
          {
            activePassPlanId: 'manual_grant',
            activePassName: safeTitle,
            validUntil: new Date(expiresAtMs),
            lastPassId: grantId,
            hasAllAccessPass: true,
            updatedAt: new Date(nowMs),
          },
          { merge: true }
        )
        .catch(() => {});
    } else {
      await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`users/${cleanUid}`),
              fields: {
                ...encodeDocumentFields({
                  activePassPlanId: 'manual_grant',
                  activePassName: safeTitle,
                  lastPassId: grantId,
                  hasAllAccessPass: true,
                }),
                validUntil: { timestampValue: new Date(expiresAtMs).toISOString() },
              },
            },
            updateMask: {
              fieldPaths: [
                'activePassPlanId',
                'activePassName',
                'validUntil',
                'lastPassId',
                'hasAllAccessPass',
                'updatedAt',
              ],
            },
            updateTransforms: [
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ],
        admin.rawToken
      ).catch(() => {});
    }

    res.json({
      ok: true,
      grantId,
      expiresAt: expiresAtMs,
      message: `Granted ${cleanDays} days of All-Access without charge.`,
    });
  });

  app.get('/api/admin/payments/audit-logs', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users', 'view_overview']);
    if (!admin) {
      res.status(403).json({ error: 'Admin permission required.' });
      return;
    }

    const adminDb = getSafeAdminFirestore();
    if (adminDb) {
      try {
        const snap = await adminDb
          .collection('payment_audit_logs')
          .orderBy('createdAt', 'desc')
          .limit(50)
          .get();
        const logs = snap.docs.map((d) => d.data());
        res.json({ logs });
        return;
      } catch {
        // Fall through to caller-token REST query
      }
    }

    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(
        FIRESTORE_DB_ID
      )}/documents:runQuery`;
      const queryResp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.rawToken}`,
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'payment_audit_logs' }],
            orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
            limit: 50,
          },
        }),
      });
      if (!queryResp.ok) {
        res.json({ logs: [] });
        return;
      }
      const rows = (await queryResp.json()) as Array<{
        document?: { fields?: Record<string, Record<string, unknown>> };
      }>;
      const logs = rows
        .map((r) => r.document?.fields)
        .filter((f): f is Record<string, Record<string, unknown>> => Boolean(f))
        .map((fields) => {
          const readStr = (k: string) => String(fields[k]?.stringValue || '');
          const readInt = (k: string) => Number(fields[k]?.integerValue || 0);
          return {
            id: readStr('id'),
            adminId: readStr('adminId'),
            adminEmail: readStr('adminEmail'),
            action: readStr('action'),
            targetType: readStr('targetType'),
            targetId: readStr('targetId'),
            reason: readStr('reason'),
            createdAt: readInt('createdAt'),
          };
        });
      res.json({ logs });
    } catch {
      res.json({ logs: [] });
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Payment Config, Razorpay Order Creation & Cryptographic Verification
  // ---------------------------------------------------------------------------
  app.get('/api/payments/config', (_req: Request, res: Response) => {
    const configured = isRazorpayConfigured();
    res.json({
      razorpayConfigured: configured,
      keyId: configured ? process.env.RAZORPAY_KEY_ID?.trim() : null,
    });
  });

  app.post(
    '/api/payments/create-order',
    verifyAppCheckMiddleware,
    paymentOrderRateLimiter,
    async (req: Request, res: Response) => {
      prunePendingOrders();
      const user = await verifyOptionalBearer(req);
      if (!user) {
        res.status(401).json({ error: 'Authentication required to create an order.' });
        return;
      }
      if (isDisposableEmailServer(user.email)) {
        res.status(403).json({ error: 'Disposable email addresses cannot be used for checkout.' });
        return;
      }

    const { planId, couponId, useWallet } = req.body as {
      planId?: string;
      couponId?: string;
      useWallet?: boolean;
    };

    if (typeof planId !== 'string' || planId.length < 1 || planId.length > 128) {
      res.status(400).json({ error: 'Invalid pass plan ID.' });
      return;
    }

    // 1. Fetch authoritative live pricing plan directly from Firestore (pricing_plans first, then legacy pass_plans)
    const dynamicPlan = await fetchFirestoreDocAsCaller('pricing_plans', planId, user.rawToken);
    const legacyPlan = dynamicPlan
      ? null
      : await fetchFirestoreDocAsCaller('pass_plans', planId, user.rawToken);

    const livePlan = dynamicPlan || legacyPlan;
    const rawPriceInr = dynamicPlan
      ? Number(dynamicPlan.priceINR)
      : Number(legacyPlan?.priceInr);
    const rawDurationDays = dynamicPlan
      ? Number(dynamicPlan.validityDays)
      : Number(legacyPlan?.durationDays);

    if (
      !livePlan ||
      livePlan.isActive !== true ||
      !Number.isFinite(rawPriceInr) ||
      rawPriceInr <= 0 ||
      !Number.isFinite(rawDurationDays) ||
      rawDurationDays <= 0
    ) {
      res.status(404).json({ error: 'Selected pass plan is unavailable or inactive.' });
      return;
    }

    const planName = String(
      (dynamicPlan ? dynamicPlan.title : legacyPlan?.name) || 'Unlimited Pass'
    ).slice(0, 100);
    const originalPriceInr = Math.max(1, Math.floor(rawPriceInr));
    const durationDays = Math.max(1, Math.floor(rawDurationDays));
    const dynamicScope =
      dynamicPlan && typeof dynamicPlan.accessScope === 'object' && dynamicPlan.accessScope !== null
        ? (dynamicPlan.accessScope as {
            isAllAccess?: boolean;
            allowedCategories?: unknown[];
            allowedExams?: unknown[];
          })
        : null;
    const allowedCategories = dynamicScope
      ? dynamicScope.isAllAccess
        ? []
        : Array.isArray(dynamicScope.allowedCategories)
        ? dynamicScope.allowedCategories.filter((c): c is string => typeof c === 'string')
        : []
      : Array.isArray(legacyPlan?.allowedCategories)
      ? legacyPlan.allowedCategories.filter((c): c is string => typeof c === 'string')
      : [];
    const scopeLabel =
      typeof legacyPlan?.scopeLabel === 'string'
        ? legacyPlan.scopeLabel.slice(0, 80)
        : dynamicScope?.isAllAccess
        ? 'All Competitive Exams'
        : allowedCategories.join(' + ').slice(0, 80);

    // 2. Independently validate & compute coupon discount from live Firestore
    let verifiedCouponId = '';
    let verifiedCouponCode = '';
    let verifiedCouponDiscountInr = 0;

    if (typeof couponId === 'string' && couponId.trim().length > 0) {
      const liveCoupon = await fetchFirestoreDocAsCaller('coupons', couponId.trim(), user.rawToken);
      if (!liveCoupon || liveCoupon.isActive !== true) {
        res.status(400).json({ error: 'Coupon is invalid or currently paused.' });
        return;
      }

      if (typeof liveCoupon.expiresAt === 'string' && Date.parse(liveCoupon.expiresAt) < Date.now()) {
        res.status(400).json({ error: 'This coupon code has expired.' });
        return;
      }

      const usageLimit = Math.max(0, Math.floor(Number(liveCoupon.usageLimit) || 0));
      const usedCount = Math.max(0, Math.floor(Number(liveCoupon.usedCount) || 0));
      if (usageLimit > 0 && usedCount >= usageLimit) {
        res.status(400).json({ error: 'This coupon has reached its maximum usage limit.' });
        return;
      }

      const minOrderInr = Math.max(0, Math.floor(Number(liveCoupon.minOrderInr) || 0));
      if (originalPriceInr < minOrderInr) {
        res.status(400).json({
          error: `Minimum order of ₹${minOrderInr} is required for this coupon.`,
        });
        return;
      }

      // Enforce exam category & specific plan scope restrictions server-side
      const couponPlanIds = Array.isArray(liveCoupon.applicablePlanIds)
        ? liveCoupon.applicablePlanIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
      if (couponPlanIds.length > 0 && !couponPlanIds.includes(planId)) {
        res.status(400).json({
          error: 'This coupon code is not valid for the selected pass plan.',
        });
        return;
      }

      const couponAllowedCats = Array.isArray(liveCoupon.allowedCategories)
        ? liveCoupon.allowedCategories.filter((c): c is string => typeof c === 'string' && c.length > 0)
        : [];
      if (couponAllowedCats.length > 0) {
        const matchesExamCategory =
          allowedCategories.length > 0 &&
          allowedCategories.some((cat) => couponAllowedCats.includes(cat));
        if (!matchesExamCategory) {
          res.status(400).json({
            error: 'This coupon code is restricted to specific exam passes only.',
          });
          return;
        }
      }

      const discountType = liveCoupon.discountType === 'percent' ? 'percent' : 'flat';
      const discountValue = Math.max(0, Math.floor(Number(liveCoupon.discountValue) || 0));
      const maxDiscountInr = Math.max(0, Math.floor(Number(liveCoupon.maxDiscountInr) || 0));

      let disc =
        discountType === 'percent'
          ? Math.floor((originalPriceInr * discountValue) / 100)
          : discountValue;
      if (discountType === 'percent' && maxDiscountInr > 0) {
        disc = Math.min(disc, maxDiscountInr);
      }
      verifiedCouponDiscountInr = Math.max(0, Math.min(originalPriceInr, disc));
      if (verifiedCouponDiscountInr > 0) {
        verifiedCouponId = couponId.trim();
        verifiedCouponCode = String(liveCoupon.code || '').toUpperCase().slice(0, 40);
      }
    }

    const afterCouponInr = Math.max(0, originalPriceInr - verifiedCouponDiscountInr);

    // 3. Independently verify caller's referral wallet balance from live Firestore /users/{uid}
    let verifiedWalletUsedInr = 0;
    if (useWallet === true && afterCouponInr > 0) {
      const liveUser = await fetchFirestoreDocAsCaller('users', user.uid, user.rawToken);
      const earned = Math.max(0, Math.floor(Number(liveUser?.walletEarnedInr) || 0));
      const spent = Math.max(0, Math.floor(Number(liveUser?.walletSpentInr) || 0));
      const availableWallet = Math.max(0, earned - spent);
      verifiedWalletUsedInr = Math.min(availableWallet, afterCouponInr);
    }

    const finalPayableInr = Math.max(0, afterCouponInr - verifiedWalletUsedInr);
    const amountPaise = finalPayableInr * 100;
    const receipt = `scorevault_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    // Case A: 100% covered by verified coupon + referral wallet (₹0 payable — valid even with live Razorpay!)
    if (finalPayableInr === 0) {
      const freeOrderId = `free_order_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      pendingPaymentOrders.set(freeOrderId, {
        orderId: freeOrderId,
        userId: user.uid,
        planId,
        mode: 'free_coupon',
        amountPaise: 0,
        couponId: verifiedCouponId,
        couponCode: verifiedCouponCode,
        couponDiscountInr: verifiedCouponDiscountInr,
        walletUsedInr: verifiedWalletUsedInr,
        createdAt: Date.now(),
      });
      res.json({
        mode: 'free_coupon',
        orderId: freeOrderId,
        amount: 0,
        currency: 'INR',
        keyId: null,
        planId,
        planName,
        allowedCategories,
        scopeLabel,
        verifiedOriginalInr: originalPriceInr,
        verifiedCouponDiscountInr,
        verifiedWalletUsedInr,
        verifiedPayableInr: 0,
      });
      return;
    }

    // Case B: Demo mode fallback ONLY when Razorpay credentials are not yet configured
    if (!isRazorpayConfigured()) {
      const demoOrderId = `demo_order_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      pendingPaymentOrders.set(demoOrderId, {
        orderId: demoOrderId,
        userId: user.uid,
        planId,
        mode: 'demo',
        amountPaise,
        couponId: verifiedCouponId,
        couponCode: verifiedCouponCode,
        couponDiscountInr: verifiedCouponDiscountInr,
        walletUsedInr: verifiedWalletUsedInr,
        createdAt: Date.now(),
      });
      res.json({
        mode: 'demo',
        orderId: demoOrderId,
        amount: amountPaise,
        currency: 'INR',
        keyId: null,
        planId,
        planName,
        allowedCategories,
        scopeLabel,
        verifiedOriginalInr: originalPriceInr,
        verifiedCouponDiscountInr,
        verifiedWalletUsedInr,
        verifiedPayableInr: finalPayableInr,
      });
      return;
    }

    // Case C: Live Razorpay Orders API using server-computed verified payable amount
    try {
      const keyId = process.env.RAZORPAY_KEY_ID!.trim();
      const keySecret = process.env.RAZORPAY_KEY_SECRET!.trim();
      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

      const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${authHeader}`,
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
          notes: {
            uid: user.uid,
            userId: user.uid,
            planId,
            planName: planName.slice(0, 80),
            durationDays: String(durationDays),
            couponCode: verifiedCouponCode,
            couponDiscountInr: String(verifiedCouponDiscountInr),
            walletUsedInr: String(verifiedWalletUsedInr),
          },
        }),
      });

      if (!rzpResponse.ok) {
        const text = await rzpResponse.text();
        res.status(502).json({ error: `Razorpay order creation failed: ${text.slice(0, 200)}` });
        return;
      }

      const order = (await rzpResponse.json()) as {
        id: string;
        amount: number;
        currency: string;
      };

      pendingPaymentOrders.set(order.id, {
        orderId: order.id,
        userId: user.uid,
        planId,
        mode: 'razorpay',
        amountPaise: order.amount,
        couponId: verifiedCouponId,
        couponCode: verifiedCouponCode,
        couponDiscountInr: verifiedCouponDiscountInr,
        walletUsedInr: verifiedWalletUsedInr,
        createdAt: Date.now(),
      });

      res.json({
        mode: 'razorpay',
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId,
        planId,
        planName,
        allowedCategories,
        scopeLabel,
        verifiedOriginalInr: originalPriceInr,
        verifiedCouponDiscountInr,
        verifiedWalletUsedInr,
        verifiedPayableInr: finalPayableInr,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to reach Razorpay Orders API.',
      });
    }
  });

  app.post('/api/payments/verify', async (req: Request, res: Response) => {
    const user = await verifyOptionalBearer(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required to verify payment.' });
      return;
    }

    const { mode, orderId, paymentId, signature } = req.body as {
      mode?: 'razorpay' | 'demo' | 'free_coupon';
      orderId?: string;
      paymentId?: string;
      signature?: string;
    };

    if (typeof orderId !== 'string' || orderId.length < 3 || orderId.length > 128) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }

    const pending = pendingPaymentOrders.get(orderId);
    if (pending && pending.userId !== user.uid) {
      res.status(403).json({ error: 'Order does not belong to the authenticated account.' });
      return;
    }

    if (mode === 'free_coupon') {
      if (!pending || pending.mode !== 'free_coupon' || pending.amountPaise !== 0) {
        res.status(403).json({ error: 'Invalid or expired ₹0 coupon/wallet order.' });
        return;
      }
      pendingPaymentOrders.delete(orderId);
      res.json({
        verified: true,
        provider: 'free_coupon',
        orderId,
        paymentId: `free_pay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      });
      return;
    }

    if (mode === 'demo') {
      if (isRazorpayConfigured() || hasLiveRazorpaySecret()) {
        res.status(403).json({ error: 'Demo checkout is disabled when live Razorpay is active.' });
        return;
      }
      if (!pending || pending.mode !== 'demo') {
        res.status(400).json({ error: 'Demo order not found or expired.' });
        return;
      }
      pendingPaymentOrders.delete(orderId);
      res.json({
        verified: true,
        provider: 'demo',
        orderId,
        paymentId: `demo_pay_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      });
      return;
    }

    const cleanPayId = typeof paymentId === 'string' ? paymentId.trim() : '';
    const cleanSig = typeof signature === 'string' ? signature.trim() : '';
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';

    if (!keySecret || !RZP_ORDER_ID_RE.test(orderId) || !RZP_PAY_ID_RE.test(cleanPayId)) {
      res.status(400).json({ error: 'Invalid or missing Razorpay verification parameters.' });
      return;
    }
    if (!cleanSig) {
      res.status(401).json({ error: 'Missing Razorpay payment signature.' });
      return;
    }

    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${cleanPayId}`)
      .digest('hex');

    if (!timingSafeHexEqual(expectedSig, cleanSig)) {
      res.status(401).json({ error: 'Payment signature verification failed.' });
      return;
    }

    const nowMs = Date.now();
    prunePaymentCaches(nowMs);
    const cached = recentlyVerifiedPaymentIds.get(cleanPayId);
    if (cached && cached.uid !== user.uid) {
      res.status(403).json({ error: 'Payment does not belong to the authenticated account.' });
      return;
    }

    pendingPaymentOrders.delete(orderId);
    recentlyVerifiedPaymentIds.set(cleanPayId, {
      uid: user.uid,
      orderId,
      verifiedAt: nowMs,
    });
    res.json({
      verified: true,
      alreadyProcessed: Boolean(cached),
      provider: 'razorpay',
      orderId,
      paymentId: cleanPayId,
      webhookConfirmed: verifiedWebhookPayments.has(orderId),
    });
  });

  // ---------------------------------------------------------------------------
  // 2a. Hardened Unified Checkout Order & HMAC-SHA256 Verification Routes
  //     (/api/create-razorpay-order & /api/verify-razorpay-payment)
  // ---------------------------------------------------------------------------
  const unifiedOrderCooldowns = new Map<string, number[]>();

  app.post('/api/create-razorpay-order', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required to create a Razorpay order.' });
      return;
    }

    // Server-side rate limit: max 3 checkout attempts per 10 minutes per UID
    const nowMs = Date.now();
    const windowMs = 10 * 60 * 1000;
    const recent = (unifiedOrderCooldowns.get(caller.uid) || []).filter(
      (ts) => ts > nowMs - windowMs
    );
    if (recent.length >= 3) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - nowMs) / 1000));
      res.status(429).json({
        error: `Too many checkout attempts. Please wait ${Math.ceil(retryAfterSec / 60)} minute(s) before trying again.`,
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    const rzp = getRazorpayClient();
    if (!rzp) {
      res.status(503).json({
        error: 'Razorpay is not active yet. Please use UPI QR payment.',
      });
      return;
    }

    const { paymentType, itemId, planId, title, amountINR, couponId, useWallet } = (req.body || {}) as {
      paymentType?: string;
      itemId?: string;
      planId?: string;
      title?: string;
      amountINR?: number;
      couponId?: string;
      useWallet?: boolean;
    };

    const allowedTypes = new Set(['exam_pass', 'single_unlock', 'vault_fuel', 'duel_flair']);
    if (!paymentType || !allowedTypes.has(paymentType)) {
      res.status(400).json({ error: 'Invalid paymentType.' });
      return;
    }

    let authoritativeAmountINR = Math.round(Number(amountINR) || 0);
    let originalAmountINR = authoritativeAmountINR;
    let verifiedCouponId = '';
    let verifiedCouponCode = '';
    let verifiedCouponDiscountInr = 0;
    let verifiedWalletUsedInr = 0;
    let planAllowedCategories: string[] = [];

    // Authoritative fixed banking course prices + Firestore price lookup for exam_pass
    const FIXED_BANKING_COURSE_PRICES: Record<string, number> = {
      course_sbi_clerk_499: 499,
      course_ibps_clerk_499: 499,
      course_sbi_ibps_po_999: 999,
      course_banking_combo_1499: 1499,
    };
    if (paymentType === 'exam_pass' && typeof planId === 'string' && planId.trim()) {
      const cleanPlanId = sanitizeIdForFirestore(planId.trim(), 'plan');
      if (FIXED_BANKING_COURSE_PRICES[cleanPlanId]) {
        authoritativeAmountINR = FIXED_BANKING_COURSE_PRICES[cleanPlanId];
      } else {
        const pricingDoc = await fetchFirestoreDocAsCaller(
          'pricing_plans',
          cleanPlanId,
          caller.rawToken
        );
        const legacyPassDoc = !pricingDoc
          ? await fetchFirestoreDocAsCaller('pass_plans', cleanPlanId, caller.rawToken)
          : null;
        const planPrice = Number(pricingDoc?.priceINR ?? legacyPassDoc?.priceInr ?? 0);
        if (Number.isFinite(planPrice) && planPrice >= 10) {
          authoritativeAmountINR = Math.round(planPrice);
        }
        const rawScope =
          pricingDoc && typeof pricingDoc.accessScope === 'object' && pricingDoc.accessScope !== null
            ? (pricingDoc.accessScope as { isAllAccess?: boolean; allowedCategories?: unknown[] })
            : null;
        if (rawScope && !rawScope.isAllAccess && Array.isArray(rawScope.allowedCategories)) {
          planAllowedCategories = rawScope.allowedCategories.filter(
            (c): c is string => typeof c === 'string' && c.length > 0
          );
        } else if (Array.isArray(legacyPassDoc?.allowedCategories)) {
          planAllowedCategories = legacyPassDoc.allowedCategories.filter(
            (c): c is string => typeof c === 'string' && c.length > 0
          );
        }
      }
      originalAmountINR = authoritativeAmountINR;

      // Independently verify coupon code discount against live Firestore
      if (typeof couponId === 'string' && couponId.trim().length > 0) {
        const cleanCouponId = sanitizeIdForFirestore(couponId.trim(), 'coupon');
        const liveCoupon = await fetchFirestoreDocAsCaller('coupons', cleanCouponId, caller.rawToken);
        if (!liveCoupon || liveCoupon.isActive !== true) {
          res.status(400).json({ error: 'Coupon is invalid or currently paused.' });
          return;
        }
        if (typeof liveCoupon.expiresAt === 'string' && Date.parse(liveCoupon.expiresAt) < Date.now()) {
          res.status(400).json({ error: 'This coupon code has expired.' });
          return;
        }
        const usageLimit = Math.max(0, Math.floor(Number(liveCoupon.usageLimit) || 0));
        const usedCount = Math.max(0, Math.floor(Number(liveCoupon.usedCount) || 0));
        if (usageLimit > 0 && usedCount >= usageLimit) {
          res.status(400).json({ error: 'This coupon has reached its maximum usage limit.' });
          return;
        }
        const minOrderInr = Math.max(0, Math.floor(Number(liveCoupon.minOrderInr) || 0));
        if (originalAmountINR < minOrderInr) {
          res.status(400).json({ error: `Minimum order of ₹${minOrderInr} is required for this coupon.` });
          return;
        }
        const couponPlanIds = Array.isArray(liveCoupon.applicablePlanIds)
          ? liveCoupon.applicablePlanIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
          : [];
        if (couponPlanIds.length > 0 && !couponPlanIds.includes(cleanPlanId)) {
          res.status(400).json({ error: 'This coupon code is not valid for the selected pass plan.' });
          return;
        }
        const couponAllowedCats = Array.isArray(liveCoupon.allowedCategories)
          ? liveCoupon.allowedCategories.filter((c): c is string => typeof c === 'string' && c.length > 0)
          : [];
        if (couponAllowedCats.length > 0) {
          const matchesCat =
            planAllowedCategories.length > 0 &&
            planAllowedCategories.some((c) => couponAllowedCats.includes(c));
          if (!matchesCat) {
            res.status(400).json({ error: 'This coupon code is restricted to specific exam passes only.' });
            return;
          }
        }
        const discountType = liveCoupon.discountType === 'percent' ? 'percent' : 'flat';
        const discountValue = Math.max(0, Math.floor(Number(liveCoupon.discountValue) || 0));
        const maxDiscountInr = Math.max(0, Math.floor(Number(liveCoupon.maxDiscountInr) || 0));
        let disc =
          discountType === 'percent'
            ? Math.floor((originalAmountINR * discountValue) / 100)
            : discountValue;
        if (discountType === 'percent' && maxDiscountInr > 0) {
          disc = Math.min(disc, maxDiscountInr);
        }
        verifiedCouponDiscountInr = Math.max(0, Math.min(originalAmountINR, disc));
        if (verifiedCouponDiscountInr > 0) {
          verifiedCouponId = cleanCouponId;
          verifiedCouponCode = String(liveCoupon.code || '').toUpperCase().slice(0, 40);
        }
      }

      const afterCouponInr = Math.max(0, originalAmountINR - verifiedCouponDiscountInr);

      // Independently verify caller's referral points wallet balance
      if (useWallet === true && afterCouponInr > 0) {
        const liveUser = await fetchFirestoreDocAsCaller('users', caller.uid, caller.rawToken);
        const earned = Math.max(0, Math.floor(Number(liveUser?.walletEarnedInr) || 0));
        const spent = Math.max(0, Math.floor(Number(liveUser?.walletSpentInr) || 0));
        const availableWallet = Math.max(0, earned - spent);
        const rawWallet = Math.min(availableWallet, afterCouponInr);
        // Keep Razorpay minimum payable at ₹10 if not 100% covered
        if (rawWallet > 0 && afterCouponInr > 10 && afterCouponInr - rawWallet > 0 && afterCouponInr - rawWallet < 10) {
          verifiedWalletUsedInr = Math.max(0, afterCouponInr - 10);
        } else {
          verifiedWalletUsedInr = rawWallet;
        }
      }

      authoritativeAmountINR = Math.max(0, afterCouponInr - verifiedWalletUsedInr);
    }

    if (
      !Number.isFinite(authoritativeAmountINR) ||
      authoritativeAmountINR < 10 ||
      authoritativeAmountINR > 100000
    ) {
      res.status(400).json({
        error: 'Checkout amount must be between ₹10 and ₹1,00,000.',
      });
      return;
    }

    const amountPaise = authoritativeAmountINR * 100;
    const safeItemId = sanitizeIdForFirestore(String(itemId || paymentType), paymentType);
    const safeTitle = String(title || 'Score Vault Unlock').trim().slice(0, 100);

    try {
      const order = (await rzp.orders.create({
        amount: amountPaise,
        currency: 'INR',
        receipt: `sv_${caller.uid.slice(0, 8)}_${Date.now().toString(36)}`.slice(0, 40),
        notes: {
          uid: caller.uid,
          paymentType,
          itemId: safeItemId,
          planId: planId ? String(planId).slice(0, 64) : '',
          couponCode: verifiedCouponCode,
        },
      })) as { id?: string };

      if (!order?.id) {
        throw new Error('Razorpay did not return an order ID.');
      }

      unifiedOrderCooldowns.set(caller.uid, [...recent, nowMs].slice(-3));
      pendingUnifiedOrders.set(order.id, {
        orderId: order.id,
        uid: caller.uid,
        paymentType,
        itemId: safeItemId,
        planId: planId ? sanitizeIdForFirestore(String(planId), 'plan') : undefined,
        title: safeTitle,
        amountINR: authoritativeAmountINR,
        amountPaise,
        originalAmountINR,
        couponId: verifiedCouponId || undefined,
        couponCode: verifiedCouponCode || undefined,
        couponDiscountInr: verifiedCouponDiscountInr || undefined,
        walletUsedInr: verifiedWalletUsedInr || undefined,
        createdAt: nowMs,
      });

      // Prune stale orders older than 2 hours
      for (const [key, val] of pendingUnifiedOrders.entries()) {
        if (nowMs - val.createdAt > 2 * 60 * 60 * 1000) {
          pendingUnifiedOrders.delete(key);
        }
      }

      res.json({
        order_id: order.id,
        amountINR: authoritativeAmountINR,
        amountPaise,
        originalAmountINR,
        couponDiscountInr: verifiedCouponDiscountInr,
        walletUsedInr: verifiedWalletUsedInr,
        currency: 'INR',
        keyId: getPublicRazorpayKeyId(),
      });
    } catch (err) {
      console.error('create-razorpay-order error:', err);
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to create Razorpay order.',
      });
    }
  });

  app.post('/api/verify-razorpay-payment', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentication required to verify payment.' });
      return;
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keySecret) {
      res.status(503).json({ error: 'RAZORPAY_KEY_SECRET is not configured on the server.' });
      return;
    }

    const body = (req.body || {}) as {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
      username?: string;
      displayName?: string;
      userEmail?: string;
      paymentType?: string;
      itemId?: string;
      title?: string;
      amountINR?: number;
      passConfig?: {
        planId?: string;
        planTitle?: string;
        validityDays?: number;
        accessScope?: {
          isAllAccess?: boolean;
          allowedCategories?: string[];
          allowedExams?: string[];
        };
      };
      duelFrameCount?: number;
    };

    const orderId = String(body.razorpay_order_id || '').trim();
    const paymentId = String(body.razorpay_payment_id || '').trim();
    const signature = String(body.razorpay_signature || '').trim();

    if (!orderId || !paymentId || !signature) {
      res.status(400).json({ error: 'Missing razorpay_order_id, razorpay_payment_id, or signature.' });
      return;
    }
    if (!RZP_ORDER_ID_RE.test(orderId)) {
      res.status(400).json({ error: 'Invalid Razorpay order ID format.' });
      return;
    }
    if (!RZP_PAY_ID_RE.test(paymentId)) {
      res.status(400).json({ error: 'Invalid Razorpay payment ID format.' });
      return;
    }

    const pending = pendingUnifiedOrders.get(orderId);
    if (pending && pending.uid !== caller.uid) {
      res.status(403).json({ error: 'Order ownership mismatch.' });
      return;
    }

    // Timing-safe HMAC-SHA256 verification of order_id|payment_id
    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    if (!timingSafeHexEqual(expectedSig, signature)) {
      res.status(401).json({ error: 'Invalid Razorpay payment signature.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    prunePaymentCaches(nowMs);

    // Fast in-memory idempotency guard
    const cachedPay = recentlyVerifiedPaymentIds.get(paymentId);
    if (cachedPay) {
      if (cachedPay.uid !== caller.uid) {
        res.status(403).json({ error: 'Payment ownership mismatch.' });
        return;
      }
      pendingUnifiedOrders.delete(orderId);
      res.json({
        verified: true,
        alreadyProcessed: true,
        paymentId,
        orderId,
        amountINR: pending?.amountINR ?? Math.max(10, Math.round(Number(body.amountINR) || 0)),
        status: 'captured',
      });
      return;
    }

    const amountINR = pending?.amountINR ?? Math.round(Number(body.amountINR) || 0);
    if (amountINR < 10) {
      res.status(400).json({ error: 'Verified amount below minimum ₹10 threshold.' });
      return;
    }

    const paymentType = pending?.paymentType || String(body.paymentType || 'exam_pass');
    const safeItemId = pending?.itemId || sanitizeIdForFirestore(String(body.itemId || paymentId), paymentType);
    const safeTitle = pending?.title || String(body.title || 'Score Vault Unlock').slice(0, 100);

    const paymentPayload: Record<string, unknown> = {
      id: paymentId,
      paymentId,
      razorpayPaymentId: paymentId,
      orderId,
      uid: caller.uid,
      userId: caller.uid,
      username: String(body.username || '').slice(0, 40),
      userEmail: String(body.userEmail || caller.email || '').slice(0, 200),
      paymentType,
      itemId: safeItemId,
      title: safeTitle,
      amountINR,
      amountPaise: amountINR * 100,
      currency: 'INR',
      provider: 'razorpay',
      status: 'captured',
      createdAt: nowMs,
      ...(pending?.originalAmountINR ? { originalAmountINR: pending.originalAmountINR } : {}),
      ...(pending?.couponId ? { couponId: pending.couponId } : {}),
      ...(pending?.couponCode ? { couponCode: pending.couponCode } : {}),
      ...(pending?.couponDiscountInr ? { couponDiscountInr: pending.couponDiscountInr } : {}),
      ...(pending?.walletUsedInr ? { walletUsedInr: pending.walletUsedInr } : {}),
    };

    const restWrites: Array<Record<string, unknown>> = [];
    const adminDb = getSafeAdminFirestore();

    try {
      // Parallel fetch for durable idempotency + existing expiry in one round-trip
      let existingPaymentDoc: Record<string, unknown> | null = null;
      let existingUserDoc: Record<string, unknown> | null = null;
      let existingUserValidMs = 0;

      if (adminDb) {
        const [paySnap, userSnap] = await Promise.all([
          adminDb.doc(`payments/${paymentId}`).get().catch(() => null),
          paymentType === 'exam_pass'
            ? adminDb.doc(`users/${caller.uid}`).get().catch(() => null)
            : Promise.resolve(null),
        ]);
        existingPaymentDoc = paySnap?.exists ? (paySnap.data() as Record<string, unknown>) : null;
        existingUserDoc = userSnap?.exists ? (userSnap.data() as Record<string, unknown>) : null;
        const rawValid = existingUserDoc?.validUntil as { toMillis?: () => number } | string | undefined;
        existingUserValidMs =
          rawValid && typeof rawValid === 'object' && typeof rawValid.toMillis === 'function'
            ? rawValid.toMillis()
            : rawValid
              ? Date.parse(String(rawValid)) || 0
              : 0;
      } else {
        const [payDoc, uDoc] = await Promise.all([
          fetchFirestoreDocAsCaller('payments', paymentId, caller.rawToken),
          paymentType === 'exam_pass'
            ? fetchFirestoreDocAsCaller('users', caller.uid, caller.rawToken)
            : Promise.resolve(null),
        ]);
        existingPaymentDoc = payDoc;
        existingUserDoc = uDoc;
        existingUserValidMs = existingUserDoc?.validUntil
          ? Date.parse(String(existingUserDoc.validUntil)) || 0
          : 0;
      }

      if (existingPaymentDoc) {
        const existingOwner = String(existingPaymentDoc.uid || existingPaymentDoc.userId || '');
        if (existingOwner && existingOwner !== caller.uid) {
          res.status(403).json({ error: 'Payment ownership mismatch.' });
          return;
        }
        recentlyVerifiedPaymentIds.set(paymentId, {
          uid: caller.uid,
          orderId,
          verifiedAt: nowMs,
        });
        pendingUnifiedOrders.delete(orderId);
        res.json({
          verified: true,
          alreadyProcessed: true,
          paymentId,
          orderId,
          amountINR: Number(existingPaymentDoc.amountINR) || amountINR,
          status: 'captured',
        });
        return;
      }

      const adminBatch = adminDb ? adminDb.batch() : null;

      if (paymentType === 'exam_pass' && (pending?.planId || body.passConfig?.planId)) {
        const cleanPlanId = sanitizeIdForFirestore(pending?.planId || body.passConfig!.planId!, 'plan');
        const cleanPlanTitle = String(body.passConfig?.planTitle || safeTitle).slice(0, 100);
        const serverPlan = SERVER_BILLING_PLANS[cleanPlanId];
        const validityDays = serverPlan
          ? serverPlan.validityDays
          : Math.max(1, Math.min(3650, Math.floor(Number(body.passConfig?.validityDays) || 180)));
        const isPrevActive = existingUserValidMs > nowMs;
        const baseMs = isPrevActive ? existingUserValidMs : nowMs;
        const expiresMs = baseMs + validityDays * 24 * 60 * 60 * 1000;
        const expiresIso = new Date(expiresMs).toISOString();
        const scope = body.passConfig?.accessScope?.isAllAccess
          ? { isAllAccess: true, allowedCategories: [], allowedExams: [] }
          : {
              isAllAccess: false,
              allowedCategories: (body.passConfig?.accessScope?.allowedCategories || []).slice(0, 12),
              allowedExams: (body.passConfig?.accessScope?.allowedExams || []).slice(0, 50),
            };
        paymentPayload.planId = cleanPlanId;
        paymentPayload.planTitle = cleanPlanTitle;
        paymentPayload.accessScope = scope;

        const passDoc = {
          id: paymentId,
          paymentId,
          orderId,
          planId: cleanPlanId,
          planTitle: cleanPlanTitle,
          accessScope: scope,
          amountINR,
          status: 'active',
        };
        const nextHasAllAccess =
          scope.isAllAccess || Boolean(isPrevActive && existingUserDoc?.hasAllAccessPass === true);

        if (adminDb && adminBatch) {
          adminBatch.set(adminDb.doc(`users/${caller.uid}/active_passes/${paymentId}`), {
            ...passDoc,
            purchasedAt: new Date(nowMs),
            expiresAt: new Date(expiresIso),
          });
          adminBatch.set(
            adminDb.doc(`users/${caller.uid}`),
            {
              activePassPlanId: cleanPlanId,
              activePassName: cleanPlanTitle,
              validUntil: new Date(expiresMs),
              lastPassId: paymentId,
              hasAllAccessPass: nextHasAllAccess,
              ...(pending?.walletUsedInr && pending.walletUsedInr > 0
                ? { walletSpentInr: FieldValue.increment(pending.walletUsedInr) }
                : {}),
              updatedAt: new Date(nowMs),
            },
            { merge: true }
          );
          if (pending?.couponId && pending.couponDiscountInr && pending.couponDiscountInr > 0) {
            adminBatch.update(adminDb.doc(`coupons/${pending.couponId}`), {
              usedCount: FieldValue.increment(1),
              updatedAt: new Date(nowMs),
            });
          }
        } else {
          restWrites.push({
            update: {
              name: getFirestoreDocResourceName(`users/${caller.uid}/active_passes/${paymentId}`),
              fields: {
                ...encodeDocumentFields(passDoc),
                expiresAt: { timestampValue: expiresIso },
              },
            },
            updateTransforms: [
              { fieldPath: 'purchasedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          });
          if (existingUserDoc) {
            restWrites.push({
              update: {
                name: getFirestoreDocResourceName(`users/${caller.uid}`),
                fields: {
                  ...encodeDocumentFields({
                    activePassPlanId: cleanPlanId,
                    activePassName: cleanPlanTitle,
                    lastPassId: paymentId,
                    hasAllAccessPass: nextHasAllAccess,
                  }),
                  validUntil: { timestampValue: expiresIso },
                },
              },
              updateMask: {
                fieldPaths: [
                  'activePassPlanId',
                  'activePassName',
                  'validUntil',
                  'lastPassId',
                  'hasAllAccessPass',
                  'updatedAt',
                ],
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            });
          }
        }
      } else if (paymentType === 'single_unlock') {
        const unlockDoc = {
          id: safeItemId,
          itemId: safeItemId,
          paymentId,
          title: safeTitle,
          amountINR,
          itemType: 'single_unlock',
        };
        if (adminDb && adminBatch) {
          adminBatch.set(adminDb.doc(`users/${caller.uid}/unlocked_items/${safeItemId}`), {
            ...unlockDoc,
            unlockedAt: new Date(nowMs),
          });
        } else {
          restWrites.push({
            update: {
              name: getFirestoreDocResourceName(`users/${caller.uid}/unlocked_items/${safeItemId}`),
              fields: encodeDocumentFields(unlockDoc),
            },
            updateTransforms: [
              { fieldPath: 'unlockedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          });
        }
      }

      if (adminDb && adminBatch) {
        adminBatch.set(adminDb.doc(`payments/${paymentId}`), {
          ...paymentPayload,
          createdAt: new Date(nowIso),
        });
        await adminBatch.commit();
      } else {
        restWrites.push({
          update: {
            name: getFirestoreDocResourceName(`payments/${paymentId}`),
            fields: encodeDocumentFields(paymentPayload),
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          ],
        });
        const commitRes = await commitFirestoreWritesAsCaller(restWrites, caller.rawToken);
        if (!commitRes.ok) {
          throw new Error(commitRes.error || 'Failed to record verified payment.');
        }
      }

      recentlyVerifiedPaymentIds.set(paymentId, {
        uid: caller.uid,
        orderId,
        verifiedAt: nowMs,
      });
      pendingUnifiedOrders.delete(orderId);
      res.json({
        verified: true,
        alreadyProcessed: false,
        paymentId,
        orderId,
        amountINR,
        status: 'captured',
      });
    } catch {
      res.status(500).json({
        error: 'Verified signature, but failed to persist pass.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2b. Education Revolution Donation Orders & Verification
  // ---------------------------------------------------------------------------
  async function verifySignedInDonationUser(
    req: Request
  ): Promise<{ uid: string; email: string; displayName: string } | null> {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return null;
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.length > 4096) return null;
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      const email = (decoded.email || '').trim().toLowerCase();
      if (email && isDisposableEmailServer(email)) return null;
      return {
        uid: decoded.uid,
        email,
        displayName: (decoded.name || '').trim(),
      };
    } catch {
      return null;
    }
  }

  const pendingDonationOrders = new Map<
    string,
    {
      orderId: string;
      uid: string;
      donorEmail: string;
      amountInr: number;
      donorName: string;
      message: string;
      mode: 'razorpay' | 'demo';
      createdAt: number;
    }
  >();

  app.post('/api/donations/create-order', paymentOrderRateLimiter, async (req: Request, res: Response) => {
    const authed = await verifySignedInDonationUser(req);
    if (!authed) {
      res.status(401).json({ error: 'Please sign in before making a donation.' });
      return;
    }

    const now = Date.now();
    for (const [k, v] of pendingDonationOrders.entries()) {
      if (now - v.createdAt > 60 * 60 * 1000) pendingDonationOrders.delete(k);
    }

    const { amountInr, donorName, message } = req.body as {
      amountInr?: number;
      donorName?: string;
      message?: string;
    };

    const safeAmountInr = Math.floor(Number(amountInr) || 0);
    if (!Number.isFinite(safeAmountInr) || safeAmountInr < 1 || safeAmountInr > 100000) {
      res.status(400).json({ error: 'Please enter a valid amount between ₹1 and ₹1,00,000.' });
      return;
    }

    const safeName =
      typeof donorName === 'string' && donorName.trim()
        ? donorName.trim().slice(0, 80)
        : authed.displayName || 'Education Champion';
    const safeMessage =
      typeof message === 'string' && message.trim() ? message.trim().slice(0, 220) : '';
    const amountPaise = safeAmountInr * 100;
    const receipt = `sv_donate_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    if (!isRazorpayConfigured()) {
      const demoOrderId = `donate_demo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      pendingDonationOrders.set(demoOrderId, {
        orderId: demoOrderId,
        uid: authed.uid,
        donorEmail: authed.email,
        amountInr: safeAmountInr,
        donorName: safeName,
        message: safeMessage,
        mode: 'demo',
        createdAt: now,
      });
      res.json({
        mode: 'demo',
        orderId: demoOrderId,
        amount: amountPaise,
        amountInr: safeAmountInr,
        currency: 'INR',
        keyId: null,
      });
      return;
    }

    try {
      const keyId = process.env.RAZORPAY_KEY_ID!.trim();
      const keySecret = process.env.RAZORPAY_KEY_SECRET!.trim();
      const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

      const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${authHeader}`,
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
          notes: {
            purpose: 'Education Revolution Donation',
            userId: authed.uid,
            donorEmail: authed.email,
            donorName: safeName,
            message: safeMessage.slice(0, 120),
          },
        }),
      });

      if (!rzpResponse.ok) {
        const text = await rzpResponse.text();
        res.status(502).json({ error: `Donation checkout unavailable: ${text.slice(0, 160)}` });
        return;
      }

      const order = (await rzpResponse.json()) as {
        id: string;
        amount: number;
        currency: string;
      };

      pendingDonationOrders.set(order.id, {
        orderId: order.id,
        uid: authed.uid,
        donorEmail: authed.email,
        amountInr: safeAmountInr,
        donorName: safeName,
        message: safeMessage,
        mode: 'razorpay',
        createdAt: now,
      });

      res.json({
        mode: 'razorpay',
        orderId: order.id,
        amount: order.amount,
        amountInr: safeAmountInr,
        currency: order.currency,
        keyId,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to start donation checkout.',
      });
    }
  });

  app.post('/api/donations/verify', async (req: Request, res: Response) => {
    const authed = await verifySignedInDonationUser(req);
    if (!authed) {
      res.status(401).json({ error: 'Please sign in to verify your donation.' });
      return;
    }

    const { mode, orderId, paymentId, signature } = req.body as {
      mode?: 'razorpay' | 'demo';
      orderId?: string;
      paymentId?: string;
      signature?: string;
    };

    if (typeof orderId !== 'string' || orderId.length < 4 || orderId.length > 128) {
      res.status(400).json({ error: 'Invalid donation reference.' });
      return;
    }

    const pending = pendingDonationOrders.get(orderId);
    if (!pending) {
      res.status(400).json({ error: 'Donation session expired. Please try again.' });
      return;
    }

    if (pending.uid !== authed.uid) {
      res.status(403).json({ error: 'This donation order belongs to a different account.' });
      return;
    }

    const createdAtIso = new Date().toISOString();

    if (mode === 'demo') {
      if (isRazorpayConfigured() || pending.mode !== 'demo') {
        res.status(403).json({ error: 'Demo donation verification is disabled.' });
        return;
      }
      pendingDonationOrders.delete(orderId);
      const receiptId = `SV-REV-${Date.now().toString(36).toUpperCase()}`;
      res.json({
        verified: true,
        provider: 'demo',
        receiptId,
        orderId,
        amountInr: pending.amountInr,
        donorName: pending.donorName,
        donorEmail: pending.donorEmail || authed.email,
        message: pending.message,
        createdAtIso,
        emailSent: false,
        emailNote: '',
      });
      return;
    }

    if (
      !isRazorpayConfigured() ||
      typeof paymentId !== 'string' ||
      typeof signature !== 'string'
    ) {
      res.status(400).json({ error: 'Missing donation verification parameters.' });
      return;
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET!.trim();
    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    if (!timingSafeHexEqual(expectedSig, signature)) {
      res.status(400).json({ error: 'Donation signature verification failed.' });
      return;
    }

    pendingDonationOrders.delete(orderId);
    const receiptId = `SV-REV-${paymentId.slice(-8).toUpperCase()}`;
    res.json({
      verified: true,
      provider: 'razorpay',
      receiptId,
      orderId,
      paymentId,
      amountInr: pending.amountInr,
      donorName: pending.donorName,
      donorEmail: pending.donorEmail || authed.email,
      message: pending.message,
      createdAtIso,
      emailSent: false,
      emailNote: '',
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Server-Side Exam Session Preparation (Strips correctIndex & explanation)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/exam/prepare',
    verifyAppCheckMiddleware,
    examApiRateLimiter,
    async (req: Request, res: Response) => {
      pruneExpiredSessions();
      const caller = await verifyOptionalBearer(req);

    const {
      testId,
      durationMinutes,
      positiveMarks,
      negativeMarks,
      expectedCutoff,
      benchmarkAvgScore,
      benchmarkTopperScore,
      questions,
    } = req.body as {
      testId?: string;
      durationMinutes?: number;
      positiveMarks?: number;
      negativeMarks?: number;
      expectedCutoff?: number;
      benchmarkAvgScore?: number;
      benchmarkTopperScore?: number;
      questions?: StoredQuestionKey[];
    };

    if (typeof testId !== 'string' || !Array.isArray(questions) || questions.length === 0) {
      res.status(400).json({ error: 'Invalid test payload.' });
      return;
    }

    const sessionId = `sess_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    const normalized: StoredQuestionKey[] = questions
      .slice(0, 2000)
      .map((q, idx) => {
        const rawOrder = Number((q as { questionOrder?: unknown; orderIndex?: unknown }).questionOrder ?? (q as { orderIndex?: unknown }).orderIndex);
        const safeOrder = Number.isFinite(rawOrder) && rawOrder > 0 ? Math.floor(rawOrder) : idx + 1;
        const safeTable = typeof q.tableData === 'string' && q.tableData.trim() ? q.tableData.trim().slice(0, 8000) : '';
        const safeImage = typeof q.imageUrl === 'string' && q.imageUrl.trim() ? q.imageUrl.trim().slice(0, 1000) : '';
        const safePassageId = typeof q.passageId === 'string' && q.passageId.trim() ? q.passageId.trim().slice(0, 80) : '';
        const safeSecName = typeof q.sectionName === 'string' && q.sectionName.trim() ? q.sectionName.trim().slice(0, 80) : '';
        const safePromptAlt = typeof q.promptAltLang === 'string' && q.promptAltLang.trim() ? q.promptAltLang.trim() : '';
        const rawSecOrder = Number(q.sectionOrder);
        const rawSecDur = Number(q.sectionDurationMins);
        const rawOptsAlt = Array.isArray(q.optionsAlt) && q.optionsAlt.some((o) => String(o ?? '').trim())
          ? ([
              String(q.optionsAlt[0] ?? ''),
              String(q.optionsAlt[1] ?? ''),
              String(q.optionsAlt[2] ?? ''),
              String(q.optionsAlt[3] ?? ''),
            ] as [string, string, string, string])
          : undefined;
        return {
          id: String(q.id || `q_${idx + 1}`),
          topic: String(q.topic || 'General'),
          prompt: String(q.prompt || ''),
          options: [
            String(q.options?.[0] ?? ''),
            String(q.options?.[1] ?? ''),
            String(q.options?.[2] ?? ''),
            String(q.options?.[3] ?? ''),
          ] as [string, string, string, string],
          correctIndex: Math.max(0, Math.min(3, Math.floor(Number(q.correctIndex) || 0))),
          explanation: String(q.explanation || ''),
          questionOrder: safeOrder,
          ...(q.questionType ? { questionType: q.questionType } : {}),
          ...(typeof q.passageOrSetData === 'string' && q.passageOrSetData.trim()
            ? { passageOrSetData: q.passageOrSetData.trim() }
            : {}),
          ...(Array.isArray(q.statements) && q.statements.length > 0
            ? { statements: q.statements.map((s) => String(s)) }
            : {}),
          ...(typeof q.shortcutTip === 'string' && q.shortcutTip.trim()
            ? { shortcutTip: q.shortcutTip.trim() }
            : {}),
          ...(q.difficulty ? { difficulty: q.difficulty } : {}),
          ...(typeof q.pyqTag === 'string' && q.pyqTag.trim() ? { pyqTag: q.pyqTag.trim() } : {}),
          ...(safeSecName ? { sectionName: safeSecName } : {}),
          ...(Number.isFinite(rawSecOrder) && rawSecOrder > 0 ? { sectionOrder: Math.floor(rawSecOrder) } : {}),
          ...(Number.isFinite(rawSecDur) && rawSecDur > 0 ? { sectionDurationMins: rawSecDur } : {}),
          ...(q.sectionLockOneWay ? { sectionLockOneWay: true } : {}),
          ...(safePassageId ? { passageId: safePassageId } : {}),
          ...(safeTable ? { tableData: safeTable } : {}),
          ...(safeImage ? { imageUrl: safeImage } : {}),
          ...(safePromptAlt ? { promptAltLang: safePromptAlt } : {}),
          ...(rawOptsAlt ? { optionsAlt: rawOptsAlt } : {}),
        };
      })
      .sort((a, b) => (a.questionOrder ?? 0) - (b.questionOrder ?? 0));

    const posMarks = Number(positiveMarks) > 0 ? Number(positiveMarks) : 2;
    const maxScore = Number((normalized.length * posMarks).toFixed(2));
    const safeCutoff =
      typeof expectedCutoff === 'number' && Number.isFinite(expectedCutoff) && expectedCutoff > 0
        ? Number(expectedCutoff.toFixed(2))
        : Number((maxScore * 0.52).toFixed(2));

    const nowMs = Date.now();
    examSessions.set(sessionId, {
      sessionId,
      userId: caller?.uid,
      testId,
      durationMinutes: Number(durationMinutes) > 0 ? Number(durationMinutes) : 15,
      positiveMarks: posMarks,
      negativeMarks: Number(negativeMarks) >= 0 ? Number(negativeMarks) : 0,
      expectedCutoff: safeCutoff,
      benchmarkAvgScore: Number(benchmarkAvgScore) >= 0 ? Number(benchmarkAvgScore) : 0,
      benchmarkTopperScore: Number(benchmarkTopperScore) >= 0 ? Number(benchmarkTopperScore) : 0,
      questions: normalized,
      startedAt: nowMs,
      createdAt: nowMs,
    });

    // Strip correctIndex, explanation, and shortcutTip before sending to the exam runner
    const sanitizedQuestions = normalized.map(
      ({
        id,
        topic,
        prompt,
        options,
        questionType,
        passageOrSetData,
        statements,
        difficulty,
        pyqTag,
        sectionName,
        sectionOrder,
        sectionDurationMins,
        sectionLockOneWay,
        questionOrder,
        passageId,
        tableData,
        imageUrl,
        promptAltLang,
        optionsAlt,
      }) => ({
        id,
        topic,
        prompt,
        options,
        ...(questionType ? { questionType } : {}),
        ...(passageOrSetData ? { passageOrSetData } : {}),
        ...(statements ? { statements } : {}),
        ...(difficulty ? { difficulty } : {}),
        ...(pyqTag ? { pyqTag } : {}),
        ...(sectionName ? { sectionName } : {}),
        ...(sectionOrder ? { sectionOrder } : {}),
        ...(sectionDurationMins ? { sectionDurationMins } : {}),
        ...(sectionLockOneWay ? { sectionLockOneWay: true } : {}),
        ...(questionOrder ? { questionOrder } : {}),
        ...(passageId ? { passageId } : {}),
        ...(tableData ? { tableData } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(promptAltLang ? { promptAltLang } : {}),
        ...(optionsAlt ? { optionsAlt } : {}),
      })
    );

    res.json({ sessionId, questions: sanitizedQuestions });
  });

  app.post(
    '/api/exam/grade',
    verifyAppCheckMiddleware,
    examApiRateLimiter,
    async (req: Request, res: Response) => {
      const {
        sessionId,
        answers,
        durationSeconds,
        questionTimes,
        confidenceTags,
        tabSwitches,
        peerScores,
        fallbackConfig,
      } = req.body as {
        sessionId?: string;
        answers?: Record<string, number>;
        durationSeconds?: number;
        questionTimes?: Record<string, number>;
        confidenceTags?: Record<string, 'sure' | 'fifty_fifty' | 'guess'>;
        tabSwitches?: number;
        peerScores?: number[];
        fallbackConfig?: {
          testId: string;
          durationMinutes?: number;
          positiveMarks: number;
          negativeMarks: number;
          expectedCutoff?: number;
          benchmarkAvgScore: number;
          benchmarkTopperScore: number;
          questions: StoredQuestionKey[];
        };
      };

      const storedSession =
        typeof sessionId === 'string' ? examSessions.get(sessionId) : undefined;
      const session =
        storedSession ??
        (fallbackConfig
          ? {
              sessionId: 'fallback',
              testId: fallbackConfig.testId,
              durationMinutes: Number(fallbackConfig.durationMinutes) || 15,
              positiveMarks: Number(fallbackConfig.positiveMarks) || 2,
              negativeMarks: Number(fallbackConfig.negativeMarks) || 0,
              expectedCutoff:
                typeof fallbackConfig.expectedCutoff === 'number' && fallbackConfig.expectedCutoff > 0
                  ? fallbackConfig.expectedCutoff
                  : Number(
                      (
                        (fallbackConfig.questions?.length || 1) *
                        (Number(fallbackConfig.positiveMarks) || 2) *
                        0.52
                      ).toFixed(2)
                    ),
              benchmarkAvgScore: Number(fallbackConfig.benchmarkAvgScore) || 0,
              benchmarkTopperScore: Number(fallbackConfig.benchmarkTopperScore) || 0,
              questions: fallbackConfig.questions || [],
              startedAt: Date.now(),
              createdAt: Date.now(),
            }
          : undefined);

      if (!session || session.questions.length === 0) {
        res.status(404).json({ error: 'Exam session expired or not found.' });
        return;
      }

    const answerMap = answers && typeof answers === 'object' ? answers : {};
    const timeMap = questionTimes && typeof questionTimes === 'object' ? questionTimes : {};
    const confMap = confidenceTags && typeof confidenceTags === 'object' ? confidenceTags : {};
    const safeTotalSeconds = Math.max(0, Math.floor(Number(durationSeconds) || 0));
    const safeTabSwitches = Math.max(0, Math.min(500, Math.floor(Number(tabSwitches) || 0)));

    let correctCount = 0;
    let incorrectCount = 0;
    let skippedCount = 0;
    let totalCorrectTime = 0;
    let totalIncorrectTime = 0;
    let guessWrongCount = 0;

    const confidenceBuckets: Record<
      'sure' | 'fifty_fifty' | 'guess' | 'untagged',
      { attempted: number; correct: number; incorrect: number }
    > = {
      sure: { attempted: 0, correct: 0, incorrect: 0 },
      fifty_fifty: { attempted: 0, correct: 0, incorrect: 0 },
      guess: { attempted: 0, correct: 0, incorrect: 0 },
      untagged: { attempted: 0, correct: 0, incorrect: 0 },
    };

    const topicAccumulator = new Map<
      string,
      {
        topic: string;
        total: number;
        correct: number;
        incorrect: number;
        skipped: number;
        totalTimeSeconds: number;
      }
    >();

    const idealSecondsPerQ = Math.round(
      (session.durationMinutes * 60) / Math.max(1, session.questions.length)
    );
    const behaviorThresholdSeconds = Math.max(25, Math.min(90, idealSecondsPerQ));
    let fastAccurate = 0;
    let slowAccurate = 0;
    let fastWrong = 0;
    let slowWrong = 0;

    const timeTraps: {
      questionNumber: number;
      questionId: string;
      topic: string;
      timeSpentSeconds: number;
      outcome: 'incorrect' | 'skipped';
      marksLost?: number;
    }[] = [];

    const timeSinkTraps: {
      questionNumber: number;
      questionId: string;
      topic: string;
      timeSpentSeconds: number;
      outcome: 'incorrect';
      marksLost: number;
    }[] = [];

    const detailedSolutions = session.questions.map((q, idx) => {
      const selected =
        typeof answerMap[q.id] === 'number' && answerMap[q.id] >= 0 && answerMap[q.id] <= 3
          ? answerMap[q.id]
          : null;
      const spent = Math.max(0, Math.min(7200, Math.floor(Number(timeMap[q.id]) || 0)));
      const rawConf = confMap[q.id];
      const confidenceTag: 'sure' | 'fifty_fifty' | 'guess' | undefined =
        rawConf === 'sure' || rawConf === 'fifty_fifty' || rawConf === 'guess'
          ? rawConf
          : undefined;

      let outcome: 'correct' | 'incorrect' | 'skipped' = 'skipped';
      if (selected === null) {
        skippedCount += 1;
      } else if (selected === q.correctIndex) {
        correctCount += 1;
        totalCorrectTime += spent;
        outcome = 'correct';
        if (spent <= behaviorThresholdSeconds) fastAccurate += 1;
        else slowAccurate += 1;
        const bucket = confidenceBuckets[confidenceTag ?? 'untagged'];
        bucket.attempted += 1;
        bucket.correct += 1;
      } else {
        incorrectCount += 1;
        totalIncorrectTime += spent;
        outcome = 'incorrect';
        if (spent <= behaviorThresholdSeconds) fastWrong += 1;
        else slowWrong += 1;
        const bucket = confidenceBuckets[confidenceTag ?? 'untagged'];
        bucket.attempted += 1;
        bucket.incorrect += 1;
        if (confidenceTag === 'guess') {
          guessWrongCount += 1;
        }
      }

      const t = topicAccumulator.get(q.topic) ?? {
        topic: q.topic,
        total: 0,
        correct: 0,
        incorrect: 0,
        skipped: 0,
        totalTimeSeconds: 0,
      };
      t.total += 1;
      t.totalTimeSeconds += spent;
      if (outcome === 'correct') t.correct += 1;
      else if (outcome === 'incorrect') t.incorrect += 1;
      else t.skipped += 1;
      topicAccumulator.set(q.topic, t);

      if (outcome !== 'correct' && spent >= 35) {
        timeTraps.push({
          questionNumber: idx + 1,
          questionId: q.id,
          topic: q.topic,
          timeSpentSeconds: spent,
          outcome,
          marksLost: outcome === 'incorrect' ? Number(session.negativeMarks.toFixed(2)) : 0,
        });
      }

      if (outcome === 'incorrect' && spent > 90) {
        timeSinkTraps.push({
          questionNumber: idx + 1,
          questionId: q.id,
          topic: q.topic,
          timeSpentSeconds: spent,
          outcome: 'incorrect',
          marksLost: Number(session.negativeMarks.toFixed(2)),
        });
      }

      return {
        id: q.id,
        topic: q.topic,
        prompt: q.prompt,
        options: q.options,
        selectedOption: selected,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        outcome,
        timeSpentSeconds: spent,
        ...(confidenceTag ? { confidenceTag } : {}),
        ...(q.questionType ? { questionType: q.questionType } : {}),
        ...(q.passageOrSetData ? { passageOrSetData: q.passageOrSetData } : {}),
        ...(q.statements ? { statements: q.statements } : {}),
        ...(q.shortcutTip ? { shortcutTip: q.shortcutTip } : {}),
        ...(q.difficulty ? { difficulty: q.difficulty } : {}),
        ...(q.pyqTag ? { pyqTag: q.pyqTag } : {}),
      };
    });

    const maxScore = Number((session.questions.length * session.positiveMarks).toFixed(2));
    const rawScore =
      correctCount * session.positiveMarks - incorrectCount * session.negativeMarks;
    const finalScore = Number(rawScore.toFixed(2));
    const negativeLeakage = Number((guessWrongCount * session.negativeMarks).toFixed(2));
    const disciplinedScore = Number((finalScore + negativeLeakage).toFixed(2));
    const confidenceStats = (
      [
        { tag: 'sure' as const, label: '100% Sure' },
        { tag: 'fifty_fifty' as const, label: '50:50 Logic' },
        { tag: 'guess' as const, label: 'Guess' },
        { tag: 'untagged' as const, label: 'Untagged' },
      ]
    ).map((meta) => {
      const b = confidenceBuckets[meta.tag];
      const acc = b.attempted > 0 ? Number(((b.correct / b.attempted) * 100).toFixed(1)) : 0;
      const net = Number(
        (b.correct * session.positiveMarks - b.incorrect * session.negativeMarks).toFixed(2)
      );
      return {
        tag: meta.tag,
        label: meta.label,
        attempted: b.attempted,
        correct: b.correct,
        incorrect: b.incorrect,
        accuracyPct: acc,
        netMarks: net,
      };
    });
    const attemptedCount = correctCount + incorrectCount;
    const accuracyPct =
      attemptedCount > 0 ? Number(((correctCount / attemptedCount) * 100).toFixed(1)) : 0;

    const expectedCutoff =
      session.expectedCutoff > 0
        ? Number(Math.min(maxScore, session.expectedCutoff).toFixed(2))
        : Number((maxScore * 0.52).toFixed(2));
    const clearedCutoff = finalScore >= expectedCutoff;

    const avgTimePerQuestion =
      session.questions.length > 0
        ? Math.round(safeTotalSeconds / session.questions.length)
        : 0;
    const topperAvgTimePerQuestion = Math.max(18, Math.min(75, Math.round(idealSecondsPerQ * 0.65)));

    const avgTimeCorrect =
      correctCount > 0 ? Math.round(totalCorrectTime / correctCount) : 0;
    const avgTimeIncorrect =
      incorrectCount > 0 ? Math.round(totalIncorrectTime / incorrectCount) : 0;

    const topicPerformance = Array.from(topicAccumulator.values()).map((entry) => {
      const pct = entry.total > 0 ? Math.round((entry.correct / entry.total) * 100) : 0;
      return {
        topic: entry.topic,
        total: entry.total,
        correct: entry.correct,
        incorrect: entry.incorrect,
        skipped: entry.skipped,
        accuracyPct: pct,
      };
    });

    const sectionBreakdown = Array.from(topicAccumulator.values()).map((entry) => {
      const attempted = entry.correct + entry.incorrect;
      const sectionScore = Number(
        (entry.correct * session.positiveMarks - entry.incorrect * session.negativeMarks).toFixed(2)
      );
      const sectionMax = Number((entry.total * session.positiveMarks).toFixed(2));
      const sectionAcc = attempted > 0 ? Math.round((entry.correct / attempted) * 100) : 0;
      return {
        sectionName: entry.topic,
        total: entry.total,
        attempted,
        correct: entry.correct,
        incorrect: entry.incorrect,
        skipped: entry.skipped,
        score: sectionScore,
        maxScore: sectionMax,
        accuracyPct: sectionAcc,
        avgTimeSeconds: entry.total > 0 ? Math.round(entry.totalTimeSeconds / entry.total) : 0,
      };
    });

    const behavioralQuadrants = {
      fastAccurate,
      slowAccurate,
      fastWrong,
      slowWrong,
      thresholdSeconds: behaviorThresholdSeconds,
    };

    const weakAreas = topicPerformance
      .filter((t) => t.accuracyPct < 50)
      .sort((a, b) => a.accuracyPct - b.accuracyPct)
      .map((t) => ({
        topic: t.topic,
        accuracyPct: t.accuracyPct,
        correct: t.correct,
        total: t.total,
        advice: buildRevisionAdvice(t.topic, t.accuracyPct),
      }));

    // Score Comparison & Percentile (live peer scores if >= 5 attempts, else seeded benchmarks)
    const cleanPeers = Array.isArray(peerScores)
      ? peerScores.filter((n) => typeof n === 'number' && Number.isFinite(n))
      : [];
    const usesLiveBenchmarks = cleanPeers.length >= 5;

    let averageScore: number;
    let topperScore: number;
    let percentile: number;
    let rank: number;
    let totalCandidates: number;

    if (usesLiveBenchmarks) {
      const combined = [...cleanPeers, finalScore];
      averageScore = Number(
        (combined.reduce((a, b) => a + b, 0) / combined.length).toFixed(2)
      );
      topperScore = Number(Math.max(...combined).toFixed(2));
      const strictlyHigher = cleanPeers.filter((s) => s > finalScore).length;
      const lowerOrEqual = combined.filter((s) => s <= finalScore).length;
      rank = strictlyHigher + 1;
      totalCandidates = combined.length;
      percentile = Number(((lowerOrEqual / combined.length) * 100).toFixed(1));
    } else {
      averageScore =
        session.benchmarkAvgScore > 0
          ? Number(session.benchmarkAvgScore.toFixed(2))
          : Number((maxScore * 0.56).toFixed(2));
      topperScore = Math.max(
        finalScore,
        session.benchmarkTopperScore > 0
          ? Number(session.benchmarkTopperScore.toFixed(2))
          : Number((maxScore * 0.92).toFixed(2))
      );
      totalCandidates = 120 + cleanPeers.length;
      const ratio =
        topperScore > 0 ? Math.max(0, Math.min(1, finalScore / topperScore)) : 0;
      percentile = Number(Math.max(1, Math.min(99.8, ratio * 98 + 1)).toFixed(1));
      rank = Math.max(1, Math.round(((100 - percentile) / 100) * totalCandidates) + 1);
    }

    // Validate realistic human telemetry before awarding XP, streaks, or leaderboard rank
    const hasAuthoritativeSession = Boolean(storedSession);
    const serverElapsedSeconds = hasAuthoritativeSession
      ? Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000))
      : safeTotalSeconds;
    const answeredTimeTotal = totalCorrectTime + totalIncorrectTime;
    const avgAnsweredSeconds =
      attemptedCount > 0 ? answeredTimeTotal / attemptedCount : serverElapsedSeconds;

    let telemetryVerified = true;
    let telemetryNote = '';

    if (attemptedCount >= 3) {
      const minRealisticSeconds = Math.max(6, Math.floor(attemptedCount * 1.5));
      if (hasAuthoritativeSession && serverElapsedSeconds < minRealisticSeconds) {
        telemetryVerified = false;
        telemetryNote = `Unusually fast submission (${serverElapsedSeconds}s for ${attemptedCount} answered questions). Score recorded for review, but XP and leaderboard rank are withheld.`;
      } else if (avgAnsweredSeconds > 0 && avgAnsweredSeconds < 1.2) {
        telemetryVerified = false;
        telemetryNote =
          'Sub-second per-question answer burst detected. XP and leaderboard rank are withheld for fair play.';
      } else if (hasAuthoritativeSession && safeTotalSeconds > serverElapsedSeconds + 45) {
        telemetryVerified = false;
        telemetryNote =
          'Session timer mismatch detected. XP and leaderboard rank are withheld for fair play.';
      }
    }

    if (typeof sessionId === 'string') {
      examSessions.delete(sessionId);
    }

    res.json({
      score: finalScore,
      maxScore,
      positiveMarks: session.positiveMarks,
      negativeMarks: session.negativeMarks,
      expectedCutoff,
      clearedCutoff,
      correctCount,
      incorrectCount,
      skippedCount,
      accuracyPct,
      durationSeconds: hasAuthoritativeSession
        ? Math.min(safeTotalSeconds || serverElapsedSeconds, serverElapsedSeconds + 5)
        : safeTotalSeconds,
      serverElapsedSeconds,
      telemetryVerified,
      rewardsEligible: telemetryVerified,
      ...(telemetryNote ? { telemetryNote } : {}),
      avgTimePerQuestion,
      topperAvgTimePerQuestion,
      avgTimeCorrect,
      avgTimeIncorrect,
      tabSwitches: safeTabSwitches,
      timeTraps: timeTraps.sort((a, b) => b.timeSpentSeconds - a.timeSpentSeconds),
      timeSinkTraps: timeSinkTraps.sort((a, b) => b.timeSpentSeconds - a.timeSpentSeconds),
      disciplinedScore,
      negativeLeakage,
      guessWrongCount,
      confidenceStats,
      rank,
      totalCandidates,
      percentile,
      averageScore,
      topperScore,
      usesLiveBenchmarks,
      topicPerformance,
      sectionBreakdown,
      behavioralQuadrants,
      weakAreas,
      solutions: detailedSolutions,
    });
  });

  type CourseCategoryKey =
    | 'banking'
    | 'upsc_psc'
    | 'ssc'
    | 'capf_ac'
    | 'state_psc'
    | 'railways_insurance'
    | 'defence'
    | 'other';
  const ALL_COURSE_CATEGORIES: CourseCategoryKey[] = [
    'banking',
    'upsc_psc',
    'ssc',
    'capf_ac',
    'state_psc',
    'railways_insurance',
    'defence',
    'other',
  ];

  const COURSE_CATEGORY_DETAILS: Record<
    CourseCategoryKey,
    { label: string; scopeDescription: string }
  > = {
    banking: {
      label: 'Bank Exam',
      scopeDescription:
        'SBI Clerk/PO/SO, IBPS Clerk/PO/RRB, RBI Grade B/Assistant, NABARD — Quantitative Aptitude (Simplification, Number Series, Quadratic, DI, Arithmetic), Reasoning Ability (Syllogisms, Inequalities, Puzzles, Seating), English Language, Computer Aptitude, and Banking/Financial Awareness (RBI policy, banking terms, NPCI/UPI, schemes).',
    },
    upsc_psc: {
      label: 'UPSC CSE',
      scopeDescription:
        'UPSC CSE Prelims & Mains — Indian Polity & Constitution, Modern/Ancient/Medieval History, Geography, Indian Economy, Environment & Ecology, Science & Tech, Ethics/GS Mains answer framing, CSAT comprehension & aptitude, and Current Affairs.',
    },
    ssc: {
      label: 'SSC Exams',
      scopeDescription:
        'SSC CGL, CHSL, CPO, MTS — Quantitative Aptitude (Geometry, Trigonometry, Algebra, Arithmetic), General Intelligence & Reasoning, English Grammar/Vocabulary, and General Awareness/Static GK.',
    },
    capf_ac: {
      label: 'CAPF AC',
      scopeDescription:
        'UPSC CAPF Assistant Commandant Paper 1 & Paper 2 — General Mental Ability, General Science, Current Events, Indian Polity & Economy, History, Indian & World Geography, Essay, Precis & Comprehension.',
    },
    state_psc: {
      label: 'State PSCs',
      scopeDescription:
        'UPPSC, BPSC, MPPSC, RAS, KPSC, TNPSC, WBCS — State-Specific GK, Indian Polity, History, Geography, Economy, Current Affairs, and CSAT.',
    },
    railways_insurance: {
      label: 'Railways & Insurance',
      scopeDescription:
        'RRB NTPC, RRB ALP, Group D, LIC AAO/ADO, NIACL AO — General Science, Mathematics, Reasoning, Railway/Insurance Awareness, and Current Affairs.',
    },
    defence: {
      label: 'Defence Exams',
      scopeDescription:
        'CDS, NDA, AFCAT — Elementary Mathematics, Defence General Knowledge, English, and Military Aptitude.',
    },
    other: {
      label: 'Other Competitive Exams',
      scopeDescription: 'General Competitive Aptitude, Reasoning, English, and Static GK.',
    },
  };

  function isCourseCategoryKey(val: unknown): val is CourseCategoryKey {
    return (
      val === 'banking' ||
      val === 'upsc_psc' ||
      val === 'ssc' ||
      val === 'capf_ac' ||
      val === 'state_psc' ||
      val === 'railways_insurance' ||
      val === 'defence' ||
      val === 'other'
    );
  }

  function parseTimestampMs(val: unknown): number {
    if (typeof val === 'string') {
      const ms = Date.parse(val);
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    return 0;
  }

  async function queryUserPassesAsCaller(
    uid: string,
    idToken: string
  ): Promise<Array<Record<string, unknown>>> {
    const url = `${getFirestoreDocumentsBaseUrl()}:runQuery`;
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'passes' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'userId' },
                op: 'EQUAL',
                value: { stringValue: uid },
              },
            },
            limit: 40,
          },
        }),
      });
      if (!resp.ok) return [];
      const rows = (await resp.json()) as Array<{
        document?: { fields?: Record<string, FirestoreRestValue> };
      }>;
      if (!Array.isArray(rows)) return [];
      const out: Array<Record<string, unknown>> = [];
      for (const row of rows) {
        if (!row.document?.fields) continue;
        const decoded: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row.document.fields)) {
          decoded[k] = decodeFirestoreValue(v);
        }
        out.push(decoded);
      }
      return out;
    } catch {
      return [];
    }
  }

  type ResolvedCourseEntitlements = {
    isAdmin: boolean;
    hasAnyActivePass: boolean;
    hasAllAccess: boolean;
    categories: CourseCategoryKey[];
    activePassName: string;
    displayName: string;
  };

  const ENTITLEMENT_TTL_MS = 300_000; // 5-minute warm cache for near-instant repeat requests
  const entitlementCache = new Map<string, { value: ResolvedCourseEntitlements; expiresAt: number }>();

  function setEntitlementCache(uid: string, value: ResolvedCourseEntitlements, now: number) {
    if (entitlementCache.size >= 1000) {
      const oldestKey = entitlementCache.keys().next().value;
      if (oldestKey !== undefined) entitlementCache.delete(oldestKey);
    }
    entitlementCache.set(uid, { value, expiresAt: now + ENTITLEMENT_TTL_MS });
  }

  async function resolveCallerCourseEntitlements(
    caller: {
      uid: string;
      email?: string;
      emailVerified?: boolean;
      rawToken: string;
    },
    forceFresh = false
  ): Promise<ResolvedCourseEntitlements> {
    const now = Date.now();
    if (!forceFresh) {
      const cached = entitlementCache.get(caller.uid);
      if (cached && cached.expiresAt > now) {
        return cached.value;
      }
    }

    const emailLower = (caller.email || '').toLowerCase();
    const configuredAdmins = getConfiguredAdminEmails();
    let isAdmin = Boolean(caller.emailVerified && emailLower && configuredAdmins.has(emailLower));

    // Run Firestore lookups in parallel for minimal latency
    const [adminMemberDoc, userDoc, passes] = await Promise.all([
      !isAdmin && caller.emailVerified && emailLower
        ? fetchFirestoreDocAsCaller('admin_hierarchy', emailLower, caller.rawToken)
        : Promise.resolve(null),
      fetchFirestoreDocAsCaller('users', caller.uid, caller.rawToken),
      queryUserPassesAsCaller(caller.uid, caller.rawToken),
    ]);

    if (adminMemberDoc) {
      if (adminMemberDoc.isActive === true) {
        isAdmin = true;
      }
    } else if (caller.emailVerified && emailLower === BOOTSTRAP_CO_OWNER_EMAIL.toLowerCase()) {
      isAdmin = true;
    }

    const displayName =
      typeof userDoc?.displayName === 'string' && userDoc.displayName.trim()
        ? userDoc.displayName.trim().slice(0, 80)
        : 'Student';

    if (isAdmin) {
      const result: ResolvedCourseEntitlements = {
        isAdmin: true,
        hasAnyActivePass: true,
        hasAllAccess: true,
        categories: [...ALL_COURSE_CATEGORIES],
        activePassName: 'Administrator All-Access',
        displayName,
      };
      setEntitlementCache(caller.uid, result, now);
      return result;
    }

    const activePasses = passes.filter(
      (p) => p.status === 'active' && parseTimestampMs(p.validUntil) > now
    );

    let hasAllAccess = false;
    const catSet = new Set<CourseCategoryKey>();

    for (const pass of activePasses) {
      const rawCats = Array.isArray(pass.allowedCategories) ? pass.allowedCategories : [];
      const validCats = rawCats.filter(isCourseCategoryKey);
      if (validCats.length === 0) {
        hasAllAccess = true;
      } else {
        validCats.forEach((c) => catSet.add(c));
      }
    }

    const profileValidUntilMs = parseTimestampMs(userDoc?.validUntil);
    const profilePassActive = profileValidUntilMs > now;
    if (profilePassActive && userDoc) {
      if (userDoc.hasAllAccessPass === true) {
        hasAllAccess = true;
      } else if (Array.isArray(userDoc.enrolledCategories) && userDoc.enrolledCategories.length > 0) {
        userDoc.enrolledCategories.filter(isCourseCategoryKey).forEach((c) => catSet.add(c));
      } else if (
        activePasses.length === 0 &&
        userDoc.hasAllAccessPass === undefined &&
        userDoc.enrolledCategories === undefined
      ) {
        // Legacy passes granted before course scoping
        hasAllAccess = true;
      }
    }

    const categories: CourseCategoryKey[] = hasAllAccess
      ? [...ALL_COURSE_CATEGORIES]
      : Array.from(catSet);
    const hasAnyActivePass = hasAllAccess || categories.length > 0;
    const activePassName =
      typeof userDoc?.activePassName === 'string' && userDoc.activePassName.trim()
        ? userDoc.activePassName.trim().slice(0, 100)
        : activePasses[0]?.planName
        ? String(activePasses[0].planName).slice(0, 100)
        : '';

    const result: ResolvedCourseEntitlements = {
      isAdmin: false,
      hasAnyActivePass,
      hasAllAccess,
      categories,
      activePassName,
      displayName,
    };
    setEntitlementCache(caller.uid, result, now);
    return result;
  }

  // ---------------------------------------------------------------------------
  // 4c. Strict Server-Side Exam-Category Pass Lock: POST /api/tests/:templateId/start
  // ---------------------------------------------------------------------------
  function inferExamCategoryFromDoc(
    examDoc: Record<string, unknown> | null,
    testDoc: Record<string, unknown> | null
  ): CourseCategoryKey {
    const rawCat = examDoc?.category;
    if (isCourseCategoryKey(rawCat)) return rawCat;
    const text = `${String(examDoc?.title || '')} ${String(testDoc?.title || '')}`.toLowerCase();
    if (/capf|assistant commandant/.test(text)) return 'capf_ac';
    if (/state psc|uppsc|bpsc|mppsc|ras|kpsc|tnpsc|wbcs/.test(text)) return 'state_psc';
    if (/railway|rrb|ntpc|lic|niacl|insurance/.test(text)) return 'railways_insurance';
    if (/bank|sbi|ibps|rbi|nabard|clerk|po\b|so\b/.test(text)) return 'banking';
    if (/upsc|ias|cse|prelims/.test(text)) return 'upsc_psc';
    if (/ssc|cgl|chsl|cpo|mts/.test(text)) return 'ssc';
    if (/cds|nda|afcat|defence/.test(text)) return 'defence';
    return 'banking';
  }

  async function queryPublishedTestQuestionsAsCaller(
    testId: string,
    idToken: string,
    freeSampleOnly: boolean,
    maxLimit = 100
  ): Promise<Record<string, unknown>[]> {
    const url = `${getFirestoreDocumentsBaseUrl()}/tests/${encodeURIComponent(testId)}:runQuery`;
    const filters: Array<Record<string, unknown>> = [
      {
        fieldFilter: {
          field: { fieldPath: 'isPublished' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      },
      {
        fieldFilter: {
          field: { fieldPath: 'testId' },
          op: 'EQUAL',
          value: { stringValue: testId },
        },
      },
    ];
    if (freeSampleOnly) {
      filters.push({
        fieldFilter: {
          field: { fieldPath: 'isFreeSample' },
          op: 'EQUAL',
          value: { booleanValue: true },
        },
      });
    }
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'questions' }],
            where: {
              compositeFilter: {
                op: 'AND',
                filters,
              },
            },
            limit: Math.max(1, Math.min(100, maxLimit)),
          },
        }),
      });
      if (!resp.ok) return [];
      const rows = (await resp.json()) as Array<{
        document?: { fields?: Record<string, FirestoreRestValue> };
      }>;
      if (!Array.isArray(rows)) return [];
      const out: Record<string, unknown>[] = [];
      for (const row of rows) {
        if (!row.document?.fields) continue;
        const decoded: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row.document.fields)) {
          decoded[k] = decodeFirestoreValue(v);
        }
        out.push(decoded);
      }
      return out.sort(
        (a, b) => (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0)
      );
    } catch {
      return [];
    }
  }

  app.post(
    '/api/tests/:templateId/start',
    verifyAppCheckMiddleware,
    testStartRateLimiter,
    async (req: Request, res: Response) => {
      pruneExpiredSessions();
      const templateId = String(req.params.templateId || '').trim();
      if (!templateId || templateId.includes('/') || templateId.includes('..')) {
        res.status(400).json({ error: 'Invalid test ID.' });
        return;
      }

      const caller = await verifyOptionalBearer(req);
      if (!caller) {
        res.status(401).json({ error: 'Sign in required to start this exam.' });
        return;
      }

      const isPhoneVerified = Boolean(caller.phoneNumber && caller.phoneNumber.length >= 8);
      if (!isPhoneVerified && !caller.emailVerified) {
        res.status(403).json({
          error: 'Please verify your email address before starting mock tests.',
        });
        return;
      }
      if (isDisposableEmailServer(caller.email)) {
        res.status(403).json({
          error: 'Disposable or temporary email accounts are blocked from taking exams.',
        });
        return;
      }

      const testDoc = await fetchFirestoreDocAsCaller('tests', templateId, caller.rawToken);
      if (!testDoc) {
        res.status(404).json({ error: 'Mock test not found.' });
        return;
      }

      const entitlements = await resolveCallerCourseEntitlements(caller);

      // Enforce max 3 active test starts per authenticated student per rolling hour
      if (!entitlements.isAdmin) {
        const quota = consumeHourlyTestStartQuota(caller.uid);
        if (!quota.allowed) {
          res.status(429).json({
            allowed: false,
            error:
              'Hourly limit reached (max 3 active test starts per hour). Please complete your test or try again shortly.',
          });
          return;
        }
      }

      const isFreeSample = testDoc.isFreeSample === true;
      const isDailyDose = testDoc.isDailyDose === true;
      const freePreviewCount =
        typeof testDoc.freePreviewCount === 'number' && testDoc.freePreviewCount > 0
          ? Math.floor(testDoc.freePreviewCount)
          : 0;

      const examId = typeof testDoc.examId === 'string' ? testDoc.examId : '';
      const examDoc = examId
        ? await fetchFirestoreDocAsCaller('exams', examId, caller.rawToken)
        : null;
      const requiredCategory = inferExamCategoryFromDoc(examDoc, testDoc);

      const hasFullAccess =
        isFreeSample ||
        isDailyDose ||
        entitlements.isAdmin ||
        entitlements.hasAllAccess ||
        entitlements.categories.includes(requiredCategory);

      if (!hasFullAccess && freePreviewCount === 0) {
        res.status(403).json({
          allowed: false,
          code: 'PASS_REQUIRED',
          requiredCategory,
          error: `This test requires an active ${COURSE_CATEGORY_DETAILS[requiredCategory].label} Pass or All-Access Pro Pass.`,
        });
        return;
      }

      const previewOnly = !hasFullAccess && freePreviewCount > 0;
      const rawQuestionDocs = await queryPublishedTestQuestionsAsCaller(
        templateId,
        caller.rawToken,
        previewOnly,
        previewOnly ? Math.min(100, freePreviewCount) : 100
      );

      const slicedDocs = previewOnly ? rawQuestionDocs.slice(0, freePreviewCount) : rawQuestionDocs;
      const normalizedQuestions: StoredQuestionKey[] = slicedDocs
        .filter((d) => typeof d.prompt === 'string' && Array.isArray(d.options) && d.options.length === 4)
        .map((q) => {
          const opts = q.options as unknown[];
          return {
            id: String(q.id || `q_${Math.random().toString(36).slice(2, 8)}`),
            topic: String(q.topic || 'General'),
            prompt: String(q.prompt || ''),
            options: [
              String(opts[0] ?? ''),
              String(opts[1] ?? ''),
              String(opts[2] ?? ''),
              String(opts[3] ?? ''),
            ],
            correctIndex: Math.max(0, Math.min(3, Math.floor(Number(q.correctIndex) || 0))),
            explanation: String(q.explanation || ''),
            ...(typeof q.questionType === 'string'
              ? { questionType: q.questionType as StoredQuestionKey['questionType'] }
              : {}),
            ...(typeof q.passageOrSetData === 'string' && q.passageOrSetData.trim()
              ? { passageOrSetData: q.passageOrSetData.trim() }
              : {}),
            ...(Array.isArray(q.statements) && q.statements.length > 0
              ? { statements: q.statements.map((s) => String(s)) }
              : {}),
            ...(typeof q.shortcutTip === 'string' && q.shortcutTip.trim()
              ? { shortcutTip: q.shortcutTip.trim() }
              : {}),
            ...(q.difficulty ? { difficulty: q.difficulty as StoredQuestionKey['difficulty'] } : {}),
            ...(typeof q.pyqTag === 'string' && q.pyqTag.trim() ? { pyqTag: q.pyqTag.trim() } : {}),
          };
        });

      const sessionId = `sess_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      const posMarks = Number(testDoc.positiveMarks) > 0 ? Number(testDoc.positiveMarks) : 1;
      const negMarks = Number(testDoc.negativeMarks) >= 0 ? Number(testDoc.negativeMarks) : 0;
      const durMins = Number(testDoc.durationMinutes) > 0 ? Number(testDoc.durationMinutes) : 20;
      const maxScore = Number((normalizedQuestions.length * posMarks).toFixed(2));
      const expectedCutoff =
        typeof testDoc.expectedCutoff === 'number' && testDoc.expectedCutoff > 0
          ? Number(testDoc.expectedCutoff.toFixed(2))
          : Number((maxScore * 0.52).toFixed(2));

      const nowMs = Date.now();
      if (normalizedQuestions.length > 0) {
        examSessions.set(sessionId, {
          sessionId,
          userId: caller.uid,
          testId: templateId,
          durationMinutes: durMins,
          positiveMarks: posMarks,
          negativeMarks: negMarks,
          expectedCutoff,
          benchmarkAvgScore: Number(testDoc.benchmarkAvgScore) >= 0 ? Number(testDoc.benchmarkAvgScore) : 0,
          benchmarkTopperScore:
            Number(testDoc.benchmarkTopperScore) >= 0 ? Number(testDoc.benchmarkTopperScore) : 0,
          questions: normalizedQuestions,
          startedAt: nowMs,
          createdAt: nowMs,
        });
      }

      // Strictly strip answer keys, explanations, and shortcuts before returning to the browser
      const sanitizedQuestions = normalizedQuestions.map(
        ({ id, topic, prompt, options, questionType, passageOrSetData, statements, difficulty, pyqTag }) => ({
          id,
          topic,
          prompt,
          options,
          ...(questionType ? { questionType } : {}),
          ...(passageOrSetData ? { passageOrSetData } : {}),
          ...(statements ? { statements } : {}),
          ...(difficulty ? { difficulty } : {}),
          ...(pyqTag ? { pyqTag } : {}),
        })
      );

      res.json({
        allowed: true,
        sessionId: normalizedQuestions.length > 0 ? sessionId : undefined,
        questions: sanitizedQuestions,
        previewOnly,
        previewLimit: previewOnly ? freePreviewCount : 0,
        freePreviewCount: previewOnly ? freePreviewCount : 0,
        requiredCategory,
        entitledCategories: entitlements.categories,
      });
    }
  );

  // ---------------------------------------------------------------------------
  // 4e-2. Server-Side Google Maps Platform Reverse Geocoding Proxy (Avoids CORS)
  // POST /api/location/reverse-geocode
  // ---------------------------------------------------------------------------
  app.post('/api/location/reverse-geocode', locationRateLimiter, async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated sign-in is required.' });
      return;
    }

    const body = req.body as { lat?: unknown; lng?: unknown };
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'Invalid latitude or longitude coordinates.' });
      return;
    }

    const mapsApiKey = (
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.GOOGLE_MAPS_API_KEY ||
      ''
    ).trim();

    const coordFallback = {
      formattedAddress: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      locality: '',
      region: '',
      country: '',
      plusCode: '',
    };

    if (!mapsApiKey) {
      res.json(coordFallback);
      return;
    }

    try {
      // Primary: Google Maps Platform Geocoding API v4 (modern REST endpoint)
      const v4Url = new URL('https://geocode.googleapis.com/v4/geocode/location');
      v4Url.searchParams.append('location.latitude', String(lat));
      v4Url.searchParams.append('location.longitude', String(lng));
      v4Url.searchParams.append('languageCode', 'en');

      const v4Resp = await fetch(v4Url.toString(), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': mapsApiKey,
          'X-Goog-FieldMask':
            'results.placeId,results.formattedAddress,results.addressComponents,plusCode',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
      });

      if (v4Resp.status === 429) {
        res.status(429).json({
          ...coordFallback,
          quotaExceeded: true,
          error: { status: 'RESOURCE_EXHAUSTED' },
        });
        return;
      }

      if (v4Resp.ok) {
        const v4Json = (await v4Resp.json()) as {
          plusCode?: { compoundCode?: string; globalCode?: string };
          results?: Array<{
            formattedAddress?: string;
            addressComponents?: Array<{
              longText?: string;
              shortText?: string;
              types?: string[];
            }>;
          }>;
        };
        const first = v4Json.results?.[0];
        if (first?.formattedAddress) {
          const comps = first.addressComponents || [];
          const pick = (type: string) =>
            comps.find((c) => Array.isArray(c.types) && c.types.includes(type))?.longText || '';
          const locality =
            pick('locality') ||
            pick('administrative_area_level_3') ||
            pick('administrative_area_level_2') ||
            pick('sublocality_level_1');
          const region = pick('administrative_area_level_1');
          const country = pick('country');
          const plusCode =
            v4Json.plusCode?.compoundCode || v4Json.plusCode?.globalCode || '';

          res.json({
            formattedAddress: first.formattedAddress.slice(0, 260),
            locality: locality.slice(0, 100),
            region: region.slice(0, 100),
            country: country.slice(0, 80),
            plusCode: plusCode.slice(0, 64),
          });
          return;
        }
      }

      // Fallback: Standard Geocoding REST API (server-side only, never legacy JS Geocoder)
      const classicUrl = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      classicUrl.searchParams.append('latlng', `${lat},${lng}`);
      classicUrl.searchParams.append('language', 'en');
      classicUrl.searchParams.append('key', mapsApiKey);

      const classicResp = await fetch(classicUrl.toString(), {
        headers: {
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
      });
      if (classicResp.status === 429) {
        res.status(429).json({
          ...coordFallback,
          quotaExceeded: true,
          error: { status: 'RESOURCE_EXHAUSTED' },
        });
        return;
      }
      if (classicResp.ok) {
        const classicJson = (await classicResp.json()) as {
          status?: string;
          plus_code?: { compound_code?: string; global_code?: string };
          results?: Array<{
            formatted_address?: string;
            address_components?: Array<{
              long_name?: string;
              short_name?: string;
              types?: string[];
            }>;
          }>;
        };
        if (classicJson.status === 'OVER_QUERY_LIMIT') {
          res.status(429).json({
            ...coordFallback,
            quotaExceeded: true,
            error: { status: 'RESOURCE_EXHAUSTED' },
          });
          return;
        }
        const first = classicJson.results?.[0];
        if (first?.formatted_address) {
          const comps = first.address_components || [];
          const pick = (type: string) =>
            comps.find((c) => Array.isArray(c.types) && c.types.includes(type))?.long_name || '';
          const locality =
            pick('locality') ||
            pick('administrative_area_level_3') ||
            pick('administrative_area_level_2') ||
            pick('sublocality_level_1');
          const region = pick('administrative_area_level_1');
          const country = pick('country');
          const plusCode =
            classicJson.plus_code?.compound_code || classicJson.plus_code?.global_code || '';

          res.json({
            formattedAddress: first.formatted_address.slice(0, 260),
            locality: locality.slice(0, 100),
            region: region.slice(0, 100),
            country: country.slice(0, 80),
            plusCode: plusCode.slice(0, 64),
          });
          return;
        }
      }

      res.json(coordFallback);
    } catch {
      res.json(coordFallback);
    }
  });

  // ---------------------------------------------------------------------------
  // 4e-2b. Authenticated Network Geolocation Proxy & Fallback (ONLY called after
  //        user clicks Allow and browser GPS/Wi-Fi is unavailable or blocked)
  // POST /api/location/geolocate
  // ---------------------------------------------------------------------------
  app.post('/api/location/geolocate', locationRateLimiter, async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Authenticated sign-in is required.' });
      return;
    }

    const xff = req.headers['x-forwarded-for'];
    const rawXff = Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff : '';
    const candidates = rawXff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (req.ip) candidates.push(req.ip);

    const isPrivateIp = (ip: string) =>
      !ip ||
      ip === '::1' ||
      ip.startsWith('127.') ||
      ip.startsWith('10.') ||
      ip.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip) ||
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('fe80:');

    let clientIp = '';
    for (const candidate of candidates) {
      const clean = candidate.replace(/^::ffff:/, '').trim();
      if (!isPrivateIp(clean) && /^[0-9a-fA-F:.]+$/.test(clean)) {
        clientIp = clean;
        break;
      }
    }

    // CRITICAL: Never query IP geolocation or Google considerIp without a real public client IP,
    // otherwise Cloud Run's own datacenter location gets recorded as the user's location.
    if (!clientIp) {
      res.status(422).json({
        error: 'Exact location requires browser GPS permission.',
      });
      return;
    }

    const mapsApiKey = (
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      ''
    ).trim();

    let googleQuotaExceeded = false;

    const fetchWithTimeout = async (url: string, timeoutMs = 5000) => {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json', 'User-Agent': 'ScoreVault/1.0' },
        });
      } finally {
        clearTimeout(t);
      }
    };

    try {
      // Primary public-client IP lookup (never called without an explicit public clientIp)
      const ipWhoUrl = `https://ipwho.is/${encodeURIComponent(clientIp)}`;
      const resp = await fetchWithTimeout(ipWhoUrl, 5000);
      if (resp.ok) {
        const data = (await resp.json()) as {
          success?: boolean;
          latitude?: number;
          longitude?: number;
          city?: string;
          region?: string;
          country?: string;
        };
        if (
          data.success !== false &&
          typeof data.latitude === 'number' &&
          typeof data.longitude === 'number' &&
          Number.isFinite(data.latitude) &&
          Number.isFinite(data.longitude) &&
          (data.latitude !== 0 || data.longitude !== 0)
        ) {
          const locality = typeof data.city === 'string' ? data.city.trim().slice(0, 100) : '';
          const region = typeof data.region === 'string' ? data.region.trim().slice(0, 100) : '';
          const country = typeof data.country === 'string' ? data.country.trim().slice(0, 80) : '';
          const formattedAddress =
            [locality, region, country].filter(Boolean).join(', ') ||
            `${data.latitude.toFixed(5)}, ${data.longitude.toFixed(5)}`;
          res.json({
            lat: Number(data.latitude.toFixed(6)),
            lng: Number(data.longitude.toFixed(6)),
            accuracyMeters: 15000,
            source: 'network',
            ...(googleQuotaExceeded ? { quotaExceeded: true } : {}),
            geoHint: {
              formattedAddress: formattedAddress.slice(0, 260),
              locality,
              region,
              country,
              plusCode: '',
            },
          });
          return;
        }
      }
    } catch {
      // Fall through to secondary provider
    }

    if (mapsApiKey) {
      // Keep mapsApiKey referenced cleanly for future Wi-Fi/cell payload support
      void googleQuotaExceeded;
    }

    try {
      // Secondary public-client IP lookup (never called without an explicit public clientIp)
      const ipApiUrl = `https://ipapi.co/${encodeURIComponent(clientIp)}/json/`;
      const resp2 = await fetchWithTimeout(ipApiUrl, 5000);
      if (resp2.ok) {
        const data2 = (await resp2.json()) as {
          latitude?: number;
          longitude?: number;
          city?: string;
          region?: string;
          country_name?: string;
          error?: boolean;
        };
        if (
          !data2.error &&
          typeof data2.latitude === 'number' &&
          typeof data2.longitude === 'number' &&
          Number.isFinite(data2.latitude) &&
          Number.isFinite(data2.longitude) &&
          (data2.latitude !== 0 || data2.longitude !== 0)
        ) {
          const locality = typeof data2.city === 'string' ? data2.city.trim().slice(0, 100) : '';
          const region = typeof data2.region === 'string' ? data2.region.trim().slice(0, 100) : '';
          const country =
            typeof data2.country_name === 'string' ? data2.country_name.trim().slice(0, 80) : '';
          const formattedAddress =
            [locality, region, country].filter(Boolean).join(', ') ||
            `${data2.latitude.toFixed(5)}, ${data2.longitude.toFixed(5)}`;
          res.json({
            lat: Number(data2.latitude.toFixed(6)),
            lng: Number(data2.longitude.toFixed(6)),
            accuracyMeters: 5000,
            source: 'network',
            ...(googleQuotaExceeded ? { quotaExceeded: true } : {}),
            geoHint: {
              formattedAddress: formattedAddress.slice(0, 260),
              locality,
              region,
              country,
              plusCode: '',
            },
          });
          return;
        }
      }
    } catch {
      // Fall through to error status
    }

    if (googleQuotaExceeded) {
      res.status(429).json({
        quotaExceeded: true,
        error: { status: 'RESOURCE_EXHAUSTED' },
      });
      return;
    }

    res.status(503).json({ error: 'Unable to determine network location.' });
  });

  // ---------------------------------------------------------------------------
  // 4e-3. Natural Idiomatic Indian Languages Localization Engine
  // Uses Gemini 4 Hydrogen (ThinkingLevel.LOW) for meaningful, non-literal UI
  // localization so buttons and competitive-exam copy sound authentic in every
  // regional Indian language, with instant server cache and graceful fallback.
  // POST /api/translate
  // ---------------------------------------------------------------------------
  const serverTranslationCache = new Map<string, string>();
  let mmActiveRequests = 0;
  const mmQueue: Array<() => void> = [];
  const acquireMyMemorySlot = async (): Promise<void> => {
    if (mmActiveRequests < 6) {
      mmActiveRequests += 1;
      return;
    }
    await new Promise<void>((resolve) => mmQueue.push(resolve));
    mmActiveRequests += 1;
  };
  const releaseMyMemorySlot = (): void => {
    mmActiveRequests = Math.max(0, mmActiveRequests - 1);
    const next = mmQueue.shift();
    if (next) next();
  };
  const INDIAN_TRANSLATE_LANG_NAMES: Record<string, string> = {
    en: 'English',
    hi: 'Hindi',
    kn: 'Kannada',
    ta: 'Tamil',
    te: 'Telugu',
    mr: 'Marathi',
    bn: 'Bengali',
    gu: 'Gujarati',
    ml: 'Malayalam',
    pa: 'Punjabi',
    or: 'Odia',
    as: 'Assamese',
    ur: 'Urdu',
  };

  app.post('/api/translate', translateRateLimiter, async (req: Request, res: Response) => {
    try {
      const targetLang =
        typeof req.body?.targetLang === 'string' ? req.body.targetLang.trim() : '';
      const rawTexts: unknown[] = Array.isArray(req.body?.texts) ? req.body.texts : [];

      const langName = INDIAN_TRANSLATE_LANG_NAMES[targetLang];
      if (!langName) {
        res.status(400).json({ error: 'Unsupported target language.' });
        return;
      }
      const texts = rawTexts
        .slice(0, 100)
        .map((t) => (typeof t === 'string' ? t.trim().slice(0, 1000) : ''));

      if (targetLang === 'en' || texts.length === 0) {
        res.json({ translations: texts });
        return;
      }

      const translations: string[] = new Array(texts.length);
      const translatedFlags: boolean[] = new Array(texts.length).fill(false);
      // Deduplicate identical strings so each unique phrase is translated only once
      const uniqueIndicesByText = new Map<string, number[]>();
      const uncachedIndices: number[] = [];

      texts.forEach((text, idx) => {
        if (!text || text === 'Settings' || text === 'Change Language') {
          translations[idx] = text;
          translatedFlags[idx] = true;
          return;
        }
        const hit = serverTranslationCache.get(`${targetLang}::${text}`);
        if (hit !== undefined && hit.trim().length > 0 && hit.trim() !== text) {
          translations[idx] = hit;
          translatedFlags[idx] = true;
          return;
        }
        const existingGroup = uniqueIndicesByText.get(text);
        if (existingGroup) {
          existingGroup.push(idx);
        } else {
          uniqueIndicesByText.set(text, [idx]);
          uncachedIndices.push(idx);
        }
      });

      const applyUniqueTranslation = (srcIdx: number, value: string, ok: boolean) => {
        const group = uniqueIndicesByText.get(texts[srcIdx]) || [srcIdx];
        for (const gIdx of group) {
          translations[gIdx] = value;
          translatedFlags[gIdx] = ok;
        }
      };

      const saveCache = (src: string, translated: string) => {
        const clean = translated.trim();
        if (!clean || clean === src) return;
        if (serverTranslationCache.size > 25000) {
          const firstKey = serverTranslationCache.keys().next().value;
          if (firstKey) serverTranslationCache.delete(firstKey);
        }
        serverTranslationCache.set(`${targetLang}::${src}`, clean);
      };

      const decodeHtmlEntities = (input: string): string =>
        input
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;|&#x27;/gi, "'");

      const callMyMemoryRaw = async (queryText: string, attempt = 0): Promise<string | null> => {
        const cleanQuery = queryText.trim();
        if (!cleanQuery || cleanQuery.length > 480) return null;
        await acquireMyMemorySlot();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7500);
        try {
          const contactEmail = (process.env.TRANSLATE_CONTACT_EMAIL || 'scorevault47@gmail.com').trim();
          const url =
            `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanQuery)}` +
            `&langpair=en|${encodeURIComponent(targetLang)}&mt=1` +
            (contactEmail ? `&de=${encodeURIComponent(contactEmail)}` : '');
          const resp = await fetch(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'ScoreVault/1.0' },
          });
          if (!resp.ok) {
            if (attempt === 0 && (resp.status >= 500 || resp.status === 429)) {
              clearTimeout(timer);
              releaseMyMemorySlot();
              await new Promise((r) => setTimeout(r, 250));
              return callMyMemoryRaw(queryText, 1);
            }
            return null;
          }
          const json = (await resp.json()) as {
            responseStatus?: number | string;
            quotaFinished?: boolean;
            responseData?: { translatedText?: string };
          };
          if (json.quotaFinished) return null;
          if (Number(json.responseStatus) !== 200) return null;
          const out = json.responseData?.translatedText;
          if (typeof out !== 'string') return null;
          const decoded = decodeHtmlEntities(out).trim();
          if (!decoded || /MYMEMORY WARNING/i.test(decoded)) return null;
          return decoded;
        } catch {
          if (attempt === 0) {
            clearTimeout(timer);
            releaseMyMemorySlot();
            await new Promise((r) => setTimeout(r, 250));
            return callMyMemoryRaw(queryText, 1);
          }
          return null;
        } finally {
          clearTimeout(timer);
          releaseMyMemorySlot();
        }
      };

      const callGoogleTranslateRaw = async (queryText: string): Promise<string | null> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          const url =
            `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en` +
            `&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(queryText)}`;
          const resp = await fetch(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'ScoreVault/1.0' },
          });
          if (!resp.ok) return null;
          const json = (await resp.json()) as unknown[];
          if (Array.isArray(json) && Array.isArray(json[0])) {
            return (json[0] as unknown[])
              .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
              .join('');
          }
          return null;
        } catch {
          return null;
        } finally {
          clearTimeout(timer);
        }
      };

      // Primary path: Gemini idiomatic localization when GEMINI_API_KEY is configured
      const ai = getGeminiClient();
      const remainingIndices: number[] = [];

      if (ai && uncachedIndices.length > 0) {
        const aiBatches: number[][] = [];
        for (let i = 0; i < uncachedIndices.length; i += 35) {
          aiBatches.push(uncachedIndices.slice(i, i + 35));
        }

        const localizationInstruction = `You are a native ${langName} UX writer and competitive-exam localization specialist for Score Vault, an Indian mock-test platform (UPSC, SSC, Banking, Defence).
Translate the given JSON array of English UI labels, buttons, motivational exam phrases, and questions into natural, idiomatic ${langName} written strictly in native ${langName} script.

CRITICAL LOCALIZATION RULES:
1. Translate by MEANING and USER INTENT — NEVER do awkward literal word-for-word translation. Every button or heading must sound completely natural, clear, and meaningful to a native ${langName} speaker taking competitive exams.
2. Keep button labels crisp and compact so they fit cleanly on UI buttons.
3. Keep official exam acronyms, codes, handles, numbers, currency symbols (₹), and brand names intact (e.g., Score Vault, UPSC, SSC, IBPS, SBI, RBI, OMR, CBT, QCAB, CSAT, GS, AI, UPI).
4. Never translate the exact words "Settings" or "Change Language" — return them unchanged if they appear.
5. Return ONLY a JSON array of strings with the EXACT SAME LENGTH and order as the input array.`;

        await Promise.all(
          aiBatches.map(async (batchIndices) => {
            const batchPayload = batchIndices.map((idx) => texts[idx]);
            const modelSequence = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;

            for (const modelName of modelSequence) {
              try {
                const interaction = await ai.interactions.create({
                  model: modelName,
                  input: JSON.stringify(batchPayload),
                  system_instruction: localizationInstruction,
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                  },
                  store: false,
                });
                const parsed = JSON.parse((interaction.output_text ?? '[]').trim()) as unknown;
                if (Array.isArray(parsed) && parsed.length === batchIndices.length) {
                  batchIndices.forEach((idx, pos) => {
                    const rawTr = typeof parsed[pos] === 'string' ? parsed[pos].trim() : '';
                    if (rawTr) {
                      translations[idx] = rawTr;
                      translatedFlags[idx] = true;
                      saveCache(texts[idx], rawTr);
                    }
                  });
                  return;
                }
              } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                const isTransient = /502|503|429|UNAVAILABLE|high demand|overloaded|timeout/i.test(
                  msg
                );
                if (!isTransient) break;
                await new Promise((resolve) => setTimeout(resolve, 250));
              }
            }
            remainingIndices.push(...batchIndices);
          })
        );
      } else {
        remainingIndices.push(...uncachedIndices);
      }

      // Secondary path (reliable zero-key multi-language fallback): MyMemory batched translation
      const afterMyMemory: number[] = [];
      if (remainingIndices.length > 0) {
        const mmChunks: number[][] = [];
        let curChunk: number[] = [];
        let curLen = 0;

        for (const idx of remainingIndices) {
          const sanitizedLen = texts[idx].replace(/\r?\n+/g, ' ').trim().length + 2;
          if (curChunk.length > 0 && (curLen + sanitizedLen > 430 || curChunk.length >= 22)) {
            mmChunks.push(curChunk);
            curChunk = [];
            curLen = 0;
          }
          curChunk.push(idx);
          curLen += sanitizedLen;
        }
        if (curChunk.length > 0) mmChunks.push(curChunk);

        await Promise.all(
          mmChunks.map(async (chunkIndices) => {
            const sanitized = chunkIndices.map((idx) =>
              texts[idx].replace(/\r?\n+/g, ' ').trim()
            );
            const applyLines = (lines: string[]): boolean => {
              if (lines.length !== chunkIndices.length) return false;
              chunkIndices.forEach((idx, pos) => {
                const tr = lines[pos]?.trim() || '';
                if (tr && tr !== texts[idx]) {
                  applyUniqueTranslation(idx, tr, true);
                  saveCache(texts[idx], tr);
                } else if (tr) {
                  const isAcronym = /^[A-Z0-9\s./:&+\-₹%]+$/.test(texts[idx]);
                  applyUniqueTranslation(idx, tr, isAcronym);
                  if (!isAcronym) afterMyMemory.push(idx);
                } else {
                  afterMyMemory.push(idx);
                }
              });
              return true;
            };

            const joined = sanitized.join('\n');
            if (joined.length <= 470) {
              const mmResp = await callMyMemoryRaw(joined);
              if (mmResp && applyLines(mmResp.split('\n'))) return;
            }

            // Second fast delimiter attempt (" || ") before per-item fallback
            const pipeJoined = sanitized.join(' || ');
            if (pipeJoined.length <= 470 && sanitized.every((s) => !s.includes('||'))) {
              const pipeResp = await callMyMemoryRaw(pipeJoined);
              if (pipeResp && applyLines(pipeResp.split(/\s*\|\|\s*/))) return;
            }

            // Individual fallback only when batch delimiters didn't align
            await Promise.all(
              chunkIndices.map(async (idx) => {
                const phrase = texts[idx].replace(/\r?\n+/g, ' ').trim();
                if (phrase.length <= 470) {
                  const single = await callMyMemoryRaw(phrase);
                  if (single) {
                    const isAcronym = /^[A-Z0-9\s./:&+\-₹%]+$/.test(texts[idx]);
                    const ok = single !== texts[idx] || isAcronym;
                    applyUniqueTranslation(idx, single, ok);
                    if (single !== texts[idx]) saveCache(texts[idx], single);
                    if (!ok) afterMyMemory.push(idx);
                    return;
                  }
                }
                afterMyMemory.push(idx);
              })
            );
          })
        );
      }

      // Tertiary fallback: Google Translate endpoint (used only if both Gemini & MyMemory fail)
      if (afterMyMemory.length > 0) {
        const chunks: number[][] = [];
        let currentChunk: number[] = [];
        let currentChars = 0;

        for (const idx of afterMyMemory) {
          const cleanLen = texts[idx].length + 2;
          if (currentChunk.length > 0 && (currentChars + cleanLen > 1600 || currentChunk.length >= 30)) {
            chunks.push(currentChunk);
            currentChunk = [];
            currentChars = 0;
          }
          currentChunk.push(idx);
          currentChars += cleanLen;
        }
        if (currentChunk.length > 0) chunks.push(currentChunk);

        await Promise.all(
          chunks.map(async (chunkIndices) => {
            const sanitized = chunkIndices.map((idx) =>
              texts[idx].replace(/\r?\n+/g, ' ').trim()
            );
            const joined = await callGoogleTranslateRaw(sanitized.join('\n'));
            if (joined) {
              const lines = joined.split('\n');
              if (lines.length === chunkIndices.length) {
                chunkIndices.forEach((idx, pos) => {
                  const tr = lines[pos]?.trim() || '';
                  if (tr) {
                    translations[idx] = tr;
                    translatedFlags[idx] = tr !== texts[idx];
                    saveCache(texts[idx], tr);
                  }
                });
                return;
              }
            }

            await Promise.all(
              chunkIndices.map(async (idx) => {
                const single = await callGoogleTranslateRaw(texts[idx]);
                const tr = single?.trim() || '';
                if (tr) {
                  translations[idx] = tr;
                  translatedFlags[idx] = tr !== texts[idx];
                  saveCache(texts[idx], tr);
                }
              })
            );
          })
        );
      }

      let translatedCount = 0;
      let failedCount = 0;
      for (let i = 0; i < texts.length; i++) {
        if (translations[i] === undefined) {
          translations[i] = texts[i];
        }
        if (translatedFlags[i]) {
          translatedCount += 1;
        } else if (texts[i] && /[A-Za-z]/.test(texts[i])) {
          failedCount += 1;
        }
      }

      res.json({ translations, translatedFlags, translatedCount, failedCount });
    } catch {
      res.status(500).json({ error: 'Translation failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4f. Web Push Notifications (Works Logged-Out, Closed Tab, & Offline Delivery Queue)
  // ---------------------------------------------------------------------------
  app.get('/api/push/vapid-public-key', (_req: Request, res: Response) => {
    res.json({
      publicKey: runtimeVapidKeys.publicKey,
      configuredViaEnv: hasEnvVapidKeys,
      supported: true,
    });
  });

  app.post('/api/admin/push/send', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_push', 'manage_banners', 'manage_calendar']);
    if (!admin) {
      res.status(403).json({
        error: 'Owner or admin sign-in with Push Alerts or Calendar permission is required.',
      });
      return;
    }

    const body = req.body as {
      title?: string;
      body?: string;
      actionUrl?: string;
      actionLabel?: string;
      examCategory?: string;
      audience?: string;
      priority?: string;
      ttlSeconds?: number;
      sendPhonePush?: boolean;
    };

    const VALID_EXAM_CATEGORIES = new Set([
      'upsc_psc',
      'banking',
      'ssc',
      'capf_ac',
      'state_psc',
      'railways_insurance',
      'defence',
      'other',
    ]);
    const examCategory =
      typeof body.examCategory === 'string' && VALID_EXAM_CATEGORIES.has(body.examCategory.trim())
        ? body.examCategory.trim()
        : '';

    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : '';
    const messageBody = typeof body.body === 'string' ? body.body.trim().slice(0, 320) : '';
    if (title.length < 2 || messageBody.length < 2) {
      res.status(400).json({ error: 'Please enter both a notification title and message.' });
      return;
    }

    const rawUrl = typeof body.actionUrl === 'string' ? body.actionUrl.trim() : '/';
    const actionUrl =
      rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl.slice(0, 200) : '/';
    const actionLabel =
      typeof body.actionLabel === 'string' ? body.actionLabel.trim().slice(0, 40) : '';
    const audience: 'all' | 'signed_in' | 'mobile_only' =
      body.audience === 'signed_in' || body.audience === 'mobile_only' ? body.audience : 'all';
    const priority: 'normal' | 'urgent' = body.priority === 'urgent' ? 'urgent' : 'normal';
    const ttlSeconds = Math.min(
      259200,
      Math.max(3600, Math.floor(Number(body.ttlSeconds) || 86400))
    );
    const sendPhonePush = body.sendPhonePush !== false;

    const notifId = `notif_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    let totalTargets = 0;
    let deliveredCount = 0;
    let failedCount = 0;
    const expiredDocIds: string[] = [];

    if (sendPhonePush) {
      const allSubs = await listCollectionDocsAsCaller('push_subscriptions', admin.rawToken, 1500);

      // When examCategory is set (e.g. Official Test Calendar alerts), strictly notify ONLY
      // signed-in users who hold an active paid pass covering that exam category.
      let paidEligibleUserIds: Set<string> | null = null;
      if (examCategory) {
        paidEligibleUserIds = new Set<string>([admin.uid]);
        const nowMs = Date.now();
        const [allPasses, allUsers] = await Promise.all([
          listCollectionDocsAsCaller('passes', admin.rawToken, 2000),
          listCollectionDocsAsCaller('users', admin.rawToken, 2000),
        ]);

        for (const p of allPasses) {
          if (p.status !== 'active') continue;
          const uid = typeof p.userId === 'string' ? p.userId : '';
          if (!uid) continue;
          const validUntilMs =
            typeof p.validUntil === 'string' ? new Date(p.validUntil).getTime() : 0;
          if (!Number.isFinite(validUntilMs) || validUntilMs <= nowMs) continue;
          const cats = Array.isArray(p.allowedCategories)
            ? p.allowedCategories.filter((c): c is string => typeof c === 'string')
            : [];
          if (cats.length === 0 || cats.includes(examCategory)) {
            paidEligibleUserIds.add(uid);
          }
        }

        for (const u of allUsers) {
          const uid = typeof u.uid === 'string' ? u.uid : u.__docId;
          if (!uid) continue;
          const validUntilMs =
            typeof u.validUntil === 'string' ? new Date(u.validUntil).getTime() : 0;
          if (!Number.isFinite(validUntilMs) || validUntilMs <= nowMs) continue;
          const cats = Array.isArray(u.enrolledCategories)
            ? u.enrolledCategories.filter((c): c is string => typeof c === 'string')
            : [];
          if (
            u.hasAllAccessPass === true ||
            cats.includes(examCategory) ||
            (u.hasAllAccessPass === undefined && u.enrolledCategories === undefined)
          ) {
            paidEligibleUserIds.add(uid);
          }
        }
      }

      const targets = allSubs.filter((sub) => {
        if (sub.isActive !== true) return false;
        const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint : '';
        const p256dh = typeof sub.p256dh === 'string' ? sub.p256dh : '';
        const authKey = typeof sub.auth === 'string' ? sub.auth : '';
        if (!endpoint || !p256dh || !authKey || !isSafeWebPushEndpoint(endpoint)) return false;

        const subUid = typeof sub.userId === 'string' ? sub.userId : '';
        if (paidEligibleUserIds && (!subUid || !paidEligibleUserIds.has(subUid))) {
          return false;
        }
        if (audience === 'signed_in' && !subUid) {
          return false;
        }
        if (audience === 'mobile_only' && sub.deviceType !== 'mobile' && sub.deviceType !== 'tablet') {
          return false;
        }
        return true;
      });

      totalTargets = targets.length;
      const pushPayload = JSON.stringify({
        title,
        body: messageBody,
        url: actionUrl,
        tag: notifId,
        priority,
      });

      const BATCH_SIZE = 20;
      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        const chunk = targets.slice(i, i + BATCH_SIZE);
        await Promise.all(
          chunk.map(async (sub) => {
            try {
              await webPush.sendNotification(
                {
                  endpoint: String(sub.endpoint),
                  keys: {
                    p256dh: String(sub.p256dh),
                    auth: String(sub.auth),
                  },
                },
                pushPayload,
                {
                  TTL: ttlSeconds,
                  urgency: priority === 'urgent' ? 'high' : 'normal',
                }
              );
              deliveredCount += 1;
            } catch (err: unknown) {
              failedCount += 1;
              const statusCode =
                typeof err === 'object' && err !== null && 'statusCode' in err
                  ? Number((err as { statusCode?: number }).statusCode)
                  : 0;
              if ((statusCode === 404 || statusCode === 410) && sub.__docId) {
                expiredDocIds.push(sub.__docId);
              }
            }
          })
        );
      }
    }

    // Save broadcast record to Firestore (powers Website Notification Bell Inbox)
    // and prune expired/revoked phone subscriptions in the same atomic commit
    const notifFields: Record<string, FirestoreRestValue> = {
      id: encodeFirestoreValue(notifId),
      title: encodeFirestoreValue(title),
      body: encodeFirestoreValue(messageBody),
      actionUrl: encodeFirestoreValue(actionUrl),
      audience: encodeFirestoreValue(audience),
      priority: encodeFirestoreValue(priority),
      ttlSeconds: encodeFirestoreValue(ttlSeconds),
      sentByUid: encodeFirestoreValue(admin.uid),
      sentByEmail: encodeFirestoreValue(admin.email),
      totalTargets: encodeFirestoreValue(totalTargets),
      deliveredCount: encodeFirestoreValue(deliveredCount),
      failedCount: encodeFirestoreValue(failedCount),
      isActive: encodeFirestoreValue(true),
    };
    if (actionLabel) {
      notifFields.actionLabel = encodeFirestoreValue(actionLabel);
    }
    if (examCategory) {
      notifFields.examCategory = encodeFirestoreValue(examCategory);
    }

    const writes: Array<Record<string, unknown>> = [
      {
        update: {
          name: getFirestoreDocResourceName(`push_notifications/${notifId}`),
          fields: notifFields,
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      },
      ...expiredDocIds.slice(0, 100).map((docId) => ({
        delete: getFirestoreDocResourceName(`push_subscriptions/${docId}`),
      })),
    ];

    const commitRes = await commitFirestoreWritesAsCaller(writes, admin.rawToken);
    if (!commitRes.ok) {
      res.status(500).json({
        error: commitRes.error || 'Could not save notification record to Firestore.',
      });
      return;
    }

    const expiredNotifsDeleted = await purgeExpiredPushNotificationsAsCaller(admin.rawToken).catch(
      () => 0
    );

    res.json({
      ok: true,
      notificationId: notifId,
      totalTargets,
      deliveredCount,
      failedCount,
      expiredCleaned: expiredDocIds.length,
      expiredNotifsDeleted,
      configuredViaEnv: hasEnvVapidKeys,
    });
  });

  interface ScheduledPushJob {
    id: string;
    scheduleId: string;
    sendAtMs: number;
    title: string;
    body: string;
    actionUrl: string;
    priority: 'normal' | 'urgent';
    targets: Array<{ endpoint: string; p256dh: string; auth: string }>;
  }

  const scheduledPushJobs = new Map<string, ScheduledPushJob>();

  async function dispatchPushToTargets(
    job: Pick<ScheduledPushJob, 'id' | 'title' | 'body' | 'actionUrl' | 'priority' | 'targets'>
  ): Promise<number> {
    if (job.targets.length === 0) return 0;
    const payload = JSON.stringify({
      title: job.title,
      body: job.body,
      url: job.actionUrl,
      tag: job.id,
      priority: job.priority,
    });
    let delivered = 0;
    const BATCH_SIZE = 20;
    for (let i = 0; i < job.targets.length; i += BATCH_SIZE) {
      const chunk = job.targets.slice(i, i + BATCH_SIZE);
      await Promise.all(
        chunk.map(async (sub) => {
          try {
            await webPush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload,
              {
                TTL: 86400,
                urgency: job.priority === 'urgent' ? 'high' : 'normal',
              }
            );
            delivered += 1;
          } catch {
            // Skip expired/revoked endpoints quietly
          }
        })
      );
    }
    return delivered;
  }

  // Background tick every 15 seconds to fire due timed test push alerts (1m, 2m, 1h, 1d, 1w, 1mo)
  const scheduledPushTicker = setInterval(() => {
    const now = Date.now();
    for (const [jobId, job] of scheduledPushJobs.entries()) {
      if (job.sendAtMs <= now) {
        scheduledPushJobs.delete(jobId);
        void dispatchPushToTargets(job);
      }
    }
  }, 15_000);
  if (typeof scheduledPushTicker.unref === 'function') {
    scheduledPushTicker.unref();
  }

  function parsePushExpiryMs(val: unknown): number {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string') {
      const parsed = Date.parse(val);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
  }

  app.post('/api/admin/push/schedule', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_push', 'manage_banners', 'manage_calendar']);
    if (!admin) {
      res.status(403).json({
        error: 'Owner or admin sign-in with Calendar or Push permission is required.',
      });
      return;
    }

    const body = (req.body || {}) as {
      scheduleId?: string;
      title?: string;
      body?: string;
      actionUrl?: string;
      actionLabel?: string;
      examCategory?: string;
      audience?: string;
      priority?: string;
      sendAtIso?: string;
      sendNowCopy?: boolean;
    };

    const scheduleId = String(body.scheduleId || `sched_${Date.now()}`).trim().slice(0, 128);
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : '';
    const messageBody = typeof body.body === 'string' ? body.body.trim().slice(0, 320) : '';
    if (title.length < 2 || messageBody.length < 2) {
      res.status(400).json({ error: 'Notification title and message are required.' });
      return;
    }

    const sendAtMs = Date.parse(String(body.sendAtIso || ''));
    if (!Number.isFinite(sendAtMs)) {
      res.status(400).json({ error: 'Please specify a valid scheduled push timestamp.' });
      return;
    }

    const VALID_EXAM_CATEGORIES = new Set([
      'upsc_psc',
      'banking',
      'ssc',
      'capf_ac',
      'state_psc',
      'railways_insurance',
      'defence',
      'other',
    ]);
    const examCategory =
      typeof body.examCategory === 'string' && VALID_EXAM_CATEGORIES.has(body.examCategory.trim())
        ? body.examCategory.trim()
        : '';

    const rawUrl = typeof body.actionUrl === 'string' ? body.actionUrl.trim() : '/';
    const actionUrl =
      rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl.slice(0, 200) : '/';
    const actionLabel =
      typeof body.actionLabel === 'string' ? body.actionLabel.trim().slice(0, 40) : '';
    const priority: 'normal' | 'urgent' = body.priority === 'urgent' ? 'urgent' : 'normal';
    const audience: 'all' | 'signed_in' | 'mobile_only' =
      body.audience === 'signed_in' || body.audience === 'mobile_only' ? body.audience : 'signed_in';
    const sendNowCopy = body.sendNowCopy === true;

    const allSubs = await listCollectionDocsAsCaller('push_subscriptions', admin.rawToken, 1500);
    let paidEligibleUserIds: Set<string> | null = null;
    if (examCategory) {
      paidEligibleUserIds = new Set<string>([admin.uid]);
      const nowMs = Date.now();
      const [allPasses, allUsers] = await Promise.all([
        listCollectionDocsAsCaller('passes', admin.rawToken, 2000),
        listCollectionDocsAsCaller('users', admin.rawToken, 2000),
      ]);
      for (const p of allPasses) {
        if (p.status !== 'active') continue;
        const uid = typeof p.userId === 'string' ? p.userId : '';
        if (!uid) continue;
        const validUntilMs = parsePushExpiryMs(p.validUntil);
        if (!Number.isFinite(validUntilMs) || validUntilMs <= nowMs) continue;
        const cats = Array.isArray(p.allowedCategories)
          ? p.allowedCategories.filter((c): c is string => typeof c === 'string')
          : [];
        if (cats.length === 0 || cats.includes(examCategory)) {
          paidEligibleUserIds.add(uid);
        }
      }
      for (const u of allUsers) {
        const uid = typeof u.uid === 'string' ? u.uid : u.__docId;
        if (!uid) continue;
        const validUntilMs = parsePushExpiryMs(u.validUntil);
        if (!Number.isFinite(validUntilMs) || validUntilMs <= nowMs) continue;
        const cats = Array.isArray(u.enrolledCategories)
          ? u.enrolledCategories.filter((c): c is string => typeof c === 'string')
          : [];
        if (
          u.hasAllAccessPass === true ||
          cats.includes(examCategory) ||
          (u.hasAllAccessPass === undefined && u.enrolledCategories === undefined)
        ) {
          paidEligibleUserIds.add(uid);
        }
      }
    }

    const targets = allSubs
      .filter((sub) => {
        if (sub.isActive !== true) return false;
        const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint : '';
        const p256dh = typeof sub.p256dh === 'string' ? sub.p256dh : '';
        const authKey = typeof sub.auth === 'string' ? sub.auth : '';
        if (!endpoint || !p256dh || !authKey || !isSafeWebPushEndpoint(endpoint)) return false;
        const subUid = typeof sub.userId === 'string' ? sub.userId : '';
        if (paidEligibleUserIds && (!subUid || !paidEligibleUserIds.has(subUid))) return false;
        if (audience === 'signed_in' && !subUid) return false;
        return true;
      })
      .map((sub) => ({
        endpoint: String(sub.endpoint),
        p256dh: String(sub.p256dh),
        auth: String(sub.auth),
      }));

    // Replace any existing queued job for this scheduleId so edits never double-send
    for (const [k, existing] of scheduledPushJobs.entries()) {
      if (existing.scheduleId === scheduleId) {
        scheduledPushJobs.delete(k);
      }
    }

    const jobId = `job_${scheduleId}_${Date.now()}`;
    const job: ScheduledPushJob = {
      id: jobId,
      scheduleId,
      sendAtMs,
      title,
      body: messageBody,
      actionUrl,
      priority,
      targets,
    };

    const persistNotificationInboxEntry = async (
      notifId: string,
      deliveredCount: number
    ): Promise<void> => {
      const notifFields: Record<string, FirestoreRestValue> = {
        id: encodeFirestoreValue(notifId),
        title: encodeFirestoreValue(title),
        body: encodeFirestoreValue(messageBody),
        actionUrl: encodeFirestoreValue(actionUrl),
        audience: encodeFirestoreValue(audience),
        priority: encodeFirestoreValue(priority),
        ttlSeconds: encodeFirestoreValue(86400),
        sentByUid: encodeFirestoreValue(admin.uid),
        sentByEmail: encodeFirestoreValue(admin.email),
        totalTargets: encodeFirestoreValue(targets.length),
        deliveredCount: encodeFirestoreValue(deliveredCount),
        failedCount: encodeFirestoreValue(Math.max(0, targets.length - deliveredCount)),
        isActive: encodeFirestoreValue(true),
      };
      if (actionLabel) {
        notifFields.actionLabel = encodeFirestoreValue(actionLabel);
      }
      if (examCategory) {
        notifFields.examCategory = encodeFirestoreValue(examCategory);
      }
      await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`push_notifications/${notifId}`),
              fields: notifFields,
            },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
        admin.rawToken
      ).catch(() => undefined);
    };

    const nowMs = Date.now();
    if (sendAtMs <= nowMs + 5_000) {
      const delivered = await dispatchPushToTargets(job);
      const immediateNotifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await persistNotificationInboxEntry(immediateNotifId, delivered);
      res.json({
        ok: true,
        scheduledJobId: jobId,
        sendAtIso: new Date(nowMs).toISOString(),
        targetCount: targets.length,
        sentImmediately: true,
        deliveredCount: delivered,
        sendNowCopyDelivered: delivered,
      });
      return;
    }

    let sendNowCopyDelivered = 0;
    if (sendNowCopy) {
      sendNowCopyDelivered = await dispatchPushToTargets({
        ...job,
        id: `${jobId}_now`,
      });
      const copyNotifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await persistNotificationInboxEntry(copyNotifId, sendNowCopyDelivered);
    }

    scheduledPushJobs.set(jobId, job);
    res.json({
      ok: true,
      scheduledJobId: jobId,
      sendAtIso: new Date(sendAtMs).toISOString(),
      targetCount: targets.length,
      sentImmediately: false,
      deliveredCount: 0,
      sendNowCopyDelivered,
    });
  });

  async function purgeExpiredPushNotificationsAsCaller(idToken: string): Promise<number> {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - 3);
    const cutoffMs = cutoff.getTime();

    const allNotifs = await listCollectionDocsAsCaller('push_notifications', idToken, 2000);
    const expiredIds: string[] = [];
    for (const item of allNotifs) {
      if (!item.__docId) continue;
      const rawCreatedAt = item.createdAt;
      let createdMs: number | null = null;
      if (typeof rawCreatedAt === 'string') {
        const parsed = Date.parse(rawCreatedAt);
        if (Number.isFinite(parsed)) createdMs = parsed;
      } else if (typeof rawCreatedAt === 'number' && Number.isFinite(rawCreatedAt)) {
        createdMs = rawCreatedAt;
      }
      if (createdMs !== null && createdMs < cutoffMs) {
        expiredIds.push(item.__docId);
      }
    }

    if (expiredIds.length === 0) return 0;

    let deletedCount = 0;
    for (let i = 0; i < expiredIds.length; i += 400) {
      const chunk = expiredIds.slice(i, i + 400);
      const deleteWrites = chunk.map((docId) => ({
        delete: getFirestoreDocResourceName(`push_notifications/${docId}`),
      }));
      const res = await commitFirestoreWritesAsCaller(deleteWrites, idToken);
      if (!res.ok) {
        throw new Error(res.error || 'Could not delete expired notifications.');
      }
      deletedCount += chunk.length;
    }
    return deletedCount;
  }

  app.post('/api/admin/push/cleanup-expired', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_push', 'manage_banners']);
    if (!admin) {
      res.status(403).json({
        error: 'Admin sign-in with Push Alerts or Banners permission is required.',
      });
      return;
    }

    try {
      const deletedCount = await purgeExpiredPushNotificationsAsCaller(admin.rawToken);
      res.json({ ok: true, deletedCount });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to purge expired notifications.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 4.4 Google Sheets Live Sync & Backend Admin Bulk Write APIs
  // ---------------------------------------------------------------------------
  const sheetsRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: buildRateLimitKey,
    message: {
      error: 'Too many Google Sheets sync requests. Please wait a moment and try again.',
    },
  });

  const DEFAULT_MASTER_SHEET_TABS: string[] = [];

  const VALID_NODE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
  const SAFE_SHEET_ID_RE = /^[a-zA-Z0-9_-]{20,80}$/;
  const SAFE_PUB_ID_RE = /^[a-zA-Z0-9_-]{20,140}$/;

  function parseAllowedGoogleSheetTarget(rawInput: string):
    | { mode: 'sheet_id'; sheetId: string }
    | { mode: 'published_csv'; pubId: string; gid?: string }
    | null {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) return null;

    if (SAFE_SHEET_ID_RE.test(trimmed)) {
      return { mode: 'sheet_id', sheetId: trimmed };
    }

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') return null;
      if (parsed.hostname.toLowerCase() !== 'docs.google.com') return null;

      // Published to web link: /spreadsheets/d/e/{pubId}/pub
      const pubMatch = parsed.pathname.match(/^\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]{20,140})\/pub$/i);
      if (pubMatch && SAFE_PUB_ID_RE.test(pubMatch[1])) {
        const rawGid = parsed.searchParams.get('gid') || '';
        const gid = /^\d{1,20}$/.test(rawGid) ? rawGid : undefined;
        return { mode: 'published_csv', pubId: pubMatch[1], gid };
      }

      // Standard Sheet URL: /spreadsheets/d/{sheetId}/...
      const idMatch = parsed.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,80})(?:\/|$)/i);
      if (idMatch && SAFE_SHEET_ID_RE.test(idMatch[1])) {
        return { mode: 'sheet_id', sheetId: idMatch[1] };
      }
    } catch {
      return null;
    }
    return null;
  }

  async function fetchRawFirestoreDocFieldsAsCaller(
    collectionName: string,
    docId: string,
    idToken: string
  ): Promise<Record<string, FirestoreRestValue> | null> {
    const safeCollection = collectionName.replace(/[^a-zA-Z0-9_]/g, '');
    if (!safeCollection || !VALID_NODE_ID_RE.test(docId)) return null;
    const url = `${getFirestoreDocumentsBaseUrl()}/${safeCollection}/${encodeURIComponent(docId)}`;
    try {
      const resp = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) return null;
      const json = (await resp.json()) as { fields?: Record<string, FirestoreRestValue> };
      return json.fields || null;
    } catch {
      return null;
    }
  }

  function sanitizeServerNodeId(raw: unknown, fallbackPrefix: string): string {
    const cleaned = String(raw || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 128);
    if (VALID_NODE_ID_RE.test(cleaned)) return cleaned;
    return `${fallbackPrefix}_${crypto.randomBytes(6).toString('hex')}`;
  }

  function sanitizeServerShortText(raw: unknown, maxLen: number): string {
    return String(raw ?? '')
      .replace(/\r\n/g, '\n')
      .replace(/\u00a0/g, ' ')
      .trim()
      .slice(0, maxLen);
  }

  function sanitizeServerQuestionsList(raw: unknown): Array<Record<string, unknown>> {
    if (!Array.isArray(raw)) return [];
    const out: Array<Record<string, unknown>> = [];
    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      if (!item || typeof item !== 'object') continue;
      const q = item as Record<string, unknown>;
      const prompt = sanitizeServerShortText(q.prompt, 1950);
      const optsRaw = Array.isArray(q.options) ? q.options : [];
      const options = [0, 1, 2, 3].map((idx) => sanitizeServerShortText(optsRaw[idx], 480));
      const correctIdx = Number(q.correctIndex);
      if (!prompt || options.some((o) => !o) || ![0, 1, 2, 3].includes(correctIdx)) {
        continue;
      }
      const topic = sanitizeServerShortText(q.topic, 80) || 'General';
      const explanation =
        sanitizeServerShortText(q.explanation, 1950) ||
        `Correct answer is Option ${['A', 'B', 'C', 'D'][correctIdx]}.`;
      const shortcutTip = sanitizeServerShortText(q.shortcutTip, 500);
      const qid = sanitizeServerNodeId(q.id || `q_${i + 1}`, 'q').slice(0, 40);
      const promptAltLang = sanitizeServerShortText(q.promptAltLang, 1950);
      const optsAltRaw = Array.isArray(q.optionsAlt) ? q.optionsAlt : null;
      const hasOptionsAlt = Boolean(
        optsAltRaw && optsAltRaw.some((v) => sanitizeServerShortText(v, 480).length > 0)
      );
      const optionsAlt = hasOptionsAlt
        ? ([0, 1, 2, 3].map((idx) => sanitizeServerShortText(optsAltRaw?.[idx], 480) || options[idx]) as [
            string,
            string,
            string,
            string,
          ])
        : undefined;
      const tableData = String(q.tableData ?? '').trim().slice(0, 8000);
      const rawImageUrl = typeof q.imageUrl === 'string' ? q.imageUrl.trim() : '';
      const imageUrl = rawImageUrl ? normalizeDriveImageUrlServer(rawImageUrl) : '';
      const passageId = sanitizeServerShortText(q.passageId, 80);
      const sectionName = sanitizeServerShortText(q.sectionName, 80);
      const sectionOrder = Number(q.sectionOrder);
      const sectionDurationMins = Number(q.sectionDurationMins);
      const questionOrder = Number(q.questionOrder);
      const rawDiff = String(q.difficulty ?? '').trim().toLowerCase();
      const difficulty =
        rawDiff === 'easy'
          ? 'easy'
          : rawDiff === 'hard'
          ? 'hard'
          : rawDiff === 'moderate' || rawDiff === 'medium'
          ? 'moderate'
          : undefined;
      const pyqTag = sanitizeServerShortText(q.pyqTag, 60);
      const cleanQ: Record<string, unknown> = {
        id: qid,
        topic,
        questionType:
          q.questionType === 'multi_statement' ||
          q.questionType === 'pair_matching' ||
          q.questionType === 'assertion_reason'
            ? q.questionType
            : 'single_mcq',
        prompt,
        options,
        correctIndex: correctIdx,
        explanation,
      };
      if (shortcutTip) cleanQ.shortcutTip = shortcutTip;
      if (promptAltLang) cleanQ.promptAltLang = promptAltLang;
      if (optionsAlt) cleanQ.optionsAlt = optionsAlt;
      if (promptAltLang || optionsAlt) {
        cleanQ.translations = {
          hi: {
            stem: promptAltLang || prompt,
            options: optionsAlt || options,
          },
        };
      }
      if (tableData) cleanQ.tableData = tableData;
      if (imageUrl) cleanQ.imageUrl = imageUrl;
      if (passageId) cleanQ.passageId = passageId;
      if (sectionName) cleanQ.sectionName = sectionName;
      if (Number.isFinite(sectionOrder) && sectionOrder > 0) cleanQ.sectionOrder = Math.floor(sectionOrder);
      if (Number.isFinite(sectionDurationMins) && sectionDurationMins > 0) {
        cleanQ.sectionDurationMins = Math.min(360, Math.round(sectionDurationMins));
      }
      if (q.sectionLockOneWay === true) cleanQ.sectionLockOneWay = true;
      if (Number.isFinite(questionOrder) && questionOrder > 0) {
        cleanQ.questionOrder = Math.floor(questionOrder);
      }
      if (difficulty) cleanQ.difficulty = difficulty;
      if (pyqTag) cleanQ.pyqTag = pyqTag;
      if (Array.isArray(q.statements) && q.statements.length > 0) {
        const cleanStatements = q.statements
          .map((s) => sanitizeServerShortText(s, 480))
          .filter(Boolean)
          .slice(0, 8);
        if (cleanStatements.length > 0) cleanQ.statements = cleanStatements;
      }
      out.push(cleanQ);
    }
    return out;
  }

  app.post(
    '/api/admin/sheets/fetch',
    sheetsRateLimiter,
    verifyAppCheckMiddleware,
    async (req: Request, res: Response) => {
      const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
      if (!admin) {
        res.status(403).json({
          error: 'Admin sign-in with Curriculum or Questions permission is required.',
        });
        return;
      }

      const body = (req.body || {}) as { sheetUrlOrId?: unknown; tabs?: unknown };
      const target = parseAllowedGoogleSheetTarget(String(body.sheetUrlOrId || ''));
      if (!target) {
        res.status(400).json({
          error:
            'Please paste a valid Google Sheet URL (https://docs.google.com/spreadsheets/d/...) or Sheet ID.',
        });
        return;
      }

      const rawTabs = Array.isArray(body.tabs) ? body.tabs : DEFAULT_MASTER_SHEET_TABS;
      const cleanTabs = Array.from(
        new Set(
          rawTabs
            .map((t) => String(t ?? '').trim().slice(0, 60))
            .filter((t) => t.length > 0 && !/[\r\n\t]/.test(t))
        )
      ).slice(0, 20);

      if (target.mode === 'published_csv') {
        const csvUrl = target.gid
          ? `https://docs.google.com/spreadsheets/d/e/${encodeURIComponent(
              target.pubId
            )}/pub?output=csv&single=true&gid=${encodeURIComponent(target.gid)}`
          : `https://docs.google.com/spreadsheets/d/e/${encodeURIComponent(
              target.pubId
            )}/pub?output=csv`;
        try {
          const resp = await fetch(csvUrl, {
            method: 'GET',
            redirect: 'follow',
            signal: AbortSignal.timeout(12_000),
            headers: { Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.5' },
          });
          if (!resp.ok) {
            res.status(400).json({
              error: `Google Sheets returned HTTP ${resp.status}. Make sure the sheet is published to web as CSV.`,
            });
            return;
          }
          const text = await resp.text();
          if (text.length > 4_000_000) {
            res.status(413).json({ error: 'Published CSV exceeds 4 MB safety limit.' });
            return;
          }
          if (/^\s*<!doctype html|^\s*<html/i.test(text)) {
            res.status(400).json({
              error:
                'Sheet is not publicly viewable. Set Share → General access → Anyone with the link (Viewer), or File → Share → Publish to web.',
            });
            return;
          }
          const label = cleanTabs[0] || 'Published_Sheet';
          const approxRows = Math.max(0, text.split(/\r?\n/).filter((l) => l.trim()).length - 1);
          res.json({
            ok: true,
            sheetId: target.pubId,
            mode: 'published_csv',
            results: [{ tabName: label, ok: true, csv: text, approxRows }],
          });
        } catch (err) {
          res.status(502).json({
            error:
              err instanceof Error
                ? `Could not fetch Google Sheet CSV: ${err.message}`
                : 'Could not reach Google Sheets.',
          });
        }
        return;
      }

      const tabsToFetch = cleanTabs.length > 0 ? cleanTabs : DEFAULT_MASTER_SHEET_TABS;
      const previewTabGids = new Map<string, string>();
      try {
        const htmlResp = await fetch(
          `https://docs.google.com/spreadsheets/d/${encodeURIComponent(target.sheetId)}/htmlview`,
          { redirect: 'follow', signal: AbortSignal.timeout(8_000), headers: { Accept: 'text/html' } }
        );
        if (htmlResp.ok && !(htmlResp.url && htmlResp.url.includes('accounts.google.com'))) {
          const html = await htmlResp.text();
          const tabRe = /items\.push\(\{name:\s*"((?:\\.|[^"\\])*)"[^}]*?gid:\s*"(\d+)"/g;
          let m: RegExpExecArray | null;
          while ((m = tabRe.exec(html)) !== null) {
            const decodedName = m[1]
              .replace(/\\x([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
              .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
              .replace(/\\"/g, '"')
              .replace(/\\'/g, "'")
              .replace(/\\\\/g, '\\')
              .trim();
            if (decodedName) previewTabGids.set(decodedName.toLowerCase(), m[2]);
          }
        }
      } catch {
        // Fallback to gviz CSV when htmlview lookup is unavailable
      }
      const results = await Promise.all(
        tabsToFetch.map(async (tabName) => {
          const gid = previewTabGids.get(tabName.toLowerCase());
          const url = gid
            ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
                target.sheetId
              )}/export?format=csv&gid=${encodeURIComponent(gid)}`
            : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
                target.sheetId
              )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
          try {
            const resp = await fetch(url, {
              method: 'GET',
              redirect: 'follow',
              signal: AbortSignal.timeout(12_000),
              headers: { Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.5' },
            });
            if (!resp.ok) {
              return {
                tabName,
                ok: false,
                csv: '',
                approxRows: 0,
                error:
                  resp.status === 404 || resp.status === 400
                    ? `Tab "${tabName}" not found in this Sheet.`
                    : `Could not read "${tabName}" (HTTP ${resp.status}). Ensure sharing is set to "Anyone with the link → Viewer".`,
              };
            }
            const ct = (resp.headers.get('content-type') || '').toLowerCase();
            const text = await resp.text();
            if (text.length > 4_000_000) {
              return {
                tabName,
                ok: false,
                csv: '',
                approxRows: 0,
                error: `Tab "${tabName}" exceeds 4 MB safety limit.`,
              };
            }
            if (ct.includes('text/html') || /^\s*<!doctype html|^\s*<html/i.test(text)) {
              return {
                tabName,
                ok: false,
                csv: '',
                approxRows: 0,
                error:
                  'Sheet is private. Open Google Sheets → Share → Anyone with the link (Viewer), or File → Share → Publish to web.',
              };
            }
            const approxRows = Math.max(0, text.split(/\r?\n/).filter((l) => l.trim()).length - 1);
            return {
              tabName,
              ok: true,
              csv: text,
              approxRows,
            };
          } catch (err) {
            return {
              tabName,
              ok: false,
              csv: '',
              approxRows: 0,
              error: err instanceof Error ? err.message : 'Network error reading tab.',
            };
          }
        })
      );

      res.json({
        ok: true,
        sheetId: target.sheetId,
        mode: 'sheet_id',
        results,
      });
    }
  );

  app.post(
    '/api/admin/sheets/sync',
    sheetsRateLimiter,
    verifyAppCheckMiddleware,
    async (req: Request, res: Response) => {
      const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
      if (!admin) {
        res.status(403).json({
          error: 'Admin sign-in with Curriculum or Questions permission is required.',
        });
        return;
      }

      const body = (req.body || {}) as {
        nodes?: unknown;
        tests?: unknown;
        recallNodes?: unknown;
        recallSheets?: unknown;
        isPublished?: unknown;
      };

      const isPublished = body.isPublished !== false;
      const rawNodes = Array.isArray(body.nodes) ? body.nodes : [];
      const rawTests = Array.isArray(body.tests) ? body.tests : [];
      const rawRecallNodes = Array.isArray(body.recallNodes) ? body.recallNodes : [];
      const rawRecallSheets = Array.isArray(body.recallSheets) ? body.recallSheets : [];

      if (
        rawNodes.length + rawTests.length + rawRecallNodes.length + rawRecallSheets.length ===
        0
      ) {
        res.status(400).json({ error: 'Sync payload is empty.' });
        return;
      }

      if (rawNodes.length > 150 || rawTests.length > 40 || rawRecallNodes.length > 150 || rawRecallSheets.length > 40) {
        res.status(400).json({
          error: 'Sync batch too large. Please send smaller chunks (max 40 tests per batch).',
        });
        return;
      }

      type PreparedDocWrite = {
        docId: string;
        kind: 'node' | 'test' | 'recall_node' | 'recall_sheet';
        data: Record<string, unknown>;
        skipIfExists?: boolean;
      };

      const preparedWrites: PreparedDocWrite[] = [];

      // 1. Validate hierarchy nodes (Test Series board / exam / sub_exam / category)
      for (const item of rawNodes) {
        if (!item || typeof item !== 'object') continue;
        const n = item as Record<string, unknown>;
        const docId = sanitizeServerNodeId(n.id, 'node');
        const nodeType =
          n.nodeType === 'board' ||
          n.nodeType === 'exam' ||
          n.nodeType === 'sub_exam' ||
          n.nodeType === 'category'
            ? n.nodeType
            : 'exam';
        const parentId =
          nodeType === 'board'
            ? ''
            : sanitizeServerNodeId(n.parentId || 'upsc_board', 'upsc_board');
        const rawTitle = sanitizeServerShortText(n.title, 120);
        const title = rawTitle.length >= 2 ? rawTitle : 'General Section';
        const sortOrder = Math.max(0, Math.min(10000, Math.floor(Number(n.sortOrder) || 0)));
        const description = sanitizeServerShortText(n.description, 360);
        const shortCode = sanitizeServerShortText(n.shortCode, 24).toUpperCase();

        const docData: Record<string, unknown> = {
          id: docId,
          nodeType,
          parentId,
          title,
          description,
          isPublished: nodeType === 'board' ? true : n.isPublished !== false && isPublished,
          sortOrder,
        };
        if (shortCode) docData.shortCode = shortCode;
        if (nodeType === 'category') {
          docData.categoryType =
            n.categoryType === 'sectional' || n.categoryType === 'pyp' ? n.categoryType : 'full';
        }
        if (nodeType === 'exam' || nodeType === 'sub_exam') {
          const dm = (n.defaultMarking || {}) as Record<string, unknown>;
          const pos = Math.max(0.25, Math.min(20, Number(dm.positive) || (title.toLowerCase().includes('upsc') ? 2 : 1)));
          const neg = Math.max(0, Math.min(10, Number.isFinite(Number(dm.negative)) ? Number(dm.negative) : 0.25));
          docData.defaultMarking = { positive: pos, negative: neg };
        }

        preparedWrites.push({
          docId,
          kind: 'node',
          data: docData,
          skipIfExists: nodeType === 'board',
        });
      }

      // 2. Validate & auto-chunk Test documents (max 150 questions per Firestore doc)
      const SAFE_QUESTIONS_PER_DOC = 150;
      let savedTestsCount = 0;
      for (const item of rawTests) {
        if (!item || typeof item !== 'object') continue;
        const t = item as Record<string, unknown>;
        const baseId = sanitizeServerNodeId(t.id, 'test');
        const parentId = sanitizeServerNodeId(t.parentId || 'upsc_board', 'sec');
        const rawTitle = sanitizeServerShortText(t.title, 120);
        const baseTitle = rawTitle.length >= 2 ? rawTitle : 'Imported Mock Test';
        const sectionTag = sanitizeServerShortText(t.sectionTag, 80) || 'Mock Test';
        const durationMinutes = Math.max(1, Math.min(360, Math.round(Number(t.durationMinutes) || 60)));
        const marksPerCorrect = Math.max(0.25, Math.min(20, Number(t.marksPerCorrect) || 1));
        const negativeMarks = Math.max(
          0,
          Math.min(10, Number.isFinite(Number(t.negativeMarks)) ? Number(t.negativeMarks) : 0.25)
        );
        const isFree = t.isFree !== false;
        const testIsPublished =
          typeof t.isPublished === 'boolean' ? t.isPublished && isPublished : isPublished;
        const rawUnlockDate = sanitizeServerShortText(t.unlockDate, 20);
        const unlockDate = /^\d{4}-\d{2}-\d{2}$/.test(rawUnlockDate) ? rawUnlockDate : '';
        const difficulty =
          t.difficulty === 'Easy' || t.difficulty === 'Medium' || t.difficulty === 'Hard'
            ? t.difficulty
            : '';
        const badgeText = sanitizeServerShortText(t.badgeText, 32);
        const metaMarker: Record<string, string> = { kind: 'test_meta_v1' };
        let hasMeta = false;
        if (unlockDate) {
          metaMarker.unlockDate = unlockDate;
          hasMeta = true;
        }
        if (difficulty) {
          metaMarker.difficulty = difficulty;
          hasMeta = true;
        }
        if (badgeText) {
          metaMarker.badgeText = badgeText;
          hasMeta = true;
        }
        const baseSortOrder = Math.max(0, Math.min(10000, Math.floor(Number(t.sortOrder) || 1)));
        const questions = sanitizeServerQuestionsList(t.questions);
        if (questions.length === 0) continue;

        const chunks: Array<Array<Record<string, unknown>>> = [];
        for (let i = 0; i < questions.length; i += SAFE_QUESTIONS_PER_DOC) {
          chunks.push(questions.slice(i, i + SAFE_QUESTIONS_PER_DOC));
        }

        chunks.forEach((chunk, idx) => {
          const partId =
            idx === 0 ? baseId : sanitizeServerNodeId(`${baseId}_p${idx + 1}`, 'test');
          const partTitle =
            chunks.length > 1 ? `${baseTitle} (Part ${idx + 1})`.slice(0, 140) : baseTitle;
          const totalMarks = Math.min(10000, Number((chunk.length * marksPerCorrect).toFixed(2)));
          const testDocData: Record<string, unknown> = {
            id: partId,
            nodeType: 'test',
            parentId,
            title: partTitle,
            description: sanitizeServerShortText(
              t.description || `${partTitle} (${chunk.length} questions).`,
              360
            ),
            sectionTag,
            testStage: 'prelims_mcq',
            durationMinutes,
            totalMarks,
            marksPerCorrect,
            negativeMarks,
            isFree,
            isPublished: testIsPublished,
            sortOrder: Math.min(10000, baseSortOrder + idx),
            questions: chunk,
          };
          if (hasMeta) {
            testDocData.mainsPrompts = [metaMarker];
          }
          preparedWrites.push({
            docId: partId,
            kind: 'test',
            data: testDocData,
          });
        });
        savedTestsCount++;
      }

      // 3. Validate Active Recall tree nodes
      for (const item of rawRecallNodes) {
        if (!item || typeof item !== 'object') continue;
        const n = item as Record<string, unknown>;
        const docId = sanitizeServerNodeId(n.id, 'ar_node');
        const nodeType =
          n.nodeType === 'section'
            ? 'category'
            : n.nodeType === 'sub_exam'
              ? 'sub_exam'
              : 'exam';
        const parentId = sanitizeServerNodeId(n.parentId || 'active_recall_root', 'ar_node');
        const rawTitle = sanitizeServerShortText(n.title, 120);
        const title = rawTitle.length >= 2 ? rawTitle : 'Recall Folder';
        const shortCode = sanitizeServerShortText(n.shortCode || title.slice(0, 8), 24)
          .replace(/[^a-zA-Z0-9_-]/g, '')
          .toUpperCase()
          .slice(0, 24);
        preparedWrites.push({
          docId,
          kind: 'recall_node',
          data: {
            id: docId,
            nodeType,
            parentId,
            title,
            shortCode: shortCode || 'AR',
            description: sanitizeServerShortText(n.description, 360),
            sectionTag: 'ACTIVE_RECALL_NODE',
            isPublished: true,
            sortOrder: Math.max(0, Math.min(10000, Math.floor(Number(n.sortOrder) || 1))),
            mainsPrompts: [
              {
                kind: 'active_recall_node_v1',
                arNodePublished: n.isPublished !== false && isPublished,
              },
            ],
          },
        });
      }

      // 4. Validate Active Recall sheet documents
      let savedRecallCount = 0;
      for (const item of rawRecallSheets) {
        if (!item || typeof item !== 'object') continue;
        const g = item as Record<string, unknown>;
        const docId = sanitizeServerNodeId(g.id, 'ar_sh');
        const rawTitle = sanitizeServerShortText(g.title, 140);
        const title = rawTitle.length >= 2 ? rawTitle : 'Active Recall Sheet';
        const payloadStr =
          typeof g.payloadJson === 'string' ? g.payloadJson : JSON.stringify(g.payloadJson || {});
        if (payloadStr.length < 10 || payloadStr.length > 24000) continue;

        const notesSummary = Array.isArray(g.notesSummary)
          ? g.notesSummary
              .map((s) => sanitizeServerShortText(s, 240))
              .filter(Boolean)
              .slice(0, 10)
          : [];
        const isFree = g.isFree !== false;
        const examId = sanitizeServerNodeId(g.examId || 'ar', 'ar');
        const examTitle = sanitizeServerShortText(g.examTitle || 'General', 100);
        const nodeId = sanitizeServerNodeId(g.nodeId || 'active_recall_root', 'ar_node');
        const nodePathLabel = sanitizeServerShortText(g.nodePathLabel || '', 220);
        const subject = sanitizeServerShortText(g.subject || 'General', 80);

        preparedWrites.push({
          docId,
          kind: 'recall_sheet',
          data: {
            id: docId,
            nodeType: 'category',
            parentId: 'active_recall_vault',
            title,
            shortCode: examId.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 24) || 'AR',
            description: sanitizeServerShortText(g.description, 400),
            sectionTag: 'ACTIVE_RECALL',
            durationMinutes: Math.max(1, Math.min(360, Math.round(Number(g.estimatedMinutes) || 5))),
            isFree,
            isPublished: true,
            sortOrder: Math.max(0, Math.min(10000, Math.floor(Number(g.sortOrder) || 1))),
            mainsPrompts: [
              {
                kind: 'active_recall_v1',
                examId,
                examTitle,
                nodeId,
                ...(nodePathLabel ? { nodePathLabel } : {}),
                subject,
                ...(notesSummary.length > 0 ? { notesSummary } : {}),
                gameType: 'flashcards',
                difficulty:
                  g.difficulty === 'foundation' || g.difficulty === 'advanced'
                    ? g.difficulty
                    : 'moderate',
                arPublished: g.isPublished !== false && isPublished,
                arIsFree: isFree,
                createdByBot: false,
                botPrompt: '',
                payloadJson: payloadStr,
              },
            ],
          },
        });
        savedRecallCount++;
      }

      if (preparedWrites.length === 0) {
        res.status(400).json({ error: 'No valid records found to sync.' });
        return;
      }

      // Attempt 1: Firebase Admin SDK (preferred — zero browser permission errors once IAM role is granted)
      let adminSdkNote: string | undefined;
      const adminDb = getSafeAdminFirestore();
      if (adminDb) {
        try {
          let createdDocs = 0;
          let updatedDocs = 0;
          const refs = preparedWrites.map((w) => adminDb.collection('upscTree').doc(w.docId));
          const existingSnaps = await adminDb.getAll(...refs);
          const batch = adminDb.batch();

          preparedWrites.forEach((w, idx) => {
            const snap = existingSnaps[idx];
            if (snap.exists && w.skipIfExists) {
              return;
            }
            const existingData = snap.exists ? (snap.data() as Record<string, unknown>) : null;
            const finalPayload: Record<string, unknown> = {
              ...w.data,
              nodeType: existingData?.nodeType || w.data.nodeType,
              createdAt: existingData?.createdAt ?? FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            };
            batch.set(refs[idx], finalPayload);
            if (snap.exists) updatedDocs++;
            else createdDocs++;
          });

          await batch.commit();
          res.json({
            ok: true,
            writer: 'admin_sdk',
            writtenDocs: createdDocs + updatedDocs,
            createdDocs,
            updatedDocs,
            savedTests: savedTestsCount,
            savedRecallSheets: savedRecallCount,
          });
          return;
        } catch (adminErr) {
          const msg = adminErr instanceof Error ? adminErr.message : String(adminErr);
          const code = (adminErr as { code?: number | string })?.code;
          const isIamOrCredError =
            code === 7 ||
            code === 'permission-denied' ||
            /PERMISSION_DENIED|insufficient permissions|Missing or insufficient|Could not load the default credentials|UNAUTHENTICATED/i.test(
              msg
            );
          if (!isIamOrCredError) {
            console.error('Admin SDK sheets sync error:', msg);
          } else {
            adminSdkNote =
              'Backend Admin SDK IAM role not granted yet; saved safely via verified admin caller token.';
          }
        }
      }

      // Attempt 2: Verified caller-token Firestore REST :commit fallback
      try {
        let createdDocs = 0;
        let updatedDocs = 0;
        const restWrites: Array<Record<string, unknown>> = [];

        const existingResults = await Promise.all(
          preparedWrites.map((w) => fetchRawFirestoreDocFieldsAsCaller('upscTree', w.docId, admin.rawToken))
        );

        preparedWrites.forEach((w, idx) => {
          const existingFields = existingResults[idx];
          if (existingFields && w.skipIfExists) {
            return;
          }
          const payloadObj: Record<string, unknown> = { ...w.data };
          const existingNodeType = existingFields?.nodeType?.stringValue;
          if (existingNodeType) {
            payloadObj.nodeType = existingNodeType;
          }
          const encodedFields = encodeDocumentFields(payloadObj);
          const fieldTransforms: Array<Record<string, string>> = [
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ];
          if (existingFields?.createdAt) {
            encodedFields.createdAt = existingFields.createdAt;
            updatedDocs++;
          } else {
            fieldTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
            createdDocs++;
          }

          restWrites.push({
            update: {
              name: getFirestoreDocResourceName(`upscTree/${w.docId}`),
              fields: encodedFields,
            },
            updateTransforms: fieldTransforms,
          });
        });

        const commitRes = await commitFirestoreWritesAsCaller(restWrites, admin.rawToken);
        if (!commitRes.ok) {
          res.status(403).json({
            error:
              commitRes.error ||
              'Firestore rejected the write. Verify your signed-in account is an Admin with Curriculum/Questions permission.',
          });
          return;
        }

        res.json({
          ok: true,
          writer: 'caller_token_rest',
          writtenDocs: createdDocs + updatedDocs,
          createdDocs,
          updatedDocs,
          savedTests: savedTestsCount,
          savedRecallSheets: savedRecallCount,
          ...(adminSdkNote ? { adminSdkNote } : {}),
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Backend sync failed.',
        });
      }
    }
  );

  // ===========================================================================
  // 4.4 Single-Source-of-Truth Google Sheets Auto-Sync, Access Passes,
  //     Student_Access Sorted Expiry Tracking & Automated Expiry Email Engine
  // ===========================================================================
  const SHEET_CONFIG_DOC_ID = 'sv_sheet_config_v1';
  const SHEET_STATE_FILE = path.resolve(__dirname, '.scorevault_sheet_state.json');

  interface ServerExamSheetSource {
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

  interface ServerMasterSheetConfig {
    sheetUrlOrId: string;
    masterDriveFolderUrlOrId?: string;
    controlSheetUrlOrId?: string;
    handbookDocUrlOrId?: string;
    googleModules?: Record<string, string>;
    tabs: string[];
    examSources: ServerExamSheetSource[];
    studentAccessTab: string;
    accessPassesTab: string;
    autoSyncEnabled: boolean;
    autoSyncIntervalSeconds: number;
    autoSyncPausedUntil?: string;
    appsScriptWebhookUrl: string;
    reminderDaysBefore: number[];
    autoEmailEnabled: boolean;
    emailCheckIntervalHours: number;
    lastSyncedAt?: string;
    lastEmailRunAt?: string;
    lastTabHashes: Record<string, string>;
    lastTabEtags: Record<string, string>;
  }

  interface ServerAccessScope {
    isAllAccess: boolean;
    allowedCategories: string[];
    allowedExams: string[];
  }

  interface ServerStudentAccessRow {
    id: string;
    studentEmail: string;
    studentName: string;
    scope: string;
    accessScope: ServerAccessScope;
    purchasedOn: string;
    expiresAt: string;
    expiresAtMs: number;
    isActive: boolean;
    status: 'active' | 'expiring_soon' | 'expires_today' | 'expired' | 'revoked';
    daysRemaining: number;
    reminderSent: string[];
    source: 'google_sheet' | 'access_pass_code';
  }

  interface ServerAccessPassRow {
    code: string;
    scope: string;
    accessScope: ServerAccessScope;
    isActive: boolean;
    maxUses: number;
    usedCount: number;
    remainingUses: number;
    expiresAt: string;
    expiresAtMs: number;
    isExpired: boolean;
  }

  interface PersistedSheetState {
    config: ServerMasterSheetConfig;
    syncedTestIds: string[];
    syncedRecallIds: string[];
    syncedNodeIds: string[];
    syncedButtonIds: string[];
    studentAccessRows: Array<{
      id: string;
      studentEmail: string;
      studentName: string;
      scope: string;
      purchasedOn: string;
      expiresAt: string;
      expiresAtMs: number;
      isActive: boolean;
      reminderSent: string[];
      source: 'google_sheet' | 'access_pass_code';
    }>;
    accessPassRows: Array<{
      code: string;
      scope: string;
      isActive: boolean;
      maxUses: number;
      usedCount: number;
      expiresAt: string;
      expiresAtMs: number;
    }>;
    localRedemptions: Array<{
      code: string;
      userId: string;
      userEmail: string;
      userName: string;
      scope: string;
      redeemedAt: string;
      expiresAt: string;
      expiresAtMs: number;
    }>;
    sentReminderLog: Record<string, string[]>; // key = email|scope|expiresAt -> tags
    lastTestFingerprints: Record<string, string>;
    syncSnapshots: Array<{
      id: string;
      createdAt: string;
      summary: string;
      testCount: number;
      recallCount: number;
      testsData: Array<{ docId: string; data: Record<string, unknown> }>;
      archivedTestIds: string[];
    }>;
    archivedTests: Array<{
      id: string;
      title: string;
      sectionTag?: string;
      parentId?: string;
      archivedAt: string;
      reason: 'removed_from_sheet' | 'manual';
      data?: Record<string, unknown>;
    }>;
    lastHealthWarnings: Array<{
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
    }>;
    lastHeaderLockErrors: Array<{
      tabName: string;
      missingHeaders: string[];
      reason: string;
    }>;
    lastDiagnostics?: Array<{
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
    }>;
    lastDefaultsAppliedCount: number;
    lastDiffSummary?: {
      added: number;
      edited: number;
      removed: number;
      addedTitles: string[];
      editedTitles: string[];
      removedTitles: string[];
      computedAt: string;
    };
  }

  const DEFAULT_SERVER_SHEET_CONFIG: ServerMasterSheetConfig = {
    sheetUrlOrId: (process.env.MASTER_GOOGLE_SHEET_URL || '').trim(),
    masterDriveFolderUrlOrId: (process.env.MASTER_DRIVE_FOLDER_URL || '').trim(),
    tabs: [...DEFAULT_MASTER_SHEET_TABS],
    examSources: [],
    studentAccessTab: 'Student_Access',
    accessPassesTab: 'Access_Passes',
    autoSyncEnabled: true,
    autoSyncIntervalSeconds: 20,
    appsScriptWebhookUrl: (process.env.APPS_SCRIPT_WEBHOOK_URL || '').trim(),
    reminderDaysBefore: [7, 1, 0],
    autoEmailEnabled: true,
    emailCheckIntervalHours: 6,
    lastTabHashes: {},
    lastTabEtags: {},
  };

  function parseAllowedDriveFolderIdServer(raw: string): string | null {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    if (/^[a-zA-Z0-9_-]{18,100}$/.test(trimmed)) return trimmed;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'drive.google.com') {
        return null;
      }
      const m = parsed.pathname.match(/\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]{18,100})/i);
      if (m) return m[1];
      const idParam = parsed.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]{18,100}$/.test(idParam)) return idParam;
    } catch {
      return null;
    }
    return null;
  }

  function normalizeDriveImageUrlServer(raw: string): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (/^[a-zA-Z0-9_-]{18,100}$/.test(trimmed)) {
      return `https://drive.google.com/thumbnail?id=${encodeURIComponent(trimmed)}&sz=s1200`;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') return '';
      const host = parsed.hostname.toLowerCase();
      if (host === 'drive.google.com') {
        const m = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{18,100})/i);
        const id = m?.[1] || parsed.searchParams.get('id') || '';
        if (id && /^[a-zA-Z0-9_-]{18,100}$/.test(id)) {
          return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=s1200`;
        }
        return '';
      }
      if (host === 'lh3.googleusercontent.com' || host === 'drive.usercontent.google.com') {
        return parsed.toString();
      }
      return '';
    } catch {
      return '';
    }
  }

  function loadPersistedSheetState(): PersistedSheetState {
    try {
      if (fs.existsSync(SHEET_STATE_FILE)) {
        const raw = fs.readFileSync(SHEET_STATE_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedSheetState>;
        return {
          config: {
            ...DEFAULT_SERVER_SHEET_CONFIG,
            ...(parsed.config || {}),
            examSources: Array.isArray(parsed.config?.examSources) ? parsed.config.examSources : [],
            googleModules:
              parsed.config?.googleModules && typeof parsed.config.googleModules === 'object'
                ? parsed.config.googleModules
                : {},
            lastTabHashes: parsed.config?.lastTabHashes || {},
            lastTabEtags: parsed.config?.lastTabEtags || {},
          },
          syncedTestIds: Array.isArray(parsed.syncedTestIds) ? parsed.syncedTestIds : [],
          syncedRecallIds: Array.isArray(parsed.syncedRecallIds) ? parsed.syncedRecallIds : [],
          syncedNodeIds: Array.isArray(parsed.syncedNodeIds) ? parsed.syncedNodeIds : [],
          syncedButtonIds: Array.isArray(parsed.syncedButtonIds) ? parsed.syncedButtonIds : [],
          studentAccessRows: Array.isArray(parsed.studentAccessRows) ? parsed.studentAccessRows : [],
          accessPassRows: Array.isArray(parsed.accessPassRows) ? parsed.accessPassRows : [],
          localRedemptions: Array.isArray(parsed.localRedemptions) ? parsed.localRedemptions : [],
          sentReminderLog:
            parsed.sentReminderLog && typeof parsed.sentReminderLog === 'object'
              ? parsed.sentReminderLog
              : {},
          lastTestFingerprints:
            parsed.lastTestFingerprints && typeof parsed.lastTestFingerprints === 'object'
              ? parsed.lastTestFingerprints
              : {},
          syncSnapshots: Array.isArray(parsed.syncSnapshots) ? parsed.syncSnapshots.slice(0, 3) : [],
          archivedTests: Array.isArray(parsed.archivedTests) ? parsed.archivedTests.slice(0, 200) : [],
          lastHealthWarnings: Array.isArray(parsed.lastHealthWarnings)
            ? parsed.lastHealthWarnings.slice(0, 120)
            : [],
          lastHeaderLockErrors: Array.isArray(parsed.lastHeaderLockErrors)
            ? parsed.lastHeaderLockErrors.slice(0, 30)
            : [],
          lastDiagnostics: Array.isArray(parsed.lastDiagnostics)
            ? parsed.lastDiagnostics.slice(0, 30)
            : [],
          lastDefaultsAppliedCount:
            typeof parsed.lastDefaultsAppliedCount === 'number' ? parsed.lastDefaultsAppliedCount : 0,
          lastDiffSummary:
            parsed.lastDiffSummary && typeof parsed.lastDiffSummary === 'object'
              ? parsed.lastDiffSummary
              : undefined,
        };
      }
    } catch {
      // fall through to defaults
    }
    return {
      config: { ...DEFAULT_SERVER_SHEET_CONFIG, lastTabHashes: {}, lastTabEtags: {} },
      syncedTestIds: [],
      syncedRecallIds: [],
      syncedNodeIds: [],
      syncedButtonIds: [],
      studentAccessRows: [],
      accessPassRows: [],
      localRedemptions: [],
      sentReminderLog: {},
      lastTestFingerprints: {},
      syncSnapshots: [],
      archivedTests: [],
      lastHealthWarnings: [],
      lastHeaderLockErrors: [],
      lastDefaultsAppliedCount: 0,
    };
  }

  let sheetState: PersistedSheetState = loadPersistedSheetState();

  function savePersistedSheetState(): void {
    try {
      fs.writeFileSync(SHEET_STATE_FILE, JSON.stringify(sheetState, null, 2), 'utf8');
    } catch {
      // Ephemeral/read-only container filesystem — in-memory sheetState remains active
    }
  }

  function isSafeAppsScriptWebhookUrl(raw: string): boolean {
    const trimmed = raw.trim();
    if (!trimmed) return true;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') return false;
      if (parsed.hostname.toLowerCase() !== 'script.google.com') return false;
      if (!/^\/macros\/s\/[a-zA-Z0-9_-]{20,160}\/exec$/i.test(parsed.pathname)) return false;
      return true;
    } catch {
      return false;
    }
  }

  function parseCsvMatrix(csvText: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let inQuotes = false;
    const text = csvText.replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        if (row.some((cell) => cell.length > 0)) rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\r') {
        // skip CR
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
    return rows;
  }

  function normSheetHeader(raw: string): string {
    return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function parseBoolYesNo(raw: unknown, defaultVal = true): boolean {
    const s = String(raw ?? '').trim().toLowerCase();
    if (!s) return defaultVal;
    if (['no', 'n', 'false', '0', 'inactive', 'revoked', 'off', 'disabled', 'hidden', 'paid', 'locked', 'pro', 'premium'].includes(s)) {
      return false;
    }
    if (['yes', 'y', 'true', '1', 'active', 'on', 'enabled', 'visible', 'live', 'show', 'free', 'open', 'sample', 'demo', 'trial'].includes(s)) {
      return true;
    }
    return defaultVal;
  }

  // Indian Standard Time (IST / UTC+05:30) normalization helpers
  const IST_OFFSET_MS_SERVER = (5 * 60 + 30) * 60 * 1000;
  function getTodayIsoISTServer(nowMs = Date.now()): string {
    const ist = new Date(nowMs + IST_OFFSET_MS_SERVER);
    return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(
      ist.getUTCDate()
    ).padStart(2, '0')}`;
  }

  function parseDateToEndOfDayMs(raw: unknown): { iso: string; ms: number } {
    const s = String(raw ?? '').trim();
    if (!s) return { iso: '', ms: 0 };
    const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      const [, y, mo, d] = isoMatch;
      // Strict IST end-of-day (23:59:59.999+05:30) so expiries match Indian Standard Time everywhere
      const istEndMs = Date.parse(`${y}-${mo}-${d}T23:59:59.999+05:30`);
      if (Number.isFinite(istEndMs)) {
        return { iso: `${y}-${mo}-${d}`, ms: istEndMs };
      }
    }
    const parsed = Date.parse(s);
    if (Number.isFinite(parsed)) {
      return { iso: getTodayIsoISTServer(parsed), ms: parsed };
    }
    return { iso: '', ms: 0 };
  }

  function deriveAccessScopeFromLabel(scopeRaw: string): ServerAccessScope {
    const cleaned = scopeRaw.trim();
    const lower = cleaned.toLowerCase();
    if (
      !lower ||
      lower === 'all' ||
      lower === 'all access' ||
      lower === 'all-access' ||
      lower === 'pro' ||
      lower.includes('all_access') ||
      lower.includes('combo all')
    ) {
      return { isAllAccess: true, allowedCategories: [], allowedExams: [] };
    }
    const tokens = cleaned
      .split(/[,;|]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const categories = new Set<string>();
    const exams = new Set<string>();
    for (const tok of tokens) {
      const tl = tok.toLowerCase();
      if (tl.includes('bank')) categories.add('Banking');
      if (tl.includes('upsc') || tl.includes('civil')) categories.add('UPSC');
      if (tl.includes('ssc')) categories.add('SSC');
      if (tl.includes('capf')) categories.add('CAPF');
      if (tl.includes('state psc') || tl.includes('psc')) categories.add('State PSC');
      if (tl.includes('rail') || tl.includes('rrb')) categories.add('Railways');
      if (tl.includes('defen') || tl.includes('cds') || tl.includes('nda')) categories.add('Defence');
      exams.add(tok.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''));
      exams.add(tok.toLowerCase());
    }
    return {
      isAllAccess: false,
      allowedCategories: Array.from(categories),
      allowedExams: Array.from(exams).filter(Boolean),
    };
  }

  function computeAccessRowStatus(
    isActive: boolean,
    expiresAtMs: number
  ): {
    status: ServerStudentAccessRow['status'];
    daysRemaining: number;
  } {
    if (!isActive) return { status: 'revoked', daysRemaining: 0 };
    if (!expiresAtMs || expiresAtMs <= 0) return { status: 'active', daysRemaining: 999 };
    const nowMs = Date.now();
    const diffMs = expiresAtMs - nowMs;
    if (diffMs < 0) return { status: 'expired', daysRemaining: 0 };
    // Compare calendar dates strictly in IST
    const todayIst = getTodayIsoISTServer(nowMs);
    const expIst = getTodayIsoISTServer(expiresAtMs);
    if (todayIst === expIst) return { status: 'expires_today', daysRemaining: 0 };
    const days = Math.max(1, Math.ceil(diffMs / 86_400_000));
    if (days <= 7) return { status: 'expiring_soon', daysRemaining: days };
    return { status: 'active', daysRemaining: days };
  }

  function buildStudentAccessView(
    raw: PersistedSheetState['studentAccessRows'][number]
  ): ServerStudentAccessRow {
    const logKey = `${raw.studentEmail.toLowerCase()}|${raw.scope.toLowerCase()}|${raw.expiresAt}`;
    const mergedSent = Array.from(
      new Set([...(raw.reminderSent || []), ...(sheetState.sentReminderLog[logKey] || [])])
    );
    const { status, daysRemaining } = computeAccessRowStatus(raw.isActive, raw.expiresAtMs);
    return {
      id: raw.id,
      studentEmail: raw.studentEmail,
      studentName: raw.studentName,
      scope: raw.scope,
      accessScope: deriveAccessScopeFromLabel(raw.scope),
      purchasedOn: raw.purchasedOn,
      expiresAt: raw.expiresAt,
      expiresAtMs: raw.expiresAtMs,
      isActive: raw.isActive,
      status,
      daysRemaining,
      reminderSent: mergedSent,
      source: raw.source,
    };
  }

  function buildAccessPassView(
    raw: PersistedSheetState['accessPassRows'][number]
  ): ServerAccessPassRow {
    const now = Date.now();
    const isExpired = raw.expiresAtMs > 0 && raw.expiresAtMs < now;
    const remainingUses = raw.maxUses > 0 ? Math.max(0, raw.maxUses - raw.usedCount) : 999999;
    return {
      code: raw.code,
      scope: raw.scope,
      accessScope: deriveAccessScopeFromLabel(raw.scope),
      isActive: raw.isActive && !isExpired && remainingUses > 0,
      maxUses: raw.maxUses,
      usedCount: raw.usedCount,
      remainingUses,
      expiresAt: raw.expiresAt,
      expiresAtMs: raw.expiresAtMs,
      isExpired,
    };
  }

  function sortStudentAccessAsc(rows: ServerStudentAccessRow[]): ServerStudentAccessRow[] {
    return [...rows].sort((a, b) => {
      const aMs = a.expiresAtMs > 0 ? a.expiresAtMs : Number.MAX_SAFE_INTEGER;
      const bMs = b.expiresAtMs > 0 ? b.expiresAtMs : Number.MAX_SAFE_INTEGER;
      return aMs - bMs || a.studentEmail.localeCompare(b.studentEmail);
    });
  }

  function makeServerSlug(raw: string, maxLen = 48): string {
    return (
      raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, maxLen) || 'item'
    );
  }

  function stableServerHash(input: string): string {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function makeServerDetId(prefix: string, seed: string): string {
    const p = prefix.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 14) || 'n';
    return `${p}_${makeServerSlug(seed, 56)}_${stableServerHash(seed.toLowerCase())}`.slice(0, 120);
  }

  function parseStudentAccessCsv(csv: string): PersistedSheetState['studentAccessRows'] {
    const matrix = parseCsvMatrix(csv);
    if (matrix.length <= 1) return [];
    const headers = matrix[0].map(normSheetHeader);
    const findIdx = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));
    const idxEmail = findIdx(['studentemail', 'email', 'useremail', 'mail']);
    const idxName = findIdx(['studentname', 'name', 'fullname', 'username']);
    const idxScope = findIdx(['scope', 'course', 'scopecourse', 'plan', 'access', 'exam']);
    const idxPurchased = findIdx(['purchasedon', 'purchasedat', 'startdate', 'boughtdate', 'date']);
    const idxExpires = findIdx(['expiresat', 'expiry', 'expirydate', 'validuntil', 'enddate']);
    const idxActive = findIdx(['isactive', 'active', 'status', 'enabled']);
    const idxRem = findIdx(['remindersent', 'reminder', 'emailsent', 'sentstatus']);
    if (idxEmail === -1) return [];

    const out: PersistedSheetState['studentAccessRows'] = [];
    for (let i = 1; i < matrix.length; i++) {
      const r = matrix[i];
      const email = String(r[idxEmail] || '').trim().toLowerCase();
      if (!email || !email.includes('@')) continue;
      const scope = String(idxScope >= 0 ? r[idxScope] || 'All Access' : 'All Access').trim() || 'All Access';
      const studentName = String(idxName >= 0 ? r[idxName] || '' : '').trim() || email.split('@')[0];
      const purchasedOn = idxPurchased >= 0 ? parseDateToEndOfDayMs(r[idxPurchased]).iso : '';
      const exp = idxExpires >= 0 ? parseDateToEndOfDayMs(r[idxExpires]) : { iso: '', ms: 0 };
      const isActive = idxActive >= 0 ? parseBoolYesNo(r[idxActive], true) : true;
      const reminderSent =
        idxRem >= 0
          ? String(r[idxRem] || '')
              .split(/[,;\s]+/)
              .map((t) => t.trim().toUpperCase())
              .filter(Boolean)
          : [];
      out.push({
        id: makeServerDetId('sa', `${email}_${scope}_${exp.iso || 'open'}`),
        studentEmail: email,
        studentName: studentName.slice(0, 120),
        scope: scope.slice(0, 120),
        purchasedOn,
        expiresAt: exp.iso,
        expiresAtMs: exp.ms,
        isActive,
        reminderSent,
        source: 'google_sheet',
      });
    }
    return out;
  }

  function parseAccessPassesCsv(csv: string): PersistedSheetState['accessPassRows'] {
    const matrix = parseCsvMatrix(csv);
    if (matrix.length <= 1) return [];
    const headers = matrix[0].map(normSheetHeader);
    const findIdx = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));
    const idxCode = findIdx(['code', 'passcode', 'accesscode', 'redeemcode', 'qrcode']);
    const idxScope = findIdx(['scope', 'course', 'plan', 'exam', 'access']);
    const idxActive = findIdx(['isactive', 'active', 'enabled', 'status']);
    const idxMax = findIdx(['maxuses', 'limit', 'usagelimit', 'max']);
    const idxUsed = findIdx(['usedcount', 'used', 'redemptions', 'count']);
    const idxExpires = findIdx(['expiresat', 'expiry', 'expirydate', 'validuntil']);
    if (idxCode === -1) return [];

    const existingUsedMap = new Map(sheetState.accessPassRows.map((p) => [p.code, p.usedCount]));
    const out: PersistedSheetState['accessPassRows'] = [];
    for (let i = 1; i < matrix.length; i++) {
      const r = matrix[i];
      const code = String(r[idxCode] || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      if (code.length < 3) continue;
      const scope = String(idxScope >= 0 ? r[idxScope] || 'All Access' : 'All Access').trim() || 'All Access';
      const isActive = idxActive >= 0 ? parseBoolYesNo(r[idxActive], true) : true;
      const maxUses = Math.max(0, Math.floor(Number(idxMax >= 0 ? r[idxMax] : 1) || 0));
      const sheetUsed = Math.max(0, Math.floor(Number(idxUsed >= 0 ? r[idxUsed] : 0) || 0));
      // Preserve higher atomic runtime usedCount so sheet sync never rolls back a redemption
      const usedCount = Math.max(sheetUsed, existingUsedMap.get(code) || 0);
      const exp = idxExpires >= 0 ? parseDateToEndOfDayMs(r[idxExpires]) : { iso: '', ms: 0 };
      out.push({
        code,
        scope: scope.slice(0, 120),
        isActive,
        maxUses,
        usedCount,
        expiresAt: exp.iso,
        expiresAtMs: exp.ms,
      });
    }
    return out;
  }

  async function postAppsScriptWebhook(payload: Record<string, unknown>): Promise<boolean> {
    const url = (sheetState.config.appsScriptWebhookUrl || '').trim();
    if (!url || !isSafeAppsScriptWebhookUrl(url)) return false;
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  // Email notification channels removed; personalized alerts are delivered in-app.

  // Fast in-flight deduplication so concurrent Sheet sync checks share one upstream fetch
  const inFlightSheetFetches = new Map<
    string,
    Promise<{
      tabName: string;
      ok: boolean;
      notModified: boolean;
      csv: string;
      hash: string;
      etag: string;
      error?: string;
    }>
  >();

  async function fetchSheetTabCsvWithHash(
    sheetId: string,
    tabName: string,
    prevEtag?: string,
    gid?: string
  ): Promise<{
    tabName: string;
    ok: boolean;
    notModified: boolean;
    csv: string;
    hash: string;
    etag: string;
    error?: string;
  }> {
    const dedupeKey = `${sheetId}::${tabName}::${gid || ''}::${prevEtag || ''}`;
    const existing = inFlightSheetFetches.get(dedupeKey);
    if (existing) return existing;

    // Prefer lossless export?format=csv&gid=... because gviz/tq guesses column types and wipes out
    // text MCQ options (e.g. "x > y", "x ≤ y") inside numeric-majority columns.
    const exportUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
          sheetId
        )}/export?format=csv&gid=${encodeURIComponent(gid)}`
      : '';
    const gvizUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      sheetId
    )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
    const task = (async () => {
    try {
      const headers: Record<string, string> = {
        Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.5',
        'Accept-Encoding': 'gzip, br',
      };
      if (prevEtag) headers['If-None-Match'] = prevEtag;
      let resp = await fetch(exportUrl || gvizUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000),
        headers,
      });
      if (exportUrl && (resp.status === 400 || resp.status === 404)) {
        resp = await fetch(gvizUrl, {
          method: 'GET',
          redirect: 'follow',
          signal: AbortSignal.timeout(12_000),
          headers,
        });
      }
      if (resp.status === 304) {
        return { tabName, ok: true, notModified: true, csv: '', hash: '', etag: prevEtag || '' };
      }
      if (!resp.ok) {
        return {
          tabName,
          ok: false,
          notModified: false,
          csv: '',
          hash: '',
          etag: '',
          error:
            resp.status === 404 || resp.status === 400
              ? `Tab "${tabName}" not found.`
              : `HTTP ${resp.status} reading "${tabName}".`,
        };
      }
      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      const text = await resp.text();
      if (text.length > 4_000_000) {
        return { tabName, ok: false, notModified: false, csv: '', hash: '', etag: '', error: 'Exceeds 4 MB limit.' };
      }
      if (ct.includes('text/html') || /^\s*<!doctype html|^\s*<html/i.test(text)) {
        return {
          tabName,
          ok: false,
          notModified: false,
          csv: '',
          hash: '',
          etag: '',
          error: 'Sheet is private — share as "Anyone with the link → Viewer".',
        };
      }
      const hash = crypto.createHash('sha256').update(text).digest('hex');
      const etag = resp.headers.get('etag') || '';
      return { tabName, ok: true, notModified: false, csv: text, hash, etag };
      } catch (err) {
        return {
          tabName,
          ok: false,
          notModified: false,
          csv: '',
          hash: '',
          etag: '',
          error: err instanceof Error ? err.message : 'Network error.',
        };
      }
    })();

    inFlightSheetFetches.set(dedupeKey, task);
    try {
      return await task;
    } finally {
      inFlightSheetFetches.delete(dedupeKey);
    }
  }

  async function saveSheetConfigToFirestore(idToken: string): Promise<void> {
    const cfgPayload = {
      id: SHEET_CONFIG_DOC_ID,
      nodeType: 'category',
      parentId: 'sv_system_config',
      title: 'Master Google Sheet Config',
      shortCode: 'SHEETCFG',
      description: 'Single Source of Truth Google Sheet configuration.',
      sectionTag: 'SHEET_CONFIG',
      isPublished: false,
      sortOrder: 0,
      mainsPrompts: [
        {
          kind: 'sheet_config_v1',
          sheetUrlOrId: sheetState.config.sheetUrlOrId.slice(0, 400),
          masterDriveFolderUrlOrId: (sheetState.config.masterDriveFolderUrlOrId || '').slice(0, 400),
          controlSheetUrlOrId: (sheetState.config.controlSheetUrlOrId || '').slice(0, 400),
          handbookDocUrlOrId: (sheetState.config.handbookDocUrlOrId || '').slice(0, 400),
          googleModules: sheetState.config.googleModules || {},
          tabs: sheetState.config.tabs.slice(0, 30),
          examSources: (sheetState.config.examSources || []).slice(0, 30),
          studentAccessTab: sheetState.config.studentAccessTab,
          accessPassesTab: sheetState.config.accessPassesTab,
          autoSyncEnabled: sheetState.config.autoSyncEnabled,
          autoSyncIntervalSeconds: sheetState.config.autoSyncIntervalSeconds,
          appsScriptWebhookUrl: sheetState.config.appsScriptWebhookUrl.slice(0, 400),
          reminderDaysBefore: sheetState.config.reminderDaysBefore.slice(0, 8),
          autoEmailEnabled: sheetState.config.autoEmailEnabled,
          emailCheckIntervalHours: sheetState.config.emailCheckIntervalHours,
          lastSyncedAt: sheetState.config.lastSyncedAt || '',
          lastEmailRunAt: sheetState.config.lastEmailRunAt || '',
        },
      ],
    };
    const adminDb = getSafeAdminFirestore();
    if (adminDb) {
      try {
        await adminDb.collection('upscTree').doc(SHEET_CONFIG_DOC_ID).set(
          {
            ...cfgPayload,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        return;
      } catch {
        // fallback to caller token
      }
    }
    const existing = await fetchRawFirestoreDocFieldsAsCaller('upscTree', SHEET_CONFIG_DOC_ID, idToken);
    const encoded = encodeDocumentFields(cfgPayload);
    const transforms: Array<Record<string, string>> = [
      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
    ];
    if (existing?.createdAt) encoded.createdAt = existing.createdAt;
    else transforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
    await commitFirestoreWritesAsCaller(
      [
        {
          update: {
            name: getFirestoreDocResourceName(`upscTree/${SHEET_CONFIG_DOC_ID}`),
            fields: encoded,
          },
          updateTransforms: transforms,
        },
      ],
      idToken
    ).catch(() => {});
  }

  let sheetConfigHydratedFromFirestore = false;
  let sheetConfigHydratePromise: Promise<void> | null = null;
  async function hydrateSheetConfigFromFirestore(idToken: string): Promise<void> {
    const hasLocalSources =
      Boolean(sheetState.config.sheetUrlOrId?.trim()) ||
      (Array.isArray(sheetState.config.examSources) && sheetState.config.examSources.length > 0);
    if (sheetConfigHydratedFromFirestore && hasLocalSources) return;
    if (sheetConfigHydratedFromFirestore && !idToken) return;
    if (sheetConfigHydratePromise) return sheetConfigHydratePromise;

    const task = (async () => {
      try {
        let doc: Record<string, unknown> | null = null;
        const adminDb = getSafeAdminFirestore();
        if (adminDb) {
          try {
            const snap = await adminDb.collection('upscTree').doc(SHEET_CONFIG_DOC_ID).get();
            if (snap.exists) doc = (snap.data() || null) as Record<string, unknown> | null;
          } catch {
            // fallback to caller token
          }
        }
        if (!doc && idToken) {
          doc = await fetchFirestoreDocAsCaller('upscTree', SHEET_CONFIG_DOC_ID, idToken);
        }
        if (!doc) {
          // Do not lock hydration when Firestore could not be read (e.g. empty background token).
          return;
        }
        const prompts = Array.isArray(doc?.mainsPrompts) ? doc.mainsPrompts : [];
        const saved = prompts.find(
          (p): p is Record<string, unknown> =>
            Boolean(p && typeof p === 'object' && (p as Record<string, unknown>).kind === 'sheet_config_v1')
        );
        if (!saved) {
          sheetConfigHydratedFromFirestore = true;
          return;
        }

        let changed = false;
        if (saved.googleModules && typeof saved.googleModules === 'object' && !Array.isArray(saved.googleModules)) {
          const merged: Record<string, string> = { ...(sheetState.config.googleModules || {}) };
          for (const [k, v] of Object.entries(saved.googleModules as Record<string, unknown>)) {
            if (typeof v === 'string' && v.trim() && !merged[k]) {
              merged[k] = v.trim().slice(0, 400);
              changed = true;
            }
          }
          sheetState.config.googleModules = merged;
        }
        if (Array.isArray(saved.examSources) && saved.examSources.length > 0) {
          const existing = Array.isArray(sheetState.config.examSources) ? sheetState.config.examSources : [];
          if (existing.length === 0) {
            sheetState.config.examSources = saved.examSources.slice(0, 30) as ServerExamSheetSource[];
            changed = true;
          } else {
            const mergedSources = [...existing];
            for (const rawSrc of saved.examSources.slice(0, 30)) {
              if (!rawSrc || typeof rawSrc !== 'object') continue;
              const src = rawSrc as ServerExamSheetSource;
              const alreadyPresent = mergedSources.some(
                (e) =>
                  (e.id && src.id && e.id === src.id) ||
                  (e.examNodeId && src.examNodeId && e.examNodeId === src.examNodeId) ||
                  (e.label && src.label && e.label.trim().toLowerCase() === src.label.trim().toLowerCase())
              );
              if (!alreadyPresent) {
                mergedSources.push(src);
                changed = true;
              }
            }
            if (changed) {
              sheetState.config.examSources = mergedSources.slice(0, 30);
            }
          }
        }
        if (typeof saved.sheetUrlOrId === 'string' && saved.sheetUrlOrId.trim() && !sheetState.config.sheetUrlOrId) {
          sheetState.config.sheetUrlOrId = saved.sheetUrlOrId.trim().slice(0, 400);
          changed = true;
        }
        if (typeof saved.masterDriveFolderUrlOrId === 'string' && saved.masterDriveFolderUrlOrId.trim() && !sheetState.config.masterDriveFolderUrlOrId) {
          sheetState.config.masterDriveFolderUrlOrId = saved.masterDriveFolderUrlOrId.trim().slice(0, 400);
          changed = true;
        }
        if (typeof saved.controlSheetUrlOrId === 'string' && saved.controlSheetUrlOrId.trim() && !sheetState.config.controlSheetUrlOrId) {
          sheetState.config.controlSheetUrlOrId = saved.controlSheetUrlOrId.trim().slice(0, 400);
          changed = true;
        }
        if (typeof saved.handbookDocUrlOrId === 'string' && saved.handbookDocUrlOrId.trim() && !sheetState.config.handbookDocUrlOrId) {
          sheetState.config.handbookDocUrlOrId = saved.handbookDocUrlOrId.trim().slice(0, 400);
          changed = true;
        }
        const hasValidSourcesAfterHydrate =
          Boolean(sheetState.config.sheetUrlOrId?.trim()) ||
          (Array.isArray(sheetState.config.examSources) &&
            sheetState.config.examSources.some(
              (s) => s && s.sheetUrlOrId && parseAllowedGoogleSheetTarget(s.sheetUrlOrId)?.mode === 'sheet_id'
            ));
        if (changed) {
          savePersistedSheetState();
        }
        sheetConfigHydratedFromFirestore = hasValidSourcesAfterHydrate;
      } catch {
        sheetConfigHydratedFromFirestore = false;
      } finally {
        sheetConfigHydratePromise = null;
      }
    })();

    sheetConfigHydratePromise = task;
    return task;
  }

  interface ServerExamCatalogRow {
    category: string;
    exam: string;
    subExam: string;
    stage: string;
    division: string;
    testId: string;
    testName: string;
    sheetTabName: string;
    access: 'Open' | 'Locked';
    displayOrder: number;
    status: 'live' | 'coming_soon' | 'hidden' | 'draft';
  }

  function isExamCatalogMatrixServer(matrix: string[][]): boolean {
    if (matrix.length === 0 || !matrix[0]?.length) return false;
    const hdr = matrix[0].map(normSheetHeader);
    const has = (aliases: string[]) => hdr.some((h) => aliases.includes(h));
    const hasQuestionCols = has(['question', 'prompt', 'questiontext', 'stem']) && has(['optiona', 'opta', 'option1']);
    if (hasQuestionCols) return false;
    const catalogHits = [
      has(['category', 'examcategory']),
      has(['subexam', 'subexamname']),
      has(['stage', 'examstage']),
      has(['division', 'testtype']),
      has(['sheettabname', 'sheettab', 'tabname']),
      has(['displayorder', 'sortorder']),
    ].filter(Boolean).length;
    return catalogHits >= 2 || has(['sheettabname', 'sheettab']);
  }

  const UNIVERSAL_STAGE_TOKEN_SERVER =
    '(?:prelims?|pre|mains?|main|tier\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|paper\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|phase\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|cbt\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|stage\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|part\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|session\\s*[-–]?\\s*[1-9]|slot\\s*[-–]?\\s*[1-9]|round\\s*[-–]?\\s*[1-9]|level\\s*[-–]?\\s*[1-9]|module\\s*[-–]?\\s*[1-9]|shift\\s*[-–]?\\s*[1-9]|interview|descriptive|skill\\s*test|typing(?:\\s*test)?|essay|gs(?:\\s*[-–]?\\s*(?:[1-4]|i{1,3}|iv))?|csat|optional)(?:\\s+(?:19|20)\\d{2})?';

  function splitSubExamAndStageServer(rawSub: string, explicitStage: string): { subExam: string; stage: string } {
    const cleanExp = (explicitStage || '').trim();
    const cleanSub = (rawSub || '').trim();
    if (cleanExp) return { subExam: (cleanSub || 'Tests').slice(0, 80), stage: cleanExp.slice(0, 48) };
    const sepRe = new RegExp(`^(.+?)\\s*[-–—:|/]\\s*(${UNIVERSAL_STAGE_TOKEN_SERVER})$`, 'i');
    const sepMatch = cleanSub.match(sepRe);
    if (sepMatch?.[1] && sepMatch?.[2]) {
      return { subExam: sepMatch[1].trim().slice(0, 80), stage: sepMatch[2].trim().slice(0, 48) };
    }
    const parenRe = new RegExp(`^(.+?)\\s*\\(\\s*(${UNIVERSAL_STAGE_TOKEN_SERVER})\\s*\\)\\s*$`, 'i');
    const parenMatch = cleanSub.match(parenRe);
    if (parenMatch?.[1] && parenMatch?.[2]) {
      return { subExam: parenMatch[1].trim().slice(0, 80), stage: parenMatch[2].trim().slice(0, 48) };
    }
    return { subExam: cleanSub.slice(0, 80), stage: '' };
  }

  function parseExamCatalogMatrixServer(matrix: string[][], fallbackExamName: string): {
    entries: ServerExamCatalogRow[];
    warnings: string[];
  } {
    const entries: ServerExamCatalogRow[] = [];
    const warnings: string[] = [];
    if (matrix.length <= 1) return { entries, warnings };
    const hdr = matrix[0].map(normSheetHeader);
    const findIdx = (aliases: string[], exclude: number[] = []) =>
      hdr.findIndex((h, idx) => !exclude.includes(idx) && aliases.includes(h));
    const iCat = findIdx(['category', 'examcategory', 'maincategory', 'track', 'stream']);
    const iExam = findIdx(['exam', 'examname', 'parentexam', 'exambody', 'org'], [iCat]);
    const iSub = findIdx(['subexam', 'subexamname', 'subexamstage', 'post', 'cadre'], [iCat, iExam]);
    const iStage = findIdx(['stage', 'examstage', 'phase', 'round', 'tier'], [iCat, iExam, iSub]);
    const iDiv = findIdx(['division', 'section', 'sectionname', 'testtype', 'type', 'series'], [iCat, iExam, iSub, iStage]);
    const iTid = findIdx(['testid', 'testcode', 'paperid', 'slug', 'id'], [iCat, iExam, iSub, iStage, iDiv]);
    const iTName = findIdx(['testname', 'testtitle', 'title', 'papertitle', 'name'], [iCat, iExam, iSub, iStage, iDiv, iTid]);
    const iTab = findIdx(['sheettabname', 'sheettab', 'tabname', 'tab', 'worksheet', 'sheetname'], [iCat, iExam, iSub, iStage, iDiv, iTid, iTName]);
    const iAccess = findIdx(['access', 'free', 'isfree', 'paid', 'pricing', 'tieraccess'], [iCat, iExam, iSub, iStage, iDiv, iTid, iTName, iTab]);
    const iOrder = findIdx(['displayorder', 'order', 'sortorder', 'rank', 'position', 'seq']);
    const iStatus = findIdx(['status', 'state', 'visibility']);

    const seen = new Set<string>();
    let lastCat = '';
    let lastExam = '';
    let lastSub = '';
    let lastStage = '';
    let lastDiv = '';
    for (let r = 1; r < matrix.length; r += 1) {
      const row = matrix[r] || [];
      const rawCat = iCat >= 0 ? String(row[iCat] ?? '').trim() : '';
      const rawExam = iExam >= 0 ? String(row[iExam] ?? '').trim() : '';
      const rawSub = iSub >= 0 ? String(row[iSub] ?? '').trim() : '';
      const rawStage = iStage >= 0 ? String(row[iStage] ?? '').trim() : '';
      const rawDiv = iDiv >= 0 ? String(row[iDiv] ?? '').trim() : '';
      const rawTid = iTid >= 0 ? String(row[iTid] ?? '').trim() : '';
      const testName = iTName >= 0 ? String(row[iTName] ?? '').trim() : '';
      const sheetTabName = iTab >= 0 ? String(row[iTab] ?? '').trim() : '';
      const accessRaw = iAccess >= 0 ? String(row[iAccess] ?? '').trim().toLowerCase() : '';
      const orderRaw = iOrder >= 0 ? String(row[iOrder] ?? '').trim() : '';
      const statusRaw = iStatus >= 0 ? String(row[iStatus] ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_') : '';

      const testId = rawTid || sheetTabName || testName;
      if (!testId && !rawCat && !rawExam && !rawSub && !sheetTabName) continue;
      if (!testId) continue;

      if (rawCat && rawCat.toLowerCase() !== lastCat.toLowerCase()) { lastExam = ''; lastSub = ''; lastStage = ''; lastDiv = ''; }
      if (rawExam && rawExam.toLowerCase() !== lastExam.toLowerCase()) { lastSub = ''; lastStage = ''; lastDiv = ''; }
      if (rawSub && rawSub.toLowerCase() !== lastSub.toLowerCase()) { lastStage = ''; lastDiv = ''; }
      if (rawStage && rawStage.toLowerCase() !== lastStage.toLowerCase()) { lastDiv = ''; }

      const effCat = rawCat || lastCat || 'General';
      const effExam = rawExam || lastExam || fallbackExamName;
      const effSubRaw = rawSub || (!rawExam ? lastSub : '');
      const effStageRaw = rawStage || (!rawSub && !rawExam ? lastStage : '');
      const effDiv = rawDiv || (!rawSub && !rawExam && !rawStage ? lastDiv : '') || 'General';
      const parsedPair = splitSubExamAndStageServer(effSubRaw, effStageRaw);

      if (rawCat || effCat) lastCat = effCat;
      if (rawExam || effExam) lastExam = effExam;
      if (effSubRaw) lastSub = effSubRaw;
      if (effStageRaw) lastStage = effStageRaw;
      if (effDiv) lastDiv = effDiv;

      const key = testId.toLowerCase();
      if (seen.has(key)) {
        warnings.push(`Exam Catalog duplicate Test ID "${testId}" skipped.`);
        continue;
      }
      seen.add(key);

      const access: 'Open' | 'Locked' = ['locked', 'paid', 'no', 'n', 'false', '0', 'off', 'pro', 'premium'].includes(accessRaw)
        ? 'Locked'
        : 'Open';
      const status: ServerExamCatalogRow['status'] =
        ['hidden', 'hide', 'archived', 'off', 'no'].includes(statusRaw)
          ? 'hidden'
          : ['draft', 'wip', 'pending'].includes(statusRaw)
          ? 'draft'
          : ['planned', 'upcoming', 'coming_soon', 'soon', 'scheduled'].includes(statusRaw)
          ? 'coming_soon'
          : 'live';
      const parsedOrder = Number(orderRaw.replace(/[^0-9]/g, ''));

      entries.push({
        category: effCat.slice(0, 64),
        exam: effExam.slice(0, 80),
        subExam: parsedPair.subExam,
        stage: parsedPair.stage,
        division: effDiv.slice(0, 48),
        testId: testId.slice(0, 80),
        testName: (testName || sheetTabName || testId).slice(0, 120),
        sheetTabName: sheetTabName.slice(0, 100),
        access,
        displayOrder: Number.isFinite(parsedOrder) && parsedOrder > 0 ? Math.floor(parsedOrder) : r,
        status,
      });
    }
    return { entries, warnings };
  }

  function decodeHtmlEntitiesServer(raw: string): string {
    return raw
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  function matrixToCsvServer(rows: string[][]): string {
    const esc = (val: unknown) => {
      const s = String(val ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    return rows.map((r) => r.map(esc).join(',')).join('\n');
  }

  function unescapeHtmlViewSheetNameServer(raw: string): string {
    return raw
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\')
      .trim();
  }

  interface DiscoveredDriveSheet {
    sheetId: string;
    title: string;
    folderId: string;
  }

  function parseEmbeddedFolderViewHtml(html: string): {
    sheets: Array<{ id: string; title: string }>;
    subfolders: Array<{ id: string; title: string }>;
  } {
    const sheets: Array<{ id: string; title: string }> = [];
    const subfolders: Array<{ id: string; title: string }> = [];
    const seenIds = new Set<string>();

    const decodeEntities = (raw: string) =>
      raw
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&#x27;/gi, "'")
        .trim();

    const entryRe =
      /id="entry-([a-zA-Z0-9_-]{16,120})"[\s\S]{0,1600}?href="([^"]+)"[\s\S]{0,1200}?class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/gi;
    let match: RegExpExecArray | null;
    while ((match = entryRe.exec(html)) !== null) {
      const id = match[1];
      const href = match[2] || '';
      const title = decodeEntities(match[3].replace(/<[^>]+>/g, ''));
      if (!id || seenIds.has(id)) continue;
      if (/\/spreadsheets\/d\//i.test(href) || /docs\.google\.com\/spreadsheets/i.test(href)) {
        seenIds.add(id);
        sheets.push({ id, title: sanitizeServerShortText(title || id, 120) || id });
      } else if (/\/drive\/folders\//i.test(href)) {
        seenIds.add(id);
        subfolders.push({ id, title: sanitizeServerShortText(title || id, 120) || id });
      }
    }

    if (sheets.length === 0 && subfolders.length === 0) {
      const sheetLinkRe = /https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{16,120})/gi;
      let sm: RegExpExecArray | null;
      while ((sm = sheetLinkRe.exec(html)) !== null) {
        const id = sm[1];
        if (!seenIds.has(id)) {
          seenIds.add(id);
          sheets.push({ id, title: id });
        }
      }
      const folderLinkRe = /https:\/\/drive\.google\.com\/drive\/folders\/([a-zA-Z0-9_-]{16,120})/gi;
      let fm: RegExpExecArray | null;
      while ((fm = folderLinkRe.exec(html)) !== null) {
        const id = fm[1];
        if (!seenIds.has(id)) {
          seenIds.add(id);
          subfolders.push({ id, title: id });
        }
      }
    }

    return { sheets, subfolders };
  }

  async function listDriveFolderChildrenServer(
    folderId: string,
    workspaceToken?: string
  ): Promise<{
    sheets: Array<{ id: string; title: string }>;
    subfolders: Array<{ id: string; title: string }>;
  }> {
    const safeId = parseAllowedDriveFolderIdServer(folderId);
    if (!safeId) return { sheets: [], subfolders: [] };

    if (workspaceToken) {
      try {
        const q = `'${safeId.replace(/'/g, "\\'")}' in parents and trashed=false and (mimeType='application/vnd.google-apps.spreadsheet' or mimeType='application/vnd.google-apps.folder')`;
        const apiUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`;
        const resp = await fetch(apiUrl, {
          headers: { Authorization: `Bearer ${workspaceToken}` },
          signal: AbortSignal.timeout(8_000),
        });
        if (resp.ok) {
          const json = (await resp.json()) as {
            files?: Array<{ id?: string; name?: string; mimeType?: string }>;
          };
          const sheets: Array<{ id: string; title: string }> = [];
          const subfolders: Array<{ id: string; title: string }> = [];
          for (const f of json.files || []) {
            const fid = String(f.id || '').trim();
            if (!/^[a-zA-Z0-9_-]{16,120}$/.test(fid)) continue;
            const title = sanitizeServerShortText(String(f.name || fid), 120) || fid;
            if (f.mimeType === 'application/vnd.google-apps.spreadsheet') {
              sheets.push({ id: fid, title });
            } else if (f.mimeType === 'application/vnd.google-apps.folder') {
              subfolders.push({ id: fid, title });
            }
          }
          return { sheets, subfolders };
        }
      } catch {
        // Fall through to public embeddedfolderview
      }
    }

    try {
      const resp = await fetch(
        `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(safeId)}#list`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ScoreVaultBot/1.0)' },
          signal: AbortSignal.timeout(8_000),
        }
      );
      if (!resp.ok) return { sheets: [], subfolders: [] };
      const html = await resp.text();
      if (!html || html.length > 2_000_000) return { sheets: [], subfolders: [] };
      return parseEmbeddedFolderViewHtml(html);
    } catch {
      return { sheets: [], subfolders: [] };
    }
  }

  async function discoverSpreadsheetsInDriveFolderServer(
    rootFolderUrlOrId: string,
    workspaceToken?: string
  ): Promise<DiscoveredDriveSheet[]> {
    const rootId = parseAllowedDriveFolderIdServer(rootFolderUrlOrId);
    if (!rootId) return [];

    const maxDepth = 3;
    const maxFolders = 30;
    const maxSheets = 40;
    const visitedFolders = new Set<string>([rootId]);
    const seenSheets = new Set<string>();
    const discovered: DiscoveredDriveSheet[] = [];
    const queue: Array<{ folderId: string; depth: number }> = [{ folderId: rootId, depth: 0 }];

    while (queue.length > 0 && visitedFolders.size <= maxFolders && discovered.length < maxSheets) {
      const current = queue.shift()!;
      const children = await listDriveFolderChildrenServer(current.folderId, workspaceToken);
      for (const s of children.sheets) {
        if (discovered.length >= maxSheets) break;
        if (seenSheets.has(s.id)) continue;
        seenSheets.add(s.id);
        discovered.push({ sheetId: s.id, title: s.title, folderId: current.folderId });
      }
      if (current.depth < maxDepth) {
        for (const sf of children.subfolders) {
          if (visitedFolders.size >= maxFolders) break;
          if (visitedFolders.has(sf.id)) continue;
          visitedFolders.add(sf.id);
          queue.push({ folderId: sf.id, depth: current.depth + 1 });
        }
      }
    }

    return discovered;
  }

  async function fetchWorkbookMetaServer(
    sheetId: string,
    workspaceToken?: string
  ): Promise<{ title: string; tabs: string[]; tabGids: Record<string, string>; error?: string }> {
    if (workspaceToken) {
      try {
        const resp = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=properties.title,sheets.properties(sheetId,title)`,
          {
            headers: { Authorization: `Bearer ${workspaceToken}` },
            signal: AbortSignal.timeout(10_000),
          }
        );
        if (resp.ok) {
          const json = (await resp.json()) as {
            properties?: { title?: string };
            sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
          };
          const tabs: string[] = [];
          const tabGids: Record<string, string> = {};
          for (const s of json.sheets || []) {
            const title = String(s.properties?.title || '').trim();
            if (!title) continue;
            tabs.push(title);
            if (typeof s.properties?.sheetId === 'number' && Number.isFinite(s.properties.sheetId)) {
              tabGids[title.toLowerCase()] = String(s.properties.sheetId);
            }
          }
          return {
            title: String(json.properties?.title || '').trim(),
            tabs,
            tabGids,
          };
        }
        // Only abort immediately on 403; on 401 (expired token) fall through to public htmlview check
        if (resp.status === 403) {
          return {
            title: '',
            tabs: [],
            tabGids: {},
            error: `Google Sheets API HTTP ${resp.status}: permission denied for spreadsheet ${sheetId}.`,
          };
        }
      } catch {
        // Fall through to public HTML metadata check
      }
    }
    try {
      const resp = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/htmlview`, {
        redirect: 'follow',
        signal: AbortSignal.timeout(10_000),
        headers: { Accept: 'text/html' },
      });
      if (resp.status === 403 || resp.status === 401) {
        return {
          title: '',
          tabs: [],
          tabGids: {},
          error: `Google Sheets returned HTTP ${resp.status} for ${sheetId} — share as "Anyone with the link → Viewer" or reconnect Google Workspace.`,
        };
      }
      if (resp.url && resp.url.includes('accounts.google.com')) {
        return {
          title: '',
          tabs: [],
          tabGids: {},
          error: `Spreadsheet ${sheetId} is private (login redirect). Share as "Anyone with the link → Viewer" or reconnect Google Workspace.`,
        };
      }
      const html = await resp.text();
      const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      const rawTitle = titleMatch ? decodeHtmlEntitiesServer(titleMatch[1]) : '';
      const cleanTitle = rawTitle.replace(/\s*[-–—]\s*Google\s+[^-–—]+$/i, '').trim();
      const tabs: string[] = [];
      const tabGids: Record<string, string> = {};
      const tabRe = /items\.push\(\{name:\s*"((?:\\.|[^"\\])*)"[^}]*?gid:\s*"(\d+)"/g;
      let m: RegExpExecArray | null;
      while ((m = tabRe.exec(html)) !== null) {
        const name = unescapeHtmlViewSheetNameServer(m[1]);
        if (!name) continue;
        tabs.push(name);
        tabGids[name.toLowerCase()] = m[2];
      }
      return { title: cleanTitle, tabs, tabGids };
    } catch (err) {
      return {
        title: '',
        tabs: [],
        tabGids: {},
        error: err instanceof Error ? err.message : `Could not read workbook ${sheetId} metadata.`,
      };
    }
  }

  async function fetchSheetTabWithTokenFallback(
    sheetId: string,
    tabName: string,
    prevEtag: string | undefined,
    workspaceToken?: string,
    gid?: string
  ): Promise<{
    tabName: string;
    ok: boolean;
    notModified: boolean;
    csv: string;
    hash: string;
    etag: string;
    error?: string;
  }> {
    if (workspaceToken) {
      try {
        const range = `'${tabName.replace(/'/g, "''")}'!A:Z`;
        const resp = await fetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
          {
            headers: { Authorization: `Bearer ${workspaceToken}` },
            signal: AbortSignal.timeout(15_000),
          }
        );
        if (resp.ok) {
          const json = (await resp.json()) as { values?: string[][] };
          const csv = matrixToCsvServer(Array.isArray(json.values) ? json.values : []);
          const hash = crypto.createHash('sha256').update(csv).digest('hex');
          return { tabName, ok: true, notModified: false, csv, hash, etag: '' };
        }
        if (resp.status === 403) {
          return {
            tabName,
            ok: false,
            notModified: false,
            csv: '',
            hash: '',
            etag: '',
            error: `Google Sheets API HTTP ${resp.status} (permission denied) reading "${tabName}" in ${sheetId}.`,
          };
        }
        if (resp.status === 400 || resp.status === 404) {
          return {
            tabName,
            ok: false,
            notModified: false,
            csv: '',
            hash: '',
            etag: '',
            error: `Tab "${tabName}" not found in spreadsheet ${sheetId}.`,
          };
        }
        // On 401 (expired Workspace token) fall through to lossless public export CSV
      } catch {
        // Fallback to lossless public export CSV read
      }
    }
    return fetchSheetTabCsvWithHash(sheetId, tabName, prevEtag, gid);
  }

  async function runServerAutoSync(options: {
    force?: boolean;
    dryRun?: boolean;
    backgroundOnly?: boolean;
    adminToken?: string;
    workspaceToken?: string;
    sheetUrlOrId?: string;
    tabs?: string[];
    examSources?: ServerExamSheetSource[];
    studentAccessTab?: string;
    accessPassesTab?: string;
  }) {
    let rawUrl = (options.sheetUrlOrId ?? sheetState.config.sheetUrlOrId).trim();
    let masterTarget = rawUrl ? parseAllowedGoogleSheetTarget(rawUrl) : null;
    const isValidExamSyncSource = (s: ServerExamSheetSource | null | undefined): s is ServerExamSheetSource =>
      Boolean(
        s &&
          ((s.sheetUrlOrId && parseAllowedGoogleSheetTarget(s.sheetUrlOrId)?.mode === 'sheet_id') ||
            (s.driveFolderUrlOrId && parseAllowedDriveFolderIdServer(s.driveFolderUrlOrId)))
      );
    const validIncomingSources = Array.isArray(options.examSources)
      ? options.examSources.filter(isValidExamSyncSource)
      : [];
    let examSources = (
      validIncomingSources.length > 0 ? validIncomingSources : sheetState.config.examSources ?? []
    ).filter(isValidExamSyncSource);

    if ((!masterTarget || masterTarget.mode !== 'sheet_id') && examSources.length === 0 && options.adminToken) {
      await hydrateSheetConfigFromFirestore(options.adminToken).catch(() => {});
      rawUrl = (options.sheetUrlOrId ?? sheetState.config.sheetUrlOrId).trim();
      masterTarget = rawUrl ? parseAllowedGoogleSheetTarget(rawUrl) : null;
      examSources = (sheetState.config.examSources ?? []).filter(isValidExamSyncSource);
    }

    // If the admin client forwarded valid examSources and local server state was empty, persist them
    // so subsequent syncs and snapshots stay in sync across container restarts.
    if (
      validIncomingSources.length > 0 &&
      (!Array.isArray(sheetState.config.examSources) || sheetState.config.examSources.length === 0)
    ) {
      sheetState.config.examSources = validIncomingSources.slice(0, 30);
      savePersistedSheetState();
    }

    if ((!masterTarget || masterTarget.mode !== 'sheet_id') && examSources.length === 0) {
      throw new Error('Connect at least one exam Google Sheet URL/ID (or Master Sheet URL/ID) first.');
    }

    const dryRun = Boolean(options.dryRun);
    const force = Boolean(options.force) || dryRun;
    const prevTabHashesSnapshot = { ...sheetState.config.lastTabHashes };
    const prevTabEtagsSnapshot = { ...sheetState.config.lastTabEtags };

    // Respect Pause Auto-Sync timer for non-forced background syncs
    if (!options.force && !dryRun && sheetState.config.autoSyncPausedUntil) {
      const pausedUntilMs = Date.parse(sheetState.config.autoSyncPausedUntil);
      if (Number.isFinite(pausedUntilMs) && pausedUntilMs > Date.now()) {
        return {
          ok: true,
          paused: true,
          pausedUntil: sheetState.config.autoSyncPausedUntil,
          changed: false,
          skippedTabs: [],
          updatedTabs: [],
          generatedButtonsCount: 0,
          savedTests: 0,
          savedRecallSheets: 0,
          removedTests: 0,
          removedRecallSheets: 0,
          studentAccessCount: sheetState.studentAccessRows.length,
          accessPassesCount: sheetState.accessPassRows.length,
          skippedMalformedRows: 0,
          schemaWarnings: [],
          healthWarnings: sheetState.lastHealthWarnings || [],
          defaultsAppliedCount: sheetState.lastDefaultsAppliedCount || 0,
          diagnostics: sheetState.lastDiagnostics || [],
          lastSyncedAt: sheetState.config.lastSyncedAt || '',
          tabSummaries: [],
          note: 'Auto-sync is paused.',
        };
      } else {
        sheetState.config.autoSyncPausedUntil = undefined;
      }
    }

    const contentTabs = Array.from(
      new Set(
        (options.tabs && options.tabs.length > 0 ? options.tabs : sheetState.config.tabs)
          .map((t) => String(t).trim().slice(0, 60))
          .filter(Boolean)
      )
    ).slice(0, 30);
    const studentAccessTab = (options.studentAccessTab || sheetState.config.studentAccessTab || 'Student_Access').trim();
    const accessPassesTab = (options.accessPassesTab || sheetState.config.accessPassesTab || 'Access_Passes').trim();
    interface SyncFetchJob {
      cacheKey: string;
      displayName: string;
      sheetId: string;
      tabName: string;
      gid?: string;
      role: 'content' | 'student_access' | 'access_passes';
      examSourceId?: string;
      examNodeId?: string;
      examLabel?: string;
      catalogEntry?: ServerExamCatalogRow;
      prefetchedRes?: {
        tabName: string;
        ok: boolean;
        notModified: boolean;
        csv: string;
        hash: string;
        etag: string;
        error?: string;
      };
    }
    const jobs: SyncFetchJob[] = [];
    const seenJobTargets = new Set<string>();
    const pushJob = (job: SyncFetchJob) => {
      const targetKey = `${job.role}::${job.sheetId}::${job.tabName.toLowerCase()}`;
      if (seenJobTargets.has(targetKey)) return;
      seenJobTargets.add(targetKey);
      jobs.push(job);
    };

    const diagnosticsBySourceId = new Map<
      string,
      NonNullable<PersistedSheetState['lastDiagnostics']>[number]
    >();
    const nowDiagIso = new Date().toISOString();
    const examCatalogSkipRe = /^(exam[\s_-]*catalog|rules.*flow|flow.*section|syllabus|instructions?|guide|readme|summary|notes?|config|settings?)$/i;

    if (masterTarget && masterTarget.mode === 'sheet_id') {
      for (const tabName of contentTabs) {
        pushJob({
          cacheKey: `master::${tabName}`,
          displayName: tabName,
          sheetId: masterTarget.sheetId,
          tabName,
          role: 'content',
        });
      }
      pushJob({
        cacheKey: `master::${studentAccessTab}`,
        displayName: studentAccessTab,
        sheetId: masterTarget.sheetId,
        tabName: studentAccessTab,
        role: 'student_access',
      });
      pushJob({
        cacheKey: `master::${accessPassesTab}`,
        displayName: accessPassesTab,
        sheetId: masterTarget.sheetId,
        tabName: accessPassesTab,
        role: 'access_passes',
      });
    }

    // Dynamically inspect EVERY connected exam Drive folder (including nested subfolders & replaced Sheets)
    let autoHealedConfig = false;
    for (const src of examSources) {
      const primaryParsed = src.sheetUrlOrId ? parseAllowedGoogleSheetTarget(src.sheetUrlOrId) : null;
      const primarySheetId =
        primaryParsed && primaryParsed.mode === 'sheet_id' ? primaryParsed.sheetId : '';
      const srcLabel = src.label || src.examKey;

      const discoveredInFolder = src.driveFolderUrlOrId
        ? await discoverSpreadsheetsInDriveFolderServer(
            src.driveFolderUrlOrId,
            options.workspaceToken
          )
        : [];

      const candidateSheets: Array<{ sheetId: string; title: string }> = [];
      const seenCandidateIds = new Set<string>();
      const pushCandidate = (sheetId: string, title: string) => {
        if (!sheetId || seenCandidateIds.has(sheetId)) return;
        seenCandidateIds.add(sheetId);
        candidateSheets.push({ sheetId, title: title || srcLabel });
      };

      const primaryStillInFolder =
        primarySheetId && discoveredInFolder.some((d) => d.sheetId === primarySheetId);

      if (discoveredInFolder.length > 0) {
        if (primaryStillInFolder) {
          pushCandidate(
            primarySheetId,
            discoveredInFolder.find((d) => d.sheetId === primarySheetId)?.title || srcLabel
          );
        }
        for (const d of discoveredInFolder) {
          pushCandidate(d.sheetId, d.title);
        }
        // Only keep the old primary Sheet as fallback when it wasn't found in the folder
        if (primarySheetId && !primaryStillInFolder) {
          // Auto-heal permanently so future syncs & UI point straight to the replacement Sheet
          const replacement = discoveredInFolder[0];
          const storedIdx = (sheetState.config.examSources || []).findIndex(
            (x) => x.id === src.id || (x.examNodeId && src.examNodeId && x.examNodeId === src.examNodeId)
          );
          const nextUrl = `https://docs.google.com/spreadsheets/d/${replacement.sheetId}/edit`;
          if (storedIdx >= 0 && sheetState.config.examSources[storedIdx].sheetUrlOrId !== nextUrl) {
            sheetState.config.examSources[storedIdx] = {
              ...sheetState.config.examSources[storedIdx],
              sheetUrlOrId: nextUrl,
            };
            autoHealedConfig = true;
          }
          src.sheetUrlOrId = nextUrl;
        }
      } else if (primarySheetId) {
        pushCandidate(primarySheetId, srcLabel);
      }

      if (candidateSheets.length === 0) {
        diagnosticsBySourceId.set(src.id, {
          examSourceId: src.id,
          label: srcLabel,
          spreadsheetId: '',
          spreadsheetTitle: srcLabel,
          discoveredTabs: [],
          catalogFound: false,
          rowsPerTab: [],
          warnings: [],
          errors: [
            `No Google Sheet found inside "${srcLabel}" Drive folder. Make sure the folder is shared as "Anyone with the link can view" or connect Google Drive.`,
          ],
          syncedAt: nowDiagIso,
        });
        continue;
      }

      const diag: NonNullable<PersistedSheetState['lastDiagnostics']>[number] = {
        examSourceId: src.id,
        label: srcLabel,
        spreadsheetId: candidateSheets[0].sheetId,
        spreadsheetTitle: candidateSheets.length > 1 ? `${srcLabel} (${candidateSheets.length} Sheets)` : candidateSheets[0].title,
        discoveredTabs: [],
        catalogFound: false,
        rowsPerTab: [],
        warnings: [],
        errors: [],
        syncedAt: nowDiagIso,
      };
      diagnosticsBySourceId.set(src.id, diag);

      for (const cand of candidateSheets) {
        const meta = await fetchWorkbookMetaServer(cand.sheetId, options.workspaceToken);
        const sheetDisplayTitle = meta.title || cand.title || srcLabel;
        if (candidateSheets.length === 1 && meta.title) {
          diag.spreadsheetTitle = meta.title;
        }
        for (const tn of meta.tabs) {
          const labelledTab = candidateSheets.length > 1 ? `${sheetDisplayTitle}: ${tn}` : tn;
          if (!diag.discoveredTabs.includes(labelledTab)) diag.discoveredTabs.push(labelledTab);
        }
        if (meta.error) {
          // Only report error if no other Sheet in the folder succeeds
          if (candidateSheets.length === 1) diag.errors.push(meta.error);
          else diag.warnings.push(`Skipped "${sheetDisplayTitle}": ${meta.error}`);
          continue;
        }

        const catalogTabName =
          meta.tabs.find((tn) => /^exam[\s_-]*catalog$/i.test(tn.trim())) ||
          meta.tabs.find((tn) => /^(exam|test)[\s_-]*(catalog|catalogue|directory|index)\b/i.test(tn.trim())) ||
          (meta.tabs.length === 0 ? 'Exam Catalog' : '');

        let catalogEntries: ServerExamCatalogRow[] = [];
        let sheetHasCatalog = false;
        let fallbackFirstTabRes:
          | { tabName: string; ok: boolean; notModified: boolean; csv: string; hash: string; etag: string; error?: string }
          | undefined;

        if (catalogTabName) {
          const catRes = await fetchSheetTabWithTokenFallback(
            cand.sheetId,
            catalogTabName,
            undefined,
            options.workspaceToken,
            meta.tabGids[catalogTabName.toLowerCase()]
          );
          if (!catRes.ok) {
            if (/401|403|permission|private|login/i.test(catRes.error || '')) {
              diag.errors.push(catRes.error || `Permission error reading ${catalogTabName}.`);
            }
          } else {
            const catMatrix = parseCsvMatrix(catRes.csv);
            if (isExamCatalogMatrixServer(catMatrix)) {
              sheetHasCatalog = true;
              diag.catalogFound = true;
              const labelledCat = candidateSheets.length > 1 ? `${sheetDisplayTitle}: ${catalogTabName}` : catalogTabName;
              if (!diag.discoveredTabs.some((x) => x.toLowerCase() === labelledCat.toLowerCase())) {
                diag.discoveredTabs.unshift(labelledCat);
              }
              const parsedCat = parseExamCatalogMatrixServer(catMatrix, srcLabel);
              catalogEntries = parsedCat.entries;
              if (parsedCat.warnings.length > 0) diag.warnings.push(...parsedCat.warnings);
            } else {
              fallbackFirstTabRes = catRes;
            }
          }
        }

        const displayPrefix =
          candidateSheets.length > 1 ? `${srcLabel} · ${sheetDisplayTitle}` : srcLabel;

        if (sheetHasCatalog && catalogEntries.length > 0) {
          const tabSet = new Set<string>(diag.discoveredTabs.map((x) => x.toLowerCase()));
          for (const entry of catalogEntries) {
            if (entry.status === 'hidden') continue;
            const targetTab = entry.sheetTabName.trim();
            if (!targetTab) {
              if (entry.status === 'live') {
                diag.errors.push(`Exam Catalog row "${entry.testId}" (${entry.testName}) is missing Sheet Tab Name.`);
              }
              continue;
            }
            const labelledTab = candidateSheets.length > 1 ? `${sheetDisplayTitle}: ${targetTab}` : targetTab;
            if (!tabSet.has(labelledTab.toLowerCase())) {
              diag.discoveredTabs.push(labelledTab);
              tabSet.add(labelledTab.toLowerCase());
            }
            if (meta.tabs.length > 0) {
              const matchedActual = meta.tabs.find((x) => x.trim().toLowerCase() === targetTab.toLowerCase());
              if (!matchedActual) {
                diag.errors.push(
                  `Tab "${targetTab}" listed in Exam Catalog for "${entry.testName}" was not found in "${sheetDisplayTitle}" (${cand.sheetId}).`
                );
                continue;
              }
              pushJob({
                cacheKey: `exam::${src.id}::${cand.sheetId}::${matchedActual}`,
                displayName: `${displayPrefix} (${matchedActual})`,
                sheetId: cand.sheetId,
                tabName: matchedActual,
                gid: meta.tabGids[matchedActual.toLowerCase()],
                role: 'content',
                examSourceId: src.id,
                examNodeId: src.examNodeId,
                examLabel: srcLabel,
                catalogEntry: entry,
              });
            } else {
              pushJob({
                cacheKey: `exam::${src.id}::${cand.sheetId}::${targetTab}`,
                displayName: `${displayPrefix} (${targetTab})`,
                sheetId: cand.sheetId,
                tabName: targetTab,
                gid: meta.tabGids[targetTab.toLowerCase()],
                role: 'content',
                examSourceId: src.id,
                examNodeId: src.examNodeId,
                examLabel: srcLabel,
                catalogEntry: entry,
              });
            }
          }
        } else if (meta.tabs.length > 0) {
          const dataTabs = meta.tabs.filter((tn) => !examCatalogSkipRe.test(tn.trim()));
          if (dataTabs.length === 0) {
            diag.warnings.push(`No question tabs found in "${sheetDisplayTitle}" (${cand.sheetId}).`);
          }
          for (const tn of dataTabs.slice(0, 60)) {
            pushJob({
              cacheKey: `exam::${src.id}::${cand.sheetId}::${tn}`,
              displayName: `${displayPrefix} (${tn})`,
              sheetId: cand.sheetId,
              tabName: tn,
              gid: meta.tabGids[tn.toLowerCase()],
              role: 'content',
              examSourceId: src.id,
              examNodeId: src.examNodeId,
              examLabel: srcLabel,
            });
          }
        } else if (fallbackFirstTabRes && fallbackFirstTabRes.ok) {
          const fallbackLabel = 'Default Tab';
          if (diag.discoveredTabs.length === 0) diag.discoveredTabs.push(fallbackLabel);
          diag.warnings.push(
            `No "Exam Catalog" tab in "${sheetDisplayTitle}" (${cand.sheetId}) — synced workbook's first tab.`
          );
          pushJob({
            cacheKey: `exam::${src.id}::${cand.sheetId}::default_tab`,
            displayName: `${displayPrefix} (${fallbackLabel})`,
            sheetId: cand.sheetId,
            tabName: fallbackLabel,
            role: 'content',
            examSourceId: src.id,
            examNodeId: src.examNodeId,
            examLabel: srcLabel,
            prefetchedRes: { ...fallbackFirstTabRes, tabName: fallbackLabel },
          });
        } else if (diag.errors.length === 0 && candidateSheets.length === 1) {
          diag.errors.push(
            `No "Exam Catalog" tab or readable tabs found in "${sheetDisplayTitle}" (${cand.sheetId}).`
          );
        }
      }
    }

    if (autoHealedConfig) {
      savePersistedSheetState();
      if (options.adminToken) {
        await saveSheetConfigToFirestore(options.adminToken).catch(() => {});
      }
    }

    // Throttled concurrency pool (max 4 simultaneous tab reads) so 1000+ question workbooks never trip 429 quotas
    const fetched: Array<{
      job: SyncFetchJob;
      res: {
        tabName: string;
        ok: boolean;
        notModified: boolean;
        csv: string;
        hash: string;
        etag: string;
        error?: string;
      };
    }> = new Array(jobs.length);
    const maxConcurrency = Math.min(4, Math.max(1, jobs.length));
    let nextJobIdx = 0;
    const fetchWorker = async () => {
      while (true) {
        const idx = nextJobIdx++;
        if (idx >= jobs.length) break;
        const job = jobs[idx];
        const res =
          job.prefetchedRes ||
          (await fetchSheetTabWithTokenFallback(
            job.sheetId,
            job.tabName,
            force ? undefined : sheetState.config.lastTabEtags[job.cacheKey],
            options.workspaceToken,
            job.gid
          ));
        fetched[idx] = { job, res };
      }
    };
    await Promise.all(Array.from({ length: maxConcurrency }, () => fetchWorker()));

    const skippedTabs: string[] = [];
    const updatedTabs: string[] = [];
    const schemaWarnings: string[] = [];
    let skippedMalformedRows = 0;
    const tabSummaries: Array<{
      tabName: string;
      ok: boolean;
      changed: boolean;
      rows: number;
      skippedRows?: number;
      error?: string;
      warnings?: string[];
    }> = [];

    let accessChanged = false;
    let contentChanged = false;
    const headerLockErrors: PersistedSheetState['lastHeaderLockErrors'] = [];
    const abortedTabs: string[] = [];
    const lockedContentTabKeys = new Set<string>();
    let hasAbortedContentTab = false;

    const validateTabHeaders = (
      role: 'content' | 'student_access' | 'access_passes',
      csvText: string
    ): string[] => {
      const matrix = parseCsvMatrix(csvText);
      if (matrix.length === 0 || !matrix[0]?.length) {
        return ['(empty header row)'];
      }
      const headers = matrix[0].map(normSheetHeader);
      const hasAny = (aliases: string[]) => headers.some((h) => aliases.includes(h));
      const missing: string[] = [];
      if (role === 'student_access') {
        if (!hasAny(['studentemail', 'email', 'useremail', 'mail'])) missing.push('studentEmail');
        if (!hasAny(['expiresat', 'expiry', 'expirydate', 'validuntil', 'enddate'])) missing.push('expiresAt');
        if (!hasAny(['isactive', 'active', 'status', 'enabled'])) missing.push('isActive');
      } else if (role === 'access_passes') {
        if (!hasAny(['code', 'passcode', 'accesscode', 'redeemcode', 'qrcode'])) missing.push('code');
        if (!hasAny(['scope', 'course', 'plan', 'exam', 'access'])) missing.push('scope');
        if (!hasAny(['isactive', 'active', 'enabled', 'status'])) missing.push('isActive');
        if (!hasAny(['maxuses', 'limit', 'usagelimit', 'max'])) missing.push('maxUses');
        if (!hasAny(['expiresat', 'expiry', 'expirydate', 'validuntil'])) missing.push('expiresAt');
      } else {
        if (!hasAny(['testname', 'testtitle', 'papertitle', 'title', 'setname'])) missing.push('Test Name');
        if (!hasAny(['section', 'tab', 'series', 'testseries', 'sectionname'])) missing.push('Section');
        if (!hasAny(['prompt', 'question', 'questiontext', 'stem', 'front'])) missing.push('Question');
        if (!hasAny(['optiona', 'opta', 'a', 'choicea', 'option1', 'opt1'])) missing.push('Option A');
        if (!hasAny(['optionb', 'optb', 'b', 'choiceb', 'option2', 'opt2'])) missing.push('Option B');
        if (!hasAny(['optionc', 'optc', 'c', 'choicec', 'option3', 'opt3'])) missing.push('Option C');
        if (!hasAny(['optiond', 'optd', 'd', 'choiced', 'option4', 'opt4'])) missing.push('Option D');
        if (!hasAny(['correctindex', 'correctanswer', 'correctoption', 'answer', 'ans', 'correct', 'rightanswer', 'answerkey', 'key'])) {
          missing.push('Answer');
        }
      }
      return missing;
    };

    for (const { job, res } of fetched) {
      const diag = job.examSourceId ? diagnosticsBySourceId.get(job.examSourceId) : undefined;
      if (!res.ok) {
        if (job.role === 'content') hasAbortedContentTab = true;
        abortedTabs.push(job.displayName);
        const errMsg = res.error || `Expected tab "${job.tabName}" is missing or unreadable. Live data preserved.`;
        if (diag) {
          diag.errors.push(errMsg);
          diag.rowsPerTab.push({ tabName: job.tabName, rows: 0, ok: false, error: errMsg });
        }
        headerLockErrors.push({
          tabName: job.displayName,
          missingHeaders: [],
          reason: errMsg,
        });
        void recordServerMonitorEvent({
          severity: /401|403|permission/i.test(errMsg) ? 'CRITICAL' : 'WARNING',
          category: 'Sheet',
          source: 'sheet_fetch',
          errorCode: /401|403|permission/i.test(errMsg) ? 'SHEET_PERMISSION_403' : 'SHEET_TAB_FETCH_FAIL',
          summary: `${diag ? `${diag.spreadsheetTitle} (${diag.spreadsheetId}): ` : ''}${errMsg}`,
          affected: { tabName: job.displayName, exam: job.examLabel },
          role: 'System',
        });
        tabSummaries.push({
          tabName: job.displayName,
          ok: false,
          changed: false,
          rows: 0,
          error: errMsg,
        });
        continue;
      }
      if (res.notModified) {
        skippedTabs.push(job.displayName);
        tabSummaries.push({ tabName: job.displayName, ok: true, changed: false, rows: 0 });
        continue;
      }
      // Detect when Google gviz silently returned Exam Catalog instead of a missing/renamed tab
      const rawMatrix = parseCsvMatrix(res.csv);
      if (job.role === 'content' && job.catalogEntry && isExamCatalogMatrixServer(rawMatrix)) {
        hasAbortedContentTab = true;
        lockedContentTabKeys.add(job.cacheKey);
        abortedTabs.push(job.displayName);
        const missingMsg = `Tab "${job.tabName}" not found in "${diag?.spreadsheetTitle || job.sheetId}" (${job.sheetId}) — Google Sheets returned Exam Catalog instead.`;
        if (diag) {
          diag.errors.push(missingMsg);
          diag.rowsPerTab.push({ tabName: job.tabName, rows: 0, ok: false, error: missingMsg });
        }
        headerLockErrors.push({ tabName: job.displayName, missingHeaders: [], reason: missingMsg });
        schemaWarnings.push(missingMsg);
        void recordServerMonitorEvent({
          severity: 'WARNING',
          category: 'Sheet',
          source: 'sheet_sync',
          errorCode: 'SHEET_TAB_NOT_FOUND',
          summary: missingMsg,
          affected: { tabName: job.displayName, exam: job.examLabel },
          role: 'System',
        });
        tabSummaries.push({
          tabName: job.displayName,
          ok: false,
          changed: false,
          rows: 0,
          error: missingMsg,
          warnings: [missingMsg],
        });
        continue;
      }
      // STRICT HEADER LOCK: abort & skip tab if any required column header is renamed/missing
      const missingHeaders = validateTabHeaders(job.role, res.csv);
      if (missingHeaders.length > 0) {
        if (job.role === 'content') {
          hasAbortedContentTab = true;
          lockedContentTabKeys.add(job.cacheKey);
        }
        abortedTabs.push(job.displayName);
        const msg =
          job.role === 'content'
            ? `Header lock aborted "${job.displayName}": missing/renamed ${missingHeaders.join(', ')}. Live tests preserved.`
            : `Tab "${job.displayName}" missing or mismatched headers (${missingHeaders.join(', ')}). Existing access rows preserved.`;
        if (diag) {
          diag.errors.push(msg);
          diag.rowsPerTab.push({ tabName: job.tabName, rows: 0, ok: false, error: msg });
        }
        headerLockErrors.push({
          tabName: job.displayName,
          missingHeaders,
          reason: msg,
        });
        schemaWarnings.push(msg);
        void recordServerMonitorEvent({
          severity: 'WARNING',
          category: 'Sheet',
          source: 'sheet_sync',
          errorCode: 'SHEET_HEADER_MISMATCH',
          summary: `${diag ? `${diag.spreadsheetTitle} (${diag.spreadsheetId}): ` : ''}${msg}`,
          affected: { tabName: job.displayName, exam: job.examLabel },
          role: 'System',
        });
        tabSummaries.push({
          tabName: job.displayName,
          ok: false,
          changed: false,
          rows: 0,
          error: msg,
          warnings: [msg],
        });
        continue;
      }

      const prevHash = sheetState.config.lastTabHashes[job.cacheKey];
      const changed =
        force ||
        !prevHash ||
        prevHash !== res.hash ||
        (job.role === 'content' && (sheetState.syncedTestIds || []).length === 0);
      const rows = Math.max(0, rawMatrix.length - 1);
      if (diag) {
        diag.rowsPerTab.push({ tabName: job.tabName, rows, ok: true });
      }
      tabSummaries.push({ tabName: job.displayName, ok: true, changed, rows });
      if (!changed) {
        skippedTabs.push(job.displayName);
        continue;
      }
      updatedTabs.push(job.displayName);
      if (!dryRun) {
        sheetState.config.lastTabHashes[job.cacheKey] = res.hash;
        if (res.etag) sheetState.config.lastTabEtags[job.cacheKey] = res.etag;
      }

      if (job.role === 'student_access') {
        if (!dryRun) sheetState.studentAccessRows = parseStudentAccessCsv(res.csv);
        accessChanged = true;
      } else if (job.role === 'access_passes') {
        if (!dryRun) sheetState.accessPassRows = parseAccessPassesCsv(res.csv);
        accessChanged = true;
      } else {
        contentChanged = true;
      }
    }

    let generatedButtonsCount = 0;
    let savedTests = 0;
    let savedRecallSheets = 0;
    let removedTests = 0;
    let removedRecallSheets = 0;
    let defaultsAppliedCount = 0;
    let diffSummary: PersistedSheetState['lastDiffSummary'] | undefined;
    const healthWarnings: PersistedSheetState['lastHealthWarnings'] = [];
    let note: string | undefined;

    if (
      contentChanged &&
      (options.adminToken || dryRun || Boolean(options.backgroundOnly && getSafeAdminFirestore()))
    ) {
      const contentResults = fetched.filter(
        ({ job, res }) =>
          job.role === 'content' &&
          res.ok &&
          !res.notModified &&
          res.csv.trim() &&
          !lockedContentTabKeys.has(job.cacheKey)
      );

      // Build hierarchy nodes, Page 2 hub buttons (strictly from `category`), tests, and recall sheets
      const hubButtonsMap = new Map<
        string,
        { id: string; title: string; subtitle: string; targetType: string; treeMode: string; rootNodeId: string; sortOrder: number }
      >();
      const nodesMap = new Map<string, Record<string, unknown>>();
      const recallNodesMap = new Map<string, Record<string, unknown>>();
      const testsMap = new Map<string, Record<string, unknown> & { questions: Array<Record<string, unknown>> }>();
      const recallSheetsMap = new Map<
        string,
        {
          id: string;
          examId: string;
          examTitle: string;
          nodeId: string;
          nodePathLabel: string;
          subject: string;
          title: string;
          isFree: boolean;
          isPublished: boolean;
          cards: Array<Record<string, string>>;
          notesSummary: string[];
        }
      >();

      const clampNodeTitle = (raw: string, fallback: string): string => {
        const t = sanitizeServerShortText(raw, 140) || fallback;
        return t.length >= 2 ? t.slice(0, 140) : `${t} Exam`.slice(0, 140);
      };

      const ensureNode = (
        parentId: string,
        nodeType: 'exam' | 'sub_exam' | 'category',
        titleRaw: string,
        catType?: 'full' | 'sectional' | 'pyp'
      ): string => {
        const cleanTitle = clampNodeTitle(titleRaw, 'General');
        const prefix = nodeType === 'exam' ? 'dom' : nodeType === 'sub_exam' ? 'sub' : 'sec';
        const id = makeServerDetId(prefix, `${parentId}__${cleanTitle}`);
        if (!nodesMap.has(id)) {
          nodesMap.set(id, {
            id,
            nodeType,
            parentId,
            title: cleanTitle,
            shortCode: cleanTitle.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'EX',
            description: `${cleanTitle} — synced from Google Sheets.`.slice(0, 400),
            ...(nodeType === 'category' ? { categoryType: catType || 'full' } : {}),
            ...(nodeType !== 'category'
              ? {
                  defaultMarking: {
                    positive: cleanTitle.toLowerCase().includes('upsc') ? 2 : 1,
                    negative: cleanTitle.toLowerCase().includes('upsc') ? 0.66 : 0.25,
                  },
                }
              : {}),
            isPublished: true,
            sortOrder: Math.min(10000, nodesMap.size + 1),
          });
        }
        return id;
      };

      const ensureRecallNode = (
        parentId: string,
        nodeType: 'exam' | 'sub_exam' | 'category',
        titleRaw: string
      ): string => {
        const cleanTitle = clampNodeTitle(titleRaw, 'General');
        const prefix = nodeType === 'exam' ? 'ar_ex' : nodeType === 'category' ? 'ar_sec' : 'ar_sub';
        const id = makeServerDetId(prefix, `${parentId}__${cleanTitle}`);
        if (!recallNodesMap.has(id)) {
          recallNodesMap.set(id, {
            id,
            nodeType,
            parentId,
            title: cleanTitle,
            shortCode: cleanTitle.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) || 'AR',
            description: `${cleanTitle} recall flashcards and study sheets.`.slice(0, 400),
            sectionTag: 'ACTIVE_RECALL_NODE',
            isPublished: true,
            sortOrder: Math.min(10000, recallNodesMap.size + 1),
            mainsPrompts: [{ kind: 'active_recall_node_v1', arNodePublished: true }],
          });
        }
        return id;
      };

      for (const { job, res: tabRes } of contentResults) {
        const matrix = parseCsvMatrix(tabRes.csv);
        if (matrix.length <= 1) continue;
        const headers = matrix[0].map(normSheetHeader);
        const col = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));
        const iCat = col(['category', 'track', 'vertical', 'stream']);
        const iDom = col(['domain', 'group', 'board', 'maincategory', 'mainexam']);
        const iBody = col(['body', 'organization', 'organisation', 'agency', 'org']);
        const iExam = col(['exam', 'examname', 'subexam', 'targetexam', 'post']);
        const iSec = col(['section', 'tab', 'series', 'testseries', 'sectionname']);
        const iSecOrder = col(['sectionorder', 'secorder']);
        const iSecDur = col(['sectiondurationmins', 'sectionduration', 'secdurationmins']);
        const iSecLock = col(['sectionlockoneway', 'onelock', 'strictsectionlock', 'sectionlock']);
        const iTid = col(['testid', 'testcode', 'paperid', 'setid', 'slug', 'uniqueid']);
        const iTitle = col(['testtitle', 'testname', 'papertitle', 'title', 'setname']);
        const iQOrder = col(['questionorder', 'qorder', 'qno', 'orderindex', 'questionno', 'srno', 'sno', 'qnumber', 'questionnumber']);
        const iPassageId = col(['passageid', 'setid', 'diid', 'groupid']);
        const iFree = col(['isfree', 'free', 'access', 'tier', 'type', 'paid', 'freetier', 'accesslevel']);
        const iVis = col(['isvisible', 'visible', 'show', 'published', 'ispublished']);
        const iUnlock = col(['unlockdate', 'releasedate', 'availablefrom', 'golivedate']);
        const iDur = col(['durationmins', 'durationminutes', 'duration', 'minutes']);
        const iPos = col(['positivemarks', 'markspercorrect', 'marks', 'plusmarks']);
        const iNeg = col(['negativemarks', 'negmarks', 'penalty', 'minusmarks']);
        const iDiff = col(['difficulty', 'level']);
        const iBadge = col(['badgetext', 'badge', 'label', 'ribbon']);
        const iTopic = col(['topic', 'subject', 'chapter']);
        const iPrompt = col(['prompt', 'question', 'questiontext', 'stem', 'front']);
        const iPromptAlt = col(['promptaltlang', 'promptalt', 'prompthi', 'questionalt', 'stemhi']);
        const iTable = col(['tabledata', 'table', 'ditable', 'passagetable']);
        const iImg = col(['imageurl', 'image', 'diagramurl', 'charturl', 'imgurl']);
        const iA = col(['optiona', 'opta', 'a', 'choicea', 'option1', 'opt1']);
        const iB = col(['optionb', 'optb', 'b', 'choiceb', 'option2', 'opt2']);
        const iC = col(['optionc', 'optc', 'c', 'choicec', 'option3', 'opt3']);
        const iD = col(['optiond', 'optd', 'd', 'choiced', 'option4', 'opt4']);
        const iAAlt = col(['optionaalt', 'optaalt', 'optionahi', 'aalt']);
        const iBAlt = col(['optionbalt', 'optbalt', 'optionbhi', 'balt']);
        const iCAlt = col(['optioncalt', 'optcalt', 'optionchi', 'calt']);
        const iDAlt = col(['optiondalt', 'optdalt', 'optiondhi', 'dalt']);
        const iCorrect = col(['correctindex', 'correctanswer', 'correctoption', 'answer', 'ans', 'correct', 'rightanswer', 'answerkey', 'key']);
        const iExp = col(['explanation', 'solution', 'rationale', 'back']);
        const iTip = col(['shortcuttip', 'shortcut', 'tip', 'trick', 'hint']);

        // Schema header validation (never crashes live tests)
        const tabWarnings: string[] = [];
        if (iPrompt === -1) {
          tabWarnings.push(`${job.displayName}: missing "prompt" column`);
          healthWarnings.push({
            severity: 'error',
            kind: 'missing_column',
            tabName: job.displayName,
            rowNumber: 1,
            message: 'Missing "prompt" column header.',
          });
        }
        if (iA === -1 || iB === -1 || iC === -1 || iD === -1) {
          tabWarnings.push(`${job.displayName}: missing one or more optionA–optionD columns`);
          healthWarnings.push({
            severity: 'error',
            kind: 'missing_column',
            tabName: job.displayName,
            rowNumber: 1,
            message: 'Missing one or more optionA–optionD column headers.',
          });
        }
        if (iCorrect === -1) {
          tabWarnings.push(`${job.displayName}: missing "correctIndex" column`);
          healthWarnings.push({
            severity: 'error',
            kind: 'missing_column',
            tabName: job.displayName,
            rowNumber: 1,
            message: 'Missing "correctIndex" column header.',
          });
        }
        if (tabWarnings.length > 0) {
          schemaWarnings.push(...tabWarnings);
          const sum = tabSummaries.find((s) => s.tabName === job.displayName);
          if (sum) sum.warnings = tabWarnings;
        }
        let tabSkipped = 0;
        let tabShifted1 = 0;
        let tabShifted1FirstRow = 0;
        let tabShifted2 = 0;
        let tabShifted2FirstRow = 0;
        const tabOptMatched: Array<{ row: number; ans: string; letter: string }> = [];
        const passageRowStats = new Map<string, { count: number; hasRef: boolean; firstRow: number; testId: string }>();
        const isHttpUrl = (v: unknown) => /^https?:\/\//i.test(String(v ?? '').trim());
        const canCheckShift1 =
          iImg >= 0 && iA >= 0 && iImg === iA - 1 && iB === iA + 1 && iC === iA + 2 && iD === iA + 3 && iCorrect === iA + 4;
        const canCheckShift2 =
          canCheckShift1 && iTable >= 0 && iTable === iA - 2;

        for (let rIdx = 1; rIdx < matrix.length; rIdx++) {
          const r = matrix[rIdx];
          const prompt = iPrompt >= 0 ? sanitizeServerShortText(r[iPrompt], 1950) : '';
          if (!prompt) {
            tabSkipped++;
            skippedMalformedRows++;
            continue;
          }

          const rawCategory =
            (iCat >= 0 ? sanitizeServerShortText(r[iCat], 60) : '') ||
            (job.tabName.toLowerCase().includes('recall') ? 'Active Recall' : 'Test Series');
          const catLower = rawCategory.toLowerCase();
          const isRecall = catLower.includes('recall');
          const isDefaultTestSeries = catLower === 'test series' || catLower === 'tests' || catLower === 'mock tests';
          const isDefaultRecall = catLower === 'active recall' || catLower === 'recall';

          const btnKey = makeServerSlug(rawCategory, 36);
          const btnId = isDefaultTestSeries
            ? 'hub_btn_test_series'
            : isDefaultRecall
            ? 'hub_btn_active_recall'
            : `hub_btn_${btnKey}`;
          const btnRootId = isDefaultTestSeries
            ? 'upsc_board'
            : isDefaultRecall
            ? 'active_recall_root'
            : `custom_root_${btnId}`;

          if (!hubButtonsMap.has(btnId)) {
            hubButtonsMap.set(btnId, {
              id: btnId,
              title: rawCategory,
              subtitle: isRecall
                ? 'Interactive flashcards & recall drills'
                : 'Structured mock tests & sectionals',
              targetType: isDefaultTestSeries
                ? 'test_series'
                : isDefaultRecall
                ? 'active_recall'
                : 'custom_tree',
              treeMode: isRecall ? 'active_recall' : 'test_series',
              rootNodeId: btnRootId,
              sortOrder: isDefaultTestSeries ? 1 : isDefaultRecall ? 2 : hubButtonsMap.size + 3,
            });
          }

          const domain =
            (iDom >= 0 ? sanitizeServerShortText(r[iDom], 100) : '') ||
            job.displayName.replace(/\s*[-–|].*$/, '').trim() ||
            job.tabName.replace(/_/g, ' ');
          const body = iBody >= 0 ? sanitizeServerShortText(r[iBody], 100) : '';
          const exam = iExam >= 0 ? sanitizeServerShortText(r[iExam], 100) : '';
          const section =
            (iSec >= 0 ? sanitizeServerShortText(r[iSec], 100) : '') ||
            (isRecall ? 'Recall Sheets' : 'Full Mock Tests');
          const sectionOrder = Math.max(1, Math.floor(Number(iSecOrder >= 0 ? r[iSecOrder] : 1) || 1));
          const sectionDurationMins = Math.max(
            0,
            Math.min(240, Math.floor(Number(iSecDur >= 0 ? r[iSecDur] : 0) || 0))
          );
          const sectionLockOneWay = iSecLock >= 0 ? parseBoolYesNo(r[iSecLock], false) : false;
          const questionOrder = Math.max(
            1,
            Math.floor(Number(iQOrder >= 0 ? r[iQOrder] : rIdx) || rIdx)
          );
          const passageId = iPassageId >= 0 ? sanitizeServerShortText(r[iPassageId], 80) : '';
          const rawTestId = iTid >= 0 ? sanitizeServerShortText(r[iTid], 90) : '';
          const testTitle =
            (iTitle >= 0 ? sanitizeServerShortText(r[iTitle], 120) : '') ||
            `${domain} ${section}`.slice(0, 120);
          const isFreeRaw = iFree >= 0 ? String(r[iFree] ?? '').trim() : '';
          const isFree = isFreeRaw ? parseBoolYesNo(isFreeRaw, true) : true;
          const isVisRaw = iVis >= 0 ? String(r[iVis] ?? '').trim() : '';
          if (iVis >= 0 && !isVisRaw) defaultsAppliedCount++;
          const isVisible = isVisRaw ? parseBoolYesNo(isVisRaw, true) : true;
          const unlockCellRaw = iUnlock >= 0 ? String(r[iUnlock] ?? '').trim() : '';
          const unlockParsed = unlockCellRaw ? parseDateToEndOfDayMs(unlockCellRaw) : { iso: '', ms: 0 };
          const unlockRaw = unlockParsed.iso;
          if (unlockCellRaw && (!unlockParsed.ms || !Number.isFinite(unlockParsed.ms))) {
            healthWarnings.push({
              severity: 'warning',
              kind: 'invalid_unlock_date',
              tabName: job.displayName,
              rowNumber: rIdx + 1,
              testId: rawTestId || undefined,
              message: `Invalid unlockDate "${unlockCellRaw.slice(0, 30)}" — use YYYY-MM-DD.`,
            });
          }
          const topic = (iTopic >= 0 ? sanitizeServerShortText(r[iTopic], 80) : '') || section;
          const promptAltLang = iPromptAlt >= 0 ? sanitizeServerShortText(r[iPromptAlt], 1950) : '';
          let tableData = iTable >= 0 ? String(r[iTable] || '').trim().slice(0, 8000) : '';
          if (tableData && !/[a-zA-Z0-9]/.test(tableData)) {
            tableData = '';
          }
          const isValidTableData = (raw: string): boolean => {
            if (!raw) return true;
            if (raw.startsWith('{')) {
              try {
                const parsedTbl = JSON.parse(raw) as { headers?: unknown; rows?: unknown };
                return Array.isArray(parsedTbl.headers) && Array.isArray(parsedTbl.rows);
              } catch {
                return false;
              }
            }
            if (raw.includes('|')) {
              return raw.split(/\r?\n/).some((line) => line.includes('|'));
            }
            return false;
          };
          let imageUrl = iImg >= 0 ? normalizeDriveImageUrlServer(r[iImg]) : '';
          let optA = iA >= 0 ? sanitizeServerShortText(r[iA], 480) : '';
          let optB = iB >= 0 ? sanitizeServerShortText(r[iB], 480) : '';
          let optC = iC >= 0 ? sanitizeServerShortText(r[iC], 480) : '';
          let optD = iD >= 0 ? sanitizeServerShortText(r[iD], 480) : '';
          const optAAlt = iAAlt >= 0 ? sanitizeServerShortText(r[iAAlt], 480) : '';
          const optBAlt = iBAlt >= 0 ? sanitizeServerShortText(r[iBAlt], 480) : '';
          const optCAlt = iCAlt >= 0 ? sanitizeServerShortText(r[iCAlt], 480) : '';
          const optDAlt = iDAlt >= 0 ? sanitizeServerShortText(r[iDAlt], 480) : '';
          let ansRaw = iCorrect >= 0 ? String(r[iCorrect] || '').trim().toUpperCase() : '';
          const ansMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, '0': 0, '1': 1, '2': 2, '3': 3 };
          let correctIndex = ansRaw in ansMap ? ansMap[ansRaw] : -1;
          let explanation = iExp >= 0 ? sanitizeServerShortText(r[iExp], 1950) : '';
          let shortcutTip = iTip >= 0 ? sanitizeServerShortText(r[iTip], 500) : '';

          // Recover strictly verified shifted rows where blank Table/Image cells were dropped in Sheets
          // (Also catch rare shift-left-2 rows where shifted Tip/Solution happens to equal "A"/"B" while Option D is prose)
          if (!isRecall) {
            const dAnsCand = iD >= 0 ? String(r[iD] || '').trim().toUpperCase() : '';
            const cAnsCand = iC >= 0 ? String(r[iC] || '').trim().toUpperCase() : '';
            const imgRawStr = iImg >= 0 ? String(r[iImg] || '').trim() : '';
            const looksLikeShift2EvenWithLetterAns =
              correctIndex >= 0 &&
              canCheckShift2 &&
              Boolean(tableData) &&
              !isValidTableData(tableData) &&
              Boolean(imgRawStr) &&
              !isHttpUrl(imgRawStr) &&
              Boolean(optA) &&
              Boolean(optB) &&
              cAnsCand in ansMap &&
              optD.length > 25;
            if (
              correctIndex < 0 &&
              canCheckShift1 &&
              !isHttpUrl(imgRawStr) &&
              Boolean(imgRawStr) &&
              optA &&
              optB &&
              optC &&
              dAnsCand in ansMap
            ) {
              optA = sanitizeServerShortText(r[iImg], 480);
              optB = sanitizeServerShortText(r[iA], 480);
              optC = sanitizeServerShortText(r[iB], 480);
              optD = sanitizeServerShortText(r[iC], 480);
              ansRaw = dAnsCand;
              correctIndex = ansMap[dAnsCand];
              explanation = sanitizeServerShortText(r[iCorrect], 1950);
              shortcutTip = iExp >= 0 ? sanitizeServerShortText(r[iExp], 500) : '';
              imageUrl = '';
              tabShifted1++;
              if (!tabShifted1FirstRow) tabShifted1FirstRow = rIdx + 1;
            } else if (
              (correctIndex < 0 || looksLikeShift2EvenWithLetterAns) &&
              canCheckShift2 &&
              tableData &&
              !isValidTableData(tableData) &&
              !isHttpUrl(imgRawStr) &&
              Boolean(imgRawStr) &&
              optA &&
              optB &&
              cAnsCand in ansMap
            ) {
              optA = sanitizeServerShortText(r[iTable], 480);
              optB = sanitizeServerShortText(r[iImg], 480);
              optC = sanitizeServerShortText(r[iA], 480);
              optD = sanitizeServerShortText(r[iB], 480);
              ansRaw = cAnsCand;
              correctIndex = ansMap[cAnsCand];
              explanation = sanitizeServerShortText(r[iD], 1950);
              shortcutTip = sanitizeServerShortText(r[iCorrect], 500);
              tableData = '';
              imageUrl = '';
              tabShifted2++;
              if (!tabShifted2FirstRow) tabShifted2FirstRow = rIdx + 1;
            } else if (correctIndex < 0 && ansRaw && ansRaw.length <= 20 && optA && optB && optC && optD) {
              // e.g. Answer cell holds option value "E" while Option D is literally "E"
              const optsUpper = [optA, optB, optC, optD].map((o) => o.trim().toUpperCase());
              const matched = optsUpper
                .map((o, idx) => (o === ansRaw ? idx : -1))
                .filter((idx) => idx >= 0);
              if (matched.length === 1) {
                correctIndex = matched[0];
                const letter = ['A', 'B', 'C', 'D'][correctIndex];
                tabOptMatched.push({ row: rIdx + 1, ans: ansRaw, letter });
              }
            }
          }

          if (tableData && !isValidTableData(tableData)) {
            healthWarnings.push({
              severity: 'error',
              kind: 'broken_table_data',
              tabName: job.displayName,
              rowNumber: rIdx + 1,
              testId: rawTestId || undefined,
              message: 'Broken tableData — use JSON {"headers":[...],"rows":[...]} or pipe-delimited rows.',
            });
          }
          if (passageId) {
            const pKey = `${rawTestId || testTitle}::${passageId}`;
            const prevP = passageRowStats.get(pKey);
            const hasRef = Boolean(tableData || imageUrl);
            if (!prevP) {
              passageRowStats.set(pKey, { count: 1, hasRef, firstRow: rIdx + 1, testId: rawTestId || testTitle });
            } else {
              prevP.count += 1;
              if (hasRef) prevP.hasRef = true;
            }
          }

          if (isRecall) {
            const rootExamId = ensureRecallNode(btnRootId, 'exam', domain);
            let cur = rootExamId;
            const pathParts = [rawCategory, domain];
            if (body) {
              cur = ensureRecallNode(cur, 'sub_exam', body);
              pathParts.push(body);
            }
            if (exam && exam.toLowerCase() !== body.toLowerCase()) {
              cur = ensureRecallNode(cur, 'sub_exam', exam);
              pathParts.push(exam);
            }
            const folderId = ensureRecallNode(cur, 'category', section);
            pathParts.push(section, testTitle);
            const arId = rawTestId
              ? makeServerDetId('ar_sh', rawTestId)
              : makeServerDetId('ar_sh', `${domain}_${body}_${exam}_${section}_${testTitle}`);
            let group = recallSheetsMap.get(arId);
            if (!group) {
              group = {
                id: arId,
                examId: rootExamId,
                examTitle: domain,
                nodeId: folderId,
                nodePathLabel: pathParts.join(' > '),
                subject: topic,
                title: testTitle,
                isFree,
                isPublished: isVisible,
                cards: [],
                notesSummary: [],
              };
              recallSheetsMap.set(arId, group);
            } else {
              if (!isFree) group.isFree = false;
              if (!isVisible) group.isPublished = false;
            }
            const opts = [optA, optB, optC, optD];
            const backText =
              correctIndex >= 0 && opts[correctIndex]
                ? `${['A', 'B', 'C', 'D'][correctIndex]}) ${opts[correctIndex]}${explanation ? ` — ${explanation}` : ''}`
                : explanation || 'Review key concept.';
            group.cards.push({
              id: `fc_${group.cards.length + 1}`,
              front: prompt.slice(0, 420),
              back: backText.slice(0, 720),
              ...(shortcutTip ? { hint: shortcutTip.slice(0, 260) } : {}),
              tag: topic.slice(0, 32),
            });
            if (group.notesSummary.length < 4) {
              group.notesSummary.push((shortcutTip ? `${topic}: ${shortcutTip}` : `${topic}: ${prompt}`).slice(0, 140));
            }
          } else {
            if (!optA || !optB || !optC || !optD || correctIndex < 0) {
              tabSkipped++;
              skippedMalformedRows++;
              if (correctIndex < 0) {
                healthWarnings.push({
                  severity: 'error',
                  kind: 'missing_correct_index',
                  tabName: job.displayName,
                  rowNumber: rIdx + 1,
                  testId: rawTestId || undefined,
                  message: `Missing/invalid correctIndex "${ansRaw || 'blank'}" — use A/B/C/D or 0–3.`,
                });
              }
              if (tabWarnings.length < 5) {
                const msg = `${job.displayName} row ${rIdx + 1}: skipped (missing options or invalid correctIndex "${ansRaw}")`;
                tabWarnings.push(msg);
                schemaWarnings.push(msg);
              }
              continue;
            }
            const catEntry = job.catalogEntry;
            const useExamNodeParent = Boolean(job.examNodeId);
            const effSectionLabel = catEntry?.division || section;
            let secId: string;
            if (useExamNodeParent && job.examNodeId) {
              secId = ensureNode(job.examNodeId, 'category', effSectionLabel, effSectionLabel.toLowerCase().includes('pyq') ? 'pyp' : effSectionLabel.toLowerCase().includes('section') ? 'sectional' : 'full');
            } else {
              const domId = ensureNode(btnRootId, 'exam', domain);
              let cur = domId;
              if (body) cur = ensureNode(cur, 'sub_exam', body);
              if (exam && exam.toLowerCase() !== body.toLowerCase()) cur = ensureNode(cur, 'sub_exam', exam);
              const secType: 'full' | 'sectional' | 'pyp' = effSectionLabel.toLowerCase().includes('pyq')
                ? 'pyp'
                : effSectionLabel.toLowerCase().includes('section') || effSectionLabel.toLowerCase().includes('drill')
                ? 'sectional'
                : 'full';
              secId = ensureNode(cur, 'category', effSectionLabel, secType);
            }
            const safeTestSlug = (catEntry?.testId || rawTestId || testTitle)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_+|_+$/g, '')
              .slice(0, 64);
            const tid =
              useExamNodeParent && job.examNodeId && safeTestSlug
                ? `tst_${job.examNodeId.slice(0, 20)}_${safeTestSlug}`.slice(0, 100)
                : rawTestId
                ? makeServerDetId('test', rawTestId)
                : makeServerDetId('test', `${domain}_${body}_${exam}_${section}_${testTitle}`);
            const effIsFree = catEntry ? catEntry.access === 'Open' : isFree;
            const effIsPublished = catEntry ? catEntry.status !== 'hidden' && isVisible : isVisible;
            let grp = testsMap.get(tid);
            if (!grp) {
              const durRaw = iDur >= 0 ? String(r[iDur] ?? '').trim() : '';
              const posRaw = iPos >= 0 ? String(r[iPos] ?? '').trim() : '';
              const negRaw = iNeg >= 0 ? String(r[iNeg] ?? '').trim() : '';
              if (iDur >= 0 && !durRaw) defaultsAppliedCount++;
              if (iPos >= 0 && !posRaw) defaultsAppliedCount++;
              if (iNeg >= 0 && !negRaw) defaultsAppliedCount++;
              const durationMinutes = Math.max(1, Math.min(360, Math.round(Number(durRaw || 60) || 60)));
              const marksPerCorrect = Math.max(0.25, Math.min(20, Number(posRaw || 1) || 1));
              const negativeMarks = Math.max(
                0,
                Math.min(10, negRaw !== '' && Number.isFinite(Number(negRaw)) ? Number(negRaw) : 0.25)
              );
              const diffRaw = iDiff >= 0 ? String(r[iDiff] || '').trim().toLowerCase() : '';
              const difficulty =
                diffRaw === 'easy'
                  ? 'Easy'
                  : diffRaw === 'hard'
                  ? 'Hard'
                  : diffRaw === 'medium' || diffRaw === 'moderate'
                  ? 'Medium'
                  : '';
              const badgeText = iBadge >= 0 ? sanitizeServerShortText(r[iBadge], 32) : '';
              grp = {
                id: tid,
                parentId: secId,
                title: catEntry?.testName || testTitle,
                sectionTag: effSectionLabel,
                durationMinutes,
                marksPerCorrect,
                negativeMarks,
                isFree: effIsFree,
                isPublished: effIsPublished,
                unlockDate: unlockRaw,
                difficulty,
                badgeText,
                sectionLockOneWay,
                sortOrder: catEntry?.displayOrder ?? testsMap.size + 1,
                ...(catEntry
                  ? {
                      catalogCategory: catEntry.category,
                      catalogExam: catEntry.exam,
                      catalogSubExam: catEntry.subExam,
                      catalogStage: catEntry.stage,
                      catalogDivision: catEntry.division,
                      catalogAccess: catEntry.access,
                      catalogDisplayOrder: catEntry.displayOrder,
                      catalogStatus: catEntry.status,
                    }
                  : {}),
                questions: [],
              };
              testsMap.set(tid, grp);
            } else {
              if (!effIsFree) grp.isFree = false;
              if (!effIsPublished) grp.isPublished = false;
              if (!grp.unlockDate && unlockRaw) grp.unlockDate = unlockRaw;
              if (sectionLockOneWay) grp.sectionLockOneWay = true;
            }
            const hasAlt = Boolean(promptAltLang || optAAlt || optBAlt || optCAlt || optDAlt);
            const optionsAlt: [string, string, string, string] | undefined = hasAlt
              ? [optAAlt || optA, optBAlt || optB, optCAlt || optC, optDAlt || optD]
              : undefined;
            grp.questions.push({
              id: `q_${grp.questions.length + 1}`,
              topic,
              questionType: 'single_mcq',
              sectionName: section,
              sectionOrder,
              ...(sectionDurationMins > 0 ? { sectionDurationMins } : {}),
              ...(sectionLockOneWay ? { sectionLockOneWay: true } : {}),
              questionOrder,
              ...(passageId ? { passageId } : {}),
              prompt,
              ...(promptAltLang ? { promptAltLang } : {}),
              ...(tableData ? { tableData } : {}),
              ...(imageUrl ? { imageUrl } : {}),
              options: [optA, optB, optC, optD],
              ...(optionsAlt ? { optionsAlt } : {}),
              ...(hasAlt
                ? {
                    translations: {
                      hi: {
                        stem: promptAltLang || prompt,
                        options: optionsAlt || [optA, optB, optC, optD],
                      },
                    },
                  }
                : {}),
              correctIndex,
              explanation: explanation || `Correct answer is Option ${['A', 'B', 'C', 'D'][correctIndex]}.`,
              ...(shortcutTip ? { shortcutTip } : {}),
              ...(() => {
                const qDiffRaw = iDiff >= 0 ? String(r[iDiff] || '').trim().toLowerCase() : '';
                if (qDiffRaw === 'easy') return { difficulty: 'easy' as const };
                if (qDiffRaw === 'hard') return { difficulty: 'hard' as const };
                if (qDiffRaw === 'medium' || qDiffRaw === 'moderate') return { difficulty: 'moderate' as const };
                return {};
              })(),
            });
          }
        }
        for (const [pKey, stats] of passageRowStats.entries()) {
          if (stats.count === 1 && !stats.hasRef) {
            healthWarnings.push({
              severity: 'warning',
              kind: 'broken_passage_id',
              tabName: job.displayName,
              rowNumber: stats.firstRow,
              testId: stats.testId,
              message: `passageId "${pKey.split('::')[1] || ''}" appears only once with no tableData or imageUrl.`,
            });
          }
        }
        if (tabShifted1 > 0) {
          healthWarnings.push({
            severity: 'warning',
            kind: 'auto_aligned_columns',
            tabName: job.displayName,
            rowNumber: tabShifted1FirstRow || 1,
            message: `Auto-fixed ${tabShifted1} row(s) shifted left 1 column (blank Image cell missing). Fix in Sheet when convenient.`,
          });
        }
        if (tabShifted2 > 0) {
          healthWarnings.push({
            severity: 'warning',
            kind: 'auto_aligned_columns',
            tabName: job.displayName,
            rowNumber: tabShifted2FirstRow || 1,
            message: `Auto-fixed ${tabShifted2} row(s) shifted left 2 columns (blank Table & Image cells missing). Fix in Sheet when convenient.`,
          });
        }
        for (const m of tabOptMatched.slice(0, 5)) {
          healthWarnings.push({
            severity: 'warning',
            kind: 'answer_matched_option',
            tabName: job.displayName,
            rowNumber: m.row,
            message: `Auto-matched Answer "${m.ans}" to Option ${m.letter}. Update Answer cell to ${m.letter} in Sheet.`,
          });
        }
        if (tabSkipped > 0) {
          const sum = tabSummaries.find((s) => s.tabName === job.displayName);
          if (sum) sum.skippedRows = tabSkipped;
        }
      }

      // Deterministic sort: Section -> Q No ascending + Passage ID table/image propagation
      for (const grp of testsMap.values()) {
        grp.questions.sort((a, b) => {
          const sa = String(a.sectionName || '');
          const sb = String(b.sectionName || '');
          const secCmp = sa.localeCompare(sb);
          if (secCmp !== 0) return secCmp;
          return (Number(a.questionOrder) || 0) - (Number(b.questionOrder) || 0);
        });
        const pRef = new Map<string, { tableData?: string; imageUrl?: string }>();
        for (const q of grp.questions) {
          const pid = String(q.passageId || '').trim();
          if (!pid) continue;
          const prev = pRef.get(pid) || {};
          if (q.tableData && !prev.tableData) prev.tableData = String(q.tableData);
          if (q.imageUrl && !prev.imageUrl) prev.imageUrl = String(q.imageUrl);
          pRef.set(pid, prev);
        }
        for (let qi = 0; qi < grp.questions.length; qi += 1) {
          const q = grp.questions[qi];
          q.id = `q_${qi + 1}`;
          const pid = String(q.passageId || '').trim();
          if (pid) {
            const ref = pRef.get(pid);
            if (ref?.tableData && !q.tableData) q.tableData = ref.tableData;
            if (ref?.imageUrl && !q.imageUrl) q.imageUrl = ref.imageUrl;
          }
        }
      }

      // Prepare writes for Firestore `upscTree` (preserving existing collections & rules)
      const upsertDocs: Array<{ docId: string; data: Record<string, unknown> }> = [];
      const newButtonIds: string[] = [];
      for (const btn of hubButtonsMap.values()) {
        newButtonIds.push(btn.id);
        upsertDocs.push({
          docId: btn.id,
          data: {
            id: btn.id,
            nodeType: 'category',
            parentId: 'hub_buttons_root',
            title: btn.title,
            shortCode: btn.title.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 16) || 'HUB',
            description: btn.subtitle,
            sectionTag: 'HUB_BUTTON',
            isPublished: true,
            sortOrder: btn.sortOrder,
            mainsPrompts: [
              {
                kind: 'hub_button_v1',
                targetType: btn.targetType,
                iconKey: btn.treeMode === 'active_recall' ? 'brain' : 'target',
                badgeText: '',
                treeMode: btn.treeMode,
                rootNodeId: btn.rootNodeId,
                btnPublished: true,
                source: 'google_sheet',
              },
            ],
          },
        });
        if (btn.targetType === 'custom_tree') {
          upsertDocs.push({
            docId: btn.rootNodeId,
            data: {
              id: btn.rootNodeId,
              nodeType: 'board',
              parentId: '',
              title: btn.title,
              shortCode: btn.title.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 12) || 'TRK',
              description: btn.subtitle,
              isPublished: true,
              sortOrder: btn.sortOrder,
            },
          });
        }
      }
      generatedButtonsCount = newButtonIds.length;

      for (const n of nodesMap.values()) {
        upsertDocs.push({ docId: String(n.id), data: n });
      }
      for (const rn of recallNodesMap.values()) {
        upsertDocs.push({ docId: String(rn.id), data: rn });
      }

      const newTestIds: string[] = [];
      for (const grp of testsMap.values()) {
        newTestIds.push(String(grp.id));
        const sortedQs = [...grp.questions].sort((a, b) => {
          const sa = Number(a.sectionOrder || 1);
          const sb = Number(b.sectionOrder || 1);
          if (sa !== sb) return sa - sb;
          return Number(a.questionOrder || 1) - Number(b.questionOrder || 1);
        });
        if (sortedQs.length > 195) {
          healthWarnings.push({
            severity: 'warning',
            kind: 'question_cap',
            tabName: String(grp.sectionTag || grp.title || 'Sheet'),
            rowNumber: 1,
            testId: String(grp.id),
            message: `Test "${grp.title}" has ${sortedQs.length} questions; only the first 195 were synced (Firestore doc limit is 200). Split into multiple Test IDs to include all questions.`,
          });
        }
        const qs = sortedQs.slice(0, 195).map((q, idx) => ({ ...q, id: `q_${idx + 1}` }));
        const isOneWayLocked = Boolean(grp.sectionLockOneWay);
        const marksPer = Number(grp.marksPerCorrect || 1);
        const safeTestTitle = clampNodeTitle(String(grp.title || grp.id), 'Mock Test');
        const safeSectionTag = sanitizeServerShortText(String(grp.sectionTag || 'Full Length'), 80) || 'Full Length';
        const safeParentId = String(grp.parentId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
        const safeDocId = String(grp.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
        const safeSortOrder = Math.max(0, Math.min(10000, Math.round(Number(grp.sortOrder) || 0)));
        const meta: Record<string, string | number> = { kind: 'test_meta_v1', syncedFromSheet: 'true' };
        if (grp.unlockDate) meta.unlockDate = String(grp.unlockDate);
        if (grp.difficulty) meta.difficulty = String(grp.difficulty);
        if (grp.badgeText) meta.badgeText = String(grp.badgeText);
        if (isOneWayLocked) meta.sectionLockOneWay = 'true';
        if (grp.catalogCategory) meta.catalogCategory = String(grp.catalogCategory);
        if (grp.catalogExam) meta.catalogExam = String(grp.catalogExam);
        if (grp.catalogSubExam) meta.catalogSubExam = String(grp.catalogSubExam);
        if (grp.catalogStage) meta.catalogStage = String(grp.catalogStage);
        if (grp.catalogDivision) meta.catalogDivision = String(grp.catalogDivision);
        if (grp.catalogAccess) meta.catalogAccess = String(grp.catalogAccess);
        if (typeof grp.catalogDisplayOrder === 'number') meta.catalogDisplayOrder = grp.catalogDisplayOrder;
        if (grp.catalogStatus) meta.catalogStatus = String(grp.catalogStatus);
        // NOTE: Do NOT write top-level allowSectionSwitching / sectionLockOneWay / sectionalTimers
        // because firestore.rules isValidUpscTreeNode hasOnly(...) rejects them.
        // Those settings are preserved in mainsPrompts[0].sectionLockOneWay and on each question.
        upsertDocs.push({
          docId: safeDocId,
          data: {
            id: safeDocId,
            nodeType: 'test',
            parentId: safeParentId,
            title: safeTestTitle,
            description: `${safeTestTitle} (${qs.length} questions).`.slice(0, 400),
            sectionTag: safeSectionTag,
            testStage: 'prelims_mcq',
            durationMinutes: Math.max(1, Math.min(360, Math.round(Number(grp.durationMinutes) || 60))),
            totalMarks: Math.min(10000, Number((qs.length * marksPer).toFixed(2))),
            marksPerCorrect: Math.max(0.25, Math.min(20, marksPer)),
            negativeMarks: Math.max(0, Math.min(10, Number(grp.negativeMarks) || 0)),
            isFree: Boolean(grp.isFree),
            isPublished: Boolean(grp.isPublished),
            sortOrder: safeSortOrder,
            questions: qs,
            mainsPrompts: [meta],
          },
        });
      }
      savedTests = newTestIds.length;

      const newRecallIds: string[] = [];
      for (const rs of recallSheetsMap.values()) {
        newRecallIds.push(rs.id);
        let cards = [...rs.cards];
        let payloadJson = JSON.stringify({ cards, deckTitle: rs.title });
        while (payloadJson.length > 23500 && cards.length > 1) {
          cards = cards.slice(0, Math.floor(cards.length * 0.85));
          payloadJson = JSON.stringify({ cards, deckTitle: rs.title });
        }
        upsertDocs.push({
          docId: rs.id,
          data: {
            id: rs.id,
            nodeType: 'category',
            parentId: 'active_recall_vault',
            title: rs.title,
            shortCode: rs.examId.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 16) || 'AR',
            description: `Active Recall sheet (${cards.length} cards).`,
            sectionTag: 'ACTIVE_RECALL',
            durationMinutes: Math.max(2, Math.min(45, Math.ceil(cards.length / 2))),
            isFree: rs.isFree,
            isPublished: true,
            sortOrder: newRecallIds.length,
            mainsPrompts: [
              {
                kind: 'active_recall_v1',
                examId: rs.examId,
                examTitle: rs.examTitle,
                nodeId: rs.nodeId,
                nodePathLabel: rs.nodePathLabel,
                subject: rs.subject,
                notesSummary: rs.notesSummary,
                gameType: 'flashcards',
                difficulty: 'moderate',
                arPublished: rs.isPublished,
                arIsFree: rs.isFree,
                createdByBot: false,
                botPrompt: '',
                payloadJson,
                syncedFromSheet: 'true',
              },
            ],
          },
        });
      }
      savedRecallSheets = newRecallIds.length;

      // Compute dry-run diff (+added / ~edited / -removed) using test content fingerprints
      const nextFingerprints: Record<string, string> = {};
      const nextTestTitleMap = new Map<string, string>();
      const newTestDocs: Array<{ docId: string; data: Record<string, unknown> }> = [];
      for (const d of upsertDocs) {
        if (d.data.nodeType === 'test') {
          const fp = crypto
            .createHash('sha256')
            .update(JSON.stringify(d.data))
            .digest('hex')
            .slice(0, 16);
          nextFingerprints[d.docId] = fp;
          nextTestTitleMap.set(d.docId, String(d.data.title || d.docId));
          newTestDocs.push({ docId: d.docId, data: d.data });
        }
      }

      const prevFingerprints = sheetState.lastTestFingerprints || {};
      const prevTestIdsSet = new Set(sheetState.syncedTestIds || []);
      const newTestSet = new Set(newTestIds);
      const newRecallSet = new Set(newRecallIds);

      const addedTitles: string[] = [];
      const editedTitles: string[] = [];
      for (const id of newTestIds) {
        const title = nextTestTitleMap.get(id) || id;
        if (!prevTestIdsSet.has(id) && !(id in prevFingerprints)) {
          addedTitles.push(title);
        } else if (prevFingerprints[id] && prevFingerprints[id] !== nextFingerprints[id]) {
          editedTitles.push(title);
        }
      }
      // Never archive/remove tests when any content tab failed Header/Tab Lock!
      const staleTestIds = hasAbortedContentTab
        ? []
        : sheetState.syncedTestIds.filter((id) => !newTestSet.has(id));
      const staleRecallIds = hasAbortedContentTab
        ? []
        : sheetState.syncedRecallIds.filter((id) => !newRecallSet.has(id));
      const removedTitles = staleTestIds.map((id) => {
        const arch = sheetState.archivedTests.find((a) => a.id === id);
        return arch?.title || id;
      });
      removedTests = staleTestIds.length;
      removedRecallSheets = staleRecallIds.length;

      diffSummary = {
        added: addedTitles.length,
        edited: editedTitles.length,
        removed: staleTestIds.length,
        addedTitles: addedTitles.slice(0, 12),
        editedTitles: editedTitles.slice(0, 12),
        removedTitles: removedTitles.slice(0, 12),
        computedAt: new Date().toISOString(),
      };

      // Dry-run returns preview immediately without touching Firestore or persisted sync hashes
      if (dryRun) {
        return {
          ok: true,
          dryRun: true,
          changed: addedTitles.length > 0 || editedTitles.length > 0 || staleTestIds.length > 0 || accessChanged,
          diff: diffSummary,
          skippedTabs,
          updatedTabs,
          generatedButtonsCount,
          savedTests,
          savedRecallSheets,
          removedTests,
          removedRecallSheets,
          studentAccessCount: sheetState.studentAccessRows.length,
          accessPassesCount: sheetState.accessPassRows.length,
          skippedMalformedRows,
          defaultsAppliedCount,
          healthWarnings: healthWarnings.slice(0, 80),
          headerLockErrors,
          abortedTabs,
          schemaWarnings: schemaWarnings.slice(0, 20),
          lastSyncedAt: sheetState.config.lastSyncedAt || '',
          tabSummaries,
          note: hasAbortedContentTab
            ? `Header lock skipped ${abortedTabs.length} tab(s); live tests protected.`
            : `Dry-run preview: +${diffSummary.added} added, ~${diffSummary.edited} edited, -${diffSummary.removed} to archive.`,
        };
      }

      // Save rolling rollback snapshot (bounded by count & byte weight for 1000+ Q syncs)
      if (newTestDocs.length > 0 && options.adminToken) {
        const prevSnapshotTests =
          sheetState.syncSnapshots[0]?.testsData || newTestDocs;
        const snapId = `snap_${Date.now()}`;
        const snapSummary = `+${diffSummary.added} / ~${diffSummary.edited} / -${diffSummary.removed} (${newTestDocs.length} tests)`;
        const snapDocs: typeof newTestDocs = [];
        let snapBytes = 0;
        for (const docItem of newTestDocs.slice(0, 60)) {
          const itemBytes = Buffer.byteLength(JSON.stringify(docItem), 'utf8');
          if (snapDocs.length > 0 && snapBytes + itemBytes > 3_200_000) break;
          snapDocs.push(docItem);
          snapBytes += itemBytes;
        }
        sheetState.syncSnapshots = [
          {
            id: snapId,
            createdAt: new Date().toISOString(),
            summary: snapSummary,
            testCount: prevSnapshotTests.length,
            recallCount: savedRecallSheets,
            testsData: snapDocs,
            archivedTestIds: sheetState.archivedTests.map((a) => a.id).slice(0, 200),
          },
          ...(sheetState.syncSnapshots || []),
        ].slice(0, snapBytes > 1_200_000 ? 2 : 3);
      }

      // SOFT-ARCHIVE removed tests (never hard-delete tests from UI/sync!)
      const nowArchiveIso = new Date().toISOString();
      const archivedDocsMap = new Map(sheetState.archivedTests.map((a) => [a.id, a]));
      for (const id of newTestIds) {
        // Test is back in the Sheet: un-archive unless manually archived
        const existingArch = archivedDocsMap.get(id);
        if (existingArch && existingArch.reason === 'removed_from_sheet') {
          archivedDocsMap.delete(id);
        }
      }
      for (const staleId of staleTestIds) {
        const prevSnapMatch = sheetState.syncSnapshots
          .flatMap((s) => s.testsData)
          .find((t) => t.docId === staleId);
        archivedDocsMap.set(staleId, {
          id: staleId,
          title: String(prevSnapMatch?.data?.title || archivedDocsMap.get(staleId)?.title || staleId),
          sectionTag: String(prevSnapMatch?.data?.sectionTag || archivedDocsMap.get(staleId)?.sectionTag || 'Archived'),
          parentId: String(prevSnapMatch?.data?.parentId || archivedDocsMap.get(staleId)?.parentId || ''),
          archivedAt: nowArchiveIso,
          reason: 'removed_from_sheet',
          data: prevSnapMatch?.data,
        });
      }
      sheetState.archivedTests = Array.from(archivedDocsMap.values()).slice(0, 200);

      // Keep manually archived tests unpublished even if still present in Sheet
      const manuallyArchivedSet = new Set(
        sheetState.archivedTests.filter((a) => a.reason === 'manual').map((a) => a.id)
      );
      for (const d of upsertDocs) {
        if (d.data.nodeType === 'test' && manuallyArchivedSet.has(d.docId)) {
          d.data.isPublished = false;
        }
      }

      const staleArchiveWrites = staleTestIds.map((delId) => ({
        docId: delId,
        patch: { isPublished: false },
      }));

      const adminDb = getSafeAdminFirestore();
      let wroteViaAdmin = false;
      if (adminDb && (upsertDocs.length > 0 || staleArchiveWrites.length > 0 || staleRecallIds.length > 0)) {
        try {
          // Chunk Admin SDK writes so 1000+ question syncs never exceed Firestore 500-op / 10 MiB batch caps
          const allOps: Array<{ docId: string; payload: Record<string, unknown> }> = [
            ...upsertDocs.map((d) => ({
              docId: d.docId,
              payload: {
                ...d.data,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
              },
            })),
            ...staleArchiveWrites.map((arch) => ({
              docId: arch.docId,
              payload: {
                ...arch.patch,
                updatedAt: FieldValue.serverTimestamp(),
              },
            })),
            ...staleRecallIds.map((recallId) => ({
              docId: recallId,
              payload: {
                isPublished: false,
                updatedAt: FieldValue.serverTimestamp(),
              },
            })),
          ];
          const ADMIN_CHUNK_SIZE = 15;
          for (let i = 0; i < allOps.length; i += ADMIN_CHUNK_SIZE) {
            const batch = adminDb.batch();
            for (const op of allOps.slice(i, i + ADMIN_CHUNK_SIZE)) {
              batch.set(adminDb.collection('upscTree').doc(op.docId), op.payload, { merge: true });
            }
            await batch.commit();
          }
          wroteViaAdmin = true;
        } catch (adminErr) {
          const adminErrMsg =
            adminErr instanceof Error ? adminErr.message : String(adminErr || 'Admin SDK write failed');
          note = options.adminToken
            ? `Admin SDK unavailable (${adminErrMsg.slice(0, 120)}); saved via verified admin caller token.`
            : adminErrMsg.slice(0, 180);
        }
      }

      if (options.backgroundOnly && !wroteViaAdmin && (upsertDocs.length > 0 || staleArchiveWrites.length > 0 || staleRecallIds.length > 0)) {
        // Restore hashes/etags so no Sheet edit is skipped until Admin SDK write succeeds
        sheetState.config.lastTabHashes = prevTabHashesSnapshot;
        sheetState.config.lastTabEtags = prevTabEtagsSnapshot;
        return {
          ok: false,
          backgroundSkipped: true,
          reason: 'admin_sdk_unavailable',
          dryRun: false,
          changed: false,
          diff: diffSummary || sheetState.lastDiffSummary,
          skippedTabs,
          updatedTabs: [],
          generatedButtonsCount: 0,
          savedTests: 0,
          savedRecallSheets: 0,
          removedTests: 0,
          removedRecallSheets: 0,
          studentAccessCount: sheetState.studentAccessRows.length,
          accessPassesCount: sheetState.accessPassRows.length,
          skippedMalformedRows,
          defaultsAppliedCount,
          healthWarnings: sheetState.lastHealthWarnings,
          headerLockErrors,
          abortedTabs,
          schemaWarnings: schemaWarnings.slice(0, 20),
          lastSyncedAt: sheetState.config.lastSyncedAt || '',
        };
      }

      let firestoreCommitError = '';
      if (!wroteViaAdmin && options.adminToken && (upsertDocs.length > 0 || staleArchiveWrites.length > 0 || staleRecallIds.length > 0)) {
        // Ensure every referenced exam root node exists in Firestore so synced categories/tests are never orphaned
        const referencedExams = new Map<string, string>();
        for (const { job } of contentResults) {
          const eid = String(job.examNodeId || '').trim();
          if (eid && /^[a-zA-Z0-9_-]{1,128}$/.test(eid) && !referencedExams.has(eid)) {
            referencedExams.set(eid, clampNodeTitle(job.examLabel || eid, 'Exam'));
          }
        }
        const sanitizedUpserts = upsertDocs.filter((d) =>
          /^[a-zA-Z0-9_-]{1,128}$/.test(d.docId)
        );
        const invalidIdCount = upsertDocs.length - sanitizedUpserts.length;
        if (invalidIdCount > 0) {
          schemaWarnings.push(`Skipped ${invalidIdCount} item(s) with invalid Firestore IDs.`);
        }

        // Single :batchGet call for all exam roots + docs (replaces 60+ individual GET requests)
        const { fieldsMap: existingFieldsMap, dailyQuotaError } =
          await batchGetRawFirestoreDocFieldsAsCaller(
            'upscTree',
            [
              ...Array.from(referencedExams.keys()),
              ...sanitizedUpserts.map((d) => d.docId),
            ],
            options.adminToken
          );
        if (dailyQuotaError) {
          firestoreCommitError = dailyQuotaError;
        }

        if (!firestoreCommitError) {
        for (const [eid, eTitle] of referencedExams.entries()) {
          if (sanitizedUpserts.some((d) => d.docId === eid)) continue;
          if (!existingFieldsMap.has(eid)) {
            sanitizedUpserts.unshift({
              docId: eid,
              data: {
                id: eid,
                nodeType: 'exam',
                parentId: 'upsc_board',
                title: eTitle,
                shortCode: eTitle.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 12) || 'EXAM',
                description: `${eTitle} — synced from Google Sheets.`.slice(0, 400),
                defaultMarking: { positive: 1, negative: 0.25 },
                isPublished: true,
                sortOrder: 1,
              },
            });
          }
        }

        // Skip re-writing tests that already exist in Firestore with the exact same content fingerprint
        const docsToWrite = sanitizedUpserts.filter((d) => {
          if (d.data.nodeType !== 'test') return true;
          const alreadyInDb = existingFieldsMap.has(d.docId);
          const sameFp =
            prevFingerprints[d.docId] &&
            prevFingerprints[d.docId] === nextFingerprints[d.docId];
          return !(alreadyInDb && sameFp);
        });

        // Pack writes by real JSON byte budget (<= 2.2 MiB & <= 20 docs per commit)
        // Reduces 60 single-doc commits down to ~2–3 smooth sequential commits.
        const MAX_BATCH_OPS = 20;
        const MAX_BATCH_BYTES = 2_200_000;
        const batches: Array<typeof docsToWrite> = [];
        let currentBatch: typeof docsToWrite = [];
        let currentBytes = 0;
        for (const item of docsToWrite) {
          const itemBytes = Buffer.byteLength(JSON.stringify(item.data), 'utf8') + 512;
          if (
            currentBatch.length > 0 &&
            (currentBatch.length >= MAX_BATCH_OPS || currentBytes + itemBytes > MAX_BATCH_BYTES)
          ) {
            batches.push(currentBatch);
            currentBatch = [];
            currentBytes = 0;
          }
          currentBatch.push(item);
          currentBytes += itemBytes;
        }
        if (currentBatch.length > 0) batches.push(currentBatch);

        // Commit sequentially with gentle pacing so Firestore burst/quota limits (429) are never tripped
        for (let bIdx = 0; bIdx < batches.length; bIdx += 1) {
          if (bIdx > 0) {
            await new Promise((r) => setTimeout(r, 400));
          }
          const chunk = batches[bIdx];
          const restWrites = chunk.map((d) => {
            const existingFields = existingFieldsMap.get(d.docId) || null;
            const payloadObj: Record<string, unknown> = { ...d.data };
            delete payloadObj.allowSectionSwitching;
            delete payloadObj.sectionLockOneWay;
            delete payloadObj.sectionalTimers;
            if (typeof payloadObj.title === 'string') {
              const t = payloadObj.title.trim();
              payloadObj.title = t.length >= 2 ? t.slice(0, 140) : `${t || 'Exam'} Test`.slice(0, 140);
            }
            if (typeof payloadObj.description === 'string') {
              payloadObj.description = payloadObj.description.slice(0, 400);
            }
            if (typeof payloadObj.shortCode === 'string') {
              payloadObj.shortCode = payloadObj.shortCode.slice(0, 24);
            }
            if (typeof payloadObj.sectionTag === 'string') {
              payloadObj.sectionTag = payloadObj.sectionTag.slice(0, 80);
            }
            if (typeof payloadObj.sortOrder === 'number') {
              payloadObj.sortOrder = Math.max(0, Math.min(10000, Math.round(payloadObj.sortOrder)));
            }
            if (existingFields?.nodeType?.stringValue) {
              payloadObj.nodeType = existingFields.nodeType.stringValue;
            }
            const encodedFields = encodeDocumentFields(payloadObj);
            const fieldTransforms: Array<Record<string, string>> = [
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ];
            if (existingFields?.createdAt) {
              encodedFields.createdAt = existingFields.createdAt;
            } else {
              fieldTransforms.push({ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' });
            }
            return {
              update: {
                name: getFirestoreDocResourceName(`upscTree/${d.docId}`),
                fields: encodedFields,
              },
              updateTransforms: fieldTransforms,
            };
          });
          const commitRes = await commitFirestoreWritesAsCaller(restWrites, options.adminToken);
          if (!commitRes.ok) {
            firestoreCommitError =
              commitRes.error ||
              `Firestore rejected batch (${chunk.map((c) => c.docId).join(', ')}).`;
            break;
          }
        }

        const softUnpublishIds = Array.from(new Set([...staleTestIds, ...staleRecallIds]));
        if (!firestoreCommitError && softUnpublishIds.length > 0) {
          const patchWrites = softUnpublishIds.map((archId) => ({
            update: {
              name: getFirestoreDocResourceName(`upscTree/${archId}`),
              fields: encodeDocumentFields({ isPublished: false }),
            },
            updateMask: { fieldPaths: ['isPublished'] },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          }));
          const patchRes = await commitFirestoreWritesAsCaller(patchWrites, options.adminToken);
          if (!patchRes.ok) {
            firestoreCommitError = patchRes.error || 'Firestore rejected archiving stale tests.';
          }
        }
        }
      }

      if (firestoreCommitError) {
        // Restore hashes/etags so the next Sync Now retries cleanly and never pretends it saved
        sheetState.config.lastTabHashes = prevTabHashesSnapshot;
        sheetState.config.lastTabEtags = prevTabEtagsSnapshot;
        schemaWarnings.push(firestoreCommitError);
        const firstDiag = Array.from(diagnosticsBySourceId.values())[0];
        if (firstDiag) {
          firstDiag.errors.push(firestoreCommitError);
        }
        sheetState.lastDiagnostics = Array.from(diagnosticsBySourceId.values()).slice(0, 30);
        sheetState.lastHealthWarnings = healthWarnings.slice(0, 80);
        sheetState.lastHeaderLockErrors = headerLockErrors.slice(0, 30);
        savePersistedSheetState();
        void recordServerMonitorEvent({
          severity: 'CRITICAL',
          category: 'Backend',
          source: 'sheet_firestore_commit',
          errorCode: 'FIRESTORE_SYNC_COMMIT_FAILED',
          summary: firestoreCommitError.slice(0, 320),
          role: 'Admin',
        });
        return {
          ok: false,
          error: firestoreCommitError,
          dryRun: false,
          changed: false,
          diff: diffSummary || sheetState.lastDiffSummary,
          skippedTabs,
          updatedTabs: [],
          generatedButtonsCount: 0,
          savedTests: 0,
          savedRecallSheets: 0,
          removedTests: 0,
          removedRecallSheets: 0,
          studentAccessCount: sheetState.studentAccessRows.length,
          accessPassesCount: sheetState.accessPassRows.length,
          skippedMalformedRows,
          defaultsAppliedCount,
          healthWarnings: healthWarnings.slice(0, 80),
          headerLockErrors,
          abortedTabs,
          schemaWarnings: schemaWarnings.slice(0, 20),
          diagnostics: sheetState.lastDiagnostics,
          lastSyncedAt: sheetState.config.lastSyncedAt || '',
          tabSummaries,
          note: firestoreCommitError,
        };
      }

      sheetState.syncedTestIds = Array.from(new Set([...newTestIds, ...staleTestIds]));
      sheetState.syncedRecallIds = Array.from(new Set([...newRecallIds, ...staleRecallIds]));
      sheetState.syncedNodeIds = [
        ...Array.from(nodesMap.keys()),
        ...Array.from(recallNodesMap.keys()),
      ];
      sheetState.syncedButtonIds = newButtonIds;
      sheetState.lastTestFingerprints = nextFingerprints;
      sheetState.lastHealthWarnings = healthWarnings.slice(0, 80);
      sheetState.lastDefaultsAppliedCount = defaultsAppliedCount;
      sheetState.lastDiffSummary = diffSummary;
    } else if (contentChanged && !dryRun) {
      // Never fake "100% synced" or advance tab hashes/lastSyncedAt when tests were NOT written to Firestore
      sheetState.config.lastTabHashes = prevTabHashesSnapshot;
      sheetState.config.lastTabEtags = prevTabEtagsSnapshot;
      const reasonMsg = options.backgroundOnly
        ? 'Background sync skipped writing tests (Admin SDK unavailable). Click Sync Now while signed in as admin.'
        : 'Admin sign-in token required to write synced tests to Firestore.';
      return {
        ok: false,
        backgroundSkipped: Boolean(options.backgroundOnly),
        reason: options.backgroundOnly ? 'admin_sdk_unavailable' : 'admin_token_required',
        error: reasonMsg,
        dryRun: false,
        changed: false,
        diff: diffSummary || sheetState.lastDiffSummary,
        skippedTabs,
        updatedTabs: [],
        generatedButtonsCount: 0,
        savedTests: 0,
        savedRecallSheets: 0,
        removedTests: 0,
        removedRecallSheets: 0,
        studentAccessCount: sheetState.studentAccessRows.length,
        accessPassesCount: sheetState.accessPassRows.length,
        skippedMalformedRows,
        defaultsAppliedCount,
        healthWarnings: sheetState.lastHealthWarnings,
        headerLockErrors,
        abortedTabs,
        schemaWarnings: schemaWarnings.slice(0, 20),
        diagnostics: Array.from(diagnosticsBySourceId.values()).slice(0, 30),
        lastSyncedAt: sheetState.config.lastSyncedAt || '',
        tabSummaries,
        note: reasonMsg,
      };
    }

    const diagnostics = Array.from(diagnosticsBySourceId.values());
    for (const d of diagnostics) {
      if (d.errors.length > 0) {
        void recordServerMonitorEvent({
          severity: d.errors.some((e) => /401|403|permission/i.test(e)) ? 'CRITICAL' : 'WARNING',
          category: 'Sheet',
          source: 'sheet_diagnostics',
          errorCode: 'WORKBOOK_SYNC_DIAGNOSTIC_ERROR',
          summary: `${d.spreadsheetTitle} (${d.spreadsheetId}): ${d.errors.join(' · ').slice(0, 320)}`,
          affected: { exam: d.label },
          role: 'System',
        });
      }
    }

    const nowIso = new Date().toISOString();
    if (!dryRun) {
      sheetState.lastHeaderLockErrors = headerLockErrors.slice(0, 30);
      sheetState.lastDiagnostics = diagnostics.slice(0, 30);
      sheetState.config.sheetUrlOrId = rawUrl;
      sheetState.config.tabs = contentTabs;
      sheetState.config.examSources = examSources.map((src) => ({
        ...src,
        lastSyncedAt: nowIso,
        lastSchemaWarnings: schemaWarnings
          .filter((w) => w.startsWith(src.label || src.examKey))
          .slice(0, 5),
      }));
      sheetState.config.studentAccessTab = studentAccessTab;
      sheetState.config.accessPassesTab = accessPassesTab;
      sheetState.config.lastSyncedAt = nowIso;
      savePersistedSheetState();

      if (options.adminToken) {
        await saveSheetConfigToFirestore(options.adminToken).catch(() => {});
      }
    }

    return {
      ok: true,
      dryRun,
      changed: contentChanged || accessChanged,
      diff: diffSummary || sheetState.lastDiffSummary,
      skippedTabs,
      updatedTabs,
      generatedButtonsCount,
      savedTests,
      savedRecallSheets,
      removedTests,
      removedRecallSheets,
      studentAccessCount: sheetState.studentAccessRows.length,
      accessPassesCount: sheetState.accessPassRows.length,
      skippedMalformedRows,
      defaultsAppliedCount,
      healthWarnings: contentChanged
        ? healthWarnings.slice(0, 80)
        : sheetState.lastHealthWarnings || [],
      headerLockErrors,
      abortedTabs,
      schemaWarnings: schemaWarnings.slice(0, 20),
      diagnostics,
      lastSyncedAt: dryRun ? sheetState.config.lastSyncedAt || '' : nowIso,
      tabSummaries,
      note,
    };
  }

  // Expiry email reminder job removed; pass renewals surface inside each user's in-app Notifications inbox.

  // Per-code mutex for strictly atomic Access_Passes redemption
  const codeRedeemLocks = new Map<string, Promise<unknown>>();
  async function withCodeLock<T>(code: string, fn: () => Promise<T>): Promise<T> {
    const prev = codeRedeemLocks.get(code) || Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    codeRedeemLocks.set(code, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (codeRedeemLocks.get(code) === next) {
        codeRedeemLocks.delete(code);
      }
    }
  }

  const redeemCodeRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: buildRateLimitKey,
    message: { error: 'Too many code redemption attempts. Please wait a few minutes.' },
  });

  // 1) Admin: Get/Save Master Google Sheet Single-Source-of-Truth Config
  app.get('/api/admin/sheets/config', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    await hydrateSheetConfigFromFirestore(admin.rawToken).catch(() => {});
    res.json({ ok: true, config: sheetState.config });
  });

  app.post('/api/admin/sheets/config', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    await hydrateSheetConfigFromFirestore(admin.rawToken).catch(() => {});
    const body = (req.body || {}) as Record<string, unknown>;
    const touchesProtectedLinks =
      typeof body.sheetUrlOrId === 'string' ||
      typeof body.masterDriveFolderUrlOrId === 'string' ||
      typeof body.controlSheetUrlOrId === 'string' ||
      typeof body.handbookDocUrlOrId === 'string' ||
      (body.googleModules && typeof body.googleModules === 'object' && !Array.isArray(body.googleModules));
    if (touchesProtectedLinks && !admin.isOwnerLevel) {
      res.status(403).json({
        error: 'Only the Owner or Co-Owners can change, replace, or unlink permanently connected Google files.',
      });
      return;
    }
    if (typeof body.sheetUrlOrId === 'string') {
      const cleaned = body.sheetUrlOrId.trim();
      if (cleaned && !parseAllowedGoogleSheetTarget(cleaned)) {
        res.status(400).json({ error: 'Please enter a valid Google Sheet URL or Sheet ID.' });
        return;
      }
      if (cleaned !== sheetState.config.sheetUrlOrId) {
        sheetState.config.lastTabHashes = {};
        sheetState.config.lastTabEtags = {};
      }
      sheetState.config.sheetUrlOrId = cleaned;
    }
    if (typeof body.masterDriveFolderUrlOrId === 'string') {
      const rawFolder = body.masterDriveFolderUrlOrId.trim();
      if (!rawFolder) {
        sheetState.config.masterDriveFolderUrlOrId = '';
      } else {
        const folderId = parseAllowedDriveFolderIdServer(rawFolder);
        if (!folderId) {
          res.status(400).json({ error: 'Please enter a valid Google Drive folder URL or folder ID.' });
          return;
        }
        sheetState.config.masterDriveFolderUrlOrId = `https://drive.google.com/drive/folders/${folderId}`;
      }
    }
    if (typeof body.controlSheetUrlOrId === 'string') {
      const rawControl = body.controlSheetUrlOrId.trim();
      if (!rawControl) {
        sheetState.config.controlSheetUrlOrId = '';
      } else {
        if (!parseAllowedGoogleSheetTarget(rawControl)) {
          res.status(400).json({ error: 'Please enter a valid Google Sheet URL or ID for Website Control.' });
          return;
        }
        sheetState.config.controlSheetUrlOrId = rawControl.slice(0, 400);
      }
    }
    if (typeof body.handbookDocUrlOrId === 'string') {
      const rawDoc = body.handbookDocUrlOrId.trim();
      if (!rawDoc) {
        sheetState.config.handbookDocUrlOrId = '';
      } else {
        const isDocUrl = /^https:\/\/docs\.google\.com\/document\/d\/[a-zA-Z0-9_-]+/i.test(rawDoc);
        const isBareId = /^[a-zA-Z0-9_-]{16,120}$/.test(rawDoc);
        if (!isDocUrl && !isBareId) {
          res.status(400).json({ error: 'Please enter a valid Google Doc URL or ID for Admin Handbook.' });
          return;
        }
        sheetState.config.handbookDocUrlOrId = rawDoc.slice(0, 400);
      }
    }
    if (body.googleModules && typeof body.googleModules === 'object' && !Array.isArray(body.googleModules)) {
      const incoming = body.googleModules as Record<string, unknown>;
      const merged: Record<string, string> = { ...(sheetState.config.googleModules || {}) };
      for (const [rawKey, rawVal] of Object.entries(incoming).slice(0, 40)) {
        const key = String(rawKey || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 40);
        if (!key) continue;
        const val = String(rawVal ?? '').trim();
        if (!val) {
          // Never erase a saved permanent link unless Owner/Co-Owner explicitly cleared it
          if (admin.isOwnerLevel) {
            delete merged[key];
          }
          continue;
        }
        const isAllowed =
          /^https:\/\/docs\.google\.com\/(spreadsheets|document|presentation)\/d\/[a-zA-Z0-9_-]+/i.test(val) ||
          /^https:\/\/drive\.google\.com\/drive\/folders\/[a-zA-Z0-9_-]+/i.test(val);
        if (isAllowed) {
          merged[key] = val.slice(0, 400);
        }
      }
      sheetState.config.googleModules = merged;
    }
    if (Array.isArray(body.tabs)) {
      const nextTabs = Array.from(
        new Set(body.tabs.map((t) => String(t ?? '').trim().slice(0, 60)).filter(Boolean))
      ).slice(0, 30);
      if (nextTabs.length > 0) sheetState.config.tabs = nextTabs;
    }
    if (typeof body.studentAccessTab === 'string' && body.studentAccessTab.trim()) {
      sheetState.config.studentAccessTab = body.studentAccessTab.trim().slice(0, 60);
    }
    if (typeof body.accessPassesTab === 'string' && body.accessPassesTab.trim()) {
      sheetState.config.accessPassesTab = body.accessPassesTab.trim().slice(0, 60);
    }
    if (typeof body.autoSyncEnabled === 'boolean') {
      sheetState.config.autoSyncEnabled = body.autoSyncEnabled;
    }
    if (body.autoSyncIntervalSeconds !== undefined) {
      sheetState.config.autoSyncIntervalSeconds = Math.max(
        15,
        Math.min(300, Math.floor(Number(body.autoSyncIntervalSeconds) || 20))
      );
    }
    if (typeof body.appsScriptWebhookUrl === 'string') {
      const wh = body.appsScriptWebhookUrl.trim();
      if (wh && !isSafeAppsScriptWebhookUrl(wh)) {
        res.status(400).json({
          error: 'Apps Script Web App URL must match https://script.google.com/macros/s/.../exec',
        });
        return;
      }
      sheetState.config.appsScriptWebhookUrl = wh;
    }
    if (Array.isArray(body.reminderDaysBefore)) {
      const days = Array.from(
        new Set(
          body.reminderDaysBefore
            .map((d) => Math.floor(Number(d)))
            .filter((n) => Number.isFinite(n) && n >= 0 && n <= 365)
        )
      )
        .sort((a, b) => b - a)
        .slice(0, 8);
      if (days.length > 0) sheetState.config.reminderDaysBefore = days;
    }
    if (typeof body.autoEmailEnabled === 'boolean') {
      sheetState.config.autoEmailEnabled = body.autoEmailEnabled;
    }
    if (body.emailCheckIntervalHours !== undefined) {
      sheetState.config.emailCheckIntervalHours = Math.max(
        1,
        Math.min(168, Math.floor(Number(body.emailCheckIntervalHours) || 6))
      );
    }
    if (Array.isArray(body.examSources)) {
      const sanitizedSources: ServerExamSheetSource[] = [];
      for (const rawSrc of body.examSources.slice(0, 30)) {
        if (!rawSrc || typeof rawSrc !== 'object') continue;
        const s = rawSrc as Record<string, unknown>;
        const sheetRaw = String(s.sheetUrlOrId || '').trim();
        const parsedSheetTarget = sheetRaw ? parseAllowedGoogleSheetTarget(sheetRaw) : null;
        const driveRaw = String(s.driveFolderUrlOrId || '').trim();
        const driveId = driveRaw ? parseAllowedDriveFolderIdServer(driveRaw) : null;
        if (driveRaw && !driveId) continue;
        if ((!sheetRaw || !parsedSheetTarget) && !driveId) continue;
        const canonicalSheetUrl =
          parsedSheetTarget && parsedSheetTarget.mode === 'sheet_id' && parsedSheetTarget.sheetId
            ? `https://docs.google.com/spreadsheets/d/${parsedSheetTarget.sheetId}/edit`
            : sheetRaw.slice(0, 400);
        const examKey = sanitizeServerShortText(String(s.examKey || 'EXAM'), 40).replace(/[^a-zA-Z0-9_-]/g, '_');
        const label = sanitizeServerShortText(String(s.label || examKey), 60) || examKey;
        const tabNames = Array.isArray(s.tabNames)
          ? s.tabNames.map((t) => String(t || '').trim().slice(0, 60)).filter(Boolean).slice(0, 8)
          : [];
        const storageMode =
          s.storageMode === 'dedicated_sheet' ? 'dedicated_sheet' : s.storageMode === 'master_tab' ? 'master_tab' : undefined;
        const examNodeId =
          typeof s.examNodeId === 'string' && s.examNodeId.trim()
            ? sanitizeServerShortText(s.examNodeId.trim(), 80)
            : undefined;
        const docRaw = String(s.docUrlOrId || '').trim();
        const docMatch = docRaw.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
        const docId = docMatch?.[1] || (/^[a-zA-Z0-9_-]{16,120}$/.test(docRaw) ? docRaw : '');
        const imagesRaw = String(s.imagesFolderUrlOrId || '').trim();
        const imagesFolderId = imagesRaw ? parseAllowedDriveFolderIdServer(imagesRaw) : null;
        sanitizedSources.push({
          id: sanitizeServerShortText(String(s.id || `exam_${makeServerSlug(examKey, 28)}`), 56),
          examKey,
          label,
          sheetUrlOrId: canonicalSheetUrl,
          driveFolderUrlOrId: driveId ? `https://drive.google.com/drive/folders/${driveId}` : '',
          ...(docId ? { docUrlOrId: `https://docs.google.com/document/d/${docId}/edit` } : {}),
          ...(imagesFolderId
            ? { imagesFolderUrlOrId: `https://drive.google.com/drive/folders/${imagesFolderId}` }
            : {}),
          tabNames,
          ...(storageMode ? { storageMode } : {}),
          ...(examNodeId ? { examNodeId } : {}),
          lastSyncedAt: typeof s.lastSyncedAt === 'string' ? s.lastSyncedAt : undefined,
        });
      }
      const allowRemoveExamSources = body.allowRemoveExamSources === true;
      const existingSources = Array.isArray(sheetState.config.examSources)
        ? sheetState.config.examSources
        : [];
      const findMatchingExisting = (incoming: ServerExamSheetSource) =>
        existingSources.find(
          (prev) =>
            (incoming.examNodeId && prev.examNodeId && prev.examNodeId === incoming.examNodeId) ||
            prev.examKey.toLowerCase() === incoming.examKey.toLowerCase() ||
            prev.id === incoming.id
        );
      // Merge incoming entries with existing permanent links so no link is ever wiped unless explicitly deleted
      const mergedIncoming = sanitizedSources.map((incoming) => {
        const prev = findMatchingExisting(incoming);
        if (!prev) return incoming;
        return {
          ...prev,
          ...incoming,
          sheetUrlOrId: prev.sheetUrlOrId?.trim() || incoming.sheetUrlOrId,
          driveFolderUrlOrId: prev.driveFolderUrlOrId?.trim() || incoming.driveFolderUrlOrId,
          ...(prev.docUrlOrId || incoming.docUrlOrId
            ? { docUrlOrId: prev.docUrlOrId?.trim() || incoming.docUrlOrId }
            : {}),
          ...(prev.imagesFolderUrlOrId || incoming.imagesFolderUrlOrId
            ? { imagesFolderUrlOrId: prev.imagesFolderUrlOrId?.trim() || incoming.imagesFolderUrlOrId }
            : {}),
          tabNames:
            incoming.tabNames && incoming.tabNames.length > 0 ? incoming.tabNames : prev.tabNames,
          examNodeId: incoming.examNodeId || prev.examNodeId,
        };
      });
      if (allowRemoveExamSources) {
        sheetState.config.examSources = mergedIncoming;
      } else {
        // Keep every previously linked exam permanently attached even if a stale save omits it
        const keptExisting = existingSources.filter(
          (prev) =>
            !mergedIncoming.some(
              (inc) =>
                (inc.examNodeId && prev.examNodeId && inc.examNodeId === prev.examNodeId) ||
                inc.examKey.toLowerCase() === prev.examKey.toLowerCase() ||
                inc.id === prev.id
            )
        );
        sheetState.config.examSources = [...keptExisting, ...mergedIncoming];
      }
      sheetState.config.lastTabHashes = {};
      sheetState.config.lastTabEtags = {};
    }
    savePersistedSheetState();
    await saveSheetConfigToFirestore(admin.rawToken).catch(() => {});
    res.json({ ok: true, config: sheetState.config });
  });

  // 1b) Admin: Generate Exam Flow, Rules & Starter Questions via Gemini (with instant smart fallback)
  interface GeneratedExamQuestion {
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

  interface GeneratedExamBlueprint {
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

  function buildCopyReadyGeminiPrompt(examName: string, note: string, count = 20): string {
    const extra = note ? ` Focus: ${note}.` : '';
    return [
      `Create ${count} high-quality multiple choice questions for the "${examName}" exam.${extra}`,
      `Return them as a clean table (ready to copy-paste straight into Row 2 of Google Sheets) with these exact 22 columns in order (A1:V1):`,
      `Test ID | Test Name | Section | Q No | Passage ID | Free | Visible | Unlock Date | Section Lock | Difficulty | Badge | Topic | Question | Table | Image | Option A | Option B | Option C | Option D | Answer | Solution | Tip`,
      `Rules:`,
      `- Keep Test ID fixed forever (e.g. "${examName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'exam'}_mock_01"), put "Mock Test 1" in Test Name, number Q No 1..${count}, put "Yes" in Free and Visible, leave Unlock Date blank (or YYYY-MM-DD in IST), and put "No" in Section Lock (or "Yes" for one-way lock).`,
      `- Answer must be only A, B, C, or D.`,
      `- Include a clear 1–2 line Solution and a crisp exam Tip for every question.`,
      `- Do not mix questions from any other exam.`,
    ].join('\n');
  }

  function normalizeAnswerLetter(raw: unknown): 'A' | 'B' | 'C' | 'D' {
    const s = String(raw ?? '').trim().toUpperCase();
    if (s === 'B' || s === '2' || s === '1') return s === '1' ? 'B' : s === '2' ? 'C' : 'B';
    if (s === 'C' || s === '3') return 'C';
    if (s === 'D' || s === '4') return 'D';
    if (s.startsWith('OPTION B')) return 'B';
    if (s.startsWith('OPTION C')) return 'C';
    if (s.startsWith('OPTION D')) return 'D';
    return 'A';
  }

  function buildSmartExamBlueprint(examName: string, note: string): GeneratedExamBlueprint {
    const lower = `${examName} ${note}`.toLowerCase();
    const shortCode = examName
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, 12) || 'EXAM';
    const prompt = buildCopyReadyGeminiPrompt(examName, note, 25);

    if (/\bsql\b|postgres|mysql|database|dbms/.test(lower)) {
      return {
        examName,
        shortCode,
        description: `${examName} practice tests covering queries, joins, indexing, transactions, and optimization.`,
        durationMinutes: 45,
        positiveMarks: 1,
        negativeMarks: 0.25,
        passPercentage: 60,
        sections: [
          { name: 'Core Queries & Joins', minutes: 15, questionCount: 15, topics: ['SELECT & Filtering', 'INNER/LEFT/SELF JOIN', 'GROUP BY & HAVING'] },
          { name: 'Subqueries & Window Functions', minutes: 15, questionCount: 10, topics: ['CTEs', 'ROW_NUMBER / RANK', 'LAG / LEAD'] },
          { name: 'Indexing & Transactions', minutes: 15, questionCount: 10, topics: ['B-Tree Indexes', 'ACID Properties', 'Normalization'] },
        ],
        flow: [
          'Read each SQL snippet and schema carefully before picking an option.',
          'Complete Core Queries first to lock in fast marks.',
          'Move to Window Functions and Subqueries next.',
          'Review flagged questions before final submission.',
        ],
        rules: [
          'Each correct answer awards +1 mark; each wrong answer deducts 0.25 marks.',
          'Unanswered questions carry 0 marks.',
          'Total duration is 45 minutes with automatic submission on timeout.',
          'Target 60% or above to pass the benchmark.',
        ],
        geminiPrompt: prompt,
        questions: [
          {
            section: 'Core Queries & Joins',
            testName: 'Mock Test 1',
            topic: 'Filtering',
            question: 'Which SQL clause filters groups created by GROUP BY?',
            optionA: 'WHERE',
            optionB: 'HAVING',
            optionC: 'ORDER BY',
            optionD: 'DISTINCT',
            answer: 'B',
            solution: 'HAVING filters aggregated groups after GROUP BY, whereas WHERE filters individual rows before grouping.',
            tip: 'Remember order: WHERE → GROUP BY → HAVING → ORDER BY.',
          },
          {
            section: 'Core Queries & Joins',
            testName: 'Mock Test 1',
            topic: 'Joins',
            question: 'Which join returns all rows from the left table and matched rows from the right table?',
            optionA: 'INNER JOIN',
            optionB: 'RIGHT JOIN',
            optionC: 'LEFT JOIN',
            optionD: 'CROSS JOIN',
            answer: 'C',
            solution: 'LEFT JOIN preserves every row from the left table and fills unmatched right columns with NULL.',
            tip: 'Use LEFT JOIN + WHERE right.id IS NULL to find unmatched rows.',
          },
          {
            section: 'Subqueries & Window Functions',
            testName: 'Mock Test 1',
            topic: 'Window Functions',
            question: 'Which window function assigns consecutive ranks with NO gaps when two rows tie?',
            optionA: 'RANK()',
            optionB: 'ROW_NUMBER()',
            optionC: 'DENSE_RANK()',
            optionD: 'NTILE()',
            answer: 'C',
            solution: 'DENSE_RANK() assigns identical ranks to ties without skipping the next integer (1, 1, 2).',
            tip: 'RANK skips (1, 1, 3); DENSE_RANK never skips (1, 1, 2).',
          },
          {
            section: 'Indexing & Transactions',
            testName: 'Mock Test 1',
            topic: 'Transactions',
            question: 'In ACID properties, what does the "I" stand for?',
            optionA: 'Integrity',
            optionB: 'Isolation',
            optionC: 'Indexing',
            optionD: 'Iteration',
            answer: 'B',
            solution: 'Isolation ensures concurrent transactions execute without interfering with each other’s intermediate states.',
            tip: 'ACID = Atomicity, Consistency, Isolation, Durability.',
          },
          {
            section: 'Core Queries & Joins',
            testName: 'Mock Test 1',
            topic: 'Set Operations',
            question: 'What is the main difference between UNION and UNION ALL?',
            optionA: 'UNION sorts in reverse order',
            optionB: 'UNION removes duplicate rows; UNION ALL keeps all rows',
            optionC: 'UNION ALL only works on indexed columns',
            optionD: 'There is no difference',
            answer: 'B',
            solution: 'UNION deduplicates the combined result set, while UNION ALL appends everything directly and is faster.',
            tip: 'Prefer UNION ALL whenever duplicates are impossible or acceptable.',
          },
        ],
        generatedBy: 'smart_template',
      };
    }

    if (/sbi|ibps|rrb|rbi|bank|clerk|\bpo\b|nabard/.test(lower)) {
      return {
        examName,
        shortCode,
        description: `${examName} mock tests with English, Quantitative Aptitude, Reasoning, and General Awareness.`,
        durationMinutes: 60,
        positiveMarks: 1,
        negativeMarks: 0.25,
        passPercentage: 60,
        sections: [
          { name: 'English Language', minutes: 20, questionCount: 30, topics: ['Reading Comprehension', 'Error Spotting', 'Cloze Test'] },
          { name: 'Quantitative Aptitude', minutes: 20, questionCount: 35, topics: ['Simplification', 'Data Interpretation', 'Arithmetic'] },
          { name: 'Reasoning Ability', minutes: 20, questionCount: 35, topics: ['Puzzles & Seating', 'Syllogism', 'Inequalities'] },
        ],
        flow: [
          'Attempt English Language first (20 minutes).',
          'Attempt Quantitative Aptitude next (20 minutes).',
          'Finish Reasoning Ability in the final 20 minutes.',
          'Review accuracy and percentile after submission.',
        ],
        rules: [
          '+1 mark for each correct answer, -0.25 negative marking for each wrong answer.',
          '0 marks for unattempted questions.',
          '60-minute timed exam with section-wise practice pacing.',
          'Avoid random guessing to protect accuracy and net score.',
        ],
        geminiPrompt: prompt,
        questions: [
          {
            section: 'Quantitative Aptitude',
            testName: 'Mock Test 1',
            topic: 'Percentages',
            question: 'If a number is increased by 20% and then decreased by 20%, what is the net percentage change?',
            optionA: 'No change',
            optionB: '4% increase',
            optionC: '4% decrease',
            optionD: '2% decrease',
            answer: 'C',
            solution: 'Successive +x% and -x% change always gives -(x²/100)% = -(400/100)% = -4% (4% decrease).',
            tip: 'Use shortcut: -(x² / 100)% for equal % increase and decrease.',
          },
          {
            section: 'Reasoning Ability',
            testName: 'Mock Test 1',
            topic: 'Number Series',
            question: 'Find the next number in the series: 3, 6, 12, 24, ?',
            optionA: '36',
            optionB: '42',
            optionC: '48',
            optionD: '54',
            answer: 'C',
            solution: 'Each term doubles the previous term: 24 × 2 = 48.',
            tip: 'Check ratios first when numbers grow rapidly.',
          },
          {
            section: 'English Language',
            testName: 'Mock Test 1',
            topic: 'Subject-Verb Agreement',
            question: 'Choose the grammatically correct sentence:',
            optionA: 'Each of the players have a jersey.',
            optionB: 'Each of the players has a jersey.',
            optionC: 'Each of the player has a jersey.',
            optionD: 'Each players has a jersey.',
            answer: 'B',
            solution: '"Each of + plural noun" takes a singular verb ("has").',
            tip: 'Each, Every, Either, Neither always take singular verbs.',
          },
        ],
        generatedBy: 'smart_template',
      };
    }

    return {
      examName,
      shortCode,
      description: `${examName} mock tests, structured rules, and topic-wise practice questions.`,
      durationMinutes: 60,
      positiveMarks: 1,
      negativeMarks: 0.25,
      passPercentage: 50,
      sections: [
        { name: 'Core Concepts', minutes: 25, questionCount: 20, topics: ['Fundamentals', 'Key Principles', 'Definitions'] },
        { name: 'Applied Practice', minutes: 25, questionCount: 20, topics: ['Scenario Questions', 'Problem Solving', 'Analysis'] },
        { name: 'Rapid Revision', minutes: 10, questionCount: 10, topics: ['High-Yield Facts', 'Common Mistakes'] },
      ],
      flow: [
        'Start with Core Concepts to build momentum.',
        'Move to Applied Practice and flag tricky items.',
        'Finish with Rapid Revision and review flagged questions.',
        'Submit to inspect accuracy, time taken, and solutions.',
      ],
      rules: [
        'Each correct answer earns +1 mark.',
        'Each wrong answer carries a -0.25 penalty (edit anytime in the Rules & Flow tab).',
        'Skipped questions award 0 marks.',
        'Total time limit is 60 minutes.',
      ],
      geminiPrompt: prompt,
      questions: [
        {
          section: 'Core Concepts',
          testName: 'Mock Test 1',
          topic: 'Starter Sample',
          question: `Sample question for ${examName}: Replace this row or ask Gemini using the prompt in "Rules & Guide" Doc to fill 25+ questions.`,
          optionA: 'Option A (sample)',
          optionB: 'Option B (correct sample)',
          optionC: 'Option C (sample)',
          optionD: 'Option D (sample)',
          answer: 'B',
          solution: 'Open your ready-to-paste Gemini prompt in the Rules & Guide Google Doc to generate full real questions in seconds.',
          tip: 'Paste Gemini’s table directly under row 2 of the Questions tab and click Sync.',
        },
      ],
      generatedBy: 'smart_template',
    };
  }

  function extractInteractionText(interaction: unknown): string {
    if (!interaction || typeof interaction !== 'object') return '';
    const rec = interaction as {
      output_text?: string;
      outputs?: Array<{ type?: string; text?: string }>;
    };
    if (typeof rec.output_text === 'string' && rec.output_text.trim()) {
      return rec.output_text;
    }
    if (Array.isArray(rec.outputs)) {
      const joined = rec.outputs
        .filter((o) => o && typeof o.text === 'string')
        .map((o) => o.text || '')
        .join('');
      if (joined.trim()) return joined;
    }
    return '';
  }

  app.post('/api/admin/exams/generate-blueprint', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const body = (req.body || {}) as { examName?: unknown; note?: unknown; questionCount?: unknown };
    const examName = sanitizeServerShortText(String(body.examName || ''), 80);
    const note = sanitizeServerShortText(String(body.note || ''), 240);
    const questionCount = Math.max(3, Math.min(15, Math.floor(Number(body.questionCount) || 8)));
    if (examName.length < 2) {
      res.status(400).json({ error: 'Please enter an exam name.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.json({ ok: true, blueprint: buildSmartExamBlueprint(examName, note) });
      return;
    }

    try {
      const schema = {
        type: 'object',
        properties: {
          shortCode: { type: 'string' },
          description: { type: 'string' },
          durationMinutes: { type: 'number' },
          positiveMarks: { type: 'number' },
          negativeMarks: { type: 'number' },
          passPercentage: { type: 'number' },
          sections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                minutes: { type: 'number' },
                questionCount: { type: 'number' },
                topics: { type: 'array', items: { type: 'string' } },
              },
              required: ['name', 'minutes', 'questionCount', 'topics'],
            },
          },
          flow: { type: 'array', items: { type: 'string' } },
          rules: { type: 'array', items: { type: 'string' } },
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                section: { type: 'string' },
                topic: { type: 'string' },
                question: { type: 'string' },
                optionA: { type: 'string' },
                optionB: { type: 'string' },
                optionC: { type: 'string' },
                optionD: { type: 'string' },
                answer: { type: 'string' },
                solution: { type: 'string' },
                tip: { type: 'string' },
              },
              required: ['section', 'topic', 'question', 'optionA', 'optionB', 'optionC', 'optionD', 'answer', 'solution', 'tip'],
            },
          },
        },
        required: ['shortCode', 'description', 'durationMinutes', 'positiveMarks', 'negativeMarks', 'passPercentage', 'sections', 'flow', 'rules', 'questions'],
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are an expert exam designer. Return crisp, accurate, plain-English exam blueprints and realistic multiple choice questions with exactly 4 options and one unambiguous correct letter (A, B, C, or D).',
        input: `Design a complete exam blueprint for "${examName}".${note ? ` Extra note: ${note}.` : ''} Include realistic marking rules, 3 to 4 sections, clear step-by-step exam flow, plain-English rules, and ${questionCount} realistic starter MCQs spread across the sections.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });

      const rawText = extractInteractionText(interaction);
      const parsed = JSON.parse(rawText) as Partial<GeneratedExamBlueprint>;
      const fallback = buildSmartExamBlueprint(examName, note);

      const questions: GeneratedExamQuestion[] = Array.isArray(parsed.questions)
        ? parsed.questions
            .filter((q) => q && typeof q.question === 'string' && q.question.trim().length >= 5)
            .slice(0, 20)
            .map((q) => ({
              section: sanitizeServerShortText(String(q.section || parsed.sections?.[0]?.name || 'General'), 60),
              testName: 'Mock Test 1',
              topic: sanitizeServerShortText(String(q.topic || examName), 60),
              question: String(q.question).trim().slice(0, 600),
              optionA: String(q.optionA || '').trim().slice(0, 240),
              optionB: String(q.optionB || '').trim().slice(0, 240),
              optionC: String(q.optionC || '').trim().slice(0, 240),
              optionD: String(q.optionD || '').trim().slice(0, 240),
              answer: normalizeAnswerLetter(q.answer),
              solution: String(q.solution || '').trim().slice(0, 500),
              tip: String(q.tip || '').trim().slice(0, 240),
            }))
        : fallback.questions;

      const blueprint: GeneratedExamBlueprint = {
        examName,
        shortCode: String(parsed.shortCode || fallback.shortCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || fallback.shortCode,
        description: sanitizeServerShortText(String(parsed.description || fallback.description), 240),
        durationMinutes: Math.max(10, Math.min(240, Math.round(Number(parsed.durationMinutes) || fallback.durationMinutes))),
        positiveMarks: Math.max(0.25, Math.min(20, Number(parsed.positiveMarks) || fallback.positiveMarks)),
        negativeMarks: Math.max(0, Math.min(10, Number(parsed.negativeMarks) ?? fallback.negativeMarks)),
        passPercentage: Math.max(10, Math.min(95, Math.round(Number(parsed.passPercentage) || fallback.passPercentage))),
        sections: Array.isArray(parsed.sections) && parsed.sections.length > 0 ? parsed.sections.slice(0, 6) : fallback.sections,
        flow: Array.isArray(parsed.flow) && parsed.flow.length > 0 ? parsed.flow.map((f) => String(f).trim()).filter(Boolean).slice(0, 8) : fallback.flow,
        rules: Array.isArray(parsed.rules) && parsed.rules.length > 0 ? parsed.rules.map((r) => String(r).trim()).filter(Boolean).slice(0, 8) : fallback.rules,
        geminiPrompt: buildCopyReadyGeminiPrompt(examName, note, 25),
        questions: questions.length > 0 ? questions : fallback.questions,
        generatedBy: 'gemini',
      };

      res.json({ ok: true, blueprint });
    } catch {
      res.json({ ok: true, blueprint: buildSmartExamBlueprint(examName, note) });
    }
  });

  app.post('/api/admin/exams/generate-questions', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const body = (req.body || {}) as {
      examName?: unknown;
      note?: unknown;
      section?: unknown;
      testName?: unknown;
      count?: unknown;
    };
    const examName = sanitizeServerShortText(String(body.examName || ''), 80);
    const note = sanitizeServerShortText(String(body.note || ''), 240);
    const section = sanitizeServerShortText(String(body.section || 'Mixed Topics'), 60);
    const testName = sanitizeServerShortText(String(body.testName || 'Mock Test 1'), 60);
    const count = Math.max(5, Math.min(20, Math.floor(Number(body.count) || 10)));
    if (examName.length < 2) {
      res.status(400).json({ error: 'Please provide an exam name.' });
      return;
    }

    const prompt = buildCopyReadyGeminiPrompt(examName, note || section, count);
    const ai = getGeminiClient();
    if (!ai) {
      res.json({ ok: true, generatedBy: 'prompt_only', prompt, questions: [] });
      return;
    }

    try {
      const schema = {
        type: 'object',
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                section: { type: 'string' },
                topic: { type: 'string' },
                question: { type: 'string' },
                optionA: { type: 'string' },
                optionB: { type: 'string' },
                optionC: { type: 'string' },
                optionD: { type: 'string' },
                answer: { type: 'string' },
                solution: { type: 'string' },
                tip: { type: 'string' },
              },
              required: ['section', 'topic', 'question', 'optionA', 'optionB', 'optionC', 'optionD', 'answer', 'solution', 'tip'],
            },
          },
        },
        required: ['questions'],
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'Generate accurate, exam-standard multiple choice questions with exactly 4 distinct options and a single correct letter (A, B, C, or D). Keep explanations short and crisp.',
        input: `Create ${count} fresh, non-trivial multiple choice questions for "${examName}" (section focus: ${section}).${note ? ` Extra note: ${note}.` : ''}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });

      const parsed = JSON.parse(extractInteractionText(interaction)) as { questions?: GeneratedExamQuestion[] };
      const questions: GeneratedExamQuestion[] = Array.isArray(parsed.questions)
        ? parsed.questions
            .filter((q) => q && typeof q.question === 'string' && q.question.trim().length >= 5)
            .slice(0, 20)
            .map((q) => ({
              section: sanitizeServerShortText(String(q.section || section), 60),
              testName,
              topic: sanitizeServerShortText(String(q.topic || examName), 60),
              question: String(q.question).trim().slice(0, 600),
              optionA: String(q.optionA || '').trim().slice(0, 240),
              optionB: String(q.optionB || '').trim().slice(0, 240),
              optionC: String(q.optionC || '').trim().slice(0, 240),
              optionD: String(q.optionD || '').trim().slice(0, 240),
              answer: normalizeAnswerLetter(q.answer),
              solution: String(q.solution || '').trim().slice(0, 500),
              tip: String(q.tip || '').trim().slice(0, 240),
            }))
        : [];

      res.json({ ok: true, generatedBy: 'gemini', prompt, questions });
    } catch {
      res.json({ ok: true, generatedBy: 'prompt_only', prompt, questions: [] });
    }
  });

  // 2) Admin: Fast Auto-Sync with ETag/SHA-256 Diffing, Dry-Run Preview & Force Sync
  app.post('/api/admin/sheets/auto-sync', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const body = (req.body || {}) as {
      force?: boolean;
      dryRun?: boolean;
      sheetUrlOrId?: string;
      tabs?: string[];
      examSources?: ServerExamSheetSource[];
      studentAccessTab?: string;
      accessPassesTab?: string;
    };
    const wsHeader = req.headers['x-workspace-token'];
    const workspaceToken = typeof wsHeader === 'string' && wsHeader.trim() ? wsHeader.trim() : undefined;
    try {
      await hydrateSheetConfigFromFirestore(admin.rawToken).catch(() => {});
      const result = await runServerAutoSync({
        force: Boolean(body.force),
        dryRun: Boolean(body.dryRun),
        adminToken: admin.rawToken,
        workspaceToken,
        sheetUrlOrId: body.sheetUrlOrId,
        tabs: body.tabs,
        examSources: body.examSources,
        studentAccessTab: body.studentAccessTab,
        accessPassesTab: body.accessPassesTab,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Google Sheet sync failed.' });
    }
  });

  // 2a-1) Admin: Pause / Resume Auto-Sync with automatic resume timer
  app.post('/api/admin/sheets/pause', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const rawMins = Number((req.body as { pausedMinutes?: number } | undefined)?.pausedMinutes ?? 0);
    const pausedMinutes = Number.isFinite(rawMins) ? Math.max(0, Math.min(1440, Math.floor(rawMins))) : 0;
    if (pausedMinutes <= 0) {
      sheetState.config.autoSyncPausedUntil = undefined;
    } else {
      sheetState.config.autoSyncPausedUntil = new Date(Date.now() + pausedMinutes * 60_000).toISOString();
    }
    savePersistedSheetState();
    res.json({
      ok: true,
      autoSyncPausedUntil: sheetState.config.autoSyncPausedUntil || '',
    });
  });

  // 2a-2) Admin: Read Sync Status Overview (snapshots, archived tests, health warnings, pause timer)
  app.get('/api/admin/sheets/snapshots', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users', 'view_overview']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    await hydrateSheetConfigFromFirestore(admin.rawToken).catch(() => {});
    const pausedUntil = sheetState.config.autoSyncPausedUntil;
    const activePause = pausedUntil && Date.parse(pausedUntil) > Date.now() ? pausedUntil : '';
    res.json({
      ok: true,
      autoSyncPausedUntil: activePause,
      autoSyncEnabled: sheetState.config.autoSyncEnabled,
      lastSyncedAt: sheetState.config.lastSyncedAt || '',
      syncedTestCount: (sheetState.syncedTestIds || []).length,
      lastDiff: sheetState.lastDiffSummary || null,
      lastDefaultsAppliedCount: sheetState.lastDefaultsAppliedCount || 0,
      lastHealthWarnings: (sheetState.lastHealthWarnings || []).slice(0, 80),
      lastHeaderLockErrors: (sheetState.lastHeaderLockErrors || []).slice(0, 30),
      lastDiagnostics: (sheetState.lastDiagnostics || []).slice(0, 30),
      examSources: (sheetState.config.examSources || []).map((s) => ({
        id: s.id,
        examKey: s.examKey,
        label: s.label,
        sheetUrlOrId: s.sheetUrlOrId,
        driveFolderUrlOrId: s.driveFolderUrlOrId,
        ...(s.docUrlOrId ? { docUrlOrId: s.docUrlOrId } : {}),
        ...(s.imagesFolderUrlOrId ? { imagesFolderUrlOrId: s.imagesFolderUrlOrId } : {}),
        lastSyncedAt: s.lastSyncedAt,
      })),
      syncSnapshots: (sheetState.syncSnapshots || []).slice(0, 3).map((s) => ({
        id: s.id,
        createdAt: s.createdAt,
        summary: s.summary,
        testCount: s.testCount,
        recallCount: s.recallCount,
      })),
      archivedTests: (sheetState.archivedTests || []).map((a) => ({
        id: a.id,
        title: a.title,
        sectionTag: a.sectionTag,
        archivedAt: a.archivedAt,
        reason: a.reason,
      })),
    });
  });

  // 2a-3) Admin: One-click Rollback to one of the last 3 sync snapshots
  app.post('/api/admin/sheets/rollback', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const snapshotId = String((req.body as { snapshotId?: string } | undefined)?.snapshotId || '').trim();
    const snap = (sheetState.syncSnapshots || []).find((s) => s.id === snapshotId);
    if (!snap) {
      res.status(404).json({ error: 'Snapshot not found or expired.' });
      return;
    }
    try {
      const adminDb = getSafeAdminFirestore();
      let wroteViaAdmin = false;
      if (adminDb && snap.testsData.length > 0) {
        try {
          const batch = adminDb.batch();
          for (const d of snap.testsData) {
            batch.set(
              adminDb.collection('upscTree').doc(d.docId),
              { ...d.data, updatedAt: FieldValue.serverTimestamp() },
              { merge: true }
            );
          }
          await batch.commit();
          wroteViaAdmin = true;
        } catch {
          wroteViaAdmin = false;
        }
      }
      if (!wroteViaAdmin && snap.testsData.length > 0) {
        const sanitized = snap.testsData.map((d) => {
          const clean = { ...d.data };
          delete clean.allowSectionSwitching;
          delete clean.sectionLockOneWay;
          delete clean.sectionalTimers;
          return { docId: d.docId, data: clean };
        });
        for (let i = 0; i < sanitized.length; i += 1) {
          const d = sanitized[i];
          const restWrites = [
            {
              update: {
                name: getFirestoreDocResourceName(`upscTree/${d.docId}`),
                fields: encodeDocumentFields(d.data),
              },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            },
          ];
          const commitRes = await commitFirestoreWritesAsCaller(restWrites, admin.rawToken);
          if (!commitRes.ok) {
            throw new Error(commitRes.error || `Rollback failed on ${d.docId}.`);
          }
        }
      }
      const nextFps: Record<string, string> = {};
      for (const d of snap.testsData) {
        nextFps[d.docId] = crypto.createHash('sha256').update(JSON.stringify(d.data)).digest('hex').slice(0, 16);
      }
      sheetState.lastTestFingerprints = nextFps;
      sheetState.config.autoSyncPausedUntil = new Date(Date.now() + 15 * 60_000).toISOString();
      savePersistedSheetState();
      res.json({
        ok: true,
        restoredCount: snap.testsData.length,
        autoSyncPausedUntil: sheetState.config.autoSyncPausedUntil,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Rollback failed.';
      void recordServerMonitorEvent({
        severity: 'CRITICAL',
        category: 'Backend',
        source: 'admin_rollback',
        errorCode: 'ROLLBACK_FAILED',
        summary: `Admin rollback to snapshot ${snapshotId} failed: ${msg}`,
        role: 'Admin',
        context: { stack: err instanceof Error ? err.stack : undefined },
      });
      res.status(500).json({ error: msg });
    }
  });

  // 2a-4) Admin: Soft Archive / Restore test (never hard-deletes tests from UI)
  app.post('/api/admin/sheets/archive-test', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const body = (req.body || {}) as { testId?: string; title?: string; sectionTag?: string; action?: string };
    const testId = String(body.testId || '').trim().slice(0, 120);
    const action = body.action === 'restore' ? 'restore' : 'archive';
    if (!testId || !/^[a-zA-Z0-9_-]+$/.test(testId)) {
      res.status(400).json({ error: 'Valid testId is required.' });
      return;
    }
    const nextPublished = action === 'restore';
    try {
      const adminDb = getSafeAdminFirestore();
      let wroteViaAdmin = false;
      if (adminDb) {
        try {
          await adminDb.collection('upscTree').doc(testId).set(
            { isPublished: nextPublished, updatedAt: FieldValue.serverTimestamp() },
            { merge: true }
          );
          wroteViaAdmin = true;
        } catch {
          wroteViaAdmin = false;
        }
      }
      if (!wroteViaAdmin) {
        await commitFirestoreWritesAsCaller(
          [
            {
              update: {
                name: getFirestoreDocResourceName(`upscTree/${testId}`),
                fields: encodeDocumentFields({ isPublished: nextPublished }),
              },
              updateMask: { fieldPaths: ['isPublished'] },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            },
          ],
          admin.rawToken
        );
      }
      if (action === 'archive') {
        const filtered = (sheetState.archivedTests || []).filter((a) => a.id !== testId);
        sheetState.archivedTests = [
          {
            id: testId,
            title: sanitizeServerShortText(body.title || testId, 120),
            sectionTag: sanitizeServerShortText(body.sectionTag || 'Manual', 60),
            archivedAt: new Date().toISOString(),
            reason: 'manual' as const,
          },
          ...filtered,
        ].slice(0, 200);
      } else {
        sheetState.archivedTests = (sheetState.archivedTests || []).filter((a) => a.id !== testId);
      }
      savePersistedSheetState();
      res.json({ ok: true, testId, action, isPublished: nextPublished });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Could not update test visibility.' });
    }
  });

  // 2b) Student: Server-side timestamp verification for queued offline CBT submissions
  const verifiedAttemptIds = new Map<string, string>();
  app.post('/api/cbt/verify-submit', sheetsRateLimiter, async (req: Request, res: Response) => {
    const user = await verifyOptionalBearer(req);
    if (!user) {
      res.status(401).json({ error: 'Sign-in required to verify attempt submission.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const clientAttemptId = sanitizeServerShortText(String(body.clientAttemptId || ''), 96);
    const testId = sanitizeServerShortText(String(body.testId || ''), 96);
    if (!clientAttemptId || !testId) {
      res.status(400).json({ error: 'Missing attempt identifier or testId.' });
      return;
    }
    const key = `${user.uid}::${clientAttemptId}`;
    const existingTs = verifiedAttemptIds.get(key);
    const serverTimestamp = existingTs || new Date().toISOString();
    if (!existingTs) {
      verifiedAttemptIds.set(key, serverTimestamp);
      if (verifiedAttemptIds.size > 5000) {
        const firstKey = verifiedAttemptIds.keys().next().value;
        if (firstKey) verifiedAttemptIds.delete(firstKey);
      }
    }
    res.json({
      ok: true,
      verified: true,
      duplicate: Boolean(existingTs),
      serverTimestamp,
      testId,
      tabSwitchCount: Math.max(0, Math.min(999, Math.floor(Number(body.tabSwitchCount || 0)))),
    });
  });

  // =========================================================================
  // 2b) Automatic End-to-End Error, Runtime & Data-Health Monitoring (IST)
  //     Zero-AI, zero-cost, deduplicated, cooldown-throttled escalation
  // =========================================================================
  const ERROR_FLAGS_STATE_FILE = path.resolve(__dirname, '.scorevault_error_flags.json');
  const MAX_MONITOR_ALERTS = 300;
  const BURST_WINDOW_MS = 10 * 60_000;
  const BURST_THRESHOLD = 3;
  const ALERT_COOLDOWN_MS = 30 * 60_000;

  type ServerMonitorSeverity = 'CRITICAL' | 'WARNING' | 'INFO';
  type ServerMonitorCategory = 'Frontend' | 'Network' | 'Backend' | 'Sheet' | 'User';
  type ServerMonitorRole = 'Student' | 'Admin' | 'Guest' | 'System';
  type ServerMonitorStatus = 'open' | 'investigating' | 'resolved' | 'ignored';

  interface ServerMonitorActor {
    uid?: string;
    email?: string;
    username?: string;
    displayName?: string;
    role: ServerMonitorRole;
  }

  interface ServerMonitorAlert {
    id: string;
    fingerprint: string;
    severity: ServerMonitorSeverity;
    category: ServerMonitorCategory;
    source: string;
    errorCode: string;
    summary: string;
    likelyReason?: string;
    dateIST?: string;
    actor?: ServerMonitorActor;
    affected: {
      exam?: string;
      testId?: string;
      questionNumber?: number;
      rowNumber?: number;
      tabName?: string;
    };
    role: ServerMonitorRole;
    occurrenceCount: number;
    firstSeenIST: string;
    lastSeenIST: string;
    firstSeenMs: number;
    lastSeenMs: number;
    status: ServerMonitorStatus;
    note?: string;
    context: {
      stack?: string;
      httpStatus?: number;
      url?: string;
      userAgent?: string;
      deviceLabel?: string;
      actionContext?: string;
      online?: boolean;
      extra?: string;
    };
    recentHitMs?: number[];
    lastAlertedMs?: number;
  }

  function formatServerIstExact(ms = Date.now()): string {
    const ist = new Date(ms + 5.5 * 60 * 60 * 1000);
    const y = ist.getUTCFullYear();
    const mo = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const d = String(ist.getUTCDate()).padStart(2, '0');
    const h = String(ist.getUTCHours()).padStart(2, '0');
    const mi = String(ist.getUTCMinutes()).padStart(2, '0');
    const s = String(ist.getUTCSeconds()).padStart(2, '0');
    return `${y}-${mo}-${d} ${h}:${mi}:${s} IST`;
  }

  function sanitizeServerMonitorText(raw: unknown, maxLen = 320): string {
    const s = String(raw ?? '').trim();
    if (!s) return '';
    return s
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
      .replace(/([?&](?:token|key|api_?key|secret|password|auth|access_token)=)[^&\s]+/gi, '$1[REDACTED]')
      .replace(/(password|secret|apiKey|idToken|refreshToken)["']?\s*[:=]\s*["']?[^"'\s,}]+/gi, '$1=[REDACTED]')
      .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[JWT_REDACTED]')
      .slice(0, maxLen);
  }

  function loadMonitorAlertsFromDisk(): ServerMonitorAlert[] {
    try {
      if (fs.existsSync(ERROR_FLAGS_STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(ERROR_FLAGS_STATE_FILE, 'utf8')) as unknown;
        if (Array.isArray(parsed)) return parsed.slice(0, MAX_MONITOR_ALERTS) as ServerMonitorAlert[];
      }
    } catch {
      // ignore corrupt file
    }
    return [];
  }

  const monitorAlerts: ServerMonitorAlert[] = loadMonitorAlertsFromDisk();
  let mirrorDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let dirtyMirrorSet = new Set<string>();

  function saveMonitorAlertsToDisk(): void {
    try {
      fs.writeFileSync(
        ERROR_FLAGS_STATE_FILE,
        JSON.stringify(monitorAlerts.slice(0, MAX_MONITOR_ALERTS), null, 2),
        'utf8'
      );
    } catch {
      // ignore disk errors
    }
  }

  function formatAffectedLabel(a: ServerMonitorAlert['affected']): string {
    return [a.tabName, a.exam, a.testId, a.questionNumber ? `Q${a.questionNumber}` : '', a.rowNumber ? `Row ${a.rowNumber}` : '']
      .filter(Boolean)
      .join(' · ');
  }

  function queueMirrorAlertsToSheet(fingerprints: string[]): void {
    for (const fp of fingerprints) dirtyMirrorSet.add(fp);
    if (mirrorDebounceTimer) return;
    mirrorDebounceTimer = setTimeout(() => {
      mirrorDebounceTimer = null;
      const fps = Array.from(dirtyMirrorSet);
      dirtyMirrorSet = new Set();
      if (fps.length === 0) return;
      const payloadAlerts = monitorAlerts
        .filter((a) => fps.includes(a.fingerprint))
        .slice(0, 40)
        .map((a) => ({
          fingerprint: a.fingerprint,
          severity: a.severity,
          category: a.category,
          errorCode: a.errorCode,
          summary: a.likelyReason ? `${a.summary} [Reason: ${a.likelyReason}]` : a.summary,
          affectedLabel: formatAffectedLabel(a.affected),
          role: a.actor?.username ? `@${a.actor.username} (${a.role})` : a.actor?.email ? `${a.actor.email} (${a.role})` : a.role,
          occurrenceCount: a.occurrenceCount,
          firstSeenIST: a.firstSeenIST,
          lastSeenIST: a.lastSeenIST,
          status: a.status,
        }));
      if (payloadAlerts.length > 0) {
        void postAppsScriptWebhook({ action: 'mirror_error_flags', alerts: payloadAlerts });
      }
    }, 5_000);
  }

  function sortMonitorAlerts(list: ServerMonitorAlert[]): ServerMonitorAlert[] {
    const rank: Record<ServerMonitorSeverity, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
    return [...list].sort((a, b) => {
      const r = rank[a.severity] - rank[b.severity];
      if (r !== 0) return r;
      return b.lastSeenMs - a.lastSeenMs;
    });
  }

  async function recordServerMonitorEvent(input: {
    fingerprint?: string;
    severity: ServerMonitorSeverity;
    category: ServerMonitorCategory;
    source: string;
    errorCode: string;
    summary: string;
    likelyReason?: string;
    dateIST?: string;
    actor?: Partial<ServerMonitorActor>;
    affected?: ServerMonitorAlert['affected'];
    role?: ServerMonitorRole;
    countDelta?: number;
    context?: ServerMonitorAlert['context'];
  }): Promise<ServerMonitorAlert> {
    const nowMs = Date.now();
    const nowIst = formatServerIstExact(nowMs);
    const dateIST = sanitizeServerMonitorText(input.dateIST || nowIst.slice(0, 10), 16);
    const aff = input.affected || {};
    const fingerprint = sanitizeServerMonitorText(
      input.fingerprint ||
        [
          input.source.trim().toLowerCase(),
          input.errorCode.trim().toLowerCase(),
          (aff.exam || aff.tabName || '').trim().toLowerCase(),
          (aff.testId || '').trim().toLowerCase(),
          aff.questionNumber ? `q${aff.questionNumber}` : aff.rowNumber ? `r${aff.rowNumber}` : '',
        ].join('|'),
      180
    );
    const delta = Math.max(1, Math.min(50, Math.floor(Number(input.countDelta) || 1)));
    const severity: ServerMonitorSeverity =
      input.severity === 'CRITICAL' ? 'CRITICAL' : input.severity === 'WARNING' ? 'WARNING' : 'INFO';
    const category: ServerMonitorCategory =
      input.category === 'Frontend' ||
      input.category === 'Network' ||
      input.category === 'Backend' ||
      input.category === 'Sheet' ||
      input.category === 'User'
        ? input.category
        : 'Backend';
    const role: ServerMonitorRole =
      input.role === 'Admin' || input.role === 'System' || input.role === 'Guest' ? input.role : 'Student';
    const cleanActor: ServerMonitorActor | undefined = input.actor
      ? {
          role:
            input.actor.role === 'Admin' ||
            input.actor.role === 'System' ||
            input.actor.role === 'Guest' ||
            input.actor.role === 'Student'
              ? input.actor.role
              : role,
          uid: input.actor.uid ? sanitizeServerMonitorText(input.actor.uid, 80) : undefined,
          email: input.actor.email ? sanitizeServerMonitorText(input.actor.email, 120) : undefined,
          username: input.actor.username
            ? sanitizeServerMonitorText(input.actor.username, 60).replace(/^@+/, '')
            : undefined,
          displayName: input.actor.displayName
            ? sanitizeServerMonitorText(input.actor.displayName, 80)
            : undefined,
        }
      : { role };
    const cleanReason = input.likelyReason
      ? sanitizeServerMonitorText(input.likelyReason, 180)
      : undefined;

    const existing = monitorAlerts.find((a) => a.fingerprint === fingerprint);
    let record: ServerMonitorAlert;
    let isNewCritical = false;
    let isBurst = false;

    if (existing) {
      const recent = (existing.recentHitMs || []).filter((t) => nowMs - t <= BURST_WINDOW_MS);
      recent.push(nowMs);
      existing.recentHitMs = recent.slice(-20);
      existing.occurrenceCount += delta;
      existing.lastSeenIST = nowIst;
      existing.lastSeenMs = nowMs;
      existing.dateIST = dateIST || existing.dateIST;
      if (cleanReason) existing.likelyReason = cleanReason;
      if (cleanActor && (cleanActor.uid || cleanActor.email || cleanActor.username)) {
        existing.actor = cleanActor;
        existing.role = cleanActor.role;
      }
      if (severity === 'CRITICAL') existing.severity = 'CRITICAL';
      else if (severity === 'WARNING' && existing.severity === 'INFO') existing.severity = 'WARNING';
      if (existing.status === 'resolved') existing.status = 'open';
      existing.summary = sanitizeServerMonitorText(input.summary, 280) || existing.summary;
      if (input.context) {
        existing.context = {
          ...existing.context,
          ...(input.context.stack ? { stack: sanitizeServerMonitorText(input.context.stack, 1400) } : {}),
          ...(input.context.httpStatus ? { httpStatus: Number(input.context.httpStatus) } : {}),
          ...(input.context.deviceLabel ? { deviceLabel: sanitizeServerMonitorText(input.context.deviceLabel, 64) } : {}),
          ...(input.context.actionContext ? { actionContext: sanitizeServerMonitorText(input.context.actionContext, 120) } : {}),
          ...(input.context.extra ? { extra: sanitizeServerMonitorText(input.context.extra, 300) } : {}),
          ...(input.context.online !== undefined ? { online: Boolean(input.context.online) } : {}),
        };
      }
      isBurst = recent.length >= BURST_THRESHOLD;
      record = existing;
    } else {
      record = {
        id: `srv_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        fingerprint,
        severity,
        category,
        source: sanitizeServerMonitorText(input.source, 64),
        errorCode: sanitizeServerMonitorText(input.errorCode, 64),
        summary: sanitizeServerMonitorText(input.summary, 280),
        likelyReason: cleanReason,
        dateIST,
        actor: cleanActor,
        affected: {
          exam: aff.exam ? sanitizeServerMonitorText(aff.exam, 80) : undefined,
          testId: aff.testId ? sanitizeServerMonitorText(aff.testId, 80) : undefined,
          questionNumber: aff.questionNumber ? Number(aff.questionNumber) : undefined,
          rowNumber: aff.rowNumber ? Number(aff.rowNumber) : undefined,
          tabName: aff.tabName ? sanitizeServerMonitorText(aff.tabName, 64) : undefined,
        },
        role: cleanActor?.role || role,
        occurrenceCount: delta,
        firstSeenIST: nowIst,
        lastSeenIST: nowIst,
        firstSeenMs: nowMs,
        lastSeenMs: nowMs,
        status: 'open',
        context: {
          stack: input.context?.stack ? sanitizeServerMonitorText(input.context.stack, 1400) : undefined,
          httpStatus: input.context?.httpStatus ? Number(input.context.httpStatus) : undefined,
          url: input.context?.url ? sanitizeServerMonitorText(input.context.url, 220) : undefined,
          userAgent: input.context?.userAgent ? sanitizeServerMonitorText(input.context.userAgent, 180) : undefined,
          deviceLabel: input.context?.deviceLabel ? sanitizeServerMonitorText(input.context.deviceLabel, 64) : undefined,
          actionContext: input.context?.actionContext ? sanitizeServerMonitorText(input.context.actionContext, 120) : undefined,
          online: input.context?.online,
          extra: input.context?.extra ? sanitizeServerMonitorText(input.context.extra, 300) : undefined,
        },
        recentHitMs: [nowMs],
      };
      monitorAlerts.unshift(record);
      if (monitorAlerts.length > MAX_MONITOR_ALERTS) {
        monitorAlerts.length = MAX_MONITOR_ALERTS;
      }
      isNewCritical = severity === 'CRITICAL';
    }

    saveMonitorAlertsToDisk();
    queueMirrorAlertsToSheet([fingerprint]);
    // Critical errors are surfaced inside Admin → More → Error Flags (email escalation removed).
    void isNewCritical;
    void isBurst;
    void ALERT_COOLDOWN_MS;
    void formatAffectedLabel;

    return record;
  }

  const monitorIngestLimiter = rateLimit({
    windowMs: 60_000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.post('/api/monitoring/ingest', monitorIngestLimiter, async (req: Request, res: Response) => {
    const body = (req.body || {}) as { events?: Array<Record<string, unknown>> };
    const events = Array.isArray(body.events) ? body.events.slice(0, 20) : [];
    let ingested = 0;
    for (const ev of events) {
      if (!ev || typeof ev !== 'object') continue;
      const summary = sanitizeServerMonitorText(ev.summary, 280);
      if (!summary) continue;
      const rawAffected = (ev.affected || {}) as Record<string, unknown>;
      const rawCtx = (ev.context || {}) as Record<string, unknown>;
      const rawActor = (ev.actor && typeof ev.actor === 'object' ? ev.actor : undefined) as
        | Record<string, unknown>
        | undefined;
      try {
        await recordServerMonitorEvent({
          fingerprint: typeof ev.fingerprint === 'string' ? ev.fingerprint : undefined,
          severity: (String(ev.severity || 'INFO').toUpperCase() as ServerMonitorSeverity),
          category: (String(ev.category || 'Frontend') as ServerMonitorCategory),
          source: String(ev.source || 'client'),
          errorCode: String(ev.errorCode || 'CLIENT_EVENT'),
          summary,
          likelyReason: typeof ev.likelyReason === 'string' ? ev.likelyReason : undefined,
          dateIST: typeof ev.dateIST === 'string' ? ev.dateIST : undefined,
          actor: rawActor
            ? {
                role: (String(rawActor.role || ev.role || 'Student') as ServerMonitorRole),
                uid: typeof rawActor.uid === 'string' ? rawActor.uid : undefined,
                email: typeof rawActor.email === 'string' ? rawActor.email : undefined,
                username: typeof rawActor.username === 'string' ? rawActor.username : undefined,
                displayName: typeof rawActor.displayName === 'string' ? rawActor.displayName : undefined,
              }
            : undefined,
          affected: {
            exam: typeof rawAffected.exam === 'string' ? rawAffected.exam : undefined,
            testId: typeof rawAffected.testId === 'string' ? rawAffected.testId : undefined,
            questionNumber: Number(rawAffected.questionNumber) || undefined,
            rowNumber: Number(rawAffected.rowNumber) || undefined,
            tabName: typeof rawAffected.tabName === 'string' ? rawAffected.tabName : undefined,
          },
          role: (String(ev.role || 'Student') as ServerMonitorRole),
          countDelta: Number(ev.countDelta) || 1,
          context: {
            stack: typeof rawCtx.stack === 'string' ? rawCtx.stack : undefined,
            httpStatus: Number(rawCtx.httpStatus) || undefined,
            url: typeof rawCtx.url === 'string' ? rawCtx.url : undefined,
            userAgent: typeof rawCtx.userAgent === 'string' ? rawCtx.userAgent : undefined,
            deviceLabel: typeof rawCtx.deviceLabel === 'string' ? rawCtx.deviceLabel : undefined,
            actionContext: typeof rawCtx.actionContext === 'string' ? rawCtx.actionContext : undefined,
            online: typeof rawCtx.online === 'boolean' ? rawCtx.online : undefined,
            extra: typeof rawCtx.extra === 'string' ? rawCtx.extra : undefined,
          },
        });
        ingested++;
      } catch {
        // Never allow a single malformed audit record to crash ingestion
      }
    }
    res.json({ ok: true, ingested });
  });

  app.post('/api/admin/monitoring/clear-resolved', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users', 'view_overview']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const before = monitorAlerts.length;
    const kept = monitorAlerts.filter((a) => a.status !== 'resolved' && a.status !== 'ignored');
    monitorAlerts.length = 0;
    monitorAlerts.push(...kept);
    saveMonitorAlertsToDisk();
    res.json({ ok: true, removed: before - kept.length, remaining: kept.length });
  });

  app.get('/api/admin/monitoring/flags', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users', 'view_overview']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const sorted = sortMonitorAlerts(monitorAlerts);
    res.json({
      ok: true,
      serverNowIST: formatServerIstExact(),
      alerts: sorted.slice(0, 200),
      counts: {
        total: sorted.length,
        critical: sorted.filter((a) => a.severity === 'CRITICAL' && a.status !== 'resolved' && a.status !== 'ignored').length,
        warning: sorted.filter((a) => a.severity === 'WARNING' && a.status !== 'resolved' && a.status !== 'ignored').length,
        unresolved: sorted.filter((a) => a.status === 'open' || a.status === 'investigating').length,
      },
    });
  });

  app.post('/api/admin/monitoring/status', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users', 'view_overview']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const body = (req.body || {}) as { fingerprint?: string; status?: string; note?: string };
    const fp = String(body.fingerprint || '').trim();
    const st = String(body.status || '').trim().toLowerCase() as ServerMonitorStatus;
    if (!fp || !['open', 'investigating', 'resolved', 'ignored'].includes(st)) {
      res.status(400).json({ error: 'Valid fingerprint and status required.' });
      return;
    }
    const match = monitorAlerts.find((a) => a.fingerprint === fp);
    if (!match) {
      res.status(404).json({ error: 'Alert fingerprint not found.' });
      return;
    }
    match.status = st;
    if (body.note !== undefined) {
      match.note = sanitizeServerMonitorText(body.note, 220);
    }
    saveMonitorAlertsToDisk();
    queueMirrorAlertsToSheet([fp]);
    res.json({ ok: true, alert: match });
  });

  app.post('/api/admin/monitoring/audit-now', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions', 'manage_users', 'view_overview']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    let audited = 0;
    for (const hl of sheetState.lastHeaderLockErrors || []) {
      await recordServerMonitorEvent({
        severity: 'CRITICAL',
        category: 'Sheet',
        source: 'header_lock',
        errorCode: 'HEADER_LOCK_MISMATCH',
        summary: `${hl.reason}${hl.missingHeaders.length ? ` [${hl.missingHeaders.join(', ')}]` : ''}`,
        affected: { tabName: hl.tabName },
        role: 'System',
      });
      audited++;
    }
    for (const w of (sheetState.lastHealthWarnings || []).slice(0, 60)) {
      await recordServerMonitorEvent({
        severity: w.severity === 'error' ? 'CRITICAL' : 'WARNING',
        category: 'Sheet',
        source: 'sheet_health_audit',
        errorCode: w.kind.toUpperCase(),
        summary: w.message,
        affected: { tabName: w.tabName, testId: w.testId, rowNumber: w.rowNumber },
        role: 'System',
      });
      audited++;
    }
    res.json({ ok: true, audited, auditedAtIST: formatServerIstExact() });
  });

  // 3) Student: Read own Google-Sheet-granted & redeemed access passes (ALWAYS sorted soonest expiry first)
  app.get('/api/access/my-entitlements', async (req: Request, res: Response) => {
    const user = await verifyOptionalBearer(req);
    if (!user || !user.email) {
      res.status(401).json({ error: 'Please sign in to view your course access.' });
      return;
    }
    const emailLower = user.email.toLowerCase();
    const fromSheet = sheetState.studentAccessRows
      .filter((r) => r.studentEmail.toLowerCase() === emailLower)
      .map(buildStudentAccessView);
    const fromCodes = sheetState.localRedemptions
      .filter((r) => r.userEmail.toLowerCase() === emailLower || r.userId === user.uid)
      .map((r) =>
        buildStudentAccessView({
          id: makeServerDetId('rdm', `${r.code}_${r.userId}`),
          studentEmail: r.userEmail,
          studentName: r.userName,
          scope: r.scope,
          purchasedOn: r.redeemedAt.slice(0, 10),
          expiresAt: r.expiresAt,
          expiresAtMs: r.expiresAtMs,
          isActive: true,
          reminderSent: [],
          source: 'access_pass_code',
        })
      );
    const entitlements = sortStudentAccessAsc([...fromSheet, ...fromCodes]);
    res.json({
      ok: true,
      entitlements,
      lastSyncedAt: sheetState.config.lastSyncedAt,
    });
  });

  // 4) Student: Atomic Access Pass / QR Deep-Link Code Redemption
  app.post('/api/access/redeem-code', redeemCodeRateLimiter, async (req: Request, res: Response) => {
    const user = await verifyOptionalBearer(req);
    if (!user || !user.email) {
      res.status(401).json({ error: 'Please sign in to redeem an access pass code.' });
      return;
    }
    const rawCode = String((req.body as { code?: unknown })?.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '');
    if (rawCode.length < 3 || rawCode.length > 64) {
      res.status(400).json({ error: 'Please enter a valid access pass code.' });
      return;
    }

    const result = await withCodeLock(rawCode, async () => {
      const passRow = sheetState.accessPassRows.find((p) => p.code === rawCode);
      if (!passRow) {
        return { status: 404, body: { error: 'Access pass code not found. Please check and try again.' } };
      }
      if (!passRow.isActive) {
        return { status: 403, body: { error: 'This access pass code has been deactivated.' } };
      }
      if (passRow.expiresAtMs > 0 && passRow.expiresAtMs < Date.now()) {
        return { status: 403, body: { error: `This access pass code expired on ${passRow.expiresAt}.` } };
      }

      const emailLower = user.email!.toLowerCase();
      const existingRedemption = sheetState.localRedemptions.find(
        (r) => r.code === rawCode && (r.userId === user.uid || r.userEmail.toLowerCase() === emailLower)
      );
      if (existingRedemption) {
        const entitlement = buildStudentAccessView({
          id: makeServerDetId('rdm', `${rawCode}_${user.uid}`),
          studentEmail: emailLower,
          studentName: existingRedemption.userName,
          scope: existingRedemption.scope,
          purchasedOn: existingRedemption.redeemedAt.slice(0, 10),
          expiresAt: existingRedemption.expiresAt,
          expiresAtMs: existingRedemption.expiresAtMs,
          isActive: true,
          reminderSent: [],
          source: 'access_pass_code',
        });
        return {
          status: 200,
          body: {
            ok: true,
            alreadyRedeemed: true,
            message: `You already redeemed ${rawCode} for ${passRow.scope}.`,
            entitlement,
          },
        };
      }

      if (passRow.maxUses > 0 && passRow.usedCount >= passRow.maxUses) {
        return {
          status: 409,
          body: { error: 'This access pass code has reached its maximum number of uses.' },
        };
      }

      // Atomic increment
      passRow.usedCount += 1;
      const nowIso = new Date().toISOString();
      const expIso = passRow.expiresAt || '';
      const expMs = passRow.expiresAtMs || 0;
      const userName = emailLower.split('@')[0];

      sheetState.localRedemptions.push({
        code: rawCode,
        userId: user.uid,
        userEmail: emailLower,
        userName,
        scope: passRow.scope,
        redeemedAt: nowIso,
        expiresAt: expIso,
        expiresAtMs: expMs,
      });
      savePersistedSheetState();

      // Best-effort two-way sync to Google Sheet via Apps Script webhook
      void postAppsScriptWebhook({
        action: 'increment_pass_use',
        code: rawCode,
        usedCount: passRow.usedCount,
        studentEmail: emailLower,
        scope: passRow.scope,
        expiresAt: expIso,
      });

      const entitlement = buildStudentAccessView({
        id: makeServerDetId('rdm', `${rawCode}_${user.uid}`),
        studentEmail: emailLower,
        studentName: userName,
        scope: passRow.scope,
        purchasedOn: nowIso.slice(0, 10),
        expiresAt: expIso,
        expiresAtMs: expMs,
        isActive: true,
        reminderSent: [],
        source: 'access_pass_code',
      });

      return {
        status: 200,
        body: {
          ok: true,
          message: `Unlocked ${passRow.scope}${expIso ? ` until ${expIso}` : ''}!`,
          entitlement,
        },
      };
    });

    res.status(result.status).json(result.body);
  });

  // 5) Admin: Auto-Sorted Expiry Overview (Student_Access + Access_Passes)
  app.get('/api/admin/access/overview', sheetsRateLimiter, async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_users', 'view_overview', 'manage_plans']);
    if (!admin) {
      res.status(403).json({ error: 'Admin sign-in required.' });
      return;
    }
    const mergedStudents = sortStudentAccessAsc([
      ...sheetState.studentAccessRows.map(buildStudentAccessView),
      ...sheetState.localRedemptions.map((r) =>
        buildStudentAccessView({
          id: makeServerDetId('rdm', `${r.code}_${r.userId}`),
          studentEmail: r.userEmail,
          studentName: r.userName,
          scope: r.scope,
          purchasedOn: r.redeemedAt.slice(0, 10),
          expiresAt: r.expiresAt,
          expiresAtMs: r.expiresAtMs,
          isActive: true,
          reminderSent: [],
          source: 'access_pass_code',
        })
      ),
    ]);
    const passes = sheetState.accessPassRows.map(buildAccessPassView);
    res.json({
      ok: true,
      config: sheetState.config,
      studentAccess: mergedStudents,
      accessPasses: passes,
      emailConfigured: false,
      lastEmailRunAt: undefined,
      lastSyncedAt: sheetState.config.lastSyncedAt,
      stats: {
        totalActive: mergedStudents.filter(
          (r) => r.status === 'active' || r.status === 'expiring_soon' || r.status === 'expires_today'
        ).length,
        expiringWithin7Days: mergedStudents.filter(
          (r) => r.status === 'expiring_soon' || r.status === 'expires_today'
        ).length,
        expiresToday: mergedStudents.filter((r) => r.status === 'expires_today').length,
        expiredOrRevoked: mergedStudents.filter((r) => r.status === 'expired' || r.status === 'revoked').length,
        activeCodes: passes.filter((p) => p.isActive).length,
      },
    });
  });

  // Expiry reminder email endpoint & background email interval removed;
  // personalized pass-renewal alerts appear directly inside each student's in-app Notifications inbox.

  // Persistent server-side Google Sheets auto-sync loop (keeps linked Sheets live even when browser is closed)
  let isBackgroundSheetSyncRunning = false;
  let lastBackgroundSheetSyncMs = 0;
  let backgroundSheetSyncBackoffUntilMs = 0;
  setInterval(() => {
    if (isBackgroundSheetSyncRunning || Date.now() < backgroundSheetSyncBackoffUntilMs) return;
    if (!sheetState.config.autoSyncEnabled) return;
    if (sheetState.config.autoSyncPausedUntil) {
      const pausedMs = Date.parse(sheetState.config.autoSyncPausedUntil);
      if (Number.isFinite(pausedMs) && pausedMs > Date.now()) return;
    }
    const minIntervalMs = Math.max(60, Number(sheetState.config.autoSyncIntervalSeconds) || 60) * 1000;
    if (Date.now() - lastBackgroundSheetSyncMs < minIntervalMs) return;
    const adminDb = getSafeAdminFirestore();
    if (!adminDb) return;

    isBackgroundSheetSyncRunning = true;
    lastBackgroundSheetSyncMs = Date.now();
    void (async () => {
      try {
        await hydrateSheetConfigFromFirestore('');
        const hasSources =
          Boolean(sheetState.config.sheetUrlOrId?.trim()) ||
          (Array.isArray(sheetState.config.examSources) && sheetState.config.examSources.length > 0);
        if (!hasSources) return;
        const out = await runServerAutoSync({ force: false, dryRun: false, backgroundOnly: true });
        if ((out as { backgroundSkipped?: boolean })?.backgroundSkipped) {
          backgroundSheetSyncBackoffUntilMs = Date.now() + 30 * 60 * 1000;
        }
      } catch {
        backgroundSheetSyncBackoffUntilMs = Date.now() + 5 * 60 * 1000;
      } finally {
        isBackgroundSheetSyncRunning = false;
      }
    })();
  }, 60 * 1000).unref();

  // Public read-only list of exams explicitly created via the Admin Exams button (zero URLs or secrets).
  app.get('/api/catalog/active-exams', async (_req: Request, res: Response) => {
    try {
      if (!Array.isArray(sheetState.config.examSources) || sheetState.config.examSources.length === 0) {
        await hydrateSheetConfigFromFirestore('').catch(() => {});
      }
      const exams = (Array.isArray(sheetState.config.examSources) ? sheetState.config.examSources : [])
        .filter((s) => s && (s.examNodeId || s.label || s.examKey))
        .map((s) => ({
          examNodeId: String(s.examNodeId || '').trim(),
          examKey: String(s.examKey || '').trim(),
          label: String(s.label || s.examKey || '').trim(),
        }));
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, exams });
    } catch {
      res.json({ ok: false, exams: [] });
    }
  });

  // JSON 404 for unknown API routes (never return HTML for mistyped /api/* calls)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // ---------------------------------------------------------------------------
  // 4.5 Search Engine & AI Crawler Endpoints (/robots.txt, /sitemap.xml, /llms*.txt)
  // ---------------------------------------------------------------------------
  const resolvePublicOrigin = (req: Request): string => {
    const configured = process.env.APP_URL?.trim();
    if (configured) {
      try {
        const parsed = new URL(configured);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return parsed.origin;
        }
      } catch {
        // Fall back to validated host header or canonical origin
      }
    }
    const rawProto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim().toLowerCase();
    const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';
    const rawHost = (req.header('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const safeHost = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost) ? rawHost : 'scorevault.web.app';
    return `${proto}://${safeHost}`;
  };

  const escapeHtmlAttr = (str: string): string =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const PRIVATE_NOINDEX_PREFIXES = [
    '/admin',
    '/settings',
    '/profile',
    '/courses',
    '/revision',
    '/runner',
    '/result',
    '/results',
    '/history',
    '/progress',
    '/notifications',
    '/blitz',
    '/analysis',
    '/api',
  ];

  const isPrivateNoIndexPath = (pathname: string): boolean => {
    const lower = (pathname || '/').toLowerCase();
    return PRIVATE_NOINDEX_PREFIXES.some((p) => lower === p || lower.startsWith(`${p}/`));
  };

  const resolveServerSeoForPath = (
    rawPath: string
  ): {
    title: string;
    description: string;
    canonicalPath: string;
    noIndex: boolean;
    heading: string;
  } => {
    const cleanPath = (rawPath.split('?')[0] || '/').replace(/\/+$/, '') || '/';
    const lower = cleanPath.toLowerCase();

    if (isPrivateNoIndexPath(lower)) {
      return {
        title: 'Score Vault Workspace',
        description: 'Personal study and exam workspace on Score Vault.',
        canonicalPath: cleanPath,
        noIndex: true,
        heading: 'Score Vault Study Workspace',
      };
    }

    if (lower === '/passes' || lower === '/pricing') {
      return {
        title: 'Courses & Passes — Banking Exam Test Series Pricing | Score Vault',
        description:
          'Score Vault exam passes in INR: SBI Clerk Pass (₹499), IBPS Clerk Pass (₹499), SBI PO & IBPS PO Pass (₹999), and Banking All-in-One Combo (₹1,499).',
        canonicalPath: lower,
        noIndex: false,
        heading: 'Score Vault Exam Passes & Pricing',
      };
    }

    if (lower === '/exams' || lower === '/explore') {
      return {
        title:
          lower === '/explore'
            ? 'Explore Tracks — Test Series & Active Recall | Score Vault'
            : 'All Competitive Exams — Mock Tests & PYQs | Score Vault',
        description:
          'Browse SBI Clerk, IBPS Clerk, SBI PO, IBPS PO, UPSC CSE & competitive exam mock tests, sectional drills, and PYQs on Score Vault.',
        canonicalPath: lower,
        noIndex: false,
        heading: 'All Competitive Exam Mock Tests & PYQs',
      };
    }

    if (lower === '/active-recall') {
      return {
        title: 'Active Recall Practice | Score Vault',
        description:
          'Sharpen retention with rapid Active Recall practice sheets and drills across Indian competitive exams on Score Vault.',
        canonicalPath: '/active-recall',
        noIndex: false,
        heading: 'Active Recall Practice Drills',
      };
    }

    if (lower === '/rivals' || lower.startsWith('/rivals/')) {
      const handle = lower.startsWith('/rivals/') ? cleanPath.slice('/rivals/'.length).replace(/^@+/, '') : '';
      return {
        title: handle
          ? `@${handle} — Public Rival Profile | Score Vault`
          : 'Rivals & Public Aspirant Profiles | Score Vault',
        description: handle
          ? `View @${handle}'s public competitive exam rating, accuracy stats, and challenge scorecard on Score Vault.`
          : 'Search public aspirant profiles by @username, compare mock accuracy ratings, and connect with study rivals on Score Vault.',
        canonicalPath: cleanPath,
        noIndex: false,
        heading: handle ? `@${handle} — Score Vault Rival Profile` : 'Rivals & Public Aspirant Profiles',
      };
    }

    if (lower === '/planner') {
      return {
        title: 'Score Vault — Page Unavailable',
        description: 'This page is no longer available on Score Vault.',
        canonicalPath: '/',
        noIndex: true,
        heading: 'Score Vault',
      };
    }

    if (lower === '/refer') {
      return {
        title: 'Refer & Earn | Score Vault',
        description: 'Invite fellow banking and competitive exam aspirants to Score Vault and earn referral wallet credits.',
        canonicalPath: '/refer',
        noIndex: false,
        heading: 'Refer & Earn on Score Vault',
      };
    }

    if (lower.startsWith('/exams/') || lower.startsWith('/exam/') || lower.startsWith('/mock-test/') || lower.startsWith('/pyq')) {
      const segments = cleanPath
        .split('/')
        .filter(Boolean)
        .filter((s) => !['exams', 'exam', 'mock-test'].includes(s.toLowerCase()));
      const label =
        segments
          .map((s) =>
            s
              .replace(/[-_]+/g, ' ')
              .replace(/\b\w/g, (c) => c.toUpperCase())
              .replace(/\bSbi\b/g, 'SBI')
              .replace(/\bIbps\b/g, 'IBPS')
              .replace(/\bUpsc\b/g, 'UPSC')
              .replace(/\bCse\b/g, 'CSE')
              .replace(/\bPo\b/g, 'PO')
              .replace(/\bPyq\b/gi, 'PYQ')
          )
          .join(' — ') || 'Competitive Exam';
      return {
        title: `${label} Mock Tests & PYQs | Score Vault`,
        description: `Practice ${label} full-length mock tests, sectional drills, and previous year question papers (PYQs) on Score Vault with real CBT/OMR simulation & analytics.`,
        canonicalPath: cleanPath,
        noIndex: false,
        heading: `${label} Mock Tests & PYQs`,
      };
    }

    if (lower.startsWith('/legal/') || ['/about', '/privacy', '/terms', '/refunds'].includes(lower)) {
      const sec = (lower.startsWith('/legal/') ? lower.slice('/legal/'.length) : lower.slice(1)).replace(/^\//, '');
      const labels: Record<string, string> = {
        about: 'About Us',
        contact: 'Contact Us',
        terms: 'Terms & Conditions',
        privacy: 'Privacy Policy',
        refund: 'Refund & Cancellation Policy',
        refunds: 'Refund & Cancellation Policy',
        grievance: 'Grievance Redressal',
        disclaimer: 'Disclaimer',
      };
      const label = labels[sec] || 'Legal & Policies';
      return {
        title: `${label} | Score Vault`,
        description: `${label} for Score Vault — Independent online competitive exam preparation platform (India).`,
        canonicalPath: cleanPath,
        noIndex: false,
        heading: `Score Vault — ${label}`,
      };
    }

    return {
      title: 'Score Vault — Mock Tests, PYQs & Exam Prep',
      description:
        'Attempt SBI Clerk, IBPS PO & UPSC mock tests, PYQs, TCS iON CBT & OMR papers with time-trap analytics & Mistake Vault on Score Vault.',
      canonicalPath: '/',
      noIndex: false,
      heading: 'Score Vault — Competitive Exam Mock Tests, PYQs & Performance Analytics',
    };
  };

  const slugifyServerSeo = (value: string): string =>
    value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(/-{2,}/g, '-');

  const escapeXml = (str: string): string =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  type LiveSeoEntry = {
    id: string;
    title: string;
    nodeType: 'exam' | 'sub_exam' | 'test';
    parentId: string;
    pathSlug: string;
    isFree?: boolean;
  };
  let liveSeoCache: { expiresAt: number; entries: LiveSeoEntry[] } = {
    expiresAt: 0,
    entries: [],
  };

  const loadLiveCatalogForSeo = async (): Promise<LiveSeoEntry[]> => {
    if (Date.now() < liveSeoCache.expiresAt) return liveSeoCache.entries;
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents:runQuery`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'upscTree' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'isPublished' },
                op: 'EQUAL',
                value: { booleanValue: true },
              },
            },
            limit: 400,
          },
        }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (!resp.ok) {
        liveSeoCache = { expiresAt: Date.now() + 120_000, entries: liveSeoCache.entries };
        return liveSeoCache.entries;
      }

      const rawRows = (await resp.json()) as Array<{
        document?: { name?: string; fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> };
      }>;
      const excludedTags = new Set(['SHEET_CONFIG', 'HUB_BUTTON', 'ACTIVE_RECALL', 'ACTIVE_RECALL_NODE']);
      const nodeMap = new Map<string, { id: string; title: string; nodeType: string; parentId: string; isFree?: boolean }>();

      for (const row of rawRows) {
        const docFields = row.document?.fields;
        if (!docFields) continue;
        const secTag = docFields.sectionTag?.stringValue || '';
        if (excludedTags.has(secTag)) continue;
        const id = docFields.id?.stringValue || row.document?.name?.split('/').pop() || '';
        const title = (docFields.title?.stringValue || '').trim();
        const nodeType = docFields.nodeType?.stringValue || '';
        const parentId = docFields.parentId?.stringValue || '';
        if (!id || !title) continue;
        if (parentId === 'active_recall_vault' || parentId === 'hub_buttons_root') continue;
        nodeMap.set(id, {
          id,
          title,
          nodeType,
          parentId,
          isFree: docFields.isFree?.booleanValue !== false,
        });
      }

      const entries: LiveSeoEntry[] = [];
      for (const item of nodeMap.values()) {
        if (item.nodeType !== 'exam' && item.nodeType !== 'sub_exam' && item.nodeType !== 'test') continue;
        if (item.nodeType === 'test') {
          entries.push({
            id: item.id,
            title: item.title,
            nodeType: 'test',
            parentId: item.parentId,
            pathSlug: `/mock-test/${slugifyServerSeo(item.title) || item.id}`,
            isFree: item.isFree,
          });
        } else {
          const chain: string[] = [];
          const seen = new Set<string>();
          let cur: typeof item | undefined = item;
          while (cur && !seen.has(cur.id)) {
            seen.add(cur.id);
            if (cur.nodeType === 'board') break;
            chain.unshift(slugifyServerSeo(cur.title) || cur.id);
            cur = cur.parentId ? nodeMap.get(cur.parentId) : undefined;
          }
          if (chain.length > 0) {
            entries.push({
              id: item.id,
              title: item.title,
              nodeType: item.nodeType,
              parentId: item.parentId,
              pathSlug: `/exams/${chain.join('/')}`,
            });
          }
        }
      }

      liveSeoCache = { expiresAt: Date.now() + 600_000, entries };
      return entries;
    } catch {
      liveSeoCache = { expiresAt: Date.now() + 120_000, entries: liveSeoCache.entries };
      return liveSeoCache.entries;
    }
  };

  const injectServerSeoIntoHtml = (html: string, reqPath: string, activeOrigin = 'https://scorevault.web.app'): string => {
    const seo = resolveServerSeoForPath(reqPath);
    const canonicalBase = (activeOrigin || 'https://scorevault.web.app').replace(/\/+$/, '');
    const shareOrigin = canonicalBase;
    const canonicalUrl = `${canonicalBase}${seo.canonicalPath === '/' ? '/' : seo.canonicalPath}`;
    const robotsContent = seo.noIndex
      ? 'noindex, nofollow'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
    const safeTitle = escapeHtmlAttr(seo.title);
    const safeDesc = escapeHtmlAttr(seo.description);
    const safeCanon = escapeHtmlAttr(canonicalUrl);
    const safeHeading = escapeHtmlAttr(seo.heading);
    const safeOgPoster = escapeHtmlAttr(`${shareOrigin}/og-image.jpg`);
    const safeOgSquare = escapeHtmlAttr(`${shareOrigin}/og-square.jpg`);

    const routeJsonLd = seo.noIndex
      ? ''
      : (() => {
          const lower = seo.canonicalPath.toLowerCase();
          const baseOrg = {
            '@type': ['Organization', 'EducationalOrganization'],
            name: 'Score Vault',
            url: `${canonicalBase}/`,
            logo: `${canonicalBase}/pwa-512x512.png`,
            email: 'scorevault47@gmail.com',
            areaServed: 'IN',
          };
          const breadcrumbItems = [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${canonicalBase}/` },
          ];
          if (seo.canonicalPath !== '/') {
            const parts = seo.canonicalPath.split('/').filter(Boolean);
            let acc = '';
            parts.forEach((part, idx) => {
              acc += `/${part}`;
              const label = part
                .replace(/[-_]+/g, ' ')
                .replace(/\b\w/g, (c) => c.toUpperCase())
                .replace(/\bSbi\b/g, 'SBI')
                .replace(/\bIbps\b/g, 'IBPS')
                .replace(/\bUpsc\b/g, 'UPSC')
                .replace(/\bCse\b/g, 'CSE')
                .replace(/\bPo\b/g, 'PO')
                .replace(/\bPyq\b/gi, 'PYQ');
              breadcrumbItems.push({
                '@type': 'ListItem',
                position: idx + 2,
                name: label,
                item: `${canonicalBase}${acc}`,
              });
            });
          }
          const breadcrumbLd = {
            '@type': 'BreadcrumbList',
            itemListElement: breadcrumbItems,
          };

          if (lower.startsWith('/mock-test/')) {
            return JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                baseOrg,
                breadcrumbLd,
                {
                  '@type': 'Quiz',
                  name: seo.heading,
                  description: seo.description,
                  educationalUse: 'Exam Preparation',
                  inLanguage: ['en', 'hi'],
                  url: canonicalUrl,
                  provider: baseOrg,
                },
              ],
            });
          }
          if (lower.startsWith('/exams/') || lower.startsWith('/exam/')) {
            return JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                baseOrg,
                breadcrumbLd,
                {
                  '@type': 'Course',
                  name: seo.heading,
                  description: seo.description,
                  inLanguage: ['en', 'hi'],
                  url: canonicalUrl,
                  provider: baseOrg,
                  offers: {
                    '@type': 'AggregateOffer',
                    priceCurrency: 'INR',
                    lowPrice: '0',
                    highPrice: '1499',
                  },
                },
              ],
            });
          }
          if (lower === '/passes' || lower === '/pricing') {
            return JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                baseOrg,
                breadcrumbLd,
                {
                  '@type': 'OfferCatalog',
                  name: 'Score Vault Exam Passes',
                  url: canonicalUrl,
                  itemListElement: [
                    { '@type': 'Offer', name: 'SBI Clerk Pass (180 Days)', price: '499', priceCurrency: 'INR', availability: 'https://schema.org/InStock', url: canonicalUrl },
                    { '@type': 'Offer', name: 'IBPS Clerk Pass (180 Days)', price: '499', priceCurrency: 'INR', availability: 'https://schema.org/InStock', url: canonicalUrl },
                    { '@type': 'Offer', name: 'SBI PO & IBPS PO Pass (180 Days)', price: '999', priceCurrency: 'INR', availability: 'https://schema.org/InStock', url: canonicalUrl },
                    { '@type': 'Offer', name: 'Banking All-in-One Combo (365 Days)', price: '1499', priceCurrency: 'INR', availability: 'https://schema.org/InStock', url: canonicalUrl },
                  ],
                },
              ],
            });
          }
          if (lower === '/exams' || lower === '/explore') {
            return JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                baseOrg,
                breadcrumbLd,
                {
                  '@type': 'CollectionPage',
                  name: seo.heading,
                  description: seo.description,
                  url: canonicalUrl,
                  isPartOf: { '@type': 'WebSite', name: 'Score Vault', url: `${canonicalBase}/` },
                },
              ],
            });
          }
          if (lower.startsWith('/rivals/')) {
            return JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                baseOrg,
                breadcrumbLd,
                {
                  '@type': 'ProfilePage',
                  name: seo.heading,
                  description: seo.description,
                  url: canonicalUrl,
                },
              ],
            });
          }
          if (seo.canonicalPath !== '/') {
            return JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                baseOrg,
                breadcrumbLd,
                {
                  '@type': 'WebPage',
                  name: seo.heading,
                  description: seo.description,
                  url: canonicalUrl,
                  isPartOf: { '@type': 'WebSite', name: 'Score Vault', url: `${canonicalBase}/` },
                },
              ],
            });
          }
          return '';
        })();

    let out = html
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="description" content="${safeDesc}" />`
      )
      .replace(
        /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="robots" content="${robotsContent}" />`
      )
      .replace(
        /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
        `<link rel="canonical" href="${safeCanon}" />`
      )
      .replace(
        /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:title" content="${safeTitle}" />`
      )
      .replace(
        /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:description" content="${safeDesc}" />`
      )
      .replace(
        /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:url" content="${safeCanon}" />`
      )
      .replace(
        /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:title" content="${safeTitle}" />`
      )
      .replace(
        /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:description" content="${safeDesc}" />`
      )
      .replace(/https:\/\/scorevault\.web\.app\/og-image\.jpg/g, safeOgPoster)
      .replace(/https:\/\/scorevault\.web\.app\/og-square\.jpg/g, safeOgSquare)
      .replace(
        /<meta\s+itemprop="name"\s+content="[^"]*"\s*\/?>/i,
        `<meta itemprop="name" content="${safeTitle}" />`
      )
      .replace(
        /<meta\s+itemprop="description"\s+content="[^"]*"\s*\/?>/i,
        `<meta itemprop="description" content="${safeDesc}" />`
      )
      .replace(/<h1>[\s\S]*?<\/h1>/i, `<h1>${safeHeading}</h1>`);

    if (routeJsonLd) {
      out = out.replace(
        /<script\s+id="sv-static-seo-jsonld"[^>]*>[\s\S]*?<\/script>/i,
        `<script id="sv-static-seo-jsonld" type="application/ld+json">${routeJsonLd}</script>`
      );
    }
    return out;
  };

  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const allowRules = [
      'Allow: /',
      'Allow: /explore',
      'Allow: /exams',
      'Allow: /mock-test/',
      'Allow: /active-recall',
      'Allow: /pricing',
      'Allow: /passes',
      'Allow: /rivals',
      'Allow: /refer',
      'Allow: /about',
      'Allow: /privacy',
      'Allow: /terms',
      'Allow: /refunds',
      'Allow: /legal/',
      'Allow: /llms.txt',
      'Allow: /llms-full.txt',
      'Allow: /ai-catalog.json',
    ].join('\n');
    const disallowRules = [
      'Disallow: /admin',
      'Disallow: /settings',
      'Disallow: /profile',
      'Disallow: /courses',
      'Disallow: /revision',
      'Disallow: /runner',
      'Disallow: /result',
      'Disallow: /results',
      'Disallow: /notifications',
      'Disallow: /api/',
    ].join('\n');
    const crawlers = [
      '*',
      'Googlebot',
      'Bingbot',
      'OAI-SearchBot',
      'GPTBot',
      'ChatGPT-User',
      'PerplexityBot',
      'ClaudeBot',
      'Claude-SearchBot',
      'Claude-User',
      'Google-Extended',
      'Applebot',
      'DuckAssistBot',
      'MistralAI-User',
      'Amazonbot',
      'Meta-ExternalAgent',
    ];
    const socialBots = ['facebookexternalhit', 'Twitterbot', 'TelegramBot', 'WhatsApp', 'LinkedInBot', 'Discordbot'];
    const blocks = [
      ...crawlers.map((ua, idx) =>
        `User-agent: ${ua}\n${idx === 0 ? allowRules : 'Allow: /'}\n${disallowRules}`
      ),
      ...socialBots.map((ua) => `User-agent: ${ua}\nAllow: /`),
    ].join('\n\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      `# Score Vault — Search, Social & AI Crawler Access Policy\n${blocks}\n\nSitemap: ${origin}/sitemap.xml\n# LLMs Summary: ${origin}/llms.txt\n# Extended AI Reference: ${origin}/llms-full.txt\n# Machine-Readable AI Catalog: ${origin}/ai-catalog.json\n`
    );
  });

  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const today = new Date().toISOString().slice(0, 10);
    const distSitemapPath = path.resolve(__dirname, 'dist', 'sitemap.xml');
    const publicSitemapPath = path.resolve(__dirname, 'public', 'sitemap.xml');
    const sourcePath = fs.existsSync(distSitemapPath)
      ? distSitemapPath
      : fs.existsSync(publicSitemapPath)
      ? publicSitemapPath
      : null;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');

    const liveEntries = await loadLiveCatalogForSeo();
    const liveUrlBlocks = liveEntries.map((entry) => {
      const priority = entry.nodeType === 'exam' ? '0.92' : entry.nodeType === 'sub_exam' ? '0.88' : '0.82';
      return `  <url>\n    <loc>${escapeXml(`${origin}${entry.pathSlug}`)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
    });

    if (sourcePath) {
      const rawXml = fs.readFileSync(sourcePath, 'utf8');
      const baseXml =
        origin === 'https://scorevault.web.app'
          ? rawXml
          : rawXml.replace(/https:\/\/scorevault\.web\.app/g, origin);
      const uniqueExtra = liveUrlBlocks.filter((block) => {
        const locMatch = block.match(/<loc>(.*?)<\/loc>/);
        return locMatch ? !baseXml.includes(`<loc>${locMatch[1]}</loc>`) : false;
      });
      const finalXml =
        uniqueExtra.length > 0
          ? baseXml.replace(/<\/urlset>\s*$/i, `${uniqueExtra.join('\n')}\n</urlset>\n`)
          : baseXml;
      res.send(finalXml);
      return;
    }

    const fallbackRoutes = [
      { path: '/', changefreq: 'daily', priority: '1.0' },
      { path: '/explore', changefreq: 'weekly', priority: '0.9' },
      { path: '/exams', changefreq: 'daily', priority: '0.95' },
      { path: '/active-recall', changefreq: 'weekly', priority: '0.82' },
      { path: '/pricing', changefreq: 'weekly', priority: '0.95' },
      { path: '/passes', changefreq: 'weekly', priority: '0.95' },
      { path: '/rivals', changefreq: 'daily', priority: '0.85' },
    ];
    const baseUrls = fallbackRoutes.map(
      (r) => `  <url>\n    <loc>${escapeXml(`${origin}${r.path}`)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`
    );
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...baseUrls, ...liveUrlBlocks].join('\n')}\n</urlset>\n`
    );
  });

  const serveLlmsFile = (filename: string) => async (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const distFile = path.resolve(__dirname, 'dist', filename);
    const publicFile = path.resolve(__dirname, 'public', filename);
    const targetPath = fs.existsSync(distFile) ? distFile : publicFile;
    if (!fs.existsSync(targetPath)) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    let body =
      origin === 'https://scorevault.web.app'
        ? raw
        : raw.replace(/https:\/\/scorevault\.web\.app/g, origin);

    const liveEntries = await loadLiveCatalogForSeo();
    if (liveEntries.length > 0) {
      const lines = liveEntries.slice(0, 120).map((entry) => {
        const tag =
          entry.nodeType === 'exam'
            ? 'Exam'
            : entry.nodeType === 'sub_exam'
            ? 'Sub-Exam'
            : entry.isFree
            ? 'Free Mock Test'
            : 'Mock Test';
        return `- [${entry.title}](${origin}${entry.pathSlug}) (${tag})`;
      });
      body += `\n\n## Live Published Exams & Mock Tests\n${lines.join('\n')}\n`;
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.send(body);
  };

  app.get('/llms.txt', serveLlmsFile('llms.txt'));
  app.get('/llms-full.txt', serveLlmsFile('llms-full.txt'));

  const serveAiCatalog = async (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const liveEntries = await loadLiveCatalogForSeo();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({
      schemaVersion: '1.0',
      name: 'Score Vault',
      description:
        'Independent Indian competitive exam preparation platform offering SBI Clerk, IBPS Clerk, SBI PO, IBPS PO & UPSC CSE mock tests, PYQs, CBT & OMR simulation, sectioned post-test analytics, and Mistake Vault.',
      url: `${origin}/`,
      region: 'IN',
      languages: ['en', 'hi'],
      supportEmail: 'scorevault47@gmail.com',
      disclaimer:
        'Score Vault is an independent educational platform and is not affiliated with SBI, IBPS, UPSC, or any government body.',
      discovery: {
        sitemap: `${origin}/sitemap.xml`,
        llmsTxt: `${origin}/llms.txt`,
        llmsFullTxt: `${origin}/llms-full.txt`,
        robotsTxt: `${origin}/robots.txt`,
      },
      features: [
        'TCS iON / IBPS style CBT and Calm Warm-Paper exam interfaces',
        'UPSC Prelims booklet + Digital OMR sheet simulation',
        'Sectioned post-test analysis (Overview, Sections, Time & Traps, Solutions)',
        'Negative-Mark Leakage Meter, Confidence Calibration, and 4-Quadrant Time-Trap Matrix',
        'Configurable retake flow (Result / Retake) with attempt limits',
        'Active Recall practice drills and Mistake Vault',
        'Personalized in-app Notifications (no renewal email spam)',
      ],
      passes: [
        { name: 'SBI Clerk Pass', priceINR: 499, validityDays: 180, url: `${origin}/passes` },
        { name: 'IBPS Clerk Pass', priceINR: 499, validityDays: 180, url: `${origin}/passes` },
        { name: 'SBI PO & IBPS PO Pass', priceINR: 999, validityDays: 180, url: `${origin}/passes` },
        { name: 'Banking All-in-One Combo', priceINR: 1499, validityDays: 365, url: `${origin}/passes` },
      ],
      paymentMethods: ['UPI QR', 'Razorpay'],
      publicPages: [
        { title: 'Home', url: `${origin}/` },
        { title: 'Explore Tracks', url: `${origin}/explore` },
        { title: 'All Exams', url: `${origin}/exams` },
        { title: 'SBI Clerk Mock Tests & PYQs', url: `${origin}/exams/sbi-clerk` },
        { title: 'IBPS Clerk Mock Tests & PYQs', url: `${origin}/exams/ibps-clerk` },
        { title: 'SBI PO Mock Tests & PYQs', url: `${origin}/exams/sbi-po` },
        { title: 'IBPS PO Mock Tests & PYQs', url: `${origin}/exams/ibps-po` },
        { title: 'UPSC CSE Mock Tests & PYQs', url: `${origin}/exams/upsc-cse` },
        { title: 'Courses & Passes', url: `${origin}/passes` },
        { title: 'Active Recall', url: `${origin}/active-recall` },
        { title: 'Rivals', url: `${origin}/rivals` },
        { title: 'Refer & Earn', url: `${origin}/refer` },
      ],
      liveCatalog: liveEntries.slice(0, 120).map((entry) => ({
        title: entry.title,
        type: entry.nodeType,
        isFree: entry.nodeType === 'test' ? Boolean(entry.isFree) : undefined,
        url: `${origin}${entry.pathSlug}`,
      })),
      faqs: [
        {
          q: 'Which exams are supported on Score Vault?',
          a: 'SBI Clerk, IBPS Clerk, SBI PO, IBPS PO, UPSC CSE, and additional competitive exams synced live.',
        },
        {
          q: 'How are pass renewal reminders delivered?',
          a: 'Renewal and expiry alerts are shown privately inside each signed-in student’s in-app Notifications inbox (For You tab), not via email.',
        },
        {
          q: 'Can students retake a completed mock test?',
          a: 'Yes. Completed tests display Result / Retake up to the admin-configured attempt limit (default 3 attempts).',
        },
      ],
    });
  };
  app.get('/ai-catalog.json', serveAiCatalog);
  app.get('/.well-known/ai-catalog.json', serveAiCatalog);

  // ---------------------------------------------------------------------------
  // 5. Mount Vite Dev Middlewares OR Production Static Bundle
  // ---------------------------------------------------------------------------
  // Always serve /sw.js with no-cache so service worker updates apply immediately
  app.use('/sw.js', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  // Attach X-Robots-Tag & AI discovery Link headers on HTML page navigations
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      !req.path.startsWith('/api') &&
      !req.path.includes('.')
    ) {
      const origin = resolvePublicOrigin(req);
      res.setHeader(
        'X-Robots-Tag',
        isPrivateNoIndexPath(req.path)
          ? 'noindex, nofollow'
          : 'index, follow, max-image-preview:large, max-snippet:-1'
      );
      res.setHeader(
        'Link',
        `<${origin}/llms.txt>; rel="alternate"; type="text/plain", <${origin}/llms-full.txt>; rel="alternate"; type="text/plain", <${origin}/ai-catalog.json>; rel="alternate"; type="application/json"`
      );
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const cachedDistIndexPath = path.join(distDir, 'index.html');
    const cachedDistHtml = fs.existsSync(cachedDistIndexPath)
      ? fs.readFileSync(cachedDistIndexPath, 'utf8')
      : '';
    app.use(
      express.static(distDir, {
        maxAge: '7d',
        etag: true,
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.endsWith('og-image.jpg') || filePath.endsWith('og-square.jpg')) {
            res.setHeader('Cache-Control', 'public, max-age=86400');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('X-Content-Type-Options', 'nosniff');
          } else if (
            filePath.includes(`${path.sep}assets${path.sep}`) &&
            /-[a-zA-Z0-9_-]{6,}\.(js|css|woff2?|svg|png|webp)$/i.test(filePath)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      if (cachedDistHtml) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(injectServerSeoIntoHtml(cachedDistHtml, req.path, resolvePublicOrigin(req)));
        return;
      }
      res.sendFile(cachedDistIndexPath);
    });
  }

  // Global Express error handler (catches malformed JSON and unexpected errors safely)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    console.error(`Unhandled server error on ${req.method} ${req.path}:`, err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
    }
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Score Vault full-stack server running on http://0.0.0.0:${PORT}`);
  });

  // Tune HTTP keep-alive & timeouts above Cloud Run's 60s load-balancer idle timeout
  // to prevent 502 connection reset storms under 500+ concurrent users.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = process.env.NODE_ENV === 'production' ? 30_000 : 120_000;
  server.maxHeadersCount = 100;

  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error('Score Vault HTTP server error:', err);
    if (err.code === 'EADDRINUSE') {
      process.exit(1);
    }
  });

  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled promise rejection (guarded):', reason);
  });
  process.on('uncaughtException', (err: NodeJS.ErrnoException) => {
    console.error('Uncaught server exception (guarded):', err);
    if (err?.code === 'EADDRINUSE' || err?.code === 'EACCES') {
      process.exit(1);
    }
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, closing Score Vault server cleanly...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

void startServer();
