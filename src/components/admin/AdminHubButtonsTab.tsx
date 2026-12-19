import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Brain,
  Calendar,
  Compass,
  Layers,
  Lock,
  RefreshCw,
  Sheet,
  Sparkles,
  Target,
  Trophy,
  Zap,
  Loader2,
} from 'lucide-react';
import { ACTIVE_RECALL_ROOT_ID } from '../../data/seedActiveRecall';
import {
  LOCKED_HUB_ARROW_CLASS,
  LOCKED_HUB_BUTTON_CLASS,
  LOCKED_HUB_ICON_BOX_CLASS,
  LOCKED_HUB_SUBTITLE_CLASS,
  LOCKED_HUB_TITLE_CLASS,
} from '../../lib/buttonDesignSystem';
import { DEFAULT_HUB_BUTTONS } from '../../lib/hubButtonsService';
import { triggerSheetAutoSync } from '../../lib/sheetAccessService';
import { UPSC_BOARD_ID } from '../../lib/upscTreeService';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  HubButtonConfig,
  HubButtonIconKey,
  UpscTreeNode,
} from '../../types/platform';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';

interface AdminHubButtonsTabProps {
  hubButtons: HubButtonConfig[];
  upscNodes?: UpscTreeNode[];
  activeRecallNodes?: ActiveRecallTreeNode[];
  activeRecallGames?: ActiveRecallGame[];
  onOpenTree?: (target: 'upsc_tree' | 'active_recall') => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const ICON_MAP: Record<HubButtonIconKey, typeof Target> = {
  brain: Brain,
  target: Target,
  book: BookOpen,
  sparkles: Sparkles,
  trophy: Trophy,
  layers: Layers,
  calendar: Calendar,
  award: Award,
  compass: Compass,
  zap: Zap,
};

export const AdminHubButtonsTab: React.FC<AdminHubButtonsTabProps> = ({
  hubButtons,
  upscNodes = [],
  activeRecallNodes = [],
  activeRecallGames = [],
  onOpenTree,
  onNotify,
}) => {
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const effectiveButtons = useMemo(() => {
    const src = hubButtons.length > 0 ? hubButtons : DEFAULT_HUB_BUTTONS;
    return [...src].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
    );
  }, [hubButtons]);

  const handleForceSync = async () => {
    setSyncing(true);
    try {
      const res = await triggerSheetAutoSync({ force: true });
      onNotify(
        `Synced ${res.generatedButtonsCount} navigation button(s) strictly from the Master Google Sheet.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Google Sheet sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const getButtonCounts = (btn: HubButtonConfig): string => {
    if (btn.targetType === 'route') return 'Built-in Route';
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

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#FACC15]">
            <Lock className="w-3.5 h-3.5" />
            Google-Sheet-Generated · Locked Design System
          </div>
          <h2 className="font-display text-2xl font-extrabold">
            Page 2 Navigation Buttons (Read-Only)
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            Manual button creation has been replaced by the Master Google Sheet. Add, rename, or remove navigation buttons strictly using the <span className="font-mono text-[#FACC15]">category</span> column inside your Sheet. Every generated button shares one locked, immutable size, elevation, and color design.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleForceSync()}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Force Sync Now
          </button>
          <button
            type="button"
            onClick={() => setSyncModalOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white cursor-pointer whitespace-nowrap"
          >
            <Sheet className="w-3.5 h-3.5 text-emerald-300" />
            Sheet Settings
          </button>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white">
              Live Locked-Style Preview ({effectiveButtons.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All buttons render with fixed height (96px), radius, lighting, and hover tokens across every Sheet sync.
            </p>
          </div>
          {onOpenTree && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenTree('upsc_tree')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <Target className="w-3.5 h-3.5 text-[#CA8A04] dark:text-[#FACC15]" />
                Test Series Tree
              </button>
              <button
                type="button"
                onClick={() => onOpenTree('active_recall')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <Brain className="w-3.5 h-3.5 text-[#CA8A04] dark:text-[#FACC15]" />
                Active Recall Tree
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {effectiveButtons.map((btn) => {
            const IconComp = ICON_MAP[btn.iconKey] || Target;
            const counts = getButtonCounts(btn);
            return (
              <div
                key={btn.id}
                role="presentation"
                className={LOCKED_HUB_BUTTON_CLASS}
                onClick={() => {
                  if (!onOpenTree || btn.targetType === 'route') return;
                  onOpenTree(
                    btn.targetType === 'active_recall' ||
                      (btn.targetType === 'custom_tree' && btn.treeMode === 'active_recall')
                      ? 'active_recall'
                      : 'upsc_tree'
                  );
                }}
              >
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  <div className={LOCKED_HUB_ICON_BOX_CLASS}>
                    <IconComp className="w-6 h-6" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <h4 className={LOCKED_HUB_TITLE_CLASS}>{btn.title}</h4>
                    <p className={LOCKED_HUB_SUBTITLE_CLASS}>
                      {btn.subtitle || counts || 'Generated from Google Sheet'}
                    </p>
                  </div>
                </div>
                <div className={LOCKED_HUB_ARROW_CLASS}>
                  <ArrowRight className="w-4 h-4" />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <GoogleSheetsSyncModal
        isOpen={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
};
