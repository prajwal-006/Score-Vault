import { getTodayIsoIST, toIsoDateIST } from './istTime';

export type TestDifficultyLabel = 'Easy' | 'Medium' | 'Hard';
export type CatalogTestStatus = 'live' | 'coming_soon' | 'hidden' | 'draft';
export type UnifiedTestAccess = 'Open' | 'Locked';

export interface TestExtendedMeta {
  unlockDate?: string; // YYYY-MM-DD
  difficulty?: TestDifficultyLabel;
  badgeText?: string;
  catalogCategory?: string;
  catalogExam?: string;
  catalogSubExam?: string;
  catalogStage?: string;
  catalogDivision?: string;
  catalogAccess?: UnifiedTestAccess;
  catalogDisplayOrder?: number;
  catalogStatus?: CatalogTestStatus;
}

const UNIVERSAL_STAGE_TOKEN =
  '(?:prelims?|pre|mains?|main|tier\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|paper\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|phase\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|cbt\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|stage\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|part\\s*[-–]?\\s*(?:[1-9]|i{1,3}|iv|v)|session\\s*[-–]?\\s*[1-9]|slot\\s*[-–]?\\s*[1-9]|round\\s*[-–]?\\s*[1-9]|level\\s*[-–]?\\s*[1-9]|module\\s*[-–]?\\s*[1-9]|shift\\s*[-–]?\\s*[1-9]|interview|descriptive|skill\\s*test|typing(?:\\s*test)?|essay|gs(?:\\s*[-–]?\\s*(?:[1-4]|i{1,3}|iv))?|csat|optional)(?:\\s+(?:19|20)\\d{2})?';

/**
 * Splits Sub-Exam values like "SBI Clerk - Prelims", "SSC CGL - Tier 1",
 * "RRB NTPC (CBT 2)", or "IBPS PO - Pre 2025" into parent Sub-Exam and child Stage.
 * An explicit Stage column always takes precedence.
 */
export function splitSubExamAndStage(
  rawSubExam?: string,
  explicitStage?: string
): { subExam: string; stage: string } {
  const cleanExplicit = (explicitStage || '').trim();
  const cleanSub = (rawSubExam || '').trim();
  if (cleanExplicit) {
    return {
      subExam: (cleanSub || 'Tests').slice(0, 80),
      stage: cleanExplicit.slice(0, 48),
    };
  }
  const sepRe = new RegExp(`^(.+?)\\s*[-–—:|/]\\s*(${UNIVERSAL_STAGE_TOKEN})$`, 'i');
  const sepMatch = cleanSub.match(sepRe);
  if (sepMatch?.[1] && sepMatch?.[2]) {
    return {
      subExam: sepMatch[1].trim().slice(0, 80),
      stage: sepMatch[2].trim().slice(0, 48),
    };
  }
  const parenRe = new RegExp(`^(.+?)\\s*\\(\\s*(${UNIVERSAL_STAGE_TOKEN})\\s*\\)\\s*$`, 'i');
  const parenMatch = cleanSub.match(parenRe);
  if (parenMatch?.[1] && parenMatch?.[2]) {
    return {
      subExam: parenMatch[1].trim().slice(0, 80),
      stage: parenMatch[2].trim().slice(0, 48),
    };
  }
  return {
    subExam: (cleanSub || 'Tests').slice(0, 80),
    stage: '',
  };
}

/**
 * Splits an explicit flow/breadcrumb path cell (e.g.
 * "Banking > SBI > SBI Clerk > Prelims > Full Length") into trimmed segments.
 */
