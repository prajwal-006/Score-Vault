import { Suspense, useEffect, useMemo, useState } from 'react';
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
  FolderOpen,
  GitBranch,
  Landmark,
  Layers,
  Loader2,
  Play,
  Radio,
  Sparkles,
  Target,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import { ComingSoonState } from './ComingSoonState';
import { AnimatedPadlock, UnlockSheenOverlay } from './MotionPrimitives';
import { VaultHeroStage } from './VaultHeroStage';
import {
  buildUpscTestAccessDescriptor,
  collectKnownTreeNodeIds,
  hasTestAccess,
  type TestAccessDescriptor,
} from '../lib/accessControl';
import { DEFAULT_HUB_BUTTONS } from '../lib/hubButtonsService';
import { getCategoryCardImage, getHubCardImage } from '../lib/visualAssets';
import {
  LOCKED_BRANCH_BUTTON_CLASS,
  LOCKED_HUB_ARROW_CLASS,
  LOCKED_HUB_BUTTON_CLASS,
  LOCKED_HUB_ICON_BOX_CLASS,
  LOCKED_HUB_TITLE_CLASS,
  LOCKED_SECTION_TAB_ACTIVE_CLASS,
  LOCKED_SECTION_TAB_BASE_CLASS,
  LOCKED_SECTION_TAB_INACTIVE_CLASS,
  LOCKED_SECTION_TAB_INDICATOR_CLASS,
} from '../lib/buttonDesignSystem';
import { UPSC_BOARD_ID } from '../lib/upscTreeService';
import {
  extractTestExtendedMeta,
  formatShortTestTitle,
  getDifficultyBadgeClasses,
  groupSubExamsBySharedPrefix,
  isTestMetaMarker,
  resolveTestDisplayState,
  splitSubExamAndStage,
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

const ActiveRecallHub = lazyWithRetry(() =>
  import('./active-recall/ActiveRecallHub').then((m) => ({ default: m.ActiveRecallHub }))
);
const BroadcastBannerRenderer = lazyWithRetry(() =>
  import('./BroadcastBannerRenderer').then((m) => ({ default: m.BroadcastBannerRenderer }))
);
const ACTIVE_RECALL_ROOT_ID = 'active_recall_root';

interface UpscExplorerFlowProps {
  siteSettings?: SiteSettings;
  nodes: UpscTreeNode[];
  hubButtons?: HubButtonConfig[];
  activeRecallNodes?: ActiveRecallTreeNode[];
  legacyTests?: MockTest[];
  legacyExams?: Exam[];
  scheduledTests?: ScheduledTestEvent[];
  activeRecallGames?: ActiveRecallGame[];
  allowedExamKeys?: Set<string> | null;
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
  allowedExamKeys = null,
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
  banners = [],
  onBannerAction,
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
  onSignIn,
  onUnlockPass,
  onUnlockTest,
  onSeedUpscTree,
  onNotify,
}: UpscExplorerFlowProps) {
  void todaySprintCompleted;
  void onStartDailyQuiz;
  void seeding;
  void onSeedUpscTree;
  void Flame;
  void Radio;
  const [rattlingNodeId, setRattlingNodeId] = useState<string | null>(null);
  const [internalView, setInternalView] = useState<ExplorerScreenView>('portal');
  const [internalPathIds, setInternalPathIds] = useState<string[]>([]);
  const [internalHubButtonId, setInternalHubButtonId] = useState<string | null>(null);
  const [internalRecallPathIds, setInternalRecallPathIds] = useState<string[]>([]);
  const [internalCategoryId, setInternalCategoryId] = useState<string | null>(null);
  const [activeSubjectTag, setActiveSubjectTag] = useState<string>('all');
  const [catalogTrail, setCatalogTrail] = useState<{
    categoryKey?: string;
    examKey?: string;
    subExamKey?: string;
    stageKey?: string;
    divisionName?: string;
  }>(() => {
    try {
      const raw = window.sessionStorage.getItem('sv_catalog_trail_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return {};
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem('sv_catalog_trail_v1', JSON.stringify(catalogTrail));
    } catch {
      // ignore storage errors
    }
  }, [catalogTrail]);

  const isSignedIn = Boolean(userId);
  const rawView = controlledView ?? internalView;
  const view: ExplorerScreenView = rawView;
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
          if (!isSignedIn) return false;
          if (b.targetRoute === 'passes' && siteSettings?.passesEnabled === false) return false;
          if (b.targetRoute === 'planner') return false;
          if (b.targetRoute === 'revision' && siteSettings?.mistakeVaultEnabled === false) return false;
          if (b.targetRoute === 'refer' && siteSettings?.referralEnabled === false) return false;
          if (b.targetRoute === 'faq' && siteSettings?.faqDrawerEnabled === false) return false;
        }
        // Hide custom hub buttons pointing to exams that were deleted or not created
        if (b.targetType === 'custom_tree' && b.treeMode !== 'active_recall' && b.rootNodeId) {
          if (allowedExamKeys) {
            const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
            const matchesCreated =
              allowedExamKeys.has(norm(b.rootNodeId)) || allowedExamKeys.has(norm(b.title));
            if (!matchesCreated) return false;
          }
          const hasAnyPlayable = nodes.some((n) => {
            if (n.nodeType !== 'test' || n.isPublished === false) return false;
            const realMains = Array.isArray(n.mainsPrompts)
              ? n.mainsPrompts.filter((p) => !isTestMetaMarker(p))
              : [];
            const qLen = Array.isArray(n.questions) ? n.questions.length : 0;
            if (qLen === 0 && realMains.length === 0) return false;
            let cur: UpscTreeNode | undefined = n;
            const seen = new Set<string>();
            while (cur && !seen.has(cur.id)) {
              if (cur.id === b.rootNodeId || cur.parentId === b.rootNodeId) return true;
              seen.add(cur.id);
              cur = cur.parentId ? nodes.find((x) => x.id === cur!.parentId) : undefined;
            }
            return false;
          });
          if (!hasAnyPlayable) return false;
        }
        return true;
      })
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
  }, [
    hubButtons,
    allowedExamKeys,
    isSignedIn,
    isAdmin,
    nodes,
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

  const sortNodes = (list: UpscTreeNode[]) =>
    [...list].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
    );

  // Top-level Exam cards displayed on Page 3 — strictly ONLY exams created via Admin Exams button
  const rawTopExamNodes = useMemo(() => {
    const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
    const base = activeRootBoardId === UPSC_BOARD_ID
      ? sortNodes(
          nodes.filter(
            (n) =>
              (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
              Boolean(n.title?.trim()) &&
              (n.parentId === UPSC_BOARD_ID ||
                !n.parentId ||
                (!n.parentId.startsWith('custom_root_') && !nodesById.has(n.parentId)))
          )
        )
      : sortNodes(
          nodes.filter(
            (n) =>
              (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
              Boolean(n.title?.trim()) &&
              n.parentId === activeRootBoardId
          )
        );
    if (!allowedExamKeys) return base;
    return base.filter(
      (n) =>
        allowedExamKeys.has(norm(n.id)) ||
        allowedExamKeys.has(norm(n.title)) ||
        (n.shortCode ? allowedExamKeys.has(norm(n.shortCode)) : false)
    );
  }, [nodes, nodesById, activeRootBoardId, allowedExamKeys]);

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

  const isPlayableTestNode = (node: UpscTreeNode): boolean => {
    if (node.nodeType !== 'test') return false;
    if (!node.title?.trim()) return false;
    if (node.isPublished === false) return false;
    const meta = extractTestExtendedMeta(node);
    if (meta.catalogStatus === 'hidden') return false;
    const realMains = Array.isArray(node.mainsPrompts)
      ? node.mainsPrompts.filter((p) => !isTestMetaMarker(p))
      : [];
    const qLen = Array.isArray(node.questions) ? node.questions.length : 0;
    return qLen > 0 || realMains.length > 0;
  };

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
          if (isPlayableTestNode(kid)) total += 1;
        } else {
          queue.push(kid.id);
        }
      }
    }
    return total;
  };

  const countDirectTracks = (nodeId: string): number =>
    (childrenByParent.get(nodeId) || []).filter(
      (c) =>
        (c.nodeType === 'sub_exam' || c.nodeType === 'exam' || c.nodeType === 'category') &&
        Boolean(c.title?.trim()) &&
        countDescendantTests(c.id) > 0
    ).length;

  // Strictly show only exams whose exam name has been created AND which have real test details
  const topExamNodes = useMemo(
    () =>
      rawTopExamNodes.filter(
        (exam) => Boolean(exam.title?.trim()) && countDescendantTests(exam.id) > 0
      ),
    [rawTopExamNodes, childrenByParent]
  );

  // Non-destructive hierarchy: Category -> Exam -> Sub-Exam (e.g. SBI Clerk) -> Stage (Prelims | Mains, optional) -> n Divisions -> Tests
  // Auto-parses legacy "SBI Clerk - Prelims" / "SBI Clerk - Mains" and skips Stage selector for stageless exams.
  const examHierarchyCategories = useMemo(() => {
    type StageGroup = {
      key: string;
      name: string;
      tests: UpscTreeNode[];
      minOrder: number;
    };
    type SubExamBucket = {
      key: string;
      name: string;
      stages: StageGroup[]; // empty stage name '' means single-stage / no Stage selector
      hasNamedStages: boolean;
      tests: UpscTreeNode[];
      minOrder: number;
    };
    type ExamBucket = {
      key: string;
      examNode: UpscTreeNode;
      name: string;
      stages: SubExamBucket[];
      totalTests: number;
      minOrder: number;
    };
    type CategoryBucket = {
      key: string;
      name: string;
      exams: ExamBucket[];
      totalTests: number;
      minOrder: number;
    };

    const stageSortRank = (name: string): number => {
      const n = name.trim().toLowerCase();
      if (!n) return 99;
      if (/^(prelims?|pre)\b/.test(n)) return 1;
      if (/^(tier|phase|paper|cbt|stage|part|session|slot|round|level|module|shift)\s*[-–]?\s*(1|i)\b/.test(n)) return 1;
      if (/^(mains?|main)\b/.test(n)) return 2;
      if (/^(tier|phase|paper|cbt|stage|part|session|slot|round|level|module|shift)\s*[-–]?\s*(2|ii)\b/.test(n)) return 2;
      if (/^(tier|phase|paper|cbt|stage|part|session|slot|round|level|module|shift)\s*[-–]?\s*(3|iii)\b/.test(n)) return 3;
      if (/^(tier|phase|paper|cbt|stage|part|session|slot|round|level|module|shift)\s*[-–]?\s*(4|iv)\b/.test(n)) return 4;
      if (/^(descriptive|essay)\b/.test(n)) return 5;
      if (/^(skill\s*test|typing)\b/.test(n)) return 6;
      if (/^interview\b/.test(n)) return 7;
      return 10;
    };

    const catMap = new Map<
      string,
      {
        name: string;
        exams: Map<
          string,
          {
            examNode: UpscTreeNode;
            name: string;
            subExams: Map<
              string,
              {
                name: string;
                tests: UpscTreeNode[];
                stageBuckets: Map<string, { name: string; tests: UpscTreeNode[]; minOrder: number }>;
                minOrder: number;
              }
            >;
            minOrder: number;
          }
        >;
        minOrder: number;
      }
    >();

    const collectDescendantTestsWithStage = (
      rootExam: UpscTreeNode
    ): Array<{ test: UpscTreeNode; subExamName: string; stageName: string }> => {
      const out: Array<{ test: UpscTreeNode; subExamName: string; stageName: string }> = [];
      const seen = new Set<string>();
      const queue: Array<{ id: string; stageLabel: string }> = [
        { id: rootExam.id, stageLabel: '' },
      ];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (seen.has(cur.id)) continue;
        seen.add(cur.id);
        const kids = sortNodes(childrenByParent.get(cur.id) || []);
        for (const kid of kids) {
          if (kid.nodeType === 'test') {
            if (isPlayableTestNode(kid)) {
              const meta = extractTestExtendedMeta(kid);
              const rawSub =
                meta.catalogSubExam?.trim() ||
                cur.stageLabel ||
                kid.sectionTag?.trim() ||
                'Tests';
              const parsed = splitSubExamAndStage(rawSub, meta.catalogStage);
              out.push({
                test: kid,
                subExamName: parsed.subExam,
                stageName: parsed.stage,
              });
            }
          } else {
            const nextStage = cur.stageLabel || kid.title?.trim() || '';
            queue.push({ id: kid.id, stageLabel: nextStage });
          }
        }
      }
      return out;
    };

    for (const exam of topExamNodes) {
      const rawItems = collectDescendantTestsWithStage(exam);
      const items = groupSubExamsBySharedPrefix(
        rawItems,
        (x) => x.subExamName,
        (x) => x.stageName
      ).map((g) => ({
        test: g.item.test,
        subExamName: g.subExam,
        stageName: g.stage,
      }));
      for (const { test, subExamName, stageName } of items) {
        const meta = extractTestExtendedMeta(test);
        const catName = meta.catalogCategory?.trim() || 'General';
        const examDisplayName = meta.catalogExam?.trim() || exam.title.trim();
        const catKey = catName.toLowerCase();
        const examKey = `${catKey}::${examDisplayName.toLowerCase()}`;
        const subKey = subExamName.toLowerCase();
        const childStageKey = stageName.toLowerCase();
        const orderNum =
          typeof meta.catalogDisplayOrder === 'number'
            ? meta.catalogDisplayOrder
            : test.sortOrder ?? 9999;

        let cat = catMap.get(catKey);
        if (!cat) {
          cat = { name: catName, exams: new Map(), minOrder: orderNum };
          catMap.set(catKey, cat);
        } else if (orderNum < cat.minOrder) {
          cat.minOrder = orderNum;
        }

        let ex = cat.exams.get(examKey);
        if (!ex) {
          ex = {
            examNode: exam,
            name: examDisplayName,
            subExams: new Map(),
            minOrder: orderNum,
          };
          cat.exams.set(examKey, ex);
        } else if (orderNum < ex.minOrder) {
          ex.minOrder = orderNum;
        }

        let sub = ex.subExams.get(subKey);
        if (!sub) {
          sub = { name: subExamName, tests: [], stageBuckets: new Map(), minOrder: orderNum };
          ex.subExams.set(subKey, sub);
        } else if (orderNum < sub.minOrder) {
          sub.minOrder = orderNum;
        }
        sub.tests.push(test);

        let sg = sub.stageBuckets.get(childStageKey);
        if (!sg) {
          sg = { name: stageName, tests: [], minOrder: orderNum };
          sub.stageBuckets.set(childStageKey, sg);
        } else if (orderNum < sg.minOrder) {
          sg.minOrder = orderNum;
        }
        sg.tests.push(test);
      }
    }

    const orderTestList = (list: UpscTreeNode[]) =>
      [...list].sort((a, b) => {
        const ma = extractTestExtendedMeta(a);
        const mb = extractTestExtendedMeta(b);
        const oa =
          typeof ma.catalogDisplayOrder === 'number'
            ? ma.catalogDisplayOrder
            : a.sortOrder ?? 9999;
        const ob =
          typeof mb.catalogDisplayOrder === 'number'
            ? mb.catalogDisplayOrder
            : b.sortOrder ?? 9999;
        return oa - ob || a.title.localeCompare(b.title);
      });

    const categories: CategoryBucket[] = Array.from(catMap.entries()).map(
      ([catKey, cat]) => {
        const exams: ExamBucket[] = Array.from(cat.exams.entries())
          .map(([examKey, ex]) => {
            const stages: SubExamBucket[] = Array.from(ex.subExams.entries())
              .map(([subKey, sub]) => {
                const subFullKey = `${examKey}::${subKey}`;
                const stageGroups: StageGroup[] = Array.from(sub.stageBuckets.entries())
                  .map(([sgKey, sg]) => ({
                    key: `${subFullKey}::${sgKey || 'default'}`,
                    name: sg.name,
                    tests: orderTestList(sg.tests),
                    minOrder: sg.minOrder,
                  }))
                  .sort(
                    (a, b) =>
                      stageSortRank(a.name) - stageSortRank(b.name) ||
                      a.minOrder - b.minOrder ||
                      a.name.localeCompare(b.name)
                  );
                const hasNamedStages = stageGroups.some((sg) => Boolean(sg.name));
                return {
                  key: subFullKey,
                  name: sub.name,
                  stages: stageGroups,
                  hasNamedStages,
                  tests: orderTestList(sub.tests),
                  minOrder: sub.minOrder,
                };
              })
              .sort((a, b) => a.minOrder - b.minOrder || a.name.localeCompare(b.name));
            return {
              key: examKey,
              examNode: ex.examNode,
              name: ex.name,
              stages,
              totalTests: stages.reduce((s, st) => s + st.tests.length, 0),
              minOrder: ex.minOrder,
            };
          })
          .sort(
            (a, b) =>
              a.minOrder - b.minOrder || a.name.localeCompare(b.name)
          );
        return {
          key: catKey,
          name: cat.name,
          exams,
          totalTests: exams.reduce((s, ex) => s + ex.totalTests, 0),
          minOrder: cat.minOrder,
        };
      }
    );

    return categories.sort((a, b) => {
      if (a.key === 'general' && b.key !== 'general') return 1;
      if (b.key === 'general' && a.key !== 'general') return -1;
      return a.minOrder - b.minOrder || a.name.localeCompare(b.name);
    });
  }, [topExamNodes, childrenByParent]);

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
              (c) =>
                (c.nodeType === 'sub_exam' || c.nodeType === 'exam') &&
                Boolean(c.title?.trim()) &&
                countDescendantTests(c.id) > 0
            )
          )
        : [],
    [currentNode, childrenByParent]
  );

  const directCategories = useMemo(
    () =>
      currentNode
        ? sortNodes(
            (childrenByParent.get(currentNode.id) || []).filter(
              (c) =>
                c.nodeType === 'category' &&
                Boolean(c.title?.trim()) &&
                countDescendantTests(c.id) > 0
            )
          )
        : [],
    [currentNode, childrenByParent]
  );

  const directTests = useMemo(
    () =>
      currentNode
        ? sortNodes(
            (childrenByParent.get(currentNode.id) || []).filter((c) => isPlayableTestNode(c))
          )
        : [],
    [currentNode, childrenByParent, isAdmin]
  );

  const bestAttemptByTestId = useMemo(() => {
    const map = new Map<string, TestAttempt>();
    userAttempts.forEach((a) => {
      const prev = map.get(a.testId);
      if (!prev || a.score > prev.score) map.set(a.testId, a);
    });
    return map;
  }, [userAttempts]);

  // Navigation Handlers
  const goToHub = () => {
    updateHubButton(null);
    updateRecallPath([]);
    updateNavigation('hub', []);
    setCatalogTrail({});
    setActiveCategoryId(null);
    setActiveSubjectTag('all');
  };

  const goToExams = () => {
    updateNavigation('exams', []);
    setCatalogTrail({});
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
    const visibleTests = tests.filter((t) => isPlayableTestNode(t));
    if (visibleTests.length === 0) {
      return <ComingSoonState label={emptyLabel} />;
    }

    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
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
          const isComingSoon =
            displayStatus.state === 'coming_soon' ||
            extendedMeta.catalogStatus === 'coming_soon';
          const nowMs = Date.now();
          const lwStart = testNode.liveWindow?.startsAt ? Date.parse(testNode.liveWindow.startsAt) : NaN;
          const lwEnd = testNode.liveWindow?.endsAt ? Date.parse(testNode.liveWindow.endsAt) : NaN;
          const hasLiveWindow = Number.isFinite(lwStart) && Number.isFinite(lwEnd);
          const isLiveNow = !isComingSoon && hasLiveWindow && nowMs >= lwStart && nowMs <= lwEnd;
          const isLiveUpcoming = hasLiveWindow && nowMs < lwStart;
          const hasExplicitLockInList = visibleTests.some(
            (t) => t.isFree === false || extractTestExtendedMeta(t).catalogAccess === 'Locked'
          );
          const unifiedAccess: 'Open' | 'Locked' = isLiveNow
            ? 'Open'
            : extendedMeta.catalogAccess
            ? extendedMeta.catalogAccess
            : hasExplicitLockInList
            ? testNode.isFree !== false
              ? 'Open'
              : 'Locked'
            : idx === 0
            ? 'Open'
            : 'Locked';
          const isFree = unifiedAccess === 'Open';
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
              className={`group relative overflow-hidden rounded-[20px] border p-4 sm:p-5 transition-all duration-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                isDeepLinkedHighlight
                  ? 'border-[#0F766E] dark:border-[#FACC15] bg-[#E3F1EE]/90 dark:bg-amber-500/10 shadow-[0_14px_34px_-14px_rgba(15,118,110,0.3)] dark:shadow-[0_14px_36px_-14px_rgba(234,179,8,0.38)] ring-2 ring-[#0F766E]/35 dark:ring-[#FACC15]/45'
                  : 'border-[var(--sv-border)] dark:border-slate-700/75 bg-[var(--sv-surface)] dark:bg-[#0F172A] hover:border-[#0F766E]/65 dark:hover:border-sky-400/55 shadow-[0_4px_14px_-6px_rgba(24,28,38,0.08)] dark:shadow-[0_10px_24px_-12px_rgba(0,0,0,0.68)] hover:-translate-y-0.5 hover:shadow-[0_12px_26px_-12px_rgba(15,118,110,0.16)] dark:hover:shadow-[0_16px_34px_-14px_rgba(0,0,0,0.82)]'
              }`}
            >
              {/* Soft top hover rim */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-[#0F766E]/0 dark:via-[#FACC15]/0 group-hover:via-[#0F766E]/45 dark:group-hover:via-[#FACC15]/55 to-transparent transition-all duration-300"
              />
              <UnlockSheenOverlay active={unlocked && justUnlockedAt > 0} />

              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#0F766E] to-[#115E59] dark:from-[#FACC15] dark:to-[#EAB308] text-white dark:text-[#070C18] flex items-center justify-center shrink-0 shadow-xs transition-transform duration-200 group-hover:scale-105">
                  {isMainsTest ? <BookOpen className="w-4.5 h-4.5" /> : <FileText className="w-4.5 h-4.5" />}
                </div>

                <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h3 className="text-base sm:text-[17px] font-bold tracking-tight text-[var(--sv-ink)] dark:text-slate-100 group-hover:text-[#0F766E] dark:group-hover:text-[#FACC15] transition-colors truncate">
                    {formatShortTestTitle(testNode.title, idx)}
                  </h3>
                  {isHiddenDraft && isAdmin && (
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      · Draft
                    </span>
                  )}
                  {isComingSoon && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                      <Timer className="w-3 h-3" />
                      Scheduled
                    </span>
                  )}
                  {isLiveNow && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
                      <Radio className="w-3 h-3" />
                      Live
                    </span>
                  )}
                  {!isComingSoon && isFree && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      Free
                    </span>
                  )}
                  {!isComingSoon && !unlocked && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      <AnimatedPadlock state="locked" size={12} className="shrink-0" />
                      Locked
                    </span>
                  )}
                  {extendedMeta.difficulty && (
                    <span
                      className={`text-[11px] font-semibold ${getDifficultyBadgeClasses(
                        extendedMeta.difficulty
                      )} !bg-transparent !border-0 !p-0`}
                    >
                      · {extendedMeta.difficulty}
                    </span>
                  )}
                </div>
              </div>

              <div className="shrink-0 flex items-center gap-2">
                {isComingSoon ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs whitespace-nowrap cursor-not-allowed opacity-90"
                  >
                    <Timer className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Scheduled</span>
                  </button>
                ) : isLiveUpcoming && !isAdmin ? (
                  <span className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs whitespace-nowrap">
                    <Timer className="w-3.5 h-3.5" />
                    Upcoming
                  </span>
                ) : unlocked ? (
                  qCount === 0 ? (
                    <span className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[var(--sv-surface-soft)] dark:bg-slate-800 border border-[var(--sv-border)] dark:border-slate-700 text-[var(--sv-ink-muted)] font-semibold text-xs whitespace-nowrap">
                      <Timer className="w-3.5 h-3.5" />
                      <span>Soon</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onStartUpscTest(testNode)}
                      className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl font-bold text-sm transition-all duration-150 hover:scale-[1.02] active:scale-[0.98] cursor-pointer whitespace-nowrap shadow-xs ${
                        isLiveNow
                          ? 'bg-red-600 hover:bg-red-700 text-white'
                          : activeDraft
                          ? 'bg-[#0F172A] hover:bg-slate-800 text-[#FACC15] dark:bg-[#FACC15] dark:hover:bg-[#EAB308] dark:text-[#0F172A]'
                          : 'bg-gradient-to-r from-[#0F766E] to-[#0D9488] dark:from-[#FACC15] dark:to-[#F59E0B] text-white dark:text-[#0F172A]'
                      }`}
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>
                        {isLiveNow
                          ? 'Join'
                          : activeDraft
                          ? 'Resume'
                          : !isMainsTest && best
                          ? 'Result / Retake'
                          : 'Start'}
                      </span>
                    </button>
                  )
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
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 h-10 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#FACC15] font-bold text-sm transition-all duration-150 hover:scale-[1.03] active:scale-[0.98] cursor-pointer whitespace-nowrap"
                  >
                    <AnimatedPadlock
                      state={rattlingNodeId === testNode.id ? 'rattle' : 'locked'}
                      size={16}
                      className="text-[#FACC15]"
                    />
                    <span>Unlock</span>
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 py-6" aria-busy="true" aria-label="Loading">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="sv-card overflow-hidden">
              <div className="aspect-[16/9] w-full sv-shimmer" />
              <div className="p-5 flex items-center justify-between gap-3">
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-2/3 rounded-md sv-shimmer" />
                  <div className="h-3 w-1/3 rounded-md sv-shimmer" />
                </div>
                <div className="w-8 h-8 rounded-full sv-shimmer shrink-0" />
              </div>
            </div>
          ))}
          <span className="sr-only">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading...
          </span>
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
                ctaLabel="Explore Exams"
                onExploreExams={() => {
                  goToHub();
                }}
              />
            );
          })()}

          {/* ============================================================== */}
          {/* PAGE 2 — ADMIN-CONTROLLED HUB BUTTONS (LUMINOUS HEADINGS ONLY) */}
          {/* ============================================================== */}
          {view === 'hub' && (
            <div
              key="screen-hub"
              className="min-h-[calc(100dvh-20rem)] flex flex-col justify-center space-y-8 py-4"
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
                  Select any available track below.
                </p>
              </motion.div>

              {siteSettings?.notificationsEnabled !== false && banners.length > 0 && onBannerAction && (
                <div className="max-w-4xl mx-auto w-full">
                  <Suspense fallback={null}>
                    <BroadcastBannerRenderer
                      banners={banners}
                      isSignedIn={Boolean(userId)}
                      hasPass={hasEffectivePass}
                      attemptCount={userAttempts.length}
                      variant="spotlight"
                      onAction={onBannerAction}
                      onNotify={(msg) => onNotify?.(msg)}
                    />
                  </Suspense>
                </div>
              )}

              {visibleHubButtons.length === 0 ? (
                <ComingSoonState label="Exam Tracks" className="max-w-lg mx-auto w-full" />
              ) : (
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
                  const cardImg = getHubCardImage(btn.title);

                  return (
                    <motion.button
                      key={btn.id}
                      type="button"
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.34, delay: idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
                      onClick={() => handleOpenHubButton(btn)}
                      className={
                        cardImg
                          ? 'group relative overflow-hidden rounded-[20px] border border-[var(--sv-border)] dark:border-slate-700/75 bg-[var(--sv-surface)] dark:bg-[#0F172A] shadow-[0_8px_24px_-12px_rgba(24,28,38,0.12)] dark:shadow-[0_14px_34px_-14px_rgba(0,0,0,0.7)] hover:border-[#0F766E]/60 dark:hover:border-sky-400/55 hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-16px_rgba(15,118,110,0.2)] dark:hover:shadow-[0_20px_42px_-16px_rgba(0,0,0,0.86)] transition-all duration-200 flex flex-col text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#FACC15]'
                          : LOCKED_HUB_BUTTON_CLASS
                      }
                    >
                      {cardImg ? (
                        <>
                          <div className="relative aspect-[16/9] w-full overflow-hidden bg-gradient-to-br from-[#E6E2DA] via-[#EEF1EF] to-[#D6DDD9] dark:from-[#101B33] dark:via-[#162340] dark:to-[#0C1427]">
                            <img
                              src={cardImg}
                              alt={btn.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.035]"
                            />
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#181C26]/20 via-transparent to-transparent dark:from-[#070C18]/48 dark:via-transparent dark:to-transparent"
                            />
                          </div>
                          <div className="w-full px-5 py-4.5 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 dark:bg-sky-400/12 text-[#0F766E] dark:text-[#FACC15] flex items-center justify-center shrink-0">
                                <Icon className="w-4.5 h-4.5" />
                              </div>
                              <h3 className={LOCKED_HUB_TITLE_CLASS}>
                                {btn.title}
                              </h3>
                            </div>
                            <span className={LOCKED_HUB_ARROW_CLASS}>
                              <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="relative flex items-center gap-4 min-w-0 flex-1">
                            <div className={LOCKED_HUB_ICON_BOX_CLASS}>
                              <Icon className="w-5 h-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h3 className={LOCKED_HUB_TITLE_CLASS}>
                                {btn.title}
                              </h3>
                            </div>
                          </div>

                          <span className={LOCKED_HUB_ARROW_CLASS}>
                            <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                          </span>
                        </>
                      )}
                    </motion.button>
                  );
                })}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* PAGE 3+ — ACTIVE RECALL MULTI-LEVEL EXPLORER                   */}
          {/* ============================================================== */}
          {view === 'active_recall' && (
            activeRecallEnabled ? (
              <div key={`screen-active-recall-${activeRecallRootId}`}>
                <Suspense
                  fallback={
                    <div className="space-y-5" aria-busy="true" aria-label="Loading Active Recall">
                      <div className="h-9 w-52 rounded-xl sv-shimmer" />
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        <div className="h-36 rounded-2xl sv-shimmer" />
                        <div className="h-36 rounded-2xl sv-shimmer" />
                        <div className="h-36 rounded-2xl sv-shimmer" />
                      </div>
                    </div>
                  }
                >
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
                </Suspense>
              </div>
            ) : (
              <div className="max-w-lg mx-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Active Recall Temporarily Paused
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  This study mode is currently turned off by the site administrator.
                </p>
              </div>
            )
          )}

          {/* ============================================================== */}
          {/* PAGE 3+ — STRICT STEP-BY-STEP FOLDER DRILL-DOWN                */}
          {/* Category -> Exam -> Sub-Exam -> [Stage] -> Section -> Tests    */}
          {/* ============================================================== */}
          {(view === 'exams' || (view === 'branch' && !currentNode)) && (() => {
            const nonEmptyCategories = examHierarchyCategories.filter((c) => c.totalTests > 0);
            const activeCat = catalogTrail.categoryKey
              ? nonEmptyCategories.find((c) => c.key === catalogTrail.categoryKey) || null
              : null;
            const activeExam =
              activeCat && catalogTrail.examKey
                ? activeCat.exams.find((e) => e.key === catalogTrail.examKey) || null
                : null;
            const activeSubExam =
              activeExam && catalogTrail.subExamKey
                ? activeExam.stages.find((s) => s.key === catalogTrail.subExamKey) || null
                : null;
            const namedStages = activeSubExam
              ? activeSubExam.stages.filter((sg) => Boolean(sg.name))
              : [];
            const subExamHasStages = Boolean(
              activeSubExam && activeSubExam.hasNamedStages && namedStages.length > 0
            );
            const activeStage =
              subExamHasStages && catalogTrail.stageKey
                ? activeSubExam!.stages.find((sg) => sg.key === catalogTrail.stageKey) || null
                : null;

            const resolveDynamicDiv = (t: UpscTreeNode): string => {
              const m = extractTestExtendedMeta(t);
              const explicit = m.catalogDivision?.trim();
              if (explicit) return explicit;
              const sec = t.sectionTag?.trim();
              return sec || 'General';
            };

            const buildDivisions = (list: UpscTreeNode[]) => {
              const divMap = new Map<string, { tests: UpscTreeNode[]; minOrder: number }>();
              for (const t of list) {
                const dv = resolveDynamicDiv(t);
                const m = extractTestExtendedMeta(t);
                const ord =
                  typeof m.catalogDisplayOrder === 'number'
                    ? m.catalogDisplayOrder
                    : t.sortOrder ?? 9999;
                const existing = divMap.get(dv);
                if (existing) {
                  existing.tests.push(t);
                  if (ord < existing.minOrder) existing.minOrder = ord;
                } else {
                  divMap.set(dv, { tests: [t], minOrder: ord });
                }
              }
              const entries = Array.from(divMap.entries())
                .filter(([, bucket]) => bucket.tests.length > 0)
                .sort(
                  ([aName, aBucket], [bName, bBucket]) =>
                    aBucket.minOrder - bBucket.minOrder || aName.localeCompare(bName)
                )
                .map(([name, bucket]) => [name, bucket.tests] as const);
              return { divMap, entries };
            };

            const atSectionOrLeaf = Boolean(
              activeSubExam && (!subExamHasStages || activeStage)
            );
            const leafScopeTests = atSectionOrLeaf
              ? activeStage
                ? activeStage.tests
                : activeSubExam!.tests
              : [];
            const { divMap: activeDivMap, entries: activeDivisions } = atSectionOrLeaf
              ? buildDivisions(leafScopeTests)
              : { divMap: new Map<string, { tests: UpscTreeNode[]; minOrder: number }>(), entries: [] };
            const activeDivision = atSectionOrLeaf
              ? catalogTrail.divisionName && activeDivMap.has(catalogTrail.divisionName)
                ? catalogTrail.divisionName
                : activeDivisions[0]?.[0] || null
              : null;
            const activeDivisionTests = activeDivision
              ? activeDivMap.get(activeDivision)?.tests || []
              : [];

            const divisionIconForName = (name: string) => {
              const lower = name.toLowerCase();
              if (lower.includes('full')) return Target;
              if (lower.includes('pyq') || lower.includes('previous') || lower.includes('paper')) {
                return FileText;
              }
              return Layers;
            };

            const rootTitle = activeHubButton?.title || 'Test Series';
            const currentHeading = activeStage
              ? activeStage.name || 'Other'
              : activeSubExam
              ? activeSubExam.name
              : activeExam
              ? activeExam.name
              : activeCat
              ? activeCat.name
              : rootTitle;

            const crumbs: Array<{ label: string; onClick?: () => void }> = [
              { label: 'Explore Exams', onClick: goToHub },
              {
                label: rootTitle,
                onClick: activeCat ? () => setCatalogTrail({}) : undefined,
              },
            ];
            if (activeCat) {
              crumbs.push({
                label: activeCat.name,
                onClick: activeExam
                  ? () => setCatalogTrail({ categoryKey: activeCat.key })
                  : undefined,
              });
            }
            if (activeCat && activeExam) {
              crumbs.push({
                label: activeExam.name,
                onClick: activeSubExam
                  ? () =>
                      setCatalogTrail({
                        categoryKey: activeCat.key,
                        examKey: activeExam.key,
                      })
                  : undefined,
              });
            }
            if (activeCat && activeExam && activeSubExam) {
              crumbs.push({
                label: activeSubExam.name,
                onClick: activeStage
                  ? () =>
                      setCatalogTrail({
                        categoryKey: activeCat.key,
                        examKey: activeExam.key,
                        subExamKey: activeSubExam.key,
                      })
                  : undefined,
              });
            }
            if (activeCat && activeExam && activeSubExam && activeStage) {
              crumbs.push({
                label: activeStage.name || 'Other',
              });
            }

            const screenKey = [
              activeRootBoardId,
              activeCat?.key || 'root',
              activeExam?.key || '',
              activeSubExam?.key || '',
              activeStage?.key || '',
            ].join('::');

            return (
              <div key={`screen-exams-${screenKey}`} className="space-y-6 sm:space-y-8">
                <div className="space-y-2">
                  <nav
                    aria-label="Breadcrumb"
                    className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400"
                  >
                    {crumbs.map((crumb, idx) => {
                      const isLast = idx === crumbs.length - 1;
                      return (
                        <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1.5">
                          {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                          {isLast || !crumb.onClick ? (
                            <span className="text-[#0F172A] dark:text-white font-bold">
                              {crumb.label}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={crumb.onClick}
                              className="hover:text-[#0F172A] dark:hover:text-[#FACC15] transition-colors cursor-pointer"
                            >
                              {crumb.label}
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
                    {currentHeading}
                  </motion.h2>
                </div>

                {loading && topExamNodes.length === 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5" aria-busy="true" aria-label="Loading exams">
                    {[0, 1, 2, 3, 4, 5].map((idx) => (
                      <div key={idx} className="sv-card p-5 space-y-3">
                        <div className="flex items-center gap-3.5">
                          <div className="w-11 h-11 rounded-xl sv-shimmer shrink-0" />
                          <div className="flex-1 space-y-2">
                            <div className="h-4 w-3/4 rounded-md sv-shimmer" />
                            <div className="h-3 w-1/2 rounded-md sv-shimmer" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : nonEmptyCategories.length === 0 ? (
                  <ComingSoonState label={rootTitle} />
                ) : !activeCat ? (
                  /* STEP 1: Categories only (Editorial image cards) */
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                    {nonEmptyCategories.map((cat, idx) => {
                      const catImg = getCategoryCardImage(cat.name);
                      return (
                        <motion.button
                          key={cat.key}
                          type="button"
                          initial={{ opacity: 0, y: 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.28, delay: Math.min(idx * 0.045, 0.25), ease: [0.22, 1, 0.36, 1] }}
                          onClick={() => setCatalogTrail({ categoryKey: cat.key })}
                          className={
                            catImg
                              ? 'group relative overflow-hidden rounded-[20px] border border-[var(--sv-border)] dark:border-slate-700/75 bg-[var(--sv-surface)] dark:bg-[#0F172A] shadow-[0_8px_22px_-12px_rgba(24,28,38,0.12)] dark:shadow-[0_14px_32px_-14px_rgba(0,0,0,0.7)] hover:border-[#0F766E]/60 dark:hover:border-sky-400/55 hover:-translate-y-0.5 transition-all duration-200 flex flex-col text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#FACC15]'
                              : LOCKED_BRANCH_BUTTON_CLASS
                          }
                        >
                          {catImg ? (
                            <>
                              <div className="relative aspect-[16/10] w-full overflow-hidden bg-gradient-to-br from-[#E4DFD5] via-[#EBE8E1] to-[#D4DDD8] dark:from-[#101B33] dark:via-[#162340] dark:to-[#0C1427]">
                                <img
                                  src={catImg}
                                  alt={cat.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.035]"
                                />
                                <div
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#181C26]/22 via-transparent to-transparent dark:from-[#070C18]/48 dark:via-transparent dark:to-transparent"
                                />
                              </div>
                              <div className="w-full px-5 py-4 flex items-center justify-between gap-3">
                                <div className="min-w-0 space-y-0.5">
                                  <h3 className={LOCKED_HUB_TITLE_CLASS}>{cat.name}</h3>
                                  <p className="text-xs text-[var(--sv-ink-muted)] tabular-nums">
                                    {cat.exams.length} {cat.exams.length === 1 ? 'Exam' : 'Exams'}
                                  </p>
                                </div>
                                <span className={LOCKED_HUB_ARROW_CLASS}>
                                  <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                                </span>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="w-full flex items-center justify-between gap-3">
                                <div className={LOCKED_HUB_ICON_BOX_CLASS}>
                                  <FolderOpen className="w-5 h-5" />
                                </div>
                                <span className={LOCKED_HUB_ARROW_CLASS}>
                                  <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                                </span>
                              </div>
                              <div className="min-w-0 w-full space-y-0.5">
                                <h3 className={LOCKED_HUB_TITLE_CLASS}>{cat.name}</h3>
                                <p className="text-xs text-[var(--sv-ink-muted)] tabular-nums">
                                  {cat.exams.length} {cat.exams.length === 1 ? 'Exam' : 'Exams'}
                                </p>
                              </div>
                            </>
                          )}
                        </motion.button>
                      );
                    })}
                  </div>
                ) : !activeExam ? (
                  /* STEP 2: Exams only */
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                    {activeCat.exams.map((ex, idx) => (
                      <motion.button
                        key={ex.key}
                        type="button"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.28, delay: Math.min(idx * 0.045, 0.25), ease: [0.22, 1, 0.36, 1] }}
                        onClick={() =>
                          setCatalogTrail({
                            categoryKey: activeCat.key,
                            examKey: ex.key,
                          })
                        }
                        className={LOCKED_BRANCH_BUTTON_CLASS}
                      >
                        <div className="w-full flex items-center justify-between gap-3">
                          <div className={LOCKED_HUB_ICON_BOX_CLASS}>
                            <Landmark className="w-5 h-5" />
                          </div>
                          <span className={LOCKED_HUB_ARROW_CLASS}>
                            <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                          </span>
                        </div>
                        <div className="min-w-0 w-full space-y-0.5">
                          <h3 className={LOCKED_HUB_TITLE_CLASS}>{ex.name}</h3>
                          <p className="text-xs text-[var(--sv-ink-muted)] tabular-nums">
                            {ex.stages.length} {ex.stages.length === 1 ? 'Sub-Exam' : 'Sub-Exams'}
                          </p>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                ) : !activeSubExam ? (
                  /* STEP 3: Sub-Exams only */
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                    {activeExam.stages.map((st, idx) => {
                      const stageCount = st.stages.filter((sg) => Boolean(sg.name)).length;
                      const sectionCount = st.hasNamedStages
                        ? stageCount
                        : buildDivisions(st.tests).entries.length;
                      return (
                        <motion.button
                          key={st.key}
                          type="button"
                          initial={{ opacity: 0, y: 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.28, delay: Math.min(idx * 0.045, 0.25), ease: [0.22, 1, 0.36, 1] }}
                          onClick={() =>
                            setCatalogTrail({
                              categoryKey: activeCat.key,
                              examKey: activeExam.key,
                              subExamKey: st.key,
                            })
                          }
                          className={LOCKED_BRANCH_BUTTON_CLASS}
                        >
                          <div className="w-full flex items-center justify-between gap-3">
                            <div className={LOCKED_HUB_ICON_BOX_CLASS}>
                              <GitBranch className="w-5 h-5" />
                            </div>
                            <span className={LOCKED_HUB_ARROW_CLASS}>
                              <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                            </span>
                          </div>
                          <div className="min-w-0 w-full space-y-0.5">
                            <h3 className={LOCKED_HUB_TITLE_CLASS}>{st.name}</h3>
                            <p className="text-xs text-[var(--sv-ink-muted)] tabular-nums">
                              {sectionCount}{' '}
                              {st.hasNamedStages
                                ? sectionCount === 1
                                  ? 'Stage'
                                  : 'Stages'
                                : sectionCount === 1
                                ? 'Section'
                                : 'Sections'}
                            </p>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                ) : subExamHasStages && !activeStage ? (
                  /* STEP 4a: Stages (Prelims / Mains) only */
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                    {activeSubExam.stages.map((sg, idx) => {
                      const stageLabel = sg.name || 'Other';
                      const divCount = buildDivisions(sg.tests).entries.length;
                      return (
                        <motion.button
                          key={sg.key}
                          type="button"
                          initial={{ opacity: 0, y: 14 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.28, delay: Math.min(idx * 0.045, 0.25), ease: [0.22, 1, 0.36, 1] }}
                          onClick={() =>
                            setCatalogTrail({
                              categoryKey: activeCat.key,
                              examKey: activeExam.key,
                              subExamKey: activeSubExam.key,
                              stageKey: sg.key,
                            })
                          }
                          className={LOCKED_BRANCH_BUTTON_CLASS}
                        >
                          <div className="w-full flex items-center justify-between gap-3">
                            <div className={LOCKED_HUB_ICON_BOX_CLASS}>
                              <Layers className="w-5 h-5" />
                            </div>
                            <span className={LOCKED_HUB_ARROW_CLASS}>
                              <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                            </span>
                          </div>
                          <div className="min-w-0 w-full space-y-0.5">
                            <h3 className={LOCKED_HUB_TITLE_CLASS}>{stageLabel}</h3>
                            <p className="text-xs text-[var(--sv-ink-muted)] tabular-nums">
                              {divCount} {divCount === 1 ? 'Section' : 'Sections'}
                            </p>
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                ) : (
                  /* FINAL STEP: Top Division Tabs (PYQ, Full Length, Sectional, ...) + All Tests inside active tab */
                  <div className="space-y-4 sm:space-y-5">
                    {activeDivisions.length > 0 && (
                      <div className="border-b border-slate-200 dark:border-slate-800 -mx-1 px-1 overflow-x-auto scrollbar-thin">
                        <div
                          role="tablist"
                          aria-label={`${activeStage?.name || activeSubExam.name} divisions`}
                          className="flex items-center gap-1 sm:gap-2 min-w-max"
                        >
                          {activeDivisions.map(([divName, list]) => {
                            const DivIcon = divisionIconForName(divName);
                            const isActive = divName === activeDivision;
                            return (
                              <button
                                key={divName}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                onClick={() =>
                                  setCatalogTrail({
                                    categoryKey: activeCat.key,
                                    examKey: activeExam.key,
                                    subExamKey: activeSubExam.key,
                                    ...(activeStage ? { stageKey: activeStage.key } : {}),
                                    divisionName: divName,
                                  })
                                }
                                className={`${LOCKED_SECTION_TAB_BASE_CLASS} ${
                                  isActive
                                    ? LOCKED_SECTION_TAB_ACTIVE_CLASS
                                    : LOCKED_SECTION_TAB_INACTIVE_CLASS
                                }`}
                              >
                                <DivIcon className="w-4 h-4 shrink-0" />
                                <span>{divName}</span>
                                <span
                                  className={`font-mono text-xs tabular-nums ${
                                    isActive
                                      ? 'text-amber-700 dark:text-[#FACC15]'
                                      : 'text-slate-400 dark:text-slate-500'
                                  }`}
                                >
                                  {list.length}
                                </span>
                                {isActive && (
                                  <span className={LOCKED_SECTION_TAB_INDICATOR_CLASS} />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div key={activeDivision || 'all'}>
                      {renderTestRows(
                        activeDivisionTests,
                        activeDivision || activeStage?.name || activeSubExam.name
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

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

              {/* 1. Nested Sub-Exams (Uniform Locked Branch Cards matching Page 3) */}
              {directSubExams.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
                  {directSubExams.map((sub, idx) => {
                    const branchUnlocked = hasPassOrItemForBranch(sub);
                    const subTests = countDescendantTests(sub.id);
                    const subTracks = countDirectTracks(sub.id);
                    return (
                      <motion.button
                        key={sub.id}
                        type="button"
                        initial={{ opacity: 0, y: 14 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3, delay: Math.min(idx * 0.045, 0.25), ease: [0.22, 1, 0.36, 1] }}
                        onClick={() => enterNode(sub.id)}
                        className={LOCKED_BRANCH_BUTTON_CLASS}
                      >
                        <div className="w-full flex items-center justify-between gap-3">
                          <div className={LOCKED_HUB_ICON_BOX_CLASS}>
                            <GitBranch className="w-5 h-5" />
                          </div>
                          <span className={LOCKED_HUB_ARROW_CLASS}>
                            <ArrowRight className="w-4 h-4 transition-transform duration-150 group-hover:translate-x-0.5" />
                          </span>
                        </div>
                        <div className="min-w-0 w-full space-y-0.5">
                          <h3 className={LOCKED_HUB_TITLE_CLASS}>
                            {sub.title}
                          </h3>
                          <p className="text-xs text-[var(--sv-ink-muted)] tabular-nums flex items-center gap-1.5 flex-wrap">
                            {subTracks > 0 && (
                              <span>{subTracks} {subTracks === 1 ? 'Section' : 'Sections'}</span>
                            )}
                            {subTracks > 0 && subTests > 0 && (
                              <span aria-hidden="true">·</span>
                            )}
                            {subTests > 0 && (
                              <span>{subTests} {subTests === 1 ? 'Test' : 'Tests'}</span>
                            )}
                            {branchUnlocked && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="w-3 h-3" />
                                Unlocked
                              </span>
                            )}
                          </p>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {/* 2. Horizontal Section Tabs (PYQ / Full Length / Sectional) + Clean Test List */}
              {directSubExams.length === 0 && directCategories.length > 0 && (() => {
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
                              className={`${LOCKED_SECTION_TAB_BASE_CLASS} ${
                                isActive
                                  ? LOCKED_SECTION_TAB_ACTIVE_CLASS
                                  : LOCKED_SECTION_TAB_INACTIVE_CLASS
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
                                <span className={LOCKED_SECTION_TAB_INDICATOR_CLASS} />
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
                            className={`${LOCKED_SECTION_TAB_BASE_CLASS} ${
                              resolvedCategoryId === '__all__'
                                ? LOCKED_SECTION_TAB_ACTIVE_CLASS
                                : LOCKED_SECTION_TAB_INACTIVE_CLASS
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
                              <span className={LOCKED_SECTION_TAB_INDICATOR_CLASS} />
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

              {/* 3. Direct Tests attached to current level (only at leaf level with no subfolders) */}
              {directSubExams.length === 0 && (currentNode.nodeType === 'category' || (directCategories.length === 0 && directTests.length > 0)) && (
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
                  <ComingSoonState label={currentNode.title} />
                )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
