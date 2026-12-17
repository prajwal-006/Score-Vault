import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppRoute, LegalSectionId } from '../types/platform';

export type CircuitExplorerScreen = 'portal' | 'hub' | 'exams' | 'branch' | 'active_recall';

export type CircuitNodeId =
  | 'portal'
  | 'hub'
  | 'exams'
  | 'branch'
  | 'active_recall'
  | 'exam_dashboard'
  | 'pretest_modal'
  | 'runner'
  | 'blitz'
  | 'analysis'
  | 'revision'
  | 'passes'
  | 'unlock_modal'
  | 'checkout_modal'
  | 'purchased_courses'
  | 'history'
  | 'progress'
  | 'refer'
  | 'rivals'
  | 'focus'
  | 'planner'
  | 'notifications'
  | 'faq'
  | 'faq_drawer'
  | 'feedback'
  | 'feedback_modal'
  | 'donate_modal'
  | 'profile'
  | 'settings'
  | 'legal'
  | 'admin'
  | 'auth_modal';

export type CircuitFlowGroup = 'study' | 'commerce' | 'community' | 'utility' | 'admin';

export interface CircuitNodeDefinition {
  id: CircuitNodeId;
  label: string;
  shortLabel: string;
  flowGroup: CircuitFlowGroup;
  canonicalPath: string;
  defaultRoute?: AppRoute;
  isModal?: boolean;
  requiresAuth?: boolean;
}

export interface CircuitEdgeDefinition {
  id: string;
  from: CircuitNodeId;
  to: CircuitNodeId;
  label: string;
  flowGroup: CircuitFlowGroup;
}

export const VALID_LEGAL_SECTIONS: readonly LegalSectionId[] = [
  'about',
  'contact',
  'terms',
  'privacy',
  'refund',
  'grievance',
  'disclaimer',
] as const;

