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
  type UserSubscriptionRecord,
} from '../../types/platform';

export interface AdminAllAnalyticsProps {
  siteSettings: SiteSettings;
  pricingPlans: PricingPlan[];
  coupons: CouponCode[];
  referrals: ReferralRecord[];
  banners: BroadcastBanner[];
  comments: TestComment[];
  hierarchyMembers: AdminHierarchyMember[];
  tests: MockTest[];
  upscNodes: UpscTreeNode[];
  hubButtons: HubButtonConfig[];
  activeRecallGames: ActiveRecallGame[];
  users: UserProfile[];
  passes: PassPurchase[];
  payments: ScoreVaultPaymentRecord[];
  subscriptions: UserSubscriptionRecord[];
  attempts: TestAttempt[];
  donations: DonationRecord[];
  googleLinkedCount: number;
  googleTotalCount: number;
  openErrorCount?: number;
  onJumpToTab?: (tab: string) => void;
}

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

export function ChartCard({
  title,
  empty,
  emptyText,
  actionLabel,
  onAction,
  children,
  className = '',
}: {
  title: string;
  empty?: boolean;
  emptyText?: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-3.5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{title}</h3>
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
          >
            {actionLabel}
          </button>
        )}
      </div>
      {empty ? (
        <p className="h-44 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 text-center">
          {emptyText || 'No data yet.'}
        </p>
      ) : (
        <div className="h-48 w-full">{children}</div>
      )}
    </div>
  );
}

export function countEnabledSiteFeatures(s: SiteSettings): { on: number; off: number; total: number } {
  const flags = [
    s.dailyQuizEnabled !== false,
    s.calendarEnabled !== false,
    s.leaderboardEnabled !== false,
    s.passesEnabled !== false,
    s.doubtSolverEnabled !== false,
    s.chatbotEnabled !== false,
    s.mistakeVaultEnabled !== false,
    s.friendsEnabled !== false,
    s.activeRecallEnabled !== false,
    s.dailySprintEnabled !== false,
    s.focusVaultEnabled !== false,
    s.donationsEnabled !== false,
    s.faqDrawerEnabled !== false,
    s.queryWidgetEnabled !== false,
    s.notificationsEnabled !== false,
    s.showSidebarFeedbackButton !== false,
    s.gamificationEnabled !== false,
    Boolean(s.pointsToCashEnabled),
    s.freeSampleEnabled !== false,
    Boolean(s.monthlyFreeMockEnabled),
    s.razorpayEnabled !== false,
    Boolean(s.manualQrModeEnabled),
    !s.maintenanceMode,
  ];
  const on = flags.filter(Boolean).length;
  return { on, off: flags.length - on, total: flags.length };
}

