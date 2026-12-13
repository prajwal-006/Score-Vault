import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  BellRing,
  BookOpen,
  CheckCircle2,
  Coins,
  Globe2,
  Layers,
  MapPin,
  Sparkles,
  Ticket,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { calculateAttemptXp, resolveGamificationConfig } from '../../lib/gamification';
import {
  EXAM_CATEGORY_LABELS,
  formatDateShort,
  hasActivePass,
  resolveExamCategory,
  type Exam,
  type ExamCategory,
  type MockTest,
  type PassPurchase,
  type SiteSettings,
  type Subject,
  type TestAttempt,
  type UserProfile,
} from '../../types/platform';
import type { AdminTabId } from '../AdminControlPanel';

interface AdminOverviewTabProps {
  users: UserProfile[];
  passes: PassPurchase[];
  exams: Exam[];
  subjects: Subject[];
  tests: MockTest[];
  attempts: TestAttempt[];
  siteSettings?: SiteSettings;
  seeding: boolean;
  allowedTabIds?: Set<AdminTabId>;
  onJumpToTab?: (tabId: AdminTabId) => void;
  onSeedDemoData: () => void;
  onResetToBankHierarchy: () => void;
}

type TrendMetric = 'both' | 'attempts' | 'signups' | 'revenue';
type OverviewSection = 'analytics' | 'activity';

