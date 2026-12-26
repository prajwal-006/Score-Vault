import {
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase';
import {
  groupSubExamsBySharedPrefix,
  splitFlowPath,
  splitSubExamAndStage,
} from './testDisplayState';

/**
 * Sole authorized Google Workspace owner account for ALL Score Vault
 * Google Drive folders and Google Sheets.
 */
export const REQUIRED_WORKSPACE_OWNER_EMAIL = 'scorevault47@gmail.com';
export const CO_OWNER_EMAIL = 'prajwal.gkvk@gmail.com';
export const ACTIVE_FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_CONSOLE_OVERVIEW_URL = `https://console.firebase.google.com/project/${encodeURIComponent(ACTIVE_FIREBASE_PROJECT_ID)}/overview`;
export const GOOGLE_OAUTH_CONSENT_FIX_URL =
  `https://console.cloud.google.com/apis/credentials/consent?project=${encodeURIComponent(ACTIVE_FIREBASE_PROJECT_ID)}`;
export const GOOGLE_APIS_LIBRARY_URL =
  `https://console.cloud.google.com/apis/library?project=${encodeURIComponent(ACTIVE_FIREBASE_PROJECT_ID)}`;

/**
 * Approved Google Workspace scopes for linking existing Sheets/Drive folders
 * and creating new exam Sheets & image folders directly inside scorevault47@gmail.com.
 */
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

export const EXAM_SHEET_SCHEMA_HEADERS = [
  'category', 'domain', 'body', 'exam', 'section',
  'sectionOrder', 'sectionDurationMins', 'sectionLockOneWay',
  'testId', 'testTitle', 'questionOrder', 'passageId',
  'isFree', 'isVisible', 'unlockDate', 'durationMins',
  'positiveMarks', 'negativeMarks', 'difficulty', 'badgeText',
  'topic', 'prompt', 'promptAltLang', 'tableData', 'imageUrl',
  'optionA', 'optionB', 'optionC', 'optionD',
  'optionAAlt', 'optionBAlt', 'optionCAlt', 'optionDAlt',
  'correctIndex', 'explanation', 'shortcutTip',
] as const;

/**
 * Simple plain-English headers used for every new separate exam Google Sheet.
 * All names match the server parser's built-in aliases cleanly.
 */
export const EXAM_CATALOG_HEADERS = [
  'Category', 'Exam', 'Sub-Exam', 'Stage', 'Division',
  'Test ID', 'Test Name', 'Sheet Tab Name', 'Access', 'Display Order', 'Status',
] as const;

export const SIMPLE_EXAM_SHEET_HEADERS = [
  'Test ID', 'Test Name', 'Section', 'Q No', 'Passage ID',
  'Access', 'Visible', 'Unlock Date', 'Section Lock', 'Difficulty',
  'Badge', 'Topic', 'Question', 'Table', 'Image',
  'Option A', 'Option B', 'Option C', 'Option D',
  'Answer', 'Solution', 'Tip',
] as const;

export const REQUIRED_EXAM_SHEET_HEADERS = [
  'Test ID', 'Test Name', 'Section', 'Q No', 'Question',
  'Option A', 'Option B', 'Option C', 'Option D', 'Answer',
] as const;

export interface WorkspaceDriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface CreatedExamWorkspaceBundle {
  examKey: string;
  label: string;
  sheetId: string;
  sheetTitle: string;
  sheetUrl: string;
  tabName: string;
  docId?: string;
  docTitle?: string;
  docUrl?: string;
  folderId: string;
  folderName: string;
  folderUrl: string;
  imagesFolderId?: string;
  imagesFolderUrl?: string;
  sharedPublicRead: boolean;
}

export interface ExamBlueprintDocInput {
  description?: string;
  durationMinutes?: number;
  positiveMarks?: number;
  negativeMarks?: number;
  passPercentage?: number;
  sections?: Array<{
    name: string;
    minutes: number;
    questionCount: number;
    topics: string[];
  }>;
  flow?: string[];
  rules?: string[];
  geminiPrompt?: string;
  questions?: Array<{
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
  }>;
}

export interface MasterWorkspaceBundle {
  sheetId: string;
  sheetUrl: string;
  sheetTitle: string;
  folderId: string;
  folderUrl: string;
  folderName: string;
  createdSheet: boolean;
  createdFolder: boolean;
  sharedPublicRead: boolean;
}

export interface LinkedExamWorkspaceResult extends CreatedExamWorkspaceBundle {
  storageMode: 'master_tab' | 'dedicated_sheet';
  reusedTab?: boolean;
  reusedFolder?: boolean;
}

export class WorkspaceAuthExpiredError extends Error {
  constructor(message = 'Your Google Drive & Sheets session expired. Please reconnect your account.') {
    super(message);
    this.name = 'WorkspaceAuthExpiredError';
  }
}

// Non-secret preference key storing ONLY the linked owner email hint (never OAuth tokens or secrets).
const LINKED_OWNER_STORAGE_KEY = 'sv_ws_linked_owner_email';

// Strict in-memory token cache (never stored in localStorage / sessionStorage)
let cachedWorkspaceToken: string | null = null;
let cachedWorkspaceEmail: string | null = null;
let isConnectingWorkspace = false;
let authListenerAttached = false;
let lastObservedAuthUid: string | null = null;
let forceConsentOnNextConnect = false;

function readPersistedLinkedEmail(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = (window.localStorage.getItem(LINKED_OWNER_STORAGE_KEY) || '').trim().toLowerCase();
    return val === REQUIRED_WORKSPACE_OWNER_EMAIL ? REQUIRED_WORKSPACE_OWNER_EMAIL : null;
  } catch {
    return null;
  }
}

function writePersistedLinkedEmail(email: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (email && email.trim().toLowerCase() === REQUIRED_WORKSPACE_OWNER_EMAIL) {
      window.localStorage.setItem(LINKED_OWNER_STORAGE_KEY, REQUIRED_WORKSPACE_OWNER_EMAIL);
    } else {
      window.localStorage.removeItem(LINKED_OWNER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function isWorkspaceAccountLinked(): boolean {
  return Boolean(cachedWorkspaceEmail || readPersistedLinkedEmail());
}

export function getWorkspaceLinkedEmail(): string | null {
  return cachedWorkspaceEmail || readPersistedLinkedEmail();
}

export function markWorkspaceConsentNeeded(): void {
  forceConsentOnNextConnect = true;
}

type SessionListener = (state: { connected: boolean; email: string | null; linkedEmail: string | null }) => void;
const listeners = new Set<SessionListener>();

function emitSessionState() {
  const snapshot = {
    connected: Boolean(cachedWorkspaceToken),
    email: cachedWorkspaceEmail,
    linkedEmail: getWorkspaceLinkedEmail(),
  };
  listeners.forEach((fn) => fn(snapshot));
}

function ensureAuthListener() {
  if (authListenerAttached) return;
  authListenerAttached = true;
  lastObservedAuthUid = auth.currentUser?.uid || null;
  onAuthStateChanged(auth, (user: User | null) => {
    const nextUid = user?.uid || null;
    const wasSignedIn = lastObservedAuthUid !== null;
    lastObservedAuthUid = nextUid;
    // Only clear the ephemeral in-memory token on an actual sign-out transition,
    // never during initial auth hydration or transient null events.
    if (wasSignedIn && !nextUid && !isConnectingWorkspace) {
      cachedWorkspaceToken = null;
      cachedWorkspaceEmail = null;
      emitSessionState();
    }
  });
}

export function subscribeWorkspaceSession(listener: SessionListener): () => void {
  ensureAuthListener();
  listeners.add(listener);
  listener({
    connected: Boolean(cachedWorkspaceToken),
    email: cachedWorkspaceEmail,
    linkedEmail: getWorkspaceLinkedEmail(),
  });
  return () => {
    listeners.delete(listener);
  };
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceToken;
}

export function getWorkspaceConnectedEmail(): string | null {
  return cachedWorkspaceEmail;
}

export function disconnectGoogleWorkspace(clearPersistentLink = false): void {
  cachedWorkspaceToken = null;
  cachedWorkspaceEmail = null;
  if (clearPersistentLink) {
    forceConsentOnNextConnect = true;
    writePersistedLinkedEmail(null);
  }
  emitSessionState();
}

/**
 * Verifies the active Google Drive/Sheets token with a minimal read call.
 * Automatically clears stale/revoked tokens via googleApiFetch on 401/403.
 */
export async function verifyWorkspaceConnection(): Promise<{ email: string }> {
  assertWorkspaceOwnerSession();
  await googleApiFetch<{ files?: Array<{ id: string }> }>(
    'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)&supportsAllDrives=true&includeItemsFromAllDrives=true'
  );
  return { email: cachedWorkspaceEmail || REQUIRED_WORKSPACE_OWNER_EMAIL };
}

/**
 * Ensures the currently cached Workspace session belongs strictly to scorevault47@gmail.com.
 */
export function assertWorkspaceOwnerSession(): void {
  if (!cachedWorkspaceToken) {
    throw new WorkspaceAuthExpiredError(
      `Please connect ${REQUIRED_WORKSPACE_OWNER_EMAIL} to use Google Drive & Sheets.`
    );
  }
  const email = (cachedWorkspaceEmail || '').trim().toLowerCase();
  if (email !== REQUIRED_WORKSPACE_OWNER_EMAIL) {
    cachedWorkspaceToken = null;
    cachedWorkspaceEmail = null;
    emitSessionState();
    throw new Error(
      `Only ${REQUIRED_WORKSPACE_OWNER_EMAIL} is allowed for Google Drive & Sheets. Please sign in with ${REQUIRED_WORKSPACE_OWNER_EMAIL}.`
    );
  }
}

function formatWorkspaceAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const rawMessage = err instanceof Error ? err.message : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return `Google sign-in didn't finish. If Google showed "Error 403: access_denied" or "not completed verification", add ${REQUIRED_WORKSPACE_OWNER_EMAIL} under Test users in Google Cloud Console (project ${ACTIVE_FIREBASE_PROJECT_ID} → OAuth consent screen → Audience), then try again.`;
  }
  if (/access_denied|not completed the google verification|only be accessed by developer-approved testers/i.test(rawMessage)) {
    return `Google blocked access (Error 403). Add ${REQUIRED_WORKSPACE_OWNER_EMAIL} as a Test user in Google Cloud Console (project ${ACTIVE_FIREBASE_PROJECT_ID} → OAuth consent screen → Audience) and enable Google Drive & Sheets APIs, then retry.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google popup. Allow popups for this site and click Connect again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Domain "${host}" is not authorized in Firebase Authentication. Add it under Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In is not enabled in Firebase Console → Authentication → Sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting Google Workspace. Check your internet connection and retry.';
  }
  if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
    return 'Firebase Authentication configuration is missing or mismatched for this project.';
  }
  return rawMessage || 'Could not connect Google Drive & Sheets. Please try again.';
}

/**
 * Connects Google Workspace strictly for scorevault47@gmail.com.
 * Uses login_hint without forcing repeated consent screens when already linked.
 * Access token is cached strictly in memory; only the non-secret owner email hint persists.
 */
export async function connectGoogleWorkspace(
  _loginHint = REQUIRED_WORKSPACE_OWNER_EMAIL,
  options?: { forceConsent?: boolean }
): Promise<{
  email: string;
  accessToken: string;
}> {
  ensureAuthListener();
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const alreadyLinked = isWorkspaceAccountLinked();
  const shouldForceConsent = Boolean(options?.forceConsent || forceConsentOnNextConnect || !alreadyLinked);
  provider.setCustomParameters(
    shouldForceConsent
      ? {
          prompt: 'select_account consent',
          login_hint: REQUIRED_WORKSPACE_OWNER_EMAIL,
        }
      : {
          login_hint: REQUIRED_WORKSPACE_OWNER_EMAIL,
        }
  );

  isConnectingWorkspace = true;
  try {
    const currentEmail = (auth.currentUser?.email || '').trim().toLowerCase();
    let result;
    if (auth.currentUser && currentEmail === REQUIRED_WORKSPACE_OWNER_EMAIL) {
      try {
        result = await reauthenticateWithPopup(auth.currentUser, provider);
      } catch (reauthErr) {
        const reauthCode = (reauthErr as { code?: string })?.code || '';
        if (
          reauthCode === 'auth/popup-closed-by-user' ||
          reauthCode === 'auth/cancelled-popup-request' ||
          reauthCode === 'auth/popup-blocked'
        ) {
          throw reauthErr;
        }
        result = await signInWithPopup(auth, provider);
      }
    } else {
      result = await signInWithPopup(auth, provider);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      forceConsentOnNextConnect = true;
      throw new Error(
        'Could not obtain Google Drive & Sheets permission. Please try again and keep all requested checkboxes enabled.'
      );
    }
    const signedEmail = (result.user?.email || '').trim().toLowerCase();
    if (signedEmail !== REQUIRED_WORKSPACE_OWNER_EMAIL) {
      cachedWorkspaceToken = null;
      cachedWorkspaceEmail = null;
      forceConsentOnNextConnect = true;
      emitSessionState();
      throw new Error(
        `Wrong Google account (${signedEmail || 'unknown'}). Please reconnect strictly with ${REQUIRED_WORKSPACE_OWNER_EMAIL} so all Drive folders and Sheets stay inside ${REQUIRED_WORKSPACE_OWNER_EMAIL}.`
      );
    }
    cachedWorkspaceToken = credential.accessToken;
    cachedWorkspaceEmail = REQUIRED_WORKSPACE_OWNER_EMAIL;
    forceConsentOnNextConnect = false;
    writePersistedLinkedEmail(REQUIRED_WORKSPACE_OWNER_EMAIL);
    emitSessionState();
    return {
      email: REQUIRED_WORKSPACE_OWNER_EMAIL,
      accessToken: cachedWorkspaceToken,
    };
  } catch (err) {
    throw new Error(formatWorkspaceAuthError(err));
  } finally {
    isConnectingWorkspace = false;
  }
}

async function googleApiFetch<T>(
  url: string,
  options: RequestInit & { token?: string; timeoutMs?: number } = {}
): Promise<T> {
  if (!options.token) {
    assertWorkspaceOwnerSession();
  }
  const token = options.token || cachedWorkspaceToken;
  if (!token) {
    throw new WorkspaceAuthExpiredError();
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 12000);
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
    if (res.status === 401) {
      cachedWorkspaceToken = null;
      cachedWorkspaceEmail = null;
      emitSessionState();
      throw new WorkspaceAuthExpiredError();
    }
    if (!res.ok) {
      let detail = `Google API request failed (${res.status}).`;
      try {
        const errBody = await res.json();
        if (errBody?.error?.message) {
          detail = String(errBody.error.message);
        }
      } catch {
        // Keep generic message
      }
      if (res.status === 403) {
        if (/has not been used in project|is disabled/i.test(detail)) {
          throw new Error(
            `${detail} Enable Google Drive API and Google Sheets API in your Google Cloud Console, then retry.`
          );
        }
        if (/insufficient authentication scopes|insufficient permission/i.test(detail)) {
          forceConsentOnNextConnect = true;
          cachedWorkspaceToken = null;
          cachedWorkspaceEmail = null;
          emitSessionState();
          throw new WorkspaceAuthExpiredError(
            'Missing Drive/Sheets permissions. Please reconnect scorevault47@gmail.com and approve all checkboxes.'
          );
        }
      }
      throw new Error(detail);
    }
    if (res.status === 204) {
      return undefined as T;
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Google Drive/Sheets request timed out. Please check your internet and retry.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

function escapeDriveQueryValue(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function listDriveSpreadsheets(searchQuery = ''): Promise<WorkspaceDriveFile[]> {
  const parts = [
    "mimeType='application/vnd.google-apps.spreadsheet'",
    'trashed=false',
  ];
  const trimmed = searchQuery.trim();
  if (trimmed) {
    parts.push(`name contains '${escapeDriveQueryValue(trimmed)}'`);
  }
  const params = new URLSearchParams({
    q: parts.join(' and '),
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '40',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const data = await googleApiFetch<{ files?: WorkspaceDriveFile[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`
  );
  return Array.isArray(data?.files) ? data.files : [];
}

export async function listDriveFolders(searchQuery = ''): Promise<WorkspaceDriveFile[]> {
  const parts = [
    "mimeType='application/vnd.google-apps.folder'",
    'trashed=false',
  ];
  const trimmed = searchQuery.trim();
  if (trimmed) {
    parts.push(`name contains '${escapeDriveQueryValue(trimmed)}'`);
  }
  const params = new URLSearchParams({
    q: parts.join(' and '),
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '40',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const data = await googleApiFetch<{ files?: WorkspaceDriveFile[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`
  );
  return Array.isArray(data?.files) ? data.files : [];
}

async function grantAnyoneReadPermission(fileId: string): Promise<void> {
  await googleApiFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'anyone',
        role: 'reader',
      }),
    }
  );
}

export function extractDriveOrSheetId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const sheetMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (sheetMatch?.[1]) return sheetMatch[1];
  const docMatch = trimmed.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  if (docMatch?.[1]) return docMatch[1];
  const slidesMatch = trimmed.match(/\/presentation\/d\/([a-zA-Z0-9_-]+)/);
  if (slidesMatch?.[1]) return slidesMatch[1];
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) return folderMatch[1];
  const openIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (openIdMatch?.[1]) return openIdMatch[1];
  if (/^[a-zA-Z0-9_-]{16,}$/.test(trimmed)) return trimmed;
  return '';
}

/**
 * Grants a specific Google Drive / Sheets permission (reader / commenter / writer)
 * to a teammate email. Must ONLY be invoked after explicit user confirmation in UI.
 */
export async function shareDriveFileWithEmail(params: {
  fileId: string;
  email: string;
  accessLevel: 'view' | 'comment' | 'edit';
  sendNotificationEmail?: boolean;
}): Promise<{ role: 'reader' | 'commenter' | 'writer'; email: string }> {
  const cleanId = extractDriveOrSheetId(params.fileId) || params.fileId.trim();
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanId) {
    throw new Error('Missing Google Drive file or Sheet ID to share.');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Please enter a valid Google email address to share with.');
  }
  const role: 'reader' | 'commenter' | 'writer' =
    params.accessLevel === 'edit'
      ? 'writer'
      : params.accessLevel === 'comment'
      ? 'commenter'
      : 'reader';

  const sendFlag = params.sendNotificationEmail === false ? 'false' : 'true';
  try {
    await googleApiFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}/permissions?sendNotificationEmail=${sendFlag}&supportsAllDrives=true`,
      {
        method: 'POST',
        body: JSON.stringify({
          type: 'user',
          role,
          emailAddress: cleanEmail,
        }),
      }
    );
    return { role, email: cleanEmail };
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('403') || /permission|insufficient|forbidden/i.test(msg)) {
      throw new Error(
        'Google Drive did not allow modifying sharing on this existing file. If it was created outside Score Vault, share it directly inside Google Drive.'
      );
    }
    throw err;
  }
}

const sharedCoOwnerIdsCache = new Set<string>();

/**
 * Ensures prajwal.gkvk@gmail.com has Editor (writer) access on a Drive file, folder,
 * Google Sheet, Doc, or Slides file. Checks existing permissions first to avoid duplicates.
 */
export async function ensureCoOwnerEditorAccess(fileIdOrUrl: string): Promise<'granted' | 'already' | 'skipped'> {
  const cleanId = extractDriveOrSheetId(fileIdOrUrl) || fileIdOrUrl.trim();
  if (!cleanId) return 'skipped';
  if (sharedCoOwnerIdsCache.has(cleanId)) return 'already';

  const coEmail = CO_OWNER_EMAIL.toLowerCase();
  try {
    const existing = await googleApiFetch<{
      permissions?: Array<{ id?: string; emailAddress?: string; role?: string }>;
    }>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}/permissions?fields=permissions(id,emailAddress,role)&supportsAllDrives=true`
    );
    const match = (existing.permissions || []).find(
      (p) => (p.emailAddress || '').toLowerCase() === coEmail
    );
    if (match && (match.role === 'owner' || match.role === 'writer' || match.role === 'organizer' || match.role === 'fileOrganizer')) {
      sharedCoOwnerIdsCache.add(cleanId);
      return 'already';
    }
    if (match?.id) {
      await googleApiFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}/permissions/${encodeURIComponent(match.id)}?supportsAllDrives=true`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role: 'writer' }),
        }
      );
      sharedCoOwnerIdsCache.add(cleanId);
      return 'granted';
    }
    await shareDriveFileWithEmail({
      fileId: cleanId,
      email: coEmail,
      accessLevel: 'edit',
      sendNotificationEmail: false,
    });
    sharedCoOwnerIdsCache.add(cleanId);
    return 'granted';
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    return 'skipped';
  }
}

