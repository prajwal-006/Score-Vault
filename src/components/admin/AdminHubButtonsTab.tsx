import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Award,
  BookOpen,
  Brain,
  Calendar,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  ACTIVE_RECALL_ROOT_ID,
} from '../../data/seedActiveRecall';
import {
  DEFAULT_HUB_BUTTONS,
  deleteCustomHubButtonWithBoard,
  reorderHubButtons,
  saveHubButton,
  seedDefaultHubButtons,
} from '../../lib/hubButtonsService';
import { UPSC_BOARD_ID } from '../../lib/upscTreeService';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  HubButtonConfig,
  HubButtonIconKey,
  HubButtonTargetType,
  UpscTreeNode,
} from '../../types/platform';

interface AdminHubButtonsTabProps {
  hubButtons: HubButtonConfig[];
  upscNodes?: UpscTreeNode[];
  activeRecallNodes?: ActiveRecallTreeNode[];
  activeRecallGames?: ActiveRecallGame[];
  onOpenTree?: (target: 'upsc_tree' | 'active_recall') => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const ICON_OPTIONS: Array<{ key: HubButtonIconKey; label: string; icon: typeof Brain }> = [
  { key: 'brain', label: 'Brain', icon: Brain },
  { key: 'target', label: 'Target', icon: Target },
  { key: 'book', label: 'Book', icon: BookOpen },
  { key: 'sparkles', label: 'Sparkles', icon: Sparkles },
  { key: 'trophy', label: 'Trophy', icon: Trophy },
  { key: 'layers', label: 'Layers', icon: Layers },
  { key: 'calendar', label: 'Calendar', icon: Calendar },
  { key: 'award', label: 'Award', icon: Award },
  { key: 'compass', label: 'Compass', icon: Compass },
];

const ROUTE_OPTIONS: Array<{
  value: NonNullable<HubButtonConfig['targetRoute']>;
  label: string;
}> = [
  { value: 'passes', label: 'Pro Passes & Plans' },
  { value: 'progress', label: 'Progress & Analytics' },
  { value: 'revision', label: 'Revision Vault' },
  { value: 'refer', label: 'Refer & Earn' },
  { value: 'faq', label: 'FAQ & Help' },
];

export const AdminHubButtonsTab: React.FC<AdminHubButtonsTabProps> = ({
  hubButtons,
  upscNodes = [],
  activeRecallNodes = [],
  activeRecallGames = [],
  onOpenTree,
  onNotify,
}) => {
  const effectiveButtons = useMemo(() => {
    const src = hubButtons.length > 0 ? hubButtons : DEFAULT_HUB_BUTTONS;
    return [...src].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
    );
  }, [hubButtons]);

  const isUsingFallback = hubButtons.length === 0;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [badgeText, setBadgeText] = useState('');
  const [icon, setIcon] = useState<HubButtonIconKey>('sparkles');
  const [targetType, setTargetType] = useState<HubButtonTargetType>('custom_tree');
  const [treeMode, setTreeMode] = useState<'test_series' | 'active_recall'>('test_series');
  const [targetRoute, setTargetRoute] =
    useState<NonNullable<HubButtonConfig['targetRoute']>>('passes');
  const [isVisible, setIsVisible] = useState(true);
  const [sortOrder, setSortOrder] = useState(1);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const openNewForm = () => {
    setEditingId(null);
    setTitle('');
    setSubtitle('');
    setBadgeText('');
    setIcon('book');
    setTargetType('custom_tree');
    setTreeMode('test_series');
    setTargetRoute('passes');
    setIsVisible(true);
    setSortOrder(effectiveButtons.length + 1);
    setFormOpen(true);
  };

