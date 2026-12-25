export type DevicePermissionKey =
  | 'location'
  | 'notifications'
  | 'microphone'
  | 'fullscreen'
  | 'clipboard';

export type PromptablePermissionKey = 'location' | 'notifications' | 'microphone';

export const PERMISSION_PROMPT_EVENT = 'scorevault:request-permission';

export function triggerPermissionPrompt(kind: PromptablePermissionKey): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PERMISSION_PROMPT_EVENT, { detail: { kind } }));
}

export type PermissionRuntimeState =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'on_demand'
  | 'unsupported';

export type SavedPermissionChoice = 'allowed' | 'declined' | 'ask_when_needed';

export interface PermissionPolicyDescriptor {
  key: DevicePermissionKey;
  title: string;
  purpose: string;
  whenRequested: string;
  privacyNote: string;
}

export const PERMISSION_POLICIES: PermissionPolicyDescriptor[] = [
  {
    key: 'location',
    title: 'Location & GPS',
    purpose: 'Verify your regional exam session using your device GPS & browser location.',
    whenRequested: 'Opens your browser Location/GPS prompt when you tap Allow & Enable GPS.',
    privacyNote: 'Your exact GPS coordinates are never shown publicly to other learners.',
  },
  {
    key: 'notifications',
    title: 'Notifications',
    purpose: 'Receive study reminders, mock test schedules, and important exam updates.',
    whenRequested: 'Opens your browser Notification prompt when you tap Allow Notifications.',
    privacyNote: 'Zero spam. Turn off anytime.',
  },
  {
    key: 'microphone',
    title: 'Microphone (Voice Input)',
    purpose: 'Speak your questions instead of typing in Support.',
    whenRequested: 'Opens your browser Microphone prompt when you tap Allow Microphone.',
    privacyNote: 'Your microphone turns off immediately after permission check or voice input.',
  },
  {
    key: 'fullscreen',
    title: 'Distraction-Free Fullscreen',
    purpose: 'Simulates real CBT test centers during timed mock exams.',
    whenRequested: 'Activates immediately when enabled here or inside a mock test.',
    privacyNote: 'Press Esc at any moment to exit fullscreen immediately.',
  },
  {
    key: 'clipboard',
    title: 'One-Tap Copy (Clipboard)',
    purpose: 'Copy your referral link, coupon codes, or study explanations in one tap.',
    whenRequested: 'Verified immediately when enabled and used only on Copy buttons.',
    privacyNote: 'Score Vault never reads your clipboard in the background.',
  },
];

const MIC_PREPROMPT_KEY = 'scorevault_mic_preprompt_ack_v1';
const PERM_CHOICES_PREFIX = 'scorevault_perm_choices_v2:';
const PERM_SESSION_PREFIX = 'sv_perm_asked_session_v1:';

export function hasAskedPermissionThisSession(
  key: DevicePermissionKey,
  uid?: string | null
): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const scope = uid || 'guest';
    return window.sessionStorage.getItem(`${PERM_SESSION_PREFIX}${scope}:${key}`) === '1';
  } catch {
    return false;
  }
}

export function markPermissionAskedThisSession(
  key: DevicePermissionKey,
  uid?: string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    const scope = uid || 'guest';
    window.sessionStorage.setItem(`${PERM_SESSION_PREFIX}${scope}:${key}`, '1');
  } catch {
    // Ignore storage quota errors
  }
}

function readChoiceMap(
  storageKey: string
): Partial<Record<DevicePermissionKey, SavedPermissionChoice>> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<DevicePermissionKey, SavedPermissionChoice>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getSavedPermissionChoice(
  key: DevicePermissionKey,
  uid?: string | null
): SavedPermissionChoice {
  try {
    if (uid) {
      const userMap = readChoiceMap(`${PERM_CHOICES_PREFIX}${uid}`);
      if (userMap[key]) return userMap[key]!;
    }
    const guestMap = readChoiceMap(`${PERM_CHOICES_PREFIX}guest`);
    if (guestMap[key]) return guestMap[key]!;
    if (key === 'microphone' && window.localStorage.getItem(MIC_PREPROMPT_KEY) === '1') {
      return 'allowed';
    }
  } catch {
    // Ignore storage errors
  }
  return 'ask_when_needed';
}