/**
 * Batch-grants prajwal.gkvk@gmail.com Editor access across all linked Google file URLs/IDs.
 */
export async function grantCoOwnerEditorToAllFiles(
  urlsOrIds: string[]
): Promise<{ total: number; granted: number; already: number; skipped: number }> {
  const uniqueIds = Array.from(
    new Set(
      urlsOrIds
        .map((raw) => extractDriveOrSheetId(raw || '') || '')
        .filter(Boolean)
    )
  );
  let granted = 0;
  let already = 0;
  let skipped = 0;
  for (const id of uniqueIds) {
    const res = await ensureCoOwnerEditorAccess(id);
    if (res === 'granted') granted += 1;
    else if (res === 'already') already += 1;
    else skipped += 1;
  }
  return { total: uniqueIds.length, granted, already, skipped };
}

export function sanitizeTabName(raw: string): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, '_').replace(/\s+/g, '_').replace(/^_+|_+$/g, '').trim();
  return (cleaned || 'Questions').slice(0, 60);
}

export function buildSpreadsheetTabUrl(sheetId: string, gid?: number): string {
  const base = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`;
  return typeof gid === 'number' && Number.isFinite(gid) ? `${base}#gid=${gid}` : base;
}

async function styleSchemaHeaderRow(sheetId: string, tabSheetId: number, tabName: string): Promise<void> {
  const headerRange = encodeURIComponent(`'${tabName}'!A1:AJ1`);
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${headerRange}?valueInputOption=RAW`,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: `'${tabName}'!A1:AJ1`,
        majorDimension: 'ROWS',
        values: [[...EXAM_SHEET_SCHEMA_HEADERS]],
      }),
    }
  );
  try {
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId: tabSheetId,
                  startRowIndex: 0,
                  endRowIndex: 1,
                  startColumnIndex: 0,
                  endColumnIndex: EXAM_SHEET_SCHEMA_HEADERS.length,
                },
                cell: {
                  userEnteredFormat: {
                    backgroundColor: { red: 0.118, green: 0.227, blue: 0.541 },
                    textFormat: {
                      bold: true,
                      foregroundColor: { red: 1, green: 1, blue: 1 },
                    },
                  },
                },
                fields: 'userEnteredFormat(backgroundColor,textFormat)',
              },
            },
          ],
        }),
      }
    );
  } catch {
    // Non-fatal cosmetic styling
  }
}

async function findOrCreateDriveFolder(params: {
  name: string;
  parentFolderId?: string;
}): Promise<{ id: string; name: string; webViewLink: string; reused: boolean }> {
  const cleanName = params.name.trim().slice(0, 120);
  const queryParts = [
    "mimeType='application/vnd.google-apps.folder'",
    `name='${escapeDriveQueryValue(cleanName)}'`,
    'trashed=false',
  ];
  if (params.parentFolderId) {
    queryParts.push(`'${escapeDriveQueryValue(params.parentFolderId)}' in parents`);
  }
  const searchParams = new URLSearchParams({
    q: queryParts.join(' and '),
    fields: 'files(id,name,webViewLink)',
    pageSize: '5',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  try {
    const existing = await googleApiFetch<{ files?: Array<{ id: string; name: string; webViewLink?: string }> }>(
      `https://www.googleapis.com/drive/v3/files?${searchParams.toString()}`
    );
    const match = existing.files?.[0];
    if (match?.id) {
      return {
        id: match.id,
        name: match.name || cleanName,
        webViewLink: match.webViewLink || `https://drive.google.com/drive/folders/${match.id}`,
        reused: true,
      };
    }
  } catch {
    // Proceed to create if search fails due to narrow file scope
  }

  const created = await googleApiFetch<{ id: string; name: string; webViewLink?: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      body: JSON.stringify({
        name: cleanName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(params.parentFolderId ? { parents: [params.parentFolderId] } : {}),
      }),
    }
  );
  await ensureCoOwnerEditorAccess(created.id);
  return {
    id: created.id,
    name: created.name || cleanName,
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
    reused: false,
  };
}

/**
 * Ensures ONE shared Master Google Sheet + ONE shared Master Drive Root Folder exist.
 * Reuses existing linked IDs whenever valid so new exams never spam duplicate files.
 */
