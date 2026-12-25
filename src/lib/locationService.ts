import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { logAdminActivity, saveSiteSettings } from './platformService';
import type {
  AdminHierarchyMember,
  AdminPermission,
  LocationPermissionStatus,
  SiteSettings,
  UserLocationRecord,
  UserLocationVisit,
  UserProfile,
} from '../types/platform';

export interface ReverseGeocodeResult {
  formattedAddress: string;
  locality: string;
  region: string;
  country: string;
  plusCode: string;
}

export interface CapturedPosition {
  lat: number;
  lng: number;
  accuracyMeters: number;
  source: 'gps' | 'wifi' | 'google_geolocation' | 'network';
  geoHint?: ReverseGeocodeResult;
}

function getSessionPromptKey(uid: string): string {
  return `sv_google_loc_session_v2_${uid}`;
}

/**
 * Uses sessionStorage so closing the browser/tab clears the flag and prompts
 * the user again on every fresh visit to the website.
 */
export function hasAskedLocationThisSession(uid: string): boolean {
  if (typeof window === 'undefined' || !uid) return true;
  try {
    return window.sessionStorage.getItem(getSessionPromptKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function markLocationAskedThisSession(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.sessionStorage.setItem(getSessionPromptKey(uid), '1');
  } catch {
    // Ignore storage quota errors
  }
}

function summarizeDevice(source?: CapturedPosition['source']): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS X|Macintosh/i.test(ua)
    ? 'macOS'
    : /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Device';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
    ? 'Chrome'
    : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
    ? 'Safari'
    : /Firefox\//i.test(ua)
    ? 'Firefox'
    : 'Browser';
  const tag =
    source === 'gps'
      ? 'GPS'
      : source === 'wifi'
      ? 'Wi-Fi'
      : source === 'google_geolocation'
      ? 'Google Geo'
      : source === 'network'
      ? 'Network'
      : '';
  return `${isMobile ? 'Mobile' : 'Desktop'} · ${os} · ${browser}${tag ? ` · ${tag}` : ''}`.slice(
    0,
    100
  );
}

/**
 * Calls server-side proxy to Google Maps Platform Geocoding API v4 (avoids CORS & protects API key).
 */
export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number,
  geoHint?: ReverseGeocodeResult
): Promise<ReverseGeocodeResult> {
  const fallback: ReverseGeocodeResult = {
    formattedAddress: geoHint?.formattedAddress || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    locality: geoHint?.locality || '',
    region: geoHint?.region || '',
    country: geoHint?.country || '',
    plusCode: geoHint?.plusCode || '',
  };

  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return fallback;

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3500);
    let resp: Response;
    try {
      resp = await fetch('/api/location/reverse-geocode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ lat, lng }),
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timeoutId);
    }

    if (resp.status === 429) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      return fallback;
    }

    const data = (await resp.json().catch(() => ({}))) as Partial<ReverseGeocodeResult> & {
      quotaExceeded?: boolean;
      error?: { status?: string };
    };

    if (data.quotaExceeded || data.error?.status === 'RESOURCE_EXHAUSTED') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      return fallback;
    }

    if (!resp.ok) return fallback;

    const coordPattern = /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/;
    const apiAddr = typeof data.formattedAddress === 'string' ? data.formattedAddress.trim() : '';
    const bestAddress =
      apiAddr && !coordPattern.test(apiAddr)
        ? apiAddr
        : fallback.formattedAddress || apiAddr || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

    return {
      formattedAddress: bestAddress.slice(0, 260),
      locality: (
        (typeof data.locality === 'string' ? data.locality.trim() : '') || fallback.locality
      ).slice(0, 100),
      region: (
        (typeof data.region === 'string' ? data.region.trim() : '') || fallback.region
      ).slice(0, 100),
      country: (
        (typeof data.country === 'string' ? data.country.trim() : '') || fallback.country
      ).slice(0, 80),
      plusCode: (
        (typeof data.plusCode === 'string' ? data.plusCode.trim() : '') || fallback.plusCode
      ).slice(0, 64),
    };
  } catch {
    return fallback;
  }
}

