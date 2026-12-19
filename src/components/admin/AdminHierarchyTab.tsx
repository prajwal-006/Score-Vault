import { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  ChevronRight,
  Crown,
  Edit3,
  Eye,
  GitBranch,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  deleteAdminHierarchyMember,
  upsertAdminHierarchyMember,
} from '../../lib/platformService';
import {
  blockDigitsKeyDown,
  NAME_RULE_HINT,
  sanitizeNameInput,
} from '../../lib/inputValidation';
import {
  ADMIN_PERMISSION_META,
  ALL_ADMIN_PERMISSIONS,
  applyDriveAccessLevelToPermissions,
  BOOTSTRAP_ADMIN_EMAIL,
  BOOTSTRAP_CO_OWNER_EMAIL,
  DRIVE_ACCESS_LEVELS,
  DRIVE_ACCESS_META,
  DRIVE_ACCESS_RANK,
  DRIVE_SHEET_PERMISSIONS,
  GOVERNANCE_TIERS,
  formatDateShort,
  getEffectiveDriveAccessLevel,
  getGovernanceTierMeta,
  getMaxGrantableDriveAccessLevel,
  type AdminAccessContext,
  type AdminAuditLog,
  type AdminHierarchyMember,
  type AdminPermission,
  type DriveAccessLevel,
  type GovernanceLevel,
} from '../../types/platform';
import { DoubleConfirmModal, type DoubleConfirmSpec } from './DoubleConfirmModal';
import {
  VisualDataTree,
  type VisualTreeAction,
  type VisualTreeNode,
} from './VisualDataTree';

interface AdminHierarchyTabProps {
  adminAccess: AdminAccessContext;
  members: AdminHierarchyMember[];
  auditLogs: AdminAuditLog[];
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

interface MemberDraft {
  existingMember: AdminHierarchyMember | null;
  parentMember: AdminHierarchyMember | null;
  email: string;
  displayName: string;
  roleTitle: string;
  targetLevel: GovernanceLevel;
  permissions: AdminPermission[];
  driveAccessLevel: DriveAccessLevel;
  isActive: boolean;
}

function getTierBadgeStyle(level: number, isFounder: boolean): string {
  if (level === 0 && isFounder) {
    return 'bg-[#0F172A] text-[#FACC15] border border-[#FACC15]/50';
  }
  if (level === 0) {
    return 'bg-[#FEF9C3] text-[#0F172A] border border-[#EAB308]/50 dark:bg-amber-950/60 dark:text-[#FACC15] dark:border-amber-500/40';
  }
  if (level === 1) {
    return 'bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700/60';
  }
  if (level === 2) {
    return 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700/60';
  }
  return 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
}

export function AdminHierarchyTab({
  adminAccess,
  members,
  auditLogs,
  onNotify,
}: AdminHierarchyTabProps) {
  const [subView, setSubView] = useState<'tree' | 'audit'>('tree');
  const [draft, setDraft] = useState<MemberDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [doubleConfirm, setDoubleConfirm] = useState<DoubleConfirmSpec | null>(null);

  // Audit filter state
  const [auditScope, setAuditScope] = useState<'all_below' | 'direct' | 'mine'>('all_below');
  const [auditActorFilter, setAuditActorFilter] = useState<string>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const myEmail = adminAccess.email.toLowerCase();
  const myGovernanceLevel = (
    adminAccess.isRootOwner || adminAccess.level === 0
      ? 0
      : adminAccess.level === 1
      ? 1
      : adminAccess.level === 2
      ? 2
      : 3
  ) as GovernanceLevel;
  const myTierMeta = getGovernanceTierMeta(myGovernanceLevel, Boolean(adminAccess.isPrimaryFounder));
  const allowedTargetLevels = myTierMeta.canDelegateTo;

  const canDelegate =
    allowedTargetLevels.length > 0 &&
    (adminAccess.isRootOwner || adminAccess.permissions.includes('manage_team'));

  const myMaxDriveLevel = getMaxGrantableDriveAccessLevel(adminAccess);
  const myMaxDriveRank = DRIVE_ACCESS_RANK[myMaxDriveLevel];

  const delegatablePermissions = useMemo(() => {
    const drivePermSet = new Set<AdminPermission>(DRIVE_SHEET_PERMISSIONS);
    const pool = ALL_ADMIN_PERMISSIONS.filter((p) => !drivePermSet.has(p));
    if (adminAccess.isRootOwner || myGovernanceLevel === 0) return pool;
    const mine = new Set(adminAccess.permissions);
    return pool.filter((p) => mine.has(p));
  }, [adminAccess, myGovernanceLevel]);

  const isViewerPrimaryFounder = Boolean(adminAccess.isPrimaryFounder);

  // Normalized hierarchy map enforcing strict downward-only visibility:
  // - Ultimate Owner sees every Co-Owner and Admin below them.
  // - Co-Owners & lower-level Admins NEVER see details of anyone above them (only self + subordinates below).
  const normalizedMembers = useMemo(() => {
    const rootEmail = BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
    const coOwnerEmail = BOOTSTRAP_CO_OWNER_EMAIL.toLowerCase();
    const map = new Map<string, AdminHierarchyMember>();
    for (const m of members) {
      const emailLower = m.email.toLowerCase();
      const isUltimate = emailLower === rootEmail;
      // Never expose Ultimate Owner details to non-founders
      if (isUltimate && !isViewerPrimaryFounder) continue;
      // Never expose peer/higher tiers above the viewer
      if (
        !isViewerPrimaryFounder &&
        emailLower !== myEmail &&
        m.level <= myGovernanceLevel &&
        !(m.ancestorPath || []).map((e) => e.toLowerCase()).includes(myEmail)
      ) {
        continue;
      }

      const isBuiltInCo = emailLower === coOwnerEmail;
      const rawParent = (m.parentEmail || '').toLowerCase();
      const rawAncestors = (m.ancestorPath || []).map((e) => e.toLowerCase());
      map.set(emailLower, {
        ...m,
        email: emailLower,
        level: isUltimate ? 0 : m.level,
        roleTitle: isUltimate
          ? 'Ultimate Owner'
          : isBuiltInCo && m.roleTitle === 'Vault Founder (Primary Owner)'
          ? 'Co-Owner'
          : m.roleTitle,
        parentEmail: isUltimate ? '' : isBuiltInCo && !rawParent ? rootEmail : rawParent,
        ancestorPath: isUltimate
          ? []
          : isBuiltInCo && rawAncestors.length === 0
          ? [rootEmail]
          : rawAncestors,
      });
    }
    if (isViewerPrimaryFounder && !map.has(rootEmail)) {
      map.set(rootEmail, {
        id: rootEmail,
        email: rootEmail,
        displayName: adminAccess.displayName || 'Score Vault Ultimate Owner',
        roleTitle: 'Ultimate Owner',
        level: 0,
        parentEmail: '',
        ancestorPath: [],
        permissions: [...ALL_ADMIN_PERMISSIONS],
        isActive: true,
        createdBy: rootEmail,
      });
    }
    if (myEmail === coOwnerEmail && !map.has(coOwnerEmail)) {
      map.set(coOwnerEmail, {
        id: coOwnerEmail,
        email: coOwnerEmail,
        displayName: adminAccess.displayName || 'Co-Owner',
        roleTitle: 'Co-Owner',
        level: 0,
        parentEmail: rootEmail,
        ancestorPath: [rootEmail],
        permissions: [...ALL_ADMIN_PERMISSIONS],
        isActive: true,
        createdBy: rootEmail,
      });
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        a.level - b.level ||
        (a.email === rootEmail
          ? -1
          : b.email === rootEmail
          ? 1
          : a.email === coOwnerEmail
          ? -1
          : b.email === coOwnerEmail
          ? 1
          : a.email.localeCompare(b.email))
    );
  }, [members, adminAccess, isViewerPrimaryFounder, myGovernanceLevel, myEmail]);

  const memberByEmail = useMemo(
    () => new Map(normalizedMembers.map((m) => [m.email, m])),
    [normalizedMembers]
  );

  const tierCounts = useMemo(() => {
    const counts: Record<GovernanceLevel, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const m of normalizedMembers) {
      if (!m.isActive) continue;
      const lvl = (m.level <= 0 ? 0 : m.level === 1 ? 1 : m.level === 2 ? 2 : 3) as GovernanceLevel;
      counts[lvl] += 1;
    }
    return counts;
  }, [normalizedMembers]);

