import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { savePermissionChoice } from './permissionsManager';
import type {
  ExamCategory,
  PushAudience,
  PushNotificationRecord,
  PushSubscriptionRecord,
} from '../types/platform';

const LOCAL_SUB_ID_KEY = 'sv_push_sub_id_v1';
const LOCAL_NOTIF_LAST_READ_KEY = 'sv_notif_last_read_ms_v1';

export const MAX_NOTIFICATION_RETENTION_MONTHS = 3;

export function getNotificationRetentionCutoffMs(nowMs = Date.now()): number {
  const cutoff = new Date(nowMs);
  cutoff.setMonth(cutoff.getMonth() - MAX_NOTIFICATION_RETENTION_MONTHS);
  return cutoff.getTime();
}

export function extractNotificationCreatedAtMs(createdAt: unknown): number | null {
  if (!createdAt) return null;
  if (typeof createdAt === 'number' && Number.isFinite(createdAt)) return createdAt;
  if (typeof createdAt === 'string') {
    const parsed = Date.parse(createdAt);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof createdAt === 'object') {
    const obj = createdAt as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  return null;
}

export function isNotificationWithinRetention(createdAt: unknown, nowMs = Date.now()): boolean {
  const createdMs = extractNotificationCreatedAtMs(createdAt);
  if (createdMs === null) return true; // Keep optimistic/pending local serverTimestamp records
  return createdMs >= getNotificationRetentionCutoffMs(nowMs);
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosSafariWithoutPwa(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isIos = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return isIos && !isStandalone;
}

function detectDeviceMeta(): {
  deviceType: PushSubscriptionRecord['deviceType'];
  platformLabel: string;
} {
  if (typeof navigator === 'undefined') {
    return { deviceType: 'unknown', platformLabel: 'Browser' };
  }
  const ua = navigator.userAgent;
  const isTablet = /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isMobile = /Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const deviceType: PushSubscriptionRecord['deviceType'] = isTablet
    ? 'tablet'
    : isMobile
    ? 'mobile'
    : 'desktop';

  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Mac OS/i.test(ua)
    ? 'macOS'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Device';

  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Edg\//i.test(ua)
    ? 'Chrome'
    : /Firefox\//i.test(ua)
    ? 'Firefox'
    : /Safari\//i.test(ua)
    ? 'Safari'
    : 'Browser';

  return {
    deviceType,
    platformLabel: `${os} ${browser}`.slice(0, 80),
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function computeSubDocId(endpoint: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(endpoint);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `sub_${hex.slice(0, 28)}`;
  }
  let hash = 0;
  for (let i = 0; i < endpoint.length; i++) {
    hash = (hash * 31 + endpoint.charCodeAt(i)) >>> 0;
  }
  return `sub_${hash.toString(16).padStart(12, '0')}`;
}

export async function fetchVapidPublicKey(): Promise<{
  publicKey: string;
  configuredViaEnv: boolean;
}> {
  const res = await fetch('/api/push/vapid-public-key');
  if (!res.ok) {
    throw new Error('Notification server is temporarily unavailable.');
  }
  return (await res.json()) as { publicKey: string; configuredViaEnv: boolean };
}

export async function getCurrentPushSubscriptionStatus(): Promise<{
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
}> {
  if (!isWebPushSupported()) {
    return { supported: false, permission: 'unsupported', subscribed: false };
  }
  const permission = Notification.permission;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    return {
      supported: true,
      permission,
      subscribed: Boolean(sub && permission === 'granted'),
    };
  } catch {
    return { supported: true, permission, subscribed: false };
  }
}

async function upsertSubscriptionToFirestore(params: {
  subId: string;
  endpoint: string;
  p256dh: string;
  authKey: string;
  userId?: string | null;
  userEmail?: string | null;
  isActive: boolean;
}): Promise<void> {
  const { deviceType, platformLabel } = detectDeviceMeta();
  const ref = doc(db, 'push_subscriptions', params.subId);
  const safeUid = params.userId ? params.userId.slice(0, 128) : '';
  const safeEmail = params.userEmail ? params.userEmail.slice(0, 200) : '';

  const payload = {
    id: params.subId,
    endpoint: params.endpoint.slice(0, 1200),
    p256dh: params.p256dh.slice(0, 256),
    auth: params.authKey.slice(0, 128),
    userId: safeUid,
    userEmail: safeEmail,
    deviceType,
    platformLabel,
    isActive: params.isActive,
    updatedAt: serverTimestamp(),
  };

  try {
    // Try updateDoc first to preserve immutable createdAt when re-enabling on same device
    await updateDoc(ref, payload);
  } catch {
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
    });
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out`));
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Registers this phone/browser for notifications and background Web Push alerts.
 * Works whether the visitor is signed in OR logged out, and never hangs on SW registration.
 */
export async function subscribeDeviceToWebPush(params?: {
  userId?: string | null;
  userEmail?: string | null;
}): Promise<{ ok: boolean; reason?: string; pushSynced?: boolean }> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return {
      ok: false,
      reason: isIosSafariWithoutPwa()
        ? 'On iPhone/iPad, tap Share → Add to Home Screen first to enable lock-screen alerts.'
        : 'Notifications are not supported in this browser.',
    };
  }

  // Trigger native browser permission prompt immediately while inside the user click gesture
  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = Notification.permission;
    }
  }

  if (permission !== 'granted') {
    savePermissionChoice('notifications', 'declined', params?.userId);
    return {
      ok: false,
      reason:
        permission === 'denied'
          ? 'Notifications are blocked in your browser site settings. Allow them from the lock icon in your address bar.'
          : 'Notification permission was not granted.',
    };
  }

  savePermissionChoice('notifications', 'allowed', params?.userId);

  // If browser supports Service Worker + PushManager, attempt background push sync with strict timeouts
  if (!isWebPushSupported()) {
    return { ok: true, pushSynced: false };
  }

  try {
    const { publicKey } = await withTimeout(fetchVapidPublicKey(), 3500, 'VAPID key');
    const appServerKey = urlBase64ToUint8Array(publicKey);

    const registration = await withTimeout(
      (async () => {
        const existing = await navigator.serviceWorker.getRegistration('/');
        if (existing?.active) return existing;
        const reg = existing || (await navigator.serviceWorker.register('/sw.js', { scope: '/' }));
        await navigator.serviceWorker.ready;
        return reg;
      })(),
      4000,
      'Service worker'
    );

    let subscription = await withTimeout(
      registration.pushManager.getSubscription(),
      2500,
      'Push lookup'
    );
    if (subscription) {
      // Re-subscribe if server VAPID key changed
      try {
        const existingKey = subscription.options?.applicationServerKey;
        if (existingKey) {
          const existingBytes = new Uint8Array(existingKey);
          const mismatch =
            existingBytes.length !== appServerKey.length ||
            existingBytes.some((b, idx) => b !== appServerKey[idx]);
          if (mismatch) {
            await subscription.unsubscribe();
            subscription = null;
          }
        }
      } catch {
        // keep existing
      }
    }

    if (!subscription) {
      subscription = await withTimeout(
        registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey as unknown as BufferSource,
        }),
        4000,
        'Push subscribe'
      );
    }

    const json = subscription.toJSON();
    const endpoint = json.endpoint || subscription.endpoint;
    const p256dh = json.keys?.p256dh || '';
    const authKey = json.keys?.auth || '';
    if (endpoint && p256dh && authKey) {
      const subId = await computeSubDocId(endpoint);
      await withTimeout(
        upsertSubscriptionToFirestore({
          subId,
          endpoint,
          p256dh,
          authKey,
          userId: params?.userId,
          userEmail: params?.userEmail,
          isActive: true,
        }),
        4000,
        'Push Firestore sync'
      );
      try {
        window.localStorage.setItem(LOCAL_SUB_ID_KEY, subId);
      } catch {
        // ignore storage errors
      }
      return { ok: true, pushSynced: true };
    }
  } catch {
    // Browser notifications are already granted and active even if SW background push isn't available in this environment
  }

  return { ok: true, pushSynced: false };
}

/**
 * Cleanly turns off phone/browser push alerts and remembers user's declined preference.
 */
export async function unsubscribeDeviceFromWebPush(userId?: string | null): Promise<void> {
  savePermissionChoice('notifications', 'declined', userId);
  if (!isWebPushSupported()) return;

  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = registration ? await registration.pushManager.getSubscription() : null;
    if (subscription) {
      const json = subscription.toJSON();
      const endpoint = json.endpoint || subscription.endpoint;
      const p256dh = json.keys?.p256dh || '';
      const authKey = json.keys?.auth || '';
      const subId = await computeSubDocId(endpoint);
      await subscription.unsubscribe().catch(() => undefined);
      if (endpoint && p256dh && authKey) {
        await upsertSubscriptionToFirestore({
          subId,
          endpoint,
          p256dh,
          authKey,
          userId: userId ?? '',
          userEmail: '',
          isActive: false,
        }).catch(() => undefined);
      }
    }
  } catch {
    // non-fatal
  }
}

/**
 * Silently links an already-active device push subscription to a user's UID when they sign in.
 * Never prompts for permission!
 */
export async function syncExistingPushSubscriptionIdentity(params: {
  userId: string;
  userEmail: string;
}): Promise<void> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = registration ? await registration.pushManager.getSubscription() : null;
    if (!subscription) return;
    const json = subscription.toJSON();
    const endpoint = json.endpoint || subscription.endpoint;
    const p256dh = json.keys?.p256dh || '';
    const authKey = json.keys?.auth || '';
    if (!endpoint || !p256dh || !authKey) return;
    const subId = await computeSubDocId(endpoint);
    await upsertSubscriptionToFirestore({
      subId,
      endpoint,
      p256dh,
      authKey,
      userId: params.userId,
      userEmail: params.userEmail,
      isActive: true,
    });
  } catch {
    // silent sync only
  }
}

export function getNotificationsLastReadMs(): number {
  try {
    const raw = window.localStorage.getItem(LOCAL_NOTIF_LAST_READ_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

export function markNotificationsReadNow(): number {
  const now = Date.now();
  try {
    window.localStorage.setItem(LOCAL_NOTIF_LAST_READ_KEY, String(now));
  } catch {
    // ignore storage errors
  }
  return now;
}

export function formatNotificationDateTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return 'Just now';
  const d = new Date(ms);
  const datePart = d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart}`;
}

/**
 * Live website notification inbox stream — works for BOTH logged-out visitors and signed-in users.
 * Enforces the 3-month max retention window and strips sender identity fields.
 */
export function subscribeToPublicNotifications(
  onData: (items: PushNotificationRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'push_notifications'),
    where('isActive', '==', true),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const nowMs = Date.now();
      const list = snap.docs
        .map((d) => {
          const data = d.data() as PushNotificationRecord;
          return {
            ...data,
            id: d.id,
            sentByUid: '',
            sentByEmail: '',
          };
        })
        .filter((item) => isNotificationWithinRetention(item.createdAt, nowMs))
        .sort((a, b) => {
          const ta = extractNotificationCreatedAtMs(a.createdAt) ?? 0;
          const tb = extractNotificationCreatedAtMs(b.createdAt) ?? 0;
          return tb - ta;
        })
        .slice(0, 100);
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeToAdminNotifications(
  onData: (items: PushNotificationRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'push_notifications'),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const nowMs = Date.now();
      onData(
        snap.docs
          .map((d) => ({
            ...(d.data() as PushNotificationRecord),
            id: d.id,
          }))
          .filter((item) => isNotificationWithinRetention(item.createdAt, nowMs))
      );
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeToAdminPushSubscriptions(
  onData: (items: PushSubscriptionRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'push_subscriptions'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          ...(d.data() as PushSubscriptionRecord),
          id: d.id,
        }))
      );
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function purgeExpiredPushNotifications(): Promise<number> {
  try {
    const snap = await getDocs(query(collection(db, 'push_notifications'), limit(1000)));
    const nowMs = Date.now();
    const expiredDocs = snap.docs.filter(
      (d) => !isNotificationWithinRetention((d.data() as { createdAt?: unknown }).createdAt, nowMs)
    );
    if (expiredDocs.length === 0) return 0;

    let deletedCount = 0;
    for (let i = 0; i < expiredDocs.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = expiredDocs.slice(i, i + 400);
      for (const docSnap of chunk) {
        batch.delete(docSnap.ref);
      }
      await batch.commit();
      deletedCount += chunk.length;
    }
    return deletedCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'push_notifications');
  }
}

