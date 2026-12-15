import type {
  ChatbotFaqItem,
  CouponCode,
  PassPlan,
  SiteSettings,
} from '../types/platform';
import { FIXED_BANKING_PASS_PLANS, SCORE_VAULT_BUSINESS } from './scoreVaultCatalog';

export const DEFAULT_CHATBOT_FAQS: ChatbotFaqItem[] = [
  {
    id: 'faq_free_sample_monthly',
    question: 'What free mock tests are available before buying a course?',
    keywords: ['free', 'sample', 'monthly', 'all-india', 'live', 'trial'],
    answer:
      'SCORE VAULT offers two free educational options: (1) a permanent full-length Free Sample Mock Test per exam category so you can test our interface, timer, solutions, and analytics before enrolling, and (2) a Monthly Free All-India Live Mock Test with rank/percentile analysis and detailed solutions. Both are strictly educational with no cash prizes or lucky draws.',
    isActive: true,
  },
  {
    id: 'faq_course_pricing',
    question: 'What are the Banking Exam course prices and what is included?',
    keywords: ['price', 'pricing', 'sbi', 'ibps', 'clerk', 'po', 'combo', '499', '999', '1499'],
    answer:
      'All initial banking courses have fixed, one-time INR pricing with zero hidden fees: SBI Clerk Foundation & Mock Test Course (₹499), IBPS Clerk Complete Preparation & Test Series (₹499), SBI PO & IBPS PO Banking Mastery Pack (₹999), and Banking All-in-One Combo for SBI + IBPS Clerk & PO (₹1,499).',
    isActive: true,
  },
  {
    id: 'faq_course_access_validity',
    question: 'How soon is course access activated and how long is validity?',
    keywords: ['access', 'validity', 'activate', 'instant', 'days', 'renewal'],
    answer:
      'Course access is activated immediately upon payment confirmation via Razorpay (UPI, Cards, NetBanking). Standard courses carry 180-day validity and the Banking All-in-One Combo carries 365-day validity. All courses are one-time purchases with no automatic recurring renewals.',
    isActive: true,
  },
  {
    id: 'faq_payment_confirmation',
    question: 'How do I get a payment confirmation or receipt?',
    keywords: ['payment', 'receipt', 'confirmation', 'razorpay', 'gmail', 'invoice'],
    answer:
      'Once your payment succeeds, your enrolled course appears immediately under Purchased Courses with its Payment ID and validity date. You can also email a formatted receipt directly via Gmail or submit a Course / Payment Query using the bottom-corner Query button.',
    isActive: true,
  },
  {
    id: 'faq_refund_rules',
    question: 'What is SCORE VAULT’s Refund and Cancellation Policy?',
    keywords: ['refund', 'cancel', 'cancellation', 'duplicate', 'return', 'days'],
    answer:
      'Duplicate charges, failed activations, or unused course enrollments cancelled within 48 hours (before attempting any paid mock test or downloading paid study PDFs) qualify for a full refund. Approved refunds are processed back to your original payment source within 5–7 business days. Write to scorevault47@gmail.com or submit a query via the corner button with your Payment ID.',
    isActive: true,
  },
  {
    id: 'faq_educational_positioning',
    question: 'Is SCORE VAULT affiliated with SBI or IBPS, or does it guarantee selection?',
    keywords: ['affiliated', 'sbi', 'ibps', 'government', 'guarantee', 'selection'],
    answer:
      'No. SCORE VAULT (Sole Proprietorship — Proprietor: Varijakshi K, Udyam: UDYAM-KR-24-0085814) is an independent private educational support and mock-test platform. We are not affiliated with SBI, IBPS, or any government body, and our practice resources do not guarantee exam selection or employment.',
    isActive: true,
  },
];

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteTitle: SCORE_VAULT_BUSINESS.brandName,
  domain: 'scorevault.in',
  heroKicker: 'SCORE VAULT',
  heroHeadline: 'SCORE VAULT',
  heroSubtitle: 'Enter Sharp. Leave Unstoppable.',
  heroCtaLabel: 'Explore Exams',
  heroCtaNote: '',
  footerDisclaimer: SCORE_VAULT_BUSINESS.nonAffiliationStatement,
  announcementText:
    'SBI Clerk, IBPS Clerk, SBI PO & IBPS PO Mock Test Series now open — Transparent Fixed INR Pricing.',
  showAnnouncement: false,
  freeTrialLimit: 1,
  maintenanceMode: false,
  dailyQuizEnabled: false,
  dailyQuizTestId: '',
  dailyQuizTitle: '',
  calendarEnabled: true,
  leaderboardEnabled: true,
  passesEnabled: true,
  doubtSolverEnabled: false,
  chatbotEnabled: false,
  chatbotWelcome: '',
  supportPhone: '',
  supportEmail: SCORE_VAULT_BUSINESS.supportEmail,
  supportHours: SCORE_VAULT_BUSINESS.supportHours,
  chatbotFaqs: DEFAULT_CHATBOT_FAQS,
  freeSampleEnabled: true,
  freeSampleTestId: '',
  freeSampleTitle: 'Free Sample Full-Length Mock Test',
  freeSampleSubtitle:
    '1 permanent full-length free sample mock test per exam category so you can evaluate the CBT interface, timer, solutions, and analytics before purchasing.',
  monthlyFreeMockEnabled: true,
  monthlyFreeMockStatus: 'scheduled',
  monthlyFreeMockTestId: '',
  monthlyFreeMockExamName: 'SBI & IBPS Banking Combined Prelims',
  monthlyFreeMockTitle: 'Monthly Free All-India Live Mock Test',
  monthlyFreeMockOpenAt: '2026-12-20T09:00',
  monthlyFreeMockCloseAt: '2026-12-21T21:00',
  monthlyFreeMockResultsVisible: true,
  businessBrandName: SCORE_VAULT_BUSINESS.brandName,
  businessProprietor: SCORE_VAULT_BUSINESS.proprietor,
  businessUdyamNumber: SCORE_VAULT_BUSINESS.udyamNumber,
  businessAddress: SCORE_VAULT_BUSINESS.address,
  paymentGatewayStatus: 'active',
  policyTermsNote: '',
  policyPrivacyNote: '',
  policyRefundNote: '',
  referralEnabled: true,
  referralReferrerRewardInr: 30,
  referralFriendRewardInr: 20,
  referralShareMessage:
    'Prepare for SBI & IBPS Clerk and PO exams on SCORE VAULT with realistic CBT mock tests and structured study notes.',
  gamificationEnabled: true,
  trackMoverStyle: 'vault_cruiser',
  trackTitle: 'Banking Mastery Track',
  pointsPerTestCompletion: 100,
  pointsPassBonus: 60,
  pointsPerCorrectAnswer: 5,
  minPassPercentage: 40,
  advanceWithoutPassing: true,
  pointsPerLevel: 150,
  totalTrackLevels: 10,
  pointsToCashEnabled: false,
  pointsPerCashUnit: 100,
  rupeesPerCashUnit: 10,
  minPointsToConvert: 100,
  maxMonthlyCashoutInr: 1000,
  requireMicPrePrompt: true,
  voiceInputEnabled: true,
  manualQrModeEnabled: false,
  manualQrImageDataUrl: '',
  manualQrPayeeName: 'SCORE VAULT · Varijakshi K',
  manualQrUpiId: '',
  showSidebarFeedbackButton: true,
};

export const DEFAULT_COUPONS: Omit<CouponCode, 'createdAt' | 'updatedAt'>[] = [];

export const DEFAULT_PASS_PLANS: PassPlan[] = FIXED_BANKING_PASS_PLANS;
