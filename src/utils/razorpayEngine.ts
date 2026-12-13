import {
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  categoryTagToLegacySlug,
  normalizeCategoryTag,
  type AccessScope,
  type ActiveUserPass,
} from '../lib/accessControl';
import type {
  ExamCategory,
  PatronPerksRecord,
  PatronTierId,
  ScoreVaultPaymentRecord,
  ScoreVaultPaymentType,
  UnlockedItemRecord,
  UserProfile,
  VaultPatronEntry,
} from '../types/platform';

// =========================================================================
// Public Publishable Razorpay Test Key ID (NEVER store any Key Secret here)
// =========================================================================
export const RAZORPAY_CHECKOUT_URL = 'https://checkout.razorpay.com/v1/checkout.js';
export const RAZORPAY_PUBLIC_KEY_ID =
  (import.meta.env.VITE_RAZORPAY_KEY_ID as string | undefined)?.trim() ||
  'rzp_test_UBbWfdYGiOeu8N';

// =========================================================================
// Clean TypeScript Definitions for window.Razorpay
// =========================================================================
export interface RazorpaySuccessResponse {
  razorpay_payment_id: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
}

export interface RazorpayFailureResponse {
  error?: {
    code?: string;
    description?: string;
    source?: string;
    step?: string;
    reason?: string;
    metadata?: {
      order_id?: string;
      payment_id?: string;
    };
  };
}

export interface RazorpayCheckoutOptions {
  key: string;
  amount: number; // in paise
  currency: 'INR';
  name: string;
  description: string;
  order_id?: string;
  prefill?: {
    name?: string;
    email?: string;
    contact?: string;
  };
  theme?: {
    color?: string;
  };
  notes?: Record<string, string>;
  modal?: {
    ondismiss?: () => void;
    escape?: boolean;
    confirm_close?: boolean;
  };
  handler: (response: RazorpaySuccessResponse) => void;
}

export interface RazorpayInstance {
  open: () => void;
  close?: () => void;
  on: (event: 'payment.failed', callback: (response: RazorpayFailureResponse) => void) => void;
}

