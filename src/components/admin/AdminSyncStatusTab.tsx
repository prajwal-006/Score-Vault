import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Diff,
  History,
  Loader2,
  MoreHorizontal,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Sheet,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchSyncStatusOverview,
  pauseSheetAutoSync,
  previewSheetSyncDiff,
  rollbackToSnapshot,
  SHEET_CONDITIONAL_FORMATTING_RULES_TEXT,
  toggleArchiveTest,
  triggerSheetAutoSync,
  type ExamSheetSource,
  type HeaderLockError,
  type SheetHealthWarning,
  type SyncDiffSummary,
  type SyncStatusOverviewResponse,
  type SyncWorkbookDiagnostic,
} from '../../lib/sheetAccessService';
import { captureMonitorEvent } from '../../lib/errorMonitor';
import { formatIstDateTime } from '../../lib/istTime';
import { clearStaleCachesForFreshSync, setSyncIndicatorState } from '../../lib/offlineCbtStore';
import {
  completeSyncJob,
  failSyncJob,
  startSyncJob,
  updateSyncJob,
} from '../../lib/syncProgress';
import { InlineSyncProgressBar } from '../RealTimeProgressBar';
import {
  getEffectiveDriveAccessLevel,
  type AdminAccessContext,
  type MockTest,
  type UpscTreeNode,
} from '../../types/platform';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';

