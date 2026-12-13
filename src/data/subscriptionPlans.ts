import type { SubscriptionPlanConfig, UserSubscriptionRecord } from '../types/platform';

export const GRACE_WINDOW_DAYS = 3;
export const GRACE_WINDOW_MS = GRACE_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/**
 * Authoritative Razorpay Subscription & AutoPay Plans Catalog.
 * Used across Student Pricing UI, Course Activation Gate, Profile Billing, and Server APIs.
 */
export const SUBSCRIPTION_PLANS: SubscriptionPlanConfig[] = [
  {
    id: 'monthly_starter',
    name: 'Monthly Starter',
    tagline: 'Flexible monthly access for focused exam prep',
    description:
      'Unlock full-length mock tests, sectional drills, and automated error tracking with effortless UPI AutoPay or Card renewal.',
    billingType: 'autopay',
    interval: 'monthly',
    intervalCount: 1,
    validityDays: 30,
    amountINR: 149,
    amountPaise: 14900,
    isPopular: false,
    isActive: true,
    highlights: [
      'Full access to Mock Test Series & PYQ Papers',
      'Instant AI Score Breakdown & Revision Vault',
      'UPI AutoPay & Cards · Cancel anytime in 1 click',
    ],
    accessScope: {
      isAllAccess: true,
      allowedCategories: [],
      allowedExams: [],
    },
  },
  {
    id: 'monthly_pro',
    name: 'Monthly Pro',
    tagline: 'Complete exam vault + Active Recall & analytics',
    description:
      'All-access test series across UPSC, Banking, SSC & State PSC with priority AI drill generation, mistake-twin practice, and full analytics.',
    billingType: 'autopay',
    interval: 'monthly',
    intervalCount: 1,
    validityDays: 30,
    amountINR: 299,
    amountPaise: 29900,
    badgeText: 'Most Popular',
    isPopular: true,
    isActive: true,
    highlights: [
      'Unlimited Access to All Exam Categories & New Tests',
      'Active Recall Puzzles, Crosswords & Flashcard Vault',
      'AI Weakness Coach, Focus Vault & Rivals Leaderboard',
      'Cancel AutoPay at cycle end anytime',
    ],
    accessScope: {
      isAllAccess: true,
      allowedCategories: [],
      allowedExams: [],
    },
  },
  {
    id: 'quarterly_pro',
    name: 'Quarterly Pro',
    tagline: 'Save 22% over Monthly Pro · Billed every 3 months',
    description:
      'Best value for serious 90-day exam sprint cycles. Full Pro access across all test series, Active Recall games, and analytics.',
    billingType: 'autopay',
    interval: 'quarterly',
    intervalCount: 3,
    validityDays: 90,
    amountINR: 699,
    amountPaise: 69900,
    badgeText: 'Save 22%',
    isPopular: false,
    isActive: true,
    highlights: [
      'Everything in Monthly Pro for ₹233/mo effective rate',
      'Full 90-day billing protection + 3-day payment retry grace',
      'Unlimited Re-Attempts & Printable Performance Reports',
      'Zero lock-in · Cancel before next quarterly cycle',
    ],
    accessScope: {
      isAllAccess: true,
      allowedCategories: [],
      allowedExams: [],
    },
  },
];

export function getSubscriptionPlanById(planId: string): SubscriptionPlanConfig | undefined {
  return SUBSCRIPTION_PLANS.find((p) => p.id === planId);
}

/**
 * Evaluates whether a subscription currently grants premium access:
 * - `active` or `authenticated`: entitled while currentPeriodEnd > now (or period end not yet elapsed)
 * - `pending`: entitled during the 3-day grace window (`graceUntil > now`) or remaining `currentPeriodEnd`
 * - `paused` / `halted` / `cancelled` / `completed`: entitled strictly until `currentPeriodEnd` passes
 */
export function isSubscriptionEntitled(
  sub: UserSubscriptionRecord | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!sub) return false;
  const periodEnd = Number(sub.currentPeriodEnd) || 0;
  const graceUntil = Number(sub.graceUntil) || 0;

  if (sub.status === 'active' || sub.status === 'authenticated') {
    return periodEnd === 0 || periodEnd > nowMs;
  }
  if (sub.status === 'pending') {
    return graceUntil > nowMs || periodEnd > nowMs;
  }
  if (
    sub.status === 'paused' ||
    sub.status === 'halted' ||
    sub.status === 'cancelled' ||
    sub.status === 'completed'
  ) {
    return periodEnd > nowMs;
  }
  return false;
}

export function getPrimaryActiveSubscription(
  subscriptions: UserSubscriptionRecord[],
  nowMs: number = Date.now()
): UserSubscriptionRecord | null {
  if (!subscriptions || subscriptions.length === 0) return null;
  const sorted = [...subscriptions].sort((a, b) => {
    const entA = isSubscriptionEntitled(a, nowMs) ? 1 : 0;
    const entB = isSubscriptionEntitled(b, nowMs) ? 1 : 0;
    if (entA !== entB) return entB - entA;
    return (Number(b.currentPeriodEnd) || 0) - (Number(a.currentPeriodEnd) || 0);
  });
  return sorted[0] || null;
}

export function formatSubscriptionStatusLabel(status: UserSubscriptionRecord['status']): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'authenticated':
      return 'Authenticated';
    case 'pending':
      return 'Payment Pending (Grace)';
    case 'paused':
      return 'Paused';
    case 'halted':
      return 'Halted';
    case 'cancelled':
      return 'Cancelled';
    case 'completed':
      return 'Completed';
    default:
      return 'Created';
  }
}

export function formatShortDate(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

/**
 * Computes Monthly Recurring Revenue (MRR) contribution in INR for an active autopay subscription.
 */
export function computeMonthlyMrrContributionINR(sub: UserSubscriptionRecord): number {
  if (sub.billingType !== 'autopay') return 0;
  if (sub.status !== 'active' && sub.status !== 'authenticated') return 0;
  const amountInr = sub.amountINR || Math.round((sub.amountPaise || 0) / 100);
  if (sub.interval === 'quarterly' || sub.planId === 'quarterly_pro') {
    return Math.round(amountInr / 3);
  }
  return amountInr;
}
