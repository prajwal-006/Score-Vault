import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUp,
  Award,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Crown,
  FileText,
  Flame,
  GraduationCap,
  Info,
  Landmark,
  LayoutGrid,
  Lock,
  MapPin,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  ScrollText,
  Search,
  Shield,
  Sparkles,
  Star,
  Target,
  Train,
  Trophy,
  Unlock,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  getChildExams,
  getDescendantExamIds,
  getExamAncestors,
  getRootExams,
  sortExams,
} from '../lib/examTree';
import {
  computeGamificationProfile,
  estimateTestRewardXp,
} from '../lib/gamification';
import {
  hasTestAccess,
  normalizeCategoryTag,
  type TestAccessDescriptor,
} from '../lib/accessControl';
import {
  getDifficultyBadgeClasses,
  resolveTestDisplayState,
} from '../lib/testDisplayState';
import { AnimatedPadlock, UnlockSheenOverlay } from './MotionPrimitives';
import { CircuitButton } from './CircuitPrimitives';
import {
  EXAM_CATEGORY_LABELS,
  hasPassAccessForCategory,
  resolveExamCategory,
  type ActiveUserPass,
  type Exam,
  type ExamCategory,
  type MockTest,
  type PassPurchase,
  type SiteSettings,
  type Subject,
  type TestAttempt,
  type TestType,
  type UserProfile,
} from '../types/platform';

interface ExamQuestTreeProps {
  exams: Exam[];
  subjects: Subject[];
  tests: MockTest[];
  siteSettings: SiteSettings;
  userAttempts: TestAttempt[];
  userPasses: PassPurchase[];
  activeUserPasses?: ActiveUserPass[];
  unlockedItemIds?: Set<string>;
  justUnlockedAt?: number;
  attemptCountsByTest: Record<string, number>;
  profile: UserProfile | null;
  isAdmin: boolean;
  seeding?: boolean;
  initialExamId?: string;
  onSelectExamRoute?: (examId: string) => void;
  onStartTest: (test: MockTest) => void;
  onStartBlitz?: (test: MockTest) => void;
  onUnlockPass?: (testTitle: string, category?: ExamCategory) => void;
  onUnlockTest?: (descriptor: TestAccessDescriptor) => void;
  onSeedQuestTree?: () => void;
}

type ViewMode = 'tree' | 'grid';
type TestTypeFilter = 'all' | TestType;
type StageToggle = 'all' | 'prelims' | 'mains';

const TEST_TYPE_TABS: { id: TestTypeFilter; label: string; shortLabel: string }[] = [
  { id: 'all', label: 'All Tests', shortLabel: 'All' },
  { id: 'full', label: 'Full-Length Mocks', shortLabel: 'Full Mocks' },
  { id: 'sectional', label: 'Sectional Tests', shortLabel: 'Sectional' },
  { id: 'subject', label: 'Topic-Wise Tests', shortLabel: 'Topic-Wise' },
  { id: 'pyp', label: 'Previous Year Papers (PYQs)', shortLabel: 'PYQs' },
  { id: 'gamified_sprint', label: 'Speed Blitz Quizzes', shortLabel: 'Speed Blitz' },
];

/** Radial SVG Mastery Progress Ring with smooth spring draw */
function MasteryRing({
  pct,
  size = 44,
  stroke = 3.5,
  active = false,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  active?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={active ? 'rgba(250,204,21,0.28)' : '#E2E8F0'}
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={active ? '#FACC15' : clamped === 100 ? '#10B981' : 'currentColor'}
          strokeWidth={stroke}
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          strokeLinecap="round"
          className={!active && clamped !== 100 ? 'text-[#0F172A] dark:text-slate-200' : undefined}
        />
      </svg>
      <span
        className={`absolute font-mono text-[10px] font-bold tabular-nums ${
          active ? 'text-[#FACC15]' : 'text-[#0F172A] dark:text-slate-100'
        }`}
      >
        {clamped}%
      </span>
    </div>
  );
}

