import { useMemo } from 'react';
import type { User } from 'firebase/auth';
import {
  buildSelectableExamOptions,
  buildTreeNodePathLabelMap,
  buildUnionActivePasses,
  collectKnownTreeNodeIds,
  doesAllowedExamMatchTest,
  inferCategoryFromLabel,
  normalizeCategoryTag,
  normalizeExamIdTag,
  toMillisSafe,
  type ActiveUserPass,
} from '../lib/accessControl';
import { resolveExamRegistryEntry } from '../lib/examLanguages';
import { isSubscriptionEntitled } from '../data/subscriptionPlans';
import type {
  Exam,
  PassPurchase,
  TestAttempt,
  UpscTreeNode,
  UserProfile,
  UserSubscriptionRecord,
} from '../types/platform';

export type UserTier = 'guest' | 'free' | 'paid';

export interface UnlockedExamEntry {
  id: string;
  label: string;
  category: string;
  policyKey: string;
  requiresStateCircle: boolean;
}

export interface UnlockedScopes {
  isAllAccess: boolean;
  allowedCategories: string[];
  allowedExams: string[];
  activePasses: ActiveUserPass[];
  unlockedExamEntries: UnlockedExamEntry[];
}

export interface UserTierAndScope {
  tier: UserTier;
  isGuest: boolean;
  isFree: boolean;
  isPaid: boolean;
  unlockedScopes: UnlockedScopes;
  matchesExamScope: (descriptor: {
    id?: string;
    examId?: string;
    name?: string;
    title?: string;
    category?: string;
    ancestorExamIds?: string[];
  }) => boolean;
  matchesAttemptScope: (attempt: Pick<TestAttempt, 'examId' | 'examName'>) => boolean;
}

interface UseUserTierAndScopeParams {
  user: User | null;
  profile: UserProfile | null;
  directActivePasses: ActiveUserPass[];
  legacyPasses?: PassPurchase[];
  userSubscriptions?: UserSubscriptionRecord[];
  exams?: Exam[];
  upscNodes?: UpscTreeNode[];
  isAdmin?: boolean;
}

/**
 * Central 3-Tier Access & Entitlement Resolver:
 * - 'guest' : User is not signed in.
 * - 'free'  : User is signed in with zero active, unexpired passes/subscriptions.
 * - 'paid'  : User is signed in with >= 1 active, unexpired pass (returning exact unlockedScopes union).
 */
