import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { ExamCategory, ScheduledTestAudience, ScheduledTestEvent } from '../types/platform';

const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const CALENDAR_OAUTH_APP_NAME = 'scorevault_calendar_oauth';

// Strictly in-memory OAuth access token cache (never stored in localStorage or sessionStorage)
let cachedCalendarAccessToken: string | null = null;
let cachedCalendarEmail: string | null = null;
let cachedCalendarOwnerUid: string | null = null;

type CalendarAuthListener = (state: { connected: boolean; email: string | null }) => void;
const authListeners = new Set<CalendarAuthListener>();

function notifyCalendarAuthListeners() {
  const snapshot = {
    connected: Boolean(cachedCalendarAccessToken),
    email: cachedCalendarEmail,
  };
  for (const listener of authListeners) {
    listener(snapshot);
  }
}

async function getIsolatedCalendarAuth() {
  const existing = getApps().find((a) => a.name === CALENDAR_OAUTH_APP_NAME);
  const calApp = existing ?? initializeApp(firebaseConfig, CALENDAR_OAUTH_APP_NAME);
  const calAuth = getAuth(calApp);
  calAuth.useDeviceLanguage();
  await setPersistence(calAuth, inMemoryPersistence).catch(() => {});
  return calAuth;
}

// Clear in-memory Google Calendar token whenever primary Firebase Auth signs out or switches user
onAuthStateChanged(auth, (user) => {
  const nextUid = user?.uid || null;
  const uidChanged =
    Boolean(cachedCalendarOwnerUid) && nextUid !== cachedCalendarOwnerUid;
  if ((!user || uidChanged) && (cachedCalendarAccessToken || cachedCalendarEmail)) {
    cachedCalendarAccessToken = null;
    cachedCalendarEmail = null;
    cachedCalendarOwnerUid = null;
    notifyCalendarAuthListeners();
  }
});

export function subscribeCalendarAuth(listener: CalendarAuthListener): () => void {
  authListeners.add(listener);
  listener({
    connected: Boolean(cachedCalendarAccessToken),
    email: cachedCalendarEmail,
  });
  return () => {
    authListeners.delete(listener);
  };
}

export function getCalendarAccessToken(): string | null {
  return cachedCalendarAccessToken;
}

export function getCalendarConnectedEmail(): string | null {
  return cachedCalendarEmail;
}

export function disconnectGoogleCalendar(): void {
  cachedCalendarAccessToken = null;
  cachedCalendarEmail = null;
  cachedCalendarOwnerUid = null;
  notifyCalendarAuthListeners();
}

export async function connectGoogleCalendar(): Promise<{
  accessToken: string;
  email: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.addScope(CALENDAR_EVENTS_SCOPE);
  provider.setCustomParameters({
    include_granted_scopes: 'true',
    prompt: 'select_account',
  });

  const calAuth = await getIsolatedCalendarAuth();
  try {
    const result = await signInWithPopup(calAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || '';
    const email = result.user.email || '';

    if (!accessToken) {
      throw new Error('Could not connect Google Calendar. Please try signing in again.');
    }

    cachedCalendarAccessToken = accessToken;
    cachedCalendarEmail = email || 'Connected Google Account';
    cachedCalendarOwnerUid = auth.currentUser?.uid || null;
    notifyCalendarAuthListeners();

    return { accessToken, email: cachedCalendarEmail };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code)
        : '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error(
        'Google sign-in popup was closed before finishing. Click "Connect Google Calendar" again and allow Calendar access.'
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      throw new Error(
        `This domain (${host}) is not authorized for Google Sign-In in Firebase Authentication.`
      );
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Google Sign-In is not enabled in Firebase Authentication providers yet.'
      );
    }
    throw err;
  } finally {
    await signOut(calAuth).catch(() => {});
  }
}

export class CalendarApiError extends Error {
  status: number;
  requiresReconnect: boolean;

  constructor(message: string, status: number, requiresReconnect = false) {
    super(message);
    this.name = 'CalendarApiError';
    this.status = status;
    this.requiresReconnect = requiresReconnect;
  }
}

async function calendarFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = cachedCalendarAccessToken;
  if (!token) {
    throw new CalendarApiError('Please connect Google Calendar first.', 401, true);
  }

  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 204) {
    return {} as T;
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }

  if (!res.ok) {
    const errObj = (json.error || {}) as { message?: string };
    const rawMsg = errObj.message || `Google Calendar request failed (${res.status})`;
    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) {
        disconnectGoogleCalendar();
      }
      throw new CalendarApiError(
        res.status === 401
          ? 'Your Google Calendar session expired. Please reconnect your Google account.'
          : rawMsg,
        res.status,
        res.status === 401
      );
    }
    throw new CalendarApiError(rawMsg, res.status, false);
  }

  return json as T;
}

export interface GoogleCalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: { email: string; responseStatus?: string }[];
  extendedProperties?: {
    private?: {
      scorevaultTestId?: string;
      scorevaultScheduleId?: string;
      scorevaultSource?: string;
    };
  };
}

