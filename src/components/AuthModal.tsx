import React, { useCallback, useEffect, useRef, useState } from 'react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MapPin,
  RefreshCw,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  auth,
  authPersistenceReady,
  createUserWithEmailAndPassword,
  FIREBASE_PROJECT_ID,
  googleProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from '../lib/firebase';
import { INDIAN_STATES, WORLD_COUNTRIES } from '../lib/countries';
import {
  blockDigitsKeyDown,
  isValidPersonName,
  NAME_RULE_HINT,
  sanitizeNameInput,
} from '../lib/inputValidation';
import { isDisposableEmail } from '../lib/botGuard';
import { syncEnteredLocationToUserRecord } from '../lib/locationService';
import { FOUNDER_USERNAME, isFounderEmail } from '../lib/officialIdentity';
import {
  completeStudentRegistration,
  ensureUserProfile,
} from '../lib/platformService';
import { EXAM_CATEGORY_LABELS, type ExamCategory, type SiteSettings, type UserProfile } from '../types/platform';

export { INDIAN_STATES };

export const QUALIFICATIONS = [
  'Graduate (BA / B.Sc / B.Com)',
  'B.Tech / BE / Engineering',
  'Post Graduate (MA / M.Sc / MBA)',
  'Final Year College Student',
  'Working Professional',
];

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register' | 'complete_profile';
  initialGlowGoogle?: boolean;
  siteTitle: string;
  siteSettings: SiteSettings;
  promptReason?: string | null;
  pendingProfileUser?: User | null;
  pendingProfile?: UserProfile | null;
  onClose: () => void;
  onAuthComplete: (user: User, profile: UserProfile, notice?: string) => void;
}

