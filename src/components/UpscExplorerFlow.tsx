import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  ChevronRight,
  FileText,
  GitBranch,
  Landmark,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Play,
  Sparkles,
  Target,
  Timer,
} from 'lucide-react';
import { ActiveRecallHub } from './active-recall/ActiveRecallHub';
import { UPSC_BOARD_ID } from '../lib/upscTreeService';
import { listActiveExamDrafts, type ExamSessionDraft } from '../lib/studyVault';
import {
  hasActivePass,
  type ActiveRecallGame,
  type Exam,
  type ExamCategory,
  type MockTest,
  type PassPurchase,
  type ScheduledTestEvent,
  type SiteSettings,
  type TestAttempt,
  type UpscTreeNode,
  type UserProfile,
} from '../types/platform';

export type ExplorerScreenView = 'portal' | 'exams' | 'branch';

interface UpscExplorerFlowProps {
  siteSettings?: SiteSettings;
  nodes: UpscTreeNode[];
  legacyTests?: MockTest[];
  legacyExams?: Exam[];
  scheduledTests?: ScheduledTestEvent[];
  activeRecallGames?: ActiveRecallGame[];
  userId?: string | null;
  loading: boolean;
  userAttempts: TestAttempt[];
  userPasses: PassPurchase[];
  profile: UserProfile | null;
  isAdmin: boolean;
  seeding: boolean;
  todaySprintCompleted?: boolean;
  controlledView?: ExplorerScreenView;
  controlledPathIds?: string[];
  controlledExploreMode?: 'test_series' | 'active_recall';
  controlledRecallExamId?: string;
  onNavigationChange?: (view: ExplorerScreenView, pathIds: string[]) => void;
  onExploreModeChange?: (mode: 'test_series' | 'active_recall') => void;
  onStartUpscTest: (testNode: UpscTreeNode) => void;
  onStartDailyQuiz?: () => void;
  onOpenTestCalendar?: () => void;
  onEditHomeSettings?: () => void;
  onSignIn?: () => void;
  onUnlockPass: (category?: ExamCategory) => void;
  onSeedUpscTree: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

export function UpscExplorerFlow({
  siteSettings,
  nodes,
  legacyTests = [],
  legacyExams = [],
  scheduledTests = [],
  activeRecallGames = [],
  userId = null,
  loading,
  userAttempts,
  userPasses,
  profile,
  isAdmin,
  seeding,
  todaySprintCompleted = false,
  controlledView,
  controlledPathIds,
  controlledExploreMode,
  controlledRecallExamId,
  onNavigationChange,
  onExploreModeChange,
  onStartUpscTest,
  onStartDailyQuiz,
  onOpenTestCalendar,
  onEditHomeSettings,
  onSignIn,
  onUnlockPass,
  onSeedUpscTree,
  onNotify,
}: UpscExplorerFlowProps) {
  const [internalView, setInternalView] = useState<ExplorerScreenView>('portal');
  const [internalPathIds, setInternalPathIds] = useState<string[]>([]);
  const [internalExploreMode, setInternalExploreMode] = useState<'test_series' | 'active_recall'>(
    'test_series'
  );
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [activeSubjectTag, setActiveSubjectTag] = useState<string>('all');

  const view = controlledView ?? internalView;
  const pathIds = controlledPathIds ?? internalPathIds;
  const exploreMode = controlledExploreMode ?? internalExploreMode;
  const setExploreMode = (mode: 'test_series' | 'active_recall') => {
    if (onExploreModeChange) {
      onExploreModeChange(mode);
    } else {
      setInternalExploreMode(mode);
    }
  };
  const pathKey = pathIds.join('/');

  useEffect(() => {
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  }, [view, pathKey]);

  const updateNavigation = (nextView: ExplorerScreenView, nextPathIds: string[]) => {
    if (onNavigationChange) {
      onNavigationChange(nextView, nextPathIds);
    } else {
      setInternalView(nextView);
      setInternalPathIds(nextPathIds);
    }
  };

  void legacyTests;
  void legacyExams;
  void scheduledTests;
  void todaySprintCompleted;
  void onStartDailyQuiz;
  void onOpenTestCalendar;

  const hasPass = useMemo(() => {
    if (isAdmin || hasActivePass(profile)) return true;
    const now = Date.now();
    return userPasses.some(
      (p) => p.status === 'active' && p.validUntil && p.validUntil.toMillis() > now
    );
  }, [isAdmin, profile, userPasses]);

  const nodesById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Live paused/in-progress exam drafts for "Resume Test" badges on dashboard & test cards
  const activeDrafts = useMemo<ExamSessionDraft[]>(
    () => listActiveExamDrafts(profile?.uid),
    [profile?.uid, userAttempts.length, view]
  );

  const draftByTestId = useMemo(() => {
    const map = new Map<string, ExamSessionDraft>();
    for (const d of activeDrafts) {
      const existing = map.get(d.testId);
      if (!existing || d.updatedAt > existing.updatedAt) {
        map.set(d.testId, d);
      }
    }
    return map;
  }, [activeDrafts]);

  const topResumableEntry = useMemo(() => {
    for (const draft of activeDrafts) {
      const node = nodesById.get(draft.testId);
      if (node && node.nodeType === 'test' && node.isPublished !== false) {
        return { draft, node };
      }
    }
    return null;
  }, [activeDrafts, nodesById]);

  const sortNodes = (list: UpscTreeNode[]) =>
    [...list].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
    );

