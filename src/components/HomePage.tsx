import type { User } from 'firebase/auth';
import type { ResolvedResumeTarget } from '../lib/sessionRestore';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  AppRoute,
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
  userAttempts: TestAttempt[];
  userPasses: PassPurchase[];
  resumeTarget?: ResolvedResumeTarget | null;
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  seeding: boolean;
  todaySprintCompleted?: boolean;
  explorerView?: ExplorerScreenView;
  explorerPathIds?: string[];
  activeHubButtonId?: string | null;
  recallPathIds?: string[];
  exploreMode?: 'test_series' | 'active_recall';
  recallExamId?: string;
  onExplorerChange?: (view: ExplorerScreenView, pathIds: string[]) => void;
  onHubButtonSelect?: (btn: HubButtonConfig | null) => void;
  onRecallPathChange?: (pathIds: string[]) => void;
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
  onSeedUpscTree: () => void;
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
  userAttempts,
  userPasses,
  loading,
  user,
  profile,
  isAdmin,
  seeding,
  todaySprintCompleted = false,
  explorerView,
  explorerPathIds,
  activeHubButtonId,
  recallPathIds,
  exploreMode,
  recallExamId,
  onExplorerChange,
  onHubButtonSelect,
  onRecallPathChange,
  onExploreModeChange,
  onNavigateRoute,
  onStartUpscTest,
  onStartDailySprint,
  onOpenTestCalendar,
  onEditHomeSettings,
  onEditHubButtons,
  onSignIn,
  onNavigatePasses,
  onSeedUpscTree,
  onNotify,
}: HomePageProps) {
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#FFFDF7] dark:bg-[#0B1120] transition-colors">
      <UpscExplorerFlow
        siteSettings={siteSettings}
        nodes={upscNodes}
        hubButtons={hubButtons}
        activeRecallNodes={activeRecallNodes}
        legacyTests={legacyTests}
        legacyExams={legacyExams}
        scheduledTests={scheduledTests}
        activeRecallGames={activeRecallGames}
        userId={user?.uid ?? null}
        loading={loading}
        userAttempts={userAttempts}
        userPasses={userPasses}
        profile={profile}
        isAdmin={isAdmin}
        seeding={seeding}
        todaySprintCompleted={todaySprintCompleted}
        controlledView={explorerView}
        controlledPathIds={explorerPathIds}
        controlledHubButtonId={activeHubButtonId}
        controlledRecallPathIds={recallPathIds}
        controlledExploreMode={exploreMode}
        controlledRecallExamId={recallExamId}
        onNavigationChange={onExplorerChange}
        onHubButtonSelect={onHubButtonSelect}
        onRecallPathChange={onRecallPathChange}
        onExploreModeChange={onExploreModeChange}
        onNavigateRoute={onNavigateRoute}
        onStartUpscTest={onStartUpscTest}
        onStartDailyQuiz={onStartDailySprint}
        onOpenTestCalendar={onOpenTestCalendar}
        onEditHomeSettings={onEditHomeSettings}
        onEditHubButtons={onEditHubButtons}
        onSignIn={onSignIn}
        onUnlockPass={(category) => onNavigatePasses(category)}
        onSeedUpscTree={onSeedUpscTree}
        onNotify={onNotify}
      />
    </div>
  );
}
