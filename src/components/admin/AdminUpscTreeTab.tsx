import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  buildExactDocUrl,
  buildExactFolderUrl,
  buildExactSheetUrl,
} from '../../lib/googleProductLinks';
import { DEFAULT_HUB_BUTTONS } from '../../lib/hubButtonsService';
import {
  fetchMasterSheetConfig,
  generateExamBlueprint,
  generateExamQuestions,
  readCachedMasterSheetConfig,
  saveMasterSheetConfig,
  triggerSheetAutoSync,
  type ExamSheetSource,
  type MasterSheetConfig,
} from '../../lib/sheetAccessService';
import { resolveTestDisplayState } from '../../lib/testDisplayState';
import {
  saveUpscBoardNode,
  saveUpscExamNode,
  UPSC_BOARD_ID,
} from '../../lib/upscTreeService';
import {
  appendQuestionsToExamSheet,
  connectGoogleWorkspace,
  createExamSheetAndDriveBundle,
  getWorkspaceAccessToken,
  REQUIRED_WORKSPACE_OWNER_EMAIL,
} from '../../lib/workspaceDriveService';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  HubButtonConfig,
  UpscTreeNode,
} from '../../types/platform';
import { AdminCreateExamModal } from './AdminCreateExamModal';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';
import { VisualDataTree, type VisualTreeNode } from './VisualDataTree';
import { DoubleConfirmModal, useDoubleConfirm } from './DoubleConfirmModal';

interface AdminUpscTreeTabProps {
  nodes: UpscTreeNode[];
  recallNodes?: ActiveRecallTreeNode[];
  recallGames?: ActiveRecallGame[];
  hubButtons?: HubButtonConfig[];
  seeding: boolean;
  onSeedUpscTree: () => void;
  onDeleteExam?: (exam: UpscTreeNode) => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const GEMINI_WEB_URL = 'https://gemini.google.com/app';

function toExamKey(raw: string): string {
  return (
    raw
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'EXAM'
  );
}

function normalizeHref(raw: string, kind: 'sheet' | 'drive' | 'doc'): string {
  const t = raw.trim();
  if (!t) return '';
  if (kind === 'sheet') return buildExactSheetUrl(t) || t;
  if (kind === 'doc') return buildExactDocUrl(t) || t;
  return buildExactFolderUrl(t) || t;
}

export function AdminUpscTreeTab({
  nodes,
  recallNodes = [],
  recallGames = [],
  hubButtons = [],
  onDeleteExam,
  onNotify,
}: AdminUpscTreeTabProps) {
  const [config, setConfig] = useState<MasterSheetConfig | null>(() =>
    readCachedMasterSheetConfig()
  );
  const [configLoaded, setConfigLoaded] = useState(false);
  const [sheetsSyncOpen, setSheetsSyncOpen] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingExamId, setSyncingExamId] = useState<string | null>(null);
  const [aiExamId, setAiExamId] = useState<string | null>(null);
  const [settingUpExamId, setSettingUpExamId] = useState<string | null>(null);
  const [deletingExamId, setDeletingExamId] = useState<string | null>(null);
  const { doubleConfirmRequest, requestDoubleConfirm, closeDoubleConfirm } = useDoubleConfirm();
  const [searchQuery, setSearchQuery] = useState('');
  const [showTree, setShowTree] = useState(false);

  // Ultra-simple 1-line Create Exam bar
  const [quickExamName, setQuickExamName] = useState('');
  const [quickNote, setQuickNote] = useState('');
  const [quickCreating, setQuickCreating] = useState(false);
  const [quickStatus, setQuickStatus] = useState<string>('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [lastCreated, setLastCreated] = useState<{
    label: string;
    folderUrl: string;
    geminiPrompt: string;
    starterCount: number;
    generatedBy: 'gemini' | 'smart_template';
  } | null>(null);

  // Fallback modal for adding a sub-exam or linking an existing exam
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [modalMode] = useState<'create' | 'link_existing'>('create');
  const [targetExam] = useState<UpscTreeNode | null>(null);
  const [defaultParentId] = useState<string>(UPSC_BOARD_ID);

