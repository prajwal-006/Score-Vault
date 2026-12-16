import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flame,
  Lightbulb,
  RotateCcw,
  Share2,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useTestContentGuard } from '../hooks/useTestContentGuard';
import type { MockTest, TestQuestion } from '../types/platform';
import { TestShieldOverlay } from './TestShieldOverlay';

interface GamifiedQuizRunnerProps {
  title: string;
  subtitle?: string;
  questions: TestQuestion[];
  test?: MockTest | null;
  loading?: boolean;
  onExit: () => void;
  onCompleteSummary?: (summary: {
    correctCount: number;
    totalCount: number;
    earnedXp: number;
    maxCombo: number;
    elapsedSeconds: number;
  }) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function playTone(type: 'correct' | 'wrong' | 'finish', muted: boolean) {
  if (muted || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (type === 'correct') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (type === 'wrong') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(150, now + 0.14);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.21);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.09);
      osc.frequency.setValueAtTime(783.99, now + 0.18);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.start(now);
      osc.stop(now + 0.43);
    }
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore blocked audio contexts
  }
}

export function GamifiedQuizRunner({
  title,
  subtitle,
  questions,
  loading = false,
  onExit,
  onCompleteSummary,
}: GamifiedQuizRunnerProps) {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [xpEarned, setXpEarned] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [finished, setFinished] = useState(false);
  const [muted, setMuted] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [shareCopied, setShareCopied] = useState(false);
  const completedReportedRef = useRef(false);

  const { privacyVeilActive, shieldNotice, dismissPrivacyVeil } = useTestContentGuard(
    !loading && !finished && questions.length > 0
  );

  useEffect(() => {
    setCurrentIdx(0);
    setSelectedIdx(null);
    setCombo(0);
    setMaxCombo(0);
    setXpEarned(0);
    setCorrectCount(0);
    setFinished(false);
    setElapsedSeconds(0);
    completedReportedRef.current = false;
  }, [questions]);

  useEffect(() => {
    if (loading || finished || questions.length === 0) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [loading, finished, questions.length]);

  const currentQuestion = questions[currentIdx];
  const multiplier = useMemo(() => {
    if (combo >= 5) return 3;
    if (combo >= 3) return 2;
    if (combo >= 2) return 1.5;
    return 1;
  }, [combo]);

  const handleSelectOption = useCallback(
    (optIdx: number) => {
      if (!currentQuestion || selectedIdx !== null) return;
      setSelectedIdx(optIdx);
      const isRight = optIdx === currentQuestion.correctIndex;
      if (isRight) {
        const nextCombo = combo + 1;
        setCombo(nextCombo);
        setMaxCombo((prev) => Math.max(prev, nextCombo));
        setCorrectCount((c) => c + 1);
        const mult = nextCombo >= 5 ? 3 : nextCombo >= 3 ? 2 : nextCombo >= 2 ? 1.5 : 1;
        setXpEarned((xp) => xp + Math.round(20 * mult));
        playTone('correct', muted);
      } else {
        setCombo(0);
        setXpEarned((xp) => xp + 5);
        playTone('wrong', muted);
      }
    },
    [currentQuestion, selectedIdx, combo, muted]
  );

  const handleNext = useCallback(() => {
    if (currentIdx + 1 >= questions.length) {
      setFinished(true);
      playTone('finish', muted);
      if (!completedReportedRef.current) {
        completedReportedRef.current = true;
        onCompleteSummary?.({
          correctCount,
          totalCount: questions.length,
          earnedXp: xpEarned,
          maxCombo,
          elapsedSeconds,
        });
      }
    } else {
      setCurrentIdx((i) => i + 1);
      setSelectedIdx(null);
    }
  }, [
    currentIdx,
    questions.length,
    muted,
    onCompleteSummary,
    correctCount,
    xpEarned,
    maxCombo,
    elapsedSeconds,
  ]);

  const handleRestart = () => {
    setCurrentIdx(0);
    setSelectedIdx(null);
    setCombo(0);
    setMaxCombo(0);
    setXpEarned(0);
    setCorrectCount(0);
    setFinished(false);
    setElapsedSeconds(0);
    completedReportedRef.current = false;
  };

  const handleShareChallenge = async () => {
    const accuracy = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;
    const text = `I just scored ${correctCount}/${questions.length} (${accuracy}% accuracy, ${maxCombo}x combo, +${xpEarned} XP) in "${title}" on ScoreVault! Can you beat my speed?`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `ScoreVault Speed Blitz — ${title}`,
          text,
          url: window.location.origin,
        });
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(`${text} ${window.location.origin}`);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2400);
      }
    } catch {
      // User dismissed share sheet
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (finished || loading || !currentQuestion) return;
      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        handleSelectOption(Number(e.key) - 1);
      } else if ((e.key === 'Enter' || e.key === ' ') && selectedIdx !== null) {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finished, loading, currentQuestion, selectedIdx, handleSelectOption, handleNext]);

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center animate-pulse">
          <Zap className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-[#0F172A] dark:text-white">
          Loading Speed Blitz Arena...
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Preparing questions and shortcut tips.
        </p>
      </div>
    );
  }

  if (questions.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="text-xl font-bold text-[#0F172A] dark:text-white">
          No questions available for this sprint
        </h2>
        <button
          type="button"
          onClick={onExit}
          className="px-5 py-2.5 text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer"
        >
          Back to Exams
        </button>
      </div>
    );
  }

  if (finished) {
    const accuracy = Math.round((correctCount / questions.length) * 100);
    const avgSec = Math.max(1, Math.round(elapsedSeconds / questions.length));
    return (
      <div className="max-w-2xl mx-auto px-4 py-10">
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white dark:bg-slate-900 border border-[#FDE68A] dark:border-[#FACC15]/40 rounded-3xl overflow-hidden shadow-sm"
        >
          <div className="bg-[#0F172A] dark:bg-slate-950 text-white p-7 sm:p-8 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#FACC15]">
                <Trophy className="w-4 h-4" />
                SPEED BLITZ COMPLETE
              </span>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                {elapsedSeconds}s total · {avgSec}s/Q
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white leading-tight">{title}</h1>
            <p className="text-sm text-slate-300">
              {accuracy >= 80
                ? 'Topper-level reflexes! Your speed and accuracy are exam-hall ready.'
                : accuracy >= 50
                ? 'Solid sprint! Review the shortcut tricks to push above 85% accuracy.'
                : 'Great warm-up! Replay the sprint to lock in the core shortcuts.'}
            </p>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-2xl bg-[#FFFDF7] dark:bg-slate-800/70 border border-[#FDE68A] dark:border-slate-700">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Score</p>
                <p className="font-mono text-2xl font-bold text-[#0F172A] dark:text-white tabular-nums mt-1">
                  {correctCount}/{questions.length}
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#FFFDF7] dark:bg-slate-800/70 border border-[#FDE68A] dark:border-slate-700">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Accuracy</p>
                <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1">
                  {accuracy}%
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#FFFDF7] dark:bg-slate-800/70 border border-[#FDE68A] dark:border-slate-700">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Best Combo</p>
                <p className="font-mono text-2xl font-bold text-[#CA8A04] dark:text-[#FACC15] tabular-nums mt-1">
                  {maxCombo}x
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-[#FEF9C3] dark:bg-[#FACC15]/15 border border-[#FACC15]">
                <p className="text-[11px] font-semibold text-[#0F172A] dark:text-[#FACC15]">
                  XP Earned
                </p>
                <p className="font-mono text-2xl font-bold text-[#0F172A] dark:text-white tabular-nums mt-1">
                  +{xpEarned}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={onExit}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Exit Arena
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleShareChallenge()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-[#0F172A] dark:text-[#FACC15] bg-[#FEF9C3] dark:bg-[#FACC15]/10 hover:bg-[#FEF08A] dark:hover:bg-[#FACC15]/20 border border-[#FACC15] rounded-xl cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  {shareCopied ? 'Challenge Copied!' : 'Share Challenge'}
                </button>
                <button
                  type="button"
                  onClick={handleRestart}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Replay Sprint
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  const progressPct = Math.round(((currentIdx + (selectedIdx !== null ? 1 : 0)) / questions.length) * 100);
  const isAnswered = selectedIdx !== null;
  const isCorrect = isAnswered && selectedIdx === currentQuestion.correctIndex;

  return (
    <>
      <TestShieldOverlay
        privacyVeilActive={privacyVeilActive}
        shieldNotice={shieldNotice}
        onDismissVeil={dismissPrivacyVeil}
      />
      <div
        className={`max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5 ${
          privacyVeilActive ? 'blur-xl pointer-events-none select-none' : ''
        }`}
      >
      {/* Top Arena Bar */}
      <div className="bg-[#0F172A] text-white rounded-2xl px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            aria-label="Exit Speed Blitz"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <p className="text-[11px] font-mono font-bold text-[#FACC15] truncate">
              SPEED BLITZ · Q {currentIdx + 1}/{questions.length}
            </p>
            <h1 className="text-sm sm:text-base font-bold text-white truncate">{title}</h1>
            {subtitle && <p className="text-[11px] text-slate-400 truncate">{subtitle}</p>}
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-[#FACC15] font-bold">
            <Flame className="w-3.5 h-3.5" />
            {combo} streak ({multiplier}x)
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FACC15] text-[#0F172A] font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            +{xpEarned} XP
          </span>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            title={muted ? 'Unmute sounds' : 'Mute sounds'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Smooth Progress Bar */}
      <div className="h-2 w-full bg-[#FEF08A] dark:bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-[#0F172A] dark:bg-[#FACC15] rounded-full transition-all duration-300"
          style={{ width: `${Math.max(4, progressPct)}%` }}
        />
      </div>

      {/* Question Card */}
      <motion.div
        key={currentQuestion.id}
        data-protected-question="true"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-xs sv-protected-question"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono font-semibold text-[#CA8A04] dark:text-[#FACC15]">
            {currentQuestion.topic}
            {currentQuestion.pyqTag ? ` · ${currentQuestion.pyqTag}` : ''}
          </span>
          <span className="font-mono text-slate-400 tabular-nums">{elapsedSeconds}s elapsed</span>
        </div>

        {currentQuestion.passageOrSetData && (
          <div className="p-4 rounded-2xl bg-[#FFFDF7] dark:bg-slate-800/70 border border-[#FDE68A] dark:border-slate-700 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
            {currentQuestion.passageOrSetData}
          </div>
        )}

        <div className="space-y-3">
          <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] dark:text-white leading-snug">
            {currentQuestion.prompt}
          </h2>

          {currentQuestion.statements && currentQuestion.statements.length > 0 && (
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5 text-sm text-slate-800 dark:text-slate-200">
              {currentQuestion.statements.map((st, idx) => (
                <p key={idx} className="leading-relaxed">
                  {st}
                </p>
              ))}
            </div>
          )}
        </div>

        {/* Options */}
        <div className="grid grid-cols-1 gap-3">
          {currentQuestion.options.map((opt, idx) => {
            const isThisSelected = selectedIdx === idx;
            const isThisCorrect = idx === currentQuestion.correctIndex;
            let stateStyle =
              'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-[#EAB308] hover:bg-[#FFFDF7] dark:hover:bg-slate-800 text-[#0F172A] dark:text-slate-100';
            if (isAnswered) {
              if (isThisCorrect) {
                stateStyle =
                  'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-950 dark:text-emerald-200 font-semibold';
              } else if (isThisSelected) {
                stateStyle =
                  'bg-red-50 dark:bg-red-950/50 border-red-400 text-red-900 dark:text-red-200';
              } else {
                stateStyle =
                  'bg-slate-50/70 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500';
              }
            }

            return (
              <button
                key={idx}
                type="button"
                disabled={isAnswered}
                onClick={() => handleSelectOption(idx)}
                className={`w-full text-left px-4 py-3.5 rounded-2xl border-2 flex items-center justify-between gap-3 transition-all ${stateStyle} ${
                  isAnswered ? 'cursor-default' : 'cursor-pointer'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 ${
                      isAnswered && isThisCorrect
                        ? 'bg-emerald-600 text-white'
                        : isAnswered && isThisSelected
                        ? 'bg-red-500 text-white'
                        : 'bg-[#FEF9C3] dark:bg-slate-700 text-[#0F172A] dark:text-[#FACC15]'
                    }`}
                  >
                    {OPTION_LETTERS[idx]}
                  </span>
                  <span className="text-sm sm:text-base leading-snug">{opt}</span>
                </div>

                {isAnswered && isThisCorrect && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                )}
                {isAnswered && isThisSelected && !isThisCorrect && (
                  <XCircle className="w-5 h-5 text-red-500 dark:text-red-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Instant Explanation & Exam-Hall Shortcut Tip */}
        {isAnswered && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-3 pt-2"
          >
            <div
              className={`p-4 rounded-2xl border text-sm space-y-2 ${
                isCorrect
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                  : 'bg-red-50/60 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-950 dark:text-red-200'
              }`}
            >
              <p className="font-bold">
                {isCorrect
                  ? `Spot on! +${Math.round(20 * multiplier)} XP`
                  : `Correct Answer: Option ${OPTION_LETTERS[currentQuestion.correctIndex]}`}
              </p>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {currentQuestion.explanation}
              </p>
            </div>

            {currentQuestion.shortcutTip && (
              <div className="p-4 rounded-2xl bg-[#FEF9C3] dark:bg-[#FACC15]/10 border border-[#FACC15] text-[#0F172A] dark:text-slate-100 flex items-start gap-2.5 text-xs sm:text-sm">
                <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-[#CA8A04] dark:text-[#FACC15]" />
                <div>
                  <span className="font-bold">Exam-Hall Shortcut: </span>
                  <span>{currentQuestion.shortcutTip}</span>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer transition-colors"
              >
                {currentIdx + 1 >= questions.length ? 'View Sprint Summary' : 'Next Question'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </motion.div>
      </div>
    </>
  );
}
