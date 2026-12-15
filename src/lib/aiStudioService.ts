import { auth } from './firebase';
import { addQuestionToTest } from './platformService';
import { saveUpscTestNode } from './upscTreeService';
import type {
  AiStudioAuditReport,
  AiStudioBlueprint,
  AiStudioDifficultyProfile,
  AiStudioGeneratedQuestion,
  AiStudioReasoningDepth,
  AiStudioStage,
  ExamCategory,
  MainsPromptItem,
  MockTest,
  QuestionType,
  TestType,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../types/platform';

export interface AiExamPreset {
  id: string;
  label: string;
  badge: string;
  category: ExamCategory;
  organization: string;
  subExam: string;
  stage: AiStudioStage;
  testType: TestType;
  defaultCount: number;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  allowSectionSwitching: boolean;
  defaultFormats: QuestionType[];
  defaultCommand: string;
  trendTag: string;
}

export const AI_EXAM_PRESETS: AiExamPreset[] = [
  {
    id: 'upsc_prelims_gs1',
    label: 'UPSC CSE Prelims GS-I',
    badge: '2025–26 Elimination Trend',
    category: 'upsc_psc',
    organization: 'UPSC',
    subExam: 'UPSC CSE Prelims GS-I',
    stage: 'prelims_mcq',
    testType: 'full',
    defaultCount: 20,
    durationMinutes: 25,
    positiveMarks: 2,
    negativeMarks: 0.66,
    allowSectionSwitching: true,
    defaultFormats: ['multi_statement', 'pair_matching', 'assertion_reason', 'single_mcq'],
    defaultCommand:
      'Generate a latest 2025-2026 trend UPSC CSE Prelims GS Paper I test covering Indian Polity, Economy, Environment & Ecology, Geography, Science & Tech, and Current Affairs with authentic "How many of the statements/pairs are correct?" and Statement-I / Statement-II formats (+2 / -0.66).',
    trendTag: 'How-Many-Correct + Statement-I/II + Pairs',
  },
  {
    id: 'upsc_csat',
    label: 'UPSC CSAT Paper-II',
    badge: 'RC + Quant + Logic',
    category: 'upsc_psc',
    organization: 'UPSC',
    subExam: 'UPSC CSE CSAT Paper-II',
    stage: 'prelims_mcq',
    testType: 'full',
    defaultCount: 15,
    durationMinutes: 25,
    positiveMarks: 2.5,
    negativeMarks: 0.83,
    allowSectionSwitching: true,
    defaultFormats: ['passage_set', 'single_mcq', 'multi_statement'],
    defaultCommand:
      'Generate a latest 2025-2026 UPSC CSAT Paper-II test featuring inference-based Reading Comprehension passages, Number System & Permutations quantitative reasoning, and Data Sufficiency questions (+2.5 / -0.83).',
    trendTag: 'Inference RC + Number System + Sufficiency',
  },
  {
    id: 'upsc_mains_qcab',
    label: 'UPSC Mains QCAB',
    badge: '10 & 15 Mark Analytical',
    category: 'upsc_psc',
    organization: 'UPSC',
    subExam: 'UPSC CSE Mains GS',
    stage: 'mains_qcab',
    testType: 'full',
    defaultCount: 5,
    durationMinutes: 45,
    positiveMarks: 15,
    negativeMarks: 0,
    allowSectionSwitching: true,
    defaultFormats: ['single_mcq'],
    defaultCommand:
      'Generate a latest 2025-2026 UPSC CSE Mains QCAB paper with 10-mark (150 words) and 15-mark (250 words) analytical prompts across GS-II Governance & IR and GS-III Economy & Environment with structured model approaches.',
    trendTag: '150/250-Word Directive Prompts + Model Framework',
  },
  {
    id: 'bank_po_prelims',
    label: 'IBPS / SBI PO Prelims',
    badge: 'Strict 20m Sectional Lock',
    category: 'banking',
    organization: 'SBI / IBPS',
    subExam: 'PO Prelims',
    stage: 'prelims_mcq',
    testType: 'full',
    defaultCount: 30,
    durationMinutes: 20,
    positiveMarks: 1,
    negativeMarks: 0.25,
    allowSectionSwitching: false,
    defaultFormats: ['passage_set', 'single_mcq', 'multi_statement'],
    defaultCommand:
      'Generate a 2025-2026 pattern SBI/IBPS PO Prelims mock test across English Language (RC, Error Spotting, Parajumbles), Quantitative Aptitude (DI Caselet, Quadratic, Arithmetic), and Reasoning Ability (Seating Arrangement Puzzle, Syllogism, Inequality) with strict sectional timing and +1/-0.25 marking.',
    trendTag: 'Caselet DI + Puzzles + Sectional Lock',
  },
  {
    id: 'bank_clerk_prelims',
    label: 'SBI / IBPS Clerk Prelims',
    badge: 'High-Speed Accuracy',
    category: 'banking',
    organization: 'SBI / IBPS',
    subExam: 'Clerk Prelims',
    stage: 'prelims_mcq',
    testType: 'full',
    defaultCount: 30,
    durationMinutes: 20,
    positiveMarks: 1,
    negativeMarks: 0.25,
    allowSectionSwitching: false,
    defaultFormats: ['single_mcq', 'passage_set'],
    defaultCommand:
      'Generate a speed-focused 2025-2026 SBI Clerk Prelims mock test covering English Language, Numerical Ability (Simplification, Number Series, Arithmetic, Tabular DI), and Reasoning Ability (Alphanumeric Series, Blood Relations, Floor Puzzle) with exam-hall shortcuts (+1/-0.25).',
    trendTag: 'Simplification + Series + Fast Puzzles',
  },
  {
    id: 'ssc_cgl_tier1',
    label: 'SSC CGL Tier-1',
    badge: '4-Section CBT (+2 / -0.50)',
    category: 'ssc',
    organization: 'SSC',
    subExam: 'SSC CGL Tier-1',
    stage: 'prelims_mcq',
    testType: 'full',
    defaultCount: 25,
    durationMinutes: 20,
    positiveMarks: 2,
    negativeMarks: 0.5,
    allowSectionSwitching: true,
    defaultFormats: ['single_mcq', 'assertion_reason', 'passage_set'],
    defaultCommand:
      'Generate a 2025-2026 SSC CGL Tier-1 CBT mock covering General Intelligence & Reasoning, General Awareness (Static GK + 2025-26 Current Affairs), Quantitative Aptitude (Trigonometry, Geometry, Algebra, Arithmetic), and English Comprehension (Cloze, Idioms, Active-Passive) with +2/-0.50 marking.',
    trendTag: 'TCS Pattern Quant + Cloze + Current GK',
  },
  {
    id: 'capf_ac_p1',
    label: 'UPSC CAPF AC Paper-1',
    badge: 'GS + Mental Ability',
    category: 'capf_ac',
    organization: 'UPSC',
    subExam: 'CAPF AC Paper-1',
    stage: 'prelims_mcq',
    testType: 'full',
    defaultCount: 20,
    durationMinutes: 25,
    positiveMarks: 2,
    negativeMarks: 0.66,
    allowSectionSwitching: true,
    defaultFormats: ['multi_statement', 'assertion_reason', 'pair_matching', 'single_mcq'],
    defaultCommand:
      'Generate a 2025-2026 UPSC CAPF AC Paper-1 test blending NCERT General Science, Indian Polity & Defence Current Affairs, Modern History, Geography, and Quantitative/Mental Ability (+2/-0.66).',
    trendTag: 'NCERT Science + Defence CA + Multi-Statement',
  },
  {
    id: 'state_psc_prelims',
    label: 'State PSC Prelims (UPPCS / KPSC / BPSC)',
    badge: 'Factual + Analytical Mix',
    category: 'state_psc',
    organization: 'State PSC',
    subExam: 'State Civil Services Prelims',
    stage: 'prelims_mcq',
    testType: 'full',
    defaultCount: 20,
    durationMinutes: 25,
    positiveMarks: 1.5,
    negativeMarks: 0.5,
    allowSectionSwitching: true,
    defaultFormats: ['pair_matching', 'assertion_reason', 'multi_statement', 'single_mcq'],
    defaultCommand:
      'Generate a 2025-2026 State PSC Prelims GS mock with Chronological Arrangement, Match-the-Pairs, Assertion-Reason, Constitutional Articles, Budget & Welfare Schemes, and General Science.',
    trendTag: 'Chronology + Match Pairs + Assertion-Reason',
  },
  {
    id: 'rrb_ntpc_cbt1',
    label: 'RRB NTPC CBT-1',
    badge: 'GA + Maths + Reasoning',
    category: 'railways_insurance',
    organization: 'RRB',
    subExam: 'RRB NTPC CBT-1',
    stage: 'prelims_mcq',
    testType: 'full',
    defaultCount: 25,
    durationMinutes: 25,
    positiveMarks: 1,
    negativeMarks: 0.33,
    allowSectionSwitching: true,
    defaultFormats: ['single_mcq', 'assertion_reason'],
    defaultCommand:
      'Generate a 2025-2026 RRB NTPC CBT-1 mock covering General Awareness (Railways, Science, Polity, 2025-26 Current Affairs), Mathematics, and General Intelligence & Reasoning with +1/-0.33 marking.',
    trendTag: 'NCERT Science + Speed Maths + Reasoning',
  },
  {
    id: 'current_affairs_2026',
    label: '2025–2026 Current Affairs Blitz',
    badge: 'Live Web Grounded',
    category: 'upsc_psc',
    organization: 'All Exams',
    subExam: 'Current Affairs & RBI / Budget',
    stage: 'prelims_mcq',
    testType: 'gamified_sprint',
    defaultCount: 12,
    durationMinutes: 10,
    positiveMarks: 2,
    negativeMarks: 0.66,
    allowSectionSwitching: true,
    defaultFormats: ['multi_statement', 'pair_matching', 'single_mcq'],
    defaultCommand:
      'Generate a 12-question 2025-2026 Current Affairs & National Policy Blitz covering Union Budget, RBI Monetary Policy, ISRO/Space missions, Supreme Court landmark verdicts, International Summits, and Awards grounded in verified latest news.',
    trendTag: 'Verified 2025–2026 News + Policy',
  },
];

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('Admin sign-in session expired. Please sign in again.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function generateAiStudioBlueprint(params: {
  command: string;
  presetId?: string;
  stage: AiStudioStage;
  targetCount: number;
  questionFormats: QuestionType[];
  difficultyProfile: AiStudioDifficultyProfile;
  useSearchGrounding: boolean;
}): Promise<AiStudioBlueprint> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/ai-studio/blueprint', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    blueprint?: AiStudioBlueprint;
    error?: string;
  };
  if (!res.ok || !data.blueprint) {
    throw new Error(data.error || `Blueprint generation failed (HTTP ${res.status}).`);
  }
  return data.blueprint;
}