export const CIRCUIT_NODES: Record<CircuitNodeId, CircuitNodeDefinition> = {
  portal: {
    id: 'portal',
    label: 'Home',
    shortLabel: 'Home',
    flowGroup: 'study',
    canonicalPath: '/',
    defaultRoute: { view: 'home' },
  },
  hub: {
    id: 'hub',
    label: 'Explore Exams',
    shortLabel: 'Explore',
    flowGroup: 'study',
    canonicalPath: '/',
    defaultRoute: { view: 'home' },
  },
  exams: {
    id: 'exams',
    label: 'Exam Directory',
    shortLabel: 'Exams',
    flowGroup: 'study',
    canonicalPath: '/',
    defaultRoute: { view: 'home' },
  },
  branch: {
    id: 'branch',
    label: 'Exam Detail',
    shortLabel: 'Exam Detail',
    flowGroup: 'study',
    canonicalPath: '/',
    defaultRoute: { view: 'home' },
  },
  active_recall: {
    id: 'active_recall',
    label: 'Active Recall',
    shortLabel: 'Recall',
    flowGroup: 'study',
    canonicalPath: '/active-recall',
    defaultRoute: { view: 'active_recall' },
  },
  exam_dashboard: {
    id: 'exam_dashboard',
    label: 'Exam Workspace',
    shortLabel: 'Workspace',
    flowGroup: 'study',
    canonicalPath: '/exam',
  },
  pretest_modal: {
    id: 'pretest_modal',
    label: 'Exam Setup',
    shortLabel: 'Setup',
    flowGroup: 'study',
    canonicalPath: '/',
    isModal: true,
  },
  runner: {
    id: 'runner',
    label: 'Test Player',
    shortLabel: 'Test Player',
    flowGroup: 'study',
    canonicalPath: '/runner',
  },
  blitz: {
    id: 'blitz',
    label: 'Speed Blitz',
    shortLabel: 'Blitz',
    flowGroup: 'study',
    canonicalPath: '/runner',
  },
  analysis: {
    id: 'analysis',
    label: 'Result & Solution Analytics',
    shortLabel: 'Analytics',
    flowGroup: 'study',
    canonicalPath: '/results',
  },
  revision: {
    id: 'revision',
    label: 'Mistake Vault',
    shortLabel: 'Mistake Vault',
    flowGroup: 'study',
    canonicalPath: '/revision',
    defaultRoute: { view: 'revision' },
    requiresAuth: true,
  },
  passes: {
    id: 'passes',
    label: 'Passes & Pricing',
    shortLabel: 'Passes',
    flowGroup: 'commerce',
    canonicalPath: '/store',
    defaultRoute: { view: 'passes' },
  },
  unlock_modal: {
    id: 'unlock_modal',
    label: 'Course Activation',
    shortLabel: 'Activate',
    flowGroup: 'commerce',
    canonicalPath: '/store',
    isModal: true,
  },
  checkout_modal: {
    id: 'checkout_modal',
    label: 'Checkout & Verification',
    shortLabel: 'Checkout',
    flowGroup: 'commerce',
    canonicalPath: '/store',
    isModal: true,
  },
  purchased_courses: {
    id: 'purchased_courses',
    label: 'My Unlocked Exams',
    shortLabel: 'Unlocked Exams',
    flowGroup: 'commerce',
    canonicalPath: '/courses',
    defaultRoute: { view: 'purchased_courses' },
    requiresAuth: true,
  },
  history: {
    id: 'history',
    label: 'Attempt History',
    shortLabel: 'History',
    flowGroup: 'study',
    canonicalPath: '/history',
    defaultRoute: { view: 'history' },
    requiresAuth: true,
  },
  progress: {
    id: 'progress',
    label: 'Progress',
    shortLabel: 'Progress',
    flowGroup: 'study',
    canonicalPath: '/progress',
    defaultRoute: { view: 'progress' },
    requiresAuth: true,
  },
  refer: {
    id: 'refer',
    label: 'Refer & Earn',
    shortLabel: 'Refer & Earn',
    flowGroup: 'community',
    canonicalPath: '/refer',
    defaultRoute: { view: 'refer' },
    requiresAuth: true,
  },
  rivals: {
    id: 'rivals',
    label: 'Find Friends',
    shortLabel: 'Find Friends',
    flowGroup: 'community',
    canonicalPath: '/rivals',
    defaultRoute: { view: 'rivals' },
    requiresAuth: true,
  },
  focus: {
    id: 'focus',
    label: 'Focus Vault',
    shortLabel: 'Focus',
    flowGroup: 'community',
    canonicalPath: '/focus',
    defaultRoute: { view: 'focus' },
    requiresAuth: true,
  },
  planner: {
    id: 'planner',
    label: 'Calendar',
    shortLabel: 'Calendar',
    flowGroup: 'community',
    canonicalPath: '/planner',
    defaultRoute: { view: 'planner' },
    requiresAuth: true,
  },
  notifications: {
    id: 'notifications',
    label: 'Notifications',
    shortLabel: 'Inbox',
    flowGroup: 'community',
    canonicalPath: '/notifications',
    defaultRoute: { view: 'notifications' },
    requiresAuth: true,
  },
  faq: {
    id: 'faq',
    label: 'FAQs',
    shortLabel: 'FAQs',
    flowGroup: 'utility',
    canonicalPath: '/faq',
    defaultRoute: { view: 'faq' },
  },
  faq_drawer: {
    id: 'faq_drawer',
    label: 'FAQs Drawer',
    shortLabel: 'FAQs',
    flowGroup: 'utility',
    canonicalPath: '/faq',
    isModal: true,
  },
  feedback: {
    id: 'feedback',
    label: 'Feedback',
    shortLabel: 'Feedback',
    flowGroup: 'utility',
    canonicalPath: '/feedback',
    defaultRoute: { view: 'feedback' },
  },
  feedback_modal: {
    id: 'feedback_modal',
    label: 'Feedback',
    shortLabel: 'Feedback',
    flowGroup: 'utility',
    canonicalPath: '/feedback',
    isModal: true,
  },
  donate_modal: {
    id: 'donate_modal',
    label: 'Back the Vault',
    shortLabel: 'Support',
    flowGroup: 'utility',
    canonicalPath: '/',
    isModal: true,
  },
  profile: {
    id: 'profile',
    label: 'Profile',
    shortLabel: 'Profile',
    flowGroup: 'utility',
    canonicalPath: '/profile',
    defaultRoute: { view: 'profile' },
    requiresAuth: true,
  },
  settings: {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    flowGroup: 'utility',
    canonicalPath: '/settings',
    defaultRoute: { view: 'settings' },
  },
  legal: {
    id: 'legal',
    label: 'Legal & Policies',
    shortLabel: 'Policies',
    flowGroup: 'utility',
    canonicalPath: '/legal/terms',
    defaultRoute: { view: 'legal', section: 'terms' },
  },
  admin: {
    id: 'admin',
    label: 'Admin Panel',
    shortLabel: 'Admin',
    flowGroup: 'admin',
    canonicalPath: '/admin',
    defaultRoute: { view: 'admin' },
    requiresAuth: true,
  },
  auth_modal: {
    id: 'auth_modal',
    label: 'Account Sign In',
    shortLabel: 'Sign In',
    flowGroup: 'utility',
    canonicalPath: '/',
    isModal: true,
  },
};

