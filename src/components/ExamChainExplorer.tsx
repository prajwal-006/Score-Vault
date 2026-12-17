import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Landmark,
  Link2,
  Lock,
  MapPin,
  Play,
  Search,
  Shield,
  Sparkles,
  Train,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  getChildExams,
  getDescendantExamIds,
  getRootExams,
  sortExams,
} from '../lib/examTree';
import { estimateTestRewardXp } from '../lib/gamification';
import {
  EXAM_CATEGORY_LABELS,
  hasPassAccessForCategory,
  PRIMARY_EXAM_CATEGORIES,
  resolveExamCategory,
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

export type ChainTestTab = 'all' | 'subject' | 'sectional' | 'full' | 'gamified';

const TEST_TYPE_TABS: { id: ChainTestTab; label: string }[] = [
  { id: 'all', label: 'All Tests' },
  { id: 'subject', label: 'Topic-Wise' },
  { id: 'sectional', label: 'Sectional' },
  { id: 'full', label: 'Full-Length' },
  { id: 'gamified', label: 'PYP & Blitz' },
];

const CATEGORY_META: Record<
  ExamCategory,
  { subtitle: string; marking: string }
> = {
  banking: { subtitle: 'SBI, IBPS & RBI PO / Clerk', marking: '+1 / -0.25' },
  ssc: { subtitle: 'CGL, CHSL, CPO & MTS', marking: '+2 / -0.50' },
  upsc_psc: { subtitle: 'Prelims GS Paper I & CSAT', marking: '+2 / -0.66' },
  capf_ac: { subtitle: 'Assistant Commandant Paper I', marking: '+2 / -0.66' },
  state_psc: { subtitle: 'UPPCS, BPSC, KPSC, RAS & MPSC', marking: 'State Pattern' },
  railways_insurance: { subtitle: 'RRB NTPC, ALP & LIC AAO', marking: '+1 / -0.33' },
  defence: { subtitle: 'NDA, CDS & AFCAT', marking: 'Official Pattern' },
  other: { subtitle: 'Competitive Mock Series', marking: 'Standard CBT' },
};

function CategoryIcon({ category, className }: { category: ExamCategory; className?: string }) {
  switch (category) {
    case 'banking':
      return <Landmark className={className} />;
    case 'ssc':
      return <Building2 className={className} />;
    case 'upsc_psc':
      return <BookOpen className={className} />;
    case 'capf_ac':
      return <Shield className={className} />;
    case 'state_psc':
      return <MapPin className={className} />;
    case 'railways_insurance':
      return <Train className={className} />;
    default:
      return <BookOpen className={className} />;
  }
}

function mapTestTypeToChainTab(tab?: TestType): ChainTestTab {
  if (!tab) return 'all';
  if (tab === 'subject') return 'subject';
  if (tab === 'sectional') return 'sectional';
  if (tab === 'full') return 'full';
  return 'gamified';
}

interface ExamChainExplorerProps {
  exams: Exam[];
  subjects: Subject[];
  tests: MockTest[];
  siteSettings: SiteSettings;
  userAttempts: TestAttempt[];
  userPasses: PassPurchase[];
  profile: UserProfile | null;
  isAdmin: boolean;
  seeding?: boolean;
  /** When set, scopes the chain root to this exam's subtree (used on ExamDashboard) */
  rootExamId?: string;
  initialTab?: TestType;
  onOpenExam?: (examId: string, initialTab?: TestType) => void;
  onStartTest: (test: MockTest) => void;
  onStartBlitz?: (test: MockTest) => void;
  onUnlockPass?: (testTitle: string, category?: ExamCategory) => void;
  onSeedAllSixCategories?: () => void;
}

export function ExamChainExplorer({
  exams,
  subjects,
  tests,
  siteSettings,
  userAttempts,
  userPasses,
  profile,
  isAdmin,
  seeding = false,
  rootExamId,
  initialTab,
  onOpenExam,
  onStartTest,
  onStartBlitz,
  onUnlockPass,
  onSeedAllSixCategories,
}: ExamChainExplorerProps) {
  const activeExams = useMemo(() => sortExams(exams.filter((e) => e.isActive)), [exams]);
  const publishedTests = useMemo(() => tests.filter((t) => t.isPublished), [tests]);
  const completedTestIds = useMemo(
    () => new Set(userAttempts.map((a) => a.testId)),
    [userAttempts]
  );

  // Ordered root nodes (either top-level categories or direct children of rootExamId)
  const topLevelNodes = useMemo(() => {
    if (rootExamId) {
      return getChildExams(activeExams, rootExamId);
    }
    const roots = getRootExams(activeExams);
    return [...roots].sort((a, b) => {
      const aBank = a.category === 'banking' || a.name.toLowerCase().includes('bank') ? 0 : 1;
      const bBank = b.category === 'banking' || b.name.toLowerCase().includes('bank') ? 0 : 1;
      if (aBank !== bBank) return aBank - bBank;
      return a.sortOrder - b.sortOrder;
    });
  }, [activeExams, rootExamId]);

  // Identify any of the 6 flagship categories not yet seeded (for Home mode only)
  const missingFlagshipCategories = useMemo(() => {
    if (rootExamId) return [] as ExamCategory[];
    const present = new Set(topLevelNodes.map((n) => resolveExamCategory(n, activeExams)));
    return PRIMARY_EXAM_CATEGORIES.filter((cat) => !present.has(cat));
  }, [rootExamId, topLevelNodes, activeExams]);

  // Single-branch active chain state: [tier1Id, tier2Id, tier3Id]
  const [activeTier1Id, setActiveTier1Id] = useState<string>('');
  const [activeTier2Id, setActiveTier2Id] = useState<string>('');
  const [activeTier3Id, setActiveTier3Id] = useState<string>('');
  const [activeTestTab, setActiveTestTab] = useState<ChainTestTab>(() =>
    mapTestTypeToChainTab(initialTab)
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');
  const [testSearch, setTestSearch] = useState('');

  // Auto-select default Bank -> SBI -> Clerk chain (or first node when scoped) cleanly
  useEffect(() => {
    if (rootExamId) {
      setActiveTestTab(mapTestTypeToChainTab(initialTab));
      setSelectedSubjectId('all');
      setTestSearch('');
      const firstChild = topLevelNodes[0];
      if (!firstChild) {
        setActiveTier1Id('');
        setActiveTier2Id('');
        setActiveTier3Id('');
        return;
      }
      setActiveTier1Id(firstChild.id);
      const grandChildren = getChildExams(activeExams, firstChild.id);
      setActiveTier2Id(grandChildren[0]?.id || '');
      setActiveTier3Id('');
      return;
    }

    if (topLevelNodes.length === 0) return;

    const currentStillExists = topLevelNodes.some((n) => n.id === activeTier1Id);
    if (currentStillExists) return;

    const defaultRoot =
      topLevelNodes.find(
        (n) => n.category === 'banking' || n.name.toLowerCase().includes('bank')
      ) || topLevelNodes[0];
    setActiveTier1Id(defaultRoot.id);

    const orgs = getChildExams(activeExams, defaultRoot.id);
    const defaultOrg =
      orgs.find((o) => o.name.toLowerCase().includes('sbi')) || orgs[0];
    if (defaultOrg) {
      setActiveTier2Id(defaultOrg.id);
      const subExams = getChildExams(activeExams, defaultOrg.id);
      const defaultSub =
        subExams.find((s) => s.name.toLowerCase().includes('clerk')) || subExams[0];
      setActiveTier3Id(defaultSub?.id || '');
    } else {
      setActiveTier2Id('');
      setActiveTier3Id('');
    }
  }, [rootExamId, initialTab, topLevelNodes, activeExams, activeTier1Id]);

  const handleToggleTier1 = (exam: Exam) => {
    if (activeTier1Id === exam.id) {
      setActiveTier1Id('');
      setActiveTier2Id('');
      setActiveTier3Id('');
      return;
    }
    setActiveTier1Id(exam.id);
    setActiveTestTab('all');
    setSelectedSubjectId('all');
    setTestSearch('');
    const children = getChildExams(activeExams, exam.id);
    const firstChild = children[0];
    if (firstChild) {
      setActiveTier2Id(firstChild.id);
      const grandChildren = getChildExams(activeExams, firstChild.id);
      setActiveTier3Id(grandChildren[0]?.id || '');
    } else {
      setActiveTier2Id('');
      setActiveTier3Id('');
    }
  };

  const handleToggleTier2 = (exam: Exam) => {
    if (activeTier2Id === exam.id) {
      setActiveTier2Id('');
      setActiveTier3Id('');
      return;
    }
    setActiveTier2Id(exam.id);
    setActiveTestTab('all');
    setSelectedSubjectId('all');
    setTestSearch('');
    const children = getChildExams(activeExams, exam.id);
    setActiveTier3Id(children[0]?.id || '');
  };

  const handleToggleTier3 = (exam: Exam) => {
    if (activeTier3Id === exam.id) {
      setActiveTier3Id('');
      return;
    }
    setActiveTier3Id(exam.id);
    setActiveTestTab('all');
    setSelectedSubjectId('all');
    setTestSearch('');
  };

  // Precompute test counts per exam subtree
  const testStatsByExamId = useMemo(() => {
    const map = new Map<string, { total: number; free: number; done: number }>();
    for (const ex of activeExams) {
      const subtree = getDescendantExamIds(activeExams, ex.id);
      let total = 0;
      let free = 0;
      let done = 0;
      for (const t of publishedTests) {
        if (subtree.has(t.examId)) {
          total += 1;
          if (t.isFreeSample) free += 1;
          if (completedTestIds.has(t.id)) done += 1;
        }
      }
      map.set(ex.id, { total, free, done });
    }
    return map;
  }, [activeExams, publishedTests, completedTestIds]);

  const byId = useMemo(() => new Map(activeExams.map((e) => [e.id, e])), [activeExams]);

  // Active chain breadcrumb items
  const activeChainNodes = useMemo(() => {
    const list: Exam[] = [];
    if (rootExamId) {
      const rootNode = byId.get(rootExamId);
      if (rootNode) list.push(rootNode);
    }
    if (activeTier1Id && byId.get(activeTier1Id)) list.push(byId.get(activeTier1Id)!);
    if (activeTier2Id && byId.get(activeTier2Id)) list.push(byId.get(activeTier2Id)!);
    if (activeTier3Id && byId.get(activeTier3Id)) list.push(byId.get(activeTier3Id)!);
    return list;
  }, [rootExamId, activeTier1Id, activeTier2Id, activeTier3Id, byId]);

  const deepestActiveNode = activeChainNodes[activeChainNodes.length - 1] || null;

  // Helper to render the nested Mock Test Chain inside any active leaf node
  const renderTestsChain = (targetExam: Exam, stepPrefix: string) => {
    const directTests = publishedTests.filter((t) => t.examId === targetExam.id);
    const subtreeIds = getDescendantExamIds(activeExams, targetExam.id);
    const pool =
      directTests.length > 0
        ? directTests
        : publishedTests.filter((t) => subtreeIds.has(t.examId));

    const counts: Record<ChainTestTab, number> = {
      all: pool.length,
      subject: pool.filter((t) => t.testType === 'subject').length,
      sectional: pool.filter((t) => t.testType === 'sectional').length,
      full: pool.filter((t) => t.testType === 'full').length,
      gamified: pool.filter((t) => t.testType === 'pyp' || t.testType === 'gamified_sprint').length,
    };

    const nodeSubjects = subjects.filter(
      (s) => s.examId === targetExam.id || s.examId === 'global'
    );
    const availableSubjects = nodeSubjects.filter((s) =>
      pool.some((t) => t.testType === 'subject' && t.subjectId === s.id)
    );

    const q = testSearch.trim().toLowerCase();
    const visibleTests = pool.filter((t) => {
      if (activeTestTab === 'subject' && t.testType !== 'subject') return false;
      if (activeTestTab === 'sectional' && t.testType !== 'sectional') return false;
      if (activeTestTab === 'full' && t.testType !== 'full') return false;
      if (
        activeTestTab === 'gamified' &&
        t.testType !== 'pyp' &&
        t.testType !== 'gamified_sprint'
      ) {
        return false;
      }
      if (
        activeTestTab === 'subject' &&
        selectedSubjectId !== 'all' &&
        t.subjectId !== selectedSubjectId
      ) {
        return false;
      }
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.sectionLabel.toLowerCase().includes(q) ||
        (t.topicLabel?.toLowerCase().includes(q) ?? false)
      );
    });

    const examCat = resolveExamCategory(targetExam, activeExams);
    const hasCategoryPass =
      isAdmin || hasPassAccessForCategory(profile, userPasses, examCat);

    return (
      <div className="relative pl-5 sm:pl-7 pt-3 pb-1">
        {/* Vertical hairline chain spine */}
        <div
          aria-hidden="true"
          className="absolute left-2 sm:left-3 top-0 bottom-4 w-px bg-[#EAB308]/60"
        />

        <div className="bg-[#FFFDF7] dark:bg-slate-900 border border-[#FDE68A] dark:border-slate-700 rounded-2xl p-4 sm:p-5 space-y-4">
          {/* Tier Header: Test Type Tabs + Compact Search + Open Dedicated Track */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] font-mono text-[10px] font-bold shrink-0 mr-1.5">
                {stepPrefix}
              </span>
              {TEST_TYPE_TABS.map((tab) => {
                const isSelected = activeTestTab === tab.id;
                const count = counts[tab.id];
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTestTab(tab.id);
                      setSelectedSubjectId('all');
                    }}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white hover:bg-[#FEF9C3] dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                    <span
                      className={`ml-1 font-mono text-[11px] tabular-nums ${
                        isSelected ? 'text-slate-300 dark:text-[#0F172A]/75' : 'text-slate-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {pool.length > 4 && (
                <div className="relative flex-1 sm:w-48">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={testSearch}
                    onChange={(e) => setTestSearch(e.target.value)}
                    placeholder="Filter tests..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-[#0F172A] dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                  />
                </div>
              )}
              {onOpenExam && !rootExamId && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenExam(
                      targetExam.id,
                      activeTestTab === 'all' || activeTestTab === 'gamified'
                        ? undefined
                        : activeTestTab
                    )
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-800 hover:bg-[#FEF9C3] dark:hover:bg-slate-700 border border-[#FDE68A] dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Full Page
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Optional Subject Sub-Link Filter when Topic-Wise is active */}
          {activeTestTab === 'subject' && availableSubjects.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-[#FDE68A]/70 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSelectedSubjectId('all')}
                className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedSubjectId === 'all'
                    ? 'bg-[#FACC15] text-[#0F172A]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                All Subjects
              </button>
              {availableSubjects.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSelectedSubjectId(sub.id)}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    selectedSubjectId === sub.id
                      ? 'bg-[#FACC15] text-[#0F172A]'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  {sub.name}
                </button>
              ))}
            </div>
          )}

          {/* Ordered Chain List of Mock Tests (Zero grid cluster!) */}
          {visibleTests.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No tests published under this filter yet. Try switching to &ldquo;All Tests&rdquo;.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70 dark:divide-slate-700/80 bg-white dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 rounded-xl overflow-hidden">
              {visibleTests.map((test, idx) => {
                const isDone = completedTestIds.has(test.id);
                const previewCount = test.freePreviewCount ?? 0;
                const unlocked = test.isFreeSample || hasCategoryPass;
                const canEnter = unlocked || previewCount > 0;
                const rewardXp = estimateTestRewardXp(test, siteSettings);
                const maxMarks = Math.round(test.questionCount * test.positiveMarks * 100) / 100;

                return (
                  <div
                    key={test.id}
                    className="group px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FFFDF7] dark:hover:bg-slate-800 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`mt-0.5 w-6 h-6 rounded-full font-mono text-[11px] font-bold flex items-center justify-center shrink-0 ${
                          isDone
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#FEF9C3] text-[#0F172A] border border-[#FACC15]'
                        }`}
                      >
                        {isDone ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          String(idx + 1).padStart(2, '0')
                        )}
                      </span>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <h4 className="text-sm font-bold text-[#0F172A] dark:text-white leading-snug">
                            {test.title}
                          </h4>
                          {test.isFreeSample ? (
                            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              · Free
                            </span>
                          ) : previewCount > 0 && !unlocked ? (
                            <span className="text-[11px] font-semibold text-[#CA8A04] dark:text-amber-400">
                              · {previewCount} Qs Preview
                            </span>
                          ) : !unlocked ? (
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-400">
                              · <Lock className="w-3 h-3" /> Pass
                            </span>
                          ) : null}
                        </div>

                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{test.topicLabel || test.sectionLabel}</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span>{test.questionCount} Qs</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span>{maxMarks} Marks</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span>{test.durationMinutes}m</span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span>
                            +{test.positiveMarks}/-{test.negativeMarks}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span className="text-[#CA8A04] dark:text-amber-400 font-semibold">+{rewardXp} XP</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-9 sm:pl-0">
                      {onStartBlitz && canEnter && test.questionCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onStartBlitz(test)}
                          title="Play Speed Blitz"
                          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-bold text-white bg-[#0F172A] dark:bg-slate-950 hover:bg-slate-800 border border-transparent dark:border-slate-700 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5 text-[#FACC15]" />
                          Blitz
                        </button>
                      )}

                      {canEnter ? (
                        <button
                          type="button"
                          disabled={test.questionCount === 0}
                          onClick={() => onStartTest(test)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                            isDone
                              ? 'text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-700 hover:bg-[#FEF9C3] dark:hover:bg-slate-600 border border-slate-200 dark:border-slate-600'
                              : 'text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308]'
                          }`}
                        >
                          <Play className="w-3 h-3 fill-current" />
                          {isDone ? 'Replay' : unlocked ? 'Start Test' : 'Try Free'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onUnlockPass
                              ? onUnlockPass(test.title, examCat)
                              : onStartTest(test)
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0F172A] dark:bg-slate-950 hover:bg-slate-800 border border-transparent dark:border-[#FACC15]/50 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Lock className="w-3 h-3 text-[#FACC15]" />
                          Unlock
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  // If scoped to a leaf exam with no child exams, render its test chain directly!
  if (rootExamId && topLevelNodes.length === 0) {
    const scopedExam = byId.get(rootExamId);
    if (!scopedExam) return null;
    return (
      <section className="space-y-4">
        <div className="flex items-center gap-2 text-xs font-mono font-bold text-slate-600 dark:text-slate-400">
          <Link2 className="w-3.5 h-3.5 text-[#CA8A04] dark:text-amber-400" />
          <span>MOCK TEST CHAIN</span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
            ·
          </span>
          <span className="text-[#0F172A] dark:text-white">{scopedExam.name}</span>
        </div>
        {renderTestsChain(scopedExam, '01')}
      </section>
    );
  }

  return (
    <section id="categories-section" className="space-y-5">
      {/* Section Header + Interactive Active Chain Path */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-2xl font-bold text-[#0F172A] dark:text-white">
            {rootExamId ? 'Nested Exam Chain' : 'Exam Explorer Chain'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Open one link at a time — Category → Organization → Exam → Mock Tests — with zero clutter.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && !rootExamId && (missingFlagshipCategories.length > 0 || activeExams.length === 0) && onSeedAllSixCategories && (
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedAllSixCategories}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {seeding
                ? 'Seeding Categories...'
                : activeExams.length === 0
                ? '1-Click Seed All 6 Categories'
                : `Seed ${missingFlagshipCategories.length} Missing Categories`}
            </button>
          )}
        </div>
      </div>

      {/* Clean Selected Exam Header (No Arrow Breadcrumb Trails) */}
      {deepestActiveNode && (
        <div className="bg-[#0F172A] text-white rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <Link2 className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
            <span className="font-bold text-white">{deepestActiveNode.name}</span>
          </div>

          {onOpenExam && !rootExamId && (
            <button
              type="button"
              onClick={() => onOpenExam(deepestActiveNode.id)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#FACC15] hover:underline whitespace-nowrap cursor-pointer"
            >
              Open Exam Sections
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* TIER 1: Nested Chain Spine */}
      <div className="relative space-y-3">
        {topLevelNodes.map((tier1, t1Idx) => {
          const isT1Open = activeTier1Id === tier1.id;
          const t1Category = resolveExamCategory(tier1, activeExams);
          const t1Stats = testStatsByExamId.get(tier1.id) || { total: 0, free: 0, done: 0 };
          const tier2Children = getChildExams(activeExams, tier1.id);
          const catMeta = CATEGORY_META[t1Category] || CATEGORY_META.other;

          return (
            <div
              key={tier1.id}
              className={`rounded-2xl border transition-all overflow-hidden ${
                isT1Open
                  ? 'bg-white dark:bg-slate-900 border-[#EAB308] shadow-sm'
                  : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-700 hover:border-[#EAB308]/70'
              }`}
            >
              {/* Tier 1 Trigger Key */}
              <button
                type="button"
                onClick={() => handleToggleTier1(tier1)}
                aria-expanded={isT1Open}
                className={`w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                  isT1Open
                    ? 'bg-gradient-to-r from-[#FEF9C3]/75 via-[#FFFDF7] to-white dark:from-amber-950/35 dark:via-slate-900 dark:to-slate-900'
                    : 'hover:bg-[#FFFDF7] dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      isT1Open
                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                        : 'bg-[#FEF9C3] dark:bg-amber-950/60 text-[#0F172A] dark:text-[#FACC15] border border-[#FDE68A] dark:border-amber-700/60'
                    }`}
                  >
                    <CategoryIcon category={t1Category} className="w-5 h-5" />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#CA8A04] dark:text-amber-400 tabular-nums">
                        {String(t1Idx + 1).padStart(2, '0')}
                      </span>
                      <h3 className="text-base font-bold text-[#0F172A] dark:text-white truncate">
                        {tier1.name}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {tier1.description || catMeta.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 sm:gap-4 shrink-0">
                  <div className="hidden sm:flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {tier2Children.length > 0 && (
                      <>
                        <span>
                          {tier2Children.length}{' '}
                          {tier2Children.length === 1 ? 'track' : 'tracks'}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                      </>
                    )}
                    <span className="text-[#0F172A] dark:text-white font-semibold">
                      {t1Stats.total} Tests
                    </span>
                    {t1Stats.free > 0 && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                          {t1Stats.free} Free
                        </span>
                      </>
                    )}
                  </div>

                  <span
                    className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                      isT1Open
                        ? 'bg-[#FACC15] text-[#0F172A]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300'
                    }`}
                  >
                    {isT1Open ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                  </span>
                </div>
              </button>

              {/* TIER 2 (Nested directly inside active Tier 1) */}
              <AnimatePresence initial={false}>
                {isT1Open && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="overflow-hidden border-t border-[#FDE68A]/80 dark:border-slate-700"
                  >
                    <div className="px-4 sm:px-6 py-4 bg-white dark:bg-slate-900">
                      {tier2Children.length === 0 ? (
                        renderTestsChain(tier1, '02')
                      ) : (
                        <div className="relative pl-5 sm:pl-7 space-y-2.5">
                          {/* Hairline chain spine connecting Tier 1 to Tier 2 */}
                          <div
                            aria-hidden="true"
                            className="absolute left-2 sm:left-3 top-0 bottom-5 w-px bg-[#EAB308]/60"
                          />

                          {tier2Children.map((tier2, t2Idx) => {
                            const isT2Open = activeTier2Id === tier2.id;
                            const t2Stats = testStatsByExamId.get(tier2.id) || {
                              total: 0,
                              free: 0,
                              done: 0,
                            };
                            const tier3Children = getChildExams(activeExams, tier2.id);

                            return (
                              <div key={tier2.id} className="relative">
                                {/* Horizontal chain connector arm */}
                                <span
                                  aria-hidden="true"
                                  className="absolute -left-3 sm:-left-4 top-6 w-3 sm:w-4 h-px bg-[#EAB308]/60"
                                />
                                {/* Chain joint dot */}
                                <span
                                  aria-hidden="true"
                                  className={`absolute -left-[15px] sm:-left-[19px] top-[21px] w-2 h-2 rounded-full border transition-colors ${
                                    isT2Open
                                      ? 'bg-[#FACC15] border-[#0F172A] dark:border-[#FACC15]'
                                      : 'bg-white dark:bg-slate-900 border-[#EAB308]'
                                  }`}
                                />

                                <div
                                  className={`rounded-xl border transition-all overflow-hidden ${
                                    isT2Open
                                      ? 'border-[#0F172A]/25 dark:border-[#FACC15]/60 bg-[#FFFDF7]/60 dark:bg-slate-800/40'
                                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:border-[#EAB308]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleToggleTier2(tier2)}
                                    aria-expanded={isT2Open}
                                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer"
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <span
                                        className={`w-7 h-7 rounded-lg font-mono text-[11px] font-bold flex items-center justify-center shrink-0 ${
                                          isT2Open
                                            ? 'bg-[#FACC15] text-[#0F172A]'
                                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}
                                      >
                                        {t1Idx + 1}.{t2Idx + 1}
                                      </span>
                                      <div className="min-w-0">
                                        <p className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                                          {tier2.name}
                                        </p>
                                        {tier2.description && (
                                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                            {tier2.description}
                                          </p>
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-3 shrink-0">
                                      <span className="hidden sm:inline font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                        {tier3Children.length > 0
                                          ? `${tier3Children.length} exams · `
                                          : ''}
                                        {t2Stats.total} Tests
                                      </span>
                                      {isT2Open ? (
                                        <ChevronDown className="w-4 h-4 text-[#0F172A] dark:text-[#FACC15]" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4 text-slate-400" />
                                      )}
                                    </div>
                                  </button>

                                  {/* TIER 3 (Nested directly inside active Tier 2) */}
                                  <AnimatePresence initial={false}>
                                    {isT2Open && (
                                      <motion.div
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: 'auto', opacity: 1 }}
                                        exit={{ height: 0, opacity: 0 }}
                                        transition={{ duration: 0.15, ease: 'easeOut' }}
                                        className="overflow-hidden border-t border-slate-200/70 dark:border-slate-700 bg-white dark:bg-slate-900"
                                      >
                                        <div className="px-3 sm:px-4 py-3">
                                          {tier3Children.length === 0 ? (
                                            renderTestsChain(tier2, '03')
                                          ) : (
                                            <div className="relative pl-5 sm:pl-6 space-y-2">
                                              <div
                                                aria-hidden="true"
                                                className="absolute left-2 top-0 bottom-5 w-px bg-slate-300 dark:bg-slate-700"
                                              />

                                              {tier3Children.map((tier3, t3Idx) => {
                                                const isT3Open = activeTier3Id === tier3.id;
                                                const t3Stats = testStatsByExamId.get(tier3.id) || {
                                                  total: 0,
                                                  free: 0,
                                                  done: 0,
                                                };

                                                return (
                                                  <div key={tier3.id} className="relative">
                                                    <span
                                                      aria-hidden="true"
                                                      className="absolute -left-3 sm:-left-4 top-5 w-3 sm:w-4 h-px bg-slate-300 dark:bg-slate-700"
                                                    />
                                                    <span
                                                      aria-hidden="true"
                                                      className={`absolute -left-[15px] sm:-left-[19px] top-[17px] w-1.5 h-1.5 rounded-full ${
                                                        isT3Open ? 'bg-[#0F172A] dark:bg-[#FACC15]' : 'bg-slate-300 dark:bg-slate-600'
                                                      }`}
                                                    />

                                                    <div
                                                      className={`rounded-xl border transition-all overflow-hidden ${
                                                        isT3Open
                                                          ? 'border-[#FACC15] bg-white dark:bg-slate-900'
                                                          : 'border-slate-200/80 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/60 hover:bg-white dark:hover:bg-slate-800 hover:border-[#FDE68A]'
                                                      }`}
                                                    >
                                                      <button
                                                        type="button"
                                                        onClick={() => handleToggleTier3(tier3)}
                                                        aria-expanded={isT3Open}
                                                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                                                      >
                                                        <div className="flex items-center gap-2.5 min-w-0">
                                                          <span
                                                            className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded ${
                                                              isT3Open
                                                                ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                                                                : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                                            }`}
                                                          >
                                                            {t1Idx + 1}.{t2Idx + 1}.{t3Idx + 1}
                                                          </span>
                                                          <span className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                                                            {tier3.name}
                                                          </span>
                                                          {tier3.shortCode && (
                                                            <span className="hidden sm:inline text-xs font-mono text-slate-400">
                                                              · {tier3.shortCode}
                                                            </span>
                                                          )}
                                                        </div>

                                                        <div className="flex items-center gap-2.5 shrink-0">
                                                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                                            {t3Stats.total} Tests
                                                            {t3Stats.done > 0
                                                              ? ` · ${t3Stats.done} Done`
                                                              : ''}
                                                          </span>
                                                          {isT3Open ? (
                                                            <ChevronDown className="w-4 h-4 text-[#0F172A] dark:text-[#FACC15]" />
                                                          ) : (
                                                            <ChevronRight className="w-4 h-4 text-slate-400" />
                                                          )}
                                                        </div>
                                                      </button>

                                                      {/* TIER 4: Tests Chain nested inside active Tier 3 */}
                                                      <AnimatePresence initial={false}>
                                                        {isT3Open && (
                                                          <motion.div
                                                            initial={{ height: 0, opacity: 0 }}
                                                            animate={{ height: 'auto', opacity: 1 }}
                                                            exit={{ height: 0, opacity: 0 }}
                                                            transition={{ duration: 0.15, ease: 'easeOut' }}
                                                            className="overflow-hidden border-t border-slate-100 dark:border-slate-800 px-2 sm:px-3 pb-3"
                                                          >
                                                            {renderTestsChain(tier3, '04')}
                                                          </motion.div>
                                                        )}
                                                      </AnimatePresence>
                                                    </div>
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          )}
                                        </div>
                                      </motion.div>
                                    )}
                                  </AnimatePresence>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}

        {/* Quiet, unclustered placeholders for any flagship categories not yet seeded */}
        {missingFlagshipCategories.map((cat, idx) => {
          const meta = CATEGORY_META[cat];
          const num = topLevelNodes.length + idx + 1;
          return (
            <div
              key={cat}
              className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-900/60 px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
                  <CategoryIcon category={cat} className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-slate-400 tabular-nums">
                      {String(num).padStart(2, '0')}
                    </span>
                    <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 truncate">
                      {EXAM_CATEGORY_LABELS[cat]}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400 truncate">
                    {meta.subtitle} · {meta.marking}
                  </p>
                </div>
              </div>

              {isAdmin && onSeedAllSixCategories ? (
                <button
                  type="button"
                  disabled={seeding}
                  onClick={onSeedAllSixCategories}
                  className="px-3 py-1.5 text-xs font-bold text-[#0F172A] bg-[#FEF9C3] hover:bg-[#FACC15] border border-[#FDE68A] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Activate
                </button>
              ) : (
                <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
                  Launching soon
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
