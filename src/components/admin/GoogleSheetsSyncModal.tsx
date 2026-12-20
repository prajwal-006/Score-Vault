import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  FolderOpen,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Save,
  Sheet,
  Trash2,
  X,
  Zap,
  AlertCircle,
} from 'lucide-react';
import {
  DEFAULT_MASTER_SHEET_TABS,
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  downloadMasterGoogleSheetTemplate,
  extractGoogleSheetIdClient,
  saveGoogleSheetConfig,
} from '../../lib/googleSheetsSync';
import {
  buildGeminiExamLinksPrompt,
  extractDriveFolderId,
} from '../../lib/cbtContentFormatter';
import {
  buildOwnerDriveFolderUrl,
  buildOwnerSheetUrl,
} from './GoogleWorkspaceHubCard';
import {
  fetchMasterSheetConfig,
  parseReminderDaysInput,
  saveMasterSheetConfig,
  triggerSheetAutoSync,
  type ExamSheetSource,
  type MasterSheetConfig,
  type SheetAutoSyncResult,
} from '../../lib/sheetAccessService';
import { SyncStatusBadge } from '../SyncStatusBadge';
import { WorkspaceDriveLinkerCard } from './WorkspaceDriveLinkerCard';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  DriveAccessLevel,
  UpscTreeNode,
} from '../../types/platform';

interface GoogleSheetsSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingUpscNodes?: UpscTreeNode[];
  existingRecallNodes?: ActiveRecallTreeNode[];
  existingRecallGames?: ActiveRecallGame[];
  defaultSelectedTab?: string;
  onSynced?: (result: SheetAutoSyncResult) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  driveAccessLevel?: DriveAccessLevel;
}

const SYNC_INTERVAL_OPTIONS = [15, 20, 30, 60];
const EMAIL_INTERVAL_OPTIONS = [
  { value: 1, label: 'Every 1 hour' },
  { value: 6, label: 'Every 6 hours' },
  { value: 12, label: 'Every 12 hours' },
  { value: 24, label: 'Once daily (24h)' },
];

