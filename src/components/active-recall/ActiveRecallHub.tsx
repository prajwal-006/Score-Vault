import React, { useEffect, useMemo, useState } from 'react';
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
import {
  computeDailyCommitmentSnapshot,
  computeRecallReviewQueue,
  syncDailyCommitmentToProfile,
} from '../../lib/dailyCommitment';
import {
  EXAM_CATEGORY_LABELS,
  hasPassAccessForCategory,
  inferExamCategoryFromText,
  type ActiveRecallGame,
  type ActiveRecallGameType,
  type ActiveRecallTreeNode,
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
  isAdmin?: boolean;
  initialExamId?: string;
  initialGameId?: string;
  controlledPathIds?: string[];
  onPathChange?: (pathIds: string[]) => void;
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
  hubSubtitle = 'Sharpen your memory reflexes — pick an exam arena to drill topic sheets and rapid recall challenges.',
  userId = null,
  profile = null,
  userPasses = [],
  isAdmin = false,
  initialExamId,
  initialGameId,
  controlledPathIds,
  onPathChange,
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
  const [selectedGameId, setSelectedGameId] = useState<string | null>(initialGameId || null);
  const [typeFilter, setTypeFilter] = useState<ActiveRecallGameType | 'all'>('all');
  const [notesOpen, setNotesOpen] = useState<boolean>(true);
  const [playHistory, setPlayHistory] = useState(() => loadActiveRecallHistory(userId));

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

  // Reset selected game when root or path changes externally
  const pathKey = pathIds.join('/');
  useEffect(() => {
    setTypeFilter('all');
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
  const directGames = currentNode
    ? gamesByNodeId.get(currentNode.id) || []
    : gamesByNodeId.get(rootNodeId) || [];

  const filteredDirectGames = useMemo(() => {
    if (typeFilter === 'all') return directGames;
    return directGames.filter((g) => g.gameType === typeFilter);
  }, [directGames, typeFilter]);

  const getExamAccess = (examHint: string) => {
    const category = inferExamCategoryFromText(examHint);
    const unlocked =
      isAdmin || (Boolean(userId) && hasPassAccessForCategory(profile, userPasses, category));
    return { unlocked, category };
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
    const { unlocked, category } = getExamAccess(`${activeGame.examId} ${rootExamTitle}`);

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
                Paid Course Feature · {EXAM_CATEGORY_LABELS[category]}
              </p>
              <h2 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white">
                Unlock {activeGame.title}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Play interactive Crosswords, Logic Puzzles, Match Pairs, Flashcards, and Cloze notes
                with your{' '}
                <strong className="text-[#0F172A] dark:text-white">
                  {EXAM_CATEGORY_LABELS[category]} Pass
                </strong>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {!userId ? (
                <button
                  type="button"
                  onClick={() => onSignIn?.()}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-extrabold cursor-pointer whitespace-nowrap"
                >
                  Sign In to Enroll
                  <ArrowRight className="w-4 h-4" />
                </button>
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
          <p className="text-sm text-slate-600 dark:text-slate-400">{activeGame.description}</p>
        </div>

        {/* Collapsible Study Notes / Active Recall Sheet above Game */}
        {notesList.length > 0 && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => setNotesOpen((v) => !v)}
              className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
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
            {notesOpen && (
              <ul className="px-5 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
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
  const avgRecallScore = useMemo(() => {
    if (playHistory.length === 0) return null;
    const sum = playHistory.reduce((acc, item) => acc + (item.scorePct || 0), 0);
    return Math.round(sum / playHistory.length);
  }, [playHistory]);

  const handleLaunchSurpriseDrill = () => {
    const pool = rootDescendantGames.filter((g) => {
      const { unlocked } = getExamAccess(`${g.examId} ${pathNodes[0]?.title || g.examTitle}`);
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
    : currentNode.nodeType === 'exam'
    ? 'Select Sub-Exam'
    : childNodes.length > 0 && directGames.length === 0
    ? 'Select Section'
    : currentNode.title;

  const nodeIcon = (nodeType: ActiveRecallTreeNode['nodeType']) => {
    if (nodeType === 'exam') return Brain;
    if (nodeType === 'sub_exam') return GitBranch;
    return FolderTree;
  };

  return (
    <div className={`${embedded ? '' : 'max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8'} space-y-7`}>
      {/* Internal Breadcrumb (shown when standalone OR when drilled inside Active Recall) */}
      {(!embedded || pathNodes.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-800">
          <nav aria-label="Active Recall hierarchy" className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm font-medium">
            {!embedded && onBack && (
              <>
                <button
                  type="button"
                  onClick={onBack}
                  className="text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  Back
                </button>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </>
            )}
            <button
              type="button"
              onClick={() => jumpToPathIndex(-1)}
              className={`transition-colors cursor-pointer whitespace-nowrap ${
                pathNodes.length === 0
                  ? 'text-[#0F172A] dark:text-white font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {hubTitle}
            </button>
            {pathNodes.map((node, idx) => {
              const isCurrent = idx === pathNodes.length - 1;
              return (
                <span key={node.id} className="inline-flex items-center gap-1.5">
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  {isCurrent ? (
                    <span className="text-[#0F172A] dark:text-white font-bold whitespace-nowrap">
                      {node.title}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => jumpToPathIndex(idx)}
                      className="text-slate-500 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {node.title}
                    </button>
                  )}
                </span>
              );
            })}
          </nav>

          {pathNodes.length > 0 && (
            <button
              type="button"
              onClick={() => jumpToPathIndex(pathNodes.length - 2)}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-[#FACC15] cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Previous Level
            </button>
          )}
        </div>
      )}

      {/* Header + Quick Drill Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          {currentNode && (
            <p className="text-xs font-semibold text-amber-700 dark:text-[#FACC15]">
              {pathNodes.map((n) => n.title).join(' · ')}
            </p>
          )}
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F172A] dark:text-white text-balance">
            {currentNode ? levelLabel : hubTitle}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {currentNode?.description || hubSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {childNodes.length > 0
              ? `${childNodes.length} ${
                  !currentNode
                    ? childNodes.length === 1
                      ? 'Exam'
                      : 'Exams'
                    : childNodes.length === 1
                    ? 'Folder'
                    : 'Folders'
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
            onClick={() => setSelectedGameId(reviewQueue.dueToday[0].game.id)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Review Now</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 1. Child Level Cards (Exams -> Sub-Exams -> Sections -> Nested Topics) */}
      {childNodes.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {childNodes.map((node, idx) => {
            const kids = childrenByParent.get(node.id) || [];
            const nestedGames = collectDescendantGames(node.id);
            const Icon = nodeIcon(node.nodeType);
            const rootExamHint = pathNodes[0]?.title || node.title;
            const { unlocked } = getExamAccess(`${node.id} ${rootExamHint}`);
            const indexLabel = String(idx + 1).padStart(2, '0');
            const formatsPresent = Array.from(new Set(nestedGames.map((g) => g.gameType)))
              .slice(0, 3)
              .map((t) => GAME_TYPE_META[t].short)
              .join(' · ');

            return (
              <button
                key={node.id}
                type="button"
                onClick={() => enterChildNode(node.id)}
                className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-900 p-6 transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.99] hover:shadow-md flex flex-col justify-between gap-5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="w-11 h-11 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-slate-400">
                      {node.shortCode ? `${node.shortCode} · ${indexLabel}` : indexLabel}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-display text-xl font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors">
                      {node.title}
                    </h3>
                    {node.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                        {node.description}
                      </p>
                    )}
                  </div>

                  {formatsPresent && (
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {formatsPresent}
                    </p>
                  )}
                </div>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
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
                    {nestedGames.filter((g) => reviewQueue.statusByGameId.get(g.id)?.status === 'due')
                      .length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 dark:text-[#FACC15] font-bold">
                          {
                            nestedGames.filter(
                              (g) => reviewQueue.statusByGameId.get(g.id)?.status === 'due'
                            ).length
                          }{' '}
                          Due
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

                  <span className="w-8 h-8 rounded-lg bg-[#FEF9C3] group-hover:bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0 transition-colors">
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* 2. Playable Active Recall Notes / Games attached at this Level */}
      {directGames.length > 0 && (
        <div className="space-y-4">
          {childNodes.length > 0 && (
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 pt-2">
              Recall Games in {currentNode?.title || hubTitle}
            </h3>
          )}

          {/* Clean Game Format Filter Bar */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                typeFilter === 'all'
                  ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15]'
              }`}
            >
              All ({directGames.length})
            </button>
            {(Object.keys(GAME_TYPE_META) as ActiveRecallGameType[]).map((type) => {
              const count = directGames.filter((g) => g.gameType === type).length;
              if (count === 0) return null;
              const meta = GAME_TYPE_META[type];
              const Icon = meta.icon;
              const active = typeFilter === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setTypeFilter(type)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredDirectGames.map((game) => {
              const meta = GAME_TYPE_META[game.gameType];
              const Icon = meta.icon;
              const bestScore = bestScoreByGameId.get(game.id);
              const reviewInfo = reviewQueue.statusByGameId.get(game.id);
              const hasNotes = Array.isArray(game.notesSummary) && game.notesSummary.length > 0;
              const { unlocked } = getExamAccess(
                `${game.examId} ${pathNodes[0]?.title || game.examTitle}`
              );

              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => setSelectedGameId(game.id)}
                  className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-900 p-5 transition-all hover:-translate-y-0.5 hover:shadow-md flex flex-col justify-between gap-4 cursor-pointer"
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
                      ) : game.createdByBot ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-[#FACC15]">
                          <Sparkles className="w-3 h-3" />
                          Gemini AI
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
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                        {game.description}
                      </p>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-mono capitalize">
                      <Clock className="w-3.5 h-3.5" />
                      {game.estimatedMinutes}m · {game.difficulty}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-[#0F172A] dark:text-[#FACC15]">
                      {unlocked ? (
                        <>
                          Play <ArrowRight className="w-3.5 h-3.5" />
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
        </div>
      )}

      {/* Empty State */}
      {childNodes.length === 0 && directGames.length === 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <Brain className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-[#0F172A] dark:text-white">
            No recall sheets added under {currentNode?.title || hubTitle} yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Admins can create sub-exams, sections, and Gemini AI game sheets inside the Active Recall Studio.
          </p>
        </div>
      )}
    </div>
  );
};
