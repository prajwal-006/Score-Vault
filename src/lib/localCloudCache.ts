/**
 * Score Vault Local Cloud Cache (On-Device SWR Layer)
 *
 * Keeps non-sensitive public site metadata, navigation buttons, and the exam
 * catalog cached right on the user's device so Score Vault renders in 0ms on
 * repeat visits and weak/traveling networks while Firestore syncs silently in
 * the background.
 *
 * Security rule: NEVER store passwords, auth tokens, payment secrets, or
 * private admin/student PII here.
 */

const LS_PREFIX = 'sv_lc_v1_';
const MAX_LOCAL_ENTRY_BYTES = 420_000;

export const LOCAL_CLOUD_KEYS = {
  SITE_SETTINGS: 'site_settings',
  HUB_BUTTONS_PUB: 'hub_buttons_pub',
  UPSC_TREE_META_PUB: 'upsc_tree_meta_pub',
  AUTH_HINT: 'auth_display_hint',
  ACTIVE_EXAMS_PUB: 'active_exams_pub',
} as const;

export interface CachedAuthHint {
  uid: string;
  displayName: string;
  handle?: string;
  photoURL?: string;
}

export const LOCAL_CLOUD_IDB_KEYS = {
  UPSC_TREE_FULL_PUB: '__catalog_upsc_tree_pub__',
} as const;

interface StoredSnapshot<T> {
  savedAt: number;
  data: T;
}

export function saveLocalSnapshot<T>(key: string, data: T): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const payload: StoredSnapshot<T> = {
      savedAt: Date.now(),
      data,
    };
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_LOCAL_ENTRY_BYTES) {
      return false;
    }
    window.localStorage.setItem(`${LS_PREFIX}${key}`, serialized);
    return true;
  } catch {
    return false;
  }
}

export function loadLocalSnapshot<T>(key: string, maxAgeMs?: number): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${LS_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSnapshot<T>;
    if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) return null;
    if (
      typeof maxAgeMs === 'number' &&
      maxAgeMs > 0 &&
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt > maxAgeMs
    ) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function removeLocalSnapshot(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${LS_PREFIX}${key}`);
  } catch {
    // ignore storage restrictions
  }
}

/**
 * Strips heavy inline question arrays before persisting the exam tree skeleton
 * to localStorage so Frame-1 hydration stays tiny (<100KB). Full question sets
 * live in IndexedDB (`cacheTestBundle`) for instant offline test launches.
 */
export function compactCatalogNodes<T extends Record<string, unknown>>(nodes: T[]): T[] {
  return nodes.map((node) => {
    const copy = { ...node } as Record<string, unknown>;
    if (Array.isArray(copy.questions) && copy.questions.length > 0) {
      delete copy.questions;
    }
    return copy as T;
  });
}
