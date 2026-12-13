import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Brain,
  CheckCircle2,
  Clock,
  HelpCircle,
  Layers,
  Loader2,
  Play,
  Printer,
  RotateCcw,
  Sparkles,
  StickyNote,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  deleteErrorNotebookEntry,
  deleteMultipleErrorNotebookEntries,
  fetchMistakeTwins,
  setErrorNotebookBookmarked,
  setErrorNotebookMastered,
  subscribeToErrorNotebook,
  updateErrorNotebookNote,
  updateErrorNotebookRevisionTag,
  upsertPostTestQuestionToErrorNotebook,
} from '../lib/errorNotebookService';
import {
  deriveSmartRevisionTag,
  extractTestNumberAndLabel,
  loadStudyVault,
  markVaultQuestionMastered,
  markVaultQuestionReviewed,
  removeVaultQuestion,
  REVISION_TAG_META,
  toggleVaultQuestionBookmark,
  updateVaultQuestionNote,
  updateVaultQuestionRevisionTag,
  type SavedVaultQuestion,
} from '../lib/studyVault';
import type {
  ConfidenceTag,
  ErrorNotebookEntry,
  GradedSolution,
  MistakeTwinQuestion,
  RevisionTag,
  TestQuestion,
  UserProfile,
} from '../types/platform';

interface RevisionVaultPageProps {
  userId?: string | null;
  profile?: UserProfile | null;
  isUnlimited?: boolean;
  onSignIn?: () => void;
  onUpgradePass?: () => void;
  onBrowseExams: () => void;
  onReattemptErrorNotebook?: (questions: TestQuestion[]) => void;
}

interface UnifiedNotebookItem {
  id: string;
  hasCloudRecord: boolean;
  examId: string;
  examName: string;
  testId: string;
  testTitle: string;
  testNumber: number | null;
  testLabel: string;
  topic: string;
  prompt: string;
  statements?: string[];
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  shortcutTip?: string;
  lastSelectedOption?: number | null;
  confidenceTag?: string;
  timeSpentSeconds?: number;
  revisionTag: RevisionTag;
  isMistake: boolean;
  isBookmarked: boolean;
  mastered: boolean;
  reviewCount: number;
  nextReviewAt: number;
  note?: string;
  doubtNotes?: string;
  savedAt: number;
}

type CategoryFilter =
  | 'all_active'
  | 'wild_guess'
  | 'lack_of_knowledge'
  | 'silly_mistake'
  | 'time_trap'
  | 'bookmarks'
  | 'mastered';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

const REVISION_TAGS: RevisionTag[] = [
  'wild_guess',
  'lack_of_knowledge',
  'silly_mistake',
  'time_trap',
  'important',
];

function inferTagFromCloud(c: ErrorNotebookEntry): RevisionTag {
  if (c.confidenceTag === 'guess') return 'wild_guess';
  if (c.confidenceTag === 'sure' && c.lastOutcome === 'incorrect') return 'silly_mistake';
  if (c.confidenceTag === 'fifty_fifty') return 'time_trap';
  if (c.confidenceTag === 'sure') return 'important';
  return 'lack_of_knowledge';
}

function toFourOptions(opts: string[]): [string, string, string, string] {
  return [
    opts[0] ?? 'Option A',
    opts[1] ?? 'Option B',
    opts[2] ?? 'Option C',
    opts[3] ?? 'Option D',
  ];
}

