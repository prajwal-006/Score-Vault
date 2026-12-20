import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Edit3,
  Gift,
  Globe,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldOff,
  Star,
  Ticket,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchSingleUserLocationForAdmin,
  formatEnteredLocation,
  formatGeneralLocation,
} from '../../lib/locationService';
import { formatPoints, inrToPoints } from '../../lib/referralPoints';
import {
  fetchUserAttemptsForAdmin,
  fetchUserNoteDownloadsForAdmin,
} from '../../lib/noteDownloadService';
import {
  fetchUserDossierForAdmin,
  formatInspectorTimestamp,
  type UserInspectorDossier,
} from '../../lib/userInspectorService';
import { fetchOfficialPublicProfiles, getEffectiveUsername } from '../../lib/officialIdentity';
import {
  adminCreateUserAccount,
  adminDeleteUserAccount,
  adminGrantOrExtendPass,
  adminRevokeUserPass,
  adminUpdateUserAccount,
  isBootstrapAdminEmail,
} from '../../lib/platformService';
import {
  blockDigitsKeyDown,
  blockLettersKeyDown,
  NAME_RULE_HINT,
  sanitizeNameInput,
  sanitizeSupportPhoneInput,
  SUPPORT_PHONE_RULE_HINT,
} from '../../lib/inputValidation';
import { FIXED_BANKING_PRICING_PLANS } from '../../data/scoreVaultCatalog';
import { passPlanToPricingPlan, type PricingPlan } from '../../lib/accessControl';
import { adminGrantPricingPlanToUser } from '../../lib/pricingService';
import {
  formatDateShort,
  getDaysRemaining,
  hasActivePass,
  type AdminAccessContext,
  type AdminHierarchyMember,
  type DonationRecord,
  type OfficialAdminIdentity,
  type PassPlan,
  type PassPurchase,
  type SiteSettings,
  type StudyNoteDownloadRecord,
  type TestAttempt,
  type UserLocationRecord,
  type UserProfile,
} from '../../types/platform';
import {
  canViewerInspectTarget,
  getOfficialTierTheme,
  OfficialHandlePill,
  OfficialTierIcon,
  resolveOfficialIdentityForUserEmail,
  resolveOfficialIdentityFromPublicProfile,
} from '../OfficialHandleBadge';
import { DoubleConfirmModal, type DoubleConfirmSpec } from './DoubleConfirmModal';
import { AdminSheetAccessPanel } from './AdminSheetAccessPanel';