export const CIRCUIT_EDGES: readonly CircuitEdgeDefinition[] = [
  // Primary Study Circuit: Home / Explore -> Exam Detail -> Test Player -> Result Analytics -> Mistake Vault
  { id: 'study_portal_hub', from: 'portal', to: 'hub', label: 'Explore Exams', flowGroup: 'study' },
  { id: 'study_hub_exams', from: 'hub', to: 'exams', label: 'Test Series', flowGroup: 'study' },
  { id: 'study_hub_recall', from: 'hub', to: 'active_recall', label: 'Active Recall', flowGroup: 'study' },
  { id: 'study_exams_branch', from: 'exams', to: 'branch', label: 'Select Exam', flowGroup: 'study' },
  { id: 'study_branch_pretest', from: 'branch', to: 'pretest_modal', label: 'Configure Test', flowGroup: 'study' },
  { id: 'study_branch_unlock', from: 'branch', to: 'unlock_modal', label: 'Unlock Test', flowGroup: 'commerce' },
  { id: 'study_pretest_runner', from: 'pretest_modal', to: 'runner', label: 'Start Test Player', flowGroup: 'study' },
  { id: 'study_branch_runner', from: 'branch', to: 'runner', label: 'Launch Test', flowGroup: 'study' },
  { id: 'study_exam_runner', from: 'exam_dashboard', to: 'runner', label: 'Launch Test', flowGroup: 'study' },
  { id: 'study_runner_analysis', from: 'runner', to: 'analysis', label: 'Submit & Grade', flowGroup: 'study' },
  { id: 'study_analysis_revision', from: 'analysis', to: 'revision', label: 'Open Mistake Vault', flowGroup: 'study' },
  { id: 'study_analysis_runner', from: 'analysis', to: 'runner', label: 'Re-Attempt / Next Paper', flowGroup: 'study' },
  { id: 'study_revision_runner', from: 'revision', to: 'runner', label: 'Practice Mistakes', flowGroup: 'study' },
  { id: 'study_revision_blitz', from: 'revision', to: 'blitz', label: 'Error Notebook Drill', flowGroup: 'study' },
  { id: 'study_revision_exams', from: 'revision', to: 'exams', label: 'Browse Exams', flowGroup: 'study' },

  // Commerce Circuit: Passes & Pricing -> Checkout / Payment Verification -> My Unlocked Exams -> Test Player
  { id: 'comm_passes_checkout', from: 'passes', to: 'checkout_modal', label: 'Unlock Pass', flowGroup: 'commerce' },
  { id: 'comm_unlock_checkout', from: 'unlock_modal', to: 'checkout_modal', label: 'Proceed to Payment', flowGroup: 'commerce' },
  { id: 'comm_unlock_passes', from: 'unlock_modal', to: 'passes', label: 'Browse Passes', flowGroup: 'commerce' },
  { id: 'comm_checkout_courses', from: 'checkout_modal', to: 'purchased_courses', label: 'Activation Confirmed', flowGroup: 'commerce' },
  { id: 'comm_passes_courses', from: 'passes', to: 'purchased_courses', label: 'My Unlocked Exams', flowGroup: 'commerce' },
  { id: 'comm_courses_passes', from: 'purchased_courses', to: 'passes', label: 'Browse More Passes', flowGroup: 'commerce' },
  { id: 'comm_courses_branch', from: 'purchased_courses', to: 'branch', label: 'Open Course', flowGroup: 'commerce' },
  { id: 'comm_courses_exam', from: 'purchased_courses', to: 'exam_dashboard', label: 'Open Workspace', flowGroup: 'commerce' },
  { id: 'comm_courses_runner', from: 'purchased_courses', to: 'runner', label: 'Start Unlocked Test', flowGroup: 'commerce' },

  // Community & Utility Circuit
  { id: 'com_refer_passes', from: 'refer', to: 'passes', label: 'Redeem Wallet', flowGroup: 'community' },
  { id: 'com_rivals_focus', from: 'rivals', to: 'focus', label: 'Focus Study Room', flowGroup: 'community' },
  { id: 'com_rivals_notifications', from: 'rivals', to: 'notifications', label: 'View Requests', flowGroup: 'community' },
  { id: 'com_focus_rivals', from: 'focus', to: 'rivals', label: 'Find Friends', flowGroup: 'community' },
  { id: 'com_planner_runner', from: 'planner', to: 'runner', label: 'Start Scheduled Test', flowGroup: 'community' },
  { id: 'com_planner_passes', from: 'planner', to: 'passes', label: 'View Passes', flowGroup: 'community' },
  { id: 'util_profile_passes', from: 'profile', to: 'passes', label: 'Upgrade Pass', flowGroup: 'utility' },
  { id: 'util_profile_courses', from: 'profile', to: 'purchased_courses', label: 'My Unlocked Exams', flowGroup: 'utility' },
  { id: 'util_settings_passes', from: 'settings', to: 'passes', label: 'Manage Passes', flowGroup: 'utility' },
  { id: 'util_portal_feedback', from: 'portal', to: 'feedback', label: 'Open Feedback', flowGroup: 'utility' },
  { id: 'util_hub_feedback', from: 'hub', to: 'feedback', label: 'Open Feedback', flowGroup: 'utility' },
  { id: 'util_feedback_passes', from: 'feedback', to: 'passes', label: 'Explore Passes', flowGroup: 'utility' },
  { id: 'util_feedback_portal', from: 'feedback', to: 'portal', label: 'Back Home', flowGroup: 'utility' },
  { id: 'util_faq_donate', from: 'faq_drawer', to: 'donate_modal', label: 'Back the Vault', flowGroup: 'utility' },
  { id: 'util_admin_portal', from: 'admin', to: 'portal', label: 'Return to Student App', flowGroup: 'admin' },
  { id: 'util_portal_admin', from: 'portal', to: 'admin', label: 'Open Admin Panel', flowGroup: 'admin' },
];

