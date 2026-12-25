/**
 * Score Vault — Crash-Proof System Auditor & End-to-End Error Monitor
 * Zero-cost, zero-AI, strictly sanitized, IST-timestamped, deduplicated telemetry.
 *
 * Records for every issue:
 *  - Exact IST date (`dateIST`) & timestamp (`firstSeenIST`, `lastSeenIST`)
 *  - Who faced it (`actor`: uid, email, username, role — Student / Admin / Guest / System)
 *  - Short, crisp auto-diagnosis (`likelyReason`) explaining the probable root cause
 *  - Device summary (`deviceLabel`), route/URL, online status, HTTP status, stack, count
 *
 * Hardening guarantees:
 *  - Every single function, storage call, listener & flush is try/catch-shielded
 *  - Recursion guard (`isCapturing`) prevents infinite error-capture loops
 *  - Bounded memory maps & localStorage quota recovery (drops oldest resolved first)
 *  - Deduplicates by fingerprint and batches flushes to `/api/monitoring/ingest`
 */

import { formatIstTimestampExact } from './istTime';

export type MonitorSeverity = 'CRITICAL' | 'WARNING' | 'INFO';
export type MonitorCategory = 'Frontend' | 'Network' | 'Backend' | 'Sheet' | 'User';
export type MonitorRole = 'Student' | 'Admin' | 'Guest' | 'System';
export type MonitorStatus = 'open' | 'investigating' | 'resolved' | 'ignored';

export interface MonitorActor {
  uid?: string;
  email?: string;
  username?: string;
  displayName?: string;
  role: MonitorRole;
}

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
  deviceLabel?: string;
  actionContext?: string;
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
  likelyReason?: string;
  dateIST?: string;
  actor?: MonitorActor;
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
  likelyReason?: string;
  actor?: Partial<MonitorActor>;
  affected?: MonitorAffected;
  role?: MonitorRole;
  context?: Partial<MonitorContext>;
  countDelta?: number;
}

const LOCAL_STORE_KEY = 'sv_monitor_alerts_v1';
const MAX_LOCAL_ALERTS = 150;
const MAX_PENDING_BATCH = 40;
const MAX_DEDUPE_CACHE = 200;
const FLUSH_DEBOUNCE_MS = 2_500;
const CLIENT_DEDUPE_WINDOW_MS = 60_000;

let activeActor: MonitorActor = { role: 'Guest' };
let installed = false;
let isCapturing = false;
let flushTimer: number | null = null;
const pendingFlushMap = new Map<
  string,
  CaptureMonitorInput & {
    fingerprint: string;
    countDelta: number;
    likelyReason: string;
    dateIST: string;
    actor: MonitorActor;
  }
>();
const recentLocalSendMap = new Map<string, number>();

function safeIstExact(ms: number): string {
  try {
    return formatIstTimestampExact(ms);
  } catch {
    try {
      const ist = new Date(ms + 5.5 * 60 * 60 * 1000);
      return `${ist.toISOString().replace('T', ' ').slice(0, 19)} IST`;
    } catch {
      return 'Unknown IST';
    }
  }
}

