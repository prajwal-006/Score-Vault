import { lazy, Suspense, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Clock,
  Flame,
  Layers,
  Lock,
  MessageSquare,
  RotateCcw,
  Target,
  Trophy,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  ExamMode,
  GradedResult,
  LegalSectionId,
  MockTest,
  SiteSettings,
  TestAttempt,
  TestQuestion,
  UserProfile,
} from '../types/platform';
import {
  BreathingVaultLoader,
  RollingNumber,
  TAB_SPRING,
  TACTILE_HOVER,
  TACTILE_TAP,
} from './MotionPrimitives';

const AutopsyScoreTab = lazy(() => import('./analytics/AutopsyScoreTab'));
const AutopsySectionsTab = lazy(() => import('./analytics/AutopsySectionsTab'));
const AutopsyTimeTrapsTab = lazy(() => import('./analytics/AutopsyTimeTrapsTab'));
const AutopsySolutionsTwinsTab = lazy(() => import('./analytics/AutopsySolutionsTwinsTab'));
import { TestCommentsSection } from './TestCommentsSection';

interface ResultAnalysisDashboardProps {
  user?: User | null;
  profile?: UserProfile | null;
  displayName?: string;
  userId?: string | null;
  userAttempts?: TestAttempt[];
  nextRecommendedTest?: MockTest | null;
  siteSettings?: SiteSettings;
  siteTitle: string;
  domain: string;
  test: MockTest;
  examName: string;
  result: GradedResult;
  mode?: ExamMode;
  isGuest: boolean;
  canUseAi?: boolean;
  onRetake: () => void;
  onReattemptWrong: () => void;
  onStartNextTest?: (nextTest: MockTest) => void;
  onBackToExam: () => void;
  onOpenRevision: () => void;
  onOpenAiPlanner?: () => void;
  onLaunchWeakAreaDrill?: (drillTitle: string, questions: TestQuestion[]) => void;
  onSignInToSave: () => void;
  onUpgradePass?: () => void;
  onOpenLegal?: (section: LegalSectionId) => void;
}

type AutopsyTab = 'overview' | 'sections' | 'time' | 'solutions';

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