  // Top-level Exam cards displayed on Page 2
  const topExamNodes = useMemo(() => {
    return sortNodes(
      nodes.filter(
        (n) =>
          n.nodeType === 'exam' &&
          (n.parentId === UPSC_BOARD_ID || !n.parentId || !nodesById.has(n.parentId))
      )
    );
  }, [nodes, nodesById]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, UpscTreeNode[]>();
    for (const n of nodes) {
      if (n.nodeType === 'board') continue;
      const arr = map.get(n.parentId) || [];
      arr.push(n);
      map.set(n.parentId, arr);
    }
    return map;
  }, [nodes]);

  // Count all playable tests nested at any depth beneath a node
  const countDescendantTests = (nodeId: string): number => {
    const seen = new Set<string>();
    const queue = [nodeId];
    let total = 0;
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const kids = childrenByParent.get(id) || [];
      for (const kid of kids) {
        if (kid.nodeType === 'test') {
          total += 1;
        } else {
          queue.push(kid.id);
        }
      }
    }
    return total;
  };

  // Count direct child tracks (sub-exams + test series tabs)
  const countDirectTracks = (nodeId: string): number =>
    (childrenByParent.get(nodeId) || []).filter(
      (c) => c.nodeType === 'sub_exam' || c.nodeType === 'exam' || c.nodeType === 'category'
    ).length;

  const pathNodes = useMemo(
    () =>
      pathIds
        .map((id) => {
          const matchFromTop = topExamNodes.find((e) => e.id === id);
          return matchFromTop || nodesById.get(id);
        })
        .filter((n): n is UpscTreeNode => Boolean(n)),
    [pathIds, topExamNodes, nodesById]
  );

  const currentNode = pathNodes.length > 0 ? pathNodes[pathNodes.length - 1] : null;

  const directSubExams = useMemo(
    () =>
      currentNode
        ? sortNodes(
            (childrenByParent.get(currentNode.id) || []).filter(
              (c) => c.nodeType === 'sub_exam' || c.nodeType === 'exam'
            )
          )
        : [],
    [currentNode, childrenByParent]
  );

  const directCategories = useMemo(
    () =>
      currentNode
        ? sortNodes(
            (childrenByParent.get(currentNode.id) || []).filter((c) => c.nodeType === 'category')
          )
        : [],
    [currentNode, childrenByParent]
  );

  const directTests = useMemo(
    () =>
      currentNode
        ? sortNodes(
            (childrenByParent.get(currentNode.id) || []).filter((c) => c.nodeType === 'test')
          )
        : [],
    [currentNode, childrenByParent]
  );

  // Nearest exam/sub_exam ancestor for marking fallback on tests
  const nearestExamWithMarking = useMemo(() => {
    for (let i = pathNodes.length - 1; i >= 0; i -= 1) {
      const n = pathNodes[i];
      if ((n.nodeType === 'exam' || n.nodeType === 'sub_exam') && n.defaultMarking) {
        return n;
      }
    }
    return null;
  }, [pathNodes]);

  const bestAttemptByTestId = useMemo(() => {
    const map = new Map<string, TestAttempt>();
    userAttempts.forEach((a) => {
      const prev = map.get(a.testId);
      if (!prev || a.score > prev.score) map.set(a.testId, a);
    });
    return map;
  }, [userAttempts]);

  const goToPortal = () => {
    updateNavigation('portal', []);
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  };

  const goToExams = () => {
    updateNavigation('exams', []);
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  };

  const enterNode = (nodeId: string) => {
    updateNavigation('branch', [...pathIds, nodeId]);
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  };

  const jumpToPathIndex = (index: number) => {
    updateNavigation('branch', pathIds.slice(0, index + 1));
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  };

  // Resolve currently active horizontal section tab (defaults to first section left-to-right)
  const resolvedCategoryId = useMemo(() => {
    if (directCategories.length === 0) return null;
    if (activeCategoryId === '__all__') return '__all__';
    if (activeCategoryId && directCategories.some((c) => c.id === activeCategoryId)) {
      return activeCategoryId;
    }
    return directCategories[0].id;
  }, [directCategories, activeCategoryId]);

  const activeCategoryNode = useMemo(
    () =>
      resolvedCategoryId && resolvedCategoryId !== '__all__'
        ? directCategories.find((c) => c.id === resolvedCategoryId) ?? null
        : null,
    [directCategories, resolvedCategoryId]
  );

  // All tests belonging to the currently selected horizontal section tab (strictly following Admin order)
  const testsForSelectedSection = useMemo(() => {
    if (directCategories.length === 0) return [];
    if (resolvedCategoryId === '__all__') {
      const catRank = new Map(directCategories.map((c, idx) => [c.id, idx]));
      return nodes
        .filter((n) => n.nodeType === 'test' && catRank.has(n.parentId))
        .sort(
          (a, b) =>
            (catRank.get(a.parentId) ?? 0) - (catRank.get(b.parentId) ?? 0) ||
            (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
            a.title.localeCompare(b.title)
        );
    }
    if (!resolvedCategoryId) return [];
    return sortNodes(
      (childrenByParent.get(resolvedCategoryId) || []).filter((c) => c.nodeType === 'test')
    );
  }, [directCategories, resolvedCategoryId, nodes, childrenByParent]);

  // Distinct subject/section tags inside the active section tab (for secondary horizontal filter)
  const subjectSectionTags = useMemo(() => {
    const tags = new Set<string>();
    testsForSelectedSection.forEach((t) => {
      const tag = t.sectionTag?.trim();
      if (tag) tags.add(tag);
    });
    return Array.from(tags);
  }, [testsForSelectedSection]);

  const displayedSectionTests = useMemo(() => {
    if (activeSubjectTag === 'all' || !subjectSectionTags.includes(activeSubjectTag)) {
      return testsForSelectedSection;
    }
    return testsForSelectedSection.filter(
      (t) => (t.sectionTag?.trim() || '') === activeSubjectTag
    );
  }, [testsForSelectedSection, activeSubjectTag, subjectSectionTags]);

  const totalDirectCategoryTests = useMemo(
    () => directCategories.reduce((sum, cat) => sum + countDescendantTests(cat.id), 0),
    [directCategories, childrenByParent]
  );

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    []
  );

  const categoryIcon = (type?: string) => {
    if (type === 'full') return Target;
    if (type === 'pyp') return FileText;
    return Layers;
  };

  const renderTestRows = (tests: UpscTreeNode[], emptyLabel: string) => {
    if (tests.length === 0) {
      return (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{emptyLabel}</p>
        </div>
      );
    }

    return (
      <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {tests.map((testNode, idx) => {
          const isMainsTest =
            testNode.testStage === 'mains_qcab' ||
            ((!Array.isArray(testNode.questions) || testNode.questions.length === 0) &&
              Array.isArray(testNode.mainsPrompts) &&
              testNode.mainsPrompts.length > 0);
          const qCount = isMainsTest
            ? Array.isArray(testNode.mainsPrompts)
              ? testNode.mainsPrompts.length
              : 0
            : Array.isArray(testNode.questions)
            ? testNode.questions.length
            : 0;
          const pos =
            testNode.marksPerCorrect ?? nearestExamWithMarking?.defaultMarking?.positive ?? 2;
          const neg =
            testNode.negativeMarks ?? nearestExamWithMarking?.defaultMarking?.negative ?? 0.66;
          const totalMarks =
            testNode.totalMarks ??
            (isMainsTest && Array.isArray(testNode.mainsPrompts)
              ? testNode.mainsPrompts.reduce((sum, p) => sum + p.marks, 0)
              : Math.round(qCount * pos * 100) / 100);
          const duration = testNode.durationMinutes ?? 60;
          const isFree = testNode.isFree !== false;
          const unlocked = isFree || hasPass;
          const best = bestAttemptByTestId.get(testNode.id);
          const activeDraft = draftByTestId.get(testNode.id);
          const draftAnswered = activeDraft ? Object.keys(activeDraft.answers || {}).length : 0;
          const draftTotal = activeDraft?.totalQuestions || qCount;
          const draftMinsLeft = activeDraft
            ? Math.max(1, Math.ceil((activeDraft.secondsLeft || 0) / 60))
            : 0;
          const parentCat = nodesById.get(testNode.parentId);
          const testNumLabel = String(idx + 1).padStart(2, '0');

          return (
            <div
              key={testNode.id}
              className="p-5 sm:p-6 hover:bg-[#FFFDF7] dark:hover:bg-slate-800/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-4 min-w-0">
                <div
                  aria-label={`Test ${testNumLabel}`}
                  className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[#0F172A] dark:text-[#FACC15] font-mono tabular-nums text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5"
                >
                  {testNumLabel}
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-bold ${
                        isFree
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-[#FACC15]'
                      }`}
                    >
                      {isFree ? 'Free' : 'Pro Pass'}
                    </span>
                    {isMainsTest && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="font-bold text-indigo-700 dark:text-indigo-300">
                          Mains QCAB
                        </span>
                      </>
                    )}
                    {resolvedCategoryId === '__all__' && parentCat && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          {parentCat.title}
                        </span>
                      </>
                    )}
                    {testNode.sectionTag && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 font-medium">
                          {testNode.sectionTag}
                        </span>
                      </>
                    )}
                    {activeDraft && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEF9C3] dark:bg-amber-500/20 border border-[#FACC15]/70 text-[#0F172A] dark:text-[#FACC15] font-mono tabular-nums font-bold text-[11px]">
                          <Timer className="w-3 h-3" />
                          Resume · {draftAnswered}/{draftTotal} Answered
                          {activeDraft.mode === 'timed' ? ` · ${draftMinsLeft}m left` : ''}
                        </span>
                      </>
                    )}
                    {best && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Best {best.score}/{best.maxScore}
                        </span>
                      </>
                    )}
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-[#0F172A] dark:text-white">
                    {testNode.title}
                  </h3>

                  {testNode.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {testNode.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>
                      {qCount} {isMainsTest ? 'Prompts' : 'Qs'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{totalMarks} Marks</span>
                    <span aria-hidden="true">·</span>
                    <span>{duration} Mins</span>
                    {!isMainsTest && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          +{pos} / -{neg}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="shrink-0 flex flex-wrap sm:flex-nowrap items-center gap-2">
                {unlocked ? (
                  <button
                    type="button"
                    disabled={qCount === 0}
                    onClick={() => onStartUpscTest(testNode)}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all duration-150 hover:scale-[1.02] active:scale-[0.98] cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      activeDraft
                        ? 'bg-[#0F172A] hover:bg-slate-800 text-[#FACC15] dark:bg-[#FACC15] dark:hover:bg-[#EAB308] dark:text-[#0F172A]'
                        : 'bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A]'
                    }`}
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>
                      {activeDraft
                        ? 'Resume Test'
                        : isMainsTest
                        ? 'Open QCAB'
                        : best
                        ? 'Re-Attempt Fresh'
                        : 'Start Test'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onUnlockPass()}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-[#FACC15] font-bold text-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Lock className="w-4 h-4" />
                    <span>Unlock Pro Pass</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <section
      className={`max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 ${
        view === 'portal' ? 'py-10 sm:py-14' : 'py-8 sm:py-10'
      }`}
    >
      {/* Dynamic Clickable Breadcrumb Trail */}
      {view !== 'portal' && (
        <div className="mb-8 flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
          <nav
            aria-label="Exam navigation breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm font-medium"
          >
            <button
              type="button"
              onClick={goToPortal}
              className="text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Explore Exams
            </button>

            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />

            <button
              type="button"
              onClick={goToExams}
              className={`transition-colors cursor-pointer whitespace-nowrap ${
                view === 'exams'
                  ? 'text-[#0F172A] dark:text-white font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              Exams
            </button>

            {pathNodes.map((node, idx) => {
              const isCurrent = idx === pathNodes.length - 1;
              return (
                <span key={node.id} className="inline-flex items-center gap-1.5">
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  {isCurrent ? (
                    <span className="text-[#0F172A] dark:text-white font-bold whitespace-nowrap">
                      {node.title}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => jumpToPathIndex(idx)}
                      className="text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {node.title}
                    </button>
                  )}
                </span>
              );
            })}
          </nav>
        </div>
      )}

      {/* Loading State */}
      {loading ? (
        <div className="max-w-xl mx-auto w-full rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-[#EAB308] mx-auto" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Loading exams...</p>
        </div>
      ) : (
        <>
          {/* ============================================================== */}
          {/* PAGE 1 — SIMPLE, UNIQUE & SYMMETRICAL CENTERPIECE              */}
          {/* ============================================================== */}
          {view === 'portal' && (
            <div
              key="screen-portal"
              className="w-full max-w-4xl mx-auto min-h-[calc(100vh-16rem)] flex flex-col items-center justify-center gap-6"
            >
              <div className="relative w-full rounded-[2rem] bg-[#0F172A] text-white border border-slate-800/90 overflow-hidden shadow-xl">
                {/* Symmetrical Top & Bottom Hairline Gold Accents */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#FACC15] to-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-transparent via-[#FACC15]/50 to-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 -top-28 -translate-x-1/2 h-64 w-96 rounded-full bg-[#FACC15]/10 blur-3xl"
                />

                {onEditHomeSettings && (
                  <button
                    type="button"
                    onClick={onEditHomeSettings}
                    className="absolute top-5 right-5 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-[11px] font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3 h-3 text-[#FACC15]" />
                    Edit Text
                  </button>
                )}

                <div className="relative px-6 sm:px-12 py-12 sm:py-16 text-center flex flex-col items-center space-y-7">
                  {/* Unique Centered Meridian Compass Emblem */}
                  <div
                    aria-hidden="true"
                    className="w-14 h-14 rounded-2xl bg-white/[0.04] border border-[#FACC15]/30 flex items-center justify-center"
                  >
                    <svg viewBox="0 0 64 64" className="w-8 h-8">
                      <circle cx="32" cy="32" r="24" fill="none" stroke="#FACC15" strokeWidth="1.2" opacity="0.55" />
                      <circle cx="32" cy="32" r="14" fill="none" stroke="#FACC15" strokeWidth="1" strokeDasharray="2 3" opacity="0.7" />
                      <polygon
                        points="32,8 36,28 56,32 36,36 32,56 28,36 8,32 28,28"
                        fill="none"
                        stroke="#FACC15"
                        strokeWidth="1.4"
                      />
                      <circle cx="32" cy="32" r="3" fill="#FACC15" />
                    </svg>
                  </div>

                  {/* Quiet Centered Metadata Line */}
                  <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-300">
                    <span className="text-[#FACC15] font-semibold tracking-wide">
                      {siteSettings?.heroKicker?.trim() || 'One Vault · Every Competitive Exam'}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">{todayFormatted}</span>
                  </div>

                  {/* Balanced Centered Display Headline & All-Exam Tagline */}
                  {(() => {
                    const rawHeadline =
                      siteSettings?.heroHeadline?.trim() ||
                      'Every Exam. One Unstoppable Score.';
                    const dotIdx = rawHeadline.indexOf('. ');
                    const hasSplit = dotIdx > 0 && dotIdx < rawHeadline.length - 3;
                    const primaryPart = hasSplit ? rawHeadline.slice(0, dotIdx + 1) : rawHeadline;
                    const accentPart = hasSplit ? rawHeadline.slice(dotIdx + 2) : '';
                    return (
                      <div className="max-w-2xl mx-auto space-y-4">
                        <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.08] text-balance">
                          {primaryPart}
                          {accentPart ? (
                            <>
                              {' '}
                              <span className="text-[#FACC15]">{accentPart}</span>
                            </>
                          ) : null}
                        </h1>
                        <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl mx-auto">
                          {siteSettings?.heroSubtitle?.trim() ||
                            'From UPSC, Banking, and SSC to State PSC, Railways, and Defence — master every exam with real mocks, Active Recall games, and visual progress graphs.'}
                        </p>
                        <p className="pt-1 font-mono text-[11px] sm:text-xs tracking-wide text-slate-400">
                          UPSC · Banking · SSC · State PSC · Railways · Defence · More
                        </p>
                      </div>
                    );
                  })()}

                  {/* Single Centered Primary Action */}
                  <div className="pt-1 flex flex-col items-center justify-center gap-2.5 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={goToExams}
                      className="group w-full sm:w-auto min-w-[230px] inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] hover:-translate-y-0.5 active:scale-[0.99] text-[#0F172A] font-extrabold text-sm sm:text-base shadow-lg shadow-[#FACC15]/15 transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F172A]"
                    >
                      <Landmark className="w-4 h-4 shrink-0" />
                      <span>{siteSettings?.heroCtaLabel?.trim() || 'Explore All Exams'}</span>
                      <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                    </button>
                    <p className="text-[11px] sm:text-xs text-slate-400">
                      {siteSettings?.heroCtaNote?.trim() ||
                        'Free sample mocks ready across every exam track'}
                    </p>
                  </div>

                  {/* Symmetrical 3-Column All-Exam Hairline Pillar Strip */}
                  <div className="w-full max-w-xl pt-7 mt-1 border-t border-white/10 grid grid-cols-3 divide-x divide-white/10">
                    <div className="px-2 sm:px-4 space-y-0.5">
                      <p className="font-mono text-sm sm:text-base font-bold text-white tabular-nums">
                        All Exams
                      </p>
                      <p className="text-[11px] sm:text-xs text-slate-400">
                        Full, Sectional &amp; PYQs
                      </p>
                    </div>
                    <div className="px-2 sm:px-4 space-y-0.5">
                      <p className="font-mono text-sm sm:text-base font-bold text-white">
                        CBT &amp; OMR
                      </p>
                      <p className="text-[11px] sm:text-xs text-slate-400">Real Exam-Hall Modes</p>
                    </div>
                    <div className="px-2 sm:px-4 space-y-0.5">
                      <p className="font-mono text-sm sm:text-base font-bold text-[#FACC15]">
                        Active Recall
                      </p>
                      <p className="text-[11px] sm:text-xs text-slate-400">Games &amp; Progress Graphs</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Single Slim Paused-Test Resume Strip (only shown if a test is actively paused) */}
              {topResumableEntry && (
                <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Timer className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Paused Test · {Object.keys(topResumableEntry.draft.answers || {}).length}/
                        {topResumableEntry.draft.totalQuestions ||
                          topResumableEntry.node.questions?.length ||
                          0}{' '}
                        answered
                      </p>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                        {topResumableEntry.node.title}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartUpscTest(topResumableEntry.node)}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Resume</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* PAGE 2 — TOP-LEVEL EXAMS GRID                                  */}
          {/* ============================================================== */}
          {(view === 'exams' || (view === 'branch' && !currentNode)) && (
            <div
              key="screen-exams"
              className="space-y-8"
            >
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div className="space-y-1">
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
                    {exploreMode === 'active_recall' ? 'Active Recall Arena' : 'Select Your Exam'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {exploreMode === 'active_recall'
                      ? 'Pick an exam below to play Crosswords, Logic Puzzles, Match Pairs, Flashcards, and Cloze drills.'
                      : 'Choose an exam below to explore sub-exams, test series, and practice papers.'}
                  </p>
                </div>
                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {exploreMode === 'test_series'
                    ? `${topExamNodes.length} ${topExamNodes.length === 1 ? 'exam' : 'exams'} available`
                    : 'Crosswords · Puzzles · Flashcards'}
                </p>
              </div>

              {/* Dual Mode Selector: Test Series vs Active Recall */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setExploreMode('test_series')}
                  className={`text-left rounded-2xl border p-5 transition-all cursor-pointer flex items-start gap-4 ${
                    exploreMode === 'test_series'
                      ? 'bg-[#0F172A] text-white border-[#0F172A] dark:border-[#FACC15] shadow-md'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15]'
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      exploreMode === 'test_series'
                        ? 'bg-[#FACC15] text-[#0F172A]'
                        : 'bg-[#FEF9C3] text-[#0F172A] dark:bg-slate-800 dark:text-[#FACC15]'
                    }`}
                  >
                    <Target className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-lg font-extrabold">Test Series</span>
                      {exploreMode === 'test_series' && (
                        <span className="px-2 py-0.5 rounded-md bg-[#FACC15] text-[#0F172A] text-[10px] font-extrabold uppercase">
                          Selected
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs leading-relaxed ${
                        exploreMode === 'test_series'
                          ? 'text-slate-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Exam-hall CBT &amp; OMR mocks, sectional drills, and previous year papers across exams.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setExploreMode('active_recall')}
                  className={`text-left rounded-2xl border p-5 transition-all cursor-pointer flex items-start gap-4 ${
                    exploreMode === 'active_recall'
                      ? 'bg-[#0F172A] text-white border-[#0F172A] dark:border-[#FACC15] shadow-md'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15]'
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      exploreMode === 'active_recall'
                        ? 'bg-[#FACC15] text-[#0F172A]'
                        : 'bg-[#FEF9C3] text-[#0F172A] dark:bg-slate-800 dark:text-[#FACC15]'
                    }`}
                  >
                    <Brain className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-lg font-extrabold">Active Recall</span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-[#FACC15] text-[10px] font-extrabold uppercase">
                        {exploreMode === 'active_recall' ? 'Selected' : 'Paid Course'}
                      </span>
                    </div>
                    <p
                      className={`text-xs leading-relaxed ${
                        exploreMode === 'active_recall'
                          ? 'text-slate-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Interactive Crosswords, Logic Puzzles, Match Pairs, Flashcards, and Cloze drills included with each exam pass.
                    </p>
                  </div>
                </button>
              </div>

              {exploreMode === 'active_recall' ? (
                <ActiveRecallHub
                  games={activeRecallGames}
                  upscNodes={nodes}
                  userId={userId}
                  profile={profile}
                  userPasses={userPasses}
                  isAdmin={isAdmin}
                  initialExamId={controlledRecallExamId}
                  embedded
                  onSignIn={onSignIn}
                  onUnlockPass={(cat) => onUnlockPass(cat)}
                  onNotify={onNotify}
                />
              ) : topExamNodes.length === 0 ? (
                <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center mx-auto">
                    <Landmark className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-[#0F172A] dark:text-white">UPSC</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No exams published yet.
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={seeding}
                      onClick={onSeedUpscTree}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] font-bold text-xs transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {seeding ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      <span>{seeding ? 'Setting up UPSC...' : 'Publish Default UPSC Exam'}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {topExamNodes.map((exam, idx) => {
                    const testCount = countDescendantTests(exam.id);
                    const trackCount = countDirectTracks(exam.id);
                    const pos = exam.defaultMarking?.positive ?? 2;
                    const neg = exam.defaultMarking?.negative ?? 0.66;
                    const indexLabel = String(idx + 1).padStart(2, '0');

                    return (
                      <button
                        key={exam.id}
                        type="button"
                        onClick={() => enterNode(exam.id)}
                        className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-900 p-6 transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.99] hover:shadow-md flex flex-col justify-between gap-6 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                      >
                        <div className="space-y-4">
                          <div className="flex items-center justify-between gap-3">
                            <div className="w-11 h-11 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
                              <Landmark className="w-5 h-5" />
                            </div>
                            <span className="text-xs font-mono tabular-nums font-semibold text-slate-400">
                              {indexLabel}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            <h3 className="font-display text-xl font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors">
                              {exam.title}
                            </h3>
                            {exam.description && (
                              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                                {exam.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-500">
                            <span>
                              {trackCount} {trackCount === 1 ? 'Track' : 'Tracks'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {testCount} {testCount === 1 ? 'Test' : 'Tests'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              +{pos}/-{neg}
                            </span>
                          </div>
                          <span className="w-8 h-8 rounded-lg bg-[#FEF9C3] group-hover:bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0 transition-colors">
                            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* DYNAMIC RECURSIVE BRANCH VIEW (Sub-Exams, Series Tabs & Tests) */}
          {/* ============================================================== */}
          {view === 'branch' && currentNode && (
            <div
              key={`screen-branch-${currentNode.id}`}
              className="space-y-8"
            >
              <div className="space-y-1">
                <p className="text-xs font-semibold text-amber-700 dark:text-[#FACC15]">
                  {pathNodes.map((n) => n.title).join(' · ')}
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
                  {currentNode.nodeType === 'category'
                    ? currentNode.title
                    : directSubExams.length > 0 && directCategories.length === 0
                    ? `Select Sub-Exam`
                    : `Explore ${currentNode.title}`}
                </h2>
              </div>

              {/* 1. Nested Sub-Exams (if present under current Exam / Sub-Exam) */}
              {directSubExams.length > 0 && (
                <div className="space-y-3">
                  {directCategories.length > 0 && (
                    <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      Sub-Exams &amp; Stages
                    </h3>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {directSubExams.map((sub, idx) => {
                      const subTests = countDescendantTests(sub.id);
                      const subTracks = countDirectTracks(sub.id);
                      const pos = sub.defaultMarking?.positive ?? 2;
                      const neg = sub.defaultMarking?.negative ?? 0.66;
                      const subIndexLabel = String(idx + 1).padStart(2, '0');

                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => enterNode(sub.id)}
                          className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-900 p-6 transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.99] hover:shadow-md flex flex-col justify-between gap-6 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                        >
                          <div className="space-y-3.5">
                            <div className="flex items-center justify-between gap-3">
                              <div className="w-11 h-11 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center">
                                <GitBranch className="w-5 h-5" />
                              </div>
                              <span className="text-xs font-mono tabular-nums font-semibold text-slate-400">
                                {subIndexLabel}
                              </span>
                            </div>
                            <div className="space-y-1.5">
                              <h3 className="text-lg font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors">
                                {sub.title}
                              </h3>
                              {sub.description && (
                                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                                  {sub.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              <span>
                                {subTracks} {subTracks === 1 ? 'Track' : 'Tracks'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {subTests} {subTests === 1 ? 'Test' : 'Tests'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                +{pos}/-{neg}
                              </span>
                            </div>
                            <span className="w-8 h-8 rounded-lg bg-[#FEF9C3] group-hover:bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0 transition-colors">
                              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. Horizontal Left-to-Right Section Tabs + Instant Tests Display */}
              {directCategories.length > 0 && (
                <div className="space-y-5">
                  {/* Horizontal Left-to-Right Section Tab Bar */}
                  <div className="border-b border-slate-200 dark:border-slate-800">
                    <div
                      role="tablist"
                      aria-label="Exam sections"
                      className="flex items-center gap-2 overflow-x-auto pb-3 -mb-px scrollbar-thin"
                    >
                      {directCategories.map((cat) => {
                        const Icon = categoryIcon(cat.categoryType);
                        const count = countDescendantTests(cat.id);
                        const isActive = resolvedCategoryId === cat.id;

                        return (
                          <button
                            key={cat.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => {
                              setActiveCategoryId(cat.id);
                              setActiveSubjectTag('all');
                            }}
                            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                              isActive
                                ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15] shadow-xs'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] hover:text-[#0F172A] dark:hover:text-white'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span>{cat.title}</span>
                            <span
                              className={`text-[11px] font-mono tabular-nums ${
                                isActive
                                  ? 'text-[#FACC15]/85 dark:text-[#0F172A]/80'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {count}
                            </span>
                          </button>
                        );
                      })}

                      {directCategories.length > 1 && (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={resolvedCategoryId === '__all__'}
                          onClick={() => {
                            setActiveCategoryId('__all__');
                            setActiveSubjectTag('all');
                          }}
                          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                            resolvedCategoryId === '__all__'
                              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15] shadow-xs'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] hover:text-[#0F172A] dark:hover:text-white'
                          }`}
                        >
                          <span>All Tests</span>
                          <span
                            className={`text-[11px] font-mono tabular-nums ${
                              resolvedCategoryId === '__all__'
                                ? 'text-[#FACC15]/85 dark:text-[#0F172A]/80'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {totalDirectCategoryTests}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Active Section Description & Optional Horizontal Subject Strip */}
                  <div className="space-y-3">
                    {activeCategoryNode?.description && (
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                        {activeCategoryNode.description}
                      </p>
                    )}

                    {subjectSectionTags.length > 1 && (
                      <div
                        role="tablist"
                        aria-label="Subject sections"
                        className="flex items-center gap-1.5 overflow-x-auto pb-1"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={activeSubjectTag === 'all'}
                          onClick={() => setActiveSubjectTag('all')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            activeSubjectTag === 'all'
                              ? 'bg-[#FEF9C3] dark:bg-amber-500/20 text-[#0F172A] dark:text-[#FACC15] border border-[#FACC15]/80'
                              : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-transparent hover:text-[#0F172A] dark:hover:text-white'
                          }`}
                        >
                          All Sections ({testsForSelectedSection.length})
                        </button>
                        {subjectSectionTags.map((tag) => {
                          const tagCount = testsForSelectedSection.filter(
                            (t) => (t.sectionTag?.trim() || '') === tag
                          ).length;
                          const selected = activeSubjectTag === tag;
                          return (
                            <button
                              key={tag}
                              type="button"
                              role="tab"
                              aria-selected={selected}
                              onClick={() => setActiveSubjectTag(tag)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                selected
                                  ? 'bg-[#FEF9C3] dark:bg-amber-500/20 text-[#0F172A] dark:text-[#FACC15] border border-[#FACC15]/80'
                                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border border-transparent hover:text-[#0F172A] dark:hover:text-white'
                              }`}
                            >
                              {tag}{' '}
                              <span className="font-mono tabular-nums opacity-75">({tagCount})</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* All Tests inside Selected Horizontal Section */}
                  <div key={`${resolvedCategoryId}-${activeSubjectTag}`}>
                    {renderTestRows(
                      displayedSectionTests,
                      `No tests published in ${activeCategoryNode?.title || 'this section'} yet.`
                    )}
                  </div>
                </div>
              )}

              {/* 3. Direct Category View Fallback (if navigated directly into a category node) */}
              {currentNode.nodeType === 'category' &&
                renderTestRows(
                  directTests,
                  `No tests published in ${currentNode.title} yet.`
                )}

              {/* Empty state for an Exam/Sub-Exam that has neither Sub-Exams nor Test Series Tabs */}
              {currentNode.nodeType !== 'category' &&
                directSubExams.length === 0 &&
                directCategories.length === 0 && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
                    <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                      No sub-exams or test series created under {currentNode.title} yet.
                    </p>
                  </div>
                )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