export async function ensureMasterWorkspaceBundle(params: {
  existingSheetUrlOrId?: string;
  existingFolderUrlOrId?: string;
  makePublicReadable?: boolean;
}): Promise<MasterWorkspaceBundle> {
  const existingSheetId = extractDriveOrSheetId(params.existingSheetUrlOrId || '');
  const existingFolderId = extractDriveOrSheetId(params.existingFolderUrlOrId || '');

  let sheetId = '';
  let sheetTitle = 'SCORE_VAULT_Master_Bank';
  let sheetUrl = '';
  let createdSheet = false;

  if (existingSheetId) {
    try {
      const meta = await googleApiFetch<{
        spreadsheetId: string;
        spreadsheetUrl?: string;
        properties?: { title?: string };
      }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(existingSheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title`
      );
      sheetId = meta.spreadsheetId;
      sheetTitle = meta.properties?.title || sheetTitle;
      sheetUrl = meta.spreadsheetUrl || buildSpreadsheetTabUrl(sheetId);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      // Existing sheet inaccessible or deleted; create a fresh Master Sheet below
    }
  }

  if (!sheetId) {
    const created = await googleApiFetch<{
      spreadsheetId: string;
      spreadsheetUrl?: string;
      sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
    }>('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          title: 'SCORE_VAULT_Master_Bank',
          locale: 'en_US',
          timeZone: 'Asia/Kolkata',
        },
        sheets: [
          {
            properties: {
              title: 'Student_Access',
              gridProperties: { frozenRowCount: 1, columnCount: 8, rowCount: 200 },
            },
          },
          {
            properties: {
              title: 'Access_Passes',
              gridProperties: { frozenRowCount: 1, columnCount: 8, rowCount: 100 },
            },
          },
        ],
      }),
    });
    sheetId = created.spreadsheetId;
    sheetUrl = created.spreadsheetUrl || buildSpreadsheetTabUrl(sheetId);
    createdSheet = true;

    // Seed clean headers for Student_Access and Access_Passes tabs
    try {
      await googleApiFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({
            valueInputOption: 'RAW',
            data: [
              {
                range: "'Student_Access'!A1:G1",
                values: [['studentEmail', 'studentName', 'scope', 'purchasedOn', 'expiresAt', 'isActive', 'reminderSent']],
              },
              {
                range: "'Access_Passes'!A1:E1",
                values: [['code', 'scope', 'maxUses', 'usedCount', 'expiresAt']],
              },
            ],
          }),
        }
      );
    } catch {
      // Non-fatal
    }
  }

  let folderId = '';
  let folderName = 'ScoreVault_Exams';
  let folderUrl = '';
  let createdFolder = false;

  if (existingFolderId) {
    try {
      const folderMeta = await googleApiFetch<{ id: string; name?: string; webViewLink?: string; trashed?: boolean }>(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existingFolderId)}?fields=id,name,webViewLink,trashed&supportsAllDrives=true`
      );
      if (folderMeta.id && !folderMeta.trashed) {
        folderId = folderMeta.id;
        folderName = folderMeta.name || folderName;
        folderUrl = folderMeta.webViewLink || `https://drive.google.com/drive/folders/${folderMeta.id}`;
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
    }
  }

  if (!folderId) {
    const folder = await findOrCreateDriveFolder({ name: 'ScoreVault_Exams' });
    folderId = folder.id;
    folderName = folder.name;
    folderUrl = folder.webViewLink;
    createdFolder = !folder.reused;
  }

  await Promise.allSettled([
    ensureCoOwnerEditorAccess(sheetId),
    ensureCoOwnerEditorAccess(folderId),
  ]);

  let sharedPublicRead = false;
  if (params.makePublicReadable && (createdSheet || createdFolder)) {
    try {
      const tasks: Promise<void>[] = [];
      if (createdSheet) tasks.push(grantAnyoneReadPermission(sheetId));
      if (createdFolder) tasks.push(grantAnyoneReadPermission(folderId));
      await Promise.all(tasks);
      sharedPublicRead = true;
    } catch {
      sharedPublicRead = false;
    }
  }

  return {
    sheetId,
    sheetUrl,
    sheetTitle,
    folderId,
    folderUrl,
    folderName,
    createdSheet,
    createdFolder,
    sharedPublicRead,
  };
}

/**
 * Links an exam or sub-exam directly into the ONE shared Master Google Sheet (as a tab)
 * and ONE shared Master Drive folder (as a subfolder) — reusing existing ones when present.
 * Must be called ONLY after explicit user action/confirmation in UI.
 */
export async function linkExamToMasterWorkspace(params: {
  masterSheetId: string;
  masterFolderId: string;
  examKey: string;
  label: string;
  makePublicReadable?: boolean;
}): Promise<LinkedExamWorkspaceResult> {
  const cleanKey = params.examKey
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  if (!cleanKey) {
    throw new Error('Please enter a valid Exam Key (e.g., SBI_Clerk, IBPS_PO, SSC_CGL).');
  }
  const cleanLabel = params.label.trim() || cleanKey.replace(/_/g, ' ');
  const tabName = sanitizeTabName(cleanKey);

  // 1. Check existing tabs on the shared Master Sheet
  const meta = await googleApiFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(params.masterSheetId)}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title)`
  );

  const existingTab = (meta.sheets || []).find(
    (s) => (s.properties?.title || '').trim().toLowerCase() === tabName.toLowerCase()
  );

  let tabSheetId = existingTab?.properties?.sheetId ?? 0;
  let actualTabName = existingTab?.properties?.title || tabName;
  let reusedTab = Boolean(existingTab);

  if (!existingTab) {
    const addRes = await googleApiFetch<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(params.masterSheetId)}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: tabName,
                  gridProperties: {
                    frozenRowCount: 1,
                    columnCount: EXAM_SHEET_SCHEMA_HEADERS.length,
                    rowCount: 200,
                  },
                },
              },
            },
          ],
        }),
      }
    );
    tabSheetId = addRes.replies?.[0]?.addSheet?.properties?.sheetId ?? 0;
    actualTabName = addRes.replies?.[0]?.addSheet?.properties?.title || tabName;
    reusedTab = false;
    await styleSchemaHeaderRow(params.masterSheetId, tabSheetId, actualTabName);
  }

  // 2. Find or create exam subfolder inside the shared Master Drive root folder
  const subfolder = await findOrCreateDriveFolder({
    name: `${cleanKey}_Images`,
    parentFolderId: params.masterFolderId,
  });

  if (params.makePublicReadable && !subfolder.reused) {
    try {
      await grantAnyoneReadPermission(subfolder.id);
    } catch {
      // Inherits parent permission in most Drive setups
    }
  }

  return {
    examKey: cleanKey,
    label: cleanLabel,
    sheetId: params.masterSheetId,
    sheetTitle: meta.properties?.title || 'SCORE_VAULT_Master_Bank',
    sheetUrl: buildSpreadsheetTabUrl(params.masterSheetId, tabSheetId),
    tabName: actualTabName,
    folderId: subfolder.id,
    folderName: subfolder.name,
    folderUrl: subfolder.webViewLink,
    sharedPublicRead: Boolean(params.makePublicReadable),
    storageMode: 'master_tab',
    reusedTab,
    reusedFolder: subfolder.reused,
  };
}

async function findDriveFileByName(params: {
  name: string;
  mimeType: string;
  parentFolderId?: string;
}): Promise<{ id: string; name: string; webViewLink?: string } | null> {
  const cleanName = params.name.trim().slice(0, 120);
  const queryParts = [
    `mimeType='${params.mimeType}'`,
    `name='${escapeDriveQueryValue(cleanName)}'`,
    'trashed=false',
  ];
  if (params.parentFolderId) {
    queryParts.push(`'${escapeDriveQueryValue(params.parentFolderId)}' in parents`);
  }
  const searchParams = new URLSearchParams({
    q: queryParts.join(' and '),
    fields: 'files(id,name,webViewLink)',
    pageSize: '5',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  try {
    const res = await googleApiFetch<{ files?: Array<{ id: string; name: string; webViewLink?: string }> }>(
      `https://www.googleapis.com/drive/v3/files?${searchParams.toString()}`
    );
    const hit = res.files?.[0];
    return hit?.id ? hit : null;
  } catch {
    return null;
  }
}

/**
 * Creates (or strictly reuses existing) standalone Drive folder per exam under "Score Vault - Exams":
 *   Score Vault - <Exam>/
 *     ├── <Exam> - Images/        (1 subfolder inside the exam Drive folder)
 *     └── <Exam> - Questions      (1 Google Sheet with test tabs, Exam Catalog, Rules & Flow, How To Use)
 * No Google Doc file is created.
 */
export async function createExamSheetAndDriveBundle(params: {
  examKey: string;
  label: string;
  makePublicReadable: boolean;
  parentFolderId?: string;
  existingFolderUrlOrId?: string;
  existingImagesFolderUrlOrId?: string;
  existingSheetUrlOrId?: string;
  existingDocUrlOrId?: string;
  blueprint?: ExamBlueprintDocInput;
}): Promise<CreatedExamWorkspaceBundle> {
  const cleanKey = params.examKey
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  if (!cleanKey) {
    throw new Error('Please enter a valid exam name.');
  }
  const cleanLabel = params.label.trim() || cleanKey.replace(/_/g, ' ');
  const folderName = `Score Vault - ${cleanLabel}`;
  const sheetTitle = `${cleanLabel} - Questions`;
  const tabName = 'Mock Test 1';

  const duration = params.blueprint?.durationMinutes ?? 60;
  const pos = params.blueprint?.positiveMarks ?? 1;
  const neg = params.blueprint?.negativeMarks ?? 0.25;
  const passPct = params.blueprint?.passPercentage ?? 50;

  // 1. Reuse or create the single tidy root folder "Score Vault - Exams"
  let rootFolderId = params.parentFolderId;
  if (!rootFolderId) {
    try {
      const rootFolder = await findOrCreateDriveFolder({ name: 'Score Vault - Exams' });
      rootFolderId = rootFolder.id;
    } catch {
      // Fallback to My Drive root if search fails
    }
  }

  // 2. Reuse saved fixed exam folder if provided, else find existing by name, else create once
  const fixedFolderId = extractDriveOrSheetId(params.existingFolderUrlOrId || '');
  let examFolder: { id: string; name: string; webViewLink?: string };
  if (fixedFolderId) {
    examFolder = {
      id: fixedFolderId,
      name: folderName,
      webViewLink: `https://drive.google.com/drive/folders/${encodeURIComponent(fixedFolderId)}`,
    };
  } else {
    const reusedFolder = await findOrCreateDriveFolder({
      name: folderName,
      parentFolderId: rootFolderId,
    });
    examFolder = {
      id: reusedFolder.id,
      name: reusedFolder.name,
      webViewLink: `https://drive.google.com/drive/folders/${encodeURIComponent(reusedFolder.id)}`,
    };
  }

  // 2b. Reuse saved fixed subfolder inside the exam Drive folder, else find by name, else create once
  const imagesFolderName = `${cleanLabel} - Images`;
  const fixedImagesFolderId = extractDriveOrSheetId(params.existingImagesFolderUrlOrId || '');
  let imagesFolder: { id: string; name: string; webViewLink?: string };
  if (fixedImagesFolderId) {
    imagesFolder = {
      id: fixedImagesFolderId,
      name: imagesFolderName,
      webViewLink: `https://drive.google.com/drive/folders/${encodeURIComponent(fixedImagesFolderId)}`,
    };
  } else {
    const reusedSubfolder = await findOrCreateDriveFolder({
      name: imagesFolderName,
      parentFolderId: examFolder.id,
    });
    imagesFolder = {
      id: reusedSubfolder.id,
      name: reusedSubfolder.name,
      webViewLink: `https://drive.google.com/drive/folders/${encodeURIComponent(reusedSubfolder.id)}`,
    };
  }

  // 3. Strictly reuse saved fixed Sheet ID if provided, else reuse matching Sheet in folder, else create once
  const fixedSheetId = extractDriveOrSheetId(params.existingSheetUrlOrId || '');
  let existingSheetId = fixedSheetId;
  if (!existingSheetId) {
    const existingInFolder = await findDriveFileByName({
      name: sheetTitle,
      mimeType: 'application/vnd.google-apps.spreadsheet',
      parentFolderId: examFolder.id,
    });
    existingSheetId = existingInFolder?.id || '';
  }

  if (existingSheetId) {
    let resolvedTabName = tabName;
    const resolvedSheetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(existingSheetId)}/edit`;
    try {
      const meta = await googleApiFetch<{
        spreadsheetId: string;
        spreadsheetUrl?: string;
        sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
      }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(existingSheetId)}?fields=spreadsheetId,spreadsheetUrl,sheets.properties(sheetId,title)`
      );
      const qTab = meta.sheets?.find((s) => s.properties?.title === tabName) || meta.sheets?.[0];
      if (qTab?.properties?.title) resolvedTabName = qTab.properties.title;
    } catch {
      // Keep fixed URL/ID even if metadata lookup is temporarily unavailable
    }

    await Promise.allSettled([
      ...(rootFolderId ? [ensureCoOwnerEditorAccess(rootFolderId)] : []),
      ensureCoOwnerEditorAccess(examFolder.id),
      ensureCoOwnerEditorAccess(imagesFolder.id),
      ensureCoOwnerEditorAccess(existingSheetId),
      ...(params.makePublicReadable
        ? [
            grantAnyoneReadPermission(examFolder.id),
            grantAnyoneReadPermission(imagesFolder.id),
            grantAnyoneReadPermission(existingSheetId),
          ]
        : []),
    ]);

    return {
      examKey: cleanKey,
      label: cleanLabel,
      sheetId: existingSheetId,
      sheetTitle,
      sheetUrl: resolvedSheetUrl,
      tabName: resolvedTabName,
      folderId: examFolder.id,
      folderName: examFolder.name || folderName,
      folderUrl: `https://drive.google.com/drive/folders/${encodeURIComponent(examFolder.id)}`,
      imagesFolderId: imagesFolder.id,
      imagesFolderUrl: `https://drive.google.com/drive/folders/${encodeURIComponent(imagesFolder.id)}`,
      sharedPublicRead: params.makePublicReadable,
    };
  }

  const testTabColor = { rgbColor: { red: 0.102, green: 0.451, blue: 0.91 } }; // #1A73E8 Blue (matches SBI Clerk)
  const metaTabColor = { rgbColor: { red: 0.373, green: 0.388, blue: 0.408 } }; // #5F6368 Slate Gray (matches SBI Clerk)

  const createdSheet = await googleApiFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: sheetTitle,
        locale: 'en_US',
        timeZone: 'Asia/Kolkata',
      },
      sheets: [
        {
          properties: {
            title: tabName,
            tabColorStyle: testTabColor,
            gridProperties: {
              frozenRowCount: 1,
              columnCount: SIMPLE_EXAM_SHEET_HEADERS.length,
              rowCount: 300,
            },
          },
        },
        {
          properties: {
            title: 'Exam Catalog',
            tabColorStyle: metaTabColor,
            gridProperties: {
              frozenRowCount: 1,
              columnCount: EXAM_CATALOG_HEADERS.length,
              rowCount: 100,
            },
          },
        },
        {
          properties: {
            title: 'Rules & Flow',
            tabColorStyle: metaTabColor,
            gridProperties: {
              frozenRowCount: 1,
              columnCount: 4,
              rowCount: 60,
            },
          },
        },
        {
          properties: {
            title: 'How To Use',
            tabColorStyle: metaTabColor,
            gridProperties: {
              frozenRowCount: 1,
              columnCount: 2,
              rowCount: 30,
            },
          },
        },
      ],
    }),
  });

  const sheetId = createdSheet.spreadsheetId;
  const testSheetId = createdSheet.sheets?.[0]?.properties?.sheetId ?? 0;
  const catalogSheetId = createdSheet.sheets?.[1]?.properties?.sheetId;
  const rulesSheetId = createdSheet.sheets?.[2]?.properties?.sheetId;
  const howToUseSheetId = createdSheet.sheets?.[3]?.properties?.sheetId;

  // Move the newly created Sheet directly inside the exam's Drive folder
  try {
    await googleApiFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sheetId)}?addParents=${encodeURIComponent(examFolder.id)}&removeParents=root&fields=id,parents`,
      { method: 'PATCH' }
    );
  } catch {
    // Keep going even if root move is ignored
  }

  // 4. Populate first test tab (22-col A1:V1), Exam Catalog (11-col A1:K1), Rules & Flow, and How To Use
  // Tab order & defaults mirror live SBI Clerk - Questions exactly.
  const baseSlug = cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'exam';
  const starterTestId = `${baseSlug}_test_01`;
  const todayIstDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const starterRows: string[][] = (params.blueprint?.questions || []).map((q, idx) => {
    const rawTip = (q.tip || '').trim();
    const formattedTip = rawTip
      ? /^what you could have done:/i.test(rawTip)
        ? rawTip
        : `What you could have done: ${rawTip}`
      : '';
    return [
      starterTestId,
      q.testName || tabName,
      q.section || 'General',
      String(idx + 1),
      '',
      'Open',
      'Yes',
      todayIstDate,
      'Yes',
      'Moderate',
      'Free',
      q.topic || cleanLabel,
      q.question,
      '',
      '',
      q.optionA,
      q.optionB,
      q.optionC,
      q.optionD,
      q.answer,
      q.solution,
      formattedTip,
    ];
  });

  const catalogRows: string[][] = [
    [...EXAM_CATALOG_HEADERS],
    [
      'General',
      cleanLabel,
      cleanLabel,
      '',
      'Full Length',
      starterTestId,
      'Full Test 1',
      tabName,
      'Open',
      '1',
      starterRows.length > 0 ? 'Live' : 'Draft',
    ],
  ];

  const rulesFlowRows: string[][] = [
    ['Setting / Section', 'Details', 'Extra', 'Topics'],
    ['Exam Name', cleanLabel, '', ''],
    ['Duration (Minutes)', String(duration), '', ''],
    ['Marks per Right Answer', `+${pos}`, '', ''],
    ['Penalty per Wrong Answer', `-${neg}`, '', ''],
    ['Pass Target', `${passPct}%`, '', ''],
    ['', '', '', ''],
    ['Section Name', 'Minutes', 'Questions', 'Topics'],
    ...(params.blueprint?.sections || []).map((s) => [
      s.name,
      String(s.minutes),
      String(s.questionCount),
      (s.topics || []).join(', '),
    ]),
    ['', '', '', ''],
    ['Exam Flow', 'Step', '', ''],
    ...(params.blueprint?.flow || []).map((f, i) => [`Step ${i + 1}`, f, '', '']),
    ['', '', '', ''],
    ['Rules', 'Description', '', ''],
    ...(params.blueprint?.rules || []).map((r, i) => [`Rule ${i + 1}`, r, '', '']),
    ['', '', '', ''],
    ['Official Exam-Standard Question Quality Policy', 'Standard', '', ''],
    ['Schema Integrity', 'Keep Row 1 A1:V1 locked on all test tabs and A1:K1 locked on Exam Catalog.', '', ''],
    ['Answer & Solution Standard', 'Every question must include a verified Answer (A/B/C/D), concise Solution, and Tip.', '', ''],
    ['Tab Color & Lock Policy', 'Prelims: Blue | Mains: Green | Config: Slate Gray (#5F6368)', '', ''],
  ];

  try {
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: [
            {
              range: `'${tabName}'!A1`,
              values: [[...SIMPLE_EXAM_SHEET_HEADERS], ...starterRows],
            },
            {
              range: `'Exam Catalog'!A1`,
              values: catalogRows,
            },
            {
              range: `'Rules & Flow'!A1`,
              values: rulesFlowRows,
            },
            {
              range: `'How To Use'!A1`,
              values: [
                ['Step', 'Simple Guide'],
                ['1', `List every test for ${cleanLabel} in the "Exam Catalog" tab (A1:K1). Score Vault reads test tabs strictly from "Sheet Tab Name".`],
                ['2', 'Hierarchy: Category → Exam → Sub-Exam → Stage (optional, e.g. Prelims / Mains) → Division (Full Length / Sectional / PYQ) → Tests.'],
                ['3', 'Keep Row 1 headings locked: Exam Catalog (A1:K1) and every test tab (A1:V1).'],
                ['4', 'Keep Test ID fixed forever — rename Test Name anytime safely.'],
                ['5', 'Access column (F): use Open or Locked (legacy Free → Open, Paid → Locked). Visible: Yes / No · Section Lock: Yes / No · Unlock Date: YYYY-MM-DD (IST).'],
                ['6', `Images → upload inside the "${imagesFolderName}" subfolder in this Drive folder → paste link in Image column.`],
                ['7', 'Rules, marks, and sectional timers live in the "Rules & Flow" tab of this same Sheet.'],
                ['8', 'In Score Vault Admin → Files & Sync → Sync Status → click Sync All Now to publish live and refresh caches.'],
              ],
            },
          ],
        }),
      }
    );
    const makeHeaderFormat = (targetSheetId: number, colCount: number) => ({
      repeatCell: {
        range: {
          sheetId: targetSheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: colCount,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.118, green: 0.227, blue: 0.541 },
            textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    });
    const headerFormatRequests = [
      makeHeaderFormat(testSheetId, SIMPLE_EXAM_SHEET_HEADERS.length),
      ...(typeof catalogSheetId === 'number' ? [makeHeaderFormat(catalogSheetId, EXAM_CATALOG_HEADERS.length)] : []),
      ...(typeof rulesSheetId === 'number' ? [makeHeaderFormat(rulesSheetId, 4)] : []),
      ...(typeof howToUseSheetId === 'number' ? [makeHeaderFormat(howToUseSheetId, 2)] : []),
    ];
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({ requests: headerFormatRequests }),
      }
    );
  } catch {
    // Non-fatal cosmetic styling
  }

  const resolvedNewSheetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`;

  // 5. Always grant co-owner Editor access across the folder, subfolder, and single Questions Sheet
  await Promise.allSettled([
    ...(rootFolderId ? [ensureCoOwnerEditorAccess(rootFolderId)] : []),
    ensureCoOwnerEditorAccess(examFolder.id),
    ensureCoOwnerEditorAccess(imagesFolder.id),
    ensureCoOwnerEditorAccess(sheetId),
  ]);

  // 6. Set link-viewable so auto-sync & images load smoothly inside this ONE folder, subfolder & Sheet
  let sharedPublicRead = false;
  if (params.makePublicReadable) {
    try {
      await Promise.all([
        grantAnyoneReadPermission(examFolder.id),
        grantAnyoneReadPermission(imagesFolder.id),
        grantAnyoneReadPermission(sheetId),
      ]);
      sharedPublicRead = true;
    } catch {
      sharedPublicRead = false;
    }
  }

  return {
    examKey: cleanKey,
    label: cleanLabel,
    sheetId,
    sheetTitle,
    sheetUrl: resolvedNewSheetUrl,
    tabName,
    folderId: examFolder.id,
    folderName: examFolder.name || folderName,
    folderUrl: `https://drive.google.com/drive/folders/${encodeURIComponent(examFolder.id)}`,
    imagesFolderId: imagesFolder.id,
    imagesFolderUrl: `https://drive.google.com/drive/folders/${encodeURIComponent(imagesFolder.id)}`,
    sharedPublicRead,
  };
}

