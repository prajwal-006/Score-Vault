import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  generateExamBlueprint,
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
  getWorkspaceAccessToken,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
} from '../../lib/workspaceDriveService';
import type { UpscTreeNode } from '../../types/platform';

interface AdminCreateExamModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingExams: UpscTreeNode[];
  config: MasterSheetConfig | null;
  preselectedMode?: 'create' | 'link_existing';
  targetExam?: UpscTreeNode | null;
  defaultParentId?: string;
  defaultStorageMode?: 'master_tab' | 'dedicated_sheet';
  onCompleted: (updatedConfig: MasterSheetConfig) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

function toExamKey(raw: string): string {
  return (
    raw
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'EXAM'
  );
}

export function AdminCreateExamModal({
  isOpen,
  onClose,
  config,
  preselectedMode = 'create',
  targetExam = null,
  defaultParentId = UPSC_BOARD_ID,
  onCompleted,
  onNotify,
}: AdminCreateExamModalProps) {
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [done, setDone] = useState<{
    label: string;
    sheetUrl: string;
    docUrl?: string;
    folderUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setDone(null);
    setNote('');
    setStatusText('');
    setTitle(preselectedMode === 'link_existing' && targetExam ? targetExam.title : '');
  }, [isOpen, preselectedMode, targetExam]);

  if (!isOpen) return null;

  const isLinkingExisting = preselectedMode === 'link_existing' && Boolean(targetExam);
  const isSubExam = !isLinkingExisting && Boolean(defaultParentId && defaultParentId !== UPSC_BOARD_ID);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = (isLinkingExisting && targetExam ? targetExam.title : title).trim();
    if (cleanTitle.length < 2) {
      setErrorMsg('Please enter an exam name (for example: SQL or SBI Clerk).');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (!getWorkspaceAccessToken()) {
        setStatusText('Connecting Google...');
        await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
      }

      setStatusText('Preparing flow & rules...');
      const blueprint = await generateExamBlueprint({
        examName: cleanTitle,
        note: note.trim() || undefined,
        questionCount: 8,
      });

      let nodeId = targetExam?.id || '';
      if (!isLinkingExisting) {
        await saveUpscBoardNode();
        nodeId = await saveUpscExamNode({
          parentId: isSubExam ? defaultParentId : UPSC_BOARD_ID,
          nodeType: isSubExam ? 'sub_exam' : 'exam',
          title: cleanTitle,
          shortCode: blueprint.shortCode,
          description: blueprint.description,
          positiveMarks: blueprint.positiveMarks,
          negativeMarks: blueprint.negativeMarks,
          isPublished: true,
        });
      }

      setStatusText('Creating Drive, Sheet & Doc...');
      const examKey = toExamKey(cleanTitle);
      const bundle = await createExamSheetAndDriveBundle({
        examKey,
        label: cleanTitle,
        makePublicReadable: true,
        blueprint,
      });

      const existingSources = Array.isArray(config?.examSources) ? config.examSources : [];
      const nextSource: ExamSheetSource = {
        id: `exam_${examKey.toLowerCase()}`,
        examKey: bundle.examKey,
        label: bundle.label,
        sheetUrlOrId: bundle.sheetUrl,
        driveFolderUrlOrId: bundle.folderUrl,
        ...(bundle.docUrl ? { docUrlOrId: bundle.docUrl } : {}),
        tabNames: [bundle.tabName],
        storageMode: 'dedicated_sheet',
        ...(nodeId ? { examNodeId: nodeId } : {}),
      };

      const savedCfg = await saveMasterSheetConfig({
        examSources: [
          ...existingSources.filter(
            (s) =>
              s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() &&
              (!nodeId || s.examNodeId !== nodeId)
          ),
          nextSource,
        ],
      });

      setDone({
        label: cleanTitle,
        sheetUrl: bundle.sheetUrl,
        docUrl: bundle.docUrl,
        folderUrl: bundle.folderUrl,
      });
      onCompleted(savedCfg);
      onNotify(`${cleanTitle} is ready in Google Drive, Sheets & Docs!`, 'success');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not create exam files in Google.'
      );
    } finally {
      setSubmitting(false);
      setStatusText('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white truncate">
            {isLinkingExisting ? `Create Files for ${targetExam?.title}` : isSubExam ? 'New Sub-Exam' : 'New Exam'}
          </h3>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {done ? (
          <div className="p-5 space-y-4">
            <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              {done.label} is ready inside Score Vault - Exams
            </p>
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <a
                href={done.sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {done.label} - Questions
                <ExternalLink className="w-3 h-3 opacity-80" />
              </a>
              {done.docUrl && (
                <a
                  href={done.docUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Rules Doc
                </a>
              )}
              <a
                href={done.folderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                Folder
              </a>
            </div>
            <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
            {!isLinkingExisting && (
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Exam Name
                </span>
                <input
                  type="text"
                  required
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. SQL, SBI Clerk, Python"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Short Note <span className="font-normal text-slate-400">(optional)</span>
              </span>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Beginner level, 45 mins"
                className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </label>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Automatically creates a neat Drive folder, Questions Sheet, Rules &amp; Guide Doc, and Images folder inside {REQUIRED_WORKSPACE_OWNER_EMAIL}.
            </p>

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <p>{errorMsg}</p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="h-9 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {submitting ? statusText || 'Creating...' : 'Create Automatically'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
