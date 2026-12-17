import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  categoryTagToLegacySlug,
  classifyPlanType,
  normalizeCategoryTag,
  pricingPlanToPassPlan,
  STARTER_PRICING_PLANS,
  type AccessScope,
  type ActiveUserPass,
  type PricingPlan,
} from './accessControl';
import type { CouponCode, ExamCategory, PassPurchase, UserProfile } from '../types/platform';

const VALID_LEGACY_CATEGORIES = new Set<ExamCategory>([
  'upsc_psc',
  'banking',
  'ssc',
  'capf_ac',
  'state_psc',
  'railways_insurance',
  'defence',
  'other',
]);

function sanitizeLegacyCategories(raw: unknown): ExamCategory[] {
  if (!Array.isArray(raw)) return [];
  const out: ExamCategory[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim() as ExamCategory;
    if (VALID_LEGACY_CATEGORIES.has(trimmed)) {
      out.push(trimmed);
    } else {
      const mapped = categoryTagToLegacySlug(trimmed);
      if (VALID_LEGACY_CATEGORIES.has(mapped)) out.push(mapped);
    }
  }
  return Array.from(new Set(out)).slice(0, 8);
}

function sanitizeAccessScope(scope: AccessScope): AccessScope {
  if (scope.isAllAccess) {
    return { isAllAccess: true, allowedCategories: [], allowedExams: [] };
  }
  const cleanCategories = Array.from(
    new Set(
      (scope.allowedCategories || [])
        .map((c) => normalizeCategoryTag(c))
        .filter((c) => c.length > 0 && c.length <= 40)
    )
  ).slice(0, 12);

  const cleanExams = Array.from(
    new Set(
      (scope.allowedExams || [])
        .map((e) => e.trim())
        .filter((e) => e.length > 0 && e.length <= 128)
    )
  ).slice(0, 50);

  return {
    isAllAccess: false,
    allowedCategories: cleanCategories,
    allowedExams: cleanExams,
  };
}

/**
 * Live listener for `pricing_plans` collection (publicly readable active plans;
 * admins can subscribe to all plans including inactive).
 */
export function subscribeToPricingPlans(
  includeInactive: boolean,
  onData: (plans: PricingPlan[]) => void
): Unsubscribe {
  const ref = collection(db, 'pricing_plans');
  const q = includeInactive
    ? query(ref, limit(100))
    : query(ref, where('isActive', '==', true), limit(100));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const data = d.data() as Partial<PricingPlan>;
          const scope: AccessScope = data.accessScope
            ? {
                isAllAccess: Boolean(data.accessScope.isAllAccess),
                allowedCategories: Array.isArray(data.accessScope.allowedCategories)
                  ? data.accessScope.allowedCategories
                  : [],
                allowedExams: Array.isArray(data.accessScope.allowedExams)
                  ? data.accessScope.allowedExams
                  : [],
              }
            : { isAllAccess: true, allowedCategories: [], allowedExams: [] };

          return {
            id: data.id || d.id,
            title: data.title || 'Untitled Pass',
            description: data.description || '',
            priceINR: Number(data.priceINR) || 0,
            validityDays: Number(data.validityDays) || 180,
            isActive: data.isActive !== false,
            badgeText: data.badgeText || undefined,
            sortOrder: Number(data.sortOrder) || 0,
            passType: data.passType || classifyPlanType({ accessScope: scope }),
            highlights: Array.isArray(data.highlights) ? data.highlights : [],
            accessScope: scope,
            updatedAt: data.updatedAt,
          } as PricingPlan;
        })
        .sort((a, b) => a.sortOrder - b.sortOrder || a.priceINR - b.priceINR);

      onData(items);
    },
    () => {
      // Gracefully fall back if collection is empty or rules pending
      onData([]);
    }
  );
}

/**
 * Live listener for `users/{uid}/active_passes` (independent per-purchase pass documents).
 */
export function subscribeToUserActivePasses(
  uid: string,
  onData: (passes: ActiveUserPass[]) => void
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'active_passes'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => {
        const data = d.data() as Partial<ActiveUserPass>;
        const scope: AccessScope = data.accessScope
          ? {
              isAllAccess: Boolean(data.accessScope.isAllAccess),
              allowedCategories: Array.isArray(data.accessScope.allowedCategories)
                ? data.accessScope.allowedCategories
                : [],
              allowedExams: Array.isArray(data.accessScope.allowedExams)
                ? data.accessScope.allowedExams
                : [],
            }
          : { isAllAccess: false, allowedCategories: [], allowedExams: [] };

        return {
          id: data.id || d.id,
          planId: data.planId || '',
          planTitle: data.planTitle || 'Active Pass',
          accessScope: scope,
          paymentId: data.paymentId || d.id,
          orderId: data.orderId || '',
          amountINR: typeof data.amountINR === 'number' ? data.amountINR : undefined,
          purchasedAt: data.purchasedAt || null,
          expiresAt: data.expiresAt || null,
          status: data.status || 'active',
        } as ActiveUserPass;
      });
      onData(items);
    },
    () => {
      onData([]);
    }
  );
}

