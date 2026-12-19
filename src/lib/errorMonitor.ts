/**
 * Score Vault — End-to-End Automatic Error, Runtime & Data-Health Monitor
 * Zero-cost, zero-AI, strictly sanitized, IST-timestamped, deduplicated telemetry.
 *
 * Captures:
 *  - Global window.onerror & unhandledrejection
 *  - Broken <img> / Google Drive chart loads (capture-phase listener)
 *  - React ErrorBoundary crashes
 *  - Malformed tableData JSON / Markdown parses
 *  - localStorage / IndexedDB quota & read/write faults
 *  - Offline submission retry failures & recoveries
 *  - Single-active-attempt multi-tab blocks & exam submit faults
 *
 * Deduplicates by fingerprint (`source|errorCode|testId|questionRef`) and flushes
 * throttled batches to `/api/monitoring/ingest` so 200 students hitting the same
 * broken image produce 1 grouped alert instead of 200 rows.
 */

import { formatIstTimestampExact } from './istTime';

export type MonitorSeverity = 'CRITICAL' | 'WARNING' | 'INFO';
export type MonitorCategory = 'Frontend' | 'Network' | 'Backend' | 'Sheet' | 'User';
export type MonitorRole = 'Student' | 'Admin' | 'System';
export type MonitorStatus = 'open' | 'investigating' | 'resolved' | 'ignored';

export interface MonitorAffected {
  exam?: string;
  testId?: string;
  questionNumber?: number;
  rowNumber?: number;
  tabName?: string;
}

export interface MonitorContext {
  stack?: string;
  httpStatus?: number;
  url?: string;
  userAgent?: string;
  online?: boolean;
  extra?: string;
}

export interface MonitorAlertRecord {
  id: string;
  fingerprint: string;
  severity: MonitorSeverity;
  category: MonitorCategory;
  source: string;
  errorCode: string;
  summary: string;
  affected: MonitorAffected;
  role: MonitorRole;
  occurrenceCount: number;
  firstSeenIST: string;
  lastSeenIST: string;
  firstSeenMs: number;
  lastSeenMs: number;
  status: MonitorStatus;
  note?: string;
  context: MonitorContext;
}

export interface CaptureMonitorInput {
  severity: MonitorSeverity;
  category: MonitorCategory;
  source: string;
  errorCode: string;
  summary: string;
  affected?: MonitorAffected;
  role?: MonitorRole;
  context?: Partial<MonitorContext>;
  countDelta?: number;
}

const LOCAL_STORE_KEY = 'sv_monitor_alerts_v1';
const MAX_LOCAL_ALERTS = 150;
const FLUSH_DEBOUNCE_MS = 2_500;
const CLIENT_DEDUPE_WINDOW_MS = 60_000;

let activeActorRole: MonitorRole = 'Student';
let installed = false;
let flushTimer: number | null = null;
const pendingFlushMap = new Map<string, CaptureMonitorInput & { fingerprint: string; countDelta: number }>();
const recentLocalSendMap = new Map<string, number>();

/** Redacts tokens, passwords, emails/keys, and overly long strings before saving or sending. */
export function sanitizeMonitorText(raw: unknown, maxLen = 400): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  return s
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:token|key|api_?key|secret|password|auth|access_token)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(password|secret|apiKey|idToken|refreshToken)["']?\s*[:=]\s*["']?[^"'\s,}]+/gi, '$1=[REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[JWT_REDACTED]')
    .slice(0, maxLen);
}

export function buildMonitorFingerprint(input: {
  source: string;
  errorCode: string;
  affected?: MonitorAffected;
}): string {
  const aff = input.affected || {};
  const parts = [
    input.source.trim().toLowerCase(),
    input.errorCode.trim().toLowerCase(),
    (aff.exam || aff.tabName || '').trim().toLowerCase(),
    (aff.testId || '').trim().toLowerCase(),
    aff.questionNumber ? `q${aff.questionNumber}` : aff.rowNumber ? `r${aff.rowNumber}` : '',
  ];
  return parts.join('|').slice(0, 180);
}