  const openEditForm = (btn: HubButtonConfig) => {
    setEditingId(btn.id);
    setTitle(btn.title);
    setSubtitle(btn.subtitle || '');
    setBadgeText(btn.badgeText || '');
    setIcon(btn.iconKey || 'target');
    setTargetType(btn.targetType);
    setTreeMode(btn.treeMode || 'test_series');
    setTargetRoute(btn.targetRoute || 'passes');
    setIsVisible(btn.isPublished !== false);
    setSortOrder(btn.sortOrder || 1);
    setFormOpen(true);
  };

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      await seedDefaultHubButtons();
      onNotify('Saved default Page 2 buttons (Active Recall & Test Series) to database.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to initialize buttons.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleSave = async () => {
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      onNotify('Button title must be at least 2 characters.', 'error');
      return;
    }
    setSaving(true);
    try {
      // If Firestore currently has no hub buttons yet, persist the defaults alongside the new/edited button so Active Recall & Test Series aren't lost
      if (isUsingFallback) {
        await seedDefaultHubButtons();
      }
      const existing = editingId ? effectiveButtons.find((b) => b.id === editingId) : undefined;
      const slug = cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);
      const nextId = editingId || `hub_btn_${slug || 'item'}_${Date.now().toString(36)}`;
      await saveHubButton({
        id: nextId,
        title: cleanTitle,
        subtitle: subtitle.trim(),
        badgeText: badgeText.trim(),
        iconKey: icon,
        targetType,
        treeMode: targetType === 'custom_tree' ? treeMode : undefined,
        rootNodeId:
          targetType === 'custom_tree'
            ? existing?.rootNodeId || `custom_root_${nextId}`
            : undefined,
        targetRoute: targetType === 'route' ? targetRoute : undefined,
        isPublished: isVisible,
        sortOrder,
      });
      setFormOpen(false);
      onNotify(
        editingId
          ? `Updated Page 2 button "${cleanTitle}".`
          : `Added "${cleanTitle}" to Page 2!`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save Page 2 button.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVisible = async (btn: HubButtonConfig) => {
    setBusyId(btn.id);
    try {
      if (isUsingFallback) await seedDefaultHubButtons();
      await saveHubButton({
        ...btn,
        isPublished: !btn.isPublished,
      });
      onNotify(
        !btn.isPublished
          ? `"${btn.title}" is now visible on Page 2.`
          : `"${btn.title}" hidden from Page 2.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update visibility.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= effectiveButtons.length) return;
    setBusyId(effectiveButtons[index].id);
    try {
      if (isUsingFallback) await seedDefaultHubButtons();
      const reordered = [...effectiveButtons];
      const [moved] = reordered.splice(index, 1);
      reordered.splice(targetIdx, 0, moved);
      await reorderHubButtons(reordered.map((b) => b.id));
      onNotify(`Moved "${moved.title}" to position ${targetIdx + 1}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not reorder buttons.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (btn: HubButtonConfig) => {
    if (effectiveButtons.length <= 1) {
      onNotify('Keep at least one button on Page 2.', 'error');
      return;
    }
    setBusyId(btn.id);
    try {
      if (isUsingFallback) await seedDefaultHubButtons();
      await deleteCustomHubButtonWithBoard(btn);
      onNotify(`Removed "${btn.title}" from Page 2.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete button.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const getButtonCounts = (btn: HubButtonConfig): string => {
    if (btn.targetType === 'route') return '';
    const isRecall =
      btn.targetType === 'active_recall' ||
      (btn.targetType === 'custom_tree' && btn.treeMode === 'active_recall');
    const rootId =
      btn.targetType === 'custom_tree' && btn.rootNodeId
        ? btn.rootNodeId
        : isRecall
        ? ACTIVE_RECALL_ROOT_ID
        : UPSC_BOARD_ID;

    if (isRecall) {
      const exams = activeRecallNodes.filter((n) => n.parentId === rootId).length;
      const sets =
        btn.targetType === 'active_recall'
          ? activeRecallGames.length
          : activeRecallGames.filter((g) =>
              activeRecallNodes.some((n) => n.id === g.nodeId && n.parentId === rootId)
            ).length;
      return `${exams} ${exams === 1 ? 'Exam' : 'Exams'} · ${sets} ${sets === 1 ? 'Set' : 'Sets'}`;
    }

    const byId = new Map(upscNodes.map((n) => [n.id, n]));
    const exams = upscNodes.filter(
      (n) =>
        (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
        (rootId === UPSC_BOARD_ID
          ? n.parentId === UPSC_BOARD_ID ||
            !n.parentId ||
            (!n.parentId.startsWith('custom_root_') && !byId.has(n.parentId))
          : n.parentId === rootId)
    ).length;
    const tests = upscNodes.filter((n) => {
      if (n.nodeType !== 'test') return false;
      let cur = byId.get(n.parentId);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        if (rootId === UPSC_BOARD_ID) {
          if (cur.parentId?.startsWith('custom_root_')) return false;
        } else if (cur.parentId === rootId) {
          return true;
        }
        cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      }
      return rootId === UPSC_BOARD_ID;
    }).length;
    return `${exams} ${exams === 1 ? 'Exam' : 'Exams'} · ${tests} ${tests === 1 ? 'Test' : 'Tests'}`;
  };

  const describeDestination = (btn: HubButtonConfig): string => {
    if (btn.targetType === 'active_recall') return 'Active Recall (Exams → Sub-Exams → Game Notes)';
    if (btn.targetType === 'test_series') return 'Test Series (Exams → Sub-Exams → Tests)';
    if (btn.targetType === 'custom_tree') {
      return btn.treeMode === 'active_recall'
        ? 'Custom Active Recall Hierarchy (Edit in Active Recall Studio)'
        : 'Custom Exam Hierarchy (Edit in Exam Tree & Order)';
    }
    const routeLabel = ROUTE_OPTIONS.find((r) => r.value === btn.targetRoute)?.label || 'Platform Page';
    return `Opens ${routeLabel}`;
  };

  return (
    <div className="space-y-6">
      {/* Header Control Bar */}
      <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
        <div className="space-y-1">
          <p className="text-xs font-bold text-[#FACC15]">
            Page 2 Mode Selector
          </p>
          <h2 className="font-display text-2xl font-extrabold">
            Manage Page 2 Hub Buttons
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            Control Active Recall, Test Series, and add unlimited custom buttons. Clicking any button on Page 2 takes students straight to its dedicated next page.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isUsingFallback && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedDefaults()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-[#FACC15]" />}
              Save Default Buttons
            </button>
          )}
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add New Button
          </button>
        </div>
      </section>

      {/* Simple Visual Tree Flow Map */}
      {onOpenTree && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <span className="text-slate-900 dark:text-white font-bold">Page 1:</span> Explore Exams
            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-amber-700 dark:text-[#FACC15] font-bold">Page 2:</span> Buttons (Below)
            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-900 dark:text-white font-bold">Page 3+:</span> Exam → Sub-Exam → Horizontal Sections → Tests
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenTree('upsc_tree')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-[#0F172A] dark:hover:border-[#FACC15] cursor-pointer"
            >
              <Target className="w-3.5 h-3.5 text-[#CA8A04] dark:text-[#FACC15]" />
              Test Series Tree
            </button>
            <button
              type="button"
              onClick={() => onOpenTree('active_recall')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-[#0F172A] dark:hover:border-[#FACC15] cursor-pointer"
            >
              <Brain className="w-3.5 h-3.5 text-[#CA8A04] dark:text-[#FACC15]" />
              Active Recall Tree
            </button>
          </div>
        </section>
      )}

      {/* Add / Edit Button Form */}
      {formOpen && (
        <section className="rounded-3xl border-2 border-[#EAB308] bg-white dark:bg-slate-900 p-6 space-y-5 shadow-md">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-amber-700 dark:text-[#FACC15]">
                {editingId ? 'Edit Page 2 Button' : 'Create New Page 2 Button'}
              </p>
              <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
                {title.trim() || 'Untitled Button'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Button Title *
              </span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Current Affairs, PYQ Vault"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-bold text-[#0F172A] dark:text-white"
              />
            </label>
            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Short Catchy Line
              </span>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="e.g., Daily capsules & game drills"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white"
              />
            </label>
            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Short Tag (Optional)
              </span>
              <input
                type="text"
                value={badgeText}
                onChange={(e) => setBadgeText(e.target.value)}
                placeholder="e.g., Games, Mocks, New"
                maxLength={24}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Next Page Destination
              </span>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as HubButtonTargetType)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
              >
                <option value="active_recall">Main Active Recall (Multi-Level Sheets &amp; Games)</option>
                <option value="test_series">Main Test Series (Multi-Level Exam Tree)</option>
                <option value="custom_tree">Brand-New Dedicated Multi-Level Tree</option>
                <option value="route">Built-in Platform Page (Passes / Progress / Vault)</option>
              </select>
            </label>

            {targetType === 'custom_tree' && (
              <label className="space-y-1.5">
                <span className="block text-[11px] font-bold text-slate-500 uppercase">
                  Custom Tree Content Type
                </span>
                <select
                  value={treeMode}
                  onChange={(e) =>
                    setTreeMode(e.target.value as 'test_series' | 'active_recall')
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                >
                  <option value="test_series">Exams → Sub-Exams → Tests (Test Series)</option>
                  <option value="active_recall">Exams → Sub-Exams → Sections → Recall Games</option>
                </select>
              </label>
            )}

            {targetType === 'route' && (
              <label className="space-y-1.5">
                <span className="block text-[11px] font-bold text-slate-500 uppercase">
                  Target Page
                </span>
                <select
                  value={targetRoute}
                  onChange={(e) =>
                    setTargetRoute(e.target.value as NonNullable<HubButtonConfig['targetRoute']>)
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
                >
                  {ROUTE_OPTIONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="space-y-1.5">
              <span className="block text-[11px] font-bold text-slate-500 uppercase">
                Visibility
              </span>
              <select
                value={isVisible ? 'visible' : 'hidden'}
                onChange={(e) => setIsVisible(e.target.value === 'visible')}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-white"
              >
                <option value="visible">Visible on Page 2</option>
                <option value="hidden">Hidden (Admin Draft)</option>
              </select>
            </label>
          </div>

          <div className="space-y-2">
            <span className="block text-[11px] font-bold text-slate-500 uppercase">Icon</span>
            <div className="flex flex-wrap gap-2">
              {ICON_OPTIONS.map((opt) => {
                const IconComp = opt.icon;
                const active = icon === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setIcon(opt.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#0F172A]'
                    }`}
                  >
                    <IconComp className="w-3.5 h-3.5" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              {editingId ? 'Save Changes' : 'Create Button'}
            </button>
          </div>
        </section>
      )}

      {/* Existing Page 2 Buttons List */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
              Active Page 2 Buttons ({effectiveButtons.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Use arrows to change button order on Page 2. Toggle visibility or edit labels anytime.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {effectiveButtons.map((btn, idx) => {
            const IconComp = ICON_OPTIONS.find((o) => o.key === btn.iconKey)?.icon || Target;
            const busy = busyId === btn.id;
            return (
              <div
                key={btn.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
                    <IconComp className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono text-slate-400 font-bold">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <h4 className="font-display text-base font-extrabold text-[#0F172A] dark:text-white">
                        {btn.title}
                      </h4>
                      {btn.badgeText && (
                        <span className="text-[11px] font-semibold text-amber-700 dark:text-[#FACC15]">
                          · {btn.badgeText}
                        </span>
                      )}
                      {!btn.isPublished && (
                        <span className="text-[11px] font-semibold text-slate-400">· Hidden</span>
                      )}
                    </div>
                    {btn.subtitle && (
                      <p className="text-xs text-slate-600 dark:text-slate-300">{btn.subtitle}</p>
                    )}
                    <p className="text-[11px] font-mono text-slate-400 inline-flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1">
                        <ArrowRight className="w-3 h-3" />
                        {describeDestination(btn)}
                      </span>
                      {getButtonCounts(btn) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 dark:text-[#FACC15] font-semibold tabular-nums">
                            {getButtonCounts(btn)}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {onOpenTree && btn.targetType !== 'route' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onOpenTree(
                          btn.targetType === 'active_recall' ||
                            (btn.targetType === 'custom_tree' && btn.treeMode === 'active_recall')
                            ? 'active_recall'
                            : 'upsc_tree'
                        )
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FEF9C3] dark:bg-amber-500/15 hover:bg-[#FACC15] text-[#0F172A] dark:text-[#FACC15] dark:hover:text-[#0F172A] text-xs font-bold cursor-pointer transition-colors"
                    >
                      <span>Manage Tree</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || idx === 0}
                    onClick={() => void handleMove(idx, -1)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#0F172A] disabled:opacity-35 cursor-pointer"
                    aria-label={`Move ${btn.title} up`}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || idx === effectiveButtons.length - 1}
                    onClick={() => void handleMove(idx, 1)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#0F172A] disabled:opacity-35 cursor-pointer"
                    aria-label={`Move ${btn.title} down`}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleVisible(btn)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      btn.isPublished
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {btn.isPublished ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                    {btn.isPublished ? 'Visible' : 'Hidden'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEditForm(btn)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#0F172A] cursor-pointer"
                    aria-label={`Edit ${btn.title}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={busy || effectiveButtons.length <= 1}
                    onClick={() => void handleDelete(btn)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-35 cursor-pointer"
                    aria-label={`Delete ${btn.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