/**
 * Admin CRUD: Creates or updates a dynamic pricing plan in `pricing_plans/{planId}`
 * and mirrors compatible fields to `pass_plans/{planId}` so legacy checkout/coupon
 * flows stay seamlessly synchronized.
 */
export async function savePricingPlan(
  plan: Omit<PricingPlan, 'updatedAt'>
): Promise<void> {
  const cleanId = plan.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  const cleanScope = sanitizeAccessScope(plan.accessScope);
  const cleanPassType = classifyPlanType({ passType: plan.passType, accessScope: cleanScope });
  const cleanHighlights = (plan.highlights || [])
    .map((h) => h.trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 8);

  const safeTitle = (plan.title || 'Exam Pass').trim().slice(0, 100);
  const rawDesc = (plan.description || '').trim();
  const safeDesc = (rawDesc.length >= 5 ? rawDesc : `${safeTitle} access pass`).slice(0, 260);

  const pricingPayload: Record<string, unknown> = {
    id: cleanId,
    title: safeTitle.length >= 2 ? safeTitle : 'Exam Pass',
    description: safeDesc,
    priceINR: Math.max(1, Math.min(100000, Math.floor(plan.priceINR))),
    validityDays: Math.max(1, Math.min(3650, Math.floor(plan.validityDays))),
    isActive: Boolean(plan.isActive),
    sortOrder: Math.max(0, Math.min(1000, Math.floor(plan.sortOrder))),
    passType: cleanPassType,
    highlights: cleanHighlights,
    accessScope: cleanScope,
    updatedAt: serverTimestamp(),
  };

  if (plan.badgeText && plan.badgeText.trim()) {
    pricingPayload.badgeText = plan.badgeText.trim().slice(0, 40);
  }

  // Legacy pass_plans mirror for backward compatibility
  const legacyPlan = pricingPlanToPassPlan({
    ...plan,
    id: cleanId,
    accessScope: cleanScope,
    passType: cleanPassType,
    highlights: cleanHighlights,
  });

  const legacyPayload: Record<string, unknown> = {
    id: cleanId,
    name: legacyPlan.name.slice(0, 80),
    description:
      legacyPlan.description.length >= 5
        ? legacyPlan.description.slice(0, 260)
        : `${legacyPlan.name} exam access pass`.slice(0, 260),
    priceInr: Math.max(1, Math.min(100000, Math.floor(legacyPlan.priceInr))),
    durationDays: Math.max(1, Math.min(3650, Math.floor(legacyPlan.durationDays))),
    allowedCategories: legacyPlan.allowedCategories || [],
    scopeLabel: (legacyPlan.scopeLabel || 'All Competitive Exams').slice(0, 80),
    isActive: Boolean(legacyPlan.isActive),
    isPopular: Boolean(legacyPlan.isPopular),
    sortOrder: Math.max(0, Math.min(1000, Math.floor(legacyPlan.sortOrder))),
    highlights: cleanHighlights,
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'pricing_plans', cleanId), pricingPayload);
    batch.set(doc(db, 'pass_plans', cleanId), legacyPayload);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `pricing_plans/${cleanId}`);
  }
}

