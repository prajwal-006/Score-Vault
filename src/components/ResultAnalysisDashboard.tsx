import { lazy, Suspense, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Clock,
  Flame,
  Loader2,
  RotateCcw,
  Sparkles,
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

const AutopsyScoreTab = lazy(() => import('./analytics/AutopsyScoreTab'));
const AutopsyTimeTrapsTab = lazy(() => import('./analytics/AutopsyTimeTrapsTab'));
const AutopsySolutionsTwinsTab = lazy(() => import('./analytics/AutopsySolutionsTwinsTab'));
const AutopsyLeaderboardTab = lazy(() => import('./analytics/AutopsyLeaderboardTab'));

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
  profile,
  displayName,
  userId,
  nextRecommendedTest,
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
}: ResultAnalysisDashboardProps) {
  const [activeTab, setActiveTab] = useState<AutopsyTab>('score');

  const wrongOrSkippedCount = result.incorrectCount + result.skippedCount;
  const guessWrongCount =
    result.guessWrongCount ??
    result.solutions.filter((s) => s.outcome === 'incorrect' && s.confidenceTag === 'guess').length;
  const timeSinkCount =
    result.timeSinkTraps?.length ??
    result.solutions.filter((s) => s.outcome === 'incorrect' && s.timeSpentSeconds > 90).length;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Top Action & Score Summary Header */}
      <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <button
              type="button"
              onClick={onBackToExam}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-300 hover:text-[#FACC15] transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Exams
            </button>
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
            <button
              type="button"
              onClick={onOpenRevision}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold transition-colors cursor-pointer"
            >
              <BookMarked className="w-4 h-4 text-[#FACC15]" />
              Error Notebook
            </button>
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

        {/* Compact Score Highlight Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800">
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Final Score
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-[#FACC15] tabular-nums">
              {result.score}
              <span className="text-sm font-semibold text-slate-400"> / {result.maxScore}</span>
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Accuracy
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-emerald-400 tabular-nums">
              {result.accuracyPct}%
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Percentile
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-white tabular-nums">
              {result.percentile}%
            </p>
          </div>
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Guess Leakage
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-red-400 tabular-nums">
              -{result.negativeLeakage ?? Number((guessWrongCount * result.negativeMarks).toFixed(2))}
            </p>
          </div>
        </div>

        {isGuest && (
          <div className="rounded-2xl bg-amber-400/10 border border-[#FACC15]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-amber-100">
              Sign in to permanently sync your Error Notebook, Progress Graphs, and AI Mistake-Twin drills.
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

      {/* 4 Focused Lazy-Loaded Performance Autopsy Tabs */}
      <nav
        aria-label="Performance Autopsy Tabs"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
      >
        <button
          type="button"
          onClick={() => setActiveTab('score')}
          className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
            activeTab === 'score'
              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
          }`}
        >
          <Activity className="w-4 h-4 shrink-0" />
          <span>1. Score &amp; Leakage</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('traps')}
          className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
            activeTab === 'traps'
              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
          }`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span>2. Time &amp; Traps</span>
          {timeSinkCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-red-500 text-white text-[10px] font-mono">
              {timeSinkCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('solutions')}
          className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
            activeTab === 'solutions'
              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>3. Solutions &amp; Mistake Twins</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('leaderboard')}
          className={`flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
            activeTab === 'leaderboard'
              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] shadow-sm'
              : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
          }`}
        >
          <Trophy className="w-4 h-4 shrink-0" />
          <span>4. Test Leaderboard</span>
        </button>
      </nav>

      {/* Active Tab Content (Lazy-Loaded) */}
      <Suspense
        fallback={
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 flex items-center justify-center gap-3 text-sm font-semibold text-slate-600 dark:text-slate-300">
            <Loader2 className="w-5 h-5 animate-spin text-[#EAB308]" />
            Loading Performance Autopsy module...
          </div>
        }
      >
        {activeTab === 'score' && (
          <AutopsyScoreTab test={test} result={result} domain={domain} />
        )}
        {activeTab === 'traps' && <AutopsyTimeTrapsTab result={result} />}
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
