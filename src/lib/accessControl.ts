import type { Timestamp } from 'firebase/firestore';
import {
  EXAM_CATEGORY_LABELS,
  hasActivePass,
  type Exam,
  type ExamCategory,
  type PassPlan,
  type PassPurchase,
  type UpscTreeNode,
  type UserProfile,
  type UserSubscriptionRecord,
} from '../types/platform';
import { isSubscriptionEntitled } from '../data/subscriptionPlans';

// ---------------------------------------------------------------------------
// 1. Exact Tag-Based Access Control Schemas
// ---------------------------------------------------------------------------
export interface AccessScope {
  isAllAccess: boolean;
  allowedCategories: string[];
  allowedExams: string[];
}

export type PricingPlanType = 'single_exam' | 'full_category' | 'combo' | 'all_access';

export interface PricingPlan {
  id: string;
  title: string;
  description: string;
  priceINR: number;
  validityDays: number;
  isActive: boolean;
  badgeText?: string;
  sortOrder: number;
  passType?: PricingPlanType;
  highlights?: string[];
  accessScope: AccessScope;
  updatedAt?: Timestamp;
}

export interface ActiveUserPass {
  id: string;
  planId: string;
  planTitle: string;
  accessScope: AccessScope;
  paymentId: string;
  orderId: string;
  amountINR?: number;
  purchasedAt?: Timestamp | number | null;
  expiresAt: Timestamp | number | null;
  status: 'active' | 'expired' | 'revoked';
}

export interface PaymentReceipt {
  id: string;
  paymentId: string;
  orderId: string;
  uid: string;
  planId: string;
  planTitle: string;
  amountINR: number;
  currency: 'INR';
  provider: 'razorpay' | 'demo' | 'free_coupon' | 'admin_grant';
  accessScope: AccessScope;
  status: 'captured' | 'free_coupon' | 'demo';
  createdAt?: Timestamp;
}

export interface TestAccessDescriptor {
  id?: string;
  examId?: string;
  ancestorExamIds?: string[];
  category?: string;
  title?: string;
  isFree?: boolean;
  isFreeSample?: boolean;
  isDailyDose?: boolean;
  singlePriceINR?: number;
}

export interface ExamOptionDescriptor {
  id: string;
  name: string;
  category: string;
  shortCode?: string;
}

// ---------------------------------------------------------------------------
// 2. Canonical Category Normalization (Supports 'UPSC' <-> 'upsc_psc', etc.)
// ---------------------------------------------------------------------------
export interface CanonicalCategoryOption {
  tag: string; // e.g., 'UPSC', 'Banking', 'SSC', 'CAPF'
  legacySlug: ExamCategory;
  label: string;
}

export const CANONICAL_CATEGORIES: CanonicalCategoryOption[] = [
  { tag: 'UPSC', legacySlug: 'upsc_psc', label: 'UPSC CSE & Services' },
  { tag: 'Banking', legacySlug: 'banking', label: 'Banking (SBI, IBPS, RBI)' },
  { tag: 'SSC', legacySlug: 'ssc', label: 'SSC (CGL, CHSL, CPO)' },
  { tag: 'CAPF', legacySlug: 'capf_ac', label: 'CAPF AC' },
  { tag: 'State PSC', legacySlug: 'state_psc', label: 'State PSCs' },
  { tag: 'Railways', legacySlug: 'railways_insurance', label: 'Railways & Insurance' },
  { tag: 'Defence', legacySlug: 'defence', label: 'Defence (CDS, NDA, AFCAT)' },
  { tag: 'Other', legacySlug: 'other', label: 'Other Competitive Exams' },
];

const CATEGORY_ALIASES: Record<string, string> = {
  upsc: 'UPSC',
  upsc_psc: 'UPSC',
  'upsc cse': 'UPSC',
  'upsc-cse': 'UPSC',
  banking: 'Banking',
  bank: 'Banking',
  'bank exam': 'Banking',
  ssc: 'SSC',
  capf: 'CAPF',
  capf_ac: 'CAPF',
  'capf ac': 'CAPF',
  state_psc: 'State PSC',
  'state psc': 'State PSC',
  'state pscs': 'State PSC',
  railways: 'Railways',
  railways_insurance: 'Railways',
  'railways & insurance': 'Railways',
  defence: 'Defence',
  'defence exams': 'Defence',
  other: 'Other',
};

