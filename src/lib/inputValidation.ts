/**
 * Strict input sanitization and validation utilities for ScoreVault.
 * Enforces:
 *  - Names & Cities: letters only (no numbers / digits allowed).
 *  - Phone / Mobile numbers: digits only (no alphabets / letters allowed).
 */

export const NAME_RULE_HINT = 'Letters only — numbers are not allowed';
export const CITY_RULE_HINT = 'Letters only — numbers are not allowed';
export const PHONE_RULE_HINT = 'Digits only (6–15 digits) — letters are not allowed';
export const SUPPORT_PHONE_RULE_HINT = 'Digits only — letters are not allowed';

/**
 * Strips all numeric digits (0-9) and disallowed symbols from a person's name.
 * Permits Unicode letters, spaces, dots, hyphens, and apostrophes.
 */
export function sanitizeNameInput(value: string, maxLength = 80): string {
  return value
    .replace(/[0-9]/g, '')
    .replace(/[^\p{L}\s.'-]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .slice(0, maxLength);
}

/**
 * Validates that a person name is at least 2 characters, contains ZERO digits,
 * and consists solely of letters, spaces, dots, hyphens, or apostrophes.
 */
export function isValidPersonName(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 2) return false;
  if (/\d/.test(trimmed)) return false;
  return /^[\p{L}\s.'-]+$/u.test(trimmed);
}

/**
 * Strips all digits and disallowed symbols from a city / town name.
 * Permits Unicode letters, spaces, dots, hyphens, and commas.
 */
export function sanitizeCityInput(value: string, maxLength = 60): string {
  return value
    .replace(/[0-9]/g, '')
    .replace(/[^\p{L}\s.,'-]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .slice(0, maxLength);
}

export function isValidCityName(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true; // optional unless explicitly required
  if (/\d/.test(trimmed)) return false;
  return /^[\p{L}\s.,'-]+$/u.test(trimmed);
}

/**
 * Strips all non-digit characters (blocks all alphabets & symbols).
 * Defaults to 15 digits for international phone numbers.
 */
export function sanitizePhoneInput(value: string, maxDigits = 15): string {
  return value.replace(/\D/g, '').slice(0, maxDigits);
}

/**
 * Allows digits plus optional leading '+' and spaces/hyphens for international
 * support phone numbers — strictly blocks ALL alphabets (A-Z, a-z).
 */
export function sanitizeSupportPhoneInput(value: string, maxLength = 18): string {
  const withoutLetters = value.replace(/[A-Za-z\p{L}]/gu, '');
  const cleaned = withoutLetters.replace(/[^0-9+\-\s()]/g, '');
  return cleaned.slice(0, maxLength);
}

/**
 * Validates a 10-digit Indian mobile number (starts with 6-9) or any 6-15 digit
 * international phone number when strictIndianPrefix is false.
 */
export function isValidPhoneDigits(digits: string, strictIndianPrefix = true): boolean {
  const clean = digits.replace(/\D/g, '');
  if (strictIndianPrefix) {
    return /^[6-9]\d{9}$/.test(clean);
  }
  return /^\d{6,15}$/.test(clean);
}

/**
 * Helper for keyDown on Name/City inputs: blocks numeric digit keys immediately
 * while allowing editing/navigation shortcuts.
 */
export function blockDigitsKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^[0-9]$/.test(e.key)) {
    e.preventDefault();
  }
}

/**
 * Helper for keyDown on Phone inputs: blocks alphabet keys immediately
 * while allowing digits, Backspace, Delete, Tab, Arrow keys, and Copy/Paste.
 */
export function blockLettersKeyDown(
  e: React.KeyboardEvent<HTMLInputElement>,
  allowPlusAndSpace = false
): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const controlKeys = [
    'Backspace',
    'Delete',
    'Tab',
    'Enter',
    'Escape',
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
  ];
  if (controlKeys.includes(e.key)) return;
  if (/^[0-9]$/.test(e.key)) return;
  if (allowPlusAndSpace && /^[+\-\s()]$/.test(e.key)) return;
  e.preventDefault();
}
