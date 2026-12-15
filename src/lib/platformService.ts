import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  DEFAULT_CHATBOT_FAQS,
  DEFAULT_COUPONS,
  DEFAULT_PASS_PLANS,
  DEFAULT_SITE_SETTINGS,
} from '../data/seedPlatform';
import { OFFICIAL_EXAM_PATTERNS } from '../data/officialExamPatterns';
import {
  ALL_ADMIN_PERMISSIONS,
  ALL_EXAM_CATEGORIES,
  BOOTSTRAP_ADMIN_EMAIL,
  BOOTSTRAP_CO_OWNER_EMAIL,
  getCouponScopeLabel,
  isCouponApplicableToPlan,
  LIMITS,
  type AdminAccessContext,
  type AdminAuditLog,
  type AdminHierarchyMember,
  type AdminPermission,
  type BannerAudience,
  type BannerCtaAction,
  type BannerSlot,
  type BannerTheme,
  type BroadcastBanner,
  type ChatbotFaqItem,
  type CouponCode,
  type CouponDiscountType,
  type DonationRecord,
  type Exam,
  type ExamCategory,
  type ExamMode,
  type ExamNodeType,
  type GeneratedDraftQuestion,
  type GradedResult,
  type MockTest,
  type PassPlan,
  type PassPurchase,
  type QuestionType,
  type ReferralRecord,
  type SanitizedQuestion,
  type SectionTimerConfig,
  type SiteSettings,
  type Subject,
  type CommentCategory,
  type TestAttempt,
  type TestComment,
  type TestQuestion,
  type TestType,
  type UserLastSessionState,
  type UserProfile,
} from '../types/platform';
import {
  auth,
  db,
  getAppCheckTokenHeader,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { isDisposableEmail } from './botGuard';

let activeAdminAuditActor: AdminAccessContext | null = null;

export function setActiveAdminAuditContext(ctx: AdminAccessContext | null): void {
  activeAdminAuditActor = ctx;
}

export async function logAdminActivity(params: {
  action: string;
  category: AdminPermission | 'system';
  targetLabel: string;
  details?: string;
}): Promise<void> {
  const actor = activeAdminAuditActor;
  if (!actor || !actor.isAdmin || !actor.email) return;
  const logId = makeUniqueId('audit');
  try {
    await setDoc(doc(db, 'admin_audit_logs', logId), {
      id: logId,
      actorEmail: actor.email.toLowerCase(),
      actorName: (actor.displayName || actor.email.split('@')[0] || 'Admin').slice(0, 100),
      actorRoleTitle: (actor.roleTitle || 'Administrator').slice(0, 80),
      actorLevel: actor.level,
      parentEmail: actor.parentEmail || '',
      ancestorPath: actor.ancestorPath || [],
      action: params.action.slice(0, 64),
      category: params.category,
      targetLabel: (params.targetLabel || 'Platform Item').slice(0, 160),
      details: (params.details || '').slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Audit logging never blocks primary admin actions
  }
}

function makeSlugId(raw: string, prefix: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 88);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${cleaned || prefix}_${rand}`.slice(0, 128);
}

function makeUniqueId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.slice(0, 128);
}

export function isBootstrapAdminEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase());
}

export function isBootstrapCoOwnerEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.toLowerCase() === BOOTSTRAP_CO_OWNER_EMAIL.toLowerCase());
}

export function buildEmptyAdminContext(user?: User | null): AdminAccessContext {
  return {
    isAdmin: false,
    isRootOwner: false,
    email: user?.email?.toLowerCase() || '',
    displayName: user?.displayName || '',
    roleTitle: '',
    level: 99,
    parentEmail: '',
    ancestorPath: [],
    permissions: [],
    member: null,
  };
}

export function subscribeToMyAdminAccess(
  user: User,
  onData: (ctx: AdminAccessContext) => void
): Unsubscribe {
  const emailLower = (user.email || '').trim().toLowerCase();
  if (!user.emailVerified || !emailLower) {
    onData(buildEmptyAdminContext(user));
    return () => {};
  }

  if (isBootstrapAdminEmail(emailLower)) {
    const rootCtx: AdminAccessContext = {
      isAdmin: true,
      isRootOwner: true,
      isPrimaryFounder: true,
      email: emailLower,
      displayName: user.displayName?.trim() || 'ScoreVault Ultimate Owner',
      roleTitle: 'Ultimate Owner',
      level: 0,
      parentEmail: '',
      ancestorPath: [],
      permissions: [...ALL_ADMIN_PERMISSIONS],
      member: null,
    };
    onData(rootCtx);
    return () => {};
  }

  const isBuiltInCoOwner = isBootstrapCoOwnerEmail(emailLower);

  const emitBuiltInCoOwner = (member: AdminHierarchyMember | null = null) => {
    const rootEmail = BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
    const resolvedRole =
      member?.roleTitle && member.roleTitle !== 'Vault Founder (Primary Owner)'
        ? member.roleTitle
        : 'Co-Owner';
    onData({
      isAdmin: true,
      isRootOwner: true,
      isPrimaryFounder: false,
      email: emailLower,
      displayName: member?.displayName || user.displayName?.trim() || 'Co-Owner',
      roleTitle: resolvedRole,
      level: 0,
      parentEmail: member?.parentEmail || rootEmail,
      ancestorPath:
        Array.isArray(member?.ancestorPath) && member.ancestorPath.length > 0
          ? member.ancestorPath
          : [rootEmail],
      permissions: [...ALL_ADMIN_PERMISSIONS],
      member,
    });
  };

  return onSnapshot(
    doc(db, 'admin_hierarchy', emailLower),
    async (snap) => {
      if (snap.exists()) {
        const m = snap.data() as AdminHierarchyMember;
        if (m.isActive) {
          const isCoOwner = m.level === 0;
          const fallbackTitle = isCoOwner
            ? 'Co-Owner'
            : m.level === 1
            ? 'Chief Commander (Level 3 Admin)'
            : m.level === 2
            ? 'Operations Director (Level 2 Admin)'
            : 'Track Moderator (Level 1 Admin)';
          const cleanedRoleTitle =
            isBuiltInCoOwner && m.roleTitle === 'Vault Founder (Primary Owner)'
              ? 'Co-Owner'
              : m.roleTitle || fallbackTitle;
          onData({
            isAdmin: true,
            isRootOwner: isCoOwner,
            isPrimaryFounder: false,
            email: emailLower,
            displayName: m.displayName || user.displayName || emailLower.split('@')[0],
            roleTitle: cleanedRoleTitle,
            level: m.level,
            parentEmail:
              m.parentEmail || (isBuiltInCoOwner ? BOOTSTRAP_ADMIN_EMAIL.toLowerCase() : ''),
            ancestorPath:
              Array.isArray(m.ancestorPath) && m.ancestorPath.length > 0
                ? m.ancestorPath
                : isBuiltInCoOwner
                ? [BOOTSTRAP_ADMIN_EMAIL.toLowerCase()]
                : [],
            permissions: isCoOwner
              ? [...ALL_ADMIN_PERMISSIONS]
              : Array.isArray(m.permissions)
              ? m.permissions
              : [],
            member: m,
          });
          return;
        }
        // If Ultimate Owner explicitly suspended this account, honor isActive === false
        onData(buildEmptyAdminContext(user));
        return;
      }

      if (isBuiltInCoOwner) {
        emitBuiltInCoOwner(null);
        return;
      }

      // Fallback check for legacy /admins/{uid}
      try {
        const legacy = await getDoc(doc(db, 'admins', user.uid));
        if (legacy.exists()) {
          onData({
            isAdmin: true,
            isRootOwner: false,
            email: emailLower,
            displayName: user.displayName || emailLower.split('@')[0],
            roleTitle: 'Administrator',
            level: 1,
            parentEmail: BOOTSTRAP_ADMIN_EMAIL.toLowerCase(),
            ancestorPath: [BOOTSTRAP_ADMIN_EMAIL.toLowerCase()],
            permissions: [...ALL_ADMIN_PERMISSIONS],
            member: null,
          });
          return;
        }
      } catch {
        // Ignore legacy check failure
      }
      onData(buildEmptyAdminContext(user));
    },
    () => {
      if (isBuiltInCoOwner) {
        emitBuiltInCoOwner(null);
        return;
      }
      onData(buildEmptyAdminContext(user));
    }
  );
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  if (!user.emailVerified || !user.email) return false;
  const emailLower = user.email.toLowerCase();
  if (isBootstrapAdminEmail(emailLower)) return true;
  try {
    const hSnap = await getDoc(doc(db, 'admin_hierarchy', emailLower));
    if (hSnap.exists()) {
      return Boolean((hSnap.data() as AdminHierarchyMember).isActive);
    }
  } catch {
    // Continue to built-in Co-Owner / legacy check
  }
  if (isBootstrapCoOwnerEmail(emailLower)) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const appCheckHeaders = await getAppCheckTokenHeader();
  const current = auth.currentUser;
  if (!current) {
    return {
      'Content-Type': 'application/json',
      ...appCheckHeaders,
    };
  }
  const token = await current.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...appCheckHeaders,
  };
}

// ============================================================================
// User Profile & Subscriptions
// ============================================================================
const ensureProfileInFlight = new Map<string, Promise<UserProfile>>();

function normalizeUserProfileDoc(
  user: User,
  data: Partial<UserProfile>,
  safeName: string,
  safePhoto: string,
  safePhone: string,
  detectedAuthMethod: 'google' | 'email' | 'phone'
): UserProfile {
  return {
    uid: user.uid,
    email: data.email ?? (user.email || ''),
    displayName: data.displayName ?? safeName,
    username: data.username ?? '',
    usernameLower:
      data.usernameLower ?? (data.username ? data.username.trim().toLowerCase() : ''),
    photoUrl: data.photoUrl ?? safePhoto,
    phone: data.phone ?? safePhone,
    authMethod: data.authMethod ?? detectedAuthMethod,
    state: data.state ?? '',
    city: data.city ?? '',
    targetExam: data.targetExam,
    qualification: data.qualification ?? '',
    registrationCompleted: Boolean(data.registrationCompleted),
    notes: data.notes ?? '',
    activePassPlanId: data.activePassPlanId ?? '',
    activePassName: data.activePassName ?? '',
    validUntil:
      data.validUntil ??
      ((data as Record<string, unknown>).passExpiresAt as Timestamp | null) ??
      null,
    lastPassId: data.lastPassId ?? '',
    enrolledCategories: Array.isArray(data.enrolledCategories) ? data.enrolledCategories : [],
    hasAllAccessPass:
      typeof data.hasAllAccessPass === 'boolean' ? data.hasAllAccessPass : undefined,
    referralCode: data.referralCode ?? '',
    walletEarnedInr: Math.max(0, Math.floor(Number(data.walletEarnedInr) || 0)),
    walletSpentInr: Math.max(0, Math.floor(Number(data.walletSpentInr) || 0)),
    pointsRedeemed: Math.max(0, Math.floor(Number(data.pointsRedeemed) || 0)),
    pointsCashEarnedInr: Math.max(0, Math.floor(Number(data.pointsCashEarnedInr) || 0)),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const existingPromise = ensureProfileInFlight.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const work = ensureUserProfileInternal(user).finally(() => {
    ensureProfileInFlight.delete(user.uid);
  });
  ensureProfileInFlight.set(user.uid, work);
  return work;
}

async function ensureUserProfileInternal(user: User): Promise<UserProfile> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const primaryProviderId = user.providerData?.[0]?.providerId || '';
  const isPhoneAuth = Boolean(user.phoneNumber && !user.email) || primaryProviderId === 'phone';
  const detectedAuthMethod: 'google' | 'email' | 'phone' =
    primaryProviderId === 'password'
      ? 'email'
      : isPhoneAuth
      ? 'phone'
      : 'google';

  if (!isPhoneAuth && user.email && isDisposableEmail(user.email)) {
    throw new Error('Disposable or temporary email domains are blocked on ScoreVault.');
  }
  if (!isPhoneAuth && !user.emailVerified) {
    throw new Error('Please verify your email address before activating your student profile.');
  }

  // Ensure auth token is ready for Firestore security rules immediately after mobile popup login
  try {
    await user.getIdToken();
  } catch {
    // Continue; Firestore SDK will retry token fetch automatically
  }

  const safeName = (
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    (user.phoneNumber ? `Student ${user.phoneNumber.slice(-4)}` : 'Learner')
  ).slice(0, 100);
  const safePhoto = (user.photoURL || '').slice(0, 500);
  const safePhone = (user.phoneNumber || '').slice(0, 30);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (firstErr) {
    // Brief single retry for transient mobile reconnect/offline hiccups right after OAuth popup
    const msg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
      await new Promise((r) => setTimeout(r, 650));
      try {
        snap = await getDoc(userRef);
      } catch {
        // Do not block the signed-in session if Firestore is momentarily unreachable on mobile
        return normalizeUserProfileDoc(
          user,
          {},
          safeName,
          safePhoto,
          safePhone,
          detectedAuthMethod
        );
      }
    } else {
      handleFirestoreError(firstErr, OperationType.GET, userPath);
    }
  }

  if (snap.exists()) {
    const data = snap.data() as Partial<UserProfile>;
    if (
      data.activePassPlanId !== undefined &&
      ((!data.registrationCompleted && user.displayName && data.displayName !== safeName) ||
        (safePhoto && data.photoUrl !== safePhoto))
    ) {
      await updateDoc(userRef, {
        displayName: data.registrationCompleted ? (data.displayName || safeName) : safeName,
        photoUrl: safePhoto || data.photoUrl || '',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    return normalizeUserProfileDoc(user, data, safeName, safePhoto, safePhone, detectedAuthMethod);
  }

  // Credit one-time registration welcome points (admin-controlled via site_settings/global)
  let registrationWelcomeInr = 0;
  try {
    const settingsSnap = await getDoc(doc(db, 'site_settings', 'global'));
    if (settingsSnap.exists()) {
      const sData = settingsSnap.data() as Partial<SiteSettings>;
      if (sData.referralEnabled !== false) {
        registrationWelcomeInr = Math.max(
          0,
          Math.min(
            5000,
            Math.floor(
              Number(
                sData.referralFriendRewardInr ??
                  DEFAULT_SITE_SETTINGS.referralFriendRewardInr ??
                  20
              )
            )
          )
        );
      }
    } else if (DEFAULT_SITE_SETTINGS.referralEnabled !== false) {
      registrationWelcomeInr = Math.max(
        0,
        Math.min(5000, Math.floor(Number(DEFAULT_SITE_SETTINGS.referralFriendRewardInr ?? 20)))
      );
    }
  } catch {
    registrationWelcomeInr = 0;
  }

  const payload: Record<string, unknown> = {
    uid: user.uid,
    email: (user.email || '').slice(0, 200),
    displayName: safeName,
    photoUrl: safePhoto,
    phone: safePhone,
    authMethod: detectedAuthMethod,
    registrationCompleted: false,
    activePassPlanId: '',
    activePassName: '',
    validUntil: null,
    lastPassId: '',
    enrolledCategories: [],
    hasAllAccessPass: false,
    walletEarnedInr: registrationWelcomeInr,
    walletSpentInr: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(userRef, payload);
    const created = await getDoc(userRef);
    return created.exists()
      ? normalizeUserProfileDoc(
          user,
          created.data() as Partial<UserProfile>,
          safeName,
          safePhoto,
          safePhone,
          detectedAuthMethod
        )
      : normalizeUserProfileDoc(user, {}, safeName, safePhoto, safePhone, detectedAuthMethod);
  } catch (error) {
    // If another tab or listener created the profile milliseconds earlier, read it cleanly instead of failing login
    try {
      const retrySnap = await getDoc(userRef);
      if (retrySnap.exists()) {
        return normalizeUserProfileDoc(
          user,
          retrySnap.data() as Partial<UserProfile>,
          safeName,
          safePhoto,
          safePhone,
          detectedAuthMethod
        );
      }
    } catch {
      // Fall through
    }
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
      return normalizeUserProfileDoc(user, {}, safeName, safePhoto, safePhone, detectedAuthMethod);
    }
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }
}

export async function completeStudentRegistration(
  uid: string,
  payload: {
    displayName: string;
    phone?: string;
    email?: string;
    authMethod: 'google' | 'email' | 'phone';
    state: string;
    city: string;
    targetExam: ExamCategory;
    qualification: string;
  }
): Promise<void> {
  const userPath = `users/${uid}`;
  const updates: Record<string, unknown> = {
    displayName: payload.displayName.trim().slice(0, 100),
    authMethod: payload.authMethod,
    state: payload.state.trim().slice(0, 80),
    city: payload.city.trim().slice(0, 80),
    targetExam: payload.targetExam,
    qualification: payload.qualification.trim().slice(0, 80),
    registrationCompleted: true,
    updatedAt: serverTimestamp(),
  };
  if (payload.phone !== undefined) {
    updates.phone = payload.phone.trim().slice(0, 30);
  }
  try {
    await updateDoc(doc(db, 'users', uid), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

/**
 * Updates a signed-in student's editable profile fields in Firestore.
 * Strictly mutates only keys allowed by Firestore Security Rules.
 */
export async function updateStudentProfile(
  uid: string,
  payload: {
    displayName: string;
    phone: string;
    state: string;
    city: string;
    targetExam: ExamCategory;
    qualification: string;
  }
): Promise<void> {
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: payload.displayName.trim().slice(0, 100),
      phone: payload.phone.trim().slice(0, 30),
      state: payload.state.trim().slice(0, 80),
      city: payload.city.trim().slice(0, 80),
      targetExam: payload.targetExam,
      qualification: payload.qualification.trim().slice(0, 80),
      registrationCompleted: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

const LOCAL_STUDY_SECONDS_PREFIX = 'sv_total_study_seconds_v1_';

export function loadLocalStudySeconds(uid: string | null | undefined): number {
  if (typeof window === 'undefined' || !uid) return 0;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STUDY_SECONDS_PREFIX}${uid}`);
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function saveLocalStudySeconds(uid: string | null | undefined, totalSeconds: number): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const clean = Math.max(0, Math.floor(totalSeconds));
    window.localStorage.setItem(`${LOCAL_STUDY_SECONDS_PREFIX}${uid}`, String(clean));
  } catch {
    // ignore storage errors
  }
}

