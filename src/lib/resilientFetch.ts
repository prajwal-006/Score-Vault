/**
 * Resilient networking & bandwidth-awareness helpers for slow, fluctuating,
 * weak (2G/3G), and traveling internet connections.
 */

export type NetworkQuality = 'online' | 'weak' | 'offline';

interface NetworkInformationLike extends EventTarget {
  effectiveType?: string;
  saveData?: boolean;
  rtt?: number;
}

function getConnection(): NetworkInformationLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & {
    connection?: NetworkInformationLike;
    mozConnection?: NetworkInformationLike;
    webkitConnection?: NetworkInformationLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection;
}

export function isSlowOrSaveData(): boolean {
  const conn = getConnection();
  if (!conn) return false;
  if (conn.saveData) return true;
  const eff = String(conn.effectiveType || '').toLowerCase();
  return eff === 'slow-2g' || eff === '2g' || eff === '3g' || (typeof conn.rtt === 'number' && conn.rtt > 600);
}

export function getNetworkQuality(): NetworkQuality {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
  if (isSlowOrSaveData()) return 'weak';
  return 'online';
}

export function subscribeNetworkQuality(onChange: (q: NetworkQuality) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const emit = () => onChange(getNetworkQuality());
  window.addEventListener('online', emit);
  window.addEventListener('offline', emit);
  const conn = getConnection();
  conn?.addEventListener?.('change', emit);
  emit();
  return () => {
    window.removeEventListener('online', emit);
    window.removeEventListener('offline', emit);
    conn?.removeEventListener?.('change', emit);
  };
}

/**
 * Adaptive Drive thumbnail sizing:
 * Uses lightweight `sz=s800` on slow/save-data connections, `sz=s1200` on fast Wi-Fi/4G.
 */
export function getAdaptiveDriveImageUrl(url: string): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (!raw.includes('drive.google.com/thumbnail')) return raw;
  const targetSize = isSlowOrSaveData() ? 's800' : 's1200';
  if (/[?&]sz=s\d+/i.test(raw)) {
    return raw.replace(/([?&]sz=)s\d+/i, `$1${targetSize}`);
  }
  return `${raw}${raw.includes('?') ? '&' : '?'}sz=${targetSize}`;
}

/** Wraps fetch with a strict AbortController timeout so slow cell towers never hang the UI. */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 7000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const callerSignal = init.signal;
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Resilient fetch with exponential backoff + jitter (e.g. 1s -> 2s -> 4s -> 8s).
 * Skips retry for deterministic 4xx errors (except 408 timeout / 429 rate-limit).
 */
export async function fetchWithRetry(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options?: {
    timeoutMs?: number;
    retries?: number;
    baseDelayMs?: number;
  }
): Promise<Response> {
  const timeoutMs = options?.timeoutMs ?? 7000;
  const maxRetries = options?.retries ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 1000;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const resp = await fetchWithTimeout(input, init, timeoutMs);
      if (
        resp.ok ||
        (resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429)
      ) {
        return resp;
      }
      if (attempt === maxRetries) return resp;
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) throw err;
    }
    const exp = Math.min(8000, baseDelayMs * Math.pow(2, attempt));
    const jitter = Math.floor(Math.random() * 400);
    await new Promise((r) => window.setTimeout(r, exp + jitter));
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed after retries.');
}
