import type { Timestamp } from 'firebase/firestore';
export type {
  AccessScope,
  ActiveUserPass,
  PaymentReceipt,
  PricingPlan,
  PricingPlanType,
} from '../lib/accessControl';

export const BOOTSTRAP_ADMIN_EMAIL = 'scorevault47@gmail.com';
export const BOOTSTRAP_CO_OWNER_EMAIL = 'prajwal.gkvk@gmail.com';

export const LIMITS = {
  siteTitleMin: 2,
  siteTitleMax: 60,
  heroHeadlineMin: 5,
  heroHeadlineMax: 160,
  heroSubtitleMin: 10,
  heroSubtitleMax: 400,
  announcementMax: 240,
  planNameMin: 2,
  planNameMax: 80,
  planDescMin: 5,
  planDescMax: 260,
  examNameMin: 2,
  examNameMax: 100,
  examCodeMin: 2,
  examCodeMax: 24,
  examDescMin: 5,
  examDescMax: 360,
  subjectNameMin: 2,
  subjectNameMax: 100,
  testTitleMin: 3,
  testTitleMax: 140,
  testDescMin: 5,
  testDescMax: 400,
  topicMin: 2,
  topicMax: 80,
  promptMin: 5,
  promptMax: 2000,
  optionMin: 1,
  optionMax: 500,
  explanationMin: 5,
  explanationMax: 2000,
} as const;

export type ExamCategory =
  | 'banking'
  | 'ssc'
  | 'upsc_psc'
  | 'capf_ac'
  | 'state_psc'
  | 'railways_insurance'
  | 'defence'
  | 'other';

export const PRIMARY_EXAM_CATEGORIES: ExamCategory[] = [
  'banking',
  'ssc',
  'upsc_psc',
  'capf_ac',
  'state_psc',
  'railways_insurance',
];

export const ALL_EXAM_CATEGORIES: ExamCategory[] = [
  'banking',
  'ssc',
  'upsc_psc',
  'capf_ac',
  'state_psc',
  'railways_insurance',
  'defence',
  'other',
];

export const EXAM_CATEGORY_LABELS: Record<ExamCategory, string> = {
  banking: 'Bank Exam',
  ssc: 'SSC',
  upsc_psc: 'UPSC CSE',
  capf_ac: 'CAPF AC',
  state_psc: 'State PSCs',
  railways_insurance: 'Railways & Insurance',
  defence: 'Defence Exams',
  other: 'Other Competitive Exams',
};

export type ExamNodeType = 'category' | 'organization' | 'exam';
export type TestType = 'full' | 'sectional' | 'subject' | 'pyp' | 'gamified_sprint';
export type QuestionType =
  | 'single_mcq'
  | 'multi_statement'
  | 'pair_matching'
  | 'assertion_reason'
  | 'passage_set';
export type ExamMode = 'timed' | 'practice';
export type PaymentProvider = 'razorpay' | 'demo' | 'free_coupon' | 'admin_grant';

export type AdminPermission =
  | 'view_overview'
  | 'manage_curriculum'
  | 'manage_questions'
  | 'manage_calendar'
  | 'manage_plans'
  | 'manage_coupons'
  | 'manage_referrals'
  | 'manage_users'
  | 'manage_banners'
  | 'manage_push'
  | 'manage_chatbot'
  | 'manage_appearance'
  | 'manage_gamification'
  | 'view_user_locations'
  | 'drive_sheet_view'
  | 'drive_sheet_comment'
  | 'drive_sheet_edit'
  | 'manage_team';

export type DriveAccessLevel = 'none' | 'view' | 'comment' | 'edit';

export const DRIVE_ACCESS_LEVELS: DriveAccessLevel[] = ['none', 'view', 'comment', 'edit'];

export const DRIVE_ACCESS_RANK: Record<DriveAccessLevel, number> = {
  none: 0,
  view: 1,
  comment: 2,
  edit: 3,
};

export const DRIVE_ACCESS_META: Record<
  DriveAccessLevel,
  {
    label: string;
    shortLabel: string;
    googleRole: 'reader' | 'commenter' | 'writer' | null;
    description: string;
  }
> = {
  none: {
    label: 'No Access',
    shortLabel: 'No Access',
    googleRole: null,
    description: 'Cannot browse, open, or modify linked Google Sheets & Drive folders.',
  },
  view: {
    label: 'View Only',
    shortLabel: 'View',
    googleRole: 'reader',
    description: 'Can browse and open linked Sheets & Drive image folders in read-only mode.',
  },
  comment: {
    label: 'Comment',
    shortLabel: 'Comment',
    googleRole: 'commenter',
    description: 'Includes View plus ability to copy Sheet/Drive links and leave review comments.',
  },
  edit: {
    label: 'Edit & Create',
    shortLabel: 'Edit',
    googleRole: 'writer',
    description: 'Full access to create new exam Sheets & folders, link existing files, and share with teammates.',
  },
};

export const DRIVE_SHEET_PERMISSIONS: AdminPermission[] = [
  'drive_sheet_view',
  'drive_sheet_comment',
  'drive_sheet_edit',
];

export function driveAccessPermissionsForLevel(level: DriveAccessLevel): AdminPermission[] {
  if (level === 'edit') return ['drive_sheet_view', 'drive_sheet_comment', 'drive_sheet_edit'];
  if (level === 'comment') return ['drive_sheet_view', 'drive_sheet_comment'];
  if (level === 'view') return ['drive_sheet_view'];
  return [];
}

export function normalizeDriveAccessLevel(raw: unknown): DriveAccessLevel {
  if (raw === 'edit' || raw === 'comment' || raw === 'view' || raw === 'none') {
    return raw;
  }
  return 'none';
}

export function getEffectiveDriveAccessLevel(
  source?: { level?: number; driveAccessLevel?: DriveAccessLevel; permissions?: AdminPermission[] } | null,
  isOwner = false
): DriveAccessLevel {
  if (isOwner || (source && source.level === 0)) return 'edit';
  if (!source) return 'none';
  if (source.driveAccessLevel) {
    return normalizeDriveAccessLevel(source.driveAccessLevel);
  }
  const perms = new Set(source.permissions || []);
  if (perms.has('drive_sheet_edit')) return 'edit';
  if (perms.has('drive_sheet_comment')) return 'comment';
  if (perms.has('drive_sheet_view')) return 'view';
  return 'none';
}

export function getMaxGrantableDriveAccessLevel(
  actor: { isRootOwner?: boolean; level?: number; driveAccessLevel?: DriveAccessLevel; permissions?: AdminPermission[] }
): DriveAccessLevel {
  if (actor.isRootOwner || actor.level === 0) return 'edit';
  return getEffectiveDriveAccessLevel(actor, false);
}

export function applyDriveAccessLevelToPermissions(
  permissions: AdminPermission[],
  level: DriveAccessLevel
): AdminPermission[] {
  const withoutDrive = permissions.filter(
    (p) => p !== 'drive_sheet_view' && p !== 'drive_sheet_comment' && p !== 'drive_sheet_edit'
  );
  return Array.from(new Set([...withoutDrive, ...driveAccessPermissionsForLevel(level)]));
}

export const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'view_overview',
  'manage_curriculum',
  'manage_questions',
  'manage_calendar',
  'manage_plans',
  'manage_coupons',
  'manage_referrals',
  'manage_users',
  'manage_banners',
  'manage_push',
  'manage_chatbot',
  'manage_appearance',
  'view_user_locations',
  'drive_sheet_view',
  'drive_sheet_comment',
  'drive_sheet_edit',
  'manage_team',
];

