import {
  collection,
  getDocs,
  limit,
  query,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import type { ActiveUserPass } from './accessControl';
import {
  hasActivePass,
  type FocusRoomRecord,
  type FriendRequestRecord,
  type FriendshipRecord,
  type PublicFeedbackEntry,
  type ReferralRecord,
  type TestComment,
  type UnlockedItemRecord,
  type UserProfile,
} from '../types/platform';

export interface DeletionRiskSignal {
  id: 'recent_activity' | 'paid_ownership' | 'network_links' | 'moderation_flags';
  label: string;
  detail: string;
  severity: 'high' | 'warn' | 'clear';
  triggered: boolean;
}

export interface UserDeletionImpactSummary {
  totalComments: number;
  totalFeedback: number;
  totalFriends: number;
  pendingRequests: number;
  totalReferrals: number;
  sharedFocusRooms: number;
  totalConnections: number;
  activePaidPasses: number;
  unlockedNodes: number;
  duplicateOrFlaggedCount: number;
}

export interface UserInspectorDossier {
  uid: string;
  fetchedAtMs: number;
  activePasses: ActiveUserPass[];
  unlockedItems: UnlockedItemRecord[];
  comments: TestComment[];
  feedback: PublicFeedbackEntry[];
  friendships: FriendshipRecord[];
  friendRequests: FriendRequestRecord[];
  referrals: ReferralRecord[];
  focusRooms: FocusRoomRecord[];
  impact: UserDeletionImpactSummary;
  riskSignals: DeletionRiskSignal[];
  warnings: string[];
}

function toMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const fn = (value as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') {
      try {
        return fn.call(value);
      } catch {
        return 0;
      }
    }
  }
  return 0;
}

function isActivePassEntry(pass: ActiveUserPass): boolean {
  if (pass.status !== 'active') return false;
  const expMs = toMs(pass.expiresAt);
  return expMs === 0 || expMs > Date.now();
}

