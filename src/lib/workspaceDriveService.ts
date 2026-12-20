import {
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';

/**
 * Sole authorized Google Workspace owner account for ALL Score Vault
 * Google Drive folders and Google Sheets.
 */
export const REQUIRED_WORKSPACE_OWNER_EMAIL = 'scorevault47@gmail.com';
export const GOOGLE_OAUTH_CONSENT_FIX_URL =
  'https://console.cloud.google.com/apis/credentials/consent?project=score-vault-edtech';
export const GOOGLE_APIS_LIBRARY_URL =
  'https://console.cloud.google.com/apis/library?project=score-vault-edtech';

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
export const SIMPLE_EXAM_SHEET_HEADERS = [
  'Exam', 'Section', 'Test Name', 'Free', 'Visible',
  'Minutes', 'Marks', 'Penalty', 'Topic',
  'Question', 'Table', 'Image',
  'Option A', 'Option B', 'Option C', 'Option D',
  'Answer', 'Solution', 'Tip',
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

// Strict in-memory token cache (never stored in localStorage / sessionStorage)
let cachedWorkspaceToken: string | null = null;
let cachedWorkspaceEmail: string | null = null;
let isConnectingWorkspace = false;
let authListenerAttached = false;

type SessionListener = (state: { connected: boolean; email: string | null }) => void;
const listeners = new Set<SessionListener>();

function emitSessionState() {
  const snapshot = {
    connected: Boolean(cachedWorkspaceToken),
    email: cachedWorkspaceEmail,
  };
  listeners.forEach((fn) => fn(snapshot));
}

function ensureAuthListener() {
  if (authListenerAttached) return;
  authListenerAttached = true;
  onAuthStateChanged(auth, (user: User | null) => {
    if (!user && !isConnectingWorkspace) {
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

export function disconnectGoogleWorkspace(): void {
  cachedWorkspaceToken = null;
  cachedWorkspaceEmail = null;
  emitSessionState();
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
    return `Google sign-in didn't finish. If Google showed "Error 403: access_denied" or "not completed verification", add ${REQUIRED_WORKSPACE_OWNER_EMAIL} under Test users in Google Cloud Console (project score-vault-edtech → OAuth consent screen → Audience), then try again.`;
  }
  if (/access_denied|not completed the google verification|only be accessed by developer-approved testers/i.test(rawMessage)) {
    return `Google blocked access (Error 403). Add ${REQUIRED_WORKSPACE_OWNER_EMAIL} as a Test user in Google Cloud Console (project score-vault-edtech → OAuth consent screen → Audience) and enable Google Drive & Sheets APIs, then retry.`;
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
 * Triggers Google account selection & Workspace consent strictly for scorevault47@gmail.com.
 * Access token is cached strictly in memory.
 */
export async function connectGoogleWorkspace(_loginHint = REQUIRED_WORKSPACE_OWNER_EMAIL): Promise<{
  email: string;
  accessToken: string;
}> {
  ensureAuthListener();
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({
    prompt: 'select_account consent',
    login_hint: REQUIRED_WORKSPACE_OWNER_EMAIL,
  });

  isConnectingWorkspace = true;
  try {
    const currentEmail = (auth.currentUser?.email || '').trim().toLowerCase();
    let result;
    if (auth.currentUser && currentEmail === REQUIRED_WORKSPACE_OWNER_EMAIL) {
      try {
        result = await reauthenticateWithPopup(auth.currentUser, provider);
      } catch (reauthErr) {
        const reauthCode = (reauthErr as { code?: string })?.code || '';
        if (reauthCode === 'auth/user-mismatch' || reauthCode === 'auth/requires-recent-login') {
          result = await signInWithPopup(auth, provider);
        } else {
          throw reauthErr;
        }
      }
    } else {
      result = await signInWithPopup(auth, provider);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Could not obtain Google Drive & Sheets permission. Please try again and keep all requested checkboxes enabled.'
      );
    }
    const signedEmail = (result.user?.email || '').trim().toLowerCase();
    if (signedEmail !== REQUIRED_WORKSPACE_OWNER_EMAIL) {
      cachedWorkspaceToken = null;
      cachedWorkspaceEmail = null;
      emitSessionState();
      throw new Error(
        `Wrong Google account (${signedEmail || 'unknown'}). Please reconnect strictly with ${REQUIRED_WORKSPACE_OWNER_EMAIL} so all Drive folders and Sheets stay inside ${REQUIRED_WORKSPACE_OWNER_EMAIL}. If needed, switch back to your preferred website login from the account menu.`
      );
    }
    cachedWorkspaceToken = credential.accessToken;
    cachedWorkspaceEmail = REQUIRED_WORKSPACE_OWNER_EMAIL;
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
          locale: 'en_IN',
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

function escapeHtmlLite(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildExamRulesDocHtml(label: string, blueprint?: ExamBlueprintDocInput): string {
  const duration = blueprint?.durationMinutes ?? 60;
  const pos = blueprint?.positiveMarks ?? 1;
  const neg = blueprint?.negativeMarks ?? 0.25;
  const passPct = blueprint?.passPercentage ?? 50;
  const desc = blueprint?.description || `${label} practice mock tests and question bank.`;
  const sections = blueprint?.sections || [];
  const flow = blueprint?.flow || [
    'Read each question carefully.',
    'Complete high-confidence sections first.',
    'Review flagged items and submit.',
  ];
  const rules = blueprint?.rules || [
    `+${pos} mark for each correct answer.`,
    `-${neg} penalty for each wrong answer.`,
    `Duration: ${duration} minutes.`,
  ];
  const sectionRows = sections.length
    ? sections
        .map(
          (s) =>
            `<tr><td style="padding:6px 10px;border:1px solid #cbd5e1;"><b>${escapeHtmlLite(s.name)}</b></td><td style="padding:6px 10px;border:1px solid #cbd5e1;">${s.minutes} min</td><td style="padding:6px 10px;border:1px solid #cbd5e1;">${s.questionCount} Qs</td><td style="padding:6px 10px;border:1px solid #cbd5e1;">${escapeHtmlLite((s.topics || []).join(', '))}</td></tr>`
        )
        .join('')
    : `<tr><td colspan="4" style="padding:6px 10px;border:1px solid #cbd5e1;">Add your sections anytime.</td></tr>`;

  return `<!DOCTYPE html>
<html>
<body style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.55;">
  <h1 style="color: #1e3a8a; margin-bottom: 4px;">${escapeHtmlLite(label)} — Rules &amp; Guide</h1>
  <p style="color: #475569; margin-top: 0;">${escapeHtmlLite(desc)}</p>

  <p style="background: #eff6ff; padding: 10px 14px; border-left: 4px solid #2563eb;">
    <b>Duration:</b> ${duration} mins &nbsp;|&nbsp; <b>Right Answer:</b> +${pos} &nbsp;|&nbsp; <b>Wrong Answer:</b> -${neg} &nbsp;|&nbsp; <b>Pass Target:</b> ${passPct}%
  </p>

  <h2 style="color: #1e3a8a;">1. Exam Flow</h2>
  <ol>${flow.map((f) => `<li>${escapeHtmlLite(f)}</li>`).join('')}</ol>

  <h2 style="color: #1e3a8a;">2. Sections &amp; Syllabus</h2>
  <table style="border-collapse: collapse; width: 100%; font-size: 13px;">
    <thead>
      <tr style="background: #1e3a8a; color: #ffffff;">
        <th style="padding:6px 10px;text-align:left;">Section</th>
        <th style="padding:6px 10px;text-align:left;">Time</th>
        <th style="padding:6px 10px;text-align:left;">Questions</th>
        <th style="padding:6px 10px;text-align:left;">Topics</th>
      </tr>
    </thead>
    <tbody>${sectionRows}</tbody>
  </table>

  <h2 style="color: #1e3a8a;">3. Rules</h2>
  <ul>${rules.map((r) => `<li>${escapeHtmlLite(r)}</li>`).join('')}</ul>

  <h2 style="color: #059669;">4. How To Update</h2>
  <p style="font-size: 13px; color: #475569;">Open <b>${escapeHtmlLite(label)} - Questions</b> → Add rows under Row 1 → Click <b>Sync</b> in Score Vault.</p>
</body>
</html>`;
}

async function createDriveGoogleDocFromHtml(params: {
  name: string;
  html: string;
  parentFolderId?: string;
}): Promise<{ id: string; url: string }> {
  assertWorkspaceOwnerSession();
  const token = cachedWorkspaceToken;
  if (!token) throw new WorkspaceAuthExpiredError();

  const boundary = `sv_exam_doc_${Date.now()}`;
  const metadata = JSON.stringify({
    name: params.name,
    mimeType: 'application/vnd.google-apps.document',
    ...(params.parentFolderId ? { parents: [params.parentFolderId] } : {}),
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

  const res = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (res.status === 401) throw new WorkspaceAuthExpiredError();
  if (!res.ok) {
    throw new Error(`Could not create Rules Doc (${res.status}).`);
  }
  const data = (await res.json()) as { id: string; webViewLink?: string };
  return {
    id: data.id,
    url: `https://docs.google.com/document/d/${encodeURIComponent(data.id)}/edit`,
  };
}

/**
 * Creates a neatly named standalone folder structure per exam under "Score Vault - Exams":
 *   Score Vault - <Exam>/
 *     ├── <Exam> - Questions       (Google Sheet with Questions, Rules & Flow, How To Use)
 *     ├── <Exam> - Rules & Guide   (Google Doc with Flow, Rules & Syllabus)
 *     └── <Exam> - Images/         (Drive subfolder for charts/diagrams)
 * Never mixes two exams in one file.
 */
export async function createExamSheetAndDriveBundle(params: {
  examKey: string;
  label: string;
  makePublicReadable: boolean;
  parentFolderId?: string;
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
  const docTitle = `${cleanLabel} - Rules & Guide`;
  const imagesFolderName = `${cleanLabel} - Images`;
  const tabName = 'Questions';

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

  // 2. Create dedicated exam folder inside "Score Vault - Exams"
  const examFolder = await googleApiFetch<{ id: string; name: string; webViewLink?: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(rootFolderId ? { parents: [rootFolderId] } : {}),
      }),
    }
  );

  // 3. Create Images subfolder inside the exam folder
  let imagesFolderId: string | undefined;
  let imagesFolderUrl: string | undefined;
  try {
    const imgFolder = await googleApiFetch<{ id: string; name: string; webViewLink?: string }>(
      'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
      {
        method: 'POST',
        body: JSON.stringify({
          name: imagesFolderName,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [examFolder.id],
        }),
      }
    );
    imagesFolderId = imgFolder.id;
    imagesFolderUrl = imgFolder.webViewLink || `https://drive.google.com/drive/folders/${imgFolder.id}`;
  } catch {
    // Non-fatal
  }

  // 4. Create neatly named Google Sheet with Questions, Rules & Flow, and How To Use
  const createdSheet = await googleApiFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: sheetTitle,
        locale: 'en_IN',
        timeZone: 'Asia/Kolkata',
      },
      sheets: [
        {
          properties: {
            title: tabName,
            gridProperties: {
              frozenRowCount: 1,
              columnCount: SIMPLE_EXAM_SHEET_HEADERS.length,
              rowCount: 300,
            },
          },
        },
        {
          properties: {
            title: 'Rules & Flow',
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
  const firstSheetId = createdSheet.sheets?.[0]?.properties?.sheetId ?? 0;

  // Move the newly created Sheet directly inside the exam's Drive folder
  try {
    await googleApiFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sheetId)}?addParents=${encodeURIComponent(examFolder.id)}&removeParents=root&fields=id,parents`,
      { method: 'PATCH' }
    );
  } catch {
    // Keep going even if root move is ignored
  }

  // 5. Populate Questions (optional starter rows), Rules & Flow, and How To Use
  const starterRows: string[][] = (params.blueprint?.questions || []).map((q) => [
    cleanLabel,
    q.section || 'General',
    q.testName || 'Mock Test 1',
    'Yes',
    'Yes',
    String(duration),
    String(pos),
    String(neg),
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
    q.tip,
  ]);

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
              range: `'Rules & Flow'!A1`,
              values: rulesFlowRows,
            },
            {
              range: `'How To Use'!A1`,
              values: [
                ['Step', 'Simple Guide'],
                ['1', `Only ${cleanLabel} questions go here → never mix another exam.`],
                ['2', 'Open Questions tab → add 1 question per row → keep Row 1 headings unchanged.'],
                ['3', 'Free & Visible → type Yes or No · Answer → type A, B, C, or D.'],
                ['4', `Images → upload inside "${imagesFolderName}" → paste share link in Image column.`],
                ['5', 'Go back to Score Vault Admin → click Sync → live on website.'],
              ],
            },
          ],
        }),
      }
    );
    await googleApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`,
      {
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
                  endColumnIndex: SIMPLE_EXAM_SHEET_HEADERS.length,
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
      }
    );
  } catch {
    // Non-fatal cosmetic styling
  }

  // 6. Create neatly formatted Google Doc ("<Exam> - Rules & Guide") inside the exam folder
  let docId: string | undefined;
  let docUrl: string | undefined;
  try {
    const doc = await createDriveGoogleDocFromHtml({
      name: docTitle,
      html: buildExamRulesDocHtml(cleanLabel, params.blueprint),
      parentFolderId: examFolder.id,
    });
    docId = doc.id;
    docUrl = doc.url;
  } catch {
    // Non-fatal if Docs HTML upload is unavailable
  }

  // 7. Set link-viewable so auto-sync & images load smoothly with zero extra clicks
  let sharedPublicRead = false;
  if (params.makePublicReadable) {
    try {
      const shareTasks: Promise<void>[] = [
        grantAnyoneReadPermission(examFolder.id),
        grantAnyoneReadPermission(sheetId),
      ];
      if (imagesFolderId) shareTasks.push(grantAnyoneReadPermission(imagesFolderId));
      if (docId) shareTasks.push(grantAnyoneReadPermission(docId));
      await Promise.all(shareTasks);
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
    sheetUrl: buildSpreadsheetTabUrl(sheetId, firstSheetId),
    tabName,
    ...(docId ? { docId, docTitle, docUrl } : {}),
    folderId: examFolder.id,
    folderName: examFolder.name || folderName,
    folderUrl: examFolder.webViewLink || `https://drive.google.com/drive/folders/${examFolder.id}`,
    ...(imagesFolderId ? { imagesFolderId, imagesFolderUrl } : {}),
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
  const rows = params.questions.map((q) => [
    params.examLabel,
    q.section || 'General',
    q.testName || 'Mock Test 1',
    'Yes',
    'Yes',
    String(params.durationMinutes ?? 60),
    String(params.positiveMarks ?? 1),
    String(params.negativeMarks ?? 0.25),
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
  ]);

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

export interface ImportedSheetQuestionRow {
  section: string;
  testName: string;
  isFree: boolean;
  isVisible: boolean;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  topic: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  shortcutTip: string;
  imageUrl?: string;
}

export interface ImportedExamSheetFlow {
  examTitle: string;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  sections: ImportedSheetSection[];
  flowSteps: string[];
  rules: string[];
  questions: ImportedSheetQuestionRow[];
  testsBySection: Array<{
    section: string;
    testName: string;
    isFree: boolean;
    durationMinutes: number;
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
  if (['no', 'n', 'false', '0', 'off', 'paid', 'hide', 'hidden'].includes(s)) return false;
  if (['yes', 'y', 'true', '1', 'on', 'free', 'show', 'live'].includes(s)) return true;
  return fallback;
}

/**
 * Reads an exam's own Google Sheet ("Rules & Flow" / "Flow & Sections" + "Questions")
 * so the website automatically builds the exact exam flow (sections) and tests from Google.
 */
export async function readExamFlowAndQuestionsFromSheet(
  sheetUrlOrId: string,
  fallbackExamName: string
): Promise<ImportedExamSheetFlow> {
  const sheetId = extractDriveOrSheetId(sheetUrlOrId);
  if (!sheetId) {
    throw new Error('This exam does not have a valid Google Sheet link yet.');
  }
  assertWorkspaceOwnerSession();

  const meta = await googleApiFetch<{
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`);
  const tabs = (meta.sheets || []).map((s) => s.properties?.title || '').filter(Boolean);

  const flowTab =
    tabs.find((t) => /rules.*flow|flow.*section|flow|syllabus/i.test(t)) || '';
  const qTab =
    tabs.find((t) => /question/i.test(t)) || tabs[0] || 'Questions';

  const result: ImportedExamSheetFlow = {
    examTitle: fallbackExamName.trim(),
    durationMinutes: 60,
    positiveMarks: 1,
    negativeMarks: 0.25,
    sections: [],
    flowSteps: [],
    rules: [],
    questions: [],
    testsBySection: [],
  };

  // 1. Parse Rules & Flow tab
  if (flowTab) {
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
    } catch {
      // Keep defaults if flow tab is empty
    }
  }

  // 2. Parse Questions tab
  try {
    const qRes = await googleApiFetch<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(`'${qTab}'!A1:Z5000`)}`
    );
    const qRows = qRes.values || [];
    if (qRows.length > 1) {
      const headers = qRows[0].map((h) => String(h || '').trim().toLowerCase());
      const col = (aliases: string[], fallbackIdx: number, exclude?: string[]) => {
        const idx = headers.findIndex(
          (h) =>
            aliases.some((a) => h === a || h.includes(a)) &&
            (!exclude || !exclude.some((ex) => h.includes(ex)))
        );
        return idx >= 0 ? idx : fallbackIdx;
      };
      const iSection = col(['section'], 1);
      const iTest = col(['test name', 'testtitle', 'test'], 2);
      const iFree = col(['free', 'isfree'], 3);
      const iVisible = col(['visible', 'isvisible'], 4);
      const iMins = col(['minutes', 'duration'], 5);
      const iPos = col(['positive marks', 'marks per correct', 'positivemarks', 'marks'], 6, ['negative', 'penalty']);
      const iNeg = col(['penalty', 'negative marks', 'negativemarks', 'negative'], 7);
      const iTopic = col(['topic'], 8);
      const iPrompt = col(['question', 'prompt'], 9);
      const iImage = col(['image', 'imageurl'], 11);
      const iA = col(['option a', 'optiona'], 12);
      const iB = col(['option b', 'optionb'], 13);
      const iC = col(['option c', 'optionc'], 14);
      const iD = col(['option d', 'optiond'], 15);
      const iAns = col(['answer', 'correctindex'], 16);
      const iSol = col(['solution', 'explanation'], 17);
      const iTip = col(['tip', 'shortcuttip'], 18);

      const groupMap = new Map<
        string,
        {
          section: string;
          testName: string;
          isFree: boolean;
          durationMinutes: number;
          positiveMarks: number;
          negativeMarks: number;
          questions: ImportedSheetQuestionRow[];
        }
      >();

      for (let r = 1; r < qRows.length; r += 1) {
        const row = qRows[r] || [];
        const prompt = String(row[iPrompt] || '').trim();
        if (prompt.length < 3) continue;
        const isVisible = parseYesNo(String(row[iVisible] ?? 'Yes'), true);
        if (!isVisible) continue;

        const section = String(row[iSection] || 'General').trim() || 'General';
        const testName = String(row[iTest] || 'Practice Test 1').trim() || 'Practice Test 1';
        const isFree = parseYesNo(String(row[iFree] ?? 'Yes'), true);
        const minsRaw = String(row[iMins] ?? '').replace(/[^0-9.]/g, '');
        const posRaw = String(row[iPos] ?? '').replace(/[^0-9.]/g, '');
        const negRaw = String(row[iNeg] ?? '').replace(/[^0-9.]/g, '');
        const mins = Math.max(5, Math.round(minsRaw !== '' ? Number(minsRaw) : result.durationMinutes));
        const pos = Math.max(0.25, posRaw !== '' ? Number(posRaw) : result.positiveMarks);
        const neg = Math.max(0, negRaw !== '' ? Number(negRaw) : result.negativeMarks);
        const optA = String(row[iA] || 'Option A').trim();
        const optB = String(row[iB] || 'Option B').trim();
        const optC = String(row[iC] || 'Option C').trim();
        const optD = String(row[iD] || 'Option D').trim();
        const ansRaw = String(row[iAns] || 'A').trim();
        const imgRaw = String(row[iImage] || '').trim();

        const item: ImportedSheetQuestionRow = {
          section,
          testName,
          isFree,
          isVisible,
          durationMinutes: mins,
          positiveMarks: pos,
          negativeMarks: neg,
          topic: String(row[iTopic] || section).trim() || section,
          prompt,
          options: [optA, optB, optC, optD],
          correctIndex: parseAnswerIndex(ansRaw),
          explanation: String(row[iSol] || 'Refer to the solution note in Google Sheet.').trim(),
          shortcutTip: String(row[iTip] || '').trim(),
          ...(imgRaw ? { imageUrl: imgRaw } : {}),
        };
        result.questions.push(item);

        const gKey = `${section.toLowerCase()}__${testName.toLowerCase()}`;
        let group = groupMap.get(gKey);
        if (!group) {
          group = {
            section,
            testName,
            isFree,
            durationMinutes: mins,
            positiveMarks: pos,
            negativeMarks: neg,
            questions: [],
          };
          groupMap.set(gKey, group);
        }
        group.questions.push(item);

        if (!result.sections.some((s) => s.name.toLowerCase() === section.toLowerCase())) {
          result.sections.push({ name: section, minutes: mins, questionCount: 0, topics: [] });
        }
      }

      result.testsBySection = Array.from(groupMap.values());
    }
  } catch {
    // Keep any flow sections parsed above
  }

  return result;
}


