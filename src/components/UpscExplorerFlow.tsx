import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Brain,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Compass,
  FileText,
  Flame,
  GitBranch,
  Landmark,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Play,
  Radio,
  Sliders,
  Sparkles,
  Target,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import { ActiveRecallHub } from './active-recall/ActiveRecallHub';
import { AnimatedPadlock, UnlockSheenOverlay } from './MotionPrimitives';
import { ACTIVE_RECALL_ROOT_ID } from '../data/seedActiveRecall';
import {
  hasTestAccess,
  normalizeCategoryTag,
  type TestAccessDescriptor,
} from '../lib/accessControl';
import { DEFAULT_HUB_BUTTONS } from '../lib/hubButtonsService';
import { UPSC_BOARD_ID } from '../lib/upscTreeService';
import { listActiveExamDrafts, type ExamSessionDraft } from '../lib/studyVault';
import {
  hasActivePass,
  type ActiveRecallGame,
  type ActiveRecallTreeNode,
  type ActiveUserPass,
  type AppRoute,
  type Exam,
  type ExamCategory,
  type HubButtonConfig,
  type HubButtonIconKey,
  type MockTest,
  type PassPurchase,
  type ScheduledTestEvent,
  type SiteSettings,
  type TestAttempt,
  type UpscTreeNode,
  type UserProfile,
} from '../types/platform';

export type ExplorerScreenView = 'portal' | 'hub' | 'exams' | 'branch' | 'active_recall';

