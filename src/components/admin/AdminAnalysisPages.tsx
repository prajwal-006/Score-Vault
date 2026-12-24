import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartCard, countEnabledSiteFeatures } from './adminAnalyticsHelpers';
import {
  EXAM_CATEGORY_LABELS,
  type ActiveRecallGame,
  type AdminHierarchyMember,
  type BroadcastBanner,
  type CouponCode,
  type DonationRecord,
  type HubButtonConfig,
  type MockTest,
  type PassPurchase,
  type PricingPlan,
  type ReferralRecord,
  type ScoreVaultPaymentRecord,
  type SiteSettings,
  type TestAttempt,
  type TestComment,
  type UpscTreeNode,
  type UserProfile,
} from '../../types/platform';
import type { MonitorAlertRecord } from '../../lib/errorMonitor';

export type AnalysisPageId =
  | 'overview'
  | 'revenue'
  | 'students'
  | 'tests'
  | 'offers'
  | 'features'
  | 'errors';

interface AdminTargets {
  students: number;
  revenue: number;
  tests: number;
  questions: number;
}

const TARGETS_STORAGE_KEY = 'sv_admin_targets_v1';
const DEFAULT_TARGETS: AdminTargets = {
  students: 500,
  revenue: 25000,
  tests: 50,
  questions: 1000,
};

function loadTargets(): AdminTargets {
  try {
    const raw = localStorage.getItem(TARGETS_STORAGE_KEY);
    if (!raw) return DEFAULT_TARGETS;
    const p = JSON.parse(raw) as Partial<AdminTargets>;
    return {
      students: Math.max(1, Number(p.students) || DEFAULT_TARGETS.students),
      revenue: Math.max(1, Number(p.revenue) || DEFAULT_TARGETS.revenue),
      tests: Math.max(1, Number(p.tests) || DEFAULT_TARGETS.tests),
      questions: Math.max(1, Number(p.questions) || DEFAULT_TARGETS.questions),
    };
  } catch {
    return DEFAULT_TARGETS;
  }
}

const TOOLTIP_STYLE = {
  backgroundColor: '#0f172a',
  border: 'none',
  borderRadius: '10px',
  color: '#fff',
  fontSize: '12px',
};

function toEpochMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    return (raw as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shortDayLabel(key: string): string {
  const [, m, d] = key.split('-');
  return `${Number(d)}/${Number(m)}`;
}

function KpiRow({
  items,
}: {
  items: ReadonlyArray<{ label: string; value: string | number; accent?: string }>;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {items.map((it) => (
        <div key={it.label} className="px-4 py-3">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{it.label}</p>
          <p
            className={`mt-1 text-xl font-semibold tracking-tight tabular-nums ${
              it.accent || 'text-slate-900 dark:text-white'
            }`}
          >
            {it.value}
          </p>
        </div>
      ))}
    </div>
  );
}

interface AdminAnalysisPagesProps {
  page: AnalysisPageId;
  users: UserProfile[];
  tests: MockTest[];
  passes: PassPurchase[];
  payments: ScoreVaultPaymentRecord[];
  donations: DonationRecord[];
  attempts: TestAttempt[];
  coupons: CouponCode[];
  referrals: ReferralRecord[];
  comments: TestComment[];
  errorLogs: MonitorAlertRecord[];
  siteSettings: SiteSettings;
  upscNodes: UpscTreeNode[];
  activeRecallGames: ActiveRecallGame[];
  hubButtons: HubButtonConfig[];
  pricingPlans: PricingPlan[];
  banners: BroadcastBanner[];
  hierarchyMembers: AdminHierarchyMember[];
  googleLinkedCount: number;
  googleTotalCount: number;
  onOpenPage?: (page: AnalysisPageId) => void;
}

export function AdminAnalysisPages({
  page,
  users,
  tests,
  passes,
  payments,
  donations,
  attempts,
  coupons,
  referrals,
  comments,
  errorLogs,
  siteSettings,
  upscNodes,
  activeRecallGames,
  hubButtons,
  pricingPlans,
  banners,
  hierarchyMembers,
  googleLinkedCount,
  googleTotalCount,
  onOpenPage,
}: AdminAnalysisPagesProps) {
  const [targets, setTargets] = useState<AdminTargets>(() => loadTargets());
  const [editingTargets, setEditingTargets] = useState(false);

  const updateTarget = (key: keyof AdminTargets, raw: string) => {
    const num = Math.max(1, Math.round(Number(raw) || 0));
    const next = { ...targets, [key]: num };
    setTargets(next);
    try {
      localStorage.setItem(TARGETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const stats = useMemo(() => {
    const now = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    const validPayments = payments.filter(
      (p) => p.status === 'captured' || p.status === 'test_captured'
    );
    const passRevenue = validPayments.reduce((s, p) => s + (Number(p.amountINR) || 0), 0);
    const donationRevenue = donations.reduce((s, d) => s + (Number(d.amountInr) || 0), 0);
    const totalRevenue = Math.round(passRevenue + donationRevenue);

    const today = new Date();
    const days: string[] = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      days.push(dayKey(d.getTime()));
    }

    const revByDay = new Map<string, number>();
    const signupsByDay = new Map<string, number>();
    const attByDay = new Map<string, number>();
    const accByDay = new Map<string, { sum: number; count: number }>();
    for (const k of days) {
      revByDay.set(k, 0);
      signupsByDay.set(k, 0);
      attByDay.set(k, 0);
      accByDay.set(k, { sum: 0, count: 0 });
    }

    const revByPlan = new Map<string, number>();
    for (const p of validPayments) {
      const amt = Number(p.amountINR) || 0;
      const plan = p.planTitle || p.planId || 'Pass';
      revByPlan.set(plan, (revByPlan.get(plan) || 0) + amt);
      const ms = toEpochMs(p.createdAt);
      if (ms > 0) {
        const k = dayKey(ms);
        if (revByDay.has(k)) revByDay.set(k, (revByDay.get(k) || 0) + amt);
      }
    }

    const paidUserIds = new Set<string>();
    let expiringSoon = 0;
    for (const p of passes) {
      const endMs = toEpochMs(p.validUntil);
      if (endMs > now && !paidUserIds.has(p.userId)) {
        paidUserIds.add(p.userId);
        if (endMs - now <= sevenDaysMs) expiringSoon += 1;
      }
    }
    for (const u of users) {
      const endMs = toEpochMs(u.validUntil);
      if ((endMs > now || u.hasAllAccessPass) && !paidUserIds.has(u.uid)) {
        paidUserIds.add(u.uid);
        if (endMs > now && endMs - now <= sevenDaysMs) expiringSoon += 1;
      }
    }

    const stateCounts = new Map<string, number>();
    const targetCounts = new Map<string, number>();
    let active7d = 0;
    let streakSum = 0;
    for (const u of users) {
      const ms = toEpochMs(u.createdAt);
      if (ms > 0) {
        const k = dayKey(ms);
        if (signupsByDay.has(k)) signupsByDay.set(k, (signupsByDay.get(k) || 0) + 1);
      }
      const last = toEpochMs(u.lastActiveDate || u.updatedAt || u.createdAt);
      if (last > 0 && now - last <= sevenDaysMs) active7d += 1;
      streakSum += Number(u.currentStreakDays) || 0;
      const st = (u.state || '').trim();
      if (st) stateCounts.set(st, (stateCounts.get(st) || 0) + 1);
      if (u.targetExam) {
        const label = EXAM_CATEGORY_LABELS[u.targetExam] || u.targetExam;
        targetCounts.set(label, (targetCounts.get(label) || 0) + 1);
      }
    }

    const examAttempts = new Map<string, number>();
    let accSum = 0;
    let totalCorrect = 0;
    let totalWrong = 0;
    let totalSkipped = 0;
    let hasAttemptDates = false;
    for (const a of attempts) {
      const acc = Number(a.accuracyPct) || 0;
      const ms = toEpochMs(a.completedAt);
      if (ms > 0) {
        const k = dayKey(ms);
        if (attByDay.has(k)) {
          attByDay.set(k, (attByDay.get(k) || 0) + 1);
          const cur = accByDay.get(k)!;
          accByDay.set(k, { sum: cur.sum + acc, count: cur.count + 1 });
          hasAttemptDates = true;
        }
      }
      accSum += acc;
      totalCorrect += Number(a.correctCount) || 0;
      totalWrong += Number(a.incorrectCount) || 0;
      totalSkipped += Number(a.skippedCount) || 0;
      const title = (a.testTitle || a.examName || 'Mock Test').slice(0, 20);
      examAttempts.set(title, (examAttempts.get(title) || 0) + 1);
    }

    const ratingCounts = [1, 2, 3, 4, 5].map((r) => ({ rating: `${r}★`, count: 0 }));
    let ratingSum = 0;
    let ratingCount = 0;
    for (const c of comments) {
      const r = Number(c.rating) || 0;
      if (r >= 1 && r <= 5) {
        ratingCounts[Math.round(r) - 1].count += 1;
        ratingSum += r;
        ratingCount += 1;
      }
    }

    const refRewards = Math.round(
      referrals.reduce(
        (s, r) => s + (Number(r.referrerRewardInr) || 0) + (Number(r.refereeRewardInr) || 0),
        0
      )
    );

    const errByCat = new Map<string, number>();
    const errBySev = { critical: 0, warning: 0, info: 0 };
    let openErrors = 0;
    for (const e of errorLogs) {
      if (e.status === 'open') openErrors += 1;
      const cat = (e.category || 'other').replace(/_/g, ' ');
      errByCat.set(cat, (errByCat.get(cat) || 0) + 1);
      if (e.severity === 'CRITICAL') errBySev.critical += 1;
      else if (e.severity === 'WARNING') errBySev.warning += 1;
      else errBySev.info += 1;
    }

    const featuresStats = countEnabledSiteFeatures(siteSettings);
    const featureInventory = [
      { name: 'Exams', active: upscNodes.filter((n) => n.nodeType === 'exam' && n.isPublished !== false).length },
      { name: 'Tests', active: tests.filter((t) => t.isPublished !== false).length },
      { name: 'Games', active: activeRecallGames.filter((g) => g.isPublished).length },
      { name: 'Home Btns', active: hubButtons.filter((b) => b.isPublished).length },
      { name: 'Plans', active: pricingPlans.filter((p) => p.isActive).length },
      { name: 'Coupons', active: coupons.filter((c) => c.isActive).length },
      { name: 'Banners', active: banners.filter((b) => b.isActive).length },
      { name: 'FAQs', active: (siteSettings.chatbotFaqs || []).filter((f) => f.isActive).length },
      { name: 'Admins', active: hierarchyMembers.filter((m) => m.isActive).length },
      { name: 'Google Files', active: googleLinkedCount },
    ];

    const totalQuestions = tests.reduce((s, t) => s + (Number(t.questionCount) || 0), 0);

    return {
      totalRevenue,
      passRevenue: Math.round(passRevenue),
      donationRevenue: Math.round(donationRevenue),
      ordersCount: validPayments.length,
      donationsCount: donations.length,
      paidUsers: paidUserIds.size,
      freeUsers: Math.max(0, users.length - paidUserIds.size),
      expiringSoon,
      active7d,
      avgStreak: users.length > 0 ? Math.round(streakSum / users.length) : 0,
      avgAccuracy: attempts.length > 0 ? Math.round(accSum / attempts.length) : 0,
      hasAttemptDates,
      hasAnswers: totalCorrect + totalWrong + totalSkipped > 0,
      totalQuestions,
      activeCoupons: coupons.filter((c) => c.isActive).length,
      couponUses: coupons.reduce((s, c) => s + (Number(c.usedCount) || 0), 0),
      refRewards,
      avgRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(1)) : 0,
      ratingCount,
      openErrors,
      resolvedErrors: Math.max(0, errorLogs.length - openErrors),
      featuresStats,
      featureInventory,
      revSeries: days.map((k) => ({ day: shortDayLabel(k), revenue: Math.round(revByDay.get(k) || 0) })),
      signupSeries: days.map((k) => ({ day: shortDayLabel(k), users: signupsByDay.get(k) || 0 })),
      attemptSeries: days.map((k) => ({ day: shortDayLabel(k), attempts: attByDay.get(k) || 0 })),
      accuracySeries: days.map((k) => {
        const cur = accByDay.get(k)!;
        return { day: shortDayLabel(k), accuracy: cur.count > 0 ? Math.round(cur.sum / cur.count) : 0 };
      }),
      revByPlan: Array.from(revByPlan.entries())
        .map(([name, revenue]) => ({ name: name.slice(0, 18), revenue: Math.round(revenue) }))
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 6),
      passStatus: [
        { name: 'Active Pass', count: paidUserIds.size, fill: '#059669' },
        { name: 'Expiring ≤7d', count: expiringSoon, fill: '#d97706' },
        { name: 'Free', count: Math.max(0, users.length - paidUserIds.size), fill: '#64748b' },
      ],
      targetExams: Array.from(targetCounts.entries())
        .map(([name, count]) => ({ name: name.slice(0, 16), count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6),
      topStates: Array.from(stateCounts.entries())
        .map(([name, count]) => ({ name: name.slice(0, 16), count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6),
      topTests: Array.from(examAttempts.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 6),
      answerOutcomes: [
        { name: 'Correct', count: totalCorrect, fill: '#059669' },
        { name: 'Wrong', count: totalWrong, fill: '#e11d48' },
        { name: 'Skipped', count: totalSkipped, fill: '#94a3b8' },
      ],
      couponBars: coupons
        .map((c) => ({ name: c.code, uses: Number(c.usedCount) || 0 }))
        .sort((a, b) => b.uses - a.uses)
        .slice(0, 6),
      ratingCounts,
      switchPie: [
        { name: 'ON', count: featuresStats.on, fill: '#059669' },
        { name: 'OFF', count: featuresStats.off, fill: '#94a3b8' },
      ],
      errByCat: Array.from(errByCat.entries())
        .map(([name, count]) => ({ name, count }))
        .slice(0, 6),
      errBySev: [
        { name: 'Critical', count: errBySev.critical, fill: '#dc2626' },
        { name: 'Warning', count: errBySev.warning, fill: '#d97706' },
        { name: 'Info', count: errBySev.info, fill: '#2563eb' },
      ],
    };
  }, [
    users,
    tests,
    passes,
    payments,
    donations,
    attempts,
    coupons,
    referrals,
    comments,
    errorLogs,
    siteSettings,
    upscNodes,
    activeRecallGames,
    hubButtons,
    pricingPlans,
    banners,
    hierarchyMembers,
    googleLinkedCount,
  ]);

  const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

  if (page === 'overview') {
    const goalRows: Array<{ key: keyof AdminTargets; label: string; current: number; fmt: (n: number) => string }> = [
      { key: 'students', label: 'Students', current: users.length, fmt: (n) => n.toLocaleString('en-IN') },
      { key: 'revenue', label: 'Revenue', current: stats.totalRevenue, fmt: inr },
      { key: 'tests', label: 'Tests', current: tests.length, fmt: (n) => n.toLocaleString('en-IN') },
      { key: 'questions', label: 'Questions', current: stats.totalQuestions, fmt: (n) => n.toLocaleString('en-IN') },
    ];

    return (
      <div className="space-y-5">
        <KpiRow
          items={[
            { label: 'Students', value: users.length.toLocaleString('en-IN') },
            { label: 'Revenue', value: inr(stats.totalRevenue), accent: 'text-emerald-600 dark:text-emerald-400' },
            { label: 'Tests', value: tests.length.toLocaleString('en-IN') },
            {
              label: 'Open errors',
              value: stats.openErrors,
              accent: stats.openErrors > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400',
            },
          ]}
        />

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Goals</h3>
            <button
              type="button"
              onClick={() => setEditingTargets((v) => !v)}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {editingTargets ? 'Done' : 'Edit goals'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {goalRows.map((g) => {
              const target = targets[g.key];
              const pct = Math.min(100, Math.round((g.current / Math.max(1, target)) * 100));
              return (
                <div key={g.key} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">{g.label}</span>
                    {editingTargets ? (
                      <input
                        type="number"
                        min={1}
                        value={target}
                        onChange={(e) => updateTarget(g.key, e.target.value)}
                        className="w-24 h-7 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs text-right tabular-nums"
                      />
                    ) : (
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {g.fmt(g.current)} / {g.fmt(target)} ({pct}%)
                      </span>
                    )}
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-slate-900 dark:bg-white transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {onOpenPage && (
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['revenue', 'Revenue'],
                ['students', 'Students'],
                ['tests', 'Tests & Scores'],
                ['offers', 'Offers & Ratings'],
                ['features', 'Website & Features'],
                ['errors', 'Errors'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onOpenPage(id)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (page === 'revenue') {
    return (
      <div className="space-y-5">
        <KpiRow
          items={[
            { label: 'Total revenue', value: inr(stats.totalRevenue), accent: 'text-emerald-600 dark:text-emerald-400' },
            { label: 'Pass orders', value: stats.ordersCount },
            { label: 'Pass revenue', value: inr(stats.passRevenue) },
            { label: 'Donations', value: `${inr(stats.donationRevenue)} (${stats.donationsCount})` },
          ]}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard title="Revenue (Last 14 days)" empty={stats.totalRevenue === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.revSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Area type="monotone" dataKey="revenue" stroke="#059669" fill="#d1fae5" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Revenue by Plan" empty={stats.revByPlan.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.revByPlan}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="revenue" fill="#0f172a" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </div>
    );
  }

  if (page === 'students') {
    return (
      <div className="space-y-5">
        <KpiRow
          items={[
            { label: 'Total students', value: users.length.toLocaleString('en-IN') },
            { label: 'Active passes', value: stats.paidUsers, accent: 'text-emerald-600 dark:text-emerald-400' },
            { label: 'Active (7 days)', value: stats.active7d.toLocaleString('en-IN') },
            { label: 'Avg streak', value: `${stats.avgStreak} days` },
          ]}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard title="Signups (Last 14 days)" empty={users.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={stats.signupSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Line type="monotone" dataKey="users" stroke="#2563eb" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Pass Status (Paid vs Free)" empty={users.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.passStatus}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {stats.passStatus.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Target Exams" empty={stats.targetExams.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.targetExams}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#0f172a" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Top States" empty={stats.topStates.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.topStates}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </div>
    );
  }

  if (page === 'tests') {
    return (
      <div className="space-y-5">
        <KpiRow
          items={[
            { label: 'Total tests', value: tests.length.toLocaleString('en-IN') },
            { label: 'Questions', value: stats.totalQuestions.toLocaleString('en-IN') },
            { label: 'Attempts', value: attempts.length.toLocaleString('en-IN') },
            { label: 'Avg accuracy', value: `${stats.avgAccuracy}%` },
          ]}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard title="Attempts (Last 14 days)" empty={attempts.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.attemptSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="attempts" fill="#0f172a" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Daily Avg Accuracy (%)" empty={!stats.hasAttemptDates}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={stats.accuracySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Line type="monotone" dataKey="accuracy" stroke="#059669" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Most Attempted Tests" empty={stats.topTests.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.topTests}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Answer Outcomes" empty={!stats.hasAnswers}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.answerOutcomes}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {stats.answerOutcomes.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </div>
    );
  }

  if (page === 'offers') {
    return (
      <div className="space-y-5">
        <KpiRow
          items={[
            { label: 'Active coupons', value: stats.activeCoupons },
            { label: 'Coupon uses', value: stats.couponUses },
            { label: 'Referral rewards', value: inr(stats.refRewards) },
            { label: 'Avg rating', value: stats.ratingCount > 0 ? `${stats.avgRating} ★` : '—' },
          ]}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard title="Coupon Uses" empty={stats.couponBars.length === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.couponBars}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="uses" fill="#d97706" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Student Ratings" empty={stats.ratingCount === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.ratingCounts}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="rating" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </div>
    );
  }

  if (page === 'features') {
    return (
      <div className="space-y-5">
        <KpiRow
          items={[
            { label: 'Switches ON', value: stats.featuresStats.on, accent: 'text-emerald-600 dark:text-emerald-400' },
            { label: 'Switches OFF', value: stats.featuresStats.off },
            { label: 'Google linked', value: `${googleLinkedCount}/${googleTotalCount}` },
            { label: 'Active admins', value: hierarchyMembers.filter((m) => m.isActive).length },
          ]}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard title="Active Items by Feature" empty={false}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.featureInventory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="active" fill="#0f172a" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Website Switches (ON vs OFF)" empty={false}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.switchPie}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {stats.switchPie.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <KpiRow
        items={[
          {
            label: 'Open errors',
            value: stats.openErrors,
            accent: stats.openErrors > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400',
          },
          { label: 'Resolved', value: stats.resolvedErrors },
          { label: 'Total logged', value: errorLogs.length },
          { label: 'Categories', value: stats.errByCat.length },
        ]}
      />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Errors by Type" empty={stats.errByCat.length === 0}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={stats.errByCat}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Bar dataKey="count" fill="#2563eb" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Errors by Severity" empty={errorLogs.length === 0}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={stats.errBySev}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                {stats.errBySev.map((entry) => (
                  <Cell key={entry.name} fill={entry.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </div>
  );
}