export function formatStudyDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs > 0 ? `${secs}s` : ''}`.trim();
  return `${secs}s`;
}

/**
 * Permanently accumulates focused study seconds onto the signed-in user's profile.
 * Never decrements and always keeps adding for the lifetime of the account/username.
 */
export async function addUserStudySeconds(
  uid: string | null | undefined,
  deltaSeconds: number,
  currentProfileSeconds = 0
): Promise<number> {
  const delta = Math.max(0, Math.min(86400, Math.floor(deltaSeconds)));
  const localPrev = loadLocalStudySeconds(uid);
  const base = Math.max(localPrev, Math.max(0, Math.floor(currentProfileSeconds || 0)));
  if (delta <= 0) return base;

  const nextTotal = base + delta;
  if (uid) {
    saveLocalStudySeconds(uid, nextTotal);
    try {
      await updateDoc(doc(db, 'users', uid), {
        totalStudySeconds: nextTotal,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Local mirror already saved; retry silently on next flush
    }
  }
  return nextTotal;
}

/**
 * Converts a student's earned Gamification Points into real Wallet Cash (₹)
 * according to the live Admin-configured exchange rate (default: 100 pts = ₹10).
 * Strictly validated both client-side and in Firestore Security Rules (Action 6).
 */
export async function convertPointsToWalletCash(params: {
  uid: string;
  totalEarnedPoints: number;
  pointsToConvert: number;
}): Promise<{ convertedPoints: number; creditedRupees: number; newWalletEarnedInr: number }> {
  const userPath = `users/${params.uid}`;
  const userRef = doc(db, 'users', params.uid);
  const settingsRef = doc(db, 'site_settings', 'global');

  try {
    const [userSnap, settingsSnap] = await Promise.all([getDoc(userRef), getDoc(settingsRef)]);
    if (!userSnap.exists()) {
      throw new Error('Student profile not found. Please refresh and sign in again.');
    }

    const userData = userSnap.data() as Partial<UserProfile>;
    const rawSettings = settingsSnap.exists()
      ? (settingsSnap.data() as Partial<SiteSettings>)
      : DEFAULT_SITE_SETTINGS;

    const enabled = false;
    if (!enabled) {
      throw new Error('Points-to-cash conversion is disabled.');
    }

    const pointsPerUnit = Math.max(
      10,
      Math.min(10000, Math.floor(Number(rawSettings.pointsPerCashUnit) || 100))
    );
    const rupeesPerUnit = Math.max(
      1,
      Math.min(1000, Math.floor(Number(rawSettings.rupeesPerCashUnit) || 10))
    );
    const minPoints = Math.max(
      10,
      Math.min(50000, Math.floor(Number(rawSettings.minPointsToConvert) || 100))
    );
    const maxCapInr = Math.max(
      10,
      Math.min(50000, Math.floor(Number(rawSettings.maxMonthlyCashoutInr) || 1000))
    );

    const existingRedeemed = Math.max(0, Math.floor(Number(userData.pointsRedeemed) || 0));
    const existingCashEarned = Math.max(0, Math.floor(Number(userData.pointsCashEarnedInr) || 0));
    const existingWalletEarned = Math.max(0, Math.floor(Number(userData.walletEarnedInr) || 0));

    const availablePoints = Math.max(
      0,
      Math.floor(params.totalEarnedPoints) - existingRedeemed
    );
    const requestedPoints = Math.floor(params.pointsToConvert);

    if (requestedPoints < minPoints) {
      throw new Error(`Minimum ${minPoints} points required to convert into Wallet Cash.`);
    }
    if (requestedPoints > availablePoints) {
      throw new Error(`You only have ${availablePoints} convertible points available right now.`);
    }
    if (requestedPoints % pointsPerUnit !== 0) {
      throw new Error(`Points must be converted in multiples of ${pointsPerUnit} pts.`);
    }

    const units = Math.floor(requestedPoints / pointsPerUnit);
    const creditedRupees = units * rupeesPerUnit;
    if (creditedRupees <= 0) {
      throw new Error('Not enough points for a cash unit yet.');
    }
    if (existingCashEarned + creditedRupees > maxCapInr) {
      const remaining = Math.max(0, maxCapInr - existingCashEarned);
      throw new Error(
        `This exceeds the ₹${maxCapInr} points-to-cash cap (₹${remaining} remaining).`
      );
    }

    const nextRedeemed = existingRedeemed + requestedPoints;
    const nextCashEarned = existingCashEarned + creditedRupees;
    const nextWalletEarned = existingWalletEarned + creditedRupees;

    await updateDoc(userRef, {
      pointsRedeemed: nextRedeemed,
      pointsCashEarnedInr: nextCashEarned,
      walletEarnedInr: nextWalletEarned,
      updatedAt: serverTimestamp(),
    });

    return {
      convertedPoints: requestedPoints,
      creditedRupees,
      newWalletEarnedInr: nextWalletEarned,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      !error.message.toLowerCase().includes('permission') &&
      !error.message.toLowerCase().includes('missing or insufficient')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, userPath);
    throw error;
  }
}

export function subscribeToSiteSettings(
  onData: (settings: SiteSettings) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'site_settings', 'global'),
    (snap) => {
      if (snap.exists()) {
        const raw = snap.data() as Partial<SiteSettings>;
        const rawTitle = (raw.siteTitle || '').trim();
        const normalizedTitle =
          !rawTitle ||
          rawTitle.toLowerCase() === 'prashna' ||
          rawTitle.toLowerCase() === 'scorevault'
            ? 'Score Vault'
            : rawTitle;

        const rawKicker = (raw.heroKicker || '').trim();
        const normalizedKicker =
          !rawKicker ||
          rawKicker.toLowerCase() === 'guided coaching for all competitive exams' ||
          rawKicker.toLowerCase() === 'precision mock tests'
            ? DEFAULT_SITE_SETTINGS.heroKicker
            : rawKicker;

        const rawHeadline = (raw.heroHeadline || '').trim();
        const normalizedHeadline =
          !rawHeadline ||
          rawHeadline.toLowerCase() === 'prepare with purpose. rise with clarity.' ||
          rawHeadline.toLowerCase().startsWith('master competitive exams with precision mock tests')
            ? DEFAULT_SITE_SETTINGS.heroHeadline
            : rawHeadline;

        const rawSubtitle = (raw.heroSubtitle || '').trim();
        const normalizedSubtitle =
          !rawSubtitle ||
          rawSubtitle.toLowerCase().startsWith('structured coaching, disciplined practice') ||
          rawSubtitle.toLowerCase().startsWith('attempt free sample mocks right away')
            ? DEFAULT_SITE_SETTINGS.heroSubtitle
            : rawSubtitle;

        const rawCta = (raw.heroCtaLabel || '').trim();
        const normalizedCta =
          !rawCta || rawCta.toLowerCase() === 'explore exams'
            ? DEFAULT_SITE_SETTINGS.heroCtaLabel
            : rawCta;

        const rawCtaNote = (raw.heroCtaNote || '').trim();
        const normalizedCtaNote =
          !rawCtaNote ||
          rawCtaNote.toLowerCase() === 'step inside to browse exams, sections, and tests'
            ? DEFAULT_SITE_SETTINGS.heroCtaNote
            : rawCtaNote;

        const rawDisclaimer = (raw.footerDisclaimer || '').trim();
        const normalizedDisclaimer =
          !rawDisclaimer || rawDisclaimer.toLowerCase().includes('independent upsc cbt')
            ? DEFAULT_SITE_SETTINGS.footerDisclaimer
            : rawDisclaimer;

        onData({
          ...DEFAULT_SITE_SETTINGS,
          ...raw,
          siteTitle: normalizedTitle,
          heroKicker: normalizedKicker,
          heroHeadline: normalizedHeadline,
          heroSubtitle: normalizedSubtitle,
          heroCtaLabel: normalizedCta,
          heroCtaNote: normalizedCtaNote,
          footerDisclaimer: normalizedDisclaimer,
        });
      } else {
        onData(DEFAULT_SITE_SETTINGS);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'site_settings/global');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToPassPlans(
  includeInactive: boolean,
  onData: (plans: PassPlan[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = includeInactive
    ? query(collection(db, 'pass_plans'), limit(50))
    : query(collection(db, 'pass_plans'), where('isActive', '==', true), limit(50));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as PassPlan)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.priceInr - b.priceInr);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'pass_plans');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToExams(
  includeInactive: boolean,
  onData: (exams: Exam[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = includeInactive
    ? query(collection(db, 'exams'), limit(100))
    : query(collection(db, 'exams'), where('isActive', '==', true), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as Exam)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'exams');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToSubjects(
  onData: (subjects: Subject[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'subjects'), where('sortOrder', '>=', 0), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as Subject)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'subjects');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToTests(
  includeUnpublished: boolean,
  onData: (tests: MockTest[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = includeUnpublished
    ? query(collection(db, 'tests'), limit(300))
    : query(collection(db, 'tests'), where('isPublished', '==', true), limit(300));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as MockTest)
        .sort((a, b) => (b.isFreeSample ? 1 : 0) - (a.isFreeSample ? 1 : 0) || a.title.localeCompare(b.title));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'tests');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToPublicTestAttemptCounts(
  onData: (counts: Record<string, number>) => void
): Unsubscribe {
  const q = query(collection(db, 'test_scores'), where('isPublicBenchmark', '==', true), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const counts: Record<string, number> = {};
      snap.docs.forEach((d) => {
        const testId = (d.data() as { testId?: string }).testId;
        if (testId) {
          counts[testId] = (counts[testId] ?? 0) + 1;
        }
      });
      onData(counts);
    },
    () => {
      onData({});
    }
  );
}

export function subscribeToUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Partial<UserProfile>;
      onData({
        uid,
        email: data.email ?? '',
        displayName: data.displayName ?? 'Learner',
        username: data.username ?? '',
        usernameLower:
          data.usernameLower ?? (data.username ? data.username.trim().toLowerCase() : ''),
        photoUrl: data.photoUrl ?? '',
        phone: data.phone ?? '',
        authMethod: data.authMethod,
        state: data.state ?? '',
        city: data.city ?? '',
        targetExam: data.targetExam,
        qualification: data.qualification ?? '',
        registrationCompleted: Boolean(data.registrationCompleted),
        notes: data.notes ?? '',
        activePassPlanId: data.activePassPlanId ?? '',
        activePassName: data.activePassName ?? '',
        validUntil:
          data.validUntil ??
          ((data as Record<string, unknown>).passExpiresAt as Timestamp | null) ??
          null,
        lastPassId: data.lastPassId ?? '',
        enrolledCategories: Array.isArray(data.enrolledCategories) ? data.enrolledCategories : [],
        hasAllAccessPass:
          typeof data.hasAllAccessPass === 'boolean' ? data.hasAllAccessPass : undefined,
        referralCode: data.referralCode ?? '',
        walletEarnedInr: Math.max(0, Math.floor(Number(data.walletEarnedInr) || 0)),
        walletSpentInr: Math.max(0, Math.floor(Number(data.walletSpentInr) || 0)),
        pointsRedeemed: Math.max(0, Math.floor(Number(data.pointsRedeemed) || 0)),
        pointsCashEarnedInr: Math.max(0, Math.floor(Number(data.pointsCashEarnedInr) || 0)),
        xp: typeof data.xp === 'number' ? data.xp : undefined,
        level: typeof data.level === 'number' ? data.level : undefined,
        currentStreakDays: typeof data.currentStreakDays === 'number' ? data.currentStreakDays : undefined,
        longestStreakDays: typeof data.longestStreakDays === 'number' ? data.longestStreakDays : undefined,
        lastActiveDate: data.lastActiveDate,
        streakShields: typeof data.streakShields === 'number' ? data.streakShields : undefined,
        badges: Array.isArray(data.badges) ? data.badges : undefined,
        dailyQuestProgress: data.dailyQuestProgress,
        lastSessionState: data.lastSessionState,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToUserAttempts(
  uid: string,
  onData: (attempts: TestAttempt[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'attempts'), where('userId', '==', uid), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TestAttempt)
        .sort((a, b) => (b.completedAt?.toMillis?.() ?? 0) - (a.completedAt?.toMillis?.() ?? 0));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'attempts');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToUserPasses(
  uid: string,
  onData: (passes: PassPurchase[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'passes'), where('userId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as PassPurchase)
        .sort((a, b) => (b.purchasedAt?.toMillis?.() ?? 0) - (a.purchasedAt?.toMillis?.() ?? 0));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'passes');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

// ============================================================================
// Admin-Only Subscriptions (Overview, Users, All Passes & Attempts)
// ============================================================================
export function subscribeToAllUsersAdmin(
  onData: (users: UserProfile[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'users'), limit(500)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as UserProfile)
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'users');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToAllPassesAdmin(
  onData: (passes: PassPurchase[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'passes'), limit(500)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as PassPurchase)
        .sort((a, b) => (b.purchasedAt?.toMillis?.() ?? 0) - (a.purchasedAt?.toMillis?.() ?? 0));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'passes');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeToAllAttemptsAdmin(
  onData: (attempts: TestAttempt[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'attempts'), limit(500)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TestAttempt)
        .sort((a, b) => (b.completedAt?.toMillis?.() ?? 0) - (a.completedAt?.toMillis?.() ?? 0));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'attempts');
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

// ============================================================================
// Seed Platform Demo Data (Idempotent — Admin Only)
// ============================================================================
export async function seedFullPlatformData(): Promise<boolean> {
  try {
    const batch = writeBatch(db);
    let wroteSomething = false;

    const settingsRef = doc(db, 'site_settings', 'global');
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists()) {
      batch.set(settingsRef, {
        ...DEFAULT_SITE_SETTINGS,
        updatedAt: serverTimestamp(),
      });
      wroteSomething = true;
    }

    for (const plan of DEFAULT_PASS_PLANS) {
      const ref = doc(db, 'pass_plans', plan.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, { ...plan, updatedAt: serverTimestamp() });
        wroteSomething = true;
      }
    }

    if (wroteSomething) {
      await batch.commit();
    }
    return wroteSomething;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platform_seed');
  }
}

// ============================================================================
// Exam Session Preparation & Server-Side Grading
// ============================================================================
export async function fetchQuestionsForTest(
  test: MockTest,
  isBootAdmin: boolean,
  previewLimitOnly?: number
): Promise<TestQuestion[]> {
  const path = `tests/${test.id}/questions`;
  try {
    const safeLimit =
      typeof previewLimitOnly === 'number' && previewLimitOnly > 0
        ? Math.min(100, Math.max(1, Math.floor(previewLimitOnly)))
        : 100;
    const useFreeSampleFilter =
      !isBootAdmin && (test.isFreeSample || (typeof previewLimitOnly === 'number' && previewLimitOnly > 0));
    const q = isBootAdmin
      ? collection(db, 'tests', test.id, 'questions')
      : useFreeSampleFilter
      ? query(
          collection(db, 'tests', test.id, 'questions'),
          where('isPublished', '==', true),
          where('testId', '==', test.id),
          where('isFreeSample', '==', true),
          limit(safeLimit)
        )
      : query(
          collection(db, 'tests', test.id, 'questions'),
          where('isPublished', '==', true),
          where('testId', '==', test.id),
          limit(safeLimit)
        );
    const snap = await getDocs(q);
    const sorted = snap.docs
      .map((d) => d.data() as TestQuestion)
      .sort((a, b) => a.orderIndex - b.orderIndex);
    if (!isBootAdmin && typeof previewLimitOnly === 'number' && previewLimitOnly > 0) {
      return sorted.slice(0, previewLimitOnly);
    }
    return sorted;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function prepareServerExamSession(
  test: MockTest,
  rawQuestions: TestQuestion[]
): Promise<{ sessionId: string; questions: SanitizedQuestion[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/exam/prepare', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      testId: test.id,
      durationMinutes: test.durationMinutes,
      positiveMarks: test.positiveMarks,
      negativeMarks: test.negativeMarks,
      expectedCutoff: test.expectedCutoff ?? 0,
      benchmarkAvgScore: test.benchmarkAvgScore,
      benchmarkTopperScore: test.benchmarkTopperScore,
      questions: rawQuestions.map((q) => ({
        id: q.id,
        topic: q.topic,
        questionType: q.questionType,
        passageOrSetData: q.passageOrSetData,
        statements: q.statements,
        prompt: q.prompt,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        shortcutTip: q.shortcutTip,
        difficulty: q.difficulty,
        pyqTag: q.pyqTag,
      })),
    }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to prepare exam session.');
  }

  return (await res.json()) as { sessionId: string; questions: SanitizedQuestion[] };
}

export async function fetchTestBenchmarkScores(testId: string): Promise<number[]> {
  try {
    const q = query(
      collection(db, 'test_scores'),
      where('isPublicBenchmark', '==', true),
      where('testId', '==', testId)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => Number((d.data() as { score: number }).score))
      .filter((n) => Number.isFinite(n));
  } catch {
    return [];
  }
}

export async function gradeExamOnServer(params: {
  sessionId: string;
  test: MockTest;
  answers: Record<string, number>;
  durationSeconds: number;
  questionTimes?: Record<string, number>;
  confidenceTags?: Record<string, 'sure' | 'fifty_fifty' | 'guess'>;
  tabSwitches?: number;
  fallbackQuestions: TestQuestion[];
}): Promise<GradedResult> {
  const peerScores = await fetchTestBenchmarkScores(params.test.id);
  const headers = await getAuthHeaders();

  const res = await fetch('/api/exam/grade', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      sessionId: params.sessionId,
      answers: params.answers,
      durationSeconds: params.durationSeconds,
      questionTimes: params.questionTimes ?? {},
      confidenceTags: params.confidenceTags ?? {},
      tabSwitches: params.tabSwitches ?? 0,
      peerScores,
      fallbackConfig: {
        testId: params.test.id,
        durationMinutes: params.test.durationMinutes,
        positiveMarks: params.test.positiveMarks,
        negativeMarks: params.test.negativeMarks,
        expectedCutoff: params.test.expectedCutoff ?? 0,
        benchmarkAvgScore: params.test.benchmarkAvgScore,
        benchmarkTopperScore: params.test.benchmarkTopperScore,
        questions: params.fallbackQuestions.map((q) => ({
          id: q.id,
          topic: q.topic,
          questionType: q.questionType,
          passageOrSetData: q.passageOrSetData,
          statements: q.statements,
          prompt: q.prompt,
          options: q.options,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
          shortcutTip: q.shortcutTip,
          difficulty: q.difficulty,
          pyqTag: q.pyqTag,
        })),
      },
    }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Unable to grade test submission.');
  }

  return (await res.json()) as GradedResult;
}

export async function saveTestAttemptAndScore(params: {
  userId: string;
  test: MockTest;
  examName: string;
  mode: ExamMode;
  result: GradedResult;
  confidenceTags?: Record<string, 'sure' | 'fifty_fifty' | 'guess'>;
  perQuestionSeconds?: Record<string, number>;
  paperHallMode?: 'cbt' | 'paper_prelims' | 'paper_mains';
  includeInLeaderboard?: boolean;
}): Promise<string> {
  const attemptId = makeUniqueId('att');
  const scoreId = makeUniqueId('scr');
  const shouldPublishLeaderboardScore =
    params.includeInLeaderboard !== false && params.result.rewardsEligible !== false;

  const cleanConfidence: Record<string, 'sure' | 'fifty_fifty' | 'guess'> = {};
  if (params.confidenceTags) {
    Object.entries(params.confidenceTags)
      .slice(0, 150)
      .forEach(([k, v]) => {
        if (v === 'sure' || v === 'fifty_fifty' || v === 'guess') {
          cleanConfidence[k.slice(0, 64)] = v;
        }
      });
  }

  const cleanTimes: Record<string, number> = {};
  if (params.perQuestionSeconds) {
    Object.entries(params.perQuestionSeconds)
      .slice(0, 150)
      .forEach(([k, v]) => {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          cleanTimes[k.slice(0, 64)] = Math.min(7200, Math.floor(v));
        }
      });
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'attempts', attemptId), {
      id: attemptId,
      userId: params.userId,
      testId: params.test.id,
      examId: params.test.examId,
      testTitle: params.test.title.slice(0, LIMITS.testTitleMax),
      examName: params.examName.slice(0, LIMITS.examNameMax),
      mode: params.mode,
      score: params.result.score,
      maxScore: params.result.maxScore,
      correctCount: params.result.correctCount,
      incorrectCount: params.result.incorrectCount,
      skippedCount: params.result.skippedCount,
      accuracyPct: params.result.accuracyPct,
      percentile: params.result.percentile,
      durationSeconds: params.result.durationSeconds,
      status: 'submitted',
      paperHallMode: params.paperHallMode ?? 'cbt',
      confidenceTags: cleanConfidence,
      perQuestionSeconds: cleanTimes,
      completedAt: serverTimestamp(),
    });

    if (shouldPublishLeaderboardScore) {
      batch.set(doc(db, 'test_scores', scoreId), {
        id: scoreId,
        testId: params.test.id,
        userId: params.userId,
        score: params.result.score,
        maxScore: params.result.maxScore,
        isPublicBenchmark: true,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return attemptId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `attempts/${attemptId}`);
    return attemptId;
  }
}

// ============================================================================
// Razorpay / Demo Pass Checkout & Atomic Firestore Pass Activation
// ============================================================================
export interface PaymentConfigResponse {
  razorpayConfigured: boolean;
  keyId: string | null;
}

export async function fetchPaymentConfig(): Promise<PaymentConfigResponse> {
  const res = await fetch('/api/payments/config');
  if (!res.ok) return { razorpayConfigured: false, keyId: null };
  return (await res.json()) as PaymentConfigResponse;
}

export interface CreateOrderResponse {
  mode: 'razorpay' | 'demo' | 'free_coupon';
  orderId: string;
  amount: number;
  currency: string;
  keyId: string | null;
  planId: string;
  planName: string;
  verifiedOriginalInr: number;
  verifiedCouponDiscountInr: number;
  verifiedWalletUsedInr: number;
  verifiedPayableInr: number;
}

export async function createPaymentOrder(
  plan: PassPlan,
  options?: { couponId?: string; useWallet?: boolean }
): Promise<CreateOrderResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/payments/create-order', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      planId: plan.id,
      couponId: options?.couponId || '',
      useWallet: Boolean(options?.useWallet),
    }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not initiate payment order.');
  }
  return (await res.json()) as CreateOrderResponse;
}

export async function verifyPaymentOrder(payload: {
  mode: 'razorpay' | 'demo' | 'free_coupon';
  orderId: string;
  paymentId?: string;
  signature?: string;
}): Promise<{
  verified: boolean;
  provider: 'razorpay' | 'demo' | 'free_coupon';
  orderId: string;
  paymentId: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/payments/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Payment verification failed.');
  }
  return (await res.json()) as {
    verified: boolean;
    provider: 'razorpay' | 'demo' | 'free_coupon';
    orderId: string;
    paymentId: string;
  };
}

export async function activatePassInFirestore(params: {
  profile: UserProfile;
  plan: PassPlan;
  provider: 'razorpay' | 'demo' | 'free_coupon';
  orderId: string;
  paymentId: string;
  finalAmountInr?: number;
  coupon?: CouponCode | null;
  couponDiscountInr?: number;
  walletUsedInr?: number;
}): Promise<PassPurchase> {
  const passId = makeUniqueId('pass');
  const nowMs = Date.now();
  const existingExpiryMs = params.profile.validUntil ? params.profile.validUntil.toMillis() : 0;
  const baseMs = existingExpiryMs > nowMs ? existingExpiryMs : nowMs;
  const validUntil = Timestamp.fromMillis(
    baseMs + Math.floor(params.plan.durationDays) * 24 * 60 * 60 * 1000
  );

  const originalAmountInr = Math.floor(params.plan.priceInr);
  const couponDiscountInr = Math.max(0, Math.floor(params.couponDiscountInr ?? 0));
  const walletUsedInr = Math.max(0, Math.floor(params.walletUsedInr ?? 0));
  const amountInr =
    typeof params.finalAmountInr === 'number'
      ? Math.max(0, Math.min(originalAmountInr, Math.floor(params.finalAmountInr)))
      : Math.max(0, originalAmountInr - couponDiscountInr - walletUsedInr);

  const hasVerifiedCoupon = Boolean(params.coupon && couponDiscountInr > 0);
  const planAllowedCategories: ExamCategory[] = Array.isArray(params.plan.allowedCategories)
    ? params.plan.allowedCategories
    : [];
  const planScopeLabel = (
    params.plan.scopeLabel ||
    (planAllowedCategories.length === 0 ? 'All Competitive Exams' : planAllowedCategories.join(', '))
  ).slice(0, 80);

  const isExistingPassStillActive = existingExpiryMs > nowMs;
  const existingCategories =
    isExistingPassStillActive && Array.isArray(params.profile.enrolledCategories)
      ? params.profile.enrolledCategories
      : [];
  const nextHasAllAccess =
    planAllowedCategories.length === 0
      ? true
      : Boolean(isExistingPassStillActive && params.profile.hasAllAccessPass === true);
  const nextEnrolledCategories: ExamCategory[] = Array.from(
    new Set([...existingCategories, ...planAllowedCategories])
  );

  const passDoc: Record<string, unknown> = {
    id: passId,
    userId: params.profile.uid,
    userEmail: (params.profile.email || params.profile.phone || '').slice(0, 200),
    planId: params.plan.id,
    planName: params.plan.name.slice(0, 100),
    allowedCategories: planAllowedCategories,
    scopeLabel: planScopeLabel,
    amountInr,
    originalAmountInr,
    couponDiscountInr,
    walletUsedInr,
    durationDays: Math.floor(params.plan.durationDays),
    paymentProvider: params.provider,
    razorpayOrderId: params.orderId.slice(0, 128),
    razorpayPaymentId: params.paymentId.slice(0, 128),
    status: 'active' as const,
    purchasedAt: serverTimestamp(),
    validUntil,
  };

  if (hasVerifiedCoupon && params.coupon) {
    passDoc.couponId = params.coupon.id.slice(0, 128);
    passDoc.couponCode = params.coupon.code.trim().toUpperCase().slice(0, 40);
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'passes', passId), passDoc);

    const userUpdates: Record<string, unknown> = {
      activePassPlanId: params.plan.id,
      activePassName: params.plan.name.slice(0, 100),
      validUntil,
      lastPassId: passId,
      enrolledCategories: nextEnrolledCategories,
      hasAllAccessPass: nextHasAllAccess,
      updatedAt: serverTimestamp(),
    };
    if (walletUsedInr > 0) {
      userUpdates.walletSpentInr = increment(walletUsedInr);
    }
    batch.update(doc(db, 'users', params.profile.uid), userUpdates);

    if (hasVerifiedCoupon && params.coupon) {
      batch.update(doc(db, 'coupons', params.coupon.id), {
        usedCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();

    return {
      id: passId,
      userId: params.profile.uid,
      userEmail: (params.profile.email || params.profile.phone || '').slice(0, 200),
      planId: params.plan.id,
      planName: params.plan.name.slice(0, 100),
      allowedCategories: planAllowedCategories,
      scopeLabel: planScopeLabel,
      amountInr,
      originalAmountInr,
      couponId: hasVerifiedCoupon && params.coupon ? params.coupon.id : undefined,
      couponCode: hasVerifiedCoupon && params.coupon ? params.coupon.code : undefined,
      couponDiscountInr,
      walletUsedInr,
      durationDays: Math.floor(params.plan.durationDays),
      paymentProvider: params.provider,
      razorpayOrderId: params.orderId.slice(0, 128),
      razorpayPaymentId: params.paymentId.slice(0, 128),
      status: 'active',
      purchasedAt: Timestamp.fromMillis(nowMs),
      validUntil,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `passes/${passId}`);
  }
}

export function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as unknown as Record<string, unknown>).Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

// ============================================================================
// Admin CRUD: Site Settings, Pass Plans, Exams, Subjects, Tests, Questions, Users
// ============================================================================
export async function saveSiteSettings(settings: Omit<SiteSettings, 'updatedAt'>): Promise<void> {
  const cleanFaqs: ChatbotFaqItem[] = (settings.chatbotFaqs ?? DEFAULT_CHATBOT_FAQS)
    .slice(0, 40)
    .map((item, idx) => ({
      id: (item.id || `faq_${idx + 1}`).trim().slice(0, 80),
      question: item.question.trim().slice(0, 220),
      keywords: Array.isArray(item.keywords)
        ? item.keywords
            .map((k) => String(k).trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 10)
        : [],
      answer: (item.answer || '').trim().slice(0, 1500),
      isActive: Boolean(item.isActive),
    }))
    .filter((item) => item.question.length >= 2);

  const safeInt = (val: unknown, fallback: number, min: number, max: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.floor(n)));
  };

  const cleanSiteTitle = (settings.siteTitle || '').trim().slice(0, LIMITS.siteTitleMax);
  const safeSiteTitle =
    cleanSiteTitle.length >= LIMITS.siteTitleMin ? cleanSiteTitle : DEFAULT_SITE_SETTINGS.siteTitle;

  const cleanHeroHeadline = (settings.heroHeadline || '').trim().slice(0, LIMITS.heroHeadlineMax);
  const safeHeroHeadline =
    cleanHeroHeadline.length >= LIMITS.heroHeadlineMin
      ? cleanHeroHeadline
      : DEFAULT_SITE_SETTINGS.heroHeadline;

  const cleanHeroSubtitle = (settings.heroSubtitle || '').trim().slice(0, LIMITS.heroSubtitleMax);
  const safeHeroSubtitle =
    cleanHeroSubtitle.length >= LIMITS.heroSubtitleMin
      ? cleanHeroSubtitle
      : DEFAULT_SITE_SETTINGS.heroSubtitle;

  try {
    await setDoc(doc(db, 'site_settings', 'global'), {
      siteTitle: safeSiteTitle,
      domain: (settings.domain || 'scorevault.in').trim().slice(0, 100),
      heroKicker: (
        settings.heroKicker ??
        DEFAULT_SITE_SETTINGS.heroKicker ??
        'Guided Coaching for All Competitive Exams'
      )
        .trim()
        .slice(0, 100),
      heroHeadline: safeHeroHeadline,
      heroSubtitle: safeHeroSubtitle,
      heroCtaLabel: (settings.heroCtaLabel ?? DEFAULT_SITE_SETTINGS.heroCtaLabel ?? 'Explore Exams')
        .trim()
        .slice(0, 48),
      heroCtaNote: (
        settings.heroCtaNote ??
        DEFAULT_SITE_SETTINGS.heroCtaNote ??
        'Step inside to browse exams, sections, and tests'
      )
        .trim()
        .slice(0, 140),
      footerDisclaimer: (
        settings.footerDisclaimer ??
        DEFAULT_SITE_SETTINGS.footerDisclaimer ??
        'Independent UPSC CBT exam preparation & mock test platform. Not affiliated with UPSC or any government body.'
      )
        .trim()
        .slice(0, 300),
      announcementText: (settings.announcementText || '').trim().slice(0, LIMITS.announcementMax),
      showAnnouncement: Boolean(settings.showAnnouncement),
      freeTrialLimit: safeInt(settings.freeTrialLimit, DEFAULT_SITE_SETTINGS.freeTrialLimit, 0, 50),
      maintenanceMode: Boolean(settings.maintenanceMode),
      dailyQuizEnabled: false,
      dailyQuizTestId: '',
      dailyQuizTitle: '',
      dailyQuizSubtitle: '',
      calendarEnabled: settings.calendarEnabled !== false,
      leaderboardEnabled: settings.leaderboardEnabled !== false,
      passesEnabled: settings.passesEnabled !== false,
      doubtSolverEnabled: false,
      chatbotEnabled: false,
      chatbotWelcome: '',
      supportPhone: '',
      supportEmail: (settings.supportEmail ?? DEFAULT_SITE_SETTINGS.supportEmail ?? 'scorevault47@gmail.com')
        .trim()
        .slice(0, 120),
      supportHours: (settings.supportHours ?? DEFAULT_SITE_SETTINGS.supportHours ?? '')
        .trim()
        .slice(0, 120),
      chatbotFaqs: cleanFaqs,
      referralEnabled: settings.referralEnabled !== false,
      referralReferrerRewardInr: safeInt(
        settings.referralReferrerRewardInr,
        DEFAULT_SITE_SETTINGS.referralReferrerRewardInr ?? 30,
        0,
        5000
      ),
      referralFriendRewardInr: safeInt(
        settings.referralFriendRewardInr,
        DEFAULT_SITE_SETTINGS.referralFriendRewardInr ?? 20,
        0,
        5000
      ),
      referralShareMessage: (
        settings.referralShareMessage ??
        DEFAULT_SITE_SETTINGS.referralShareMessage ??
        ''
      )
        .trim()
        .slice(0, 260),
      gamificationEnabled: settings.gamificationEnabled !== false,
      trackMoverStyle: (
        ['vault_cruiser', 'scholar_rocket', 'golden_compass', 'phoenix_glider'] as const
      ).includes(settings.trackMoverStyle ?? 'vault_cruiser')
        ? settings.trackMoverStyle ?? 'vault_cruiser'
        : 'vault_cruiser',
      trackTitle: (settings.trackTitle ?? DEFAULT_SITE_SETTINGS.trackTitle ?? 'Officer Rank Circuit')
        .trim()
        .slice(0, 80),
      pointsPerTestCompletion: safeInt(settings.pointsPerTestCompletion, 100, 0, 2000),
      pointsPassBonus: safeInt(settings.pointsPassBonus, 60, 0, 2000),
      pointsPerCorrectAnswer: safeInt(settings.pointsPerCorrectAnswer, 5, 0, 100),
      minPassPercentage: safeInt(settings.minPassPercentage, 40, 10, 95),
      advanceWithoutPassing: settings.advanceWithoutPassing !== false,
      pointsPerLevel: safeInt(settings.pointsPerLevel, 150, 50, 5000),
      totalTrackLevels: safeInt(settings.totalTrackLevels, 10, 5, 20),
      pointsToCashEnabled: false,
      pointsPerCashUnit: safeInt(settings.pointsPerCashUnit, 100, 10, 10000),
      rupeesPerCashUnit: safeInt(settings.rupeesPerCashUnit, 10, 1, 1000),
      minPointsToConvert: safeInt(settings.minPointsToConvert, 100, 10, 50000),
      maxMonthlyCashoutInr: safeInt(settings.maxMonthlyCashoutInr, 1000, 10, 50000),
      requireMicPrePrompt: settings.requireMicPrePrompt !== false,
      voiceInputEnabled: settings.voiceInputEnabled !== false,
      allowAdminsViewUserLocations: Boolean(settings.allowAdminsViewUserLocations),
      freeSampleEnabled: settings.freeSampleEnabled !== false,
      freeSampleTestId: (settings.freeSampleTestId || '').trim().slice(0, 128),
      freeSampleTitle: (
        settings.freeSampleTitle ??
        DEFAULT_SITE_SETTINGS.freeSampleTitle ??
        'Free Sample Full-Length Mock Test'
      )
        .trim()
        .slice(0, 140),
      freeSampleSubtitle: (
        settings.freeSampleSubtitle ??
        DEFAULT_SITE_SETTINGS.freeSampleSubtitle ??
        ''
      )
        .trim()
        .slice(0, 320),
      monthlyFreeMockEnabled: settings.monthlyFreeMockEnabled !== false,
      monthlyFreeMockStatus: (['scheduled', 'live', 'archived'] as const).includes(
        settings.monthlyFreeMockStatus ?? 'scheduled'
      )
        ? settings.monthlyFreeMockStatus ?? 'scheduled'
        : 'scheduled',
      monthlyFreeMockTestId: (settings.monthlyFreeMockTestId || '').trim().slice(0, 128),
      monthlyFreeMockExamName: (
        settings.monthlyFreeMockExamName ??
        DEFAULT_SITE_SETTINGS.monthlyFreeMockExamName ??
        'SBI & IBPS Banking Combined Prelims'
      )
        .trim()
        .slice(0, 140),
      monthlyFreeMockTitle: (
        settings.monthlyFreeMockTitle ??
        DEFAULT_SITE_SETTINGS.monthlyFreeMockTitle ??
        'Monthly Free All-India Live Mock Test'
      )
        .trim()
        .slice(0, 140),
      monthlyFreeMockOpenAt: (settings.monthlyFreeMockOpenAt || '').trim().slice(0, 40),
      monthlyFreeMockCloseAt: (settings.monthlyFreeMockCloseAt || '').trim().slice(0, 40),
      monthlyFreeMockResultsVisible: settings.monthlyFreeMockResultsVisible !== false,
      businessBrandName: (
        settings.businessBrandName ??
        DEFAULT_SITE_SETTINGS.businessBrandName ??
        'SCORE VAULT'
      )
        .trim()
        .slice(0, 80),
      businessProprietor: (
        settings.businessProprietor ??
        DEFAULT_SITE_SETTINGS.businessProprietor ??
        'Varijakshi K'
      )
        .trim()
        .slice(0, 80),
      businessUdyamNumber: (
        settings.businessUdyamNumber ??
        DEFAULT_SITE_SETTINGS.businessUdyamNumber ??
        'UDYAM-KR-24-0085814'
      )
        .trim()
        .slice(0, 60),
      businessAddress: (
        settings.businessAddress ??
        DEFAULT_SITE_SETTINGS.businessAddress ??
        ''
      )
        .trim()
        .slice(0, 320),
      paymentGatewayStatus: (['active', 'test_mode', 'maintenance'] as const).includes(
        settings.paymentGatewayStatus ?? 'active'
      )
        ? settings.paymentGatewayStatus ?? 'active'
        : 'active',
      policyTermsNote: (settings.policyTermsNote || '').trim().slice(0, 2000),
      policyPrivacyNote: (settings.policyPrivacyNote || '').trim().slice(0, 2000),
      policyRefundNote: (settings.policyRefundNote || '').trim().slice(0, 2000),
      manualQrModeEnabled: Boolean(settings.manualQrModeEnabled),
      manualQrImageDataUrl: (settings.manualQrImageDataUrl || '').trim().slice(0, 350000),
      manualQrPayeeName: (
        settings.manualQrPayeeName ??
        DEFAULT_SITE_SETTINGS.manualQrPayeeName ??
        ''
      )
        .trim()
        .slice(0, 100),
      manualQrUpiId: (settings.manualQrUpiId || '').trim().slice(0, 100),
      showSidebarFeedbackButton: settings.showSidebarFeedbackButton !== false,
      updatedAt: serverTimestamp(),
    });
    void logAdminActivity({
      action: 'Updated site & gamification settings',
      category: 'manage_appearance',
      targetLabel: settings.siteTitle || 'Global Settings',
      details: `Refer & Earn: ₹${settings.referralReferrerRewardInr ?? 30} / ₹${settings.referralFriendRewardInr ?? 20}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'site_settings/global');
  }
}