export function GoogleSheetsSyncModal({
  isOpen,
  onClose,
  onSynced,
  onNotify,
  driveAccessLevel = 'edit',
}: GoogleSheetsSyncModalProps) {
  const canEditDrive = driveAccessLevel === 'edit';
  const canCopyLinks = driveAccessLevel === 'comment' || driveAccessLevel === 'edit';
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sheetUrlOrId, setSheetUrlOrId] = useState('');
  const [masterDriveFolderUrlOrId, setMasterDriveFolderUrlOrId] = useState('');
  const [tabs, setTabs] = useState<string[]>([...DEFAULT_MASTER_SHEET_TABS]);
  const [newTabInput, setNewTabInput] = useState('');
  const [examSources, setExamSources] = useState<ExamSheetSource[]>([]);
  const [newExamKey, setNewExamKey] = useState('');
  const [newExamLabel, setNewExamLabel] = useState('');
  const [newExamSheetUrl, setNewExamSheetUrl] = useState('');
  const [newExamDriveUrl, setNewExamDriveUrl] = useState('');
  const [copiedExamId, setCopiedExamId] = useState<string | null>(null);
  const [studentAccessTab, setStudentAccessTab] = useState('Student_Access');
  const [accessPassesTab, setAccessPassesTab] = useState('Access_Passes');

  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [autoSyncIntervalSeconds, setAutoSyncIntervalSeconds] = useState(20);

  const [autoEmailEnabled, setAutoEmailEnabled] = useState(true);
  const [reminderDaysText, setReminderDaysText] = useState('7, 1, 0');
  const [emailCheckIntervalHours, setEmailCheckIntervalHours] = useState(6);
  const [appsScriptWebhookUrl, setAppsScriptWebhookUrl] = useState('');

  const [lastSyncedAt, setLastSyncedAt] = useState<string | undefined>(undefined);
  const [lastEmailRunAt, setLastEmailRunAt] = useState<string | undefined>(undefined);
  const [lastResult, setLastResult] = useState<SheetAutoSyncResult | null>(null);

  const [showAppsScript, setShowAppsScript] = useState(false);
  const [showManualAdvanced, setShowManualAdvanced] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    setLastResult(null);

    void fetchMasterSheetConfig()
      .then((cfg: MasterSheetConfig) => {
        if (cancelled) return;
        setSheetUrlOrId(cfg.sheetUrlOrId || '');
        setMasterDriveFolderUrlOrId(cfg.masterDriveFolderUrlOrId || '');
        setTabs(cfg.tabs && cfg.tabs.length > 0 ? cfg.tabs : [...DEFAULT_MASTER_SHEET_TABS]);
        setExamSources(Array.isArray(cfg.examSources) ? cfg.examSources : []);
        setStudentAccessTab(cfg.studentAccessTab || 'Student_Access');
        setAccessPassesTab(cfg.accessPassesTab || 'Access_Passes');
        setAutoSyncEnabled(cfg.autoSyncEnabled !== false);
        setAutoSyncIntervalSeconds(cfg.autoSyncIntervalSeconds || 20);
        setAutoEmailEnabled(cfg.autoEmailEnabled !== false);
        setReminderDaysText(
          Array.isArray(cfg.reminderDaysBefore) && cfg.reminderDaysBefore.length > 0
            ? cfg.reminderDaysBefore.join(', ')
            : '7, 1, 0'
        );
        setEmailCheckIntervalHours(cfg.emailCheckIntervalHours || 6);
        setAppsScriptWebhookUrl(cfg.appsScriptWebhookUrl || '');
        setLastSyncedAt(cfg.lastSyncedAt);
        setLastEmailRunAt(cfg.lastEmailRunAt);
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Failed to load Master Sheet settings.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const busy = loading || saving || syncing;
  const detectedSheetId = extractGoogleSheetIdClient(sheetUrlOrId);

  const handleClose = () => {
    if (saving || syncing) return;
    onClose();
  };

  const handleAddTab = () => {
    const clean = newTabInput.trim().replace(/[\r\n\t]/g, '').slice(0, 60);
    if (!clean) return;
    if (!tabs.includes(clean)) {
      setTabs((prev) => [...prev, clean].slice(0, 20));
    }
    setNewTabInput('');
  };

  const handleRemoveTab = (tab: string) => {
    if (tabs.length <= 1) return;
    setTabs((prev) => prev.filter((t) => t !== tab));
  };

  const handleAddExamSource = () => {
    const cleanKey = newExamKey.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    const cleanLabel = newExamLabel.trim().slice(0, 60) || cleanKey.replace(/_/g, ' ');
    const cleanSheet = newExamSheetUrl.trim();
    const cleanDrive = newExamDriveUrl.trim();
    if (!cleanKey) {
      setErrorMsg('Enter an exam key (e.g. SBI_Clerk, IBPS_PO, UPSC_Prelims).');
      return;
    }
    if (!extractGoogleSheetIdClient(cleanSheet)) {
      setErrorMsg('Enter a valid Google Sheet URL or ID for this exam.');
      return;
    }
    if (cleanDrive && !extractDriveFolderId(cleanDrive)) {
      setErrorMsg('Enter a valid Google Drive folder link (https://drive.google.com/drive/folders/...) or leave blank.');
      return;
    }
    setErrorMsg(null);
    const folderId = cleanDrive ? extractDriveFolderId(cleanDrive) : null;
    const entry: ExamSheetSource = {
      id: `exam_${cleanKey.toLowerCase()}_${Date.now().toString(36).slice(-4)}`,
      examKey: cleanKey,
      label: cleanLabel,
      sheetUrlOrId: cleanSheet,
      driveFolderUrlOrId: folderId ? `https://drive.google.com/drive/folders/${folderId}` : '',
      tabNames: [cleanKey],
    };
    setExamSources((prev) => [...prev, entry].slice(0, 30));
    setNewExamKey('');
    setNewExamLabel('');
    setNewExamSheetUrl('');
    setNewExamDriveUrl('');
    onNotify(`Added ${cleanLabel}. Click Save Settings or Force Sync Now to connect.`, 'success');
  };

  const handleRemoveExamSource = (id: string) => {
    setExamSources((prev) => prev.filter((s) => s.id !== id));
  };

  const handleCopyExamLinks = async (src: ExamSheetSource) => {
    const text = buildGeminiExamLinksPrompt({
      examKey: src.examKey,
      label: src.label,
      sheetUrlOrId: src.sheetUrlOrId,
      driveFolderUrlOrId: src.driveFolderUrlOrId,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedExamId(src.id);
      onNotify(`Copied ${src.label} Sheet & Drive links for Gemini.`, 'success');
      window.setTimeout(() => setCopiedExamId((cur) => (cur === src.id ? null : cur)), 2500);
    } catch {
      onNotify('Clipboard blocked — please copy links manually.', 'error');
    }
  };

  const buildConfigPayload = (overrideExamSources?: ExamSheetSource[]): Partial<MasterSheetConfig> => ({
    sheetUrlOrId: sheetUrlOrId.trim(),
    ...(masterDriveFolderUrlOrId.trim() ? { masterDriveFolderUrlOrId: masterDriveFolderUrlOrId.trim() } : {}),
    tabs,
    examSources: overrideExamSources ?? examSources,
    studentAccessTab: studentAccessTab.trim() || 'Student_Access',
    accessPassesTab: accessPassesTab.trim() || 'Access_Passes',
    autoSyncEnabled,
    autoSyncIntervalSeconds,
    autoEmailEnabled,
    reminderDaysBefore: parseReminderDaysInput(reminderDaysText),
    emailCheckIntervalHours,
    appsScriptWebhookUrl: appsScriptWebhookUrl.trim(),
  });

  const handleRegisterWorkspaceSource = async (input: {
    examKey: string;
    label: string;
    sheetUrlOrId: string;
    driveFolderUrlOrId: string;
    tabNames?: string[];
  }) => {
    const cleanKey = input.examKey.trim().replace(/\s+/g, '_');
    const newSource: ExamSheetSource = {
      id: `exam_${cleanKey.toLowerCase()}_${Date.now().toString(36)}`,
      examKey: cleanKey,
      label: input.label.trim() || cleanKey.replace(/_/g, ' '),
      sheetUrlOrId: input.sheetUrlOrId.trim(),
      driveFolderUrlOrId: input.driveFolderUrlOrId.trim(),
      ...(input.tabNames && input.tabNames.length > 0 ? { tabNames: input.tabNames } : {}),
    };
    const nextSources = [
      ...examSources.filter((s) => s.examKey.toLowerCase() !== cleanKey.toLowerCase()),
      newSource,
    ];
    setExamSources(nextSources);
    try {
      const saved = await saveMasterSheetConfig(buildConfigPayload(nextSources));
      if (Array.isArray(saved.examSources)) {
        setExamSources(saved.examSources);
      }
      setLastSyncedAt(saved.lastSyncedAt);
    } catch (err) {
      onNotify(
        err instanceof Error
          ? `Added locally, but failed saving config: ${err.message}`
          : 'Added locally — click Save Settings to persist.',
        'error'
      );
    }
  };

  const handleSaveSettings = async (): Promise<boolean> => {
    const cleanUrl = sheetUrlOrId.trim();
    if (cleanUrl && !extractGoogleSheetIdClient(cleanUrl)) {
      setErrorMsg('Please enter a valid Google Sheets URL (https://docs.google.com/spreadsheets/d/...) or Sheet ID.');
      return false;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const saved = await saveMasterSheetConfig(buildConfigPayload());
      setLastSyncedAt(saved.lastSyncedAt);
      setLastEmailRunAt(saved.lastEmailRunAt);
      if (Array.isArray(saved.examSources)) setExamSources(saved.examSources);
      saveGoogleSheetConfig({
        sheetUrlOrId: saved.sheetUrlOrId,
        tabs: saved.tabs,
        lastSyncedAt: saved.lastSyncedAt,
      });
      onNotify('Saved Google Sheet & Drive folder settings.', 'success');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save settings.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleForceSync = async () => {
    const cleanUrl = sheetUrlOrId.trim();
    const hasMaster = Boolean(cleanUrl && extractGoogleSheetIdClient(cleanUrl));
    if (!hasMaster && examSources.length === 0) {
      setErrorMsg('Add at least one per-exam Google Sheet (or a Master Sheet URL/ID) before syncing.');
      return;
    }
    setSyncing(true);
    setErrorMsg(null);
    try {
      await saveMasterSheetConfig(buildConfigPayload());
      const res = await triggerSheetAutoSync({
        force: true,
        sheetUrlOrId: hasMaster ? cleanUrl : '',
        tabs,
        examSources,
        studentAccessTab: studentAccessTab.trim() || 'Student_Access',
        accessPassesTab: accessPassesTab.trim() || 'Access_Passes',
      });
      setLastResult(res);
      setLastSyncedAt(res.lastSyncedAt);
      saveGoogleSheetConfig({
        sheetUrlOrId: cleanUrl,
        tabs,
        lastSyncedAt: res.lastSyncedAt,
      });
      onSynced?.(res);
      onNotify(
        `Force sync complete: ${res.savedTests} test(s), ${res.savedRecallSheets} recall sheet(s)${
          res.skippedMalformedRows ? `, ${res.skippedMalformedRows} malformed row(s) skipped safely` : ''
        }.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sheet force sync failed.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      setShowAppsScript(true);
      onNotify('Copied Apps Script (Questions + Student_Access + Access_Passes + Auto Expiry Emails).', 'success');
      window.setTimeout(() => setCopiedScript(false), 3000);
    } catch {
      setShowAppsScript(true);
      onNotify('Select and copy the script text shown below.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/65 backdrop-blur-[2px]">
      <div className="w-full max-w-4xl max-h-[92vh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
              <Sheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base sm:text-lg font-bold tracking-tight">
                Exam Sheets &amp; Drive Settings
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                Each exam has its own separate Google Sheet and Drive folder (never merged).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <SyncStatusBadge />
            <button
              type="button"
              disabled={saving || syncing}
              onClick={handleClose}
              aria-label="Close Google Sheets settings"
              className="w-8 h-8 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
              Loading Sheet &amp; Drive settings...
            </div>
          ) : (
            <>
              {/* 0. Per-Exam Google Sheet & Drive Folder Connector */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Separate Sheet &amp; Drive Folder Per Exam
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Link an existing Google Sheet &amp; Drive folder, or create a brand-new separate pair for any exam.
                    </p>
                  </div>
                </div>

                <WorkspaceDriveLinkerCard
                  driveAccessLevel={driveAccessLevel}
                  examSources={examSources}
                  onRegisterExamSource={handleRegisterWorkspaceSource}
                  onNotify={onNotify}
                />

                {examSources.length > 0 && (
                  <div className="space-y-2">
                    {examSources.map((src) => (
                      <div
                        key={src.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                              {src.label}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500">
                              {src.examKey}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 truncate">
                            Sheet: {src.sheetUrlOrId}
                            {src.driveFolderUrlOrId ? ` · Drive: ${src.driveFolderUrlOrId}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <a
                            href={buildOwnerSheetUrl(src.sheetUrlOrId || sheetUrlOrId)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                          >
                            <Sheet className="w-3 h-3" />
                            Sheet
                          </a>
                          <a
                            href={buildOwnerDriveFolderUrl(
                              src.driveFolderUrlOrId || masterDriveFolderUrlOrId
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:underline whitespace-nowrap"
                          >
                            <FolderOpen className="w-3 h-3" />
                            Drive
                          </a>
                          {canCopyLinks && (
                            <button
                              type="button"
                              onClick={() => void handleCopyExamLinks(src)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
                            >
                              {copiedExamId === src.id ? (
                                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {copiedExamId === src.id ? 'Copied' : 'Copy'}
                            </button>
                          )}
                          {canEditDrive && (
                            <button
                              type="button"
                              onClick={() => handleRemoveExamSource(src.id)}
                              aria-label={`Remove ${src.label}`}
                              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-rose-300 hover:text-rose-600 flex items-center justify-center text-slate-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {canEditDrive && (
                  <div className="pt-1 border-t border-indigo-200/60 dark:border-indigo-900/40">
                    <button
                      type="button"
                      onClick={() => setShowManualAdvanced((v) => !v)}
                      className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                    >
                      {showManualAdvanced ? 'Hide Manual URL / Advanced Options' : 'Show Manual URL Paste & Advanced Options'}
                    </button>
                  </div>
                )}

                {canEditDrive && showManualAdvanced && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      <input
                        type="text"
                        value={newExamKey}
                        onChange={(e) => setNewExamKey(e.target.value)}
                        placeholder="Exam Key (e.g. SBI_Clerk)"
                        className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={newExamLabel}
                        onChange={(e) => setNewExamLabel(e.target.value)}
                        placeholder="Display Label (e.g. SBI Clerk)"
                        className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={newExamSheetUrl}
                        onChange={(e) => setNewExamSheetUrl(e.target.value)}
                        placeholder="Exam Google Sheet URL / ID"
                        className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <input
                        type="text"
                        value={newExamDriveUrl}
                        onChange={(e) => setNewExamDriveUrl(e.target.value)}
                        placeholder="Drive Image Folder URL (optional)"
                        className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Name images <span className="font-mono">testId_Q#.png</span> or <span className="font-mono">passageId.png</span> inside the Drive folder.
                      </p>
                      <button
                        type="button"
                        onClick={handleAddExamSource}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-[10px] bg-[#3B5BDB] hover:bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Register Exam Source
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* 1. Master Sheet Connection */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                      1. Connected Master Google Sheet (Optional / Access &amp; Passes)
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Student_Access and Access_Passes tabs sync from this Master Sheet alongside all registered per-exam Sheets above.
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
                    onClick={() => {
                      void downloadMasterGoogleSheetTemplate().catch((err) => {
                        onNotify(
                          err instanceof Error ? err.message : 'Could not download Excel template.',
                          'error'
                        );
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Master Sheet Template
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyAppsScript()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-[#3B5BDB] hover:bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
                  >
                    {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedScript ? 'Script Copied!' : 'Copy Setup & Email Trigger Script'}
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
                      Creates all Question tabs + Student_Access + Access_Passes + Automated Expiry Emails + Two-Way Write-Back:
                    </p>
                    <ol className="text-[11px] text-slate-300 list-decimal list-inside space-y-0.5">
                      <li>Open <span className="font-mono text-white">script.google.com/home</span> → New project → paste this script</li>
                      <li>Run <span className="font-mono text-white">createScoreVaultMasterSheet</span> to build the Master Sheet</li>
                      <li>Share the Sheet as <span className="text-white font-semibold">Anyone with the link (Viewer)</span></li>
                      <li>For free automated expiry emails: add a daily trigger on <span className="font-mono text-white">sendExpiryReminderEmails</span></li>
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
                    Master Google Sheet URL or Sheet ID
                  </label>
                  <input
                    type="text"
                    value={sheetUrlOrId}
                    onChange={(e) => setSheetUrlOrId(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/1AbC.../edit  or  Sheet ID"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {detectedSheetId ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        Connected Sheet ID: {detectedSheetId.slice(0, 18)}…
                      </span>
                    ) : (
                      'Required sharing: Anyone with the link (Viewer) or File → Share → Publish to web.'
                    )}
                  </p>
                </div>
              </div>

              {/* 2. Tabs & Fast Auto-Sync (shown when manual/advanced expanded or master configured) */}
              {showManualAdvanced && (
              <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                    2. Sheet Tabs to Sync
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {tabs.map((tab) => (
                      <span
                        key={tab}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-bold text-emerald-800 dark:text-emerald-200"
                      >
                        {tab}
                        {tabs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveTab(tab)}
                            aria-label={`Remove ${tab}`}
                            className="text-emerald-600 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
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
                      placeholder="Add question tab (e.g. RRB_PO)"
                      className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 flex-1 min-w-0"
                    />
                    <button
                      type="button"
                      onClick={handleAddTab}
                      className="h-9 inline-flex items-center gap-1 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="space-y-1">
                      <span className="block text-[10px] font-bold text-slate-500 uppercase">
                        Student Access Tab
                      </span>
                      <input
                        type="text"
                        value={studentAccessTab}
                        onChange={(e) => setStudentAccessTab(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[10px] font-bold text-slate-500 uppercase">
                        Access Passes Tab
                      </span>
                      <input
                        type="text"
                        value={accessPassesTab}
                        onChange={(e) => setAccessPassesTab(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-slate-100"
                      />
                    </label>
                  </div>
                </div>

                {/* 3. Fast Auto-Sync & Automated Expiry Email Frequency */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                    3. Fast Auto-Sync &amp; Diff Checking
                  </p>
                  <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <span>Enable fast background auto-sync</span>
                    <input
                      type="checkbox"
                      checked={autoSyncEnabled}
                      onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase">
                      Auto-Sync Poll Interval
                    </span>
                    <select
                      value={autoSyncIntervalSeconds}
                      onChange={(e) => setAutoSyncIntervalSeconds(Number(e.target.value))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-slate-100"
                    >
                      {SYNC_INTERVAL_OPTIONS.map((sec) => (
                        <option key={sec} value={sec}>
                          Every {sec} seconds (ETag/hash diffing skips unchanged tabs)
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-blue-500" />
                      4. Expiry Reminder Email Frequency
                    </p>
                    <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <span>Enable automated expiry reminders</span>
                      <input
                        type="checkbox"
                        checked={autoEmailEnabled}
                        onChange={(e) => setAutoEmailEnabled(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="block text-[10px] font-bold text-slate-500 uppercase">
                          Days Before Expiry
                        </span>
                        <input
                          type="text"
                          value={reminderDaysText}
                          onChange={(e) => setReminderDaysText(e.target.value)}
                          placeholder="7, 1, 0"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-900 dark:text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[10px] font-bold text-slate-500 uppercase">
                          Check Frequency
                        </span>
                        <select
                          value={emailCheckIntervalHours}
                          onChange={(e) => setEmailCheckIntervalHours(Number(e.target.value))}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-slate-100"
                        >
                          {EMAIL_INTERVAL_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {lastEmailRunAt && (
                      <p className="text-[10px] text-slate-500">
                        Last reminder check: {new Date(lastEmailRunAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Optional Apps Script Write-back Webhook */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Optional: Google Apps Script Web App URL (for live usedCount &amp; reminderSent write-back)
                </label>
                <input
                  type="url"
                  value={appsScriptWebhookUrl}
                  onChange={(e) => setAppsScriptWebhookUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Only HTTPS <span className="font-mono">script.google.com</span> endpoints are accepted. Leave blank if using only the scheduled Sheet trigger.
                </p>
              </div>
              </>
              )}

              {/* Error Banner */}
              {errorMsg && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <p>{errorMsg}</p>
                </div>
              )}

              {/* Live Diff Sync Summary */}
              {lastResult && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 space-y-2 text-xs text-emerald-900 dark:text-emerald-100">
                  <p className="font-extrabold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    {lastResult.changed
                      ? 'Sync completed — website tree, buttons & access lists updated'
                      : 'Already up to date — no tabs changed'}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="rounded-lg bg-white/80 dark:bg-slate-900/60 px-3 py-2 border border-emerald-200/70 dark:border-emerald-900">
                      <p className="text-slate-500">Buttons Generated</p>
                      <p className="font-black text-sm">{lastResult.generatedButtonsCount}</p>
                    </div>
                    <div className="rounded-lg bg-white/80 dark:bg-slate-900/60 px-3 py-2 border border-emerald-200/70 dark:border-emerald-900">
                      <p className="text-slate-500">Tests Synced / Removed</p>
                      <p className="font-black text-sm">
                        {lastResult.savedTests} / {lastResult.removedTests}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white/80 dark:bg-slate-900/60 px-3 py-2 border border-emerald-200/70 dark:border-emerald-900">
                      <p className="text-slate-500">Recall Synced / Removed</p>
                      <p className="font-black text-sm">
                        {lastResult.savedRecallSheets} / {lastResult.removedRecallSheets}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white/80 dark:bg-slate-900/60 px-3 py-2 border border-emerald-200/70 dark:border-emerald-900">
                      <p className="text-slate-500">Access Rows / Codes</p>
                      <p className="font-black text-sm">
                        {lastResult.studentAccessCount} / {lastResult.accessPassesCount}
                      </p>
                    </div>
                  </div>
                  {(lastResult.updatedTabs.length > 0 || lastResult.skippedTabs.length > 0) && (
                    <p className="text-[11px] text-emerald-800 dark:text-emerald-300">
                      Updated: {lastResult.updatedTabs.join(', ') || 'None'} · Skipped (unchanged):{' '}
                      {lastResult.skippedTabs.join(', ') || 'None'}
                    </p>
                  )}
                  {((lastResult.skippedMalformedRows ?? 0) > 0 ||
                    (lastResult.schemaWarnings && lastResult.schemaWarnings.length > 0)) && (
                    <div className="mt-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                      <p className="font-bold">
                        Schema Check: skipped {lastResult.skippedMalformedRows ?? 0} malformed row(s) safely so live tests never break.
                      </p>
                      {lastResult.schemaWarnings && lastResult.schemaWarnings.length > 0 && (
                        <ul className="list-disc list-inside space-y-0.5">
                          {lastResult.schemaWarnings.slice(0, 5).map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Student attempts and existing Firestore collection rules are never wiped during sync.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
            {canEditDrive && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveSettings()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#0F172A] dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Save Settings
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleForceSync()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-[10px] bg-[#3B5BDB] hover:bg-[#2563EB] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {syncing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Force Sync Now
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