interface AdminUsersTabProps {
  users: UserProfile[];
  plans: PassPlan[];
  pricingPlans?: PricingPlan[];
  passes: PassPurchase[];
  payments?: import('../../types/platform').ScoreVaultPaymentRecord[];
  attempts: TestAttempt[];
  donations?: DonationRecord[];
  hierarchyMembers?: AdminHierarchyMember[];
  siteSettings?: SiteSettings;
  adminAccess: AdminAccessContext;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

interface NewUserDraft {
  displayName: string;
  email: string;
  phone: string;
  notes: string;
  initialPlanId: string; // 'none' | 'custom' | planId
  customDays: number;
}

interface EditUserDraft {
  target: UserProfile;
  displayName: string;
  email: string;
  phone: string;
  notes: string;
  passMode: 'keep' | 'free' | 'plan' | 'custom_date';
  planId: string;
  customExpiryIso: string;
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateTimeFull(ts?: { toDate?: () => Date } | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Recorded';
  try {
    return ts.toDate().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return 'Recorded';
  }
}

export function AdminUsersTab({
  users,
  plans,
  pricingPlans = [],
  passes,
  payments = [],
  attempts,
  donations = [],
  hierarchyMembers = [],
  siteSettings,
  adminAccess,
  onNotify,
}: AdminUsersTabProps) {
  const mergedPricingPlansMap = useMemo(() => {
    const map = new Map<string, PricingPlan>();
    FIXED_BANKING_PRICING_PLANS.forEach((p) => map.set(p.id, p));
    plans.forEach((p) => {
      if (!map.has(p.id)) map.set(p.id, passPlanToPricingPlan(p));
    });
    pricingPlans.forEach((p) => map.set(p.id, p));
    return map;
  }, [pricingPlans, plans]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'none'>('all');
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [locationCache, setLocationCache] = useState<
    Record<string, UserLocationRecord | null | 'loading'>
  >({});
  const [noteDownloadsCache, setNoteDownloadsCache] = useState<
    Record<string, StudyNoteDownloadRecord[] | 'loading' | 'error'>
  >({});
  const [attemptsCache, setAttemptsCache] = useState<
    Record<string, TestAttempt[] | 'loading' | 'error'>
  >({});
  const [dossierCache, setDossierCache] = useState<
    Record<string, UserInspectorDossier | 'loading' | 'error'>
  >({});
  const [deletingInspectUid, setDeletingInspectUid] = useState<string | null>(null);
  const [attemptSearch, setAttemptSearch] = useState('');
  const [noteDownloadSearch, setNoteDownloadSearch] = useState('');

  const canViewUserLocations =
    adminAccess.isRootOwner ||
    adminAccess.level === 0 ||
    (siteSettings?.allowAdminsViewUserLocations === true &&
      adminAccess.permissions.includes('view_user_locations'));

  const [newUserDraft, setNewUserDraft] = useState<NewUserDraft | null>(null);
  const [editUserDraft, setEditUserDraft] = useState<EditUserDraft | null>(null);
  const [grantUser, setGrantUser] = useState<UserProfile | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('custom');
  const [customDays, setCustomDays] = useState<number>(15);

  const [confirmSpec, setConfirmSpec] = useState<DoubleConfirmSpec | null>(null);
  const [officialIdentityByUid, setOfficialIdentityByUid] = useState<
    Record<string, OfficialAdminIdentity>
  >({});

  useEffect(() => {
    let active = true;
    fetchOfficialPublicProfiles().then((profiles) => {
      if (!active) return;
      const map: Record<string, OfficialAdminIdentity> = {};
      for (const p of profiles) {
        const id = resolveOfficialIdentityFromPublicProfile(p);
        if (id && p.uid) {
          map[p.uid] = id;
        }
      }
      setOfficialIdentityByUid(map);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setAttemptSearch('');
    setNoteDownloadSearch('');
  }, [expandedUid]);

  useEffect(() => {
    if (!expandedUid || !canViewUserLocations) return;
    if (expandedUid in locationCache) return;
    let cancelled = false;
    setLocationCache((prev) => ({ ...prev, [expandedUid]: 'loading' }));
    void fetchSingleUserLocationForAdmin(expandedUid).then((rec) => {
      if (!cancelled) {
        setLocationCache((prev) => ({ ...prev, [expandedUid]: rec }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [expandedUid, canViewUserLocations, locationCache]);

  useEffect(() => {
    if (!expandedUid) return;
    const target = users.find((userItem) => userItem.uid === expandedUid);
    if (!target) return;
    const targetIdentity =
      resolveOfficialIdentityForUserEmail(target.email, hierarchyMembers) ||
      officialIdentityByUid[target.uid] ||
      null;
    if (!canViewerInspectTarget(adminAccess, targetIdentity, target.email)) return;

    let cancelled = false;

    if (!(expandedUid in noteDownloadsCache)) {
      setNoteDownloadsCache((prev) => ({ ...prev, [expandedUid]: 'loading' }));
      void fetchUserNoteDownloadsForAdmin(expandedUid)
        .then((records) => {
          if (!cancelled) {
            setNoteDownloadsCache((prev) => ({ ...prev, [expandedUid]: records }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setNoteDownloadsCache((prev) => ({ ...prev, [expandedUid]: 'error' }));
          }
        });
    }

    if (!(expandedUid in attemptsCache)) {
      setAttemptsCache((prev) => ({ ...prev, [expandedUid]: 'loading' }));
      void fetchUserAttemptsForAdmin(expandedUid)
        .then((records) => {
          if (!cancelled) {
            setAttemptsCache((prev) => ({ ...prev, [expandedUid]: records }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setAttemptsCache((prev) => ({ ...prev, [expandedUid]: 'error' }));
          }
        });
    }

    if (!(expandedUid in dossierCache)) {
      setDossierCache((prev) => ({ ...prev, [expandedUid]: 'loading' }));
      void fetchUserDossierForAdmin(target)
        .then((dossier) => {
          if (!cancelled) {
            setDossierCache((prev) => ({ ...prev, [expandedUid]: dossier }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setDossierCache((prev) => ({ ...prev, [expandedUid]: 'error' }));
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [
    expandedUid,
    users,
    hierarchyMembers,
    officialIdentityByUid,
    adminAccess,
    noteDownloadsCache,
    attemptsCache,
    dossierCache,
  ]);

  const resolveTargetOfficialIdentity = (u: UserProfile): OfficialAdminIdentity | null => {
    return (
      resolveOfficialIdentityForUserEmail(u.email, hierarchyMembers) ||
      officialIdentityByUid[u.uid] ||
      null
    );
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qNoAt = q.replace(/^@+/, '');
    return users.filter((u) => {
      const officialIdentity =
        resolveOfficialIdentityForUserEmail(u.email, hierarchyMembers) ||
        officialIdentityByUid[u.uid] ||
        null;
      const canInspect = canViewerInspectTarget(adminAccess, officialIdentity, u.email);
      const active = hasActivePass(u);
      if (statusFilter === 'active' && (!canInspect || !active)) return false;
      if (statusFilter === 'none' && (!canInspect || active)) return false;
      if (!q) return true;
      const handle = getEffectiveUsername(u);
      if (!canInspect) {
        const theme = officialIdentity ? getOfficialTierTheme(officialIdentity) : null;
        return Boolean(
          (handle && (handle.includes(qNoAt) || `@${handle}`.includes(q))) ||
            (theme && theme.badgeLabel.toLowerCase().includes(q))
        );
      }
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (handle && (handle.includes(qNoAt) || `@${handle}`.includes(q))) ||
        (u.phone?.toLowerCase().includes(q) ?? false) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter, hierarchyMembers, officialIdentityByUid, adminAccess]);

  // 1. Add Customer Account (Protected by 2-Step Double Confirmation)
  const handleAddUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserDraft) return;
    if (newUserDraft.displayName.trim().length < 2 || !newUserDraft.email.includes('@')) {
      onNotify('Please enter a valid customer name and email address.', 'error');
      return;
    }

    const chosenPlan = plans.find((p) => p.id === newUserDraft.initialPlanId) || null;
    const passSummary =
      newUserDraft.initialPlanId === 'none'
        ? 'Free Tier (No active pass)'
        : chosenPlan
        ? `${chosenPlan.name} (${chosenPlan.durationDays} days)`
        : `Custom Admin Pass (${Math.max(1, Number(newUserDraft.customDays) || 15)} days)`;

    setConfirmSpec({
      tone: 'primary',
      step1Title: 'Confirm New Customer Account',
      step1Question:
        'Are you sure you want to add this new customer account to the platform database?',
      step1Details: [
        { label: 'Customer Name', value: newUserDraft.displayName.trim() },
        { label: 'Email Address', value: newUserDraft.email.trim().toLowerCase() },
        { label: 'Phone Number', value: newUserDraft.phone.trim() || 'Not provided' },
        { label: 'Initial Pass Tier', value: passSummary },
      ],
      step1NextLabel: 'Continue to Final Verification',
      step2Title: 'Final Safety Check — Create Customer Record',
      step2Warning:
        'Please double-check the customer email and pass assignment before creating the account.',
      step2Impacts: [
        `Creates a live customer record for ${newUserDraft.email.trim().toLowerCase()} in Firestore immediately.`,
        newUserDraft.initialPlanId === 'none'
          ? 'Account starts on Free Tier (Free Sample tests only).'
          : `Immediately grants ${passSummary} and logs an Admin Grant receipt.`,
        'You can edit any customer details or pass type later from Users & Passes.',
      ],
      step2AcknowledgeLabel:
        'I have verified the customer email and initial pass details and want to add this user.',
      step2ConfirmLabel: 'Confirm & Add User',
      onConfirm: async () => {
        try {
          const matchedPricingPlan = chosenPlan ? mergedPricingPlansMap.get(chosenPlan.id) : undefined;
          const createdUid = await adminCreateUserAccount({
            displayName: newUserDraft.displayName,
            email: newUserDraft.email,
            phone: newUserDraft.phone,
            notes: newUserDraft.notes,
            plan: chosenPlan,
            customDays:
              newUserDraft.initialPlanId === 'custom'
                ? Math.max(1, Number(newUserDraft.customDays) || 15)
                : 0,
          });
          if (matchedPricingPlan && createdUid) {
            await adminGrantPricingPlanToUser({
              targetUser: {
                uid: createdUid,
                displayName: newUserDraft.displayName.trim(),
                email: newUserDraft.email.trim().toLowerCase(),
                phone: newUserDraft.phone.trim(),
                photoUrl: '',
              } as UserProfile,
              plan: matchedPricingPlan,
              customDays: matchedPricingPlan.validityDays,
            });
          }
          onNotify(`Added customer account for ${newUserDraft.email.trim().toLowerCase()}.`);
          setNewUserDraft(null);
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Could not add user.', 'error');
        }
      },
    });
  };

  // 2. Edit Customer Account & Pass Details (Protected by 2-Step Double Confirmation)
  const openEditUser = (u: UserProfile) => {
    const targetIdentity = resolveTargetOfficialIdentity(u);
    if (!canViewerInspectTarget(adminAccess, targetIdentity, u.email)) {
      onNotify('You cannot inspect or modify an account at a higher or equal authority level.', 'error');
      return;
    }
    setGrantUser(null);
    setNewUserDraft(null);
    const defaultDate = u.validUntil
      ? toIsoDate(u.validUntil.toDate())
      : toIsoDate(new Date(Date.now() + 15 * 24 * 60 * 60 * 1000));
    setEditUserDraft({
      target: u,
      displayName: u.displayName,
      email: u.email,
      phone: u.phone || '',
      notes: u.notes || '',
      passMode: 'keep',
      planId: plans[0]?.id || '',
      customExpiryIso: defaultDate,
    });
  };

  const handleEditUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserDraft) return;
    if (editUserDraft.displayName.trim().length < 1 || !editUserDraft.email.includes('@')) {
      onNotify('Customer name and valid email are required.', 'error');
      return;
    }

    const chosenPlan = plans.find((p) => p.id === editUserDraft.planId) || null;
    const prevPass = hasActivePass(editUserDraft.target)
      ? `${editUserDraft.target.activePassName} (till ${formatDateShort(editUserDraft.target.validUntil)})`
      : 'Free Tier';

    const nextPassSummary =
      editUserDraft.passMode === 'keep'
        ? `Unchanged (${prevPass})`
        : editUserDraft.passMode === 'free'
        ? 'Cancel Pass → Free Tier'
        : editUserDraft.passMode === 'plan' && chosenPlan
        ? `Switch to ${chosenPlan.name} (${chosenPlan.durationDays} days from today)`
        : `Custom Expiry Date (${editUserDraft.customExpiryIso})`;

    setConfirmSpec({
      tone: editUserDraft.passMode === 'free' ? 'danger' : 'warning',
      step1Title: 'Confirm Customer Account Edit',
      step1Question:
        'Are you sure you want to modify this customer’s account details and pass configuration?',
      step1Details: [
        { label: 'Name', value: `${editUserDraft.target.displayName} → ${editUserDraft.displayName.trim()}` },
        { label: 'Email', value: `${editUserDraft.target.email} → ${editUserDraft.email.trim().toLowerCase()}` },
        { label: 'Phone', value: editUserDraft.phone.trim() || 'None' },
        { label: 'Pass Status Change', value: nextPassSummary },
      ],
      step1NextLabel: 'Continue to Final Verification',
      step2Title: 'Final Safety Check — Apply Account Update',
      step2Warning:
        editUserDraft.passMode === 'free'
          ? 'Warning: Changing this customer to Free Tier will immediately cancel their paid access to locked mock tests.'
          : 'Confirming this update will overwrite the customer’s live profile and pass access immediately.',
      step2Impacts: [
        'Customer profile fields (Name, Email, Phone, Notes) update in Firestore immediately.',
        editUserDraft.passMode === 'keep'
          ? 'Existing pass validity and expiry date remain untouched.'
          : editUserDraft.passMode === 'free'
          ? 'Active pass is cancelled immediately; customer will only access Free Sample tests.'
          : `New pass access (${nextPassSummary}) activates immediately and records an Admin Grant entry.`,
      ],
      step2AcknowledgeLabel:
        'I have verified all edited customer fields and pass settings and want to save these changes.',
      step2ConfirmLabel: 'Confirm & Save Account Changes',
      onConfirm: async () => {
        try {
          const matchedPricingPlan =
            editUserDraft.passMode === 'plan' && chosenPlan
              ? mergedPricingPlansMap.get(chosenPlan.id)
              : undefined;
          if (matchedPricingPlan) {
            await adminUpdateUserAccount({
              targetUser: editUserDraft.target,
              displayName: editUserDraft.displayName,
              email: editUserDraft.email,
              phone: editUserDraft.phone,
              notes: editUserDraft.notes,
              passMode: 'keep',
            });
            await adminGrantPricingPlanToUser({
              targetUser: {
                ...editUserDraft.target,
                displayName: editUserDraft.displayName.trim(),
                email: editUserDraft.email.trim().toLowerCase(),
                phone: editUserDraft.phone.trim(),
              },
              plan: matchedPricingPlan,
              customDays: matchedPricingPlan.validityDays,
            });
          } else {
            await adminUpdateUserAccount({
              targetUser: editUserDraft.target,
              displayName: editUserDraft.displayName,
              email: editUserDraft.email,
              phone: editUserDraft.phone,
              notes: editUserDraft.notes,
              passMode: editUserDraft.passMode,
              plan: chosenPlan,
              customExpiryIso: editUserDraft.customExpiryIso,
            });
          }
          onNotify(`Updated account details for ${editUserDraft.displayName.trim()}.`);
          setEditUserDraft(null);
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Could not update user account.', 'error');
        }
      },
    });
  };

  // 3. Grant / Change / Extend Pass (Protected by 2-Step Double Confirmation)
  const handleGrantSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantUser) return;
    const chosenPlan = plans.find((p) => p.id === selectedPlanId);
    const daysToAdd = chosenPlan ? chosenPlan.durationDays : Math.max(1, Number(customDays) || 15);
    const planName = chosenPlan ? chosenPlan.name : `Admin Grant (${daysToAdd}-Day Pass)`;
    const planId = chosenPlan ? chosenPlan.id : `admin_custom_${daysToAdd}d`;

    const currentExpiryMs = grantUser.validUntil ? grantUser.validUntil.toMillis() : 0;
    const baseMs = currentExpiryMs > Date.now() ? currentExpiryMs : Date.now();
    const projectedExpiry = new Date(baseMs + daysToAdd * 24 * 60 * 60 * 1000).toLocaleDateString(
      'en-IN',
      { day: 'numeric', month: 'short', year: 'numeric' }
    );

    setConfirmSpec({
      tone: 'primary',
      step1Title: 'Confirm Pass Plan Assignment',
      step1Question: `Are you sure you want to change or extend the pass for ${grantUser.displayName}?`,
      step1Details: [
        { label: 'Customer', value: `${grantUser.displayName} (${grantUser.email})` },
        {
          label: 'Current Status',
          value: hasActivePass(grantUser)
            ? `${grantUser.activePassName} (till ${formatDateShort(grantUser.validUntil)})`
            : 'Free Tier',
        },
        { label: 'New Pass Type', value: `${planName} (+${daysToAdd} days)` },
        { label: 'New Expiry Date', value: projectedExpiry },
      ],
      step1NextLabel: 'Continue to Final Check',
      step2Title: 'Final Safety Check — Activate Customer Pass',
      step2Warning: chosenPlan
        ? `This immediately unlocks ONLY the exam courses mapped to "${planName}" without charging Razorpay.`
        : 'This grants temporary full-access pass validity without charging Razorpay.',
      step2Impacts: [
        `Adds +${daysToAdd} days and updates active pass type to "${planName}".`,
        `New valid-until expiry will be ${projectedExpiry}.`,
        'Writes exact tree-mapped pass entitlement to active_passes.',
      ],
      step2AcknowledgeLabel: `I confirm granting "${planName}" (+${daysToAdd} days) to ${grantUser.email}.`,
      step2ConfirmLabel: 'Confirm & Apply Pass',
      onConfirm: async () => {
        try {
          const matchedPricingPlan = chosenPlan ? mergedPricingPlansMap.get(chosenPlan.id) : undefined;
          if (matchedPricingPlan) {
            await adminGrantPricingPlanToUser({
              targetUser: grantUser,
              plan: matchedPricingPlan,
              customDays: daysToAdd,
            });
          } else {
            await adminGrantOrExtendPass({
              targetUser: grantUser,
              planId,
              planName,
              daysToAdd,
            });
          }
          onNotify(`Applied ${planName} (+${daysToAdd} days) to ${grantUser.email}.`);
          setGrantUser(null);
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Could not update pass.', 'error');
        }
      },
    });
  };

  // 4. Cancel / Revoke Active Pass (Protected by 2-Step Double Confirmation)
  const requestRevokePass = (target: UserProfile) => {
    if (isBootstrapAdminEmail(target.email)) {
      onNotify('Ultimate Owner (scorevault47@gmail.com) is permanently protected.', 'error');
      return;
    }
    const targetIdentity = resolveTargetOfficialIdentity(target);
    if (!canViewerInspectTarget(adminAccess, targetIdentity, target.email)) {
      onNotify('You cannot modify a higher or equal authority account.', 'error');
      return;
    }
    setConfirmSpec({
      tone: 'danger',
      step1Title: 'Cancel Customer Active Pass',
      step1Question: `Are you sure you want to cancel ${target.displayName}’s active pass?`,
      step1Details: [
        { label: 'Customer', value: `${target.displayName} (${target.email})` },
        { label: 'Active Pass', value: target.activePassName || 'Active Pass' },
        { label: 'Remaining Validity', value: `${getDaysRemaining(target)} days (till ${formatDateShort(target.validUntil)})` },
      ],
      step1NextLabel: 'Continue to Final Cancellation Check',
      step2Title: 'Final Safety Warning — Confirm Pass Cancellation',
      step2Warning:
        'Are you absolutely sure you want to cancel this pass? The customer will immediately lose access to all paid tests.',
      step2Impacts: [
        `Cancels ${getDaysRemaining(target)} remaining days of "${target.activePassName || 'Unlimited Pass'}".`,
        'Customer is downgraded to Free Tier immediately across all devices.',
        'Past payment receipts remain stored for audit records, but access is revoked now.',
      ],
      step2AcknowledgeLabel: `I understand this immediately cancels the active pass for ${target.email}.`,
      step2ConfirmLabel: 'Yes, Cancel Customer Pass',
      onConfirm: async () => {
        try {
          await adminRevokeUserPass(target);
          onNotify(`Cancelled active pass for ${target.email}.`);
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Could not cancel pass.', 'error');
        }
      },
    });
  };

  // 5. Delete User Account (Protected by Pre-Deletion Dossier + 2-Step Double Confirmation)
  const requestDeleteUser = async (target: UserProfile) => {
    if (isBootstrapAdminEmail(target.email)) {
      onNotify('Ultimate Owner (scorevault47@gmail.com) cannot be removed by anyone.', 'error');
      return;
    }
    const targetIdentity = resolveTargetOfficialIdentity(target);
    if (!canViewerInspectTarget(adminAccess, targetIdentity, target.email)) {
      onNotify('You cannot delete a higher or equal authority account.', 'error');
      return;
    }

    let dossier: UserInspectorDossier | null = null;
    const cachedDossier = dossierCache[target.uid];
    if (cachedDossier && cachedDossier !== 'loading' && cachedDossier !== 'error') {
      dossier = cachedDossier;
    } else {
      setDeletingInspectUid(target.uid);
      try {
        dossier = await fetchUserDossierForAdmin(target);
        setDossierCache((prev) => ({ ...prev, [target.uid]: dossier! }));
      } catch {
        dossier = null;
      } finally {
        setDeletingInspectUid(null);
      }
    }

    const attemptCount = attempts.filter((a) => a.userId === target.uid).length;
    const cachedNoteState = noteDownloadsCache[target.uid];
    const noteCount = Array.isArray(cachedNoteState) ? cachedNoteState.length : 0;
    const triggeredFlags = dossier
      ? dossier.riskSignals.filter((s) => s.triggered).map((s) => s.label)
      : [];

    const activePassSummary = hasActivePass(target)
      ? `${target.activePassName} (till ${formatDateShort(target.validUntil)})`
      : dossier && dossier.impact.activePaidPasses > 0
      ? `${dossier.impact.activePaidPasses} active pass receipt(s)`
      : 'None (Free Tier)';

    setConfirmSpec({
      tone: 'danger',
      step1Title: 'Delete Customer Account',
      step1Question: `Review all records and risk signals for ${target.displayName} before proceeding with account deletion:`,
      step1Details: [
        { label: 'Customer', value: `${target.displayName} (${target.email || target.uid})` },
        { label: 'Active Pass & Unlocks', value: `${activePassSummary} · ${dossier?.impact.unlockedNodes ?? 0} unlocked nodes` },
        {
          label: 'Comments & Feedback',
          value: dossier
            ? `${dossier.impact.totalComments} comments · ${dossier.impact.totalFeedback} feedback`
            : 'Unavailable',
        },
        {
          label: 'Friends & Connections',
          value: dossier
            ? `${dossier.impact.totalFriends} friends · ${dossier.impact.pendingRequests} pending · ${dossier.impact.totalReferrals} referrals · ${dossier.impact.sharedFocusRooms} study rooms`
            : 'Unavailable',
        },
        {
          label: 'Tests & Notes History',
          value: `${attemptCount} test attempt${attemptCount === 1 ? '' : 's'}${
            noteCount > 0 ? ` · ${noteCount} note downloads` : ''
          }`,
        },
        {
          label: 'Pre-Deletion Risk Signals',
          value:
            triggeredFlags.length > 0
              ? triggeredFlags.join(', ')
              : 'No high-risk ownership or connection flags',
        },
      ],
      step1NextLabel: 'Continue to Permanent Deletion Check',
      step2Title: 'Final Safety Warning — Permanent User Deletion',
      step2Warning:
        triggeredFlags.length > 0
          ? `Caution (${triggeredFlags.join(' · ')}): Deleting this user permanently removes their profile and disrupts active access/connections listed below.`
          : 'This permanently deletes the customer profile record and stops any active pass attached to it.',
      step2Impacts: [
        `Account & Passes: Permanently deletes /users/${target.uid}, releases claimed @username, and terminates ${
          dossier?.impact.activePaidPasses || (hasActivePass(target) ? 1 : 0)
        } active pass(es) & ${dossier?.impact.unlockedNodes ?? 0} unlocked tree node(s) immediately.`,
        `Comments & Feedback: ${dossier?.impact.totalComments ?? 0} test comment(s) and ${
          dossier?.impact.totalFeedback ?? 0
        } site feedback item(s) remain as archived posts without an active user profile.`,
        `Friends & Connections: ${dossier?.impact.totalFriends ?? 0} friendship(s), ${
          dossier?.impact.pendingRequests ?? 0
        } pending request(s), ${dossier?.impact.totalReferrals ?? 0} referral link(s), and ${
          dossier?.impact.sharedFocusRooms ?? 0
        } shared study room link(s) will lose this member's active profile.`,
        `Test & Note Records: ${attemptCount} test attempt(s) and note download logs lose active profile association; payment receipts remain in ledger for audit.`,
      ],
      step2AcknowledgeLabel: `I have inspected all risk signals and impacts and confirm permanently deleting ${target.email || target.uid}.`,
      step2ConfirmLabel: 'Permanently Delete User',
      onConfirm: async () => {
        try {
          await adminDeleteUserAccount(target);
          if (editUserDraft?.target.uid === target.uid) setEditUserDraft(null);
          if (grantUser?.uid === target.uid) setGrantUser(null);
          onNotify(`Deleted user account for ${target.email}.`);
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Could not delete user.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Users &amp; Passes</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Add, edit, or delete customer accounts and manage pass plans—every sensitive change is
            protected by 2-step verification.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditUserDraft(null);
            setGrantUser(null);
            setNewUserDraft({
              displayName: '',
              email: '',
              phone: '',
              notes: '',
              initialPlanId: 'none',
              customDays: 15,
            });
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          Add User
        </button>
      </div>

      {/* Google-Sheet-Driven Student Access, Auto-Sorted Expiry & QR Pass Panel */}
      <AdminSheetAccessPanel onNotify={onNotify} />

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, @username, email, or phone..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'all', label: `All (${users.length})` },
              {
                id: 'active',
                label: `Active Pass (${users.filter((u) => hasActivePass(u)).length})`,
              },
              {
                id: 'none',
                label: `Free Tier (${users.filter((u) => !hasActivePass(u)).length})`,
              },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === f.id
                  ? 'bg-slate-900 dark:bg-[#FACC15] text-white dark:text-[#0F172A] border-slate-900 dark:border-[#FACC15]'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* ADD NEW USER FORM */}
      {newUserDraft && (
        <form
          onSubmit={handleAddUserSubmit}
          className="bg-white dark:bg-slate-900 border border-[#1D4ED8]/40 dark:border-blue-500/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Add New Customer Account
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Requires 2-step confirmation before writing to Firestore.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNewUserDraft(null)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Customer Full Name{' '}
                <span className="font-normal text-[10px] text-slate-500 dark:text-slate-400">
                  ({NAME_RULE_HINT})
                </span>
              </label>
              <input
                type="text"
                required
                pattern="[^\d]{2,80}"
                title={NAME_RULE_HINT}
                value={newUserDraft.displayName}
                onKeyDown={blockDigitsKeyDown}
                onChange={(e) =>
                  setNewUserDraft({ ...newUserDraft, displayName: sanitizeNameInput(e.target.value) })
                }
                placeholder="e.g. Rahul Sharma"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={newUserDraft.email}
                onChange={(e) => setNewUserDraft({ ...newUserDraft, email: e.target.value })}
                placeholder="customer@gmail.com"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Phone Number (Optional){' '}
                <span className="font-normal text-[10px] text-slate-500 dark:text-slate-400">
                  ({SUPPORT_PHONE_RULE_HINT})
                </span>
              </label>
              <input
                type="tel"
                inputMode="tel"
                pattern="[0-9+\-\s()]{7,18}"
                title={SUPPORT_PHONE_RULE_HINT}
                value={newUserDraft.phone}
                onKeyDown={(e) => blockLettersKeyDown(e, true)}
                onChange={(e) =>
                  setNewUserDraft({ ...newUserDraft, phone: sanitizeSupportPhoneInput(e.target.value) })
                }
                placeholder="+91 98765 43210"
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Initial Pass Assignment
              </label>
              <select
                value={newUserDraft.initialPlanId}
                onChange={(e) =>
                  setNewUserDraft({ ...newUserDraft, initialPlanId: e.target.value })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="none">Free Tier (No Active Pass)</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.durationDays} days · ₹{p.priceInr})
                  </option>
                ))}
                <option value="custom">Custom Duration (Days)</option>
              </select>
            </div>
            {newUserDraft.initialPlanId === 'custom' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Custom Pass Duration (Days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={newUserDraft.customDays}
                  onChange={(e) =>
                    setNewUserDraft({ ...newUserDraft, customDays: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Admin Notes (Optional)
              </label>
              <input
                type="text"
                value={newUserDraft.notes}
                onChange={(e) => setNewUserDraft({ ...newUserDraft, notes: e.target.value })}
                placeholder="e.g. Offline UPI receipt #4412, SBI Clerk batch"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setNewUserDraft(null)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              Review &amp; Add User
            </button>
          </div>
        </form>
      )}

      {/* EDIT EXISTING CUSTOMER ACCOUNT FORM */}
      {editUserDraft && (
        <form
          onSubmit={handleEditUserSubmit}
          className="bg-white dark:bg-slate-900 border border-[#1D4ED8]/40 dark:border-blue-500/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Edit Customer Account — {editUserDraft.target.displayName}
                </h3>
                {(() => {
                  const targetHandle = getEffectiveUsername(editUserDraft.target);
                  return targetHandle ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F172A] text-[#FACC15] font-mono text-[11px] font-bold">
                      @{targetHandle}
                      <Lock className="w-2.5 h-2.5 opacity-80" />
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-mono text-[11px]">
                      No @username yet
                    </span>
                  );
                })()}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Modify profile details, phone, notes, or pass plan anytime. Usernames are permanently locked for users once claimed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditUserDraft(null)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Customer Name{' '}
                <span className="font-normal text-[10px] text-slate-500 dark:text-slate-400">
                  ({NAME_RULE_HINT})
                </span>
              </label>
              <input
                type="text"
                required
                pattern="[^\d]{2,80}"
                title={NAME_RULE_HINT}
                value={editUserDraft.displayName}
                onKeyDown={blockDigitsKeyDown}
                onChange={(e) =>
                  setEditUserDraft({
                    ...editUserDraft,
                    displayName: sanitizeNameInput(e.target.value),
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={editUserDraft.email}
                onChange={(e) => setEditUserDraft({ ...editUserDraft, email: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Phone Number{' '}
                <span className="font-normal text-[10px] text-slate-500 dark:text-slate-400">
                  ({SUPPORT_PHONE_RULE_HINT})
                </span>
              </label>
              <input
                type="tel"
                inputMode="tel"
                pattern="[0-9+\-\s()]{7,18}"
                title={SUPPORT_PHONE_RULE_HINT}
                value={editUserDraft.phone}
                onKeyDown={(e) => blockLettersKeyDown(e, true)}
                onChange={(e) =>
                  setEditUserDraft({
                    ...editUserDraft,
                    phone: sanitizeSupportPhoneInput(e.target.value),
                  })
                }
                placeholder="+91 98765 43210"
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Pass Plan Adjustment
              </label>
              <select
                value={editUserDraft.passMode}
                onChange={(e) =>
                  setEditUserDraft({
                    ...editUserDraft,
                    passMode: e.target.value as EditUserDraft['passMode'],
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="keep">Keep Current Pass Status</option>
                <option value="plan">Switch to Specific Pass Plan</option>
                <option value="custom_date">Set Custom Expiry Date</option>
                <option value="free">Cancel Pass (Downgrade to Free Tier)</option>
              </select>
            </div>

            {editUserDraft.passMode === 'plan' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Select Pass Plan
                </label>
                <select
                  value={editUserDraft.planId}
                  onChange={(e) => setEditUserDraft({ ...editUserDraft, planId: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.durationDays} days · ₹{p.priceInr})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {editUserDraft.passMode === 'custom_date' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Valid Until Date
                </label>
                <input
                  type="date"
                  value={editUserDraft.customExpiryIso}
                  onChange={(e) =>
                    setEditUserDraft({ ...editUserDraft, customExpiryIso: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            )}

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Account Notes
              </label>
              <input
                type="text"
                value={editUserDraft.notes}
                onChange={(e) => setEditUserDraft({ ...editUserDraft, notes: e.target.value })}
                placeholder="Support ticket note, exam preference, or payment reference..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditUserDraft(null)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              Review &amp; Save Changes
            </button>
          </div>
        </form>
      )}

      {/* GRANT / EXTEND PASS INLINE PANEL */}
      {grantUser && (
        <form
          onSubmit={handleGrantSubmit}
          className="bg-white dark:bg-slate-900 border border-[#1D4ED8]/40 dark:border-blue-500/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Change or Extend Pass — {grantUser.displayName}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {grantUser.email} · Current expiry:{' '}
                {hasActivePass(grantUser) ? formatDateShort(grantUser.validUntil) : 'None'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGrantUser(null)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Choose Pass Tier or Custom Days
              </label>
              <select
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (+{p.durationDays} days · ₹{p.priceInr})
                  </option>
                ))}
                <option value="custom">Custom Duration (Days)</option>
              </select>
            </div>

            {selectedPlanId === 'custom' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Days to Add
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={customDays}
                  onChange={(e) => setCustomDays(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setGrantUser(null)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              Review &amp; Apply Pass
            </button>
          </div>
        </form>
      )}

      {/* Users Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredUsers.length === 0 ? (
          <p className="p-8 text-sm text-slate-500 dark:text-slate-400 text-center">
            No matching users found.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredUsers.map((u) => {
              const active = hasActivePass(u);
              const daysLeft = getDaysRemaining(u);
              const userAttempts = attempts.filter((a) => a.userId === u.uid);
              const userPasses = passes.filter((p) => p.userId === u.uid);
              const normalizedEmail = (u.email || '').trim().toLowerCase();
              const userFuelFromLedger = payments
                .filter(
                  (p) =>
                    p.paymentType === 'vault_fuel' &&
                    (p.uid === u.uid ||
                      (normalizedEmail && (p.userEmail || '').trim().toLowerCase() === normalizedEmail))
                )
                .map((p) => ({
                  id: p.id,
                  amountInr: Number(p.amountINR) || 0,
                  createdAt: p.createdAt,
                  provider: p.provider || 'razorpay',
                  label: p.tierLabel || p.title,
                  emailSent: false,
                  message: '',
                }));
              const userLegacyFuel = donations
                .filter(
                  (d) =>
                    d.userId === u.uid ||
                    (normalizedEmail && (d.donorEmail || '').trim().toLowerCase() === normalizedEmail)
                )
                .map((d) => ({
                  id: d.id,
                  amountInr: Number(d.amountInr) || 0,
                  createdAt: d.createdAt,
                  provider: d.provider || 'razorpay',
                  label: 'Vault Fuel',
                  emailSent: Boolean(d.emailSent),
                  message: d.message || '',
                }));
              const userFuelEntries = [...userFuelFromLedger, ...userLegacyFuel];
              const userFuelTotal = userFuelEntries.reduce(
                (sum, d) => sum + (Number(d.amountInr) || 0),
                0
              );
              const isExpanded = expandedUid === u.uid;
              const effectiveHandle = getEffectiveUsername(u);
              const officialIdentity = resolveTargetOfficialIdentity(u);
              const officialTheme = officialIdentity
                ? getOfficialTierTheme(officialIdentity)
                : null;
              const canInspect = canViewerInspectTarget(adminAccess, officialIdentity, u.email);

              if (!canInspect && officialIdentity && officialTheme) {
                return (
                  <div key={u.uid} className="p-4 sm:p-5 bg-slate-50/60 dark:bg-slate-800/40">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${officialTheme.avatarBoxClass}`}
                        >
                          <OfficialTierIcon identity={officialIdentity} className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {officialTheme.badgeLabel}
                            </p>
                            {effectiveHandle && (
                              <OfficialHandlePill
                                handle={effectiveHandle}
                                identity={officialIdentity}
                                size="xs"
                              />
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {officialTheme.roleSubtitle}
                          </p>
                        </div>
                      </div>

                      <span
                        title="Higher or equal authority account details are restricted"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg whitespace-nowrap self-start sm:self-auto"
                      >
                        <Lock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        Higher Authority · Restricted
                      </span>
                    </div>
                  </div>
                );
              }

              return (
                <div key={u.uid} className="p-4 sm:p-5">
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => setExpandedUid(isExpanded ? null : u.uid)}
                      title="Click to inspect attempts, passes, location, and Vault Fuel history"
                      className="flex items-center gap-3 min-w-0 text-left group cursor-pointer"
                    >
                      {officialIdentity && officialTheme ? (
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${officialTheme.avatarBoxClass}`}
                        >
                          <OfficialTierIcon identity={officialIdentity} className="w-4 h-4" />
                        </span>
                      ) : u.photoUrl ? (
                        <img
                          src={u.photoUrl}
                          alt={u.displayName}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <span className="w-9 h-9 rounded-full bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {u.displayName.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white group-hover:text-[#1D4ED8] dark:group-hover:text-blue-400 transition-colors truncate">
                            {u.displayName}
                          </p>
                          {effectiveHandle ? (
                            officialIdentity ? (
                              <OfficialHandlePill
                                handle={effectiveHandle}
                                identity={officialIdentity}
                                size="xs"
                              />
                            ) : (
                              <span
                                title="Registered permanent @username (non-editable by user)"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F172A] text-[#FACC15] font-mono text-[11px] font-bold shrink-0"
                              >
                                @{effectiveHandle}
                              </span>
                            )
                          ) : officialIdentity && officialTheme ? (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${officialTheme.roleBadgeClass}`}
                            >
                              {officialTheme.badgeLabel} · unclaimed @
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-mono text-[10px] font-medium shrink-0">
                              <AtSign className="w-2.5 h-2.5" />
                              unclaimed
                            </span>
                          )}
                          {userFuelTotal > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#4A7C59]/10 dark:bg-emerald-950/60 border border-[#4A7C59]/30 dark:border-emerald-700/50 text-[#2E553A] dark:text-emerald-300 font-mono text-[10px] font-bold shrink-0">
                              ⚡ ₹{userFuelTotal.toLocaleString('en-IN')} Vault Fuel
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {u.email}
                          {u.phone && (
                            <>
                              {' · '}
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Phone className="w-3 h-3 text-slate-400" />
                                {u.phone}
                              </span>
                            </>
                          )}
                          {!officialIdentity && (
                            <>
                              {' · '}
                              <span className="font-mono tabular-nums">
                                {userAttempts.length} attempts
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </button>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="text-xs mr-1">
                        {officialIdentity && officialTheme ? (
                          <span
                            className={`inline-flex items-center gap-1.5 font-bold ${officialTheme.accentTextClass}`}
                          >
                            <OfficialTierIcon identity={officialIdentity} className="w-3.5 h-3.5" />
                            {officialTheme.roleSubtitle}
                          </span>
                        ) : active ? (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#059669] dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {u.activePassName || 'Active Pass'} · till {formatDateShort(u.validUntil)}{' '}
                            ({daysLeft}d)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                            <XCircle className="w-3.5 h-3.5 text-slate-400" />
                            Free Tier
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {isBootstrapAdminEmail(u.email) ? (
                          <span
                            title="Ultimate Owner is permanently protected and cannot be edited or removed by anyone"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#0F172A] bg-[#FEF9C3] border border-[#FACC15] rounded-lg whitespace-nowrap"
                          >
                            <Lock className="w-3.5 h-3.5 text-[#CA8A04]" />
                            Protected · Permanent Owner
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditUser(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEditUserDraft(null);
                                setNewUserDraft(null);
                                setGrantUser(u);
                                setSelectedPlanId(plans[0]?.id ?? 'custom');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Gift className="w-3.5 h-3.5" />
                              {active ? 'Change Pass' : 'Grant Pass'}
                            </button>

                            {active && (
                              <button
                                type="button"
                                onClick={() => requestRevokePass(u)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#B45309] dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <ShieldOff className="w-3.5 h-3.5" />
                                Cancel Pass
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={deletingInspectUid === u.uid}
                              onClick={() => void requestDeleteUser(u)}
                              title="Inspect impact & delete customer account"
                              className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {deletingInspectUid === u.uid ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC2626]" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedUid(isExpanded ? null : u.uid)}
                          className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                          aria-label="Toggle user details"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  {isExpanded && canInspect && (
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Username:
                          </span>
                          {effectiveHandle ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F172A] text-[#FACC15] font-mono font-bold">
                              @{effectiveHandle}
                              <Lock className="w-3 h-3 opacity-80" />
                            </span>
                          ) : (
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              Not registered yet
                            </span>
                          )}
                          {effectiveHandle && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              (Locked — non-editable by user)
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">UID: {u.uid}</span>
                      </div>

                      {/* Actual Location vs Entered Location */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="px-3.5 py-2.5 rounded-lg bg-[#FFFDF7] dark:bg-amber-950/30 border border-[#FDE68A] dark:border-amber-800/50 space-y-0.5">
                          <p className="text-[11px] font-semibold text-[#CA8A04] dark:text-amber-400 inline-flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5" />
                            Actual Location
                          </p>
                          {!canViewUserLocations ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Restricted to Owners &amp; permitted Admins
                            </p>
                          ) : locationCache[u.uid] === 'loading' || !(u.uid in locationCache) ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Loading live location...
                            </p>
                          ) : (() => {
                              const rec = locationCache[u.uid];
                              if (
                                rec &&
                                rec !== 'loading' &&
                                typeof rec.latestLat === 'number' &&
                                typeof rec.latestLng === 'number'
                              ) {
                                const label = formatGeneralLocation({
                                  locality: rec.latestLocality,
                                  region: rec.latestRegion,
                                  country: rec.latestCountry,
                                  formattedAddress: rec.latestFormattedAddress,
                                });
                                return (
                                  <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                                    {label || 'Recorded location'}
                                  </p>
                                );
                              }
                              return (
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  No live location captured yet
                                </p>
                              );
                            })()}
                        </div>

                        <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-0.5">
                          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5" />
                            Entered Location
                          </p>
                          <p className="text-xs font-bold text-[#0F172A] dark:text-white">
                            {formatEnteredLocation(u.city, u.state)}
                          </p>
                        </div>
                      </div>

                      {u.notes && (
                        <div className="px-3.5 py-2 bg-blue-50/60 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 rounded-lg text-slate-700 dark:text-slate-200">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            Admin Notes:
                          </span>{' '}
                          {u.notes}
                        </div>
                      )}

                      {/* Full User Profile, Relationship Dossier & Pre-Deletion Risk Signals */}
                      {(() => {
                        const dossierState = dossierCache[u.uid];
                        const dossier =
                          dossierState && dossierState !== 'loading' && dossierState !== 'error'
                            ? dossierState
                            : null;
                        const lastActiveDisplay =
                          u.lastActiveDate ||
                          formatInspectorTimestamp(u.lastSessionState?.lastActiveAt || u.updatedAt);

                        return (
                          <div className="space-y-3">
                            {/* 1. Account & Access Summary */}
                            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg p-3.5 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                  <Ticket className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
                                  Account &amp; Access Summary
                                </p>
                                <div className="flex items-center gap-2">
                                  {dossierState === 'loading' && (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      Inspecting dossier...
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDossierCache((prev) => ({ ...prev, [u.uid]: 'loading' }));
                                      void fetchUserDossierForAdmin(u)
                                        .then((fresh) =>
                                          setDossierCache((prev) => ({ ...prev, [u.uid]: fresh }))
                                        )
                                        .catch(() =>
                                          setDossierCache((prev) => ({ ...prev, [u.uid]: 'error' }))
                                        );
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    Refresh Dossier
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                                    Joined
                                  </p>
                                  <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {formatInspectorTimestamp(u.createdAt)}
                                  </p>
                                </div>
                                <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                                    Last Active
                                  </p>
                                  <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {lastActiveDisplay}
                                  </p>
                                </div>
                                <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                                    Status &amp; Passes
                                  </p>
                                  <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {active ? u.activePassName || 'Active Pass' : 'Free Tier'}
                                    {dossier
                                      ? ` · ${dossier.impact.unlockedNodes} node unlock${
                                          dossier.impact.unlockedNodes === 1 ? '' : 's'
                                        }`
                                      : ''}
                                  </p>
                                </div>
                                <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                                    Points &amp; Referral
                                  </p>
                                  <p className="font-semibold text-slate-900 dark:text-white mt-0.5">
                                    {u.xp || 0} XP (Lv {u.level || 1}) ·{' '}
                                    {formatPoints(
                                      inrToPoints(
                                        Math.max(0, (u.walletEarnedInr || 0) - (u.walletSpentInr || 0))
                                      )
                                    )}{' '}
                                    (₹{Math.max(0, (u.walletEarnedInr || 0) - (u.walletSpentInr || 0))}) ·{' '}
                                    {u.referralCode ? `Code ${u.referralCode}` : 'No code'}
                                  </p>
                                </div>
                              </div>

                              {dossier &&
                                (dossier.activePasses.length > 0 || dossier.unlockedItems.length > 0) && (
                                  <div className="flex flex-wrap gap-1.5 pt-1">
                                    {dossier.activePasses.map((ap) => (
                                      <span
                                        key={ap.id}
                                        className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-medium text-[11px]"
                                      >
                                        Pass: {ap.planTitle} ({ap.status})
                                      </span>
                                    ))}
                                    {dossier.unlockedItems.map((ui) => (
                                      <span
                                        key={ui.id}
                                        className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-medium text-[11px]"
                                      >
                                        Node: {ui.title}
                                      </span>
                                    ))}
                                  </div>
                                )}
                            </div>

                            {/* 2. Comments & Feedback + 3. Friends & Connections */}
                            {dossier && (
                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                                {/* Comments & Feedback */}
                                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg p-3.5 space-y-2.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                      <MessageSquare className="w-3.5 h-3.5 text-[#CA8A04] dark:text-amber-400" />
                                      Comments &amp; Feedback ({dossier.comments.length + dossier.feedback.length})
                                    </p>
                                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                      {dossier.comments.length} comments · {dossier.feedback.length} feedback
                                    </span>
                                  </div>

                                  {dossier.comments.length === 0 && dossier.feedback.length === 0 ? (
                                    <p className="text-slate-500 dark:text-slate-400">
                                      No comments or feedback submitted by this user.
                                    </p>
                                  ) : (
                                    <ul className="max-h-56 overflow-y-auto pr-1 divide-y divide-slate-200/70 dark:divide-slate-700/70">
                                      {dossier.comments.map((c) => (
                                        <li key={`cm_${c.id}`} className="py-2 first:pt-0 last:pb-0 space-y-1">
                                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                                            <span className="font-semibold text-slate-900 dark:text-white">
                                              [{c.category}] {c.scopeTitle || c.scopeId}
                                            </span>
                                            <span className="font-mono text-[10px] text-slate-500">
                                              {formatInspectorTimestamp(c.createdAt)}
                                            </span>
                                          </div>
                                          <p className="text-slate-700 dark:text-slate-300 leading-snug">
                                            {c.body}
                                          </p>
                                          {typeof c.rating === 'number' && (
                                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                              <Star className="w-3 h-3 fill-current" />
                                              {c.rating}/5
                                            </span>
                                          )}
                                        </li>
                                      ))}
                                      {dossier.feedback.map((f) => (
                                        <li key={`fb_${f.id}`} className="py-2 first:pt-0 last:pb-0 space-y-1">
                                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                                            <span className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                              <span>[Feedback · {f.category}]</span>
                                              <span className="inline-flex items-center gap-0.5 text-amber-700 dark:text-amber-300">
                                                <Star className="w-3 h-3 fill-current" />
                                                {f.rating}/5
                                              </span>
                                              {!f.isPublic && (
                                                <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px]">
                                                  Hidden
                                                </span>
                                              )}
                                            </span>
                                            <span className="font-mono text-[10px] text-slate-500">
                                              {formatInspectorTimestamp(f.createdAt)}
                                            </span>
                                          </div>
                                          <p className="text-slate-700 dark:text-slate-300 leading-snug">
                                            {f.message}
                                          </p>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>

                                {/* Friends & Connections */}
                                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg p-3.5 space-y-2.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                      <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                      Friends &amp; Connections ({dossier.impact.totalConnections})
                                    </p>
                                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                      {dossier.impact.totalFriends} friends · {dossier.impact.totalReferrals} referrals
                                    </span>
                                  </div>

                                  {dossier.friendships.length === 0 &&
                                  dossier.friendRequests.length === 0 &&
                                  dossier.referrals.length === 0 &&
                                  dossier.focusRooms.length === 0 ? (
                                    <p className="text-slate-500 dark:text-slate-400">
                                      No friends, friend requests, referrals, or shared study rooms linked.
                                    </p>
                                  ) : (
                                    <ul className="max-h-56 overflow-y-auto pr-1 divide-y divide-slate-200/70 dark:divide-slate-700/70">
                                      {dossier.friendships.map((fr) => {
                                        const peerUid = fr.users.find((id) => id !== u.uid) || fr.users[0];
                                        const peerName =
                                          fr.displayNames?.[peerUid] ||
                                          (fr.usernames?.[peerUid] ? `@${fr.usernames[peerUid]}` : peerUid);
                                        return (
                                          <li key={`fr_${fr.id}`} className="py-1.5 flex items-center justify-between gap-2">
                                            <span className="font-semibold text-slate-900 dark:text-white truncate">
                                              Friend: {peerName}
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]">
                                              Connected
                                            </span>
                                          </li>
                                        );
                                      })}
                                      {dossier.friendRequests.map((req) => {
                                        const outgoing = req.fromUid === u.uid;
                                        const peerLabel = outgoing
                                          ? req.toDisplayName || req.toUsername || req.toUid
                                          : req.fromDisplayName || req.fromUsername || req.fromUid;
                                        return (
                                          <li key={`rq_${req.id}`} className="py-1.5 flex items-center justify-between gap-2">
                                            <span className="text-slate-700 dark:text-slate-300 truncate">
                                              {outgoing ? 'Sent request to' : 'Request from'} {peerLabel}
                                            </span>
                                            <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 font-mono text-[10px] capitalize">
                                              {req.status}
                                            </span>
                                          </li>
                                        );
                                      })}
                                      {dossier.referrals.map((ref) => {
                                        const isReferrer = ref.referrerUid === u.uid;
                                        return (
                                          <li key={`rf_${ref.id}`} className="py-1.5 flex items-center justify-between gap-2">
                                            <span className="text-slate-700 dark:text-slate-300 truncate">
                                              {isReferrer
                                                ? `Referred ${ref.refereeName}`
                                                : `Referred by ${ref.referrerName}`}{' '}
                                              ({ref.referralCode})
                                            </span>
                                            <span className="font-mono text-[10px] text-amber-700 dark:text-amber-300">
                                              ₹{isReferrer ? ref.referrerRewardInr : ref.refereeRewardInr}
                                            </span>
                                          </li>
                                        );
                                      })}
                                      {dossier.focusRooms.map((room) => (
                                        <li key={`rm_${room.id}`} className="py-1.5 flex items-center justify-between gap-2">
                                          <span className="text-slate-700 dark:text-slate-300 truncate">
                                            Study Room #{room.roomCode} ({room.hostSubject || 'Study'})
                                          </span>
                                          <span className="font-mono text-[10px] text-slate-500 capitalize">
                                            {room.status}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* 4. Pre-Deletion Impact & Signals Checklist */}
                            {dossier && (
                              <div className="rounded-lg border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 p-3.5 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                    <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                                    Pre-Deletion Impact &amp; Signals Checklist
                                  </p>
                                  {!isBootstrapAdminEmail(u.email) && (
                                    <button
                                      type="button"
                                      disabled={deletingInspectUid === u.uid}
                                      onClick={() => void requestDeleteUser(u)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#DC2626] hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      Delete User
                                    </button>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {dossier.riskSignals.map((sig) => (
                                    <div
                                      key={sig.id}
                                      className={`px-2.5 py-2 rounded border text-[11px] flex items-start gap-2 ${
                                        sig.triggered && sig.severity === 'high'
                                          ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                                          : sig.triggered
                                          ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      {sig.triggered ? (
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                      ) : (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                      )}
                                      <div className="min-w-0">
                                        <p className="font-bold">{sig.label}</p>
                                        <p className="opacity-85 leading-snug">{sig.detail}</p>
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                {dossier.warnings.length > 0 && (
                                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                                    Partial inspect notice: {dossier.warnings.join(' ')}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {(() => {
                        const lazyAttemptsState = attemptsCache[u.uid];
                        const lazyAttemptsList = Array.isArray(lazyAttemptsState)
                          ? lazyAttemptsState
                          : [];
                        const mergedAttemptsMap = new Map<string, TestAttempt>();
                        userAttempts.forEach((a) => mergedAttemptsMap.set(a.id, a));
                        lazyAttemptsList.forEach((a) => mergedAttemptsMap.set(a.id, a));
                        const allUserAttempts = Array.from(mergedAttemptsMap.values()).sort(
                          (a, b) =>
                            (b.completedAt?.toMillis?.() ?? 0) -
                            (a.completedAt?.toMillis?.() ?? 0)
                        );
                        const aq = attemptSearch.trim().toLowerCase();
                        const filteredUserAttempts = aq
                          ? allUserAttempts.filter(
                              (a) =>
                                a.testTitle.toLowerCase().includes(aq) ||
                                a.examName.toLowerCase().includes(aq) ||
                                a.mode.toLowerCase().includes(aq)
                            )
                          : allUserAttempts;

                        const noteDownloadsState = noteDownloadsCache[u.uid];
                        const allNoteDownloads = Array.isArray(noteDownloadsState)
                          ? noteDownloadsState
                          : [];
                        const nq = noteDownloadSearch.trim().toLowerCase();
                        const filteredNoteDownloads = nq
                          ? allNoteDownloads.filter(
                              (n) =>
                                n.noteTitle.toLowerCase().includes(nq) ||
                                n.examOrCategory.toLowerCase().includes(nq) ||
                                n.actionType.toLowerCase().includes(nq)
                            )
                          : allNoteDownloads;

                        return (
                          <>
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                              {/* All Tests Taken (Full Searchable & Scrollable History) */}
                              <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg p-3.5 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                    <ClipboardCheck className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
                                    All Tests Taken ({allUserAttempts.length})
                                  </p>
                                  {lazyAttemptsState === 'loading' && (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      Syncing full history...
                                    </span>
                                  )}
                                </div>

                                {allUserAttempts.length > 3 && (
                                  <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                    <input
                                      type="text"
                                      value={attemptSearch}
                                      onChange={(e) => setAttemptSearch(e.target.value)}
                                      placeholder="Filter tests by title, exam, or mode..."
                                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                                    />
                                  </div>
                                )}

                                {allUserAttempts.length === 0 ? (
                                  <p className="text-slate-500 dark:text-slate-400">
                                    {lazyAttemptsState === 'loading'
                                      ? 'Loading test attempts...'
                                      : 'No test attempts recorded yet.'}
                                  </p>
                                ) : filteredUserAttempts.length === 0 ? (
                                  <p className="text-slate-500 dark:text-slate-400">
                                    No tests matched &ldquo;{attemptSearch}&rdquo;.
                                  </p>
                                ) : (
                                  <ul className="max-h-72 overflow-y-auto pr-1 divide-y divide-slate-200/70 dark:divide-slate-700/70">
                                    {filteredUserAttempts.map((a) => (
                                      <li
                                        key={a.id}
                                        className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                                      >
                                        <div className="min-w-0 space-y-0.5">
                                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                                            {a.testTitle}
                                          </p>
                                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                            <span className="truncate max-w-[160px]">
                                              {a.examName}
                                            </span>
                                            <span>·</span>
                                            <span
                                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold uppercase ${
                                                a.mode === 'timed'
                                                  ? 'bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300 border border-blue-100 dark:border-blue-800'
                                                  : 'bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                                              }`}
                                            >
                                              {a.mode}
                                            </span>
                                            <span>·</span>
                                            <span className="font-mono">
                                              {formatDateTimeFull(a.completedAt)}
                                            </span>
                                          </div>
                                        </div>
                                        <div className="text-right shrink-0 font-mono tabular-nums">
                                          <p className="font-bold text-slate-900 dark:text-white">
                                            {a.score}/{a.maxScore}
                                          </p>
                                          <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                            {a.accuracyPct}% acc
                                          </p>
                                        </div>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              {/* All Notes & PDFs Downloaded (Lazy-Loaded on Expand) */}
                              <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg p-3.5 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                                    <BookOpen className="w-3.5 h-3.5 text-[#CA8A04] dark:text-amber-400" />
                                    Notes &amp; PDFs Downloaded ({allNoteDownloads.length})
                                  </p>
                                  {noteDownloadsState === 'loading' && (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      Loading logs...
                                    </span>
                                  )}
                                </div>

                                {allNoteDownloads.length > 3 && (
                                  <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                    <input
                                      type="text"
                                      value={noteDownloadSearch}
                                      onChange={(e) => setNoteDownloadSearch(e.target.value)}
                                      placeholder="Filter notes by title or exam..."
                                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:border-[#1D4ED8]"
                                    />
                                  </div>
                                )}

                                {noteDownloadsState === 'loading' ? (
                                  <p className="text-slate-500 dark:text-slate-400">
                                    Fetching study note download history...
                                  </p>
                                ) : noteDownloadsState === 'error' ? (
                                  <p className="text-rose-600 dark:text-rose-400">
                                    Could not load download logs for this user right now.
                                  </p>
                                ) : allNoteDownloads.length === 0 ? (
                                  <p className="text-slate-500 dark:text-slate-400">
                                    No study note or PDF downloads recorded yet.
                                  </p>
                                ) : filteredNoteDownloads.length === 0 ? (
                                  <p className="text-slate-500 dark:text-slate-400">
                                    No notes matched &ldquo;{noteDownloadSearch}&rdquo;.
                                  </p>
                                ) : (
                                  <ul className="max-h-72 overflow-y-auto pr-1 divide-y divide-slate-200/70 dark:divide-slate-700/70">
                                    {filteredNoteDownloads.map((n) => (
                                      <li
                                        key={n.id}
                                        className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                                      >
                                        <div className="min-w-0 space-y-0.5">
                                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                                            {n.noteTitle}
                                          </p>
                                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                            <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800 font-medium">
                                              {n.examOrCategory}
                                            </span>
                                            <span>·</span>
                                            <span className="font-mono">
                                              {formatDateTimeFull(n.downloadedAt)}
                                            </span>
                                          </div>
                                        </div>
                                        <span
                                          className={`shrink-0 px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                                            n.actionType === 'downloaded'
                                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                              : n.actionType === 'printed'
                                              ? 'bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                                              : 'bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                                          }`}
                                        >
                                          {n.actionType}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            </div>

                            {/* Pass Receipts */}
                            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 rounded-lg p-3.5 space-y-2">
                              <p className="font-semibold text-slate-800 dark:text-slate-100">
                                Pass Receipts ({userPasses.length})
                              </p>
                              {userPasses.length === 0 ? (
                                <p className="text-slate-500 dark:text-slate-400">
                                  No pass transactions yet.
                                </p>
                              ) : (
                                <ul className="max-h-56 overflow-y-auto pr-1 space-y-1.5">
                                  {userPasses.map((p) => (
                                    <li
                                      key={p.id}
                                      className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300"
                                    >
                                      <span className="truncate">
                                        {p.planName} ({p.paymentProvider})
                                      </span>
                                      <span className="font-mono tabular-nums shrink-0 text-slate-900 dark:text-white">
                                        ₹{p.amountInr} · till {formatDateShort(p.validUntil)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </>
                        );
                      })()}

                      {/* Vault Fuel & Patron Support History with Exact Date & Timestamp */}
                      <div className="bg-[#F4FAF6] dark:bg-emerald-950/30 border border-[#4A7C59]/25 dark:border-emerald-800/50 rounded-lg p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                            <span>⚡</span>
                            Vault Fuel History ({userFuelEntries.length})
                          </p>
                          <span className="font-mono font-bold text-[#2E553A] dark:text-emerald-300 tabular-nums">
                            Total: ₹{userFuelTotal.toLocaleString('en-IN')}
                          </span>
                        </div>
                        {userFuelEntries.length === 0 ? (
                          <p className="text-slate-500 dark:text-slate-400">
                            No Vault Fuel boosts recorded for this user yet.
                          </p>
                        ) : (
                          <ul className="divide-y divide-[#4A7C59]/15 dark:divide-emerald-800/40">
                            {userFuelEntries.map((d) => (
                              <li
                                key={d.id}
                                className="py-2 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono font-extrabold text-slate-900 dark:text-white tabular-nums">
                                      ₹{d.amountInr.toLocaleString('en-IN')}
                                    </span>
                                    <span className="text-[11px] font-semibold text-[#2E553A] dark:text-emerald-300">
                                      {d.label}
                                    </span>
                                    <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                      {formatDateTimeFull(
                                        typeof d.createdAt === 'number'
                                          ? { toDate: () => new Date(d.createdAt as number) }
                                          : d.createdAt
                                      )}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-mono text-[10px] font-semibold">
                                      {d.provider === 'razorpay' ? 'Razorpay' : 'Test'}
                                    </span>
                                    {d.emailSent && (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                        <Mail className="w-3 h-3" />
                                        Email Sent
                                      </span>
                                    )}
                                  </div>
                                  {d.message && (
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300 italic truncate">
                                      &ldquo;{d.message}&rdquo;
                                    </p>
                                  )}
                                </div>
                                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                                  ID: {d.id}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2-Step Double Confirmation Safety Modal */}
      <DoubleConfirmModal spec={confirmSpec} onClose={() => setConfirmSpec(null)} />
    </div>
  );
}
