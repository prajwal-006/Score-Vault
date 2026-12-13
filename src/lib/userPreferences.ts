export type ThemePreference = 'light' | 'dark' | 'system';
export type PaperSurfacePreference = 'paper' | 'charcoal';
export type FontScalePreference = 'sm' | 'md' | 'lg';
export type WarmPaperContrastPreference = 'soft' | 'high';
export type ExamRunnerUiPreference = 'calm' | 'cbt';
export type TimeTrapThresholdMultiplier = 1.5 | 1.8 | 2.0 | 2.5;

export interface PerExamPreference {
  runnerTheme: ExamRunnerUiPreference;
  examLanguage: string;
  stateOrCircle?: string;
  timeTrapMultiplier: TimeTrapThresholdMultiplier;
}

export interface SocialPrivacyPreferences {
  studyHoursVisibility: 'friends_only' | 'private';
  duelInvitePermission: 'friends_only' | 'anyone' | 'off';
  alertPushEnabled: boolean;
  friendRequestAlertsEnabled: boolean;
}

export interface UserPreferences {
  theme: ThemePreference;
  warmPaperContrast: WarmPaperContrastPreference;
  defaultPaperHallMode: boolean;
  paperSurface: PaperSurfacePreference;
  fontScale: FontScalePreference;
  showBookletSeal: boolean;
  omrDisciplineWarning: boolean;
  autoAdvance: boolean;
  reducedMotion: boolean;
  socialPrivacy: SocialPrivacyPreferences;
  examPreferences: Record<string, PerExamPreference>;
}

export const DEFAULT_PER_EXAM_PREFERENCE: PerExamPreference = {
  runnerTheme: 'calm',
  examLanguage: 'en',
  stateOrCircle: 'Karnataka',
  timeTrapMultiplier: 1.8,
};

export const DEFAULT_SOCIAL_PRIVACY: SocialPrivacyPreferences = {
  studyHoursVisibility: 'friends_only',
  duelInvitePermission: 'friends_only',
  alertPushEnabled: true,
  friendRequestAlertsEnabled: true,
};

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: 'light',
  warmPaperContrast: 'soft',
  defaultPaperHallMode: false,
  paperSurface: 'paper',
  fontScale: 'md',
  showBookletSeal: true,
  omrDisciplineWarning: true,
  autoAdvance: false,
  reducedMotion: false,
  socialPrivacy: { ...DEFAULT_SOCIAL_PRIVACY },
  examPreferences: {},
};

const STORAGE_KEY = 'scorevault_user_prefs_v1';

export function loadUserPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const rawSocial = parsed.socialPrivacy || ({} as Partial<SocialPrivacyPreferences>);
    const rawExamPrefs =
      parsed.examPreferences && typeof parsed.examPreferences === 'object'
        ? parsed.examPreferences
        : {};

    const cleanExamPrefs: Record<string, PerExamPreference> = {};
    for (const [k, v] of Object.entries(rawExamPrefs)) {
      if (!v || typeof v !== 'object') continue;
      const mult = Number(v.timeTrapMultiplier);
      cleanExamPrefs[k] = {
        runnerTheme: v.runnerTheme === 'cbt' ? 'cbt' : 'calm',
        examLanguage: typeof v.examLanguage === 'string' && v.examLanguage ? v.examLanguage : 'en',
        stateOrCircle: typeof v.stateOrCircle === 'string' ? v.stateOrCircle : undefined,
        timeTrapMultiplier:
          mult === 1.5 || mult === 1.8 || mult === 2.0 || mult === 2.5 ? mult : 1.8,
      };
    }

    return {
      theme:
        parsed.theme === 'dark' || parsed.theme === 'light' || parsed.theme === 'system'
          ? parsed.theme
          : DEFAULT_USER_PREFERENCES.theme,
      warmPaperContrast: parsed.warmPaperContrast === 'high' ? 'high' : 'soft',
      defaultPaperHallMode: Boolean(parsed.defaultPaperHallMode),
      paperSurface:
        parsed.paperSurface === 'charcoal' || parsed.paperSurface === 'paper'
          ? parsed.paperSurface
          : DEFAULT_USER_PREFERENCES.paperSurface,
      fontScale:
        parsed.fontScale === 'sm' || parsed.fontScale === 'md' || parsed.fontScale === 'lg'
          ? parsed.fontScale
          : DEFAULT_USER_PREFERENCES.fontScale,
      showBookletSeal:
        typeof parsed.showBookletSeal === 'boolean'
          ? parsed.showBookletSeal
          : DEFAULT_USER_PREFERENCES.showBookletSeal,
      omrDisciplineWarning:
        typeof parsed.omrDisciplineWarning === 'boolean'
          ? parsed.omrDisciplineWarning
          : DEFAULT_USER_PREFERENCES.omrDisciplineWarning,
      autoAdvance: Boolean(parsed.autoAdvance),
      reducedMotion: Boolean(parsed.reducedMotion),
      socialPrivacy: {
        studyHoursVisibility:
          rawSocial.studyHoursVisibility === 'private' ? 'private' : 'friends_only',
        duelInvitePermission:
          rawSocial.duelInvitePermission === 'anyone' || rawSocial.duelInvitePermission === 'off'
            ? rawSocial.duelInvitePermission
            : 'friends_only',
        alertPushEnabled:
          typeof rawSocial.alertPushEnabled === 'boolean' ? rawSocial.alertPushEnabled : true,
        friendRequestAlertsEnabled:
          typeof rawSocial.friendRequestAlertsEnabled === 'boolean'
            ? rawSocial.friendRequestAlertsEnabled
            : true,
      },
      examPreferences: cleanExamPrefs,
    };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function saveUserPreferences(prefs: UserPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private-mode storage quota errors
  }
}

export function resolveEffectiveTheme(theme: ThemePreference): 'light' | 'dark' {
  if (theme === 'dark') return 'dark';
  if (theme === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyThemeToDocument(theme: ThemePreference): 'light' | 'dark' {
  const effective = resolveEffectiveTheme(theme);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (effective === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
  }
  return effective;
}

const FONT_SCALE_ROOT_PX: Record<FontScalePreference, string> = {
  sm: '14px',
  md: '16px',
  lg: '18.5px',
};

export function applyFontScaleToDocument(fontScale: FontScalePreference): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.fontScale = fontScale;
  root.style.fontSize = FONT_SCALE_ROOT_PX[fontScale] || '16px';
}

export function applyWarmPaperContrastToDocument(contrast: WarmPaperContrastPreference): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.paperContrast = contrast;
}