export type GovernanceLevel = 0 | 1 | 2 | 3;

export interface GovernanceTierMeta {
  level: GovernanceLevel;
  tierLabel: string;
  uniqueName: string;
  shortBadge: string;
  canDelegateTo: GovernanceLevel[];
  description: string;
}

export const GOVERNANCE_TIERS: Record<GovernanceLevel, GovernanceTierMeta> = {
  0: {
    level: 0,
    tierLabel: 'Owner',
    uniqueName: 'Vault Sovereign (Owner)',
    shortBadge: 'Owner',
    canDelegateTo: [0, 1, 2, 3],
    description:
      'Top authority with full platform control. Can appoint unlimited Co-Owners as well as Level 3, Level 2, and Level 1 Admins.',
  },
  1: {
    level: 1,
    tierLabel: 'Level 3 Admin',
    uniqueName: 'Chief Commander',
    shortBadge: 'Level 3 Admin',
    canDelegateTo: [2, 3],
    description:
      'Senior executive administrator beneath Owners. Can supervise and delegate subset permissions to Level 2 and Level 1 Admins.',
  },
  2: {
    level: 2,
    tierLabel: 'Level 2 Admin',
    uniqueName: 'Operations Director',
    shortBadge: 'Level 2 Admin',
    canDelegateTo: [3],
    description:
      'Mid-tier operations administrator. Can supervise and delegate subset permissions to Level 1 Admins.',
  },
  3: {
    level: 3,
    tierLabel: 'Level 1 Admin',
    uniqueName: 'Track Moderator',
    shortBadge: 'Level 1 Admin',
    canDelegateTo: [],
    description:
      'Frontline operational administrator directly above Users/Learners. Cannot appoint further admins.',
  },
};

export function getGovernanceTierMeta(
  level: number,
  isPrimaryFounder = false
): GovernanceTierMeta {
  const clamped = (level <= 0 ? 0 : level === 1 ? 1 : level === 2 ? 2 : 3) as GovernanceLevel;
  const base = GOVERNANCE_TIERS[clamped];
  if (clamped === 0 && isPrimaryFounder) {
    return {
      ...base,
      uniqueName: 'Ultimate Owner',
      shortBadge: 'Ultimate Owner',
    };
  }
  if (clamped === 0) {
    return {
      ...base,
      uniqueName: 'Co-Owner',
      shortBadge: 'Co-Owner',
    };
  }
  return base;
}

export type TrackMoverStyle =
  | 'vault_cruiser'
  | 'scholar_rocket'
  | 'golden_compass'
  | 'phoenix_glider';

export const ADMIN_PERMISSION_META: Record<
  AdminPermission,
  { label: string; description: string }
> = {
  view_overview: {
    label: 'Overview & Analytics',
    description: 'View platform KPIs, attempt volume, and revenue dashboard.',
  },
  manage_curriculum: {
    label: 'Exam Tree & Mock Tests',
    description: 'Create, edit, publish, or delete Exams, Subjects, and Mock Tests.',
  },
  manage_questions: {
    label: 'Test & CSV/JSON Importer',
    description: 'Import CSV or JSON tests and Active Recall sheets inside the exam tree.',
  },
  manage_calendar: {
    label: 'Test Calendar & Push Alerts',
    description:
      'Add, edit, hide, or delete official test dates on the calendar and trigger push alerts.',
  },
  manage_plans: {
    label: 'Pass Plans & Pricing',
    description: 'Create or edit subscription pass tiers, prices, and durations.',
  },
  manage_coupons: {
    label: 'Coupon Codes',
    description: 'Create, edit, pause, or delete checkout discount coupon codes.',
  },
  manage_referrals: {
    label: 'Refer & Earn Program',
    description: 'Configure sharer/friend wallet rewards and inspect referral claims.',
  },
  manage_users: {
    label: 'Users & Customer Passes',
    description: 'Edit student accounts, grant/extend/revoke passes, or remove users.',
  },
  manage_banners: {
    label: 'Banners, Ads & Broadcasts',
    description: 'Publish top banners, urgent alerts, entry welcome popups, and spotlight offers.',
  },
  manage_push: {
    label: 'Push & Phone Notifications',
    description: 'Send instant website bell and phone push alerts to users, even when offline or logged out.',
  },
  manage_chatbot: {
    label: 'Chatbot & Support Desk',
    description: 'Manage customer care contact info and quick preloaded queries.',
  },
  manage_appearance: {
    label: 'Site Text, Hero, Footer & Features',
    description:
      'Edit homepage hero text, footer text, daily quiz, feature visibility switches, and maintenance mode.',
  },
  manage_gamification: {
    label: 'Journey Track & Gamification',
    description: 'Control the moving track token, points per test, pass bonus, and level progression rules.',
  },
  view_user_locations: {
    label: 'User Locations & Live Map',
    description: 'View users’ entered locations and exact Google GPS locations (only active when enabled by an Owner).',
  },
  drive_sheet_view: {
    label: 'Drive & Sheets: View',
    description: 'Browse and open linked Google Sheets & Drive image folders (read-only).',
  },
  drive_sheet_comment: {
    label: 'Drive & Sheets: Comment',
    description: 'Includes View plus copying links and commenting on linked Sheets & Drive files.',
  },
  drive_sheet_edit: {
    label: 'Drive & Sheets: Edit & Create',
    description: 'Full access to create new exam Sheets & folders, link files, and share with team members.',
  },
  manage_team: {
    label: 'Delegate Admins & Hierarchy',
    description: 'Appoint and supervise lower-tier admins beneath their level with subset access.',
  },
};

export type BannerSlot =
  | 'top_bar'
  | 'urgent_alert'
  | 'welcome_ad'
  | 'promo_spotlight'
  | 'floating_offer';

export type BannerAudience = 'all' | 'new_visitors' | 'free_users' | 'pass_holders';
export type BannerTheme = 'royal' | 'urgent' | 'emerald' | 'amber' | 'slate';
export type BannerCtaAction = 'none' | 'passes' | 'refer' | 'exams' | 'leaderboard' | 'planner';