export const STUDY_CIRCUIT_RAIL_NODES: readonly CircuitNodeId[] = [
  'exams',
  'branch',
  'runner',
  'analysis',
  'revision',
];

export const COMMERCE_CIRCUIT_RAIL_NODES: readonly CircuitNodeId[] = [
  'passes',
  'checkout_modal',
  'purchased_courses',
  'branch',
  'runner',
];

/** Canonical single-source-of-truth URL serializer for every AppRoute */
export function circuitRouteToPath(route: AppRoute): string | null {
  switch (route.view) {
    case 'home':
      return '/';
    case 'active_recall':
      return route.examId
        ? `/active-recall/${encodeURIComponent(route.examId)}`
        : '/active-recall';
    case 'exam':
      return `/exam/${encodeURIComponent(route.examId)}`;
    case 'progress':
      return '/progress';
    case 'faq':
      return '/faq';
    case 'revision':
      return '/revision';
    case 'passes':
      return '/store';
    case 'purchased_courses':
      return '/courses';
    case 'history':
      return '/history';
    case 'refer':
      return '/refer';
    case 'planner':
      return '/planner';
    case 'focus':
      return route.roomCode ? `/focus?room=${encodeURIComponent(route.roomCode)}` : '/focus';
    case 'rivals':
      return '/rivals';
    case 'notifications':
      return '/notifications';
    case 'profile':
      return '/profile';
    case 'settings':
      return '/settings';
    case 'feedback':
      return '/feedback';
    case 'analysis':
      return route.attemptId ? `/results/${encodeURIComponent(route.attemptId)}` : null;
    case 'legal':
      return `/legal/${route.section || 'terms'}`;
    case 'admin':
      return '/admin';
    case 'runner':
    case 'blitz':
      return null;
    default:
      return '/';
  }
}

