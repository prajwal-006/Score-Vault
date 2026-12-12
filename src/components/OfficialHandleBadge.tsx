import React from 'react';
import { BadgeCheck, Crown, Shield, ShieldCheck, Sparkles } from 'lucide-react';
import {
  getGovernanceTierMeta,
  type AdminAccessContext,
  type AdminHierarchyMember,
  type GovernanceLevel,
  type OfficialAdminIdentity,
} from '../types/platform';
import {
  FOUNDER_USERNAME,
  isFounderEmail,
  type OfficialPublicProfile,
} from '../lib/officialIdentity';

export type OfficialTierKey =
  | 'ultimate_owner'
  | 'co_owner'
  | 'level_3_admin'
  | 'level_2_admin'
  | 'level_1_admin';

export interface OfficialTierTheme {
  key: OfficialTierKey;
  badgeLabel: string;
  roleSubtitle: string;
  authorityLine: string;
  handlePillClass: string;
  roleBadgeClass: string;
  avatarBoxClass: string;
  cardBorderClass: string;
  cardHeaderClass: string;
  accentTextClass: string;
  navChipClass: string;
}

export function isOfficialPublicProfile(
  profile?: Partial<OfficialPublicProfile> | null
): boolean {
  if (!profile) return false;
  return Boolean(profile.isOfficialAdmin || profile.usernameLower === FOUNDER_USERNAME);
}

export function resolveOfficialIdentityFromPublicProfile(
  profile?: Partial<OfficialPublicProfile> | null
): OfficialAdminIdentity | null {
  if (!profile || !isOfficialPublicProfile(profile)) return null;
  const isPrimaryFounder = Boolean(
    profile.isPrimaryFounder || profile.usernameLower === FOUNDER_USERNAME
  );
  const rawLevel = typeof profile.adminTierLevel === 'number' ? profile.adminTierLevel : isPrimaryFounder ? 0 : 3;
  const clampedLevel: GovernanceLevel =
    rawLevel <= 0 ? 0 : rawLevel === 1 ? 1 : rawLevel === 2 ? 2 : 3;
  const meta = getGovernanceTierMeta(clampedLevel, isPrimaryFounder);
  return {
    isOfficialAdmin: true,
    adminTierLevel: clampedLevel,
    isPrimaryFounder,
    adminRoleTitle: (profile.adminRoleTitle || '').trim() || meta.uniqueName,
  };
}

export function resolveOfficialIdentityFromAdminAccess(
  access?: AdminAccessContext | null
): OfficialAdminIdentity | null {
  if (!access || !access.isAdmin) return null;
  const isPrimaryFounder = Boolean(access.isPrimaryFounder || isFounderEmail(access.email));
  const clampedLevel: GovernanceLevel =
    access.isRootOwner || access.level <= 0
      ? 0
      : access.level === 1
      ? 1
      : access.level === 2
      ? 2
      : 3;
  const meta = getGovernanceTierMeta(clampedLevel, isPrimaryFounder);
  return {
    isOfficialAdmin: true,
    adminTierLevel: clampedLevel,
    isPrimaryFounder,
    adminRoleTitle: (access.roleTitle || '').trim() || meta.uniqueName,
  };
}

export function resolveOfficialIdentityForUserEmail(
  email?: string | null,
  hierarchyMembers?: AdminHierarchyMember[]
): OfficialAdminIdentity | null {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return null;
  if (isFounderEmail(clean)) {
    return {
      isOfficialAdmin: true,
      adminTierLevel: 0,
      isPrimaryFounder: true,
      adminRoleTitle: 'Ultimate Owner',
    };
  }
  if (clean === 'prajwal.gkvk@gmail.com') {
    const doc = hierarchyMembers?.find((m) => m.email.toLowerCase() === clean);
    if (!doc || doc.isActive) {
      return {
        isOfficialAdmin: true,
        adminTierLevel: 0,
        isPrimaryFounder: false,
        adminRoleTitle: doc?.roleTitle?.trim() || 'Co-Owner',
      };
    }
  }
  const member = hierarchyMembers?.find(
    (m) => m.email.toLowerCase() === clean && m.isActive
  );
  if (!member) return null;
  const clampedLevel: GovernanceLevel =
    member.level <= 0 ? 0 : member.level === 1 ? 1 : member.level === 2 ? 2 : 3;
  const meta = getGovernanceTierMeta(clampedLevel, false);
  return {
    isOfficialAdmin: true,
    adminTierLevel: clampedLevel,
    isPrimaryFounder: false,
    adminRoleTitle: (member.roleTitle || '').trim() || meta.uniqueName,
  };
}

