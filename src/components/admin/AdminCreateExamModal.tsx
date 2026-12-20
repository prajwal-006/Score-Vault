import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  Layers,
  Loader2,
  Sheet,
  X,
} from 'lucide-react';
import {
  saveMasterSheetConfig,
  type ExamSheetSource,
  type MasterSheetConfig,
} from '../../lib/sheetAccessService';
import {
  saveUpscBoardNode,
  saveUpscExamNode,
  UPSC_BOARD_ID,
} from '../../lib/upscTreeService';
import {
  connectGoogleWorkspace,
  createExamSheetAndDriveBundle,
  ensureMasterWorkspaceBundle,
  linkExamToMasterWorkspace,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
  sanitizeTabName,
  subscribeWorkspaceSession,
} from '../../lib/workspaceDriveService';
import type { UpscTreeNode } from '../../types/platform';

interface AdminCreateExamModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingExams: UpscTreeNode[];
  config: MasterSheetConfig | null;
  /** Optional pre-selected exam when adding a dedicated Sheet/Drive or sub-exam */
  preselectedMode?: 'create' | 'link_existing';
  targetExam?: UpscTreeNode | null;
  defaultParentId?: string;
  defaultStorageMode?: 'master_tab' | 'dedicated_sheet';
  onCompleted: (updatedConfig: MasterSheetConfig) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

function toExamKey(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

function toShortCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 12);
}

function GoogleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45c-.28 1.5-1.12 2.77-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.11C3.25 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.18 7.18 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.28A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0 7.31 0 3.25 2.7 1.28 6.61l4 3.11c.95-2.85 3.6-4.97 6.72-4.97z"
      />
    </svg>
  );
}