/** Canonical single-source-of-truth URL parser for every supported path & alias */
export function parseCircuitPathToRoute(pathname: string, search = ''): AppRoute {
  const clean = pathname.split('?')[0].replace(/\/+$/, '') || '/';
  const lower = clean.toLowerCase();

  if (lower === '/admin' || lower === '/admin/payments') return { view: 'admin' };
  if (lower === '/progress') return { view: 'progress' };
  if (lower === '/active-recall') return { view: 'home' };
  if (lower.startsWith('/active-recall/')) return { view: 'home' };
  if (lower === '/faq') return { view: 'faq' };
  if (lower === '/revision' || lower === '/mistake-vault') return { view: 'revision' };
  if (lower === '/passes' || lower === '/store' || lower === '/pricing') {
    return { view: 'passes' };
  }
  if (
    lower === '/courses' ||
    lower === '/purchased-courses' ||
    lower === '/unlocked-exams'
  ) {
    return { view: 'purchased_courses' };
  }
  if (lower === '/history') return { view: 'history' };
  if (lower === '/refer') return { view: 'refer' };
  if (lower === '/planner' || lower === '/calendar') return { view: 'planner' };
  if (lower === '/focus') {
    const queryStr = search || (typeof window !== 'undefined' ? window.location.search : '');
    const roomCode = queryStr
      ? new URLSearchParams(queryStr).get('room')?.trim().toUpperCase() || undefined
      : undefined;
    return { view: 'focus', roomCode };
  }
  if (lower === '/rivals' || lower === '/friends') return { view: 'rivals' };
  if (lower === '/notifications') return { view: 'notifications' };
  if (lower === '/profile') return { view: 'profile' };
  if (lower === '/settings') return { view: 'settings' };
  if (lower === '/feedback') return { view: 'feedback' };
  if (lower === '/about' || lower === '/about-us') return { view: 'legal', section: 'about' };
  if (lower === '/contact' || lower === '/contact-us') return { view: 'legal', section: 'contact' };
  if (lower === '/terms' || lower === '/terms-and-conditions') {
    return { view: 'legal', section: 'terms' };
  }
  if (lower === '/privacy' || lower === '/privacy-policy') {
    return { view: 'legal', section: 'privacy' };
  }
  if (
    lower === '/refund' ||
    lower === '/refund-policy' ||
    lower === '/cancellation-policy'
  ) {
    return { view: 'legal', section: 'refund' };
  }
  if (lower === '/grievance') return { view: 'legal', section: 'grievance' };
  if (lower === '/disclaimer') return { view: 'legal', section: 'disclaimer' };
  if (lower === '/legal') return { view: 'legal', section: 'about' };
  if (lower.startsWith('/legal/')) {
    const sec = clean.slice('/legal/'.length).toLowerCase() as LegalSectionId;
    return {
      view: 'legal',
      section: VALID_LEGAL_SECTIONS.includes(sec) ? sec : 'about',
    };
  }
  if (lower.startsWith('/results/')) {
    const attemptId = decodeURIComponent(clean.slice('/results/'.length));
    if (attemptId) return { view: 'analysis', testId: attemptId, attemptId };
  }
  if (lower.startsWith('/test/') || lower.startsWith('/runner/')) {
    return { view: 'history' };
  }
  if (lower.startsWith('/exam/')) {
    const examId = decodeURIComponent(clean.slice('/exam/'.length));
    if (examId) return { view: 'exam', examId };
  }
  return { view: 'home' };
}

/** Resolves any in-app path (from notification links, banners, cards) through the Circuit Graph */
export function resolveCircuitPath(targetPath: string): {
  route: AppRoute;
  explorerOverride?: CircuitExplorerScreen;
} {
  const [rawPath, rawSearch = ''] = targetPath.split('?');
  const clean = (rawPath || '/').replace(/\/+$/, '').toLowerCase() || '/';
  if (clean === '/active-recall') {
    return { route: { view: 'active_recall' }, explorerOverride: 'active_recall' };
  }
  if (clean.startsWith('/active-recall/')) {
    const examId = decodeURIComponent(rawPath.slice('/active-recall/'.length));
    return {
      route: { view: 'active_recall', examId: examId || undefined },
      explorerOverride: 'active_recall',
    };
  }
  if (clean === '/explore' || clean === '/exams') {
    return { route: { view: 'home' }, explorerOverride: 'exams' };
  }
  return { route: parseCircuitPathToRoute(rawPath || '/', rawSearch ? `?${rawSearch}` : '') };
}

/** Maps current AppRoute + ExplorerScreen into the exact active CircuitNodeId */
export function getCircuitNodeForState(
  route: AppRoute,
  explorerView?: CircuitExplorerScreen
): CircuitNodeId {
  switch (route.view) {
    case 'home':
      if (explorerView === 'hub') return 'hub';
      if (explorerView === 'exams') return 'exams';
      if (explorerView === 'branch') return 'branch';
      if (explorerView === 'active_recall') return 'active_recall';
      return 'portal';
    case 'active_recall':
      return 'active_recall';
    case 'exam':
      return 'exam_dashboard';
    case 'runner':
      return 'runner';
    case 'blitz':
      return 'blitz';
    case 'analysis':
      return 'analysis';
    case 'revision':
      return 'revision';
    case 'passes':
      return 'passes';
    case 'purchased_courses':
      return 'purchased_courses';
    case 'history':
      return 'history';
    case 'progress':
      return 'progress';
    case 'refer':
      return 'refer';
    case 'rivals':
      return 'rivals';
    case 'focus':
      return 'focus';
    case 'planner':
      return 'planner';
    case 'notifications':
      return 'notifications';
    case 'faq':
      return 'faq';
    case 'profile':
      return 'profile';
    case 'settings':
      return 'settings';
    case 'feedback':
      return 'feedback';
    case 'legal':
      return 'legal';
    case 'admin':
      return 'admin';
    default:
      return 'portal';
  }
}

