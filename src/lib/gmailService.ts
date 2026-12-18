import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase';
import { SCORE_VAULT_BUSINESS } from '../data/scoreVaultCatalog';

const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const GMAIL_SEND_ENDPOINT = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const GMAIL_OAUTH_APP_NAME = 'scorevault_gmail_oauth';

// Strictly in-memory OAuth access token cache (never stored in localStorage or sessionStorage)
let cachedGmailAccessToken: string | null = null;
let cachedGmailEmail: string | null = null;
let cachedGmailOwnerUid: string | null = null;

type GmailAuthListener = (state: { connected: boolean; email: string | null }) => void;
const gmailAuthListeners = new Set<GmailAuthListener>();

function notifyGmailAuthListeners() {
  const snapshot = {
    connected: Boolean(cachedGmailAccessToken),
    email: cachedGmailEmail,
  };
  for (const listener of gmailAuthListeners) {
    listener(snapshot);
  }
}

async function getIsolatedGmailAuth() {
  const existing = getApps().find((a) => a.name === GMAIL_OAUTH_APP_NAME);
  const gmailApp = existing ?? initializeApp(firebaseConfig, GMAIL_OAUTH_APP_NAME);
  const gmailAuth = getAuth(gmailApp);
  gmailAuth.useDeviceLanguage();
  await setPersistence(gmailAuth, inMemoryPersistence).catch(() => {});
  return gmailAuth;
}

// Clear in-memory Gmail token whenever primary Firebase Auth signs out or switches user
onAuthStateChanged(auth, (user) => {
  const nextUid = user?.uid || null;
  const uidChanged = Boolean(cachedGmailOwnerUid) && nextUid !== cachedGmailOwnerUid;
  if ((!user || uidChanged) && (cachedGmailAccessToken || cachedGmailEmail)) {
    cachedGmailAccessToken = null;
    cachedGmailEmail = null;
    cachedGmailOwnerUid = null;
    notifyGmailAuthListeners();
  }
});

export function subscribeGmailAuth(listener: GmailAuthListener): () => void {
  gmailAuthListeners.add(listener);
  listener({
    connected: Boolean(cachedGmailAccessToken),
    email: cachedGmailEmail,
  });
  return () => {
    gmailAuthListeners.delete(listener);
  };
}

export function getGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function getGmailConnectedEmail(): string | null {
  return cachedGmailEmail;
}

export function disconnectGmail(): void {
  cachedGmailAccessToken = null;
  cachedGmailEmail = null;
  cachedGmailOwnerUid = null;
  notifyGmailAuthListeners();
}

export class GmailApiError extends Error {
  status: number;
  requiresReconnect: boolean;

  constructor(message: string, status: number, requiresReconnect = false) {
    super(message);
    this.name = 'GmailApiError';
    this.status = status;
    this.requiresReconnect = requiresReconnect;
  }
}

export async function connectGmail(): Promise<{
  accessToken: string;
  email: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SEND_SCOPE);
  provider.setCustomParameters({
    include_granted_scopes: 'true',
    prompt: 'select_account',
  });

  const gmailAuth = await getIsolatedGmailAuth();
  try {
    const result = await signInWithPopup(gmailAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || '';
    const email = result.user.email || '';

    if (!accessToken) {
      throw new Error('Could not connect Gmail. Please try signing in again and allow Gmail send access.');
    }

    cachedGmailAccessToken = accessToken;
    cachedGmailEmail = email || 'Connected Gmail Account';
    cachedGmailOwnerUid = auth.currentUser?.uid || null;
    notifyGmailAuthListeners();

    return { accessToken, email: cachedGmailEmail };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code)
        : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error(
        'Google sign-in popup was closed before completing Gmail authorization. Please try again.'
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      throw new Error(
        `This domain (${host}) is not authorized for Google Sign-In in Firebase Authentication.`
      );
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Google Sign-In is not enabled in Firebase Authentication providers yet.'
      );
    }
    throw err;
  } finally {
    await signOut(gmailAuth).catch(() => {});
  }
}