export async function deletePricingPlan(planId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pricing_plans', planId));
    // Best-effort cleanup of mirror doc
    await deleteDoc(doc(db, 'pass_plans', planId)).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pricing_plans/${planId}`);
  }
}

export async function seedStarterPricingPlans(): Promise<number> {
  let count = 0;
  for (const plan of STARTER_PRICING_PLANS) {
    await savePricingPlan(plan);
    count += 1;
  }
  return count;
}

/**
 * Atomic, idempotent post-payment activation:
 * 1. Writes exact `accessScope` into `users/{uid}/active_passes/{paymentId}`
 *    (never overwrites previously purchased passes — union access guaranteed!).
 * 2. Logs immutable receipt in `payments/{paymentId}`.
 * 3. Updates legacy `passes/{passId}` and `users/{uid}` summary for backward compatibility.
 */
export async function activatePurchasedPassIdempotent(params: {
  profile: UserProfile;
  plan: PricingPlan;
  provider: 'razorpay' | 'demo' | 'free_coupon';
  orderId: string;
  paymentId: string;
  finalAmountInr: number;
  coupon?: CouponCode | null;
  couponDiscountInr?: number;
  walletUsedInr?: number;
}): Promise<{ activePass: ActiveUserPass; legacyReceipt: PassPurchase }> {
  const safePaymentId = params.paymentId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const nowMs = Date.now();
  const durationDays = Math.max(1, Math.floor(params.plan.validityDays));
  const expiresAt = Timestamp.fromMillis(nowMs + durationDays * 24 * 60 * 60 * 1000);
  const cleanScope = sanitizeAccessScope(params.plan.accessScope);

  const originalAmountInr = Math.max(1, Math.floor(params.plan.priceINR));
  const couponDiscountInr = Math.max(0, Math.floor(params.couponDiscountInr ?? 0));
  const walletUsedInr = Math.max(0, Math.floor(params.walletUsedInr ?? 0));
  const amountInr = Math.max(0, Math.min(originalAmountInr, Math.floor(params.finalAmountInr)));
  const hasVerifiedCoupon = Boolean(params.coupon && couponDiscountInr > 0);

  // Union update for legacy profile summary fields
  const legacyPlanCats: ExamCategory[] = cleanScope.isAllAccess
    ? []
    : Array.from(
        new Set(cleanScope.allowedCategories.map((c) => categoryTagToLegacySlug(c)))
      );
  const existingExpiryMs = params.profile.validUntil ? params.profile.validUntil.toMillis() : 0;
  const isExistingActive = existingExpiryMs > nowMs;
  const maxValidUntil =
    existingExpiryMs > expiresAt.toMillis() ? params.profile.validUntil! : expiresAt;
  const existingCats =
    isExistingActive && Array.isArray(params.profile.enrolledCategories)
      ? sanitizeLegacyCategories(params.profile.enrolledCategories)
      : [];
  const nextHasAllAccess =
    cleanScope.isAllAccess || Boolean(isExistingActive && params.profile.hasAllAccessPass === true);
  const nextEnrolledCategories = sanitizeLegacyCategories([...existingCats, ...legacyPlanCats]);
  const safePlanTitle =
    params.plan.title.trim().length >= 2 ? params.plan.title.trim().slice(0, 100) : 'Exam Pass';

  const activePassDoc = {
    id: safePaymentId,
    planId: params.plan.id,
    planTitle: safePlanTitle,
    accessScope: cleanScope,
    paymentId: safePaymentId,
    orderId: params.orderId.slice(0, 128),
    amountINR: amountInr,
    purchasedAt: serverTimestamp(),
    expiresAt,
    status: 'active' as const,
  };

  const paymentReceiptDoc = {
    id: safePaymentId,
    paymentId: safePaymentId,
    orderId: params.orderId.slice(0, 128),
    uid: params.profile.uid,
    planId: params.plan.id,
    planTitle: params.plan.title.slice(0, 100),
    amountINR: amountInr,
    currency: 'INR' as const,
    provider: params.provider,
    accessScope: cleanScope,
    status:
      params.provider === 'razorpay'
        ? ('captured' as const)
        : params.provider === 'free_coupon'
        ? ('free_coupon' as const)
        : ('demo' as const),
    createdAt: serverTimestamp(),
  };

  const legacyPassId = `pass_${safePaymentId}`.slice(0, 128);
  const legacyScopeLabel = cleanScope.isAllAccess
    ? 'All Competitive Exams'
    : [
        ...cleanScope.allowedCategories,
        ...cleanScope.allowedExams.map((e) => e.toUpperCase()),
      ]
        .join(' + ')
        .slice(0, 80) || 'Custom Exam Pass';

  const legacyPassDoc: Record<string, unknown> = {
    id: legacyPassId,
    userId: params.profile.uid,
    userEmail: (params.profile.email || params.profile.phone || '').slice(0, 200),
    planId: params.plan.id,
    planName: params.plan.title.slice(0, 100),
    allowedCategories: legacyPlanCats,
    scopeLabel: legacyScopeLabel,
    amountInr,
    originalAmountInr,
    couponDiscountInr,
    walletUsedInr,
    durationDays,
    paymentProvider: params.provider,
    razorpayOrderId: params.orderId.slice(0, 128),
    razorpayPaymentId: safePaymentId,
    status: 'active' as const,
    purchasedAt: serverTimestamp(),
    validUntil: expiresAt,
  };
  if (hasVerifiedCoupon && params.coupon) {
    legacyPassDoc.couponId = params.coupon.id.slice(0, 128);
    legacyPassDoc.couponCode = params.coupon.code.trim().toUpperCase().slice(0, 40);
  }

  try {
    const batch = writeBatch(db);
    // 1. Primary idempotent active pass + payment receipt
    batch.set(
      doc(db, 'users', params.profile.uid, 'active_passes', safePaymentId),
      activePassDoc
    );
    batch.set(doc(db, 'payments', safePaymentId), paymentReceiptDoc);

    // 2. Legacy profile summary & coupon counter update
    const userUpdates: Record<string, unknown> = {
      activePassPlanId: params.plan.id,
      activePassName: params.plan.title.slice(0, 100),
      validUntil: maxValidUntil,
      lastPassId: safePaymentId,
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

    // Best-effort legacy `/passes` receipt write (only if legacy pass_plans mirror exists)
    void setDoc(doc(db, 'passes', legacyPassId), legacyPassDoc).catch(() => {});

    const activePass: ActiveUserPass = {
      id: safePaymentId,
      planId: params.plan.id,
      planTitle: params.plan.title.slice(0, 100),
      accessScope: cleanScope,
      paymentId: safePaymentId,
      orderId: params.orderId.slice(0, 128),
      amountINR: amountInr,
      purchasedAt: Timestamp.fromMillis(nowMs),
      expiresAt,
      status: 'active',
    };

    const legacyReceipt: PassPurchase = {
      id: legacyPassId,
      userId: params.profile.uid,
      userEmail: (params.profile.email || params.profile.phone || '').slice(0, 200),
      planId: params.plan.id,
      planName: params.plan.title.slice(0, 100),
      allowedCategories: legacyPlanCats,
      scopeLabel: legacyScopeLabel,
      amountInr,
      originalAmountInr,
      couponId: hasVerifiedCoupon && params.coupon ? params.coupon.id : undefined,
      couponCode: hasVerifiedCoupon && params.coupon ? params.coupon.code : undefined,
      couponDiscountInr,
      walletUsedInr,
      durationDays,
      paymentProvider: params.provider,
      razorpayOrderId: params.orderId.slice(0, 128),
      razorpayPaymentId: safePaymentId,
      status: 'active',
      purchasedAt: Timestamp.fromMillis(nowMs),
      validUntil: expiresAt,
    };

    return { activePass, legacyReceipt };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${params.profile.uid}/active_passes/${safePaymentId}`
    );
  }
}

