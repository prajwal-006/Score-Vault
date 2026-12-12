import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import type { ClozePayload } from '../../types/platform';

interface ClozeRecallGamePlayerProps {
  payload: ClozePayload;
  onComplete: (stats: {
    scorePct: number;
    correctCount: number;
    totalCount: number;
    durationSeconds: number;
  }) => void;
}

function normalizeAnswer(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, ' ');
}

export const ClozeRecallGamePlayer: React.FC<ClozeRecallGamePlayerProps> = ({
  payload,
  onComplete,
}) => {
  const startRef = useRef<number>(Date.now());
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    setAnswers({});
    setChecked(false);
    startRef.current = Date.now();
  }, [payload]);

  const isItemCorrect = (itemId: string) => {
    const item = payload.items.find((i) => i.id === itemId);
    if (!item) return false;
    const entered = normalizeAnswer(answers[itemId] || '');
    if (!entered) return false;
    const accepted = [
      normalizeAnswer(item.blankAnswer),
      ...(item.acceptedVariants || []).map(normalizeAnswer),
    ];
    return accepted.includes(entered);
  };

  const correctCount = payload.items.filter((i) => isItemCorrect(i.id)).length;
  const totalCount = payload.items.length;
  const scorePct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  const handleCheck = () => {
    setChecked(true);
    onComplete({
      scorePct,
      correctCount,
      totalCount,
      durationSeconds: Math.max(1, Math.round((Date.now() - startRef.current) / 1000)),
    });
  };

  const handleReset = () => {
    setAnswers({});
    setChecked(false);
    startRef.current = Date.now();
  };

  return (
    <div className="space-y-4">
      {payload.items.map((item, idx) => {
        const right = checked && isItemCorrect(item.id);
        const wrong = checked && !isItemCorrect(item.id);

        return (
          <div
            key={item.id}
            className={`rounded-2xl border p-5 space-y-3 ${
              right
                ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-500/10'
                : wrong
                ? 'border-rose-300 bg-rose-50/70 dark:bg-rose-500/10'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm sm:text-base font-medium text-[#0F172A] dark:text-white leading-relaxed">
                <span className="font-mono font-bold text-[#CA8A04] dark:text-[#FACC15] mr-2">
                  #{idx + 1}
                </span>
                {item.promptBefore}
                <input
                  type="text"
                  value={answers[item.id] || ''}
                  onChange={(e) => {
                    setAnswers((prev) => ({ ...prev, [item.id]: e.target.value }));
                    setChecked(false);
                  }}
                  placeholder="Type answer..."
                  className="mx-1.5 inline-block min-w-[140px] max-w-[230px] px-2.5 py-1 rounded-lg border-b-2 border-[#0F172A] dark:border-[#FACC15] bg-amber-50/80 dark:bg-slate-950 font-mono text-sm font-bold text-[#0F172A] dark:text-white focus:outline-none"
                />
                {item.promptAfter}
              </p>

              {checked &&
                (right ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-5 h-5 text-rose-500 shrink-0" />
                ))}
            </div>

            {item.options && item.options.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-400 mr-1">Word Bank:</span>
                {item.options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setAnswers((prev) => ({ ...prev, [item.id]: opt }));
                      setChecked(false);
                    }}
                    className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-bold transition-colors cursor-pointer ${
                      normalizeAnswer(answers[item.id] || '') === normalizeAnswer(opt)
                        ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#EAB308]'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}

            {checked && (
              <div className="text-xs text-slate-700 dark:text-slate-300 pt-1">
                <strong className="font-mono text-[#0F172A] dark:text-[#FACC15]">
                  Answer: {item.blankAnswer}
                </strong>{' '}
                — {item.explanation}
              </div>
            )}
          </div>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleCheck}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          Check Answers
        </button>
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Clear &amp; Retry
        </button>

        {checked && (
          <span className="font-mono text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
            Score: {correctCount}/{totalCount} ({scorePct}%)
          </span>
        )}
      </div>
    </div>
  );
};