function getCurrentPositionOnce(options: PositionOptions): Promise<{
  lat: number;
  lng: number;
  accuracyMeters: number;
}> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracyMeters: Math.max(1, Math.min(100000, Math.round(pos.coords.accuracy || 25))),
        });
      },
      (err) => {
        reject(err);
      },
      options
    );
  });
}

/**
 * Tier 3 fallback: Authenticated server-side proxy calling Google Maps Platform Geolocation API
 * with IP-geolocation fallback (only invoked AFTER explicit user consent).
 */
async function requestServerNetworkGeolocation(): Promise<CapturedPosition | null> {
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) return null;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch('/api/location/geolocate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    });
    if (resp.status === 429) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      return null;
    }
    const data = (await resp.json().catch(() => ({}))) as {
      lat?: number;
      lng?: number;
      accuracyMeters?: number;
      source?: 'google_geolocation' | 'network';
      quotaExceeded?: boolean;
      error?: { status?: string };
      geoHint?: ReverseGeocodeResult;
    };
    if (data.quotaExceeded || data.error?.status === 'RESOURCE_EXHAUSTED') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    if (!resp.ok) return null;
    const lat = Number(data.lat);
    const lng = Number(data.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      return null;
    }
    return {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      accuracyMeters: Math.max(1, Math.min(100000, Math.round(Number(data.accuracyMeters) || 5000))),
      source: data.source === 'google_geolocation' ? 'google_geolocation' : 'network',
      geoHint: data.geoHint,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export type LocationErrorKind =
  | 'denied'
  | 'gps_off'
  | 'timeout'
  | 'policy_blocked'
  | 'unsupported'
  | 'unknown';

export interface LocationErrorInfo {
  kind: LocationErrorKind;
  title: string;
  message: string;
  steps: string[];
}

export function classifyLocationError(err: unknown): LocationErrorInfo {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? Number((err as { code?: number }).code)
      : 0;
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : '';
  const lower = rawMsg.toLowerCase();

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return {
      kind: 'unsupported',
      title: 'Location not supported',
      message: 'This browser does not support GPS or Location access.',
      steps: ['Open Score Vault in Chrome, Safari, Edge, or Firefox to enable Location.'],
    };
  }

  if (lower.includes('permissions policy') || lower.includes('disallowed')) {
    return {
      kind: 'policy_blocked',
      title: 'Location blocked by browser frame',
      message: 'This window restricts Location access inside the embedded preview.',
      steps: [
        'Open Score Vault directly in a new browser tab.',
        'Tap Allow & Enable GPS again.',
      ],
    };
  }

  if (code === 1) {
    return {
      kind: 'denied',
      title: 'Location permission blocked',
      message: 'Your browser blocked Location access for Score Vault.',
      steps: [
        'Tap the lock or site-settings icon in the address bar.',
        'Set Location to Allow.',
        'Tap Retry GPS below.',
      ],
    };
  }

  if (code === 2) {
    return {
      kind: 'gps_off',
      title: 'Device GPS / Location is turned off',
      message: 'We could not read a GPS signal because device Location Services appear to be off or unavailable.',
      steps: [
        'Turn ON Location / GPS in your phone or computer settings.',
        'On Android/iPhone, select High Accuracy / Precise Location.',
        'Tap Retry GPS below.',
      ],
    };
  }

  if (code === 3) {
    return {
      kind: 'timeout',
      title: 'GPS signal timed out',
      message: 'Your device took too long to lock onto your GPS location.',
      steps: [
        'Ensure GPS / Location Services are turned ON.',
        'Wait a few seconds near Wi-Fi or open sky.',
        'Tap Retry GPS below.',
      ],
    };
  }

  return {
    kind: 'unknown',
    title: 'Could not enable GPS location',
    message: rawMsg || 'Unable to get your location right now. Check GPS and browser permissions, then retry.',
    steps: [
      'Confirm Location / GPS is turned ON on your device.',
      'Confirm Location is set to Allow in browser settings.',
    ],
  };
}

