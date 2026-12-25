import type { MutableRefObject } from 'react';
import type { User } from 'firebase/auth';
import type { TestAccessDescriptor } from '../lib/accessControl';
import type { ResolvedResumeTarget } from '../lib/sessionRestore';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  ActiveUserPass,
  AppRoute,
  BannerCtaAction,
  BroadcastBanner,
  Exam,
  ExamCategory,
  ExamMode,
  HubButtonConfig,
  MockTest,
  PassPurchase,
  ScheduledTestEvent,
  SiteSettings,
  TestAttempt,
  UpscTreeNode,
  UserProfile,
} from '../types/platform';
import { UpscExplorerFlow, type ExplorerScreenView } from './UpscExplorerFlow';

interface HomePageProps {
  siteSettings: SiteSettings;
  upscNodes: UpscTreeNode[];
  hubButtons?: HubButtonConfig[];
  activeRecallNodes?: ActiveRecallTreeNode[];
  legacyTests?: MockTest[];
  legacyExams?: Exam[];
  scheduledTests?: ScheduledTestEvent[];
  activeRecallGames?: ActiveRecallGame[];
  allowedExamKeys?: Set<string> | null;
  userAttempts: TestAttempt[];
  userPasses: PassPurchase[];
  activeUserPasses?: ActiveUserPass[];
  unlockedItemIds?: Set<string>;
  justUnlockedAt?: number;
  resumeTarget?: ResolvedResumeTarget | null;
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  hasEffectivePass?: boolean;
  userTier?: 'guest' | 'free' | 'paid';
  banners?: BroadcastBanner[];
  onBannerAction?: (action: BannerCtaAction, couponCode?: string) => void;
  isAllAccess?: boolean;
  seeding: boolean;
  todaySprintCompleted?: boolean;
  explorerView?: ExplorerScreenView;
  explorerPathIds?: string[];
  explorerCategoryId?: string | null;
  highlightedTestId?: string | null;
  activeHubButtonId?: string | null;
  recallPathIds?: string[];
  exploreMode?: 'test_series' | 'active_recall';
  recallExamId?: string;
  recallGameId?: string | null;
  explorerStepBackRef?: MutableRefObject<(() => boolean) | null>;
  onExplorerChange?: (view: ExplorerScreenView, pathIds: string[]) => void;
  onExplorerCategorySelect?: (categoryId: string | null) => void;
  onHubButtonSelect?: (btn: HubButtonConfig | null) => void;
  onRecallPathChange?: (pathIds: string[]) => void;
  onRecallGameChange?: (gameId: string | null) => void;
  onExploreModeChange?: (mode: 'test_series' | 'active_recall') => void;
  onNavigateRoute?: (route: AppRoute) => void;
  onStartUpscTest: (testNode: UpscTreeNode) => void;
  onStartDailySprint?: () => void;
  onOpenTestCalendar?: () => void;
  onEditHomeSettings?: () => void;
  onEditHubButtons?: () => void;
  onResumeDraft: (test: MockTest, mode: ExamMode) => void;
  onDismissResumeTarget?: () => void;
  onSignIn?: () => void;
  onNavigatePasses: (category?: ExamCategory) => void;
  onSelectCoursePlan?: (planId: string) => void;
  onUnlockTest?: (descriptor: TestAccessDescriptor) => void;
  onSeedUpscTree: () => void;
  onStartFreeSample?: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

export function HomePage({
  siteSettings,
  upscNodes,
  hubButtons = [],
  activeRecallNodes = [],
  legacyTests = [],
  legacyExams = [],
  scheduledTests = [],
  activeRecallGames = [],
  allowedExamKeys = null,
  userAttempts,
  userPasses,
  activeUserPasses = [],
  unlockedItemIds,
  justUnlockedAt = 0,
  loading,
  user,
  profile,
  isAdmin,
  hasEffectivePass = false,
  userTier,
  banners = [],
  onBannerAction,
  isAllAccess,
  seeding,
  todaySprintCompleted = false,
  explorerView,
  explorerPathIds,
  explorerCategoryId,
  highlightedTestId,
  activeHubButtonId,
  recallPathIds,
  exploreMode,
  recallExamId,
  recallGameId,
  explorerStepBackRef,
  onExplorerChange,
  onExplorerCategorySelect,
  onHubButtonSelect,
  onRecallPathChange,
  onRecallGameChange,
  onExploreModeChange,
  onNavigateRoute,
  onStartUpscTest,
  onStartDailySprint,
  onOpenTestCalendar,
  onEditHomeSettings,
  onEditHubButtons,
  onSignIn,
  onNavigatePasses,
  onSelectCoursePlan,
  onUnlockTest,
  onSeedUpscTree,
  onStartFreeSample,
  onNotify,
}: HomePageProps) {
  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-transparent transition-colors">
      <UpscExplorerFlow
        siteSettings={siteSettings}
        nodes={upscNodes}
        hubButtons={hubButtons}
        activeRecallNodes={activeRecallNodes}
        legacyTests={legacyTests}
        legacyExams={legacyExams}
        scheduledTests={scheduledTests}
        activeRecallGames={activeRecallGames}
        allowedExamKeys={allowedExamKeys}
        userId={user?.uid ?? null}
        loading={loading}
        userAttempts={userAttempts}
        userPasses={userPasses}
        activeUserPasses={activeUserPasses}
        unlockedItemIds={unlockedItemIds}
        justUnlockedAt={justUnlockedAt}
        profile={profile}
        isAdmin={isAdmin}
        hasEffectivePass={hasEffectivePass}
        userTier={userTier}
        banners={banners}
        onBannerAction={onBannerAction}
        isAllAccess={isAllAccess}
        seeding={seeding}
        todaySprintCompleted={todaySprintCompleted}
        controlledView={explorerView}
        controlledPathIds={explorerPathIds}
        controlledCategoryId={explorerCategoryId}
        highlightedTestId={highlightedTestId}
        controlledHubButtonId={activeHubButtonId}
        controlledRecallPathIds={recallPathIds}
        controlledExploreMode={exploreMode}
        controlledRecallExamId={recallExamId}
        controlledRecallGameId={recallGameId}
        stepBackRef={explorerStepBackRef}
        onNavigationChange={onExplorerChange}
        onCategorySelect={onExplorerCategorySelect}
        onHubButtonSelect={onHubButtonSelect}
        onRecallPathChange={onRecallPathChange}
        onRecallGameChange={onRecallGameChange}
        onExploreModeChange={onExploreModeChange}
        onNavigateRoute={onNavigateRoute}
        onStartUpscTest={onStartUpscTest}
        onStartDailyQuiz={onStartDailySprint}
        onOpenTestCalendar={onOpenTestCalendar}
        onEditHomeSettings={onEditHomeSettings}
        onEditHubButtons={onEditHubButtons}
        onSignIn={onSignIn}
        onUnlockPass={(category) => onNavigatePasses(category)}
        onSelectCoursePlan={onSelectCoursePlan}
        onUnlockTest={onUnlockTest}
        onSeedUpscTree={onSeedUpscTree}
        onStartFreeSample={onStartFreeSample}
        onNotify={onNotify}
      />
    </div>
  );
}