type AuthTab = 'login' | 'register';
type Step = 'entry' | 'verify_email' | 'complete_profile';

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  initialGlowGoogle = false,
  siteTitle,
  promptReason,
  pendingProfileUser = null,
  pendingProfile = null,
  onClose,
  onAuthComplete,
}) => {
  const [tab, setTab] = useState<AuthTab>(initialMode === 'register' ? 'register' : 'login');
  const [step, setStep] = useState<Step>('entry');

  const [fullName, setFullName] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [enteredCountry, setEnteredCountry] = useState('India');
  const [enteredState, setEnteredState] = useState('Karnataka');
  const [enteredCity, setEnteredCity] = useState('');
  const [targetExam, setTargetExam] = useState<ExamCategory>('banking');
  const [qualification, setQualification] = useState(QUALIFICATIONS[0]);

  const [signedInUser, setSignedInUser] = useState<User | null>(null);
  const [pendingName, setPendingName] = useState('');

  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleReadyGlow, setGoogleReadyGlow] = useState(initialGlowGoogle);
  const [error, setError] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [providerHint, setProviderHint] = useState<'email' | 'domain' | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [copiedAppLink, setCopiedAppLink] = useState(false);

  const inAppBrowserName = React.useMemo(() => {
    if (typeof navigator === 'undefined') return '';
    const ua = navigator.userAgent || '';
    if (/Instagram/i.test(ua)) return 'Instagram';
    if (/Telegram/i.test(ua)) return 'Telegram';
    if (/Twitter|X-Client/i.test(ua)) return 'X / Twitter';
    if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
    if (/LinkedInApp/i.test(ua)) return 'LinkedIn';
    if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'TikTok';
    if (/YouTube/i.test(ua)) return 'YouTube';
    return '';
  }, []);

  const googleAttemptIdRef = useRef(0);
  const popupReturnCleanupRef = useRef<(() => void) | null>(null);
  const popupReturnTimerRef = useRef<number | null>(null);

  const clearPopupReturnWatchers = useCallback(() => {
    if (popupReturnTimerRef.current !== null) {
      window.clearTimeout(popupReturnTimerRef.current);
      popupReturnTimerRef.current = null;
    }
    if (popupReturnCleanupRef.current) {
      popupReturnCleanupRef.current();
      popupReturnCleanupRef.current = null;
    }
  }, []);

  const resolveEnteredLocationFields = () => {
    const cleanCountry = enteredCountry.trim() || 'India';
    const cleanRegion = enteredState.trim();
    const cleanCity = enteredCity.trim();
    const storedState =
      cleanCountry === 'India'
        ? cleanRegion || 'Other State / UT'
        : cleanRegion
        ? `${cleanRegion}, ${cleanCountry}`
        : cleanCountry;
    const storedCity = cleanCity || cleanCountry;
    return { storedCity, storedState };
  };

  useEffect(() => {
    if (!open) {
      clearPopupReturnWatchers();
      setGoogleBusy(false);
      setBusy(false);
      return;
    }
    setTab(initialMode === 'register' ? 'register' : 'login');
    if (initialMode === 'complete_profile' && pendingProfileUser) {
      setStep('complete_profile');
      setFullName(
        sanitizeNameInput(
          pendingProfile?.displayName || pendingProfileUser.displayName || ''
        ).trim()
      );
      const existingState = (pendingProfile?.state || '').trim();
      if (!existingState || INDIAN_STATES.includes(existingState)) {
        setEnteredCountry('India');
        setEnteredState(existingState || 'Karnataka');
      } else {
        setEnteredCountry('India');
        setEnteredState(existingState);
      }
      setEnteredCity((pendingProfile?.city || '').trim());
      setTargetExam(pendingProfile?.targetExam || 'banking');
      setQualification(pendingProfile?.qualification || QUALIFICATIONS[0]);
    } else {
      setStep('entry');
    }
    setError(null);
    setInfoBanner(null);
    setProviderHint(null);
    setCopiedDomain(false);
    setSignedInUser(null);
    setPendingName('');
    setGoogleBusy(false);
    setBusy(false);
    setGoogleReadyGlow(initialGlowGoogle);
  }, [
    open,
    initialMode,
    initialGlowGoogle,
    pendingProfileUser,
    pendingProfile,
    clearPopupReturnWatchers,
  ]);

  useEffect(() => {
    return () => {
      clearPopupReturnWatchers();
    };
  }, [clearPopupReturnWatchers]);

  if (!open) return null;

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const providersConsoleUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;
  const settingsConsoleUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`;

  const copyCurrentDomain = async () => {
    if (!currentHost) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const formatCleanAuthError = (err: unknown, fallback: string): string => {
    const raw = err instanceof Error ? err.message : '';
    if (!raw) return fallback;
    if (raw.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as { error?: string };
        if (parsed.error) {
          if (parsed.error.toLowerCase().includes('offline')) {
            return 'Connection looks slow or offline. Check your internet and try again.';
          }
          if (parsed.error.toLowerCase().includes('permission')) {
            return 'Could not initialize your account profile right now. Please try again.';
          }
          return parsed.error;
        }
      } catch {
        // Ignore parse failures
      }
      return fallback;
    }
    return raw;
  };

  // METHOD 1: Instant 1-Click Google Sign-In with 0ms popup-close recovery & ready glow
  const handleGoogleAuth = async () => {
    clearPopupReturnWatchers();
    const attemptId = ++googleAttemptIdRef.current;
    const openedAt = Date.now();

    setError(null);
    setInfoBanner(null);
    setProviderHint(null);
    setGoogleReadyGlow(false);
    setGoogleBusy(true);

    // Detect focus return only after the window actually lost focus to the Google popup
    let sawWindowBlur = false;
    const onWindowBlur = () => {
      sawWindowBlur = true;
    };
    const onReturnedFromPopup = () => {
      if (attemptId !== googleAttemptIdRef.current) return;
      if (!sawWindowBlur && Date.now() - openedAt < 1200) return;
      if (popupReturnTimerRef.current !== null) {
        window.clearTimeout(popupReturnTimerRef.current);
      }
      // Allow ample time for Firebase OAuth token exchange on slower networks before unlocking retry
      popupReturnTimerRef.current = window.setTimeout(() => {
        popupReturnTimerRef.current = null;
        if (attemptId !== googleAttemptIdRef.current) return;
        clearPopupReturnWatchers();
        setGoogleBusy(false);
        setGoogleReadyGlow(true);
      }, 5500);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        sawWindowBlur = true;
      } else if (document.visibilityState === 'visible' && sawWindowBlur) {
        onReturnedFromPopup();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('blur', onWindowBlur);
      window.addEventListener('focus', onReturnedFromPopup);
      document.addEventListener('visibilitychange', onVisibilityChange);
      popupReturnCleanupRef.current = () => {
        window.removeEventListener('blur', onWindowBlur);
        window.removeEventListener('focus', onReturnedFromPopup);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    }

    try {
      // Trigger signInWithPopup immediately inside the click gesture so browsers never block the popup
      const cred = await signInWithPopup(auth, googleProvider);
      if (attemptId !== googleAttemptIdRef.current) return;
      clearPopupReturnWatchers();
      setGoogleBusy(true);
      setGoogleReadyGlow(false);

      await cred.user.getIdToken(true).catch(() => undefined);

      let timeoutId: number | undefined;
      const ensuredGoogle = await Promise.race([
        ensureUserProfile(cred.user)
          .catch(() => null)
          .finally(() => {
            if (timeoutId !== undefined) window.clearTimeout(timeoutId);
          }),
        new Promise<null>((resolve) => {
          timeoutId = window.setTimeout(() => resolve(null), 5000);
        }),
      ]);
      let profile: UserProfile = ensuredGoogle ?? {
        uid: cred.user.uid,
        email: cred.user.email || '',
        displayName:
          sanitizeNameInput(cred.user.displayName || '').trim() ||
          cred.user.email?.split('@')[0] ||
          'Learner',
        photoUrl: cred.user.photoURL || '',
        phone: cred.user.phoneNumber || '',
        authMethod: 'google',
        registrationCompleted: true,
        activePassPlanId: '',
        activePassName: '',
        validUntil: null,
        lastPassId: '',
      };

      if (!profile.registrationCompleted) {
        try {
          const cleanName =
            sanitizeNameInput(profile.displayName || cred.user.displayName || '').trim() ||
            'Learner';
          const loc = resolveEnteredLocationFields();
          const finalState = profile.state || loc.storedState;
          const finalCity = profile.city || loc.storedCity;
          await completeStudentRegistration(cred.user.uid, {
            displayName: cleanName,
            authMethod: 'google',
            state: finalState,
            city: finalCity,
            targetExam: profile.targetExam || 'banking',
            qualification: profile.qualification || QUALIFICATIONS[0],
          });
          void syncEnteredLocationToUserRecord({
            uid: cred.user.uid,
            email: cred.user.email || '',
            displayName: cleanName,
            username: profile.usernameLower || profile.username || '',
            city: finalCity,
            state: finalState,
          });
          profile = {
            ...profile,
            registrationCompleted: true,
            displayName: cleanName,
            state: finalState,
            city: finalCity,
            targetExam: profile.targetExam || 'banking',
          };
        } catch {
          // Non-fatal
        }
      }

      if (isFounderEmail(cred.user.email)) {
        profile = {
          ...profile,
          username: FOUNDER_USERNAME,
          usernameLower: FOUNDER_USERNAME,
        };
      }

      onAuthComplete(
        cred.user,
        profile,
        `Welcome, ${profile.displayName || cred.user.displayName || 'Aspirant'}!`
      );
    } catch (err: unknown) {
      if (attemptId !== googleAttemptIdRef.current) return;
      clearPopupReturnWatchers();
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setGoogleBusy(false);
        setGoogleReadyGlow(true);
      } else if (code === 'auth/popup-blocked') {
        setGoogleReadyGlow(true);
        setError(
          'Your browser blocked the Google sign-in window. Allow popups for this site and tap Continue with Google again.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setProviderHint('domain');
        setError(`Add "${currentHost}" to Authorized Domains in Firebase Authentication.`);
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          'Google Sign-In is not enabled in Firebase Authentication providers yet. Enable Google or use Email/Password below.'
        );
      } else if (code === 'auth/account-exists-with-different-credential') {
        setError(
          'An account already exists with this email using Email & Password. Sign in with your password below.'
        );
      } else if (code === 'auth/user-disabled') {
        setError('This account has been disabled. Contact support at scorevault47@gmail.com.');
      } else if (code === 'auth/network-request-failed') {
        setGoogleReadyGlow(true);
        setError('Network error during sign-in. Check your mobile data or Wi-Fi and try again.');
      } else if (code === 'auth/web-storage-unsupported') {
        setError('Enable browser cookies / storage (or exit private mode) to sign in.');
      } else if (code === 'auth/operation-not-supported-in-this-environment') {
        setError(
          'Google Sign-In is blocked inside this in-app browser. Open this link in Chrome or Safari, or use Email & Password below.'
        );
      } else if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
        setError(
          `Firebase project "${FIREBASE_PROJECT_ID}" is misconfigured or Authentication is not enabled yet. Check your Firebase project setup.`
        );
      } else {
        setGoogleReadyGlow(true);
        setError(
          formatCleanAuthError(err, 'Google Sign-In could not complete. Please try again.')
        );
      }
    } finally {
      if (attemptId === googleAttemptIdRef.current) {
        clearPopupReturnWatchers();
        setGoogleBusy(false);
      }
    }
  };

  // METHOD 2: Email & Password Sign-In / Create Account
  const handleEmailPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoBanner(null);
    setProviderHint(null);

    const trimmedEmail = emailInput.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (isDisposableEmail(trimmedEmail)) {
      setError('Temporary or disposable emails are not allowed.');
      return;
    }
    if (passwordInput.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (tab === 'register') {
      const cleanName = sanitizeNameInput(fullName).trim();
      if (!isValidPersonName(cleanName)) {
        setError('Full Name must contain letters only (no numbers).');
        return;
      }
    }

    setBusy(true);
    try {
      await authPersistenceReady;
      if (tab === 'register') {
        const cleanName = sanitizeNameInput(fullName).trim();
        setPendingName(cleanName);
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, passwordInput);
        try {
          await updateProfile(cred.user, { displayName: cleanName });
        } catch {
          // Non-fatal
        }

        if (!cred.user.emailVerified) {
          try {
            await sendEmailVerification(cred.user);
            setInfoBanner(
              `Verification link sent to ${trimmedEmail}. Click the link in your inbox, then tap Continue below.`
            );
          } catch {
            setInfoBanner(
              `Account created for ${trimmedEmail}. Verify your email link (or tap Resend Link below) before continuing.`
            );
          }
          setSignedInUser(cred.user);
          setStep('verify_email');
          return;
        }

        let signupTimeoutId: number | undefined;
        const ensuredSignup = await Promise.race([
          ensureUserProfile(cred.user)
            .catch(() => null)
            .finally(() => {
              if (signupTimeoutId !== undefined) window.clearTimeout(signupTimeoutId);
            }),
          new Promise<null>((resolve) => {
            signupTimeoutId = window.setTimeout(() => resolve(null), 5000);
          }),
        ]);
        const profile: UserProfile = ensuredSignup ?? {
          uid: cred.user.uid,
          email: cred.user.email || trimmedEmail,
          displayName: cleanName,
          photoUrl: cred.user.photoURL || '',
          phone: cred.user.phoneNumber || '',
          authMethod: 'email',
          registrationCompleted: false,
          activePassPlanId: '',
          activePassName: '',
          validUntil: null,
          lastPassId: '',
        };
        const loc = resolveEnteredLocationFields();
        const finalState = profile.state || loc.storedState;
        const finalCity = profile.city || loc.storedCity;
        try {
          await completeStudentRegistration(cred.user.uid, {
            displayName: cleanName,
            authMethod: 'email',
            state: finalState,
            city: finalCity,
            targetExam: profile.targetExam || 'banking',
            qualification: profile.qualification || QUALIFICATIONS[0],
          });
          void syncEnteredLocationToUserRecord({
            uid: cred.user.uid,
            email: cred.user.email || trimmedEmail,
            displayName: cleanName,
            username: profile.usernameLower || profile.username || '',
            city: finalCity,
            state: finalState,
          });
        } catch {
          // Non-fatal
        }

        onAuthComplete(
          cred.user,
          {
            ...profile,
            displayName: cleanName,
            state: finalState,
            city: finalCity,
            registrationCompleted: true,
            targetExam: profile.targetExam || 'banking',
            ...(isFounderEmail(cred.user.email)
              ? { username: FOUNDER_USERNAME, usernameLower: FOUNDER_USERNAME }
              : {}),
          },
          `Welcome to ${siteTitle}, ${cleanName}!`
        );
        return;
      }

      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, passwordInput);
      if (!cred.user.emailVerified) {
        try {
          await cred.user.reload();
          await cred.user.getIdToken(true);
        } catch {
          // Ignore refresh error; check current flag below
        }
      }
      if (!cred.user.emailVerified) {
        setSignedInUser(cred.user);
        setStep('verify_email');
        setInfoBanner(
          `Please verify ${trimmedEmail} first. Check your inbox or tap Resend Link below.`
        );
        return;
      }

      let loginTimeoutId: number | undefined;
      const ensuredLogin = await Promise.race([
        ensureUserProfile(cred.user)
          .catch(() => null)
          .finally(() => {
            if (loginTimeoutId !== undefined) window.clearTimeout(loginTimeoutId);
          }),
        new Promise<null>((resolve) => {
          loginTimeoutId = window.setTimeout(() => resolve(null), 5000);
        }),
      ]);
      let profile: UserProfile = ensuredLogin ?? {
        uid: cred.user.uid,
        email: cred.user.email || trimmedEmail,
        displayName:
          sanitizeNameInput(cred.user.displayName || '').trim() ||
          trimmedEmail.split('@')[0] ||
          'Learner',
        photoUrl: cred.user.photoURL || '',
        phone: cred.user.phoneNumber || '',
        authMethod: 'email',
        registrationCompleted: true,
        activePassPlanId: '',
        activePassName: '',
        validUntil: null,
        lastPassId: '',
      };
      if (!profile.registrationCompleted) {
        const fallbackName =
          sanitizeNameInput(profile.displayName || cred.user.displayName || '').trim() ||
          trimmedEmail.split('@')[0] ||
          'Learner';
        const loc = resolveEnteredLocationFields();
        try {
          await completeStudentRegistration(cred.user.uid, {
            displayName: fallbackName,
            authMethod: 'email',
            state: profile.state || loc.storedState,
            city: profile.city || loc.storedCity,
            targetExam: profile.targetExam || 'banking',
            qualification: profile.qualification || QUALIFICATIONS[0],
          });
          profile = {
            ...profile,
            registrationCompleted: true,
            displayName: fallbackName,
          };
        } catch {
          // Non-fatal
        }
      }
      if (isFounderEmail(cred.user.email)) {
        profile = {
          ...profile,
          username: FOUNDER_USERNAME,
          usernameLower: FOUNDER_USERNAME,
        };
      }
      onAuthComplete(cred.user, profile, `Welcome back, ${profile.displayName}!`);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setProviderHint('email');
        setError(
          'Email/Password login is not enabled in Firebase Console yet. Use Continue with Google above or enable Email/Password.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setError('An account with this email already exists. Switch to Sign In or Continue with Google.');
      } else if (code === 'auth/invalid-email') {
        setError('Enter a valid email address.');
      } else if (code === 'auth/user-disabled') {
        setError('This account has been disabled. Contact support at scorevault47@gmail.com.');
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setError('Incorrect email or password. If you joined via Google, use Continue with Google.');
      } else if (code === 'auth/too-many-requests') {
        setError('Too many attempts. Wait a moment or continue with Google.');
      } else if (code === 'auth/network-request-failed') {
        setError('Network error during sign-in. Check your internet and try again.');
      } else if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
        setError(
          `Firebase project "${FIREBASE_PROJECT_ID}" is misconfigured or Authentication is not enabled yet.`
        );
      } else {
        setError(formatCleanAuthError(err, 'Unable to sign in. Please try Continue with Google.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    setError(null);
    setInfoBanner(null);
    const trimmed = emailInput.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Enter your email address first, then click Forgot Password.');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, trimmed);
      setInfoBanner(`Password reset link sent to ${trimmed}.`);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setProviderHint('email');
        setError('Email/Password sign-in is disabled in Firebase Console. Use Continue with Google above.');
      } else {
        setError('Could not send reset email. Check your address and retry.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    const activeUser = signedInUser || auth.currentUser;
    if (!activeUser) {
      setStep('entry');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await activeUser.reload();
      await activeUser.getIdToken(true);
      if (!activeUser.emailVerified) {
        setError('Email not verified yet. Open the verification link in your inbox, then tap again.');
        return;
      }
      let verifyTimeoutId: number | undefined;
      const ensuredVerify = await Promise.race([
        ensureUserProfile(activeUser)
          .catch(() => null)
          .finally(() => {
            if (verifyTimeoutId !== undefined) window.clearTimeout(verifyTimeoutId);
          }),
        new Promise<null>((resolve) => {
          verifyTimeoutId = window.setTimeout(() => resolve(null), 5000);
        }),
      ]);
      const profile: UserProfile = ensuredVerify ?? {
        uid: activeUser.uid,
        email: activeUser.email || '',
        displayName: pendingName || activeUser.displayName || 'Aspirant',
        photoUrl: activeUser.photoURL || '',
        phone: activeUser.phoneNumber || '',
        authMethod: 'email',
        registrationCompleted: false,
        activePassPlanId: '',
        activePassName: '',
        validUntil: null,
        lastPassId: '',
      };
      const finalName = pendingName || profile.displayName || activeUser.displayName || 'Aspirant';
      const loc = resolveEnteredLocationFields();
      const finalState = profile.state || loc.storedState;
      const finalCity = profile.city || loc.storedCity;
      try {
        await completeStudentRegistration(activeUser.uid, {
          displayName: finalName,
          authMethod: 'email',
          state: finalState,
          city: finalCity,
          targetExam: profile.targetExam || 'banking',
          qualification: profile.qualification || QUALIFICATIONS[0],
        });
        void syncEnteredLocationToUserRecord({
          uid: activeUser.uid,
          email: activeUser.email || '',
          displayName: finalName,
          username: profile.usernameLower || profile.username || '',
          city: finalCity,
          state: finalState,
        });
      } catch {
        // Non-fatal
      }

      onAuthComplete(
        activeUser,
        {
          ...profile,
          displayName: finalName,
          state: finalState,
          city: finalCity,
          registrationCompleted: true,
          targetExam: profile.targetExam || 'banking',
          ...(isFounderEmail(activeUser.email)
            ? { username: FOUNDER_USERNAME, usernameLower: FOUNDER_USERNAME }
            : {}),
        },
        `Welcome to ${siteTitle}, ${finalName}!`
      );
    } catch (err) {
      setError(formatCleanAuthError(err, 'Could not verify status yet.'));
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerificationEmail = async () => {
    const activeUser = signedInUser || auth.currentUser;
    if (!activeUser) return;
    setBusy(true);
    setError(null);
    try {
      await sendEmailVerification(activeUser);
      setInfoBanner(`Verification link resent to ${activeUser.email}.`);
    } catch {
      setError('Wait a minute before resending.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = pendingProfileUser || auth.currentUser;
    if (!targetUser) {
      setStep('entry');
      return;
    }
    const cleanName = sanitizeNameInput(fullName).trim();
    if (!isValidPersonName(cleanName)) {
      setError('Full Name must contain letters only (no numbers).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const loc = resolveEnteredLocationFields();
      let completeTimeoutId: number | undefined;
      const ensuredComplete = pendingProfile
        ? pendingProfile
        : await Promise.race([
            ensureUserProfile(targetUser)
              .catch(() => null)
              .finally(() => {
                if (completeTimeoutId !== undefined) window.clearTimeout(completeTimeoutId);
              }),
            new Promise<null>((resolve) => {
              completeTimeoutId = window.setTimeout(() => resolve(null), 5000);
            }),
          ]);
      const baseProfile: UserProfile = ensuredComplete ?? {
        uid: targetUser.uid,
        email: targetUser.email || '',
        displayName: cleanName,
        photoUrl: targetUser.photoURL || '',
        phone: targetUser.phoneNumber || '',
        authMethod: targetUser.providerData[0]?.providerId === 'google.com' ? 'google' : 'email',
        registrationCompleted: false,
        activePassPlanId: '',
        activePassName: '',
        validUntil: null,
        lastPassId: '',
      };
      await completeStudentRegistration(targetUser.uid, {
        displayName: cleanName,
        authMethod:
          baseProfile.authMethod ||
          (targetUser.providerData[0]?.providerId === 'google.com' ? 'google' : 'email'),
        state: loc.storedState,
        city: loc.storedCity,
        targetExam,
        qualification,
      });
      void syncEnteredLocationToUserRecord({
        uid: targetUser.uid,
        email: targetUser.email || baseProfile.email || '',
        displayName: cleanName,
        username: baseProfile.usernameLower || baseProfile.username || '',
        city: loc.storedCity,
        state: loc.storedState,
      });
      onAuthComplete(
        targetUser,
        {
          ...baseProfile,
          displayName: cleanName,
          state: loc.storedState,
          city: loc.storedCity,
          targetExam,
          qualification,
          registrationCompleted: true,
        },
        'Profile completed!'
      );
    } catch (err) {
      setError(formatCleanAuthError(err, 'Could not save your profile details. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/65 backdrop-blur-sm p-0 sm:p-4 overflow-y-auto"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          transition={{ duration: 0.18 }}
          className="relative w-full max-w-md max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-3xl border-2 border-[#FACC15] bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        >
          {/* Compact Charcoal Header */}
          <div className="bg-[#0F172A] px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FACC15] text-[#0F172A]">
                <GraduationCap className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-extrabold tracking-tight truncate">
                  {step === 'verify_email'
                    ? 'Verify Your Email'
                    : step === 'complete_profile'
                    ? 'Complete Your Profile'
                    : tab === 'register'
                    ? `Join ${siteTitle}`
                    : `Sign In to ${siteTitle}`}
                </h2>
                <p className="text-[11px] text-slate-300 truncate">
                  {step === 'verify_email'
                    ? signedInUser?.email || emailInput.trim()
                    : step === 'complete_profile'
                    ? pendingProfileUser?.email || 'Personalize your exam dashboard'
                    : promptReason || 'Sync progress graphs, saved revision notes & passes'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer shrink-0"
              aria-label="Close sign in"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="p-5 pb-6 sm:pb-5 space-y-4 overflow-y-auto overscroll-contain">
            {error && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                  <p className="font-medium">{error}</p>
                </div>
                {providerHint && (
                  <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px]">
                    <a
                      href={providerHint === 'email' ? providersConsoleUrl : settingsConsoleUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-[#0F172A] dark:text-[#FACC15] underline inline-flex items-center gap-1"
                    >
                      Firebase Console <ExternalLink className="w-3 h-3" />
                    </a>
                    {currentHost && (
                      <button
                        type="button"
                        onClick={() => void copyCurrentDomain()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 font-bold bg-[#FACC15] text-[#0F172A] rounded cursor-pointer"
                      >
                        {copiedDomain ? (
                          <>
                            <Check className="w-3 h-3" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" /> Copy Domain
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {infoBanner && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                <p>{infoBanner}</p>
              </div>
            )}

            {step === 'entry' ? (
              <div className="space-y-4">
                {/* Sign In / Create Account Tabs */}
                <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setError(null);
                      setInfoBanner(null);
                    }}
                    className={`min-h-[40px] rounded-lg py-2 text-xs font-extrabold transition-all cursor-pointer ${
                      tab === 'login'
                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('register');
                      setError(null);
                      setInfoBanner(null);
                    }}
                    className={`min-h-[40px] rounded-lg py-2 text-xs font-extrabold transition-all cursor-pointer ${
                      tab === 'register'
                        ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                {/* Helpful notice when opened inside Instagram/Telegram/Twitter/YouTube in-app browsers */}
                {inAppBrowserName && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 space-y-2 text-xs text-amber-900 dark:text-amber-200">
                    <p className="font-semibold leading-snug">
                      Google blocks sign-in inside the {inAppBrowserName} browser. Open in Chrome or Safari for 1-tap Google Sign-In, or use Email below.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof window !== 'undefined' && navigator.clipboard) {
                          navigator.clipboard
                            .writeText(window.location.href)
                            .then(() => {
                              setCopiedAppLink(true);
                              window.setTimeout(() => setCopiedAppLink(false), 2500);
                            })
                            .catch(() => undefined);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0F172A] text-[#FACC15] text-[11px] font-bold cursor-pointer"
                    >
                      {copiedAppLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedAppLink ? 'Link Copied — Open in Chrome/Safari' : 'Copy Link to Open in Browser'}</span>
                    </button>
                  </div>
                )}

                {/* 1-Click Google Button (stops spinning immediately & glows ready when popup closes) */}
                <button
                  type="button"
                  disabled={googleBusy || busy}
                  onClick={() => void handleGoogleAuth()}
                  className={`relative overflow-hidden w-full min-h-[48px] flex items-center justify-between px-4 py-3 rounded-2xl border-2 border-[#0F172A] dark:border-[#FACC15] bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] font-extrabold text-sm transition-all duration-150 cursor-pointer disabled:opacity-70 ${
                    googleReadyGlow && !googleBusy
                      ? 'sv-google-ready-glow ring-2 ring-amber-300/90 scale-[1.01]'
                      : ''
                  }`}
                >
                  {googleReadyGlow && !googleBusy && (
                    <span
                      aria-hidden="true"
                      className="sv-google-ready-sheen pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/55 to-transparent"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-3">
                    <span className="w-7 h-7 rounded-lg bg-white flex items-center justify-center shadow-xs">
                      {googleBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#0F172A]" />
                      ) : (
                        <GoogleMark className="w-4 h-4" />
                      )}
                    </span>
                    <span>
                      {googleBusy
                        ? 'Waiting for Google sign-in...'
                        : tab === 'register'
                        ? 'Sign up with Google'
                        : 'Continue with Google'}
                    </span>
                  </span>
                  <ArrowRight className="relative z-10 w-4 h-4" />
                </button>
                {googleBusy && (
                  <div className="flex items-center justify-between px-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Finish signing in inside the Google window.</span>
                    <button
                      type="button"
                      onClick={() => {
                        googleAttemptIdRef.current += 1;
                        clearPopupReturnWatchers();
                        setGoogleBusy(false);
                        setGoogleReadyGlow(true);
                      }}
                      className="font-bold text-[#1D4ED8] dark:text-[#FACC15] hover:underline cursor-pointer"
                    >
                      Cancel / Retry
                    </button>
                  </div>
                )}

                <div className="relative flex items-center justify-center">
                  <div className="w-full border-t border-slate-200 dark:border-slate-700" />
                  <span className="bg-white dark:bg-slate-900 px-3 text-[11px] font-bold uppercase text-slate-400 whitespace-nowrap">
                    or email
                  </span>
                  <div className="w-full border-t border-slate-200 dark:border-slate-700" />
                </div>

                {/* Clean Email & Password Form */}
                <form onSubmit={(e) => void handleEmailPasswordSubmit(e)} className="space-y-3">
                  {tab === 'register' && (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                          Full Name
                        </label>
                        <div className="relative">
                          <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            pattern="[^\d]{2,80}"
                            title={NAME_RULE_HINT}
                            value={fullName}
                            onKeyDown={blockDigitsKeyDown}
                            onChange={(e) => setFullName(sanitizeNameInput(e.target.value))}
                            placeholder="Your full name"
                            className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-base sm:text-sm bg-white dark:bg-slate-950 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                          />
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-950/60 p-3 space-y-2.5">
                        <p className="text-[11px] font-bold text-[#0F172A] dark:text-slate-200 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#CA8A04]" />
                          Your Location (Registration Only)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Country
                            </label>
                            <select
                              value={enteredCountry}
                              onChange={(e) => {
                                const nextCountry = e.target.value;
                                setEnteredCountry(nextCountry);
                                setEnteredState(nextCountry === 'India' ? 'Karnataka' : '');
                              }}
                              className="w-full min-h-[40px] px-2.5 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                            >
                              {WORLD_COUNTRIES.map((c) => (
                                <option key={c.code} value={c.country}>
                                  {c.country}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              {enteredCountry === 'India' ? 'State / UT' : 'State / Province'}
                            </label>
                            {enteredCountry === 'India' ? (
                              <select
                                value={enteredState}
                                onChange={(e) => setEnteredState(e.target.value)}
                                className="w-full min-h-[40px] px-2.5 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                              >
                                {INDIAN_STATES.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={enteredState}
                                onChange={(e) => setEnteredState(e.target.value)}
                                placeholder="e.g. California, Ontario"
                                className="w-full min-h-[40px] px-2.5 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                              />
                            )}
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            City / Town
                          </label>
                          <input
                            type="text"
                            required
                            value={enteredCity}
                            onChange={(e) => setEnteredCity(e.target.value)}
                            placeholder={
                              enteredCountry === 'India'
                                ? 'e.g. Bengaluru, Pune, Delhi'
                                : 'e.g. London, Toronto, Dubai'
                            }
                            className="w-full min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        inputMode="email"
                        required
                        autoComplete="email"
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-base sm:text-sm bg-white dark:bg-slate-950 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200">
                        Password
                      </label>
                      {tab === 'login' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePasswordReset()}
                          className="text-xs font-bold text-[#CA8A04] dark:text-[#FACC15] hover:underline cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="Min. 6 characters"
                        className="w-full min-h-[44px] pl-9 pr-11 py-2.5 text-base sm:text-sm bg-white dark:bg-slate-950 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-extrabold text-[#FACC15] bg-[#0F172A] hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-2xl transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {busy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <KeyRound className="w-4 h-4" />
                    )}
                    {busy
                      ? 'Please wait...'
                      : tab === 'register'
                      ? 'Create Account'
                      : 'Sign In'}
                  </button>
                </form>
              </div>
            ) : step === 'complete_profile' ? (
              <form onSubmit={(e) => void handleCompleteProfileSubmit(e)} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      pattern="[^\d]{2,80}"
                      title={NAME_RULE_HINT}
                      value={fullName}
                      onKeyDown={blockDigitsKeyDown}
                      onChange={(e) => setFullName(sanitizeNameInput(e.target.value))}
                      placeholder="Your full name"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2.5 text-sm bg-white dark:bg-slate-950 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Target Exam
                    </label>
                    <select
                      value={targetExam}
                      onChange={(e) => setTargetExam(e.target.value as ExamCategory)}
                      className="w-full min-h-[40px] px-2.5 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    >
                      {(Object.keys(EXAM_CATEGORY_LABELS) as ExamCategory[]).map((cat) => (
                        <option key={cat} value={cat}>
                          {EXAM_CATEGORY_LABELS[cat]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Qualification
                    </label>
                    <select
                      value={qualification}
                      onChange={(e) => setQualification(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    >
                      {QUALIFICATIONS.map((q) => (
                        <option key={q} value={q}>
                          {q}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-950/60 p-3 space-y-2.5">
                  <p className="text-[11px] font-bold text-[#0F172A] dark:text-slate-200 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#CA8A04]" />
                    Your Location
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Country
                      </label>
                      <select
                        value={enteredCountry}
                        onChange={(e) => {
                          const nextCountry = e.target.value;
                          setEnteredCountry(nextCountry);
                          setEnteredState(nextCountry === 'India' ? 'Karnataka' : '');
                        }}
                        className="w-full min-h-[40px] px-2.5 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg"
                      >
                        {WORLD_COUNTRIES.map((c) => (
                          <option key={c.code} value={c.country}>
                            {c.country}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        {enteredCountry === 'India' ? 'State / UT' : 'State / Province'}
                      </label>
                      {enteredCountry === 'India' ? (
                        <select
                          value={enteredState}
                          onChange={(e) => setEnteredState(e.target.value)}
                          className="w-full min-h-[40px] px-2.5 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          {INDIAN_STATES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={enteredState}
                          onChange={(e) => setEnteredState(e.target.value)}
                          placeholder="e.g. California, Ontario"
                          className="w-full min-h-[40px] px-2.5 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      City / Town
                    </label>
                    <input
                      type="text"
                      required
                      value={enteredCity}
                      onChange={(e) => setEnteredCity(e.target.value)}
                      placeholder="e.g. Bengaluru, Pune, Delhi"
                      className="w-full min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onClose}
                    className="px-4 py-3 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-2xl border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    Skip for now
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-2xl transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {busy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    Save &amp; Continue
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4 text-center py-2">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-[#FEF9C3] border border-[#FACC15] flex items-center justify-center text-[#0F172A]">
                  <Mail className="w-6 h-6" />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Click the verification link sent to{' '}
                  <strong className="text-[#0F172A] dark:text-white">
                    {signedInUser?.email || emailInput.trim()}
                  </strong>
                  , then tap continue below.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCheckEmailVerified()}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-2xl transition-colors cursor-pointer disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  I&apos;ve Verified — Continue
                </button>
                <div className="flex items-center justify-center gap-4">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResendVerificationEmail()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Resend Link
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      void signOut(auth).catch(() => undefined);
                      setSignedInUser(null);
                      setStep('entry');
                      setError(null);
                      setInfoBanner(null);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