function encodeUtf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeaderUtf8(value: string): string {
  const cleaned = value.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(cleaned)) {
    return cleaned;
  }
  const bytes = new TextEncoder().encode(cleaned);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function isValidEmailAddress(email: string): boolean {
  const trimmed = email.trim();
  return !/[\s,;<>]/.test(trimmed) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export interface SendGmailMessageInput {
  to: string;
  subject: string;
  textBody: string;
}

export interface SendGmailMessageResult {
  id: string;
  threadId?: string;
}

export async function sendGmailMessage(
  input: SendGmailMessageInput
): Promise<SendGmailMessageResult> {
  const to = input.to.replace(/[\r\n]+/g, '').trim();
  const subject = input.subject.replace(/[\r\n]+/g, ' ').trim();
  const textBody = input.textBody.trim();

  if (!isValidEmailAddress(to)) {
    throw new Error('Please enter a single valid recipient email address.');
  }
  if (!subject) {
    throw new Error('Email subject cannot be empty.');
  }
  if (!textBody) {
    throw new Error('Email message body cannot be empty.');
  }

  let token = cachedGmailAccessToken;
  if (!token) {
    const authRes = await connectGmail();
    token = authRes.accessToken;
  }

  // Strictly single-recipient To header (no Cc, Bcc, or other recipients' details)
  const headers = [
    `To: ${to}`,
    `Subject: ${encodeMimeHeaderUtf8(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];

  const rawMime = `${headers.join('\r\n')}\r\n\r\n${textBody}`;
  const raw = encodeUtf8ToBase64Url(rawMime);

  const res = await fetch(GMAIL_SEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }

  if (!res.ok) {
    const errObj = (json.error || {}) as { message?: string };
    const rawMsg = errObj.message || `Gmail request failed (${res.status})`;
    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) {
        disconnectGmail();
      }
      throw new GmailApiError(
        res.status === 401
          ? 'Your Gmail session expired. Please reconnect Gmail and try again.'
          : rawMsg,
        res.status,
        true
      );
    }
    throw new GmailApiError(rawMsg, res.status, false);
  }

  return {
    id: String(json.id || ''),
    threadId: json.threadId ? String(json.threadId) : undefined,
  };
}

// ---------------------------------------------------------------------------
// Minimal, Private Confirmation Emails (no extra clutter or third-party data)
// ---------------------------------------------------------------------------

function safeRecipientFirstName(rawName: string, fallback: string): string {
  const cleaned = rawName.trim();
  if (!cleaned || cleaned.includes('@')) return fallback;
  return cleaned;
}

export function buildCourseEnrollmentReceiptEmail(params: {
  recipientName: string;
  recipientEmail: string;
  courseTitle: string;
  amountINR: number;
  paymentId: string;
  validUntilLabel: string;
  scopeSummary?: string;
}): SendGmailMessageInput {
  const name = safeRecipientFirstName(params.recipientName, 'Student');
  const amountText = `₹${Math.max(0, Math.round(params.amountINR)).toLocaleString('en-IN')}`;

  const body = [
    `Hi ${name},`,
    '',
    `Your ${params.courseTitle} access is active.`,
    `Amount: ${amountText}`,
    `Valid until: ${params.validUntilLabel}`,
    `Receipt ID: ${params.paymentId}`,
    '',
    `— ${SCORE_VAULT_BUSINESS.brandName}`,
  ].join('\n');

  return {
    to: params.recipientEmail.trim(),
    subject: `${params.courseTitle} Confirmation`,
    textBody: body,
  };
}

export function buildVaultSupportReceiptEmail(params: {
  recipientName: string;
  recipientEmail: string;
  amountINR: number;
  tierLabel: string;
  paymentId: string;
}): SendGmailMessageInput {
  const name = safeRecipientFirstName(params.recipientName, 'Supporter');
  const amountText = `₹${Math.max(0, Math.round(params.amountINR)).toLocaleString('en-IN')}`;

  const body = [
    `Hi ${name},`,
    '',
    `Thank you for your contribution of ${amountText}.`,
    `Receipt ID: ${params.paymentId}`,
    '',
    `— ${SCORE_VAULT_BUSINESS.brandName}`,
  ].join('\n');

  return {
    to: params.recipientEmail.trim(),
    subject: `Contribution Confirmation (${amountText})`,
    textBody: body,
  };
}

export function buildPaymentReceiptEmail(params: {
  recipientName: string;
  recipientEmail: string;
  itemTitle: string;
  amountINR: number;
  paymentId: string;
  statusLabel: string;
  dateLabel: string;
}): SendGmailMessageInput {
  const name = safeRecipientFirstName(params.recipientName, 'Student');
  const amountText = `₹${Math.max(0, Math.round(params.amountINR)).toLocaleString('en-IN')}`;

  const body = [
    `Hi ${name},`,
    '',
    `Item: ${params.itemTitle}`,
    `Amount: ${amountText}`,
    `Status: ${params.statusLabel}`,
    `Date: ${params.dateLabel}`,
    `Receipt ID: ${params.paymentId}`,
    '',
    `— ${SCORE_VAULT_BUSINESS.brandName}`,
  ].join('\n');

  return {
    to: params.recipientEmail.trim(),
    subject: `Payment Confirmation — ${params.itemTitle}`,
    textBody: body,
  };
}
