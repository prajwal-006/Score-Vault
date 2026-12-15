import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Rocket,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  deleteUpscTreeNodeCascade,
  saveUpscCategoryNode,
  saveUpscExamNode,
  saveUpscTestNode,
  UPSC_BOARD_ID,
} from '../../lib/upscTreeService';
import {
  formatDateTimeShort,
  type UpscCategoryType,
  type UpscTreeNode,
  type UpscTreeQuestion,
} from '../../types/platform';

interface AdminAutoBatchGeneratorTabProps {
  upscNodes: UpscTreeNode[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type BatchMode = 'full' | 'sectional' | 'pyq';
type BatchDifficulty = 'easy' | 'moderate' | 'hard' | 'exam_exact';

interface QueueItem {
  id: string;
  testIndex: number;
  title: string;
  mode: BatchMode;
  sections: string[];
  questionsPerSection: number;
  status: 'queued' | 'generating' | 'saving' | 'draft_saved' | 'error' | 'cancelled';
  progressText: string;
  savedNodeId?: string;
  questionCount?: number;
  errorMessage?: string;
  attempts: number;
}

const DEFAULT_SECTIONS = [
  'Quantitative Aptitude',
  'Reasoning Ability',
  'English Language',
  'General & Banking Awareness',
  'Computer Aptitude',
  'General Studies',
  'Current Affairs',
];

const QUICK_EXAM_PRESETS = [
  { id: 'preset_sbi_clerk', label: 'SBI Clerk', shortCode: 'SBI-CLK', pos: 1, neg: 0.25 },
  { id: 'preset_ibps_clerk', label: 'IBPS Clerk', shortCode: 'IBPS-CLK', pos: 1, neg: 0.25 },
  { id: 'preset_sbi_po', label: 'SBI PO', shortCode: 'SBI-PO', pos: 1, neg: 0.25 },
  { id: 'preset_ibps_po', label: 'IBPS PO', shortCode: 'IBPS-PO', pos: 1, neg: 0.25 },
  { id: 'preset_upsc_cse', label: 'UPSC CSE Prelims', shortCode: 'UPSC-CSE', pos: 2, neg: 0.66 },
];

const MODE_TO_CATEGORY: Record<BatchMode, { categoryType: UpscCategoryType; label: string }> = {
  full: { categoryType: 'full', label: 'Full-Length Mock Tests' },
  sectional: { categoryType: 'sectional', label: 'Sectional Tests' },
  pyq: { categoryType: 'pyq' as unknown as UpscCategoryType, label: 'Previous Year Papers (PYQ)' },
};

function mapModeToCategoryType(mode: BatchMode): UpscCategoryType {
  if (mode === 'full') return 'full';
  if (mode === 'sectional') return 'sectional';
  return 'pyp';
}

export function AdminAutoBatchGeneratorTab({
  upscNodes,
  onNotify,
}: AdminAutoBatchGeneratorTabProps) {
  const examNodes = useMemo(
    () =>
      upscNodes.filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam'),
    [upscNodes]
  );

  const [selectedExamId, setSelectedExamId] = useState<string>(
    () => examNodes[0]?.id || QUICK_EXAM_PRESETS[0].id
  );
  const [mode, setMode] = useState<BatchMode>('full');
  const [selectedSections, setSelectedSections] = useState<string[]>([
    'Quantitative Aptitude',
    'Reasoning Ability',
    'English Language',
  ]);
  const [customSectionInput, setCustomSectionInput] = useState('');
  const [difficulty, setDifficulty] = useState<BatchDifficulty>('exam_exact');
  const [questionsPerSection, setQuestionsPerSection] = useState<number>(10);
  const [numberOfTests, setNumberOfTests] = useState<number>(3);
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [marksPerCorrect, setMarksPerCorrect] = useState<number>(1);
  const [negativeMarks, setNegativeMarks] = useState<number>(0.25);
  const [isFreeDraft, setIsFreeDraft] = useState<boolean>(false);
  const [pyqYearHint, setPyqYearHint] = useState<string>('2024-2025');
  const [pyqSourceText, setPyqSourceText] = useState<string>('');
  const [pyqFileName, setPyqFileName] = useState<string>('');

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const cancelFlagRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Draft Review Panel state
  const [expandedDraftId, setExpandedDraftId] = useState<string | null>(null);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const draftTests = useMemo(() => {
    return upscNodes
      .filter((n) => n.nodeType === 'test' && n.isPublished === false)
      .sort((a, b) => {
        const msA = a.updatedAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0;
        const msB = b.updatedAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0;
        return msB - msA;
      });
  }, [upscNodes]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, UpscTreeNode>();
    upscNodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [upscNodes]);

  const resolveExamTitle = (examKey: string): string => {
    const existing = examNodes.find((n) => n.id === examKey);
    if (existing) return existing.title;
    const preset = QUICK_EXAM_PRESETS.find((p) => p.id === examKey);
    return preset?.label || 'SBI Clerk';
  };

  const toggleSection = (sec: string) => {
    setSelectedSections((prev) => {
      if (prev.includes(sec)) {
        return prev.length > 1 ? prev.filter((s) => s !== sec) : prev;
      }
      return [...prev, sec];
    });
  };

  const handleAddCustomSection = () => {
    const clean = customSectionInput.trim().slice(0, 60);
    if (!clean) return;
    if (!selectedSections.includes(clean)) {
      setSelectedSections((prev) => [...prev, clean]);
    }
    setCustomSectionInput('');
  };

  const handlePyqFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setPyqSourceText(text.slice(0, 14000));
      setPyqFileName(file.name);
      onNotify(`Loaded PYQ reference file "${file.name}" (${Math.min(text.length, 14000)} chars).`);
    } catch {
      onNotify('Could not read the selected file. Please upload a .txt, .md, .csv, or .json file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const ensureCategoryParentId = async (examKey: string, batchMode: BatchMode): Promise<{
    categoryId: string;
    examTitle: string;
  }> => {
    const existingExam = examNodes.find((n) => n.id === examKey);
    let resolvedExamId = existingExam?.id || '';
    let resolvedExamTitle = existingExam?.title || '';

    if (!resolvedExamId) {
      const preset =
        QUICK_EXAM_PRESETS.find((p) => p.id === examKey) || QUICK_EXAM_PRESETS[0];
      const byTitle = examNodes.find(
        (n) => n.title.toLowerCase() === preset.label.toLowerCase()
      );
      if (byTitle) {
        resolvedExamId = byTitle.id;
        resolvedExamTitle = byTitle.title;
      } else {
        resolvedExamId = await saveUpscExamNode({
          parentId: UPSC_BOARD_ID,
          nodeType: 'exam',
          title: preset.label,
          shortCode: preset.shortCode,
          description: `${preset.label} mock tests, sectional sets, and PYQs.`,
          positiveMarks: preset.pos,
          negativeMarks: preset.neg,
          isPublished: true,
        });
        resolvedExamTitle = preset.label;
      }
    }

    const catType = mapModeToCategoryType(batchMode);
    const existingCat = upscNodes.find(
      (n) =>
        n.nodeType === 'category' &&
        n.parentId === resolvedExamId &&
        n.categoryType === catType
    );
    if (existingCat) {
      return { categoryId: existingCat.id, examTitle: resolvedExamTitle };
    }

    const catTitle =
      batchMode === 'full'
        ? 'Full-Length Mock Tests'
        : batchMode === 'sectional'
        ? 'Sectional Tests'
        : 'Previous Year Papers (PYQ)';

    const categoryId = await saveUpscCategoryNode({
      parentId: resolvedExamId,
      title: catTitle,
      categoryType: catType,
      description: `${catTitle} for ${resolvedExamTitle}.`,
      isPublished: true,
    });
    return { categoryId, examTitle: resolvedExamTitle };
  };

  const generateSingleQueueItem = async (
    item: QueueItem,
    totalCount: number,
    categoryId: string,
    examTitle: string
  ): Promise<void> => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      throw new Error('Admin authentication session expired. Please sign in again.');
    }

    const sectionsToRun =
      item.mode === 'sectional' ? item.sections.slice(0, 1) : item.sections;
    let resolvedTitle = item.title;
    let resolvedDescription = `${examTitle} — ${MODE_TO_CATEGORY[item.mode].label}`;

    // Build flat ordered list of section/chunk tasks (compact 10-Q chunks keep every request well under gateway timeout)
    interface BatchTask {
      order: number;
      sectionName: string;
      countNow: number;
      chunkIndex: number;
      includeMeta: boolean;
    }
    const tasks: BatchTask[] = [];
    const chunkSize = 10;
    for (let sIdx = 0; sIdx < sectionsToRun.length; sIdx++) {
      const sectionName = sectionsToRun[sIdx];
      const targetForSection = Math.max(1, Math.min(50, item.questionsPerSection));
      const chunks = Math.ceil(targetForSection / chunkSize);
      for (let c = 0; c < chunks; c++) {
        const remaining = targetForSection - c * chunkSize;
        const countNow = Math.min(chunkSize, remaining);
        tasks.push({
          order: tasks.length,
          sectionName,
          countNow,
          chunkIndex: c,
          includeMeta: tasks.length === 0,
        });
      }
    }

    const resultsByOrder: Array<Array<UpscTreeQuestion & { section?: string; marks?: number }>> =
      Array.from({ length: tasks.length }, () => []);
    let completedTasks = 0;
    let runningQuestionCount = 0;
    let nextTaskIdx = 0;
    const workerCount = Math.min(3, tasks.length);

    setQueue((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? {
              ...q,
              status: 'generating',
              progressText:
                tasks.length > 1
                  ? `Generating ${tasks.length} fast batches in parallel (${workerCount}× speed)…`
                  : `Generating ${tasks[0]?.sectionName || 'questions'}…`,
            }
          : q
      )
    );

    const runWorker = async () => {
      while (true) {
        if (cancelFlagRef.current) {
          throw new Error('__CANCELLED__');
        }
        const myIdx = nextTaskIdx;
        if (myIdx >= tasks.length) return;
        nextTaskIdx += 1;
        const task = tasks[myIdx];

        let data: {
          error?: string;
          suggestedTitle?: string;
          suggestedDescription?: string;
          questions?: Array<UpscTreeQuestion & { section?: string; marks?: number }>;
        } = {};
        let lastStatus = 0;
        let succeeded = false;

        for (let attempt = 0; attempt < 2; attempt++) {
          let resp: Response;
          try {
            resp = await fetch('/api/admin/auto-batch-generate-test', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              signal: abortControllerRef.current?.signal,
              body: JSON.stringify({
                examName: examTitle,
                mode: item.mode,
                section: task.sectionName,
                allSections: sectionsToRun,
                difficulty,
                questionCount: task.countNow,
                chunkIndex: task.chunkIndex,
                includeMeta: task.includeMeta,
                marksPerCorrect,
                negativeMarks,
                testIndex: item.testIndex,
                totalTests: totalCount,
                pyqSourceText: item.mode === 'pyq' || pyqSourceText.trim() ? pyqSourceText.trim() : '',
                pyqYearHint: item.mode === 'pyq' ? pyqYearHint.trim() : '',
              }),
            });
          } catch (fetchErr) {
            if (
              cancelFlagRef.current ||
              (fetchErr instanceof DOMException && fetchErr.name === 'AbortError')
            ) {
              throw new Error('__CANCELLED__');
            }
            if (attempt === 0) {
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
            throw fetchErr;
          }

          lastStatus = resp.status;
          data = (await resp.json().catch(() => ({}))) as typeof data;
          if (resp.ok) {
            succeeded = true;
            break;
          }
          if (attempt === 0 && (resp.status === 502 || resp.status === 503 || resp.status === 504)) {
            await new Promise((r) => setTimeout(r, 800));
            continue;
          }
          break;
        }

        if (!succeeded) {
          throw new Error(data.error || `Generation failed (HTTP ${lastStatus || 503}).`);
        }

        if (task.order === 0 && data.suggestedTitle) {
          resolvedTitle = data.suggestedTitle;
        }
        if (task.order === 0 && data.suggestedDescription) {
          resolvedDescription = data.suggestedDescription;
        }

        const qs = Array.isArray(data.questions) ? data.questions : [];
        resultsByOrder[task.order] = qs;
        completedTasks += 1;
        runningQuestionCount += qs.length;

        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'generating',
                  progressText: `Completed ${completedTasks}/${tasks.length} batches (${runningQuestionCount} Qs)…`,
                }
              : q
          )
        );
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    const allGeneratedQuestions: UpscTreeQuestion[] = [];
    const seenPrompts = new Set<string>();
    const stamp = Date.now().toString(36);

