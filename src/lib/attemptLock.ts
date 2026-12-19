/**
 * Single-Active-Attempt Guard
 * Prevents opening the same mock test simultaneously across multiple browser tabs/windows.
 * Uses a per-tab sessionId stored in sessionStorage (so refreshing the SAME tab preserves
 * ownership), localStorage for cross-tab persistence, and BroadcastChannel for instant
 * conflict detection and clean takeover.
 */

const LOCK_PREFIX = 'sv_attempt_lock_v1_';
const TAB_ID_KEY = 'sv_tab_session_id_v1';
const CHANNEL_NAME = 'scorevault_attempt_lock_channel_v1';
const LOCK_STALE_MS = 20_000;
export const LOCK_HEARTBEAT_MS = 5_000;

export interface AttemptLockRecord {
  testId: string;
  userId: string;
  tabId: string;
  updatedAt: number;
}

type LockChannelMessage =
  | { type: 'HEARTBEAT' | 'ACQUIRE' | 'TAKEOVER'; record: AttemptLockRecord }
  | { type: 'RELEASE'; testId: string; userId: string; tabId: string };

let cachedTabId: string | null = null;

export function getTabSessionId(): string {
  if (cachedTabId) return cachedTabId;
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = window.sessionStorage.getItem(TAB_ID_KEY);
    if (existing) {
      cachedTabId = existing;
      return existing;
    }
    const created = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(TAB_ID_KEY, created);
    cachedTabId = created;
    return created;
  } catch {
    cachedTabId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return cachedTabId;
  }
}

function lockStorageKey(userId: string, testId: string): string {
  return `${LOCK_PREFIX}${userId || 'guest'}_${testId}`;
}

function readLock(userId: string, testId: string): AttemptLockRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(lockStorageKey(userId, testId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AttemptLockRecord>;
    if (!parsed.tabId || typeof parsed.updatedAt !== 'number') return null;
    if (Date.now() - parsed.updatedAt > LOCK_STALE_MS) return null;
    return parsed as AttemptLockRecord;
  } catch {
    return null;
  }
}

function writeLock(record: AttemptLockRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      lockStorageKey(record.userId, record.testId),
      JSON.stringify(record)
    );
  } catch {
    // ignore storage quota errors
  }
}

function removeLock(userId: string, testId: string, tabId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readLock(userId, testId);
    if (current && current.tabId === tabId) {
      window.localStorage.removeItem(lockStorageKey(userId, testId));
    }
  } catch {
    // ignore storage errors
  }
}

function createChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(CHANNEL_NAME);
  } catch {
    return null;
  }
}

export interface AttemptLockController {
  acquire: (forceTakeover?: boolean) => boolean;
  heartbeat: () => void;
  release: () => void;
  subscribe: (onConflict: () => void) => () => void;
}

export function createAttemptLockController(
  userId: string,
  testId: string
): AttemptLockController {
  const tabId = getTabSessionId();
  const safeUser = userId || 'guest';

  const makeRecord = (): AttemptLockRecord => ({
    testId,
    userId: safeUser,
    tabId,
    updatedAt: Date.now(),
  });

  const broadcast = (msg: LockChannelMessage) => {
    const ch = createChannel();
    if (!ch) return;
    try {
      ch.postMessage(msg);
    } finally {
      ch.close();
    }
  };

  return {
    acquire(forceTakeover = false) {
      const existing = readLock(safeUser, testId);
      if (existing && existing.tabId !== tabId && !forceTakeover) {
        return false;
      }
      const record = makeRecord();
      writeLock(record);
      broadcast({ type: forceTakeover ? 'TAKEOVER' : 'ACQUIRE', record });
      return true;
    },
    heartbeat() {
      const existing = readLock(safeUser, testId);
      if (existing && existing.tabId !== tabId) return;
      const record = makeRecord();
      writeLock(record);
      broadcast({ type: 'HEARTBEAT', record });
    },
    release() {
      removeLock(safeUser, testId, tabId);
      broadcast({ type: 'RELEASE', testId, userId: safeUser, tabId });
    },
    subscribe(onConflict) {
      const ch = createChannel();
      const onChannelMessage = (ev: MessageEvent<LockChannelMessage>) => {
        const msg = ev.data;
        if (!msg) return;
        if (
          (msg.type === 'ACQUIRE' || msg.type === 'TAKEOVER') &&
          msg.record.userId === safeUser &&
          msg.record.testId === testId &&
          msg.record.tabId !== tabId
        ) {
          onConflict();
        }
      };
      if (ch) {
        ch.addEventListener('message', onChannelMessage);
      }

      const key = lockStorageKey(safeUser, testId);
      const onStorage = (ev: StorageEvent) => {
        if (ev.key !== key || !ev.newValue) return;
        try {
          const rec = JSON.parse(ev.newValue) as AttemptLockRecord;
          if (rec && rec.tabId && rec.tabId !== tabId) {
            onConflict();
          }
        } catch {
          // ignore
        }
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('storage', onStorage);
      }

      return () => {
        if (ch) {
          ch.removeEventListener('message', onChannelMessage);
          ch.close();
        }
        if (typeof window !== 'undefined') {
          window.removeEventListener('storage', onStorage);
        }
      };
    },
  };
}
