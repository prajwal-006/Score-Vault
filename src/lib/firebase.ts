import type { Analytics } from 'firebase/analytics';
import { initializeApp } from 'firebase/app';
import {
  getToken as getAppCheckToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  ReCaptchaV3Provider,
  type AppCheck,
} from 'firebase/app-check';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const rawDatabaseId = (
  firebaseConfig as { firestoreDatabaseId?: string }
).firestoreDatabaseId?.trim();
const namedDatabaseId =
  rawDatabaseId && rawDatabaseId !== '(default)' ? rawDatabaseId : undefined;

function initOptimizedFirestore(): Firestore {
  try {
    const settings = {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
      experimentalAutoDetectLongPolling: true,
    };
    return namedDatabaseId
      ? initializeFirestore(app, settings, namedDatabaseId)
      : initializeFirestore(app, settings);
  } catch {
    return namedDatabaseId
      ? getFirestore(app, namedDatabaseId)
      : getFirestore(app);
  }
}

export const db = initOptimizedFirestore();
export const auth = getAuth(app);
auth.useDeviceLanguage();

export let analytics: Analytics | null = null;
if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
  const initIdleAnalytics = () => {
    void import('firebase/analytics')
      .then(async ({ getAnalytics, isSupported }) => {
        if (await isSupported()) {
          analytics = getAnalytics(app);
        }
      })
      .catch(() => {
        analytics = null;
      });
  };
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(initIdleAnalytics, { timeout: 3500 });
  } else {
    window.setTimeout(initIdleAnalytics, 2200);
  }
}

// Resilient persistence chain so iOS Safari private mode & strict mobile WebViews still sign in cleanly
export let authPersistenceSettled = false;
export const authPersistenceReady: Promise<void> = setPersistence(auth, browserLocalPersistence)
  .catch(() => setPersistence(auth, browserSessionPersistence))
  .catch(() => setPersistence(auth, inMemoryPersistence))
  .catch((err) => {
    console.warn('Auth persistence fallback:', err);
  })
  .finally(() => {
    authPersistenceSettled = true;
  });

let appCheckInstance: AppCheck | null = null;
const recaptchaSiteKey =
  (import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined)?.trim() ||
  ((firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey?.trim() ?? '');

const rawRecaptchaProvider = (
  (import.meta.env.VITE_RECAPTCHA_PROVIDER as string | undefined)?.trim().toLowerCase() || ''
);
export const RECAPTCHA_PROVIDER: 'enterprise' | 'v3' =
  rawRecaptchaProvider === 'v3' ? 'v3' : 'enterprise';
export const isRecaptchaConfigured = Boolean(recaptchaSiteKey);

if (typeof window !== 'undefined' && recaptchaSiteKey) {
  try {
    appCheckInstance = initializeAppCheck(app, {
      provider:
        RECAPTCHA_PROVIDER === 'v3'
          ? new ReCaptchaV3Provider(recaptchaSiteKey)
          : new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('App Check init skipped:', err);
  }
}

export async function getAppCheckTokenHeader(): Promise<Record<string, string>> {
  if (!appCheckInstance) return {};
  try {
    const res = await getAppCheckToken(appCheckInstance, false);
    return res?.token ? { 'X-Firebase-AppCheck': res.token } : {};
  } catch {
    return {};
  }
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
};

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = namedDatabaseId || '(default)';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'site_settings', 'global'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline') || message.includes('does not exist')) {
      console.warn(
        `Firestore database "${FIRESTORE_DATABASE_ID}" in project "${FIREBASE_PROJECT_ID}" is unreachable. Create it at https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore`
      );
    }
  }
}

if (typeof window !== 'undefined') {
  const scheduleCheck = () => {
    void testConnection();
  };
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(scheduleCheck, { timeout: 4500 });
  } else {
    window.setTimeout(scheduleCheck, 3000);
  }
}
