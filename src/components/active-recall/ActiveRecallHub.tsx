import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  FolderTree,
  GitBranch,
  Grid3X3,
  Layers,
  Lock,
  Puzzle,
  RotateCcw,
  Shuffle,
  Sparkles,
  TextCursorInput,
} from 'lucide-react';
import {
  ACTIVE_RECALL_ROOT_ID,
  DEFAULT_ACTIVE_RECALL_TREE,
  SEED_ACTIVE_RECALL_GAMES,
} from '../../data/seedActiveRecall';
import {
  loadActiveRecallHistory,
  parseActiveRecallPayload,
  saveActiveRecallPlayRecord,
} from '../../lib/activeRecallService';
import { logStudyNoteDownload } from '../../lib/noteDownloadService';
import {
  computeDailyCommitmentSnapshot,
  computeRecallReviewQueue,
  syncDailyCommitmentToProfile,
} from '../../lib/dailyCommitment';
import {
  collectKnownTreeNodeIds,
  hasTestAccess,
} from '../../lib/accessControl';
import {
  LOCKED_BRANCH_BUTTON_CLASS,
  LOCKED_SECTION_TAB_ACTIVE_CLASS,
  LOCKED_SECTION_TAB_BASE_CLASS,
  LOCKED_SECTION_TAB_INACTIVE_CLASS,
  LOCKED_SECTION_TAB_INDICATOR_CLASS,
} from '../../lib/buttonDesignSystem';
import {
  EXAM_CATEGORY_LABELS,
  inferExamCategoryFromText,
  type ActiveRecallGame,
  type ActiveRecallGameType,
  type ActiveRecallTreeNode,
  type ActiveUserPass,
  type ExamCategory,
  type PassPurchase,
  type UpscTreeNode,
  type UserProfile,
} from '../../types/platform';
import { ClozeRecallGamePlayer } from './ClozeRecallGamePlayer';
import { CrosswordGamePlayer } from './CrosswordGamePlayer';
import { FlashcardsGamePlayer } from './FlashcardsGamePlayer';
import { MatchPairsGamePlayer } from './MatchPairsGamePlayer';
import { PuzzleGamePlayer } from './PuzzleGamePlayer';

