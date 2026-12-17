import {
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  GitBranch,
  ListTree,
  Minus,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';

export interface VisualTreeAction {
  id: string;
  label: string;
  tone?: 'primary' | 'dark' | 'subtle' | 'danger';
  onClick: () => void;
  title?: string;
  icon?: ReactNode;
}

export interface VisualTreeReorderControls {
  positionLabel: string;
  canMovePrev: boolean;
  canMoveNext: boolean;
  busy?: boolean;
  onMovePrev: () => void;
  onMoveNext: () => void;
  prevTitle?: string;
  nextTitle?: string;
}

export interface VisualTreeNode<T = unknown> {
  id: string;
  parentId: string | null;
  kindLabel: string;
  title: string;
  subtitle?: string;
  meta?: string[];
  accent?: 'root' | 'gold' | 'amber' | 'slate' | 'emerald' | 'indigo';
  highlight?: boolean;
  paused?: boolean;
  reorderControls?: VisualTreeReorderControls;
  actions?: VisualTreeAction[];
  iconActions?: VisualTreeAction[];
  inlineConfirm?: ReactNode;
  children: VisualTreeNode<T>[];
  raw?: T;
}

interface VisualDataTreeProps<T = unknown> {
  roots: VisualTreeNode<T>[];
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  searchPlaceholder?: string;
  defaultLayout?: 'diagram' | 'outline';
  legendItems?: Array<{ label: string; colorClass: string }>;
  legendHint?: string;
}

function collectStats<T>(nodes: VisualTreeNode<T>[], depth = 1): { count: number; maxDepth: number } {
  let count = 0;
  let maxDepth = nodes.length > 0 ? depth : 0;
  for (const n of nodes) {
    count += 1;
    if (n.children.length > 0) {
      const sub = collectStats(n.children, depth + 1);
      count += sub.count;
      if (sub.maxDepth > maxDepth) maxDepth = sub.maxDepth;
    }
  }
  return { count, maxDepth };
}

function collectAllIds<T>(nodes: VisualTreeNode<T>[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    out.push(n.id);
    if (n.children.length > 0) {
      out.push(...collectAllIds(n.children));
    }
  }
  return out;
}

function findMatchingAndAncestorIds<T>(
  nodes: VisualTreeNode<T>[],
  query: string
): { matched: Set<string>; ancestors: Set<string> } {
  const matched = new Set<string>();
  const ancestors = new Set<string>();
  const q = query.trim().toLowerCase();
  if (!q) return { matched, ancestors };

  const walk = (node: VisualTreeNode<T>, path: string[]): boolean => {
    const haystack = [
      node.title,
      node.subtitle || '',
      node.kindLabel,
      ...(node.meta || []),
    ]
      .join(' ')
      .toLowerCase();
    const selfMatch = haystack.includes(q);
    if (selfMatch) {
      matched.add(node.id);
      path.forEach((id) => ancestors.add(id));
    }
    let childMatched = false;
    for (const child of node.children) {
      if (walk(child, [...path, node.id])) {
        childMatched = true;
      }
    }
    if (childMatched) {
      ancestors.add(node.id);
    }
    return selfMatch || childMatched;
  };

  nodes.forEach((r) => walk(r, []));
  return { matched, ancestors };
}

function getCardStyle(accent: VisualTreeNode['accent'], highlight?: boolean, isMatched?: boolean) {
  if (isMatched) {
    return 'bg-[#FEFCE8] dark:bg-amber-950/50 border-[#EAB308] ring-2 ring-[#FACC15]/60 text-[#0F172A] dark:text-white';
  }
  if (accent === 'root') {
    return 'bg-[#0F172A] border-[#FACC15] text-white shadow-md';
  }
  if (highlight) {
    return 'bg-[#FFFDF7] dark:bg-slate-900 border-[#EAB308] ring-1 ring-[#FACC15]/50 text-[#0F172A] dark:text-white';
  }
  if (accent === 'gold') {
    return 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-500/50 text-[#0F172A] dark:text-white';
  }
  if (accent === 'amber') {
    return 'bg-white dark:bg-slate-900 border-amber-200 dark:border-slate-700 text-[#0F172A] dark:text-white';
  }
  if (accent === 'emerald') {
    return 'bg-white dark:bg-slate-900 border-emerald-300/80 dark:border-emerald-700/60 text-[#0F172A] dark:text-white';
  }
  if (accent === 'indigo') {
    return 'bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-700/60 text-[#0F172A] dark:text-white';
  }
  return 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-[#0F172A] dark:text-white';
}

function getKindColor(accent: VisualTreeNode['accent']) {
  if (accent === 'root') return 'text-[#FACC15]';
  if (accent === 'gold') return 'text-amber-700 dark:text-[#FACC15]';
  if (accent === 'amber') return 'text-amber-800 dark:text-amber-300';
  if (accent === 'emerald') return 'text-emerald-700 dark:text-emerald-400';
  if (accent === 'indigo') return 'text-indigo-700 dark:text-indigo-300';
  return 'text-slate-500 dark:text-slate-400';
}

function getActionButtonClass(tone: VisualTreeAction['tone'], isRootCard: boolean) {
  if (tone === 'primary') {
    return 'bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] font-extrabold';
  }
  if (tone === 'dark') {
    return isRootCard
      ? 'bg-white/15 hover:bg-white/25 text-white font-bold'
      : 'bg-[#0F172A] hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-[#FACC15] font-bold';
  }
  if (tone === 'danger') {
    return 'bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-bold';
  }
  return isRootCard
    ? 'bg-white/10 hover:bg-white/20 text-slate-200 font-semibold'
    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[#0F172A] dark:text-slate-200 font-semibold';
}

export function VisualDataTree<T = unknown>({
  roots,
  emptyTitle = 'No nodes in this tree yet',
  emptyDescription = 'Add a root or child node to start building your visual hierarchy.',
  emptyAction,
  searchPlaceholder = 'Search tree nodes...',
  defaultLayout = 'diagram',
  legendItems,
  legendHint,
}: VisualDataTreeProps<T>) {
  const [layout, setLayout] = useState<'diagram' | 'outline'>(defaultLayout);
  const [zoom, setZoom] = useState<number>(100);
  const [search, setSearch] = useState('');
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});

  // Smooth drag-to-pan on empty canvas space in Diagram mode
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const stats = useMemo(() => collectStats(roots), [roots]);
  const { matched, ancestors } = useMemo(
    () => findMatchingAndAncestorIds(roots, search),
    [roots, search]
  );

  const isExpanded = (nodeId: string) => {
    if (search.trim() && ancestors.has(nodeId)) return true;
    return !collapsedMap[nodeId];
  };

  const toggleNode = (nodeId: string) => {
    setCollapsedMap((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const handleExpandAll = () => setCollapsedMap({});

  const handleCollapseAll = () => {
    const allIds = collectAllIds(roots);
    const rootSet = new Set(roots.map((r) => r.id));
    const next: Record<string, boolean> = {};
    // Keep top-level roots expanded so the user sees immediate branches
    allIds.forEach((id) => {
      if (!rootSet.has(id)) next[id] = true;
    });
    setCollapsedMap(next);
  };

  const handleCanvasMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a, [data-tree-card="true"]')) {
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    dragState.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
    setIsDragging(true);
  };

  const handleCanvasMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!dragState.current.active || !scrollRef.current) return;
    const dx = e.clientX - dragState.current.startX;
    const dy = e.clientY - dragState.current.startY;
    scrollRef.current.scrollLeft = dragState.current.scrollLeft - dx;
    scrollRef.current.scrollTop = dragState.current.scrollTop - dy;
  };

  const endCanvasDrag = () => {
    if (dragState.current.active) {
      dragState.current.active = false;
      setIsDragging(false);
    }
  };

  const renderNodeCard = (node: VisualTreeNode<T>, compact = false) => {
    const isRootCard = node.accent === 'root';
    const isMatched = matched.has(node.id);
    const hasChildren = node.children.length > 0;
    const expanded = isExpanded(node.id);

    return (
      <div
        data-tree-card="true"
        className={`relative rounded-2xl border transition-all duration-150 ${
          compact ? 'w-full px-3.5 py-2.5' : 'w-[248px] px-3.5 py-3'
        } ${getCardStyle(node.accent, node.highlight, isMatched)}`}
      >
        {/* Top Kicker Row: Node Kind + Icon Actions */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {compact && hasChildren && (
              <button
                type="button"
                onClick={() => toggleNode(node.id)}
                className={`p-0.5 rounded transition-colors cursor-pointer ${
                  isRootCard
                    ? 'text-slate-300 hover:bg-white/10'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                aria-label={expanded ? 'Collapse branch' : 'Expand branch'}
              >
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            )}
            <span
              className={`text-[11px] font-bold tracking-tight truncate ${getKindColor(node.accent)}`}
            >
              {node.kindLabel}
            </span>
            {node.paused && (
              <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                · Paused
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {node.reorderControls && (
              <div
                className={`inline-flex items-center gap-0.5 rounded-lg px-1 py-0.5 border ${
                  isRootCard
                    ? 'border-white/20 bg-white/10'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/90'
                }`}
              >
                <span
                  className={`px-1 text-[10px] font-mono font-extrabold tabular-nums ${
                    isRootCard ? 'text-[#FACC15]' : 'text-[#0F172A] dark:text-[#FACC15]'
                  }`}
                  title="Display position on the website"
                >
                  {node.reorderControls.positionLabel}
                </span>
                <button
                  type="button"
                  disabled={!node.reorderControls.canMovePrev || node.reorderControls.busy}
                  onClick={node.reorderControls.onMovePrev}
                  title={
                    node.reorderControls.prevTitle ||
                    (compact ? 'Move up one spot' : 'Move left (earlier) one spot')
                  }
                  aria-label={compact ? 'Move up' : 'Move earlier'}
                  className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-[#FACC15] hover:text-[#0F172A] disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {compact ? (
                    <ArrowUp className="w-3 h-3" />
                  ) : (
                    <ArrowLeft className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={!node.reorderControls.canMoveNext || node.reorderControls.busy}
                  onClick={node.reorderControls.onMoveNext}
                  title={
                    node.reorderControls.nextTitle ||
                    (compact ? 'Move down one spot' : 'Move right (later) one spot')
                  }
                  aria-label={compact ? 'Move down' : 'Move later'}
                  className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-[#FACC15] hover:text-[#0F172A] disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {compact ? (
                    <ArrowDown className="w-3 h-3" />
                  ) : (
                    <ArrowRight className="w-3 h-3" />
                  )}
                </button>
              </div>
            )}

            {node.iconActions && node.iconActions.length > 0 && (
              <div className="flex items-center gap-0.5 shrink-0">
                {node.iconActions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={act.onClick}
                    title={act.title || act.label}
                    aria-label={act.title || act.label}
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      act.tone === 'danger'
                        ? isRootCard
                          ? 'text-slate-400 hover:text-rose-300 hover:bg-white/10'
                          : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60'
                        : isRootCard
                        ? 'text-slate-300 hover:text-[#FACC15] hover:bg-white/10'
                        : 'text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {act.icon}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Title & Optional Subtitle */}
        <div className="mt-1 space-y-0.5">
          <p
            className={`text-sm font-extrabold leading-snug break-words ${
              isRootCard ? 'text-white' : 'text-[#0F172A] dark:text-white'
            }`}
          >
            {node.title}
          </p>
          {node.subtitle && (
            <p
              className={`text-[11px] leading-snug truncate ${
                isRootCard ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
              }`}
              title={node.subtitle}
            >
              {node.subtitle}
            </p>
          )}
        </div>

        {/* Clean Unboxed Metadata Line (Zero-Pill Discipline) */}
        {node.meta && node.meta.length > 0 && (
          <div
            className={`mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono tabular-nums ${
              isRootCard ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {node.meta.map((item, idx) => (
              <span key={`${node.id}-m-${idx}`} className="inline-flex items-center gap-1.5">
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span>{item}</span>
              </span>
            ))}
          </div>
        )}

        {/* Inline Confirm Strip (if deleting) */}
        {node.inlineConfirm && <div className="mt-2.5">{node.inlineConfirm}</div>}

        {/* Primary "+ Add Child Node" Action Row */}
        {node.actions && node.actions.length > 0 && (
          <div
            className={`mt-3 pt-2.5 border-t flex flex-wrap items-center gap-1.5 ${
              isRootCard
                ? 'border-white/15'
                : 'border-slate-100 dark:border-slate-800'
            }`}
          >
            {node.actions.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={act.onClick}
                title={act.title || act.label}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${getActionButtonClass(
                  act.tone,
                  isRootCard
                )}`}
              >
                {act.icon || <Plus className="w-3 h-3" />}
                <span>{act.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Diagram Mode Bottom Branch Collapse/Expand Handle */}
        {!compact && hasChildren && (
          <button
            type="button"
            onClick={() => toggleNode(node.id)}
            title={expanded ? 'Collapse child nodes' : 'Expand child nodes'}
            className="absolute -bottom-3 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border border-amber-300/60 dark:border-slate-900 text-[10px] font-mono font-bold shadow-xs hover:scale-105 transition-transform cursor-pointer whitespace-nowrap"
          >
            {expanded ? (
              <>
                <Minus className="w-2.5 h-2.5" />
                <span>{node.children.length}</span>
              </>
            ) : (
              <>
                <Plus className="w-2.5 h-2.5" />
                <span>{node.children.length}</span>
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  // Recursive Top-Down N-ary Tree Diagram Renderer
  const renderDiagramSubtree = (node: VisualTreeNode<T>, depth: number) => {
    const hasChildren = node.children.length > 0;
    const expanded = isExpanded(node.id);

    return (
      <div key={node.id} className="flex flex-col items-center">
        {renderNodeCard(node, false)}

        {hasChildren && expanded && (
          <div className="flex flex-col items-center">
            {/* Vertical Trunk Dropping from Parent Bottom Center */}
            <div
              aria-hidden="true"
              className="w-[2px] h-7 bg-amber-400/80 dark:bg-[#FACC15]/50"
            />

            {/* Children Horizontal Row with Exact Orthogonal Rails */}
            <div className="flex items-start justify-center">
              {node.children.map((child, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === node.children.length - 1;
                const isOnly = node.children.length === 1;

                return (
                  <div
                    key={child.id}
                    className="relative flex flex-col items-center px-3 pt-6"
                  >
                    {/* Horizontal Connector Bar Across Siblings */}
                    {!isOnly && (
                      <div
                        aria-hidden="true"
                        className={`absolute top-0 h-[2px] bg-amber-400/80 dark:bg-[#FACC15]/50 ${
                          isFirst
                            ? 'left-1/2 right-0'
                            : isLast
                            ? 'left-0 right-1/2'
                            : 'left-0 right-0'
                        }`}
                      />
                    )}

                    {/* Vertical Stem Dropping into Child Top Center */}
                    <div
                      aria-hidden="true"
                      className="absolute top-0 left-1/2 -translate-x-1/2 w-[2px] h-6 bg-amber-400/80 dark:bg-[#FACC15]/50"
                    />
                    {/* Subtle Anchor Junction Dot */}
                    <div
                      aria-hidden="true"
                      className="absolute top-[20px] left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-[#FACC15] border border-[#0F172A] dark:border-slate-900"
                    />

                    {renderDiagramSubtree(child, depth + 1)}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  // Recursive Compact Outline Tree Renderer (Classic File/Data Tree Connectors)
  const renderOutlineSubtree = (
    node: VisualTreeNode<T>,
    depth: number,
    isLastSibling: boolean
  ) => {
    const hasChildren = node.children.length > 0;
    const expanded = isExpanded(node.id);

    return (
      <div key={node.id} className="relative">
        {depth > 0 && (
          <>
            {/* Vertical Spine */}
            <div
              aria-hidden="true"
              className={`absolute -left-5 top-0 w-[2px] bg-amber-300/80 dark:bg-slate-700 ${
                isLastSibling ? 'h-6' : 'bottom-0'
              }`}
            />
            {/* Horizontal Elbow Branch */}
            <div
              aria-hidden="true"
              className="absolute -left-5 top-6 w-5 h-[2px] bg-amber-300/80 dark:bg-slate-700"
            />
          </>
        )}

        <div className="pb-2.5">{renderNodeCard(node, true)}</div>

        {hasChildren && expanded && (
          <div className="pl-8 sm:pl-10 relative">
            {node.children.map((child, idx) =>
              renderOutlineSubtree(child, depth + 1, idx === node.children.length - 1)
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      {/* Interactive Data Tree Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-3">
        {/* Search + Live Node Count */}
        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto min-w-0">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={searchPlaceholder}
              className="pl-8 pr-3 py-1.5 w-full text-xs bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
            />
          </div>

          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            <span>{stats.count} nodes</span>
            <span aria-hidden="true"> · </span>
            <span>Depth {stats.maxDepth}</span>
            {search.trim() && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-bold text-amber-700 dark:text-[#FACC15]">
                  {matched.size} matched
                </span>
              </>
            )}
          </div>
        </div>

        {/* Layout, Expand/Collapse & Zoom Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented Layout Control */}
          <div className="inline-flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setLayout('outline')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                layout === 'outline'
                  ? 'bg-[#0F172A] text-[#FACC15]'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              Outline View
            </button>
            <button
              type="button"
              onClick={() => setLayout('diagram')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                layout === 'diagram'
                  ? 'bg-[#0F172A] text-[#FACC15]'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              Tree Diagram
            </button>
          </div>

          {/* Expand / Collapse All */}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={handleExpandAll}
              title="Expand all branches"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl cursor-pointer whitespace-nowrap"
            >
              <ChevronsUpDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Expand</span>
            </button>
            <button
              type="button"
              onClick={handleCollapseAll}
              title="Collapse sub-branches"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl cursor-pointer whitespace-nowrap"
            >
              <ChevronsDownUp className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Fold</span>
            </button>
          </div>

          {/* Zoom Controls (Diagram Mode) */}
          {layout === 'diagram' && (
            <div className="inline-flex items-center gap-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-1.5 py-0.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(60, z - 10))}
                aria-label="Zoom out"
                className="p-1 text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="text-[11px] font-mono tabular-nums font-bold text-slate-700 dark:text-slate-200 w-9 text-center">
                {zoom}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(125, z + 10))}
                aria-label="Zoom in"
                className="p-1 text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
              >
                <Plus className="w-3 h-3" />
              </button>
              {zoom !== 100 && (
                <button
                  type="button"
                  onClick={() => setZoom(100)}
                  title="Reset zoom"
                  className="p-1 text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Optional Legend Strip */}
      {legendItems && legendItems.length > 0 && (
        <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {legendItems.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5 font-medium">
                <span className={`w-2.5 h-2.5 rounded-xs ${item.colorClass}`} />
                {item.label}
              </span>
            ))}
          </div>
          {legendHint ? (
            <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
              {legendHint}
            </span>
          ) : layout === 'diagram' ? (
            <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
              Use the ← → arrows on any box to change its order on the live website · Drag empty
              space to move around
            </span>
          ) : (
            <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
              Use the ↑ ↓ arrows on any row to change its order on the live website
            </span>
          )}
        </div>
      )}

      {/* Tree Canvas */}
      {roots.length === 0 ? (
        <div className="p-12 text-center space-y-3">
          <p className="text-sm font-bold text-[#0F172A] dark:text-white">{emptyTitle}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {emptyDescription}
          </p>
          {emptyAction && <div className="pt-1">{emptyAction}</div>}
        </div>
      ) : layout === 'diagram' ? (
        <div
          ref={scrollRef}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={endCanvasDrag}
          onMouseLeave={endCanvasDrag}
          className={`overflow-auto min-h-[420px] max-h-[72vh] p-6 sm:p-10 select-none bg-[#FFFDF7] dark:bg-slate-950 ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          style={{
            backgroundImage:
              'radial-gradient(rgba(148, 163, 184, 0.28) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        >
          <div
            className="inline-flex items-start justify-center gap-10 min-w-full origin-top transition-transform duration-150"
            style={{
              transform: `scale(${zoom / 100})`,
              transformOrigin: 'top center',
            }}
          >
            {roots.map((root) => renderDiagramSubtree(root, 0))}
          </div>
        </div>
      ) : (
        <div className="p-4 sm:p-6 bg-[#FFFDF7] dark:bg-slate-950 max-h-[72vh] overflow-y-auto space-y-4">
          {roots.map((root, idx) => renderOutlineSubtree(root, 0, idx === roots.length - 1))}
        </div>
      )}
    </div>
  );
}