interface AdminSyncStatusTabProps {
  adminAccess?: AdminAccessContext;
  tests: MockTest[];
  upscNodes: UpscTreeNode[];
  examSources?: ExamSheetSource[];
  sheetUrlOrId?: string;
  onSyncSuccess?: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const PAUSE_DURATIONS = [
  { mins: 15, label: '15m' },
  { mins: 30, label: '30m' },
  { mins: 60, label: '1h' },
  { mins: 120, label: '2h' },
];

export function AdminSyncStatusTab({
  adminAccess,
  tests,
  upscNodes,
  examSources,
  sheetUrlOrId,
  onSyncSuccess,
  onNotify,
}: AdminSyncStatusTabProps) {
  const driveAccessLevel = adminAccess
    ? adminAccess.isRootOwner || adminAccess.level === 0
      ? 'edit'
      : getEffectiveDriveAccessLevel(adminAccess, false)
    : 'edit';
  const [overview, setOverview] = useState<SyncStatusOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [pauseMinutes, setPauseMinutes] = useState(30);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pendingDiff, setPendingDiff] = useState<SyncDiffSummary | null>(null);
  const [pendingWarnings, setPendingWarnings] = useState<SheetHealthWarning[] | null>(null);
  const [pendingHeaderLockErrors, setPendingHeaderLockErrors] = useState<HeaderLockError[] | null>(null);
  const [pendingDiagnostics, setPendingDiagnostics] = useState<SyncWorkbookDiagnostic[] | null>(null);
  const [pendingDefaultsCount, setPendingDefaultsCount] = useState<number | null>(null);
  const [confirmRollbackId, setPendingRollbackId] = useState<string | null>(null);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [testSearch, setTestSearch] = useState('');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'diff' | 'rollback' | 'health' | 'archive' | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchSyncStatusOverview();
      setOverview(res);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not load sync status.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Update countdown every second only while paused
  useEffect(() => {
    const pausedIso = overview?.autoSyncPausedUntil;
    if (!pausedIso || Date.parse(pausedIso) <= Date.now()) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [overview?.autoSyncPausedUntil]);

  const pausedRemainingLabel = useMemo(() => {
    const pausedIso = overview?.autoSyncPausedUntil;
    if (!pausedIso) return '';
    const diffMs = Date.parse(pausedIso) - nowMs;
    if (!Number.isFinite(diffMs) || diffMs <= 0) return '';
    const totalSec = Math.ceil(diffMs / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }, [overview?.autoSyncPausedUntil, nowMs]);

  const handleDryRunPreview = async () => {
    setPreviewing(true);
    try {
      const res = await previewSheetSyncDiff({
        sheetUrlOrId: sheetUrlOrId?.trim() || undefined,
        examSources: examSources && examSources.length > 0 ? examSources : undefined,
      });
      setPendingDiff(res.diff || null);
      setPendingWarnings(res.healthWarnings || []);
      setPendingHeaderLockErrors(res.headerLockErrors || []);
      setPendingDefaultsCount(res.defaultsAppliedCount ?? 0);
      const d = res.diff;
      const aborted = res.abortedTabs?.length || 0;
      onNotify(
        aborted > 0
          ? `Header Lock aborted ${aborted} tab(s) — live tests were protected and left untouched.`
          : d
          ? `Dry-run complete: +${d.added} added, ~${d.edited} edited, -${d.removed} to archive.`
          : 'Dry-run complete: no sheet changes detected.',
        aborted > 0 ? 'error' : 'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not run dry-run diff preview.',
        'error'
      );
    } finally {
      setPreviewing(false);
    }
  };

  const handleApplySync = async () => {
    setSyncing(true);
    setSyncIndicatorState('syncing');
    startSyncJob({
      id: 'sheet_autosync',
      label: 'Google Sheet Sync',
      stage: 'Reading Exam Catalog',
      total: 3,
      unit: 'tabs',
      onRetry: () => {
        void handleApplySync();
      },
    });
    updateSyncJob('sheet_autosync', {
      stage: 'Reading Rules & Flow',
      completed: 1,
      total: 3,
      percent: 32,
    });
    try {
      const res = await triggerSheetAutoSync({
        force: true,
        ...(sheetUrlOrId?.trim() ? { sheetUrlOrId: sheetUrlOrId.trim() } : {}),
        ...(examSources && examSources.length > 0 ? { examSources } : {}),
      });
      // Refresh IndexedDB test bundles & Service Worker API cache so renamed tabs, Stage hierarchy & 100-Q tests appear immediately
      await clearStaleCachesForFreshSync();
      const totalTabs = Math.max(res.tabSummaries?.length || 0, 1);
      const okTabs = res.tabSummaries
        ? res.tabSummaries.filter((t) => t.ok !== false).length
        : Math.max(0, totalTabs - (res.abortedTabs?.length || 0));
      setSyncIndicatorState('synced', res.lastSyncedAt);
      setPendingDiff(null);
      setPendingWarnings(null);
      setPendingHeaderLockErrors(null);
      setPendingDiagnostics(res.diagnostics || null);
      setPendingDefaultsCount(null);
      const d = res.diff;
      const aborted = res.abortedTabs?.length || 0;
      const lockDetail = (res.headerLockErrors || [])
        .slice(0, 2)
        .map((e) =>
          e.missingHeaders && e.missingHeaders.length > 0
            ? `${e.tabName} (missing: ${e.missingHeaders.join(', ')})`
            : e.tabName
        )
        .join('; ');
      for (const diag of res.diagnostics || []) {
        if (diag.errors.length > 0) {
          captureMonitorEvent({
            severity: diag.errors.some((e) => /401|403|permission/i.test(e)) ? 'CRITICAL' : 'WARNING',
            category: 'Sheet',
            source: 'sheet_sync_diagnostics',
            errorCode: 'WORKBOOK_SYNC_ERROR',
            summary: `${diag.spreadsheetTitle} (${diag.spreadsheetId}): ${diag.errors.join(' · ')}`,
            affected: { exam: diag.label },
            role: 'Admin',
          });
        }
      }
      if (aborted > 0) {
        const msg = lockDetail
          ? `Header Lock skipped ${lockDetail}. Live tests remain safe.`
          : `Header Lock skipped ${aborted} tab(s). Live tests remain safe.`;
        updateSyncJob('sheet_autosync', {
          stage: 'Partial Sync',
          completed: okTabs,
          total: totalTabs,
          percent: Math.round((okTabs / totalTabs) * 100),
        });
        failSyncJob('sheet_autosync', msg, {
          partial: true,
          stage: 'Partial Sync',
          onRetry: () => {
            void handleApplySync();
          },
        });
        onNotify(msg, 'error');
      } else {
        const hasReadableRows = (res.tabSummaries || []).some((t) => t.ok && t.rows > 0);
        const zeroWrittenUnexpectedly =
          res.savedTests === 0 && hasReadableRows && (res.skippedTabs?.length || 0) === 0;
        if (zeroWrittenUnexpectedly) {
          const warnMsg =
            res.note ||
            'Sheet tabs were read, but 0 tests were written to Firestore. Click Sync Now again.';
          failSyncJob('sheet_autosync', warnMsg, {
            partial: true,
            stage: 'Not Published',
            onRetry: () => {
              void handleApplySync();
            },
          });
          onNotify(warnMsg, 'error');
        } else {
          completeSyncJob('sheet_autosync', 'Sync Complete', totalTabs, totalTabs);
          const warnList = res.healthWarnings || [];
          const errLen = warnList.filter((w) => w.severity === 'error').length;
          const noteLen = warnList.filter((w) => w.severity === 'warning').length;
          const suffix =
            errLen > 0
              ? ` · ${errLen} error(s) — check Health`
              : noteLen > 0
              ? ` · ${noteLen} tab note(s) auto-fixed`
              : '';
          onNotify(
            d
              ? `Synced ${res.savedTests} test(s): +${d.added} added, ~${d.edited} edited, -${d.removed} archived${suffix}.`
              : `Synced ${res.savedTests} test(s)${suffix}.`,
            errLen > 0 ? 'error' : 'success'
          );
        }
      }
      onSyncSuccess?.();
      await loadOverview();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Sheet sync failed.';
      const msg = /connect at least one exam google sheet/i.test(rawMsg)
        ? 'No exam Sheet connected yet — click Setup to link it.'
        : rawMsg;
      setSyncIndicatorState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      captureMonitorEvent({
        severity: /401|403|permission/i.test(msg) ? 'CRITICAL' : 'WARNING',
        category: 'Sheet',
        source: 'sheet_sync_apply',
        errorCode: /401|403|permission/i.test(msg) ? 'SHEET_OR_FIRESTORE_403' : 'SHEET_SYNC_FAILED',
        summary: msg.slice(0, 320),
        role: 'Admin',
      });
      failSyncJob('sheet_autosync', msg, {
        stage: 'Sync Error',
        onRetry: () => {
          void handleApplySync();
        },
      });
      onNotify(msg, 'error');
      await loadOverview();
    } finally {
      setSyncing(false);
    }
  };

  const handleTogglePause = async (minutes: number) => {
    setPausing(true);
    try {
      const pausedUntil = await pauseSheetAutoSync(minutes);
      setOverview((prev) => (prev ? { ...prev, autoSyncPausedUntil: pausedUntil } : prev));
      setNowMs(Date.now());
      onNotify(
        minutes > 0
          ? `Auto-sync paused for ${minutes} min (auto-resumes automatically).`
          : 'Auto-sync resumed.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update pause timer.', 'error');
    } finally {
      setPausing(false);
    }
  };

  const handleRollback = async (snapshotId: string) => {
    setRollingBackId(snapshotId);
    try {
      const res = await rollbackToSnapshot(snapshotId);
      setPendingRollbackId(null);
      onNotify(
        `Rolled back ${res.restoredCount} test(s). Auto-sync paused 15m so you can fix the Sheet.`,
        'success'
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Rollback failed.', 'error');
    } finally {
      setRollingBackId(null);
    }
  };

  const handleArchiveToggle = async (
    testId: string,
    title: string,
    sectionTag: string,
    action: 'archive' | 'restore'
  ) => {
    setArchivingId(testId);
    try {
      await toggleArchiveTest({ testId, title, sectionTag, action });
      onNotify(
        action === 'archive'
          ? `Soft-archived "${title}" (hidden from students, easily restorable).`
          : `Restored "${title}" back live.`,
        'success'
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update archive status.', 'error');
    } finally {
      setArchivingId(null);
    }
  };

  const handleCopyFormattingRules = async () => {
    try {
      await navigator.clipboard.writeText(SHEET_CONDITIONAL_FORMATTING_RULES_TEXT);
      setCopiedRules(true);
      onNotify('Copied Google Sheets conditional formatting rules (red/amber).', 'success');
      window.setTimeout(() => setCopiedRules(false), 2400);
    } catch {
      onNotify('Could not access clipboard. Select and copy manually.', 'error');
    }
  };

  const activeDiff = pendingDiff || overview?.lastDiff || null;
  const activeWarnings = pendingWarnings ?? overview?.lastHealthWarnings ?? [];
  const activeHeaderLocks = pendingHeaderLockErrors ?? overview?.lastHeaderLockErrors ?? [];
  const activeDiagnostics = pendingDiagnostics ?? overview?.lastDiagnostics ?? [];
  const activeDefaultsCount = pendingDefaultsCount ?? overview?.lastDefaultsAppliedCount ?? 0;

  const archivedIds = useMemo(
    () => new Set((overview?.archivedTests || []).map((a) => a.id)),
    [overview?.archivedTests]
  );

  // List published tests from upscTree / MockTest list for one-click soft archive (never hard-delete)
  const managedTests = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    const rows: Array<{ id: string; title: string; sectionTag: string; isArchived: boolean }> = [];
    const seen = new Set<string>();
    for (const a of overview?.archivedTests || []) {
      seen.add(a.id);
      rows.push({
        id: a.id,
        title: a.title || a.id,
        sectionTag: a.sectionTag || (a.reason === 'removed_from_sheet' ? 'Removed from Sheet' : 'Manual'),
        isArchived: true,
      });
    }
    for (const n of upscNodes) {
      if (n.nodeType !== 'test' || seen.has(n.id)) continue;
      seen.add(n.id);
      rows.push({
        id: n.id,
        title: n.title,
        sectionTag: n.sectionTag || 'Live Test',
        isArchived: archivedIds.has(n.id) || n.isPublished === false,
      });
    }
    for (const t of tests) {
      if (seen.has(t.id)) continue;
      rows.push({
        id: t.id,
        title: t.title,
        sectionTag: 'Live Test',
        isArchived: archivedIds.has(t.id) || t.isPublished === false,
      });
    }
    const filtered = q
      ? rows.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.sectionTag.toLowerCase().includes(q) ||
            r.id.toLowerCase().includes(q)
        )
      : rows;
    return filtered.slice(0, 30);
  }, [overview?.archivedTests, upscNodes, tests, archivedIds, testSearch]);

  const errorCount = activeWarnings.filter((w) => w.severity === 'error').length;
  const warningCount = activeWarnings.filter((w) => w.severity === 'warning').length;
  const livePublishedTestCount = useMemo(
    () =>
      upscNodes.filter((n) => n.nodeType === 'test' && n.isPublished !== false).length ||
      tests.filter((t) => t.isPublished !== false).length,
    [upscNodes, tests]
  );
  const notPublishedYet =
    !loading &&
    overview !== null &&
    livePublishedTestCount === 0 &&
    (overview.syncedTestCount ?? 0) === 0;

  return (
    <div className="space-y-4">
      {/* Compact Single-Row Command Bar (4 crisp controls max) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
              Sheet Sync
            </h3>
            {activeHeaderLocks.length > 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200 text-[11px] font-bold">
                <XCircle className="w-3 h-3" />
                {activeHeaderLocks.length} Lock Error
              </span>
            ) : errorCount > 0 ? (
              <button
                type="button"
                onClick={() => setDrawerTab('health')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200 text-[11px] font-bold cursor-pointer"
              >
                <XCircle className="w-3 h-3" />
                {errorCount} {errorCount === 1 ? 'Error' : 'Errors'}
              </button>
            ) : pausedRemainingLabel ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-bold font-mono tabular-nums">
                <PauseCircle className="w-3 h-3" />
                Paused {pausedRemainingLabel}
              </span>
            ) : notPublishedYet ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-bold">
                <AlertTriangle className="w-3 h-3" />
                Not Published
              </span>
            ) : warningCount > 0 ? (
              <button
                type="button"
                onClick={() => setDrawerTab('health')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-bold cursor-pointer"
              >
                <AlertTriangle className="w-3 h-3" />
                Synced · {warningCount} {warningCount === 1 ? 'Note' : 'Notes'}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 text-[11px] font-bold">
                <CheckCircle2 className="w-3 h-3" />
                Synced
              </span>
            )}
            {notPublishedYet ? (
              <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium hidden sm:inline">
                Click Sync Now to publish tests to Test Series
              </span>
            ) : overview?.lastSyncedAt ? (
              <span className="text-[11px] text-slate-500 font-mono tabular-nums hidden sm:inline">
                {formatIstDateTime(overview.lastSyncedAt)}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            <button
              type="button"
              disabled={syncing || previewing}
              onClick={() => void handleApplySync()}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Sync Now
            </button>
            <div className="relative">
              <button
                type="button"
                aria-label="More sync actions"
                onClick={() => setMoreMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-white cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4" />
                <span className="hidden sm:inline">More</span>
              </button>
              {moreMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setMoreMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 mt-1.5 z-40 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <button
                      type="button"
                      disabled={previewing || syncing}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setDrawerTab('diff');
                        void handleDryRunPreview();
                      }}
                      className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      <Diff className="w-3.5 h-3.5" /> Dry-Run Diff
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setDrawerTab('rollback');
                      }}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <span className="flex items-center gap-2"><History className="w-3.5 h-3.5" /> Rollback</span>
                      <span className="text-[10px] font-mono text-slate-400">{overview?.syncSnapshots?.length ?? 0}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setDrawerTab('health');
                      }}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <span className="flex items-center gap-2"><AlertTriangle className="w-3.5 h-3.5" /> Health Checks</span>
                      {(errorCount + warningCount) > 0 && (
                        <span className="text-[10px] font-mono text-amber-600">{errorCount + warningCount}</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setDrawerTab('archive');
                      }}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <span className="flex items-center gap-2"><Archive className="w-3.5 h-3.5" /> Archive</span>
                      <span className="text-[10px] font-mono text-slate-400">{managedTests.length}</span>
                    </button>
                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      disabled={pausing}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        void handleTogglePause(pausedRemainingLabel ? 0 : pauseMinutes);
                      }}
                      className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      {pausedRemainingLabel ? (
                        <><PlayCircle className="w-3.5 h-3.5 text-emerald-600" /> Resume Sync</>
                      ) : (
                        <><PauseCircle className="w-3.5 h-3.5 text-amber-600" /> Pause ({pauseMinutes}m)</>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setModalOpen(true);
                      }}
                      className="w-full px-3 py-2 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Sheet className="w-3.5 h-3.5" /> Sheet Settings
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Live % Progress Bar */}
        <InlineSyncProgressBar />

        {/* Compact Diff Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-bold tabular-nums">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              +{activeDiff?.added ?? 0} Added
            </span>
            <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
              ~{activeDiff?.edited ?? 0} Edited
            </span>
            <span
              className={`px-2 py-0.5 rounded-md ${
                (activeDiff?.removed ?? 0) > 0
                  ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              -{activeDiff?.removed ?? 0} Archived
            </span>
            {activeDefaultsCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                {activeDefaultsCount} Defaults
              </span>
            )}
          </div>
          {(errorCount > 0 || warningCount > 0) && (
            <button
              type="button"
              onClick={() => setDrawerTab('health')}
              className={`hover:underline cursor-pointer ${
                errorCount > 0
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              {errorCount > 0 ? `${errorCount} ${errorCount === 1 ? 'Error' : 'Errors'} · ` : ''}
              {warningCount} {warningCount === 1 ? 'Note' : 'Notes'}
            </button>
          )}
        </div>

        {/* Header Lock Alert (only when broken) */}
        {activeHeaderLocks.length > 0 && (
          <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 px-3 py-2 text-xs text-rose-950 dark:text-rose-100 space-y-1">
            {activeHeaderLocks.map((hl, i) => (
              <p key={`${hl.tabName}_${i}`} className="font-semibold">
                {hl.tabName}: {hl.reason}
              </p>
            ))}
          </div>
        )}
      </section>

      {/* Compact Live Workbook Diagnostics Grid */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Workbooks ({activeDiagnostics.length})
          </h3>
          {loading && !overview && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />}
        </div>

        {activeDiagnostics.length === 0 ? (
          <p className="text-xs text-slate-500 py-3 text-center">No diagnostics yet. Click Sync Now.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {activeDiagnostics.map((diag) => (
              <div
                key={`${diag.spreadsheetId}_${diag.label}`}
                className={`rounded-xl border p-3 space-y-2 text-xs ${
                  diag.errors.length > 0
                    ? 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-extrabold text-[#0F172A] dark:text-white truncate">
                      {diag.spreadsheetTitle || diag.label}
                    </p>
                    <p className="text-[10px] font-mono text-slate-500 truncate">
                      {diag.spreadsheetId}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      diag.errors.length > 0
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200'
                        : diag.catalogFound
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {diag.errors.length > 0 ? 'Error' : diag.catalogFound ? 'Catalog' : 'Legacy'}
                  </span>
                </div>
                {diag.discoveredTabs.length > 0 && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate" title={diag.discoveredTabs.join(' · ')}>
                    {diag.discoveredTabs.join(' · ')}
                  </p>
                )}
                {diag.rowsPerTab.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {diag.rowsPerTab.map((rt) => (
                      <span
                        key={rt.tabName}
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold font-mono tabular-nums ${
                          rt.ok
                            ? 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                            : 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200'
                        }`}
                      >
                        {rt.tabName}: {rt.ok ? `${rt.rows} Q` : 'ERR'}
                      </span>
                    ))}
                  </div>
                )}
                {diag.errors.map((e, idx) => (
                  <p key={`e_${idx}`} className="text-[10px] font-semibold text-rose-700 dark:text-rose-300 line-clamp-2">
                    {e}
                  </p>
                ))}
                {diag.warnings.map((w, idx) => (
                  <p key={`w_${idx}`} className="text-[10px] text-amber-700 dark:text-amber-300 line-clamp-2">
                    {w}
                  </p>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Slide-over Drawer for Secondary Actions (keeps main screen zero-scroll) */}
      {drawerTab && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            onClick={() => setDrawerTab(null)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-full max-w-md h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
            <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                {(['diff', 'rollback', 'health', 'archive'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setDrawerTab(tab)}
                    className={`h-8 px-2.5 rounded-lg capitalize cursor-pointer transition-colors ${
                      drawerTab === tab
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => setDrawerTab(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto sv-scroll-pane p-4 space-y-3 text-xs">
              {drawerTab === 'diff' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">Dry-Run Diff</span>
                    <button
                      type="button"
                      disabled={previewing || syncing}
                      onClick={() => void handleDryRunPreview()}
                      className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {previewing ? 'Checking...' : 'Run Diff'}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-bold tabular-nums">
                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-center">
                      +{activeDiff?.added ?? 0} Added
                    </div>
                    <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 text-center">
                      ~{activeDiff?.edited ?? 0} Edited
                    </div>
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 text-center">
                      -{activeDiff?.removed ?? 0} Archive
                    </div>
                  </div>
                  {pendingDiff && pendingDiff.removedTitles.length > 0 && (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-800 p-3 text-rose-800 dark:text-rose-200">
                      {pendingDiff.removedTitles.join(', ')}
                    </div>
                  )}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-500">Pause Duration</span>
                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                      {PAUSE_DURATIONS.map((opt) => (
                        <button
                          key={opt.mins}
                          type="button"
                          onClick={() => setPauseMinutes(opt.mins)}
                          className={`px-2.5 h-7 text-[11px] font-semibold cursor-pointer ${
                            pauseMinutes === opt.mins
                              ? 'bg-blue-600 text-white'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {drawerTab === 'rollback' && (
                !overview?.syncSnapshots?.length ? (
                  <p className="text-slate-500 py-4 text-center">No snapshots saved.</p>
                ) : (
                  <div className="space-y-2.5">
                    {overview.syncSnapshots.map((snap, idx) => (
                      <div key={snap.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {idx === 0 ? 'Latest' : `Snapshot #${idx + 1}`}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500">
                            {formatIstDateTime(snap.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">{snap.summary}</p>
                        {confirmRollbackId === snap.id ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={rollingBackId === snap.id}
                              onClick={() => void handleRollback(snap.id)}
                              className="flex-1 h-8 rounded-lg bg-rose-600 text-white font-bold cursor-pointer disabled:opacity-50"
                            >
                              {rollingBackId === snap.id ? 'Restoring...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingRollbackId(null)}
                              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPendingRollbackId(snap.id)}
                            className="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-bold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Rollback
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )
              )}

              {drawerTab === 'health' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {errorCount} {errorCount === 1 ? 'Error' : 'Errors'} · {warningCount} {warningCount === 1 ? 'Warning' : 'Warnings'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyFormattingRules()}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                    >
                      {copiedRules ? <Check className="w-3 h-3 text-emerald-600" /> : <ClipboardCopy className="w-3 h-3" />}
                      {copiedRules ? 'Copied' : 'Copy Rules'}
                    </button>
                  </div>
                  {activeWarnings.length === 0 ? (
                    <p className="text-slate-500 py-4 text-center">No broken cells found.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                      {activeWarnings.slice(0, 40).map((w, idx) => (
                        <div key={`${w.tabName}_${w.rowNumber}_${idx}`} className="p-2.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold truncate">{w.tabName} · Row {w.rowNumber}</span>
                            <span className={`text-[10px] font-mono font-bold ${w.severity === 'error' ? 'text-rose-600' : 'text-amber-600'}`}>
                              {w.severity === 'error' ? 'ERR' : 'WARN'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">{w.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {drawerTab === 'archive' && (
                <>
                  <input
                    type="text"
                    value={testSearch}
                    onChange={(e) => setTestSearch(e.target.value)}
                    placeholder="Search tests..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                    {managedTests.length === 0 ? (
                      <p className="p-4 text-center text-slate-500">No tests synced.</p>
                    ) : (
                      managedTests.map((t) => (
                        <div key={t.id} className="p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold truncate">{t.title}</p>
                            <p className="text-[10px] text-slate-500 truncate">{t.sectionTag}</p>
                          </div>
                          <button
                            type="button"
                            disabled={archivingId === t.id}
                            onClick={() =>
                              void handleArchiveToggle(
                                t.id,
                                t.title,
                                t.sectionTag,
                                t.isArchived ? 'restore' : 'archive'
                              )
                            }
                            className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer shrink-0 disabled:opacity-50 ${
                              t.isArchived
                                ? 'bg-emerald-600 text-white'
                                : 'border border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {t.isArchived ? (
                              <><ArchiveRestore className="w-3 h-3" /> Restore</>
                            ) : (
                              <><Archive className="w-3 h-3" /> Archive</>
                            )}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      <GoogleSheetsSyncModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSynced={() => void loadOverview()}
        onNotify={onNotify}
        driveAccessLevel={driveAccessLevel}
      />
    </div>
  );
}
