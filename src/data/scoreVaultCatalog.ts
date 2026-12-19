import type { AccessScope, PricingPlan, PricingPlanType } from '../lib/accessControl';
import type { ExamCategory, PassPlan } from '../types/platform';

/**
 * Authoritative Business, Legal Entity & Contact Context for SCORE VAULT.
 * Used identically across Home, Passes, Checkout, Footer, About/Contact, and all Legal Policies.
 */
export const SCORE_VAULT_BUSINESS = {
  brandName: 'Score Vault',
  legalStructure: 'Sole Proprietorship',
  proprietor: 'Varijakshi K',
  legalEntityLine: 'Sole Proprietorship (Proprietor: Varijakshi K)',
  udyamNumber: 'UDYAM-KR-24-0085814',
  udyamClassification: 'Micro enterprise, Services, NIC 85500 - Educational support services',
  nicCode: 'NIC 85500 - Educational support services',
  address:
    '677/A, Sri Laxminarayana Nilaya, Near Nagalingeshwara Temple, KHB Colony, 2nd Stage, Vinoba Nagar, Shivamogga - 577204, Karnataka, India',
  cityState: 'Shivamogga, Karnataka, India',
  supportPhone: '',
  supportEmail: 'scorevault47@gmail.com',
  supportHours: 'Mon–Sat, 9:00 AM – 7:00 PM IST',
  jurisdiction: 'Shivamogga, Karnataka, India',
  positioningStatement:
    'Score Vault is an independent Indian banking exam preparation, educational support, study material, and mock-test platform operated as a Sole Proprietorship by Varijakshi K (Udyam: UDYAM-KR-24-0085814, NIC 85500 - Educational support services).',
  nonAffiliationStatement:
    'Score Vault is a private educational support and test-preparation platform. It is not affiliated with, endorsed by, or officially connected to SBI, IBPS, RBI, or any government department or recruitment agency. Mock tests and study materials are educational practice aids and do not guarantee examination selection or employment.',
} as const;

export type PassFilterCategory = 'single' | 'multiple' | 'combo';

export interface FixedBankingCourseSpec {
  id: string;
  title: string;
  passCategory: PassFilterCategory;
  passType: PricingPlanType;
  priceINR: number;
  formattedPrice: string;
  shortTag: string;
  badgeText: string;
  validityDays: number;
  validityLabel: string;
  summary: string;
  inclusions: string[];
  allowedCategories: ExamCategory[];
  accessScope: AccessScope;
  isPopular: boolean;
  sortOrder: number;
}

/**
 * Exact Pre-Made Fixed Banking Passes & Combos (INR ₹).
 */
