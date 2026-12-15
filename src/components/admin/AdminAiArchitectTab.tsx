import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  ExternalLink,
  FolderPlus,
  Globe,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  AI_EXAM_PRESETS,
  appendAiQuestionsToExistingTarget,
  auditAiGeneratedTest,
  generateAiStudioBatch,
  generateAiStudioBlueprint,
  publishAiStudioTestToExamTree,
  regenerateSingleAiQuestion,
  type AiExamPreset,
} from '../../lib/aiStudioService';
import {
  bulkApproveTestQuestions,
  deleteQuestionFromTest,
  fetchQuestionsForTest,
  saveAiArchitectTestBundle,
  updateQuestionReviewItem,
  type AiArchitectBlueprint,
} from '../../lib/platformService';
import type {
  AiStudioAuditReport,
  AiStudioBlueprint,
  AiStudioDifficultyProfile,
  AiStudioGeneratedQuestion,
  AiStudioReasoningDepth,
  AiStudioStage,
  Exam,
  GeneratedDraftQuestion,
  MainsPromptItem,
  MockTest,
  QuestionType,
  TestQuestion,
  UpscTreeNode,
} from '../../types/platform';

interface AdminAiArchitectTabProps {
  exams: Exam[];
  tests: MockTest[];
  upscNodes?: UpscTreeNode[];
  initialCommand?: string;
  onClearInitialCommand?: () => void;
  onOpenQuestionBankForTest: (testId: string) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const QUESTION_FORMAT_OPTIONS: Array<{
  id: QuestionType;
  label: string;
  hint: string;
}> = [
  { id: 'single_mcq', label: 'Single MCQ', hint: 'Standard 4-option conceptual or numerical' },
  {
    id: 'multi_statement',
    label: 'Multi-Statement',
    hint: 'UPSC 2025–26 "How many statements?" / Statement-I & II',
  },
  { id: 'pair_matching', label: 'Pair Matching', hint: 'Match List-I / List-II or How many pairs' },
  { id: 'assertion_reason', label: 'Assertion–Reason', hint: 'Assertion (A) & Reason (R) logic' },
  { id: 'passage_set', label: 'Passage / DI / Puzzle', hint: 'CSAT RC, Banking DI Caselet, Puzzles' },
];

const FORMAT_LABELS: Record<QuestionType, string> = {
  single_mcq: 'Single MCQ',
  multi_statement: 'Multi-Statement',
  pair_matching: 'Pair Matching',
  assertion_reason: 'Assertion–Reason',
  passage_set: 'Passage / Set',
};

const COUNT_PRESETS = [5, 10, 15, 20, 25, 30, 50, 100] as const;
const MAINS_COUNT_PRESETS = [3, 5, 8, 10, 15, 20] as const;

export function AdminAiArchitectTab({
  exams,
  tests,
  upscNodes = [],
  initialCommand,
  onClearInitialCommand,
  onOpenQuestionBankForTest,
  onNotify,
}: AdminAiArchitectTabProps) {
  const [studioTab, setStudioTab] = useState<'full_test' | 'append_existing' | 'review'>('full_test');

  // --- Mode 1: Full Test Generator State ---
  const [selectedPresetId, setSelectedPresetId] = useState<string>(AI_EXAM_PRESETS[0].id);
  const [command, setCommand] = useState<string>(
    initialCommand || AI_EXAM_PRESETS[0].defaultCommand
  );
  const [stage, setStage] = useState<AiStudioStage>('prelims_mcq');
  const [targetCount, setTargetCount] = useState<number>(20);
  const [questionFormats, setQuestionFormats] = useState<QuestionType[]>([
    'multi_statement',
    'pair_matching',
    'assertion_reason',
    'single_mcq',
  ]);
  const [difficultyProfile, setDifficultyProfile] =
    useState<AiStudioDifficultyProfile>('balanced_trend');
  const [reasoningDepth, setReasoningDepth] = useState<AiStudioReasoningDepth>('balanced');
  const [useSearchGrounding, setUseSearchGrounding] = useState<boolean>(true);

  const [planning, setPlanning] = useState(false);
  const [blueprint, setBlueprint] = useState<AiStudioBlueprint | null>(null);
  const [generating, setGenerating] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [progressCounts, setProgressCounts] = useState({ generated: 0, target: 0 });
  const [generatedQuestions, setGeneratedQuestions] = useState<AiStudioGeneratedQuestion[]>([]);
  const [generatedMains, setGeneratedMains] = useState<MainsPromptItem[]>([]);
  const [groundingSources, setGroundingSources] = useState<Array<{ title: string; uri: string }>>(
    []
  );

  // Per-question inline editing, AI regen & Audit state
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [regeneratingIdx, setRegeneratingIdx] = useState<number | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditReport, setAuditReport] = useState<AiStudioAuditReport | null>(null);

  // Publish target state
  const [targetCategoryId, setTargetCategoryId] = useState<string>('');
  const [publishingTree, setPublishingTree] = useState(false);
  const [savingBundle, setSavingBundle] = useState(false);

  const stopRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // --- Mode 2: Add Questions to Existing Test State ---
  const [appendTargetKind, setAppendTargetKind] = useState<'upsc_node' | 'mock_test'>('upsc_node');
  const [appendTargetId, setAppendTargetId] = useState<string>('');
  const [appendTopic, setAppendTopic] = useState<string>('');
  const [appendCount, setAppendCount] = useState<number>(10);
  const [appendFormats, setAppendFormats] = useState<QuestionType[]>([
    'multi_statement',
    'single_mcq',
    'pair_matching',
  ]);
  const [appendDifficulty, setAppendDifficulty] =
    useState<AiStudioDifficultyProfile>('balanced_trend');
  const [appendUseSearch, setAppendUseSearch] = useState<boolean>(true);
  const [appendGenerating, setAppendGenerating] = useState(false);
  const [appendGenerated, setAppendGenerated] = useState<AiStudioGeneratedQuestion[]>([]);
  const [appendSaving, setAppendSaving] = useState(false);
  const [appendRegenIdx, setAppendRegenIdx] = useState<number | null>(null);

