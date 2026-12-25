import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ChevronDown,
  Download,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Ticket,
  Wallet,
  X,
} from 'lucide-react';
import { getPatronAvatarRingClass, PatronTierBadge } from './PatronBadge';
import { TAB_SPRING, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import { NotificationBellMenu } from './NotificationBellMenu';
import { getEffectiveUsername } from '../lib/officialIdentity';
import type { CachedAuthHint } from '../lib/localCloudCache';
import { formatPoints, inrToPoints } from '../lib/referralPoints';
import {
  getOfficialTierTheme,
  OfficialHandlePill,
  OfficialTierIcon,
  resolveOfficialIdentityFromAdminAccess,
} from './OfficialHandleBadge';
import {
  formatDateShort,
  getDaysRemaining,
  getGovernanceTierMeta,
  hasActivePass,
  type AdminAccessContext,
  type AppRoute,
  type PassPurchase,
  type PatronPerksRecord,
  type PushNotificationRecord,
  type SiteSettings,
  type UserProfile,
} from '../types/platform';

interface NavbarProps {
  siteSettings: SiteSettings;
  route: AppRoute;
  canGoBack?: boolean;
  onBack?: () => void;
  onNavigate: (route: AppRoute) => void;
  onNavigatePath?: (path: string) => void;
  user: User | null;
  profile: UserProfile | null;
  userPasses?: PassPurchase[];
  notifications?: PushNotificationRecord[];
  isAdmin: boolean;
  adminAccess?: AdminAccessContext;
  authLoading: boolean;
  cachedAuthHint?: CachedAuthHint | null;
  walletBalanceInr: number;
  mobileMenuOpen?: boolean;
  showMenuButton?: boolean;
  onOpenMobileMenu: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  effectiveTheme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  patronPerks?: PatronPerksRecord | null;
  onOpenFuelVault?: () => void;
}

export function Navbar({
  siteSettings,
  route,
  canGoBack = false,
  onBack,
  onNavigate,
  onNavigatePath,
  user,
  profile,
  userPasses = [],
  notifications,
  isAdmin,
  adminAccess,
  authLoading,
  cachedAuthHint = null,
  walletBalanceInr,
  mobileMenuOpen = false,
  showMenuButton = true,
  onOpenMobileMenu,
  onSignIn,
  onSignOut,
  canInstallApp,
  onInstallApp,
  effectiveTheme = 'light',
  onToggleTheme,
  patronPerks,
  onOpenFuelVault,
}: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const activePass = hasActivePass(profile);
  const daysLeft = getDaysRemaining(profile);
  const expiryShort = formatDateShort(profile?.validUntil);
  const firstName = (
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    (user?.phoneNumber ? 'Student' : 'Account')
  )
    .split(' ')[0]
    .slice(0, 16);
  const effectiveHandle = getEffectiveUsername({
    email: profile?.email || user?.email,
    usernameLower: profile?.usernameLower,
    username: profile?.username,
  });
  const officialIdentity = isAdmin ? resolveOfficialIdentityFromAdminAccess(adminAccess) : null;
  const officialTheme = officialIdentity ? getOfficialTierTheme(officialIdentity) : null;

  // Strictly show Exams/Admin switcher ONLY to verified Owner, Co-Owners, or active 3-level Sub-Admins
  const hasStaffTier = Boolean(
    user &&
      isAdmin &&
      adminAccess &&
      (adminAccess.isRootOwner ||
        adminAccess.level === 0 ||
        ((adminAccess.level === 1 || adminAccess.level === 2 || adminAccess.level === 3) &&
          Array.isArray(adminAccess.permissions) &&
          adminAccess.permissions.length > 0))
  );

  const navItems: { id: AppRoute['view']; label: string; target: AppRoute; count?: number }[] =
    hasStaffTier
      ? [
          { id: 'home', label: 'Exams', target: { view: 'home' } },
          { id: 'admin', label: 'Admin', target: { view: 'admin' } },
        ]
      : [];


  const showAnnouncement =
    Boolean(user) &&
    siteSettings.showAnnouncement &&
    siteSettings.announcementText.trim().length > 0 &&
    !bannerDismissed &&
    route.view !== 'runner' &&
    route.view !== 'admin';

  return (
    <div className="shrink-0 relative z-30">
      {/* Slim Database-Driven Top Announcement Bar (signed-in users only) */}
      {showAnnouncement && (
        <div className="bg-[#0F172A] text-slate-100 text-xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-4">
            <p className="inline-flex items-center gap-2 truncate">
              <Megaphone className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
              <span className="truncate">{siteSettings.announcementText}</span>
            </p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Dismiss announcement"
              className="text-slate-400 hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Constant 3-Zone Top Bar — Identical Alignment & Shapes Across Phone, Tablet, Laptop & Desktop */}
      <header className="sv-glass-header border-b transition-colors">
        <div className="max-w-[1600px] mx-auto px-2.5 sm:px-5 h-14 sm:h-16 flex items-center justify-between md:grid md:grid-cols-[1fr_auto_1fr] gap-2 sm:gap-4">
          {/* Zone 1: Left Menu Toggle + Back Button (on sub-pages) + Brand Wordmark */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 justify-self-start">
            {showMenuButton && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileMenuOpen}
                title={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                className="xl:hidden h-9 w-9 sm:h-10 sm:w-10 inline-flex items-center justify-center rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-ink)] hover:border-[#0F766E] dark:hover:border-[#38BDF8] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer shadow-xs"
              >
                <Menu className="w-5 h-5 shrink-0" />
              </button>
            )}

            {canGoBack && onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Go back"
                title="Go back to previous page"
                className="h-9 sm:h-10 px-2 sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-ink)] hover:border-[#0F766E] dark:hover:border-[#38BDF8] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate({ view: 'home' })}
              className="h-9 sm:h-10 inline-flex items-center gap-2 font-display text-sm sm:text-lg font-bold tracking-tight text-slate-950 dark:text-[#FACC15] hover:text-amber-700 dark:hover:text-[#FEF08A] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-w-0"
            >
              <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl bg-[#FACC15] text-[#0F172A] font-display font-extrabold text-xs sm:text-sm inline-flex items-center justify-center shadow-xs shrink-0">
                SV
              </span>
              <span className="truncate max-w-[84px] sm:max-w-none">{siteSettings.siteTitle || 'Score Vault'}</span>
            </button>
          </div>

          {/* Zone 2: Dead-Center Navigation Switcher (Authorized Owner / Co-Owners / Sub-Admins on tablet & desktop only) */}
          {hasStaffTier ? (
            <nav
              aria-label="Workspace mode switcher"
              className="hidden md:flex items-center justify-center justify-self-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-sm font-medium"
            >
              {navItems.map((item) => {
                const isActive =
                  route.view === item.id ||
                  (item.id === 'home' &&
                    (route.view === 'exam' || route.view === 'analysis' || route.view === 'blitz'));
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileHover={TACTILE_HOVER}
                    whileTap={TACTILE_TAP}
                    onClick={() => onNavigate(item.target)}
                    className={`relative h-9 px-4 rounded-xl inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'text-[#0F172A] dark:text-[#0F172A] font-extrabold'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white font-semibold'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="navbar-active-tab"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-xl bg-[#FACC15] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </motion.button>
                );
              })}
            </nav>
          ) : (
            <div className="hidden md:block" aria-hidden="true" />
          )}

          {/* Zone 3: Symmetrical Utility Buttons + Always-Visible Login / Account Menu */}
          <div className="flex items-center justify-end justify-self-end gap-1.5 sm:gap-2 shrink-0" ref={menuRef}>
            {void onOpenFuelVault}
            {Boolean(user) && siteSettings.notificationsEnabled !== false && (
              <NotificationBellMenu
                userId={user?.uid}
                userEmail={user?.email}
                profile={profile}
                userPasses={userPasses}
                notifications={notifications}
                isAdmin={isAdmin}
                onNavigateRoute={onNavigate}
                onNavigatePath={(path) => {
                  if (onNavigatePath) {
                    onNavigatePath(path);
                  } else {
                    onNavigate({ view: 'home' });
                  }
                }}
              />
            )}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={effectiveTheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                title={effectiveTheme === 'dark' ? 'Light Mode' : 'Dark Mode'}
                className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[#0F766E] dark:text-[#FACC15] hover:border-[#EA580C] dark:hover:border-[#38BDF8] shadow-xs transition-colors shrink-0 cursor-pointer"
              >
                {effectiveTheme === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>
            )}
            {canInstallApp && onInstallApp && (
              <button
                type="button"
                onClick={onInstallApp}
                title="Install App"
                aria-label="Install App"
                className="hidden md:inline-flex h-9 sm:h-10 items-center justify-center gap-1.5 px-2.5 sm:px-3 text-xs font-bold text-[#0F172A] bg-[#FEF9C3] hover:bg-[#FEF08A] dark:bg-[#FACC15] dark:hover:bg-[#EAB308] border border-amber-300 dark:border-[#CA8A04] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden lg:inline">Install App</span>
              </button>
            )}
            {!user && authLoading && cachedAuthHint ? (
              <div
                aria-label="Restoring your account"
                className="h-9 sm:h-10 inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 text-xs sm:text-sm font-semibold rounded-xl text-slate-900 dark:text-slate-100 bg-[#FFFBEB] dark:bg-slate-900 border border-amber-200 dark:border-slate-700 shrink-0"
              >
                {cachedAuthHint.photoURL ? (
                  <img
                    src={cachedAuthHint.photoURL}
                    alt={cachedAuthHint.displayName}
                    referrerPolicy="no-referrer"
                    className="w-5 h-5 rounded-full object-cover shrink-0"
                  />
                ) : (
                  <span className="w-5 h-5 rounded-full bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-[11px] font-bold flex items-center justify-center shrink-0">
                    {(cachedAuthHint.displayName || 'A').charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="inline max-w-[78px] sm:max-w-[140px] truncate font-mono font-bold">
                  {cachedAuthHint.handle
                    ? `@${cachedAuthHint.handle}`
                    : (cachedAuthHint.displayName || 'Account').split(' ')[0].slice(0, 14)}
                </span>
              </div>
            ) : !user ? (
              <button
                type="button"
                onClick={onSignIn}
                className="h-9 sm:h-10 px-2.5 sm:px-4 inline-flex items-center justify-center gap-1 text-xs sm:text-sm font-extrabold text-[#0F172A] dark:text-[#FACC15] bg-[#FACC15] dark:bg-transparent hover:bg-[#EAB308] dark:hover:bg-[#FACC15]/10 rounded-xl shadow-xs dark:shadow-none transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Sign In</span>
              </button>
            ) : (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  className={`h-9 sm:h-10 inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 text-xs sm:text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    officialTheme
                      ? officialTheme.navChipClass
                      : 'text-slate-900 dark:text-slate-100 bg-[#FFFBEB] dark:bg-slate-900 hover:bg-[#FEF9C3] dark:hover:bg-slate-800 border border-amber-200 dark:border-slate-700'
                  }`}
                >
                  {officialIdentity ? (
                    <OfficialTierIcon identity={officialIdentity} className="w-4 h-4 shrink-0" />
                  ) : user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={firstName}
                      referrerPolicy="no-referrer"
                      className={`w-5 h-5 rounded-full object-cover shrink-0 ${getPatronAvatarRingClass(
                        patronPerks?.tierId
                      )}`}
                    />
                  ) : (
                    <span
                      className={`w-5 h-5 rounded-full bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-[11px] font-bold flex items-center justify-center shrink-0 ${getPatronAvatarRingClass(
                        patronPerks?.tierId
                      )}`}
                    >
                      {firstName.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span
                    className={`inline max-w-[78px] sm:max-w-[155px] truncate ${
                      officialIdentity
                        ? 'font-mono font-extrabold'
                        : effectiveHandle
                        ? 'font-mono font-bold'
                        : ''
                    }`}
                  >
                    {effectiveHandle ? `@${effectiveHandle}` : firstName}
                  </span>
                  {!officialIdentity && activePass && (
                    <>
                      <span aria-hidden="true" className="text-amber-300 hidden sm:inline">
                        ·
                      </span>
                      <span className="hidden sm:inline font-mono text-xs tabular-nums text-[#059669] dark:text-emerald-400 font-bold">
                        {daysLeft}d left
                      </span>
                    </>
                  )}
                  <ChevronDown
                    className={`w-3.5 h-3.5 shrink-0 ${
                      officialTheme ? 'opacity-80' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                </button>

                {menuOpen && (
                  <div className="sv-card absolute right-0 mt-2 w-72 shadow-xl p-4 z-50">
                    <div className="pb-3 border-b border-[var(--sv-border)] space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-[var(--sv-ink)] truncate">
                          {profile?.displayName || user.displayName || 'Learner'}
                        </p>
                        {patronPerks && patronPerks.tierId !== 'none' && (
                          <PatronTierBadge tierId={patronPerks.tierId} compact />
                        )}
                      </div>
                      {effectiveHandle &&
                        (officialIdentity ? (
                          <OfficialHandlePill
                            handle={effectiveHandle}
                            identity={officialIdentity}
                            size="xs"
                          />
                        ) : (
                          <p className="font-mono text-xs font-bold text-[#CA8A04] dark:text-[#FACC15] truncate">
                            @{effectiveHandle}
                          </p>
                        ))}
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {profile?.email || user.email || profile?.phone || user.phoneNumber || ''}
                      </p>
                    </div>

                    <div className="py-3 border-b border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                      {!officialIdentity && (
                        <>
                          <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                            <span className="inline-flex items-center gap-1.5">
                              <Ticket className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
                              Pass
                            </span>
                            <span
                              className={`font-semibold ${
                                activePass
                                  ? 'text-[#059669] dark:text-emerald-400'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {activePass ? profile?.activePassName || 'Active' : 'None'}
                            </span>
                          </div>

                          {activePass && (
                            <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                              <span>Expires On</span>
                              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {expiryShort} ({daysLeft}d left)
                              </span>
                            </div>
                          )}

                          {siteSettings.referralEnabled !== false && (
                            <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                              <span className="inline-flex items-center gap-1.5">
                                <Wallet className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400" />
                                Points
                              </span>
                              <span className="font-mono font-bold text-[#059669] dark:text-emerald-400 tabular-nums">
                                {formatPoints(inrToPoints(walletBalanceInr, siteSettings))}
                                {walletBalanceInr > 0 ? ` (₹${walletBalanceInr})` : ''}
                              </span>
                            </div>
                          )}
                        </>
                      )}

                      {isAdmin && (() => {
                        const tierMeta = getGovernanceTierMeta(
                          adminAccess?.isRootOwner ? 0 : adminAccess?.level ?? 3,
                          Boolean(adminAccess?.isPrimaryFounder)
                        );
                        return (
                          <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                            <span className="inline-flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 text-amber-700 dark:text-[#FACC15]" />
                              {tierMeta.shortBadge}
                            </span>
                            <span className="font-bold text-slate-950 dark:text-white truncate max-w-[140px]">
                              {adminAccess?.roleTitle || tierMeta.uniqueName}
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Account Action: Sign Out */}
                    <div className="pt-2.5 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onSignOut();
                        }}
                        className="w-full h-9 inline-flex items-center justify-center gap-2 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5 shrink-0" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mobile-only clean second strip for authorized Owner / Co-Owners / Sub-Admins so top buttons never merge */}
        {hasStaffTier && (
          <div className="md:hidden border-t border-[var(--sv-border)] bg-[var(--sv-surface)]/85 px-3 py-1.5">
            <nav
              aria-label="Mobile workspace mode switcher"
              className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-slate-100/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs font-semibold"
            >
              {navItems.map((item) => {
                const isActive =
                  route.view === item.id ||
                  (item.id === 'home' &&
                    (route.view === 'exam' || route.view === 'analysis' || route.view === 'blitz'));
                return (
                  <motion.button
                    key={`mobile-${item.id}`}
                    type="button"
                    whileTap={TACTILE_TAP}
                    onClick={() => onNavigate(item.target)}
                    className={`relative h-8 rounded-lg inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'text-[#0F172A] dark:text-[#0F172A] font-extrabold'
                        : 'text-slate-600 dark:text-slate-300 font-semibold'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="navbar-mobile-active-tab"
                        transition={TAB_SPRING}
                        className="absolute inset-0 rounded-lg bg-[#FACC15] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{item.label}</span>
                  </motion.button>
                );
              })}
            </nav>
          </div>
        )}
      </header>
    </div>
  );
}