interface ActiveRecallHubProps {
  games: ActiveRecallGame[];
  treeNodes?: ActiveRecallTreeNode[];
  rootNodeId?: string;
  hubTitle?: string;
  hubSubtitle?: string;
  upscNodes?: UpscTreeNode[];
  userId?: string | null;
  profile?: UserProfile | null;
  userPasses?: PassPurchase[];
  activeUserPasses?: ActiveUserPass[];
  isAdmin?: boolean;
  initialExamId?: string;
  initialGameId?: string;
  controlledPathIds?: string[];
  onPathChange?: (pathIds: string[]) => void;
  controlledGameId?: string | null;
  onGameChange?: (gameId: string | null) => void;
  embedded?: boolean;
  onBack?: () => void;
  onSelectExam?: (examId?: string) => void;
  onSignIn?: () => void;
  onUnlockPass?: (category: ExamCategory) => void;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

export const GAME_TYPE_META: Record<
  ActiveRecallGameType,
  { label: string; short: string; icon: typeof Grid3X3; accent: string }
> = {
  crossword: {
    label: 'Crosswords',
    short: 'Crossword',
    icon: Grid3X3,
    accent: 'text-amber-700 dark:text-[#FACC15]',
  },
  puzzle: {
    label: 'Puzzles',
    short: 'Puzzle',
    icon: Puzzle,
    accent: 'text-indigo-700 dark:text-indigo-300',
  },
  match_pairs: {
    label: 'Match Pairs',
    short: 'Match Pairs',
    icon: Shuffle,
    accent: 'text-sky-700 dark:text-sky-300',
  },
  flashcards: {
    label: 'Flashcards',
    short: 'Flashcards',
    icon: Layers,
    accent: 'text-emerald-700 dark:text-emerald-300',
  },
  cloze: {
    label: 'Cloze Recall',
    short: 'Cloze',
    icon: TextCursorInput,
    accent: 'text-violet-700 dark:text-violet-300',
  },
};

function inferFallbackNodeId(game: ActiveRecallGame): string {
  if (game.nodeId) return game.nodeId;
  const exam = (game.examId || '').toLowerCase();
  const subject = (game.subject || '').toLowerCase();
  if (exam === 'banking') {
    if (subject.includes('quant') || subject.includes('math')) return 'ar_sec_ibps_quant';
    return 'ar_sec_sbi_banking_awareness';
  }
  if (exam === 'ssc') {
    if (subject.includes('art') || subject.includes('culture') || subject.includes('static')) {
      return 'ar_sec_chsl_static_gk';
    }
    return 'ar_sec_cgl_gs_gk';
  }
  if (exam === 'state_psc' || exam === 'capf') return 'ar_sec_capf_governance';
  if (subject.includes('history') || subject.includes('freedom')) return 'ar_sec_upsc_history';
  if (subject.includes('econ')) return 'ar_sec_upsc_economy';
  if (subject.includes('env') || subject.includes('ecol')) return 'ar_sec_upsc_environment';
  return 'ar_sec_upsc_polity';
}

export const ActiveRecallHub: React.FC<ActiveRecallHubProps> = ({
  games,
  treeNodes = [],
  rootNodeId = ACTIVE_RECALL_ROOT_ID,
  hubTitle = 'Active Recall',
  upscNodes = [],
  userId = null,
  profile = null,
  userPasses = [],
  activeUserPasses = [],
  isAdmin = false,
  initialExamId,
  initialGameId,
  controlledPathIds,
  onPathChange,
  controlledGameId,
  onGameChange,
  embedded = false,
  onBack,
  onSignIn,
  onUnlockPass,
  onNotify,
}) => {
  // Live Firestore Active Recall tree nodes, with built-in starter tree fallback for main root
  const effectiveNodes = useMemo<ActiveRecallTreeNode[]>(() => {
    const visible = treeNodes.filter((n) => isAdmin || n.isPublished !== false);
    if (visible.length > 0) return visible;
    if (rootNodeId === ACTIVE_RECALL_ROOT_ID) return DEFAULT_ACTIVE_RECALL_TREE;
    return [];
  }, [treeNodes, isAdmin, rootNodeId]);

  const effectiveGames = useMemo<ActiveRecallGame[]>(() => {
    const published = games.filter((g) => isAdmin || g.isPublished);
    const source = published.length > 0 ? published : SEED_ACTIVE_RECALL_GAMES;
    return source.map((g) => ({
      ...g,
      nodeId: inferFallbackNodeId(g),
    }));
  }, [games, isAdmin]);

  const [internalPathIds, setInternalPathIds] = useState<string[]>([]);
  const [internalSelectedGameId, setInternalSelectedGameId] = useState<string | null>(
    initialGameId || null
  );
  const [typeFilter, setTypeFilter] = useState<ActiveRecallGameType | 'all'>('all');
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState<boolean>(true);
  const [playHistory, setPlayHistory] = useState(() => loadActiveRecallHistory(userId));

  const selectedGameId =
    controlledGameId !== undefined ? controlledGameId : internalSelectedGameId;
  const setSelectedGameId = (nextId: string | null) => {
    if (onGameChange) {
      onGameChange(nextId);
    } else {
      setInternalSelectedGameId(nextId);
    }
  };

  const launchCooldownRef = useRef(0);
  const handleOpenGame = (game: ActiveRecallGame) => {
    const now = Date.now();
    if (now - launchCooldownRef.current < 650) return;
    launchCooldownRef.current = now;

    if (!userId) {
      onNotify?.('Please sign in first to start this practice drill.');
      onSignIn?.();
      return;
    }

    const { unlocked, category } = getExamAccess(
      `${game.examId} ${pathNodes[0]?.title || game.examTitle}`,
      game
    );
    if (!unlocked) {
      onUnlockPass?.(category);
      return;
    }
    setSelectedGameId(game.id);
  };

  const pathIds = controlledPathIds ?? internalPathIds;
  const setPathIds = (next: string[]) => {
    if (onPathChange) {
      onPathChange(next);
    } else {
      setInternalPathIds(next);
    }
  };

  // Resolve initialExamId into a top-level exam node if passed (e.g. from Progress/Deep link)
  useEffect(() => {
    if (!initialExamId || pathIds.length > 0) return;
    const match = effectiveNodes.find(
      (n) =>
        n.parentId === rootNodeId &&
        (n.id.toLowerCase() === initialExamId.toLowerCase() ||
          n.id.toLowerCase() === `ar_node_${initialExamId.toLowerCase()}` ||
          n.title.toLowerCase().includes(initialExamId.toLowerCase()))
    );
    if (match) {
      setPathIds([match.id]);
    }
  }, [initialExamId, effectiveNodes, rootNodeId]);

  // Reset selected game and section tab when root or path changes externally
  const pathKey = pathIds.join('/');
  useEffect(() => {
    setTypeFilter('all');
    setActiveSectionId(null);
    setSelectedGameId(null);
  }, [rootNodeId, pathKey]);

  const nodesById = useMemo(
    () => new Map(effectiveNodes.map((n) => [n.id, n])),
    [effectiveNodes]
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, ActiveRecallTreeNode[]>();
    effectiveNodes.forEach((n) => {
      const list = map.get(n.parentId) || [];
      list.push(n);
      map.set(n.parentId, list);
    });
    map.forEach((list) =>
      list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
    );
    return map;
  }, [effectiveNodes]);

