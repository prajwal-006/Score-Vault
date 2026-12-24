import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Crown,
  Loader2,
  Repeat,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  buildSelectableExamOptions,
  collectKnownTreeNodeIds,
  describeAccessScope,
  findMatchingPlansForTest,
  type TestAccessDescriptor,
} from '../lib/accessControl';
import { SUBSCRIPTION_PLANS } from '../data/subscriptionPlans';
import { CircuitButton } from './CircuitPrimitives';
import type {
  Exam,
  PricingPlan,
  SubscriptionPlanConfig,
  UpscTreeNode,
} from '../types/platform';

interface UnlockExamModalProps {
  open: boolean;
  testDescriptor: TestAccessDescriptor | null;
  pricingPlans: PricingPlan[];
  subscriptionPlans?: SubscriptionPlanConfig[];
  exams: Exam[];
  upscNodes: UpscTreeNode[];
  singleUnlockBusy?: boolean;
  subscriptionBusyPlanId?: string | null;
  manualQrModeEnabled?: boolean;
  razorpayEnabled?: boolean;
  onUnlockSingleTest?: (test: TestAccessDescriptor) => void;
  onSelectSubscriptionPlan?: (plan: SubscriptionPlanConfig) => void;
  onClose: () => void;
  onSelectPlan: (planId: string) => void;
  onBrowseStore: () => void;
}

