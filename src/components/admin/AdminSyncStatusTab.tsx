import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Diff,
  History,
  Loader2,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Sheet,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  fetchMasterSheetConfig,
  fetchSyncStatusOverview,
  pauseSheetAutoSync,
  previewSheetSyncDiff,
  rollbackToSnapshot,
  SHEET_CONDITIONAL_FORMATTING_RULES_TEXT,
  toggleArchiveTest,
  triggerSheetAutoSync,
  type HeaderLockError,
  type MasterSheetConfig,
  type SheetHealthWarning,
  type SyncDiffSummary,
  type SyncStatusOverviewResponse,
} from '../../lib/sheetAccessService';
import { formatIstDateTime } from '../../lib/istTime';
import { setSyncIndicatorState } from '../../lib/offlineCbtStore';
import {
  getEffectiveDriveAccessLevel,
  type AdminAccessContext,
  type MockTest,
  type UpscTreeNode,
} from '../../types/platform';
import { AdminCreateExamModal } from './AdminCreateExamModal';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';

interface AdminSyncStatusTabProps {
  adminAccess?: AdminAccessContext;
  tests: MockTest[];
  upscNodes: UpscTreeNode[];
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
  const [pendingDefaultsCount, setPendingDefaultsCount] = useState<number | null>(null);
  const [confirmRollbackId, setPendingRollbackId] = useState<string | null>(null);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [createExamOpen, setCreateExamOpen] = useState(false);
  const [sheetConfig, setSheetConfig] = useState<MasterSheetConfig | null>(null);
  const [testSearch, setTestSearch] = useState('');

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const [res, cfg] = await Promise.all([
        fetchSyncStatusOverview(),
        fetchMasterSheetConfig().catch(() => null),
      ]);
      setOverview(res);
      if (cfg) setSheetConfig(cfg);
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
      const res = await previewSheetSyncDiff();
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
    try {
      const res = await triggerSheetAutoSync({ force: true });
      setSyncIndicatorState('synced', res.lastSyncedAt);
      setPendingDiff(null);
      setPendingWarnings(null);
      setPendingHeaderLockErrors(null);
      setPendingDefaultsCount(null);
      const d = res.diff;
      const aborted = res.abortedTabs?.length || 0;
      onNotify(
        aborted > 0
          ? `Partial sync: Header Lock skipped ${aborted} broken tab(s). Live tests remain safe.`
          : d
          ? `Synced safely: +${d.added} added, ~${d.edited} edited, ${d.removed} soft-archived.`
          : `Synced ${res.savedTests} test(s) safely.`,
        aborted > 0 ? 'error' : 'success'
      );
      await loadOverview();
    } catch (err) {
      setSyncIndicatorState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      onNotify(err instanceof Error ? err.message : 'Sheet sync failed.', 'error');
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

  return (
    <div className="space-y-5">
      {/* Top Action & Safe Diff Bar */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                Safe Google Sheet Sync
              </h3>
              {activeHeaderLocks.length > 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200 text-[11px] font-bold">
                  <XCircle className="w-3.5 h-3.5" />
                  Lock Aborted {activeHeaderLocks.length} tab(s)
                </span>
              ) : pausedRemainingLabel ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-bold font-mono tabular-nums">
                  <PauseCircle className="w-3.5 h-3.5" />
                  Paused · {pausedRemainingLabel}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 text-[11px] font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Auto-Sync Ready
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Preview changes before applying to catch accidental wipes. Removed tests are soft-archived and never hard-deleted.
              {overview?.lastSyncedAt && (
                <span className="ml-1.5 text-slate-500 font-mono">
                  Last sync: {formatIstDateTime(overview.lastSyncedAt)}
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCreateExamOpen(true)}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-[#FACC15] text-xs font-extrabold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Exam
            </button>
            <button
              type="button"
              disabled={previewing || syncing}
              onClick={() => void handleDryRunPreview()}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer disabled:opacity-50"
            >
              {previewing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Diff className="w-3.5 h-3.5" />}
              Dry-Run Diff
            </button>
            <button
              type="button"
              disabled={syncing || previewing}
              onClick={() => void handleApplySync()}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              {pendingDiff ? 'Apply Sync' : 'Force Sync Now'}
            </button>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Sheet className="w-3.5 h-3.5" />
              Sheets &amp; Drive
            </button>
          </div>
        </div>

        {/* Dry-Run Diff Badge Strip */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold tabular-nums">
            <span className="text-slate-500 dark:text-slate-400 font-semibold mr-1">
              {pendingDiff ? 'Dry-Run Preview:' : 'Last Sync Diff:'}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
              +{activeDiff?.added ?? 0} added
            </span>
            <span className="px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
              ~{activeDiff?.edited ?? 0} edited
            </span>
            <span
              className={`px-2 py-0.5 rounded-md ${
                (activeDiff?.removed ?? 0) > 0
                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              -{activeDiff?.removed ?? 0} archive
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              Smart defaults filled: <strong>{activeDefaultsCount}</strong> blank cell(s) (60m, +1/-0.25, Visible)
            </span>
          </div>
        </div>

        {/* Sheet Header & Tab Lock Abort Banner */}
        {activeHeaderLocks.length > 0 && (
          <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 px-4 py-3 space-y-2 text-xs text-rose-950 dark:text-rose-100">
            <div className="flex items-start gap-2">
              <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-extrabold">
                  Header &amp; Tab Lock active — {activeHeaderLocks.length} tab(s) skipped automatically
                </p>
                <p className="text-[11px] opacity-90">
                  Missing, renamed, or mismatched headers were detected. Live tests and access records were left completely untouched so nothing gets wiped.
                </p>
              </div>
            </div>
            <ul className="pl-6 space-y-1 text-[11px] list-disc">
              {activeHeaderLocks.map((hl, i) => (
                <li key={`${hl.tabName}_${i}`}>
                  <span className="font-bold">{hl.tabName}:</span> {hl.reason}
                  {hl.missingHeaders && hl.missingHeaders.length > 0 && (
                    <span className="ml-1 font-mono text-[10px] opacity-85">
                      [{hl.missingHeaders.join(', ')}]
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* High-removal safety alert */}
        {pendingDiff && pendingDiff.removed > 0 && (
          <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">
                {pendingDiff.removed} test(s) are missing from your Sheet and will be soft-archived (not deleted).
              </p>
              {pendingDiff.removedTitles.length > 0 && (
                <p className="text-[11px] opacity-90">
                  {pendingDiff.removedTitles.join(', ')}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Pause Auto-Sync Controls */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Clock className="w-4 h-4 text-slate-400" />
            <span className="font-semibold">Pause Auto-Sync while bulk editing:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pausedRemainingLabel ? (
              <button
                type="button"
                disabled={pausing}
                onClick={() => void handleTogglePause(0)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <PlayCircle className="w-3.5 h-3.5" />
                Resume Auto-Sync Now
              </button>
            ) : (
              <>
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                  {PAUSE_DURATIONS.map((opt) => (
                    <button
                      key={opt.mins}
                      type="button"
                      onClick={() => setPauseMinutes(opt.mins)}
                      className={`px-2.5 h-8 text-[11px] font-bold cursor-pointer transition-colors ${
                        pauseMinutes === opt.mins
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={pausing}
                  onClick={() => void handleTogglePause(pauseMinutes)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0F172A] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {pausing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PauseCircle className="w-3.5 h-3.5" />}
                  Pause ({pauseMinutes}m)
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Sheet Health Warnings + Formatting Rules Helper */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {errorCount > 0 ? (
              <XCircle className="w-4 h-4 text-rose-600" />
            ) : warningCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-500" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            )}
            <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
              Sheet Health Checks
            </h3>
            <span className="text-[11px] font-bold text-slate-500 tabular-nums">
              {errorCount} error(s) · {warningCount} warning(s)
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyFormattingRules()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            {copiedRules ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
            {copiedRules ? 'Copied Rules!' : 'Copy Sheet Formatting Rules'}
          </button>
        </div>

        {activeWarnings.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No broken cells detected (checked missing <code className="font-mono">correctIndex</code>, invalid <code className="font-mono">unlockDate</code>, broken <code className="font-mono">passageId</code>, and <code className="font-mono">tableData</code>).
          </p>
        ) : (
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
            {activeWarnings.slice(0, 40).map((w, idx) => (
              <div
                key={`${w.tabName}_${w.rowNumber}_${w.kind}_${idx}`}
                className={`px-3.5 py-2.5 text-xs flex items-start justify-between gap-3 ${
                  w.severity === 'error'
                    ? 'bg-rose-50/60 dark:bg-rose-950/25 text-rose-900 dark:text-rose-200'
                    : 'bg-amber-50/60 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div className="min-w-0">
                  <p className="font-bold truncate">
                    {w.tabName} · Row {w.rowNumber}
                    {w.testId ? ` · ${w.testId}` : ''}
                  </p>
                  <p className="text-[11px] opacity-90">{w.message}</p>
                </div>
                <span className="text-[10px] font-mono font-bold uppercase shrink-0 px-1.5 py-0.5 rounded bg-white/70 dark:bg-slate-900/60">
                  {w.severity === 'error' ? 'RED' : 'AMBER'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Last 3 Sync Snapshots — One-Click Rollback */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
            Rollback Snapshots (Last 3)
          </h3>
        </div>
        {loading && !overview ? (
          <div className="text-xs text-slate-500 flex items-center gap-2 py-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading snapshots...
          </div>
        ) : !overview?.syncSnapshots?.length ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Snapshots are saved automatically on every sync so you can revert instantly if a Sheet edit goes wrong.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {overview.syncSnapshots.map((snap, idx) => (
              <div
                key={snap.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-0.5">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">
                    {idx === 0 ? 'Latest Snapshot' : `Snapshot #${idx + 1}`}
                  </p>
                  <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                    {snap.summary}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {formatIstDateTime(snap.createdAt)}
                  </p>
                </div>
                {confirmRollbackId === snap.id ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={rollingBackId === snap.id}
                      onClick={() => void handleRollback(snap.id)}
                      className="flex-1 h-8 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      {rollingBackId === snap.id ? 'Rolling back...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingRollbackId(null)}
                      className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPendingRollbackId(snap.id)}
                    className="h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-[#0F172A] dark:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Rollback
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Soft Archive / Restore Tests (ZERO Hard-Delete) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Archive className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
              Tests Archive / Restore
            </h3>
            <span className="text-[11px] text-slate-500">
              Soft hide only — zero hard deletes
            </span>
          </div>
          <input
            type="text"
            value={testSearch}
            onChange={(e) => setTestSearch(e.target.value)}
            placeholder="Filter tests..."
            className="h-8 w-full sm:w-52 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
          />
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-xs min-w-[520px]">
            <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3.5 py-2.5">Test</th>
                <th className="px-3.5 py-2.5">Section</th>
                <th className="px-3.5 py-2.5">State</th>
                <th className="px-3.5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {managedTests.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                    No tests synced yet.
                  </td>
                </tr>
              ) : (
                managedTests.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-3.5 py-2.5">
                      <p className="font-bold text-slate-900 dark:text-white truncate max-w-[260px]">
                        {t.title}
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 truncate max-w-[220px]">
                        {t.id}
                      </p>
                    </td>
                    <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300">
                      {t.sectionTag}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          t.isArchived
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {t.isArchived ? 'Archived' : 'Live'}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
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
                        className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                          t.isArchived
                            ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-400'
                        }`}
                      >
                        {t.isArchived ? (
                          <>
                            <ArchiveRestore className="w-3 h-3" /> Restore
                          </>
                        ) : (
                          <>
                            <Archive className="w-3 h-3" /> Archive
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AdminCreateExamModal
        isOpen={createExamOpen}
        onClose={() => setCreateExamOpen(false)}
        existingExams={upscNodes}
        config={sheetConfig}
        onCompleted={(cfg) => {
          setSheetConfig(cfg);
          void loadOverview();
        }}
        onNotify={onNotify}
      />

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
