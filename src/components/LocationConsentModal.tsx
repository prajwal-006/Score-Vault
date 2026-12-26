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
  PERMISSION_PROMPT_EVENT,
  getSavedPermissionChoice,
  hasAskedPermissionThisSession,
  markPermissionAskedThisSession,
  queryLocationState,
  queryNotificationState,
  requestMicrophonePermissionDetailed,
  requestNotificationPermission,
  savePermissionChoice,
  type PromptablePermissionKey,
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

type PromptKind = PromptablePermissionKey;
type PromptPhase = 'prompt' | 'capturing' | 'accepted' | 'blocked';

const PROMPT_TEXT: Record<
  PromptKind,
  {
    ask: string;
    reason: string;
    accepted: string;
    ariaLabel: string;
  }
> = {
  location: {
    ask: 'Allow Location?',
    reason: 'Needed to verify your exam region.',
    accepted: 'Location allowed',
    ariaLabel: 'Location permission request',
  },
  notifications: {
    ask: 'Allow Notifications?',
    reason: 'Get study reminders and exam updates.',
    accepted: 'Notifications allowed',
    ariaLabel: 'Notifications permission request',
  },
  microphone: {
    ask: 'Allow Microphone?',
    reason: 'Needed for voice input.',
    accepted: 'Microphone allowed',
    ariaLabel: 'Microphone permission request',
  },
};

function shortLocationError(kind: string): string {
  switch (kind) {
    case 'denied':
      return "Blocked in browser settings. Enable there or choose Don't allow.";
    case 'unavailable':
      return 'GPS is off. Turn on Location and tap Allow again.';
    case 'timeout':
      return 'Location timed out. Tap Allow to try again.';
    case 'policy_blocked':
      return "Blocked by this browser window. Choose Don't allow to continue.";
    case 'unsupported':
      return "Location is not supported here. Choose Don't allow to continue.";
    default:
      return 'Could not get location. Tap Allow to try again.';
  }
}

function shortMicError(reason: string): string {
  switch (reason) {
    case 'denied':
      return "Blocked in browser settings. Enable there or choose Don't allow.";
    case 'not_found':
      return "No microphone found. Choose Don't allow to continue.";
    case 'in_use':
      return 'Microphone is busy. Close other apps and tap Allow again.';
    case 'dismissed':
      return 'Prompt closed. Tap Allow to try again.';
    case 'policy_blocked':
      return "Blocked by this browser window. Choose Don't allow to continue.";
    case 'unsupported':
      return "Microphone is not supported here. Choose Don't allow to continue.";
    default:
      return 'Could not open microphone. Tap Allow to try again.';
  }
}

function PermissionIcon({ kind, phase }: { kind: PromptKind; phase: PromptPhase }) {
  const cls = `w-4 h-4 shrink-0 ${
    phase === 'accepted'
      ? 'text-emerald-600 dark:text-emerald-400'
      : 'text-[#0F172A]'
  }`;
  if (kind === 'notifications') return <Bell className={cls} />;
  if (kind === 'microphone') return <Mic className={cls} />;
  return <MapPin className={cls} />;
}