  // --- Mode 3: Draft Quality Gate & Review State ---
  const [reviewTestId, setReviewTestId] = useState<string>('');
  const [reviewQuestions, setReviewQuestions] = useState<TestQuestion[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [activeReviewIdx, setActiveReviewIdx] = useState(0);
  const [savingItem, setSavingItem] = useState(false);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [editPrompt, setEditPrompt] = useState('');
  const [editOptions, setEditOptions] = useState<[string, string, string, string]>([
    '',
    '',
    '',
    '',
  ]);
  const [editCorrectIndex, setEditCorrectIndex] = useState(0);
  const [editExplanation, setEditExplanation] = useState('');
  const [editShortcutTip, setEditShortcutTip] = useState('');

  useEffect(() => {
    if (initialCommand) {
      setStudioTab('full_test');
      setCommand(initialCommand);
      onClearInitialCommand?.();
    }
  }, [initialCommand, onClearInitialCommand]);

  // Build readable breadcrumbs for Exam Tree folders & tests
  const nodesById = useMemo(() => new Map(upscNodes.map((n) => [n.id, n])), [upscNodes]);

  const buildNodeBreadcrumb = useCallback(
    (node: UpscTreeNode): string => {
      const parts: string[] = [node.title];
      let cur = node.parentId ? nodesById.get(node.parentId) : undefined;
      let guard = 0;
      while (cur && guard < 6) {
        parts.unshift(cur.title);
        cur = cur.parentId ? nodesById.get(cur.parentId) : undefined;
        guard += 1;
      }
      return parts.join(' › ');
    },
    [nodesById]
  );

  const treeCategoryOptions = useMemo(() => {
    return upscNodes
      .filter((n) => n.nodeType === 'category')
      .map((n) => ({
        node: n,
        label: buildNodeBreadcrumb(n),
        siblingsCount: upscNodes.filter((c) => c.nodeType === 'test' && c.parentId === n.id).length,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [upscNodes, buildNodeBreadcrumb]);

  const treeTestOptions = useMemo(() => {
    return upscNodes
      .filter((n) => n.nodeType === 'test' && n.testStage !== 'mains_qcab')
      .map((n) => ({
        node: n,
        label: buildNodeBreadcrumb(n),
        qCount: Array.isArray(n.questions) ? n.questions.length : 0,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [upscNodes, buildNodeBreadcrumb]);

  useEffect(() => {
    if (!targetCategoryId && treeCategoryOptions.length > 0) {
      setTargetCategoryId(treeCategoryOptions[0].node.id);
    }
  }, [targetCategoryId, treeCategoryOptions]);

  useEffect(() => {
    if (appendTargetKind === 'upsc_node') {
      if (
        treeTestOptions.length > 0 &&
        !treeTestOptions.some((t) => t.node.id === appendTargetId)
      ) {
        setAppendTargetId(treeTestOptions[0].node.id);
      }
    } else if (tests.length > 0 && !tests.some((t) => t.id === appendTargetId)) {
      setAppendTargetId(tests[0].id);
    }
  }, [appendTargetKind, treeTestOptions, tests, appendTargetId]);

  const sortedTestsForReview = useMemo(
    () => [...tests].sort((a, b) => Number(a.isPublished) - Number(b.isPublished)),
    [tests]
  );

  useEffect(() => {
    if (!reviewTestId && sortedTestsForReview.length > 0) {
      setReviewTestId(sortedTestsForReview[0].id);
    }
  }, [reviewTestId, sortedTestsForReview]);

  const loadReviewTest = useCallback(
    async (testId: string) => {
      const target = tests.find((t) => t.id === testId);
      if (!target) {
        setReviewQuestions([]);
        return;
      }
      setReviewLoading(true);
      try {
        const list = await fetchQuestionsForTest(target, true);
        setReviewQuestions(list);
        setActiveReviewIdx(0);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Failed to load questions.', 'error');
      } finally {
        setReviewLoading(false);
      }
    },
    [tests, onNotify]
  );

  useEffect(() => {
    if (studioTab === 'review' && reviewTestId) {
      void loadReviewTest(reviewTestId);
    }
  }, [studioTab, reviewTestId, loadReviewTest]);

  const activeReviewQuestion = reviewQuestions[activeReviewIdx] || null;

  useEffect(() => {
    if (!activeReviewQuestion) return;
    setEditPrompt(activeReviewQuestion.prompt);
    setEditOptions([...activeReviewQuestion.options] as [string, string, string, string]);
    setEditCorrectIndex(activeReviewQuestion.correctIndex);
    setEditExplanation(activeReviewQuestion.explanation);
    setEditShortcutTip(activeReviewQuestion.shortcutTip || '');
  }, [activeReviewQuestion]);

  const applyPreset = (preset: AiExamPreset) => {
    setSelectedPresetId(preset.id);
    setCommand(preset.defaultCommand);
    setStage(preset.stage);
    setTargetCount(preset.defaultCount);
    setQuestionFormats([...preset.defaultFormats]);
    setBlueprint(null);
    setGeneratedQuestions([]);
    setGeneratedMains([]);
    setAuditReport(null);
  };

  const toggleFormat = (
    fmt: QuestionType,
    list: QuestionType[],
    setter: (next: QuestionType[]) => void
  ) => {
    if (list.includes(fmt)) {
      if (list.length > 1) setter(list.filter((f) => f !== fmt));
    } else {
      setter([...list, fmt]);
    }
  };

  // --- Mode 1 Handlers ---
  const handlePlanBlueprint = async () => {
    if (!command.trim()) return;
    setPlanning(true);
    setGeneratedQuestions([]);
    setGeneratedMains([]);
    setAuditReport(null);
    setEditingIdx(null);
    try {
      const bp = await generateAiStudioBlueprint({
        command: command.trim(),
        presetId: selectedPresetId,
        stage,
        targetCount,
        questionFormats,
        difficultyProfile,
        useSearchGrounding,
      });
      setBlueprint(bp);
      setGroundingSources(bp.groundingSources || []);
      onNotify(
        `Blueprint ready: ${bp.testTitle} (${bp.sections.length} sections, ${bp.totalQuestions} items).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Blueprint generation failed.', 'error');
    } finally {
      setPlanning(false);
    }
  };

  const handleGenerateFullTest = async () => {
    if (!blueprint) return;
    stopRef.current = false;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setGenerating(true);
    setGeneratedQuestions([]);
    setGeneratedMains([]);
    setAuditReport(null);
    setEditingIdx(null);

    const isMains = blueprint.stage === 'mains_qcab';
    const totalTarget = blueprint.sections.reduce((sum, s) => sum + s.questionCount, 0);
    setProgressCounts({ generated: 0, target: totalTarget });
    setProgressMsg('Launching fast parallel generation...');

    const excludeConcepts: string[] = [];
    const allSources = [...(blueprint.groundingSources || [])];

    interface StudioTask {
      slotIndex: number;
      sectionName: string;
      topics: string[];
      questionFormats: QuestionType[];
      batchCount: number;
      startNumber: number;
    }

    const maxPerCall = isMains ? 6 : 20;
    const tasks: StudioTask[] = [];
    let runningStart = 1;

    blueprint.sections.forEach((sec) => {
      const formats =
        sec.questionTypes && sec.questionTypes.length > 0 ? sec.questionTypes : questionFormats;
      let doneInSec = 0;
      let chunkIdx = 0;
      while (doneInSec < sec.questionCount) {
        const batchCount = Math.min(maxPerCall, sec.questionCount - doneInSec);
        const rotatedTopics =
          sec.topics.length > 1
            ? [
                ...sec.topics.slice(chunkIdx % sec.topics.length),
                ...sec.topics.slice(0, chunkIdx % sec.topics.length),
              ]
            : sec.topics;
        tasks.push({
          slotIndex: tasks.length,
          sectionName: sec.name,
          topics: rotatedTopics,
          questionFormats: formats,
          batchCount,
          startNumber: runningStart,
        });
        runningStart += batchCount;
        doneInSec += batchCount;
        chunkIdx += 1;
      }
    });

    const mcqSlots: AiStudioGeneratedQuestion[][] = Array.from({ length: tasks.length }, () => []);
    const mainsSlots: MainsPromptItem[][] = Array.from({ length: tasks.length }, () => []);
    let completedTasks = 0;
    let nextIdx = 0;
    const workerCount = Math.min(3, Math.max(1, tasks.length));

    const flattenUniqueMcq = (): AiStudioGeneratedQuestion[] => {
      const out: AiStudioGeneratedQuestion[] = [];
      const seen = new Set<string>();
      for (const slot of mcqSlots) {
        for (const q of slot) {
          const key = (q.prompt || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
          if (!key || seen.has(key)) continue;
          seen.add(key);
          out.push(q);
        }
      }
      return out;
    };

    const flattenUniqueMains = (): MainsPromptItem[] => {
      const out: MainsPromptItem[] = [];
      const seen = new Set<string>();
      for (const slot of mainsSlots) {
        for (const p of slot) {
          const key = (p.prompt || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
          if (!key || seen.has(key)) continue;
          seen.add(key);
          out.push({ ...p, number: out.length + 1 });
        }
      }
      return out;
    };

    if (tasks.length > 1) {
      setProgressMsg(
        `Generating ${tasks.length} batches in parallel (${workerCount}× speed)${
          blueprint.useSearchGrounding ? ' · Live 2025–26 Web Grounding' : ''
        }...`
      );
    }

    try {
      const runWorker = async () => {
        while (true) {
          if (stopRef.current) return;
          const myIdx = nextIdx;
          if (myIdx >= tasks.length) return;
          nextIdx += 1;
          const task = tasks[myIdx];

          let res;
          try {
            res = await generateAiStudioBatch({
              blueprint,
              sectionName: task.sectionName,
              topics: task.topics,
              questionFormats: task.questionFormats,
              count: task.batchCount,
              startNumber: task.startNumber,
              reasoningDepth,
              excludeConcepts: excludeConcepts.slice(-45),
              signal: controller.signal,
            });
          } catch (batchErr) {
            if (
              stopRef.current ||
              (batchErr instanceof DOMException && batchErr.name === 'AbortError')
            ) {
              return;
            }
            throw batchErr;
          }

          if (res.groundingSources.length > 0) {
            for (const src of res.groundingSources) {
              if (!allSources.some((x) => x.uri === src.uri)) {
                allSources.push(src);
              }
            }
            setGroundingSources(allSources.slice(0, 12));
          }

          completedTasks += 1;
          if (isMains) {
            mainsSlots[task.slotIndex] = res.mainsPrompts;
            res.mainsPrompts.forEach((p) =>
              excludeConcepts.push(p.conceptTitle || p.prompt.slice(0, 70))
            );
            const merged = flattenUniqueMains();
            setGeneratedMains(merged);
            setProgressCounts({ generated: merged.length, target: totalTarget });
          } else {
            mcqSlots[task.slotIndex] = res.questions;
            res.questions.forEach((q) =>
              excludeConcepts.push(q.conceptTitle || q.prompt.slice(0, 70))
            );
            const merged = flattenUniqueMcq();
            setGeneratedQuestions(merged);
            setProgressCounts({ generated: merged.length, target: totalTarget });
          }

          setProgressMsg(
            `Completed ${completedTasks}/${tasks.length} batches (${task.sectionName})${
              blueprint.useSearchGrounding ? ' · Web Grounded' : ''
            }...`
          );
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

      const finalTotal = isMains ? flattenUniqueMains().length : flattenUniqueMcq().length;
      if (stopRef.current) {
        onNotify(`Stopped generation. Kept ${finalTotal} generated items for review.`);
      } else {
        onNotify(
          `Generated ${finalTotal} structured ${
            isMains ? 'Mains QCAB prompts' : 'latest-trend exam questions'
          }! Run AI Quality Audit or publish directly.`
        );
      }
    } catch (err) {
      if (!stopRef.current) {
        onNotify(err instanceof Error ? err.message : 'Question generation failed.', 'error');
      }
    } finally {
      abortControllerRef.current = null;
      setGenerating(false);
    }
  };

  const handleRegenerateOne = async (
    idx: number,
    instruction: string,
    opts?: { targetFormat?: QuestionType; targetDifficulty?: 1 | 2 | 3 }
  ) => {
    const targetQ = generatedQuestions[idx];
    if (!targetQ || !blueprint) return;
    setRegeneratingIdx(idx);
    try {
      const updated = await regenerateSingleAiQuestion({
        examLabel: `${blueprint.organizationTitle} ${blueprint.subExamTitle}`,
        question: targetQ,
        instruction,
        targetFormat: opts?.targetFormat,
        targetDifficulty: opts?.targetDifficulty,
        useSearchGrounding: blueprint.useSearchGrounding,
      });
      setGeneratedQuestions((prev) =>
        prev.map((item, i) => (i === idx ? { ...updated, id: item.id } : item))
      );
      onNotify(`Q${idx + 1} upgraded with AI.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Regeneration failed.', 'error');
    } finally {
      setRegeneratingIdx(null);
    }
  };

  const handleRunQualityAudit = async () => {
    if (!blueprint || generatedQuestions.length === 0) return;
    setAuditing(true);
    try {
      const report = await auditAiGeneratedTest({
        examLabel: `${blueprint.organizationTitle} ${blueprint.subExamTitle}`,
        testTitle: blueprint.testTitle,
        questions: generatedQuestions,
      });
      setAuditReport(report);
      const avgScore = Math.round(
        (report.structureScore + report.trendAlignmentScore + report.factualIntegrityScore) / 3
      );
      onNotify(
        `AI Quality Audit complete: ${avgScore}/100 avg score (${report.issues.length} suggestions).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Quality audit failed.', 'error');
    } finally {
      setAuditing(false);
    }
  };

  const handlePublishToExamTree = async () => {
    if (!blueprint || !targetCategoryId) {
      onNotify('Select an Exam Tree section folder first.', 'error');
      return;
    }
    const isMains = blueprint.stage === 'mains_qcab';
    if (isMains ? generatedMains.length === 0 : generatedQuestions.length === 0) {
      onNotify('Generate questions before publishing.', 'error');
      return;
    }
    const catInfo = treeCategoryOptions.find((c) => c.node.id === targetCategoryId);
    setPublishingTree(true);
    try {
      await publishAiStudioTestToExamTree({
        categoryNodeId: targetCategoryId,
        existingSiblingsCount: catInfo?.siblingsCount || 0,
        blueprint,
        questions: generatedQuestions,
        mainsPrompts: generatedMains,
      });
      onNotify(
        `Published "${blueprint.testTitle}" directly into ${catInfo?.label || 'Exam Tree'}! Students can see it immediately.`
      );
      setGeneratedQuestions([]);
      setGeneratedMains([]);
      setBlueprint(null);
      setAuditReport(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to publish to Exam Tree.', 'error');
    } finally {
      setPublishingTree(false);
    }
  };

  const handleSaveToMockBank = async (publishImmediately: boolean) => {
    if (!blueprint || generatedQuestions.length === 0) return;
    setSavingBundle(true);
    try {
      const legacyBlueprint: AiArchitectBlueprint = {
        category: blueprint.category,
        categoryName: blueprint.categoryLabel,
        organizationName: blueprint.organizationTitle,
        subExamName: blueprint.subExamTitle,
        testTitle: blueprint.testTitle,
        testDescription: blueprint.rationale || blueprint.testTitle,
        testType: blueprint.testType,
        sectionLabel: blueprint.sections.map((s) => s.name).join(', ').slice(0, 80) || 'Mixed',
        totalQuestions: generatedQuestions.length,
        durationMinutes: blueprint.durationMinutes,
        positiveMarks: blueprint.positiveMarks,
        negativeMarks: blueprint.negativeMarks,
        allowSectionSwitching: blueprint.allowSectionSwitching,
        sectionalTimers: blueprint.sections.map((s) => ({
          section: s.name,
          durationMinutes: s.durationMinutes,
        })),
        topics: blueprint.sections.flatMap((s) => s.topics).slice(0, 12),
        questionFormats: blueprint.questionFormats || questionFormats,
        useSearchGrounding: blueprint.useSearchGrounding,
        isFreeSample: blueprint.isFreeSample,
        xpReward: Math.max(50, generatedQuestions.length * 10),
      };
      const draftQs: GeneratedDraftQuestion[] = generatedQuestions.map((q) => ({
        topic: q.topic || q.section || 'General',
        questionType: q.questionType || 'single_mcq',
        passageOrSetData: q.passageOrSetData,
        statements: q.statements,
        prompt: q.prompt,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        shortcutTip: q.shortcutTip,
        difficulty: q.difficulty,
        pyqTag: q.pyqTag,
      }));
      const saved = await saveAiArchitectTestBundle({
        blueprint: legacyBlueprint,
        questions: draftQs,
        publishImmediately,
        existingExams: exams,
      });
      onNotify(
        publishImmediately
          ? `Published "${blueprint.testTitle}" with ${saved.savedQuestions} live questions!`
          : `Saved "${blueprint.testTitle}" (${saved.savedQuestions} draft Qs) into Quality Gate.`
      );
      setReviewTestId(saved.testId);
      setGeneratedQuestions([]);
      setBlueprint(null);
      setAuditReport(null);
      if (!publishImmediately) {
        setStudioTab('review');
      } else {
        onOpenQuestionBankForTest(saved.testId);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save test bundle.', 'error');
    } finally {
      setSavingBundle(false);
    }
  };

  const handleDownloadJson = () => {
    if (!blueprint) return;
    const payload = {
      blueprint,
      questions: generatedQuestions,
      mainsPrompts: generatedMains,
      auditReport,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${blueprint.testTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- Mode 2: Append to Existing Test Handlers ---
  const selectedAppendUpscNode = useMemo(
    () =>
      appendTargetKind === 'upsc_node'
        ? treeTestOptions.find((t) => t.node.id === appendTargetId)?.node
        : undefined,
    [appendTargetKind, treeTestOptions, appendTargetId]
  );

  const selectedAppendMockTest = useMemo(
    () =>
      appendTargetKind === 'mock_test'
        ? tests.find((t) => t.id === appendTargetId)
        : undefined,
    [appendTargetKind, tests, appendTargetId]
  );

  const handleGenerateForAppend = async () => {
    const targetTitle =
      appendTargetKind === 'upsc_node'
        ? selectedAppendUpscNode?.title
        : selectedAppendMockTest?.title;
    if (!targetTitle) {
      onNotify('Select an existing test first.', 'error');
      return;
    }

    setAppendGenerating(true);
    setAppendGenerated([]);
    try {
      const syntheticBlueprint: AiStudioBlueprint = {
        examPresetId: 'custom_append',
        category: 'upsc_psc',
        categoryLabel: 'Competitive Exams',
        organizationTitle: 'Score Vault',
        subExamTitle: targetTitle,
        testTitle: targetTitle,
        stage: 'prelims_mcq',
        testType: 'full',
        totalQuestions: appendCount,
        durationMinutes: Math.max(10, Math.round(appendCount * 1.2)),
        positiveMarks: selectedAppendUpscNode?.marksPerCorrect ?? selectedAppendMockTest?.positiveMarks ?? 2,
        negativeMarks: selectedAppendUpscNode?.negativeMarks ?? selectedAppendMockTest?.negativeMarks ?? 0.66,
        allowSectionSwitching: true,
        isFreeSample: true,
        useSearchGrounding: appendUseSearch,
        difficultyProfile: appendDifficulty,
        difficultyMix: 'Balanced 2025-2026 competitive exam standard',
        questionFormats: appendFormats,
        trendNotes: [
          `Match the exact style, difficulty, and 2025-2026 competitive exam standard of "${targetTitle}".`,
        ],
        rationale: '',
        sections: [
          {
            name: appendTopic.trim() || selectedAppendUpscNode?.sectionTag || 'General Studies',
            questionCount: appendCount,
            durationMinutes: Math.max(10, Math.round(appendCount * 1.2)),
            topics: appendTopic
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            questionTypes: appendFormats,
          },
        ],
      };

      const existingPrompts =
        appendTargetKind === 'upsc_node' && selectedAppendUpscNode?.questions
          ? selectedAppendUpscNode.questions.slice(-30).map((q) => q.conceptTitle || q.prompt.slice(0, 70))
          : [];

      const collected: AiStudioGeneratedQuestion[] = [];
      let remaining = appendCount;
      while (remaining > 0) {
        const chunk = Math.min(15, remaining);
        const res = await generateAiStudioBatch({
          blueprint: syntheticBlueprint,
          sectionName: syntheticBlueprint.sections[0].name,
          topics:
            syntheticBlueprint.sections[0].topics.length > 0
              ? syntheticBlueprint.sections[0].topics
              : [targetTitle],
          questionFormats: appendFormats,
          count: chunk,
          startNumber: collected.length + 1,
          reasoningDepth: 'balanced',
          excludeConcepts: [...existingPrompts, ...collected.map((q) => q.conceptTitle || q.prompt.slice(0, 65))].slice(-45),
        });
        collected.push(...res.questions);
        setAppendGenerated([...collected]);
        remaining -= chunk;
      }
      onNotify(`Generated ${collected.length} new questions ready to append to "${targetTitle}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Generation failed.', 'error');
    } finally {
      setAppendGenerating(false);
    }
  };

  const handleCommitAppend = async () => {
    if (appendGenerated.length === 0) return;
    setAppendSaving(true);
    try {
      const added = await appendAiQuestionsToExistingTarget({
        targetType: appendTargetKind,
        upscTestNode: selectedAppendUpscNode,
        mockTest: selectedAppendMockTest,
        questions: appendGenerated,
      });
      onNotify(`Appended ${added} new structured questions directly into the selected test!`);
      setAppendGenerated([]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to append questions.', 'error');
    } finally {
      setAppendSaving(false);
    }
  };

  // --- Mode 3: Draft Quality Gate Handlers ---
  const handleSaveReviewQuestion = useCallback(
    async (statusOverride?: 'draft' | 'approved') => {
      if (!activeReviewQuestion) return;
      setSavingItem(true);
      try {
        const nextStatus = statusOverride ?? activeReviewQuestion.status ?? 'approved';
        await updateQuestionReviewItem(activeReviewQuestion.testId, activeReviewQuestion.id, {
          prompt: editPrompt.trim(),
          options: editOptions,
          correctIndex: editCorrectIndex,
          explanation: editExplanation.trim(),
          shortcutTip: editShortcutTip.trim(),
          status: nextStatus,
          isPublished: nextStatus === 'approved',
        });
        setReviewQuestions((prev) =>
          prev.map((q, idx) =>
            idx === activeReviewIdx
              ? {
                  ...q,
                  prompt: editPrompt.trim(),
                  options: [...editOptions] as [string, string, string, string],
                  correctIndex: editCorrectIndex,
                  explanation: editExplanation.trim(),
                  shortcutTip: editShortcutTip.trim(),
                  status: nextStatus,
                }
              : q
          )
        );
        onNotify(statusOverride === 'approved' ? 'Question approved!' : 'Question updated.');
        if (statusOverride === 'approved' && activeReviewIdx + 1 < reviewQuestions.length) {
          setActiveReviewIdx((i) => i + 1);
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not update question.', 'error');
      } finally {
        setSavingItem(false);
      }
    },
    [
      activeReviewQuestion,
      activeReviewIdx,
      editPrompt,
      editOptions,
      editCorrectIndex,
      editExplanation,
      editShortcutTip,
      reviewQuestions.length,
      onNotify,
    ]
  );

  const handleDeleteReviewQuestion = useCallback(async () => {
    if (!activeReviewQuestion) return;
    const parentTest = tests.find((t) => t.id === activeReviewQuestion.testId);
    if (!parentTest) return;
    setSavingItem(true);
    try {
      await deleteQuestionFromTest(parentTest, activeReviewQuestion.id, reviewQuestions.length);
      setReviewQuestions((prev) => prev.filter((_, idx) => idx !== activeReviewIdx));
      setActiveReviewIdx((i) => Math.max(0, i - 1));
      onNotify('Question rejected and removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setSavingItem(false);
    }
  }, [activeReviewQuestion, activeReviewIdx, tests, reviewQuestions.length, onNotify]);

  const handleBulkApproveAll = async () => {
    if (!reviewTestId || reviewQuestions.length === 0) return;
    setBulkApproving(true);
    try {
      const ids = reviewQuestions.map((q) => q.id);
      await bulkApproveTestQuestions(reviewTestId, ids, true);
      setReviewQuestions((prev) =>
        prev.map((q) => ({ ...q, status: 'approved', isPublished: true }))
      );
      onNotify(`Approved ${ids.length} questions and published the test live!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bulk approve failed.', 'error');
    } finally {
      setBulkApproving(false);
    }
  };

  useEffect(() => {
    if (studioTab !== 'review' || reviewQuestions.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const key = e.key.toLowerCase();
      if (key === 'j') {
        e.preventDefault();
        setActiveReviewIdx((i) => Math.min(reviewQuestions.length - 1, i + 1));
      } else if (key === 'k') {
        e.preventDefault();
        setActiveReviewIdx((i) => Math.max(0, i - 1));
      } else if (key === 'a') {
        e.preventDefault();
        void handleSaveReviewQuestion('approved');
      } else if (key === 'x') {
        e.preventDefault();
        void handleDeleteReviewQuestion();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [studioTab, reviewQuestions.length, handleSaveReviewQuestion, handleDeleteReviewQuestion]);

  const approvedCount = reviewQuestions.filter((q) => q.status !== 'draft').length;
  const totalSectionQuestions = useMemo(
    () => (blueprint ? blueprint.sections.reduce((sum, s) => sum + s.questionCount, 0) : 0),
    [blueprint]
  );

  return (
    <div className="space-y-6">
      {/* Studio Header + 3-Mode Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
            <Wand2 className="w-5 h-5 text-[#CA8A04]" />
            AI Test &amp; Question Generation Studio
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Generate complete 2025–2026 competitive exam tests and properly structured questions
            (Multi-Statement, Pair-Matching, Assertion-Reason, Passages/DI, Mains QCAB) with live
            web grounding, AI Quality Audit, and 1-click publishing.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-[#FEF9C3] dark:bg-slate-800 border border-[#FDE68A] dark:border-slate-700 rounded-xl self-start shrink-0">
          {(
            [
              { id: 'full_test', label: 'Full Test Studio', icon: Sparkles },
              { id: 'append_existing', label: 'Add to Existing Test', icon: FolderPlus },
              { id: 'review', label: 'Draft Quality Gate', icon: ClipboardCheck },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = studioTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setStudioTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0F172A] text-[#FACC15]'
                    : 'text-[#0F172A] dark:text-slate-200 hover:bg-[#FEF08A] dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* MODE 1: FULL TEST & QUESTION STUDIO                                   */}
      {/* ===================================================================== */}
      {studioTab === 'full_test' && (
        <div className="space-y-6">
          {/* Official 2025-2026 Exam Presets Grid */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#0F172A] dark:text-white uppercase tracking-wide flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#CA8A04]" />
                1-Click Latest 2025–2026 Indian Exam Presets
              </h3>
              <span className="text-[11px] text-slate-500">
                Pre-configures marking, formats &amp; structure
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {AI_EXAM_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={planning || generating}
                    onClick={() => applyPreset(preset)}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-[#FFFDF7] dark:bg-slate-800/70 text-[#0F172A] dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#CA8A04]'
                    }`}
                  >
                    <p className="text-xs font-bold leading-snug truncate">{preset.label}</p>
                    <p
                      className={`text-[10px] mt-1 font-medium truncate ${
                        active ? 'text-[#FACC15]' : 'text-[#CA8A04]'
                      }`}
                    >
                      {preset.badge}
                    </p>
                    <p
                      className={`text-[10px] font-mono tabular-nums mt-1 ${
                        active ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {preset.defaultCount} Qs · +{preset.positiveMarks}/-{preset.negativeMarks}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Full Structured Configurator */}
          <div className="bg-white dark:bg-slate-900 border border-[#FDE68A] dark:border-slate-700 rounded-2xl p-5 space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: Prompt + Format Matrix */}
              <div className="lg:col-span-7 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#0F172A] dark:text-white">
                      Exam Brief, Syllabus &amp; Trend Instructions
                    </label>
                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px] font-bold">
                      <button
                        type="button"
                        disabled={planning || generating}
                        onClick={() => {
                          setStage('prelims_mcq');
                          if (targetCount < 5) setTargetCount(20);
                        }}
                        className={`px-2.5 py-1 cursor-pointer ${
                          stage === 'prelims_mcq'
                            ? 'bg-[#0F172A] text-[#FACC15]'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Prelims / CBT MCQ
                      </button>
                      <button
                        type="button"
                        disabled={planning || generating}
                        onClick={() => {
                          setStage('mains_qcab');
                          if (targetCount > 20) setTargetCount(5);
                        }}
                        className={`px-2.5 py-1 cursor-pointer ${
                          stage === 'mains_qcab'
                            ? 'bg-[#0F172A] text-[#FACC15]'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Mains QCAB
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={command}
                    onChange={(e) => setCommand(e.target.value)}
                    placeholder="Describe exam name, topics, marking scheme, sectional timing, and latest 2025-2026 focus..."
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-[#FFFDF7] dark:bg-slate-950 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#0F172A]"
                  />
                </div>

                {/* Structured Question Format Mix (for Prelims/CBT) */}
                {stage === 'prelims_mcq' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0F172A] dark:text-white">
                        Structured Question Formats ({questionFormats.length} active)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setQuestionFormats(QUESTION_FORMAT_OPTIONS.map((f) => f.id))
                        }
                        className="text-[11px] font-bold text-[#CA8A04] hover:underline cursor-pointer"
                      >
                        Select All Formats
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {QUESTION_FORMAT_OPTIONS.map((fmt) => {
                        const active = questionFormats.includes(fmt.id);
                        return (
                          <button
                            key={fmt.id}
                            type="button"
                            disabled={planning || generating}
                            onClick={() =>
                              toggleFormat(fmt.id, questionFormats, setQuestionFormats)
                            }
                            className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#FEF9C3]/80 dark:bg-amber-950/40 border-[#EAB308] text-[#0F172A] dark:text-[#FACC15]'
                                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold">{fmt.label}</span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            </div>
                            <p className="text-[10px] opacity-80 mt-0.5 leading-snug">{fmt.hint}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Count, Difficulty, Reasoning Depth & Search Grounding */}
              <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
                {/* Count Presets */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#0F172A] dark:text-white">
                      {stage === 'mains_qcab' ? 'Mains Prompts' : 'Total Questions'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">Auto-batched</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(stage === 'mains_qcab' ? MAINS_COUNT_PRESETS : COUNT_PRESETS).map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={planning || generating}
                        onClick={() => setTargetCount(n)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold border cursor-pointer ${
                          targetCount === n
                            ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A]'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={stage === 'mains_qcab' ? 25 : 100}
                      value={targetCount}
                      onChange={(e) =>
                        setTargetCount(
                          Math.max(
                            1,
                            Math.min(stage === 'mains_qcab' ? 25 : 100, Number(e.target.value) || 5)
                          )
                        )
                      }
                      aria-label="Custom question count"
                      className="w-16 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-center text-[#0F172A] dark:text-white"
                    />
                  </div>
                </div>

                {/* Difficulty Profile */}
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#0F172A] dark:text-white block">
                    Difficulty Calibration
                  </label>
                  <select
                    value={difficultyProfile}
                    disabled={planning || generating}
                    onChange={(e) =>
                      setDifficultyProfile(e.target.value as AiStudioDifficultyProfile)
                    }
                    className="w-full px-3 py-2 text-xs font-semibold bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl"
                  >
                    <option value="balanced_trend">
                      Balanced 2025–26 Exam Standard (Recommended)
                    </option>
                    <option value="foundation">Foundation &amp; NCERT Core Concepts</option>
                    <option value="hard_elimination">
                      Hard Elimination &amp; Examiner Traps
                    </option>
                  </select>
                </div>

                {/* Reasoning Depth */}
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-[#0F172A] dark:text-white block">
                    AI Reasoning Engine
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={planning || generating}
                      onClick={() => setReasoningDepth('balanced')}
                      className={`px-3 py-2 rounded-xl border text-left cursor-pointer ${
                        reasoningDepth === 'balanced'
                          ? 'bg-[#FEF9C3] dark:bg-amber-950/40 border-[#EAB308] text-[#0F172A] dark:text-[#FACC15]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <p className="text-[11px] font-bold">Balanced Fast</p>
                      <p className="text-[10px] opacity-80">Best for 20–100 Q mocks</p>
                    </button>
                    <button
                      type="button"
                      disabled={planning || generating}
                      onClick={() => setReasoningDepth('deep')}
                      className={`px-3 py-2 rounded-xl border text-left cursor-pointer ${
                        reasoningDepth === 'deep'
                          ? 'bg-[#FEF9C3] dark:bg-amber-950/40 border-[#EAB308] text-[#0F172A] dark:text-[#FACC15]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <p className="text-[11px] font-bold">Deep Analytical</p>
                      <p className="text-[10px] opacity-80">Hard traps &amp; Mains</p>
                    </button>
                  </div>
                </div>

                {/* Live Web Search Grounding */}
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useSearchGrounding}
                    onChange={(e) => setUseSearchGrounding(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-[#CA8A04]" />
                      Live 2025–2026 Google Search Grounding
                    </p>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Verifies recent Union Budget, RBI policy, SC rulings, ISRO &amp; latest exam
                      trends with clickable sources.
                    </p>
                  </div>
                </label>

                <button
                  type="button"
                  disabled={planning || generating || !command.trim()}
                  onClick={() => void handlePlanBlueprint()}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                >
                  {planning ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  {planning ? 'Designing Latest-Trend Blueprint...' : 'Step 1 · Design Exam Blueprint'}
                </button>
              </div>
            </div>
          </div>

          {/* Interactive Blueprint Card */}
          {blueprint && (
            <div className="bg-white dark:bg-slate-900 border-2 border-[#FACC15] rounded-2xl p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-mono font-bold text-[#CA8A04]">
                    {blueprint.categoryLabel} › {blueprint.organizationTitle} ›{' '}
                    {blueprint.subExamTitle}
                  </p>
                  <h3 className="text-lg font-bold text-[#0F172A] dark:text-white mt-0.5">
                    {blueprint.testTitle}
                  </h3>
                  {blueprint.trendNotes && blueprint.trendNotes.length > 0 && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                      <strong className="text-[#0F172A] dark:text-white">Latest Trend Notes:</strong>{' '}
                      {blueprint.trendNotes.join(' · ')}
                    </p>
                  )}
                </div>

                <span className="font-mono text-xs font-bold tabular-nums px-3 py-1.5 rounded-lg bg-[#0F172A] text-[#FACC15]">
                  {totalSectionQuestions} {blueprint.stage === 'mains_qcab' ? 'Prompts' : 'Qs'} ·{' '}
                  {blueprint.durationMinutes}m · +{blueprint.positiveMarks}/-{blueprint.negativeMarks}
                </span>
              </div>

              {/* Editable Core Test Settings */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <label className="lg:col-span-2 space-y-1">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Test Title</span>
                  <input
                    type="text"
                    value={blueprint.testTitle}
                    onChange={(e) => setBlueprint({ ...blueprint, testTitle: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    Duration (min)
                  </span>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={blueprint.durationMinutes}
                    onChange={(e) =>
                      setBlueprint({
                        ...blueprint,
                        durationMinutes: Math.max(5, Number(e.target.value) || 20),
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">
                    +Correct / -Wrong
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="number"
                      step="0.25"
                      value={blueprint.positiveMarks}
                      onChange={(e) =>
                        setBlueprint({ ...blueprint, positiveMarks: Number(e.target.value) || 1 })
                      }
                      className="w-full px-2 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl font-mono text-center"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={blueprint.negativeMarks}
                      onChange={(e) =>
                        setBlueprint({
                          ...blueprint,
                          negativeMarks: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-2 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-xl font-mono text-center"
                    />
                  </div>
                </label>
                <div className="flex flex-col justify-end gap-1.5">
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={blueprint.isFreeSample}
                      onChange={(e) =>
                        setBlueprint({ ...blueprint, isFreeSample: e.target.checked })
                      }
                    />
                    Free Sample Test
                  </label>
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!blueprint.allowSectionSwitching}
                      onChange={(e) =>
                        setBlueprint({ ...blueprint, allowSectionSwitching: !e.target.checked })
                      }
                    />
                    Strict Sectional Lock
                  </label>
                </div>
              </div>

              {/* Editable Section Plans */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                  Sectional Blueprint ({blueprint.sections.length} sections)
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {blueprint.sections.map((sec, idx) => (
                    <div
                      key={`sec_${idx}`}
                      className="p-3.5 rounded-xl bg-[#FFFDF7] dark:bg-slate-800/70 border border-[#FDE68A] dark:border-slate-700 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={sec.name}
                          onChange={(e) => {
                            const next = blueprint.sections.map((s, i) =>
                              i === idx ? { ...s, name: e.target.value } : s
                            );
                            setBlueprint({ ...blueprint, sections: next });
                          }}
                          className="font-bold text-[#0F172A] dark:text-white bg-transparent border-b border-transparent focus:border-[#CA8A04] focus:outline-none flex-1 min-w-0"
                        />
                        <div className="flex items-center gap-1.5 shrink-0 font-mono">
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={sec.questionCount}
                            onChange={(e) => {
                              const val = Math.max(1, Math.min(60, Number(e.target.value) || 5));
                              const next = blueprint.sections.map((s, i) =>
                                i === idx ? { ...s, questionCount: val } : s
                              );
                              setBlueprint({
                                ...blueprint,
                                sections: next,
                                totalQuestions: next.reduce((sum, s) => sum + s.questionCount, 0),
                              });
                            }}
                            className="w-14 px-1.5 py-1 border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 rounded-lg text-center"
                          />
                          <span className="text-slate-500">Qs</span>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={sec.topics.join(', ')}
                        onChange={(e) => {
                          const topics = e.target.value
                            .split(',')
                            .map((t) => t.trim())
                            .filter(Boolean);
                          const next = blueprint.sections.map((s, i) =>
                            i === idx ? { ...s, topics } : s
                          );
                          setBlueprint({ ...blueprint, sections: next });
                        }}
                        placeholder="Topics (comma separated)"
                        className="w-full px-2.5 py-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Grounding Sources */}
              {groundingSources.length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                  <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-[#CA8A04]" />
                    Live Web Grounding Sources ({groundingSources.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {groundingSources.map((src, i) => (
                      <a
                        key={`${src.uri}_${i}`}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-amber-800 dark:text-[#FACC15] hover:underline"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate max-w-[240px]">{src.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Generation Progress or Launch Button */}
              {generating ? (
                <div className="p-4 rounded-xl bg-[#0F172A] text-white space-y-2.5">
                  <div className="flex items-center justify-between gap-3 text-xs font-mono">
                    <span className="inline-flex items-center gap-2 text-[#FACC15] font-bold min-w-0 truncate">
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span className="truncate">{progressMsg}</span>
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="tabular-nums">
                        {progressCounts.generated}/{progressCounts.target}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          stopRef.current = true;
                          abortControllerRef.current?.abort();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-sans font-bold bg-red-600 hover:bg-red-700 text-white rounded-lg cursor-pointer"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        Stop
                      </button>
                    </div>
                  </div>
                  <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#FACC15] transition-all duration-300"
                      style={{
                        width: `${Math.max(
                          6,
                          Math.round(
                            (progressCounts.generated / Math.max(1, progressCounts.target)) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setBlueprint(null);
                      setGeneratedQuestions([]);
                      setGeneratedMains([]);
                      setAuditReport(null);
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-[#0F172A] cursor-pointer"
                  >
                    Discard Blueprint
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGenerateFullTest()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-[#0F172A] hover:bg-slate-800 rounded-xl cursor-pointer"
                  >
                    <Play className="w-4 h-4 text-[#FACC15] fill-current" />
                    Step 2 · Generate All {totalSectionQuestions}{' '}
                    {blueprint.stage === 'mains_qcab' ? 'Mains Prompts' : 'Structured Questions'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Generated Prelims/CBT Questions Studio Preview + AI Audit + Publish Controls */}
          {blueprint && (generatedQuestions.length > 0 || generatedMains.length > 0) && (
            <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 rounded-2xl p-5 space-y-5">
              {/* Top Action Strip */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    {blueprint.stage === 'mains_qcab'
                      ? `${generatedMains.length} Structured Mains QCAB Prompts Ready`
                      : `${generatedQuestions.length} Structured Exam-Hall Questions Ready`}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Inspect formatting, run AI Answer-Key &amp; Trend Audit, edit or regenerate any
                    single question, then publish live into your Exam Tree.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {blueprint.stage !== 'mains_qcab' && (
                    <button
                      type="button"
                      disabled={auditing}
                      onClick={() => void handleRunQualityAudit()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0F172A] dark:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
                    >
                      {auditing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      )}
                      {auditing ? 'Auditing...' : 'AI Quality & Key Audit'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>
              </div>

              {/* AI Quality Audit Report Card */}
              {auditReport && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                        AI Quality Audit Report
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                        {auditReport.overallVerdict}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-xs font-bold tabular-nums">
                      <span>Structure: {auditReport.structureScore}/100</span>
                      <span className="text-slate-300">·</span>
                      <span>Trend: {auditReport.trendAlignmentScore}/100</span>
                      <span className="text-slate-300">·</span>
                      <span>Accuracy: {auditReport.factualIntegrityScore}/100</span>
                    </div>
                  </div>

                  {auditReport.issues.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-slate-700">
                      {auditReport.issues.map((issue, idx) => {
                        const qPos =
                          issue.questionIndex >= 1 &&
                          issue.questionIndex <= generatedQuestions.length
                            ? issue.questionIndex
                            : issue.questionIndex + 1;
                        return (
                          <div
                            key={`iss_${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 px-3 py-2 rounded-lg border border-amber-200 dark:border-amber-800/50"
                          >
                            <div className="min-w-0">
                              <span className="font-mono font-bold text-amber-700 dark:text-[#FACC15] mr-1.5">
                                Q{qPos} [{issue.severity.toUpperCase()}]
                              </span>
                              <span className="text-[#0F172A] dark:text-slate-200">
                                {issue.issue}
                              </span>
                              {issue.suggestion && (
                                <span className="text-slate-500 ml-1">→ {issue.suggestion}</span>
                              )}
                            </div>
                            {qPos >= 1 && qPos <= generatedQuestions.length && (
                              <button
                                type="button"
                                disabled={regeneratingIdx === qPos - 1}
                                onClick={() =>
                                  void handleRegenerateOne(
                                    qPos - 1,
                                    `Fix this audit issue: ${issue.issue}. ${issue.suggestion}`
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold bg-[#0F172A] text-[#FACC15] rounded-lg cursor-pointer shrink-0"
                              >
                                <Zap className="w-3 h-3" />
                                Fix with AI
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Publish Bar: Direct to Exam Tree Folder OR Legacy Mock Bank */}
              <div className="p-4 rounded-xl bg-[#FFFDF7] dark:bg-slate-800/60 border border-[#FDE68A] dark:border-slate-700 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
                  <label className="text-xs font-bold text-[#0F172A] dark:text-white shrink-0">
                    Publish into Exam Tree:
                  </label>
                  <select
                    value={targetCategoryId}
                    onChange={(e) => setTargetCategoryId(e.target.value)}
                    className="flex-1 min-w-[220px] px-3 py-2 text-xs font-semibold bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl"
                  >
                    {treeCategoryOptions.length === 0 ? (
                      <option value="">Create a Section Folder in Exam Tree first</option>
                    ) : (
                      treeCategoryOptions.map((c) => (
                        <option key={c.node.id} value={c.node.id}>
                          {c.label} ({c.siblingsCount} tests)
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={publishingTree || !targetCategoryId}
                    onClick={() => void handlePublishToExamTree()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-50 rounded-xl cursor-pointer"
                  >
                    {publishingTree ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    Publish Live to Exam Tree
                  </button>

                  {blueprint.stage !== 'mains_qcab' && (
                    <button
                      type="button"
                      disabled={savingBundle}
                      onClick={() => void handleSaveToMockBank(false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0F172A] dark:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 rounded-xl cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      Save to Draft Queue
                    </button>
                  )}
                </div>
              </div>

              {/* Formatted Exam-Hall Questions Preview List */}
              {blueprint.stage === 'mains_qcab' ? (
                <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                  {generatedMains.map((item, idx) => (
                    <div
                      key={`mains_${idx}`}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#CA8A04]">
                          Q{item.number} · {item.marks} Marks · {item.suggestedWords} Words ·{' '}
                          {item.directiveKeyword}
                        </span>
                        <span className="text-slate-500">{item.paper}</span>
                      </div>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white leading-relaxed">
                        {item.prompt}
                      </p>
                      {item.modelApproach && item.modelApproach.length > 0 && (
                        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 space-y-1">
                          <p className="font-bold text-emerald-700 dark:text-emerald-400">
                            Model Structure &amp; Value-Addition Points:
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                            {item.modelApproach.map((pt, pIdx) => (
                              <li key={pIdx}>{pt}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-3 max-h-[660px] overflow-y-auto pr-1">
                  {generatedQuestions.map((q, idx) => {
                    const isEditing = editingIdx === idx;
                    const isRegen = regeneratingIdx === idx;
                    return (
                      <div
                        key={q.id || `q_${idx}`}
                        className="p-4 rounded-xl bg-[#FFFDF7] dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="font-bold text-[#0F172A] dark:text-white">
                              Q{idx + 1}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-bold text-[#CA8A04]">
                              {FORMAT_LABELS[q.questionType || 'single_mcq']}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-600 dark:text-slate-300">
                              {q.section} / {q.topic}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-500">
                              {q.difficulty === 1
                                ? 'Easy'
                                : q.difficulty === 3
                                ? 'Hard'
                                : 'Moderate'}
                            </span>
                            {q.pyqTag && (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                  {q.pyqTag}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isRegen}
                              onClick={() => setEditingIdx(isEditing ? null : idx)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-lg cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              {isEditing ? 'Done' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              disabled={isRegen}
                              onClick={() =>
                                void handleRegenerateOne(
                                  idx,
                                  'Rewrite with a fresh, sharper 2025-2026 competitive exam angle while preserving verified accuracy.'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-lg cursor-pointer"
                            >
                              {isRegen ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              Regenerate
                            </button>
                            {q.questionType !== 'multi_statement' && (
                              <button
                                type="button"
                                disabled={isRegen}
                                onClick={() =>
                                  void handleRegenerateOne(
                                    idx,
                                    'Convert into an authentic 2025-2026 UPSC multi-statement question ("How many of the statements given above are correct?").',
                                    { targetFormat: 'multi_statement', targetDifficulty: 3 }
                                  )
                                }
                                className="px-2 py-1 text-[11px] font-semibold bg-[#FEF9C3] text-[#0F172A] border border-[#FDE68A] rounded-lg cursor-pointer"
                              >
                                Make Multi-Statement
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setGeneratedQuestions((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Delete question"
                              className="p-1 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {isEditing ? (
                          <div className="space-y-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-700">
                            <textarea
                              rows={2}
                              value={q.prompt}
                              onChange={(e) =>
                                setGeneratedQuestions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, prompt: e.target.value } : item
                                  )
                                )
                              }
                              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                            />
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {q.options.map((opt, oIdx) => (
                                <div key={oIdx} className="flex items-center gap-1.5">
                                  <input
                                    type="radio"
                                    name={`edit_q_${idx}`}
                                    checked={q.correctIndex === oIdx}
                                    onChange={() =>
                                      setGeneratedQuestions((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, correctIndex: oIdx } : item
                                        )
                                      )
                                    }
                                  />
                                  <input
                                    type="text"
                                    value={opt}
                                    onChange={(e) =>
                                      setGeneratedQuestions((prev) =>
                                        prev.map((item, i) => {
                                          if (i !== idx) return item;
                                          const nextOpts = [...item.options] as [
                                            string,
                                            string,
                                            string,
                                            string
                                          ];
                                          nextOpts[oIdx] = e.target.value;
                                          return { ...item, options: nextOpts };
                                        })
                                      )
                                    }
                                    className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                                  />
                                </div>
                              ))}
                            </div>
                            <textarea
                              rows={2}
                              value={q.explanation}
                              onChange={(e) =>
                                setGeneratedQuestions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, explanation: e.target.value } : item
                                  )
                                )
                              }
                              placeholder="Detailed explanation"
                              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                            />
                          </div>
                        ) : (
                          <>
                            {q.passageOrSetData && (
                              <div className="p-3 rounded-lg bg-slate-100/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                                <span className="font-bold text-[#0F172A] dark:text-white block mb-1">
                                  Passage / Data Set:
                                </span>
                                {q.passageOrSetData}
                              </div>
                            )}

                            <p className="text-sm font-semibold text-[#0F172A] dark:text-white leading-relaxed">
                              {q.prompt}
                            </p>

                            {q.statements && q.statements.length > 0 && (
                              <ol className="space-y-1 pl-4 list-decimal text-slate-700 dark:text-slate-200">
                                {q.statements.map((st, sIdx) => (
                                  <li key={sIdx} className="leading-snug">
                                    {st}
                                  </li>
                                ))}
                              </ol>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {q.options.map((opt, oIdx) => {
                                const correct = q.correctIndex === oIdx;
                                return (
                                  <div
                                    key={oIdx}
                                    className={`px-3 py-2 rounded-lg border flex items-start gap-2 ${
                                      correct
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 text-emerald-900 dark:text-emerald-200 font-semibold'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    <span className="font-mono font-bold">
                                      ({['A', 'B', 'C', 'D'][oIdx]})
                                    </span>
                                    <span>{opt}</span>
                                  </div>
                                );
                              })}
                            </div>

                            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                              <p>
                                <strong className="text-[#0F172A] dark:text-white">Solution:</strong>{' '}
                                {q.explanation}
                              </p>
                              {q.shortcutTip && (
                                <p className="text-amber-800 dark:text-[#FACC15]">
                                  <strong>Exam-Hall Tip:</strong> {q.shortcutTip}
                                </p>
                              )}
                              {q.sourceReference && (
                                <p className="text-slate-500">
                                  <strong>Reference:</strong> {q.sourceReference}
                                </p>
                              )}
                            </div>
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
      )}

      {/* ===================================================================== */}
      {/* MODE 2: ADD STRUCTURED QUESTIONS TO AN EXISTING TEST                  */}
      {/* ===================================================================== */}
      {studioTab === 'append_existing' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                  <FolderPlus className="w-4 h-4 text-[#CA8A04]" />
                  Add New AI Questions into Any Existing Test
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically de-duplicates against concepts already in the test so every new
                  question is fresh.
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setAppendTargetKind('upsc_node')}
                  className={`px-3 py-1.5 cursor-pointer ${
                    appendTargetKind === 'upsc_node'
                      ? 'bg-[#0F172A] text-[#FACC15]'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Exam Tree Tests ({treeTestOptions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAppendTargetKind('mock_test')}
                  className={`px-3 py-1.5 cursor-pointer ${
                    appendTargetKind === 'mock_test'
                      ? 'bg-[#0F172A] text-[#FACC15]'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Mock Bank ({tests.length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 text-xs">
              <label className="md:col-span-6 space-y-1">
                <span className="font-bold text-[#0F172A] dark:text-white">Target Test</span>
                <select
                  value={appendTargetId}
                  onChange={(e) => setAppendTargetId(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#FFFDF7] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold"
                >
                  {appendTargetKind === 'upsc_node'
                    ? treeTestOptions.map((t) => (
                        <option key={t.node.id} value={t.node.id}>
                          {t.label} ({t.qCount} Qs)
                        </option>
                      ))
                    : tests.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.questionCount} Qs)
                        </option>
                      ))}
                </select>
              </label>

              <label className="md:col-span-4 space-y-1">
                <span className="font-bold text-[#0F172A] dark:text-white">
                  Topics / Focus (Optional)
                </span>
                <input
                  type="text"
                  value={appendTopic}
                  onChange={(e) => setAppendTopic(e.target.value)}
                  placeholder="e.g., Fundamental Rights, RBI Repo Rate, Seating Puzzles"
                  className="w-full px-3 py-2.5 bg-[#FFFDF7] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </label>

              <label className="md:col-span-2 space-y-1">
                <span className="font-bold text-[#0F172A] dark:text-white">Questions</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={appendCount}
                  onChange={(e) =>
                    setAppendCount(Math.max(1, Math.min(50, Number(e.target.value) || 5)))
                  }
                  className="w-full px-3 py-2.5 bg-[#FFFDF7] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl font-mono font-bold text-center"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                {QUESTION_FORMAT_OPTIONS.map((fmt) => {
                  const active = appendFormats.includes(fmt.id);
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => toggleFormat(fmt.id, appendFormats, setAppendFormats)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        active
                          ? 'bg-[#FEF9C3] border-[#EAB308] text-[#0F172A]'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  );
                })}
                <select
                  value={appendDifficulty}
                  onChange={(e) =>
                    setAppendDifficulty(e.target.value as AiStudioDifficultyProfile)
                  }
                  className="px-2.5 py-1.5 text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  <option value="balanced_trend">Balanced 2025–26</option>
                  <option value="foundation">Foundation</option>
                  <option value="hard_elimination">Hard Traps</option>
                </select>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer ml-1">
                  <input
                    type="checkbox"
                    checked={appendUseSearch}
                    onChange={(e) => setAppendUseSearch(e.target.checked)}
                  />
                  Live Web Grounding
                </label>
              </div>

              <button
                type="button"
                disabled={appendGenerating || !appendTargetId}
                onClick={() => void handleGenerateForAppend()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-50 rounded-xl cursor-pointer"
              >
                {appendGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {appendGenerating
                  ? 'Generating Questions...'
                  : `Generate ${appendCount} New Questions`}
              </button>
            </div>
          </div>

          {appendGenerated.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                  {appendGenerated.length} New Questions Ready to Append
                </p>
                <button
                  type="button"
                  disabled={appendSaving}
                  onClick={() => void handleCommitAppend()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-50 rounded-xl cursor-pointer"
                >
                  {appendSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  Append All {appendGenerated.length} to Selected Test
                </button>
              </div>

              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                {appendGenerated.map((q, idx) => (
                  <div
                    key={q.id || `app_${idx}`}
                    className="p-3.5 rounded-xl bg-[#FFFDF7] dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#CA8A04]">
                        +{idx + 1} · {FORMAT_LABELS[q.questionType || 'single_mcq']} · {q.topic}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={appendRegenIdx === idx}
                          onClick={async () => {
                            setAppendRegenIdx(idx);
                            try {
                              const nextQ = await regenerateSingleAiQuestion({
                                examLabel:
                                  selectedAppendUpscNode?.title ||
                                  selectedAppendMockTest?.title ||
                                  'Competitive Exam',
                                question: q,
                                instruction: 'Regenerate with a fresh angle and verified key.',
                                useSearchGrounding: appendUseSearch,
                              });
                              setAppendGenerated((prev) =>
                                prev.map((item, i) => (i === idx ? nextQ : item))
                              );
                            } catch (err) {
                              onNotify(
                                err instanceof Error ? err.message : 'Regeneration failed.',
                                'error'
                              );
                            } finally {
                              setAppendRegenIdx(null);
                            }
                          }}
                          className="px-2 py-1 text-[11px] font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                        >
                          {appendRegenIdx === idx ? '...' : 'Regenerate'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAppendGenerated((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="font-semibold text-[#0F172A] dark:text-white">{q.prompt}</p>
                    {q.statements && q.statements.length > 0 && (
                      <ol className="list-decimal pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                        {q.statements.map((st, sIdx) => (
                          <li key={sIdx}>{st}</li>
                        ))}
                      </ol>
                    )}
                    <p className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      Ans ({['A', 'B', 'C', 'D'][q.correctIndex]}): {q.options[q.correctIndex]}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODE 3: DRAFT QUALITY GATE & KEYBOARD TRIAGE                          */}
      {/* ===================================================================== */}
      {studioTab === 'review' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
              <label className="text-xs font-bold text-[#0F172A] dark:text-white shrink-0">
                Select Test:
              </label>
              <select
                value={reviewTestId}
                onChange={(e) => setReviewTestId(e.target.value)}
                className="flex-1 min-w-[220px] px-3 py-2 text-xs font-semibold bg-[#FFFDF7] dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
              >
                {sortedTestsForReview.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.isPublished ? '[LIVE] ' : '[DRAFT] '}
                    {t.title} ({t.questionCount} Qs)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {approvedCount}/{reviewQuestions.length} approved
              </span>
              <button
                type="button"
                disabled={bulkApproving || reviewQuestions.length === 0}
                onClick={() => void handleBulkApproveAll()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-50 rounded-xl cursor-pointer whitespace-nowrap"
              >
                {bulkApproving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                Bulk Approve All &amp; Publish
              </button>
            </div>
          </div>

          <p className="text-[11px] font-mono text-slate-500">
            Keyboard shortcuts (outside text inputs):{' '}
            <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">J</kbd> Next ·{' '}
            <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">K</kbd> Prev ·{' '}
            <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">A</kbd> Approve ·{' '}
            <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded">X</kbd> Reject/Delete
          </p>

          {reviewLoading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
              Loading questions for review...
            </div>
          ) : !activeReviewQuestion ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
              No questions found in this test yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 max-h-[540px] overflow-y-auto space-y-1.5">
                {reviewQuestions.map((q, idx) => {
                  const active = idx === activeReviewIdx;
                  const isDraft = q.status === 'draft';
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setActiveReviewIdx(idx)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl border text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0F172A] text-white border-[#0F172A]'
                          : 'bg-[#FFFDF7] dark:bg-slate-800/60 text-[#0F172A] dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#EAB308]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold">Q{idx + 1}</span>
                        <span
                          className={`text-[10px] font-bold ${
                            isDraft
                              ? active
                                ? 'text-[#FACC15]'
                                : 'text-amber-700'
                              : 'text-emerald-500'
                          }`}
                        >
                          {isDraft ? 'DRAFT' : 'APPROVED'}
                        </span>
                      </div>
                      <p
                        className={`mt-1 line-clamp-2 ${
                          active ? 'text-slate-200' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {q.prompt}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-xs font-bold text-[#CA8A04]">
                    Question {activeReviewIdx + 1} of {reviewQuestions.length} ·{' '}
                    {activeReviewQuestion.topic}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingItem}
                      onClick={() => void handleDeleteReviewQuestion()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Reject (X)
                    </button>
                    <button
                      type="button"
                      disabled={savingItem}
                      onClick={() => void handleSaveReviewQuestion()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#0F172A] bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save Edit
                    </button>
                    <button
                      type="button"
                      disabled={savingItem}
                      onClick={() => void handleSaveReviewQuestion('approved')}
                      className="inline-flex items-center gap-1 px-4 py-1.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve (A)
                    </button>
                  </div>
                </div>

                <label className="block space-y-1 text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    Question Prompt
                  </span>
                  <textarea
                    rows={3}
                    value={editPrompt}
                    onChange={(e) => setEditPrompt(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {editOptions.map((opt, idx) => (
                    <div key={idx} className="space-y-1 text-xs">
                      <label className="flex items-center justify-between">
                        <span className="font-bold text-slate-700 dark:text-slate-300">
                          Option {['A', 'B', 'C', 'D'][idx]}
                        </span>
                        <input
                          type="radio"
                          name="correctIdx"
                          checked={editCorrectIndex === idx}
                          onChange={() => setEditCorrectIndex(idx)}
                        />
                      </label>
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const next = [...editOptions] as [string, string, string, string];
                          next[idx] = e.target.value;
                          setEditOptions(next);
                        }}
                        className={`w-full px-3 py-2 text-xs border rounded-xl ${
                          editCorrectIndex === idx
                            ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30 font-semibold'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950'
                        }`}
                      />
                    </div>
                  ))}
                </div>

                <label className="block space-y-1 text-xs">
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    Detailed Explanation
                  </span>
                  <textarea
                    rows={2}
                    value={editExplanation}
                    onChange={(e) => setEditExplanation(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
                  />
                </label>

                <label className="block space-y-1 text-xs">
                  <span className="font-bold text-[#CA8A04]">Exam-Hall Shortcut Tip</span>
                  <input
                    type="text"
                    value={editShortcutTip}
                    onChange={(e) => setEditShortcutTip(e.target.value)}
                    placeholder="Add a 1-line speed trick or elimination rule..."
                    className="w-full px-3 py-2 text-xs border border-[#FDE68A] dark:border-slate-700 bg-[#FFFDF7] dark:bg-slate-950 rounded-xl"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