  const membersByParent = useMemo(() => {
    const map = new Map<string, AdminHierarchyMember[]>();
    for (const m of normalizedMembers) {
      const parentKey =
        m.parentEmail && memberByEmail.has(m.parentEmail) ? m.parentEmail : '__root__';
      const arr = map.get(parentKey) || [];
      arr.push(m);
      map.set(parentKey, arr);
    }
    return map;
  }, [normalizedMembers, memberByEmail]);

  // Tree roots visible to current admin:
  // - Ultimate Owner sees the entire organization tree starting at themselves.
  // - Co-Owners & Admins see ONLY themselves and every subordinate strictly below them.
  const visibleRoots = useMemo(() => {
    if (isViewerPrimaryFounder) {
      const roots = normalizedMembers.filter(
        (m) => !m.parentEmail || !memberByEmail.has(m.parentEmail) || m.parentEmail === m.email
      );
      return roots.length > 0 ? roots : normalizedMembers.slice(0, 1);
    }
    if (myGovernanceLevel === 0) {
      const roots = normalizedMembers.filter(
        (m) => m.email === myEmail || !m.parentEmail || !memberByEmail.has(m.parentEmail)
      );
      return roots.length > 0 ? roots : normalizedMembers.slice(0, 1);
    }
    const selfNode = memberByEmail.get(myEmail);
    if (selfNode) return [selfNode];
    return [
      {
        id: myEmail,
        email: myEmail,
        displayName: adminAccess.displayName || myEmail,
        roleTitle: adminAccess.roleTitle || myTierMeta.uniqueName,
        level: myGovernanceLevel,
        parentEmail: '',
        ancestorPath: [],
        permissions: adminAccess.permissions,
        isActive: true,
        createdBy: myEmail,
      },
    ];
  }, [normalizedMembers, memberByEmail, adminAccess, isViewerPrimaryFounder, myEmail, myGovernanceLevel, myTierMeta.uniqueName]);

  const directReportsCount = useMemo(
    () => normalizedMembers.filter((m) => m.parentEmail === myEmail && m.email !== myEmail).length,
    [normalizedMembers, myEmail]
  );