/**
 * Admin-only pass grant: grants a full dynamic PricingPlan directly to a student
 * by writing their `/users/{uid}/active_passes/{grantId}` entitlement and updating
 * their user profile summary without requiring student payment checkout.
 */
export async function adminGrantPricingPlanToUser(params: {
  targetUser: UserProfile;
  plan: PricingPlan;
  customDays?: number;
}): Promise<void> {
  const targetUid = (params.targetUser?.uid || '').trim();
  const planId = (params.plan?.id || '').trim();
  if (!targetUid || !planId) {
    throw new Error('Select a valid registered student and pass before granting access.');
  }
  const nowMs = Date.now();
  const durationDays = Math.max(
    1,
    Math.min(3650, Math.floor(params.customDays || params.plan.validityDays || 90))
  );
  const expiresAt = Timestamp.fromMillis(nowMs + durationDays * 24 * 60 * 60 * 1000);
  const cleanScope = sanitizeAccessScope(params.plan.accessScope);
  const grantId = `admin_grant_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const legacyPlanCats: ExamCategory[] = cleanScope.isAllAccess
    ? []
    : Array.from(
        new Set(cleanScope.allowedCategories.map((c) => categoryTagToLegacySlug(c)))
      );

  const existingExpiryMs = params.targetUser.validUntil
    ? params.targetUser.validUntil.toMillis()
    : 0;
  const isExistingActive = existingExpiryMs > nowMs;
  const maxValidUntil =
    existingExpiryMs > expiresAt.toMillis() ? params.targetUser.validUntil! : expiresAt;
  const existingCats =
    isExistingActive && Array.isArray(params.targetUser.enrolledCategories)
      ? sanitizeLegacyCategories(params.targetUser.enrolledCategories)
      : [];
  const nextHasAllAccess =
    cleanScope.isAllAccess ||
    Boolean(isExistingActive && params.targetUser.hasAllAccessPass === true);
  const nextEnrolledCategories = sanitizeLegacyCategories([...existingCats, ...legacyPlanCats]);
  const safePlanTitle =
    params.plan.title.trim().length >= 2 ? params.plan.title.trim().slice(0, 100) : 'Exam Pass';

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', params.targetUser.uid, 'active_passes', grantId), {
      id: grantId,
      planId: params.plan.id,
      planTitle: safePlanTitle,
      accessScope: cleanScope,
      paymentId: grantId,
      orderId: 'admin_grant',
      amountINR: 0,
      purchasedAt: serverTimestamp(),
      expiresAt,
      status: 'active',
    });

    batch.update(doc(db, 'users', params.targetUser.uid), {
      activePassPlanId: params.plan.id,
      activePassName: safePlanTitle,
      validUntil: maxValidUntil,
      lastPassId: grantId,
      enrolledCategories: nextEnrolledCategories,
      hasAllAccessPass: nextHasAllAccess,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `users/${params.targetUser.uid}/active_passes/${grantId}`
    );
  }
}

