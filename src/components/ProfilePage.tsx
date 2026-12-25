import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  KeyRound,
  Loader2,
  LogOut,
  Pencil,
  Repeat,
  Save,
  User as UserIcon,
} from 'lucide-react';
import {
  formatShortDate,
  formatSubscriptionStatusLabel,
  getPrimaryActiveSubscription,
  isSubscriptionEntitled,
} from '../data/subscriptionPlans';
import {
  cancelOwnSubscriptionAtCycleEnd,
  pauseOwnSubscription,
  resumeOwnSubscription,
} from '../lib/billingService';
import {
  formatDaysRemainingLabel,
  redeemAccessPassCode,
  sortByExpiryAsc,
  type StudentAccessRow,
} from '../lib/sheetAccessService';
import { getPatronAvatarRingClass, PatronTierBadge } from './PatronBadge';
import { auth, sendPasswordResetEmail, updateProfile } from '../lib/firebase';
import { formatPoints, inrToPoints } from '../lib/referralPoints';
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
  formatStudyDuration,
  loadLocalStudySeconds,
  updateStudentProfile,
} from '../lib/platformService';
import {
  formatDateShort,
  getDaysRemaining,
  getGovernanceTierMeta,
  hasActivePass,
  type AdminAccessContext,
  type AppRoute,
  type Exam,
  type MockTest,
  type PatronPerksRecord,
  type ScoreVaultPaymentRecord,
  type SiteSettings,
  type TestAttempt,
  type UpscTreeNode,
  type UserProfile,
  type UserSubscriptionRecord,
} from '../types/platform';
import { ProfileProgressShowcase } from './ProfileProgressShowcase';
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
  exams?: Exam[];
  tests?: MockTest[];
  upscNodes?: UpscTreeNode[];
  userSubscriptions?: UserSubscriptionRecord[];
  userPayments?: ScoreVaultPaymentRecord[];
  sheetEntitlements?: StudentAccessRow[];
  onRefreshEntitlements?: () => void;
  walletBalanceInr: number;
  initialSection?: ProfileSection;
  patronPerks?: PatronPerksRecord | null;
  isAdmin: boolean;
  adminAccess: AdminAccessContext;
  onNavigate: (route: AppRoute) => void;
  onExploreExams?: () => void;
  onOpenPermissions: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export type ProfileSection = 'overview' | 'edit' | 'pass';