/**
 * Appends freshly generated questions straight into the bottom of an exam's Google Sheet.
 */
export async function appendQuestionsToExamSheet(params: {
  sheetUrlOrId: string;
  tabName?: string;
  examLabel: string;
  durationMinutes?: number;
  positiveMarks?: number;
  negativeMarks?: number;
  questions: Array<{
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
  }>;
}): Promise<number> {
  assertWorkspaceOwnerSession();
  const sheetId = extractDriveOrSheetId(params.sheetUrlOrId);
  if (!sheetId) throw new Error('Invalid Google Sheet link for this exam.');
  if (params.questions.length === 0) return 0;

  const targetTab = params.tabName?.trim() || 'Questions';
  const baseSlug =
    params.examLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'exam';
  const rows = params.questions.map((q, idx) => {
    const testSlug =
      (q.testName || 'mock_test_1')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 28) || 'mock_1';
    return [
      `${baseSlug}_${testSlug}`,
      q.testName || 'Mock Test 1',
      q.section || 'General',
      String(idx + 1),
      '',
      'Open',
      'Yes',
      '',
      'No',
      'Moderate',
      '',
      q.topic || params.examLabel,
      q.question,
      '',
      '',
      q.optionA,
      q.optionB,
      q.optionC,
      q.optionD,
      q.answer,
      q.solution,
      q.tip,
    ];
  });

  const range = encodeURIComponent(`'${targetTab}'!A1`);
  await googleApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({ values: rows }),
    }
  );
  return rows.length;
}

export interface ImportedSheetSection {
  name: string;
  minutes: number;
  questionCount: number;
  topics: string[];
}

export type ExamAccessTier = 'free' | 'sample' | 'paid';
export type ExamCatalogStatus = 'live' | 'coming_soon' | 'hidden' | 'draft';
export type UnifiedAccess = 'Open' | 'Locked';

export interface ExamCatalogEntry {
  category: string;
  exam: string;
  subExam: string;
  stage?: string;
  division: string;
  testId: string;
  testName: string;
  sheetTabName: string;
  access: UnifiedAccess;
  displayOrder: number;
  status: ExamCatalogStatus;
}

export function normalizeAccessValue(raw: string): UnifiedAccess {
  const s = raw.trim().toLowerCase();
  if (['locked', 'paid', 'no', 'n', 'false', '0', 'off', 'pro', 'premium'].includes(s)) {
    return 'Locked';
  }
  return 'Open';
}

export interface ImportedSheetQuestionRow {
  testId: string;
  testName: string;
  section: string;
  qNo: number;
  passageId?: string;
  isFree: boolean;
  access: UnifiedAccess;
  accessTier: ExamAccessTier;
  isVisible: boolean;
  unlockDate?: string;
  sectionLockOneWay: boolean;
  difficulty?: 'easy' | 'moderate' | 'hard';
  badgeText?: string;
  durationMinutes: number;
  sectionDurationMins?: number;
  positiveMarks: number;
  negativeMarks: number;
  topic: string;
  prompt: string;
  tableData?: string;
  imageUrl?: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  shortcutTip: string;
}

export interface ImportedExamSheetFlow {
  examTitle: string;
  spreadsheetId?: string;
  spreadsheetTitle?: string;
  workbookTabs?: string[];
  rowsByTab?: Array<{ tabName: string; rows: number }>;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  sections: ImportedSheetSection[];
  flowSteps: string[];
  rules: string[];
  questions: ImportedSheetQuestionRow[];
  headerValidationFailed: boolean;
  missingRequiredHeaders: string[];
  catalogEntries: ExamCatalogEntry[];
  catalogWarnings: string[];
  discoveredQuestionTabs: string[];
  discoveredSheetCount?: number;
  discoveredSheetNames?: string[];
  autoHealedSheetUrl?: string;
  testsBySection: Array<{
    testId: string;
    section: string;
    testName: string;
    isFree: boolean;
    access: UnifiedAccess;
    accessTier: ExamAccessTier;
    unlockDate?: string;
    sectionLockOneWay: boolean;
    difficulty?: 'Easy' | 'Medium' | 'Hard';
    badgeText?: string;
    category?: string;
    examName?: string;
    subExam?: string;
    stage?: string;
    division?: string;
    sheetTabName?: string;
    displayOrder?: number;
    catalogStatus?: ExamCatalogStatus;
    durationMinutes: number;
    sectionalTimers?: Array<{ section: string; durationMinutes: number }>;
    positiveMarks: number;
    negativeMarks: number;
    questions: ImportedSheetQuestionRow[];
  }>;
}

function parseAnswerIndex(raw: string): number {
  const s = raw.trim().toUpperCase();
  if (s === 'B' || s === '2') return 1;
  if (s === 'C' || s === '3') return 2;
  if (s === 'D' || s === '4') return 3;
  if (s === 'A' || s === '1' || s === '0') return 0;
  return 0;
}

function parseYesNo(raw: string, fallback = true): boolean {
  const s = raw.trim().toLowerCase();
  if (!s) return fallback;
  if (['no', 'n', 'false', '0', 'off', 'paid', 'locked', 'pro', 'premium', 'hide', 'hidden'].includes(s)) return false;
  if (['yes', 'y', 'true', '1', 'on', 'free', 'open', 'sample', 'demo', 'trial', 'show', 'live'].includes(s)) return true;
  return fallback;
}

function parseAccessTier(raw: string): ExamAccessTier {
  const s = raw.trim().toLowerCase();
  if (['no', 'n', 'false', '0', 'off', 'paid', 'locked', 'pro', 'premium'].includes(s)) return 'paid';
  if (['sample', 'demo', 'trial', 'preview'].includes(s)) return 'sample';
  return 'free';
}

/**
 * Reads an exam's Google Sheet:
 *  - Optional `Exam Catalog` (A1:J1 or legacy A1:F1)
 *  - `Rules & Flow` defaults (Minutes, Marks, Penalty, section definitions)
 *  - Multi-tab per-test sheets listed in `Exam Catalog.sheetTabName`
 *  - Auto-discovery of ANY extra tab matching the A1:V1 question schema
 *  - Zero-damage fallback to single `Questions` tab under `General`
 */
