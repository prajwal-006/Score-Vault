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
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  PublicFeedbackCategory,
  PublicFeedbackEntry,
  UserProfile,
} from '../types/platform';

function toMillisSafe(ts?: { toMillis?: () => number } | null): number {
  if (!ts || typeof ts.toMillis !== 'function') return 0;
  try {
    return ts.toMillis();
  } catch {
    return 0;
  }
}

export async function submitSiteFeedback(params: {
  user: User | null;
  profile: UserProfile | null;
  name?: string;
  email?: string;
  category: PublicFeedbackCategory;
  courseTitle?: string;
  rating: number;
  message: string;
}): Promise<string> {
  if (!params.user?.uid) {
    throw new Error('Please sign in to submit feedback.');
  }

  const cleanMessage = params.message.trim().slice(0, 1200);
  if (cleanMessage.length < 3) {
    throw new Error('Please write at least 3 characters of feedback.');
  }

  const fallbackName =
    params.profile?.displayName ||
    params.user.displayName ||
    params.user.email?.split('@')[0] ||
    'Learner';
  const cleanName = (params.name?.trim() || fallbackName).slice(0, 80);
  const cleanEmail = (params.email?.trim() || params.profile?.email || params.user.email || '').slice(
    0,
    200
  );
  const cleanCourseTitle = (params.courseTitle?.trim() || '').slice(0, 140);
  const safeRating = Math.max(1, Math.min(5, Math.round(params.rating || 5)));

  const feedbackId = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    await setDoc(doc(db, 'site_feedback', feedbackId), {
      id: feedbackId,
      authorUid: params.user.uid,
      authorName: cleanName,
      category: params.category,
      courseTitle: cleanCourseTitle,
      rating: safeRating,
      message: cleanMessage,
      isPublic: false,
      adminReply: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Store optional email in PII-isolated admin-only contact collection
    if (cleanEmail.length >= 3) {
      await setDoc(doc(db, 'site_feedback_contacts', feedbackId), {
        id: feedbackId,
        email: cleanEmail,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }

    return feedbackId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `site_feedback/${feedbackId}`);
  }
}

export function subscribeToMySiteFeedback(
  uid: string,
  onData: (entries: PublicFeedbackEntry[]) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'site_feedback'),
    where('authorUid', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as PublicFeedbackEntry), id: d.id }))
        .sort((a, b) => toMillisSafe(b.createdAt) - toMillisSafe(a.createdAt));
      onData(items);
    },
    () => onData([])
  );
}

export function subscribeToAllSiteFeedbackAdmin(
  onData: (entries: PublicFeedbackEntry[]) => void
): Unsubscribe {
  const q = query(collection(db, 'site_feedback'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as PublicFeedbackEntry), id: d.id }))
        .sort((a, b) => toMillisSafe(b.createdAt) - toMillisSafe(a.createdAt));
      onData(items);
    },
    () => onData([])
  );
}

export function subscribeToFeedbackContactsAdmin(
  onData: (emailMap: Record<string, string>) => void
): Unsubscribe {
  const q = query(collection(db, 'site_feedback_contacts'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, string> = {};
      snap.docs.forEach((d) => {
        const data = d.data() as { email?: string };
        if (typeof data.email === 'string' && data.email.trim()) {
          map[d.id] = data.email.trim();
        }
      });
      onData(map);
    },
    () => onData({})
  );
}

export async function updateSiteFeedbackAdmin(params: {
  id: string;
  isPublic: boolean;
  adminReply: string;
}): Promise<void> {
  const trimmedReply = params.adminReply.trim().slice(0, 1000);
  try {
    await updateDoc(doc(db, 'site_feedback', params.id), {
      isPublic: Boolean(params.isPublic),
      adminReply: trimmedReply,
      adminRepliedAt: trimmedReply ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `site_feedback/${params.id}`);
  }
}

export async function deleteSiteFeedbackAdmin(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'site_feedback', id));
    await deleteDoc(doc(db, 'site_feedback_contacts', id)).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `site_feedback/${id}`);
  }
}