export function AdminAllAnalytics({
  siteSettings,
  pricingPlans,
  coupons,
  referrals,
  banners,
  comments,
  hierarchyMembers,
  tests,
  upscNodes,
  hubButtons,
  activeRecallGames,
  users,
  passes,
  payments,
  subscriptions,
  attempts,
  donations,
  googleLinkedCount,
  googleTotalCount,
  openErrorCount = 0,
  onJumpToTab,
}: AdminAllAnalyticsProps) {
  const [targets, setTargets] = useState<AdminTargets>(() => loadTargets());
  const [editingTargets, setEditingTargets] = useState(false);

  const updateTarget = (key: keyof AdminTargets, raw: string) => {
    const num = Math.max(1, Math.round(Number(raw) || 0));
    const next = { ...targets, [key]: num };
    setTargets(next);
    try {
      localStorage.setItem(TARGETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  };

  const data = useMemo(() => {
    const now = Date.now();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

    const validPayments = payments.filter(
      (p) => p.status === 'captured' || p.status === 'test_captured'
    );
    const passRevenue = validPayments.reduce((acc, p) => acc + (Number(p.amountINR) || 0), 0);
    const donationRevenue = donations.reduce((acc, d) => acc + (Number(d.amountInr) || 0), 0);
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
    const accSumByDay = new Map<string, { sum: number; count: number }>();

    for (const k of days) {
      revByDay.set(k, 0);
      signupsByDay.set(k, 0);
      attByDay.set(k, 0);
      accSumByDay.set(k, { sum: 0, count: 0 });
    }

    for (const p of validPayments) {
      const ms = toEpochMs(p.createdAt);
      if (!ms) continue;
      const k = dayKey(ms);
      if (revByDay.has(k)) revByDay.set(k, (revByDay.get(k) || 0) + (Number(p.amountINR) || 0));
    }
    for (const d of donations) {
      const ms = toEpochMs(d.createdAt);
      if (!ms) continue;
      const k = dayKey(ms);
      if (revByDay.has(k)) revByDay.set(k, (revByDay.get(k) || 0) + (Number(d.amountInr) || 0));
    }
    for (const u of users) {
      const ms = toEpochMs(u.createdAt);
      if (!ms) continue;
      const k = dayKey(ms);
      if (signupsByDay.has(k)) signupsByDay.set(k, (signupsByDay.get(k) || 0) + 1);
    }
    for (const a of attempts) {
      const ms = toEpochMs(a.completedAt);
      if (!ms) continue;
      const k = dayKey(ms);
      if (attByDay.has(k)) {
        attByDay.set(k, (attByDay.get(k) || 0) + 1);
        const cur = accSumByDay.get(k)!;
        cur.sum += Number(a.accuracyPct) || 0;
        cur.count += 1;
      }
    }

    const revenueSeries = days.map((k) => ({ day: shortDayLabel(k), revenue: Math.round(revByDay.get(k) || 0) }));
    const signupsSeries = days.map((k) => ({ day: shortDayLabel(k), students: signupsByDay.get(k) || 0 }));
    const attemptsSeries = days.map((k) => ({ day: shortDayLabel(k), attempts: attByDay.get(k) || 0 }));
    const accuracySeries = days.map((k) => {
      const cur = accSumByDay.get(k)!;
      return { day: shortDayLabel(k), accuracy: cur.count > 0 ? Math.round(cur.sum / cur.count) : 0 };
    });

    const revBySource = new Map<string, number>();
    for (const p of validPayments) {
      const label = (p.planTitle || p.title || p.paymentType || 'Pass').trim().slice(0, 20);
      revBySource.set(label, (revBySource.get(label) || 0) + (Number(p.amountINR) || 0));
    }
    if (donationRevenue > 0) revBySource.set('Donations', (revBySource.get('Donations') || 0) + donationRevenue);
    const revenueBySource = Array.from(revBySource.entries())
      .map(([name, amount]) => ({ name, amount: Math.round(amount) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);

    const paidUserIds = new Set<string>();
    let expiringSoon = 0;
    for (const sub of subscriptions) {
      if (sub.status === 'active' || sub.status === 'authenticated') {
        const endMs = Number(sub.currentPeriodEnd) || 0;
        if (endMs > now) {
          paidUserIds.add(sub.userId);
          if (endMs - now <= sevenDaysMs) expiringSoon += 1;
        }
      }
    }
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
    const paidUsers = paidUserIds.size;
    const freeUsers = Math.max(0, users.length - paidUsers);
    const passStatus = [
      { name: 'Active Pass', count: paidUsers, fill: '#059669' },
      { name: 'Expiring ≤7d', count: expiringSoon, fill: '#d97706' },
      { name: 'Free', count: freeUsers, fill: '#64748b' },
    ];

    const stateCounts = new Map<string, number>();
    const targetCounts = new Map<string, number>();
    for (const u of users) {
      const st = (u.state || '').trim();
      if (st) stateCounts.set(st, (stateCounts.get(st) || 0) + 1);
      if (u.targetExam) {
        const label = EXAM_CATEGORY_LABELS[u.targetExam] || u.targetExam;
        targetCounts.set(label, (targetCounts.get(label) || 0) + 1);
      }
    }
    const topStates = Array.from(stateCounts.entries())
      .map(([name, count]) => ({ name: name.slice(0, 18), count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
    const targetExams = Array.from(targetCounts.entries())
      .map(([name, count]) => ({ name: name.slice(0, 18), count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    const examCounts = new Map<string, number>();
    let totalCorrect = 0;
    let totalWrong = 0;
    let totalSkipped = 0;
    for (const a of attempts) {
      const name = (a.examName || 'General').trim();
      examCounts.set(name, (examCounts.get(name) || 0) + 1);
      totalCorrect += Number(a.correctCount) || 0;
      totalWrong += Number(a.incorrectCount) || 0;
      totalSkipped += Number(a.skippedCount) || 0;
    }
    const topExams = Array.from(examCounts.entries())
      .map(([name, count]) => ({ name: name.slice(0, 18), count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
    const answerOutcomes = [
      { name: 'Correct', count: totalCorrect, fill: '#059669' },
      { name: 'Wrong', count: totalWrong, fill: '#e11d48' },
      { name: 'Skipped', count: totalSkipped, fill: '#94a3b8' },
    ];

    // Feature-level analysis
    const featuresStats = countEnabledSiteFeatures(siteSettings);
    const recallTypes = new Map<string, number>();
    for (const g of activeRecallGames) {
      const t = (g.gameType || 'game').replace(/_/g, ' ');
      recallTypes.set(t, (recallTypes.get(t) || 0) + 1);
    }
    const featureInventory = [
      { name: 'Exams', active: upscNodes.filter((n) => n.nodeType === 'exam' && n.isPublished !== false).length, total: upscNodes.filter((n) => n.nodeType === 'exam').length },
      { name: 'Mock Tests', active: tests.filter((t) => t.isPublished !== false).length, total: tests.length },
      { name: 'Memory Games', active: activeRecallGames.filter((g) => g.isPublished).length, total: activeRecallGames.length },
      { name: 'Home Buttons', active: hubButtons.filter((b) => b.isPublished).length, total: hubButtons.length },
      { name: 'Pass Plans', active: pricingPlans.filter((p) => p.isActive).length, total: pricingPlans.length },
      { name: 'Coupons', active: coupons.filter((c) => c.isActive).length, total: coupons.length },
      { name: 'Offers/Alerts', active: banners.filter((b) => b.isActive).length, total: banners.length },
      { name: 'Help FAQs', active: (siteSettings.chatbotFaqs || []).filter((f) => f.isActive).length, total: (siteSettings.chatbotFaqs || []).length },
      { name: 'Team Admins', active: hierarchyMembers.filter((m) => m.isActive).length, total: hierarchyMembers.length },
      { name: 'Google Files', active: googleLinkedCount, total: googleTotalCount },
    ];

    const commentCats = new Map<string, number>();
    const ratingBuckets = [1, 2, 3, 4, 5].map((r) => ({ rating: `${r}★`, count: 0 }));
    let ratingSum = 0;
    let ratingCount = 0;
    for (const c of comments) {
      const cat = (c.category || 'feedback').replace(/_/g, ' ');
      commentCats.set(cat, (commentCats.get(cat) || 0) + 1);
      const r = Number(c.rating);
      if (r >= 1 && r <= 5) {
        ratingBuckets[Math.round(r) - 1].count += 1;
        ratingSum += r;
        ratingCount += 1;
      }
    }
    const commentsByCategory = Array.from(commentCats.entries())
      .map(([name, count]) => ({ name: name.charAt(0).toUpperCase() + name.slice(1), count }))
      .sort((a, b) => b.count - a.count);

    const couponUses = coupons
      .map((c) => ({ name: c.code.slice(0, 14), uses: Number(c.usedCount) || 0 }))
      .sort((a, b) => b.uses - a.uses)
      .slice(0, 6);
    const totalCouponUses = coupons.reduce((s, c) => s + (Number(c.usedCount) || 0), 0);
    const totalReferralRewards = referrals.reduce(
      (s, r) => s + (Number(r.referrerRewardInr) || 0) + (Number(r.refereeRewardInr) || 0),
      0
    );

    // 7-day momentum & conversion metrics
    const prevWeekStart = now - 14 * 24 * 60 * 60 * 1000;
    const thisWeekStart = now - 7 * 24 * 60 * 60 * 1000;
    const revThis7 = validPayments.reduce((s, p) => (toEpochMs(p.createdAt) >= thisWeekStart ? s + (Number(p.amountINR) || 0) : s), 0)
      + donations.reduce((s, d) => (toEpochMs(d.createdAt) >= thisWeekStart ? s + (Number(d.amountInr) || 0) : s), 0);
    const revPrev7 = validPayments.reduce((s, p) => {
      const ms = toEpochMs(p.createdAt);
      return ms >= prevWeekStart && ms < thisWeekStart ? s + (Number(p.amountINR) || 0) : s;
    }, 0) + donations.reduce((s, d) => {
      const ms = toEpochMs(d.createdAt);
      return ms >= prevWeekStart && ms < thisWeekStart ? s + (Number(d.amountInr) || 0) : s;
    }, 0);
    const signupsThis7 = users.filter((u) => toEpochMs(u.createdAt) >= thisWeekStart).length;
    const signupsPrev7 = users.filter((u) => {
      const ms = toEpochMs(u.createdAt);
      return ms >= prevWeekStart && ms < thisWeekStart;
    }).length;
    const attThis7 = attempts.filter((a) => toEpochMs(a.completedAt) >= thisWeekStart).length;
    const attPrev7 = attempts.filter((a) => {
      const ms = toEpochMs(a.completedAt);
      return ms >= prevWeekStart && ms < thisWeekStart;
    }).length;

    const conversionRatePct = users.length > 0 ? Number(((paidUsers / users.length) * 100).toFixed(1)) : 0;
    const arpuInr = paidUsers > 0 ? Math.round(totalRevenue / paidUsers) : 0;
    const attemptsPerStudent = users.length > 0 ? Number((attempts.length / users.length).toFixed(1)) : 0;

    // Question upload & exam readiness analysis (from UPSC tree + legacy tests)
    const examNodes = upscNodes.filter((n) => n.nodeType === 'exam');
    const treeTestNodes = upscNodes.filter((n) => n.nodeType === 'test');
    const totalTreeQuestions = treeTestNodes.reduce(
      (s, n) => s + (Array.isArray(n.questions) ? n.questions.length : 0),
      0
    );
    const totalLegacyQuestions = tests.reduce(
      (s, t) => s + (Number(t.questionCount) || 0),
      0
    );
    const totalTestsCount = Math.max(treeTestNodes.length, tests.length);
    const totalQuestionsCount = Math.max(totalTreeQuestions, totalLegacyQuestions);

    const nodeById = new Map(upscNodes.map((n) => [n.id, n]));
    const findRootExamId = (node: UpscTreeNode): string | null => {
      let cur: UpscTreeNode | undefined = node;
      let guard = 0;
      while (cur && guard < 8) {
        if (cur.nodeType === 'exam') return cur.id;
        cur = cur.parentId ? nodeById.get(cur.parentId) : undefined;
        guard += 1;
      }
      return null;
    };

    const qByExam = new Map<string, number>();
    const testsByExam = new Map<string, number>();
    for (const ex of examNodes) {
      qByExam.set(ex.id, 0);
      testsByExam.set(ex.id, 0);
    }
    for (const tn of treeTestNodes) {
      const rootId = findRootExamId(tn);
      if (!rootId) continue;
      testsByExam.set(rootId, (testsByExam.get(rootId) || 0) + 1);
      qByExam.set(
        rootId,
        (qByExam.get(rootId) || 0) + (Array.isArray(tn.questions) ? tn.questions.length : 0)
      );
    }
    const readinessByExam = examNodes
      .map((ex) => ({
        name: ex.title.slice(0, 16),
        questions: qByExam.get(ex.id) || 0,
        tests: testsByExam.get(ex.id) || 0,
      }))
      .sort((a, b) => b.questions - a.questions);
    const emptyExamsCount = readinessByExam.filter((r) => r.tests === 0 || r.questions === 0).length;

    // Score / Accuracy distribution buckets
    const scoreBuckets = [
      { range: '0–25%', count: 0, fill: '#e11d48' },
      { range: '25–50%', count: 0, fill: '#f59e0b' },
      { range: '50–75%', count: 0, fill: '#2563eb' },
      { range: '75–100%', count: 0, fill: '#059669' },
    ];
    for (const a of attempts) {
      const acc = Math.max(0, Math.min(100, Number(a.accuracyPct) || 0));
      if (acc < 25) scoreBuckets[0].count += 1;
      else if (acc < 50) scoreBuckets[1].count += 1;
      else if (acc < 75) scoreBuckets[2].count += 1;
      else scoreBuckets[3].count += 1;
    }

    // Top attempted mock tests
    const testAgg = new Map<string, { name: string; count: number; accSum: number }>();
    for (const a of attempts) {
      const title = (a.testTitle || 'Mock Test').trim().slice(0, 22);
      const cur = testAgg.get(title) || { name: title, count: 0, accSum: 0 };
      cur.count += 1;
      cur.accSum += Number(a.accuracyPct) || 0;
      testAgg.set(title, cur);
    }
    const topTests = Array.from(testAgg.values())
      .map((t) => ({ name: t.name, attempts: t.count, avgAccuracy: Math.round(t.accSum / t.count) }))
      .sort((a, b) => b.attempts - a.attempts)
      .slice(0, 6);

    return {
      totalStudents: users.length,
      paidUsers,
      freeUsers,
      totalRevenue,
      passRevenue: Math.round(passRevenue),
      donationRevenue: Math.round(donationRevenue),
      totalAttempts: attempts.length,
      avgAccuracy: attempts.length > 0 ? Math.round(attempts.reduce((s, a) => s + (Number(a.accuracyPct) || 0), 0) / attempts.length) : 0,
      avgRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(1)) : 0,
      ratingCount,
      totalReferrals: referrals.length,
      totalReferralRewards: Math.round(totalReferralRewards),
      totalCouponUses,
      revenueSeries,
      signupsSeries,
      attemptsSeries,
      accuracySeries,
      revenueBySource,
      passStatus,
      topStates,
      targetExams,
      topExams,
      answerOutcomes,
      hasAnswers: totalCorrect + totalWrong + totalSkipped > 0,
      featuresStats,
      featureInventory,
      commentsByCategory,
      ratingBuckets,
      couponUses,
      hasAnySignupDates: signupsSeries.some((d) => d.students > 0),
      hasAnyAttemptDates: attemptsSeries.some((d) => d.attempts > 0),
      examsCount: examNodes.length,
      totalTestsCount,
      totalQuestionsCount,
      readinessByExam: readinessByExam.slice(0, 8),
      emptyExamsCount,
      scoreBuckets,
      topTests,
      conversionRatePct,
      arpuInr,
      attemptsPerStudent,
      revThis7: Math.round(revThis7),
      revPrev7: Math.round(revPrev7),
      signupsThis7,
      signupsPrev7,
      attThis7,
      attPrev7,
      recallTypes: Array.from(recallTypes.entries()).map(([name, count]) => ({ name, count })),
    };
  }, [
    siteSettings,
    pricingPlans,
    coupons,
    referrals,
    banners,
    comments,
    hierarchyMembers,
    tests,
    upscNodes,
    hubButtons,
    activeRecallGames,
    users,
    passes,
    payments,
    subscriptions,
    attempts,
    donations,
    googleLinkedCount,
    googleTotalCount,
  ]);

  return (
    <div className="space-y-7">
      {/* Headline KPI Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Students</p>
          <p className="text-xl font-bold font-mono tabular-nums mt-0.5">{data.totalStudents.toLocaleString('en-IN')}</p>
          <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">{data.paidUsers} paid · {data.freeUsers} free</p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Revenue</p>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">₹{data.totalRevenue.toLocaleString('en-IN')}</p>
          <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">₹{data.passRevenue.toLocaleString('en-IN')} · ₹{data.donationRevenue.toLocaleString('en-IN')} gift</p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Attempts</p>
          <p className="text-xl font-bold font-mono tabular-nums mt-0.5">{data.totalAttempts.toLocaleString('en-IN')}</p>
          <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">{data.examsCount} exams</p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Avg Accuracy</p>
          <p className="text-xl font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-0.5">{data.avgAccuracy}%</p>
          <p className="text-[11px] text-slate-500 mt-0.5">All attempts</p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Avg Rating</p>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">{data.ratingCount > 0 ? `${data.avgRating}★` : '—'}</p>
          <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">{data.ratingCount} ratings</p>
        </div>
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Features ON</p>
          <p className="text-xl font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400 mt-0.5">{data.featuresStats.on}/{data.featuresStats.total}</p>
          <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">{googleLinkedCount}/{googleTotalCount} Google files</p>
        </div>
      </section>

      {/* Target vs Actual Tracker */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Your Targets vs Actual</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Track progress toward launch, question uploads, students &amp; revenue.</p>
          </div>
          <button
            type="button"
            onClick={() => setEditingTargets((v) => !v)}
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
          >
            {editingTargets ? 'Done' : 'Edit Targets'}
          </button>
        </div>

        {editingTargets && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
            <label className="space-y-1 text-[11px] font-semibold text-slate-500">
              Students Goal
              <input
                type="number"
                min={1}
                value={targets.students}
                onChange={(e) => updateTarget('students', e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
              />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-slate-500">
              Revenue Goal (₹)
              <input
                type="number"
                min={1}
                value={targets.revenue}
                onChange={(e) => updateTarget('revenue', e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
              />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-slate-500">
              Tests Goal
              <input
                type="number"
                min={1}
                value={targets.tests}
                onChange={(e) => updateTarget('tests', e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
              />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-slate-500">
              Questions Goal
              <input
                type="number"
                min={1}
                value={targets.questions}
                onChange={(e) => updateTarget('questions', e.target.value)}
                className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono text-slate-900 dark:text-white"
              />
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Questions Uploaded', current: data.totalQuestionsCount, goal: targets.questions, color: 'bg-blue-600', prefix: '' },
            { label: 'Mock Tests Live', current: data.totalTestsCount, goal: targets.tests, color: 'bg-indigo-600', prefix: '' },
            { label: 'Students Joined', current: data.totalStudents, goal: targets.students, color: 'bg-amber-500', prefix: '' },
            { label: 'Revenue Earned', current: data.totalRevenue, goal: targets.revenue, color: 'bg-emerald-600', prefix: '₹' },
          ].map((item) => {
            const pct = Math.min(100, Math.round((item.current / Math.max(1, item.goal)) * 100));
            const remaining = Math.max(0, item.goal - item.current);
            return (
              <div key={item.label} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{item.label}</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">{pct}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${item.color}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                  <span>{item.prefix}{item.current.toLocaleString('en-IN')} / {item.prefix}{item.goal.toLocaleString('en-IN')}</span>
                  <span>{remaining === 0 ? 'Done' : `${item.prefix}${remaining.toLocaleString('en-IN')} left`}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Conversion, Growth Momentum & Question Upload Readiness */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Growth, Conversion &amp; Question Readiness
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3">
            <p className="text-[11px] font-medium text-slate-500">Paid Conversion</p>
            <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{data.conversionRatePct}%</p>
            <p className="text-[11px] text-slate-500 tabular-nums">Avg ₹{data.arpuInr.toLocaleString('en-IN')}/paid</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3">
            <p className="text-[11px] font-medium text-slate-500">7-Day Revenue</p>
            <p className="text-lg font-bold font-mono tabular-nums">₹{data.revThis7.toLocaleString('en-IN')}</p>
            <p className="text-[11px] text-slate-500 tabular-nums">vs ₹{data.revPrev7.toLocaleString('en-IN')} prev 7d</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3">
            <p className="text-[11px] font-medium text-slate-500">7-Day Signups</p>
            <p className="text-lg font-bold font-mono tabular-nums">{data.signupsThis7}</p>
            <p className="text-[11px] text-slate-500 tabular-nums">vs {data.signupsPrev7} prev 7d</p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-3">
            <p className="text-[11px] font-medium text-slate-500">Engagement</p>
            <p className="text-lg font-bold font-mono tabular-nums">{data.attemptsPerStudent}x</p>
            <p className="text-[11px] text-slate-500 tabular-nums">{data.attThis7} tests (7d vs {data.attPrev7})</p>
          </div>
          <button
            type="button"
            onClick={() => onJumpToTab?.(openErrorCount > 0 ? 'errors' : 'exams')}
            className={`col-span-2 lg:col-span-1 text-left rounded-xl border px-3.5 py-3 cursor-pointer transition-colors ${
              openErrorCount > 0
                ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-50'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-400'
            }`}
          >
            <p className="text-[11px] font-medium text-slate-500">{openErrorCount > 0 ? 'Open Errors' : 'Empty Exams'}</p>
            <p className={`text-lg font-bold font-mono tabular-nums ${openErrorCount > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {openErrorCount > 0 ? openErrorCount : data.emptyExamsCount}
            </p>
            <p className="text-[11px] text-slate-500">{openErrorCount > 0 ? 'Tap to inspect audit log' : `of ${data.examsCount} need questions`}</p>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <ChartCard
            title="Questions Uploaded per Exam"
            empty={data.readinessByExam.length === 0}
            emptyText="Add an exam in Exams & Tests to start tracking uploads."
            actionLabel="Exams"
            onAction={onJumpToTab ? () => onJumpToTab('exams') : undefined}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.readinessByExam} layout="vertical" margin={{ top: 4, right: 16, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={95} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="questions" name="Questions" fill="#2563eb" radius={[0, 6, 6, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="Score / Accuracy Distribution"
            empty={data.totalAttempts === 0}
            emptyText="Appears as students finish mock tests."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.scoreBuckets} margin={{ top: 8, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="range" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Attempts" radius={[6, 6, 0, 0]} maxBarSize={36}>
                  {data.scoreBuckets.map((b) => <Cell key={b.range} fill={b.fill} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="Most Attempted Tests"
            empty={data.topTests.length === 0}
            emptyText="Shows top mock tests after attempts arrive."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.topTests} layout="vertical" margin={{ top: 4, right: 16, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 10, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value, _name, item) => [
                    `${value} attempts (avg ${item?.payload?.avgAccuracy ?? 0}%)`,
                    'Test',
                  ]}
                />
                <Bar dataKey="attempts" fill="#0d9488" radius={[0, 6, 6, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </section>

      {/* Feature-by-Feature Health Analysis */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            All Features Analysis
          </h2>
          {onJumpToTab && (
            <button
              type="button"
              onClick={() => onJumpToTab('features')}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Manage Switches
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <ChartCard title="Active Items Across Every Feature" className="lg:col-span-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.featureInventory} layout="vertical" margin={{ top: 2, right: 16, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="active" name="Live / Linked" fill="#2563eb" radius={[0, 6, 6, 0]} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Website Switches (ON vs OFF)">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={[
                  { name: 'ON', count: data.featuresStats.on, fill: '#059669' },
                  { name: 'OFF', count: data.featuresStats.off, fill: '#94a3b8' },
                ]}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={44}>
                  <Cell fill="#059669" />
                  <Cell fill="#94a3b8" />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </section>

      {/* Money */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Money</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard
            title="Revenue (Last 14 Days)"
            actionLabel="Payments"
            onAction={onJumpToTab ? () => onJumpToTab('payments') : undefined}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.revenueSeries} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="svRevFill2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#059669" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#059669" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(val) => [`₹${Number(val || 0).toLocaleString('en-IN')}`, 'Revenue']} contentStyle={TOOLTIP_STYLE} />
                <Area type="monotone" dataKey="revenue" stroke="#059669" strokeWidth={2} fill="url(#svRevFill2)" />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="Revenue by Plan / Source"
            empty={data.revenueBySource.length === 0}
            emptyText="No captured payments yet."
            actionLabel="Passes"
            onAction={onJumpToTab ? () => onJumpToTab('plans') : undefined}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.revenueBySource} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(val) => [`₹${Number(val || 0).toLocaleString('en-IN')}`, 'Revenue']} contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="amount" fill="#059669" radius={[0, 6, 6, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </section>

      {/* Students */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Students</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard
            title="New Signups (Last 14 Days)"
            empty={!data.hasAnySignupDates}
            emptyText="No signups recorded in the last 14 days."
            actionLabel="Students"
            onAction={onJumpToTab ? () => onJumpToTab('students') : undefined}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.signupsSeries} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="svSignupFill2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4f46e5" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#4f46e5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Area type="monotone" dataKey="students" stroke="#4f46e5" strokeWidth={2} fill="url(#svSignupFill2)" />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Pass Status (Paid vs Free)" empty={data.totalStudents === 0} emptyText="No students yet.">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.passStatus} layout="vertical" margin={{ top: 8, right: 16, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={95} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={26}>
                  {data.passStatus.map((e) => <Cell key={e.name} fill={e.fill} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="Students by State"
            empty={data.topStates.length === 0}
            emptyText="State data appears as students update profiles."
            actionLabel="Locations"
            onAction={onJumpToTab ? () => onJumpToTab('locations') : undefined}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.topStates} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#d97706" radius={[0, 6, 6, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Target Exams" empty={data.targetExams.length === 0} emptyText="Target exam choices appear as students complete setup.">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.targetExams} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#0284c7" radius={[0, 6, 6, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </section>

      {/* Exams & Tests */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Exams &amp; Tests</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ChartCard
            title="Test Attempts (Last 14 Days)"
            actionLabel="Exams"
            onAction={onJumpToTab ? () => onJumpToTab('exams') : undefined}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.attemptsSeries} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="attempts" fill="#2563eb" radius={[6, 6, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Daily Avg Accuracy (%)" empty={!data.hasAnyAttemptDates} emptyText="No attempts in the last 14 days.">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.accuracySeries} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip formatter={(val) => [`${val ?? 0}%`, 'Accuracy']} contentStyle={TOOLTIP_STYLE} />
                <Line type="monotone" dataKey="accuracy" stroke="#0d9488" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Top Exams by Attempts" empty={data.topExams.length === 0} emptyText="No exam attempts recorded yet.">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.topExams} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#4f46e5" radius={[0, 6, 6, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Answer Outcomes" empty={!data.hasAnswers} emptyText="No graded answers yet.">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.answerOutcomes} layout="vertical" margin={{ top: 8, right: 16, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={85} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={26}>
                  {data.answerOutcomes.map((e) => <Cell key={e.name} fill={e.fill} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </section>

      {/* Feedback & Growth */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Feedback &amp; Growth</h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <ChartCard
            title="Comments by Type"
            empty={data.commentsByCategory.length === 0}
            emptyText="No comments yet."
            actionLabel="Comments"
            onAction={onJumpToTab ? () => onJumpToTab('comments') : undefined}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.commentsByCategory} layout="vertical" margin={{ top: 4, right: 14, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={95} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#e11d48" radius={[0, 6, 6, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="Ratings (1★ – 5★)" empty={data.ratingCount === 0} emptyText="No ratings yet.">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.ratingBuckets} margin={{ top: 6, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="rating" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="count" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title={`Coupon Uses (Referrals: ₹${data.totalReferralRewards.toLocaleString('en-IN')})`}
            empty={data.couponUses.length === 0}
            emptyText="No coupons created yet."
            actionLabel="Coupons"
            onAction={onJumpToTab ? () => onJumpToTab('coupons') : undefined}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.couponUses} layout="vertical" margin={{ top: 4, right: 14, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={90} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="uses" fill="#7c3aed" radius={[0, 6, 6, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
      </section>
    </div>
  );
}
