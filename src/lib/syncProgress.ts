import { captureMonitorEvent } from './errorMonitor';

export type SyncProgressStatus = 'running' | 'completed' | 'partial' | 'error';

export type SyncProgressUnit = 'tabs' | 'questions' | 'items' | 'files' | 'rows';

export type SyncProgressJobId =
  | 'sheets_sync'
  | 'exam_flow'
  | 'csv_upload'
  | 'drive_images'
  | 'offline_outbox'
  | 'sheet_autosync';

export interface SyncProgressJob {
  id: SyncProgressJobId | string;
  label: string;
  stage: string;
  percent: number;
  completed: number;
  total: number;
  unit: SyncProgressUnit;
  status: SyncProgressStatus;
  errorMessage?: string;
  updatedAt: number;
  hasRetry?: boolean;
}

type Listener = (jobs: SyncProgressJob[]) => void;

const AUTO_COLLAPSE_MS = 2600;

const jobsMap = new Map<string, SyncProgressJob>();
const retryHandlers = new Map<string, () => void | Promise<void>>();
const dismissTimers = new Map<string, number>();
const listeners = new Set<Listener>();

function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

function clearTimer(id: string): void {
  const existing = dismissTimers.get(id);
  if (existing !== undefined && typeof window !== 'undefined') {
    window.clearTimeout(existing);
  }
  dismissTimers.delete(id);
}

function emit(): void {
  const list = Array.from(jobsMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  listeners.forEach((cb) => cb(list));
}

export function subscribeSyncProgress(listener: Listener): () => void {
  listeners.add(listener);
  listener(Array.from(jobsMap.values()).sort((a, b) => b.updatedAt - a.updatedAt));
  return () => {
    listeners.delete(listener);
  };
}

export function startSyncJob(params: {
  id: SyncProgressJobId | string;
  label: string;
  stage: string;
  total?: number;
  unit?: SyncProgressUnit;
  onRetry?: () => void | Promise<void>;
}): void {
  clearTimer(params.id);
  if (params.onRetry) {
    retryHandlers.set(params.id, params.onRetry);
  } else {
    retryHandlers.delete(params.id);
  }
  jobsMap.set(params.id, {
    id: params.id,
    label: params.label,
    stage: params.stage,
    percent: 0,
    completed: 0,
    total: Math.max(0, Math.floor(params.total ?? 0)),
    unit: params.unit ?? 'items',
    status: 'running',
    updatedAt: Date.now(),
    hasRetry: Boolean(params.onRetry),
  });
  emit();
}

export function updateSyncJob(
  id: SyncProgressJobId | string,
  patch: {
    stage?: string;
    completed?: number;
    total?: number;
    percent?: number;
    unit?: SyncProgressUnit;
    label?: string;
    onRetry?: () => void | Promise<void>;
  }
): void {
  const prev = jobsMap.get(id);
  if (!prev) {
    startSyncJob({
      id,
      label: patch.label || 'Syncing',
      stage: patch.stage || 'Working…',
      total: patch.total ?? 0,
      unit: patch.unit ?? 'items',
      onRetry: patch.onRetry,
    });
  }
  const current = jobsMap.get(id)!;
  clearTimer(id);
  if (patch.onRetry) {
    retryHandlers.set(id, patch.onRetry);
  }
  const nextTotal =
    typeof patch.total === 'number' && Number.isFinite(patch.total)
      ? Math.max(0, Math.floor(patch.total))
      : current.total;
  const nextCompleted =
    typeof patch.completed === 'number' && Number.isFinite(patch.completed)
      ? Math.max(0, Math.floor(patch.completed))
      : current.completed;
  const computedPercent =
    typeof patch.percent === 'number'
      ? clampPercent(patch.percent)
      : nextTotal > 0
      ? clampPercent((nextCompleted / nextTotal) * 100)
      : current.percent;

  jobsMap.set(id, {
    ...current,
    ...(patch.label ? { label: patch.label } : {}),
    ...(patch.stage ? { stage: patch.stage } : {}),
    ...(patch.unit ? { unit: patch.unit } : {}),
    completed: nextCompleted,
    total: nextTotal,
    percent: Math.max(0, Math.min(99, computedPercent)),
    status: 'running',
    errorMessage: undefined,
    hasRetry: retryHandlers.has(id),
    updatedAt: Date.now(),
  });
  emit();
}

export function completeSyncJob(
  id: SyncProgressJobId | string,
  stage = 'Sync Complete',
  completed?: number,
  total?: number
): void {
  const current = jobsMap.get(id);
  if (!current) return;
  clearTimer(id);
  const nextTotal = typeof total === 'number' ? Math.max(0, Math.floor(total)) : current.total;
  const nextCompleted =
    typeof completed === 'number'
      ? Math.max(0, Math.floor(completed))
      : nextTotal > 0
      ? nextTotal
      : current.completed;
  jobsMap.set(id, {
    ...current,
    stage,
    completed: nextCompleted,
    total: nextTotal,
    percent: 100,
    status: 'completed',
    errorMessage: undefined,
    updatedAt: Date.now(),
  });
  emit();

  if (typeof window !== 'undefined') {
    const timer = window.setTimeout(() => {
      jobsMap.delete(id);
      retryHandlers.delete(id);
      dismissTimers.delete(id);
      emit();
    }, AUTO_COLLAPSE_MS);
    dismissTimers.set(id, timer);
  }
}

export function failSyncJob(
  id: SyncProgressJobId | string,
  errorMessage: string,
  options?: {
    partial?: boolean;
    stage?: string;
    onRetry?: () => void | Promise<void>;
    logToErrorFlags?: boolean;
  }
): void {
  const current = jobsMap.get(id) || {
    id,
    label: 'Sync',
    stage: 'Paused',
    percent: 0,
    completed: 0,
    total: 0,
    unit: 'items' as SyncProgressUnit,
    status: 'running' as SyncProgressStatus,
    updatedAt: Date.now(),
  };
  clearTimer(id);
  if (options?.onRetry) {
    retryHandlers.set(id, options.onRetry);
  }
  const cleanMsg = String(errorMessage || 'Sync interrupted.').replace(/\s*\{[\s\S]*"authInfo"[\s\S]*$/i, '').trim().slice(0, 180);
  const isPartial = Boolean(options?.partial);

  jobsMap.set(id, {
    ...current,
    stage: options?.stage || (isPartial ? 'Partial Sync' : 'Sync Paused'),
    status: isPartial ? 'partial' : 'error',
    errorMessage: cleanMsg,
    hasRetry: retryHandlers.has(id),
    updatedAt: Date.now(),
  });
  emit();

  if (options?.logToErrorFlags !== false) {
    captureMonitorEvent({
      severity: 'WARNING',
      category: id === 'offline_outbox' ? 'Network' : 'Sheet',
      source: `sync_progress:${id}`,
      errorCode: isPartial ? 'SYNC_PARTIAL_WARNING' : 'SYNC_INTERRUPTED',
      summary: `${current.label}: ${cleanMsg}`,
      role: id === 'offline_outbox' ? 'Student' : 'Admin',
    });
  }
}

export function retrySyncJob(id: string): void {
  const handler = retryHandlers.get(id);
  if (!handler) return;
  void handler();
}

export function dismissSyncJob(id: string): void {
  clearTimer(id);
  jobsMap.delete(id);
  retryHandlers.delete(id);
  emit();
}
