import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock,
  Grid3X3,
  Layers,
  Lock,
  Puzzle,
  Shuffle,
  Sparkles,
  TextCursorInput,
} from 'lucide-react';
import { ACTIVE_RECALL_EXAMS, SEED_ACTIVE_RECALL_GAMES } from '../../data/seedActiveRecall';
import {
  loadActiveRecallHistory,
  parseActiveRecallPayload,
  saveActiveRecallPlayRecord,
} from '../../lib/activeRecallService';
import {
  EXAM_CATEGORY_LABELS,
  hasPassAccessForCategory,
  inferExamCategoryFromText,
  type ActiveRecallGame,
  type ActiveRecallGameType,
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
  upscNodes?: UpscTreeNode[];
  userId?: string | null;
  profile?: UserProfile | null;
  userPasses?: PassPurchase[];
  isAdmin?: boolean;
  initialExamId?: string;
  initialGameId?: string;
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
    accent: 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-[#FACC15]',
  },
  puzzle: {
    label: 'Puzzles',
    short: 'Puzzle',
    icon: Puzzle,
    accent: 'bg-indigo-100 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-300',
  },
  match_pairs: {
    label: 'Match Pairs',
    short: 'Match Pairs',
    icon: Shuffle,
    accent: 'bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-300',
  },
  flashcards: {
    label: 'Flashcards',
    short: 'Flashcards',
    icon: Layers,
    accent: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-300',
  },
  cloze: {
    label: 'Cloze Recall',
    short: 'Cloze',
    icon: TextCursorInput,
    accent: 'bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-300',
  },
};

