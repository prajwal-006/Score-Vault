import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Gift,
  Layers,
  LayoutGrid,
  Loader2,
  Repeat,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {
  FIXED_BANKING_COURSES,
  type PassFilterCategory,
} from '../data/scoreVaultCatalog';
import {
  collectKnownTreeNodeIds,
  doesPricingPlanCoverTest,
  type AccessScope,
  type TestAccessDescriptor,
} from '../lib/accessControl';
import {
  type ActiveUserPass,
  type Exam,
  type LegalSectionId,
  type PassPlan,
  type PassPurchase,
  type PricingPlan,
  type SiteSettings,
  type SubscriptionPlanConfig,
  type UpscTreeNode,
  type UserProfile,
  type UserSubscriptionRecord,
} from '../types/platform';

interface PassesPageProps {
  siteSettings: SiteSettings;
  plans: PassPlan[];
  pricingPlans?: PricingPlan[];
  subscriptionPlans?: SubscriptionPlanConfig[];
  userSubscriptions?: UserSubscriptionRecord[];
  exams?: Exam[];
  upscNodes?: UpscTreeNode[];
  profile: UserProfile | null;
  userPasses?: PassPurchase[];
  activeUserPasses?: ActiveUserPass[];
  walletBalanceInr?: number;
  justUnlockedPlanId?: string | null;
  subscriptionBusyPlanId?: string | null;
  returnLabel?: string | null;
  lockedTestTitle?: string | null;
  highlightedDescriptor?: TestAccessDescriptor | null;
  onReturnToTree?: () => void;
  onSelectPlan: (planId: string) => void;
  onSelectSubscriptionPlan?: (plan: SubscriptionPlanConfig) => void;
  onOpenPurchasedCourses?: () => void;
  onOpenManageSubscription?: () => void;
  onOpenRefer?: () => void;
  onOpenLegal?: (section: LegalSectionId) => void;
  onStartFreeSample?: () => void;
  onStartMonthlyMock?: () => void;
  onRequireAuth?: () => void;
  onSuccessToast?: (message: string) => void;
}

type PassCategoryTab = 'all' | PassFilterCategory;

interface NormalizedPassItem {
  id: string;
  title: string;
  category: PassFilterCategory;
  categoryLabel: string;
  priceINR: number;
  formattedPrice: string;
  validityLabel: string;
  inclusions: string[];
  accessScope: AccessScope;
  sortOrder: number;
}

const CATEGORY_TABS: {
  id: PassCategoryTab;
  label: string;
  icon: typeof LayoutGrid;
}[] = [
  { id: 'all', label: 'All Passes', icon: LayoutGrid },
  { id: 'single', label: 'Single Exam', icon: BookOpen },
  { id: 'multiple', label: 'Multiple Exam', icon: Layers },
  { id: 'combo', label: 'Combo', icon: Sparkles },
];

function inferPassCategory(plan: PricingPlan): PassFilterCategory {
  if (plan.passType === 'single_exam') return 'single';
  if (plan.passType === 'all_access') return 'combo';
  const badge = (plan.badgeText || '').toLowerCase();
  const title = (plan.title || '').toLowerCase();
  if (badge.includes('single')) return 'single';
  if (badge.includes('all-in-one') || title.includes('all-in-one') || title.includes('combo')) {
    return 'combo';
  }
  if (badge.includes('multiple') || plan.passType === 'combo' || plan.passType === 'full_category') {
    return 'multiple';
  }
  return 'single';
}

function categoryLabelFor(cat: PassFilterCategory): string {
  if (cat === 'single') return 'Single Exam';
  if (cat === 'multiple') return 'Multiple Exam';
  return 'Combo';
}

/**
 * Neat, High-Efficiency Pass Selection Screen for SCORE VAULT.
 * Once a pass is unlocked or user taps Back, returns directly to the exact exam tree page.
 */