export interface RazorpayConstructor {
  new (options: RazorpayCheckoutOptions): RazorpayInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

// =========================================================================
// Gamified "Fuel the Vault" Patron Tiers
// =========================================================================
export interface PatronTierConfig {
  id: Exclude<PatronTierId, 'none'>;
  minAmountINR: number;
  suggestedAmountINR: number;
  title: string;
  emoji: string;
  badgeLabel: string;
  perkSummary: string;
  perks: string[];
  rank: number;
}

export const PATRON_TIERS: PatronTierConfig[] = [
  {
    id: 'vault_backer',
    minAmountINR: 10,
    suggestedAmountINR: 29,
    title: 'Chai for the Devs',
    emoji: '☕',
    badgeLabel: 'Vault Backer',
    perkSummary: 'Unlocks the Vault Backer badge on your @username profile.',
    perks: ['Vault Backer badge on @username profile'],
    rank: 1,
  },
  {
    id: 'server_booster',
    minAmountINR: 49,
    suggestedAmountINR: 49,
    title: 'Server Turbo Boost',
    emoji: '⚡',
    badgeLabel: 'Server Booster',
    perkSummary: 'Unlocks Server Booster badge + soft sage avatar ring.',
    perks: ['Server Booster badge on @username', 'Soft sage avatar ring across ScoreVault'],
    rank: 2,
  },
  {
    id: 'mock_patron',
    minAmountINR: 99,
    suggestedAmountINR: 99,
    title: 'Free-Mock Sponsor',
    emoji: '🛡️',
    badgeLabel: 'Mock Patron',
    perkSummary: 'Unlocks Mock Patron badge + exclusive Rainy Library sound in Focus Vault.',
    perks: [
      'Mock Patron badge + sage avatar ring',
      'Exclusive "Rainy Library" ambient sound in Focus Study Vault',
    ],
    rank: 3,
  },
  {
    id: 'vault_guardian',
    minAmountINR: 199,
    suggestedAmountINR: 199,
    title: 'Founding Vault Guardian',
    emoji: '👑',
    badgeLabel: 'Vault Guardian',
    perkSummary:
      'Gold-trim badge, Wall of Vault Guardians placement & all Patron Focus Vault themes.',
    perks: [
      'Vault Guardian gold-trim badge & sage avatar ring',
      'Featured on the public Wall of Vault Guardians',
      'Rainy Library audio + all Patron Focus Study Vault themes',
    ],
    rank: 4,
  },
];

export const PATRON_TIER_RANK: Record<PatronTierId, number> = {
  none: 0,
  vault_backer: 1,
  server_booster: 2,
  mock_patron: 3,
  vault_guardian: 4,
};

export function resolvePatronTierForAmount(amountINR: number): PatronTierConfig {
  if (amountINR >= 199) return PATRON_TIERS[3];
  if (amountINR >= 99) return PATRON_TIERS[2];
  if (amountINR >= 49) return PATRON_TIERS[1];
  return PATRON_TIERS[0];
}

export function getPatronTierById(tierId?: PatronTierId | null): PatronTierConfig | null {
  if (!tierId || tierId === 'none') return null;
  return PATRON_TIERS.find((t) => t.id === tierId) || null;
}

export function getHighestPatronTier(a: PatronTierId, b: PatronTierId): PatronTierId {
  return PATRON_TIER_RANK[a] >= PATRON_TIER_RANK[b] ? a : b;
}

export function computePatronPerkFlags(tierId: PatronTierId) {
  const rank = PATRON_TIER_RANK[tierId] || 0;
  return {
    hasBackerBadge: rank >= 1,
    hasSageAvatarRing: rank >= 2,
    hasRainyLibraryAudio: rank >= 3,
    hasGuardianThemes: rank >= 4,
    isWallOfGuardians: rank >= 4,
  };
}

// =========================================================================
// Singleton Cached Dynamic Script Loader for Razorpay Checkout
// =========================================================================
let razorpayLoaderPromise: Promise<RazorpayConstructor> | null = null;

export function loadRazorpayCheckoutScript(): Promise<RazorpayConstructor> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Razorpay Checkout is only available in a browser.'));
  }

  if (window.Razorpay) {
    return Promise.resolve(window.Razorpay);
  }

  if (razorpayLoaderPromise) {
    return razorpayLoaderPromise;
  }

  razorpayLoaderPromise = new Promise<RazorpayConstructor>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_URL}"]`
    );

    if (existing) {
      existing.addEventListener('load', () => {
        if (window.Razorpay) {
          resolve(window.Razorpay);
        } else {
          razorpayLoaderPromise = null;
          reject(new Error('Razorpay Checkout loaded without initializing window.Razorpay.'));
        }
      });
      existing.addEventListener('error', () => {
        razorpayLoaderPromise = null;
        reject(new Error('Unable to load Razorpay Checkout script.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_CHECKOUT_URL;
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) {
        resolve(window.Razorpay);
      } else {
        razorpayLoaderPromise = null;
        reject(new Error('Razorpay Checkout failed to initialize.'));
      }
    };
    script.onerror = () => {
      razorpayLoaderPromise = null;
      reject(new Error('Network error while loading Razorpay Checkout. Please retry.'));
    };
    document.body.appendChild(script);
  });

  return razorpayLoaderPromise;
}

// =========================================================================
// Helpers
// =========================================================================
function sanitizeCheckoutCopy(raw: string): string {
  // Strictly ensure no prohibited wording appears in Razorpay descriptions
  return raw
    .replace(/\bdonations?\b/gi, 'Vault Fuel')
    .replace(/\bdonate\b/gi, 'Fuel the Vault')
    .trim()
    .slice(0, 180);
}

function sanitizeDocId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length >= 2 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

function sanitizeAccessScopeForWrite(scope?: AccessScope): AccessScope {
  if (!scope || scope.isAllAccess) {
    return { isAllAccess: true, allowedCategories: [], allowedExams: [] };
  }
  return {
    isAllAccess: false,
    allowedCategories: Array.from(
      new Set(
        (scope.allowedCategories || [])
          .map((c) => normalizeCategoryTag(c))
          .filter((c) => c.length > 0 && c.length <= 40)
      )
    ).slice(0, 12),
    allowedExams: Array.from(
      new Set(
        (scope.allowedExams || [])
          .map((e) => e.trim())
          .filter((e) => e.length > 0 && e.length <= 128)
      )
    ).slice(0, 40),
  };
}

