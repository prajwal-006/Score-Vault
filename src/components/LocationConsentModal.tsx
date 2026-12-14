import { useEffect, useRef, useState } from 'react';
import { Bell, Check, Loader2, MapPin, Mic } from 'lucide-react';
import {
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
  queryMicrophoneState,
  queryNotificationState,
  requestMicrophonePermission,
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

const PROMPT_COPY: Record<
  PromptKind,
  {
    askingText: string;
    blockedText: string;
    unavailableText: string;
    ariaLabel: string;
  }
> = {
  location: {
    askingText: 'Score Vault is asking for your location',
    blockedText: 'Location blocked by browser — allow it & retry',
    unavailableText: 'Unable to detect location — please retry',
    ariaLabel: 'Location permission request',
  },
  notifications: {
    askingText: 'Score Vault is asking for notifications',
    blockedText: 'Notifications blocked by browser — allow in site settings',
    unavailableText: 'Could not enable notifications — please retry',
    ariaLabel: 'Notifications permission request',
  },
  microphone: {
    askingText: 'Score Vault is asking for microphone access',
    blockedText: 'Microphone blocked by browser — allow in site settings',
    unavailableText: 'Could not access microphone — please retry',
    ariaLabel: 'Microphone permission request',
  },
};

function PromptIcon({ kind, accepted }: { kind: PromptKind; accepted: boolean }) {
  const cls = `w-4 h-4 shrink-0 ${accepted ? 'text-emerald-400' : 'text-[#FACC15]'}`;
  if (kind === 'notifications') return <Bell className={cls} />;
  if (kind === 'microphone') return <Mic className={cls} />;
  return <MapPin className={cls} />;
}

/**
 * Compact one-line permission bar that asks each required website permission
 * separately, one at a time ("Score Vault is asking for ... — Yes / No"):
 * 1) Live Location (asked once per fresh browser session; actual location is hidden from learners)
 * 2) Notifications (only if not yet answered)
 * 3) Microphone (only if voice input is enabled and not yet answered)
 *
 * Entered location is only collected during registration (not prompted after login).
 * Once accepted by the system, shows a small green tick mark directly after the
 * notification in the exact same bar before moving cleanly to the next permission.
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
  const [blockedHint, setBlockedHint] = useState('');
  const advanceTimerRef = useRef<number | null>(null);

  const clearAdvanceTimer = () => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };

  // Discover pending permissions for this user and ask them separately in order
  useEffect(() => {
    if (!uid) {
      clearAdvanceTimer();
      setQueue([]);
      setActiveKind(null);
      setPhase('prompt');
      return;
    }
    // Never interrupt an active capture or in-place accepted tick mark
    if (phase === 'capturing' || phase === 'accepted') {
      return;
    }
    if (suppress) {
      clearAdvanceTimer();
      setActiveKind(null);
      return;
    }
    if (activeKind) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        const pending: PromptKind[] = [];

        if (!hasAskedLocationThisSession(uid)) {
          pending.push('location');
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

        if (cancelled || pending.length === 0) return;
        const [first, ...rest] = pending;
        setPhase('prompt');
        setBlockedHint('');
        setActiveKind(first);
        setQueue(rest);
      })();
    }, 700);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [uid, suppress, voiceInputEnabled, activeKind, phase]);

  // Move to the next separate permission after a brief pause
  const advanceToNext = (delayMs = 350) => {
    clearAdvanceTimer();
    setActiveKind(null);
    setPhase('prompt');
    setBlockedHint('');
    if (queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    advanceTimerRef.current = window.setTimeout(() => {
      setPhase('prompt');
      setBlockedHint('');
      setActiveKind(next);
    }, delayMs);
  };

  // Auto-advance after showing the in-place green tick mark
  useEffect(() => {
    if (phase !== 'accepted') return;
    const dismissTimer = window.setTimeout(() => {
      advanceToNext(350);
    }, 1800);
    return () => window.clearTimeout(dismissTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, queue]);

  useEffect(() => {
    return () => clearAdvanceTimer();
  }, []);

  if (!activeKind || !uid) return null;

  const copy = PROMPT_COPY[activeKind];

  const handleYes = async () => {
    setPhase('capturing');
    setBlockedHint('');

    if (activeKind === 'location') {
      try {
        const pos = await requestBrowserHighAccuracyPosition();
        savePermissionChoice('location', 'allowed', uid);
        markLocationAskedThisSession(uid);
        setPhase('accepted');

        // Reverse-geocode and record in background so confirmation tick appears instantaneously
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
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? Number((err as { code?: number }).code)
            : 0;
        const status: 'denied' | 'unavailable' = code === 1 ? 'denied' : 'unavailable';

        if (code === 1) {
          savePermissionChoice('location', 'declined', uid);
        }
        void recordUserLocationStatusOnly({
          uid,
          email,
          profile,
          status,
        });

        setBlockedHint(code === 1 ? copy.blockedText : copy.unavailableText);
        setPhase('blocked');
      }
      return;
    }

    if (activeKind === 'notifications') {
      try {
        // Request native notification permission directly inside the user click gesture first!
        const notifRes = await requestNotificationPermission(uid, true);
        if (notifRes === 'granted') {
          markPermissionAskedThisSession('notifications', uid);
          setPhase('accepted');
          // Sync background Web Push without blocking or hanging the UI
          void subscribeDeviceToWebPush({ userId: uid, userEmail: email });
        } else if (notifRes === 'denied') {
          setBlockedHint(copy.blockedText);
          setPhase('blocked');
        } else {
          setBlockedHint(copy.unavailableText);
          setPhase('blocked');
        }
      } catch {
        setBlockedHint(copy.unavailableText);
        setPhase('blocked');
      }
      return;
    }

    if (activeKind === 'microphone') {
      try {
        const micRes = await requestMicrophonePermission(uid);
        if (micRes === 'granted') {
          markPermissionAskedThisSession('microphone', uid);
          setPhase('accepted');
        } else if (micRes === 'denied') {
          setBlockedHint(copy.blockedText);
          setPhase('blocked');
        } else {
          setBlockedHint(copy.unavailableText);
          setPhase('blocked');
        }
      } catch {
        setBlockedHint(copy.unavailableText);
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
    } else if (activeKind === 'microphone') {
      savePermissionChoice('microphone', 'declined', uid);
      markPermissionAskedThisSession('microphone', uid);
    }
    advanceToNext(350);
  };

  const handleDismissBlocked = () => {
    if (activeKind === 'location') {
      markLocationAskedThisSession(uid);
    } else {
      markPermissionAskedThisSession(activeKind, uid);
    }
    advanceToNext(350);
  };

  return (
    <div
      className="fixed top-16 sm:top-[4.25rem] left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-lg pointer-events-none"
      role="dialog"
      aria-label={copy.ariaLabel}
    >
      <div className="pointer-events-auto flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#0F172A] text-white border border-slate-700/90 shadow-xl">
        <div className="flex items-center gap-2 min-w-0">
          <PromptIcon kind={activeKind} accepted={phase === 'accepted'} />
          <p className="text-xs sm:text-[13px] font-medium truncate">
            {phase === 'blocked' ? blockedHint || copy.blockedText : copy.askingText}
          </p>
          {phase === 'accepted' && (
            <span
              className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-emerald-400 shrink-0"
              aria-label="Permission accepted"
              title="Accepted"
            >
              <Check className="w-3 h-3 stroke-[3]" />
            </span>
          )}
        </div>

        {phase !== 'accepted' && (
          <div className="flex items-center gap-1.5 shrink-0">
            {phase === 'blocked' ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleYes()}
                  className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Allow
                </button>
                <button
                  type="button"
                  onClick={handleDismissBlocked}
                  className="px-3 py-1 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Do not allow
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={phase === 'capturing'}
                  onClick={() => void handleYes()}
                  className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {phase === 'capturing' && <Loader2 className="w-3 h-3 animate-spin" />}
                  Allow
                </button>
                <button
                  type="button"
                  disabled={phase === 'capturing'}
                  onClick={handleNo}
                  className="px-3 py-1 text-xs font-semibold text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Do not allow
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