  const gamesByNodeId = useMemo(() => {
    const map = new Map<string, ActiveRecallGame[]>();
    effectiveGames.forEach((g) => {
      const targetId = g.nodeId || rootNodeId;
      const list = map.get(targetId) || [];
      list.push(g);
      map.set(targetId, list);
    });
    map.forEach((list) =>
      list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title))
    );
    return map;
  }, [effectiveGames, rootNodeId]);

  // Count all playable games nested at any depth beneath a node
  const collectDescendantGames = (nodeId: string): ActiveRecallGame[] => {
    const seen = new Set<string>();
    const queue = [nodeId];
    const collected: ActiveRecallGame[] = [];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const attached = gamesByNodeId.get(id) || [];
      collected.push(...attached);
      const kids = childrenByParent.get(id) || [];
      kids.forEach((k) => queue.push(k.id));
    }
    return collected;
  };

  const pathNodes = useMemo(
    () =>
      pathIds
        .map((id) => nodesById.get(id))
        .filter((n): n is ActiveRecallTreeNode => Boolean(n)),
    [pathIds, nodesById]
  );

  const currentNode = pathNodes.length > 0 ? pathNodes[pathNodes.length - 1] : null;
  const currentParentId = currentNode ? currentNode.id : rootNodeId;
  const childNodes = childrenByParent.get(currentParentId) || [];
  const subExamChildNodes = useMemo(
    () =>
      childNodes.filter(
        (n) =>
          (n.nodeType === 'exam' || n.nodeType === 'sub_exam') &&
          (isAdmin || collectDescendantGames(n.id).length > 0)
      ),
    [childNodes, isAdmin, gamesByNodeId, childrenByParent]
  );
  const sectionChildNodes = useMemo(
    () =>
      childNodes.filter(
        (n) =>
          n.nodeType !== 'exam' &&
          n.nodeType !== 'sub_exam' &&
          (isAdmin || collectDescendantGames(n.id).length > 0)
      ),
    [childNodes, isAdmin, gamesByNodeId, childrenByParent]
  );
  const directGames = currentNode
    ? gamesByNodeId.get(currentNode.id) || []
    : gamesByNodeId.get(rootNodeId) || [];

  const resolvedSectionId = useMemo(() => {
    if (sectionChildNodes.length === 0) return null;
    if (activeSectionId === '__all__' && sectionChildNodes.length > 1) return '__all__';
    if (activeSectionId && sectionChildNodes.some((n) => n.id === activeSectionId)) {
      return activeSectionId;
    }
    return sectionChildNodes[0].id;
  }, [sectionChildNodes, activeSectionId]);

  const activeSectionGames = useMemo(() => {
    if (!resolvedSectionId) return [];
    if (resolvedSectionId === '__all__') {
      const seen = new Set<string>();
      const out: ActiveRecallGame[] = [];
      sectionChildNodes.forEach((sec) => {
        collectDescendantGames(sec.id).forEach((g) => {
          if (!seen.has(g.id)) {
            seen.add(g.id);
            out.push(g);
          }
        });
      });
      return out;
    }
    return collectDescendantGames(resolvedSectionId);
  }, [resolvedSectionId, sectionChildNodes, gamesByNodeId, childrenByParent]);

  const totalSectionGames = useMemo(() => {
    const seen = new Set<string>();
    sectionChildNodes.forEach((sec) => {
      collectDescendantGames(sec.id).forEach((g) => seen.add(g.id));
    });
    return seen.size;
  }, [sectionChildNodes, gamesByNodeId, childrenByParent]);

  const filteredSectionGames = useMemo(() => {
    if (typeFilter === 'all') return activeSectionGames;
    return activeSectionGames.filter((g) => g.gameType === typeFilter);
  }, [activeSectionGames, typeFilter]);

  const filteredDirectGames = useMemo(() => {
    if (typeFilter === 'all') return directGames;
    return directGames.filter((g) => g.gameType === typeFilter);
  }, [directGames, typeFilter]);

  const knownTreeNodeIds = useMemo(() => {
    const set = collectKnownTreeNodeIds(upscNodes);
    effectiveNodes.forEach((n) => {
      const id = (n.id || '').trim().toLowerCase();
      if (id) set.add(id);
    });
    return set;
  }, [upscNodes, effectiveNodes]);

  const getRecallAncestorIds = (startNodeId?: string): string[] => {
    const chain: string[] = [];
    const seen = new Set<string>();
    let cur = startNodeId ? nodesById.get(startNodeId) : undefined;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.push(cur.id);
      cur = nodesById.get(cur.parentId);
    }
    return chain;
  };

  const getExamAccess = (examHint: string, game?: ActiveRecallGame) => {
    const category = inferExamCategoryFromText(examHint);
    if (!userId) return { unlocked: false, category };
    if (isAdmin) return { unlocked: true, category };
    if (game && game.isFree !== false) {
      return { unlocked: true, category };
    }
    const ancestorIds = getRecallAncestorIds(game?.nodeId);
    const hasScopedPass =
      Boolean(userId) &&
      hasTestAccess(
        activeUserPasses,
        {
          id: game?.id,
          examId: game?.nodeId || game?.examId,
          ancestorExamIds: [game?.nodeId || '', game?.examId || '', ...ancestorIds].filter(Boolean),
          category,
          title: game?.title || examHint,
          isFree: game ? game.isFree !== false : undefined,
        },
        Date.now(),
        undefined,
        undefined,
        knownTreeNodeIds
      );
    return { unlocked: hasScopedPass, category };
  };

  const activeGame = useMemo(
    () => (selectedGameId ? effectiveGames.find((g) => g.id === selectedGameId) || null : null),
    [effectiveGames, selectedGameId]
  );

  const activePayload = useMemo(
    () => (activeGame ? parseActiveRecallPayload(activeGame) : null),
    [activeGame]
  );

  const bestScoreByGameId = useMemo(() => {
    const map = new Map<string, number>();
    playHistory.forEach((rec) => {
      const prev = map.get(rec.gameId) ?? 0;
      if (rec.scorePct > prev) map.set(rec.gameId, rec.scorePct);
    });
    return map;
  }, [playHistory]);

  const scopedGames = useMemo(
    () => collectDescendantGames(currentParentId),
    [currentParentId, gamesByNodeId, childrenByParent]
  );

  const reviewQueue = useMemo(
    () => computeRecallReviewQueue(scopedGames, playHistory),
    [scopedGames, playHistory]
  );

  const avgRecallScore = useMemo(() => {
    if (playHistory.length === 0) return null;
    const sum = playHistory.reduce((acc, item) => acc + (item.scorePct || 0), 0);
    return Math.round(sum / playHistory.length);
  }, [playHistory]);

  const handleCompleteGame = (
    game: ActiveRecallGame,
    stats: { scorePct: number; correctCount: number; totalCount: number; durationSeconds: number }
  ) => {
    const updated = saveActiveRecallPlayRecord(userId, {
      gameId: game.id,
      examId: game.examId,
      examTitle: game.examTitle,
      title: game.title,
      gameType: game.gameType,
      scorePct: stats.scorePct,
      correctCount: stats.correctCount,
      totalCount: stats.totalCount,
      durationSeconds: stats.durationSeconds,
    });
    setPlayHistory(updated);
    const snap = computeDailyCommitmentSnapshot([], updated, userId, profile);
    void syncDailyCommitmentToProfile(userId, snap, profile);
    const nextReviewDays = stats.scorePct < 70 ? 1 : stats.scorePct < 90 ? 3 : 7;
    onNotify?.(
      `Saved ${game.title}: ${stats.scorePct}% recall · Next review scheduled in ${nextReviewDays} ${
        nextReviewDays === 1 ? 'day' : 'days'
      }.`,
      'success'
    );
  };

  const enterChildNode = (nodeId: string) => {
    setSelectedGameId(null);
    setPathIds([...pathIds, nodeId]);
  };

  const jumpToPathIndex = (index: number) => {
    setSelectedGameId(null);
    if (index < 0) {
      setPathIds([]);
    } else {
      setPathIds(pathIds.slice(0, index + 1));
    }
  };

  // ============================================================================
  // SCREEN: GAME PLAYER (Active Recall Sheet Notes + Interactive Game)
  // ============================================================================
  if (activeGame && activePayload) {
    const rootExamTitle = pathNodes[0]?.title || activeGame.examTitle || activeGame.examId;
    const { unlocked, category } = getExamAccess(
      `${activeGame.examId} ${rootExamTitle}`,
      activeGame
    );

    if (!unlocked) {
      return (
        <div className={`${embedded ? '' : 'max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8'} space-y-6`}>
          <button
            type="button"
            onClick={() => setSelectedGameId(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] dark:hover:border-[#FACC15] cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to {currentNode?.title || rootExamTitle}
          </button>

          <div className="rounded-3xl border border-amber-300 dark:border-[#FACC15]/40 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-5 shadow-sm">
            <div className="w-14 h-14 rounded-2xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div className="space-y-2 max-w-lg mx-auto">
              <p className="text-xs font-bold text-amber-700 dark:text-[#FACC15]">
                Paid Active Recall Sheet · {EXAM_CATEGORY_LABELS[category]}
              </p>
              <h2 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white">
                Unlock {activeGame.title}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Practice interactive Flashcards and Active Recall sheets with your{' '}
                <strong className="text-[#0F172A] dark:text-white">
                  {EXAM_CATEGORY_LABELS[category]} Pass
                </strong>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {!userId ? (
                <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                  Use <strong>Sign In</strong> at the top-right corner to continue.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => onUnlockPass?.(category)}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-extrabold cursor-pointer whitespace-nowrap"
                >
                  <Lock className="w-4 h-4" />
                  Unlock {EXAM_CATEGORY_LABELS[category]} Pass
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    const meta = GAME_TYPE_META[activeGame.gameType];
    const Icon = meta.icon;
    const notesList = Array.isArray(activeGame.notesSummary) ? activeGame.notesSummary.filter(Boolean) : [];

    return (
      <div className={`${embedded ? '' : 'max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8'} space-y-6`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedGameId(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] dark:hover:border-[#FACC15] cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to {currentNode?.title || activeGame.examTitle}
          </button>

          <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
            <span className={`inline-flex items-center gap-1.5 font-bold ${meta.accent}`}>
              <Icon className="w-3.5 h-3.5" />
              {meta.short}
            </span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{activeGame.difficulty}</span>
            <span aria-hidden="true">·</span>
            <span>{activeGame.estimatedMinutes}m</span>
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#CA8A04] dark:text-[#FACC15]">
            {pathNodes.length > 0
              ? pathNodes.map((n) => n.title).join(' · ')
              : `${activeGame.examTitle} · ${activeGame.subject}`}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white text-balance">
            {activeGame.title}
          </h1>
        </div>

        {/* Collapsible Study Notes / Active Recall Sheet above Game */}
        {notesList.length > 0 && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !notesOpen;
                  setNotesOpen(nextOpen);
                  if (nextOpen) {
                    void logStudyNoteDownload({
                      noteId: `ar_notes_${activeGame.id}`,
                      noteTitle: `${activeGame.title} — Revision Notes`,
                      examOrCategory: `${activeGame.examTitle} · ${activeGame.subject}`,
                      actionType: 'viewed',
                    });
                  }
                }}
                className="flex-1 flex items-center justify-between gap-3 text-left py-0.5 hover:opacity-80 transition-opacity cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#0F172A] dark:text-white">
                  <BookOpen className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
                  Quick Revision Notes ({notesList.length} Key Points)
                </span>
                {notesOpen ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  const content = [
                    `${activeGame.title} — Quick Revision Notes`,
                    `${activeGame.examTitle} · ${activeGame.subject}`,
                    '='.repeat(56),
                    '',
                    ...notesList.map((n, i) => `${String(i + 1).padStart(2, '0')}. ${n}`),
                    '',
                    'Generated by Score Vault Active Recall',
                  ].join('\n');
                  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = `${activeGame.id || 'revision-notes'}.txt`;
                  document.body.appendChild(link);
                  link.click();
                  document.body.removeChild(link);
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                  void logStudyNoteDownload({
                    noteId: `ar_notes_${activeGame.id}`,
                    noteTitle: `${activeGame.title} — Revision Notes`,
                    examOrCategory: `${activeGame.examTitle} · ${activeGame.subject}`,
                    actionType: 'downloaded',
                  });
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
                title="Download revision notes"
              >
                <Download className="w-3.5 h-3.5" />
                Save Notes
              </button>
            </div>
            {notesOpen && (
              <ul className="px-5 pb-4 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                {notesList.map((note, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                    <span className="font-mono text-[11px] font-bold text-[#CA8A04] dark:text-[#FACC15] pt-0.5 shrink-0">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span>{note}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activePayload.kind === 'crossword' && (
          <CrosswordGamePlayer
            title={activeGame.title}
            payload={activePayload}
            onComplete={(stats) => handleCompleteGame(activeGame, stats)}
          />
        )}
        {activePayload.kind === 'puzzle' && (
          <PuzzleGamePlayer
            payload={activePayload}
            onComplete={(stats) => handleCompleteGame(activeGame, stats)}
          />
        )}
        {activePayload.kind === 'match_pairs' && (
          <MatchPairsGamePlayer
            payload={activePayload}
            onComplete={(stats) => handleCompleteGame(activeGame, stats)}
          />
        )}
        {activePayload.kind === 'flashcards' && (
          <FlashcardsGamePlayer
            payload={activePayload}
            onComplete={(stats) => handleCompleteGame(activeGame, stats)}
          />
        )}
        {activePayload.kind === 'cloze' && (
          <ClozeRecallGamePlayer
            payload={activePayload}
            onComplete={(stats) => handleCompleteGame(activeGame, stats)}
          />
        )}
      </div>
    );
  }

  // ============================================================================
  // SCREEN: MULTI-LEVEL HIERARCHY BROWSER (Exam -> Sub-Exam -> Sections -> Games)
  // ============================================================================
  const rootDescendantGames = collectDescendantGames(currentParentId);
  const rootDescendantCount = rootDescendantGames.length;
  const totalSessions = playHistory.length;

  const handleLaunchSurpriseDrill = () => {
    const pool = rootDescendantGames.filter((g) => {
      const { unlocked } = getExamAccess(`${g.examId} ${pathNodes[0]?.title || g.examTitle}`, g);
      return unlocked;
    });
    const candidates = pool.length > 0 ? pool : rootDescendantGames;
    if (candidates.length === 0) return;
    const unplayed = candidates.filter((g) => !bestScoreByGameId.has(g.id));
    const pickFrom = unplayed.length > 0 ? unplayed : candidates;
    const chosen = pickFrom[Math.floor(Math.random() * pickFrom.length)];
    if (chosen) setSelectedGameId(chosen.id);
  };

  const levelLabel = !currentNode
    ? 'Select Exam'
    : currentNode.nodeType === 'exam' && subExamChildNodes.length > 0
    ? currentNode.title
    : currentNode.title;

  const nodeIcon = (nodeType: ActiveRecallTreeNode['nodeType']) => {
    if (nodeType === 'exam') return Brain;
    if (nodeType === 'sub_exam') return GitBranch;
    return FolderTree;
  };

  const renderFormatFilterBar = (items: ActiveRecallGame[]) => {
    const distinctTypes = (Object.keys(GAME_TYPE_META) as ActiveRecallGameType[]).filter((t) =>
      items.some((g) => g.gameType === t)
    );
    if (distinctTypes.length <= 1) return null;

    return (
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setTypeFilter('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
            typeFilter === 'all'
              ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15]'
          }`}
        >
          All ({items.length})
        </button>
        {distinctTypes.map((type) => {
          const count = items.filter((g) => g.gameType === type).length;
          const meta = GAME_TYPE_META[type];
          const Icon = meta.icon;
          const active = typeFilter === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() => setTypeFilter(type)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#EAB308]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{meta.label}</span>
              <span className="font-mono opacity-75">{count}</span>
            </button>
          );
        })}
      </div>
    );
  };

  const renderGameCards = (items: ActiveRecallGame[]) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {items.map((game) => {
        const meta = GAME_TYPE_META[game.gameType];
        const Icon = meta.icon;
        const bestScore = bestScoreByGameId.get(game.id);
        const reviewInfo = reviewQueue.statusByGameId.get(game.id);
        const hasNotes = Array.isArray(game.notesSummary) && game.notesSummary.length > 0;
        const { unlocked } = getExamAccess(
          `${game.examId} ${pathNodes[0]?.title || game.examTitle}`,
          game
        );
        const isFreeSheet = game.isFree !== false;

        return (
          <button
            key={game.id}
            type="button"
            onClick={() => handleOpenGame(game)}
            className="sv-card group text-left p-5 transition-all hover:-translate-y-0.5 flex flex-col justify-between gap-4 cursor-pointer"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className={`inline-flex items-center gap-1.5 font-bold ${meta.accent}`}>
                  <Icon className="w-3.5 h-3.5" />
                  {meta.short}
                </span>
                {reviewInfo?.status === 'due' ? (
                  <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-700 dark:text-[#FACC15]">
                    <RotateCcw className="w-3 h-3" />
                    Due · {reviewInfo.lastScorePct}%
                  </span>
                ) : bestScore !== undefined ? (
                  <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {bestScore}%
                  </span>
                ) : null}
              </div>

              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-slate-400">
                  {game.subject}
                  {hasNotes ? ` · ${game.notesSummary!.length} Notes` : ''}
                  {reviewInfo?.status === 'mastered'
                    ? ` · Review in ${reviewInfo.daysUntilDue}d`
                    : ''}
                </p>
                <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors">
                  {game.title}
                </h3>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5 font-mono capitalize">
                <Clock className="w-3.5 h-3.5" />
                {game.estimatedMinutes}m · {isFreeSheet ? 'Free' : 'Paid'}
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-[#0F172A] dark:text-[#FACC15]">
                {unlocked ? (
                  <>
                    Open <ArrowRight className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Unlock <Lock className="w-3.5 h-3.5" />
                  </>
                )}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={`${embedded ? '' : 'max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8'} space-y-6`}>
      {/* Clickable Breadcrumb Trail */}
      {(currentNode || onBack) && (
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400"
        >
          {onBack && (
            <>
              <button
                type="button"
                onClick={onBack}
                className="hover:text-[#0F172A] dark:hover:text-[#FACC15] transition-colors cursor-pointer whitespace-nowrap"
              >
                Explore Exams
              </button>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </>
          )}
          <button
            type="button"
            onClick={() => jumpToPathIndex(-1)}
            className={`transition-colors cursor-pointer whitespace-nowrap ${
              !currentNode
                ? 'text-[#0F172A] dark:text-white font-bold'
                : 'hover:text-[#0F172A] dark:hover:text-[#FACC15]'
            }`}
          >
            {hubTitle}
          </button>
          {pathNodes.map((node, idx) => {
            const isLast = idx === pathNodes.length - 1;
            return (
              <React.Fragment key={node.id}>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => jumpToPathIndex(idx)}
                  className={`transition-colors cursor-pointer whitespace-nowrap ${
                    isLast
                      ? 'text-[#0F172A] dark:text-white font-bold'
                      : 'hover:text-[#0F172A] dark:hover:text-[#FACC15]'
                  }`}
                >
                  {node.title}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      )}

      {/* Header + Quick Drill Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white text-balance">
            {currentNode ? levelLabel : hubTitle}
          </h2>
          {subExamChildNodes.length > 0 && currentNode && (
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Select a specific exam to browse sections and practice drills.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {subExamChildNodes.length > 0
              ? `${subExamChildNodes.length} ${
                  !currentNode
                    ? subExamChildNodes.length === 1
                      ? 'Exam'
                      : 'Exams'
                    : subExamChildNodes.length === 1
                    ? 'Sub-Exam'
                    : 'Sub-Exams'
                } · `
              : sectionChildNodes.length > 0
              ? `${sectionChildNodes.length} ${
                  sectionChildNodes.length === 1 ? 'Section' : 'Sections'
                } · `
              : ''}
            {rootDescendantCount} {rootDescendantCount === 1 ? 'Game' : 'Games'}
            {totalSessions > 0 && avgRecallScore !== null
              ? ` · ${totalSessions} Played (${avgRecallScore}% avg)`
              : ''}
          </span>

          {rootDescendantCount > 0 && (
            <button
              type="button"
              onClick={handleLaunchSurpriseDrill}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Quick Drill</span>
            </button>
          )}
        </div>
      </div>

      {/* Spaced-Repetition Due Today Bar (only shown when played drills are due for review) */}
      {reviewQueue.dueToday.length > 0 && (
        <div className="rounded-2xl border border-amber-300/80 dark:border-[#FACC15]/40 bg-[#FEFCE8]/70 dark:bg-amber-500/10 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <RotateCcw className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-mono font-bold text-amber-800 dark:text-[#FACC15] tabular-nums">
                Spaced Recall Due · {reviewQueue.dueToday.length}{' '}
                {reviewQueue.dueToday.length === 1 ? 'Drill' : 'Drills'}
              </p>
              <p className="text-sm font-bold text-[#0F172A] dark:text-white truncate">
                Next up: {reviewQueue.dueToday[0].game.title}{' '}
                <span className="font-normal text-slate-600 dark:text-slate-400">
                  ({reviewQueue.dueToday[0].label})
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleOpenGame(reviewQueue.dueToday[0].game)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Review Now</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 1. Exam & Sub-Exam Cards (Banking -> SBI / IBPS) */}
      {subExamChildNodes.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {subExamChildNodes.map((node, idx) => {
            const kids = childrenByParent.get(node.id) || [];
            const nestedGames = collectDescendantGames(node.id);
            const Icon = nodeIcon(node.nodeType);
            const rootExamHint = pathNodes[0]?.title || node.title;
            const hasLockedPaid = nestedGames.some(
              (g) => !getExamAccess(`${node.id} ${rootExamHint}`, g).unlocked
            );
            const unlocked = !hasLockedPaid;
            const indexLabel = String(idx + 1).padStart(2, '0');
            const formatsPresent = Array.from(new Set(nestedGames.map((g) => g.gameType)))
              .slice(0, 3)
              .map((t) => GAME_TYPE_META[t].short)
              .join(' · ');
            const dueCount = nestedGames.filter(
              (g) => reviewQueue.statusByGameId.get(g.id)?.status === 'due'
            ).length;

            return (
              <button
                key={node.id}
                type="button"
                onClick={() => enterChildNode(node.id)}
                className={LOCKED_BRANCH_BUTTON_CLASS}
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#0F766E] to-[#0D9488] dark:from-[#FACC15] dark:to-amber-400 text-white dark:text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs transition-transform duration-150 group-hover:scale-105">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-[var(--sv-ink-muted)]">
                      {node.shortCode ? `${node.shortCode} · ${indexLabel}` : indexLabel}
                    </span>
                  </div>

                  <h3 className="font-display text-xl font-extrabold text-[var(--sv-ink)] dark:text-white group-hover:text-[#0F766E] dark:group-hover:text-[#FACC15] transition-colors">
                    {node.title}
                  </h3>

                  {formatsPresent && (
                    <p className="text-[11px] font-mono text-[var(--sv-ink-muted)] truncate">
                      {formatsPresent}
                    </p>
                  )}
                </div>

                <div className="pt-4 border-t border-[var(--sv-border)]/70 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-[var(--sv-ink-muted)]">
                    {kids.length > 0 && (
                      <>
                        <span>
                          {kids.length}{' '}
                          {node.nodeType === 'exam'
                            ? kids.length === 1
                              ? 'Sub-Exam'
                              : 'Sub-Exams'
                            : kids.length === 1
                            ? 'Section'
                            : 'Sections'}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>
                      {nestedGames.length} {nestedGames.length === 1 ? 'Game' : 'Games'}
                    </span>
                    {dueCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 dark:text-[#FACC15] font-bold">
                          {dueCount} Due
                        </span>
                      </>
                    )}
                    {!unlocked && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 dark:text-[#FACC15] font-semibold">Pass</span>
                      </>
                    )}
                  </div>

                  <span className="w-8 h-8 rounded-lg bg-[#DFF1ED] dark:bg-slate-800/90 group-hover:bg-[#0F766E] dark:group-hover:bg-[#FACC15] text-[#0F766E] group-hover:text-white dark:text-[#FACC15] dark:group-hover:text-[#0F172A] flex items-center justify-center shrink-0 transition-colors">
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* 2. Horizontal Section Tabs Above -> Only Selected Section's Recall Drills Below */}
      {sectionChildNodes.length > 0 && (
        <div className="space-y-5">
          <div className="border-b border-slate-200 dark:border-slate-800 -mx-1 px-1 overflow-x-auto">
            <div className="flex items-center gap-1 sm:gap-2 min-w-max" role="tablist" aria-label="Sections">
              {sectionChildNodes.length > 1 && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={resolvedSectionId === '__all__'}
                  onClick={() => {
                    setActiveSectionId('__all__');
                    setTypeFilter('all');
                    setSelectedGameId(null);
                  }}
                  className={`${LOCKED_SECTION_TAB_BASE_CLASS} ${
                    resolvedSectionId === '__all__'
                      ? LOCKED_SECTION_TAB_ACTIVE_CLASS
                      : LOCKED_SECTION_TAB_INACTIVE_CLASS
                  }`}
                >
                  <span>All Sections</span>
                  <span className="ml-1.5 font-mono text-xs opacity-70 tabular-nums">
                    {totalSectionGames}
                  </span>
                  {resolvedSectionId === '__all__' && (
                    <span className={LOCKED_SECTION_TAB_INDICATOR_CLASS} />
                  )}
                </button>
              )}
              {sectionChildNodes.map((sec) => {
                const count = collectDescendantGames(sec.id).length;
                const active = resolvedSectionId === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setActiveSectionId(sec.id);
                      setTypeFilter('all');
                      setSelectedGameId(null);
                    }}
                    className={`${LOCKED_SECTION_TAB_BASE_CLASS} ${
                      active
                        ? LOCKED_SECTION_TAB_ACTIVE_CLASS
                        : LOCKED_SECTION_TAB_INACTIVE_CLASS
                    }`}
                  >
                    <span>{sec.title}</span>
                    <span className="ml-1.5 font-mono text-xs opacity-70 tabular-nums">
                      {count}
                    </span>
                    {active && (
                      <span className={LOCKED_SECTION_TAB_INDICATOR_CLASS} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Section Summary Strip */}
          {(() => {
            const activeSecObj =
              resolvedSectionId && resolvedSectionId !== '__all__'
                ? sectionChildNodes.find((s) => s.id === resolvedSectionId)
                : null;
            const freeCount = filteredSectionGames.filter((g) => g.isFree !== false).length;
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <p className="font-semibold text-[#0F172A] dark:text-white tabular-nums">
                  {resolvedSectionId === '__all__'
                    ? 'All Sections'
                    : activeSecObj?.title || 'Section'}
                  <span className="font-normal text-slate-400 dark:text-slate-500 mx-1.5">·</span>
                  <span className="font-mono font-normal text-slate-600 dark:text-slate-300">
                    {filteredSectionGames.length}{' '}
                    {filteredSectionGames.length === 1 ? 'Set' : 'Sets'}
                    {freeCount > 0 ? ` · ${freeCount} Free` : ''}
                  </span>
                </p>
                {renderFormatFilterBar(activeSectionGames)}
              </div>
            );
          })()}

          {filteredSectionGames.length > 0 ? (
            renderGameCards(filteredSectionGames)
          ) : (
            <div className="sv-card p-10 text-center space-y-2">
              <Brain className="w-8 h-8 text-[var(--sv-ink-muted)] opacity-55 mx-auto" />
              <p className="text-sm font-bold text-[var(--sv-ink)]">
                No recall drills found in this section yet
              </p>
              <p className="text-xs text-[var(--sv-ink-muted)]">
                Flashcards and recall sets synced from Google Sheets will show up here.
              </p>
            </div>
          )}
        </div>
      )}

      {/* 3. Playable Active Recall Notes / Games attached directly at this Level */}
      {directGames.length > 0 && (
        <div className="space-y-4">
          {(subExamChildNodes.length > 0 || sectionChildNodes.length > 0) && (
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 pt-2">
              Recall Games in {currentNode?.title || hubTitle}
            </h3>
          )}

          {renderFormatFilterBar(directGames)}
          {renderGameCards(filteredDirectGames)}
        </div>
      )}

      {/* Empty State */}
      {subExamChildNodes.length === 0 &&
        sectionChildNodes.length === 0 &&
        directGames.length === 0 && (
          <div className="sv-card p-10 text-center space-y-2">
            <Brain className="w-8 h-8 text-[var(--sv-ink-muted)] opacity-55 mx-auto" />
            <p className="text-sm font-bold text-[var(--sv-ink)]">
              {currentNode
                ? `No recall items found under ${currentNode.title} yet`
                : 'No Active Recall drills published yet'}
            </p>
            <p className="text-xs text-[var(--sv-ink-muted)]">
              Add Active Recall rows in Google Sheets and sync to populate this space.
            </p>
          </div>
        )}
    </div>
  );
};
