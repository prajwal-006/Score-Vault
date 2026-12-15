import { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Edit3,
  Globe,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import { saveUpscTestNode } from '../../lib/upscTreeService';
import type {
  MainsPromptItem,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../../types/platform';

interface AdminUpscAiGeneratorModalProps {
  open: boolean;
  categoryNode: UpscTreeNode | null;
  allNodes: UpscTreeNode[];
  onClose: () => void;
  onPublished: (testTitle: string, count: number, stage: 'prelims_mcq' | 'mains_qcab') => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const UPSC_SUBJECT_CHIPS = [
  'Polity',
  'Economy',
  'Modern History',
  'Ancient & Medieval',
  'Geography',
  'Environment',
  'S&T',
  'Current Affairs',
  'CSAT',
] as const;

const PRELIMS_COUNT_PRESETS = [5, 10, 25, 50, 100] as const;
const MAINS_COUNT_PRESETS = [3, 5, 10, 15, 20] as const;

export default function AdminUpscAiGeneratorModal({
  open,
  categoryNode,
  allNodes,
  onClose,
  onPublished,
  onNotify,
}: AdminUpscAiGeneratorModalProps) {
  const parentExamNode = useMemo(() => {
    if (!categoryNode) return null;
    const byId = new Map(allNodes.map((n) => [n.id, n]));
    let cur = byId.get(categoryNode.parentId);
    while (cur && cur.nodeType !== 'exam' && cur.nodeType !== 'sub_exam' && cur.parentId) {
      cur = byId.get(cur.parentId);
    }
    return cur || null;
  }, [categoryNode, allNodes]);

  const existingTestsCount = useMemo(() => {
    if (!categoryNode) return 0;
    return allNodes.filter((n) => n.nodeType === 'test' && n.parentId === categoryNode.id).length;
  }, [categoryNode, allNodes]);

  const [stage, setStage] = useState<'prelims_mcq' | 'mains_qcab'>('prelims_mcq');
  const [title, setTitle] = useState('');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([
    'Polity',
    'Economy',
    'Environment',
    'Current Affairs',
  ]);
  const [customTopic, setCustomTopic] = useState('');
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [difficulty, setDifficulty] = useState<'balanced' | 'ncert_foundation' | 'hard_elimination'>(
    'balanced'
  );
  const [model, setModel] = useState<'gemini-2.5-flash' | 'gemini-2.5-pro'>('gemini-2.5-flash');
  const [useLiveSearch, setUseLiveSearch] = useState<boolean>(true);
  const [isFree, setIsFree] = useState<boolean>(true);
  const [isLiveWindow, setIsLiveWindow] = useState<boolean>(false);

  // Generation runtime state
  const [generating, setGenerating] = useState(false);
  const [batchStatus, setBatchStatus] = useState('');
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [usedModelLabel, setUsedModelLabel] = useState('');
  const [groundingSources, setGroundingSources] = useState<Array<{ title: string; uri: string }>>([]);

  // Generated items + single-question edit/regen state
  const [prelimsItems, setPrelimsItems] = useState<UpscTreeQuestion[]>([]);
  const [mainsItems, setMainsItems] = useState<MainsPromptItem[]>([]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [regeneratingIndex, setRegeneratingIndex] = useState<number | null>(null);
  const [publishing, setPublishing] = useState(false);

  const abortRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  if (!open || !categoryNode) return null;

  const examLabel = parentExamNode?.title || 'UPSC CSE';
  const isCsatSelected =
    selectedSubjects.length === 1 && selectedSubjects[0] === 'CSAT';
  const defaultPositive = isCsatSelected
    ? 2.5
    : parentExamNode?.defaultMarking?.positive ?? 2;
  const defaultNegative = isCsatSelected
    ? 0.83
    : parentExamNode?.defaultMarking?.negative ?? 0.66;

  const suggestedTitle =
    title.trim() ||
    `${examLabel} 2026 — ${
      stage === 'mains_qcab'
        ? `Mains QCAB Practice ${existingTestsCount + 1}`
        : `${selectedSubjects.length === 1 ? selectedSubjects[0] : categoryNode.title} Mock ${
            existingTestsCount + 1
          }`
    }`;

  const toggleSubject = (sub: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(sub)
        ? prev.length > 1
          ? prev.filter((s) => s !== sub)
          : prev
        : [...prev, sub]
    );
  };

  const handleStageSwitch = (nextStage: 'prelims_mcq' | 'mains_qcab') => {
    setStage(nextStage);
    setEditingIndex(null);
    if (nextStage === 'mains_qcab' && questionCount > 20) {
      setQuestionCount(5);
    }
  };

  const fetchBatch = async (params: {
    count: number;
    startNumber: number;
    excludeConcepts: string[];
    customTopicOverride?: string;
    subjectsOverride?: string[];
    signal?: AbortSignal;
  }) => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      throw new Error('Admin sign-in session expired. Please sign in again.');
    }

    const activeSubjects =
      params.subjectsOverride && params.subjectsOverride.length > 0
        ? params.subjectsOverride
        : selectedSubjects;

    const res = await fetch('/api/admin/upsc-tree/generate-questions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      signal: params.signal,
      body: JSON.stringify({
        examTitle: examLabel,
        categoryTitle: categoryNode.title,
        sectionTag: activeSubjects.join(', ') || 'General Studies',
        subjects: activeSubjects,
        topic: params.customTopicOverride ?? customTopic.trim(),
        stage,
        count: params.count,
        startNumber: params.startNumber,
        difficulty,
        model,
        useLiveSearch,
        excludeConcepts: params.excludeConcepts,
      }),
    });

    const data = (await res.json()) as {
      questions?: UpscTreeQuestion[];
      mainsPrompts?: MainsPromptItem[];
      model?: string;
      groundingSources?: Array<{ title: string; uri: string }>;
      error?: string;
    };

    if (!res.ok) {
      throw new Error(data.error || `Generation failed (HTTP ${res.status}).`);
    }
    return data;
  };

  const handleGenerate = async () => {
    const targetCount =
      stage === 'mains_qcab'
        ? Math.max(1, Math.min(30, Math.floor(questionCount) || 5))
        : Math.max(1, Math.min(100, Math.floor(questionCount) || 10));

    const batchSize = stage === 'mains_qcab' ? 8 : 25;
    const totalBatches = Math.ceil(targetCount / batchSize);

    abortRef.current = false;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setGenerating(true);
    setEditingIndex(null);
    setProgressDone(0);
    setProgressTotal(targetCount);
    setGroundingSources([]);
    setUsedModelLabel('');

    if (stage === 'prelims_mcq') {
      setPrelimsItems([]);
    } else {
      setMainsItems([]);
    }

    const batches: Array<{
      batchIdx: number;
      count: number;
      startNumber: number;
      subjectsOverride: string[];
    }> = [];
    let remaining = targetCount;
    let startNum = 1;
    for (let b = 0; b < totalBatches; b += 1) {
      const count = Math.min(batchSize, remaining);
      remaining -= count;
      const rotatedSubjects =
        selectedSubjects.length > 1
          ? [
              ...selectedSubjects.slice(b % selectedSubjects.length),
              ...selectedSubjects.slice(0, b % selectedSubjects.length),
            ]
          : selectedSubjects;
      batches.push({
        batchIdx: b,
        count,
        startNumber: startNum,
        subjectsOverride: rotatedSubjects,
      });
      startNum += count;
    }

    const prelimsSlots: UpscTreeQuestion[][] = Array.from({ length: batches.length }, () => []);
    const mainsSlots: MainsPromptItem[][] = Array.from({ length: batches.length }, () => []);
    const excludeList: string[] = [];
    const allSources: Array<{ title: string; uri: string }> = [];
    let completedBatches = 0;
    let nextIdx = 0;
    const workerCount = Math.min(3, Math.max(1, batches.length));

    const mergeUniquePrelims = (): UpscTreeQuestion[] => {
      const out: UpscTreeQuestion[] = [];
      const seen = new Set<string>();
      for (const slot of prelimsSlots) {
        for (const q of slot) {
          const key = (q.prompt || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
          if (!key || seen.has(key)) continue;
          seen.add(key);
          out.push(q);
        }
      }
      return out;
    };

    const mergeUniqueMains = (): MainsPromptItem[] => {
      const out: MainsPromptItem[] = [];
      const seen = new Set<string>();
      for (const slot of mainsSlots) {
        for (const m of slot) {
          const key = (m.prompt || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
          if (!key || seen.has(key)) continue;
          seen.add(key);
          out.push({ ...m, number: out.length + 1 });
        }
      }
      return out;
    };

    setBatchStatus(
      batches.length > 1
        ? `Generating ${batches.length} batches in parallel (${workerCount}× speed)${
            useLiveSearch ? ' + Live 2026 Search' : ''
          }...`
        : `Generating ${targetCount} ${
            stage === 'mains_qcab' ? 'Mains prompts' : 'Prelims MCQs'
          }${useLiveSearch ? ' + Live 2026 Search' : ''}...`
    );

    try {
      const runWorker = async () => {
        while (true) {
          if (abortRef.current) return;
          const myIdx = nextIdx;
          if (myIdx >= batches.length) return;
          nextIdx += 1;
          const batch = batches[myIdx];

          let data;
          try {
            data = await fetchBatch({
              count: batch.count,
              startNumber: batch.startNumber,
              excludeConcepts: excludeList.slice(-40),
              subjectsOverride: batch.subjectsOverride,
              signal: controller.signal,
            });
          } catch (batchErr) {
            if (
              abortRef.current ||
              (batchErr instanceof DOMException && batchErr.name === 'AbortError')
            ) {
              return;
            }
            throw batchErr;
          }

          if (data.model) setUsedModelLabel(data.model);
          if (Array.isArray(data.groundingSources) && data.groundingSources.length > 0) {
            data.groundingSources.forEach((s) => {
              if (!allSources.some((existing) => existing.uri === s.uri && existing.title === s.title)) {
                allSources.push(s);
              }
            });
            setGroundingSources([...allSources].slice(0, 10));
          }

          completedBatches += 1;
          if (stage === 'prelims_mcq' && Array.isArray(data.questions)) {
            prelimsSlots[batch.batchIdx] = data.questions;
            data.questions.forEach((q) => {
              excludeList.push(q.conceptTitle || q.prompt.slice(0, 75));
            });
            const merged = mergeUniquePrelims();
            setPrelimsItems(merged);
            setProgressDone(merged.length);
          } else if (stage === 'mains_qcab' && Array.isArray(data.mainsPrompts)) {
            mainsSlots[batch.batchIdx] = data.mainsPrompts;
            data.mainsPrompts.forEach((m) => {
              excludeList.push(m.conceptTitle || m.prompt.slice(0, 75));
            });
            const merged = mergeUniqueMains();
            setMainsItems(merged);
            setProgressDone(merged.length);
          }

          setBatchStatus(
            `Completed ${completedBatches}/${batches.length} batches${
              useLiveSearch ? ' · Live Search' : ''
            }...`
          );
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

      const finalCount =
        stage === 'prelims_mcq' ? mergeUniquePrelims().length : mergeUniqueMains().length;
      if (abortRef.current) {
        onNotify(`Stopped generation. Kept ${finalCount} generated items for review.`);
      } else {
        onNotify(
          `Generated ${finalCount} ${
            stage === 'mains_qcab' ? 'UPSC Mains QCAB prompts' : 'UPSC Prelims MCQs'
          } ready for review.`
        );
      }
    } catch (err) {
      if (!abortRef.current) {
        onNotify(err instanceof Error ? err.message : 'AI generation failed.', 'error');
      }
    } finally {
      abortControllerRef.current = null;
      setGenerating(false);
      setBatchStatus('');
    }
  };

  const handleRegenerateSingle = async (idx: number) => {
    setRegeneratingIndex(idx);
    try {
      const existingConcepts =
        stage === 'prelims_mcq'
          ? prelimsItems.map((q) => q.conceptTitle || q.prompt.slice(0, 70))
          : mainsItems.map((m) => m.conceptTitle || m.prompt.slice(0, 70));

      const data = await fetchBatch({
        count: 1,
        startNumber: idx + 1,
        excludeConcepts: existingConcepts.slice(0, 45),
      });

      if (stage === 'prelims_mcq' && data.questions?.[0]) {
        const replacement = data.questions[0];
        setPrelimsItems((prev) => prev.map((item, i) => (i === idx ? replacement : item)));
        onNotify(`Regenerated Question #${idx + 1}.`);
      } else if (stage === 'mains_qcab' && data.mainsPrompts?.[0]) {
        const replacement = { ...data.mainsPrompts[0], number: idx + 1 };
        setMainsItems((prev) => prev.map((item, i) => (i === idx ? replacement : item)));
        onNotify(`Regenerated Mains Prompt #${idx + 1}.`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Single-question regenerate failed.', 'error');
    } finally {
      setRegeneratingIndex(null);
    }
  };

  const handlePublish = async () => {
    const count = stage === 'prelims_mcq' ? prelimsItems.length : mainsItems.length;
    if (count === 0) {
      onNotify('Generate at least 1 question before publishing.', 'error');
      return;
    }

    setPublishing(true);
    try {
      const durationMinutes =
        stage === 'mains_qcab'
          ? Math.max(
              15,
              Math.min(
                240,
                mainsItems.reduce((sum, item) => sum + (item.suggestedMinutes || 9), 0)
              )
            )
          : Math.max(
              10,
              Math.min(180, Math.round(prelimsItems.length * (isCsatSelected ? 1.5 : 1.2)))
            );

      const finalTitle = suggestedTitle.slice(0, 140);
      await saveUpscTestNode({
        parentId: categoryNode.id,
        title: finalTitle,
        description:
          stage === 'mains_qcab'
            ? `UPSC Mains QCAB Practice (${count} prompts) · ${selectedSubjects.join(', ')}`
            : `2026 UPSC Prelims ${selectedSubjects.join(', ')} (${count} MCQs · +${defaultPositive}/-${defaultNegative})`,
        sectionTag:
          selectedSubjects.length === 1
            ? selectedSubjects[0]
            : stage === 'mains_qcab'
            ? 'Mains QCAB'
            : 'General Studies',
        testStage: stage,
        isLiveWindow,
        durationMinutes,
        marksPerCorrect: defaultPositive,
        negativeMarks: defaultNegative,
        isFree,
        isPublished: true,
        sortOrder: existingTestsCount + 1,
        questions: stage === 'prelims_mcq' ? prelimsItems : [],
        mainsPrompts: stage === 'mains_qcab' ? mainsItems : undefined,
      });

      onPublished(finalTitle, count, stage);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not publish test to category.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const generatedCount = stage === 'prelims_mcq' ? prelimsItems.length : mainsItems.length;
  const pct =
    progressTotal > 0 ? Math.min(100, Math.round((progressDone / progressTotal) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="AI UPSC Test Generator"
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Top Charcoal & Yellow Header */}
        <div className="bg-[#0F172A] text-white px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FACC15] shrink-0" />
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
                AI UPSC Test Generator
              </h2>
            </div>
            <p className="text-xs text-slate-300 truncate mt-0.5">
              Target Section: <strong className="text-[#FACC15]">{examLabel}</strong> →{' '}
              <strong>{categoryNode.title}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              abortRef.current = true;
              onClose();
            }}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Close AI generator"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Config Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Stage, Title, Subjects, Topic */}
            <div className="lg:col-span-7 space-y-4">
              {/* Stage Switcher */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleStageSwitch('prelims_mcq')}
                  className={`px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    stage === 'prelims_mcq'
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <p className="text-xs font-extrabold">Prelims MCQ Paper</p>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    Multi-statement, pair-matching &amp; OMR-ready
                  </p>
                </button>
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => handleStageSwitch('mains_qcab')}
                  className={`px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    stage === 'mains_qcab'
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <p className="text-xs font-extrabold">Mains QCAB Paper</p>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    10M / 15M prompts, word limits &amp; model structure
                  </p>
                </button>
              </div>

              {/* Test Title */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Test Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={suggestedTitle}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#EAB308]"
                />
              </div>

              {/* Subject Chips */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Subjects Included ({selectedSubjects.length} selected)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSubjects(
                        selectedSubjects.length === UPSC_SUBJECT_CHIPS.length
                          ? ['Polity']
                          : [...UPSC_SUBJECT_CHIPS]
                      )
                    }
                    className="text-[11px] font-bold text-amber-700 dark:text-[#FACC15] hover:underline cursor-pointer"
                  >
                    {selectedSubjects.length === UPSC_SUBJECT_CHIPS.length
                      ? 'Reset to 1'
                      : 'Select All GS'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {UPSC_SUBJECT_CHIPS.map((sub) => {
                    const active = selectedSubjects.includes(sub);
                    return (
                      <button
                        key={sub}
                        type="button"
                        disabled={generating}
                        onClick={() => toggleSubject(sub)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#FEF9C3] dark:bg-amber-500/20 text-[#0F172A] dark:text-[#FACC15] border-[#EAB308]'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {active && <Check className="w-3 h-3 inline mr-1" />}
                        {sub}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Topic Prompt */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Custom Topic / Current Affairs Focus (Optional)
                </label>
                <input
                  type="text"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="e.g., Union Budget 2026-27, Article 200 Governor Powers, RBI Monetary Policy, National Parks"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#EAB308]"
                />
              </div>
            </div>

            {/* Right: Count, Difficulty, Model Toggle, Grounding Toggle */}
            <div className="lg:col-span-5 space-y-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-4">
              {/* Question Count */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {stage === 'mains_qcab' ? 'Number of Mains Prompts' : 'Number of Questions'}
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Auto-chunked safely
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(stage === 'mains_qcab' ? MAINS_COUNT_PRESETS : PRELIMS_COUNT_PRESETS).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={generating}
                        onClick={() => setQuestionCount(preset)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold border cursor-pointer ${
                          questionCount === preset
                            ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {preset}
                      </button>
                    )
                  )}
                  <input
                    type="number"
                    min={1}
                    max={stage === 'mains_qcab' ? 30 : 100}
                    value={questionCount}
                    onChange={(e) =>
                      setQuestionCount(
                        Math.max(
                          1,
                          Math.min(stage === 'mains_qcab' ? 30 : 100, Number(e.target.value) || 1)
                        )
                      )
                    }
                    aria-label="Custom question count"
                    className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-center text-[#0F172A] dark:text-white"
                  />
                </div>
              </div>

              {/* Difficulty Mix */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Difficulty Mix
                </label>
                <select
                  value={difficulty}
                  disabled={generating}
                  onChange={(e) =>
                    setDifficulty(
                      e.target.value as 'balanced' | 'ncert_foundation' | 'hard_elimination'
                    )
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#0F172A] dark:text-white"
                >
                  <option value="balanced">Balanced 2026 UPSC Mix (Recommended)</option>
                  <option value="ncert_foundation">NCERT Foundation &amp; Conceptual</option>
                  <option value="hard_elimination">Hard Elimination &amp; Examiner Traps</option>
                </select>
              </div>

              {/* Gemini Model Selector */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  AI Model Engine
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => setModel('gemini-2.5-flash')}
                    className={`px-2.5 py-2 rounded-xl border text-left cursor-pointer ${
                      model === 'gemini-2.5-flash'
                        ? 'bg-[#FEF9C3] dark:bg-amber-500/20 border-[#EAB308] text-[#0F172A] dark:text-[#FACC15]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <p className="text-[11px] font-mono font-extrabold">Gemini 4 Balanced</p>
                    <p className="text-[10px] opacity-80">Fast · 25–100 Q mocks</p>
                  </button>
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => setModel('gemini-2.5-pro')}
                    className={`px-2.5 py-2 rounded-xl border text-left cursor-pointer ${
                      model === 'gemini-2.5-pro'
                        ? 'bg-[#FEF9C3] dark:bg-amber-500/20 border-[#EAB308] text-[#0F172A] dark:text-[#FACC15]'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <p className="text-[11px] font-mono font-extrabold">Gemini 4 Deep</p>
                    <p className="text-[10px] opacity-80">Deep · Hard / Mains</p>
                  </button>
                </div>
              </div>

              {/* Live 2026 Current Affairs Grounding + Access Toggles */}
              <div className="space-y-2 pt-1">
                <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useLiveSearch}
                    disabled={generating}
                    onChange={(e) => setUseLiveSearch(e.target.checked)}
                    className="mt-0.5 accent-[#0F172A]"
                  />
                  <div className="text-xs">
                    <p className="font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-[#EAB308]" />
                      Live 2026 Current Affairs (Google Search)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Grounds questions in recent 2025–2026 India policy, PIB, RBI &amp; SC updates.
                    </p>
                  </div>
                </label>

                <div className="flex flex-wrap items-center gap-4 px-1 text-xs">
                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isFree}
                      onChange={(e) => setIsFree(e.target.checked)}
                      className="accent-[#0F172A]"
                    />
                    Free for all students
                  </label>
                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isLiveWindow}
                      onChange={(e) => setIsLiveWindow(e.target.checked)}
                      className="accent-[#0F172A]"
                    />
                    Strict Live Window (no pause)
                  </label>
                </div>
              </div>

              {/* Generate Action Button */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void handleGenerate()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 text-[#0F172A] text-xs sm:text-sm font-extrabold cursor-pointer shadow-xs"
                >
                  {generating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Generating...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Generate {questionCount}{' '}
                      {stage === 'mains_qcab' ? 'Mains Prompts' : 'Prelims MCQs'}
                    </>
                  )}
                </button>
                {generating && (
                  <button
                    type="button"
                    onClick={() => {
                      abortRef.current = true;
                      abortControllerRef.current?.abort();
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    Stop
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Live Batch Progress Bar */}
          {generating && (
            <div className="rounded-xl border border-[#FACC15]/70 bg-[#FEFCE8] dark:bg-amber-950/30 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#0F172A] dark:text-[#FACC15]">
                  {batchStatus || 'Preparing UPSC paper...'}
                </span>
                <span className="font-mono font-bold tabular-nums text-[#0F172A] dark:text-white">
                  {progressDone}/{progressTotal} ({pct}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-amber-200/70 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-[#0F172A] dark:bg-[#FACC15] transition-all duration-300"
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
              </div>
            </div>
          )}

          {/* Grounding Sources Strip */}
          {groundingSources.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-2.5 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-bold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1">
                <Globe className="w-3.5 h-3.5 text-[#EAB308]" />
                Search Grounded Sources:
              </span>
              {groundingSources.slice(0, 5).map((src, i) => (
                <a
                  key={`${src.uri}-${i}`}
                  href={src.uri || '#'}
                  target="_blank"
                  rel="noreferrer"
                  className="text-amber-800 dark:text-[#FACC15] hover:underline truncate max-w-[200px]"
                >
                  {src.title || src.uri}
                </a>
              ))}
            </div>
          )}

          {/* Instant Preview & Inline Editor List */}
          {generatedCount > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#EAB308]" />
                  <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                    Generated Preview ({generatedCount}{' '}
                    {stage === 'mains_qcab' ? 'Mains Prompts' : 'Prelims MCQs'})
                  </h3>
                  {usedModelLabel && (
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      · {usedModelLabel}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Review, edit inline, or regenerate any single item before publishing.
                </p>
              </div>

              {/* PRELIMS PREVIEW CARDS */}
              {stage === 'prelims_mcq' && (
                <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                  {prelimsItems.map((q, idx) => {
                    const isEditing = editingIndex === idx;
                    const isRegen = regeneratingIndex === idx;
                    return (
                      <div
                        key={q.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                            <span className="font-extrabold text-[#0F172A] dark:text-[#FACC15]">
                              Q{idx + 1}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-sans font-bold text-slate-700 dark:text-slate-200">
                              {q.topic}
                            </span>
                            {q.difficulty && (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="uppercase text-slate-500 dark:text-slate-400">
                                  {q.difficulty}
                                </span>
                              </>
                            )}
                            {q.conceptTitle && (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="font-sans text-slate-500 dark:text-slate-400">
                                  {q.conceptTitle}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isRegen || generating}
                              onClick={() => void handleRegenerateSingle(idx)}
                              title="Regenerate this single question"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#EAB308] cursor-pointer disabled:opacity-50"
                            >
                              {isRegen ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              Regenerate
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingIndex(isEditing ? null : idx)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#EAB308] cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              {isEditing ? 'Done' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPrelimsItems((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              aria-label="Remove question"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-2.5 pt-1">
                            <textarea
                              rows={2}
                              value={q.prompt}
                              onChange={(e) =>
                                setPrelimsItems((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, prompt: e.target.value } : item
                                  )
                                )
                              }
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {q.options.map((opt, oi) => (
                                <div key={oi} className="flex items-center gap-1.5">
                                  <input
                                    type="radio"
                                    name={`correct_${idx}`}
                                    checked={q.correctIndex === oi}
                                    onChange={() =>
                                      setPrelimsItems((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, correctIndex: oi } : item
                                        )
                                      )
                                    }
                                  />
                                  <input
                                    type="text"
                                    value={opt}
                                    onChange={(e) =>
                                      setPrelimsItems((prev) =>
                                        prev.map((item, i) => {
                                          if (i !== idx) return item;
                                          const nextOpts = [...item.options] as [
                                            string,
                                            string,
                                            string,
                                            string,
                                          ];
                                          nextOpts[oi] = e.target.value;
                                          return { ...item, options: nextOpts };
                                        })
                                      )
                                    }
                                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                                  />
                                </div>
                              ))}
                            </div>
                            <textarea
                              rows={2}
                              value={q.explanation}
                              onChange={(e) =>
                                setPrelimsItems((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, explanation: e.target.value } : item
                                  )
                                )
                              }
                              placeholder="Detailed explanation"
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                            />
                          </div>
                        ) : (
                          <>
                            {Array.isArray(q.statements) && q.statements.length > 0 && (
                              <div className="pl-3 border-l-2 border-slate-300 dark:border-slate-700 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                                {q.statements.map((st, si) => (
                                  <p key={si}>{st}</p>
                                ))}
                              </div>
                            )}
                            <p className="text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-white">
                              {q.prompt}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                              {q.options.map((opt, oi) => (
                                <div
                                  key={oi}
                                  className={`px-2.5 py-1.5 rounded-lg border ${
                                    q.correctIndex === oi
                                      ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-bold'
                                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="font-mono font-bold mr-1.5">
                                    ({['A', 'B', 'C', 'D'][oi]})
                                  </span>
                                  {opt}
                                </div>
                              ))}
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                              <strong className="text-slate-800 dark:text-slate-200">
                                Explanation:
                              </strong>{' '}
                              {q.explanation}
                              {q.sourceReference ? ` · Ref: ${q.sourceReference}` : ''}
                            </p>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* MAINS QCAB PREVIEW CARDS */}
              {stage === 'mains_qcab' && (
                <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                  {mainsItems.map((m, idx) => {
                    const isEditing = editingIndex === idx;
                    const isRegen = regeneratingIndex === idx;
                    return (
                      <div
                        key={m.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                            <span className="font-extrabold text-[#0F172A] dark:text-[#FACC15]">
                              Q{idx + 1} · {m.marks}M
                            </span>
                            <span className="text-slate-400">·</span>
                            <span>~{m.suggestedWords} words</span>
                            <span className="text-slate-400">·</span>
                            <span>~{m.suggestedMinutes} mins</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-sans font-bold text-amber-700 dark:text-[#FACC15]">
                              {m.directiveKeyword}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-sans text-slate-500 dark:text-slate-400">
                              {m.paper}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isRegen || generating}
                              onClick={() => void handleRegenerateSingle(idx)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#EAB308] cursor-pointer disabled:opacity-50"
                            >
                              {isRegen ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              Regenerate
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingIndex(isEditing ? null : idx)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#EAB308] cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              {isEditing ? 'Done' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setMainsItems((prev) =>
                                  prev
                                    .filter((_, i) => i !== idx)
                                    .map((it, i) => ({ ...it, number: i + 1 }))
                                )
                              }
                              className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              aria-label="Remove Mains prompt"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-2">
                            <textarea
                              rows={3}
                              value={m.prompt}
                              onChange={(e) =>
                                setMainsItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, prompt: e.target.value } : it
                                  )
                                )
                              }
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                            />
                            <textarea
                              rows={3}
                              value={m.modelApproach.join('\n')}
                              onChange={(e) =>
                                setMainsItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? {
                                          ...it,
                                          modelApproach: e.target.value
                                            .split('\n')
                                            .map((line) => line.trim())
                                            .filter(Boolean),
                                        }
                                      : it
                                  )
                                )
                              }
                              placeholder="One model structure bullet per line"
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-[#0F172A] dark:text-white"
                            />
                          </div>
                        ) : (
                          <>
                            <p className="text-xs sm:text-sm font-serif font-bold text-[#0F172A] dark:text-white leading-relaxed">
                              {m.prompt}
                            </p>
                            {m.modelApproach.length > 0 && (
                              <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                                {m.modelApproach.map((bullet, bi) => (
                                  <li key={bi} className="flex items-start gap-1.5">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                    <span>{bullet}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer: Publish Test to Category */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
            {generatedCount > 0
              ? `${generatedCount} ${
                  stage === 'mains_qcab' ? 'QCAB prompts' : 'MCQs'
                } ready · Publishes directly into "${categoryNode.title}"`
              : 'Configure options above and click Generate to preview questions.'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                abortRef.current = true;
                onClose();
              }}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={generatedCount === 0 || generating || publishing}
              onClick={() => void handlePublish()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs sm:text-sm font-extrabold disabled:opacity-40 cursor-pointer shadow-xs"
            >
              {publishing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Publishing...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  Publish Test to Category
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
