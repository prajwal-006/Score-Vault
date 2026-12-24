import { auth, getAppCheckTokenHeader } from './firebase';
import { captureMonitorEvent } from './errorMonitor';
import {
  fetchWithTimeout,
  getAdaptiveDriveImageUrl,
  isSlowOrSaveData,
} from './resilientFetch';
import {
  completeSyncJob,
  failSyncJob,
  startSyncJob,
  updateSyncJob,
} from './syncProgress';

export type SyncIndicatorState = 'synced' | 'syncing' | 'offline';

export interface SyncStatusSnapshot {
  state: SyncIndicatorState;
  lastSyncedAt?: string;
  pendingSubmissions: number;
}

export interface QueuedAttemptSubmission {
  clientAttemptId: string;
  testId: string;
  userId: string;
  submittedAtClient: string;
  tabSwitchCount: number;
  answersCount: number;
  totalQuestions: number;
  elapsedSeconds: number;
  sectionTimes?: Record<string, number>;
  payload: Record<string, unknown>;
  retries: number;
}

export interface OfflineCbtDraft {
  key: string;
  testId: string;
  userId: string;
  updatedAt: number;
  answers: Record<string, number>;
  markedForReview: string[];
  visitedIds: string[];
  currentIndex: number;
  elapsedSeconds: number;
  activeSectionIndex?: number;
  lockedSectionKeys?: string[];
  sectionElapsedByKey?: Record<string, number>;
  tabSwitchCount?: number;
}

const DB_NAME = 'scorevault_cbt_v1';
const DB_VERSION = 1;
const STORE_TESTS = 'test_bundles';
const STORE_DRAFTS = 'attempt_drafts';
const STORE_QUEUE = 'submission_queue';

const LS_PREFIX = 'sv_cbt_offline_';
const LS_QUEUE_KEY = 'sv_cbt_pending_submissions_v1';

const prefetchedUrls = new Set<string>();
const statusListeners = new Set<(snap: SyncStatusSnapshot) => void>();

let currentStatus: SyncStatusSnapshot = {
  state: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
  pendingSubmissions: 0,
};

function notifyStatus(): void {
  const snap = { ...currentStatus };
  statusListeners.forEach((fn) => {
    try {
      fn(snap);
    } catch {
      // ignore subscriber error
    }
  });
}

export function getSyncStatusSnapshot(): SyncStatusSnapshot {
  return { ...currentStatus };
}

export function subscribeSyncStatus(listener: (snap: SyncStatusSnapshot) => void): () => void {
  statusListeners.add(listener);
  listener(getSyncStatusSnapshot());
  return () => {
    statusListeners.delete(listener);
  };
}

export function setSyncIndicatorState(state: SyncIndicatorState, lastSyncedAt?: string): void {
  currentStatus = {
    ...currentStatus,
    state,
    ...(lastSyncedAt ? { lastSyncedAt } : {}),
  };
  notifyStatus();
}

function openCbtDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TESTS)) {
          db.createObjectStore(STORE_TESTS, { keyPath: 'testId' });
        }
        if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
          db.createObjectStore(STORE_DRAFTS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          db.createObjectStore(STORE_QUEUE, { keyPath: 'clientAttemptId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<boolean> {
  const db = await openCbtDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  const db = await openCbtDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openCbtDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openCbtDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function cacheTestBundle(testId: string, bundle: unknown): Promise<void> {
  const record = { testId, cachedAt: Date.now(), bundle };
  const ok = await idbPut(STORE_TESTS, record);
  if (!ok && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${LS_PREFIX}test_${testId}`, JSON.stringify(record));
    } catch {
      // ignore quota
    }
  }
}

export async function getCachedTestBundle<T = unknown>(testId: string): Promise<T | null> {
  const rec = await idbGet<{ testId: string; cachedAt: number; bundle: T }>(STORE_TESTS, testId);
  if (rec?.bundle) return rec.bundle;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${LS_PREFIX}test_${testId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { bundle?: T };
        return parsed.bundle || null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Clears cached test bundles (IndexedDB + localStorage fallback) and Service Worker
 * API SWR cache so a fresh Sheet Sync reflects renamed tabs, Stage hierarchy, and
 * newly populated question sets immediately. Never deletes student drafts or queued submissions.
 */
export async function clearStaleCachesForFreshSync(): Promise<void> {
  const db = await openCbtDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TESTS, 'readwrite');
        tx.objectStore(STORE_TESTS).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  if (typeof window !== 'undefined') {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(`${LS_PREFIX}test_`)) toRemove.push(k);
      }
      toRemove.forEach((k) => window.localStorage.removeItem(k));
    } catch {
      // ignore storage errors
    }
    if ('caches' in window) {
      try {
        const keys = await window.caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith('scorevault-api-swr'))
            .map((k) => window.caches.delete(k))
        );
      } catch {
        // ignore Cache API errors
      }
    }
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        reg?.active?.postMessage({ type: 'SV_CLEAR_SWR_CACHE' });
        navigator.serviceWorker.controller?.postMessage({ type: 'SV_CLEAR_SWR_CACHE' });
      } catch {
        // ignore SW message errors
      }
    }
  }
}

export async function saveOfflineDraft(draft: Omit<OfflineCbtDraft, 'key'>): Promise<void> {
  const record: OfflineCbtDraft = {
    ...draft,
    key: `${draft.userId || 'anon'}__${draft.testId}`,
  };
  await idbPut(STORE_DRAFTS, record);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${LS_PREFIX}draft_${record.key}`, JSON.stringify(record));
    } catch {
      // ignore quota
    }
  }
}

export async function loadOfflineDraft(
  testId: string,
  userId: string
): Promise<OfflineCbtDraft | null> {
  const key = `${userId || 'anon'}__${testId}`;
  const fromIdb = await idbGet<OfflineCbtDraft>(STORE_DRAFTS, key);
  if (fromIdb) return fromIdb;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`${LS_PREFIX}draft_${key}`);
      if (raw) return JSON.parse(raw) as OfflineCbtDraft;
    } catch {
      return null;
    }
  }
  return null;
}

