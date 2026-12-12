import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Lightbulb,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type { FlashcardsPayload } from '../../types/platform';

interface FlashcardsGamePlayerProps {
  payload: FlashcardsPayload;
  onComplete: (stats: {
    scorePct: number;
    correctCount: number;
    totalCount: number;
    durationSeconds: number;
  }) => void;
}

export const FlashcardsGamePlayer: React.FC<FlashcardsGamePlayerProps> = ({
  payload,
  onComplete,
}) => {
  const startRef = useRef<number>(Date.now());
  const [queue, setQueue] = useState<number[]>(() => payload.cards.map((_, i) => i));
  const [knownIds, setKnownIds] = useState<string[]>([]);
  const [flipped, setFlipped] = useState(false);

  useEffect(() => {
    setQueue(payload.cards.map((_, i) => i));
    setKnownIds([]);
    setFlipped(false);
    startRef.current = Date.now();
  }, [payload]);

  const currentIdx = queue[0];
  const card = currentIdx !== undefined ? payload.cards[currentIdx] : undefined;
  const total = payload.cards.length;

  const handleGotIt = () => {
    if (!card) return;
    const nextKnown = knownIds.includes(card.id) ? knownIds : [...knownIds, card.id];
    setKnownIds(nextKnown);
    const remaining = queue.slice(1);
    setQueue(remaining);
    setFlipped(false);

    if (remaining.length === 0) {
      onComplete({
        scorePct: 100,
        correctCount: total,
        totalCount: total,
        durationSeconds: Math.max(1, Math.round((Date.now() - startRef.current) / 1000)),
      });
    }
  };

  const handlePracticeAgain = () => {
    if (currentIdx === undefined) return;
    setQueue((prev) => [...prev.slice(1), currentIdx]);
    setFlipped(false);
  };

  const handleRestart = () => {
    setQueue(payload.cards.map((_, i) => i));
    setKnownIds([]);
    setFlipped(false);
    startRef.current = Date.now();
  };

  if (!card) {
    return (
      <div className="rounded-2xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 p-8 text-center space-y-4">
        <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
        <h3 className="text-lg font-extrabold text-[#0F172A] dark:text-white">
          Deck Mastered ({total}/{total} Cards)
        </h3>
        <button
          type="button"
          onClick={handleRestart}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          Review Deck Again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      <div className="flex items-center justify-between text-xs font-mono text-slate-500 dark:text-slate-400">
        <span>
          Mastered: <strong className="text-emerald-600">{knownIds.length}/{total}</strong>
        </span>
        <span>Remaining in queue: {queue.length}</span>
      </div>

      <button
        type="button"
        onClick={() => setFlipped((prev) => !prev)}
        className="w-full min-h-[240px] rounded-3xl border-2 border-[#0F172A] dark:border-[#FACC15]/70 bg-white dark:bg-slate-900 p-6 sm:p-8 text-left flex flex-col justify-between gap-4 shadow-md hover:shadow-lg transition-all cursor-pointer"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="px-2.5 py-1 rounded-lg bg-[#FEF9C3] dark:bg-[#FACC15]/20 text-[#854D0E] dark:text-[#FACC15] text-[11px] font-extrabold uppercase">
            {flipped ? 'Answer & Recall Note' : card.tag || 'Recall Prompt'}
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400">
            <RefreshCw className="w-3.5 h-3.5" />
            Tap card to flip
          </span>
        </div>

        <div className="py-3">
          {!flipped ? (
            <p className="font-display text-lg sm:text-xl font-bold text-[#0F172A] dark:text-white leading-snug">
              {card.front}
            </p>
          ) : (
            <div className="space-y-3">
              <p className="text-sm sm:text-base font-semibold text-slate-800 dark:text-slate-100 leading-relaxed">
                {card.back}
              </p>
              {card.mnemonic && (
                <div className="rounded-xl bg-[#FEFCE8] dark:bg-amber-500/10 border border-amber-200 dark:border-[#FACC15]/30 px-3.5 py-2.5 text-xs text-[#854D0E] dark:text-[#FACC15] flex items-start gap-2">
                  <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{card.mnemonic}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <p className="text-[11px] text-slate-400">
          {flipped ? 'Rate your recall confidence below' : 'Try recalling aloud before flipping'}
        </p>
      </button>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={handlePracticeAgain}
          className="py-3 px-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-400 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          Need More Practice
        </button>
        <button
          type="button"
          onClick={handleGotIt}
          className="py-3 px-4 rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] text-xs sm:text-sm font-extrabold text-[#0F172A] cursor-pointer"
        >
          Got It! Next Card →
        </button>
      </div>
    </div>
  );
};