export interface BroadcastBanner {
  id: string;
  slot: BannerSlot;
  audience: BannerAudience;
  theme: BannerTheme;
  badgeText: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaAction: BannerCtaAction;
  ctaUrl?: string; // optional https:// or /internal link (also triggered on X close when configured)
  imageUrl?: string; // optional banner image URL
  highlightCode: string; // optional coupon/promo code badge
  dismissible: boolean;
  priority: number;
  isActive: boolean;
  createdBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type RevisionTag =
  | 'wild_guess'
  | 'lack_of_knowledge'
  | 'silly_mistake'
  | 'time_trap'
  | 'important';


export interface AdminHierarchyMember {
  id: string; // normalized lowercase email
  email: string;
  displayName: string;
  roleTitle: string;
  level: number; // 0 = Root Owner, 1 = Sub-Admin, 2 = Sub-Sub-Admin, ...
  parentEmail: string; // immediate superior's email ('' for Level 0)
  ancestorPath: string[]; // ordered chain of superiors from Level 0 down to immediate parent
  permissions: AdminPermission[];
  driveAccessLevel?: DriveAccessLevel;
  isActive: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AdminAuditLog {
  id: string;
  actorEmail: string;
  actorName: string;
  actorRoleTitle: string;
  actorLevel: number;
  parentEmail: string;
  ancestorPath: string[];
  action: string;
  category: AdminPermission | 'system';
  targetLabel: string;
  details: string;
  createdAt?: Timestamp;
}

export interface SectionTimerConfig {
  section: string;
  durationMinutes: number;
}

export interface ChatbotFaqItem {
  id: string;
  question: string;
  keywords: string[];
  answer: string;
  isActive: boolean;
}

export interface SiteSettings {
  siteTitle: string;
  domain?: string;
  heroKicker?: string;
  heroHeadline: string;
  heroSubtitle: string;
  heroCtaLabel?: string;
  heroCtaNote?: string;
  footerDisclaimer?: string;
  announcementText: string;
  showAnnouncement: boolean;
  freeTrialLimit: number;
  maintenanceMode: boolean;
  dailyQuizEnabled?: boolean;
  dailyQuizTestId?: string;
  dailyQuizTitle?: string;
  dailyQuizSubtitle?: string;
  calendarEnabled?: boolean;
  leaderboardEnabled?: boolean;
  passesEnabled?: boolean;
  doubtSolverEnabled?: boolean;
  chatbotEnabled?: boolean;
  chatbotWelcome?: string;
  supportPhone?: string;
  supportEmail?: string;
  supportHours?: string;
  showPublicContactInfo?: boolean;
  publicWebsiteUrl?: string;
  socialInstagramUrl?: string;
  socialTelegramUrl?: string;
  socialFacebookUrl?: string;
  socialYouTubeUrl?: string;
  socialWhatsappUrl?: string;
  socialTwitterUrl?: string;
  socialLinkedInUrl?: string;
  chatbotFaqs?: ChatbotFaqItem[];
  referralEnabled?: boolean;
  referralRewardPoints?: number;
  referralReferrerRewardInr?: number;
  referralFriendRewardInr?: number;
  referralShareMessage?: string;
  gamificationEnabled?: boolean;
  trackMoverStyle?: TrackMoverStyle;
  trackTitle?: string;
  pointsPerTestCompletion?: number;
  pointsPassBonus?: number;
  pointsPerCorrectAnswer?: number;
  minPassPercentage?: number;
  advanceWithoutPassing?: boolean;
  pointsPerLevel?: number;
  totalTrackLevels?: number;
  pointsToCashEnabled?: boolean;
  pointsPerCashUnit?: number;
  rupeesPerCashUnit?: number;
  minPointsToConvert?: number;
  maxMonthlyCashoutInr?: number;
  requireMicPrePrompt?: boolean;
  voiceInputEnabled?: boolean;
  allowAdminsViewUserLocations?: boolean;
  // Permanent Free Sample Mock
  freeSampleEnabled?: boolean;
  freeSampleTestId?: string;
  freeSampleTitle?: string;
  freeSampleSubtitle?: string;
  // Centralized Business, Payment Gateway & Policy Settings
  businessBrandName?: string;
  businessProprietor?: string;
  businessUdyamNumber?: string;
  businessAddress?: string;
  paymentGatewayStatus?: 'active' | 'test_mode' | 'maintenance';
  policyTermsNote?: string;
  policyPrivacyNote?: string;
  policyRefundNote?: string;
  // Dual-Gateway Control: Admin can toggle Razorpay & Manual QR independently
  razorpayEnabled?: boolean;
  manualQrModeEnabled?: boolean;
  manualQrImageDataUrl?: string;
  manualQrPayeeName?: string;
  manualQrUpiId?: string;
  // Separate Sidebar Feedback Button Visibility (Admin-controlled)
  showSidebarFeedbackButton?: boolean;
  // Granular Platform Feature Switches (Admin 1-click ON/OFF toggles)
  mistakeVaultEnabled?: boolean;
  friendsEnabled?: boolean;
  activeRecallEnabled?: boolean;
  dailySprintEnabled?: boolean;
  focusVaultEnabled?: boolean;
  donationsEnabled?: boolean;
  faqDrawerEnabled?: boolean;
  queryWidgetEnabled?: boolean;
  notificationsEnabled?: boolean;
  maxAttemptsPerTest?: number;
  updatedAt?: Timestamp;
}

export type ManualQrVerificationStatus = 'pending' | 'approved' | 'rejected';

export interface ManualQrVerificationRequest {
  id: string;
  userUid: string;
  userEmail: string;
  userName: string;
  username?: string;
  planId: string;
  planTitle: string;
  originalAmountInr: number;
  couponCode?: string;
  couponDiscountInr?: number;
  walletPointsUsedInr?: number;
  finalAmountInr: number;
  utrReference: string;
  status: ManualQrVerificationStatus;
  adminNote: string;
  grantedByUid?: string;
  grantedByEmail?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PublicFeedbackCategory = 'general' | 'mock_tests' | 'feature_idea' | 'bug_report';

export interface PublicFeedbackEntry {
  id: string;
  authorUid: string; // uid for signed-in user
  authorName: string;
  category: PublicFeedbackCategory;
  courseTitle?: string;
  rating: number; // 1..5
  message: string;
  isPublic: boolean;
  adminReply: string;
  adminRepliedAt?: Timestamp | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type SupportQueryCategory =
  | 'course_payment'
  | 'test_technical'
  | 'general'
  | 'other';

export type SupportQueryStatus = 'open' | 'in_review' | 'resolved';

export interface SupportQueryTicket {
  id: string;
  referenceId: string;
  category: SupportQueryCategory;
  message: string;
  contactInfo: string;
  userId: string;
  status: SupportQueryStatus;
  adminNote: string;
  resolvedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CouponDiscountType = 'percent' | 'flat';

export interface CouponCode {
  id: string;
  code: string;
  description: string;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountInr: number; // 0 = no cap
  minOrderInr: number;
  usageLimit: number; // 0 = unlimited
  usedCount: number;
  allowedCategories?: ExamCategory[]; // [] or undefined = All Exams
  applicablePlanIds?: string[]; // [] or undefined = All matching plans
  expiresAt: Timestamp | null;
  isActive: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ReferralCodeEntry {
  code: string;
  ownerUid: string;
  ownerName: string;
  ownerUsername?: string;
  createdAt?: Timestamp;
}

export interface ReferralRecord {
  id: string; // equals refereeUid (enforces 1 claim per user)
  referralCode: string;
  referrerUid: string;
  referrerName: string;
  referrerUsername?: string;
  refereeUid: string;
  refereeName: string;
  refereeUsername?: string;
  referrerRewardInr: number;
  refereeRewardInr: number;
  referrerPoints?: number;
  refereePoints?: number;
  createdAt?: Timestamp;
}

export interface PassPlan {
  id: string;
  name: string;
  description: string;
  priceInr: number;
  durationDays: number;
  allowedCategories?: ExamCategory[]; // [] or undefined = All Exams Access
  scopeLabel?: string;
  isActive: boolean;
  isPopular: boolean;
  sortOrder: number;
  highlights: string[];
  updatedAt?: Timestamp;
}

export interface Exam {
  id: string;
  parentId?: string; // '' or undefined = top-level root (e.g. Bank Exam)
  nodeType?: ExamNodeType; // 'category' -> 'organization' -> 'exam'
  name: string;
  shortCode: string;
  slug?: string;
  icon?: string;
  description: string;
  badgeText: string;
  coverKey: string;
  category?: ExamCategory;
  defaultMarking?: { positive: number; negative: number };
  isActive: boolean;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Subject {
  id: string;
  examId: string; // examId or 'global'
  name: string;
  description: string;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AdminAccessContext {
  isAdmin: boolean;
  isRootOwner: boolean; // True for Primary Founder + all appointed Co-Owners (Level 0)
  isPrimaryFounder?: boolean; // Strictly true only for BOOTSTRAP_ADMIN_EMAIL
  email: string;
  displayName: string;
  roleTitle: string;
  level: number; // 0 = Owner / Co-Owner, 1 = Level 3 Admin, 2 = Level 2 Admin, 3 = Level 1 Admin
  parentEmail: string;
  ancestorPath: string[];
  permissions: AdminPermission[];
  driveAccessLevel?: DriveAccessLevel;
  member: AdminHierarchyMember | null;
}

export interface QuestionTranslationEntry {
  stem: string;
  options: string[];
  statements?: string[];
  passageOrSetData?: string;
  explanation?: string;
  coreConcept?: string;
  stepByStepSolution?: string;
  shortcutTip?: string;
  commonTrapWarning?: string;
}

export type QuestionTranslationsMap = Record<string, QuestionTranslationEntry>;

export interface MockTest {
  id: string;
  examId: string;
  subjectId: string; // '' for full-length
  category?: string;
  title: string;
  description: string;
  testType: TestType;
  sectionLabel: string;
  topicLabel?: string;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  questionCount: number;
  isFreeSample: boolean;
  singlePriceINR?: number;
  freePreviewCount?: number; // 0 = full lock unless isFreeSample; N > 0 = first N questions free, rest locked until payment
  isDailyDose?: boolean;
  isPublished: boolean;
  unlockDate?: string; // YYYY-MM-DD (blank = unlocked immediately)
  difficulty?: 'Easy' | 'Medium' | 'Hard';
  badgeText?: string;
  testStage?: 'prelims_mcq' | 'mains_qcab';
  mainsPrompts?: MainsPromptItem[];
  isLiveWindow?: boolean;
  liveWindow?: LiveMockWindow;
  stateOrCircle?: string;
  allowedLanguages?: string[];
  allowSectionSwitching?: boolean; // false = IBPS/SBI strict sectional lock, true = UPSC/SSC free switching
  sectionLockOneWay?: boolean;
  xpReward?: number;
  expectedCutoff?: number;
  sectionalTimers?: SectionTimerConfig[];
  benchmarkAvgScore: number;
  benchmarkTopperScore: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TestQuestion {
  id: string;
  testId: string;
  examId: string;
  subjectId: string;
  topic: string;
  subTopic?: string;
  examStage?: string;
  trendTag?: string;
  idealTimeSec?: number;
  questionType?: QuestionType;
  passageOrSetData?: string;
  statements?: string[];
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  coreConcept?: string;
  stepByStepSolution?: string;
  shortcutTip?: string;
  commonTrapWarning?: string;
  translations?: QuestionTranslationsMap;
  stateOrCircle?: string;
  difficulty?: 1 | 2 | 3;
  pyqTag?: string;
  status?: 'draft' | 'approved';
  orderIndex: number;
  isFreeSample: boolean;
  isPublished: boolean;
  sectionName?: string;
  sectionOrder?: number;
  sectionDurationMins?: number;
  sectionLockOneWay?: boolean;
  questionOrder?: number;
  passageId?: string;
  promptAltLang?: string;
  tableData?: string;
  imageUrl?: string;
  optionsAlt?: [string, string, string, string];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SanitizedQuestion {
  id: string;
  topic: string;
  subTopic?: string;
  examStage?: string;
  trendTag?: string;
  idealTimeSec?: number;
  questionType?: QuestionType;
  passageOrSetData?: string;
  statements?: string[];
  prompt: string;
  options: [string, string, string, string];
  translations?: QuestionTranslationsMap;
  stateOrCircle?: string;
  difficulty?: 1 | 2 | 3;
  pyqTag?: string;
  sectionName?: string;
  sectionOrder?: number;
  sectionDurationMins?: number;
  sectionLockOneWay?: boolean;
  questionOrder?: number;
  passageId?: string;
  promptAltLang?: string;
  tableData?: string;
  imageUrl?: string;
  optionsAlt?: [string, string, string, string];
}

export type UpscNodeType = 'board' | 'exam' | 'sub_exam' | 'category' | 'test';
export type UpscCategoryType = 'full' | 'sectional' | 'pyp';

export interface UpscTreeQuestion {
  id: string;
  topic: string;
  subTopic?: string;
  examStage?: string;
  trendTag?: string;
  idealTimeSec?: number;
  questionType?: QuestionType;
  passageOrSetData?: string;
  statements?: string[];
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  coreConcept?: string;
  stepByStepSolution?: string;
  shortcutTip?: string;
  commonTrapWarning?: string;
  translations?: QuestionTranslationsMap;
  stateOrCircle?: string;
  pyqTag?: string;
  difficulty?: 'easy' | 'moderate' | 'hard';
  conceptTitle?: string;
  sourceReference?: string;
  sectionName?: string;
  sectionOrder?: number;
  sectionDurationMins?: number;
  sectionLockOneWay?: boolean;
  questionOrder?: number;
  passageId?: string;
  promptAltLang?: string;
  tableData?: string;
  imageUrl?: string;
  optionsAlt?: [string, string, string, string];
}

export interface LiveMockWindow {
  startsAt: string; // ISO-8601 timestamp
  endsAt: string; // ISO-8601 timestamp
  resultsReleaseAt: string; // ISO-8601 timestamp (scheduled results release)
}

export interface UpscTreeNode {
  id: string;
  nodeType: UpscNodeType;
  parentId: string; // '' for Level 1 root ('upsc_board')
  title: string;
  shortCode?: string;
  description?: string;
  categoryType?: UpscCategoryType;
  sectionTag?: string;
  testStage?: 'prelims_mcq' | 'mains_qcab';
  isLiveWindow?: boolean;
  liveWindow?: LiveMockWindow;
  stateOrCircle?: string;
  allowedLanguages?: string[];
  defaultMarking?: { positive: number; negative: number };
  durationMinutes?: number;
  totalMarks?: number;
  marksPerCorrect?: number;
  negativeMarks?: number;
  isFree?: boolean;
  singlePriceINR?: number;
  isPublished?: boolean;
  unlockDate?: string; // YYYY-MM-DD
  difficulty?: 'Easy' | 'Medium' | 'Hard';
  badgeText?: string;
  sectionLockOneWay?: boolean;
  sectionalTimers?: SectionTimerConfig[];
  allowSectionSwitching?: boolean;
  sortOrder: number;
  questions?: UpscTreeQuestion[];
  mainsPrompts?: MainsPromptItem[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserLastSessionState {
  lastVisitedRoute: string;
  activeExamId?: string;
  inProgressAttemptId?: string;
  activeTestTitle?: string;
  lastActiveAt: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  usernameLower?: string;
  photoUrl: string;
  phone?: string;
  authMethod?: 'google' | 'email' | 'phone';
  state?: string;
  city?: string;
  targetExam?: ExamCategory;
  qualification?: string;
  registrationCompleted?: boolean;
  notes?: string;
  activePassPlanId: string;
  activePassName: string;
  validUntil: Timestamp | null;
  lastPassId: string;
  enrolledCategories?: ExamCategory[];
  hasAllAccessPass?: boolean;
  referralCode?: string;
  referralPromptSeen?: boolean;
  referralPromptDismissedAt?: Timestamp | null;
  referredBy?: string;
  referredAt?: Timestamp | null;
  walletEarnedInr?: number;
  walletSpentInr?: number;
  pointsRedeemed?: number;
  pointsCashEarnedInr?: number;
  xp?: number;
  level?: number;
  currentStreakDays?: number;
  longestStreakDays?: number;
  lastActiveDate?: string;
  streakShields?: number;
  badges?: string[];
  dailyQuestProgress?: { date: string; solved: number; target: number };
  dailyDoubtUsage?: { date: string; count: number };
  lastSessionState?: UserLastSessionState;
  totalStudySeconds?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PassPurchase {
  id: string;
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  allowedCategories?: ExamCategory[];
  scopeLabel?: string;
  amountInr: number;
  originalAmountInr?: number;
  couponId?: string;
  couponCode?: string;
  couponDiscountInr?: number;
  walletUsedInr?: number;
  durationDays: number;
  paymentProvider: PaymentProvider;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  status: 'active';
  purchasedAt?: Timestamp;
  validUntil?: Timestamp;
}

export type ConfidenceTag = 'sure' | 'fifty_fifty' | 'guess';

export type ExamHallStyle = 'cbt' | 'paper_prelims' | 'paper_mains';

export interface MainsPromptItem {
  id: string;
  number: number;
  paper: string;
  marks: 10 | 15 | 20 | 125;
  suggestedWords: number;
  suggestedMinutes: number;
  directiveKeyword: string;
  prompt: string;
  modelApproach: string[];
  conceptTitle?: string;
  sourceReference?: string;
}

export interface ErrorNotebookEntry {
  id: string;
  questionId: string;
  examTag: string;
  topic: string;
  testTitle: string;
  prompt: string;
  statements?: string[];
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  shortcutTip?: string;
  confidenceTag?: ConfidenceTag | 'untagged';
  wrongCount: number;
  lastOutcome: 'incorrect' | 'guess_correct' | 'skipped';
  mastered?: boolean;
  doubtNotes?: string;
  examId?: string;
  testId?: string;
  testNumber?: number | null;
  revisionTag?: RevisionTag;
  isBookmarked?: boolean;
  lastSelectedOption?: number | null;
  timeSpentSeconds?: number;
  note?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ConfidenceBucketStats {
  tag: ConfidenceTag | 'untagged';
  label: string;
  attempted: number;
  correct: number;
  incorrect: number;
  accuracyPct: number;
  netMarks: number;
}

export interface TestAttempt {
  id: string;
  userId: string;
  testId: string;
  examId: string;
  testTitle: string;
  examName: string;
  mode: ExamMode;
  score: number;
  maxScore: number;
  correctCount: number;
  incorrectCount: number;
  skippedCount: number;
  accuracyPct: number;
  percentile: number;
  durationSeconds: number;
  status: 'submitted' | 'completed';
  paperHallMode?: ExamHallStyle;
  confidenceTags?: Record<string, ConfidenceTag>;
  perQuestionSeconds?: Record<string, number>;
  completedAt?: Timestamp;
}

export interface TopicMetric {
  topic: string;
  total: number;
  correct: number;
  incorrect: number;
  skipped: number;
  accuracyPct: number;
}

export interface WeakAreaItem {
  topic: string;
  accuracyPct: number;
  correct: number;
  total: number;
  advice: string;
}

export interface TimeTrapItem {
  questionNumber: number;
  questionId: string;
  topic: string;
  timeSpentSeconds: number;
  outcome: 'incorrect' | 'skipped';
  marksLost?: number;
}

export interface GradedSolution {
  id: string;
  topic: string;
  questionType?: QuestionType;
  passageOrSetData?: string;
  statements?: string[];
  prompt: string;
  options: [string, string, string, string];
  selectedOption: number | null;
  correctIndex: number;
  explanation: string;
  shortcutTip?: string;
  difficulty?: 1 | 2 | 3;
  pyqTag?: string;
  conceptTitle?: string;
  outcome: 'correct' | 'incorrect' | 'skipped';
  timeSpentSeconds: number;
  confidenceTag?: ConfidenceTag;
}

export interface SectionBreakdownItem {
  section: string;
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  skipped: number;
  score: number;
  maxScore: number;
  accuracyPct: number;
  avgTimeSeconds: number;
}

export interface BehavioralQuadrants {
  fastAccurate: number;
  slowAccurate: number;
  fastWrong: number;
  slowWrong: number;
  thresholdSeconds: number;
}

export interface GradedResult {
  attemptId?: string;
  score: number;
  maxScore: number;
  positiveMarks: number;
  negativeMarks: number;
  expectedCutoff: number;
  clearedCutoff: boolean;
  correctCount: number;
  incorrectCount: number;
  skippedCount: number;
  accuracyPct: number;
  durationSeconds: number;
  serverElapsedSeconds?: number;
  telemetryVerified?: boolean;
  rewardsEligible?: boolean;
  telemetryNote?: string;
  avgTimePerQuestion: number;
  topperAvgTimePerQuestion: number;
  avgTimeCorrect: number;
  avgTimeIncorrect: number;
  tabSwitches: number;
  timeTraps: TimeTrapItem[];
  timeSinkTraps?: TimeTrapItem[];
  disciplinedScore?: number;
  negativeLeakage?: number;
  guessWrongCount?: number;
  confidenceStats?: ConfidenceBucketStats[];
  rank: number;
  totalCandidates: number;
  percentile: number;
  averageScore: number;
  topperScore: number;
  usesLiveBenchmarks: boolean;
  topicPerformance: TopicMetric[];
  weakAreas: WeakAreaItem[];
  sectionBreakdown?: SectionBreakdownItem[];
  behavioralQuadrants?: BehavioralQuadrants;
  solutions: GradedSolution[];
}

export interface GeneratedDraftQuestion {
  topic: string;
  questionType?: QuestionType;
  passageOrSetData?: string;
  statements?: string[];
  questionStyle?: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  shortcutTip?: string;
  difficulty?: 1 | 2 | 3;
  pyqTag?: string;
}

export type LegalSectionId = 'about' | 'contact' | 'terms' | 'privacy' | 'refund' | 'grievance' | 'disclaimer';

export type CommentCategory = 'feedback' | 'tip' | 'question_issue' | 'site_feedback' | 'doubt';

export interface TestComment {
  id: string;
  scopeType: 'site' | 'exam' | 'test';
  scopeId: string;
  scopeTitle: string;
  authorUid: string;
  authorName: string;
  category: CommentCategory;
  body: string;
  rating?: number | null;
  helpfulCount: number;
  isPinned: boolean;
  facultyReply: string;
  facultyRepliedAt?: Timestamp | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DonationRecord {
  id: string;
  userId: string;
  donorName: string;
  donorEmail: string;
  amountInr: number;
  message: string;
  receiptId: string;
  provider: 'razorpay' | 'demo';
  orderId: string;
  paymentId?: string;
  emailSent?: boolean;
  createdAt?: Timestamp;
}

export interface OfficialAdminIdentity {
  isOfficialAdmin: boolean;
  adminTierLevel: GovernanceLevel;
  isPrimaryFounder: boolean;
  adminRoleTitle: string;
}

// ============================================================================
// Active Recall & Learning Games
// ============================================================================
export type ActiveRecallGameType =
  | 'crossword'
  | 'puzzle'
  | 'match_pairs'
  | 'flashcards'
  | 'cloze';

export type ActiveRecallDifficulty = 'foundation' | 'moderate' | 'advanced';

export interface CrosswordEntry {
  number: number;
  direction: 'across' | 'down';
  answer: string;
  clue: string;
  row: number;
  col: number;
  hint?: string;
}

export interface CrosswordPayload {
  kind: 'crossword';
  rows: number;
  cols: number;
  entries: CrosswordEntry[];
  factNote?: string;
}

export interface PuzzleItem {
  id: string;
  label: string;
  sublabel?: string;
  detail?: string;
}

export interface PuzzlePayload {
  kind: 'puzzle';
  puzzleStyle: 'chronology' | 'ranking' | 'deduction_grid';
  instruction: string;
  items: PuzzleItem[];
  explanation: string;
}

export interface MatchPairItem {
  id: string;
  left: string;
  right: string;
  explanation?: string;
}

export interface MatchPairsPayload {
  kind: 'match_pairs';
  leftColumnLabel: string;
  rightColumnLabel: string;
  pairs: MatchPairItem[];
}

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  mnemonic?: string;
  tag?: string;
}

export interface FlashcardsPayload {
  kind: 'flashcards';
  cards: FlashcardItem[];
}

export interface ClozeItem {
  id: string;
  promptBefore: string;
  blankAnswer: string;
  promptAfter: string;
  acceptedVariants?: string[];
  options?: string[];
  explanation: string;
}

export interface ClozePayload {
  kind: 'cloze';
  items: ClozeItem[];
}

export type ActiveRecallPayload =
  | CrosswordPayload
  | PuzzlePayload
  | MatchPairsPayload
  | FlashcardsPayload
  | ClozePayload;

export type HubButtonTargetType = 'active_recall' | 'test_series' | 'custom_tree' | 'route';
export type HubButtonIconKey =
  | 'brain'
  | 'target'
  | 'layers'
  | 'book'
  | 'sparkles'
  | 'trophy'
  | 'award'
  | 'compass'
  | 'calendar'
  | 'zap';

export interface HubButtonConfig {
  id: string;
  title: string;
  subtitle: string;
  badgeText?: string;
  iconKey: HubButtonIconKey;
  targetType: HubButtonTargetType;
  targetRoute?: 'passes' | 'planner' | 'progress' | 'revision' | 'refer' | 'faq';
  treeMode?: 'test_series' | 'active_recall';
  rootNodeId?: string;
  isPublished: boolean;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ActiveRecallNodeType = 'exam' | 'sub_exam' | 'section';

export interface ActiveRecallTreeNode {
  id: string;
  parentId: string;
  nodeType: ActiveRecallNodeType;
  title: string;
  shortCode?: string;
  description?: string;
  isPublished: boolean;
  sortOrder: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ActiveRecallGame {
  id: string;
  examId: string;
  examTitle: string;
  nodeId?: string;
  nodePathLabel?: string;
  subject: string;
  title: string;
  description: string;
  notesSummary?: string[];
  gameType: ActiveRecallGameType;
  difficulty: ActiveRecallDifficulty;
  estimatedMinutes: number;
  isPublished: boolean;
  isFree?: boolean;
  sortOrder: number;
  createdByBot?: boolean;
  botPrompt?: string;
  payloadJson: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ActiveRecallPlayRecord {
  id: string;
  gameId: string;
  examId: string;
  examTitle: string;
  title: string;
  gameType: ActiveRecallGameType;
  scorePct: number;
  correctCount: number;
  totalCount: number;
  durationSeconds: number;
  completedAtMs: number;
}

export type AppRoute =
  | { view: 'home' }
  | { view: 'exam'; examId: string; initialTab?: TestType }
  | { view: 'active_recall'; examId?: string; gameId?: string }
  | { view: 'progress' }
  | { view: 'faq' }
  | { view: 'revision' }
  | { view: 'passes' }
  | { view: 'purchased_courses' }
  | { view: 'history' }
  | { view: 'refer' }
  | { view: 'planner' }
  | { view: 'focus'; roomCode?: string }
  | { view: 'rivals'; query?: string }
  | { view: 'notifications' }
  | { view: 'profile' }
  | { view: 'settings' }
  | { view: 'feedback' }
  | { view: 'legal'; section?: LegalSectionId }
  | { view: 'admin' }
  | {
      view: 'runner';
      testId: string;
      mode: ExamMode;
      focusWrongOnly?: boolean;
      hallStyle?: ExamHallStyle;
      examLanguage?: string;
      sessionKey?: string;
    }
  | { view: 'blitz'; testId: string; customQuestions?: TestQuestion[]; customTitle?: string }
  | { view: 'analysis'; testId: string; attemptId?: string };

export function hasActivePass(profile: UserProfile | null): boolean {
  if (!profile || !profile.validUntil) return false;
  return profile.validUntil.toMillis() > Date.now();
}

export function getPassPlanScopeLabel(
  plan: Pick<PassPlan, 'allowedCategories' | 'scopeLabel'>
): string {
  if (plan.scopeLabel && plan.scopeLabel.trim()) return plan.scopeLabel.trim();
  const cats = Array.isArray(plan.allowedCategories) ? plan.allowedCategories : [];
  if (cats.length === 0) return 'All Competitive Exams';
  if (cats.length === 1) return `${EXAM_CATEGORY_LABELS[cats[0]]} Only`;
  return cats.map((c) => EXAM_CATEGORY_LABELS[c]).join(' + ');
}

export function doesPlanCoverCategory(plan: PassPlan, category: ExamCategory): boolean {
  const cats = Array.isArray(plan.allowedCategories) ? plan.allowedCategories : [];
  return cats.length === 0 || cats.includes(category);
}

export function isCouponApplicableToPlan(
  coupon: Pick<CouponCode, 'allowedCategories' | 'applicablePlanIds'>,
  plan: Pick<PassPlan, 'id' | 'allowedCategories'>
): boolean {
  const planIds = Array.isArray(coupon.applicablePlanIds)
    ? coupon.applicablePlanIds.filter(Boolean)
    : [];
  if (planIds.length > 0 && !planIds.includes(plan.id)) {
    return false;
  }

  const couponCats = Array.isArray(coupon.allowedCategories)
    ? coupon.allowedCategories.filter(Boolean)
    : [];
  if (couponCats.length > 0) {
    const planCats = Array.isArray(plan.allowedCategories)
      ? plan.allowedCategories.filter(Boolean)
      : [];
    // Exam-scoped coupon only applies to exam-scoped passes matching at least one selected exam category
    if (planCats.length === 0) return false;
    return planCats.some((cat) => couponCats.includes(cat));
  }

  return true;
}

export function getCouponScopeLabel(
  coupon: Pick<CouponCode, 'allowedCategories' | 'applicablePlanIds'>,
  plans?: Pick<PassPlan, 'id' | 'name'>[]
): string {
  const planIds = Array.isArray(coupon.applicablePlanIds)
    ? coupon.applicablePlanIds.filter(Boolean)
    : [];
  const cats = Array.isArray(coupon.allowedCategories)
    ? coupon.allowedCategories.filter(Boolean)
    : [];

  if (planIds.length > 0) {
    if (plans && plans.length > 0) {
      const matched = plans.filter((p) => planIds.includes(p.id)).map((p) => p.name);
      if (matched.length === 1) return matched[0];
      if (matched.length > 1) return `${matched.length} Selected Plans`;
    }
    return planIds.length === 1 ? '1 Specific Pass Plan' : `${planIds.length} Specific Pass Plans`;
  }

  if (cats.length === 0) return 'All Exams & Passes';
  if (cats.length === 1) return `${EXAM_CATEGORY_LABELS[cats[0]]} Only`;
  return cats.map((c) => EXAM_CATEGORY_LABELS[c]).join(' + ');
}

export function inferExamCategoryFromText(text: string): ExamCategory {
  const normalized = (text || '').toLowerCase();
  if (/bank|sbi|ibps|rbi|nabard|clerk|\bpo\b/.test(normalized)) return 'banking';
  if (/ssc|cgl|chsl|mts|cpo|\bgd\b|steno/.test(normalized)) return 'ssc';
  if (/capf|assistant commandant/.test(normalized)) return 'capf_ac';
  if (/uppcs|bpsc|mpsc|\bras\b|kpsc|tnpsc|wbcs|state psc/.test(normalized)) return 'state_psc';
  if (/railway|rrb ntpc|rrb alp|group d|lic|niacl|insurance/.test(normalized)) return 'railways_insurance';
  if (/nda|cds|afcat|defence|army|navy|airforce/.test(normalized)) return 'defence';
  if (/upsc|ias|civil|cse|prelims|mains|csat/.test(normalized)) return 'upsc_psc';
  return 'other';
}

export function resolveExamCategory(
  exam: Exam | null | undefined,
  allExams: Exam[]
): ExamCategory {
  if (!exam) return 'banking';
  const byId = new Map(allExams.map((e) => [e.id, e]));
  let cursor: Exam | undefined = exam;
  let guard = 0;
  while (cursor && guard < 12) {
    if (cursor.category) return cursor.category;
    if (!cursor.parentId) break;
    cursor = byId.get(cursor.parentId);
    guard += 1;
  }
  return inferExamCategoryFromText(`${exam.name} ${exam.shortCode} ${exam.badgeText}`);
}

export function resolveScheduledTestCategory(
  event: Pick<ScheduledTestEvent, 'examCategory' | 'testId' | 'examLabel' | 'testTitle'>,
  upscNodes: UpscTreeNode[] = [],
  legacyTests: MockTest[] = [],
  legacyExams: Exam[] = []
): ExamCategory {
  if (event.examCategory && ALL_EXAM_CATEGORIES.includes(event.examCategory)) {
    return event.examCategory;
  }
  if (event.testId) {
    const legacyTest = legacyTests.find((t) => t.id === event.testId);
    if (legacyTest) {
      const legacyExam = legacyExams.find((e) => e.id === legacyTest.examId);
      if (legacyExam) return resolveExamCategory(legacyExam, legacyExams);
    }
    if (upscNodes.length > 0) {
      const byId = new Map(upscNodes.map((n) => [n.id, n]));
      let cursor = byId.get(event.testId);
      const trailParts: string[] = [];
      let guard = 0;
      while (cursor && guard < 12) {
        trailParts.push(cursor.title, cursor.shortCode || '', cursor.sectionTag || '');
        if (!cursor.parentId) break;
        cursor = byId.get(cursor.parentId);
        guard += 1;
      }
      if (trailParts.length > 0) {
        const inferredFromTree = inferExamCategoryFromText(trailParts.join(' '));
        if (inferredFromTree !== 'other') return inferredFromTree;
      }
    }
  }
  return inferExamCategoryFromText(`${event.examLabel || ''} ${event.testTitle || ''}`);
}

export function getActivePassScopes(
  profile: UserProfile | null,
  userPasses: PassPurchase[] = []
): { hasAnyActive: boolean; hasAllAccess: boolean; categories: ExamCategory[] } {
  const now = Date.now();
  const activePasses = userPasses.filter(
    (p) => p.status === 'active' && p.validUntil && p.validUntil.toMillis() > now
  );

  let hasAllAccess = false;
  const catSet = new Set<ExamCategory>();

  for (const pass of activePasses) {
    const cats = Array.isArray(pass.allowedCategories) ? pass.allowedCategories : [];
    if (cats.length === 0) {
      hasAllAccess = true;
    } else {
      cats.forEach((c) => catSet.add(c));
    }
  }

  if (hasActivePass(profile)) {
    if (profile?.hasAllAccessPass === true) {
      hasAllAccess = true;
    } else if (Array.isArray(profile?.enrolledCategories) && profile.enrolledCategories.length > 0) {
      profile.enrolledCategories.forEach((c) => catSet.add(c));
    } else if (
      activePasses.length === 0 &&
      profile?.hasAllAccessPass === undefined &&
      profile?.enrolledCategories === undefined
    ) {
      // Backward compatibility for legacy passes granted before course scoping
      hasAllAccess = true;
    }
  }

  const categories = Array.from(catSet);
  return {
    hasAnyActive: hasAllAccess || categories.length > 0,
    hasAllAccess,
    categories,
  };
}

export function hasPassAccessForCategory(
  profile: UserProfile | null,
  userPasses: PassPurchase[],
  category: ExamCategory
): boolean {
  const scopes = getActivePassScopes(profile, userPasses);
  return scopes.hasAllAccess || scopes.categories.includes(category);
}

export function hasPassAccessForExam(
  profile: UserProfile | null,
  userPasses: PassPurchase[],
  exam: Exam | null | undefined,
  allExams: Exam[]
): boolean {
  const category = resolveExamCategory(exam, allExams);
  return hasPassAccessForCategory(profile, userPasses, category);
}

export function hasPaidAccessToScheduledTest(
  event: Pick<ScheduledTestEvent, 'examCategory' | 'testId' | 'examLabel' | 'testTitle'>,
  profile: UserProfile | null,
  userPasses: PassPurchase[],
  isAdmin = false,
  upscNodes: UpscTreeNode[] = [],
  legacyTests: MockTest[] = [],
  legacyExams: Exam[] = []
): boolean {
  if (isAdmin) return true;
  if (!profile) return false;
  const category = resolveScheduledTestCategory(event, upscNodes, legacyTests, legacyExams);
  return hasPassAccessForCategory(profile, userPasses, category);
}

export function canViewNotificationForPaidExams(
  notif: Pick<PushNotificationRecord, 'examCategory' | 'actionUrl' | 'title' | 'body'>,
  profile: UserProfile | null,
  userPasses: PassPurchase[],
  isAdmin = false
): boolean {
  if (isAdmin) return true;
  if (notif.examCategory && ALL_EXAM_CATEGORIES.includes(notif.examCategory)) {
    if (!profile) return false;
    return hasPassAccessForCategory(profile, userPasses, notif.examCategory);
  }
  // Backward compatibility: older test-calendar alerts targeting /planner without examCategory
  if (notif.actionUrl === '/planner') {
    if (!profile) return false;
    const inferred = inferExamCategoryFromText(`${notif.title} ${notif.body}`);
    return hasPassAccessForCategory(profile, userPasses, inferred);
  }
  return true;
}

export function getDaysRemaining(profile: UserProfile | null): number {
  if (!profile || !profile.validUntil) return 0;
  const diff = profile.validUntil.toMillis() - Date.now();
  if (diff <= 0) return 0;
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function formatDateShort(ts: Timestamp | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTimeShort(ts: Timestamp | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export type PushAudience = 'all' | 'signed_in' | 'mobile_only';

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userId: string;
  userEmail: string;
  deviceType: 'mobile' | 'desktop' | 'tablet' | 'unknown';
  platformLabel: string;
  isActive: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PushNotificationRecord {
  id: string;
  title: string;
  body: string;
  actionUrl: string;
  actionLabel?: string;
  examCategory?: ExamCategory;
  audience: PushAudience;
  priority: 'normal' | 'urgent';
  ttlSeconds: number;
  sentByUid: string;
  sentByEmail: string;
  totalTargets: number;
  deliveredCount: number;
  failedCount: number;
  isActive: boolean;
  isPersonal?: boolean;
  createdAt?: Timestamp;
}

export type ScheduledTestAudience = 'all' | 'pass_holders' | 'selected';

export interface ScheduledTestEvent {
  id: string;
  testId: string;
  testTitle: string;
  examLabel: string;
  examCategory?: ExamCategory;
  description: string;
  scheduledStartIso: string;
  durationMinutes: number;
  reminderMinutes: number;
  pushEnabled?: boolean;
  pushLeadMinutes?: number;
  pushSendAtIso?: string;
  audience: ScheduledTestAudience;
  invitedCount: number;
  googleCalendarEventId: string;
  googleCalendarLink: string;
  isActive: boolean;
  createdByUid: string;
  createdByEmail: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type LocationPermissionStatus = 'granted' | 'denied' | 'dismissed' | 'unavailable';

export interface UserLocationRecord {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  enteredCity: string;
  enteredState: string;
  latestLat: number | null;
  latestLng: number | null;
  latestAccuracyMeters: number | null;
  latestFormattedAddress: string;
  latestLocality: string;
  latestRegion: string;
  latestCountry: string;
  latestPlusCode: string;
  permissionStatus: LocationPermissionStatus;
  totalCheckIns: number;
  lastCapturedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserLocationVisit {
  id: string;
  uid: string;
  lat: number;
  lng: number;
  accuracyMeters: number;
  formattedAddress: string;
  locality: string;
  region: string;
  country: string;
  plusCode: string;
  enteredCity: string;
  enteredState: string;
  deviceSummary: string;
  capturedAt?: Timestamp;
}

export const FOCUS_SUBJECT_TAGS = [
  'Polity',
  'Economy',
  'History',
  'Geography',
  'Sci-Tech',
  'Current Affairs',
  'CSAT',
  'Optional',
] as const;

export type FocusSubjectTag = (typeof FOCUS_SUBJECT_TAGS)[number];

export interface UserStudyStats {
  uid: string;
  usernameLower: string;
  todayDateKey: string;
  todayMinutes: number;
  weekKey: string;
  weeklyMinutes: number;
  totalFocusMinutes: number;
  totalFocusXp: number;
  focusStreak: number;
  lastFocusDateKey: string;
  currentFocusSubject: string;
  isFocusingNow: boolean;
  updatedAt?: Timestamp;
}

export interface FocusRoomRecord {
  id: string;
  roomCode: string;
  hostUid: string;
  hostUsername: string;
  hostSubject: string;
  hostGoal: string;
  durationMinutes: number;
  strictMode: boolean;
  status: 'waiting' | 'focusing' | 'completed';
  startedAtMs: number;
  guestUid: string;
  guestUsername: string;
  guestSubject: string;
  guestStatus: 'idle' | 'focusing' | 'completed' | 'interrupted';
  participantUids: string[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CompetitiveTier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Scholar';

export interface PublicCompetitiveProfile {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  avatarInitials: string;
  targetExam: string;
  isPublic: boolean;
  allowChallenges: boolean;
  rating: number;
  tier: CompetitiveTier;
  patronTier?: PatronTierId;
  stats: {
    totalMocks: number;
    avgMarks: number;
    bestMarks: number;
    overallAccuracy: number;
    duelsPlayed: number;
    duelsWon: number;
    currentStreak: number;
    strongSubject: string;
    recentScores?: number[];
  };
  updatedAt?: Timestamp;
}

export interface FriendRequestRecord {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromDisplayName: string;
  fromRating?: number;
  fromTier?: CompetitiveTier;
  fromPatronTier?: PatronTierId;
  toUid: string;
  toUsername: string;
  toDisplayName: string;
  hasGoldenFrame?: boolean;
  challengeNote?: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FriendshipRecord {
  id: string;
  users: [string, string];
  requestId?: string;
  usernames?: Record<string, string>;
  displayNames?: Record<string, string>;
  createdAt?: Timestamp;
}

// =========================================================================
// Unified Razorpay Commerce & Gamified Patron Types
// =========================================================================
export type ScoreVaultPaymentType =
  | 'exam_pass'
  | 'subscription'
  | 'single_unlock'
  | 'vault_fuel'
  | 'duel_flair'
  | 'manual_grant';

export type BillingType = 'autopay' | 'one_time';

export type SubscriptionStatus =
  | 'created'
  | 'authenticated'
  | 'active'
  | 'pending'
  | 'paused'
  | 'halted'
  | 'cancelled'
  | 'completed';

export interface SubscriptionPlanConfig {
  id: string;
  name: string;
  tagline: string;
  description: string;
  billingType: BillingType;
  interval: 'monthly' | 'quarterly' | 'one_time';
  intervalCount: number; // 1 for monthly, 3 for quarterly
  validityDays: number;
  amountINR: number;
  amountPaise: number;
  badgeText?: string;
  isPopular?: boolean;
  isActive: boolean;
  razorpayPlanId?: string;
  highlights: string[];
  accessScope: {
    isAllAccess: boolean;
    allowedCategories: string[];
    allowedExams: string[];
  };
}

export interface UserSubscriptionRecord {
  id: string;
  userId: string;
  uid?: string;
  userEmail?: string;
  userName?: string;
  razorpaySubscriptionId: string;
  razorpayPaymentId?: string;
  razorpayPlanId?: string;
  planId: string;
  planName: string;
  billingType: BillingType;
  status: SubscriptionStatus;
  currentPeriodEnd: number; // epoch ms
  proAccessUntil?: number; // epoch ms mirror for entitlement parity
  graceUntil?: number | null; // epoch ms (3-day grace window when status === 'pending')
  cancelAtCycleEnd?: boolean;
  amountPaise: number;
  amountINR: number;
  interval?: 'monthly' | 'quarterly' | 'one_time';
  webhookEventId?: string;
  manualAccessNote?: string;
  createdAt?: Timestamp | number;
  updatedAt?: Timestamp | number;
}

export type PatronTierId =
  | 'none'
  | 'vault_backer'
  | 'server_booster'
  | 'mock_patron'
  | 'vault_guardian';

export interface ScoreVaultPaymentRecord {
  id: string;
  paymentId: string;
  razorpayPaymentId?: string;
  razorpaySubscriptionId?: string;
  orderId?: string;
  uid: string;
  userId?: string;
  username?: string;
  userEmail?: string;
  paymentType: ScoreVaultPaymentType;
  billingType?: BillingType;
  itemId: string;
  title: string;
  amountINR: number;
  amountPaise?: number;
  currency?: 'INR';
  provider?: string;
  status:
    | 'test_captured'
    | 'captured'
    | 'free_coupon'
    | 'demo'
    | 'refunded'
    | 'partially_refunded';
  planId?: string;
  planTitle?: string;
  refundId?: string;
  refundedAmountPaise?: number;
  webhookEventId?: string;
  tierId?: PatronTierId;
  tierLabel?: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt?: Timestamp | number;
}

export interface UnlockedItemRecord {
  id: string;
  itemId: string;
  paymentId: string;
  title: string;
  amountINR?: number;
  itemType?: 'single_unlock' | 'duel_flair';
  unlockedAt?: Timestamp;
}

export interface PatronPerksRecord {
  uid: string;
  tierId: PatronTierId;
  tierLabel: string;
  totalFuelINR: number;
  contributionsCount: number;
  hasBackerBadge: boolean;
  hasSageAvatarRing: boolean;
  hasRainyLibraryAudio: boolean;
  hasGuardianThemes: boolean;
  isWallOfGuardians: boolean;
  goldenDuelFrames: number;
  lastPaymentId?: string;
  updatedAt?: Timestamp;
}

export interface VaultPatronEntry {
  id: string;
  paymentId: string;
  uid: string;
  username: string;
  displayName: string;
  tierId: PatronTierId;
  tierLabel: string;
  amountINR: number;
  createdAt?: Timestamp;
}

export type NoteDownloadActionType = 'viewed' | 'downloaded' | 'printed';

export interface StudyNoteDownloadRecord {
  id: string;
  userId: string;
  noteId: string;
  noteTitle: string;
  examOrCategory: string;
  actionType: NoteDownloadActionType;
  downloadedAt?: Timestamp;
}