export async function clearOfflineDraft(testId: string, userId: string): Promise<void> {
  const key = `${userId || 'anon'}__${testId}`;
  await idbDelete(STORE_DRAFTS, key);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(`${LS_PREFIX}draft_${key}`);
    } catch {
      // ignore
    }
  }
}

/**
 * Prefetches the next 2-3 question images (e.g. Drive thumbnails at sz=s1200)
 * so students on low-internet connections see instant diagrams when advancing.
 */
export function prefetchQuestionImages(urls: Array<string | undefined | null>): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  // On slow 2G / Save-Data, avoid speculative prefetching beyond the immediate next image
  const maxPrefetch = isSlowOrSaveData() ? 1 : 3;
  let queued = 0;
  for (const raw of urls) {
    if (queued >= maxPrefetch) break;
    const base = String(raw || '').trim();
    if (!base) continue;
    if (!base.startsWith('/') && !base.startsWith('https://drive.google.com') && !base.startsWith('https://lh3.googleusercontent.com')) {
      continue;
    }
    const url = getAdaptiveDriveImageUrl(base);
    if (prefetchedUrls.has(url)) continue;
    prefetchedUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    queued++;
  }
}

function loadQueueFallback(): QueuedAttemptSubmission[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedAttemptSubmission[]) : [];
  } catch {
    return [];
  }
}

function saveQueueFallback(items: QueuedAttemptSubmission[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(items.slice(0, 50)));
  } catch (err) {
    captureMonitorEvent({
      severity: 'CRITICAL',
      category: 'Frontend',
      source: 'local_storage',
      errorCode: 'LOCAL_STORAGE_QUOTA',
      summary: 'Browser localStorage quota exceeded while saving offline submission queue.',
      context: { extra: err instanceof Error ? err.message : 'Quota exceeded' },
    });
  }
}

export async function getPendingSubmissions(): Promise<QueuedAttemptSubmission[]> {
  const idbItems = await idbGetAll<QueuedAttemptSubmission>(STORE_QUEUE);
  if (idbItems.length > 0) return idbItems;
  return loadQueueFallback();
}

export async function refreshPendingCount(): Promise<number> {
  const items = await getPendingSubmissions();
  currentStatus = { ...currentStatus, pendingSubmissions: items.length };
  notifyStatus();
  return items.length;
}

export async function verifySubmissionWithServer(
  item: QueuedAttemptSubmission
): Promise<{ ok: boolean; serverTimestamp?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false };
  }
  const user = auth.currentUser;
  if (!user) return { ok: false };
  try {
    const idToken = await user.getIdToken();
    const appCheck = await getAppCheckTokenHeader();
    const resp = await fetchWithTimeout(
      '/api/cbt/verify-submit',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          ...appCheck,
        },
        body: JSON.stringify({
          clientAttemptId: item.clientAttemptId,
          testId: item.testId,
          submittedAtClient: item.submittedAtClient,
          tabSwitchCount: item.tabSwitchCount,
          answersCount: item.answersCount,
          totalQuestions: item.totalQuestions,
          elapsedSeconds: item.elapsedSeconds,
          sectionTimes: item.sectionTimes || {},
        }),
      },
      7000
    );
    if (!resp.ok) {
      captureMonitorEvent({
        severity: resp.status >= 500 ? 'CRITICAL' : 'WARNING',
        category: 'Network',
        source: 'offline_submit',
        errorCode: `VERIFY_SUBMIT_HTTP_${resp.status}`,
        summary: `Server rejected test submission verification (HTTP ${resp.status}). Queued for retry.`,
        affected: { testId: item.testId },
        context: { httpStatus: resp.status },
      });
      return { ok: false };
    }
    const json = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      serverTimestamp?: string;
    };
    return { ok: Boolean(json.ok), serverTimestamp: json.serverTimestamp };
  } catch (err) {
    captureMonitorEvent({
      severity: 'WARNING',
      category: 'Network',
      source: 'offline_submit',
      errorCode: 'VERIFY_SUBMIT_NETWORK_FAIL',
      summary: 'Network interruption while verifying test submission. Queued safely offline.',
      affected: { testId: item.testId },
      context: { extra: err instanceof Error ? err.message : 'Fetch error' },
    });
    return { ok: false };
  }
}

