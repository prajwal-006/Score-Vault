import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  Loader2,
  Lock,
  RefreshCw,
  Sheet,
} from 'lucide-react';
import {
  triggerSheetAutoSync,
  type ExamSheetSource,
  type MasterSheetConfig,
} from '../../lib/sheetAccessService';
import {
  connectGoogleWorkspace,
  extractDriveOrSheetId,
  getWorkspaceAccessToken,
  getWorkspaceConnectedEmail,
  GOOGLE_APIS_LIBRARY_URL,
  GOOGLE_OAUTH_CONSENT_FIX_URL,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
  subscribeWorkspaceSession,
} from '../../lib/workspaceDriveService';
import { setSyncIndicatorState } from '../../lib/offlineCbtStore';
import { formatIstDateTime } from '../../lib/istTime';

interface GoogleWorkspaceHubCardProps {
  masterConfig: MasterSheetConfig | null;
  onRefreshConfig: () => Promise<void>;
  onOpenExamSheetsTab?: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const OWNER_AUTH_QUERY = `authuser=${encodeURIComponent(REQUIRED_WORKSPACE_OWNER_EMAIL)}`;

export function buildOwnerSheetUrl(rawUrlOrId?: string | null): string {
  const cleaned = (rawUrlOrId || '').trim();
  const id = extractDriveOrSheetId(cleaned);
  if (id) {
    const gidMatch = cleaned.match(/[#&?]gid=(\d+)/i);
    const gidFragment = gidMatch?.[1] ? `#gid=${gidMatch[1]}` : '';
    return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit?${OWNER_AUTH_QUERY}${gidFragment}`;
  }
  return `https://docs.google.com/spreadsheets/?${OWNER_AUTH_QUERY}`;
}

export function buildOwnerDriveFolderUrl(rawUrlOrId?: string | null): string {
  const cleaned = (rawUrlOrId || '').trim();
  const id = extractDriveOrSheetId(cleaned);
  if (id) {
    return `https://drive.google.com/drive/folders/${encodeURIComponent(id)}?${OWNER_AUTH_QUERY}`;
  }
  return `https://drive.google.com/drive/my-drive?${OWNER_AUTH_QUERY}`;
}

const GOOGLE_DOCS_HOME_URL = `https://docs.google.com/document/?${OWNER_AUTH_QUERY}`;
const GOOGLE_CALENDAR_HOME_URL = `https://calendar.google.com/calendar/r?${OWNER_AUTH_QUERY}`;

/**
 * Single consolidated home for all Google Workspace links and per-exam
 * Sheet/Drive access inside ScoreVault Admin (locked to scorevault47@gmail.com).
 */
export function GoogleWorkspaceHubCard({
  masterConfig,
  onRefreshConfig,
  onOpenExamSheetsTab,
  onNotify,
}: GoogleWorkspaceHubCardProps) {
  const [wsConnected, setWsConnected] = useState(() => Boolean(getWorkspaceAccessToken()));
  const [wsEmail, setWsEmail] = useState<string | null>(() => getWorkspaceConnectedEmail());
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  useEffect(() => {
    const syncState = () => {
      setWsConnected(Boolean(getWorkspaceAccessToken()));
      setWsEmail(getWorkspaceConnectedEmail());
    };
    syncState();
    return subscribeWorkspaceSession(syncState);
  }, []);

  const masterSheetId = useMemo(
    () => extractDriveOrSheetId(masterConfig?.sheetUrlOrId || ''),
    [masterConfig?.sheetUrlOrId]
  );
  const masterDriveId = useMemo(
    () => extractDriveOrSheetId(masterConfig?.masterDriveFolderUrlOrId || ''),
    [masterConfig?.masterDriveFolderUrlOrId]
  );
  const examSources = useMemo(
    () => (Array.isArray(masterConfig?.examSources) ? masterConfig.examSources : []),
    [masterConfig?.examSources]
  );

  const handleConnect = useCallback(async () => {
    setConnecting(true);
    setConnectError(null);
    try {
      const session = await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
      setWsConnected(true);
      setWsEmail(session.email);
      onNotify(`Connected strictly to ${session.email}.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : `Could not connect ${REQUIRED_WORKSPACE_OWNER_EMAIL}.`;
      setConnectError(msg);
      onNotify(msg, 'error');
    } finally {
      setConnecting(false);
    }
  }, [onNotify]);

  const handleSyncNow = useCallback(async () => {
    setSyncing(true);
    setSyncIndicatorState('syncing');
    try {
      const res = await triggerSheetAutoSync({ force: true });
      setSyncIndicatorState('synced', res.lastSyncedAt);
      await onRefreshConfig();
      onNotify(`Synced all linked exam sheets (${res.savedTests} tests checked).`);
    } catch (err) {
      setSyncIndicatorState('synced');
      onNotify(
        err instanceof Error ? err.message : 'Sheet sync failed. Check Sheet links.',
        'error'
      );
    } finally {
      setSyncing(false);
    }
  }, [onNotify, onRefreshConfig]);

  const handleCopyLinks = async (src: ExamSheetSource, sheetHref: string, driveHref: string) => {
    const text = `${src.label}\nGoogle Sheet: ${sheetHref}\nGoogle Drive: ${driveHref}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(src.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === src.id ? null : prev)), 1800);
      onNotify(`Copied Sheet & Drive links for ${src.label}.`);
    } catch {
      onNotify('Could not copy links to clipboard.', 'error');
    }
  };

  const services = [
    {
      id: 'master-sheet',
      label: 'Master Sheet',
      sub: masterSheetId
        ? `Auto-sync ${masterConfig?.autoSyncEnabled ? 'ON' : 'OFF'}`
        : 'Link in Manage Exams',
      href: buildOwnerSheetUrl(masterConfig?.sheetUrlOrId),
      icon: Sheet,
      tone: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      id: 'drive-folder',
      label: 'Master Drive',
      sub: masterDriveId ? `${examSources.length} exam folders` : 'PDFs & images',
      href: buildOwnerDriveFolderUrl(masterConfig?.masterDriveFolderUrlOrId),
      icon: FolderOpen,
      tone: 'text-amber-700 dark:text-amber-300',
    },
    {
      id: 'google-docs',
      label: 'Google Docs',
      sub: 'Notes & policies',
      href: GOOGLE_DOCS_HOME_URL,
      icon: FileText,
      tone: 'text-sky-700 dark:text-sky-300',
    },
    {
      id: 'google-calendar',
      label: 'Calendar',
      sub: 'Mock schedule',
      href: GOOGLE_CALENDAR_HOME_URL,
      icon: Calendar,
      tone: 'text-indigo-700 dark:text-indigo-300',
    },
  ] as const;

  return (
    <section
      aria-label="Google Workspace Links"
      className="sv-card p-5 space-y-5"
    >
      {/* Top Row: Owner + 2 Action Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-extrabold text-[var(--sv-ink)] tracking-tight">
              Google Workspace
            </h3>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--sv-ink-muted)]">
              <Lock className="w-3 h-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {REQUIRED_WORKSPACE_OWNER_EMAIL}
            </span>
          </div>
          {masterConfig?.lastSyncedAt && (
            <p className="text-[11px] font-mono text-[var(--sv-ink-muted)]">
              Last synced {formatIstDateTime(masterConfig.lastSyncedAt)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncing || (examSources.length === 0 && !masterSheetId)}
            onClick={() => void handleSyncNow()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Sync All
          </button>

          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleConnect()}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            {connecting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : wsConnected ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Sheet className="w-3.5 h-3.5" />
            )}
            {wsConnected
              ? `Connected (${wsEmail?.split('@')[0] || 'scorevault47'})`
              : 'Connect Google'}
          </button>
        </div>
      </div>

      {connectError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 space-y-1.5">
          <p>{connectError}</p>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
            <a
              href={GOOGLE_OAUTH_CONSENT_FIX_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline"
            >
              Add Test User in Cloud Console <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={GOOGLE_APIS_LIBRARY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline"
            >
              Enable Drive &amp; Sheets APIs <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}

      {/* Single Grouped Strip: All 4 Google Products */}
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--sv-border)] border-y border-[var(--sv-border)]">
        {services.map((svc) => {
          const Icon = svc.icon;
          return (
            <a
              key={svc.id}
              href={svc.href}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center justify-between gap-2 px-3 py-3 hover:bg-[var(--sv-surface-soft)]/70 transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${svc.tone}`} />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[var(--sv-ink)] truncate">{svc.label}</p>
                  <p className="text-[11px] text-[var(--sv-ink-muted)] truncate">{svc.sub}</p>
                </div>
              </div>
              <ExternalLink className="w-3 h-3 text-[var(--sv-ink-muted)] group-hover:text-[var(--sv-ink)] shrink-0" />
            </a>
          );
        })}
      </div>

      {/* Per-Exam Sheet & Drive Links (Merged inside same card) */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-[var(--sv-ink)]">
            Linked Exams ({examSources.length})
          </h4>
          {onOpenExamSheetsTab && (
            <button
              type="button"
              onClick={onOpenExamSheetsTab}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Manage Exams &amp; Sheets →
            </button>
          )}
        </div>

        {examSources.length === 0 ? (
          <p className="text-xs text-[var(--sv-ink-muted)]">
            No exam sheets yet. Open <strong>Exams &amp; Sheets</strong> to create a separate Google Sheet and Drive folder for each exam.
          </p>
        ) : (
          <div className="divide-y divide-[var(--sv-border)]">
            {examSources.map((src) => {
              const sheetHref = buildOwnerSheetUrl(src.sheetUrlOrId || masterConfig?.sheetUrlOrId);
              const driveHref = buildOwnerDriveFolderUrl(
                src.driveFolderUrlOrId || masterConfig?.masterDriveFolderUrlOrId
              );
              return (
                <div
                  key={src.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-bold text-[var(--sv-ink)]">{src.label}</span>
                    {src.tabNames?.length ? (
                      <span className="ml-2 text-[11px] font-mono text-[var(--sv-ink-muted)]">
                        {src.tabNames.join(', ')}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <a
                      href={sheetHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                    >
                      <Sheet className="w-3 h-3" />
                      Sheet
                    </a>
                    <a
                      href={driveHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-amber-700 dark:text-amber-300 hover:underline whitespace-nowrap"
                    >
                      <FolderOpen className="w-3 h-3" />
                      Drive
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyLinks(src, sheetHref, driveHref)}
                      aria-label={`Copy Sheet and Drive links for ${src.label}`}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--sv-ink-muted)] hover:text-[var(--sv-ink)] cursor-pointer whitespace-nowrap"
                    >
                      {copiedId === src.id ? (
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedId === src.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