/**
 * Mandatory top-left corner permission dialog for essential browser permissions.
 * - Anchored in the top-left corner.
 * - No close (X) icon and no Skip button — users must choose Allow or Don't allow.
 * - Clicking outside or pressing Escape cannot dismiss or bypass it.
 * - Only asks when genuinely necessary (and on demand between tasks).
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
  const [attentionPulse, setAttentionPulse] = useState(false);

  const advanceTimerRef = useRef<number | null>(null);
  const pulseTimerRef = useRef<number | null>(null);
  const discoveredForUidRef = useRef<string>('');
  const allowBtnRef = useRef<HTMLButtonElement | null>(null);

  const isVisible = Boolean(activeKind && uid && !suppress);

  const clearAdvanceTimer = () => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };

  const triggerAttentionPulse = () => {
    setAttentionPulse(true);
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    pulseTimerRef.current = window.setTimeout(() => {
      setAttentionPulse(false);
      pulseTimerRef.current = null;
    }, 320);
    allowBtnRef.current?.focus();
  };

  // Discover only genuinely necessary undecided permissions (location & notifications).
  // Microphone is requested on demand when a voice task actually needs it.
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
    }, 650);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [uid, email, profile, suppress, activeKind, phase]);

  // Listen for on-demand permission requests between/during tasks.
  useEffect(() => {
    if (!uid) return;
    const onRequestPermission = (ev: Event) => {
      const custom = ev as CustomEvent<{ kind?: PromptKind }>;
      const kind = custom.detail?.kind;
      if (!kind) return;
      if (kind === 'microphone' && !voiceInputEnabled) return;

      setActiveKind((current) => {
        if (!current) {
          setPhase('prompt');
          setStatusText('');
          return kind;
        }
        if (current !== kind) {
          setQueue((prev) => (prev.includes(kind) ? prev : [...prev, kind]));
        }
        return current;
      });
    };

    window.addEventListener(PERMISSION_PROMPT_EVENT, onRequestPermission);
    return () => window.removeEventListener(PERMISSION_PROMPT_EVENT, onRequestPermission);
  }, [uid, voiceInputEnabled]);

  // Lock page scroll & block Escape key while the mandatory prompt is open.
  useEffect(() => {
    if (!isVisible) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        triggerAttentionPulse();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isVisible]);

  const advanceToNext = () => {
    clearAdvanceTimer();
    setActiveKind(null);
    setPhase('prompt');
    setStatusText('');
  };

  useEffect(() => {
    if (phase !== 'accepted') return;
    const dismissTimer = window.setTimeout(() => {
      advanceToNext();
    }, 1100);
    return () => window.clearTimeout(dismissTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Show the next queued permission cleanly once no prompt is active and no test is running.
  useEffect(() => {
    if (suppress || activeKind || phase !== 'prompt' || queue.length === 0) return;
    clearAdvanceTimer();
    advanceTimerRef.current = window.setTimeout(() => {
      setQueue((prev) => {
        if (prev.length === 0) return prev;
        const [next, ...rest] = prev;
        setPhase('prompt');
        setStatusText('');
        setActiveKind(next);
        return rest;
      });
    }, 240);
    return () => clearAdvanceTimer();
  }, [suppress, activeKind, phase, queue.length]);

  useEffect(() => {
    return () => {
      clearAdvanceTimer();
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  if (!isVisible || !activeKind) return null;

  const copy = PROMPT_TEXT[activeKind];

  // CRITICAL: Invoke native browser permission APIs synchronously inside the click gesture
  // with NO preceding await so browsers always open the real GPS/Mic/Notification dialog.
  const handleAllow = async () => {
    setPhase('capturing');
    setStatusText('');

    if (activeKind === 'location') {
      try {
        const pos = await requestBrowserHighAccuracyPosition({ allowNetworkFallback: false });
        savePermissionChoice('location', 'allowed', uid);
        markLocationAskedThisSession(uid);
        setStatusText(
          `${pos.source === 'gps' ? 'GPS' : 'Location'} allowed (±${pos.accuracyMeters}m)`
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
          setStatusText('Notifications allowed');
          setPhase('accepted');
          void subscribeDeviceToWebPush({ userId: uid, userEmail: email });
        } else if (notifRes === 'denied') {
          setStatusText("Blocked in browser settings. Enable there or choose Don't allow.");
          setPhase('blocked');
        } else {
          setStatusText('Prompt closed. Tap Allow to try again.');
          setPhase('blocked');
        }
      } catch {
        setStatusText('Could not enable. Tap Allow to try again.');
        setPhase('blocked');
      }
      return;
    }

    if (activeKind === 'microphone') {
      try {
        const micRes = await requestMicrophonePermissionDetailed(uid);
        if (micRes.state === 'granted') {
          markPermissionAskedThisSession('microphone', uid);
          setStatusText('Microphone allowed');
          setPhase('accepted');
        } else {
          setStatusText(shortMicError(micRes.reason));
          setPhase('blocked');
        }
      } catch {
        setStatusText('Could not open microphone. Tap Allow to try again.');
        setPhase('blocked');
      }
    }
  };

  const handleDontAllow = () => {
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
    advanceToNext();
  };

  const messageText =
    phase === 'accepted'
      ? statusText || copy.accepted
      : phase === 'capturing'
      ? 'Please respond in your browser prompt…'
      : phase === 'blocked'
      ? statusText || "Blocked in browser settings. Enable there or choose Don't allow."
      : copy.reason;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-start p-3 sm:p-4 bg-slate-950/45 backdrop-blur-[2px] touch-none select-none"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        triggerAttentionPulse();
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
      }}
      role="alertdialog"
      aria-modal="true"
      aria-label={copy.ariaLabel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[330px] rounded-2xl bg-white dark:bg-slate-900 border shadow-2xl p-4 space-y-3.5 transition-all duration-150 ${
          attentionPulse
            ? 'scale-[1.02] border-[#FACC15] ring-2 ring-[#FACC15]/70'
            : 'border-slate-200 dark:border-slate-700'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              phase === 'accepted'
                ? 'bg-emerald-100 dark:bg-emerald-500/20'
                : phase === 'capturing'
                ? 'bg-slate-100 dark:bg-slate-800'
                : 'bg-[#FACC15]'
            }`}
          >
            {phase === 'accepted' ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 stroke-[3]" />
            ) : phase === 'capturing' ? (
              <Loader2 className="w-4 h-4 animate-spin text-slate-700 dark:text-[#FACC15]" />
            ) : (
              <PermissionIcon kind={activeKind} phase={phase} />
            )}
          </div>

          <div className="min-w-0 space-y-0.5 pt-0.5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
              {phase === 'accepted' ? statusText || copy.accepted : copy.ask}
            </h2>
            {phase !== 'accepted' && (
              <p
                className={`text-xs leading-relaxed ${
                  phase === 'blocked'
                    ? 'text-amber-700 dark:text-amber-300 font-medium'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {messageText}
              </p>
            )}
          </div>
        </div>

        {phase !== 'accepted' && (
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              disabled={phase === 'capturing'}
              onClick={handleDontAllow}
              className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              Don't allow
            </button>
            <button
              ref={allowBtnRef}
              type="button"
              disabled={phase === 'capturing'}
              onClick={() => void handleAllow()}
              className="h-9 px-3 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-bold disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              Allow
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