  const totalBelowMeCount = useMemo(
    () =>
      normalizedMembers.filter(
        (m) => m.email !== myEmail && (adminAccess.isRootOwner || m.ancestorPath.includes(myEmail))
      ).length,
    [normalizedMembers, myEmail, adminAccess.isRootOwner]
  );

  const eligibleParentNodes = useMemo(
    () => normalizedMembers.filter((m) => m.level < 3 && m.isActive),
    [normalizedMembers]
  );

  const canManageNode = (member: AdminHierarchyMember): boolean => {
    if (!canDelegate) return false;
    if (member.email === myEmail) return false;
    if (member.email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) return false;
    if (adminAccess.isRootOwner || myGovernanceLevel === 0) return true;
    return member.level > myGovernanceLevel && member.ancestorPath.includes(myEmail);
  };

  // Compute valid authority levels that can be appointed beneath a specific parent node
  const getAllowedLevelsForParent = (parentNode: AdminHierarchyMember | null): GovernanceLevel[] => {
    if (!parentNode) return allowedTargetLevels;
    if (adminAccess.isRootOwner || myGovernanceLevel === 0) {
      if (parentNode.level <= 0) {
        return parentNode.email === myEmail ? [0, 1, 2, 3] : [1, 2, 3];
      }
      if (parentNode.level === 1) return [2, 3];
      if (parentNode.level === 2) return [3];
      return [];
    }
    return allowedTargetLevels.filter((lvl) => lvl > parentNode.level);
  };

  const openAppointForm = (
    presetLevel?: GovernanceLevel,
    parentNode: AdminHierarchyMember | null = null
  ) => {
    const resolvedParent = parentNode ?? memberByEmail.get(myEmail) ?? null;
    const validLevels = getAllowedLevelsForParent(resolvedParent);
    if (validLevels.length === 0) {
      onNotify('Cannot add subordinate nodes beneath a Level 1 Admin.', 'error');
      return;
    }

    const defaultLevel: GovernanceLevel =
      presetLevel !== undefined && validLevels.includes(presetLevel)
        ? presetLevel
        : validLevels[0];
    const tierInfo = getGovernanceTierMeta(defaultLevel, false);
    const starterPerms: AdminPermission[] =
      defaultLevel === 0
        ? [...ALL_ADMIN_PERMISSIONS]
        : delegatablePermissions.includes('manage_questions')
        ? ['view_overview', 'manage_questions']
        : delegatablePermissions
            .filter((p) => !(defaultLevel === 3 && p === 'manage_team'))
            .slice(0, 2);

    const defaultDriveLevel: DriveAccessLevel = defaultLevel === 0 ? 'edit' : 'none';
    setDraft({
      existingMember: null,
      parentMember: resolvedParent,
      email: '',
      displayName: '',
      roleTitle: tierInfo.uniqueName,
      targetLevel: defaultLevel,
      permissions: starterPerms,
      driveAccessLevel: defaultDriveLevel,
      isActive: true,
    });
    setSubView('tree');
  };

  const openEditForm = (member: AdminHierarchyMember) => {
    const lvl = (
      member.level <= 0 ? 0 : member.level === 1 ? 1 : member.level === 2 ? 2 : 3
    ) as GovernanceLevel;
    const existingDrive = getEffectiveDriveAccessLevel(member, lvl === 0);
    const clampedDrive: DriveAccessLevel =
      lvl === 0
        ? 'edit'
        : DRIVE_ACCESS_RANK[existingDrive] > myMaxDriveRank
        ? myMaxDriveLevel
        : existingDrive;
    setDraft({
      existingMember: member,
      parentMember: member.parentEmail ? memberByEmail.get(member.parentEmail) ?? null : null,
      email: member.email,
      displayName: member.displayName,
      roleTitle: member.roleTitle,
      targetLevel: lvl,
      permissions:
        lvl === 0
          ? [...ALL_ADMIN_PERMISSIONS]
          : member.permissions.filter(
              (p) => delegatablePermissions.includes(p) && !(lvl === 3 && p === 'manage_team')
            ),
      driveAccessLevel: clampedDrive,
      isActive: member.isActive,
    });
    setSubView('tree');
  };

  const handleDraftParentChange = (nextParentEmail: string) => {
    if (!draft) return;
    const nextParent = memberByEmail.get(nextParentEmail) ?? null;
    const validLevels = getAllowedLevelsForParent(nextParent);
    const nextLevel = validLevels.includes(draft.targetLevel)
      ? draft.targetLevel
      : validLevels[0] ?? 3;
    const nextTierInfo = getGovernanceTierMeta(nextLevel, false);
    const prevTierDefault = getGovernanceTierMeta(draft.targetLevel, false).uniqueName;

    setDraft({
      ...draft,
      parentMember: nextParent,
      targetLevel: nextLevel,
      roleTitle:
        !draft.roleTitle.trim() || draft.roleTitle.trim() === prevTierDefault
          ? nextTierInfo.uniqueName
          : draft.roleTitle,
      driveAccessLevel: nextLevel === 0 ? 'edit' : draft.driveAccessLevel,
      permissions:
        nextLevel === 0
          ? [...ALL_ADMIN_PERMISSIONS]
          : nextLevel === 3
          ? draft.permissions.filter((p) => p !== 'manage_team')
          : draft.permissions,
    });
  };

