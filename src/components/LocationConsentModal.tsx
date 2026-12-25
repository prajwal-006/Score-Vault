import { useEffect, useRef, useState } from 'react';
import { Bell, Check, Loader2, MapPin, Mic } from 'lucide-react';
import {
  classifyLocationError,
  hasAskedLocationThisSession,
  markLocationAskedThisSession,
  recordUserExactLocation,
  recordUserLocationStatusOnly,
  requestBrowserHighAccuracyPosition,
  reverseGeocodeCoordinates,
} from '../lib/locationService';
import {
  getSavedPermissionChoice,
  hasAskedPermissionThisSession,
  markPermissionAskedThisSession,
  queryLocationState,
  queryMicrophoneState,
  queryNotificationState,
  requestMicrophonePermissionDetailed,
  requestNotificationPermission,
  savePermissionChoice,
} from '../lib/permissionsManager';
import { subscribeDeviceToWebPush } from '../lib/pushNotificationService';
import type { UserProfile } from '../types/platform';

interface LocationConsentModalProps {
  uid: string;
  email: string;
  profile: UserProfile | null;
  suppress: boolean;
  voiceInputEnabled?: boolean;
}

type PromptKind = 'location' | 'notifications' | 'microphone';
type PromptPhase = 'prompt' | 'capturing' | 'accepted' | 'blocked';

const PROMPT_TEXT: Record<
  PromptKind,
  {
    ask: string;
    accepted: string;
    ariaLabel: string;
  }
> = {
  location: {
    ask: 'Allow Location & GPS?',
    accepted: 'GPS enabled',
    ariaLabel: 'Location permission notification',
  },
  notifications: {
    ask: 'Allow Notifications?',
    accepted: 'Notifications enabled',
    ariaLabel: 'Notifications permission notification',
  },
  microphone: {
    ask: 'Allow Microphone?',
    accepted: 'Microphone enabled',
    ariaLabel: 'Microphone permission notification',
  },
};

function shortLocationError(kind: string): string {
  switch (kind) {
    case 'denied':
      return 'Location blocked — allow in settings';
    case 'unavailable':
      return 'GPS is off — turn on Location';
    case 'timeout':
      return 'GPS timed out — tap Retry';
    case 'policy_blocked':
      return 'Location blocked by browser';
    case 'unsupported':
      return 'Location not supported';
    default:
      return 'Could not get GPS — retry';
  }
}

function shortMicError(reason: string): string {
  switch (reason) {
    case 'denied':
      return 'Mic blocked — allow in settings';
    case 'not_found':
      return 'No microphone found';
    case 'in_use':
      return 'Microphone is busy';
    case 'dismissed':
      return 'Mic prompt closed — retry';
    case 'policy_blocked':
      return 'Mic blocked by browser';
    case 'unsupported':
      return 'Microphone not supported';
    default:
      return 'Could not open mic — retry';
  }
}

function PermissionIcon({ kind, accepted }: { kind: PromptKind; accepted: boolean }) {
  const cls = `w-3.5 h-3.5 shrink-0 ${accepted ? 'text-emerald-400' : 'text-[#0F172A]'}`;
  if (kind === 'notifications') return <Bell className={cls} />;
  if (kind === 'microphone') return <Mic className={cls} />;
  return <MapPin className={cls} />;
}

/**
 * Simple top notification bar for all browser permissions (Location/GPS, Notifications, Microphone).
 * Calls the real native browser permission API synchronously inside the Allow click handler
 * so the browser's own GPS, Microphone, or Notification prompt always opens cleanly.
 */
