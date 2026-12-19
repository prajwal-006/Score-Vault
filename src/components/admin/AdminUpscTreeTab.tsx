import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  Sheet,
  Unlock,
} from 'lucide-react';
import { DEFAULT_HUB_BUTTONS } from '../../lib/hubButtonsService';
import {
  fetchMasterSheetConfig,
  triggerSheetAutoSync,
  type MasterSheetConfig,
} from '../../lib/sheetAccessService';
import { resolveTestDisplayState } from '../../lib/testDisplayState';
import { UPSC_BOARD_ID } from '../../lib/upscTreeService';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  HubButtonConfig,
  UpscTreeNode,
} from '../../types/platform';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';
import { VisualDataTree, type VisualTreeNode } from './VisualDataTree';

interface AdminUpscTreeTabProps {
  nodes: UpscTreeNode[];
  recallNodes?: ActiveRecallTreeNode[];
  recallGames?: ActiveRecallGame[];
  hubButtons?: HubButtonConfig[];
  seeding: boolean;
  onSeedUpscTree: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function AdminUpscTreeTab({
  nodes,
  recallNodes = [],
  recallGames = [],
  hubButtons = [],
  onNotify,
}: AdminUpscTreeTabProps) {
  const [config, setConfig] = useState<MasterSheetConfig | null>(null);
  const [sheetsSyncOpen, setSheetsSyncOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastStatus, setLastStatus] = useState<string>('');

  const refreshConfig = useCallback(async () => {
    try {
      const cfg = await fetchMasterSheetConfig();
      setConfig(cfg);
    } catch {
      // ignore initial auth race
    }
  }, []);

  useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  const handleForceSync = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await triggerSheetAutoSync({ force: true });
      setLastStatus(
        res.changed
          ? `Synced ${res.savedTests} test(s) & ${res.generatedButtonsCount} button(s)`
          : 'Already up to date'
      );
      onNotify(
        `Force sync complete: ${res.savedTests} test(s), ${res.savedRecallSheets} recall sheet(s), ${res.removedTests} stale removed.`,
        'success'
      );
      await refreshConfig();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Google Sheet sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  }, [onNotify, refreshConfig]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, UpscTreeNode[]>();
    for (const n of nodes) {
      if (n.nodeType === 'board') continue;
      const key = n.parentId || UPSC_BOARD_ID;
      const arr = map.get(key) || [];
      arr.push(n);
      map.set(key, arr);
    }
    map.forEach((arr) =>
      arr.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
    );
    return map;
  }, [nodes]);

  const totalTests = useMemo(() => nodes.filter((n) => n.nodeType === 'test').length, [nodes]);
  const totalSections = useMemo(() => nodes.filter((n) => n.nodeType === 'category').length, [nodes]);
  const totalExams = useMemo(
    () => nodes.filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam').length,
    [nodes]
  );

  const testSeriesButtons = useMemo(() => {
    const src = hubButtons.length > 0 ? hubButtons : DEFAULT_HUB_BUTTONS;
    return src
      .filter(
        (b) =>
          b.targetType === 'test_series' ||
          (b.targetType === 'custom_tree' && b.treeMode !== 'active_recall')
      )
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));
  }, [hubButtons]);

  const treeRoots = useMemo<VisualTreeNode<UpscTreeNode>[]>(() => {
    const buildNode = (n: UpscTreeNode, visited: Set<string>): VisualTreeNode<UpscTreeNode> => {
      if (visited.has(n.id)) {
        return { id: n.id, parentId: n.parentId || null, kindLabel: n.nodeType, title: n.title, children: [], raw: n };
      }
      const nextVisited = new Set(visited);
      nextVisited.add(n.id);
      const kids = (childrenByParent.get(n.id) || []).map((c) => buildNode(c, nextVisited));
      if (n.nodeType === 'test') {
        const display = resolveTestDisplayState(n);
        return {
          id: n.id,
          parentId: n.parentId || null,
          kindLabel: n.isFree ? 'FREE TEST' : 'PRO TEST',
          title: n.title,
          subtitle: `${n.questions?.length ?? 0} Qs · ${n.durationMinutes ?? 60}m`,
          meta: [
            display.state === 'hidden'
              ? 'Hidden'
              : display.state === 'coming_soon'
              ? `Unlocks ${display.unlockDateFormatted}`
              : 'Live',
            ...(n.difficulty ? [n.difficulty] : []),
            ...(n.badgeText ? [n.badgeText] : []),
          ],
          accent: n.isFree ? 'emerald' : 'amber',
          paused: display.state === 'hidden',
          children: [],
          raw: n,
        };
      }
      return {
        id: n.id,
        parentId: n.parentId || null,
        kindLabel: n.nodeType === 'category' ? 'SECTION' : n.nodeType === 'exam' ? 'EXAM' : 'BRANCH',
        title: n.title,
        subtitle: n.description || undefined,
        meta: [`${kids.length} child${kids.length === 1 ? '' : 'ren'}`],
        accent: n.nodeType === 'category' ? 'indigo' : n.nodeType === 'exam' ? 'gold' : 'slate',
        children: kids,
        raw: n,
      };
    };

    const roots: VisualTreeNode<UpscTreeNode>[] = [];
    for (const btn of testSeriesButtons) {
      const rootId = btn.targetType === 'custom_tree' && btn.rootNodeId ? btn.rootNodeId : UPSC_BOARD_ID;
      const kids = (childrenByParent.get(rootId) || []).map((c) => buildNode(c, new Set([rootId])));
      roots.push({
        id: `root_${btn.id}`,
        parentId: null,
        kindLabel: 'SHEET CATEGORY',
        title: btn.title,
        subtitle: 'Auto-generated from Google Sheet category column',
        meta: [`${kids.length} branch${kids.length === 1 ? '' : 'es'}`],
        accent: 'root',
        children: kids,
      });
    }
    return roots;
  }, [testSeriesButtons, childrenByParent]);

  return (
    <div className="space-y-5">
      {/* Single Source of Truth Google Sheet Bar */}
      <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-lg">
        <div className="space-y-1.5 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
            <Sheet className="w-4 h-4" />
            100% Google-Sheets-Driven (No CSV / Excel / JSON / Manual Creation)
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold">
            Courses, Exams &amp; Tests Tree (Read-Only Mirror)
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl">
            Add, edit, hide (<span className="font-mono text-[#FACC15]">isVisible</span>), schedule (<span className="font-mono text-[#FACC15]">unlockDate</span>), or delete tests and questions directly inside your connected Master Google Sheet. Changes sync automatically every {config?.autoSyncIntervalSeconds ?? 20}s.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              {totalExams} Exam Nodes
            </span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
              {totalSections} Sections
            </span>
            <span className="inline-flex items-center gap-1">
              <Unlock className="w-3.5 h-3.5 text-emerald-300" />
              <Lock className="w-3.5 h-3.5 text-amber-300" />
              {totalTests} Tests
            </span>
            {config?.lastSyncedAt && (
              <span className="text-slate-400">
                Last sync: {new Date(config.lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
            {lastStatus && <span className="text-emerald-300 font-semibold">{lastStatus}</span>}
          </div>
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
            onClick={() => setSheetsSyncOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white cursor-pointer whitespace-nowrap"
          >
            <Sheet className="w-3.5 h-3.5 text-emerald-300" />
            Configure Google Sheet
          </button>
        </div>
      </section>

      {/* Read-only Visual Data Tree */}
      <VisualDataTree
        roots={treeRoots}
        emptyTitle="No synced exams yet"
        emptyDescription="Connect your Master Google Sheet and click Force Sync Now to auto-build your navigation buttons, exams, sections, and tests."
        emptyAction={
          <button
            type="button"
            onClick={() => setSheetsSyncOpen(true)}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
          >
            <Sheet className="w-4 h-4" />
            Connect Master Google Sheet
          </button>
        }
        searchPlaceholder="Search synced exams, sections, or tests..."
        defaultLayout="outline"
        legendItems={[
          { label: 'Category', colorClass: 'bg-[#0F172A]' },
          { label: 'Exam', colorClass: 'bg-amber-400' },
          { label: 'Section', colorClass: 'bg-indigo-500' },
          { label: 'Free Test', colorClass: 'bg-emerald-500' },
          { label: 'Pro Test', colorClass: 'bg-amber-500' },
        ]}
        legendHint="Read-only mirror — edit all structure & questions inside the connected Google Sheet."
      />

      <GoogleSheetsSyncModal
        isOpen={sheetsSyncOpen}
        onClose={() => setSheetsSyncOpen(false)}
        existingUpscNodes={nodes}
        existingRecallNodes={recallNodes}
        existingRecallGames={recallGames}
        onSynced={() => void refreshConfig()}
        onNotify={onNotify}
      />
    </div>
  );
}