/** Curved SVG Tree Connectors with glowing gold beam & pulsing orb */
function TreeBranchConnectors({
  count,
  activeIndex,
}: {
  count: number;
  activeIndex: number;
}) {
  if (count <= 0) return null;
  const safeCount = Math.min(count, 6);
  const width = 1000;
  const height = 46;
  const startX = width / 2;

  return (
    <div
      className="hidden md:block w-full h-11 overflow-visible pointer-events-none select-none"
      aria-hidden="true"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-full overflow-visible"
      >
        <defs>
          <linearGradient id="svCatalogGoldBeam" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FACC15" />
            <stop offset="55%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#CA8A04" />
          </linearGradient>
        </defs>
        {Array.from({ length: safeCount }).map((_, i) => {
          const endX = ((i + 0.5) / safeCount) * width;
          const isActive = i === activeIndex;
          const d = `M ${startX} 0 C ${startX} 22, ${endX} 20, ${endX} ${height}`;
          return (
            <g key={i}>
              {isActive && (
                <motion.path
                  d={d}
                  fill="none"
                  stroke="#FACC15"
                  strokeOpacity={0.28}
                  strokeWidth={7}
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.4 }}
                />
              )}
              <motion.path
                d={d}
                fill="none"
                stroke={isActive ? 'url(#svCatalogGoldBeam)' : '#CBD5E1'}
                strokeWidth={isActive ? 3 : 1.5}
                strokeDasharray={isActive ? undefined : '4 4'}
                initial={{ pathLength: 0, opacity: 0.25 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.35, delay: i * 0.025 }}
              />
              {isActive && (
                <motion.circle
                  r="4.5"
                  fill="#FACC15"
                  stroke="#0F172A"
                  strokeWidth="1.5"
                  initial={{ cx: startX, cy: 2, opacity: 0.9 }}
                  animate={{
                    cx: [startX, (startX + endX) / 2, endX],
                    cy: [2, height * 0.5, height - 2],
                    opacity: [0.35, 1, 0.35],
                  }}
                  transition={{ duration: 1.7, repeat: Infinity, ease: 'easeInOut' }}
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Multi-color celebratory confetti burst when opening a new branch */
function GoldenBurst({ triggerKey }: { triggerKey: string }) {
  const sparks = [
    { x: -42, y: -20, color: 'bg-[#FACC15]', size: 'w-2 h-2', rot: 45 },
    { x: -24, y: -38, color: 'bg-emerald-400', size: 'w-2 h-1.5', rot: -30 },
    { x: 0, y: -44, color: 'bg-amber-300', size: 'w-2 h-2', rot: 70 },
    { x: 24, y: -38, color: 'bg-[#FACC15]', size: 'w-2 h-2', rot: -60 },
    { x: 42, y: -20, color: 'bg-emerald-400', size: 'w-2 h-1.5', rot: 90 },
    { x: -34, y: 16, color: 'bg-amber-400', size: 'w-1.5 h-1.5', rot: -45 },
    { x: 34, y: 16, color: 'bg-[#FACC15]', size: 'w-2 h-2', rot: 40 },
  ];
  return (
    <div
      key={triggerKey}
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible z-20"
      aria-hidden="true"
    >
      {sparks.map((s, idx) => (
        <motion.span
          key={idx}
          initial={{ x: 0, y: 0, scale: 0.3, opacity: 1, rotate: 0 }}
          animate={{ x: s.x, y: s.y, scale: 0, opacity: 0, rotate: s.rot * 2 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1], delay: idx * 0.015 }}
          className={`absolute ${s.size} rounded-sm ${s.color} shadow-[0_0_8px_#FACC15]`}
        />
      ))}
    </div>
  );
}

function CategoryEmblem({
  category,
  className,
}: {
  category: ExamCategory;
  className?: string;
}) {
  switch (category) {
    case 'banking':
      return <Landmark className={className} />;
    case 'upsc_psc':
      return <Crown className={className} />;
    case 'ssc':
    case 'capf_ac':
    case 'defence':
      return <Shield className={className} />;
    case 'state_psc':
      return <MapPin className={className} />;
    case 'railways_insurance':
      return <Train className={className} />;
    default:
      return <Compass className={className} />;
  }
}

function getQuestMeta(testType: TestType): {
  label: string;
  badge: string;
  Icon: typeof Zap;
  isBoss?: boolean;
} {
  switch (testType) {
    case 'gamified_sprint':
      return { label: 'Speed Blitz Quiz', badge: 'Speed Blitz', Icon: Zap };
    case 'subject':
      return { label: 'Topic-Wise Test', badge: 'Topic-Wise', Icon: Target };
    case 'sectional':
      return { label: 'Sectional Test', badge: 'Sectional', Icon: Compass };
    case 'pyp':
      return { label: 'Previous Year Paper', badge: 'PYQ', Icon: ScrollText };
    case 'full':
    default:
      return { label: 'Full-Length Mock', badge: 'Boss Mock', Icon: Crown, isBoss: true };
  }
}

function computeStarRating(bestAccuracyPct: number | undefined): number {
  if (bestAccuracyPct === undefined) return 0;
  if (bestAccuracyPct >= 85) return 3;
  if (bestAccuracyPct >= 60) return 2;
  return 1;
}

function detectTestStage(test: MockTest): 'prelims' | 'mains' | 'other' {
  const hay = `${test.title} ${test.sectionLabel} ${test.description}`.toLowerCase();
  if (hay.includes('mains') || hay.includes('tier ii') || hay.includes('tier-ii') || hay.includes('tier 2') || hay.includes('phase ii') || hay.includes('cbt 2')) {
    return 'mains';
  }
  if (hay.includes('prelims') || hay.includes('tier i') || hay.includes('tier-i') || hay.includes('tier 1') || hay.includes('phase i') || hay.includes('cbt 1')) {
    return 'prelims';
  }
  return 'other';
}

export function ExamQuestTree({
  exams,
  subjects,
  tests,
  siteSettings,
  userAttempts,
  userPasses,
  activeUserPasses = [],
  unlockedItemIds,
  justUnlockedAt = 0,
  attemptCountsByTest,
  profile,
  isAdmin,
  seeding = false,
  initialExamId,
  onStartTest,
  onStartBlitz,
  onUnlockPass,
  onUnlockTest,
  onSeedQuestTree,
}: ExamQuestTreeProps) {
  const [rattlingTestId, setRattlingTestId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('tree');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  const [treeSearch, setTreeSearch] = useState('');
  const [expandedSidebarIds, setExpandedSidebarIds] = useState<Record<string, boolean>>({});
  const [selectedPathIds, setSelectedPathIds] = useState<string[]>([]);
  const [selectedTypeTab, setSelectedTypeTab] = useState<TestTypeFilter>('all');
  const [selectedStageToggle, setSelectedStageToggle] = useState<StageToggle>('all');
  const [selectedSubjectKey, setSelectedSubjectKey] = useState<string>('all');
  const [openInfoTestId, setOpenInfoTestId] = useState<string | null>(null);
  const [burstKey, setBurstKey] = useState<string>('init');
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    const scroller = document.getElementById('sv-main-scroll');
    if (scroller) {
      const onScroll = () => setShowBackToTop(scroller.scrollTop > 360);
      scroller.addEventListener('scroll', onScroll, { passive: true });
      return () => scroller.removeEventListener('scroll', onScroll);
    }
    const onScroll = () => setShowBackToTop(window.scrollY > 360);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const activeExams = useMemo(() => sortExams(exams.filter((e) => e.isActive)), [exams]);
  const publishedTests = useMemo(() => tests.filter((t) => t.isPublished), [tests]);
  const examById = useMemo(() => new Map(activeExams.map((e) => [e.id, e])), [activeExams]);

  const gameProfile = useMemo(
    () => computeGamificationProfile(userAttempts, siteSettings),
    [userAttempts, siteSettings]
  );

  const bestAccuracyByTest = useMemo(() => {
    const map = new Map<string, number>();
    for (const att of userAttempts) {
      const prev = map.get(att.testId);
      if (prev === undefined || att.accuracyPct > prev) {
        map.set(att.testId, att.accuracyPct);
      }
    }
    return map;
  }, [userAttempts]);

  const totalStarsStats = useMemo(() => {
    let earned = 0;
    for (const t of publishedTests) {
      earned += computeStarRating(bestAccuracyByTest.get(t.id));
    }
    return { earned, possible: publishedTests.length * 3 };
  }, [publishedTests, bestAccuracyByTest]);

  // Tier 1 Main Categories ordered cleanly: Banking & Insurance, UPSC, SSC, Railways, State PSCs
  const rootCategories = useMemo(() => {
    const roots = getRootExams(activeExams);
    const priority: Record<ExamCategory, number> = {
      banking: 1,
      upsc_psc: 2,
      ssc: 3,
      railways_insurance: 4,
      state_psc: 5,
      capf_ac: 6,
      defence: 7,
      other: 8,
    };
    return [...roots].sort((a, b) => {
      const pa = priority[resolveExamCategory(a, activeExams)] ?? 9;
      const pb = priority[resolveExamCategory(b, activeExams)] ?? 9;
      if (pa !== pb) return pa - pb;
      return a.sortOrder - b.sortOrder;
    });
  }, [activeExams]);

  // Sync initialExamId when entering a specific /exam/:id route
  useEffect(() => {
    if (!initialExamId || !examById.has(initialExamId)) return;
    const trail = getExamAncestors(activeExams, initialExamId).map((e) => e.id);
    if (trail.length > 0) {
      setSelectedPathIds(trail);
      setSelectedTypeTab('all');
      setSelectedStageToggle('all');
      setSelectedSubjectKey('all');
      setExpandedSidebarIds((prev) => {
        const next = { ...prev };
        trail.forEach((id) => {
          next[id] = true;
        });
        return next;
      });
    }
  }, [initialExamId, activeExams, examById]);

  // Precompute stats per exam node (total tests, cleared tests, mastery %, aspirants)
  const statsByExamId = useMemo(() => {
    const map = new Map<
      string,
      { totalTests: number; clearedTests: number; masteryPct: number; aspirants: number; childCount: number }
    >();
    for (const ex of activeExams) {
      const subtree = getDescendantExamIds(activeExams, ex.id);
      let totalTests = 0;
      let clearedTests = 0;
      let aspirants = 0;
      for (const t of publishedTests) {
        if (subtree.has(t.examId)) {
          totalTests += 1;
          if (bestAccuracyByTest.has(t.id)) clearedTests += 1;
          aspirants += attemptCountsByTest[t.id] ?? 0;
        }
      }
      const masteryPct = totalTests > 0 ? Math.round((clearedTests / totalTests) * 100) : 0;
      const childCount = getChildExams(activeExams, ex.id).length;
      map.set(ex.id, { totalTests, clearedTests, masteryPct, aspirants, childCount });
    }
    return map;
  }, [activeExams, publishedTests, bestAccuracyByTest, attemptCountsByTest]);

  const validPath = useMemo(
    () => selectedPathIds.map((id) => examById.get(id)).filter((e): e is Exam => Boolean(e)),
    [selectedPathIds, examById]
  );

  // Build visible nested Tiers (Tier 1 -> Tier 2 -> Tier 3)
  const treeLevels = useMemo(() => {
    const levels: {
      tierNumber: number;
      tierLabel: string;
      parentNode: Exam | null;
      nodes: Exam[];
      selectedId: string | null;
    }[] = [
      {
        tierNumber: 1,
        tierLabel: 'Main Exam Categories',
        parentNode: null,
        nodes: rootCategories,
        selectedId: validPath[0]?.id ?? null,
      },
    ];

    for (let depth = 0; depth < validPath.length; depth += 1) {
      const node = validPath[depth];
      const children = getChildExams(activeExams, node.id);
      if (children.length === 0) break;
      const tierLabel =
        depth === 0
          ? `${node.name} — Organizations & Exam Groups`
          : depth === 1
          ? `${node.name} — Posts & Stages`
          : `${node.name} — Sub-Stages`;
      levels.push({
        tierNumber: depth + 2,
        tierLabel,
        parentNode: node,
        nodes: children,
        selectedId: validPath[depth + 1]?.id ?? null,
      });
    }
    return levels;
  }, [rootCategories, validPath, activeExams]);

  const deepestSelectedExam = validPath[validPath.length - 1] ?? null;
  const deepestHasChildren = deepestSelectedExam
    ? getChildExams(activeExams, deepestSelectedExam.id).length > 0
    : false;
  const activeLeafExam = deepestSelectedExam && !deepestHasChildren ? deepestSelectedExam : null;

  // All published tests for the active post/stage (or even when a parent org has direct tests)
  const leafTests = useMemo(() => {
    if (!activeLeafExam) return [];
    const direct = publishedTests.filter((t) => t.examId === activeLeafExam.id);
    if (direct.length > 0) return direct;
    const subtree = getDescendantExamIds(activeExams, activeLeafExam.id);
    return publishedTests.filter((t) => subtree.has(t.examId));
  }, [activeLeafExam, publishedTests, activeExams]);

  // Show Prelims / Mains Toggle for PO / Clerk / multi-stage posts (SBI PO, IBPS PO, SBI Clerk, IBPS Clerk, SSC CGL, etc.)
  const supportsPrelimsMainsToggle = useMemo(() => {
    if (!activeLeafExam) return false;
    const n = activeLeafExam.name.toLowerCase();
    const hasStageKeywordsInName =
      n.includes('po') ||
      n.includes('clerk') ||
      n.includes('officer') ||
      n.includes('assistant') ||
      n.includes('cgl') ||
      n.includes('chsl') ||
      n.includes('ntpc');
    const hasPrelimsOrMainsTests = leafTests.some((t) => detectTestStage(t) !== 'other');
    return hasStageKeywordsInName || hasPrelimsOrMainsTests;
  }, [activeLeafExam, leafTests]);

  const stageCounts = useMemo(() => {
    let prelims = 0;
    let mains = 0;
    for (const t of leafTests) {
      const st = detectTestStage(t);
      if (st === 'prelims') prelims += 1;
      else if (st === 'mains') mains += 1;
    }
    return { prelims, mains };
  }, [leafTests]);

  // Stage-filtered pool before applying test-type tab
  const stageFilteredTests = useMemo(() => {
    if (!supportsPrelimsMainsToggle || selectedStageToggle === 'all') return leafTests;
    return leafTests.filter((t) => {
      const st = detectTestStage(t);
      if (selectedStageToggle === 'prelims') return st === 'prelims' || st === 'other';
      return st === 'mains';
    });
  }, [leafTests, supportsPrelimsMainsToggle, selectedStageToggle]);

  // Count badges per Tier 4 horizontal test type tab
  const typeCounts = useMemo(() => {
    const counts: Record<TestTypeFilter, number> = {
      all: stageFilteredTests.length,
      full: 0,
      sectional: 0,
      subject: 0,
      pyp: 0,
      gamified_sprint: 0,
    };
    for (const t of stageFilteredTests) {
      counts[t.testType] = (counts[t.testType] ?? 0) + 1;
    }
    return counts;
  }, [stageFilteredTests]);

  // Optional subject sub-filter chips for the selected leaf exam
  const subjectChips = useMemo(() => {
    if (!activeLeafExam) return [];
    const examSubs = subjects.filter((s) => s.examId === activeLeafExam.id);
    if (examSubs.length === 0) return [];
    return examSubs.map((sub) => ({
      id: sub.id,
      name: sub.name,
      count: stageFilteredTests.filter(
        (t) =>
          t.subjectId === sub.id ||
          t.sectionLabel.toLowerCase().includes(sub.name.toLowerCase())
      ).length,
    }));
  }, [activeLeafExam, subjects, stageFilteredTests]);

  // Final filtered Tier 4 tests
  const filteredTests = useMemo(() => {
    let pool = stageFilteredTests;
    if (selectedTypeTab !== 'all') {
      pool = pool.filter((t) => t.testType === selectedTypeTab);
    }
    if (selectedSubjectKey !== 'all') {
      const subObj = subjects.find((s) => s.id === selectedSubjectKey);
      pool = pool.filter(
        (t) =>
          t.subjectId === selectedSubjectKey ||
          (subObj && t.sectionLabel.toLowerCase().includes(subObj.name.toLowerCase()))
      );
    }
    const orderRank: Record<TestType, number> = {
      full: 1,
      sectional: 2,
      subject: 3,
      pyp: 4,
      gamified_sprint: 5,
    };
    return [...pool].sort((a, b) => {
      if (a.isFreeSample !== b.isFreeSample) return a.isFreeSample ? -1 : 1;
      const ra = orderRank[a.testType] ?? 9;
      const rb = orderRank[b.testType] ?? 9;
      if (ra !== rb) return ra - rb;
      return a.title.localeCompare(b.title);
    });
  }, [stageFilteredTests, selectedTypeTab, selectedSubjectKey, subjects]);

  // Sidebar search results (instant jump across any exam node)
  const sidebarSearchMatches = useMemo(() => {
    const q = treeSearch.trim().toLowerCase();
    if (!q) return [];
    return activeExams
      .filter(
        (e) =>
          e.name.toLowerCase().includes(q) ||
          e.shortCode.toLowerCase().includes(q) ||
          e.description.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [activeExams, treeSearch]);

  const handleJumpToExamNode = (nodeId: string) => {
    const trail = getExamAncestors(activeExams, nodeId).map((e) => e.id);
    if (trail.length === 0) return;
    setSelectedPathIds(trail);
    setSelectedTypeTab('all');
    setSelectedStageToggle('all');
    setSelectedSubjectKey('all');
    setOpenInfoTestId(null);
    setBurstKey(`${nodeId}-${Date.now()}`);
    setExpandedSidebarIds((prev) => {
      const next = { ...prev };
      trail.forEach((id) => {
        next[id] = true;
      });
      return next;
    });
    setMobileTreeOpen(false);
  };

  const handleSelectNodeAtDepth = (depthIndex: number, node: Exam) => {
    setSelectedPathIds((prev) => {
      const next = prev.slice(0, depthIndex);
      next.push(node.id);
      return next;
    });
    setSelectedTypeTab('all');
    setSelectedStageToggle('all');
    setSelectedSubjectKey('all');
    setOpenInfoTestId(null);
    setBurstKey(`${node.id}-${Date.now()}`);
    setExpandedSidebarIds((prev) => ({ ...prev, [node.id]: true }));
  };

  const handleJumpBreadcrumb = (depthIndex: number) => {
    if (depthIndex < 0) {
      setSelectedPathIds([]);
      setSelectedTypeTab('all');
      setSelectedStageToggle('all');
      setSelectedSubjectKey('all');
      setOpenInfoTestId(null);
      return;
    }
    setSelectedPathIds((prev) => prev.slice(0, depthIndex + 1));
    setSelectedTypeTab('all');
    setSelectedStageToggle('all');
    setSelectedSubjectKey('all');
    setOpenInfoTestId(null);
  };

  const toggleSidebarExpand = (nodeId: string) => {
    setExpandedSidebarIds((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const leafCategory = activeLeafExam
    ? resolveExamCategory(activeLeafExam, activeExams)
    : 'banking';
  const hasLeafPass = isAdmin || hasPassAccessForCategory(profile, userPasses, leafCategory);

  const renderSidebarTree = (nodes: Exam[], depth = 0) => {
    return (
      <ul className={depth === 0 ? 'space-y-1' : 'ml-3 pl-2.5 border-l border-slate-200 dark:border-slate-700 mt-1 space-y-0.5'}>
        {nodes.map((node) => {
          const children = getChildExams(activeExams, node.id);
          const isInPath = selectedPathIds.includes(node.id);
          const isDeepest = selectedPathIds[selectedPathIds.length - 1] === node.id;
          const isExpanded = Boolean(expandedSidebarIds[node.id] || isInPath);
          const stats = statsByExamId.get(node.id);
          const nodeCat = resolveExamCategory(node, activeExams);

          return (
            <li key={node.id}>
              <div
                className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs transition-colors ${
                  isDeepest
                    ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] font-extrabold shadow-2xs'
                    : isInPath
                    ? 'bg-[#FEF9C3] dark:bg-amber-950/50 text-[#0F172A] dark:text-amber-200 font-bold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium'
                }`}
              >
                {children.length > 0 ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSidebarExpand(node.id);
                    }}
                    aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
                    className={`p-0.5 rounded cursor-pointer ${
                      isDeepest
                        ? 'text-[#FACC15] dark:text-[#0F172A]'
                        : 'text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                ) : (
                  <span className="w-4 h-4 inline-flex items-center justify-center shrink-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isDeepest ? 'bg-[#FACC15]' : 'bg-slate-300'
                      }`}
                    />
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => handleJumpToExamNode(node.id)}
                  className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    {depth === 0 && (
                      <CategoryEmblem
                        category={nodeCat}
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isDeepest ? 'text-[#FACC15] dark:text-[#0F172A]' : 'text-[#CA8A04] dark:text-amber-400'
                        }`}
                      />
                    )}
                    <span className="truncate">{node.name}</span>
                  </span>
                  {stats && stats.totalTests > 0 && (
                    <span
                      className={`font-mono text-[10px] tabular-nums px-1.5 py-0.2 rounded shrink-0 ${
                        isDeepest
                          ? 'bg-white/15 dark:bg-[#0F172A]/15 text-[#FACC15] dark:text-[#0F172A]'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-white dark:group-hover:bg-slate-700'
                      }`}
                    >
                      {stats.totalTests}
                    </span>
                  )}
                </button>
              </div>
              {children.length > 0 && isExpanded && renderSidebarTree(children, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 py-5 sm:py-7">
      <div className="flex items-start gap-5">
        {/* LEFT-HAND COLLAPSIBLE EXAM TREE SIDEBAR (DESKTOP) */}
        <AnimatePresence initial={false}>
          {sidebarOpen && (
            <motion.aside
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 272, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              aria-label="Exam Catalog Tree Sidebar"
              className="hidden lg:flex lg:flex-col shrink-0 sticky top-20 max-h-[calc(100dvh-6rem)] bg-white dark:bg-slate-900 border border-[#FDE68A] dark:border-slate-700 rounded-2xl overflow-hidden shadow-xs"
            >
              <div className="px-4 py-3.5 bg-[#0F172A] dark:bg-slate-950 text-white flex items-center justify-between gap-2 border-b border-transparent dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
                    <Network className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold truncate">Exam Tree Navigator</p>
                    <p className="text-[10px] text-slate-400 truncate">1-click jump across 4 tiers</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Collapse exam tree sidebar"
                  className="p-1 text-slate-400 hover:text-[#FACC15] rounded-lg cursor-pointer"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 border-b border-slate-100 dark:border-slate-800">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={treeSearch}
                    onChange={(e) => setTreeSearch(e.target.value)}
                    placeholder="Search available exams..."
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-[#FFFDF7] dark:bg-slate-800 text-[#0F172A] dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                  />
                  {treeSearch && (
                    <button
                      type="button"
                      onClick={() => setTreeSearch('')}
                      aria-label="Clear exam search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {treeSearch.trim() ? (
                  sidebarSearchMatches.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                      No exams match &ldquo;{treeSearch}&rdquo;
                    </p>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-[10px] font-mono uppercase text-slate-400 px-2">
                        Quick Jump ({sidebarSearchMatches.length})
                      </p>
                      {sidebarSearchMatches.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            handleJumpToExamNode(m.id);
                            setTreeSearch('');
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-[#FEF9C3] dark:hover:bg-slate-800 text-xs font-bold text-[#0F172A] dark:text-slate-100 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate">{m.name}</span>
                          <span className="font-mono text-[10px] text-[#CA8A04] dark:text-amber-400 shrink-0">
                            {m.shortCode}
                          </span>
                        </button>
                      ))}
                    </div>
                  )
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleJumpBreadcrumb(-1)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                        validPath.length === 0
                          ? 'bg-[#FACC15] text-[#0F172A]'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Trophy className="w-3.5 h-3.5" />
                        All Exam Categories
                      </span>
                      <span className="font-mono text-[10px]">{publishedTests.length}</span>
                    </button>
                    {renderSidebarTree(rootCategories, 0)}
                  </>
                )}
              </div>
            </motion.aside>
          )}
        </AnimatePresence>

        {/* MOBILE EXAM TREE DRAWER */}
        <AnimatePresence>
          {mobileTreeOpen && (
            <div className="fixed inset-0 z-50 lg:hidden flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMobileTreeOpen(false)}
                className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
              />
              <motion.div
                initial={{ x: -300 }}
                animate={{ x: 0 }}
                exit={{ x: -300 }}
                transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                className="relative z-10 w-80 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col shadow-2xl border-r border-slate-200 dark:border-slate-700"
              >
                <div className="px-4 py-3.5 bg-[#0F172A] dark:bg-slate-950 text-white flex items-center justify-between border-b border-transparent dark:border-slate-800">
                  <span className="text-xs font-extrabold flex items-center gap-2">
                    <Network className="w-4 h-4 text-[#FACC15]" />
                    Exam Tree Navigator
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileTreeOpen(false)}
                    aria-label="Close exam tree drawer"
                    className="p-1 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={treeSearch}
                      onChange={(e) => setTreeSearch(e.target.value)}
                      placeholder="Search available exams..."
                      className="w-full pl-8 pr-7 py-1.5 text-xs bg-[#FFFDF7] dark:bg-slate-800 text-[#0F172A] dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    />
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-3">
                  {renderSidebarTree(rootCategories, 0)}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* MAIN 4-TIER GAMIFIED EXAM CATALOG CONTENT */}
        <div className="flex-1 min-w-0 space-y-5">
          {/* STICKY BREADCRUMB + QUICK CATEGORY BAR + TREE SIDEBAR TOGGLE */}
          <div className="sticky top-16 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-[#FDE68A] dark:border-slate-700 rounded-2xl p-3 sm:px-4 shadow-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm min-w-0">
                {!sidebarOpen && (
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FEF9C3] dark:bg-amber-950/60 border border-[#FDE68A] dark:border-amber-700/60 text-[#0F172A] dark:text-amber-200 text-xs font-bold hover:bg-[#FACC15] dark:hover:bg-[#FACC15] dark:hover:text-[#0F172A] transition-colors cursor-pointer mr-1"
                  >
                    <PanelLeftOpen className="w-3.5 h-3.5" />
                    Exam Tree
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setMobileTreeOpen(true)}
                  className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FEF9C3] dark:bg-amber-950/60 border border-[#FDE68A] dark:border-amber-700/60 text-[#0F172A] dark:text-amber-200 text-xs font-bold cursor-pointer mr-1"
                >
                  <Network className="w-3.5 h-3.5" />
                  Tree
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {validPath.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleJumpBreadcrumb(validPath.length - 2)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-[#FEF9C3] dark:hover:bg-slate-700 hover:text-[#0F172A] dark:hover:text-white font-bold transition-colors cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5 -rotate-90" />
                      Back
                    </button>
                  )}
                  <span className="inline-flex items-center gap-1.5 font-extrabold text-[#0F172A] dark:text-white">
                    <Trophy className="w-3.5 h-3.5 text-[#CA8A04] dark:text-[#FACC15]" />
                    {validPath.length > 0
                      ? validPath[validPath.length - 1].name
                      : 'All Exams'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center p-1 bg-[#FEF9C3]/80 dark:bg-slate-800 border border-[#FDE68A] dark:border-slate-700 rounded-xl text-xs">
                  <button
                    type="button"
                    onClick={() => setViewMode('tree')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                      viewMode === 'tree'
                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                        : 'text-slate-700 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    <Network className="w-3.5 h-3.5" />
                    Quest Tree
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                      viewMode === 'grid'
                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                        : 'text-slate-700 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    Clean Grid
                  </button>
                </div>
              </div>
            </div>

            {/* Sticky Tier-1 Category Pill Filter Strip */}
            {rootCategories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => handleJumpBreadcrumb(-1)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    validPath.length === 0
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-[#FEF9C3] dark:hover:bg-slate-700'
                  }`}
                >
                  All Categories ({rootCategories.length})
                </button>
                {rootCategories.map((cat) => {
                  const isActiveCat = validPath[0]?.id === cat.id;
                  const catEnum = resolveExamCategory(cat, activeExams);
                  const st = statsByExamId.get(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleSelectNodeAtDepth(0, cat)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer border ${
                        isActiveCat
                          ? 'bg-[#FACC15] text-[#0F172A] border-[#EAB308] shadow-2xs'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#EAB308] hover:bg-[#FFFDF7] dark:hover:bg-slate-700'
                      }`}
                    >
                      <CategoryEmblem category={catEnum} className="w-3.5 h-3.5" />
                      <span>{cat.name}</span>
                      {st && st.totalTests > 0 && (
                        <span
                          className={`font-mono text-[10px] px-1.5 rounded ${
                            isActiveCat
                              ? 'bg-[#0F172A] text-[#FACC15]'
                              : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                          }`}
                        >
                          {st.totalTests}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* GAMIFIED EXAM ARENA HUD BANNER (WITH LIVE POINTS -> REAL RUPEES WORTH) */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative overflow-hidden rounded-3xl bg-[#0F172A] border-2 border-[#FACC15] p-5 sm:p-6 text-white shadow-[0_12px_36px_-14px_rgba(234,179,8,0.48)]"
          >
            <motion.div
              aria-hidden="true"
              initial={{ x: '-120%' }}
              animate={{ x: '220%' }}
              transition={{ duration: 4.2, repeat: Infinity, repeatDelay: 3.8, ease: 'easeInOut' }}
              className="pointer-events-none absolute inset-y-0 w-28 bg-gradient-to-r from-transparent via-[#FACC15]/12 to-transparent skew-x-[-20deg]"
            />

            <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="relative w-12 h-12 rounded-2xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0 shadow-inner">
                  <motion.span
                    aria-hidden="true"
                    animate={{ scale: [1, 1.2, 1], opacity: [0.55, 0, 0.55] }}
                    transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
                    className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-[#FACC15]"
                  />
                  <Trophy className="w-6 h-6 relative z-10" />
                  <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#0F172A] border border-[#FACC15] text-[#FACC15] font-mono text-[10px] font-extrabold flex items-center justify-center z-20">
                    {gameProfile.level}
                  </span>
                </div>
                <div>
                  <p className="font-mono text-[10px] font-bold tracking-widest text-[#FACC15] uppercase flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    Score Vault Exam Arena · 4-Tier Structured Series
                  </p>
                  <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                    {activeLeafExam
                      ? `${activeLeafExam.name} Test Series`
                      : validPath.length > 0
                      ? `${validPath[validPath.length - 1].name} Exam Catalog`
                      : 'Explore Competitive Exams & Mock Tests'}
                  </h1>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs">
                <div className="rounded-xl bg-slate-800/80 border border-slate-700 px-3 py-1.5 text-center">
                  <p className="text-[9px] font-mono text-slate-400 uppercase">Rank</p>
                  <p className="font-bold text-[#FACC15] inline-flex items-center gap-1">
                    <Award className="w-3 h-3" />
                    {gameProfile.title}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-800/80 border border-slate-700 px-3 py-1.5 text-center">
                  <p className="text-[9px] font-mono text-slate-400 uppercase">Points</p>
                  <p className="font-mono font-bold text-white tabular-nums">
                    {gameProfile.totalXp} pts
                  </p>
                </div>
                <div className="rounded-xl bg-slate-800/80 border border-slate-700 px-3 py-1.5 text-center">
                  <p className="text-[9px] font-mono text-slate-400 uppercase">Stars</p>
                  <p className="font-mono font-bold text-[#FACC15] tabular-nums inline-flex items-center gap-0.5">
                    <Star className="w-3 h-3 fill-current" />
                    {totalStarsStats.earned}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-800/80 border border-slate-700 px-3 py-1.5 text-center">
                  <p className="text-[9px] font-mono text-slate-400 uppercase">Streak</p>
                  <p className="font-mono font-bold text-[#FACC15] tabular-nums inline-flex items-center gap-0.5">
                    <Flame className="w-3 h-3 fill-current" />
                    {gameProfile.currentStreakDays}d
                  </p>
                </div>
              </div>
            </div>

            {/* Compact XP Bar */}
            <div className="relative mt-4 pt-3 border-t border-slate-800 flex items-center gap-3">
              <span className="font-mono text-[10px] text-slate-300 whitespace-nowrap">
                LVL {gameProfile.level}
              </span>
              <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden border border-slate-700">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(4, gameProfile.levelProgressPct)}%` }}
                  transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full rounded-full bg-gradient-to-r from-[#EAB308] via-[#FACC15] to-emerald-400"
                />
              </div>
              <span className="font-mono text-[10px] font-bold text-[#FACC15] whitespace-nowrap">
                {gameProfile.levelProgressPct}% → LVL {gameProfile.level + 1}
              </span>
            </div>
          </motion.div>

          {/* NESTED TIERS 1 → 2 → 3 (DYNAMICALLY DRIVEN BY FIRESTORE) */}
          <div className="relative rounded-3xl border border-[#FDE68A] dark:border-slate-700 bg-gradient-to-b from-[#FFFDF7] via-white to-[#FEF9C3]/25 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 p-4 sm:p-6 space-y-5 shadow-xs">
            {rootCategories.length === 0 ? (
              <div className="bg-white dark:bg-slate-800 border border-[#FDE68A] dark:border-slate-700 rounded-2xl p-10 text-center space-y-2">
                <p className="text-base font-bold text-[#0F172A] dark:text-white">
                  No exams published in this catalog yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Add exams, sub-exams, and mock tests anytime from the Admin Panel.
                </p>
              </div>
            ) : (
              treeLevels.map((lvl, depthIdx) => {
                const activeIdx = lvl.nodes.findIndex((n) => n.id === lvl.selectedId);
                const gridColsClass =
                  lvl.nodes.length === 1
                    ? 'grid-cols-1 max-w-md'
                    : lvl.nodes.length === 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : lvl.nodes.length === 3
                    ? 'grid-cols-1 sm:grid-cols-3'
                    : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';

                return (
                  <motion.div
                    key={`${lvl.tierNumber}-${lvl.parentNode?.id || 'root'}`}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="space-y-2.5"
                  >
                    {viewMode === 'tree' && depthIdx > 0 && (
                      <TreeBranchConnectors count={lvl.nodes.length} activeIndex={activeIdx} />
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] font-extrabold tracking-widest uppercase px-2.5 py-0.5 rounded-md bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]">
                          Tier {lvl.tierNumber}
                        </span>
                        <h2 className="text-xs sm:text-sm font-extrabold text-[#0F172A] dark:text-white">
                          {lvl.tierLabel}
                        </h2>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {lvl.nodes.length} {lvl.nodes.length === 1 ? 'option' : 'options'}
                      </span>
                    </div>

                    <div className={`grid gap-3 ${gridColsClass}`}>
                      {lvl.nodes.map((node, nodeIdx) => {
                        const isSelected = node.id === lvl.selectedId;
                        const nodeCat = resolveExamCategory(node, activeExams);
                        const stats = statsByExamId.get(node.id) || {
                          totalTests: 0,
                          clearedTests: 0,
                          masteryPct: 0,
                          aspirants: 0,
                          childCount: 0,
                        };

                        return (
                          <motion.button
                            key={node.id}
                            type="button"
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{
                              type: 'spring',
                              stiffness: 340,
                              damping: 25,
                              delay: Math.min(nodeIdx * 0.03, 0.2),
                            }}
                            whileHover={{ y: -3, scale: 1.01 }}
                            whileTap={{ scale: 0.985 }}
                            onClick={() => handleSelectNodeAtDepth(depthIdx, node)}
                            className={`relative group rounded-2xl p-4 text-left border-2 transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                              isSelected
                                ? 'bg-[#0F172A] text-white border-[#FACC15] shadow-[0_0_24px_-4px_rgba(250,204,21,0.75)]'
                                : 'bg-white dark:bg-slate-800/90 text-[#0F172A] dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#EAB308] hover:bg-[#FFFDF7] dark:hover:bg-slate-800 shadow-2xs'
                            }`}
                          >
                            {isSelected && <GoldenBurst triggerKey={burstKey} />}

                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                                    isSelected
                                      ? 'bg-[#FACC15] text-[#0F172A]'
                                      : 'bg-[#FEF9C3] dark:bg-amber-950/70 text-[#0F172A] dark:text-[#FACC15] border border-[#FDE68A] dark:border-amber-700/60 group-hover:bg-[#FACC15] dark:group-hover:text-[#0F172A]'
                                  }`}
                                >
                                  {depthIdx === 0 ? (
                                    <CategoryEmblem category={nodeCat} className="w-5 h-5" />
                                  ) : depthIdx === 1 ? (
                                    <Building2 className="w-5 h-5" />
                                  ) : (
                                    <GraduationCap className="w-5 h-5" />
                                  )}
                                </span>
                                <div className="min-w-0">
                                  <p
                                    className={`font-mono text-[10px] font-bold uppercase tracking-wider truncate ${
                                      isSelected ? 'text-[#FACC15]' : 'text-[#CA8A04] dark:text-amber-400'
                                    }`}
                                  >
                                    {node.shortCode || EXAM_CATEGORY_LABELS[nodeCat]}
                                  </p>
                                  <h3 className="text-sm font-extrabold leading-tight truncate mt-0.5">
                                    {node.name}
                                  </h3>
                                </div>
                              </div>

                              <MasteryRing pct={stats.masteryPct} size={40} stroke={3.5} active={isSelected} />
                            </div>

                            <div
                              className={`pt-2 border-t flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
                                isSelected
                                  ? 'border-slate-700 text-slate-300'
                                  : 'border-slate-100 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              <span className="truncate">
                                {stats.childCount > 0
                                  ? `${stats.childCount} Sub-Exams · ${stats.totalTests} Tests`
                                  : `${stats.totalTests} Mock Tests`}
                              </span>
                              <span className="inline-flex items-center gap-1 shrink-0">
                                {stats.aspirants > 0 && (
                                  <>
                                    <Users className="w-3 h-3" />
                                    {stats.aspirants}
                                  </>
                                )}
                                <ChevronRight
                                  className={`w-3.5 h-3.5 transition-transform ${
                                    isSelected
                                      ? 'text-[#FACC15] rotate-90'
                                      : 'text-slate-400 group-hover:translate-x-0.5'
                                  }`}
                                />
                              </span>
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </motion.div>
                );
              })
            )}

            {/* TIER 4 — STRUCTURED TEST SERIES HUB (WITH PRELIMS/MAINS TOGGLE + HORIZONTAL CATEGORY TABS) */}
            <AnimatePresence mode="wait">
              {activeLeafExam && (
                <motion.section
                  key={`tier4-${activeLeafExam.id}`}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.22 }}
                  className="pt-4 border-t-2 border-dashed border-[#FDE68A] dark:border-slate-700 space-y-4"
                >
                  {/* Tier 4 Header + Prelims / Mains Toggle */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] font-extrabold tracking-widest uppercase px-2.5 py-0.5 rounded-md bg-[#FACC15] text-[#0F172A]">
                          Tier 4 · Test Series Hub
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {filteredTests.length} of {leafTests.length} tests shown
                        </span>
                      </div>
                      <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-white">
                        {activeLeafExam.name} — Practice &amp; Full Mock Series
                      </h2>
                    </div>

                    {/* Prelims / Mains Toggle (for PO, Clerk & Multi-Stage Exams) */}
                    {supportsPrelimsMainsToggle && (
                      <div
                        className="inline-flex items-center p-1 rounded-xl bg-[#0F172A] dark:bg-slate-800 border border-transparent dark:border-slate-700 text-xs font-bold self-start md:self-auto"
                        role="tablist"
                        aria-label="Exam Stage Filter"
                      >
                        {(
                          [
                            { id: 'all', label: `All Stages (${leafTests.length})` },
                            { id: 'prelims', label: `Prelims (${stageCounts.prelims || leafTests.length})` },
                            { id: 'mains', label: `Mains (${stageCounts.mains})` },
                          ] as const
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            role="tab"
                            aria-selected={selectedStageToggle === st.id}
                            onClick={() => setSelectedStageToggle(st.id)}
                            className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                              selectedStageToggle === st.id
                                ? 'bg-[#FACC15] text-[#0F172A]'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Horizontal Test Category Filter Tabs with Count Badges */}
                  <div
                    className="flex items-center gap-2 overflow-x-auto pb-1"
                    role="tablist"
                    aria-label="Test Category Filter"
                  >
                    {TEST_TYPE_TABS.map((tab) => {
                      const active = selectedTypeTab === tab.id;
                      const count = typeCounts[tab.id] ?? 0;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSelectedTypeTab(tab.id)}
                          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#EAB308] shadow-xs'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#EAB308] hover:bg-[#FFFDF7] dark:hover:bg-slate-700'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span
                            className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md tabular-nums ${
                              active
                                ? 'bg-[#FACC15] dark:bg-[#0F172A] text-[#0F172A] dark:text-[#FACC15]'
                                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Optional Subject Filter Chips */}
                  {subjectChips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1 inline-flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5 text-[#CA8A04] dark:text-amber-400" />
                        Subjects:
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedSubjectKey('all')}
                        className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                          selectedSubjectKey === 'all'
                            ? 'bg-[#FACC15] text-[#0F172A]'
                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#EAB308]'
                        }`}
                      >
                        All Subjects
                      </button>
                      {subjectChips.map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => setSelectedSubjectKey(chip.id)}
                          className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                            selectedSubjectKey === chip.id
                              ? 'bg-[#FACC15] text-[#0F172A]'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#EAB308]'
                          }`}
                        >
                          {chip.name} ({chip.count})
                        </button>
                      ))}
                    </div>
                  )}

                  {/* TEST SERIES LIST CARDS */}
                  {filteredTests.length === 0 ? (
                    <div className="bg-white dark:bg-slate-800/80 border border-dashed border-[#EAB308] rounded-2xl p-8 text-center space-y-2">
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                        No tests published in this filter yet
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                        Try switching back to &ldquo;All Tests&rdquo; or &ldquo;All Stages&rdquo;, or publish new mocks for {activeLeafExam.name} from the Admin Panel.
                      </p>
                      {(selectedTypeTab !== 'all' || selectedStageToggle !== 'all' || selectedSubjectKey !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTypeTab('all');
                            setSelectedStageToggle('all');
                            setSelectedSubjectKey('all');
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer mt-2"
                        >
                          Show All {leafTests.length} Tests
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredTests.map((test, idx) => {
                        const meta = getQuestMeta(test.testType);
                        const QuestIcon = meta.Icon;
                        const bestAcc = bestAccuracyByTest.get(test.id);
                        const stars = computeStarRating(bestAcc);
                        const completed = bestAcc !== undefined;
                        const xpReward = estimateTestRewardXp(test, siteSettings);
                        const testDescriptor: TestAccessDescriptor = {
                          id: test.id,
                          examId: test.examId,
                          category: normalizeCategoryTag(test.category || leafCategory),
                          isFreeSample: test.isFreeSample,
                          title: test.title,
                          singlePriceINR: test.singlePriceINR,
                        };
                        const isUnlocked =
                          isAdmin ||
                          test.isFreeSample ||
                          hasTestAccess(
                            activeUserPasses,
                            testDescriptor,
                            Date.now(),
                            unlockedItemIds
                          ) ||
                          hasLeafPass;
                        const totalMarks = Math.round(test.questionCount * test.positiveMarks * 10) / 10;
                        const isInfoOpen = openInfoTestId === test.id;

                        return (
                          <motion.div
                            key={test.id}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.18, delay: Math.min(idx * 0.025, 0.2) }}
                            className={`relative overflow-hidden rounded-2xl border-2 bg-white dark:bg-slate-800/90 p-4 sm:p-5 transition-all ${
                              meta.isBoss
                                ? 'border-[#FACC15] shadow-[0_8px_24px_-14px_rgba(234,179,8,0.6)]'
                                : completed
                                ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/20 dark:bg-emerald-950/20'
                                : 'border-slate-200 dark:border-slate-700 hover:border-[#EAB308]'
                            }`}
                          >
                            <UnlockSheenOverlay active={isUnlocked && justUnlockedAt > 0} />
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                              {/* Left: Title, Badges, Specs */}
                              <div className="flex items-start gap-3.5 min-w-0">
                                <div
                                  className={`relative w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                                    meta.isBoss
                                      ? 'bg-[#0F172A] text-[#FACC15] border border-[#FACC15]'
                                      : completed
                                      ? 'bg-emerald-500 text-white'
                                      : 'bg-[#FEF9C3] dark:bg-amber-950/70 text-[#0F172A] dark:text-[#FACC15] border border-[#FDE68A] dark:border-amber-700/60'
                                  }`}
                                >
                                  {completed ? (
                                    <CheckCircle2 className="w-5 h-5" />
                                  ) : (
                                    <QuestIcon className="w-5 h-5" />
                                  )}
                                  {meta.isBoss && !completed && (
                                    <motion.span
                                      aria-hidden="true"
                                      animate={{ scale: [1, 1.3, 1], opacity: [0.6, 0, 0.6] }}
                                      transition={{ duration: 2, repeat: Infinity }}
                                      className="pointer-events-none absolute inset-0 rounded-xl border-2 border-[#FACC15]"
                                    />
                                  )}
                                </div>

                                <div className="min-w-0 space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {/* Free / Pro Pass Badge */}
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wide ${
                                        test.isFreeSample
                                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700'
                                          : 'bg-[#0F172A] dark:bg-slate-950 text-[#FACC15] border border-transparent dark:border-[#FACC15]/40'
                                      }`}
                                    >
                                      {test.isFreeSample ? (
                                        <>
                                          <Unlock className="w-2.5 h-2.5" /> Free
                                        </>
                                      ) : (
                                        <>
                                          <Lock className="w-2.5 h-2.5" /> Pro Pass
                                        </>
                                      )}
                                    </span>

                                    {/* Test Type Badge */}
                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold">
                                      {meta.badge}
                                    </span>

                                    {test.badgeText && (
                                      <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[10px] font-extrabold">
                                        {test.badgeText}
                                      </span>
                                    )}

                                    {test.difficulty && (
                                      <span
                                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${getDifficultyBadgeClasses(
                                          test.difficulty
                                        )}`}
                                      >
                                        {test.difficulty}
                                      </span>
                                    )}

                                    {/* +XP Practice Points */}
                                    <span className="px-2 py-0.5 rounded-md bg-[#FEF9C3] dark:bg-amber-950/60 border border-[#FDE68A] dark:border-amber-700/60 text-[#0F172A] dark:text-amber-200 font-mono text-[10px] font-extrabold">
                                      +{xpReward} pts
                                    </span>

                                    {/* 0-3 Animated Stars */}
                                    <span className="inline-flex items-center gap-0.5 ml-1" title={completed ? `Best accuracy: ${bestAcc}%` : 'Not attempted yet'}>
                                      {[1, 2, 3].map((s) => (
                                        <Star
                                          key={s}
                                          className={`w-3.5 h-3.5 ${
                                            s <= stars
                                              ? 'text-[#EAB308] fill-[#FACC15]'
                                              : 'text-slate-200 dark:text-slate-700 fill-slate-100 dark:fill-slate-800'
                                          }`}
                                        />
                                      ))}
                                    </span>
                                  </div>

                                  <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white leading-snug">
                                    {test.title}
                                  </h3>

                                  {/* Question Count · Total Marks · Duration · Syllabus Tooltip Button */}
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                                    <span className="inline-flex items-center gap-1">
                                      <FileText className="w-3.5 h-3.5 text-slate-400" />
                                      <strong className="text-[#0F172A] dark:text-white">{test.questionCount}</strong> Qs
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                      <Target className="w-3.5 h-3.5 text-slate-400" />
                                      <strong className="text-[#0F172A] dark:text-white">{totalMarks}</strong> Marks
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                                      <strong className="text-[#0F172A] dark:text-white">{test.durationMinutes}</strong> Mins
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenInfoTestId((cur) => (cur === test.id ? null : test.id))
                                      }
                                      className="inline-flex items-center gap-1 font-sans text-[11px] font-bold text-[#CA8A04] dark:text-amber-400 hover:text-[#0F172A] dark:hover:text-[#FACC15] cursor-pointer"
                                    >
                                      <Info className="w-3.5 h-3.5" />
                                      Syllabus &amp; Pattern
                                    </button>
                                  </div>
                                </div>
                              </div>

                              {/* Right: Start Now / Unlock + Blitz Buttons */}
                              <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                                {onStartBlitz &&
                                  isUnlocked &&
                                  resolveTestDisplayState({
                                    isPublished: test.isPublished,
                                    unlockDate: test.unlockDate,
                                  }).state === 'live' &&
                                  test.questionCount >= 3 && (
                                  <CircuitButton
                                    variant="secondary"
                                    size="md"
                                    circuitFrom="exam_dashboard"
                                    circuitTo="blitz"
                                    onClick={() => onStartBlitz(test)}
                                    className="!bg-[#FEF9C3] hover:!bg-[#FDE68A] !border-[#FACC15] !text-[#0F172A] sm:w-[130px]"
                                  >
                                    <Zap className="w-3.5 h-3.5 text-[#CA8A04]" />
                                    <span>Speed Blitz</span>
                                  </CircuitButton>
                                )}

                                {(() => {
                                  const displayStatus = resolveTestDisplayState({
                                    isPublished: test.isPublished,
                                    unlockDate: test.unlockDate,
                                  });
                                  if (displayStatus.state === 'coming_soon') {
                                    return (
                                      <button
                                        type="button"
                                        disabled
                                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs cursor-not-allowed whitespace-nowrap"
                                      >
                                        <Lock className="w-3.5 h-3.5 text-indigo-500" />
                                        <span>Unlocks on {displayStatus.unlockDateFormatted}</span>
                                      </button>
                                    );
                                  }
                                  return isUnlocked ? (
                                    <CircuitButton
                                      variant="primary"
                                      size="md"
                                      circuitFrom="exam_dashboard"
                                      circuitTo="pretest_modal"
                                      onClick={() => onStartTest(test)}
                                      className="w-full sm:w-[136px]"
                                    >
                                      <Play className="w-3.5 h-3.5 fill-current" />
                                      <span>{completed ? 'Reattempt' : 'Start Now'}</span>
                                    </CircuitButton>
                                  ) : (
                                  <CircuitButton
                                    variant="dark"
                                    size="md"
                                    circuitFrom="exam_dashboard"
                                    circuitTo="unlock_modal"
                                    onClick={() => {
                                      setRattlingTestId(test.id);
                                      window.setTimeout(() => {
                                        setRattlingTestId((cur) => (cur === test.id ? null : cur));
                                        if (onUnlockTest) {
                                          onUnlockTest(testDescriptor);
                                        } else if (onUnlockPass) {
                                          onUnlockPass(test.title, leafCategory);
                                        } else {
                                          onStartTest(test);
                                        }
                                      }, 260);
                                    }}
                                    className="w-full sm:w-[136px]"
                                  >
                                    <AnimatedPadlock
                                      state={rattlingTestId === test.id ? 'rattle' : 'locked'}
                                      size={15}
                                      className="text-[#FACC15]"
                                    />
                                    <span>Unlock Pass</span>
                                  </CircuitButton>
                                  );
                                })()}
                              </div>
                            </div>

                            {/* Interactive Syllabus / Pattern Popover Panel */}
                            <AnimatePresence>
                              {isInfoOpen && (
                                <motion.div
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: 'auto' }}
                                  exit={{ opacity: 0, height: 0 }}
                                  className="overflow-hidden"
                                >
                                  <div className="mt-3.5 pt-3.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-[#FFFDF7] dark:bg-slate-900 rounded-xl p-3.5 border border-[#FDE68A] dark:border-slate-700">
                                    <div className="md:col-span-2 space-y-1">
                                      <p className="font-extrabold text-[#0F172A] dark:text-white">
                                        Syllabus &amp; Exam Coverage
                                      </p>
                                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {test.description}
                                      </p>
                                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                        Section: <strong className="text-[#0F172A] dark:text-slate-100">{test.sectionLabel}</strong>
                                        {test.topicLabel ? ` · Topic: ${test.topicLabel}` : ''}
                                      </p>
                                    </div>
                                    <div className="space-y-1 font-mono text-[11px] bg-white dark:bg-slate-800 rounded-lg p-2.5 border border-slate-200 dark:border-slate-700">
                                      <p className="text-slate-600 dark:text-slate-300">
                                        Marking:{' '}
                                        <strong className="text-emerald-700 dark:text-emerald-400">+{test.positiveMarks}</strong> /{' '}
                                        <strong className="text-rose-600 dark:text-rose-400">-{test.negativeMarks}</strong>
                                      </p>
                                      <p className="text-slate-600 dark:text-slate-300">
                                        Cutoff Target:{' '}
                                        <strong className="text-[#0F172A] dark:text-white">
                                          {test.expectedCutoff ?? Math.round(totalMarks * 0.65)} Marks
                                        </strong>
                                      </p>
                                      <p className="text-slate-600 dark:text-slate-300">
                                        Section Switch:{' '}
                                        <strong className="text-[#0F172A] dark:text-white">
                                          {test.allowSectionSwitching === false ? 'Locked (Real Exam)' : 'Flexible'}
                                        </strong>
                                      </p>
                                    </div>
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </motion.div>
                        );
                      })}
                    </div>
                  )}
                </motion.section>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* FLOATING BACK-TO-TOP QUICK BUTTON */}
      <AnimatePresence>
        {showBackToTop && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            onClick={() => {
              const scroller = document.getElementById('sv-main-scroll');
              if (scroller) scroller.scrollTo({ top: 0, behavior: 'smooth' });
              else window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            aria-label="Back to top"
            className="fixed bottom-20 left-5 z-40 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-[#0F172A] text-[#FACC15] border-2 border-[#FACC15] text-xs font-extrabold shadow-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
            Back to Top
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
