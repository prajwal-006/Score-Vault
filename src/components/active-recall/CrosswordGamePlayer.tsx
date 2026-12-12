import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  HelpCircle,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { CrosswordEntry, CrosswordPayload } from '../../types/platform';

interface CrosswordGamePlayerProps {
  title: string;
  payload: CrosswordPayload;
  onComplete: (stats: {
    scorePct: number;
    correctCount: number;
    totalCount: number;
    durationSeconds: number;
  }) => void;
}

interface CellMeta {
  row: number;
  col: number;
  expected: string;
  numberBadge?: number;
  acrossEntry?: CrosswordEntry;
  downEntry?: CrosswordEntry;
}

export const CrosswordGamePlayer: React.FC<CrosswordGamePlayerProps> = ({
  payload,
  onComplete,
}) => {
  const startRef = useRef<number>(Date.now());
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const { grid, totalCells, acrossEntries, downEntries } = useMemo(() => {
    const cellMap = new Map<string, CellMeta>();
    const across: CrosswordEntry[] = [];
    const down: CrosswordEntry[] = [];

    const maxR = Math.max(
      payload.rows || 8,
      ...payload.entries.map((e) =>
        e.direction === 'down' ? e.row + e.answer.length : e.row + 1
      )
    );
    const maxC = Math.max(
      payload.cols || 10,
      ...payload.entries.map((e) =>
        e.direction === 'across' ? e.col + e.answer.length : e.col + 1
      )
    );

    payload.entries.forEach((entry) => {
      const cleanAns = entry.answer.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const normalizedEntry: CrosswordEntry = { ...entry, answer: cleanAns };
      if (normalizedEntry.direction === 'across') across.push(normalizedEntry);
      else down.push(normalizedEntry);

      for (let i = 0; i < cleanAns.length; i += 1) {
        const r = normalizedEntry.direction === 'across' ? normalizedEntry.row : normalizedEntry.row + i;
        const c = normalizedEntry.direction === 'across' ? normalizedEntry.col + i : normalizedEntry.col;
        const key = `${r}_${c}`;
        const existing = cellMap.get(key);
        const meta: CellMeta = existing ?? {
          row: r,
          col: c,
          expected: cleanAns[i],
        };
        if (i === 0) {
          meta.numberBadge = meta.numberBadge
            ? Math.min(meta.numberBadge, normalizedEntry.number)
            : normalizedEntry.number;
        }
        if (normalizedEntry.direction === 'across') meta.acrossEntry = normalizedEntry;
        else meta.downEntry = normalizedEntry;
        cellMap.set(key, meta);
      }
    });

    across.sort((a, b) => a.number - b.number);
    down.sort((a, b) => a.number - b.number);

    return {
      grid: { rows: maxR, cols: maxC, cellMap },
      totalCells: cellMap.size,
      acrossEntries: across,
      downEntries: down,
    };
  }, [payload]);

  const [values, setValues] = useState<Record<string, string>>({});
  const [checkedStatus, setCheckedStatus] = useState<Record<string, 'correct' | 'wrong'>>({});
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [activeDir, setActiveDir] = useState<'across' | 'down'>('across');
  const [showHintFor, setShowHintFor] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    scorePct: number;
    correctCells: number;
    totalCells: number;
  } | null>(null);

  useEffect(() => {
    setValues({});
    setCheckedStatus({});
    setShowHintFor(null);
    setSubmittedResult(null);
    startRef.current = Date.now();
    const first = payload.entries[0];
    if (first) {
      setActiveKey(`${first.row}_${first.col}`);
      setActiveDir(first.direction);
    }
  }, [payload]);

  const activeCell = activeKey ? grid.cellMap.get(activeKey) : undefined;
  const activeEntry = useMemo(() => {
    if (!activeCell) return payload.entries[0];
    if (activeDir === 'across') return activeCell.acrossEntry || activeCell.downEntry;
    return activeCell.downEntry || activeCell.acrossEntry;
  }, [activeCell, activeDir, payload.entries]);

  const activeEntryCellKeys = useMemo(() => {
    const set = new Set<string>();
    if (!activeEntry) return set;
    for (let i = 0; i < activeEntry.answer.length; i += 1) {
      const r = activeEntry.direction === 'across' ? activeEntry.row : activeEntry.row + i;
      const c = activeEntry.direction === 'across' ? activeEntry.col + i : activeEntry.col;
      set.add(`${r}_${c}`);
    }
    return set;
  }, [activeEntry]);

  const focusCell = (r: number, c: number) => {
    const key = `${r}_${c}`;
    setActiveKey(key);
    inputRefs.current[key]?.focus();
  };

  const handleSelectCell = (meta: CellMeta) => {
    const key = `${meta.row}_${meta.col}`;
    if (activeKey === key && meta.acrossEntry && meta.downEntry) {
      setActiveDir((prev) => (prev === 'across' ? 'down' : 'across'));
    } else if (activeDir === 'across' && !meta.acrossEntry && meta.downEntry) {
      setActiveDir('down');
    } else if (activeDir === 'down' && !meta.downEntry && meta.acrossEntry) {
      setActiveDir('across');
    }
    setActiveKey(key);
  };

  const handleSelectClue = (entry: CrosswordEntry) => {
    setActiveDir(entry.direction);
    focusCell(entry.row, entry.col);
  };

  const stepCursor = (r: number, c: number, delta: number, dir: 'across' | 'down') => {
    const nr = dir === 'down' ? r + delta : r;
    const nc = dir === 'across' ? c + delta : c;
    const nextKey = `${nr}_${nc}`;
    if (grid.cellMap.has(nextKey)) {
      focusCell(nr, nc);
    }
  };

  const handleCellChange = (meta: CellMeta, raw: string) => {
    const letter = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-1);
    const key = `${meta.row}_${meta.col}`;
    setValues((prev) => ({ ...prev, [key]: letter }));
    setCheckedStatus((prev) => {
      if (!prev[key]) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
    if (letter) {
      const moveDir =
        activeDir === 'across' && meta.acrossEntry
          ? 'across'
          : activeDir === 'down' && meta.downEntry
          ? 'down'
          : meta.acrossEntry
          ? 'across'
          : 'down';
      stepCursor(meta.row, meta.col, 1, moveDir);
    }
  };

  const handleKeyDown = (meta: CellMeta, e: React.KeyboardEvent<HTMLInputElement>) => {
    const key = `${meta.row}_${meta.col}`;
    if (e.key === 'Backspace') {
      if (!values[key]) {
        e.preventDefault();
        stepCursor(meta.row, meta.col, -1, activeDir);
      } else {
        setValues((prev) => ({ ...prev, [key]: '' }));
      }
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveDir('across');
      stepCursor(meta.row, meta.col, 1, 'across');
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveDir('across');
      stepCursor(meta.row, meta.col, -1, 'across');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveDir('down');
      stepCursor(meta.row, meta.col, 1, 'down');
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveDir('down');
      stepCursor(meta.row, meta.col, -1, 'down');
    }
  };

  const handleCheckAll = () => {
    const nextStatus: Record<string, 'correct' | 'wrong'> = {};
    let correctCells = 0;
    grid.cellMap.forEach((meta, key) => {
      const entered = (values[key] || '').toUpperCase();
      if (entered && entered === meta.expected) {
        nextStatus[key] = 'correct';
        correctCells += 1;
      } else {
        nextStatus[key] = 'wrong';
      }
    });
    setCheckedStatus(nextStatus);
    const scorePct = totalCells > 0 ? Math.round((correctCells / totalCells) * 100) : 0;
    setSubmittedResult({ scorePct, correctCells, totalCells });
    onComplete({
      scorePct,
      correctCount: correctCells,
      totalCount: totalCells,
      durationSeconds: Math.max(1, Math.round((Date.now() - startRef.current) / 1000)),
    });
  };

  const handleRevealCell = () => {
    if (!activeCell || !activeKey) return;
    setValues((prev) => ({ ...prev, [activeKey]: activeCell.expected }));
    setCheckedStatus((prev) => ({ ...prev, [activeKey]: 'correct' }));
  };

  const handleRevealSolution = () => {
    const filled: Record<string, string> = {};
    const status: Record<string, 'correct' | 'wrong'> = {};
    grid.cellMap.forEach((meta, key) => {
      filled[key] = meta.expected;
      status[key] = 'correct';
    });
    setValues(filled);
    setCheckedStatus(status);
  };

  const handleReset = () => {
    setValues({});
    setCheckedStatus({});
    setSubmittedResult(null);
    setShowHintFor(null);
    startRef.current = Date.now();
  };

  return (
    <div className="space-y-6">
      {/* Active Clue Banner */}
      {activeEntry && (
        <div className="rounded-2xl bg-[#0F172A] text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#FACC15]">
              {activeEntry.number} {activeEntry.direction.toUpperCase()} ({activeEntry.answer.length} letters)
            </p>
            <p className="text-sm sm:text-base font-semibold leading-snug">{activeEntry.clue}</p>
            {activeEntry.hint && showHintFor === `${activeEntry.number}_${activeEntry.direction}` && (
              <p className="text-xs text-amber-200 pt-1">Hint: {activeEntry.hint}</p>
            )}
          </div>
          {activeEntry.hint && (
            <button
              type="button"
              onClick={() =>
                setShowHintFor((prev) =>
                  prev === `${activeEntry.number}_${activeEntry.direction}`
                    ? null
                    : `${activeEntry.number}_${activeEntry.direction}`
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-[#FACC15] shrink-0 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Hint
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Interactive 2D Grid */}
        <div className="lg:col-span-7 flex flex-col items-center gap-4">
          <div
            className="w-full overflow-x-auto pb-2 flex justify-center"
            role="grid"
            aria-label="Interactive Crossword Grid"
          >
            <div
              className="inline-grid gap-1 p-2.5 rounded-2xl bg-slate-900 dark:bg-slate-950 border border-slate-800 shadow-lg"
              style={{
                gridTemplateColumns: `repeat(${grid.cols}, minmax(30px, 40px))`,
              }}
            >
              {Array.from({ length: grid.rows }).map((_, r) =>
                Array.from({ length: grid.cols }).map((__, c) => {
                  const key = `${r}_${c}`;
                  const meta = grid.cellMap.get(key);
                  if (!meta) {
                    return (
                      <div
                        key={key}
                        className="aspect-square rounded-md bg-slate-900/90 dark:bg-slate-950"
                        aria-hidden="true"
                      />
                    );
                  }
                  const isFocused = activeKey === key;
                  const isInWord = activeEntryCellKeys.has(key);
                  const status = checkedStatus[key];

                  return (
                    <div
                      key={key}
                      onClick={() => handleSelectCell(meta)}
                      className={`relative aspect-square rounded-md border transition-colors ${
                        isFocused
                          ? 'bg-[#FEF08A] border-[#EAB308] ring-2 ring-[#FACC15]'
                          : status === 'correct'
                          ? 'bg-emerald-100 border-emerald-500'
                          : status === 'wrong'
                          ? 'bg-rose-100 border-rose-500'
                          : isInWord
                          ? 'bg-amber-50 border-amber-300'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {meta.numberBadge !== undefined && (
                        <span className="pointer-events-none absolute top-0.5 left-1 text-[9px] font-mono font-extrabold text-slate-600 leading-none">
                          {meta.numberBadge}
                        </span>
                      )}
                      <input
                        ref={(el) => {
                          inputRefs.current[key] = el;
                        }}
                        type="text"
                        inputMode="text"
                        maxLength={2}
                        value={values[key] || ''}
                        onFocus={() => handleSelectCell(meta)}
                        onChange={(e) => handleCellChange(meta, e.target.value)}
                        onKeyDown={(e) => handleKeyDown(meta, e)}
                        aria-label={`Row ${r + 1} Column ${c + 1}`}
                        className="w-full h-full pt-1.5 text-center font-mono text-sm sm:text-base font-extrabold uppercase bg-transparent text-[#0F172A] focus:outline-none caret-transparent cursor-pointer"
                      />
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={handleCheckAll}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer shadow-xs"
            >
              <CheckCircle2 className="w-4 h-4" />
              Check Crossword
            </button>
            <button
              type="button"
              onClick={handleRevealCell}
              disabled={!activeKey}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#EAB308]" />
              Reveal Letter
            </button>
            <button
              type="button"
              onClick={handleRevealSolution}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              Show Answers
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>

          {submittedResult && (
            <div className="w-full rounded-2xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
                  {submittedResult.scorePct === 100
                    ? 'Crossword Solved 100%!'
                    : `Scored ${submittedResult.scorePct}% (${submittedResult.correctCells}/${submittedResult.totalCells} letters)`}
                </p>
                {payload.factNote && (
                  <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                    {payload.factNote}
                  </p>
                )}
              </div>
              <span className="font-mono text-lg font-black text-emerald-700 dark:text-emerald-300">
                {submittedResult.scorePct}%
              </span>
            </div>
          )}
        </div>

        {/* Across & Down Clues Panel */}
        <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#CA8A04] dark:text-[#FACC15]">
              Across Clues
            </h3>
            <div className="space-y-1.5">
              {acrossEntries.map((entry) => {
                const isSelected =
                  activeEntry?.number === entry.number && activeEntry?.direction === 'across';
                return (
                  <button
                    key={`across_${entry.number}`}
                    type="button"
                    onClick={() => handleSelectClue(entry)}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#FEF9C3] dark:bg-amber-500/20 text-[#0F172A] dark:text-[#FACC15] font-bold'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="font-mono font-extrabold mr-1.5">{entry.number}.</span>
                    <span>{entry.clue}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#CA8A04] dark:text-[#FACC15]">
              Down Clues
            </h3>
            <div className="space-y-1.5">
              {downEntries.map((entry) => {
                const isSelected =
                  activeEntry?.number === entry.number && activeEntry?.direction === 'down';
                return (
                  <button
                    key={`down_${entry.number}`}
                    type="button"
                    onClick={() => handleSelectClue(entry)}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#FEF9C3] dark:bg-amber-500/20 text-[#0F172A] dark:text-[#FACC15] font-bold'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="font-mono font-extrabold mr-1.5">{entry.number}.</span>
                    <span>{entry.clue}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