    tasks.forEach((task) => {
      const qs = resultsByOrder[task.order] || [];
      qs.forEach((qItem, idx) => {
        const promptKey = (qItem.prompt || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
        if (!promptKey || seenPrompts.has(promptKey)) return;
        seenPrompts.add(promptKey);
        allGeneratedQuestions.push({
          id: `q_${allGeneratedQuestions.length + 1}_${stamp}_${idx}`,
          topic: (qItem.topic || task.sectionName).trim().slice(0, 80),
          questionType: qItem.questionType || 'single_mcq',
          ...(Array.isArray(qItem.statements) && qItem.statements.length > 0
            ? { statements: qItem.statements }
            : {}),
          prompt: qItem.prompt,
          options: qItem.options,
          correctIndex: qItem.correctIndex,
          explanation: qItem.explanation,
          ...(qItem.shortcutTip ? { shortcutTip: qItem.shortcutTip } : {}),
          ...(qItem.pyqTag ? { pyqTag: qItem.pyqTag } : {}),
          difficulty: qItem.difficulty || 'moderate',
          conceptTitle: qItem.section || task.sectionName,
        });
      });
    });

    if (allGeneratedQuestions.length === 0) {
      throw new Error('No questions were produced for this test.');
    }

    setQueue((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? { ...q, status: 'saving', progressText: `Saving Draft (${allGeneratedQuestions.length} Qs)…` }
          : q
      )
    );

    const savedId = await saveUpscTestNode({
      parentId: categoryId,
      title: resolvedTitle.slice(0, 120),
      description: resolvedDescription.slice(0, 320),
      sectionTag: sectionsToRun.join(' · ').slice(0, 80),
      testStage: 'prelims_mcq',
      durationMinutes: Math.max(5, Math.min(360, durationMinutes)),
      marksPerCorrect,
      negativeMarks,
      isFree: isFreeDraft,
      isPublished: false, // STRICTLY DRAFT-ONLY — Admin must review and click Publish!
      questions: allGeneratedQuestions.slice(0, 150),
    });

    setQueue((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? {
              ...q,
              title: resolvedTitle,
              status: 'draft_saved',
              savedNodeId: savedId,
              questionCount: Math.min(allGeneratedQuestions.length, 150),
              progressText: `Saved as Draft (${Math.min(allGeneratedQuestions.length, 150)} Qs)`,
              errorMessage: undefined,
            }
          : q
      )
    );
  };

