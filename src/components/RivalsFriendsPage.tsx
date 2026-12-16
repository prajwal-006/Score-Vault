import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  Clock,
  Crown,
  Flame,
  Lock,
  Search,
  Target,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  consumeGoldenDuelFrame,
  launchScoreVaultCheckout,
} from '../utils/razorpayEngine';
import { getPatronAvatarRingClass, PatronTierBadge } from './PatronBadge';
import { SEOHead } from './SEOHead';
import { formatMinutesAsHours } from '../lib/focusService';
import {
  acceptConnectRequest,
  claimPublicUsernameAndProfile,
  fetchFriendStudyStats,
  fetchMyPublicProfile,
  isValidHandleFormat,
  sanitizeHandle,
  searchPublicRivals,
  sendConnectRequest,
} from '../lib/friendsService';
import type {
  FriendRequestRecord,
  FriendshipRecord,
  PatronPerksRecord,
  PublicCompetitiveProfile,
  TestAttempt,
  UserProfile,
  UserStudyStats,
} from '../types/platform';

interface RivalsFriendsPageProps {
  user: User | null;
  profile: UserProfile | null;
  patronPerks?: PatronPerksRecord | null;
  attempts: TestAttempt[];
  incomingRequests: FriendRequestRecord[];
  outgoingRequests: FriendRequestRecord[];
  friendships: FriendshipRecord[];
  initialQuery?: string;
  onBack: () => void;
  onOpenAuth: () => void;
  onOpenFocusVault: () => void;
  onOpenRequestsTab: () => void;
}

const TIER_STYLES: Record<string, string> = {
  Scholar: 'bg-[#EBF3ED] text-[#4A7C59] dark:bg-[#2B3A30] dark:text-[#87B596]',
  Platinum: 'bg-[#EDF2F6] text-[#526D82] dark:bg-[#27313A] dark:text-[#A6BDD0]',
  Gold: 'bg-[#FDF2EE] text-[#B86A4D] dark:bg-[#332925] dark:text-[#E5A38A]',
  Silver: 'bg-[#F3F1EC] text-[#5B6068] dark:bg-[#2E3135] dark:text-[#C4C1B8]',
  Bronze: 'bg-[#F6F0EA] text-[#8A6750] dark:bg-[#312A25] dark:text-[#C9A890]',
};