/**
 * Resilient browser-first location capture (invoked strictly AFTER the user clicks Allow):
 * 1) Fresh high-accuracy browser GPS (triggers native browser Location/GPS prompt inside user gesture)
 * 2) Standard-accuracy browser Wi-Fi/cell geolocation (only if GPS unavailable/timed out — never on denial)
 * 3) Optional authenticated server-side network fallback ONLY when allowNetworkFallback === true
 */
export async function requestBrowserHighAccuracyPosition(options?: {
  allowNetworkFallback?: boolean;
}): Promise<CapturedPosition> {
  const allowNetworkFallback = options?.allowNetworkFallback === true;
  let lastBrowserErr: unknown = null;

  if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    // Tier 1: Fresh high-accuracy GPS (give real mobile/laptop radios enough time to lock)
    try {
      const gps = await getCurrentPositionOnce({
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      });
      return { ...gps, source: 'gps' };
    } catch (err) {
      lastBrowserErr = err;
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? Number((err as { code?: number }).code)
          : 0;

      // Strictly respect explicit user denial — never substitute an unrelated IP/server pin
      if (code === 1) {
        throw err;
      }

      // Tier 2: Standard Wi-Fi / cell positioning via browser geolocation (still real browser location!)
      if (code === 2 || code === 3) {
        try {
          const wifi = await getCurrentPositionOnce({
            enableHighAccuracy: false,
            timeout: 12000,
            maximumAge: 0,
          });
          return { ...wifi, source: 'wifi' };
        } catch (err2) {
          lastBrowserErr = err2;
          const code2 =
            typeof err2 === 'object' && err2 !== null && 'code' in err2
              ? Number((err2 as { code?: number }).code)
              : 0;
          if (code2 === 1) {
            throw err2;
          }
        }
      }
    }
  } else {
    lastBrowserErr = new Error('Location is not supported in this browser.');
  }

  // Tier 3: Never silently return a misleading IP city unless caller explicitly opts in
  if (allowNetworkFallback) {
    const serverGeo = await requestServerNetworkGeolocation();
    if (serverGeo) {
      return serverGeo;
    }
  }

  throw lastBrowserErr || new Error('Unable to detect your GPS location. Please turn on Location Services and allow browser access.');
}

/**
 * Records a verified user's exact Google location check-in (summary + append-only history).
 * Regular users have write-only permission on their own record; they can never read it back.
 */
