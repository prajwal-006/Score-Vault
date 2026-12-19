/**
 * Indian Standard Time (IST / UTC+05:30) normalization utilities.
 * Ensures unlockDate, purchasedOn, and expiresAt behave identically across all
 * devices, browsers, and UTC server environments.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';
export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000; // +05:30

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;

/** Returns current calendar date in IST as `YYYY-MM-DD`. */
export function getTodayIsoIST(nowMs = Date.now()): string {
  const ist = new Date(nowMs + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Converts a Date or timestamp into IST calendar date `YYYY-MM-DD`. */
export function toIsoDateIST(input: Date | number): string {
  const ms = input instanceof Date ? input.getTime() : input;
  if (!Number.isFinite(ms)) return '';
  return getTodayIsoIST(ms);
}

/** Parses `YYYY-MM-DD` (or ISO string) to `00:00:00.000+05:30` epoch ms. */
export function parseDateToIstStartMs(raw: unknown): number {
  const s = String(raw ?? '').trim();
  if (!s) return 0;
  const m = s.match(ISO_DATE_RE);
  if (m) {
    const [, y, mo, da] = m;
    const ms = Date.parse(`${y}-${mo}-${da}T00:00:00.000+05:30`);
    return Number.isFinite(ms) ? ms : 0;
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Parses `YYYY-MM-DD` (or ISO string) to `23:59:59.999+05:30` epoch ms. */
export function parseDateToIstEndOfDayMs(raw: unknown): { iso: string; ms: number } {
  const s = String(raw ?? '').trim();
  if (!s) return { iso: '', ms: 0 };
  const m = s.match(ISO_DATE_RE);
  if (m) {
    const [, y, mo, da] = m;
    const ms = Date.parse(`${y}-${mo}-${da}T23:59:59.999+05:30`);
    if (Number.isFinite(ms)) {
      return { iso: `${y}-${mo}-${da}`, ms };
    }
  }
  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) {
    return { iso: toIsoDateIST(parsed), ms: parsed };
  }
  return { iso: '', ms: 0 };
}

/** Formats any epoch ms or ISO string as readable IST date-time. */
export function formatIstDateTime(input: string | number | Date | null | undefined): string {
  if (!input) return '—';
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return '—';
  return `${dt.toLocaleString('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} IST`;
}

/** Computes whole days remaining relative to IST calendar midnight. */
export function computeDaysRemainingIST(expiresAtMs: number, nowMs = Date.now()): number {
  if (!expiresAtMs || expiresAtMs <= 0) return 999;
  const diff = expiresAtMs - nowMs;
  if (diff < 0) return 0;
  return Math.floor(diff / 86_400_000);
}

/** Formats epoch ms / Date / ISO string strictly as `YYYY-MM-DD HH:mm:ss IST`. */
export function formatIstTimestampExact(input: string | number | Date = Date.now()): string {
  const dt = input instanceof Date ? input : new Date(input);
  const ms = Number.isNaN(dt.getTime()) ? Date.now() : dt.getTime();
  const ist = new Date(ms + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const mo = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  const h = String(ist.getUTCHours()).padStart(2, '0');
  const mi = String(ist.getUTCMinutes()).padStart(2, '0');
  const s = String(ist.getUTCSeconds()).padStart(2, '0');
  return `${y}-${mo}-${d} ${h}:${mi}:${s} IST`;
}
