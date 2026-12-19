import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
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
import { DEFAULT_SITE_SETTINGS } from '../data/seedPlatform';
import { getEffectiveUsername } from '../lib/officialIdentity';
import {
  claimReferralCode,
  ensureUserReferralCode,
  type UserReferralSummary,
} from '../lib/platformService';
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
  kind: 'referral' | 'registration';
  personName: string;
  username: string;
  codeUsed?: string;
  dateTimeLabel: string;
  sortMs: number;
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

  const referralEnabled = siteSettings.referralEnabled !== false;
  const referrerReward =
    siteSettings.referralReferrerRewardInr ??
    DEFAULT_SITE_SETTINGS.referralReferrerRewardInr ??
    30;
  const registrationReward =
    siteSettings.referralFriendRewardInr ??
    DEFAULT_SITE_SETTINGS.referralFriendRewardInr ??
    20;
  const shareTemplate =
    siteSettings.referralShareMessage?.trim() ||
    DEFAULT_SITE_SETTINGS.referralShareMessage ||
    `Join me on ${siteSettings.siteTitle || 'Score Vault'}!`;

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
  const fullShareText = `${shareTemplate}\nReferral Code: ${myCode}${shareUrl ? `\n${shareUrl}` : ''}`;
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
          text: `${shareTemplate} Use code ${myCode}`,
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
      onNotify(
        `Code ${record.referralCode} linked! +₹${record.referrerRewardInr} credited to ${record.referrerName}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not apply referral code.', 'error');
    } finally {
      setClaiming(false);
    }
  };

  const walletSpent = Math.max(0, Math.floor(profile?.walletSpentInr ?? 0));
  const referredEarnedTotal = useMemo(
    () => referralSummary.referredFriends.reduce((sum, r) => sum + (r.referrerRewardInr || 0), 0),
    [referralSummary.referredFriends]
  );
  const totalEarnedInr = Math.max(
    Math.floor(profile?.walletEarnedInr ?? 0),
    referredEarnedTotal
  );
  const registrationEarnedInr = Math.max(0, totalEarnedInr - referredEarnedTotal);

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
      return {
        id: `ref_${rec.id}`,
        kind: 'referral',
        personName: rec.refereeName || 'Learner',
        username: cleanHandle,
        codeUsed: rec.referralCode,
        dateTimeLabel: formatDateTimeShort(rec.createdAt),
        sortMs: ms,
        amountInr: rec.referrerRewardInr || 0,
      };
    });

    if (registrationEarnedInr > 0 && profile) {
      const regMs =
        profile.createdAt && typeof profile.createdAt.toMillis === 'function'
          ? profile.createdAt.toMillis()
          : 0;
      rows.push({
        id: `reg_${profile.uid}`,
        kind: 'registration',
        personName: profile.displayName || user?.displayName || 'Your Account',
        username: ownUsername || '',
        dateTimeLabel: formatDateTimeShort(profile.createdAt),
        sortMs: regMs,
        amountInr: registrationEarnedInr,
      });
    }

    return rows.sort((a, b) => b.sortMs - a.sortMs);
  }, [referralSummary.referredFriends, registrationEarnedInr, profile, user?.displayName, ownUsername]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs">
            <Gift className="w-5 h-5" />
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Refer &amp; Earn
          </h1>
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
            <span>Use Wallet on Passes</span>
          </CircuitButton>
        )}
      </div>

      <CircuitFlowRail
        title="Rewards Circuit"
        activeStepId="refer"
        steps={[
          { nodeId: 'portal', label: 'Explore' },
          { nodeId: 'refer', label: 'Refer & Earn', clickable: false },
          { nodeId: 'passes', label: 'Redeem on Passes' },
          { nodeId: 'purchased_courses', label: 'My Unlocked Exams' },
        ]}
      />

      {!referralEnabled && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-xs font-medium text-amber-900 dark:text-amber-200">
          New referrals are currently paused. Your existing earnings history and wallet balance remain active.
        </div>
      )}

      {!user ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FACC15]/20 text-amber-700 dark:text-[#FACC15] flex items-center justify-center mx-auto">
            <Gift className="w-6 h-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-slate-950 dark:text-white">
            Sign in to view your Referral Code &amp; Earnings
          </h2>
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
          {/* Wallet & Earnings KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Available Balance
              </p>
              <p className="mt-1 text-2xl font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                ₹{walletBalanceInr}
              </p>
            </div>
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Total Earned
              </p>
              <p className="mt-1 text-2xl font-mono font-extrabold text-slate-950 dark:text-white tabular-nums">
                ₹{totalEarnedInr}
              </p>
            </div>
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Per Friend Referred
              </p>
              <p className="mt-1 text-2xl font-mono font-extrabold text-amber-700 dark:text-[#FACC15] tabular-nums">
                +₹{referrerReward}
              </p>
            </div>
            <div className="p-4 sm:p-5 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Friends Referred
              </p>
              <p className="mt-1 text-2xl font-mono font-extrabold text-slate-950 dark:text-white tabular-nums">
                {referralSummary.referredFriends.length}
              </p>
            </div>
          </div>

          {/* All Earnings History (Full Ledger: Name + @username + Date & Time + Earned) */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white">
                  All Earnings History
                </h2>
                <span className="px-2 py-0.5 text-[11px] font-mono font-bold rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
                  {earningsLedger.length}
                </span>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  Earned: ₹{totalEarnedInr}
                </span>
                {walletSpent > 0 && (
                  <span className="text-slate-500 dark:text-slate-400">
                    Used: ₹{walletSpent}
                  </span>
                )}
              </div>
            </div>

            {earningsLedger.length === 0 ? (
              <div className="px-6 py-10 text-center space-y-2">
                <UserCheck className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  No earnings yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Share your code <strong className="font-mono text-slate-900 dark:text-[#FACC15]">{myCode || '—'}</strong> to earn +₹{referrerReward} per friend.
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Table Header */}
                <div className="hidden sm:grid sm:grid-cols-[1.4fr_1fr_1.1fr_auto] gap-4 px-6 py-2.5 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <span>Name &amp; Username</span>
                  <span>Source</span>
                  <span>Date &amp; Time</span>
                  <span className="text-right">Earned</span>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {earningsLedger.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-5 sm:px-6 py-3.5 grid grid-cols-1 sm:grid-cols-[1.4fr_1fr_1.1fr_auto] gap-2 sm:gap-4 items-start sm:items-center"
                    >
                      {/* Full Name + @username */}
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-950 dark:text-white truncate">
                          {entry.personName}
                        </p>
                        <p className="text-xs font-mono text-amber-700 dark:text-[#FACC15] truncate">
                          {entry.username
                            ? `@${entry.username}`
                            : entry.codeUsed
                            ? `Code: ${entry.codeUsed}`
                            : '—'}
                        </p>
                      </div>

                      {/* Source */}
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                            entry.kind === 'referral'
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-500/30'
                              : 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-[#FACC15] border border-amber-200/70 dark:border-amber-500/30'
                          }`}
                        >
                          {entry.kind === 'referral' ? 'Friend Referral' : 'Registration Bonus'}
                        </span>
                      </div>

                      {/* Exact Date & Time */}
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{entry.dateTimeLabel}</span>
                      </div>

                      {/* Amount Earned */}
                      <div className="sm:text-right">
                        <span className="font-mono text-sm font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          +₹{entry.amountInr}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* Share Code & Enter Friend's Code */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Share Your Referral Code */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-950 dark:text-white">
                  Your Referral Code
                </h2>
                <span className="px-2.5 py-1 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-lg">
                  +₹{referrerReward} / friend
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Code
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
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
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
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-950 dark:text-white">
                  Enter a Friend&apos;s Referral Code
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  New accounts receive ₹{registrationReward} on registration. Linking a friend&apos;s code credits +₹{referrerReward} to them.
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
                    className="flex-1 px-3.5 py-2.5 text-sm font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#EAB308]"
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
                    <span>{claiming ? 'Applying...' : 'Apply Code'}</span>
                  </CircuitButton>
                </form>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

export default ReferAndEarnPage;
