import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Gift,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MessageCircle,
  MessageSquare,
  Repeat,
  Save,
  Share2,
  User as UserIcon,
} from 'lucide-react';
import {
  formatShortDate,
  formatSubscriptionStatusLabel,
  getPrimaryActiveSubscription,
  isSubscriptionEntitled,
} from '../data/subscriptionPlans';
import { cancelOwnSubscriptionAtCycleEnd } from '../lib/billingService';
import { getPatronAvatarRingClass, PatronTierBadge } from './PatronBadge';
import { auth, sendPasswordResetEmail, updateProfile } from '../lib/firebase';
import { computeGamificationProfile } from '../lib/gamification';
import {
  blockDigitsKeyDown,
  blockLettersKeyDown,
  CITY_RULE_HINT,
  isValidCityName,
  isValidPersonName,
  isValidPhoneDigits,
  NAME_RULE_HINT,
  PHONE_RULE_HINT,
  sanitizeCityInput,
  sanitizeNameInput,
  sanitizePhoneInput,
} from '../lib/inputValidation';
import { getEffectiveUsername } from '../lib/officialIdentity';
import {
  claimReferralCode,
  ensureUserReferralCode,
  formatStudyDuration,
  loadLocalStudySeconds,
  updateStudentProfile,
  type UserReferralSummary,
} from '../lib/platformService';
import { DEFAULT_SITE_SETTINGS } from '../data/seedPlatform';
import {
  formatDateShort,
  formatDateTimeShort,
  getDaysRemaining,
  getGovernanceTierMeta,
  hasActivePass,
  type AdminAccessContext,
  type AppRoute,
  type PatronPerksRecord,
  type ScoreVaultPaymentRecord,
  type SiteSettings,
  type TestAttempt,
  type UserProfile,
  type UserSubscriptionRecord,
} from '../types/platform';
import { INDIAN_STATES } from './AuthModal';
import {
  getOfficialTierTheme,
  OfficialHandlePill,
  OfficialTierIcon,
  resolveOfficialIdentityFromAdminAccess,
} from './OfficialHandleBadge';