export async function upsertPassPlan(
  plan: Omit<PassPlan, 'id' | 'updatedAt'> & { id?: string }
): Promise<string> {
  const isNew = !plan.id;
  const planId = plan.id?.trim() || makeSlugId(plan.name, 'plan');
  const highlights = plan.highlights
    .map((h) => h.trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 8);
  const allowedCategories: ExamCategory[] = Array.isArray(plan.allowedCategories)
    ? Array.from(new Set(plan.allowedCategories))
    : [];
  const scopeLabel = (plan.scopeLabel || '').trim().slice(0, 80);
  try {
    await setDoc(doc(db, 'pass_plans', planId), {
      id: planId,
      name: plan.name.trim().slice(0, LIMITS.planNameMax),
      description: plan.description.trim().slice(0, LIMITS.planDescMax),
      priceInr: Math.max(1, Math.min(100000, Math.floor(plan.priceInr))),
      durationDays: Math.max(1, Math.min(3650, Math.floor(plan.durationDays))),
      allowedCategories,
      scopeLabel,
      isActive: Boolean(plan.isActive),
      isPopular: Boolean(plan.isPopular),
      sortOrder: Math.max(0, Math.min(1000, Math.floor(plan.sortOrder))),
      highlights: highlights.length > 0 ? highlights : ['Unlimited mock tests across all exams'],
      updatedAt: serverTimestamp(),
    });
    void logAdminActivity({
      action: isNew ? 'Created pass plan' : 'Updated pass plan',
      category: 'manage_plans',
      targetLabel: plan.name,
      details: `₹${Math.floor(plan.priceInr)} · ${Math.floor(plan.durationDays)} days · ${allowedCategories.length === 0 ? 'All Exams' : allowedCategories.join(', ')}`,
    });
    return planId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `pass_plans/${planId}`);
  }
}

export async function deletePassPlan(planId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pass_plans', planId));
    void logAdminActivity({
      action: 'Deleted pass plan',
      category: 'manage_plans',
      targetLabel: planId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pass_plans/${planId}`);
  }
}

export async function upsertExam(
  input: Omit<Exam, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    parentId?: string;
    nodeType?: ExamNodeType;
    category?: ExamCategory;
  }
): Promise<string> {
  const isNew = !input.id;
  const examId = input.id || makeSlugId(input.shortCode || input.name, 'exam');
  const safeParentId =
    input.parentId && input.parentId.trim() !== examId ? input.parentId.trim().slice(0, 128) : '';
  const safeNodeType: ExamNodeType = input.nodeType || (safeParentId ? 'exam' : 'category');
  const safeCategory: ExamCategory = input.category || 'banking';
  try {
    if (isNew) {
      await setDoc(doc(db, 'exams', examId), {
        id: examId,
        parentId: safeParentId,
        nodeType: safeNodeType,
        name: input.name.trim().slice(0, LIMITS.examNameMax),
        shortCode: input.shortCode.trim().toUpperCase().slice(0, LIMITS.examCodeMax),
        description: input.description.trim().slice(0, LIMITS.examDescMax),
        badgeText: input.badgeText.trim().slice(0, 40),
        coverKey: input.coverKey || 'economics_finance',
        category: safeCategory,
        isActive: Boolean(input.isActive),
        sortOrder: Math.max(0, Math.min(1000, Math.floor(input.sortOrder))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'exams', examId), {
        parentId: safeParentId,
        nodeType: safeNodeType,
        name: input.name.trim().slice(0, LIMITS.examNameMax),
        shortCode: input.shortCode.trim().toUpperCase().slice(0, LIMITS.examCodeMax),
        description: input.description.trim().slice(0, LIMITS.examDescMax),
        badgeText: input.badgeText.trim().slice(0, 40),
        coverKey: input.coverKey || 'economics_finance',
        category: safeCategory,
        isActive: Boolean(input.isActive),
        sortOrder: Math.max(0, Math.min(1000, Math.floor(input.sortOrder))),
        updatedAt: serverTimestamp(),
      });
    }
    void logAdminActivity({
      action: isNew ? 'Created exam node' : 'Updated exam node',
      category: 'manage_curriculum',
      targetLabel: input.name,
      details: `${safeNodeType} (${input.shortCode.toUpperCase()})`,
    });
    return examId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `exams/${examId}`);
  }
}

export async function deleteExam(examId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'exams', examId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `exams/${examId}`);
  }
}

/**
 * Deletes an exam node along with all descendant sub-exams, subjects, tests, and questions.
 */
export async function deleteExamCascade(
  examId: string,
  allExams: Exam[],
  allSubjects: Subject[],
  allTests: MockTest[]
): Promise<void> {
  const toDeleteExamIds = new Set<string>([examId]);
  const queue = [examId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const ex of allExams) {
      if ((ex.parentId || '') === curr && !toDeleteExamIds.has(ex.id)) {
        toDeleteExamIds.add(ex.id);
        queue.push(ex.id);
      }
    }
  }

  const testsToRemove = allTests.filter((t) => toDeleteExamIds.has(t.examId));
  const subjectsToRemove = allSubjects.filter((s) => toDeleteExamIds.has(s.examId));

  try {
    // Delete questions first while parent tests still exist
    for (const test of testsToRemove) {
      const qSnap = await getDocs(collection(db, 'tests', test.id, 'questions'));
      if (!qSnap.empty) {
        const qBatch = writeBatch(db);
        qSnap.docs.forEach((d) => qBatch.delete(d.ref));
        await qBatch.commit();
      }
    }

    const batch = writeBatch(db);
    testsToRemove.forEach((t) => batch.delete(doc(db, 'tests', t.id)));
    subjectsToRemove.forEach((s) => batch.delete(doc(db, 'subjects', s.id)));
    toDeleteExamIds.forEach((id) => batch.delete(doc(db, 'exams', id)));
    await batch.commit();
    void logAdminActivity({
      action: 'Deleted exam hierarchy',
      category: 'manage_curriculum',
      targetLabel: examId,
      details: `Removed ${toDeleteExamIds.size} exam node(s) & ${testsToRemove.length} test(s)`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `exams/${examId}/cascade`);
  }
}

export async function upsertSubject(
  input: Omit<Subject, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<string> {
  const isNew = !input.id;
  const subjectId = input.id || makeSlugId(`${input.examId}_${input.name}`, 'sub');
  try {
    if (isNew) {
      await setDoc(doc(db, 'subjects', subjectId), {
        id: subjectId,
        examId: input.examId || 'global',
        name: input.name.trim().slice(0, LIMITS.subjectNameMax),
        description: input.description.trim().slice(0, 260),
        sortOrder: Math.max(0, Math.min(1000, Math.floor(input.sortOrder))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'subjects', subjectId), {
        examId: input.examId || 'global',
        name: input.name.trim().slice(0, LIMITS.subjectNameMax),
        description: input.description.trim().slice(0, 260),
        sortOrder: Math.max(0, Math.min(1000, Math.floor(input.sortOrder))),
        updatedAt: serverTimestamp(),
      });
    }
    return subjectId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subjects/${subjectId}`);
  }
}

