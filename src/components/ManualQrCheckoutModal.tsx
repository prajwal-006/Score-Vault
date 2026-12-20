import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  QrCode,
  Send,
  ShieldCheck,
  Tag,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { FIXED_BANKING_PRICING_PLANS, SCORE_VAULT_BUSINESS } from '../data/scoreVaultCatalog';
import { passPlanToPricingPlan, pricingPlanToPassPlan } from '../lib/accessControl';
import {
  submitManualQrVerification,
  subscribeToMyQrVerifications,
} from '../lib/manualQrService';
import { activatePurchasedPassIdempotent } from '../lib/pricingService';
import {
  createPaymentOrder,
  evaluateCouponForOrder,
  verifyPaymentOrder,
} from '../lib/platformService';
import {
  formatConversionRate,
  formatPoints,
  inrToPoints,
} from '../lib/referralPoints';
import {
  formatDateShort,
  isCouponApplicableToPlan,
  type CouponCode,
  type ManualQrVerificationRequest,
  type PassPlan,
  type PassPurchase,
  type PricingPlan,
  type SiteSettings,
  type UserProfile,
} from '../types/platform';

interface ManualQrCheckoutModalProps {
  isOpen: boolean;
  siteSettings: SiteSettings;
  plans: PassPlan[];
  pricingPlans?: PricingPlan[];
  coupons: CouponCode[];
  walletBalanceInr: number;
  initialPlanId?: string;
  profile: UserProfile | null;
  onClose: () => void;
  onSignIn: () => void;
  onSuccess?: (receipt: PassPurchase) => void;
  onApproved?: (planId: string, planTitle: string) => void;
  onNotify?: (msg: string, tone?: 'success' | 'error') => void;
  canSwitchToRazorpay?: boolean;
  onSwitchToRazorpay?: () => void;
}