  const refreshConfig = useCallback(async () => {
    try {
      const cfg = await fetchMasterSheetConfig();
      setConfig(cfg);
      setConfigLoaded(true);
    } catch {
      // Keep cached permanent exam links intact while retrying initial auth race
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    let retryTimer: number | null = null;
    const load = async () => {
      try {
        const cfg = await fetchMasterSheetConfig();
        if (cancelled) return;
        setConfig(cfg);
        setConfigLoaded(true);
      } catch {
        if (cancelled) return;
        attempt += 1;
        if (attempt <= 4) {
          retryTimer = window.setTimeout(() => void load(), attempt * 1200);
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, []);

  const findSourceForExam = useCallback(
    (exam: UpscTreeNode): ExamSheetSource | undefined => {
      const sources = config?.examSources || [];
      const keySlug = (exam.shortCode || exam.title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_');
      const titleSlug = exam.title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      return sources.find(
        (s) =>
          (s.examNodeId && s.examNodeId === exam.id) ||
          s.examKey.toLowerCase() === keySlug ||
          s.examKey.toLowerCase() === titleSlug ||
          s.label.toLowerCase() === exam.title.toLowerCase()
      );
    },
    [config?.examSources]
  );

  // One-click automatic exam creation: Exam name -> Blueprint (Gemini) -> Drive Folder + Sheet + Rules Doc
  const handleQuickCreateExam = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const cleanName = quickExamName.trim();
      if (cleanName.length < 2) {
        onNotify('Enter an exam name (for example: SQL or SBI Clerk).', 'error');
        return;
      }
      setQuickCreating(true);
      setLastCreated(null);
      setCopiedPrompt(false);
      try {
        if (!getWorkspaceAccessToken()) {
          setQuickStatus('Connecting Google...');
          await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
        }

        setQuickStatus('Preparing flow, rules & questions...');
        const blueprint = await generateExamBlueprint({
          examName: cleanName,
          note: quickNote.trim() || undefined,
          questionCount: 8,
        });

        setQuickStatus('Creating Drive folder & Sheet...');
        await saveUpscBoardNode();
        const nodeId = await saveUpscExamNode({
          parentId: UPSC_BOARD_ID,
          nodeType: 'exam',
          title: cleanName,
          shortCode: blueprint.shortCode,
          description: blueprint.description,
          positiveMarks: blueprint.positiveMarks,
          negativeMarks: blueprint.negativeMarks,
          isPublished: true,
        });

        const examKey = toExamKey(cleanName);
        const bundle = await createExamSheetAndDriveBundle({
          examKey,
          label: cleanName,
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
          ...(bundle.imagesFolderUrl ? { imagesFolderUrlOrId: bundle.imagesFolderUrl } : {}),
          tabNames: [],
          storageMode: 'dedicated_sheet',
          examNodeId: nodeId,
        };
        const savedCfg = await saveMasterSheetConfig({
          examSources: [
            ...existingSources.filter(
              (s) => s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() && s.examNodeId !== nodeId
            ),
            nextSource,
          ],
        });
        setConfig(savedCfg);
        setQuickExamName('');
        setQuickNote('');
        setLastCreated({
          label: cleanName,
          folderUrl: normalizeHref(bundle.folderUrl, 'drive'),
          geminiPrompt: blueprint.geminiPrompt,
          starterCount: blueprint.questions.length,
          generatedBy: blueprint.generatedBy,
        });
        onNotify(`${cleanName} is ready in Google Drive!`, 'success');
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : 'Could not create exam in Google.',
          'error'
        );
      } finally {
        setQuickCreating(false);
        setQuickStatus('');
      }
    },
    [quickExamName, quickNote, config?.examSources, onNotify]
  );

  // One-click setup for any existing unlinked exam (no modal!)
  const handleAutoSetupExisting = useCallback(
    async (exam: UpscTreeNode) => {
      setSettingUpExamId(exam.id);
      try {
        if (!getWorkspaceAccessToken()) {
          await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
        }
        const blueprint = await generateExamBlueprint({
          examName: exam.title,
          questionCount: 6,
        });
        const examKey = toExamKey(exam.title);
        const existingSources = Array.isArray(config?.examSources) ? config.examSources : [];
        const prevSrc = existingSources.find(
          (s) =>
            (s.examNodeId && s.examNodeId === exam.id) ||
            s.examKey.toLowerCase() === examKey.toLowerCase() ||
            s.label.trim().toLowerCase() === exam.title.trim().toLowerCase()
        );
        const bundle = await createExamSheetAndDriveBundle({
          examKey,
          label: exam.title,
          makePublicReadable: true,
          ...(prevSrc?.driveFolderUrlOrId ? { existingFolderUrlOrId: prevSrc.driveFolderUrlOrId } : {}),
          ...(prevSrc?.imagesFolderUrlOrId ? { existingImagesFolderUrlOrId: prevSrc.imagesFolderUrlOrId } : {}),
          ...(prevSrc?.sheetUrlOrId ? { existingSheetUrlOrId: prevSrc.sheetUrlOrId } : {}),
          blueprint,
        });
        const savedSheet = prevSrc?.sheetUrlOrId?.trim() || bundle.sheetUrl;
        const savedFolder = prevSrc?.driveFolderUrlOrId?.trim() || bundle.folderUrl;
        const savedImagesFolder = prevSrc?.imagesFolderUrlOrId?.trim() || bundle.imagesFolderUrl;
        const savedCfg = await saveMasterSheetConfig({
          examSources: [
            ...existingSources.filter(
              (s) => s.examKey.toLowerCase() !== bundle.examKey.toLowerCase() && s.examNodeId !== exam.id
            ),
            {
              id: prevSrc?.id || `exam_${examKey.toLowerCase()}`,
              examKey: prevSrc?.examKey || bundle.examKey,
              label: prevSrc?.label || bundle.label,
              sheetUrlOrId: savedSheet,
              driveFolderUrlOrId: savedFolder,
              ...(savedImagesFolder ? { imagesFolderUrlOrId: savedImagesFolder } : {}),
              tabNames: prevSrc?.tabNames?.length ? prevSrc.tabNames : [],
              storageMode: 'dedicated_sheet',
              examNodeId: exam.id,
            },
          ],
        });
        setConfig(savedCfg);
        setLastCreated({
          label: exam.title,
          folderUrl: normalizeHref(savedFolder, 'drive'),
          geminiPrompt: blueprint.geminiPrompt,
          starterCount: blueprint.questions.length,
          generatedBy: blueprint.generatedBy,
        });
        onNotify(`Drive folder (1 subfolder + 1 Sheet) ready for ${exam.title}.`, 'success');
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : `Could not set up ${exam.title}.`,
          'error'
        );
      } finally {
        setSettingUpExamId(null);
      }
    },
    [config?.examSources, onNotify]
  );

  // One-click "AI Qs": generates 10 fresh questions & appends straight to the exam's Sheet (or copies prompt)
  const handleAddAiQuestions = useCallback(
    async (exam: UpscTreeNode, src: ExamSheetSource) => {
      setAiExamId(exam.id);
      try {
        const res = await generateExamQuestions({
          examName: exam.title,
          count: 10,
        });
        if (res.questions.length > 0) {
          if (!getWorkspaceAccessToken()) {
            await connectGoogleWorkspace(REQUIRED_WORKSPACE_OWNER_EMAIL);
          }
          const added = await appendQuestionsToExamSheet({
            sheetUrlOrId: src.sheetUrlOrId,
            tabName: src.tabNames?.[0] || 'Questions',
            examLabel: exam.title,
            positiveMarks: exam.marksPerCorrect ?? 1,
            negativeMarks: exam.negativeMarks ?? 0.25,
            questions: res.questions,
          });
          onNotify(`Added ${added} fresh questions to "${exam.title} - Questions".`, 'success');
        } else if (res.prompt) {
          await navigator.clipboard.writeText(res.prompt).catch(() => {});
          onNotify(
            `Copied Gemini prompt for ${exam.title}. Paste it in Gemini, then drop rows into the Sheet.`,
            'success'
          );
        }
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : `Could not generate questions for ${exam.title}.`,
          'error'
        );
      } finally {
        setAiExamId(null);
      }
    },
    [onNotify]
  );

  const handleCopyPrompt = async (prompt: string) => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      onNotify('Copied Gemini prompt. Paste it in Gemini anytime!', 'success');
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      onNotify('Could not copy prompt.', 'error');
    }
  };