export async function enqueueAttemptSubmission(
  item: Omit<QueuedAttemptSubmission, 'retries'>
): Promise<{ verified: boolean; queued: boolean; serverTimestamp?: string }> {
  const record: QueuedAttemptSubmission = { ...item, retries: 0 };
  const immediate = await verifySubmissionWithServer(record);
  if (immediate.ok) {
    setSyncIndicatorState('synced', immediate.serverTimestamp || new Date().toISOString());
    return { verified: true, queued: false, serverTimestamp: immediate.serverTimestamp };
  }

  // Persist offline so the submission is verified automatically when connectivity returns
  await idbPut(STORE_QUEUE, record);
  const existing = loadQueueFallback().filter((x) => x.clientAttemptId !== record.clientAttemptId);
  saveQueueFallback([...existing, record]);
  await refreshPendingCount();
  setSyncIndicatorState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'syncing');

  // Register Background Sync API so the outbox flushes even if the tab closes before reconnecting
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => {
        const syncMgr = (reg as ServiceWorkerRegistration & {
          sync?: { register: (tag: string) => Promise<void> };
        }).sync;
        return syncMgr?.register('scorevault-submission-sync');
      })
      .catch(() => undefined);
  }
  return { verified: false, queued: true };
}

let flushInFlight = false;
export async function flushPendingSubmissions(): Promise<number> {
  if (flushInFlight) return 0;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    setSyncIndicatorState('offline');
    return 0;
  }
  const items = await getPendingSubmissions();
  if (items.length === 0) {
    setSyncIndicatorState('synced');
    return 0;
  }
  flushInFlight = true;
  setSyncIndicatorState('syncing');
  startSyncJob({
    id: 'offline_outbox',
    label: 'Offline Queue',
    stage: 'Flushing Offline Outbox',
    total: items.length,
    unit: 'items',
    onRetry: () => {
      void flushPendingSubmissions();
    },
  });
  let verifiedCount = 0;
  let processed = 0;
  try {
    const remaining: QueuedAttemptSubmission[] = [];
    for (const item of items) {
      const res = await verifySubmissionWithServer(item);
      processed += 1;
      if (res.ok) {
        await idbDelete(STORE_QUEUE, item.clientAttemptId);
        verifiedCount++;
        if ((item.retries || 0) > 0) {
          captureMonitorEvent({
            severity: 'INFO',
            category: 'Network',
            source: 'offline_submit',
            errorCode: 'OFFLINE_RETRY_RECOVERED',
            summary: `Offline test submission recovered and verified after ${item.retries} retry attempt(s).`,
            affected: { testId: item.testId },
          });
        }
      } else {
        remaining.push({ ...item, retries: (item.retries || 0) + 1 });
      }
      updateSyncJob('offline_outbox', {
        stage: `Flushing Outbox`,
        completed: processed,
        total: items.length,
        unit: 'items',
      });
    }
    saveQueueFallback(remaining);
    currentStatus = {
      state: remaining.length === 0 ? 'synced' : 'offline',
      lastSyncedAt: verifiedCount > 0 ? new Date().toISOString() : currentStatus.lastSyncedAt,
      pendingSubmissions: remaining.length,
    };
    notifyStatus();
    if (remaining.length === 0) {
      completeSyncJob('offline_outbox', 'Outbox Synced', items.length, items.length);
    } else {
      failSyncJob(
        'offline_outbox',
        `${remaining.length} item(s) still queued — will retry automatically.`,
        {
          partial: verifiedCount > 0,
          stage: 'Outbox Waiting',
          logToErrorFlags: false,
          onRetry: () => {
            void flushPendingSubmissions();
          },
        }
      );
    }
    return verifiedCount;
  } finally {
    flushInFlight = false;
  }
}

let listenersAttached = false;
export function attachOfflineSyncListeners(): void {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;

  window.addEventListener('online', () => {
    setSyncIndicatorState('syncing');
    void flushPendingSubmissions();
  });
  window.addEventListener('offline', () => {
    setSyncIndicatorState('offline');
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if ((event.data as { type?: string } | null)?.type === 'SV_FLUSH_SUBMISSIONS') {
        void flushPendingSubmissions();
      }
    });
  }
  void refreshPendingCount();
  if (navigator.onLine) {
    void flushPendingSubmissions();
  }
}
