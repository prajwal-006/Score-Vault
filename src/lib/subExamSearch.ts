import { UPSC_BOARD_ID } from './upscTreeService';
import { extractTestExtendedMeta, resolveTestDisplayState } from './testDisplayState';
import type { UpscTreeNode } from '../types/platform';

export const RECENT_SUBEXAM_SEARCH_KEY = 'sv_recent_subexam_searches_v1';
export const MAX_RECENT_SUBEXAM_SEARCHES = 2;
export const RECENT_SEARCH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days (1 full week)

export interface SubExamSearchEntry {
  id: string;
  source: 'tree';
  kind: 'category' | 'exam' | 'sub_exam';
  title: string;
  shortCode: string;
  description: string;
  parentTrail: string;
  rootExamTitle: string;
  testCount: number;
  subTrackCount: number;
  /** Full ancestor path starting at the top-level category/exam node down to this entry */
  ancestorPathIds: string[];
  /** Searchable normalized text for instant token matching */
  searchText: string;
}

export interface RecentSubExamSearch {
  id: string;
  query: string;
  subExamId?: string;
  subExamTitle?: string;
  parentTrail?: string;
  timestamp: number;
}

export interface RankedSubExamHit {
  entry: SubExamSearchEntry;
  score: number;
  isFuzzyFallback: boolean;
}

/**
 * Loads up to the last 2 searches saved within the past 7 days (1 full week).
 * Automatically prunes entries older than 7 days.
 */
export function loadRecentSubExamSearches(): RecentSubExamSearch[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SUBEXAM_SEARCH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - RECENT_SEARCH_TTL_MS;
    const valid = parsed
      .filter((item): item is RecentSubExamSearch => {
        if (!item || typeof item !== 'object') return false;
        const candidate = item as Partial<RecentSubExamSearch>;
        return (
          typeof candidate.id === 'string' &&
          typeof candidate.query === 'string' &&
          candidate.query.trim().length > 0 &&
          typeof candidate.timestamp === 'number' &&
          Number.isFinite(candidate.timestamp) &&
          candidate.timestamp >= cutoff
        );
      })
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, MAX_RECENT_SUBEXAM_SEARCHES);

    if (valid.length !== parsed.length) {
      window.localStorage.setItem(RECENT_SUBEXAM_SEARCH_KEY, JSON.stringify(valid));
    }
    return valid;
  } catch {
    return [];
  }
}

/**
 * Persists a search in localStorage, remembering strictly the last 2 searches for 7 days.
 */