export function getConnectedTargets(fromNode: CircuitNodeId): CircuitNodeId[] {
  return CIRCUIT_EDGES.filter((e) => e.from === fromNode).map((e) => e.to);
}

export function findCircuitEdge(
  from: CircuitNodeId,
  to: CircuitNodeId
): CircuitEdgeDefinition | undefined {
  return CIRCUIT_EDGES.find((e) => e.from === from && e.to === to);
}

/** Static integrity self-check for every node and edge in the Circuit Graph */
export function auditCircuitGraph(): {
  valid: boolean;
  nodeCount: number;
  edgeCount: number;
  danglingEdges: string[];
} {
  const danglingEdges: string[] = [];
  for (const edge of CIRCUIT_EDGES) {
    if (!CIRCUIT_NODES[edge.from] || !CIRCUIT_NODES[edge.to]) {
      danglingEdges.push(edge.id);
    }
  }
  return {
    valid: danglingEdges.length === 0,
    nodeCount: Object.keys(CIRCUIT_NODES).length,
    edgeCount: CIRCUIT_EDGES.length,
    danglingEdges,
  };
}

// ============================================================================
// Global Circuit Signal Context — Energizes traces & destination nodes live
// ============================================================================

export interface CircuitSignalContextValue {
  activeNode: CircuitNodeId;
  hoveredTarget: CircuitNodeId | null;
  hoveredSource: CircuitNodeId | null;
  pulsingTarget: CircuitNodeId | null;
  energizeHover: (target: CircuitNodeId | null, source?: CircuitNodeId | null) => void;
  triggerPulse: (target: CircuitNodeId, source?: CircuitNodeId) => void;
  navigateToNode: (nodeId: CircuitNodeId) => void;
}

const noop = () => {};

const CircuitSignalContext = createContext<CircuitSignalContextValue>({
  activeNode: 'portal',
  hoveredTarget: null,
  hoveredSource: null,
  pulsingTarget: null,
  energizeHover: noop,
  triggerPulse: noop,
  navigateToNode: noop,
});

interface CircuitSignalProviderProps {
  activeNode: CircuitNodeId;
  onNavigateNode: (nodeId: CircuitNodeId) => void;
  children: ReactNode;
}

export function CircuitSignalProvider({
  activeNode,
  onNavigateNode,
  children,
}: CircuitSignalProviderProps) {
  const [hoveredTarget, setHoveredTarget] = useState<CircuitNodeId | null>(null);
  const [hoveredSource, setHoveredSource] = useState<CircuitNodeId | null>(null);
  const [pulsingTarget, setPulsingTarget] = useState<CircuitNodeId | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  const energizeHover = useCallback(
    (target: CircuitNodeId | null, source?: CircuitNodeId | null) => {
      setHoveredTarget(target);
      setHoveredSource(target ? source ?? activeNode : null);
    },
    [activeNode]
  );

  const triggerPulse = useCallback((target: CircuitNodeId) => {
    setPulsingTarget(target);
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    pulseTimerRef.current = window.setTimeout(() => {
      setPulsingTarget((cur) => (cur === target ? null : cur));
    }, 620);
  }, []);

  const navigateToNode = useCallback(
    (nodeId: CircuitNodeId) => {
      triggerPulse(nodeId);
      onNavigateNode(nodeId);
    },
    [onNavigateNode, triggerPulse]
  );

  const value = useMemo<CircuitSignalContextValue>(
    () => ({
      activeNode,
      hoveredTarget,
      hoveredSource,
      pulsingTarget,
      energizeHover,
      triggerPulse,
      navigateToNode,
    }),
    [
      activeNode,
      hoveredTarget,
      hoveredSource,
      pulsingTarget,
      energizeHover,
      triggerPulse,
      navigateToNode,
    ]
  );

  return createElement(CircuitSignalContext.Provider, { value }, children);
}

export function useCircuitSignal(): CircuitSignalContextValue {
  return useContext(CircuitSignalContext);
}