/**
 * Strict Governance Authority Rank (lower number = higher authority):
 * 0 = Ultimate Owner (scorevault47@gmail.com)
 * 1 = Co-Owner (Level 0 Owner)
 * 2 = Level 3 Admin (Chief Commander)
 * 3 = Level 2 Admin (Operations Director)
 * 4 = Level 1 Admin (Track Moderator)
 * 5 = Standard Learner / User
 */
export function getAuthorityRankFromIdentity(
  identity?: OfficialAdminIdentity | null
): number {
  if (!identity || !identity.isOfficialAdmin) return 5;
  if (identity.isPrimaryFounder) return 0;
  if (identity.adminTierLevel <= 0) return 1;
  if (identity.adminTierLevel === 1) return 2;
  if (identity.adminTierLevel === 2) return 3;
  return 4;
}

export function getAuthorityRankFromAdminAccess(
  access?: AdminAccessContext | null
): number {
  if (!access || !access.isAdmin) return 5;
  if (access.isPrimaryFounder || isFounderEmail(access.email)) return 0;
  if (access.isRootOwner || access.level <= 0) return 1;
  if (access.level === 1) return 2;
  if (access.level === 2) return 3;
  return 4;
}

/**
 * Strict Downward-Only Supervision Rule:
 * - Anyone can view their own full details.
 * - A higher tier can view ALL details of every tier strictly below them (viewerRank < targetRank).
 * - A lower or peer tier CANNOT view private/full details of anyone above or at their tier.
 */
export function canViewerInspectTarget(
  viewerAccess: AdminAccessContext | null | undefined,
  targetIdentity: OfficialAdminIdentity | null | undefined,
  targetEmail?: string | null
): boolean {
  const viewerEmail = (viewerAccess?.email || '').trim().toLowerCase();
  const cleanTargetEmail = (targetEmail || '').trim().toLowerCase();
  if (viewerEmail && cleanTargetEmail && viewerEmail === cleanTargetEmail) {
    return true;
  }
  const viewerRank = getAuthorityRankFromAdminAccess(viewerAccess);
  const targetRank = getAuthorityRankFromIdentity(targetIdentity);
  return viewerRank < targetRank;
}

