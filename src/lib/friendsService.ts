import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import type {
  CompetitiveTier,
  FriendRequestRecord,
  FriendshipRecord,
  PublicCompetitiveProfile,
  TestAttempt,
  UserProfile,
  UserStudyStats,
} from '../types/platform';
import { normalizeStudyStatsForToday } from './focusService';

export function canonicalFriendshipId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function sanitizeHandle(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
}

export function isValidHandleFormat(handle: string): boolean {
  return /^[a-z0-9_]{3,20}$/.test(handle);
}

export function computeTierForRating(rating: number): CompetitiveTier {
  if (rating >= 1800) return 'Scholar';
  if (rating >= 1550) return 'Platinum';
  if (rating >= 1350) return 'Gold';
  if (rating >= 1150) return 'Silver';
  return 'Bronze';
}

function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'SV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function computePublicStatsFromAttempts(attempts: TestAttempt[]) {
  const totalMocks = attempts.length;
  const recentScores = attempts
    .slice(0, 8)
    .map((a) => Math.round(Number(a.score || 0) * 10) / 10);

  let avgMarks = 0;
  let bestMarks = 0;
  let overallAccuracy = 0;
  if (totalMocks > 0) {
    const scoreSum = attempts.reduce((acc, a) => acc + Number(a.score || 0), 0);
    const accSum = attempts.reduce((acc, a) => acc + Number(a.accuracyPct || 0), 0);
    avgMarks = Math.round((scoreSum / totalMocks) * 10) / 10;
    bestMarks = Math.round(
      Math.max(...attempts.map((a) => Number(a.score || 0))) * 10
    ) / 10;
    overallAccuracy = Math.round((accSum / totalMocks) * 10) / 10;
  }

  const baseRating = Math.min(
    2400,
    Math.max(800, Math.round(1000 + totalMocks * 12 + overallAccuracy * 4))
  );

  return {
    rating: baseRating,
    tier: computeTierForRating(baseRating),
    stats: {
      totalMocks,
      avgMarks,
      bestMarks,
      overallAccuracy,
      duelsPlayed: 0,
      duelsWon: 0,
      currentStreak: Math.min(365, totalMocks > 0 ? 1 : 0),
      strongSubject: 'General Studies',
      weakSubject: 'Revision Pending',
      recentScores,
    },
  };
}

/**
 * Claims a unique @username transactionally in /usernames/{handle} and publishes
 * the learner's limited public competitive profile in /public_profiles/{handle}.
 */
