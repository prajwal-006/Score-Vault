import { Timestamp } from 'firebase/firestore';
import { computeDaysRemainingIST } from './istTime';
import type {
  PassPurchase,
  PushNotificationRecord,
  UserProfile,
} from '../types/platform';

const DAY_MS = 24 * 60 * 60 * 1000;
const EXPIRING_SOON_WINDOW_DAYS = 7;
const RECENTLY_EXPIRED_WINDOW_DAYS = 30;

function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'object') {
    const rec = value as { toMillis?: () => number; seconds?: number };
    if (typeof rec.toMillis === 'function') return rec.toMillis();
    if (typeof rec.seconds === 'number') return rec.seconds * 1000;
  }
  return 0;
}

function formatDateIstShort(ms: number): string {
  return new Date(ms).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Generates private, personalized in-app renewal notifications strictly for the
 * signed-in user based on their own passes. Never exposed to other users or
 * signed-out visitors, replacing legacy renewal emails.
 */
export function buildPersonalizedRenewalNotifications(params: {
  userId?: string | null;
  profile?: UserProfile | null;
  userPasses?: PassPurchase[];
  nowMs?: number;
}): PushNotificationRecord[] {
  const { userId, profile, userPasses = [], nowMs = Date.now() } = params;
  if (!userId || !profile) return [];

  const notifications: PushNotificationRecord[] = [];
  const seenKeys = new Set<string>();

  const hasActiveAllAccess = userPasses.some((pass) => {
    const expMs = toMillis(pass.validUntil);
    const hasNoCategoryRestriction = !pass.allowedCategories || pass.allowedCategories.length === 0;
    return pass.status === 'active' && expMs > nowMs && hasNoCategoryRestriction;
  });

  const activePassScopes = new Set<string>();
  for (const pass of userPasses) {
    const expMs = toMillis(pass.validUntil);
    if (pass.status === 'active' && expMs > nowMs) {
      activePassScopes.add((pass.planId || pass.planName || 'pass').toLowerCase());
    }
  }

  for (const pass of userPasses) {
    const expMs = toMillis(pass.validUntil);
    if (!expMs) continue;

    const passName = (pass.planName || 'Your Exam Pass').trim();
    const scopeKey = (pass.planId || passName).toLowerCase();
    const dateLabel = formatDateIstShort(expMs);
    const diffMs = expMs - nowMs;

    if (pass.status === 'active' && diffMs > 0) {
      const daysLeft = computeDaysRemainingIST(expMs, nowMs);
      if (daysLeft <= EXPIRING_SOON_WINDOW_DAYS) {
        const dedupeKey = `expiring_${scopeKey}_${dateLabel}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        const isUrgent = daysLeft <= 2;
        const createdAtMs = Math.max(nowMs - DAY_MS, expMs - EXPIRING_SOON_WINDOW_DAYS * DAY_MS);

        notifications.push({
          id: `personal_${dedupeKey}`,
          title:
            daysLeft <= 0
              ? `${passName} expires today`
              : `${passName} expires in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`,
          body: `Your access ends on ${dateLabel}. Renew anytime to keep your mocks, analytics, and progress active.`,
          actionUrl: '/passes',
          actionLabel: 'Renew Pass',
          audience: 'signed_in',
          priority: isUrgent ? 'urgent' : 'normal',
          ttlSeconds: 7 * 86400,
          sentByUid: 'system',
          sentByEmail: '',
          totalTargets: 1,
          deliveredCount: 1,
          failedCount: 0,
          isActive: true,
          isPersonal: true,
          createdAt: Timestamp.fromMillis(Math.min(nowMs, createdAtMs)),
        });
      }
    } else if (diffMs <= 0 && nowMs - expMs <= RECENTLY_EXPIRED_WINDOW_DAYS * DAY_MS) {
      if (hasActiveAllAccess || activePassScopes.has(scopeKey)) continue;
      const dedupeKey = `expired_${scopeKey}_${dateLabel}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      notifications.push({
        id: `personal_${dedupeKey}`,
        title: `${passName} has expired`,
        body: `Your pass ended on ${dateLabel}. Renew when you are ready to continue practicing.`,
        actionUrl: '/passes',
        actionLabel: 'Renew Pass',
        audience: 'signed_in',
        priority: 'normal',
        ttlSeconds: 30 * 86400,
        sentByUid: 'system',
        sentByEmail: '',
        totalTargets: 1,
        deliveredCount: 1,
        failedCount: 0,
        isActive: true,
        isPersonal: true,
        createdAt: Timestamp.fromMillis(expMs),
      });
    }
  }

  // Legacy single validUntil fallback (only when no explicit userPasses exist)
  if (userPasses.length === 0 && profile.validUntil) {
    const expMs = toMillis(profile.validUntil);
    if (expMs > 0) {
      const dateLabel = formatDateIstShort(expMs);
      const diffMs = expMs - nowMs;
      if (diffMs > 0) {
        const daysLeft = computeDaysRemainingIST(expMs, nowMs);
        if (daysLeft <= EXPIRING_SOON_WINDOW_DAYS) {
          notifications.push({
            id: `personal_legacy_expiring_${dateLabel}`,
            title:
              daysLeft <= 0
                ? 'Your Exam Pass expires today'
                : `Your Exam Pass expires in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`,
            body: `Your access ends on ${dateLabel}. Renew anytime to keep your tests and progress active.`,
            actionUrl: '/passes',
            actionLabel: 'Renew Pass',
            audience: 'signed_in',
            priority: daysLeft <= 2 ? 'urgent' : 'normal',
            ttlSeconds: 7 * 86400,
            sentByUid: 'system',
            sentByEmail: '',
            totalTargets: 1,
            deliveredCount: 1,
            failedCount: 0,
            isActive: true,
            isPersonal: true,
            createdAt: Timestamp.fromMillis(Math.min(nowMs, expMs - EXPIRING_SOON_WINDOW_DAYS * DAY_MS)),
          });
        }
      } else if (nowMs - expMs <= RECENTLY_EXPIRED_WINDOW_DAYS * DAY_MS) {
        notifications.push({
          id: `personal_legacy_expired_${dateLabel}`,
          title: 'Your Exam Pass has expired',
          body: `Your pass ended on ${dateLabel}. Renew anytime to restore full access.`,
          actionUrl: '/passes',
          actionLabel: 'Renew Pass',
          audience: 'signed_in',
          priority: 'normal',
          ttlSeconds: 30 * 86400,
          sentByUid: 'system',
          sentByEmail: '',
          totalTargets: 1,
          deliveredCount: 1,
          failedCount: 0,
          isActive: true,
          isPersonal: true,
          createdAt: Timestamp.fromMillis(expMs),
        });
      }
    }
  }

  return notifications.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}
