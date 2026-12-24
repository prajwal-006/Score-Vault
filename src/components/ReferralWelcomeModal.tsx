import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { CheckCircle2, Gift, Loader2, X } from 'lucide-react';
import { db } from '../lib/firebase';
import {
  claimReferralCode,
  hasAnotherAccountClaimedReferralOnDevice,
  hasLocalReferralPromptSeen,
  markLocalReferralPromptSeen,
  markReferralPromptSeen,
} from '../lib/platformService';
import {
  formatPoints,
  resolveReferralPointsConfig,
} from '../lib/referralPoints';
import type { SiteSettings, UserProfile } from '../types/platform';

interface ReferralWelcomeModalProps {
  profile: UserProfile;
  siteSettings: SiteSettings;
  isNewAccount: boolean;
  initialCode?: string;
  onClaimed?: (code: string, rewardPoints: number, rewardInr: number) => void;
  onClearPendingCode?: () => void;
  onDismiss?: () => void;
}

export function ReferralWelcomeModal({
  profile,
  siteSettings,
  isNewAccount,
  initialCode = '',
  onClaimed,
  onClearPendingCode,
  onDismiss,
}: ReferralWelcomeModalProps) {
  const [visible, setVisible] = useState(false);
  const [code, setCode] = useState(initialCode.trim().toUpperCase());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedAfterError, setLockedAfterError] = useState(false);
  const [claimedInfo, setClaimedInfo] = useState<{
    code: string;
    points: number;
    inr: number;
  } | null>(null);

  const onClearPendingCodeRef = useRef(onClearPendingCode);
  const onDismissRef = useRef(onDismiss);
  onClearPendingCodeRef.current = onClearPendingCode;
  onDismissRef.current = onDismiss;

  const refCfg = resolveReferralPointsConfig(siteSettings);

  useEffect(() => {
    if (!initialCode) return;
    setCode(initialCode.trim().toUpperCase());
  }, [initialCode]);

  useEffect(() => {
    let active = true;

    // Strictly brand-new accounts that have never seen or redeemed a referral prompt
    if (
      !isNewAccount ||
      siteSettings.referralEnabled === false ||
      profile.referralPromptSeen === true ||
      Boolean(profile.referredBy && profile.referredBy.trim() !== '') ||
      hasLocalReferralPromptSeen(profile.uid)
    ) {
      setVisible(false);
      return;
    }

    if (hasAnotherAccountClaimedReferralOnDevice(profile.uid)) {
      void markReferralPromptSeen(profile.uid);
      onClearPendingCodeRef.current?.();
      setVisible(false);
      onDismissRef.current?.();
      return;
    }

    // Verify against server records once before displaying (never re-trigger after cache clear)
    void Promise.all([
      getDoc(doc(db, 'referrals', profile.uid)),
      getDoc(doc(db, 'users', profile.uid)),
    ])
      .then(([refSnap, userSnap]) => {
        if (!active) return;
        const serverUser = userSnap.exists()
          ? (userSnap.data() as Partial<UserProfile>)
          : null;
        const alreadySeen =
          refSnap.exists() ||
          serverUser?.referralPromptSeen === true ||
          Boolean(serverUser?.referredBy && serverUser.referredBy.trim() !== '');

        if (alreadySeen) {
          markLocalReferralPromptSeen(profile.uid);
          if (serverUser?.referralPromptSeen !== true) {
            void markReferralPromptSeen(profile.uid);
          }
          onClearPendingCodeRef.current?.();
          setVisible(false);
          onDismissRef.current?.();
        } else {
          setVisible(true);
        }
      })
      .catch(() => {
        // Never nag aggressively on offline or transient read failure
      });

    return () => {
      active = false;
    };
  }, [
    profile.uid,
    profile.referralPromptSeen,
    profile.referredBy,
    siteSettings.referralEnabled,
    isNewAccount,
  ]);

  const handleClose = useCallback(() => {
    if (!claimedInfo) {
      void markReferralPromptSeen(profile.uid);
      onClearPendingCodeRef.current?.();
    }
    setVisible(false);
    onDismissRef.current?.();
  }, [claimedInfo, profile.uid]);

  useEffect(() => {
    if (!visible || submitting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, submitting, handleClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockedAfterError || submitting) return;
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) {
      setError('Enter a referral code.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const record = await claimReferralCode(profile, cleaned, siteSettings);
      markLocalReferralPromptSeen(profile.uid);
      onClearPendingCode?.();
      const awardedPts = record.refereePoints ?? refCfg.rewardPoints;
      const awardedInr = record.refereeRewardInr ?? refCfg.rewardRupees;
      setClaimedInfo({
        code: record.referralCode,
        points: awardedPts,
        inr: awardedInr,
      });
      onClaimed?.(record.referralCode, awardedPts, awardedInr);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Invalid referral code.';
      setError(msg);
      setLockedAfterError(true);
      // Permanently mark seen after invalid feedback so this prompt never reappears
      void markReferralPromptSeen(profile.uid);
      onClearPendingCode?.();
    } finally {
      setSubmitting(false);
    }
  };

  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-safe bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sv-referral-welcome-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-700/60 flex items-center justify-center shrink-0">
              {claimedInfo ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Gift className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="sv-referral-welcome-title"
                className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight"
              >
                {claimedInfo ? 'Referral Applied' : 'Referral Code'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {claimedInfo ? (
          <div className="px-5 pb-5 space-y-4">
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 p-4 text-center space-y-1">
              <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                +{formatPoints(claimedInfo.points)}
              </p>
              <p className="text-xs text-emerald-700/90 dark:text-emerald-300/80">
                <span className="font-mono font-bold">{claimedInfo.code}</span> · ₹{claimedInfo.inr}
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="w-full h-10 rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-600 text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
            >
              Continue
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-5 pb-5 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="sv-referral-welcome-input"
                className="sr-only"
              >
                Referral Code
              </label>
              <input
                id="sv-referral-welcome-input"
                type="text"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase());
                  if (error && !lockedAfterError) setError(null);
                }}
                placeholder="SV-XXXXXX"
                autoComplete="off"
                enterKeyHint="done"
                maxLength={32}
                disabled={submitting || lockedAfterError}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono font-bold uppercase tracking-wide text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60"
              />
              {error && (
                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  {error}
                </p>
              )}
            </div>

            {lockedAfterError ? (
              <button
                type="button"
                onClick={handleClose}
                className="w-full h-10 rounded-xl bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={submitting}
                  className="h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  Skip
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {submitting ? 'Applying…' : 'Apply'}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
