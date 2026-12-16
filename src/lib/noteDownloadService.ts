import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  NoteDownloadActionType,
  StudyNoteDownloadRecord,
  TestAttempt,
} from '../types/platform';

const DEBOUNCE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes per (uid, noteId, actionType)
const recentMemoryLogs = new Map<string, number>();

function sanitizeSafeId(raw: string, fallback = 'study_note'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return cleaned || fallback;
}

function clampString(raw: string, minLen: number, maxLen: number, fallback: string): string {
  const trimmed = String(raw || '').trim();
  if (trimmed.length < minLen) return fallback.slice(0, maxLen);
  return trimmed.slice(0, maxLen);
}

function getSessionDebounceKey(uid: string, noteId: string, actionType: NoteDownloadActionType): string {
  return `sv_note_dl_v1_${uid}_${noteId}_${actionType}`;
}

function isWithinDebounceWindow(cacheKey: string): boolean {
  const now = Date.now();
  const memTs = recentMemoryLogs.get(cacheKey);
  if (typeof memTs === 'number' && now - memTs < DEBOUNCE_WINDOW_MS) {
    return true;
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(cacheKey);
      if (raw) {
        const storedTs = Number(raw);
        if (Number.isFinite(storedTs) && now - storedTs < DEBOUNCE_WINDOW_MS) {
          recentMemoryLogs.set(cacheKey, storedTs);
          return true;
        }
      }
    } catch {
      // Ignore storage quota/access issues
    }
  }
  return false;
}

function markDebounceTimestamp(cacheKey: string): void {
  const now = Date.now();
  recentMemoryLogs.set(cacheKey, now);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(cacheKey, String(now));
    } catch {
      // Ignore storage quota/access issues
    }
  }
}

export interface LogStudyNoteInput {
  noteId: string;
  noteTitle: string;
  examOrCategory?: string;
  actionType: NoteDownloadActionType;
}

/**
 * Records a compact, debounced study-note or PDF view/download/print log under
 * `/users/{uid}/note_downloads/{logId}`. Safe no-op for guests or rapid repeat triggers.
 */
export async function logStudyNoteDownload(input: LogStudyNoteInput): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.uid) return;
  if (!user.emailVerified && !user.phoneNumber) return;

  const uid = user.uid;
  const safeNoteId = sanitizeSafeId(input.noteId, 'study_note');
  const actionType: NoteDownloadActionType =
    input.actionType === 'downloaded' || input.actionType === 'printed'
      ? input.actionType
      : 'viewed';

  const cacheKey = getSessionDebounceKey(uid, safeNoteId, actionType);
  if (isWithinDebounceWindow(cacheKey)) {
    return;
  }
  markDebounceTimestamp(cacheKey);

  const safeTitle = clampString(input.noteTitle, 2, 160, 'Study Notes');
  const safeCategory = clampString(input.examOrCategory || '', 1, 100, 'General');
  const rand = Math.random().toString(36).slice(2, 7);
  const logId = `${Date.now()}_${safeNoteId.slice(0, 64)}_${rand}`.slice(0, 128);
  const docPath = `users/${uid}/note_downloads/${logId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'note_downloads', logId), {
      id: logId,
      userId: uid,
      noteId: safeNoteId,
      noteTitle: safeTitle,
      examOrCategory: safeCategory,
      actionType,
      downloadedAt: serverTimestamp(),
    });
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.CREATE, docPath);
    } catch {
      // Never disrupt download/print UX if background telemetry write fails
    }
  }
}

/**
 * Lazy Admin fetch: loads up to 100 study-note download/view logs for a single user
 * only when expanded in Admin Panel -> Users & Passes.
 */
export async function fetchUserNoteDownloadsForAdmin(
  userId: string
): Promise<StudyNoteDownloadRecord[]> {
  if (!userId) return [];
  const path = `users/${userId}/note_downloads`;
  try {
    const q = query(
      collection(db, 'users', userId, 'note_downloads'),
      orderBy('downloadedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const rawAction = data.actionType;
      const actionType: NoteDownloadActionType =
        rawAction === 'downloaded' || rawAction === 'printed' || rawAction === 'viewed'
          ? rawAction
          : 'downloaded';
      return {
        id: String(data.id || d.id),
        userId: String(data.userId || userId),
        noteId: String(data.noteId || ''),
        noteTitle: String(data.noteTitle || 'Study Note'),
        examOrCategory: String(data.examOrCategory || 'General'),
        actionType,
        downloadedAt: data.downloadedAt as Timestamp | undefined,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Lazy Admin fetch: loads up to 100 completed test attempts for a specific user
 * so Admin user detail view is never limited by the global admin listener cap.
 */
export async function fetchUserAttemptsForAdmin(userId: string): Promise<TestAttempt[]> {
  if (!userId) return [];
  const path = 'attempts';
  try {
    const q = query(collection(db, 'attempts'), where('userId', '==', userId), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as TestAttempt)
      .sort((a, b) => (b.completedAt?.toMillis?.() ?? 0) - (a.completedAt?.toMillis?.() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