const TAG_TO_LEGACY_SLUG: Record<string, ExamCategory> = {
  UPSC: 'upsc_psc',
  Banking: 'banking',
  SSC: 'ssc',
  CAPF: 'capf_ac',
  'State PSC': 'state_psc',
  Railways: 'railways_insurance',
  Defence: 'defence',
  Other: 'other',
};

export function normalizeCategoryTag(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = raw.trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  return CATEGORY_ALIASES[lower] || cleaned;
}

export function categoryTagToLegacySlug(raw?: string | null): ExamCategory {
  const canonical = normalizeCategoryTag(raw);
  return TAG_TO_LEGACY_SLUG[canonical] || 'other';
}

export function normalizeExamIdTag(raw?: string | null): string {
  return (raw || '').trim().toLowerCase();
}

export function toMillisSafe(value?: Timestamp | number | Date | null): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) return value.getTime();
  if (typeof (value as Timestamp).toMillis === 'function') {
    return (value as Timestamp).toMillis();
  }
  return 0;
}

// ---------------------------------------------------------------------------
// 3. Single Shared Access Guard: hasTestAccess(activePasses, test)
// ---------------------------------------------------------------------------
export function hasTestAccess(
  userPasses: ActiveUserPass[],
  test: TestAccessDescriptor,
  nowMs: number = Date.now(),
  unlockedItemIds?: Set<string> | string[],
  userSubscriptions?: UserSubscriptionRecord[]
): boolean {
  if (test.isFree === true || test.isFreeSample === true || test.isDailyDose === true) {
    return true;
  }

  if (test.id && unlockedItemIds) {
    if (unlockedItemIds instanceof Set) {
      if (unlockedItemIds.has(test.id)) return true;
    } else if (Array.isArray(unlockedItemIds) && unlockedItemIds.includes(test.id)) {
      return true;
    }
  }

  if (Array.isArray(userSubscriptions) && userSubscriptions.some((s) => isSubscriptionEntitled(s, nowMs))) {
    return true;
  }

  const activePasses = userPasses.filter(
    (p) => p.status === 'active' && toMillisSafe(p.expiresAt) > nowMs
  );
  if (activePasses.length === 0) return false;

  const testCat = normalizeCategoryTag(test.category);
  const testExamIds = new Set<string>();
  if (test.examId) testExamIds.add(normalizeExamIdTag(test.examId));
  if (Array.isArray(test.ancestorExamIds)) {
    for (const aid of test.ancestorExamIds) {
      const norm = normalizeExamIdTag(aid);
      if (norm) testExamIds.add(norm);
    }
  }

  for (const pass of activePasses) {
    const scope = pass.accessScope;
    if (!scope) continue;
    if (scope.isAllAccess === true) return true;

    if (testCat && Array.isArray(scope.allowedCategories)) {
      const matchesCat = scope.allowedCategories.some(
        (c) => normalizeCategoryTag(c) === testCat
      );
      if (matchesCat) return true;
    }

    if (testExamIds.size > 0 && Array.isArray(scope.allowedExams)) {
      const matchesExam = scope.allowedExams.some((eid) =>
        testExamIds.has(normalizeExamIdTag(eid))
      );
      if (matchesExam) return true;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// 4. Plan Classification, Matching, & Legacy Bridge Adapters
// ---------------------------------------------------------------------------
export function classifyPlanType(plan: Pick<PricingPlan, 'passType' | 'accessScope'>): PricingPlanType {
  if (plan.accessScope?.isAllAccess) return 'all_access';
  const cats = (plan.accessScope?.allowedCategories || []).filter(Boolean);
  const exams = (plan.accessScope?.allowedExams || []).filter(Boolean);

  if (plan.passType) return plan.passType;
  if (cats.length > 1 || (cats.length >= 1 && exams.length >= 1)) return 'combo';
  if (cats.length === 1 && exams.length === 0) return 'full_category';
  if (exams.length >= 1) return 'single_exam';
  return 'all_access';
}

export function doesPricingPlanCoverTest(
  plan: Pick<PricingPlan, 'accessScope'>,
  test: TestAccessDescriptor
): boolean {
  const scope = plan.accessScope;
  if (!scope) return false;
  if (scope.isAllAccess) return true;

  const testCat = normalizeCategoryTag(test.category);
  if (
    testCat &&
    Array.isArray(scope.allowedCategories) &&
    scope.allowedCategories.some((c) => normalizeCategoryTag(c) === testCat)
  ) {
    return true;
  }

  const testExamIds = new Set<string>();
  if (test.examId) testExamIds.add(normalizeExamIdTag(test.examId));
  if (Array.isArray(test.ancestorExamIds)) {
    for (const aid of test.ancestorExamIds) {
      const norm = normalizeExamIdTag(aid);
      if (norm) testExamIds.add(norm);
    }
  }
  if (
    testExamIds.size > 0 &&
    Array.isArray(scope.allowedExams) &&
    scope.allowedExams.some((eid) => testExamIds.has(normalizeExamIdTag(eid)))
  ) {
    return true;
  }

  return false;
}

export function findMatchingPlansForTest(
  plans: PricingPlan[],
  test: TestAccessDescriptor
): PricingPlan[] {
  const rankMap: Record<PricingPlanType, number> = {
    single_exam: 1,
    full_category: 2,
    combo: 3,
    all_access: 4,
  };
  return plans
    .filter((p) => p.isActive && doesPricingPlanCoverTest(p, test))
    .sort((a, b) => {
      const ra = rankMap[classifyPlanType(a)] ?? 9;
      const rb = rankMap[classifyPlanType(b)] ?? 9;
      if (ra !== rb) return ra - rb;
      return a.priceINR - b.priceINR;
    });
}

export function passPlanToPricingPlan(plan: PassPlan): PricingPlan {
  const rawCats = Array.isArray(plan.allowedCategories) ? plan.allowedCategories : [];
  const normalizedCats = rawCats.map((c) => normalizeCategoryTag(c)).filter(Boolean);
  const isAllAccess = normalizedCats.length === 0;
  const accessScope: AccessScope = {
    isAllAccess,
    allowedCategories: normalizedCats,
    allowedExams: [],
  };

  return {
    id: plan.id,
    title: plan.name,
    description: plan.description,
    priceINR: plan.priceInr,
    validityDays: plan.durationDays,
    isActive: plan.isActive,
    badgeText: plan.isPopular ? 'Most Popular' : undefined,
    sortOrder: plan.sortOrder,
    passType: classifyPlanType({ accessScope }),
    highlights: plan.highlights || [],
    accessScope,
    updatedAt: plan.updatedAt,
  };
}

export function pricingPlanToPassPlan(plan: PricingPlan): PassPlan {
  const legacyCats: ExamCategory[] = plan.accessScope.isAllAccess
    ? []
    : Array.from(
        new Set(plan.accessScope.allowedCategories.map((c) => categoryTagToLegacySlug(c)))
      );

  const scopeParts: string[] = [];
  if (plan.accessScope.isAllAccess) {
    scopeParts.push('All Competitive Exams');
  } else {
    if (plan.accessScope.allowedCategories.length > 0) {
      scopeParts.push(plan.accessScope.allowedCategories.join(' + '));
    }
    if (plan.accessScope.allowedExams.length > 0) {
      scopeParts.push(`${plan.accessScope.allowedExams.length} Exam(s)`);
    }
  }

  return {
    id: plan.id,
    name: plan.title,
    description: plan.description,
    priceInr: plan.priceINR,
    durationDays: plan.validityDays,
    allowedCategories: legacyCats,
    scopeLabel: scopeParts.join(' · ').slice(0, 80) || 'All Competitive Exams',
    isActive: plan.isActive,
    isPopular: Boolean(plan.badgeText && plan.badgeText.trim().length > 0),
    sortOrder: plan.sortOrder,
    highlights: plan.highlights || [],
    updatedAt: plan.updatedAt,
  };
}

/**
 * Merges `users/{uid}/active_passes` (primary) with legacy `passes` and
 * `profile` into a deduplicated union of `ActiveUserPass[]`.
 */
export function buildUnionActivePasses(
  directActivePasses: ActiveUserPass[],
  legacyPasses: PassPurchase[] = [],
  profile: UserProfile | null = null
): ActiveUserPass[] {
  const byId = new Map<string, ActiveUserPass>();

  for (const ap of directActivePasses) {
    byId.set(ap.paymentId || ap.id, ap);
  }

  for (const lp of legacyPasses) {
    const key = lp.razorpayPaymentId || lp.id;
    if (byId.has(key)) continue;
    const rawCats = Array.isArray(lp.allowedCategories) ? lp.allowedCategories : [];
    const normCats = rawCats.map((c) => normalizeCategoryTag(c)).filter(Boolean);
    byId.set(key, {
      id: lp.id,
      planId: lp.planId,
      planTitle: lp.planName,
      accessScope: {
        isAllAccess: normCats.length === 0,
        allowedCategories: normCats,
        allowedExams: [],
      },
      paymentId: lp.razorpayPaymentId || lp.id,
      orderId: lp.razorpayOrderId || '',
      amountINR: lp.amountInr,
      purchasedAt: lp.purchasedAt || null,
      expiresAt: lp.validUntil || null,
      status: lp.status === 'active' ? 'active' : 'expired',
    });
  }

  // Fallback for admin-granted profile passes that have no separate pass doc yet
  if (byId.size === 0 && profile && hasActivePass(profile)) {
    const cats = Array.isArray(profile.enrolledCategories)
      ? profile.enrolledCategories.map((c) => normalizeCategoryTag(c)).filter(Boolean)
      : [];
    const isAll = profile.hasAllAccessPass === true || cats.length === 0;
    byId.set(profile.lastPassId || 'profile_active_pass', {
      id: profile.lastPassId || 'profile_active_pass',
      planId: profile.activePassPlanId || 'legacy',
      planTitle: profile.activePassName || 'Active Pass',
      accessScope: {
        isAllAccess: isAll,
        allowedCategories: isAll ? [] : cats,
        allowedExams: [],
      },
      paymentId: profile.lastPassId || 'profile_active_pass',
      orderId: '',
      expiresAt: profile.validUntil,
      status: 'active',
    });
  }

  return Array.from(byId.values());
}

/**
 * Collects selectable exams from both `exams` collection and `upscNodes` tree
 * plus well-known defaults so Admin Plan Builder always has rich exam options.
 */
export function buildSelectableExamOptions(
  exams: Exam[],
  upscNodes: UpscTreeNode[]
): ExamOptionDescriptor[] {
  const map = new Map<string, ExamOptionDescriptor>();

  const defaults: ExamOptionDescriptor[] = [
    { id: 'upsc-cse', name: 'UPSC CSE (IAS Prelims & Mains)', category: 'UPSC', shortCode: 'UPSC CSE' },
    { id: 'capf-ac', name: 'UPSC CAPF AC', category: 'CAPF', shortCode: 'CAPF AC' },
    { id: 'sbi-clerk', name: 'SBI Clerk (Junior Associate)', category: 'Banking', shortCode: 'SBI Clerk' },
    { id: 'sbi-po', name: 'SBI PO', category: 'Banking', shortCode: 'SBI PO' },
    { id: 'ibps-po', name: 'IBPS PO', category: 'Banking', shortCode: 'IBPS PO' },
    { id: 'ibps-clerk', name: 'IBPS Clerk', category: 'Banking', shortCode: 'IBPS Clerk' },
    { id: 'ssc-cgl', name: 'SSC CGL', category: 'SSC', shortCode: 'SSC CGL' },
    { id: 'ssc-chsl', name: 'SSC CHSL', category: 'SSC', shortCode: 'SSC CHSL' },
  ];
  for (const d of defaults) {
    map.set(d.id, d);
  }

  for (const ex of exams) {
    if (!ex.isActive) continue;
    const cat = normalizeCategoryTag(ex.category || inferCategoryFromLabel(ex.name));
    map.set(ex.id, {
      id: ex.id,
      name: ex.name,
      category: cat || 'Other',
      shortCode: ex.shortCode,
    });
  }

  for (const node of upscNodes) {
    if (node.nodeType !== 'exam' && node.nodeType !== 'sub_exam') continue;
    const cat = inferCategoryFromLabel(`${node.title} ${node.shortCode || ''}`);
    map.set(node.id, {
      id: node.id,
      name: node.title,
      category: cat,
      shortCode: node.shortCode,
    });
  }

  return Array.from(map.values()).sort(
    (a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)
  );
}

export function inferCategoryFromLabel(text: string): string {
  const lower = (text || '').toLowerCase();
  if (/bank|sbi|ibps|rbi|nabard|clerk|\bpo\b/.test(lower)) return 'Banking';
  if (/ssc|cgl|chsl|mts|cpo|steno/.test(lower)) return 'SSC';
  if (/capf|assistant commandant/.test(lower)) return 'CAPF';
  if (/uppcs|bpsc|mpsc|\bras\b|kpsc|tnpsc|wbcs|state psc/.test(lower)) return 'State PSC';
  if (/railway|rrb|ntpc|lic|insurance/.test(lower)) return 'Railways';
  if (/nda|cds|afcat|defence/.test(lower)) return 'Defence';
  if (/upsc|ias|civil|cse|prelims|mains|csat/.test(lower)) return 'UPSC';
  return 'UPSC';
}

export function describeAccessScope(
  scope: AccessScope,
  examOptions: ExamOptionDescriptor[] = []
): { summary: string; items: string[] } {
  if (scope.isAllAccess) {
    return {
      summary: 'All Competitive Exams (Unlimited)',
      items: ['All Categories: UPSC, Banking, SSC, CAPF, State PSC, Railways & Defence'],
    };
  }
  const examNameById = new Map(examOptions.map((e) => [e.id.toLowerCase(), e.name]));
  const items: string[] = [];

  for (const cat of scope.allowedCategories || []) {
    const norm = normalizeCategoryTag(cat);
    const legacy = categoryTagToLegacySlug(norm);
    items.push(`Full ${norm} Pack (${EXAM_CATEGORY_LABELS[legacy] || norm})`);
  }
  for (const eid of scope.allowedExams || []) {
    const label = examNameById.get(eid.toLowerCase()) || eid;
    items.push(`Exam: ${label}`);
  }

  if (items.length === 0) {
    return { summary: 'Custom Exam Pass', items: ['Selected Mock Tests'] };
  }
  const summary =
    scope.allowedCategories.length > 0 && scope.allowedExams.length > 0
      ? `${scope.allowedCategories.join(' + ')} + ${scope.allowedExams.length} Exam(s)`
      : scope.allowedCategories.length > 0
      ? scope.allowedCategories.join(' + ')
      : scope.allowedExams
          .slice(0, 2)
          .map((id) => examNameById.get(id.toLowerCase()) || id)
          .join(' + ') + (scope.allowedExams.length > 2 ? ` +${scope.allowedExams.length - 2}` : '');

  return { summary, items };
}

// Starter Tag-Based Pricing Plans for one-click admin seeding
export const STARTER_PRICING_PLANS: Array<Omit<PricingPlan, 'updatedAt'>> = [
  {
    id: 'plan_sbi_clerk_single',
    title: 'SBI Clerk Single Pass',
    description: 'Focused prelims & mains mock tests, sectional drills, and error notebook strictly for SBI Clerk.',
    priceINR: 199,
    validityDays: 180,
    isActive: true,
    sortOrder: 1,
    passType: 'single_exam',
    highlights: [
      'Full-length SBI Clerk Prelims & Mains Mocks',
      'Sectional Quant, Reasoning & English Drills',
      'Auto Error Notebook & Percentile Autopsy',
    ],
    accessScope: {
      isAllAccess: false,
      allowedCategories: [],
      allowedExams: ['sbi-clerk'],
    },
  },
  {
    id: 'plan_complete_banking_pack',
    title: 'Complete Banking Pack',
    description: 'Unlock every Banking mock series including SBI PO, SBI Clerk, IBPS PO, IBPS Clerk, and RBI tests.',
    priceINR: 399,
    validityDays: 180,
    isActive: true,
    badgeText: 'Best Value',
    sortOrder: 2,
    passType: 'full_category',
    highlights: [
      'All Banking Category Exams & Sectional Timers',
      'Live All-India Benchmarks & Speed Drills',
      '6 Months Unlimited Re-Attempts',
    ],
    accessScope: {
      isAllAccess: false,
      allowedCategories: ['Banking'],
      allowedExams: [],
    },
  },
  {
    id: 'plan_upsc_banking_combo',
    title: 'UPSC + Banking Combo',
    description: 'Dual-track coverage unlocking every UPSC CSE Prelims/Mains paper alongside the full Banking Pack.',
    priceINR: 699,
    validityDays: 365,
    isActive: true,
    badgeText: 'Most Popular',
    sortOrder: 3,
    passType: 'combo',
    highlights: [
      'All UPSC CSE Prelims, CSAT & Mains QCAB Papers',
      'All Banking Category Exams (SBI, IBPS, RBI)',
      '1 Year Full Validity + AI Study Coach',
    ],
    accessScope: {
      isAllAccess: false,
      allowedCategories: ['UPSC', 'Banking'],
      allowedExams: [],
    },
  },
  {
    id: 'plan_mega_all_access',
    title: 'UPSC + Banking + SSC Mega Pass',
    description: 'Complete All-Access ScoreVault Pass unlocking every current and future exam category for 365 days.',
    priceINR: 999,
    validityDays: 365,
    isActive: true,
    badgeText: 'All-Access',
    sortOrder: 4,
    passType: 'all_access',
    highlights: [
      'Unlimited Access to UPSC, Banking, SSC, CAPF & State PSC',
      'Every New Mock Test Added During Validity',
      'Priority AI Mistake-Twin Drills & Study Planner',
    ],
    accessScope: {
      isAllAccess: true,
      allowedCategories: [],
      allowedExams: [],
    },
  },
];
