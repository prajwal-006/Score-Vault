import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Layers,
  LayoutGrid,
  Sparkles,
} from 'lucide-react';
import {
  FIXED_BANKING_COURSES,
  type PassFilterCategory,
} from '../data/scoreVaultCatalog';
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
  sortOrder: number;
}

const CATEGORY_BUTTONS: {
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
 * Clean, Minimalist Passes Page for SCORE VAULT.
 * - Four click-to-reveal category buttons: All Passes, Single Exam, Multiple Exam, Combo.
 * - Pre-made fixed passes only (no custom exam picker).
 * - Clicking a pass reveals concise point-wise bullet inclusions + Enroll button.
 * - Zero All-India live mock cards, zero bottom pricing/enrollment notes, zero Donate box.
 */
export function PassesPage({
  pricingPlans = [],
  activeUserPasses = [],
  userPasses = [],
  justUnlockedPlanId = null,
  onSelectPlan,
  onOpenPurchasedCourses,
}: PassesPageProps) {
  const [selectedCategory, setSelectedCategory] = useState<PassCategoryTab | null>(null);
  const [expandedPassId, setExpandedPassId] = useState<string | null>(null);
  const nowMs = Date.now();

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

  // Merge active Admin-managed pricing plans with SCORE VAULT's pre-made fixed passes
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
        sortOrder: plan.sortOrder ?? 99,
      });
    });

    return list.sort((a, b) => a.sortOrder - b.sortOrder);
  }, [pricingPlans]);

  const visiblePasses = useMemo(() => {
    if (!selectedCategory) return [];
    if (selectedCategory === 'all') return catalogPasses;
    return catalogPasses.filter((item) => item.category === selectedCategory);
  }, [catalogPasses, selectedCategory]);

  const countByTab = (tab: PassCategoryTab): number => {
    if (tab === 'all') return catalogPasses.length;
    return catalogPasses.filter((item) => item.category === tab).length;
  };

  const activePassCount = ownedPlanIds.size;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      {/* Crisp Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          Courses &amp; Passes
        </h1>

        {activePassCount > 0 && onOpenPurchasedCourses && (
          <button
            type="button"
            onClick={onOpenPurchasedCourses}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-900 dark:text-white hover:border-[#0F172A] dark:hover:border-[#FACC15] transition-colors cursor-pointer"
          >
            <span>My Unlocked Exams ({activePassCount})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </header>

      {/* Four Clean Pass Category Buttons (Reveal Content Only When Clicked) */}
      <section aria-label="Pass categories" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {CATEGORY_BUTTONS.map((btn) => {
          const Icon = btn.icon;
          const isActive = selectedCategory === btn.id;
          const count = countByTab(btn.id);

          return (
            <motion.button
              key={btn.id}
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.985 }}
              onClick={() => {
                setSelectedCategory((prev) => (prev === btn.id ? null : btn.id));
                setExpandedPassId(null);
              }}
              aria-pressed={isActive}
              className={`group text-left rounded-2xl border p-5 sm:p-6 transition-all flex flex-col justify-between gap-5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                isActive
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] border-[#0F172A] dark:border-[#FACC15] text-white dark:text-[#0F172A] shadow-lg'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-slate-950 dark:text-white hover:shadow-md'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    isActive
                      ? 'bg-white/15 dark:bg-[#0F172A]/15 text-[#FACC15] dark:text-[#0F172A]'
                      : 'bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-[#FACC15]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <span
                  className={`font-mono text-xs font-bold tabular-nums ${
                    isActive
                      ? 'text-slate-300 dark:text-[#0F172A]/75'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-base sm:text-lg font-extrabold tracking-tight">
                  {btn.label}
                </span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                    isActive ? 'rotate-180' : 'opacity-60'
                  }`}
                />
              </div>
            </motion.button>
          );
        })}
      </section>

      {/* Revealed Pass Cards (Shown Only After Clicking a Category Button) */}
      <AnimatePresence mode="wait">
        {selectedCategory && (
          <motion.section
            key={selectedCategory}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            aria-label="Available passes"
            className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2"
          >
            {visiblePasses.length === 0 ? (
              <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-10 text-center text-sm font-semibold text-slate-500 dark:text-slate-400">
                No passes available in this category
              </div>
            ) : (
              visiblePasses.map((pass) => {
                const isOwned = ownedPlanIds.has(pass.id);
                const isJustUnlocked = justUnlockedPlanId === pass.id;
                const isExpanded = expandedPassId === pass.id;
                const isCombo = pass.category === 'combo';

                return (
                  <article
                    key={pass.id}
                    className={`rounded-2xl border transition-all overflow-hidden ${
                      isExpanded
                        ? 'border-[#0F172A] dark:border-[#FACC15] bg-white dark:bg-slate-900 shadow-lg'
                        : isCombo
                        ? 'border-amber-300/90 dark:border-[#FACC15]/50 bg-gradient-to-b from-[#FFFDF4] to-white dark:from-slate-900 dark:to-slate-950 hover:shadow-md'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-600 hover:shadow-md'
                    }`}
                  >
                    {/* Clickable Pass Header Row */}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPassId((prev) => (prev === pass.id ? null : pass.id))
                      }
                      aria-expanded={isExpanded}
                      className="w-full p-6 text-left flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold text-amber-700 dark:text-[#FACC15]">
                            {pass.categoryLabel}
                          </span>
                          {isOwned && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {isJustUnlocked ? 'Unlocked' : 'Active'}
                            </span>
                          )}
                        </div>
                        <h2 className="font-display text-lg sm:text-xl font-extrabold text-slate-950 dark:text-white leading-snug">
                          {pass.title}
                        </h2>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums">
                          {pass.formattedPrice}
                        </span>
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                            isExpanded
                              ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <ChevronDown
                            className={`w-4 h-4 transition-transform duration-200 ${
                              isExpanded ? 'rotate-180' : ''
                            }`}
                          />
                        </span>
                      </div>
                    </button>

                    {/* Concise Point-Wise Details (Revealed When Pass Is Clicked) */}
                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18 }}
                          className="overflow-hidden"
                        >
                          <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-5">
                            <ul className="space-y-2">
                              {pass.inclusions.map((point) => (
                                <li
                                  key={point}
                                  className="flex items-start gap-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300"
                                >
                                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                  <span>{point}</span>
                                </li>
                              ))}
                            </ul>

                            <button
                              type="button"
                              onClick={() => onSelectPlan(pass.id)}
                              className={`w-full h-11 rounded-xl font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                                isCombo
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
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </article>
                );
              })
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