export async function readExamFlowAndQuestionsFromSheet(
  sheetUrlOrId: string,
  fallbackExamName: string,
  onProgress?: (p: {
    stage: string;
    completed: number;
    total: number;
    unit: 'tabs' | 'questions' | 'items';
    percent: number;
  }) => void
): Promise<ImportedExamSheetFlow> {
  const sheetId = extractDriveOrSheetId(sheetUrlOrId);
  if (!sheetId) {
    throw new Error('This exam does not have a valid Google Sheet link yet.');
  }
  assertWorkspaceOwnerSession();

  onProgress?.({
    stage: 'Reading Sheet Tabs',
    completed: 0,
    total: 0,
    unit: 'tabs',
    percent: 4,
  });

  const meta = await googleApiFetch<{
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=properties.title,sheets.properties.title`);
  const spreadsheetTitle = (meta.properties?.title || '').trim();
  const tabs = (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean);

  const flowTab =
    tabs.find((t) => /rules.*flow|flow.*section|flow|syllabus/i.test(t)) || '';
  const catalogTab =
    tabs.find((t) => /^exam[\s_-]*catalog$/i.test(t.trim())) ||
    tabs.find((t) => /^(exam|test)[\s_-]*(catalog|catalogue|directory|index)\b/i.test(t.trim())) ||
    '';

  const result: ImportedExamSheetFlow = {
    examTitle: fallbackExamName.trim(),
    spreadsheetId: sheetId,
    spreadsheetTitle: spreadsheetTitle || fallbackExamName.trim(),
    workbookTabs: tabs,
    rowsByTab: [],
    durationMinutes: 60,
    positiveMarks: 1,
    negativeMarks: 0.25,
    sections: [],
    flowSteps: [],
    rules: [],
    questions: [],
    headerValidationFailed: false,
    missingRequiredHeaders: [],
    catalogEntries: [],
    catalogWarnings: [],
    discoveredQuestionTabs: [],
    testsBySection: [],
  };

  const normHeader = (raw: unknown): string =>
    String(raw ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');

  const parseUnlockDateIST = (raw: string): string => {
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    const [, y, mo, d] = m;
    const ms = Date.parse(`${y}-${mo}-${d}T00:00:00+05:30`);
    return Number.isFinite(ms) ? `${y}-${mo}-${d}` : '';
  };

  const parseCatalogStatus = (
    raw: string,
    unknownOut?: Set<string>
  ): ExamCatalogStatus => {
    const s = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!s) return 'live';
    if (['live', 'active', 'published', 'open', 'ready', 'yes', 'show'].includes(s)) return 'live';
    if (['planned', 'upcoming', 'coming_soon', 'soon', 'scheduled', 'locked'].includes(s)) return 'coming_soon';
    if (['hidden', 'hide', 'archived', 'off', 'no'].includes(s)) return 'hidden';
    if (['draft', 'wip', 'pending'].includes(s)) return 'draft';
    if (unknownOut) unknownOut.add(raw.trim());
    return 'live';
  };

  // 1. Parse Rules & Flow tab (100% preserved)
  if (flowTab) {
    onProgress?.({
      stage: 'Reading Rules & Flow',
      completed: 0,
      total: 0,
      unit: 'tabs',
      percent: 10,
    });
    try {
      const flowRes = await googleApiFetch<{ values?: string[][] }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`'${flowTab}'!A1:F200`)}`
      );
      const rows = flowRes.values || [];
      let mode: 'meta' | 'sections' | 'flow' | 'rules' = 'meta';
      for (const row of rows) {
        const c0 = String(row[0] || '').trim();
        const c1 = String(row[1] || '').trim();
        const c2 = String(row[2] || '').trim();
        const c3 = String(row[3] || '').trim();
        if (!c0 && !c1) continue;
        const low0 = c0.toLowerCase();

        if (low0 === 'section name' || low0 === 'section') {
          mode = 'sections';
          continue;
        }
        if (low0 === 'exam flow' || low0 === 'flow step') {
          mode = 'flow';
          continue;
        }
        if (low0 === 'rules' || low0 === 'rule') {
          mode = 'rules';
          continue;
        }

        if (mode === 'meta') {
          if (low0.includes('exam name') && c1) result.examTitle = c1;
          else if (low0.includes('duration')) {
            const n = Number(c1.replace(/[^0-9.]/g, ''));
            if (n > 0) result.durationMinutes = Math.round(n);
          } else if (low0.includes('right') || low0.includes('positive') || low0.includes('marks per')) {
            const n = Number(c1.replace(/[^0-9.]/g, ''));
            if (n > 0) result.positiveMarks = n;
          } else if (low0.includes('wrong') || low0.includes('negative') || low0.includes('penalty')) {
            const n = Number(c1.replace(/[^0-9.]/g, ''));
            if (n >= 0) result.negativeMarks = n;
          }
        } else if (mode === 'sections') {
          if (c0 && !/^step\s+\d+$/i.test(c0) && !/^rule\s+\d+$/i.test(c0)) {
            result.sections.push({
              name: c0.slice(0, 100),
              minutes: Math.max(5, Math.round(Number(c1.replace(/[^0-9.]/g, '')) || 20)),
              questionCount: Math.max(0, Math.round(Number(c2.replace(/[^0-9.]/g, '')) || 0)),
              topics: c3 ? c3.split(',').map((t) => t.trim()).filter(Boolean) : [],
            });
          }
        } else if (mode === 'flow' && (c1 || c0)) {
          result.flowSteps.push(c1 || c0);
        } else if (mode === 'rules' && (c1 || c0)) {
          result.rules.push(c1 || c0);
        }
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|permission|unauthenticated|forbidden/i.test(msg)) throw err;
      // Keep defaults if flow tab is empty
    }
  }

  // 2. Parse OPTIONAL "Exam Catalog" tab (universal across all exams: 11-col with Stage, 10-col, legacy 6-col, or Flow/Path column)
  const normTestKey = (raw: string): string =>
    raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  const catalogMap = new Map<string, ExamCatalogEntry>();
  const catalogNormMap = new Map<string, ExamCatalogEntry>();
  const catalogByUniqueTab = new Map<string, ExamCatalogEntry | null>();
  if (catalogTab) {
    try {
      const catRes = await googleApiFetch<{ values?: string[][] }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`'${catalogTab}'!A1:M500`)}`
      );
      const catRows = catRes.values || [];
      if (catRows.length > 1) {
        const catHeaders = (catRows[0] || []).map(normHeader);
        const findCatIdx = (aliases: string[], excludeIdx: number[] = []) =>
          catHeaders.findIndex((h, idx) => !excludeIdx.includes(idx) && aliases.includes(h));

        const iFlowPath = findCatIdx(['flow', 'path', 'examflow', 'exampath', 'hierarchy', 'breadcrumb', 'folderpath']);
        const iCat = findCatIdx(['category', 'examcategory', 'maincategory', 'track', 'group', 'stream', 'board', 'segment', 'vertical']);
        const iExam = findCatIdx(['exam', 'examname', 'parentexam', 'exambody', 'body', 'organization', 'org'], [iCat]);
        const iSubExam = findCatIdx(['subexam', 'subexamname', 'subexamstage', 'post', 'cadre', 'sub', 'tier', 'level'], [iCat, iExam]);
        const iStage = findCatIdx(['stage', 'examstage', 'phase', 'round', 'examphase', 'examround', 'examstep', 'step', 'tier', 'level'], [iCat, iExam, iSubExam]);
        const iDivision = findCatIdx(['division', 'section', 'sectionname', 'subsection', 'testtype', 'type', 'bucket', 'series', 'folder'], [iCat, iExam, iSubExam, iStage]);
        const iCatTestId = findCatIdx(['testid', 'testcode', 'paperid', 'slug', 'uniqueid', 'id'], [iCat, iExam, iSubExam, iStage, iDivision]);
        const iCatTestName = findCatIdx(['testname', 'testtitle', 'title', 'papertitle', 'name'], [iCat, iExam, iSubExam, iStage, iDivision, iCatTestId]);
        const iSheetTab = findCatIdx(['sheettabname', 'sheettab', 'tabname', 'tab', 'worksheet', 'sheetname'], [iCat, iExam, iSubExam, iStage, iDivision, iCatTestId, iCatTestName]);
        const iCatAccess = findCatIdx(['access', 'free', 'isfree', 'paid', 'pricing', 'tieraccess'], [iCat, iExam, iSubExam, iStage, iDivision, iCatTestId, iCatTestName, iSheetTab]);
        const iOrder = findCatIdx(['displayorder', 'order', 'sortorder', 'rank', 'position', 'seq', 'sequence']);
        const iStatus = findCatIdx(['status', 'state', 'visibility']);

        const hasExplicitStageCol = iStage >= 0 && iStage !== iSubExam;
        const isNew10Col =
          hasExplicitStageCol ||
          iDivision >= 0 ||
          iSheetTab >= 0 ||
          iCatTestName >= 0 ||
          iCatAccess >= 0 ||
          catHeaders.length >= 8;

        const cCat = iCat >= 0 ? iCat : (iFlowPath >= 0 ? -1 : 0);
        const cExam = iExam >= 0 ? iExam : (iFlowPath >= 0 ? -1 : 1);
        const cSubExam = iSubExam >= 0 ? iSubExam : (iFlowPath >= 0 ? -1 : 2);
        const cStage = hasExplicitStageCol ? iStage : -1;
        const shift = hasExplicitStageCol ? 1 : 0;
        const cDivision = iDivision >= 0 ? iDivision : (isNew10Col && iFlowPath < 0 ? 3 + shift : -1);
        const cTestId = iCatTestId >= 0 ? iCatTestId : (isNew10Col ? 4 + shift : 3);
        const cTestName = iCatTestName >= 0 ? iCatTestName : (isNew10Col ? 5 + shift : -1);
        const cSheetTab = iSheetTab >= 0 ? iSheetTab : (isNew10Col ? 6 + shift : -1);
        const cAccess = iCatAccess >= 0 ? iCatAccess : (isNew10Col ? 7 + shift : -1);
        const cOrder = iOrder >= 0 ? iOrder : (isNew10Col ? 8 + shift : 4);
        const cStatus = iStatus >= 0 ? iStatus : (isNew10Col ? 9 + shift : 5);

        const duplicateIds = new Set<string>();
        let missingCategoryCount = 0;
        const unknownStatuses = new Set<string>();

        let lastCat = '';
        let lastExam = '';
        let lastSub = '';
        let lastStage = '';
        let lastDiv = '';

        for (let r = 1; r < catRows.length; r += 1) {
          const row = catRows[r] || [];
          const rawFlowPath = iFlowPath >= 0 ? String(row[iFlowPath] ?? '').trim() : '';
          const pathParts = splitFlowPath(rawFlowPath);

          let rawCategory = cCat >= 0 ? String(row[cCat] ?? '').trim() : '';
          let rawExam = cExam >= 0 ? String(row[cExam] ?? '').trim() : '';
          let rawSubExam = cSubExam >= 0 ? String(row[cSubExam] ?? '').trim() : '';
          let rawStage = cStage >= 0 ? String(row[cStage] ?? '').trim() : '';
          let rawDivision = cDivision >= 0 ? String(row[cDivision] ?? '').trim() : '';

          if (pathParts.length >= 2) {
            if (pathParts.length >= 5) {
              rawCategory = rawCategory || pathParts[0];
              rawExam = rawExam || pathParts[1];
              rawSubExam = rawSubExam || pathParts[2];
              rawStage = rawStage || pathParts[3];
              rawDivision = rawDivision || pathParts.slice(4).join(' - ');
            } else if (pathParts.length === 4) {
              rawCategory = rawCategory || pathParts[0];
              rawExam = rawExam || pathParts[1];
              rawSubExam = rawSubExam || pathParts[2];
              rawDivision = rawDivision || pathParts[3];
            } else if (pathParts.length === 3) {
              rawCategory = rawCategory || pathParts[0];
              rawExam = rawExam || pathParts[1];
              rawDivision = rawDivision || pathParts[2];
            } else if (pathParts.length === 2) {
              rawExam = rawExam || pathParts[0];
              rawDivision = rawDivision || pathParts[1];
            }
          }

          const testName = cTestName >= 0 ? String(row[cTestName] ?? '').trim() : '';
          const sheetTabName = cSheetTab >= 0 ? String(row[cSheetTab] ?? '').trim() : '';
          const rawTestId = cTestId >= 0 ? String(row[cTestId] ?? '').trim() : '';
          const testId = rawTestId || sheetTabName || testName;
          const accessRaw = cAccess >= 0 ? String(row[cAccess] ?? '').trim() : '';
          const rawOrder = cOrder >= 0 ? String(row[cOrder] ?? '').trim() : '';
          const rawStatus = cStatus >= 0 ? String(row[cStatus] ?? '').trim() : '';

          if (!testId && !rawCategory && !rawExam && !rawSubExam && !sheetTabName) continue;
          if (!testId) continue;

          // Safe grouped-sheet fill-down (resets child levels whenever any parent level changes)
          if (rawCategory && rawCategory.toLowerCase() !== lastCat.toLowerCase()) {
            lastExam = '';
            lastSub = '';
            lastStage = '';
            lastDiv = '';
          }
          if (rawExam && rawExam.toLowerCase() !== lastExam.toLowerCase()) {
            lastSub = '';
            lastStage = '';
            lastDiv = '';
          }
          if (rawSubExam && rawSubExam.toLowerCase() !== lastSub.toLowerCase()) {
            lastStage = '';
            lastDiv = '';
          }
          if (rawStage && rawStage.toLowerCase() !== lastStage.toLowerCase()) {
            lastDiv = '';
          }

          const effCategory = rawCategory || (rawExam && rawExam.toLowerCase() === lastExam.toLowerCase() ? lastCat : (!rawExam && lastCat ? lastCat : ''));
          const effExam = rawExam || lastExam;
          const effSubRaw = rawSubExam || (!rawExam && lastSub ? lastSub : '');
          const effStageRaw = rawStage || (!rawSubExam && !rawExam && lastStage ? lastStage : '');
          const effDivision = rawDivision || (!rawSubExam && !rawExam && !rawStage && lastDiv ? lastDiv : '');

          const parsedPair = splitSubExamAndStage(effSubRaw, effStageRaw);
          const subExam = effSubRaw ? parsedPair.subExam : '';
          const stage = parsedPair.stage;

          if (effCategory) lastCat = effCategory;
          if (effExam) lastExam = effExam;
          if (effSubRaw) lastSub = effSubRaw;
          if (effStageRaw) lastStage = effStageRaw;
          if (effDivision) lastDiv = effDivision;

          const key = testId.toLowerCase();
          if (catalogMap.has(key)) {
            duplicateIds.add(testId);
            continue;
          }
          if (!effCategory) missingCategoryCount += 1;

          const parsedOrder = Number(rawOrder.replace(/[^0-9]/g, ''));
          const entry: ExamCatalogEntry = {
            category: (effCategory || 'General').slice(0, 64),
            exam: (effExam || result.examTitle || fallbackExamName).slice(0, 80),
            subExam: subExam.slice(0, 80),
            ...(stage ? { stage: stage.slice(0, 48) } : {}),
            division: effDivision.slice(0, 48),
            testId: testId.slice(0, 80),
            testName: testName.slice(0, 120),
            sheetTabName: sheetTabName.slice(0, 100),
            access: accessRaw ? normalizeAccessValue(accessRaw) : 'Open',
            displayOrder: Number.isFinite(parsedOrder) && parsedOrder > 0 ? Math.floor(parsedOrder) : r,
            status: parseCatalogStatus(rawStatus, unknownStatuses),
          };
          catalogMap.set(key, entry);
          const nk = normTestKey(testId);
          if (nk && !catalogNormMap.has(nk)) catalogNormMap.set(nk, entry);
          if (sheetTabName) {
            const tabKey = sheetTabName.trim().toLowerCase();
            catalogByUniqueTab.set(tabKey, catalogByUniqueTab.has(tabKey) ? null : entry);
          }
          result.catalogEntries.push(entry);
        }

        // Dynamic sibling-prefix grouping across ALL exams (handles custom stage names too)
        const byCatExam = new Map<string, ExamCatalogEntry[]>();
        for (const entry of result.catalogEntries) {
          const ck = `${entry.category.toLowerCase()}::${entry.exam.toLowerCase()}`;
          const arr = byCatExam.get(ck) || [];
          arr.push(entry);
          byCatExam.set(ck, arr);
        }
        for (const bucket of byCatExam.values()) {
          const grouped = groupSubExamsBySharedPrefix(
            bucket,
            (e) => e.subExam,
            (e) => e.stage || ''
          );
          for (const g of grouped) {
            g.item.subExam = g.subExam;
            if (g.stage) g.item.stage = g.stage;
          }
        }

        if (duplicateIds.size > 0) {
          result.catalogWarnings.push(
            `Exam Catalog duplicate Test ID(s): ${Array.from(duplicateIds).slice(0, 5).join(', ')}`
          );
        }
        if (missingCategoryCount > 0) {
          result.catalogWarnings.push(
            `Exam Catalog has ${missingCategoryCount} row(s) missing Category — defaulted to "General".`
          );
        }
        if (unknownStatuses.size > 0) {
          result.catalogWarnings.push(
            `Exam Catalog unknown Status value(s): ${Array.from(unknownStatuses).slice(0, 5).join(', ')} — treated as "Live".`
          );
        }
      }
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|permission|unauthenticated|forbidden/i.test(msg)) throw err;
      // Optional tab failure never breaks live tests
    }
  }

  // 3. Determine candidate question tabs:
  //    - When `Exam Catalog` is populated, treat it as the SINGLE SOURCE OF TRUTH and read strictly from its listed `Sheet Tab Name`s.
  //    - Zero-damage fallback: when `Exam Catalog` is missing or empty, log one non-blocking warning and read `Questions` / auto-discovered tabs under `General`.
  const skipTabPattern = /^(exam[\s_-]*catalog|rules.*flow|flow.*section|syllabus|instructions?|guide|readme|summary|notes?|config|settings?)$/i;
  const candidateTabSet = new Map<string, string>(); // lower -> actual sheet tab name
  const actualTabByLower = new Map(tabs.map((t) => [t.trim().toLowerCase(), t]));
  const hasActiveCatalog = Boolean(catalogTab) && result.catalogEntries.length > 0;
  const defaultQuestionsTab =
    tabs.find((t) => /^questions?$/i.test(t.trim())) ||
    tabs.find((t) => /question/i.test(t) && !skipTabPattern.test(t.trim())) ||
    '';

  if (hasActiveCatalog) {
    for (const entry of result.catalogEntries) {
      if (entry.status === 'hidden') continue;
      if (entry.sheetTabName) {
        const match = actualTabByLower.get(entry.sheetTabName.trim().toLowerCase());
        if (match) {
          candidateTabSet.set(match.toLowerCase(), match);
        } else if (entry.status === 'live') {
          result.catalogWarnings.push(
            `Exam Catalog tab "${entry.sheetTabName}" for Test ID "${entry.testId}" was not found.`
          );
        }
      } else if (entry.status === 'live') {
        result.catalogWarnings.push(
          `Exam Catalog row "${entry.testId}" is missing Sheet Tab Name.`
        );
      }
    }
  } else {
    for (const t of tabs) {
      const low = t.trim().toLowerCase();
      if (skipTabPattern.test(t.trim())) continue;
      if (!candidateTabSet.has(low)) {
        candidateTabSet.set(low, t);
      }
    }
  }

  const candidateTabs = Array.from(candidateTabSet.values());
  if (candidateTabs.length === 0 && !hasActiveCatalog) {
    const fallbackTab = defaultQuestionsTab || tabs[0];
    if (fallbackTab) candidateTabs.push(fallbackTab);
  }

  const sectionOrderMap = new Map<string, number>();
  const sectionMinsMap = new Map<string, number>();
  result.sections.forEach((sec, idx) => {
    sectionOrderMap.set(sec.name.trim().toLowerCase(), idx);
    if (sec.minutes > 0) sectionMinsMap.set(sec.name.trim().toLowerCase(), sec.minutes);
  });

  type TestGroupInternal = {
    testId: string;
    section: string;
    testName: string;
    isFree: boolean;
    access: UnifiedAccess;
    accessTier: ExamAccessTier;
    unlockDate?: string;
    sectionLockOneWay: boolean;
    difficulty?: 'Easy' | 'Medium' | 'Hard';
    badgeText?: string;
    category?: string;
    examName?: string;
    subExam?: string;
    division?: string;
    sheetTabName?: string;
    displayOrder?: number;
    catalogStatus?: ExamCatalogStatus;
    durationMinutes: number;
    sectionalTimers?: Array<{ section: string; durationMinutes: number }>;
    positiveMarks: number;
    negativeMarks: number;
    questions: ImportedSheetQuestionRow[];
  };

  const groupMap = new Map<string, TestGroupInternal>();
  const emptyTabWarnings: string[] = [];
  let validQuestionTabCount = 0;

  // Fetch all candidate tabs in parallel batches (never swallow auth/permission errors!)
  let fetchedTabCount = 0;
  const totalCandidateTabs = Math.max(1, candidateTabs.length);
  onProgress?.({
    stage: 'Reading Exam Catalog',
    completed: 0,
    total: totalCandidateTabs,
    unit: 'tabs',
    percent: 18,
  });

  const batchFetchTab = async (tabName: string): Promise<{ tabName: string; rows: string[][] }> => {
    try {
      const qRes = await googleApiFetch<{ values?: string[][] }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`'${tabName}'!A:Z`)}?valueRenderOption=FORMATTED_VALUE`,
        { timeoutMs: 30000 }
      );
      fetchedTabCount += 1;
      onProgress?.({
        stage: `Reading ${tabName}`,
        completed: fetchedTabCount,
        total: totalCandidateTabs,
        unit: 'tabs',
        percent: 18 + Math.round((fetchedTabCount / totalCandidateTabs) * 30),
      });
      return { tabName, rows: qRes.values || [] };
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|permission|unauthenticated|forbidden/i.test(msg)) throw err;
      result.catalogWarnings.push(`Could not read tab "${tabName}": ${msg || 'read error'}`);
      fetchedTabCount += 1;
      onProgress?.({
        stage: `Skipped ${tabName}`,
        completed: fetchedTabCount,
        total: totalCandidateTabs,
        unit: 'tabs',
        percent: 18 + Math.round((fetchedTabCount / totalCandidateTabs) * 30),
      });
      return { tabName, rows: [] };
    }
  };

  const fetchedTabs = await Promise.all(candidateTabs.map(batchFetchTab));

  const listedTabLowers = new Set(
    result.catalogEntries.map((e) => e.sheetTabName.trim().toLowerCase()).filter(Boolean)
  );

  for (const { tabName, rows: qRows } of fetchedTabs) {
    const isExplicitlyListed = listedTabLowers.has(tabName.trim().toLowerCase());
    if (qRows.length === 0 || !qRows[0]?.length) {
      if (isExplicitlyListed) {
        emptyTabWarnings.push(tabName);
      }
      continue;
    }

    const rawHeaders = qRows[0].map(normHeader);
    const findIdx = (aliases: string[]): number =>
      rawHeaders.findIndex((h) => aliases.includes(h));

    const iTestId = findIdx(['testid', 'testcode', 'paperid', 'slug', 'uniqueid']);
    const iTestName = findIdx(['testname', 'testtitle', 'papertitle', 'title', 'setname']);
    const iSection = findIdx(['section', 'sectionname', 'series', 'tab']);
    const iQNo = findIdx(['qno', 'questionorder', 'qorder', 'orderindex', 'questionno', 'srno', 'sno', 'qnumber', 'questionnumber']);
    const iPassageId = findIdx(['passageid', 'diid', 'groupid']);
    const iAccess = findIdx(['access', 'free', 'isfree', 'tier', 'type', 'paid']);
    const iVisible = findIdx(['visible', 'isvisible', 'show', 'published', 'ispublished']);
    const iUnlock = findIdx(['unlockdate', 'releasedate', 'availablefrom', 'golivedate']);
    const iSecLock = findIdx(['sectionlock', 'sectionlockoneway', 'onelock', 'strictsectionlock']);
    const iDiff = findIdx(['difficulty', 'level']);
    const iBadge = findIdx(['badge', 'badgetext', 'label', 'ribbon']);
    const iTopic = findIdx(['topic', 'subject', 'chapter']);
    const iPrompt = findIdx(['question', 'prompt', 'questiontext', 'stem']);
    const iTable = findIdx(['table', 'tabledata', 'ditable', 'passagetable']);
    const iImage = findIdx(['image', 'imageurl', 'diagramurl', 'charturl', 'imgurl']);
    const iA = findIdx(['optiona', 'opta', 'a', 'choicea', 'option1', 'opt1']);
    const iB = findIdx(['optionb', 'optb', 'b', 'choiceb', 'option2', 'opt2']);
    const iC = findIdx(['optionc', 'optc', 'c', 'choicec', 'option3', 'opt3']);
    const iD = findIdx(['optiond', 'optd', 'd', 'choiced', 'option4', 'opt4']);
    const iAns = findIdx(['answer', 'correctindex', 'correctanswer', 'correctoption', 'ans', 'correct', 'rightanswer', 'answerkey', 'key']);
    const iSol = findIdx(['solution', 'explanation', 'rationale']);
    const iTip = findIdx(['tip', 'shortcuttip', 'shortcut', 'trick', 'hint']);

    // Optional per-row override columns (fall back to Rules & Flow defaults when omitted)
    const iMins = findIdx(['minutes', 'duration', 'durationmins', 'durationminutes']);
    const iPos = findIdx(['marks', 'positivemarks', 'markspercorrect', 'plusmarks']);
    const iNeg = findIdx(['penalty', 'negativemarks', 'negmarks', 'minusmarks']);

    const missing: string[] = [];
    if (iTestName < 0) missing.push('Test Name');
    if (iSection < 0) missing.push('Section');
    if (iPrompt < 0) missing.push('Question');
    if (iA < 0) missing.push('Option A');
    if (iB < 0) missing.push('Option B');
    if (iC < 0) missing.push('Option C');
    if (iD < 0) missing.push('Option D');
    if (iAns < 0) missing.push('Answer');

    if (missing.length > 0) {
      // If it was an extra non-question tab, skip silently; if it's the only/explicit tab, track warning
      if (isExplicitlyListed || candidateTabs.length === 1 || /^questions?$/i.test(tabName.trim())) {
        if (candidateTabs.length === 1 || /^questions?$/i.test(tabName.trim())) {
          result.missingRequiredHeaders = missing;
        } else {
          result.catalogWarnings.push(
            `Tab "${tabName}" skipped — missing columns: ${missing.join(', ')}`
          );
        }
      }
      continue;
    }

    validQuestionTabCount += 1;
    result.discoveredQuestionTabs.push(tabName);

    let tabQuestionCount = 0;
    for (let r = 1; r < qRows.length; r += 1) {
      const row = qRows[r] || [];
      const prompt = String(row[iPrompt] ?? '').trim();
      if (prompt.length < 3) continue;
      const isVisible = iVisible >= 0 ? parseYesNo(String(row[iVisible] ?? 'Yes'), true) : true;
      if (!isVisible) continue;

      const section = String(row[iSection] ?? '').trim() || 'General';
      const secKey = section.toLowerCase();
      const rawTestId = iTestId >= 0 ? String(row[iTestId] ?? '').trim() : '';
      const testName = String(row[iTestName] ?? '').trim() || tabName || 'Practice Test 1';
      const testId =
        rawTestId ||
        testName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 64) ||
        `test_${r}`;
      const qNoParsed = iQNo >= 0 ? Math.floor(Number(String(row[iQNo] ?? '').replace(/[^0-9]/g, ''))) : 0;
      const qNo = qNoParsed > 0 ? qNoParsed : r;
      const passageId = iPassageId >= 0 ? String(row[iPassageId] ?? '').trim().slice(0, 80) : '';
      const accessRaw = iAccess >= 0 ? String(row[iAccess] ?? 'Open') : 'Open';
      const unifiedAccess = normalizeAccessValue(accessRaw);
      const accessTier = parseAccessTier(accessRaw);
      const isFree = unifiedAccess === 'Open';
      const unlockDate = iUnlock >= 0 ? parseUnlockDateIST(String(row[iUnlock] ?? '')) : '';
      const sectionLockOneWay = iSecLock >= 0 ? parseYesNo(String(row[iSecLock] ?? 'No'), false) : false;

      const diffRaw = iDiff >= 0 ? String(row[iDiff] ?? '').trim().toLowerCase() : '';
      const qDiff: 'easy' | 'moderate' | 'hard' | undefined =
        diffRaw === 'easy'
          ? 'easy'
          : diffRaw === 'hard'
          ? 'hard'
          : diffRaw === 'medium' || diffRaw === 'moderate'
          ? 'moderate'
          : undefined;
      const cardDiff: 'Easy' | 'Medium' | 'Hard' | undefined =
        diffRaw === 'easy'
          ? 'Easy'
          : diffRaw === 'hard'
          ? 'Hard'
          : diffRaw === 'medium' || diffRaw === 'moderate'
          ? 'Medium'
          : undefined;
      const badgeText = iBadge >= 0 ? String(row[iBadge] ?? '').trim().slice(0, 28) : '';

      const minsRaw = iMins >= 0 ? String(row[iMins] ?? '').replace(/[^0-9.]/g, '') : '';
      const posRaw = iPos >= 0 ? String(row[iPos] ?? '').replace(/[^0-9.]/g, '') : '';
      const negRaw = iNeg >= 0 ? String(row[iNeg] ?? '').replace(/[^0-9.]/g, '') : '';
      const secDefaultMins = sectionMinsMap.get(secKey) || result.durationMinutes;
      const mins = Math.max(5, Math.round(minsRaw !== '' ? Number(minsRaw) : secDefaultMins));
      const pos = Math.max(0.25, posRaw !== '' ? Number(posRaw) : result.positiveMarks);
      const neg = Math.max(0, negRaw !== '' ? Number(negRaw) : result.negativeMarks);

      const tableData = iTable >= 0 ? String(row[iTable] ?? '').trim().slice(0, 8000) : '';
      const imgRaw = iImage >= 0 ? String(row[iImage] ?? '').trim() : '';
      const optA = String(row[iA] ?? 'Option A').trim();
      const optB = String(row[iB] ?? 'Option B').trim();
      const optC = String(row[iC] ?? 'Option C').trim();
      const optD = String(row[iD] ?? 'Option D').trim();
      const ansRaw = String(row[iAns] ?? 'A').trim();
      const topic = iTopic >= 0 ? String(row[iTopic] ?? '').trim() || section : section;
      const explanation =
        iSol >= 0
          ? String(row[iSol] ?? '').trim() || 'Refer to the solution note in Google Sheet.'
          : 'Refer to the solution note in Google Sheet.';
      const shortcutTip = iTip >= 0 ? String(row[iTip] ?? '').trim() : '';

      const item: ImportedSheetQuestionRow = {
        testId,
        testName,
        section,
        qNo,
        ...(passageId ? { passageId } : {}),
        isFree,
        access: unifiedAccess,
        accessTier,
        isVisible,
        ...(unlockDate ? { unlockDate } : {}),
        sectionLockOneWay,
        ...(qDiff ? { difficulty: qDiff } : {}),
        ...(badgeText ? { badgeText } : {}),
        durationMinutes: mins,
        ...(sectionMinsMap.get(secKey) ? { sectionDurationMins: sectionMinsMap.get(secKey) } : {}),
        positiveMarks: pos,
        negativeMarks: neg,
        topic,
        prompt,
        ...(tableData ? { tableData } : {}),
        ...(imgRaw ? { imageUrl: imgRaw } : {}),
        options: [optA, optB, optC, optD],
        correctIndex: parseAnswerIndex(ansRaw),
        explanation,
        shortcutTip,
      };
      result.questions.push(item);
      tabQuestionCount += 1;

      const gKey = testId.toLowerCase();
      let group = groupMap.get(gKey);
      if (!group) {
        group = {
          testId,
          section,
          testName,
          isFree,
          access: unifiedAccess,
          accessTier,
          ...(unlockDate ? { unlockDate } : {}),
          sectionLockOneWay,
          ...(cardDiff ? { difficulty: cardDiff } : {}),
          ...(badgeText ? { badgeText } : {}),
          sheetTabName: tabName,
          durationMinutes: mins,
          positiveMarks: pos,
          negativeMarks: neg,
          questions: [],
        };
        groupMap.set(gKey, group);
      } else {
        if (unifiedAccess === 'Locked') {
          group.isFree = false;
          group.access = 'Locked';
          group.accessTier = 'paid';
        }
        if (!group.unlockDate && unlockDate) group.unlockDate = unlockDate;
        if (sectionLockOneWay) group.sectionLockOneWay = true;
        if (!group.difficulty && cardDiff) group.difficulty = cardDiff;
        if (!group.badgeText && badgeText) group.badgeText = badgeText;
      }
      group.questions.push(item);

      if (!result.sections.some((s) => s.name.toLowerCase() === secKey)) {
        sectionOrderMap.set(secKey, sectionOrderMap.size);
        result.sections.push({ name: section, minutes: mins, questionCount: 0, topics: [] });
      }
    }

    result.rowsByTab?.push({ tabName, rows: tabQuestionCount });
    if (tabQuestionCount === 0 && isExplicitlyListed) {
      emptyTabWarnings.push(tabName);
    }
  }

  if (validQuestionTabCount === 0 && result.catalogEntries.length === 0) {
    result.headerValidationFailed = true;
    if (result.missingRequiredHeaders.length === 0) {
      result.missingRequiredHeaders = [...REQUIRED_EXAM_SHEET_HEADERS];
    }
    return result;
  }

  if (emptyTabWarnings.length > 0) {
    result.catalogWarnings.push(
      `Empty test tab(s) skipped safely: ${emptyTabWarnings.slice(0, 5).join(', ')}`
    );
  }

  // Deterministic sort: Section (Rules & Flow order, then alphabetical) -> Q No ascending
  const compareQuestions = (a: ImportedSheetQuestionRow, b: ImportedSheetQuestionRow) => {
    const oa = sectionOrderMap.get(a.section.toLowerCase()) ?? 9999;
    const ob = sectionOrderMap.get(b.section.toLowerCase()) ?? 9999;
    if (oa !== ob) return oa - ob;
    const secCmp = a.section.localeCompare(b.section);
    if (secCmp !== 0) return secCmp;
    return a.qNo - b.qNo;
  };

  result.questions.sort(compareQuestions);
  for (const grp of groupMap.values()) {
    grp.questions.sort(compareQuestions);
    // Build ordered per-section timers from Rules & Flow (for multi-section exams like SBI Clerk Prelims)
    const seenSecs = new Set<string>();
    const secTimers: Array<{ section: string; durationMinutes: number }> = [];
    for (const q of grp.questions) {
      const k = q.section.trim().toLowerCase();
      if (seenSecs.has(k)) continue;
      seenSecs.add(k);
      const mins = q.sectionDurationMins || sectionMinsMap.get(k) || 0;
      if (mins > 0) secTimers.push({ section: q.section, durationMinutes: mins });
    }
    if (secTimers.length > 1) {
      grp.sectionalTimers = secTimers;
      grp.durationMinutes = secTimers.reduce((sum, st) => sum + st.durationMinutes, 0);
    } else if (secTimers.length === 1) {
      grp.durationMinutes = secTimers[0].durationMinutes;
    }
    // Propagate first non-empty tableData/imageUrl across consecutive rows sharing the same Passage ID
    const passageRef = new Map<string, { tableData?: string; imageUrl?: string }>();
    for (const q of grp.questions) {
      if (!q.passageId) continue;
      const prev = passageRef.get(q.passageId) || {};
      if (q.tableData && !prev.tableData) prev.tableData = q.tableData;
      if (q.imageUrl && !prev.imageUrl) prev.imageUrl = q.imageUrl;
      passageRef.set(q.passageId, prev);
    }
    for (const q of grp.questions) {
      if (!q.passageId) continue;
      const ref = passageRef.get(q.passageId);
      if (ref?.tableData && !q.tableData) q.tableData = ref.tableData;
      if (ref?.imageUrl && !q.imageUrl) q.imageUrl = ref.imageUrl;
    }
  }

  const resolveCatalogMatch = (testId: string, sheetTabName?: string): ExamCatalogEntry | undefined => {
    const exact = catalogMap.get(testId.toLowerCase());
    if (exact) return exact;
    const norm = catalogNormMap.get(normTestKey(testId));
    if (norm) return norm;
    if (sheetTabName) {
      const uniqueTab = catalogByUniqueTab.get(sheetTabName.trim().toLowerCase());
      if (uniqueTab) return uniqueTab;
    }
    return undefined;
  };

  const matchedCatalogIds = new Set<string>();
  for (const grp of groupMap.values()) {
    const m = resolveCatalogMatch(grp.testId, grp.sheetTabName);
    if (m) matchedCatalogIds.add(m.testId.toLowerCase());
  }

  // Only include tests that actually exist with real questions — never fabricate empty placeholder tests.
  const missingLiveIds: string[] = [];
  for (const entry of result.catalogEntries) {
    const key = entry.testId.toLowerCase();
    if (groupMap.has(key) || matchedCatalogIds.has(key)) continue;
    if (entry.status === 'live') {
      missingLiveIds.push(entry.testId);
    }
  }
  if (missingLiveIds.length > 0) {
    result.catalogWarnings.push(
      `Exam Catalog Live Test ID(s) with no rows loaded: ${missingLiveIds.slice(0, 5).join(', ')}`
    );
  }

  // Preserve the Sheet's exact Division value verbatim for n dynamic divisions;
  // only fall back to the row's section label or 'General' when Division is blank.
  const resolveDivision = (explicitDiv: string | undefined, section: string): string => {
    const clean = (explicitDiv || '').trim();
    if (clean) return clean.slice(0, 48);
    const sec = (section || '').trim();
    return sec ? sec.slice(0, 48) : 'General';
  };

  const unlistedTestIds: string[] = [];
  result.testsBySection = Array.from(groupMap.values())
    .map((grp, idx) => {
      const match = resolveCatalogMatch(grp.testId, grp.sheetTabName);
      if (!match) {
        if (hasActiveCatalog) {
          unlistedTestIds.push(grp.testId);
        }
        return {
          ...grp,
          category: grp.category || 'General',
          examName: grp.examName || result.examTitle || fallbackExamName,
          subExam: grp.subExam || grp.section,
          division: resolveDivision(grp.division, grp.section),
          displayOrder: grp.displayOrder ?? 1000 + idx,
          // Strict catalog mode: keep unlisted rows hidden so Exam Catalog is the sole flow controller
          catalogStatus: hasActiveCatalog
            ? ('hidden' as ExamCatalogStatus)
            : grp.catalogStatus || ('live' as ExamCatalogStatus),
        };
      }
      const unifiedAccess = match.access;
      return {
        ...grp,
        testName: match.testName || grp.testName,
        isFree: unifiedAccess === 'Open',
        access: unifiedAccess,
        accessTier: (unifiedAccess === 'Open' ? 'free' : 'paid') as ExamAccessTier,
        category: match.category,
        examName: match.exam,
        subExam: match.subExam || grp.section,
        ...(match.stage ? { stage: match.stage } : {}),
        division: resolveDivision(match.division || grp.division, grp.section),
        sheetTabName: match.sheetTabName || grp.sheetTabName,
        displayOrder: match.displayOrder,
        catalogStatus: match.status,
      };
    })
    .sort((a, b) => (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999));

  if (unlistedTestIds.length > 0) {
    result.catalogWarnings.push(
      `Skipped ${unlistedTestIds.length} Test ID(s) not listed in Exam Catalog: ${unlistedTestIds.slice(0, 5).join(', ')}`
    );
  }

  return result;
}