export function savePermissionChoice(
  key: DevicePermissionKey,
  choice: SavedPermissionChoice,
  uid?: string | null
): void {
  try {
    const targetKeys = uid
      ? [`${PERM_CHOICES_PREFIX}${uid}`, `${PERM_CHOICES_PREFIX}guest`]
      : [`${PERM_CHOICES_PREFIX}guest`];
    for (const storageKey of targetKeys) {
      const current = readChoiceMap(storageKey);
      current[key] = choice;
      window.localStorage.setItem(storageKey, JSON.stringify(current));
    }
    if (key === 'microphone') {
      if (choice === 'allowed') {
        window.localStorage.setItem(MIC_PREPROMPT_KEY, '1');
      } else {
        window.localStorage.removeItem(MIC_PREPROMPT_KEY);
      }
    }
  } catch {
    // Ignore storage errors in private browsing
  }
}

export function getAllSavedPermissionChoices(
  uid?: string | null
): Record<DevicePermissionKey, SavedPermissionChoice> {
  return {
    location: getSavedPermissionChoice('location', uid),
    notifications: getSavedPermissionChoice('notifications', uid),
    microphone: getSavedPermissionChoice('microphone', uid),
    fullscreen: getSavedPermissionChoice('fullscreen', uid),
    clipboard: getSavedPermissionChoice('clipboard', uid),
  };
}

export function hasAcknowledgedMicPrePrompt(uid?: string | null): boolean {
  const saved = getSavedPermissionChoice('microphone', uid);
  return saved === 'allowed';
}

export function markMicPrePromptAcknowledged(uid?: string | null): void {
  savePermissionChoice('microphone', 'allowed', uid);
}

export async function queryLocationState(): Promise<PermissionRuntimeState> {
  if (typeof window === 'undefined' || !('geolocation' in navigator)) {
    return 'unsupported';
  }
  try {
    const docPolicy = document as unknown as {
      permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
      featurePolicy?: { allowsFeature?: (feature: string) => boolean };
    };
    const allowsFeature =
      docPolicy.permissionsPolicy?.allowsFeature?.bind(docPolicy.permissionsPolicy) ||
      docPolicy.featurePolicy?.allowsFeature?.bind(docPolicy.featurePolicy);
    if (typeof allowsFeature === 'function' && !allowsFeature('geolocation')) {
      return 'unsupported';
    }
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: 'geolocation' as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    }
  } catch {
    // Safari / restricted iframe fallback
  }
  return 'prompt';
}

export async function queryMicrophoneState(): Promise<PermissionRuntimeState> {
  if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    const docPolicy = document as unknown as {
      permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
      featurePolicy?: { allowsFeature?: (feature: string) => boolean };
    };
    const allowsFeature =
      docPolicy.permissionsPolicy?.allowsFeature?.bind(docPolicy.permissionsPolicy) ||
      docPolicy.featurePolicy?.allowsFeature?.bind(docPolicy.featurePolicy);
    if (typeof allowsFeature === 'function' && !allowsFeature('microphone')) {
      return 'unsupported';
    }
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    }
  } catch {
    // Safari / Firefox fallback
  }
  return 'prompt';
}

export function queryNotificationState(): PermissionRuntimeState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'prompt';
}

export async function queryAllPermissionStates(): Promise<
  Record<DevicePermissionKey, PermissionRuntimeState>
> {
  const [loc, mic] = await Promise.all([queryLocationState(), queryMicrophoneState()]);
  const notif = queryNotificationState();
  const fullscreenSupported =
    typeof document !== 'undefined' &&
    Boolean(document.documentElement?.requestFullscreen) &&
    document.fullscreenEnabled !== false;
  const isFullscreenNow = typeof document !== 'undefined' && Boolean(document.fullscreenElement);
  const clipboardSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.writeText);

  return {
    location: loc,
    notifications: notif,
    microphone: mic,
    fullscreen: fullscreenSupported ? (isFullscreenNow ? 'granted' : 'on_demand') : 'unsupported',
    clipboard: clipboardSupported ? 'on_demand' : 'unsupported',
  };
}

export type MicrophoneRequestReason =
  | 'granted'
  | 'denied'
  | 'dismissed'
  | 'not_found'
  | 'in_use'
  | 'policy_blocked'
  | 'unsupported'
  | 'unknown';

export interface MicrophoneRequestResult {
  state: PermissionRuntimeState;
  reason: MicrophoneRequestReason;
  title: string;
  message: string;
  steps: string[];
}