export function AdminCreateExamModal({
  isOpen,
  onClose,
  existingExams,
  config,
  preselectedMode = 'create',
  targetExam = null,
  defaultParentId = UPSC_BOARD_ID,
  defaultStorageMode = 'master_tab',
  onCompleted,
  onNotify,
}: AdminCreateExamModalProps) {
  const [wsConnected, setWsConnected] = useState(false);
  const [wsEmail, setWsEmail] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [kind, setKind] = useState<'exam' | 'sub_exam'>('exam');
  const [parentId, setParentId] = useState(UPSC_BOARD_ID);
  const [title, setTitle] = useState('');
  const [customKey, setCustomKey] = useState('');
  const [posMarks, setPosMarks] = useState('1');
  const [negMarks, setNegMarks] = useState('0.25');
  const [storageMode, setStorageMode] = useState<'master_tab' | 'dedicated_sheet'>(defaultStorageMode);
  const [makePublicReadable, setMakePublicReadable] = useState(true);
  const [autoLinkNow, setAutoLinkNow] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneLinks, setDoneLinks] = useState<{
    label: string;
    sheetUrl: string;
    folderUrl: string;
    tabName: string;
    storageMode: 'master_tab' | 'dedicated_sheet';
  } | null>(null);

  useEffect(() => {
    return subscribeWorkspaceSession((s) => {
      setWsConnected(s.connected);
      setWsEmail(s.email);
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setDoneLinks(null);
    setStorageMode(defaultStorageMode);
    setMakePublicReadable(true);
    setAutoLinkNow(true);
    if (preselectedMode === 'link_existing' && targetExam) {
      setKind(targetExam.nodeType === 'sub_exam' ? 'sub_exam' : 'exam');
      setParentId(targetExam.parentId || UPSC_BOARD_ID);
      setTitle(targetExam.title);
      setCustomKey(toExamKey(targetExam.shortCode || targetExam.title));
    } else {
      const isSub = defaultParentId && defaultParentId !== UPSC_BOARD_ID;
      setKind(isSub ? 'sub_exam' : 'exam');
      setParentId(isSub ? defaultParentId : UPSC_BOARD_ID);
      setTitle('');
      setCustomKey('');
      setPosMarks('1');
      setNegMarks('0.25');
    }
  }, [isOpen, preselectedMode, targetExam, defaultParentId, defaultStorageMode]);

  const parentOptions = useMemo(
    () =>
      existingExams
        .filter((n) => n.nodeType === 'exam')
        .sort((a, b) => a.title.localeCompare(b.title)),
    [existingExams]
  );

  const derivedExamKey = useMemo(
    () => toExamKey(customKey || title),
    [customKey, title]
  );
  const previewTabName = useMemo(
    () => sanitizeTabName(derivedExamKey || 'Exam_Name'),
    [derivedExamKey]
  );

  if (!isOpen) return null;

  const isLinkingExisting = preselectedMode === 'link_existing' && Boolean(targetExam);
  const hasMasterSheet = Boolean(config?.sheetUrlOrId?.trim());
  const hasMasterFolder = Boolean(config?.masterDriveFolderUrlOrId?.trim());

  const handleConnectGoogle = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const s = await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
      onNotify(`Connected Google Drive & Sheets (${s.email}).`, 'success');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled. Please allow pop-ups and try again.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = (isLinkingExisting && targetExam ? targetExam.title : title).trim();
    if (cleanTitle.length < 2) {
      setErrorMsg('Enter an exam name (at least 2 characters).');
      return;
    }
    const cleanKey = toExamKey(customKey || cleanTitle);
    if (!cleanKey) {
      setErrorMsg('Enter a valid short key (letters, numbers, underscore).');
      return;
    }
    if (kind === 'sub_exam' && !isLinkingExisting && parentId === UPSC_BOARD_ID) {
      setErrorMsg('Choose a parent exam for this sub-exam.');
      return;
    }
    if ((isLinkingExisting || autoLinkNow) && !wsConnected) {
      setErrorMsg('Click "Sign in with Google" first to automatically link Google Sheet & Drive.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      let nodeId = targetExam?.id || '';
      if (!isLinkingExisting) {
        await saveUpscBoardNode();
        nodeId = await saveUpscExamNode({
          parentId: kind === 'sub_exam' ? parentId : UPSC_BOARD_ID,
          nodeType: kind,
          title: cleanTitle,
          shortCode: toShortCode(customKey || cleanTitle) || 'EXAM',
          description:
            kind === 'sub_exam'
              ? `Sub-exam under ${parentOptions.find((p) => p.id === parentId)?.title || 'Exam'}`
              : `${cleanTitle} mock tests and study resources.`,
          positiveMarks: Number(posMarks) || 1,
          negativeMarks: Math.max(0, Number(negMarks) || 0),
          isPublished: true,
        });
      }

      if (!isLinkingExisting && !autoLinkNow) {
        onNotify(`Created "${cleanTitle}". You can link Google Sheet & Drive anytime with one click.`, 'success');
        if (config) onCompleted(config);
        onClose();
        return;
      }

      // Ensure shared Master Sheet + Drive Root Folder exist (reused automatically for every exam)
      const master = await ensureMasterWorkspaceBundle({
        existingSheetUrlOrId: config?.sheetUrlOrId,
        existingFolderUrlOrId: config?.masterDriveFolderUrlOrId,
        makePublicReadable,
      });

      const linked =
        storageMode === 'dedicated_sheet'
          ? {
              ...(await createExamSheetAndDriveBundle({
                examKey: cleanKey,
                label: cleanTitle,
                makePublicReadable,
                parentFolderId: master.folderId,
              })),
              storageMode: 'dedicated_sheet' as const,
            }
          : await linkExamToMasterWorkspace({
              masterSheetId: master.sheetId,
              masterFolderId: master.folderId,
              examKey: cleanKey,
              label: cleanTitle,
              makePublicReadable,
            });

      const existingSources = Array.isArray(config?.examSources) ? config.examSources : [];
      const nextSource: ExamSheetSource = {
        id: `exam_${cleanKey.toLowerCase()}`,
        examKey: linked.examKey,
        label: linked.label,
        sheetUrlOrId: linked.sheetUrl,
        driveFolderUrlOrId: linked.folderUrl,
        tabNames: [linked.tabName],
        storageMode: linked.storageMode,
        ...(nodeId ? { examNodeId: nodeId } : {}),
      };
      const nextSources = [
        ...existingSources.filter(
          (s) =>
            s.examKey.toLowerCase() !== linked.examKey.toLowerCase() &&
            (!nodeId || s.examNodeId !== nodeId)
        ),
        nextSource,
      ];

      const existingTabs = Array.isArray(config?.tabs) ? config.tabs : [];
      const nextTabs =
        linked.storageMode === 'master_tab' && !existingTabs.includes(linked.tabName)
          ? [...existingTabs, linked.tabName].slice(0, 30)
          : existingTabs;

      const savedCfg = await saveMasterSheetConfig({
        sheetUrlOrId: master.sheetUrl,
        masterDriveFolderUrlOrId: master.folderUrl,
        tabs: nextTabs.length > 0 ? nextTabs : [linked.tabName],
        examSources: nextSources,
      });

      setDoneLinks({
        label: cleanTitle,
        sheetUrl: linked.sheetUrl,
        folderUrl: linked.folderUrl,
        tabName: linked.tabName,
        storageMode: linked.storageMode,
      });
      onCompleted(savedCfg);
      onNotify(
        linked.storageMode === 'dedicated_sheet'
          ? `Linked "${cleanTitle}" with its own dedicated Google Sheet & Drive folder.`
          : `Auto-linked "${cleanTitle}" to tab "${linked.tabName}" in Master Sheet + Drive subfolder.`,
        'success'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not create and link exam workspace.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/65 backdrop-blur-[2px]">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="font-display text-base font-extrabold tracking-tight flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#FACC15]" />
              {isLinkingExisting
                ? `Link Sheet & Drive: ${targetExam?.title}`
                : 'Create Exam / Sub-Exam'}
            </h3>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Auto-links to your shared Master Google Sheet &amp; Drive folder — no duplicate files.
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {doneLinks ? (
          <div className="p-5 space-y-4">
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 space-y-2">
              <p className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                {doneLinks.label} is ready &amp; auto-linked!
              </p>
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                {doneLinks.storageMode === 'dedicated_sheet'
                  ? `Created a dedicated Google Sheet (tab "${doneLinks.tabName}") and Drive image folder.`
                  : `Added tab "${doneLinks.tabName}" inside your Master Google Sheet and subfolder in Master Drive.`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={doneLinks.sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
              >
                <Sheet className="w-4 h-4" />
                Open Sheet Tab
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href={doneLinks.folderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-extrabold"
              >
                <FolderOpen className="w-4 h-4 text-[#FACC15]" />
                Open Drive Folder
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4 overflow-y-auto">
            {/* Google Workspace Connection Status */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-3 flex flex-wrap items-center justify-between gap-3">
              {wsConnected ? (
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Connected to owner Drive &amp; Sheets
                  </p>
                  <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 truncate">
                    {wsEmail || REQUIRED_WORKSPACE_OWNER_EMAIL}
                  </p>
                </div>
              ) : (
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Connect {REQUIRED_WORKSPACE_OWNER_EMAIL}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    All Drive folders &amp; Sheets are created strictly in {REQUIRED_WORKSPACE_OWNER_EMAIL}.
                  </p>
                </div>
              )}
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleConnectGoogle()}
                className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg bg-white hover:bg-slate-50 border border-[#747775] text-[#1F1F1F] text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
              >
                {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GoogleMark />}
                {wsConnected ? 'Reconnect' : `Sign in as ${REQUIRED_WORKSPACE_OWNER_EMAIL.split('@')[0]}`}
              </button>
            </div>

            {!isLinkingExisting && (
              <>
                {/* Type Selector */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setKind('exam');
                      setParentId(UPSC_BOARD_ID);
                    }}
                    className={`h-9 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      kind === 'exam'
                        ? 'bg-[#0F172A] border-[#0F172A] text-[#FACC15]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Top-Level Exam
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setKind('sub_exam');
                      if (parentId === UPSC_BOARD_ID && parentOptions[0]) {
                        setParentId(parentOptions[0].id);
                      }
                    }}
                    className={`h-9 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      kind === 'sub_exam'
                        ? 'bg-[#0F172A] border-[#0F172A] text-[#FACC15]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Sub-Exam (Nested)
                  </button>
                </div>

                {kind === 'sub_exam' && (
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Parent Exam
                    </span>
                    <select
                      value={parentId}
                      onChange={(e) => setParentId(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                    >
                      {parentOptions.length === 0 ? (
                        <option value={UPSC_BOARD_ID}>Create a top-level exam first</option>
                      ) : (
                        parentOptions.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {ex.title}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Exam Name *
                    </span>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. SBI Clerk Prelims"
                      className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Sheet Tab / Key
                    </span>
                    <input
                      type="text"
                      value={customKey}
                      onChange={(e) => setCustomKey(e.target.value)}
                      placeholder={derivedExamKey || 'SBI_Clerk_Prelims'}
                      className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Correct Marks
                    </span>
                    <input
                      type="number"
                      step="0.25"
                      min="0.25"
                      max="20"
                      value={posMarks}
                      onChange={(e) => setPosMarks(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Negative Marks
                    </span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="10"
                      value={negMarks}
                      onChange={(e) => setNegMarks(e.target.value)}
                      className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                    />
                  </label>
                </div>
              </>
            )}

            {/* Auto-link mode choice */}
            <div className="space-y-2">
              {!isLinkingExisting && (
                <label className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoLinkNow}
                    onChange={(e) => setAutoLinkNow(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Automatically link Google Sheet &amp; Drive now
                </label>
              )}

              {(isLinkingExisting || autoLinkNow) && (
                <div className="space-y-2">
                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                      storageMode === 'master_tab'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="storageMode"
                      checked={storageMode === 'master_tab'}
                      onChange={() => setStorageMode('master_tab')}
                      className="mt-0.5 text-emerald-600"
                    />
                    <div className="space-y-0.5 text-xs">
                      <p className="font-extrabold text-slate-900 dark:text-white">
                        Shared Master Sheet &amp; Drive (Recommended)
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Adds tab <span className="font-mono font-bold">{previewTabName}</span> to{' '}
                        {hasMasterSheet ? 'your existing Master Sheet' : 'one Master Sheet (created once)'} and subfolder{' '}
                        <span className="font-mono font-bold">{previewTabName}_Images</span> inside{' '}
                        {hasMasterFolder ? 'your Master Drive folder' : 'ScoreVault_Exams'}.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                      storageMode === 'dedicated_sheet'
                        ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="storageMode"
                      checked={storageMode === 'dedicated_sheet'}
                      onChange={() => setStorageMode('dedicated_sheet')}
                      className="mt-0.5 text-amber-500"
                    />
                    <div className="space-y-0.5 text-xs">
                      <p className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <FolderPlus className="w-3.5 h-3.5 text-amber-600" />
                        Dedicated Separate Sheet &amp; Drive Folder
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        Creates a standalone spreadsheet <span className="font-mono">SCORE_VAULT_{previewTabName}</span> and dedicated Drive folder for just this exam/sub-exam.
                      </p>
                    </div>
                  </label>

                  <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={makePublicReadable}
                      onChange={(e) => setMakePublicReadable(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    Allow &ldquo;Anyone with link can view&rdquo; (needed for fast server auto-sync &amp; charts)
                  </label>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <p>{errorMsg}</p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="h-9 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || ((isLinkingExisting || autoLinkNow) && !wsConnected)}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isLinkingExisting
                  ? storageMode === 'dedicated_sheet'
                    ? 'Confirm & Create Dedicated'
                    : 'Confirm & Link to Master'
                  : autoLinkNow
                  ? 'Confirm & Create + Link'
                  : 'Create Exam'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