export function PassesPage({
  siteSettings,
  pricingPlans = [],
  subscriptionPlans = [],
  userSubscriptions = [],
  upscNodes = [],
  activeUserPasses = [],
  userPasses = [],
  walletBalanceInr = 0,
  justUnlockedPlanId = null,
  subscriptionBusyPlanId = null,
  returnLabel = null,
  lockedTestTitle = null,
  highlightedDescriptor = null,
  onReturnToTree,
  onSelectPlan,
  onSelectSubscriptionPlan,
  onOpenManageSubscription,
  onOpenRefer,
  onOpenLegal,
  onStartFreeSample,
  onStartMonthlyMock,
}: PassesPageProps) {
  const isRazorpayActive = siteSettings.razorpayEnabled !== false;
  const isManualQrActive = Boolean(siteSettings.manualQrModeEnabled) || !isRazorpayActive;
  const [selectedCategory, setSelectedCategory] = useState<PassCategoryTab>('all');
  const nowMs = Date.now();
  const knownTreeNodeIds = useMemo(() => collectKnownTreeNodeIds(upscNodes), [upscNodes]);

  const ownedPlanIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of activeUserPasses) {
      if (p.status !== 'active' || !p.expiresAt) continue;
      const ms = typeof p.expiresAt === 'number' ? p.expiresAt : p.expiresAt.toMillis();
      if (ms > nowMs) ids.add(p.planId);
    }
    for (const p of userPasses) {
      if (p.status === 'active' && p.validUntil && p.validUntil.toMillis() > nowMs) {
        ids.add(p.planId);
      }
    }
    return ids;
  }, [activeUserPasses, userPasses, nowMs]);

  const catalogPasses = useMemo<NormalizedPassItem[]>(() => {
    const adminMap = new Map<string, PricingPlan>();
    pricingPlans.forEach((p) => adminMap.set(p.id, p));

    const list: NormalizedPassItem[] = [];
    const seen = new Set<string>();

    FIXED_BANKING_COURSES.forEach((course) => {
      seen.add(course.id);
      const override = adminMap.get(course.id);
      if (override && override.isActive === false) return;
      const price = override?.priceINR ?? course.priceINR;
      const cat = override ? inferPassCategory(override) : course.passCategory;
      list.push({
        id: course.id,
        title: override?.title?.trim() || course.title,
        category: cat,
        categoryLabel: categoryLabelFor(cat),
        priceINR: price,
        formattedPrice: `₹${price.toLocaleString('en-IN')}`,
        validityLabel: override?.validityDays
          ? `${override.validityDays} Days`
          : course.validityLabel,
        inclusions:
          override?.highlights && override.highlights.length > 0
            ? override.highlights
            : course.inclusions,
        accessScope: override?.accessScope || course.accessScope,
        sortOrder: override?.sortOrder ?? course.sortOrder,
      });
    });

    pricingPlans.forEach((plan) => {
      if (seen.has(plan.id) || !plan.isActive) return;
      const cat = inferPassCategory(plan);
      list.push({
        id: plan.id,
        title: plan.title,
        category: cat,
        categoryLabel: categoryLabelFor(cat),
        priceINR: plan.priceINR,
        formattedPrice: `₹${plan.priceINR.toLocaleString('en-IN')}`,
        validityLabel: `${plan.validityDays} Days`,
        inclusions: plan.highlights?.length ? plan.highlights : [plan.description].filter(Boolean),
        accessScope: plan.accessScope,
        sortOrder: plan.sortOrder ?? 99,
      });
    });

    return list.sort((a, b) => a.sortOrder - b.sortOrder);
  }, [pricingPlans]);

  const visiblePasses = useMemo(() => {
    if (selectedCategory === 'all') return catalogPasses;
    return catalogPasses.filter((item) => item.category === selectedCategory);
  }, [catalogPasses, selectedCategory]);

  const countByTab = (tab: PassCategoryTab): number => {
    if (tab === 'all') return catalogPasses.length;
    return catalogPasses.filter((item) => item.category === tab).length;
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-9 space-y-6">
      {/* Compact Header & Segmented Category Filter Bar */}
      <header className="flex flex-col gap-4 border-b border-slate-200/90 dark:border-slate-800 pb-5">
        {onReturnToTree && (
          <div>
            <button
              type="button"
              onClick={onReturnToTree}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1624] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-[#FACC15] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to {returnLabel || 'Exam Tree'}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
              Courses &amp; Passes
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              {lockedTestTitle
                ? `Unlock "${lockedTestTitle}" with a matching pass below — you will return straight back to this page once unlocked.`
                : 'Structured mock test series, sectional drills, and previous year question papers across all active exam tracks.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {walletBalanceInr > 0 && (
              <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <Wallet className="w-3.5 h-3.5" />
                Wallet: ₹{walletBalanceInr.toLocaleString('en-IN')}
              </span>
            )}
            {onOpenRefer && (
              <button
                type="button"
                onClick={onOpenRefer}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1624] hover:border-amber-400 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Gift className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                Refer &amp; Earn
              </button>
            )}
          </div>
        </div>

        {/* Crisp Segmented Filter Tabs */}
        <nav
          aria-label="Filter exam passes"
          className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100/90 dark:bg-[#0F1624] border border-slate-200/80 dark:border-slate-800 w-full sm:w-fit"
        >
          {CATEGORY_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = selectedCategory === tab.id;
            const count = countByTab(tab.id);

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedCategory(tab.id)}
                aria-pressed={isActive}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded-md ${
                    isActive
                      ? 'bg-white/15 dark:bg-[#0F172A]/15 text-slate-100 dark:text-[#0F172A]'
                      : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Equal-Height, Cleanly Aligned Pass Cards Grid */}
      <section
        aria-label="Available exam passes"
        className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 items-stretch"
      >
        {visiblePasses.length === 0 ? (
          <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-10 text-center text-sm font-semibold text-slate-500 dark:text-slate-400">
            No passes available in this category
          </div>
        ) : (
          visiblePasses.map((pass) => {
            const isOwned = ownedPlanIds.has(pass.id);
            const isJustUnlocked = justUnlockedPlanId === pass.id;
            const isCombo = pass.category === 'combo';
            const matchesLockedTest =
              Boolean(highlightedDescriptor) &&
              doesPricingPlanCoverTest(
                { accessScope: pass.accessScope },
                highlightedDescriptor!,
                knownTreeNodeIds
              );

            return (
              <motion.article
                key={pass.id}
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className={`sv-specular-card sv-tactile-card rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-5 transition-all ${
                  isOwned
                    ? 'sv-tier-glow border-emerald-500/70 dark:border-emerald-400/60 bg-white dark:bg-[#0F1624]'
                    : matchesLockedTest
                    ? 'sv-tier-glow border-[#FACC15] ring-2 ring-[#FACC15]/40 bg-gradient-to-b from-[#FFFDF4] to-white dark:from-[#0F1624] dark:to-[#090C14]'
                    : isCombo
                    ? 'sv-tier-glow border-amber-300/90 dark:border-[#FACC15]/50 bg-gradient-to-b from-[#FFFDF4] to-white dark:from-[#0F1624] dark:to-[#090C14]'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1624]'
                }`}
              >
                <div className="space-y-4">
                  {/* Top Metadata Row */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                          isCombo
                            ? 'bg-amber-100/90 dark:bg-[#FACC15]/15 text-amber-800 dark:text-[#FACC15]'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {pass.categoryLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <CalendarClock className="w-3.5 h-3.5" />
                        {pass.validityLabel}
                      </span>
                    </div>

                    {isOwned ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isJustUnlocked ? 'Unlocked' : 'Active'}
                      </span>
                    ) : matchesLockedTest ? (
                      <span className="text-[11px] font-extrabold text-amber-700 dark:text-[#FACC15]">
                        Unlocks this test
                      </span>
                    ) : null}
                  </div>

                  {/* Pass Title & Price */}
                  <div className="flex items-baseline justify-between gap-4 border-b border-slate-100 dark:border-slate-800/90 pb-3.5">
                    <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-950 dark:text-white leading-snug">
                      {pass.title}
                    </h2>
                    <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums shrink-0">
                      {pass.formattedPrice}
                    </p>
                  </div>

                  {/* Concise Point-Wise Inclusions */}
                  <ul className="space-y-2">
                    {pass.inclusions.map((point) => (
                      <li
                        key={point}
                        className="flex items-start gap-2 text-xs sm:text-[13px] leading-relaxed text-slate-700 dark:text-slate-300"
                      >
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Primary CTA */}
                <button
                  type="button"
                  onClick={() => onSelectPlan(pass.id)}
                  className={`w-full h-11 rounded-xl font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    isCombo || matchesLockedTest
                      ? 'bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A]'
                      : 'bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A]'
                  }`}
                >
                  <span>
                    {isOwned
                      ? `Renew — ${pass.formattedPrice}`
                      : `Unlock Pass — ${pass.formattedPrice}`}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </motion.article>
            );
          })
        )}
      </section>

      {/* Recurring AutoPay Memberships (only shown when Razorpay gateway is ON) */}
      {isRazorpayActive && subscriptionPlans.length > 0 && onSelectSubscriptionPlan && (
        <section
          aria-label="AutoPay subscriptions"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1624] p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-extrabold text-slate-950 dark:text-white flex items-center gap-2">
                <Repeat className="w-4 h-4 text-[#1D4ED8] dark:text-[#FACC15]" />
                Flexible AutoPay Memberships
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Start with a low monthly or quarterly plan. Cancel any time before renewal.
              </p>
            </div>
            {userSubscriptions.some((s) => s.status === 'active' || s.status === 'pending') &&
              onOpenManageSubscription && (
                <button
                  type="button"
                  onClick={onOpenManageSubscription}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Manage AutoPay
                </button>
              )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            {subscriptionPlans.map((plan) => {
              const isBusy = subscriptionBusyPlanId === plan.id;
              const isActiveSub = userSubscriptions.some(
                (s) => s.planId === plan.id && s.status === 'active'
              );
              return (
                <div
                  key={plan.id}
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                    plan.isPopular
                      ? 'border-amber-300 dark:border-[#FACC15]/50 bg-amber-50/40 dark:bg-slate-900/70'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {plan.name}
                      </p>
                      {plan.badgeText && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 dark:bg-[#FACC15]/15 text-amber-800 dark:text-[#FACC15]">
                          {plan.badgeText}
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-xl font-extrabold text-slate-950 dark:text-white tabular-nums">
                      ₹{plan.amountINR}
                      <span className="text-xs font-sans font-semibold text-slate-500 dark:text-slate-400">
                        /{plan.interval === 'quarterly' ? '3 mo' : 'mo'}
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{plan.tagline}</p>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onSelectSubscriptionPlan(plan)}
                    className="w-full py-2.5 px-3 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-white dark:text-[#0F172A] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Connecting...
                      </>
                    ) : isActiveSub ? (
                      'Active AutoPay'
                    ) : (
                      `Start ${plan.name}`
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Free Trials & Legal Trust Footer */}
      {(onStartFreeSample || onStartMonthlyMock || onOpenLegal) && (
        <footer className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            {onStartFreeSample && (
              <button
                type="button"
                onClick={onStartFreeSample}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1624] hover:border-slate-400 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Try a Free Sample Test
              </button>
            )}
            {onStartMonthlyMock && (
              <button
                type="button"
                onClick={onStartMonthlyMock}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1624] hover:border-slate-400 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Attempt Monthly Live Mock
              </button>
            )}
          </div>

          {onOpenLegal && (
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                {isRazorpayActive && isManualQrActive
                  ? 'Razorpay & Verified UPI QR'
                  : isManualQrActive
                  ? 'Verified UPI QR Checkout'
                  : 'Secured by Razorpay'}
              </span>
              <button
                type="button"
                onClick={() => onOpenLegal('refund')}
                className="hover:underline text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Refund Policy
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="hover:underline text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Terms
              </button>
            </div>
          )}
        </footer>
      )}
    </div>
  );
}
