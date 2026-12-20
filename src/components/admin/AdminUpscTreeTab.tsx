import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  Link2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Sheet,
  Unlock,
} from 'lucide-react';
import { DEFAULT_HUB_BUTTONS } from '../../lib/hubButtonsService';
import {
  fetchMasterSheetConfig,
  triggerSheetAutoSync,
  type ExamSheetSource,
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
import { AdminCreateExamModal } from './AdminCreateExamModal';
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

function normalizeHref(raw: string, kind: 'sheet' | 'drive'): string {
  const t = raw.trim();
  if (!t) return '';
  if (t.startsWith('https://')) return t;
  return kind === 'sheet'
    ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(t)}/edit`
    : `https://drive.google.com/drive/folders/${encodeURIComponent(t)}`;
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
  const [showTree, setShowTree] = useState(false);

  // Create / Auto-link Exam modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'link_existing'>('create');
  const [targetExam, setTargetExam] = useState<UpscTreeNode | null>(null);
  const [defaultParentId, setDefaultParentId] = useState<string>(UPSC_BOARD_ID);
  const [defaultStorageMode, setDefaultStorageMode] = useState<'master_tab' | 'dedicated_sheet'>('master_tab');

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
          ? `Synced ${res.savedTests} test(s)`
          : 'Up to date'
      );
      onNotify(
        `Sync complete: ${res.savedTests} test(s), ${res.savedRecallSheets} recall sheet(s).`,
        'success'
      );
      await refreshConfig();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Google Sheet sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  }, [onNotify, refreshConfig]);

  const examNodes = useMemo(
    () =>
      nodes
        .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
        .sort((a, b) => {
          if (a.nodeType !== b.nodeType) return a.nodeType === 'exam' ? -1 : 1;
          return a.title.localeCompare(b.title);
        }),
    [nodes]
  );

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const findSourceForExam = useCallback(
    (exam: UpscTreeNode): ExamSheetSource | undefined => {
      const sources = config?.examSources || [];
      const keySlug = (exam.shortCode || exam.title)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_');
      return sources.find(
        (s) =>
          (s.examNodeId && s.examNodeId === exam.id) ||
          s.examKey.toLowerCase() === keySlug ||
          s.label.toLowerCase() === exam.title.toLowerCase()
      );
    },
    [config?.examSources]
  );

  const openCreateModal = (opts?: {
    mode?: 'create' | 'link_existing';
    exam?: UpscTreeNode | null;
    parentId?: string;
    storageMode?: 'master_tab' | 'dedicated_sheet';
  }) => {
    setModalMode(opts?.mode || 'create');
    setTargetExam(opts?.exam || null);
    setDefaultParentId(opts?.parentId || UPSC_BOARD_ID);
    setDefaultStorageMode(opts?.storageMode || 'master_tab');
    setCreateModalOpen(true);
  };

  const masterSheetHref = config?.sheetUrlOrId ? normalizeHref(config.sheetUrlOrId, 'sheet') : '';
  const masterDriveHref = config?.masterDriveFolderUrlOrId
    ? normalizeHref(config.masterDriveFolderUrlOrId, 'drive')
    : '';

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
        kindLabel: n.nodeType === 'category' ? 'SECTION' : n.nodeType === 'exam' ? 'EXAM' : 'SUB-EXAM',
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
        kindLabel: 'CATEGORY',
        title: btn.title,
        meta: [`${kids.length} branch${kids.length === 1 ? '' : 'es'}`],
        accent: 'root',
        children: kids,
      });
    }
    return roots;
  }, [testSeriesButtons, childrenByParent]);

  return (
    <div className="space-y-4">
      {/* Crisp Master Workspace Header */}
      <section className="rounded-2xl bg-[#0F172A] text-white border border-slate-800 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-emerald-300">
            <Sheet className="w-4 h-4" />
            <span>Auto-Linked Google Sheet &amp; Drive</span>
          </div>
          <h2 className="font-display text-lg sm:text-xl font-extrabold">
            Exams, Sub-Exams &amp; Linked Sheets
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl">
            Create an exam once — it automatically gets a tab in your Master Sheet and a folder in your Master Drive. Need a separate file for a specific exam? Choose Dedicated anytime.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              {examNodes.length} Exams / Sub-Exams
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
            {lastStatus && <span className="text-emerald-300 font-semibold">{lastStatus}</span>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openCreateModal({ mode: 'create', parentId: UPSC_BOARD_ID, storageMode: 'master_tab' })}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Exam / Sub-Exam
          </button>
          {masterSheetHref && (
            <a
              href={masterSheetHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-400/30 text-xs font-bold text-emerald-200 whitespace-nowrap"
            >
              <Sheet className="w-3.5 h-3.5" />
              Master Sheet
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {masterDriveHref && (
            <a
              href={masterDriveHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#FACC15]" />
              Master Drive
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleForceSync()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Sync
          </button>
          <button
            type="button"
            onClick={() => setSheetsSyncOpen(true)}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-white/15 text-xs font-semibold text-slate-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
          >
            Settings
          </button>
        </div>
      </section>

      {/* Exams & Sub-Exams Direct Auto-Link Table */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Exams &amp; Sub-Exams Directory
          </h3>
          <span className="text-[11px] text-slate-500">
            {config?.examSources?.length || 0} linked source(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[640px]">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2.5">Exam / Sub-Exam</th>
                <th className="px-4 py-2.5">Link Mode</th>
                <th className="px-4 py-2.5">Tab / Source</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {examNodes.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center space-y-2">
                    <p className="text-xs text-slate-500">
                      No exams created yet. Click below to create your first exam and auto-link its Sheet tab &amp; Drive folder.
                    </p>
                    <button
                      type="button"
                      onClick={() => openCreateModal({ mode: 'create', parentId: UPSC_BOARD_ID })}
                      className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create First Exam
                    </button>
                  </td>
                </tr>
              ) : (
                examNodes.map((exam) => {
                  const src = findSourceForExam(exam);
                  const parent = exam.nodeType === 'sub_exam' ? nodeById.get(exam.parentId) : null;
                  const sheetHref = src?.sheetUrlOrId ? normalizeHref(src.sheetUrlOrId, 'sheet') : '';
                  const driveHref = src?.driveFolderUrlOrId ? normalizeHref(src.driveFolderUrlOrId, 'drive') : '';
                  const isDedicated = src?.storageMode === 'dedicated_sheet';

                  return (
                    <tr key={exam.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {exam.title}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            {exam.nodeType === 'sub_exam' ? 'Sub-Exam' : 'Exam'}
                          </span>
                        </div>
                        {parent && (
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            Under {parent.title}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {src ? (
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              isDedicated
                                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {isDedicated ? 'Dedicated File' : 'Master Tab'}
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-bold">
                            Not Linked
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {src ? src.tabNames?.[0] || src.examKey : '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {sheetHref && (
                            <a
                              href={sheetHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                            >
                              <Sheet className="w-3 h-3" />
                              Sheet
                            </a>
                          )}
                          {driveHref && (
                            <a
                              href={driveHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-800 dark:text-slate-100"
                            >
                              <FolderOpen className="w-3 h-3" />
                              Drive
                            </a>
                          )}
                          {!src ? (
                            <button
                              type="button"
                              onClick={() =>
                                openCreateModal({
                                  mode: 'link_existing',
                                  exam,
                                  storageMode: 'master_tab',
                                })
                              }
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-[11px] font-extrabold cursor-pointer"
                            >
                              <Link2 className="w-3 h-3" />
                              Auto-Link
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                openCreateModal({
                                  mode: 'link_existing',
                                  exam,
                                  storageMode: isDedicated ? 'master_tab' : 'dedicated_sheet',
                                })
                              }
                              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-amber-400 cursor-pointer"
                            >
                              <FolderPlus className="w-3 h-3" />
                              {isDedicated ? 'Move to Master' : 'Make Dedicated'}
                            </button>
                          )}
                          {exam.nodeType === 'exam' && (
                            <button
                              type="button"
                              onClick={() =>
                                openCreateModal({
                                  mode: 'create',
                                  parentId: exam.id,
                                  storageMode: 'master_tab',
                                })
                              }
                              className="inline-flex items-center gap-1 h-7 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Sub
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Optional Expandable Visual Tree */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setShowTree((v) => !v)}
          className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
        >
          {showTree ? 'Hide Full Course Tree' : 'Show Full Course Tree (Categories → Tests)'}
        </button>
        {showTree && (
          <VisualDataTree
            roots={treeRoots}
            emptyTitle="No synced tests yet"
            emptyDescription="Add questions inside any linked Sheet tab and click Sync."
            searchPlaceholder="Search exams, sections, or tests..."
            defaultLayout="outline"
            legendItems={[
              { label: 'Category', colorClass: 'bg-[#0F172A]' },
              { label: 'Exam', colorClass: 'bg-amber-400' },
              { label: 'Section', colorClass: 'bg-indigo-500' },
              { label: 'Free Test', colorClass: 'bg-emerald-500' },
              { label: 'Pro Test', colorClass: 'bg-amber-500' },
            ]}
            legendHint="Questions & tests sync automatically from each linked Google Sheet tab."
          />
        )}
      </div>

      <AdminCreateExamModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        existingExams={nodes}
        config={config}
        preselectedMode={modalMode}
        targetExam={targetExam}
        defaultParentId={defaultParentId}
        defaultStorageMode={defaultStorageMode}
        onCompleted={(cfg) => setConfig(cfg)}
        onNotify={onNotify}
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
