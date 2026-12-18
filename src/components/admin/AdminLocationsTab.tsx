import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Clock,
  Compass,
  Crosshair,
  Globe,
  History,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  fetchAllUserLocations,
  fetchUserLocationHistory,
  formatEnteredLocation,
  formatGeneralLocation,
  setGlobalAdminLocationAccess,
  toggleAdminLocationPermission,
} from '../../lib/locationService';
import {
  getGovernanceTierMeta,
  type AdminAccessContext,
  type AdminHierarchyMember,
  type SiteSettings,
  type UserLocationRecord,
  type UserLocationVisit,
  type UserProfile,
} from '../../types/platform';
import {
  canViewerInspectTarget,
  resolveOfficialIdentityForUserEmail,
} from '../OfficialHandleBadge';

interface AdminLocationsTabProps {
  adminAccess: AdminAccessContext;
  siteSettings: SiteSettings;
  users: UserProfile[];
  hierarchyMembers: AdminHierarchyMember[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

interface CombinedUserLocation {
  uid: string;
  email: string;
  displayName: string;
  username: string;
  enteredCity: string;
  enteredState: string;
  record: UserLocationRecord | null;
  hasPin: boolean;
  actualLabel: string;
  totalCheckIns: number;
  lastCapturedMs: number;
}

interface AllUsersVisitPin {
  id: string;
  uid: string;
  displayName: string;
  username: string;
  email: string;
  lat: number;
  lng: number;
  actualLabel: string;
  deviceSummary: string;
  capturedMs: number;
  color: string;
  visitOrder: number;
  isLatest: boolean;
}

interface MarkerPopupInfo {
  id: string;
  uid: string;
  lat: number;
  lng: number;
  title: string;
  subtitle: string;
  actualLocation: string;
  capturedAt?: string;
}

type MapScopeMode = 'all_users' | 'all_visits';
type MapViewPreset = 'world' | 'india';

const WORLD_CENTER = { lat: 20.0, lng: 20.0 };
const WORLD_DEFAULT_ZOOM = 2;
const INDIA_CENTER = { lat: 22.5937, lng: 78.9629 };
const INDIA_DEFAULT_ZOOM = 5;
const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

// High-contrast, distinct pointer palette so each user stands out clearly on the India map
const USER_POINTER_COLORS = [
  '#0F172A',
  '#1D4ED8',
  '#047857',
  '#7C3AED',
  '#BE123C',
  '#0E7490',
  '#4338CA',
  '#B45309',
  '#0F766E',
  '#9333EA',
];

function getUserPointerColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i += 1) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return USER_POINTER_COLORS[hash % USER_POINTER_COLORS.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatTimestampMs(ms: number): string {
  if (!ms) return 'No check-in yet';
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

function getTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (
    typeof ts === 'object' &&
    ts !== null &&
    'seconds' in ts &&
    typeof (ts as { seconds: number }).seconds === 'number'
  ) {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

/**
 * Crisp teardrop Google Maps pointer anchored at its bottom tip.
 */
function MapPointerPin({
  glyph,
  label,
  showLabel,
  fillColor,
  ringColor = '#FFFFFF',
  textColor = '#FFFFFF',
  emphasized = false,
}: {
  glyph: string;
  label?: string;
  showLabel?: boolean;
  fillColor: string;
  ringColor?: string;
  textColor?: string;
  emphasized?: boolean;
}) {
  const sizeClass = emphasized ? 'scale-110' : 'hover:scale-110';
  return (
    <div
      className={`relative flex flex-col items-center select-none cursor-pointer transition-transform duration-150 ${sizeClass}`}
      style={{ transformOrigin: 'bottom center' }}
    >
      {showLabel && label && (
        <span className="mb-1 px-2 py-0.5 rounded-md text-[10px] font-bold leading-tight whitespace-nowrap shadow-md border bg-[#0F172A] text-white border-white/25">
          {label}
        </span>
      )}

      <div className="relative flex items-center justify-center drop-shadow-md">
        <svg
          width={emphasized ? 38 : 32}
          height={emphasized ? 46 : 40}
          viewBox="0 0 36 44"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M18 2C9.716 2 3 8.716 3 17C3 27.6 15.8 39.8 17.3 41.2C17.7 41.55 18.3 41.55 18.7 41.2C20.2 39.8 33 27.6 33 17C33 8.716 26.284 2 18 2Z"
            fill={fillColor}
            stroke={ringColor}
            strokeWidth="2.4"
          />
        </svg>
        <span
          className="absolute font-mono font-extrabold tabular-nums leading-none"
          style={{
            top: emphasized ? '11px' : '9px',
            fontSize: glyph.length > 2 ? '9px' : '10px',
            color: textColor,
          }}
        >
          {glyph}
        </span>
      </div>
    </div>
  );
}

function InteractiveMapPin({
  position,
  zIndex,
  title,
  onSelect,
  glyph,
  label,
  showLabel,
  fillColor,
  ringColor,
  textColor,
  emphasized,
}: {
  position: { lat: number; lng: number };
  zIndex: number;
  title: string;
  onSelect: (anchor: google.maps.marker.AdvancedMarkerElement | null) => void;
  glyph: string;
  label?: string;
  showLabel?: boolean;
  fillColor: string;
  ringColor?: string;
  textColor?: string;
  emphasized?: boolean;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  return (
    <AdvancedMarker
      ref={markerRef}
      position={position}
      zIndex={zIndex}
      title={title}
      onClick={() => onSelect(marker)}
    >
      <MapPointerPin
        glyph={glyph}
        label={label}
        showLabel={showLabel}
        fillColor={fillColor}
        ringColor={ringColor}
        textColor={textColor}
        emphasized={emphasized}
      />
    </AdvancedMarker>
  );
}

function MapLoadStatusOverlay() {
  const status = useApiLoadingStatus();
  if (status === APILoadingStatus.LOADED) return null;

  if (status === APILoadingStatus.AUTH_FAILURE || status === APILoadingStatus.FAILED) {
    return (
      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center bg-slate-100/95 dark:bg-slate-950/95 backdrop-blur-xs space-y-2">
        <Compass className="w-8 h-8 text-rose-500" />
        <p className="text-sm font-bold text-[#0F172A] dark:text-white">
          {status === APILoadingStatus.AUTH_FAILURE
            ? 'Google Maps API authorization failed'
            : 'Unable to load Google Maps'}
        </p>
        <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md">
          {status === APILoadingStatus.AUTH_FAILURE
            ? 'Check that Maps JavaScript API and billing/referrer permissions are enabled for VITE_GOOGLE_MAPS_API_KEY.'
            : 'Please check your network connection or Maps API quota and refresh the map.'}
        </p>
      </div>
    );
  }

  if (status === APILoadingStatus.LOADING) {
    return (
      <div className="pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 shadow-xs">
        <Loader2 className="w-3 h-3 animate-spin text-[#CA8A04]" />
        Loading map...
      </div>
    );
  }

  return null;
}

/**
 * Imperative Google Maps camera & trail controller.
 * Frames all global user locations worldwide (or India when chosen), capping zoom
 * at broad regional/city level without ever zooming into exact street addresses.
 */
function MapViewportAndTrailController({
  points,
  boundsSignature,
  fitNonce,
  viewPreset,
  drawTrail,
  focusPoint,
}: {
  points: Array<{ lat: number; lng: number }>;
  boundsSignature: string;
  fitNonce: number;
  viewPreset: MapViewPreset;
  drawTrail: boolean;
  focusPoint: { lat: number; lng: number; nonce: number } | null;
}) {
  const map = useMap();
  const polylineRef = useRef<google.maps.Polyline | null>(null);
  const pointsRef = useRef(points);
  pointsRef.current = points;

  // Frame all pinned users globally (or India preset), never zooming into street level
  useEffect(() => {
    if (!map) return;
    if (viewPreset === 'india') {
      map.panTo(INDIA_CENTER);
      map.setZoom(INDIA_DEFAULT_ZOOM);
      return;
    }

    const pts = pointsRef.current;
    if (pts.length === 0) {
      map.panTo(WORLD_CENTER);
      map.setZoom(WORLD_DEFAULT_ZOOM);
      return;
    }
    if (pts.length === 1) {
      map.panTo(pts[0]);
      map.setZoom(5);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    pts.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
    // Cap overview zoom so map keeps clear regional/city context without street-level zoom
    const listener = google.maps.event.addListenerOnce(map, 'idle', () => {
      const currentZoom = map.getZoom();
      if (typeof currentZoom === 'number' && currentZoom > 10) {
        map.setZoom(10);
      }
    });
    return () => {
      google.maps.event.removeListener(listener);
    };
  }, [map, boundsSignature, fitNonce, viewPreset]);

  // Gently center on a selected point while keeping a clear city/district view
  useEffect(() => {
    if (!map || !focusPoint) return;
    map.panTo({ lat: focusPoint.lat, lng: focusPoint.lng });
    map.setZoom(10);
  }, [map, focusPoint?.lat, focusPoint?.lng, focusPoint?.nonce]);

  // Draw chronological trail polyline when inspecting a single user with >=2 locations
  useEffect(() => {
    if (polylineRef.current) {
      polylineRef.current.setMap(null);
      polylineRef.current = null;
    }
    if (!map || !drawTrail) return;
    const pts = pointsRef.current;
    if (pts.length < 2) return;

    const line = new google.maps.Polyline({
      path: pts,
      geodesic: true,
      strokeColor: '#0F172A',
      strokeOpacity: 0.72,
      strokeWeight: 2.5,
      icons: [
        {
          icon: {
            path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
            scale: 3,
            strokeColor: '#CA8A04',
            fillColor: '#FACC15',
            fillOpacity: 1,
          },
          offset: '50%',
          repeat: '90px',
        },
      ],
    });
    line.setMap(map);
    polylineRef.current = line;

    return () => {
      line.setMap(null);
      polylineRef.current = null;
    };
  }, [map, drawTrail, boundsSignature]);

  return null;
}

export function AdminLocationsTab({
  adminAccess,
  siteSettings,
  users,
  hierarchyMembers,
  onNotify,
}: AdminLocationsTabProps) {
  const isOwnerLevel = adminAccess.isRootOwner || adminAccess.level === 0;
  const globalAdminAllowed = siteSettings.allowAdminsViewUserLocations === true;

  const [locationRecords, setLocationRecords] = useState<UserLocationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'pinned' | 'no_pin'>('all');
  const [mapScope, setMapScope] = useState<MapScopeMode>('all_users');
  const [showPinLabels, setShowPinLabels] = useState(true);

  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [selectedHistory, setSelectedHistory] = useState<UserLocationVisit[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [allVisitsPins, setAllVisitsPins] = useState<AllUsersVisitPin[]>([]);
  const [loadingAllVisits, setLoadingAllVisits] = useState(false);

  const [activeMarkerInfo, setActiveMarkerInfo] = useState<MarkerPopupInfo | null>(null);
  const [activeMarkerAnchor, setActiveMarkerAnchor] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ lat: number; lng: number; nonce: number } | null>(
    null
  );
  const [viewPreset, setViewPreset] = useState<MapViewPreset>('world');
  const [fitNonce, setFitNonce] = useState(0);

  const [togglingGlobal, setTogglingGlobal] = useState(false);
  const [togglingAdminEmail, setTogglingAdminEmail] = useState<string | null>(null);
  const [showAccessPanel, setShowAccessPanel] = useState(false);

  const loadLocations = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const rows = await fetchAllUserLocations(300);
        setLocationRecords(rows);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not load user locations.', 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadLocations(false);
    const handleLocationUpdated = () => {
      void loadLocations(true);
    };
    window.addEventListener('sv-location-updated', handleLocationUpdated);
    return () => {
      window.removeEventListener('sv-location-updated', handleLocationUpdated);
    };
  }, [loadLocations]);

  // Load full historical visits whenever a user is selected
  useEffect(() => {
    if (!selectedUid) {
      setSelectedHistory([]);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    setActiveMarkerInfo(null);
    setActiveMarkerAnchor(null);
    void fetchUserLocationHistory(selectedUid, 60)
      .then((visits) => {
        if (!cancelled) {
          setSelectedHistory(visits);
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedUid]);

  // Merge registered user profiles with user_locations records, respecting downward-only hierarchy privacy
  const combinedUsers = useMemo<CombinedUserLocation[]>(() => {
    const locMap = new Map<string, UserLocationRecord>();
    for (const r of locationRecords) {
      locMap.set(r.uid, r);
    }

    const seen = new Set<string>();
    const list: CombinedUserLocation[] = [];

    const pushRow = (uid: string, profile: UserProfile | null, rec: UserLocationRecord | null) => {
      const email = (profile?.email || rec?.email || '').trim().toLowerCase();
      // Downward-only visibility: Level 1-3 Admins can NEVER view Owners or peer/superior Admins
      const targetOfficial = resolveOfficialIdentityForUserEmail(email, hierarchyMembers);
      if (targetOfficial && !canViewerInspectTarget(adminAccess, targetOfficial, email)) {
        return;
      }

      const enteredCity = (profile?.city || rec?.enteredCity || '').trim();
      const enteredState = (profile?.state || rec?.enteredState || '').trim();
      const mergedRec: UserLocationRecord | null = rec
        ? {
            ...rec,
            enteredCity: enteredCity || rec.enteredCity,
            enteredState: enteredState || rec.enteredState,
          }
        : null;

      const hasPin = Boolean(
        mergedRec &&
          typeof mergedRec.latestLat === 'number' &&
          typeof mergedRec.latestLng === 'number'
      );

      const actualLabel = mergedRec
        ? formatGeneralLocation({
            locality: mergedRec.latestLocality,
            region: mergedRec.latestRegion,
            country: mergedRec.latestCountry,
            formattedAddress: mergedRec.latestFormattedAddress,
          })
        : '';

      list.push({
        uid,
        email,
        displayName: (profile?.displayName || rec?.displayName || 'Aspirant').trim(),
        username: (profile?.usernameLower || profile?.username || rec?.username || '').trim(),
        enteredCity,
        enteredState,
        record: mergedRec,
        hasPin,
        actualLabel,
        totalCheckIns: mergedRec?.totalCheckIns || 0,
        lastCapturedMs: getTimestampMs(mergedRec?.lastCapturedAt || mergedRec?.updatedAt),
      });
    };

    for (const u of users) {
      seen.add(u.uid);
      pushRow(u.uid, u, locMap.get(u.uid) || null);
    }
    for (const r of locationRecords) {
      if (!seen.has(r.uid)) {
        pushRow(r.uid, null, r);
      }
    }

    return list.sort((a, b) => {
      if (a.hasPin !== b.hasPin) return a.hasPin ? -1 : 1;
      if (b.lastCapturedMs !== a.lastCapturedMs) return b.lastCapturedMs - a.lastCapturedMs;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [users, locationRecords, hierarchyMembers, adminAccess]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedUsers.filter((u) => {
      if (filterMode === 'pinned' && !u.hasPin) return false;
      if (filterMode === 'no_pin' && u.hasPin) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.actualLabel.toLowerCase().includes(q) ||
        u.enteredCity.toLowerCase().includes(q) ||
        u.enteredState.toLowerCase().includes(q)
      );
    });
  }, [combinedUsers, searchQuery, filterMode]);

  const selectedUser = useMemo(
    () => combinedUsers.find((u) => u.uid === selectedUid) || null,
    [combinedUsers, selectedUid]
  );

  // KPI metrics (global reach, no mismatch metric)
  const kpis = useMemo(() => {
    let pinnedUsers = 0;
    let totalCheckIns = 0;
    const countries = new Set<string>();
    for (const u of combinedUsers) {
      if (u.hasPin) pinnedUsers += 1;
      totalCheckIns += u.totalCheckIns;
      const country = (u.record?.latestCountry || '').trim();
      if (country) countries.add(country.toLowerCase());
    }
    return {
      totalUsers: combinedUsers.length,
      pinnedUsers,
      countryCount: countries.size,
      totalCheckIns,
    };
  }, [combinedUsers]);

  // Active sub-admins (Levels 1-3) for Owner access control
  const delegatableAdmins = useMemo(
    () =>
      hierarchyMembers
        .filter((m) => m.isActive && m.level >= 1)
        .sort((a, b) => a.level - b.level || a.displayName.localeCompare(b.displayName)),
    [hierarchyMembers]
  );

  const permittedAdminCount = useMemo(
    () =>
      delegatableAdmins.filter((m) => (m.permissions || []).includes('view_user_locations')).length,
    [delegatableAdmins]
  );

  // Load recent visits across all pinned users when "All Visits" mode is activated
  const loadAllUsersVisits = useCallback(async (targetUsers: CombinedUserLocation[]) => {
    const pinnedList = targetUsers.filter(
      (u) =>
        u.record &&
        typeof u.record.latestLat === 'number' &&
        typeof u.record.latestLng === 'number'
    );
    if (pinnedList.length === 0) {
      setAllVisitsPins([]);
      return;
    }
    setLoadingAllVisits(true);
    try {
      const subset = pinnedList.slice(0, 40);
      const results = await Promise.all(
        subset.map(async (u) => {
          const visits = await fetchUserLocationHistory(u.uid, 12);
          const validVisits = visits.filter(
            (v) =>
              Number.isFinite(v.lat) && Number.isFinite(v.lng) && (v.lat !== 0 || v.lng !== 0)
          );
          const color = getUserPointerColor(u.uid);

          if (validVisits.length > 0) {
            return validVisits.map(
              (v, idx): AllUsersVisitPin => ({
                id: `${u.uid}:${v.id}`,
                uid: u.uid,
                displayName: u.displayName,
                username: u.username,
                email: u.email,
                lat: v.lat,
                lng: v.lng,
                actualLabel: formatGeneralLocation({
                  locality: v.locality,
                  region: v.region,
                  country: v.country,
                  formattedAddress: v.formattedAddress,
                }),
                deviceSummary: v.deviceSummary || 'Web Session',
                capturedMs: getTimestampMs(v.capturedAt),
                color,
                visitOrder: idx + 1,
                isLatest: idx === 0,
              })
            );
          }

          return [
            {
              id: `${u.uid}:latest`,
              uid: u.uid,
              displayName: u.displayName,
              username: u.username,
              email: u.email,
              lat: u.record!.latestLat as number,
              lng: u.record!.latestLng as number,
              actualLabel: u.actualLabel || 'Recorded location',
              deviceSummary: 'Latest Session',
              capturedMs: u.lastCapturedMs,
              color,
              visitOrder: 1,
              isLatest: true,
            } satisfies AllUsersVisitPin,
          ];
        })
      );
      setAllVisitsPins(results.flat());
    } catch {
      setAllVisitsPins([]);
    } finally {
      setLoadingAllVisits(false);
    }
  }, []);

  // Trigger all-visits fetch when user switches to All Visits mode
  useEffect(() => {
    if (!selectedUid && mapScope === 'all_visits') {
      void loadAllUsersVisits(filteredUsers);
    }
  }, [selectedUid, mapScope, filteredUsers, loadAllUsersVisits]);

  // Points currently shown on the India Map
  const singleUserVisitsOnMap = useMemo(() => {
    if (!selectedUser) return [];
    if (selectedHistory.length > 0) {
      return selectedHistory.filter(
        (v) => Number.isFinite(v.lat) && Number.isFinite(v.lng) && (v.lat !== 0 || v.lng !== 0)
      );
    }
    if (
      selectedUser.record &&
      typeof selectedUser.record.latestLat === 'number' &&
      typeof selectedUser.record.latestLng === 'number'
    ) {
      return [
        {
          id: 'latest_only',
          uid: selectedUser.uid,
          lat: selectedUser.record.latestLat,
          lng: selectedUser.record.latestLng,
          accuracyMeters: selectedUser.record.latestAccuracyMeters || 25,
          formattedAddress: selectedUser.record.latestFormattedAddress,
          locality: selectedUser.record.latestLocality,
          region: selectedUser.record.latestRegion,
          country: selectedUser.record.latestCountry,
          plusCode: selectedUser.record.latestPlusCode,
          enteredCity: selectedUser.enteredCity,
          enteredState: selectedUser.enteredState,
          deviceSummary: 'Latest Session',
          capturedAt: selectedUser.record.lastCapturedAt,
        } satisfies UserLocationVisit,
      ];
    }
    return [];
  }, [selectedUser, selectedHistory]);

  const allUsersMarkers = useMemo(() => {
    if (selectedUser || mapScope !== 'all_users') return [];
    return filteredUsers.filter(
      (u) =>
        u.record &&
        typeof u.record.latestLat === 'number' &&
        typeof u.record.latestLng === 'number'
    );
  }, [selectedUser, mapScope, filteredUsers]);

  const mapPoints = useMemo(() => {
    if (selectedUser) {
      return [...singleUserVisitsOnMap].reverse().map((v) => ({ lat: v.lat, lng: v.lng }));
    }
    if (mapScope === 'all_visits') {
      return allVisitsPins.map((v) => ({ lat: v.lat, lng: v.lng }));
    }
    return allUsersMarkers.map((u) => ({
      lat: u.record!.latestLat as number,
      lng: u.record!.latestLng as number,
    }));
  }, [selectedUser, singleUserVisitsOnMap, mapScope, allVisitsPins, allUsersMarkers]);

  const boundsSignature = useMemo(() => {
    if (selectedUser) {
      return `user:${selectedUser.uid}:${singleUserVisitsOnMap.map((v) => v.id).join(',')}`;
    }
    if (mapScope === 'all_visits') {
      return `all_visits:${filterMode}:${allVisitsPins.length}`;
    }
    return `all_users:${filterMode}:${allUsersMarkers.length}`;
  }, [
    selectedUser,
    singleUserVisitsOnMap,
    mapScope,
    filterMode,
    allVisitsPins.length,
    allUsersMarkers.length,
  ]);

  const handleToggleGlobalAdminAccess = async () => {
    if (!isOwnerLevel) return;
    setTogglingGlobal(true);
    try {
      await setGlobalAdminLocationAccess(siteSettings, !globalAdminAllowed);
      onNotify(
        !globalAdminAllowed
          ? 'Permitted Admins with Location Access can now view student locations.'
          : 'User Locations restricted strictly to Owners only.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update access policy.', 'error');
    } finally {
      setTogglingGlobal(false);
    }
  };

  const handleToggleAdminGrant = async (member: AdminHierarchyMember) => {
    if (!isOwnerLevel) return;
    const currentlyGranted = (member.permissions || []).includes('view_user_locations');
    setTogglingAdminEmail(member.email);
    try {
      await toggleAdminLocationPermission(member, !currentlyGranted);
      onNotify(
        !currentlyGranted
          ? `Granted Location Access to ${member.displayName || member.email}.`
          : `Revoked Location Access from ${member.displayName || member.email}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update admin permission.', 'error');
    } finally {
      setTogglingAdminEmail(null);
    }
  };

  const visiblePinCount = selectedUser
    ? singleUserVisitsOnMap.length
    : mapScope === 'all_visits'
    ? allVisitsPins.length
    : allUsersMarkers.length;

  return (
    <div className="space-y-5">
      {/* Compact Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#0F172A] text-[#FACC15] flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#0F172A] dark:text-white tracking-tight truncate">
              Live User Locations — Global Map
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Worldwide live map showing actual broad user locations across all countries · select a user for profile details
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isOwnerLevel && (
            <button
              type="button"
              onClick={() => setShowAccessPanel((v) => !v)}
              className={`h-9 inline-flex items-center gap-1.5 px-3 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                showAccessPanel
                  ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A]'
                  : 'bg-slate-50 dark:bg-slate-800 text-[#0F172A] dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin Access
              <span className="font-mono text-[10px] opacity-80">
                ({globalAdminAllowed ? `${permittedAdminCount} on` : 'Owners only'})
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadLocations(true)}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-semibold text-[#0F172A] dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Collapsible Owner-Only Admin Access Controls */}
      {isOwnerLevel && showAccessPanel && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                Admin Location Visibility Policy
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Owners always have access. Enable this switch to allow selected Level 1–3 Admins to
                view user locations.
              </p>
            </div>
            <button
              type="button"
              disabled={togglingGlobal}
              onClick={() => void handleToggleGlobalAdminAccess()}
              className={`h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                globalAdminAllowed
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-[#0F172A] text-[#FACC15] hover:bg-slate-800'
              }`}
            >
              {globalAdminAllowed ? (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  Admins Enabled
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  Owners Only
                </>
              )}
            </button>
          </div>

          {delegatableAdmins.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              {delegatableAdmins.map((member) => {
                const granted = (member.permissions || []).includes('view_user_locations');
                const tierMeta = getGovernanceTierMeta(member.level);
                const busy = togglingAdminEmail === member.email;
                return (
                  <div
                    key={member.email}
                    className="flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                        {member.displayName || member.email}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {tierMeta.shortBadge} · {member.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy || !globalAdminAllowed}
                      onClick={() => void handleToggleAdminGrant(member)}
                      title={
                        !globalAdminAllowed
                          ? 'Enable Admins globally first'
                          : granted
                          ? 'Revoke location access'
                          : 'Grant location access'
                      }
                      className={`h-8 px-3 text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                        granted && globalAdminAllowed
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 hover:border-[#0F172A]'
                      }`}
                    >
                      {busy ? '...' : granted ? 'Allowed' : 'Allow'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Compact 4-Metric Global Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tracked Users</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-white mt-0.5">
            {kpis.totalUsers}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pinned on Map</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
            {kpis.pinnedUsers}
            <span className="text-xs font-normal text-slate-400 ml-1.5">
              ({kpis.totalUsers > 0 ? Math.round((kpis.pinnedUsers / kpis.totalUsers) * 100) : 0}%)
            </span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Countries</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-white mt-0.5">
            {kpis.countryCount}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Check-Ins</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#0F172A] dark:text-white mt-0.5">
            {kpis.totalCheckIns}
          </p>
        </div>
      </div>

      {/* Main Split Workspace: User Directory (Left) + General India Map (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Directory */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col">
          <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search user, @handle, city..."
                className="w-full h-9 pl-8 pr-8 text-xs bg-slate-50 dark:bg-slate-800 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-[11px] font-semibold">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'pinned', label: 'Pinned' },
                  { id: 'no_pin', label: 'No Pin' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`h-7 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    filterMode === tab.id
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[540px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <div className="p-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-[#CA8A04]" />
                Loading location records...
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No users match the current filter.
              </div>
            ) : (
              filteredUsers.map((u) => {
                const isSelected = selectedUid === u.uid;
                const pinColor = getUserPointerColor(u.uid);

                return (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => {
                      if (isSelected) {
                        setSelectedUid(null);
                        setActiveMarkerInfo(null);
                        setActiveMarkerAnchor(null);
                      } else {
                        setSelectedUid(u.uid);
                      }
                    }}
                    className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#FEF9C3]/75 dark:bg-amber-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono font-bold text-white shrink-0 mt-0.5"
                          style={{ backgroundColor: u.hasPin ? pinColor : '#94A3B8' }}
                          title={u.hasPin ? 'Map pointer color' : 'No pin yet'}
                        >
                          {getInitials(u.displayName)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0F172A] dark:text-white truncate">
                            {u.displayName}
                            {u.username ? (
                              <span className="font-normal text-slate-500 ml-1">
                                @{u.username}
                              </span>
                            ) : null}
                          </p>
                          <div className="mt-1 flex items-center gap-1 text-[11px]">
                            {u.hasPin ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium truncate">
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span className="truncate">{u.actualLabel || 'Recorded location'}</span>
                              </span>
                            ) : (
                              <span className="text-slate-400">
                                {u.record?.permissionStatus === 'denied'
                                  ? 'Location not shared'
                                  : u.record?.permissionStatus === 'dismissed'
                                  ? 'Prompt skipped'
                                  : 'No check-in yet'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <span className="font-mono text-[10px] font-semibold tabular-nums text-slate-500 shrink-0">
                        {u.totalCheckIns > 0 ? `${u.totalCheckIns} pins` : '—'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Map & Selected User Profile */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {/* Map Control Toolbar */}
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                {selectedUser ? (
                  <p className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-2 truncate">
                    <Navigation className="w-3.5 h-3.5 text-[#CA8A04] shrink-0" />
                    <span className="truncate">
                      {selectedUser.displayName} · {visiblePinCount}{' '}
                      {visiblePinCount === 1 ? 'Pointer' : 'Pointers'}
                    </span>
                  </p>
                ) : (
                  <p className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-2 truncate">
                    <MapPin className="w-3.5 h-3.5 text-[#CA8A04] shrink-0" />
                    <span className="truncate">
                      {mapScope === 'all_visits'
                        ? `All Visits Worldwide · ${visiblePinCount} Pointers`
                        : `All Users Worldwide · ${visiblePinCount} Pointers`}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUid(null);
                      setActiveMarkerInfo(null);
                      setActiveMarkerAnchor(null);
                    }}
                    className="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" />
                    All Users Map
                  </button>
                ) : (
                  <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200/80 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => {
                        setMapScope('all_users');
                        setActiveMarkerInfo(null);
                        setActiveMarkerAnchor(null);
                      }}
                      className={`h-7 inline-flex items-center gap-1.5 px-2.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        mapScope === 'all_users'
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] font-bold'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                      }`}
                    >
                      <Users className="w-3 h-3" />
                      Each User
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMapScope('all_visits');
                        setActiveMarkerInfo(null);
                        setActiveMarkerAnchor(null);
                      }}
                      className={`h-7 inline-flex items-center gap-1.5 px-2.5 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        mapScope === 'all_visits'
                          ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] font-bold'
                          : 'text-slate-600 dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white'
                      }`}
                    >
                      {loadingAllVisits ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Layers className="w-3 h-3" />
                      )}
                      All Visits
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowPinLabels((v) => !v)}
                  className={`h-8 inline-flex items-center gap-1.5 px-2.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    showPinLabels
                      ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-slate-700 dark:border-slate-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Tag className="w-3 h-3" />
                  Labels
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setViewPreset('world');
                    setFocusPoint(null);
                    setFitNonce((n) => n + 1);
                  }}
                  className={`h-8 inline-flex items-center gap-1.5 px-2.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    viewPreset === 'world'
                      ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A] dark:border-[#FACC15]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Globe className="w-3 h-3" />
                  World View
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setViewPreset('india');
                    setFocusPoint(null);
                    setFitNonce((n) => n + 1);
                  }}
                  className={`h-8 inline-flex items-center gap-1.5 px-2.5 text-[11px] font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    viewPreset === 'india'
                      ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A] dark:border-[#FACC15]'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Crosshair className="w-3 h-3" />
                  India View
                </button>
              </div>
            </div>

            {/* Global Live Google Map Canvas */}
            <div className="w-full h-[430px] sm:h-[480px] bg-slate-100 dark:bg-slate-950 relative">
              {!MAPS_API_KEY ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <Compass className="w-8 h-8 text-slate-400" />
                  <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                    Google Maps API key not detected
                  </p>
                  <p className="text-xs text-slate-500 max-w-md">
                    Configure <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> to render
                    interactive Google Maps.
                  </p>
                </div>
              ) : (
                <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="en" region="IN">
                  <MapLoadStatusOverlay />
                  <GoogleMap
                    defaultCenter={WORLD_CENTER}
                    defaultZoom={WORLD_DEFAULT_ZOOM}
                    minZoom={2}
                    maxZoom={14}
                    mapId="DEMO_MAP_ID"
                    gestureHandling="greedy"
                    streetViewControl={false}
                    mapTypeControl={false}
                    fullscreenControl={true}
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    style={{ width: '100%', height: '100%' }}
                    onClick={() => {
                      setActiveMarkerInfo(null);
                      setActiveMarkerAnchor(null);
                    }}
                  >
                    <MapViewportAndTrailController
                      points={mapPoints}
                      boundsSignature={boundsSignature}
                      fitNonce={fitNonce}
                      viewPreset={viewPreset}
                      drawTrail={Boolean(selectedUser && singleUserVisitsOnMap.length >= 2)}
                      focusPoint={focusPoint}
                    />

                    {/* Mode A: All Users — Distinct Pointer per User (Actual Location Worldwide) */}
                    {!selectedUser &&
                      mapScope === 'all_users' &&
                      allUsersMarkers.map((u) => {
                        const lat = u.record!.latestLat as number;
                        const lng = u.record!.latestLng as number;
                        const fillColor = getUserPointerColor(u.uid);
                        const isActive = activeMarkerInfo?.id === u.uid;
                        const actualLoc = u.actualLabel || 'Recorded location';
                        return (
                          <InteractiveMapPin
                            key={u.uid}
                            position={{ lat, lng }}
                            zIndex={isActive ? 80 : 20}
                            title={`${u.displayName} — ${actualLoc}`}
                            onSelect={(anchor) => {
                              setActiveMarkerAnchor(anchor);
                              setActiveMarkerInfo({
                                id: u.uid,
                                uid: u.uid,
                                lat,
                                lng,
                                title: u.displayName,
                                subtitle: u.username ? `@${u.username}` : u.email,
                                actualLocation: actualLoc,
                                capturedAt: formatTimestampMs(u.lastCapturedMs),
                              });
                            }}
                            glyph={getInitials(u.displayName)}
                            label={u.username ? `@${u.username}` : u.displayName}
                            showLabel={showPinLabels || isActive}
                            fillColor={fillColor}
                            ringColor="#FFFFFF"
                            textColor="#FFFFFF"
                            emphasized={isActive}
                          />
                        );
                      })}

                    {/* Mode B: All Users + All Recorded Visits Pointers (Actual Location Worldwide) */}
                    {!selectedUser &&
                      mapScope === 'all_visits' &&
                      allVisitsPins.map((pin) => {
                        const isActive = activeMarkerInfo?.id === pin.id;
                        return (
                          <InteractiveMapPin
                            key={pin.id}
                            position={{ lat: pin.lat, lng: pin.lng }}
                            zIndex={isActive ? 90 : pin.isLatest ? 35 : 15}
                            title={`${pin.displayName} — ${pin.actualLabel}`}
                            onSelect={(anchor) => {
                              setActiveMarkerAnchor(anchor);
                              setActiveMarkerInfo({
                                id: pin.id,
                                uid: pin.uid,
                                lat: pin.lat,
                                lng: pin.lng,
                                title: `${pin.displayName} · Check-in #${pin.visitOrder}${
                                  pin.isLatest ? ' (Latest)' : ''
                                }`,
                                subtitle: pin.username ? `@${pin.username}` : pin.email,
                                actualLocation: pin.actualLabel || 'Recorded location',
                                capturedAt: formatTimestampMs(pin.capturedMs),
                              });
                            }}
                            glyph={
                              pin.isLatest
                                ? getInitials(pin.displayName)
                                : String(pin.visitOrder)
                            }
                            label={
                              pin.isLatest
                                ? pin.username
                                  ? `@${pin.username}`
                                  : pin.displayName
                                : `${pin.displayName} #${pin.visitOrder}`
                            }
                            showLabel={(showPinLabels && pin.isLatest) || isActive}
                            fillColor={pin.color}
                            ringColor={pin.isLatest ? '#FACC15' : '#FFFFFF'}
                            textColor="#FFFFFF"
                            emphasized={isActive || pin.isLatest}
                          />
                        );
                      })}

                    {/* Mode C: Selected User's Pointers on General India Map */}
                    {selectedUser &&
                      singleUserVisitsOnMap.map((visit, idx) => {
                        const isLatest = idx === 0;
                        const labelNum = idx + 1;
                        const isActive = activeMarkerInfo?.id === visit.id;
                        const visitActual = formatGeneralLocation({
                          locality: visit.locality,
                          region: visit.region,
                          country: visit.country,
                          formattedAddress: visit.formattedAddress,
                        });
                        return (
                          <InteractiveMapPin
                            key={visit.id}
                            position={{ lat: visit.lat, lng: visit.lng }}
                            zIndex={isActive ? 95 : isLatest ? 60 : 30 - Math.min(idx, 25)}
                            title={`Check-in #${labelNum} — ${visitActual}`}
                            onSelect={(anchor) => {
                              setActiveMarkerAnchor(anchor);
                              setActiveMarkerInfo({
                                id: visit.id,
                                uid: selectedUser.uid,
                                lat: visit.lat,
                                lng: visit.lng,
                                title: `${selectedUser.displayName} · Check-in #${labelNum}${
                                  isLatest ? ' (Latest)' : ''
                                }`,
                                subtitle: selectedUser.username
                                  ? `@${selectedUser.username}`
                                  : selectedUser.email,
                                actualLocation: visitActual,
                                capturedAt: formatTimestampMs(getTimestampMs(visit.capturedAt)),
                              });
                            }}
                            glyph={String(labelNum)}
                            label={isLatest ? 'Latest' : `#${labelNum}`}
                            showLabel={showPinLabels && (isLatest || isActive)}
                            fillColor={isLatest ? '#FACC15' : '#0F172A'}
                            ringColor={isLatest ? '#0F172A' : '#FFFFFF'}
                            textColor={isLatest ? '#0F172A' : '#FACC15'}
                            emphasized={isLatest || isActive}
                          />
                        );
                      })}

                    {activeMarkerInfo && (
                      <InfoWindow
                        anchor={activeMarkerAnchor || undefined}
                        position={
                          activeMarkerAnchor
                            ? undefined
                            : { lat: activeMarkerInfo.lat, lng: activeMarkerInfo.lng }
                        }
                        pixelOffset={activeMarkerAnchor ? undefined : [0, -40]}
                        onCloseClick={() => {
                          setActiveMarkerInfo(null);
                          setActiveMarkerAnchor(null);
                        }}
                      >
                        <div className="p-1 max-w-[240px] text-[#0F172A] space-y-1.5">
                          <div>
                            <p className="text-xs font-bold leading-snug">
                              {activeMarkerInfo.title}
                            </p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {activeMarkerInfo.subtitle}
                            </p>
                          </div>
                          <div className="text-[11px] space-y-1 border-t border-slate-100 pt-1.5">
                            <p>
                              <span className="font-semibold text-slate-500">
                                Actual Location:{' '}
                              </span>
                              <span className="font-semibold">
                                {activeMarkerInfo.actualLocation}
                              </span>
                            </p>
                            {activeMarkerInfo.capturedAt && (
                              <p className="text-[10px] text-slate-500">
                                {activeMarkerInfo.capturedAt}
                              </p>
                            )}
                          </div>
                          {!selectedUser && (
                            <button
                              type="button"
                              onClick={() => setSelectedUid(activeMarkerInfo.uid)}
                              className="w-full mt-1 py-1.5 text-[11px] font-bold bg-[#0F172A] text-[#FACC15] rounded-lg cursor-pointer"
                            >
                              View User Profile
                            </button>
                          )}
                        </div>
                      </InfoWindow>
                    )}
                  </GoogleMap>
                </APIProvider>
              )}
            </div>
          </div>

          {/* Selected User Profile: Actual Location + Entered Location + Check-In History */}
          {selectedUser && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#0F172A] dark:text-white">
                    {selectedUser.displayName}
                    {selectedUser.username ? (
                      <span className="text-xs font-mono font-normal text-slate-500 ml-2">
                        @{selectedUser.username}
                      </span>
                    ) : null}
                  </h3>
                  <p className="text-xs font-mono text-slate-500">{selectedUser.email}</p>
                </div>
              </div>

              {/* Side-by-side Actual Location vs Entered Location */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-lg bg-[#FFFDF7] dark:bg-slate-800/70 border border-[#FDE68A] dark:border-amber-700/50 space-y-1">
                  <p className="text-[11px] font-semibold text-[#CA8A04]">Actual Location</p>
                  {selectedUser.hasPin && selectedUser.record ? (
                    <>
                      <p className="text-sm font-bold text-[#0F172A] dark:text-white leading-snug">
                        {selectedUser.actualLabel || 'Recorded location'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Last updated: {formatTimestampMs(selectedUser.lastCapturedMs)}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-500">No location check-in captured yet.</p>
                  )}
                </div>

                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 space-y-1">
                  <p className="text-[11px] font-semibold text-slate-500">Entered Location</p>
                  <p className="text-sm font-bold text-[#0F172A] dark:text-white">
                    {formatEnteredLocation(selectedUser.enteredCity, selectedUser.enteredState)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Entered by user on login or in profile
                  </p>
                </div>
              </div>

              {/* Recent Check-Ins Timeline */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#CA8A04]" />
                    Recorded Locations ({singleUserVisitsOnMap.length})
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    Click any row to highlight on the map
                  </span>
                </div>

                {historyLoading ? (
                  <div className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-[#CA8A04]" />
                    Loading history...
                  </div>
                ) : singleUserVisitsOnMap.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center bg-slate-50 dark:bg-slate-800/40 rounded-lg">
                    No recorded locations for this user yet.
                  </p>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {singleUserVisitsOnMap.map((visit, idx) => {
                      const visitActual = formatGeneralLocation({
                        locality: visit.locality,
                        region: visit.region,
                        country: visit.country,
                        formattedAddress: visit.formattedAddress,
                      });
                      return (
                        <button
                          key={visit.id}
                          type="button"
                          onClick={() => {
                            setActiveMarkerAnchor(null);
                            setFocusPoint({
                              lat: visit.lat,
                              lng: visit.lng,
                              nonce: Date.now(),
                            });
                            setActiveMarkerInfo({
                              id: visit.id,
                              uid: selectedUser.uid,
                              lat: visit.lat,
                              lng: visit.lng,
                              title: `${selectedUser.displayName} · Check-in #${idx + 1}${
                                idx === 0 ? ' (Latest)' : ''
                              }`,
                              subtitle: selectedUser.username
                                ? `@${selectedUser.username}`
                                : selectedUser.email,
                              actualLocation: visitActual,
                              capturedAt: formatTimestampMs(getTimestampMs(visit.capturedAt)),
                            });
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-[11px] font-bold shrink-0 mt-0.5 ${
                                idx === 0
                                  ? 'bg-[#FACC15] text-[#0F172A]'
                                  : 'bg-[#0F172A] text-[#FACC15]'
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#0F172A] dark:text-white truncate">
                                {visitActual}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {visit.deviceSummary || 'Web Session'}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {formatTimestampMs(getTimestampMs(visit.capturedAt))}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
