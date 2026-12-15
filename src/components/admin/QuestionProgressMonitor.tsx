import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Square, X } from 'lucide-react';

export interface OperationStepEvent {
  id: string;
  label: string;
  detail?: string;
  percent: number;
  elapsedMs: number;
  state: 'active' | 'done' | 'error';
}

export interface LiveOperationState {
  status: 'idle' | 'running' | 'success' | 'error' | 'cancelled';
  title: string;
  percent: number;
  currentStage: string;
  currentDetail?: string;
  startedAt: number;
  finishedAt?: number;
  events: OperationStepEvent[];
}

export const IDLE_OPERATION: LiveOperationState = {
  status: 'idle',
  title: '',
  percent: 0,
  currentStage: '',
  startedAt: 0,
  events: [],
};

export function createStartOperation(title: string, initialStage: string, detail?: string): LiveOperationState {
  const now = Date.now();
  return {
    status: 'running',
    title,
    percent: 6,
    currentStage: initialStage,
    currentDetail: detail,
    startedAt: now,
    events: [
      {
        id: `ev_${now}_0`,
        label: initialStage,
        detail,
        percent: 6,
        elapsedMs: 0,
        state: 'active',
      },
    ],
  };
}

export function appendOperationStep(
  prev: LiveOperationState,
  percent: number,
  label: string,
  detail?: string,
  finalStatus?: 'success' | 'error' | 'cancelled'
): LiveOperationState {
  const now = Date.now();
  const clampedPct = Math.max(0, Math.min(100, Math.round(percent)));
  const elapsedMs = prev.startedAt > 0 ? Math.max(0, now - prev.startedAt) : 0;

  const updatedEvents: OperationStepEvent[] = prev.events.map((ev) =>
    ev.state === 'active' ? { ...ev, state: 'done' as const } : ev
  );

  const nextEventState: OperationStepEvent['state'] =
    finalStatus === 'error'
      ? 'error'
      : finalStatus === 'success' || finalStatus === 'cancelled'
      ? 'done'
      : 'active';

  const last = updatedEvents[updatedEvents.length - 1];
  if (last && last.label === label && last.detail === detail) {
    updatedEvents[updatedEvents.length - 1] = {
      ...last,
      percent: clampedPct,
      elapsedMs,
      state: nextEventState,
    };
  } else {
    updatedEvents.push({
      id: `ev_${now}_${updatedEvents.length}`,
      label,
      detail,
      percent: clampedPct,
      elapsedMs,
      state: nextEventState,
    });
  }

  return {
    ...prev,
    status: finalStatus ?? 'running',
    percent: finalStatus === 'success' ? 100 : clampedPct,
    currentStage: label,
    currentDetail: detail,
    finishedAt: finalStatus ? now : undefined,
    events: updatedEvents.slice(-8),
  };
}

interface QuestionProgressMonitorProps {
  operation: LiveOperationState;
  onStop?: () => void;
  onDismiss?: () => void;
  compact?: boolean;
}

function formatElapsed(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function QuestionProgressMonitor({
  operation,
  onStop,
  onDismiss,
  compact = false,
}: QuestionProgressMonitorProps) {
  const [tickNow, setTickNow] = useState<number>(() => Date.now());

  useEffect(() => {
    if (operation.status !== 'running') return;
    const id = window.setInterval(() => setTickNow(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [operation.status]);

  if (operation.status === 'idle') return null;

  const isRunning = operation.status === 'running';
  const isSuccess = operation.status === 'success';
  const isError = operation.status === 'error';
  const isCancelled = operation.status === 'cancelled';

  const elapsedMs = operation.startedAt
    ? Math.max(0, (operation.finishedAt ?? tickNow) - operation.startedAt)
    : 0;

  const containerTone = isError
    ? 'border-rose-300 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/30'
    : isSuccess
    ? 'border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/25'
    : isCancelled
    ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/60 dark:bg-amber-950/25'
    : 'border-slate-300 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-900';

  const barTone = isError
    ? 'bg-rose-600'
    : isSuccess
    ? 'bg-emerald-600'
    : isCancelled
    ? 'bg-amber-500'
    : 'bg-[#0F172A] dark:bg-[#FACC15]';

  const statusText = isRunning
    ? 'In progress'
    : isSuccess
    ? 'Completed'
    : isError
    ? 'Failed'
    : 'Stopped';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border transition-colors ${containerTone} ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      }`}
    >
      {/* Top Row: Active step + exact percentage + elapsed timer */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex items-start gap-2.5">
          {isRunning ? (
            <Loader2 className="w-4 h-4 text-[#0F172A] dark:text-[#FACC15] animate-spin shrink-0 mt-0.5" />
          ) : isSuccess ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                isError ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                {operation.title}
              </span>
              <span className="text-[11px] text-slate-400" aria-hidden="true">
                ·
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  isError
                    ? 'text-rose-700 dark:text-rose-400'
                    : isSuccess
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : isCancelled
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {statusText}
              </span>
            </div>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
              {operation.currentStage}
            </p>
            {operation.currentDetail && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {operation.currentDetail}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right font-mono tabular-nums">
            <p className="text-xs font-extrabold text-slate-900 dark:text-white">
              {operation.percent}%
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {formatElapsed(elapsedMs)}
            </p>
          </div>
          {isRunning && onStop && (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop
            </button>
          )}
          {!isRunning && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss progress panel"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Progress Track */}
      <div className="w-full h-2 rounded-full bg-slate-200/90 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-200 ease-out ${barTone}`}
          style={{ width: `${Math.max(operation.status === 'running' ? 4 : 0, operation.percent)}%` }}
        />
      </div>

      {/* Step-by-Step Happenings Timeline */}
      {operation.events.length > 0 && (
        <ol className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5 max-h-40 overflow-y-auto">
          {operation.events.map((ev) => (
            <li
              key={ev.id}
              className="flex items-start justify-between gap-3 text-[11px] leading-snug"
            >
              <div className="flex items-start gap-2 min-w-0">
                {ev.state === 'active' ? (
                  <Loader2 className="w-3 h-3 text-[#0F172A] dark:text-[#FACC15] animate-spin shrink-0 mt-0.5" />
                ) : ev.state === 'error' ? (
                  <AlertCircle className="w-3 h-3 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                )}
                <span className="min-w-0 text-slate-700 dark:text-slate-300">
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {ev.label}
                  </strong>
                  {ev.detail ? (
                    <span className="text-slate-500 dark:text-slate-400"> — {ev.detail}</span>
                  ) : null}
                </span>
              </div>
              <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                {formatElapsed(ev.elapsedMs)} · {ev.percent}%
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
