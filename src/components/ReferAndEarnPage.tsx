import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Clock,
  Copy,
  Gift,
  Link2,
  MessageCircle,
  MessageSquare,
  Share2,
  Ticket,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { getEffectiveUsername } from '../lib/officialIdentity';
import {
  ensureUserReferralCode,
  type UserReferralSummary,
} from '../lib/platformService';
import {
  buildEqualReferralShareText,
  formatConversionRate,
  formatPoints,
  inrToPoints,
  resolveReferralPointsConfig,
} from '../lib/referralPoints';
import {
  formatDateTimeShort,
  type SiteSettings,
  type UserProfile,
} from '../types/platform';
import { CircuitButton } from './CircuitPrimitives';

interface ReferAndEarnPageProps {
  user: User | null;
  profile: UserProfile | null;
  siteSettings: SiteSettings;
  referralSummary: UserReferralSummary;
  walletBalanceInr: number;
  initialPendingCode?: string;
  onSignIn: () => void;
  onOpenPasses: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onClearPendingCode?: () => void;
}

interface EarningLedgerRow {
  id: string;
  kind: 'invited_friend' | 'used_friend_code' | 'bonus';
  personName: string;
  username: string;
  codeUsed?: string;
  dateTimeLabel: string;
  sortMs: number;
  points: number;
}

