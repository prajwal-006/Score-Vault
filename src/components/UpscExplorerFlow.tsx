import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  FileText,
  Flame,
  GitBranch,
  Landmark,
  Layers,
  Loader2,
  Lock,
  LogIn,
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
import { BroadcastBannerRenderer } from './BroadcastBannerRenderer';
import { AnimatedPadlock, UnlockSheenOverlay } from './MotionPrimitives';
import { VaultHeroStage } from './VaultHeroStage';
import { ACTIVE_RECALL_ROOT_ID } from '../data/seedActiveRecall';
import {
  buildUpscTestAccessDescriptor,
  collectKnownTreeNodeIds,
  hasTestAccess,
  type TestAccessDescriptor,
} from '../lib/accessControl';
import { DEFAULT_HUB_BUTTONS } from '../lib/hubButtonsService';
import { UPSC_BOARD_ID } from '../lib/upscTreeService';
import {
  extractTestExtendedMeta,
  getDifficultyBadgeClasses,
  isTestMetaMarker,
  resolveTestDisplayState,
} from '../lib/testDisplayState';
import { listActiveExamDrafts, type ExamSessionDraft } from '../lib/studyVault';
import {
  type ActiveRecallGame,
  type ActiveRecallTreeNode,
  type ActiveUserPass,
  type AppRoute,
  type BannerCtaAction,
  type BroadcastBanner,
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
  hasEffectivePass?: boolean;
  userTier?: 'guest' | 'free' | 'paid';
  banners?: BroadcastBanner[];
  onBannerAction?: (action: BannerCtaAction, couponCode?: string) => void;
  isAllAccess?: boolean;
  seeding: boolean;
  todaySprintCompleted?: boolean;
  controlledView?: ExplorerScreenView;
  controlledPathIds?: string[];
  controlledCategoryId?: string | null;
  highlightedTestId?: string | null;
  controlledHubButtonId?: string | null;
  controlledRecallPathIds?: string[];
  controlledExploreMode?: 'test_series' | 'active_recall';
  controlledRecallExamId?: string;
  controlledRecallGameId?: string | null;
  onNavigationChange?: (view: ExplorerScreenView, pathIds: string[]) => void;
  onCategorySelect?: (categoryId: string | null) => void;
  onHubButtonSelect?: (button: HubButtonConfig | null) => void;
  onRecallPathChange?: (pathIds: string[]) => void;
  onRecallGameChange?: (gameId: string | null) => void;
  onExploreModeChange?: (mode: 'test_series' | 'active_recall') => void;
  onNavigateRoute?: (route: AppRoute) => void;
  onStartUpscTest: (testNode: UpscTreeNode) => void;
  onStartDailyQuiz?: () => void;
  onOpenTestCalendar?: () => void;
  onEditHomeSettings?: () => void;
  onEditHubButtons?: () => void;
  onSignIn?: () => void;
  onUnlockPass: (category?: ExamCategory) => void;
  onSelectCoursePlan?: (planId: string) => void;
  onUnlockTest?: (descriptor: TestAccessDescriptor) => void;
  onSeedUpscTree: () => void;
  onStartFreeSample?: () => void;
  onStartMonthlyMock?: () => void;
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
  hasEffectivePass = false,
  userTier,
  banners = [],
  onBannerAction,
  isAllAccess = false,
  seeding,
  todaySprintCompleted = false,
  controlledView,
  controlledPathIds,
  controlledCategoryId,
  highlightedTestId,
  controlledHubButtonId,
  controlledRecallPathIds,
  controlledRecallExamId,
  controlledRecallGameId,
  onNavigationChange,
  onCategorySelect,
  onHubButtonSelect,
  onRecallPathChange,
  onRecallGameChange,
  onExploreModeChange,
  onNavigateRoute,
  onStartUpscTest,
  onStartDailyQuiz,
  onOpenTestCalendar,
  onEditHomeSettings,
  onEditHubButtons,
  onSignIn,
  onUnlockPass,
  onSelectCoursePlan,
  onUnlockTest,
  onSeedUpscTree,
  onStartFreeSample,
  onStartMonthlyMock,
  onNotify,
}: UpscExplorerFlowProps) {
  void todaySprintCompleted;
  void onStartDailyQuiz;
  void Flame;
  void Radio;
  const [rattlingNodeId, setRattlingNodeId] = useState<string | null>(null);
  const [internalView, setInternalView] = useState<ExplorerScreenView>('portal');
  const [internalPathIds, setInternalPathIds] = useState<string[]>([]);
  const [internalHubButtonId, setInternalHubButtonId] = useState<string | null>(null);
  const [internalRecallPathIds, setInternalRecallPathIds] = useState<string[]>([]);
  const [internalCategoryId, setInternalCategoryId] = useState<string | null>(null);
  const [activeSubjectTag, setActiveSubjectTag] = useState<string>('all');

  const isSignedIn = Boolean(userId);
  const rawView = controlledView ?? internalView;
  const view: ExplorerScreenView = isSignedIn ? rawView : 'portal';
  const pathIds = controlledPathIds ?? internalPathIds;
  const activeCategoryId =
    controlledCategoryId !== undefined ? controlledCategoryId : internalCategoryId;
  const activeHubButtonId =
    controlledHubButtonId !== undefined ? controlledHubButtonId : internalHubButtonId;
  const recallPathIds = controlledRecallPathIds ?? internalRecallPathIds;

  const setActiveCategoryId = (nextCatId: string | null) => {
    setInternalCategoryId(nextCatId);
    if (onCategorySelect) {
      onCategorySelect(nextCatId);
    }
  };

  const pathKey = pathIds.join('/');

  useEffect(() => {
    setActiveSubjectTag('all');
    if (controlledCategoryId === undefined) {
      setInternalCategoryId(null);
    }
  }, [view, pathKey, controlledCategoryId]);

  useEffect(() => {
    if (!highlightedTestId || typeof document === 'undefined') return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`sv-test-row-${highlightedTestId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [highlightedTestId, view, pathKey, activeCategoryId]);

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
  const activeRecallEnabled = siteSettings?.activeRecallEnabled !== false;
  const visibleHubButtons = useMemo<HubButtonConfig[]>(() => {
    const source = hubButtons.length > 0 ? hubButtons : DEFAULT_HUB_BUTTONS;
    return source
      .filter((b) => {
        if (b.isPublished === false) return false;
        const isRecallBtn =
          b.targetType === 'active_recall' ||
          (b.targetType === 'custom_tree' && b.treeMode === 'active_recall');
        if (!activeRecallEnabled && isRecallBtn) return false;
        if (b.targetType === 'route') {
          if (b.targetRoute === 'passes' && siteSettings?.passesEnabled === false) return false;
          if (b.targetRoute === 'planner') return false;
          if (b.targetRoute === 'revision' && siteSettings?.mistakeVaultEnabled === false) return false;
          if (b.targetRoute === 'refer' && siteSettings?.referralEnabled === false) return false;
          if (b.targetRoute === 'faq' && siteSettings?.faqDrawerEnabled === false) return false;
        }
        return true;
      })
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
  }, [
    hubButtons,
    activeRecallEnabled,
    siteSettings?.passesEnabled,
    siteSettings?.mistakeVaultEnabled,
    siteSettings?.referralEnabled,
    siteSettings?.faqDrawerEnabled,
  ]);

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

  const nodesById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const knownTreeNodeIds = useMemo(() => collectKnownTreeNodeIds(nodes), [nodes]);

  const hasPassOrItemForBranch = (branchNode: UpscTreeNode): boolean => {
    const desc = buildUpscTestAccessDescriptor(branchNode, nodesById, false);
    const branchScopedDesc: TestAccessDescriptor = {
      ...desc,
      isFree: false,
      isFreeSample: false,
      isDailyDose: false,
      ancestorExamIds: [branchNode.id, ...(desc.ancestorExamIds || [])],
    };
    return hasTestAccess(
      activeUserPasses,
      branchScopedDesc,
      Date.now(),
      unlockedItemIds,
      undefined,
      knownTreeNodeIds
    );
  };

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

  // Top-level Exam cards displayed on Page 3 (strictly scoped to activeRootBoardId + paid pass scope)
  const topExamNodes = useMemo(() => {
    const rawList =
      activeRootBoardId === UPSC_BOARD_ID
        ? sortNodes(
            nodes.filter(
              (n) =>
                (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
                (n.parentId === UPSC_BOARD_ID ||
                  !n.parentId ||
                  (!n.parentId.startsWith('custom_root_') && !nodesById.has(n.parentId)))
            )
          )
        : sortNodes(
            nodes.filter(
              (n) => (n.nodeType === 'exam' || n.nodeType === 'sub_exam') && n.parentId === activeRootBoardId
            )
          );

    if (userTier === 'paid' && !isAdmin && !isAllAccess) {
      const scoped = rawList.filter((exam) => hasPassOrItemForBranch(exam));
      if (scoped.length > 0) {
        return scoped;
      }
    }
    return rawList;
  }, [nodes, nodesById, activeRootBoardId, userTier, isAdmin, isAllAccess, activeUserPasses, unlockedItemIds, knownTreeNodeIds]);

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

  // Resolve pure educational Score Vault banking exam copy (while honoring custom Admin copy if explicitly set)
  const heroCopy = useMemo(() => {
    const rawKicker = siteSettings?.heroKicker?.trim() || '';
    const kicker =
      !rawKicker ||
      rawKicker === 'One Vault · Every Competitive Exam' ||
      rawKicker === 'Score Vault'
        ? 'Score Vault · Indian Banking Exam Prep'
        : rawKicker;

    const rawHeadline = siteSettings?.heroHeadline?.trim() || '';
    const headline =
      !rawHeadline ||
      rawHeadline === 'Every Exam. One Unstoppable Score.' ||
      rawHeadline === 'Practice Smart. Rank First.'
        ? 'Structured Banking Exam Prep. Real CBT Mock Tests.'
        : rawHeadline;

    const rawSub = siteSettings?.heroSubtitle?.trim() || '';
    const subtitle =
      !rawSub ||
      rawSub.startsWith('From UPSC, Banking') ||
      rawSub === 'Mocks. Active Recall. Every Exam.'
        ? 'Prelims & Mains mock tests, sectional drills, study notes, and banking awareness PDFs for SBI Clerk, IBPS Clerk, SBI PO & IBPS PO.'
        : rawSub;

    const rawCta = siteSettings?.heroCtaLabel?.trim() || '';
    const ctaLabel =
      !rawCta || rawCta === 'Explore All Exams' || rawCta === 'Enter Vault'
        ? 'Explore Mock Tests'
        : rawCta;

    return { kicker, headline, subtitle, ctaLabel };
  }, [siteSettings]);

  const renderTestRows = (tests: UpscTreeNode[], emptyLabel: string) => {
    const visibleTests = isAdmin ? tests : tests.filter((t) => t.isPublished !== false);
    if (visibleTests.length === 0) {
      return (
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md p-8 sm:p-10 text-center">
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">{emptyLabel}</p>
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {visibleTests.map((testNode, idx) => {
          const realMainsPrompts = Array.isArray(testNode.mainsPrompts)
            ? testNode.mainsPrompts.filter((p) => !isTestMetaMarker(p))
            : [];
          const isMainsTest =
            testNode.testStage === 'mains_qcab' ||
            ((!Array.isArray(testNode.questions) || testNode.questions.length === 0) &&
              realMainsPrompts.length > 0);
          const qCount = isMainsTest
            ? realMainsPrompts.length
            : Array.isArray(testNode.questions)
            ? testNode.questions.length
            : 0;
          const extendedMeta = extractTestExtendedMeta(testNode);
          const displayStatus = resolveTestDisplayState({
            isPublished: testNode.isPublished,
            unlockDate: extendedMeta.unlockDate,
          });
          const isHiddenDraft = displayStatus.state === 'hidden';
          const isComingSoon = displayStatus.state === 'coming_soon';
          const nowMs = Date.now();
          const lwStart = testNode.liveWindow?.startsAt ? Date.parse(testNode.liveWindow.startsAt) : NaN;
          const lwEnd = testNode.liveWindow?.endsAt ? Date.parse(testNode.liveWindow.endsAt) : NaN;
          const hasLiveWindow = Number.isFinite(lwStart) && Number.isFinite(lwEnd);
          const isLiveNow = !isComingSoon && hasLiveWindow && nowMs >= lwStart && nowMs <= lwEnd;
          const isLiveUpcoming = hasLiveWindow && nowMs < lwStart;
          const isFree = testNode.isFree !== false || isLiveNow;
          const nodeDescriptor: TestAccessDescriptor = buildUpscTestAccessDescriptor(
            testNode,
            nodesById,
            isLiveNow
          );
          const unlocked =
            isAdmin ||
            isFree ||
            isLiveNow ||
            Boolean(unlockedItemIds?.has(testNode.id)) ||
            hasTestAccess(
              activeUserPasses,
              nodeDescriptor,
              nowMs,
              unlockedItemIds,
              undefined,
              knownTreeNodeIds
            );
          const unlockedByPass = !isAdmin && !isFree && !isLiveNow && unlocked;
          const best = bestAttemptByTestId.get(testNode.id);
          const activeDraft = draftByTestId.get(testNode.id);
          const isDeepLinkedHighlight = highlightedTestId === testNode.id;

          return (
            <motion.div
              key={testNode.id}
              id={`sv-test-row-${testNode.id}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: Math.min(idx * 0.03, 0.24), ease: [0.22, 1, 0.36, 1] }}
              className={`group relative overflow-hidden rounded-2xl border backdrop-blur-md p-4 sm:p-5 transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                isDeepLinkedHighlight
                  ? 'border-[#FACC15] bg-amber-50/85 dark:bg-amber-500/10 shadow-[0_14px_38px_-14px_rgba(234,179,8,0.45)] ring-2 ring-[#FACC15]/50'
                  : 'border-slate-200/80 dark:border-slate-800/90 bg-white/85 dark:bg-slate-900/75 hover:border-[#FACC15]/80 dark:hover:border-[#FACC15]/60 hover:shadow-[0_16px_38px_-24px_rgba(15,23,42,0.28)] dark:hover:shadow-[0_16px_38px_-22px_rgba(250,204,21,0.18)]'
              }`}
            >
              {/* Luminous top hover rim */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#FACC15]/0 group-hover:via-[#FACC15]/75 to-transparent transition-all duration-300"
              />
              <UnlockSheenOverlay active={unlocked && justUnlockedAt > 0} />

              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0F172A] to-slate-800 dark:from-[#FACC15] dark:to-amber-400 text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs transition-transform duration-200 group-hover:scale-105">
                  {isMainsTest ? <BookOpen className="w-4.5 h-4.5" /> : <FileText className="w-4.5 h-4.5" />}
                </div>

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base sm:text-[17px] font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors truncate">
                      {testNode.title}
                    </h3>
                    {isHiddenDraft && isAdmin && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                        Hidden (Draft)
                      </span>
                    )}
                    {isComingSoon && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold">
                        <Timer className="w-3 h-3" />
                        Coming Soon
                      </span>
                    )}
                    {extendedMeta.badgeText && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[10px] font-extrabold">
                        {extendedMeta.badgeText}
                      </span>
                    )}
                    {extendedMeta.difficulty && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${getDifficultyBadgeClasses(
                          extendedMeta.difficulty
                        )}`}
                      >
                        {extendedMeta.difficulty}
                      </span>
                    )}
                    {isLiveNow && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-red-600 dark:text-red-400">
                        <Radio className="w-3 h-3" />
                        Live
                      </span>
                    )}
                    {!isLiveNow && !isComingSoon && isFree && (
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        Free
                      </span>
                    )}
                    {unlockedByPass && !isComingSoon && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" />
                        Unlocked
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                    {qCount > 0 && (
                      <span>{qCount} {isMainsTest ? 'Prompts' : 'Qs'}</span>
                    )}
                    {typeof testNode.durationMinutes === 'number' && testNode.durationMinutes > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {testNode.durationMinutes} min
                      </span>
                    )}
                    {!isMainsTest &&
                      (() => {
                        const perCorrect =
                          testNode.marksPerCorrect ?? testNode.defaultMarking?.positive;
                        const computedMarks =
                          typeof testNode.totalMarks === 'number' && testNode.totalMarks > 0
                            ? testNode.totalMarks
                            : qCount > 0 && typeof perCorrect === 'number' && perCorrect > 0
                            ? Number((qCount * perCorrect).toFixed(1))
                            : null;
                        return computedMarks !== null ? <span>{computedMarks} Marks</span> : null;
                      })()}
                    {testNode.sectionTag && (
                      <span className="text-slate-400 dark:text-slate-500">
                        · {testNode.sectionTag}
                      </span>
                    )}
                    {best && (
                      <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                        · Best {Number(best.score.toFixed(1))}
                      </span>
                    )}
                    {!best && activeDraft && (
                      <span className="text-amber-700 dark:text-[#FACC15] font-bold">
                        · In Progress
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="shrink-0 flex flex-wrap sm:flex-nowrap items-center gap-2">
                {isComingSoon ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs whitespace-nowrap cursor-not-allowed opacity-90"
                  >
                    <Timer className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Unlocks on {displayStatus.unlockDateFormatted}</span>
                  </button>
                ) : isLiveUpcoming && !isAdmin ? (
                  <span className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs whitespace-nowrap">
                    <Timer className="w-3.5 h-3.5" />
                    Upcoming
                  </span>
                ) : unlocked ? (
                  <button
                    type="button"
                    disabled={qCount === 0}
                    onClick={() => onStartUpscTest(testNode)}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all duration-150 hover:scale-[1.03] active:scale-[0.98] cursor-pointer whitespace-nowrap disabled:opacity-50 shadow-xs ${
                      isLiveNow
                        ? 'bg-red-600 hover:bg-red-700 text-white'
                        : activeDraft
                        ? 'bg-[#0F172A] hover:bg-slate-800 text-[#FACC15] dark:bg-[#FACC15] dark:hover:bg-[#EAB308] dark:text-[#0F172A]'
                        : 'bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] hover:shadow-[0_10px_24px_-8px_rgba(234,179,8,0.65)]'
                    }`}
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>
                      {isLiveNow
                        ? 'Join Live'
                        : activeDraft
                        ? 'Resume'
                        : isMainsTest
                        ? 'Open'
                        : best
                        ? 'Retake'
                        : 'Start'}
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
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#FACC15] font-bold text-sm transition-all duration-150 hover:scale-[1.03] active:scale-[0.98] cursor-pointer whitespace-nowrap"
                  >
                    <AnimatedPadlock
                      state={rattlingNodeId === testNode.id ? 'rattle' : 'locked'}
                      size={16}
                      className="text-[#FACC15]"
                    />
                    <span>Unlock Exam</span>
                  </button>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>
    );
  };

  return (
    <section
      className={`max-w-5xl mx-auto px-3 sm:px-6 lg:px-8 ${
        view === 'portal' ? 'py-4 sm:py-8' : 'py-4 sm:py-8'
      }`}
    >
      {/* Loading State (never block the Page 1 entry hero) */}
      {loading && view !== 'portal' ? (
        <div className="max-w-xl mx-auto w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 sm:p-12 text-center space-y-3">
          <Loader2 className="w-6 h-6 animate-spin text-[#EAB308] mx-auto" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Loading...</p>
        </div>
      ) : (
        <>
          {/* ============================================================== */}
          {/* PAGE 1 — GRAND, MODERN, MAGNETIC ENTRY HERO                    */}
          {/* ============================================================== */}
          {view === 'portal' && (() => {
            const rawSub = (heroCopy.subtitle || '').trim();
            const isLegacyGeneric =
              !rawSub ||
              /\b(sbi|ibps|upsc|ssc|banking|clerk|po|courses|mock tests|train|preparation)\b/i.test(
                rawSub
              );
            const catchyTagline = isLegacyGeneric
              ? 'Enter Sharp. Leave Unstoppable.'
              : rawSub;

            return (
              <VaultHeroStage
                brandName={siteSettings?.businessBrandName?.trim() || 'Score Vault'}
                tagline={catchyTagline}
                ctaLabel={isSignedIn ? 'Explore Exams' : 'Sign In to Explore'}
                onExploreExams={() => {
                  if (!isSignedIn) {
                    onSignIn?.();
                    return;
                  }
                  goToHub();
                }}
                onEditHomeSettings={isAdmin ? onEditHomeSettings : undefined}
              />
            );
          })()}

          {/* ============================================================== */}
          {/* PAGE 2 — ADMIN-CONTROLLED HUB BUTTONS (LUMINOUS HEADINGS ONLY) */}
          {/* ============================================================== */}
          {view === 'hub' && (
            <div
              key="screen-hub"
              className="min-h-[calc(100vh-20rem)] flex flex-col justify-center space-y-8 py-4"
            >
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="text-center max-w-xl mx-auto space-y-2.5"
              >
                <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-[#0F172A] dark:text-white text-balance">
                  Explore Exams
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
                  Choose between full mock Test Series and interactive Active Recall.
                </p>
                {isAdmin && onEditHubButtons && (
                  <button
                    type="button"
                    onClick={onEditHubButtons}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] dark:hover:border-[#FACC15] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Sliders className="w-3.5 h-3.5 text-[#CA8A04] dark:text-[#FACC15]" />
                    Manage Buttons
                  </button>
                )}
              </motion.div>

              {siteSettings?.notificationsEnabled !== false && banners.length > 0 && onBannerAction && (
                <div className="max-w-4xl mx-auto w-full">
                  <BroadcastBannerRenderer
                    banners={banners}
                    isSignedIn={Boolean(userId)}
                    hasPass={hasEffectivePass}
                    attemptCount={userAttempts.length}
                    variant="spotlight"
                    onAction={onBannerAction}
                    onNotify={(msg) => onNotify?.(msg)}
                  />
                </div>
              )}

              <div
                className={`grid grid-cols-1 gap-4 sm:gap-5 max-w-4xl mx-auto w-full ${
                  visibleHubButtons.length === 1
                    ? 'sm:grid-cols-1 max-w-md'
                    : visibleHubButtons.length === 2
                    ? 'sm:grid-cols-2'
                    : 'sm:grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {visibleHubButtons.map((btn, idx) => {
                  const Icon = HUB_ICON_MAP[btn.iconKey] || Target;
                  const isRecallBtn =
                    btn.targetType === 'active_recall' ||
                    (btn.targetType === 'custom_tree' && btn.treeMode === 'active_recall');
                  const targetRoot =
                    btn.targetType === 'custom_tree' && btn.rootNodeId
                      ? btn.rootNodeId
                      : isRecallBtn
                      ? ACTIVE_RECALL_ROOT_ID
                      : UPSC_BOARD_ID;

                  let statLine = '';
                  if (btn.targetType !== 'route') {
                    if (isRecallBtn) {
                      const examCount = activeRecallNodes.filter(
                        (n) => n.parentId === targetRoot && n.isPublished !== false
                      ).length;
                      const gameCount =
                        btn.targetType === 'active_recall'
                          ? activeRecallGames.filter((g) => isAdmin || g.isPublished).length
                          : activeRecallGames.filter((g) => {
                              if (!isAdmin && !g.isPublished) return false;
                              return activeRecallNodes.some(
                                (n) => n.id === g.nodeId && n.parentId === targetRoot
                              );
                            }).length;
                      const parts: string[] = [];
                      if (examCount > 0) parts.push(`${examCount} ${examCount === 1 ? 'Exam' : 'Exams'}`);
                      if (gameCount > 0) parts.push(`${gameCount} ${gameCount === 1 ? 'Drill' : 'Drills'}`);
                      statLine = parts.join(' · ');
                    } else {
                      const topCount = nodes.filter(
                        (n) =>
                          (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
                          (targetRoot === UPSC_BOARD_ID
                            ? n.parentId === UPSC_BOARD_ID ||
                              !n.parentId ||
                              (!n.parentId.startsWith('custom_root_') && !nodesById.has(n.parentId))
                            : n.parentId === targetRoot)
                      ).length;
                      const testCount =
                        targetRoot === UPSC_BOARD_ID
                          ? nodes.filter((n) => {
                              if (n.nodeType !== 'test') return false;
                              let cur = nodesById.get(n.parentId);
                              const seen = new Set<string>();
                              while (cur && !seen.has(cur.id)) {
                                seen.add(cur.id);
                                if (cur.parentId?.startsWith('custom_root_')) return false;
                                cur = cur.parentId ? nodesById.get(cur.parentId) : undefined;
                              }
                              return true;
                            }).length
                          : countDescendantTests(targetRoot);
                      const parts: string[] = [];
                      if (topCount > 0) parts.push(`${topCount} ${topCount === 1 ? 'Exam' : 'Exams'}`);
                      if (testCount > 0) parts.push(`${testCount} ${testCount === 1 ? 'Test' : 'Tests'}`);
                      statLine = parts.join(' · ');
                    }
                  }

                  return (
                    <motion.button
                      key={btn.id}
                      type="button"
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.34, delay: idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
                      onClick={() => handleOpenHubButton(btn)}
                      className="group relative overflow-hidden text-left rounded-2xl border border-slate-200/80 dark:border-slate-800/90 hover:border-[#FACC15] dark:hover:border-[#FACC15]/80 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md p-5 sm:p-7 transition-all duration-200 hover:-translate-y-1 active:scale-[0.99] hover:shadow-[0_24px_52px_-22px_rgba(234,179,8,0.34)] dark:hover:shadow-[0_24px_52px_-20px_rgba(250,204,21,0.22)] flex items-center justify-between gap-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-16 -right-16 w-40 h-40 rounded-full bg-[#FACC15]/0 group-hover:bg-[#FACC15]/18 blur-2xl transition-colors duration-300"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#FACC15]/0 group-hover:via-[#FACC15]/85 to-transparent transition-all duration-300"
                      />

                      <div className="relative flex items-center gap-3.5 sm:gap-4 min-w-0">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#0F172A] to-slate-800 dark:from-[#FACC15] dark:to-amber-400 text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs transition-transform duration-200 group-hover:scale-105">
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <h3 className="font-display text-lg sm:text-xl lg:text-2xl font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors truncate">
                            {btn.title}
                          </h3>
                          {btn.subtitle && (
                            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                              {btn.subtitle}
                            </p>
                          )}
                          {statLine && (
                            <p className="text-[11px] font-mono tabular-nums font-semibold text-amber-700/90 dark:text-[#FACC15]/90 pt-0.5">
                              {statLine}
                            </p>
                          )}
                        </div>
                      </div>

                      <span className="relative w-10 h-10 rounded-xl bg-[#FEF9C3] dark:bg-amber-500/15 group-hover:bg-[#FACC15] text-[#0F172A] dark:text-[#FACC15] dark:group-hover:text-[#0F172A] flex items-center justify-center shrink-0 transition-all duration-200">
                        <ArrowRight className="w-4.5 h-4.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* PAGE 3+ — ACTIVE RECALL MULTI-LEVEL EXPLORER                   */}
          {/* ============================================================== */}
          {view === 'active_recall' && (
            activeRecallEnabled ? (
              <div key={`screen-active-recall-${activeRecallRootId}`}>
                <ActiveRecallHub
                  games={activeRecallGames}
                  treeNodes={activeRecallNodes}
                  rootNodeId={activeRecallRootId}
                  hubTitle={activeHubButton?.title || 'Active Recall'}
                  hubSubtitle=""
                  upscNodes={nodes}
                  userId={userId}
                  profile={profile}
                  userPasses={userPasses}
                  activeUserPasses={activeUserPasses}
                  isAdmin={isAdmin}
                  initialExamId={controlledRecallExamId}
                  controlledPathIds={recallPathIds}
                  onPathChange={updateRecallPath}
                  controlledGameId={controlledRecallGameId}
                  onGameChange={onRecallGameChange}
                  embedded
                  onBack={goToHub}
                  onSignIn={onSignIn}
                  onUnlockPass={(cat) => onUnlockPass(cat)}
                  onNotify={onNotify}
                />
              </div>
            ) : (
              <div className="max-w-lg mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Active Recall Temporarily Paused
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  This study mode is currently turned off by the site administrator.
                </p>
                <button
                  type="button"
                  onClick={goToHub}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-bold cursor-pointer"
                >
                  Back to Tracks
                </button>
              </div>
            )
          )}

          {/* ============================================================== */}
          {/* PAGE 3 — EXAMS GRID (HEADING-ONLY SCULPTED LUMINOUS CARDS)     */}
          {/* ============================================================== */}
          {(view === 'exams' || (view === 'branch' && !currentNode)) && (
            <div key={`screen-exams-${activeRootBoardId}`} className="space-y-6 sm:space-y-8">
              <div className="space-y-2">
                <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={goToHub}
                    className="hover:text-[#0F172A] dark:hover:text-[#FACC15] transition-colors cursor-pointer"
                  >
                    Explore Exams
                  </button>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-[#0F172A] dark:text-white font-bold">
                    {activeHubButton?.title || 'Test Series'}
                  </span>
                </nav>
                <motion.h2
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3 }}
                  className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-[#0F172A] dark:text-white"
                >
                  {activeHubButton?.title || 'Exams'}
                </motion.h2>
              </div>

              {topExamNodes.length === 0 ? (
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md p-8 sm:p-10 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center mx-auto">
                    <Landmark className="w-6 h-6" />
                  </div>
                  <h3 className="text-lg font-bold text-[#0F172A] dark:text-white">
                    {activeHubButton?.title || 'Exams'}
                  </h3>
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
                      <span>{seeding ? 'Setting up...' : 'Publish Default Exams'}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {topExamNodes.map((exam, idx) => {
                    const branchUnlocked = hasPassOrItemForBranch(exam);
                    return (
                      <motion.button
                        key={exam.id}
                        type="button"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.32, delay: Math.min(idx * 0.045, 0.3), ease: [0.22, 1, 0.36, 1] }}
                        onClick={() => enterNode(exam.id)}
                        className="group relative overflow-hidden text-left rounded-2xl border border-slate-200/80 dark:border-slate-800/90 hover:border-[#FACC15] dark:hover:border-[#FACC15]/80 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md p-5 sm:p-6 transition-all duration-200 hover:-translate-y-1 active:scale-[0.99] hover:shadow-[0_22px_48px_-22px_rgba(234,179,8,0.34)] dark:hover:shadow-[0_22px_48px_-20px_rgba(250,204,21,0.22)] flex items-center justify-between gap-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                      >
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute -top-14 -right-14 w-32 h-32 rounded-full bg-[#FACC15]/0 group-hover:bg-[#FACC15]/18 blur-2xl transition-colors duration-300"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-7 top-0 h-px bg-gradient-to-r from-transparent via-[#FACC15]/0 group-hover:via-[#FACC15]/85 to-transparent transition-all duration-300"
                        />

                        <div className="relative flex items-center gap-3.5 sm:gap-4 min-w-0">
                          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-[#0F172A] to-slate-800 dark:from-[#FACC15] dark:to-amber-400 text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs transition-transform duration-200 group-hover:scale-105">
                            <Landmark className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors truncate">
                              {exam.title}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 flex items-center gap-1.5 flex-wrap">
                              {countDirectTracks(exam.id) > 0 && (
                                <span>{countDirectTracks(exam.id)} {countDirectTracks(exam.id) === 1 ? 'Branch' : 'Branches'}</span>
                              )}
                              {countDirectTracks(exam.id) > 0 && countDescendantTests(exam.id) > 0 && (
                                <span aria-hidden="true">·</span>
                              )}
                              {countDescendantTests(exam.id) > 0 && (
                                <span>{countDescendantTests(exam.id)} {countDescendantTests(exam.id) === 1 ? 'Test' : 'Tests'}</span>
                              )}
                              {branchUnlocked && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Unlocked
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <span className="relative w-9 h-9 rounded-xl bg-[#FEF9C3] dark:bg-amber-500/15 group-hover:bg-[#FACC15] text-[#0F172A] dark:text-[#FACC15] dark:group-hover:text-[#0F172A] flex items-center justify-center shrink-0 transition-all duration-200">
                          <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </span>
                      </motion.button>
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
            <div key={`screen-branch-${currentNode.id}`} className="space-y-6 sm:space-y-8">
              <div className="space-y-2">
                <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={goToHub}
                    className="hover:text-[#0F172A] dark:hover:text-[#FACC15] transition-colors cursor-pointer"
                  >
                    Explore Exams
                  </button>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  <button
                    type="button"
                    onClick={goToExams}
                    className="hover:text-[#0F172A] dark:hover:text-[#FACC15] transition-colors cursor-pointer"
                  >
                    {activeHubButton?.title || 'Test Series'}
                  </button>
                  {pathNodes.map((pn, idx) => {
                    const isLast = idx === pathNodes.length - 1;
                    return (
                      <span key={pn.id} className="inline-flex items-center gap-1.5">
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                        {isLast ? (
                          <span className="text-[#0F172A] dark:text-white font-bold">
                            {pn.title}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => jumpToPathIndex(idx)}
                            className="hover:text-[#0F172A] dark:hover:text-[#FACC15] transition-colors cursor-pointer"
                          >
                            {pn.title}
                          </button>
                        )}
                      </span>
                    );
                  })}
                </nav>
                <motion.h2
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3 }}
                  className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-[#0F172A] dark:text-white"
                >
                  {currentNode.title}
                </motion.h2>
              </div>

              {/* 1. Nested Sub-Exams (Heading-Only Luminous Cards) */}
              {directSubExams.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {directSubExams.map((sub, idx) => {
                    const branchUnlocked = hasPassOrItemForBranch(sub);
                    return (
                      <motion.button
                        key={sub.id}
                        type="button"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3, delay: Math.min(idx * 0.045, 0.25), ease: [0.22, 1, 0.36, 1] }}
                        onClick={() => enterNode(sub.id)}
                        className="group relative overflow-hidden text-left rounded-2xl border border-slate-200/80 dark:border-slate-800/90 hover:border-[#FACC15] dark:hover:border-[#FACC15]/80 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md p-5 sm:p-6 transition-all duration-200 hover:-translate-y-1 active:scale-[0.99] hover:shadow-[0_22px_48px_-22px_rgba(234,179,8,0.32)] dark:hover:shadow-[0_22px_48px_-20px_rgba(250,204,21,0.2)] flex items-center justify-between gap-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
                      >
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute -top-14 -right-14 w-32 h-32 rounded-full bg-[#FACC15]/0 group-hover:bg-[#FACC15]/18 blur-2xl transition-colors duration-300"
                        />
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-7 top-0 h-px bg-gradient-to-r from-transparent via-[#FACC15]/0 group-hover:via-[#FACC15]/85 to-transparent transition-all duration-300"
                        />

                        <div className="relative flex items-center gap-3.5 min-w-0">
                          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0F172A] to-slate-800 dark:from-[#FACC15] dark:to-amber-400 text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs transition-transform duration-200 group-hover:scale-105">
                            <GitBranch className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors truncate">
                              {sub.title}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 flex items-center gap-1.5 flex-wrap">
                              {countDirectTracks(sub.id) > 0 && (
                                <span>{countDirectTracks(sub.id)} {countDirectTracks(sub.id) === 1 ? 'Section' : 'Sections'}</span>
                              )}
                              {countDirectTracks(sub.id) > 0 && countDescendantTests(sub.id) > 0 && (
                                <span aria-hidden="true">·</span>
                              )}
                              {countDescendantTests(sub.id) > 0 && (
                                <span>{countDescendantTests(sub.id)} {countDescendantTests(sub.id) === 1 ? 'Test' : 'Tests'}</span>
                              )}
                              {branchUnlocked && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Unlocked
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <span className="relative w-9 h-9 rounded-xl bg-[#FEF9C3] dark:bg-amber-500/15 group-hover:bg-[#FACC15] text-[#0F172A] dark:text-[#FACC15] dark:group-hover:text-[#0F172A] flex items-center justify-center shrink-0 transition-all duration-200">
                          <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {/* 2. Horizontal Section Tabs (PYQ / Full Length / Sectional) + Clean Test List */}
              {directCategories.length > 0 && (() => {
                const freeInSection = displayedSectionTests.filter((t) => t.isFree !== false).length;
                return (
                  <div className="space-y-4 sm:space-y-5">
                    <div className="border-b border-slate-200 dark:border-slate-800 -mx-1 px-1 overflow-x-auto scrollbar-thin">
                      <div
                        role="tablist"
                        aria-label="Exam sections"
                        className="flex items-center gap-1 sm:gap-2 min-w-max"
                      >
                        {directCategories.map((cat) => {
                          const Icon = categoryIcon(cat.categoryType);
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
                              className={`relative inline-flex items-center gap-2 px-4 py-3 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                isActive
                                  ? 'text-[#0F172A] dark:text-[#FACC15]'
                                  : 'text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                              }`}
                            >
                              <Icon className="w-4 h-4 shrink-0" />
                              <span>{cat.title}</span>
                              <span
                                className={`font-mono text-xs tabular-nums ${
                                  isActive
                                    ? 'text-amber-700 dark:text-[#FACC15]'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {countDescendantTests(cat.id)}
                              </span>
                              {isActive && (
                                <motion.span
                                  layoutId="sv-test-section-underline"
                                  transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                                  className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-[#0F172A] dark:bg-[#FACC15]"
                                />
                              )}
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
                            className={`relative inline-flex items-center gap-2 px-4 py-3 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              resolvedCategoryId === '__all__'
                                ? 'text-[#0F172A] dark:text-[#FACC15]'
                                : 'text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                            }`}
                          >
                            <span>All Tests</span>
                            <span
                              className={`font-mono text-xs tabular-nums ${
                                resolvedCategoryId === '__all__'
                                  ? 'text-amber-700 dark:text-[#FACC15]'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {totalDirectCategoryTests}
                            </span>
                            {resolvedCategoryId === '__all__' && (
                              <motion.span
                                layoutId="sv-test-section-underline"
                                transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                                className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-[#0F172A] dark:bg-[#FACC15]"
                              />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Selected Section Summary Strip */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <p className="font-semibold text-[#0F172A] dark:text-white tabular-nums">
                        {resolvedCategoryId === '__all__'
                          ? 'All Sections'
                          : activeCategoryNode?.title || 'Section'}
                        <span className="font-normal text-slate-400 dark:text-slate-500 mx-1.5">·</span>
                        <span className="font-mono font-normal text-slate-600 dark:text-slate-300">
                          {displayedSectionTests.length}{' '}
                          {displayedSectionTests.length === 1 ? 'Test' : 'Tests'}
                          {freeInSection > 0 ? ` · ${freeInSection} Free` : ''}
                        </span>
                      </p>

                      {subjectSectionTags.length > 1 && (
                        <div
                          role="tablist"
                          aria-label="Filter by topic"
                          className="flex items-center gap-1.5 overflow-x-auto max-w-full"
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={activeSubjectTag === 'all'}
                            onClick={() => setActiveSubjectTag('all')}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              activeSubjectTag === 'all'
                                ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A]'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            All
                          </button>
                          {subjectSectionTags.map((tag) => {
                            const selected = activeSubjectTag === tag;
                            return (
                              <button
                                key={tag}
                                type="button"
                                role="tab"
                                aria-selected={selected}
                                onClick={() => setActiveSubjectTag(tag)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                  selected
                                    ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A]'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                {tag}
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
                );
              })()}

              {/* 3. Direct Tests attached to current level (whether Category or intermediate Branch) */}
              {(currentNode.nodeType === 'category' || directTests.length > 0) && (
                <div className="space-y-3">
                  {directCategories.length > 0 && directTests.length > 0 && (
                    <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 pt-1">
                      Direct Tests in {currentNode.title}
                    </h3>
                  )}
                  {renderTestRows(directTests, `No tests published in ${currentNode.title} yet.`)}
                </div>
              )}

              {currentNode.nodeType !== 'category' &&
                directSubExams.length === 0 &&
                directCategories.length === 0 &&
                directTests.length === 0 && (
                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md p-8 sm:p-10 text-center">
                    <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                      No tests published under {currentNode.title} yet.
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
