export type DevicePermissionKey =
  | 'location'
  | 'notifications'
  | 'microphone'
  | 'fullscreen'
  | 'clipboard';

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
    title: 'Location',
    purpose: 'Verify your regional exam session and keep account security accurate.',
    whenRequested: 'Only when you tap Allow in the permission prompt or here.',
    privacyNote: 'Your exact coordinates are never shown publicly to other learners.',
  },
  {
    key: 'notifications',
    title: 'Notifications',
    purpose: 'Receive study reminders, mock test schedules, and important exam updates.',
    whenRequested: 'Only when you choose Allow here or in the alert prompt.',
    privacyNote: 'Zero spam. Toggle off anytime.',
  },
  {
    key: 'microphone',
    title: 'Microphone (Voice-to-Text)',
    purpose: 'Speak your questions instead of typing in Support.',
    whenRequested: 'Only when you tap Allow here or tap the Microphone button.',
    privacyNote: 'Your choice is remembered and the mic is released immediately after use.',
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

export async function requestMicrophonePermission(
  uid?: string | null
): Promise<PermissionRuntimeState> {
  if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Release stream immediately after permission verification
    stream.getTracks().forEach((t) => t.stop());
    savePermissionChoice('microphone', 'allowed', uid);
    return 'granted';
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      savePermissionChoice('microphone', 'declined', uid);
      return 'denied';
    }
    return 'prompt';
  }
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