export function getOfficialTierTheme(identity: OfficialAdminIdentity): OfficialTierTheme {
  if (identity.isPrimaryFounder) {
    return {
      key: 'ultimate_owner',
      badgeLabel: 'Ultimate Owner',
      roleSubtitle: 'Founder & Sovereign Platform Authority',
      authorityLine:
        'Official Score Vault Ultimate Owner account.',
      handlePillClass:
        'bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#0F172A] text-[#FACC15] border border-[#FACC15] shadow-xs',
      roleBadgeClass:
        'bg-[#FEF9C3] dark:bg-[#FACC15]/20 text-[#854D0E] dark:text-[#FACC15] border border-[#FACC15]/80',
      avatarBoxClass:
        'bg-gradient-to-br from-[#0F172A] to-[#1E293B] text-[#FACC15] ring-2 ring-[#FACC15]',
      cardBorderClass: 'border-2 border-[#FACC15] dark:border-[#FACC15]/80',
      cardHeaderClass:
        'bg-gradient-to-br from-[#0F172A] via-[#111827] to-[#1E293B] text-white border-b border-[#FACC15]/40',
      accentTextClass: 'text-[#CA8A04] dark:text-[#FACC15]',
      navChipClass:
        'bg-[#0F172A] hover:bg-slate-900 text-[#FACC15] border border-[#FACC15]',
    };
  }

  if (identity.adminTierLevel === 0) {
    return {
      key: 'co_owner',
      badgeLabel: identity.adminRoleTitle || 'Co-Owner',
      roleSubtitle: 'Official Platform Co-Owner',
      authorityLine:
        'Official Score Vault Co-Owner account.',
      handlePillClass:
        'bg-gradient-to-r from-[#1E1B4B] to-[#312E81] text-[#FDE047] border border-amber-400/80 shadow-xs',
      roleBadgeClass:
        'bg-indigo-50 dark:bg-indigo-500/20 text-indigo-800 dark:text-amber-300 border border-indigo-300 dark:border-amber-400/50',
      avatarBoxClass:
        'bg-gradient-to-br from-[#1E1B4B] to-[#312E81] text-[#FDE047] ring-2 ring-amber-400/80',
      cardBorderClass: 'border-2 border-indigo-400/80 dark:border-amber-400/60',
      cardHeaderClass:
        'bg-gradient-to-br from-[#1E1B4B] via-[#272264] to-[#0F172A] text-white border-b border-amber-400/35',
      accentTextClass: 'text-indigo-700 dark:text-amber-300',
      navChipClass:
        'bg-[#1E1B4B] hover:bg-[#272264] text-[#FDE047] border border-amber-400/70',
    };
  }

  if (identity.adminTierLevel === 1) {
    return {
      key: 'level_3_admin',
      badgeLabel: identity.adminRoleTitle || 'Chief Commander · L3 Admin',
      roleSubtitle: 'Executive Platform Administrator (Level 3)',
      authorityLine:
        'Official Score Vault Level 3 Administrator.',
      handlePillClass:
        'bg-emerald-950 text-emerald-300 border border-emerald-400/70 shadow-xs',
      roleBadgeClass:
        'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/50',
      avatarBoxClass:
        'bg-emerald-950 text-emerald-300 ring-2 ring-emerald-400/70',
      cardBorderClass: 'border-2 border-emerald-400/70 dark:border-emerald-500/60',
      cardHeaderClass:
        'bg-gradient-to-br from-emerald-950 via-[#064E3B] to-slate-950 text-white border-b border-emerald-400/30',
      accentTextClass: 'text-emerald-700 dark:text-emerald-400',
      navChipClass:
        'bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-400/70',
    };
  }

  if (identity.adminTierLevel === 2) {
    return {
      key: 'level_2_admin',
      badgeLabel: identity.adminRoleTitle || 'Operations Director · L2 Admin',
      roleSubtitle: 'Operations Administrator (Level 2)',
      authorityLine:
        'Official Score Vault Level 2 Administrator.',
      handlePillClass:
        'bg-sky-950 text-sky-200 border border-sky-400/70 shadow-xs',
      roleBadgeClass:
        'bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-500/50',
      avatarBoxClass:
        'bg-sky-950 text-sky-200 ring-2 ring-sky-400/70',
      cardBorderClass: 'border-2 border-sky-400/70 dark:border-sky-500/60',
      cardHeaderClass:
        'bg-gradient-to-br from-sky-950 via-[#0C4A6E] to-slate-950 text-white border-b border-sky-400/30',
      accentTextClass: 'text-sky-700 dark:text-sky-400',
      navChipClass:
        'bg-sky-950 hover:bg-sky-900 text-sky-200 border border-sky-400/70',
    };
  }

  return {
    key: 'level_1_admin',
    badgeLabel: identity.adminRoleTitle || 'Track Moderator · L1 Admin',
    roleSubtitle: 'Official Track Moderator (Level 1)',
    authorityLine:
      'Official Score Vault Level 1 Administrator.',
    handlePillClass:
      'bg-violet-950 text-violet-200 border border-violet-400/70 shadow-xs',
    roleBadgeClass:
      'bg-violet-50 dark:bg-violet-500/15 text-violet-800 dark:text-violet-300 border border-violet-300 dark:border-violet-500/50',
    avatarBoxClass:
      'bg-violet-950 text-violet-200 ring-2 ring-violet-400/70',
    cardBorderClass: 'border-2 border-violet-400/70 dark:border-violet-500/60',
    cardHeaderClass:
      'bg-gradient-to-br from-violet-950 via-[#3B0764] to-slate-950 text-white border-b border-violet-400/30',
    accentTextClass: 'text-violet-700 dark:text-violet-300',
    navChipClass:
      'bg-violet-950 hover:bg-violet-900 text-violet-200 border border-violet-400/70',
  };
}

export const OfficialTierIcon: React.FC<{
  identity: OfficialAdminIdentity;
  className?: string;
}> = ({ identity, className = 'w-3.5 h-3.5' }) => {
  if (identity.isPrimaryFounder) return <Crown className={className} />;
  if (identity.adminTierLevel === 0) return <Sparkles className={className} />;
  if (identity.adminTierLevel === 1) return <ShieldCheck className={className} />;
  if (identity.adminTierLevel === 2) return <BadgeCheck className={className} />;
  return <Shield className={className} />;
};

export const OfficialHandlePill: React.FC<{
  handle: string;
  identity: OfficialAdminIdentity;
  showRole?: boolean;
  size?: 'xs' | 'sm' | 'md';
}> = ({ handle, identity, showRole = true, size = 'sm' }) => {
  const theme = getOfficialTierTheme(identity);
  const sizeClasses =
    size === 'xs'
      ? 'px-2 py-0.5 text-[11px] gap-1'
      : size === 'md'
      ? 'px-3 py-1 text-sm gap-1.5'
      : 'px-2.5 py-0.5 text-xs gap-1.5';
  const iconSize = size === 'xs' ? 'w-3 h-3' : size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center rounded-lg font-mono font-extrabold tracking-tight ${sizeClasses} ${theme.handlePillClass}`}
      >
        <OfficialTierIcon identity={identity} className={`${iconSize} shrink-0`} />
        <span>@{handle}</span>
      </span>
      {showRole && (
        <span
          className={`inline-flex items-center gap-1 rounded-md font-semibold ${
            size === 'xs' ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
          } ${theme.roleBadgeClass}`}
        >
          <BadgeCheck className="w-3 h-3 shrink-0" />
          <span>{theme.badgeLabel}</span>
        </span>
      )}
    </span>
  );
};
