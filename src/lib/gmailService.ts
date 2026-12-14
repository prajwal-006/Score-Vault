import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
} from 'firebase/auth';
import { auth } from './firebase';
import { SCORE_VAULT_BUSINESS } from '../data/scoreVaultCatalog';

const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const GMAIL_SEND_ENDPOINT = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

// Strictly in-memory OAuth access token cache (never stored in localStorage or sessionStorage)
let cachedGmailAccessToken: string | null = null;
let cachedGmailEmail: string | null = null;
let isConnectingGmail = false;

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

// Clear in-memory Gmail token whenever Firebase Auth signs out
onAuthStateChanged(auth, (user) => {
  if (!user && !isConnectingGmail) {
    if (cachedGmailAccessToken || cachedGmailEmail) {
      cachedGmailAccessToken = null;
      cachedGmailEmail = null;
      notifyGmailAuthListeners();
    }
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

  isConnectingGmail = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || '';
    const email = result.user.email || '';

    if (!accessToken) {
      throw new Error('Could not connect Gmail. Please try signing in again and allow Gmail send access.');
    }

    cachedGmailAccessToken = accessToken;
    cachedGmailEmail = email || 'Connected Gmail Account';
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
    throw err;
  } finally {
    isConnectingGmail = false;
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
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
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
  const to = input.to.trim();
  const subject = input.subject.replace(/[\r\n]+/g, ' ').trim();
  const textBody = input.textBody.trim();

  if (!isValidEmailAddress(to)) {
    throw new Error('Please enter a valid recipient email address.');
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
// SCORE VAULT Compliant Receipt & Confirmation Email Templates
// ---------------------------------------------------------------------------

function buildScoreVaultFooter(): string {
  return [
    '------------------------------------------------------------',
    `${SCORE_VAULT_BUSINESS.brandName} — ${SCORE_VAULT_BUSINESS.legalEntityLine}`,
    `Udyam Registration: ${SCORE_VAULT_BUSINESS.udyamNumber} (${SCORE_VAULT_BUSINESS.nicCode})`,
    `Address: ${SCORE_VAULT_BUSINESS.address}`,
    `Official Support Email: ${SCORE_VAULT_BUSINESS.supportEmail}`,
  ].join('\n');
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
  const name = params.recipientName.trim() || 'Student';
  const amountText = `₹${Math.max(0, Math.round(params.amountINR)).toLocaleString('en-IN')}`;
  const issuedOn = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const body = [
    `Dear ${name},`,
    '',
    `Thank you for enrolling with ${SCORE_VAULT_BUSINESS.brandName}. Your course access confirmation and payment receipt details are below:`,
    '',
    `Course / Pass: ${params.courseTitle}`,
    ...(params.scopeSummary ? [`Coverage: ${params.scopeSummary}`] : []),
    `Amount Paid: ${amountText} (INR)`,
    `Payment / Receipt ID: ${params.paymentId}`,
    `Access Valid Until: ${params.validUntilLabel}`,
    `Receipt Generated On: ${issuedOn}`,
    '',
    'For billing assistance, refund inquiries, or study support, contact us at ' +
      `${SCORE_VAULT_BUSINESS.supportEmail}.`,
    '',
    buildScoreVaultFooter(),
  ].join('\n');

  return {
    to: params.recipientEmail.trim(),
    subject: `${SCORE_VAULT_BUSINESS.brandName} Enrollment Receipt — ${params.courseTitle}`,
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
  const name = params.recipientName.trim() || 'Supporter';
  const amountText = `₹${Math.max(0, Math.round(params.amountINR)).toLocaleString('en-IN')}`;
  const issuedOn = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const body = [
    `Dear ${name},`,
    '',
    `Thank you for supporting ${SCORE_VAULT_BUSINESS.brandName}'s education initiative! Your contribution receipt details are below:`,
    '',
    `Contribution Amount: ${amountText} (INR)`,
    `Supporter Tier: ${params.tierLabel}`,
    `Payment / Receipt ID: ${params.paymentId}`,
    `Date & Time: ${issuedOn}`,
    '',
    'Your voluntary support helps keep study materials and mock tests accessible and reliable for banking & competitive exam aspirants across India.',
    '',
    buildScoreVaultFooter(),
  ].join('\n');

  return {
    to: params.recipientEmail.trim(),
    subject: `${SCORE_VAULT_BUSINESS.brandName} Contribution Confirmation (${amountText})`,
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
  const name = params.recipientName.trim() || 'Student';
  const amountText = `₹${Math.max(0, Math.round(params.amountINR)).toLocaleString('en-IN')}`;

  const body = [
    `Dear ${name},`,
    '',
    `Here is your official ${SCORE_VAULT_BUSINESS.brandName} transaction confirmation:`,
    '',
    `Item: ${params.itemTitle}`,
    `Amount: ${amountText} (INR)`,
    `Status: ${params.statusLabel}`,
    `Transaction / Receipt ID: ${params.paymentId}`,
    `Transaction Date: ${params.dateLabel}`,
    '',
    `If you have any questions regarding this transaction, please reach out to ${SCORE_VAULT_BUSINESS.supportEmail}.`,
    '',
    buildScoreVaultFooter(),
  ].join('\n');

  return {
    to: params.recipientEmail.trim(),
    subject: `${SCORE_VAULT_BUSINESS.brandName} Payment Confirmation — ${params.itemTitle}`,
    textBody: body,
  };
}
