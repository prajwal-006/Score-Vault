import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  getSubscriptionPlanById,
  SUBSCRIPTION_PLANS,
} from '../data/subscriptionPlans';
import {
  loadRazorpayCheckoutScript,
  RAZORPAY_PUBLIC_KEY_ID,
  type RazorpayCheckoutOptions,
  type RazorpayFailureResponse,
  type RazorpaySuccessResponse,
} from '../utils/razorpayEngine';
import type {
  BillingType,
  PricingPlan,
  ScoreVaultPaymentRecord,
  SubscriptionPlanConfig,
  SubscriptionStatus,
  UserProfile,
  UserSubscriptionRecord,
} from '../types/platform';

// Extend Razorpay checkout options cleanly for subscription_id
interface RazorpaySubscriptionCheckoutOptions extends Omit<RazorpayCheckoutOptions, 'amount' | 'currency'> {
  subscription_id?: string;
  amount?: number;
  currency?: 'INR';
  handler: (response: RazorpaySuccessResponse & { razorpay_subscription_id?: string }) => void;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in to continue.');
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

function toEpochMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function mapSubscriptionDoc(id: string, raw: Record<string, unknown>): UserSubscriptionRecord {
  const amountPaise =
    Number(raw.amountPaise) || Math.round((Number(raw.amountINR) || 0) * 100);
  const amountINR = Number(raw.amountINR) || Math.round(amountPaise / 100);
  return {
    id,
    userId: String(raw.userId || raw.uid || ''),
    uid: String(raw.uid || raw.userId || ''),
    userEmail: typeof raw.userEmail === 'string' ? raw.userEmail : '',
    userName: typeof raw.userName === 'string' ? raw.userName : '',
    razorpaySubscriptionId: String(raw.razorpaySubscriptionId || id),
    razorpayPaymentId:
      typeof raw.razorpayPaymentId === 'string' ? raw.razorpayPaymentId : undefined,
    razorpayPlanId: typeof raw.razorpayPlanId === 'string' ? raw.razorpayPlanId : undefined,
    planId: String(raw.planId || 'monthly_pro'),
    planName: String(
      raw.planName || getSubscriptionPlanById(String(raw.planId || ''))?.name || 'Pro Subscription'
    ),
    billingType: (raw.billingType as BillingType) || 'autopay',
    status: (raw.status as SubscriptionStatus) || 'created',
    currentPeriodEnd: toEpochMs(raw.currentPeriodEnd),
    proAccessUntil: toEpochMs(raw.proAccessUntil || raw.currentPeriodEnd),
    graceUntil: raw.graceUntil ? toEpochMs(raw.graceUntil) : null,
    cancelAtCycleEnd: Boolean(raw.cancelAtCycleEnd),
    amountPaise,
    amountINR,
    interval:
      (raw.interval as 'monthly' | 'quarterly' | 'one_time') ||
      getSubscriptionPlanById(String(raw.planId || ''))?.interval ||
      'monthly',
    webhookEventId: typeof raw.webhookEventId === 'string' ? raw.webhookEventId : undefined,
    manualAccessNote: typeof raw.manualAccessNote === 'string' ? raw.manualAccessNote : undefined,
    createdAt: raw.createdAt as Timestamp | number | undefined,
    updatedAt: raw.updatedAt as Timestamp | number | undefined,
  };
}

// =========================================================================
// 1. Live Firestore Listeners for Subscriptions, User Payments & Plans
// =========================================================================
export function subscribeToUserSubscriptions(
  uid: string,
  onData: (subs: UserSubscriptionRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'subscriptions'), where('userId', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapSubscriptionDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.currentPeriodEnd || 0) - (a.currentPeriodEnd || 0));
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeToAllSubscriptionsAdmin(
  onData: (subs: UserSubscriptionRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'subscriptions'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapSubscriptionDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => toEpochMs(b.updatedAt || b.createdAt) - toEpochMs(a.updatedAt || a.createdAt));
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeToUserPayments(
  uid: string,
  onData: (payments: ScoreVaultPaymentRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'payments'), where('uid', '==', uid), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data() as Partial<ScoreVaultPaymentRecord>;
          const amountINR =
            Number(data.amountINR) || Math.round((Number(data.amountPaise) || 0) / 100);
          return {
            id: data.id || d.id,
            paymentId: data.paymentId || data.razorpayPaymentId || d.id,
            razorpayPaymentId: data.razorpayPaymentId || data.paymentId || d.id,
            razorpaySubscriptionId: data.razorpaySubscriptionId,
            orderId: data.orderId,
            uid: data.uid || data.userId || uid,
            userId: data.userId || data.uid || uid,
            username: data.username || '',
            userEmail: data.userEmail || '',
            paymentType: data.paymentType || (data.razorpaySubscriptionId ? 'subscription' : 'exam_pass'),
            billingType: data.billingType || (data.razorpaySubscriptionId ? 'autopay' : 'one_time'),
            itemId: data.itemId || data.planId || d.id,
            title: data.title || data.planTitle || 'Score Vault Pass',
            amountINR,
            amountPaise: Number(data.amountPaise) || Math.round(amountINR * 100),
            currency: 'INR',
            provider: data.provider || 'razorpay',
            status: data.status || 'captured',
            planId: data.planId,
            planTitle: data.planTitle,
            refundId: data.refundId,
            refundedAmountPaise: data.refundedAmountPaise,
            webhookEventId: data.webhookEventId,
            createdAt: data.createdAt,
          } as ScoreVaultPaymentRecord;
        })
        .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt));
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeToBillingPlans(
  onData: (plans: SubscriptionPlanConfig[]) => void
): Unsubscribe {
  const q = query(collection(db, 'plans'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onData(SUBSCRIPTION_PLANS);
        return;
      }
      const byId = new Map<string, SubscriptionPlanConfig>(
        SUBSCRIPTION_PLANS.map((p) => [p.id, p])
      );
      for (const d of snap.docs) {
        const raw = d.data() as Partial<SubscriptionPlanConfig>;
        const existing = byId.get(d.id);
        if (raw.billingType === 'autopay' && raw.isActive !== false) {
          byId.set(d.id, {
            ...(existing || SUBSCRIPTION_PLANS[0]),
            ...raw,
            id: d.id,
            amountPaise:
              Number(raw.amountPaise) ||
              Math.round((Number(raw.amountINR) || existing?.amountINR || 149) * 100),
            amountINR:
              Number(raw.amountINR) ||
              Math.round((Number(raw.amountPaise) || existing?.amountPaise || 14900) / 100),
          });
        }
      }
      onData(Array.from(byId.values()).filter((p) => p.isActive));
    },
    () => {
      onData(SUBSCRIPTION_PLANS);
    }
  );
}

