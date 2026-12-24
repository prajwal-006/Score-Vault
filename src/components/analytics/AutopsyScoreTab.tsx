import { AlertTriangle, Award, ShieldCheck, TrendingUp } from 'lucide-react';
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

  const peerMax = Math.max(1, result.maxScore || 1);
  const peerAvg = Math.max(
    0,
    Math.min(peerMax, result.averageScore || test.benchmarkAvgScore || Math.round(peerMax * 0.46))
  );
  const peerTop10 = Math.max(
    peerAvg,
    Math.min(peerMax, result.topperScore || test.benchmarkTopperScore || Math.round(peerMax * 0.78))
  );
  const peerTotal = Math.max(1, result.totalCandidates || 100);
  const peerRank = Math.max(
    1,
    Math.min(
      peerTotal,
      result.rank || Math.max(1, Math.round(((100 - (result.percentile || 0)) / 100) * peerTotal))
    )
  );
  const yourMarkerPct = Math.max(2, Math.min(98, (Math.max(0, result.score) / peerMax) * 100));
  const avgMarkerPct = Math.max(2, Math.min(98, (peerAvg / peerMax) * 100));
  const top10MarkerPct = Math.max(2, Math.min(98, (peerTop10 / peerMax) * 100));
  const activeConfidenceBuckets = confidenceStats.filter((b) => b.attempted > 0);

  return (
    <div className="space-y-4">
      {/* Compact Key Verdict Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] font-bold text-slate-500">Cutoff Status</p>
          <p
            className={`mt-1 text-sm font-extrabold inline-flex items-center gap-1 ${
              result.clearedCutoff
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-700 dark:text-[#FACC15]'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            {result.clearedCutoff ? 'Cleared' : 'Below Cutoff'}
          </p>
          <p className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
            Target: {result.expectedCutoff}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] font-bold text-slate-500">Rank</p>
          <p className="mt-1 font-mono text-lg font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            #{peerRank.toLocaleString('en-IN')}
          </p>
          <p className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
            of {peerTotal.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] font-bold text-slate-500">Avg Pace / Q</p>
          <p className="mt-1 font-mono text-lg font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {result.avgTimePerQuestion}s
          </p>
          <p className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
            Topper: {result.topperAvgTimePerQuestion}s
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-[11px] font-bold text-slate-500">Marks Breakdown</p>
          <p className="mt-1 font-mono text-sm font-extrabold tabular-nums">
            <span className="text-emerald-600 dark:text-emerald-400">
              +{Number((result.correctCount * result.positiveMarks).toFixed(2))}
            </span>
            <span className="text-slate-400 mx-1">/</span>
            <span className="text-red-600 dark:text-red-400">
              -{Number((result.incorrectCount * result.negativeMarks).toFixed(2))}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] font-mono text-slate-500 tabular-nums">
            +{result.positiveMarks} / -{result.negativeMarks} scheme
          </p>
        </div>
      </section>

      {/* Peer Benchmark Bar */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-extrabold text-[#0F172A] dark:text-white">Peer Comparison</span>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-[11px]">
            <span>You: <strong>{result.score}</strong></span>
            <span className="text-slate-500">Avg: <strong>{peerAvg}</strong></span>
            <span className="text-emerald-700 dark:text-emerald-400">Top 10%: <strong>{peerTop10}</strong></span>
          </div>
        </div>
        <div className="relative h-2.5 rounded-full bg-gradient-to-r from-slate-200 via-blue-200/80 to-emerald-300/80 dark:from-slate-800 dark:via-blue-900/60 dark:to-emerald-800/70">
          <span
            style={{ left: `${avgMarkerPct}%` }}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-4 rounded-full bg-slate-500 dark:bg-slate-400"
          />
          <span
            style={{ left: `${top10MarkerPct}%` }}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-4 rounded-full bg-emerald-600 dark:bg-emerald-400"
          />
          <span
            style={{ left: `${yourMarkerPct}%` }}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-[#0F172A] dark:bg-[#FACC15] border-2 border-white dark:border-slate-950 shadow-sm"
          />
        </div>
      </section>

      {/* Compact Actual vs Disciplined Score */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-slate-500">Actual Score</p>
            <p className="font-mono text-xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
              {result.score} / {result.maxScore}
            </p>
          </div>
          <TrendingUp className="w-5 h-5 text-slate-400" />
        </div>

        <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-700/50 p-3.5 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-amber-800 dark:text-[#FACC15] inline-flex items-center gap-1">
              {negativeLeakage > 0 ? <AlertTriangle className="w-3.5 h-3.5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              Without {guessWrongCount} Wrong Guess{guessWrongCount === 1 ? '' : 'es'}
            </p>
            <p className="font-mono text-xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
              {disciplinedScore} / {result.maxScore}
              {negativeLeakage > 0 && (
                <span className="ml-2 text-xs font-bold text-red-600 dark:text-red-400">
                  (-{negativeLeakage})
                </span>
              )}
            </p>
          </div>
          <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-[#FACC15]" />
        </div>
      </section>

      {/* Confidence Calibration (only rendered when tags exist) */}
      {activeConfidenceBuckets.length > 0 && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Confidence Accuracy
          </h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {activeConfidenceBuckets.map((bucket) => (
              <div
                key={bucket.tag}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-[#0F172A] dark:text-white">{bucket.label}</span>
                  <span className="font-mono tabular-nums">{bucket.accuracyPct}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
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
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
                  <span>{bucket.correct}/{bucket.attempted}</span>
                  <span
                    className={
                      bucket.netMarks >= 0
                        ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                        : 'text-red-600 dark:text-red-400 font-bold'
                    }
                  >
                    {bucket.netMarks >= 0 ? `+${bucket.netMarks}` : bucket.netMarks}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
