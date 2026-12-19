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
import nodemailer from 'nodemailer';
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
  return process.env.ENFORCE_APP_CHECK === 'true';
}

function getRecaptchaProvider(): 'enterprise' | 'v3' {
  return process.env.VITE_RECAPTCHA_PROVIDER?.trim().toLowerCase() === 'v3' ? 'v3' : 'enterprise';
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
  limit: 40,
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
      domain: (process.env.PUBLIC_SITE_URL || 'https://scorevault.web.app').replace(/^https?:\/\//i, ''),
      razorpayConfigured: isRazorpayConfigured(),
      aiConfigured: Boolean(getGeminiClient()),
      appCheckConfigured: Boolean(
        process.env.VITE_RECAPTCHA_SITE_KEY?.trim() ||
          (firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey?.trim()
      ),
      appCheckEnforced: isAppCheckEnforced(),
      recaptchaProvider: getRecaptchaProvider(),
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
      const existingUser = await fetchFirestoreDocAsCaller('users', user.uid, user.rawToken);
      const existingValidMs = existingUser?.validUntil
        ? Date.parse(String(existingUser.validUntil)) || 0
        : 0;
      const baseMs = existingValidMs > nowMs ? existingValidMs : nowMs;
      const periodEndMs = baseMs + plan.validityDays * 24 * 60 * 60 * 1000;
      const expiresIso = new Date(periodEndMs).toISOString();
      const safeSubId = sanitizeIdForFirestore(razorpaySubscriptionId, 'sub');
      const safePayId = sanitizeIdForFirestore(razorpayPaymentId, 'pay');

      const writes: Array<Record<string, unknown>> = [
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
    const safeTitle = pending?.title || String(body.title || 'Score Vault Unlock').slice(0, 100);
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
        const expiresMs = nowMs + validityDays * 24 * 60 * 60 * 1000;
        const expiresIso = new Date(expiresMs).toISOString();
        const scope = body.passConfig.accessScope?.isAllAccess
          ? { isAllAccess: true, allowedCategories: [], allowedExams: [] }
          : {
              isAllAccess: false,
              allowedCategories: (body.passConfig.accessScope?.allowedCategories || []).slice(0, 12),
              allowedExams: (body.passConfig.accessScope?.allowedExams || []).slice(0, 50),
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
          const userSnap = await adminDb.doc(`users/${caller.uid}`).get().catch(() => null);
          const existingData = userSnap?.exists ? userSnap.data() : null;
          const prevExpiry = existingData?.validUntil?.toMillis ? existingData.validUntil.toMillis() : 0;
          const isPrevActive = prevExpiry > nowMs;
          const nextValidUntilMs = prevExpiry > expiresMs ? prevExpiry : expiresMs;
          const nextHasAllAccess =
            scope.isAllAccess || Boolean(isPrevActive && existingData?.hasAllAccessPass === true);
          await adminDb.doc(`users/${caller.uid}`).set(
            {
              activePassPlanId: cleanPlanId,
              activePassName: cleanPlanTitle,
              validUntil: new Date(nextValidUntilMs),
              lastPassId: paymentId,
              hasAllAccessPass: nextHasAllAccess,
              updatedAt: new Date(nowMs),
            },
            { merge: true }
          );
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

          const existingUser = await fetchFirestoreDocAsCaller('users', caller.uid, caller.rawToken);
          if (existingUser) {
            const existingValidMs = existingUser.validUntil
              ? Date.parse(String(existingUser.validUntil)) || 0
              : 0;
            const isExistingActive = existingValidMs > nowMs;
            const extendedValidIso = new Date(
              (isExistingActive ? existingValidMs : nowMs) + validityDays * 24 * 60 * 60 * 1000
            ).toISOString();
            const nextHasAllAccess =
              scope.isAllAccess || Boolean(isExistingActive && existingUser.hasAllAccessPass === true);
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
                  validUntil: { timestampValue: extendedValidIso },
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

    const displayRecipientName =
      params.donorName.trim() && !params.donorName.includes('@')
        ? params.donorName.trim()
        : 'Supporter';
    const safeName = escapeHtmlServer(displayRecipientName);
    const safeReceipt = escapeHtmlServer(params.receiptId);
    const safeMessage = escapeHtmlServer(params.message);
    const formattedAmount = `₹${params.amountInr.toLocaleString('en-IN')}`;
    const subject = `Contribution Confirmation (${formattedAmount})`;

    const textBody = [
      `Hi ${displayRecipientName},`,
      '',
      `Thank you for your contribution of ${formattedAmount}.`,
      '',
      `Receipt ID: ${params.receiptId}`,
      `Date (IST): ${formattedTimestamp}`,
      ...(params.message ? [`Note: ${params.message}`] : []),
      '',
      '— Score Vault',
    ].join('\n');

    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 20px; color: #0F172A; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px;">
        <p style="margin: 0 0 12px; font-size: 14px;">Hi ${safeName},</p>
        <p style="margin: 0 0 16px; font-size: 14px; color: #334155;">
          Thank you for your contribution of <strong>${formattedAmount}</strong>.
        </p>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; background: #F8FAFC; border-radius: 8px; overflow: hidden;">
          <tr>
            <td style="padding: 8px 12px; color: #64748B; border-bottom: 1px solid #E2E8F0;">Receipt ID</td>
            <td style="padding: 8px 12px; font-weight: 700; text-align: right; border-bottom: 1px solid #E2E8F0; font-family: monospace;">${safeReceipt}</td>
          </tr>
          <tr>
            <td style="padding: 8px 12px; color: #64748B;${params.message ? ' border-bottom: 1px solid #E2E8F0;' : ''}">Date (IST)</td>
            <td style="padding: 8px 12px; font-weight: 600; text-align: right;${params.message ? ' border-bottom: 1px solid #E2E8F0;' : ''}">${escapeHtmlServer(formattedTimestamp)}</td>
          </tr>
          ${
            params.message
              ? `<tr><td style="padding: 8px 12px; color: #64748B;">Note</td><td style="padding: 8px 12px; text-align: right;">${safeMessage}</td></tr>`
              : ''
          }
        </table>
        <p style="margin: 16px 0 0; font-size: 12px; color: #64748B;">— Score Vault</p>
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
      note: 'Donation recorded! Email receipts are disabled until SMTP or Resend is configured on the server.',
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

    const mapsApiKey = (
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      ''
    ).trim();

    let googleQuotaExceeded = false;

    if (mapsApiKey) {
      try {
        const gController = new AbortController();
        const gTimer = setTimeout(() => gController.abort(), 3500);
        try {
          const gResp = await fetch(
            `https://www.googleapis.com/geolocation/v1/geolocate?key=${encodeURIComponent(mapsApiKey)}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
              },
              body: JSON.stringify({ considerIp: true }),
              signal: gController.signal,
            }
          );
          if (gResp.status === 429) {
            googleQuotaExceeded = true;
          } else if (gResp.ok) {
            const gData = (await gResp.json().catch(() => ({}))) as {
              location?: { lat?: number; lng?: number };
              accuracy?: number;
            };
            const gLat = Number(gData.location?.lat);
            const gLng = Number(gData.location?.lng);
            if (
              Number.isFinite(gLat) &&
              Number.isFinite(gLng) &&
              (gLat !== 0 || gLng !== 0)
            ) {
              res.json({
                lat: Number(gLat.toFixed(6)),
                lng: Number(gLng.toFixed(6)),
                accuracyMeters: Math.max(
                  1,
                  Math.min(100000, Math.round(Number(gData.accuracy) || 1500))
                ),
                source: 'google_geolocation',
              });
              return;
            }
          }
        } finally {
          clearTimeout(gTimer);
        }
      } catch {
        // Fall through to IP geolocation providers
      }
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

        const localizationInstruction = `You are a native ${langName} UX writer and competitive-exam localization specialist for Score Vault, an Indian mock-test platform (UPSC, SSC, Banking, Defence).
Translate the given JSON array of English UI labels, buttons, motivational exam phrases, and questions into natural, idiomatic ${langName} written strictly in native ${langName} script.

CRITICAL LOCALIZATION RULES:
1. Translate by MEANING and USER INTENT — NEVER do awkward literal word-for-word translation. Every button or heading must sound completely natural, clear, and meaningful to a native ${langName} speaker taking competitive exams.
2. For energizing / gamified competitive-exam phrases (e.g., "Are you ready for war?", "Enter the Arena", "Start Battle", "Battle Report", "Sparring Mode", "Fuel the Education Revolution"), transcreate them into inspiring, dignified, idiomatic ${langName} phrases that carry the exact competitive spirit without sounding strange or robotic.
3. Keep button labels crisp and compact so they fit cleanly on UI buttons.
4. Keep official exam acronyms, codes, handles, numbers, currency symbols (₹), and brand names intact (e.g., Score Vault, UPSC, SSC, IBPS, SBI, RBI, OMR, CBT, QCAB, CSAT, GS, AI, UPI).
5. Never translate the exact words "Settings" or "Change Language" — return them unchanged if they appear.
6. Return ONLY a JSON array of strings with the EXACT SAME LENGTH and order as the input array.`;

        await Promise.all(
          aiBatches.map(async (batchIndices) => {
            const batchPayload = batchIndices.map((idx) => texts[idx]);
            const modelSequence = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

            for (const modelName of modelSequence) {
              try {
                const interaction = await ai.interactions.create({
                  model: modelName,
                  input: JSON.stringify(batchPayload),
                  system_instruction: localizationInstruction,
                  ...(modelName === 'gemini-4-hydrogen'
                    ? { generation_config: { thinking_level: 'low' as const } }
                    : {}),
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
                    const tr = rawTr || texts[idx];
                    translations[idx] = tr;
                    saveCache(texts[idx], tr);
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

  const DEFAULT_MASTER_SHEET_TABS = [
    'SBI_Clerk',
    'IBPS_PO',
    'UPSC_Prelims',
    'SSC_CGL',
    'Active_Recall',
  ];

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
      const results = await Promise.all(
        tabsToFetch.map(async (tabName) => {
          const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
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
        description: `${label} for Score Vault (Sole Proprietorship — Proprietor: Varijakshi K, Shivamogga, Karnataka).`,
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

  const injectServerSeoIntoHtml = (html: string, reqPath: string): string => {
    const seo = resolveServerSeoForPath(reqPath);
    const canonicalBase = 'https://scorevault.web.app';
    const canonicalUrl = `${canonicalBase}${seo.canonicalPath === '/' ? '/' : seo.canonicalPath}`;
    const robotsContent = seo.noIndex
      ? 'noindex, nofollow'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
    const safeTitle = escapeHtmlAttr(seo.title);
    const safeDesc = escapeHtmlAttr(seo.description);
    const safeCanon = escapeHtmlAttr(canonicalUrl);
    const safeHeading = escapeHtmlAttr(seo.heading);

    return html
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
      .replace(
        /<h1>[\s\S]*?<\/h1>/i,
        `<h1>${safeHeading}</h1>`
      );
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
      'Allow: /about',
      'Allow: /privacy',
      'Allow: /terms',
      'Allow: /refunds',
      'Allow: /legal/',
      'Allow: /llms.txt',
      'Allow: /llms-full.txt',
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
      .map((ua, idx) =>
        `User-agent: ${ua}\n${idx === 0 ? allowRules : 'Allow: /'}\n${disallowRules}`
      )
      .join('\n\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      `# Score Vault — Search & AI Crawler Access Policy\n${blocks}\n\nSitemap: ${origin}/sitemap.xml\n# LLMs Summary: ${origin}/llms.txt\n# Extended AI Reference: ${origin}/llms-full.txt\n`
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const distSitemapPath = path.resolve(__dirname, 'dist', 'sitemap.xml');
    const publicSitemapPath = path.resolve(__dirname, 'public', 'sitemap.xml');
    const sourcePath = fs.existsSync(distSitemapPath)
      ? distSitemapPath
      : fs.existsSync(publicSitemapPath)
      ? publicSitemapPath
      : null;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    if (sourcePath) {
      const rawXml = fs.readFileSync(sourcePath, 'utf8');
      const finalXml =
        origin === 'https://scorevault.web.app'
          ? rawXml
          : rawXml.replace(/https:\/\/scorevault\.web\.app/g, origin);
      res.send(finalXml);
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const fallbackRoutes = [
      { path: '/', changefreq: 'daily', priority: '1.0' },
      { path: '/explore', changefreq: 'weekly', priority: '0.9' },
      { path: '/exams', changefreq: 'daily', priority: '0.95' },
      { path: '/active-recall', changefreq: 'weekly', priority: '0.82' },
      { path: '/pricing', changefreq: 'weekly', priority: '0.95' },
      { path: '/passes', changefreq: 'weekly', priority: '0.95' },
      { path: '/rivals', changefreq: 'daily', priority: '0.85' },
    ];
    const urls = fallbackRoutes
      .map(
        (r) => `  <url>\n    <loc>${origin}${r.path}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${r.changefreq}</changefreq>\n    <priority>${r.priority}</priority>\n  </url>`
      )
      .join('\n');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
    );
  });

  const serveLlmsFile = (filename: string) => (req: Request, res: Response) => {
    const origin = resolvePublicOrigin(req);
    const distFile = path.resolve(__dirname, 'dist', filename);
    const publicFile = path.resolve(__dirname, 'public', filename);
    const targetPath = fs.existsSync(distFile) ? distFile : publicFile;
    if (!fs.existsSync(targetPath)) {
      res.status(404).type('text/plain').send('Not found');
      return;
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    const body =
      origin === 'https://scorevault.web.app'
        ? raw
        : raw.replace(/https:\/\/scorevault\.web\.app/g, origin);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(body);
  };

  app.get('/llms.txt', serveLlmsFile('llms.txt'));
  app.get('/llms-full.txt', serveLlmsFile('llms-full.txt'));

  // ---------------------------------------------------------------------------
  // 5. Mount Vite Dev Middlewares OR Production Static Bundle
  // ---------------------------------------------------------------------------
  // Always serve /sw.js with no-cache so service worker updates apply immediately
  app.use('/sw.js', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  // Attach X-Robots-Tag & llms.txt Link discovery headers on HTML page navigations
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.method === 'GET' &&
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
      res.setHeader('Link', `<${origin}/llms.txt>; rel="alternate"; type="text/plain"`);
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
        res.send(injectServerSeoIntoHtml(cachedDistHtml, req.path));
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
