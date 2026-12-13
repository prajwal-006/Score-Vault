import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Crown,
  GraduationCap,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  buildSelectableExamOptions,
  classifyPlanType,
  describeAccessScope,
  passPlanToPricingPlan,
} from '../lib/accessControl';
import {
  AnimatedPadlock,
  RollingNumber,
  StaggerGridItem,
  TAB_SPRING,
  TACTILE_HOVER,
  TACTILE_TAP,
  UnlockSheenOverlay,
} from './MotionPrimitives';
import type {
  ActiveUserPass,
  Exam,
  ExamCategory,
  PassPlan,
  PassPurchase,
  PricingPlan,
  PricingPlanType,
  SiteSettings,
  UpscTreeNode,
  UserProfile,
} from '../types/platform';

interface PassesPageProps {
  siteSettings?: SiteSettings;
  plans: PassPlan[];
  pricingPlans?: PricingPlan[];
  exams?: Exam[];
  upscNodes?: UpscTreeNode[];
  profile: UserProfile | null;
  userPasses: PassPurchase[];
  activeUserPasses?: ActiveUserPass[];
  walletBalanceInr: number;
  initialCategoryFilter?: ExamCategory | 'all';
  justUnlockedPlanId?: string | null;
  onSelectPlan: (planId: string) => void;
  onOpenPurchasedCourses?: () => void;
  onOpenRefer?: () => void;
}

type StoreFilterTab = 'all' | PricingPlanType;

const FILTER_TABS: { id: StoreFilterTab; label: string }[] = [
  { id: 'all', label: 'All Passes' },
  { id: 'single_exam', label: 'Single Exam' },
  { id: 'full_category', label: 'Full Category' },
  { id: 'combo', label: 'Combos' },
  { id: 'all_access', label: 'All-Access' },
];