function extractDateIst(istStamp: string): string {
  const m = String(istStamp || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

/** Redacts tokens, passwords, JWTs, API keys, and overly long strings before saving or sending. */
export function sanitizeMonitorText(raw: unknown, maxLen = 400): string {
  try {
    const s = String(raw ?? '').trim();
    if (!s) return '';
    return s
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
      .replace(/([?&](?:token|key|api_?key|secret|password|auth|access_token)=)[^&\s]+/gi, '$1[REDACTED]')
      .replace(/(password|secret|apiKey|idToken|refreshToken)["']?\s*[:=]\s*["']?[^"'\s,}]+/gi, '$1=[REDACTED]')
      .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[JWT_REDACTED]')
      .slice(0, maxLen);
  } catch {
    return '';
  }
}

/** Returns a short human-readable browser/OS/viewport string without throwing. */
export function getCompactDeviceLabel(): string {
  try {
    if (typeof navigator === 'undefined') return 'Server';
    const ua = navigator.userAgent || '';
    let browser = 'Browser';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
    else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

    let os = 'Web';
    if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    const dims =
      typeof window !== 'undefined' && window.innerWidth > 0
        ? ` · ${window.innerWidth}×${window.innerHeight}`
        : '';
    return sanitizeMonitorText(`${browser} · ${os}${dims}`, 64);
  } catch {
    return 'Unknown Device';
  }
}

/** Crisp 1-line deterministic diagnosis explaining the most likely root cause. */
export function diagnoseLikelyReason(
  errorCode: string,
  summary: string,
  context?: Partial<MonitorContext>
): string {
  try {
    const code = String(errorCode || '').toUpperCase();
    const text = `${code} ${String(summary || '')} ${String(context?.extra || '')}`.toLowerCase();
    const status = Number(context?.httpStatus || 0);

    if (context?.online === false) {
      return 'User is offline — request paused until internet returns.';
    }
    if (code.includes('DRIVE_IMG') || (text.includes('drive.google') && text.includes('load'))) {
      return 'Google Drive file sharing is restricted or link moved.';
    }
    if (code.includes('IMG_LOAD_FAIL')) {
      return 'Image URL broken, deleted, or blocked by network/firewall.';
    }
    if (text.includes('loading chunk') || text.includes('dynamically imported module') || text.includes('chunkloaderror')) {
      return 'App updated in background — stale cached page needs refresh.';
    }
    if (text.includes('permission-denied') || text.includes('missing or insufficient permissions') || status === 403) {
      return 'Blocked by access permission or expired login session.';
    }
    if (text.includes('unauthenticated') || text.includes('id token') || status === 401) {
      return 'Sign-in token expired or missing — user should sign in again.';
    }
    if (text.includes('resource-exhausted') || text.includes('quotaexceedederror') || text.includes('quota')) {
      return text.includes('storage') || code.includes('STORAGE')
        ? 'Browser storage is full — clear site cache or old offline data.'
        : 'Daily Firebase/API quota limit temporarily reached.';
    }
    if (text.includes('failed to fetch') || text.includes('networkerror') || text.includes('err_network') || text.includes('load failed')) {
      return 'Unstable internet, blocked CORS, or server momentarily unreachable.';
    }
    if (status >= 500 || text.includes('internal server error')) {
      return 'Backend server hit an unexpected error — inspect server logs.';
    }
    if (status === 404 || text.includes('not found')) {
      return 'Requested record, route, or file does not exist anymore.';
    }
    if (status === 429 || text.includes('too many requests') || text.includes('rate limit')) {
      return 'Too many requests in a short window — rate limit triggered.';
    }
    if (text.includes('cannot read properties of undefined') || text.includes('cannot read properties of null') || code === 'TYPEERROR') {
      return 'UI received an empty or missing field before rendering.';
    }
    if (text.includes('is not defined') || code === 'REFERENCEERROR') {
      return 'Missing variable or import reference in client code.';
    }
    if (text.includes('unexpected token') || text.includes('json') || text.includes('tabledata')) {
      return 'Malformed JSON or invalid table/sheet data format.';
    }
    if (text.includes('sheet') || text.includes('header') || text.includes('apps script')) {
      return 'Google Sheet tab/header mismatch or Apps Script timeout.';
    }
    if (text.includes('indexeddb') || text.includes('localstorage')) {
      return 'Browser blocked local storage (private mode or full disk).';
    }
    if (text.includes('timeout') || text.includes('timed out')) {
      return 'Slow connection or backend took too long to respond.';
    }
    if (code === 'EXAM_BUG_TICKET' || code === 'QUESTION_REPORT') {
      return 'Student manually flagged a possible question/test issue.';
    }
    if (code === 'MULTITAB_LOCK' || text.includes('another tab')) {
      return 'Same test opened in multiple tabs — lock prevented conflict.';
    }
    return 'Unexpected client or data issue — check stack & path below.';
  } catch {
    return 'Unexpected issue — inspect details.';
  }
}

export function buildMonitorFingerprint(input: {
  source: string;
  errorCode: string;
  affected?: MonitorAffected;
}): string {
  try {
    const aff = input.affected || {};
    const parts = [
      String(input.source || 'client').trim().toLowerCase(),
      String(input.errorCode || 'ERR').trim().toLowerCase(),
      String(aff.exam || aff.tabName || '').trim().toLowerCase(),
      String(aff.testId || '').trim().toLowerCase(),
      aff.questionNumber ? `q${aff.questionNumber}` : aff.rowNumber ? `r${aff.rowNumber}` : '',
    ];
    return parts.join('|').slice(0, 180);
  } catch {
    return 'client|unknown';
  }
}

function sanitizeActor(actor?: Partial<MonitorActor>): MonitorActor {
  const role: MonitorRole =
    actor?.role === 'Admin' || actor?.role === 'Student' || actor?.role === 'System' || actor?.role === 'Guest'
      ? actor.role
      : activeActor.role;
  const uid = sanitizeMonitorText(actor?.uid ?? activeActor.uid ?? '', 80) || undefined;
  const email = sanitizeMonitorText(actor?.email ?? activeActor.email ?? '', 120) || undefined;
  const username = sanitizeMonitorText(actor?.username ?? activeActor.username ?? '', 60).replace(/^@+/, '') || undefined;
  const displayName = sanitizeMonitorText(actor?.displayName ?? activeActor.displayName ?? '', 80) || undefined;
  return { role, uid, email, username, displayName };
}

export function formatMonitorActorLabel(actor?: MonitorActor, fallbackRole?: MonitorRole): string {
  try {
    if (actor) {
      if (actor.username) return `@${actor.username}`;
      if (actor.displayName) return actor.displayName;
      if (actor.email) return actor.email;
      if (actor.uid) return `UID:${actor.uid.slice(0, 8)}`;
      return actor.role;
    }
    return fallbackRole || 'Guest';
  } catch {
    return fallbackRole || 'Guest';
  }
}

export function setMonitorActorRole(role: MonitorRole): void {
  try {
    activeActor = { ...activeActor, role };
  } catch {
    // never crash
  }
}

/** Sets full signed-in actor context so every captured audit entry tracks who faced the issue. */
export function setMonitorActorContext(actor: MonitorActor | null): void {
  try {
    if (!actor) {
      activeActor = { role: 'Guest' };
      return;
    }
    activeActor = {
      role: actor.role || 'Student',
      uid: sanitizeMonitorText(actor.uid || '', 80) || undefined,
      email: sanitizeMonitorText(actor.email || '', 120) || undefined,
      username: sanitizeMonitorText(actor.username || '', 60).replace(/^@+/, '') || undefined,
      displayName: sanitizeMonitorText(actor.displayName || '', 80) || undefined,
    };
  } catch {
    // never crash
  }
}

export function loadLocalMonitorEvents(): MonitorAlertRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed as MonitorAlertRecord[]).filter((x) => x && typeof x === 'object' && x.fingerprint).slice(0, MAX_LOCAL_ALERTS)
      : [];
  } catch {
    return [];
  }
}