// =========================================================================
// 2. Student Checkout Flows (AutoPay Subscription + One-Time Pack)
// =========================================================================
export interface CreateSubscriptionResponse {
  subscription_id: string;
  key_id: string;
  planId: string;
  planName: string;
  amountPaise: number;
  amountINR: number;
  validityDays: number;
  mode: 'razorpay_subscription' | 'razorpay_test_direct';
}

export async function createRazorpaySubscriptionApi(
  planId: string
): Promise<CreateSubscriptionResponse> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/billing/create-subscription', {
    method: 'POST',
    headers,
    body: JSON.stringify({ planId }),
  });
  const data = (await resp.json().catch(() => ({}))) as Partial<CreateSubscriptionResponse> & {
    error?: string;
  };
  if (!resp.ok || !data.subscription_id) {
    throw new Error(data.error || 'Could not initialize subscription checkout.');
  }
  return data as CreateSubscriptionResponse;
}

let activeSubscriptionCheckout = false;
let activeOneTimeCheckout = false;

export async function launchSubscriptionCheckout(params: {
  plan: SubscriptionPlanConfig;
  profile?: UserProfile | null;
  onRequireAuth?: () => void;
  onDismiss?: () => void;
  onFailure?: (message: string) => void;
  onSuccess?: (result: {
    subscriptionId: string;
    paymentId: string;
    planName: string;
    currentPeriodEnd: number;
  }) => void;
}): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) {
    params.onRequireAuth?.();
    return false;
  }
  if (activeSubscriptionCheckout) {
    return false;
  }
  activeSubscriptionCheckout = true;

  let serverSub: CreateSubscriptionResponse;
  try {
    serverSub = await createRazorpaySubscriptionApi(params.plan.id);
  } catch (err) {
    activeSubscriptionCheckout = false;
    params.onFailure?.(
      err instanceof Error ? err.message : 'Unable to start Razorpay subscription.'
    );
    return false;
  }

  let RazorpayCtor;
  try {
    RazorpayCtor = await loadRazorpayCheckoutScript();
  } catch (err) {
    activeSubscriptionCheckout = false;
    params.onFailure?.(
      err instanceof Error ? err.message : 'Unable to load Razorpay Checkout.'
    );
    return false;
  }

  const displayName = params.profile?.displayName || user.displayName || 'Score Vault Student';
  const email = params.profile?.email || user.email || '';
  const keyId = serverSub.key_id || RAZORPAY_PUBLIC_KEY_ID;
  let settled = false;

  const checkoutOptions: RazorpaySubscriptionCheckoutOptions = {
    key: keyId,
    name: 'Score Vault',
    description: `${params.plan.name} · AutoPay (${params.plan.interval === 'quarterly' ? 'Every 3 Months' : 'Monthly'})`,
    ...(serverSub.mode === 'razorpay_subscription'
      ? { subscription_id: serverSub.subscription_id }
      : {
          amount: serverSub.amountPaise || params.plan.amountPaise,
          currency: 'INR' as const,
        }),
    prefill: {
      name: displayName,
      email,
      contact: params.profile?.phone || user.phoneNumber || undefined,
    },
    theme: { color: '#4A7C59' },
    notes: {
      userId: user.uid,
      planId: params.plan.id,
      billingType: 'autopay',
      subscriptionId: serverSub.subscription_id,
    },
    modal: {
      ondismiss: () => {
        activeSubscriptionCheckout = false;
        if (!settled) params.onDismiss?.();
      },
    },
    handler: (response) => {
      if (settled) return;
      settled = true;
      const isLiveSub = serverSub.mode === 'razorpay_subscription';
      const paymentId =
        response.razorpay_payment_id || (isLiveSub ? '' : `pay_sub_${Date.now()}`);
      const subId = response.razorpay_subscription_id || serverSub.subscription_id;

      void finalizeSubscriptionClientAndServer({
        uid: user.uid,
        userEmail: email,
        userName: displayName,
        plan: params.plan,
        subscriptionId: subId,
        paymentId,
        signature: response.razorpay_signature,
        isLiveSubscription: isLiveSub,
        profile: params.profile,
      })
        .then((periodEnd) => {
          activeSubscriptionCheckout = false;
          params.onSuccess?.({
            subscriptionId: subId,
            paymentId,
            planName: params.plan.name,
            currentPeriodEnd: periodEnd,
          });
        })
        .catch((err) => {
          activeSubscriptionCheckout = false;
          params.onFailure?.(
            err instanceof Error
              ? err.message
              : 'Payment could not be verified. If deducted, please refresh or contact support.'
          );
        });
    },
  };

  const rzp = new RazorpayCtor(checkoutOptions as unknown as RazorpayCheckoutOptions);
  rzp.on('payment.failed', (failureResp: RazorpayFailureResponse) => {
    settled = true;
    activeSubscriptionCheckout = false;
    params.onFailure?.(
      failureResp?.error?.description ||
        failureResp?.error?.reason ||
        'AutoPay authorization failed. No amount was deducted.'
    );
  });
  rzp.open();
  return true;
}