export function splitFlowPath(rawPath?: string): string[] {
  const clean = (rawPath || '').trim();
  if (!clean) return [];
  const parts = clean
    .split(/\s*(?:>|->|→|»|\||\/)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length >= 2 ? parts : [];
}

/**
 * Dynamically detects parent -> child stage pairs inside the same exam even when
 * stage labels are custom (not in the standard token list). If 2+ distinct suffixes
 * share the same parent prefix before a spaced separator (or match an existing parent
 * sub-exam name), they are automatically grouped under that parent Sub-Exam.
 */
export function groupSubExamsBySharedPrefix<T>(
  items: T[],
  getSubExam: (item: T) => string,
  getStage: (item: T) => string
): Array<{ item: T; subExam: string; stage: string }> {
  const splitCandidate = (raw: string): { parent: string; child: string } | null => {
    const clean = raw.trim();
    const spaced = clean.match(/^(.+?)\s+(?:[-–—:|/])\s+(.+)$/);
    if (spaced?.[1] && spaced?.[2]) {
      return { parent: spaced[1].trim(), child: spaced[2].trim() };
    }
    const paren = clean.match(/^(.+?)\s*\(([^()]{2,40})\)\s*$/);
    if (paren?.[1] && paren?.[2]) {
      return { parent: paren[1].trim(), child: paren[2].trim() };
    }
    return null;
  };

  const existingParents = new Set<string>();
  const prefixChildren = new Map<string, Set<string>>();

  for (const item of items) {
    const sub = getSubExam(item).trim();
    const stage = getStage(item).trim();
    if (stage && sub) {
      existingParents.add(sub.toLowerCase());
      continue;
    }
    if (!sub) continue;
    const cand = splitCandidate(sub);
    if (!cand) {
      existingParents.add(sub.toLowerCase());
      continue;
    }
    const pk = cand.parent.toLowerCase();
    let set = prefixChildren.get(pk);
    if (!set) {
      set = new Set<string>();
      prefixChildren.set(pk, set);
    }
    set.add(cand.child.toLowerCase());
  }

  return items.map((item) => {
    const sub = getSubExam(item).trim();
    const stage = getStage(item).trim();
    if (stage) return { item, subExam: sub || 'Tests', stage };
    const cand = splitCandidate(sub);
    if (cand) {
      const pk = cand.parent.toLowerCase();
      const childCount = prefixChildren.get(pk)?.size ?? 0;
      if (childCount >= 2 || existingParents.has(pk)) {
        return {
          item,
          subExam: cand.parent.slice(0, 80),
          stage: cand.child.slice(0, 48),
        };
      }
    }
    return { item, subExam: (sub || 'Tests').slice(0, 80), stage: '' };
  });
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
      if (typeof obj.catalogCategory === 'string' && obj.catalogCategory.trim()) {
        out.catalogCategory = obj.catalogCategory.trim().slice(0, 64);
      }
      if (typeof obj.catalogExam === 'string' && obj.catalogExam.trim()) {
        out.catalogExam = obj.catalogExam.trim().slice(0, 80);
      }
      if (typeof obj.catalogSubExam === 'string' && obj.catalogSubExam.trim()) {
        out.catalogSubExam = obj.catalogSubExam.trim().slice(0, 80);
      }
      if (typeof obj.catalogStage === 'string' && obj.catalogStage.trim()) {
        out.catalogStage = obj.catalogStage.trim().slice(0, 48);
      }
      if (typeof obj.catalogDivision === 'string' && obj.catalogDivision.trim()) {
        out.catalogDivision = obj.catalogDivision.trim().slice(0, 48);
      }
      if (obj.catalogAccess === 'Open' || obj.catalogAccess === 'Locked') {
        out.catalogAccess = obj.catalogAccess;
      }
      if (
        typeof obj.catalogDisplayOrder === 'number' &&
        Number.isFinite(obj.catalogDisplayOrder) &&
        obj.catalogDisplayOrder >= 0
      ) {
        out.catalogDisplayOrder = Math.floor(obj.catalogDisplayOrder);
      } else if (
        typeof obj.catalogDisplayOrder === 'string' &&
        /^\d+$/.test(obj.catalogDisplayOrder.trim())
      ) {
        out.catalogDisplayOrder = Math.floor(Number(obj.catalogDisplayOrder.trim()));
      }
      if (
        obj.catalogStatus === 'live' ||
        obj.catalogStatus === 'coming_soon' ||
        obj.catalogStatus === 'hidden' ||
        obj.catalogStatus === 'draft'
      ) {
        out.catalogStatus = obj.catalogStatus;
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
export function buildTestMetaMarker(
  meta: TestExtendedMeta
): Record<string, string | number> | null {
  const marker: Record<string, string | number> = { kind: 'test_meta_v1' };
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
  if (meta.catalogCategory && meta.catalogCategory.trim()) {
    marker.catalogCategory = meta.catalogCategory.trim().slice(0, 64);
    hasAny = true;
  }
  if (meta.catalogExam && meta.catalogExam.trim()) {
    marker.catalogExam = meta.catalogExam.trim().slice(0, 80);
    hasAny = true;
  }
  if (meta.catalogSubExam && meta.catalogSubExam.trim()) {
    marker.catalogSubExam = meta.catalogSubExam.trim().slice(0, 80);
    hasAny = true;
  }
  if (meta.catalogStage && meta.catalogStage.trim()) {
    marker.catalogStage = meta.catalogStage.trim().slice(0, 48);
    hasAny = true;
  }
  if (meta.catalogDivision && meta.catalogDivision.trim()) {
    marker.catalogDivision = meta.catalogDivision.trim().slice(0, 48);
    hasAny = true;
  }
  if (meta.catalogAccess === 'Open' || meta.catalogAccess === 'Locked') {
    marker.catalogAccess = meta.catalogAccess;
    hasAny = true;
  }
  if (
    typeof meta.catalogDisplayOrder === 'number' &&
    Number.isFinite(meta.catalogDisplayOrder) &&
    meta.catalogDisplayOrder >= 0
  ) {
    marker.catalogDisplayOrder = Math.floor(meta.catalogDisplayOrder);
    hasAny = true;
  }
  if (
    meta.catalogStatus === 'live' ||
    meta.catalogStatus === 'coming_soon' ||
    meta.catalogStatus === 'hidden' ||
    meta.catalogStatus === 'draft'
  ) {
    marker.catalogStatus = meta.catalogStatus;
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
    return { value: toIsoDateIST(raw), valid: true };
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
  return getTodayIsoIST();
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

/**
 * Formats verbose test titles (e.g. "Prelims Full Length Test Part 1",
 * "SBI Clerk Prelims Mock Test #2", "Mains Sectional Test - 3") into concise
 * student-facing labels ("Test 1", "Test 2", "Test 3") since the website's
 * navigation flow already communicates exam, stage, and test type.
 */
export function formatShortTestTitle(rawTitle?: string, fallbackIndex?: number): string {
  const clean = (rawTitle || '').trim();
  if (!clean) {
    return typeof fallbackIndex === 'number' && fallbackIndex >= 0
      ? `Test ${fallbackIndex + 1}`
      : 'Test';
  }

  // Prefer explicit "Test N" / "Mock N" / "Paper N" / "Set N" / "Part N" numbering.
  // Use the last match for "part" when no digit follows "test" (e.g. "Prelims Full Length Test Part 1" -> "Test 1").
  const testNumMatch = clean.match(/\b(?:mock\s*test|full[\s-]*length\s*test|sectional\s*test|test)\s*[-#:]?\s*(\d{1,3})\b/i);
  if (testNumMatch?.[1]) {
    const n = Number.parseInt(testNumMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return `Test ${n}`;
  }

  const partOrSetMatch = clean.match(/\b(?:part|mock|paper|set|series)\s*[-#:]?\s*(\d{1,3})\b/i);
  if (partOrSetMatch?.[1]) {
    const n = Number.parseInt(partOrSetMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return `Test ${n}`;
  }

  const hashMatch = clean.match(/#\s*(\d{1,3})\b/);
  if (hashMatch?.[1]) {
    const n = Number.parseInt(hashMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return `Test ${n}`;
  }

  const trailingMatch = clean.match(/(?:^|[\s\-–—:|])(\d{1,3})$/);
  if (trailingMatch?.[1]) {
    const n = Number.parseInt(trailingMatch[1], 10);
    if (Number.isFinite(n) && n > 0) return `Test ${n}`;
  }

  if (typeof fallbackIndex === 'number' && fallbackIndex >= 0) {
    return `Test ${fallbackIndex + 1}`;
  }

  return clean;
}

