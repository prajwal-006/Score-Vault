import { Crown, Shield, Sparkles, Zap } from 'lucide-react';
import type { PatronTierId } from '../types/platform';

interface PatronTierBadgeProps {
  tierId?: PatronTierId | null;
  compact?: boolean;
}

export function getPatronAvatarRingClass(tierId?: PatronTierId | null): string {
  if (!tierId || tierId === 'none' || tierId === 'vault_backer') return '';
  if (tierId === 'vault_guardian') {
    return 'ring-2 ring-amber-400 ring-offset-2 ring-offset-white dark:ring-offset-slate-900 shadow-xs';
  }
  return 'ring-2 ring-[#4A7C59] ring-offset-2 ring-offset-white dark:ring-offset-slate-900';
}

export function PatronTierBadge({ tierId, compact = false }: PatronTierBadgeProps) {
  if (!tierId || tierId === 'none') return null;

  if (tierId === 'vault_guardian') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-amber-400/80 bg-gradient-to-r from-amber-50 to-yellow-50 dark:from-amber-500/20 dark:to-yellow-500/15 text-amber-900 dark:text-amber-200 font-bold tracking-tight whitespace-nowrap ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        }`}
        title="Founding Vault Guardian"
      >
        <Crown className={compact ? 'w-2.5 h-2.5 text-amber-600 dark:text-amber-300' : 'w-3 h-3 text-amber-600 dark:text-amber-300'} />
        <span>Vault Guardian</span>
      </span>
    );
  }

  if (tierId === 'mock_patron') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-[#4A7C59]/40 bg-[#4A7C59]/10 dark:bg-[#4A7C59]/20 text-[#2E553A] dark:text-emerald-300 font-bold tracking-tight whitespace-nowrap ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        }`}
        title="Mock Patron"
      >
        <Shield className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
        <span>Mock Patron</span>
      </span>
    );
  }

  if (tierId === 'server_booster') {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-md border border-[#4A7C59]/35 bg-[#4A7C59]/10 dark:bg-[#4A7C59]/20 text-[#2E553A] dark:text-emerald-300 font-bold tracking-tight whitespace-nowrap ${
          compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
        }`}
        title="Server Booster"
      >
        <Zap className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
        <span>Server Booster</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold tracking-tight whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
      title="Vault Backer"
    >
      <Sparkles className={compact ? 'w-2.5 h-2.5 text-[#4A7C59]' : 'w-3 h-3 text-[#4A7C59]'} />
      <span>Vault Backer</span>
    </span>
  );
}