export function PassesPage({
  siteSettings,
  plans,
  pricingPlans = [],
  exams = [],
  upscNodes = [],
  activeUserPasses = [],
  walletBalanceInr,
  justUnlockedPlanId = null,
  onSelectPlan,
  onOpenPurchasedCourses,
  onOpenRefer,
}: PassesPageProps) {
  const [activeFilter, setActiveFilter] = useState<StoreFilterTab>('all');

  const livePricingPlans = useMemo<PricingPlan[]>(() => {
    const source =
      pricingPlans.length > 0 ? pricingPlans : plans.map((p) => passPlanToPricingPlan(p));
    return source
      .filter((p) => p.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.priceINR - b.priceINR);
  }, [pricingPlans, plans]);

  const examOptions = useMemo(
    () => buildSelectableExamOptions(exams, upscNodes),
    [exams, upscNodes]
  );

  const nowMs = Date.now();
  const activeOwnedPasses = useMemo(
    () =>
      activeUserPasses.filter((p) => {
        if (p.status !== 'active' || !p.expiresAt) return false;
        const ms = typeof p.expiresAt === 'number' ? p.expiresAt : p.expiresAt.toMillis();
        return ms > nowMs;
      }),
    [activeUserPasses, nowMs]
  );

  const ownedPlanIds = useMemo(
    () => new Set(activeOwnedPasses.map((p) => p.planId)),
    [activeOwnedPasses]
  );

  const filteredPlans = useMemo(() => {
    if (activeFilter === 'all') return livePricingPlans;
    return livePricingPlans.filter((p) => classifyPlanType(p) === activeFilter);
  }, [livePricingPlans, activeFilter]);

  const referralEnabled = siteSettings?.referralEnabled !== false;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
            Exam Pass Store
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Choose a dedicated single-exam pass, a complete category pack, a custom combo, or
            All-Access. Every pass you purchase stacks cleanly on your account.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {activeOwnedPasses.length > 0 && onOpenPurchasedCourses && (
            <motion.button
              type="button"
              whileHover={TACTILE_HOVER}
              whileTap={TACTILE_TAP}
              onClick={onOpenPurchasedCourses}
              className="h-10 px-4 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <GraduationCap className="w-4 h-4" />
              <span>
                Purchased Courses (<RollingNumber value={activeOwnedPasses.length} />)
              </span>
            </motion.button>
          )}
          {walletBalanceInr > 0 && referralEnabled && onOpenRefer && (
            <button
              type="button"
              onClick={onOpenRefer}
              className="h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="font-mono tabular-nums">₹{walletBalanceInr} Wallet</span>
            </button>
          )}
        </div>
      </div>

      {/* Sliding Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          {FILTER_TABS.map((tab) => {
            const isSelected = activeFilter === tab.id;
            return (
              <motion.button
                key={tab.id}
                type="button"
                whileHover={TACTILE_HOVER}
                whileTap={TACTILE_TAP}
                onClick={() => setActiveFilter(tab.id)}
                className={`relative h-9 px-4 rounded-full text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  isSelected
                    ? 'text-[#0F172A]'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="pricing-filter-pill"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full bg-[#FACC15] shadow-xs"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Pricing Cards Grid */}
      {filteredPlans.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-10 text-center space-y-3">
          <ShoppingBag className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="font-display text-base font-bold text-slate-900 dark:text-white">
            No passes in this filter right now
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Switch to All Passes to view all active exam plans.
          </p>
          {activeFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="text-xs font-bold text-amber-700 dark:text-[#FACC15] hover:underline cursor-pointer"
            >
              Show All Passes
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPlans.map((plan, idx) => {
            const type = classifyPlanType(plan);
            const scopeDescription = describeAccessScope(plan.accessScope, examOptions).summary;
            const isOwned = ownedPlanIds.has(plan.id);
            const isJustUnlocked = justUnlockedPlanId === plan.id;
            const isHighlight = type === 'all_access' || Boolean(plan.badgeText);

            return (
              <StaggerGridItem key={plan.id} index={idx}>
                <div
                  className={`relative overflow-hidden h-full flex flex-col justify-between rounded-2xl border p-6 transition-all shadow-xs ${
                    isOwned
                      ? 'border-emerald-300 dark:border-emerald-500/40 bg-white dark:bg-slate-900'
                      : isHighlight
                      ? 'border-amber-300 dark:border-[#FACC15]/50 bg-white dark:bg-slate-900'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                  }`}
                >
                  <UnlockSheenOverlay active={isJustUnlocked} />

                  <div className="space-y-4">
                    {/* Top Row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {type === 'all_access' ? (
                            <Crown className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          )}
                          <span>
                            {FILTER_TABS.find((t) => t.id === type)?.label || 'Exam Pass'}
                            {plan.badgeText ? ` · ${plan.badgeText}` : ''}
                          </span>
                        </div>
                        <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white leading-snug">
                          {plan.title}
                        </h2>
                      </div>

                      {isOwned && (
                        <div className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          <AnimatedPadlock
                            state="unlocking"
                            size={16}
                            className="text-emerald-600 dark:text-emerald-400"
                          />
                          <span>Active</span>
                        </div>
                      )}
                    </div>

                    {/* Price */}
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-3xl font-extrabold text-slate-950 dark:text-white tabular-nums">
                        ₹<RollingNumber value={plan.priceINR} />
                      </span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        / {plan.validityDays} days
                      </span>
                    </div>

                    {/* Exact Included Scope */}
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5 space-y-0.5">
                      <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        Included access
                      </p>
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-relaxed">
                        {scopeDescription}
                      </p>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {plan.description}
                    </p>

                    {/* Highlights */}
                    {plan.highlights && plan.highlights.length > 0 && (
                      <ul className="space-y-2 pt-1">
                        {plan.highlights.map((item: string, hIdx: number) => (
                          <li
                            key={hIdx}
                            className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* CTA */}
                  <div className="pt-6">
                    <motion.button
                      type="button"
                      whileHover={TACTILE_HOVER}
                      whileTap={TACTILE_TAP}
                      onClick={() => onSelectPlan(plan.id)}
                      className={`w-full h-11 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                        isOwned
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : isHighlight
                          ? 'bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A]'
                          : 'bg-[#0F172A] dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white'
                      }`}
                    >
                      <span>{isOwned ? 'Extend Pass' : `Buy Pass · ₹${plan.priceINR}`}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </motion.button>
                  </div>
                </div>
              </StaggerGridItem>
            );
          })}
        </div>
      )}

      {/* Trust Note */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          Instant activation via Razorpay UPI, Cards & NetBanking. Multiple passes stack without
          overwriting previous purchases.
        </span>
      </div>
    </div>
  );
}