  const handleDraftLevelChange = (nextLevel: GovernanceLevel) => {
    if (!draft) return;
    const prevTierDefault = getGovernanceTierMeta(draft.targetLevel, false).uniqueName;
    const nextTierInfo = getGovernanceTierMeta(nextLevel, false);
    const shouldUpdateTitle =
      !draft.roleTitle.trim() || draft.roleTitle.trim() === prevTierDefault;

    let nextPerms = draft.permissions;
    if (nextLevel === 0) {
      nextPerms = [...ALL_ADMIN_PERMISSIONS];
    } else if (nextLevel === 3) {
      nextPerms = draft.permissions.filter((p) => p !== 'manage_team');
    } else if (draft.targetLevel === 0) {
      nextPerms = delegatablePermissions.filter((p) => p !== 'manage_team');
    }

    const nextDrive: DriveAccessLevel =
      nextLevel === 0
        ? 'edit'
        : DRIVE_ACCESS_RANK[draft.driveAccessLevel] > myMaxDriveRank
        ? myMaxDriveLevel
        : draft.driveAccessLevel;

    setDraft({
      ...draft,
      targetLevel: nextLevel,
      roleTitle: shouldUpdateTitle ? nextTierInfo.uniqueName : draft.roleTitle,
      driveAccessLevel: nextDrive,
      permissions: nextPerms,
    });
  };

