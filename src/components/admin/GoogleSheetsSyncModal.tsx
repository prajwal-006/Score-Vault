import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FolderTree,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Sheet,
  Unlock,
  X,
} from 'lucide-react';
import {
  DEFAULT_MASTER_SHEET_TABS,
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  commitSyncPlanViaBackend,
  downloadMasterGoogleSheetTemplate,
  extractGoogleSheetIdClient,
  fetchGoogleSheetTabsViaBackend,
  loadSavedGoogleSheetConfig,
  parseFetchedTabsToSyncPlan,
  saveGoogleSheetConfig,
  type BackendSyncResult,
  type SheetsSyncPlan,
} from '../../lib/googleSheetsSync';
import { resolveTestDisplayState } from '../../lib/testDisplayState';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  UpscTreeNode,
} from '../../types/platform';

interface GoogleSheetsSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingUpscNodes?: UpscTreeNode[];
  existingRecallNodes?: ActiveRecallTreeNode[];
  existingRecallGames?: ActiveRecallGame[];
  defaultSelectedTab?: string;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function GoogleSheetsSyncModal({
  isOpen,
  onClose,
  existingUpscNodes = [],
  existingRecallNodes = [],
  existingRecallGames = [],
  defaultSelectedTab,
  onNotify,
}: GoogleSheetsSyncModalProps) {
  const [sheetUrlOrId, setSheetUrlOrId] = useState('');
  const [allTabs, setAllTabs] = useState<string[]>([...DEFAULT_MASTER_SHEET_TABS]);
  const [selectedTabs, setSelectedTabs] = useState<string[]>([...DEFAULT_MASTER_SHEET_TABS]);
  const [newTabInput, setNewTabInput] = useState('');

  const [showAppsScript, setShowAppsScript] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [isPublished, setIsPublished] = useState(true);

  const [fetching, setFetching] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [progressDetail, setProgressDetail] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [plan, setPlan] = useState<SheetsSyncPlan | null>(null);
  const [lastResult, setLastResult] = useState<BackendSyncResult | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!isOpen) return;
    const saved = loadSavedGoogleSheetConfig();
    setSheetUrlOrId(saved.sheetUrlOrId);
    setAllTabs(saved.tabs);
    setSelectedTabs(
      defaultSelectedTab && saved.tabs.includes(defaultSelectedTab)
        ? [defaultSelectedTab]
        : saved.tabs
    );
    setLastSyncedAt(saved.lastSyncedAt);
    setErrorMsg(null);
    setLastResult(null);
  }, [isOpen, defaultSelectedTab]);

  if (!isOpen) return null;

  const busy = fetching || syncing;
  const detectedSheetId = extractGoogleSheetIdClient(sheetUrlOrId);

  const persistConfig = (nextUrl: string, nextTabs: string[], syncedAt?: string) => {
    saveGoogleSheetConfig({
      sheetUrlOrId: nextUrl,
      tabs: nextTabs,
      lastSyncedAt: syncedAt ?? lastSyncedAt,
    });
  };

  const handleClose = () => {
    if (busy) return;
    onClose();
  };

  const toggleTab = (tab: string) => {
    setSelectedTabs((prev) =>
      prev.includes(tab) ? prev.filter((t) => t !== tab) : [...prev, tab]
    );
  };

  const handleAddTab = () => {
    const clean = newTabInput.trim().replace(/[\r\n\t]/g, '').slice(0, 60);
    if (!clean) return;
    if (allTabs.includes(clean)) {
      if (!selectedTabs.includes(clean)) setSelectedTabs((prev) => [...prev, clean]);
      setNewTabInput('');
      return;
    }
    const nextAll = [...allTabs, clean].slice(0, 20);
    setAllTabs(nextAll);
    setSelectedTabs((prev) => [...prev, clean]);
    setNewTabInput('');
    persistConfig(sheetUrlOrId, nextAll);
  };

  const handleRemoveTab = (tab: string) => {
    const nextAll = allTabs.filter((t) => t !== tab);
    if (nextAll.length === 0) return;
    setAllTabs(nextAll);
    setSelectedTabs((prev) => prev.filter((t) => t !== tab));
    persistConfig(sheetUrlOrId, nextAll);
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      setShowAppsScript(true);
      onNotify('Copied Google Apps Script! Paste it at script.google.com and click Run.', 'success');
      window.setTimeout(() => setCopiedScript(false), 3000);
    } catch {
      setShowAppsScript(true);
      onNotify('Select and copy the script text shown below.', 'error');
    }
  };

  const handleFetchAndPreview = async (tabsToSync: string[]) => {
    const cleanUrl = sheetUrlOrId.trim();
    if (!cleanUrl) {
      setErrorMsg('Paste your Master Google Sheet URL or Sheet ID first.');
      return;
    }
    if (!extractGoogleSheetIdClient(cleanUrl)) {
      setErrorMsg(
        'Please paste a valid Google Sheet link (https://docs.google.com/spreadsheets/d/...) or Sheet ID.'
      );
      return;
    }
    if (tabsToSync.length === 0) {
      setErrorMsg('Select at least one exam tab to sync.');
      return;
    }

    setFetching(true);
    setErrorMsg(null);
    setLastResult(null);
    setPlan(null);
    persistConfig(cleanUrl, allTabs);

    try {
      const res = await fetchGoogleSheetTabsViaBackend(cleanUrl, tabsToSync);
      const nextPlan = parseFetchedTabsToSyncPlan(
        res.results,
        existingUpscNodes,
        existingRecallNodes,
        existingRecallGames
      );
      setPlan(nextPlan);

      const readableTabs = nextPlan.tabsSummary.filter((t) => t.ok).length;
      if (readableTabs === 0) {
        const firstErr =
          nextPlan.tabsSummary.find((t) => t.error)?.error ||
          'Could not read any selected tabs. Check sharing settings.';
        setErrorMsg(firstErr);
      } else if (nextPlan.validRowCount === 0) {
        setErrorMsg(
          'Tabs connected, but no valid question rows were found yet. Check the column headers or download the Master Template (.xlsx).'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch Google Sheet.');
    } finally {
      setFetching(false);
    }
  };

  const handleCommitSync = async () => {
    if (!plan || (plan.tests.length === 0 && plan.recallSheets.length === 0)) return;
    setSyncing(true);
    setErrorMsg(null);
    setProgressPct(2);
    setProgressStage('Sending batch to backend server...');
    setProgressDetail('');

    try {
      const result = await commitSyncPlanViaBackend(
        plan,
        existingUpscNodes,
        existingRecallNodes,
        existingRecallGames,
        { isPublished },
        (info) => {
          setProgressPct(info.percent);
          setProgressStage(info.stage);
          setProgressDetail(info.detail || '');
        }
      );
      const nowIso = new Date().toISOString();
      setLastSyncedAt(nowIso);
      setLastResult(result);
      persistConfig(sheetUrlOrId.trim(), allTabs, nowIso);
      onNotify(
        `Synced ${result.savedTests} test${result.savedTests === 1 ? '' : 's'} and ${result.savedRecallSheets} recall sheet${result.savedRecallSheets === 1 ? '' : 's'} (${result.writtenDocs} docs) via backend!`,
        'success'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backend sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const totalItems = plan ? plan.tests.length + plan.recallSheets.length : 0;
  const totalNewFolders = plan ? plan.newTestNodes.length + plan.newRecallNodes.length : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/65 backdrop-blur-[2px]">
      <div className="w-full max-w-4xl max-h-[92vh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Sheet className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base sm:text-lg font-bold tracking-tight">
                Google Sheets Live Sync
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                Multi-exam tabs → Auto-built tree → Saved securely via backend server
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            aria-label="Close Google Sheets sync dialog"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Step 1: Create or Connect Master Google Sheet */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  1. Create / Connect Master Google Sheet
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Includes <span className="font-semibold">Dashboard</span>,{' '}
                  <span className="font-semibold">SBI_Clerk</span>,{' '}
                  <span className="font-semibold">IBPS_PO</span>,{' '}
                  <span className="font-semibold">UPSC_Prelims</span>,{' '}
                  <span className="font-semibold">SSC_CGL</span>, and{' '}
                  <span className="font-semibold">Active_Recall</span> tabs.
                </p>
              </div>
              {lastSyncedAt && (
                <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Last synced: {new Date(lastSyncedAt).toLocaleString()}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={downloadMasterGoogleSheetTemplate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Master Template (.xlsx)
              </button>

              <button
                type="button"
                onClick={() => void handleCopyAppsScript()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F172A] dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-[#FACC15] text-xs font-bold cursor-pointer"
              >
                {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedScript ? 'Script Copied!' : 'Copy Auto-Creator Apps Script'}
              </button>

              <button
                type="button"
                onClick={() => setShowAppsScript((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                {showAppsScript ? 'Hide Script' : 'View Setup Steps'}
              </button>
            </div>

            {showAppsScript && (
              <div className="rounded-xl bg-slate-900 text-slate-100 p-3.5 space-y-2 border border-slate-700">
                <p className="text-[11px] text-amber-300 font-semibold">
                  Auto-creates all 6 tabs with real dropdowns for category, isFree, and correctIndex:
                </p>
                <ol className="text-[11px] text-slate-300 list-decimal list-inside space-y-0.5">
                  <li>Open <span className="font-mono text-white">script.google.com/home</span> → New project</li>
                  <li>Paste this script, click Save, select <span className="font-mono text-white">createScoreVaultMasterSheet</span>, and click Run</li>
                  <li>Open the new Sheet URL from the Execution Log → Share → Anyone with the link (Viewer)</li>
                </ol>
                <textarea
                  readOnly
                  value={GOOGLE_APPS_SCRIPT_TEMPLATE}
                  rows={6}
                  className="w-full rounded-lg bg-slate-950 border border-slate-800 p-2 font-mono text-[10px] text-slate-200 focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Connected Google Sheet URL or Sheet ID
              </label>
              <input
                type="url"
                value={sheetUrlOrId}
                onChange={(e) => setSheetUrlOrId(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/1AbC.../edit  or  published CSV URL"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {detectedSheetId ? (
                  <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Sheet ID detected: {detectedSheetId.slice(0, 14)}…
                  </span>
                ) : (
                  'Share setting required: open your Google Sheet → Share → General access → Anyone with the link (Viewer), or File → Share → Publish to web.'
                )}
              </p>
            </div>
          </div>

          {/* Step 2: Select Exam Tabs & Fetch */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                2. Select Exam Tab(s) to Sync
              </p>
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setSelectedTabs([...allTabs])}
                  className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Select all
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedTabs([])}
                  className="text-slate-500 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {allTabs.map((tab) => {
                const active = selectedTabs.includes(tab);
                return (
                  <div
                    key={tab}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
                      active
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-emerald-800 dark:text-emerald-200'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleTab(tab)}
                      className="inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                          active
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {active && <Check className="w-2.5 h-2.5" />}
                      </span>
                      {tab}
                    </button>
                    {allTabs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveTab(tab)}
                        aria-label={`Remove tab ${tab}`}
                        className="text-slate-400 hover:text-rose-500 cursor-pointer ml-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Add custom tab name */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={newTabInput}
                onChange={(e) => setNewTabInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTab();
                  }
                }}
                placeholder="Add custom tab name (e.g. RRB_NTPC)"
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 w-60"
              />
              <button
                type="button"
                onClick={handleAddTab}
                className="h-9 inline-flex items-center gap-1 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Tab
              </button>

              <div className="flex-1" />

              <button
                type="button"
                disabled={busy || selectedTabs.length === 0}
                onClick={() => void handleFetchAndPreview(selectedTabs)}
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-900 dark:text-slate-100 cursor-pointer disabled:opacity-50"
              >
                {fetching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Preview Selected ({selectedTabs.length})
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelectedTabs([...allTabs]);
                  void handleFetchAndPreview(allTabs);
                }}
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {fetching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sheet className="w-3.5 h-3.5" />
                )}
                Sync All Exams
              </button>
            </div>
          </div>

          {/* Error Banner */}
          {errorMsg && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <p>{errorMsg}</p>
            </div>
          )}

          {/* Success Banner */}
          {lastResult && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 space-y-1 text-xs text-emerald-900 dark:text-emerald-100">
              <p className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Synced {lastResult.savedTests} test{lastResult.savedTests === 1 ? '' : 's'} &amp;{' '}
                {lastResult.savedRecallSheets} recall sheet{lastResult.savedRecallSheets === 1 ? '' : 's'} (
                {lastResult.createdDocs} new, {lastResult.updatedDocs} updated)
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                Write mode:{' '}
                <span className="font-semibold">
                  {lastResult.writer === 'admin_sdk'
                    ? 'Firebase Admin SDK (Server)'
                    : 'Verified Admin Server Route'}
                </span>
                {lastResult.adminSdkNote ? ` — ${lastResult.adminSdkNote}` : ''}
              </p>
            </div>
          )}

          {/* Progress Bar */}
          {syncing && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                <span className="flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                  {progressStage || 'Syncing...'}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-200"
                  style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
                />
              </div>
              {progressDetail && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{progressDetail}</p>
              )}
            </div>
          )}

          {/* Pre-Publish Preview */}
          {plan && (
            <div className="space-y-4">
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-950/40">
                  <p className="text-[11px] font-semibold text-slate-500">Tests &amp; Sheets</p>
                  <p className="text-xl font-black text-slate-900 dark:text-white">{totalItems}</p>
                  <p className="text-[10px] text-slate-500">
                    {plan.tests.length} test(s) · {plan.recallSheets.length} recall
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-950/40">
                  <p className="text-[11px] font-semibold text-slate-500">New Sections / Folders</p>
                  <p className="text-xl font-black text-emerald-600">{totalNewFolders}</p>
                  <p className="text-[10px] text-slate-500">Auto-created in tree</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-950/40">
                  <p className="text-[11px] font-semibold text-slate-500">Free vs. Paid</p>
                  <p className="text-xl font-black text-slate-900 dark:text-white">
                    {plan.freeCount} <span className="text-slate-400 font-bold text-sm">/</span>{' '}
                    {plan.paidCount}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {plan.freeCount} free · {plan.paidCount} paid
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-slate-950/40">
                  <p className="text-[11px] font-semibold text-slate-500">Invalid Rows</p>
                  <p
                    className={`text-xl font-black ${
                      plan.invalidRowCount > 0 ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {plan.invalidRowCount}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {plan.validRowCount} valid of {plan.totalRows}
                  </p>
                </div>
              </div>

              {/* Per-tab status */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Tab Status
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {plan.tabsSummary.map((t) => (
                    <div
                      key={t.tabName}
                      className={`rounded-lg px-3 py-2 text-[11px] border flex items-center justify-between gap-2 ${
                        t.ok
                          ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                          : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200'
                      }`}
                    >
                      <span className="font-bold truncate">{t.tabName}</span>
                      <span className="shrink-0 text-[10px]">
                        {t.ok
                          ? `${t.validRows} rows · ${t.testCount + t.recallCount} item(s)`
                          : t.error || 'Unavailable'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* New Folders Preview */}
              {totalNewFolders > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <FolderTree className="w-3.5 h-3.5 text-emerald-600" />
                    New Folders &amp; Sections to Auto-Create ({totalNewFolders})
                  </p>
                  <div className="max-h-28 overflow-y-auto space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {[...plan.newTestNodes, ...plan.newRecallNodes].map((n) => (
                      <div key={n.id} className="truncate">
                        • {n.pathLabel}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Grouped Items Preview */}
              {totalItems > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    Grouped Tests &amp; Recall Sheets ({totalItems})
                  </div>
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {plan.tests.map((t) => {
                      const previewStatus = resolveTestDisplayState({
                        isPublished: t.isVisible !== false,
                        unlockDate: t.unlockDate,
                      });
                      return (
                        <div key={t.groupKey} className="px-3 py-2 flex items-center justify-between gap-3 text-[11px]">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                              {t.testTitle}
                            </p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {t.pathLabel} · {t.durationMinutes}m · +{t.marksPerCorrect}/-{t.negativeMarks}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                            {t.badgeText && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                {t.badgeText}
                              </span>
                            )}
                            {t.difficulty && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                                {t.difficulty}
                              </span>
                            )}
                            {previewStatus.state === 'hidden' && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                                Hidden
                              </span>
                            )}
                            {previewStatus.state === 'coming_soon' && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                Unlocks {previewStatus.unlockDateFormatted}
                              </span>
                            )}
                            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                              {t.questions.length} Qs
                            </span>
                            <span
                              className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                t.isFree
                                  ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {t.isFree ? <Unlock className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                              {t.isFree ? 'Free' : 'Paid'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    {plan.recallSheets.map((r) => (
                      <div key={r.groupKey} className="px-3 py-2 flex items-center justify-between gap-3 text-[11px]">
                        <div className="min-w-0">
                          <p className="font-bold text-indigo-700 dark:text-indigo-300 truncate">
                            {r.testTitle}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">{r.pathLabel}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                            {r.cards.length} cards
                          </span>
                          <span
                            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              r.isFree
                                ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {r.isFree ? <Unlock className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                            {r.isFree ? 'Free' : 'Paid'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Invalid Rows Report */}
              {plan.invalidRows.length > 0 && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900 overflow-hidden">
                  <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/50 text-[11px] font-bold text-rose-800 dark:text-rose-200">
                    Invalid Rows Skipped ({plan.invalidRows.length})
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-rose-100 dark:divide-rose-900/50 text-[11px]">
                    {plan.invalidRows.slice(0, 100).map((row, idx) => (
                      <div key={`${row.sheetName}_${row.rowNumber}_${idx}`} className="px-3 py-1.5 flex items-start gap-2">
                        <span className="font-mono font-bold text-rose-700 dark:text-rose-300 shrink-0">
                          {row.sheetName} #{row.rowNumber}
                        </span>
                        <span className="text-slate-700 dark:text-slate-300">{row.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            Publish synced exams live immediately
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
            <button
              type="button"
              disabled={busy || totalItems === 0}
              onClick={() => void handleCommitSync()}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {syncing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              {totalItems > 0 ? `Sync & Publish (${totalItems})` : 'Sync & Publish'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