export function RivalsFriendsPage({
  user,
  profile,
  patronPerks,
  attempts,
  incomingRequests,
  outgoingRequests,
  friendships,
  initialQuery = '',
  onBack,
  onOpenAuth,
  onOpenFocusVault,
  onOpenRequestsTab,
}: RivalsFriendsPageProps) {
  const goldenFramesOwned = Number(patronPerks?.goldenDuelFrames) || 0;
  const [activeTab, setActiveTab] = useState<'search' | 'friends'>('search');
  const [searchText, setSearchText] = useState(initialQuery);
  const [rivals, setRivals] = useState<PublicCompetitiveProfile[]>([]);
  const [searching, setSearching] = useState(false);

  // Own public handle setup
  const [myPublicProfile, setMyPublicProfile] = useState<PublicCompetitiveProfile | null>(null);
  const [checkingMyHandle, setCheckingMyHandle] = useState(true);
  const [desiredHandle, setDesiredHandle] = useState('');
  const [targetExamInput, setTargetExamInput] = useState('UPSC CSE');
  const [claimingHandle, setClaimingHandle] = useState(false);
  const [handleError, setHandleError] = useState<string | null>(null);

  // Friend-only unlocked study stats map (uid -> UserStudyStats)
  const [friendStudyMap, setFriendStudyMap] = useState<Record<string, UserStudyStats | null>>({});
  const [loadingFriendStats, setLoadingFriendStats] = useState(false);

  // Action feedback
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const friendUidSet = useMemo(() => {
    const set = new Set<string>();
    if (!user) return set;
    friendships.forEach((f) => {
      f.users.forEach((u) => {
        if (u !== user.uid) set.add(u);
      });
    });
    return set;
  }, [friendships, user]);

  const outgoingByToUid = useMemo(() => {
    const map = new Map<string, FriendRequestRecord>();
    outgoingRequests.forEach((r) => {
      if (r.status === 'pending') map.set(r.toUid, r);
    });
    return map;
  }, [outgoingRequests]);

  const incomingByFromUid = useMemo(() => {
    const map = new Map<string, FriendRequestRecord>();
    incomingRequests.forEach((r) => {
      if (r.status === 'pending') map.set(r.fromUid, r);
    });
    return map;
  }, [incomingRequests]);

  // Load own public competitive handle
  useEffect(() => {
    let active = true;
    if (!user) {
      setMyPublicProfile(null);
      setCheckingMyHandle(false);
      return;
    }
    setCheckingMyHandle(true);
    void fetchMyPublicProfile(user.uid, profile).then((pub) => {
      if (!active) return;
      setMyPublicProfile(pub);
      setCheckingMyHandle(false);
      if (!pub) {
        const suggestion = sanitizeHandle(
          profile?.username || user.displayName || user.email?.split('@')[0] || ''
        );
        if (suggestion.length >= 3) setDesiredHandle(suggestion);
      }
    });
    return () => {
      active = false;
    };
  }, [user, profile]);

  // Perform exact full-username search ONLY (no empty-query directory or friend recommendations)
  const runSearch = useCallback(
    async (term: string) => {
      if (!user) return;
      const trimmed = term.trim().replace(/^@+/, '');
      if (!trimmed) {
        setRivals([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      try {
        const list = await searchPublicRivals(trimmed);
        setRivals(list.filter((r) => r.uid !== user.uid));
      } finally {
        setSearching(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (!user) return;
    if (!searchText.trim().replace(/^@+/, '')) {
      setRivals([]);
      setSearching(false);
      return;
    }
    const handle = window.setTimeout(() => {
      void runSearch(searchText);
    }, 220);
    return () => window.clearTimeout(handle);
  }, [searchText, user, runSearch]);

  // Fetch Study Hours STRICTLY for accepted Friends ONLY (enforced by Firestore rules too!)
  useEffect(() => {
    let active = true;
    const friendUids = Array.from(friendUidSet);
    if (!user || friendUids.length === 0) {
      setFriendStudyMap({});
      return;
    }
    setLoadingFriendStats(true);
    void Promise.all(
      friendUids.map(async (fUid) => [fUid, await fetchFriendStudyStats(fUid)] as const)
    ).then((entries) => {
      if (!active) return;
      const next: Record<string, UserStudyStats | null> = {};
      entries.forEach(([uidKey, stats]) => {
        next[uidKey] = stats;
      });
      setFriendStudyMap(next);
      setLoadingFriendStats(false);
    });
    return () => {
      active = false;
    };
  }, [friendUidSet, user]);

  const handleClaimUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    const clean = sanitizeHandle(desiredHandle);
    if (!isValidHandleFormat(clean)) {
      setHandleError('Use 3–20 lowercase letters, numbers, or underscores.');
      return;
    }
    setClaimingHandle(true);
    setHandleError(null);
    try {
      const created = await claimPublicUsernameAndProfile({
        uid: user.uid,
        desiredHandle: clean,
        displayName: profile?.displayName || user.displayName || clean,
        targetExam: targetExamInput,
        attempts,
      });
      setMyPublicProfile(created);
      showToast(`Claimed @${created.usernameLower}! You can now connect with study friends.`);
    } catch (err) {
      setHandleError(err instanceof Error ? err.message : 'Could not claim this username.');
    } finally {
      setClaimingHandle(false);
    }
  };

  const handleConnect = async (target: PublicCompetitiveProfile, useGoldenFrame = false) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!myPublicProfile) {
      showToast('Claim your @username above first so friends know who is connecting.');
      return;
    }

    // Optional cosmetic Golden Challenge Frame (purely visual — zero pay-to-win advantage)
    if (useGoldenFrame && goldenFramesOwned <= 0) {
      setBusyUid(target.uid);
      const started = await launchScoreVaultCheckout({
        paymentType: 'duel_flair',
        itemId: 'golden_challenge_frame',
        title: 'Golden Challenge Frame (1v1 Duel Cosmetic)',
        description: `Cosmetic Golden Challenge Frame for @${target.usernameLower} invite (zero gameplay advantage)`,
        amountINR: 19,
        profile,
        duelFrameCount: 1,
        metadata: {
          targetUsername: target.usernameLower,
          cosmeticOnly: true,
        },
        onRequireAuth: () => {
          setBusyUid(null);
          onOpenAuth();
        },
        onDismiss: () => {
          setBusyUid(null);
        },
        onFailure: (msg) => {
          setBusyUid(null);
          showToast(msg);
        },
        onSuccess: async () => {
          try {
            await consumeGoldenDuelFrame(user.uid);
            await sendConnectRequest({
              fromProfile: {
                ...myPublicProfile,
                patronTier: patronPerks?.tierId || myPublicProfile.patronTier,
              },
              toProfile: target,
              hasGoldenFrame: true,
              challengeNote: `1v1 Study Duel & Rematch Challenge from @${myPublicProfile.usernameLower}!`,
            });
            showToast(`Golden Challenge Frame sent to @${target.usernameLower}!`);
          } catch (err) {
            showToast(
              err instanceof Error
                ? err.message
                : 'Golden Frame unlocked, but sending the invite failed.'
            );
          } finally {
            setBusyUid(null);
          }
        },
      });
      if (!started) setBusyUid(null);
      return;
    }

    setBusyUid(target.uid);
    try {
      if (useGoldenFrame) {
        await consumeGoldenDuelFrame(user.uid);
      }
      await sendConnectRequest({
        fromProfile: {
          ...myPublicProfile,
          patronTier: patronPerks?.tierId || myPublicProfile.patronTier,
        },
        toProfile: target,
        hasGoldenFrame: useGoldenFrame,
        challengeNote: useGoldenFrame
          ? `1v1 Study Duel & Rematch Challenge from @${myPublicProfile.usernameLower}!`
          : undefined,
      });
      showToast(
        useGoldenFrame
          ? `Golden Challenge Frame sent to @${target.usernameLower}!`
          : `Connect request sent to @${target.usernameLower}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not send connect request.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleQuickAccept = async (req: FriendRequestRecord) => {
    setBusyUid(req.fromUid);
    try {
      await acceptConnectRequest(req);
      showToast(`Connected with @${req.fromUsername}! Study Hours unlocked.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not accept request.');
    } finally {
      setBusyUid(null);
    }
  };

  // Build friend rows combining friendship metadata + unlocked Study Hours
  const friendRows = useMemo(() => {
    if (!user) return [];
    return friendships
      .map((f) => {
        const friendUid = f.users.find((u) => u !== user.uid) || '';
        const username = f.usernames?.[friendUid] || 'friend';
        const displayName = f.displayNames?.[friendUid] || username;
        const stats = friendStudyMap[friendUid] || null;
        return {
          pairId: f.id,
          friendUid,
          username,
          displayName,
          stats,
        };
      })
      .filter((row) => Boolean(row.friendUid))
      .sort((a, b) => (b.stats?.todayMinutes || 0) - (a.stats?.todayMinutes || 0));
  }, [friendships, friendStudyMap, user]);

  const activeProfileRival = useMemo(() => {
    const cleaned = searchText.trim().replace(/^@+/, '').toLowerCase();
    if (cleaned && rivals.length > 0) {
      return rivals.find((r) => r.usernameLower === cleaned) || rivals[0];
    }
    return null;
  }, [rivals, searchText]);

  const dynamicRivalSeo = useMemo(() => {
    if (activeProfileRival) {
      const canonicalPath = `/rivals/${encodeURIComponent(activeProfileRival.usernameLower)}`;
      return (
        <SEOHead
          title={`${activeProfileRival.displayName} (@${activeProfileRival.usernameLower}) — Rival Profile`}
          description={`${activeProfileRival.displayName} (@${activeProfileRival.usernameLower}) · ${activeProfileRival.tier} (${activeProfileRival.rating} rating) preparing for ${activeProfileRival.targetExam || 'Competitive Exams'} with ${activeProfileRival.stats?.overallAccuracy ?? 0}% mock accuracy on ScoreVault.`}
          canonicalPath={canonicalPath}
          keywords={`${activeProfileRival.displayName}, @${activeProfileRival.usernameLower}, ${activeProfileRival.targetExam || 'UPSC'}, ScoreVault rival profile`}
          ogType="profile"
        />
      );
    }
    return null;
  }, [activeProfileRival]);

  if (!user) {
    return (
      <>
        {dynamicRivalSeo}
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12">
        <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-8 text-center">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#EDF2F6] dark:bg-[#27313A] text-[#526D82] dark:text-[#A6BDD0] flex items-center justify-center mb-4">
            <Users className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-serif font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
            Find Study Friends
          </h1>
          <p className="mt-2 text-sm text-[#646A73] dark:text-[#A5A198] max-w-md mx-auto leading-relaxed">
            Search aspirants by @username, view public mock progress, and connect as study friends.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white px-6 py-3 text-sm font-semibold transition-colors cursor-pointer"
            >
              Sign In to Connect
            </button>
            <button
              type="button"
              onClick={onBack}
              className="rounded-full bg-[#F3F1EC] dark:bg-[#1E2022] text-[#2A2D34] dark:text-[#E8E6E1] border border-[#E6E2D8] dark:border-[#35393D] px-6 py-3 text-sm font-medium cursor-pointer"
            >
              Back
            </button>
          </div>
        </div>
      </div>
      </>
    );
  }

  return (
    <>
      {dynamicRivalSeo}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-full bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] px-4 py-2 text-xs font-medium text-[#646A73] dark:text-[#B8B4AC] hover:text-[#2A2D34] dark:hover:text-[#E8E6E1] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>

        <div className="flex items-center gap-2.5">
          {incomingRequests.length > 0 && (
            <button
              type="button"
              onClick={onOpenRequestsTab}
              className="inline-flex items-center gap-2 rounded-full bg-[#FDF2EE] dark:bg-[#332925] border border-[#D98A6C]/35 text-[#B86A4D] dark:text-[#E5A38A] px-4 py-2 text-xs font-semibold transition-all cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" />
              {incomingRequests.length} Pending Request{incomingRequests.length === 1 ? '' : 's'}
            </button>
          )}
        </div>
      </div>

      {/* Header & Tabs */}
      <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-6 sm:p-7 mb-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4A7C59] dark:text-[#87B596]">
              <Users className="w-3.5 h-3.5" />
              Find Friends &amp; Study Circle
            </span>
            <h1 className="mt-2 text-2xl sm:text-3xl font-display font-bold text-[#2A2D34] dark:text-[#E8E6E1]">
              Connect with fellow aspirants
            </h1>
            <p className="mt-1 text-sm text-[#646A73] dark:text-[#A5A198]">
              Enter your friend’s exact full @username to connect.
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[#F3F1EC] dark:bg-[#1E2022] p-1 border border-[#E6E2D8] dark:border-[#35393D] self-start">
            <button
              type="button"
              onClick={() => setActiveTab('search')}
              className={`rounded-lg px-5 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                activeTab === 'search'
                  ? 'bg-[#4A7C59] text-white shadow-sm'
                  : 'text-[#646A73] dark:text-[#A5A198] hover:text-[#2A2D34] dark:hover:text-[#E8E6E1]'
              }`}
            >
              Find Friends
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('friends')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                activeTab === 'friends'
                  ? 'bg-[#4A7C59] text-white shadow-sm'
                  : 'text-[#646A73] dark:text-[#A5A198] hover:text-[#2A2D34] dark:hover:text-[#E8E6E1]'
              }`}
            >
              My Friends
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                  activeTab === 'friends'
                    ? 'bg-white/20 text-white'
                    : 'bg-[#E6E2D8] dark:bg-[#35393D] text-[#2A2D34] dark:text-[#E8E6E1]'
                }`}
              >
                {friendRows.length}
              </span>
            </button>
          </div>
        </div>

        {/* Claim @username Banner if not yet claimed */}
        {!checkingMyHandle && !myPublicProfile && (
          <form
            onSubmit={handleClaimUsername}
            className="mt-6 rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-5"
          >
            <div className="text-sm font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
              Claim your @username to send Connect requests
            </div>
            <p className="mt-1 text-xs text-[#646A73] dark:text-[#A5A198]">
              Only your @username, display name, target exam, rating, and mock accuracy are visible publicly. Your study hours remain Friends-only.
            </p>
            <div className="mt-3.5 flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#646A73]">
                  @
                </span>
                <input
                  type="text"
                  value={desiredHandle}
                  onChange={(e) => setDesiredHandle(sanitizeHandle(e.target.value))}
                  placeholder="your_handle"
                  className="w-full rounded-full bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] pl-8 pr-4 py-2.5 text-sm text-[#2A2D34] dark:text-[#E8E6E1] focus:outline-none focus:ring-2 focus:ring-[#4A7C59]/35"
                />
              </div>
              <input
                type="text"
                value={targetExamInput}
                onChange={(e) => setTargetExamInput(e.target.value)}
                placeholder="Target Exam (e.g., UPSC CSE)"
                className="sm:w-52 rounded-full bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] px-4 py-2.5 text-sm text-[#2A2D34] dark:text-[#E8E6E1] focus:outline-none focus:ring-2 focus:ring-[#4A7C59]/35"
              />
              <button
                type="submit"
                disabled={claimingHandle}
                className="rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white px-6 py-2.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {claimingHandle ? 'Claiming…' : 'Claim @username'}
              </button>
            </div>
            {handleError && (
              <p className="mt-2 text-xs text-[#C85A5A]">{handleError}</p>
            )}
          </form>
        )}

        {myPublicProfile && (
          <div className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#EBF3ED] dark:bg-[#2B3A30] px-4 py-1.5 text-xs text-[#4A7C59] dark:text-[#87B596]">
            <Check className="w-3.5 h-3.5" />
            Your Handle: <strong>@{myPublicProfile.usernameLower}</strong> · {myPublicProfile.tier} ({myPublicProfile.rating})
          </div>
        )}
      </div>

      {toastMsg && (
        <div className="mb-5 rounded-2xl bg-[#EBF3ED] dark:bg-[#2B3A30] border border-[#4A7C59]/30 px-5 py-3 text-xs font-semibold text-[#4A7C59] dark:text-[#87B596]">
          {toastMsg}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 1: FIND RIVALS / @USERNAME SEARCH                               */}
      {/* =================================================================== */}
      {activeTab === 'search' ? (
        <div className="space-y-6">
          {/* Exact Full @Username Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#646A73] absolute left-5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Enter exact full @username…"
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-full bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] pl-12 pr-5 py-3.5 text-sm text-[#2A2D34] dark:text-[#E8E6E1] placeholder:text-[#8E949D] focus:outline-none focus:ring-2 focus:ring-[#4A7C59]/35 focus:border-[#4A7C59]"
            />
          </div>

          {searching ? (
            <div className="h-44 rounded-2xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] animate-pulse max-w-xl" />
          ) : !searchText.trim().replace(/^@+/, '') ? (
            <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] p-10 text-center">
              <p className="text-sm font-medium text-[#2A2D34] dark:text-[#E8E6E1]">
                Enter a friend’s full @username above
              </p>
              <p className="mt-1 text-xs text-[#646A73] dark:text-[#A5A198]">
                Profiles appear only when the exact complete username matches.
              </p>
            </div>
          ) : rivals.length === 0 ? (
            <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] p-10 text-center">
              <p className="text-sm font-medium text-[#2A2D34] dark:text-[#E8E6E1]">
                No user found for “@{searchText.trim().replace(/^@+/, '')}”.
              </p>
              <p className="mt-1 text-xs text-[#646A73] dark:text-[#A5A198]">
                Check the exact full username — partial usernames do not return results.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {rivals.map((rival) => {
                const isFriend = friendUidSet.has(rival.uid);
                const pendingOut = outgoingByToUid.get(rival.uid);
                const pendingIn = incomingByFromUid.get(rival.uid);
                const friendStudy = isFriend ? friendStudyMap[rival.uid] : null;
                const tierBadge = TIER_STYLES[rival.tier] || TIER_STYLES.Bronze;

                return (
                  <div
                    key={rival.uid}
                    className="rounded-2xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-6 flex flex-col justify-between gap-5 transition-all duration-200 hover:-translate-y-0.5"
                  >
                    <div>
                      {/* Identity Row */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className={`w-12 h-12 rounded-2xl bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] font-bold text-sm flex items-center justify-center shrink-0 ${getPatronAvatarRingClass(
                              rival.patronTier
                            )}`}
                          >
                            {rival.avatarInitials || rival.displayName.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-base font-semibold text-[#2A2D34] dark:text-[#E8E6E1] truncate">
                                {rival.displayName}
                              </h3>
                              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${tierBadge}`}>
                                {rival.tier}
                              </span>
                              {rival.patronTier && rival.patronTier !== 'none' && (
                                <PatronTierBadge tierId={rival.patronTier} compact />
                              )}
                            </div>
                            <div className="text-xs text-[#526D82] dark:text-[#A6BDD0] font-medium">
                              @{rival.usernameLower} · {rival.targetExam || 'Competitive Exams'}
                            </div>
                          </div>
                        </div>

                        {/* Connect / Golden Challenge / Request Sent / Friends Action */}
                        {isFriend ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] px-3.5 py-1.5 text-xs font-semibold shrink-0">
                            <UserCheck className="w-3.5 h-3.5" />
                            Friends
                          </span>
                        ) : pendingIn ? (
                          <button
                            type="button"
                            disabled={busyUid === rival.uid}
                            onClick={() => void handleQuickAccept(pendingIn)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Accept
                          </button>
                        ) : pendingOut ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F3F1EC] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] text-[#646A73] dark:text-[#A5A198] px-3.5 py-1.5 text-xs font-semibold shrink-0">
                            <Clock className="w-3.5 h-3.5" />
                            Request Sent
                          </span>
                        ) : (
                          <div className="flex flex-col items-end gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={busyUid === rival.uid}
                              onClick={() => void handleConnect(rival, false)}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              Connect
                            </button>
                            <button
                              type="button"
                              disabled={busyUid === rival.uid}
                              onClick={() => void handleConnect(rival, true)}
                              title="Purely cosmetic Golden Challenge Frame in their Requests inbox — zero gameplay or ranking advantage"
                              className="inline-flex items-center gap-1 rounded-full border border-amber-400/80 bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-900 dark:text-amber-200 px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60"
                            >
                              <Crown className="w-3 h-3 text-amber-500 shrink-0" />
                              <span>
                                {goldenFramesOwned > 0
                                  ? `Golden Duel (${goldenFramesOwned} left)`
                                  : 'Golden Frame · ₹19'}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Limited Public Competitive Stats (Visible to all signed-in users) */}
                      <div className="mt-5 grid grid-cols-4 gap-2.5">
                        <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-3 text-center">
                          <div className="text-[10px] font-medium text-[#646A73] dark:text-[#9B978E]">Rating</div>
                          <div className="mt-0.5 text-sm font-bold text-[#2A2D34] dark:text-[#E8E6E1]">
                            {rival.rating}
                          </div>
                        </div>
                        <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-3 text-center">
                          <div className="text-[10px] font-medium text-[#646A73] dark:text-[#9B978E]">Avg Marks</div>
                          <div className="mt-0.5 text-sm font-bold text-[#2A2D34] dark:text-[#E8E6E1]">
                            {rival.stats?.avgMarks ?? 0}
                          </div>
                        </div>
                        <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-3 text-center">
                          <div className="text-[10px] font-medium text-[#646A73] dark:text-[#9B978E]">Accuracy</div>
                          <div className="mt-0.5 text-sm font-bold text-[#4A7C59] dark:text-[#87B596]">
                            {Math.round(rival.stats?.overallAccuracy ?? 0)}%
                          </div>
                        </div>
                        <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-3 text-center">
                          <div className="text-[10px] font-medium text-[#646A73] dark:text-[#9B978E]">Duels</div>
                          <div className="mt-0.5 text-sm font-bold text-[#526D82] dark:text-[#A6BDD0]">
                            {rival.stats?.duelsWon ?? 0}/{rival.stats?.duelsPlayed ?? 0}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* PRIVACY BOUNDARY: Study Hours shown ONLY if Friends; locked indicator for non-friends */}
                    {isFriend ? (
                      <div className="rounded-2xl bg-[#EBF3ED]/70 dark:bg-[#253229] border border-[#4A7C59]/25 p-4">
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#4A7C59] dark:text-[#87B596]">
                            <BookOpen className="w-3.5 h-3.5" />
                            Friend Study Hours
                          </span>
                          {friendStudy?.currentFocusSubject && (
                            <span className="rounded-full bg-white/80 dark:bg-[#1E2022] px-2.5 py-0.5 text-[10px] font-semibold text-[#526D82] dark:text-[#A6BDD0]">
                              {friendStudy.currentFocusSubject}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div>
                            <div className="text-[10px] text-[#646A73] dark:text-[#9B978E]">Today</div>
                            <div className="text-sm font-bold text-[#2A2D34] dark:text-[#E8E6E1]">
                              {formatMinutesAsHours(friendStudy?.todayMinutes || 0)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#646A73] dark:text-[#9B978E]">This Week</div>
                            <div className="text-sm font-bold text-[#2A2D34] dark:text-[#E8E6E1]">
                              {formatMinutesAsHours(friendStudy?.weeklyMinutes || 0)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#646A73] dark:text-[#9B978E]">Focus Streak</div>
                            <div className="text-sm font-bold text-[#D98A6C] inline-flex items-center gap-1">
                              <Flame className="w-3.5 h-3.5" />
                              {friendStudy?.focusStreak || 0}d
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-[#F3F1EC]/75 dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] px-4 py-2.5 flex items-center gap-2 text-xs text-[#646A73] dark:text-[#9B978E]">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        Connect as Friends to unlock Today’s & Weekly Study Hours
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* =================================================================== */
        /* TAB 2: FRIENDS STUDY HOURS VIEW                                     */
        /* =================================================================== */
        <div className="space-y-6">
          {loadingFriendStats ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="h-44 rounded-2xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] animate-pulse"
                />
              ))}
            </div>
          ) : friendRows.length === 0 ? (
            <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-10 text-center">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] flex items-center justify-center mb-3">
                <Users className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-serif font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
                No connected study friends yet
              </h2>
              <p className="mt-1.5 text-sm text-[#646A73] dark:text-[#A5A198] max-w-md mx-auto">
                Search an aspirant’s @username in Find Friends and send a Connect request. Once accepted,
                you can stay connected and share exam prep progress here.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('search')}
                className="mt-5 rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white px-6 py-2.5 text-xs font-semibold transition-colors cursor-pointer"
              >
                Find Study Friends
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {friendRows.map((friend) => (
                <div
                  key={friend.pairId}
                  className="rounded-2xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-6 space-y-5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] font-bold text-sm flex items-center justify-center shrink-0">
                        {friend.displayName.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-base font-semibold text-[#2A2D34] dark:text-[#E8E6E1] truncate">
                          {friend.displayName}
                        </div>
                        <div className="text-xs text-[#526D82] dark:text-[#A6BDD0]">
                          @{friend.username}
                        </div>
                      </div>
                    </div>

                    {friend.stats?.currentFocusSubject ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDF2F6] dark:bg-[#27313A] text-[#526D82] dark:text-[#A6BDD0] px-3 py-1 text-xs font-semibold">
                        <Target className="w-3 h-3" />
                        {friend.stats.currentFocusSubject}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[#F3F1EC] dark:bg-[#1E2022] text-[#646A73] dark:text-[#9B978E] px-3 py-1 text-[11px] font-medium">
                        Resting
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-3.5">
                      <div className="text-[11px] font-medium text-[#646A73] dark:text-[#9B978E]">
                        Today’s Hours
                      </div>
                      <div className="mt-1 text-lg font-bold text-[#4A7C59] dark:text-[#87B596]">
                        {formatMinutesAsHours(friend.stats?.todayMinutes || 0)}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-3.5">
                      <div className="text-[11px] font-medium text-[#646A73] dark:text-[#9B978E]">
                        This Week
                      </div>
                      <div className="mt-1 text-lg font-bold text-[#526D82] dark:text-[#A6BDD0]">
                        {formatMinutesAsHours(friend.stats?.weeklyMinutes || 0)}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#FDF2EE] dark:bg-[#332925] border border-[#E6E2D8] dark:border-[#4A3830] p-3.5">
                      <div className="text-[11px] font-medium text-[#646A73] dark:text-[#C8B2A8]">
                        Focus Streak
                      </div>
                      <div className="mt-1 text-lg font-bold text-[#D98A6C] flex items-center gap-1">
                        <Flame className="w-4 h-4" />
                        {friend.stats?.focusStreak || 0}d
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="inline-flex items-center gap-1.5 text-xs text-[#646A73] dark:text-[#9B978E]">
                      <Trophy className="w-3.5 h-3.5 text-[#4A7C59]" />
                      {friend.stats?.totalFocusXp || 0} Focus XP earned
                    </span>
                    <button
                      type="button"
                      onClick={onOpenFocusVault}
                      className="rounded-full bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] px-4 py-1.5 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                    >
                      Study Together
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      </div>
    </>
  );
}
