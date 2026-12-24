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
  const [redeemCodeInput, setRedeemCodeInput] = useState('');
  const [redeemingCode, setRedeemingCode] = useState(false);

  const sortedSheetEntitlements = useMemo(
    () => sortByExpiryAsc(sheetEntitlements),
    [sheetEntitlements]
  );

  const handleRedeemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = redeemCodeInput.trim().toUpperCase();
    if (!clean) {
      onNotify('Enter an access pass code first.', 'error');
      return;
    }
    setRedeemingCode(true);
    try {
      const res = await redeemAccessPassCode(clean);
      setRedeemCodeInput('');
      onNotify(res.message, 'success');
      onRefreshEntitlements?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not redeem access pass code.', 'error');
    } finally {
      setRedeemingCode(false);
    }
  };

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  const primarySubscription = useMemo(
    () => getPrimaryActiveSubscription(userSubscriptions),
    [userSubscriptions]
  );
  const subEntitled = isSubscriptionEntitled(primarySubscription);

  const [pausingSub, setPausingSub] = useState(false);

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
        <div className="sv-card-indigo p-8 text-center space-y-5">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#0F172A] text-[#FACC15] flex items-center justify-center">
            <UserIcon className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Your Profile</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Sign in to view your course progress, study streak, and pass status.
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
            ? [
                { id: 'overview' as const, label: 'Official Overview' },
                { id: 'edit' as const, label: 'Account Settings' },
              ]
            : [
                { id: 'overview' as const, label: 'Overview' },
                { id: 'edit' as const, label: 'Edit Details' },
                { id: 'pass' as const, label: 'My Subscription' },
              ]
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
          {myOfficialIdentity && myOfficialTheme && (
            <div
              className={`sv-card p-5 space-y-2 ${myOfficialTheme.cardBorderClass}`}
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
          )}

          {/* Visible to ALL users (Free and Purchased): course slash counts, streak seal, accountability pledges */}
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

          <div className="sv-card divide-y divide-[var(--sv-border)]/70">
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
          className="sv-card p-6 space-y-5"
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
          <div className="sv-card p-6 space-y-5">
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
                <span className="text-slate-500 dark:text-slate-400">Referral Points</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatPoints(inrToPoints(walletBalanceInr, siteSettings))}
                  {walletBalanceInr > 0 ? ` (= ₹${walletBalanceInr} off)` : ''}
                </span>
              </div>
            </div>

            {/* Self-Serve Pause / Resume / Cancel AutoPay */}
            {primarySubscription &&
              primarySubscription.billingType === 'autopay' &&
              (primarySubscription.status === 'active' ||
                primarySubscription.status === 'authenticated' ||
                primarySubscription.status === 'pending' ||
                primarySubscription.status === 'paused') &&
              !primarySubscription.cancelAtCycleEnd && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {primarySubscription.status === 'paused' ? (
                      'Your AutoPay mandate is paused. Resume anytime to keep your plan renewing.'
                    ) : (
                      <>
                        Pause renewals anytime or cancel to keep full access until{' '}
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          {formatShortDate(primarySubscription.currentPeriodEnd)}
                        </span>
                        .
                      </>
                    )}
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
                    <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
                      {primarySubscription.status === 'paused' ? (
                        <button
                          type="button"
                          disabled={pausingSub}
                          onClick={() => void handleResumeAutoPay(primarySubscription.id)}
                          className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {pausingSub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Resume AutoPay</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={pausingSub}
                          onClick={() => void handlePauseAutoPay(primarySubscription.id)}
                          className="h-9 px-4 rounded-xl border border-amber-300 dark:border-amber-500/40 text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-500/10 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {pausingSub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Pause AutoPay</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmCancelSubId(primarySubscription.id)}
                        className="h-9 px-4 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-bold transition-colors cursor-pointer"
                      >
                        Cancel AutoPay
                      </button>
                    </div>
                  )}
                </div>
              )}
            {primarySubscription?.billingType === 'autopay' && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Note: If you pause UPI AutoPay inside your UPI app (PhonePe, GPay, Paytm, etc.),
                only you can resume it there. Buttons here control mandates managed through
                Razorpay API.
              </p>
            )}
          </div>

          {/* Active Courses — Auto-Sorted Soonest Expiring First */}
          <div className="sv-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  Active Courses (Soonest Expiring First)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Synced automatically from Score Vault access records and redeemed pass codes.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                {sortedSheetEntitlements.length} {sortedSheetEntitlements.length === 1 ? 'course' : 'courses'}
              </span>
            </div>

            {sortedSheetEntitlements.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                No Google Sheet course grants or redeemed pass codes on your email yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedSheetEntitlements.map((row) => {
                  const urgent = row.status === 'expires_today' || row.status === 'expiring_soon';
                  const inactive = row.status === 'expired' || row.status === 'revoked';
                  return (
                    <div key={row.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-white truncate">{row.scope}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.source === 'access_pass_code' ? 'Redeemed Pass Code' : 'Google Sheet Grant'}
                          {row.purchasedOn ? ` · Purchased ${row.purchasedOn}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-slate-900 dark:text-white">
                          Expires {row.expiresAt || '—'}
                        </p>
                        <span
                          className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold ${
                            inactive
                              ? 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              : urgent
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }`}
                        >
                          {formatDaysRemainingLabel(row)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Self-Service QR / Batch Pass Code Redemption */}
            <form
              onSubmit={(e) => void handleRedeemCode(e)}
              className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                value={redeemCodeInput}
                onChange={(e) => setRedeemCodeInput(e.target.value.toUpperCase())}
                placeholder="Enter Access Pass Code (e.g. SVBANK2026)"
                className="flex-1 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs font-bold text-slate-900 dark:text-white uppercase"
              />
              <button
                type="submit"
                disabled={redeemingCode || !redeemCodeInput.trim()}
                className="h-10 px-5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {redeemingCode && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Redeem Pass Code
              </button>
            </form>
          </div>

          {/* Payment History Table */}
          <div className="sv-card overflow-hidden">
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
                              {pay.title || pay.planTitle || 'Score Vault Plan'}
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
    </div>
  );
};
