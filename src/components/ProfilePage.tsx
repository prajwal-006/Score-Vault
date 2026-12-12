import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  Save,
  User as UserIcon,
} from 'lucide-react';
import { auth, sendPasswordResetEmail, updateProfile } from '../lib/firebase';
import { computeGamificationProfile, computePointsCashSummary } from '../lib/gamification';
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
import { convertPointsToWalletCash, updateStudentProfile } from '../lib/platformService';
import {
  formatDateShort,
  getDaysRemaining,
  getGovernanceTierMeta,
  hasActivePass,
  type AdminAccessContext,
  type AppRoute,
  type SiteSettings,
  type TestAttempt,
  type UserProfile,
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
  walletBalanceInr: number;
  isAdmin: boolean;
  adminAccess: AdminAccessContext;
  onNavigate: (route: AppRoute) => void;
  onOpenPermissions: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type ProfileSection = 'overview' | 'edit' | 'pass';

export const ProfilePage: React.FC<ProfilePageProps> = ({
  user,
  profile,
  siteSettings,
  userAttempts,
  walletBalanceInr,
  isAdmin,
  adminAccess,
  onNavigate,
  onSignIn,
  onSignOut,
  onNotify,
}) => {
  const [activeSection, setActiveSection] = useState<ProfileSection>('overview');
  const [fullName, setFullName] = useState('');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [stateName, setStateName] = useState('Karnataka');
  const [city, setCity] = useState('');
  const [saving, setSaving] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [convertingPoints, setConvertingPoints] = useState(false);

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

  const pointsCash = useMemo(
    () =>
      computePointsCashSummary(
        gameProfile.totalXp,
        profile?.pointsRedeemed ?? 0,
        profile?.pointsCashEarnedInr ?? 0,
        siteSettings
      ),
    [gameProfile.totalXp, profile?.pointsRedeemed, profile?.pointsCashEarnedInr, siteSettings]
  );

  const activePass = hasActivePass(profile);
  const daysLeft = getDaysRemaining(profile);
  const expiryShort = formatDateShort(profile?.validUntil);
  const isPasswordAccount = Boolean(
    user?.providerData?.some((p) => p.providerId === 'password') || profile?.authMethod === 'email'
  );

  const handleConvertPointsToCash = async () => {
    if (!user || !pointsCash.canConvertNow) return;
    setConvertingPoints(true);
    try {
      const res = await convertPointsToWalletCash({
        uid: user.uid,
        totalEarnedPoints: gameProfile.totalXp,
        pointsToConvert: pointsCash.convertiblePoints,
      });
      onNotify(
        `Converted ${res.convertedPoints} points into ₹${res.creditedRupees} wallet cash.`,
        'success'
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to convert points right now.',
        'error'
      );
    } finally {
      setConvertingPoints(false);
    }
  };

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
                  : 'bg-[#0F172A] text-[#FACC15]'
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

          <button
            type="button"
            onClick={onSignOut}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer shrink-0 self-start sm:self-center whitespace-nowrap ${
              myOfficialTheme
                ? 'text-white border border-white/25 hover:bg-white/10'
                : 'text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </section>

      {/* Focused Sub-Page Switcher */}
      <div
        role="tablist"
        aria-label="Profile sections"
        className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl w-full sm:w-fit"
      >
        {(
          myOfficialIdentity
            ? ([
                { id: 'overview', label: 'Official Overview' },
                { id: 'edit', label: 'Account Settings' },
              ] as const)
            : ([
                { id: 'overview', label: 'Overview' },
                { id: 'edit', label: 'Edit Details' },
                { id: 'pass', label: 'Pass & Wallet' },
              ] as const)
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
            <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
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

          <div className="flex flex-wrap items-center justify-between gap-3">
            {myOfficialIdentity ? (
              <button
                type="button"
                onClick={() => onNavigate({ view: 'admin' })}
                className="text-xs font-semibold text-[#CA8A04] dark:text-[#FACC15] hover:underline cursor-pointer"
              >
                Open Admin Control Panel →
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'progress' })}
                  className="text-xs font-semibold text-[#CA8A04] dark:text-[#FACC15] hover:underline cursor-pointer"
                >
                  Open Progress Graphs →
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'history' })}
                  className="text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  View Attempt History →
                </button>
              </div>
            )}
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

      {/* PASS & WALLET */}
      {activeSection === 'pass' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              <div className="pb-3.5 flex items-center justify-between gap-4">
                <span className="text-slate-500 dark:text-slate-400">Current Pass</span>
                <span
                  className={`font-bold ${
                    activePass
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {activePass ? profile?.activePassName || 'Active Pass' : 'Free Plan'}
                </span>
              </div>
              {activePass && (
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-500 dark:text-slate-400">Valid Until</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    {expiryShort} ({daysLeft}d left)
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
          </div>

          {pointsCash.enabled && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Study Points to Wallet Cash
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {pointsCash.pointsPerCashUnit} points = ₹{pointsCash.rupeesPerCashUnit} wallet
                    cash
                  </p>
                </div>
                <span className="font-mono text-sm font-bold text-[#CA8A04] dark:text-[#FACC15] tabular-nums">
                  {pointsCash.availablePoints} pts
                </span>
              </div>

              <button
                type="button"
                disabled={!pointsCash.canConvertNow || convertingPoints}
                onClick={() => void handleConvertPointsToCash()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400 rounded-xl transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {convertingPoints ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowRightLeft className="w-4 h-4" />
                )}
                {convertingPoints
                  ? 'Converting...'
                  : pointsCash.canConvertNow
                  ? `Convert ${pointsCash.convertiblePoints} Points to ₹${pointsCash.convertibleRupees}`
                  : `Earn ${Math.max(0, pointsCash.minPointsToConvert - pointsCash.availablePoints)} more points to convert`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
