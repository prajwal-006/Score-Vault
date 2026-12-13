import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Layers, Loader2, ShieldCheck, Tag, Wallet, X } from 'lucide-react';
import {
  buildSelectableExamOptions,
  describeAccessScope,
  passPlanToPricingPlan,
  pricingPlanToPassPlan,
} from '../lib/accessControl';
import { activatePurchasedPassIdempotent } from '../lib/pricingService';
import {
  createPaymentOrder,
  evaluateCouponForOrder,
  fetchPaymentConfig,
  loadRazorpayCheckoutScript,
  verifyPaymentOrder,
} from '../lib/platformService';
import {
  doesPlanCoverCategory,
  EXAM_CATEGORY_LABELS,
  getCouponScopeLabel,
  getPassPlanScopeLabel,
  isCouponApplicableToPlan,
  type CouponCode,
  type Exam,
  type ExamCategory,
  type LegalSectionId,
  type PassPlan,
  type PassPurchase,
  type PricingPlan,
  type UpscTreeNode,
  type UserProfile,
} from '../types/platform';

interface RazorpayCheckoutModalProps {
  isOpen: boolean;
  plans: PassPlan[];
  pricingPlans?: PricingPlan[];
  exams?: Exam[];
  upscNodes?: UpscTreeNode[];
  coupons: CouponCode[];
  walletBalanceInr: number;
  initialPlanId?: string;
  requiredCategory?: ExamCategory | null;
  profile: UserProfile | null;
  lockedTestTitle?: string | null;
  onClose: () => void;
  onSuccess: (receipt: PassPurchase) => void;
  onOpenLegal?: (section: LegalSectionId) => void;
}

interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayWindow {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
}

