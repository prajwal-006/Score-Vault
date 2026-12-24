import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ComingSoonState } from './ComingSoonState';
import {
  ArrowRight,
  ArrowUpRight,
  Clock,
  Compass,
  GitBranch,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { SOFT_EASE, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import {
  buildSubExamSearchIndex,
  formatRecentSearchAge,
  isRecentSearchLive,
  loadRecentSubExamSearches,
  pruneStaleRecentSubExamSearches,
  rankSubExamSuggestions,
  removeRecentSubExamSearch,
  saveRecentSubExamSearch,
  type RecentSubExamSearch,
  type SubExamSearchEntry,
} from '../lib/subExamSearch';
import type { UpscTreeNode } from '../types/platform';

interface QuickSubExamSearchProps {
  upscNodes: UpscTreeNode[];
  onSelectSubExam: (entry: SubExamSearchEntry) => void;
  /** Allows external shortcut (Ctrl+K / Cmd+K) to focus the top search bar */
  focusSignal?: number;
}

function renderHighlightedText(text: string, query: string) {
  const clean = query.trim();
  if (!clean) return text;
  const tokens = clean
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (tokens.length === 0) return text;

  const regex = new RegExp(`(${tokens.join('|')})`, 'ig');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={idx}
        className="bg-[#FEF08A] dark:bg-[#FACC15]/25 text-[#0F172A] dark:text-[#FACC15] rounded-xs px-0.5 font-bold"
      >
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

/**
 * Top Live Search Spotlight (visible strictly from Page 2 onward).
 * - Indexes ONLY live, published exams, sub-exams, and tests synced from Google Sheets
 * - Hides empty/removed items automatically (including pruning stale recent searches)
 * - Rotating live placeholder hints & typo-tolerant matching
 */
export function QuickSubExamSearch({
  upscNodes,
  onSelectSubExam,
  focusSignal = 0,
}: QuickSubExamSearchProps) {
  const [open, setOpen] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [hintIndex, setHintIndex] = useState(0);
  const [recentSearches, setRecentSearches] = useState<RecentSubExamSearch[]>(() =>
    loadRecentSubExamSearches()
  );

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const subExams = useMemo(() => buildSubExamSearchIndex(upscNodes), [upscNodes]);

  const subExamById = useMemo(
    () => new Map(subExams.map((entry) => [entry.id, entry])),
    [subExams]
  );

  const rankedHits = useMemo(
    () => rankSubExamSuggestions(subExams, queryText, 7),
    [subExams, queryText]
  );

  const isFuzzyMode = rankedHits.length > 0 && rankedHits[0].isFuzzyFallback;

  // Quick suggestion items derived from available sub-exams
  const quickSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const picks: SubExamSearchEntry[] = [];
    for (const item of subExams) {
      const label = (item.shortCode || item.title).trim();
      const key = label.toLowerCase();
      if (!label || seen.has(key)) continue;
      seen.add(key);
      picks.push(item);
      if (picks.length >= 4) break;
    }
    return picks;
  }, [subExams]);

  // Only show saved recent searches that STILL exist by exact ID (or exact title/code) in the live website catalog
  const liveRecentSearches = useMemo(
    () => recentSearches.filter((r) => isRecentSearchLive(r, subExams, subExamById)),
    [recentSearches, subExamById, subExams]
  );

  // Immediately prune removed/deleted/unpublished exams from localStorage once catalog data is loaded
  useEffect(() => {
    if (upscNodes.length === 0) return;
    const pruned = pruneStaleRecentSubExamSearches(subExams);
    if (pruned.length !== recentSearches.length) {
      setRecentSearches(pruned);
    }
  }, [upscNodes.length, subExams, recentSearches.length]);

  // Rotating dynamic placeholder hints based strictly on live categories and exams
  const dynamicPlaceholder = useMemo(() => {
    if (subExams.length === 0) {
      return 'Search categories or exams...';
    }
    const sample = subExams[hintIndex % subExams.length];
    return `Search (e.g. "${sample.title}")...`;
  }, [subExams, hintIndex]);

  useEffect(() => {
    if (subExams.length <= 1 || open || queryText.trim().length > 0) return;
    const timer = window.setInterval(() => {
      setHintIndex((prev) => (prev + 1) % Math.min(subExams.length, 6));
    }, 3600);
    return () => window.clearInterval(timer);
  }, [subExams.length, open, queryText]);

  // Refresh 7-day history whenever panel opens and prune any expired or removed exams
  useEffect(() => {
    if (open) {
      setRecentSearches(
        upscNodes.length > 0
          ? pruneStaleRecentSubExamSearches(subExams)
          : loadRecentSubExamSearches()
      );
    }
  }, [open, upscNodes.length, subExams]);

  // Respond to external Ctrl+K / Cmd+K focus trigger
  useEffect(() => {
    if (focusSignal <= 0) return;
    setOpen(true);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
  }, [focusSignal]);

  // Close on click outside or Escape
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [queryText, open]);

  const commitSubExamSelection = (entry: SubExamSearchEntry, typedOverride?: string) => {
    const saved = saveRecentSubExamSearch({
      query: (typedOverride ?? queryText).trim() || entry.title,
      subExamId: entry.id,
      subExamTitle: entry.title,
      parentTrail: entry.parentTrail,
    });
    setRecentSearches(saved);
    setQueryText('');
    setOpen(false);
    inputRef.current?.blur();
    onSelectSubExam(entry);
  };

  const handleRecentClick = (recent: RecentSubExamSearch) => {
    const directMatch = recent.subExamId ? subExamById.get(recent.subExamId) : undefined;
    if (directMatch) {
      commitSubExamSelection(directMatch, recent.query);
      return;
    }
    if (!recent.subExamId) {
      const q = recent.query.trim().toLowerCase();
      const exactMatch = subExams.find(
        (entry) =>
          entry.title.trim().toLowerCase() === q ||
          (entry.shortCode && entry.shortCode.trim().toLowerCase() === q)
      );
      if (exactMatch) {
        commitSubExamSelection(exactMatch, recent.query);
        return;
      }
    }
    // Exam no longer exists on the website — remove it immediately instead of showing or opening another exam
    setRecentSearches(removeRecentSubExamSearch(recent.id));
  };

  const handleRemoveRecent = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    setRecentSearches(removeRecentSubExamSearch(id));
  };

  const handleTriggerBestMatch = () => {
    if (rankedHits[activeIndex]) {
      commitSubExamSelection(rankedHits[activeIndex].entry);
    } else if (rankedHits[0]) {
      commitSubExamSelection(rankedHits[0].entry);
    } else if (!queryText.trim()) {
      setOpen(true);
      inputRef.current?.focus();
    }
    // Never save unmatched / non-existent exams into recent searches
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((prev) => (rankedHits.length > 0 ? (prev + 1) % rankedHits.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setActiveIndex((prev) =>
        rankedHits.length > 0 ? (prev - 1 + rankedHits.length) % rankedHits.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleTriggerBestMatch();
    }
  };

  // Inline quick-jump buttons shown directly beneath the big bar when dropdown is closed
  const inlineQuickButtons = useMemo(() => {
    const usedIds = new Set<string>();
    const recentItems = liveRecentSearches
      .map((r) => {
        const match = r.subExamId ? subExamById.get(r.subExamId) : undefined;
        if (match) usedIds.add(match.id);
        return { kind: 'recent' as const, recent: r, entry: match };
      });
    const suggestedItems = quickSuggestions
      .filter((s) => !usedIds.has(s.id))
      .slice(0, Math.max(2, 4 - recentItems.length))
      .map((entry) => ({ kind: 'suggest' as const, entry }));
    return { recentItems, suggestedItems };
  }, [liveRecentSearches, subExamById, quickSuggestions]);

  return (
    <div
      className="w-full bg-[var(--sv-surface-soft)]/55 dark:bg-[#070E1F]/70 backdrop-blur-md border-b border-[var(--sv-border)]/80 dark:border-[#38BDF8]/15"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-3.5">
        <div ref={wrapperRef} className="relative">
          {/* Big Architectural Command Search Surface with Animated Soft-Sage Focus Halo */}
          <div className="relative">
            <motion.div
              aria-hidden="true"
              initial={false}
              animate={
                open
                  ? { opacity: 1, scale: 1 }
                  : { opacity: 0, scale: 0.985 }
              }
              transition={{ duration: 0.22, ease: SOFT_EASE }}
              className="pointer-events-none absolute -inset-[5px] rounded-[20px] border-2 border-[#6E9C87]/55 dark:border-emerald-400/45 bg-[#6E9C87]/10 dark:bg-emerald-500/8 will-change-transform"
            />
            <div
              className={`relative rounded-2xl bg-[var(--sv-surface)] dark:bg-[#0F1A33] border transition-colors duration-150 overflow-hidden ${
                open
                  ? 'border-[#0F766E] dark:border-[#38BDF8]/80 shadow-xl'
                  : 'border-[var(--sv-border)] dark:border-[#38BDF8]/22 hover:border-[#0F766E]/70 dark:hover:border-[#38BDF8]/55 shadow-sm'
              }`}
            >
              {/* Signature Teal / Sapphire Accent Top Hairline */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#0F766E] dark:via-[#38BDF8] to-transparent opacity-85"
              />

            <div className="flex items-center gap-3 px-3 sm:px-3.5 h-14 sm:h-[60px]">
              {/* Tactile Theme-Matched Search Emblem */}
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0F766E] to-[#0D9488] dark:from-[#FACC15] dark:to-amber-400 text-white dark:text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs">
                <Search className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
              </div>

              {/* Big Input Field */}
              <input
                ref={inputRef}
                type="text"
                value={queryText}
                onFocus={() => setOpen(true)}
                onChange={(e) => {
                  setQueryText(e.target.value);
                  if (!open) setOpen(true);
                }}
                onKeyDown={handleInputKeyDown}
                placeholder={dynamicPlaceholder}
                aria-label="Quick search categories and exams"
                className="flex-1 min-w-0 h-full bg-transparent text-sm sm:text-base font-semibold text-[#0F172A] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 placeholder:font-medium focus:outline-none"
              />

              {/* Right Controls: Clear / Live Match Count / Keycap / Go Button */}
              <div className="flex items-center gap-2 shrink-0">
                {queryText ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setQueryText('');
                        inputRef.current?.focus();
                      }}
                      aria-label="Clear search"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTriggerBestMatch();
                      }}
                      className="h-9 px-3.5 sm:px-4 inline-flex items-center gap-1.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap shadow-xs"
                    >
                      <span>Open</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <>
                    <span className="hidden sm:inline font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap">
                      {subExams.length} available
                    </span>
                    <kbd className="hidden md:inline-flex items-center px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      ⌘K
                    </kbd>
                  </>
                )}
              </div>
            </div>
            </div>
          </div>

          {/* Instant 1-Click Quick-Jump Strip (Recent 7-Day Memory + Suggested Sub-Exams) */}
          {!open &&
            (inlineQuickButtons.recentItems.length > 0 ||
              inlineQuickButtons.suggestedItems.length > 0) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 px-1">
                {inlineQuickButtons.recentItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-0.5">
                      <Clock className="w-3 h-3 text-[#EAB308]" />
                      Recent:
                    </span>
                    {inlineQuickButtons.recentItems.map(({ recent }) => (
                      <motion.button
                        key={`inline_recent_${recent.id}`}
                        type="button"
                        whileHover={TACTILE_HOVER}
                        whileTap={TACTILE_TAP}
                        onClick={() => handleRecentClick(recent)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FEFCE8] dark:bg-amber-500/10 border border-amber-200/80 dark:border-[#FACC15]/30 hover:border-[#5C8D76] dark:hover:border-emerald-400 text-xs font-bold text-[#0F172A] dark:text-[#FACC15] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span className="max-w-[160px] truncate">
                          {recent.subExamTitle || recent.query}
                        </span>
                      </motion.button>
                    ))}
                  </div>
                )}

                {inlineQuickButtons.recentItems.length > 0 &&
                  inlineQuickButtons.suggestedItems.length > 0 && (
                    <span
                      aria-hidden="true"
                      className="hidden sm:inline text-slate-300 dark:text-slate-700"
                    >
                      |
                    </span>
                  )}

                {inlineQuickButtons.suggestedItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-0.5">
                      <Sparkles className="w-3 h-3 text-[#6E9C87]" />
                      Try:
                    </span>
                    {inlineQuickButtons.suggestedItems.map(({ entry }) => (
                      <motion.button
                        key={`inline_sug_${entry.id}`}
                        type="button"
                        whileHover={TACTILE_HOVER}
                        whileTap={TACTILE_TAP}
                        onClick={() => commitSubExamSelection(entry, entry.title)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#5C8D76] dark:hover:border-emerald-400 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-[#0F172A] dark:hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span className="max-w-[170px] truncate">{entry.title}</span>
                        <ArrowUpRight className="w-3 h-3 text-slate-400 shrink-0" />
                      </motion.button>
                    ))}
                  </div>
                )}
              </div>
            )}

          {/* Spacious Floating Suggestion Command Panel with 30ms Staggered Exam Results */}
          <AnimatePresence>
            {open && (
              <motion.div
                key="search-dropdown-panel"
                role="dialog"
                aria-label="Search live categories and exams"
                initial={{ opacity: 0, y: -6, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.99 }}
                transition={{ duration: 0.18, ease: SOFT_EASE }}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="absolute left-0 right-0 top-full mt-2 rounded-2xl border border-[var(--sv-border)] dark:border-[#38BDF8]/30 bg-[var(--sv-surface)] dark:bg-[#0F1A33] shadow-2xl overflow-hidden z-50 divide-y divide-[var(--sv-border)]/60 dark:divide-slate-800/90"
              >
              {/* 1. Recent Searches (Last 2 remembered for 7 days, only if still live on site) */}
              {!queryText.trim() && liveRecentSearches.length > 0 && (
                <div className="p-3.5 space-y-2 bg-slate-50/70 dark:bg-slate-900/60">
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      <Clock className="w-3.5 h-3.5 text-[#EAB308]" />
                      Recent Searches
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                      Last 2 · Saved 7 days
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {liveRecentSearches.map((recent) => (
                      <div
                        key={recent.id}
                        role="button"
                        tabIndex={0}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRecentClick(recent);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleRecentClick(recent);
                          }
                        }}
                        className="group w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Clock className="w-4 h-4 text-slate-400 group-hover:text-[#EAB308] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                              {recent.subExamTitle || recent.query}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {recent.parentTrail ? `${recent.parentTrail} · ` : ''}
                              {formatRecentSearchAge(recent.timestamp)}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={(e) => handleRemoveRecent(e, recent.id)}
                          aria-label={`Remove ${recent.query} from recent searches`}
                          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Quick Suggestions Grid (when query is empty) */}
              {!queryText.trim() && quickSuggestions.length > 0 && (
                <div className="px-3.5 py-3 space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      <Sparkles className="w-3.5 h-3.5 text-[#EAB308]" />
                      Available Now
                    </span>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      Live from Sheet
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {quickSuggestions.map((item) => (
                      <button
                        key={`qs_${item.id}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          commitSubExamSelection(item, item.title);
                        }}
                        className="text-left px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 hover:bg-[#FEFCE8] dark:hover:bg-slate-800 hover:border-[#EAB308]/70 transition-colors cursor-pointer group flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white group-hover:text-amber-800 dark:group-hover:text-[#FACC15] truncate">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.parentTrail}
                          </p>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-[#0F172A] dark:group-hover:text-[#FACC15] shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Sub-Exam Matches */}
              <div className="max-h-[44vh] overflow-y-auto p-2.5 space-y-1">
                <div className="px-2 py-1 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {!queryText.trim()
                      ? 'Browse Available'
                      : isFuzzyMode
                      ? 'Did you mean?'
                      : `Matches (${rankedHits.length})`}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                    {subExams.length} live
                  </span>
                </div>

                {rankedHits.length === 0 ? (
                  subExams.length === 0 ? (
                    <div className="p-4">
                      <ComingSoonState compact label="Exam Catalog" />
                    </div>
                  ) : (
                    <div className="px-4 py-8 text-center space-y-1.5">
                      <Compass className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto" />
                      <p className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300">
                        {`No match for "${queryText.trim()}"`}
                      </p>
                    </div>
                  )
                ) : (
                  rankedHits.map(({ entry }, idx) => {
                    const isSelected = idx === activeIndex;
                    return (
                      <motion.button
                        key={`${entry.id}-${queryText}`}
                        type="button"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18, delay: idx * 0.03, ease: SOFT_EASE }}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          commitSubExamSelection(entry);
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#F0F7F4] dark:bg-slate-800 border border-[#6E9C87]/60 dark:border-emerald-400/50'
                            : 'bg-transparent border border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                              isSelected
                                ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A]'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {entry.kind === 'category' ? (
                              <Compass className="w-4 h-4" />
                            ) : (
                              <GitBranch className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {renderHighlightedText(entry.title, queryText)}
                            </p>
                            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                              <span className="shrink-0 font-semibold text-slate-600 dark:text-slate-300">
                                {entry.kind === 'category' ? 'Category' : 'Exam'}
                              </span>
                              {entry.kind !== 'category' && entry.parentTrail && entry.parentTrail !== 'Exam' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">
                                    {renderHighlightedText(entry.parentTrail, queryText)}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <ArrowUpRight
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            isSelected
                              ? 'text-[#0F172A] dark:text-[#FACC15] translate-x-0.5 -translate-y-0.5'
                              : 'text-slate-400'
                          }`}
                        />
                      </motion.button>
                    );
                  })
                )}
              </div>

              {/* Footer Keyboard Guide */}
              <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>↑ ↓ navigate · Enter to open</span>
                <span className="font-mono">Esc to close</span>
              </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