export async function generateAiStudioBatch(params: {
  blueprint: AiStudioBlueprint;
  sectionName: string;
  topics: string[];
  questionFormats: QuestionType[];
  count: number;
  startNumber: number;
  reasoningDepth: AiStudioReasoningDepth;
  excludeConcepts: string[];
  signal?: AbortSignal;
}): Promise<{
  questions: AiStudioGeneratedQuestion[];
  mainsPrompts: MainsPromptItem[];
  model: string;
  groundingSources: Array<{ title: string; uri: string }>;
}> {
  const { signal, ...payload } = params;
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/ai-studio/generate-batch', {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    questions?: AiStudioGeneratedQuestion[];
    mainsPrompts?: MainsPromptItem[];
    model?: string;
    groundingSources?: Array<{ title: string; uri: string }>;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Batch generation failed (HTTP ${res.status}).`);
  }
  return {
    questions: Array.isArray(data.questions) ? data.questions : [],
    mainsPrompts: Array.isArray(data.mainsPrompts) ? data.mainsPrompts : [],
    model: data.model || 'gemini-4-hydrogen',
    groundingSources: Array.isArray(data.groundingSources) ? data.groundingSources : [],
  };
}

export async function regenerateSingleAiQuestion(params: {
  examLabel: string;
  question: AiStudioGeneratedQuestion;
  instruction: string;
  targetFormat?: QuestionType;
  targetDifficulty?: 1 | 2 | 3;
  useSearchGrounding?: boolean;
}): Promise<AiStudioGeneratedQuestion> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/ai-studio/regenerate-one', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    question?: AiStudioGeneratedQuestion;
    error?: string;
  };
  if (!res.ok || !data.question) {
    throw new Error(data.error || `Single-question regeneration failed (HTTP ${res.status}).`);
  }
  return data.question;
}

export async function auditAiGeneratedTest(params: {
  examLabel: string;
  testTitle: string;
  questions: AiStudioGeneratedQuestion[];
}): Promise<AiStudioAuditReport> {
  const headers = await getAdminAuthHeaders();
  const res = await fetch('/api/admin/ai-studio/audit-test', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    report?: AiStudioAuditReport;
    error?: string;
  };
  if (!res.ok || !data.report) {
    throw new Error(data.error || `AI Quality Audit failed (HTTP ${res.status}).`);
  }
  return data.report;
}

function mapDifficultyToUpscLabel(d: 1 | 2 | 3): 'easy' | 'moderate' | 'hard' {
  if (d === 1) return 'easy';
  if (d === 3) return 'hard';
  return 'moderate';
}

/**
 * Publishes an AI Studio generated test directly into a selected Exam Tree section folder
 * so it appears immediately on the student website.
 */
export async function publishAiStudioTestToExamTree(params: {
  categoryNodeId: string;
  existingSiblingsCount: number;
  blueprint: AiStudioBlueprint;
  questions: AiStudioGeneratedQuestion[];
  mainsPrompts: MainsPromptItem[];
}): Promise<string> {
  const { categoryNodeId, existingSiblingsCount, blueprint, questions, mainsPrompts } = params;
  const isMains = blueprint.stage === 'mains_qcab';

  const treeQuestions: UpscTreeQuestion[] = questions.map((q, idx) => ({
    id: q.id || `q_${Date.now()}_${idx + 1}`,
    topic: q.topic || q.section || 'General',
    questionType: q.questionType || 'single_mcq',
    ...(q.statements && q.statements.length > 0 ? { statements: q.statements } : {}),
    prompt: q.passageOrSetData
      ? `${q.passageOrSetData.trim()}\n\n${q.prompt.trim()}`
      : q.prompt.trim(),
    options: q.options,
    correctIndex: q.correctIndex,
    explanation: q.explanation,
    ...(q.shortcutTip ? { shortcutTip: q.shortcutTip } : {}),
    ...(q.pyqTag ? { pyqTag: q.pyqTag } : {}),
    difficulty: mapDifficultyToUpscLabel(q.difficulty),
    ...(q.conceptTitle ? { conceptTitle: q.conceptTitle } : {}),
    ...(q.sourceReference ? { sourceReference: q.sourceReference } : {}),
  }));

  return saveUpscTestNode({
    parentId: categoryNodeId,
    title: blueprint.testTitle.trim().slice(0, 140),
    description: (blueprint.rationale || 'AI-crafted latest-trend competitive exam test.').slice(
      0,
      360
    ),
    sectionTag: blueprint.sections.map((s) => s.name).join(', ').slice(0, 80) || 'Mixed',
    testStage: blueprint.stage,
    isLiveWindow: false,
    durationMinutes: blueprint.durationMinutes,
    marksPerCorrect: blueprint.positiveMarks,
    negativeMarks: blueprint.negativeMarks,
    isFree: blueprint.isFreeSample,
    isPublished: true,
    sortOrder: existingSiblingsCount + 1,
    questions: isMains ? [] : treeQuestions,
    mainsPrompts: isMains ? mainsPrompts : [],
  });
}

/**
 * Appends AI Studio generated questions directly into an existing Exam Tree test node
 * OR an existing MockTest in the `tests` collection.
 */
export async function appendAiQuestionsToExistingTarget(params: {
  targetType: 'upsc_node' | 'mock_test';
  upscTestNode?: UpscTreeNode;
  mockTest?: MockTest;
  questions: AiStudioGeneratedQuestion[];
}): Promise<number> {
  const { targetType, upscTestNode, mockTest, questions } = params;
  if (questions.length === 0) return 0;

  if (targetType === 'upsc_node' && upscTestNode) {
    const existingQs = Array.isArray(upscTestNode.questions) ? upscTestNode.questions : [];
    const appended: UpscTreeQuestion[] = questions.map((q, idx) => ({
      id: `q_${Date.now()}_${existingQs.length + idx + 1}`,
      topic: q.topic || q.section || 'General',
      questionType: q.questionType || 'single_mcq',
      ...(q.statements && q.statements.length > 0 ? { statements: q.statements } : {}),
      prompt: q.passageOrSetData
        ? `${q.passageOrSetData.trim()}\n\n${q.prompt.trim()}`
        : q.prompt.trim(),
      options: q.options,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      ...(q.shortcutTip ? { shortcutTip: q.shortcutTip } : {}),
      ...(q.pyqTag ? { pyqTag: q.pyqTag } : {}),
      difficulty: mapDifficultyToUpscLabel(q.difficulty),
      ...(q.conceptTitle ? { conceptTitle: q.conceptTitle } : {}),
      ...(q.sourceReference ? { sourceReference: q.sourceReference } : {}),
    }));

    const merged = [...existingQs, ...appended];
    await saveUpscTestNode({
      id: upscTestNode.id,
      parentId: upscTestNode.parentId,
      title: upscTestNode.title,
      description: upscTestNode.description || '',
      sectionTag: upscTestNode.sectionTag || '',
      testStage: upscTestNode.testStage || 'prelims_mcq',
      isLiveWindow: Boolean(upscTestNode.isLiveWindow),
      durationMinutes: upscTestNode.durationMinutes || 30,
      marksPerCorrect: upscTestNode.marksPerCorrect || 2,
      negativeMarks: upscTestNode.negativeMarks ?? 0.66,
      isFree: upscTestNode.isFree !== false,
      isPublished: upscTestNode.isPublished !== false,
      sortOrder: upscTestNode.sortOrder || 1,
      questions: merged,
      mainsPrompts: upscTestNode.mainsPrompts || [],
    });
    return appended.length;
  }

  if (targetType === 'mock_test' && mockTest) {
    let added = 0;
    const baseOrder = mockTest.questionCount || 0;
    for (let i = 0; i < questions.length; i += 1) {
      const q = questions[i];
      await addQuestionToTest(
        mockTest,
        {
          topic: (q.topic || q.section || 'General').slice(0, 80),
          prompt: q.passageOrSetData
            ? `${q.passageOrSetData.trim()}\n\n${q.prompt.trim()}`
            : q.prompt,
          options: q.options,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
        },
        baseOrder + i
      );
      added += 1;
    }
    return added;
  }

  return 0;
}
