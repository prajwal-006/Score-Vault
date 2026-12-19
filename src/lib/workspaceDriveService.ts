import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth';
import { auth } from './firebase';

/**
 * Approved Google Workspace scopes for linking existing Sheets/Drive folders
 * and creating new exam Sheets & image folders directly from scorevault47@gmail.com.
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
  folderId: string;
  folderName: string;
  folderUrl: string;
  sharedPublicRead: boolean;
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
 * Triggers Google account selection & Workspace consent inside a click gesture.
 * Access token is cached strictly in memory.
 */
export async function connectGoogleWorkspace(loginHint = 'scorevault47@gmail.com'): Promise<{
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
    ...(loginHint ? { login_hint: loginHint } : {}),
  });

  isConnectingWorkspace = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Drive & Sheets permission. Please try again and allow access.');
    }
    cachedWorkspaceToken = credential.accessToken;
    cachedWorkspaceEmail = result.user?.email || loginHint;
    emitSessionState();
    return {
      email: cachedWorkspaceEmail,
      accessToken: cachedWorkspaceToken,
    };
  } finally {
    isConnectingWorkspace = false;
  }
}

async function googleApiFetch<T>(
  url: string,
  options: RequestInit & { token?: string; timeoutMs?: number } = {}
): Promise<T> {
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
  await googleApiFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`, {
    method: 'POST',
    body: JSON.stringify({
      type: 'anyone',
      role: 'reader',
    }),
  });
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

function sanitizeTabName(raw: string): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, '_').trim();
  return (cleaned || 'Questions').slice(0, 60);
}

/**
 * Creates a dedicated Drive image folder + matching Google Sheet pre-filled with
 * Score Vault's exact 36-column schema (frozen bold header row).
 * Must be called ONLY after explicit user confirmation in UI.
 */
export async function createExamSheetAndDriveBundle(params: {
  examKey: string;
  label: string;
  makePublicReadable: boolean;
}): Promise<CreatedExamWorkspaceBundle> {
  const cleanKey = params.examKey
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  if (!cleanKey) {
    throw new Error('Please enter a valid Exam Key (e.g., SBI_Clerk, IBPS_PO, SSC_CGL).');
  }
  const cleanLabel = params.label.trim() || cleanKey.replace(/_/g, ' ');
  const folderName = `ScoreVault_${cleanKey}_Images`;
  const sheetTitle = `SCORE_VAULT_${cleanKey}`;
  const tabName = sanitizeTabName(cleanKey);

  // 1. Create dedicated Drive folder for this exam's charts/diagrams
  const folder = await googleApiFetch<{ id: string; name: string; webViewLink?: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );

  // 2. Create Google Sheet with exact tab name and frozen header row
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
              columnCount: EXAM_SHEET_SCHEMA_HEADERS.length,
              rowCount: 200,
            },
          },
        },
      ],
    }),
  });

  const sheetId = createdSheet.spreadsheetId;
  const firstSheetId = createdSheet.sheets?.[0]?.properties?.sheetId ?? 0;

  // 3. Populate exact 36-column header row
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

  // 4. Style header row cleanly (Indigo background, bold white text)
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
                  sheetId: firstSheetId,
                  startRowIndex: 0,
                  endRowIndex: 1,
                  startColumnIndex: 0,
                  endColumnIndex: EXAM_SHEET_SCHEMA_HEADERS.length,
                },
                cell: {
                  userEnteredFormat: {
                    backgroundColor: { red: 0.231, green: 0.357, blue: 0.859 },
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
    // Non-fatal cosmetic formatting
  }

  // 5. Optional public link-view sharing ONLY when user explicitly opted in
  let sharedPublicRead = false;
  if (params.makePublicReadable) {
    try {
      await Promise.all([
        grantAnyoneReadPermission(folder.id),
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
    sheetUrl: createdSheet.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${sheetId}/edit`,
    tabName,
    folderId: folder.id,
    folderName: folder.name || folderName,
    folderUrl: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`,
    sharedPublicRead,
  };
}
