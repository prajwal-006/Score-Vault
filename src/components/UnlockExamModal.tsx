import { useMemo } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Crown,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  buildSelectableExamOptions,
  describeAccessScope,
  findMatchingPlansForTest,
  type TestAccessDescriptor,
} from '../lib/accessControl';
import {
  AnimatedPadlock,
  TACTILE_HOVER,
  TACTILE_TAP,
} from './MotionPrimitives';
import type { Exam, PricingPlan, UpscTreeNode } from '../types/platform';

interface UnlockExamModalProps {
  open: boolean;
  testDescriptor: TestAccessDescriptor | null;
  pricingPlans: PricingPlan[];
  exams: Exam[];
  upscNodes: UpscTreeNode[];
  onClose: () => void;
  onSelectPlan: (planId: string) => void;
  onBrowseStore: () => void;
}

export function UnlockExamModal({
  open,
  testDescriptor,
  pricingPlans,
  exams,
  upscNodes,
  onClose,
  onSelectPlan,
  onBrowseStore,
}: UnlockExamModalProps) {
  const examOptions = useMemo(
    () => buildSelectableExamOptions(exams, upscNodes),
    [exams, upscNodes]
  );

  const matchingPlans = useMemo(() => {
    if (!testDescriptor) return [];
    const matched = findMatchingPlansForTest(pricingPlans, testDescriptor);
    if (matched.length > 0) return matched;
    return pricingPlans.filter((p) => p.isActive).slice(0, 3);
  }, [pricingPlans, testDescriptor]);

  const primaryPlan = matchingPlans[0] || null;
  const headingPlanName = primaryPlan ? primaryPlan.title : 'Exam Pass';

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
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <motion.div
            key="unlock-exam-dialog"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#FEF9C3] dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex items-center justify-center shrink-0">
                  <AnimatedPadlock
                    state="rattle"
                    size={20}
                    className="text-[#0F172A] dark:text-[#FACC15]"
                  />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white leading-snug">
                    Unlock with {headingPlanName}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {testDescriptor.title || 'This mock test requires an active exam pass.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close unlock modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Matching Plans */}
            <div className="p-6 space-y-3 max-h-[65vh] overflow-y-auto">
              {matchingPlans.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-5 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    No active plans cover this test yet.
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Visit the Store to explore all available exam passes.
                  </p>
                </div>
              ) : (
                matchingPlans.map((plan, index) => {
                  const isRecommended = index === 0;
                  const scopeSummary = describeAccessScope(plan.accessScope, examOptions).summary;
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

                      {plan.highlights && plan.highlights.length > 0 && (
                        <ul className="space-y-1">
                          {plan.highlights.slice(0, 3).map((item: string, hIdx: number) => (
                            <li
                              key={hIdx}
                              className="flex items-start gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <motion.button
                        type="button"
                        whileHover={TACTILE_HOVER}
                        whileTap={TACTILE_TAP}
                        onClick={() => onSelectPlan(plan.id)}
                        className={`w-full h-10 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          isRecommended
                            ? 'bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A]'
                            : 'bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white'
                        }`}
                      >
                        <span>Unlock Now · ₹{plan.priceINR}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </motion.button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Passes stack safely — existing unlocked courses stay active.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onBrowseStore();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-[#FACC15] hover:underline cursor-pointer shrink-0"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>All Store Plans</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
