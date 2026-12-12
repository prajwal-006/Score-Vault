import { useCallback, useEffect, useRef, useState } from 'react';

interface TestContentGuardState {
  privacyVeilActive: boolean;
  shieldNotice: string | null;
  dismissPrivacyVeil: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true;
  return target.isContentEditable;
}

export function useTestContentGuard(active: boolean): TestContentGuardState {
  const [privacyVeilActive, setPrivacyVeilActive] = useState(false);
  const [shieldNotice, setShieldNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const veilTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((message: string) => {
    setShieldNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setShieldNotice(null);
      noticeTimerRef.current = null;
    }, 3200);
  }, []);

  const triggerTemporaryVeil = useCallback(
    (message: string, autoClearMs?: number) => {
      setPrivacyVeilActive(true);
      showNotice(message);
      if (veilTimerRef.current !== null) {
        window.clearTimeout(veilTimerRef.current);
        veilTimerRef.current = null;
      }
      if (autoClearMs && autoClearMs > 0) {
        veilTimerRef.current = window.setTimeout(() => {
          setPrivacyVeilActive(false);
          veilTimerRef.current = null;
        }, autoClearMs);
      }
    },
    [showNotice]
  );

  const dismissPrivacyVeil = useCallback(() => {
    if (veilTimerRef.current !== null) {
      window.clearTimeout(veilTimerRef.current);
      veilTimerRef.current = null;
    }
    setPrivacyVeilActive(false);
  }, []);

  useEffect(() => {
    if (!active) {
      document.body.classList.remove('sv-test-active');
      setPrivacyVeilActive(false);
      setShieldNotice(null);
      return;
    }

    document.body.classList.add('sv-test-active');

    const clearWindowSelection = () => {
      try {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          sel.removeAllRanges();
        }
      } catch {
        // Ignore selection clear failures
      }
    };

    const scrubClipboard = () => {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          void navigator.clipboard.writeText('').catch(() => {});
        }
      } catch {
        // Ignore clipboard permissions
      }
    };

    const handleCopyOrCut = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      clearWindowSelection();
      scrubClipboard();
      showNotice('Copying text is blocked while taking a test.');
    };

    const handleSelectStart = (e: Event) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
    };

    const handleDragStart = (e: DragEvent) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyLower = (e.key || '').toLowerCase();
      const hasModifier = e.ctrlKey || e.metaKey;

      // Screenshot keys: PrintScreen, Cmd+Shift+3/4/5, Ctrl/Win+Shift+S
      if (
        e.key === 'PrintScreen' ||
        e.code === 'PrintScreen' ||
        (hasModifier && e.shiftKey && ['3', '4', '5', 's'].includes(keyLower))
      ) {
        e.preventDefault();
        e.stopPropagation();
        scrubClipboard();
        triggerTemporaryVeil('Screenshots are blocked while taking a test.', 2600);
        return;
      }

      // Print / Save / View-Source / DevTools shortcuts
      if (
        e.key === 'F12' ||
        (hasModifier && e.shiftKey && ['i', 'j', 'c'].includes(keyLower)) ||
        (hasModifier && ['p', 's', 'u'].includes(keyLower))
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (keyLower === 'p') {
          triggerTemporaryVeil('Printing and screen capture are disabled during a test.', 2400);
        } else {
          showNotice('This shortcut is disabled while taking a test.');
        }
        return;
      }

      // Copy / Cut / Select All outside editable fields
      if (hasModifier && ['c', 'x', 'a'].includes(keyLower) && !isEditableTarget(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        clearWindowSelection();
        showNotice('Copying test content is blocked during an active test.');
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        scrubClipboard();
        triggerTemporaryVeil('Screenshots are blocked while taking a test.', 2600);
      }
    };

    const handleBlur = () => {
      triggerTemporaryVeil(
        'Test screen protected while window is inactive to block external screen capture.'
      );
    };

    const handleFocus = () => {
      if (veilTimerRef.current === null) {
        setPrivacyVeilActive(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        triggerTemporaryVeil(
          'Test screen protected while tab is hidden to block screen capture.'
        );
      } else if (veilTimerRef.current === null) {
        setPrivacyVeilActive(false);
      }
    };

    const handleBeforePrint = () => {
      triggerTemporaryVeil('Printing and PDF capture are disabled while taking a test.', 2500);
    };

    document.addEventListener('copy', handleCopyOrCut, true);
    document.addEventListener('cut', handleCopyOrCut, true);
    document.addEventListener('selectstart', handleSelectStart, true);
    document.addEventListener('dragstart', handleDragStart, true);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('beforeprint', handleBeforePrint);

    return () => {
      document.body.classList.remove('sv-test-active');
      document.removeEventListener('copy', handleCopyOrCut, true);
      document.removeEventListener('cut', handleCopyOrCut, true);
      document.removeEventListener('selectstart', handleSelectStart, true);
      document.removeEventListener('dragstart', handleDragStart, true);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('beforeprint', handleBeforePrint);
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      if (veilTimerRef.current !== null) {
        window.clearTimeout(veilTimerRef.current);
        veilTimerRef.current = null;
      }
    };
  }, [active, showNotice, triggerTemporaryVeil]);

  return {
    privacyVeilActive,
    shieldNotice,
    dismissPrivacyVeil,
  };
}