export function saveRecentSubExamSearch(input: {
  query: string;
  subExamId?: string;
  subExamTitle?: string;
  parentTrail?: string;
}): RecentSubExamSearch[] {
  const cleanQuery = input.query.trim().slice(0, 80);
  if (!cleanQuery) return loadRecentSubExamSearches();

  const existing = loadRecentSubExamSearches();
  const normalizedKey = (input.subExamId || cleanQuery).toLowerCase();
  const filtered = existing.filter(
    (item) =>
      (item.subExamId || item.query).toLowerCase() !== normalizedKey &&
      item.query.toLowerCase() !== cleanQuery.toLowerCase()
  );

  const next: RecentSubExamSearch[] = [
    {
      id: `rs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      query: cleanQuery,
      subExamId: input.subExamId,
      subExamTitle: input.subExamTitle,
      parentTrail: input.parentTrail,
      timestamp: Date.now(),
    },
    ...filtered,
  ].slice(0, MAX_RECENT_SUBEXAM_SEARCHES);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_SUBEXAM_SEARCH_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function removeRecentSubExamSearch(id: string): RecentSubExamSearch[] {
  const next = loadRecentSubExamSearches().filter((item) => item.id !== id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_SUBEXAM_SEARCH_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

/**
 * Checks whether a saved recent search still points to a real, live catalog entry.
 * If subExamId is stored, it MUST still exist by exact ID (never falls back to another exam).
 */
export function isRecentSearchLive(
  recent: RecentSubExamSearch,
  entries: SubExamSearchEntry[],
  entryById: Map<string, SubExamSearchEntry>
): boolean {
  if (recent.subExamId) {
    return entryById.has(recent.subExamId);
  }
  const q = recent.query.trim().toLowerCase();
  if (!q) return false;
  return entries.some(
    (entry) =>
      entry.title.trim().toLowerCase() === q ||
      (entry.shortCode && entry.shortCode.trim().toLowerCase() === q)
  );
}

/**
 * Removes any saved recent searches whose exams/sub-exams/tests are no longer
 * live on the website, persisting the cleaned list back to localStorage.
 */
export function pruneStaleRecentSubExamSearches(
  entries: SubExamSearchEntry[]
): RecentSubExamSearch[] {
  const existing = loadRecentSubExamSearches();
  if (existing.length === 0) return existing;
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const kept = existing.filter((r) => isRecentSearchLive(r, entries, entryById));
  if (kept.length !== existing.length && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_SUBEXAM_SEARCH_KEY, JSON.stringify(kept));
    } catch {
      // Ignore storage errors
    }
  }
  return kept;
}

export function formatRecentSearchAge(timestamp: number): string {
  const diffMs = Math.max(0, Date.now() - timestamp);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.min(7, Math.floor(hrs / 24));
  return `${days}d ago`;
}

const EXCLUDED_SECTION_TAGS = new Set([
  'SHEET_CONFIG',
  'HUB_BUTTON',
  'ACTIVE_RECALL',
  'ACTIVE_RECALL_NODE',
]);

function isVisibleCatalogNode(node: UpscTreeNode): boolean {
  if (node.isPublished === false) return false;
  if (!node.title?.trim()) return false;
  if (node.sectionTag && EXCLUDED_SECTION_TAGS.has(node.sectionTag)) return false;
  if (node.parentId === 'active_recall_vault' || node.parentId === 'hub_buttons_root') return false;
  if (node.nodeType === 'test') {
    const qLen = Array.isArray(node.questions) ? node.questions.length : 0;
    const mainsLen = Array.isArray(node.mainsPrompts) ? node.mainsPrompts.length : 0;
    if (qLen === 0 && mainsLen === 0) return false;
    const meta = extractTestExtendedMeta(node);
    const display = resolveTestDisplayState({
      isPublished: node.isPublished,
      unlockDate: meta.unlockDate,
    });
    return display.state !== 'hidden';
  }
  return true;
}

const SUBSECTION_OR_PART_PATTERN =
  /\b(prelims?|preliminary|mains?|main exam|tier[\s-]*(?:1|2|3|i|ii|iii)|phase[\s-]*(?:1|2|3|i|ii|iii)|full[\s-]*length|full[\s-]*test|sectional|topic[\s-]*wise|subject[\s-]*wise|chapter[\s-]*test|mini[\s-]*mock|live[\s-]*test|mock[\s-]*test|pyqs?|previous[\s-]*year|paper[\s-]*(?:1|2|3|4|i|ii|iii|iv)|gs[\s-]*(?:1|2|3|4)|csat|essay|interview|test\s+\d+)\b/i;

export function isSubsectionOrPartTitle(title: string): boolean {
  const clean = title.trim();
  if (!clean) return true;
  return SUBSECTION_OR_PART_PATTERN.test(clean);
}

/**
 * Builds a search index strictly from live, published top-level Categories
 * (e.g., Banking, UPSC) and Exams / Sub-Exams (e.g., SBI Clerk, IBPS Clerk, IBPS PO).
 * Individual tests and subsections/stages (Prelims, Mains, Full Length, Sectional, PYQ)
 * are strictly excluded.
 */
export function buildSubExamSearchIndex(
  upscNodes: UpscTreeNode[]
): SubExamSearchEntry[] {
  const rawNodesById = new Map(upscNodes.map((n) => [n.id, n]));
  const publishedNodes = upscNodes.filter(isVisibleCatalogNode);
  const nodesById = new Map(publishedNodes.map((n) => [n.id, n]));

  // Verify every ancestor in the RAW tree is still present & published (prevents orphaned/hidden children leaking into search)
  const hasVisibleAncestorChain = (node: UpscTreeNode): boolean => {
    const seen = new Set<string>();
    let parentId = node.parentId;
    while (parentId && parentId !== UPSC_BOARD_ID) {
      if (seen.has(parentId)) return false;
      seen.add(parentId);
      const rawParent = rawNodesById.get(parentId);
      if (!rawParent) return false;
      if (rawParent.nodeType === 'board') return rawParent.isPublished !== false;
      if (!isVisibleCatalogNode(rawParent)) return false;
      parentId = rawParent.parentId;
    }
    return true;
  };

  const visibleNodes = publishedNodes.filter(hasVisibleAncestorChain);
  const visibleNodesById = new Map(visibleNodes.map((n) => [n.id, n]));
  const childrenByParent = new Map<string, UpscTreeNode[]>();

  for (const node of visibleNodes) {
    if (node.nodeType === 'board') continue;
    const arr = childrenByParent.get(node.parentId) || [];
    arr.push(node);
    childrenByParent.set(node.parentId, arr);
  }

  const countTestsUnder = (nodeId: string): number => {
    const seen = new Set<string>();
    const queue = [nodeId];
    let total = 0;
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const kids = childrenByParent.get(id) || [];
      for (const kid of kids) {
        if (kid.nodeType === 'test') total += 1;
        else queue.push(kid.id);
      }
    }
    return total;
  };

  const countSubTracks = (nodeId: string): number =>
    (childrenByParent.get(nodeId) || []).filter(
      (k) =>
        (k.nodeType === 'sub_exam' || k.nodeType === 'exam') &&
        !isSubsectionOrPartTitle(k.title) &&
        countTestsUnder(k.id) > 0
    ).length;

  const isTopLevelMainExam = (node: UpscTreeNode): boolean =>
    node.nodeType === 'exam' &&
    (!node.parentId ||
      node.parentId === UPSC_BOARD_ID ||
      rawNodesById.get(node.parentId)?.nodeType === 'board');

  const buildAncestorChain = (node: UpscTreeNode): UpscTreeNode[] => {
    const chain: UpscTreeNode[] = [];
    const seen = new Set<string>();
    let cursor: UpscTreeNode | undefined = node;
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      if (cursor.nodeType === 'board') break;
      chain.unshift(cursor);
      if (!cursor.parentId || cursor.parentId === UPSC_BOARD_ID) break;
      cursor = visibleNodesById.get(cursor.parentId) || nodesById.get(cursor.parentId);
    }
    return chain;
  };

  const entries: SubExamSearchEntry[] = [];
  const seenKeys = new Set<string>();

  for (const node of visibleNodes) {
    // Strictly exclude boards, category divisions (Full Length/Sectional/PYQ), and individual tests
    if (
      node.nodeType === 'board' ||
      node.nodeType === 'category' ||
      node.nodeType === 'test'
    ) {
      continue;
    }

    const title = node.title.trim();
    if (!title || isSubsectionOrPartTitle(title)) continue;

    const isTopCategory = isTopLevelMainExam(node);
    const isSubExamNode =
      node.nodeType === 'sub_exam' ||
      (node.nodeType === 'exam' && Boolean(node.parentId && nodesById.has(node.parentId)));

    if (!isTopCategory && !isSubExamNode) continue;

    const testCount = countTestsUnder(node.id);
    if (testCount <= 0) continue;

    const chain = buildAncestorChain(node);
    const cleanParents = chain
      .slice(0, -1)
      .filter((p) => p.nodeType !== 'category' && !isSubsectionOrPartTitle(p.title));
    const parentTrail = isTopCategory
      ? 'Category'
      : cleanParents.map((p) => p.title.trim()).join(' › ') || 'Exam';
    const rootExamTitle = cleanParents[0]?.title.trim() || title;
    const shortCode = (node.shortCode || '').trim();
    const cleanDescription = '';

    const kind: 'category' | 'exam' | 'sub_exam' = isTopCategory ? 'category' : 'exam';
    const dedupeKey = `${kind}::${rootExamTitle.toLowerCase()}::${title.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    entries.push({
      id: node.id,
      source: 'tree',
      kind,
      title,
      shortCode,
      description: cleanDescription,
      parentTrail,
      rootExamTitle,
      testCount,
      subTrackCount: countSubTracks(node.id),
      ancestorPathIds: chain.map((c) => c.id),
      searchText: `${title} ${shortCode} ${isTopCategory ? '' : parentTrail}`.toLowerCase(),
    });
  }

  const kindRank = (k: SubExamSearchEntry['kind']) => (k === 'exam' || k === 'sub_exam' ? 0 : 1);

  return entries.sort(
    (a, b) =>
      kindRank(a.kind) - kindRank(b.kind) ||
      b.testCount - a.testCount ||
      b.subTrackCount - a.subTrackCount ||
      a.title.localeCompare(b.title)
  );
}

/**
 * Lightweight bounded Levenshtein distance for typo-tolerant "Did you mean" suggestions.
 */
function boundedEditDistance(a: string, b: string, maxDist = 2): number {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const m = a.length;
  const n = b.length;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

/**
 * Ranks sub-exams for instant autocomplete suggestions with multi-token + acronym + fuzzy fallback.
 */
export function rankSubExamSuggestions(
  entries: SubExamSearchEntry[],
  rawQuery: string,
  maxResults = 7
): RankedSubExamHit[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return entries.slice(0, maxResults).map((entry, idx) => ({
      entry,
      score: 100 - idx,
      isFuzzyFallback: false,
    }));
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const directHits: RankedSubExamHit[] = [];

  for (const entry of entries) {
    const titleLower = entry.title.toLowerCase();
    const codeLower = entry.shortCode.toLowerCase();
    const parentLower = entry.parentTrail.toLowerCase();
    const titleWords = titleLower.split(/[\s/\-()]+/).filter(Boolean);
    const acronym = titleWords.map((w) => w[0]).join('');

    let score = 0;
    let allTokensMatch = true;

    for (const token of tokens) {
      if (titleLower === token || codeLower === token) {
        score += 120;
      } else if (titleLower.startsWith(token)) {
        score += 95;
      } else if (codeLower && codeLower.startsWith(token)) {
        score += 88;
      } else if (titleWords.some((w) => w.startsWith(token))) {
        score += 75;
      } else if (acronym.startsWith(token) && token.length >= 2) {
        score += 68;
      } else if (titleLower.includes(token)) {
        score += 55;
      } else if (parentLower.includes(token)) {
        score += 38;
      } else if (entry.searchText.includes(token)) {
        score += 24;
      } else {
        allTokensMatch = false;
        break;
      }
    }

    if (allTokensMatch && score > 0) {
      score += Math.min(12, entry.testCount);
      directHits.push({ entry, score, isFuzzyFallback: false });
    }
  }

  if (directHits.length > 0) {
    return directHits
      .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
      .slice(0, maxResults);
  }

  // Strict typo-tolerant fallback (only genuine close misspellings of live exam titles/codes — never unrelated exams)
  const fuzzyHits: RankedSubExamHit[] = [];
  for (const entry of entries) {
    const words = `${entry.title} ${entry.shortCode}`
      .toLowerCase()
      .split(/[\s/\-()›]+/)
      .filter((w) => w.length >= 4);
    let bestDist = 99;
    for (const token of tokens) {
      if (token.length < 4) continue;
      const allowedDist = token.length >= 6 ? 2 : 1;
      for (const word of words) {
        const d = boundedEditDistance(token, word, allowedDist);
        if (d <= allowedDist && d < bestDist) bestDist = d;
      }
    }
    if (bestDist <= 2) {
      fuzzyHits.push({
        entry,
        score: (3 - bestDist) * 25 + Math.min(10, entry.testCount),
        isFuzzyFallback: true,
      });
    }
  }

  return fuzzyHits
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    .slice(0, maxResults);
}