export async function deleteSubject(subjectId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'subjects', subjectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `subjects/${subjectId}`);
  }
}

export interface UpsertTestInput {
  id?: string;
  examId: string;
  subjectId: string;
  title: string;
  description: string;
  testType: TestType;
  sectionLabel: string;
  topicLabel?: string;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  questionCount?: number;
  isFreeSample: boolean;
  freePreviewCount?: number;
  isDailyDose?: boolean;
  isPublished: boolean;
  allowSectionSwitching?: boolean;
  xpReward?: number;
  expectedCutoff?: number;
  sectionalTimers?: SectionTimerConfig[];
  benchmarkAvgScore: number;
  benchmarkTopperScore: number;
}

export async function upsertTest(input: UpsertTestInput): Promise<string> {
  const isNew = !input.id;
  const testId = input.id || makeSlugId(input.title, 'test');

  const cleanTimers = (input.sectionalTimers || [])
    .filter((s) => s.section.trim().length > 0 && Number(s.durationMinutes) > 0)
    .slice(0, 12)
    .map((s) => ({
      section: s.section.trim().slice(0, 48),
      durationMinutes: Math.max(1, Math.min(180, Math.floor(Number(s.durationMinutes)))),
    }));

  const isFullyFree = Boolean(input.isFreeSample || input.isDailyDose);
  const freePreviewCount = isFullyFree
    ? 0
    : Math.max(0, Math.min(100, Math.floor(Number(input.freePreviewCount ?? 0))));

  const payload = {
    examId: input.examId,
    subjectId: input.subjectId || '',
    title: input.title.trim().slice(0, LIMITS.testTitleMax),
    description: input.description.trim().slice(0, LIMITS.testDescMax),
    testType: input.testType,
    sectionLabel: input.sectionLabel.trim().slice(0, 80),
    topicLabel: (input.topicLabel || '').trim().slice(0, 100),
    durationMinutes: Math.max(1, Math.min(360, Math.floor(input.durationMinutes))),
    positiveMarks: Math.max(0.25, Math.min(100, Number(input.positiveMarks) || 1)),
    negativeMarks: Math.max(0, Math.min(100, Number(input.negativeMarks) || 0)),
    isFreeSample: isFullyFree,
    freePreviewCount,
    isDailyDose: Boolean(input.isDailyDose),
    isPublished: Boolean(input.isPublished),
    allowSectionSwitching: input.allowSectionSwitching !== false,
    xpReward: Math.max(0, Math.min(5000, Math.floor(Number(input.xpReward ?? 150)))),
    expectedCutoff: Math.max(0, Math.min(10000, Number(input.expectedCutoff) || 0)),
    sectionalTimers: cleanTimers,
    benchmarkAvgScore: Math.max(0, Math.min(10000, Number(input.benchmarkAvgScore) || 0)),
    benchmarkTopperScore: Math.max(0, Math.min(10000, Number(input.benchmarkTopperScore) || 0)),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'tests', testId), {
        id: testId,
        ...payload,
        questionCount: Math.max(0, Math.floor(input.questionCount ?? 0)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const batch = writeBatch(db);
      batch.update(doc(db, 'tests', testId), {
        ...payload,
        updatedAt: serverTimestamp(),
      });

      // Keep child questions' isFreeSample flag synchronized with test Free/Paid + freePreviewCount setting
      const existingQs = await getDocs(collection(db, 'tests', testId, 'questions'));
      const sortedDocs = [...existingQs.docs].sort(
        (a, b) =>
          ((a.data() as TestQuestion).orderIndex ?? 0) -
          ((b.data() as TestQuestion).orderIndex ?? 0)
      );
      sortedDocs.forEach((qDoc, idx) => {
        const qData = qDoc.data() as TestQuestion;
        const shouldBeFree = isFullyFree || idx < freePreviewCount;
        if (qData.isFreeSample !== shouldBeFree || qData.examId !== payload.examId) {
          batch.update(qDoc.ref, {
            isFreeSample: shouldBeFree,
            examId: payload.examId,
            subjectId: payload.subjectId,
            updatedAt: serverTimestamp(),
          });
        }
      });

      await batch.commit();
    }
    void logAdminActivity({
      action: isNew ? 'Created mock test' : 'Updated mock test',
      category: 'manage_curriculum',
      targetLabel: payload.title,
      details: isFullyFree
        ? 'Free Sample Test'
        : freePreviewCount > 0
        ? `Paid Test · ${freePreviewCount} free preview Q(s)`
        : 'Paid Pass-Only Test',
    });
    return testId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tests/${testId}`);
  }
}

/**
 * Updates how many initial questions on a paid test are unlocked for free attempts.
 * Remaining questions stay locked on the server & client until the user buys a Pass.
 * Usable by admins with either `manage_curriculum` or `manage_questions` permission.
 */
export async function updateTestFreePreviewCount(
  test: MockTest,
  nextCount: number
): Promise<number> {
  const safeCount = test.isFreeSample
    ? 0
    : Math.max(0, Math.min(100, Math.floor(Number(nextCount) || 0)));

  try {
    const qSnap = await getDocs(collection(db, 'tests', test.id, 'questions'));
    const sortedDocs = [...qSnap.docs].sort(
      (a, b) =>
        ((a.data() as TestQuestion).orderIndex ?? 0) -
        ((b.data() as TestQuestion).orderIndex ?? 0)
    );

    const batch = writeBatch(db);
    batch.update(doc(db, 'tests', test.id), {
      freePreviewCount: safeCount,
      updatedAt: serverTimestamp(),
    });

    sortedDocs.forEach((qDoc, idx) => {
      const qData = qDoc.data() as TestQuestion;
      const shouldBeFree = Boolean(test.isFreeSample || idx < safeCount);
      if (qData.isFreeSample !== shouldBeFree) {
        batch.update(qDoc.ref, {
          isFreeSample: shouldBeFree,
          updatedAt: serverTimestamp(),
        });
      }
    });

    await batch.commit();
    void logAdminActivity({
      action: 'Updated free preview limit',
      category: 'manage_questions',
      targetLabel: test.title,
      details:
        safeCount === 0
          ? 'Locked all questions (Pass required)'
          : `First ${safeCount} question(s) free · remaining locked until Pass`,
    });
    return safeCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tests/${test.id}/freePreviewCount`);
  }
}