export interface DiscoveredDriveSpreadsheet {
  id: string;
  name: string;
  webViewLink: string;
  modifiedTime?: string;
  folderPath?: string;
}

/**
 * Recursively scans an exam's Google Drive folder and any subfolders inside it
 * (up to depth 3) to auto-discover every live Google Sheet — including newly added
 * Sheets or replacement Sheets that replaced a deleted one.
 */
export async function discoverSheetsInDriveFolderClient(
  folderUrlOrId: string,
  options?: { maxDepth?: number; maxFolders?: number; maxSheets?: number }
): Promise<DiscoveredDriveSpreadsheet[]> {
  const rootFolderId = extractDriveOrSheetId(folderUrlOrId);
  if (!rootFolderId) return [];
  assertWorkspaceOwnerSession();

  const maxDepth = options?.maxDepth ?? 3;
  const maxFolders = options?.maxFolders ?? 30;
  const maxSheets = options?.maxSheets ?? 40;

  const visitedFolders = new Set<string>([rootFolderId]);
  const seenSheets = new Set<string>();
  const discovered: DiscoveredDriveSpreadsheet[] = [];
  const queue: Array<{ id: string; depth: number; path: string }> = [
    { id: rootFolderId, depth: 0, path: '' },
  ];

  while (queue.length > 0 && visitedFolders.size <= maxFolders && discovered.length < maxSheets) {
    const current = queue.shift()!;
    let pageToken: string | undefined;

    do {
      const q = `'${current.id.replace(/['\\]/g, '')}' in parents and trashed = false`;
      const params = new URLSearchParams({
        q,
        fields: 'nextPageToken,files(id,name,mimeType,webViewLink,modifiedTime)',
        pageSize: '100',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const res = await googleApiFetch<{
        nextPageToken?: string;
        files?: Array<{
          id?: string;
          name?: string;
          mimeType?: string;
          webViewLink?: string;
          modifiedTime?: string;
        }>;
      }>(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
        timeoutMs: 20000,
      });

      const files = Array.isArray(res.files) ? res.files : [];
      for (const file of files) {
        const id = (file.id || '').trim();
        const name = (file.name || '').trim();
        const mime = (file.mimeType || '').trim();
        if (!id || !name) continue;

        if (mime === 'application/vnd.google-apps.spreadsheet') {
          if (!seenSheets.has(id) && discovered.length < maxSheets) {
            seenSheets.add(id);
            discovered.push({
              id,
              name,
              webViewLink:
                file.webViewLink || `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit`,
              ...(file.modifiedTime ? { modifiedTime: file.modifiedTime } : {}),
              ...(current.path ? { folderPath: current.path } : {}),
            });
          }
        } else if (
          mime === 'application/vnd.google-apps.folder' &&
          current.depth < maxDepth &&
          !visitedFolders.has(id) &&
          visitedFolders.size < maxFolders
        ) {
          visitedFolders.add(id);
          queue.push({
            id,
            depth: current.depth + 1,
            path: current.path ? `${current.path} / ${name}` : name,
          });
        }
      }

      pageToken = res.nextPageToken || undefined;
    } while (pageToken && discovered.length < maxSheets);
  }

  return discovered;
}

/**
 * Auto-discovers ALL Google Sheets inside an exam's Drive folder & nested subfolders
 * and merges their Exam Catalog, Rules & Flow, sections, tests, and questions into
 * one unified ImportedExamSheetFlow. Automatically skips and heals a deleted/replaced
 * Sheet link when a live replacement Sheet exists in the same folder.
 */
export async function readExamFlowFromFolderAndSheets(params: {
  sheetUrlOrId?: string;
  driveFolderUrlOrId?: string;
  fallbackExamName: string;
  onProgress?: (p: {
    stage: string;
    completed: number;
    total: number;
    unit: 'tabs' | 'questions' | 'items';
    percent: number;
  }) => void;
}): Promise<ImportedExamSheetFlow> {
  const { sheetUrlOrId = '', driveFolderUrlOrId = '', fallbackExamName, onProgress } = params;
  const primarySheetId = extractDriveOrSheetId(sheetUrlOrId);
  const folderId = extractDriveOrSheetId(driveFolderUrlOrId);

  assertWorkspaceOwnerSession();

  let discovered: DiscoveredDriveSpreadsheet[] = [];
  if (folderId) {
    onProgress?.({
      stage: 'Scanning Drive Folder',
      completed: 0,
      total: 0,
      unit: 'tabs',
      percent: 3,
    });
    try {
      discovered = await discoverSheetsInDriveFolderClient(folderId);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|permission|unauthenticated|forbidden/i.test(msg)) throw err;
      // Non-fatal: fall back to direct sheetUrlOrId if folder scan fails (e.g. deleted folder)
      discovered = [];
    }
  }

  const candidateMap = new Map<string, { id: string; name: string; url: string }>();
  const primaryStillInFolder = primarySheetId
    ? discovered.some((s) => s.id === primarySheetId)
    : false;

  // Keep primary sheet first if it's still in the folder (or if no folder scan found alternatives)
  if (primarySheetId && (primaryStillInFolder || discovered.length === 0)) {
    const match = discovered.find((s) => s.id === primarySheetId);
    candidateMap.set(primarySheetId, {
      id: primarySheetId,
      name: match?.name || fallbackExamName,
      url:
        match?.webViewLink ||
        `https://docs.google.com/spreadsheets/d/${encodeURIComponent(primarySheetId)}/edit`,
    });
  }

  // Add every discovered Sheet inside the folder & nested subfolders
  for (const s of discovered) {
    if (!candidateMap.has(s.id)) {
      candidateMap.set(s.id, { id: s.id, name: s.name, url: s.webViewLink });
    }
  }

  const candidates = Array.from(candidateMap.values());
  if (candidates.length === 0) {
    throw new Error(
      'No Google Sheet found in this exam Drive folder yet. Add or replace a Sheet inside the folder and click Sync again.'
    );
  }

  // Fast path: single sheet
  if (candidates.length === 1) {
    const single = candidates[0];
    const flow = await readExamFlowAndQuestionsFromSheet(single.url, fallbackExamName, onProgress);
    const shouldHeal = Boolean(primarySheetId && primarySheetId !== single.id) || (!primarySheetId && Boolean(single.url));
    return {
      ...flow,
      discoveredSheetCount: 1,
      discoveredSheetNames: [flow.spreadsheetTitle || single.name],
      ...(shouldHeal ? { autoHealedSheetUrl: single.url } : {}),
    };
  }

  // Multi-sheet path: read every Sheet inside the exam Drive folder & nested subfolders
  const merged: ImportedExamSheetFlow = {
    examTitle: fallbackExamName.trim(),
    workbookTabs: [],
    rowsByTab: [],
    durationMinutes: 60,
    positiveMarks: 1,
    negativeMarks: 0.25,
    sections: [],
    flowSteps: [],
    rules: [],
    questions: [],
    headerValidationFailed: false,
    missingRequiredHeaders: [],
    catalogEntries: [],
    catalogWarnings: [],
    discoveredQuestionTabs: [],
    discoveredSheetCount: 0,
    discoveredSheetNames: [],
    testsBySection: [],
  };

  const sectionMap = new Map<string, ImportedSheetSection>();
  const flowStepSet = new Set<string>();
  const ruleSet = new Set<string>();
  const catalogByTestId = new Map<string, ExamCatalogEntry>();
  const testGroupById = new Map<string, ImportedExamSheetFlow['testsBySection'][number]>();
  const seenTabs = new Set<string>();
  const seenDiscoveredTabs = new Set<string>();
  let primaryReadable = false;
  let validSheetCount = 0;
  let firstWorkingUrl = '';
  let lastMissingHeaders: string[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i];
    const sheetStartPct = 5 + Math.round((i / candidates.length) * 40);
    const sheetSpanPct = Math.max(4, Math.round(40 / candidates.length));

    let flow: ImportedExamSheetFlow;
    try {
      flow = await readExamFlowAndQuestionsFromSheet(cand.url, fallbackExamName, (p) => {
        const innerRatio = Math.max(0, Math.min(1, p.percent / 100));
        onProgress?.({
          stage: `[${i + 1}/${candidates.length}] ${p.stage}`,
          completed: p.completed,
          total: p.total,
          unit: p.unit,
          percent: Math.min(48, sheetStartPct + Math.round(innerRatio * sheetSpanPct)),
        });
      });
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : '';
      if (/401|403|permission|unauthenticated|forbidden/i.test(msg)) throw err;
      if (/\b404\b|not found/i.test(msg)) {
        // Skip deleted/missing Sheet when other Sheets exist in the folder
        continue;
      }
      merged.catalogWarnings.push(`Could not read Sheet "${cand.name}": ${msg || 'read error'}`);
      continue;
    }

    if (flow.headerValidationFailed) {
      if (flow.missingRequiredHeaders.length > 0) {
        lastMissingHeaders = flow.missingRequiredHeaders;
      }
      merged.catalogWarnings.push(
        `Skipped Sheet "${flow.spreadsheetTitle || cand.name}" — no matching question columns found.`
      );
      continue;
    }

    validSheetCount += 1;
    if (!firstWorkingUrl) firstWorkingUrl = cand.url;
    if (cand.id === primarySheetId) primaryReadable = true;
    merged.discoveredSheetNames?.push(flow.spreadsheetTitle || cand.name);

    if (!merged.spreadsheetId) {
      merged.spreadsheetId = flow.spreadsheetId || cand.id;
      merged.spreadsheetTitle = flow.spreadsheetTitle || cand.name;
      merged.durationMinutes = flow.durationMinutes;
      merged.positiveMarks = flow.positiveMarks;
      merged.negativeMarks = flow.negativeMarks;
      if (flow.examTitle) merged.examTitle = flow.examTitle;
    }

    for (const t of flow.workbookTabs || []) {
      const label = `${flow.spreadsheetTitle || cand.name}: ${t}`;
      if (!seenTabs.has(label)) {
        seenTabs.add(label);
        merged.workbookTabs?.push(label);
      }
    }
    for (const rt of flow.rowsByTab || []) {
      merged.rowsByTab?.push({
        tabName: candidates.length > 1 ? `${cand.name} / ${rt.tabName}` : rt.tabName,
        rows: rt.rows,
      });
    }
    for (const dt of flow.discoveredQuestionTabs || []) {
      const label = `${cand.name} / ${dt}`;
      if (!seenDiscoveredTabs.has(label)) {
        seenDiscoveredTabs.add(label);
        merged.discoveredQuestionTabs.push(label);
      }
    }
    for (const sec of flow.sections) {
      const key = sec.name.trim().toLowerCase();
      const prev = sectionMap.get(key);
      if (!prev) {
        sectionMap.set(key, { ...sec, topics: [...sec.topics] });
      } else {
        const topicSet = new Set([...prev.topics, ...sec.topics]);
        prev.topics = Array.from(topicSet);
        if (!prev.minutes && sec.minutes) prev.minutes = sec.minutes;
      }
    }
    for (const step of flow.flowSteps) {
      if (!flowStepSet.has(step)) {
        flowStepSet.add(step);
        merged.flowSteps.push(step);
      }
    }
    for (const rule of flow.rules) {
      if (!ruleSet.has(rule)) {
        ruleSet.add(rule);
        merged.rules.push(rule);
      }
    }
    for (const entry of flow.catalogEntries) {
      const key = entry.testId.trim().toLowerCase();
      if (!catalogByTestId.has(key)) {
        catalogByTestId.set(key, entry);
      }
    }
    for (const grp of flow.testsBySection) {
      const key = grp.testId.trim().toLowerCase();
      const prev = testGroupById.get(key);
      // Keep the version with more questions (so a filled replacement Sheet always wins over a blank template)
      if (!prev || grp.questions.length > prev.questions.length) {
        testGroupById.set(key, grp);
      }
    }
    for (const w of flow.catalogWarnings) {
      merged.catalogWarnings.push(`${flow.spreadsheetTitle || cand.name}: ${w}`);
    }
  }

  if (validSheetCount === 0) {
    merged.headerValidationFailed = true;
    merged.missingRequiredHeaders =
      lastMissingHeaders.length > 0 ? lastMissingHeaders : [...REQUIRED_EXAM_SHEET_HEADERS];
    return merged;
  }

  merged.discoveredSheetCount = validSheetCount;
  merged.sections = Array.from(sectionMap.values());
  merged.catalogEntries = Array.from(catalogByTestId.values());
  merged.testsBySection = Array.from(testGroupById.values()).sort(
    (a, b) => (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999)
  );
  // Build merged questions strictly from the winning deduplicated test groups
  merged.questions = merged.testsBySection.flatMap((g) => g.questions);

  if (firstWorkingUrl && (!primarySheetId || !primaryReadable)) {
    merged.autoHealedSheetUrl = firstWorkingUrl;
  }

  if ((merged.discoveredSheetCount ?? 0) > 1) {
    merged.spreadsheetTitle = `${merged.discoveredSheetCount} Sheets in ${fallbackExamName} folder`;
  }

  return merged;
}

