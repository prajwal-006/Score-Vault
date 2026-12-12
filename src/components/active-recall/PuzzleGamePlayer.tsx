import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { PuzzleItem, PuzzlePayload } from '../../types/platform';

interface PuzzleGamePlayerProps {
  payload: PuzzlePayload;
  onComplete: (stats: {
    scorePct: number;
    correctCount: number;
    totalCount: number;
    durationSeconds: number;
  }) => void;
}

function shuffleDistinct(items: PuzzleItem[]): PuzzleItem[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  if (copy.length > 1 && copy.every((item, idx) => item.id === items[idx].id)) {
    [copy[0], copy[copy.length - 1]] = [copy[copy.length - 1], copy[0]];
  }
  return copy;
}

export const PuzzleGamePlayer: React.FC<PuzzleGamePlayerProps> = ({ payload, onComplete }) => {
  const startRef = useRef<number>(Date.now());
  const [ordered, setOrdered] = useState<PuzzleItem[]>(() => shuffleDistinct(payload.items));
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setOrdered(shuffleDistinct(payload.items));
    setChecked(false);
    startRef.current = Date.now();
  }, [payload]);

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= ordered.length) return;
    setChecked(false);
    setOrdered((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const correctCount = ordered.reduce(
    (sum, item, idx) => (payload.items[idx]?.id === item.id ? sum + 1 : sum),
    0
  );
  const totalCount = payload.items.length;
  const scorePct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  const handleCheckOrder = () => {
    setChecked(true);
    onComplete({
      scorePct,
      correctCount,
      totalCount,
      durationSeconds: Math.max(1, Math.round((Date.now() - startRef.current) / 1000)),
    });
  };

  const handleShowSolution = () => {
    setOrdered([...payload.items]);
    setChecked(true);
  };

  const handleShuffleReset = () => {
    setOrdered(shuffleDistinct(payload.items));
    setChecked(false);
    startRef.current = Date.now();
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-[#0F172A] text-white p-4 sm:p-5 space-y-1.5">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#FACC15]">
          {payload.puzzleStyle === 'chronology'
            ? 'Chronology Ordering Puzzle'
            : payload.puzzleStyle === 'ranking'
            ? 'Sequence & Ranking Puzzle'
            : 'Logical Deduction Puzzle'}
        </p>
        <p className="text-sm sm:text-base font-semibold leading-relaxed">{payload.instruction}</p>
      </div>

      <div className="space-y-2.5">
        {ordered.map((item, idx) => {
          const isExactSpot = payload.items[idx]?.id === item.id;
          return (
            <div
              key={item.id}
              className={`rounded-2xl border p-4 flex items-center justify-between gap-3 transition-colors ${
                checked
                  ? isExactSpot
                    ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-500/10'
                    : 'border-rose-300 bg-rose-50/70 dark:bg-rose-500/10'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-7 h-7 rounded-lg bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] font-mono text-xs font-extrabold flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                    {item.label}
                  </p>
                  {checked && (item.sublabel || item.detail) && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      {item.sublabel ? (
                        <span className="font-mono font-bold mr-1.5 text-[#CA8A04] dark:text-[#FACC15]">
                          [{item.sublabel}]
                        </span>
                      ) : null}
                      {item.detail}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {checked &&
                  (isExactSpot ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 mr-1" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-500 mr-1" />
                  ))}
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveItem(idx, -1)}
                  aria-label={`Move ${item.label} up`}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-[#0F172A] disabled:opacity-35 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === ordered.length - 1}
                  onClick={() => moveItem(idx, 1)}
                  aria-label={`Move ${item.label} down`}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-[#0F172A] disabled:opacity-35 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={handleCheckOrder}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          Check Order
        </button>
        <button
          type="button"
          onClick={handleShowSolution}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          Reveal Correct Sequence
        </button>
        <button
          type="button"
          onClick={handleShuffleReset}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Shuffle Again
        </button>
      </div>

      {checked && (
        <div className="rounded-2xl border border-amber-300 dark:border-[#FACC15]/40 bg-[#FEFCE8] dark:bg-slate-900 p-4 space-y-1.5">
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#CA8A04] dark:text-[#FACC15]">
            Result: {correctCount}/{totalCount} exact positions ({scorePct}%)
          </p>
          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {payload.explanation}
          </p>
        </div>
      )}
    </div>
  );
};