export async function duplicateTest(source: MockTest): Promise<string> {
  const newTestId = makeSlugId(`${source.title}_copy`, 'test');
  const previewCount = source.isFreeSample ? 0 : Math.max(0, Math.floor(source.freePreviewCount ?? 0));
  try {
    const questionsSnap = await getDocs(collection(db, 'tests', source.id, 'questions'));
    const sortedDocs = [...questionsSnap.docs].sort(
      (a, b) =>
        ((a.data() as TestQuestion).orderIndex ?? 0) -
        ((b.data() as TestQuestion).orderIndex ?? 0)
    );
    const batch = writeBatch(db);

    batch.set(doc(db, 'tests', newTestId), {
      id: newTestId,
      examId: source.examId,
      subjectId: source.subjectId,
      title: `${source.title} (Copy)`.slice(0, LIMITS.testTitleMax),
      description: source.description,
      testType: source.testType,
      sectionLabel: source.sectionLabel,
      topicLabel: source.topicLabel || '',
      durationMinutes: source.durationMinutes,
      positiveMarks: source.positiveMarks,
      negativeMarks: source.negativeMarks,
      questionCount: sortedDocs.length,
      isFreeSample: source.isFreeSample,
      freePreviewCount: previewCount,
      isDailyDose: Boolean(source.isDailyDose),
      isPublished: false,
      expectedCutoff: source.expectedCutoff ?? 0,
      sectionalTimers: source.sectionalTimers ?? [],
      benchmarkAvgScore: source.benchmarkAvgScore,
      benchmarkTopperScore: source.benchmarkTopperScore,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    sortedDocs.forEach((qDoc, idx) => {
      const q = qDoc.data() as TestQuestion;
      const newQId = makeUniqueId('q');
      batch.set(doc(db, 'tests', newTestId, 'questions', newQId), {
        id: newQId,
        testId: newTestId,
        examId: source.examId,
        subjectId: source.subjectId,
        topic: q.topic,
        prompt: q.prompt,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        orderIndex: idx,
        isFreeSample: Boolean(source.isFreeSample || idx < previewCount),
        isPublished: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();
    void logAdminActivity({
      action: 'Duplicated mock test',
      category: 'manage_curriculum',
      targetLabel: `${source.title} (Copy)`,
    });
    return newTestId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tests/${newTestId}`);
  }
}

export async function deleteTestWithQuestions(testId: string): Promise<void> {
  try {
    const qSnap = await getDocs(collection(db, 'tests', testId, 'questions'));
    const batch = writeBatch(db);
    qSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'tests', testId));
    await batch.commit();
    void logAdminActivity({
      action: 'Deleted mock test',
      category: 'manage_curriculum',
      targetLabel: testId,
      details: `Removed ${qSnap.size} question(s)`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tests/${testId}`);
  }
}

export async function bulkUpdateTestPublish(
  testIds: string[],
  isPublished: boolean
): Promise<void> {
  if (testIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    testIds.forEach((id) => {
      batch.update(doc(db, 'tests', id), {
        isPublished,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    void logAdminActivity({
      action: isPublished ? 'Bulk published tests' : 'Bulk unpublished tests',
      category: 'manage_curriculum',
      targetLabel: `${testIds.length} test(s)`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'tests/bulk');
  }
}

export interface QuestionFormInput {
  topic: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

export async function addQuestionToTest(
  test: MockTest,
  input: QuestionFormInput,
  currentCount: number
): Promise<string> {
  const questionId = makeUniqueId('q');
  const options = input.options.map((o) => o.trim().slice(0, LIMITS.optionMax));
  if (options.some((o) => o.length < 1)) {
    throw new Error('All 4 options are required.');
  }

  const previewLimit = Math.max(0, Math.floor(test.freePreviewCount ?? 0));
  const safeOrderIdx = Math.max(0, Math.min(1000, Math.floor(currentCount)));
  const isFreeQuestion = Boolean(test.isFreeSample || safeOrderIdx < previewLimit);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tests', test.id, 'questions', questionId), {
      id: questionId,
      testId: test.id,
      examId: test.examId,
      subjectId: test.subjectId || '',
      topic: input.topic.trim().slice(0, LIMITS.topicMax) || 'General',
      prompt: input.prompt.trim().slice(0, LIMITS.promptMax),
      options,
      correctIndex: Math.max(0, Math.min(3, Math.floor(input.correctIndex))),
      explanation: input.explanation.trim().slice(0, LIMITS.explanationMax),
      orderIndex: safeOrderIdx,
      isFreeSample: isFreeQuestion,
      isPublished: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'tests', test.id), {
      questionCount: Math.min(500, Math.floor(currentCount + 1)),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    void logAdminActivity({
      action: 'Added question',
      category: 'manage_questions',
      targetLabel: test.title,
      details: input.topic || 'General',
    });
    return questionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tests/${test.id}/questions/${questionId}`);
  }
}

export async function updateQuestionInTest(
  test: MockTest,
  questionId: string,
  input: QuestionFormInput
): Promise<void> {
  const options = input.options.map((o) => o.trim().slice(0, LIMITS.optionMax));
  try {
    await updateDoc(doc(db, 'tests', test.id, 'questions', questionId), {
      examId: test.examId,
      subjectId: test.subjectId || '',
      topic: input.topic.trim().slice(0, LIMITS.topicMax) || 'General',
      prompt: input.prompt.trim().slice(0, LIMITS.promptMax),
      options,
      correctIndex: Math.max(0, Math.min(3, Math.floor(input.correctIndex))),
      explanation: input.explanation.trim().slice(0, LIMITS.explanationMax),
      updatedAt: serverTimestamp(),
    });
    void logAdminActivity({
      action: 'Edited question',
      category: 'manage_questions',
      targetLabel: test.title,
      details: input.topic || questionId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tests/${test.id}/questions/${questionId}`);
  }
}

export async function deleteQuestionFromTest(
  test: MockTest,
  questionId: string,
  currentCount: number
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'tests', test.id, 'questions', questionId));
    batch.update(doc(db, 'tests', test.id), {
      questionCount: Math.max(0, Math.floor(currentCount - 1)),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    void logAdminActivity({
      action: 'Deleted question',
      category: 'manage_questions',
      targetLabel: test.title,
      details: questionId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tests/${test.id}/questions/${questionId}`);
  }
}

export interface ParsedCsvQuestionRow {
  testId: string;
  topic: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  rowNumber: number;
  error?: string;
}

export function parseQuestionsCsv(
  csvText: string,
  validTestIds: Set<string>,
  fallbackTestId?: string
): ParsedCsvQuestionRow[] {
  const rows: string[][] = [];
  let current: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    const next = csvText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      current.push(field.trim());
      field = '';
    } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
      if (ch === '\r') i += 1;
      current.push(field.trim());
      if (current.some((cell) => cell.length > 0)) {
        rows.push(current);
      }
      current = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || current.length > 0) {
    current.push(field.trim());
    if (current.some((cell) => cell.length > 0)) rows.push(current);
  }

  if (rows.length === 0) return [];

  const firstLower = rows[0].map((c) => c.toLowerCase());
  const startIndex = firstLower.includes('prompt') || firstLower.includes('testid') ? 1 : 0;

  return rows.slice(startIndex).map((cols, idx) => {
    const rowNumber = startIndex + idx + 1;
    const rawTestId = (cols[0] || fallbackTestId || '').trim();
    const topic = (cols[1] || 'General').trim();
    const prompt = (cols[2] || '').trim();
    const optionA = (cols[3] || '').trim();
    const optionB = (cols[4] || '').trim();
    const optionC = (cols[5] || '').trim();
    const optionD = (cols[6] || '').trim();
    const rawCorrect = (cols[7] || '0').trim().toUpperCase();
    const explanation = (cols[8] || '').trim();

    let correctIndex = Number(rawCorrect);
    if (rawCorrect === 'A') correctIndex = 0;
    else if (rawCorrect === 'B') correctIndex = 1;
    else if (rawCorrect === 'C') correctIndex = 2;
    else if (rawCorrect === 'D') correctIndex = 3;

    let error: string | undefined;
    if (!rawTestId || !validTestIds.has(rawTestId)) {
      error = `Unknown testId "${rawTestId || '(blank)'}"`;
    } else if (prompt.length < LIMITS.promptMin) {
      error = 'Prompt must be at least 5 characters';
    } else if (!optionA || !optionB || !optionC || !optionD) {
      error = 'All 4 options (A–D) are required';
    } else if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
      error = 'correctIndex must be 0, 1, 2, or 3 (or A–D)';
    } else if (explanation.length < LIMITS.explanationMin) {
      error = 'Explanation must be at least 5 characters';
    }

    return {
      testId: rawTestId,
      topic: topic.slice(0, LIMITS.topicMax),
      prompt: prompt.slice(0, LIMITS.promptMax),
      options: [
        optionA.slice(0, LIMITS.optionMax),
        optionB.slice(0, LIMITS.optionMax),
        optionC.slice(0, LIMITS.optionMax),
        optionD.slice(0, LIMITS.optionMax),
      ],
      correctIndex: Number.isInteger(correctIndex) ? correctIndex : 0,
      explanation: explanation.slice(0, LIMITS.explanationMax),
      rowNumber,
      error,
    };
  });
}

export async function bulkImportQuestions(
  rows: ParsedCsvQuestionRow[],
  testsById: Map<string, MockTest>
): Promise<number> {
  const validRows = rows.filter((r) => !r.error && testsById.has(r.testId));
  if (validRows.length === 0) return 0;

  const countsByTest = new Map<string, number>();
  for (const r of validRows) {
    if (!countsByTest.has(r.testId)) {
      const snap = await getDocs(collection(db, 'tests', r.testId, 'questions'));
      countsByTest.set(r.testId, snap.size);
    }
  }

  try {
    const batch = writeBatch(db);
    for (const row of validRows) {
      const test = testsById.get(row.testId)!;
      const currentIdx = countsByTest.get(row.testId) ?? test.questionCount;
      const qId = makeUniqueId('q');

      const previewLimit = Math.max(0, Math.floor(test.freePreviewCount ?? 0));
      batch.set(doc(db, 'tests', test.id, 'questions', qId), {
        id: qId,
        testId: test.id,
        examId: test.examId,
        subjectId: test.subjectId || '',
        topic: row.topic,
        prompt: row.prompt,
        options: row.options,
        correctIndex: row.correctIndex,
        explanation: row.explanation,
        orderIndex: currentIdx,
        isFreeSample: Boolean(test.isFreeSample || currentIdx < previewLimit),
        isPublished: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      countsByTest.set(row.testId, currentIdx + 1);
    }

    for (const [testId, newTotal] of countsByTest.entries()) {
      batch.update(doc(db, 'tests', testId), {
        questionCount: Math.min(500, newTotal),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    void logAdminActivity({
      action: 'Bulk imported questions',
      category: 'manage_questions',
      targetLabel: `${validRows.length} question(s)`,
    });
    return validRows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'tests/csv_import');
  }
}

export async function adminGrantOrExtendPass(params: {
  targetUser: UserProfile;
  planName: string;
  planId: string;
  daysToAdd: number;
}): Promise<void> {
  const passId = makeUniqueId('grant');
  const nowMs = Date.now();
  const currentExpiryMs = params.targetUser.validUntil ? params.targetUser.validUntil.toMillis() : 0;
  const baseMs = currentExpiryMs > nowMs ? currentExpiryMs : nowMs;
  const validUntil = Timestamp.fromMillis(
    baseMs + Math.max(1, Math.floor(params.daysToAdd)) * 24 * 60 * 60 * 1000
  );

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'passes', passId), {
      id: passId,
      userId: params.targetUser.uid,
      userEmail: params.targetUser.email.slice(0, 200),
      planId: params.planId.slice(0, 128),
      planName: params.planName.slice(0, 100),
      amountInr: 0,
      durationDays: Math.max(1, Math.floor(params.daysToAdd)),
      paymentProvider: 'admin_grant',
      razorpayOrderId: '',
      razorpayPaymentId: '',
      status: 'active',
      purchasedAt: serverTimestamp(),
      validUntil,
    });

    batch.update(doc(db, 'users', params.targetUser.uid), {
      activePassPlanId: params.planId.slice(0, 128),
      activePassName: params.planName.slice(0, 100),
      validUntil,
      lastPassId: passId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    void logAdminActivity({
      action: 'Granted / extended pass',
      category: 'manage_users',
      targetLabel: params.targetUser.email,
      details: `${params.planName} (+${Math.floor(params.daysToAdd)} days)`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.targetUser.uid}`);
  }
}

export async function adminRevokeUserPass(targetUser: UserProfile): Promise<void> {
  if (isBootstrapAdminEmail(targetUser.email)) {
    throw new Error('Ultimate Owner (scorevault47@gmail.com) is permanently protected and cannot be modified.');
  }
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      activePassPlanId: '',
      activePassName: '',
      validUntil: null,
      lastPassId: '',
      updatedAt: serverTimestamp(),
    });
    void logAdminActivity({
      action: 'Revoked user pass',
      category: 'manage_users',
      targetLabel: targetUser.email,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function adminCreateUserAccount(params: {
  displayName: string;
  email: string;
  phone?: string;
  notes?: string;
  plan?: PassPlan | null;
  customDays?: number;
}): Promise<string> {
  const uid = makeSlugId(params.email.split('@')[0] || params.displayName, 'usr');
  const nowMs = Date.now();
  const days = params.plan
    ? params.plan.durationDays
    : params.customDays && params.customDays > 0
    ? Math.floor(params.customDays)
    : 0;
  const validUntil = days > 0 ? Timestamp.fromMillis(nowMs + days * 24 * 60 * 60 * 1000) : null;
  const planId = params.plan ? params.plan.id : days > 0 ? `admin_custom_${days}d` : '';
  const planName = params.plan
    ? params.plan.name
    : days > 0
    ? `Admin Pass (${days}-Day)`
    : '';
  const passId = days > 0 ? makeUniqueId('grant') : '';

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid), {
      uid,
      email: params.email.trim().toLowerCase().slice(0, 200),
      displayName: params.displayName.trim().slice(0, 100),
      photoUrl: '',
      phone: (params.phone || '').trim().slice(0, 30),
      notes: (params.notes || '').trim().slice(0, 300),
      activePassPlanId: planId.slice(0, 128),
      activePassName: planName.slice(0, 100),
      validUntil,
      lastPassId: passId.slice(0, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (days > 0 && validUntil && passId) {
      batch.set(doc(db, 'passes', passId), {
        id: passId,
        userId: uid,
        userEmail: params.email.trim().toLowerCase().slice(0, 200),
        planId: planId.slice(0, 128),
        planName: planName.slice(0, 100),
        amountInr: 0,
        durationDays: days,
        paymentProvider: 'admin_grant',
        razorpayOrderId: '',
        razorpayPaymentId: '',
        status: 'active',
        purchasedAt: serverTimestamp(),
        validUntil,
      });
    }

    await batch.commit();
    return uid;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
  }
}

export async function adminUpdateUserAccount(params: {
  targetUser: UserProfile;
  displayName: string;
  email: string;
  phone: string;
  notes: string;
  passMode: 'keep' | 'free' | 'plan' | 'custom_date';
  plan?: PassPlan | null;
  customExpiryIso?: string;
}): Promise<void> {
  if (isBootstrapAdminEmail(params.targetUser.email)) {
    throw new Error('Ultimate Owner (scorevault47@gmail.com) is permanently protected and cannot be edited or removed.');
  }
  const updates: Record<string, unknown> = {
    displayName: params.displayName.trim().slice(0, 100),
    email: params.email.trim().toLowerCase().slice(0, 200),
    phone: params.phone.trim().slice(0, 30),
    notes: params.notes.trim().slice(0, 300),
    updatedAt: serverTimestamp(),
  };

  let newPassDoc: {
    passId: string;
    planId: string;
    planName: string;
    durationDays: number;
    validUntil: Timestamp;
  } | null = null;

  if (params.passMode === 'free') {
    updates.activePassPlanId = '';
    updates.activePassName = '';
    updates.validUntil = null;
    updates.lastPassId = '';
  } else if (params.passMode === 'plan' && params.plan) {
    const passId = makeUniqueId('grant');
    const validUntil = Timestamp.fromMillis(
      Date.now() + Math.max(1, Math.floor(params.plan.durationDays)) * 24 * 60 * 60 * 1000
    );
    updates.activePassPlanId = params.plan.id.slice(0, 128);
    updates.activePassName = params.plan.name.slice(0, 100);
    updates.validUntil = validUntil;
    updates.lastPassId = passId;
    newPassDoc = {
      passId,
      planId: params.plan.id,
      planName: params.plan.name,
      durationDays: Math.max(1, Math.floor(params.plan.durationDays)),
      validUntil,
    };
  } else if (params.passMode === 'custom_date' && params.customExpiryIso) {
    const parsedMs = new Date(`${params.customExpiryIso}T23:59:59`).getTime();
    if (Number.isFinite(parsedMs) && parsedMs > Date.now()) {
      const validUntil = Timestamp.fromMillis(parsedMs);
      const days = Math.max(1, Math.ceil((parsedMs - Date.now()) / (24 * 60 * 60 * 1000)));
      const passId = makeUniqueId('grant');
      const planId = params.targetUser.activePassPlanId || `admin_custom_${days}d`;
      const planName = params.targetUser.activePassName || `Custom Pass (${days}-Day)`;
      updates.activePassPlanId = planId.slice(0, 128);
      updates.activePassName = planName.slice(0, 100);
      updates.validUntil = validUntil;
      updates.lastPassId = passId;
      newPassDoc = {
        passId,
        planId,
        planName,
        durationDays: days,
        validUntil,
      };
    }
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', params.targetUser.uid), updates);
    if (newPassDoc) {
      batch.set(doc(db, 'passes', newPassDoc.passId), {
        id: newPassDoc.passId,
        userId: params.targetUser.uid,
        userEmail: params.email.trim().toLowerCase().slice(0, 200),
        planId: newPassDoc.planId.slice(0, 128),
        planName: newPassDoc.planName.slice(0, 100),
        amountInr: 0,
        durationDays: newPassDoc.durationDays,
        paymentProvider: 'admin_grant',
        razorpayOrderId: '',
        razorpayPaymentId: '',
        status: 'active',
        purchasedAt: serverTimestamp(),
        validUntil: newPassDoc.validUntil,
      });
    }
    await batch.commit();
    void logAdminActivity({
      action: 'Updated user account',
      category: 'manage_users',
      targetLabel: params.email,
      details: `Pass mode: ${params.passMode}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${params.targetUser.uid}`);
  }
}

export async function adminDeleteUserAccount(targetUser: UserProfile): Promise<void> {
  if (isBootstrapAdminEmail(targetUser.email)) {
    throw new Error('Ultimate Owner (scorevault47@gmail.com) is permanently protected and cannot be removed.');
  }
  try {
    await deleteDoc(doc(db, 'users', targetUser.uid));
    void logAdminActivity({
      action: 'Deleted user account',
      category: 'manage_users',
      targetLabel: targetUser.email,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${targetUser.uid}`);
  }
}

// ============================================================================
// Admin Gemini AI Latest-UPSC-Trend Question Generator
// ============================================================================
export async function generateAiQuestions(params: {
  examName: string;
  subjectName: string;
  topic: string;
  count: number;
  difficulty: 'moderate' | 'upsc_prelims' | 'hard';
}): Promise<GeneratedDraftQuestion[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/generate-questions', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'AI question generation failed.');
  }
  const data = (await res.json()) as { questions: GeneratedDraftQuestion[] };
  return data.questions || [];
}

export async function publishGeneratedQuestions(
  test: MockTest,
  drafts: GeneratedDraftQuestion[]
): Promise<number> {
  if (drafts.length === 0) return 0;
  try {
    const existingSnap = await getDocs(collection(db, 'tests', test.id, 'questions'));
    let idx = existingSnap.size;
    const batch = writeBatch(db);

    const previewLimit = Math.max(0, Math.floor(test.freePreviewCount ?? 0));
    for (const q of drafts) {
      const qId = makeUniqueId('aiq');
      batch.set(doc(db, 'tests', test.id, 'questions', qId), {
        id: qId,
        testId: test.id,
        examId: test.examId,
        subjectId: test.subjectId || '',
        topic: (q.topic || 'General').trim().slice(0, LIMITS.topicMax),
        prompt: q.prompt.trim().slice(0, LIMITS.promptMax),
        options: q.options.map((o) => o.trim().slice(0, LIMITS.optionMax)),
        correctIndex: Math.max(0, Math.min(3, Math.floor(q.correctIndex))),
        explanation: q.explanation.trim().slice(0, LIMITS.explanationMax),
        orderIndex: idx,
        isFreeSample: Boolean(test.isFreeSample || test.isDailyDose || idx < previewLimit),
        isPublished: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      idx += 1;
    }

    batch.update(doc(db, 'tests', test.id), {
      questionCount: Math.min(500, idx),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    void logAdminActivity({
      action: 'Published AI questions',
      category: 'manage_questions',
      targetLabel: test.title,
      details: `${drafts.length} AI question(s)`,
    });
    return drafts.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tests/${test.id}/ai_publish`);
  }
}

// ============================================================================
// Coupon Codes: Live Subscriptions, Validation & Admin CRUD
// ============================================================================
export function subscribeToCoupons(
  includeInactive: boolean,
  onData: (coupons: CouponCode[]) => void
): Unsubscribe {
  const ref = includeInactive
    ? query(collection(db, 'coupons'), limit(100))
    : query(collection(db, 'coupons'), where('isActive', '==', true), limit(100));

  return onSnapshot(
    ref,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as CouponCode)
        .sort((a, b) => {
          const at = a.updatedAt?.toMillis() ?? 0;
          const bt = b.updatedAt?.toMillis() ?? 0;
          return bt - at;
        });
      onData(list);
    },
    (error) => {
      console.warn('Coupons subscription notice:', error.message);
      onData([]);
    }
  );
}

export function evaluateCouponForOrder(
  coupon: CouponCode,
  orderAmountInr: number,
  plan?: Pick<PassPlan, 'id' | 'name' | 'allowedCategories'>
): { valid: boolean; discountInr: number; reason?: string } {
  if (!coupon.isActive) {
    return { valid: false, discountInr: 0, reason: 'This coupon is currently paused.' };
  }
  if (coupon.expiresAt && coupon.expiresAt.toMillis() < Date.now()) {
    return { valid: false, discountInr: 0, reason: 'This coupon code has expired.' };
  }
  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, discountInr: 0, reason: 'This coupon has reached its maximum usage limit.' };
  }
  if (plan && !isCouponApplicableToPlan(coupon, plan)) {
    const scopeText = getCouponScopeLabel(coupon);
    return {
      valid: false,
      discountInr: 0,
      reason: `Coupon ${coupon.code} is only valid for ${scopeText}.`,
    };
  }
  if (orderAmountInr < coupon.minOrderInr) {
    return {
      valid: false,
      discountInr: 0,
      reason: `Minimum order of ₹${coupon.minOrderInr} is required for ${coupon.code}.`,
    };
  }

  let discount = 0;
  if (coupon.discountType === 'percent') {
    discount = Math.floor((orderAmountInr * coupon.discountValue) / 100);
    if (coupon.maxDiscountInr > 0) {
      discount = Math.min(discount, coupon.maxDiscountInr);
    }
  } else {
    discount = Math.floor(coupon.discountValue);
  }

  discount = Math.max(0, Math.min(orderAmountInr, discount));
  if (discount <= 0) {
    return { valid: false, discountInr: 0, reason: 'No discount applies to this plan.' };
  }
  return { valid: true, discountInr: discount };
}

export async function upsertCoupon(params: {
  id?: string;
  code: string;
  description: string;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountInr: number;
  minOrderInr: number;
  usageLimit: number;
  usedCount?: number;
  allowedCategories?: ExamCategory[];
  applicablePlanIds?: string[];
  expiresAtIso?: string | null;
  isActive: boolean;
}): Promise<string> {
  const normalizedCode = params.code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32);
  if (normalizedCode.length < 3) {
    throw new Error('Coupon code must be at least 3 letters/numbers.');
  }

  const couponId = params.id?.trim() || makeSlugId(normalizedCode, 'coupon');
  const discountValue =
    params.discountType === 'percent'
      ? Math.max(1, Math.min(100, Math.floor(params.discountValue)))
      : Math.max(1, Math.min(100000, Math.floor(params.discountValue)));

  const allowedCategories: ExamCategory[] = Array.isArray(params.allowedCategories)
    ? Array.from(
        new Set(
          params.allowedCategories.filter((c): c is ExamCategory =>
            ALL_EXAM_CATEGORIES.includes(c)
          )
        )
      ).slice(0, 8)
    : [];

  const applicablePlanIds: string[] = Array.isArray(params.applicablePlanIds)
    ? Array.from(
        new Set(
          params.applicablePlanIds
            .map((id) => String(id || '').trim())
            .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
        )
      ).slice(0, 20)
    : [];

  const expiresAt =
    params.expiresAtIso && params.expiresAtIso.trim()
      ? Timestamp.fromDate(new Date(`${params.expiresAtIso.trim()}T23:59:59`))
      : null;

  try {
    const ref = doc(db, 'coupons', couponId);
    const snap = await getDoc(ref);
    const baseData = {
      id: couponId,
      code: normalizedCode,
      description: params.description.trim().slice(0, 200),
      discountType: params.discountType,
      discountValue,
      maxDiscountInr: Math.max(0, Math.min(100000, Math.floor(params.maxDiscountInr || 0))),
      minOrderInr: Math.max(0, Math.min(100000, Math.floor(params.minOrderInr || 0))),
      usageLimit: Math.max(0, Math.min(1000000, Math.floor(params.usageLimit || 0))),
      usedCount: snap.exists()
        ? Math.floor((snap.data() as CouponCode).usedCount ?? 0)
        : Math.max(0, Math.floor(params.usedCount ?? 0)),
      allowedCategories,
      applicablePlanIds,
      expiresAt,
      isActive: Boolean(params.isActive),
      updatedAt: serverTimestamp(),
    };

    if (snap.exists()) {
      await setDoc(ref, {
        ...baseData,
        createdAt: (snap.data() as CouponCode).createdAt ?? serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...baseData,
        createdAt: serverTimestamp(),
      });
    }
    const scopeSummary = getCouponScopeLabel({ allowedCategories, applicablePlanIds });
    void logAdminActivity({
      action: snap.exists() ? 'Updated coupon code' : 'Created coupon code',
      category: 'manage_coupons',
      targetLabel: normalizedCode,
      details: `${
        params.discountType === 'percent' ? `${discountValue}% OFF` : `₹${discountValue} OFF`
      } · ${scopeSummary}`,
    });
    return couponId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `coupons/${couponId}`);
  }
}

export async function deleteCoupon(couponId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'coupons', couponId));
    void logAdminActivity({
      action: 'Deleted coupon code',
      category: 'manage_coupons',
      targetLabel: couponId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `coupons/${couponId}`);
  }
}

export async function seedDefaultCoupons(): Promise<number> {
  try {
    const batch = writeBatch(db);
    for (const c of DEFAULT_COUPONS) {
      batch.set(doc(db, 'coupons', c.id), {
        ...c,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return DEFAULT_COUPONS.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'coupons/seed');
  }
}

// ============================================================================
// Refer & Earn: Personal Code Registration, Cross-Device Claim & Wallet
// ============================================================================
function buildDeterministicReferralCode(displayName: string, uid: string): string {
  const prefix = displayName
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4)
    .padEnd(3, 'X');
  const suffix = uid
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(-4)
    .padStart(4, '7');
  return `SV-${prefix}${suffix}`;
}

export async function ensureUserReferralCode(profile: UserProfile): Promise<string> {
  const ownerUsername = (profile.usernameLower || profile.username || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .slice(0, 40);
  const existingCode = profile.referralCode?.trim().toUpperCase();
  if (existingCode && existingCode.length >= 4) {
    // Ensure lookup document exists in /referral_codes/{code}
    try {
      const codeRef = doc(db, 'referral_codes', existingCode);
      const snap = await getDoc(codeRef);
      if (!snap.exists()) {
        await setDoc(codeRef, {
          code: existingCode,
          ownerUid: profile.uid,
          ownerName: (profile.displayName || 'ScoreVault Learner').trim().slice(0, 100),
          ...(ownerUsername ? { ownerUsername } : {}),
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore if already claimed
    }
    return existingCode;
  }

  let candidate = buildDeterministicReferralCode(profile.displayName || 'SV', profile.uid);
  try {
    const firstRef = doc(db, 'referral_codes', candidate);
    const firstSnap = await getDoc(firstRef);
    if (firstSnap.exists() && firstSnap.data()?.ownerUid !== profile.uid) {
      candidate = `${candidate.slice(0, 7)}${Math.floor(10 + Math.random() * 89)}`;
    }

    const finalRef = doc(db, 'referral_codes', candidate);
    const finalSnap = await getDoc(finalRef);
    if (!finalSnap.exists()) {
      await setDoc(finalRef, {
        code: candidate,
        ownerUid: profile.uid,
        ownerName: (profile.displayName || 'ScoreVault Learner').trim().slice(0, 100),
        ...(ownerUsername ? { ownerUsername } : {}),
        createdAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'users', profile.uid), {
      referralCode: candidate,
      updatedAt: serverTimestamp(),
    });
    return candidate;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `referral_codes/${candidate}`);
  }
}

export async function claimReferralCode(
  profile: UserProfile,
  rawCode: string,
  siteSettings: SiteSettings
): Promise<ReferralRecord> {
  if (siteSettings.referralEnabled === false) {
    throw new Error('The Refer & Earn program is currently paused by the administrator.');
  }

  const normalized = rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 32);

  if (normalized.length < 4) {
    throw new Error('Please enter a valid referral code (e.g. SV-PRAJ4K).');
  }

  // Check if user already claimed a referral code
  const existingClaimSnap = await getDoc(doc(db, 'referrals', profile.uid));
  if (existingClaimSnap.exists()) {
    throw new Error('You have already applied a referral code on this account.');
  }

  // Lookup public code document (works seamlessly across different phones/accounts)
  const codeSnap = await getDoc(doc(db, 'referral_codes', normalized));
  if (!codeSnap.exists()) {
    throw new Error(`Referral code "${normalized}" was not found. Please check the spelling.`);
  }

  const entry = codeSnap.data() as {
    code: string;
    ownerUid: string;
    ownerName: string;
    ownerUsername?: string;
  };
  if (entry.ownerUid === profile.uid) {
    throw new Error('You cannot use your own referral code—share it with a friend instead!');
  }

  const referrerRewardInr = Math.max(
    0,
    Math.min(
      5000,
      Math.floor(
        siteSettings.referralReferrerRewardInr ??
          DEFAULT_SITE_SETTINGS.referralReferrerRewardInr ??
          30
      )
    )
  );
  // New users receive welcome points strictly for registering — NOT an extra bonus from entering a friend's code.
  // Referring multiple friends rewards the referrer each time.
  const refereeRewardInr = 0;

  const referrerUsername = (entry.ownerUsername || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .slice(0, 40);
  const refereeUsername = (profile.usernameLower || profile.username || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .slice(0, 40);

  const recordData = {
    id: profile.uid,
    referralCode: normalized,
    referrerUid: entry.ownerUid,
    referrerName: (entry.ownerName || 'ScoreVault Friend').slice(0, 100),
    ...(referrerUsername ? { referrerUsername } : {}),
    refereeUid: profile.uid,
    refereeName: (profile.displayName || profile.email.split('@')[0] || 'Learner').slice(0, 100),
    ...(refereeUsername ? { refereeUsername } : {}),
    referrerRewardInr,
    refereeRewardInr,
    createdAt: serverTimestamp(),
  };

  try {
    // Atomic 2-op batch: record referral claim + credit ONLY the referrer's walletEarnedInr (supports unlimited friends)
    const batch = writeBatch(db);
    batch.set(doc(db, 'referrals', profile.uid), recordData);
    if (referrerRewardInr > 0) {
      batch.update(doc(db, 'users', entry.ownerUid), {
        walletEarnedInr: increment(referrerRewardInr),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    return {
      ...recordData,
      createdAt: Timestamp.fromMillis(Date.now()),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `referrals/${profile.uid}`);
  }
}

export interface UserReferralSummary {
  referredFriends: ReferralRecord[];
  claimedByMe: ReferralRecord | null;
  totalEarnedInr: number;
}

export function subscribeToUserReferrals(
  uid: string,
  onData: (summary: UserReferralSummary) => void
): Unsubscribe {
  let referredFriends: ReferralRecord[] = [];
  let claimedByMe: ReferralRecord | null = null;

  const emit = () => {
    const fromSharing = referredFriends.reduce((sum, r) => sum + (r.referrerRewardInr || 0), 0);
    const fromJoining = claimedByMe?.refereeRewardInr || 0;
    onData({
      referredFriends,
      claimedByMe,
      totalEarnedInr: fromSharing + fromJoining,
    });
  };

  const qReferred = query(collection(db, 'referrals'), where('referrerUid', '==', uid), limit(200));
  const unsubReferred = onSnapshot(
    qReferred,
    (snap) => {
      referredFriends = snap.docs
        .map((d) => d.data() as ReferralRecord)
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      emit();
    },
    () => {
      referredFriends = [];
      emit();
    }
  );

  const unsubClaimed = onSnapshot(
    doc(db, 'referrals', uid),
    (snap) => {
      claimedByMe = snap.exists() ? (snap.data() as ReferralRecord) : null;
      emit();
    },
    () => {
      claimedByMe = null;
      emit();
    }
  );

  return () => {
    unsubReferred();
    unsubClaimed();
  };
}

export function subscribeToAllReferralsAdmin(
  onData: (referrals: ReferralRecord[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'referrals'), limit(500)),
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as ReferralRecord)
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      onData(list);
    },
    () => onData([])
  );
}

// ============================================================================
// Public Leaderboard Benchmark Scores
// ============================================================================
export interface PublicBenchmarkScore {
  id: string;
  testId: string;
  userId: string;
  score: number;
  maxScore: number;
  createdAt?: Timestamp;
}

export async function fetchTestLeaderboardScores(
  testId: string
): Promise<PublicBenchmarkScore[]> {
  const cleanId = testId.trim();
  if (!cleanId) return [];
  try {
    const q = query(
      collection(db, 'test_scores'),
      where('isPublicBenchmark', '==', true),
      where('testId', '==', cleanId),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PublicBenchmarkScore);
  } catch {
    return [];
  }
}

// ============================================================================
// Multi-Level Admin Hierarchy & Upward-Supervision Audit Trail
// ============================================================================
export async function ensureRootHierarchyDoc(
  email: string,
  displayName: string
): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  const ultimateEmail = BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
  const coOwnerEmail = BOOTSTRAP_CO_OWNER_EMAIL.toLowerCase();

  if (isBootstrapAdminEmail(cleanEmail)) {
    try {
      const rootRef = doc(db, 'admin_hierarchy', ultimateEmail);
      const rootSnap = await getDoc(rootRef);
      const existingRoot = rootSnap.exists()
        ? (rootSnap.data() as AdminHierarchyMember)
        : null;

      if (
        !existingRoot ||
        existingRoot.level !== 0 ||
        existingRoot.parentEmail !== '' ||
        existingRoot.isActive !== true ||
        existingRoot.roleTitle !== 'Ultimate Owner'
      ) {
        await setDoc(rootRef, {
          id: ultimateEmail,
          email: ultimateEmail,
          displayName: (displayName || existingRoot?.displayName || 'ScoreVault Ultimate Owner')
            .trim()
            .slice(0, 100),
          roleTitle: 'Ultimate Owner',
          level: 0,
          parentEmail: '',
          ancestorPath: [],
          permissions: [...ALL_ADMIN_PERMISSIONS],
          isActive: true,
          createdBy: existingRoot?.createdBy || ultimateEmail,
          createdAt: existingRoot?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Ensure designated Co-Owner (prajwal.gkvk@gmail.com) is linked cleanly under Ultimate Owner
      const coRef = doc(db, 'admin_hierarchy', coOwnerEmail);
      const coSnap = await getDoc(coRef);
      if (!coSnap.exists()) {
        await setDoc(coRef, {
          id: coOwnerEmail,
          email: coOwnerEmail,
          displayName: 'Prajwal (Co-Owner)',
          roleTitle: 'Co-Owner',
          level: 0,
          parentEmail: ultimateEmail,
          ancestorPath: [ultimateEmail],
          permissions: [...ALL_ADMIN_PERMISSIONS],
          isActive: true,
          createdBy: ultimateEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingCo = coSnap.data() as AdminHierarchyMember;
        if (
          existingCo.parentEmail === '' ||
          existingCo.roleTitle === 'Vault Founder (Primary Owner)'
        ) {
          await setDoc(coRef, {
            id: coOwnerEmail,
            email: coOwnerEmail,
            displayName: (existingCo.displayName || 'Prajwal (Co-Owner)').trim().slice(0, 100),
            roleTitle: 'Co-Owner',
            level: existingCo.level ?? 0,
            parentEmail: ultimateEmail,
            ancestorPath: [ultimateEmail],
            permissions:
              existingCo.level === 0 ? [...ALL_ADMIN_PERMISSIONS] : existingCo.permissions,
            isActive: existingCo.isActive ?? true,
            createdBy: existingCo.createdBy || ultimateEmail,
            createdAt: existingCo.createdAt ?? serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // Non-critical bootstrap sync
    }
    return;
  }

  if (isBootstrapCoOwnerEmail(cleanEmail)) {
    try {
      const coRef = doc(db, 'admin_hierarchy', coOwnerEmail);
      const coSnap = await getDoc(coRef);
      if (!coSnap.exists()) {
        await setDoc(coRef, {
          id: coOwnerEmail,
          email: coOwnerEmail,
          displayName: (displayName || 'Prajwal (Co-Owner)').trim().slice(0, 100),
          roleTitle: 'Co-Owner',
          level: 0,
          parentEmail: ultimateEmail,
          ancestorPath: [ultimateEmail],
          permissions: [...ALL_ADMIN_PERMISSIONS],
          isActive: true,
          createdBy: coOwnerEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-critical Co-Owner bootstrap doc
    }
  }
}

export function subscribeToAdminHierarchyTree(
  isPrimaryFounder: boolean,
  isCoOwner: boolean,
  myEmail: string,
  onData: (members: AdminHierarchyMember[]) => void
): Unsubscribe {
  const cleanEmail = myEmail.trim().toLowerCase();
  if (!cleanEmail) {
    onData([]);
    return () => {};
  }

  // Ultimate Owner (scorevault47@gmail.com) sees every level below them across the entire hierarchy
  if (isPrimaryFounder) {
    return onSnapshot(
      collection(db, 'admin_hierarchy'),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as AdminHierarchyMember)
          .sort((a, b) => a.level - b.level || a.email.localeCompare(b.email));
        onData(list);
      },
      (err) => {
        console.warn('Admin hierarchy subscription notice:', err.message);
        onData([]);
      }
    );
  }

  // Co-Owner & lower-tier admins: strictly downward-only supervision (never fetch Ultimate Owner or superiors)
  let ownMember: AdminHierarchyMember | null = null;
  let descendants: AdminHierarchyMember[] = [];
  let lowerTierAdmins: AdminHierarchyMember[] = [];

  const emit = () => {
    const map = new Map<string, AdminHierarchyMember>();
    if (ownMember) map.set(ownMember.email.toLowerCase(), ownMember);
    for (const d of descendants) {
      if (!isBootstrapAdminEmail(d.email)) map.set(d.email.toLowerCase(), d);
    }
    for (const d of lowerTierAdmins) {
      if (!isBootstrapAdminEmail(d.email)) map.set(d.email.toLowerCase(), d);
    }
    const list = Array.from(map.values()).sort(
      (a, b) => a.level - b.level || a.email.localeCompare(b.email)
    );
    onData(list);
  };

  const unsubSelf = onSnapshot(
    doc(db, 'admin_hierarchy', cleanEmail),
    (snap) => {
      ownMember = snap.exists() ? (snap.data() as AdminHierarchyMember) : null;
      emit();
    },
    () => {
      ownMember = null;
      emit();
    }
  );

  const qSub = query(
    collection(db, 'admin_hierarchy'),
    where('ancestorPath', 'array-contains', cleanEmail)
  );
  const unsubSub = onSnapshot(
    qSub,
    (snap) => {
      descendants = snap.docs.map((d) => d.data() as AdminHierarchyMember);
      emit();
    },
    () => {
      descendants = [];
      emit();
    }
  );

  // Co-Owners can view ALL Level 3/2/1 Admins (level > 0) strictly below them
  let unsubLower: Unsubscribe | null = null;
  if (isCoOwner) {
    const qLower = query(
      collection(db, 'admin_hierarchy'),
      where('level', '>', 0)
    );
    unsubLower = onSnapshot(
      qLower,
      (snap) => {
        lowerTierAdmins = snap.docs.map((d) => d.data() as AdminHierarchyMember);
        emit();
      },
      () => {
        lowerTierAdmins = [];
        emit();
      }
    );
  }

  return () => {
    unsubSelf();
    unsubSub();
    if (unsubLower) unsubLower();
  };
}

export async function upsertAdminHierarchyMember(params: {
  actor: AdminAccessContext;
  email: string;
  displayName: string;
  roleTitle: string;
  targetLevel: 0 | 1 | 2 | 3;
  permissions: AdminPermission[];
  isActive: boolean;
  existingMember?: AdminHierarchyMember | null;
  parentMember?: AdminHierarchyMember | null;
}): Promise<void> {
  const targetEmail = params.email.trim().toLowerCase();
  if (!targetEmail || !targetEmail.includes('@')) {
    throw new Error('Please enter a valid Google email address.');
  }
  if (isBootstrapAdminEmail(targetEmail)) {
    throw new Error('Ultimate Owner account cannot be modified or downgraded.');
  }
  if (targetEmail === params.actor.email.toLowerCase()) {
    throw new Error('You cannot modify your own hierarchy permissions.');
  }

  const isUpdate = Boolean(params.existingMember);
  const desiredLevel = params.targetLevel;

  // Enforce strict tier authority:
  // - Owners (level 0) can appoint Co-Owners (0) or Level 3/2/1 Admins (1, 2, 3)
  // - Level 3 Admin (level 1) can appoint Level 2 (2) or Level 1 (3) Admins
  // - Level 2 Admin (level 2) can appoint Level 1 (3) Admins
  // - Level 1 Admin (level 3) cannot appoint anyone
  if (params.actor.isRootOwner) {
    if (desiredLevel < 0 || desiredLevel > 3) {
      throw new Error('Invalid governance tier selected.');
    }
  } else {
    if (params.actor.level >= 3) {
      throw new Error('Level 1 Admins (Track Moderators) cannot appoint sub-admins.');
    }
    if (desiredLevel <= params.actor.level || desiredLevel > 3) {
      throw new Error('You can only appoint or manage admins in tiers strictly below your level.');
    }
  }

  // Enforce strict subset delegation; Owners receive full permissions; Level 1 Admins cannot hold manage_team
  const actorPermSet = new Set(params.actor.permissions);
  let safePerms: AdminPermission[];
  if (desiredLevel === 0) {
    safePerms = [...ALL_ADMIN_PERMISSIONS];
  } else {
    safePerms = Array.from(
      new Set(
        params.permissions.filter((p) => {
          if (desiredLevel === 3 && p === 'manage_team') return false;
          return params.actor.isRootOwner || actorPermSet.has(p);
        })
      )
    );
  }
  if (safePerms.length === 0) {
    throw new Error('Select at least one permission to delegate.');
  }

  const customParent =
    !isUpdate &&
    params.actor.isRootOwner &&
    params.parentMember &&
    params.parentMember.email.toLowerCase() !== params.actor.email.toLowerCase() &&
    desiredLevel > params.parentMember.level
      ? params.parentMember
      : null;

  const parentEmail = isUpdate
    ? params.existingMember!.parentEmail
    : customParent
    ? customParent.email.toLowerCase()
    : params.actor.email.toLowerCase();

  const ancestorPath = isUpdate
    ? params.existingMember!.ancestorPath
    : customParent
    ? Array.from(
        new Set([
          ...(customParent.ancestorPath || []).map((e) => e.toLowerCase()),
          customParent.email.toLowerCase(),
        ])
      ).slice(0, 10)
    : Array.from(
        new Set([
          ...(params.actor.ancestorPath || []).map((e) => e.toLowerCase()),
          params.actor.email.toLowerCase(),
        ])
      ).slice(0, 10);

  const defaultTitle =
    desiredLevel === 0
      ? 'Vault Co-Owner'
      : desiredLevel === 1
      ? 'Chief Commander (Level 3 Admin)'
      : desiredLevel === 2
      ? 'Operations Director (Level 2 Admin)'
      : 'Track Moderator (Level 1 Admin)';

  try {
    const ref = doc(db, 'admin_hierarchy', targetEmail);
    const snap = await getDoc(ref);
    const existingData = snap.exists() ? (snap.data() as AdminHierarchyMember) : null;
    await setDoc(ref, {
      id: targetEmail,
      email: targetEmail,
      displayName: (params.displayName || targetEmail.split('@')[0]).trim().slice(0, 100),
      roleTitle: (params.roleTitle || defaultTitle).trim().slice(0, 80),
      level: desiredLevel,
      parentEmail,
      ancestorPath,
      permissions: safePerms,
      isActive: Boolean(params.isActive),
      createdBy: existingData?.createdBy || params.actor.email.toLowerCase(),
      createdAt: existingData?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const tierName =
      desiredLevel === 0
        ? 'Co-Owner'
        : desiredLevel === 1
        ? 'Level 3 Admin'
        : desiredLevel === 2
        ? 'Level 2 Admin'
        : 'Level 1 Admin';

    void logAdminActivity({
      action: isUpdate ? `Updated ${tierName}` : `Appointed ${tierName}`,
      category: 'manage_team',
      targetLabel: `${params.displayName || targetEmail} (${targetEmail})`,
      details: `${tierName} · ${params.roleTitle || defaultTitle} · ${safePerms.length} permission(s) · ${params.isActive ? 'Active' : 'Paused'}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admin_hierarchy/${targetEmail}`);
  }
}

export async function deleteAdminHierarchyMember(email: string): Promise<void> {
  const targetEmail = email.trim().toLowerCase();
  if (isBootstrapAdminEmail(targetEmail)) {
    throw new Error('Ultimate Owner cannot be removed.');
  }
  try {
    await deleteDoc(doc(db, 'admin_hierarchy', targetEmail));
    void logAdminActivity({
      action: 'Removed sub-admin',
      category: 'manage_team',
      targetLabel: targetEmail,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admin_hierarchy/${targetEmail}`);
  }
}

export function subscribeToAdminAuditLogs(
  isPrimaryFounder: boolean,
  isCoOwner: boolean,
  myEmail: string,
  onData: (logs: AdminAuditLog[]) => void
): Unsubscribe {
  const cleanEmail = myEmail.trim().toLowerCase();
  if (!cleanEmail) {
    onData([]);
    return () => {};
  }

  // Only the Ultimate Owner (scorevault47@gmail.com) can read the entire audit trail across all tiers
  if (isPrimaryFounder) {
    return onSnapshot(
      query(collection(db, 'admin_audit_logs'), limit(200)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as AdminAuditLog)
          .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
        onData(list);
      },
      () => onData([])
    );
  }

  let subLogs: AdminAuditLog[] = [];
  let myLogs: AdminAuditLog[] = [];
  let lowerTierLogs: AdminAuditLog[] = [];

  const emit = () => {
    const map = new Map<string, AdminAuditLog>();
    for (const l of lowerTierLogs) map.set(l.id, l);
    for (const l of subLogs) map.set(l.id, l);
    for (const l of myLogs) map.set(l.id, l);
    const list = Array.from(map.values())
      .filter((l) => !isBootstrapAdminEmail(l.actorEmail))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
    onData(list);
  };

  const unsubSub = onSnapshot(
    query(
      collection(db, 'admin_audit_logs'),
      where('ancestorPath', 'array-contains', cleanEmail),
      limit(150)
    ),
    (snap) => {
      subLogs = snap.docs.map((d) => d.data() as AdminAuditLog);
      emit();
    },
    () => {
      subLogs = [];
      emit();
    }
  );

  const unsubMine = onSnapshot(
    query(
      collection(db, 'admin_audit_logs'),
      where('actorEmail', '==', cleanEmail),
      limit(80)
    ),
    (snap) => {
      myLogs = snap.docs.map((d) => d.data() as AdminAuditLog);
      emit();
    },
    () => {
      myLogs = [];
      emit();
    }
  );

  // Co-Owners can inspect all lower admin tiers (Level 3, 2, 1 => actorLevel > 0) below them,
  // never the Ultimate Owner or peer Co-Owners above/beside them
  const unsubLowerTiers = isCoOwner
    ? onSnapshot(
        query(collection(db, 'admin_audit_logs'), where('actorLevel', '>', 0), limit(150)),
        (snap) => {
          lowerTierLogs = snap.docs.map((d) => d.data() as AdminAuditLog);
          emit();
        },
        () => {
          lowerTierLogs = [];
          emit();
        }
      )
    : () => {};

  return () => {
    unsubSub();
    unsubMine();
    unsubLowerTiers();
  };
}

// ============================================================================
// Segregated Broadcast Banners, Urgent Alerts & New-User Entry Ads
// ============================================================================
export const DEFAULT_BROADCAST_BANNERS: Array<
  Omit<BroadcastBanner, 'createdAt' | 'updatedAt'>
> = [
  {
    id: 'banner_top_launch',
    slot: 'top_bar',
    badgeText: 'LIVE UPDATE',
    title: 'SBI Clerk & IBPS PO 2026 Mock Series is LIVE — Try Free Preview Questions!',
    message: 'New sectional & full-length mocks added with instant All-India Rank analytics.',
    ctaLabel: 'Explore Tests',
    ctaAction: 'exams',
    highlightCode: '',
    theme: 'royal',
    audience: 'all',
    priority: 10,
    isActive: true,
    dismissible: true,
  },
  {
    id: 'banner_welcome_new_user',
    slot: 'welcome_ad',
    badgeText: 'WELCOME OFFER',
    title: 'Welcome to ScoreVault! Claim 20% OFF Your First Pass',
    message:
      'Start with free preview mock tests across Bank, SBI & Clerk exams. Ready to unlock all full-length tests? Use code WELCOME20 at checkout!',
    ctaLabel: 'Unlock Pass Now',
    ctaAction: 'passes',
    highlightCode: 'WELCOME20',
    theme: 'slate',
    audience: 'new_visitors',
    priority: 20,
    isActive: true,
    dismissible: true,
  },
];

export function subscribeToBroadcastBanners(
  includeInactive: boolean,
  onData: (banners: BroadcastBanner[]) => void
): Unsubscribe {
  const ref = includeInactive
    ? collection(db, 'broadcast_banners')
    : query(collection(db, 'broadcast_banners'), where('isActive', '==', true));

  return onSnapshot(
    ref,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as BroadcastBanner)
        .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
      onData(list);
    },
    (error) => {
      console.warn('Broadcast banners subscription notice:', error.message);
      onData([]);
    }
  );
}

export async function upsertBroadcastBanner(params: {
  id?: string;
  slot: BannerSlot;
  badgeText?: string;
  title: string;
  message: string;
  ctaLabel: string;
  ctaAction: BannerCtaAction;
  highlightCode?: string;
  theme: BannerTheme;
  audience: BannerAudience;
  priority: number;
  isActive: boolean;
  dismissible: boolean;
}): Promise<string> {
  const isNew = !params.id;
  const bannerId = params.id?.trim() || makeSlugId(`${params.slot}_${params.title}`, 'banner');
  const cleanTitle = params.title.trim().slice(0, 120);
  if (cleanTitle.length < 2) {
    throw new Error('Banner headline must be at least 2 characters.');
  }
  const cleanMessage = (params.message.trim() || cleanTitle).slice(0, 360);

  try {
    const ref = doc(db, 'broadcast_banners', bannerId);
    const snap = await getDoc(ref);
    const existingData = snap.exists() ? (snap.data() as BroadcastBanner) : null;
    await setDoc(ref, {
      id: bannerId,
      slot: params.slot,
      badgeText: (params.badgeText || '').trim().slice(0, 48),
      title: cleanTitle,
      message: cleanMessage,
      ctaLabel: params.ctaLabel.trim().slice(0, 40),
      ctaAction: params.ctaAction,
      highlightCode: (params.highlightCode || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 32),
      theme: params.theme,
      audience: params.audience,
      priority: Math.max(0, Math.min(100, Math.floor(Number(params.priority) || 10))),
      isActive: Boolean(params.isActive),
      dismissible: Boolean(params.dismissible),
      createdBy: existingData?.createdBy || activeAdminAuditActor?.email || '',
      createdAt: existingData?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    void logAdminActivity({
      action: isNew ? 'Created broadcast banner' : 'Updated broadcast banner',
      category: 'manage_banners',
      targetLabel: cleanTitle,
      details: `Channel: ${params.slot} · Audience: ${params.audience} · ${params.isActive ? 'Live' : 'Paused'}`,
    });
    return bannerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `broadcast_banners/${bannerId}`);
  }
}

export async function deleteBroadcastBanner(bannerId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'broadcast_banners', bannerId));
    void logAdminActivity({
      action: 'Deleted broadcast banner',
      category: 'manage_banners',
      targetLabel: bannerId,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `broadcast_banners/${bannerId}`);
  }
}

export async function seedDefaultBroadcastBanners(): Promise<number> {
  try {
    const batch = writeBatch(db);
    for (const b of DEFAULT_BROADCAST_BANNERS) {
      batch.set(doc(db, 'broadcast_banners', b.id), {
        ...b,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    void logAdminActivity({
      action: 'Seeded default banners',
      category: 'manage_banners',
      targetLabel: `${DEFAULT_BROADCAST_BANNERS.length} starter banners`,
    });
    return DEFAULT_BROADCAST_BANNERS.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'broadcast_banners/seed');
  }
}

// ============================================================================
// Learner Discussions & Comments (Exam & Mock Test Community + Faculty Replies)
// ============================================================================
export function subscribeToScopeComments(
  scopeType: 'site' | 'exam' | 'test',
  scopeId: string,
  onData: (comments: TestComment[]) => void
): Unsubscribe {
  if (!scopeId) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'test_comments'),
    where('scopeType', '==', scopeType),
    where('scopeId', '==', scopeId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TestComment)
        .sort((a, b) => {
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          return (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0);
        });
      onData(list);
    },
    (error) => {
      console.warn('Comments subscription notice:', error.message);
      onData([]);
    }
  );
}

export function subscribeToAllCommentsAdmin(
  onData: (comments: TestComment[]) => void
): Unsubscribe {
  const q = query(collection(db, 'test_comments'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TestComment)
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      onData(list);
    },
    (error) => {
      console.warn('Admin comments subscription notice:', error.message);
      onData([]);
    }
  );
}

export async function createTestComment(params: {
  scopeType: 'site' | 'exam' | 'test';
  scopeId: string;
  scopeTitle: string;
  authorUid: string;
  authorName: string;
  category: CommentCategory;
  body: string;
  rating?: number | null;
}): Promise<string> {
  const cleanBody = params.body.trim().slice(0, 1000);
  if (cleanBody.length < 2) {
    throw new Error('Please write at least 2 characters before posting.');
  }
  const commentId = makeUniqueId('cmt');
  const safeRating =
    typeof params.rating === 'number' &&
    Number.isInteger(params.rating) &&
    params.rating >= 1 &&
    params.rating <= 5
      ? params.rating
      : null;

  try {
    const payload: Record<string, unknown> = {
      id: commentId,
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      scopeTitle: (params.scopeTitle || 'Score Vault').trim().slice(0, 160),
      authorUid: params.authorUid,
      authorName: (params.authorName || 'Learner').trim().slice(0, 80),
      category: params.category,
      body: cleanBody,
      helpfulCount: 0,
      isPinned: false,
      facultyReply: '',
      facultyRepliedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safeRating !== null) {
      payload.rating = safeRating;
    }
    await setDoc(doc(db, 'test_comments', commentId), payload);
    return commentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `test_comments/${commentId}`);
  }
}

// ============================================================================
// Education Revolution Donations (Immutable User Records & Admin History)
// ============================================================================
export async function recordDonation(params: {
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
}): Promise<string> {
  const cleanId = params.receiptId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || makeUniqueId('don');
  try {
    const docData: Record<string, unknown> = {
      id: cleanId,
      userId: params.userId,
      donorName: (params.donorName || 'Score Vault Supporter').trim().slice(0, 100),
      donorEmail: (params.donorEmail || '').trim().toLowerCase().slice(0, 200),
      amountInr: Math.max(1, Math.min(100000, Math.floor(params.amountInr))),
      message: (params.message || '').trim().slice(0, 240),
      receiptId: params.receiptId.trim().slice(0, 64),
      provider: params.provider,
      orderId: params.orderId.trim().slice(0, 128),
      emailSent: Boolean(params.emailSent),
      createdAt: serverTimestamp(),
    };
    if (params.paymentId && params.paymentId.trim()) {
      docData.paymentId = params.paymentId.trim().slice(0, 128);
    }
    await setDoc(doc(db, 'donations', cleanId), docData);
    return cleanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `donations/${cleanId}`);
  }
}

export function subscribeToAllDonationsAdmin(
  onData: (donations: DonationRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'donations'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as DonationRecord)
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      onData(list);
    },
    (error) => {
      console.warn('Admin donations subscription notice:', error.message);
      onData([]);
    }
  );
}

export async function updateOwnTestComment(
  commentId: string,
  body: string,
  category: CommentCategory
): Promise<void> {
  const cleanBody = body.trim().slice(0, 1000);
  if (cleanBody.length < 2) {
    throw new Error('Comment must be at least 2 characters.');
  }
  try {
    await updateDoc(doc(db, 'test_comments', commentId), {
      body: cleanBody,
      category,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `test_comments/${commentId}`);
  }
}

export async function toggleCommentHelpful(commentId: string, delta: 1 | -1): Promise<void> {
  try {
    await updateDoc(doc(db, 'test_comments', commentId), {
      helpfulCount: increment(delta),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `test_comments/${commentId}`);
  }
}

export async function replyOrPinCommentAdmin(params: {
  commentId: string;
  facultyReply: string;
  isPinned: boolean;
  targetLabel?: string;
}): Promise<void> {
  const cleanReply = params.facultyReply.trim().slice(0, 1000);
  try {
    await updateDoc(doc(db, 'test_comments', params.commentId), {
      facultyReply: cleanReply,
      isPinned: Boolean(params.isPinned),
      facultyRepliedAt: cleanReply ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
    void logAdminActivity({
      action: cleanReply ? 'Replied to learner comment' : 'Updated comment pin state',
      category: 'manage_curriculum',
      targetLabel: params.targetLabel || params.commentId,
      details: `${params.isPinned ? 'Pinned' : 'Unpinned'}${cleanReply ? ` · Reply: ${cleanReply.slice(0, 120)}` : ''}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `test_comments/${params.commentId}`);
  }
}

export async function deleteTestComment(
  commentId: string,
  isModeration = false,
  targetLabel?: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'test_comments', commentId));
    if (isModeration) {
      void logAdminActivity({
        action: 'Moderated & deleted comment',
        category: 'manage_curriculum',
        targetLabel: targetLabel || commentId,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `test_comments/${commentId}`);
  }
}

// ============================================================================
// Automatic Question Factory (Bulk 20..1000 Questions Streaming Client)
// ============================================================================
export interface BulkFactoryQuestionPreview {
  id: string;
  testId: string;
  topic: string;
  prompt: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctIndex: number;
  explanation: string;
}

export interface BulkFactorySource {
  title: string;
  uri: string;
}

export type BulkFactoryStreamEvent =
  | {
      type: 'start';
      testId: string;
      examPath: string;
      totalRequested: number;
      totalBatches: number;
      existingCount: number;
    }
  | {
      type: 'status';
      message: string;
    }
  | {
      type: 'trends';
      summary: string;
      sources: BulkFactorySource[];
    }
  | {
      type: 'batch';
      batchIndex: number;
      totalBatches: number;
      batchSaved: number;
      savedCount: number;
      totalRequested: number;
      skippedDuplicates: number;
      newTestQuestionCount: number;
      questions: BulkFactoryQuestionPreview[];
    }
  | {
      type: 'done';
      testId: string;
      savedCount: number;
      totalRequested: number;
      skippedDuplicates: number;
      newTestQuestionCount: number;
      aborted: boolean;
      sources?: BulkFactorySource[];
    }
  | {
      type: 'error';
      error: string;
      savedCount?: number;
    };

export async function streamBulkQuestionFactory(
  payload: {
    examPath: string;
    testId: string;
    subject: string;
    topics: string[];
    totalQuestions: number;
    includeLatestTrends: boolean;
  },
  onEvent: (event: BulkFactoryStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/generate-bulk-questions', {
    method: 'POST',
    headers: {
      ...headers,
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || `Bulk generation failed (${res.status}).`);
  }

  if (!res.body) {
    throw new Error('Server did not return a readable progress stream.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const chunk of parts) {
        const lines = chunk.split('\n');
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const jsonText = line.slice('data:'.length).trim();
          if (!jsonText) continue;
          try {
            const evt = JSON.parse(jsonText) as BulkFactoryStreamEvent;
            onEvent(evt);
          } catch {
            // Ignore partial or malformed keep-alive chunk
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// ============================================================================
// Backend Course-Scoped Gemini AI Doubt Solver & AI Study Coach
// ============================================================================
export interface AiCourseEntitlements {
  hasAnyActivePass: boolean;
  hasAllAccess: boolean;
  categories: ExamCategory[];
  activePassName: string;
  isAdmin: boolean;
}

export async function fetchAiEntitlements(): Promise<AiCourseEntitlements> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai/entitlements', {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Could not verify course entitlement.');
  }
  return (await res.json()) as AiCourseEntitlements;
}

export interface AiDoubtSolverResponse {
  reply: string;
  allowedCategories: ExamCategory[];
  hasAllAccess: boolean;
  activePassName: string;
  model: string;
}

export async function askAiDoubtSolver(payload: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  focusCategory?: ExamCategory;
}): Promise<AiDoubtSolverResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai/doubt-solver', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AiDoubtSolverResponse> & {
    error?: string;
    code?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'AI Doubt Solver could not process your question.');
  }
  return data as AiDoubtSolverResponse;
}

export async function streamAiDoubtSolver(
  payload: {
    messages: Array<{ role: 'user' | 'model'; text: string }>;
    focusCategory?: ExamCategory;
  },
  onDelta: (chunkText: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai/doubt-solver/stream', {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(payload),
  });

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !res.body || !contentType.includes('text/event-stream')) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || 'AI Doubt Solver could not connect right now.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  const handleLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const raw = line.slice(5).trim();
    if (!raw) return;
    let parsed: { delta?: string; done?: boolean; error?: string };
    try {
      parsed = JSON.parse(raw) as { delta?: string; done?: boolean; error?: string };
    } catch {
      return;
    }
    if (parsed.error) throw new Error(parsed.error);
    if (parsed.delta) {
      fullText += parsed.delta;
      onDelta(fullText);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const l of lines) handleLine(l);
    }
    if (buffer.trim()) {
      for (const l of buffer.split(/\r?\n/)) handleLine(l);
    }
  } finally {
    reader.releaseLock();
  }

  if (!fullText.trim()) {
    throw new Error('No reply received from Gemini. Please try again.');
  }
  return fullText;
}

export interface AiStudyCoachStrength {
  topic: string;
  accuracyPct: number;
  insight: string;
}

export interface AiStudyCoachWeakness {
  topic: string;
  accuracyPct: number;
  rootCause: string;
  actionStep: string;
}

export interface AiTimetableBlock {
  timeSlot: string;
  subject: string;
  task: string;
  priority: string;
}

export interface AiTimetableDay {
  day: string;
  focusTheme: string;
  blocks: AiTimetableBlock[];
}

export interface AiStudyCoachPlan {
  readinessSummary: string;
  strengths: AiStudyCoachStrength[];
  weaknesses: AiStudyCoachWeakness[];
  weeklyTimetable: AiTimetableDay[];
  smartTips: string[];
}

export interface AiStudyCoachResponse {
  plan: AiStudyCoachPlan;
  allowedCategories: ExamCategory[];
  hasAllAccess: boolean;
  generatedAt: string;
  model: string;
}

export async function generateAiStudyCoachPlan(payload: {
  mode?: 'full_plan' | 'test_debrief';
  dailyStudyHours?: number;
  targetExamName?: string;
  targetExamDate?: string;
  preferredSlot?: 'morning' | 'evening' | 'balanced';
  attemptSummary: {
    totalAttempts: number;
    avgAccuracyPct: number;
    recentTests: Array<{
      title: string;
      score: number;
      maxScore: number;
      accuracyPct: number;
      durationSeconds?: number;
    }>;
    topicStats: Array<{
      topic: string;
      accuracyPct: number;
      correct: number;
      total: number;
    }>;
  };
}): Promise<AiStudyCoachResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai/study-coach', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AiStudyCoachResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Could not generate AI study plan.');
  }
  return data as AiStudyCoachResponse;
}

// ============================================================================
// Flagship Upgrades: Returning-User Sync, Official Pattern Seeder,
// Server Test Lock, AI Exam Architect, Draft Quality Gate & Weak-Area Drills
// ============================================================================

export async function saveUserLastSessionState(
  uid: string,
  state: UserLastSessionState
): Promise<void> {
  if (!uid) return;
  try {
    await updateDoc(doc(db, 'users', uid), {
      lastSessionState: {
        lastVisitedRoute: (state.lastVisitedRoute || '/home').slice(0, 200),
        activeExamId: (state.activeExamId || '').slice(0, 128),
        inProgressAttemptId: (state.inProgressAttemptId || '').slice(0, 128),
        activeTestTitle: (state.activeTestTitle || '').slice(0, 140),
        lastActiveAt: Number(state.lastActiveAt) || Date.now(),
      },
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking background sync
  }
}

export async function requestServerTestStart(testId: string): Promise<{
  allowed: boolean;
  sessionId?: string;
  questions?: SanitizedQuestion[];
  previewOnly?: boolean;
  previewLimit?: number;
  requiredCategory?: ExamCategory;
  rateLimited?: boolean;
  error?: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/tests/${encodeURIComponent(testId)}/start`, {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    allowed?: boolean;
    sessionId?: string;
    questions?: SanitizedQuestion[];
    previewOnly?: boolean;
    previewLimit?: number;
    freePreviewCount?: number;
    requiredCategory?: ExamCategory;
    error?: string;
  };
  if (res.status === 429) {
    return {
      allowed: false,
      rateLimited: true,
      error:
        data.error ||
        'You have reached the hourly limit of 3 active test starts. Please wait before starting another test.',
    };
  }
  if (res.status === 403 || res.status === 401) {
    return {
      allowed: false,
      requiredCategory: data.requiredCategory,
      error: data.error || 'An active pass for this exam category is required.',
    };
  }
  if (!res.ok) {
    return {
      allowed: false,
      error: data.error || 'Could not start exam session right now.',
    };
  }
  return {
    allowed: data.allowed !== false,
    sessionId: data.sessionId,
    questions: Array.isArray(data.questions) ? data.questions : undefined,
    previewOnly: Boolean(data.previewOnly),
    previewLimit: data.previewLimit ?? data.freePreviewCount,
    requiredCategory: data.requiredCategory,
  };
}

export async function seedOfficialExamPattern(patternId: string): Promise<{
  examsAdded: number;
  testsAdded: number;
  questionsAdded: number;
}> {
  const preset = OFFICIAL_EXAM_PATTERNS.find((p) => p.id === patternId);
  if (!preset) {
    throw new Error(`Unknown official exam pattern "${patternId}".`);
  }

  let examsAdded = 0;
  let testsAdded = 0;
  let questionsAdded = 0;

  try {
    const batch = writeBatch(db);
    for (const exam of preset.exams) {
      const ref = doc(db, 'exams', exam.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          ...exam,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        examsAdded += 1;
      }
    }
    for (const sub of preset.subjects) {
      const ref = doc(db, 'subjects', sub.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          ...sub,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    for (const test of preset.tests) {
      const ref = doc(db, 'tests', test.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          ...test,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        testsAdded += 1;
      }
    }
    for (let i = 0; i < preset.questions.length; i += 1) {
      const q = preset.questions[i];
      const ref = doc(db, 'tests', q.testId, 'questions', q.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          ...q,
          orderIndex: i,
          isPublished: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        questionsAdded += 1;
      }
    }
    await batch.commit();
    void logAdminActivity({
      action: 'Seeded official exam pattern',
      category: 'manage_curriculum',
      targetLabel: preset.label,
      details: `${examsAdded} exam node(s), ${testsAdded} test(s), ${questionsAdded} question(s)`,
    });
    return { examsAdded, testsAdded, questionsAdded };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `official_pattern/${patternId}`);
  }
}

export async function seedAllSixFlagshipCategories(): Promise<{
  examsAdded: number;
  testsAdded: number;
  questionsAdded: number;
}> {
  let examsAdded = 0;
  let testsAdded = 0;
  let questionsAdded = 0;
  for (const preset of OFFICIAL_EXAM_PATTERNS) {
    const res = await seedOfficialExamPattern(preset.id);
    examsAdded += res.examsAdded;
    testsAdded += res.testsAdded;
    questionsAdded += res.questionsAdded;
  }

  // Enrich with full 5-level Quest Tree branches (SBI PO/CBO/SO, IBPS, RBI, IBPS RRB, UPSC CSE Stages, CDS/NDA, IES)
  const extraQuestExams: Omit<Exam, 'createdAt' | 'updatedAt'>[] = [
    // BANKING -> SBI posts
    {
      id: 'sbi_po',
      parentId: 'sbi_exam',
      nodeType: 'exam',
      name: 'SBI PO',
      shortCode: 'SBI PO',
      description: 'State Bank of India Probationary Officer Prelims & Mains CBT series.',
      badgeText: 'Probationary Officer',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 0,
    },
    {
      id: 'sbi_cbo',
      parentId: 'sbi_exam',
      nodeType: 'exam',
      name: 'SBI CBO',
      shortCode: 'SBI CBO',
      description: 'Circle Based Officer Banking Knowledge, English & Computer Aptitude mocks.',
      badgeText: 'Circle Based Officer',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 2,
    },
    {
      id: 'sbi_so',
      parentId: 'sbi_exam',
      nodeType: 'exam',
      name: 'SBI SO',
      shortCode: 'SBI SO',
      description: 'Specialist Cadre Officer professional knowledge & aptitude mock suite.',
      badgeText: 'Specialist Officer',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 3,
    },
    // BANKING -> IBPS posts (under existing ibps_org) + RBI / IBPS RRB
    {
      id: 'ibps_clerk',
      parentId: 'ibps_org',
      nodeType: 'exam',
      name: 'IBPS Clerk',
      shortCode: 'IBPS CLERK',
      description: 'IBPS Clerical Cadre speed-math, reasoning & English timed mocks.',
      badgeText: 'Customer Service',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 2,
    },
    {
      id: 'ibps_so',
      parentId: 'ibps_org',
      nodeType: 'exam',
      name: 'IBPS SO',
      shortCode: 'IBPS SO',
      description: 'IBPS Specialist Officer IT, Agriculture, Law & Marketing mock tests.',
      badgeText: 'Specialist Officer',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 3,
    },
    {
      id: 'rbi_exam',
      parentId: 'bank_exam',
      nodeType: 'organization',
      name: 'RBI',
      shortCode: 'RBI',
      description: 'Reserve Bank of India Grade B Officer & Assistant mock series.',
      badgeText: 'Central Bank',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 3,
    },
    {
      id: 'rbi_grade_b',
      parentId: 'rbi_exam',
      nodeType: 'exam',
      name: 'RBI Grade B',
      shortCode: 'RBI GR-B',
      description: 'Phase I General Awareness, Quant, Reasoning & Phase II ESI/FM practice.',
      badgeText: 'Officer Grade B',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 1,
    },
    {
      id: 'ibps_rrb_exam',
      parentId: 'bank_exam',
      nodeType: 'organization',
      name: 'IBPS RRB',
      shortCode: 'RRB BANK',
      description: 'Regional Rural Banks Officer Scale I (PO) & Office Assistant (Clerk).',
      badgeText: 'Regional Rural Banks',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 4,
    },
    {
      id: 'ibps_rrb_officer',
      parentId: 'ibps_rrb_exam',
      nodeType: 'exam',
      name: 'IBPS RRB Officer',
      shortCode: 'RRB PO',
      description: 'Regional Rural Bank Officer Scale I Prelims & Mains CBT series.',
      badgeText: 'Officer Scale I',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 1,
    },
    {
      id: 'ibps_rrb_assistant',
      parentId: 'ibps_rrb_exam',
      nodeType: 'exam',
      name: 'IBPS RRB Assistant',
      shortCode: 'RRB CLERK',
      description: 'Composite 45-min Reasoning & Numerical Ability speed drills.',
      badgeText: 'Office Assistant',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 2,
    },
    {
      id: 'lic_niacl_exam',
      parentId: 'bank_exam',
      nodeType: 'organization',
      name: 'LIC / NIACL',
      shortCode: 'INSURANCE',
      description: 'LIC AAO, LIC ADO, NIACL AO & Assistant Insurance exam mocks.',
      badgeText: 'Insurance Sector',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 5,
    },
    {
      id: 'lic_aao',
      parentId: 'lic_niacl_exam',
      nodeType: 'exam',
      name: 'LIC AAO & NIACL AO',
      shortCode: 'LIC AAO',
      description: 'Insurance & Financial Market Awareness + Quant, Reasoning & English.',
      badgeText: 'Administrative Officer',
      coverKey: 'economics_finance',
      category: 'banking',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 1,
    },
    // UPSC branches & CSE 3-stage path (under existing upsc_prelims_org & upsc_root)
    {
      id: 'upsc_cse_mains',
      parentId: 'upsc_prelims_org',
      nodeType: 'exam',
      name: 'Mains',
      shortCode: 'CSE MAINS',
      description: 'Written mastery across Essay, GS I–IV & Optional papers.',
      badgeText: 'Written Mastery',
      coverKey: 'polity_governance',
      category: 'upsc_psc',
      defaultMarking: { positive: 2, negative: 0 },
      isActive: true,
      sortOrder: 2,
    },
    {
      id: 'upsc_cse_interview',
      parentId: 'upsc_prelims_org',
      nodeType: 'exam',
      name: 'Interview',
      shortCode: 'CSE DAF',
      description: 'Personality Test simulator, current affairs board questions & DAF prep.',
      badgeText: 'Personality Test',
      coverKey: 'polity_governance',
      category: 'upsc_psc',
      defaultMarking: { positive: 2, negative: 0 },
      isActive: true,
      sortOrder: 3,
    },
    {
      id: 'upsc_capf_branch',
      parentId: 'upsc_root',
      nodeType: 'organization',
      name: 'CAPF (AC)',
      shortCode: 'CAPF AC',
      description: 'UPSC Central Armed Police Forces Assistant Commandant Paper I & II.',
      badgeText: 'Assistant Commandant',
      coverKey: 'history_culture',
      category: 'upsc_psc',
      defaultMarking: { positive: 2, negative: 0.66 },
      isActive: true,
      sortOrder: 2,
    },
    {
      id: 'upsc_cds_branch',
      parentId: 'upsc_root',
      nodeType: 'organization',
      name: 'CDS',
      shortCode: 'UPSC CDS',
      description: 'Combined Defence Services IMA, INA, AFA & OTA mock series.',
      badgeText: 'Officer Academy',
      coverKey: 'history_culture',
      category: 'upsc_psc',
      defaultMarking: { positive: 1, negative: 0.33 },
      isActive: true,
      sortOrder: 3,
    },
    {
      id: 'upsc_nda_branch',
      parentId: 'upsc_root',
      nodeType: 'organization',
      name: 'NDA',
      shortCode: 'UPSC NDA',
      description: 'National Defence Academy Mathematics & GAT full mock papers.',
      badgeText: 'Defence Cadet',
      coverKey: 'science_tech',
      category: 'upsc_psc',
      defaultMarking: { positive: 2.5, negative: 0.83 },
      isActive: true,
      sortOrder: 4,
    },
    {
      id: 'upsc_epfo_branch',
      parentId: 'upsc_root',
      nodeType: 'organization',
      name: 'EPFO',
      shortCode: 'UPSC EPFO',
      description: 'Enforcement Officer / Accounts Officer & APFC recruitment mocks.',
      badgeText: 'EO / AO & APFC',
      coverKey: 'polity_governance',
      category: 'upsc_psc',
      defaultMarking: { positive: 2.5, negative: 0.83 },
      isActive: true,
      sortOrder: 5,
    },
    // SSC -> CGL, CHSL, CPO, MTS, GD
    {
      id: 'ssc_chsl_exam',
      parentId: 'ssc_root',
      nodeType: 'organization',
      name: 'SSC CHSL',
      shortCode: 'CHSL',
      description: 'Combined Higher Secondary Level Tier I & Tier II CBT mock series.',
      badgeText: 'LDC / JSA / DEO',
      coverKey: 'science_tech',
      category: 'ssc',
      defaultMarking: { positive: 2, negative: 0.5 },
      isActive: true,
      sortOrder: 2,
    },
    {
      id: 'ssc_cpo_exam',
      parentId: 'ssc_root',
      nodeType: 'organization',
      name: 'SSC CPO',
      shortCode: 'CPO SI',
      description: 'Sub-Inspector in Delhi Police & CAPFs Paper I & Paper II mocks.',
      badgeText: 'Delhi Police SI',
      coverKey: 'science_tech',
      category: 'ssc',
      defaultMarking: { positive: 1, negative: 0.25 },
      isActive: true,
      sortOrder: 3,
    },
    {
      id: 'ssc_mts_exam',
      parentId: 'ssc_root',
      nodeType: 'organization',
      name: 'SSC MTS',
      shortCode: 'MTS',
      description: 'Multi-Tasking Staff & Havaldar Session I & II practice series.',
      badgeText: 'MTS & Havaldar',
      coverKey: 'science_tech',
      category: 'ssc',
      defaultMarking: { positive: 3, negative: 1 },
      isActive: true,
      sortOrder: 4,
    },
    {
      id: 'ssc_gd_exam',
      parentId: 'ssc_root',
      nodeType: 'organization',
      name: 'SSC GD',
      shortCode: 'GD CONST',
      description: 'Constable GD in CAPFs, SSF & Rifleman high-speed CBT series.',
      badgeText: 'Constable GD',
      coverKey: 'science_tech',
      category: 'ssc',
      defaultMarking: { positive: 2, negative: 0.25 },
      isActive: true,
      sortOrder: 5,
    },
    // RAILWAYS -> RRB NTPC, RRB ALP, RRB Group D
    {
      id: 'railways_root',
      parentId: '',
      nodeType: 'category',
      name: 'Railways',
      shortCode: 'RAILWAYS',
      description: 'Indian Railways RRB NTPC, ALP Technician & Group D CBT mock series.',
      badgeText: 'RRB CBT Series',
      coverKey: 'science_tech',
      category: 'railways_insurance',
      defaultMarking: { positive: 1, negative: 0.33 },
      isActive: true,
      sortOrder: 4,
    },
    {
      id: 'rrb_ntpc_org',
      parentId: 'railways_root',
      nodeType: 'organization',
      name: 'RRB NTPC',
      shortCode: 'RRB NTPC',
      description: 'Non-Technical Popular Categories CBT 1 & CBT 2 full mocks.',
      badgeText: 'Graduate & 12th',
      coverKey: 'science_tech',
      category: 'railways_insurance',
      defaultMarking: { positive: 1, negative: 0.33 },
      isActive: true,
      sortOrder: 1,
    },
    {
      id: 'rrb_alp_org',
      parentId: 'railways_root',
      nodeType: 'organization',
      name: 'RRB ALP',
      shortCode: 'RRB ALP',
      description: 'Assistant Loco Pilot CBT 1, Basic Science & Engineering drills.',
      badgeText: 'Loco Pilot',
      coverKey: 'science_tech',
      category: 'railways_insurance',
      defaultMarking: { positive: 1, negative: 0.33 },
      isActive: true,
      sortOrder: 2,
    },
    {
      id: 'rrb_group_d_org',
      parentId: 'railways_root',
      nodeType: 'organization',
      name: 'RRB Group D',
      shortCode: 'GROUP D',
      description: 'Level 1 Railway General Science, Maths & Reasoning speed tests.',
      badgeText: 'Level 1 Posts',
      coverKey: 'science_tech',
      category: 'railways_insurance',
      defaultMarking: { positive: 1, negative: 0.33 },
      isActive: true,
      sortOrder: 3,
    },
  ];

  const extraQuestSubjects: Omit<Subject, 'createdAt' | 'updatedAt'>[] = [
    {
      id: 'sub_sbi_clerk_ga',
      examId: 'sbi_clerk',
      name: 'General & Banking Awareness',
      description: 'RBI monetary policy, banking terminology & last 6 months financial news.',
      sortOrder: 4,
    },
    {
      id: 'sub_sbi_po_quant',
      examId: 'sbi_po',
      name: 'Quantitative Aptitude',
      description: 'Data Interpretation, Arithmetic & Quadratic Speed Drills.',
      sortOrder: 1,
    },
    {
      id: 'sub_sbi_po_reasoning',
      examId: 'sbi_po',
      name: 'Reasoning Ability',
      description: 'Complex Seating Arrangements, Puzzles & Critical Reasoning.',
      sortOrder: 2,
    },
    {
      id: 'sub_sbi_po_english',
      examId: 'sbi_po',
      name: 'English Language',
      description: 'Reading Comprehension, Inference & Grammar Mastery.',
      sortOrder: 3,
    },
    {
      id: 'sub_sbi_po_ga',
      examId: 'sbi_po',
      name: 'General & Banking Awareness',
      description: 'Banking regulation, Union Budget & Economy current affairs.',
      sortOrder: 4,
    },
    {
      id: 'sub_upsc_mains_essay',
      examId: 'upsc_cse_mains',
      name: 'Essay',
      description: 'Philosophical & socioeconomic essay structuring frameworks.',
      sortOrder: 1,
    },
    {
      id: 'sub_upsc_mains_gs1',
      examId: 'upsc_cse_mains',
      name: 'GS I (Heritage & Geography)',
      description: 'Indian Heritage, Modern History, Society & Geography.',
      sortOrder: 2,
    },
    {
      id: 'sub_upsc_mains_gs2',
      examId: 'upsc_cse_mains',
      name: 'GS II (Polity & IR)',
      description: 'Constitution, Governance, Social Justice & International Relations.',
      sortOrder: 3,
    },
    {
      id: 'sub_upsc_mains_gs3',
      examId: 'upsc_cse_mains',
      name: 'GS III (Economy & Tech)',
      description: 'Indian Economy, Science & Tech, Environment & Internal Security.',
      sortOrder: 4,
    },
    {
      id: 'sub_upsc_mains_gs4',
      examId: 'upsc_cse_mains',
      name: 'GS IV (Ethics)',
      description: 'Ethics, Integrity, Aptitude & Administrative Case Studies.',
      sortOrder: 5,
    },
    {
      id: 'sub_upsc_mains_opt',
      examId: 'upsc_cse_mains',
      name: 'Optional Subject',
      description: 'Optional paper structured evaluation & model answers.',
      sortOrder: 6,
    },
  ];

  const batch = writeBatch(db);
  let extraWrites = 0;

  for (const ex of extraQuestExams) {
    const ref = doc(db, 'exams', ex.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, { ...ex, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      examsAdded += 1;
      extraWrites += 1;
    }
  }

  for (const sub of extraQuestSubjects) {
    const ref = doc(db, 'subjects', sub.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, { ...sub, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      extraWrites += 1;
    }
  }

  for (const plan of DEFAULT_PASS_PLANS) {
    const ref = doc(db, 'pass_plans', plan.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, { ...plan, updatedAt: serverTimestamp() });
      extraWrites += 1;
    }
  }

  if (extraWrites > 0) await batch.commit();
  return { examsAdded, testsAdded, questionsAdded };
}

export interface AiArchitectBlueprint {
  category: ExamCategory;
  categoryName: string;
  organizationName: string;
  subExamName: string;
  testTitle: string;
  testDescription: string;
  testType: TestType;
  sectionLabel: string;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  allowSectionSwitching: boolean;
  sectionalTimers: SectionTimerConfig[];
  totalQuestions: number;
  topics: string[];
  questionFormats: QuestionType[];
  useSearchGrounding: boolean;
  isFreeSample: boolean;
  xpReward: number;
}

export async function planAiExamArchitect(prompt: string): Promise<AiArchitectBlueprint> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/ai-architect/plan', {
    method: 'POST',
    headers,
    body: JSON.stringify({ prompt }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    blueprint?: AiArchitectBlueprint;
    error?: string;
  };
  if (!res.ok || !data.blueprint) {
    throw new Error(data.error || 'Could not plan exam blueprint from prompt.');
  }
  return data.blueprint;
}

export async function executeAiExamArchitectStream(
  blueprint: AiArchitectBlueprint,
  onProgress: (info: {
    batchIndex: number;
    totalBatches: number;
    generatedCount: number;
    totalTarget: number;
    statusText: string;
  }) => void
): Promise<{ questions: GeneratedDraftQuestion[]; groundedWithSearch: boolean }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/admin/ai-architect/execute', {
    method: 'POST',
    headers,
    body: JSON.stringify({ blueprint }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'AI Exam Architect generation failed.');
  }
  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Streaming response unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let finalQuestions: GeneratedDraftQuestion[] = [];
  let groundedWithSearch = false;

  const handleEvent = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const raw = trimmed.slice(5).trim();
    if (!raw || raw === '[DONE]') return;
    try {
      const parsed = JSON.parse(raw) as {
        type?: string;
        batchIndex?: number;
        totalBatches?: number;
        generatedCount?: number;
        totalTarget?: number;
        statusText?: string;
        questions?: GeneratedDraftQuestion[];
        groundedWithSearch?: boolean;
        error?: string;
      };
      if (parsed.type === 'error' || parsed.error) {
        throw new Error(parsed.error || 'AI generation batch failed.');
      }
      if (parsed.type === 'progress') {
        onProgress({
          batchIndex: parsed.batchIndex ?? 1,
          totalBatches: parsed.totalBatches ?? 1,
          generatedCount: parsed.generatedCount ?? 0,
          totalTarget: parsed.totalTarget ?? blueprint.totalQuestions,
          statusText: parsed.statusText || 'Generating questions…',
        });
      } else if (parsed.type === 'complete' && Array.isArray(parsed.questions)) {
        finalQuestions = parsed.questions;
        groundedWithSearch = Boolean(parsed.groundedWithSearch);
      }
    } catch (e) {
      if (e instanceof Error && e.message && !e.message.includes('JSON')) {
        throw e;
      }
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const l of lines) handleEvent(l);
    }
    if (buffer.trim()) {
      for (const l of buffer.split(/\r?\n/)) handleEvent(l);
    }
  } finally {
    reader.releaseLock();
  }

  return { questions: finalQuestions, groundedWithSearch };
}

export async function saveAiArchitectTestBundle(params: {
  blueprint: AiArchitectBlueprint;
  questions: GeneratedDraftQuestion[];
  existingExams: Exam[];
  publishImmediately: boolean;
}): Promise<{ examId: string; testId: string; savedQuestions: number }> {
  const { blueprint, questions, existingExams, publishImmediately } = params;
  const findByName = (name: string, parentId: string) =>
    existingExams.find(
      (e) =>
        (e.parentId || '') === parentId &&
        e.name.trim().toLowerCase() === name.trim().toLowerCase()
    );

  const categoryNode =
    findByName(blueprint.categoryName, '') ||
    existingExams.find((e) => !e.parentId && e.category === blueprint.category);
  const categoryId = categoryNode
    ? categoryNode.id
    : await upsertExam({
        parentId: '',
        nodeType: 'category',
        name: blueprint.categoryName,
        shortCode: blueprint.categoryName.slice(0, 8).toUpperCase(),
        description: `${blueprint.categoryName} competitive exam preparation hub.`,
        badgeText: blueprint.categoryName.slice(0, 32),
        coverKey: 'economics_finance',
        category: blueprint.category,
        isActive: true,
        sortOrder: existingExams.length + 1,
      });

  const orgNode = findByName(blueprint.organizationName, categoryId);
  const orgId = orgNode
    ? orgNode.id
    : await upsertExam({
        parentId: categoryId,
        nodeType: 'organization',
        name: blueprint.organizationName,
        shortCode: blueprint.organizationName.slice(0, 10).toUpperCase(),
        description: `${blueprint.organizationName} official recruitment exam suite.`,
        badgeText: blueprint.organizationName.slice(0, 32),
        coverKey: 'economics_finance',
        category: blueprint.category,
        isActive: true,
        sortOrder: 1,
      });

  const subNode = findByName(blueprint.subExamName, orgId);
  const subExamId = subNode
    ? subNode.id
    : await upsertExam({
        parentId: orgId,
        nodeType: 'exam',
        name: blueprint.subExamName,
        shortCode: blueprint.subExamName.slice(0, 14).toUpperCase(),
        description: `${blueprint.subExamName} mock test series (+${blueprint.positiveMarks} / -${blueprint.negativeMarks}).`,
        badgeText: blueprint.subExamName.slice(0, 32),
        coverKey: 'economics_finance',
        category: blueprint.category,
        isActive: true,
        sortOrder: 1,
      });

  const maxScore = Math.max(1, questions.length * blueprint.positiveMarks);
  const testId = await upsertTest({
    examId: subExamId,
    subjectId: '',
    title: blueprint.testTitle,
    description: blueprint.testDescription,
    testType: blueprint.testType,
    sectionLabel: blueprint.sectionLabel || blueprint.subExamName,
    topicLabel: blueprint.topics.slice(0, 3).join(', '),
    durationMinutes: blueprint.durationMinutes,
    positiveMarks: blueprint.positiveMarks,
    negativeMarks: blueprint.negativeMarks,
    questionCount: questions.length,
    isFreeSample: blueprint.isFreeSample,
    isPublished: publishImmediately,
    allowSectionSwitching: blueprint.allowSectionSwitching,
    xpReward: blueprint.xpReward || 200,
    expectedCutoff: Number((maxScore * 0.6).toFixed(1)),
    sectionalTimers: blueprint.sectionalTimers || [],
    benchmarkAvgScore: Number((maxScore * 0.52).toFixed(1)),
    benchmarkTopperScore: Number((maxScore * 0.88).toFixed(1)),
  });

  const chunkSize = 350;
  for (let start = 0; start < questions.length; start += chunkSize) {
    const chunk = questions.slice(start, start + chunkSize);
    const batch = writeBatch(db);
    chunk.forEach((q, offset) => {
      const idx = start + offset;
      const qId = makeUniqueId('aiq');
      const docData: Record<string, unknown> = {
        id: qId,
        testId,
        examId: subExamId,
        subjectId: '',
        topic: (q.topic || 'General').trim().slice(0, LIMITS.topicMax),
        questionType: q.questionType || 'single_mcq',
        prompt: q.prompt.trim().slice(0, LIMITS.promptMax),
        options: q.options.map((o) => o.trim().slice(0, LIMITS.optionMax)),
        correctIndex: Math.max(0, Math.min(3, Math.floor(q.correctIndex))),
        explanation: q.explanation.trim().slice(0, LIMITS.explanationMax),
        difficulty: q.difficulty === 1 || q.difficulty === 3 ? q.difficulty : 2,
        status: publishImmediately ? 'approved' : 'draft',
        orderIndex: idx,
        isFreeSample: Boolean(blueprint.isFreeSample),
        isPublished: publishImmediately,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (q.passageOrSetData && q.passageOrSetData.trim()) {
        docData.passageOrSetData = q.passageOrSetData.trim().slice(0, 4000);
      }
      if (Array.isArray(q.statements) && q.statements.length > 0) {
        docData.statements = q.statements.slice(0, 8).map((s) => s.trim().slice(0, 400));
      }
      if (q.shortcutTip && q.shortcutTip.trim()) {
        docData.shortcutTip = q.shortcutTip.trim().slice(0, 600);
      }
      if (q.pyqTag && q.pyqTag.trim()) {
        docData.pyqTag = q.pyqTag.trim().slice(0, 80);
      }
      batch.set(doc(db, 'tests', testId, 'questions', qId), docData);
    });
    await batch.commit();
  }

  void logAdminActivity({
    action: publishImmediately ? 'AI Architect published test' : 'AI Architect queued draft test',
    category: 'manage_questions',
    targetLabel: blueprint.testTitle,
    details: `${questions.length} AI questions under ${blueprint.categoryName} → ${blueprint.organizationName} → ${blueprint.subExamName}`,
  });

  return { examId: subExamId, testId, savedQuestions: questions.length };
}

export async function updateQuestionReviewItem(
  testId: string,
  questionId: string,
  updates: {
    topic?: string;
    prompt?: string;
    options?: [string, string, string, string];
    correctIndex?: number;
    explanation?: string;
    shortcutTip?: string;
    status?: 'draft' | 'approved';
    isPublished?: boolean;
  }
): Promise<void> {
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.topic !== undefined) clean.topic = updates.topic.trim().slice(0, LIMITS.topicMax);
    if (updates.prompt !== undefined) clean.prompt = updates.prompt.trim().slice(0, LIMITS.promptMax);
    if (updates.options !== undefined) {
      clean.options = updates.options.map((o) => o.trim().slice(0, LIMITS.optionMax));
    }
    if (updates.correctIndex !== undefined) {
      clean.correctIndex = Math.max(0, Math.min(3, Math.floor(updates.correctIndex)));
    }
    if (updates.explanation !== undefined) {
      clean.explanation = updates.explanation.trim().slice(0, LIMITS.explanationMax);
    }
    if (updates.shortcutTip !== undefined) {
      clean.shortcutTip = updates.shortcutTip.trim().slice(0, 600);
    }
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.isPublished !== undefined) clean.isPublished = Boolean(updates.isPublished);

    await updateDoc(doc(db, 'tests', testId, 'questions', questionId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tests/${testId}/questions/${questionId}`);
  }
}

export async function bulkApproveTestQuestions(
  testId: string,
  questionIds: string[],
  alsoPublishTest = true
): Promise<void> {
  if (questionIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const qId of questionIds) {
      batch.update(doc(db, 'tests', testId, 'questions', qId), {
        status: 'approved',
        isPublished: true,
        updatedAt: serverTimestamp(),
      });
    }
    if (alsoPublishTest) {
      batch.update(doc(db, 'tests', testId), {
        isPublished: true,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    void logAdminActivity({
      action: 'Bulk approved draft questions',
      category: 'manage_questions',
      targetLabel: testId,
      details: `${questionIds.length} question(s) approved & published`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tests/${testId}/bulk_approve`);
  }
}

export async function generateWeakAreaRemedialDrill(payload: {
  examName: string;
  weakTopics: string[];
  recentWrongPrompts?: string[];
  count?: number;
}): Promise<TestQuestion[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/practice/generate-weak-variants', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    questions?: GeneratedDraftQuestion[];
    error?: string;
  };
  if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
    throw new Error(data.error || 'Could not generate weak-area practice questions.');
  }
  return data.questions.map((q, idx) => ({
    id: `remedial_${Date.now()}_${idx}`,
    testId: 'ai_weak_remedial',
    examId: 'remedial',
    subjectId: '',
    topic: q.topic || payload.weakTopics[0] || 'Remedial Drill',
    questionType: q.questionType || 'single_mcq',
    passageOrSetData: q.passageOrSetData,
    statements: q.statements,
    prompt: q.prompt,
    options: q.options,
    correctIndex: q.correctIndex,
    explanation: q.explanation,
    shortcutTip: q.shortcutTip,
    difficulty: q.difficulty || 2,
    pyqTag: q.pyqTag || 'AI Weak-Area Variant',
    status: 'approved',
    orderIndex: idx,
    isFreeSample: true,
    isPublished: true,
  }));
}

export async function updateUserProfileFields(
  uid: string,
  fields: Partial<
    Pick<UserProfile, 'displayName' | 'city' | 'state' | 'targetExam' | 'qualification'>
  >
): Promise<void> {
  if (!uid) return;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        ...fields,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}




