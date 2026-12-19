export type TestDifficultyLabel = 'Easy' | 'Medium' | 'Hard';

export interface TestExtendedMeta {
  unlockDate?: string; // YYYY-MM-DD
  difficulty?: TestDifficultyLabel;
  badgeText?: string;
}

export type TestDisplayState = 'hidden' | 'coming_soon' | 'live';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function isTestMetaMarker(entry: unknown): boolean {
  return Boolean(
    entry &&
      typeof entry === 'object' &&
      (entry as Record<string, unknown>).kind === 'test_meta_v1'
  );
}

/**
 * Extracts extended display controls stored safely inside `mainsPrompts[0]`
 * (preserving existing Firestore collection & rules without modifying `firestore.rules`).
 */
export function extractTestExtendedMeta(source?: {
  unlockDate?: string;
  difficulty?: TestDifficultyLabel;
  badgeText?: string;
  mainsPrompts?: unknown[];
}): TestExtendedMeta {
  const out: TestExtendedMeta = {};
  if (!source) return out;

  if (Array.isArray(source.mainsPrompts) && source.mainsPrompts.length > 0) {
    const first = source.mainsPrompts[0];
    if (isTestMetaMarker(first)) {
      const obj = first as Record<string, unknown>;
      if (typeof obj.unlockDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.unlockDate.trim())) {
        out.unlockDate = obj.unlockDate.trim();
      }
      if (obj.difficulty === 'Easy' || obj.difficulty === 'Medium' || obj.difficulty === 'Hard') {
        out.difficulty = obj.difficulty;
      }
      if (typeof obj.badgeText === 'string' && obj.badgeText.trim()) {
        out.badgeText = obj.badgeText.trim().slice(0, 32);
      }
    }
  }

  // Explicit top-level values take precedence (e.g. on converted MockTest objects)
  if (typeof source.unlockDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(source.unlockDate.trim())) {
    out.unlockDate = source.unlockDate.trim();
  }
  if (
    source.difficulty === 'Easy' ||
    source.difficulty === 'Medium' ||
    source.difficulty === 'Hard'
  ) {
    out.difficulty = source.difficulty;
  }
  if (typeof source.badgeText === 'string' && source.badgeText.trim()) {
    out.badgeText = source.badgeText.trim().slice(0, 32);
  }
  return out;
}

/**
 * Builds the compact marker object written to `mainsPrompts[0]` when any
 * extended display control is set on a Prelims MCQ test.
 */
export function buildTestMetaMarker(meta: TestExtendedMeta): Record<string, string> | null {
  const marker: Record<string, string> = { kind: 'test_meta_v1' };
  let hasAny = false;
  if (meta.unlockDate && /^\d{4}-\d{2}-\d{2}$/.test(meta.unlockDate)) {
    marker.unlockDate = meta.unlockDate;
    hasAny = true;
  }
  if (meta.difficulty === 'Easy' || meta.difficulty === 'Medium' || meta.difficulty === 'Hard') {
    marker.difficulty = meta.difficulty;
    hasAny = true;
  }
  if (meta.badgeText && meta.badgeText.trim()) {
    marker.badgeText = meta.badgeText.trim().slice(0, 32);
    hasAny = true;
  }
  return hasAny ? marker : null;
}

/**
 * Parses `isVisible` spreadsheet values (`Yes`/`True`/`1` -> visible, `No`/`False`/`0` -> hidden, blank -> visible).
 */
export function normalizeIsVisible(raw: unknown): { value: boolean; recognized: boolean } {
  if (typeof raw === 'boolean') return { value: raw, recognized: true };
  if (typeof raw === 'number') {
    if (raw === 1) return { value: true, recognized: true };
    if (raw === 0) return { value: false, recognized: true };
  }
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return { value: true, recognized: true };
  if (['yes', 'y', 'true', '1', 'visible', 'live', 'show', 'published', 'public'].includes(s)) {
    return { value: true, recognized: true };
  }
  if (['no', 'n', 'false', '0', 'hidden', 'hide', 'draft', 'internal', 'off'].includes(s)) {
    return { value: false, recognized: true };
  }
  return { value: true, recognized: false };
}

/**
 * Parses `unlockDate` (`YYYY-MM-DD`, Excel serial date number, Date, or blank).
 */
export function normalizeUnlockDate(raw: unknown): { value?: string; valid: boolean } {
  if (raw === null || raw === undefined) return { value: undefined, valid: true };
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return { value: `${y}-${m}-${d}`, valid: true };
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 20000 && raw < 90000) {
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return { value: `${y}-${m}-${d}`, valid: true };
  }
  const str = String(raw).trim();
  if (!str) return { value: undefined, valid: true };
  const match = str.match(ISO_DATE_RE);
  if (!match) return { valid: false };
  const [, y, mo, da] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(da);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return { valid: false };
  }
  return { value: `${y}-${mo}-${da}`, valid: true };
}

/**
 * Parses `difficulty` (`Easy`, `Medium`, `Hard`, or blank).
 */
export function normalizeDifficulty(raw: unknown): {
  value?: TestDifficultyLabel;
  valid: boolean;
} {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return { value: undefined, valid: true };
  if (['easy', 'foundation', 'beginner'].includes(s)) return { value: 'Easy', valid: true };
  if (['medium', 'moderate', 'intermediate', 'med'].includes(s)) {
    return { value: 'Medium', valid: true };
  }
  if (['hard', 'difficult', 'advanced'].includes(s)) return { value: 'Hard', valid: true };
  return { valid: false };
}

/**
 * Parses optional positive numeric cell (`durationMins`, `positiveMarks`, `negativeMarks`).
 */
export function normalizeOptionalNumber(
  raw: unknown,
  min: number,
  max: number
): { value?: number; valid: boolean } {
  if (raw === null || raw === undefined) return { value: undefined, valid: true };
  const str = String(raw).trim();
  if (!str) return { value: undefined, valid: true };
  const num = Number(str);
  if (!Number.isFinite(num) || num < min || num > max) return { valid: false };
  return { value: num, valid: true };
}

export function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatUnlockDateDisplay(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  const [, y, mo, da] = m;
  const monthLabel = MONTHS_SHORT[Number(mo) - 1] || mo;
  return `${da} ${monthLabel} ${y}`;
}

/**
 * Zero-cost frontend display state resolver (no cron jobs or cloud functions needed):
 * 1. `isVisible = false` (`isPublished === false`) -> `'hidden'`
 * 2. `isVisible = true` && `unlockDate` in the future -> `'coming_soon'` (`"Unlocks on DD MMM YYYY"`)
 * 3. `isVisible = true` && (`unlockDate` today, past, or blank) -> `'live'`
 */
export function resolveTestDisplayState(opts: {
  isPublished?: boolean;
  unlockDate?: string;
  todayIso?: string;
}): {
  state: TestDisplayState;
  unlockDateFormatted?: string;
} {
  if (opts.isPublished === false) {
    return { state: 'hidden' };
  }
  const today = opts.todayIso || getTodayIsoLocal();
  if (opts.unlockDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.unlockDate)) {
    if (opts.unlockDate > today) {
      return {
        state: 'coming_soon',
        unlockDateFormatted: formatUnlockDateDisplay(opts.unlockDate),
      };
    }
  }
  return { state: 'live' };
}

export function getDifficultyBadgeClasses(difficulty?: TestDifficultyLabel): string {
  if (difficulty === 'Easy') {
    return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
  }
  if (difficulty === 'Hard') {
    return 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
  return 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
}