export async function recordUserExactLocation(params: {
  uid: string;
  email: string;
  profile: UserProfile | null;
  lat: number;
  lng: number;
  accuracyMeters: number;
  geo: ReverseGeocodeResult;
  source?: CapturedPosition['source'];
}): Promise<{ ok: boolean; error?: string }> {
  const { uid, email, profile, lat, lng, accuracyMeters, geo, source } = params;
  if (!uid || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { ok: false, error: 'Invalid location payload.' };
  }

  const enteredCity = (profile?.city || '').trim().slice(0, 80);
  const enteredState = (profile?.state || '').trim().slice(0, 80);
  const displayName = (
    (profile?.displayName || '').trim() ||
    (auth.currentUser?.displayName || '').trim() ||
    'Aspirant'
  ).slice(0, 100);
  const username = (profile?.usernameLower || profile?.username || '').trim().slice(0, 40);
  const safeEmail = (email || auth.currentUser?.email || '').trim().toLowerCase().slice(0, 160);
  const safeAccuracy = Math.max(1, Math.min(100000, Math.round(accuracyMeters || 25)));
  const visitId = `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const summaryPayload = {
    uid,
    email: safeEmail,
    displayName,
    username,
    enteredCity,
    enteredState,
    latestLat: lat,
    latestLng: lng,
    latestAccuracyMeters: safeAccuracy,
    latestFormattedAddress: geo.formattedAddress.slice(0, 260),
    latestLocality: geo.locality.slice(0, 100),
    latestRegion: geo.region.slice(0, 100),
    latestCountry: geo.country.slice(0, 80),
    latestPlusCode: geo.plusCode.slice(0, 64),
    permissionStatus: 'granted' as LocationPermissionStatus,
    totalCheckIns: increment(1),
    lastCapturedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    const summaryRef = doc(db, 'user_locations', uid);
    const historyRef = doc(db, 'user_locations', uid, 'history', visitId);

    batch.set(summaryRef, summaryPayload, { merge: true });

    batch.set(historyRef, {
      id: visitId,
      uid,
      lat,
      lng,
      accuracyMeters: safeAccuracy,
      formattedAddress: geo.formattedAddress.slice(0, 260),
      locality: geo.locality.slice(0, 100),
      region: geo.region.slice(0, 100),
      country: geo.country.slice(0, 80),
      plusCode: geo.plusCode.slice(0, 64),
      enteredCity,
      enteredState,
      deviceSummary: summarizeDevice(source),
      capturedAt: serverTimestamp(),
    });

    await batch.commit();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sv-location-updated', { detail: { uid } }));
    }
    return { ok: true };
  } catch {
    // Secondary safeguard: attempt saving summary document alone if batch history write failed
    try {
      await setDoc(doc(db, 'user_locations', uid), summaryPayload, { merge: true });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sv-location-updated', { detail: { uid } }));
      }
      return { ok: true };
    } catch (fallbackErr) {
      return {
        ok: false,
        error: fallbackErr instanceof Error ? fallbackErr.message : 'Unable to save location.',
      };
    }
  }
}

/**
 * Records when a user declines or dismisses the per-session location prompt
 * (still preserving their entered City/State for Owners to see).
 */
export async function recordUserLocationStatusOnly(params: {
  uid: string;
  email: string;
  profile: UserProfile | null;
  status: Exclude<LocationPermissionStatus, 'granted'>;
}): Promise<void> {
  const { uid, email, profile, status } = params;
  if (!uid) return;
  try {
    const summaryRef = doc(db, 'user_locations', uid);
    const displayName = (
      (profile?.displayName || '').trim() ||
      (auth.currentUser?.displayName || '').trim() ||
      'Aspirant'
    ).slice(0, 100);
    await setDoc(
      summaryRef,
      {
        uid,
        email: (email || auth.currentUser?.email || '').trim().toLowerCase().slice(0, 160),
        displayName,
        username: (profile?.usernameLower || profile?.username || '').trim().slice(0, 40),
        enteredCity: (profile?.city || '').trim().slice(0, 80),
        enteredState: (profile?.state || '').trim().slice(0, 80),
        permissionStatus: status,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Non-blocking
  }
}

/**
 * Owner / Permitted-Admin query: fetch all tracked user location summaries (bounded).
 */
export async function fetchAllUserLocations(maxRows = 250): Promise<UserLocationRecord[]> {
  try {
    const q = query(
      collection(db, 'user_locations'),
      orderBy('updatedAt', 'desc'),
      limit(Math.max(10, Math.min(500, maxRows)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        uid: String(data.uid || d.id),
        email: String(data.email || ''),
        displayName: String(data.displayName || 'Aspirant'),
        username: typeof data.username === 'string' ? data.username : '',
        enteredCity: String(data.enteredCity || ''),
        enteredState: String(data.enteredState || ''),
        latestLat: typeof data.latestLat === 'number' ? data.latestLat : null,
        latestLng: typeof data.latestLng === 'number' ? data.latestLng : null,
        latestAccuracyMeters:
          typeof data.latestAccuracyMeters === 'number' ? data.latestAccuracyMeters : null,
        latestFormattedAddress: String(data.latestFormattedAddress || ''),
        latestLocality: String(data.latestLocality || ''),
        latestRegion: String(data.latestRegion || ''),
        latestCountry: String(data.latestCountry || ''),
        latestPlusCode: String(data.latestPlusCode || ''),
        permissionStatus:
          (data.permissionStatus as LocationPermissionStatus) ||
          (typeof data.latestLat === 'number' ? 'granted' : 'dismissed'),
        totalCheckIns: typeof data.totalCheckIns === 'number' ? data.totalCheckIns : 0,
        lastCapturedAt: data.lastCapturedAt as Timestamp | undefined,
        updatedAt: data.updatedAt as Timestamp | undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'user_locations');
    return [];
  }
}

/**
 * Owner / Permitted-Admin query: fetch full visit location history for a specific user.
 */
export async function fetchUserLocationHistory(
  uid: string,
  maxVisits = 60
): Promise<UserLocationVisit[]> {
  if (!uid) return [];
  try {
    const q = query(
      collection(db, 'user_locations', uid, 'history'),
      orderBy('capturedAt', 'desc'),
      limit(Math.max(5, Math.min(100, maxVisits)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id || d.id),
        uid: String(data.uid || uid),
        lat: Number(data.lat || 0),
        lng: Number(data.lng || 0),
        accuracyMeters: Number(data.accuracyMeters || 0),
        formattedAddress: String(data.formattedAddress || ''),
        locality: String(data.locality || ''),
        region: String(data.region || ''),
        country: String(data.country || ''),
        plusCode: String(data.plusCode || ''),
        enteredCity: String(data.enteredCity || ''),
        enteredState: String(data.enteredState || ''),
        deviceSummary: String(data.deviceSummary || ''),
        capturedAt: data.capturedAt as Timestamp | undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `user_locations/${uid}/history`);
    return [];
  }
}

/**
 * Owner-only action: toggle global permission allowing permitted Admins to access User Locations.
 */
export async function setGlobalAdminLocationAccess(
  siteSettings: SiteSettings,
  allow: boolean
): Promise<void> {
  const { updatedAt: _u, ...rest } = siteSettings;
  await saveSiteSettings({
    ...rest,
    allowAdminsViewUserLocations: allow,
  });
  void logAdminActivity({
    action: allow ? 'Enabled Admin location access' : 'Disabled Admin location access',
    category: 'view_user_locations',
    targetLabel: 'User Locations Permission Policy',
    details: allow
      ? 'Permitted Admins with view_user_locations can now inspect student locations.'
      : 'Restricted all User Locations strictly to Owners only.',
  });
}

/**
 * Owner-only action: grant or revoke `view_user_locations` for a specific Admin in admin_hierarchy.
 */
export async function toggleAdminLocationPermission(
  member: AdminHierarchyMember,
  grant: boolean
): Promise<void> {
  const emailId = member.email.trim().toLowerCase();
  const current = new Set<AdminPermission>(member.permissions || []);
  if (grant) {
    current.add('view_user_locations');
  } else {
    current.delete('view_user_locations');
  }
  const nextPermissions = Array.from(current);
  try {
    await updateDoc(doc(db, 'admin_hierarchy', emailId), {
      permissions: nextPermissions,
      updatedAt: serverTimestamp(),
    });
    void logAdminActivity({
      action: grant ? 'Granted location view permission' : 'Revoked location view permission',
      category: 'manage_team',
      targetLabel: member.displayName || emailId,
      details: `${grant ? 'Enabled' : 'Disabled'} view_user_locations for ${emailId}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `admin_hierarchy/${emailId}`);
  }
}