async function finalizeSubscriptionClientAndServer(input: {
  uid: string;
  userEmail: string;
  userName: string;
  plan: SubscriptionPlanConfig;
  subscriptionId: string;
  paymentId: string;
  signature?: string;
  isLiveSubscription: boolean;
  profile?: UserProfile | null;
}): Promise<number> {
  const nowMs = Date.now();
  const periodEndMs = nowMs + input.plan.validityDays * 24 * 60 * 60 * 1000;

  if (input.isLiveSubscription && (!input.paymentId || !input.signature)) {
    throw new Error('Missing Razorpay payment confirmation signature.');
  }

  // Always verify on the backend first; fail-closed for live Razorpay subscriptions
  const headers = await getAuthHeaders();
  let verifyResp: Response;
  try {
    verifyResp = await fetch('/api/billing/verify-subscription', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        planId: input.plan.id,
        razorpaySubscriptionId: input.subscriptionId,
        razorpayPaymentId: input.paymentId,
        razorpaySignature: input.signature || '',
      }),
    });
  } catch {
    if (input.isLiveSubscription) {
      throw new Error('Unable to reach verification server. Please retry in a moment.');
    }
    verifyResp = new Response(null, { status: 503 });
  }

  if (verifyResp.ok) {
    const json = (await verifyResp.json().catch(() => ({}))) as {
      verified?: boolean;
      currentPeriodEnd?: number;
    };
    if (json.verified === true && json.currentPeriodEnd && json.currentPeriodEnd > nowMs) {
      return json.currentPeriodEnd;
    }
    if (input.isLiveSubscription) {
      throw new Error('Subscription verification returned an invalid response.');
    }
  } else if (input.isLiveSubscription) {
    const errBody = (await verifyResp.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Subscription payment verification failed.');
  }

  const safeSubId = input.subscriptionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const safePayId = input.paymentId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const existingExpiryMs = input.profile?.validUntil ? input.profile.validUntil.toMillis() : 0;
  const effectiveBaseMs = existingExpiryMs > nowMs ? existingExpiryMs : nowMs;
  const extendedEndMs = effectiveBaseMs + input.plan.validityDays * 24 * 60 * 60 * 1000;
  const expiresAtTs = Timestamp.fromMillis(extendedEndMs);

  const batch = writeBatch(db);

  batch.set(doc(db, 'subscriptions', safeSubId), {
    id: safeSubId,
    userId: input.uid,
    uid: input.uid,
    userEmail: input.userEmail.slice(0, 200),
    userName: input.userName.slice(0, 100),
    razorpaySubscriptionId: input.subscriptionId,
    razorpayPaymentId: input.paymentId,
    planId: input.plan.id,
    planName: input.plan.name,
    billingType: 'autopay',
    status: 'active',
    currentPeriodEnd: periodEndMs,
    graceUntil: null,
    cancelAtCycleEnd: false,
    amountPaise: input.plan.amountPaise,
    amountINR: input.plan.amountINR,
    interval: input.plan.interval,
    webhookEventId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'payments', safePayId), {
    id: safePayId,
    paymentId: safePayId,
    razorpayPaymentId: input.paymentId,
    razorpaySubscriptionId: input.subscriptionId,
    orderId: safeSubId,
    uid: input.uid,
    userId: input.uid,
    username: (input.profile?.usernameLower || input.profile?.username || '').slice(0, 40),
    userEmail: input.userEmail.slice(0, 200),
    paymentType: 'subscription',
    billingType: 'autopay',
    itemId: input.plan.id,
    planId: input.plan.id,
    planTitle: input.plan.name,
    title: `${input.plan.name} (AutoPay)`,
    amountINR: input.plan.amountINR,
    amountPaise: input.plan.amountPaise,
    currency: 'INR',
    provider: 'razorpay',
    status: input.isLiveSubscription ? 'captured' : 'test_captured',
    webhookEventId: '',
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', input.uid, 'active_passes', safePayId), {
    id: safePayId,
    paymentId: safePayId,
    orderId: safeSubId,
    planId: input.plan.id,
    planTitle: input.plan.name,
    accessScope: input.plan.accessScope,
    amountINR: input.plan.amountINR,
    purchasedAt: serverTimestamp(),
    expiresAt: expiresAtTs,
    status: 'active',
  });

  batch.update(doc(db, 'users', input.uid), {
    activePassPlanId: input.plan.id,
    activePassName: input.plan.name,
    validUntil: expiresAtTs,
    lastPassId: safePayId,
    hasAllAccessPass: true,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `subscriptions/${safeSubId}`);
  }

  return periodEndMs;
}

