import type { User } from 'firebase/auth';
import { DEFAULT_SITE_SETTINGS } from '../data/seedPlatform';
import type { TestAccessDescriptor } from '../lib/accessControl';
import type {
  ActiveUserPass,
  Exam,
  ExamCategory,
  LegalSectionId,
  MockTest,
  PassPurchase,
  SiteSettings,
  Subject,
  TestAttempt,
  TestType,
  UserProfile,
} from '../types/platform';
import { ExamQuestTree } from './ExamQuestTree';
import { TestCommentsSection } from './TestCommentsSection';

interface ExamDashboardProps {
  exam: Exam;
  allExams: Exam[];
  subjects: Subject[];
  tests: MockTest[];
  siteSettings?: SiteSettings;
  userAttempts: TestAttempt[];
  userPasses: PassPurchase[];
  activeUserPasses?: ActiveUserPass[];
  unlockedItemIds?: Set<string>;
  justUnlockedAt?: number;
  attemptCountsByTest: Record<string, number>;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  onBack: () => void;
  onOpenExam: (examId: string) => void;
  onStartTest: (test: MockTest) => void;
  onStartBlitz?: (test: MockTest) => void;
  onUnlockPass: (testTitle: string, category?: ExamCategory) => void;
  onUnlockTest?: (descriptor: TestAccessDescriptor) => void;
  onSignIn: () => void;
  onOpenLegal: (section: LegalSectionId) => void;
  initialTab?: TestType;
}

export function ExamDashboard({
  exam,
  allExams,
  subjects,
  tests,
  siteSettings = DEFAULT_SITE_SETTINGS,
  userAttempts,
  userPasses,
  activeUserPasses = [],
  unlockedItemIds,
  justUnlockedAt = 0,
  attemptCountsByTest,
  user,
  profile,
  isAdmin,
  onOpenExam,
  onStartTest,
  onStartBlitz,
  onUnlockPass,
  onUnlockTest,
  onSignIn,
  onOpenLegal,
}: ExamDashboardProps) {
  return (
    <div className="space-y-4">
      <ExamQuestTree
        exams={allExams}
        subjects={subjects}
        tests={tests}
        siteSettings={siteSettings}
        userAttempts={userAttempts}
        userPasses={userPasses}
        activeUserPasses={activeUserPasses}
        unlockedItemIds={unlockedItemIds}
        justUnlockedAt={justUnlockedAt}
        attemptCountsByTest={attemptCountsByTest}
        profile={profile}
        isAdmin={isAdmin}
        initialExamId={exam.id}
        onSelectExamRoute={onOpenExam}
        onStartTest={onStartTest}
        onStartBlitz={onStartBlitz}
        onUnlockPass={onUnlockPass}
        onUnlockTest={onUnlockTest}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-10">
        <TestCommentsSection
          scopeType="exam"
          scopeId={exam.id}
          scopeTitle={exam.name}
          user={user}
          profile={profile}
          onSignIn={onSignIn}
          onOpenLegal={onOpenLegal}
        />
      </div>
    </div>
  );
}
