import { useEffect, useState, type FormEvent } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { CheckCircle2, Gift, Loader2, X } from 'lucide-react';
import { db } from '../lib/firebase';
import { claimReferralCode } from '../lib/platformService';
import {
  formatPoints,
  resolveReferralPointsConfig,
} from '../lib/referralPoints';
import type { SiteSettings, UserProfile } from '../types/platform';

const SKIP_KEY_PREFIX = 'sv_ref_prompt_done_v1_';

function hasDonePrompt(uid: string): boolean {
  try {
    return localStorage.getItem(`${SKIP_KEY_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

function markPromptDone(uid: string): void {
  try {
    localStorage.setItem(`${SKIP_KEY_PREFIX}${uid}`, '1');
  } catch {
    // Ignore storage restrictions
  }
}

interface ReferralWelcomeModalProps {
  profile: UserProfile;
  siteSettings: SiteSettings;
  isNewAccount: boolean;
  initialCode?: string;
  onClaimed?: (code: string, rewardPoints: number, rewardInr: number) => void;
  onClearPendingCode?: () => void;
}

export function ReferralWelcomeModal({
  profile,
  siteSettings,
  isNewAccount,
  initialCode = '',
  onClaimed,
  onClearPendingCode,
}: ReferralWelcomeModalProps) {
  const [visible, setVisible] = useState(false);
  const [code, setCode] = useState(initialCode.trim().toUpperCase());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimedInfo, setClaimedInfo] = useState<{
    code: string;
    points: number;
    inr: number;
  } | null>(null);

  const refCfg = resolveReferralPointsConfig(siteSettings);

  useEffect(() => {
    if (!initialCode) return;
    setCode(initialCode.trim().toUpperCase());
  }, [initialCode]);

  useEffect(() => {
    let active = true;
    // Only prompt brand-new registered accounts (never existing users logging back in)
    if (!isNewAccount) {
      setVisible(false);
      return;
    }
    if (siteSettings.referralEnabled === false) {
      setVisible(false);
      return;
    }
    if (hasDonePrompt(profile.uid)) {
      setVisible(false);
      return;
    }

    // Check Firestore once to make sure this user hasn't already claimed a referral code
    void getDoc(doc(db, 'referrals', profile.uid))
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          markPromptDone(profile.uid);
          setVisible(false);
        } else {
          setVisible(true);
        }
      })
      .catch(() => {
        // If offline / transient read error, do not nag aggressively
      });

    return () => {
      active = false;
    };
  }, [profile.uid, siteSettings.referralEnabled, isNewAccount]);

  const handleSkip = () => {
    markPromptDone(profile.uid);
    onClearPendingCode?.();
    setVisible(false);
  };

  useEffect(() => {
    if (!visible || submitting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (claimedInfo) setVisible(false);
        else {
          markPromptDone(profile.uid);
          onClearPendingCode?.();
          setVisible(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, submitting, claimedInfo, profile.uid, onClearPendingCode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) {
      setError('Please enter a referral code.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const record = await claimReferralCode(profile, cleaned, siteSettings);
      markPromptDone(profile.uid);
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
        err instanceof Error
          ? err.message
          : 'Could not apply that referral code. Please check the spelling and try again.';
      setError(msg);
      if (msg.toLowerCase().includes('already applied')) {
        markPromptDone(profile.uid);
        onClearPendingCode?.();
      }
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
                {claimedInfo ? 'Referral Applied!' : 'Do you have a referral code?'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {claimedInfo
                  ? 'Both accounts have been credited.'
                  : 'Welcome to Score Vault'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={claimedInfo ? () => setVisible(false) : handleSkip}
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
                +{formatPoints(claimedInfo.points)} each!
              </p>
              <p className="text-xs text-emerald-700/90 dark:text-emerald-300/80">
                Code <span className="font-mono font-bold">{claimedInfo.code}</span> added{' '}
                <span className="font-semibold">₹{claimedInfo.inr}</span> pass discount to both
                you and your friend.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setVisible(false)}
              className="w-full h-10 rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-600 text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
            >
              Continue to Score Vault
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-5 pb-5 space-y-4">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Enter a friend&apos;s referral code and{' '}
              <span className="font-bold text-slate-900 dark:text-white">
                both of you earn {formatPoints(refCfg.rewardPoints)}
              </span>{' '}
              (₹{refCfg.rewardRupees} off any pass).
            </p>

            <div className="space-y-1.5">
              <label
                htmlFor="sv-referral-welcome-input"
                className="block text-[11px] font-bold text-slate-600 dark:text-slate-400"
              >
                Referral Code
              </label>
              <input
                id="sv-referral-welcome-input"
                type="text"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase());
                  if (error) setError(null);
                }}
                placeholder="e.g. SV-PRAJ4K"
                autoComplete="off"
                enterKeyHint="done"
                maxLength={32}
                disabled={submitting}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono font-bold uppercase tracking-wide text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
              />
              {error && (
                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{error}</p>
              )}
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {submitting ? 'Applying…' : 'Apply Code'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
