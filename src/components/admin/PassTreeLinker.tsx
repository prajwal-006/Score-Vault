import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Minus,
  Search,
  X,
} from 'lucide-react';
import { buildTreeNodePathLabelMap } from '../../lib/accessControl';
import { UPSC_BOARD_ID } from '../../lib/upscTreeService';
import type { UpscTreeNode } from '../../types/platform';

interface PassTreeLinkerProps {
  upscNodes: UpscTreeNode[];
  selectedNodeIds: string[];
  onChange: (nextIds: string[]) => void;
  maxSelection?: number;
}

type CheckState = 'checked' | 'indeterminate' | 'unchecked';

const NODE_TYPE_LABEL: Record<UpscTreeNode['nodeType'], string> = {
  board: 'Domain',
  exam: 'Body / Exam',
  sub_exam: 'Post / Exam',
  category: 'Section',
  test: 'Test',
};

export function PassTreeLinker({
  upscNodes,
  selectedNodeIds,
  onChange,
  maxSelection = 50,
}: PassTreeLinkerProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const {
    nodesById,
    childrenByParent,
    rootNodes,
    pathLabelMap,
    unmappedIds,
  } = useMemo(() => {
    const byId = new Map<string, UpscTreeNode>();
    const children = new Map<string, UpscTreeNode[]>();

    for (const n of upscNodes) {
      byId.set(n.id, n);
    }

    for (const n of upscNodes) {
      if (n.id === UPSC_BOARD_ID) continue;
      const list = children.get(n.parentId || '') || [];
      list.push(n);
      children.set(n.parentId || '', list);
    }

    for (const list of children.values()) {
      list.sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
      );
    }

    const roots = upscNodes
      .filter((n) => {
        if (n.id === UPSC_BOARD_ID) return false;
        if (n.nodeType === 'board') return true;
        return (
          n.parentId === UPSC_BOARD_ID ||
          !n.parentId ||
          !byId.has(n.parentId)
        );
      })
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title));

    const labels = buildTreeNodePathLabelMap(upscNodes);
    const knownLower = new Set(upscNodes.map((n) => n.id.toLowerCase()));
    const extra = selectedNodeIds.filter((id) => !knownLower.has(id.toLowerCase()));

    return {
      nodesById: byId,
      childrenByParent: children,
      rootNodes: roots,
      pathLabelMap: labels,
      unmappedIds: extra,
    };
  }, [upscNodes, selectedNodeIds]);

  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);

  const hasSelectedAncestor = (nodeId: string, activeSet: Set<string>): boolean => {
    const seen = new Set<string>();
    let cur = nodesById.get(nodeId);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      if (activeSet.has(cur.id)) return true;
      cur = cur.parentId ? nodesById.get(cur.parentId) : undefined;
    }
    return false;
  };

  const getDescendantIds = (rootId: string): string[] => {
    const result: string[] = [];
    const seen = new Set<string>([rootId]);
    const queue = [...(childrenByParent.get(rootId) || [])];
    while (queue.length > 0) {
      const next = queue.shift()!;
      if (seen.has(next.id)) continue;
      seen.add(next.id);
      result.push(next.id);
      const kids = childrenByParent.get(next.id) || [];
      for (const k of kids) queue.push(k);
    }
    return result;
  };

  const getCheckState = (nodeId: string): CheckState => {
    if (hasSelectedAncestor(nodeId, selectedSet)) return 'checked';
    const descendants = getDescendantIds(nodeId);
    if (descendants.length === 0) return 'unchecked';
    const checkedDescCount = descendants.filter((d) => hasSelectedAncestor(d, selectedSet)).length;
    if (checkedDescCount === 0) return 'unchecked';
    if (checkedDescCount === descendants.length) return 'checked';
    return 'indeterminate';
  };

  const collapseParents = (draftSet: Set<string>): string[] => {
    let changed = true;
    while (changed) {
      changed = false;
      for (const [parentId, kids] of childrenByParent.entries()) {
        if (!parentId || parentId === UPSC_BOARD_ID || !nodesById.has(parentId)) continue;
        if (kids.length === 0 || draftSet.has(parentId)) continue;
        if (kids.every((k) => draftSet.has(k.id))) {
          for (const k of kids) draftSet.delete(k.id);
          draftSet.add(parentId);
          changed = true;
        }
      }
    }
    return Array.from(draftSet).slice(0, maxSelection);
  };

  const handleToggleNode = (nodeId: string) => {
    const state = getCheckState(nodeId);
    const draft = new Set(selectedSet);
    const descendantSet = new Set(getDescendantIds(nodeId));

    if (state === 'checked') {
      // Uncheck nodeId: if it's directly selected, remove it + any selected descendants
      if (draft.has(nodeId)) {
        draft.delete(nodeId);
        for (const d of descendantSet) draft.delete(d);
      } else {
        // Unlocked via an ancestor -> split ancestor path down to siblings so only nodeId becomes unchecked
        const ancestorChain: UpscTreeNode[] = [];
        let cursor = nodesById.get(nodeId);
        const seen = new Set<string>();
        while (cursor && !seen.has(cursor.id)) {
          seen.add(cursor.id);
          ancestorChain.unshift(cursor);
          if (draft.has(cursor.id)) break;
          cursor = cursor.parentId ? nodesById.get(cursor.parentId) : undefined;
        }

        const topAncestor = ancestorChain[0];
        if (topAncestor && draft.has(topAncestor.id)) {
          draft.delete(topAncestor.id);
          for (let i = 0; i < ancestorChain.length - 1; i += 1) {
            const parent = ancestorChain[i];
            const branchChild = ancestorChain[i + 1];
            const kids = childrenByParent.get(parent.id) || [];
            for (const kid of kids) {
              if (kid.id !== branchChild.id) {
                draft.add(kid.id);
              }
            }
          }
        }
        for (const d of descendantSet) draft.delete(d);
      }
      onChange(Array.from(draft).slice(0, maxSelection));
      return;
    }

    // Check nodeId (unchecked or indeterminate -> check entire branch cleanly)
    for (const d of descendantSet) draft.delete(d);
    draft.add(nodeId);
    onChange(collapseParents(draft));
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchingVisibilitySet = useMemo(() => {
    if (!normalizedQuery) return null;
    const visible = new Set<string>();
    for (const node of upscNodes) {
      if (node.id === UPSC_BOARD_ID) continue;
      const hay = `${node.title} ${node.shortCode || ''} ${node.sectionTag || ''}`.toLowerCase();
      if (hay.includes(normalizedQuery)) {
        // Include matching node, all its ancestors, and its direct subtree
        let cur: UpscTreeNode | undefined = node;
        const seen = new Set<string>();
        while (cur && !seen.has(cur.id)) {
          seen.add(cur.id);
          visible.add(cur.id);
          cur = cur.parentId ? nodesById.get(cur.parentId) : undefined;
        }
        for (const d of getDescendantIds(node.id)) {
          visible.add(d);
        }
      }
    }
    return visible;
  }, [normalizedQuery, upscNodes, nodesById, childrenByParent]);

  const toggleExpand = (nodeId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedIds(new Set(upscNodes.filter((n) => (childrenByParent.get(n.id) || []).length > 0).map((n) => n.id)));
  };

  const collapseAll = () => {
    setExpandedIds(new Set());
  };

  const renderBranch = (node: UpscTreeNode, depth: number) => {
    if (matchingVisibilitySet && !matchingVisibilitySet.has(node.id)) {
      return null;
    }
    const kids = (childrenByParent.get(node.id) || []).filter(
      (k) => !matchingVisibilitySet || matchingVisibilitySet.has(k.id)
    );
    const hasKids = kids.length > 0;
    const isExpanded = Boolean(normalizedQuery) || expandedIds.has(node.id);
    const state = getCheckState(node.id);

    return (
      <div key={node.id} className={depth > 0 ? 'ml-4 pl-2.5 border-l border-slate-200 dark:border-slate-800' : ''}>
        <div
          className={`flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg transition-colors ${
            state === 'checked'
              ? 'bg-emerald-50/80 dark:bg-emerald-500/10'
              : state === 'indeterminate'
              ? 'bg-amber-50/70 dark:bg-amber-500/10'
              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {hasKids ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.id)}
                className="p-0.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer shrink-0"
                aria-label={isExpanded ? `Collapse ${node.title}` : `Expand ${node.title}`}
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4.5 shrink-0" />
            )}

            <button
              type="button"
              onClick={() => handleToggleNode(node.id)}
              role="checkbox"
              aria-checked={state === 'checked' ? true : state === 'indeterminate' ? 'mixed' : false}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
            >
              <span
                className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                  state === 'checked'
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : state === 'indeterminate'
                    ? 'bg-amber-500 border-amber-500 text-white'
                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 group-hover:border-emerald-500'
                }`}
              >
                {state === 'checked' ? (
                  <Check className="w-3 h-3 stroke-[3]" />
                ) : state === 'indeterminate' ? (
                  <Minus className="w-3 h-3 stroke-[3]" />
                ) : null}
              </span>

              <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                {node.title}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {node.nodeType === 'test' && (
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                  node.isFree !== false
                    ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {node.isFree !== false ? 'Free' : 'Paid'}
              </span>
            )}
            <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
              {NODE_TYPE_LABEL[node.nodeType] || node.nodeType}
            </span>
          </div>
        </div>

        {hasKids && isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {kids.map((kid) => renderBranch(kid, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Header + Search + Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter exam tree (Banking, SBI, Clerk, PO, Section)..."
            className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white"
          />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={expandAll}
            className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Expand All
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Collapse
          </button>
          {selectedNodeIds.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="h-9 px-2.5 rounded-xl border border-red-200 dark:border-red-900/50 text-[11px] font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
            >
              Clear ({selectedNodeIds.length})
            </button>
          )}
        </div>
      </div>

      {/* Selected Node Summary */}
      {selectedNodeIds.length > 0 && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/20 p-2.5 space-y-1.5">
          <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
            Linked Tree Nodes ({selectedNodeIds.length}/{maxSelection}): Checking a parent unlocks every child under it.
          </p>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
            {selectedNodeIds.map((id) => {
              const label = pathLabelMap.get(id.toLowerCase()) || id;
              const isLegacy = unmappedIds.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange(selectedNodeIds.filter((item) => item !== id))}
                  title="Click to unlink"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                    isLegacy
                      ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'
                      : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  <span className="truncate max-w-[230px]">{label}</span>
                  <X className="w-3 h-3 text-slate-400 hover:text-red-600 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Exam Tree */}
      {rootNodes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-1.5">
          <FolderTree className="w-5 h-5 text-slate-400 mx-auto" />
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            No exam tree nodes created yet.
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Build your exam tree in Test Series Tree first, then link nodes here.
          </p>
        </div>
      ) : (
        <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2 space-y-0.5">
          {rootNodes.map((root) => renderBranch(root, 0))}
        </div>
      )}
    </div>
  );
}
