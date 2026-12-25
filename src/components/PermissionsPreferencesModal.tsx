import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  ClipboardCopy,
  HelpCircle,
  Lock,
  MapPin,
  Maximize2,
  Mic,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  classifyLocationError,
  markLocationAskedThisSession,
  recordUserExactLocation,
  recordUserLocationStatusOnly,
  requestBrowserHighAccuracyPosition,
  reverseGeocodeCoordinates,
} from '../lib/locationService';
import {
  PERMISSION_POLICIES,
  getAllSavedPermissionChoices,
  queryAllPermissionStates,
  requestFullscreenActivation,
  requestMicrophonePermissionDetailed,
  requestNotificationPermission,
  savePermissionChoice,
  verifyClipboardPermission,
  type DevicePermissionKey,
  type PermissionRuntimeState,
  type SavedPermissionChoice,
} from '../lib/permissionsManager';
import {
  subscribeDeviceToWebPush,
  unsubscribeDeviceFromWebPush,
} from '../lib/pushNotificationService';
import type { UserProfile } from '../types/platform';

interface PermissionsPreferencesModalProps {
  open: boolean;
  voiceInputEnabled: boolean;
  userId?: string | null;
  userEmail?: string | null;
  profile?: UserProfile | null;
  onClose: () => void;
}

const STATUS_META: Record<
  PermissionRuntimeState,
  { label: string; badgeCls: string }
> = {
  granted: {
    label: 'Active',
    badgeCls: 'text-emerald-700 dark:text-emerald-400',
  },
  prompt: {
    label: 'Not Set',
    badgeCls: 'text-amber-700 dark:text-[#FACC15]',
  },
  denied: {
    label: 'Blocked in Browser',
    badgeCls: 'text-rose-600 dark:text-rose-400',
  },
  on_demand: {
    label: 'Ready',
    badgeCls: 'text-slate-600 dark:text-slate-400',
  },
  unsupported: {
    label: 'Unavailable',
    badgeCls: 'text-slate-400',
  },
};

function PermissionIcon({ permKey }: { permKey: DevicePermissionKey }) {
  switch (permKey) {
    case 'location':
      return <MapPin className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
    case 'microphone':
      return <Mic className="w-4 h-4 text-[#0F172A] dark:text-[#FACC15]" />;
    case 'notifications':
      return <Bell className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />;
    case 'fullscreen':
      return <Maximize2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />;
    case 'clipboard':
      return <ClipboardCopy className="w-4 h-4 text-slate-600 dark:text-slate-300" />;
  }
}