export function LocationConsentModal({
  uid,
  email,
  profile,
  suppress,
  voiceInputEnabled = true,
}: LocationConsentModalProps) {
  const [queue, setQueue] = useState<PromptKind[]>([]);
  const [activeKind, setActiveKind] = useState<PromptKind | null>(null);
  const [phase, setPhase] = useState<PromptPhase>('prompt');
  const [statusText, setStatusText] = useState('');
  const advanceTimerRef = useRef<number | null>(null);
  const discoveredForUidRef = useRef<string>('');

  const clearAdvanceTimer = () => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!uid) {
      clearAdvanceTimer();
      discoveredForUidRef.current = '';
      setQueue([]);
      setActiveKind(null);
      setPhase('prompt');
      setStatusText('');
      return;
    }
    if (phase === 'capturing' || phase === 'accepted') return;
    if (suppress) {
      clearAdvanceTimer();
      return;
    }
    if (activeKind || discoveredForUidRef.current === uid) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const pending: PromptKind[] = [];
        let blockedInitialLocation = false;

        const locState = await queryLocationState();
        const savedLoc = getSavedPermissionChoice('location', uid);
        if (locState === 'granted') {
          if (!hasAskedLocationThisSession(uid)) {
            markLocationAskedThisSession(uid);
            void requestBrowserHighAccuracyPosition({ allowNetworkFallback: false })
              .then(async (pos) => {
                const geo = await reverseGeocodeCoordinates(pos.lat, pos.lng, pos.geoHint);
                await recordUserExactLocation({
                  uid,
                  email,
                  profile,
                  lat: pos.lat,
                  lng: pos.lng,
                  accuracyMeters: pos.accuracyMeters,
                  geo,
                  source: pos.source,
                });
              })
              .catch(() => undefined);
          }
        } else if (
          locState === 'prompt' &&
          savedLoc !== 'declined' &&
          !hasAskedLocationThisSession(uid)
        ) {
          pending.push('location');
        } else if (
          locState === 'denied' &&
          savedLoc === 'allowed' &&
          !hasAskedLocationThisSession(uid)
        ) {
          pending.push('location');
          blockedInitialLocation = true;
        }

        const notifState = queryNotificationState();
        if (
          notifState === 'prompt' &&
          getSavedPermissionChoice('notifications', uid) === 'ask_when_needed' &&
          !hasAskedPermissionThisSession('notifications', uid)
        ) {
          pending.push('notifications');
        }

        if (voiceInputEnabled) {
          const micState = await queryMicrophoneState();
          if (
            micState === 'prompt' &&
            getSavedPermissionChoice('microphone', uid) === 'ask_when_needed' &&
            !hasAskedPermissionThisSession('microphone', uid)
          ) {
            pending.push('microphone');
          }
        }

        if (cancelled) return;
        discoveredForUidRef.current = uid;
        if (pending.length === 0) return;

        const [first, ...rest] = pending;
        if (first === 'location' && blockedInitialLocation) {
          setStatusText(shortLocationError('denied'));
          setPhase('blocked');
        } else {
          setStatusText('');
          setPhase('prompt');
        }
        setActiveKind(first);
        setQueue(rest);
      })();
    }, 700);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [uid, email, profile, suppress, voiceInputEnabled, activeKind, phase]);

  const advanceToNext = (delayMs = 250) => {
    clearAdvanceTimer();
    setActiveKind(null);
    setPhase('prompt');
    setStatusText('');
    if (queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    advanceTimerRef.current = window.setTimeout(() => {
      setPhase('prompt');
      setStatusText('');
      setActiveKind(next);
    }, delayMs);
  };

  useEffect(() => {
    if (phase !== 'accepted') return;
    const dismissTimer = window.setTimeout(() => {
      advanceToNext(250);
    }, 1500);
    return () => window.clearTimeout(dismissTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, queue]);

  useEffect(() => {
    return () => clearAdvanceTimer();
  }, []);

  if (!activeKind || !uid || suppress) return null;

  const copy = PROMPT_TEXT[activeKind];

  // CRITICAL: Invoke native browser permission APIs synchronously inside the click gesture
  // with NO preceding await so browsers always show the real GPS/Mic/Notification dialog.
  const handleAllow = async () => {
    setPhase('capturing');
    setStatusText('');

    if (activeKind === 'location') {
      try {
        const pos = await requestBrowserHighAccuracyPosition({ allowNetworkFallback: false });
        savePermissionChoice('location', 'allowed', uid);
        markLocationAskedThisSession(uid);
        setStatusText(
          `${pos.source === 'gps' ? 'GPS' : 'Location'} enabled (±${pos.accuracyMeters}m)`
        );
        setPhase('accepted');

        void (async () => {
          const geo = await reverseGeocodeCoordinates(pos.lat, pos.lng, pos.geoHint);
          await recordUserExactLocation({
            uid,
            email,
            profile,
            lat: pos.lat,
            lng: pos.lng,
            accuracyMeters: pos.accuracyMeters,
            geo,
            source: pos.source,
          });
        })();
      } catch (err) {
        const info = classifyLocationError(err);
        if (info.kind === 'denied') {
          savePermissionChoice('location', 'declined', uid);
        }
        void recordUserLocationStatusOnly({
          uid,
          email,
          profile,
          status: info.kind === 'denied' ? 'denied' : 'unavailable',
        });
        setStatusText(shortLocationError(info.kind));
        setPhase('blocked');
      }
      return;
    }

    if (activeKind === 'notifications') {
      try {
        const notifRes = await requestNotificationPermission(uid, true);
        if (notifRes === 'granted') {
          markPermissionAskedThisSession('notifications', uid);
          setStatusText('Notifications enabled');
          setPhase('accepted');
          void subscribeDeviceToWebPush({ userId: uid, userEmail: email });
        } else if (notifRes === 'denied') {
          setStatusText('Blocked — allow in site settings');
          setPhase('blocked');
        } else {
          setStatusText('Prompt closed — tap Retry');
          setPhase('blocked');
        }
      } catch {
        setStatusText('Could not enable — tap Retry');
        setPhase('blocked');
      }
      return;
    }

    if (activeKind === 'microphone') {
      try {
        const micRes = await requestMicrophonePermissionDetailed(uid);
        if (micRes.state === 'granted') {
          markPermissionAskedThisSession('microphone', uid);
          setStatusText('Microphone enabled');
          setPhase('accepted');
        } else {
          setStatusText(shortMicError(micRes.reason));
          setPhase('blocked');
        }
      } catch {
        setStatusText('Could not open mic — retry');
        setPhase('blocked');
      }
    }
  };

  const handleNo = () => {
    if (activeKind === 'location') {
      savePermissionChoice('location', 'declined', uid);
      markLocationAskedThisSession(uid);
      void recordUserLocationStatusOnly({
        uid,
        email,
        profile,
        status: 'dismissed',
      });
    } else if (activeKind === 'notifications') {
      savePermissionChoice('notifications', 'declined', uid);
      markPermissionAskedThisSession('notifications', uid);
    } else {
      savePermissionChoice('microphone', 'declined', uid);
      markPermissionAskedThisSession('microphone', uid);
    }
    advanceToNext(250);
  };

  const handleSkipBlocked = () => {
    if (activeKind === 'location') {
      markLocationAskedThisSession(uid);
    } else {
      markPermissionAskedThisSession(activeKind, uid);
    }
    advanceToNext(250);
  };

  const label =
    phase === 'accepted'
      ? statusText || copy.accepted
      : phase === 'capturing'
      ? 'Allow in browser…'
      : phase === 'blocked'
      ? statusText || 'Blocked — allow in settings'
      : copy.ask;

  return (
    <div
      className="fixed top-14 sm:top-16 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1rem)] max-w-md pointer-events-none"
      role="status"
      aria-live="polite"
      aria-label={copy.ariaLabel}
    >
      <div className="pointer-events-auto flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[#0F172A]/95 backdrop-blur-md text-white border border-slate-700/80 shadow-xl">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
              phase === 'accepted'
                ? 'bg-emerald-500/20 border border-emerald-400/50'
                : phase === 'capturing'
                ? 'bg-white/10'
                : 'bg-[#FACC15]'
            }`}
          >
            {phase === 'accepted' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 stroke-[3]" />
            ) : phase === 'capturing' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FACC15]" />
            ) : (
              <PermissionIcon kind={activeKind} accepted={false} />
            )}
          </span>
          <span
            className={`text-xs font-semibold leading-snug ${
              phase === 'accepted'
                ? 'text-emerald-200'
                : phase === 'blocked'
                ? 'text-amber-200'
                : 'text-white'
            }`}
          >
            {label}
          </span>
        </div>

        {phase !== 'accepted' && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={phase === 'capturing'}
              onClick={phase === 'blocked' ? handleSkipBlocked : handleNo}
              className="px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {phase === 'blocked' ? 'Skip' : 'No'}
            </button>
            <button
              type="button"
              disabled={phase === 'capturing'}
              onClick={() => void handleAllow()}
              className="px-3 py-1 text-[11px] font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {phase === 'blocked' ? 'Retry' : 'Allow'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
