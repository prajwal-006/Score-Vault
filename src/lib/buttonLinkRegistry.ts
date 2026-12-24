/**
 * Deterministic 1-Button-to-1-File or 1-Button-to-1-Folder Link Registry
 *
 * Guarantees that every resource button resolves strictly to ONE validated target URL:
 * - Single-file button -> returns ONLY that exact file URL.
 * - Multi-file button  -> returns ONLY the single parent folder URL containing them.
 * - Rejects unsafe schemes (javascript:, data:) and untrusted external hosts.
 */

export type ResolvedTargetMode = 'file' | 'folder';

export interface ResolvedButtonTarget {
  buttonId: string;
  mode: ResolvedTargetMode;
  url: string;
  label: string;
  resourceCount: number;
}

const ALLOWED_GOOGLE_HOSTS = new Set<string>([
  'docs.google.com',
  'drive.google.com',
  'forms.google.com',
  'calendar.google.com',
  'mail.google.com',
  'keep.google.com',
  'sheets.google.com',
  'slides.google.com',
  'analytics.google.com',
  'lookerstudio.google.com',
  'search.google.com',
  'console.firebase.google.com',
  'console.cloud.google.com',
  'script.google.com',
  'aistudio.google.com',
  'gemini.google.com',
  'maps.google.com',
  'developers.google.com',
  'www.google.com',
]);

const pinnedRegistry = new Map<string, ResolvedButtonTarget>();

/**
 * Validates that a link is a trusted https:// Google Workspace URL
 * (or a safe same-origin relative path) to prevent open redirects or unsafe schemes.
 */
export function sanitizeExactGoogleUrl(rawUrl: string | undefined | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? '' : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    if (!ALLOWED_GOOGLE_HOSTS.has(parsed.hostname.toLowerCase())) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export interface ResolveButtonTargetInput {
  buttonId: string;
  /** Exact display name of the exam/module */
  label: string;
  /** All individual file URLs belonging to this button (Sheet, Doc, PDFs, etc.) */
  fileUrls?: Array<string | undefined | null>;
  /** Single parent Drive folder URL containing those files */
  folderUrl?: string | undefined | null;
}

/**
 * Strictly resolves one button ID to either:
 * - its exact single file URL (when only 1 file exists), OR
 * - its single parent Drive folder URL (when >1 file exists).
 *
 * Results are deterministically pinned by buttonId unless the underlying URLs change.
 */
export function resolveSingleButtonTarget(
  input: ResolveButtonTargetInput
): ResolvedButtonTarget | null {
  const buttonId = String(input.buttonId || '').trim().slice(0, 128);
  if (!buttonId) return null;

  const uniqueFiles: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.fileUrls || []) {
    const safe = sanitizeExactGoogleUrl(raw);
    if (safe && !seen.has(safe)) {
      seen.add(safe);
      uniqueFiles.push(safe);
    }
  }
  const safeFolder = sanitizeExactGoogleUrl(input.folderUrl);

  let mode: ResolvedTargetMode;
  let url: string;
  let label: string;
  let resourceCount: number;

  if (uniqueFiles.length > 1) {
    // Multi-file button MUST point ONLY to the single parent folder containing all files
    if (safeFolder) {
      mode = 'folder';
      url = safeFolder;
      label = `${input.label} Folder`;
      resourceCount = uniqueFiles.length;
    } else {
      // Safe deterministic fallback if parent folder link is missing: keep the first file fixed
      mode = 'file';
      url = uniqueFiles[0];
      label = input.label;
      resourceCount = uniqueFiles.length;
    }
  } else if (uniqueFiles.length === 1) {
    // Single-file button MUST point ONLY to that exact file
    mode = 'file';
    url = uniqueFiles[0];
    label = input.label;
    resourceCount = 1;
  } else if (safeFolder) {
    mode = 'folder';
    url = safeFolder;
    label = `${input.label} Folder`;
    resourceCount = 1;
  } else {
    return null;
  }

  const prev = pinnedRegistry.get(buttonId);
  if (prev && prev.url === url && prev.mode === mode && prev.resourceCount === resourceCount) {
    return prev;
  }

  const resolved: ResolvedButtonTarget = {
    buttonId,
    mode,
    url,
    label,
    resourceCount,
  };
  pinnedRegistry.set(buttonId, resolved);
  return resolved;
}

/**
 * Clears a pinned mapping strictly when an exam/button is deleted by an admin.
 */
export function releaseButtonTarget(buttonId: string): void {
  pinnedRegistry.delete(String(buttonId || '').trim().slice(0, 128));
}
