import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import * as webPush from 'web-push';
import nodemailer from 'nodemailer';
import Razorpay from 'razorpay';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase projectId & databaseId (verifyIdToken, AppCheck verifyToken & caller-token REST require NO IAM)
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
  projectId: string;
  firestoreDatabaseId?: string;
};
const FIRESTORE_DB_ID = firebaseConfig.firestoreDatabaseId || '(default)';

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
  return (
    process.env.ENFORCE_APP_CHECK === 'true' ||
    Boolean(process.env.VITE_RECAPTCHA_SITE_KEY?.trim())
  );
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

const weakPracticeRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: buildRateLimitKey,
  message: {
    error: 'Too many weak-area drill requests. Please wait a few minutes before generating another drill.',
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
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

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

async function listSubcollectionDocsAsCaller(
  parentCollection: string,
  parentId: string,
  subcollection: string,
  idToken: string,
  maxDocs = 1200
): Promise<Record<string, unknown>[]> {
  const safeParent = parentCollection.replace(/[^a-zA-Z0-9_]/g, '');
  const safeSub = subcollection.replace(/[^a-zA-Z0-9_]/g, '');
  if (!safeParent || !safeSub || !parentId || parentId.includes('/') || parentId.includes('..')) {
    return [];
  }
  const results: Record<string, unknown>[] = [];
  let pageToken = '';
  const baseUrl = `${getFirestoreDocumentsBaseUrl()}/${safeParent}/${encodeURIComponent(
    parentId
  )}/${safeSub}`;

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
        documents?: Array<{ fields?: Record<string, FirestoreRestValue> }>;
        nextPageToken?: string;
      };
      for (const docItem of json.documents || []) {
        if (!docItem.fields) continue;
        const decoded: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(docItem.fields)) {
          decoded[k] = decodeFirestoreValue(v);
        }
        results.push(decoded);
      }
      if (!json.nextPageToken) break;
      pageToken = json.nextPageToken;
    } catch {
      break;
    }
  }
  return results;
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
const vapidSubject = (process.env.VAPID_SUBJECT || 'mailto:support@scorevault.in').trim();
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

async function commitFirestoreWritesAsCaller(
  writes: Array<Record<string, unknown>>,
  idToken: string
): Promise<{ ok: boolean; error?: string }> {
  if (writes.length === 0) return { ok: true };
  const url = `${getFirestoreDocumentsBaseUrl()}:commit`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    return { ok: false, error: `Firestore commit failed (${resp.status}): ${errText.slice(0, 260)}` };
  }
  return { ok: true };
}

function normalizePromptKey(prompt: string): string {
  return prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 160);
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
): Promise<{ uid: string; email: string; rawToken: string } | null> {
  const user = await verifyOptionalBearer(req);
  if (!user || !user.email || !user.emailVerified) return null;
  const emailLower = user.email.toLowerCase();
  const allowed = getConfiguredAdminEmails();
  if (allowed.has(emailLower)) {
    return { uid: user.uid, email: user.email, rawToken: user.rawToken };
  }

  // Check delegated multi-level admin_hierarchy doc using caller's own verified token
  const member = await fetchFirestoreDocAsCaller('admin_hierarchy', emailLower, user.rawToken);
  if (!member) {
    // Built-in Co-Owner (prajwal.gkvk@gmail.com) is active by default unless explicitly deactivated by Ultimate Owner
    if (emailLower === BOOTSTRAP_CO_OWNER_EMAIL.toLowerCase()) {
      return { uid: user.uid, email: user.email, rawToken: user.rawToken };
    }
    return null;
  }
  if (member.isActive !== true) return null;
  if (member.level === 0) {
    return { uid: user.uid, email: user.email, rawToken: user.rawToken };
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
  return { uid: user.uid, email: user.email, rawToken: user.rawToken };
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
    description: 'ScoreVault Monthly Starter Subscription (AutoPay)',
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
    description: 'ScoreVault Monthly Pro All-Access Subscription (AutoPay)',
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
    description: 'ScoreVault Quarterly Pro All-Access Subscription (Every 3 Months)',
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
const GRACE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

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
      name: `ScoreVault ${plan.name}`,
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
    return getAdminFirestore(adminApp, FIRESTORE_DB_ID);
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

async function generateWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Do not burn 30s+ retrying hard 503/overload/auth errors when a fallback model is available
      if (/503|service_unavailable|high demand|overloaded|403|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg)) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600 * attempt));
      }
    }
  }
  throw lastError;
}

// Short circuit-breaker when gemini-4-hydrogen reports temporary 503 high-demand spikes
let hydrogenCooldownUntilMs = 0;

function isTransientCapacityOrTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status =
    typeof err === 'object' && err !== null
      ? Number((err as { status?: number; statusCode?: number }).status ?? (err as { statusCode?: number }).statusCode ?? 0)
      : 0;
  return (
    status === 503 ||
    status === 429 ||
    status === 504 ||
    status === 500 ||
    /503|504|429|service_unavailable|high demand|overloaded|timed out|timeout|aborted|fetch failed/i.test(msg)
  );
}

function withHardTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`));
      }, ms);
    }),
  ]);
}

function getFastGeminiClient(timeoutMs = 22000): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiErrorForUser(err: unknown, fallback = 'AI generation failed. Please retry.'): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  let extracted = raw.trim();

  // Attempt to unwrap JSON error payloads like {"error":{"code":503,"message":"..."}}
  const jsonStart = extracted.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(extracted.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
        message?: string;
      };
      const innerMsg = parsed?.error?.message || parsed?.message;
      if (typeof innerMsg === 'string' && innerMsg.trim()) {
        extracted = innerMsg.trim();
      }
    } catch {
      // Keep original text if not valid JSON
    }
  }

  if (
    /503|UNAVAILABLE|high demand|overloaded|temporarily unavailable|service unavailable/i.test(raw) ||
    /high demand|overloaded/i.test(extracted)
  ) {
    return 'Gemini AI is temporarily busy due to high demand. Please retry in a few seconds.';
  }
  if (/429|RESOURCE_EXHAUSTED|rate limit|quota/i.test(raw)) {
    return 'AI rate limit reached momentarily. Please wait a few seconds and retry.';
  }
  if (/timed out|timeout|ETIMEDOUT|ECONNRESET|AbortError/i.test(raw)) {
    return 'AI generation timed out under heavy load. Please retry or use a smaller batch (5–10 questions).';
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(raw)) {
    return 'Server Gemini API key is invalid or lacks permission.';
  }
  if (!extracted || extracted.startsWith('{')) {
    return fallback;
  }
  return extracted.slice(0, 220);
}

/**
 * Runs a structured JSON Interactions API request with hard per-attempt timeouts
 * and instant failover from gemini-4-hydrogen to gemini-3.5-flash-lite whenever
 * upstream capacity spikes occur—preventing reverse-proxy HTTP 502 timeouts.
 */
async function createStructuredJsonWithFailover(params: {
  input: string;
  systemInstruction: string;
  schema: Record<string, unknown>;
  preferFast?: boolean;
}): Promise<{ text: string; model: string }> {
  const now = Date.now();
  const hydrogenHealthy = now >= hydrogenCooldownUntilMs;

  const plan: Array<{
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
    thinkingLevel: 'low' | 'minimal';
    timeoutMs: number;
  }> =
    params.preferFast || !hydrogenHealthy
      ? [
          { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 24000 },
          { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 22000 },
        ]
      : [
          { model: 'gemini-4-hydrogen', thinkingLevel: 'low', timeoutMs: 15000 },
          { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 22000 },
          { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal', timeoutMs: 20000 },
        ];

  let lastErr: unknown = null;

  for (let i = 0; i < plan.length; i += 1) {
    const step = plan[i];
    const client = getFastGeminiClient(step.timeoutMs);
    if (!client) {
      throw new Error('GEMINI_API_KEY is not configured on the server.');
    }
    try {
      const interaction = await withHardTimeout(
        client.interactions.create({
          model: step.model,
          input: params.input,
          system_instruction: params.systemInstruction,
          store: false,
          generation_config: {
            thinking_level: step.thinkingLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
        }),
        step.timeoutMs + 1500,
        step.model
      );
      const text = (interaction.output_text ?? '').trim();
      if (text) {
        return { text, model: step.model };
      }
      throw new Error(`${step.model} returned an empty response.`);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isHardAuth =
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('403');
      if (isHardAuth) throw err;

      if (step.model === 'gemini-4-hydrogen' && isTransientCapacityOrTimeoutError(err)) {
        hydrogenCooldownUntilMs = Date.now() + 90_000;
      }
      if (i < plan.length - 1) {
        const delayMs = step.model === 'gemini-3.5-flash-lite' ? 850 : 250;
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('AI generation failed. Please retry.');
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
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(self)');
    next();
  });

  // ---------------------------------------------------------------------------
  // 0. Health Check (Cloud Run readiness / liveness)
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'scorevault',
      domain: 'scorevault.in',
      razorpayConfigured: isRazorpayConfigured(),
      aiConfigured: Boolean(getGeminiClient()),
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

      if (processedWebhookEventIds.has(eventId)) {
        res.status(200).json({ received: true, verified: true, duplicate: true, eventId });
        return;
      }

      const adminDb = getSafeAdminFirestore();
      if (adminDb) {
        try {
          const evtRef = adminDb.collection('webhook_events').doc(sanitizeIdForFirestore(eventId, 'evt'));
          const evtSnap = await evtRef.get();
          if (evtSnap.exists) {
            processedWebhookEventIds.set(eventId, nowMs);
            res.status(200).json({ received: true, verified: true, duplicate: true, eventId });
            return;
          }
          await evtRef.set({
            eventId,
            event: eventName,
            processedAt: nowMs,
          });
        } catch {
          // Non-fatal on environments without Admin IAM; in-memory dedupe still guards replays
        }
      }
      processedWebhookEventIds.set(eventId, nowMs);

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
            console.warn('Webhook Firestore sync skipped (no IAM):', err instanceof Error ? err.message : err);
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
            await adminDb.collection('subscriptions').doc(subId).set(
              {
                status: mappedStatus,
                ...(periodEndMs ? { currentPeriodEnd: periodEndMs } : {}),
                graceUntil: null,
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

      // 1E. payment.refunded -> mark payment refunded and log refund ID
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
            await adminDb.collection('payments').doc(targetPaymentId).set(
              {
                status: isPartial ? 'partially_refunded' : 'refunded',
                refundId,
                refundedAmountPaise: refundAmountPaise,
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

      res.status(200).json({ received: true, verified: true, event: eventName, eventId });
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

      const {
        planId,
        razorpaySubscriptionId,
        razorpayPaymentId,
        razorpaySignature,
      } = req.body as {
        planId?: string;
        razorpaySubscriptionId?: string;
        razorpayPaymentId?: string;
        razorpaySignature?: string;
      };

      const plan = typeof planId === 'string' ? SERVER_BILLING_PLANS[planId.trim()] : undefined;
      if (!plan || !razorpaySubscriptionId || !razorpayPaymentId) {
        res.status(400).json({ error: 'Missing required subscription verification fields.' });
        return;
      }

      // Cryptographically verify Razorpay Subscription Checkout signature when secret is configured
      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
      if (keySecret && razorpaySignature && !razorpaySubscriptionId.startsWith('sub_test_')) {
        const expected = crypto
          .createHmac('sha256', keySecret)
          .update(`${razorpayPaymentId}|${razorpaySubscriptionId}`)
          .digest('hex');
        if (!timingSafeHexEqual(expected, razorpaySignature)) {
          res.status(401).json({ error: 'Invalid Razorpay subscription signature.' });
          return;
        }
      }

      const nowMs = Date.now();
      const periodEndMs = nowMs + plan.validityDays * 24 * 60 * 60 * 1000;
      const safeSubId = sanitizeIdForFirestore(razorpaySubscriptionId, 'sub');
      const safePayId = sanitizeIdForFirestore(razorpayPaymentId, 'pay');

      const commitResult = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                id: safeSubId,
                userId: user.uid,
                uid: user.uid,
                userEmail: (user.email || '').slice(0, 200),
                razorpaySubscriptionId,
                razorpayPaymentId,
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
                razorpayPaymentId,
                razorpaySubscriptionId,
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
                status: 'captured',
                webhookEventId: '',
                createdAt: nowMs,
              }),
            },
          },
        ],
        user.rawToken
      );

      if (!commitResult.ok) {
        res.status(500).json({ error: commitResult.error || 'Could not persist verified subscription.' });
        return;
      }

      res.json({
        verified: true,
        subscriptionId: razorpaySubscriptionId,
        paymentId: razorpayPaymentId,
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
      const { planId, planTitle, amountINR } = req.body as {
        planId?: string;
        planTitle?: string;
        amountINR?: number;
      };
      const cleanAmountINR = Math.max(1, Math.min(250000, Math.round(Number(amountINR) || 0)));
      if (!planId || cleanAmountINR <= 0) {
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
              planId: String(planId).slice(0, 80),
              planTitle: String(planTitle || 'Exam Pack').slice(0, 80),
              billingType: 'one_time',
            },
          });
          res.json({
            order_id: String((order as { id?: string })?.id || ''),
            key_id: keyId,
            amountPaise,
            currency: 'INR',
            mode: 'razorpay_order',
          });
          return;
        }

        res.json({
          order_id: '',
          key_id: keyId,
          amountPaise,
          currency: 'INR',
          mode: 'razorpay_test_direct',
        });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to create Razorpay order.',
        });
      }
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
        message: 'AutoPay cancelled. Your access stays active until the current billing cycle ends.',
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
      const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users', 'view_overview']);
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

      const commitRes = await commitFirestoreWritesAsCaller(
        [
          {
            update: {
              name: getFirestoreDocResourceName(`subscriptions/${safeSubId}`),
              fields: encodeDocumentFields({
                ...existing,
                status: 'paused',
                updatedAt: Date.now(),
              }),
            },
          },
        ],
        admin.rawToken
      );
      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Failed to save paused state.' });
        return;
      }
      res.json({ ok: true, status: 'paused', message: 'Subscription paused successfully.' });
    }
  );

  app.post(
    '/api/admin/payments/subscriptions/:subscriptionId/resume',
    async (req: Request, res: Response) => {
      const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users', 'view_overview']);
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
                updatedAt: nowMs,
              }),
            },
          },
        ],
        admin.rawToken
      );
      if (!commitRes.ok) {
        res.status(500).json({ error: commitRes.error || 'Failed to save active state.' });
        return;
      }
      res.json({ ok: true, status: 'active', message: 'Subscription resumed successfully.' });
    }
  );

  app.post(
    '/api/admin/payments/subscriptions/:subscriptionId/cancel',
    async (req: Request, res: Response) => {
      const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users', 'view_overview']);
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
                graceUntil: null,
                updatedAt: nowMs,
              }),
            },
          },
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
        message: cancelAtCycleEnd
          ? 'Subscription will cancel at the end of the current cycle.'
          : 'Subscription cancelled immediately and access revoked.',
      });
    }
  );

  app.post('/api/admin/payments/refund', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users', 'view_overview']);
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

    const prevRefunded = Number(existing.refundedAmountPaise) || 0;
    const totalRefundedPaise = Math.min(totalPaise, prevRefunded + requestedPaise);
    const nextStatus = totalRefundedPaise >= totalPaise ? 'refunded' : 'partially_refunded';

    const commitRes = await commitFirestoreWritesAsCaller(
      [
        {
          update: {
            name: getFirestoreDocResourceName(`payments/${safePayId}`),
            fields: encodeDocumentFields({
              ...existing,
              status: nextStatus,
              refundId,
              refundedAmountPaise: totalRefundedPaise,
              updatedAt: Date.now(),
            }),
          },
        },
      ],
      admin.rawToken
    );

    if (!commitRes.ok) {
      res.status(500).json({ error: commitRes.error || 'Could not record refund.' });
      return;
    }

    res.json({
      ok: true,
      refundId,
      refundedAmountPaise: totalRefundedPaise,
      status: nextStatus,
      message:
        nextStatus === 'refunded'
          ? `Full refund of ₹${Math.round(requestedPaise / 100)} issued (${refundId}).`
          : `Partial refund of ₹${Math.round(requestedPaise / 100)} issued (${refundId}).`,
    });
  });

  app.post('/api/admin/payments/grant-access', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_plans', 'manage_users', 'view_overview']);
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
      ],
      admin.rawToken
    );

    if (!commitRes.ok) {
      res.status(500).json({ error: commitRes.error || 'Could not grant manual access.' });
      return;
    }

    res.json({
      ok: true,
      grantId,
      expiresAt: expiresAtMs,
      message: `Granted ${cleanDays} days of All-Access without charge.`,
    });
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
      if (isRazorpayConfigured()) {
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

    if (
      !isRazorpayConfigured() ||
      typeof paymentId !== 'string' ||
      typeof signature !== 'string'
    ) {
      res.status(400).json({ error: 'Missing Razorpay verification parameters.' });
      return;
    }

    const keySecret = process.env.RAZORPAY_KEY_SECRET!.trim();
    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    if (!timingSafeHexEqual(expectedSig, signature)) {
      res.status(400).json({ error: 'Payment signature verification failed.' });
      return;
    }

    pendingPaymentOrders.delete(orderId);
    res.json({
      verified: true,
      provider: 'razorpay',
      orderId,
      paymentId,
      webhookConfirmed: verifiedWebhookPayments.has(orderId),
    });
  });

  // ---------------------------------------------------------------------------
  // 2a. Hardened Unified Checkout Order & HMAC-SHA256 Verification Routes
  //     (/api/create-razorpay-order & /api/verify-razorpay-payment)
  // ---------------------------------------------------------------------------
  const unifiedOrderCooldowns = new Map<string, number[]>();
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
      createdAt: number;
    }
  >();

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
        error:
          'Server Razorpay credentials (RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET) are not configured.',
      });
      return;
    }

    const { paymentType, itemId, planId, title, amountINR } = (req.body || {}) as {
      paymentType?: string;
      itemId?: string;
      planId?: string;
      title?: string;
      amountINR?: number;
    };

    const allowedTypes = new Set(['exam_pass', 'single_unlock', 'vault_fuel', 'duel_flair']);
    if (!paymentType || !allowedTypes.has(paymentType)) {
      res.status(400).json({ error: 'Invalid paymentType.' });
      return;
    }

    let authoritativeAmountINR = Math.round(Number(amountINR) || 0);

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
      }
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
    const safeTitle = String(title || 'ScoreVault Unlock').trim().slice(0, 100);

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
    if (!/^pay_[a-zA-Z0-9_-]{4,120}$/.test(paymentId)) {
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
      res.status(400).json({ error: 'Invalid Razorpay payment signature.' });
      return;
    }

    const amountINR = pending?.amountINR ?? Math.round(Number(body.amountINR) || 0);
    if (amountINR < 10) {
      res.status(400).json({ error: 'Verified amount below minimum ₹10 threshold.' });
      return;
    }

    const paymentType = pending?.paymentType || String(body.paymentType || 'exam_pass');
    const safeItemId = pending?.itemId || sanitizeIdForFirestore(String(body.itemId || paymentId), paymentType);
    const safeTitle = pending?.title || String(body.title || 'ScoreVault Unlock').slice(0, 100);
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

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
    };

    const restWrites: Array<Record<string, unknown>> = [];
    const adminDb = getSafeAdminFirestore();

    try {
      if (paymentType === 'exam_pass' && body.passConfig?.planId) {
        const cleanPlanId = sanitizeIdForFirestore(body.passConfig.planId, 'plan');
        const cleanPlanTitle = String(body.passConfig.planTitle || safeTitle).slice(0, 100);
        const validityDays = Math.max(1, Math.min(3650, Math.floor(Number(body.passConfig.validityDays) || 180)));
        const expiresIso = new Date(nowMs + validityDays * 24 * 60 * 60 * 1000).toISOString();
        const scope = body.passConfig.accessScope?.isAllAccess
          ? { isAllAccess: true, allowedCategories: [], allowedExams: [] }
          : {
              isAllAccess: false,
              allowedCategories: (body.passConfig.accessScope?.allowedCategories || []).slice(0, 12),
              allowedExams: (body.passConfig.accessScope?.allowedExams || []).slice(0, 40),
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
        if (adminDb) {
          await adminDb.doc(`users/${caller.uid}/active_passes/${paymentId}`).set({
            ...passDoc,
            purchasedAt: new Date(nowMs),
            expiresAt: new Date(expiresIso),
          });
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
        if (adminDb) {
          await adminDb.doc(`users/${caller.uid}/unlocked_items/${safeItemId}`).set({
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

      if (adminDb) {
        await adminDb.doc(`payments/${paymentId}`).set({
          ...paymentPayload,
          createdAt: new Date(nowIso),
        });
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

      pendingUnifiedOrders.delete(orderId);
      res.json({
        verified: true,
        paymentId,
        orderId,
        amountINR,
        status: 'captured',
      });
    } catch (err) {
      console.error('verify-razorpay-payment write error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Verified signature, but failed to persist pass.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 2b. Education Revolution Donation Orders & Verification
  // ---------------------------------------------------------------------------
  function escapeHtmlServer(raw: string): string {
    return raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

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

  async function sendDonationConfirmationEmail(params: {
    to: string;
    donorName: string;
    amountInr: number;
    receiptId: string;
    orderId: string;
    paymentId?: string;
    provider: 'razorpay' | 'demo';
    message: string;
    createdAtIso: string;
  }): Promise<{ sent: boolean; channel: string; note?: string }> {
    const recipient = params.to.trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return {
        sent: false,
        channel: 'none',
        note: 'No verified Gmail/email address found on your account.',
      };
    }

    const formattedTimestamp = new Date(params.createdAtIso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });

    const safeName = escapeHtmlServer(params.donorName);
    const safeReceipt = escapeHtmlServer(params.receiptId);
    const safeOrder = escapeHtmlServer(params.orderId);
    const safeMessage = escapeHtmlServer(params.message);
    const formattedAmount = `₹${params.amountInr.toLocaleString('en-IN')}`;
    const subject = `Thank you for your ${formattedAmount} donation — Receipt ${params.receiptId}`;

    const textBody = [
      `Dear ${params.donorName},`,
      '',
      `Thank you for contributing ${formattedAmount} towards the Score Vault Education Revolution.`,
      '',
      `Receipt ID: ${params.receiptId}`,
      `Order ID: ${params.orderId}`,
      ...(params.paymentId ? [`Payment ID: ${params.paymentId}`] : []),
      `Amount: ${formattedAmount}`,
      `Date & Time (IST): ${formattedTimestamp}`,
      `Mode: ${params.provider === 'razorpay' ? 'Razorpay' : 'Demo Mode'}`,
      ...(params.message ? [`Your Note: ${params.message}`] : []),
      '',
      'Your generosity directly supports free mock tests and scholarship passes for deserving aspirants.',
      '',
      'Warm regards,',
      'Score Vault Team',
    ].join('\n');

    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0F172A; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 16px;">
        <div style="background: #0F172A; color: #FFFFFF; padding: 20px 24px; border-radius: 12px; margin-bottom: 20px;">
          <p style="margin: 0; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: #FACC15; font-weight: 700;">Score Vault · Donation Confirmation</p>
          <h1 style="margin: 8px 0 0; font-size: 22px; line-height: 1.3;">Thank you, ${safeName}!</h1>
        </div>
        <p style="font-size: 14px; line-height: 1.6; color: #334155;">
          We have received your generous contribution of <strong>${formattedAmount}</strong> for the <strong>Education Revolution</strong>. Your support helps provide free competitive exam mock tests and scholarships to aspirants across India.
        </p>
        <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 13px; background: #F8FAFC; border-radius: 10px; overflow: hidden;">
          <tr>
            <td style="padding: 10px 14px; color: #64748B; border-bottom: 1px solid #E2E8F0;">Receipt ID</td>
            <td style="padding: 10px 14px; font-weight: 700; text-align: right; border-bottom: 1px solid #E2E8F0; font-family: monospace;">${safeReceipt}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; color: #64748B; border-bottom: 1px solid #E2E8F0;">Amount Paid</td>
            <td style="padding: 10px 14px; font-weight: 800; color: #059669; text-align: right; border-bottom: 1px solid #E2E8F0;">${formattedAmount}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; color: #64748B; border-bottom: 1px solid #E2E8F0;">Date &amp; Time (IST)</td>
            <td style="padding: 10px 14px; font-weight: 600; text-align: right; border-bottom: 1px solid #E2E8F0;">${escapeHtmlServer(formattedTimestamp)}</td>
          </tr>
          <tr>
            <td style="padding: 10px 14px; color: #64748B; border-bottom: 1px solid #E2E8F0;">Order Reference</td>
            <td style="padding: 10px 14px; text-align: right; border-bottom: 1px solid #E2E8F0; font-family: monospace;">${safeOrder}</td>
          </tr>
          ${
            params.message
              ? `<tr><td style="padding: 10px 14px; color: #64748B;">Your Note</td><td style="padding: 10px 14px; text-align: right;">${safeMessage}</td></tr>`
              : ''
          }
        </table>
        <p style="font-size: 12px; color: #64748B; margin-top: 20px;">
          Please keep this email as your official donation confirmation receipt.
        </p>
      </div>
    `;

    // Option 1: Gmail SMTP (GMAIL_USER + GMAIL_APP_PASSWORD)
    const gmailUser = process.env.GMAIL_USER?.trim();
    const gmailPass = process.env.GMAIL_APP_PASSWORD?.trim();
    if (gmailUser && gmailPass) {
      try {
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: { user: gmailUser, pass: gmailPass },
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM?.trim() || `"Score Vault" <${gmailUser}>`,
          to: recipient,
          subject,
          text: textBody,
          html: htmlBody,
        });
        return { sent: true, channel: 'gmail_smtp' };
      } catch (err) {
        console.warn('Gmail confirmation email failed:', err instanceof Error ? err.message : err);
        return {
          sent: false,
          channel: 'gmail_smtp',
          note: 'Receipt saved, but Gmail SMTP delivery failed. Please verify GMAIL_USER and GMAIL_APP_PASSWORD.',
        };
      }
    }

    // Option 2: Generic SMTP (SMTP_HOST + SMTP_USER + SMTP_PASS)
    const smtpHost = process.env.SMTP_HOST?.trim();
    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    if (smtpHost && smtpUser && smtpPass) {
      try {
        const port = Number(process.env.SMTP_PORT) || 587;
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port,
          secure: port === 465,
          auth: { user: smtpUser, pass: smtpPass },
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM?.trim() || `"Score Vault" <${smtpUser}>`,
          to: recipient,
          subject,
          text: textBody,
          html: htmlBody,
        });
        return { sent: true, channel: 'smtp' };
      } catch (err) {
        console.warn('SMTP confirmation email failed:', err instanceof Error ? err.message : err);
        return {
          sent: false,
          channel: 'smtp',
          note: 'Receipt saved, but SMTP email delivery failed.',
        };
      }
    }

    // Option 3: Resend HTTPS API (RESEND_API_KEY)
    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (resendKey) {
      try {
        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resendKey}`,
          },
          body: JSON.stringify({
            from: process.env.SMTP_FROM?.trim() || 'Score Vault <onboarding@resend.dev>',
            to: [recipient],
            subject,
            text: textBody,
            html: htmlBody,
          }),
        });
        if (resendRes.ok) {
          return { sent: true, channel: 'resend' };
        }
      } catch (err) {
        console.warn('Resend confirmation email failed:', err instanceof Error ? err.message : err);
      }
    }

    return {
      sent: false,
      channel: 'unconfigured',
      note: 'Donation recorded! Add GMAIL_USER and GMAIL_APP_PASSWORD in server environment variables to dispatch live Gmail receipts.',
    };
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
      const emailResult = await sendDonationConfirmationEmail({
        to: pending.donorEmail || authed.email,
        donorName: pending.donorName,
        amountInr: pending.amountInr,
        receiptId,
        orderId,
        provider: 'demo',
        message: pending.message,
        createdAtIso,
      });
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
        emailSent: emailResult.sent,
        emailNote: emailResult.note || '',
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
    const emailResult = await sendDonationConfirmationEmail({
      to: pending.donorEmail || authed.email,
      donorName: pending.donorName,
      amountInr: pending.amountInr,
      receiptId,
      orderId,
      paymentId,
      provider: 'razorpay',
      message: pending.message,
      createdAtIso,
    });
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
      emailSent: emailResult.sent,
      emailNote: emailResult.note || '',
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Admin-Only Server-Side Gemini AI Latest-UPSC-Trend Question Generator
  // ---------------------------------------------------------------------------
  app.post('/api/admin/generate-questions', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_questions', 'manage_curriculum']);
    if (!admin) {
      res.status(403).json({ error: 'Verified administrator sign-in with Question or Exam permission is required.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured in the server environment. Please add it in Settings > Secrets.',
      });
      return;
    }

    const { examName, subjectName, topic, count, difficulty } = req.body as {
      examName?: string;
      subjectName?: string;
      topic?: string;
      count?: number;
      difficulty?: 'moderate' | 'upsc_prelims' | 'hard';
    };

    const safeExam = typeof examName === 'string' && examName.trim() ? examName.trim().slice(0, 100) : 'UPSC CSE Prelims';
    const safeSubject =
      typeof subjectName === 'string' && subjectName.trim()
        ? subjectName.trim().slice(0, 100)
        : 'General Studies';
    const safeTopic =
      typeof topic === 'string' && topic.trim() ? topic.trim().slice(0, 80) : safeSubject;
    const safeCount = Math.max(5, Math.min(20, Math.floor(Number(count) || 5)));
    const safeDifficulty =
      difficulty === 'moderate' || difficulty === 'hard' || difficulty === 'upsc_prelims'
        ? difficulty
        : 'upsc_prelims';

    const systemInstruction = `You are a senior Indian competitive exam paper-setter crafting 100% original, factually accurate MCQs for ScoreVault (scorevault.in).
Match the LATEST UPSC Prelims (2023-2026) and top competitive exam trend by mixing these high-rigor question styles across the generated set:
1. Multi-statement pair-elimination questions ("Consider the following statements: 1. ... 2. ... 3. ... How many of the statements given above are correct?" with options: "Only one", "Only two", "All three", "None").
2. Statement-I / Statement-II Assertion-Reason analytical questions with the standard 4 UPSC options.
3. Match-the-pairs questions ("Consider the following pairs: 1. X — Y ... How many of the pairs given above are correctly matched?").
4. High-precision conceptual MCQs (especially if the exam is Banking/SSC/Quant).

Rules:
- Every single question must have exactly 4 distinct options (indices 0, 1, 2, 3) and one unambiguous correctIndex (0..3).
- Double-check factual accuracy carefully before setting correctIndex so the explanation and correctIndex match 100%.
- Keep each prompt concise (under 900 chars), each option under 220 chars, and each explanation crisp (2-4 lines, under 450 chars).
- Never copy past papers verbatim; write fresh, original analytical items.`;

    const promptText = `Generate exactly ${safeCount} original multiple-choice questions for:
- Exam: ${safeExam}
- Subject: ${safeSubject}
- Topic Tag: ${safeTopic}
- Difficulty Level: ${safeDifficulty === 'hard' ? 'Hard / Challenging Prelims' : safeDifficulty === 'moderate' ? 'Moderate / Conceptual Foundation' : 'Latest UPSC Prelims Trend (Analytical)'}

Return a JSON array of ${safeCount} questions adhering strictly to the response schema.`;

    try {
      const { text: rawText, model: usedModel } = await createStructuredJsonWithFailover({
        input: promptText,
        systemInstruction,
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              topic: {
                type: 'string',
                description: 'Short topic tag (e.g., Polity, Economy, Quant)',
              },
              questionStyle: {
                type: 'string',
                description:
                  'Pattern label: Pair-Elimination, Statement-I/II, Match-the-Pairs, or Analytical MCQ',
              },
              prompt: {
                type: 'string',
                description: 'Complete question text including numbered statements if applicable.',
              },
              options: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 4 answer choices.',
              },
              correctIndex: {
                type: 'integer',
                description: '0-based index (0, 1, 2, or 3) of the single correct option.',
              },
              explanation: {
                type: 'string',
                description: 'Concise 2-4 line explanation proving the correct option.',
              },
            },
            required: ['topic', 'prompt', 'options', 'correctIndex', 'explanation'],
          },
        },
      });

      const cleanedRaw = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleanedRaw || '[]') as Array<{
        topic?: string;
        questionStyle?: string;
        prompt?: string;
        options?: string[];
        correctIndex?: number;
        explanation?: string;
      }>;

      if (!Array.isArray(parsed) || parsed.length === 0) {
        res.status(502).json({ error: 'Gemini returned an empty question list. Please try again.' });
        return;
      }

      const cleaned = parsed
        .filter(
          (item) =>
            typeof item?.prompt === 'string' &&
            item.prompt.trim().length >= 5 &&
            Array.isArray(item.options) &&
            item.options.length === 4 &&
            item.options.every((o) => typeof o === 'string' && o.trim().length >= 1)
        )
        .slice(0, 20)
        .map((item) => ({
          topic: String(item.topic || safeTopic).trim().slice(0, 80),
          questionStyle: String(item.questionStyle || 'Latest Trend').trim().slice(0, 48),
          prompt: item.prompt!.trim().slice(0, 1950),
          options: [
            item.options![0].trim().slice(0, 480),
            item.options![1].trim().slice(0, 480),
            item.options![2].trim().slice(0, 480),
            item.options![3].trim().slice(0, 480),
          ] as [string, string, string, string],
          correctIndex: Math.max(0, Math.min(3, Math.floor(Number(item.correctIndex) || 0))),
          explanation: String(item.explanation || 'Review the core concept for this question.')
            .trim()
            .slice(0, 1950),
        }));

      res.json({ questions: cleaned, model: usedModel });
    } catch (err) {
      const msg = formatGeminiErrorForUser(err, 'Question generation failed. Please retry.');
      res.status(503).json({ error: msg });
    }
  });

  // 3b. Dedicated UPSC Tree AI Test Generator (Prelims MCQ & Mains QCAB, Gemini 2.5 Flash/Pro + Live 2026 Search Grounding)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/upsc-tree/generate-questions', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_questions', 'manage_curriculum']);
    if (!admin) {
      res.status(403).json({
        error: 'Verified administrator sign-in with Question or Exam permission is required.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured in the server environment. Please add it in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      examTitle?: string;
      categoryTitle?: string;
      sectionTag?: string;
      topic?: string;
      subjects?: string[];
      stage?: 'prelims_mcq' | 'mains_qcab';
      count?: number;
      startNumber?: number;
      difficulty?: 'moderate' | 'upsc_prelims' | 'hard' | 'ncert_foundation' | 'balanced' | 'hard_elimination';
      model?: 'gemini-2.5-flash' | 'gemini-2.5-pro';
      useLiveSearch?: boolean;
      excludeConcepts?: string[];
    };

    const safeExam =
      typeof body.examTitle === 'string' && body.examTitle.trim()
        ? body.examTitle.trim().slice(0, 100)
        : 'UPSC CSE (Civil Services)';
    const safeCategory =
      typeof body.categoryTitle === 'string' && body.categoryTitle.trim()
        ? body.categoryTitle.trim().slice(0, 80)
        : 'Full-Length Tests';
    const safeSubjects = Array.isArray(body.subjects)
      ? body.subjects
          .filter((s) => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 50))
          .slice(0, 10)
      : [];
    const safeSection =
      typeof body.sectionTag === 'string' && body.sectionTag.trim()
        ? body.sectionTag.trim().slice(0, 80)
        : safeSubjects[0] || 'General Studies';
    const safeTopic =
      typeof body.topic === 'string' && body.topic.trim()
        ? body.topic.trim().slice(0, 220)
        : safeSubjects.length > 0
        ? safeSubjects.join(', ')
        : safeSection;

    const stage: 'prelims_mcq' | 'mains_qcab' =
      body.stage === 'mains_qcab' ? 'mains_qcab' : 'prelims_mcq';
    const maxBatch = stage === 'mains_qcab' ? 15 : 25;
    const safeCount = Math.max(1, Math.min(maxBatch, Math.floor(Number(body.count) || 5)));
    const startNumber = Math.max(1, Math.min(200, Math.floor(Number(body.startNumber) || 1)));
    const requestedModel =
      body.model === 'gemini-2.5-pro' ? 'gemini-2.5-pro' : 'gemini-2.5-flash';
    const useLiveSearch = Boolean(body.useLiveSearch);
    const excludeConcepts = Array.isArray(body.excludeConcepts)
      ? body.excludeConcepts
          .filter((c) => typeof c === 'string' && c.trim().length > 0)
          .map((c) => c.trim().slice(0, 100))
          .slice(0, 60)
      : [];

    const difficultyDesc =
      body.difficulty === 'hard' || body.difficulty === 'hard_elimination'
        ? 'Hard / High-Elimination UPSC Standard (2024–2026 trend with subtle traps, multi-statement & pair-matching)'
        : body.difficulty === 'moderate' || body.difficulty === 'ncert_foundation'
        ? 'NCERT Foundation & Standard Conceptual Clarity (Moderate UPSC level)'
        : 'Balanced Authentic 2026 UPSC Standard (30% NCERT Foundation, 45% Standard Analytical, 25% Hard Elimination)';

    const extractJsonArray = (raw: string): unknown[] => {
      const cleaned = raw
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
      try {
        const direct = JSON.parse(cleaned) as unknown;
        if (Array.isArray(direct)) return direct;
        if (direct && typeof direct === 'object') {
          const rec = direct as Record<string, unknown>;
          if (Array.isArray(rec.questions)) return rec.questions;
          if (Array.isArray(rec.prompts)) return rec.prompts;
          if (Array.isArray(rec.items)) return rec.items;
        }
      } catch {
        // Attempt bracket slice extraction
      }
      const firstBracket = cleaned.indexOf('[');
      const lastBracket = cleaned.lastIndexOf(']');
      if (firstBracket !== -1 && lastBracket > firstBracket) {
        const sliced = cleaned.slice(firstBracket, lastBracket + 1);
        const parsed = JSON.parse(sliced) as unknown;
        if (Array.isArray(parsed)) return parsed;
      }
      throw new Error('Model output did not contain a valid JSON array.');
    };

    const callModelWithFallback = async (
      systemInstruction: string,
      promptText: string,
      responseSchema: Record<string, unknown>
    ): Promise<{
      text: string;
      usedModel: string;
      groundingSources: Array<{ title: string; uri: string }>;
    }> => {
      const isDeepMode = requestedModel === 'gemini-2.5-pro';

      // Fast path when live search grounding is not needed: use Interactions API structured JSON failover
      if (!useLiveSearch) {
        try {
          const toLowerJsonSchema = (node: unknown): unknown => {
            if (Array.isArray(node)) return node.map(toLowerJsonSchema);
            if (!node || typeof node !== 'object') return node;
            const out: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
              if (k === 'type' && typeof v === 'string') {
                out[k] = v.toLowerCase();
              } else {
                out[k] = toLowerJsonSchema(v);
              }
            }
            return out;
          };
          const normalizedSchema = toLowerJsonSchema(responseSchema) as Record<string, unknown>;
          const wrappedSchema: Record<string, unknown> =
            normalizedSchema.type === 'object'
              ? normalizedSchema
              : {
                  type: 'object',
                  properties: { items: normalizedSchema },
                  required: ['items'],
                };
          const res = await createStructuredJsonWithFailover({
            input: promptText,
            systemInstruction,
            schema: wrappedSchema,
            preferFast: !isDeepMode,
          });
          return { text: res.text, usedModel: res.model, groundingSources: [] };
        } catch (interErr) {
          // Fall through to generateContent fallback below unless it's a hard auth failure
          const interMsg = interErr instanceof Error ? interErr.message : String(interErr);
          if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(interMsg)) {
            throw interErr;
          }
        }
      }

      const candidateModels =
        Date.now() < hydrogenCooldownUntilMs
          ? ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']
          : ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite'];

      let lastErr: unknown = null;

      for (let mIdx = 0; mIdx < candidateModels.length; mIdx += 1) {
        const modelName = candidateModels[mIdx];
        const attempts: Array<{ withSchema: boolean }> = useLiveSearch
          ? [{ withSchema: true }, { withSchema: false }]
          : [{ withSchema: true }];

        for (const attempt of attempts) {
          try {
            const isLite = modelName === 'gemini-3.5-flash-lite';
            const stepTimeoutMs = isLite ? 22000 : 15000;
            const fastClient = getFastGeminiClient(stepTimeoutMs) || ai;
            const config: Record<string, unknown> = {
              systemInstruction,
              thinkingConfig: {
                thinkingLevel: isLite
                  ? ThinkingLevel.MINIMAL
                  : isDeepMode
                  ? ThinkingLevel.MEDIUM
                  : ThinkingLevel.LOW,
              },
            };
            if (useLiveSearch) {
              config.tools = [{ googleSearch: {} }];
            }
            if (attempt.withSchema) {
              config.responseMimeType = 'application/json';
              config.responseSchema = responseSchema;
            }

            const finalPrompt = attempt.withSchema
              ? promptText
              : `${promptText}\n\nCRITICAL OUTPUT RULE: Respond ONLY with a valid raw JSON array (no markdown fences, no commentary before or after).`;

            const response = await withHardTimeout(
              fastClient.models.generateContent({
                model: modelName,
                contents: finalPrompt,
                config,
              }),
              stepTimeoutMs + 1500,
              modelName
            );

            const chunks =
              response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
            const groundingSources = chunks
              .map((ch) => ({
                title: String(ch.web?.title || '').trim(),
                uri: String(ch.web?.uri || '').trim(),
              }))
              .filter((s) => s.title || s.uri)
              .slice(0, 12);

            const text = (response.text ?? '').trim();
            if (text) {
              return { text, usedModel: modelName, groundingSources };
            }
          } catch (err) {
            lastErr = err;
            const msg = err instanceof Error ? err.message : String(err);
            if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(msg)) {
              throw err;
            }
            if (modelName === 'gemini-4-hydrogen' && isTransientCapacityOrTimeoutError(err)) {
              hydrogenCooldownUntilMs = Date.now() + 90_000;
              break;
            }
            if (/404|not found|not_found|unsupported model/i.test(msg)) {
              break;
            }
            if (isTransientCapacityOrTimeoutError(err)) {
              await new Promise((r) => setTimeout(r, 850));
              break;
            }
          }
        }
      }

      throw lastErr instanceof Error ? lastErr : new Error('Gemini generation failed.');
    };

    try {
      if (stage === 'mains_qcab') {
        const mainsSystemInstruction = `You are a senior UPSC Civil Services Mains paper-setter crafting 100% original Question-cum-Answer Booklet (QCAB) descriptive questions for ScoreVault (scorevault.in).
Follow authentic 2025–2026 UPSC Mains framing:
- Use official UPSC directive keywords: "Critically examine", "Discuss", "Elucidate", "Analyze", "Evaluate", "Substantiate", "Comment", "Examine".
- Assign exact UPSC marks (10 or 15; use 10M with ~150 words / 7 mins, or 15M with ~250 words / 11 mins).
- Provide a crisp 3–5 bullet "modelApproach" framework citing real Constitutional Articles, Committees, Supreme Court judgments, Schemes, or 2025–2026 developments.
- Include concise "conceptTitle" and "sourceReference" (e.g., "GS Paper II · PIB / Supreme Court 2026" or "NCERT / Economic Survey 2025–26").`;

        const mainsPrompt = `Generate exactly ${safeCount} authentic UPSC Mains QCAB descriptive questions starting at question number ${startNumber}:
- UPSC Exam: ${safeExam}
- Test Track: ${safeCategory}
- Subjects / Papers: ${safeSubjects.length > 0 ? safeSubjects.join(', ') : safeSection}
- Specific Topic / Current Affairs Focus: ${safeTopic}
- Standard / Difficulty: ${difficultyDesc}
${useLiveSearch ? '- Use live Google Search to incorporate genuine, verified 2025–2026 Indian policy, constitutional, economic, environment, and international relations developments.' : ''}
${excludeConcepts.length > 0 ? `- DO NOT repeat any of these already-generated themes: ${excludeConcepts.join(' | ')}` : ''}

Return a JSON array of objects with fields: paper, marks (10 or 15), suggestedWords (150 or 250), suggestedMinutes (7 or 11), directiveKeyword, prompt, modelApproach (array of 3-5 concise bullets), conceptTitle, sourceReference.`;

        const mainsSchema = {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              paper: { type: Type.STRING },
              marks: { type: Type.INTEGER },
              suggestedWords: { type: Type.INTEGER },
              suggestedMinutes: { type: Type.INTEGER },
              directiveKeyword: { type: Type.STRING },
              prompt: { type: Type.STRING },
              modelApproach: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              conceptTitle: { type: Type.STRING },
              sourceReference: { type: Type.STRING },
            },
            required: [
              'paper',
              'marks',
              'suggestedWords',
              'suggestedMinutes',
              'directiveKeyword',
              'prompt',
              'modelApproach',
            ],
          },
        };

        const { text, usedModel, groundingSources } = await callModelWithFallback(
          mainsSystemInstruction,
          mainsPrompt,
          mainsSchema
        );

        const parsed = extractJsonArray(text) as Array<{
          paper?: string;
          marks?: number;
          suggestedWords?: number;
          suggestedMinutes?: number;
          directiveKeyword?: string;
          prompt?: string;
          modelApproach?: string[];
          conceptTitle?: string;
          sourceReference?: string;
        }>;

        const cleanedMains = parsed
          .filter((item) => typeof item?.prompt === 'string' && item.prompt.trim().length >= 12)
          .slice(0, maxBatch)
          .map((item, idx) => {
            const rawMarks = Number(item.marks);
            const marks: 10 | 15 | 20 | 125 =
              rawMarks === 125 ? 125 : rawMarks === 20 ? 20 : rawMarks === 15 ? 15 : 10;
            const defaultSource =
              groundingSources[idx % Math.max(1, groundingSources.length)]?.title || '';
            return {
              id: `mains_${Date.now().toString(36)}_${startNumber + idx}`,
              number: startNumber + idx,
              paper: String(item.paper || safeSection || 'GS Paper').trim().slice(0, 90),
              marks,
              suggestedWords: Math.max(
                100,
                Math.min(1200, Math.floor(Number(item.suggestedWords) || (marks === 15 ? 250 : 150)))
              ),
              suggestedMinutes: Math.max(
                5,
                Math.min(90, Math.floor(Number(item.suggestedMinutes) || (marks === 15 ? 11 : 7)))
              ),
              directiveKeyword: String(item.directiveKeyword || 'Discuss').trim().slice(0, 60),
              prompt: item.prompt!.trim().slice(0, 1800),
              modelApproach: (Array.isArray(item.modelApproach) ? item.modelApproach : [])
                .filter((p) => typeof p === 'string' && p.trim().length > 0)
                .map((p) => p.trim().slice(0, 360))
                .slice(0, 6),
              conceptTitle: String(item.conceptTitle || '').trim().slice(0, 120),
              sourceReference: String(item.sourceReference || defaultSource)
                .trim()
                .slice(0, 180),
            };
          });

        if (cleanedMains.length === 0) {
          res.status(502).json({ error: 'Gemini returned an empty Mains prompt list. Please retry.' });
          return;
        }

        res.json({
          stage: 'mains_qcab',
          mainsPrompts: cleanedMains,
          questions: [],
          model: usedModel,
          groundingSources,
        });
        return;
      }

      // PRELIMS MCQ STAGE
      const prelimsSystemInstruction = `You are a senior UPSC Civil Services / CAPF / CDS Prelims paper-setter creating 100% original, factually verified MCQs for ScoreVault (scorevault.in).
Follow the authentic 2024–2026 UPSC Prelims trend by mixing:
1. "multi_statement": Numbered statements placed in "statements" array (e.g. ["1. ...", "2. ...", "3. ..."]) with prompt "Consider the following statements regarding ... How many of the statements given above are correct?" and options ["Only one", "Only two", "All three", "None"].
2. "pair_matching": Numbered pairs placed in "statements" (e.g. ["1. X — Y", "2. A — B", "3. P — Q"]) with options ["Only one pair", "Only two pairs", "All three pairs", "None of the pairs"].
3. "assertion_reason": Statement-I & Statement-II in "statements" with standard 4 UPSC explanation choices.
4. "single_mcq": Sharp conceptual UPSC MCQs with empty statements array [].

Strict Quality Rules:
- Exactly 4 distinct options (A, B, C, D) and one unambiguous correctIndex (0..3) that matches your explanation 100%.
- Include "difficulty" ("easy" | "moderate" | "hard"), concise "conceptTitle" (3–7 words), "sourceReference" (e.g. "NCERT Class XI Polity / Art. 109" or "PIB / Economic Survey 2025–26"), and a 1-line "shortcutTip" teaching UPSC elimination or examiner trap spotting.
- Keep every fact rigorously accurate to NCERT, Indian Constitution, RBI, PIB, and official Indian government sources.`;

      const prelimsPrompt = `Generate exactly ${safeCount} authentic UPSC Prelims MCQs (numbered from Q${startNumber} to Q${startNumber + safeCount - 1}):
- UPSC Exam: ${safeExam}
- Test Category: ${safeCategory}
- Subjects to cover proportionally: ${safeSubjects.length > 0 ? safeSubjects.join(', ') : safeSection}
- Specific Topic / Prompt Focus: ${safeTopic}
- Difficulty Mix: ${difficultyDesc}
${useLiveSearch ? '- Use live Google Search to include fresh, verified 2025–2026 Indian & global current affairs, Budget/Economic Survey highlights, Supreme Court rulings, ISRO/S&T missions, and Environment updates.' : ''}
${excludeConcepts.length > 0 ? `- DO NOT repeat or overlap with these already-generated concepts: ${excludeConcepts.join(' | ')}` : ''}

Return a JSON array adhering strictly to the response schema.`;

      const prelimsSchema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            topic: { type: Type.STRING },
            questionType: {
              type: Type.STRING,
              enum: ['single_mcq', 'multi_statement', 'pair_matching', 'assertion_reason'],
            },
            statements: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            prompt: { type: Type.STRING },
            options: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            correctIndex: { type: Type.INTEGER },
            difficulty: {
              type: Type.STRING,
              enum: ['easy', 'moderate', 'hard'],
            },
            conceptTitle: { type: Type.STRING },
            sourceReference: { type: Type.STRING },
            explanation: { type: Type.STRING },
            shortcutTip: { type: Type.STRING },
          },
          required: ['topic', 'questionType', 'prompt', 'options', 'correctIndex', 'explanation'],
        },
      };

      const { text, usedModel, groundingSources } = await callModelWithFallback(
        prelimsSystemInstruction,
        prelimsPrompt,
        prelimsSchema
      );

      const parsed = extractJsonArray(text) as Array<{
        topic?: string;
        questionType?: 'single_mcq' | 'multi_statement' | 'pair_matching' | 'assertion_reason';
        statements?: string[];
        prompt?: string;
        options?: string[];
        correctIndex?: number;
        difficulty?: 'easy' | 'moderate' | 'hard';
        conceptTitle?: string;
        sourceReference?: string;
        explanation?: string;
        shortcutTip?: string;
      }>;

      if (!Array.isArray(parsed) || parsed.length === 0) {
        res.status(502).json({ error: 'Gemini returned an empty question list. Please try again.' });
        return;
      }

      const cleaned = parsed
        .filter(
          (item) =>
            typeof item?.prompt === 'string' &&
            item.prompt.trim().length >= 5 &&
            Array.isArray(item.options) &&
            item.options.length === 4 &&
            item.options.every((o) => typeof o === 'string' && o.trim().length >= 1)
        )
        .slice(0, maxBatch)
        .map((item, idx) => {
          const defaultSource =
            groundingSources[idx % Math.max(1, groundingSources.length)]?.title || '';
          const diff =
            item.difficulty === 'easy' || item.difficulty === 'moderate' || item.difficulty === 'hard'
              ? item.difficulty
              : 'moderate';
          return {
            id: `ai_${Date.now().toString(36)}_${startNumber + idx}`,
            topic: String(item.topic || safeSection).trim().slice(0, 80),
            questionType:
              item.questionType &&
              ['single_mcq', 'multi_statement', 'pair_matching', 'assertion_reason'].includes(
                item.questionType
              )
                ? item.questionType
                : 'single_mcq',
            statements: Array.isArray(item.statements)
              ? item.statements
                  .filter((s) => typeof s === 'string' && s.trim().length > 0)
                  .slice(0, 6)
                  .map((s) => s.trim().slice(0, 400))
              : [],
            prompt: item.prompt!.trim().slice(0, 1950),
            options: [
              item.options![0].trim().slice(0, 480),
              item.options![1].trim().slice(0, 480),
              item.options![2].trim().slice(0, 480),
              item.options![3].trim().slice(0, 480),
            ] as [string, string, string, string],
            correctIndex: Math.max(0, Math.min(3, Math.floor(Number(item.correctIndex) || 0))),
            difficulty: diff,
            conceptTitle: String(item.conceptTitle || '').trim().slice(0, 120),
            sourceReference: String(item.sourceReference || defaultSource)
              .trim()
              .slice(0, 180),
            explanation: String(item.explanation || 'Review the core UPSC concept for this item.')
              .trim()
              .slice(0, 1950),
            shortcutTip:
              typeof item.shortcutTip === 'string' ? item.shortcutTip.trim().slice(0, 450) : '',
          };
        });

      res.json({
        stage: 'prelims_mcq',
        questions: cleaned,
        mainsPrompts: [],
        model: usedModel,
        groundingSources,
      });
    } catch (err) {
      const msg = formatGeminiErrorForUser(err, 'UPSC question generation failed. Please retry.');
      res.status(503).json({ error: msg });
    }
  });

  // ---------------------------------------------------------------------------
  // 3a. Automatic Question Factory (Bulk 20..1000 Questions in Safe 20-Q Batches)
  // ---------------------------------------------------------------------------
  app.post('/api/admin/generate-bulk-questions', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Administrator sign-in token is required.' });
      return;
    }

    const admin = await verifyAdminBearer(req, ['manage_questions', 'manage_curriculum']);
    if (!admin) {
      res
        .status(403)
        .json({ error: 'Verified administrator access with Question or Exam permission is required.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured in the server environment. Please add it in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      examPath?: string;
      testId?: string;
      subject?: string;
      topics?: string[];
      totalQuestions?: number;
      includeLatestTrends?: boolean;
    };

    const testId = typeof body.testId === 'string' ? body.testId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(testId)) {
      res.status(400).json({ error: 'A valid target testId is required.' });
      return;
    }

    const safeExamPath =
      typeof body.examPath === 'string' && body.examPath.trim()
        ? body.examPath.trim().slice(0, 160)
        : 'Bank Exam → SBI Exam → Clerk Exam';
    const safeSubject =
      typeof body.subject === 'string' && body.subject.trim()
        ? body.subject.trim().slice(0, 100)
        : 'Banking Prelims Mixed';
    const rawTopics = Array.isArray(body.topics)
      ? body.topics
          .filter((t): t is string => typeof t === 'string' && t.trim().length >= 2)
          .map((t) => t.trim().slice(0, 80))
          .slice(0, 30)
      : [];
    const safeTopics = rawTopics.length > 0 ? rawTopics : [safeSubject];
    const totalQuestions = Math.max(1, Math.min(1000, Math.floor(Number(body.totalQuestions) || 20)));
    const includeLatestTrends = body.includeLatestTrends === true;

    // Confirm target test exists and read metadata using caller's verified token
    const targetTestDoc = await fetchFirestoreDocAsCaller('tests', testId, admin.rawToken);
    if (!targetTestDoc) {
      res.status(404).json({ error: 'Target mock test was not found in Firestore.' });
      return;
    }

    const examId = String(targetTestDoc.examId || '');
    const subjectId = String(targetTestDoc.subjectId || '');
    const isFreeSample = Boolean(targetTestDoc.isFreeSample);
    const isPublished = targetTestDoc.isPublished !== false;
    if (!examId) {
      res.status(400).json({ error: 'Target test is missing an examId reference.' });
      return;
    }

    // Load existing questions under testId to deduplicate & compute next orderIndex
    const existingDocs = await listSubcollectionDocsAsCaller(
      'tests',
      testId,
      'questions',
      admin.rawToken,
      1500
    );
    const seenPromptKeys = new Set<string>();
    const recentPromptSnippets: string[] = [];
    let maxOrderIndex = -1;
    for (const d of existingDocs) {
      if (typeof d.prompt === 'string' && d.prompt.trim()) {
        seenPromptKeys.add(normalizePromptKey(d.prompt));
        if (recentPromptSnippets.length < 35) {
          recentPromptSnippets.push(d.prompt.trim().slice(0, 95));
        }
      }
      const ord = Number(d.orderIndex);
      if (Number.isFinite(ord) && ord > maxOrderIndex) {
        maxOrderIndex = Math.floor(ord);
      }
    }

    const existingCount = Math.max(existingDocs.length, Number(targetTestDoc.questionCount) || 0);
    let currentTestCount = existingCount;
    let nextOrderIndex = Math.max(existingCount, maxOrderIndex + 1);

    const BATCH_SIZE = 20;
    const totalBatches = Math.ceil(totalQuestions / BATCH_SIZE);
    const wantsSSE = Boolean(req.headers.accept && req.headers.accept.includes('text/event-stream'));

    let aborted = false;
    req.on('close', () => {
      aborted = true;
    });

    const emitSSE = (payload: Record<string, unknown>) => {
      if (!wantsSSE || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    if (wantsSSE) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
    }

    emitSSE({
      type: 'start',
      testId,
      examPath: safeExamPath,
      totalRequested: totalQuestions,
      totalBatches,
      existingCount,
    });

    // Optional Pass 1: Live Google Search Grounding for 2026 RBI / Banking / Exam Trends
    let groundedTrendsBrief = '';
    let groundedSources: Array<{ title: string; uri: string }> = [];
    if (includeLatestTrends && !aborted) {
      try {
        emitSSE({
          type: 'status',
          message: 'Researching latest 2026 RBI updates, schemes, and exam patterns via Google Search...',
        });
        const trendResp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Provide a concise, high-accuracy 2026 exam-prep fact sheet (bullet points, under 450 words) for "${safeExamPath}" covering "${safeSubject}" and topics: ${safeTopics.join(', ')}. Include latest 2026 RBI monetary policy/repo rate updates, major Indian banking/financial awareness news, government schemes, and current 2025-2026 SBI/IBPS Clerk & PO question difficulty trends.`,
            config: {
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );
        groundedTrendsBrief = (trendResp.text || '').trim().slice(0, 2600);
        const chunks = trendResp.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(chunks)) {
          groundedSources = chunks
            .map((c) => {
              const web = (c as { web?: { uri?: string; title?: string } })?.web;
              if (!web?.uri) return null;
              return {
                title: String(web.title || web.uri).slice(0, 120),
                uri: String(web.uri).slice(0, 400),
              };
            })
            .filter((item): item is { title: string; uri: string } => item !== null)
            .slice(0, 8);
        }
        emitSSE({
          type: 'trends',
          summary: groundedTrendsBrief.slice(0, 400),
          sources: groundedSources,
        });
      } catch {
        // Proceed cleanly without blocking bulk generation if search grounding transiently fails
        groundedTrendsBrief = '';
      }
    }

    const isBankingTrack = /bank|sbi|ibps|rbi|rrb|clerk|po\b|nabard/i.test(
      `${safeExamPath} ${safeSubject} ${safeTopics.join(' ')}`
    );

    const systemInstruction = `You are India's top competitive exam paper-setter for ScoreVault (scorevault.in), creating 100% original, crystal-clear, exam-grade multiple-choice questions.
Target Exam Path: ${safeExamPath}
Subject Focus: ${safeSubject}

STRICT EXAM QUALITY RULES:
${
  isBankingTrack
    ? `- Follow authentic SBI / IBPS Clerk & PO exam standards:
  * Quantitative Aptitude: Simplification & Approximation (BODMAS, fractions, squares/cubes), Missing & Wrong Number Series, Quadratic Equations (compare x and y clearly), concise self-contained Data Interpretation mini-tables/ratios, and crisp Arithmetic word problems (Profit & Loss, Percentage, SI/CI, Time & Work, Ratio, Boats & Streams, Partnership, Mixture).
  * Reasoning Ability: "Only a few" Syllogisms, Coded Inequalities, self-contained Linear/Circular/Floor/Box Puzzles, Blood Relations, Direction Sense, Alphanumeric Series, and Coding-Decoding.
  * English Language: Crisp Reading Comprehension mini-passages, Cloze Tests, Error Spotting (with clearly marked segments (a)/(b)/(c)/(d)), Sentence Rearrangement, and Phrase Replacement.
  * Banking & Financial Awareness: Accurate RBI policy tools, banking terminology, Basel norms, UPI/NPCI, and latest 2026 RBI/Union Budget/scheme updates when relevant.`
    : `- Follow authentic Indian competitive exam standards for ${safeExamPath} with unambiguous, conceptual, and analytical MCQs.`
}
- Every question MUST have exactly 4 distinct options (optionA, optionB, optionC, optionD) and one verified correctIndex (0 for optionA, 1 for optionB, 2 for optionC, 3 for optionD).
- Double-check all arithmetic, logic, and factual calculations BEFORE setting correctIndex so the explanation and correctIndex agree 100%.
- In "explanation", give a crisp 2-4 line step-by-step shortcut method (under 450 chars) so aspirants learn to solve it in under 35 seconds.
- Keep prompt concise (under 900 chars), each option under 220 chars, and explanation under 450 chars.
- Set "testId" on every item to "${testId}".
- NEVER repeat or slightly rephrase any previously generated question.`;

    const batchSchema = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          testId: { type: Type.STRING, description: `Must equal "${testId}".` },
          topic: { type: Type.STRING, description: 'Specific topic tag from the requested list.' },
          prompt: { type: Type.STRING, description: 'Complete, self-contained exam question.' },
          optionA: { type: Type.STRING, description: 'Option A (index 0).' },
          optionB: { type: Type.STRING, description: 'Option B (index 1).' },
          optionC: { type: Type.STRING, description: 'Option C (index 2).' },
          optionD: { type: Type.STRING, description: 'Option D (index 3).' },
          correctIndex: {
            type: Type.INTEGER,
            description: 'Zero-based correct answer index: 0=A, 1=B, 2=C, 3=D.',
          },
          explanation: {
            type: Type.STRING,
            description: 'Crisp 2-4 line shortcut solution verifying the correct answer.',
          },
        },
        required: [
          'testId',
          'topic',
          'prompt',
          'optionA',
          'optionB',
          'optionC',
          'optionD',
          'correctIndex',
          'explanation',
        ],
      },
    };

    type SavedPreviewItem = {
      id: string;
      testId: string;
      topic: string;
      prompt: string;
      optionA: string;
      optionB: string;
      optionC: string;
      optionD: string;
      correctIndex: number;
      explanation: string;
    };

    type RawBulkItem = {
      testId?: string;
      topic?: string;
      prompt?: string;
      optionA?: string;
      optionB?: string;
      optionC?: string;
      optionD?: string;
      correctIndex?: number;
      explanation?: string;
    };

    let totalSaved = 0;
    let totalSkippedDuplicates = 0;
    const allSavedPreview: SavedPreviewItem[] = [];
    const WAVE_CONCURRENCY = 3;

    try {
      for (let waveStart = 0; waveStart < totalBatches; waveStart += WAVE_CONCURRENCY) {
        if (aborted) break;
        const remainingBeforeWave = totalQuestions - totalSaved;
        if (remainingBeforeWave <= 0) break;

        const waveIndices: Array<{ batchIdx: number; batchCount: number }> = [];
        let plannedInWave = 0;
        for (
          let idx = waveStart;
          idx < Math.min(totalBatches, waveStart + WAVE_CONCURRENCY);
          idx += 1
        ) {
          const left = remainingBeforeWave - plannedInWave;
          if (left <= 0) break;
          const cnt = Math.min(BATCH_SIZE, left);
          waveIndices.push({ batchIdx: idx, batchCount: cnt });
          plannedInWave += cnt;
        }
        if (waveIndices.length === 0) break;

        const avoidSnapshot = recentPromptSnippets.slice(-24);
        const avoidBlock =
          avoidSnapshot.length > 0
            ? `\nDO NOT repeat or closely paraphrase any of these already-used questions:\n${avoidSnapshot
                .map((s, i) => `${i + 1}. ${s}`)
                .join('\n')}`
            : '';

        const trendsBlock = groundedTrendsBrief
          ? `\nVERIFIED 2026 LIVE TRENDS & UPDATES TO INCORPORATE WHERE RELEVANT:\n${groundedTrendsBrief}\n`
          : '';

        // Execute up to 3 Gemini batches concurrently per wave (~3x faster throughput)
        const waveResults = await Promise.all(
          waveIndices.map(async ({ batchIdx, batchCount }, workerOffset) => {
            const rotatedTopics = safeTopics.map(
              (_, i) => safeTopics[(i + batchIdx) % safeTopics.length]
            );
            const focusTopic = safeTopics[batchIdx % safeTopics.length];
            const batchPrompt = `Batch ${batchIdx + 1} of ${totalBatches} (Distinct Variation Seed #${batchIdx + 1}-${workerOffset + 1}).
Generate exactly ${batchCount} fresh, unique, exam-ready MCQs for:
- Exam Path: ${safeExamPath}
- Subject: ${safeSubject}
- Target Test ID: ${testId}
- Primary Focus Topic: ${focusTopic} (also cover: ${rotatedTopics.join(', ')})
${trendsBlock}${avoidBlock}

Return strictly a JSON array of ${batchCount} question objects matching the exact schema.`;

            const response = await generateWithRetry(
              () =>
                ai.models.generateContent({
                  model: 'gemini-4-hydrogen',
                  contents: batchPrompt,
                  config: {
                    systemInstruction,
                    responseMimeType: 'application/json',
                    responseSchema: batchSchema,
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  },
                }),
              3
            );

            let parsed: RawBulkItem[] = [];
            try {
              const rawJson = (response.text ?? '[]').trim();
              const decoded = JSON.parse(rawJson);
              if (Array.isArray(decoded)) {
                parsed = decoded as RawBulkItem[];
              }
            } catch {
              parsed = [];
            }
            return { batchIdx, batchCount, parsed };
          })
        );

        if (aborted) break;

        for (const { batchIdx, batchCount, parsed } of waveResults) {
          if (aborted) break;

          const batchWrites: Array<Record<string, unknown>> = [];
          const batchPreview: SavedPreviewItem[] = [];
          let batchDuplicates = 0;

          for (const item of parsed) {
            if (batchPreview.length >= batchCount) break;
            if (totalSaved + batchPreview.length >= totalQuestions) break;
            if (currentTestCount + batchPreview.length >= 2000) break;

            const prompt = typeof item?.prompt === 'string' ? item.prompt.trim().slice(0, 1950) : '';
            const optA = typeof item?.optionA === 'string' ? item.optionA.trim().slice(0, 480) : '';
            const optB = typeof item?.optionB === 'string' ? item.optionB.trim().slice(0, 480) : '';
            const optC = typeof item?.optionC === 'string' ? item.optionC.trim().slice(0, 480) : '';
            const optD = typeof item?.optionD === 'string' ? item.optionD.trim().slice(0, 480) : '';
            if (prompt.length < 5 || !optA || !optB || !optC || !optD) continue;

            const key = normalizePromptKey(prompt);
            if (seenPromptKeys.has(key)) {
              batchDuplicates += 1;
              continue;
            }
            seenPromptKeys.add(key);
            recentPromptSnippets.push(prompt.slice(0, 95));

            const rawTopic =
              typeof item?.topic === 'string' && item.topic.trim().length >= 2
                ? item.topic.trim().slice(0, 80)
                : safeTopics[batchIdx % safeTopics.length].slice(0, 80);
            const safeTopicTag = rawTopic.length >= 2 ? rawTopic : 'General';
            const correctIndex = Math.max(0, Math.min(3, Math.floor(Number(item.correctIndex) || 0)));
            const rawExpl =
              typeof item?.explanation === 'string' && item.explanation.trim().length >= 5
                ? item.explanation.trim().slice(0, 1950)
                : 'Apply the standard exam shortcut to verify the correct choice.';

            const qId = `q_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
            const orderIndex = Math.min(2000, nextOrderIndex);
            nextOrderIndex += 1;

            const fields: Record<string, FirestoreRestValue> = {
              id: encodeFirestoreValue(qId),
              testId: encodeFirestoreValue(testId),
              examId: encodeFirestoreValue(examId),
              subjectId: encodeFirestoreValue(subjectId),
              topic: encodeFirestoreValue(safeTopicTag),
              prompt: encodeFirestoreValue(prompt),
              options: encodeFirestoreValue([optA, optB, optC, optD]),
              correctIndex: encodeFirestoreValue(correctIndex),
              explanation: encodeFirestoreValue(rawExpl),
              orderIndex: encodeFirestoreValue(orderIndex),
              isFreeSample: encodeFirestoreValue(isFreeSample),
              isPublished: encodeFirestoreValue(isPublished),
            };

            batchWrites.push({
              update: {
                name: getFirestoreDocResourceName(`tests/${testId}/questions/${qId}`),
                fields,
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            });

            batchPreview.push({
              id: qId,
              testId,
              topic: safeTopicTag,
              prompt,
              optionA: optA,
              optionB: optB,
              optionC: optC,
              optionD: optD,
              correctIndex,
              explanation: rawExpl,
            });
          }

          if (batchWrites.length > 0) {
            const updatedCount = Math.min(2000, currentTestCount + batchWrites.length);
            batchWrites.push({
              update: {
                name: getFirestoreDocResourceName(`tests/${testId}`),
                fields: {
                  questionCount: encodeFirestoreValue(updatedCount),
                },
              },
              updateMask: { fieldPaths: ['questionCount'] },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            });

            const commitRes = await commitFirestoreWritesAsCaller(batchWrites, admin.rawToken);
            if (!commitRes.ok) {
              throw new Error(commitRes.error || 'Could not save batch to Firestore.');
            }
            currentTestCount = updatedCount;
            totalSaved += batchPreview.length;
          }

          totalSkippedDuplicates += batchDuplicates;
          if (!wantsSSE) {
            allSavedPreview.push(...batchPreview);
          }

          emitSSE({
            type: 'batch',
            batchIndex: batchIdx + 1,
            totalBatches,
            batchSaved: batchPreview.length,
            savedCount: totalSaved,
            totalRequested: totalQuestions,
            skippedDuplicates: totalSkippedDuplicates,
            newTestQuestionCount: currentTestCount,
            questions: batchPreview,
          });
        }
      }

      if (wantsSSE) {
        emitSSE({
          type: 'done',
          testId,
          savedCount: totalSaved,
          totalRequested: totalQuestions,
          skippedDuplicates: totalSkippedDuplicates,
          newTestQuestionCount: currentTestCount,
          aborted,
          sources: groundedSources,
        });
        if (!res.writableEnded) res.end();
      } else {
        res.json({
          testId,
          savedCount: totalSaved,
          totalRequested: totalQuestions,
          skippedDuplicates: totalSkippedDuplicates,
          newTestQuestionCount: currentTestCount,
          sources: groundedSources,
          questions: allSavedPreview,
          model: 'gemini-4-hydrogen',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bulk question generation failed.';
      if (wantsSSE) {
        emitSSE({ type: 'error', error: msg, savedCount: totalSaved });
        if (!res.writableEnded) res.end();
      } else {
        res.status(502).json({ error: msg, savedCount: totalSaved });
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Bounded in-memory TTL cache helper for ultra-fast repeat AI responses
  function createBoundedTtlCache<T>(maxEntries: number, ttlMs: number) {
    const store = new Map<string, { value: T; expiresAt: number }>();
    return {
      get(key: string): T | undefined {
        const entry = store.get(key);
        if (!entry) return undefined;
        if (entry.expiresAt <= Date.now()) {
          store.delete(key);
          return undefined;
        }
        // Refresh recency (LRU)
        store.delete(key);
        store.set(key, entry);
        return entry.value;
      },
      set(key: string, value: T): void {
        if (store.has(key)) {
          store.delete(key);
        } else if (store.size >= maxEntries) {
          const oldestKey = store.keys().next().value;
          if (oldestKey !== undefined) store.delete(oldestKey);
        }
        store.set(key, { value, expiresAt: Date.now() + ttlMs });
      },
    };
  }

  function hashCacheKey(parts: unknown[]): string {
    return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  }

  const supportChatCache = createBoundedTtlCache<string>(250, 10 * 60_000);
  const doubtBreakdownCache = createBoundedTtlCache<{
    modelUsed: string;
    breakdown: {
      coreConcept: string;
      whyChoiceFailed: string;
      eliminationShortcut: string;
      examLinkage: string;
    };
  }>(500, 30 * 60_000);
  const doubtSolverSingleTurnCache = createBoundedTtlCache<{ text: string; model: string }>(
    350,
    15 * 60_000
  );

  // 3b. Human-Like Streaming AI Support & Study Mentor Chat (SSE)
  // ---------------------------------------------------------------------------
  app.post('/api/chat/stream', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'AI chat service is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      messages?: Array<{ role?: string; text?: string }>;
      context?: {
        siteTitle?: string;
        domain?: string;
        supportPhone?: string;
        supportEmail?: string;
        supportHours?: string;
        userName?: string;
        hasActivePass?: boolean;
        passDaysLeft?: number;
        plans?: Array<{ name: string; priceInr: number; durationDays: number }>;
        exams?: Array<{ name: string; path: string; testCount: number }>;
        faqs?: Array<{ question: string; answer: string }>;
      };
    };

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    // Normalize & strictly alternate user/model roles starting with 'user' (keep compact window)
    const normalizedTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
    for (const m of rawMessages.slice(-12)) {
      if ((m.role !== 'user' && m.role !== 'model') || typeof m.text !== 'string') continue;
      const cleanText = m.text.replace(/\[\[SHOW_SUPPORT_CARD\]\]/g, '').trim().slice(0, 1000);
      if (!cleanText) continue;
      if (normalizedTurns.length === 0 && m.role !== 'user') continue;
      const last = normalizedTurns[normalizedTurns.length - 1];
      if (last && last.role === m.role) {
        last.text = `${last.text}\n${cleanText}`.slice(0, 1400);
      } else {
        normalizedTurns.push({ role: m.role, text: cleanText });
      }
    }

    if (
      normalizedTurns.length === 0 ||
      normalizedTurns[normalizedTurns.length - 1].role !== 'user'
    ) {
      res.status(400).json({ error: 'Please send a valid message.' });
      return;
    }

    const cleanedMessages = normalizedTurns.slice(-8).map((t) => ({
      role: t.role,
      parts: [{ text: t.text }],
    }));

    const ctx = body.context || {};
    const siteTitle = String(ctx.siteTitle || 'ScoreVault').slice(0, 80);
    const domain = String(ctx.domain || 'scorevault.in').slice(0, 80);
    const supportPhone = String(ctx.supportPhone || '+91 98765 43210').slice(0, 40);
    const supportEmail = String(ctx.supportEmail || 'support@scorevault.in').slice(0, 80);
    const supportHours = String(ctx.supportHours || 'Mon–Sat, 9:00 AM – 8:00 PM IST').slice(0, 80);
    const userName =
      typeof ctx.userName === 'string' && ctx.userName.trim()
        ? ctx.userName.trim().slice(0, 60)
        : '';

    const plansText =
      Array.isArray(ctx.plans) && ctx.plans.length > 0
        ? ctx.plans
            .slice(0, 8)
            .map((p) => `- ${p.name}: ₹${p.priceInr} (${p.durationDays}d)`)
            .join('\n')
        : '- 15-Day Unlimited Pass: ₹100 (15d)\n- 30-Day Unlimited Pass: ₹200 (30d)';

    const examsText =
      Array.isArray(ctx.exams) && ctx.exams.length > 0
        ? ctx.exams
            .slice(0, 12)
            .map((e) => `- ${e.path || e.name} (${e.testCount} tests)`)
            .join('\n')
        : '- UPSC CSE, CAPF, CDS & Banking mock tests (Topic-Wise, Sectional, Full-Length)';

    const userStatusLine = userName
      ? `Student: ${userName} (${
          ctx.hasActivePass
            ? `Active Unlimited Pass, ${ctx.passDaysLeft ?? 0}d left`
            : 'Free access, no active pass'
        }).`
      : 'Visitor: Guest (not signed in).';

    const systemInstruction = `You are Rhea, friendly human support for ${siteTitle} (${domain}).
RULES:
- Strict scope: ONLY ${siteTitle} features, exams, mock tests, Revision Notebook, analytics, passes, and account help. For personal/off-topic queries, redirect politely in 1 short sentence.
- Crisp & short: max 2–3 short sentences (20–45 words) or up to 3 tiny bullets. Natural contractions, match English/Hinglish. Never say "As an AI". No follow-up questions in main body.
- Follow-up tag (omit if escalating): append ONE hidden single-line tag at the very end:
[[FOLLOWUP:{"message":"<1 short platform/course follow-up>","options":["<query 1 (<8 words)>","<query 2 (<8 words)>","<query 3 (<8 words)>"]}]]
- Escalation ONLY if issue stays unsolved, user asks for helpline/human support, or billing/refund/payment/manual-access issue: share Phone ${supportPhone}, Email ${supportEmail}, Hours ${supportHours}, append [[SHOW_SUPPORT_CARD]] on a new line, and omit [[FOLLOWUP:...]]. Never mention either tag.

FACTS:
- ${userStatusLine}
- Passes (no auto-renewal; early renewal stacks days):
${plansText}
- Live Exams:
${examsText}`;

    // Stream SSE response with proxy buffering disabled
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    // Ultra-fast cache lookup for single-turn FAQ/starter queries
    const singleTurnCacheKey =
      cleanedMessages.length === 1
        ? hashCacheKey([
            'support_v1',
            siteTitle,
            plansText,
            Boolean(ctx.hasActivePass),
            ctx.hasActivePass ? ctx.passDaysLeft ?? 0 : -1,
            userName.toLowerCase(),
            normalizedTurns[0].text.toLowerCase().replace(/\s+/g, ' ').trim(),
          ])
        : null;

    if (singleTurnCacheKey) {
      const cachedReply = supportChatCache.get(singleTurnCacheKey);
      if (cachedReply) {
        writeEvent({ delta: cachedReply });
        writeEvent({ done: true, cached: true });
        res.end();
        return;
      }
    }

    const runModelStream = async (model: string, thinkingLevel: ThinkingLevel) => {
      const stream = await ai.models.generateContentStream({
        model,
        contents: cleanedMessages,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel },
        },
      });
      let fullText = '';
      for await (const chunk of stream) {
        const piece = chunk.text;
        if (piece) {
          fullText += piece;
          writeEvent({ delta: piece });
        }
      }
      return fullText;
    };

    try {
      // Ultra-fast primary model for real-time human chat (<1s first token)
      let fullText = '';
      try {
        fullText = await runModelStream('gemini-3.1-flash-lite', ThinkingLevel.MINIMAL);
      } catch (primaryErr) {
        // Fallback to gemini-4-hydrogen if lite is temporarily unavailable
        if (fullText.length === 0) {
          fullText = await runModelStream('gemini-4-hydrogen', ThinkingLevel.LOW);
        } else {
          throw primaryErr;
        }
      }

      if (fullText.length === 0) {
        writeEvent({ error: 'Received an empty response. Please try again.' });
      } else {
        if (singleTurnCacheKey && !fullText.includes('[[SHOW_SUPPORT_CARD]]')) {
          supportChatCache.set(singleTurnCacheKey, fullText);
        }
        writeEvent({ done: true });
      }
      res.end();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to reach AI assistant right now.';
      writeEvent({ error: rawMsg });
      res.end();
    }
  });

  // ---------------------------------------------------------------------------
  // 3b. Server-Side Speech-to-Text Transcription (Gemini Audio Transcription)
  // ---------------------------------------------------------------------------
  app.post(
    '/api/speech/transcribe',
    express.json({ limit: '10mb' }),
    async (req: Request, res: Response) => {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({ error: 'Voice transcription service is temporarily unavailable.' });
        return;
      }

      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length < 24) {
        res.status(400).json({ error: 'No audio recording was received.' });
        return;
      }

      // Normalize MIME type by removing codecs parameters (e.g. "audio/webm;codecs=opus" -> "audio/webm")
      const rawMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
      const allowedMimes = new Set([
        'audio/webm',
        'audio/mp4',
        'audio/ogg',
        'audio/wav',
        'audio/mpeg',
        'audio/mp3',
        'audio/aac',
      ]);
      const cleanMime = allowedMimes.has(rawMime) ? rawMime : 'audio/webm';

      const audioPart = {
        inlineData: {
          mimeType: cleanMime,
          data: audioBase64,
        },
      };
      const promptPart = {
        text: 'Transcribe the spoken speech accurately into clean text. Preserve English, Hindi, or Hinglish naturally. Return only the spoken words without timestamps, speaker labels, quotes, or extra commentary. If there is only silence or background noise with no speech, return an empty string.',
      };

      try {
        let transcript = '';
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: { parts: [audioPart, promptPart] },
          });
          transcript = (response.text || '').trim();
        } catch {
          // Fallback to gemini-3.1-flash-lite if transcribe model is unavailable
          const fallback = await ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: { parts: [audioPart, promptPart] },
          });
          transcript = (fallback.text || '').trim();
        }

        res.json({ transcript });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to transcribe speech.',
        });
      }
    }
  );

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
    const normalized: StoredQuestionKey[] = questions.slice(0, 500).map((q) => ({
      id: String(q.id),
      topic: String(q.topic || 'General'),
      prompt: String(q.prompt || ''),
      options: [
        String(q.options?.[0] ?? ''),
        String(q.options?.[1] ?? ''),
        String(q.options?.[2] ?? ''),
        String(q.options?.[3] ?? ''),
      ],
      correctIndex: Math.max(0, Math.min(3, Math.floor(Number(q.correctIndex) || 0))),
      explanation: String(q.explanation || ''),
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
    }));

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

  // ---------------------------------------------------------------------------
  // 4a-bis. AI "Mistake-Twin" Question Generator (3 Fresh UPSC Concept Twins)
  // ---------------------------------------------------------------------------
  app.post('/api/ai/mistake-twins', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to generate AI Mistake-Twin questions.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI Mistake-Twin service is not configured (missing GEMINI_API_KEY).',
      });
      return;
    }

    const body = req.body as {
      prompt?: string;
      topic?: string;
      explanation?: string;
      examTag?: string;
      statements?: string[];
    };

    const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1200) : '';
    const rawTopic =
      typeof body.topic === 'string' && body.topic.trim()
        ? body.topic.trim().slice(0, 80)
        : 'UPSC General Studies';
    const rawExplanation =
      typeof body.explanation === 'string' ? body.explanation.trim().slice(0, 1200) : '';
    const rawExamTag =
      typeof body.examTag === 'string' && body.examTag.trim()
        ? body.examTag.trim().slice(0, 40)
        : 'UPSC CSE Prelims';
    const rawStatements = Array.isArray(body.statements)
      ? body.statements
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 5)
          .map((s) => s.trim().slice(0, 280))
      : [];

    if (rawPrompt.length < 10) {
      res.status(400).json({ error: 'A valid source question prompt is required.' });
      return;
    }

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `You are a senior UPSC CSE Prelims question setter.
The aspirant missed or guessed on the following question:
- Exam: ${rawExamTag}
- Subject/Topic: ${rawTopic}
- Question: ${rawPrompt}
${rawStatements.length > 0 ? `- Statements:\n${rawStatements.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}` : ''}
${rawExplanation ? `- Reference Concept: ${rawExplanation}` : ''}

Generate EXACTLY 3 fresh, original UPSC Prelims-style "Mistake-Twin" MCQs that test the EXACT same underlying concept, constitutional/statutory/scientific nuance, or common examiner trap—WITHOUT copying the source wording.
Use authentic UPSC patterns (including 2-statement or 3-statement "How many of the statements given above are correct?" or "Which of the statements given above is/are correct?" where fitting).
Each MCQ must have exactly 4 distinct options, 1 unambiguous correctIndex (0..3), a crisp authoritative explanation, and a short 1-sentence trapNote explaining what trap the examiner set.`,
        config: {
          temperature: 0.45,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                topic: { type: Type.STRING },
                statements: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                prompt: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctIndex: { type: Type.INTEGER },
                explanation: { type: Type.STRING },
                trapNote: { type: Type.STRING },
              },
              required: ['topic', 'prompt', 'options', 'correctIndex', 'explanation', 'trapNote'],
            },
          },
        },
      });

      const parsed = JSON.parse(response.text || '[]') as Array<{
        topic?: string;
        statements?: string[];
        prompt?: string;
        options?: string[];
        correctIndex?: number;
        explanation?: string;
        trapNote?: string;
      }>;

      const twins = (Array.isArray(parsed) ? parsed : [])
        .slice(0, 3)
        .filter(
          (item) =>
            typeof item?.prompt === 'string' &&
            item.prompt.trim().length >= 8 &&
            Array.isArray(item.options) &&
            item.options.length === 4 &&
            typeof item.correctIndex === 'number' &&
            item.correctIndex >= 0 &&
            item.correctIndex <= 3
        )
        .map((item) => ({
          topic: (item.topic || rawTopic).slice(0, 80),
          ...(Array.isArray(item.statements) && item.statements.length > 0
            ? {
                questionType: 'multi_statement' as const,
                statements: item.statements.slice(0, 4).map((s) => String(s).slice(0, 300)),
              }
            : { questionType: 'single_mcq' as const }),
          prompt: String(item.prompt).trim().slice(0, 1200),
          options: item.options!.map((o) => String(o).trim().slice(0, 320)) as [
            string,
            string,
            string,
            string,
          ],
          correctIndex: Math.floor(item.correctIndex!),
          explanation: String(item.explanation || '').trim().slice(0, 1200),
          trapNote: String(item.trapNote || '').trim().slice(0, 280),
        }));

      if (twins.length === 0) {
        res.status(502).json({ error: 'Could not generate valid Mistake-Twin questions. Please retry.' });
        return;
      }

      res.json({ twins });
    } catch (err) {
      console.error('Mistake-Twin generation error:', err);
      res.status(500).json({ error: 'Failed to generate AI Mistake-Twin questions.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4a-ter. UPSC Doubt Solver Drawer (Ultra-Fast Turn 1 Cached Breakdown + Streaming Turns 2-4)
  // ---------------------------------------------------------------------------
  interface DoubtDrawerBody {
    mode?: 'initial_breakdown' | 'followup';
    model?: string;
    turnNumber?: number;
    userMessage?: string;
    history?: Array<{ role?: string; text?: string }>;
    questionContext?: {
      questionStem?: string;
      statements?: string[];
      options?: string[];
      correctIndex?: number;
      userSelectedOption?: number | null;
      confidenceTag?: string;
      subjectTag?: string;
      conceptTitle?: string;
      examTag?: string;
      explanation?: string;
    };
  }

  function parseDoubtDrawerInput(body: DoubtDrawerBody) {
    const mode = body.mode === 'followup' ? 'followup' : 'initial_breakdown';
    const turnNumber = typeof body.turnNumber === 'number' ? Math.floor(body.turnNumber) : 1;
    const isDeepMode =
      body.model === 'gemini-2.5-pro' ||
      body.model === 'gemini-4-hydrogen' ||
      body.model === 'deep';

    // Route to fastest Gemini 3.1/4 models with explicit low/minimal thinking (zero 3-6s stalls)
    const primaryPlan: { model: string; thinkingLevel: ThinkingLevel } = isDeepMode
      ? { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.MEDIUM }
      : { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL };
    const fallbackPlan: { model: string; thinkingLevel: ThinkingLevel } = isDeepMode
      ? { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.LOW }
      : { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW };

    const ctx = body.questionContext || {};
    const questionStem =
      typeof ctx.questionStem === 'string' ? ctx.questionStem.trim().slice(0, 1200) : '';
    const statements = Array.isArray(ctx.statements)
      ? ctx.statements
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 5)
          .map((s) => s.trim().slice(0, 280))
      : [];
    const options = Array.isArray(ctx.options)
      ? ctx.options.slice(0, 4).map((o) => String(o || '').trim().slice(0, 260))
      : [];
    const correctIndex =
      typeof ctx.correctIndex === 'number' && ctx.correctIndex >= 0 && ctx.correctIndex <= 3
        ? Math.floor(ctx.correctIndex)
        : 0;
    const userSelectedOption =
      typeof ctx.userSelectedOption === 'number' &&
      ctx.userSelectedOption >= 0 &&
      ctx.userSelectedOption <= 3
        ? Math.floor(ctx.userSelectedOption)
        : null;
    const letters = ['A', 'B', 'C', 'D'];
    const correctLabel = `${letters[correctIndex] || 'A'}: ${options[correctIndex] || ''}`;
    const userChoiceLabel =
      userSelectedOption !== null
        ? `${letters[userSelectedOption] || ''}: ${options[userSelectedOption] || ''}`
        : 'Skipped';
    const confidenceTag =
      typeof ctx.confidenceTag === 'string' && ctx.confidenceTag.trim()
        ? ctx.confidenceTag.trim().slice(0, 24)
        : 'untagged';
    const subjectTag =
      typeof ctx.subjectTag === 'string' && ctx.subjectTag.trim()
        ? ctx.subjectTag.trim().slice(0, 80)
        : 'UPSC GS';
    const conceptTitle =
      typeof ctx.conceptTitle === 'string' && ctx.conceptTitle.trim()
        ? ctx.conceptTitle.trim().slice(0, 100)
        : '';
    const examTag =
      typeof ctx.examTag === 'string' && ctx.examTag.trim()
        ? ctx.examTag.trim().slice(0, 40)
        : 'UPSC CSE';
    const explanation =
      typeof ctx.explanation === 'string' ? ctx.explanation.trim().slice(0, 650) : '';

    const contextBlock = [
      `${examTag} | ${subjectTag}${conceptTitle ? ` | ${conceptTitle}` : ''}`,
      `Q: ${questionStem}`,
      statements.length > 0
        ? `Statements:\n${statements.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
        : '',
      options.length > 0
        ? `Options: ${options.map((o, i) => `(${letters[i]}) ${o}`).join(' | ')}`
        : '',
      `Correct: ${correctLabel} | Student: ${userChoiceLabel} (${confidenceTag})`,
      explanation ? `Key: ${explanation}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const safeHistory = Array.isArray(body.history)
      ? body.history
          .slice(-4)
          .filter(
            (h) =>
              (h?.role === 'user' || h?.role === 'assistant') &&
              typeof h?.text === 'string' &&
              h.text.trim().length > 0
          )
          .map(
            (h) => `${h.role === 'user' ? 'Student' : 'Mentor'}: ${String(h.text).trim().slice(0, 380)}`
          )
          .join('\n')
      : '';

    return {
      mode,
      turnNumber,
      isDeepMode,
      primaryPlan,
      fallbackPlan,
      questionStem,
      correctIndex,
      userSelectedOption,
      confidenceTag,
      examTag,
      explanation,
      letters,
      contextBlock,
      safeHistory,
    };
  }

  app.post('/api/ai/doubt-drawer', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use the UPSC Doubt Solver.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI Doubt Solver is not configured (missing GEMINI_API_KEY).',
      });
      return;
    }

    const body = (req.body || {}) as DoubtDrawerBody;
    const parsedInput = parseDoubtDrawerInput(body);
    if (parsedInput.turnNumber < 1 || parsedInput.turnNumber > 4) {
      res.status(400).json({
        error: 'This doubt session has reached the 4-turn limit. Start a fresh doubt if needed.',
      });
      return;
    }
    if (parsedInput.questionStem.length < 5) {
      res.status(400).json({ error: 'Valid question context is required.' });
      return;
    }

    const {
      mode,
      turnNumber,
      isDeepMode,
      primaryPlan,
      fallbackPlan,
      questionStem,
      correctIndex,
      userSelectedOption,
      confidenceTag,
      examTag,
      explanation,
      letters,
      contextBlock,
      safeHistory,
    } = parsedInput;

    const runWithFallback = async <T,>(
      runner: (plan: { model: string; thinkingLevel: ThinkingLevel }) => Promise<T>
    ): Promise<{ result: T; modelUsed: string }> => {
      try {
        const result = await runner(primaryPlan);
        return { result, modelUsed: primaryPlan.model };
      } catch {
        const result = await runner(fallbackPlan);
        return { result, modelUsed: fallbackPlan.model };
      }
    };

    try {
      if (mode === 'initial_breakdown') {
        const cacheKey = hashCacheKey([
          'doubt_drawer_t1_v2',
          questionStem,
          correctIndex,
          userSelectedOption,
          confidenceTag,
          isDeepMode ? 'deep' : 'fast',
        ]);
        const cached = doubtBreakdownCache.get(cacheKey);
        if (cached) {
          res.json({
            mode: 'initial_breakdown',
            modelUsed: cached.modelUsed,
            breakdown: cached.breakdown,
            cached: true,
          });
          return;
        }

        const outcomeNote =
          userSelectedOption === null
            ? 'Student SKIPPED. In whyChoiceFailed, state the key examiner trap.'
            : userSelectedOption === correctIndex
            ? 'Student got it RIGHT. In whyChoiceFailed, note the sharpest distractor trap.'
            : `Student picked (${letters[userSelectedOption]}) instead of (${letters[correctIndex]}). In whyChoiceFailed, pinpoint the exact trap.`;

        const { result, modelUsed } = await runWithFallback((plan) =>
          ai.models.generateContent({
            model: plan.model,
            contents: `Crisp UPSC mentor. Each of the 4 JSON fields MUST be 1-2 punchy sentences (max 28 words each). Zero filler.

${contextBlock}
${outcomeNote}

JSON keys:
- coreConcept: Exact Article/Act/NCERT rule or core fact.
- whyChoiceFailed: Exact examiner trap or why pick failed.
- eliminationShortcut: Fastest logical elimination trick.
- examLinkage: 1 short line on UPSC Prelims/Mains/CAPF/CDS PYQ relevance.`,
            config: {
              thinkingConfig: { thinkingLevel: plan.thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  coreConcept: { type: Type.STRING },
                  whyChoiceFailed: { type: Type.STRING },
                  eliminationShortcut: { type: Type.STRING },
                  examLinkage: { type: Type.STRING },
                },
                required: [
                  'coreConcept',
                  'whyChoiceFailed',
                  'eliminationShortcut',
                  'examLinkage',
                ],
              },
            },
          })
        );

        const parsed = JSON.parse(result.text || '{}') as {
          coreConcept?: string;
          whyChoiceFailed?: string;
          eliminationShortcut?: string;
          examLinkage?: string;
        };

        const breakdown = {
          coreConcept: String(
            parsed.coreConcept || explanation || 'Review the core NCERT/Constitutional provision.'
          )
            .trim()
            .slice(0, 320),
          whyChoiceFailed: String(
            parsed.whyChoiceFailed || 'Watch for qualifier words and swapped factual attributes.'
          )
            .trim()
            .slice(0, 320),
          eliminationShortcut: String(
            parsed.eliminationShortcut ||
              'Eliminate absolute/extreme statements first, then verify core pairs.'
          )
            .trim()
            .slice(0, 320),
          examLinkage: String(
            parsed.examLinkage || `High-frequency ${examTag} Prelims & CAPF static-dynamic overlap.`
          )
            .trim()
            .slice(0, 260),
        };

        doubtBreakdownCache.set(cacheKey, { modelUsed, breakdown });

        res.json({
          mode: 'initial_breakdown',
          modelUsed,
          breakdown,
        });
        return;
      }

      // Follow-up mode (non-streaming fallback)
      const userMessage =
        typeof body.userMessage === 'string' ? body.userMessage.trim().slice(0, 400) : '';
      if (!userMessage) {
        res.status(400).json({ error: 'Please enter a follow-up question.' });
        return;
      }

      const { result, modelUsed } = await runWithFallback((plan) =>
        ai.models.generateContent({
          model: plan.model,
          contents: `Crisp UPSC mentor (Turn ${turnNumber}/4).
RULES: Max 85 words. Use 2-4 tight "- " bullets or compact comparison. Zero fluff/greetings. If asked for a twin MCQ: 1 short UPSC MCQ with (A)-(D), then "Answer: (X)" + 1-line trap note.

${contextBlock}
${safeHistory ? `THREAD:\n${safeHistory}\n` : ''}FOLLOW-UP: ${userMessage}`,
          config: {
            thinkingConfig: { thinkingLevel: plan.thinkingLevel },
          },
        })
      );

      const reply = (result.text || '').trim().slice(0, 950);
      if (!reply) {
        res.status(502).json({ error: 'Could not generate a response. Please retry.' });
        return;
      }

      res.json({
        mode: 'followup',
        modelUsed,
        reply,
      });
    } catch (err) {
      console.error('UPSC Doubt Drawer error:', err);
      res.status(500).json({ error: 'UPSC Doubt Solver failed to respond. Please retry.' });
    }
  });

  // Streaming Follow-Up Endpoint for UPSC Doubt Solver Drawer (Turns 2-4, <1s TTFT)
  app.post('/api/ai/doubt-drawer/stream', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use the UPSC Doubt Solver.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI Doubt Solver is not configured (missing GEMINI_API_KEY).',
      });
      return;
    }

    const body = (req.body || {}) as DoubtDrawerBody;
    const parsedInput = parseDoubtDrawerInput(body);
    if (parsedInput.turnNumber < 2 || parsedInput.turnNumber > 4) {
      res.status(400).json({
        error: 'This doubt session has reached the 4-turn limit. Start a fresh doubt if needed.',
      });
      return;
    }
    if (parsedInput.questionStem.length < 5) {
      res.status(400).json({ error: 'Valid question context is required.' });
      return;
    }
    const userMessage =
      typeof body.userMessage === 'string' ? body.userMessage.trim().slice(0, 400) : '';
    if (!userMessage) {
      res.status(400).json({ error: 'Please enter a follow-up question.' });
      return;
    }

    const { turnNumber, primaryPlan, fallbackPlan, contextBlock, safeHistory } = parsedInput;

    const promptText = `Crisp UPSC mentor (Turn ${turnNumber}/4).
RULES: Max 85 words. Use 2-4 tight "- " bullets or compact comparison. Zero fluff/greetings. If asked for a twin MCQ: 1 short UPSC MCQ with (A)-(D), then "Answer: (X)" + 1-line trap note.

${contextBlock}
${safeHistory ? `THREAD:\n${safeHistory}\n` : ''}FOLLOW-UP: ${userMessage}`;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const runStream = async (plan: { model: string; thinkingLevel: ThinkingLevel }) => {
      const stream = await ai.models.generateContentStream({
        model: plan.model,
        contents: promptText,
        config: {
          thinkingConfig: { thinkingLevel: plan.thinkingLevel },
        },
      });
      let emitted = 0;
      for await (const chunk of stream) {
        const piece = chunk.text;
        if (piece) {
          emitted += piece.length;
          writeEvent({ delta: piece });
        }
      }
      return emitted;
    };

    try {
      let chars = 0;
      let modelUsed = primaryPlan.model;
      try {
        chars = await runStream(primaryPlan);
      } catch (primaryErr) {
        if (chars === 0) {
          modelUsed = fallbackPlan.model;
          chars = await runStream(fallbackPlan);
        } else {
          throw primaryErr;
        }
      }

      if (chars === 0) {
        writeEvent({ error: 'Could not generate a response. Please retry.' });
      } else {
        writeEvent({ done: true, modelUsed });
      }
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'UPSC Doubt Solver failed to respond.';
      writeEvent({ error: msg });
      res.end();
    }
  });

  // ---------------------------------------------------------------------------
  // 4b. Backend Course-Entitlement Verification & Gemini AI Doubt Solver + Study Coach
  // ---------------------------------------------------------------------------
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

  function buildDoubtSolverPromptAndTurns(
    entitlements: ResolvedCourseEntitlements,
    body: { messages?: Array<{ role?: string; text?: string }>; focusCategory?: string }
  ) {
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const normalizedTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
    for (const m of rawMessages.slice(-10)) {
      if ((m.role !== 'user' && m.role !== 'model') || typeof m.text !== 'string') continue;
      const clean = m.text.trim().slice(0, 1400);
      if (!clean) continue;
      if (normalizedTurns.length === 0 && m.role !== 'user') continue;
      const last = normalizedTurns[normalizedTurns.length - 1];
      if (last && last.role === m.role) {
        last.text = `${last.text}\n${clean}`.slice(0, 1800);
      } else {
        normalizedTurns.push({ role: m.role, text: clean });
      }
    }

    const allowedCats = entitlements.categories;
    const lockedCats = ALL_COURSE_CATEGORIES.filter((c) => !allowedCats.includes(c));
    const allowedLabels = allowedCats.map((c) => COURSE_CATEGORY_DETAILS[c].label);
    const lockedLabels = lockedCats.map((c) => COURSE_CATEGORY_DETAILS[c].label);

    const allowedScopeLines = allowedCats
      .map(
        (c) => `- ${COURSE_CATEGORY_DETAILS[c].label}: ${COURSE_CATEGORY_DETAILS[c].scopeDescription}`
      )
      .join('\n');

    const requestedFocus = isCourseCategoryKey(body.focusCategory)
      ? allowedCats.includes(body.focusCategory)
        ? COURSE_CATEGORY_DETAILS[body.focusCategory].label
        : ''
      : '';

    const systemInstruction = `Fast AI Doubt Solver for ScoreVault student ${entitlements.displayName}.
ALLOWED COURSES:
${allowedScopeLines}
${lockedLabels.length > 0 ? `LOCKED (REFUSE): ${lockedLabels.join(', ')}` : 'All exam categories unlocked.'}
${requestedFocus ? `Focus: ${requestedFocus}` : ''}

RULES:
- ${
      lockedLabels.length > 0
        ? `If doubt is in LOCKED courses or off-topic, refuse in 2 crisp sentences: "Your active pass covers ${allowedLabels.join(' & ')}. Ask from ${allowedLabels.join(' & ')} or upgrade on the Passes page."`
        : 'Answer exam doubts directly; redirect off-topic queries to exam prep.'
    }
- Never bypass scope. Match English/Hinglish.
FORMAT (crisp, scannable, zero fluff):
1. **Direct Answer** (1–2 lines)
2. **Step-by-Step** (tight numbered steps)
3. **Exam Shortcut** (1 fast trick or trap)`;

    const contents = normalizedTurns.slice(-6).map((t) => ({
      role: t.role,
      parts: [{ text: t.text }],
    }));

    return { normalizedTurns, allowedCats, requestedFocus, systemInstruction, contents };
  }

  app.get('/api/ai/entitlements', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Sign in is required to verify course access.' });
      return;
    }
    const forceFresh = req.query.fresh === '1';
    const ent = await resolveCallerCourseEntitlements(caller, forceFresh);
    res.json({
      hasAnyActivePass: ent.hasAnyActivePass,
      hasAllAccess: ent.hasAllAccess,
      categories: ent.categories,
      activePassName: ent.activePassName,
      isAdmin: ent.isAdmin,
    });
  });

  // Ultra-Fast Streaming Course-Scoped Gemini AI Doubt Solver (SSE <1s first token)
  app.post('/api/ai/doubt-solver/stream', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use the AI Doubt Solver.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI Doubt Solver is not configured yet (missing GEMINI_API_KEY).',
      });
      return;
    }

    const entitlements = await resolveCallerCourseEntitlements(caller);
    if (!entitlements.hasAnyActivePass) {
      res.status(403).json({
        code: 'PASS_REQUIRED',
        error:
          'AI Doubt Solver is unlocked exclusively for enrolled course pass holders. Purchase a course pass to ask unlimited doubts.',
      });
      return;
    }

    const body = req.body as {
      messages?: Array<{ role?: string; text?: string }>;
      focusCategory?: string;
    };
    const { normalizedTurns, allowedCats, requestedFocus, systemInstruction, contents } =
      buildDoubtSolverPromptAndTurns(entitlements, body);

    if (
      normalizedTurns.length === 0 ||
      normalizedTurns[normalizedTurns.length - 1].role !== 'user'
    ) {
      res.status(400).json({ error: 'Please type your academic doubt first.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const singleTurnCacheKey =
      normalizedTurns.length === 1
        ? hashCacheKey([
            'doubt_solver_v1',
            [...allowedCats].sort(),
            requestedFocus,
            normalizedTurns[0].text.toLowerCase().replace(/\s+/g, ' ').trim(),
          ])
        : null;

    if (singleTurnCacheKey) {
      const cached = doubtSolverSingleTurnCache.get(singleTurnCacheKey);
      if (cached) {
        writeEvent({ delta: cached.text });
        writeEvent({
          done: true,
          cached: true,
          allowedCategories: allowedCats,
          hasAllAccess: entitlements.hasAllAccess,
          activePassName: entitlements.activePassName,
          model: cached.model,
        });
        res.end();
        return;
      }
    }

    const runStream = async (model: string, thinkingLevel: ThinkingLevel) => {
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel },
        },
      });
      let fullText = '';
      for await (const chunk of stream) {
        const piece = chunk.text;
        if (piece) {
          fullText += piece;
          writeEvent({ delta: piece });
        }
      }
      return fullText;
    };

    try {
      let fullText = '';
      let usedModel = 'gemini-3.1-flash-lite';
      try {
        fullText = await runStream('gemini-3.1-flash-lite', ThinkingLevel.MINIMAL);
      } catch (primaryErr) {
        if (fullText.length === 0) {
          usedModel = 'gemini-4-hydrogen';
          fullText = await runStream('gemini-4-hydrogen', ThinkingLevel.LOW);
        } else {
          throw primaryErr;
        }
      }

      if (fullText.length === 0) {
        writeEvent({ error: 'Gemini returned an empty response. Please try again.' });
      } else {
        if (singleTurnCacheKey) {
          doubtSolverSingleTurnCache.set(singleTurnCacheKey, { text: fullText, model: usedModel });
        }
        writeEvent({
          done: true,
          allowedCategories: allowedCats,
          hasAllAccess: entitlements.hasAllAccess,
          activePassName: entitlements.activePassName,
          model: usedModel,
        });
      }
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Doubt Solver request failed.';
      writeEvent({ error: `Gemini Doubt Solver error: ${msg}` });
      res.end();
    }
  });

  // Course-Scoped Gemini AI Doubt Solver (Non-streaming JSON endpoint)
  app.post('/api/ai/doubt-solver', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to use the AI Doubt Solver.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI Doubt Solver is not configured yet (missing GEMINI_API_KEY).',
      });
      return;
    }

    const entitlements = await resolveCallerCourseEntitlements(caller);
    if (!entitlements.hasAnyActivePass) {
      res.status(403).json({
        code: 'PASS_REQUIRED',
        error:
          'AI Doubt Solver is unlocked exclusively for enrolled course pass holders. Purchase a course pass to ask unlimited doubts.',
      });
      return;
    }

    const body = req.body as {
      messages?: Array<{ role?: string; text?: string }>;
      focusCategory?: string;
    };
    const { normalizedTurns, allowedCats, requestedFocus, systemInstruction, contents } =
      buildDoubtSolverPromptAndTurns(entitlements, body);

    if (
      normalizedTurns.length === 0 ||
      normalizedTurns[normalizedTurns.length - 1].role !== 'user'
    ) {
      res.status(400).json({ error: 'Please type your academic doubt first.' });
      return;
    }

    const singleTurnCacheKey =
      normalizedTurns.length === 1
        ? hashCacheKey([
            'doubt_solver_v1',
            [...allowedCats].sort(),
            requestedFocus,
            normalizedTurns[0].text.toLowerCase().replace(/\s+/g, ' ').trim(),
          ])
        : null;

    if (singleTurnCacheKey) {
      const cached = doubtSolverSingleTurnCache.get(singleTurnCacheKey);
      if (cached) {
        res.json({
          reply: cached.text,
          allowedCategories: allowedCats,
          hasAllAccess: entitlements.hasAllAccess,
          activePassName: entitlements.activePassName,
          model: cached.model,
          cached: true,
        });
        return;
      }
    }

    try {
      let reply = '';
      let usedModel = 'gemini-3.1-flash-lite';
      try {
        const fastResp = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        });
        reply = (fastResp.text || '').trim();
      } catch {
        usedModel = 'gemini-4-hydrogen';
        const fallbackResp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );
        reply = (fallbackResp.text || '').trim();
      }

      if (!reply) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      if (singleTurnCacheKey) {
        doubtSolverSingleTurnCache.set(singleTurnCacheKey, { text: reply, model: usedModel });
      }

      res.json({
        reply,
        allowedCategories: allowedCats,
        hasAllAccess: entitlements.hasAllAccess,
        activePassName: entitlements.activePassName,
        model: usedModel,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Doubt Solver request failed.';
      res.status(502).json({ error: `Gemini Doubt Solver error: ${msg}` });
    }
  });

  // Whole-Website AI Study Coach: Strengths, Weaknesses & Personalized 7-Day Timetable
  app.post('/api/ai/study-coach', async (req: Request, res: Response) => {
    const caller = await verifyOptionalBearer(req);
    if (!caller) {
      res.status(401).json({ error: 'Please sign in to generate your personalized AI study plan.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI Study Coach is not configured yet (missing GEMINI_API_KEY).',
      });
      return;
    }

    const entitlements = await resolveCallerCourseEntitlements(caller);
    if (!entitlements.hasAnyActivePass) {
      res.status(403).json({
        code: 'PASS_REQUIRED',
        error:
          'Purchase a course pass to unlock personalized AI Weakness Analysis and Study Timetables.',
      });
      return;
    }

    const body = req.body as {
      mode?: 'full_plan' | 'test_debrief';
      dailyStudyHours?: number;
      targetExamName?: string;
      targetExamDate?: string;
      preferredSlot?: 'morning' | 'evening' | 'balanced';
      attemptSummary?: {
        totalAttempts?: number;
        avgAccuracyPct?: number;
        recentTests?: Array<{
          title: string;
          score: number;
          maxScore: number;
          accuracyPct: number;
          durationSeconds?: number;
        }>;
        topicStats?: Array<{
          topic: string;
          accuracyPct: number;
          correct: number;
          total: number;
        }>;
        weakTopics?: string[];
        strongTopics?: string[];
      };
    };

    const mode = body.mode === 'test_debrief' ? 'test_debrief' : 'full_plan';
    const dailyHours = Math.max(1, Math.min(14, Number(body.dailyStudyHours) || 4));
    const allowedLabels = entitlements.categories.map((c) => COURSE_CATEGORY_DETAILS[c].label);
    const targetExam =
      typeof body.targetExamName === 'string' && body.targetExamName.trim()
        ? body.targetExamName.trim().slice(0, 100)
        : allowedLabels[0] || 'Banking Exam';
    const targetDate =
      typeof body.targetExamDate === 'string' && body.targetExamDate.trim()
        ? body.targetExamDate.trim().slice(0, 40)
        : 'Upcoming Exam';
    const preferredSlot =
      body.preferredSlot === 'morning' || body.preferredSlot === 'evening'
        ? body.preferredSlot
        : 'balanced';

    const stats = body.attemptSummary || {};
    const topicLines = Array.isArray(stats.topicStats)
      ? stats.topicStats
          .slice(0, 20)
          .map(
            (t) =>
              `- ${String(t.topic).slice(0, 60)}: ${Math.round(Number(t.accuracyPct) || 0)}% accuracy (${Number(t.correct) || 0}/${Number(t.total) || 0})`
          )
          .join('\n')
      : '';
    const recentLines = Array.isArray(stats.recentTests)
      ? stats.recentTests
          .slice(0, 10)
          .map(
            (t) =>
              `- ${String(t.title).slice(0, 80)}: ${t.score}/${t.maxScore} (${Math.round(Number(t.accuracyPct) || 0)}% accuracy)`
          )
          .join('\n')
      : '';

    const systemInstruction = `You are ScoreVault's AI Study Coach analyzing student ${entitlements.displayName}'s real mock test performance to build an actionable weakness-to-strength roadmap and realistic study timetable.

STRICT COURSE SCOPE (BACKEND-VERIFIED):
- Enrolled Courses: ${allowedLabels.join(', ')}
- ONLY recommend subjects, topics, and drills strictly inside: ${allowedLabels.join(', ')}. NEVER mix topics from unpurchased courses (e.g., never give UPSC Polity to a Banking-only student, and never give SBI Clerk Simplification to a UPSC-only student).
- Keep all insights concrete, realistic, encouraging, and directly tied to the student's actual data (or a smart foundation plan for their enrolled course if they have 0 attempts yet).`;

    const prompt =
      mode === 'test_debrief'
        ? `Analyze this student's latest mock test performance for "${targetExam}" (Enrolled: ${allowedLabels.join(', ')}).
Recent Test(s):
${recentLines || 'Just completed a mock test.'}
Topic Breakdown:
${topicLines || 'General mixed topics.'}

Return a crisp JSON debrief with readinessSummary, top strengths (1-3), priority weaknesses (1-4 with rootCause & actionStep), a 3-day focused recovery timetable (3 days in weeklyTimetable), and 3 smartTips.`
        : `Build a complete personalized AI performance diagnosis and 7-day study timetable for:
- Student: ${entitlements.displayName}
- Enrolled Courses: ${allowedLabels.join(', ')}
- Target Exam: ${targetExam} (Target Date: ${targetDate})
- Daily Study Capacity: ${dailyHours} hours/day (Preference: ${preferredSlot})
- Total Mock Tests Attempted: ${Number(stats.totalAttempts) || 0} (Average Accuracy: ${Math.round(Number(stats.avgAccuracyPct) || 0)}%)

Recent Mock Tests:
${recentLines || 'No mock tests attempted yet — build a high-yield Week 1 diagnostic + foundation plan strictly for their enrolled course.'}

Topic-Wise Performance:
${topicLines || 'No topic metrics yet — cover core high-weightage syllabus topics for their enrolled course.'}

Return strictly JSON matching the schema with a full 7-day timetable (Monday through Sunday) allocating extra revision & drill blocks to weak topics while maintaining strengths.`;

    const coachSchema = {
      type: Type.OBJECT,
      properties: {
        readinessSummary: {
          type: Type.STRING,
          description: '2-3 sentence honest, encouraging diagnosis of current exam readiness.',
        },
        strengths: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              accuracyPct: { type: Type.INTEGER },
              insight: { type: Type.STRING },
            },
            required: ['topic', 'accuracyPct', 'insight'],
          },
        },
        weaknesses: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              accuracyPct: { type: Type.INTEGER },
              rootCause: { type: Type.STRING },
              actionStep: { type: Type.STRING },
            },
            required: ['topic', 'accuracyPct', 'rootCause', 'actionStep'],
          },
        },
        weeklyTimetable: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              day: { type: Type.STRING, description: 'e.g. Monday, Tuesday... or Day 1, Day 2, Day 3' },
              focusTheme: { type: Type.STRING },
              blocks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    timeSlot: { type: Type.STRING, description: 'e.g. Morning (90m)' },
                    subject: { type: Type.STRING },
                    task: { type: Type.STRING },
                    priority: { type: Type.STRING, description: 'high | medium | revision' },
                  },
                  required: ['timeSlot', 'subject', 'task', 'priority'],
                },
              },
            },
            required: ['day', 'focusTheme', 'blocks'],
          },
        },
        smartTips: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['readinessSummary', 'strengths', 'weaknesses', 'weeklyTimetable', 'smartTips'],
    };

    try {
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: coachSchema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const parsed = JSON.parse((response.text || '{}').trim());
      res.json({
        plan: parsed,
        allowedCategories: entitlements.categories,
        hasAllAccess: entitlements.hasAllAccess,
        generatedAt: new Date().toISOString(),
        model: 'gemini-4-hydrogen',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Study Coach generation failed.';
      res.status(502).json({ error: `AI Study Coach error: ${msg}` });
    }
  });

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
  // 4d. Zero-Drudgery Owner Command Center: AI Exam & Test Architect
  // POST /api/admin/ai-architect/plan & POST /api/admin/ai-architect/execute
  // ---------------------------------------------------------------------------
  app.post('/api/admin/ai-architect/plan', async (req: Request, res: Response) => {
    const adminUser = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!adminUser) {
      res.status(403).json({ error: 'Admin authorization required for AI Exam Architect.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Server GEMINI_API_KEY is not configured.' });
      return;
    }

    const { command } = req.body as { command?: string };
    const cleanCommand = typeof command === 'string' ? command.trim().slice(0, 1200) : '';
    if (!cleanCommand) {
      res.status(400).json({ error: 'Provide a plain-English exam or test instruction.' });
      return;
    }

    const planSchema = {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description:
            'One of: banking, ssc, upsc_psc, capf_ac, state_psc, railways_insurance, defence, other',
        },
        categoryLabel: { type: Type.STRING },
        organizationTitle: { type: Type.STRING, description: 'e.g. SBI, IBPS, SSC, UPSC, RRB, UPPSC' },
        subExamTitle: { type: Type.STRING, description: 'e.g. SBI Clerk Prelims, UPSC CSE GS-I, SSC CGL Tier 1' },
        testTitle: { type: Type.STRING },
        testType: {
          type: Type.STRING,
          description: 'One of: full_length, sectional, topic_wise, pyq, gamified_sprint',
        },
        totalQuestions: { type: Type.INTEGER, description: 'Between 5 and 100' },
        durationMinutes: { type: Type.INTEGER },
        positiveMarks: { type: Type.NUMBER },
        negativeMarks: { type: Type.NUMBER },
        allowSectionSwitching: {
          type: Type.BOOLEAN,
          description: 'False for strict IBPS/SBI Prelims sectional locks; true for UPSC/SSC/Topic drills.',
        },
        isFreeSample: { type: Type.BOOLEAN },
        useSearchGrounding: {
          type: Type.BOOLEAN,
          description: 'True when current affairs, 2025/2026 trends, RBI policy, or recent syllabus changes are requested.',
        },
        difficultyMix: { type: Type.STRING, description: 'e.g. 30% Easy, 50% Moderate, 20% Hard' },
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              questionCount: { type: Type.INTEGER },
              durationMinutes: { type: Type.INTEGER },
              topics: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['name', 'questionCount', 'durationMinutes', 'topics'],
          },
        },
        rationale: { type: Type.STRING, description: '1-2 sentence explanation of how this matches the official Indian exam pattern.' },
      },
      required: [
        'category',
        'categoryLabel',
        'organizationTitle',
        'subExamTitle',
        'testTitle',
        'testType',
        'totalQuestions',
        'durationMinutes',
        'positiveMarks',
        'negativeMarks',
        'allowSectionSwitching',
        'isFreeSample',
        'useSearchGrounding',
        'difficultyMix',
        'sections',
        'rationale',
      ],
    };

    try {
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Convert this ScoreVault owner command into an exact Indian competitive exam test blueprint:\n"${cleanCommand}"\n\nOfficial marking defaults:\n- Bank Prelims (SBI/IBPS Clerk/PO): +1 / -0.25, 20m sectional lock (allowSectionSwitching: false)\n- SSC CGL/CHSL Tier 1: +2 / -0.50, 60m free switching (allowSectionSwitching: true)\n- UPSC CSE Prelims GS-I / CAPF AC Paper 1: +2 / -0.66, free switching\n- Railways RRB / LIC: +1 / -0.33\n- Speed Blitz / Gamified Sprint: 10-15 Qs, 5-10 min, testType="gamified_sprint".\nKeep totalQuestions between 5 and 100 and ensure sum(sections.questionCount) === totalQuestions.`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: planSchema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const raw = JSON.parse((response.text || '{}').trim()) as Record<string, unknown>;
      const validCat: CourseCategoryKey = isCourseCategoryKey(raw.category) ? raw.category : 'banking';
      const validTypes = new Set(['full_length', 'sectional', 'topic_wise', 'pyq', 'gamified_sprint']);
      const safeType = validTypes.has(String(raw.testType)) ? String(raw.testType) : 'full_length';
      const sectionsRaw = Array.isArray(raw.sections) ? raw.sections : [];
      const sections = sectionsRaw
        .map((s) => {
          const obj = s as Record<string, unknown>;
          return {
            name: String(obj.name || 'General Section').slice(0, 80),
            questionCount: Math.max(1, Math.min(60, Math.floor(Number(obj.questionCount) || 10))),
            durationMinutes: Math.max(2, Math.min(180, Math.floor(Number(obj.durationMinutes) || 15))),
            topics: Array.isArray(obj.topics)
              ? obj.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
              : ['Core Concepts'],
          };
        })
        .slice(0, 6);

      const sumQ = sections.reduce((acc, s) => acc + s.questionCount, 0);
      const blueprint = {
        category: validCat,
        categoryLabel: String(raw.categoryLabel || COURSE_CATEGORY_DETAILS[validCat].label),
        organizationTitle: String(raw.organizationTitle || 'SBI'),
        subExamTitle: String(raw.subExamTitle || 'Clerk Prelims'),
        testTitle: String(raw.testTitle || cleanCommand.slice(0, 90)),
        testType: safeType,
        totalQuestions: Math.max(5, Math.min(100, sumQ || Number(raw.totalQuestions) || 20)),
        durationMinutes: Math.max(3, Math.min(180, Math.floor(Number(raw.durationMinutes) || 20))),
        positiveMarks: Number(raw.positiveMarks) > 0 ? Number(raw.positiveMarks) : 1,
        negativeMarks: Number(raw.negativeMarks) >= 0 ? Number(raw.negativeMarks) : 0.25,
        allowSectionSwitching: Boolean(raw.allowSectionSwitching),
        isFreeSample: Boolean(raw.isFreeSample),
        useSearchGrounding: Boolean(raw.useSearchGrounding),
        difficultyMix: String(raw.difficultyMix || '30% Easy, 50% Moderate, 20% Hard'),
        sections:
          sections.length > 0
            ? sections
            : [
                {
                  name: 'Core Section',
                  questionCount: 15,
                  durationMinutes: 15,
                  topics: ['Mixed Exam Practice'],
                },
              ],
        rationale: String(raw.rationale || 'Configured to match official Indian CBT exam standards.'),
      };

      res.json({ blueprint });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Architect planning failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/admin/ai-architect/execute', async (req: Request, res: Response) => {
    const adminUser = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!adminUser) {
      res.status(403).json({ error: 'Admin authorization required for AI Exam Architect.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Server GEMINI_API_KEY is not configured.' });
      return;
    }

    const { blueprint } = req.body as {
      blueprint?: {
        category?: string;
        organizationTitle?: string;
        subExamTitle?: string;
        testTitle?: string;
        testType?: string;
        totalQuestions?: number;
        difficultyMix?: string;
        useSearchGrounding?: boolean;
        sections?: Array<{ name: string; questionCount: number; durationMinutes: number; topics: string[] }>;
      };
    };

    if (!blueprint || !Array.isArray(blueprint.sections) || blueprint.sections.length === 0) {
      res.status(400).json({ error: 'A valid blueprint with at least one section is required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      let currentBrief = '';
      if (blueprint.useSearchGrounding) {
        sendEvent('progress', {
          phase: 'research',
          message: 'Researching latest 2025-2026 Indian exam syllabus trends & verified facts via Google Search...',
          generatedCount: 0,
          totalTarget: blueprint.totalQuestions || 20,
        });
        try {
          const searchResp = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Summarize the latest 2025-2026 official exam pattern, high-yield topics, and recent verified Indian current affairs/policy facts relevant to: ${blueprint.organizationTitle || ''} ${blueprint.subExamTitle || ''} — ${blueprint.testTitle || ''}. Return concise factual bullet points (max 220 words).`,
              config: {
                tools: [{ googleSearch: {} }],
              },
            })
          );
          currentBrief = (searchResp.text || '').trim().slice(0, 1500);
        } catch {
          currentBrief = '';
        }
      }

      const batchSchema = {
        type: Type.OBJECT,
        properties: {
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                topic: { type: Type.STRING },
                questionType: {
                  type: Type.STRING,
                  description:
                    'One of: mcq_single, multi_statement, pair_matching, assertion_reason, di_set, puzzle_set, rc_passage',
                },
                passageOrSetData: {
                  type: Type.STRING,
                  description: 'Optional concise passage, table, or puzzle setup when questionType is di_set, puzzle_set, or rc_passage; empty string otherwise.',
                },
                statements: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Optional list of numbered statements for multi_statement, pair_matching, or assertion_reason questions; empty array otherwise.',
                },
                prompt: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Exactly 4 crisp exam options.',
                },
                correctIndex: { type: Type.INTEGER, description: '0, 1, 2, or 3' },
                explanation: { type: Type.STRING },
                shortcutTip: {
                  type: Type.STRING,
                  description: '1-2 line exam-hall shortcut, elimination trick, or memory mnemonic.',
                },
                difficulty: { type: Type.STRING, description: 'easy | moderate | hard' },
                pyqTag: {
                  type: Type.STRING,
                  description: 'Optional trend tag e.g. "2025 Pattern" or "UPSC Style"; empty string if none.',
                },
              },
              required: [
                'topic',
                'questionType',
                'prompt',
                'options',
                'correctIndex',
                'explanation',
                'shortcutTip',
                'difficulty',
              ],
            },
          },
        },
        required: ['questions'],
      };

      const targetTotal = Math.min(
        100,
        Math.max(
          5,
          blueprint.sections.reduce((s, sec) => s + Math.max(1, Number(sec.questionCount) || 0), 0)
        )
      );

      const allGenerated: Array<Record<string, unknown>> = [];
      const seenPrompts = new Set<string>();
      const isUpscStyle = blueprint.category === 'upsc_psc' || blueprint.category === 'capf_ac';

      for (const sec of blueprint.sections) {
        const secTarget = Math.max(1, Math.min(50, Math.floor(Number(sec.questionCount) || 10)));
        let secRemaining = secTarget;
        let batchIdx = 0;

        while (secRemaining > 0 && allGenerated.length < targetTotal) {
          const batchSize = Math.min(15, secRemaining);
          batchIdx += 1;
          sendEvent('progress', {
            phase: 'generating',
            message: `Generating ${sec.name} (batch ${batchIdx}, ${batchSize} Qs)...`,
            generatedCount: allGenerated.length,
            totalTarget: targetTotal,
          });

          const batchPrompt = `Generate exactly ${batchSize} authentic, mathematically/factually verified Indian competitive exam questions for ScoreVault.
Exam: ${blueprint.organizationTitle || ''} ${blueprint.subExamTitle || ''} (${blueprint.testTitle || ''})
Section: ${sec.name}
Topics to cover: ${(sec.topics || []).join(', ') || sec.name}
Difficulty Mix: ${blueprint.difficultyMix || '30% Easy, 50% Moderate, 20% Hard'}
${isUpscStyle ? 'Include UPSC-grade multi_statement ("Consider the following statements..."), pair_matching ("How many of the above pairs are correctly matched?"), and assertion_reason formats.' : 'Include crisp exam-hall MCQs, plus at least 1-2 passage/table/puzzle questions where relevant to Banking/SSC.'}
${currentBrief ? `\nVerified 2025-2026 Current Trends Context:\n${currentBrief}` : ''}
Rules:
- Every question MUST have exactly 4 distinct options and a 100% accurate correctIndex (0-3).
- Always include a practical, time-saving "shortcutTip".
- No duplicate or vague placeholder questions.`;

          try {
            const resp = await generateWithRetry(() =>
              ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: batchPrompt,
                config: {
                  responseMimeType: 'application/json',
                  responseSchema: batchSchema,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              })
            );
            const parsed = JSON.parse((resp.text || '{"questions":[]}').trim()) as {
              questions?: Array<Record<string, unknown>>;
            };
            const list = Array.isArray(parsed.questions) ? parsed.questions : [];
            for (const q of list) {
              const promptText = String(q.prompt || '').trim();
              const opts = Array.isArray(q.options) ? q.options.map((o) => String(o).trim()) : [];
              if (!promptText || opts.length < 4) continue;
              const dedupeKey = normalizePromptKey(promptText);
              if (seenPrompts.has(dedupeKey)) continue;
              seenPrompts.add(dedupeKey);

              const qTypeRaw = String(q.questionType || 'mcq_single');
              const validQTypes = new Set([
                'mcq_single',
                'multi_statement',
                'pair_matching',
                'assertion_reason',
                'di_set',
                'puzzle_set',
                'rc_passage',
              ]);
              const diffRaw = String(q.difficulty || 'moderate');
              const difficulty = diffRaw === 'easy' || diffRaw === 'hard' ? diffRaw : 'moderate';
              const statementsArr = Array.isArray(q.statements)
                ? q.statements.map((s) => String(s).trim()).filter(Boolean)
                : [];
              const passage = String(q.passageOrSetData || '').trim();
              const pyqTag = String(q.pyqTag || '').trim();

              allGenerated.push({
                id: `aiq_${Date.now()}_${allGenerated.length + 1}`,
                topic: String(q.topic || sec.name).trim() || sec.name,
                prompt: promptText,
                options: [opts[0], opts[1], opts[2], opts[3]],
                correctIndex: Math.max(0, Math.min(3, Math.floor(Number(q.correctIndex) || 0))),
                explanation: String(q.explanation || 'Verified solution.').trim(),
                questionType: validQTypes.has(qTypeRaw) ? qTypeRaw : 'mcq_single',
                ...(passage ? { passageOrSetData: passage } : {}),
                ...(statementsArr.length > 0 ? { statements: statementsArr } : {}),
                shortcutTip: String(q.shortcutTip || '').trim(),
                difficulty,
                ...(pyqTag ? { pyqTag } : {}),
                status: 'draft',
              });
            }
          } catch (batchErr) {
            sendEvent('progress', {
              phase: 'warning',
              message: `Retried batch in ${sec.name}: ${batchErr instanceof Error ? batchErr.message : 'transient error'}`,
              generatedCount: allGenerated.length,
              totalTarget: targetTotal,
            });
          }

          secRemaining -= batchSize;
        }
      }

      sendEvent('complete', {
        questions: allGenerated,
        generatedCount: allGenerated.length,
        totalTarget: targetTotal,
      });
      res.end();
    } catch (err) {
      sendEvent('error', {
        error: err instanceof Error ? err.message : 'AI Architect generation failed.',
      });
      res.end();
    }
  });

  // ---------------------------------------------------------------------------
  // 4e. AI Weak-Area Remedial Practice Generator
  // POST /api/practice/generate-weak-variants
  // ---------------------------------------------------------------------------
  app.post(
    '/api/practice/generate-weak-variants',
    verifyAppCheckMiddleware,
    weakPracticeRateLimiter,
    async (req: Request, res: Response) => {
      const caller = await verifyOptionalBearer(req);
      if (!caller) {
        res.status(401).json({ error: 'Please sign in to generate a personalized weak-area drill.' });
        return;
      }
      if (isDisposableEmailServer(caller.email)) {
        res.status(403).json({ error: 'Disposable email addresses are not permitted.' });
        return;
      }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Server GEMINI_API_KEY is not configured.' });
      return;
    }

    const { examTitle, testTitle, weakTopics, missedSamples } = req.body as {
      examTitle?: string;
      testTitle?: string;
      weakTopics?: string[];
      missedSamples?: Array<{ topic: string; prompt: string }>;
    };

    const topics = Array.isArray(weakTopics)
      ? weakTopics.map((t) => String(t).trim()).filter(Boolean).slice(0, 5)
      : [];
    const samples = Array.isArray(missedSamples) ? missedSamples.slice(0, 4) : [];

    if (topics.length === 0 && samples.length === 0) {
      res.status(400).json({ error: 'At least one weak topic is required.' });
      return;
    }

    const drillSchema = {
      type: Type.OBJECT,
      properties: {
        drillTitle: { type: Type.STRING },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              topic: { type: Type.STRING },
              prompt: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
              shortcutTip: { type: Type.STRING },
              difficulty: { type: Type.STRING },
            },
            required: ['topic', 'prompt', 'options', 'correctIndex', 'explanation', 'shortcutTip', 'difficulty'],
          },
        },
      },
      required: ['drillTitle', 'questions'],
    };

    const prompt = `Generate exactly 5 fresh, brand-new remedial practice questions for an Indian competitive exam aspirant on ScoreVault.
Target Exam: ${String(examTitle || 'Competitive Exam')} (${String(testTitle || 'Mock Test')})
Weak Topics to fix: ${topics.join(', ') || 'General Weak Areas'}
${
  samples.length > 0
    ? `Concepts the student missed earlier (DO NOT repeat these exact questions — create fresh variants testing the same underlying concept):\n${samples
        .map((s, i) => `${i + 1}. [${s.topic}] ${s.prompt.slice(0, 140)}`)
        .join('\n')}`
    : ''
}
Requirements:
- Exactly 5 crisp questions with 4 distinct options each and verified correctIndex (0-3).
- Include a clear step-by-step explanation AND a memorable 1-line "shortcutTip" for each question.`;

    try {
      const resp = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: drillSchema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const parsed = JSON.parse((resp.text || '{}').trim()) as {
        drillTitle?: string;
        questions?: Array<Record<string, unknown>>;
      };
      const questions = (Array.isArray(parsed.questions) ? parsed.questions : [])
        .map((q, idx) => {
          const opts = Array.isArray(q.options) ? q.options.map((o) => String(o).trim()) : [];
          if (!q.prompt || opts.length < 4) return null;
          return {
            id: `remedial_${Date.now()}_${idx + 1}`,
            topic: String(q.topic || topics[0] || 'Weak Area Fix'),
            prompt: String(q.prompt).trim(),
            options: [opts[0], opts[1], opts[2], opts[3]] as [string, string, string, string],
            correctIndex: Math.max(0, Math.min(3, Math.floor(Number(q.correctIndex) || 0))),
            explanation: String(q.explanation || '').trim(),
            shortcutTip: String(q.shortcutTip || '').trim(),
            difficulty: q.difficulty === 'easy' || q.difficulty === 'hard' ? q.difficulty : 'moderate',
            questionType: 'mcq_single' as const,
            status: 'approved' as const,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, 5);

      if (questions.length === 0) {
        res.status(502).json({ error: 'Could not generate remedial questions right now. Please try again.' });
        return;
      }

      res.json({
        drillTitle: String(parsed.drillTitle || `Weak-Area Booster: ${topics[0] || 'Concept Fix'}`),
        questions,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to generate weak-area remedial drill.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // 4e-2. Server-Side Google Maps Platform Reverse Geocoding Proxy (Avoids CORS)
  // POST /api/location/reverse-geocode
  // ---------------------------------------------------------------------------
  app.post('/api/location/reverse-geocode', async (req: Request, res: Response) => {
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
  // 4e-2b. Authenticated Network Geolocation Fallback (ONLY called after user clicks Yes
  //        and browser GPS is blocked by iframe Permissions-Policy or OS location settings)
  // POST /api/location/geolocate
  // ---------------------------------------------------------------------------
  app.post('/api/location/geolocate', async (req: Request, res: Response) => {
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
      // Primary IP geolocation provider: ipwho.is (HTTPS, reliable, supports IPv4 & IPv6)
      const ipWhoUrl = clientIp
        ? `https://ipwho.is/${encodeURIComponent(clientIp)}`
        : 'https://ipwho.is/';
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
            accuracyMeters: 5000,
            source: 'network',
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

    try {
      // Secondary IP geolocation provider: ipapi.co
      const ipApiUrl = clientIp
        ? `https://ipapi.co/${encodeURIComponent(clientIp)}/json/`
        : 'https://ipapi.co/json/';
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
      // Fall through to 503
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

  app.post('/api/translate', async (req: Request, res: Response) => {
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
        .slice(0, 60)
        .map((t) => (typeof t === 'string' ? t.trim().slice(0, 1000) : ''));

      if (targetLang === 'en' || texts.length === 0) {
        res.json({ translations: texts });
        return;
      }

      const translations: string[] = new Array(texts.length);
      const uncachedIndices: number[] = [];

      texts.forEach((text, idx) => {
        if (!text || text === 'Settings' || text === 'Change Language') {
          translations[idx] = text;
          return;
        }
        const hit = serverTranslationCache.get(`${targetLang}::${text}`);
        if (hit !== undefined) {
          translations[idx] = hit;
        } else {
          uncachedIndices.push(idx);
        }
      });

      const saveCache = (src: string, translated: string) => {
        if (!translated.trim()) return;
        if (serverTranslationCache.size > 25000) {
          const firstKey = serverTranslationCache.keys().next().value;
          if (firstKey) serverTranslationCache.delete(firstKey);
        }
        serverTranslationCache.set(`${targetLang}::${src}`, translated.trim());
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

      // Primary path: Gemini idiomatic localization (translates by meaning, never weird literal mimicry)
      const ai = getGeminiClient();
      const remainingIndices: number[] = [];

      if (ai && uncachedIndices.length > 0) {
        // Group into batches of up to 35 items for fast parallel localization
        const aiBatches: number[][] = [];
        for (let i = 0; i < uncachedIndices.length; i += 35) {
          aiBatches.push(uncachedIndices.slice(i, i + 35));
        }

        const localizationInstruction = `You are a native ${langName} UX writer and competitive-exam localization specialist for ScoreVault, an Indian mock-test platform (UPSC, SSC, Banking, Defence).
Translate the given JSON array of English UI labels, buttons, motivational exam phrases, and questions into natural, idiomatic ${langName} written strictly in native ${langName} script.

CRITICAL LOCALIZATION RULES:
1. Translate by MEANING and USER INTENT — NEVER do awkward literal word-for-word translation. Every button or heading must sound completely natural, clear, and meaningful to a native ${langName} speaker taking competitive exams.
2. For energizing / gamified competitive-exam phrases (e.g., "Are you ready for war?", "Enter the Arena", "Start Battle", "Battle Report", "Sparring Mode", "Fuel the Education Revolution"), transcreate them into inspiring, dignified, idiomatic ${langName} phrases that carry the exact competitive spirit without sounding strange or robotic.
3. Keep button labels crisp and compact so they fit cleanly on UI buttons.
4. Keep official exam acronyms, codes, handles, numbers, currency symbols (₹), and brand names intact (e.g., ScoreVault, UPSC, SSC, IBPS, SBI, RBI, OMR, CBT, QCAB, CSAT, GS, AI, UPI).
5. Never translate the exact words "Settings" or "Change Language" — return them unchanged if they appear.
6. Return ONLY a JSON array of strings with the EXACT SAME LENGTH and order as the input array.`;

        await Promise.all(
          aiBatches.map(async (batchIndices) => {
            const batchPayload = batchIndices.map((idx) => texts[idx]);
            try {
              const response = await ai.models.generateContent({
                model: 'gemini-4-hydrogen',
                contents: JSON.stringify(batchPayload),
                config: {
                  systemInstruction: localizationInstruction,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
              });
              const parsed = JSON.parse((response.text ?? '[]').trim()) as unknown;
              if (Array.isArray(parsed) && parsed.length === batchIndices.length) {
                batchIndices.forEach((idx, pos) => {
                  const rawTr = typeof parsed[pos] === 'string' ? parsed[pos].trim() : '';
                  const tr = rawTr || texts[idx];
                  translations[idx] = tr;
                  saveCache(texts[idx], tr);
                });
                return;
              }
            } catch {
              // Fall through to resilient fallback below for this batch only
            }
            remainingIndices.push(...batchIndices);
          })
        );
      } else {
        remainingIndices.push(...uncachedIndices);
      }

      // Fallback path ONLY if Gemini is unavailable or a batch mismatched
      if (remainingIndices.length > 0) {
        const chunks: number[][] = [];
        let currentChunk: number[] = [];
        let currentChars = 0;

        for (const idx of remainingIndices) {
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
                  const tr = lines[pos]?.trim() || texts[idx];
                  translations[idx] = tr;
                  saveCache(texts[idx], tr);
                });
                return;
              }
            }

            await Promise.all(
              chunkIndices.map(async (idx) => {
                const single = await callGoogleTranslateRaw(texts[idx]);
                const tr = single?.trim() || texts[idx];
                translations[idx] = tr;
                saveCache(texts[idx], tr);
              })
            );
          })
        );
      }

      for (let i = 0; i < texts.length; i++) {
        if (translations[i] === undefined) {
          translations[i] = texts[i];
        }
      }

      res.json({ translations });
    } catch {
      res.status(500).json({ error: 'Translation failed.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 4e-3. Full AI Test & Question Generation Studio (2025-2026 Latest Trend)
  // POST /api/admin/ai-studio/blueprint
  // POST /api/admin/ai-studio/generate-batch
  // POST /api/admin/ai-studio/regenerate-one
  // POST /api/admin/ai-studio/audit-test
  // ---------------------------------------------------------------------------
  const stripOptionPrefix = (raw: string): string =>
    raw
      .trim()
      .replace(/^(?:\([a-dA-D1-4]\)|[a-dA-D1-4][.)]|Option\s+[a-dA-D1-4][:.)]?)\s*/i, '')
      .trim();

  const extractJsonBlock = (raw: string, expectArray: boolean): unknown => {
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const openChar = expectArray ? '[' : '{';
      const closeChar = expectArray ? ']' : '}';
      const start = cleaned.indexOf(openChar);
      const end = cleaned.lastIndexOf(closeChar);
      if (start !== -1 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error('Model returned malformed JSON output.');
    }
  };

  const VALID_STUDIO_QTYPES = new Set([
    'single_mcq',
    'multi_statement',
    'pair_matching',
    'assertion_reason',
    'passage_set',
  ]);

  const normalizeStudioQuestion = (
    raw: Record<string, unknown>,
    fallbackSection: string,
    index: number
  ) => {
    const qTypeRaw = String(raw.questionType || 'single_mcq').trim();
    const questionType = VALID_STUDIO_QTYPES.has(qTypeRaw) ? qTypeRaw : 'single_mcq';
    const rawOpts = Array.isArray(raw.options) ? raw.options : [];
    const options: [string, string, string, string] = [
      stripOptionPrefix(String(rawOpts[0] || 'Only one')).slice(0, 480) || 'Option A',
      stripOptionPrefix(String(rawOpts[1] || 'Only two')).slice(0, 480) || 'Option B',
      stripOptionPrefix(String(rawOpts[2] || 'All three')).slice(0, 480) || 'Option C',
      stripOptionPrefix(String(rawOpts[3] || 'None of the above')).slice(0, 480) || 'Option D',
    ];
    const correctIndexRaw = Math.floor(Number(raw.correctIndex));
    const correctIndex =
      Number.isFinite(correctIndexRaw) && correctIndexRaw >= 0 && correctIndexRaw <= 3
        ? correctIndexRaw
        : 0;
    const rawStatements = Array.isArray(raw.statements)
      ? raw.statements
          .map((s) => String(s || '').trim())
          .filter(Boolean)
          .slice(0, 8)
          .map((s) => s.slice(0, 400))
      : [];
    const diffNum = Math.floor(Number(raw.difficulty));
    const difficulty: 1 | 2 | 3 = diffNum === 1 ? 1 : diffNum === 3 ? 3 : 2;
    const passage =
      typeof raw.passageOrSetData === 'string' && raw.passageOrSetData.trim().length > 0
        ? raw.passageOrSetData.trim().slice(0, 1400)
        : undefined;

    return {
      id: `aiq_${Date.now()}_${index + 1}_${Math.random().toString(36).slice(2, 6)}`,
      section: String(raw.section || fallbackSection || 'General').trim().slice(0, 80),
      topic: String(raw.topic || fallbackSection || 'Core Concepts').trim().slice(0, 80),
      questionType,
      ...(passage ? { passageOrSetData: passage } : {}),
      ...(rawStatements.length > 0 ? { statements: rawStatements } : {}),
      prompt: String(raw.prompt || '').trim().slice(0, 1800),
      options,
      correctIndex,
      explanation:
        String(raw.explanation || '').trim().slice(0, 1800) ||
        'Review the conceptual distinction highlighted in the official solution.',
      ...(typeof raw.shortcutTip === 'string' && raw.shortcutTip.trim()
        ? { shortcutTip: raw.shortcutTip.trim().slice(0, 320) }
        : {}),
      difficulty,
      ...(typeof raw.pyqTag === 'string' && raw.pyqTag.trim()
        ? { pyqTag: raw.pyqTag.trim().slice(0, 80) }
        : {}),
      ...(typeof raw.conceptTitle === 'string' && raw.conceptTitle.trim()
        ? { conceptTitle: raw.conceptTitle.trim().slice(0, 120) }
        : {}),
      ...(typeof raw.sourceReference === 'string' && raw.sourceReference.trim()
        ? { sourceReference: raw.sourceReference.trim().slice(0, 120) }
        : {}),
    };
  };

  app.post('/api/admin/ai-studio/blueprint', async (req: Request, res: Response) => {
    const adminUser = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!adminUser) {
      res.status(403).json({ error: 'Admin authorization required for AI Test Studio.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Server GEMINI_API_KEY is not configured.' });
      return;
    }

    const body = req.body as {
      command?: string;
      presetId?: string;
      stage?: 'prelims_mcq' | 'mains_qcab';
      targetCount?: number;
      questionFormats?: string[];
      difficultyProfile?: 'foundation' | 'balanced_trend' | 'hard_elimination';
      useSearchGrounding?: boolean;
    };

    const cleanCommand = String(body.command || '').trim().slice(0, 1400);
    if (!cleanCommand) {
      res.status(400).json({ error: 'Please describe the exam or test you want to build.' });
      return;
    }

    const stage: 'prelims_mcq' | 'mains_qcab' =
      body.stage === 'mains_qcab' ? 'mains_qcab' : 'prelims_mcq';
    const targetCount =
      stage === 'mains_qcab'
        ? Math.max(1, Math.min(20, Math.floor(Number(body.targetCount) || 5)))
        : Math.max(5, Math.min(100, Math.floor(Number(body.targetCount) || 20)));
    const safeFormats = Array.isArray(body.questionFormats)
      ? body.questionFormats.filter((f) => VALID_STUDIO_QTYPES.has(f))
      : [];
    const formatsToUse =
      safeFormats.length > 0 ? safeFormats : ['single_mcq', 'multi_statement', 'pair_matching'];
    const diffProfile =
      body.difficultyProfile === 'foundation' || body.difficultyProfile === 'hard_elimination'
        ? body.difficultyProfile
        : 'balanced_trend';
    const useSearchGrounding = Boolean(body.useSearchGrounding);

    const blueprintSchema = {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description:
            'One of: banking, ssc, upsc_psc, capf_ac, state_psc, railways_insurance, defence, other',
        },
        categoryLabel: { type: Type.STRING },
        organizationTitle: { type: Type.STRING },
        subExamTitle: { type: Type.STRING },
        testTitle: { type: Type.STRING },
        testType: {
          type: Type.STRING,
          description: 'One of: full, sectional, subject, pyp, gamified_sprint',
        },
        totalQuestions: { type: Type.INTEGER },
        durationMinutes: { type: Type.INTEGER },
        positiveMarks: { type: Type.NUMBER },
        negativeMarks: { type: Type.NUMBER },
        allowSectionSwitching: { type: Type.BOOLEAN },
        isFreeSample: { type: Type.BOOLEAN },
        difficultyMix: { type: Type.STRING },
        trendNotes: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '3-4 concise bullet notes describing the 2025-2026 official exam trend applied.',
        },
        sections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              questionCount: { type: Type.INTEGER },
              durationMinutes: { type: Type.INTEGER },
              topics: { type: Type.ARRAY, items: { type: Type.STRING } },
              questionTypes: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['name', 'questionCount', 'durationMinutes', 'topics', 'questionTypes'],
          },
        },
        rationale: { type: Type.STRING },
      },
      required: [
        'category',
        'categoryLabel',
        'organizationTitle',
        'subExamTitle',
        'testTitle',
        'testType',
        'totalQuestions',
        'durationMinutes',
        'positiveMarks',
        'negativeMarks',
        'allowSectionSwitching',
        'isFreeSample',
        'difficultyMix',
        'trendNotes',
        'sections',
        'rationale',
      ],
    };

    const promptText = `Design an official, latest 2025-2026 trend Indian competitive exam test blueprint.
Admin Instruction: "${cleanCommand}"
Stage: ${stage === 'mains_qcab' ? 'Mains Descriptive QCAB (10/15-mark analytical questions)' : 'Prelims / Objective CBT MCQ'}
Target Total Questions: ${targetCount} (EXACTLY ensure sum of sections.questionCount == ${targetCount})
Requested Question Formats: ${formatsToUse.join(', ')}
Difficulty Profile: ${diffProfile}

Official Pattern Guardrails (2025-2026):
- UPSC CSE Prelims GS-I: +2 / -0.66, free switching, heavy emphasis on "How many of the statements/pairs given above are correct?" (Only one / Only two / All three / None) and Statement-I / Statement-II relationship questions.
- UPSC CSAT Paper-II: +2.5 / -0.83, inference RC passages + Number System + Data Sufficiency.
- UPSC Mains QCAB: 10-mark (150 words) and 15-mark (250 words) directive prompts, 0 negative marking.
- SBI/IBPS PO & Clerk Prelims: +1 / -0.25, strict sectional lock (allowSectionSwitching: false), 3 sections (English, Quantitative/Numerical, Reasoning) with puzzles, DI caselets, and speed arithmetic.
- SSC CGL/CHSL Tier-1: +2 / -0.50, free switching, 4 balanced sections (Reasoning, GA, Quant, English).
- CAPF AC Paper-1: +2 / -0.66, NCERT science + Polity/Defence CA + Mental Ability.
- RRB NTPC: +1 / -0.33, GA + Maths + Reasoning.
- State PSC Prelims: factual chronology + match-the-pairs + assertion-reason + schemes.`;

    try {
      const config: Record<string, unknown> = {
        systemInstruction:
          'You are a Chief Exam Architect for Indian competitive examinations (UPSC, IBPS, SBI, SSC, CAPF, State PSC, RRB). Always return a crisp, exam-accurate JSON blueprint aligned with 2025-2026 question trends.',
        responseMimeType: 'application/json',
        responseSchema: blueprintSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
      };
      if (useSearchGrounding) {
        config.tools = [{ googleSearch: {} }];
      }

      let response;
      try {
        response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: promptText,
            config,
          })
        );
      } catch (firstErr) {
        if (!useSearchGrounding) throw firstErr;
        // Fallback when search + strict schema combination is rejected
        response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `${promptText}\n\nRespond ONLY with a valid raw JSON object matching the blueprint fields.`,
            config: {
              systemInstruction: config.systemInstruction as string,
              tools: [{ googleSearch: {} }],
              thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
            },
          })
        );
      }

      const raw = extractJsonBlock(response.text || '{}', false) as Record<string, unknown>;
      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const groundingSources = chunks
        .map((ch) => ({
          title: String(ch.web?.title || '').trim(),
          uri: String(ch.web?.uri || '').trim(),
        }))
        .filter((s) => s.title || s.uri)
        .slice(0, 8);

      const validCat: CourseCategoryKey = isCourseCategoryKey(raw.category)
        ? raw.category
        : 'upsc_psc';
      const validTypes = new Set(['full', 'sectional', 'subject', 'pyp', 'gamified_sprint']);
      const mappedTypeRaw = String(raw.testType || 'full').replace('full_length', 'full').replace('topic_wise', 'subject').replace('pyq', 'pyp');
      const safeType = validTypes.has(mappedTypeRaw) ? mappedTypeRaw : 'full';

      const rawSections = Array.isArray(raw.sections) ? raw.sections : [];
      const parsedSections = rawSections
        .map((s) => {
          const obj = s as Record<string, unknown>;
          const secFormats = Array.isArray(obj.questionTypes)
            ? obj.questionTypes.map(String).filter((f) => VALID_STUDIO_QTYPES.has(f))
            : [];
          return {
            name: String(obj.name || 'General Section').trim().slice(0, 80),
            questionCount: Math.max(1, Math.min(100, Math.floor(Number(obj.questionCount) || 5))),
            durationMinutes: Math.max(2, Math.min(180, Math.floor(Number(obj.durationMinutes) || 15))),
            topics: Array.isArray(obj.topics)
              ? obj.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
              : ['Core Concepts'],
            questionTypes: secFormats.length > 0 ? secFormats : formatsToUse,
          };
        })
        .slice(0, 6);

      const sections =
        parsedSections.length > 0
          ? parsedSections
          : [
              {
                name: 'Core Paper',
                questionCount: targetCount,
                durationMinutes: Math.max(10, Math.round(targetCount * 1.2)),
                topics: ['Latest Trend Concepts'],
                questionTypes: formatsToUse,
              },
            ];

      // Normalize section counts so they sum strictly to targetCount
      let currentSum = sections.reduce((acc, s) => acc + s.questionCount, 0);
      if (currentSum !== targetCount && sections.length > 0) {
        const diff = targetCount - currentSum;
        sections[0].questionCount = Math.max(1, sections[0].questionCount + diff);
        currentSum = sections.reduce((acc, s) => acc + s.questionCount, 0);
      }

      const blueprint = {
        examPresetId: String(body.presetId || 'custom').slice(0, 60),
        category: validCat,
        categoryLabel: String(raw.categoryLabel || COURSE_CATEGORY_DETAILS[validCat].label),
        organizationTitle: String(raw.organizationTitle || 'Score Vault').slice(0, 60),
        subExamTitle: String(raw.subExamTitle || 'Competitive Exam').slice(0, 80),
        testTitle: String(raw.testTitle || cleanCommand.slice(0, 90)).slice(0, 140),
        testType: safeType,
        stage,
        totalQuestions: currentSum,
        durationMinutes: Math.max(3, Math.min(180, Math.floor(Number(raw.durationMinutes) || 25))),
        positiveMarks: Number(raw.positiveMarks) > 0 ? Number(raw.positiveMarks) : 2,
        negativeMarks: Number(raw.negativeMarks) >= 0 ? Number(raw.negativeMarks) : 0.66,
        allowSectionSwitching: Boolean(raw.allowSectionSwitching),
        isFreeSample: Boolean(raw.isFreeSample),
        useSearchGrounding,
        difficultyProfile: diffProfile,
        difficultyMix: String(
          raw.difficultyMix ||
            (diffProfile === 'foundation'
              ? '50% Foundation, 35% Moderate, 15% Analytical'
              : diffProfile === 'hard_elimination'
              ? '15% Standard, 40% Analytical, 45% Hard Elimination'
              : '25% Foundation, 50% Moderate Analytical, 25% Hard Elimination')
        ).slice(0, 120),
        questionFormats: formatsToUse,
        sections,
        trendNotes: Array.isArray(raw.trendNotes)
          ? raw.trendNotes.map((t) => String(t).trim()).filter(Boolean).slice(0, 5)
          : ['Aligned with 2025–2026 official exam elimination & analytical trends.'],
        rationale: String(
          raw.rationale || 'Structured to mirror the latest official Indian exam standard.'
        ).slice(0, 360),
        groundingSources,
      };

      res.json({ blueprint });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to generate AI blueprint.',
      });
    }
  });

  app.post('/api/admin/ai-studio/generate-batch', async (req: Request, res: Response) => {
    const adminUser = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!adminUser) {
      res.status(403).json({ error: 'Admin authorization required for AI Test Studio.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Server GEMINI_API_KEY is not configured.' });
      return;
    }

    const body = req.body as {
      blueprint?: {
        subExamTitle?: string;
        organizationTitle?: string;
        testTitle?: string;
        stage?: 'prelims_mcq' | 'mains_qcab';
        difficultyProfile?: string;
        difficultyMix?: string;
        useSearchGrounding?: boolean;
      };
      sectionName?: string;
      topics?: string[];
      questionFormats?: string[];
      count?: number;
      startNumber?: number;
      reasoningDepth?: 'balanced' | 'deep';
      excludeConcepts?: string[];
    };

    const bp = body.blueprint || {};
    const stage: 'prelims_mcq' | 'mains_qcab' =
      bp.stage === 'mains_qcab' ? 'mains_qcab' : 'prelims_mcq';
    const maxBatch = stage === 'mains_qcab' ? 10 : 20;
    const count = Math.max(1, Math.min(maxBatch, Math.floor(Number(body.count) || 5)));
    const startNumber = Math.max(1, Math.min(200, Math.floor(Number(body.startNumber) || 1)));
    const sectionName = String(body.sectionName || 'General Studies').trim().slice(0, 80);
    const topics = Array.isArray(body.topics)
      ? body.topics.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
      : ['Core Concepts'];
    const formats = Array.isArray(body.questionFormats)
      ? body.questionFormats.filter((f) => VALID_STUDIO_QTYPES.has(f))
      : ['single_mcq', 'multi_statement'];
    const safeFormats = formats.length > 0 ? formats : ['single_mcq'];
    const useSearchGrounding = Boolean(bp.useSearchGrounding);
    const thinkingLevel =
      body.reasoningDepth === 'deep' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
    const excludeConcepts = Array.isArray(body.excludeConcepts)
      ? body.excludeConcepts.map((c) => String(c).trim()).filter(Boolean).slice(0, 60)
      : [];
    const examLabel = `${bp.organizationTitle || ''} ${bp.subExamTitle || 'Competitive Exam'}`.trim();

    try {
      if (stage === 'mains_qcab') {
        const mainsSchema = {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              number: { type: Type.INTEGER },
              paper: { type: Type.STRING },
              marks: { type: Type.INTEGER, description: '10, 15, or 20' },
              suggestedWords: { type: Type.INTEGER, description: '150 or 250' },
              suggestedMinutes: { type: Type.INTEGER },
              directiveKeyword: {
                type: Type.STRING,
                description: 'e.g. Critically Examine, Discuss, Evaluate, Elucidate, Analyze',
              },
              prompt: { type: Type.STRING },
              modelApproach: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '4-6 crisp bullet points: Introduction hook, Core Arguments/Data, Constitutional/Committee refs, Challenges, Way Forward.',
              },
              conceptTitle: { type: Type.STRING },
              sourceReference: { type: Type.STRING },
            },
            required: [
              'number',
              'paper',
              'marks',
              'suggestedWords',
              'suggestedMinutes',
              'directiveKeyword',
              'prompt',
              'modelApproach',
              'conceptTitle',
              'sourceReference',
            ],
          },
        };

        const mainsPrompt = `Generate EXACTLY ${count} authentic 2025-2026 UPSC/State PCS Mains QCAB analytical questions starting at Question #${startNumber}.
Exam: ${examLabel}
Section/Paper: ${sectionName}
Topics: ${topics.join(', ')}
Difficulty: ${bp.difficultyMix || 'Latest 2025-2026 Analytical Standard'}
${excludeConcepts.length > 0 ? `DO NOT repeat any of these already-covered concepts: ${excludeConcepts.join(' | ')}` : ''}

Formatting Rules:
- Mix 10-mark (150 words, 7 min) and 15-mark (250 words, 11 min) questions.
- Use genuine UPSC directive verbs (Critically Examine, Discuss, Evaluate, Analyze, Substantiate).
- Include 4-6 structured Model Approach points covering Introduction, Dimensions/Data/Judgments, Counter-view, and Way Forward.
- Cite authentic sources (Economic Survey 2025-26, ARC-II, Supreme Court verdicts, NCERT, PIB/NITI Aayog).`;

        const config: Record<string, unknown> = {
          systemInstruction:
            'You are a Senior UPSC Mains Paper Setter. Produce authentic, deeply analytical descriptive prompts strictly following the latest 2025-2026 QCAB standard.',
          responseMimeType: 'application/json',
          responseSchema: mainsSchema,
          thinkingConfig: { thinkingLevel },
        };
        if (useSearchGrounding) config.tools = [{ googleSearch: {} }];

        let response;
        try {
          response = await generateWithRetry(() =>
            ai.models.generateContent({ model: 'gemini-4-hydrogen', contents: mainsPrompt, config })
          );
        } catch (err) {
          if (!useSearchGrounding) throw err;
          response = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `${mainsPrompt}\n\nRespond ONLY with a valid JSON array.`,
              config: {
                systemInstruction: config.systemInstruction as string,
                tools: [{ googleSearch: {} }],
                thinkingConfig: { thinkingLevel },
              },
            })
          );
        }

        const parsed = extractJsonBlock(response.text || '[]', true);
        const rawList = Array.isArray(parsed) ? parsed : [];
        const mainsPrompts = rawList.slice(0, count).map((item, idx) => {
          const obj = item as Record<string, unknown>;
          const marksNum = Number(obj.marks);
          const marks: 10 | 15 | 20 = marksNum === 10 ? 10 : marksNum === 20 ? 20 : 15;
          return {
            id: `mains_${Date.now()}_${startNumber + idx}`,
            number: startNumber + idx,
            paper: String(obj.paper || sectionName).slice(0, 60),
            marks,
            suggestedWords: marks === 10 ? 150 : 250,
            suggestedMinutes: marks === 10 ? 7 : 11,
            directiveKeyword: String(obj.directiveKeyword || 'Critically Examine').slice(0, 40),
            prompt: String(obj.prompt || '').trim().slice(0, 1200),
            modelApproach: Array.isArray(obj.modelApproach)
              ? obj.modelApproach.map((m) => String(m).trim()).filter(Boolean).slice(0, 8)
              : ['Define core concept with latest context', 'Present balanced arguments', 'Conclude with actionable way forward'],
            conceptTitle: String(obj.conceptTitle || topics[0] || sectionName).slice(0, 120),
            sourceReference: String(obj.sourceReference || 'Standard Reference / PIB').slice(0, 120),
          };
        });

        const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        const groundingSources = chunks
          .map((ch) => ({
            title: String(ch.web?.title || '').trim(),
            uri: String(ch.web?.uri || '').trim(),
          }))
          .filter((s) => s.title || s.uri)
          .slice(0, 10);

        res.json({
          questions: [],
          mainsPrompts,
          model: 'gemini-4-hydrogen',
          groundingSources,
        });
        return;
      }

      // Prelims / CBT MCQ structured schema
      const mcqSchema = {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            section: { type: Type.STRING },
            topic: { type: Type.STRING },
            questionType: {
              type: Type.STRING,
              description:
                'One of: single_mcq, multi_statement, pair_matching, assertion_reason, passage_set',
            },
            passageOrSetData: {
              type: Type.STRING,
              description:
                'Required ONLY for passage_set (concise RC passage, DI table/data, or seating puzzle clues). Leave empty string for other types.',
            },
            statements: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description:
                'Required for multi_statement ("1. ...", "2. ...", "3. ..."), pair_matching ("Pair 1: X — Y", ...), and assertion_reason ("Statement-I: ...", "Statement-II: ..."). Empty array for single_mcq.',
            },
            prompt: { type: Type.STRING },
            options: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'EXACTLY 4 distinct options without A)/B)/C)/D) prefix.',
            },
            correctIndex: { type: Type.INTEGER, description: '0, 1, 2, or 3' },
            explanation: {
              type: Type.STRING,
              description:
                'Thorough exam-grade solution explaining why the right option is correct AND why distractors/wrong statements fail.',
            },
            shortcutTip: {
              type: Type.STRING,
              description: '1 concise exam-hall elimination trick, formula, or memory hook.',
            },
            difficulty: { type: Type.INTEGER, description: '1 (Easy), 2 (Moderate), or 3 (Hard)' },
            pyqTag: {
              type: Type.STRING,
              description: 'e.g. "UPSC 2025 Trend · How-Many-Correct" or "SBI PO 2025 Pattern"',
            },
            conceptTitle: { type: Type.STRING },
            sourceReference: { type: Type.STRING },
          },
          required: [
            'section',
            'topic',
            'questionType',
            'prompt',
            'options',
            'correctIndex',
            'explanation',
            'shortcutTip',
            'difficulty',
            'pyqTag',
            'conceptTitle',
            'sourceReference',
          ],
        },
      };

      const mcqPrompt = `Generate EXACTLY ${count} authentic, publication-ready 2025-2026 competitive exam questions (Questions #${startNumber} to #${startNumber + count - 1}).
Exam: ${examLabel}
Test Title: ${bp.testTitle || examLabel}
Section: ${sectionName}
Topics to distribute across: ${topics.join(', ')}
Required Format Mix (distribute naturally across these selected types): ${safeFormats.join(', ')}
Difficulty Mix: ${bp.difficultyMix || 'Balanced Latest Trend'}
${excludeConcepts.length > 0 ? `STRICT ANTI-DUPLICATION — Do NOT reuse any of these concepts: ${excludeConcepts.join(' | ')}` : ''}

STRICT FORMAT & STRUCTURE STANDARDS (2025-2026 Latest Exam Trend):
1. multi_statement: Put 2-4 crisp numbered statements in the "statements" array (e.g. "1. ...", "2. ...", "3. ..."). In "prompt", ask e.g. "How many of the statements given above are correct?" (with options ["Only one", "Only two", "All three", "None"]) OR "Which of the statements given above is/are correct?".
2. pair_matching: Put 3-4 formatted pairs in "statements" (e.g. "1. Place/Term — Description/State"). In "prompt", ask "How many of the above pairs are correctly matched?" with exact latest UPSC/PSC options ["Only one pair", "Only two pairs", "Only three pairs", "All four pairs" / "None"].
3. assertion_reason: Put ["Statement-I: ...", "Statement-II: ..."] in "statements". In "prompt", ask "Which one of the following is correct in respect of the above statements?" with the exact UPSC 2023-2026 4-option template!
4. passage_set: Put a crisp, self-contained Reading Comprehension paragraph, Data Interpretation dataset, or Logical Puzzle in "passageOrSetData", and the specific analytical question in "prompt".
5. single_mcq: Keep "statements" empty [] and craft a sharp, unambiguous exam-hall question with plausible distractors (never obvious/joke options).
6. Mathematical & Factual Verification: Double-check EVERY calculation, Constitutional Article, date, and logical deduction BEFORE setting correctIndex. Ensure correctIndex (0..3) matches the explanation 100% with zero contradiction. Vary correctIndex naturally across 0, 1, 2, 3.`;

      const config: Record<string, unknown> = {
        systemInstruction:
          'You are an elite Indian Competitive Exam Paper Setter and Fact-Checker. Every question you produce must be 100% factually accurate, mathematically verified, properly structured, and indistinguishable from an official 2025-2026 UPSC/IBPS/SSC/PSC question paper.',
        responseMimeType: 'application/json',
        responseSchema: mcqSchema,
        thinkingConfig: { thinkingLevel },
      };
      if (useSearchGrounding) config.tools = [{ googleSearch: {} }];

      const studioModels: Array<'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'> =
        Date.now() < hydrogenCooldownUntilMs
          ? ['gemini-3.5-flash-lite']
          : ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];

      let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
      let studioLastErr: unknown = null;

      for (const studioModel of studioModels) {
        const isLite = studioModel === 'gemini-3.5-flash-lite';
        const stepTimeoutMs = isLite ? 24000 : 16000;
        const fastClient = getFastGeminiClient(stepTimeoutMs) || ai;
        const modelConfig: Record<string, unknown> = {
          ...config,
          thinkingConfig: { thinkingLevel: isLite ? ThinkingLevel.MINIMAL : thinkingLevel },
        };
        try {
          response = await withHardTimeout(
            fastClient.models.generateContent({
              model: studioModel,
              contents: mcqPrompt,
              config: modelConfig,
            }),
            stepTimeoutMs + 1500,
            studioModel
          );
          break;
        } catch (err) {
          studioLastErr = err;
          if (studioModel === 'gemini-4-hydrogen' && isTransientCapacityOrTimeoutError(err)) {
            hydrogenCooldownUntilMs = Date.now() + 90_000;
            continue;
          }
          if (useSearchGrounding) {
            try {
              response = await withHardTimeout(
                fastClient.models.generateContent({
                  model: studioModel,
                  contents: `${mcqPrompt}\n\nCRITICAL: Return ONLY a valid raw JSON array of ${count} question objects.`,
                  config: {
                    systemInstruction: config.systemInstruction as string,
                    tools: [{ googleSearch: {} }],
                    thinkingConfig: { thinkingLevel: isLite ? ThinkingLevel.MINIMAL : thinkingLevel },
                  },
                }),
                stepTimeoutMs + 1500,
                studioModel
              );
              break;
            } catch (innerErr) {
              studioLastErr = innerErr;
              if (studioModel === 'gemini-4-hydrogen' && isTransientCapacityOrTimeoutError(innerErr)) {
                hydrogenCooldownUntilMs = Date.now() + 90_000;
              }
            }
          }
        }
      }

      if (!response) {
        throw studioLastErr instanceof Error
          ? studioLastErr
          : new Error('AI Studio batch generation failed. Please retry.');
      }

      const parsed = extractJsonBlock(response.text || '[]', true);
      const rawArr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).questions)
        ? ((parsed as Record<string, unknown>).questions as unknown[])
        : [];

      const questions = rawArr
        .slice(0, count)
        .map((item, idx) =>
          normalizeStudioQuestion(item as Record<string, unknown>, sectionName, startNumber + idx)
        )
        .filter((q) => q.prompt.length >= 6);

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const groundingSources = chunks
        .map((ch) => ({
          title: String(ch.web?.title || '').trim(),
          uri: String(ch.web?.uri || '').trim(),
        }))
        .filter((s) => s.title || s.uri)
        .slice(0, 10);

      res.json({
        questions,
        mainsPrompts: [],
        model: 'gemini-4-hydrogen',
        groundingSources,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI Studio batch generation failed.',
      });
    }
  });

  app.post('/api/admin/ai-studio/regenerate-one', async (req: Request, res: Response) => {
    const adminUser = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!adminUser) {
      res.status(403).json({ error: 'Admin authorization required.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Server GEMINI_API_KEY is not configured.' });
      return;
    }

    const body = req.body as {
      examLabel?: string;
      question?: Record<string, unknown>;
      instruction?: string;
      targetFormat?: string;
      targetDifficulty?: number;
      useSearchGrounding?: boolean;
    };

    if (!body.question) {
      res.status(400).json({ error: 'Existing question object is required.' });
      return;
    }

    const singleSchema = {
      type: Type.OBJECT,
      properties: {
        section: { type: Type.STRING },
        topic: { type: Type.STRING },
        questionType: { type: Type.STRING },
        passageOrSetData: { type: Type.STRING },
        statements: { type: Type.ARRAY, items: { type: Type.STRING } },
        prompt: { type: Type.STRING },
        options: { type: Type.ARRAY, items: { type: Type.STRING } },
        correctIndex: { type: Type.INTEGER },
        explanation: { type: Type.STRING },
        shortcutTip: { type: Type.STRING },
        difficulty: { type: Type.INTEGER },
        pyqTag: { type: Type.STRING },
        conceptTitle: { type: Type.STRING },
        sourceReference: { type: Type.STRING },
      },
      required: [
        'section',
        'topic',
        'questionType',
        'prompt',
        'options',
        'correctIndex',
        'explanation',
        'shortcutTip',
        'difficulty',
      ],
    };

    const instruction = String(
      body.instruction || 'Regenerate a sharper, fresh latest-trend version of this question on the same topic.'
    ).slice(0, 500);
    const targetFormat =
      body.targetFormat && VALID_STUDIO_QTYPES.has(body.targetFormat)
        ? body.targetFormat
        : String(body.question.questionType || 'single_mcq');

    try {
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Exam: ${String(body.examLabel || 'Competitive Exam')}
Original Question JSON: ${JSON.stringify(body.question).slice(0, 2200)}
Required Target Format: ${targetFormat}
${body.targetDifficulty ? `Target Difficulty (1=Easy, 2=Moderate, 3=Hard): ${body.targetDifficulty}` : ''}
Editor Instruction: ${instruction}

Return ONE upgraded, factually verified, properly formatted question matching 2025-2026 Indian exam standards. Ensure options has 4 distinct choices without letter prefixes and correctIndex (0..3) strictly matches the explanation.`,
          config: {
            systemInstruction:
              'You are a Senior Competitive Exam Editor. Refine or regenerate the requested question with 100% factual accuracy and crisp exam-hall formatting.',
            responseMimeType: 'application/json',
            responseSchema: singleSchema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const raw = extractJsonBlock(response.text || '{}', false) as Record<string, unknown>;
      const normalized = normalizeStudioQuestion(
        raw,
        String(body.question.section || 'General'),
        0
      );
      res.json({ question: normalized });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to regenerate question.',
      });
    }
  });

  app.post('/api/admin/ai-studio/audit-test', async (req: Request, res: Response) => {
    const adminUser = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!adminUser) {
      res.status(403).json({ error: 'Admin authorization required.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Server GEMINI_API_KEY is not configured.' });
      return;
    }

    const body = req.body as {
      examLabel?: string;
      testTitle?: string;
      questions?: Array<Record<string, unknown>>;
    };

    const list = Array.isArray(body.questions) ? body.questions.slice(0, 50) : [];
    if (list.length === 0) {
      res.status(400).json({ error: 'Provide generated questions to audit.' });
      return;
    }

    const compactForAudit = list.map((q, idx) => ({
      index: idx,
      type: q.questionType,
      topic: q.topic,
      statements: q.statements,
      prompt: String(q.prompt || '').slice(0, 320),
      options: q.options,
      correctIndex: q.correctIndex,
      explanation: String(q.explanation || '').slice(0, 320),
    }));

    const auditSchema = {
      type: Type.OBJECT,
      properties: {
        overallVerdict: { type: Type.STRING },
        structureScore: { type: Type.INTEGER, description: '0 to 100' },
        trendAlignmentScore: { type: Type.INTEGER, description: '0 to 100' },
        factualIntegrityScore: { type: Type.INTEGER, description: '0 to 100' },
        strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
        issues: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              questionIndex: { type: Type.INTEGER, description: '0-based index of question' },
              severity: { type: Type.STRING, description: 'high, medium, or low' },
              issue: { type: Type.STRING },
              suggestion: { type: Type.STRING },
            },
            required: ['questionIndex', 'severity', 'issue', 'suggestion'],
          },
        },
      },
      required: [
        'overallVerdict',
        'structureScore',
        'trendAlignmentScore',
        'factualIntegrityScore',
        'strengths',
        'issues',
      ],
    };

    try {
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Audit this AI-generated test paper for "${String(body.examLabel || 'Competitive Exam')}" — "${String(body.testTitle || 'Mock Test')}".
Check EVERY question for:
1. Factual / mathematical accuracy and whether correctIndex truly matches the explanation.
2. Proper exam format (e.g., multi_statement has statements, options are clean & balanced).
3. Duplicate concepts or overly easy giveaways.
4. Alignment with 2025-2026 official exam trends.

Questions JSON:
${JSON.stringify(compactForAudit)}`,
          config: {
            systemInstruction:
              'You are a strict Chief Examiner Quality Auditor. Flag real errors, answer-key mismatches, weak distractors, or formatting flaws concisely.',
            responseMimeType: 'application/json',
            responseSchema: auditSchema,
            thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          },
        })
      );

      const raw = extractJsonBlock(response.text || '{}', false) as Record<string, unknown>;
      const clamp100 = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 85)));
      const issues = Array.isArray(raw.issues)
        ? raw.issues
            .map((i) => {
              const obj = i as Record<string, unknown>;
              const sev = String(obj.severity || 'low').toLowerCase();
              return {
                questionIndex: Math.max(
                  0,
                  Math.min(list.length - 1, Math.floor(Number(obj.questionIndex) || 0))
                ),
                severity: (sev === 'high' || sev === 'medium' ? sev : 'low') as
                  | 'high'
                  | 'medium'
                  | 'low',
                issue: String(obj.issue || '').slice(0, 240),
                suggestion: String(obj.suggestion || '').slice(0, 240),
              };
            })
            .filter((i) => i.issue.length > 0)
            .slice(0, 25)
        : [];

      res.json({
        report: {
          overallVerdict: String(raw.overallVerdict || 'Paper audited successfully.').slice(0, 320),
          structureScore: clamp100(raw.structureScore),
          trendAlignmentScore: clamp100(raw.trendAlignmentScore),
          factualIntegrityScore: clamp100(raw.factualIntegrityScore),
          strengths: Array.isArray(raw.strengths)
            ? raw.strengths.map((s) => String(s).trim()).filter(Boolean).slice(0, 5)
            : [],
          issues,
        },
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI Quality Audit failed.',
      });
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

    const rawUrl = typeof body.actionUrl === 'string' ? body.actionUrl.trim() : '/planner';
    const actionUrl =
      rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl.slice(0, 200) : '/planner';
    const priority: 'normal' | 'urgent' = body.priority === 'urgent' ? 'urgent' : 'normal';
    const audience: 'all' | 'signed_in' | 'mobile_only' =
      body.audience === 'signed_in' || body.audience === 'mobile_only' ? body.audience : 'signed_in';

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
        const validUntilMs = typeof p.validUntil === 'string' ? new Date(p.validUntil).getTime() : 0;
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
        const validUntilMs = typeof u.validUntil === 'string' ? new Date(u.validUntil).getTime() : 0;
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

    const nowMs = Date.now();
    if (sendAtMs <= nowMs + 5_000) {
      const delivered = await dispatchPushToTargets(job);
      res.json({
        ok: true,
        scheduledJobId: jobId,
        sendAtIso: new Date(nowMs).toISOString(),
        targetCount: targets.length,
        sentImmediately: true,
        deliveredCount: delivered,
      });
      return;
    }

    scheduledPushJobs.set(jobId, job);
    res.json({
      ok: true,
      scheduledJobId: jobId,
      sendAtIso: new Date(sendAtMs).toISOString(),
      targetCount: targets.length,
      sentImmediately: false,
      deliveredCount: 0,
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
  // Active Recall AI Bot Generator (Crosswords, Puzzles, Match Pairs, Flashcards, Cloze)
  // ---------------------------------------------------------------------------
  interface RawCrosswordClue {
    answer: string;
    clue: string;
    hint?: string;
  }

  function buildDeterministicCrossword(
    rawItems: RawCrosswordClue[],
    factNote: string
  ): {
    kind: 'crossword';
    rows: number;
    cols: number;
    entries: Array<{
      number: number;
      direction: 'across' | 'down';
      answer: string;
      clue: string;
      row: number;
      col: number;
      hint?: string;
    }>;
    factNote: string;
  } {
    const cleaned = rawItems
      .map((item) => ({
        answer: String(item.answer || '')
          .toUpperCase()
          .replace(/[^A-Z]/g, ''),
        clue: String(item.clue || '').trim().slice(0, 220),
        hint: String(item.hint || '').trim().slice(0, 120),
      }))
      .filter((item) => item.answer.length >= 3 && item.answer.length <= 12 && item.clue.length >= 4);

    // Deduplicate answers and sort longest-first so center spine anchors strong intersections
    const dedupMap = new Map<string, RawCrosswordClue>();
    for (const item of cleaned) {
      if (!dedupMap.has(item.answer)) {
        dedupMap.set(item.answer, item);
      }
    }
    const words = Array.from(dedupMap.values())
      .sort((a, b) => b.answer.length - a.answer.length)
      .slice(0, 14);

    const GRID_SIZE = 24;
    type PlacedWord = {
      answer: string;
      clue: string;
      hint?: string;
      row: number;
      col: number;
      direction: 'across' | 'down';
    };

    const attemptPlacement = (ordered: RawCrosswordClue[]): PlacedWord[] => {
      const grid: string[][] = Array.from({ length: GRID_SIZE }, () =>
        Array.from({ length: GRID_SIZE }, () => '')
      );
      const placed: PlacedWord[] = [];
      if (ordered.length === 0) return placed;

      const first = ordered[0];
      const startRow = Math.floor(GRID_SIZE / 2);
      const startCol = Math.max(1, Math.floor((GRID_SIZE - first.answer.length) / 2));
      for (let i = 0; i < first.answer.length; i += 1) {
        grid[startRow][startCol + i] = first.answer[i];
      }
      placed.push({
        answer: first.answer,
        clue: first.clue,
        hint: first.hint,
        row: startRow,
        col: startCol,
        direction: 'across',
      });

      const canPlace = (
        word: string,
        r: number,
        c: number,
        dir: 'across' | 'down'
      ): number => {
        const dr = dir === 'down' ? 1 : 0;
        const dc = dir === 'across' ? 1 : 0;
        const endR = r + dr * (word.length - 1);
        const endC = c + dc * (word.length - 1);
        if (r < 0 || c < 0 || endR >= GRID_SIZE || endC >= GRID_SIZE) return -1;

        // Cell immediately before start and after end must be empty
        const beforeR = r - dr;
        const beforeC = c - dc;
        const afterR = endR + dr;
        const afterC = endC + dc;
        if (beforeR >= 0 && beforeC >= 0 && grid[beforeR][beforeC]) return -1;
        if (afterR < GRID_SIZE && afterC < GRID_SIZE && grid[afterR][afterC]) return -1;

        let intersections = 0;
        for (let i = 0; i < word.length; i += 1) {
          const cr = r + dr * i;
          const cc = c + dc * i;
          const existing = grid[cr][cc];
          if (existing) {
            if (existing !== word[i]) return -1;
            intersections += 1;
          } else {
            // Check perpendicular neighbors so parallel adjacent letters don't fuse
            const pr1 = dir === 'across' ? cr - 1 : cr;
            const pc1 = dir === 'across' ? cc : cc - 1;
            const pr2 = dir === 'across' ? cr + 1 : cr;
            const pc2 = dir === 'across' ? cc : cc + 1;
            if (pr1 >= 0 && pc1 >= 0 && grid[pr1][pc1]) return -1;
            if (pr2 < GRID_SIZE && pc2 < GRID_SIZE && grid[pr2][pc2]) return -1;
          }
        }
        return intersections;
      };

      const commitWord = (word: RawCrosswordClue, r: number, c: number, dir: 'across' | 'down') => {
        const dr = dir === 'down' ? 1 : 0;
        const dc = dir === 'across' ? 1 : 0;
        for (let i = 0; i < word.answer.length; i += 1) {
          grid[r + dr * i][c + dc * i] = word.answer[i];
        }
        placed.push({
          answer: word.answer,
          clue: word.clue,
          hint: word.hint,
          row: r,
          col: c,
          direction: dir,
        });
      };

      // Multi-pass greedy placement so words that intersect later-placed words also fit
      const remaining = ordered.slice(1);
      for (let pass = 0; pass < 3 && remaining.length > 0; pass += 1) {
        for (let idx = remaining.length - 1; idx >= 0; idx -= 1) {
          const candidate = remaining[idx];
          let bestMove: { r: number; c: number; dir: 'across' | 'down'; score: number } | null = null;
          for (const pw of placed) {
            const targetDir: 'across' | 'down' = pw.direction === 'across' ? 'down' : 'across';
            for (let i = 0; i < pw.answer.length; i += 1) {
              const pwR = pw.row + (pw.direction === 'down' ? i : 0);
              const pwC = pw.col + (pw.direction === 'across' ? i : 0);
              const ch = pw.answer[i];
              for (let j = 0; j < candidate.answer.length; j += 1) {
                if (candidate.answer[j] !== ch) continue;
                const candR = pwR - (targetDir === 'down' ? j : 0);
                const candC = pwC - (targetDir === 'across' ? j : 0);
                const hits = canPlace(candidate.answer, candR, candC, targetDir);
                if (hits > 0 && (!bestMove || hits > bestMove.score)) {
                  bestMove = { r: candR, c: candC, dir: targetDir, score: hits };
                }
              }
            }
          }
          if (bestMove) {
            commitWord(candidate, bestMove.r, bestMove.c, bestMove.dir);
            remaining.splice(idx, 1);
          }
        }
      }

      return placed;
    };

    // Pick best layout across a few anchor shifts
    let bestLayout: PlacedWord[] = [];
    for (let shift = 0; shift < Math.min(4, words.length); shift += 1) {
      const rotated = [...words.slice(shift), ...words.slice(0, shift)];
      const layout = attemptPlacement(rotated);
      if (layout.length > bestLayout.length) {
        bestLayout = layout;
      }
    }

    if (bestLayout.length === 0) {
      return {
        kind: 'crossword',
        rows: 5,
        cols: 7,
        entries: [
          {
            number: 1,
            direction: 'across',
            answer: 'POLITY',
            clue: 'Constitutional framework & governance studies',
            row: 2,
            col: 0,
            hint: '6 letters',
          },
        ],
        factNote,
      };
    }

    let minR = GRID_SIZE;
    let maxR = 0;
    let minC = GRID_SIZE;
    let maxC = 0;
    for (const pw of bestLayout) {
      const endR = pw.row + (pw.direction === 'down' ? pw.answer.length - 1 : 0);
      const endC = pw.col + (pw.direction === 'across' ? pw.answer.length - 1 : 0);
      minR = Math.min(minR, pw.row);
      maxR = Math.max(maxR, endR);
      minC = Math.min(minC, pw.col);
      maxC = Math.max(maxC, endC);
    }

    const normalized = bestLayout.map((pw) => ({
      ...pw,
      row: pw.row - minR,
      col: pw.col - minC,
    }));

    // Assign standard crossword clue numbers (top-to-bottom, left-to-right, sharing number on same start cell)
    normalized.sort((a, b) => a.row - b.row || a.col - b.col || (a.direction === 'across' ? -1 : 1));
    const startNumberMap = new Map<string, number>();
    let nextNum = 1;
    const entries = normalized.map((pw) => {
      const key = `${pw.row},${pw.col}`;
      let num = startNumberMap.get(key);
      if (!num) {
        num = nextNum;
        nextNum += 1;
        startNumberMap.set(key, num);
      }
      return {
        number: num,
        direction: pw.direction,
        answer: pw.answer,
        clue: pw.clue,
        row: pw.row,
        col: pw.col,
        hint: pw.hint || undefined,
      };
    });

    return {
      kind: 'crossword',
      rows: Math.max(3, maxR - minR + 1),
      cols: Math.max(3, maxC - minC + 1),
      entries,
      factNote: factNote.slice(0, 320),
    };
  }

  app.post('/api/admin/active-recall/generate', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!admin) {
      res.status(403).json({
        error: 'Only authorized curriculum or question administrators can use Gemini Active Recall AI.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
      return;
    }

    const body = (req.body || {}) as {
      examId?: string;
      examTitle?: string;
      nodeId?: string;
      nodePathLabel?: string;
      subject?: string;
      gameType?: string;
      difficulty?: string;
      itemCount?: number;
      customRequirement?: string;
      sourceNotes?: string;
      deepReasoning?: boolean;
    };

    const allowedGameTypes = new Set(['crossword', 'puzzle', 'match_pairs', 'flashcards', 'cloze']);
    const gameType = allowedGameTypes.has(String(body.gameType || ''))
      ? (String(body.gameType) as 'crossword' | 'puzzle' | 'match_pairs' | 'flashcards' | 'cloze')
      : 'crossword';

    const allowedDiff = new Set(['foundation', 'moderate', 'advanced']);
    const difficulty = allowedDiff.has(String(body.difficulty || ''))
      ? (String(body.difficulty) as 'foundation' | 'moderate' | 'advanced')
      : 'moderate';

    const examId =
      String(body.examId || 'upsc')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '_')
        .slice(0, 64) || 'upsc';
    const examTitle = String(body.examTitle || 'UPSC CSE').trim().slice(0, 100) || 'UPSC CSE';
    const nodeId = body.nodeId
      ? String(body.nodeId)
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 128)
      : undefined;
    const nodePathLabel = body.nodePathLabel
      ? String(body.nodePathLabel).trim().slice(0, 180)
      : undefined;
    const subject = String(body.subject || 'General Studies').trim().slice(0, 80) || 'General Studies';
    const itemCount = Math.max(4, Math.min(12, Math.round(Number(body.itemCount) || 8)));
    const customRequirement = String(body.customRequirement || '').trim().slice(0, 600);
    const sourceNotes = String(body.sourceNotes || '').trim().slice(0, 8000);
    const deepReasoning = Boolean(body.deepReasoning);
    const modelName = 'gemini-4-hydrogen';
    const thinkingLevel = deepReasoning ? ThinkingLevel.XHIGH : ThinkingLevel.HIGH;

    const baseContext = [
      `Exam: ${examTitle}`,
      nodePathLabel ? `Hierarchy Path: ${nodePathLabel}` : null,
      `Subject / Section: ${subject}`,
      `Difficulty: ${difficulty}`,
      `Target items: ${itemCount}`,
      `Admin Special Requirement: ${
        customRequirement || 'Make it crisp, high-yield, exam-accurate, and engaging for active recall.'
      }`,
      sourceNotes
        ? `\nSOURCE STUDY NOTES (Convert these exact facts/notes into the Active Recall game & concise revision bullets):\n"""\n${sourceNotes}\n"""`
        : null,
    ]
      .filter(Boolean)
      .join('\n');

    const sanitizeNotesSummary = (list: unknown): string[] =>
      Array.isArray(list)
        ? list
            .map((item) => String(item || '').trim().slice(0, 220))
            .filter((s) => s.length >= 4)
            .slice(0, 8)
        : [];

    try {
      let generatedTitle = `${subject} Active Recall`;
      let generatedDesc = `Interactive ${gameType.replace('_', ' ')} drill for ${examTitle}.`;
      let estimatedMinutes = 5;
      let notesSummary: string[] = [];
      let payloadObj: Record<string, unknown>;

      if (gameType === 'crossword') {
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: modelName,
            contents: `Design an exam-grade educational crossword dataset AND concise Active Recall study notes.\n${baseContext}\nRules:\n- Generate ${Math.max(8, itemCount)} distinct single-word answers (3 to 11 letters, A-Z only, NO spaces or hyphens).\n- Ensure answers share common vowels/letters (E, A, I, O, R, N, T, S, L) so they cross cleanly in a 2D grid.\n- Write sharp exam-relevant clues plus short hints (e.g., constitutional articles, committees, Acts, RBI/banking norms, treaties, formulas).\n- Provide 4-6 crisp, high-yield bullet points in notesSummary that summarize the core concepts tested.`,
            config: {
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  estimatedMinutes: { type: Type.INTEGER },
                  factNote: { type: Type.STRING },
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  clues: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        answer: { type: Type.STRING },
                        clue: { type: Type.STRING },
                        hint: { type: Type.STRING },
                      },
                      required: ['answer', 'clue'],
                    },
                  },
                },
                required: ['title', 'description', 'estimatedMinutes', 'factNote', 'notesSummary', 'clues'],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          title?: string;
          description?: string;
          estimatedMinutes?: number;
          factNote?: string;
          notesSummary?: string[];
          clues?: RawCrosswordClue[];
        };
        generatedTitle = String(raw.title || `${subject} Crossword`).trim().slice(0, 140);
        generatedDesc = String(raw.description || generatedDesc).trim().slice(0, 400);
        estimatedMinutes = Math.max(2, Math.min(20, Math.round(Number(raw.estimatedMinutes) || 6)));
        notesSummary = sanitizeNotesSummary(raw.notesSummary);
        payloadObj = buildDeterministicCrossword(
          Array.isArray(raw.clues) ? raw.clues : [],
          String(raw.factNote || '')
        );
      } else if (gameType === 'puzzle') {
        const puzzleCount = Math.max(4, Math.min(8, itemCount));
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: modelName,
            contents: `Create an ordering/sequence Active Recall puzzle AND concise study notes.\n${baseContext}\nRules:\n- Return exactly ${puzzleCount} items ALREADY sorted in the TRUE correct order from position 1 (earliest / smallest / top priority) to position ${puzzleCount}.\n- Every item has a concise label, an optional sublabel (do NOT reveal years/ranks in label if chronology—put year/proof in detail!), and a 1-sentence detail shown after verification.\n- Provide 4-6 crisp bullet points in notesSummary covering the key revision takeaways.`,
            config: {
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  estimatedMinutes: { type: Type.INTEGER },
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  puzzleStyle: { type: Type.STRING, enum: ['chronology', 'ranking', 'deduction_grid'] },
                  instruction: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        label: { type: Type.STRING },
                        sublabel: { type: Type.STRING },
                        detail: { type: Type.STRING },
                      },
                      required: ['id', 'label', 'detail'],
                    },
                  },
                },
                required: [
                  'title',
                  'description',
                  'estimatedMinutes',
                  'notesSummary',
                  'puzzleStyle',
                  'instruction',
                  'explanation',
                  'items',
                ],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          title?: string;
          description?: string;
          estimatedMinutes?: number;
          notesSummary?: string[];
          puzzleStyle?: 'chronology' | 'ranking' | 'deduction_grid';
          instruction?: string;
          explanation?: string;
          items?: Array<{ id?: string; label?: string; sublabel?: string; detail?: string }>;
        };
        generatedTitle = String(raw.title || `${subject} Sequence Puzzle`).trim().slice(0, 140);
        generatedDesc = String(raw.description || generatedDesc).trim().slice(0, 400);
        estimatedMinutes = Math.max(2, Math.min(20, Math.round(Number(raw.estimatedMinutes) || 4)));
        notesSummary = sanitizeNotesSummary(raw.notesSummary);
        const validItems = (Array.isArray(raw.items) ? raw.items : [])
          .slice(0, 8)
          .map((item, idx) => ({
            id: String(item.id || `p_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
            label: String(item.label || `Item ${idx + 1}`).trim().slice(0, 140),
            sublabel: item.sublabel ? String(item.sublabel).trim().slice(0, 100) : undefined,
            detail: String(item.detail || '').trim().slice(0, 240),
          }));
        payloadObj = {
          kind: 'puzzle',
          puzzleStyle: raw.puzzleStyle || 'chronology',
          instruction: String(raw.instruction || 'Arrange the items in the correct sequence from top to bottom.')
            .trim()
            .slice(0, 300),
          items: validItems,
          explanation: String(raw.explanation || '').trim().slice(0, 600),
        };
      } else if (gameType === 'match_pairs') {
        const pairCount = Math.max(4, Math.min(10, itemCount));
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: modelName,
            contents: `Create a Match-the-Pairs active recall challenge AND concise study notes.\n${baseContext}\nRules:\n- Return ${pairCount} unambiguous 1-to-1 pairs with concise Left (term/entity/article) and Right (definition/feature/outcome) strings plus a short explanation.\n- Provide 4-6 crisp bullet points in notesSummary for quick exam revision.`,
            config: {
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  estimatedMinutes: { type: Type.INTEGER },
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  leftColumnLabel: { type: Type.STRING },
                  rightColumnLabel: { type: Type.STRING },
                  pairs: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        left: { type: Type.STRING },
                        right: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                      },
                      required: ['id', 'left', 'right'],
                    },
                  },
                },
                required: [
                  'title',
                  'description',
                  'estimatedMinutes',
                  'notesSummary',
                  'leftColumnLabel',
                  'rightColumnLabel',
                  'pairs',
                ],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          title?: string;
          description?: string;
          estimatedMinutes?: number;
          notesSummary?: string[];
          leftColumnLabel?: string;
          rightColumnLabel?: string;
          pairs?: Array<{ id?: string; left?: string; right?: string; explanation?: string }>;
        };
        generatedTitle = String(raw.title || `${subject} Match Matrix`).trim().slice(0, 140);
        generatedDesc = String(raw.description || generatedDesc).trim().slice(0, 400);
        estimatedMinutes = Math.max(2, Math.min(20, Math.round(Number(raw.estimatedMinutes) || 4)));
        notesSummary = sanitizeNotesSummary(raw.notesSummary);
        payloadObj = {
          kind: 'match_pairs',
          leftColumnLabel: String(raw.leftColumnLabel || 'Concept').trim().slice(0, 60),
          rightColumnLabel: String(raw.rightColumnLabel || 'Key Fact').trim().slice(0, 60),
          pairs: (Array.isArray(raw.pairs) ? raw.pairs : []).slice(0, 10).map((p, idx) => ({
            id: String(p.id || `m_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
            left: String(p.left || '').trim().slice(0, 140),
            right: String(p.right || '').trim().slice(0, 180),
            explanation: p.explanation ? String(p.explanation).trim().slice(0, 220) : undefined,
          })),
        };
      } else if (gameType === 'flashcards') {
        const cardCount = Math.max(5, Math.min(12, itemCount));
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: modelName,
            contents: `Create a high-yield Active Recall Flashcard deck AND concise study notes.\n${baseContext}\nRules:\n- Return ${cardCount} crisp front/back cards with memorable mnemonics or exam-trap warnings.\n- Provide 4-6 crisp bullet points in notesSummary for rapid last-minute revision.`,
            config: {
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  estimatedMinutes: { type: Type.INTEGER },
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  cards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        front: { type: Type.STRING },
                        back: { type: Type.STRING },
                        mnemonic: { type: Type.STRING },
                        tag: { type: Type.STRING },
                      },
                      required: ['id', 'front', 'back'],
                    },
                  },
                },
                required: ['title', 'description', 'estimatedMinutes', 'notesSummary', 'cards'],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          title?: string;
          description?: string;
          estimatedMinutes?: number;
          notesSummary?: string[];
          cards?: Array<{ id?: string; front?: string; back?: string; mnemonic?: string; tag?: string }>;
        };
        generatedTitle = String(raw.title || `${subject} Flashcard Deck`).trim().slice(0, 140);
        generatedDesc = String(raw.description || generatedDesc).trim().slice(0, 400);
        estimatedMinutes = Math.max(2, Math.min(20, Math.round(Number(raw.estimatedMinutes) || 5)));
        notesSummary = sanitizeNotesSummary(raw.notesSummary);
        payloadObj = {
          kind: 'flashcards',
          cards: (Array.isArray(raw.cards) ? raw.cards : []).slice(0, 12).map((c, idx) => ({
            id: String(c.id || `fc_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
            front: String(c.front || '').trim().slice(0, 260),
            back: String(c.back || '').trim().slice(0, 420),
            mnemonic: c.mnemonic ? String(c.mnemonic).trim().slice(0, 180) : undefined,
            tag: c.tag ? String(c.tag).trim().slice(0, 50) : undefined,
          })),
        };
      } else {
        const clozeCount = Math.max(4, Math.min(10, itemCount));
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: modelName,
            contents: `Create a Fill-in-the-Blank Cloze Recall drill AND concise study notes.\n${baseContext}\nRules:\n- Return ${clozeCount} crisp sentences split cleanly into promptBefore, blankAnswer (1-3 exact words), and promptAfter.\n- Provide 4 plausible multiple-choice options (including blankAnswer) and a sharp exam explanation.\n- Provide 4-6 crisp bullet points in notesSummary for rapid revision.`,
            config: {
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  estimatedMinutes: { type: Type.INTEGER },
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        promptBefore: { type: Type.STRING },
                        blankAnswer: { type: Type.STRING },
                        promptAfter: { type: Type.STRING },
                        options: { type: Type.ARRAY, items: { type: Type.STRING } },
                        explanation: { type: Type.STRING },
                      },
                      required: ['id', 'promptBefore', 'blankAnswer', 'promptAfter', 'options', 'explanation'],
                    },
                  },
                },
                required: ['title', 'description', 'estimatedMinutes', 'notesSummary', 'items'],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          title?: string;
          description?: string;
          estimatedMinutes?: number;
          notesSummary?: string[];
          items?: Array<{
            id?: string;
            promptBefore?: string;
            blankAnswer?: string;
            promptAfter?: string;
            options?: string[];
            explanation?: string;
          }>;
        };
        generatedTitle = String(raw.title || `${subject} Cloze Recall`).trim().slice(0, 140);
        generatedDesc = String(raw.description || generatedDesc).trim().slice(0, 400);
        estimatedMinutes = Math.max(2, Math.min(20, Math.round(Number(raw.estimatedMinutes) || 4)));
        notesSummary = sanitizeNotesSummary(raw.notesSummary);
        payloadObj = {
          kind: 'cloze',
          items: (Array.isArray(raw.items) ? raw.items : []).slice(0, 10).map((it, idx) => {
            const ans = String(it.blankAnswer || '').trim().slice(0, 80);
            const opts = Array.isArray(it.options)
              ? it.options.map((o) => String(o).trim().slice(0, 80)).filter(Boolean)
              : [];
            if (ans && !opts.some((o) => o.toLowerCase() === ans.toLowerCase())) {
              opts.unshift(ans);
            }
            return {
              id: String(it.id || `cl_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
              promptBefore: String(it.promptBefore || '').trim().slice(0, 240),
              blankAnswer: ans,
              promptAfter: String(it.promptAfter || '').trim().slice(0, 240),
              options: opts.slice(0, 4),
              explanation: String(it.explanation || '').trim().slice(0, 260),
            };
          }),
        };
      }

      const payloadJson = JSON.stringify(payloadObj);
      if (payloadJson.length > 23500) {
        res.status(422).json({
          error: 'Generated game payload exceeded maximum size. Try fewer items.',
        });
        return;
      }

      res.json({
        ok: true,
        draft: {
          examId,
          examTitle,
          nodeId,
          nodePathLabel,
          subject,
          title: generatedTitle,
          description: generatedDesc,
          notesSummary,
          gameType,
          difficulty,
          estimatedMinutes,
          createdByBot: true,
          botPrompt:
            customRequirement ||
            (sourceNotes ? `Notes-to-Game · ${subject} · ${gameType}` : `${examTitle} · ${subject} · ${gameType}`),
          payloadJson,
          modelUsed: deepReasoning ? `${modelName} (XHigh)` : `${modelName} (High)`,
        },
      });
    } catch (err) {
      console.error('Active Recall Gemini AI generation failed:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Active Recall Gemini AI generation failed.',
      });
    }
  });

  app.post('/api/admin/active-recall/assist', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!admin) {
      res.status(403).json({
        error: 'Only authorized curriculum or question administrators can use the Gemini AI Co-Pilot.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
      return;
    }

    const body = (req.body || {}) as {
      mode?: 'add_items' | 'enhance_all';
      examTitle?: string;
      subject?: string;
      gameType?: 'crossword' | 'puzzle' | 'match_pairs' | 'flashcards' | 'cloze';
      difficulty?: string;
      currentPayloadJson?: string;
      currentNotesSummary?: string[];
      instruction?: string;
      addCount?: number;
    };

    const mode = body.mode === 'enhance_all' ? 'enhance_all' : 'add_items';
    const allowedGameTypes = new Set(['crossword', 'puzzle', 'match_pairs', 'flashcards', 'cloze']);
    const gameType = allowedGameTypes.has(String(body.gameType || ''))
      ? (String(body.gameType) as 'crossword' | 'puzzle' | 'match_pairs' | 'flashcards' | 'cloze')
      : 'crossword';
    const examTitle = String(body.examTitle || 'Competitive Exam').trim().slice(0, 100);
    const subject = String(body.subject || 'General Studies').trim().slice(0, 80);
    const difficulty = String(body.difficulty || 'moderate').trim().slice(0, 30);
    const instruction = String(body.instruction || '').trim().slice(0, 400);
    const addCount = Math.max(2, Math.min(6, Math.round(Number(body.addCount) || 3)));

    let currentPayload: Record<string, unknown>;
    try {
      currentPayload = JSON.parse(String(body.currentPayloadJson || '{}')) as Record<string, unknown>;
    } catch {
      res.status(400).json({ error: 'Current game payload JSON is invalid.' });
      return;
    }

    const existingNotes = Array.isArray(body.currentNotesSummary)
      ? body.currentNotesSummary.map((s) => String(s || '').trim()).filter(Boolean)
      : [];

    const sanitizeNotes = (list: unknown): string[] =>
      Array.isArray(list)
        ? list
            .map((item) => String(item || '').trim().slice(0, 220))
            .filter((s) => s.length >= 4)
            .slice(0, 8)
        : existingNotes;

    try {
      let nextPayloadObj: Record<string, unknown> = currentPayload;
      let nextNotesSummary = existingNotes;
      let message = 'Updated with Gemini 4 AI.';

      if (gameType === 'crossword') {
        const existingEntries = Array.isArray(currentPayload.entries)
          ? (currentPayload.entries as Array<{ answer?: string; clue?: string; hint?: string }>)
          : [];
        const existingClues: RawCrosswordClue[] = existingEntries.map((e) => ({
          answer: String(e.answer || ''),
          clue: String(e.clue || ''),
          hint: e.hint ? String(e.hint) : undefined,
        }));

        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents:
              mode === 'add_items'
                ? `You are an expert competitive exam Active Recall designer.\nExam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nExisting Crossword words (DO NOT repeat these): ${existingClues.map((c) => c.answer).join(', ') || 'None'}\nAdmin direction: ${instruction || 'Add high-yield words that share common vowels so they intersect cleanly.'}\nTask: Generate ${addCount} brand-new distinct single-word crossword entries (3-11 A-Z letters, NO spaces) with sharp exam clues and hints, plus 4-6 updated revision bullets in notesSummary.`
                : `You are an expert competitive exam Active Recall editor.\nExam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nCurrent Crossword Clues JSON:\n${JSON.stringify(existingClues)}\nAdmin direction: ${instruction || 'Make every clue crisper, exam-accurate, add a helpful hint for every word, polish factNote, and produce 4-6 crisp study notes bullets.'}\nKeep the exact answers unless an answer is invalid; return the full polished clues array, polished factNote, and notesSummary.`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  factNote: { type: Type.STRING },
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  clues: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        answer: { type: Type.STRING },
                        clue: { type: Type.STRING },
                        hint: { type: Type.STRING },
                      },
                      required: ['answer', 'clue'],
                    },
                  },
                },
                required: ['clues', 'notesSummary'],
              },
            },
          })
        );

        const raw = JSON.parse(resp.text || '{}') as {
          factNote?: string;
          notesSummary?: string[];
          clues?: RawCrosswordClue[];
        };
        const aiClues = Array.isArray(raw.clues) ? raw.clues : [];
        const combined = mode === 'add_items' ? [...existingClues, ...aiClues] : aiClues.length > 0 ? aiClues : existingClues;
        const factNote = String(raw.factNote || currentPayload.factNote || '').trim();
        nextPayloadObj = buildDeterministicCrossword(combined, factNote);
        nextNotesSummary = sanitizeNotes(raw.notesSummary);
        message =
          mode === 'add_items'
            ? `Added ${aiClues.length} new crossword words and rebuilt the intersecting grid.`
            : 'Polished crossword clues, hints, and revision notes with Gemini 4.';
      } else if (gameType === 'puzzle') {
        const existingItems = Array.isArray(currentPayload.items)
          ? (currentPayload.items as Array<{ id?: string; label?: string; sublabel?: string; detail?: string }>)
          : [];
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents:
              mode === 'add_items'
                ? `Exam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nCurrent sequence puzzle JSON:\n${JSON.stringify(currentPayload)}\nAdmin direction: ${instruction || `Expand the sequence by ${Math.min(3, addCount)} additional logically fitting items (max 8 total), sorted in exact TRUE order from 1 to N.`}\nReturn the complete sorted items array (max 8 items), updated instruction/explanation, and 4-6 revision bullets in notesSummary.`
                : `Exam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nCurrent sequence puzzle JSON:\n${JSON.stringify(currentPayload)}\nAdmin direction: ${instruction || 'Verify true sequence order, remove year spoilers from labels, sharpen details & explanation, and generate 4-6 study notes bullets.'}\nReturn the complete polished items array, instruction, explanation, and notesSummary.`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  instruction: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        label: { type: Type.STRING },
                        sublabel: { type: Type.STRING },
                        detail: { type: Type.STRING },
                      },
                      required: ['id', 'label', 'detail'],
                    },
                  },
                },
                required: ['items', 'notesSummary'],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          instruction?: string;
          explanation?: string;
          notesSummary?: string[];
          items?: Array<{ id?: string; label?: string; sublabel?: string; detail?: string }>;
        };
        const nextItems = (Array.isArray(raw.items) && raw.items.length >= 2 ? raw.items : existingItems)
          .slice(0, 8)
          .map((item, idx) => ({
            id: String(item.id || `p_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
            label: String(item.label || `Step ${idx + 1}`).trim().slice(0, 140),
            sublabel: item.sublabel ? String(item.sublabel).trim().slice(0, 100) : undefined,
            detail: String(item.detail || '').trim().slice(0, 240),
          }));
        nextPayloadObj = {
          kind: 'puzzle',
          puzzleStyle: currentPayload.puzzleStyle || 'chronology',
          instruction: String(raw.instruction || currentPayload.instruction || 'Arrange in the correct order.').trim().slice(0, 300),
          items: nextItems,
          explanation: String(raw.explanation || currentPayload.explanation || '').trim().slice(0, 600),
        };
        nextNotesSummary = sanitizeNotes(raw.notesSummary);
        message =
          mode === 'add_items'
            ? `Expanded sequence puzzle to ${nextItems.length} ordered steps.`
            : 'Verified order, sharpened details, and polished study notes with Gemini 4.';
      } else if (gameType === 'match_pairs') {
        const existingPairs = Array.isArray(currentPayload.pairs)
          ? (currentPayload.pairs as Array<{ id?: string; left?: string; right?: string; explanation?: string }>)
          : [];
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents:
              mode === 'add_items'
                ? `Exam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nExisting pairs (DO NOT repeat): ${JSON.stringify(existingPairs)}\nAdmin direction: ${instruction || 'Add distinct, exam-relevant 1-to-1 pairs.'}\nReturn ${addCount} NEW pairs only plus 4-6 study notes bullets in notesSummary.`
                : `Exam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nCurrent pairs: ${JSON.stringify(existingPairs)}\nAdmin direction: ${instruction || 'Polish wording, ensure unambiguous 1-to-1 mapping, add concise explanations for every pair, and synthesize 4-6 study notes bullets.'}\nReturn the full polished pairs array and notesSummary.`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  pairs: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        left: { type: Type.STRING },
                        right: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                      },
                      required: ['id', 'left', 'right'],
                    },
                  },
                },
                required: ['pairs', 'notesSummary'],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          notesSummary?: string[];
          pairs?: Array<{ id?: string; left?: string; right?: string; explanation?: string }>;
        };
        const aiPairs = Array.isArray(raw.pairs) ? raw.pairs : [];
        const merged = (mode === 'add_items' ? [...existingPairs, ...aiPairs] : aiPairs.length > 0 ? aiPairs : existingPairs)
          .slice(0, 12)
          .map((p, idx) => ({
            id: String(p.id || `m_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
            left: String(p.left || '').trim().slice(0, 140),
            right: String(p.right || '').trim().slice(0, 180),
            explanation: p.explanation ? String(p.explanation).trim().slice(0, 220) : undefined,
          }));
        nextPayloadObj = {
          kind: 'match_pairs',
          leftColumnLabel: String(currentPayload.leftColumnLabel || 'Concept').trim().slice(0, 60),
          rightColumnLabel: String(currentPayload.rightColumnLabel || 'Key Fact').trim().slice(0, 60),
          pairs: merged,
        };
        nextNotesSummary = sanitizeNotes(raw.notesSummary);
        message =
          mode === 'add_items'
            ? `Added ${aiPairs.length} new match pairs.`
            : 'Polished match pairs, explanations, and study notes with Gemini 4.';
      } else if (gameType === 'flashcards') {
        const existingCards = Array.isArray(currentPayload.cards)
          ? (currentPayload.cards as Array<{ id?: string; front?: string; back?: string; mnemonic?: string; tag?: string }>)
          : [];
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents:
              mode === 'add_items'
                ? `Exam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nExisting flashcards (DO NOT repeat): ${JSON.stringify(existingCards)}\nAdmin direction: ${instruction || 'Add high-yield exam trap flashcards with memorable mnemonics.'}\nReturn ${addCount} NEW flashcards only plus 4-6 revision bullets in notesSummary.`
                : `Exam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nCurrent flashcards: ${JSON.stringify(existingCards)}\nAdmin direction: ${instruction || 'Sharpen prompts & answers, add catchy mnemonics & tags to every card, and build 4-6 concise study notes bullets.'}\nReturn the full polished cards array and notesSummary.`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  cards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        front: { type: Type.STRING },
                        back: { type: Type.STRING },
                        mnemonic: { type: Type.STRING },
                        tag: { type: Type.STRING },
                      },
                      required: ['id', 'front', 'back'],
                    },
                  },
                },
                required: ['cards', 'notesSummary'],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          notesSummary?: string[];
          cards?: Array<{ id?: string; front?: string; back?: string; mnemonic?: string; tag?: string }>;
        };
        const aiCards = Array.isArray(raw.cards) ? raw.cards : [];
        const merged = (mode === 'add_items' ? [...existingCards, ...aiCards] : aiCards.length > 0 ? aiCards : existingCards)
          .slice(0, 14)
          .map((c, idx) => ({
            id: String(c.id || `fc_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
            front: String(c.front || '').trim().slice(0, 260),
            back: String(c.back || '').trim().slice(0, 420),
            mnemonic: c.mnemonic ? String(c.mnemonic).trim().slice(0, 180) : undefined,
            tag: c.tag ? String(c.tag).trim().slice(0, 50) : undefined,
          }));
        nextPayloadObj = { kind: 'flashcards', cards: merged };
        nextNotesSummary = sanitizeNotes(raw.notesSummary);
        message =
          mode === 'add_items'
            ? `Added ${aiCards.length} new flashcards.`
            : 'Enhanced flashcards with mnemonics and study notes via Gemini 4.';
      } else {
        const existingItems = Array.isArray(currentPayload.items)
          ? (currentPayload.items as Array<{
              id?: string;
              promptBefore?: string;
              blankAnswer?: string;
              promptAfter?: string;
              options?: string[];
              explanation?: string;
            }>)
          : [];
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents:
              mode === 'add_items'
                ? `Exam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nExisting cloze items (DO NOT repeat): ${JSON.stringify(existingItems)}\nAdmin direction: ${instruction || 'Add high-yield fill-in-the-blank items with 4 plausible options and sharp explanations.'}\nReturn ${addCount} NEW cloze items only plus 4-6 study notes bullets in notesSummary.`
                : `Exam: ${examTitle} | Subject: ${subject} | Difficulty: ${difficulty}\nCurrent cloze items: ${JSON.stringify(existingItems)}\nAdmin direction: ${instruction || 'Refine distractors, sharpen explanations, verify factual accuracy, and produce 4-6 study notes bullets.'}\nReturn the full polished cloze items array and notesSummary.`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  notesSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        promptBefore: { type: Type.STRING },
                        blankAnswer: { type: Type.STRING },
                        promptAfter: { type: Type.STRING },
                        options: { type: Type.ARRAY, items: { type: Type.STRING } },
                        explanation: { type: Type.STRING },
                      },
                      required: ['id', 'promptBefore', 'blankAnswer', 'promptAfter', 'options', 'explanation'],
                    },
                  },
                },
                required: ['items', 'notesSummary'],
              },
            },
          })
        );
        const raw = JSON.parse(resp.text || '{}') as {
          notesSummary?: string[];
          items?: Array<{
            id?: string;
            promptBefore?: string;
            blankAnswer?: string;
            promptAfter?: string;
            options?: string[];
            explanation?: string;
          }>;
        };
        const aiItems = Array.isArray(raw.items) ? raw.items : [];
        const merged = (mode === 'add_items' ? [...existingItems, ...aiItems] : aiItems.length > 0 ? aiItems : existingItems)
          .slice(0, 12)
          .map((it, idx) => {
            const ans = String(it.blankAnswer || '').trim().slice(0, 80);
            const opts = Array.isArray(it.options)
              ? it.options.map((o) => String(o).trim().slice(0, 80)).filter(Boolean)
              : [];
            if (ans && !opts.some((o) => o.toLowerCase() === ans.toLowerCase())) {
              opts.unshift(ans);
            }
            return {
              id: String(it.id || `cl_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
              promptBefore: String(it.promptBefore || '').trim().slice(0, 240),
              blankAnswer: ans,
              promptAfter: String(it.promptAfter || '').trim().slice(0, 240),
              options: opts.slice(0, 4),
              explanation: String(it.explanation || '').trim().slice(0, 260),
            };
          });
        nextPayloadObj = { kind: 'cloze', items: merged };
        nextNotesSummary = sanitizeNotes(raw.notesSummary);
        message =
          mode === 'add_items'
            ? `Added ${aiItems.length} new cloze drills.`
            : 'Polished cloze prompts, distractors, and study notes with Gemini 4.';
      }

      const payloadJson = JSON.stringify(nextPayloadObj);
      if (payloadJson.length > 23500) {
        res.status(422).json({ error: 'Updated game payload exceeded size limit. Remove 1-2 items and retry.' });
        return;
      }

      res.json({
        ok: true,
        payloadJson,
        notesSummary: nextNotesSummary,
        message,
      });
    } catch (err) {
      console.error('Active Recall Gemini AI Co-Pilot failed:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gemini AI Co-Pilot failed.',
      });
    }
  });

  app.post('/api/admin/active-recall/suggest-structure', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_curriculum', 'manage_questions']);
    if (!admin) {
      res.status(403).json({
        error: 'Only authorized curriculum or question administrators can architect Active Recall trees.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
      return;
    }

    const body = (req.body || {}) as {
      examName?: string;
      extraInstructions?: string;
    };
    const examName = String(body.examName || '').trim().slice(0, 100);
    if (examName.length < 2) {
      res.status(400).json({ error: 'Please enter an exam name (e.g., Railways, Banking, SSC, Defence).' });
      return;
    }
    const extraInstructions = String(body.extraInstructions || '').trim().slice(0, 500);

    try {
      const resp = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Architect a crisp, authentic Active Recall study-sheet hierarchy for the competitive exam family "${examName}".\nExtra admin direction: ${
            extraInstructions || 'Include the 2-3 most important Sub-Exams and 3-4 high-yield Sections under each Sub-Exam.'
          }\nRules:\n- Keep titles short and scannable (2-40 chars).\n- Keep shortCodes crisp uppercase (2-10 chars, e.g. BANK, SBI, IBPS, RRB).\n- Keep descriptions 1 crisp sentence (under 100 chars).`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                exam: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    shortCode: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                  required: ['title', 'shortCode', 'description'],
                },
                subExams: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      shortCode: { type: Type.STRING },
                      description: { type: Type.STRING },
                      sections: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            title: { type: Type.STRING },
                            shortCode: { type: Type.STRING },
                            description: { type: Type.STRING },
                          },
                          required: ['title', 'shortCode', 'description'],
                        },
                      },
                    },
                    required: ['title', 'shortCode', 'description', 'sections'],
                  },
                },
              },
              required: ['exam', 'subExams'],
            },
          },
        })
      );

      const raw = JSON.parse(resp.text || '{}') as {
        exam?: { title?: string; shortCode?: string; description?: string };
        subExams?: Array<{
          title?: string;
          shortCode?: string;
          description?: string;
          sections?: Array<{ title?: string; shortCode?: string; description?: string }>;
        }>;
      };

      const structure = {
        exam: {
          title: String(raw.exam?.title || examName).trim().slice(0, 80),
          shortCode: String(raw.exam?.shortCode || examName.slice(0, 6))
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .toUpperCase()
            .slice(0, 16),
          description: String(raw.exam?.description || `Active recall sheets for ${examName}.`).trim().slice(0, 200),
        },
        subExams: (Array.isArray(raw.subExams) ? raw.subExams : []).slice(0, 5).map((sub, sIdx) => ({
          title: String(sub.title || `Sub-Exam ${sIdx + 1}`).trim().slice(0, 80),
          shortCode: String(sub.shortCode || `SUB${sIdx + 1}`)
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .toUpperCase()
            .slice(0, 16),
          description: String(sub.description || '').trim().slice(0, 200),
          sections: (Array.isArray(sub.sections) ? sub.sections : []).slice(0, 6).map((sec, kIdx) => ({
            title: String(sec.title || `Section ${kIdx + 1}`).trim().slice(0, 80),
            shortCode: String(sec.shortCode || `SEC${kIdx + 1}`)
              .replace(/[^a-zA-Z0-9_-]/g, '')
              .toUpperCase()
              .slice(0, 16),
            description: String(sec.description || '').trim().slice(0, 200),
          })),
        })),
      };

      res.json({ ok: true, structure });
    } catch (err) {
      console.error('Active Recall structure architect failed:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not architect Active Recall hierarchy.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Zero-Touch Automated Batch Test & Question/Solution Generator (Draft-Only)
  // Uses Gemini Interactions API with strict JSON Schema output matching ScoreVault's test runner
  // ---------------------------------------------------------------------------
  app.post('/api/admin/auto-batch-generate-test', async (req: Request, res: Response) => {
    const admin = await verifyAdminBearer(req, ['manage_questions', 'manage_curriculum']);
    if (!admin) {
      res.status(403).json({
        error: 'Verified administrator sign-in with Exam or Question permission is required.',
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured in the server environment. Please add it in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      examName?: string;
      mode?: 'full' | 'sectional' | 'pyq';
      section?: string;
      allSections?: string[];
      difficulty?: 'easy' | 'moderate' | 'hard' | 'exam_exact';
      questionCount?: number;
      marksPerCorrect?: number;
      negativeMarks?: number;
      testIndex?: number;
      totalTests?: number;
      chunkIndex?: number;
      includeMeta?: boolean;
      pyqSourceText?: string;
      pyqYearHint?: string;
    };

    const safeExam =
      typeof body.examName === 'string' && body.examName.trim()
        ? body.examName.trim().slice(0, 100)
        : 'SBI Clerk Prelims';
    const safeMode: 'full' | 'sectional' | 'pyq' =
      body.mode === 'sectional' || body.mode === 'pyq' ? body.mode : 'full';
    const safeSection =
      typeof body.section === 'string' && body.section.trim()
        ? body.section.trim().slice(0, 90)
        : 'Quantitative Aptitude';
    const safeDifficulty: 'easy' | 'moderate' | 'hard' | 'exam_exact' =
      body.difficulty === 'easy' ||
      body.difficulty === 'moderate' ||
      body.difficulty === 'hard'
        ? body.difficulty
        : 'exam_exact';
    const safeCount = Math.max(1, Math.min(30, Math.floor(Number(body.questionCount) || 10)));
    const safeMarks = Math.max(0.25, Math.min(20, Number(body.marksPerCorrect) || 1));
    const safeNegative = Math.max(0, Math.min(10, Number(body.negativeMarks) || 0.25));
    const safeTestIndex = Math.max(1, Math.min(50, Math.floor(Number(body.testIndex) || 1)));
    const safeTotalTests = Math.max(1, Math.min(50, Math.floor(Number(body.totalTests) || 1)));
    const safeChunkIndex = Math.max(1, Math.min(20, Math.floor(Number(body.chunkIndex) || 1)));
    const includeMeta = body.includeMeta !== false;
    const safePyqSource =
      typeof body.pyqSourceText === 'string' && body.pyqSourceText.trim()
        ? body.pyqSourceText.trim().slice(0, 14000)
        : '';
    const safePyqYear =
      typeof body.pyqYearHint === 'string' && body.pyqYearHint.trim()
        ? body.pyqYearHint.trim().slice(0, 40)
        : '';

    const modeLabel =
      safeMode === 'full'
        ? 'Full-Length Mock Test'
        : safeMode === 'sectional'
        ? 'Sectional Practice Test'
        : 'Previous Year Question (PYQ) Test';

    const systemInstruction = `Expert Indian competitive exam paper-setter for SCORE VAULT (${safeExam}).
Produce original, factually verified, unambiguous MCQs matching SCORE VAULT's CBT schema.
Rules:
1. Exactly 4 distinct options (array of 4 strings) and a verified 0-based correctIndex (0..3).
2. Verify all calculations and facts BEFORE setting correctIndex so explanation matches 100%.
3. Keep explanation concise & crisp (2-4 short steps, max 420 chars) and shortcutTip ultra-brief (max 110 chars).
4. Set accurate section, topic, marks (${safeMarks}), and difficulty ("easy" | "moderate" | "hard").
5. Ensure fresh, non-repetitive questions for Test #${safeTestIndex}/${safeTotalTests}, Part #${safeChunkIndex}.
6. If PYQ reference text is provided, adapt questions faithfully to those exam patterns and topics.`;

    const userPrompt = `Generate exactly ${safeCount} ${safeExam} questions:
- Mode: ${modeLabel} | Section: ${safeSection} | Difficulty: ${safeDifficulty}
- Marks: +${safeMarks} / -${safeNegative} | Set: Test ${safeTestIndex}/${safeTotalTests}, Part ${safeChunkIndex}
${safePyqYear ? `- PYQ Focus: ${safePyqYear}` : ''}${
      safePyqSource ? `\nPYQ Reference:\n"""\n${safePyqSource}\n"""` : ''
    }
Return ONLY valid JSON matching the schema.`;

    const questionItemSchema = {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Concise question stem.' },
        statements: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional numbered statements for statement-based questions.',
        },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: 'Exactly 4 distinct choices.',
        },
        correctIndex: {
          type: 'integer',
          description: '0-based verified correct option index (0..3).',
        },
        explanation: {
          type: 'string',
          description: 'Concise 2-4 line step-by-step solution (<= 420 chars).',
        },
        shortcutTip: {
          type: 'string',
          description: 'Brief shortcut or trap note (<= 110 chars).',
        },
        section: { type: 'string' },
        topic: { type: 'string' },
        marks: { type: 'number' },
        difficulty: {
          type: 'string',
          enum: ['easy', 'moderate', 'hard'],
        },
        pyqTag: { type: 'string' },
      },
      required: [
        'prompt',
        'options',
        'correctIndex',
        'explanation',
        'section',
        'topic',
        'marks',
        'difficulty',
      ],
    };

    const responseSchema = includeMeta
      ? {
          type: 'object',
          properties: {
            suggestedTitle: { type: 'string' },
            suggestedDescription: { type: 'string' },
            questions: { type: 'array', items: questionItemSchema },
          },
          required: ['suggestedTitle', 'suggestedDescription', 'questions'],
        }
      : {
          type: 'object',
          properties: {
            questions: { type: 'array', items: questionItemSchema },
          },
          required: ['questions'],
        };

    try {
      const { text: rawText, model: usedModel } = await createStructuredJsonWithFailover({
        input: userPrompt,
        systemInstruction,
        schema: responseSchema,
      });

      const cleanedJson = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```$/i, '')
        .trim();

      const parsed = JSON.parse(cleanedJson) as {
        suggestedTitle?: string;
        suggestedDescription?: string;
        questions?: Array<{
          prompt?: string;
          statements?: string[];
          options?: string[];
          correctIndex?: number;
          explanation?: string;
          shortcutTip?: string;
          section?: string;
          topic?: string;
          marks?: number;
          difficulty?: string;
          pyqTag?: string;
        }>;
      };

      const rawList = Array.isArray(parsed.questions) ? parsed.questions : [];
      if (rawList.length === 0) {
        res.status(502).json({ error: 'Model returned 0 valid questions. Please retry this batch.' });
        return;
      }

      const normalizedQuestions = rawList.slice(0, safeCount).map((q, idx) => {
        const opts = Array.isArray(q.options) ? q.options.map((o) => String(o || '').trim()) : [];
        while (opts.length < 4) opts.push(`Option ${String.fromCharCode(65 + opts.length)}`);
        const safeOpts: [string, string, string, string] = [
          (opts[0] || 'Option A').slice(0, 480),
          (opts[1] || 'Option B').slice(0, 480),
          (opts[2] || 'Option C').slice(0, 480),
          (opts[3] || 'Option D').slice(0, 480),
        ];
        const diff =
          q.difficulty === 'easy' || q.difficulty === 'hard' ? q.difficulty : 'moderate';
        const statements = Array.isArray(q.statements)
          ? q.statements
              .map((s) => String(s || '').trim().slice(0, 420))
              .filter(Boolean)
              .slice(0, 8)
          : [];
        return {
          id: `q_${safeTestIndex}_${Date.now().toString(36)}_${idx + 1}`,
          prompt: String(q.prompt || `Question ${idx + 1}`).trim().slice(0, 1950),
          ...(statements.length > 0 ? { statements } : {}),
          options: safeOpts,
          correctIndex: Math.max(0, Math.min(3, Math.floor(Number(q.correctIndex) || 0))),
          explanation: String(
            q.explanation || 'Step-by-step verification based on exam concepts.'
          )
            .trim()
            .slice(0, 1950),
          ...(q.shortcutTip && String(q.shortcutTip).trim()
            ? { shortcutTip: String(q.shortcutTip).trim().slice(0, 500) }
            : {}),
          section: String(q.section || safeSection).trim().slice(0, 80),
          topic: String(q.topic || safeSection).trim().slice(0, 80),
          marks: Number.isFinite(Number(q.marks)) ? Number(q.marks) : safeMarks,
          difficulty: diff as 'easy' | 'moderate' | 'hard',
          ...(q.pyqTag && String(q.pyqTag).trim()
            ? { pyqTag: String(q.pyqTag).trim().slice(0, 60) }
            : safeMode === 'pyq' && safePyqYear
            ? { pyqTag: `${safeExam} ${safePyqYear}`.slice(0, 60) }
            : {}),
          questionType: statements.length > 0 ? ('multi_statement' as const) : ('single_mcq' as const),
        };
      });

      res.json({
        model: usedModel,
        suggestedTitle:
          (parsed.suggestedTitle || `${safeExam} ${modeLabel} #${safeTestIndex}`)
            .trim()
            .slice(0, 120),
        suggestedDescription:
          (parsed.suggestedDescription || `${modeLabel} for ${safeExam} (${safeSection}).`)
            .trim()
            .slice(0, 320),
        questions: normalizedQuestions,
      });
    } catch (err) {
      console.error('Auto-batch test generation error:', err);
      const message = formatGeminiErrorForUser(
        err,
        'Gemini test generation failed. Please retry.'
      );
      res.status(503).json({ error: message });
    }
  });

  // JSON 404 for unknown API routes (never return HTML for mistyped /api/* calls)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // ---------------------------------------------------------------------------
  // 4.5 Search Engine & AI Crawler Endpoints (/robots.txt, /sitemap.xml, /llms.txt)
  // ---------------------------------------------------------------------------
  const resolvePublicOrigin = (req: Request): string => {
    const configured = process.env.APP_URL?.trim();
    if (configured) return configured.replace(/\/+$/, '');
    const proto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    const host = (req.header('x-forwarded-host') || req.get('host') || 'scorevault.web.app').split(',')[0].trim();
    return `${proto}://${host}`;
  };

  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const disallowRules = [
      'Disallow: /admin',
      'Disallow: /settings',
      'Disallow: /profile',
      'Disallow: /courses',
      'Disallow: /revision',
      'Disallow: /rivals',
      'Disallow: /runner',
      'Disallow: /result',
      'Disallow: /results',
      'Disallow: /api/',
    ].join('\n');
    const crawlers = [
      '*',
      'Googlebot',
      'Bingbot',
      'OAI-SearchBot',
      'GPTBot',
      'PerplexityBot',
      'ClaudeBot',
      'Applebot',
    ];
    const blocks = crawlers
      .map((ua) => `User-agent: ${ua}\nAllow: /\n${disallowRules}`)
      .join('\n\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      `# SCORE VAULT — Search & AI Crawler Access Policy\n${blocks}\n\nSitemap: ${origin}/sitemap.xml\n# LLMs Summary: ${origin}/llms.txt\n`
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const today = new Date().toISOString().slice(0, 10);
    const publicRoutes: Array<{ path: string; changefreq: string; priority: string }> = [
      { path: '/', changefreq: 'daily', priority: '1.0' },
      { path: '/explore', changefreq: 'weekly', priority: '0.9' },
      { path: '/exams', changefreq: 'daily', priority: '0.95' },
      { path: '/exams/sbi-clerk', changefreq: 'weekly', priority: '0.9' },
      { path: '/exams/sbi-clerk/pyq', changefreq: 'weekly', priority: '0.88' },
      { path: '/exams/ibps-clerk', changefreq: 'weekly', priority: '0.9' },
      { path: '/exams/ibps-clerk/pyq', changefreq: 'weekly', priority: '0.88' },
      { path: '/exams/sbi-po', changefreq: 'weekly', priority: '0.9' },
      { path: '/exams/sbi-po/pyq', changefreq: 'weekly', priority: '0.88' },
      { path: '/exams/ibps-po', changefreq: 'weekly', priority: '0.9' },
      { path: '/exams/ibps-po/pyq', changefreq: 'weekly', priority: '0.88' },
      { path: '/exams/upsc-cse', changefreq: 'weekly', priority: '0.88' },
      { path: '/exams/upsc-cse/pyq', changefreq: 'weekly', priority: '0.86' },
      { path: '/passes', changefreq: 'weekly', priority: '0.95' },
      { path: '/planner', changefreq: 'weekly', priority: '0.75' },
      { path: '/refer', changefreq: 'monthly', priority: '0.65' },
      { path: '/legal/about', changefreq: 'monthly', priority: '0.7' },
      { path: '/legal/contact', changefreq: 'monthly', priority: '0.7' },
      { path: '/legal/terms', changefreq: 'yearly', priority: '0.45' },
      { path: '/legal/privacy', changefreq: 'yearly', priority: '0.45' },
      { path: '/legal/refund', changefreq: 'yearly', priority: '0.45' },
      { path: '/legal/disclaimer', changefreq: 'yearly', priority: '0.35' },
      { path: '/legal/grievance', changefreq: 'yearly', priority: '0.35' },
    ];
    const escapeXml = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
    const urls = publicRoutes
      .map(
        (r) => `  <url>
    <loc>${escapeXml(`${origin}${r.path === '/' ? '/' : r.path}`)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${r.changefreq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`
      )
      .join('\n');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
    );
  });

  app.get('/llms.txt', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const body = `# SCORE VAULT

> Online competitive exam preparation platform for Indian banking and government exam aspirants, offering full-length mock tests, sectional drills, previous year question papers (PYQs), and structured test passes.

## Entity & Official Details
- Brand Name: SCORE VAULT
- Legal Structure: Sole Proprietorship (Proprietor: Varijakshi K)
- Udyam Registration: UDYAM-KR-24-0085814 (NIC 85500 - Educational support services)
- Registered Address: 677/A, Sri Laxminarayana Nilaya, Near Nagalingeshwara Temple, KHB Colony, 2nd Stage, Vinoba Nagar, Shivamogga - 577204, Karnataka, India
- Support Email: scorevault47@gmail.com
- Independence Notice: SCORE VAULT is an independent private educational preparation platform and is not affiliated with SBI, IBPS, UPSC, or any government body.

## Exam Passes & Pricing (INR)
- [SBI Clerk Pass](${origin}/passes): ₹499 (Single Exam, 180 Days Validity) — Complete SBI Clerk Prelims & Mains Full-Length Mocks, Sectional Tests, Previous Year Papers (PYQs), and detailed step-by-step solutions with performance analytics.
- [IBPS Clerk Pass](${origin}/passes): ₹499 (Single Exam, 180 Days Validity) — Complete IBPS Clerk Prelims & Mains Full-Length Mocks, Sectional Tests, Previous Year Papers (PYQs), and detailed step-by-step solutions with performance analytics.
- [SBI PO & IBPS PO Pass](${origin}/passes): ₹999 (Multiple Exam, 180 Days Validity) — Complete SBI PO & IBPS PO Prelims + Mains Full-Length Mocks, High-Level Sectional & DI/Reasoning Tests, PO Previous Year Papers (PYQs), and instant analytics.
- [Banking All-in-One Combo](${origin}/passes): ₹1,499 (Combo, 365 Days Validity) — Full access to SBI Clerk, IBPS Clerk, SBI PO & IBPS PO test series, all Prelims & Mains Full-Length, Sectional & PYQ papers, and 1-year validity.

## Public Indexable Routes
- [Home](${origin}/): SCORE VAULT entry portal
- [Explore Tracks](${origin}/explore): Exam tracks and practice modes
- [All Competitive Exams](${origin}/exams): Directory of available exam test series and PYQs
- [SBI Clerk Tests & PYQs](${origin}/exams/sbi-clerk): SBI Clerk mock tests and previous year papers
- [SBI Clerk PYQs](${origin}/exams/sbi-clerk/pyq): Direct access to SBI Clerk previous year question papers
- [IBPS Clerk Tests & PYQs](${origin}/exams/ibps-clerk): IBPS Clerk mock tests and previous year papers
- [SBI PO Tests & PYQs](${origin}/exams/sbi-po): SBI PO mock tests and previous year papers
- [IBPS PO Tests & PYQs](${origin}/exams/ibps-po): IBPS PO mock tests and previous year papers
- [UPSC CSE Tests & PYQs](${origin}/exams/upsc-cse): UPSC CSE mock tests and previous year papers
- [Courses & Passes](${origin}/passes): Fixed INR exam passes and inclusions
- [Exam Calendar](${origin}/planner): Upcoming exam schedules and notifications
- [About Us](${origin}/legal/about): Platform overview and proprietor information
- [Contact Us](${origin}/legal/contact): Support email and Shivamogga registered office address
- [Terms & Conditions](${origin}/legal/terms): Platform usage terms
- [Privacy Policy](${origin}/legal/privacy): Data privacy and protection policy
- [Refund & Cancellation Policy](${origin}/legal/refund): Digital pass refund terms
- [Disclaimer](${origin}/legal/disclaimer): Non-affiliation and educational disclaimer
- [Grievance Redressal](${origin}/legal/grievance): Grievance contact and escalation timeline
`;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(body);
  });

  // ---------------------------------------------------------------------------
  // 5. Mount Vite Dev Middlewares OR Production Static Bundle
  // ---------------------------------------------------------------------------
  // Always serve /sw.js with no-cache so service worker updates apply immediately
  app.use('/sw.js', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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
    app.use(
      express.static(distDir, {
        maxAge: '7d',
        etag: true,
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (
            filePath.includes(`${path.sep}assets${path.sep}`) &&
            /-[a-zA-Z0-9_-]{6,}\.(js|css|woff2?|svg|png|webp)$/i.test(filePath)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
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
    console.log(`ScoreVault full-stack server running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, closing ScoreVault server cleanly...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

void startServer();
