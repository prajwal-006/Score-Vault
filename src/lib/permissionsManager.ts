export type DevicePermissionKey =
  | 'microphone'
  | 'notifications'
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
    key: 'microphone',
    title: 'Microphone (Voice-to-Text)',
    purpose: 'Speak your course or app questions instead of typing in the Support Chat.',
    whenRequested: 'Only when you tap the Microphone button inside Support Chat — never on website entry.',
    privacyNote: 'Your Allow / Decline choice is remembered so you are never asked repeatedly.',
  },
  {
    key: 'notifications',
    title: 'Study Reminders (Notifications)',
    purpose: 'Optional reminders to protect your daily streak and finish scheduled mocks.',
    whenRequested: 'Only if you manually enable reminders here — never requested automatically.',
    privacyNote: 'Zero promotional spam. Your preference is saved across visits.',
  },
  {
    key: 'fullscreen',
    title: 'Distraction-Free Exam Fullscreen',
    purpose: 'Simulates real UPSC CBT test centers during timed mock exams.',
    whenRequested: 'Only when you click Fullscreen inside an active mock test.',
    privacyNote: 'Press Esc at any moment to exit fullscreen immediately.',
  },
  {
    key: 'clipboard',
    title: 'One-Tap Copy (Clipboard)',
    purpose: 'Copy your referral link, coupon codes, or study explanations.',
    whenRequested: 'Only at the exact moment you press a Copy button.',
    privacyNote: 'ScoreVault never reads your clipboard in the background.',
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

function readChoiceMap(storageKey: string): Partial<Record<DevicePermissionKey, SavedPermissionChoice>> {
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
    microphone: getSavedPermissionChoice('microphone', uid),
    notifications: getSavedPermissionChoice('notifications', uid),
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

export async function queryMicrophoneState(): Promise<PermissionRuntimeState> {
  if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  try {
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
  const mic = await queryMicrophoneState();
  const notif = queryNotificationState();
  const fullscreenSupported =
    typeof document !== 'undefined' && Boolean(document.documentElement?.requestFullscreen);
  const clipboardSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.writeText);

  return {
    microphone: mic,
    notifications: notif,
    fullscreen: fullscreenSupported ? 'on_demand' : 'unsupported',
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
  uid?: string | null
): Promise<PermissionRuntimeState> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const res = await Notification.requestPermission();
    if (res === 'granted') {
      savePermissionChoice('notifications', 'allowed', uid);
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