export function setMonitorActorRole(role: MonitorRole): void {
  activeActorRole = role;
}

export function loadLocalMonitorEvents(): MonitorAlertRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as MonitorAlertRecord[]).slice(0, MAX_LOCAL_ALERTS) : [];
  } catch {
    return [];
  }
}

function saveLocalMonitorEvents(items: MonitorAlertRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(items.slice(0, MAX_LOCAL_ALERTS)));
  } catch {
    // Avoid infinite recursion if localStorage quota is already full
  }
}

export function updateLocalMonitorEventStatus(
  fingerprint: string,
  status: MonitorStatus,
  note?: string
): MonitorAlertRecord[] {
  const items = loadLocalMonitorEvents();
  const next = items.map((item) =>
    item.fingerprint === fingerprint
      ? { ...item, status, ...(note !== undefined ? { note: sanitizeMonitorText(note, 220) } : {}) }
      : item
  );
  saveLocalMonitorEvents(next);
  return next;
}

function upsertLocalEvent(
  input: CaptureMonitorInput,
  fingerprint: string,
  nowMs: number,
  nowIst: string
): void {
  const items = loadLocalMonitorEvents();
  const idx = items.findIndex((x) => x.fingerprint === fingerprint);
  const delta = Math.max(1, Math.min(50, Number(input.countDelta) || 1));

  if (idx >= 0) {
    const existing = items[idx];
    const updated: MonitorAlertRecord = {
      ...existing,
      severity:
        input.severity === 'CRITICAL' || existing.severity === 'CRITICAL'
          ? 'CRITICAL'
          : input.severity === 'WARNING' || existing.severity === 'WARNING'
          ? 'WARNING'
          : 'INFO',
      summary: sanitizeMonitorText(input.summary, 280) || existing.summary,
      occurrenceCount: existing.occurrenceCount + delta,
      lastSeenIST: nowIst,
      lastSeenMs: nowMs,
      status: existing.status === 'resolved' ? 'open' : existing.status,
      context: {
        ...existing.context,
        ...(input.context?.stack ? { stack: sanitizeMonitorText(input.context.stack, 1400) } : {}),
        ...(input.context?.httpStatus ? { httpStatus: input.context.httpStatus } : {}),
        online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      },
    };
    items[idx] = updated;
    saveLocalMonitorEvents(items);
    return;
  }

  const record: MonitorAlertRecord = {
    id: `mon_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    fingerprint,
    severity: input.severity,
    category: input.category,
    source: sanitizeMonitorText(input.source, 64),
    errorCode: sanitizeMonitorText(input.errorCode, 64),
    summary: sanitizeMonitorText(input.summary, 280),
    affected: {
      exam: input.affected?.exam ? sanitizeMonitorText(input.affected.exam, 80) : undefined,
      testId: input.affected?.testId ? sanitizeMonitorText(input.affected.testId, 80) : undefined,
      questionNumber: input.affected?.questionNumber || undefined,
      rowNumber: input.affected?.rowNumber || undefined,
      tabName: input.affected?.tabName ? sanitizeMonitorText(input.affected.tabName, 64) : undefined,
    },
    role: input.role || activeActorRole,
    occurrenceCount: delta,
    firstSeenIST: nowIst,
    lastSeenIST: nowIst,
    firstSeenMs: nowMs,
    lastSeenMs: nowMs,
    status: 'open',
    context: {
      stack: input.context?.stack ? sanitizeMonitorText(input.context.stack, 1400) : undefined,
      httpStatus: input.context?.httpStatus,
      url: input.context?.url
        ? sanitizeMonitorText(input.context.url, 220)
        : typeof window !== 'undefined'
        ? sanitizeMonitorText(window.location.pathname + window.location.search, 220)
        : undefined,
      userAgent:
        input.context?.userAgent ||
        (typeof navigator !== 'undefined' ? sanitizeMonitorText(navigator.userAgent, 180) : undefined),
      online:
        input.context?.online !== undefined
          ? input.context.online
          : typeof navigator !== 'undefined'
          ? navigator.onLine
          : true,
      extra: input.context?.extra ? sanitizeMonitorText(input.context.extra, 300) : undefined,
    },
  };
  saveLocalMonitorEvents([record, ...items]);
}

function scheduleFlush(): void {
  if (typeof window === 'undefined') return;
  if (flushTimer !== null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushMonitorQueue();
  }, FLUSH_DEBOUNCE_MS);
}

export async function flushMonitorQueue(): Promise<void> {
  if (typeof window === 'undefined' || pendingFlushMap.size === 0) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const batch = Array.from(pendingFlushMap.values()).slice(0, 20);
  for (const item of batch) {
    pendingFlushMap.delete(item.fingerprint);
  }

  try {
    const body = JSON.stringify({
      events: batch.map((e) => ({
        fingerprint: e.fingerprint,
        severity: e.severity,
        category: e.category,
        source: e.source,
        errorCode: e.errorCode,
        summary: sanitizeMonitorText(e.summary, 280),
        affected: e.affected || {},
        role: e.role || activeActorRole,
        countDelta: e.countDelta,
        context: {
          stack: e.context?.stack ? sanitizeMonitorText(e.context.stack, 1400) : undefined,
          httpStatus: e.context?.httpStatus,
          url: e.context?.url ? sanitizeMonitorText(e.context.url, 220) : undefined,
          userAgent: e.context?.userAgent ? sanitizeMonitorText(e.context.userAgent, 180) : undefined,
          online: e.context?.online ?? (typeof navigator !== 'undefined' ? navigator.onLine : true),
          extra: e.context?.extra ? sanitizeMonitorText(e.context.extra, 300) : undefined,
        },
      })),
    });

    await fetch('/api/monitoring/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    });
  } catch {
    // Keep silent so monitoring never triggers cascading errors
  }
}

/** Captures, sanitizes, deduplicates, stores locally, and queues a monitoring event. */
export function captureMonitorEvent(input: CaptureMonitorInput): void {
  try {
    const nowMs = Date.now();
    const nowIst = formatIstTimestampExact(nowMs);
    const fingerprint = buildMonitorFingerprint(input);

    // Prevent runaway spam from tight loops / identical broken images in one browser tab
    const lastSent = recentLocalSendMap.get(fingerprint) || 0;
    const isRepeatBurst = nowMs - lastSent < CLIENT_DEDUPE_WINDOW_MS;
    if (isRepeatBurst && input.severity === 'INFO') {
      return;
    }

    upsertLocalEvent(input, fingerprint, nowMs, nowIst);

    // Queue batched ingest to server (merge countDelta for identical fingerprints)
    const existing = pendingFlushMap.get(fingerprint);
    if (existing) {
      existing.countDelta = Math.min(50, existing.countDelta + (input.countDelta || 1));
    } else {
      pendingFlushMap.set(fingerprint, {
        ...input,
        fingerprint,
        countDelta: Math.max(1, input.countDelta || 1),
        context: {
          online: typeof navigator !== 'undefined' ? navigator.onLine : true,
          userAgent:
            typeof navigator !== 'undefined' ? sanitizeMonitorText(navigator.userAgent, 180) : undefined,
          url:
            typeof window !== 'undefined'
              ? sanitizeMonitorText(window.location.pathname, 200)
              : undefined,
          ...input.context,
        },
      });
    }
    recentLocalSendMap.set(fingerprint, nowMs);
    scheduleFlush();
  } catch {
    // Telemetry must never break the application
  }
}

/** Installs global runtime, promise rejection, and broken <img>/Drive listeners once. */
export function installGlobalErrorMonitoring(): void {
  if (typeof window === 'undefined' || installed) return;
  installed = true;

  // 1) Global synchronous runtime errors
  window.addEventListener('error', (ev) => {
    // Capture-phase resource errors (broken <img> Drive charts, scripts, etc.)
    const target = ev.target as HTMLElement | null;
    if (target && target !== (window as unknown) && target.tagName === 'IMG') {
      const img = target as HTMLImageElement;
      const src = img.currentSrc || img.src || '';
      if (!src || src.startsWith('data:')) return;
      const isDrive = src.includes('drive.google.com') || src.includes('googleusercontent.com');
      captureMonitorEvent({
        severity: 'WARNING',
        category: 'Network',
        source: isDrive ? 'drive_image' : 'image_asset',
        errorCode: isDrive ? 'DRIVE_IMG_LOAD_FAIL' : 'IMG_LOAD_FAIL',
        summary: isDrive
          ? `Broken Google Drive chart/diagram failed to load (${img.alt || 'image'}). Check sharing permissions.`
          : `Image asset failed to load (${img.alt || 'image'}).`,
        context: {
          url: sanitizeMonitorText(src, 220),
          extra: `alt="${sanitizeMonitorText(img.alt || '', 80)}"`,
        },
      });
      return;
    }

    const msg = ev.message || ev.error?.message || 'Unhandled runtime error';
    // Ignore noisy cross-origin "Script error." and dev HMR WebSocket warnings
    if (msg === 'Script error.' || msg.includes('ResizeObserver loop') || msg.includes('WebSocket')) {
      return;
    }
    captureMonitorEvent({
      severity: 'CRITICAL',
      category: 'Frontend',
      source: 'window_onerror',
      errorCode: ev.error?.name || 'RUNTIME_ERROR',
      summary: sanitizeMonitorText(msg, 240),
      context: {
        stack: ev.error?.stack,
        extra: ev.filename ? `${sanitizeMonitorText(ev.filename, 140)}:${ev.lineno || 0}:${ev.colno || 0}` : undefined,
      },
    });
  }, true);

  // 2) Unhandled Promise rejections
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
        ? reason
        : 'Unhandled promise rejection';
    if (!msg || msg.includes('WebSocket') || msg.includes('AbortError')) return;

    const isQuota = /quota|QuotaExceededError/i.test(msg);
    const isNetwork = /Failed to fetch|NetworkError|Load failed|ERR_NETWORK/i.test(msg);
    captureMonitorEvent({
      severity: isQuota ? 'CRITICAL' : isNetwork ? 'WARNING' : 'CRITICAL',
      category: isNetwork ? 'Network' : 'Frontend',
      source: 'unhandled_rejection',
      errorCode: isQuota ? 'STORAGE_OR_DB_QUOTA' : isNetwork ? 'NETWORK_FETCH_FAIL' : 'PROMISE_REJECTION',
      summary: sanitizeMonitorText(msg, 240),
      context: {
        stack: reason instanceof Error ? reason.stack : undefined,
      },
    });
  });

  // 3) Flush queued telemetry when connectivity returns or tab closes
  window.addEventListener('online', () => {
    void flushMonitorQueue();
  });
  window.addEventListener('pagehide', () => {
    void flushMonitorQueue();
  });
}

export function buildMonitorCopyReport(alert: MonitorAlertRecord): string {
  const aff = [
    alert.affected.exam ? `Exam: ${alert.affected.exam}` : '',
    alert.affected.tabName ? `Tab: ${alert.affected.tabName}` : '',
    alert.affected.testId ? `Test: ${alert.affected.testId}` : '',
    alert.affected.questionNumber ? `Q#: ${alert.affected.questionNumber}` : '',
    alert.affected.rowNumber ? `Row: ${alert.affected.rowNumber}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
  return [
    `[${alert.severity}] ${alert.category} — ${alert.errorCode}`,
    `Summary: ${alert.summary}`,
    `Affected: ${aff || 'General'}`,
    `Role: ${alert.role} | Count: ${alert.occurrenceCount} | Status: ${alert.status.toUpperCase()}`,
    `First Seen: ${alert.firstSeenIST}`,
    `Last Seen: ${alert.lastSeenIST}`,
    alert.context.httpStatus ? `HTTP Status: ${alert.context.httpStatus}` : '',
    alert.context.url ? `Path/URL: ${alert.context.url}` : '',
    alert.context.online !== undefined ? `Online: ${alert.context.online ? 'Yes' : 'No'}` : '',
    alert.context.userAgent ? `Device: ${alert.context.userAgent}` : '',
    alert.context.extra ? `Details: ${alert.context.extra}` : '',
    alert.context.stack ? `Stack:\n${alert.context.stack}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