/**
 * Returns a general (city / state / country) location label without street-level addresses or coordinates.
 */
export function formatGeneralLocation(input: {
  locality?: string;
  region?: string;
  country?: string;
  formattedAddress?: string;
}): string {
  const parts = [input.locality, input.region, input.country]
    .map((s) => (s || '').trim())
    .filter(Boolean);
  if (parts.length > 0) {
    return Array.from(new Set(parts)).join(', ');
  }
  const raw = (input.formattedAddress || '').trim();
  if (!raw || /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(raw)) {
    return 'India';
  }
  // Keep only the last 2-3 broad segments (city, state, country), dropping street/house prefixes
  const segments = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && !/^\d{4,6}$/.test(s));
  if (segments.length <= 2) return segments.join(', ') || 'India';
  return segments.slice(-3).join(', ');
}

/**
 * Formats a user's manually entered City & State, hiding placeholder defaults cleanly.
 */
export function formatEnteredLocation(city?: string, state?: string): string {
  const cleanCity = (city || '').trim();
  const cleanState = (state || '').trim();
  const isDefaultCity = !cleanCity || cleanCity.toLowerCase() === 'india';
  const isDefaultState = !cleanState || cleanState.toLowerCase() === 'other state / ut';
  if (isDefaultCity && isDefaultState) {
    return 'Not entered yet';
  }
  const parts = [isDefaultCity ? '' : cleanCity, isDefaultState ? '' : cleanState].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'Not entered yet';
}