interface ProfilePageProps {
  user: User | null;
  profile: UserProfile | null;
  siteSettings: SiteSettings;
  userAttempts: TestAttempt[];
  userSubscriptions?: UserSubscriptionRecord[];
  userPayments?: ScoreVaultPaymentRecord[];
  walletBalanceInr: number;
  referralSummary?: UserReferralSummary;
  initialPendingCode?: string;
  initialSection?: ProfileSection;
  onClearPendingCode?: () => void;
  patronPerks?: PatronPerksRecord | null;
  isAdmin: boolean;
  adminAccess: AdminAccessContext;
  onNavigate: (route: AppRoute) => void;
  onOpenPermissions: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export type ProfileSection = 'overview' | 'edit' | 'pass' | 'refer';

export const ProfilePage: React.FC<ProfilePageProps> = ({
  user,
  profile,
  siteSettings,
  userAttempts,
  userSubscriptions = [],
  userPayments = [],
  walletBalanceInr,
  referralSummary = { referredFriends: [], claimedByMe: null, totalEarnedInr: 0 },
  initialPendingCode = '',
  initialSection,
  onClearPendingCode,
  patronPerks,
  isAdmin,
  adminAccess,
  onNavigate,
  onSignIn,
  onSignOut,
  onNotify,
}) => {
  const referralEnabled = siteSettings.referralEnabled !== false;
  const [activeSection, setActiveSection] = useState<ProfileSection>(() =>
    initialSection === 'refer' && referralEnabled ? 'refer' : initialSection || 'overview'
  );
  const [fullName, setFullName] = useState('');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [stateName, setStateName] = useState('Karnataka');
  const [city, setCity] = useState('');
  const [saving, setSaving] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [confirmCancelSubId, setConfirmCancelSubId] = useState<string | null>(null);
  const [cancellingSub, setCancellingSub] = useState(false);

  // Refer a Friend state
  const [referralCode, setReferralCode] = useState<string>(profile?.referralCode || '');
  const [loadingCode, setLoadingCode] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [claimInput, setClaimInput] = useState(initialPendingCode);
  const [claimingCode, setClaimingCode] = useState(false);

  useEffect(() => {
    if (initialSection === 'refer' && referralEnabled) {
      setActiveSection('refer');
    } else if (initialSection && initialSection !== 'refer') {
      setActiveSection(initialSection);
    }
  }, [initialSection, referralEnabled]);

  useEffect(() => {
    if (!referralEnabled && activeSection === 'refer') {
      setActiveSection('overview');
    }
  }, [referralEnabled, activeSection]);

  useEffect(() => {
    if (initialPendingCode && !claimInput) {
      setClaimInput(initialPendingCode);
    }
  }, [initialPendingCode, claimInput]);

  useEffect(() => {
    if (!profile || !referralEnabled) return;
    if (profile.referralCode) {
      setReferralCode(profile.referralCode);
      return;
    }
    let cancelled = false;
    setLoadingCode(true);
    void ensureUserReferralCode(profile)
      .then((code) => {
        if (!cancelled) setReferralCode(code);
      })
      .catch(() => {
        // Ignore silent code generation errors
      })
      .finally(() => {
        if (!cancelled) setLoadingCode(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profile, referralEnabled]);

  const referrerReward =
    siteSettings.referralReferrerRewardInr ??
    DEFAULT_SITE_SETTINGS.referralReferrerRewardInr ??
    30;
  const friendReward =
    siteSettings.referralFriendRewardInr ??
    DEFAULT_SITE_SETTINGS.referralFriendRewardInr ??
    20;
  const shareTemplate =
    siteSettings.referralShareMessage?.trim() ||
    DEFAULT_SITE_SETTINGS.referralShareMessage ||
    'Join SCORE VAULT with my invite code and unlock exam prep rewards!';

  const referralShareUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://scorevault.in';
    return referralCode ? `${origin}/?ref=${encodeURIComponent(referralCode)}` : origin;
  }, [referralCode]);

  const fullShareText = useMemo(() => {
    const codePart = referralCode ? `Use my code: ${referralCode}` : '';
    return `${shareTemplate} ${codePart}\n${referralShareUrl}`.trim();
  }, [shareTemplate, referralCode, referralShareUrl]);

  const whatsappHref = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(fullShareText)}`,
    [fullShareText]
  );

  const smsHref = useMemo(
    () => `sms:?body=${encodeURIComponent(fullShareText)}`,
    [fullShareText]
  );

  const handleCopyText = async (value: string, kind: 'code' | 'link') => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(kind);
      onNotify(kind === 'code' ? 'Referral code copied.' : 'Invite link copied.');
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      onNotify('Copy failed — please select and copy manually.', 'error');
    }
  };

  const handleNativeShare = async () => {
    if (!referralCode) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `${siteSettings.businessBrandName || 'SCORE VAULT'} — Invite`,
          text: `${shareTemplate} Code: ${referralCode}`,
          url: referralShareUrl,
        });
        return;
      } catch {
        // User cancelled or fallback to copy
      }
    }
    await handleCopyText(fullShareText, 'link');
  };

  const handleClaimReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const clean = claimInput.trim().toUpperCase();
    if (!clean) {
      onNotify('Enter a referral code first.', 'error');
      return;
    }
    setClaimingCode(true);
    try {
      const result = await claimReferralCode(profile, clean, siteSettings);
      onNotify(
        `Code ${result.referralCode} linked! ${result.referrerName} earned +₹${result.referrerRewardInr}.`,
        'success'
      );
      setClaimInput('');
      onClearPendingCode?.();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to apply this referral code.',
        'error'
      );
    } finally {
      setClaimingCode(false);
    }
  };

  const primarySubscription = useMemo(
    () => getPrimaryActiveSubscription(userSubscriptions),
    [userSubscriptions]
  );
  const subEntitled = isSubscriptionEntitled(primarySubscription);

  const handleCancelAutoPay = async (subId: string) => {
    setCancellingSub(true);
    try {
      const res = await cancelOwnSubscriptionAtCycleEnd(subId);
      setConfirmCancelSubId(null);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to cancel AutoPay right now.', 'error');
    } finally {
      setCancellingSub(false);
    }
  };

  const effectiveHandle = getEffectiveUsername({
    email: profile?.email || user?.email,
    usernameLower: profile?.usernameLower,
    username: profile?.username,
  });

  const myOfficialIdentity = useMemo(
    () => (isAdmin ? resolveOfficialIdentityFromAdminAccess(adminAccess) : null),
    [isAdmin, adminAccess]
  );
  const myOfficialTheme = useMemo(
    () => (myOfficialIdentity ? getOfficialTierTheme(myOfficialIdentity) : null),
    [myOfficialIdentity]
  );

  useEffect(() => {
    if (!profile && !user) return;
    setFullName(sanitizeNameInput(profile?.displayName || user?.displayName || ''));
    setPhoneDigits(
      sanitizePhoneInput((profile?.phone || user?.phoneNumber || '').replace(/^\+\d{1,3}/, ''), 10)
    );
    setStateName(profile?.state || 'Karnataka');
    setCity(sanitizeCityInput(profile?.city || ''));
  }, [profile, user]);

  const gameProfile = useMemo(
    () => computeGamificationProfile(userAttempts, siteSettings),
    [userAttempts, siteSettings]
  );

  const activePass = hasActivePass(profile);
  const daysLeft = getDaysRemaining(profile);
  const expiryShort = formatDateShort(profile?.validUntil);
  const isPasswordAccount = Boolean(
    user?.providerData?.some((p) => p.providerId === 'password') || profile?.authMethod === 'email'
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const cleanName = sanitizeNameInput(fullName).trim();
    if (!isValidPersonName(cleanName)) {
      onNotify('Full Name must contain letters only (at least 2 characters).', 'error');
      return;
    }

    const cleanCity = sanitizeCityInput(city).trim();
    if (cleanCity.length > 0 && !isValidCityName(cleanCity)) {
      onNotify('City must contain letters only.', 'error');
      return;
    }

    const cleanPhone = sanitizePhoneInput(phoneDigits, 10);
    if (cleanPhone.length > 0 && !isValidPhoneDigits(cleanPhone, false)) {
      onNotify('Mobile number must be 10 digits, or leave blank.', 'error');
      return;
    }

    setSaving(true);
    try {
      const formattedPhone = cleanPhone.length === 10 ? `+91${cleanPhone}` : '';
      await updateStudentProfile(user.uid, {
        displayName: cleanName,
        phone: formattedPhone,
        state: stateName,
        city: cleanCity,
        targetExam: profile?.targetExam || 'upsc_psc',
        qualification: profile?.qualification || 'Graduate',
      });
      try {
        await updateProfile(user, { displayName: cleanName });
      } catch {
        // Non-fatal auth displayName sync
      }
      onNotify('Profile saved.', 'success');
      setActiveSection('overview');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to save profile right now.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSendPasswordReset = async () => {
    const email = user?.email || profile?.email;
    if (!email) return;
    setSendingReset(true);
    try {
      await sendPasswordResetEmail(auth, email);
      onNotify(`Password reset link sent to ${email}.`, 'success');
    } catch {
      onNotify('Could not send password reset email right now.', 'error');
    } finally {
      setSendingReset(false);
    }
  };

  if (!user) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-14">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#0F172A] text-[#FACC15] flex items-center justify-center">
            <UserIcon className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Your Profile</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Sign in to view your account details, test progress graphs, and pass status.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl transition-colors cursor-pointer"
          >
            Sign In / Create Account
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  const displayName = profile?.displayName || user.displayName || 'Student';
  const email = profile?.email || user.email || '';
  const locationText = [profile?.city, profile?.state].filter(Boolean).join(', ');
  const tierMeta = isAdmin
    ? getGovernanceTierMeta(
        adminAccess.isRootOwner ? 0 : adminAccess.level,
        adminAccess.isPrimaryFounder
      )
    : null;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Compact Identity Header */}
      <section
        className={`rounded-2xl p-5 sm:p-6 ${
          myOfficialTheme
            ? `${myOfficialTheme.cardHeaderClass} ${myOfficialTheme.cardBorderClass} shadow-md`
            : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div
              className={`w-14 h-14 rounded-xl flex items-center justify-center text-xl font-bold overflow-hidden shrink-0 ${
                myOfficialTheme
                  ? myOfficialTheme.avatarBoxClass
                  : `bg-[#0F172A] text-[#FACC15] ${getPatronAvatarRingClass(patronPerks?.tierId)}`
              }`}
            >
              {myOfficialIdentity ? (
                <OfficialTierIcon identity={myOfficialIdentity} className="w-7 h-7" />
              ) : user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                displayName.charAt(0).toUpperCase()
              )}
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  className={`text-lg sm:text-xl font-bold truncate ${
                    myOfficialTheme ? 'text-white' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {displayName}
                </h1>
                {patronPerks && patronPerks.tierId !== 'none' && (
                  <PatronTierBadge tierId={patronPerks.tierId} />
                )}
              </div>

              {myOfficialIdentity && effectiveHandle && (
                <OfficialHandlePill
                  handle={effectiveHandle}
                  identity={myOfficialIdentity}
                  size="sm"
                />
              )}

              <div
                className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs ${
                  myOfficialTheme ? 'text-white/75' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span className="truncate">{email}</span>
                {myOfficialTheme ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-white/90">
                      {myOfficialTheme.roleSubtitle}
                    </span>
                  </>
                ) : (
                  <>
                    {tierMeta && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#CA8A04] dark:text-[#FACC15]">
                          {tierMeta.shortBadge}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        activePass
                          ? 'font-medium text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }
                    >
                      {activePass ? profile?.activePassName || 'Active Pass' : 'Free Plan'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={onSignOut}
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
                myOfficialTheme
                  ? 'text-white border border-white/25 hover:bg-white/10'
                  : 'text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </section>

      {/* Focused Sub-Page Switcher */}
      <div
        role="tablist"
        aria-label="Profile sections"
        className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl w-full sm:w-fit"
      >
        {(
          myOfficialIdentity
            ? ([
                { id: 'overview' as const, label: 'Official Overview' },
                { id: 'edit' as const, label: 'Account Settings' },
                ...(referralEnabled
                  ? [{ id: 'refer' as const, label: 'Refer a Friend' }]
                  : []),
              ])
            : ([
                { id: 'overview' as const, label: 'Overview' },
                { id: 'edit' as const, label: 'Edit Details' },
                { id: 'pass' as const, label: 'My Subscription' },
                ...(referralEnabled
                  ? [{ id: 'refer' as const, label: 'Refer a Friend' }]
                  : []),
              ])
        ).map((tab) => {
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSection(tab.id)}
              className={`flex-1 sm:flex-initial px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {activeSection === 'overview' && (
        <div className="space-y-6">
          {myOfficialIdentity && myOfficialTheme ? (
            <div
              className={`rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-2 ${myOfficialTheme.cardBorderClass}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`text-xs font-extrabold uppercase tracking-wider ${myOfficialTheme.accentTextClass}`}>
                  {myOfficialTheme.badgeLabel}
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {myOfficialTheme.roleSubtitle}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {myOfficialTheme.authorityLine}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="p-4 sm:p-5 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">Tests Taken</p>
                <p className="mt-1 text-xl sm:text-2xl font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                  {gameProfile.testsCompleted}
                </p>
              </div>
              <div className="p-4 sm:p-5 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">Avg Accuracy</p>
                <p className="mt-1 text-xl sm:text-2xl font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                  {gameProfile.avgAccuracyPct}%
                </p>
              </div>
              <div className="p-4 sm:p-5 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">Daily Streak</p>
                <p className="mt-1 text-xl sm:text-2xl font-mono font-bold text-[#CA8A04] dark:text-[#FACC15] tabular-nums">
                  {gameProfile.currentStreakDays}d
                </p>
              </div>
              <div className="p-4 sm:p-5 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">Total Study Time</p>
                <p className="mt-1 text-xl sm:text-2xl font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatStudyDuration(
                    Math.max(profile?.totalStudySeconds || 0, loadLocalStudySeconds(user?.uid))
                  )}
                </p>
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            <div className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
              <span className="text-slate-500 dark:text-slate-400">Full Name</span>
              <span className="font-semibold text-slate-900 dark:text-white text-right">
                {displayName}
              </span>
            </div>
            <div className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
              <span className="text-slate-500 dark:text-slate-400">Total Study Time</span>
              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 text-right tabular-nums">
                {formatStudyDuration(
                  Math.max(profile?.totalStudySeconds || 0, loadLocalStudySeconds(user?.uid))
                )}
              </span>
            </div>
            <div className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
              <span className="text-slate-500 dark:text-slate-400">Email</span>
              <span className="font-mono text-xs sm:text-sm text-slate-900 dark:text-white text-right truncate">
                {email}
              </span>
            </div>
            {profile?.phone && (
              <div className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
                <span className="text-slate-500 dark:text-slate-400">Mobile</span>
                <span className="font-mono text-xs sm:text-sm text-slate-900 dark:text-white tabular-nums">
                  {profile.phone}
                </span>
              </div>
            )}
            {locationText && (
              <div className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
                <span className="text-slate-500 dark:text-slate-400">Location</span>
                <span className="text-slate-900 dark:text-white text-right">{locationText}</span>
              </div>
            )}
            {!myOfficialIdentity && (
              <div className="px-5 py-3.5 flex items-center justify-between gap-4 text-sm">
                <span className="text-slate-500 dark:text-slate-400">Pass Status</span>
                <button
                  type="button"
                  onClick={() => setActiveSection('pass')}
                  className="inline-flex items-center gap-1 font-semibold text-[#CA8A04] dark:text-[#FACC15] hover:underline cursor-pointer"
                >
                  <span>
                    {activePass
                      ? `${profile?.activePassName || 'Active Pass'} (${daysLeft}d left)`
                      : 'Free Plan'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setActiveSection('edit')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl transition-colors cursor-pointer"
            >
              Edit Profile Details
            </button>
          </div>
        </div>
      )}

      {/* EDIT DETAILS */}
      {activeSection === 'edit' && (
        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
        >
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Edit Details</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Update your name, contact number, or location.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Full Name *
              </label>
              <input
                type="text"
                required
                pattern="[^\d]{2,80}"
                title={NAME_RULE_HINT}
                value={fullName}
                onKeyDown={blockDigitsKeyDown}
                onChange={(e) => setFullName(sanitizeNameInput(e.target.value))}
                placeholder="Your full name"
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Mobile Number (Optional)
              </label>
              <div className="flex gap-2">
                <span className="inline-flex items-center px-3 py-2.5 text-xs font-mono font-semibold border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
                  +91
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]{10}"
                  maxLength={10}
                  title={PHONE_RULE_HINT}
                  value={phoneDigits}
                  onKeyDown={(e) => blockLettersKeyDown(e, false)}
                  onChange={(e) => setPhoneDigits(sanitizePhoneInput(e.target.value, 10))}
                  placeholder="10-digit mobile number"
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#EAB308]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                State / UT
              </label>
              <select
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#EAB308]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                City (Optional)
              </label>
              <input
                type="text"
                pattern="[^\d]{0,60}"
                title={CITY_RULE_HINT}
                value={city}
                onKeyDown={blockDigitsKeyDown}
                onChange={(e) => setCity(sanitizeCityInput(e.target.value))}
                placeholder="e.g. Bengaluru"
                className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            {isPasswordAccount ? (
              <button
                type="button"
                disabled={sendingReset}
                onClick={() => void handleSendPasswordReset()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer disabled:opacity-60"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {sendingReset ? 'Sending...' : 'Reset Password'}
              </button>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Signed in with Google
              </span>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl transition-colors cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}

      {/* MY SUBSCRIPTION & BILLING */}
      {activeSection === 'pass' && (
        <div className="space-y-5">
          {/* Active Subscription Card */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {primarySubscription?.billingType === 'autopay' ? (
                    <Repeat className="w-3.5 h-3.5 text-[#4A7C59] dark:text-emerald-400" />
                  ) : (
                    <CreditCard className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                  )}
                  <span>
                    {primarySubscription
                      ? primarySubscription.billingType === 'autopay'
                        ? 'Razorpay AutoPay Subscription'
                        : 'One-Time / Manual Pass'
                      : 'Plan & Billing'}
                  </span>
                </div>
                <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                  {primarySubscription && subEntitled
                    ? primarySubscription.planName
                    : activePass
                    ? profile?.activePassName || 'Active Exam Pass'
                    : 'Free Plan'}
                </h2>
              </div>

              {!primarySubscription && !activePass && (
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'passes' })}
                  className="h-9 px-4 rounded-xl bg-[#4A7C59] hover:bg-[#3d674a] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer self-start"
                >
                  <span>Explore Plans</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {primarySubscription?.status === 'pending' && primarySubscription.graceUntil && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <p>
                  AutoPay renewal is retrying. Your 3-day grace access stays unlocked through{' '}
                  <strong className="font-mono tabular-nums">
                    {formatShortDate(primarySubscription.graceUntil)}
                  </strong>
                  .
                </p>
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <div className="pb-3.5 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Billing Status</span>
                <span
                  className={`font-bold ${
                    primarySubscription
                      ? primarySubscription.status === 'active' ||
                        primarySubscription.status === 'authenticated'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : primarySubscription.status === 'pending'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-700 dark:text-slate-300'
                      : activePass
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {primarySubscription
                    ? `${formatSubscriptionStatusLabel(primarySubscription.status)}${
                        primarySubscription.cancelAtCycleEnd ? ' · Ends at Cycle End' : ''
                      }`
                    : activePass
                    ? 'Active'
                    : 'No Active Subscription'}
                </span>
              </div>

              {primarySubscription && primarySubscription.currentPeriodEnd > 0 && (
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-500 dark:text-slate-400">
                    {primarySubscription.billingType === 'autopay' &&
                    primarySubscription.status === 'active' &&
                    !primarySubscription.cancelAtCycleEnd
                      ? 'Next Billing Date'
                      : 'Access Valid Through'}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    {formatShortDate(primarySubscription.currentPeriodEnd)}
                  </span>
                </div>
              )}

              {!primarySubscription && activePass && (
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-500 dark:text-slate-400">Valid Until</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    {expiryShort} ({daysLeft}d left)
                  </span>
                </div>
              )}

              {primarySubscription && primarySubscription.amountINR > 0 && (
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-500 dark:text-slate-400">Recurring Amount</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                    ₹{primarySubscription.amountINR}
                    {primarySubscription.interval === 'quarterly' ? ' / 3 mo' : ' / mo'}
                  </span>
                </div>
              )}

              <div className="pt-3.5 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Wallet Balance</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  ₹{walletBalanceInr}
                </span>
              </div>
            </div>

            {/* Self-Serve Cancel AutoPay at Cycle End */}
            {primarySubscription &&
              primarySubscription.billingType === 'autopay' &&
              (primarySubscription.status === 'active' ||
                primarySubscription.status === 'authenticated' ||
                primarySubscription.status === 'pending') &&
              !primarySubscription.cancelAtCycleEnd && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Cancelling stops future renewals while keeping full access until{' '}
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {formatShortDate(primarySubscription.currentPeriodEnd)}
                    </span>
                    .
                  </p>
                  {confirmCancelSubId === primarySubscription.id ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={cancellingSub}
                        onClick={() => void handleCancelAutoPay(primarySubscription.id)}
                        className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {cancellingSub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Confirm Cancel</span>
                      </button>
                      <button
                        type="button"
                        disabled={cancellingSub}
                        onClick={() => setConfirmCancelSubId(null)}
                        className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Keep Plan
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelSubId(primarySubscription.id)}
                      className="h-9 px-4 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-bold transition-colors cursor-pointer shrink-0 self-start sm:self-center"
                    >
                      Cancel AutoPay at Cycle End
                    </button>
                  )}
                </div>
              )}
          </div>

          {/* Payment History Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  Payment History
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Receipts for AutoPay renewals, exam packs, and unlocks.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                {userPayments.length} {userPayments.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>

            {userPayments.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No payment receipts recorded on your account yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Plan / Item</th>
                      <th className="px-5 py-3">Payment ID</th>
                      <th className="px-5 py-3 text-right">Amount</th>
                      <th className="px-5 py-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                    {userPayments.map((pay) => {
                      const createdMs =
                        typeof pay.createdAt === 'number'
                          ? pay.createdAt
                          : pay.createdAt?.toMillis?.() || 0;
                      const isRefunded =
                        pay.status === 'refunded' || pay.status === 'partially_refunded';
                      return (
                        <tr key={pay.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-5 py-3.5 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                            {createdMs ? formatShortDate(createdMs) : 'Just now'}
                          </td>
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {pay.title || pay.planTitle || 'ScoreVault Plan'}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {pay.billingType === 'autopay' ? 'AutoPay' : 'One-Time'}
                              {pay.refundId ? ` · Refund ${pay.refundId}` : ''}
                            </p>
                          </td>
                          <td className="px-5 py-3.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {pay.razorpayPaymentId || pay.paymentId}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                            ₹{pay.amountINR.toLocaleString('en-IN')}
                          </td>
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            <span
                              className={`font-bold ${
                                isRefunded
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {pay.status === 'refunded'
                                ? 'Refunded'
                                : pay.status === 'partially_refunded'
                                ? 'Partial Refund'
                                : 'Paid'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* REFER A FRIEND (Admin-Controllable) */}
      {activeSection === 'refer' && referralEnabled && (
        <div className="space-y-5">
          {/* Compact Wallet & Multi-Referral Reward Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="p-4 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Your Points
              </p>
              <p className="mt-1 text-xl font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                ₹{walletBalanceInr}
              </p>
            </div>
            <div className="p-4 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Registration Bonus
              </p>
              <p className="mt-1 text-xl font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                ₹{friendReward}
              </p>
            </div>
            <div className="p-4 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Per Friend Referred
              </p>
              <p className="mt-1 text-xl font-mono font-bold text-[#0F172A] dark:text-[#FACC15] tabular-nums">
                +₹{referrerReward}
              </p>
            </div>
            <div className="p-4 text-center">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Friends Referred
              </p>
              <p className="mt-1 text-xl font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {referralSummary.referredFriends.length}
              </p>
            </div>
          </div>

          {/* Your Referral Code & WhatsApp / SMS Sharing */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-[#FACC15] flex items-center justify-center shrink-0">
                <Gift className="w-4 h-4" />
              </div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Invite a Friend
              </h2>
            </div>

            {/* Code Box */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Your Referral Code
                </p>
                <p className="mt-0.5 text-xl font-mono font-extrabold tracking-widest text-slate-950 dark:text-[#FACC15]">
                  {loadingCode ? 'Generating...' : referralCode || '—'}
                </p>
              </div>
              <button
                type="button"
                disabled={!referralCode}
                onClick={() => void handleCopyText(referralCode, 'code')}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer shrink-0"
              >
                {copiedType === 'code' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Code
                  </>
                )}
              </button>
            </div>

            {/* Direct Share Actions: WhatsApp, SMS, Copy Link, Native Share */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>WhatsApp</span>
              </a>

              <a
                href={smsHref}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold transition-colors"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span>SMS</span>
              </a>

              <button
                type="button"
                disabled={!referralCode}
                onClick={() => void handleCopyText(referralShareUrl, 'link')}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {copiedType === 'link' ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4 shrink-0" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!referralCode}
                onClick={() => void handleNativeShare()}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-amber-300/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 hover:bg-amber-100/80 dark:hover:bg-amber-500/20 text-amber-900 dark:text-[#FACC15] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                <Share2 className="w-4 h-4 shrink-0" />
                <span>Share</span>
              </button>
            </div>
          </div>

          {/* Apply a Friend's Referral Code */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Enter a Friend&apos;s Referral Code
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              New accounts get ₹{friendReward} on registering. Entering a friend&apos;s code credits +₹{referrerReward} to your friend.
            </p>
            {referralSummary.claimedByMe ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Linked to{' '}
                  <strong className="font-mono">{referralSummary.claimedByMe.referralCode}</strong>
                </span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  Friend earned +₹{referralSummary.claimedByMe.referrerRewardInr}
                </span>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleClaimReferral(e)}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <input
                  type="text"
                  value={claimInput}
                  onChange={(e) => setClaimInput(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g. SV-XXXX)"
                  maxLength={24}
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#EAB308]"
                />
                <button
                  type="submit"
                  disabled={claimingCode || !claimInput.trim()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {claimingCode && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {claimingCode ? 'Applying...' : 'Apply Code'}
                </button>
              </form>
            )}
          </div>

          {/* Earnings & Invited Friends List */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Earnings History ({referralSummary.referredFriends.length})
              </h3>
              <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                +₹{Math.max(profile?.walletEarnedInr ?? 0, referralSummary.totalEarnedInr)} total
              </span>
            </div>
            {referralSummary.referredFriends.length === 0 ? (
              <div className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No friend referrals yet. Share your code to earn +₹{referrerReward} per friend.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {referralSummary.referredFriends.map((r) => (
                  <div
                    key={r.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {r.refereeName}
                        {r.refereeUsername && (
                          <span className="ml-1.5 font-mono text-[11px] text-amber-700 dark:text-[#FACC15]">
                            @{r.refereeUsername}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {formatDateTimeShort(r.createdAt)}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                      +₹{r.referrerRewardInr}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
