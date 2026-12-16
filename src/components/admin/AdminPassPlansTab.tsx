import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Edit3,
  FolderTree,
  Layers,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { FIXED_BANKING_PRICING_PLANS } from '../../data/scoreVaultCatalog';
import {
  buildSelectableExamOptions,
  CANONICAL_CATEGORIES,
  classifyPlanType,
  describeAccessScope,
  passPlanToPricingPlan,
} from '../../lib/accessControl';
import { adminRevokeUserPass } from '../../lib/platformService';
import {
  adminGrantPricingPlanToUser,
  deletePricingPlan,
  savePricingPlan,
  seedStarterPricingPlans,
} from '../../lib/pricingService';
import { PassTreeLinker } from './PassTreeLinker';
import type {
  Exam,
  PassPlan,
  PricingPlan,
  PricingPlanType,
  UpscTreeNode,
  UserProfile,
} from '../../types/platform';

interface AdminPassPlansTabProps {
  plans: PassPlan[];
  pricingPlans?: PricingPlan[];
  exams?: Exam[];
  upscNodes?: UpscTreeNode[];
  users?: UserProfile[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const PASS_TYPE_OPTIONS: {
  id: PricingPlanType;
  label: string;
  desc: string;
}[] = [
  { id: 'single_exam', label: 'Single Exam', desc: 'Single Exam pass (e.g. SBI Clerk ₹499, IBPS Clerk ₹499)' },
  { id: 'combo', label: 'Multiple Exam', desc: 'Multiple Exam pass (e.g. SBI PO & IBPS PO ₹999)' },
  { id: 'all_access', label: 'Combo', desc: 'All-in-One Combo pass (e.g. Banking All-in-One Combo ₹1,499)' },
  { id: 'full_category', label: 'Category Pack', desc: 'All exams inside 1 category' },
];

const PRICE_PRESETS = [499, 999, 1499];
const DAY_PRESETS = [
  { label: '30d', days: 30 },
  { label: '90d', days: 90 },
  { label: '180d', days: 180 },
  { label: '1 Year', days: 365 },
];

type PassWizardStep = 1 | 2 | 3 | 4;

export function AdminPassPlansTab({
  plans,
  pricingPlans = [],
  exams = [],
  upscNodes = [],
  users = [],
  onNotify,
}: AdminPassPlansTabProps) {
  const effectivePlans = useMemo<PricingPlan[]>(() => {
    const byId = new Map<string, PricingPlan>();
    FIXED_BANKING_PRICING_PLANS.forEach((p) => byId.set(p.id, p));
    if (pricingPlans.length > 0) {
      pricingPlans.forEach((p) => byId.set(p.id, p));
    } else {
      plans.map((p) => passPlanToPricingPlan(p)).forEach((p) => {
        if (!byId.has(p.id)) byId.set(p.id, p);
      });
    }
    return Array.from(byId.values()).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [pricingPlans, plans]);

  const examOptions = useMemo(
    () => buildSelectableExamOptions(exams, upscNodes),
    [exams, upscNodes]
  );

  // List filters
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'paused'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // 4-Step Pass Builder Wizard Modal
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState<PassWizardStep>(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [passType, setPassType] = useState<PricingPlanType>('full_category');
  const [selectedCategories, setSelectedCategories] = useState<string[]>(['UPSC']);
  const [selectedExams, setSelectedExams] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priceINR, setPriceINR] = useState(299);
  const [validityDays, setValidityDays] = useState(180);
  const [badgeText, setBadgeText] = useState('');
  const [sortOrder, setSortOrder] = useState(1);
  const [isActive, setIsActive] = useState(true);
  const [highlightsText, setHighlightsText] = useState(
    'All full-length & sectional mock tests\nDetailed solutions with analytics\nActive Recall games & bookmark vault'
  );
  const [saving, setSaving] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);

  // Quick Grant / Revoke Student Pass Modal
  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentUid, setSelectedStudentUid] = useState<string>('');
  const [grantPlanId, setGrantPlanId] = useState<string>('');
  const [grantDays, setGrantDays] = useState<number>(180);
  const [grantBusy, setGrantBusy] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return effectivePlans.filter((plan) => {
      if (statusFilter === 'live' && !plan.isActive) return false;
      if (statusFilter === 'paused' && plan.isActive) return false;
      if (q && !plan.title.toLowerCase().includes(q) && !plan.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [effectivePlans, statusFilter, searchQuery]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return users
      .filter((u) => {
        if (!q) return true;
        return (
          (u.displayName || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 25);
  }, [users, studentSearch]);

  const selectedStudent = useMemo(
    () => users.find((u) => u.uid === selectedStudentUid) || null,
    [users, selectedStudentUid]
  );

  const openCreateWizard = () => {
    setEditingId(null);
    setPassType('single_exam');
    setSelectedCategories([]);
    setSelectedExams([]);
    setTitle('');
    setDescription('');
    setPriceINR(499);
    setValidityDays(180);
    setBadgeText('');
    setSortOrder(effectivePlans.length + 1);
    setIsActive(true);
    setHighlightsText(
      'All full-length & sectional mock tests\nDetailed solutions with analytics\nActive Recall sheets & Mistake Vault'
    );
    setWizardError(null);
    setStep(1);
    setWizardOpen(true);
  };

  const openEditWizard = (plan: PricingPlan, initialStep: PassWizardStep = 1) => {
    const resolvedType = classifyPlanType(plan);
    setEditingId(plan.id);
    if (initialStep === 2 && resolvedType === 'all_access') {
      setPassType('combo');
      setSelectedCategories([]);
    } else {
      setPassType(resolvedType);
      setSelectedCategories(plan.accessScope.allowedCategories || []);
    }
    setSelectedExams(plan.accessScope.allowedExams || []);
    setTitle(plan.title);
    setDescription(plan.description);
    setPriceINR(plan.priceINR);
    setValidityDays(plan.validityDays);
    setBadgeText(plan.badgeText || '');
    setSortOrder(plan.sortOrder);
    setIsActive(plan.isActive);
    setHighlightsText((plan.highlights || []).join('\n'));
    setWizardError(null);
    setStep(initialStep);
    setWizardOpen(true);
  };

  const openDuplicateWizard = (plan: PricingPlan) => {
    setEditingId(null);
    setPassType(classifyPlanType(plan));
    setSelectedCategories(plan.accessScope.allowedCategories || []);
    setSelectedExams(plan.accessScope.allowedExams || []);
    setTitle(`${plan.title} (Copy)`);
    setDescription(plan.description);
    setPriceINR(plan.priceINR);
    setValidityDays(plan.validityDays);
    setBadgeText(plan.badgeText || '');
    setSortOrder(effectivePlans.length + 1);
    setIsActive(false);
    setHighlightsText((plan.highlights || []).join('\n'));
    setWizardError(null);
    setStep(3);
    setWizardOpen(true);
  };

  const handlePassTypeChange = (next: PricingPlanType) => {
    setPassType(next);
    if (next === 'all_access') {
      setSelectedCategories([]);
      setSelectedExams([]);
    } else if (next === 'single_exam' || next === 'combo') {
      setSelectedCategories([]);
    } else if (next === 'full_category') {
      if (selectedCategories.length === 0 && selectedExams.length === 0) {
        setSelectedCategories(['Banking']);
      } else if (selectedCategories.length > 1) {
        setSelectedCategories([selectedCategories[0]]);
      }
    }
  };

  const toggleCategory = (cat: string) => {
    if (passType === 'full_category') {
      setSelectedCategories((prev) => (prev.includes(cat) ? [] : [cat]));
      return;
    }
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleWizardNext = () => {
    setWizardError(null);
    if (step === 1) {
      setStep(passType === 'all_access' ? 3 : 2);
      return;
    }
    if (step === 2) {
      if (passType === 'single_exam' && selectedExams.length === 0) {
        setWizardError('Pick at least one exam node for a Single Exam pass.');
        return;
      }
      if (passType === 'full_category' && selectedCategories.length === 0 && selectedExams.length === 0) {
        setWizardError('Select tree nodes or a category for this pass.');
        return;
      }
      if (passType === 'combo' && selectedCategories.length === 0 && selectedExams.length === 0) {
        setWizardError('Pick at least one tree node or category for this Combo pass.');
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      if (title.trim().length < 2) {
        setWizardError('Enter a pass title (e.g. UPSC Pro Pass).');
        return;
      }
      setStep(4);
    }
  };

  const handleSavePlan = async () => {
    const trimmedTitle = title.trim();
    setSaving(true);
    setWizardError(null);
    try {
      const slugBase = trimmedTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);
      const id = editingId || `plan_${slugBase || 'pass'}_${Date.now().toString(36)}`;
      const isAllAccess = passType === 'all_access';
      const highlights = highlightsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 8);

      await savePricingPlan({
        id,
        title: trimmedTitle,
        description:
          description.trim().length >= 5
            ? description.trim()
            : `${trimmedTitle} exam access pass`,
        priceINR: Math.max(1, Math.floor(Number(priceINR) || 99)),
        validityDays: Math.max(1, Math.floor(Number(validityDays) || 90)),
        isActive,
        sortOrder: Math.max(0, Math.floor(Number(sortOrder) || 1)),
        passType,
        highlights,
        badgeText: badgeText.trim() || undefined,
        accessScope: {
          isAllAccess,
          allowedCategories: isAllAccess || passType === 'single_exam' ? [] : selectedCategories,
          allowedExams: isAllAccess ? [] : selectedExams,
        },
      });

      onNotify(editingId ? `Updated "${trimmedTitle}".` : `Created "${trimmedTitle}".`, 'success');
      setWizardOpen(false);
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'Unable to save pass plan.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (plan: PricingPlan) => {
    try {
      await savePricingPlan({ ...plan, isActive: !plan.isActive });
      onNotify(
        `${plan.title} is now ${!plan.isActive ? 'live in Store' : 'paused'}.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update pass status.', 'error');
    }
  };

  const handleReorder = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= effectivePlans.length) return;
    const current = effectivePlans[index];
    const swapWith = effectivePlans[targetIdx];
    const orderA = current.sortOrder || index + 1;
    const orderB = swapWith.sortOrder || targetIdx + 1;
    try {
      await Promise.all([
        savePricingPlan({ ...current, sortOrder: orderB === orderA ? targetIdx + 1 : orderB }),
        savePricingPlan({ ...swapWith, sortOrder: orderB === orderA ? index + 1 : orderA }),
      ]);
      onNotify('Updated pass display order.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not reorder pass.', 'error');
    }
  };

  const handleDelete = async (plan: PricingPlan) => {
    setDeletingId(plan.id);
    try {
      await deletePricingPlan(plan.id);
      setConfirmDeleteId(null);
      onNotify(`Deleted "${plan.title}".`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete pass.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleSeedStarters = async () => {
    setSeeding(true);
    try {
      const count = await seedStarterPricingPlans();
      onNotify(`Loaded ${count} starter passes into Store.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not seed starter plans.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleGrantStudentPass = async () => {
    if (!selectedStudent) return;
    const plan = effectivePlans.find((p) => p.id === grantPlanId);
    if (!plan) {
      onNotify('Choose a pass plan to grant.', 'error');
      return;
    }
    setGrantBusy(true);
    try {
      await adminGrantPricingPlanToUser({
        targetUser: selectedStudent,
        plan,
        customDays: grantDays || plan.validityDays,
      });
      onNotify(
        `Granted "${plan.title}" (${grantDays || plan.validityDays}d) to ${
          selectedStudent.displayName || selectedStudent.email
        }.`,
        'success'
      );
      setGrantModalOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not grant student pass.', 'error');
    } finally {
      setGrantBusy(false);
    }
  };

  const handleRevokeStudentPass = async () => {
    if (!selectedStudent) return;
    setGrantBusy(true);
    try {
      await adminRevokeUserPass(selectedStudent);
      onNotify(
        `Revoked active pass for ${selectedStudent.displayName || selectedStudent.email}.`,
        'success'
      );
      setConfirmRevoke(false);
      setGrantModalOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not revoke pass.', 'error');
    } finally {
      setGrantBusy(false);
    }
  };

  const previewScopeSummary = useMemo(() => {
    const isAllAccess = passType === 'all_access';
    return describeAccessScope(
      {
        isAllAccess,
        allowedCategories: isAllAccess || passType === 'single_exam' ? [] : selectedCategories,
        allowedExams: isAllAccess || passType === 'full_category' ? [] : selectedExams,
      },
      examOptions,
      upscNodes
    ).summary;
  }, [passType, selectedCategories, selectedExams, examOptions, upscNodes]);

  const liveCount = effectivePlans.filter((p) => p.isActive).length;

  return (
    <div className="space-y-6">
      {/* Compact Control Header */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
            Pass Controls &amp; Student Access
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Shows in <strong className="text-slate-700 dark:text-slate-200">Store / Pricing</strong>{' '}
            &amp; <strong className="text-slate-700 dark:text-slate-200">Exam Locks</strong> ·{' '}
            <span className="font-mono tabular-nums">
              {liveCount} live / {effectivePlans.length} total
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {users.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setStudentSearch('');
                setSelectedStudentUid('');
                const firstPlan = effectivePlans[0];
                setGrantPlanId(firstPlan?.id || '');
                setGrantDays(firstPlan?.validityDays || 180);
                setConfirmRevoke(false);
                setGrantModalOpen(true);
              }}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] dark:hover:border-[#FACC15] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Grant / Revoke Student Pass</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSeedStarters}
            disabled={seeding}
            className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {seeding ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
            )}
            <span>Seed Starters</span>
          </button>

          <button
            type="button"
            onClick={openCreateWizard}
            className="h-9 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Pass</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 self-start">
          {(
            [
              { id: 'all', label: `All (${effectivePlans.length})` },
              { id: 'live', label: `Live (${liveCount})` },
              { id: 'paused', label: `Paused (${effectivePlans.length - liveCount})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                statusFilter === item.id
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter passes..."
            className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Configured Passes Grid */}
      {filteredPlans.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-2">
          <Layers className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            No passes match this view
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click <strong>Create Pass</strong> to launch the step-by-step pass builder or load
            starter passes.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredPlans.map((plan) => {
            const fullIdx = effectivePlans.findIndex((p) => p.id === plan.id);
            const scopeLabel = describeAccessScope(plan.accessScope, examOptions, upscNodes).summary;
            const type = classifyPlanType(plan);
            const typeLabel =
              PASS_TYPE_OPTIONS.find((o) => o.id === type)?.label || 'Custom Pass';
            const confirmingDelete = confirmDeleteId === plan.id;

            return (
              <div
                key={plan.id}
                className={`rounded-2xl border p-5 space-y-3 transition-colors ${
                  plan.isActive
                    ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    : 'border-slate-200/70 dark:border-slate-800/60 bg-slate-50/70 dark:bg-slate-950/50 opacity-80'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      {type === 'all_access' ? (
                        <Crown className="w-4 h-4 text-amber-600 dark:text-[#FACC15] shrink-0" />
                      ) : (
                        <Tag className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                      <h4 className="font-display text-sm font-bold text-slate-950 dark:text-white truncate">
                        {plan.title}
                      </h4>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {typeLabel}
                      {plan.badgeText ? ` · ${plan.badgeText}` : ''} · #{plan.sortOrder}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="font-mono text-lg font-extrabold text-slate-950 dark:text-white tabular-nums">
                      ₹{plan.priceINR}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {plan.validityDays}d
                    </p>
                  </div>
                </div>

                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  Unlocks: {scopeLabel}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                  {plan.description}
                </p>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(plan)}
                    className={`text-xs font-bold cursor-pointer ${
                      plan.isActive
                        ? 'text-emerald-700 dark:text-emerald-400 hover:underline'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {plan.isActive ? 'Live · Pause' : 'Paused · Go Live'}
                  </button>

                  {confirmingDelete ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === plan.id}
                        onClick={() => void handleDelete(plan)}
                        className="h-7 px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        {deletingId === plan.id && <Loader2 className="w-3 h-3 animate-spin" />}
                        Confirm Delete
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={fullIdx <= 0}
                        onClick={() => void handleReorder(fullIdx, -1)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 cursor-pointer"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={fullIdx < 0 || fullIdx >= effectivePlans.length - 1}
                        onClick={() => void handleReorder(fullIdx, 1)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 cursor-pointer"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openDuplicateWizard(plan)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        title="Duplicate pass"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditWizard(plan, 2)}
                        className="h-8 px-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-500/10 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 inline-flex items-center gap-1 cursor-pointer"
                        title="Map exam tree nodes unlocked by this pass"
                      >
                        <FolderTree className="w-3.5 h-3.5" />
                        <span>Map Tree</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditWizard(plan, 1)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(plan.id)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-red-300 text-slate-500 hover:text-red-600 cursor-pointer"
                        title="Delete pass"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================================================================== */}
      {/* 4-STEP PASS BUILDER TREE WIZARD MODAL                                 */}
      {/* ==================================================================== */}
      {wizardOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono font-bold text-amber-700 dark:text-[#FACC15]">
                  Step {step} of 4 ·{' '}
                  {step === 1
                    ? 'Pass Type'
                    : step === 2
                    ? 'Unlocked Exams'
                    : step === 3
                    ? 'Price & Details'
                    : 'Live Store Preview & Confirm'}
                </p>
                <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                  {editingId ? `Edit Pass: ${title}` : 'Create New Pass'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="h-1 bg-slate-100 dark:bg-slate-800">
              <div
                className={`h-full bg-[#FACC15] transition-all duration-200 ${
                  step === 1
                    ? 'w-1/4'
                    : step === 2
                    ? 'w-2/4'
                    : step === 3
                    ? 'w-3/4'
                    : 'w-full'
                }`}
              />
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {wizardError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 font-medium">
                  {wizardError}
                </div>
              )}

              {/* STEP 1: CHOOSE PASS TYPE */}
              {step === 1 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PASS_TYPE_OPTIONS.map((opt) => {
                    const active = passType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handlePassTypeChange(opt.id)}
                        className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                          active
                            ? 'border-[#0F172A] dark:border-[#FACC15] bg-amber-50/70 dark:bg-amber-500/10'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-extrabold text-slate-950 dark:text-white">
                            {opt.label}
                          </p>
                          {active && <Check className="w-4 h-4 text-amber-700 dark:text-[#FACC15]" />}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {opt.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* STEP 2: TREE-BASED EXAM NODE LINKER */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                    Checking a parent node (e.g. <strong>SBI</strong>) automatically unlocks every
                    child beneath it. Checking a single child (e.g. <strong>SBI Clerk</strong>)
                    unlocks only that branch and keeps siblings locked.
                  </div>

                  <PassTreeLinker
                    upscNodes={upscNodes}
                    selectedNodeIds={selectedExams}
                    onChange={(nextIds) => {
                      setSelectedExams(nextIds);
                      if ((passType === 'combo' || passType === 'full_category') && selectedCategories.length > 0) {
                        setSelectedCategories([]);
                      }
                    }}
                  />

                  {passType === 'full_category' && (
                    <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                        Optional Legacy Category Shortcut (leave unselected to strictly scope by tree nodes above)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {CANONICAL_CATEGORIES.map((cat) => {
                          const selected = selectedCategories.includes(cat.tag);
                          return (
                            <button
                              key={cat.tag}
                              type="button"
                              onClick={() => toggleCategory(cat.tag)}
                              className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer ${
                                selected
                                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] border-transparent'
                                  : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                              }`}
                            >
                              {selected && <Check className="w-3 h-3" />}
                              {cat.tag}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {passType === 'combo' && selectedCategories.length > 0 && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 px-3 py-2 text-[11px]">
                      <span className="text-amber-900 dark:text-amber-200 font-semibold">
                        Legacy category scope active: {selectedCategories.join(', ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedCategories([])}
                        className="font-bold text-amber-800 dark:text-[#FACC15] hover:underline cursor-pointer"
                      >
                        Use strict tree only
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3: PRICE, VALIDITY & TITLE */}
              {step === 3 && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Pass Title *
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. UPSC Complete Pass or All-Access Pro"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Price (₹ INR) *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100000}
                        value={priceINR}
                        onChange={(e) => setPriceINR(Number(e.target.value))}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono font-bold text-slate-900 dark:text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {PRICE_PRESETS.map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPriceINR(p)}
                            className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-500/20 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            ₹{p}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Validity (Days) *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={validityDays}
                        onChange={(e) => setValidityDays(Number(e.target.value))}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono font-bold text-slate-900 dark:text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {DAY_PRESETS.map((d) => (
                          <button
                            key={d.days}
                            type="button"
                            onClick={() => setValidityDays(d.days)}
                            className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-500/20 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Short Tag (optional)
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={badgeText}
                        onChange={(e) => setBadgeText(e.target.value)}
                        placeholder="e.g. Best Value"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Short Summary
                      </label>
                      <input
                        type="text"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Shown under the pass title"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Benefits (one per line)
                    </label>
                    <textarea
                      rows={3}
                      value={highlightsText}
                      onChange={(e) => setHighlightsText(e.target.value)}
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="h-4 w-4 accent-[#0F172A] rounded"
                    />
                    <span>Show immediately in Student Store</span>
                  </label>
                </div>
              )}

              {/* STEP 4: LIVE STORE CARD PREVIEW & CONFIRM */}
              {step === 4 && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Exact preview of how students will see this pass in the Store:
                  </p>
                  <div className="rounded-2xl border-2 border-[#0F172A] dark:border-[#FACC15] bg-white dark:bg-slate-950 p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        {badgeText.trim() && (
                          <p className="text-[11px] font-bold text-amber-700 dark:text-[#FACC15]">
                            {badgeText.trim()}
                          </p>
                        )}
                        <h4 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
                          {title}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {description.trim() || `${title} exam access pass`}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono text-2xl font-extrabold text-slate-950 dark:text-white tabular-nums">
                          ₹{priceINR}
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          {validityDays} days
                        </p>
                      </div>
                    </div>

                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 pt-1">
                      Unlocks: {previewScopeSummary}
                    </p>

                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 pt-1">
                      {highlightsText
                        .split('\n')
                        .map((l) => l.trim())
                        .filter(Boolean)
                        .slice(0, 5)
                        .map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </li>
                        ))}
                    </ul>

                    <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                      Status on publish: <strong>{isActive ? 'Live in Store' : 'Paused (Hidden)'}</strong>
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-950/40">
              {step > 1 ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    setWizardError(null);
                    setStep((s) => {
                      if (s === 3 && passType === 'all_access') return 1;
                      return (s - 1) as PassWizardStep;
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setWizardOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              )}

              {step < 4 ? (
                <button
                  type="button"
                  onClick={handleWizardNext}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
                >
                  Next
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSavePlan()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {editingId ? 'Confirm & Save' : 'Confirm & Publish'}
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* QUICK 2-STEP GRANT / REVOKE STUDENT PASS MODAL                        */}
      {/* ==================================================================== */}
      {grantModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  Direct Pass Control
                </p>
                <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                  Grant or Revoke Student Pass
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGrantModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {/* Step 1: Pick Student */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  1. Find Student
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search by name or email..."
                    className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredStudents.map((u) => {
                    const selected = selectedStudentUid === u.uid;
                    const hasActive = Boolean(
                      u.validUntil && u.validUntil.toMillis() > Date.now()
                    );
                    return (
                      <button
                        key={u.uid}
                        type="button"
                        onClick={() => {
                          setSelectedStudentUid(u.uid);
                          setConfirmRevoke(false);
                        }}
                        className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs cursor-pointer ${
                          selected
                            ? 'bg-amber-50 dark:bg-amber-500/15 font-bold text-slate-950 dark:text-white'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="truncate">
                          {u.displayName || u.email}
                          <span className="block text-[10px] font-mono text-slate-400 truncate">
                            {u.email}
                          </span>
                        </span>
                        <span
                          className={`text-[10px] font-mono shrink-0 ${
                            hasActive ? 'text-emerald-600 font-bold' : 'text-slate-400'
                          }`}
                        >
                          {hasActive ? u.activePassName || 'Active' : 'Free'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Grant or Revoke */}
              {selectedStudent && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    2. Choose Pass Plan for {selectedStudent.displayName || selectedStudent.email}
                  </label>
                  <select
                    value={grantPlanId}
                    onChange={(e) => {
                      setGrantPlanId(e.target.value);
                      const found = effectivePlans.find((p) => p.id === e.target.value);
                      if (found) setGrantDays(found.validityDays);
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {effectivePlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} (₹{p.priceINR} · {p.validityDays}d)
                      </option>
                    ))}
                  </select>

                  <div className="space-y-1">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      Duration (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={grantDays}
                      onChange={(e) => setGrantDays(Number(e.target.value) || 30)}
                      className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-bold text-slate-900 dark:text-white"
                    />
                  </div>

                  {selectedStudent.validUntil &&
                    selectedStudent.validUntil.toMillis() > Date.now() && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                        {confirmRevoke ? (
                          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs">
                            <span className="font-semibold text-red-700 dark:text-red-300">
                              Revoke current pass now?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmRevoke(false)}
                                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={grantBusy}
                                onClick={() => void handleRevokeStudentPass()}
                                className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                              >
                                Confirm Revoke
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRevoke(true)}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600 hover:underline cursor-pointer"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            Revoke student&apos;s current active pass
                          </button>
                        )}
                      </div>
                    )}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/50 dark:bg-slate-950/40">
              <button
                type="button"
                onClick={() => setGrantModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!selectedStudent || !grantPlanId || grantBusy}
                onClick={() => void handleGrantStudentPass()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {grantBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5" />
                )}
                Grant Pass Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
