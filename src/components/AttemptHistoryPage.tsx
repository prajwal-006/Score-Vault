import { useMemo } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Flame,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatDateShort,
  type MockTest,
  type TestAttempt,
  type UpscTreeNode,
} from '../types/platform';

interface AttemptHistoryPageProps {
  user: User | null;
  attempts: TestAttempt[];
  tests: MockTest[];
  upscNodes?: UpscTreeNode[];
  onSignIn: () => void;
  onStartTest: (test: MockTest) => void;
  onStartUpscTest?: (node: UpscTreeNode) => void;
  onBrowseExams: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function computeStudyStreakDays(attempts: TestAttempt[]): number {
  const dayKeys = new Set<string>();
  attempts.forEach((a) => {
    const d = a.completedAt?.toDate?.();
    if (!d) return;
    dayKeys.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
  });
  if (dayKeys.size === 0) return 0;

  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);

  // Allow streak to start from today or yesterday
  const todayKey = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
  if (!dayKeys.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (true) {
    const key = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
    if (!dayKeys.has(key)) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function AttemptHistoryPage({
  user,
  attempts,
  tests,
  upscNodes = [],
  onSignIn,
  onStartTest,
  onStartUpscTest,
  onBrowseExams,
}: AttemptHistoryPageProps) {
  const trendData = useMemo(() => {
    return [...attempts]
      .reverse()
      .slice(-12)
      .map((a, idx) => ({
        label: `#${idx + 1}`,
        testTitle: a.testTitle,
        accuracy: a.accuracyPct,
        percentile: a.percentile,
        scorePct: a.maxScore > 0 ? Math.max(0, Math.round((a.score / a.maxScore) * 100)) : 0,
      }));
  }, [attempts]);

  const examMastery = useMemo(() => {
    const map = new Map<
      string,
      { examName: string; count: number; totalAcc: number; totalPct: number }
    >();
    attempts.forEach((a) => {
      const entry = map.get(a.examName) ?? {
        examName: a.examName,
        count: 0,
        totalAcc: 0,
        totalPct: 0,
      };
      entry.count += 1;
      entry.totalAcc += a.accuracyPct;
      entry.totalPct += a.maxScore > 0 ? Math.max(0, (a.score / a.maxScore) * 100) : 0;
      map.set(a.examName, entry);
    });
    return Array.from(map.values()).map((e) => ({
      examName: e.examName,
      attempts: e.count,
      avgAccuracy: Math.round(e.totalAcc / e.count),
      avgScorePct: Math.round(e.totalPct / e.count),
    }));
  }, [attempts]);

  // 12-week (84-day) Study Activity Heatmap Data
  const heatmapDays = useMemo(() => {
    const countByDate = new Map<string, { tests: number; questions: number }>();
    attempts.forEach((a) => {
      const d = a.completedAt?.toDate?.();
      if (!d) return;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const prev = countByDate.get(key) ?? { tests: 0, questions: 0 };
      prev.tests += 1;
      prev.questions += a.correctCount + a.incorrectCount;
      countByDate.set(key, prev);
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days: Array<{ key: string; label: string; tests: number; questions: number }> = [];
    for (let i = 83; i >= 0; i -= 1) {
      const dt = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      const info = countByDate.get(key) ?? { tests: 0, questions: 0 };
      days.push({
        key,
        label: dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
        tests: info.tests,
        questions: info.questions,
      });
    }
    return days;
  }, [attempts]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-4">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Sign in to track your progress
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Every mock test score, study streak, accuracy curve, and percentile is saved
            automatically in your Google account.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
          >
            Sign in with Google
          </button>
        </div>
      </div>
    );
  }

  const total = attempts.length;
  const avgAcc =
    total > 0
      ? Number((attempts.reduce((sum, a) => sum + a.accuracyPct, 0) / total).toFixed(1))
      : 0;
  const bestPercentile =
    total > 0 ? Number(Math.max(...attempts.map((a) => a.percentile)).toFixed(1)) : 0;
  const totalQuestionsSolved = attempts.reduce(
    (sum, a) => sum + a.correctCount + a.incorrectCount,
    0
  );
  const streakDays = computeStudyStreakDays(attempts);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-slate-900 dark:text-white">
          Performance Analytics &amp; History
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Track your study streak, score progression curves, exam-wise mastery, and attempt logs.
        </p>
      </div>

      {/* 4-Column Streak & Readiness KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-[#D97706]" />
            Active Study Streak
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {streakDays} {streakDays === 1 ? 'Day' : 'Days'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Tests · Questions Solved</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {total} · {totalQuestionsSolved} Qs
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Average Accuracy</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {total > 0 ? `${avgAcc}%` : '—'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Peak Percentile</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#059669] dark:text-emerald-400 tabular-nums">
            {total > 0 ? `${bestPercentile}%ile` : '—'}
          </p>
        </div>
      </section>

      {/* 12-Week Study Consistency Heatmap & Achievement Milestones */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" />
                12-Week Study Consistency Heatmap
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Daily mock tests and questions practiced over the past 84 days
              </p>
            </div>
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Less</span>
              <span className="w-3 h-3 rounded-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
              <span className="w-3 h-3 rounded-xs bg-blue-200 dark:bg-blue-900" />
              <span className="w-3 h-3 rounded-xs bg-[#2563EB]" />
              <span className="w-3 h-3 rounded-xs bg-[#1E3A8A] dark:bg-blue-400" />
              <span>More</span>
            </div>
          </div>

          <div className="grid grid-cols-12 sm:grid-cols-14 gap-1.5">
            {heatmapDays.map((day) => {
              let tone = 'bg-slate-100 dark:bg-slate-800 border-slate-200/70 dark:border-slate-700';
              if (day.tests >= 3 || day.questions >= 40) {
                tone = 'bg-[#1E3A8A] border-[#1E3A8A] dark:bg-blue-400 dark:border-blue-400';
              } else if (day.tests === 2 || day.questions >= 15) {
                tone = 'bg-[#2563EB] border-[#2563EB]';
              } else if (day.tests >= 1) {
                tone = 'bg-blue-200 border-blue-300 dark:bg-blue-900 dark:border-blue-700';
              }
              return (
                <div
                  key={day.key}
                  title={`${day.label}: ${day.tests} test(s), ${day.questions} Qs`}
                  className={`aspect-square rounded-[3px] border transition-colors ${tone}`}
                />
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-[#D97706]" />
                Learner Milestones
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Unlocked automatically from mock attempts
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {[
              {
                title: 'First Mock Done',
                detail: 'Complete 1st test',
                unlocked: total >= 1,
              },
              {
                title: 'Accuracy Ace',
                detail: 'Score 80%+ accuracy',
                unlocked: attempts.some((a) => a.accuracyPct >= 80),
              },
              {
                title: 'Top 10% Ranker',
                detail: 'Hit 90+ percentile',
                unlocked: bestPercentile >= 90,
              },
              {
                title: '3-Day Streak',
                detail: 'Practice 3 days in a row',
                unlocked: streakDays >= 3,
              },
              {
                title: '50+ Qs Solved',
                detail: 'Answer 50 questions',
                unlocked: totalQuestionsSolved >= 50,
              },
              {
                title: 'Mock Veteran',
                detail: 'Complete 5+ mock tests',
                unlocked: total >= 5,
              },
            ].map((badge) => (
              <div
                key={badge.title}
                className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                  badge.unlocked
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 text-slate-900 dark:text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 text-slate-400 dark:text-slate-500'
                }`}
              >
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    badge.unlocked
                      ? 'text-[#059669] dark:text-emerald-400'
                      : 'text-slate-300 dark:text-slate-600'
                  }`}
                />
                <div className="min-w-0">
                  <p className="font-semibold truncate">{badge.title}</p>
                  <p className="text-[11px] opacity-80 truncate">{badge.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Progress Trend Chart + Exam-Wise Mastery */}
      {attempts.length >= 2 && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Accuracy &amp; Percentile Trend
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Progression across your last {trendData.length} mock test submissions
                </p>
              </div>
              <TrendingUp className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" />
            </div>

            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 10, right: 14, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="accGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1D4ED8" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#1D4ED8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    unit="%"
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="accuracy"
                    name="Accuracy %"
                    stroke="#1D4ED8"
                    strokeWidth={2}
                    fill="url(#accGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="percentile"
                    name="Percentile"
                    stroke="#059669"
                    strokeWidth={2}
                    fill="none"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">Exam-Wise Mastery</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Average accuracy by exam track
              </p>
            </div>
            <div className="space-y-4">
              {examMastery.map((em) => (
                <div key={em.examName} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {em.examName}
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-400 tabular-nums shrink-0">
                      {em.avgAccuracy}% · {em.attempts} test(s)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-[#1D4ED8] dark:bg-blue-400 rounded-full"
                      style={{ width: `${Math.max(4, Math.min(100, em.avgAccuracy))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Attempt Table */}
      {attempts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            No test attempts logged yet
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Complete a Free Sample or Full-Length mock test to see your performance history and
            accuracy curves here.
          </p>
          <button
            type="button"
            onClick={onBrowseExams}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
          >
            Browse Exams
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/50">
              <tr>
                <th className="py-3 px-5 font-medium">Test &amp; Exam</th>
                <th className="py-3 px-5 font-medium">Mode</th>
                <th className="py-3 px-5 font-medium">Score</th>
                <th className="py-3 px-5 font-medium">Accuracy</th>
                <th className="py-3 px-5 font-medium">Percentile</th>
                <th className="py-3 px-5 font-medium">Time</th>
                <th className="py-3 px-5 font-medium">Date</th>
                <th className="py-3 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {attempts.map((a) => {
                const matchingTest = tests.find((t) => t.id === a.testId);
                const matchingTreeNode = !matchingTest
                  ? upscNodes.find((n) => n.nodeType === 'test' && n.id === a.testId)
                  : undefined;
                return (
                  <tr key={a.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 px-5">
                      <p className="font-semibold text-slate-900 dark:text-white">{a.testTitle}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{a.examName}</p>
                    </td>
                    <td className="py-3.5 px-5 text-xs text-slate-600 dark:text-slate-400 capitalize">
                      {a.mode}
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {a.score} / {a.maxScore}
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {a.accuracyPct}%
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums font-semibold text-[#1D4ED8] dark:text-blue-400">
                      {a.percentile}%ile
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                      {formatDuration(a.durationSeconds)}
                    </td>
                    <td className="py-3.5 px-5 font-mono tabular-nums text-xs text-slate-600 dark:text-slate-400">
                      {formatDateShort(a.completedAt)}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      {matchingTest ? (
                        <button
                          type="button"
                          onClick={() => onStartTest(matchingTest)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#1E40AF] dark:hover:text-blue-300 cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Retake
                        </button>
                      ) : matchingTreeNode && onStartUpscTest ? (
                        <button
                          type="button"
                          onClick={() => onStartUpscTest(matchingTreeNode)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400 hover:text-[#1E40AF] dark:hover:text-blue-300 cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Retake
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onBrowseExams}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Browse Exams
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