function saveLocalMonitorEvents(items: MonitorAlertRecord[]): void {
  if (typeof window === 'undefined') return;
  const trimmed = items.slice(0, MAX_LOCAL_ALERTS);
  try {
    window.localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(trimmed));
  } catch {
    // Quota recovery: keep unresolved and newest 40 entries only
    try {
      const compact = trimmed
        .filter((x) => x.status !== 'resolved' && x.status !== 'ignored')
        .slice(0, 40);
      window.localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(compact));
    } catch {
      // Give up silently so auditing never crashes the app
    }
  }
}

export function updateLocalMonitorEventStatus(
  fingerprint: string,
  status: MonitorStatus,
  note?: string
): MonitorAlertRecord[] {
  try {
    const items = loadLocalMonitorEvents();
    const next = items.map((item) =>
      item.fingerprint === fingerprint
        ? { ...item, status, ...(note !== undefined ? { note: sanitizeMonitorText(note, 220) } : {}) }
        : item
    );
    saveLocalMonitorEvents(next);
    return next;
  } catch {
    return [];
  }
}

export function clearResolvedLocalMonitorEvents(): MonitorAlertRecord[] {
  try {
    const items = loadLocalMonitorEvents();
    const next = items.filter((item) => item.status !== 'resolved' && item.status !== 'ignored');
    saveLocalMonitorEvents(next);
    return next;
  } catch {
    return [];
  }
}

