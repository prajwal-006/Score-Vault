import type { MockTest, TestQuestion } from '../types/platform';

export interface DailySprintItem {
  id: string;
  topic: 'Current Affairs' | 'Quantitative Aptitude' | 'Logical Reasoning';
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  shortcutTip: string;
  difficulty: 1 | 2 | 3;
}

export const DAILY_SPRINT_TEST_ID = 'daily_10min_speed_sprint';

const SPRINT_QUESTION_POOL: DailySprintItem[] = [
  {
    id: 'ds_ca_01',
    topic: 'Current Affairs',
    prompt:
      'Which institution releases the Financial Stability Report (FSR) biannually in India to assess systemic risks across banks and NBFCs?',
    options: [
      'Securities and Exchange Board of India (SEBI)',
      'Reserve Bank of India (RBI)',
      'NITI Aayog',
      'Ministry of Corporate Affairs',
    ],
    correctIndex: 1,
    explanation:
      'The Reserve Bank of India publishes the Financial Stability Report twice a year reflecting the collective assessment of the Sub-Committee of the Financial Stability and Development Council (FSDC).',
    shortcutTip: 'FSR = RBI (June & December every year).',
    difficulty: 1,
  },
  {
    id: 'ds_qa_01',
    topic: 'Quantitative Aptitude',
    prompt:
      'A train running at 72 km/h crosses an electric pole in 15 seconds. What is the length of the train in metres?',
    options: ['250 m', '280 m', '300 m', '320 m'],
    correctIndex: 2,
    explanation:
      'Convert speed to m/s: 72 × (5/18) = 20 m/s. Distance covered in 15 seconds = 20 × 15 = 300 metres.',
    shortcutTip: '72 km/h = 20 m/s; multiply directly by 15s = 300 m.',
    difficulty: 1,
  },
  {
    id: 'ds_lr_01',
    topic: 'Logical Reasoning',
    prompt:
      'Find the missing term in the number series: 3, 8, 18, 38, 78, ?',
    options: ['148', '156', '158', '162'],
    correctIndex: 2,
    explanation:
      'Each term follows the rule (previous term × 2) + 2: 3×2+2 = 8, 8×2+2 = 18, 18×2+2 = 38, 38×2+2 = 78, and 78×2+2 = 158.',
    shortcutTip: 'Check differences: +5, +10, +20, +40, so next is +80 -> 78 + 80 = 158.',
    difficulty: 1,
  },
  {
    id: 'ds_ca_02',
    topic: 'Current Affairs',
    prompt:
      'Under the Constitution of India, the Finance Commission is constituted by the President every fifth year under which Article?',
    options: ['Article 265', 'Article 279A', 'Article 280', 'Article 315'],
    correctIndex: 2,
    explanation:
      'Article 280 mandates the President of India to constitute a Finance Commission every five years to recommend tax devolution between the Union and the States.',
    shortcutTip: 'Art. 279A = GST Council; Art. 280 = Finance Commission.',
    difficulty: 1,
  },
  {
    id: 'ds_qa_02',
    topic: 'Quantitative Aptitude',
    prompt:
      'A shopkeeper marks an article 40% above cost price and allows a 20% discount on the marked price. What is the net profit percentage?',
    options: ['10%', '12%', '16%', '20%'],
    correctIndex: 1,
    explanation:
      'Let CP = 100. Marked price = 140. After 20% discount, SP = 140 × 0.8 = 112. Net profit = 12%.',
    shortcutTip: 'Successive formula: +40 - 20 - (40×20)/100 = 20 - 8 = +12%.',
    difficulty: 1,
  },
  {
    id: 'ds_lr_02',
    topic: 'Logical Reasoning',
    prompt:
      'In a certain code language, "VAULT" is written as "WBVMU". How is "SCORE" written in that same code?',
    options: ['TDPSF', 'TDPRE', 'SCPSF', 'TDQSF'],
    correctIndex: 0,
    explanation:
      'Each letter is shifted forward by +1 in the English alphabet: S→T, C→D, O→P, R→S, E→F, giving TDPSF.',
    shortcutTip: 'Verify first & last letters first: S+1=T and E+1=F immediately narrows to TDPSF.',
    difficulty: 1,
  },
  {
    id: 'ds_ca_03',
    topic: 'Current Affairs',
    prompt:
      'Which of the following is the primary objective of India’s Unified Payments Interface (UPI) Lite feature launched by NPCI?',
    options: [
      'Cross-border wire transfers above ₹5 lakh',
      'Fast, PIN-less small-value offline/on-device wallet transactions',
      'Direct sovereign bond trading for retail investors',
      'Automated GST invoice reconciliation for MSMEs',
    ],
    correctIndex: 1,
    explanation:
      'UPI Lite is an on-device wallet designed by NPCI for low-value, high-frequency payments without requiring a UPI PIN per transaction, reducing load on core banking servers.',
    shortcutTip: 'UPI Lite = on-device wallet for quick small-ticket PIN-less payments.',
    difficulty: 1,
  },
  {
    id: 'ds_qa_03',
    topic: 'Quantitative Aptitude',
    prompt:
      'Pipes A and B can fill a tank in 12 hours and 18 hours respectively. If both pipes are opened together, how long will they take to fill the tank?',
    options: ['6 hours 30 mins', '7 hours 12 mins', '7 hours 30 mins', '8 hours 10 mins'],
    correctIndex: 1,
    explanation:
      'Combined rate = 1/12 + 1/18 = 5/36 tank/hour. Time = 36/5 = 7.2 hours = 7 hours 12 minutes.',
    shortcutTip: '(12 × 18) / (12 + 18) = 216 / 30 = 7.2 hrs = 7h 12m.',
    difficulty: 2,
  },
  {
    id: 'ds_lr_03',
    topic: 'Logical Reasoning',
    prompt:
      'Pointing to a photograph, Rohan said, "She is the daughter of the only son of my grandfather." How is the girl in the photograph related to Rohan?',
    options: ['Cousin', 'Niece', 'Sister', 'Aunt'],
    correctIndex: 2,
    explanation:
      'The only son of Rohan’s grandfather is Rohan’s father. The daughter of Rohan’s father is Rohan’s sister.',
    shortcutTip: 'Back-solve from "my grandfather" -> only son = Father -> Father’s daughter = Sister.',
    difficulty: 1,
  },
  {
    id: 'ds_ca_04',
    topic: 'Current Affairs',
    prompt:
      'Which Ramsar-listed wetland is the largest brackish water lagoon in India and a major wintering ground for migratory birds?',
    options: ['Wular Lake', 'Chilika Lake', 'Loktak Lake', 'Keoladeo National Park'],
    correctIndex: 1,
    explanation:
      'Chilika Lake in Odisha is India’s largest brackish water lagoon and was designated as India’s first Ramsar site in 1981 alongside Keoladeo.',
    shortcutTip: 'Chilika (Odisha) = largest brackish lagoon; Wular (J&K) = largest freshwater lake.',
    difficulty: 1,
  },
  {
    id: 'ds_qa_04',
    topic: 'Quantitative Aptitude',
    prompt:
      'The average of 5 consecutive odd numbers is 27. What is the largest of these five numbers?',
    options: ['29', '31', '33', '35'],
    correctIndex: 1,
    explanation:
      'For consecutive odd numbers, the average equals the middle (3rd) number, which is 27. The five numbers are 23, 25, 27, 29, 31. Largest = 31.',
    shortcutTip: 'Middle = 27 -> add 2 twice -> 27 + 4 = 31.',
    difficulty: 1,
  },
  {
    id: 'ds_lr_04',
    topic: 'Logical Reasoning',
    prompt:
      'Statements: All mocks are timed. Some timed tests are tough. Conclusions: (I) Some mocks are tough. (II) Some tough tests are timed.',
    options: [
      'Only Conclusion I follows',
      'Only Conclusion II follows',
      'Both I and II follow',
      'Neither I nor II follows',
    ],
    correctIndex: 1,
    explanation:
      '"Some timed tests are tough" directly converts to "Some tough tests are timed" (Conclusion II). No definite overlap between "mocks" and "tough" is guaranteed.',
    shortcutTip: 'Direct conversion of "Some A are B" is always "Some B are A".',
    difficulty: 2,
  },
  {
    id: 'ds_ca_05',
    topic: 'Current Affairs',
    prompt:
      'Which space mission by ISRO was positioned at the Sun-Earth Lagrange Point L1 to continuously observe the solar corona?',
    options: ['Chandrayaan-3', 'Aditya-L1', 'XPoSat', 'Gaganyaan-1'],
    correctIndex: 1,
    explanation:
      'Aditya-L1 is India’s first dedicated solar observatory placed in a halo orbit around the Sun-Earth L1 point (~1.5 million km from Earth).',
    shortcutTip: 'Aditya = Sun; L1 = Lagrange Point 1.',
    difficulty: 1,
  },
  {
    id: 'ds_qa_05',
    topic: 'Quantitative Aptitude',
    prompt:
      'At what rate of simple interest per annum will a sum of money double itself in 8 years?',
    options: ['10.5%', '12%', '12.5%', '15%'],
    correctIndex: 2,
    explanation:
      'To double in 8 years, Simple Interest = Principal (100%). Rate = 100 / 8 = 12.5% per annum.',
    shortcutTip: 'Doubling SI rule: R = 100 / T = 100 / 8 = 12.5%.',
    difficulty: 1,
  },
  {
    id: 'ds_lr_05',
    topic: 'Logical Reasoning',
    prompt:
      'A person walks 6 km North, then turns right and walks 8 km East. How far is the person from the starting point?',
    options: ['10 km', '12 km', '14 km', '9 km'],
    correctIndex: 0,
    explanation:
      'Using Pythagoras theorem: distance = √(6² + 8²) = √(36 + 64) = √100 = 10 km.',
    shortcutTip: 'Classic 3-4-5 Pythagorean triplet scaled by 2 -> 6-8-10.',
    difficulty: 1,
  },
];

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministically rotates 10 rapid-fire Current Affairs, Quant & Reasoning questions
 * each calendar day at zero backend/AI cost.
 */
