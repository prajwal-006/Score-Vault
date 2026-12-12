import type { User } from 'firebase/auth';
import { DEFAULT_SITE_SETTINGS } from '../data/seedPlatform';
import type {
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
  attemptCountsByTest: Record<string, number>;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  onBack: () => void;
  onOpenExam: (examId: string) => void;
  onStartTest: (test: MockTest) => void;
  onStartBlitz?: (test: MockTest) => void;
  onUnlockPass: (testTitle: string, category?: ExamCategory) => void;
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
  attemptCountsByTest,
  user,
  profile,
  isAdmin,
  onOpenExam,
  onStartTest,
  onStartBlitz,
  onUnlockPass,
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
        attemptCountsByTest={attemptCountsByTest}
        profile={profile}
        isAdmin={isAdmin}
        initialExamId={exam.id}
        onSelectExamRoute={onOpenExam}
        onStartTest={onStartTest}
        onStartBlitz={onStartBlitz}
        onUnlockPass={onUnlockPass}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-10">
        <TestCommentsSection
          scopeType="exam"
          scopeId={exam.id}
          scopeTitle={exam.name}
          user={user}
          displayName={profile?.displayName}
          onSignIn={onSignIn}
          onOpenLegal={onOpenLegal}
        />
      </div>
    </div>
  );
}
