import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initSavedSiteLanguage } from './lib/siteTranslation.ts';
import { applyFontScaleToDocument, loadUserPreferences } from './lib/userPreferences.ts';
import { installGlobalErrorMonitoring } from './lib/errorMonitor.ts';
import { installInspectShield } from './lib/inspectShield.ts';
import './index.css';

installGlobalErrorMonitoring();
installInspectShield();

if (typeof document !== 'undefined') {
  applyFontScaleToDocument(loadUserPreferences().fontScale);
}

// React-safe DOM reconciliation guard so browser/Google Translate <font> wrappers
// never cause NotFoundError crashes when navigating between React views.
if (typeof Node === 'function' && Node.prototype) {
  const origRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    if (child && child.parentNode !== this) {
      return child;
    }
    return origRemoveChild.call(this, child) as T;
  };

  const origInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(
    newNode: T,
    referenceNode: Node | null
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      return newNode;
    }
    return origInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

// Tier-1 Google Maps Platform quota defense (Demo Key)
if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    try {
      const msg = args
        .map((a) => {
          if (typeof a === 'string') return a;
          if (a instanceof Error) return a.message;
          return '';
        })
        .join(' ');
      if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } catch {
      // Never throw inside console.error wrapper
    }
  };
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </ErrorBoundary>
);

if (typeof window !== 'undefined') {
  initSavedSiteLanguage();
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // Register v3 service worker (bypasses Vite dev modules safely and powers background Web Push notifications)
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        // Trigger a silent update check so older v1/v2 caches are purged immediately
        reg.update().catch(() => undefined);
      })
      .catch(() => {
        // Service worker registration skipped (e.g. non-secure preview iframe or disabled storage)
      });
  });
}