  const handleSyncAll = useCallback(async () => {
    setSyncingAll(true);
    try {
      const res = await triggerSheetAutoSync({ force: true });
      onNotify(`Synced ${res.savedTests} test(s) from Google.`, 'success');
      await refreshConfig();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Google Sheet sync failed.', 'error');
    } finally {
      setSyncingAll(false);
    }
  }, [onNotify, refreshConfig]);

  const handleSyncSingleExam = useCallback(
    async (exam: UpscTreeNode, src: ExamSheetSource) => {
      setSyncingExamId(exam.id);
      try {
        const res = await triggerSheetAutoSync({
          force: true,
          examSources: [src],
        });
        onNotify(`Synced ${exam.title} (${res.savedTests} test(s)).`, 'success');
        await refreshConfig();
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : `Could not sync ${exam.title}.`,
          'error'
        );
      } finally {
        setSyncingExamId(null);
      }
    },
    [onNotify, refreshConfig]
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, UpscTreeNode[]>();
    for (const n of nodes) {
      if (n.nodeType === 'board') continue;
      const key = n.parentId || UPSC_BOARD_ID;
      const arr = map.get(key) || [];
      arr.push(n);
      map.set(key, arr);
    }
    map.forEach((arr) =>
      arr.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
    );
    return map;
  }, [nodes]);

  const countTestsUnder = useCallback(
    (nodeId: string, visited = new Set<string>()): number => {
      if (visited.has(nodeId)) return 0;
      visited.add(nodeId);
      let count = 0;
      for (const k of childrenByParent.get(nodeId) || []) {
        if (k.nodeType === 'test') count += 1;
        else count += countTestsUnder(k.id, visited);
      }
      return count;
    },
    [childrenByParent]
  );

  const orderedExams = useMemo(() => {
    const topExams = nodes
      .filter((n) => n.nodeType === 'exam')
      .sort((a, b) => a.title.localeCompare(b.title));
    const subExams = nodes
      .filter((n) => n.nodeType === 'sub_exam')
      .sort((a, b) => a.title.localeCompare(b.title));

    const result: Array<{ exam: UpscTreeNode; isSub: boolean; parentTitle?: string }> = [];
    const placedSubIds = new Set<string>();
    for (const ex of topExams) {
      result.push({ exam: ex, isSub: false });
      for (const sub of subExams) {
        if (sub.parentId === ex.id) {
          result.push({ exam: sub, isSub: true, parentTitle: ex.title });
          placedSubIds.add(sub.id);
        }
      }
    }
    for (const sub of subExams) {
      if (!placedSubIds.has(sub.id)) {
        result.push({ exam: sub, isSub: true });
      }
    }
    return result;
  }, [nodes]);

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return orderedExams;
    return orderedExams.filter(
      ({ exam, parentTitle }) =>
        exam.title.toLowerCase().includes(q) ||
        (parentTitle && parentTitle.toLowerCase().includes(q)) ||
        (exam.shortCode && exam.shortCode.toLowerCase().includes(q))
    );
  }, [orderedExams, searchQuery]);

  const testSeriesButtons = useMemo(() => {
    const src = hubButtons.length > 0 ? hubButtons : DEFAULT_HUB_BUTTONS;
    return src
      .filter(
        (b) =>
          b.targetType === 'test_series' ||
          (b.targetType === 'custom_tree' && b.treeMode !== 'active_recall')
      )
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
  }, [hubButtons]);

  const treeRoots = useMemo<VisualTreeNode<UpscTreeNode>[]>(() => {
    const buildNode = (n: UpscTreeNode, visited: Set<string>): VisualTreeNode<UpscTreeNode> => {
      if (visited.has(n.id)) {
        return { id: n.id, parentId: n.parentId || null, kindLabel: n.nodeType, title: n.title, children: [], raw: n };
      }
      const nextVisited = new Set(visited);
      nextVisited.add(n.id);
      const kids = (childrenByParent.get(n.id) || []).map((c) => buildNode(c, nextVisited));
      if (n.nodeType === 'test') {
        const display = resolveTestDisplayState(n);
        return {
          id: n.id,
          parentId: n.parentId || null,
          kindLabel: n.isFree ? 'FREE TEST' : 'PRO TEST',
          title: n.title,
          subtitle: `${n.questions?.length ?? 0} Qs · ${n.durationMinutes ?? 60}m`,
          meta: [
            display.state === 'hidden'
              ? 'Hidden'
              : display.state === 'coming_soon'
              ? `Unlocks ${display.unlockDateFormatted}`
              : 'Live',
          ],
          accent: n.isFree ? 'emerald' : 'amber',
          paused: display.state === 'hidden',
          children: [],
          raw: n,
        };
      }
      return {
        id: n.id,
        parentId: n.parentId || null,
        kindLabel: n.nodeType === 'category' ? 'SECTION' : n.nodeType === 'exam' ? 'EXAM' : 'SUB-EXAM',
        title: n.title,
        subtitle: n.description || undefined,
        meta: [`${kids.length} child${kids.length === 1 ? '' : 'ren'}`],
        accent: n.nodeType === 'category' ? 'indigo' : n.nodeType === 'exam' ? 'gold' : 'slate',
        children: kids,
        raw: n,
      };
    };

    return testSeriesButtons.map((btn) => {
      const rootId = btn.targetType === 'custom_tree' && btn.rootNodeId ? btn.rootNodeId : UPSC_BOARD_ID;
      const kids = (childrenByParent.get(rootId) || []).map((c) => buildNode(c, new Set([rootId])));
      return {
        id: `root_${btn.id}`,
        parentId: null,
        kindLabel: 'CATEGORY',
        title: btn.title,
        meta: [`${kids.length} branch${kids.length === 1 ? '' : 'es'}`],
        accent: 'root',
        children: kids,
      };
    });
  }, [testSeriesButtons, childrenByParent]);

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Ultra-Simple 1-Line Exam Creator — Just type the name! */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            Exams
          </h2>
          <button
            type="button"
            disabled={syncingAll}
            onClick={() => void handleSyncAll()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
          >
            {syncingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Sync All
          </button>
        </div>

        <form onSubmit={(e) => void handleQuickCreateExam(e)} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={quickExamName}
            onChange={(e) => setQuickExamName(e.target.value)}
            disabled={quickCreating}
            placeholder="Exam name (e.g. SQL, SBI Clerk)"
            className="flex-1 h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <input
            type="text"
            value={quickNote}
            onChange={(e) => setQuickNote(e.target.value)}
            disabled={quickCreating}
            placeholder="Optional note (e.g. Beginner)"
            className="sm:w-48 h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            type="submit"
            disabled={quickCreating || quickExamName.trim().length < 2}
            className="inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            {quickCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {quickCreating ? quickStatus || 'Creating...' : 'Create Exam'}
          </button>
        </form>

        {/* Direct Links Right After Creation */}
        {lastCreated && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
            <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              {lastCreated.label} created inside Score Vault - Exams/{' '}
              <span className="font-normal opacity-80">
                ({lastCreated.starterCount} starter Q{lastCreated.starterCount === 1 ? '' : 's'}
                {lastCreated.generatedBy === 'gemini' ? ' by Gemini' : ''})
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              {lastCreated.folderUrl && (
                <a
                  href={lastCreated.folderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Open Drive Folder
                  <ExternalLink className="w-3 h-3 opacity-80" />
                </a>
              )}
              <button
                type="button"
                onClick={() => void handleCopyPrompt(lastCreated.geminiPrompt)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedPrompt ? 'Copied Prompt' : 'Copy Gemini Prompt'}
              </button>
              <a
                href={GEMINI_WEB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline px-1.5"
              >
                Open Gemini
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        )}
      </section>

      {/* Clean Exam List — Click Any Exam Name to Open Its Exact Google Sheet */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search exams..."
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <button
            type="button"
            onClick={() => setSheetsSyncOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Link existing URL
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {filteredExams.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {orderedExams.length === 0
                ? 'Type an exam name above (like SQL) to auto-create its Drive folder & Questions Sheet.'
                : `No exam matches "${searchQuery}".`}
            </div>
          ) : (
            filteredExams.map(({ exam, isSub, parentTitle }) => {
              const src = findSourceForExam(exam);
              const sheetHref = src?.sheetUrlOrId ? normalizeHref(src.sheetUrlOrId, 'sheet') : '';
              const docHref = src?.docUrlOrId ? normalizeHref(src.docUrlOrId, 'doc') : '';
              const driveHref = src?.driveFolderUrlOrId ? normalizeHref(src.driveFolderUrlOrId, 'drive') : '';
              const singleHref = driveHref || sheetHref || docHref;
              const singleKind: 'folder' | 'sheet' | 'doc' = driveHref ? 'folder' : sheetHref ? 'sheet' : 'doc';
              const testCount = countTestsUnder(exam.id);
              const isSettingUp = settingUpExamId === exam.id;
              const isGenerating = aiExamId === exam.id;
              const isSyncing = syncingExamId === exam.id;
              const isDeleting = deletingExamId === exam.id;

              return (
                <div
                  key={exam.id}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  {/* Single Smart Link: Folder when bundle exists, direct file when single item */}
                  <div className={`flex items-center gap-2 min-w-0 ${isSub ? 'pl-5' : ''}`}>
                    {isSub && <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                    {singleHref ? (
                      <a
                        href={singleHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          singleKind === 'folder'
                            ? `Open "${exam.title}" Folder (all files inside)`
                            : `Open "${exam.title}"`
                        }
                        className="group inline-flex items-center gap-2 min-w-0"
                      >
                        {singleKind === 'folder' ? (
                          <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                        ) : singleKind === 'doc' ? (
                          <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        ) : (
                          <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                        <span className="font-semibold text-sm text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 group-hover:underline truncate">
                          {exam.title}
                        </span>
                        <ExternalLink className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 shrink-0 transition-opacity" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled={isSettingUp}
                        onClick={() => void handleAutoSetupExisting(exam)}
                        className="inline-flex items-center gap-2 text-left cursor-pointer disabled:opacity-60"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="font-semibold text-sm text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400">
                          {exam.title}
                        </span>
                      </button>
                    )}
                    <span className="text-[11px] text-slate-400 font-mono tabular-nums shrink-0">
                      {testCount > 0 ? `${testCount}t` : ''}
                    </span>
                    {isSub && parentTitle && (
                      <span className="hidden sm:inline text-[11px] text-slate-400 truncate">
                        · {parentTitle}
                      </span>
                    )}
                  </div>

                  {/* Direct Google Product Links + Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold shrink-0">
                    {src ? (
                      <>
                        {singleHref && (
                          <a
                            href={singleHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={
                              singleKind === 'folder'
                                ? `Open ${exam.title} Google Drive folder`
                                : `Open ${exam.title}`
                            }
                            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap"
                          >
                            <FolderOpen className="w-3 h-3" />
                            Drive
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={isGenerating}
                          onClick={() => void handleAddAiQuestions(exam, src)}
                          className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer disabled:opacity-50"
                          title="Add 10 fresh questions via Gemini"
                        >
                          {isGenerating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          AI Qs
                        </button>
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() => void handleSyncSingleExam(exam, src)}
                          className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
                        >
                          {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Sync'}
                        </button>
                      </>
                    ) : configLoaded ? (
                      <button
                        type="button"
                        disabled={isSettingUp}
                        onClick={() => void handleAutoSetupExisting(exam)}
                        className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {isSettingUp ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Plus className="w-3 h-3" />
                        )}
                        {isSettingUp ? 'Creating...' : 'Create Files'}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-slate-400">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Loading…
                      </span>
                    )}
                    {onDeleteExam && (
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() =>
                          requestDoubleConfirm({
                            title: exam.title,
                            message: `This will delete "${exam.title}", its sections, ${testCount} test(s), linked Home buttons, Active Recall games, and move its Google Drive folder & files to Trash.`,
                            confirmLabel: 'Yes, Delete Exam (2/2)',
                            onConfirm: async () => {
                              setDeletingExamId(exam.id);
                              try {
                                await onDeleteExam(exam);
                                await refreshConfig();
                              } finally {
                                setDeletingExamId(null);
                              }
                            },
                          })
                        }
                        aria-label={`Delete ${exam.title}`}
                        title="Delete exam, folder, buttons & tests"
                        className="text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-50"
                      >
                        {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Expandable Course Tree */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setShowTree((v) => !v)}
          className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
        >
          {showTree ? 'Hide Course Tree' : 'View Course Tree'}
        </button>
        {showTree && (
          <VisualDataTree
            roots={treeRoots}
            emptyTitle="No synced tests yet"
            emptyDescription="Click any exam name above to open its Sheet, add rows, and click Sync."
            searchPlaceholder="Search exams, sections, or tests..."
            defaultLayout="outline"
            legendItems={[
              { label: 'Category', colorClass: 'bg-slate-800' },
              { label: 'Exam', colorClass: 'bg-blue-600' },
              { label: 'Section', colorClass: 'bg-indigo-500' },
              { label: 'Free Test', colorClass: 'bg-emerald-600' },
              { label: 'Pro Test', colorClass: 'bg-amber-500' },
            ]}
            legendHint="Every exam lives in its own Google Drive folder with one Questions Sheet."
          />
        )}
      </div>

      <AdminCreateExamModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        existingExams={nodes}
        config={config}
        preselectedMode={modalMode}
        targetExam={targetExam}
        defaultParentId={defaultParentId}
        onCompleted={(cfg) => setConfig(cfg)}
        onNotify={onNotify}
      />

      <GoogleSheetsSyncModal
        isOpen={sheetsSyncOpen}
        onClose={() => setSheetsSyncOpen(false)}
        existingUpscNodes={nodes}
        existingRecallNodes={recallNodes}
        existingRecallGames={recallGames}
        onSynced={() => void refreshConfig()}
        onNotify={onNotify}
      />
      <DoubleConfirmModal request={doubleConfirmRequest} onClose={closeDoubleConfirm} />
    </div>
  );
}