export function buildTodayDailySprintBundle(dateKey = getTodayDateKey()): {
  mockTest: MockTest;
  questions: TestQuestion[];
  examName: string;
  dateKey: string;
} {
  let seed = 0;
  for (let i = 0; i < dateKey.length; i += 1) {
    seed = (seed * 31 + dateKey.charCodeAt(i)) % 100000;
  }
  const startOffset = seed % SPRINT_QUESTION_POOL.length;
  const picked: DailySprintItem[] = [];
  for (let i = 0; i < 10; i += 1) {
    picked.push(SPRINT_QUESTION_POOL[(startOffset + i) % SPRINT_QUESTION_POOL.length]);
  }

  const questions: TestQuestion[] = picked.map((item, idx) => ({
    id: `${DAILY_SPRINT_TEST_ID}_${dateKey}_${item.id}`,
    testId: DAILY_SPRINT_TEST_ID,
    examId: 'daily_sprint',
    subjectId: 'daily_sprint',
    topic: item.topic,
    questionType: 'single_mcq',
    prompt: item.prompt,
    options: item.options,
    correctIndex: item.correctIndex,
    explanation: item.explanation,
    shortcutTip: item.shortcutTip,
    difficulty: item.difficulty,
    orderIndex: idx,
    isFreeSample: true,
    isPublished: true,
  }));

  const mockTest: MockTest = {
    id: DAILY_SPRINT_TEST_ID,
    examId: 'daily_sprint',
    subjectId: 'daily_sprint',
    category: 'general',
    title: `Daily 10-Min Speed Sprint (${dateKey})`,
    description:
      '10 rapid-fire Current Affairs, Quantitative Aptitude & Logical Reasoning questions timed at 10 minutes. Updates your daily streak and @username rival card.',
    testType: 'gamified_sprint',
    sectionLabel: 'CA · Quant · Reasoning',
    topicLabel: 'Daily Speed Sprint',
    durationMinutes: 10,
    positiveMarks: 2,
    negativeMarks: 0.5,
    questionCount: 10,
    isFreeSample: true,
    isDailyDose: true,
    isPublished: true,
    allowSectionSwitching: true,
    xpReward: 50,
    expectedCutoff: 12,
    benchmarkAvgScore: 11.5,
    benchmarkTopperScore: 18.5,
  };

  return { mockTest, questions, examName: 'Daily 10-Min Speed Sprint', dateKey };
}