export async function cleanupExpiredNotificationsViaApi(): Promise<number> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  if (!token) return 0;

  const res = await fetch('/api/admin/push/cleanup-expired', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw new Error('Could not clean up expired notifications.');
  }
  const data = (await res.json().catch(() => ({}))) as { deletedCount?: number };
  return typeof data.deletedCount === 'number' ? data.deletedCount : 0;
}

export async function sendAdminPushNotification(params: {
  title: string;
  body: string;
  actionUrl: string;
  actionLabel?: string;
  examCategory?: ExamCategory;
  audience: PushAudience;
  priority: 'normal' | 'urgent';
  ttlSeconds: number;
  sendPhonePush: boolean;
}): Promise<{
  ok: boolean;
  notificationId: string;
  totalTargets: number;
  deliveredCount: number;
  failedCount: number;
  expiredCleaned: number;
  expiredNotifsDeleted: number;
  configuredViaEnv: boolean;
}> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  if (!token) {
    throw new Error('Admin authentication required.');
  }

  const res = await fetch('/api/admin/push/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    ok?: boolean;
    notificationId?: string;
    totalTargets?: number;
    deliveredCount?: number;
    failedCount?: number;
    expiredCleaned?: number;
    expiredNotifsDeleted?: number;
    configuredViaEnv?: boolean;
  };

  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not send notification.');
  }

  return {
    ok: true,
    notificationId: data.notificationId || '',
    totalTargets: data.totalTargets || 0,
    deliveredCount: data.deliveredCount || 0,
    failedCount: data.failedCount || 0,
    expiredCleaned: data.expiredCleaned || 0,
    expiredNotifsDeleted: data.expiredNotifsDeleted || 0,
    configuredViaEnv: Boolean(data.configuredViaEnv),
  };
}