export async function launchOneTimePlanCheckout(params: {
  plan: PricingPlan;
  profile?: UserProfile | null;
  onRequireAuth?: () => void;
  onDismiss?: () => void;
  onFailure?: (message: string) => void;
  onSuccess?: (result: { paymentId: string; planId: string; planTitle: string }) => void;
}): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) {
    params.onRequireAuth?.();
    return false;
  }
  if (activeOneTimeCheckout) {
    return false;
  }
  activeOneTimeCheckout = true;

  // Request backend Razorpay Order ID (falls back cleanly to direct test checkout if key secret unset)
  let orderId = '';
  let isLiveOrder = false;
  let keyId = RAZORPAY_PUBLIC_KEY_ID;
  let amountPaise = Math.max(100, Math.round(params.plan.priceINR * 100));

  try {
    const headers = await getAuthHeaders();
    const resp = await fetch('/api/billing/create-order', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        planId: params.plan.id,
        planTitle: params.plan.title,
        amountINR: params.plan.priceINR,
        validityDays: params.plan.validityDays,
      }),
    });
    if (resp.ok) {
      const json = (await resp.json()) as {
        order_id?: string;
        key_id?: string;
        amountPaise?: number;
        mode?: string;
      };
      if (json.order_id && json.order_id.startsWith('order_')) {
        orderId = json.order_id;
        isLiveOrder = json.mode === 'razorpay_order';
      }
      if (json.key_id) keyId = json.key_id;
      if (typeof json.amountPaise === 'number' && json.amountPaise >= 1000) {
        amountPaise = Math.round(json.amountPaise);
      }
    } else if (resp.status >= 400 && resp.status < 500) {
      const errBody = (await resp.json().catch(() => ({}))) as { error?: string };
      activeOneTimeCheckout = false;
      params.onFailure?.(errBody.error || 'Could not initialize exam pack checkout.');
      return false;
    }
  } catch {
    // Proceed with direct public-key test checkout only when server order API is unavailable
  }

  let RazorpayCtor;
  try {
    RazorpayCtor = await loadRazorpayCheckoutScript();
  } catch (err) {
    activeOneTimeCheckout = false;
    params.onFailure?.(
      err instanceof Error ? err.message : 'Unable to load Razorpay Checkout.'
    );
    return false;
  }

  const displayName = params.profile?.displayName || user.displayName || 'Score Vault Student';
  const email = params.profile?.email || user.email || '';
  let settled = false;

  const rzp = new RazorpayCtor({
    key: keyId,
    amount: amountPaise,
    currency: 'INR',
    name: 'Score Vault',
    description: `${params.plan.title} · One-Time Exam Pack (${params.plan.validityDays}d)`,
    ...(orderId && orderId.startsWith('order_') ? { order_id: orderId } : {}),
    prefill: {
      name: displayName,
      email,
      contact: params.profile?.phone || user.phoneNumber || undefined,
    },
    theme: { color: '#4A7C59' },
    notes: {
      userId: user.uid,
      planId: params.plan.id,
      billingType: 'one_time',
    },
    modal: {
      ondismiss: () => {
        activeOneTimeCheckout = false;
        if (!settled) params.onDismiss?.();
      },
    },
    handler: (response: RazorpaySuccessResponse) => {
      if (settled) return;
      settled = true;
      const rawPaymentId = (response.razorpay_payment_id || '').trim();
      const rawOrderId = (response.razorpay_order_id || orderId || '').trim();
      const rawSignature = (response.razorpay_signature || '').trim();

      if (isLiveOrder) {
        if (!rawOrderId || !rawPaymentId || !rawSignature) {
          activeOneTimeCheckout = false;
          params.onFailure?.('Missing Razorpay payment confirmation signature.');
          return;
        }
        void (async () => {
          try {
            const headers = await getAuthHeaders();
            const verifyResp = await fetch('/api/billing/verify-order', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                razorpay_order_id: rawOrderId,
                razorpay_payment_id: rawPaymentId,
                razorpay_signature: rawSignature,
                planId: params.plan.id,
                planTitle: params.plan.title,
                validityDays: params.plan.validityDays,
                accessScope: params.plan.accessScope,
              }),
            });
            const json = (await verifyResp.json().catch(() => ({}))) as {
              verified?: boolean;
              error?: string;
            };
            if (!verifyResp.ok || json.verified !== true) {
              throw new Error(json.error || 'Payment signature verification failed.');
            }
            activeOneTimeCheckout = false;
            params.onSuccess?.({
              paymentId: rawPaymentId,
              planId: params.plan.id,
              planTitle: params.plan.title,
            });
          } catch (err) {
            activeOneTimeCheckout = false;
            params.onFailure?.(
              err instanceof Error
                ? err.message
                : 'Payment could not be verified. If deducted, please contact support.'
            );
          }
        })();
        return;
      }

      const paymentId = (rawPaymentId || `pay_pack_${Date.now()}`)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 120);
      const safeOrderId = (rawOrderId || `ord_${paymentId}`)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 120);
      const nowMs = Date.now();
      const existingExpiryMs = params.profile?.validUntil
        ? params.profile.validUntil.toMillis()
        : 0;
      const baseMs = existingExpiryMs > nowMs ? existingExpiryMs : nowMs;
      const expiresAtMs =
        baseMs + Math.max(1, params.plan.validityDays || 180) * 24 * 60 * 60 * 1000;
      const expiresAtTs = Timestamp.fromMillis(expiresAtMs);

      const batch = writeBatch(db);
      batch.set(doc(db, 'payments', paymentId), {
        id: paymentId,
        paymentId,
        razorpayPaymentId: paymentId,
        orderId: safeOrderId,
        uid: user.uid,
        userId: user.uid,
        username: (params.profile?.usernameLower || params.profile?.username || '').slice(0, 40),
        userEmail: email.slice(0, 200),
        paymentType: 'exam_pass',
        billingType: 'one_time',
        itemId: params.plan.id,
        planId: params.plan.id,
        planTitle: params.plan.title,
        title: params.plan.title,
        amountINR: params.plan.priceINR,
        amountPaise,
        currency: 'INR',
        provider: 'razorpay',
        status: 'test_captured',
        accessScope: params.plan.accessScope,
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, 'users', user.uid, 'active_passes', paymentId), {
        id: paymentId,
        paymentId,
        orderId: safeOrderId,
        planId: params.plan.id,
        planTitle: params.plan.title,
        accessScope: params.plan.accessScope,
        amountINR: params.plan.priceINR,
        purchasedAt: serverTimestamp(),
        expiresAt: expiresAtTs,
        status: 'active',
      });

      batch.update(doc(db, 'users', user.uid), {
        activePassPlanId: params.plan.id,
        activePassName: params.plan.title,
        validUntil: expiresAtTs,
        lastPassId: paymentId,
        hasAllAccessPass:
          Boolean(params.plan.accessScope?.isAllAccess) ||
          Boolean(params.profile?.hasAllAccessPass),
        updatedAt: serverTimestamp(),
      });

      void batch
        .commit()
        .then(() => {
          activeOneTimeCheckout = false;
          params.onSuccess?.({
            paymentId,
            planId: params.plan.id,
            planTitle: params.plan.title,
          });
        })
        .catch((err) => {
          activeOneTimeCheckout = false;
          params.onFailure?.(
            err instanceof Error ? err.message : 'Payment captured but activation failed.'
          );
        });
    },
  });

  rzp.on('payment.failed', (failureResp: RazorpayFailureResponse) => {
    settled = true;
    activeOneTimeCheckout = false;
    params.onFailure?.(
      failureResp?.error?.description ||
        failureResp?.error?.reason ||
        'Payment failed. Please retry.'
    );
  });

  rzp.open();
  return true;
}

