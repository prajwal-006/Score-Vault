import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Edit3,
  Layers,
  Percent,
  Plus,
  RotateCcw,
  Tag,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { deleteCoupon, seedDefaultCoupons, upsertCoupon } from '../../lib/platformService';
import {
  ALL_EXAM_CATEGORIES,
  EXAM_CATEGORY_LABELS,
  formatDateShort,
  getCouponScopeLabel,
  getPassPlanScopeLabel,
  isCouponApplicableToPlan,
  type CouponCode,
  type CouponDiscountType,
  type Exam,
  type ExamCategory,
  type PassPlan,
} from '../../types/platform';

interface AdminCouponsTabProps {
  coupons: CouponCode[];
  plans: PassPlan[];
  exams?: Exam[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type CouponScopeMode = 'all' | 'exams' | 'plans';
type CouponFilterKey = 'all' | 'global' | 'plan_specific' | ExamCategory;

interface CouponDraft {
  id?: string;
  code: string;
  description: string;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountInr: number;
  minOrderInr: number;
  usageLimit: number;
  scopeMode: CouponScopeMode;
  allowedCategories: ExamCategory[];
  applicablePlanIds: string[];
  expiresAtIso: string;
  isActive: boolean;
}

export function AdminCouponsTab({
  coupons,
  plans,
  exams = [],
  onNotify,
}: AdminCouponsTabProps) {
  const [draft, setDraft] = useState<CouponDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [examFilter, setExamFilter] = useState<CouponFilterKey>('all');

  const activePlans = useMemo(() => plans.filter((p) => p.isActive), [plans]);

  // Group sample exam names by category so admin sees which exams live under each category
  const examNamesByCategory = useMemo(() => {
    const map = new Map<ExamCategory, string[]>();
    for (const exam of exams) {
      if (!exam.isActive || !exam.category) continue;
      const list = map.get(exam.category) ?? [];
      if (!list.includes(exam.shortCode || exam.name)) {
        list.push(exam.shortCode || exam.name);
      }
      map.set(exam.category, list);
    }
    return map;
  }, [exams]);

  const openNewDraft = (presetCategory?: ExamCategory) => {
    setDraft({
      code: '',
      description: '',
      discountType: 'percent',
      discountValue: 20,
      maxDiscountInr: 50,
      minOrderInr: 50,
      usageLimit: 0,
      scopeMode: presetCategory ? 'exams' : 'all',
      allowedCategories: presetCategory ? [presetCategory] : [],
      applicablePlanIds: [],
      expiresAtIso: '',
      isActive: true,
    });
  };

  const openEditDraft = (c: CouponCode) => {
    const isoDate = c.expiresAt
      ? c.expiresAt.toDate().toISOString().slice(0, 10)
      : '';
    const cats = Array.isArray(c.allowedCategories) ? [...c.allowedCategories] : [];
    const planIds = Array.isArray(c.applicablePlanIds) ? [...c.applicablePlanIds] : [];
    const scopeMode: CouponScopeMode =
      planIds.length > 0 ? 'plans' : cats.length > 0 ? 'exams' : 'all';

    setDraft({
      id: c.id,
      code: c.code,
      description: c.description,
      discountType: c.discountType,
      discountValue: c.discountValue,
      maxDiscountInr: c.maxDiscountInr,
      minOrderInr: c.minOrderInr,
      usageLimit: c.usageLimit,
      scopeMode,
      allowedCategories: cats,
      applicablePlanIds: planIds,
      expiresAtIso: isoDate,
      isActive: c.isActive,
    });
  };

  const draftScopePayload = useMemo(() => {
    if (!draft) return { allowedCategories: [] as ExamCategory[], applicablePlanIds: [] as string[] };
    if (draft.scopeMode === 'exams') {
      return { allowedCategories: draft.allowedCategories, applicablePlanIds: [] as string[] };
    }
    if (draft.scopeMode === 'plans') {
      return { allowedCategories: [] as ExamCategory[], applicablePlanIds: draft.applicablePlanIds };
    }
    return { allowedCategories: [] as ExamCategory[], applicablePlanIds: [] as string[] };
  }, [draft]);

  const matchingActivePlansForDraft = useMemo(() => {
    if (!draft) return [];
    return activePlans.filter((p) => isCouponApplicableToPlan(draftScopePayload, p));
  }, [draft, activePlans, draftScopePayload]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;

    if (draft.scopeMode === 'exams' && draft.allowedCategories.length === 0) {
      onNotify('Select at least one exam category, or switch scope to All Exams.', 'error');
      return;
    }
    if (draft.scopeMode === 'plans' && draft.applicablePlanIds.length === 0) {
      onNotify('Select at least one pass plan, or switch scope to All Exams.', 'error');
      return;
    }

    setSaving(true);
    try {
      await upsertCoupon({
        id: draft.id,
        code: draft.code,
        description: draft.description,
        discountType: draft.discountType,
        discountValue: Number(draft.discountValue),
        maxDiscountInr: Number(draft.maxDiscountInr || 0),
        minOrderInr: Number(draft.minOrderInr || 0),
        usageLimit: Number(draft.usageLimit || 0),
        allowedCategories: draftScopePayload.allowedCategories,
        applicablePlanIds: draftScopePayload.applicablePlanIds,
        expiresAtIso: draft.expiresAtIso || null,
        isActive: draft.isActive,
      });
      const scopeName = getCouponScopeLabel(draftScopePayload, plans);
      onNotify(
        draft.id
          ? `Coupon ${draft.code.toUpperCase()} (${scopeName}) updated live.`
          : `Coupon ${draft.code.toUpperCase()} (${scopeName}) created and live in checkout.`
      );
      setDraft(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save coupon.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (c: CouponCode) => {
    setSaving(true);
    try {
      await upsertCoupon({
        id: c.id,
        code: c.code,
        description: c.description,
        discountType: c.discountType,
        discountValue: c.discountValue,
        maxDiscountInr: c.maxDiscountInr,
        minOrderInr: c.minOrderInr,
        usageLimit: c.usageLimit,
        allowedCategories: Array.isArray(c.allowedCategories) ? c.allowedCategories : [],
        applicablePlanIds: Array.isArray(c.applicablePlanIds) ? c.applicablePlanIds : [],
        expiresAtIso: c.expiresAt ? c.expiresAt.toDate().toISOString().slice(0, 10) : null,
        isActive: !c.isActive,
      });
      onNotify(`Coupon ${c.code} ${!c.isActive ? 'activated' : 'paused'}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update coupon.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (c: CouponCode) => {
    setSaving(true);
    try {
      await deleteCoupon(c.id);
      setConfirmDeleteId(null);
      onNotify(`Coupon ${c.code} deleted.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete coupon.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDefaults = async () => {
    setSaving(true);
    try {
      const count = await seedDefaultCoupons();
      onNotify(`Added ${count} starter coupons (WELCOME20 for All Exams & SBI30 for Bank Exam).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not seed starter coupons.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredCoupons = useMemo(() => {
    if (examFilter === 'all') return coupons;
    if (examFilter === 'global') {
      return coupons.filter(
        (c) =>
          (!Array.isArray(c.allowedCategories) || c.allowedCategories.length === 0) &&
          (!Array.isArray(c.applicablePlanIds) || c.applicablePlanIds.length === 0)
      );
    }
    if (examFilter === 'plan_specific') {
      return coupons.filter(
        (c) => Array.isArray(c.applicablePlanIds) && c.applicablePlanIds.length > 0
      );
    }
    return coupons.filter(
      (c) => Array.isArray(c.allowedCategories) && c.allowedCategories.includes(examFilter)
    );
  }, [coupons, examFilter]);

  const totalRedemptions = coupons.reduce((sum, c) => sum + (c.usedCount || 0), 0);
  const examScopedCount = coupons.filter(
    (c) =>
      (Array.isArray(c.allowedCategories) && c.allowedCategories.length > 0) ||
      (Array.isArray(c.applicablePlanIds) && c.applicablePlanIds.length > 0)
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Exam Coupon Codes &amp; Offers
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Create global or exam-specific percentage and flat ₹ discount codes. Exam-scoped coupons
            are enforced automatically in Checkout, Server API, and Firestore Rules.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {coupons.length === 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSeedDefaults()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Add Sample Coupons
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              openNewDraft(
                examFilter !== 'all' && examFilter !== 'global' && examFilter !== 'plan_specific'
                  ? examFilter
                  : undefined
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Coupon Code
          </button>
        </div>
      </div>

      {/* Quick KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Coupons</p>
          <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-1">
            {coupons.length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Offers</p>
          <p className="font-mono text-2xl font-bold text-[#059669] dark:text-emerald-400 mt-1">
            {coupons.filter((c) => c.isActive).length}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Exam-Specific</p>
          <p className="font-mono text-2xl font-bold text-[#B45309] dark:text-amber-400 mt-1">
            {examScopedCount}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Redemptions</p>
          <p className="font-mono text-2xl font-bold text-[#1D4ED8] dark:text-blue-400 mt-1">
            {totalRedemptions}
          </p>
        </div>
      </div>

      {/* Create / Edit Coupon Form */}
      {draft && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="bg-white dark:bg-slate-900 border border-[#1D4ED8]/40 dark:border-blue-500/40 rounded-xl p-5 sm:p-6 space-y-5 shadow-xs"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
              <Tag className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400" />
              {draft.id ? `Edit Coupon (${draft.code})` : 'Create New Exam Coupon Code'}
            </h3>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Coupon Code
              </label>
              <input
                type="text"
                required
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })}
                placeholder="e.g. UPSC25, BANK30, SSC20"
                className="w-full px-3 py-2 text-sm font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Discount Type
              </label>
              <select
                value={draft.discountType}
                onChange={(e) =>
                  setDraft({ ...draft, discountType: e.target.value as CouponDiscountType })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="percent">Percentage (% OFF)</option>
                <option value="flat">Flat Amount (₹ OFF)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {draft.discountType === 'percent' ? 'Discount % (1–100)' : 'Flat Discount (₹)'}
              </label>
              <input
                type="number"
                min={1}
                max={draft.discountType === 'percent' ? 100 : 100000}
                required
                value={draft.discountValue}
                onChange={(e) => setDraft({ ...draft, discountValue: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Max Discount Cap (₹, 0 = no cap)
              </label>
              <input
                type="number"
                min={0}
                value={draft.maxDiscountInr}
                onChange={(e) => setDraft({ ...draft, maxDiscountInr: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Min Order Amount (₹)
              </label>
              <input
                type="number"
                min={0}
                value={draft.minOrderInr}
                onChange={(e) => setDraft({ ...draft, minOrderInr: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Max Total Uses (0 = unlimited)
              </label>
              <input
                type="number"
                min={0}
                value={draft.usageLimit}
                onChange={(e) => setDraft({ ...draft, usageLimit: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          {/* Exam / Pass Applicability Scope Selector */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                <Layers className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
                Applicable Exams &amp; Pass Plans
              </span>
              <span className="text-xs font-semibold text-[#1D4ED8] dark:text-blue-400">
                {getCouponScopeLabel(draftScopePayload, plans)}
              </span>
            </div>

            {/* Scope Mode Switcher */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'all',
                    label: 'All Exams & Passes',
                    hint: 'Works on every pass plan',
                  },
                  {
                    id: 'exams',
                    label: 'Specific Exam(s)',
                    hint: 'Restrict to Bank, UPSC, SSC, etc.',
                  },
                  {
                    id: 'plans',
                    label: 'Specific Pass Plan(s)',
                    hint: 'Pick exact pass plans directly',
                  },
                ] as const
              ).map((mode) => {
                const selected = draft.scopeMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setDraft({ ...draft, scopeMode: mode.id })}
                    className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <p className="text-xs font-bold">{mode.label}</p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        selected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {mode.hint}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Exam Category Selector */}
            {draft.scopeMode === 'exams' && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Select one or more exams this coupon code applies to:
                </p>
                <div className="flex flex-wrap gap-2">
                  {ALL_EXAM_CATEGORIES.map((cat) => {
                    const active = draft.allowedCategories.includes(cat);
                    const sampleExams = examNamesByCategory.get(cat) ?? [];
                    const planCount = activePlans.filter(
                      (p) => Array.isArray(p.allowedCategories) && p.allowedCategories.includes(cat)
                    ).length;

                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? draft.allowedCategories.filter((c) => c !== cat)
                            : [...draft.allowedCategories, cat];
                          setDraft({ ...draft, allowedCategories: next });
                        }}
                        title={
                          sampleExams.length > 0
                            ? `Includes: ${sampleExams.slice(0, 5).join(', ')}`
                            : undefined
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 text-[#FACC15] dark:text-[#0F172A]" />}
                        <span>{EXAM_CATEGORY_LABELS[cat]}</span>
                        <span
                          className={`text-[10px] font-mono ${
                            active ? 'text-slate-300 dark:text-slate-700' : 'text-slate-400'
                          }`}
                        >
                          ({planCount})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Specific Pass Plan Selector */}
            {draft.scopeMode === 'plans' && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Select exact pass plans where this coupon can be redeemed:
                </p>
                {plans.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No pass plans found yet. Create pass plans first in the Pass Plans tab.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {plans.map((plan) => {
                      const selected = draft.applicablePlanIds.includes(plan.id);
                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => {
                            const next = selected
                              ? draft.applicablePlanIds.filter((id) => id !== plan.id)
                              : [...draft.applicablePlanIds, plan.id];
                            setDraft({ ...draft, applicablePlanIds: next });
                          }}
                          className={`text-left px-3 py-2.5 rounded-lg border transition-colors flex items-start justify-between gap-2 cursor-pointer ${
                            selected
                              ? 'bg-blue-50 dark:bg-blue-950/50 border-[#1D4ED8] text-slate-900 dark:text-white'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold truncate">{plan.name}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              ₹{plan.priceInr} · {plan.durationDays}d · {getPassPlanScopeLabel(plan)}
                              {!plan.isActive ? ' (Paused)' : ''}
                            </p>
                          </div>
                          {selected && (
                            <Check className="w-4 h-4 text-[#1D4ED8] dark:text-blue-400 shrink-0 mt-0.5" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Live Eligibility Preview */}
            <div
              className={`rounded-lg px-3 py-2 text-[11px] flex items-start gap-2 ${
                matchingActivePlansForDraft.length > 0
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              }`}
            >
              {matchingActivePlansForDraft.length > 0 ? (
                <>
                  <Ticket className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>
                      Valid on {matchingActivePlansForDraft.length} active{' '}
                      {matchingActivePlansForDraft.length === 1 ? 'pass' : 'passes'}:
                    </strong>{' '}
                    {matchingActivePlansForDraft.map((p) => `${p.name} (₹${p.priceInr})`).join(', ')}
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    No active pass plan currently matches this selection. Create or activate a pass
                    for this exam in <strong>Pass Plans</strong> so learners can redeem this coupon.
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Offer Description
              </label>
              <input
                type="text"
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="e.g. Special discount for UPSC CSE & CAPF Prelims Pass"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Expiry Date (optional)
              </label>
              <input
                type="date"
                value={draft.expiresAtIso}
                onChange={(e) => setDraft({ ...draft, expiresAtIso: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                className="accent-[#1D4ED8]"
              />
              Coupon is Active at Checkout
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {saving ? 'Saving...' : draft.id ? 'Update Coupon' : 'Save Coupon'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Exam Filter Tabs */}
      {coupons.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Coupons' },
              { id: 'global', label: 'All Exams' },
              ...ALL_EXAM_CATEGORIES.map((cat) => ({
                id: cat,
                label: EXAM_CATEGORY_LABELS[cat],
              })),
              { id: 'plan_specific', label: 'Specific Plans' },
            ] as Array<{ id: CouponFilterKey; label: string }>
          ).map((tab) => {
            const tabId = tab.id;
            const active = examFilter === tabId;
            const count =
              tabId === 'all'
                ? coupons.length
                : tabId === 'global'
                ? coupons.filter(
                    (c) =>
                      (!Array.isArray(c.allowedCategories) || c.allowedCategories.length === 0) &&
                      (!Array.isArray(c.applicablePlanIds) || c.applicablePlanIds.length === 0)
                  ).length
                : tabId === 'plan_specific'
                ? coupons.filter(
                    (c) => Array.isArray(c.applicablePlanIds) && c.applicablePlanIds.length > 0
                  ).length
                : coupons.filter(
                    (c) =>
                      Array.isArray(c.allowedCategories) && c.allowedCategories.includes(tabId)
                  ).length;

            if (tabId !== 'all' && tabId !== 'global' && count === 0 && !active) {
              return null;
            }

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setExamFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Coupons List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredCoupons.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Percent className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {coupons.length === 0
                ? 'No coupon codes yet'
                : 'No coupon codes match this exam filter'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click &ldquo;Create Coupon Code&rdquo; above to launch discounts for any exam or pass
              plan.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredCoupons.map((c) => {
              const badge =
                c.discountType === 'percent'
                  ? `${c.discountValue}% OFF${c.maxDiscountInr > 0 ? ` (up to ₹${c.maxDiscountInr})` : ''}`
                  : `₹${c.discountValue} FLAT OFF`;
              const isExpired = Boolean(c.expiresAt && c.expiresAt.toMillis() < Date.now());
              const isScoped =
                (Array.isArray(c.allowedCategories) && c.allowedCategories.length > 0) ||
                (Array.isArray(c.applicablePlanIds) && c.applicablePlanIds.length > 0);
              const scopeLabel = getCouponScopeLabel(c, plans);

              return (
                <div
                  key={c.id}
                  className={`p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    c.isActive && !isExpired
                      ? 'bg-white dark:bg-slate-900'
                      : 'bg-slate-50/70 dark:bg-slate-800/40 opacity-75'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#1D4ED8] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 rounded-md">
                        {c.code}
                      </span>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        {badge}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                          isScoped
                            ? 'text-[#B45309] dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800'
                            : 'text-[#059669] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800'
                        }`}
                      >
                        <Layers className="w-3 h-3" />
                        {scopeLabel}
                      </span>
                      {isExpired && (
                        <span className="text-[11px] font-semibold text-[#DC2626] dark:text-rose-400">
                          Expired
                        </span>
                      )}
                    </div>
                    {c.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">{c.description}</p>
                    )}
                    <p className="text-[11px] font-mono text-slate-400 dark:text-slate-400">
                      Min order ₹{c.minOrderInr} · Used {c.usedCount}
                      {c.usageLimit > 0 ? `/${c.usageLimit}` : ' (unlimited)'}
                      {c.expiresAt ? ` · Expires ${formatDateShort(c.expiresAt)}` : ' · No expiry'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleToggleActive(c)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                        c.isActive
                          ? 'text-[#059669] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800'
                          : 'text-slate-500 dark:text-slate-300 bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {c.isActive ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditDraft(c)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>

                    {confirmDeleteId === c.id ? (
                      <div className="flex items-center gap-1 bg-red-50 dark:bg-rose-950/60 border border-red-200 dark:border-rose-800 rounded-md px-2 py-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() => void handleDelete(c)}
                          className="font-semibold text-[#DC2626] dark:text-rose-400 cursor-pointer"
                        >
                          Delete
                        </button>
                        <span className="text-slate-300 dark:text-slate-600">|</span>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(c.id)}
                        className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-rose-950/50 rounded-lg cursor-pointer"
                        title="Delete coupon"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