export function PermissionsPreferencesModal({
  open,
  voiceInputEnabled,
  userId,
  userEmail,
  profile,
  onClose,
}: PermissionsPreferencesModalProps) {
  const [states, setStates] = useState<Record<DevicePermissionKey, PermissionRuntimeState>>({
    location: 'prompt',
    notifications: 'prompt',
    microphone: 'prompt',
    fullscreen: 'on_demand',
    clipboard: 'on_demand',
  });
  const [savedChoices, setSavedChoices] = useState<
    Record<DevicePermissionKey, SavedPermissionChoice>
  >(() => getAllSavedPermissionChoices(userId));
  const [busyKey, setBusyKey] = useState<DevicePermissionKey | null>(null);
  const [helperMsg, setHelperMsg] = useState<{
    title?: string;
    text: string;
    steps?: string[];
    tone: 'success' | 'warn';
  } | null>(null);

  const refreshStates = useCallback(async () => {
    const next = await queryAllPermissionStates();
    setStates(next);
    setSavedChoices(getAllSavedPermissionChoices(userId));
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    setHelperMsg(null);
    void refreshStates();

    // Auto-update statuses when the user changes Location/Microphone in browser address-bar settings
    const cleanups: Array<() => void> = [];
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      for (const name of ['geolocation', 'microphone'] as const) {
        void navigator.permissions
          .query({ name: name as PermissionName })
          .then((status) => {
            const onChange = () => {
              void refreshStates();
            };
            status.addEventListener('change', onChange);
            cleanups.push(() => status.removeEventListener('change', onChange));
          })
          .catch(() => undefined);
      }
    }
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [open, refreshStates]);

  if (!open) return null;

  const handleYesChoice = async (key: DevicePermissionKey) => {
    setBusyKey(key);
    setHelperMsg(null);
    try {
      if (key === 'location') {
        try {
          const pos = await requestBrowserHighAccuracyPosition({ allowNetworkFallback: false });
          savePermissionChoice('location', 'allowed', userId);
          setStates((prev) => ({ ...prev, location: 'granted' }));
          setSavedChoices(getAllSavedPermissionChoices(userId));
          if (userId) {
            markLocationAskedThisSession(userId);
            void (async () => {
              const geo = await reverseGeocodeCoordinates(pos.lat, pos.lng, pos.geoHint);
              await recordUserExactLocation({
                uid: userId,
                email: userEmail || '',
                profile: profile || null,
                lat: pos.lat,
                lng: pos.lng,
                accuracyMeters: pos.accuracyMeters,
                geo,
                source: pos.source,
              });
            })();
          }
          const sourceLabel = pos.source === 'gps' ? 'GPS Location' : 'Browser Location';
          setHelperMsg({
            title: `${sourceLabel} enabled`,
            text: `Verified live accuracy: ±${pos.accuracyMeters}m.`,
            tone: 'success',
          });
        } catch (err) {
          const info = classifyLocationError(err);
          const nextStates = await queryAllPermissionStates();
          setStates(nextStates);
          if (info.kind === 'denied' || nextStates.location === 'denied') {
            savePermissionChoice('location', 'declined', userId);
            setSavedChoices(getAllSavedPermissionChoices(userId));
          }
          setHelperMsg({
            title: info.title,
            text: info.message,
            steps: info.steps,
            tone: 'warn',
          });
        }
      } else if (key === 'notifications') {
        // Trigger native browser permission prompt directly inside click gesture first
        const notifRes = await requestNotificationPermission(userId, true);
        setStates((prev) => ({ ...prev, notifications: notifRes }));
        setSavedChoices(getAllSavedPermissionChoices(userId));
        if (notifRes === 'granted') {
          setHelperMsg({
            title: 'Notifications enabled',
            text: 'You will now receive study reminders and mock exam alerts.',
            tone: 'success',
          });
          void subscribeDeviceToWebPush({ userId, userEmail });
        } else if (notifRes === 'denied') {
          setHelperMsg({
            title: 'Notifications blocked',
            text: 'Your browser blocked Notifications for Score Vault.',
            steps: [
              'Click the lock or site-settings icon in your address bar.',
              'Set Notifications to Allow.',
              'Click Retry.',
            ],
            tone: 'warn',
          });
        } else {
          setHelperMsg({
            title: 'Notification prompt closed',
            text: 'You closed the prompt before choosing Allow. Click Allow Notifications to try again.',
            tone: 'warn',
          });
        }
      } else if (key === 'microphone') {
        const res = await requestMicrophonePermissionDetailed(userId);
        setStates((prev) => ({ ...prev, microphone: res.state }));
        setSavedChoices(getAllSavedPermissionChoices(userId));
        if (res.state === 'granted') {
          setHelperMsg({
            title: res.title,
            text: res.message,
            tone: 'success',
          });
        } else {
          setHelperMsg({
            title: res.title,
            text: res.message,
            steps: res.steps,
            tone: 'warn',
          });
        }
      } else if (key === 'fullscreen') {
        const res = await requestFullscreenActivation(userId);
        const nextStates = await queryAllPermissionStates();
        setStates(nextStates);
        setSavedChoices(getAllSavedPermissionChoices(userId));
        setHelperMsg({
          text: res.message,
          tone: res.ok ? 'success' : 'warn',
        });
      } else if (key === 'clipboard') {
        const res = await verifyClipboardPermission(userId);
        const nextStates = await queryAllPermissionStates();
        setStates(nextStates);
        setSavedChoices(getAllSavedPermissionChoices(userId));
        setHelperMsg({
          text: res.message,
          tone: res.ok ? 'success' : 'warn',
        });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleNoChoice = (key: DevicePermissionKey) => {
    savePermissionChoice(key, 'declined', userId);
    setSavedChoices(getAllSavedPermissionChoices(userId));
    if (key === 'notifications') {
      void unsubscribeDeviceFromWebPush(userId);
    } else if (key === 'location' && userId) {
      markLocationAskedThisSession(userId);
      void recordUserLocationStatusOnly({
        uid: userId,
        email: userEmail || '',
        profile: profile || null,
        status: 'dismissed',
      });
    } else if (key === 'fullscreen' && typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
    setHelperMsg({
      text: 'Preference saved as Off — Score Vault will not ask for this permission automatically.',
      tone: 'success',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Browser Permissions"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-6 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">Browser Permissions</h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Activate or turn off each device permission directly
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close permissions center"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/50 bg-[#FEFCE8] dark:bg-amber-950/30 p-4 flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300">
            <CheckCircle2 className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-[#0F172A] dark:text-white">
                Direct Activation Control
              </p>
              <p className="leading-relaxed">
                Click <strong>Allow</strong> on any item to trigger and verify the real browser
                permission immediately, or <strong>Off</strong> to disable it.
              </p>
            </div>
          </div>

          {helperMsg && (
            <div
              className={`rounded-xl border p-3.5 text-xs space-y-1.5 ${
                helperMsg.tone === 'success'
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200'
                  : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200'
              }`}
            >
              {helperMsg.title && <p className="font-bold">{helperMsg.title}</p>}
              <p className="font-medium leading-relaxed">{helperMsg.text}</p>
              {helperMsg.steps && helperMsg.steps.length > 0 && (
                <ol className="list-decimal list-inside space-y-0.5 text-[11px] opacity-90 pt-0.5">
                  {helperMsg.steps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {/* Structured Permission Rows */}
          <div className="space-y-3">
            {PERMISSION_POLICIES.map((policy) => {
              const runtime = states[policy.key];
              const saved = savedChoices[policy.key];
              const meta = STATUS_META[runtime];
              const disabledBySite = policy.key === 'microphone' && !voiceInputEnabled;
              const isYesActive =
                runtime === 'granted' ||
                ((policy.key === 'fullscreen' || policy.key === 'clipboard') &&
                  saved === 'allowed');
              const isNoActive = saved === 'declined' && !isYesActive;

              return (
                <div
                  key={policy.key}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                        <PermissionIcon permKey={policy.key} />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                            {policy.title}
                          </h3>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              disabledBySite
                                ? 'text-slate-400'
                                : isYesActive
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : isNoActive
                                ? 'text-slate-500 dark:text-slate-400'
                                : meta.badgeCls
                            }`}
                          >
                            {disabledBySite
                              ? 'Disabled by Admin'
                              : isYesActive
                              ? 'Active'
                              : isNoActive
                              ? 'Off'
                              : meta.label}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {policy.purpose}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {!disabledBySite && runtime !== 'unsupported' && (
                        <>
                          <button
                            type="button"
                            disabled={busyKey === policy.key}
                            onClick={() => void handleYesChoice(policy.key)}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap transition-colors disabled:opacity-60 ${
                              isYesActive
                                ? 'bg-emerald-600 text-white'
                                : 'text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308]'
                            }`}
                          >
                            {isYesActive && <Check className="w-3 h-3 stroke-[3]" />}
                            {busyKey === policy.key
                              ? policy.key === 'location'
                                ? 'Checking GPS…'
                                : 'Opening prompt…'
                              : runtime === 'denied'
                              ? policy.key === 'location'
                                ? 'Retry GPS'
                                : policy.key === 'microphone'
                                ? 'Retry Mic'
                                : 'Retry'
                              : isYesActive
                              ? 'Active'
                              : policy.key === 'location'
                              ? 'Enable GPS'
                              : policy.key === 'microphone'
                              ? 'Allow Mic'
                              : policy.key === 'notifications'
                              ? 'Allow Alerts'
                              : 'Allow'}
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === policy.key}
                            onClick={() => handleNoChoice(policy.key)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap transition-colors disabled:opacity-60 ${
                              isNoActive
                                ? 'bg-[#0F172A] text-white dark:bg-slate-700'
                                : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            Off
                          </button>
                        </>
                      )}
                      {runtime === 'denied' && (
                        <span
                          title="Unlock in address bar lock icon"
                          className="inline-flex items-center text-rose-500 dark:text-rose-400"
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <p>
                      <strong className="text-slate-700 dark:text-slate-300">When requested:</strong>{' '}
                      {policy.whenRequested}
                    </p>
                    <p>
                      <strong className="text-slate-700 dark:text-slate-300">Privacy safeguard:</strong>{' '}
                      {policy.privacyNote}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <HelpCircle className="w-3.5 h-3.5" />
              Changed a setting in your browser? Tap Refresh Status.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void refreshStates()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh Status
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
