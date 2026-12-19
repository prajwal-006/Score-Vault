import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sheet,
} from 'lucide-react';
import { ACTIVE_RECALL_ROOT_ID } from '../../data/seedActiveRecall';
import {
  fetchMasterSheetConfig,
  triggerSheetAutoSync,
  type MasterSheetConfig,
} from '../../lib/sheetAccessService';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  HubButtonConfig,
  UpscTreeNode,
} from '../../types/platform';
import { GoogleSheetsSyncModal } from './GoogleSheetsSyncModal';
import { VisualDataTree, type VisualTreeNode } from './VisualDataTree';

interface AdminActiveRecallTabProps {
  games: ActiveRecallGame[];
  treeNodes?: ActiveRecallTreeNode[];
  hubButtons?: HubButtonConfig[];
  upscNodes: UpscTreeNode[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export const AdminActiveRecallTab: React.FC<AdminActiveRecallTabProps> = ({
  games,
  treeNodes = [],
  upscNodes,
  onNotify,
}) => {
  const [config, setConfig] = useState<MasterSheetConfig | null>(null);
  const [sheetsSyncOpen, setSheetsSyncOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const refreshConfig = useCallback(async () => {
    try {
      const cfg = await fetchMasterSheetConfig();
      setConfig(cfg);
    } catch {
      // ignore initial race
    }
  }, []);

  useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  const handleForceSync = async () => {
    setSyncing(true);
    try {
      const res = await triggerSheetAutoSync({ force: true });
      onNotify(
        `Synced ${res.savedRecallSheets} Active Recall sheet(s) from the Master Google Sheet.`,
        'success'
      );
      await refreshConfig();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Google Sheet sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const childrenByParent = useMemo(() => {
    const map = new Map<string, ActiveRecallTreeNode[]>();
    for (const n of treeNodes) {
      const key = n.parentId || ACTIVE_RECALL_ROOT_ID;
      const arr = map.get(key) || [];
      arr.push(n);
      map.set(key, arr);
    }
    map.forEach((arr) =>
      arr.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
    );
    return map;
  }, [treeNodes]);

  const gamesByNode = useMemo(() => {
    const map = new Map<string, ActiveRecallGame[]>();
    for (const g of games) {
      const key = g.nodeId || ACTIVE_RECALL_ROOT_ID;
      const arr = map.get(key) || [];
      arr.push(g);
      map.set(key, arr);
    }
    return map;
  }, [games]);

  const treeRoots = useMemo<VisualTreeNode[]>(() => {
    const buildNode = (n: ActiveRecallTreeNode, seen: Set<string>): VisualTreeNode => {
      if (seen.has(n.id)) {
        return { id: n.id, parentId: n.parentId || null, kindLabel: n.nodeType, title: n.title, children: [] };
      }
      const nextSeen = new Set(seen);
      nextSeen.add(n.id);
      const subNodes = (childrenByParent.get(n.id) || []).map((c) => buildNode(c, nextSeen));
      const leafGames: VisualTreeNode[] = (gamesByNode.get(n.id) || []).map((g) => ({
        id: g.id,
        parentId: n.id,
        kindLabel: g.isFree ? 'FREE DECK' : 'PRO DECK',
        title: g.title,
        subtitle: g.subject || g.description || undefined,
        meta: [g.isPublished === false ? 'Hidden' : 'Live'],
        accent: g.isFree ? 'emerald' : 'amber',
        paused: g.isPublished === false,
        children: [],
      }));
      return {
        id: n.id,
        parentId: n.parentId || null,
        kindLabel: n.nodeType === 'section' ? 'SECTION' : n.nodeType === 'exam' ? 'EXAM' : 'BRANCH',
        title: n.title,
        meta: [`${subNodes.length + leafGames.length} item(s)`],
        accent: n.nodeType === 'section' ? 'indigo' : 'gold',
        children: [...subNodes, ...leafGames],
      };
    };

    const topChildren = (childrenByParent.get(ACTIVE_RECALL_ROOT_ID) || []).map((c) =>
      buildNode(c, new Set([ACTIVE_RECALL_ROOT_ID]))
    );
    return [
      {
        id: ACTIVE_RECALL_ROOT_ID,
        parentId: null,
        kindLabel: 'ACTIVE RECALL',
        title: 'Active Recall Decks (Google Sheet)',
        subtitle: 'Auto-synced from rows with category = Active Recall',
        meta: [`${games.length} deck(s)`],
        accent: 'root',
        children: topChildren,
      },
    ];
  }, [childrenByParent, gamesByNode, games.length]);

  return (
    <div className="space-y-5">
      <section className="rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-lg">
        <div className="space-y-1.5 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
            <Brain className="w-4 h-4 text-[#FACC15]" />
            100% Google-Sheets-Driven (No Excel / CSV / JSON / Manual Builders)
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold">
            Active Recall Decks Tree (Read-Only Mirror)
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl">
            Manage all Active Recall flashcards, decks, and folders directly inside the connected Master Google Sheet (<span className="font-mono text-[#FACC15]">category = Active Recall</span>). Sync runs automatically every {config?.autoSyncIntervalSeconds ?? 20}s.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              {treeNodes.length} Folders
            </span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
              {games.length} Recall Decks
            </span>
            {config?.lastSyncedAt && (
              <span className="text-slate-400">
                Last sync: {new Date(config.lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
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

      <VisualDataTree
        roots={treeRoots}
        emptyTitle="No Active Recall decks synced yet"
        emptyDescription="Add rows with category = Active Recall in your Master Google Sheet and click Force Sync Now."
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
        searchPlaceholder="Search synced Active Recall decks..."
        defaultLayout="outline"
        legendItems={[
          { label: 'Active Recall Root', colorClass: 'bg-[#0F172A]' },
          { label: 'Exam / Folder', colorClass: 'bg-amber-400' },
          { label: 'Section', colorClass: 'bg-indigo-500' },
          { label: 'Free Deck', colorClass: 'bg-emerald-500' },
          { label: 'Pro Deck', colorClass: 'bg-amber-500' },
        ]}
        legendHint="Read-only mirror — edit all Active Recall cards inside the connected Google Sheet."
      />

      <GoogleSheetsSyncModal
        isOpen={sheetsSyncOpen}
        onClose={() => setSheetsSyncOpen(false)}
        existingUpscNodes={upscNodes}
        existingRecallNodes={treeNodes}
        existingRecallGames={games}
        onSynced={() => void refreshConfig()}
        onNotify={onNotify}
      />
    </div>
  );
};