  const toggleDraftPermission = (perm: AdminPermission) => {
    if (!draft || draft.targetLevel === 0) return;
    if (draft.targetLevel === 3 && perm === 'manage_team') return;
    const exists = draft.permissions.includes(perm);
    const next = exists
      ? draft.permissions.filter((p) => p !== perm)
      : [...draft.permissions, perm];
    setDraft({ ...draft, permissions: next });
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    try {
      const effectiveDrive: DriveAccessLevel =
        draft.targetLevel === 0 ? 'edit' : draft.driveAccessLevel;
      const basePerms =
        draft.targetLevel === 0
          ? [...ALL_ADMIN_PERMISSIONS]
          : draft.targetLevel === 3
          ? draft.permissions.filter((p) => p !== 'manage_team')
          : draft.permissions;
      const finalPerms = applyDriveAccessLevelToPermissions(basePerms, effectiveDrive);

      await upsertAdminHierarchyMember({
        actor: adminAccess,
        email: draft.email,
        displayName: draft.displayName,
        roleTitle: draft.roleTitle,
        targetLevel: draft.targetLevel,
        permissions: finalPerms,
        driveAccessLevel: effectiveDrive,
        isActive: draft.isActive,
        existingMember: draft.existingMember,
        parentMember: draft.existingMember ? undefined : draft.parentMember,
      });

      const targetMeta = getGovernanceTierMeta(draft.targetLevel, false);
      onNotify(
        draft.existingMember
          ? `Updated ${targetMeta.shortBadge} access for ${draft.displayName || draft.email}.`
          : `Added ${draft.displayName || draft.email} as ${targetMeta.shortBadge} in your organization tree.`
      );
      setDraft(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save hierarchy member.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const requestDeleteMember = (member: AdminHierarchyMember) => {
    if (member.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      onNotify('Ultimate Owner (scorevault47@gmail.com) cannot be removed by anyone.', 'error');
      return;
    }
    const tierInfo = getGovernanceTierMeta(member.level, false);
    setDoubleConfirm({
      tone: 'danger',
      step1Title: `Remove ${member.displayName} (${tierInfo.shortBadge})`,
      step1Question: `Are you sure you want to remove "${member.displayName}" (${member.email}) from ${tierInfo.shortBadge} · ${tierInfo.uniqueName}? They will immediately become a standard Learner account.`,
      step1Details: [
        { label: 'Member', value: `${member.displayName} (${member.email})` },
        { label: 'Authority Tier', value: `${tierInfo.shortBadge} · ${member.roleTitle}` },
        { label: 'Assigned Rights', value: `${member.permissions.length} permission(s)` },
      ],
      step1NextLabel: 'Yes, Continue to Final Check',
      step2Title: 'Final Security Confirmation',
      step2Warning: `Removing ${member.email} revokes all ${member.permissions.length} admin permission(s) immediately.`,
      step2Impacts: [
        'Admin Console access is revoked immediately on next action or reload.',
        'Historical audit logs of their past changes remain preserved for upward supervision.',
        'You can re-appoint them to any permitted tier later if needed.',
      ],
      step2AcknowledgeLabel: `I confirm I want to revoke ${tierInfo.shortBadge} access for ${member.email}.`,
      step2ConfirmLabel: `Remove ${tierInfo.shortBadge}`,
      onConfirm: async () => {
        try {
          await deleteAdminHierarchyMember(member.email);
          onNotify(`Removed ${member.email} from the organization tree.`);
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Could not remove member.', 'error');
        }
      },
    });
  };

  // Build recursive VisualDataTree nodes for the Organization Command Tree
  const orgTreeRoots = useMemo<VisualTreeNode<AdminHierarchyMember>[]>(() => {
    const visited = new Set<string>();

    const buildOrgNode = (member: AdminHierarchyMember): VisualTreeNode<AdminHierarchyMember> => {
      visited.add(member.email);
      const rawChildren = (membersByParent.get(member.email) || [])
        .filter((c) => c.email !== member.email && !visited.has(c.email))
        .sort((a, b) => a.level - b.level || a.displayName.localeCompare(b.displayName));

      const isMe = member.email === myEmail;
      const isPrimaryFounder = member.email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
      const tierInfo = getGovernanceTierMeta(member.level, isPrimaryFounder);
      const editable = canManageNode(member);

      const canAddUnderThisNode =
        canDelegate &&
        member.level < 3 &&
        member.isActive &&
        (adminAccess.isRootOwner || myGovernanceLevel === 0 || member.email === myEmail);

      const accent: VisualTreeNode['accent'] = isPrimaryFounder
        ? 'root'
        : member.level === 0
        ? 'gold'
        : member.level === 1
        ? 'amber'
        : member.level === 2
        ? 'emerald'
        : 'slate';

      const actions: VisualTreeAction[] = [];
      if (canAddUnderThisNode) {
        if ((adminAccess.isRootOwner || myGovernanceLevel === 0) && member.email === myEmail && member.level === 0) {
          actions.push({
            id: `add-coowner-${member.email}`,
            label: 'Co-Owner',
            tone: 'dark',
            icon: <Crown className="w-3 h-3" />,
            onClick: () => openAppointForm(0, member),
            title: `Appoint a Co-Owner under ${member.displayName}`,
          });
        }
        actions.push({
          id: `add-child-${member.email}`,
          label: member.level === 0 ? 'Add Admin' : 'Add Report',
          tone: 'primary',
          icon: <UserPlus className="w-3 h-3" />,
          onClick: () =>
            openAppointForm(
              member.level === 0 ? 1 : ((member.level + 1) as GovernanceLevel),
              member
            ),
          title: `Add a subordinate reporting under ${member.displayName}`,
        });
      }

      const iconActions: VisualTreeAction[] = editable
        ? [
            {
              id: `edit-${member.email}`,
              label: 'Edit Access',
              icon: <Edit3 className="w-3.5 h-3.5" />,
              onClick: () => openEditForm(member),
              title: `Edit ${member.displayName}'s tier & permissions`,
            },
            {
              id: `del-${member.email}`,
              label: 'Remove',
              tone: 'danger',
              icon: <Trash2 className="w-3.5 h-3.5" />,
              onClick: () => requestDeleteMember(member),
              title: `Remove ${member.displayName}`,
            },
          ]
        : [];

      const nodeDriveLevel = getEffectiveDriveAccessLevel(member, member.level === 0);
      const meta: string[] = [
        member.level === 0 ? 'Full Control' : `${member.permissions.length} perms`,
        nodeDriveLevel !== 'none'
          ? `Drive: ${DRIVE_ACCESS_META[nodeDriveLevel].shortLabel}`
          : 'Drive: Off',
        ...(rawChildren.length > 0
          ? [`${rawChildren.length} ${rawChildren.length === 1 ? 'report' : 'reports'}`]
          : []),
      ];

      return {
        id: member.email,
        parentId: member.parentEmail || null,
        kindLabel: `${tierInfo.shortBadge}${isMe ? ' · You' : ''}`,
        title: member.displayName,
        subtitle: `${member.roleTitle} · ${member.email}`,
        meta,
        accent,
        highlight: isMe && !isPrimaryFounder,
        paused: !member.isActive,
        actions,
        iconActions,
        children: rawChildren.map((child) => buildOrgNode(child)),
        raw: member,
      };
    };

    return visibleRoots.filter((r) => !visited.has(r.email)).map((r) => buildOrgNode(r));
  }, [
    visibleRoots,
    membersByParent,
    myEmail,
    canDelegate,
    adminAccess.isRootOwner,
    myGovernanceLevel,
  ]);

  // Audit Log Filtering
  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      const actorLower = (log.actorEmail || '').toLowerCase();
      const parentLower = (log.parentEmail || '').toLowerCase();
      if (auditScope === 'direct') {
        if (parentLower !== myEmail) return false;
      } else if (auditScope === 'mine') {
        if (actorLower !== myEmail) return false;
      } else {
        if (!adminAccess.isRootOwner && actorLower === myEmail) return false;
      }

      if (auditActorFilter !== 'all' && actorLower !== auditActorFilter) return false;
      if (!q) return true;
      return (
        log.actorName.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.targetLabel.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditScope, auditActorFilter, auditSearch, myEmail, adminAccess.isRootOwner]);

  const auditActorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const log of auditLogs) {
      const isFounder = log.actorEmail.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
      const tier = getGovernanceTierMeta(log.actorLevel, isFounder);
      map.set(log.actorEmail.toLowerCase(), `${log.actorName} (${tier.shortBadge})`);
    }
    return Array.from(map.entries());
  }, [auditLogs]);

  const draftValidLevels = useMemo(
    () => (draft ? getAllowedLevelsForParent(draft.parentMember) : allowedTargetLevels),
    [draft, allowedTargetLevels]
  );

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[#0F172A] text-white p-5 sm:p-6 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#FACC15] text-[#0F172A] flex items-center justify-center shrink-0">
            <GitBranch className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
              Organization Command Tree
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Build your reporting structure visually: click{' '}
              <span className="text-[#FACC15] font-semibold">+ Add Admin</span> or{' '}
              <span className="text-[#FACC15] font-semibold">+ Add Report</span> directly on any
              node in the tree.
            </p>
          </div>
        </div>

        {canDelegate && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {myGovernanceLevel === 0 && (
              <button
                type="button"
                onClick={() => openAppointForm(0)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#FACC15] bg-white/10 hover:bg-white/15 border border-white/15 rounded-xl cursor-pointer whitespace-nowrap"
              >
                <Crown className="w-3.5 h-3.5" />
                Add Co-Owner
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                openAppointForm(myGovernanceLevel === 0 ? 1 : allowedTargetLevels[0] ?? 3)
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Appoint Admin
            </button>
          </div>
        )}
      </div>

      {/* Compact 4-Tier Governance Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
        {([0, 1, 2, 3] as GovernanceLevel[]).map((lvl) => {
          const meta = GOVERNANCE_TIERS[lvl];
          const isMine = myGovernanceLevel === lvl;
          const canAddThisTier = canDelegate && allowedTargetLevels.includes(lvl);
          return (
            <div
              key={lvl}
              className={`bg-white dark:bg-slate-900 border rounded-xl p-3.5 flex flex-col justify-between gap-2 ${
                isMine
                  ? 'border-[#EAB308] ring-1 ring-[#FACC15]/40'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md ${getTierBadgeStyle(
                      lvl,
                      lvl === 0
                    )}`}
                  >
                    {lvl === 0 && <Crown className="w-3 h-3" />}
                    {meta.tierLabel}
                  </span>
                  <span className="font-mono text-base font-extrabold text-[#0F172A] dark:text-white tabular-nums">
                    {tierCounts[lvl]}
                  </span>
                </div>
                <p className="text-xs font-bold text-[#0F172A] dark:text-white pt-0.5">
                  {meta.uniqueName}
                </p>
              </div>
              {canAddThisTier && (
                <button
                  type="button"
                  onClick={() => openAppointForm(lvl)}
                  className="text-[11px] font-bold text-amber-700 dark:text-[#FACC15] hover:underline text-left cursor-pointer"
                >
                  + Add {lvl === 0 ? 'Co-Owner' : meta.tierLabel}
                </button>
              )}
            </div>
          );
        })}

        <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-col justify-between gap-2">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                <Users className="w-3 h-3" />
                Learners
              </span>
              <span className="text-[11px] font-mono text-slate-500">Base</span>
            </div>
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200 pt-0.5">
              Standard Users
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              {totalBelowMeCount} supervised · {directReportsCount} direct
            </p>
          </div>
        </div>
      </div>

      {/* Sub-View Switcher */}
      <div className="inline-flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setSubView('tree')}
          className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-colors ${
            subView === 'tree'
              ? 'bg-[#0F172A] text-[#FACC15]'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
          }`}
        >
          <GitBranch className="w-3.5 h-3.5" />
          Organization Tree ({normalizedMembers.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView('audit')}
          className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-colors ${
            subView === 'audit'
              ? 'bg-[#0F172A] text-[#FACC15]'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          Activity Monitor ({auditLogs.length})
        </button>
      </div>

      {/* Appoint / Edit Member Form */}
      {draft && (
        <form
          onSubmit={(e) => void handleSaveMember(e)}
          className="bg-white dark:bg-slate-900 border-2 border-[#FACC15] rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-extrabold text-[#0F172A] dark:text-white">
                {draft.existingMember
                  ? `Edit Member: ${draft.existingMember.email}`
                  : `Add ${getGovernanceTierMeta(draft.targetLevel, false).shortBadge} to Organization Tree`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {draft.existingMember
                  ? 'Update authority tier, permissions, or active status.'
                  : draft.parentMember
                  ? `Reporting directly under ${draft.parentMember.displayName} (${draft.parentMember.email}).`
                  : 'They sign in with this Google or verified Email account and automatically receive access.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="p-1 text-slate-400 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Parent Node Selector (for Owners creating a new member under any eligible tree node) */}
          {!draft.existingMember && (adminAccess.isRootOwner || myGovernanceLevel === 0) && (
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Reports To (Parent Node in Tree)
              </label>
              <select
                value={draft.parentMember?.email || myEmail}
                onChange={(e) => handleDraftParentChange(e.target.value)}
                className="w-full sm:max-w-md px-3.5 py-2 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
              >
                {eligibleParentNodes.map((node) => {
                  const isFounder = node.email === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
                  const meta = getGovernanceTierMeta(node.level, isFounder);
                  return (
                    <option key={node.email} value={node.email}>
                      {node.displayName} ({meta.shortBadge}) — {node.email}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Authority Tier Picker */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200">
              Select Authority Tier
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {(draft.existingMember ? allowedTargetLevels : draftValidLevels).map((lvl) => {
                const info = getGovernanceTierMeta(lvl, false);
                const selected = draft.targetLevel === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => handleDraftLevelChange(lvl)}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'border-[#EAB308] bg-[#FEFCE8] dark:bg-amber-950/40 ring-1 ring-[#FACC15]/50'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-extrabold text-[#0F172A] dark:text-white">
                        {info.shortBadge}
                      </span>
                      {lvl === 0 && <Crown className="w-3.5 h-3.5 text-[#EAB308]" />}
                    </div>
                    <p className="text-[11px] font-bold text-amber-700 dark:text-[#FACC15] mt-0.5">
                      {info.uniqueName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-1">
                      {lvl === 0
                        ? 'Full owner control · Can add Co-Owners & Admins'
                        : lvl === 1
                        ? 'Senior admin · Can delegate to L2 & L1'
                        : lvl === 2
                        ? 'Operations admin · Can delegate to L1'
                        : 'Frontline admin · Directly above Learners'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Account Email Address
              </label>
              <input
                type="email"
                required
                disabled={Boolean(draft.existingMember)}
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                placeholder="teammate@gmail.com"
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl disabled:opacity-60 focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Full Name{' '}
                <span className="font-normal text-[10px] text-slate-500">({NAME_RULE_HINT})</span>
              </label>
              <input
                type="text"
                required
                pattern="[^\d]{2,80}"
                title={NAME_RULE_HINT}
                value={draft.displayName}
                onKeyDown={blockDigitsKeyDown}
                onChange={(e) =>
                  setDraft({ ...draft, displayName: sanitizeNameInput(e.target.value) })
                }
                placeholder="e.g., Arjun Mehta"
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Display Title
              </label>
              <input
                type="text"
                required
                value={draft.roleTitle}
                onChange={(e) => setDraft({ ...draft, roleTitle: e.target.value })}
                placeholder={getGovernanceTierMeta(draft.targetLevel, false).uniqueName}
                className="w-full px-3.5 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white rounded-xl focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
              />
            </div>
          </div>

          {/* Permissions Matrix */}
          {draft.targetLevel === 0 ? (
            <div className="bg-[#FEFCE8] dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl p-4 flex items-start gap-3">
              <Crown className="w-4 h-4 text-[#CA8A04] shrink-0 mt-0.5" />
              <div className="text-xs text-amber-950 dark:text-amber-100 space-y-1">
                <p className="font-bold">Unrestricted Co-Owner Authority</p>
                <p className="text-amber-900/90 dark:text-amber-200/80 leading-relaxed">
                  Co-Owners automatically receive all {ALL_ADMIN_PERMISSIONS.length} platform
                  permissions and can appoint Co-Owners and Admins anywhere in the tree. The
                  Primary Founder account can never be edited or removed.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Tiered Google Drive & Sheets Access Selector (enforced ceiling) */}
              <div className="rounded-[12px] border border-[#3B5BDB]/20 dark:border-[#60A5FA]/30 bg-[#EEF2FF]/50 dark:bg-[#172554]/30 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                      Google Drive &amp; Sheets Access Level
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Your ceiling:{' '}
                      <span className="font-semibold text-[#3B5BDB] dark:text-[#93C5FD]">
                        {DRIVE_ACCESS_META[myMaxDriveLevel].label}
                      </span>{' '}
                      (you can only grant equal or lower access).
                    </p>
                  </div>
                  <span className="inline-flex items-center rounded-full border border-[#3B5BDB]/30 bg-white dark:bg-slate-900 px-2.5 py-0.5 text-[11px] font-semibold text-[#3B5BDB] dark:text-[#93C5FD]">
                    Selected: {DRIVE_ACCESS_META[draft.driveAccessLevel].shortLabel}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {DRIVE_ACCESS_LEVELS.map((lvl) => {
                    const meta = DRIVE_ACCESS_META[lvl];
                    const exceedsMyCeiling = DRIVE_ACCESS_RANK[lvl] > myMaxDriveRank;
                    const active = draft.driveAccessLevel === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        disabled={exceedsMyCeiling}
                        onClick={() => setDraft({ ...draft, driveAccessLevel: lvl })}
                        className={`text-left p-2.5 rounded-[10px] border transition-colors ${
                          exceedsMyCeiling
                            ? 'border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/40 opacity-55 cursor-not-allowed'
                            : active
                            ? 'border-[#3B5BDB] bg-white dark:bg-slate-900 ring-1 ring-[#3B5BDB] cursor-pointer'
                            : 'border-[#E5EAF2] dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 hover:border-[#3B5BDB]/60 cursor-pointer'
                        }`}
                      >
                        <p className="text-xs font-bold text-[#0F172A] dark:text-white flex items-center justify-between gap-1">
                          <span>{meta.shortLabel}</span>
                          {exceedsMyCeiling && (
                            <span className="text-[10px] font-medium text-slate-500">Locked</span>
                          )}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                          {exceedsMyCeiling ? 'Exceeds your access' : meta.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                  Delegate Permissions (Strict Subset of Your Rights)
                </p>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        permissions: delegatablePermissions.filter(
                          (p) => !(draft.targetLevel === 3 && p === 'manage_team')
                        ),
                      })
                    }
                    className="font-bold text-[#3B5BDB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                  >
                    Select All Allowed
                  </button>
                  <span className="text-slate-300 dark:text-slate-600">|</span>
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, permissions: [] })}
                    className="text-slate-500 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {delegatablePermissions.map((perm) => {
                  const meta = ADMIN_PERMISSION_META[perm];
                  const blockedAtLevel1 = draft.targetLevel === 3 && perm === 'manage_team';
                  const checked = !blockedAtLevel1 && draft.permissions.includes(perm);
                  return (
                    <label
                      key={perm}
                      className={`flex items-start gap-2.5 p-3 rounded-[10px] border transition-colors ${
                        blockedAtLevel1
                          ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 opacity-60 cursor-not-allowed'
                          : checked
                          ? 'border-[#3B5BDB] bg-[#EEF2FF]/60 dark:bg-[#172554]/40 cursor-pointer'
                          : 'border-[#E5EAF2] dark:border-slate-800 bg-white dark:bg-slate-800/50 hover:border-slate-300 cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={blockedAtLevel1}
                        onChange={() => toggleDraftPermission(perm)}
                        className="mt-0.5 accent-[#3B5BDB]"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                          {meta.label}
                          {blockedAtLevel1 && (
                            <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                              (Not available for Level 1 Admin)
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                          {meta.description}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
                className="accent-[#0F172A]"
              />
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Account Active (Uncheck to temporarily pause admin access)
              </span>
            </label>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  saving ||
                  (draft.targetLevel !== 0 &&
                    draft.permissions.length === 0 &&
                    draft.driveAccessLevel === 'none')
                }
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-[#3B5BDB] hover:bg-[#2563EB] disabled:opacity-50 rounded-[10px] cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                {saving
                  ? 'Saving...'
                  : draft.existingMember
                  ? 'Save Access Rights'
                  : `Add ${getGovernanceTierMeta(draft.targetLevel, false).shortBadge}`}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* VIEW 1: INTERACTIVE VISUAL DATA TREE */}
      {subView === 'tree' && (
        <div className="space-y-4">
          <VisualDataTree
            roots={orgTreeRoots}
            searchPlaceholder="Search name, email, role, tier..."
            defaultLayout="diagram"
            legendItems={[
              { label: 'Founder (Root)', colorClass: 'bg-[#0F172A] border border-[#FACC15]' },
              { label: 'Co-Owner', colorClass: 'bg-[#FACC15]' },
              { label: 'Level 3 Admin', colorClass: 'bg-amber-300' },
              { label: 'Level 2 Admin', colorClass: 'bg-emerald-500' },
              { label: 'Level 1 Admin', colorClass: 'bg-slate-400' },
            ]}
          />

          {totalBelowMeCount === 0 && canDelegate && (
            <div className="bg-slate-50 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-5 text-center space-y-1.5">
              <UserCheck className="w-5 h-5 text-[#CA8A04] mx-auto" />
              <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                Click &ldquo;+ Add Admin&rdquo; or &ldquo;+ Co-Owner&rdquo; directly on your node
                above to grow your organization tree.
              </p>
            </div>
          )}

          {myGovernanceLevel === 3 && (
            <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs text-slate-600 dark:text-slate-400">
              As a <strong>Level 1 Admin (Track Moderator)</strong>, you operate directly above
              Learners and cannot appoint additional admin tiers.
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: SUBORDINATE ACTIVITY MONITOR */}
      {subView === 'audit' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'all_below',
                    label:
                      adminAccess.isRootOwner || myGovernanceLevel === 0
                        ? 'All Activity'
                        : 'All Below Me',
                  },
                  { id: 'direct', label: 'Direct Reports Only' },
                  { id: 'mine', label: 'My Own Actions' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAuditScope(tab.id)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                    auditScope === tab.id
                      ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A]'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={auditActorFilter}
                onChange={(e) => setAuditActorFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <option value="all">All Team Members</option>
                {auditActorOptions.map(([email, label]) => (
                  <option key={email} value={email}>
                    {label}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search changes..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 text-[#0F172A] dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:bg-white focus:border-[#0F172A]"
                />
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {filteredAuditLogs.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Eye className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  No tracked changes match this filter
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Every change to tests, exams, plans, coupons, users, or admin roles appears here
                  live.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAuditLogs.map((log) => {
                  const isFounder =
                    log.actorEmail.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
                  const tier = getGovernanceTierMeta(log.actorLevel, isFounder);
                  return (
                    <div
                      key={log.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${getTierBadgeStyle(
                              log.actorLevel,
                              isFounder
                            )}`}
                          >
                            {tier.shortBadge}
                          </span>
                          <span className="font-bold text-[#0F172A] dark:text-white">
                            {log.actorName}
                          </span>
                          <span className="text-slate-400">({log.actorEmail})</span>
                          <ChevronRight className="w-3 h-3 text-slate-400" />
                          <span className="font-bold text-amber-700 dark:text-[#FACC15]">
                            {log.action}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            &ldquo;{log.targetLabel}&rdquo;
                          </span>
                        </div>
                        {log.details && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-1">
                            {log.details}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-400 font-mono">
                        <span className="px-2 py-0.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded font-sans text-slate-600 dark:text-slate-300">
                          {log.category === 'system'
                            ? 'System'
                            : ADMIN_PERMISSION_META[log.category]?.label || log.category}
                        </span>
                        <span>{formatDateShort(log.createdAt)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Security Rule Note */}
      <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-start gap-3 text-xs text-slate-600 dark:text-slate-400">
        <Shield className="w-4 h-4 text-[#CA8A04] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-[#0F172A] dark:text-white">
            Enforced in Firestore Security Rules:
          </strong>{' '}
          Owners can appoint Co-Owners and place Admins beneath any eligible node in the tree.
          Subordinate admins can never self-promote, edit superiors, or grant permissions they do
          not hold.
        </p>
      </div>

      {/* 2-Step Confirmation Modal */}
      <DoubleConfirmModal spec={doubleConfirm} onClose={() => setDoubleConfirm(null)} />
    </div>
  );
}
