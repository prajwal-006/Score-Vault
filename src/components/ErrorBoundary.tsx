import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../lib/firebase';
import { captureMonitorEvent } from '../lib/errorMonitor';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
  isFreeDailyReadQuota: boolean;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  silent?: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
      isFreeDailyReadQuota: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'An unexpected error occurred.';
    let readable = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed.error) {
        readable = `${parsed.error}${parsed.path ? ` (${parsed.operationType ?? 'op'} on ${parsed.path})` : ''}`;
      }
    } catch {
      // keep raw message
    }

    const isQuotaError = readable.toLowerCase().includes('quota exceeded');
    const isFreeDailyReadQuota = readable.includes(
      "Quota exceeded for quota metric 'Free daily read units per project (free tier database)'"
    );

    return {
      hasError: true,
      message: readable,
      isQuotaError,
      isFreeDailyReadQuota,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    if (this.props.silent) {
      captureMonitorEvent({
        severity: 'WARNING',
        category: 'Frontend',
        source: 'error_boundary_widget',
        errorCode: error?.name || 'WIDGET_ERROR',
        summary: error?.message || 'Non-critical widget failed to render.',
        context: { stack: error?.stack || info?.componentStack || undefined },
      });
      return;
    }
    console.error('Application ErrorBoundary caught:', error, info);
    captureMonitorEvent({
      severity: 'CRITICAL',
      category: 'Frontend',
      source: 'error_boundary',
      errorCode: error?.name || 'REACT_CRASH',
      summary: error?.message || 'Unhandled React rendering crash.',
      context: {
        stack: [error?.stack, info?.componentStack].filter(Boolean).join('\n').slice(0, 1400),
      },
    });

    // One-time automatic recovery for stale dynamic module chunks after an update
    const msg = error?.message || '';
    const isChunkLoadError =
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('Importing a module script failed');
    if (isChunkLoadError && typeof window !== 'undefined') {
      try {
        const key = 'sv_chunk_autoreload_ts';
        const last = Number(window.sessionStorage.getItem(key) || '0');
        if (Date.now() - last > 15000) {
          window.sessionStorage.setItem(key, String(Date.now()));
          void this.purgeAndReload();
        }
      } catch {
        // ignore storage errors
      }
    }
  }

  purgeAndReload = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator && import.meta.env.DEV) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // ignore cleanup errors
    }
    window.location.reload();
  };

  handleReset = () => {
    this.setState({
      hasError: false,
      message: '',
      isQuotaError: false,
      isFreeDailyReadQuota: false,
    });
    void this.purgeAndReload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.silent) {
      return null;
    }

    const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
          <div className="flex items-center gap-3 text-amber-600 dark:text-[#FACC15] mb-4">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Something interrupted the session
            </h1>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-4">
            {this.state.isQuotaError
              ? 'Your daily database usage limit has been reached. Free limits reset the next day.'
              : 'We ran into a temporary issue while loading this screen. Reloading usually fixes it immediately.'}
          </p>

          <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 text-xs font-mono text-slate-700 dark:text-slate-300 break-words mb-6">
            {this.state.message}
          </div>

          {this.state.isFreeDailyReadQuota && (
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-6">
              You can review or upgrade your database quota in the{' '}
              <a
                href={upgradeUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[#CA8A04] dark:text-[#FACC15] underline"
              >
                Firebase Console
              </a>
              .
            </p>
          )}

          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Reload Score Vault
          </button>
        </div>
      </div>
    );
  }
}