export const ActiveRecallHub: React.FC<ActiveRecallHubProps> = ({
  games,
  upscNodes = [],
  userId = null,
  profile = null,
  userPasses = [],
  isAdmin = false,
  initialExamId,
  initialGameId,
  embedded = false,
  onBack,
  onSignIn,
  onUnlockPass,
  onNotify,
}) => {
  // Use live Firestore games when present; fall back seamlessly to starter catalog so Active Recall always works out of the box
  const effectiveGames = useMemo(() => {
    const published = games.filter((g) => g.isPublished);
    return published.length > 0 ? published : SEED_ACTIVE_RECALL_GAMES;
  }, [games]);

  const [selectedExamId, setSelectedExamId] = useState<string | null>(initialExamId || null);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(initialGameId || null);
  const [typeFilter, setTypeFilter] = useState<ActiveRecallGameType | 'all'>('all');
  const [playHistory, setPlayHistory] = useState(() => loadActiveRecallHistory(userId));

  const getExamAccess = (examId: string, examTitle: string) => {
    const category = inferExamCategoryFromText(`${examId} ${examTitle}`);
    const unlocked =
      isAdmin || (Boolean(userId) && hasPassAccessForCategory(profile, userPasses, category));
    return { unlocked, category };
  };

  // Build unified Exam list combining top-level curriculum exams + Active Recall exams
  const examCatalog = useMemo(() => {
    const byId = new Map<
      string,
      { examId: string; examTitle: string; tagline: string; gamesCount: number }
    >();

    ACTIVE_RECALL_EXAMS.forEach((meta) => {
      byId.set(meta.examId, {
        examId: meta.examId,
        examTitle: meta.examTitle,
        tagline: meta.tagline,
        gamesCount: 0,
      });
    });

    upscNodes
      .filter((n) => n.nodeType === 'exam' && n.isPublished)
      .forEach((node) => {
        const key = node.id.toLowerCase();
        if (!byId.has(key)) {
          byId.set(key, {
            examId: node.id,
            examTitle: node.title,
            tagline: node.description || `Crosswords, puzzles & recall drills for ${node.title}`,
            gamesCount: 0,
          });
        }
      });

    effectiveGames.forEach((g) => {
      const existing = byId.get(g.examId);
      if (existing) {
        existing.gamesCount += 1;
      } else {
        byId.set(g.examId, {
          examId: g.examId,
          examTitle: g.examTitle || g.examId.toUpperCase(),
          tagline: `Interactive Active Recall games for ${g.examTitle || g.examId}`,
          gamesCount: 1,
        });
      }
    });

    return Array.from(byId.values());
  }, [effectiveGames, upscNodes]);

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

  const gamesForSelectedExam = useMemo(() => {
    const list = selectedExamId
      ? effectiveGames.filter(
          (g) => g.examId.toLowerCase() === selectedExamId.toLowerCase()
        )
      : effectiveGames;
    if (typeFilter === 'all') return list;
    return list.filter((g) => g.gameType === typeFilter);
  }, [effectiveGames, selectedExamId, typeFilter]);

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
    onNotify?.(`Saved ${game.title}: ${stats.scorePct}% recall accuracy!`, 'success');
  };

  // SCREEN C: Playing a specific Active Recall Game (strictly requires paid access for the exam)
  if (
    activeGame &&
    activePayload &&
    getExamAccess(activeGame.examId, activeGame.examTitle).unlocked
  ) {
    const meta = GAME_TYPE_META[activeGame.gameType];
    const Icon = meta.icon;
    return (
      <div className={`${embedded ? '' : 'max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8'} space-y-6`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedGameId(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to {activeGame.examTitle} Games
          </button>

          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${meta.accent}`}>
              <Icon className="w-3.5 h-3.5" />
              {meta.short}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 capitalize">
              {activeGame.difficulty}
            </span>
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-bold text-[#CA8A04] dark:text-[#FACC15]">
            {activeGame.examTitle} · {activeGame.subject}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
            {activeGame.title}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{activeGame.description}</p>
        </div>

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

  const currentExamMeta = selectedExamId
    ? examCatalog.find((e) => e.examId.toLowerCase() === selectedExamId.toLowerCase())
    : null;

  // SCREEN B: Games inside a specific Exam (or Paid Course Gate if user has not purchased this exam's pass)
  if (selectedExamId) {
    const resolvedTitle = currentExamMeta?.examTitle || selectedExamId.toUpperCase();
    const { unlocked: selectedExamUnlocked, category: selectedCategory } = getExamAccess(
      selectedExamId,
      resolvedTitle
    );

    if (!selectedExamUnlocked) {
      return (
        <div className={`${embedded ? '' : 'max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8'} space-y-6`}>
          <button
            type="button"
            onClick={() => {
              setSelectedGameId(null);
              setSelectedExamId(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            All Active Recall Exams
          </button>

          <div className="rounded-3xl border border-amber-300 dark:border-[#FACC15]/40 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-5 shadow-sm">
            <div className="w-14 h-14 rounded-2xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div className="space-y-2 max-w-lg mx-auto">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-[#FACC15]">
                Paid Course Feature · {EXAM_CATEGORY_LABELS[selectedCategory]}
              </p>
              <h2 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white">
                Unlock {resolvedTitle} Active Recall
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {gamesForSelectedExam.length} interactive Crosswords, Logic Puzzles, Match Pairs,
                Flashcards &amp; Cloze drills are included with the{' '}
                <strong className="text-[#0F172A] dark:text-white">
                  {EXAM_CATEGORY_LABELS[selectedCategory]} Pass
                </strong>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {!userId ? (
                <button
                  type="button"
                  onClick={() => onSignIn?.()}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-extrabold cursor-pointer"
                >
                  Sign In to Enroll
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onUnlockPass?.(selectedCategory)}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-extrabold cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  Unlock {EXAM_CATEGORY_LABELS[selectedCategory]} Pass
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className={`${embedded ? '' : 'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8'} space-y-6`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedExamId(null);
              setTypeFilter('all');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#0F172A] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            All Active Recall Exams
          </button>

          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
            {gamesForSelectedExam.length} {gamesForSelectedExam.length === 1 ? 'game' : 'games'}
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-[#CA8A04] dark:text-[#FACC15]">
            Active Recall Arena
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
            {resolvedTitle}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {currentExamMeta?.tagline || 'Play interactive crosswords, puzzles, flashcards, and recall games.'}
          </p>
        </div>

        {/* Game Type Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
              typeFilter === 'all'
                ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            All Formats
          </button>
          {(Object.keys(GAME_TYPE_META) as ActiveRecallGameType[]).map((type) => {
            const meta = GAME_TYPE_META[type];
            const Icon = meta.icon;
            const active = typeFilter === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => setTypeFilter(type)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#EAB308]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>

        {gamesForSelectedExam.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
            <Brain className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-bold text-[#0F172A] dark:text-white">
              No games in this format yet for {currentExamMeta?.examTitle || selectedExamId}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Try switching to &ldquo;All Formats&rdquo; or ask an admin to generate one with the Active Recall Bot.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {gamesForSelectedExam.map((game) => {
              const meta = GAME_TYPE_META[game.gameType];
              const Icon = meta.icon;
              const bestScore = bestScoreByGameId.get(game.id);
              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => setSelectedGameId(game.id)}
                  className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-900 p-5 transition-all hover:-translate-y-0.5 hover:shadow-md flex flex-col justify-between gap-4 cursor-pointer"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${meta.accent}`}>
                        <Icon className="w-3.5 h-3.5" />
                        {meta.short}
                      </span>
                      {bestScore !== undefined ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Best {bestScore}%
                        </span>
                      ) : game.createdByBot ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-[#FACC15]">
                          <Sparkles className="w-3 h-3" />
                          AI Crafted
                        </span>
                      ) : null}
                    </div>

                    <div className="space-y-1">
                      <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">
                        {game.subject}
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
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Clock className="w-3.5 h-3.5" />
                      {game.estimatedMinutes}m · {game.difficulty}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-[#0F172A] dark:text-[#FACC15]">
                      Play <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // SCREEN A: Multi-Exam Active Recall Selection Grid
  return (
    <div className={`${embedded ? '' : 'max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8'} space-y-6`}>
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#0F172A] dark:hover:text-[#FACC15] mb-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            )}
            <p className="text-xs font-bold uppercase tracking-wider text-[#CA8A04] dark:text-[#FACC15]">
              Interactive Active Recall Arena
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-white">
              Choose an Exam for Active Recall
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Crosswords, Chronology &amp; Logic Puzzles, Match Pairs, Flashcards, and Cloze drills across exams.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
            {effectiveGames.length} playable games ready
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {examCatalog.map((exam, idx) => {
          const examGames = effectiveGames.filter(
            (g) => g.examId.toLowerCase() === exam.examId.toLowerCase()
          );
          const gameTypesPresent = Array.from(new Set(examGames.map((g) => g.gameType)));
          const { unlocked } = getExamAccess(exam.examId, exam.examTitle);
          return (
            <button
              key={exam.examId}
              type="button"
              onClick={() => setSelectedExamId(exam.examId)}
              className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-[#0F172A] dark:hover:border-[#FACC15] bg-white dark:bg-slate-900 p-6 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md flex flex-col justify-between gap-5 cursor-pointer"
            >
              <div className="space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0">
                    {unlocked ? <Brain className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
                  </div>
                  <span
                    className={`text-xs font-mono font-bold ${
                      unlocked
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-[#FACC15]'
                    }`}
                  >
                    {unlocked ? `Unlocked · ${String(idx + 1).padStart(2, '0')}` : 'Paid Course'}
                  </span>
                </div>

                <div className="space-y-1">
                  <h3 className="font-display text-xl font-extrabold text-[#0F172A] dark:text-white group-hover:text-amber-700 dark:group-hover:text-[#FACC15] transition-colors">
                    {exam.examTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {exam.tagline}
                  </p>
                </div>

                {gameTypesPresent.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {gameTypesPresent.slice(0, 4).map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300"
                      >
                        {GAME_TYPE_META[t].short}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-slate-500">
                  {examGames.length} {examGames.length === 1 ? 'Game' : 'Games'} ·{' '}
                  {unlocked ? 'Ready' : 'Course Pass'}
                </span>
                <span className="w-8 h-8 rounded-lg bg-[#FEF9C3] group-hover:bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0 transition-colors">
                  {unlocked ? (
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
