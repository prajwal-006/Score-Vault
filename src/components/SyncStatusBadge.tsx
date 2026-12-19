import { useEffect, useState } from 'react';
import { Cloud, CloudOff, RefreshCw, Wifi } from 'lucide-react';
import {
  attachOfflineSyncListeners,
  subscribeSyncStatus,
  type SyncStatusSnapshot,
} from '../lib/offlineCbtStore';
import { getNetworkQuality, subscribeNetworkQuality, type NetworkQuality } from '../lib/resilientFetch';

export function SyncStatusBadge({ className = '' }: { className?: string }) {
  const [snap, setSnap] = useState<SyncStatusSnapshot>({
    state: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
    pendingSubmissions: 0,
  });
  const [netQuality, setNetQuality] = useState<NetworkQuality>(() => getNetworkQuality());

  useEffect(() => {
    attachOfflineSyncListeners();
    const unsubSync = subscribeSyncStatus(setSnap);
    const unsubNet = subscribeNetworkQuality(setNetQuality);
    return () => {
      unsubSync();
      unsubNet();
    };
  }, []);

  // Offline or queued submissions always take priority with calm, clear guidance
  if (snap.state === 'offline' || netQuality === 'offline') {
    const label =
      snap.pendingSubmissions > 0
        ? `Submitted Locally — Will Sync When Online (${snap.pendingSubmissions})`
        : 'Offline — Using Saved Copy';
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 ${className}`}
        title="Working offline — answers and submissions are saved locally and will sync automatically when internet returns."
      >
        <CloudOff className="w-3 h-3 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }

  if (snap.pendingSubmissions > 0) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 ${className}`}
        title="Finished test saved locally — retrying server sync automatically."
      >
        <RefreshCw className="w-3 h-3 shrink-0 motion-safe:animate-spin" />
        <span>Submitted Locally — Will Sync When Online ({snap.pendingSubmissions})</span>
      </span>
    );
  }

  if (snap.state === 'syncing') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-200 ${className}`}
        title="Syncing latest exam sheets and saved progress…"
      >
        <RefreshCw className="w-3 h-3 shrink-0 motion-safe:animate-spin" />
        <span>Syncing</span>
      </span>
    );
  }

  if (netQuality === 'weak') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border border-amber-200 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/40 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 ${className}`}
        title="Weak signal detected — adaptive lightweight image sizing and offline caching are active."
      >
        <Wifi className="w-3 h-3 shrink-0" />
        <span>Weak Signal</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/40 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 ${className}`}
      title={
        snap.lastSyncedAt
          ? `Online · Synced at ${new Date(snap.lastSyncedAt).toLocaleTimeString()}`
          : 'Online · Saved copy ready for offline fallback'
      }
    >
      <Cloud className="w-3 h-3 shrink-0" />
      <span>Online</span>
    </span>
  );
}