export function RazorpayCheckoutModal({
  isOpen,
  plans,
  pricingPlans = [],
  exams = [],
  upscNodes = [],
  coupons,
  walletBalanceInr,
  initialPlanId,
  requiredCategory,
  profile,
  lockedTestTitle,
  onClose,
  onSuccess,
  onOpenLegal,
}: RazorpayCheckoutModalProps) {
  const examOptions = useMemo(
    () => buildSelectableExamOptions(exams, upscNodes),
    [exams, upscNodes]
  );

  const activePricingPlans = useMemo<PricingPlan[]>(() => {
    const source =
      pricingPlans.length > 0 ? pricingPlans : plans.map((p) => passPlanToPricingPlan(p));
    return source
      .filter((p) => p.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.priceINR - b.priceINR);
  }, [pricingPlans, plans]);

  const activePlans = useMemo<PassPlan[]>(
    () =>
      activePricingPlans.map((p) => {
        const mapped = pricingPlanToPassPlan(p);
        return {
          ...mapped,
          scopeLabel: describeAccessScope(p.accessScope, examOptions).summary.slice(0, 80),
        };
      }),
    [activePricingPlans, examOptions]
  );

  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    initialPlanId || activePlans[0]?.id || ''
  );
  const [razorpayConfigured, setRazorpayConfigured] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Coupon & Referral Wallet state
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponCode | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [useWallet, setUseWallet] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCouponError(null);
    setCouponInput('');
    setAppliedCoupon(null);
    setUseWallet(walletBalanceInr > 0);
    if (initialPlanId && activePlans.some((p) => p.id === initialPlanId)) {
      setSelectedPlanId(initialPlanId);
    } else if (requiredCategory) {
      const matching = activePlans.find((p) => doesPlanCoverCategory(p, requiredCategory));
      if (matching) setSelectedPlanId(matching.id);
      else if (activePlans[0]) setSelectedPlanId(activePlans[0].id);
    } else if (activePlans.length > 0 && !activePlans.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(activePlans[0].id);
    }

    setLoadingConfig(true);
    void fetchPaymentConfig()
      .then((cfg) => setRazorpayConfigured(cfg.razorpayConfigured))
      .finally(() => setLoadingConfig(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPlanId, requiredCategory]);

  const selectedPlan = activePlans.find((p) => p.id === selectedPlanId) ?? activePlans[0];
  const selectedPricingPlan =
    activePricingPlans.find((p) => p.id === selectedPlan?.id) ??
    (selectedPlan ? passPlanToPricingPlan(selectedPlan) : null);

  const availableActiveCoupons = useMemo(() => {
    if (!selectedPlan) return [];
    return coupons.filter(
      (c) =>
        c.isActive &&
        (!c.expiresAt || c.expiresAt.toMillis() > Date.now()) &&
        (c.usageLimit === 0 || c.usedCount < c.usageLimit) &&
        isCouponApplicableToPlan(c, selectedPlan)
    );
  }, [coupons, selectedPlan]);

  // Re-evaluate applied coupon whenever plan changes
  const couponEval = useMemo(() => {
    if (!selectedPlan || !appliedCoupon) return { valid: false, discountInr: 0, reason: undefined };
    return evaluateCouponForOrder(appliedCoupon, selectedPlan.priceInr, selectedPlan);
  }, [appliedCoupon, selectedPlan]);

  useEffect(() => {
    if (appliedCoupon && selectedPlan && !couponEval.valid) {
      setCouponError(couponEval.reason || 'Coupon does not apply to this plan.');
      setAppliedCoupon(null);
    }
  }, [appliedCoupon, selectedPlan, couponEval]);

  if (!isOpen || !selectedPlan || !selectedPricingPlan) return null;

  const couponDiscountInr = couponEval.valid ? couponEval.discountInr : 0;
  const afterCouponInr = Math.max(0, selectedPlan.priceInr - couponDiscountInr);
  const walletUsedInr =
    useWallet && walletBalanceInr > 0 ? Math.min(walletBalanceInr, afterCouponInr) : 0;
  const finalPayableInr = Math.max(0, afterCouponInr - walletUsedInr);

  const nowMs = Date.now();
  const currentExpiryMs = profile?.validUntil ? profile.validUntil.toMillis() : 0;
  const baseMs = currentExpiryMs > nowMs ? currentExpiryMs : nowMs;
  const projectedExpiry = new Date(baseMs + selectedPlan.durationDays * 24 * 60 * 60 * 1000);

  const applyCodeString = (raw: string) => {
    setCouponError(null);
    const clean = raw.trim().toUpperCase();
    if (!clean) {
      setCouponError('Please enter a coupon code.');
      return;
    }
    const found = coupons.find((c) => c.code.toUpperCase() === clean);
    if (!found) {
      setCouponError(`Coupon "${clean}" not found.`);
      return;
    }
    const check = evaluateCouponForOrder(found, selectedPlan.priceInr, selectedPlan);
    if (!check.valid) {
      setCouponError(check.reason || 'Coupon is not valid for this plan.');
      return;
    }
    setAppliedCoupon(found);
    setCouponInput(found.code);
  };

  const handleCheckout = async () => {
    if (!profile) {
      setError('Please sign in with Google before purchasing a pass.');
      return;
    }

    setError(null);
    setProcessing(true);
    try {
      // Server independently fetches plan, coupon, and user wallet ledger from Firestore
      const order = await createPaymentOrder(selectedPlan, {
        couponId: couponEval.valid && appliedCoupon ? appliedCoupon.id : '',
        useWallet,
      });

      const verifiedPayable = order.verifiedPayableInr;
      const verifiedCouponDiscount = order.verifiedCouponDiscountInr;
      const verifiedWalletUsed = order.verifiedWalletUsedInr;
      const activeCouponObj =
        verifiedCouponDiscount > 0 && couponEval.valid ? appliedCoupon : null;

      if (order.mode === 'razorpay' && order.keyId && verifiedPayable > 0) {
        const scriptLoaded = await loadRazorpayCheckoutScript();
        const RzpCtor = (window as unknown as RazorpayWindow).Razorpay;
        if (!scriptLoaded || !RzpCtor) {
          throw new Error('Could not load Razorpay Checkout script. Please check your connection.');
        }

        const paymentResult = await new Promise<RazorpayHandlerResponse>((resolve, reject) => {
          const rzp = new RzpCtor({
            key: order.keyId,
            amount: order.amount,
            currency: order.currency,
            name: 'ScoreVault',
            description: `${selectedPricingPlan.title} (${selectedPricingPlan.validityDays} days)`,
            order_id: order.orderId,
            notes: {
              uid: profile.uid,
              planId: selectedPricingPlan.id,
            },
            prefill: {
              name: profile.displayName,
              email: profile.email || undefined,
              contact: profile.phone || undefined,
            },
            theme: { color: '#EAB308' },
            handler: (resp: RazorpayHandlerResponse) => resolve(resp),
            modal: {
              ondismiss: () => reject(new Error('Payment cancelled.')),
            },
          });
          rzp.open();
        });

        const verified = await verifyPaymentOrder({
          mode: 'razorpay',
          orderId: paymentResult.razorpay_order_id,
          paymentId: paymentResult.razorpay_payment_id,
          signature: paymentResult.razorpay_signature,
        });

        const { legacyReceipt } = await activatePurchasedPassIdempotent({
          profile,
          plan: selectedPricingPlan,
          provider: verified.provider,
          orderId: verified.orderId,
          paymentId: verified.paymentId,
          finalAmountInr: verifiedPayable,
          coupon: activeCouponObj,
          couponDiscountInr: verifiedCouponDiscount,
          walletUsedInr: verifiedWalletUsed,
        });
        onSuccess(legacyReceipt);
        onClose();
      } else {
        // Server-verified ₹0 full coverage (free_coupon) or Demo Checkout when Razorpay keys are not set
        const verified = await verifyPaymentOrder({
          mode: order.mode === 'free_coupon' ? 'free_coupon' : 'demo',
          orderId: order.orderId,
        });

        const { legacyReceipt } = await activatePurchasedPassIdempotent({
          profile,
          plan: selectedPricingPlan,
          provider: verified.provider,
          orderId: verified.orderId,
          paymentId: verified.paymentId,
          finalAmountInr: verifiedPayable,
          coupon: activeCouponObj,
          couponDiscountInr: verifiedCouponDiscount,
          walletUsedInr: verifiedWalletUsed,
        });
        onSuccess(legacyReceipt);
        onClose();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Checkout failed.';
      if (msg !== 'Payment cancelled.') {
        setError(msg);
      }
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rzp-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h2 id="rzp-modal-title" className="text-xl font-bold text-slate-900">
              {requiredCategory
                ? `Enroll in ${EXAM_CATEGORY_LABELS[requiredCategory]}`
                : 'Enroll & Activate Course Pass'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {lockedTestTitle
                ? `"${lockedTestTitle}" requires ${
                    requiredCategory ? `a ${EXAM_CATEGORY_LABELS[requiredCategory]} or All-Access` : 'an active'
                  } pass.`
                : 'Select your course pass below, apply a coupon code or referral wallet balance, and unlock instantly.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout modal"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[72vh] overflow-y-auto">
          {requiredCategory && !doesPlanCoverCategory(selectedPlan, requiredCategory) && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>Note:</strong> The selected plan covers{' '}
                <strong>{getPassPlanScopeLabel(selectedPlan)}</strong> and will NOT unlock{' '}
                <strong>{EXAM_CATEGORY_LABELS[requiredCategory]}</strong>. Pick a plan marked for{' '}
                {EXAM_CATEGORY_LABELS[requiredCategory]} or All Competitive Exams.
              </span>
            </div>
          )}

          {/* Plan Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {activePlans.map((plan) => {
              const selected = plan.id === selectedPlan.id;
              const scopeText = getPassPlanScopeLabel(plan);
              const coversRequired = requiredCategory
                ? doesPlanCoverCategory(plan, requiredCategory)
                : true;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => setSelectedPlanId(plan.id)}
                  className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                    selected
                      ? 'border-[#0F172A] bg-[#FEF9C3]/75 ring-1 ring-[#0F172A]'
                      : coversRequired
                      ? 'border-slate-200 hover:border-amber-300 bg-white'
                      : 'border-slate-200 bg-slate-50/70 opacity-70 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B45309]">
                      <Layers className="w-3 h-3" />
                      {scopeText}
                    </span>
                    {selected && <Check className="w-4 h-4 text-[#0F172A] shrink-0" />}
                  </div>
                  <div className="mt-1.5 text-sm font-bold text-slate-900">{plan.name}</div>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      ₹{plan.priceInr}
                    </span>
                    <span className="text-xs text-slate-500">for {plan.durationDays} days</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">{plan.description}</p>
                </button>
              );
            })}
          </div>

          {/* Coupon Code Box */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Tag className="w-3.5 h-3.5 text-[#B45309]" />
                Have a Coupon Code?
              </span>
              {appliedCoupon && (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponInput('');
                    setCouponError(null);
                  }}
                  className="text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                >
                  Remove {appliedCoupon.code}
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={couponInput}
                onChange={(e) => {
                  setCouponInput(e.target.value.toUpperCase());
                  setCouponError(null);
                }}
                placeholder="Enter coupon code (e.g. WELCOME20)"
                className="flex-1 px-3 py-2 text-xs font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F172A]"
              />
              <button
                type="button"
                onClick={() => applyCodeString(couponInput)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg cursor-pointer shrink-0"
              >
                Apply
              </button>
            </div>

            {couponError && <p className="text-[11px] text-[#DC2626] font-medium">{couponError}</p>}

            {appliedCoupon && couponDiscountInr > 0 && (
              <p className="text-[11px] text-[#059669] font-semibold inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                Coupon {appliedCoupon.code} applied — you save ₹{couponDiscountInr}!
              </p>
            )}

            {/* 1-Tap Available Coupons from Admin for the Selected Exam Plan */}
            {availableActiveCoupons.length > 0 && !appliedCoupon && (
              <div className="pt-1 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Available Offers for {selectedPlan.name}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {availableActiveCoupons.slice(0, 6).map((c) => {
                    const label =
                      c.discountType === 'percent'
                        ? `${c.discountValue}% OFF`
                        : `₹${c.discountValue} OFF`;
                    const isExamSpecific =
                      (Array.isArray(c.allowedCategories) && c.allowedCategories.length > 0) ||
                      (Array.isArray(c.applicablePlanIds) && c.applicablePlanIds.length > 0);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => applyCodeString(c.code)}
                        title={
                          isExamSpecific
                            ? `Valid for ${getCouponScopeLabel(c, activePlans)}`
                            : 'Valid for all exams'
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] bg-white hover:bg-[#FEF9C3] border border-dashed border-amber-500 rounded-lg text-[#0F172A] cursor-pointer"
                      >
                        <span className="font-mono font-bold text-[#B45309]">{c.code}</span>
                        <span className="text-slate-600">({label})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Referral Wallet Redemption Toggle */}
          {walletBalanceInr > 0 && (
            <label className="flex items-center justify-between gap-3 p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl cursor-pointer">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-4 h-4 text-[#059669] shrink-0" />
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Use Refer &amp; Earn Wallet Balance (₹{walletBalanceInr} available)
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Deduct up to ₹{Math.min(walletBalanceInr, afterCouponInr)} from this pass order
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={useWallet}
                onChange={(e) => setUseWallet(e.target.checked)}
                className="w-4 h-4 accent-[#059669]"
              />
            </label>
          )}

          {/* Price Breakdown */}
          <div className="border-t border-b border-slate-200 py-4 space-y-2 text-sm">
            <div className="flex items-center justify-between text-slate-600">
              <span>{selectedPlan.name}</span>
              <span className="font-mono text-slate-900 tabular-nums">
                ₹{selectedPlan.priceInr}.00
              </span>
            </div>
            {couponDiscountInr > 0 && (
              <div className="flex items-center justify-between text-[#059669] text-xs font-semibold">
                <span>Coupon Discount ({appliedCoupon?.code})</span>
                <span className="font-mono tabular-nums">-₹{couponDiscountInr}.00</span>
              </div>
            )}
            {walletUsedInr > 0 && (
              <div className="flex items-center justify-between text-[#059669] text-xs font-semibold">
                <span>Referral Wallet Applied</span>
                <span className="font-mono tabular-nums">-₹{walletUsedInr}.00</span>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-900 font-bold pt-2 border-t border-slate-100">
              <span>Total Payable</span>
              <span className="font-mono text-base tabular-nums">₹{finalPayableInr}.00</span>
            </div>
            <div className="flex items-center justify-between text-slate-500 text-xs">
              <span>Valid Through</span>
              <span className="font-mono text-slate-800 tabular-nums">
                {projectedExpiry.toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
            </div>
          </div>

          <div className="text-xs text-slate-500 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
            <span>
              {loadingConfig
                ? 'Preparing secure checkout...'
                : finalPayableInr === 0
                ? '100% covered by your coupon & referral wallet — instant free activation!'
                : razorpayConfigured
                ? 'Secured by Razorpay Checkout (UPI, Cards, NetBanking). One-time purchase — no auto-renewal.'
                : 'Preview Checkout Mode — instant Pass activation with no bank debit.'}
            </span>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            By proceeding, you agree to our{' '}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLegal?.('terms');
              }}
              className="text-[#1D4ED8] hover:underline font-medium cursor-pointer"
            >
              Terms &amp; Conditions
            </button>
            ,{' '}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLegal?.('privacy');
              }}
              className="text-[#1D4ED8] hover:underline font-medium cursor-pointer"
            >
              Privacy Policy (DPDP Act)
            </button>
            , and{' '}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenLegal?.('refund');
              }}
              className="text-[#1D4ED8] hover:underline font-medium cursor-pointer"
            >
              Refund Policy
            </button>
            .
          </p>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626]">
              {error}
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={processing}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={processing || loadingConfig}
            onClick={() => void handleCheckout()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap cursor-pointer shadow-xs"
          >
            {processing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Processing...
              </>
            ) : finalPayableInr === 0 ? (
              <>Activate Pass Free (₹0)</>
            ) : razorpayConfigured ? (
              <>Pay ₹{finalPayableInr} with Razorpay</>
            ) : (
              <>Activate Pass (Demo ₹{finalPayableInr})</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
