import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { AdminTabId } from './components/AdminControlPanel';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { ContentProtection } from './components/ContentProtection';
import { EdTechSidebar } from './components/EdTechSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { ExamSubmissionPayload } from './components/ExamRunner';
import { HomePage } from './components/HomePage';
import { BreathingVaultLoader, RouteProgressBar } from './components/MotionPrimitives';
import { Navbar } from './components/Navbar';
import { SEOHead } from './components/SEOHead';
import type { ExplorerScreenView } from './components/UpscExplorerFlow';
import {
  buildExplorerSeoPath,
  buildSeoMetaForState,
  isDeepLinkExplorerPath,
  resolveDeepLinkFromPath,
  resolveExplorerTargetForPlan,
} from './lib/seoDeepLinks';
import { DEFAULT_SITE_SETTINGS } from './data/seedPlatform';
import {
  FIXED_BANKING_PRICING_PLANS,
  SCORE_VAULT_BUSINESS,
} from './data/scoreVaultCatalog';
import { usePWAInstall } from './hooks/usePWAInstall';
import { useUserTierAndScope } from './hooks/useUserTierAndScope';
import {
  buildUnionActivePasses,
  buildUpscTestAccessDescriptor,
  categoryTagToLegacySlug,
  collectKnownTreeNodeIds,
  doesPricingPlanCoverTest,
  findMatchingPlansForTest,
  hasTestAccess,
  normalizeCategoryTag,
  passPlanToPricingPlan,
  type TestAccessDescriptor,
} from './lib/accessControl';
import { auth } from './lib/firebase';
import { setMonitorActorContext } from './lib/errorMonitor';
import { lazyWithRetry } from './lib/lazyWithRetry';
import {
  LOCAL_CLOUD_IDB_KEYS,
  LOCAL_CLOUD_KEYS,
  loadLocalSnapshot,
  removeLocalSnapshot,
  saveLocalSnapshot,
  type CachedAuthHint,
} from './lib/localCloudCache';
import { getCachedTestBundle } from './lib/offlineCbtStore';
import {
  subscribeToPricingPlans,
  subscribeToUserActivePasses,
} from './lib/pricingService';
import {
  fetchMySheetEntitlements,
  redeemAccessPassCode,
  sortByExpiryAsc,
  type StudentAccessRow,
} from './lib/sheetAccessService';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './lib/firebase';
import {
  subscribeToIncomingFriendRequests,
  subscribeToMyFriendships,
  subscribeToOutgoingFriendRequests,
  syncSprintStreakToPublicProfile,
} from './lib/friendsService';
import {
  launchScoreVaultCheckout,
  subscribeToAllPaymentsAdmin,
  subscribeToPatronPerks,
  subscribeToUnlockedItems,
} from './utils/razorpayEngine';
import {
  isSubscriptionEntitled,
  SUBSCRIPTION_PLANS,
} from './data/subscriptionPlans';
import {
  launchSubscriptionCheckout,
  subscribeToAllSubscriptionsAdmin,
  subscribeToBillingPlans,
  subscribeToUserPayments,
  subscribeToUserSubscriptions,
} from './lib/billingService';
import { FloatingSyncProgressDock } from './components/RealTimeProgressBar';
import {
  cleanupExpiredNotificationsViaApi,
  getNotificationsLastReadMs,
  purgeExpiredPushNotifications,
  subscribeToPublicNotifications,
  syncExistingPushSubscriptionIdentity,
} from './lib/pushNotificationService';
import { subscribeToHubButtons } from './lib/hubButtonsService';
import type { SubExamSearchEntry } from './lib/subExamSearch';
import {
  buildEmptyAdminContext,
  clearFreshlyRegisteredUid,
  ensureRootHierarchyDoc,
  ensureUserProfile,
  fetchQuestionsForTest,
  gradeExamOnServer,
  isFreshlyRegisteredUid,
  prepareServerExamSession,
  requestServerTestStart,
  saveTestAttemptAndScore,
  saveUserLastSessionState,
  seedFullPlatformData,
  setActiveAdminAuditContext,
  subscribeToAdminAuditLogs,
  subscribeToAdminHierarchyTree,
  subscribeToAllAttemptsAdmin,
  subscribeToAllCommentsAdmin,
  subscribeToAllDonationsAdmin,
  subscribeToAllPassesAdmin,
  subscribeToAllReferralsAdmin,
  subscribeToAllUsersAdmin,
  subscribeToBroadcastBanners,
  subscribeToCoupons,
  subscribeToExams,
  subscribeToMyAdminAccess,
  subscribeToPassPlans,
  subscribeToPublicTestAttemptCounts,
  subscribeToSiteSettings,
  subscribeToSubjects,
  subscribeToTests,
  subscribeToUserAttempts,
  subscribeToUserPasses,
  subscribeToUserProfile,
  subscribeToUserReferrals,
  type UserReferralSummary,
} from './lib/platformService';
import { getNextRecommendedTest } from './lib/gamification';
import {
  clearInProgressResume,
  loadResumeSnapshot,
  resolveResumeTarget,
  saveResumeSnapshot,
  serializeRoute,
} from './lib/sessionRestore';
import {
  buildSummaryResultFromAttempt,
  cacheSubmittedResultSnapshot,
  clearAllExamDraftsForTest,
  getLockedAttemptIdForSession,
  loadSubmittedResultSnapshot,
  markAttemptSessionLocked,
  recordResultToStudyVault,
} from './lib/studyVault';
import {
  adaptUpscTestNodeToMockTest,
  seedDefaultUpscTree,
  subscribeToUpscTree,
} from './lib/upscTreeService';
import { saveMistakesToErrorNotebook } from './lib/errorNotebookService';
import { buildPersonalizedRenewalNotifications } from './lib/personalNotifications';
import { disconnectGoogleWorkspace } from './lib/workspaceDriveService';
import {
  applyFontScaleToDocument,
  applyThemeToDocument,
  loadUserPreferences,
  resolveEffectiveTheme,
  saveUserPreferences,
  type UserPreferences,
} from './lib/userPreferences';
import {
  canViewNotificationForPaidExams,
  EXAM_CATEGORY_LABELS,
  hasActivePass,
  hasPassAccessForExam,
  resolveExamCategory,
  type ActiveRecallGame,
  type ActiveRecallTreeNode,
  type ActiveUserPass,
  type AdminAccessContext,
  type AdminAuditLog,
  type AdminHierarchyMember,
  type AppRoute,
  type BannerCtaAction,
  type BroadcastBanner,
  type CouponCode,
  type DonationRecord,
  type Exam,
  type ExamCategory,
  type ExamHallStyle,
  type ExamMode,
  type FriendRequestRecord,
  type FriendshipRecord,
  type GradedResult,
  type HubButtonConfig,
  type LegalSectionId,
  type MockTest,
  type PassPlan,
  type PassPurchase,
  type PatronPerksRecord,
  type PricingPlan,
  type PushNotificationRecord,
  type ReferralRecord,
  type SanitizedQuestion,
  type ScoreVaultPaymentRecord,
  type SiteSettings,
  type Subject,
  type SubscriptionPlanConfig,
  type TestAttempt,
  type TestComment,
  type TestQuestion,
  type UnlockedItemRecord,
  type UpscTreeNode,
  type UserProfile,
  type UserSubscriptionRecord,
} from './types/platform';

const DAILY_SPRINT_TEST_ID = 'daily_10min_speed_sprint';

