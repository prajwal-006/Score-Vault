import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Layers, Loader2, QrCode, ShieldCheck, Tag, Wallet, X } from 'lucide-react';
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
  verifyPaymentOrder,
} from '../lib/platformService';
import { launchScoreVaultCheckout } from '../utils/razorpayEngine';
import { FIXED_BANKING_PRICING_PLANS } from '../data/scoreVaultCatalog';
import {
  formatConversionRate,
  formatPoints,
  inrToPoints,
} from '../lib/referralPoints';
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
  type SiteSettings,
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
  siteSettings?: SiteSettings;
  initialPlanId?: string;
  requiredCategory?: ExamCategory | null;
  profile: UserProfile | null;
  lockedTestTitle?: string | null;
  onClose: () => void;
  onSuccess: (receipt: PassPurchase) => void;
  onOpenLegal?: (section: LegalSectionId) => void;
  canSwitchToManualQr?: boolean;
  onSwitchToManualQr?: () => void;
}

import { Timestamp } from 'firebase/firestore';

export function RazorpayCheckoutModal({
  isOpen,
  plans,
  pricingPlans = [],
  exams = [],
  upscNodes = [],
  coupons,
  walletBalanceInr,
  siteSettings,
  initialPlanId,
  requiredCategory,
  profile,
  onClose,
  onSuccess,
  canSwitchToManualQr = false,
  onSwitchToManualQr,
}: RazorpayCheckoutModalProps) {
  const examOptions = useMemo(
    () => buildSelectableExamOptions(exams, upscNodes),
    [exams, upscNodes]
  );

  const activePricingPlans = useMemo<PricingPlan[]>(() => {
    const merged = new Map<string, PricingPlan>();
    FIXED_BANKING_PRICING_PLANS.forEach((course) => merged.set(course.id, course));
    const source =
      pricingPlans.length > 0 ? pricingPlans : plans.map((p) => passPlanToPricingPlan(p));
    source.forEach((p) => merged.set(p.id, p));
    return Array.from(merged.values())
      .filter((p) => p.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.priceINR - b.priceINR);
  }, [pricingPlans, plans]);

  const activePlans = useMemo<PassPlan[]>(
    () =>
      activePricingPlans.map((p) => {
        const mapped = pricingPlanToPassPlan(p);
        return {
          ...mapped,
          scopeLabel: describeAccessScope(p.accessScope, examOptions, upscNodes).summary.slice(
            0,
            80
          ),
        };
      }),
    [activePricingPlans, examOptions, upscNodes]
  );

  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    initialPlanId || activePlans[0]?.id || ''
  );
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPlanId, requiredCategory]);

  useEffect(() => {
    if (!isOpen || processing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, processing, onClose]);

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
  const rawWalletUsedInr =
    useWallet && walletBalanceInr > 0 ? Math.min(Math.floor(walletBalanceInr), afterCouponInr) : 0;
  // Razorpay requires either ₹0 (free activation) or >= ₹10.
  // If wallet leaves ₹1..₹9, cap wallet deduction so remaining payable stays ₹10.
  const walletClampedForMin =
    rawWalletUsedInr > 0 && afterCouponInr > 10 && afterCouponInr - rawWalletUsedInr > 0 && afterCouponInr - rawWalletUsedInr < 10;
  const walletUsedInr = walletClampedForMin ? Math.max(0, afterCouponInr - 10) : rawWalletUsedInr;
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
      setError('Please sign in before purchasing an Exam Pass.');
      return;
    }

    setError(null);
    setProcessing(true);

    // 1. Free coupon / full wallet coverage (₹0 payable)
    if (finalPayableInr === 0) {
      try {
        const order = await createPaymentOrder(selectedPlan, {
          couponId: couponEval.valid && appliedCoupon ? appliedCoupon.id : '',
          useWallet,
        });
        const verified = await verifyPaymentOrder({
          mode: 'free_coupon',
          orderId: order.orderId,
        });
        const { legacyReceipt } = await activatePurchasedPassIdempotent({
          profile,
          plan: selectedPricingPlan,
          provider: verified.provider,
          orderId: verified.orderId,
          paymentId: verified.paymentId,
          finalAmountInr: 0,
          coupon: couponEval.valid ? appliedCoupon : null,
          couponDiscountInr: order.verifiedCouponDiscountInr,
          walletUsedInr: order.verifiedWalletUsedInr,
        });
        onSuccess(legacyReceipt);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to activate pass.');
      } finally {
        setProcessing(false);
      }
      return;
    }

    // 2. Unified Razorpay Checkout Engine (writes payments/{paymentId} + users/{uid}/active_passes/{paymentId})
    const started = await launchScoreVaultCheckout({
      paymentType: 'exam_pass',
      itemId: selectedPricingPlan.id,
      title: selectedPricingPlan.title,
      description: `${selectedPricingPlan.title} (${selectedPricingPlan.validityDays} days)`,
      amountINR: finalPayableInr,
      profile,
      metadata: {
        planId: selectedPricingPlan.id,
        validityDays: selectedPricingPlan.validityDays,
        originalAmountINR: selectedPricingPlan.priceINR,
        couponId: couponEval.valid && appliedCoupon ? appliedCoupon.id : '',
        couponCode: couponEval.valid && appliedCoupon ? appliedCoupon.code : '',
        couponDiscountInr,
        useWallet: useWallet && walletUsedInr > 0,
        walletUsedInr,
      },
      passConfig: {
        planId: selectedPricingPlan.id,
        planTitle: selectedPricingPlan.title,
        validityDays: selectedPricingPlan.validityDays,
        accessScope: selectedPricingPlan.accessScope,
      },
      onDismiss: () => {
        setProcessing(false);
      },
      onFailure: (msg) => {
        setProcessing(false);
        setError(msg);
      },
      onSuccess: (result) => {
        setProcessing(false);
        const nowMs = Date.now();
        const expiresAt = Timestamp.fromMillis(
          nowMs + selectedPricingPlan.validityDays * 24 * 60 * 60 * 1000
        );
        const receipt: PassPurchase = {
          id: `pass_${result.paymentId}`,
          userId: profile.uid,
          userEmail: profile.email || profile.phone || '',
          planId: selectedPricingPlan.id,
          planName: selectedPricingPlan.title,
          allowedCategories: selectedPlan.allowedCategories || [],
          scopeLabel: selectedPlan.scopeLabel || 'Exam Pass',
          amountInr: result.amountINR,
          originalAmountInr: selectedPricingPlan.priceINR,
          couponId: couponEval.valid && appliedCoupon ? appliedCoupon.id : undefined,
          couponCode: couponEval.valid && appliedCoupon ? appliedCoupon.code : undefined,
          couponDiscountInr,
          walletUsedInr,
          durationDays: selectedPricingPlan.validityDays,
          paymentProvider: 'razorpay',
          razorpayOrderId: `ord_${result.paymentId}`,
          razorpayPaymentId: result.paymentId,
          status: 'active',
          purchasedAt: Timestamp.fromMillis(nowMs),
          validUntil: expiresAt,
        };
        onSuccess(receipt);
        onClose();
      },
    });

    if (!started) {
      setProcessing(false);
    }
  };

  const showPlanPicker = !initialPlanId && activePlans.length > 1;
  const recommendedCoupons = availableActiveCoupons.slice(0, 3);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-safe bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rzp-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id="rzp-modal-title" className="text-lg font-bold text-slate-900 dark:text-white truncate">
              {selectedPlan.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {getPassPlanScopeLabel(selectedPlan)} · Valid {selectedPlan.durationDays} days
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout modal"
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 flex-1 min-h-0 overflow-y-auto sv-scroll-pane">
          {canSwitchToManualQr && onSwitchToManualQr && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 gap-1">
              <button
                type="button"
                onClick={onSwitchToManualQr}
                className="h-8 px-3 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <QrCode className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>UPI QR &amp; UTR</span>
              </button>
              <div className="h-8 px-3 rounded-lg bg-white dark:bg-slate-900 text-slate-950 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                <span>Razorpay (Cards &amp; UPI)</span>
              </div>
            </div>
          )}
          {requiredCategory && !doesPlanCoverCategory(selectedPlan, requiredCategory) && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Covers <strong>{getPassPlanScopeLabel(selectedPlan)}</strong> (not{' '}
                {EXAM_CATEGORY_LABELS[requiredCategory]}).
              </span>
            </div>
          )}

          {showPlanPicker ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {activePlans.map((plan) => {
                const selected = plan.id === selectedPlan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#FEF9C3]/75 dark:bg-[#FACC15]/10 ring-1 ring-[#0F172A] dark:ring-[#FACC15]'
                        : 'border-slate-200 dark:border-slate-700 hover:border-amber-300 bg-white dark:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {plan.name}
                      </span>
                      {selected && (
                        <Check className="w-4 h-4 text-[#0F172A] dark:text-[#FACC15] shrink-0" />
                      )}
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                        ₹{plan.priceInr}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        · {plan.durationDays}d
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B45309] dark:text-[#FACC15]">
                  <Layers className="w-3 h-3 shrink-0" />
                  <span className="truncate">{getPassPlanScopeLabel(selectedPlan)}</span>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Access until{' '}
                  {projectedExpiry.toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
              </div>
              <span className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                ₹{selectedPlan.priceInr.toLocaleString('en-IN')}
              </span>
            </div>
          )}

          {/* Coupon Code Box */}
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                <Tag className="w-3.5 h-3.5 text-[#B45309] dark:text-[#FACC15]" />
                Apply Coupon
              </span>
              {appliedCoupon && (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCoupon(null);
                    setCouponInput('');
                    setCouponError(null);
                  }}
                  className="text-[11px] font-semibold text-[#DC2626] dark:text-red-400 hover:underline cursor-pointer"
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
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyCodeString(couponInput);
                  }
                }}
                enterKeyHint="done"
                placeholder="Enter coupon code"
                className="flex-1 px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
              />
              <button
                type="button"
                onClick={() => applyCodeString(couponInput)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] dark:text-[#0F172A] rounded-lg cursor-pointer shrink-0"
              >
                Apply
              </button>
            </div>

            {couponError && (
              <p className="text-[11px] text-[#DC2626] dark:text-red-400 font-medium">{couponError}</p>
            )}

            {appliedCoupon && couponDiscountInr > 0 && (
              <p className="text-[11px] text-[#059669] dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                {appliedCoupon.code} applied (-₹{couponDiscountInr})
              </p>
            )}

            {recommendedCoupons.length > 0 && !appliedCoupon && (
              <div className="pt-0.5 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Recommended Coupons
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {recommendedCoupons.map((c) => {
                    const label =
                      c.discountType === 'percent'
                        ? `${c.discountValue}% OFF`
                        : `₹${c.discountValue} OFF`;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => applyCodeString(c.code)}
                        title={
                          (Array.isArray(c.allowedCategories) && c.allowedCategories.length > 0) ||
                          (Array.isArray(c.applicablePlanIds) && c.applicablePlanIds.length > 0)
                            ? `Valid for ${getCouponScopeLabel(c, activePlans)}`
                            : 'Valid for all exams'
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] bg-white dark:bg-slate-900 hover:bg-[#FEF9C3] dark:hover:bg-slate-800 border border-dashed border-amber-500 rounded-lg text-[#0F172A] dark:text-white cursor-pointer"
                      >
                        <span className="font-mono font-bold text-[#B45309] dark:text-[#FACC15]">
                          {c.code}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Referral Points Redemption (no high minimum threshold — even 10 pts / ₹1 applies!) */}
          {walletBalanceInr > 0 && (
            <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl cursor-pointer">
              <div className="flex items-center gap-2 min-w-0">
                <Wallet className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                    Apply Referral Points ({formatPoints(inrToPoints(walletBalanceInr, siteSettings))} → -₹{walletUsedInr || walletBalanceInr})
                  </span>
                  <span className="block text-[10px] font-mono text-emerald-700/80 dark:text-emerald-300/80">
                    {formatConversionRate(siteSettings)} · Instant redemption
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={useWallet}
                onChange={(e) => setUseWallet(e.target.checked)}
                className="w-4 h-4 accent-[#059669] shrink-0"
              />
            </label>
          )}

          {/* Itemized Payable Summary */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-3.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span>Pass Price</span>
              <span className="font-mono tabular-nums">
                ₹{selectedPlan.priceInr.toLocaleString('en-IN')}
              </span>
            </div>
            {couponDiscountInr > 0 && appliedCoupon && (
              <div className="flex items-center justify-between text-[#059669] dark:text-emerald-400 font-semibold">
                <span>Coupon ({appliedCoupon.code})</span>
                <span className="font-mono tabular-nums">
                  -₹{couponDiscountInr.toLocaleString('en-IN')}
                </span>
              </div>
            )}
            {walletUsedInr > 0 && (
              <div className="flex items-center justify-between text-[#059669] dark:text-emerald-400 font-semibold">
                <span>Referral Points</span>
                <span className="font-mono tabular-nums">
                  -₹{walletUsedInr.toLocaleString('en-IN')}
                </span>
              </div>
            )}
            {walletClampedForMin && (
              <p className="text-[10px] text-amber-700 dark:text-amber-400">
                Points adjusted to keep Razorpay minimum payable at ₹10.
              </p>
            )}
            <div className="flex items-center justify-between text-slate-900 dark:text-white font-bold text-sm pt-1 border-t border-slate-100 dark:border-slate-800/80">
              <span>Payable Amount</span>
              <span className="font-mono text-lg tabular-nums">
                ₹{finalPayableInr.toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-[#DC2626] dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="px-5 py-4 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400" />
            Razorpay Secured
          </span>
          <button
            type="button"
            disabled={processing}
            onClick={() => void handleCheckout()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-[#4A7C59] hover:bg-[#3d674a] disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap cursor-pointer shadow-xs"
          >
            {processing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Opening Razorpay...
              </>
            ) : finalPayableInr === 0 ? (
              <>Unlock Free (₹0)</>
            ) : (
              <>Pay ₹{finalPayableInr} with Razorpay</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