// =========================================================================
// 3. Student Self-Serve: Cancel AutoPay at Cycle End
// =========================================================================
export async function cancelOwnSubscriptionAtCycleEnd(
  subscriptionId: string
): Promise<{ ok: boolean; currentPeriodEnd?: number; message: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/billing/cancel-subscription', {
    method: 'POST',
    headers,
    body: JSON.stringify({ subscriptionId, cancelAtCycleEnd: true }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    currentPeriodEnd?: number;
    message?: string;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(json.error || 'Unable to cancel AutoPay right now.');
  }
  return {
    ok: true,
    currentPeriodEnd: json.currentPeriodEnd,
    message: json.message || 'AutoPay cancelled. Access remains active until your cycle ends.',
  };
}

export async function pauseOwnSubscription(
  subscriptionId: string
): Promise<{ ok: boolean; message: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/billing/pause-subscription', {
    method: 'POST',
    headers,
    body: JSON.stringify({ subscriptionId }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(json.error || 'Unable to pause AutoPay right now.');
  }
  return {
    ok: true,
    message: json.message || 'AutoPay paused. You can resume anytime from your profile.',
  };
}

export async function resumeOwnSubscription(
  subscriptionId: string
): Promise<{ ok: boolean; message: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/billing/resume-subscription', {
    method: 'POST',
    headers,
    body: JSON.stringify({ subscriptionId }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(json.error || 'Unable to resume AutoPay right now.');
  }
  return {
    ok: true,
    message: json.message || 'AutoPay resumed.',
  };
}

