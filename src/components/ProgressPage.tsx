import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { motion } from 'motion/react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  Award,
  BarChart3,
  CheckCircle2,
  Compass,
  Edit3,
  Flame,
  PieChart as PieChartIcon,
  Save,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import { loadActiveRecallHistory } from '../lib/activeRecallService';
import { computeDailyCommitmentSnapshot } from '../lib/dailyCommitment';
import { computeGamificationProfile } from '../lib/gamification';
import {
  formatDateShort,
  type AppRoute,
  type SiteSettings,
  type TestAttempt,
} from '../types/platform';
import { RollingNumber, TAB_SPRING, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';

interface ProgressPageProps {
  user: User | null;
  attempts: TestAttempt[];
  siteSettings: SiteSettings;
  onNavigate: (route: AppRoute) => void;
  onSignIn: () => void;
}

type GraphType = 'trend' | 'exam_bar' | 'radar' | 'breakdown' | 'pace';
type TimeframeFilter = '7d' | '30d' | 'all';

interface StudyGoals {
  weeklyTestsTarget: number;
  targetAccuracyPct: number;
  weeklyRecallTarget: number;
}

const DEFAULT_GOALS: StudyGoals = {
  weeklyTestsTarget: 5,
  targetAccuracyPct: 75,
  weeklyRecallTarget: 7,
};

function loadStudyGoals(uid?: string | null): StudyGoals {
  try {
    const raw = localStorage.getItem(`sv_progress_goals_v1_${uid || 'guest'}`);
    if (!raw) return DEFAULT_GOALS;
    const parsed = JSON.parse(raw) as Partial<StudyGoals>;
    return {
      weeklyTestsTarget: Math.max(1, Math.min(50, Number(parsed.weeklyTestsTarget) || 5)),
      targetAccuracyPct: Math.max(30, Math.min(100, Number(parsed.targetAccuracyPct) || 75)),
      weeklyRecallTarget: Math.max(1, Math.min(50, Number(parsed.weeklyRecallTarget) || 7)),
    };
  } catch {
    return DEFAULT_GOALS;
  }
}

function saveStudyGoals(uid: string | null | undefined, goals: StudyGoals) {
  try {
    localStorage.setItem(`sv_progress_goals_v1_${uid || 'guest'}`, JSON.stringify(goals));
  } catch {
    // Ignore storage errors
  }
}

export default function ProgressPage({
  user,
  attempts,
  siteSettings,
  onNavigate,
  onSignIn,
}: ProgressPageProps) {
  const [graphType, setGraphType] = useState<GraphType>('trend');
  const [timeframe, setTimeframe] = useState<TimeframeFilter>('all');
  const [examFilter, setExamFilter] = useState<string>('all');
  const [goals, setGoals] = useState<StudyGoals>(() => loadStudyGoals(user?.uid));
  const [editingGoals, setEditingGoals] = useState(false);
  const [draftGoals, setDraftGoals] = useState<StudyGoals>(goals);

  const recallHistory = useMemo(() => loadActiveRecallHistory(user?.uid), [user?.uid]);

  const examOptions = useMemo(() => {
    const set = new Set<string>();
    attempts.forEach((a) => {
      if (a.examName) set.add(a.examName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [attempts]);

  const filteredAttempts = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      timeframe === '7d'
        ? now - 7 * 86400_000
        : timeframe === '30d'
        ? now - 30 * 86400_000
        : 0;
    return attempts.filter((a) => {
      if (examFilter !== 'all' && a.examName !== examFilter) return false;
      if (cutoffMs > 0 && a.completedAt) {
        if (a.completedAt.toMillis() < cutoffMs) return false;
      }
      return true;
    });
  }, [attempts, examFilter, timeframe]);

  const filteredRecall = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      timeframe === '7d'
        ? now - 7 * 86400_000
        : timeframe === '30d'
        ? now - 30 * 86400_000
        : 0;
    return recallHistory.filter((r) => (cutoffMs > 0 ? r.completedAtMs >= cutoffMs : true));
  }, [recallHistory, timeframe]);

  const gamification = useMemo(
    () => computeGamificationProfile(attempts, siteSettings),
    [attempts, siteSettings]
  );

  const commitment = useMemo(
    () => computeDailyCommitmentSnapshot(attempts, recallHistory, user?.uid),
    [attempts, recallHistory, user?.uid]
  );

  // Weekly progress vs Study Targets
  const weeklyStats = useMemo(() => {
    const weekAgo = Date.now() - 7 * 86400_000;
    const weekTests = attempts.filter(
      (a) => (a.completedAt ? a.completedAt.toMillis() >= weekAgo : false)
    ).length;
    const weekRecalls = recallHistory.filter((r) => r.completedAtMs >= weekAgo).length;
    const avgAcc =
      filteredAttempts.length > 0
        ? Math.round(
            filteredAttempts.reduce((sum, a) => sum + a.accuracyPct, 0) / filteredAttempts.length
          )
        : 0;
    const avgScorePct =
      filteredAttempts.length > 0
        ? Math.round(
            filteredAttempts.reduce(
              (sum, a) => sum + (a.maxScore > 0 ? (a.score / a.maxScore) * 100 : 0),
              0
            ) / filteredAttempts.length
          )
        : 0;
    const avgRecallScore =
      filteredRecall.length > 0
        ? Math.round(
            filteredRecall.reduce((sum, r) => sum + r.scorePct, 0) / filteredRecall.length
          )
        : 0;
    return { weekTests, weekRecalls, avgAcc, avgScorePct, avgRecallScore };
  }, [attempts, filteredAttempts, recallHistory, filteredRecall]);

  // Graph 1: Chronological Trend (Score %, Accuracy %, Percentile)
  const trendData = useMemo(() => {
    return [...filteredAttempts]
      .reverse()
      .slice(-24)
      .map((a, idx) => {
        const scorePct =
          a.maxScore > 0 ? Number(((a.score / a.maxScore) * 100).toFixed(1)) : 0;
        const dateLabel = a.completedAt ? formatDateShort(a.completedAt) : `#${idx + 1}`;
        return {
          name: `${dateLabel}`,
          testTitle: a.testTitle,
          scorePct: Math.max(0, scorePct),
          accuracyPct: a.accuracyPct,
          percentile: a.percentile,
        };
      });
  }, [filteredAttempts]);

  // Graph 2: Exam Comparison Bar Chart
  const examComparisonData = useMemo(() => {
    const map = new Map<
      string,
      { exam: string; tests: number; scoreSum: number; accSum: number }
    >();
    filteredAttempts.forEach((a) => {
      const key = a.examName || 'General';
      const cur = map.get(key) || { exam: key, tests: 0, scoreSum: 0, accSum: 0 };
      const scorePct = a.maxScore > 0 ? Math.max(0, (a.score / a.maxScore) * 100) : 0;
      cur.tests += 1;
      cur.scoreSum += scorePct;
      cur.accSum += a.accuracyPct;
      map.set(key, cur);
    });
    return Array.from(map.values()).map((entry) => ({
      exam: entry.exam.length > 18 ? `${entry.exam.slice(0, 17)}…` : entry.exam,
      fullExam: entry.exam,
      avgScorePct: Math.round(entry.scoreSum / entry.tests),
      avgAccuracyPct: Math.round(entry.accSum / entry.tests),
      attempts: entry.tests,
    }));
  }, [filteredAttempts]);

  // Graph 3: Competency Radar Chart
  const radarData = useMemo(() => {
    const totalQ = filteredAttempts.reduce(
      (s, a) => s + a.correctCount + a.incorrectCount + a.skippedCount,
      0
    );
    const totalAttempted = filteredAttempts.reduce(
      (s, a) => s + a.correctCount + a.incorrectCount,
      0
    );
    const completionRate = totalQ > 0 ? Math.round((totalAttempted / totalQ) * 100) : 0;
    const consistency = Math.min(100, Math.round((filteredAttempts.length / 10) * 100));
    const recallMastery =
      filteredRecall.length > 0
        ? weeklyStats.avgRecallScore
        : Math.min(100, recallHistory.length * 15);
    const speedDiscipline =
      filteredAttempts.length > 0
        ? Math.max(
            20,
            Math.min(
              100,
              Math.round(
                100 -
                  Math.abs(
                    55 -
                      filteredAttempts.reduce((s, a) => {
                        const q = Math.max(1, a.correctCount + a.incorrectCount + a.skippedCount);
                        return s + a.durationSeconds / q;
                      }, 0) /
                        filteredAttempts.length
                  )
              )
            )
          )
        : 0;

    return [
      { metric: 'Accuracy', score: weeklyStats.avgAcc, fullMark: 100 },
      { metric: 'Score %', score: weeklyStats.avgScorePct, fullMark: 100 },
      { metric: 'Attempt Rate', score: completionRate, fullMark: 100 },
      { metric: 'Consistency', score: consistency, fullMark: 100 },
      { metric: 'Active Recall', score: recallMastery, fullMark: 100 },
      { metric: 'Speed Pace', score: speedDiscipline, fullMark: 100 },
    ];
  }, [filteredAttempts, filteredRecall.length, recallHistory.length, weeklyStats]);

  // Graph 4: Question Outcome Mix & Active Recall Mix Donut
  const outcomeDonutData = useMemo(() => {
    const correct = filteredAttempts.reduce((s, a) => s + a.correctCount, 0);
    const incorrect = filteredAttempts.reduce((s, a) => s + a.incorrectCount, 0);
    const skipped = filteredAttempts.reduce((s, a) => s + a.skippedCount, 0);
    return [
      { name: 'Correct', value: correct, color: '#10B981' },
      { name: 'Incorrect', value: incorrect, color: '#EF4444' },
      { name: 'Skipped', value: skipped, color: '#94A3B8' },
    ].filter((d) => d.value > 0);
  }, [filteredAttempts]);

  const recallMixData = useMemo(() => {
    const labels: Record<string, { label: string; color: string }> = {
      crossword: { label: 'Crossword', color: '#EAB308' },
      puzzle: { label: 'Puzzles', color: '#0F172A' },
      match_pairs: { label: 'Match Pairs', color: '#0EA5E9' },
      flashcards: { label: 'Flashcards', color: '#10B981' },
      cloze: { label: 'Cloze Drills', color: '#8B5CF6' },
    };
    const counts = new Map<string, number>();
    filteredRecall.forEach((r) => {
      counts.set(r.gameType, (counts.get(r.gameType) || 0) + 1);
    });
    return Array.from(counts.entries()).map(([type, count]) => ({
      name: labels[type]?.label || type,
      value: count,
      color: labels[type]?.color || '#64748B',
    }));
  }, [filteredRecall]);

  // Graph 5: Pace (sec/Q) vs Accuracy %
  const paceData = useMemo(() => {
    return [...filteredAttempts]
      .reverse()
      .slice(-16)
      .map((a, idx) => {
        const qCount = Math.max(1, a.correctCount + a.incorrectCount + a.skippedCount);
        const secPerQ = Math.round(a.durationSeconds / qCount);
        return {
          name: a.completedAt ? formatDateShort(a.completedAt) : `#${idx + 1}`,
          testTitle: a.testTitle,
          secPerQ,
          accuracyPct: a.accuracyPct,
        };
      });
  }, [filteredAttempts]);

  const graphTabs: Array<{
    id: GraphType;
    label: string;
    subtitle: string;
    icon: typeof TrendingUp;
  }> = [
    {
      id: 'trend',
      label: 'Score & Percentile Trend',
      subtitle: 'Track score %, accuracy %, and percentile over time',
      icon: TrendingUp,
    },
    {
      id: 'exam_bar',
      label: 'Exam Comparison',
      subtitle: 'Compare average performance across exam tracks',
      icon: BarChart3,
    },
    {
      id: 'radar',
      label: 'Mastery Radar',
      subtitle: '6-axis balance of accuracy, speed, consistency & recall',
      icon: Compass,
    },
    {
      id: 'breakdown',
      label: 'Outcome & Recall Mix',
      subtitle: 'Correct vs. wrong ratio and Active Recall game distribution',
      icon: PieChartIcon,
    },
    {
      id: 'pace',
      label: 'Speed vs. Accuracy',
      subtitle: 'Average seconds per question plotted alongside accuracy',
      icon: Activity,
    },
  ];

  const handleSaveGoals = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: StudyGoals = {
      weeklyTestsTarget: Math.max(1, Math.min(50, Math.round(draftGoals.weeklyTestsTarget || 5))),
      targetAccuracyPct: Math.max(30, Math.min(100, Math.round(draftGoals.targetAccuracyPct || 75))),
      weeklyRecallTarget: Math.max(1, Math.min(50, Math.round(draftGoals.weeklyRecallTarget || 7))),
    };
    setGoals(cleaned);
    saveStudyGoals(user?.uid, cleaned);
    setEditingGoals(false);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-[#CA8A04] dark:text-[#FACC15]">
            Progress Studio
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white">
            Track &amp; Manage Your Preparation
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Switch between 5 interactive performance graphs, set weekly goals, and monitor Active Recall growth.
          </p>
        </div>
      </div>

      {!user && (
        <div className="rounded-2xl border border-amber-300 dark:border-[#FACC15]/40 bg-[#FEFCE8] dark:bg-slate-900 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-[#0F172A] dark:text-white">
              Sign in to sync your cloud mock attempts &amp; multi-device progress graphs
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Active Recall game scores played on this device appear here immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer whitespace-nowrap shrink-0"
          >
            Sign In Now
          </button>
        </div>
      )}

      {/* Top KPI + Weekly Study Targets Management */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: 4 Quick KPIs with Slot-Drum Rolling Digits */}
        <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Mocks Completed</p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
              <RollingNumber value={filteredAttempts.length} />
            </p>
            <p className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Streak: {commitment.streakDays}d · Best {commitment.longestStreakDays}d
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Avg Accuracy</p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
              <RollingNumber value={weeklyStats.avgAcc} suffix="%" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Target: {goals.targetAccuracyPct}%
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Avg Score %</p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#CA8A04] dark:text-[#FACC15] tabular-nums">
              <RollingNumber value={weeklyStats.avgScorePct} suffix="%" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Across selected filter
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Active Recall</p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
              <RollingNumber value={filteredRecall.length} />
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Avg recall: {weeklyStats.avgRecallScore}%
            </p>
          </div>
        </div>

        {/* Right: Editable Weekly Study Targets */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <Target className="w-4 h-4 text-[#EAB308]" />
              Weekly Study Targets
            </h2>
            <button
              type="button"
              onClick={() => {
                setDraftGoals(goals);
                setEditingGoals((v) => !v);
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#CA8A04] dark:text-[#FACC15] hover:underline cursor-pointer"
            >
              {editingGoals ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
              {editingGoals ? 'Cancel' : 'Edit Goals'}
            </button>
          </div>

          {editingGoals ? (
            <form onSubmit={handleSaveGoals} className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <label className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mocks/wk
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={draftGoals.weeklyTestsTarget}
                    onChange={(e) =>
                      setDraftGoals({ ...draftGoals, weeklyTestsTarget: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-white"
                  />
                </label>
                <label className="text-[11px] text-slate-500 dark:text-slate-400">
                  Acc % Goal
                  <input
                    type="number"
                    min={30}
                    max={100}
                    value={draftGoals.targetAccuracyPct}
                    onChange={(e) =>
                      setDraftGoals({ ...draftGoals, targetAccuracyPct: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-white"
                  />
                </label>
                <label className="text-[11px] text-slate-500 dark:text-slate-400">
                  Recall/wk
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={draftGoals.weeklyRecallTarget}
                    onChange={(e) =>
                      setDraftGoals({ ...draftGoals, weeklyRecallTarget: Number(e.target.value) })
                    }
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-[#0F172A] dark:text-white"
                  />
                </label>
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-bold cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Study Targets
              </button>
            </form>
          ) : (
            <div className="space-y-2.5 text-xs">
              <div>
                <div className="flex justify-between font-medium text-slate-700 dark:text-slate-300 mb-1">
                  <span>Weekly Mocks</span>
                  <span className="font-mono">
                    {weeklyStats.weekTests}/{goals.weeklyTestsTarget}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#0F172A] dark:bg-[#FACC15] rounded-full transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((weeklyStats.weekTests / goals.weeklyTestsTarget) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between font-medium text-slate-700 dark:text-slate-300 mb-1">
                  <span>Weekly Active Recall Games</span>
                  <span className="font-mono">
                    {weeklyStats.weekRecalls}/{goals.weeklyRecallTarget}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((weeklyStats.weekRecalls / goals.weeklyRecallTarget) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 30-Day Daily Discipline Ledger (Test Series + Active Recall) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-white inline-flex items-center gap-2">
              <Flame className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
              <span>30-Day Daily Discipline</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every day you show up for Mock Tests and Active Recall builds exam-day reliability.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
            <span className="font-bold text-[#0F172A] dark:text-white">
              {commitment.activeDaysLast30}/30 Active ({commitment.consistencyPct30}%)
            </span>
            <span aria-hidden="true">·</span>
            <span>{commitment.bothDoneDaysLast30} Full-Routine Days</span>
          </div>
        </div>

        <div className="grid grid-cols-10 sm:grid-cols-15 lg:grid-cols-30 gap-1 sm:gap-1.5">
          {commitment.last30Days.map((day) => {
            const tileStyle =
              day.status === 'both'
                ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                : day.status === 'test_only'
                ? 'bg-[#FEF08A] dark:bg-amber-500/30 text-[#0F172A] dark:text-[#FACC15] border-amber-300 dark:border-[#FACC15]/50'
                : day.status === 'recall_only'
                ? 'bg-emerald-100 dark:bg-emerald-500/25 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                : day.isToday
                ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border-dashed border-[#0F172A] dark:border-[#FACC15]'
                : 'bg-slate-50 dark:bg-slate-800/60 text-slate-400 border-slate-200 dark:border-slate-700/80';

            const tip =
              day.status === 'both'
                ? `${day.dateKey}: ${day.testsCount} test + ${day.recallsCount} recall`
                : day.status === 'test_only'
                ? `${day.dateKey}: ${day.testsCount} test`
                : day.status === 'recall_only'
                ? `${day.dateKey}: ${day.recallsCount} active recall`
                : day.isToday
                ? `${day.dateKey} (Today): Pending`
                : `${day.dateKey}: Missed`;

            return (
              <div
                key={day.dateKey}
                title={tip}
                className={`h-8 rounded-lg border flex items-center justify-center font-mono text-[10px] font-bold tabular-nums ${tileStyle}`}
              >
                {day.dayNumber}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-[#0F172A] dark:bg-[#FACC15] inline-block" />
              Test + Recall
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-[#FEF08A] dark:bg-amber-500/30 border border-amber-300 dark:border-[#FACC15]/50 inline-block" />
              Test Only
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-emerald-100 dark:bg-emerald-500/25 border border-emerald-300 dark:border-emerald-500/40 inline-block" />
              Recall Only
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 inline-block" />
              Missed
            </span>
          </div>

          {!commitment.allTodayDone && (
            <div className="flex items-center gap-3">
              {!commitment.testGoalDone && (
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'home' })}
                  className="font-bold text-[#0F172A] dark:text-[#FACC15] hover:underline cursor-pointer"
                >
                  Take Today&apos;s Test →
                </button>
              )}
              {!commitment.recallGoalDone && (
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'active_recall' })}
                  className="font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Do Active Recall →
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Interactive Graph Switcher + Filters */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          {/* Switchable Graph Tabs with Sliding Spring Pill */}
          <div
            role="tablist"
            aria-label="Switch progress graph view"
            className="flex flex-wrap items-center gap-1.5"
          >
            {graphTabs.map((tab) => {
              const Icon = tab.icon;
              const active = graphType === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  whileHover={TACTILE_HOVER}
                  whileTap={TACTILE_TAP}
                  onClick={() => setGraphType(tab.id)}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'text-[#FACC15] dark:text-[#0F172A]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="progress-graph-tab-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] shadow-xs"
                    />
                  )}
                  <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" />
                  <span className="relative z-10">{tab.label}</span>
                </motion.button>
              );
            })}
          </div>

          {/* Exam & Timeframe Filters */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={examFilter}
              onChange={(e) => setExamFilter(e.target.value)}
              aria-label="Filter by exam"
              className="px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-950 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl"
            >
              <option value="all">All Exams</option>
              {examOptions.map((ex) => (
                <option key={ex} value={ex}>
                  {ex}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
              {(
                [
                  { id: '7d', label: '7D' },
                  { id: '30d', label: '30D' },
                  { id: 'all', label: 'All' },
                ] as const
              ).map((tf) => {
                const active = timeframe === tf.id;
                return (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => setTimeframe(tf.id)}
                    className={`relative px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      active ? 'text-[#0F172A]' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="progress-timeframe-pill"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-lg bg-[#FACC15]"
                      />
                    )}
                    <span className="relative z-10">{tf.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Active Graph Subtitle */}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {graphTabs.find((t) => t.id === graphType)?.subtitle}
        </p>

        {/* Chart Canvas */}
        <div className="h-[340px] w-full">
          {graphType === 'trend' &&
            (trendData.length === 0 ? (
              <EmptyGraphState onStartExam={() => onNavigate({ view: 'home' })} />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#EAB308" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#EAB308" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="accGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} unit="%" />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Area
                    type="monotone"
                    dataKey="scorePct"
                    name="Score %"
                    stroke="#CA8A04"
                    strokeWidth={2.5}
                    fill="url(#scoreGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="accuracyPct"
                    name="Accuracy %"
                    stroke="#10B981"
                    strokeWidth={2}
                    fill="url(#accGrad)"
                  />
                  <Line
                    type="monotone"
                    dataKey="percentile"
                    name="Percentile"
                    stroke="#0F172A"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ))}

          {graphType === 'exam_bar' &&
            (examComparisonData.length === 0 ? (
              <EmptyGraphState onStartExam={() => onNavigate({ view: 'home' })} />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={examComparisonData}
                  margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="exam" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} unit="%" />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="avgScorePct" name="Avg Score %" fill="#EAB308" radius={[8, 8, 0, 0]} />
                  <Bar
                    dataKey="avgAccuracyPct"
                    name="Avg Accuracy %"
                    fill="#0F172A"
                    radius={[8, 8, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            ))}

          {graphType === 'radar' && (
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart cx="50%" cy="50%" outerRadius="76%" data={radarData}>
                <PolarGrid stroke="#CBD5E1" />
                <PolarAngleAxis dataKey="metric" tick={{ fontSize: 12, fill: '#475569' }} />
                <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fontSize: 10 }} />
                <Radar
                  name="Your Profile"
                  dataKey="score"
                  stroke="#CA8A04"
                  fill="#FACC15"
                  fillOpacity={0.45}
                />
                <Tooltip />
              </RadarChart>
            </ResponsiveContainer>
          )}

          {graphType === 'breakdown' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 h-full">
              <div className="flex flex-col items-center justify-center h-full">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Mock Question Outcomes
                </p>
                {outcomeDonutData.length === 0 ? (
                  <p className="text-xs text-slate-400 py-10">No mock test responses yet.</p>
                ) : (
                  <ResponsiveContainer width="100%" height="90%">
                    <PieChart>
                      <Pie
                        data={outcomeDonutData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={55}
                        outerRadius={90}
                        paddingAngle={3}
                      >
                        {outcomeDonutData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="flex flex-col items-center justify-center h-full">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Active Recall Games Completed
                </p>
                {recallMixData.length === 0 ? (
                  <div className="text-center space-y-1 py-8">
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      No Active Recall games played yet.
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Open Explore All Exams → Active Recall to play.
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="90%">
                    <PieChart>
                      <Pie
                        data={recallMixData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={55}
                        outerRadius={90}
                        paddingAngle={3}
                      >
                        {recallMixData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          )}

          {graphType === 'pace' &&
            (paceData.length === 0 ? (
              <EmptyGraphState onStartExam={() => onNavigate({ view: 'home' })} />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={paceData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#64748B' }} unit="s" />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    unit="%"
                  />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar
                    yAxisId="left"
                    dataKey="secPerQ"
                    name="Seconds / Question"
                    fill="#94A3B8"
                    radius={[6, 6, 0, 0]}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="accuracyPct"
                    name="Accuracy %"
                    stroke="#CA8A04"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ))}
        </div>
      </section>

      {/* Recent Active Recall Completions */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-[#EAB308]" />
              Recent Active Recall Sessions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Crosswords, Puzzles, Match Pairs, Flashcards, and Cloze sessions logged on this device.
            </p>
          </div>
        </div>

        {recallHistory.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No Active Recall games completed yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Solve a Crossword or Chronology Puzzle under Explore Exams → Active Recall to build your recall curve.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recallHistory.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase text-[#CA8A04] dark:text-[#FACC15] truncate">
                    {item.examTitle} · {item.gameType.replace('_', ' ')}
                  </p>
                  <p className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                    {item.title}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-mono text-xs font-bold shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {item.scorePct}%
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function EmptyGraphState({ onStartExam }: { onStartExam: () => void }) {
  return (
    <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-3">
      <BarChart3 className="w-8 h-8 text-slate-300 dark:text-slate-600" />
      <div className="space-y-1">
        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
          Complete a mock test to unlock this chart
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
          Once you submit a mock test, your scores, accuracy, and pace populate all 5 switchable progress graphs automatically.
        </p>
      </div>
      <button
        type="button"
        onClick={onStartExam}
        className="px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
      >
        Explore Mock Tests
      </button>
    </div>
  );
}