export async function scheduleAdminPushNotification(params: {
  scheduleId: string;
  title: string;
  body: string;
  actionUrl: string;
  actionLabel?: string;
  examCategory?: ExamCategory;
  audience: PushAudience;
  priority: 'normal' | 'urgent';
  sendAtIso: string;
  sendNowCopy?: boolean;
}): Promise<{
  ok: boolean;
  scheduledJobId: string;
  sendAtIso: string;
  targetCount: number;
  sentImmediately: boolean;
  deliveredCount: number;
}> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  if (!token) {
    throw new Error('Admin authentication required.');
  }

  const res = await fetch('/api/admin/push/schedule', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    ok?: boolean;
    scheduledJobId?: string;
    sendAtIso?: string;
    targetCount?: number;
    sentImmediately?: boolean;
    deliveredCount?: number;
  };

  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Could not schedule push notification.');
  }

  return {
    ok: true,
    scheduledJobId: data.scheduledJobId || '',
    sendAtIso: data.sendAtIso || params.sendAtIso,
    targetCount: data.targetCount || 0,
    sentImmediately: Boolean(data.sentImmediately),
    deliveredCount: data.deliveredCount || 0,
  };
}

export async function deleteAdminPushNotification(notifId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'push_notifications', notifId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `push_notifications/${notifId}`);
  }
}

export async function setAdminPushNotificationActive(
  notifId: string,
  isActive: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'push_notifications', notifId), { isActive });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `push_notifications/${notifId}`);
  }
}