interface UpscExplorerFlowProps {
  siteSettings?: SiteSettings;
  nodes: UpscTreeNode[];
  hubButtons?: HubButtonConfig[];
  activeRecallNodes?: ActiveRecallTreeNode[];
  legacyTests?: MockTest[];
  legacyExams?: Exam[];
  scheduledTests?: ScheduledTestEvent[];
  activeRecallGames?: ActiveRecallGame[];
  userId?: string | null;
  loading: boolean;
  userAttempts: TestAttempt[];
  userPasses: PassPurchase[];
  activeUserPasses?: ActiveUserPass[];
  unlockedItemIds?: Set<string>;
  justUnlockedAt?: number;
  profile: UserProfile | null;
  isAdmin: boolean;
  seeding: boolean;
  todaySprintCompleted?: boolean;
  controlledView?: ExplorerScreenView;
  controlledPathIds?: string[];
  controlledHubButtonId?: string | null;
  controlledRecallPathIds?: string[];
  controlledExploreMode?: 'test_series' | 'active_recall';
  controlledRecallExamId?: string;
  onNavigationChange?: (view: ExplorerScreenView, pathIds: string[]) => void;
  onHubButtonSelect?: (button: HubButtonConfig | null) => void;
  onRecallPathChange?: (pathIds: string[]) => void;
  onExploreModeChange?: (mode: 'test_series' | 'active_recall') => void;
  onNavigateRoute?: (route: AppRoute) => void;
  onStartUpscTest: (testNode: UpscTreeNode) => void;
  onStartDailyQuiz?: () => void;
  onOpenTestCalendar?: () => void;
  onEditHomeSettings?: () => void;
  onEditHubButtons?: () => void;
  onSignIn?: () => void;
  onUnlockPass: (category?: ExamCategory) => void;
  onUnlockTest?: (descriptor: TestAccessDescriptor) => void;
  onSeedUpscTree: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

const HUB_ICON_MAP: Record<HubButtonIconKey, typeof Brain> = {
  brain: Brain,
  target: Target,
  book: BookOpen,
  sparkles: Sparkles,
  trophy: Trophy,
  layers: Layers,
  calendar: Calendar,
  award: Award,
  compass: Compass,
  zap: Zap,
};

export function UpscExplorerFlow({
  siteSettings,
  nodes,
  hubButtons = [],
  activeRecallNodes = [],
  legacyTests = [],
  legacyExams = [],
  scheduledTests = [],
  activeRecallGames = [],
  userId = null,
  loading,
  userAttempts,
  userPasses,
  activeUserPasses = [],
  unlockedItemIds,
  justUnlockedAt = 0,
  profile,
  isAdmin,
  seeding,
  todaySprintCompleted = false,
  controlledView,
  controlledPathIds,
  controlledHubButtonId,
  controlledRecallPathIds,
  controlledRecallExamId,
  onNavigationChange,
  onHubButtonSelect,
  onRecallPathChange,
  onExploreModeChange,
  onNavigateRoute,
  onStartUpscTest,
  onStartDailyQuiz,
  onOpenTestCalendar,
  onEditHomeSettings,
  onEditHubButtons,
  onSignIn,
  onUnlockPass,
  onUnlockTest,
  onSeedUpscTree,
  onNotify,
}: UpscExplorerFlowProps) {
  const [rattlingNodeId, setRattlingNodeId] = useState<string | null>(null);
  const [internalView, setInternalView] = useState<ExplorerScreenView>('portal');
  const [internalPathIds, setInternalPathIds] = useState<string[]>([]);
  const [internalHubButtonId, setInternalHubButtonId] = useState<string | null>(null);
  const [internalRecallPathIds, setInternalRecallPathIds] = useState<string[]>([]);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [activeSubjectTag, setActiveSubjectTag] = useState<string>('all');

  const view = controlledView ?? internalView;
  const pathIds = controlledPathIds ?? internalPathIds;
  const activeHubButtonId =
    controlledHubButtonId !== undefined ? controlledHubButtonId : internalHubButtonId;
  const recallPathIds = controlledRecallPathIds ?? internalRecallPathIds;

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

  const updateHubButton = (btn: HubButtonConfig | null) => {
    if (onHubButtonSelect) {
      onHubButtonSelect(btn);
    } else {
      setInternalHubButtonId(btn?.id ?? null);
    }
  };

  const updateRecallPath = (next: string[]) => {
    if (onRecallPathChange) {
      onRecallPathChange(next);
    } else {
      setInternalRecallPathIds(next);
    }
  };

  void legacyTests;
  void legacyExams;
  void scheduledTests;
  void todaySprintCompleted;
  void onStartDailyQuiz;
  void onOpenTestCalendar;
  void onExploreModeChange;

  // Visible Page 2 Hub Buttons (Admin-controlled, defaults to Active Recall & Test Series)
  const visibleHubButtons = useMemo<HubButtonConfig[]>(() => {
    const source = hubButtons.length > 0 ? hubButtons : DEFAULT_HUB_BUTTONS;
    return source
      .filter((b) => b.isPublished !== false)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
  }, [hubButtons]);

  const activeHubButton = useMemo<HubButtonConfig | null>(
    () =>
      activeHubButtonId
        ? visibleHubButtons.find((b) => b.id === activeHubButtonId) ||
          hubButtons.find((b) => b.id === activeHubButtonId) ||
          null
        : null,
    [activeHubButtonId, visibleHubButtons, hubButtons]
  );

  // Root board ID for Test Series view (either Main UPSC/All-Exam Board or a Custom Page 2 Button's dedicated tree)
  const activeRootBoardId =
    activeHubButton?.targetType === 'custom_tree' &&
    activeHubButton.treeMode !== 'active_recall' &&
    activeHubButton.rootNodeId
      ? activeHubButton.rootNodeId
      : UPSC_BOARD_ID;

  // Root node ID for Active Recall view (either Main Active Recall root or a Custom Page 2 Button's recall tree)
  const activeRecallRootId =
    activeHubButton?.targetType === 'custom_tree' &&
    activeHubButton.treeMode === 'active_recall' &&
    activeHubButton.rootNodeId
      ? activeHubButton.rootNodeId
      : ACTIVE_RECALL_ROOT_ID;

  const hasPass = useMemo(() => {
    if (isAdmin || hasActivePass(profile)) return true;
    const now = Date.now();
    return userPasses.some(
      (p) => p.status === 'active' && p.validUntil && p.validUntil.toMillis() > now
    );
  }, [isAdmin, profile, userPasses]);

  const nodesById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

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

  // Top-level Exam cards displayed on Page 3 (strictly scoped to activeRootBoardId)
  const topExamNodes = useMemo(() => {
    if (activeRootBoardId === UPSC_BOARD_ID) {
      return sortNodes(
        nodes.filter(
          (n) =>
            n.nodeType === 'exam' &&
            (n.parentId === UPSC_BOARD_ID ||
              !n.parentId ||
              (!n.parentId.startsWith('custom_root_') && !nodesById.has(n.parentId)))
        )
      );
    }
    return sortNodes(
      nodes.filter((n) => n.nodeType === 'exam' && n.parentId === activeRootBoardId)
    );
  }, [nodes, nodesById, activeRootBoardId]);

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

  // Navigation Handlers
  const goToPortal = () => {
    updateHubButton(null);
    updateRecallPath([]);
    updateNavigation('portal', []);
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  };

  const goToHub = () => {
    updateHubButton(null);
    updateRecallPath([]);
    updateNavigation('hub', []);
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  };

  const goToExams = () => {
    updateNavigation('exams', []);
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  };

  const handleOpenHubButton = (btn: HubButtonConfig) => {
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
    if (btn.targetType === 'route' && btn.targetRoute && onNavigateRoute) {
      onNavigateRoute({ view: btn.targetRoute });
      return;
    }
    updateHubButton(btn);
    if (
      btn.targetType === 'active_recall' ||
      (btn.targetType === 'custom_tree' && btn.treeMode === 'active_recall')
    ) {
      updateRecallPath([]);
      updateNavigation('active_recall', []);
      return;
    }
    updateNavigation('exams', []);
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

  // Horizontal Section Tab resolution inside Test Series Branch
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

  const categoryIcon = (type?: string) => {
    if (type === 'full') return Target;
    if (type === 'pyp') return FileText;
    return Layers;
  };

  // Resolve concise, catchy Page 1 copy (automatically replacing legacy verbose defaults while honoring custom Admin copy)
  const heroCopy = useMemo(() => {
    const rawKicker = siteSettings?.heroKicker?.trim() || '';
    const kicker =
      !rawKicker || rawKicker === 'One Vault · Every Competitive Exam'
        ? 'Score Vault · Exam Arena'
        : rawKicker;

    const rawHeadline = siteSettings?.heroHeadline?.trim() || '';
    const headline =
      !rawHeadline || rawHeadline === 'Every Exam. One Unstoppable Score.'
        ? 'Train Like a Contender. Rank Like a Champion.'
        : rawHeadline;

    const rawSub = siteSettings?.heroSubtitle?.trim() || '';
    const subtitle =
      !rawSub || rawSub.startsWith('From UPSC, Banking')
        ? 'Real Exam Simulation. Sharp Active Recall. Proven Results.'
        : rawSub;

    const rawCta = siteSettings?.heroCtaLabel?.trim() || '';
    const ctaLabel = !rawCta || rawCta === 'Explore All Exams' ? 'Enter the Arena' : rawCta;

    return { kicker, headline, subtitle, ctaLabel };
  }, [siteSettings]);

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
          const nowMs = Date.now();
          const lwStart = testNode.liveWindow?.startsAt ? Date.parse(testNode.liveWindow.startsAt) : NaN;
          const lwEnd = testNode.liveWindow?.endsAt ? Date.parse(testNode.liveWindow.endsAt) : NaN;
          const hasLiveWindow = Number.isFinite(lwStart) && Number.isFinite(lwEnd);
          const isLiveNow = hasLiveWindow && nowMs >= lwStart && nowMs <= lwEnd;
          const isLiveUpcoming = hasLiveWindow && nowMs < lwStart;
          const isFree = testNode.isFree !== false || isLiveNow;
          const parentCat = nodesById.get(testNode.parentId);
          const rootExamAncestorId = pathIds[0] || parentCat?.parentId || testNode.parentId;
          const rootExamNode = nodesById.get(rootExamAncestorId);
          const inferredCat = normalizeCategoryTag(
            rootExamNode?.title || parentCat?.title || testNode.title
          );
          const nodeDescriptor: TestAccessDescriptor = {
            id: testNode.id,
            examId: rootExamAncestorId,
            category: inferredCat,
            isFree,
            title: testNode.title,
            singlePriceINR: testNode.singlePriceINR,
          };
          const unlocked =
            isAdmin ||
            isFree ||
            isLiveNow ||
            Boolean(unlockedItemIds?.has(testNode.id)) ||
            (activeUserPasses.length > 0
              ? hasTestAccess(activeUserPasses, nodeDescriptor, nowMs, unlockedItemIds)
              : hasPass);
          const best = bestAttemptByTestId.get(testNode.id);
          const activeDraft = draftByTestId.get(testNode.id);
          const draftAnswered = activeDraft ? Object.keys(activeDraft.answers || {}).length : 0;
          const draftTotal = activeDraft?.totalQuestions || qCount;
          const draftMinsLeft = activeDraft
            ? Math.max(1, Math.ceil((activeDraft.secondsLeft || 0) / 60))
            : 0;
          const testNumLabel = String(idx + 1).padStart(2, '0');

          return (
            <div
              key={testNode.id}
              className="relative overflow-hidden p-5 sm:p-6 hover:bg-[#FFFDF7] dark:hover:bg-slate-800/50 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <UnlockSheenOverlay active={unlocked && justUnlockedAt > 0} />
              <div className="flex items-start gap-4 min-w-0">
                <div
                  aria-label={`Test ${testNumLabel}`}
                  className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[#0F172A] dark:text-[#FACC15] font-mono tabular-nums text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5"
                >
                  {testNumLabel}
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {isLiveNow ? (
                      <span className="inline-flex items-center gap-1 font-extrabold text-red-600 dark:text-red-400">
                        <Radio className="w-3.5 h-3.5" />
                        LIVE NOW · Free All-India Mock
                      </span>
                    ) : isLiveUpcoming ? (
                      <span className="inline-flex items-center gap-1 font-bold text-amber-700 dark:text-[#FACC15]">
                        <Calendar className="w-3.5 h-3.5" />
                        Live Mock · Starts {new Date(lwStart).toLocaleDateString()}
                      </span>
                    ) : (
                      <span
                        className={`font-bold ${
                          isFree
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-[#FACC15]'
                        }`}
                      >
                        {isFree ? 'Free' : 'Pro Pass'}
                      </span>
                    )}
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
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums font-bold text-amber-700 dark:text-[#FACC15]">
                          <Timer className="w-3 h-3" />
                          Resume {draftAnswered}/{draftTotal}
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
                {isLiveUpcoming && !isAdmin ? (
                  <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs whitespace-nowrap">
                    <Timer className="w-3.5 h-3.5" />
                    Opens {new Date(lwStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                ) : unlocked ? (
                  <button
                    type="button"
                    disabled={qCount === 0}
                    onClick={() => onStartUpscTest(testNode)}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all duration-150 hover:scale-[1.02] active:scale-[0.98] cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      isLiveNow
                        ? 'bg-red-600 hover:bg-red-700 text-white'
                        : activeDraft
                        ? 'bg-[#0F172A] hover:bg-slate-800 text-[#FACC15] dark:bg-[#FACC15] dark:hover:bg-[#EAB308] dark:text-[#0F172A]'
                        : 'bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A]'
                    }`}
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>
                      {isLiveNow
                        ? 'Join Live Mock'
                        : activeDraft
                        ? 'Resume Test'
                        : isMainsTest
                        ? 'Open QCAB'
                        : best
                        ? 'Retake Test'
                        : 'Start Test'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setRattlingNodeId(testNode.id);
                      window.setTimeout(() => {
                        setRattlingNodeId((cur) => (cur === testNode.id ? null : cur));
                        if (onUnlockTest) {
                          onUnlockTest(nodeDescriptor);
                        } else {
                          onUnlockPass();
                        }
                      }, 260);
                    }}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-[#FACC15] font-bold text-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <AnimatedPadlock
                      state={rattlingNodeId === testNode.id ? 'rattle' : 'locked'}
                      size={16}
                      className="text-[#FACC15]"
                    />
                    <span>Unlock Pass</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const activeSectionLabel =
    activeHubButton?.title || (view === 'active_recall' ? 'Active Recall' : 'Test Series');

  return (
    <section
      className={`max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 ${
        view === 'portal' ? 'py-10 sm:py-14' : 'py-8 sm:py-10'
      }`}
    >
      {/* Dynamic Clickable Breadcrumb Trail (Page 2+) */}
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
              Home
            </button>

            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />

            <button
              type="button"
              onClick={goToHub}
              className={`transition-colors cursor-pointer whitespace-nowrap ${
                view === 'hub'
                  ? 'text-[#0F172A] dark:text-white font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              Choose Mode
            </button>

            {view === 'active_recall' && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => updateRecallPath([])}
                  className={`transition-colors cursor-pointer whitespace-nowrap ${
                    recallPathIds.length === 0
                      ? 'text-[#0F172A] dark:text-white font-bold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {activeSectionLabel}
                </button>
              </>
            )}

            {(view === 'exams' || view === 'branch') && (
              <>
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
                  {activeSectionLabel}
                </button>
              </>
            )}

            {view === 'branch' &&
              pathNodes.map((node, idx) => {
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

          {view === 'hub' && isAdmin && onEditHubButtons && (
            <button
              type="button"
              onClick={onEditHubButtons}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] dark:hover:border-[#FACC15] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5 text-[#CA8A04] dark:text-[#FACC15]" />
              Manage Buttons
            </button>
          )}
        </div>
      )}

      {/* Loading State */}
      {loading ? (
        <div className="max-w-xl mx-auto w-full rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-[#EAB308] mx-auto" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Loading...</p>
        </div>
      ) : (
        <>
          {/* ============================================================== */}
          {/* PAGE 1 — GRAND, WELCOMING, SIMPLE ENTRY HERO                   */}
          {/* ============================================================== */}
          {view === 'portal' && (() => {
            const nowMs = Date.now();
            const spotlightLiveTest = nodes.find((n) => {
              if (n.nodeType !== 'test' || !n.liveWindow) return false;
              const endMs = Date.parse(n.liveWindow.endsAt);
              return Number.isFinite(endMs) && endMs >= nowMs;
            });
            const spotlightStartMs = spotlightLiveTest?.liveWindow?.startsAt
              ? Date.parse(spotlightLiveTest.liveWindow.startsAt)
              : 0;
            const spotlightIsLiveNow =
              Boolean(spotlightLiveTest) && spotlightStartMs > 0 && nowMs >= spotlightStartMs;

            return (
              <div
                key="screen-portal"
                className="w-full max-w-4xl mx-auto min-h-[calc(100vh-14rem)] flex flex-col items-center justify-center gap-5"
              >
                <motion.div
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                  className="relative w-full rounded-[2rem] bg-gradient-to-br from-[#0B1222] via-[#0F172A] to-[#132220] text-white border border-[#FACC15]/20 overflow-hidden shadow-2xl"
                >
                  {/* Architectural Geometric Lattice & Compass SVG Pattern */}
                  <svg
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.11]"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <defs>
                      <pattern
                        id="sv-grand-lattice"
                        width="72"
                        height="72"
                        patternUnits="userSpaceOnUse"
                      >
                        <path
                          d="M 36 0 L 72 36 L 36 72 L 0 36 Z"
                          fill="none"
                          stroke="#FACC15"
                          strokeWidth="0.7"
                        />
                        <circle
                          cx="36"
                          cy="36"
                          r="2.2"
                          fill="#4A7C59"
                        />
                      </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#sv-grand-lattice)" />
                    <circle
                      cx="50%"
                      cy="50%"
                      r="240"
                      fill="none"
                      stroke="#FACC15"
                      strokeWidth="0.8"
                      strokeDasharray="4 8"
                    />
                    <circle
                      cx="50%"
                      cy="50%"
                      r="340"
                      fill="none"
                      stroke="#4A7C59"
                      strokeWidth="0.7"
                    />
                  </svg>

                  {/* Top & Bottom Gold Crest Rules */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#FACC15] to-transparent"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-transparent via-[#4A7C59] to-transparent"
                  />

                  {/* Subtle Breathing Atmospheric Glow */}
                  <motion.div
                    aria-hidden="true"
                    animate={{ opacity: [0.12, 0.22, 0.12], scale: [1, 1.06, 1] }}
                    transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
                    className="pointer-events-none absolute left-1/2 -top-28 -translate-x-1/2 h-72 w-[28rem] rounded-full bg-[#FACC15] blur-[110px]"
                  />
                  <motion.div
                    aria-hidden="true"
                    animate={{ opacity: [0.1, 0.18, 0.1], scale: [1.04, 1, 1.04] }}
                    transition={{ duration: 8.5, repeat: Infinity, ease: 'easeInOut' }}
                    className="pointer-events-none absolute -right-24 -bottom-24 h-72 w-72 rounded-full bg-[#4A7C59] blur-[100px]"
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

                  <div className="relative px-6 sm:px-14 py-16 sm:py-24 text-center flex flex-col items-center space-y-6">
                    {/* Ornamental Crest Kicker */}
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.45, delay: 0.08 }}
                      className="inline-flex items-center gap-3 text-xs sm:text-sm font-bold tracking-[0.26em] uppercase text-[#FACC15]"
                    >
                      <span aria-hidden="true" className="w-7 h-px bg-gradient-to-r from-transparent to-[#FACC15]/80" />
                      <span>{heroCopy.kicker}</span>
                      <span aria-hidden="true" className="w-7 h-px bg-gradient-to-l from-transparent to-[#FACC15]/80" />
                    </motion.div>

                    {(() => {
                      const dotIdx = heroCopy.headline.indexOf('. ');
                      const hasSplit = dotIdx > 0 && dotIdx < heroCopy.headline.length - 3;
                      const primaryPart = hasSplit
                        ? heroCopy.headline.slice(0, dotIdx + 1)
                        : heroCopy.headline;
                      const accentPart = hasSplit ? heroCopy.headline.slice(dotIdx + 2) : '';
                      return (
                        <motion.h1
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.5, delay: 0.16 }}
                          className="font-display text-4xl sm:text-6xl lg:text-[4rem] font-extrabold tracking-tight text-white leading-[1.04] text-balance max-w-3xl"
                        >
                          {primaryPart}
                          {accentPart ? (
                            <>
                              {' '}
                              <span className="bg-gradient-to-r from-[#FACC15] via-[#FDE047] to-[#86EFAC] bg-clip-text text-transparent">
                                {accentPart}
                              </span>
                            </>
                          ) : null}
                        </motion.h1>
                      );
                    })()}

                    <motion.p
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.5, delay: 0.24 }}
                      className="text-base sm:text-xl font-medium text-slate-300 tracking-wide max-w-xl"
                    >
                      {heroCopy.subtitle}
                    </motion.p>

                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.5, delay: 0.32 }}
                      className="pt-3 flex flex-col items-center gap-5"
                    >
                      <button
                        type="button"
                        onClick={goToHub}
                        className="group min-w-[230px] inline-flex items-center justify-center gap-2.5 px-10 py-4 rounded-xl bg-gradient-to-r from-[#FACC15] to-[#F59E0B] hover:from-[#FDE047] hover:to-[#FACC15] hover:-translate-y-0.5 active:scale-[0.99] text-[#0F172A] font-extrabold text-base shadow-xl shadow-[#FACC15]/20 transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0F172A]"
                      >
                        <span>{heroCopy.ctaLabel}</span>
                        <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-1" />
                      </button>

                      {/* Ultra-clean quiet feature rhythm — zero pill clutter */}
                      <p className="text-[11px] sm:text-xs font-medium tracking-[0.14em] uppercase text-slate-400">
                        Exam-Hall CBT <span className="mx-2 text-[#FACC15]/60">·</span> Time-Trap Analytics{' '}
                        <span className="mx-2 text-[#FACC15]/60">·</span> Active Recall
                      </p>
                    </motion.div>
                  </div>
                </motion.div>

                {/* Weekly All-India Live Mock Spotlight (when scheduled) */}
                {spotlightLiveTest && (
                  <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Radio
                        className={`w-4 h-4 shrink-0 ${
                          spotlightIsLiveNow
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-[#FACC15]'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                          {spotlightIsLiveNow
                            ? 'Weekly All-India Live Mock · LIVE NOW (Free)'
                            : `Weekly All-India Live Mock · Starts ${new Date(spotlightStartMs).toLocaleString()}`}
                        </p>
                        <p className="text-sm font-extrabold text-[#0F172A] dark:text-white truncate">
                          {spotlightLiveTest.title}
                        </p>
                      </div>
                    </div>
                    {spotlightIsLiveNow && (
                      <button
                        type="button"
                        onClick={() => onStartUpscTest(spotlightLiveTest)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Join Live Mock</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Daily 10-Min Speed Sprint Card (Signed-In Learners) */}
                {userId && onStartDailyQuiz && (
                  <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#4A7C59]/12 dark:bg-[#4A7C59]/25 text-[#2E553A] dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <Zap className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#4A7C59] dark:text-emerald-400 flex items-center gap-1.5">
                          <span>Daily 10-Min Speed Sprint</span>
                          {profile?.currentStreakDays ? (
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-700 dark:text-[#FACC15]">
                              · <Flame className="w-3 h-3" /> {profile.currentStreakDays}d streak
                            </span>
                          ) : null}
                        </p>
                        <p className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                          10 Rapid-Fire Qs · Current Affairs, Quant &amp; Reasoning · 10 Mins
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onStartDailyQuiz}
                      className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        todaySprintCompleted
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100'
                          : 'bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A]'
                      }`}
                    >
                      {todaySprintCompleted ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Completed Today · Replay</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-3.5 h-3.5" />
                          <span>Start 10-Min Sprint</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Conditional Slim Paused-Test Resume Strip (only shown if a test is actively paused) */}
                {topResumableEntry && (
                  <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Timer className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Test In Progress · {Object.keys(topResumableEntry.draft.answers || {}).length}/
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
                      <span>Resume Test</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ============================================================== */}
          {/* PAGE 2 — ADMIN-CONTROLLED HUB BUTTONS ONLY (GOES TO NEXT PAGE) */}
          {/* ============================================================== */}
          {view === 'hub' && (
            <div
              key="screen-hub"
              className="min-h-[calc(100vh-20rem)] flex flex-col justify-center space-y-8 py-4"
            >
              <div className="text-center max-w-xl mx-auto space-y-2">
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#0F172A] dark:text-white text-balance">
                  Pick Your Arena
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Step into timed exam simulations or sharpen your memory reflexes.
                </p>
              </div>

              <div
                className={`grid grid-cols-1 gap-5 max-w-4xl mx-auto w-full ${
                  visibleHubButtons.length === 1
                    ? 'sm:grid-cols-1 max-w-md'
                    : visibleHubButtons.length === 2
                    ? 'sm:grid-cols-2'
                    : 'sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {visibleHubButtons.map((btn, idx) => {
                  const Icon = HUB_ICON_MAP[btn.iconKey] || Target;
                  const indexLabel = String(idx + 1).padStart(2, '0');
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => handleOpenHubButton(btn)}
                      className="group text-left rounded-3xl border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-900 p-7 sm:p-8 transition-all duration-150 hover:-translate-y-1 active:scale-[0.99] hover:shadow-lg flex flex-col justify-between gap-8 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                    >
                      <div className="space-y-5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="w-13 h-13 rounded-2xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
                            <Icon className="w-6 h-6" />
                          </div>
                          <span className="text-xs font-mono tabular-nums font-semibold text-slate-400">
                            {btn.badgeText ? `${btn.badgeText} · ${indexLabel}` : indexLabel}
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          <h3 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors">
                            {btn.title}
                          </h3>
                          {btn.subtitle && (
                            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                              {btn.subtitle}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="pt-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0F172A] dark:text-slate-200 group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors">
                          Open {btn.title}
                        </span>
                        <span className="w-9 h-9 rounded-xl bg-[#FEF9C3] group-hover:bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0 transition-colors">
                          <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Daily 10-Min Speed Sprint Strip inside Hub */}
              {onStartDailyQuiz && (
                <div className="max-w-4xl mx-auto w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-[#4A7C59]/12 dark:bg-[#4A7C59]/25 text-[#2E553A] dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Zap className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold uppercase tracking-wider text-[#4A7C59] dark:text-emerald-400">
                        Daily 10-Min Speed Sprint
                        {profile?.currentStreakDays ? ` · ${profile.currentStreakDays} Day Streak` : ''}
                      </p>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                        10 Rapid-Fire Questions (Current Affairs · Quant · Reasoning)
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onStartDailyQuiz}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] font-extrabold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{todaySprintCompleted ? 'Replay Today’s Sprint' : 'Start 10-Min Sprint'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* PAGE 3+ — ACTIVE RECALL MULTI-LEVEL EXPLORER                   */}
          {/* ============================================================== */}
          {view === 'active_recall' && (
            <div key={`screen-active-recall-${activeRecallRootId}`}>
              <ActiveRecallHub
                games={activeRecallGames}
                treeNodes={activeRecallNodes}
                rootNodeId={activeRecallRootId}
                hubTitle={activeHubButton?.title || 'Active Recall'}
                hubSubtitle={
                  activeHubButton?.subtitle ||
                  'Select an exam to open sub-exams, topic sheets, and playable games.'
                }
                upscNodes={nodes}
                userId={userId}
                profile={profile}
                userPasses={userPasses}
                isAdmin={isAdmin}
                initialExamId={controlledRecallExamId}
                controlledPathIds={recallPathIds}
                onPathChange={updateRecallPath}
                embedded
                onBack={goToHub}
                onSignIn={onSignIn}
                onUnlockPass={(cat) => onUnlockPass(cat)}
                onNotify={onNotify}
              />
            </div>
          )}

          {/* ============================================================== */}
          {/* PAGE 3 — TEST SERIES EXAMS GRID (DEDICATED NEXT PAGE)          */}
          {/* ============================================================== */}
          {(view === 'exams' || (view === 'branch' && !currentNode)) && (
            <div key={`screen-exams-${activeRootBoardId}`} className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div className="space-y-1">
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
                    {activeHubButton?.title || 'Choose Your Exam'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Select an exam to view stage-wise mock tests and previous year papers.
                  </p>
                </div>
                <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {topExamNodes.length} {topExamNodes.length === 1 ? 'Exam' : 'Exams'}
                </p>
              </div>

              {topExamNodes.length === 0 ? (
                <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center mx-auto">
                    <Landmark className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-[#0F172A] dark:text-white">
                      {activeHubButton?.title || 'Test Series'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No exams published in this track yet.
                    </p>
                  </div>
                  {isAdmin && activeRootBoardId === UPSC_BOARD_ID && (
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
                      <span>{seeding ? 'Setting up exams...' : 'Publish Default Exam Tree'}</span>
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
          {/* PAGE 4+ — DYNAMIC RECURSIVE BRANCH VIEW (Sub-Exams & Tests)    */}
          {/* ============================================================== */}
          {view === 'branch' && currentNode && (
            <div key={`screen-branch-${currentNode.id}`} className="space-y-8">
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

              {/* 1. Nested Sub-Exams */}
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

              {/* 2. Horizontal Section Tabs + Instant Tests Display */}
              {directCategories.length > 0 && (
                <div className="space-y-5">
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

                  <div key={`${resolvedCategoryId}-${activeSubjectTag}`}>
                    {renderTestRows(
                      displayedSectionTests,
                      `No tests published in ${activeCategoryNode?.title || 'this section'} yet.`
                    )}
                  </div>
                </div>
              )}

              {/* 3. Direct Category View Fallback */}
              {currentNode.nodeType === 'category' &&
                renderTestRows(directTests, `No tests published in ${currentNode.title} yet.`)}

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
