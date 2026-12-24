import firebaseConfig from '../../firebase-applet-config.json';
import { extractDriveOrSheetId, REQUIRED_WORKSPACE_OWNER_EMAIL } from './workspaceDriveService';

const PROJECT_ID = firebaseConfig.projectId || 'score-vault-edtech';
const FIRESTORE_DB_ID =
  firebaseConfig.firestoreDatabaseId || 'ai-studio-scorevault-ee68c95a-9451-40eb-80fc-067edcd99aa5';
const WEB_APP_ID = firebaseConfig.appId || '';
const MEASUREMENT_ID = firebaseConfig.measurementId || '';

export const OWNER_AUTH_QUERY = `authuser=${encodeURIComponent(REQUIRED_WORKSPACE_OWNER_EMAIL)}`;

function withAuthParam(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return '';
  const hashIdx = trimmed.indexOf('#');
  const hash = hashIdx >= 0 ? trimmed.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  const cleaned = withoutHash
    .replace(
      /^(https:\/\/(?:docs|drive|mail|calendar|script)\.google\.com\/(?:spreadsheets|document|presentation|forms|drive|mail|calendar|home))\/u\/\d+\//i,
      '$1/'
    )
    .replace(/([?&])authuser=[^&]*&?/gi, '$1')
    .replace(/[?&]+$/, '')
    .replace(/\?&/, '?');
  return `${cleaned}${cleaned.includes('?') ? '&' : '?'}${OWNER_AUTH_QUERY}${hash}`;
}

/**
 * Canonical deep links for every Google product used by Score Vault Admin,
 * wired directly to the active Firebase project, Firestore database, and owner account.
 */
export const GOOGLE_PRODUCT_LINKS = {
  // Firebase Console (exact project & database)
  firebaseOverview: `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/overview`,
  firestoreData: `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/firestore/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/data`,
  firestoreRules: `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/firestore/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/rules`,
  firebaseAuthUsers: `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/authentication/users`,
  firebaseAuthProviders: `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/authentication/providers`,
  firebaseStorage: `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/storage`,
  firebaseAppCheck: `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/appcheck`,
  firebaseAnalytics: WEB_APP_ID
    ? `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/analytics/app/web:${encodeURIComponent(WEB_APP_ID.split(':web:')[1] || WEB_APP_ID)}/overview`
    : `https://console.firebase.google.com/project/${encodeURIComponent(PROJECT_ID)}/analytics`,

  // Google Analytics (GA4)
  googleAnalytics: `https://analytics.google.com/analytics/web/?${OWNER_AUTH_QUERY}`,
  measurementId: MEASUREMENT_ID,

  // Google Cloud Console (exact project)
  cloudConsole: `https://console.cloud.google.com/home/dashboard?project=${encodeURIComponent(PROJECT_ID)}&${OWNER_AUTH_QUERY}`,
  cloudApis: `https://console.cloud.google.com/apis/library?project=${encodeURIComponent(PROJECT_ID)}&${OWNER_AUTH_QUERY}`,
  cloudCredentials: `https://console.cloud.google.com/apis/credentials?project=${encodeURIComponent(PROJECT_ID)}&${OWNER_AUTH_QUERY}`,
  oauthConsent: `https://console.cloud.google.com/apis/credentials/consent?project=${encodeURIComponent(PROJECT_ID)}&${OWNER_AUTH_QUERY}`,
  mapsPlatform: `https://console.cloud.google.com/google/maps-apis/overview?project=${encodeURIComponent(PROJECT_ID)}&${OWNER_AUTH_QUERY}`,
  mapsCredentials: `https://console.cloud.google.com/google/maps-apis/credentials?project=${encodeURIComponent(PROJECT_ID)}&${OWNER_AUTH_QUERY}`,

  // Google AI / Developer Tools
  aiStudioKeys: `https://aistudio.google.com/apikey?${OWNER_AUTH_QUERY}`,
  appsScript: `https://script.google.com/home?${OWNER_AUTH_QUERY}`,
  recaptchaAdmin: `https://www.google.com/recaptcha/admin?${OWNER_AUTH_QUERY}`,

  // Google Workspace Apps
  sheetsHome: `https://docs.google.com/spreadsheets/?${OWNER_AUTH_QUERY}`,
  docsHome: `https://docs.google.com/document/?${OWNER_AUTH_QUERY}`,
  driveHome: `https://drive.google.com/drive/my-drive?${OWNER_AUTH_QUERY}`,
  calendar: `https://calendar.google.com/calendar/r?${OWNER_AUTH_QUERY}`,
  gmail: `https://mail.google.com/mail/?${OWNER_AUTH_QUERY}`,
  forms: `https://docs.google.com/forms/?${OWNER_AUTH_QUERY}`,
  lookerStudio: `https://lookerstudio.google.com/?${OWNER_AUTH_QUERY}`,
  gemini: `https://gemini.google.com/app?${OWNER_AUTH_QUERY}`,
} as const;