// =========================================================================
// 4. Admin Payments Control Panel API Wrappers (/api/admin/payments/*)
// =========================================================================
export async function adminPauseSubscription(subscriptionId: string): Promise<{ message: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch(
    `/api/admin/payments/subscriptions/${encodeURIComponent(subscriptionId)}/pause`,
    { method: 'POST', headers, body: JSON.stringify({}) }
  );
  const json = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!resp.ok) throw new Error(json.error || 'Failed to pause subscription.');
  return { message: json.message || 'Subscription paused.' };
}

export async function adminResumeSubscription(
  subscriptionId: string
): Promise<{ message: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch(
    `/api/admin/payments/subscriptions/${encodeURIComponent(subscriptionId)}/resume`,
    { method: 'POST', headers, body: JSON.stringify({}) }
  );
  const json = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!resp.ok) throw new Error(json.error || 'Failed to resume subscription.');
  return { message: json.message || 'Subscription resumed.' };
}

export async function adminCancelSubscription(
  subscriptionId: string,
  cancelAtCycleEnd: boolean
): Promise<{ message: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch(
    `/api/admin/payments/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ cancelAtCycleEnd }),
    }
  );
  const json = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!resp.ok) throw new Error(json.error || 'Failed to cancel subscription.');
  return {
    message:
      json.message ||
      (cancelAtCycleEnd
        ? 'Subscription scheduled to cancel at cycle end.'
        : 'Subscription cancelled immediately.'),
  };
}

export async function adminRefundPayment(params: {
  paymentId: string;
  amountPaise?: number;
  reason?: string;
}): Promise<{ refundId: string; refundedAmountPaise: number; message: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/admin/payments/refund', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    refundId?: string;
    refundedAmountPaise?: number;
    message?: string;
    error?: string;
  };
  if (!resp.ok) throw new Error(json.error || 'Refund could not be processed.');
  return {
    refundId: json.refundId || `rfnd_${Date.now()}`,
    refundedAmountPaise: json.refundedAmountPaise || params.amountPaise || 0,
    message: json.message || 'Refund recorded successfully.',
  };
}

export async function adminGrantManualAccessDays(params: {
  userId: string;
  userEmail?: string;
  userName?: string;
  days: number;
  planTitle?: string;
  reason?: string;
}): Promise<{ message: string; expiresAt: number }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/admin/payments/grant-access', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    message?: string;
    expiresAt?: number;
    error?: string;
  };
  if (!resp.ok) throw new Error(json.error || 'Could not grant manual access days.');
  return {
    message: json.message || `Granted ${params.days} days of full access.`,
    expiresAt: json.expiresAt || Date.now() + params.days * 86400000,
  };
}

export interface PaymentAuditLogEntry {
  id: string;
  adminId: string;
  adminEmail: string;
  action: 'pause' | 'resume' | 'cancel' | 'refund' | 'manual_grant';
  targetType: 'subscription' | 'payment' | 'user';
  targetId: string;
  reason: string;
  createdAt: number;
}

export async function fetchPaymentAuditLogs(): Promise<PaymentAuditLogEntry[]> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/admin/payments/audit-logs', {
    method: 'GET',
    headers,
  });
  if (!resp.ok) return [];
  const json = (await resp.json().catch(() => ({}))) as { logs?: PaymentAuditLogEntry[] };
  return Array.isArray(json.logs) ? json.logs : [];
}