// =========================================================================
// Unified Launch Helper: launchScoreVaultCheckout
// =========================================================================
export interface LaunchScoreVaultCheckoutParams {
  paymentType: ScoreVaultPaymentType;
  itemId: string;
  title: string;
  description?: string;
  amountINR: number;
  metadata?: Record<string, string | number | boolean | undefined>;
  profile?: UserProfile | null;
  /** Required for paymentType === 'exam_pass' */
  passConfig?: {
    planId: string;
    planTitle: string;
    validityDays: number;
    accessScope: AccessScope;
    orderId?: string;
  };
  /** Optional quantity for duel_flair (defaults to 1 Golden Challenge Frame) */
  duelFrameCount?: number;
  onRequireAuth?: () => void;
  onDismiss?: () => void;
  onFailure?: (message: string) => void;
  onSuccess?: (result: ScoreVaultCheckoutSuccessResult) => void;
}

export interface ScoreVaultCheckoutSuccessResult {
  paymentId: string;
  paymentType: ScoreVaultPaymentType;
  itemId: string;
  title: string;
  amountINR: number;
  activePass?: ActiveUserPass;
  patronTier?: PatronTierConfig;
  duelFramesAdded?: number;
}

export async function launchScoreVaultCheckout(
  params: LaunchScoreVaultCheckoutParams
): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    if (params.onRequireAuth) {
      params.onRequireAuth();
    } else {
      window.dispatchEvent(
        new CustomEvent('scorevault:require-auth', {
          detail: {
            returnPath: window.location.pathname + window.location.search,
            reason: 'Sign in to complete your ScoreVault checkout.',
          },
        })
      );
    }
    return false;
  }

  const cleanAmountINR = Math.max(1, Math.round(Number(params.amountINR) || 0));
  const amountPaise = Math.round(cleanAmountINR * 100);
  const safeTitle = sanitizeCheckoutCopy(params.title || 'ScoreVault Unlock').slice(0, 100);
  const safeDescription = sanitizeCheckoutCopy(params.description || safeTitle);
  const safeItemId = sanitizeDocId(params.itemId, params.paymentType);

  let RazorpayCtor: RazorpayConstructor;
  try {
    RazorpayCtor = await loadRazorpayCheckoutScript();
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Could not open Razorpay Checkout right now. Please try again.';
    params.onFailure?.(msg);
    return false;
  }

  const resolvedUsername =
    params.profile?.usernameLower ||
    params.profile?.username ||
    '';
  const resolvedDisplayName =
    params.profile?.displayName ||
    currentUser.displayName ||
    (resolvedUsername ? `@${resolvedUsername}` : 'ScoreVault Learner');
  const resolvedEmail = params.profile?.email || currentUser.email || '';

  const stringNotes: Record<string, string> = {
    uid: currentUser.uid,
    username: resolvedUsername,
    paymentType: params.paymentType,
    itemId: safeItemId,
  };

  if (params.metadata) {
    for (const [k, v] of Object.entries(params.metadata)) {
      if (v !== undefined && v !== null) {
        stringNotes[k.slice(0, 40)] = String(v).slice(0, 120);
      }
    }
  }

  let settled = false;

  const rzp = new RazorpayCtor({
    key: RAZORPAY_PUBLIC_KEY_ID,
    amount: amountPaise,
    currency: 'INR',
    name: 'ScoreVault',
    description: safeDescription,
    prefill: {
      name: resolvedDisplayName,
      email: resolvedEmail,
      contact: params.profile?.phone || currentUser.phoneNumber || undefined,
    },
    theme: {
      color: '#4A7C59',
    },
    notes: stringNotes,
    modal: {
      ondismiss: () => {
        if (!settled) {
          params.onDismiss?.();
        }
      },
    },
    handler: (response: RazorpaySuccessResponse) => {
      settled = true;
      void persistScoreVaultPaymentAndEntitlement({
        response,
        params,
        uid: currentUser.uid,
        username: resolvedUsername,
        displayName: resolvedDisplayName,
        userEmail: resolvedEmail,
        cleanAmountINR,
        safeTitle,
        safeItemId,
      })
        .then((result) => {
          params.onSuccess?.(result);
        })
        .catch((err) => {
          const msg =
            err instanceof Error
              ? err.message
              : 'Payment succeeded, but saving your unlock encountered a hiccup. Please contact support with your payment ID.';
          params.onFailure?.(msg);
        });
    },
  });

  rzp.on('payment.failed', (failureResp: RazorpayFailureResponse) => {
    settled = true;
    const reason =
      failureResp?.error?.description ||
      failureResp?.error?.reason ||
      'Payment could not be completed. No amount was charged — tap to retry.';
    params.onFailure?.(reason);
  });

  rzp.open();
  return true;
}

