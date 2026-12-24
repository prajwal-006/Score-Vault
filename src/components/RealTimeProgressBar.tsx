import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCw,
  X,
  XCircle,
} from 'lucide-react';
import {
  dismissSyncJob,
  retrySyncJob,
  subscribeSyncProgress,
  type SyncProgressJob,
} from '../lib/syncProgress';

function formatCounter(job: SyncProgressJob): string {
  if (job.total <= 0) return '';
  return `${job.completed.toLocaleString('en-IN')} / ${job.total.toLocaleString('en-IN')} ${job.unit}`;
}

function barColorClass(status: SyncProgressJob['status']): string {
  if (status === 'completed') return 'bg-emerald-500';
  if (status === 'partial') return 'bg-amber-500';
  if (status === 'error') return 'bg-rose-500';
  return 'bg-blue-600 dark:bg-[#FACC15]';
}

function SyncProgressCard({
  job,
  compact = false,
}: {
  job: SyncProgressJob;
  compact?: boolean;
}) {
  const isRunning = job.status === 'running';
  const isDone = job.status === 'completed';
  const isPartial = job.status === 'partial';
  const isError = job.status === 'error';
  const counterText = formatCounter(job);

  const shellClass = isDone
    ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/90 dark:bg-emerald-950/60'
    : isPartial
    ? 'border-amber-300 dark:border-amber-800 bg-amber-50/95 dark:bg-amber-950/60'
    : isError
    ? 'border-rose-300 dark:border-rose-800 bg-rose-50/95 dark:bg-rose-950/60'
    : 'border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-xl border shadow-sm transition-colors ${shellClass} ${
        compact ? 'px-3.5 py-2.5 shadow-lg backdrop-blur-md' : 'px-4 py-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          {isDone ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : isPartial ? (
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : isError ? (
            <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          ) : (
            <Loader2 className="w-4 h-4 text-blue-600 dark:text-[#FACC15] animate-spin shrink-0" />
          )}

          <div className="min-w-0">
            <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate leading-tight">
              {isDone ? `Synced • 100%` : job.stage}
            </p>
            {(counterText || (!isDone && job.label)) && (
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate leading-tight mt-0.5">
                {job.label}
                {counterText ? ` · ${counterText}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`font-mono text-xs font-extrabold tabular-nums ${
              isDone
                ? 'text-emerald-700 dark:text-emerald-300'
                : isPartial
                ? 'text-amber-800 dark:text-amber-300'
                : isError
                ? 'text-rose-700 dark:text-rose-300'
                : 'text-slate-800 dark:text-slate-100'
            }`}
          >
            {job.percent}%
          </span>

          {(isError || isPartial) && job.hasRetry && (
            <button
              type="button"
              onClick={() => retrySyncJob(job.id)}
              className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[10px] font-bold cursor-pointer hover:opacity-90"
            >
              <RotateCw className="w-2.5 h-2.5" />
              Retry
            </button>
          )}

          {!isRunning && (
            <button
              type="button"
              onClick={() => dismissSyncJob(job.id)}
              aria-label="Dismiss progress"
              className="w-5 h-5 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Smooth percentage fill track */}
      <div className="mt-2 h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ease-out ${barColorClass(
            job.status
          )}`}
          style={{ width: `${Math.max(isRunning ? 4 : 0, Math.min(100, job.percent))}%` }}
        />
      </div>

      {(isError || isPartial) && job.errorMessage && (
        <p className="mt-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 line-clamp-2 leading-snug">
          {job.errorMessage}
        </p>
      )}
    </div>
  );
}

/**
 * Inline live progress bar for Admin -> Sync Status and upload cards.
 */
export function InlineSyncProgressBar({
  jobIds,
  className = '',
}: {
  jobIds?: string[];
  className?: string;
}) {
  const [jobs, setJobs] = useState<SyncProgressJob[]>([]);

  useEffect(() => {
    return subscribeSyncProgress(setJobs);
  }, []);

  const visible = jobIds
    ? jobs.filter((j) => jobIds.includes(j.id))
    : jobs;

  if (visible.length === 0) return null;

  return (
    <div className={`space-y-2 ${className}`}>
      {visible.slice(0, 3).map((job) => (
        <SyncProgressCard key={job.id} job={job} />
      ))}
    </div>
  );
}

/**
 * Non-blocking bottom-right floating progress pill/banner for the rest of the site.
 * Never blocks browsing or taking tests.
 */
export function FloatingSyncProgressDock({
  hidden = false,
}: {
  hidden?: boolean;
}) {
  const [jobs, setJobs] = useState<SyncProgressJob[]>([]);

  useEffect(() => {
    return subscribeSyncProgress(setJobs);
  }, []);

  if (hidden || jobs.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] w-[min(22rem,calc(100vw-2rem))] space-y-2 print:hidden pointer-events-auto">
      {jobs.slice(0, 2).map((job) => (
        <SyncProgressCard key={job.id} job={job} compact />
      ))}
    </div>
  );
}