export function ManualQrCheckoutModal({
  isOpen,
  siteSettings,
  plans,
  pricingPlans = [],
  coupons,
  walletBalanceInr,
  initialPlanId,
  profile,
  onClose,
  onSignIn,
  onSuccess,
  onApproved,
  onNotify,
  canSwitchToRazorpay = false,
  onSwitchToRazorpay,
}: ManualQrCheckoutModalProps) {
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

  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    initialPlanId || activePricingPlans[0]?.id || ''
  );
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponCode | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [useWallet, setUseWallet] = useState(false);

  const [utrReference, setUtrReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [activatingFree, setActivatingFree] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [justSubmittedId, setJustSubmittedId] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [myRequests, setMyRequests] = useState<ManualQrVerificationRequest[]>([]);
  const [dynamicQrDataUrl, setDynamicQrDataUrl] = useState<string>('');
  const seenPendingIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen) return;
    setSubmitError(null);
    setCouponError(null);
    setCouponInput('');
    setAppliedCoupon(null);
    setJustSubmittedId(null);
    setUtrReference('');
    setUseWallet(walletBalanceInr > 0);
    seenPendingIdsRef.current = new Set();
    if (initialPlanId && activePricingPlans.some((p) => p.id === initialPlanId)) {
      setSelectedPlanId(initialPlanId);
    } else if (activePricingPlans[0]) {
      setSelectedPlanId(activePricingPlans[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPlanId]);

  useEffect(() => {
    if (!isOpen || !profile?.uid) {
      setMyRequests([]);
      return;
    }
    return subscribeToMyQrVerifications(profile.uid, (items) => {
      setMyRequests(items);
      items.forEach((item) => {
        if (item.status === 'pending') {
          seenPendingIdsRef.current.add(item.id);
        } else if (
          item.status === 'approved' &&
          (seenPendingIdsRef.current.has(item.id) || item.id === justSubmittedId)
        ) {
          seenPendingIdsRef.current.delete(item.id);
          onApproved?.(item.planId, item.planTitle);
        }
      });
    });
  }, [isOpen, profile?.uid, justSubmittedId, onApproved]);

  const selectedPlan =
    activePricingPlans.find((p) => p.id === selectedPlanId) ?? activePricingPlans[0];
  const selectedLegacyPlan = useMemo(
    () => (selectedPlan ? pricingPlanToPassPlan(selectedPlan) : null),
    [selectedPlan]
  );

  const recommendedCoupons = useMemo(() => {
    if (!selectedLegacyPlan) return [];
    return coupons
      .filter(
        (c) =>
          c.isActive &&
          (!c.expiresAt || c.expiresAt.toMillis() > Date.now()) &&
          (c.usageLimit === 0 || c.usedCount < c.usageLimit) &&
          isCouponApplicableToPlan(c, selectedLegacyPlan)
      )
      .slice(0, 3);
  }, [coupons, selectedLegacyPlan]);

  const couponEval = useMemo(() => {
    if (!selectedLegacyPlan || !appliedCoupon) {
      return { valid: false, discountInr: 0, reason: undefined };
    }
    return evaluateCouponForOrder(appliedCoupon, selectedLegacyPlan.priceInr, selectedLegacyPlan);
  }, [appliedCoupon, selectedLegacyPlan]);

  useEffect(() => {
    if (appliedCoupon && selectedLegacyPlan && !couponEval.valid) {
      setCouponError(couponEval.reason || 'Coupon does not apply to this pass.');
      setAppliedCoupon(null);
    }
  }, [appliedCoupon, selectedLegacyPlan, couponEval]);

  const originalAmountInr = selectedPlan?.priceINR || 0;
  const couponDiscountInr = couponEval.valid ? couponEval.discountInr : 0;
  const afterCoupon = Math.max(0, originalAmountInr - couponDiscountInr);
  const walletUsedInr = useWallet
    ? Math.min(Math.max(0, Math.floor(walletBalanceInr)), afterCoupon)
    : 0;
  const finalAmountInr = Math.max(0, afterCoupon - walletUsedInr);

  const uploadedQrImage = siteSettings.manualQrImageDataUrl?.trim() || '';
  const payeeName = siteSettings.manualQrPayeeName?.trim() || 'Score Vault';
  const upiId = siteSettings.manualQrUpiId?.trim() || '';

  const upiDeepLink = useMemo(() => {
    if (!upiId || !selectedPlan || finalAmountInr <= 0) return '';
    const params = new URLSearchParams({
      pa: upiId,
      pn: payeeName.slice(0, 48),
      am: String(finalAmountInr),
      cu: 'INR',
      tn: `${selectedPlan.title} (${selectedPlan.validityDays}d)`.slice(0, 60),
    });
    return `upi://pay?${params.toString()}`;
  }, [upiId, payeeName, selectedPlan, finalAmountInr]);

  useEffect(() => {
    let active = true;
    if (!isOpen || !upiDeepLink) {
      setDynamicQrDataUrl('');
      return;
    }
    void QRCode.toDataURL(upiDeepLink, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDynamicQrDataUrl(url);
      })
      .catch(() => {
        if (active) setDynamicQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, upiDeepLink]);

  useEffect(() => {
    if (!isOpen || submitting || activatingFree) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, activatingFree, onClose]);

  if (!isOpen || !selectedPlan || !selectedLegacyPlan) return null;

  const applyCodeString = (raw: string) => {
    setCouponError(null);
    const code = raw.trim().toUpperCase();
    if (!code) {
      setCouponError('Please enter a coupon code.');
      return;
    }
    const found = coupons.find((c) => c.code.trim().toUpperCase() === code);
    if (!found) {
      setCouponError(`Coupon "${code}" not found.`);
      return;
    }
    const res = evaluateCouponForOrder(found, selectedLegacyPlan.priceInr, selectedLegacyPlan);
    if (!res.valid) {
      setCouponError(res.reason || 'Coupon cannot be applied to this pass.');
      return;
    }
    setAppliedCoupon(found);
    setCouponInput(found.code);
  };

  const handleCopyUpi = () => {
    if (!upiId) return;
    void navigator.clipboard?.writeText(upiId);
    setCopiedUpi(true);
    window.setTimeout(() => setCopiedUpi(false), 1800);
  };

  const handleFreeActivate = async () => {
    if (!profile) {
      onSignIn();
      return;
    }
    setActivatingFree(true);
    setSubmitError(null);
    try {
      const order = await createPaymentOrder(selectedLegacyPlan, {
        couponId: couponEval.valid && appliedCoupon ? appliedCoupon.id : '',
        useWallet,
      });
      const verified = await verifyPaymentOrder({
        mode: 'free_coupon',
        orderId: order.orderId,
      });
      const { legacyReceipt } = await activatePurchasedPassIdempotent({
        profile,
        plan: selectedPlan,
        provider: verified.provider,
        orderId: verified.orderId,
        paymentId: verified.paymentId,
        finalAmountInr: 0,
        coupon: couponEval.valid ? appliedCoupon : null,
        couponDiscountInr: order.verifiedCouponDiscountInr,
        walletUsedInr: order.verifiedWalletUsedInr,
      });
      onSuccess?.(legacyReceipt);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to activate pass.');
    } finally {
      setActivatingFree(false);
    }
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) {
      onSignIn();
      return;
    }
    const cleanUtr = utrReference.trim();
    if (cleanUtr.length < 4) {
      setSubmitError('Enter your UTR / UPI transaction reference ID (min 4 chars).');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const id = await submitManualQrVerification({
        profile,
        plan: selectedPlan,
        utrReference: cleanUtr,
        originalAmountInr,
        finalAmountInr,
        couponCode: appliedCoupon?.code,
        couponDiscountInr,
        walletPointsUsedInr: walletUsedInr,
      });
      seenPendingIdsRef.current.add(id);
      setJustSubmittedId(id);
      setUtrReference('');
      onNotify?.(
        'UTR submitted! Your exam screen will open automatically as soon as Admin approves.',
        'success'
      );
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit verification request.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeQrSrc = dynamicQrDataUrl || uploadedQrImage;
  const showPlanPicker = !initialPlanId && activePricingPlans.length > 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-safe bg-slate-950/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-qr-checkout-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[92dvh] flex flex-col rounded-2xl bg-white dark:bg-[#0F1624] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="bg-[#090C14] text-white px-5 py-4 flex items-center justify-between gap-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-400 shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="manual-qr-checkout-title" className="text-base font-bold text-white truncate">
                {selectedPlan.title}
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {selectedPlan.validityDays} Days · Instant UPI QR Payment
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex-1 min-h-0 overflow-y-auto sv-scroll-pane space-y-4">
          {canSwitchToRazorpay && onSwitchToRazorpay && (
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 gap-1">
              <div className="h-8 px-3 rounded-lg bg-white dark:bg-slate-900 text-slate-950 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs">
                <QrCode className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>UPI QR &amp; UTR</span>
              </div>
              <button
                type="button"
                onClick={onSwitchToRazorpay}
                className="h-8 px-3 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                <span>Razorpay (Cards &amp; UPI)</span>
              </button>
            </div>
          )}
          {showPlanPicker && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {activePricingPlans.map((plan) => {
                const selected = plan.id === selectedPlan.id;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      selected
                        ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-500 ring-1 ring-emerald-500/30'
                        : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {plan.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {plan.validityDays}d
                      </p>
                    </div>
                    <span className="font-mono text-sm font-extrabold text-slate-950 dark:text-white tabular-nums">
                      ₹{plan.priceINR.toLocaleString('en-IN')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Coupon + Optional Wallet */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5 bg-slate-50/70 dark:bg-slate-900/40">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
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
                  className="text-[11px] text-rose-600 font-semibold hover:underline cursor-pointer"
                >
                  Remove {appliedCoupon.code}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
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
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => applyCodeString(couponInput)}
                className="px-4 py-2 text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-950 rounded-lg cursor-pointer shrink-0"
              >
                Apply
              </button>
            </div>

            {couponError && <p className="text-[11px] text-rose-600 dark:text-rose-400">{couponError}</p>}

            {appliedCoupon && couponDiscountInr > 0 && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                {appliedCoupon.code} applied (-₹{couponDiscountInr})
              </p>
            )}

            {recommendedCoupons.length > 0 && !appliedCoupon && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {recommendedCoupons.map((c) => {
                  const label =
                    c.discountType === 'percent' ? `${c.discountValue}% OFF` : `₹${c.discountValue} OFF`;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => applyCodeString(c.code)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] bg-white dark:bg-slate-950 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 border border-dashed border-emerald-500 rounded-lg text-slate-900 dark:text-white cursor-pointer"
                    >
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {c.code}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {walletBalanceInr > 0 && (
              <label className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="min-w-0">
                    <span className="block font-semibold truncate">
                      Apply Referral Points ({formatPoints(inrToPoints(walletBalanceInr, siteSettings))} → -₹{walletUsedInr || Math.floor(walletBalanceInr)})
                    </span>
                    <span className="block text-[10px] font-mono text-emerald-700/80 dark:text-emerald-300/80">
                      {formatConversionRate(siteSettings)} · Instant redemption
                    </span>
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={useWallet}
                  onChange={(e) => setUseWallet(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                />
              </label>
            )}
          </div>

          {finalAmountInr === 0 ? (
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 p-5 text-center space-y-3">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Total Payable: <span className="font-mono text-emerald-600 dark:text-emerald-400">₹0</span>
              </p>
              {submitError && (
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{submitError}</p>
              )}
              <button
                type="button"
                disabled={activatingFree}
                onClick={() => void handleFreeActivate()}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
              >
                {activatingFree ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {activatingFree ? 'Activating Pass...' : 'Activate Pass Free (₹0)'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 flex flex-col items-center justify-center text-center gap-3">
                <div className="flex items-center justify-between w-full text-xs">
                  <span className="font-bold text-slate-600 dark:text-slate-300">Scan to Pay</span>
                  <span className="font-mono font-extrabold text-sm text-emerald-600 dark:text-emerald-400 tabular-nums">
                    ₹{finalAmountInr.toLocaleString('en-IN')}
                  </span>
                </div>

                {activeQrSrc ? (
                  <div className="bg-white p-3 rounded-2xl shadow-sm border border-slate-200">
                    <img
                      src={activeQrSrc}
                      alt={`${SCORE_VAULT_BUSINESS.brandName} UPI QR Code`}
                      className="w-44 h-44 object-contain"
                    />
                  </div>
                ) : (
                  <div className="w-44 h-44 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center gap-2 text-slate-400 p-4">
                    <QrCode className="w-8 h-8 opacity-60" />
                    <p className="text-xs">UPI ID or QR not set by Admin yet</p>
                  </div>
                )}

                <div className="space-y-1.5 w-full">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{payeeName}</p>
                  {upiId && (
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleCopyUpi}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-200 hover:border-emerald-500 cursor-pointer"
                      >
                        <span>{upiId}</span>
                        {copiedUpi ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3 text-slate-400" />
                        )}
                      </button>
                      {upiDeepLink && (
                        <a
                          href={upiDeepLink}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                        >
                          Pay via UPI App
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1.5 pb-2.5 border-b border-slate-100 dark:border-slate-800 text-xs">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>Pass Price</span>
                    <span className="font-mono tabular-nums">
                      ₹{originalAmountInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  {(couponDiscountInr > 0 || walletUsedInr > 0) && (
                    <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                      <span>Savings Applied</span>
                      <span className="font-mono tabular-nums">
                        -₹{(couponDiscountInr + walletUsedInr).toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800 font-bold text-sm text-slate-950 dark:text-white">
                    <span>Payable</span>
                    <span className="font-mono text-base tabular-nums text-emerald-600 dark:text-emerald-400">
                      ₹{finalAmountInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {profile ? (
                  <form onSubmit={(e) => void handleSubmitVerification(e)} className="space-y-3">
                    <div>
                      <label
                        htmlFor="manual-qr-utr"
                        className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1"
                      >
                        Enter UTR / Reference ID
                      </label>
                      <input
                        id="manual-qr-utr"
                        type="text"
                        required
                        maxLength={80}
                        value={utrReference}
                        onChange={(e) => {
                          setUtrReference(e.target.value);
                          setSubmitError(null);
                        }}
                        placeholder="e.g. 429812345678"
                        className="w-full px-3 py-2.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    {submitError && (
                      <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                        {submitError}
                      </p>
                    )}

                    {justSubmittedId && (
                      <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Submitted! Verifying now — stays updated automatically.</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting || utrReference.trim().length < 4}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      {submitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      {submitting ? 'Submitting...' : 'Submit UTR & Verify'}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-3 text-center py-3">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Sign in to submit your UTR reference and unlock your pass.
                    </p>
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="w-full py-2.5 rounded-xl bg-slate-950 dark:bg-emerald-500 text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
                    >
                      Sign In to Continue
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {myRequests.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Recent QR Verification Requests
              </p>
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {myRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">
                        {req.planTitle} · <span className="font-mono">₹{req.finalAmountInr}</span>
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        UTR: {req.utrReference} · {formatDateShort(req.createdAt)}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                        req.status === 'approved'
                          ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : req.status === 'rejected'
                          ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {req.status === 'approved' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : req.status === 'rejected' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      {req.status === 'approved'
                        ? 'Unlocked'
                        : req.status === 'rejected'
                        ? 'Rejected'
                        : 'Pending'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
