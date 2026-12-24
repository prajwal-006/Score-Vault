import { useMemo } from 'react';
import { Layers } from 'lucide-react';
import type { GradedResult } from '../../types/platform';

interface AutopsySectionsTabProps {
  result: GradedResult;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

export default function AutopsySectionsTab({ result }: AutopsySectionsTabProps) {
  const rows = useMemo(() => {
    const map = new Map<
      string,
      { topic: string; total: number; correct: number; incorrect: number; skipped: number; timeSec: number }
    >();
    for (const sol of result.solutions) {
      const key = (sol.topic || 'General').trim() || 'General';
      const cur = map.get(key) || {
        topic: key,
        total: 0,
        correct: 0,
        incorrect: 0,
        skipped: 0,
        timeSec: 0,
      };
      cur.total += 1;
      if (sol.outcome === 'correct') cur.correct += 1;
      else if (sol.outcome === 'incorrect') cur.incorrect += 1;
      else cur.skipped += 1;
      cur.timeSec += Math.max(0, Math.round(sol.timeSpentSeconds || 0));
      map.set(key, cur);
    }
    return Array.from(map.values())
      .map((r) => {
        const attempted = r.correct + r.incorrect;
        const plus = Number((r.correct * result.positiveMarks).toFixed(2));
        const minus = Number((r.incorrect * result.negativeMarks).toFixed(2));
        const net = Number((plus - minus).toFixed(2));
        const acc = attempted > 0 ? Math.round((r.correct / attempted) * 100) : 0;
        return { ...r, attempted, plus, minus, net, acc };
      })
      .sort((a, b) => a.acc - b.acc);
  }, [result]);

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
        No section data available.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact Accuracy Bars */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#EAB308]" />
          <h2 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
            Topic Accuracy ({rows.length})
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {rows.map((r) => {
            const barColor =
              r.acc >= 75 ? 'bg-emerald-500' : r.acc >= 50 ? 'bg-[#EAB308]' : 'bg-red-500';
            return (
              <div key={r.topic} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-bold text-[#0F172A] dark:text-white truncate">
                    {r.topic}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                    <strong className="text-[#0F172A] dark:text-white">{r.acc}%</strong> ({r.correct}/
                    {r.attempted})
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${barColor}`}
                    style={{ width: `${Math.max(3, Math.min(100, r.acc))}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Crisp Scorecard Table */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-max border-collapse text-left text-xs tabular-nums">
            <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              <tr>
                <th className="px-4 py-2.5 font-bold sticky left-0 bg-slate-100 dark:bg-slate-800">
                  Section / Topic
                </th>
                <th className="px-3 py-2.5 font-bold">Att.</th>
                <th className="px-3 py-2.5 font-bold">Right</th>
                <th className="px-3 py-2.5 font-bold">Wrong</th>
                <th className="px-3 py-2.5 font-bold">Skip</th>
                <th className="px-3 py-2.5 font-bold">Net</th>
                <th className="px-3 py-2.5 font-bold">Acc.</th>
                <th className="px-3 py-2.5 font-bold">Time</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.topic}
                  className="odd:bg-white even:bg-slate-50/70 dark:odd:bg-slate-900 dark:even:bg-slate-800/35 border-t border-slate-100 dark:border-slate-800"
                >
                  <th
                    scope="row"
                    className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100 sticky left-0 bg-inherit whitespace-nowrap"
                  >
                    {r.topic}
                  </th>
                  <td className="px-3 py-2.5">
                    {r.attempted}/{r.total}
                  </td>
                  <td className="px-3 py-2.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                    {r.correct}
                  </td>
                  <td className="px-3 py-2.5 text-red-600 dark:text-red-400 font-semibold">
                    {r.incorrect}
                  </td>
                  <td className="px-3 py-2.5 text-slate-500">{r.skipped}</td>
                  <td className="px-3 py-2.5 font-bold text-[#0F172A] dark:text-white">{r.net}</td>
                  <td className="px-3 py-2.5 font-semibold">{r.acc}%</td>
                  <td className="px-3 py-2.5 text-slate-500">{formatTime(r.timeSec)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
