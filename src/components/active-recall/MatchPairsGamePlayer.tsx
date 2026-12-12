import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import type { MatchPairItem, MatchPairsPayload } from '../../types/platform';

interface MatchPairsGamePlayerProps {
  payload: MatchPairsPayload;
  onComplete: (stats: {
    scorePct: number;
    correctCount: number;
    totalCount: number;
    durationSeconds: number;
  }) => void;
}

function shuffleList<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const MatchPairsGamePlayer: React.FC<MatchPairsGamePlayerProps> = ({
  payload,
  onComplete,
}) => {
  const startRef = useRef<number>(Date.now());
  const [rightOrder, setRightOrder] = useState<MatchPairItem[]>(() => shuffleList(payload.pairs));
  const [selectedLeftId, setSelectedLeftId] = useState<string | null>(null);
  const [matchedIds, setMatchedIds] = useState<string[]>([]);
  const [wrongPair, setWrongPair] = useState<{ left: string; right: string } | null>(null);
  const [attemptsCount, setAttemptsCount] = useState(0);

  useEffect(() => {
    setRightOrder(shuffleList(payload.pairs));
    setSelectedLeftId(null);
    setMatchedIds([]);
    setWrongPair(null);
    setAttemptsCount(0);
    startRef.current = Date.now();
  }, [payload]);

  const matchedSet = useMemo(() => new Set(matchedIds), [matchedIds]);
  const allMatched = matchedIds.length === payload.pairs.length && payload.pairs.length > 0;

  const handleRightTap = (rightItem: MatchPairItem) => {
    if (!selectedLeftId || matchedSet.has(rightItem.id)) return;
    const nextAttempts = attemptsCount + 1;
    setAttemptsCount(nextAttempts);

    if (selectedLeftId === rightItem.id) {
      const nextMatched = [...matchedIds, rightItem.id];
      setMatchedIds(nextMatched);
      setSelectedLeftId(null);
      setWrongPair(null);
      if (nextMatched.length === payload.pairs.length) {
        const pct = Math.min(
          100,
          Math.max(40, Math.round((payload.pairs.length / Math.max(1, nextAttempts)) * 100))
        );
        onComplete({
          scorePct: pct,
          correctCount: payload.pairs.length,
          totalCount: payload.pairs.length,
          durationSeconds: Math.max(1, Math.round((Date.now() - startRef.current) / 1000)),
        });
      }
    } else {
      setWrongPair({ left: selectedLeftId, right: rightItem.id });
      window.setTimeout(() => setWrongPair(null), 650);
    }
  };

  const handleReset = () => {
    setRightOrder(shuffleList(payload.pairs));
    setSelectedLeftId(null);
    setMatchedIds([]);
    setWrongPair(null);
    setAttemptsCount(0);
    startRef.current = Date.now();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0F172A] text-white px-5 py-3.5">
        <p className="text-xs sm:text-sm font-semibold">
          Select a card on the left, then tap its matching concept on the right.
        </p>
        <div className="flex items-center gap-3 font-mono text-xs">
          <span className="text-[#FACC15] font-bold">
            {matchedIds.length}/{payload.pairs.length} matched
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2.5">
          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
            {payload.leftColumnLabel}
          </p>
          {payload.pairs.map((pair) => {
            const matched = matchedSet.has(pair.id);
            const selected = selectedLeftId === pair.id;
            const wrong = wrongPair?.left === pair.id;
            return (
              <button
                key={`left_${pair.id}`}
                type="button"
                disabled={matched}
                onClick={() => setSelectedLeftId(pair.id)}
                className={`w-full text-left px-4 py-3.5 rounded-2xl border text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  matched
                    ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 opacity-75'
                    : wrong
                    ? 'border-rose-500 bg-rose-50 dark:bg-rose-500/10 text-rose-800'
                    : selected
                    ? 'border-[#0F172A] dark:border-[#FACC15] bg-[#FEF9C3] dark:bg-amber-500/20 text-[#0F172A] dark:text-[#FACC15] ring-2 ring-[#FACC15]'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white hover:border-[#EAB308]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span>{pair.left}</span>
                  {matched && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                </div>
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
            {payload.rightColumnLabel}
          </p>
          {rightOrder.map((pair) => {
            const matched = matchedSet.has(pair.id);
            const wrong = wrongPair?.right === pair.id;
            return (
              <button
                key={`right_${pair.id}`}
                type="button"
                disabled={matched || !selectedLeftId}
                onClick={() => handleRightTap(pair)}
                className={`w-full text-left px-4 py-3.5 rounded-2xl border text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  matched
                    ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 opacity-75'
                    : wrong
                    ? 'border-rose-500 bg-rose-50 dark:bg-rose-500/10 text-rose-800'
                    : selectedLeftId
                    ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-slate-800 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400'
                }`}
              >
                {pair.right}
              </button>
            );
          })}
        </div>
      </div>

      {allMatched && (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 p-4 flex items-center justify-between gap-4">
          <p className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
            All {payload.pairs.length} pairs matched in {attemptsCount} attempts!
          </p>
          <span className="font-mono text-base font-black text-emerald-700 dark:text-emerald-300">
            {Math.min(
              100,
              Math.max(40, Math.round((payload.pairs.length / Math.max(1, attemptsCount)) * 100))
            )}
            %
          </span>
        </div>
      )}
    </div>
  );
};
