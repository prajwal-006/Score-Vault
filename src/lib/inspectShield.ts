/**
 * Deterrent client-side protection against Inspect Element, View Source, and
 * Save-Page shortcuts while keeping text selection, copying (Ctrl/Cmd+C &
 * mobile long-press copy), and screenshots fully enabled.
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"], input, textarea, select'));
}

let installed = false;

export function installInspectShield(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  installed = true;

  // Silence informational/debug console output in production builds so internal
  // details are never exposed in the browser console.
  if (import.meta.env.PROD) {
    const noop = () => undefined;
    try {
      console.log = noop;
      console.info = noop;
      console.debug = noop;
      console.warn = noop;
      console.dir = noop;
      console.table = noop;
      console.trace = noop;
    } catch {
      // Ignore locked console environments
    }
  }

  // Block desktop right-click menu ("Inspect" / "View Page Source") outside
  // form fields. Touch-only devices keep their native long-press Copy menu,
  // and Ctrl/Cmd+C plus drag text selection always work everywhere.
  const isTouchOnly =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches &&
    !window.matchMedia('(any-pointer: fine)').matches;

  if (!isTouchOnly) {
    document.addEventListener(
      'contextmenu',
      (e: MouseEvent) => {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
      },
      { capture: true }
    );
  }

  // Block DevTools / Inspect / View Source / Save Page keyboard shortcuts.
  // Never blocks Copy (Ctrl/Cmd+C), Cut (Ctrl/Cmd+X), Paste (Ctrl/Cmd+V),
  // Select All (Ctrl/Cmd+A), or OS screenshot shortcuts.
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      const key = (e.key || '').toLowerCase();
      const ctrl = e.ctrlKey;
      const meta = e.metaKey;
      const shift = e.shiftKey;
      const alt = e.altKey;

      // F12 opens DevTools on Windows/Linux/macOS
      if (key === 'f12') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Windows / Linux: Ctrl+Shift+I / J / C / K / E
      if (ctrl && shift && !alt && (key === 'i' || key === 'j' || key === 'c' || key === 'k' || key === 'e')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // macOS: Cmd+Option+I / J / C / K / E / U
      if (meta && alt && (key === 'i' || key === 'j' || key === 'c' || key === 'k' || key === 'e' || key === 'u')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // View Page Source (Ctrl+U / Cmd+U)
      if ((ctrl || meta) && !shift && !alt && key === 'u') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Save Complete Webpage (Ctrl+S / Cmd+S)
      if ((ctrl || meta) && !shift && !alt && key === 's') {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    { capture: true }
  );
}