// =========================================================================
// Atomic Firestore Ledger + Entitlement / Perk Persistence
// =========================================================================
async function persistScoreVaultPaymentAndEntitlement(input: {
  response: RazorpaySuccessResponse;
  params: LaunchScoreVaultCheckoutParams;
  uid: string;
  username: string;
  displayName: string;
  userEmail: string;
  cleanAmountINR: number;
  safeTitle: string;
  safeItemId: string;
}): Promise<ScoreVaultCheckoutSuccessResult> {
  const {
    response,
    params,
    uid,
    username,
    displayName,
    userEmail,
    cleanAmountINR,
    safeTitle,
    safeItemId,
  } = input;

  const rawPaymentId =
    response.razorpay_payment_id || `pay_sv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const paymentId = sanitizeDocId(rawPaymentId, 'pay');
  const orderId = sanitizeDocId(
    response.razorpay_order_id || params.passConfig?.orderId || `ord_${paymentId}`,
    'ord'
  );

  // Build sanitized flat metadata map for ledger
  const flatMeta: Record<string, string | number | boolean> = {};
  if (params.metadata) {
    for (const [k, v] of Object.entries(params.metadata)) {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        flatMeta[k.slice(0, 40)] = typeof v === 'string' ? v.slice(0, 120) : v;
      }
    }
  }

  const batch = writeBatch(db);
  const paymentDoc: Record<string, unknown> = {
    id: paymentId,
    paymentId,
    orderId,
    uid,
    username: username.slice(0, 40),
    userEmail: userEmail.slice(0, 200),
    paymentType: params.paymentType,
    itemId: safeItemId,
    title: safeTitle,
    amountINR: cleanAmountINR,
    currency: 'INR',
    provider: 'razorpay',
    status: 'test_captured',
    createdAt: serverTimestamp(),
  };
  if (Object.keys(flatMeta).length > 0) {
    paymentDoc.metadata = flatMeta;
  }

  let activePassResult: ActiveUserPass | undefined;
  let patronTierResult: PatronTierConfig | undefined;
  let duelFramesAdded: number | undefined;

  // 1. Flow A: Exam Pass
  if (params.paymentType === 'exam_pass' && params.passConfig) {
    const cleanScope = sanitizeAccessScopeForWrite(params.passConfig.accessScope);
    const validityDays = Math.max(1, Math.min(3650, Math.floor(params.passConfig.validityDays || 180)));
    const nowMs = Date.now();
    const expiresAt = Timestamp.fromMillis(nowMs + validityDays * 24 * 60 * 60 * 1000);
    const cleanPlanId = sanitizeDocId(params.passConfig.planId, 'plan');
    const cleanPlanTitle = sanitizeCheckoutCopy(params.passConfig.planTitle).slice(0, 100);

    paymentDoc.planId = cleanPlanId;
    paymentDoc.planTitle = cleanPlanTitle;
    paymentDoc.accessScope = cleanScope;

    batch.set(doc(db, 'users', uid, 'active_passes', paymentId), {
      id: paymentId,
      paymentId,
      orderId,
      planId: cleanPlanId,
      planTitle: cleanPlanTitle,
      accessScope: cleanScope,
      amountINR: cleanAmountINR,
      purchasedAt: serverTimestamp(),
      expiresAt,
      status: 'active',
    });

    // Update legacy user profile union summary safely if user doc exists
    const profile = params.profile;
    if (profile) {
      const legacyPlanCats: ExamCategory[] = cleanScope.isAllAccess
        ? []
        : Array.from(
            new Set(cleanScope.allowedCategories.map((c) => categoryTagToLegacySlug(c)))
          );
      const existingExpiryMs = profile.validUntil ? profile.validUntil.toMillis() : 0;
      const isExistingActive = existingExpiryMs > nowMs;
      const maxValidUntil =
        existingExpiryMs > expiresAt.toMillis() ? profile.validUntil! : expiresAt;
      const existingCats =
        isExistingActive && Array.isArray(profile.enrolledCategories)
          ? profile.enrolledCategories
          : [];
      const nextHasAllAccess =
        cleanScope.isAllAccess || Boolean(isExistingActive && profile.hasAllAccessPass === true);
      const nextEnrolledCategories = Array.from(new Set([...existingCats, ...legacyPlanCats]));

      batch.update(doc(db, 'users', uid), {
        activePassPlanId: cleanPlanId,
        activePassName: cleanPlanTitle,
        validUntil: maxValidUntil,
        lastPassId: paymentId,
        enrolledCategories: nextEnrolledCategories,
        hasAllAccessPass: nextHasAllAccess,
        updatedAt: serverTimestamp(),
      });
    }

    activePassResult = {
      id: paymentId,
      planId: cleanPlanId,
      planTitle: cleanPlanTitle,
      accessScope: cleanScope,
      paymentId,
      orderId,
      amountINR: cleanAmountINR,
      purchasedAt: Timestamp.fromMillis(nowMs),
      expiresAt,
      status: 'active',
    };
  }

  // 2. Flow B: Single Mock Test / PYQ Pack Unlock
  if (params.paymentType === 'single_unlock') {
    batch.set(doc(db, 'users', uid, 'unlocked_items', safeItemId), {
      id: safeItemId,
      itemId: safeItemId,
      paymentId,
      title: safeTitle,
      amountINR: cleanAmountINR,
      itemType: 'single_unlock',
      unlockedAt: serverTimestamp(),
    });
  }

  // 3. Flow C: Gamified "Fuel the Vault" Patron System
  if (params.paymentType === 'vault_fuel') {
    const earnedTier = resolvePatronTierForAmount(cleanAmountINR);
    patronTierResult = earnedTier;
    paymentDoc.tierId = earnedTier.id;
    paymentDoc.tierLabel = earnedTier.badgeLabel;

    // Fetch existing perks so we upgrade monotonically (never downgrade)
    let existingPerks: Partial<PatronPerksRecord> | null = null;
    try {
      const perksSnap = await getDoc(doc(db, 'users', uid, 'patron_perks', 'current'));
      if (perksSnap.exists()) {
        existingPerks = perksSnap.data() as Partial<PatronPerksRecord>;
      }
    } catch {
      existingPerks = null;
    }

    const prevTier: PatronTierId = (existingPerks?.tierId as PatronTierId) || 'none';
    const nextTierId = getHighestPatronTier(prevTier, earnedTier.id);
    const nextTierObj = getPatronTierById(nextTierId) || earnedTier;
    const flags = computePatronPerkFlags(nextTierId);

    batch.set(doc(db, 'users', uid, 'patron_perks', 'current'), {
      uid,
      tierId: nextTierId,
      tierLabel: nextTierObj.badgeLabel,
      totalFuelINR: (Number(existingPerks?.totalFuelINR) || 0) + cleanAmountINR,
      contributionsCount: (Number(existingPerks?.contributionsCount) || 0) + 1,
      hasBackerBadge: flags.hasBackerBadge,
      hasSageAvatarRing: flags.hasSageAvatarRing,
      hasRainyLibraryAudio: flags.hasRainyLibraryAudio,
      hasGuardianThemes: flags.hasGuardianThemes,
      isWallOfGuardians: flags.isWallOfGuardians,
      goldenDuelFrames: Number(existingPerks?.goldenDuelFrames) || 0,
      lastPaymentId: paymentId,
      updatedAt: serverTimestamp(),
    });

    // Public patron strip (zero PII: never store email or phone)
    batch.set(doc(db, 'vault_patrons', paymentId), {
      id: paymentId,
      paymentId,
      uid,
      username: username.slice(0, 40),
      displayName: displayName.slice(0, 80),
      tierId: earnedTier.id,
      tierLabel: earnedTier.badgeLabel,
      amountINR: cleanAmountINR,
      createdAt: serverTimestamp(),
    });
  }

  // 4. Flow D: Cosmetic "Golden Challenge Frame" Duel Flair
  if (params.paymentType === 'duel_flair') {
    const framesToAdd = Math.max(1, Math.min(20, Math.floor(params.duelFrameCount || 1)));
    duelFramesAdded = framesToAdd;

    let existingPerks: Partial<PatronPerksRecord> | null = null;
    try {
      const perksSnap = await getDoc(doc(db, 'users', uid, 'patron_perks', 'current'));
      if (perksSnap.exists()) {
        existingPerks = perksSnap.data() as Partial<PatronPerksRecord>;
      }
    } catch {
      existingPerks = null;
    }

    const currentTier: PatronTierId = (existingPerks?.tierId as PatronTierId) || 'none';
    const currentTierObj = getPatronTierById(currentTier);
    const flags = computePatronPerkFlags(currentTier);

    batch.set(doc(db, 'users', uid, 'patron_perks', 'current'), {
      uid,
      tierId: currentTier,
      tierLabel: currentTierObj?.badgeLabel || 'Standard',
      totalFuelINR: Number(existingPerks?.totalFuelINR) || 0,
      contributionsCount: Number(existingPerks?.contributionsCount) || 0,
      hasBackerBadge: flags.hasBackerBadge,
      hasSageAvatarRing: flags.hasSageAvatarRing,
      hasRainyLibraryAudio: flags.hasRainyLibraryAudio,
      hasGuardianThemes: flags.hasGuardianThemes,
      isWallOfGuardians: flags.isWallOfGuardians,
      goldenDuelFrames: (Number(existingPerks?.goldenDuelFrames) || 0) + framesToAdd,
      lastPaymentId: paymentId,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', uid, 'unlocked_items', paymentId), {
      id: paymentId,
      itemId: safeItemId,
      paymentId,
      title: safeTitle,
      amountINR: cleanAmountINR,
      itemType: 'duel_flair',
      unlockedAt: serverTimestamp(),
    });
  }

  // Always write atomic ledger entry to payments/{paymentId}
  batch.set(doc(db, 'payments', paymentId), paymentDoc);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payments/${paymentId}`);
  }

  // Best-effort sync of public Patron badge onto public_profiles/{usernameLower}
  if (params.paymentType === 'vault_fuel' && username) {
    const handle = username.trim().toLowerCase();
    if (handle.length >= 3) {
      const nextTierId = patronTierResult?.id || 'vault_backer';
      void updateDoc(doc(db, 'public_profiles', handle), {
        patronTier: nextTierId,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }

  return {
    paymentId,
    paymentType: params.paymentType,
    itemId: safeItemId,
    title: safeTitle,
    amountINR: cleanAmountINR,
    activePass: activePassResult,
    patronTier: patronTierResult,
    duelFramesAdded,
  };
}

// =========================================================================
// Live Firestore Subscriptions for Entitlements, Patrons & Admin Ledger
// =========================================================================
export function subscribeToUnlockedItems(
  uid: string,
  onData: (items: UnlockedItemRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'unlocked_items'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() as Partial<UnlockedItemRecord>;
        return {
          id: data.id || d.id,
          itemId: data.itemId || d.id,
          paymentId: data.paymentId || d.id,
          title: data.title || 'Unlocked Item',
          amountINR: Number(data.amountINR) || 0,
          itemType: data.itemType || 'single_unlock',
          unlockedAt: data.unlockedAt,
        } as UnlockedItemRecord;
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeToPatronPerks(
  uid: string,
  onData: (perks: PatronPerksRecord | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'users', uid, 'patron_perks', 'current'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data() as Partial<PatronPerksRecord>;
      const tierId: PatronTierId = (data.tierId as PatronTierId) || 'none';
      const flags = computePatronPerkFlags(tierId);
      onData({
        uid: data.uid || uid,
        tierId,
        tierLabel: data.tierLabel || getPatronTierById(tierId)?.badgeLabel || 'Standard',
        totalFuelINR: Number(data.totalFuelINR) || 0,
        contributionsCount: Number(data.contributionsCount) || 0,
        hasBackerBadge: Boolean(data.hasBackerBadge ?? flags.hasBackerBadge),
        hasSageAvatarRing: Boolean(data.hasSageAvatarRing ?? flags.hasSageAvatarRing),
        hasRainyLibraryAudio: Boolean(data.hasRainyLibraryAudio ?? flags.hasRainyLibraryAudio),
        hasGuardianThemes: Boolean(data.hasGuardianThemes ?? flags.hasGuardianThemes),
        isWallOfGuardians: Boolean(data.isWallOfGuardians ?? flags.isWallOfGuardians),
        goldenDuelFrames: Number(data.goldenDuelFrames) || 0,
        lastPaymentId: data.lastPaymentId,
        updatedAt: data.updatedAt,
      });
    },
    () => {
      onData(null);
    }
  );
}

export function subscribeToVaultPatrons(
  onData: (entries: VaultPatronEntry[]) => void
): Unsubscribe {
  const q = query(collection(db, 'vault_patrons'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Partial<VaultPatronEntry>;
          return {
            id: data.id || d.id,
            paymentId: data.paymentId || d.id,
            uid: data.uid || '',
            username: data.username || '',
            displayName: data.displayName || 'Vault Supporter',
            tierId: (data.tierId as PatronTierId) || 'vault_backer',
            tierLabel: data.tierLabel || 'Vault Backer',
            amountINR: Number(data.amountINR) || 0,
            createdAt: data.createdAt,
          } as VaultPatronEntry;
        })
        .sort((a, b) => {
          const at = a.createdAt?.toMillis?.() || 0;
          const bt = b.createdAt?.toMillis?.() || 0;
          return bt - at;
        });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeToAllPaymentsAdmin(
  onData: (payments: ScoreVaultPaymentRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'payments'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Partial<ScoreVaultPaymentRecord> & {
            planId?: string;
            planTitle?: string;
          };
          const inferredType: ScoreVaultPaymentType =
            data.paymentType || (data.planId ? 'exam_pass' : 'vault_fuel');
          return {
            id: data.id || d.id,
            paymentId: data.paymentId || d.id,
            orderId: data.orderId,
            uid: data.uid || '',
            username: data.username || '',
            userEmail: data.userEmail || '',
            paymentType: inferredType,
            itemId: data.itemId || data.planId || d.id,
            title: data.title || data.planTitle || 'ScoreVault Transaction',
            amountINR: Number(data.amountINR) || 0,
            currency: 'INR',
            provider: data.provider || 'razorpay',
            status: data.status || 'test_captured',
            planId: data.planId,
            planTitle: data.planTitle,
            tierId: data.tierId,
            tierLabel: data.tierLabel,
            metadata: data.metadata,
            createdAt: data.createdAt,
          } as ScoreVaultPaymentRecord;
        })
        .sort((a, b) => {
          const at =
            typeof a.createdAt === 'number' ? a.createdAt : a.createdAt?.toMillis?.() || 0;
          const bt =
            typeof b.createdAt === 'number' ? b.createdAt : b.createdAt?.toMillis?.() || 0;
          return bt - at;
        });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export async function consumeGoldenDuelFrame(uid: string): Promise<boolean> {
  try {
    const ref = doc(db, 'users', uid, 'patron_perks', 'current');
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    const frames = Number(snap.data()?.goldenDuelFrames) || 0;
    if (frames <= 0) return false;
    await updateDoc(ref, {
      goldenDuelFrames: increment(-1),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}