export const ProfilePage: React.FC<ProfilePageProps> = ({
  user,
  profile,
  siteSettings,
  userAttempts,
  exams = [],
  tests = [],
  upscNodes = [],
  userSubscriptions = [],
  userPayments = [],
  sheetEntitlements = [],
  onRefreshEntitlements,
  walletBalanceInr,
  initialSection = 'overview',
  patronPerks,
  isAdmin,
  adminAccess,
  onNavigate,
  onExploreExams,
  onSignIn,
  onSignOut,
  onNotify,
}) => {
  const [activeSection, setActiveSection] = useState<ProfileSection>(initialSection);
  const [fullName, setFullName] = useState('');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [stateName, setStateName] = useState('Karnataka');
  const [city, setCity] = useState('');
  const [saving, setSaving] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [confirmCancelSubId, setConfirmCancelSubId] = useState<string | null>(null);
  const [cancellingSub, setCancellingSub] = useState(false);
  const [pausingSub, setPausingSub] = useState(false);
  const [redeemCodeInput, setRedeemCodeInput] = useState('');
  const [redeemingCode, setRedeemingCode] = useState(false);

  const sortedSheetEntitlements = useMemo(
    () => sortByExpiryAsc(sheetEntitlements),
    [sheetEntitlements]
  );

  const primarySubscription = useMemo(
    () => getPrimaryActiveSubscription(userSubscriptions),
    [userSubscriptions]
  );
  const subEntitled = isSubscriptionEntitled(primarySubscription);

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
    setActiveSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (!profile && !user) return;
    setFullName(sanitizeNameInput(profile?.displayName || user?.displayName || ''));
    setPhoneDigits(
      sanitizePhoneInput((profile?.phone || user?.phoneNumber || '').replace(/^\+\d{1,3}/, ''), 10)
    );
    setStateName(profile?.state || 'Karnataka');
    setCity(sanitizeCityInput(profile?.city || ''));
  }, [profile, user]);

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = redeemCodeInput.trim().toUpperCase();
    if (!clean) {
      onNotify('Enter a pass code first.', 'error');
      return;
    }
    setRedeemingCode(true);
    try {
      const res = await redeemAccessPassCode(clean);
      setRedeemCodeInput('');
      onNotify(res.message, 'success');
      onRefreshEntitlements?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not use this pass code.', 'error');
    } finally {
      setRedeemingCode(false);
    }
  };

  const handleCancelAutoPay = async (subId: string) => {
    setCancellingSub(true);
    try {
      const res = await cancelOwnSubscriptionAtCycleEnd(subId);
      setConfirmCancelSubId(null);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to stop AutoPay right now.', 'error');
    } finally {
      setCancellingSub(false);
    }
  };

  const handlePauseAutoPay = async (subId: string) => {
    setPausingSub(true);
    try {
      const res = await pauseOwnSubscription(subId);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to pause AutoPay right now.', 'error');
    } finally {
      setPausingSub(false);
    }
  };

  const handleResumeAutoPay = async (subId: string) => {
    setPausingSub(true);
    try {
      const res = await resumeOwnSubscription(subId);
      onNotify(res.message);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to resume AutoPay right now.', 'error');
    } finally {
      setPausingSub(false);
    }
  };

  const activePass = hasActivePass(profile);
  const daysLeft = getDaysRemaining(profile);
  const expiryShort = formatDateShort(profile?.validUntil);
  const isPasswordAccount = Boolean(
    user?.providerData?.some((p) => p.providerId === 'password') || profile?.authMethod === 'email'
  );

  const uniqueTestsTaken = useMemo(
    () => new Set(userAttempts.map((a) => a.testId).filter(Boolean)).size,
    [userAttempts]
  );

  const totalStudySeconds = Math.max(
    profile?.totalStudySeconds || 0,
    loadLocalStudySeconds(user?.uid)
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const cleanName = sanitizeNameInput(fullName).trim();
    if (!isValidPersonName(cleanName)) {
      onNotify('Please enter your name using letters only.', 'error');
      return;
    }

    const cleanCity = sanitizeCityInput(city).trim();
    if (cleanCity.length > 0 && !isValidCityName(cleanCity)) {
      onNotify('City name should use letters only.', 'error');
      return;
    }

    const cleanPhone = sanitizePhoneInput(phoneDigits, 10);
    if (cleanPhone.length > 0 && !isValidPhoneDigits(cleanPhone, false)) {
      onNotify('Enter a 10-digit mobile number, or leave it blank.', 'error');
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
      onNotify('Saved.', 'success');
      setActiveSection('overview');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not save your details right now.',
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
      <div className="max-w-md mx-auto px-4 sm:px-6 py-14">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#0F172A] text-[#FACC15] flex items-center justify-center">
            <UserIcon className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Your Profile</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Sign in to see your progress, saved details, and plan.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl transition-colors cursor-pointer"
          >
            Sign In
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

  const planShortLabel =
    primarySubscription && subEntitled
      ? primarySubscription.planName
      : activePass
      ? profile?.activePassName || 'Active Pass'
      : 'Free Plan';

  const tabs = myOfficialIdentity
    ? [
        { id: 'overview' as const, label: 'Overview' },
        { id: 'edit' as const, label: 'Edit' },
      ]
    : [
        { id: 'overview' as const, label: 'Overview' },
        { id: 'edit' as const, label: 'Edit' },
        { id: 'pass' as const, label: 'Plan' },
      ];

  const pointsValue = inrToPoints(walletBalanceInr, siteSettings);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      {/* Header Card */}
      <section
        className={`rounded-2xl p-5 ${
          myOfficialTheme
            ? `${myOfficialTheme.cardHeaderClass} ${myOfficialTheme.cardBorderClass} shadow-sm`
            : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-lg sm:text-xl font-bold overflow-hidden shrink-0 ${
                myOfficialTheme
                  ? myOfficialTheme.avatarBoxClass
                  : `bg-[#0F172A] text-[#FACC15] ${getPatronAvatarRingClass(patronPerks?.tierId)}`
              }`}
            >
              {myOfficialIdentity ? (
                <OfficialTierIcon identity={myOfficialIdentity} className="w-6 h-6" />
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

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  className={`text-base sm:text-lg font-bold truncate ${
                    myOfficialTheme ? 'text-white' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {displayName}
                </h1>
                {patronPerks && patronPerks.tierId !== 'none' && (
                  <PatronTierBadge tierId={patronPerks.tierId} />
                )}
              </div>

              {myOfficialIdentity && effectiveHandle ? (
                <OfficialHandlePill
                  handle={effectiveHandle}
                  identity={myOfficialIdentity}
                  size="sm"
                />
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {email}
                  {tierMeta ? ` · ${tierMeta.shortBadge}` : ''}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0 ${
              myOfficialTheme
                ? 'text-white border border-white/25 hover:bg-white/10'
                : 'text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </section>

      {/* Simple Tabs */}
      <div
        role="tablist"
        aria-label="Profile sections"
        className="grid grid-cols-3 sm:inline-flex gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl w-full sm:w-auto"
        style={myOfficialIdentity ? { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } : undefined}
      >
        {tabs.map((tab) => {
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSection(tab.id)}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A]'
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
        <div className="space-y-4">
          {myOfficialIdentity && myOfficialTheme && (
            <section
              className={`rounded-2xl border bg-white dark:bg-slate-900 p-4 space-y-1 ${myOfficialTheme.cardBorderClass}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`text-xs font-bold uppercase tracking-wide ${myOfficialTheme.accentTextClass}`}>
                  {myOfficialTheme.badgeLabel}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {myOfficialTheme.roleSubtitle}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {myOfficialTheme.authorityLine}
              </p>
            </section>
          )}

          {/* Quick Summary Strip */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Tests Done
              </p>
              <p className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {uniqueTestsTaken}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Study Time
              </p>
              <p className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {formatStudyDuration(totalStudySeconds)}
              </p>
            </div>

            {!myOfficialIdentity ? (
              <button
                type="button"
                onClick={() => setActiveSection('pass')}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 text-left hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
              >
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Your Plan
                </p>
                <p
                  className={`text-sm sm:text-base font-bold truncate mt-1 ${
                    activePass || subEntitled
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {activePass || subEntitled ? 'Active' : 'Free'}
                </p>
              </button>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Points
                </p>
                <p className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {formatPoints(pointsValue)}
                </p>
              </div>
            )}
          </div>

          {/* Account Details Card */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Your Details</h2>
              <button
                type="button"
                onClick={() => setActiveSection('edit')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            </div>

            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Name</dt>
                <dd className="font-medium text-slate-900 dark:text-white text-right">
                  {displayName}
                </dd>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Email</dt>
                <dd className="text-slate-900 dark:text-white text-right truncate text-xs sm:text-sm">
                  {email}
                </dd>
              </div>
              {profile?.phone && (
                <div className="px-5 py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Mobile</dt>
                  <dd className="text-slate-900 dark:text-white tabular-nums">{profile.phone}</dd>
                </div>
              )}
              {locationText && (
                <div className="px-5 py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Location</dt>
                  <dd className="text-slate-900 dark:text-white text-right">{locationText}</dd>
                </div>
              )}
              {!myOfficialIdentity && (
                <div className="px-5 py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Plan</dt>
                  <dd>
                    <button
                      type="button"
                      onClick={() => setActiveSection('pass')}
                      className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-[#FACC15] hover:underline cursor-pointer"
                    >
                      <span>
                        {planShortLabel}
                        {activePass && !primarySubscription ? ` (${daysLeft}d left)` : ''}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* Progress, Streak & Simple Study Goals */}
          <ProfileProgressShowcase
            uid={user.uid}
            userAttempts={userAttempts}
            exams={exams}
            tests={tests}
            upscNodes={upscNodes}
            profileTotalStudySeconds={profile?.totalStudySeconds || 0}
            onExploreExams={onExploreExams || (() => onNavigate({ view: 'home' }))}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* EDIT DETAILS */}
      {activeSection === 'edit' && (
        <form
          onSubmit={(e) => void handleSaveProfile(e)}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5"
        >
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Edit Details</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Update your name, phone number, or location.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Full Name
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
                Mobile Number <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <div className="flex gap-2">
                <span className="inline-flex items-center px-3 py-2.5 text-xs font-semibold border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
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
                  placeholder="10-digit number"
                  className="flex-1 px-3.5 py-2.5 text-sm tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#EAB308]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                State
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
                City <span className="font-normal text-slate-400">(optional)</span>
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
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer disabled:opacity-60"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {sendingReset ? 'Sending...' : 'Reset Password'}
              </button>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Google Account
              </span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveSection('overview')}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl transition-colors cursor-pointer disabled:opacity-60"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* PLAN & PAYMENTS */}
      {activeSection === 'pass' && (
        <div className="space-y-4">
          {/* Current Plan Card */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  {primarySubscription?.billingType === 'autopay' ? (
                    <Repeat className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <CreditCard className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                  )}
                  <span>Current Plan</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {planShortLabel}
                </h2>
              </div>

              {!primarySubscription && !activePass && (
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'passes' })}
                  className="h-9 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>View Plans</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {primarySubscription?.status === 'pending' && primarySubscription.graceUntil && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <p>
                  Renewal is pending. Your access stays open until{' '}
                  <strong className="tabular-nums">
                    {formatShortDate(primarySubscription.graceUntil)}
                  </strong>
                  .
                </p>
              </div>
            )}

            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <div className="pb-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Status</dt>
                <dd
                  className={`font-semibold ${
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
                        primarySubscription.cancelAtCycleEnd ? ' (ends soon)' : ''
                      }`
                    : activePass
                    ? 'Active'
                    : 'Free'}
                </dd>
              </div>

              {primarySubscription && primarySubscription.currentPeriodEnd > 0 && (
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">
                    {primarySubscription.billingType === 'autopay' &&
                    primarySubscription.status === 'active' &&
                    !primarySubscription.cancelAtCycleEnd
                      ? 'Next Payment'
                      : 'Valid Until'}
                  </dt>
                  <dd className="font-medium text-slate-900 dark:text-white tabular-nums">
                    {formatShortDate(primarySubscription.currentPeriodEnd)}
                  </dd>
                </div>
              )}

              {!primarySubscription && activePass && (
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Valid Until</dt>
                  <dd className="font-medium text-slate-900 dark:text-white tabular-nums">
                    {expiryShort} ({daysLeft}d left)
                  </dd>
                </div>
              )}

              {primarySubscription && primarySubscription.amountINR > 0 && (
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Amount</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white tabular-nums">
                    ₹{primarySubscription.amountINR}
                    {primarySubscription.interval === 'quarterly' ? ' / 3 months' : ' / month'}
                  </dd>
                </div>
              )}

              <div className="pt-3 flex items-center justify-between gap-4">
                <dt className="text-slate-500 dark:text-slate-400">Points</dt>
                <dd className="font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatPoints(pointsValue)}
                  {walletBalanceInr > 0 ? ` (₹${walletBalanceInr} off)` : ''}
                </dd>
              </div>
            </dl>

            {/* AutoPay Pause / Resume / Cancel */}
            {primarySubscription &&
              primarySubscription.billingType === 'autopay' &&
              (primarySubscription.status === 'active' ||
                primarySubscription.status === 'authenticated' ||
                primarySubscription.status === 'pending' ||
                primarySubscription.status === 'paused') &&
              !primarySubscription.cancelAtCycleEnd && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {primarySubscription.status === 'paused'
                      ? 'AutoPay is paused. Resume anytime.'
                      : `You can pause or cancel AutoPay anytime. Access stays open until ${formatShortDate(
                          primarySubscription.currentPeriodEnd
                        )}.`}
                  </p>

                  {confirmCancelSubId === primarySubscription.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={cancellingSub}
                        onClick={() => void handleCancelAutoPay(primarySubscription.id)}
                        className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        {cancellingSub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Yes, Cancel</span>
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
                    <div className="flex flex-wrap items-center gap-2">
                      {primarySubscription.status === 'paused' ? (
                        <button
                          type="button"
                          disabled={pausingSub}
                          onClick={() => void handleResumeAutoPay(primarySubscription.id)}
                          className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {pausingSub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Resume AutoPay</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={pausingSub}
                          onClick={() => void handlePauseAutoPay(primarySubscription.id)}
                          className="h-9 px-4 rounded-xl border border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-500/10 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          {pausingSub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Pause AutoPay</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmCancelSubId(primarySubscription.id)}
                        className="h-9 px-4 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-semibold cursor-pointer"
                      >
                        Cancel AutoPay
                      </button>
                    </div>
                  )}
                </div>
              )}

            {primarySubscription?.billingType === 'autopay' && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                If you paused AutoPay inside PhonePe, GPay, or Paytm, resume it inside that app.
              </p>
            )}
          </section>

          {/* My Courses + Pass Code */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">My Courses</h3>
              {sortedSheetEntitlements.length > 0 && (
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {sortedSheetEntitlements.length}
                </span>
              )}
            </div>

            {sortedSheetEntitlements.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No unlocked courses yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedSheetEntitlements.map((row) => {
                  const urgent = row.status === 'expires_today' || row.status === 'expiring_soon';
                  const inactive = row.status === 'expired' || row.status === 'revoked';
                  return (
                    <div
                      key={row.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {row.scope}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.source === 'access_pass_code' ? 'Pass Code' : 'Added by Admin'}
                          {row.expiresAt ? ` · Ends ${row.expiresAt}` : ''}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
                          inactive
                            ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                            : urgent
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {formatDaysRemainingLabel(row)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={(e) => void handleRedeemCode(e)}
              className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2"
            >
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Have a pass code?
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={redeemCodeInput}
                  onChange={(e) => setRedeemCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g. SVBANK2026)"
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white uppercase"
                />
                <button
                  type="submit"
                  disabled={redeemingCode || !redeemCodeInput.trim()}
                  className="h-10 px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {redeemingCode && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Redeem
                </button>
              </div>
            </form>
          </section>

          {/* Past Payments */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Past Payments</h3>
              {userPayments.length > 0 && (
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                  {userPayments.length}
                </span>
              )}
            </div>

            {userPayments.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No payments yet.
              </p>
            ) : (
              <>
                {/* Mobile cards */}
                <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {userPayments.map((pay) => {
                    const createdMs =
                      typeof pay.createdAt === 'number'
                        ? pay.createdAt
                        : pay.createdAt?.toMillis?.() || 0;
                    const isRefunded =
                      pay.status === 'refunded' || pay.status === 'partially_refunded';
                    return (
                      <div key={pay.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {pay.title || pay.planTitle || 'Score Vault Plan'}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {createdMs ? formatShortDate(createdMs) : 'Just now'}
                            {pay.billingType === 'autopay' ? ' · AutoPay' : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0 space-y-0.5">
                          <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                            ₹{pay.amountINR.toLocaleString('en-IN')}
                          </p>
                          <p
                            className={`text-[11px] font-semibold ${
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
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="px-5 py-3">Date</th>
                        <th className="px-5 py-3">Plan</th>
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
                        const refId = pay.razorpayPaymentId || pay.paymentId;
                        return (
                          <tr key={pay.id}>
                            <td className="px-5 py-3.5 text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                              {createdMs ? formatShortDate(createdMs) : 'Just now'}
                            </td>
                            <td className="px-5 py-3.5">
                              <p className="font-semibold text-slate-900 dark:text-white">
                                {pay.title || pay.planTitle || 'Score Vault Plan'}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {pay.billingType === 'autopay' ? 'AutoPay' : 'One-Time'}
                                {refId ? ` · Ref: ${refId}` : ''}
                              </p>
                            </td>
                            <td className="px-5 py-3.5 text-right font-semibold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                              ₹{pay.amountINR.toLocaleString('en-IN')}
                            </td>
                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                              <span
                                className={`font-semibold ${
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
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