export function UnlockExamModal({
  open,
  testDescriptor,
  pricingPlans,
  subscriptionPlans = SUBSCRIPTION_PLANS,
  exams,
  upscNodes,
  singleUnlockBusy = false,
  subscriptionBusyPlanId = null,
  manualQrModeEnabled = false,
  razorpayEnabled = true,
  onUnlockSingleTest,
  onSelectSubscriptionPlan,
  onClose,
  onSelectPlan,
  onBrowseStore,
}: UnlockExamModalProps) {
  const [billingTab, setBillingTab] = useState<'autopay' | 'one_time'>('one_time');

  const examOptions = useMemo(
    () => buildSelectableExamOptions(exams, upscNodes),
    [exams, upscNodes]
  );

  const knownTreeNodeIds = useMemo(() => collectKnownTreeNodeIds(upscNodes), [upscNodes]);

  const matchingPlans = useMemo(() => {
    if (!testDescriptor) return [];
    const matched = findMatchingPlansForTest(pricingPlans, testDescriptor, knownTreeNodeIds);
    if (matched.length > 0) return matched;
    return pricingPlans.filter((p) => p.isActive).slice(0, 3);
  }, [pricingPlans, testDescriptor, knownTreeNodeIds]);

  const singlePriceINR =
    typeof testDescriptor?.singlePriceINR === 'number' && testDescriptor.singlePriceINR > 0
      ? Math.round(testDescriptor.singlePriceINR)
      : 0;

  return (
    <AnimatePresence>
      {open && testDescriptor && (
        <motion.div
          key="unlock-exam-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            key="unlock-exam-dialog"
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            {/* Distinctive Activation Header with 2-Step Course Activation Journey */}
            <div className="bg-[#0F172A] px-6 py-5 text-white space-y-4 shrink-0">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
                    <Unlock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#FACC15]">
                      Course Activation Required
                    </p>
                    <h2 className="font-display text-lg font-extrabold text-white leading-snug">
                      Purchase &amp; Activate Test Series
                    </h2>
                    <p className="text-xs text-slate-300 truncate mt-0.5">
                      {testDescriptor.title || 'Selected Mock Test'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close activation dialog"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 2-Step Activation Stepper */}
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div className="flex items-center gap-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-3 py-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-400 text-[#0F172A] flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      Step 1 · Done
                    </p>
                    <p className="text-xs font-semibold text-white truncate">Account Signed In</p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl bg-[#FACC15]/15 border border-[#FACC15]/45 px-3 py-2">
                  <span className="w-5 h-5 rounded-full bg-[#FACC15] text-[#0F172A] text-[11px] font-extrabold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#FACC15]">
                      Step 2 · Next
                    </p>
                    <p className="text-xs font-semibold text-white truncate">
                      Activate Course Pass
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Segmented Billing Mode Switch (only show AutoPay when Razorpay is active) */}
            {razorpayEnabled && (
              <div className="px-6 pt-4 pb-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
                <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/90 gap-1">
                  <button
                    type="button"
                    onClick={() => setBillingTab('one_time')}
                    className={`h-9 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      billingTab === 'one_time'
                        ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <ShoppingBag className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                    <span>Exam Passes &amp; Combos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingTab('autopay')}
                    className={`h-9 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      billingTab === 'autopay'
                        ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Repeat className="w-3.5 h-3.5 text-[#4A7C59] dark:text-emerald-400" />
                    <span>AutoPay · Cancel Anytime</span>
                  </button>
                </div>
              </div>
            )}

            {/* Plan List */}
            <div className="p-6 space-y-3 overflow-y-auto overscroll-contain">
              {razorpayEnabled && billingTab === 'autopay' ? (
                <>
                  {subscriptionPlans.map((plan) => {
                    const isBusy = subscriptionBusyPlanId === plan.id;
                    const isPopular = Boolean(plan.isPopular);
                    return (
                      <div
                        key={plan.id}
                        className={`rounded-xl border p-4 space-y-3 transition-colors ${
                          isPopular
                            ? 'border-[#4A7C59] dark:border-emerald-500/60 bg-emerald-50/40 dark:bg-emerald-500/5'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-display text-sm font-bold text-slate-950 dark:text-white">
                                {plan.name}
                              </span>
                              {plan.badgeText && (
                                <span className="text-[11px] font-bold text-[#2E553A] dark:text-emerald-400">
                                  · {plan.badgeText}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              {plan.tagline}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono text-lg font-extrabold text-slate-950 dark:text-white tabular-nums">
                              ₹{plan.amountINR}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {plan.interval === 'quarterly' ? '/ 3 months' : '/ month'}
                            </p>
                          </div>
                        </div>

                        <ul className="space-y-1">
                          {plan.highlights.slice(0, 3).map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#4A7C59] dark:text-emerald-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>

                        <CircuitButton
                          variant={isPopular ? 'emerald' : 'dark'}
                          size="md"
                          fullWidth
                          circuitFrom="unlock_modal"
                          circuitTo="checkout_modal"
                          disabled={Boolean(subscriptionBusyPlanId)}
                          onClick={() => onSelectSubscriptionPlan?.(plan)}
                        >
                          {isBusy ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Opening Razorpay AutoPay…</span>
                            </>
                          ) : (
                            <>
                              <span>
                                Activate Now · ₹{plan.amountINR}
                                {plan.interval === 'quarterly' ? '/3 mo' : '/mo'}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </>
                          )}
                        </CircuitButton>
                      </div>
                    );
                  })}
                </>
              ) : (
                <>
                  {singlePriceINR > 0 && onUnlockSingleTest && testDescriptor.id && (
                    <div className="rounded-xl border-2 border-[#4A7C59] bg-[#4A7C59]/8 dark:bg-[#4A7C59]/15 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#2E553A] dark:text-emerald-300">
                            Instant Single-Test Unlock
                          </p>
                          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white truncate">
                            {testDescriptor.title || 'Unlock Just This Test'}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            Lifetime access to this paper — starts immediately after payment.
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-lg font-extrabold text-[#2E553A] dark:text-emerald-300 tabular-nums">
                            ₹{singlePriceINR}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">One-time</p>
                        </div>
                      </div>
                      <CircuitButton
                        variant="emerald"
                        size="md"
                        fullWidth
                        circuitFrom="unlock_modal"
                        circuitTo="checkout_modal"
                        disabled={singleUnlockBusy}
                        onClick={() => onUnlockSingleTest(testDescriptor)}
                      >
                        <span>
                          {singleUnlockBusy
                            ? 'Opening Checkout…'
                            : `Activate Just This Test (₹${singlePriceINR})`}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </CircuitButton>
                    </div>
                  )}

                  {matchingPlans.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 p-4 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                      <p className="font-bold text-slate-900 dark:text-white">No bundle matched this test yet</p>
                      <p>
                        View all active exam passes on the Passes page or contact{' '}
                        <span className="font-mono font-semibold">scorevault47@gmail.com</span> for assistance.
                      </p>
                    </div>
                  ) : (
                    matchingPlans.map((plan, index) => {
                      const isRecommended = index === 0;
                      const scopeSummary = describeAccessScope(
                        plan.accessScope,
                        examOptions,
                        upscNodes
                      ).summary;
                      return (
                        <div
                          key={plan.id}
                          className={`rounded-xl border p-4 space-y-3 transition-colors ${
                            isRecommended
                              ? 'border-amber-400 dark:border-[#FACC15]/70 bg-amber-50/40 dark:bg-amber-500/5'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2">
                                {plan.accessScope.isAllAccess ? (
                                  <Crown className="w-4 h-4 text-amber-600 dark:text-[#FACC15] shrink-0" />
                                ) : (
                                  <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                )}
                                <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white truncate">
                                  {plan.title}
                                </h3>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300">
                                {scopeSummary}
                              </p>
                            </div>

                            <div className="text-right shrink-0">
                              <p className="font-mono text-lg font-extrabold text-slate-950 dark:text-white tabular-nums">
                                ₹{plan.priceINR}
                              </p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {plan.validityDays} days
                              </p>
                            </div>
                          </div>

                          <CircuitButton
                            variant={isRecommended ? 'primary' : 'dark'}
                            size="md"
                            fullWidth
                            circuitFrom="unlock_modal"
                            circuitTo="checkout_modal"
                            onClick={() => onSelectPlan(plan.id)}
                          >
                            <span>Purchase &amp; Activate · ₹{plan.priceINR}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </CircuitButton>
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-[#4A7C59] dark:text-emerald-400 shrink-0" />
                {!razorpayEnabled && manualQrModeEnabled
                  ? 'Pay via UPI QR & verify instantly back into your exam.'
                  : manualQrModeEnabled
                  ? 'UPI QR & Razorpay supported — returns you straight to this exam.'
                  : 'Instant unlock via Razorpay & UPI — returns you to this exam.'}
              </span>
              <CircuitButton
                variant="secondary"
                size="sm"
                circuitFrom="unlock_modal"
                circuitTo="passes"
                onClick={() => {
                  onClose();
                  onBrowseStore();
                }}
                className="shrink-0"
              >
                <span>All Store Plans</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </CircuitButton>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