function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const SettingsPage = lazyWithRetry(() => import('./components/SettingsPage'));
const ProgressPage = lazyWithRetry(() => import('./components/ProgressPage'));
const AdminControlPanel = lazyWithRetry(() =>
  import('./components/AdminControlPanel').then((m) => ({ default: m.AdminControlPanel }))
);
const HelpFaqDrawer = lazyWithRetry(() =>
  import('./components/HelpFaqDrawer').then((m) => ({ default: m.HelpFaqDrawer }))
);
const AttemptHistoryPage = lazyWithRetry(() =>
  import('./components/AttemptHistoryPage').then((m) => ({ default: m.AttemptHistoryPage }))
);
const ExamDashboard = lazyWithRetry(() =>
  import('./components/ExamDashboard').then((m) => ({ default: m.ExamDashboard }))
);
const ExamRunner = lazyWithRetry(() =>
  import('./components/ExamRunner').then((m) => ({ default: m.ExamRunner }))
);
const FormulaSheetModal = lazyWithRetry(() =>
  import('./components/FormulaSheetModal').then((m) => ({ default: m.FormulaSheetModal }))
);
const GamifiedQuizRunner = lazyWithRetry(() =>
  import('./components/GamifiedQuizRunner').then((m) => ({ default: m.GamifiedQuizRunner }))
);
const LegalCompliancePage = lazyWithRetry(() =>
  import('./components/LegalCompliancePage').then((m) => ({ default: m.LegalCompliancePage }))
);
const NotificationsPage = lazyWithRetry(() =>
  import('./components/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const PassesPage = lazyWithRetry(() =>
  import('./components/PassesPage').then((m) => ({ default: m.PassesPage }))
);
const UnlockExamModal = lazyWithRetry(() =>
  import('./components/UnlockExamModal').then((m) => ({ default: m.UnlockExamModal }))
);
const ProfilePage = lazyWithRetry(() =>
  import('./components/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const ReferAndEarnPage = lazyWithRetry(() =>
  import('./components/ReferAndEarnPage').then((m) => ({ default: m.ReferAndEarnPage }))
);
const ReferralWelcomeModal = lazyWithRetry(() =>
  import('./components/ReferralWelcomeModal').then((m) => ({ default: m.ReferralWelcomeModal }))
);
const RazorpayCheckoutModal = lazyWithRetry(() =>
  import('./components/RazorpayCheckoutModal').then((m) => ({ default: m.RazorpayCheckoutModal }))
);
const ManualQrCheckoutModal = lazyWithRetry(() =>
  import('./components/ManualQrCheckoutModal').then((m) => ({ default: m.ManualQrCheckoutModal }))
);
const ResultAnalysisDashboard = lazyWithRetry(() =>
  import('./components/ResultAnalysisDashboard').then((m) => ({
    default: m.ResultAnalysisDashboard,
  }))
);
const RevisionVaultPage = lazyWithRetry(() =>
  import('./components/RevisionVaultPage').then((m) => ({ default: m.RevisionVaultPage }))
);
const AuthModal = lazyWithRetry(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const BroadcastBannerRenderer = lazyWithRetry(() =>
  import('./components/BroadcastBannerRenderer').then((m) => ({
    default: m.BroadcastBannerRenderer,
  }))
);
const LiveNotificationToast = lazyWithRetry(() =>
  import('./components/LiveNotificationToast').then((m) => ({
    default: m.LiveNotificationToast,
  }))
);
const PermissionsPreferencesModal = lazyWithRetry(() =>
  import('./components/PermissionsPreferencesModal').then((m) => ({
    default: m.PermissionsPreferencesModal,
  }))
);
const PreTestModal = lazyWithRetry(() =>
  import('./components/PreTestModal').then((m) => ({ default: m.PreTestModal }))
);
const LocationConsentModal = lazyWithRetry(() =>
  import('./components/LocationConsentModal').then((m) => ({ default: m.LocationConsentModal }))
);
const PWAInstallBanner = lazyWithRetry(() =>
  import('./components/PWAInstallBanner').then((m) => ({ default: m.PWAInstallBanner }))
);
const FocusStudyVaultPage = lazyWithRetry(() =>
  import('./components/FocusStudyVaultPage').then((m) => ({ default: m.FocusStudyVaultPage }))
);
const RivalsFriendsPage = lazyWithRetry(() =>
  import('./components/RivalsFriendsPage').then((m) => ({ default: m.RivalsFriendsPage }))
);
const DonateModal = lazyWithRetry(() =>
  import('./components/DonateModal').then((m) => ({ default: m.DonateModal }))
);
const QuickSubExamSearch = lazyWithRetry(() =>
  import('./components/QuickSubExamSearch').then((m) => ({ default: m.QuickSubExamSearch }))
);
const FeedbackPage = lazyWithRetry(() =>
  import('./components/FeedbackPage').then((m) => ({ default: m.FeedbackPage }))
);
const CornerQueryWidget = lazyWithRetry(() =>
  import('./components/CornerQueryWidget').then((m) => ({ default: m.CornerQueryWidget }))
);

const VALID_LEGAL_SECTIONS: LegalSectionId[] = [
  'about',
  'contact',
  'terms',
  'privacy',
  'refund',
  'grievance',
  'disclaimer',
];

function getHomeRootExplorerView(): ExplorerScreenView {
  return 'portal';
}

function getInitialActiveRecallState(
  pathname: string
): {
  explorerView: ExplorerScreenView;
  mode: 'test_series' | 'active_recall';
  examId?: string;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/explore') {
    return { explorerView: 'hub', mode: 'test_series' };
  }
  if (clean === '/exams') {
    return { explorerView: 'exams', mode: 'test_series' };
  }
  if (clean === '/active-recall') {
    return { explorerView: 'active_recall', mode: 'active_recall' };
  }
  if (clean.startsWith('/active-recall/')) {
    const examId = decodeURIComponent(clean.slice('/active-recall/'.length));
    return { explorerView: 'active_recall', mode: 'active_recall', examId: examId || undefined };
  }
  return { explorerView: getHomeRootExplorerView(), mode: 'test_series' };
}

function parsePathToRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/admin' || clean === '/admin/payments') return { view: 'admin' };
  if (clean === '/progress') return { view: 'progress' };
  if (clean === '/active-recall' || clean.startsWith('/active-recall/')) return { view: 'home' };
  if (clean === '/faq') return { view: 'faq' };
  if (clean === '/revision') return { view: 'revision' };
  if (clean === '/passes' || clean === '/store' || clean === '/pricing') return { view: 'passes' };
  if (clean === '/courses' || clean === '/purchased-courses') return { view: 'purchased_courses' };
  if (clean === '/history') return { view: 'history' };
  if (clean === '/refer') return { view: 'refer' };
  if (clean === '/planner') return { view: 'home' };
  if (clean === '/focus') {
    const roomCode =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase() || undefined
        : undefined;
    return { view: 'focus', roomCode };
  }
  if (clean === '/rivals') return { view: 'rivals' };
  if (clean.startsWith('/rivals/')) {
    const handle = decodeURIComponent(clean.slice('/rivals/'.length)).replace(/^@+/, '').trim();
    return handle ? { view: 'rivals', query: handle } : { view: 'rivals' };
  }
  if (clean === '/notifications') return { view: 'notifications' };
  if (clean === '/profile') return { view: 'profile' };
  if (clean === '/settings') return { view: 'settings' };
  if (clean === '/feedback') return { view: 'feedback' };
  if (clean === '/about' || clean === '/about-us') {
    return { view: 'legal', section: 'about' };
  }
  if (clean === '/contact' || clean === '/contact-us') {
    return { view: 'legal', section: 'contact' };
  }
  if (clean === '/terms' || clean === '/terms-and-conditions') {
    return { view: 'legal', section: 'terms' };
  }
  if (clean === '/privacy' || clean === '/privacy-policy') {
    return { view: 'legal', section: 'privacy' };
  }
  if (clean === '/refund' || clean === '/refunds' || clean === '/refund-policy' || clean === '/cancellation-policy') {
    return { view: 'legal', section: 'refund' };
  }
  if (clean === '/grievance') {
    return { view: 'legal', section: 'grievance' };
  }
  if (clean === '/disclaimer') {
    return { view: 'legal', section: 'disclaimer' };
  }
  if (clean === '/legal') return { view: 'legal', section: 'about' };
  if (clean.startsWith('/legal/')) {
    const sec = clean.slice('/legal/'.length) as LegalSectionId;
    return {
      view: 'legal',
      section: VALID_LEGAL_SECTIONS.includes(sec) ? sec : 'about',
    };
  }
  if (clean.startsWith('/results/')) {
    const attemptId = decodeURIComponent(clean.slice('/results/'.length));
    if (attemptId) return { view: 'analysis', testId: attemptId, attemptId };
  }
  if (clean.startsWith('/test/') || clean.startsWith('/runner/')) {
    // Direct URL entry to a test runner route is never permitted after submission; send to home/history
    return { view: 'history' };
  }
  if (clean.startsWith('/exam/')) {
    const examId = decodeURIComponent(clean.slice('/exam/'.length));
    if (examId) return { view: 'exam', examId };
  }
  return { view: 'home' };
}

function routeToPath(route: AppRoute): string | null {
  switch (route.view) {
    case 'home':
      return '/';
    case 'exam':
      return `/exam/${encodeURIComponent(route.examId)}`;
    case 'progress':
      return '/progress';
    case 'faq':
      return '/faq';
    case 'revision':
      return '/revision';
    case 'passes':
      return '/passes';
    case 'purchased_courses':
      return '/courses';
    case 'history':
      return '/history';
    case 'refer':
      return '/refer';
    case 'planner':
      return '/planner';
    case 'focus':
      return route.roomCode ? `/focus?room=${encodeURIComponent(route.roomCode)}` : '/focus';
    case 'rivals': {
      const cleanHandle = (route.query || '').trim().replace(/^@+/, '').toLowerCase();
      return cleanHandle ? `/rivals/${encodeURIComponent(cleanHandle)}` : '/rivals';
    }
    case 'notifications':
      return '/notifications';
    case 'profile':
      return '/profile';
    case 'settings':
      return '/settings';
    case 'feedback':
      return '/feedback';
    case 'analysis':
      return route.attemptId ? `/results/${encodeURIComponent(route.attemptId)}` : null;
    case 'legal':
      return `/legal/${route.section || 'terms'}`;
    case 'admin':
      return '/admin';
    default:
      return null;
  }
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parsePathToRoute(window.location.pathname) : { view: 'home' }
  );

  // Chrome / Mobile Home-Screen Web App Install State
  const pwaInstall = usePWAInstall();

  // Light / Dark / System Theme & Paper Hall User Preferences
  const [userPrefs, setUserPrefs] = useState<UserPreferences>(() => loadUserPreferences());
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>(() =>
    resolveEffectiveTheme(loadUserPreferences().theme)
  );
  const [todaySprintCompleted, setTodaySprintCompleted] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const todayKey = new Date().toISOString().slice(0, 10);
      return window.localStorage.getItem('sv_daily_sprint_date') === todayKey;
    } catch {
      return false;
    }
  });

  const [fuelVaultModalOpen, setFuelVaultModalOpen] = useState(false);
  const [lightSweepKey, setLightSweepKey] = useState(0);

  // Delegated cursor-tracking specular border highlight for `.sv-specular-card` (zero React re-renders)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const onMove = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.('.sv-specular-card') as HTMLElement | null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      target.style.setProperty('--mx', `${Math.round(e.clientX - rect.left)}px`);
      target.style.setProperty('--my', `${Math.round(e.clientY - rect.top)}px`);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  useEffect(() => {
    applyThemeToDocument(userPrefs.theme);
    applyFontScaleToDocument(userPrefs.fontScale);
    setEffectiveTheme(resolveEffectiveTheme(userPrefs.theme));
    if (userPrefs.theme !== 'system' || typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      applyThemeToDocument('system');
      setEffectiveTheme(resolveEffectiveTheme('system'));
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [userPrefs.theme, userPrefs.fontScale]);

  const handleUpdateUserPrefs = useCallback(
    (next: UserPreferences) => {
      const prevEff = resolveEffectiveTheme(userPrefs.theme);
      const nextEff = resolveEffectiveTheme(next.theme);
      if (prevEff === 'dark' && nextEff === 'light') {
        setLightSweepKey((k) => k + 1);
      }
      setUserPrefs(next);
      saveUserPreferences(next);
      applyThemeToDocument(next.theme);
      applyFontScaleToDocument(next.fontScale);
      setEffectiveTheme(nextEff);
    },
    [userPrefs.theme]
  );

  const handleToggleTheme = useCallback(() => {
    const nextTheme = effectiveTheme === 'dark' ? 'light' : 'dark';
    handleUpdateUserPrefs({ ...userPrefs, theme: nextTheme });
  }, [effectiveTheme, userPrefs, handleUpdateUserPrefs]);

  // Auth, Profile & Delegated Multi-Level Admin Context
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [adminAccess, setAdminAccess] = useState<AdminAccessContext>(() =>
    buildEmptyAdminContext(null)
  );
  const isAdmin = adminAccess.isAdmin;
  const [adminAccessSettled, setAdminAccessSettled] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [cachedAuthHint, setCachedAuthHint] = useState<CachedAuthHint | null>(() =>
    loadLocalSnapshot<CachedAuthHint>(LOCAL_CLOUD_KEYS.AUTH_HINT)
  );

  // Live Database Content (hydrated synchronously from local device cache for 0ms first paint)
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => {
    const cached = loadLocalSnapshot<SiteSettings>(LOCAL_CLOUD_KEYS.SITE_SETTINGS);
    return cached ? { ...DEFAULT_SITE_SETTINGS, ...cached } : DEFAULT_SITE_SETTINGS;
  });
  const [passPlans, setPassPlans] = useState<PassPlan[]>([]);
  const [coupons, setCoupons] = useState<CouponCode[]>([]);
  const [broadcastBanners, setBroadcastBanners] = useState<BroadcastBanner[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [tests, setTests] = useState<MockTest[]>([]);
  const [upscNodes, setUpscNodes] = useState<UpscTreeNode[]>(
    () => loadLocalSnapshot<UpscTreeNode[]>(LOCAL_CLOUD_KEYS.UPSC_TREE_META_PUB) || []
  );
  const [hubButtons, setHubButtons] = useState<HubButtonConfig[]>(
    () => loadLocalSnapshot<HubButtonConfig[]>(LOCAL_CLOUD_KEYS.HUB_BUTTONS_PUB) || []
  );
  const [activeRecallNodes, setActiveRecallNodes] = useState<ActiveRecallTreeNode[]>([]);
  const [activeRecallGames, setActiveRecallGames] = useState<ActiveRecallGame[]>([]);
  const [upscLoaded, setUpscLoaded] = useState<boolean>(() => {
    const cached = loadLocalSnapshot<UpscTreeNode[]>(LOCAL_CLOUD_KEYS.UPSC_TREE_META_PUB);
    return Boolean(cached && cached.length > 0);
  });
  const upscLiveReceivedRef = useRef(false);
  const testLaunchGuardRef = useRef(0);
  const dailySprintPendingRef = useRef(false);
  const [activeUpscBundle, setActiveUpscBundle] = useState<{
    mockTest: MockTest;
    questions: TestQuestion[];
    examName: string;
  } | null>(null);
  const [, setCatalogLoaded] = useState(false);

  // Learner-scoped state, live community attempt counts & referrals
  const [userAttempts, setUserAttempts] = useState<TestAttempt[]>([]);
  const [userPasses, setUserPasses] = useState<PassPurchase[]>([]);
  const [attemptCountsByTest, setAttemptCountsByTest] = useState<Record<string, number>>({});
  const [referralSummary, setReferralSummary] = useState<UserReferralSummary>({
    referredFriends: [],
    claimedByMe: null,
    totalEarnedInr: 0,
  });
  const [pendingReferralCode, setPendingReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase();
      if (fromUrl) {
        sessionStorage.setItem('scorevault_pending_ref', fromUrl);
        return fromUrl;
      }
      return sessionStorage.getItem('scorevault_pending_ref') || '';
    } catch {
      return '';
    }
  });

  // Admin-scoped state
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allPasses, setAllPasses] = useState<PassPurchase[]>([]);
  const [allAttempts, setAllAttempts] = useState<TestAttempt[]>([]);
  const [allReferrals, setAllReferrals] = useState<ReferralRecord[]>([]);
  const [allComments, setAllComments] = useState<TestComment[]>([]);
  const [allDonations, setAllDonations] = useState<DonationRecord[]>([]);
  const [allPayments, setAllPayments] = useState<ScoreVaultPaymentRecord[]>([]);
  const [unlockedItems, setUnlockedItems] = useState<UnlockedItemRecord[]>([]);
  const [patronPerks, setPatronPerks] = useState<PatronPerksRecord | null>(null);
  const [singleUnlockBusy, setSingleUnlockBusy] = useState(false);
  const [incomingFriendRequests, setIncomingFriendRequests] = useState<FriendRequestRecord[]>([]);
  const [outgoingFriendRequests, setOutgoingFriendRequests] = useState<FriendRequestRecord[]>([]);
  const [friendships, setFriendships] = useState<FriendshipRecord[]>([]);
  const [hierarchyMembers, setHierarchyMembers] = useState<AdminHierarchyMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [allowedExamKeys, setAllowedExamKeys] = useState<Set<string> | null>(() => {
    const cached = loadLocalSnapshot<string[]>(LOCAL_CLOUD_KEYS.ACTIVE_EXAMS_PUB);
    return Array.isArray(cached) && cached.length > 0 ? new Set(cached) : null;
  });
  const refreshActiveExams = useCallback(async () => {
    try {
      const resp = await fetch('/api/catalog/active-exams', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        ok?: boolean;
        exams?: Array<{ examNodeId?: string; examKey?: string; label?: string }>;
      };
      if (!data.ok || !Array.isArray(data.exams)) return;
      const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
      const set = new Set<string>();
      for (const e of data.exams) {
        if (e.examNodeId) set.add(norm(e.examNodeId));
        if (e.examKey) set.add(norm(e.examKey));
        if (e.label) set.add(norm(e.label));
      }
      setAllowedExamKeys(set);
      saveLocalSnapshot(LOCAL_CLOUD_KEYS.ACTIVE_EXAMS_PUB, Array.from(set));
    } catch {
      // keep existing state if offline
    }
  }, []);
  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const cached = loadLocalSnapshot<string[]>(LOCAL_CLOUD_KEYS.ACTIVE_EXAMS_PUB);
    if (Array.isArray(cached) && cached.length > 0 && typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => void refreshActiveExams(), { timeout: 2500 });
      return () => win.cancelIdleCallback?.(id);
    }
    void refreshActiveExams();
    return undefined;
  }, [refreshActiveExams]);

  // Sidebar, Explorer Page State & Modals
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const initialRecallState =
    typeof window !== 'undefined'
      ? getInitialActiveRecallState(window.location.pathname)
      : { explorerView: 'portal' as ExplorerScreenView, mode: 'test_series' as const };
  const [explorerView, setExplorerView] = useState<ExplorerScreenView>(
    initialRecallState.explorerView
  );
  const [explorerPathIds, setExplorerPathIds] = useState<string[]>([]);
  const [explorerCategoryId, setExplorerCategoryId] = useState<string | null>(null);
  const [highlightedTestId, setHighlightedTestId] = useState<string | null>(null);
  const pendingDeepLinkPathRef = useRef<string | null>(
    typeof window !== 'undefined' && isDeepLinkExplorerPath(window.location.pathname)
      ? window.location.pathname
      : null
  );
  const explorerStepBackRef = useRef<(() => boolean) | null>(null);
  const [activeHubButtonId, setActiveHubButtonId] = useState<string | null>(null);
  const [recallPathIds, setRecallPathIds] = useState<string[]>([]);
  const [explorerMode, setExplorerMode] = useState<'test_series' | 'active_recall'>(
    initialRecallState.mode
  );
  const [recallExamId, setRecallExamId] = useState<string | undefined>(initialRecallState.examId);
  const [recallGameId, setRecallGameId] = useState<string | null>(null);
  const [searchFocusSignal, setSearchFocusSignal] = useState(0);
  const [formulaSheetOpen, setFormulaSheetOpen] = useState(false);
  const [publicNotifications, setPublicNotifications] = useState<PushNotificationRecord[]>([]);
  const [notifLastReadMs, setNotifLastReadMs] = useState<number>(() =>
    getNotificationsLastReadMs()
  );
  const [allSubscriptions, setAllSubscriptions] = useState<UserSubscriptionRecord[]>([]);
  const [userSubscriptions, setUserSubscriptions] = useState<UserSubscriptionRecord[]>([]);
  const [userPayments, setUserPayments] = useState<ScoreVaultPaymentRecord[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] =
    useState<SubscriptionPlanConfig[]>(SUBSCRIPTION_PLANS);
  const [subscriptionBusyPlanId, setSubscriptionBusyPlanId] = useState<string | null>(null);
  const [authPromptReason, setAuthPromptReason] = useState<string | null>(null);
  const pendingTestActionRef = useRef<
    { type: 'legacy'; test: MockTest } | { type: 'upsc'; node: UpscTreeNode } | null
  >(null);

  const wasSignedInRef = useRef(false);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTabId | undefined>(() =>
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/admin/payments'
      ? 'payments_ledger'
      : undefined
  );
  const [permissionsModalOpen, setPermissionsModalOpen] = useState(false);
  const [preTestTarget, setPreTestTarget] = useState<MockTest | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [runnerQuestions, setRunnerQuestions] = useState<SanitizedQuestion[]>([]);
  const [runnerFallbackRaw, setRunnerFallbackRaw] = useState<TestQuestion[]>([]);
  const [runnerPreviewLocked, setRunnerPreviewLocked] = useState(false);
  const [runnerLoading, setRunnerLoading] = useState(false);
  const [runnerSubmitting, setRunnerSubmitting] = useState(false);
  const [blitzQuestions, setBlitzQuestions] = useState<TestQuestion[]>([]);
  const [blitzLoading, setBlitzLoading] = useState(false);
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const testReturnSnapRef = useRef<AppNavSnapshot | null>(null);
  const [latestResult, setLatestResult] = useState<{
    test: MockTest;
    result: GradedResult;
    mode?: ExamMode;
  } | null>(null);

  const [pricingPlans, setPricingPlans] = useState<PricingPlan[]>([]);
  const [directActivePasses, setDirectActivePasses] = useState<ActiveUserPass[]>([]);
  const [unlockTarget, setUnlockTarget] = useState<TestAccessDescriptor | null>(null);
  const [returnExplorerSnapshot, setReturnExplorerSnapshot] = useState<{
    explorerView: ExplorerScreenView;
    explorerPathIds: string[];
    explorerCategoryId: string | null;
    activeHubButtonId: string | null;
    highlightedTestId: string | null;
    label: string;
    descriptor?: TestAccessDescriptor | null;
  } | null>(null);
  const pendingCheckoutPlanIdRef = useRef<string | null>(null);
  const [justUnlockedPlanId, setJustUnlockedPlanId] = useState<string | null>(null);
  const [justUnlockedAt, setJustUnlockedAt] = useState<number>(0);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutGatewayPref, setCheckoutGatewayPref] = useState<'manual_qr' | 'razorpay'>('manual_qr');
  const [checkoutPlanId, setCheckoutPlanId] = useState<string | undefined>(undefined);
  const [checkoutRequiredCategory, setCheckoutRequiredCategory] = useState<ExamCategory | null>(null);
  const [lockedTestTitle, setLockedTestTitle] = useState<string | null>(null);
  const [cornerQueryOpen, setCornerQueryOpen] = useState(false);
  const [faqDrawerOpen, setFaqDrawerOpen] = useState(false);
  const explorerNavFromPopStateRef = useRef(false);
  const prevExplorerPathRef = useRef<string | null>(null);

  // Unified Email & Password + Google Auth & Profile Modal
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    return p === '/login' || p === '/signin' || p === '/register' || p === '/signup';
  });
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'complete_profile'>(() => {
    if (typeof window === 'undefined') return 'login';
    const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    return p === '/register' || p === '/signup' ? 'register' : 'login';
  });
  const [, setProfilePromptDismissed] = useState(false);

  // Global notice banner / toast
  const [notice, setNotice] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const showNotice = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setNotice({ text, tone });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4200);
  }, []);

  type AppNavSnapshot = {
    route: AppRoute;
    explorerView: ExplorerScreenView;
    explorerPathIds: string[];
    explorerCategoryId: string | null;
    highlightedTestId: string | null;
    activeHubButtonId: string | null;
    recallPathIds: string[];
    explorerMode: 'test_series' | 'active_recall';
    recallExamId?: string;
    recallGameId: string | null;
    scrollTop: number;
  };

  const toSerializableRoute = (r: AppRoute): AppRoute => {
    if (r.view === 'blitz' && r.customQuestions) {
      return { view: 'blitz', testId: r.testId, customTitle: r.customTitle };
    }
    return r;
  };

  const routeHistoryRef = useRef<AppNavSnapshot[]>([]);
  const pendingAppScrollTopRef = useRef<number | null>(null);
  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const scrollMainToTop = useCallback((smooth = true) => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  const captureAppNavSnapshot = useCallback((): AppNavSnapshot => {
    return {
      route: toSerializableRoute(routeRef.current),
      explorerView,
      explorerPathIds: [...explorerPathIds],
      explorerCategoryId,
      highlightedTestId,
      activeHubButtonId,
      recallPathIds: [...recallPathIds],
      explorerMode,
      recallExamId,
      recallGameId,
      scrollTop: Math.max(0, Math.round(mainScrollRef.current?.scrollTop ?? 0)),
    };
  }, [
    explorerView,
    explorerPathIds,
    explorerCategoryId,
    highlightedTestId,
    activeHubButtonId,
    recallPathIds,
    explorerMode,
    recallExamId,
    recallGameId,
  ]);

  const applyAppNavSnapshot = useCallback((snap: AppNavSnapshot) => {
    pendingDeepLinkPathRef.current = null;
    explorerNavFromPopStateRef.current = true;
    setExplorerView(snap.explorerView);
    setExplorerPathIds(Array.isArray(snap.explorerPathIds) ? snap.explorerPathIds : []);
    setExplorerCategoryId(snap.explorerCategoryId ?? null);
    setHighlightedTestId(snap.highlightedTestId ?? null);
    setActiveHubButtonId(snap.activeHubButtonId ?? null);
    setRecallPathIds(Array.isArray(snap.recallPathIds) ? snap.recallPathIds : []);
    setExplorerMode(snap.explorerMode || 'test_series');
    setRecallExamId(snap.recallExamId);
    setRecallGameId(snap.recallGameId ?? null);
    setRoute(snap.route);
    pendingAppScrollTopRef.current = typeof snap.scrollTop === 'number' ? snap.scrollTop : 0;
  }, []);

  useEffect(() => {
    if (pendingAppScrollTopRef.current === null) return;
    const targetTop = pendingAppScrollTopRef.current;
    pendingAppScrollTopRef.current = null;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        mainScrollRef.current?.scrollTo({ top: targetTop, behavior: 'auto' });
      });
    });
  }, [
    route,
    explorerView,
    explorerPathIds,
    explorerCategoryId,
    highlightedTestId,
    activeHubButtonId,
    recallPathIds,
    recallExamId,
    recallGameId,
  ]);

  const navigate = useCallback((next: AppRoute, options?: { preserveExplorer?: boolean }) => {
    const outgoingSnap = captureAppNavSnapshot();
    const saveOutgoing =
      outgoingSnap.route.view !== 'runner' && outgoingSnap.route.view !== 'blitz';

    if (typeof window !== 'undefined' && saveOutgoing) {
      const curState = (window.history.state || {}) as Record<string, unknown>;
      window.history.replaceState({ ...curState, svApp: outgoingSnap }, '');
    }

    if (next.view === 'active_recall') {
      const targetHome: AppRoute = { view: 'home' };
      const nextSnap: AppNavSnapshot = {
        route: targetHome,
        explorerView: 'active_recall',
        explorerPathIds: [],
        explorerCategoryId: null,
        highlightedTestId: null,
        activeHubButtonId: 'hub_btn_active_recall',
        recallPathIds: [],
        explorerMode: 'active_recall',
        recallExamId: next.examId,
        recallGameId: null,
        scrollTop: 0,
      };
      setExplorerView(nextSnap.explorerView);
      setExplorerMode(nextSnap.explorerMode);
      setActiveHubButtonId(nextSnap.activeHubButtonId);
      setRecallPathIds([]);
      setRecallExamId(next.examId);
      setRecallGameId(null);
      if (saveOutgoing) {
        routeHistoryRef.current = [...routeHistoryRef.current.slice(-24), outgoingSnap];
      }
      setRoute(targetHome);
      const recallPath = next.examId
        ? `/active-recall/${encodeURIComponent(next.examId)}`
        : '/active-recall';
      if (typeof window !== 'undefined' && window.location.pathname !== recallPath) {
        window.history.pushState({ svApp: nextSnap }, '', recallPath);
      }
      scrollMainToTop(true);
      return;
    }

    let nextExplorerView = explorerView;
    let nextExplorerPathIds = explorerPathIds;
    let nextExplorerCategoryId = explorerCategoryId;
    let nextHighlightedTestId = highlightedTestId;
    let nextActiveHubButtonId = activeHubButtonId;
    let nextRecallPathIds = recallPathIds;
    let nextExplorerMode = explorerMode;
    let nextRecallExamId = recallExamId;
    let nextRecallGameId = recallGameId;

    if (next.view === 'home' && !options?.preserveExplorer) {
      pendingDeepLinkPathRef.current = null;
      nextExplorerView = getHomeRootExplorerView();
      nextExplorerPathIds = [];
      nextExplorerCategoryId = null;
      nextHighlightedTestId = null;
      nextActiveHubButtonId = null;
      nextRecallPathIds = [];
      nextExplorerMode = 'test_series';
      nextRecallExamId = undefined;
      nextRecallGameId = null;
      setExplorerView(nextExplorerView);
      setExplorerPathIds(nextExplorerPathIds);
      setExplorerCategoryId(nextExplorerCategoryId);
      setHighlightedTestId(nextHighlightedTestId);
      setActiveHubButtonId(nextActiveHubButtonId);
      setRecallPathIds(nextRecallPathIds);
      setExplorerMode(nextExplorerMode);
      setRecallExamId(nextRecallExamId);
      setRecallGameId(nextRecallGameId);
    }

    const sameScreen =
      serializeRoute(outgoingSnap.route) === serializeRoute(next) &&
      (next.view !== 'home' ||
        (outgoingSnap.explorerView === nextExplorerView &&
          outgoingSnap.explorerPathIds.join('/') === nextExplorerPathIds.join('/')));

    if (saveOutgoing && !sameScreen) {
      routeHistoryRef.current = [...routeHistoryRef.current.slice(-24), outgoingSnap];
    }

    const nextSnap: AppNavSnapshot = {
      route: toSerializableRoute(next),
      explorerView: nextExplorerView,
      explorerPathIds: [...nextExplorerPathIds],
      explorerCategoryId: nextExplorerCategoryId,
      highlightedTestId: nextHighlightedTestId,
      activeHubButtonId: nextActiveHubButtonId,
      recallPathIds: [...nextRecallPathIds],
      explorerMode: nextExplorerMode,
      recallExamId: nextRecallExamId,
      recallGameId: nextRecallGameId,
      scrollTop: 0,
    };

    setRoute(next);
    const path = routeToPath(next);
    if (
      path &&
      typeof window !== 'undefined' &&
      !(next.view === 'home' && options?.preserveExplorer) &&
      window.location.pathname !== path
    ) {
      window.history.pushState({ svApp: nextSnap }, '', path);
    }
    scrollMainToTop(true);
  }, [
    captureAppNavSnapshot,
    explorerView,
    explorerPathIds,
    explorerCategoryId,
    highlightedTestId,
    activeHubButtonId,
    recallPathIds,
    explorerMode,
    recallExamId,
    recallGameId,
    scrollMainToTop,
  ]);

  const navigateByPath = useCallback(
    (targetPath: string) => {
      const clean = targetPath.split('?')[0].toLowerCase();
      if (clean === '/passes') navigate({ view: 'passes' });
      else if (clean === '/progress') navigate({ view: 'progress' });
      else if (clean === '/active-recall') navigate({ view: 'active_recall' });
      else if (clean.startsWith('/active-recall/')) {
        const examId = decodeURIComponent(clean.slice('/active-recall/'.length));
        navigate({ view: 'active_recall', examId });
      }
      else if (clean === '/revision') navigate({ view: 'revision' });
      else if (clean === '/planner') navigate({ view: 'home' });
      else if (clean === '/notifications') navigate({ view: 'notifications' });
      else if (clean === '/faq') {
        if (siteSettings.faqDrawerEnabled !== false) setFaqDrawerOpen(true);
      }
      else if (clean === '/feedback') navigate({ view: 'feedback' });
      else if (clean === '/refer') navigate({ view: 'refer' });
      else if (clean === '/history') navigate({ view: 'history' });
      else if (clean === '/profile') navigate({ view: 'profile' });
      else navigate({ view: 'home' });
    },
    [navigate]
  );

  const handleSelectSubExam = useCallback(
    (entry: SubExamSearchEntry) => {
      setAdminInitialTab(undefined);
      const targetPath =
        entry.ancestorPathIds.length > 0 ? entry.ancestorPathIds : [entry.id];
      pendingDeepLinkPathRef.current = null;
      setExplorerView('branch');
      setExplorerPathIds(targetPath);
      setExplorerCategoryId(null);
      setHighlightedTestId(null);
      setExplorerMode('test_series');
      setRecallExamId(undefined);
      setRecallGameId(null);
      navigate({ view: 'home' }, { preserveExplorer: true });
    },
    [navigate]
  );

  const handleGoBack = useCallback(() => {
    // 1. Inside home explorer tree, step back one level at a time
    if (route.view === 'home' && explorerView !== 'portal') {
      if (explorerView === 'active_recall') {
        if (recallGameId) {
          setRecallGameId(null);
        } else if (recallPathIds.length > 0) {
          setRecallPathIds((prev) => prev.slice(0, -1));
        } else {
          setActiveHubButtonId(null);
          setRecallExamId(undefined);
          setRecallGameId(null);
          setExplorerView('hub');
        }
      } else if (explorerView === 'branch') {
        setExplorerCategoryId(null);
        setHighlightedTestId(null);
        if (explorerPathIds.length > 1) {
          setExplorerPathIds((prev) => prev.slice(0, -1));
        } else if (explorerPathIds.length === 0 && explorerStepBackRef.current?.()) {
          // Stepped back one catalog drill-down level
        } else {
          setExplorerPathIds([]);
          setExplorerView('exams');
          setExplorerMode('test_series');
          setRecallExamId(undefined);
          setRecallGameId(null);
        }
      } else if (explorerView === 'exams') {
        if (!explorerStepBackRef.current?.()) {
          setActiveHubButtonId(null);
          setExplorerPathIds([]);
          setExplorerCategoryId(null);
          setHighlightedTestId(null);
          setExplorerView('hub');
        }
      } else {
        setExplorerView(getHomeRootExplorerView());
        setActiveHubButtonId(null);
        setExplorerPathIds([]);
        setExplorerCategoryId(null);
        setHighlightedTestId(null);
        setRecallPathIds([]);
        setExplorerMode('test_series');
        setRecallExamId(undefined);
        setRecallGameId(null);
      }
      scrollMainToTop(true);
      return;
    }

    // 2. If returning from Passes after clicking a locked test, restore exact exam tree & test
    if (route.view === 'passes' && returnExplorerSnapshot) {
      const snap = returnExplorerSnapshot;
      setReturnExplorerSnapshot(null);
      pendingDeepLinkPathRef.current = null;
      setExplorerView(snap.explorerView);
      setExplorerPathIds(snap.explorerPathIds);
      setExplorerCategoryId(snap.explorerCategoryId);
      setActiveHubButtonId(snap.activeHubButtonId);
      setHighlightedTestId(snap.highlightedTestId);
      setExplorerMode('test_series');
      setRecallExamId(undefined);
      setRecallGameId(null);
      setRoute({ view: 'home' });
      const nodesMap = new Map(upscNodes.map((n) => [n.id, n]));
      const path = buildExplorerSeoPath(
        snap.explorerView,
        snap.explorerPathIds,
        snap.explorerCategoryId,
        nodesMap,
        snap.highlightedTestId
      );
      if (typeof window !== 'undefined' && window.location.pathname !== path) {
        window.history.replaceState({}, '', path);
      }
      scrollMainToTop(true);
      return;
    }

    // 3. Pop exact previous AppNavSnapshot (route + explorer state + scrollTop)
    const stack = routeHistoryRef.current;
    while (stack.length > 0) {
      const prev = stack.pop();
      if (!prev) break;
      if (prev.route.view === 'runner' || prev.route.view === 'blitz') continue;
      if (prev.route.view === 'analysis' && !latestResult) continue;
      applyAppNavSnapshot(prev);
      const nodesMap = new Map(upscNodes.map((n) => [n.id, n]));
      const path =
        prev.route.view === 'home'
          ? buildExplorerSeoPath(
              prev.explorerView,
              prev.explorerPathIds,
              prev.explorerCategoryId,
              nodesMap,
              prev.highlightedTestId
            )
          : routeToPath(prev.route);
      if (path && typeof window !== 'undefined' && window.location.pathname !== path) {
        window.history.replaceState({ svApp: prev }, '', path);
      }
      return;
    }

    // 4. Safe fallback to home root
    setExplorerView(getHomeRootExplorerView());
    setActiveHubButtonId(null);
    setExplorerPathIds([]);
    setExplorerCategoryId(null);
    setHighlightedTestId(null);
    setRecallPathIds([]);
    setExplorerMode('test_series');
    setRecallExamId(undefined);
    setRecallGameId(null);
    setRoute({ view: 'home' });
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
    scrollMainToTop(true);
  }, [
    latestResult,
    route.view,
    explorerView,
    explorerPathIds.length,
    recallGameId,
    recallPathIds.length,
    returnExplorerSnapshot,
    applyAppNavSnapshot,
    upscNodes,
    scrollMainToTop,
  ]);

  const returnToOriginTestList = useCallback(
    (fallbackExamId?: string) => {
      const origin = testReturnSnapRef.current;
      if (origin && origin.route.view !== 'runner' && origin.route.view !== 'blitz') {
        applyAppNavSnapshot(origin);
        const nodesMap = new Map(upscNodes.map((n) => [n.id, n]));
        const path =
          origin.route.view === 'home'
            ? buildExplorerSeoPath(
                origin.explorerView,
                origin.explorerPathIds,
                origin.explorerCategoryId,
                nodesMap,
                origin.highlightedTestId
              )
            : routeToPath(origin.route);
        if (path && typeof window !== 'undefined' && window.location.pathname !== path) {
          window.history.replaceState({ svApp: origin }, '', path);
        }
        return;
      }
      if (fallbackExamId && exams.some((e) => e.id === fallbackExamId)) {
        navigate({ view: 'exam', examId: fallbackExamId });
        return;
      }
      navigate({ view: 'home' }, { preserveExplorer: true });
    },
    [applyAppNavSnapshot, upscNodes, exams, navigate]
  );

  // Persist lightweight returning-user session snapshot on navigation
  useEffect(() => {
    if (route.view === 'admin' || route.view === 'legal') return;
    const serialized = serializeRoute(route);
    const activeExamId = route.view === 'exam' ? route.examId : undefined;
    const partial = {
      lastVisitedRoute: serialized,
      ...(activeExamId ? { activeExamId } : {}),
    };
    saveResumeSnapshot(user?.uid, partial);
    if (user?.uid && route.view === 'exam') {
      void saveUserLastSessionState(user.uid, {
        lastVisitedRoute: serialized,
        activeExamId: route.examId,
        lastActiveAt: Date.now(),
      });
    }
  }, [route, user?.uid]);

  // Browser back/forward sync with strict lock against re-entering submitted attempts or signed-in pages after sign-out
  useEffect(() => {
    const signedInOnlyViews = new Set<AppRoute['view']>([
      'admin',
      'profile',
      'settings',
      'history',
      'revision',
      'refer',
      'planner',
      'notifications',
      'analysis',
    ]);
    const onPopState = (ev: PopStateEvent) => {
      const evState = ev.state as { svAdmin?: unknown; svApp?: AppNavSnapshot } | null;
      // Let AdminControlPanel exclusively handle Back/Forward steps inside Admin Panel
      if (routeRef.current.view === 'admin' && evState?.svAdmin) {
        return;
      }
      if (evState?.svApp && evState.svApp.route) {
        const snap = evState.svApp;
        if (!auth.currentUser && signedInOnlyViews.has(snap.route.view)) {
          routeHistoryRef.current = [];
          setExplorerView(getHomeRootExplorerView());
          setExplorerPathIds([]);
          setExplorerMode('test_series');
          setRecallExamId(undefined);
          setRecallGameId(null);
          setRoute({ view: 'home' });
          window.history.replaceState({}, '', '/');
          return;
        }
        if (snap.route.view === 'analysis' && snap.route.attemptId) {
          const cached = loadSubmittedResultSnapshot(snap.route.attemptId);
          if (cached) {
            setLatestResult(cached);
            setRoute({ view: 'analysis', testId: cached.test.id, attemptId: snap.route.attemptId });
            return;
          }
          setRoute({ view: 'history' });
          return;
        }
        applyAppNavSnapshot(snap);
        return;
      }

      explorerNavFromPopStateRef.current = true;
      const next = parsePathToRoute(window.location.pathname);
      if (!auth.currentUser && signedInOnlyViews.has(next.view)) {
        routeHistoryRef.current = [];
        setExplorerView(getHomeRootExplorerView());
        setExplorerPathIds([]);
        setExplorerMode('test_series');
        setRecallExamId(undefined);
        setRecallGameId(null);
        setRoute({ view: 'home' });
        window.history.replaceState({}, '', '/');
        return;
      }
      if (next.view === 'home') {
        if (isDeepLinkExplorerPath(window.location.pathname)) {
          const resolved = resolveDeepLinkFromPath(window.location.pathname, upscNodes);
          if (resolved) {
            pendingDeepLinkPathRef.current = null;
            setExplorerView(resolved.explorerView);
            setExplorerPathIds(resolved.pathIds);
            setExplorerCategoryId(resolved.categoryId);
            setHighlightedTestId(resolved.highlightedTestId);
            setExplorerMode('test_series');
            setRecallExamId(undefined);
            setRecallGameId(null);
          } else {
            pendingDeepLinkPathRef.current = window.location.pathname;
          }
        } else {
          const recallState = getInitialActiveRecallState(window.location.pathname);
          pendingDeepLinkPathRef.current = null;
          setExplorerView(recallState.explorerView);
          setExplorerMode(recallState.mode);
          setRecallExamId(recallState.examId);
          setRecallGameId(null);
          setExplorerCategoryId(null);
          setHighlightedTestId(null);
          if (recallState.explorerView === 'portal' || recallState.explorerView === 'hub') {
            setExplorerPathIds([]);
          }
        }
      }
      if (next.view === 'analysis' && next.attemptId) {
        const cached = loadSubmittedResultSnapshot(next.attemptId);
        if (cached) {
          setLatestResult(cached);
          setRoute({ view: 'analysis', testId: cached.test.id, attemptId: next.attemptId });
          return;
        }
        setRoute({ view: 'history' });
        return;
      }
      setRoute(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [upscNodes, applyAppNavSnapshot]);

  // Pause CSS transitions briefly while rotating mobile/tablet screens for smooth reflow
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = document.documentElement;
    let timer: number | null = null;
    const markRotating = () => {
      root.classList.add('sv-rotating');
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        root.classList.remove('sv-rotating');
        timer = null;
      }, 200);
    };
    const mq = window.matchMedia?.('(orientation: landscape)');
    window.addEventListener('orientationchange', markRotating);
    mq?.addEventListener?.('change', markRotating);
    return () => {
      window.removeEventListener('orientationchange', markRotating);
      mq?.removeEventListener?.('change', markRotating);
      if (timer !== null) window.clearTimeout(timer);
      root.classList.remove('sv-rotating');
    };
  }, []);

  // Hydrate /results/:attemptId on page refresh or redirect cleanly if attempt lock triggered
  useEffect(() => {
    if (route.view === 'analysis' && !latestResult) {
      const key = route.attemptId || route.testId;
      const cached = key ? loadSubmittedResultSnapshot(key) : null;
      if (cached) {
        setLatestResult(cached);
      } else {
        setRoute({ view: 'history' });
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', '/history');
        }
      }
    }
    if (route.view === 'runner' && route.sessionKey) {
      const lockedAttemptId = getLockedAttemptIdForSession(route.sessionKey);
      if (lockedAttemptId) {
        const cached = loadSubmittedResultSnapshot(lockedAttemptId);
        if (cached) setLatestResult(cached);
        setRoute({
          view: 'analysis',
          testId: cached?.test.id || route.testId,
          attemptId: lockedAttemptId,
        });
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', `/results/${encodeURIComponent(lockedAttemptId)}`);
        }
        showNotice(
          'This attempt has already been submitted. Click "Re-Attempt Fresh" to start a new attempt.'
        );
      }
    }
  }, [route, latestResult, showNotice]);

  const isOnFirstPage = route.view === 'home' && explorerView === 'portal';
  const showTopQuickSearch =
    !isOnFirstPage &&
    route.view !== 'runner' &&
    route.view !== 'blitz' &&
    route.view !== 'admin' &&
    route.view !== 'notifications';
  const canGoBack = route.view !== 'home' || explorerView !== 'portal';

  // Global Ctrl+K / Cmd+K focuses the top-bar Sub-Exam Quick Search from Page 2 onward
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!showTopQuickSearch) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchFocusSignal((prev) => prev + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showTopQuickSearch]);

  // Auth listener — opens returning user's account immediately with zero blocking wait
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      if (!nextUser) {
        clearFreshlyRegisteredUid();
        removeLocalSnapshot(LOCAL_CLOUD_KEYS.AUTH_HINT);
        setCachedAuthHint(null);
        setUser(null);
        setProfile(null);
        const empty = buildEmptyAdminContext(null);
        setAdminAccess(empty);
        setAdminAccessSettled(true);
        setActiveAdminAuditContext(null);
        setMonitorActorContext({ role: 'Guest' });
        setAuthLoading(false);
        if (wasSignedInRef.current) {
          wasSignedInRef.current = false;
          routeHistoryRef.current = [];
          setMobileSidebarOpen(false);
          setExplorerView(getHomeRootExplorerView());
          setExplorerPathIds([]);
          setExplorerMode('test_series');
          setRecallExamId(undefined);
          setRoute({ view: 'home' });
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
          }
        }
        return;
      }

      const primaryProviderId = nextUser.providerData[0]?.providerId || '';
      const isPhoneOnly =
        Boolean(nextUser.phoneNumber && !nextUser.email) || primaryProviderId === 'phone';
      if (!isPhoneOnly && !nextUser.emailVerified) {
        await nextUser.reload().catch(() => {});
        if (!nextUser.emailVerified) {
          removeLocalSnapshot(LOCAL_CLOUD_KEYS.AUTH_HINT);
          setCachedAuthHint(null);
          setUser(null);
          setProfile(null);
          setAdminAccess(buildEmptyAdminContext(null));
          setAdminAccessSettled(true);
          setActiveAdminAuditContext(null);
          setAuthLoading(false);
          return;
        }
      }

      wasSignedInRef.current = true;
      setAdminAccessSettled(false);
      // Immediately expose the verified Firebase user so account, sidebar & data load with zero lag
      setUser(nextUser);
      setAuthLoading(false);

      // Persist lightweight non-secret display hint for 0ms flicker-free restore on next visit
      const prevHint = loadLocalSnapshot<CachedAuthHint>(LOCAL_CLOUD_KEYS.AUTH_HINT);
      const immediateHint: CachedAuthHint = {
        uid: nextUser.uid,
        displayName:
          nextUser.displayName?.trim() ||
          (prevHint?.uid === nextUser.uid ? prevHint.displayName : '') ||
          nextUser.email?.split('@')[0] ||
          'Account',
        handle: prevHint?.uid === nextUser.uid ? prevHint.handle : undefined,
        photoURL: nextUser.photoURL || (prevHint?.uid === nextUser.uid ? prevHint.photoURL : undefined),
      };
      setCachedAuthHint(immediateHint);
      saveLocalSnapshot(LOCAL_CLOUD_KEYS.AUTH_HINT, immediateHint);

      // Sync profile doc in the background without ever blocking the UI
      void ensureUserProfile(nextUser)
        .then((ensured) => {
          if (auth.currentUser?.uid !== nextUser.uid) return;
          setProfile(ensured);
          const refreshedHint: CachedAuthHint = {
            uid: nextUser.uid,
            displayName: ensured.displayName || immediateHint.displayName,
            handle: ensured.usernameLower || ensured.username || immediateHint.handle,
            photoURL: ensured.photoUrl || immediateHint.photoURL,
          };
          setCachedAuthHint(refreshedHint);
          saveLocalSnapshot(LOCAL_CLOUD_KEYS.AUTH_HINT, refreshedHint);
        })
        .catch(() => {
          // Transient profile sync errors are retried silently on next auth refresh
        });
    });
    return () => unsub();
  }, []);

  // Live Multi-Level Admin Access & Audit Context Subscription
  useEffect(() => {
    if (!user) {
      setAdminAccess(buildEmptyAdminContext(null));
      setAdminAccessSettled(true);
      setActiveAdminAuditContext(null);
      return;
    }
    setAdminAccessSettled(false);
    const unsub = subscribeToMyAdminAccess(user, (ctx) => {
      setAdminAccess(ctx);
      setAdminAccessSettled(true);
      setActiveAdminAuditContext(ctx.isAdmin ? ctx : null);
      if (ctx.isRootOwner) {
        void ensureRootHierarchyDoc(ctx.email, ctx.displayName);
      }
    });
    return () => unsub();
  }, [user]);

  // Keep System Auditor actor identity synced with the current user (safe, never throws)
  useEffect(() => {
    try {
      if (!user) {
        setMonitorActorContext({ role: 'Guest' });
        return;
      }
      setMonitorActorContext({
        role: adminAccess?.isAdmin ? 'Admin' : 'Student',
        uid: user.uid,
        email: user.email || profile?.email || undefined,
        username: (profile as { username?: string; usernameLower?: string } | null)?.usernameLower ||
          (profile as { username?: string } | null)?.username ||
          undefined,
        displayName: profile?.displayName || user.displayName || undefined,
      });
    } catch {
      // auditor sync must never break UI
    }
  }, [user, profile, adminAccess]);

  // Auto-open Refer & Earn page when someone opens a shared ?ref=CODE link on another phone
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('ref')?.trim().toUpperCase();
    if (code) {
      setPendingReferralCode(code);
      try {
        sessionStorage.setItem('scorevault_pending_ref', code);
      } catch {
        // Ignore storage restrictions
      }
      setRoute({ view: 'refer' });
      window.history.replaceState({}, '', '/refer');
    }
  }, []);

  // Silently prefetch primary exam chunks during browser idle time on healthy networks
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    };
    const eff = nav.connection?.effectiveType || '';
    if (nav.connection?.saveData || eff === 'slow-2g' || eff === '2g') return;

    const prefetchCore = () => {
      void import('./components/ExamDashboard');
      void import('./components/PreTestModal');
      void import('./components/ExamRunner');
      void import('./components/ResultAnalysisDashboard');
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetchCore, { timeout: 4000 });
      return () => {
        win.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(prefetchCore, 2600);
    return () => window.clearTimeout(timer);
  }, []);

  const canSeeInactivePlans =
    isAdmin &&
    (adminAccess.isRootOwner ||
      adminAccess.permissions.includes('manage_plans') ||
      adminAccess.permissions.includes('view_overview'));
  const canSeeInactiveCoupons =
    isAdmin &&
    (adminAccess.isRootOwner ||
      adminAccess.permissions.includes('manage_coupons') ||
      adminAccess.permissions.includes('view_overview'));
  const canSeeInactiveBanners =
    isAdmin &&
    (adminAccess.isRootOwner ||
      adminAccess.permissions.includes('manage_banners') ||
      adminAccess.permissions.includes('view_overview'));
  const canSeeDraftCurriculum =
    isAdmin &&
    (adminAccess.isRootOwner ||
      adminAccess.permissions.includes('manage_curriculum') ||
      adminAccess.permissions.includes('manage_questions') ||
      adminAccess.permissions.includes('view_overview'));
  const isOwnerLevel = isAdmin && (adminAccess.isRootOwner || adminAccess.level === 0);
  const canEditAppearance =
    isOwnerLevel || (isAdmin && adminAccess.permissions.includes('manage_appearance'));
  const openAdminAtTab = useCallback(
    (tab: AdminTabId) => {
      setAdminInitialTab(tab);
      navigate({ view: 'admin' });
    },
    [navigate]
  );

  // Essential live subscriptions: site settings, Exam Tree & Hub Buttons
  // Hydrates full question-bearing tree from local IndexedDB immediately while Firestore syncs silently
  useEffect(() => {
    let cancelled = false;
    void getCachedTestBundle<UpscTreeNode[]>(LOCAL_CLOUD_IDB_KEYS.UPSC_TREE_FULL_PUB).then(
      (cachedTree) => {
        if (cancelled || upscLiveReceivedRef.current) return;
        if (Array.isArray(cachedTree) && cachedTree.length > 0) {
          setUpscNodes(cachedTree);
          setUpscLoaded(true);
        }
      }
    );

    const unsubSettings = subscribeToSiteSettings(setSiteSettings);
    const unsubUpscTree = subscribeToUpscTree(canSeeDraftCurriculum, (list) => {
      upscLiveReceivedRef.current = true;
      setUpscNodes(list);
      setUpscLoaded(true);
    });
    const unsubHubButtons = subscribeToHubButtons(canSeeDraftCurriculum, setHubButtons);
    return () => {
      cancelled = true;
      unsubSettings();
      unsubUpscTree();
      unsubHubButtons();
    };
  }, [canSeeDraftCurriculum]);

  // Active Recall tree & games — dynamically loaded and attached only when viewing Active Recall or Admin
  const needActiveRecall = explorerView === 'active_recall' || route.view === 'admin';
  useEffect(() => {
    if (!needActiveRecall) return;
    let cancelled = false;
    let unsubActiveRecallTree: (() => void) | null = null;
    let unsubActiveRecall: (() => void) | null = null;
    void import('./lib/activeRecallService').then((mod) => {
      if (cancelled) return;
      unsubActiveRecallTree = mod.subscribeToActiveRecallTree(
        canSeeDraftCurriculum,
        setActiveRecallNodes
      );
      unsubActiveRecall = mod.subscribeToActiveRecallGames(
        canSeeDraftCurriculum,
        setActiveRecallGames
      );
    });
    return () => {
      cancelled = true;
      unsubActiveRecallTree?.();
      unsubActiveRecall?.();
    };
  }, [needActiveRecall, canSeeDraftCurriculum]);

  // Single live listener for public notifications — only attach for signed-in users
  useEffect(() => {
    if (!user) {
      setPublicNotifications([]);
      return;
    }
    return subscribeToPublicNotifications(
      (list) => setPublicNotifications(list),
      () => setPublicNotifications([])
    );
  }, [user]);

  // Automatically purge notifications older than 3 months from Firestore once per admin session
  const expiredNotifPurgeAttemptedRef = useRef(false);
  useEffect(() => {
    if (!isAdmin || expiredNotifPurgeAttemptedRef.current) return;
    expiredNotifPurgeAttemptedRef.current = true;
    void cleanupExpiredNotificationsViaApi().catch(() =>
      purgeExpiredPushNotifications().catch(() => 0)
    );
  }, [isAdmin]);

  // Pass plans & dynamic pricing plans — ONLY attach when signed in (never expose pricing to guests)
  const needPassPlans =
    Boolean(user) &&
    (route.view === 'passes' ||
      route.view === 'purchased_courses' ||
      route.view === 'admin' ||
      checkoutOpen ||
      Boolean(unlockTarget));
  useEffect(() => {
    if (!needPassPlans) return;
    const unsubLegacy = subscribeToPassPlans(canSeeInactivePlans, setPassPlans);
    const unsubDynamic = subscribeToPricingPlans(canSeeInactivePlans, setPricingPlans);
    const unsubBillingPlans = subscribeToBillingPlans(setSubscriptionPlans);
    return () => {
      unsubLegacy();
      unsubDynamic();
      unsubBillingPlans();
    };
  }, [needPassPlans, canSeeInactivePlans]);

  const needCoupons = Boolean(user) && (checkoutOpen || route.view === 'passes' || route.view === 'admin');
  useEffect(() => {
    if (!needCoupons) return;
    return subscribeToCoupons(canSeeInactiveCoupons, setCoupons);
  }, [needCoupons, canSeeInactiveCoupons]);

  const isLandingPortal = route.view === 'home' && explorerView === 'portal';

  const needBanners = Boolean(user) && route.view !== 'runner' && route.view !== 'blitz';
  useEffect(() => {
    if (!needBanners) return;
    return subscribeToBroadcastBanners(canSeeInactiveBanners, setBroadcastBanners);
  }, [needBanners, canSeeInactiveBanners]);

  // Legacy catalog & community attempt counts — attach on exam/planner/history/passes/purchased_courses/admin
  const needLegacyCatalog =
    route.view === 'exam' ||
    route.view === 'admin' ||
    route.view === 'history' ||
    route.view === 'planner' ||
    route.view === 'passes' ||
    route.view === 'purchased_courses';
  useEffect(() => {
    if (!needLegacyCatalog) return;
    const unsubExams = subscribeToExams(canSeeDraftCurriculum, (list) => {
      setExams(list);
      setCatalogLoaded(true);
    });
    const unsubSubjects = subscribeToSubjects(setSubjects);
    const unsubTests = subscribeToTests(canSeeDraftCurriculum, setTests);
    const unsubAttemptCounts = subscribeToPublicTestAttemptCounts(setAttemptCountsByTest);
    return () => {
      unsubExams();
      unsubSubjects();
      unsubTests();
      unsubAttemptCounts();
    };
  }, [needLegacyCatalog, canSeeDraftCurriculum]);

  // Core user-scoped subscriptions (profile & entitlements)
  useEffect(() => {
    if (!user) {
      setUserAttempts([]);
      setUserPasses([]);
      setDirectActivePasses([]);
      setUserSubscriptions([]);
      setUserPayments([]);
      setUnlockedItems([]);
      setPatronPerks(null);
      setIncomingFriendRequests([]);
      setOutgoingFriendRequests([]);
      setFriendships([]);
      setReferralSummary({ referredFriends: [], claimedByMe: null, totalEarnedInr: 0 });
      return;
    }

    const unsubProfile = subscribeToUserProfile(user.uid, (p) => {
      if (p) setProfile(p);
    });
    const unsubPasses = subscribeToUserPasses(user.uid, setUserPasses);
    const unsubActivePasses = subscribeToUserActivePasses(user.uid, setDirectActivePasses);
    const unsubUserSubs = subscribeToUserSubscriptions(user.uid, setUserSubscriptions);
    const unsubUnlocked = subscribeToUnlockedItems(user.uid, setUnlockedItems);
    const unsubPatronPerks = subscribeToPatronPerks(user.uid, setPatronPerks);

    return () => {
      unsubProfile();
      unsubPasses();
      unsubActivePasses();
      unsubUserSubs();
      unsubUnlocked();
      unsubPatronPerks();
    };
  }, [user]);

  // User attempts — skip on Page 1 entry portal for instant 0ms mount
  const needUserAttempts = Boolean(user) && !isLandingPortal;
  useEffect(() => {
    if (!user || !needUserAttempts) return;
    return subscribeToUserAttempts(user.uid, setUserAttempts);
  }, [user, needUserAttempts]);

  // User payment history — attach only on profile/store/courses/admin
  const needUserPayments =
    Boolean(user) &&
    (route.view === 'profile' ||
      route.view === 'refer' ||
      route.view === 'passes' ||
      route.view === 'purchased_courses' ||
      route.view === 'admin');
  useEffect(() => {
    if (!user || !needUserPayments) return;
    return subscribeToUserPayments(user.uid, setUserPayments);
  }, [user, needUserPayments]);

  // User referral ledger — attach only on refer/admin
  const needUserReferrals =
    Boolean(user) && (route.view === 'refer' || route.view === 'admin');
  useEffect(() => {
    if (!user || !needUserReferrals) return;
    return subscribeToUserReferrals(user.uid, setReferralSummary);
  }, [user, needUserReferrals]);

  // Social / Find Friends listeners — attach only on Find Friends or Notifications
  const needFriendSocial =
    Boolean(user) && (route.view === 'rivals' || route.view === 'notifications');
  useEffect(() => {
    if (!user || !needFriendSocial) return;
    const unsubIncomingReq = subscribeToIncomingFriendRequests(
      user.uid,
      setIncomingFriendRequests
    );
    const unsubOutgoingReq = subscribeToOutgoingFriendRequests(
      user.uid,
      setOutgoingFriendRequests
    );
    const unsubFriendships = subscribeToMyFriendships(user.uid, setFriendships);
    return () => {
      unsubIncomingReq();
      unsubOutgoingReq();
      unsubFriendships();
    };
  }, [user, needFriendSocial]);

  const unlockedItemIdSet = useMemo(
    () => new Set(unlockedItems.map((item) => item.itemId)),
    [unlockedItems]
  );

  const effectivePricingPlans = useMemo<PricingPlan[]>(() => {
    const merged = new Map<string, PricingPlan>();
    FIXED_BANKING_PRICING_PLANS.forEach((plan) => merged.set(plan.id, plan));
    const source =
      pricingPlans.length > 0
        ? pricingPlans
        : passPlans.map((p) => passPlanToPricingPlan(p));
    source.forEach((plan) => {
      merged.set(plan.id, plan);
    });
    return Array.from(merged.values());
  }, [pricingPlans, passPlans]);

  const knownTreeNodeIds = useMemo(
    () => collectKnownTreeNodeIds(upscNodes),
    [upscNodes]
  );

  const [sheetEntitlements, setSheetEntitlements] = useState<StudentAccessRow[]>([]);
  const [sheetActivePasses, setSheetActivePasses] = useState<ActiveUserPass[]>([]);
  const [sheetEntitlementTick, setSheetEntitlementTick] = useState(0);

  const refreshSheetEntitlements = useCallback(() => {
    setSheetEntitlementTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!user?.uid) {
      setSheetEntitlements([]);
      setSheetActivePasses([]);
      return;
    }
    let cancelled = false;
    void fetchMySheetEntitlements().then((res) => {
      if (cancelled || !res.ok) return;
      setSheetEntitlements(res.entitlements);
      setSheetActivePasses(res.activePasses);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, user?.email, sheetEntitlementTick]);

  // Capture ?redeem=CODE or ?code=CODE QR/deep-link pass codes and redeem automatically once signed in
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const urlCode = (params.get('redeem') || params.get('code') || '').trim().toUpperCase();
      if (urlCode && /^[A-Z0-9_-]{3,40}$/.test(urlCode)) {
        window.sessionStorage.setItem('sv_pending_redeem_code', urlCode);
        params.delete('redeem');
        params.delete('code');
        const nextQuery = params.toString();
        const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
      }
      const pending = window.sessionStorage.getItem('sv_pending_redeem_code');
      if (!pending || !user?.uid) return;
      window.sessionStorage.removeItem('sv_pending_redeem_code');
      void redeemAccessPassCode(pending)
        .then((res) => {
          showNotice(res.message, 'success');
          setSheetEntitlementTick((t) => t + 1);
        })
        .catch((err) => {
          showNotice(err instanceof Error ? err.message : 'Could not redeem pass link.', 'error');
        });
    } catch {
      // ignore storage errors
    }
  }, [user?.uid]);

  const unionActivePasses = useMemo<ActiveUserPass[]>(
    () =>
      sortByExpiryAsc([
        ...buildUnionActivePasses(directActivePasses, userPasses, profile),
        ...sheetActivePasses,
      ]),
    [directActivePasses, userPasses, profile, sheetActivePasses]
  );

  const userTierScope = useUserTierAndScope({
    user,
    profile,
    directActivePasses,
    legacyPasses: userPasses,
    userSubscriptions,
    exams,
    upscNodes,
    isAdmin,
  });

  const hasEffectivePass = isAdmin || userTierScope.isPaid;

  // Silently attach signed-in user identity to any already-granted browser push subscription
  useEffect(() => {
    if (!user?.uid) return;
    void syncExistingPushSubscriptionIdentity({
      userId: user.uid,
      userEmail: user.email || '',
    });
  }, [user?.uid, user?.email]);

  // Permission-scoped Admin subscriptions (avoids unauthorized queries for restricted sub-admins)
  const canReadAdminUsers =
    isAdmin &&
    (adminAccess.isRootOwner ||
      adminAccess.permissions.includes('manage_users') ||
      adminAccess.permissions.includes('view_overview'));
  const canReadAdminReferrals =
    isAdmin &&
    (adminAccess.isRootOwner ||
      adminAccess.permissions.includes('manage_referrals') ||
      adminAccess.permissions.includes('view_overview'));
  const canReadAdminHierarchy =
    isAdmin &&
    (adminAccess.isRootOwner || adminAccess.permissions.includes('manage_team'));
  const canModerateComments =
    isAdmin &&
    (adminAccess.isRootOwner ||
      adminAccess.permissions.includes('manage_curriculum') ||
      adminAccess.permissions.includes('manage_questions') ||
      adminAccess.permissions.includes('manage_users'));

  const inAdminView = route.view === 'admin';

  useEffect(() => {
    if (!inAdminView || !canReadAdminUsers) {
      setAllUsers([]);
      setAllPasses([]);
      setAllAttempts([]);
      setAllDonations([]);
      setAllPayments([]);
      setAllSubscriptions([]);
      return;
    }
    const unsubUsers = subscribeToAllUsersAdmin(setAllUsers);
    const unsubPasses = subscribeToAllPassesAdmin(setAllPasses);
    const unsubAttempts = subscribeToAllAttemptsAdmin(setAllAttempts);
    const unsubDonations = subscribeToAllDonationsAdmin(setAllDonations);
    const unsubPayments = subscribeToAllPaymentsAdmin(setAllPayments);
    const unsubSubscriptions = subscribeToAllSubscriptionsAdmin(setAllSubscriptions);
    return () => {
      unsubUsers();
      unsubPasses();
      unsubAttempts();
      unsubDonations();
      unsubPayments();
      unsubSubscriptions();
    };
  }, [inAdminView, canReadAdminUsers]);

  useEffect(() => {
    if (!inAdminView || !canReadAdminReferrals) {
      setAllReferrals([]);
      return;
    }
    return subscribeToAllReferralsAdmin(setAllReferrals);
  }, [inAdminView, canReadAdminReferrals]);

  useEffect(() => {
    if (!inAdminView || !canModerateComments) {
      setAllComments([]);
      return;
    }
    return subscribeToAllCommentsAdmin(setAllComments);
  }, [inAdminView, canModerateComments]);

  // Silently redirect non-admin customers away from /admin so admin UI is never exposed to them
  useEffect(() => {
    if (!authLoading && adminAccessSettled && route.view === 'admin' && !isAdmin) {
      setRoute({ view: 'home' });
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.history.replaceState(null, '', '/');
      }
    }
  }, [authLoading, adminAccessSettled, route.view, isAdmin]);

  useEffect(() => {
    if (!inAdminView || !canReadAdminHierarchy || !adminAccess.email) {
      setHierarchyMembers([]);
      setAuditLogs([]);
      return;
    }
    const isFounder = Boolean(adminAccess.isPrimaryFounder);
    const isCoOwner = !isFounder && (adminAccess.isRootOwner || adminAccess.level === 0);
    const unsubTree = subscribeToAdminHierarchyTree(
      isFounder,
      isCoOwner,
      adminAccess.email,
      setHierarchyMembers
    );
    const unsubLogs = subscribeToAdminAuditLogs(
      isFounder,
      isCoOwner,
      adminAccess.email,
      setAuditLogs
    );
    return () => {
      unsubTree();
      unsubLogs();
    };
  }, [
    inAdminView,
    canReadAdminHierarchy,
    adminAccess.isPrimaryFounder,
    adminAccess.isRootOwner,
    adminAccess.level,
    adminAccess.email,
  ]);

  // Sync document.title with live siteSettings.siteTitle
  useEffect(() => {
    const title = siteSettings.siteTitle?.trim() || 'Score Vault';
    document.title = `${title} — Competitive Exam Mock Tests`;
  }, [siteSettings.siteTitle]);

  const handleSeedUpscTree = useCallback(async () => {
    setSeeding(true);
    try {
      const res = await seedDefaultUpscTree();
      showNotice(
        `Exam catalog ready: ${res.examsCount} exam (UPSC), ${res.categoriesCount} categories & ${res.testsCount} playable tests!`
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Exam catalog seeding failed.', 'error');
    } finally {
      setSeeding(false);
    }
  }, [showNotice]);

  // Auto-seed demo platform data once when admin logs into a fresh database
  const handleSeedDemoData = useCallback(async () => {
    setSeeding(true);
    try {
      await seedDefaultUpscTree();
      await seedFullPlatformData();
      showNotice('Default UPSC exam & Pass Plans synced.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Seeding failed.', 'error');
    } finally {
      setSeeding(false);
    }
  }, [showNotice]);

  const handleResetToBankHierarchy = useCallback(async () => {
    await handleSeedUpscTree();
  }, [handleSeedUpscTree]);

  // Never auto-seed default exams — show only exams and tests actually created by the admin.

  const [authGlowGoogle, setAuthGlowGoogle] = useState(false);

  // Auth actions (opens streamlined Google + Email/Password modal)
  const openAuthModal = useCallback(
    (mode: 'login' | 'register' | 'complete_profile' = 'login', glowGoogle = false) => {
      setAuthModalMode(mode);
      setAuthGlowGoogle(glowGoogle);
      setAuthModalOpen(true);
    },
    []
  );

  const handleSignIn = useCallback(async () => {
    setAuthPromptReason(null);
    openAuthModal('login', false);
  }, [openAuthModal]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      disconnectGoogleWorkspace(false);
      removeLocalSnapshot(LOCAL_CLOUD_KEYS.AUTH_HINT);
      setCachedAuthHint(null);
      wasSignedInRef.current = false;
      pendingCheckoutPlanIdRef.current = null;
      setReturnExplorerSnapshot(null);
      setProfilePromptDismissed(false);
      setMobileSidebarOpen(false);
      // Always return signed-out users to Page 1 with zero Back button option
      routeHistoryRef.current = [];
      setExplorerView(getHomeRootExplorerView());
      setExplorerPathIds([]);
      setExplorerMode('test_series');
      setRecallExamId(undefined);
      setRecallGameId(null);
      setRoute({ view: 'home' });
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/');
        scrollMainToTop(true);
      }
      showNotice('Signed out.');
    } catch {
      showNotice('Could not sign out.', 'error');
    }
  }, [showNotice, scrollMainToTop]);

  const buildCurrentExplorerLabel = useCallback(
    (categoryOverrideId?: string | null) => {
      const nodeMap = new Map(upscNodes.map((n) => [n.id, n]));
      const parts = explorerPathIds
        .map((id) => nodeMap.get(id)?.title)
        .filter((t): t is string => Boolean(t));
      const catId = categoryOverrideId ?? explorerCategoryId;
      if (catId && catId !== '__all__') {
        const catTitle = nodeMap.get(catId)?.title;
        if (catTitle) parts.push(catTitle);
      }
      return parts.join(' > ') || 'Exams';
    },
    [upscNodes, explorerPathIds, explorerCategoryId]
  );

  const restoreReturnExplorerSnapshot = useCallback(() => {
    const snap = returnExplorerSnapshot;
    setReturnExplorerSnapshot(null);
    if (!snap) {
      navigate({ view: 'home' }, { preserveExplorer: true });
      return;
    }
    pendingDeepLinkPathRef.current = null;
    setExplorerView(snap.explorerView);
    setExplorerPathIds(snap.explorerPathIds);
    setExplorerCategoryId(snap.explorerCategoryId);
    setActiveHubButtonId(snap.activeHubButtonId);
    setHighlightedTestId(snap.highlightedTestId);
    setExplorerMode('test_series');
    setRecallExamId(undefined);
    setRecallGameId(null);
    navigate({ view: 'home' }, { preserveExplorer: true });
  }, [returnExplorerSnapshot, navigate]);

  const navigateToPlanExamScreen = useCallback(
    (plan?: PricingPlan | null, customNotice?: string) => {
      const target = resolveExplorerTargetForPlan(plan, upscNodes);
      setReturnExplorerSnapshot(null);
      pendingDeepLinkPathRef.current = null;
      setExplorerView(target.explorerView);
      setExplorerPathIds(target.pathIds);
      setExplorerCategoryId(target.categoryId);
      setActiveHubButtonId(null);
      setHighlightedTestId(null);
      setRecallPathIds([]);
      setExplorerMode('test_series');
      setRecallExamId(undefined);
      setRecallGameId(null);
      navigate({ view: 'home' }, { preserveExplorer: true });
      if (customNotice) {
        showNotice(customNotice);
      }
    },
    [upscNodes, navigate, showNotice]
  );

  // Checkout helpers (course-category & dynamic plan scoped)
  const openCheckoutForPlan = useCallback(
    (plan?: PassPlan, testTitleForLock?: string, requiredCategory?: ExamCategory) => {
      if (!user) {
        openAuthModal('register');
        return;
      }
      setCheckoutPlanId(plan?.id);
      setCheckoutRequiredCategory(requiredCategory ?? null);
      setLockedTestTitle(testTitleForLock ?? null);
      setCheckoutOpen(true);
    },
    [user, openAuthModal]
  );

  const openCheckoutForPlanId = useCallback(
    (planId: string) => {
      if (!user) {
        pendingCheckoutPlanIdRef.current = planId;
        setAuthPromptReason('Sign in to complete your Exam Pass unlock');
        openAuthModal('login');
        return;
      }
      setUnlockTarget(null);
      setCheckoutPlanId(planId);
      setCheckoutRequiredCategory(null);
      setLockedTestTitle(null);
      setCheckoutOpen(true);
    },
    [user, openAuthModal]
  );

  const openUnlockModalForTest = useCallback(
    (descriptor: TestAccessDescriptor) => {
      if (!user) {
        setAuthPromptReason(`Sign in to access "${descriptor.title}"`);
        openAuthModal('login');
        return;
      }
      const testNode = descriptor.id ? upscNodes.find((n) => n.id === descriptor.id) : undefined;
      const parentCatId =
        explorerCategoryId ??
        (testNode?.parentId &&
        upscNodes.some((n) => n.id === testNode.parentId && n.nodeType === 'category')
          ? testNode.parentId
          : null);
      setReturnExplorerSnapshot({
        explorerView: explorerView === 'portal' ? 'exams' : explorerView,
        explorerPathIds: [...explorerPathIds],
        explorerCategoryId: parentCatId,
        activeHubButtonId,
        highlightedTestId: descriptor.id ?? null,
        label: buildCurrentExplorerLabel(parentCatId),
        descriptor,
      });
      setUnlockTarget(null);
      navigate({ view: 'passes' });
    },
    [
      user,
      openAuthModal,
      upscNodes,
      explorerCategoryId,
      explorerView,
      explorerPathIds,
      activeHubButtonId,
      buildCurrentExplorerLabel,
      navigate,
    ]
  );

  // Razorpay Subscription AutoPay Checkout Launcher
  const handleStartSubscriptionCheckout = useCallback(
    async (plan: SubscriptionPlanConfig) => {
      if (siteSettings.razorpayEnabled === false) {
        showNotice(
          'Razorpay AutoPay is currently paused by Admin. Please choose an Exam Pass via Manual QR.',
          'error'
        );
        return;
      }
      if (!user) {
        setAuthPromptReason(`Sign in to activate ${plan.name}`);
        openAuthModal('login');
        return;
      }
      setSubscriptionBusyPlanId(plan.id);
      try {
        await launchSubscriptionCheckout({
          plan,
          profile,
          onRequireAuth: () => {
            setSubscriptionBusyPlanId(null);
            setAuthPromptReason(`Sign in to activate ${plan.name}`);
            openAuthModal('login');
          },
          onDismiss: () => {
            setSubscriptionBusyPlanId(null);
          },
          onFailure: (reason) => {
            setSubscriptionBusyPlanId(null);
            showNotice(reason, 'error');
          },
          onSuccess: (result) => {
            setSubscriptionBusyPlanId(null);
            setUnlockTarget(null);
            setJustUnlockedPlanId(plan.id);
            setJustUnlockedAt(Date.now());
            window.setTimeout(() => {
              setJustUnlockedPlanId((cur) => (cur === plan.id ? null : cur));
            }, 4800);
            showNotice(
              `${result.planName} activated! Returning you to your exam page.`
            );
            if (returnExplorerSnapshot) {
              restoreReturnExplorerSnapshot();
            } else {
              navigateToPlanExamScreen(undefined);
            }
          },
        });
      } catch (err) {
        setSubscriptionBusyPlanId(null);
        showNotice(
          err instanceof Error ? err.message : 'Unable to start Razorpay subscription.',
          'error'
        );
      }
    },
    [
      siteSettings.razorpayEnabled,
      user,
      profile,
      openAuthModal,
      showNotice,
      returnExplorerSnapshot,
      restoreReturnExplorerSnapshot,
      navigateToPlanExamScreen,
    ]
  );

  // Access-gated Test Launch:
  // Step 1 -> Require login on ANY test click when signed out (and resume automatically after login)
  // Step 2 -> After login, if unpurchased, open the unique 2-Step Course Activation & Purchase Gate
  const handleRequestStartTest = useCallback(
    (test: MockTest) => {
      const now = Date.now();
      if (now - testLaunchGuardRef.current < 650) return;
      testLaunchGuardRef.current = now;

      if (!user) {
        pendingTestActionRef.current = { type: 'legacy', test };
        setAuthPromptReason(`Sign in to activate & start "${test.title}"`);
        openAuthModal('login');
        return;
      }

      const testExam = exams.find((e) => e.id === test.examId);
      const testCategory = resolveExamCategory(testExam, exams);
      const descriptor: TestAccessDescriptor = {
        id: test.id,
        examId: test.examId,
        category: normalizeCategoryTag(test.category || testCategory),
        isFreeSample: Boolean(test.isFreeSample),
        isFree: Boolean(test.isFreeSample || test.isDailyDose),
        title: test.title,
        singlePriceINR: test.singlePriceINR,
      };
      const hasPurchasedAccess =
        Boolean(test.isFreeSample) ||
        Boolean(test.isDailyDose) ||
        isAdmin ||
        hasTestAccess(unionActivePasses, descriptor, now, unlockedItemIdSet, userSubscriptions) ||
        hasPassAccessForExam(profile, userPasses, testExam, exams) ||
        userSubscriptions.some((s) => isSubscriptionEntitled(s));

      if (!hasPurchasedAccess) {
        setUnlockTarget(descriptor);
        return;
      }
      setPreTestTarget(test);
    },
    [
      exams,
      isAdmin,
      profile,
      userPasses,
      unionActivePasses,
      unlockedItemIdSet,
      userSubscriptions,
      user,
      openAuthModal,
    ]
  );

  // Direct launch handler for Level-4 UPSC / Test Series Tree tests
  const handleStartUpscTest = useCallback(
    (testNode: UpscTreeNode) => {
      const nowClick = Date.now();
      if (nowClick - testLaunchGuardRef.current < 650) return;
      testLaunchGuardRef.current = nowClick;

      if (!user) {
        pendingTestActionRef.current = { type: 'upsc', node: testNode };
        setAuthPromptReason(`Sign in to activate & start "${testNode.title}"`);
        openAuthModal('login');
        return;
      }

      const nowMs = Date.now();
      const lwStart = testNode.liveWindow?.startsAt ? Date.parse(testNode.liveWindow.startsAt) : NaN;
      const lwEnd = testNode.liveWindow?.endsAt ? Date.parse(testNode.liveWindow.endsAt) : NaN;
      const hasLiveWindow = Number.isFinite(lwStart) && Number.isFinite(lwEnd);
      const isLiveNow = hasLiveWindow && nowMs >= lwStart && nowMs <= lwEnd;
      const isLiveUpcoming = hasLiveWindow && nowMs < lwStart;

      if (isLiveUpcoming && !isAdmin) {
        showNotice(
          `This scheduled mock opens on ${new Date(lwStart).toLocaleString()}.`,
          'error'
        );
        return;
      }

      const nodeMap = new Map(upscNodes.map((n) => [n.id, n]));
      const descriptor = buildUpscTestAccessDescriptor(testNode, nodeMap, isLiveNow);
      const hasPurchasedAccess =
        isAdmin ||
        Boolean(descriptor.isFree) ||
        hasTestAccess(
          unionActivePasses,
          descriptor,
          nowMs,
          unlockedItemIdSet,
          userSubscriptions,
          knownTreeNodeIds
        );

      if (!hasPurchasedAccess) {
        openUnlockModalForTest(descriptor);
        return;
      }
      const bundle = adaptUpscTestNodeToMockTest(testNode, upscNodes);
      const isMains =
        bundle.mockTest.testStage === 'mains_qcab' &&
        (bundle.mockTest.mainsPrompts?.length ?? 0) > 0;
      if (!isMains && bundle.questions.length === 0) {
        showNotice('This test has no questions published yet.', 'error');
        return;
      }
      setActiveUpscBundle(bundle);
      setPreTestTarget(bundle.mockTest);
    },
    [
      user,
      isAdmin,
      upscNodes,
      knownTreeNodeIds,
      unionActivePasses,
      unlockedItemIdSet,
      userSubscriptions,
      openUnlockModalForTest,
      openAuthModal,
      showNotice,
    ]
  );

  // Launch the Permanent Free Sample Mock Test (1 full-length free sample per exam category)
  const handleStartFreeSample = useCallback(() => {
    if (!user) {
      setAuthPromptReason('Sign in first to start the Free Sample Mock Test.');
      openAuthModal('login');
      return;
    }
    if (siteSettings.freeSampleEnabled === false) {
      showNotice('Free Sample Mock is currently turned off by Admin.');
      return;
    }
    const preferredId = siteSettings.freeSampleTestId?.trim();
    const publishedUpscTests = upscNodes.filter(
      (n) => n.nodeType === 'test' && (n.questions?.length ?? 0) > 0
    );
    const preferredUpsc = preferredId
      ? publishedUpscTests.find((n) => n.id === preferredId)
      : undefined;
    const fallbackUpsc =
      preferredUpsc ||
      publishedUpscTests.find((n) => n.isFree !== false) ||
      publishedUpscTests[0];

    if (fallbackUpsc) {
      handleStartUpscTest({ ...fallbackUpsc, isFree: true });
      return;
    }

    const preferredLegacy = preferredId
      ? tests.find((t) => t.id === preferredId && t.isPublished)
      : undefined;
    const fallbackLegacy =
      preferredLegacy ||
      tests.find((t) => t.isPublished && t.isFreeSample) ||
      tests.find((t) => t.isPublished);

    if (fallbackLegacy) {
      handleRequestStartTest({ ...fallbackLegacy, isFreeSample: true });
      return;
    }

    navigate({ view: 'home' });
    setExplorerView('exams');
    showNotice('Browse any exam category below to take your Free Sample Mock Test.');
  }, [
    user,
    openAuthModal,
    siteSettings.freeSampleEnabled,
    siteSettings.freeSampleTestId,
    upscNodes,
    tests,
    handleStartUpscTest,
    handleRequestStartTest,
    navigate,
    showNotice,
  ]);

  // Single Mock Test / PYQ Pack Unlock via Unified Checkout Engine
  const handleUnlockSingleTest = useCallback(
    async (descriptor: TestAccessDescriptor) => {
      if (!descriptor.id || !descriptor.singlePriceINR || descriptor.singlePriceINR <= 0) {
        return;
      }
      if (!user) {
        setUnlockTarget(null);
        openAuthModal('login');
        return;
      }
      if (siteSettings.razorpayEnabled === false) {
        const matching = findMatchingPlansForTest(
          effectivePricingPlans,
          descriptor,
          knownTreeNodeIds
        );
        const fallbackPlan = matching[0] || effectivePricingPlans.find((p) => p.isActive);
        setUnlockTarget(null);
        setCheckoutPlanId(fallbackPlan?.id);
        setCheckoutRequiredCategory(
          descriptor.category ? categoryTagToLegacySlug(descriptor.category) : null
        );
        setLockedTestTitle(descriptor.title || null);
        setCheckoutOpen(true);
        showNotice('Razorpay is paused — pay via UPI QR to unlock immediately.');
        return;
      }
      setSingleUnlockBusy(true);
      try {
        await launchScoreVaultCheckout({
          paymentType: 'single_unlock',
          itemId: descriptor.id,
          title: descriptor.title || 'Single Mock Test Unlock',
          description: `Instant single-test unlock: ${descriptor.title || 'Score Vault Mock Test'}`,
          amountINR: descriptor.singlePriceINR,
          profile,
          metadata: {
            examId: descriptor.examId || '',
            category: descriptor.category || '',
          },
          onRequireAuth: () => {
            setSingleUnlockBusy(false);
            setUnlockTarget(null);
            openAuthModal('login');
          },
          onDismiss: () => {
            setSingleUnlockBusy(false);
          },
          onFailure: (reason) => {
            setSingleUnlockBusy(false);
            showNotice(reason, 'error');
          },
          onSuccess: () => {
            setSingleUnlockBusy(false);
            setUnlockTarget(null);
            setJustUnlockedAt(Date.now());
            showNotice(`"${descriptor.title || 'Test'}" unlocked! Launching your exam hall.`);
            // Immediately launch the unlocked test
            const upscNode = upscNodes.find(
              (n) => n.id === descriptor.id && n.nodeType === 'test'
            );
            if (upscNode) {
              const bundle = adaptUpscTestNodeToMockTest(upscNode, upscNodes);
              setActiveUpscBundle(bundle);
              setPreTestTarget(bundle.mockTest);
              return;
            }
            const legacy = tests.find((t) => t.id === descriptor.id);
            if (legacy) {
              setPreTestTarget(legacy);
            }
          },
        });
      } catch (err) {
        setSingleUnlockBusy(false);
        showNotice(
          err instanceof Error ? err.message : 'Unable to start Razorpay checkout.',
          'error'
        );
      }
    },
    [
      user,
      siteSettings.razorpayEnabled,
      effectivePricingPlans,
      knownTreeNodeIds,
      profile,
      upscNodes,
      tests,
      openAuthModal,
      showNotice,
    ]
  );

  // Begin Test after choosing Timed vs Practice Mode, Paper Hall Style & Official Exam Language
  const handleBeginTest = useCallback(
    async (
      test: MockTest,
      mode: ExamMode,
      forceFullAccess = false,
      _hallStyle?: ExamHallStyle,
      examLanguage?: string
    ) => {
      // Strict defense-in-depth: signed-out visitors can NEVER start ANY free or paid test
      if (!user) {
        setPreTestTarget(null);
        setAuthPromptReason(`Sign in to start "${test.title}"`);
        openAuthModal('login');
        return;
      }

      // Strict atomic launch cooldown to prevent rapid double/triple-click bypass or double mount
      const launchNow = Date.now();
      if (launchNow - testLaunchGuardRef.current < 650) return;
      testLaunchGuardRef.current = launchNow;

      // Enforce admin-configurable max attempts per test (default 3)
      const maxAttemptsAllowed =
        typeof siteSettings.maxAttemptsPerTest === 'number' &&
        Number.isFinite(siteSettings.maxAttemptsPerTest)
          ? Math.max(1, Math.min(20, Math.floor(siteSettings.maxAttemptsPerTest)))
          : 3;
      if (!forceFullAccess && test.id !== DAILY_SPRINT_TEST_ID) {
        const usedAttempts = userAttempts.filter((a) => a.testId === test.id).length;
        if (usedAttempts >= maxAttemptsAllowed) {
          showNotice(
            `Max ${maxAttemptsAllowed} attempts reached for this test. View your Result Analysis instead.`,
            'error'
          );
          return;
        }
      }

      // Strict entitlement check even if invoked via cached resume draft or direct route
      if (!forceFullAccess && !isAdmin && test.id !== DAILY_SPRINT_TEST_ID) {
        const nodeMap = new Map(upscNodes.map((n) => [n.id, n]));
        const matchedUpsc = upscNodes.find((n) => n.id === test.id && n.nodeType === 'test');
        if (matchedUpsc) {
          const lwStart = matchedUpsc.liveWindow?.startsAt ? Date.parse(matchedUpsc.liveWindow.startsAt) : NaN;
          const lwEnd = matchedUpsc.liveWindow?.endsAt ? Date.parse(matchedUpsc.liveWindow.endsAt) : NaN;
          const isLiveNow = Number.isFinite(lwStart) && Number.isFinite(lwEnd) && launchNow >= lwStart && launchNow <= lwEnd;
          const descriptor = buildUpscTestAccessDescriptor(matchedUpsc, nodeMap, isLiveNow);
          const allowed =
            Boolean(descriptor.isFree) ||
            hasTestAccess(
              unionActivePasses,
              descriptor,
              launchNow,
              unlockedItemIdSet,
              userSubscriptions,
              knownTreeNodeIds
            );
          if (!allowed) {
            setPreTestTarget(null);
            openUnlockModalForTest(descriptor);
            return;
          }
        } else {
          const testExam = exams.find((e) => e.id === test.examId);
          const testCategory = resolveExamCategory(testExam, exams);
          const descriptor: TestAccessDescriptor = {
            id: test.id,
            examId: test.examId,
            category: normalizeCategoryTag(test.category || testCategory),
            isFreeSample: Boolean(test.isFreeSample),
            isFree: Boolean(test.isFreeSample || test.isDailyDose),
            title: test.title,
            singlePriceINR: test.singlePriceINR,
          };
          const allowed =
            Boolean(test.isFreeSample) ||
            Boolean(test.isDailyDose) ||
            hasTestAccess(unionActivePasses, descriptor, launchNow, unlockedItemIdSet, userSubscriptions, knownTreeNodeIds) ||
            hasPassAccessForExam(profile, userPasses, testExam, exams);
          if (!allowed) {
            setPreTestTarget(null);
            setUnlockTarget(descriptor);
            return;
          }
        }
      }

      // Request locked full-screen synchronously inside the click gesture
      try {
        if (typeof document !== 'undefined' && !document.fullscreenElement && document.documentElement.requestFullscreen) {
          void document.documentElement.requestFullscreen().catch(() => {
            // Handled gracefully inside ExamRunner if blocked
          });
        }
        const navKb = (navigator as Navigator & { keyboard?: { lock?: (keys?: string[]) => Promise<void> } }).keyboard;
        if (navKb?.lock) {
          void navKb.lock(['Escape']).catch(() => {});
        }
      } catch {
        // Ignore browser-specific fullscreen/keyboard lock rejections
      }

      if (route.view !== 'runner' && route.view !== 'blitz' && route.view !== 'analysis') {
        testReturnSnapRef.current = captureAppNavSnapshot();
      }
      const sessionKey = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const resolvedHallStyle: ExamHallStyle =
        test.testStage === 'mains_qcab' ? 'paper_mains' : 'cbt';
      const upscNode = upscNodes.find((n) => n.id === test.id && n.nodeType === 'test');
      const directBundle = upscNode
        ? adaptUpscTestNodeToMockTest(upscNode, upscNodes)
        : test.id === DAILY_SPRINT_TEST_ID
        ? (await import('./data/dailySprintBank')).buildTodayDailySprintBundle()
        : activeUpscBundle?.mockTest.id === test.id
        ? activeUpscBundle
        : null;
      if (directBundle) {
        const bundle = directBundle;
        const isMains =
          bundle.mockTest.testStage === 'mains_qcab' &&
          (bundle.mockTest.mainsPrompts?.length ?? 0) > 0;
        setPreTestTarget(null);
        setRunnerQuestions([]);
        setRunnerFallbackRaw([]);
        setRunnerPreviewLocked(false);
        setActiveSessionId('');
        setActiveUpscBundle(bundle);
        setRoute({
          view: 'runner',
          testId: bundle.mockTest.id,
          mode,
          hallStyle: isMains ? 'paper_mains' : resolvedHallStyle,
          examLanguage: examLanguage || 'en',
          sessionKey,
        });
        if (isMains) {
          setRunnerLoading(false);
          return;
        }
        setRunnerLoading(true);
        saveResumeSnapshot(user?.uid, {
          inProgressAttemptId: bundle.mockTest.id,
          inProgressMode: mode,
          activeTestTitle: bundle.mockTest.title,
          activeExamId: bundle.mockTest.examId,
        });
        try {
          let resolvedQuestions = bundle.questions;
          if (resolvedQuestions.length === 0 && !isMains) {
            const inMemoryNode = upscNodes.find(
              (n) => n.id === bundle.mockTest.id && n.nodeType === 'test'
            );
            if (inMemoryNode) {
              resolvedQuestions = adaptUpscTestNodeToMockTest(inMemoryNode, upscNodes).questions;
            } else {
              const cachedTree = await getCachedTestBundle<UpscTreeNode[]>(
                LOCAL_CLOUD_IDB_KEYS.UPSC_TREE_FULL_PUB
              );
              const matchedNode = cachedTree?.find(
                (n) => n.id === bundle.mockTest.id && n.nodeType === 'test'
              );
              if (matchedNode) {
                resolvedQuestions = adaptUpscTestNodeToMockTest(
                  matchedNode,
                  cachedTree || upscNodes
                ).questions;
              }
            }
          }
          const prepared = await prepareServerExamSession(bundle.mockTest, resolvedQuestions);
          setActiveSessionId(prepared.sessionId);
          setRunnerQuestions(prepared.questions);
          setRunnerFallbackRaw(resolvedQuestions);
        } catch (err) {
          showNotice(
            err instanceof Error ? err.message : 'Unable to start UPSC exam session.',
            'error'
          );
          returnToOriginTestList(bundle.mockTest.examId);
        } finally {
          setRunnerLoading(false);
        }
        return;
      }

      const testExam = exams.find((e) => e.id === test.examId);
      const fullAccess =
        forceFullAccess ||
        test.isFreeSample ||
        Boolean(test.isDailyDose) ||
        isAdmin ||
        hasPassAccessForExam(profile, userPasses, testExam, exams);
      const previewLimit =
        !fullAccess && (test.freePreviewCount ?? 0) > 0
          ? Math.max(1, Math.floor(test.freePreviewCount!))
          : undefined;

      setPreTestTarget(null);
      setRunnerLoading(true);
      setRunnerQuestions([]);
      setRunnerFallbackRaw([]);
      setRunnerPreviewLocked(false);
      setActiveSessionId('');

      let effectiveFullAccess = fullAccess;
      let effectivePreviewLimit = previewLimit;
      if (user && !test.isFreeSample && !test.isDailyDose && !isAdmin && !forceFullAccess) {
        const lockCheck = await requestServerTestStart(test.id);
        if (!lockCheck.allowed) {
          setRunnerLoading(false);
          const reqCat = lockCheck.requiredCategory || resolveExamCategory(testExam, exams);
          showNotice(
            lockCheck.error || `Activate a ${EXAM_CATEGORY_LABELS[reqCat]} Pass to unlock this test.`,
            'error'
          );
          openCheckoutForPlan(undefined, test.title, reqCat);
          return;
        }
        if (lockCheck.previewOnly && (lockCheck.previewLimit ?? 0) > 0) {
          effectiveFullAccess = false;
          effectivePreviewLimit = lockCheck.previewLimit;
        } else {
          effectiveFullAccess = true;
          effectivePreviewLimit = undefined;
        }
      }

      setRoute({
        view: 'runner',
        testId: test.id,
        mode,
        hallStyle: resolvedHallStyle,
        examLanguage: examLanguage || 'en',
        sessionKey,
      });
      saveResumeSnapshot(user?.uid, {
        inProgressAttemptId: test.id,
        inProgressMode: mode,
        activeTestTitle: test.title,
        activeExamId: test.examId,
      });

      try {
        const rawQuestions = await fetchQuestionsForTest(
          test,
          effectiveFullAccess,
          effectivePreviewLimit
        );
        if (rawQuestions.length === 0) {
          showNotice(
            effectivePreviewLimit
              ? 'No free preview questions are unlocked on this test yet. Activate a Pass to unlock all questions.'
              : 'This mock test has no published questions yet.',
            'error'
          );
          returnToOriginTestList(test.examId);
          return;
        }

        const prepared = await prepareServerExamSession(test, rawQuestions);
        setActiveSessionId(prepared.sessionId);
        setRunnerQuestions(prepared.questions);
        setRunnerFallbackRaw(rawQuestions);
        setRunnerPreviewLocked(
          Boolean(effectivePreviewLimit && test.questionCount > rawQuestions.length)
        );
      } catch (err) {
        showNotice(
          err instanceof Error ? err.message : 'Unable to start exam session.',
          'error'
        );
        returnToOriginTestList(test.examId);
      } finally {
        setRunnerLoading(false);
      }
    },
    [
      userPrefs.defaultPaperHallMode,
      upscNodes,
      exams,
      isAdmin,
      profile,
      userPasses,
      unionActivePasses,
      unlockedItemIdSet,
      userSubscriptions,
      knownTreeNodeIds,
      userAttempts,
      siteSettings.maxAttemptsPerTest,
      user,
      openAuthModal,
      openUnlockModalForTest,
      openCheckoutForPlan,
      route.view,
      captureAppNavSnapshot,
      returnToOriginTestList,
      showNotice,
    ]
  );

  // Launch Gamified Speed Blitz Runner for a catalog test
  const handleStartBlitz = useCallback(
    async (test: MockTest) => {
      if (!user) {
        setAuthPromptReason(`Sign in to start "${test.title}"`);
        openAuthModal('login');
        return;
      }
      const nowClick = Date.now();
      if (nowClick - testLaunchGuardRef.current < 650) return;
      testLaunchGuardRef.current = nowClick;

      const testExam = exams.find((e) => e.id === test.examId);
      const testCategory = resolveExamCategory(testExam, exams);
      const descriptor: TestAccessDescriptor = {
        id: test.id,
        examId: test.examId,
        category: normalizeCategoryTag(test.category || testCategory),
        isFreeSample: Boolean(test.isFreeSample),
        isFree: Boolean(test.isFreeSample || test.isDailyDose),
        title: test.title,
        singlePriceINR: test.singlePriceINR,
      };
      const fullAccess =
        test.isFreeSample ||
        Boolean(test.isDailyDose) ||
        isAdmin ||
        hasTestAccess(unionActivePasses, descriptor, nowClick, unlockedItemIdSet, userSubscriptions, knownTreeNodeIds) ||
        hasPassAccessForExam(profile, userPasses, testExam, exams);
      if (!fullAccess) {
        openCheckoutForPlan(undefined, test.title, testCategory);
        return;
      }

      setBlitzLoading(true);
      setBlitzQuestions([]);
      setRoute({ view: 'blitz', testId: test.id, customTitle: test.title });
      try {
        const raw = await fetchQuestionsForTest(test, true);
        setBlitzQuestions(raw);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Could not load Speed Blitz.', 'error');
        navigate({ view: 'home' });
      } finally {
        setBlitzLoading(false);
      }
    },
    [
      exams,
      isAdmin,
      profile,
      userPasses,
      unionActivePasses,
      unlockedItemIdSet,
      userSubscriptions,
      knownTreeNodeIds,
      user,
      openAuthModal,
      openCheckoutForPlan,
      navigate,
      showNotice,
    ]
  );

  // Re-Attempt ONLY Wrong & Skipped Questions from Latest Analysis in Practice Mode
  const handleReattemptWrong = useCallback(async () => {
    if (!latestResult) return;
    const { test, result } = latestResult;
    const wrongOrSkippedSolutions = result.solutions.filter((s) => s.outcome !== 'correct');
    if (wrongOrSkippedSolutions.length === 0) {
      showNotice('All questions were answered correctly—no mistakes left to re-attempt!');
      return;
    }

    const subsetQuestions: TestQuestion[] = wrongOrSkippedSolutions.map((sol, idx) => ({
      id: sol.id,
      testId: test.id,
      examId: test.examId,
      subjectId: test.subjectId || '',
      topic: sol.topic,
      prompt: sol.prompt,
      options: sol.options,
      correctIndex: sol.correctIndex,
      explanation: sol.explanation,
      orderIndex: idx,
      isFreeSample: test.isFreeSample,
      isPublished: true,
    }));

    setRunnerLoading(true);
    setRunnerQuestions([]);
    setRunnerFallbackRaw([]);
    setActiveSessionId('');
    setRoute({ view: 'runner', testId: test.id, mode: 'practice', focusWrongOnly: true });

    try {
      const prepared = await prepareServerExamSession(test, subsetQuestions);
      setActiveSessionId(prepared.sessionId);
      setRunnerQuestions(prepared.questions);
      setRunnerFallbackRaw(subsetQuestions);
      showNotice(
        `Focused Mistake Drill launched with ${subsetQuestions.length} wrong/skipped question(s).`
      );
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Unable to start focused mistake drill.',
        'error'
      );
      setRoute({ view: 'analysis', testId: test.id });
    } finally {
      setRunnerLoading(false);
    }
  }, [latestResult, showNotice]);

  const examsById = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams]);
  const testsById = useMemo(() => new Map(tests.map((t) => [t.id, t])), [tests]);

  const practiceAnswerKey = useMemo<Record<string, number> | undefined>(() => {
    if (route.view !== 'runner' || route.mode !== 'practice' || runnerFallbackRaw.length === 0) {
      return undefined;
    }
    const map: Record<string, number> = {};
    for (const q of runnerFallbackRaw) {
      if (typeof q.correctIndex === 'number' && Number.isFinite(q.correctIndex)) {
        map[q.id] = q.correctIndex;
      }
    }
    return Object.keys(map).length > 0 ? map : undefined;
  }, [route, runnerFallbackRaw]);

  const practiceExplanations = useMemo<
    | Record<string, { correctIndex: number; explanation: string; shortcutTip?: string }>
    | undefined
  >(() => {
    if (route.view !== 'runner' || route.mode !== 'practice' || runnerFallbackRaw.length === 0) {
      return undefined;
    }
    const map: Record<
      string,
      { correctIndex: number; explanation: string; shortcutTip?: string }
    > = {};
    for (const q of runnerFallbackRaw) {
      if (typeof q.correctIndex === 'number' && Number.isFinite(q.correctIndex)) {
        map[q.id] = {
          correctIndex: q.correctIndex,
          explanation: q.explanation || '',
          shortcutTip: q.shortcutTip,
        };
      }
    }
    return Object.keys(map).length > 0 ? map : undefined;
  }, [route, runnerFallbackRaw]);

  const handleSubmitExam = useCallback(
    async (test: MockTest, mode: ExamMode, payload: ExamSubmissionPayload) => {
      setRunnerSubmitting(true);
      try {
        const result = await gradeExamOnServer({
          sessionId: activeSessionId,
          test,
          answers: payload.answers,
          durationSeconds: payload.durationSeconds,
          questionTimes: payload.questionTimes,
          confidenceTags: payload.confidenceTags,
          tabSwitches: payload.tabSwitches,
          fallbackQuestions: runnerFallbackRaw,
        });

        const upscExamNode = upscNodes.find((n) => n.id === test.examId);
        const examName =
          activeUpscBundle?.mockTest.id === test.id
            ? activeUpscBundle.examName
            : upscExamNode?.title || examsById.get(test.examId)?.name || 'UPSC Exam';

        // Auto-capture wrong answers & exam bookmarks into Mistake Notebook / Revision Vault
        recordResultToStudyVault({
          uid: user?.uid,
          test,
          examName,
          result,
          bookmarkedQuestionIds: payload.bookmarkedIds,
        });

        let savedAttemptId: string | undefined;
        if (user) {
          // Cap UI wait so slow/unreachable Firestore never blocks instant graded results
          const savePromise = saveTestAttemptAndScore({
            userId: user.uid,
            test,
            examName,
            mode,
            result,
            confidenceTags: payload.confidenceTags,
            perQuestionSeconds: payload.questionTimes,
            paperHallMode: payload.paperHallMode,
          });
          void savePromise.catch(() => {
            // Non-blocking: local result snapshot & study vault already captured
          });
          savedAttemptId = await Promise.race([
            savePromise.catch(() => undefined),
            new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), 3500)),
          ]);
          // Sync wrong, guess-tagged, time-trap & bookmarked questions to Firestore users/{uid}/errorNotebook
          void saveMistakesToErrorNotebook({
            uid: user.uid,
            examName,
            testTitle: test.title,
            solutions: result.solutions,
            examId: test.examId,
            testId: test.id,
            bookmarkedQuestionIds: payload.bookmarkedIds,
          }).catch(() => {
            // Local studyVault still preserves mistakes offline
          });

          // Daily 10-Min Speed Sprint streak + public_profiles rival sync
          if (test.id === DAILY_SPRINT_TEST_ID) {
            const todayKey = getTodayDateKey();
            setTodaySprintCompleted(true);
            try {
              window.localStorage.setItem(`sv_daily_sprint_${user.uid}`, todayKey);
            } catch {
              // Non-blocking
            }
            const prevDate = profile?.lastActiveDate || '';
            const prevStreak = Math.max(0, Math.floor(profile?.currentStreakDays ?? 0));
            const nextStreak = prevDate === todayKey ? Math.max(1, prevStreak) : prevStreak + 1;
            const nextLongest = Math.max(
              Math.floor(profile?.longestStreakDays ?? 0),
              nextStreak
            );
            void updateDoc(doc(db, 'users', user.uid), {
              currentStreakDays: nextStreak,
              longestStreakDays: nextLongest,
              lastActiveDate: todayKey,
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
            void syncSprintStreakToPublicProfile({
              uid: user.uid,
              usernameLower: profile?.usernameLower || profile?.username,
              newStreakDays: nextStreak,
              accuracyPct: result.accuracyPct,
            });
          } else if (profile?.usernameLower || profile?.username) {
            void syncSprintStreakToPublicProfile({
              uid: user.uid,
              usernameLower: profile.usernameLower || profile.username,
              newStreakDays: Math.max(1, Math.floor(profile.currentStreakDays ?? 1)),
              accuracyPct: result.accuracyPct,
            });
          }
        } else if (test.id === DAILY_SPRINT_TEST_ID) {
          setTodaySprintCompleted(true);
        }

        // Irreversible Final Submission Hard Lock:
        // 1. Clear all in-progress drafts for this test
        clearAllExamDraftsForTest(user?.uid, test.id);
        clearInProgressResume(user?.uid);

        // 2. Lock active runner session & clear test runner state so Back/Refresh can never re-enter
        const resolvedAttemptKey =
          savedAttemptId || `att_local_${Date.now().toString(36)}`;
        const currentSessionKey = route.view === 'runner' ? route.sessionKey : undefined;
        if (currentSessionKey) {
          markAttemptSessionLocked(currentSessionKey, resolvedAttemptKey);
        }
        const finalSnapshot = {
          test,
          result: { ...result, attemptId: resolvedAttemptKey },
          mode,
        };
        cacheSubmittedResultSnapshot(resolvedAttemptKey, {
          test: finalSnapshot.test,
          result: finalSnapshot.result,
        });
        setActiveSessionId('');
        setRunnerQuestions([]);
        setRunnerFallbackRaw([]);

        // 3. Replace browser history with /results/:attemptId so Browser Back never re-opens the test
        setLatestResult(finalSnapshot);
        setRoute({ view: 'analysis', testId: test.id, attemptId: resolvedAttemptKey });
        if (typeof window !== 'undefined') {
          window.history.replaceState(
            {},
            '',
            `/results/${encodeURIComponent(resolvedAttemptKey)}`
          );
        }
        scrollMainToTop(true);
      } catch (err) {
        showNotice(
          err instanceof Error ? err.message : 'Failed to grade test submission.',
          'error'
        );
      } finally {
        setRunnerSubmitting(false);
      }
    },
    [
      activeSessionId,
      runnerFallbackRaw,
      upscNodes,
      activeUpscBundle,
      examsById,
      user,
      profile,
      userAttempts,
      route,
      showNotice,
      scrollMainToTop,
    ]
  );

  // Daily 10-Min Speed Sprint (10 rapid-fire Current Affairs / Quant / Reasoning Qs in ExamRunner)
  const handleLaunchDailySprint = useCallback(() => {
    if (!user) {
      setAuthPromptReason('Sign in first to start the Daily Speed Sprint.');
      openAuthModal('login');
      return;
    }
    if (siteSettings.dailySprintEnabled === false) {
      showNotice('Daily 10-Min Speed Sprint is currently turned off by Admin.');
      return;
    }
    const selectedId = siteSettings.dailyQuizTestId?.trim();
    if (selectedId) {
      const treeTest = upscNodes.find(
        (n) => n.id === selectedId && n.nodeType === 'test' && n.isPublished !== false
      );
      if (treeTest) {
        handleStartUpscTest(treeTest);
        return;
      }
      const legacyMatch = tests.find((t) => t.id === selectedId && t.isPublished);
      if (legacyMatch) {
        handleRequestStartTest(legacyMatch);
        return;
      }
    }

    if (dailySprintPendingRef.current || Date.now() - testLaunchGuardRef.current < 650) return;
    dailySprintPendingRef.current = true;
    void import('./data/dailySprintBank')
      .then(({ buildTodayDailySprintBundle }) => {
        const sprintBundle = buildTodayDailySprintBundle();
        setActiveUpscBundle(sprintBundle);
        void handleBeginTest(sprintBundle.mockTest, 'timed', true, 'cbt', 'en');
      })
      .finally(() => {
        dailySprintPendingRef.current = false;
      });
  }, [
    user,
    openAuthModal,
    siteSettings.dailySprintEnabled,
    siteSettings.dailyQuizTestId,
    upscNodes,
    tests,
    handleStartUpscTest,
    handleRequestStartTest,
    handleBeginTest,
    showNotice,
  ]);

  // 1-Click Re-Attempt My Mistakes from Auto Error Notebook
  const handleReattemptErrorNotebook = useCallback((questions: TestQuestion[]) => {
    if (questions.length === 0) return;
    setRoute({
      view: 'blitz',
      testId: 'error_notebook_reattempt',
      customTitle: 'Error Notebook Re-Attempt Drill',
      customQuestions: questions,
    });
  }, []);

  // Active exam/test lookups for current route (supports upscTree Level-4 tests seamlessly)
  const currentExam = route.view === 'exam' ? examsById.get(route.examId) ?? null : null;
  const runnerTest =
    route.view === 'runner'
      ? testsById.get(route.testId) ??
        (activeUpscBundle?.mockTest.id === route.testId ? activeUpscBundle.mockTest : null)
      : null;
  const blitzTest = route.view === 'blitz' ? testsById.get(route.testId) ?? null : null;

  const resumeTarget = useMemo(() => {
    if (resumeDismissed) return null;
    const localSnap = loadResumeSnapshot(user?.uid);
    return resolveResumeTarget({
      uid: user?.uid,
      remote: profile?.lastSessionState,
      local: localSnap,
      exams,
      tests,
    });
  }, [resumeDismissed, user?.uid, profile?.lastSessionState, exams, tests]);

  const walletBalanceInr = useMemo(() => {
    const earned = Math.max(0, Math.floor(profile?.walletEarnedInr ?? 0));
    const spent = Math.max(0, Math.floor(profile?.walletSpentInr ?? 0));
    return Math.max(0, earned - spent);
  }, [profile?.walletEarnedInr, profile?.walletSpentInr]);

  const handleBannerCtaAction = useCallback(
    (action: BannerCtaAction, couponCode?: string) => {
      if (action === 'passes') {
        if (user) {
          openCheckoutForPlan();
        } else {
          navigate({ view: 'passes' });
        }
        if (couponCode) {
          showNotice(`Use coupon code ${couponCode} at checkout for your discount!`);
        }
      } else if (action === 'refer') {
        navigate({ view: 'refer' });
      } else if (action === 'planner') {
        navigate({ view: 'home' });
      } else if (action === 'exams' || action === 'leaderboard') {
        navigate({ view: 'home' });
      }
    },
    [user, openCheckoutForPlan, navigate, showNotice]
  );

  const visibleNotifications = useMemo(() => {
    const publicFiltered = publicNotifications.filter((notif) =>
      canViewNotificationForPaidExams(notif, profile, userPasses, isAdmin)
    );
    const personal = buildPersonalizedRenewalNotifications({
      userId: user?.uid,
      profile,
      userPasses,
    });
    if (personal.length === 0) return publicFiltered;
    return [...personal, ...publicFiltered];
  }, [publicNotifications, user?.uid, profile, userPasses, isAdmin]);

  const unreadNotificationsCount = useMemo(
    () =>
      visibleNotifications.filter((n) => {
        const createdMs =
          n.createdAt && typeof n.createdAt.toMillis === 'function'
            ? n.createdAt.toMillis()
            : 0;
        return createdMs > notifLastReadMs;
      }).length,
    [visibleNotifications, notifLastReadMs]
  );

  const isMaintenanceBlocked = siteSettings.maintenanceMode && !isAdmin;

  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    const onRequireAuth = () => {
      showNotice('Sign in to complete checkout on Score Vault.', 'error');
      openAuthModal('login');
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    window.addEventListener('scorevault:require-auth', onRequireAuth);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
      window.removeEventListener('scorevault:require-auth', onRequireAuth);
    };
  }, [openAuthModal, showNotice]);

  const upscNodesById = useMemo(() => new Map(upscNodes.map((n) => [n.id, n])), [upscNodes]);

  // Resolve direct Google/bookmark deep links (e.g. /exams/sbi-clerk/pyq, /exams/upsc-cse, /mock-test/<slug>)
  useEffect(() => {
    const pendingPath = pendingDeepLinkPathRef.current;
    if (!pendingPath || route.view !== 'home') return;
    const lower = pendingPath.replace(/\/+$/, '').toLowerCase();
    if (lower === '/explore' || lower === '/exams') {
      const immediate = resolveDeepLinkFromPath(pendingPath, upscNodes);
      if (immediate) {
        pendingDeepLinkPathRef.current = null;
        setExplorerView(immediate.explorerView);
        setExplorerPathIds(immediate.pathIds);
        setExplorerCategoryId(immediate.categoryId);
        setHighlightedTestId(immediate.highlightedTestId);
      }
      return;
    }
    if (!upscLoaded) return;
    const resolved = resolveDeepLinkFromPath(pendingPath, upscNodes);
    pendingDeepLinkPathRef.current = null;
    if (resolved) {
      setExplorerView(resolved.explorerView);
      setExplorerPathIds(resolved.pathIds);
      setExplorerCategoryId(resolved.categoryId);
      setHighlightedTestId(resolved.highlightedTestId);
      setExplorerMode('test_series');
      setRecallExamId(undefined);
    } else {
      setExplorerView('exams');
      setExplorerPathIds([]);
      setExplorerCategoryId(null);
      setHighlightedTestId(null);
    }
  }, [upscLoaded, upscNodes, route.view]);

  // Keep browser URL & history synced with dedicated pages for Explore Exams (/explore), Test Series (/exams), Active Recall (/active-recall), and deep links
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
    if (route.view !== 'home') {
      prevExplorerPathRef.current = currentPath;
      explorerNavFromPopStateRef.current = false;
      return;
    }
    if (pendingDeepLinkPathRef.current) return;
    const targetPath = buildExplorerSeoPath(
      explorerView,
      explorerPathIds,
      explorerCategoryId,
      upscNodesById,
      highlightedTestId
    );
    if (currentPath !== targetPath) {
      if (explorerNavFromPopStateRef.current || prevExplorerPathRef.current === null) {
        window.history.replaceState({}, '', targetPath);
      } else {
        window.history.pushState({}, '', targetPath);
      }
    }
    explorerNavFromPopStateRef.current = false;
    prevExplorerPathRef.current = targetPath;
  }, [route.view, explorerView, explorerPathIds, explorerCategoryId, highlightedTestId, upscNodesById]);

  const seoMeta = useMemo(
    () =>
      buildSeoMetaForState({
        route,
        explorerView,
        explorerPathIds,
        explorerCategoryId,
        highlightedTestId,
        nodesById: upscNodesById,
        examsById,
        pricingPlans: effectivePricingPlans,
        siteSettings,
        origin:
          typeof window !== 'undefined' && window.location.origin
            ? window.location.origin
            : 'https://scorevault.web.app',
      }),
    [
      route,
      explorerView,
      explorerPathIds,
      explorerCategoryId,
      highlightedTestId,
      upscNodesById,
      examsById,
      effectivePricingPlans,
      siteSettings,
    ]
  );

  return (
    <ErrorBoundary>
      <SEOHead {...seoMeta} />
      <ContentProtection />
      <div className="relative h-[100dvh] w-full overflow-hidden bg-transparent text-[var(--sv-ink)] flex flex-col transition-colors">
        <AmbientBackdrop
          effectiveTheme={effectiveTheme}
          isLandingPortal={isLandingPortal}
          examActive={route.view === 'runner' || route.view === 'blitz'}
          lightSweepKey={lightSweepKey}
        />
        <RouteProgressBar routeKey={`${route.view}:${serializeRoute(route)}`} />
        {gmpQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {/* Hide global Navbar during live exam runner for distraction-free focus */}
        {route.view !== 'runner' && route.view !== 'blitz' && (
          <Navbar
            siteSettings={siteSettings}
            route={route}
            canGoBack={canGoBack && !(route.view === 'admin' && isAdmin)}
            onBack={handleGoBack}
            onNavigate={navigate}
            onNavigatePath={navigateByPath}
            user={user}
            profile={profile}
            userPasses={userPasses}
            notifications={visibleNotifications}
            isAdmin={isAdmin}
            adminAccess={isAdmin ? adminAccess : undefined}
            authLoading={authLoading}
            cachedAuthHint={cachedAuthHint}
            walletBalanceInr={walletBalanceInr}
            mobileMenuOpen={mobileSidebarOpen}
            showMenuButton={!(route.view === 'admin' && isAdmin) && !isMaintenanceBlocked}
            onOpenMobileMenu={() => setMobileSidebarOpen((open) => !open)}
            onSignIn={() => void handleSignIn()}
            onSignOut={() => void handleSignOut()}
            canInstallApp={pwaInstall.canInstall}
            onInstallApp={() => {
              void pwaInstall.promptInstall().then((outcome) => {
                if (outcome === 'accepted') {
                  showNotice('Score Vault installed to your home screen!');
                }
              });
            }}
            effectiveTheme={effectiveTheme}
            onToggleTheme={handleToggleTheme}
            patronPerks={patronPerks}
            onOpenFuelVault={() => setFuelVaultModalOpen(true)}
          />
        )}

        {/* Top Announcement Bar & Urgent Alert Strip (controlled by Admin Notifications Hub) */}
        {siteSettings.notificationsEnabled !== false &&
          broadcastBanners.length > 0 &&
          route.view !== 'runner' &&
          route.view !== 'blitz' &&
          route.view !== 'admin' &&
          !isMaintenanceBlocked && (
            <Suspense fallback={null}>
              <BroadcastBannerRenderer
                banners={broadcastBanners}
                isSignedIn={Boolean(user)}
                hasPass={hasEffectivePass}
                attemptCount={userAttempts.length}
                variant="bars"
                onAction={handleBannerCtaAction}
                onNavigatePath={navigateByPath}
                onNotify={(msg) => showNotice(msg)}
              />
            </Suspense>
          )}

        {/* Admin-only subtle reminder when Maintenance Mode is enabled */}
        {siteSettings.maintenanceMode && isAdmin && route.view !== 'runner' && (
          <div className="bg-amber-50 dark:bg-amber-500/15 border-b border-amber-200 dark:border-amber-500/30 px-4 py-2 text-xs text-amber-900 dark:text-amber-200 text-center">
            Maintenance Mode is currently ON for learners. You are viewing the site as{' '}
            {adminAccess.roleTitle || 'Administrator'}.
          </div>
        )}

        {/* Split Shell: Completely Independent Scroll Containers for Left Sidebar & Main Content */}
        <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
          {route.view !== 'runner' &&
            route.view !== 'blitz' &&
            !isMaintenanceBlocked && (
            <EdTechSidebar
              siteSettings={siteSettings}
              route={route}
              user={user}
              profile={profile}
              userPasses={userPasses}
              activeUserPasses={unionActivePasses}
              exams={exams}
              unreadNotificationsCount={unreadNotificationsCount}
              totalNotificationsCount={visibleNotifications.length}
              isAdmin={isAdmin}
              walletBalanceInr={walletBalanceInr}
              collapsed={sidebarCollapsed}
              mobileOpen={mobileSidebarOpen}
              hideDesktopSidebar={route.view === 'admin' && isAdmin}
              userTier={userTierScope.tier}
              hasDailyQuiz={false}
              effectiveTheme={effectiveTheme}
              canInstallApp={pwaInstall.canInstall}
              onToggleTheme={handleToggleTheme}
              onInstallApp={() => {
                void pwaInstall.promptInstall().then((outcome) => {
                  if (outcome === 'accepted') {
                    showNotice('Score Vault installed to your home screen!');
                  }
                });
              }}
              onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
              onOpenMobile={() => setMobileSidebarOpen(true)}
              onCloseMobile={() => setMobileSidebarOpen(false)}
              onNavigate={navigate}
              onLaunchDailyQuiz={handleStartFreeSample}
              onOpenPermissions={() => setPermissionsModalOpen(true)}
              onOpenFuelVault={() => setFuelVaultModalOpen(true)}
              onOpenFaqDrawer={() => setFaqDrawerOpen(true)}
              onOpenFeedback={() => navigate({ view: 'feedback' })}
            />
          )}

          <main
            id="sv-main-scroll"
            ref={mainScrollRef}
            className={`flex-1 min-w-0 h-full min-h-0 flex flex-col ${
              route.view === 'admin' && isAdmin
                ? 'overflow-hidden'
                : 'sv-scroll-pane overflow-y-auto overscroll-contain'
            } ${
              route.view !== 'runner' &&
              route.view !== 'blitz' &&
              !(route.view === 'admin' && isAdmin) &&
              !isMaintenanceBlocked
                ? 'pb-4'
                : ''
            }`}
          >
            {showTopQuickSearch && !isMaintenanceBlocked && (
              <Suspense fallback={null}>
                <QuickSubExamSearch
                  upscNodes={upscNodes}
                  onSelectSubExam={handleSelectSubExam}
                  focusSignal={searchFocusSignal}
                />
              </Suspense>
            )}
            <div className={route.view === 'admin' && isAdmin ? 'flex-1 min-h-0 h-full overflow-hidden flex flex-col' : 'flex-1'}>
          {isMaintenanceBlocked ? (
            <div className="max-w-xl mx-auto px-4 py-20">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-4">
                <AlertTriangle className="w-10 h-10 text-[#D97706] dark:text-[#FACC15] mx-auto" />
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Scheduled Maintenance</h1>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {siteSettings.siteTitle} is currently updating mock test papers and scoring
                  benchmarks. Please check back in a few minutes.
                </p>
              </div>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="max-w-3xl mx-auto px-4 py-20 flex items-center justify-center">
                  <BreathingVaultLoader label="Loading Score Vault..." />
                </div>
              }
            >
              {route.view === 'home' && (
                <HomePage
                  siteSettings={siteSettings}
                  upscNodes={upscNodes}
                  hubButtons={hubButtons}
                  activeRecallNodes={activeRecallNodes}
                  legacyTests={tests}
                  legacyExams={exams}
                  activeRecallGames={activeRecallGames}
                  allowedExamKeys={allowedExamKeys}
                  userAttempts={userAttempts}
                  userPasses={userPasses}
                  activeUserPasses={unionActivePasses}
                  unlockedItemIds={unlockedItemIdSet}
                  justUnlockedAt={justUnlockedAt}
                  resumeTarget={resumeTarget}
                  loading={!upscLoaded}
                  user={user}
                  profile={profile}
                  isAdmin={isAdmin}
                  hasEffectivePass={hasEffectivePass}
                  userTier={userTierScope.tier}
                  banners={broadcastBanners}
                  onBannerAction={handleBannerCtaAction}
                  isAllAccess={userTierScope.unlockedScopes.isAllAccess}
                  seeding={seeding}
                  todaySprintCompleted={todaySprintCompleted}
                  explorerView={explorerView}
                  explorerPathIds={explorerPathIds}
                  explorerCategoryId={explorerCategoryId}
                  highlightedTestId={highlightedTestId}
                  activeHubButtonId={activeHubButtonId}
                  recallPathIds={recallPathIds}
                  exploreMode={explorerMode}
                  recallExamId={recallExamId}
                  recallGameId={recallGameId}
                  explorerStepBackRef={explorerStepBackRef}
                  onExplorerChange={(nextView, nextPathIds) => {
                    pendingDeepLinkPathRef.current = null;
                    setExplorerView(nextView);
                    setExplorerPathIds(nextPathIds);
                    setExplorerCategoryId(null);
                    setHighlightedTestId(null);
                    if (nextView !== 'active_recall') {
                      setRecallExamId(undefined);
                      setRecallGameId(null);
                    }
                  }}
                  onExplorerCategorySelect={(nextCatId) => {
                    pendingDeepLinkPathRef.current = null;
                    setExplorerCategoryId(nextCatId);
                    setHighlightedTestId(null);
                  }}
                  onHubButtonSelect={(btn) => setActiveHubButtonId(btn?.id ?? null)}
                  onRecallPathChange={setRecallPathIds}
                  onExploreModeChange={(nextMode) => {
                    setExplorerMode(nextMode);
                    if (nextMode !== 'active_recall') {
                      setRecallExamId(undefined);
                      setRecallGameId(null);
                    }
                  }}
                  onRecallGameChange={setRecallGameId}
                  onNavigateRoute={navigate}
                  onStartUpscTest={handleStartUpscTest}
                  onStartDailySprint={handleLaunchDailySprint}
                  onEditHomeSettings={
                    canEditAppearance ? () => openAdminAtTab('appearance') : undefined
                  }
                  onEditHubButtons={
                    canSeeDraftCurriculum ? () => openAdminAtTab('hub_buttons') : undefined
                  }
                  onResumeDraft={(test, mode) => void handleBeginTest(test, mode)}
                  onDismissResumeTarget={() => {
                    clearInProgressResume(user?.uid);
                    setResumeDismissed(true);
                  }}
                  onSignIn={() => void handleSignIn()}
                  onNavigatePasses={(category) => {
                    if (!user) {
                      setAuthPromptReason('Sign in to continue');
                      openAuthModal('login');
                      return;
                    }
                    if (category) {
                      openCheckoutForPlan(undefined, undefined, category);
                    } else {
                      navigate({ view: 'passes' });
                    }
                  }}
                  onSelectCoursePlan={openCheckoutForPlanId}
                  onUnlockTest={openUnlockModalForTest}
                  onSeedUpscTree={() => void handleSeedUpscTree()}
                  onStartFreeSample={handleStartFreeSample}
                  onNotify={showNotice}
                />
              )}

              {route.view === 'progress' && (
                <ProgressPage
                  user={user}
                  attempts={userAttempts}
                  siteSettings={siteSettings}
                  onNavigate={navigate}
                  onSignIn={() => void handleSignIn()}
                />
              )}

              {route.view === 'exam' &&
                (!user ? (
                  <div className="max-w-lg mx-auto px-4 py-16">
                    <div className="sv-card-indigo p-8 text-center space-y-4">
                      <h1 className="font-display text-xl font-extrabold text-[var(--sv-ink)]">
                        Sign in to view this exam
                      </h1>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        Use <strong>Sign In</strong> at the top-right corner to explore full mock tests and study material.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => navigate({ view: 'home' })}
                          className="h-10 px-5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-xs font-bold text-[var(--sv-ink)] cursor-pointer"
                        >
                          View Available Exams
                        </button>
                      </div>
                    </div>
                  </div>
                ) : currentExam ? (
                  <ExamDashboard
                    exam={currentExam}
                    allExams={exams}
                    subjects={subjects}
                    tests={tests}
                    siteSettings={siteSettings}
                    userAttempts={userAttempts}
                    userPasses={userPasses}
                    activeUserPasses={unionActivePasses}
                    unlockedItemIds={unlockedItemIdSet}
                    justUnlockedAt={justUnlockedAt}
                    attemptCountsByTest={attemptCountsByTest}
                    user={user}
                    profile={profile}
                    isAdmin={isAdmin}
                    initialTab={route.initialTab}
                    onBack={() => navigate({ view: 'home' })}
                    onOpenExam={(examId) => navigate({ view: 'exam', examId })}
                    onStartTest={handleRequestStartTest}
                    onStartBlitz={(t) => void handleStartBlitz(t)}
                    onUnlockPass={(title, cat) => openCheckoutForPlan(undefined, title, cat)}
                    onUnlockTest={openUnlockModalForTest}
                    onSignIn={() => void handleSignIn()}
                    onOpenLegal={(section) => navigate({ view: 'legal', section })}
                  />
                ) : (
                  <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
                    <h1 className="text-2xl font-bold text-slate-900">Exam not found</h1>
                    <p className="text-sm text-slate-600">
                      This exam track may have been archived or is still loading.
                    </p>
                  </div>
                ))}

              {route.view === 'faq' && (
                <div className="max-w-md mx-auto px-4 py-12 text-center space-y-3">
                  <h1 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
                    FAQs
                  </h1>
                  <div className="flex items-center justify-center gap-2">
                    {siteSettings.faqDrawerEnabled !== false && (
                      <button
                        type="button"
                        onClick={() => setFaqDrawerOpen(true)}
                        className="h-9 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer"
                      >
                        Open FAQs
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate({ view: 'home' })}
                      className="h-9 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Home
                    </button>
                  </div>
                </div>
              )}

              {route.view === 'revision' &&
                (siteSettings.mistakeVaultEnabled !== false ? (
                  <RevisionVaultPage
                    userId={user?.uid}
                    profile={profile}
                    isUnlimited={hasEffectivePass}
                    onSignIn={() => void handleSignIn()}
                    onUpgradePass={() => navigate({ view: 'passes' })}
                    onBrowseExams={() => navigate({ view: 'home' })}
                    onReattemptErrorNotebook={handleReattemptErrorNotebook}
                  />
                ) : (
                  <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                      Mistake Vault Temporarily Paused
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      This feature is currently turned off by the site administrator.
                    </p>
                  </div>
                ))}

              {route.view === 'runner' && runnerTest && (
                <ExamRunner
                  userId={user?.uid}
                  test={runnerTest}
                  examName={
                    activeUpscBundle?.mockTest.id === runnerTest.id
                      ? activeUpscBundle.examName
                      : upscNodes.find((n) => n.id === runnerTest.examId)?.title ||
                        examsById.get(runnerTest.examId)?.name ||
                        'UPSC Exam'
                  }
                  examCategory={
                    runnerTest.category || examsById.get(runnerTest.examId)?.category
                  }
                  mode={route.mode}
                  initialHallStyle={
                    runnerTest.testStage === 'mains_qcab' ? 'paper_mains' : 'cbt'
                  }
                  initialExamLanguage={route.examLanguage || 'en'}
                  userPrefs={userPrefs}
                  questions={runnerQuestions}
                  practiceAnswerKey={practiceAnswerKey}
                  practiceExplanations={practiceExplanations}
                  totalTestQuestions={runnerTest.questionCount}
                  isPreviewLocked={runnerPreviewLocked}
                  loading={runnerLoading}
                  submitting={runnerSubmitting}
                  onExit={() => returnToOriginTestList(runnerTest.examId)}
                  onUnlockPass={() =>
                    openCheckoutForPlan(undefined, runnerTest.title, 'upsc_psc')
                  }
                  onSubmit={(payload) => handleSubmitExam(runnerTest, route.mode, payload)}
                />
              )}

              {route.view === 'blitz' && (
                <GamifiedQuizRunner
                  title={route.customTitle || blitzTest?.title || 'Speed Blitz Sprint'}
                  subtitle={
                    route.testId === 'daily_prelims_sprint'
                      ? '5 UPSC Prelims Qs · 3-Minute Target · +50 XP Streak Saver'
                      : route.customQuestions
                      ? 'Targeted UPSC Revision Drill'
                      : blitzTest?.sectionLabel
                  }
                  questions={route.customQuestions || blitzQuestions}
                  test={blitzTest}
                  loading={!route.customQuestions && blitzLoading}
                  onExit={() =>
                    latestResult && route.customQuestions && route.testId === 'ai_weak_remedial'
                      ? setRoute({ view: 'analysis', testId: latestResult.test.id })
                      : route.testId === 'error_notebook_reattempt'
                      ? navigate({ view: 'revision' })
                      : blitzTest
                      ? navigate({ view: 'exam', examId: blitzTest.examId })
                      : navigate({ view: 'home' })
                  }
                  onCompleteSummary={(summary) => {
                    if (route.testId === 'daily_prelims_sprint') {
                      setTodaySprintCompleted(true);
                      try {
                        window.localStorage.setItem(
                          'sv_daily_sprint_date',
                          new Date().toISOString().slice(0, 10)
                        );
                      } catch {
                        // Ignore storage errors
                      }
                      showNotice(
                        `Daily 3-Minute Sprint Complete! ${summary.correctCount}/${summary.totalCount} correct · +50 XP earned & streak preserved!`
                      );
                    } else {
                      showNotice(
                        `Sprint complete! ${summary.correctCount}/${summary.totalCount} correct · +${summary.earnedXp} XP · ${summary.maxCombo}x combo!`
                      );
                    }
                  }}
                />
              )}

              {route.view === 'analysis' && latestResult && (
                <ResultAnalysisDashboard
                  user={user}
                  profile={profile}
                  displayName={profile?.displayName}
                  userId={user?.uid}
                  userAttempts={userAttempts}
                  nextRecommendedTest={getNextRecommendedTest(
                    latestResult.test,
                    tests,
                    userAttempts,
                    exams
                  )}
                  siteTitle={siteSettings.siteTitle || 'Score Vault'}
                  siteSettings={siteSettings}
                  domain={siteSettings.domain || 'scorevault.web.app'}
                  test={latestResult.test}
                  examName={
                    activeUpscBundle?.mockTest.id === latestResult.test.id
                      ? activeUpscBundle.examName
                      : upscNodes.find((n) => n.id === latestResult.test.examId)?.title ||
                        examsById.get(latestResult.test.examId)?.name ||
                        'UPSC Exam'
                  }
                  result={latestResult.result}
                  mode={
                    latestResult.mode ??
                    userAttempts.find((a) => a.id === latestResult.result.attemptId)?.mode
                  }
                  isGuest={!user}
                  canUseAi={hasEffectivePass}
                  onUpgradePass={() => navigate({ view: 'passes' })}
                  onRetake={() => {
                    clearAllExamDraftsForTest(user?.uid, latestResult.test.id);
                    setPreTestTarget(latestResult.test);
                  }}
                  onReattemptWrong={() => void handleReattemptWrong()}
                  onLaunchWeakAreaDrill={(drillTitle, questions) => {
                    setRoute({
                      view: 'blitz',
                      testId: 'ai_weak_remedial',
                      customTitle: drillTitle,
                      customQuestions: questions,
                    });
                  }}
                  onStartNextTest={(nextTest) => handleRequestStartTest(nextTest)}
                  onBackToExam={() => returnToOriginTestList(latestResult.test.examId)}
                  onOpenRevision={() => navigate({ view: 'revision' })}
                  onSignInToSave={() => void handleSignIn()}
                  onOpenLegal={(section) => navigate({ view: 'legal', section })}
                />
              )}

              {route.view === 'passes' &&
                (!user ? (
                  <div className="max-w-lg mx-auto px-4 py-16">
                    <div className="sv-card-indigo p-8 text-center space-y-4">
                      <h1 className="font-display text-xl font-extrabold text-[var(--sv-ink)]">
                        Sign in to access your workspace
                      </h1>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        View available exam tracks first, and use <strong>Sign In</strong> at the top-right corner to access your workspace.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => navigate({ view: 'home' })}
                          className="h-10 px-5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-xs font-bold text-[var(--sv-ink)] cursor-pointer"
                        >
                          View Available Exams
                        </button>
                      </div>
                    </div>
                  </div>
                ) : siteSettings.passesEnabled !== false ? (
                  <PassesPage
                    siteSettings={siteSettings}
                    plans={passPlans}
                    pricingPlans={effectivePricingPlans}
                    subscriptionPlans={subscriptionPlans}
                    userSubscriptions={userSubscriptions}
                    exams={exams}
                    upscNodes={upscNodes}
                    profile={profile}
                    userPasses={userPasses}
                    activeUserPasses={unionActivePasses}
                    walletBalanceInr={walletBalanceInr}
                    justUnlockedPlanId={justUnlockedPlanId}
                    subscriptionBusyPlanId={subscriptionBusyPlanId}
                    returnLabel={returnExplorerSnapshot?.label ?? null}
                    lockedTestTitle={returnExplorerSnapshot?.descriptor?.title ?? null}
                    highlightedDescriptor={returnExplorerSnapshot?.descriptor ?? null}
                    onReturnToTree={
                      returnExplorerSnapshot ? restoreReturnExplorerSnapshot : undefined
                    }
                    onSelectPlan={openCheckoutForPlanId}
                    onSelectSubscriptionPlan={(plan) => void handleStartSubscriptionCheckout(plan)}
                    onOpenManageSubscription={() => navigate({ view: 'profile' })}
                    onOpenRefer={() => navigate({ view: 'refer' })}
                    onOpenLegal={(section) => navigate({ view: 'legal', section })}
                    onStartFreeSample={handleStartFreeSample}
                    onRequireAuth={() => openAuthModal('login')}
                    onSuccessToast={(msg) => showNotice(msg)}
                  />
                ) : (
                  <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                      Courses &amp; Pricing Temporarily Paused
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      This section is currently turned off by the site administrator.
                    </p>
                  </div>
                ))}

              {route.view === 'purchased_courses' && (
                <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                    Explore Exams
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    All free and unlocked tests live directly inside the exam tree.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setExplorerView('hub');
                      setExplorerPathIds([]);
                      setActiveHubButtonId(null);
                      setExplorerCategoryId(null);
                      setHighlightedTestId(null);
                      navigate({ view: 'home' }, { preserveExplorer: true });
                    }}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-[#3B5BDB] hover:bg-[#2563EB] rounded-[10px] transition-colors cursor-pointer"
                  >
                    Explore Exams
                  </button>
                </div>
              )}

              {route.view === 'history' && (
                <AttemptHistoryPage
                  user={user}
                  attempts={userAttempts}
                  tests={tests}
                  upscNodes={upscNodes}
                  onSignIn={() => void handleSignIn()}
                  onStartTest={handleRequestStartTest}
                  onStartUpscTest={handleStartUpscTest}
                  onBrowseExams={() => navigate({ view: 'home' })}
                />
              )}

              {route.view === 'planner' && (
                <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                  <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                    Calendar Unavailable
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    The calendar feature has been removed from this site.
                  </p>
                </div>
              )}

              {route.view === 'focus' &&
                (siteSettings.focusVaultEnabled !== false ? (
                  <FocusStudyVaultPage
                    user={user}
                    profile={profile}
                    patronPerks={patronPerks}
                    friendsEnabled={siteSettings.friendsEnabled !== false}
                    donationsEnabled={siteSettings.donationsEnabled !== false}
                    initialRoomCode={route.roomCode}
                    upscNodes={upscNodes}
                    onBack={() => navigate({ view: 'home' })}
                    onOpenAuth={() => openAuthModal('login')}
                    onOpenRivals={() => navigate({ view: 'rivals' })}
                    onOpenFuelVault={() => setFuelVaultModalOpen(true)}
                    onStartQuickRecall={(subject, questions) => {
                      setRoute({
                        view: 'blitz',
                        testId: `focus_recall_${subject.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
                        customTitle: `${subject} · 5-Question Quick Recall`,
                        customQuestions: questions,
                      });
                    }}
                  />
                ) : (
                  <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                      Focus Study Vault Temporarily Paused
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      This feature is currently turned off by the site administrator.
                    </p>
                  </div>
                ))}

              {route.view === 'rivals' &&
                (siteSettings.friendsEnabled !== false ? (
                  <RivalsFriendsPage
                    user={user}
                    profile={profile}
                    patronPerks={patronPerks}
                    attempts={userAttempts}
                    incomingRequests={incomingFriendRequests}
                    outgoingRequests={outgoingFriendRequests}
                    friendships={friendships}
                    initialQuery={route.query}
                    onBack={() => navigate({ view: 'home' })}
                    onOpenAuth={() => openAuthModal('login')}
                    onOpenFocusVault={() => navigate({ view: 'focus' })}
                    onOpenRequestsTab={() => navigate({ view: 'notifications' })}
                  />
                ) : (
                  <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                      Find Friends Temporarily Paused
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      This social feature is currently turned off by the site administrator.
                    </p>
                  </div>
                ))}

              {route.view === 'notifications' &&
                (!user ? (
                  <div className="max-w-lg mx-auto px-4 py-16">
                    <div className="sv-card-indigo p-8 text-center space-y-4">
                      <h1 className="font-display text-xl font-extrabold text-[var(--sv-ink)]">
                        Sign in to view notifications
                      </h1>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        Account alerts and updates are shown after using <strong>Sign In</strong> at the top-right corner.
                      </p>
                    </div>
                  </div>
                ) : siteSettings.notificationsEnabled !== false ? (
                  <NotificationsPage
                    userId={user?.uid}
                    userEmail={user?.email}
                    friendsEnabled={siteSettings.friendsEnabled !== false}
                    notifications={visibleNotifications}
                    onNavigatePath={navigateByPath}
                    onNotificationsRead={setNotifLastReadMs}
                  />
                ) : (
                  <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                      Notifications Temporarily Paused
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      This feature is currently turned off by the site administrator.
                    </p>
                  </div>
                ))}

              {route.view === 'refer' &&
                (!user ? (
                  <div className="max-w-lg mx-auto px-4 py-16">
                    <div className="sv-card-indigo p-8 text-center space-y-4">
                      <h1 className="font-display text-xl font-extrabold text-[var(--sv-ink)]">
                        Sign in to continue
                      </h1>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        Referral rewards and account benefits are visible after using <strong>Sign In</strong> at the top-right corner.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => navigate({ view: 'home' })}
                          className="h-10 px-5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-xs font-bold text-[var(--sv-ink)] cursor-pointer"
                        >
                          View Available Exams
                        </button>
                      </div>
                    </div>
                  </div>
                ) : siteSettings.referralEnabled !== false ? (
                  <ReferAndEarnPage
                    user={user}
                    profile={profile}
                    siteSettings={siteSettings}
                    referralSummary={referralSummary}
                    walletBalanceInr={walletBalanceInr}
                    initialPendingCode={pendingReferralCode}
                    onSignIn={() => void handleSignIn()}
                    onOpenPasses={() => navigate({ view: 'passes' })}
                    onNotify={showNotice}
                    onClearPendingCode={() => {
                      setPendingReferralCode('');
                      try {
                        sessionStorage.removeItem('scorevault_pending_ref');
                      } catch {
                        // Ignore
                      }
                    }}
                  />
                ) : (
                  <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                      Refer &amp; Earn Temporarily Paused
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      This rewards program is currently turned off by the site administrator.
                    </p>
                  </div>
                ))}

              {route.view === 'profile' && (
                <ProfilePage
                  user={user}
                  profile={profile}
                  siteSettings={siteSettings}
                  userAttempts={userAttempts}
                  exams={exams}
                  tests={tests}
                  upscNodes={upscNodes}
                  userSubscriptions={userSubscriptions}
                  userPayments={userPayments}
                  sheetEntitlements={sheetEntitlements}
                  onRefreshEntitlements={refreshSheetEntitlements}
                  walletBalanceInr={walletBalanceInr}
                  initialSection="overview"
                  patronPerks={patronPerks}
                  isAdmin={isAdmin}
                  adminAccess={adminAccess}
                  onNavigate={navigate}
                  onExploreExams={() => {
                    navigate({ view: 'home' });
                    setExplorerView('exams');
                  }}
                  onOpenPermissions={() => setPermissionsModalOpen(true)}
                  onSignIn={() => void handleSignIn()}
                  onSignOut={() => void handleSignOut()}
                  onNotify={showNotice}
                />
              )}

              {route.view === 'settings' && (
                <Suspense
                  fallback={
                    <div className="max-w-3xl mx-auto px-4 py-16 text-center text-sm font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#3B5BDB] dark:text-[#60A5FA]" />
                      Loading Settings...
                    </div>
                  }
                >
                  <SettingsPage
                    userTier={userTierScope.tier}
                    unlockedScopes={userTierScope.unlockedScopes}
                    user={user}
                    profile={profile}
                    activeUserPasses={unionActivePasses}
                    incomingRequestsCount={incomingFriendRequests.length}
                    incomingRequests={incomingFriendRequests}
                    prefs={userPrefs}
                    onUpdatePrefs={handleUpdateUserPrefs}
                    onNavigate={navigate}
                    onSignIn={() => void handleSignIn()}
                    onOpenPermissions={() => setPermissionsModalOpen(true)}
                    onNotify={showNotice}
                  />
                </Suspense>
              )}

              {route.view === 'feedback' &&
                (!user ? (
                  <div className="max-w-lg mx-auto px-4 py-16">
                    <div className="sv-card-indigo p-8 text-center space-y-4">
                      <h1 className="font-display text-xl font-extrabold text-[var(--sv-ink)]">
                        Sign in to continue
                      </h1>
                      <p className="text-sm text-slate-600 dark:text-slate-300">
                        Feedback is available after using <strong>Sign In</strong> at the top-right corner.
                      </p>
                    </div>
                  </div>
                ) : (
                  <FeedbackPage
                    enabled={siteSettings.showSidebarFeedbackButton !== false}
                    user={user}
                    profile={profile}
                    userTier={userTierScope.tier}
                    hasCoursePurchase={hasEffectivePass}
                    unlockedScopes={[
                      ...userTierScope.unlockedScopes.activePasses.map((p) => p.planTitle),
                      ...userTierScope.unlockedScopes.unlockedExamEntries.map((e) => e.label),
                    ]}
                    siteTitle={siteSettings.siteTitle || 'Score Vault'}
                    onSignIn={() => void handleSignIn()}
                    onNavigate={navigate}
                    onExploreExams={() => {
                      pendingDeepLinkPathRef.current = null;
                      setExplorerView('hub');
                      setExplorerPathIds([]);
                      setActiveHubButtonId(null);
                      setExplorerCategoryId(null);
                      setHighlightedTestId(null);
                      setExplorerMode('test_series');
                      setRecallExamId(undefined);
                      setRecallGameId(null);
                      navigate({ view: 'home' }, { preserveExplorer: true });
                    }}
                    onNotify={(msg, tone) => showNotice(msg, tone)}
                  />
                ))}

              {route.view === 'legal' && (
                <LegalCompliancePage
                  siteSettings={siteSettings}
                  isSignedIn={Boolean(user)}
                  initialSection={route.section || 'terms'}
                  onBack={() => navigate({ view: 'home' })}
                />
              )}

              {route.view === 'admin' && isAdmin && (
                <AdminControlPanel
                  adminAccess={adminAccess}
                  initialTab={adminInitialTab}
                  siteSettings={siteSettings}
                  passPlans={passPlans}
                  pricingPlans={effectivePricingPlans}
                  coupons={coupons}
                  referrals={allReferrals}
                  banners={broadcastBanners}
                  comments={allComments}
                  hierarchyMembers={hierarchyMembers}
                  auditLogs={auditLogs}
                  exams={exams}
                  subjects={subjects}
                  tests={tests}
                  upscNodes={upscNodes}
                  hubButtons={hubButtons}
                  activeRecallNodes={activeRecallNodes}
                  activeRecallGames={activeRecallGames}
                  users={allUsers}
                  passes={allPasses}
                  attempts={allAttempts}
                  donations={allDonations}
                  payments={allPayments}
                  subscriptions={allSubscriptions}
                  seeding={seeding}
                  onExitAdmin={() => navigate({ view: 'home' })}
                  onSeedDemoData={() => void handleSeedDemoData()}
                  onSeedUpscTree={() => void handleSeedUpscTree()}
                  onResetToBankHierarchy={() => void handleResetToBankHierarchy()}
                  onExamsChanged={() => void refreshActiveExams()}
                />
              )}
            </Suspense>
          )}
        </div>

          {/* Clean, Semantic Crawlable Footer (Zero Phone Numbers) */}
          {route.view !== 'runner' &&
            route.view !== 'blitz' &&
            !(route.view === 'admin' && isAdmin) && (
            <footer className="hidden lg:block shrink-0 border-t border-[var(--sv-border)] bg-[var(--sv-surface)]/90 backdrop-blur-sm mt-12">
              {/* Laptop (lg..xl-1): Compact single-row footer */}
              <div className="xl:hidden sv-container py-4 flex items-center justify-between gap-4 text-xs">
                <p className="font-medium text-slate-600 dark:text-slate-300 truncate">
                  © {new Date().getFullYear()}{' '}
                  <span className="font-bold text-[var(--sv-ink)]">
                    {siteSettings.businessBrandName?.trim() || SCORE_VAULT_BUSINESS.brandName}
                  </span>
                </p>
                <nav aria-label="Laptop footer navigation" className="flex items-center gap-4 font-semibold shrink-0">
                  {(user
                    ? ([
                        { section: 'about', label: 'About' },
                        { section: 'contact', label: 'Contact' },
                        { section: 'terms', label: 'Terms' },
                        { section: 'privacy', label: 'Privacy' },
                        { section: 'refund', label: 'Refunds' },
                      ] as const)
                    : ([
                        { section: 'terms', label: 'Terms' },
                        { section: 'privacy', label: 'Privacy' },
                        { section: 'refund', label: 'Refunds' },
                      ] as const)
                  ).map((item) => (
                    <a
                      key={item.section}
                      href={`/legal/${item.section}`}
                      onClick={(e) => {
                        e.preventDefault();
                        navigate({ view: 'legal', section: item.section });
                      }}
                      className="text-slate-600 dark:text-slate-300 hover:text-[#3B5BDB] dark:hover:text-[#60A5FA] transition-colors whitespace-nowrap"
                    >
                      {item.label}
                    </a>
                  ))}
                </nav>
              </div>

              {/* Desktop (xl+): Structured multi-column footer */}
              <div className="hidden xl:grid sv-container py-8 grid-cols-[1.6fr_1fr_1fr] gap-8">
                <div className="space-y-2">
                  <p className="font-display text-sm font-bold text-[var(--sv-ink)]">
                    {siteSettings.businessBrandName?.trim() || SCORE_VAULT_BUSINESS.brandName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                    Timed mock tests, detailed analysis, and exam prep across Banking, SSC, Railways, and UPSC.
                  </p>
                  {user && siteSettings.showPublicContactInfo !== false && siteSettings.supportEmail?.trim() && (
                    <address className="not-italic text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      India · Support:{' '}
                      <a
                        href={`mailto:${siteSettings.supportEmail.trim()}`}
                        className="underline decoration-slate-300 dark:decoration-slate-700 hover:text-[#3B5BDB] dark:hover:text-[#60A5FA] transition-colors"
                      >
                        {siteSettings.supportEmail.trim()}
                      </a>
                    </address>
                  )}
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-1">
                    © {new Date().getFullYear()} {siteSettings.businessBrandName?.trim() || SCORE_VAULT_BUSINESS.brandName}
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--sv-ink)]">Prepare</p>
                  <nav aria-label="Study navigation" className="flex flex-col gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => navigate({ view: 'home' })}
                      className="text-left text-slate-600 dark:text-slate-300 hover:text-[#3B5BDB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
                    >
                      Exams
                    </button>
                    {siteSettings.passesEnabled !== false && (
                      <button
                        type="button"
                        onClick={() => navigate({ view: 'passes' })}
                        className="text-left text-slate-600 dark:text-slate-300 hover:text-[#3B5BDB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
                      >
                        Passes
                      </button>
                    )}
                    {user && siteSettings.referralEnabled !== false && (
                      <button
                        type="button"
                        onClick={() => navigate({ view: 'refer' })}
                        className="text-left text-slate-600 dark:text-slate-300 hover:text-[#3B5BDB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
                      >
                        Refer &amp; Earn
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate({ view: 'faq' })}
                      className="text-left text-slate-600 dark:text-slate-300 hover:text-[#3B5BDB] dark:hover:text-[#60A5FA] transition-colors cursor-pointer"
                    >
                      Help &amp; FAQs
                    </button>
                  </nav>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--sv-ink)]">Policies &amp; Info</p>
                  <nav aria-label="Desktop footer navigation" className="flex flex-col gap-1.5 text-xs">
                    {(user
                      ? ([
                          { section: 'about', label: 'About' },
                          { section: 'contact', label: 'Contact' },
                          { section: 'terms', label: 'Terms' },
                          { section: 'privacy', label: 'Privacy' },
                          { section: 'refund', label: 'Refunds' },
                        ] as const)
                      : ([
                          { section: 'terms', label: 'Terms' },
                          { section: 'privacy', label: 'Privacy' },
                          { section: 'refund', label: 'Refunds' },
                        ] as const)
                    ).map((item) => (
                      <a
                        key={item.section}
                        href={`/legal/${item.section}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate({ view: 'legal', section: item.section });
                        }}
                        className="text-slate-600 dark:text-slate-300 hover:text-[#3B5BDB] dark:hover:text-[#60A5FA] transition-colors w-fit"
                      >
                        {item.label}
                      </a>
                    ))}
                  </nav>
                </div>
              </div>
            </footer>
          )}
          </main>
        </div>

        {/* Rapid Quant & Reasoning Formula Reference Sheet — lazy mounted only when open */}
        {formulaSheetOpen && (
          <Suspense fallback={null}>
            <FormulaSheetModal
              isOpen={formulaSheetOpen}
              onClose={() => setFormulaSheetOpen(false)}
            />
          </Suspense>
        )}

        {/* Structured Device Permissions Center — lazy mounted only when open */}
        {permissionsModalOpen && (
          <Suspense fallback={null}>
            <PermissionsPreferencesModal
              open={permissionsModalOpen}
              voiceInputEnabled={siteSettings.voiceInputEnabled !== false}
              userId={user?.uid}
              userEmail={user?.email}
              profile={profile}
              onClose={() => setPermissionsModalOpen(false)}
            />
          </Suspense>
        )}

        {/* Pre-Test Mode & Paper Hall Selection Modal — lazy mounted only when target selected */}
        {preTestTarget && (() => {
          const matchingAttempts = userAttempts
            .filter((a) => a.testId === preTestTarget.id)
            .sort((a, b) => {
              const aMs =
                a.completedAt && typeof a.completedAt.toMillis === 'function'
                  ? a.completedAt.toMillis()
                  : 0;
              const bMs =
                b.completedAt && typeof b.completedAt.toMillis === 'function'
                  ? b.completedAt.toMillis()
                  : 0;
              return bMs - aMs;
            });
          const latestAttempt = matchingAttempts[0] || null;
          const maxAttemptsAllowed =
            typeof siteSettings.maxAttemptsPerTest === 'number' &&
            Number.isFinite(siteSettings.maxAttemptsPerTest)
              ? Math.max(1, Math.min(20, Math.floor(siteSettings.maxAttemptsPerTest)))
              : 3;
          return (
            <Suspense fallback={null}>
              <PreTestModal
                test={preTestTarget}
                examName={
                  activeUpscBundle?.mockTest.id === preTestTarget.id
                    ? activeUpscBundle.examName
                    : upscNodes.find((n) => n.id === preTestTarget.examId)?.title ||
                      examsById.get(preTestTarget.examId)?.name ||
                      'UPSC Exam'
                }
                examCategory={
                  preTestTarget.category || examsById.get(preTestTarget.examId)?.category
                }
                defaultHallStyle="cbt"
                previousAttemptsCount={matchingAttempts.length}
                maxAttemptsPerTest={maxAttemptsAllowed}
                latestAttemptScore={
                  latestAttempt
                    ? {
                        score: latestAttempt.score,
                        maxScore: latestAttempt.maxScore,
                        accuracyPct: latestAttempt.accuracyPct,
                      }
                    : null
                }
                onViewLatestResult={() => {
                  if (!latestAttempt) return;
                  const cached = loadSubmittedResultSnapshot(latestAttempt.id);
                  const snapshot = cached || {
                    test: preTestTarget,
                    result: buildSummaryResultFromAttempt(latestAttempt, preTestTarget),
                  };
                  setPreTestTarget(null);
                  setLatestResult(snapshot);
                  setRoute({
                    view: 'analysis',
                    testId: snapshot.test.id,
                    attemptId: latestAttempt.id,
                  });
                  if (typeof window !== 'undefined') {
                    window.history.pushState(
                      {},
                      '',
                      `/results/${encodeURIComponent(latestAttempt.id)}`
                    );
                  }
                  scrollMainToTop(true);
                }}
                onClose={() => setPreTestTarget(null)}
                onBegin={(t, mode, hallStyle, examLanguage) =>
                  void handleBeginTest(t, mode, false, hallStyle, examLanguage)
                }
              />
            </Suspense>
          );
        })()}

        {/* Unified Email & Password + Google Auth & Profile Modal — lazy mounted only when open */}
        {authModalOpen && (
          <Suspense fallback={null}>
            <AuthModal
              open={authModalOpen}
              initialMode={authModalMode}
              initialGlowGoogle={authGlowGoogle}
              siteTitle={siteSettings.siteTitle || 'Score Vault'}
              siteSettings={siteSettings}
              promptReason={authPromptReason}
              pendingProfileUser={user}
              pendingProfile={profile}
              onClose={() => {
                if (authModalMode === 'complete_profile') {
                  setProfilePromptDismissed(true);
                }
                pendingTestActionRef.current = null;
                setAuthPromptReason(null);
                setAuthGlowGoogle(false);
                setAuthModalOpen(false);
              }}
              onAuthComplete={(authedUser, updatedProfile, msg) => {
                const isSwitchingUid = Boolean(user && user.uid !== authedUser.uid);
                if (isSwitchingUid) {
                  setUserAttempts([]);
                  setUserPasses([]);
                  setDirectActivePasses([]);
                  setUserSubscriptions([]);
                  setUserPayments([]);
                  setUnlockedItems([]);
                  setPatronPerks(null);
                  setIncomingFriendRequests([]);
                  setOutgoingFriendRequests([]);
                  setFriendships([]);
                  setReferralSummary({ referredFriends: [], claimedByMe: null, totalEarnedInr: 0 });
                  setRoute((prev) => (prev.view === 'admin' ? { view: 'home' } : prev));
                }
                setUser(authedUser);
                setProfile(updatedProfile);
                setAuthModalOpen(false);
                setAuthPromptReason(null);
                setAuthGlowGoogle(false);
                setProfilePromptDismissed(false);
                if (msg) showNotice(msg);

                const pendingPlanId = pendingCheckoutPlanIdRef.current;
                pendingCheckoutPlanIdRef.current = null;
                if (pendingPlanId) {
                  window.setTimeout(() => {
                    setCheckoutPlanId(pendingPlanId);
                    setCheckoutRequiredCategory(null);
                    setLockedTestTitle(null);
                    setCheckoutOpen(true);
                  }, 120);
                  return;
                }

                const queued = pendingTestActionRef.current;
                pendingTestActionRef.current = null;
                if (queued) {
                  window.setTimeout(() => {
                    const hasProfileActive = hasActivePass(updatedProfile);
                    if (queued.type === 'legacy') {
                      const testExam = exams.find((e) => e.id === queued.test.examId);
                      const testCategory = resolveExamCategory(testExam, exams);
                      const descriptor: TestAccessDescriptor = {
                        id: queued.test.id,
                        examId: queued.test.examId,
                        category: normalizeCategoryTag(queued.test.category || testCategory),
                        isFree: false,
                        isFreeSample: false,
                        title: queued.test.title,
                        singlePriceINR: queued.test.singlePriceINR,
                      };
                      if (hasProfileActive || queued.test.isDailyDose) {
                        setPreTestTarget(queued.test);
                      } else {
                        setUnlockTarget(descriptor);
                      }
                    } else {
                      const nodeMap = new Map(upscNodes.map((n) => [n.id, n]));
                      const descriptor = buildUpscTestAccessDescriptor(queued.node, nodeMap, false);
                      const effectivePasses = buildUnionActivePasses(
                        directActivePasses,
                        userPasses,
                        updatedProfile
                      );
                      if (
                        descriptor.isFree ||
                        hasTestAccess(
                          effectivePasses,
                          descriptor,
                          Date.now(),
                          unlockedItemIdSet,
                          userSubscriptions,
                          knownTreeNodeIds
                        )
                      ) {
                        const bundle = adaptUpscTestNodeToMockTest(queued.node, upscNodes);
                        setActiveUpscBundle(bundle);
                        setPreTestTarget(bundle.mockTest);
                      } else {
                        openUnlockModalForTest(descriptor);
                      }
                    }
                  }, 120);
                }
              }}
            />
          </Suspense>
        )}

        {/* Live Location & Browser Permissions Prompt (asks separately with Yes / No after login) */}
        {Boolean(user) && (
          <Suspense fallback={null}>
            <LocationConsentModal
              uid={user!.uid}
              email={user!.email || ''}
              profile={profile}
              suppress={
                authModalOpen ||
                route.view === 'runner' ||
                route.view === 'blitz' ||
                isMaintenanceBlocked
              }
              voiceInputEnabled={siteSettings.voiceInputEnabled !== false}
            />
          </Suspense>
        )}

        {/* Unique 2-Step Course Activation & Purchase Gate — shown when an unpurchased student clicks a test */}
        {unlockTarget && (
          <Suspense fallback={null}>
            <UnlockExamModal
              open={Boolean(unlockTarget)}
              testDescriptor={unlockTarget}
              pricingPlans={effectivePricingPlans}
              subscriptionPlans={subscriptionPlans}
              exams={exams}
              upscNodes={upscNodes}
              singleUnlockBusy={singleUnlockBusy}
              subscriptionBusyPlanId={subscriptionBusyPlanId}
              manualQrModeEnabled={
                Boolean(siteSettings.manualQrModeEnabled) || siteSettings.razorpayEnabled === false
              }
              razorpayEnabled={siteSettings.razorpayEnabled !== false}
              onUnlockSingleTest={(desc) => void handleUnlockSingleTest(desc)}
              onSelectSubscriptionPlan={(plan) => void handleStartSubscriptionCheckout(plan)}
              onClose={() => setUnlockTarget(null)}
              onSelectPlan={openCheckoutForPlanId}
              onBrowseStore={() => navigate({ view: 'passes' })}
            />
          </Suspense>
        )}

        {/* Pass Checkout Modal: respects Admin's Razorpay & Manual QR switches seamlessly */}
        {checkoutOpen && (() => {
          const isRzpOn = siteSettings.razorpayEnabled !== false;
          const isQrOn = Boolean(siteSettings.manualQrModeEnabled) || !isRzpOn;
          const bothOn = isRzpOn && isQrOn;
          const useManualQr =
            !isRzpOn || (isQrOn && checkoutGatewayPref !== 'razorpay');

          return (
            <Suspense fallback={null}>
              {useManualQr ? (
                <ManualQrCheckoutModal
                  isOpen={checkoutOpen}
                  siteSettings={siteSettings}
                  plans={passPlans}
                  pricingPlans={effectivePricingPlans}
                  coupons={coupons}
                  walletBalanceInr={walletBalanceInr}
                  initialPlanId={checkoutPlanId}
                  profile={profile}
                  canSwitchToRazorpay={bothOn}
                  onSwitchToRazorpay={() => setCheckoutGatewayPref('razorpay')}
                  onClose={() => setCheckoutOpen(false)}
                onSignIn={() => {
                  setCheckoutOpen(false);
                  openAuthModal('login');
                }}
                onSuccess={(receipt) => {
                  setCheckoutOpen(false);
                  setJustUnlockedPlanId(receipt.planId);
                  setJustUnlockedAt(Date.now());
                  window.setTimeout(() => {
                    setJustUnlockedPlanId((cur) => (cur === receipt.planId ? null : cur));
                  }, 4800);
                  const purchasedPlan = effectivePricingPlans.find((p) => p.id === receipt.planId);
                  const canReturnSnapshot = Boolean(
                    returnExplorerSnapshot?.descriptor &&
                      purchasedPlan &&
                      doesPricingPlanCoverTest(
                        purchasedPlan,
                        returnExplorerSnapshot.descriptor,
                        knownTreeNodeIds
                      )
                  );
                  if (canReturnSnapshot) {
                    showNotice(
                      `${receipt.planName} activated! Returning you directly to ${returnExplorerSnapshot?.label || 'your exam'}.`
                    );
                    restoreReturnExplorerSnapshot();
                  } else {
                    navigateToPlanExamScreen(
                      purchasedPlan,
                      `${receipt.planName} activated! Opening your exam screen.`
                    );
                  }
                }}
                onApproved={(planId, planTitle) => {
                  setCheckoutOpen(false);
                  setJustUnlockedPlanId(planId);
                  setJustUnlockedAt(Date.now());
                  window.setTimeout(() => {
                    setJustUnlockedPlanId((cur) => (cur === planId ? null : cur));
                  }, 4800);
                  const approvedPlan = effectivePricingPlans.find((p) => p.id === planId);
                  const canReturnSnapshot = Boolean(
                    returnExplorerSnapshot?.descriptor &&
                      approvedPlan &&
                      doesPricingPlanCoverTest(
                        approvedPlan,
                        returnExplorerSnapshot.descriptor,
                        knownTreeNodeIds
                      )
                  );
                  if (canReturnSnapshot) {
                    showNotice(
                      `${planTitle} approved & activated! Returning you directly to ${returnExplorerSnapshot?.label || 'your exam'}.`
                    );
                    restoreReturnExplorerSnapshot();
                  } else {
                    navigateToPlanExamScreen(
                      approvedPlan,
                      `${planTitle} approved & activated! Opening your exam screen.`
                    );
                  }
                }}
                onNotify={(msg, tone) => showNotice(msg, tone)}
              />
            ) : (
              <RazorpayCheckoutModal
                isOpen={checkoutOpen}
                plans={passPlans}
                pricingPlans={effectivePricingPlans}
                exams={exams}
                upscNodes={upscNodes}
                coupons={coupons}
                walletBalanceInr={walletBalanceInr}
                siteSettings={siteSettings}
                initialPlanId={checkoutPlanId}
                requiredCategory={checkoutRequiredCategory}
                profile={profile}
                lockedTestTitle={lockedTestTitle}
                onClose={() => setCheckoutOpen(false)}
                canSwitchToManualQr={bothOn}
                onSwitchToManualQr={() => setCheckoutGatewayPref('manual_qr')}
                onOpenLegal={(section) => navigate({ view: 'legal', section })}
                onSuccess={(receipt) => {
                  setCheckoutOpen(false);
                  setJustUnlockedPlanId(receipt.planId);
                  setJustUnlockedAt(Date.now());
                  window.setTimeout(() => {
                    setJustUnlockedPlanId((cur) => (cur === receipt.planId ? null : cur));
                  }, 4800);
                  const purchasedPlan = effectivePricingPlans.find((p) => p.id === receipt.planId);
                  const runnerNode = runnerTest
                    ? upscNodes.find((n) => n.id === runnerTest.id && n.nodeType === 'test')
                    : undefined;
                  const runnerDescriptor = runnerTest
                    ? runnerNode
                      ? buildUpscTestAccessDescriptor(runnerNode, new Map(upscNodes.map((n) => [n.id, n])))
                      : {
                          id: runnerTest.id,
                          examId: runnerTest.examId,
                          category: resolveExamCategory(examsById.get(runnerTest.examId), exams),
                          title: runnerTest.title,
                        }
                    : null;
                  const receiptCats = receipt.allowedCategories ?? [];
                  const coversCurrentRunner =
                    route.view === 'runner' &&
                    runnerTest &&
                    runnerDescriptor &&
                    (purchasedPlan
                      ? doesPricingPlanCoverTest(purchasedPlan, runnerDescriptor, knownTreeNodeIds)
                      : receiptCats.length > 0 &&
                        receiptCats.includes(
                          resolveExamCategory(examsById.get(runnerTest.examId), exams)
                        ));
                  if (coversCurrentRunner && runnerTest && runnerPreviewLocked) {
                    showNotice(`${receipt.planName} activated! Unlocking your mock test now.`);
                    void handleBeginTest(runnerTest, route.mode, true);
                    return;
                  }
                  const canReturnSnapshot = Boolean(
                    returnExplorerSnapshot?.descriptor &&
                      purchasedPlan &&
                      doesPricingPlanCoverTest(
                        purchasedPlan,
                        returnExplorerSnapshot.descriptor,
                        knownTreeNodeIds
                      )
                  );
                  if (canReturnSnapshot) {
                    showNotice(
                      `${receipt.planName} activated! Returning you directly to ${returnExplorerSnapshot?.label || 'your exam'}.`
                    );
                    restoreReturnExplorerSnapshot();
                    return;
                  }
                  navigateToPlanExamScreen(
                    purchasedPlan,
                    `${receipt.planName} activated! Opening your exam screen.`
                  );
                }}
              />
            )}
          </Suspense>
          );
        })()}

        {/* Entry Post Popup & Floating Corner Card (controlled by Admin Notifications Hub) */}
        {siteSettings.notificationsEnabled !== false &&
          broadcastBanners.length > 0 &&
          route.view !== 'runner' &&
          route.view !== 'blitz' &&
          route.view !== 'admin' &&
          !isMaintenanceBlocked && (
            <Suspense fallback={null}>
              <BroadcastBannerRenderer
                banners={broadcastBanners}
                isSignedIn={Boolean(user)}
                hasPass={hasEffectivePass}
                attemptCount={userAttempts.length}
                variant="overlays"
                onAction={handleBannerCtaAction}
                onNavigatePath={navigateByPath}
                onNotify={(msg) => showNotice(msg)}
              />
            </Suspense>
          )}

        {/* Live Slide-In Toast Alert (powered by newest Bell & Push notification) */}
        {siteSettings.notificationsEnabled !== false &&
          visibleNotifications.length > 0 &&
          route.view !== 'runner' &&
          route.view !== 'blitz' &&
          route.view !== 'admin' &&
          !isMaintenanceBlocked && (
            <Suspense fallback={null}>
              <LiveNotificationToast
                notifications={visibleNotifications}
                enabled
                onOpenAction={(url) => {
                  const clean = (url || '/').trim();
                  if (clean.startsWith('/passes') || clean.startsWith('/pricing')) {
                    navigate({ view: 'passes' });
                  } else if (clean.startsWith('/revision')) navigate({ view: 'revision' });
                  else if (clean.startsWith('/refer')) navigate({ view: 'refer' });
                  else if (clean.startsWith('/notifications')) navigate({ view: 'notifications' });
                  else if (clean.startsWith('/active-recall')) navigate({ view: 'active_recall' });
                  else if (clean.startsWith('/rivals')) navigate({ view: 'rivals' });
                  else navigate({ view: 'home' });
                }}
              />
            </Suspense>
          )}

        {/* On-Demand Install Guide (lazy mounted only when iOS guide opens) */}
        {pwaInstall.iosGuideOpen && (
          <Suspense fallback={null}>
            <PWAInstallBanner
              visible={false}
              isIOS={pwaInstall.isIOS}
              iosGuideOpen={pwaInstall.iosGuideOpen}
              onInstall={() => {
                void pwaInstall.promptInstall().then((outcome) => {
                  if (outcome === 'accepted') {
                    showNotice('Score Vault installed to your home screen!');
                  }
                });
              }}
              onDismiss={pwaInstall.dismissBanner}
              onCloseIosGuide={() => pwaInstall.setIosGuideOpen(false)}
            />
          </Suspense>
        )}

        {/* Voluntary Education Support Donate Modal (Preset ₹100 / ₹250 / ₹500 or Custom) */}
        {fuelVaultModalOpen && siteSettings.donationsEnabled !== false && (
          <Suspense fallback={null}>
            <DonateModal
              isOpen={true}
              profile={profile}
              onClose={() => setFuelVaultModalOpen(false)}
              onRequireAuth={() => {
                setFuelVaultModalOpen(false);
                openAuthModal('login');
              }}
              onSuccessToast={(msg) => showNotice(msg)}
            />
          </Suspense>
        )}

        {/* Bottom-Right Query/Report Widget (FAQs open on dedicated /faq page) */}
        {route.view !== 'runner' &&
          route.view !== 'blitz' &&
          !(route.view === 'admin' && isAdmin) &&
          !isMaintenanceBlocked && (
            <>
              {Boolean(user) && siteSettings.queryWidgetEnabled !== false && (
                <Suspense fallback={null}>
                  <CornerQueryWidget
                    isOpen={cornerQueryOpen}
                    onToggle={setCornerQueryOpen}
                    onOpenFaqDrawer={() => {
                      setCornerQueryOpen(false);
                      if (siteSettings.faqDrawerEnabled !== false) {
                        setFaqDrawerOpen(true);
                      }
                    }}
                    profile={profile}
                    siteSettings={siteSettings}
                  />
                </Suspense>
              )}
              {faqDrawerOpen && siteSettings.faqDrawerEnabled !== false && (
                <Suspense fallback={null}>
                  <HelpFaqDrawer
                    open={faqDrawerOpen}
                    onClose={() => setFaqDrawerOpen(false)}
                    siteSettings={siteSettings}
                    plans={passPlans}
                    isSignedIn={Boolean(user)}
                  />
                </Suspense>
              )}
            </>
          )}

        {/* New-user Referral Code Prompt (strictly brand-new registered accounts only — never for logged-in/returning users) */}
        {user &&
          profile &&
          !isAdmin &&
          isFreshlyRegisteredUid(user.uid) &&
          profile.referralPromptSeen !== true &&
          !(profile.referredBy && profile.referredBy.trim() !== '') &&
          siteSettings.referralEnabled !== false &&
          !isMaintenanceBlocked &&
          !authModalOpen &&
          !checkoutOpen &&
          route.view !== 'admin' &&
          route.view !== 'runner' &&
          route.view !== 'blitz' &&
          route.view !== 'refer' && (
            <Suspense fallback={null}>
              <ReferralWelcomeModal
                profile={profile}
                siteSettings={siteSettings}
                isNewAccount={true}
                initialCode={pendingReferralCode}
                onClearPendingCode={() => {
                  setPendingReferralCode('');
                  try {
                    sessionStorage.removeItem('scorevault_pending_ref');
                  } catch {
                    // Ignore storage restrictions
                  }
                }}
                onDismiss={() => {
                  clearFreshlyRegisteredUid(user.uid);
                  setProfile((prev) =>
                    prev ? { ...prev, referralPromptSeen: true } : prev
                  );
                }}
                onClaimed={(claimedCode, pts, inr) => {
                  showNotice(
                    `Referral ${claimedCode} applied! +${pts.toLocaleString('en-IN')} pts (₹${inr})`
                  );
                }}
              />
            </Suspense>
          )}

        {/* Global Toast Notification */}
        {notice && (
          <div className="fixed bottom-16 sm:bottom-20 right-4 sm:right-5 z-50 max-w-sm print:hidden">
            <div
              className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-xs font-semibold ${
                notice.tone === 'error'
                  ? 'bg-red-50 border-red-200 text-[#DC2626]'
                  : 'bg-[#0F172A] border-slate-800 text-white'
              }`}
            >
              {notice.tone === 'error' ? (
                <XCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
          </div>
        )}

        {/* Non-blocking Real-Time Sync / Upload / Outbox Progress Bar */}
        <FloatingSyncProgressDock hidden={route.view === 'admin'} />
      </div>
    </ErrorBoundary>
  );
}