function pruneDedupeCache(nowMs: number): void {
  try {
    if (recentLocalSendMap.size <= MAX_DEDUPE_CACHE) return;
    for (const [k, ts] of recentLocalSendMap.entries()) {
      if (nowMs - ts > CLIENT_DEDUPE_WINDOW_MS * 2) recentLocalSendMap.delete(k);
    }
    if (recentLocalSendMap.size > MAX_DEDUPE_CACHE) {
      const keys = Array.from(recentLocalSendMap.keys()).slice(0, 50);
      keys.forEach((k) => recentLocalSendMap.delete(k));
    }
  } catch {
    // never crash
  }
}

function upsertLocalEvent(
  input: CaptureMonitorInput,
  fingerprint: string,
  nowMs: number,
  nowIst: string,
  dateIST: string,
  actor: MonitorActor,
  likelyReason: string,
  deviceLabel: string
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
      likelyReason: likelyReason || existing.likelyReason,
      dateIST: dateIST || existing.dateIST,
      actor: actor.uid || actor.email || actor.username ? actor : existing.actor || actor,
      role: actor.role || existing.role,
      occurrenceCount: (existing.occurrenceCount || 1) + delta,
      lastSeenIST: nowIst,
      lastSeenMs: nowMs,
      status: existing.status === 'resolved' ? 'open' : existing.status,
      context: {
        ...existing.context,
        ...(input.context?.stack ? { stack: sanitizeMonitorText(input.context.stack, 1400) } : {}),
        ...(input.context?.httpStatus ? { httpStatus: input.context.httpStatus } : {}),
        ...(input.context?.actionContext
          ? { actionContext: sanitizeMonitorText(input.context.actionContext, 120) }
          : {}),
        deviceLabel: deviceLabel || existing.context?.deviceLabel,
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
    likelyReason: sanitizeMonitorText(likelyReason, 180),
    dateIST,
    actor,
    affected: {
      exam: input.affected?.exam ? sanitizeMonitorText(input.affected.exam, 80) : undefined,
      testId: input.affected?.testId ? sanitizeMonitorText(input.affected.testId, 80) : undefined,
      questionNumber: input.affected?.questionNumber || undefined,
      rowNumber: input.affected?.rowNumber || undefined,
      tabName: input.affected?.tabName ? sanitizeMonitorText(input.affected.tabName, 64) : undefined,
    },
    role: actor.role,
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
      deviceLabel,
      actionContext: input.context?.actionContext
        ? sanitizeMonitorText(input.context.actionContext, 120)
        : undefined,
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
  try {
    if (typeof window === 'undefined') return;
    if (flushTimer !== null) return;
    flushTimer = window.setTimeout(() => {
      flushTimer = null;
      void flushMonitorQueue();
    }, FLUSH_DEBOUNCE_MS);
  } catch {
    // never crash
  }
}

export async function flushMonitorQueue(): Promise<void> {
  if (typeof window === 'undefined' || pendingFlushMap.size === 0) return;
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const batch = Array.from(pendingFlushMap.values()).slice(0, 20);
    for (const item of batch) {
      pendingFlushMap.delete(item.fingerprint);
    }

    const body = JSON.stringify({
      events: batch.map((e) => ({
        fingerprint: e.fingerprint,
        severity: e.severity,
        category: e.category,
        source: e.source,
        errorCode: e.errorCode,
        summary: sanitizeMonitorText(e.summary, 280),
        likelyReason: sanitizeMonitorText(e.likelyReason, 180),
        dateIST: e.dateIST,
        actor: e.actor,
        affected: e.affected || {},
        role: e.actor.role || e.role || activeActor.role,
        countDelta: e.countDelta,
        context: {
          stack: e.context?.stack ? sanitizeMonitorText(e.context.stack, 1400) : undefined,
          httpStatus: e.context?.httpStatus,
          url: e.context?.url ? sanitizeMonitorText(e.context.url, 220) : undefined,
          userAgent: e.context?.userAgent ? sanitizeMonitorText(e.context.userAgent, 180) : undefined,
          deviceLabel: e.context?.deviceLabel ? sanitizeMonitorText(e.context.deviceLabel, 64) : undefined,
          actionContext: e.context?.actionContext ? sanitizeMonitorText(e.context.actionContext, 120) : undefined,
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

/** Captures, sanitizes, diagnoses, deduplicates, stores locally, and queues a monitoring event. */
export function captureMonitorEvent(input: CaptureMonitorInput): void {
  if (isCapturing) return;
  isCapturing = true;
  try {
    const nowMs = Date.now();
    const nowIst = safeIstExact(nowMs);
    const dateIST = extractDateIst(nowIst);
    const fingerprint = buildMonitorFingerprint(input);
    const actor = sanitizeActor(input.actor ? { ...input.actor, role: input.actor.role || input.role || activeActor.role } : input.role ? { role: input.role } : undefined);
    const deviceLabel = input.context?.deviceLabel || getCompactDeviceLabel();
    const mergedContext: Partial<MonitorContext> = {
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      userAgent:
        typeof navigator !== 'undefined' ? sanitizeMonitorText(navigator.userAgent, 180) : undefined,
      deviceLabel,
      url:
        typeof window !== 'undefined'
          ? sanitizeMonitorText(window.location.pathname + window.location.search, 220)
          : undefined,
      ...input.context,
    };
    const likelyReason = sanitizeMonitorText(
      input.likelyReason || diagnoseLikelyReason(input.errorCode, input.summary, mergedContext),
      180
    );

    pruneDedupeCache(nowMs);
    const lastSent = recentLocalSendMap.get(fingerprint) || 0;
    const isRepeatBurst = nowMs - lastSent < CLIENT_DEDUPE_WINDOW_MS;
    if (isRepeatBurst && input.severity === 'INFO') {
      return;
    }

    upsertLocalEvent(
      { ...input, context: mergedContext },
      fingerprint,
      nowMs,
      nowIst,
      dateIST,
      actor,
      likelyReason,
      deviceLabel
    );

    const existing = pendingFlushMap.get(fingerprint);
    if (existing) {
      existing.countDelta = Math.min(50, existing.countDelta + (input.countDelta || 1));
      existing.actor = actor;
      existing.likelyReason = likelyReason;
    } else if (pendingFlushMap.size < MAX_PENDING_BATCH) {
      pendingFlushMap.set(fingerprint, {
        ...input,
        fingerprint,
        countDelta: Math.max(1, input.countDelta || 1),
        likelyReason,
        dateIST,
        actor,
        context: mergedContext,
      });
    }
    recentLocalSendMap.set(fingerprint, nowMs);
    scheduleFlush();
  } catch {
    // Telemetry must never break the application
  } finally {
    isCapturing = false;
  }
}

/** Convenience wrapper for reporting caught exceptions cleanly from anywhere. */
export function reportAuditIssue(
  source: string,
  err: unknown,
  options?: {
    severity?: MonitorSeverity;
    category?: MonitorCategory;
    errorCode?: string;
    actionContext?: string;
    affected?: MonitorAffected;
    httpStatus?: number;
  }
): void {
  try {
    const message =
      err instanceof Error
        ? err.message
        : typeof err === 'string'
        ? err
        : 'Unexpected runtime exception';
    const stack = err instanceof Error ? err.stack : undefined;
    captureMonitorEvent({
      severity: options?.severity || 'WARNING',
      category: options?.category || 'Frontend',
      source,
      errorCode: options?.errorCode || (err instanceof Error ? err.name || 'APP_ERROR' : 'APP_ERROR'),
      summary: sanitizeMonitorText(message, 260),
      affected: options?.affected,
      context: {
        stack,
        httpStatus: options?.httpStatus,
        actionContext: options?.actionContext,
      },
    });
  } catch {
    // never crash
  }
}

/** Installs global runtime, promise rejection, and broken <img>/Drive listeners once. */
export function installGlobalErrorMonitoring(): void {
  try {
    if (typeof window === 'undefined' || installed) return;
    installed = true;

    // 1) Global synchronous runtime errors & broken resource loads
    window.addEventListener(
      'error',
      (ev) => {
        try {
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
                ? `Broken Google Drive chart/diagram failed to load (${img.alt || 'image'}).`
                : `Image asset failed to load (${img.alt || 'image'}).`,
              context: {
                url: sanitizeMonitorText(src, 220),
                actionContext: 'Image render',
                extra: `alt="${sanitizeMonitorText(img.alt || '', 80)}"`,
              },
            });
            return;
          }

          const msg = ev.message || ev.error?.message || 'Unhandled runtime error';
          const filename = String(ev.filename || '');
          if (
            msg === 'Script error.' ||
            msg.includes('ResizeObserver loop') ||
            msg.includes('WebSocket') ||
            msg.includes('AbortError') ||
            /^(chrome|moz|safari|safari-web)-extension:\/\//i.test(filename)
          ) {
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
              actionContext: 'Runtime script execution',
              extra: ev.filename
                ? `${sanitizeMonitorText(ev.filename, 140)}:${ev.lineno || 0}:${ev.colno || 0}`
                : undefined,
            },
          });
        } catch {
          // auditor must never throw
        }
      },
      true
    );

    // 2) Unhandled Promise rejections
    window.addEventListener('unhandledrejection', (ev) => {
      try {
        const reason = ev.reason;
        const msg =
          reason instanceof Error
            ? reason.message
            : typeof reason === 'string'
            ? reason
            : 'Unhandled promise rejection';
        if (
          !msg ||
          msg.includes('WebSocket') ||
          msg.includes('AbortError') ||
          msg.includes('ResizeObserver loop')
        ) {
          return;
        }

        const isQuota = /quota|QuotaExceededError/i.test(msg);
        const isNetwork = /Failed to fetch|NetworkError|Load failed|ERR_NETWORK/i.test(msg);
        captureMonitorEvent({
          severity: isQuota ? 'CRITICAL' : isNetwork ? 'WARNING' : 'CRITICAL',
          category: isNetwork ? 'Network' : 'Frontend',
          source: 'unhandled_rejection',
          errorCode: isQuota
            ? 'STORAGE_OR_DB_QUOTA'
            : isNetwork
            ? 'NETWORK_FETCH_FAIL'
            : 'PROMISE_REJECTION',
          summary: sanitizeMonitorText(msg, 240),
          context: {
            stack: reason instanceof Error ? reason.stack : undefined,
            actionContext: 'Async operation',
          },
        });
      } catch {
        // auditor must never throw
      }
    });

    // 3) Flush queued telemetry when connectivity returns or tab closes
    window.addEventListener('online', () => {
      try {
        void flushMonitorQueue();
      } catch {
        // silent
      }
    });
    window.addEventListener('pagehide', () => {
      try {
        void flushMonitorQueue();
      } catch {
        // silent
      }
    });
  } catch {
    // auditor installation must never break boot
  }
}

export function buildMonitorCopyReport(alert: MonitorAlertRecord): string {
  try {
    const aff = [
      alert.affected?.exam ? `Exam: ${alert.affected.exam}` : '',
      alert.affected?.tabName ? `Tab: ${alert.affected.tabName}` : '',
      alert.affected?.testId ? `Test: ${alert.affected.testId}` : '',
      alert.affected?.questionNumber ? `Q#: ${alert.affected.questionNumber}` : '',
      alert.affected?.rowNumber ? `Row: ${alert.affected.rowNumber}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    const who = [
      alert.actor?.username ? `@${alert.actor.username}` : '',
      alert.actor?.displayName || '',
      alert.actor?.email || '',
      alert.actor?.uid ? `UID: ${alert.actor.uid}` : '',
      `Role: ${alert.actor?.role || alert.role}`,
    ]
      .filter(Boolean)
      .join(' | ');
    return [
      `[${alert.severity}] ${alert.category} — ${alert.errorCode}`,
      `Summary: ${alert.summary}`,
      `Likely Reason: ${alert.likelyReason || diagnoseLikelyReason(alert.errorCode, alert.summary, alert.context)}`,
      `Who Faced It: ${who}`,
      `Affected: ${aff || 'General'}`,
      `Count: ${alert.occurrenceCount} | Status: ${alert.status.toUpperCase()}`,
      `Date (IST): ${alert.dateIST || extractDateIst(alert.lastSeenIST) || '—'}`,
      `First Seen: ${alert.firstSeenIST}`,
      `Last Seen: ${alert.lastSeenIST}`,
      alert.context?.actionContext ? `Action: ${alert.context.actionContext}` : '',
      alert.context?.httpStatus ? `HTTP Status: ${alert.context.httpStatus}` : '',
      alert.context?.url ? `Path/URL: ${alert.context.url}` : '',
      alert.context?.online !== undefined ? `Online: ${alert.context.online ? 'Yes' : 'No'}` : '',
      alert.context?.deviceLabel ? `Device: ${alert.context.deviceLabel}` : alert.context?.userAgent ? `Device: ${alert.context.userAgent}` : '',
      alert.context?.extra ? `Details: ${alert.context.extra}` : '',
      alert.context?.stack ? `Stack:\n${alert.context.stack}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  } catch {
    return `${alert.errorCode}: ${alert.summary}`;
  }
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportMonitorAlertsCsv(
  rows: Array<{
    severity: string;
    category: string;
    errorCode: string;
    summary: string;
    likelyReason?: string;
    actorLabel: string;
    actorEmail?: string;
    actorUid?: string;
    role: string;
    affectedLabel: string;
    count: number;
    dateIST: string;
    firstSeenIST: string;
    lastSeenIST: string;
    status: string;
    device?: string;
    path?: string;
    online?: string;
  }>
): string {
  const headers = [
    'Severity',
    'Category',
    'Code',
    'Summary',
    'Likely Reason',
    'User',
    'Email',
    'UID',
    'Role',
    'Affected',
    'Count',
    'Date (IST)',
    'First Seen (IST)',
    'Last Seen (IST)',
    'Status',
    'Device',
    'Path/URL',
    'Online',
  ];
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.severity,
        r.category,
        r.errorCode,
        r.summary,
        r.likelyReason || '',
        r.actorLabel,
        r.actorEmail || '',
        r.actorUid || '',
        r.role,
        r.affectedLabel,
        r.count,
        r.dateIST,
        r.firstSeenIST,
        r.lastSeenIST,
        r.status,
        r.device || '',
        r.path || '',
        r.online || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}
