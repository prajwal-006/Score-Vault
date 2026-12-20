import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquare,
  Share2,
  Ticket,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { getEffectiveUsername } from '../lib/officialIdentity';
import {
  claimReferralCode,
  ensureUserReferralCode,
  type UserReferralSummary,
} from '../lib/platformService';
import {
  buildEqualReferralShareText,
  formatConversionRate,
  formatPoints,
  getConversionExamples,
  inrToPoints,
  resolveReferralPointsConfig,
} from '../lib/referralPoints';
import {
  formatDateTimeShort,
  type SiteSettings,
  type UserProfile,
} from '../types/platform';
import { CircuitButton, CircuitFlowRail } from './CircuitPrimitives';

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
  amountInr: number;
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
  const [friendCodeInput, setFriendCodeInput] = useState(initialPendingCode || '');
  const [claiming, setClaiming] = useState(false);

  const refCfg = useMemo(() => resolveReferralPointsConfig(siteSettings), [siteSettings]);
  const referralEnabled = refCfg.enabled;
  const conversionRateLabel = formatConversionRate(siteSettings);
  const conversionTiers = useMemo(() => getConversionExamples(siteSettings), [siteSettings]);

  const availablePoints = inrToPoints(walletBalanceInr, siteSettings);
  const pointsSpent = inrToPoints(profile?.walletSpentInr ?? 0, siteSettings);

  useEffect(() => {
    if (initialPendingCode && !friendCodeInput) {
      setFriendCodeInput(initialPendingCode);
    }
  }, [initialPendingCode, friendCodeInput]);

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
      onNotify(type === 'code' ? `Referral code ${text} copied.` : 'Invite link copied.');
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

  const handleClaimCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) {
      onSignIn();
      return;
    }
    if (!friendCodeInput.trim()) {
      onNotify('Enter a friend’s referral code first.', 'error');
      return;
    }

    setClaiming(true);
    try {
      const record = await claimReferralCode(profile, friendCodeInput, siteSettings);
      setFriendCodeInput('');
      onClearPendingCode?.();
      const earnedPts =
        typeof record.refereePoints === 'number' && record.refereePoints > 0
          ? record.refereePoints
          : inrToPoints(record.refereeRewardInr, siteSettings);
      onNotify(
        `Code ${record.referralCode} linked! Both you and ${record.referrerName} earned +${formatPoints(earnedPts)} (₹${record.refereeRewardInr} off any pass).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not apply referral code.', 'error');
    } finally {
      setClaiming(false);
    }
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
        amountInr: rec.referrerRewardInr || 0,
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
        amountInr: rec.refereeRewardInr || 0,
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
        amountInr: bonusRemainderInr,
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
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#3B5BDB] to-[#4F46E5] dark:from-[#FACC15] dark:to-[#F59E0B] text-white dark:text-[#0B1120] flex items-center justify-center shrink-0 shadow-sm">
            <Gift className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
              Refer &amp; Earn Points
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Both you and your friend earn <strong className="text-slate-900 dark:text-[#FACC15]">{formatPoints(refCfg.rewardPoints)}</strong> (₹{refCfg.rewardRupees} off any pass) · {conversionRateLabel}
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
            <span>Redeem on Passes</span>
          </CircuitButton>
        )}
      </div>

      <CircuitFlowRail
        title="Rewards Circuit"
        activeStepId="refer"
        steps={[
          { nodeId: 'portal', label: 'Explore' },
          { nodeId: 'refer', label: 'Earn Points', clickable: false },
          { nodeId: 'passes', label: 'Discount Pass' },
          { nodeId: 'purchased_courses', label: 'Unlocked Exams' },
        ]}
      />

      {!referralEnabled && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-xs font-medium text-amber-900 dark:text-amber-200">
          New referrals are currently paused. Your existing points balance can still be redeemed on any pass at checkout.
        </div>
      )}

      {!user ? (
        <div className="sv-card p-8 sm:p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#EEF2FF] dark:bg-[#FACC15]/15 text-[#3B5BDB] dark:text-[#FACC15] flex items-center justify-center mx-auto">
            <Gift className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
            Sign in to get {formatPoints(refCfg.rewardPoints)} (₹{refCfg.rewardRupees} off) with a friend&apos;s code
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Equal rewards: both you and the friend who invited you earn {formatPoints(refCfg.rewardPoints)} · {conversionRateLabel}
          </p>
          {initialPendingCode && (
            <p className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
              Referral Code Detected: {initialPendingCode}
            </p>
          )}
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
          {/* Points Balance & Value KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 sv-card overflow-hidden">
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Available Points
              </p>
              <p className="mt-1 text-2xl font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {availablePoints.toLocaleString('en-IN')}
                <span className="ml-1 text-xs font-semibold">pts</span>
              </p>
              <p className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400/80">
                = ₹{walletBalanceInr} off
              </p>
            </div>
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Total Earned
              </p>
              <p className="mt-1 text-2xl font-mono font-extrabold text-slate-950 dark:text-white tabular-nums">
                {totalEarnedPoints.toLocaleString('en-IN')}
                <span className="ml-1 text-xs font-semibold">pts</span>
              </p>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                = ₹{totalEarnedInr} value
              </p>
            </div>
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Each User Earns
              </p>
              <p className="mt-1 text-2xl font-mono font-extrabold text-[#3B5BDB] dark:text-[#FACC15] tabular-nums">
                +{refCfg.rewardPoints.toLocaleString('en-IN')}
                <span className="ml-1 text-xs font-semibold">pts</span>
              </p>
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                You &amp; friend (= ₹{refCfg.rewardRupees})
              </p>
            </div>
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Friends Referred
              </p>
              <p className="mt-1 text-2xl font-mono font-extrabold text-slate-950 dark:text-white tabular-nums">
                {referralSummary.referredFriends.length}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Unlimited invites
              </p>
            </div>
          </div>

          {/* Transparent Points-to-Money Conversion Strip (Zero High Minimum Threshold) */}
          <div className="sv-card px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5">
              <ArrowRightLeft className="w-4 h-4 text-[#3B5BDB] dark:text-[#60A5FA] shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span className="font-bold text-slate-950 dark:text-white">
                  Instant Conversion: {conversionRateLabel}
                </span>{' '}
                — use even {refCfg.minConvertiblePoints} pts (₹{refCfg.rupeesPerCashUnit}) right at checkout to lower any pass price. No minimum lock-in.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono text-slate-600 dark:text-slate-300 shrink-0">
              {conversionTiers.map((tier, idx) => (
                <span key={tier.points} className="inline-flex items-center gap-2 whitespace-nowrap">
                  {idx > 0 && <span className="text-slate-300 dark:text-slate-700">·</span>}
                  <span>
                    <strong>{tier.points.toLocaleString('en-IN')} pts</strong> = ₹{tier.rupees.toLocaleString('en-IN')}
                  </span>
                </span>
              ))}
            </div>
          </div>

          {/* Share Code & Enter Friend's Code */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Share Your Referral Code */}
            <section className="sv-card-teal p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-950 dark:text-white">
                  Invite Friends &amp; Both Earn
                </h2>
                <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  +{formatPoints(refCfg.rewardPoints)} each
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300">
                Share your code below. When a friend applies it, <strong>you get {formatPoints(refCfg.rewardPoints)}</strong> and <strong>they get {formatPoints(refCfg.rewardPoints)}</strong> — exact same ₹{refCfg.rewardRupees} pass discount for both.
              </p>

              <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-[var(--sv-surface)] border border-[var(--sv-border)]">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Your Referral Code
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

            {/* Enter a Friend's Referral Code */}
            <section className="sv-card-amber p-5 sm:p-6 space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-950 dark:text-white">
                  Have a Friend&apos;s Referral Code?
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Apply it once to instantly unlock <strong>+{formatPoints(refCfg.rewardPoints)} (₹{refCfg.rewardRupees} off)</strong> for <strong>both</strong> you and your friend.
                </p>
              </div>

              {referralSummary.claimedByMe ? (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-1.5 text-xs">
                  <p className="inline-flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    Code Linked: <span className="font-mono">{referralSummary.claimedByMe.referralCode}</span>
                  </p>
                  <p className="text-emerald-900/90 dark:text-emerald-200/90">
                    Referred by <strong>{referralSummary.claimedByMe.referrerName}</strong>
                    {referralSummary.claimedByMe.referrerUsername ? (
                      <span className="font-mono"> (@{referralSummary.claimedByMe.referrerUsername})</span>
                    ) : null}{' '}
                    · {formatDateTimeShort(referralSummary.claimedByMe.createdAt)}
                  </p>
                  {(referralSummary.claimedByMe.refereeRewardInr || 0) > 0 && (
                    <p className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                      Both earned +{formatPoints(
                        referralSummary.claimedByMe.refereePoints ||
                          inrToPoints(referralSummary.claimedByMe.refereeRewardInr, siteSettings)
                      )} (₹{referralSummary.claimedByMe.refereeRewardInr} off)
                    </p>
                  )}
                </div>
              ) : (
                <form onSubmit={(e) => void handleClaimCode(e)} className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={friendCodeInput}
                    onChange={(e) => setFriendCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter code (e.g. SV-XXXX)"
                    maxLength={24}
                    disabled={!referralEnabled || claiming}
                    className="flex-1 px-3.5 py-2.5 text-sm font-mono uppercase bg-[var(--sv-surface)] text-[var(--sv-ink)] border border-[var(--sv-border)] rounded-xl focus:outline-none focus:border-[#3B5BDB] dark:focus:border-[#FACC15]"
                  />
                  <CircuitButton
                    type="submit"
                    variant="primary"
                    size="md"
                    circuitFrom="refer"
                    disabled={!referralEnabled || claiming || !friendCodeInput.trim()}
                    className="shrink-0"
                  >
                    {claiming && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{claiming ? 'Applying...' : 'Apply & Earn'}</span>
                  </CircuitButton>
                </form>
              )}
            </section>
          </div>

          {/* All Points History (Invited Friends + Code You Used + Existing Bonus) */}
          <section className="sv-card overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white">
                  Points History
                </h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {earningsLedger.length} entries
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  Earned: {formatPoints(totalEarnedPoints)}
                </span>
                {pointsSpent > 0 && (
                  <span className="text-slate-500 dark:text-slate-400">
                    Redeemed: {formatPoints(pointsSpent)}
                  </span>
                )}
              </div>
            </div>

            {earningsLedger.length === 0 ? (
              <div className="px-6 py-10 text-center space-y-2">
                <UserCheck className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  No referral points yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Share <strong className="font-mono text-slate-900 dark:text-[#FACC15]">{myCode || 'your code'}</strong> so both you and your friend earn +{formatPoints(refCfg.rewardPoints)} (₹{refCfg.rewardRupees} off).
                </p>
              </div>
            ) : (
              <>
                <div className="hidden sm:grid sm:grid-cols-[1.4fr_1fr_1.1fr_auto] gap-4 px-6 py-2.5 bg-[var(--sv-surface-soft)] border-b border-[var(--sv-border)] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <span>Friend &amp; Handle</span>
                  <span>Source</span>
                  <span>Date &amp; Time</span>
                  <span className="text-right">Points (Value)</span>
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
                          ? 'Used Friend Code'
                          : 'Wallet Credit'}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{entry.dateTimeLabel}</span>
                      </div>

                      <div className="sm:text-right font-mono tabular-nums">
                        <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400">
                          +{formatPoints(entry.points)}
                        </span>
                        <span className="ml-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          (₹{entry.amountInr})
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