export const FIXED_BANKING_COURSES: FixedBankingCourseSpec[] = [
  {
    id: 'course_sbi_clerk_499',
    title: 'SBI Clerk Pass',
    passCategory: 'single',
    passType: 'single_exam',
    priceINR: 499,
    formattedPrice: '₹499',
    shortTag: 'Single Exam',
    badgeText: 'Single Exam',
    validityDays: 180,
    validityLabel: '6 Months Validity',
    summary: 'SBI Clerk Prelims & Mains mock tests, study notes, and banking awareness PDFs',
    inclusions: [
      'Prelims & Mains full-length mock tests',
      'Sectional & topic-wise practice tests',
      'Study notes & banking awareness PDFs',
      'Detailed solutions & Mistake Vault',
    ],
    allowedCategories: ['banking'],
    accessScope: {
      isAllAccess: false,
      allowedCategories: [],
      allowedExams: ['sbi-clerk'],
    },
    isPopular: false,
    sortOrder: 1,
  },
  {
    id: 'course_ibps_clerk_499',
    title: 'IBPS Clerk Pass',
    passCategory: 'single',
    passType: 'single_exam',
    priceINR: 499,
    formattedPrice: '₹499',
    shortTag: 'Single Exam',
    badgeText: 'Single Exam',
    validityDays: 180,
    validityLabel: '6 Months Validity',
    summary: 'IBPS Clerk sectional tests, full-length mock tests, and practice sets',
    inclusions: [
      'Prelims & Mains full-length mock tests',
      'Quant, Reasoning & English sectional tests',
      'Exam-oriented practice sets',
      'Detailed solutions & analytics',
    ],
    allowedCategories: ['banking'],
    accessScope: {
      isAllAccess: false,
      allowedCategories: [],
      allowedExams: ['ibps-clerk'],
    },
    isPopular: false,
    sortOrder: 2,
  },
  {
    id: 'course_sbi_ibps_po_999',
    title: 'SBI PO & IBPS PO Pass',
    passCategory: 'multiple',
    passType: 'combo',
    priceINR: 999,
    formattedPrice: '₹999',
    shortTag: 'Multiple Exam',
    badgeText: 'Multiple Exam',
    validityDays: 180,
    validityLabel: '6 Months Validity',
    summary: 'SBI PO & IBPS PO Prelims & Mains test series and subject modules',
    inclusions: [
      'SBI PO & IBPS PO Prelims + Mains mock tests',
      'Quantitative Aptitude & Reasoning modules',
      'English & General/Banking Awareness notes',
      'Detailed solutions & Mistake Vault',
    ],
    allowedCategories: ['banking'],
    accessScope: {
      isAllAccess: false,
      allowedCategories: [],
      allowedExams: ['sbi-po', 'ibps-po'],
    },
    isPopular: true,
    sortOrder: 3,
  },
  {
    id: 'course_banking_combo_1499',
    title: 'Banking All-in-One Combo',
    passCategory: 'combo',
    passType: 'combo',
    priceINR: 1499,
    formattedPrice: '₹1,499',
    shortTag: 'Combo',
    badgeText: 'Combo',
    validityDays: 365,
    validityLabel: '12 Months Validity',
    summary: 'All SBI, IBPS & RBI mock tests, sectional drills, and study modules',
    inclusions: [
      'SBI Clerk, IBPS Clerk, SBI PO, IBPS PO, SBI CBO & RBI access',
      'All Prelims, Mains & sectional mock tests',
      'Study notes & banking awareness PDFs',
      '12 months validity · Mistake Vault',
    ],
    allowedCategories: ['banking'],
    accessScope: {
      isAllAccess: false,
      allowedCategories: ['Banking'],
      allowedExams: ['sbi-clerk', 'ibps-clerk', 'sbi-po', 'ibps-po', 'sbi-cbo', 'rbi-grade-b'],
    },
    isPopular: true,
    sortOrder: 4,
  },
];

export const FIXED_BANKING_PASS_PLANS: PassPlan[] = FIXED_BANKING_COURSES.map((course) => ({
  id: course.id,
  name: course.title,
  description: course.summary,
  priceInr: course.priceINR,
  durationDays: course.validityDays,
  allowedCategories: course.allowedCategories,
  scopeLabel: course.shortTag,
  isActive: true,
  isPopular: course.isPopular,
  sortOrder: course.sortOrder,
  highlights: course.inclusions,
}));

export const FIXED_BANKING_PRICING_PLANS: PricingPlan[] = FIXED_BANKING_COURSES.map((course) => ({
  id: course.id,
  title: course.title,
  description: course.summary,
  priceINR: course.priceINR,
  validityDays: course.validityDays,
  isActive: true,
  badgeText: course.badgeText,
  sortOrder: course.sortOrder,
  passType: course.passType,
  highlights: course.inclusions,
  accessScope: course.accessScope,
}));

export const FIXED_COURSE_PRICE_MAP: Record<string, number> = FIXED_BANKING_COURSES.reduce(
  (acc, c) => {
    acc[c.id] = c.priceINR;
    return acc;
  },
  {} as Record<string, number>
);
