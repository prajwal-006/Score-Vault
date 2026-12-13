import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  Layers,
  Timer,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import type { GradedResult, MockTest } from '../../types/platform';

interface AutopsyTimeTrapsTabProps {
  test?: MockTest;
  result: GradedResult;
}

type PaceQuadrant = 'fast_right' | 'slow_right' | 'fast_guess' | 'time_trap';

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

export default function AutopsyTimeTrapsTab({ test, result }: AutopsyTimeTrapsTabProps) {
  const idealTimeSec = useMemo(() => {
    const durationSec = Math.max(60, (test?.durationMinutes || 60) * 60);
    const totalQ = Math.max(1, result.solutions.length);
    return Math.max(25, Math.min(180, Math.round(durationSec / totalQ)));
  }, [test?.durationMinutes, result.solutions.length]);

  const fastRightCeiling = Math.round(idealTimeSec * 1.2);
  const timeTrapThreshold = Math.round(idealTimeSec * 1.8);

  const classified = useMemo(() => {
    return result.solutions.map((s, idx) => {
      const t = Math.max(0, Math.round(s.timeSpentSeconds || 0));
      let quadrant: PaceQuadrant;
      if (s.outcome === 'correct') {
        quadrant = t <= fastRightCeiling ? 'fast_right' : 'slow_right';
      } else {
        quadrant = t > timeTrapThreshold ? 'time_trap' : 'fast_guess';
      }
      return {
        questionNumber: idx + 1,
        questionId: s.id,
        topic: s.topic,
        prompt: s.prompt,
        timeSpentSeconds: t,
        outcome: s.outcome,
        quadrant,
        deltaSec: t - idealTimeSec,
        marksImpact:
          s.outcome === 'correct'
            ? `+${test?.positiveMarks ?? 2}`
            : s.outcome === 'incorrect'
            ? `-${Number(result.negativeMarks.toFixed(2))}`
            : '0',
      };
    });
  }, [result.solutions, result.negativeMarks, fastRightCeiling, timeTrapThreshold, idealTimeSec, test?.positiveMarks]);

  const counts = useMemo(() => {
    const map: Record<PaceQuadrant, typeof classified> = {
      fast_right: [],
      slow_right: [],
      fast_guess: [],
      time_trap: [],
    };
    classified.forEach((item) => {
      map[item.quadrant].push(item);
    });
    map.time_trap.sort((a, b) => b.timeSpentSeconds - a.timeSpentSeconds);
    map.slow_right.sort((a, b) => b.timeSpentSeconds - a.timeSpentSeconds);
    return map;
  }, [classified]);

  const [selectedQuadrant, setSelectedQuadrant] = useState<PaceQuadrant | 'all'>(() =>
    counts.time_trap.length > 0 ? 'time_trap' : 'all'
  );

  const totalTrapSeconds = counts.time_trap.reduce((acc, item) => acc + item.timeSpentSeconds, 0);
  const avgSecPerQuestion =
    classified.length > 0
      ? Math.round(classified.reduce((acc, item) => acc + item.timeSpentSeconds, 0) / classified.length)
      : 0;

  const visibleItems = useMemo(() => {
    if (selectedQuadrant === 'all') return classified;
    return counts[selectedQuadrant];
  }, [selectedQuadrant, classified, counts]);

  const sortedTopics = [...result.topicPerformance].sort((a, b) => a.accuracyPct - b.accuracyPct);

  const quadrantCards: Array<{
    id: PaceQuadrant;
    label: string;
    rule: string;
    count: number;
    icon: typeof Zap;
    tone: string;
    activeRing: string;
    badgeCls: string;
  }> = [
    {
      id: 'fast_right',
      label: 'Fast & Right',
      rule: `Correct · ≤ ${formatSec(fastRightCeiling)}`,
      count: counts.fast_right.length,
      icon: Zap,
      tone: 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200',
      activeRing: 'ring-2 ring-emerald-500 border-emerald-500',
      badgeCls: 'text-emerald-700 dark:text-emerald-300',
    },
    {
      id: 'slow_right',
      label: 'Slow & Right',
      rule: `Correct · > ${formatSec(fastRightCeiling)}`,
      count: counts.slow_right.length,
      icon: Timer,
      tone: 'border-sky-200 dark:border-sky-800/60 bg-sky-50/60 dark:bg-sky-950/20 text-sky-900 dark:text-sky-200',
      activeRing: 'ring-2 ring-sky-500 border-sky-500',
      badgeCls: 'text-sky-700 dark:text-sky-300',
    },
    {
      id: 'fast_guess',
      label: 'Fast Guess / Skip',
      rule: `Wrong/Skip · ≤ ${formatSec(timeTrapThreshold)}`,
      count: counts.fast_guess.length,
      icon: AlertTriangle,
      tone: 'border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200',
      activeRing: 'ring-2 ring-amber-500 border-amber-500',
      badgeCls: 'text-amber-800 dark:text-amber-300',
    },
    {
      id: 'time_trap',
      label: 'Time-Trap',
      rule: `Wrong/Skip · > ${formatSec(timeTrapThreshold)} (1.8× target)`,
      count: counts.time_trap.length,
      icon: AlertOctagon,
      tone: 'border-red-200 dark:border-red-800/60 bg-red-50/60 dark:bg-red-950/25 text-red-900 dark:text-red-200',
      activeRing: 'ring-2 ring-red-500 border-red-500',
      badgeCls: 'text-red-700 dark:text-red-300',
    },
  ];

  return (
    <div className="space-y-6">
      {/* 4-Quadrant Question-Pace Analyzer */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400 flex items-center gap-1.5">
              <AlertOctagon className="w-4 h-4" />
              Question-Pace &amp; Time-Trap Analyzer
            </p>
            <h2 className="font-display text-xl font-extrabold text-[#0F172A] dark:text-white">
              4-Quadrant Speed vs Accuracy Matrix
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Target pace for this paper is{' '}
              <strong className="font-mono tabular-nums text-[#0F172A] dark:text-white">
                {formatSec(idealTimeSec)} / question
              </strong>{' '}
              · Your average:{' '}
              <strong className="font-mono tabular-nums text-[#0F172A] dark:text-white">
                {formatSec(avgSecPerQuestion)}
              </strong>
              . Questions over{' '}
              <strong className="font-mono tabular-nums text-red-600 dark:text-red-400">
                {formatSec(timeTrapThreshold)}
              </strong>{' '}
              that ended wrong or skipped are flagged as Time-Traps.
            </p>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
            <span className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300 font-bold">
              {counts.time_trap.length} Time-Traps · {formatSec(totalTrapSeconds)} drained
            </span>
          </div>
        </div>

        {/* Interactive 4-Quadrant Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {quadrantCards.map((card) => {
            const Icon = card.icon;
            const isSelected = selectedQuadrant === card.id;
            const pct =
              classified.length > 0 ? Math.round((card.count / classified.length) * 100) : 0;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() =>
                  setSelectedQuadrant((prev) => (prev === card.id ? 'all' : card.id))
                }
                className={`text-left rounded-xl border p-4 transition-all cursor-pointer space-y-2 ${card.tone} ${
                  isSelected ? card.activeRing : 'hover:opacity-95'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                    <Icon className="w-4 h-4 shrink-0" />
                    {card.label}
                  </span>
                  <span className={`font-mono text-xs font-bold tabular-nums ${card.badgeCls}`}>
                    {pct}%
                  </span>
                </div>
                <p className="font-mono text-2xl font-black tabular-nums">{card.count}</p>
                <p className="text-[11px] opacity-80">{card.rule}</p>
              </button>
            );
          })}
        </div>

        {/* Filtered Quadrant Question Ledger */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-[#0F172A] dark:text-white">
              {selectedQuadrant === 'all'
                ? `All Questions Pace Log (${visibleItems.length})`
                : `${quadrantCards.find((q) => q.id === selectedQuadrant)?.label} (${visibleItems.length})`}
            </p>
            {selectedQuadrant !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedQuadrant('all')}
                className="text-xs font-bold text-[#4A7C59] dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Show all {classified.length} questions
              </button>
            )}
          </div>

          {visibleItems.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-5 flex items-center gap-3 text-sm text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>
                Zero questions in this quadrant. Strong exam-hall pacing discipline!
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleItems.slice(0, 24).map((item) => {
                const isTrap = item.quadrant === 'time_trap';
                const isFastRight = item.quadrant === 'fast_right';
                const isSlowRight = item.quadrant === 'slow_right';
                const statusLabel = isTrap
                  ? 'Time-Trap'
                  : isFastRight
                  ? 'Fast & Right'
                  : isSlowRight
                  ? 'Slow & Right'
                  : 'Fast Guess';

                return (
                  <div
                    key={item.questionId}
                    className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                      isTrap
                        ? 'border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold ${
                            isTrap
                              ? 'bg-red-600 text-white'
                              : isFastRight
                              ? 'bg-emerald-600 text-white'
                              : isSlowRight
                              ? 'bg-sky-600 text-white'
                              : 'bg-amber-600 text-white'
                          }`}
                        >
                          Q{item.questionNumber}
                        </span>
                        <span className="font-bold text-[#0F172A] dark:text-white truncate">
                          {item.topic}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          · {statusLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                        Your time:{' '}
                        <strong
                          className={
                            isTrap
                              ? 'text-red-700 dark:text-red-300'
                              : 'text-[#0F172A] dark:text-white'
                          }
                        >
                          {formatSec(item.timeSpentSeconds)}
                        </strong>{' '}
                        vs {formatSec(idealTimeSec)} target · Marks:{' '}
                        <strong>{item.marksImpact}</strong>
                      </p>
                    </div>
                    <Clock
                      className={`w-4 h-4 shrink-0 ${
                        isTrap ? 'text-red-500' : 'text-slate-400'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Subject-Wise Accuracy Bars */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#EAB308]" />
          <h3 className="text-base font-bold text-[#0F172A] dark:text-white">
            Subject-Wise Accuracy Breakdown
          </h3>
        </div>

        <div className="space-y-3.5">
          {sortedTopics.map((topic) => {
            const barColor =
              topic.accuracyPct >= 75
                ? 'bg-emerald-500'
                : topic.accuracyPct >= 50
                ? 'bg-[#EAB308]'
                : 'bg-red-500';
            return (
              <div key={topic.topic} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0F172A] dark:text-white">{topic.topic}</span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    <strong className="text-[#0F172A] dark:text-white">{topic.accuracyPct}%</strong>{' '}
                    ({topic.correct}✓ / {topic.incorrect}✗ / {topic.skipped} skip)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${Math.max(3, Math.min(100, topic.accuracyPct))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

