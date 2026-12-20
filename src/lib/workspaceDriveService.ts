import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth';
import { auth } from './firebase';

/**
 * Sole authorized Google Workspace owner account for ALL Score Vault
 * Google Drive folders and Google Sheets.
 */
export const REQUIRED_WORKSPACE_OWNER_EMAIL = 'scorevault47@gmail.com';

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

/**
 * Triggers Google account selection & Workspace consent strictly for scorevault47@gmail.com.
 * Access token is cached strictly in memory.
 */
export async function connectGoogleWorkspace(loginHint = REQUIRED_WORKSPACE_OWNER_EMAIL): Promise<{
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
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Drive & Sheets permission. Please try again and allow access.');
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
                    backgroundColor: { red: 0.059, green: 0.09, blue: 0.165 },
                    textFormat: {
                      bold: true,
                      foregroundColor: { red: 0.98, green: 0.8, blue: 0.082 },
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

/**
 * Creates a dedicated standalone Drive image folder + matching Google Sheet pre-filled with
 * Score Vault's exact 36-column schema (frozen bold header row).
 * Optionally nests the Drive folder inside the shared Master Drive folder when parentFolderId is passed.
 * Must be called ONLY after explicit user confirmation in UI.
 */
export async function createExamSheetAndDriveBundle(params: {
  examKey: string;
  label: string;
  makePublicReadable: boolean;
  parentFolderId?: string;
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

  // 1. Create dedicated Drive folder (nested inside Master root folder if provided)
  const folder = await googleApiFetch<{ id: string; name: string; webViewLink?: string }>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        ...(params.parentFolderId ? { parents: [params.parentFolderId] } : {}),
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

  // 3. Populate & style exact 36-column header row
  await styleSchemaHeaderRow(sheetId, firstSheetId, tabName);

  // 4. Optional public link-view sharing ONLY when user explicitly opted in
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
    sheetUrl: buildSpreadsheetTabUrl(sheetId, firstSheetId),
    tabName,
    folderId: folder.id,
    folderName: folder.name || folderName,
    folderUrl: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`,
    sharedPublicRead,
  };
}