function getEnteredLocSessionKey(uid: string): string {
  return `sv_entered_loc_session_v1_${uid}`;
}

export function hasAskedEnteredLocationThisSession(uid: string): boolean {
  if (typeof window === 'undefined' || !uid) return true;
  try {
    return window.sessionStorage.getItem(getEnteredLocSessionKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function markEnteredLocationAskedThisSession(uid: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.sessionStorage.setItem(getEnteredLocSessionKey(uid), '1');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Syncs a user's newly entered City & State into /user_locations/{uid} without disturbing
 * existing permissionStatus or captured coordinates.
 */
export async function syncEnteredLocationToUserRecord(params: {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  city: string;
  state: string;
}): Promise<void> {
  const { uid, email, displayName, username, city, state } = params;
  if (!uid) return;
  const enteredCity = city.trim().slice(0, 80);
  const enteredState = state.trim().slice(0, 80);
  const safeName = (displayName.trim() || auth.currentUser?.displayName?.trim() || 'Aspirant').slice(
    0,
    100
  );
  const safeUsername = (username || '').trim().slice(0, 40);
  const safeEmail = (email || auth.currentUser?.email || '').trim().toLowerCase().slice(0, 160);
  const ref = doc(db, 'user_locations', uid);

  try {
    await updateDoc(ref, {
      displayName: safeName,
      username: safeUsername,
      enteredCity,
      enteredState,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Document does not exist yet — create with required fields
    try {
      await setDoc(
        ref,
        {
          uid,
          email: safeEmail,
          displayName: safeName,
          username: safeUsername,
          enteredCity,
          enteredState,
          permissionStatus: 'dismissed' as LocationPermissionStatus,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Non-blocking
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sv-location-updated', { detail: { uid } }));
  }
}

/**
 * Owner / Permitted-Admin query: fetch a single user's location record for profile inspection.
 */
export async function fetchSingleUserLocationForAdmin(
  uid: string
): Promise<UserLocationRecord | null> {
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'user_locations', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      uid: String(data.uid || snap.id),
      email: String(data.email || ''),
      displayName: String(data.displayName || 'Aspirant'),
      username: typeof data.username === 'string' ? data.username : '',
      enteredCity: String(data.enteredCity || ''),
      enteredState: String(data.enteredState || ''),
      latestLat: typeof data.latestLat === 'number' ? data.latestLat : null,
      latestLng: typeof data.latestLng === 'number' ? data.latestLng : null,
      latestAccuracyMeters:
        typeof data.latestAccuracyMeters === 'number' ? data.latestAccuracyMeters : null,
      latestFormattedAddress: String(data.latestFormattedAddress || ''),
      latestLocality: String(data.latestLocality || ''),
      latestRegion: String(data.latestRegion || ''),
      latestCountry: String(data.latestCountry || ''),
      latestPlusCode: String(data.latestPlusCode || ''),
      permissionStatus:
        (data.permissionStatus as LocationPermissionStatus) ||
        (typeof data.latestLat === 'number' ? 'granted' : 'dismissed'),
      totalCheckIns: typeof data.totalCheckIns === 'number' ? data.totalCheckIns : 0,
      lastCapturedAt: data.lastCapturedAt as Timestamp | undefined,
      updatedAt: data.updatedAt as Timestamp | undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Legacy helper kept exported for compatibility.
 */
export function detectLocationMismatch(record: UserLocationRecord): {
  hasEntered: boolean;
  hasGps: boolean;
  isMismatch: boolean;
} {
  const enteredCity = record.enteredCity.trim().toLowerCase();
  const enteredState = record.enteredState.trim().toLowerCase();
  const hasEntered = Boolean(enteredCity || enteredState);
  const hasGps = typeof record.latestLat === 'number' && typeof record.latestLng === 'number';
  return {
    hasEntered,
    hasGps,
    isMismatch: false,
  };
}