/**
 * Moves a single Google Drive file or folder (and everything inside a folder) to Trash.
 * Used strictly during explicit exam deletion so linked files stay intact otherwise.
 * Treats already-deleted items (404) as clean success so repeat deletes never stall.
 */
export async function trashDriveItem(
  fileIdOrUrl: string
): Promise<'trashed' | 'missing' | 'skipped'> {
  const cleanId = extractDriveOrSheetId(fileIdOrUrl);
  if (!cleanId) return 'skipped';

  try {
    await googleApiFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?supportsAllDrives=true&fields=id,trashed`,
      {
        method: 'PATCH',
        body: JSON.stringify({ trashed: true }),
      }
    );
    sharedCoOwnerIdsCache.delete(cleanId);
    return 'trashed';
  } catch (err) {
    if (err instanceof WorkspaceAuthExpiredError) throw err;
    const msg = err instanceof Error ? err.message : '';
    if (/\b404\b|not found|file not found/i.test(msg)) {
      sharedCoOwnerIdsCache.delete(cleanId);
      return 'missing';
    }
    throw err;
  }
}

/**
 * Moves an exam's ENTIRE Google Drive folder (including its Sheet, Images subfolder & any Doc)
 * to Trash. Called ONLY when the admin explicitly deletes that exam.
 */
export async function trashExamWorkspaceBundle(params: {
  examTitle: string;
  folderUrlOrId?: string;
  sheetUrlOrId?: string;
  docUrlOrId?: string;
  imagesFolderUrlOrId?: string;
}): Promise<{ trashedCount: number; errors: string[] }> {
  const targets = new Set<string>();
  const folderId = extractDriveOrSheetId(params.folderUrlOrId || '');
  const sheetId = extractDriveOrSheetId(params.sheetUrlOrId || '');
  const docId = extractDriveOrSheetId(params.docUrlOrId || '');
  const imagesFolderId = extractDriveOrSheetId(params.imagesFolderUrlOrId || '');

  if (folderId) targets.add(folderId);
  if (sheetId) targets.add(sheetId);
  if (docId) targets.add(docId);
  if (imagesFolderId) targets.add(imagesFolderId);

  const cleanLabel = params.examTitle.trim();
  if (cleanLabel) {
    try {
      const examsRoot = await findDriveFileByName({
        name: 'Score Vault - Exams',
        mimeType: 'application/vnd.google-apps.folder',
      });
      const candidateLookups: Array<{ name: string; mimeType: string; parentFolderId?: string }> = [
        {
          name: `Score Vault - ${cleanLabel}`,
          mimeType: 'application/vnd.google-apps.folder',
          parentFolderId: examsRoot?.id,
        },
        {
          name: `${cleanLabel} - Questions`,
          mimeType: 'application/vnd.google-apps.spreadsheet',
          parentFolderId: folderId || examsRoot?.id,
        },
        {
          name: `${cleanLabel} - Rules`,
          mimeType: 'application/vnd.google-apps.document',
          parentFolderId: folderId || examsRoot?.id,
        },
        {
          name: `${cleanLabel} - Images`,
          mimeType: 'application/vnd.google-apps.folder',
          parentFolderId: folderId || examsRoot?.id,
        },
      ];
      for (const lookup of candidateLookups) {
        const hit = await findDriveFileByName(lookup);
        if (hit?.id) targets.add(hit.id);
      }
    } catch {
      // Non-fatal: still trash all explicitly saved IDs below
    }
  }

  let trashedCount = 0;
  const errors: string[] = [];

  for (const id of targets) {
    try {
      const outcome = await trashDriveItem(id);
      if (outcome === 'trashed') trashedCount += 1;
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) throw err;
      const msg = err instanceof Error ? err.message : 'Could not delete Drive item.';
      errors.push(msg);
    }
  }

  return { trashedCount, errors };
}