  const runItemsSequentially = async (itemsToRun: QueueItem[]) => {
    if (itemsToRun.length === 0) return;
    cancelFlagRef.current = false;
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    setIsRunning(true);

    let succeeded = 0;
    let failed = 0;

    try {
      const { categoryId, examTitle } = await ensureCategoryParentId(selectedExamId, mode);

      for (const item of itemsToRun) {
        if (cancelFlagRef.current) {
          setQueue((prev) =>
            prev.map((q) =>
              q.status === 'queued'
                ? { ...q, status: 'cancelled', progressText: 'Cancelled by admin' }
                : q
            )
          );
          break;
        }

        let done = false;
        let lastError = '';

        for (let retry = 0; retry < 2 && !done; retry++) {
          try {
            await generateSingleQueueItem(item, itemsToRun.length, categoryId, examTitle);
            done = true;
            succeeded += 1;
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Generation error';
            if (msg === '__CANCELLED__') {
              setQueue((prev) =>
                prev.map((q) =>
                  q.id === item.id
                    ? { ...q, status: 'cancelled', progressText: 'Cancelled by admin' }
                    : q
                )
              );
              done = true;
              break;
            }
            lastError = msg;
            if (retry === 0) {
              setQueue((prev) =>
                prev.map((q) =>
                  q.id === item.id
                    ? { ...q, attempts: q.attempts + 1, progressText: 'Retrying automatically…' }
                    : q
                )
              );
              await new Promise((r) => setTimeout(r, 400));
            }
          }
        }

        if (!done) {
          failed += 1;
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: 'error',
                    errorMessage: lastError,
                    progressText: 'Failed — click Retry Failed to re-run',
                  }
                : q
            )
          );
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Batch runner failed to initialize.', 'error');
    } finally {
      abortControllerRef.current = null;
      setIsRunning(false);
      if (succeeded > 0) {
        onNotify(
          `Batch complete: ${succeeded} Draft test${succeeded > 1 ? 's' : ''} saved for review${
            failed > 0 ? ` (${failed} failed)` : ''
          }.`
        );
      } else if (failed > 0) {
        onNotify(`${failed} queued test${failed > 1 ? 's' : ''} failed. Check error details and retry.`, 'error');
      }
    }
  };

  const handleStartQueue = async () => {
    if (selectedSections.length === 0) {
      onNotify('Select at least one section.', 'error');
      return;
    }
    const examTitle = resolveExamTitle(selectedExamId);
    const total = Math.max(1, Math.min(20, Math.floor(numberOfTests)));
    const modeLabel =
      mode === 'full' ? 'Full Mock' : mode === 'sectional' ? selectedSections[0] : 'PYQ Set';

    const newItems: QueueItem[] = Array.from({ length: total }, (_, idx) => ({
      id: `batch_${Date.now()}_${idx + 1}`,
      testIndex: idx + 1,
      title: `${examTitle} ${modeLabel} #${idx + 1}`,
      mode,
      sections: mode === 'sectional' ? [selectedSections[idx % selectedSections.length]] : selectedSections,
      questionsPerSection,
      status: 'queued',
      progressText: 'Waiting in queue…',
      attempts: 1,
    }));

    setQueue(newItems);
    await runItemsSequentially(newItems);
  };

  const handleRetryFailed = async () => {
    const failedItems = queue.filter((q) => q.status === 'error' || q.status === 'cancelled');
    if (failedItems.length === 0) return;
    setQueue((prev) =>
      prev.map((q) =>
        q.status === 'error' || q.status === 'cancelled'
          ? { ...q, status: 'queued', progressText: 'Queued for retry…', errorMessage: undefined }
          : q
      )
    );
    await runItemsSequentially(failedItems);
  };

  const handlePublishDraft = async (draft: UpscTreeNode) => {
    setPublishingId(draft.id);
    try {
      await saveUpscTestNode({
        id: draft.id,
        parentId: draft.parentId,
        title: draft.title,
        description: draft.description || `${draft.title} practice test`,
        sectionTag: draft.sectionTag,
        testStage: draft.testStage || 'prelims_mcq',
        durationMinutes: draft.durationMinutes || 60,
        marksPerCorrect: draft.marksPerCorrect || 1,
        negativeMarks: draft.negativeMarks ?? 0.25,
        isFree: Boolean(draft.isFree),
        singlePriceINR: draft.singlePriceINR,
        isPublished: true,
        sortOrder: draft.sortOrder,
        questions: draft.questions || [],
        mainsPrompts: draft.mainsPrompts,
        existingCreatedAt: draft.createdAt,
      });
      onNotify(`Published "${draft.title}" — now live for learners!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to publish draft.', 'error');
    } finally {
      setPublishingId(null);
    }
  };

  const handleDeleteDraft = async (draft: UpscTreeNode) => {
    setDeletingId(draft.id);
    try {
      await deleteUpscTreeNodeCascade(draft.id, upscNodes);
      onNotify(`Deleted draft "${draft.title}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete draft.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const totalQsPerTest =
    mode === 'sectional'
      ? questionsPerSection
      : Math.min(150, selectedSections.length * questionsPerSection);
  const completedCount = queue.filter((q) => q.status === 'draft_saved').length;
  const failedCount = queue.filter((q) => q.status === 'error' || q.status === 'cancelled').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-extrabold text-slate-950 dark:text-white">
            Zero-Touch Automated Test Generator
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Queue Full-Length, Sectional, or PYQ tests with structured JSON questions &amp; step-by-step solutions. Every test is saved strictly as a Draft until you review and click Publish.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono font-bold">
          <span className="px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-[#FACC15] tabular-nums">
            {draftTests.length} Draft{draftTests.length === 1 ? '' : 's'} Awaiting Review
          </span>
        </div>
      </div>

      {/* Configurator Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Exam Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Target Exam
            </label>
            <select
              value={selectedExamId}
              disabled={isRunning}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
            >
              {examNodes.length > 0 && (
                <optgroup label="Live Exam Tree">
                  {examNodes.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} {ex.shortCode ? `(${ex.shortCode})` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Quick Exam Presets">
                {QUICK_EXAM_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.shortCode})
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {/* Mode Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Test Mode
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'full', label: 'Full-Length' },
                  { id: 'sectional', label: 'Sectional' },
                  { id: 'pyq', label: 'PYQ' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setMode(m.id)}
                  className={`h-8 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    mode === m.id
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Difficulty */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Difficulty Level
            </label>
            <select
              value={difficulty}
              disabled={isRunning}
              onChange={(e) => setDifficulty(e.target.value as BatchDifficulty)}
              className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
            >
              <option value="exam_exact">Exam Exact (Latest Trend)</option>
              <option value="easy">Foundation / Easy</option>
              <option value="moderate">Moderate / Prelims</option>
              <option value="hard">Hard / Mains &amp; PO</option>
            </select>
          </div>
        </div>

        {/* Sections Multi-Select */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Sections ({selectedSections.length} selected)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customSectionInput}
                disabled={isRunning}
                onChange={(e) => setCustomSectionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomSection();
                  }
                }}
                placeholder="Add custom section…"
                className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-[#EAB308]"
              />
              <button
                type="button"
                disabled={isRunning || !customSectionInput.trim()}
                onClick={handleAddCustomSection}
                className="h-8 px-3 text-xs font-bold rounded-lg bg-slate-900 dark:bg-slate-800 text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {Array.from(new Set([...DEFAULT_SECTIONS, ...selectedSections])).map((sec) => {
              const active = selectedSections.includes(sec);
              return (
                <button
                  key={sec}
                  type="button"
                  disabled={isRunning}
                  onClick={() => toggleSection(sec)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 hover:border-amber-400/70'
                  }`}
                >
                  {sec}
                </button>
              );
            })}
          </div>
        </div>

        {/* Numeric Controls */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
              Questions / Section
            </label>
            <input
              type="number"
              min={1}
              max={50}
              disabled={isRunning}
              value={questionsPerSection}
              onChange={(e) => setQuestionsPerSection(Math.max(1, Math.min(50, Number(e.target.value) || 5)))}
              className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
              Number of Tests
            </label>
            <input
              type="number"
              min={1}
              max={20}
              disabled={isRunning}
              value={numberOfTests}
              onChange={(e) => setNumberOfTests(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
              Duration (min)
            </label>
            <input
              type="number"
              min={5}
              max={240}
              disabled={isRunning}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Math.max(5, Math.min(240, Number(e.target.value) || 30)))}
              className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
              + Marks
            </label>
            <input
              type="number"
              step="0.25"
              min={0.25}
              max={20}
              disabled={isRunning}
              value={marksPerCorrect}
              onChange={(e) => setMarksPerCorrect(Math.max(0.25, Number(e.target.value) || 1))}
              className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400">
              - Negative
            </label>
            <input
              type="number"
              step="0.01"
              min={0}
              max={10}
              disabled={isRunning}
              value={negativeMarks}
              onChange={(e) => setNegativeMarks(Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Optional PYQ / Reference Source Input */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              <FileText className="w-4 h-4 text-amber-500" />
              <span>Optional PYQ / Reference Source Text or File</span>
              {pyqFileName && (
                <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                  ({pyqFileName})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {mode === 'pyq' && (
                <input
                  type="text"
                  value={pyqYearHint}
                  disabled={isRunning}
                  onChange={(e) => setPyqYearHint(e.target.value)}
                  placeholder="Year/Shift (e.g. 2024 Shift 1)"
                  className="h-8 px-2.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              )}
              <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload File</span>
                <input
                  type="file"
                  accept=".txt,.md,.csv,.json"
                  disabled={isRunning}
                  onChange={(e) => void handlePyqFileUpload(e)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
          <textarea
            rows={3}
            disabled={isRunning}
            value={pyqSourceText}
            onChange={(e) => setPyqSourceText(e.target.value)}
            placeholder="Paste previous year questions, syllabus notes, or exam paper extracts here (optional)…"
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:border-[#EAB308]"
          />
        </div>

        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
            <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={isFreeDraft}
                disabled={isRunning}
                onChange={(e) => setIsFreeDraft(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Mark generated drafts as Free</span>
            </label>
            <span className="font-mono tabular-nums">
              Queue Plan: <strong className="text-slate-900 dark:text-white">{numberOfTests}</strong> tests ×{' '}
              <strong className="text-slate-900 dark:text-white">{totalQsPerTest}</strong> Qs/test (Saved as Draft)
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isRunning && (
              <button
                type="button"
                onClick={() => {
                  cancelFlagRef.current = true;
                  abortControllerRef.current?.abort();
                }}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Queue</span>
              </button>
            )}
            {!isRunning && failedCount > 0 && (
              <button
                type="button"
                onClick={() => void handleRetryFailed()}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-[#FACC15] text-xs font-bold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Failed ({failedCount})</span>
              </button>
            )}
            <button
              type="button"
              disabled={isRunning}
              onClick={() => void handleStartQueue()}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer shadow-xs"
            >
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{isRunning ? 'Generating Queue…' : 'Generate Queue'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Queue Progress Monitor */}
      {queue.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Play className="w-4 h-4 text-amber-500" />
              <span>Batch Queue Progress</span>
            </div>
            <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {completedCount} / {queue.length} Drafts Saved
            </span>
          </div>

          <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${Math.round((completedCount / queue.length) * 100)}%` }}
            />
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {queue.map((item) => (
              <div
                key={item.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white truncate">{item.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {item.progressText}
                    {item.errorMessage ? ` — ${item.errorMessage}` : ''}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                    item.status === 'draft_saved'
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : item.status === 'error'
                      ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      : item.status === 'generating' || item.status === 'saving'
                      ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-[#FACC15]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {(item.status === 'generating' || item.status === 'saving') && (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  )}
                  {item.status === 'draft_saved' && <CheckCircle2 className="w-3 h-3" />}
                  {item.status === 'error' && <AlertTriangle className="w-3 h-3" />}
                  <span>
                    {item.status === 'draft_saved'
                      ? 'Draft Saved'
                      : item.status === 'generating'
                      ? 'Generating'
                      : item.status === 'saving'
                      ? 'Saving'
                      : item.status === 'error'
                      ? 'Failed'
                      : item.status === 'cancelled'
                      ? 'Cancelled'
                      : 'Queued'}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Draft Review & One-Click Publish Queue */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-amber-500" />
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">
              Draft Tests Ready for Review ({draftTests.length})
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Hidden from learners until you click Publish
          </span>
        </div>

        {draftTests.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No unpublished draft tests right now. Run the batch generator above to create draft tests for review.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {draftTests.map((draft) => {
              const cat = nodeMap.get(draft.parentId);
              const parentExam = cat ? nodeMap.get(cat.parentId) : undefined;
              const qs = draft.questions || [];
              const expanded = expandedDraftId === draft.id;

              return (
                <div key={draft.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-[#FACC15]">
                          Draft
                        </span>
                        <h4 className="text-sm font-bold text-slate-950 dark:text-white truncate">
                          {draft.title}
                        </h4>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {parentExam?.title || 'Exam'} · {cat?.title || 'Section'} · {qs.length} Qs ·{' '}
                        {draft.durationMinutes || 60}m · +{draft.marksPerCorrect || 1}/-{draft.negativeMarks ?? 0.25} ·{' '}
                        {formatDateTimeShort(draft.updatedAt || draft.createdAt)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedDraftId(expanded ? null : draft.id)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{expanded ? 'Hide' : 'Review Qs'}</span>
                        {expanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={publishingId === draft.id}
                        onClick={() => void handlePublishDraft(draft)}
                        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                      >
                        {publishingId === draft.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Rocket className="w-3.5 h-3.5" />
                        )}
                        <span>Publish</span>
                      </button>

                      <button
                        type="button"
                        disabled={deletingId === draft.id}
                        onClick={() => void handleDeleteDraft(draft)}
                        aria-label="Delete draft"
                        className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                      >
                        {deletingId === draft.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3 max-h-[420px] overflow-y-auto pr-1">
                      {qs.map((q, idx) => (
                        <div
                          key={q.id || idx}
                          className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            <span>
                              Q{idx + 1} · {q.conceptTitle || q.topic} · {q.difficulty || 'moderate'}
                              {q.pyqTag ? ` · ${q.pyqTag}` : ''}
                            </span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                              Answer: {String.fromCharCode(65 + q.correctIndex)}
                            </span>
                          </div>
                          <p className="font-semibold text-slate-900 dark:text-white whitespace-pre-wrap">
                            {q.prompt}
                          </p>
                          {q.statements && q.statements.length > 0 && (
                            <ul className="pl-4 list-decimal space-y-1 text-slate-700 dark:text-slate-300">
                              {q.statements.map((st, sIdx) => (
                                <li key={sIdx}>{st}</li>
                              ))}
                            </ul>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {q.options.map((opt, oIdx) => (
                              <div
                                key={oIdx}
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] ${
                                  oIdx === q.correctIndex
                                    ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 font-bold text-emerald-900 dark:text-emerald-200'
                                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="font-mono font-bold mr-1.5">
                                  {String.fromCharCode(65 + oIdx)}.
                                </span>
                                {opt}
                              </div>
                            ))}
                          </div>
                          <div className="pt-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                            <strong className="text-slate-900 dark:text-white">Solution: </strong>
                            {q.explanation}
                          </div>
                          {q.shortcutTip && (
                            <p className="text-[11px] text-amber-800 dark:text-[#FACC15]">
                              <strong>Shortcut / Tip:</strong> {q.shortcutTip}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export default AdminAutoBatchGeneratorTab;