export function RevisionVaultPage({
  userId,
  onSignIn,
  onBrowseExams,
  onReattemptErrorNotebook,
}: RevisionVaultPageProps) {
  const [localItems, setLocalItems] = useState<SavedVaultQuestion[]>(() => loadStudyVault(userId));
  const [cloudItems, setCloudItems] = useState<ErrorNotebookEntry[]>([]);
  const [categoryTab, setCategoryTab] = useState<CategoryFilter>('all_active');
  const [examFilter, setExamFilter] = useState<string>('all');
  const [testFilter, setTestFilter] = useState<string>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState<'mastered' | 'filtered' | null>(null);

  // Inline AI Mistake-Twin State
  const [twinsByItemId, setTwinsByItemId] = useState<Record<string, MistakeTwinQuestion[]>>({});
  const [loadingTwinId, setLoadingTwinId] = useState<string | null>(null);
  const [twinErrorById, setTwinErrorById] = useState<Record<string, string>>({});
  const [twinPicks, setTwinPicks] = useState<Record<string, number>>({});

  // Interactive Drill State
  const [drillQueue, setDrillQueue] = useState<UnifiedNotebookItem[] | null>(null);
  const [drillIndex, setDrillIndex] = useState(0);
  const [drillPicked, setDrillPicked] = useState<number | null>(null);
  const [drillCorrectCount, setDrillCorrectCount] = useState(0);

  // Spaced-Repetition Flashcard Flip Mode State
  const [flashQueue, setFlashQueue] = useState<UnifiedNotebookItem[] | null>(null);
  const [flashIndex, setFlashIndex] = useState(0);
  const [flashFlipped, setFlashFlipped] = useState(false);

  // Inline Note Editing State
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  useEffect(() => {
    setLocalItems(loadStudyVault(userId));
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setCloudItems([]);
      return;
    }
    return subscribeToErrorNotebook(
      userId,
      (entries) => setCloudItems(entries),
      () => setCloudItems([])
    );
  }, [userId]);

  useEffect(() => {
    if (!flashQueue) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        setFlashFlipped((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flashQueue]);

  // Merge Firestore Error Notebook + local Study Vault cleanly
  const items: UnifiedNotebookItem[] = useMemo(() => {
    const map = new Map<string, UnifiedNotebookItem>();

    cloudItems.forEach((c) => {
      const parsedTest = extractTestNumberAndLabel(c.testTitle || 'Mock Test');
      const resolvedNum = c.testNumber ?? parsedTest.testNumber;
      const resolvedLabel =
        resolvedNum !== null
          ? `Test #${resolvedNum} · ${(c.testTitle || 'Mock Test').trim()}`
          : (c.testTitle || 'Mock Test').trim();
      const updatedMs =
        c.updatedAt && typeof c.updatedAt.toMillis === 'function'
          ? c.updatedAt.toMillis()
          : Date.now();

      map.set(c.id, {
        id: c.id,
        hasCloudRecord: true,
        examId: c.examId || 'cloud_exam',
        examName: (c.examTag || 'General Exam').trim(),
        testId: c.testId || c.testTitle || 'mock_test',
        testTitle: c.testTitle || 'Mock Test',
        testNumber: resolvedNum,
        testLabel: resolvedLabel,
        topic: c.topic || 'General Studies',
        prompt: c.prompt,
        statements: c.statements,
        options: toFourOptions(c.options),
        correctIndex: c.correctIndex,
        explanation: c.explanation,
        shortcutTip: c.shortcutTip,
        lastSelectedOption: c.lastSelectedOption ?? null,
        confidenceTag: c.confidenceTag,
        timeSpentSeconds: c.timeSpentSeconds,
        revisionTag: c.revisionTag ?? inferTagFromCloud(c),
        isMistake: c.lastOutcome !== 'guess_correct' || c.confidenceTag === 'guess',
        isBookmarked:
          c.isBookmarked ?? (c.confidenceTag === 'sure' && c.lastOutcome === 'guess_correct'),
        mastered: Boolean(c.mastered),
        reviewCount: 0,
        nextReviewAt: updatedMs,
        note: c.note,
        doubtNotes: c.doubtNotes,
        savedAt: updatedMs,
      });
    });

    localItems.forEach((l) => {
      const parsedTest = extractTestNumberAndLabel(l.testTitle || 'Mock Test');
      const resolvedNum = l.testNumber ?? parsedTest.testNumber;
      const resolvedLabel =
        resolvedNum !== null
          ? `Test #${resolvedNum} · ${(l.testTitle || 'Mock Test').trim()}`
          : (l.testTitle || 'Mock Test').trim();

      const existing = map.get(l.id);
      if (existing) {
        existing.examId = l.examId || existing.examId;
        existing.examName = l.examName || existing.examName;
        existing.testId = l.testId || existing.testId;
        existing.testTitle = l.testTitle || existing.testTitle;
        existing.testNumber = resolvedNum ?? existing.testNumber;
        existing.testLabel = resolvedLabel;
        existing.isBookmarked = l.savedAt >= existing.savedAt ? l.isBookmarked : existing.isBookmarked;
        existing.note = l.savedAt >= existing.savedAt ? l.note || existing.note : existing.note || l.note;
        existing.lastSelectedOption = l.lastSelectedOption ?? existing.lastSelectedOption;
        existing.timeSpentSeconds = l.timeSpentSeconds ?? existing.timeSpentSeconds;
        existing.revisionTag =
          (l.savedAt >= existing.savedAt ? l.revisionTag : existing.revisionTag) ??
          deriveSmartRevisionTag({
            outcome: l.isMistake ? 'incorrect' : 'correct',
            confidenceTag: l.confidenceTag,
            timeSpentSeconds: l.timeSpentSeconds,
          });
        existing.reviewCount = l.reviewCount ?? existing.reviewCount;
        existing.nextReviewAt = l.nextReviewAt ?? existing.nextReviewAt;
        existing.mastered = l.savedAt >= existing.savedAt ? l.mastered : existing.mastered;
      } else {
        map.set(l.id, {
          id: l.id,
          hasCloudRecord: false,
          examId: l.examId || 'local_exam',
          examName: (l.examName || 'General Exam').trim(),
          testId: l.testId || l.testTitle || 'mock_test',
          testTitle: l.testTitle || 'Mock Test',
          testNumber: resolvedNum,
          testLabel: resolvedLabel,
          topic: l.topic || 'General Studies',
          prompt: l.prompt,
          statements: l.statements,
          options: toFourOptions(l.options),
          correctIndex: l.correctIndex,
          explanation: l.explanation,
          shortcutTip: l.shortcutTip,
          lastSelectedOption: l.lastSelectedOption,
          confidenceTag: l.confidenceTag,
          timeSpentSeconds: l.timeSpentSeconds,
          revisionTag:
            l.revisionTag ??
            deriveSmartRevisionTag({
              outcome: l.isMistake ? 'incorrect' : 'correct',
              confidenceTag: l.confidenceTag,
              timeSpentSeconds: l.timeSpentSeconds,
            }),
          isMistake: l.isMistake,
          isBookmarked: l.isBookmarked,
          mastered: l.mastered,
          reviewCount: l.reviewCount ?? 0,
          nextReviewAt: l.nextReviewAt ?? l.savedAt,
          note: l.note,
          savedAt: l.savedAt,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => b.savedAt - a.savedAt);
  }, [cloudItems, localItems]);

  // Step 1 Segregation: Exam Types the user actually has items for
  const examOptions = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((item) => {
      counts.set(item.examName, (counts.get(item.examName) ?? 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);

  const examScopedItems = useMemo(() => {
    if (examFilter === 'all') return items;
    return items.filter((i) => i.examName === examFilter);
  }, [items, examFilter]);

  // Step 2 Segregation: Test Numbers / Papers within the selected Exam
  const testOptions = useMemo(() => {
    const map = new Map<
      string,
      { key: string; label: string; testNumber: number | null; count: number }
    >();
    examScopedItems.forEach((item) => {
      const key = `${item.examName}::${item.testTitle}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          key,
          label:
            examFilter === 'all' ? `${item.examName} · ${item.testLabel}` : item.testLabel,
          testNumber: item.testNumber,
          count: 1,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => {
      if (a.testNumber !== null && b.testNumber !== null && a.testNumber !== b.testNumber) {
        return a.testNumber - b.testNumber;
      }
      if (a.testNumber !== null && b.testNumber === null) return -1;
      if (a.testNumber === null && b.testNumber !== null) return 1;
      return a.label.localeCompare(b.label);
    });
  }, [examScopedItems, examFilter]);

  const testScopedItems = useMemo(() => {
    if (testFilter === 'all') return examScopedItems;
    return examScopedItems.filter((i) => `${i.examName}::${i.testTitle}` === testFilter);
  }, [examScopedItems, testFilter]);

  // Scoped Category Counts (reflecting selected Exam + Test!)
  const categoryCounts = useMemo(() => {
    const active = testScopedItems.filter((i) => !i.mastered);
    return {
      all_active: active.length,
      wild_guess: active.filter((i) => i.revisionTag === 'wild_guess').length,
      lack_of_knowledge: active.filter((i) => i.revisionTag === 'lack_of_knowledge').length,
      silly_mistake: active.filter((i) => i.revisionTag === 'silly_mistake').length,
      time_trap: active.filter((i) => i.revisionTag === 'time_trap').length,
      bookmarks: testScopedItems.filter((i) => i.isBookmarked).length,
      mastered: testScopedItems.filter((i) => i.mastered).length,
    };
  }, [testScopedItems]);

  const categoryScopedItems = useMemo(() => {
    return testScopedItems.filter((i) => {
      if (categoryTab === 'mastered') return i.mastered;
      if (categoryTab === 'bookmarks') return i.isBookmarked;
      if (i.mastered) return false;
      if (categoryTab === 'all_active') return true;
      return i.revisionTag === categoryTab;
    });
  }, [testScopedItems, categoryTab]);

  const topics = useMemo(() => {
    const set = new Set<string>();
    categoryScopedItems.forEach((i) => set.add(i.topic));
    return Array.from(set).sort();
  }, [categoryScopedItems]);

  const filteredList = useMemo(() => {
    if (topicFilter === 'all') return categoryScopedItems;
    return categoryScopedItems.filter((i) => i.topic === topicFilter);
  }, [categoryScopedItems, topicFilter]);

  // Intelligent Diagnosis & Spaced Repetition Queue for current Exam/Test slice
  const intelligence = useMemo(() => {
    const now = Date.now();
    const active = testScopedItems.filter((i) => !i.mastered);
    const masteredCount = testScopedItems.filter((i) => i.mastered).length;
    const totalCount = testScopedItems.length;
    const readinessPct = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 100;
    const dueToday = active.filter((i) => i.nextReviewAt <= now);

    const wildGuessCount = active.filter((i) => i.revisionTag === 'wild_guess').length;
    const knowledgeGapCount = active.filter((i) => i.revisionTag === 'lack_of_knowledge').length;
    const sillyMistakeCount = active.filter((i) => i.revisionTag === 'silly_mistake').length;
    const timeTrapCount = active.filter((i) => i.revisionTag === 'time_trap').length;

    const tagTotals: Array<{ tag: RevisionTag; count: number }> = [
      { tag: 'wild_guess', count: wildGuessCount },
      { tag: 'lack_of_knowledge', count: knowledgeGapCount },
      { tag: 'silly_mistake', count: sillyMistakeCount },
      { tag: 'time_trap', count: timeTrapCount },
    ];
    tagTotals.sort((a, b) => b.count - a.count);
    const topCause = tagTotals[0] && tagTotals[0].count > 0 ? tagTotals[0] : null;

    // Conservative mark-recovery potential (avoiding negative penalties + converting silly/gap errors)
    const recoverableMarks = Number(
      (wildGuessCount * 0.66 + sillyMistakeCount * 2.66 + knowledgeGapCount * 2 + timeTrapCount * 1.5).toFixed(
        1
      )
    );

    const topicMap = new Map<string, number>();
    active.forEach((i) => topicMap.set(i.topic, (topicMap.get(i.topic) ?? 0) + 1));
    const topWeakTopics = Array.from(topicMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);

    return {
      activeCount: active.length,
      masteredCount,
      readinessPct,
      recoverableMarks,
      dueCount: dueToday.length,
      dueQueue: dueToday.length > 0 ? dueToday : active,
      topCause,
      topWeakTopics,
    };
  }, [testScopedItems]);

  // Group filteredList cleanly by Exam Type -> Test #N
  const groupedSections = useMemo(() => {
    const groups = new Map<
      string,
      {
        groupKey: string;
        examName: string;
        testTitle: string;
        testNumber: number | null;
        testLabel: string;
        items: UnifiedNotebookItem[];
      }
    >();

    filteredList.forEach((item) => {
      const groupKey = `${item.examName}::${item.testTitle}`;
      const existing = groups.get(groupKey);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.set(groupKey, {
          groupKey,
          examName: item.examName,
          testTitle: item.testTitle,
          testNumber: item.testNumber,
          testLabel: item.testLabel,
          items: [item],
        });
      }
    });

    return Array.from(groups.values()).sort((a, b) => {
      const examCmp = a.examName.localeCompare(b.examName);
      if (examCmp !== 0) return examCmp;
      if (a.testNumber !== null && b.testNumber !== null && a.testNumber !== b.testNumber) {
        return a.testNumber - b.testNumber;
      }
      return a.testTitle.localeCompare(b.testTitle);
    });
  }, [filteredList]);

  function buildFallbackOverlay(item: UnifiedNotebookItem): Omit<SavedVaultQuestion, 'savedAt'> {
    return {
      id: item.id,
      testId: item.testId,
      testTitle: item.testTitle,
      testNumber: item.testNumber,
      examId: item.examId,
      examName: item.examName,
      topic: item.topic,
      prompt: item.prompt,
      statements: item.statements,
      options: item.options,
      correctIndex: item.correctIndex,
      lastSelectedOption: item.lastSelectedOption ?? null,
      explanation: item.explanation,
      shortcutTip: item.shortcutTip,
      source: item.isMistake ? 'mistake' : 'bookmark',
      revisionTag: item.revisionTag,
      timeSpentSeconds: item.timeSpentSeconds,
      isBookmarked: item.isBookmarked,
      isMistake: item.isMistake,
      mastered: item.mastered,
      reviewCount: item.reviewCount,
      nextReviewAt: item.nextReviewAt,
      note: item.note,
    };
  }

  function toGradedSolution(item: UnifiedNotebookItem): GradedSolution {
    const selectedOption = item.lastSelectedOption ?? null;
    const outcome: GradedSolution['outcome'] =
      selectedOption === null
        ? item.isMistake
          ? 'skipped'
          : 'correct'
        : selectedOption === item.correctIndex
        ? 'correct'
        : 'incorrect';
    const validConfidence: ConfidenceTag | undefined =
      item.confidenceTag === 'sure' ||
      item.confidenceTag === 'fifty_fifty' ||
      item.confidenceTag === 'guess'
        ? item.confidenceTag
        : undefined;

    return {
      id: item.id,
      topic: item.topic,
      statements: item.statements,
      prompt: item.prompt,
      options: item.options,
      selectedOption,
      correctIndex: item.correctIndex,
      explanation: item.explanation,
      shortcutTip: item.shortcutTip,
      outcome,
      timeSpentSeconds: item.timeSpentSeconds ?? 0,
      confidenceTag: validConfidence,
    };
  }

  const syncItemCloudState = (
    item: UnifiedNotebookItem,
    overrides: {
      revisionTag?: RevisionTag;
      isBookmarked?: boolean;
      mastered?: boolean;
      note?: string;
    }
  ) => {
    if (!userId) return;
    void upsertPostTestQuestionToErrorNotebook({
      uid: userId,
      examName: item.examName,
      testTitle: item.testTitle,
      solution: toGradedSolution(item),
      revisionTag: overrides.revisionTag ?? item.revisionTag,
      examId: item.examId,
      testId: item.testId,
      isBookmarked: overrides.isBookmarked ?? item.isBookmarked,
      mastered: overrides.mastered ?? item.mastered,
      note: overrides.note ?? item.note,
    }).catch(() => undefined);
  };

  const handleToggleMastered = (item: UnifiedNotebookItem) => {
    const nextMastered = !item.mastered;
    if (userId) {
      if (item.hasCloudRecord) {
        void setErrorNotebookMastered(userId, item.id, nextMastered).catch(() => undefined);
      } else {
        syncItemCloudState(item, { mastered: nextMastered });
      }
    }
    setLocalItems(
      markVaultQuestionMastered(userId, item.id, nextMastered, buildFallbackOverlay(item))
    );
  };

  const handleToggleBookmark = (item: UnifiedNotebookItem) => {
    const nextBookmarked = !item.isBookmarked;
    if (userId) {
      if (item.hasCloudRecord) {
        void setErrorNotebookBookmarked(userId, item.id, nextBookmarked).catch(() => undefined);
      } else {
        syncItemCloudState(item, { isBookmarked: nextBookmarked });
      }
    }
    setLocalItems(
      toggleVaultQuestionBookmark(userId, item.id, buildFallbackOverlay(item))
    );
  };

  const handleChangeRevisionTag = (item: UnifiedNotebookItem, nextTag: RevisionTag) => {
    if (userId) {
      if (item.hasCloudRecord) {
        void updateErrorNotebookRevisionTag(userId, item.id, nextTag).catch(() => undefined);
      } else {
        syncItemCloudState(item, { revisionTag: nextTag });
      }
    }
    setLocalItems(
      updateVaultQuestionRevisionTag(userId, item.id, nextTag, buildFallbackOverlay(item))
    );
  };

  const handleSaveItemNote = (item: UnifiedNotebookItem) => {
    if (userId) {
      if (item.hasCloudRecord) {
        void updateErrorNotebookNote(userId, item.id, noteDraft).catch(() => undefined);
      } else {
        syncItemCloudState(item, { note: noteDraft });
      }
    }
    setLocalItems(
      updateVaultQuestionNote(
        userId,
        item.id,
        noteDraft,
        buildFallbackOverlay(item)
      )
    );
    setEditingNoteId(null);
  };

  const handleRemoveItem = (item: UnifiedNotebookItem) => {
    if (item.hasCloudRecord && userId) {
      void deleteErrorNotebookEntry(userId, item.id).catch(() => undefined);
    }
    setLocalItems(removeVaultQuestion(userId, item.id));
  };

  const handleBulkDelete = (targets: UnifiedNotebookItem[]) => {
    if (targets.length === 0) {
      setConfirmBulkDelete(null);
      return;
    }
    const cloudIds = targets.filter((t) => t.hasCloudRecord).map((t) => t.id);
    if (userId && cloudIds.length > 0) {
      void deleteMultipleErrorNotebookEntries(userId, cloudIds).catch(() => undefined);
    }
    const targetIds = new Set(targets.map((t) => t.id));
    let nextLocal = localItems;
    targetIds.forEach((id) => {
      nextLocal = removeVaultQuestion(userId, id);
    });
    setLocalItems(nextLocal);
    setConfirmBulkDelete(null);
  };

  const handleGenerateTwins = async (item: UnifiedNotebookItem) => {
    if (!userId) {
      onSignIn?.();
      return;
    }
    setLoadingTwinId(item.id);
    setTwinErrorById((prev) => ({ ...prev, [item.id]: '' }));
    try {
      const twins = await fetchMistakeTwins({
        prompt: item.prompt,
        topic: item.topic,
        explanation: item.explanation,
        examTag: item.examName,
        statements: item.statements,
      });
      setTwinsByItemId((prev) => ({ ...prev, [item.id]: twins }));
    } catch (err) {
      setTwinErrorById((prev) => ({
        ...prev,
        [item.id]: err instanceof Error ? err.message : 'Unable to generate twin questions.',
      }));
    } finally {
      setLoadingTwinId(null);
    }
  };

  const handleReattemptMistakes = (queue: UnifiedNotebookItem[]) => {
    if (queue.length === 0) return;
    if (onReattemptErrorNotebook) {
      const converted: TestQuestion[] = queue.slice(0, 25).map((item, idx) => ({
        id: item.id,
        testId: 'error_notebook_reattempt',
        examId: item.examId || 'exam_general',
        subjectId: '',
        topic: item.topic,
        prompt: item.prompt,
        statements: item.statements,
        options: item.options,
        correctIndex: item.correctIndex,
        explanation: item.explanation,
        shortcutTip: item.shortcutTip,
        orderIndex: idx,
        isFreeSample: true,
        isPublished: true,
      }));
      onReattemptErrorNotebook(converted);
      return;
    }
    setDrillQueue(queue);
    setDrillIndex(0);
    setDrillPicked(null);
    setDrillCorrectCount(0);
  };

  const handleDrillPick = (optIdx: number) => {
    if (!drillQueue || drillPicked !== null) return;
    const current = drillQueue[drillIndex];
    setDrillPicked(optIdx);
    if (optIdx === current.correctIndex) {
      setDrillCorrectCount((c) => c + 1);
      if (!current.mastered) {
        handleToggleMastered(current);
      }
    } else {
      setLocalItems(markVaultQuestionReviewed(userId, current.id, buildFallbackOverlay(current)));
    }
  };

  const handleNextDrill = () => {
    if (!drillQueue) return;
    if (drillIndex + 1 < drillQueue.length) {
      setDrillIndex((i) => i + 1);
      setDrillPicked(null);
    } else {
      setDrillQueue(null);
    }
  };

  // Interactive Drill Screen
  if (drillQueue && drillQueue[drillIndex]) {
    const q = drillQueue[drillIndex];
    const isAnswered = drillPicked !== null;
    const isRight = drillPicked === q.correctIndex;

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              Smart Revision Drill · Card {drillIndex + 1} of {drillQueue.length} · Score{' '}
              {drillCorrectCount}/{drillIndex + (isAnswered ? 1 : 0)}
            </p>
            <h1 className="text-xl font-bold text-[#0F172A] dark:text-white mt-1">
              {q.examName} · {q.testLabel}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setDrillQueue(null)}
            className="px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            Exit Drill
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="text-xs font-semibold text-amber-700 dark:text-[#FACC15]">
            {q.topic} · {REVISION_TAG_META[q.revisionTag].label}
          </div>
          <h2 className="text-lg font-semibold text-[#0F172A] dark:text-white leading-relaxed whitespace-pre-line">
            {q.prompt}
          </h2>

          <div className="space-y-3">
            {q.options.map((opt, idx) => {
              let style =
                'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-[#EAB308] text-slate-800 dark:text-slate-100';
              if (isAnswered) {
                if (idx === q.correctIndex) {
                  style =
                    'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-semibold';
                } else if (idx === drillPicked) {
                  style =
                    'border-red-400 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 font-semibold';
                } else {
                  style =
                    'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-slate-500';
                }
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handleDrillPick(idx)}
                  className={`w-full text-left p-4 rounded-xl border flex items-start gap-3 transition-colors cursor-pointer disabled:cursor-default ${style}`}
                >
                  <span className="font-mono text-xs font-bold mt-0.5">
                    {OPTION_LETTERS[idx]}.
                  </span>
                  <span className="text-sm leading-relaxed flex-1">{opt}</span>
                </button>
              );
            })}
          </div>

          {isAnswered && (
            <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold">
                {isRight ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-700 dark:text-emerald-300">
                      Correct — marked as Mastered!
                    </span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                    <span className="text-red-700 dark:text-red-300">
                      Scheduled for spaced repetition — correct option is{' '}
                      {OPTION_LETTERS[q.correctIndex]}.
                    </span>
                  </>
                )}
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <strong className="text-[#0F172A] dark:text-white">Explanation:</strong>{' '}
                {q.explanation}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleNextDrill}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer whitespace-nowrap shrink-0"
                >
                  {drillIndex + 1 < drillQueue.length ? 'Next Question' : 'Finish Drill'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Spaced-Repetition Flashcard Flip Mode Screen
  if (flashQueue && flashQueue[flashIndex]) {
    const card = flashQueue[flashIndex];
    const advanceFlash = (markMastered: boolean) => {
      if (markMastered && !card.mastered) {
        handleToggleMastered(card);
      } else {
        setLocalItems(markVaultQuestionReviewed(userId, card.id, buildFallbackOverlay(card)));
      }
      if (flashIndex + 1 < flashQueue.length) {
        setFlashIndex((i) => i + 1);
        setFlashFlipped(false);
      } else {
        setFlashQueue(null);
        setFlashFlipped(false);
      }
    };

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              Flashcard Recall Mode · Card {flashIndex + 1} of {flashQueue.length}
            </p>
            <h1 className="text-xl font-bold text-[#0F172A] dark:text-white mt-1">
              {card.examName} · {card.topic}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setFlashQueue(null)}
            className="px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            Exit Flashcards
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-4">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-[#FACC15]">
              {flashFlipped ? 'Answer & Concept' : 'Recall Prompt (Press Space or Click Flip)'}
            </p>
            <h2 className="text-lg font-semibold text-[#0F172A] dark:text-white leading-relaxed whitespace-pre-line">
              {card.prompt}
            </h2>

            {!flashFlipped ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-2">
                {card.options.map((opt, idx) => (
                  <div
                    key={idx}
                    className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200"
                  >
                    <span className="font-mono font-bold mr-2">{OPTION_LETTERS[idx]}.</span>
                    {opt}
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-sm text-emerald-800 dark:text-emerald-300 font-semibold">
                  Correct Answer: {OPTION_LETTERS[card.correctIndex]}.{' '}
                  {card.options[card.correctIndex]}
                </div>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  <strong className="text-[#0F172A] dark:text-white">Explanation:</strong>{' '}
                  {card.explanation}
                </div>
                {card.note && (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-950 dark:text-amber-200">
                    <strong>My Note:</strong> {card.note}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            {!flashFlipped ? (
              <button
                type="button"
                onClick={() => setFlashFlipped(true)}
                className="w-full py-3 px-5 text-sm font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer"
              >
                Flip Card to Reveal Answer
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => advanceFlash(false)}
                  className="flex-1 py-2.5 px-4 text-xs sm:text-sm font-bold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 border border-amber-200 dark:border-amber-500/30 rounded-xl cursor-pointer"
                >
                  Review Again Later
                </button>
                <button
                  type="button"
                  onClick={() => advanceFlash(true)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs sm:text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Got It — Mark Mastered
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-6">
      {/* Header (Clean — Formula Sheet removed as requested) */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono uppercase tracking-wider text-amber-700 dark:text-[#FACC15] font-bold">
            Smart Revision &amp; Mistake Vault
          </p>
          <h1 className="text-3xl font-extrabold text-[#0F172A] dark:text-white tracking-tight mt-1">
            Segregated Error &amp; Revision Notebook
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Organized uniquely by your attempted Exam &amp; Test Number—grouped by Wild Guess,
            Lack of Knowledge, Silly Mistake, and Time Trap.
          </p>
        </div>

        {filteredList.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              Print
            </button>
            <button
              type="button"
              onClick={() => {
                setFlashQueue(filteredList);
                setFlashIndex(0);
                setFlashFlipped(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-white bg-amber-50 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-slate-700 border border-amber-200 dark:border-slate-700 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <Layers className="w-4 h-4 text-[#EAB308]" />
              Flashcards ({filteredList.length})
            </button>
            <button
              type="button"
              onClick={() => handleReattemptMistakes(filteredList)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
            >
              <Target className="w-4 h-4" />
              Practice Filtered ({filteredList.length})
            </button>
          </div>
        )}
      </div>

      {/* Intelligent Revision Insights & Spaced-Repetition Due Strip */}
      {items.length > 0 && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-[#FACC15]">
                <Brain className="w-4 h-4" />
                Revision Intelligence
                {examFilter !== 'all' ? ` · ${examFilter}` : ''}
              </div>
              <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                Readiness {intelligence.readinessPct}%
              </span>
              {intelligence.recoverableMarks > 0 && (
                <span className="text-xs font-mono font-bold text-amber-700 dark:text-[#FACC15]">
                  +{intelligence.recoverableMarks} marks recoverable
                </span>
              )}
            </div>
            <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
              {intelligence.topCause
                ? `Primary score leak: ${REVISION_TAG_META[intelligence.topCause.tag].label} (${intelligence.topCause.count} pending)`
                : 'All saved items in this exam filter are mastered.'}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
              <span>
                Due for review today:{' '}
                <strong className="font-mono text-[#0F172A] dark:text-white">
                  {intelligence.dueCount}
                </strong>
              </span>
              {intelligence.topWeakTopics.length > 0 && (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span>Weak topics:</span>
                  {intelligence.topWeakTopics.map(([topicName, count]) => (
                    <button
                      key={topicName}
                      type="button"
                      onClick={() => {
                        setCategoryTab('all_active');
                        setTopicFilter(topicName);
                      }}
                      className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-[#FEF9C3] dark:hover:bg-amber-500/20 font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer transition-colors"
                    >
                      {topicName} ({count})
                    </button>
                  ))}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
            {categoryCounts.mastered > 0 &&
              (confirmBulkDelete === 'mastered' ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 dark:border-red-500/40">
                  <button
                    type="button"
                    onClick={() =>
                      handleBulkDelete(testScopedItems.filter((i) => i.mastered))
                    }
                    className="text-xs font-extrabold text-red-700 dark:text-red-300 cursor-pointer"
                  >
                    Confirm Clear {categoryCounts.mastered} Mastered
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(null)}
                    className="text-xs font-semibold text-slate-500 dark:text-slate-400 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete('mastered')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear Mastered ({categoryCounts.mastered})
                </button>
              ))}

            {intelligence.activeCount > 0 && (
              <button
                type="button"
                onClick={() => handleReattemptMistakes(intelligence.dueQueue)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Clock className="w-4 h-4" />
                Start Due-Today Drill ({intelligence.dueCount || intelligence.activeCount})
              </button>
            )}
          </div>
        </section>
      )}

      {/* Exam & Test Number Segregation Selectors */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              1. Exam Type (Your Exams)
            </label>
            <select
              value={examFilter}
              onChange={(e) => {
                setExamFilter(e.target.value);
                setTestFilter('all');
                setTopicFilter('all');
              }}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-xl"
            >
              <option value="all">All My Exams ({items.length})</option>
              {examOptions.map((ex) => (
                <option key={ex.name} value={ex.name}>
                  {ex.name} ({ex.count})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              2. Test Number / Paper
            </label>
            <select
              value={testFilter}
              onChange={(e) => {
                setTestFilter(e.target.value);
                setTopicFilter('all');
              }}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-xl"
            >
              <option value="all">All Tests ({examScopedItems.length})</option>
              {testOptions.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label} ({t.count})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
              3. Subject / Topic
            </label>
            <select
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-xl"
            >
              <option value="all">All Topics ({categoryScopedItems.length})</option>
              {topics.map((topic) => (
                <option key={topic} value={topic}>
                  {topic}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Reason Segregation Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
          {(
            [
              { id: 'all_active', label: `All Active (${categoryCounts.all_active})` },
              { id: 'wild_guess', label: `Wild Guess (${categoryCounts.wild_guess})` },
              {
                id: 'lack_of_knowledge',
                label: `Lack of Knowledge (${categoryCounts.lack_of_knowledge})`,
              },
              { id: 'silly_mistake', label: `Silly Mistake (${categoryCounts.silly_mistake})` },
              { id: 'time_trap', label: `Time Trap (${categoryCounts.time_trap})` },
              { id: 'bookmarks', label: `Bookmarked (${categoryCounts.bookmarks})` },
              { id: 'mastered', label: `Mastered (${categoryCounts.mastered})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setCategoryTab(t.id);
                setTopicFilter('all');
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                categoryTab === t.id
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                  : 'bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {/* Segregated List Grouped by Exam Type & Test Number */}
      {groupedSections.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
          <h2 className="text-lg font-bold text-[#0F172A] dark:text-white">
            {items.length === 0
              ? 'Your Revision Notebook is empty'
              : 'No questions match this Exam / Reason filter'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Attempt any mock test or open Solutions after completing a test to bookmark and tag
            questions under Wild Guess, Lack of Knowledge, Silly Mistake, or Time Trap.
          </p>
          <button
            type="button"
            onClick={onBrowseExams}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            Attempt a Mock Test
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {groupedSections.map((group) => (
            <section key={group.groupKey} className="space-y-4">
              {/* Group Header: Exam Type + Test # */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-[#FACC15]">
                    {group.examName}
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">/</span>
                  <h2 className="text-base font-extrabold text-[#0F172A] dark:text-white">
                    {group.testLabel}
                  </h2>
                </div>
                <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                  {group.items.length} {group.items.length === 1 ? 'question' : 'questions'}
                </span>
              </div>

              <div className="space-y-4">
                {group.items.map((item) => {
                  const twins = twinsByItemId[item.id];
                  const twinLoading = loadingTwinId === item.id;
                  const twinErr = twinErrorById[item.id];

                  return (
                    <article
                      key={item.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1.5 flex-1 min-w-[240px]">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-[#0F172A] dark:text-slate-100">
                              {item.topic}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700">·</span>
                            <span className="font-semibold text-amber-700 dark:text-[#FACC15]">
                              {REVISION_TAG_META[item.revisionTag].label}
                            </span>
                            {typeof item.timeSpentSeconds === 'number' &&
                              item.timeSpentSeconds > 0 && (
                                <>
                                  <span className="text-slate-300 dark:text-slate-700">·</span>
                                  <span className="font-mono text-slate-500 dark:text-slate-400">
                                    {item.timeSpentSeconds}s
                                  </span>
                                </>
                              )}
                          </div>
                          <p className="text-sm sm:text-base font-semibold text-[#0F172A] dark:text-white leading-relaxed whitespace-pre-line">
                            {item.prompt}
                          </p>
                          {item.statements && item.statements.length > 0 && (
                            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-700 dark:text-slate-300 pt-1">
                              {item.statements.map((st, sIdx) => (
                                <li key={sIdx}>{st}</li>
                              ))}
                            </ol>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
                          <button
                            type="button"
                            onClick={() => handleToggleBookmark(item)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              item.isBookmarked
                                ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-[#FACC15]'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-400'
                            }`}
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${item.isBookmarked ? 'fill-current' : ''}`}
                            />
                            {item.isBookmarked ? 'Saved' : 'Bookmark'}
                          </button>

                          <button
                            type="button"
                            disabled={twinLoading}
                            onClick={() => void handleGenerateTwins(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {twinLoading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            Generate 3 Twin Questions
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleMastered(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {item.mastered ? (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                Re-open
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                Mastered
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                            aria-label="Delete from Revision Notebook"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {item.options.map((opt, idx) => (
                          <div
                            key={idx}
                            className={`px-3 py-2 rounded-xl border ${
                              idx === item.correctIndex
                                ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-semibold'
                                : idx === item.lastSelectedOption
                                ? 'border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300'
                                : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <span className="font-mono font-bold mr-2">
                              {OPTION_LETTERS[idx]}.
                            </span>
                            {opt}
                          </div>
                        ))}
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        <strong className="text-[#0F172A] dark:text-white">Explanation:</strong>{' '}
                        {item.explanation}
                      </div>

                      {/* Inline Category Re-Classifier */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 print:hidden">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">
                          Tag:
                        </span>
                        {REVISION_TAGS.map((tagKey) => {
                          const active = item.revisionTag === tagKey;
                          return (
                            <button
                              key={tagKey}
                              type="button"
                              onClick={() => handleChangeRevisionTag(item, tagKey)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                active
                                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                                  : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-amber-400'
                              }`}
                            >
                              {REVISION_TAG_META[tagKey].shortLabel}
                            </button>
                          );
                        })}
                      </div>

                      {item.doubtNotes && (
                        <div className="p-3.5 rounded-xl bg-[#0F172A]/[0.03] dark:bg-slate-950/70 border border-amber-300/70 dark:border-[#FACC15]/30 text-xs text-slate-700 dark:text-slate-200 space-y-1">
                          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-[#FACC15] flex items-center gap-1.5">
                            <HelpCircle className="w-3.5 h-3.5" />
                            Saved Notes &amp; Clarifications
                          </p>
                          <p className="whitespace-pre-line leading-relaxed">{item.doubtNotes}</p>
                        </div>
                      )}

                      {twinErr && (
                        <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                          {twinErr}
                        </p>
                      )}

                      {/* Inline AI Mistake-Twin 3-Question Mini-Drill */}
                      {twins && twins.length > 0 && (
                        <div className="rounded-xl border border-amber-300 dark:border-[#FACC15]/40 bg-amber-50/60 dark:bg-amber-500/10 p-4 space-y-4">
                          <p className="text-xs font-extrabold uppercase tracking-wider text-amber-900 dark:text-[#FACC15] flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5" />
                            AI Mistake-Twin Drill (3 Conceptual Variants)
                          </p>
                          <div className="space-y-4">
                            {twins.map((tw, tIdx) => {
                              const pickKey = `${item.id}_${tIdx}`;
                              const picked = twinPicks[pickKey];
                              const answered = picked !== undefined;
                              return (
                                <div
                                  key={tIdx}
                                  className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
                                >
                                  <p className="text-xs font-bold text-[#0F172A] dark:text-white leading-relaxed">
                                    Twin {tIdx + 1}: {tw.prompt}
                                  </p>
                                  {tw.statements && tw.statements.length > 0 && (
                                    <ol className="list-decimal list-inside text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                                      {tw.statements.map((st, sIdx) => (
                                        <li key={sIdx}>{st}</li>
                                      ))}
                                    </ol>
                                  )}
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {tw.options.map((opt, oIdx) => {
                                      let cls =
                                        'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-200 hover:border-[#EAB308]';
                                      if (answered) {
                                        if (oIdx === tw.correctIndex) {
                                          cls =
                                            'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-semibold';
                                        } else if (oIdx === picked) {
                                          cls =
                                            'border-red-400 bg-red-50 dark:bg-red-500/20 text-red-700 dark:text-red-300';
                                        } else {
                                          cls =
                                            'border-slate-100 dark:border-slate-800 text-slate-400 opacity-70';
                                        }
                                      }
                                      return (
                                        <button
                                          key={oIdx}
                                          type="button"
                                          disabled={answered}
                                          onClick={() =>
                                            setTwinPicks((prev) => ({
                                              ...prev,
                                              [pickKey]: oIdx,
                                            }))
                                          }
                                          className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                                        >
                                          <span className="font-mono font-bold mr-1.5">
                                            {OPTION_LETTERS[oIdx]}.
                                          </span>
                                          {opt}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  {answered && (
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-lg">
                                      <strong className="text-[#0F172A] dark:text-white">
                                        Key Takeaway:
                                      </strong>{' '}
                                      {tw.explanation}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Personal Study Note Display / Inline Editor */}
                      {editingNoteId === item.id ? (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5 print:hidden">
                          <textarea
                            rows={2}
                            value={noteDraft}
                            onChange={(e) => setNoteDraft(e.target.value)}
                            placeholder="Add a personal elimination trick or syllabus pointer..."
                            className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308] resize-none"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingNoteId(null)}
                              className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveItemNote(item)}
                              className="px-3.5 py-1.5 text-xs font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg cursor-pointer"
                            >
                              Save Note
                            </button>
                          </div>
                        </div>
                      ) : item.note ? (
                        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-950 dark:text-amber-200 flex items-start justify-between gap-3">
                          <div>
                            <strong>My Note:</strong> {item.note}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(item.id);
                              setNoteDraft(item.note || '');
                            }}
                            className="text-[11px] font-bold text-amber-800 dark:text-[#FACC15] hover:underline shrink-0 cursor-pointer print:hidden"
                          >
                            Edit
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(item.id);
                            setNoteDraft('');
                          }}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-[#FACC15] cursor-pointer print:hidden"
                        >
                          <StickyNote className="w-3.5 h-3.5" />
                          Add personal revision note
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