export async function requestMicrophonePermissionDetailed(
  uid?: string | null
): Promise<MicrophoneRequestResult> {
  if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      state: 'unsupported',
      reason: 'unsupported',
      title: 'Microphone not supported',
      message: 'This browser does not support Microphone access.',
      steps: ['Open Score Vault in Chrome, Safari, Edge, or Firefox over HTTPS.'],
    };
  }
  try {
    // Invoke getUserMedia synchronously inside the user's click gesture so the native prompt opens immediately
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Release stream immediately after permission verification
    stream.getTracks().forEach((t) => t.stop());
    savePermissionChoice('microphone', 'allowed', uid);
    return {
      state: 'granted',
      reason: 'granted',
      title: 'Microphone enabled',
      message: 'Microphone permission is active and ready for voice input.',
      steps: [],
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message.toLowerCase() : '';

    if (msg.includes('permissions policy') || msg.includes('disallowed')) {
      return {
        state: 'unsupported',
        reason: 'policy_blocked',
        title: 'Microphone blocked by browser frame',
        message: 'This embedded window blocks Microphone access.',
        steps: ['Open Score Vault directly in a new browser tab.', 'Tap Allow Microphone again.'],
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        state: 'prompt',
        reason: 'not_found',
        title: 'No microphone detected',
        message: 'No microphone was found on this device.',
        steps: ['Connect a headset or microphone.', 'Confirm your device mic is enabled, then tap Retry.'],
      };
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return {
        state: 'prompt',
        reason: 'in_use',
        title: 'Microphone is busy',
        message: 'Another app or tab is currently using your microphone.',
        steps: ['Close other call/recorder apps using the mic.', 'Tap Retry below.'],
      };
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      savePermissionChoice('microphone', 'declined', uid);
      // Distinguish dismissed prompt vs permanently blocked in browser when possible
      const runtimeNow = await queryMicrophoneState();
      if (runtimeNow === 'denied') {
        return {
          state: 'denied',
          reason: 'denied',
          title: 'Microphone permission blocked',
          message: 'Your browser blocked Microphone access for Score Vault.',
          steps: [
            'Tap the lock or site-settings icon in the address bar.',
            'Set Microphone to Allow.',
            'Tap Retry below.',
          ],
        };
      }
      return {
        state: 'prompt',
        reason: 'dismissed',
        title: 'Microphone prompt closed',
        message: 'You closed the browser microphone prompt before choosing Allow.',
        steps: ['Tap Allow Microphone below and click Allow in your browser popup.'],
      };
    }
    return {
      state: 'prompt',
      reason: 'unknown',
      title: 'Could not open microphone',
      message: 'We could not open your microphone right now. Please check browser settings and retry.',
      steps: ['Check that your browser has Microphone permission in system settings.'],
    };
  }
}

export async function requestMicrophonePermission(
  uid?: string | null
): Promise<PermissionRuntimeState> {
  const result = await requestMicrophonePermissionDetailed(uid);
  return result.state;
}

export async function requestNotificationPermission(
  uid?: string | null,
  showConfirmation = false
): Promise<PermissionRuntimeState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const res =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
    if (res === 'granted') {
      savePermissionChoice('notifications', 'allowed', uid);
      if (showConfirmation) {
        try {
          const n = new Notification('Score Vault', {
            body: 'Study alerts and exam notifications are now active.',
            silent: true,
          });
          window.setTimeout(() => n.close(), 3500);
        } catch {
          // Some mobile browsers require ServiceWorkerRegistration.showNotification
        }
      }
      return 'granted';
    }
    if (res === 'denied') {
      savePermissionChoice('notifications', 'declined', uid);
      return 'denied';
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function requestFullscreenActivation(
  uid?: string | null
): Promise<{ ok: boolean; active: boolean; message: string }> {
  if (
    typeof document === 'undefined' ||
    !document.documentElement?.requestFullscreen ||
    document.fullscreenEnabled === false
  ) {
    return {
      ok: false,
      active: false,
      message: 'Fullscreen mode is restricted by this browser window.',
    };
  }
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }
    savePermissionChoice('fullscreen', 'allowed', uid);
    return {
      ok: true,
      active: Boolean(document.fullscreenElement),
      message: 'Fullscreen activated. Press Esc anytime to exit.',
    };
  } catch {
    savePermissionChoice('fullscreen', 'allowed', uid);
    return {
      ok: false,
      active: false,
      message: 'Fullscreen preference saved. Your browser blocked automatic fullscreen in this frame.',
    };
  }
}

export async function verifyClipboardPermission(
  uid?: string | null
): Promise<{ ok: boolean; message: string }> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    savePermissionChoice('clipboard', 'allowed', uid);
    return {
      ok: false,
      message: 'Clipboard API is unavailable in this browser; fallback copy will be used.',
    };
  }
  try {
    await navigator.clipboard.writeText('Score Vault');
    savePermissionChoice('clipboard', 'allowed', uid);
    return {
      ok: true,
      message: 'One-tap clipboard copy verified and active.',
    };
  } catch {
    savePermissionChoice('clipboard', 'allowed', uid);
    return {
      ok: false,
      message: 'Clipboard write was blocked by browser settings. Fallback copy remains available.',
    };
  }
}