export async function fetchUserDossierForAdmin(
  targetUser: UserProfile
): Promise<UserInspectorDossier> {
  const uid = targetUser.uid;
  const warnings: string[] = [];

  const [
    activePassesRes,
    unlockedItemsRes,
    commentsRes,
    feedbackRes,
    friendshipsRes,
    sentRequestsRes,
    receivedRequestsRes,
    referralsGivenRes,
    referralsReceivedRes,
    focusRoomsRes,
  ] = await Promise.allSettled([
    getDocs(query(collection(db, 'users', uid, 'active_passes'), limit(50))),
    getDocs(query(collection(db, 'users', uid, 'unlocked_items'), limit(50))),
    getDocs(query(collection(db, 'test_comments'), where('authorUid', '==', uid), limit(50))),
    getDocs(query(collection(db, 'site_feedback'), where('authorUid', '==', uid), limit(50))),
    getDocs(query(collection(db, 'friendships'), where('users', 'array-contains', uid), limit(50))),
    getDocs(query(collection(db, 'friend_requests'), where('fromUid', '==', uid), limit(30))),
    getDocs(query(collection(db, 'friend_requests'), where('toUid', '==', uid), limit(30))),
    getDocs(query(collection(db, 'referrals'), where('referrerUid', '==', uid), limit(50))),
    getDocs(query(collection(db, 'referrals'), where('refereeUid', '==', uid), limit(10))),
    getDocs(
      query(
        collection(db, 'focus_rooms'),
        where('participantUids', 'array-contains', uid),
        limit(25)
      )
    ),
  ]);

  const activePasses: ActiveUserPass[] =
    activePassesRes.status === 'fulfilled'
      ? activePassesRes.value.docs.map((d) => ({ ...(d.data() as ActiveUserPass), id: d.id }))
      : (warnings.push('Could not load active_passes subcollection.'), []);

  const unlockedItems: UnlockedItemRecord[] =
    unlockedItemsRes.status === 'fulfilled'
      ? unlockedItemsRes.value.docs.map((d) => ({ ...(d.data() as UnlockedItemRecord), id: d.id }))
      : (warnings.push('Could not load unlocked_items subcollection.'), []);

  const comments: TestComment[] =
    commentsRes.status === 'fulfilled'
      ? commentsRes.value.docs
          .map((d) => ({ ...(d.data() as TestComment), id: d.id }))
          .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))
      : (warnings.push('Could not load user comments.'), []);

  const feedback: PublicFeedbackEntry[] =
    feedbackRes.status === 'fulfilled'
      ? feedbackRes.value.docs
          .map((d) => ({ ...(d.data() as PublicFeedbackEntry), id: d.id }))
          .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))
      : (warnings.push('Could not load site feedback entries.'), []);

  const friendships: FriendshipRecord[] =
    friendshipsRes.status === 'fulfilled'
      ? friendshipsRes.value.docs
          .map((d) => ({ ...(d.data() as FriendshipRecord), id: d.id }))
          .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt))
      : (warnings.push('Could not load friend connections.'), []);

  const reqMap = new Map<string, FriendRequestRecord>();
  if (sentRequestsRes.status === 'fulfilled') {
    sentRequestsRes.value.docs.forEach((d) =>
      reqMap.set(d.id, { ...(d.data() as FriendRequestRecord), id: d.id })
    );
  } else {
    warnings.push('Could not load sent friend requests.');
  }
  if (receivedRequestsRes.status === 'fulfilled') {
    receivedRequestsRes.value.docs.forEach((d) =>
      reqMap.set(d.id, { ...(d.data() as FriendRequestRecord), id: d.id })
    );
  } else {
    warnings.push('Could not load received friend requests.');
  }
  const friendRequests = Array.from(reqMap.values()).sort(
    (a, b) => toMs(b.updatedAt || b.createdAt) - toMs(a.updatedAt || a.createdAt)
  );

  const referralMap = new Map<string, ReferralRecord>();
  if (referralsGivenRes.status === 'fulfilled') {
    referralsGivenRes.value.docs.forEach((d) =>
      referralMap.set(d.id, { ...(d.data() as ReferralRecord), id: d.id })
    );
  } else {
    warnings.push('Could not load referrals made by user.');
  }
  if (referralsReceivedRes.status === 'fulfilled') {
    referralsReceivedRes.value.docs.forEach((d) =>
      referralMap.set(d.id, { ...(d.data() as ReferralRecord), id: d.id })
    );
  }
  const referrals = Array.from(referralMap.values()).sort(
    (a, b) => toMs(b.createdAt) - toMs(a.createdAt)
  );

  const focusRooms: FocusRoomRecord[] =
    focusRoomsRes.status === 'fulfilled'
      ? focusRoomsRes.value.docs
          .map((d) => ({ ...(d.data() as FocusRoomRecord), id: d.id }))
          .sort((a, b) => toMs(b.updatedAt || b.createdAt) - toMs(a.updatedAt || a.createdAt))
      : (warnings.push('Could not load shared focus rooms.'), []);

  // Compute risk signals for safe admin pre-deletion review
  const nowMs = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const lastActiveMs = Math.max(
    toMs(targetUser.lastActiveDate),
    toMs(targetUser.updatedAt),
    targetUser.lastSessionState?.lastActiveAt || 0,
    ...comments.map((c) => toMs(c.createdAt)),
    ...feedback.map((f) => toMs(f.createdAt))
  );
  const hasRecentActivity = lastActiveMs > 0 && nowMs - lastActiveMs <= sevenDaysMs;

  const activePassDocsCount = activePasses.filter(isActivePassEntry).length;
  const hasProfileActivePass = hasActivePass(targetUser);
  const activePaidPasses = Math.max(activePassDocsCount, hasProfileActivePass ? 1 : 0);
  const unlockedNodes = unlockedItems.length;
  const hasPaidOwnership = activePaidPasses > 0 || unlockedNodes > 0;

  const pendingRequests = friendRequests.filter((r) => r.status === 'pending').length;
  const totalConnections =
    friendships.length + pendingRequests + referrals.length + focusRooms.length;

  // Detect duplicate comment/feedback texts, hidden feedback, or low-rating flags
  const bodyCounts = new Map<string, number>();
  const recordText = (raw: string) => {
    const norm = raw.trim().toLowerCase().replace(/\s+/g, ' ');
    if (norm.length >= 6) {
      bodyCounts.set(norm, (bodyCounts.get(norm) || 0) + 1);
    }
  };
  comments.forEach((c) => recordText(c.body || ''));
  feedback.forEach((f) => recordText(f.message || ''));

  let duplicateCount = 0;
  bodyCounts.forEach((count) => {
    if (count > 1) duplicateCount += count;
  });
  const lowRatingCount =
    comments.filter((c) => typeof c.rating === 'number' && c.rating <= 2).length +
    feedback.filter((f) => f.rating <= 2).length;
  const hiddenFeedbackCount = feedback.filter((f) => f.isPublic === false).length;
  const duplicateOrFlaggedCount = duplicateCount + lowRatingCount + hiddenFeedbackCount;

  const riskSignals: DeletionRiskSignal[] = [
    {
      id: 'paid_ownership',
      label: 'Active Paid Pass / Unlocks',
      detail: hasPaidOwnership
        ? `${activePaidPasses} active pass${activePaidPasses === 1 ? '' : 'es'}, ${unlockedNodes} unlocked item${unlockedNodes === 1 ? '' : 's'}`
        : 'No active paid passes or unlocked nodes',
      severity: hasPaidOwnership ? 'high' : 'clear',
      triggered: hasPaidOwnership,
    },
    {
      id: 'recent_activity',
      label: 'Recent Activity (7d)',
      detail: hasRecentActivity
        ? `Active within the last 7 days (${targetUser.lastActiveDate || 'recent activity'})`
        : 'No activity recorded in the last 7 days',
      severity: hasRecentActivity ? 'warn' : 'clear',
      triggered: hasRecentActivity,
    },
    {
      id: 'network_links',
      label: 'Friends & Referral Links',
      detail:
        totalConnections > 0
          ? `${friendships.length} friends, ${pendingRequests} pending requests, ${referrals.length} referrals, ${focusRooms.length} study rooms`
          : 'No active social or referral links',
      severity: totalConnections > 0 ? 'warn' : 'clear',
      triggered: totalConnections > 0,
    },
    {
      id: 'moderation_flags',
      label: 'Comment / Feedback Flags',
      detail:
        duplicateOrFlaggedCount > 0
          ? `${duplicateCount} duplicate entries, ${hiddenFeedbackCount} hidden feedback, ${lowRatingCount} low-rating posts`
          : 'No duplicate, hidden, or low-rating flags detected',
      severity: duplicateOrFlaggedCount > 0 ? 'high' : 'clear',
      triggered: duplicateOrFlaggedCount > 0,
    },
  ];

  return {
    uid,
    fetchedAtMs: nowMs,
    activePasses,
    unlockedItems,
    comments,
    feedback,
    friendships,
    friendRequests,
    referrals,
    focusRooms,
    impact: {
      totalComments: comments.length,
      totalFeedback: feedback.length,
      totalFriends: friendships.length,
      pendingRequests,
      totalReferrals: referrals.length,
      sharedFocusRooms: focusRooms.length,
      totalConnections,
      activePaidPasses,
      unlockedNodes,
      duplicateOrFlaggedCount,
    },
    riskSignals,
    warnings,
  };
}

export function formatInspectorTimestamp(ts?: Timestamp | number | string | null): string {
  const ms = toMs(ts);
  if (!ms) return 'Not recorded';
  try {
    return new Date(ms).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return 'Not recorded';
  }
}