export function ResultAnalysisDashboard({
  user,
  profile,
  displayName,
  userId,
  nextRecommendedTest,
  siteSettings,
  domain,
  test,
  examName,
  result,
  mode,
  isGuest,
  canUseAi,
  onRetake,
  onReattemptWrong,
  onStartNextTest,
  onBackToExam,
  onOpenRevision,
  onSignInToSave,
  onUpgradePass,
  onOpenLegal,
}: ResultAnalysisDashboardProps) {
  const isPracticeMode = mode === 'practice';
  const [activeTab, setActiveTab] = useState<AutopsyTab>('overview');
  const [showFeedback, setShowFeedback] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const mistakeVaultEnabled = siteSettings?.mistakeVaultEnabled !== false;

  const releaseAtMs = test.liveWindow?.resultsReleaseAt
    ? Date.parse(test.liveWindow.resultsReleaseAt)
    : 0;
  const isResultsLocked = Number.isFinite(releaseAtMs) && releaseAtMs > nowMs;

  useEffect(() => {
    if (!isResultsLocked) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [isResultsLocked]);

  if (isResultsLocked) {
    const remainingSec = Math.max(0, Math.ceil((releaseAtMs - nowMs) / 1000));
    const hrs = Math.floor(remainingSec / 3600);
    const mins = Math.floor((remainingSec % 3600) / 60);
    const secs = remainingSec % 60;
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-8 sm:p-12 text-center space-y-6 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-[#FACC15]/15 border border-[#FACC15]/40 text-[#FACC15] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#FACC15]">
              Test Submitted
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              {test.title}
            </h1>
            <p className="text-sm text-slate-300 max-w-lg mx-auto">
              Results unlock automatically at the scheduled release time.
            </p>
          </div>

          <div className="inline-flex flex-col items-center gap-1.5 px-8 py-5 rounded-2xl bg-slate-900 border border-slate-700/80">
            <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Unlocks In
            </span>
            <span className="font-mono text-3xl sm:text-4xl font-black text-[#FACC15] tabular-nums tracking-wider">
              {String(hrs).padStart(2, '0')} : {String(mins).padStart(2, '0')} :{' '}
              {String(secs).padStart(2, '0')}
            </span>
            <span className="text-[11px] text-slate-400">
              {new Date(releaseAtMs).toLocaleString()}
            </span>
          </div>
        </section>
      </div>
    );
  }

  const wrongOrSkippedCount = result.incorrectCount + result.skippedCount;
  const guessWrongCount =
    result.guessWrongCount ??
    result.solutions.filter((s) => s.outcome === 'incorrect' && s.confidenceTag === 'guess').length;
  const idealTimeSec = Math.max(
    25,
    Math.min(180, Math.round(((test.durationMinutes || 60) * 60) / Math.max(1, result.solutions.length)))
  );
  const timeTrapThreshold = Math.round(idealTimeSec * 1.8);
  const timeSinkCount = result.solutions.filter(
    (s) => s.outcome !== 'correct' && (s.timeSpentSeconds || 0) > timeTrapThreshold
  ).length;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
      {/* Compact Score Header */}
      <section className="rounded-2xl bg-[#0F172A] text-white border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#FACC15] truncate">
              {examName} · Test Analysis
            </p>
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white truncate">
              {test.title}
            </h1>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {displayName ? `${displayName} · ` : ''}
              {!isPracticeMode ? `${formatDuration(result.durationSeconds)} · ` : 'Practice · '}
              {result.correctCount} right · {result.incorrectCount} wrong · {result.skippedCount}{' '}
              skipped
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBackToExam}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Tests
            </button>
            {wrongOrSkippedCount > 0 && (
              <button
                type="button"
                onClick={onReattemptWrong}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                <Target className="w-3.5 h-3.5" />
                Retry Wrong ({wrongOrSkippedCount})
              </button>
            )}
            {mistakeVaultEnabled && (
              <button
                type="button"
                onClick={onOpenRevision}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold cursor-pointer"
              >
                <BookMarked className="w-3.5 h-3.5 text-[#FACC15]" />
                Revision
              </button>
            )}
            <button
              type="button"
              onClick={onRetake}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retake
            </button>
          </div>
        </div>

        {/* Single Crisp KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-3 border-t border-slate-800">
          <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Score</p>
            <p className="font-mono text-xl font-black text-[#FACC15] tabular-nums">
              <RollingNumber
                value={result.score}
                decimals={Number.isInteger(result.score) ? 0 : 2}
              />
              <span className="text-xs font-semibold text-slate-400"> / {result.maxScore}</span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Accuracy</p>
            <p className="font-mono text-xl font-black text-emerald-400 tabular-nums">
              <RollingNumber value={result.accuracyPct} suffix="%" />
            </p>
          </div>
          <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Percentile</p>
            <p className="font-mono text-xl font-black text-white tabular-nums">
              <RollingNumber value={result.percentile} suffix="%" />
            </p>
          </div>
          <div className="rounded-xl bg-slate-900/90 border border-slate-800 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Leakage</p>
            <p className="font-mono text-xl font-black text-red-400 tabular-nums">
              <RollingNumber
                value={
                  result.negativeLeakage ?? Number((guessWrongCount * result.negativeMarks).toFixed(2))
                }
                prefix="-"
                decimals={2}
              />
            </p>
          </div>
        </div>

        {isGuest && (
          <div className="rounded-xl bg-amber-400/10 border border-[#FACC15]/40 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-amber-100">Sign in to save results &amp; revision notes.</p>
            <button
              type="button"
              onClick={onSignInToSave}
              className="px-3 py-1 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
            >
              Sign In
            </button>
          </div>
        )}
      </section>

      {/* Crisp Section Navigation (no Time & Traps tab in Practice mode) */}
      <nav
        aria-label="Analysis Sections"
        className={`grid grid-cols-2 ${
          isPracticeMode ? 'sm:grid-cols-3' : 'sm:grid-cols-4'
        } gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800`}
      >
        {(
          isPracticeMode
            ? [
                { id: 'overview' as const, label: 'Overview', icon: Activity },
                { id: 'sections' as const, label: 'Sections', icon: Layers },
                { id: 'solutions' as const, label: 'Solutions', icon: BookMarked, badge: result.solutions.length },
              ]
            : [
                { id: 'overview' as const, label: 'Overview', icon: Activity },
                { id: 'sections' as const, label: 'Sections', icon: Layers },
                { id: 'time' as const, label: 'Time & Traps', icon: Clock, badge: timeSinkCount },
                { id: 'solutions' as const, label: 'Solutions', icon: BookMarked, badge: result.solutions.length },
              ]
        ).map((tab) => {
          const isActive = (isPracticeMode && activeTab === 'time' ? 'overview' : activeTab) === tab.id;
          const Icon = tab.icon;
          return (
            <motion.button
              key={tab.id}
              type="button"
              whileHover={TACTILE_HOVER}
              whileTap={TACTILE_TAP}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                isActive
                  ? 'text-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="autopsy-tab-pill"
                  transition={TAB_SPRING}
                  className="absolute inset-0 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] shadow-sm"
                />
              )}
              <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" />
              <span className="relative z-10 truncate">{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span
                  className={`relative z-10 px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums ${
                    tab.id === 'time'
                      ? 'bg-red-500 text-white'
                      : isActive
                      ? 'bg-white/15 dark:bg-[#0F172A]/15'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </motion.button>
          );
        })}
      </nav>

      {/* Active Section View (Short, Crisp, Detailed) */}
      <Suspense fallback={<BreathingVaultLoader compact label="Loading..." />}>
        {(activeTab === 'overview' || (isPracticeMode && activeTab === 'time')) && (
          <AutopsyScoreTab test={test} result={result} domain={domain} />
        )}
        {activeTab === 'sections' && <AutopsySectionsTab result={result} />}
        {!isPracticeMode && activeTab === 'time' && <AutopsyTimeTrapsTab test={test} result={result} />}
        {activeTab === 'solutions' && (
          <AutopsySolutionsTwinsTab
            test={test}
            result={result}
            examName={examName}
            testTitle={test.title}
            userId={userId}
            profile={profile}
            isUnlimited={Boolean(canUseAi)}
            isGuest={isGuest}
            onSignInToSave={onSignInToSave}
            onUpgradePass={onUpgradePass}
          />
        )}
      </Suspense>

      {/* Compact Footer Actions Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={() => setShowFeedback((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-amber-400 cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          {showFeedback ? 'Hide Feedback' : 'Feedback'}
        </button>

        {nextRecommendedTest && onStartNextTest && (
          <button
            type="button"
            onClick={() => onStartNextTest(nextRecommendedTest)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
          >
            <Flame className="w-3.5 h-3.5" />
            Next: {nextRecommendedTest.title}
            <Trophy className="w-3.5 h-3.5" />
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {showFeedback && (
        <TestCommentsSection
          scopeType="test"
          scopeId={test.id}
          scopeTitle={test.title}
          user={user ?? null}
          profile={profile ?? null}
          heading="Test Feedback"
          subtitle=""
          showRatingPicker
          onSignIn={onSignInToSave}
          onOpenLegal={onOpenLegal}
        />
      )}
    </div>
  );
}