export function ReferAndEarnPage({
  user,
  profile,
  siteSettings,
  referralSummary,
  walletBalanceInr,
  initialPendingCode,
  onSignIn,
  onOpenPasses,
  onNotify,
  onClearPendingCode,
}: ReferAndEarnPageProps) {
  const [myCode, setMyCode] = useState<string>(profile?.referralCode || '');
  const [loadingCode, setLoadingCode] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  const refCfg = useMemo(() => resolveReferralPointsConfig(siteSettings), [siteSettings]);
  const referralEnabled = refCfg.enabled;
  const conversionRateLabel = formatConversionRate(siteSettings);

  const availablePoints = inrToPoints(walletBalanceInr, siteSettings);
  const pointsSpent = inrToPoints(profile?.walletSpentInr ?? 0, siteSettings);

  void initialPendingCode;
  void onClearPendingCode;

  useEffect(() => {
    if (!profile) {
      setMyCode('');
      return;
    }
    if (profile.referralCode) {
      setMyCode(profile.referralCode);
    }
    let cancelled = false;
    setLoadingCode(true);
    void ensureUserReferralCode(profile)
      .then((code) => {
        if (!cancelled) setMyCode(code);
      })
      .catch(() => {
        // Offline or network hiccup
      })
      .finally(() => {
        if (!cancelled) setLoadingCode(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profile?.uid, profile?.referralCode]);

  const shareUrl =
    typeof window !== 'undefined' && myCode
      ? `${window.location.origin}/?ref=${encodeURIComponent(myCode)}`
      : '';
  const fullShareText = buildEqualReferralShareText(myCode, shareUrl, siteSettings);
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(fullShareText)}`;
  const smsHref = `sms:?body=${encodeURIComponent(fullShareText)}`;

  const handleCopy = async (text: string, type: 'code' | 'link') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      onNotify(type === 'code' ? `Code ${text} copied.` : 'Invite link copied.');
      window.setTimeout(() => setCopiedType(null), 2000);
    } catch {
      onNotify('Unable to copy.', 'error');
    }
  };

  const handleNativeShare = async () => {
    if (!myCode) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `${siteSettings.siteTitle || 'Score Vault'} — Refer & Earn`,
          text: buildEqualReferralShareText(myCode, '', siteSettings),
          url: shareUrl || undefined,
        });
        return;
      } catch {
        // User cancelled share sheet
      }
    }
    await handleCopy(fullShareText, 'link');
  };

  const referredEarnedInr = useMemo(
    () => referralSummary.referredFriends.reduce((sum, r) => sum + (r.referrerRewardInr || 0), 0),
    [referralSummary.referredFriends]
  );
  const claimedEarnedInr = referralSummary.claimedByMe?.refereeRewardInr || 0;
  const totalEarnedInr = Math.max(
    Math.floor(profile?.walletEarnedInr ?? 0),
    referredEarnedInr + claimedEarnedInr
  );
  const totalEarnedPoints = inrToPoints(totalEarnedInr, siteSettings);
  const bonusRemainderInr = Math.max(0, totalEarnedInr - referredEarnedInr - claimedEarnedInr);

  const ownUsername = getEffectiveUsername({
    email: profile?.email || user?.email,
    usernameLower: profile?.usernameLower,
    username: profile?.username,
  });

  const earningsLedger = useMemo<EarningLedgerRow[]>(() => {
    const rows: EarningLedgerRow[] = referralSummary.referredFriends.map((rec) => {
      const ms =
        rec.createdAt && typeof rec.createdAt.toMillis === 'function'
          ? rec.createdAt.toMillis()
          : 0;
      const cleanHandle = (rec.refereeUsername || '').trim().replace(/^@+/, '');
      const pts =
        typeof rec.referrerPoints === 'number' && rec.referrerPoints > 0
          ? rec.referrerPoints
          : inrToPoints(rec.referrerRewardInr || 0, siteSettings);
      return {
        id: `ref_${rec.id}`,
        kind: 'invited_friend',
        personName: rec.refereeName || 'Learner',
        username: cleanHandle,
        codeUsed: rec.referralCode,
        dateTimeLabel: formatDateTimeShort(rec.createdAt),
        sortMs: ms,
        points: pts,
      };
    });

    if (referralSummary.claimedByMe && (referralSummary.claimedByMe.refereeRewardInr || 0) > 0) {
      const rec = referralSummary.claimedByMe;
      const ms =
        rec.createdAt && typeof rec.createdAt.toMillis === 'function'
          ? rec.createdAt.toMillis()
          : 0;
      const pts =
        typeof rec.refereePoints === 'number' && rec.refereePoints > 0
          ? rec.refereePoints
          : inrToPoints(rec.refereeRewardInr || 0, siteSettings);
      rows.push({
        id: `claimed_${rec.id}`,
        kind: 'used_friend_code',
        personName: rec.referrerName || 'Friend',
        username: (rec.referrerUsername || '').trim().replace(/^@+/, ''),
        codeUsed: rec.referralCode,
        dateTimeLabel: formatDateTimeShort(rec.createdAt),
        sortMs: ms,
        points: pts,
      });
    }

    if (bonusRemainderInr > 0 && profile) {
      const regMs =
        profile.createdAt && typeof profile.createdAt.toMillis === 'function'
          ? profile.createdAt.toMillis()
          : 0;
      rows.push({
        id: `bonus_${profile.uid}`,
        kind: 'bonus',
        personName: profile.displayName || user?.displayName || 'Your Account',
        username: ownUsername || '',
        dateTimeLabel: formatDateTimeShort(profile.createdAt),
        sortMs: regMs,
        points: inrToPoints(bonusRemainderInr, siteSettings),
      });
    }

    return rows.sort((a, b) => b.sortMs - a.sortMs);
  }, [
    referralSummary.referredFriends,
    referralSummary.claimedByMe,
    bonusRemainderInr,
    profile,
    user?.displayName,
    ownUsername,
    siteSettings,
  ]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Header — rate shown ONCE here */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#3B5BDB] to-[#4F46E5] dark:from-[#FACC15] dark:to-[#F59E0B] text-white dark:text-[#0B1120] flex items-center justify-center shrink-0 shadow-sm">
            <Gift className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Refer &amp; Earn
            </h1>
            <p className="text-xs font-mono font-semibold text-slate-500 dark:text-slate-400">
              {conversionRateLabel}
            </p>
          </div>
        </div>
        {user && (
          <CircuitButton
            variant="dark"
            size="sm"
            circuitFrom="refer"
            circuitTo="passes"
            onClick={onOpenPasses}
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>Passes</span>
          </CircuitButton>
        )}
      </div>

      {!referralEnabled && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
          Referrals paused
        </div>
      )}

      {!user ? (
        <div className="sv-card p-8 sm:p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] dark:bg-[#FACC15]/15 text-[#3B5BDB] dark:text-[#FACC15] flex items-center justify-center mx-auto">
            <Gift className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
            Sign in to share your code
          </h2>
          <CircuitButton
            variant="primary"
            size="lg"
            circuitFrom="refer"
            circuitTo="auth_modal"
            onClick={onSignIn}
          >
            Login / Sign In
          </CircuitButton>
        </div>
      ) : (
        <>
          {/* Essential Totals Only */}
          <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 sv-card overflow-hidden">
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Available
              </p>
              <p className="mt-1 text-xl sm:text-2xl font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {availablePoints.toLocaleString('en-IN')}
                <span className="ml-1 text-xs font-semibold">pts</span>
              </p>
            </div>
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Total Earned
              </p>
              <p className="mt-1 text-xl sm:text-2xl font-mono font-extrabold text-slate-950 dark:text-white tabular-nums">
                {totalEarnedPoints.toLocaleString('en-IN')}
                <span className="ml-1 text-xs font-semibold">pts</span>
              </p>
            </div>
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Referred
              </p>
              <p className="mt-1 text-xl sm:text-2xl font-mono font-extrabold text-slate-950 dark:text-white tabular-nums">
                {referralSummary.referredFriends.length}
              </p>
            </div>
          </div>

          {/* Share Your Referral Code */}
          <section className="sv-card-teal p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Invite Friends
              </h2>
              <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                +{formatPoints(refCfg.rewardPoints)} each
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)]">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Your Code
                </p>
                <p className="mt-0.5 text-xl font-mono font-extrabold tracking-widest text-slate-950 dark:text-[#FACC15]">
                  {loadingCode && !myCode ? 'Generating...' : myCode || '—'}
                </p>
              </div>
              <CircuitButton
                variant="dark"
                size="sm"
                circuitFrom="refer"
                disabled={!myCode}
                onClick={() => void handleCopy(myCode, 'code')}
                className="shrink-0"
              >
                {copiedType === 'code' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Code</span>
                  </>
                )}
              </CircuitButton>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>WhatsApp</span>
              </a>
              <a
                href={smsHref}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span>SMS</span>
              </a>
              <button
                type="button"
                disabled={!shareUrl}
                onClick={() => void handleCopy(shareUrl, 'link')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-surface-soft)] text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {copiedType === 'link' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={!myCode}
                onClick={() => void handleNativeShare()}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-amber-300/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 hover:bg-amber-100/80 dark:hover:bg-amber-500/20 text-amber-900 dark:text-[#FACC15] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>Share</span>
              </button>
            </div>
          </section>

          {/* Points History */}
          <section className="sv-card overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white">
                  History
                </h2>
              </div>
              {pointsSpent > 0 && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Used: {formatPoints(pointsSpent)}
                </span>
              )}
            </div>

            {earningsLedger.length === 0 ? (
              <div className="px-6 py-10 text-center space-y-1.5">
                <UserCheck className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  No points yet
                </p>
              </div>
            ) : (
              <>
                <div className="hidden sm:grid sm:grid-cols-[1.4fr_1fr_1.1fr_auto] gap-4 px-6 py-2.5 bg-[var(--sv-surface-soft)] border-b border-[var(--sv-border)] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <span>User</span>
                  <span>Source</span>
                  <span>Date</span>
                  <span className="text-right">Points</span>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {earningsLedger.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-5 sm:px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_1.1fr_auto] gap-2 sm:gap-4 items-start sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-950 dark:text-white truncate">
                          {entry.personName}
                        </p>
                        <p className="text-xs font-mono text-[#3B5BDB] dark:text-[#FACC15] truncate">
                          {entry.username
                            ? `@${entry.username}`
                            : entry.codeUsed
                            ? `Code: ${entry.codeUsed}`
                            : '—'}
                        </p>
                      </div>

                      <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {entry.kind === 'invited_friend'
                          ? 'Friend Joined'
                          : entry.kind === 'used_friend_code'
                          ? 'Used Code'
                          : 'Credit'}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{entry.dateTimeLabel}</span>
                      </div>

                      <div className="sm:text-right font-mono tabular-nums">
                        <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                          +{formatPoints(entry.points)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export default ReferAndEarnPage;