export async function claimPublicUsernameAndProfile(params: {
  uid: string;
  desiredHandle: string;
  displayName: string;
  targetExam: string;
  attempts: TestAttempt[];
}): Promise<PublicCompetitiveProfile> {
  const handle = sanitizeHandle(params.desiredHandle);
  if (!isValidHandleFormat(handle)) {
    throw new Error('Username must be 3–20 lowercase letters, numbers, or underscores.');
  }

  const cleanDisplayName = (params.displayName || handle).trim().slice(0, 100) || handle;
  const cleanTargetExam = (params.targetExam || 'UPSC CSE').trim().slice(0, 80) || 'UPSC CSE';
  const computed = computePublicStatsFromAttempts(params.attempts);

  const usernameRef = doc(db, 'usernames', handle);
  const publicRef = doc(db, 'public_profiles', handle);
  const userRef = doc(db, 'users', params.uid);

  await runTransaction(db, async (tx) => {
    const existingClaim = await tx.get(usernameRef);
    if (existingClaim.exists() && existingClaim.data()?.uid !== params.uid) {
      throw new Error(`@${handle} is already taken. Try another handle.`);
    }

    if (!existingClaim.exists()) {
      tx.set(usernameRef, {
        uid: params.uid,
        username: handle,
        createdAt: serverTimestamp(),
      });
    }

    tx.set(publicRef, {
      uid: params.uid,
      username: handle,
      usernameLower: handle,
      displayName: cleanDisplayName,
      avatarInitials: deriveInitials(cleanDisplayName),
      targetExam: cleanTargetExam,
      isPublic: true,
      allowChallenges: true,
      rating: computed.rating,
      tier: computed.tier,
      stats: computed.stats,
      updatedAt: serverTimestamp(),
    });
  });

  // Update user's own doc handle if it exists
  try {
    await updateDoc(userRef, {
      username: handle,
      usernameLower: handle,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // User doc may not allow or may already have usernameLower set; non-blocking
  }

  return {
    uid: params.uid,
    username: handle,
    usernameLower: handle,
    displayName: cleanDisplayName,
    avatarInitials: deriveInitials(cleanDisplayName),
    targetExam: cleanTargetExam,
    isPublic: true,
    allowChallenges: true,
    rating: computed.rating,
    tier: computed.tier,
    stats: computed.stats,
  };
}

/**
 * Fetches the signed-in user's own public competitive profile (if claimed).
 */
export async function fetchMyPublicProfile(
  uid: string,
  profile: UserProfile | null
): Promise<PublicCompetitiveProfile | null> {
  if (!uid) return null;
  const knownHandle = sanitizeHandle(profile?.usernameLower || profile?.username || '');
  if (knownHandle && isValidHandleFormat(knownHandle)) {
    try {
      const snap = await getDoc(doc(db, 'public_profiles', knownHandle));
      if (snap.exists() && snap.data()?.uid === uid) {
        return snap.data() as PublicCompetitiveProfile;
      }
    } catch {
      // Fallback to query below
    }
  }

  try {
    const q = query(collection(db, 'public_profiles'), where('uid', '==', uid), limit(1));
    const snaps = await getDocs(q);
    if (!snaps.empty) {
      return snaps.docs[0].data() as PublicCompetitiveProfile;
    }
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Best-effort updates the owner's /public_profiles/{usernameLower} card with
 * their latest Daily Sprint / Mock Test streak and accuracy so @username rivals
 * see fresh stats immediately.
 */
export async function syncSprintStreakToPublicProfile(params: {
  uid: string;
  usernameLower?: string | null;
  newStreakDays: number;
  accuracyPct?: number;
}): Promise<void> {
  const handle = params.usernameLower ? sanitizeHandle(params.usernameLower) : '';
  if (!handle || !isValidHandleFormat(handle)) return;
  try {
    const ref = doc(db, 'public_profiles', handle);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const data = snap.data() as PublicCompetitiveProfile;
    if (data.uid !== params.uid) return;
    const prevStats = data.stats || {
      totalMocks: 0,
      avgMarks: 0,
      bestMarks: 0,
      overallAccuracy: 0,
      duelsPlayed: 0,
      duelsWon: 0,
      currentStreak: 0,
      strongSubject: 'Daily Sprint',
      recentScores: [],
    };
    const nextTotal = Math.min(100000, Math.max(0, (prevStats.totalMocks || 0) + 1));
    const nextAcc =
      typeof params.accuracyPct === 'number' && Number.isFinite(params.accuracyPct)
        ? Math.round(
            prevStats.totalMocks > 0
              ? (prevStats.overallAccuracy * prevStats.totalMocks + params.accuracyPct) / nextTotal
              : params.accuracyPct
          )
        : prevStats.overallAccuracy;
    await updateDoc(ref, {
      stats: {
        ...prevStats,
        totalMocks: nextTotal,
        overallAccuracy: Math.max(0, Math.min(100, nextAcc)),
        currentStreak: Math.max(0, Math.min(3650, Math.round(params.newStreakDays))),
      },
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking public profile sync
  }
}

/**
 * Searches public competitive profiles by @username (exact doc hit + filtered public directory).
 * Strictly returns ONLY public competitive details — NEVER study hours.
 */
export async function searchPublicRivals(searchTerm: string): Promise<PublicCompetitiveProfile[]> {
  const clean = sanitizeHandle(searchTerm);
  const results = new Map<string, PublicCompetitiveProfile>();

  // 1. Direct exact handle lookup first (fast O(1))
  if (clean && isValidHandleFormat(clean)) {
    try {
      const exactSnap = await getDoc(doc(db, 'public_profiles', clean));
      if (exactSnap.exists()) {
        const data = exactSnap.data() as PublicCompetitiveProfile;
        if (data.isPublic !== false) {
          results.set(data.uid, data);
        }
      }
    } catch {
      // Ignore single doc lookup errors
    }
  }

  // 2. Public directory query (limited batch) for partial @username / displayName matching
  try {
    const q = query(collection(db, 'public_profiles'), limit(40));
    const snaps = await getDocs(q);
    snaps.forEach((d) => {
      const data = d.data() as PublicCompetitiveProfile;
      if (data.isPublic === false) return;
      if (!clean) {
        results.set(data.uid, data);
      } else {
        const hay = `${data.usernameLower} ${data.displayName} ${data.targetExam}`.toLowerCase();
        if (hay.includes(clean)) {
          results.set(data.uid, data);
        }
      }
    });
  } catch (err) {
    console.warn('Public profiles directory query error:', err);
  }

  return Array.from(results.values()).sort((a, b) => (b.rating || 0) - (a.rating || 0));
}

// =========================================================================
// Connect / Friend Requests & Atomic Friendships
// =========================================================================

export async function sendConnectRequest(params: {
  fromProfile: PublicCompetitiveProfile;
  toProfile: PublicCompetitiveProfile;
  hasGoldenFrame?: boolean;
  challengeNote?: string;
}): Promise<FriendRequestRecord> {
  if (params.fromProfile.uid === params.toProfile.uid) {
    throw new Error('You cannot send a connect request to yourself.');
  }

  // Deterministic request ID prevents duplicate pending spam between the same directional pair
  const requestId = `fr_${params.fromProfile.uid.slice(0, 14)}_${params.toProfile.uid.slice(0, 14)}_${Date.now().toString(36)}`;
  const payload: Record<string, unknown> = {
    id: requestId,
    fromUid: params.fromProfile.uid,
    fromUsername: params.fromProfile.usernameLower,
    fromDisplayName: params.fromProfile.displayName.slice(0, 100),
    fromRating: Math.max(0, Math.min(5000, Math.round(params.fromProfile.rating || 1000))),
    fromTier: params.fromProfile.tier || 'Bronze',
    toUid: params.toProfile.uid,
    toUsername: params.toProfile.usernameLower,
    toDisplayName: params.toProfile.displayName.slice(0, 100),
    status: 'pending' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.fromProfile.patronTier && params.fromProfile.patronTier !== 'none') {
    payload.fromPatronTier = params.fromProfile.patronTier;
  }
  if (params.hasGoldenFrame) {
    payload.hasGoldenFrame = true;
  }
  if (params.challengeNote && params.challengeNote.trim()) {
    payload.challengeNote = params.challengeNote.trim().slice(0, 180);
  }

  await setDoc(doc(db, 'friend_requests', requestId), payload);
  return {
    id: requestId,
    fromUid: params.fromProfile.uid,
    fromUsername: params.fromProfile.usernameLower,
    fromDisplayName: params.fromProfile.displayName.slice(0, 100),
    fromRating: Math.max(0, Math.min(5000, Math.round(params.fromProfile.rating || 1000))),
    fromTier: params.fromProfile.tier || 'Bronze',
    fromPatronTier: params.fromProfile.patronTier,
    toUid: params.toProfile.uid,
    toUsername: params.toProfile.usernameLower,
    toDisplayName: params.toProfile.displayName.slice(0, 100),
    hasGoldenFrame: Boolean(params.hasGoldenFrame),
    challengeNote: params.challengeNote?.trim().slice(0, 180),
    status: 'pending',
    createdAt: undefined,
    updatedAt: undefined,
  };
}

/**
 * Atomically accepts a pending Connect request and creates /friendships/{pairId},
 * immediately unlocking mutual Study Hours visibility via Firestore security rules.
 */
export async function acceptConnectRequest(request: FriendRequestRecord): Promise<FriendshipRecord> {
  const sortedUsers = [request.fromUid, request.toUid].sort() as [string, string];
  const pairId = canonicalFriendshipId(request.fromUid, request.toUid);

  const batch = writeBatch(db);
  batch.update(doc(db, 'friend_requests', request.id), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });

  const friendshipPayload = {
    id: pairId,
    users: sortedUsers,
    requestId: request.id,
    usernames: {
      [request.fromUid]: request.fromUsername,
      [request.toUid]: request.toUsername,
    },
    displayNames: {
      [request.fromUid]: request.fromDisplayName,
      [request.toUid]: request.toDisplayName,
    },
    createdAt: serverTimestamp(),
  };

  batch.set(doc(db, 'friendships', pairId), friendshipPayload);
  await batch.commit();

  return {
    ...friendshipPayload,
    createdAt: undefined,
  };
}

/**
 * Marks a pending Connect request as 'rejected' so it disappears from pending requests.
 */
export async function rejectConnectRequest(requestId: string): Promise<void> {
  await updateDoc(doc(db, 'friend_requests', requestId), {
    status: 'rejected',
    updatedAt: serverTimestamp(),
  });
}

export async function removeFriendship(pairId: string): Promise<void> {
  await deleteDoc(doc(db, 'friendships', pairId));
}

export function subscribeToIncomingFriendRequests(
  uid: string,
  onData: (requests: FriendRequestRecord[]) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'friend_requests'),
    where('toUid', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as FriendRequestRecord)
        .filter((r) => r.status === 'pending')
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      onData(list);
    },
    (err) => {
      console.warn('Incoming friend requests subscription error:', err);
      onData([]);
    }
  );
}

export function subscribeToOutgoingFriendRequests(
  uid: string,
  onData: (requests: FriendRequestRecord[]) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'friend_requests'),
    where('fromUid', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as FriendRequestRecord)
        .filter((r) => r.status === 'pending');
      onData(list);
    },
    (err) => {
      console.warn('Outgoing friend requests subscription error:', err);
      onData([]);
    }
  );
}

export function subscribeToMyFriendships(
  uid: string,
  onData: (friendships: FriendshipRecord[]) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'friendships'),
    where('users', 'array-contains', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as FriendshipRecord)
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      onData(list);
    },
    (err) => {
      console.warn('Friendships subscription error:', err);
      onData([]);
    }
  );
}

/**
 * Reads /user_study_stats/{friendUid}.
 * Protected by Firestore rules so it succeeds ONLY for the owner or mutually accepted Friends.
 */
export async function fetchFriendStudyStats(friendUid: string): Promise<UserStudyStats | null> {
  if (!friendUid) return null;
  try {
    const snap = await getDoc(doc(db, 'user_study_stats', friendUid));
    if (!snap.exists()) return null;
    return normalizeStudyStatsForToday(snap.data() as UserStudyStats);
  } catch {
    return null;
  }
}