const PIE_COLORS = ['#0F172A', '#EAB308', '#10B981', '#6366F1'];

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shortDayLabel(date: Date): string {
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function AdminOverviewTab({
  users,
  passes,
  exams,
  subjects,
  tests,
  attempts,
  siteSettings,
  seeding,
  allowedTabIds,
  onJumpToTab,
  onSeedDemoData,
}: AdminOverviewTabProps) {
  const [trendMetric, setTrendMetric] = useState<TrendMetric>('both');
  const [overviewSection, setOverviewSection] = useState<OverviewSection>('analytics');

  const gamCfg = useMemo(() => resolveGamificationConfig(siteSettings), [siteSettings]);

  const analytics = useMemo(() => {
    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const last7dMs = nowMs - 7 * dayMs;
    const last30dMs = nowMs - 30 * dayMs;

    const examById = new Map(exams.map((e) => [e.id, e]));
    const userById = new Map(users.map((u) => [u.uid, u]));

    const activePassesCount = users.filter((u) => hasActivePass(u)).length;
    const conversionPct =
      users.length > 0 ? Math.round((activePassesCount / users.length) * 1000) / 10 : 0;

    const totalRevenue = passes.reduce((sum, p) => sum + (Number(p.amountInr) || 0), 0);
    const revenue7d = passes.reduce((sum, p) => {
      const ms = p.purchasedAt?.toMillis?.() ?? 0;
      return ms >= last7dMs ? sum + (Number(p.amountInr) || 0) : sum;
    }, 0);
    const paidPassUsers = new Set(
      passes.filter((p) => (Number(p.amountInr) || 0) > 0).map((p) => p.userId)
    ).size;
    const arpuInr = paidPassUsers > 0 ? Math.round(totalRevenue / paidPassUsers) : 0;

    const newUsers7d = users.filter((u) => (u.createdAt?.toMillis?.() ?? 0) >= last7dMs).length;
    const completedProfileCount = users.filter((u) => u.registrationCompleted).length;
    const profileCompletionPct =
      users.length > 0 ? Math.round((completedProfileCount / users.length) * 100) : 0;

    const activeLearnerIds7d = new Set<string>();
    const activeLearnerIds30d = new Set<string>();
    const learnersWithAttempts = new Set<string>();

    let attempts7d = 0;
    let totalAccuracySum = 0;
    let passedAttemptsCount = 0;
    let totalQuestionsSolved = 0;
    let totalDurationSec = 0;
    let totalPlatformPointsEarned = 0;

    const timedStats = { count: 0, accSum: 0, secSum: 0 };
    const practiceStats = { count: 0, accSum: 0, secSum: 0 };

    const byTest = new Map<
      string,
      { testId: string; title: string; examName: string; count: number; accSum: number; scorePctSum: number }
    >();
    const byUser = new Map<string, { uid: string; attempts: number; accSum: number; points: number }>();
    const byCategory = new Map<
      ExamCategory,
      { category: ExamCategory; label: string; attempts: number; accSum: number }
    >();

    for (const att of attempts) {
      const ms = att.completedAt?.toMillis?.() ?? 0;
      learnersWithAttempts.add(att.userId);
      if (ms >= last7dMs) {
        attempts7d += 1;
        activeLearnerIds7d.add(att.userId);
      }
      if (ms >= last30dMs) {
        activeLearnerIds30d.add(att.userId);
      }

      const acc = Number(att.accuracyPct) || 0;
      totalAccuracySum += acc;
      if (acc >= gamCfg.minPassPercentage) passedAttemptsCount += 1;
      totalQuestionsSolved += (Number(att.correctCount) || 0) + (Number(att.incorrectCount) || 0);
      totalDurationSec += Number(att.durationSeconds) || 0;

      const xp = calculateAttemptXp(att, siteSettings);
      totalPlatformPointsEarned += xp;

      if (att.mode === 'timed') {
        timedStats.count += 1;
        timedStats.accSum += acc;
        timedStats.secSum += Number(att.durationSeconds) || 0;
      } else {
        practiceStats.count += 1;
        practiceStats.accSum += acc;
        practiceStats.secSum += Number(att.durationSeconds) || 0;
      }

      const tCur = byTest.get(att.testId) || {
        testId: att.testId,
        title: att.testTitle,
        examName: att.examName,
        count: 0,
        accSum: 0,
        scorePctSum: 0,
      };
      tCur.count += 1;
      tCur.accSum += acc;
      tCur.scorePctSum += att.maxScore > 0 ? Math.max(0, (att.score / att.maxScore) * 100) : 0;
      byTest.set(att.testId, tCur);

      const uCur = byUser.get(att.userId) || { uid: att.userId, attempts: 0, accSum: 0, points: 0 };
      uCur.attempts += 1;
      uCur.accSum += acc;
      uCur.points += xp;
      byUser.set(att.userId, uCur);

      const examObj = examById.get(att.examId);
      const cat = resolveExamCategory(examObj, exams);
      const cCur = byCategory.get(cat) || {
        category: cat,
        label: EXAM_CATEGORY_LABELS[cat] || cat,
        attempts: 0,
        accSum: 0,
      };
      cCur.attempts += 1;
      cCur.accSum += acc;
      byCategory.set(cat, cCur);
    }

    for (const u of users) {
      const lastMs = u.lastSessionState?.lastActiveAt ?? u.updatedAt?.toMillis?.() ?? 0;
      if (lastMs >= last7dMs) activeLearnerIds7d.add(u.uid);
      if (lastMs >= last30dMs) activeLearnerIds30d.add(u.uid);
    }

    const avgAccuracyPct = attempts.length > 0 ? Math.round(totalAccuracySum / attempts.length) : 0;
    const passRatePct =
      attempts.length > 0 ? Math.round((passedAttemptsCount / attempts.length) * 100) : 0;
    const avgDurationMin =
      attempts.length > 0 ? Math.max(1, Math.round(totalDurationSec / attempts.length / 60)) : 0;
    const activationRatePct =
      users.length > 0 ? Math.round((learnersWithAttempts.size / users.length) * 100) : 0;

    const days: {
      key: string;
      label: string;
      attempts: number;
      signups: number;
      revenue: number;
    }[] = [];
    const dayIndex = new Map<string, number>();
    for (let i = 13; i >= 0; i -= 1) {
      const dt = new Date(nowMs - i * dayMs);
      const k = dayKey(dt);
      dayIndex.set(k, days.length);
      days.push({
        key: k,
        label: shortDayLabel(dt),
        attempts: 0,
        signups: 0,
        revenue: 0,
      });
    }

    for (const a of attempts) {
      const dt = a.completedAt?.toDate?.();
      if (!dt) continue;
      const idx = dayIndex.get(dayKey(dt));
      if (idx !== undefined) days[idx].attempts += 1;
    }
    for (const u of users) {
      const dt = u.createdAt?.toDate?.();
      if (!dt) continue;
      const idx = dayIndex.get(dayKey(dt));
      if (idx !== undefined) days[idx].signups += 1;
    }
    for (const p of passes) {
      const dt = p.purchasedAt?.toDate?.();
      if (!dt) continue;
      const idx = dayIndex.get(dayKey(dt));
      if (idx !== undefined) days[idx].revenue += Number(p.amountInr) || 0;
    }

    const categoryData = Array.from(byCategory.values())
      .map((c) => ({
        name: c.label.length > 16 ? `${c.label.slice(0, 15)}…` : c.label,
        fullName: c.label,
        attempts: c.attempts,
        avgAccuracy: c.attempts > 0 ? Math.round(c.accSum / c.attempts) : 0,
      }))
      .sort((a, b) => b.attempts - a.attempts);

    let googleUsers = 0;
    let emailUsers = 0;
    const stateCounts = new Map<string, number>();

    for (const u of users) {
      if (u.authMethod === 'email') emailUsers += 1;
      else googleUsers += 1;

      const st = (u.state || '').trim();
      if (st) stateCounts.set(st, (stateCounts.get(st) ?? 0) + 1);
    }

    const topStates = Array.from(stateCounts.entries())
      .map(([state, count]) => ({ state, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const topTests = Array.from(byTest.values())
      .map((t) => ({
        ...t,
        avgAcc: t.count > 0 ? Math.round(t.accSum / t.count) : 0,
        avgScorePct: t.count > 0 ? Math.round(t.scorePctSum / t.count) : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const topLearners = Array.from(byUser.values())
      .map((item) => {
        const prof = userById.get(item.uid);
        return {
          uid: item.uid,
          name: prof?.displayName || prof?.email?.split('@')[0] || 'Aspirant',
          email: prof?.email || '',
          attempts: item.attempts,
          avgAcc: item.attempts > 0 ? Math.round(item.accSum / item.attempts) : 0,
          points: item.points,
          hasPass: prof ? hasActivePass(prof) : false,
        };
      })
      .sort((a, b) => b.points - a.points)
      .slice(0, 6);

    const modePieData = [
      {
        name: 'Timed CBT Mode',
        value: timedStats.count,
        avgAcc: timedStats.count > 0 ? Math.round(timedStats.accSum / timedStats.count) : 0,
      },
      {
        name: 'Practice Mode',
        value: practiceStats.count,
        avgAcc: practiceStats.count > 0 ? Math.round(practiceStats.accSum / practiceStats.count) : 0,
      },
    ].filter((d) => d.value > 0);

    return {
      activePassesCount,
      conversionPct,
      totalRevenue,
      revenue7d,
      arpuInr,
      newUsers7d,
      completedProfileCount,
      profileCompletionPct,
      active7d: activeLearnerIds7d.size,
      active30d: activeLearnerIds30d.size,
      learnersWithAttemptsCount: learnersWithAttempts.size,
      activationRatePct,
      attempts7d,
      avgAccuracyPct,
      passRatePct,
      avgDurationMin,
      totalQuestionsSolved,
      days,
      categoryData,
      googleUsers,
      emailUsers,
      topStates,
      topTests,
      topLearners,
      modePieData,
      totalPlatformPointsEarned,
    };
  }, [users, passes, exams, attempts, gamCfg, siteSettings]);

  const publishedTests = tests.filter((t) => t.isPublished).length;

  const quickActions = useMemo(() => {
    const all: Array<{ id: AdminTabId; label: string; icon: typeof Layers }> = [
      { id: 'upsc_tree', label: 'Test Series Tree', icon: Layers },
      { id: 'active_recall', label: 'Active Recall Games', icon: Sparkles },
      { id: 'ai_architect', label: 'AI Test Builder', icon: Sparkles },
      { id: 'users', label: 'Students & Passes', icon: Users },
      { id: 'locations', label: 'Live Locations Map', icon: MapPin },
      { id: 'plans', label: 'Pass Plans', icon: Ticket },
      { id: 'push_alerts', label: 'Send Push Alert', icon: BellRing },
    ];
    if (!allowedTabIds) return all;
    return all.filter((item) => allowedTabIds.has(item.id));
  }, [allowedTabIds]);

  return (
    <div className="space-y-5">
      {/* Header + Neatly Aligned Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] dark:text-white tracking-tight">
            Website Summary
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Track students, active passes, test activity, and jump straight to any tool.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setOverviewSection('analytics')}
              className={`h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                overviewSection === 'analytics'
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              Charts &amp; Funnel
            </button>
            <button
              type="button"
              onClick={() => setOverviewSection('activity')}
              className={`h-8 px-3 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                overviewSection === 'activity'
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              Orders &amp; Top Lists
            </button>
          </div>

          <button
            type="button"
            disabled={seeding}
            onClick={onSeedDemoData}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{seeding ? 'Setting up...' : 'Load Sample UPSC'}</span>
          </button>
        </div>
      </div>

      {/* Quick Actions Strip — 1-Click Access to Common Tasks */}
      {onJumpToTab && quickActions.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.id}
                type="button"
                onClick={() => onJumpToTab(action.id)}
                className="h-10 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] rounded-xl flex items-center justify-between gap-2 text-xs font-semibold text-[#0F172A] dark:text-slate-100 transition-colors cursor-pointer group"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Icon className="w-3.5 h-3.5 text-[#CA8A04] shrink-0" />
                  <span className="truncate whitespace-nowrap">{action.label}</span>
                </span>
                <ArrowRight className="w-3 h-3 text-slate-400 group-hover:text-[#0F172A] dark:group-hover:text-[#FACC15] shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* 4 Core Headline KPIs (Clean, High-Signal, Full Dark Mode Support) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Students</span>
            <Users className="w-4 h-4 text-[#CA8A04]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {users.length.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            +{analytics.newUsers7d} this week · {analytics.active7d} active
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Active Passes</span>
            <Ticket className="w-4 h-4 text-[#CA8A04]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {analytics.activePassesCount.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {analytics.conversionPct}% conversion · {passes.length} orders
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Total Earnings</span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
            ₹{analytics.totalRevenue.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            ₹{analytics.revenue7d.toLocaleString('en-IN')} this week · ₹{analytics.arpuInr} avg
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Tests &amp; Accuracy</span>
            <Layers className="w-4 h-4 text-[#CA8A04]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#0F172A] dark:text-white tabular-nums">
            {attempts.length.toLocaleString('en-IN')}
            <span className="text-sm font-bold text-slate-500 dark:text-slate-400 ml-2">
              {analytics.avgAccuracyPct}% acc
            </span>
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {publishedTests} live tests · {exams.filter((e) => e.isActive).length} exams ·{' '}
            {subjects.length} subjects
          </p>
        </div>
      </div>

      {overviewSection === 'analytics' ? (
        <>
          {/* 14-DAY GROWTH TREND + EXAM CATEGORY POPULARITY */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <section className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[#CA8A04]" />
                    14-Day Activity &amp; Growth
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Daily test attempts, new signups, and pass revenue
                  </p>
                </div>

                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
                  {(
                    [
                      { id: 'both', label: 'All' },
                      { id: 'attempts', label: 'Attempts' },
                      { id: 'signups', label: 'Signups' },
                      { id: 'revenue', label: 'Revenue ₹' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setTrendMetric(tab.id)}
                      className={`h-7 px-2.5 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        trendMetric === tab.id
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analytics.days} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="svYellowFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#FACC15" stopOpacity={0.55} />
                        <stop offset="95%" stopColor="#FACC15" stopOpacity={0.04} />
                      </linearGradient>
                      <linearGradient id="svSlateFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0F172A" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#0F172A" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="svEmeraldFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#10B981" stopOpacity={0.03} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 10, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        border: '1px solid #FACC15',
                        borderRadius: 10,
                        color: '#fff',
                        fontSize: 12,
                      }}
                    />
                    {(trendMetric === 'both' || trendMetric === 'attempts') && (
                      <Area
                        type="monotone"
                        dataKey="attempts"
                        name="Test Attempts"
                        stroke="#CA8A04"
                        strokeWidth={2.5}
                        fill="url(#svYellowFill)"
                      />
                    )}
                    {(trendMetric === 'both' || trendMetric === 'signups') && (
                      <Area
                        type="monotone"
                        dataKey="signups"
                        name="New Signups"
                        stroke="#0F172A"
                        strokeWidth={2}
                        fill="url(#svSlateFill)"
                      />
                    )}
                    {trendMetric === 'revenue' && (
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        name="Revenue (₹)"
                        stroke="#059669"
                        strokeWidth={2.5}
                        fill="url(#svEmeraldFill)"
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-[#CA8A04]" />
                  Exam Category Popularity
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Attempts and average accuracy by exam vertical
                </p>
              </div>

              {analytics.categoryData.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center text-xs text-slate-500 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 p-6">
                  <BookOpen className="w-7 h-7 text-slate-400 mb-2" />
                  Category metrics populate automatically as students submit tests.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analytics.categoryData}
                      margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 10, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0F172A',
                          border: '1px solid #FACC15',
                          borderRadius: 10,
                          color: '#fff',
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="attempts" name="Attempts" fill="#0F172A" radius={[6, 6, 0, 0]} />
                      <Bar
                        dataKey="avgAccuracy"
                        name="Avg Accuracy %"
                        fill="#FACC15"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* CONVERSION FUNNEL + MODE BREAKDOWN + REWARDS & TOP STATES */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Student Funnel
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Registration to active Pro Pass
                </p>
              </div>

              <div className="space-y-3">
                {[
                  { label: '1. Registered Users', count: users.length, pct: 100, color: 'bg-[#0F172A] dark:bg-slate-200' },
                  {
                    label: '2. Completed Profile',
                    count: analytics.completedProfileCount,
                    pct: analytics.profileCompletionPct,
                    color: 'bg-[#EAB308]',
                  },
                  {
                    label: '3. Attempted ≥ 1 Test',
                    count: analytics.learnersWithAttemptsCount,
                    pct: analytics.activationRatePct,
                    color: 'bg-indigo-600',
                  },
                  {
                    label: '4. Active Pro Pass',
                    count: analytics.activePassesCount,
                    pct: analytics.conversionPct,
                    color: 'bg-emerald-500',
                  },
                ].map((stage) => (
                  <div key={stage.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {stage.label}
                      </span>
                      <span className="font-mono font-bold text-[#0F172A] dark:text-white tabular-nums">
                        {stage.count} ({stage.pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${stage.color}`}
                        style={{
                          width: `${Math.max(stage.count > 0 ? 4 : 0, Math.min(100, stage.pct))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Google Sign-In:{' '}
                  <strong className="font-mono text-[#0F172A] dark:text-white tabular-nums">
                    {analytics.googleUsers}
                  </strong>
                </span>
                <span>
                  Email:{' '}
                  <strong className="font-mono text-[#0F172A] dark:text-white tabular-nums">
                    {analytics.emailUsers}
                  </strong>
                </span>
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                  <Globe2 className="w-4 h-4 text-[#CA8A04]" />
                  Timed CBT vs Practice
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Preferred test mode breakdown
                </p>
              </div>

              {analytics.modePieData.length === 0 ? (
                <div className="h-44 flex items-center justify-center text-xs text-slate-500 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-dashed border-slate-200 dark:border-slate-700">
                  No test mode data yet.
                </div>
              ) : (
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analytics.modePieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={42}
                        outerRadius={68}
                        paddingAngle={4}
                      >
                        {analytics.modePieData.map((entry, idx) => (
                          <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0F172A',
                          border: '1px solid #FACC15',
                          borderRadius: 10,
                          color: '#fff',
                          fontSize: 12,
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}

              <div className="space-y-2">
                {analytics.modePieData.map((m, idx) => (
                  <div
                    key={m.name}
                    className="flex items-center justify-between text-xs bg-slate-50 dark:bg-slate-800/70 rounded-lg px-3 py-2 border border-slate-100 dark:border-slate-700"
                  >
                    <span className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      {m.name}
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-100 font-bold tabular-nums">
                      {m.value} · {m.avgAcc}% acc
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-[#0F172A] border border-slate-800 rounded-xl p-5 text-white space-y-4">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#FACC15]" />
                  Regions &amp; Sign-In Mix
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Where learners register from and how they sign in
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg bg-slate-800/80 border border-slate-700 p-2.5">
                  <p className="text-[10px] text-slate-400">Google Sign-In</p>
                  <p className="font-mono text-base font-bold text-[#FACC15] tabular-nums mt-0.5">
                    {analytics.googleUsers}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-800/80 border border-slate-700 p-2.5">
                  <p className="text-[10px] text-slate-400">Email Sign-In</p>
                  <p className="font-mono text-base font-bold text-emerald-400 tabular-nums mt-0.5">
                    {analytics.emailUsers}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#FACC15]" />
                  Top Entered Regions
                </p>
                {analytics.topStates.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    Region breakdown fills as students register.
                  </p>
                ) : (
                  analytics.topStates.map((st) => (
                    <div key={st.state} className="flex items-center justify-between text-xs">
                      <span className="text-slate-200 truncate">{st.state}</span>
                      <span className="font-mono font-bold text-[#FACC15] tabular-nums">
                        {st.count}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </>
      ) : (
        /* TAB 2: TOP TESTS, TOP LEARNERS, RECENT ORDERS & SUBMISSIONS */
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#CA8A04]" />
                Most Popular Mock Tests
              </h3>
              <span className="text-xs font-mono text-slate-500">Top {analytics.topTests.length}</span>
            </div>
            {analytics.topTests.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">No mock tests attempted yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Mock Test</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Attempts</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Avg Acc</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {analytics.topTests.map((t) => (
                      <tr key={t.testId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5">
                          <span className="font-semibold text-[#0F172A] dark:text-white block truncate max-w-[240px]">
                            {t.title}
                          </span>
                          <span className="text-[11px] text-slate-500">{t.examName}</span>
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-[#0F172A] dark:text-white tabular-nums text-right">
                          {t.count}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums text-right">
                          {t.avgAcc}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-[#CA8A04]" />
                Top Active Learners
              </h3>
              <span className="text-xs font-mono text-slate-500">Top {analytics.topLearners.length}</span>
            </div>
            {analytics.topLearners.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">No learner activity recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Learner</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Tests</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Points</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {analytics.topLearners.map((u) => (
                      <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5">
                          <span className="font-semibold text-[#0F172A] dark:text-white block truncate max-w-[200px]">
                            {u.name}
                            {u.hasPass ? ' · PRO' : ''}
                          </span>
                          <span className="block text-[11px] text-slate-500 truncate max-w-[200px]">
                            {u.email}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300 tabular-nums text-right">
                          {u.attempts} ({u.avgAcc}%)
                        </td>
                        <td className="px-4 py-2.5 font-mono font-bold text-[#0F172A] dark:text-white tabular-nums text-right">
                          {u.points}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                Recent Pass Orders
              </h3>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {passes.length} total
              </span>
            </div>
            {passes.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">No pass purchases or grants recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">User</th>
                      <th className="px-4 py-2.5 font-semibold">Plan</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Amount</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Valid Till</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {passes.slice(0, 8).map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-800 dark:text-slate-200 max-w-[170px] truncate">
                          {p.userEmail || p.userId}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                          {p.planName}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#0F172A] dark:text-white tabular-nums text-right">
                          ₹{p.amountInr}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-500 tabular-nums whitespace-nowrap text-right">
                          {formatDateShort(p.validUntil)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                Recent Test Submissions
              </h3>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {attempts.length} total
              </span>
            </div>
            {attempts.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">No completed test attempts recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Test</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Score</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {attempts.slice(0, 8).map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5">
                          <span className="font-medium text-[#0F172A] dark:text-white block truncate max-w-[210px]">
                            {a.testTitle}
                          </span>
                          <span className="text-[11px] text-slate-500 capitalize">
                            {a.examName} · {a.mode}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#0F172A] dark:text-white tabular-nums whitespace-nowrap text-right">
                          {a.score} / {a.maxScore}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300 tabular-nums text-right">
                          {a.accuracyPct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