export async function listUpcomingCalendarEvents(maxResults = 30): Promise<GoogleCalendarEventItem[]> {
  const timeMin = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin,
    maxResults: String(maxResults),
  });
  const data = await calendarFetch<{ items?: GoogleCalendarEventItem[] }>(
    `${CALENDAR_API_BASE}?${params.toString()}`
  );
  return Array.isArray(data.items) ? data.items : [];
}

export interface CreateTestCalendarEventInput {
  title: string;
  description?: string;
  startIso: string;
  durationMinutes: number;
  reminderMinutes?: number;
  testId?: string;
  scheduleId?: string;
  attendeeEmails?: string[];
  sendUpdates?: 'all' | 'none';
}

export async function createTestCalendarEvent(
  input: CreateTestCalendarEventInput
): Promise<GoogleCalendarEventItem> {
  const startMs = new Date(input.startIso).getTime();
  if (!Number.isFinite(startMs)) {
    throw new Error('Please choose a valid test date and start time.');
  }
  const durationMins = Math.min(360, Math.max(5, Math.round(input.durationMinutes || 60)));
  const endIso = new Date(startMs + durationMins * 60 * 1000).toISOString();
  const startIso = new Date(startMs).toISOString();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';

  // Google Calendar API allows popup reminders between 0 and 40320 minutes (4 weeks)
  const reminderMins = Math.min(40320, Math.max(0, Math.round(input.reminderMinutes ?? 30)));
  const reminderOverrides =
    reminderMins <= 10
      ? [{ method: 'popup', minutes: reminderMins }]
      : [
          { method: 'popup', minutes: reminderMins },
          { method: 'popup', minutes: 10 },
        ];

  const cleanDescription = input.description?.trim() || '';

  const uniqueAttendees = Array.from(
    new Set(
      (input.attendeeEmails || [])
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )
  ).slice(0, 100);

  const body: Record<string, unknown> = {
    summary: input.title.trim().slice(0, 160),
    ...(cleanDescription ? { description: cleanDescription } : {}),
    start: { dateTime: startIso, timeZone },
    end: { dateTime: endIso, timeZone },
    visibility: 'private',
    guestsCanSeeOtherGuests: false,
    guestsCanInviteOthers: false,
    guestsCanModify: false,
    reminders: {
      useDefault: false,
      overrides: reminderOverrides,
    },
    extendedProperties: {
      private: {
        scorevaultSource: 'scorevault_test_calendar',
        ...(input.testId ? { scorevaultTestId: input.testId } : {}),
        ...(input.scheduleId ? { scorevaultScheduleId: input.scheduleId } : {}),
      },
    },
  };

  if (uniqueAttendees.length > 0) {
    body.attendees = uniqueAttendees.map((email) => ({ email }));
  }

  const sendUpdates = uniqueAttendees.length > 0 ? input.sendUpdates || 'all' : 'none';
  const url = `${CALENDAR_API_BASE}?sendUpdates=${encodeURIComponent(sendUpdates)}`;

  return calendarFetch<GoogleCalendarEventItem>(url, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateTestCalendarEvent(
  eventId: string,
  updates: {
    title?: string;
    startIso: string;
    durationMinutes: number;
    reminderMinutes?: number;
  }
): Promise<GoogleCalendarEventItem> {
  const startMs = new Date(updates.startIso).getTime();
  if (!Number.isFinite(startMs)) {
    throw new Error('Please choose a valid date and time.');
  }
  const durationMins = Math.min(360, Math.max(5, Math.round(updates.durationMinutes || 60)));
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(startMs + durationMins * 60 * 1000).toISOString();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';

  const body: Record<string, unknown> = {
    start: { dateTime: startIso, timeZone },
    end: { dateTime: endIso, timeZone },
    visibility: 'private',
    guestsCanSeeOtherGuests: false,
    guestsCanInviteOthers: false,
    guestsCanModify: false,
  };
  if (updates.title?.trim()) {
    body.summary = updates.title.trim().slice(0, 160);
  }
  if (typeof updates.reminderMinutes === 'number') {
    const mins = Math.min(40320, Math.max(0, Math.round(updates.reminderMinutes)));
    body.reminders = {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: mins }],
    };
  }

  return calendarFetch<GoogleCalendarEventItem>(
    `${CALENDAR_API_BASE}/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(body),
    }
  );
}

export async function deleteTestCalendarEvent(
  eventId: string,
  sendUpdates: 'all' | 'none' = 'none'
): Promise<void> {
  await calendarFetch<Record<string, never>>(
    `${CALENDAR_API_BASE}/${encodeURIComponent(eventId)}?sendUpdates=${encodeURIComponent(sendUpdates)}`,
    { method: 'DELETE' }
  );
}

// ---------------------------------------------------------------------------
// Firestore Official Admin-Scheduled Tests (/scheduled_tests)
// ---------------------------------------------------------------------------

export function subscribeToScheduledTests(
  includeInactive: boolean,
  onChange: (items: ScheduledTestEvent[]) => void
): Unsubscribe {
  const colRef = collection(db, 'scheduled_tests');
  const q = includeInactive
    ? query(colRef, limit(50))
    : query(colRef, where('isActive', '==', true), limit(40));

  return onSnapshot(
    q,
    (snap) => {
      const list: ScheduledTestEvent[] = snap.docs
        .map((d) => ({ ...(d.data() as ScheduledTestEvent), id: d.id }))
        .sort((a, b) => {
          const aMs = new Date(a.scheduledStartIso).getTime() || 0;
          const bMs = new Date(b.scheduledStartIso).getTime() || 0;
          return aMs - bMs;
        });
      onChange(list);
    },
    (err) => {
      console.warn('Scheduled tests subscription error:', err);
      onChange([]);
    }
  );
}

export async function createScheduledTestDoc(params: {
  id?: string;
  testId: string;
  testTitle: string;
  examLabel: string;
  examCategory?: ExamCategory;
  description: string;
  scheduledStartIso: string;
  durationMinutes: number;
  reminderMinutes: number;
  pushEnabled?: boolean;
  pushLeadMinutes?: number;
  pushSendAtIso?: string;
  audience: ScheduledTestAudience;
  invitedCount: number;
  googleCalendarEventId: string;
  googleCalendarLink: string;
  createdByUid: string;
  createdByEmail: string;
}): Promise<string> {
  const scheduleId =
    params.id || `sched_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const ref = doc(db, 'scheduled_tests', scheduleId);

  try {
    await setDoc(ref, {
      id: scheduleId,
      testId: params.testId.trim().slice(0, 128),
      testTitle: params.testTitle.trim().slice(0, 140),
      examLabel: (params.examLabel.trim() || 'UPSC Mock').slice(0, 80),
      ...(params.examCategory ? { examCategory: params.examCategory } : {}),
      description: params.description.trim().slice(0, 400),
      scheduledStartIso: params.scheduledStartIso.slice(0, 40),
      durationMinutes: Math.min(360, Math.max(5, Math.round(params.durationMinutes || 60))),
      reminderMinutes: Math.min(44640, Math.max(0, Math.round(params.reminderMinutes ?? 30))),
      ...(typeof params.pushEnabled === 'boolean' ? { pushEnabled: params.pushEnabled } : {}),
      ...(typeof params.pushLeadMinutes === 'number'
        ? { pushLeadMinutes: Math.min(44640, Math.max(0, Math.round(params.pushLeadMinutes))) }
        : {}),
      ...(params.pushSendAtIso ? { pushSendAtIso: params.pushSendAtIso.slice(0, 40) } : {}),
      audience: params.audience,
      invitedCount: Math.max(0, Math.min(10000, Math.round(params.invitedCount || 0))),
      googleCalendarEventId: params.googleCalendarEventId.trim().slice(0, 200),
      googleCalendarLink: params.googleCalendarLink.startsWith('https://')
        ? params.googleCalendarLink.slice(0, 500)
        : '',
      isActive: true,
      createdByUid: params.createdByUid.slice(0, 128),
      createdByEmail: params.createdByEmail.slice(0, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return scheduleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `scheduled_tests/${scheduleId}`);
  }
}

export async function updateScheduledTestDoc(
  scheduleId: string,
  params: {
    testId: string;
    testTitle: string;
    examLabel: string;
    examCategory?: ExamCategory;
    description: string;
    scheduledStartIso: string;
    durationMinutes: number;
    reminderMinutes: number;
    pushEnabled?: boolean;
    pushLeadMinutes?: number;
    pushSendAtIso?: string;
    audience?: ScheduledTestAudience;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'scheduled_tests', scheduleId), {
      testId: params.testId.trim().slice(0, 128),
      testTitle: params.testTitle.trim().slice(0, 140),
      examLabel: (params.examLabel.trim() || 'UPSC Mock').slice(0, 80),
      ...(params.examCategory ? { examCategory: params.examCategory } : {}),
      description: params.description.trim().slice(0, 400),
      scheduledStartIso: params.scheduledStartIso.slice(0, 40),
      durationMinutes: Math.min(360, Math.max(5, Math.round(params.durationMinutes || 60))),
      reminderMinutes: Math.min(44640, Math.max(0, Math.round(params.reminderMinutes ?? 30))),
      ...(typeof params.pushEnabled === 'boolean' ? { pushEnabled: params.pushEnabled } : {}),
      ...(typeof params.pushLeadMinutes === 'number'
        ? { pushLeadMinutes: Math.min(44640, Math.max(0, Math.round(params.pushLeadMinutes))) }
        : {}),
      ...(typeof params.pushSendAtIso === 'string'
        ? { pushSendAtIso: params.pushSendAtIso.slice(0, 40) }
        : {}),
      ...(params.audience ? { audience: params.audience } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `scheduled_tests/${scheduleId}`);
  }
}

export async function toggleScheduledTestActive(
  scheduleId: string,
  isActive: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'scheduled_tests', scheduleId), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `scheduled_tests/${scheduleId}`);
  }
}

export async function deleteScheduledTestDoc(scheduleId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'scheduled_tests', scheduleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `scheduled_tests/${scheduleId}`);
  }
}

export function formatCalendarDateTime(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return '—';
  return dt.toLocaleString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function toLocalDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toLocalTimeInputValue(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}