export function useUserTierAndScope({
  user,
  profile,
  directActivePasses,
  legacyPasses = [],
  userSubscriptions = [],
  exams = [],
  upscNodes = [],
  isAdmin = false,
}: UseUserTierAndScopeParams): UserTierAndScope {
  return useMemo(() => {
    const nowMs = Date.now();

    if (!user) {
      const emptyScopes: UnlockedScopes = {
        isAllAccess: false,
        allowedCategories: [],
        allowedExams: [],
        activePasses: [],
        unlockedExamEntries: [],
      };
      return {
        tier: 'guest',
        isGuest: true,
        isFree: false,
        isPaid: false,
        unlockedScopes: emptyScopes,
        matchesExamScope: () => false,
        matchesAttemptScope: () => false,
      };
    }

    const mergedPasses = buildUnionActivePasses(directActivePasses, legacyPasses, profile);
    const activeUnexpiredPasses = mergedPasses.filter(
      (p) => p.status === 'active' && toMillisSafe(p.expiresAt) > nowMs
    );

    const hasActiveSubscription = userSubscriptions.some((s) => isSubscriptionEntitled(s, nowMs));

    const hasAnyPaidEntitlement =
      isAdmin || activeUnexpiredPasses.length > 0 || hasActiveSubscription;

    if (!hasAnyPaidEntitlement) {
      const emptyScopes: UnlockedScopes = {
        isAllAccess: false,
        allowedCategories: [],
        allowedExams: [],
        activePasses: [],
        unlockedExamEntries: [],
      };
      return {
        tier: 'free',
        isGuest: false,
        isFree: true,
        isPaid: false,
        unlockedScopes: emptyScopes,
        matchesExamScope: () => false,
        matchesAttemptScope: () => false,
      };
    }

    // Paid tier: compute exact union of allowedCategories, allowedExams, and isAllAccess
    let isAllAccess = isAdmin || hasActiveSubscription;
    const categorySet = new Set<string>();
    const examSet = new Set<string>();

    for (const pass of activeUnexpiredPasses) {
      const scope = pass.accessScope;
      if (!scope) continue;
      if (scope.isAllAccess) {
        isAllAccess = true;
      }
      for (const cat of scope.allowedCategories || []) {
        const norm = normalizeCategoryTag(cat);
        if (norm) categorySet.add(norm);
      }
      for (const eid of scope.allowedExams || []) {
        const norm = normalizeExamIdTag(eid);
        if (norm) examSet.add(norm);
      }
    }

    const allowedCategories = Array.from(categorySet).sort((a, b) => a.localeCompare(b));
    const allowedExams = Array.from(examSet).sort((a, b) => a.localeCompare(b));

    // Resolve concrete exam preference cards strictly within unlockedScopes
    const knownTreeNodeIds = collectKnownTreeNodeIds(upscNodes);
    const treeLabelMap = buildTreeNodePathLabelMap(upscNodes);
    const allOptions = buildSelectableExamOptions(exams, upscNodes);
    const matchedEntriesMap = new Map<string, UnlockedExamEntry>();

    const addOption = (opt: { id: string; name: string; category: string }) => {
      const entry = resolveExamRegistryEntry(opt.id, opt.name, opt.category);
      const dedupeKey = opt.id.toLowerCase();
      if (!matchedEntriesMap.has(dedupeKey)) {
        matchedEntriesMap.set(dedupeKey, {
          id: opt.id,
          label: opt.name,
          category: normalizeCategoryTag(opt.category) || entry.category,
          policyKey: entry.key,
          requiresStateCircle: entry.mode === 'state_circle_regional',
        });
      }
    };

    if (isAllAccess) {
      for (const opt of allOptions.slice(0, 12)) {
        addOption(opt);
      }
    } else {
      for (const opt of allOptions) {
        const optCat = normalizeCategoryTag(opt.category);
        const optId = normalizeExamIdTag(opt.id);
        const matchesCat = optCat && categorySet.has(optCat);
        const matchesExam = examSet.has(optId);
        if (matchesCat || matchesExam) {
          addOption(opt);
        }
      }
      // If user purchased a specific exam/tree node ID not yet in selectable options, still render its card
      for (const eid of allowedExams) {
        if (!matchedEntriesMap.has(eid)) {
          const treeLabel = treeLabelMap.get(eid);
          const entry = resolveExamRegistryEntry(eid, treeLabel || eid);
          matchedEntriesMap.set(eid, {
            id: eid,
            label: treeLabel || entry.label || eid.toUpperCase(),
            category: entry.category,
            policyKey: entry.key,
            requiresStateCircle: entry.mode === 'state_circle_regional',
          });
        }
      }
    }

    const unlockedExamEntries = Array.from(matchedEntriesMap.values());

    const matchesExamScope: UserTierAndScope['matchesExamScope'] = (descriptor) => {
      if (isAllAccess) return true;
      const cat = normalizeCategoryTag(
        descriptor.category ||
          (descriptor.name || descriptor.title
            ? inferCategoryFromLabel(`${descriptor.name || ''} ${descriptor.title || ''}`)
            : '')
      );
      if (cat && categorySet.has(cat)) return true;

      const fullDescriptor = {
        id: descriptor.id,
        examId: descriptor.examId,
        ancestorExamIds: descriptor.ancestorExamIds,
        ancestorTokens: [
          descriptor.name || '',
          descriptor.title || '',
          ...(descriptor.ancestorExamIds || []),
        ].filter(Boolean),
        category: cat,
        title: descriptor.title || descriptor.name,
      };
      return allowedExams.some((eid) =>
        doesAllowedExamMatchTest(eid, fullDescriptor, knownTreeNodeIds)
      );
    };

    const matchesAttemptScope: UserTierAndScope['matchesAttemptScope'] = (attempt) => {
      if (isAllAccess) return true;
      if (attempt.examId === 'daily_sprint') return true;
      return matchesExamScope({
        examId: attempt.examId,
        name: attempt.examName,
      });
    };

    return {
      tier: 'paid',
      isGuest: false,
      isFree: false,
      isPaid: true,
      unlockedScopes: {
        isAllAccess,
        allowedCategories,
        allowedExams,
        activePasses: activeUnexpiredPasses,
        unlockedExamEntries,
      },
      matchesExamScope,
      matchesAttemptScope,
    };
  }, [
    user,
    profile,
    directActivePasses,
    legacyPasses,
    userSubscriptions,
    exams,
    upscNodes,
    isAdmin,
  ]);
}
