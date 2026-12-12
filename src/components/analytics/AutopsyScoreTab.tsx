import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { ConfidenceBucketStats, GradedResult, MockTest } from '../../types/platform';

interface AutopsyScoreTabProps {
  test: MockTest;
  result: GradedResult;
  domain: string;
}

function computeFallbackAutopsy(result: GradedResult) {
  let guessWrong = 0;
  const buckets: Record<
    'sure' | 'fifty_fifty' | 'guess' | 'untagged',
    { attempted: number; correct: number; incorrect: number }
  > = {
    sure: { attempted: 0, correct: 0, incorrect: 0 },
    fifty_fifty: { attempted: 0, correct: 0, incorrect: 0 },
    guess: { attempted: 0, correct: 0, incorrect: 0 },
    untagged: { attempted: 0, correct: 0, incorrect: 0 },
  };

  result.solutions.forEach((sol) => {
    if (sol.outcome === 'skipped') return;
    const key = sol.confidenceTag ?? 'untagged';
    buckets[key].attempted += 1;
    if (sol.outcome === 'correct') {
      buckets[key].correct += 1;
    } else {
      buckets[key].incorrect += 1;
      if (key === 'guess') guessWrong += 1;
    }
  });

  const negativeLeakage =
    result.negativeLeakage ?? Number((guessWrong * result.negativeMarks).toFixed(2));
  const disciplinedScore =
    result.disciplinedScore ?? Number((result.score + negativeLeakage).toFixed(2));
  const confidenceStats: ConfidenceBucketStats[] =
    result.confidenceStats ??
    (
      [
        { tag: 'sure' as const, label: '100% Sure' },
        { tag: 'fifty_fifty' as const, label: '50:50 Logic' },
        { tag: 'guess' as const, label: 'Guess' },
        { tag: 'untagged' as const, label: 'Untagged' },
      ]
    ).map((m) => {
      const b = buckets[m.tag];
      const acc = b.attempted > 0 ? Number(((b.correct / b.attempted) * 100).toFixed(1)) : 0;
      const net = Number(
        (b.correct * result.positiveMarks - b.incorrect * result.negativeMarks).toFixed(2)
      );
      return {
        tag: m.tag,
        label: m.label,
        attempted: b.attempted,
        correct: b.correct,
        incorrect: b.incorrect,
        accuracyPct: acc,
        netMarks: net,
      };
    });

  return {
    negativeLeakage,
    disciplinedScore,
    guessWrongCount: result.guessWrongCount ?? guessWrong,
    confidenceStats,
  };
}

export default function AutopsyScoreTab({ test, result }: AutopsyScoreTabProps) {
  const { negativeLeakage, disciplinedScore, guessWrongCount, confidenceStats } =
    computeFallbackAutopsy(result);

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Actual Score</p>
          <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {result.score}
            <span className="text-sm font-medium text-slate-400">/{result.maxScore}</span>
          </p>
          <p
            className={`mt-1.5 text-xs font-bold inline-flex items-center gap-1 ${
              result.clearedCutoff
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-700 dark:text-[#FACC15]'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            {result.clearedCutoff
              ? `Cleared Cutoff (${result.expectedCutoff})`
              : `Cutoff Target: ${result.expectedCutoff}`}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Accuracy</p>
          <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {result.accuracyPct}%
          </p>
          <p className="mt-1.5 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {result.correctCount}✓ · {result.incorrectCount}✗ · {result.skippedCount} skipped
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Percentile &amp; Rank</p>
          <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {result.percentile}%ile
          </p>
          <p className="mt-1.5 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            Rank #{result.rank} of {result.totalCandidates}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Avg Pace / Question</p>
          <p className="mt-1 font-mono text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {result.avgTimePerQuestion}s
          </p>
          <p className="mt-1.5 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            Topper pace: {result.topperAvgTimePerQuestion}s
          </p>
        </div>
      </section>

      {/* Negative-Mark Leakage Meter Card */}
      <section className="rounded-2xl border-2 border-[#0F172A] dark:border-[#FACC15]/50 bg-[#0F172A] text-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-[#FACC15] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              Negative-Mark Leakage Meter
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold">
              Actual Score vs. Disciplined Score
            </h2>
            <p className="text-xs text-slate-300 max-w-xl">
              Measures how many marks you leaked by attempting wild guesses that went wrong under
              UPSC&apos;s -{result.negativeMarks} penalty.
            </p>
          </div>

          <div className="px-4 py-2.5 rounded-xl bg-white/10 border border-white/15 text-right font-mono">
            <p className="text-[11px] text-slate-300 uppercase">Marks Leaked on Guesses</p>
            <p
              className={`text-xl font-extrabold tabular-nums ${
                negativeLeakage > 0 ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {negativeLeakage > 0 ? `-${negativeLeakage}` : '0.00'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl bg-white/5 border border-white/10 p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-300">Actual Net Score</p>
              <p className="font-mono text-2xl font-extrabold tabular-nums mt-0.5">
                {result.score} / {result.maxScore}
              </p>
            </div>
            <TrendingUp className="w-6 h-6 text-slate-400" />
          </div>

          <div className="rounded-xl bg-[#FACC15]/15 border border-[#FACC15]/40 p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-[#FACC15] font-semibold">
                Disciplined Score (If {guessWrongCount} Wrong Guesses Skipped)
              </p>
              <p className="font-mono text-2xl font-extrabold text-[#FACC15] tabular-nums mt-0.5">
                {disciplinedScore} / {result.maxScore}
              </p>
            </div>
            <ShieldCheck className="w-6 h-6 text-[#FACC15]" />
          </div>
        </div>
      </section>

      {/* Accuracy-by-Confidence Breakdown */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div>
          <h3 className="text-base font-bold text-[#0F172A] dark:text-white">
            Accuracy by Confidence Calibration
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track whether your &quot;100% Sure&quot; instincts stay above 85% and whether your
            &quot;50:50 Logic&quot; earns positive net marks.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {confidenceStats.map((bucket) => {
            const tone =
              bucket.tag === 'sure'
                ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                : bucket.tag === 'fifty_fifty'
                ? 'border-amber-200 dark:border-amber-800/60 bg-[#FEFCE8] dark:bg-amber-950/20'
                : bucket.tag === 'guess'
                ? 'border-red-200 dark:border-red-800/60 bg-red-50/40 dark:bg-red-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50';
            return (
              <div key={bucket.tag} className={`rounded-xl border p-4 space-y-2.5 ${tone}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                    {bucket.label}
                  </span>
                  <span className="font-mono text-xs font-bold tabular-nums text-[#0F172A] dark:text-slate-200">
                    {bucket.accuracyPct}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      bucket.tag === 'sure'
                        ? 'bg-emerald-500'
                        : bucket.tag === 'fifty_fifty'
                        ? 'bg-[#EAB308]'
                        : bucket.tag === 'guess'
                        ? 'bg-red-500'
                        : 'bg-slate-500'
                    }`}
                    style={{ width: `${Math.min(100, bucket.accuracyPct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                  <span>
                    {bucket.correct}/{bucket.attempted} right
                  </span>
                  <span
                    className={`font-bold ${
                      bucket.netMarks >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {bucket.netMarks >= 0 ? `+${bucket.netMarks}` : bucket.netMarks}m
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
