import { lazy, Suspense, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Clock,
  Flame,
  Lock,
  RotateCcw,
  Target,
  Trophy,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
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
const AutopsyTimeTrapsTab = lazy(() => import('./analytics/AutopsyTimeTrapsTab'));
const AutopsySolutionsTwinsTab = lazy(() => import('./analytics/AutopsySolutionsTwinsTab'));
const AutopsyLeaderboardTab = lazy(() => import('./analytics/AutopsyLeaderboardTab'));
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

type AutopsyTab = 'score' | 'traps' | 'solutions' | 'leaderboard';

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
  const [activeTab, setActiveTab] = useState<AutopsyTab>('score');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const mistakeVaultEnabled = siteSettings?.mistakeVaultEnabled !== false;
  const leaderboardEnabled = siteSettings?.leaderboardEnabled !== false;

  useEffect(() => {
    if (!leaderboardEnabled && activeTab === 'leaderboard') {
      setActiveTab('score');
    }
  }, [leaderboardEnabled, activeTab]);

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
              All-India Live Mock Submitted
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              {test.title}
            </h1>
            <p className="text-sm text-slate-300 max-w-lg mx-auto">
              Your response sheet is safely locked in. All-India cohort rank, percentile, and
              Time-Trap autopsy unlock automatically when the live window finishes.
            </p>
          </div>

          <div className="inline-flex flex-col items-center gap-1.5 px-8 py-5 rounded-2xl bg-slate-900 border border-slate-700/80">
            <span className="text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Results Unlock In
            </span>
            <span className="font-mono text-3xl sm:text-4xl font-black text-[#FACC15] tabular-nums tracking-wider">
              {String(hrs).padStart(2, '0')} : {String(mins).padStart(2, '0')} :{' '}
              {String(secs).padStart(2, '0')}
            </span>
            <span className="text-[11px] text-slate-400">
              Scheduled release: {new Date(releaseAtMs).toLocaleString()}
            </span>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onBackToExam}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-100 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Exam Hub
            </button>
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
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Top Action & Score Summary Header */}
      <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-[#FACC15] text-[#0F172A] text-[11px] font-black uppercase tracking-wider">
                Performance Autopsy
              </span>
              <span className="text-xs font-semibold text-slate-300">{examName}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              {test.title}
            </h1>
            <p className="text-xs text-slate-400">
              {displayName ? `Candidate: ${displayName} · ` : ''}
              Time Taken: <span className="font-mono text-slate-200">{formatDuration(result.durationSeconds)}</span>
              {' · '}
              {result.correctCount} Correct · {result.incorrectCount} Wrong · {result.skippedCount} Skipped
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {wrongOrSkippedCount > 0 && (
              <button
                type="button"
                onClick={onReattemptWrong}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold transition-colors cursor-pointer shadow-sm"
              >
                <Target className="w-4 h-4" />
                Re-Attempt {wrongOrSkippedCount} Mistakes
              </button>
            )}
            {mistakeVaultEnabled && (
              <button
                type="button"
                onClick={onOpenRevision}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold transition-colors cursor-pointer"
              >
                <BookMarked className="w-4 h-4 text-[#FACC15]" />
                Error Notebook
              </button>
            )}
            <button
              type="button"
              onClick={onRetake}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Re-Attempt Fresh
            </button>
          </div>
        </div>

        {/* Compact Score Highlight Bar with Slot-Drum Rolling Digits */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800">
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Final Score
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-[#FACC15] tabular-nums">
              <RollingNumber
                value={result.score}
                decimals={Number.isInteger(result.score) ? 0 : 2}
              />
              <span className="text-sm font-semibold text-slate-400"> / {result.maxScore}</span>
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Accuracy
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-emerald-400 tabular-nums">
              <RollingNumber value={result.accuracyPct} suffix="%" />
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Percentile
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-white tabular-nums">
              <RollingNumber value={result.percentile} suffix="%" />
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Guess Leakage
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-red-400 tabular-nums">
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
          <div className="rounded-2xl bg-amber-400/10 border border-[#FACC15]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-amber-100">
              Sign in to permanently sync your Error Notebook, Progress Graphs, and Saved Revision Notes.
            </p>
            <button
              type="button"
              onClick={onSignInToSave}
              className="px-3.5 py-1.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
            >
              Sign In to Sync
            </button>
          </div>
        )}
      </section>

      {/* Focused Lazy-Loaded Performance Autopsy Tabs with Sliding Spring Pill */}
      <nav
        aria-label="Performance Autopsy Tabs"
        className={`grid grid-cols-2 ${
          leaderboardEnabled ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
        } gap-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800`}
      >
        {(
          [
            { id: 'score' as const, label: '1. Score & Leakage', icon: Activity },
            { id: 'traps' as const, label: '2. Time & Traps', icon: Clock, badge: timeSinkCount },
            { id: 'solutions' as const, label: '3. Solutions & Notes', icon: BookMarked },
            ...(leaderboardEnabled
              ? [{ id: 'leaderboard' as const, label: '4. Test Leaderboard', icon: Trophy }]
              : []),
          ]
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          const Icon = tab.icon;
          return (
            <motion.button
              key={tab.id}
              type="button"
              whileHover={TACTILE_HOVER}
              whileTap={TACTILE_TAP}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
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
              <Icon className="relative z-10 w-4 h-4 shrink-0" />
              <span className="relative z-10 truncate">{tab.label}</span>
              {tab.badge && tab.badge > 0 ? (
                <span className="relative z-10 px-1.5 py-0.5 rounded-md bg-red-500 text-white text-[10px] font-mono">
                  {tab.badge}
                </span>
              ) : null}
            </motion.button>
          );
        })}
      </nav>

      {/* Active Tab Content (Lazy-Loaded) */}
      <Suspense
        fallback={<BreathingVaultLoader compact label="Loading Performance Autopsy module..." />}
      >
        {activeTab === 'score' && (
          <AutopsyScoreTab test={test} result={result} domain={domain} />
        )}
        {activeTab === 'traps' && <AutopsyTimeTrapsTab test={test} result={result} />}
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
        {activeTab === 'leaderboard' && (
          <AutopsyLeaderboardTab
            test={test}
            result={result}
            userId={userId}
            displayName={displayName}
            isGuest={isGuest}
            onSignInToSave={onSignInToSave}
          />
        )}
      </Suspense>

      {/* Post-Test Feedback & Comments */}
      <TestCommentsSection
        scopeType="test"
        scopeId={test.id}
        scopeTitle={test.title}
        user={user ?? null}
        profile={profile ?? null}
        heading="Share Your Feedback on This Test"
        subtitle="Rate the paper quality, share feedback, or report any question issue for our team."
        showRatingPicker
        onSignIn={onSignInToSave}
        onOpenLegal={onOpenLegal}
      />

      {/* Next Recommended Test Strip */}
      {nextRecommendedTest && onStartNextTest && (
        <section className="rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0F172A] text-[#FACC15] flex items-center justify-center shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-[#FACC15]">
                Keep Your Momentum Going
              </p>
              <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                Next Up: {nextRecommendedTest.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onStartNextTest(nextRecommendedTest)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold transition-colors cursor-pointer"
          >
            <Trophy className="w-4 h-4" />
            Attempt Next Paper
            <ArrowRight className="w-4 h-4" />
          </button>
        </section>
      )}
    </div>
  );
}
