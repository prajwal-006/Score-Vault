import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

function isInsideProtectedQuestion(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('[data-protected-question="true"]'));
}

/**
 * Production anti-inspection deterrence & test-question copy protection.
 * Active only in production builds (import.meta.env.PROD) so normal form inputs
 * and search bars remain fully usable while blocking right-click inspection,
 * DevTools/View-Source shortcuts, and copying from mock test question cards.
 */
export function ContentProtection() {
  const isProd = import.meta.env.PROD;
  const [devToolsOpen, setDevToolsOpen] = useState(false);

  useEffect(() => {
    if (!isProd || typeof window === 'undefined') return;

    // 1. Block right-click context menu globally (except editable form inputs/search bars)
    const handleContextMenu = (e: MouseEvent) => {
      if (isEditableElement(e.target)) return;
      e.preventDefault();
    };

    // 2. Block common DevTools, View Source, and Save Page shortcuts
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      // F12
      if (e.key === 'F12') {
        e.preventDefault();
        return;
      }

      // Ctrl+Shift+I / J / C  or  Cmd+Option+I / J / C
      if (
        (e.ctrlKey && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
        (e.metaKey && e.altKey && (key === 'i' || key === 'j' || key === 'c'))
      ) {
        e.preventDefault();
        return;
      }

      // Ctrl+U / Cmd+U (View Source) and Ctrl+S / Cmd+S (Save Page)
      if (ctrlOrMeta && (key === 'u' || key === 's')) {
        e.preventDefault();
        return;
      }

      // Block Ctrl+C / Ctrl+X / Ctrl+A inside protected mock test question containers
      if (
        ctrlOrMeta &&
        (key === 'c' || key === 'x' || key === 'a') &&
        !isEditableElement(e.target) &&
        isInsideProtectedQuestion(e.target)
      ) {
        e.preventDefault();
      }
    };

    // 3. Block copy / cut / dragstart on protected mock test question containers
    const handleClipboardBlock = (e: ClipboardEvent) => {
      if (isEditableElement(e.target)) return;
      if (isInsideProtectedQuestion(e.target)) {
        e.preventDefault();
        return;
      }
      const selection = window.getSelection();
      const anchorEl =
        selection?.anchorNode instanceof HTMLElement
          ? selection.anchorNode
          : selection?.anchorNode?.parentElement;
      if (anchorEl && isInsideProtectedQuestion(anchorEl)) {
        e.preventDefault();
      }
    };

    const handleDragStart = (e: DragEvent) => {
      if (isInsideProtectedQuestion(e.target)) {
        e.preventDefault();
      }
    };

    // 4. Docked DevTools dimension heuristic (only for top-level desktop windows to avoid iframe/mobile false positives)
    const isTopLevelDesktop = () => {
      try {
        if (window.self !== window.top) return false;
      } catch {
        return false;
      }
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
        return false;
      }
      return window.screen.width >= 768;
    };

    const checkDevTools = () => {
      if (!isTopLevelDesktop()) {
        setDevToolsOpen(false);
        return;
      }
      const widthDiff = Math.abs(window.outerWidth - window.innerWidth);
      const heightDiff = Math.abs(window.outerHeight - window.innerHeight);
      const threshold = 180;
      const detected =
        (widthDiff > threshold && window.outerWidth > 0 && window.innerWidth > 0) ||
        (heightDiff > threshold && window.outerHeight > 0 && window.innerHeight > 0);
      setDevToolsOpen(detected);
    };

    let rafId: number | null = null;
    const scheduleCheck = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        checkDevTools();
      });
    };

    document.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('copy', handleClipboardBlock);
    document.addEventListener('cut', handleClipboardBlock);
    document.addEventListener('dragstart', handleDragStart);
    window.addEventListener('resize', scheduleCheck, { passive: true });
    document.addEventListener('visibilitychange', scheduleCheck);
    const intervalId = isTopLevelDesktop()
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            checkDevTools();
          }
        }, 3500)
      : null;
    checkDevTools();

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('copy', handleClipboardBlock);
      document.removeEventListener('cut', handleClipboardBlock);
      document.removeEventListener('dragstart', handleDragStart);
      window.removeEventListener('resize', scheduleCheck);
      document.removeEventListener('visibilitychange', scheduleCheck);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [isProd]);

  if (!isProd || !devToolsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#0F172A]/95 backdrop-blur-md flex items-center justify-center p-6 text-center"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="sv-devtools-blocked-title"
    >
      <div className="max-w-md w-full bg-slate-900 border border-slate-700 rounded-2xl p-7 shadow-2xl space-y-4">
        <div className="w-12 h-12 mx-auto rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center">
          <ShieldAlert className="w-6 h-6 text-[#FACC15]" />
        </div>
        <h2 id="sv-devtools-blocked-title" className="text-lg font-bold text-white">
          Developer Tools are disabled during active sessions
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          To protect exam content integrity and fair testing on Score Vault, browser inspection
          panels are restricted. Close Developer Tools to immediately resume your session.
        </p>
      </div>
    </div>
  );
}
