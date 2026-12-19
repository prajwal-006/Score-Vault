import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FolderPlus,
  Link2,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Sheet,
} from 'lucide-react';
import {
  connectGoogleWorkspace,
  createExamSheetAndDriveBundle,
  disconnectGoogleWorkspace,
  listDriveFolders,
  listDriveSpreadsheets,
  subscribeWorkspaceSession,
  WorkspaceAuthExpiredError,
  type CreatedExamWorkspaceBundle,
  type WorkspaceDriveFile,
} from '../../lib/workspaceDriveService';

interface WorkspaceDriveLinkerCardProps {
  onRegisterExamSource: (source: {
    examKey: string;
    label: string;
    sheetUrlOrId: string;
    driveFolderUrlOrId: string;
    tabNames?: string[];
  }) => Promise<void> | void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function WorkspaceDriveLinkerCard({
  onRegisterExamSource,
  onNotify,
}: WorkspaceDriveLinkerCardProps) {
  const [connected, setConnected] = useState(false);
  const [connectedEmail, setConnectedEmail] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Browse existing Drive files
  const [mode, setMode] = useState<'create' | 'link'>('create');
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [spreadsheets, setSpreadsheets] = useState<WorkspaceDriveFile[]>([]);
  const [folders, setFolders] = useState<WorkspaceDriveFile[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSheetId, setSelectedSheetId] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [linkExamKey, setLinkExamKey] = useState('');
  const [linkExamLabel, setLinkExamLabel] = useState('');
  const [linking, setLinking] = useState(false);

  // Create new exam bundle
  const [newExamKey, setNewExamKey] = useState('');
  const [newExamLabel, setNewExamLabel] = useState('');
  const [makePublicReadable, setMakePublicReadable] = useState(true);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [lastCreated, setLastCreated] = useState<CreatedExamWorkspaceBundle | null>(null);

  useEffect(() => {
    return subscribeWorkspaceSession((state) => {
      setConnected(state.connected);
      setConnectedEmail(state.email);
    });
  }, []);

  const loadDriveFiles = useCallback(async (query = '') => {
    setLoadingFiles(true);
    setFilesError(null);
    try {
      const [sheetsList, foldersList] = await Promise.all([
        listDriveSpreadsheets(query),
        listDriveFolders(query),
      ]);
      setSpreadsheets(sheetsList);
      setFolders(foldersList);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        setFilesError(err.message);
      } else {
        setFilesError(err instanceof Error ? err.message : 'Failed to load files from Google Drive.');
      }
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    if (connected && mode === 'link') {
      void loadDriveFiles(searchTerm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, mode]);

  const handleConnect = async () => {
    setConnecting(true);
    setAuthError(null);
    setFilesError(null);
    try {
      const session = await connectGoogleWorkspace('scorevault47@gmail.com');
      onNotify(`Connected Google Drive & Sheets for ${session.email}.`, 'success');
      if (mode === 'link') {
        void loadDriveFiles('');
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Allow pop-ups and try again.';
      setAuthError(msg);
      onNotify(msg, 'error');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    disconnectGoogleWorkspace();
    setSpreadsheets([]);
    setFolders([]);
    setSelectedSheetId('');
    setSelectedFolderId('');
    setFilesError(null);
    setConfirmCreateOpen(false);
  };

  const normalizedCreateKey = useMemo(
    () =>
      newExamKey
        .trim()
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48),
    [newExamKey]
  );

  const handleRequestCreate = () => {
    if (!normalizedCreateKey) {
      onNotify('Enter an Exam Key first (e.g., SBI_Clerk, IBPS_PO, SSC_CGL).', 'error');
      return;
    }
    setConfirmCreateOpen(true);
  };

  const handleConfirmCreate = async () => {
    setCreating(true);
    setAuthError(null);
    try {
      const bundle = await createExamSheetAndDriveBundle({
        examKey: normalizedCreateKey,
        label: newExamLabel.trim() || normalizedCreateKey.replace(/_/g, ' '),
        makePublicReadable,
      });
      await onRegisterExamSource({
        examKey: bundle.examKey,
        label: bundle.label,
        sheetUrlOrId: bundle.sheetUrl,
        driveFolderUrlOrId: bundle.folderUrl,
        tabNames: [bundle.tabName],
      });
      setLastCreated(bundle);
      setConfirmCreateOpen(false);
      setNewExamKey('');
      setNewExamLabel('');
      onNotify(
        bundle.sharedPublicRead
          ? `Created & linked "${bundle.sheetTitle}" + "${bundle.folderName}" (viewable by link).`
          : `Created & linked "${bundle.sheetTitle}" + "${bundle.folderName}". Share them as "Anyone with link can view" if needed.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create Google Sheet and Drive folder.';
      setAuthError(msg);
      onNotify(msg, 'error');
      setConfirmCreateOpen(false);
    } finally {
      setCreating(false);
    }
  };

  const handleLinkExisting = async () => {
    const sheet = spreadsheets.find((f) => f.id === selectedSheetId);
    if (!sheet) {
      onNotify('Select a Google Sheet from your Drive list first.', 'error');
      return;
    }
    const folder = folders.find((f) => f.id === selectedFolderId);
    const derivedKey = (linkExamKey.trim() || sheet.name)
      .replace(/^SCORE_VAULT_/i, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
    if (!derivedKey) {
      onNotify('Enter an Exam Key for this linked Sheet.', 'error');
      return;
    }
    setLinking(true);
    try {
      await onRegisterExamSource({
        examKey: derivedKey,
        label: linkExamLabel.trim() || derivedKey.replace(/_/g, ' '),
        sheetUrlOrId: sheet.webViewLink || `https://docs.google.com/spreadsheets/d/${sheet.id}/edit`,
        driveFolderUrlOrId: folder
          ? folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`
          : '',
      });
      onNotify(`Linked "${sheet.name}"${folder ? ` + "${folder.name}"` : ''} to ${derivedKey}.`, 'success');
      setSelectedSheetId('');
      setSelectedFolderId('');
      setLinkExamKey('');
      setLinkExamLabel('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not register linked exam source.', 'error');
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className="rounded-[12px] border border-[#3B5BDB]/25 dark:border-[#60A5FA]/30 bg-[#EEF2FF]/60 dark:bg-[#172554]/35 p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
            <Sheet className="w-3.5 h-3.5 text-[#3B5BDB] dark:text-[#60A5FA]" />
            Direct Google Drive &amp; Sheets Account Link
          </p>
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            Sign in with <span className="font-mono font-semibold">scorevault47@gmail.com</span> to create new exam Sheets &amp; Drive image folders in one click or link existing files directly.
          </p>
        </div>

        {connected && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[180px]">{connectedEmail || 'Connected'}</span>
            </span>
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={connecting}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[8px] border border-[#E5EAF2] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Switch
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1 h-7 px-2 rounded-[8px] border border-[#E5EAF2] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-600 cursor-pointer"
              title="Disconnect session"
            >
              <LogOut className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {authError && (
        <div className="rounded-[10px] border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 flex items-start gap-2 text-[11px] text-rose-800 dark:text-rose-200">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>{authError}</span>
        </div>
      )}

      {!connected ? (
        <div className="rounded-[10px] border border-[#E5EAF2] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-md">
            Connect your Google account to browse existing spreadsheets and folders, or auto-generate a new exam Sheet (pre-filled with all 36 required headers) and matching Drive image folder.
          </p>
          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleConnect()}
            className="inline-flex items-center justify-center gap-2.5 h-10 px-4 rounded-[10px] border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0 disabled:opacity-60"
          >
            {connecting ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#3B5BDB]" />
            ) : (
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-4 h-4 shrink-0"
                aria-hidden="true"
              >
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
            )}
            <span>{connecting ? 'Connecting...' : 'Sign in with Google'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Mode Switcher */}
          <div className="inline-flex rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-white dark:bg-slate-900 p-1 gap-1">
            <button
              type="button"
              onClick={() => setMode('create')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer ${
                mode === 'create'
                  ? 'bg-[#3B5BDB] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Create New Exam Sheet &amp; Folder
            </button>
            <button
              type="button"
              onClick={() => setMode('link')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[11px] font-semibold transition-colors cursor-pointer ${
                mode === 'link'
                  ? 'bg-[#3B5BDB] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Link Existing from Drive
            </button>
          </div>

          {mode === 'create' ? (
            <div className="rounded-[10px] border border-[#E5EAF2] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={newExamKey}
                  onChange={(e) => setNewExamKey(e.target.value)}
                  placeholder="Exam Key (e.g. IBPS_PO, SSC_CGL, UPSC_Prelims)"
                  className="h-9 px-3 rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-[#F7F9FC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={newExamLabel}
                  onChange={(e) => setNewExamLabel(e.target.value)}
                  placeholder="Display Name (e.g. IBPS PO)"
                  className="h-9 px-3 rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-[#F7F9FC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={makePublicReadable}
                  onChange={(e) => setMakePublicReadable(e.target.checked)}
                  className="mt-0.5 rounded accent-[#3B5BDB]"
                />
                <span>
                  Set both new Sheet &amp; image folder to <strong>“Anyone with the link can view”</strong> so students and sync can load questions &amp; charts immediately without permission errors.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Creates <span className="font-mono">SCORE_VAULT_{normalizedCreateKey || 'EXAM'}</span> (36 frozen headers) + <span className="font-mono">ScoreVault_{normalizedCreateKey || 'EXAM'}_Images</span>.
                </p>
                <button
                  type="button"
                  onClick={handleRequestCreate}
                  disabled={creating || !normalizedCreateKey}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-[#3B5BDB] hover:bg-[#2563EB] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  Create Sheet &amp; Folder
                </button>
              </div>

              {confirmCreateOpen && (
                <div className="rounded-[10px] border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-2.5">
                  <p className="text-xs font-semibold text-amber-950 dark:text-amber-100">
                    Confirm creating new files in {connectedEmail}?
                  </p>
                  <ul className="list-disc pl-4 text-[11px] text-amber-900 dark:text-amber-200 space-y-0.5">
                    <li>
                      Google Sheet: <span className="font-mono font-semibold">SCORE_VAULT_{normalizedCreateKey}</span> (pre-filled with 36 schema columns)
                    </li>
                    <li>
                      Drive Folder: <span className="font-mono font-semibold">ScoreVault_{normalizedCreateKey}_Images</span>
                    </li>
                    {makePublicReadable && (
                      <li>Sharing: Anyone with the link can view (read-only)</li>
                    )}
                  </ul>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => setConfirmCreateOpen(false)}
                      className="h-8 px-3 rounded-[8px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => void handleConfirmCreate()}
                      className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] bg-[#3B5BDB] hover:bg-[#2563EB] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {creating ? 'Creating...' : 'Confirm & Create'}
                    </button>
                  </div>
                </div>
              )}

              {lastCreated && (
                <div className="rounded-[10px] border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-900 dark:text-emerald-200">
                  <span className="font-semibold">
                    Created &amp; registered <span className="font-mono">{lastCreated.examKey}</span>!
                  </span>
                  <div className="flex items-center gap-3">
                    <a
                      href={lastCreated.sheetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold underline"
                    >
                      Open Sheet <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={lastCreated.folderUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold underline"
                    >
                      Open Drive Folder <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-[10px] border border-[#E5EAF2] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void loadDriveFiles(searchTerm);
                    }}
                    placeholder="Filter Drive sheets & folders by name..."
                    className="w-full h-9 pl-8 pr-3 rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-[#F7F9FC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="button"
                  disabled={loadingFiles}
                  onClick={() => void loadDriveFiles(searchTerm)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-[#F7F9FC] dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              {filesError ? (
                <div className="rounded-[10px] border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <span>{filesError}</span>
                  <button
                    type="button"
                    onClick={() => void handleConnect()}
                    className="underline font-semibold cursor-pointer"
                  >
                    Reconnect
                  </button>
                </div>
              ) : loadingFiles ? (
                <div className="space-y-2">
                  <div className="h-9 rounded-[10px] sv-shimmer" />
                  <div className="h-9 rounded-[10px] sv-shimmer" />
                </div>
              ) : spreadsheets.length === 0 && folders.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 py-2">
                  No matching spreadsheets or folders found in {connectedEmail}. Switch to <strong>Create New</strong> to generate one instantly.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={selectedSheetId}
                    onChange={(e) => setSelectedSheetId(e.target.value)}
                    aria-label="Select Google Sheet"
                    className="h-9 px-2.5 rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-[#F7F9FC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Select Google Sheet ({spreadsheets.length} found)...</option>
                    {spreadsheets.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedFolderId}
                    onChange={(e) => setSelectedFolderId(e.target.value)}
                    aria-label="Select Drive Image Folder"
                    className="h-9 px-2.5 rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-[#F7F9FC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Select Drive Image Folder (optional, {folders.length})...</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={linkExamKey}
                    onChange={(e) => setLinkExamKey(e.target.value)}
                    placeholder="Exam Key (optional, auto-filled from Sheet name)"
                    className="h-9 px-3 rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-[#F7F9FC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={linkExamLabel}
                    onChange={(e) => setLinkExamLabel(e.target.value)}
                    placeholder="Display Name (optional)"
                    className="h-9 px-3 rounded-[10px] border border-[#E5EAF2] dark:border-slate-700 bg-[#F7F9FC] dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!selectedSheetId || linking}
                  onClick={() => void handleLinkExisting()}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-[#3B5BDB] hover:bg-[#2563EB] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {linking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                  Link Selected Exam
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