export function buildSearchConsoleUrl(siteUrl?: string | null): string {
  const raw = (siteUrl || '').trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    try {
      const origin = new URL(raw).origin + '/';
      return `https://search.google.com/search-console?resource_id=${encodeURIComponent(origin)}&${OWNER_AUTH_QUERY}`;
    } catch {
      // fall through to generic Search Console home
    }
  }
  return `https://search.google.com/search-console?${OWNER_AUTH_QUERY}`;
}

export function buildExactSheetUrl(rawUrlOrId?: string | null, gid?: number | string | null): string {
  const cleaned = String(rawUrlOrId || '').trim();
  if (!cleaned) return '';
  const id = extractDriveOrSheetId(cleaned);
  if (id) {
    const existingGid = cleaned.match(/[#&?]gid=(\d+)/i)?.[1];
    const targetGid = gid !== null && gid !== undefined && String(gid).trim() !== ''
      ? String(gid).trim()
      : existingGid;
    const hash = targetGid ? `#gid=${encodeURIComponent(targetGid)}` : '';
    return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/edit?${OWNER_AUTH_QUERY}${hash}`;
  }
  return withAuthParam(cleaned);
}

export function buildExactDocUrl(rawUrlOrId?: string | null): string {
  const cleaned = String(rawUrlOrId || '').trim();
  if (!cleaned) return '';
  const docMatch = cleaned.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  const id = docMatch?.[1] || (/^[a-zA-Z0-9_-]{16,120}$/.test(cleaned) ? cleaned : extractDriveOrSheetId(cleaned));
  if (id) {
    return `https://docs.google.com/document/d/${encodeURIComponent(id)}/edit?${OWNER_AUTH_QUERY}`;
  }
  return withAuthParam(cleaned);
}

export function buildExactFolderUrl(rawUrlOrId?: string | null): string {
  const cleaned = String(rawUrlOrId || '').trim();
  if (!cleaned) return '';
  const id = extractDriveOrSheetId(cleaned);
  if (id) {
    return `https://drive.google.com/drive/folders/${encodeURIComponent(id)}?${OWNER_AUTH_QUERY}`;
  }
  return withAuthParam(cleaned);
}

export function buildExactProductFileUrl(
  product: 'sheet' | 'doc' | 'slides' | 'folder',
  rawUrlOrId?: string | null,
  gid?: number | string | null
): string {
  const cleaned = String(rawUrlOrId || '').trim();
  if (!cleaned) return '';
  if (product === 'sheet') return buildExactSheetUrl(cleaned, gid);
  if (product === 'doc') return buildExactDocUrl(cleaned);
  if (product === 'folder') return buildExactFolderUrl(cleaned);
  const slideMatch = cleaned.match(/\/presentation\/d\/([a-zA-Z0-9_-]+)/);
  const id = slideMatch?.[1] || extractDriveOrSheetId(cleaned);
  if (id) {
    return `https://docs.google.com/presentation/d/${encodeURIComponent(id)}/edit?${OWNER_AUTH_QUERY}`;
  }
  return withAuthParam(cleaned);
}

/**
 * Curated exact links to the real Google products powering this Score Vault project.
 */
export interface AdminGoogleProductShortcut {
  id: string;
  label: string;
  group: 'Database & Auth' | 'Traffic & SEO' | 'Cloud & APIs' | 'Workspace';
  url: string;
  note: string;
}

export function getAdminGoogleProductShortcuts(siteUrl?: string | null): AdminGoogleProductShortcut[] {
  return [
    {
      id: 'firestore',
      label: 'Firestore Data',
      group: 'Database & Auth',
      url: GOOGLE_PRODUCT_LINKS.firestoreData,
      note: 'score-vault-edtech database',
    },
    {
      id: 'firebase_auth',
      label: 'Firebase Auth',
      group: 'Database & Auth',
      url: GOOGLE_PRODUCT_LINKS.firebaseAuthUsers,
      note: 'Signed-in student accounts',
    },
    {
      id: 'firebase_overview',
      label: 'Firebase Console',
      group: 'Database & Auth',
      url: GOOGLE_PRODUCT_LINKS.firebaseOverview,
      note: 'Project overview & quota',
    },
    {
      id: 'firebase_analytics',
      label: 'Firebase Analytics',
      group: 'Traffic & SEO',
      url: GOOGLE_PRODUCT_LINKS.firebaseAnalytics,
      note: MEASUREMENT_ID ? `Web stream ${MEASUREMENT_ID}` : 'Live usage & events',
    },
    {
      id: 'ga4',
      label: 'Google Analytics',
      group: 'Traffic & SEO',
      url: GOOGLE_PRODUCT_LINKS.googleAnalytics,
      note: 'GA4 audience & traffic',
    },
    {
      id: 'search_console',
      label: 'Search Console',
      group: 'Traffic & SEO',
      url: buildSearchConsoleUrl(siteUrl),
      note: 'Indexing & Google Search',
    },
    {
      id: 'looker',
      label: 'Looker Studio',
      group: 'Traffic & SEO',
      url: GOOGLE_PRODUCT_LINKS.lookerStudio,
      note: 'Custom sheet dashboards',
    },
    {
      id: 'cloud_apis',
      label: 'Google Cloud APIs',
      group: 'Cloud & APIs',
      url: GOOGLE_PRODUCT_LINKS.cloudApis,
      note: 'Drive, Sheets & Maps APIs',
    },
    {
      id: 'oauth_consent',
      label: 'OAuth Consent',
      group: 'Cloud & APIs',
      url: GOOGLE_PRODUCT_LINKS.oauthConsent,
      note: 'Test users & Workspace login',
    },
    {
      id: 'maps_platform',
      label: 'Google Maps API',
      group: 'Cloud & APIs',
      url: GOOGLE_PRODUCT_LINKS.mapsPlatform,
      note: 'Maps key & quotas',
    },
    {
      id: 'ai_studio',
      label: 'AI Studio Keys',
      group: 'Cloud & APIs',
      url: GOOGLE_PRODUCT_LINKS.aiStudioKeys,
      note: 'Gemini API keys',
    },
    {
      id: 'calendar',
      label: 'Google Calendar',
      group: 'Workspace',
      url: GOOGLE_PRODUCT_LINKS.calendar,
      note: 'Exam dates & schedule',
    },
    {
      id: 'gmail',
      label: 'Gmail',
      group: 'Workspace',
      url: GOOGLE_PRODUCT_LINKS.gmail,
      note: REQUIRED_WORKSPACE_OWNER_EMAIL,
    },
    {
      id: 'forms',
      label: 'Google Forms',
      group: 'Workspace',
      url: GOOGLE_PRODUCT_LINKS.forms,
      note: 'Surveys & registrations',
    },
    {
      id: 'apps_script',
      label: 'Apps Script',
      group: 'Workspace',
      url: GOOGLE_PRODUCT_LINKS.appsScript,
      note: 'Sheet automation scripts',
    },
  ];
}
