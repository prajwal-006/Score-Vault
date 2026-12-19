import type {
  FlashcardItem,
  FlashcardsPayload,
  QuestionType,
  UpscTreeQuestion,
} from '../types/platform';

export type ProgressCallback = (
  percent: number,
  stageLabel: string,
  detail?: string
) => void;

export interface ParseDiagnosticsRow {
  rowNumber: number;
  status: 'valid' | 'skipped';
  reason?: string;
  preview: string;
}

export interface QuestionParseResult {
  questions: UpscTreeQuestion[];
  skippedCount: number;
  diagnostics: ParseDiagnosticsRow[];
  detectedColumns?: string[];
}

export interface TestImportPreviewRow {
  rowNumber: number;
  topic: string;
  prompt: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctIndex: number;
  correctLetter: 'A' | 'B' | 'C' | 'D';
  explanation: string;
  shortcutTip: string;
}

export interface TestImportResult {
  questions: UpscTreeQuestion[];
  validCount: number;
  skippedCount: number;
  previewRows: TestImportPreviewRow[];
  diagnostics: ParseDiagnosticsRow[];
}

export interface ActiveRecallSheetPreviewRow {
  rowNumber: number;
  topic: string;
  front: string;
  back: string;
  hint: string;
  tags: string;
}

export interface ActiveRecallSheetImportResult {
  payload: FlashcardsPayload;
  cards: FlashcardItem[];
  notesSummary: string[];
  topics: string[];
  validCount: number;
  skippedCount: number;
  previewRows: ActiveRecallSheetPreviewRow[];
  diagnostics: ParseDiagnosticsRow[];
}

export const SAMPLE_QUESTIONS_CSV = [
  'topic,questionType,statements,prompt,optionA,optionB,optionC,optionD,correctIndex,explanation,shortcutTip,pyqTag,difficulty,conceptTitle,sourceReference',
  '"Banking Awareness","single_mcq","","Which committee recommended the establishment of NABARD in India?","Narasimham Committee","B. Sivaraman Committee","Rangarajan Committee","Urjit Patel Committee","B","NABARD was established on 12 July 1982 on the recommendations of the B. Sivaraman Committee (CRAFICARD).","Sivaraman = Agriculture & Rural (NABARD 1982).","IBPS PO 2023","easy","NABARD Origin","NABARD Act 1981"',
  '"Indian Polity","multi_statement","1. Article 32 empowers the Supreme Court to issue writs for Fundamental Rights. || 2. High Courts can issue writs only for Fundamental Rights under Article 226. || 3. Dr. B.R. Ambedkar called Article 32 the heart and soul of the Constitution.","Which of the statements given above is/are correct?","1 and 2 only","1 and 3 only","2 and 3 only","1, 2 and 3","B","Statements 1 and 3 are correct. High Courts under Article 226 have wider writ jurisdiction covering both Fundamental and legal rights.","Article 226 (High Court) is wider than Article 32 (Supreme Court).","UPSC Prelims 2022","medium","Writ Jurisdiction","Constitution of India Arts 32 & 226"',
  '"Quantitative Aptitude","single_mcq","","A sum of Rs. 8,000 invested at 10% p.a. compounded annually amounts to how much after 2 years?","Rs. 9,600","Rs. 9,680","Rs. 9,720","Rs. 9,800","B","Effective 2-year CI rate at 10% is 10 + 10 + (10*10)/100 = 21%. Amount = 8000 x 1.21 = Rs. 9,680.","Use successive % formula: a + b + (ab/100).","SBI Clerk 2024","easy","Compound Interest Rate","Quantitative Aptitude"',
  '"Monetary Policy","assertion_reason","Assertion (A): Higher Repo Rate helps control demand-pull inflation. || Reason (R): It raises borrowing costs for banks and slows credit growth.","Select the correct answer using the codes below:","Both A and R are true, and R is the correct explanation of A","Both A and R are true, but R is not the correct explanation of A","A is true, but R is false","A is false, but R is true","A","When RBI raises the Repo Rate, liquidity gets costlier for banks, raising lending rates and cooling excess demand.","Higher Repo = Costlier Loans = Lower Demand Inflation.","RBI Grade B 2023","medium","Repo Rate Transmission","RBI Monetary Policy Report"',
  '"Reasoning Ability","single_mcq","","In a certain code language, VAULT is written as WBVUM. How is SCORE written in the same code?","TDPSF","TDPSE","TDQSF","SCPSF","A","Each letter is shifted forward by +1: S->T, C->D, O->P, R->S, E->F gives TDPSF.","Check first and last letter shift (+1) first to eliminate quickly.","SSC CGL 2024","easy","Letter Shifting Cipher","General Intelligence"',
].join('\n');

export const SAMPLE_QUESTIONS_JSON = JSON.stringify(
  {
    metadata: {
      schemaVersion: '2.0',
      description: 'Comprehensive Score Vault template. Supports 500+ questions safely via automatic chunked storage.',
      supportedQuestionTypes: ['single_mcq', 'multi_statement', 'assertion_reason', 'match_the_following'],
    },
    questions: [
      {
        topic: 'Banking & RBI',
        questionType: 'single_mcq',
        prompt:
          'What is the minimum paid-up equity capital required to set up a Small Finance Bank (SFB) in India as per RBI guidelines?',
        options: ['Rs. 100 crore', 'Rs. 200 crore', 'Rs. 300 crore', 'Rs. 500 crore'],
        correctIndex: 'B',
        explanation:
          'Under RBI on-tap licensing guidelines for Small Finance Banks, the minimum paid-up voting equity capital is Rs. 200 crore.',
        shortcutTip: 'SFB = Rs. 200 Cr; Universal Bank = Rs. 500 Cr.',
        pyqTag: 'IBPS PO 2023',
        difficulty: 'easy',
        conceptTitle: 'Small Finance Bank Licensing',
        sourceReference: 'RBI On-Tap Licensing Guidelines',
      },
      {
        topic: 'Indian Polity',
        questionType: 'multi_statement',
        statements: [
          '1. Article 32 empowers the Supreme Court to issue writs for Fundamental Rights.',
          '2. High Courts can issue writs only for Fundamental Rights under Article 226.',
          '3. Dr. B.R. Ambedkar called Article 32 the heart and soul of the Constitution.',
        ],
        prompt: 'Which of the statements given above is/are correct?',
        options: ['1 and 2 only', '1 and 3 only', '2 and 3 only', '1, 2 and 3'],
        correctIndex: 'B',
        explanation:
          'Statements 1 and 3 are correct. High Courts under Article 226 can issue writs for both Fundamental Rights and ordinary legal rights.',
        shortcutTip: 'Article 226 (High Court) is wider than Article 32 (Supreme Court).',
        pyqTag: 'UPSC Prelims 2022',
        difficulty: 'medium',
        conceptTitle: 'Writ Jurisdiction',
        sourceReference: 'Constitution of India Arts 32 & 226',
      },
      {
        topic: 'Reasoning Ability',
        questionType: 'single_mcq',
        prompt:
          'In a certain code language, VAULT is written as WBVUM. How is SCORE written in the same code?',
        options: ['TDPSF', 'TDPSE', 'TDQSF', 'SCPSF'],
        correctIndex: 'A',
        explanation:
          'Each letter is shifted forward by +1 position in the alphabet: S->T, C->D, O->P, R->S, E->F gives TDPSF.',
        shortcutTip: 'Check first and last letters first (+1 shift) to eliminate quickly.',
        pyqTag: 'SSC CGL 2024',
        difficulty: 'easy',
        conceptTitle: 'Letter Shifting Cipher',
        sourceReference: 'Logical Reasoning Practice',
      },
    ],
  },
  null,
  2
);

export const SAMPLE_ACTIVE_RECALL_CSV = [
  'topic,front,back,hint,tags',
  '"RBI Policy Tools","What is the Repo Rate?","The interest rate at which RBI lends short-term funds to commercial banks against government securities.","Think: Repurchase Agreement for bank liquidity","RBI,Monetary Policy,Banking"',
  '"Banking Committees","Which committee recommended Regional Rural Banks (RRBs)?","Narasimham Working Group (1975); first RRB Prathama Bank set up in Oct 1975.","1975 Narasimham = RRBs","Committees,RRB,Static GK"',
  '"Constitutional Articles","What is Article 280 of the Indian Constitution?","Establishes the Finance Commission every 5 years to recommend Centre-State tax sharing.","280 = Money split between Centre & States","Polity,Finance Commission"',
].join('\n');

export const SAMPLE_ACTIVE_RECALL_JSON = JSON.stringify(
  [
    {
      topic: 'RBI Policy Tools',
      front: 'What is the Cash Reserve Ratio (CRR)?',
      back: 'The minimum percentage of Net Demand and Time Liabilities (NDTL) that scheduled banks must keep as cash with the RBI.',
      hint: 'Cash parked with RBI earns 0% interest.',
      tags: 'RBI,CRR,Monetary Policy',
    },
    {
      topic: 'Payment Systems',
      front: 'Who operates UPI and IMPS in India?',
      back: 'National Payments Corporation of India (NPCI), established in 2008 as an umbrella retail payment body.',
      hint: 'NPCI = Retail payments umbrella under RBI & IBA.',
      tags: 'NPCI,UPI,Digital Banking',
    },
    {
      topic: 'Quantitative Shortcuts',
      front: 'What is the Compound Interest effective rate for 2 years at R% p.a.?',
      back: 'Effective Rate = R + R + (R^2 / 100)%',
      hint: 'At 10% for 2 years: 10 + 10 + 1 = 21%.',
      tags: 'Quant,CI,Formula',
    },
  ],
  null,
  2
);

export const SAMPLE_SMART_TEXT = `Q1. Which institution publishes the Financial Stability Report (FSR) twice a year in India?
A) SEBI
B) NITI Aayog
C) Reserve Bank of India
D) Ministry of Finance
Answer: C
Explanation: The Reserve Bank of India (RBI) releases the biannual Financial Stability Report reflecting the collective assessment of the Financial Stability and Development Council (FSDC).

Q2. If 15 workers can complete a task in 12 days, how many days will 20 workers take to complete the same task working at the same rate?
A) 8 days
B) 9 days
C) 10 days
D) 11 days
Answer: B
Explanation: Total work = 15 × 12 = 180 worker-days. For 20 workers, days needed = 180 / 20 = 9 days.`;

export const SAMPLE_SPREADSHEET_TSV = [
  'topic\tprompt\toptionA\toptionB\toptionC\toptionD\tcorrectIndex\texplanation',
  'English Language\tChoose the synonym closest in meaning to "PRAGMATIC".\tIdealistic\tPractical\tReckless\tAmbiguous\tB\tPragmatic means dealing with things sensibly and realistically in a practical manner.',
  'Current Affairs\tWhich Indian city hosts the headquarters of the Reserve Bank of India?\tNew Delhi\tMumbai\tKolkata\tBengaluru\tB\tThe central office of the RBI was permanently moved from Kolkata to Mumbai in 1937.',
].join('\n');

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 45));

export function parseCorrectOptionIndex(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.floor(raw);
    if (n >= 0 && n <= 3) return n;
    if (n >= 1 && n <= 4) return n - 1;
    return 0;
  }
  const v = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/^[(\s]+|[)\s.]+$/g, '');
  if (v === 'A' || v === '0' || v === 'OPTION A') return 0;
  if (v === 'B' || v === '1' || v === 'OPTION B') return 1;
  if (v === 'C' || v === '2' || v === 'OPTION C') return 2;
  if (v === 'D' || v === '3' || v === 'OPTION D' || v === '4') return 3;
  return 0;
}

function parseAnswerStrictly(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.floor(raw);
    if (n >= 0 && n <= 3) return n;
    if (n === 4) return 3;
    return 0;
  }
  const v = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/^[(\s]+|[)\s.]+$/g, '');
  if (v === '0' || v === 'A' || v === 'OPTION A') return 0;
  if (v === '1' || v === 'B' || v === 'OPTION B') return 1;
  if (v === '2' || v === 'C' || v === 'OPTION C') return 2;
  if (v === '3' || v === 'D' || v === 'OPTION D') return 3;
  if (v === '4') return 3;
  return 0;
}

function normalizeDifficulty(raw: unknown): 'easy' | 'moderate' | 'hard' {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s === 'easy' || s === 'foundation') return 'easy';
  if (s === 'hard' || s === 'mains' || s === 'po') return 'hard';
  return 'moderate';
}

function normalizeQuestionType(raw: unknown): QuestionType {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (
    s === 'multi_statement' ||
    s === 'pair_matching' ||
    s === 'assertion_reason' ||
    s === 'passage_set'
  ) {
    return s;
  }
  return 'single_mcq';
}

export function parseDelimitedGrid(rawText: string, delimiter: ',' | '\t' | ';'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const text = rawText.replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        const next = text[i + 1];
        if (next === '"') {
          cell += '"';
          i++;
        } else if (
          next === undefined ||
          next === delimiter ||
          next === '\r' ||
          next === '\n'
        ) {
          inQuotes = false;
        } else {
          // Check if only horizontal whitespace separates this closing quote from delimiter/EOL
          let j = i + 1;
          while (j < text.length && (text[j] === ' ' || text[j] === '\t') && text[j] !== delimiter) {
            j++;
          }
          const afterSpace = text[j];
          if (
            afterSpace === undefined ||
            afterSpace === delimiter ||
            afterSpace === '\r' ||
            afterSpace === '\n'
          ) {
            inQuotes = false;
            i = j - 1;
          } else {
            // Unescaped interior quote (e.g. "Consider "Money Bill" under Art. 110"): keep as literal quote
            cell += '"';
          }
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.trim().length === 0) {
      inQuotes = true;
      cell = '';
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim().length > 0));
}

export async function parseDelimitedQuestionsAsync(
  rawText: string,
  options: {
    defaultTopic?: string;
    sourceLabel?: string;
    forceDelimiter?: ',' | '\t' | ';';
    onProgress?: ProgressCallback;
  } = {}
): Promise<QuestionParseResult> {
  const { defaultTopic = 'General Studies', sourceLabel = 'CSV', onProgress } = options;
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(`No ${sourceLabel} content provided.`);
  }

  onProgress?.(12, `Reading ${sourceLabel} content`, `${trimmed.length.toLocaleString()} characters loaded`);
  await yieldFrame();

  const firstLine = trimmed.split(/\r?\n/)[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter: ',' | '\t' | ';' =
    options.forceDelimiter ??
    (tabCount >= 4 && tabCount >= commaCount && tabCount >= semiCount
      ? '\t'
      : semiCount >= 4 && semiCount > commaCount
      ? ';'
      : ',');

  onProgress?.(
    28,
    `Detecting ${delimiter === '\t' ? 'Tab (TSV / Excel)' : delimiter === ';' ? 'Semicolon CSV' : 'Comma (CSV)'} structure`,
    `Scanning rows and mapping columns`
  );
  await yieldFrame();

  const rows = parseDelimitedGrid(trimmed, delimiter);
  if (rows.length < 2) {
    throw new Error(`${sourceLabel} needs a header row and at least 1 question row.`);
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''));
  const col = (names: string[], fallbackIdx: number): number => {
    const found = headers.findIndex((h) => names.includes(h));
    if (found >= 0) return found;
    // Also match normalized headers without underscores
    const flatNames = names.map((n) => n.replace(/_/g, ''));
    const flatFound = headers.findIndex((h) => flatNames.includes(h.replace(/_/g, '')));
    return flatFound >= 0 ? flatFound : fallbackIdx;
  };

  // Detect leading ID/serial columns (e.g. testId, id, qno, q_no, sno, sl_no, number)
  const leadingMetaCols = new Set([
    'testid', 'test_id', 'id', 'qid', 'q_id', 'qno', 'q_no', 'sno', 's_no', 'slno', 'sl_no', 'no', 'number', 'srno', 'sr_no',
  ]);
  let offset = 0;
  while (offset < headers.length && leadingMetaCols.has(headers[offset])) {
    offset += 1;
  }

  const idxTopic = col(['topic', 'subject', 'section', 'tag', 'category', 'paper', 'unit', 'chapter'], 0 + offset);
  const idxPrompt = col(
    ['prompt', 'question', 'questiontext', 'question_text', 'questionstem', 'question_stem', 'stem', 'qtext', 'q_text', 'ques'],
    1 + offset
  );
  const idxStatements = col(['statements', 'statement', 'numbered_statements'], -1);
  const idxA = col(['optiona', 'option_a', 'a', 'opta', 'opt_a', 'option1', 'option_1', 'choicea', 'choice_a', 'choice1', 'choice_1', 'ansa', 'ans_a'], 2 + offset);
  const idxB = col(['optionb', 'option_b', 'b', 'optb', 'opt_b', 'option2', 'option_2', 'choiceb', 'choice_b', 'choice2', 'choice_2', 'ansb', 'ans_b'], 3 + offset);
  const idxC = col(['optionc', 'option_c', 'c', 'optc', 'opt_c', 'option3', 'option_3', 'choicec', 'choice_c', 'choice3', 'choice_3', 'ansc', 'ans_c'], 4 + offset);
  const idxD = col(['optiond', 'option_d', 'd', 'optd', 'opt_d', 'option4', 'option_4', 'choiced', 'choice_d', 'choice4', 'choice_4', 'ansd', 'ans_d'], 5 + offset);
  const idxCorrect = col(
    ['correctindex', 'correct_index', 'correctoption', 'correct_option', 'correctanswer', 'correct_answer', 'answer', 'correct', 'ans', 'key', 'answerkey', 'answer_key', 'rightanswer', 'right_answer'],
    6 + offset
  );
  const idxExpl = col(['explanation', 'detailedexplanation', 'detailed_explanation', 'solution', 'rationale', 'sol', 'notes'], 7 + offset);
  const idxTip = col(['shortcuttip', 'shortcut_tip', 'tip', 'shortcut', 'hint', 'trick'], 8 + offset);
  const idxDiff = col(['difficulty', 'level', 'hardness'], 9 + offset);
  const idxPyq = col(['pyqtag', 'pyq_tag', 'pyq', 'year', 'examyear', 'exam_year'], -1);
  const idxType = col(['questiontype', 'question_type', 'type', 'qtype'], -1);
  const idxConcept = col(['concepttitle', 'concept_title', 'concept'], -1);
  const idxSource = col(['sourcereference', 'source_reference', 'source', 'reference'], -1);

  const detectedColumns = rows[0].map((h) => h.trim()).filter(Boolean);
  onProgress?.(
    45,
    `Mapped ${detectedColumns.length} columns`,
    `Validating ${rows.length - 1} data row${rows.length - 1 === 1 ? '' : 's'}`
  );
  await yieldFrame();

  const questions: UpscTreeQuestion[] = [];
  const diagnostics: ParseDiagnosticsRow[] = [];
  let skippedCount = 0;
  const totalDataRows = rows.length - 1;
  const stamp = Date.now().toString(36);
  const chunkEvery = Math.max(5, Math.ceil(totalDataRows / 6));

  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const prompt = (cells[idxPrompt] || '').trim();
    const optA = (cells[idxA] || '').trim();
    const optB = (cells[idxB] || '').trim();
    const optC = (cells[idxC] || '').trim();
    const optD = (cells[idxD] || '').trim();

    if (!prompt || prompt.length < 4) {
      skippedCount += 1;
      diagnostics.push({
        rowNumber: r + 1,
        status: 'skipped',
        reason: 'Missing or too-short question text',
        preview: prompt || '(empty row)',
      });
    } else if (!optA || !optB || !optC || !optD) {
      skippedCount += 1;
      diagnostics.push({
        rowNumber: r + 1,
        status: 'skipped',
        reason: 'Requires all 4 options (A–D)',
        preview: prompt.slice(0, 70),
      });
    } else {
      // Match text-based answer values against the 4 options if answer column holds the option text itself
      const rawAnswer = (cells[idxCorrect] ?? 'A').trim();
      let correctIndex = parseAnswerStrictly(rawAnswer);
      if (rawAnswer.length > 2 && !/^(OPTION\s*[A-D]|[0-4]|[A-D])$/i.test(rawAnswer)) {
        const lowerAns = rawAnswer.toLowerCase();
        const optsLower = [optA, optB, optC, optD].map((o) => o.toLowerCase());
        const exactMatch = optsLower.findIndex((o) => o === lowerAns);
        if (exactMatch >= 0) correctIndex = exactMatch;
      }

      const rawStatements = idxStatements >= 0 ? (cells[idxStatements] || '').trim() : '';
      const statements = rawStatements
        ? rawStatements
            .split(/\r?\n|\s*\|\|\s*|\s*\|\s*/)
            .map((s) => s.trim().slice(0, 420))
            .filter(Boolean)
            .slice(0, 8)
        : [];

      const resolvedType =
        idxType >= 0 && cells[idxType]?.trim()
          ? normalizeQuestionType(cells[idxType])
          : statements.length > 0
          ? 'multi_statement'
          : 'single_mcq';

      const q: UpscTreeQuestion = {
        id: `${sourceLabel.toLowerCase().replace(/[^a-z]/g, '')}_${stamp}_${r}`,
        questionType: resolvedType,
        ...(statements.length > 0 ? { statements } : {}),
        topic: (cells[idxTopic] || defaultTopic).trim().slice(0, 80) || defaultTopic,
        prompt: prompt.slice(0, 1950),
        options: [
          optA.slice(0, 480),
          optB.slice(0, 480),
          optC.slice(0, 480),
          optD.slice(0, 480),
        ],
        correctIndex,
        explanation:
          (cells[idxExpl] || 'Verified answer explanation.').trim().slice(0, 1950) ||
          'Verified answer explanation.',
        ...(cells[idxTip]?.trim() ? { shortcutTip: cells[idxTip].trim().slice(0, 500) } : {}),
        ...(idxPyq >= 0 && cells[idxPyq]?.trim()
          ? { pyqTag: cells[idxPyq].trim().slice(0, 60) }
          : {}),
        ...(idxConcept >= 0 && cells[idxConcept]?.trim()
          ? { conceptTitle: cells[idxConcept].trim().slice(0, 120) }
          : {}),
        ...(idxSource >= 0 && cells[idxSource]?.trim()
          ? { sourceReference: cells[idxSource].trim().slice(0, 180) }
          : {}),
        difficulty: normalizeDifficulty(cells[idxDiff]),
      };
      questions.push(q);
      diagnostics.push({
        rowNumber: r + 1,
        status: 'valid',
        preview: prompt.slice(0, 75),
      });
    }

    if (r % chunkEvery === 0 || r === rows.length - 1) {
      const pct = Math.min(92, 48 + Math.round((r / totalDataRows) * 44));
      onProgress?.(
        pct,
        `Processed ${r} of ${totalDataRows} rows`,
        `${questions.length} valid · ${skippedCount} skipped`
      );
      await yieldFrame();
    }
  }

  if (questions.length === 0) {
    throw new Error(
      `No valid questions found in ${sourceLabel}. Download the sample template to check column headers.`
    );
  }

  onProgress?.(
    100,
    `${sourceLabel} ready (${questions.length} question${questions.length === 1 ? '' : 's'})`,
    skippedCount > 0
      ? `${questions.length} valid staged · ${skippedCount} incomplete row(s) skipped`
      : `All ${questions.length} rows passed validation`
  );

  return { questions, skippedCount, diagnostics, detectedColumns };
}

export async function parseJsonQuestionsAsync(
  rawText: string,
  options: {
    defaultTopic?: string;
    onProgress?: ProgressCallback;
  } = {}
): Promise<QuestionParseResult> {
  const { defaultTopic = 'General Studies', onProgress } = options;
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Paste JSON content or upload a .json file first.');
  }

  onProgress?.(18, 'Reading JSON payload', `${trimmed.length.toLocaleString()} characters`);
  await yieldFrame();

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    throw new Error(
      `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Check quotes and commas.'}`
    );
  }

  onProgress?.(42, 'Locating questions array', 'Inspecting JSON structure');
  await yieldFrame();

  let rawList: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.questions)) rawList = obj.questions;
    else if (Array.isArray(obj.items)) rawList = obj.items;
    else if (Array.isArray(obj.data)) rawList = obj.data;
  }

  if (rawList.length === 0) {
    throw new Error('JSON must be an array of questions or an object containing a "questions" array.');
  }

  onProgress?.(60, `Normalizing ${rawList.length} JSON items`, 'Checking options, keys & solutions');
  await yieldFrame();

  const questions: UpscTreeQuestion[] = [];
  const diagnostics: ParseDiagnosticsRow[] = [];
  let skippedCount = 0;
  const stamp = Date.now().toString(36);

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') {
      skippedCount += 1;
      diagnostics.push({
        rowNumber: i + 1,
        status: 'skipped',
        reason: 'Item is not a JSON object',
        preview: String(item),
      });
      continue;
    }

    const prompt = String(item.prompt ?? item.question ?? item.stem ?? '').trim();
    let opts: string[] = [];
    if (Array.isArray(item.options)) {
      opts = item.options.map((o) => String(o ?? '').trim()).filter(Boolean);
    } else {
      opts = [
        String(item.optionA ?? item.option_a ?? item.a ?? '').trim(),
        String(item.optionB ?? item.option_b ?? item.b ?? '').trim(),
        String(item.optionC ?? item.option_c ?? item.c ?? '').trim(),
        String(item.optionD ?? item.option_d ?? item.d ?? '').trim(),
      ].filter(Boolean);
    }

    if (prompt.length < 4) {
      skippedCount += 1;
      diagnostics.push({
        rowNumber: i + 1,
        status: 'skipped',
        reason: 'Missing prompt / question field',
        preview: prompt || '(empty)',
      });
      continue;
    }

    if (opts.length < 4) {
      skippedCount += 1;
      diagnostics.push({
        rowNumber: i + 1,
        status: 'skipped',
        reason: `Expected 4 options, found ${opts.length}`,
        preview: prompt.slice(0, 70),
      });
      continue;
    }

    const statements = Array.isArray(item.statements)
      ? item.statements.map((s) => String(s ?? '').trim()).filter(Boolean)
      : undefined;

    questions.push({
      id: `json_${stamp}_${i + 1}`,
      questionType: normalizeQuestionType(item.questionType ?? item.type),
      topic: String(item.topic ?? item.subject ?? item.section ?? defaultTopic)
        .trim()
        .slice(0, 80) || defaultTopic,
      ...(statements && statements.length > 0 ? { statements } : {}),
      prompt: prompt.slice(0, 1950),
      options: [
        opts[0].slice(0, 480),
        opts[1].slice(0, 480),
        opts[2].slice(0, 480),
        opts[3].slice(0, 480),
      ],
      correctIndex: parseAnswerStrictly(item.correctIndex ?? item.answer ?? item.correct ?? 0),
      explanation:
        String(item.explanation ?? item.solution ?? 'Verified solution.')
          .trim()
          .slice(0, 1950) || 'Verified solution.',
      ...(item.shortcutTip ? { shortcutTip: String(item.shortcutTip).trim().slice(0, 500) } : {}),
      ...(item.pyqTag ? { pyqTag: String(item.pyqTag).trim().slice(0, 60) } : {}),
      ...(item.conceptTitle ? { conceptTitle: String(item.conceptTitle).trim().slice(0, 120) } : {}),
      ...(item.sourceReference ? { sourceReference: String(item.sourceReference).trim().slice(0, 180) } : {}),
      difficulty: normalizeDifficulty(item.difficulty),
    });

    diagnostics.push({
      rowNumber: i + 1,
      status: 'valid',
      preview: prompt.slice(0, 75),
    });

    if (i > 0 && i % 100 === 0) {
      const pct = Math.min(86, 60 + Math.round((i / rawList.length) * 26));
      onProgress?.(pct, `Validated ${i} of ${rawList.length} items`, `${questions.length} valid · ${skippedCount} skipped`);
      await yieldFrame();
    }
  }

  onProgress?.(
    88,
    `Validated ${questions.length} of ${rawList.length} items`,
    `${skippedCount} skipped`
  );
  await yieldFrame();

  if (questions.length === 0) {
    throw new Error('No valid questions found in JSON. Ensure each object has prompt and 4 options.');
  }

  onProgress?.(
    100,
    `JSON ready (${questions.length} question${questions.length === 1 ? '' : 's'})`,
    skippedCount > 0 ? `${skippedCount} item(s) skipped due to missing fields` : 'All JSON entries verified'
  );

  return { questions, skippedCount, diagnostics };
}

export async function parseSmartTextQuestionsAsync(
  rawText: string,
  options: {
    defaultTopic?: string;
    onProgress?: ProgressCallback;
  } = {}
): Promise<QuestionParseResult> {
  const { defaultTopic = 'General Studies', onProgress } = options;
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) {
    throw new Error('Paste exam text or upload a .txt / .md file first.');
  }

  const lines = cleaned.split('\n');
  onProgress?.(
    16,
    'Scanning pasted text',
    `${lines.length} lines · ${cleaned.length.toLocaleString()} characters`
  );
  await yieldFrame();

  // Split into question blocks using Q1., Q.1, Question 1:, or numbered lines like "1. "
  const blocks: string[] = [];
  let current: string[] = [];
  const startPattern = /^\s*(?:Q(?:uestion)?\s*\.?\s*\d+\s*[.):-]|\d+\s*[.):]\s+\S)/i;

  for (const line of lines) {
    if (startPattern.test(line) && current.some((l) => l.trim().length > 0)) {
      blocks.push(current.join('\n').trim());
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.some((l) => l.trim().length > 0)) {
    blocks.push(current.join('\n').trim());
  }

  onProgress?.(
    44,
    `Detected ${blocks.length} question block${blocks.length === 1 ? '' : 's'}`,
    'Extracting stems, options (A–D), answer keys & explanations'
  );
  await yieldFrame();

  const questions: UpscTreeQuestion[] = [];
  const diagnostics: ParseDiagnosticsRow[] = [];
  let skippedCount = 0;
  const stamp = Date.now().toString(36);

  const optionRegex = /^\s*\(?([A-Da-d])\)?[.):\-]\s*(.+)$/;
  const ansRegex = /^\s*(?:Ans(?:wer)?|Correct(?:\s*Answer|\s*Option)?|Key)\s*[:\-–]\s*\(?([A-Da-d0-4])\)?/i;
  const expRegex = /^\s*(?:Exp(?:lanation)?|Sol(?:ution)?|Note|Rationale)\s*[:\-–]\s*(.*)$/i;
  const topicRegex = /^\s*(?:Topic|Subject|Section)\s*[:\-–]\s*(.+)$/i;

  for (let b = 0; b < blocks.length; b++) {
    const blockLines = blocks[b].split('\n').map((l) => l.trim()).filter(Boolean);
    const promptLines: string[] = [];
    const optMap: Record<string, string> = {};
    let answerRaw = 'A';
    const explanationLines: string[] = [];
    let topicFound = defaultTopic;
    let mode: 'prompt' | 'options' | 'explanation' = 'prompt';
    let lastOptKey: string | null = null;

    for (const rawLine of blockLines) {
      const tMatch = rawLine.match(topicRegex);
      if (tMatch && mode === 'prompt') {
        topicFound = tMatch[1].trim().slice(0, 80);
        continue;
      }

      const aMatch = rawLine.match(ansRegex);
      if (aMatch) {
        answerRaw = aMatch[1];
        mode = 'explanation';
        lastOptKey = null;
        continue;
      }

      const eMatch = rawLine.match(expRegex);
      if (eMatch) {
        mode = 'explanation';
        lastOptKey = null;
        if (eMatch[1].trim()) explanationLines.push(eMatch[1].trim());
        continue;
      }

      const oMatch = rawLine.match(optionRegex);
      if (oMatch) {
        const key = oMatch[1].toUpperCase();
        optMap[key] = oMatch[2].trim();
        mode = 'options';
        lastOptKey = key;
        continue;
      }

      if (mode === 'prompt') {
        promptLines.push(
          promptLines.length === 0
            ? rawLine.replace(/^\s*(?:Q(?:uestion)?\s*\.?\s*\d+\s*[.):-]|\d+\s*[.):])\s*/i, '')
            : rawLine
        );
      } else if (mode === 'options' && lastOptKey) {
        optMap[lastOptKey] = `${optMap[lastOptKey]} ${rawLine}`.trim();
      } else {
        explanationLines.push(rawLine);
      }
    }

    const prompt = promptLines.join('\n').trim();
    const opts = [optMap.A || '', optMap.B || '', optMap.C || '', optMap.D || ''];

    if (prompt.length < 4 || opts.some((o) => !o)) {
      skippedCount += 1;
      diagnostics.push({
        rowNumber: b + 1,
        status: 'skipped',
        reason:
          prompt.length < 4
            ? 'Could not detect question stem'
            : 'Missing one or more options labeled A) B) C) D)',
        preview: (prompt || blockLines[0] || '').slice(0, 70),
      });
    } else {
      questions.push({
        id: `txt_${stamp}_${b + 1}`,
        questionType: 'single_mcq',
        topic: topicFound || defaultTopic,
        prompt: prompt.slice(0, 1950),
        options: [
          opts[0].slice(0, 480),
          opts[1].slice(0, 480),
          opts[2].slice(0, 480),
          opts[3].slice(0, 480),
        ],
        correctIndex: parseAnswerStrictly(answerRaw),
        explanation:
          (explanationLines.join(' ').trim() || 'Verified answer explanation.').slice(0, 1950),
        difficulty: 'moderate',
      });
      diagnostics.push({
        rowNumber: b + 1,
        status: 'valid',
        preview: prompt.slice(0, 75),
      });
    }

    if (b === blocks.length - 1 || (b + 1) % Math.max(2, Math.ceil(blocks.length / 4)) === 0) {
      const pct = Math.min(92, 48 + Math.round(((b + 1) / blocks.length) * 44));
      onProgress?.(
        pct,
        `Extracted ${b + 1} of ${blocks.length} blocks`,
        `${questions.length} complete MCQs · ${skippedCount} skipped`
      );
      await yieldFrame();
    }
  }

  if (questions.length === 0) {
    throw new Error(
      'Could not extract any complete MCQs. Format each item with Q1., options A) B) C) D), and Answer: B.'
    );
  }

  onProgress?.(
    100,
    `Extracted ${questions.length} MCQ${questions.length === 1 ? '' : 's'} from text`,
    skippedCount > 0 ? `${skippedCount} block(s) skipped — check formatting` : 'All question blocks parsed cleanly'
  );

  return { questions, skippedCount, diagnostics };
}

export function deduplicateUpscQuestions(
  incoming: UpscTreeQuestion[],
  existing: UpscTreeQuestion[] = []
): { unique: UpscTreeQuestion[]; duplicateCount: number } {
  const seen = new Set<string>();
  const keyOf = (prompt: string) =>
    prompt.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);

  for (const q of existing) {
    const k = keyOf(q.prompt || '');
    if (k) seen.add(k);
  }

  const unique: UpscTreeQuestion[] = [];
  let duplicateCount = 0;

  for (const q of incoming) {
    const k = keyOf(q.prompt || '');
    if (!k || seen.has(k)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(k);
    unique.push(q);
  }

  return { unique, duplicateCount };
}

function parseStrictCorrectIndex(raw: unknown): 0 | 1 | 2 | 3 | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const n = Math.floor(raw);
    if (n >= 0 && n <= 3) return n as 0 | 1 | 2 | 3;
    return null;
  }
  const s = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^[(\s]+|[)\s.]+$/g, '');
  if (!s) return null;
  if (s === 'A' || s === '0' || s === 'OPTION A') return 0;
  if (s === 'B' || s === '1' || s === 'OPTION B') return 1;
  if (s === 'C' || s === '2' || s === 'OPTION C') return 2;
  if (s === 'D' || s === '3' || s === 'OPTION D') return 3;
  return null;
}

const INDEX_LETTERS: ['A', 'B', 'C', 'D'] = ['A', 'B', 'C', 'D'];

export async function parseTestImportFileAsync(
  rawText: string,
  format: 'csv' | 'json',
  defaultTopic = 'General'
): Promise<TestImportResult> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(`Uploaded ${format.toUpperCase()} file is empty.`);
  }
  await yieldFrame();

  const questions: UpscTreeQuestion[] = [];
  const previewRows: TestImportPreviewRow[] = [];
  const diagnostics: ParseDiagnosticsRow[] = [];
  let skippedCount = 0;
  const stamp = Date.now().toString(36);

  if (format === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(
        `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Check commas and quotes.'}`
      );
    }

    let rawList: unknown[] = [];
    if (Array.isArray(parsed)) rawList = parsed;
    else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.questions)) rawList = obj.questions;
      else if (Array.isArray(obj.items)) rawList = obj.items;
      else if (Array.isArray(obj.data)) rawList = obj.data;
    }

    if (rawList.length === 0) {
      throw new Error('JSON must be an array of question objects or have a "questions" array.');
    }

    rawList.forEach((rawItem, idx) => {
      const rowNumber = idx + 1;
      if (!rawItem || typeof rawItem !== 'object') {
        skippedCount += 1;
        diagnostics.push({
          rowNumber,
          status: 'skipped',
          reason: 'Entry is not a JSON object',
          preview: String(rawItem),
        });
        return;
      }
      const item = rawItem as Record<string, unknown>;
      const topic = String(item.topic ?? item.subject ?? defaultTopic).trim().slice(0, 80) || defaultTopic;
      const prompt = String(item.prompt ?? item.question ?? '').trim();
      const opts = Array.isArray(item.options)
        ? item.options.map((o) => String(o ?? '').trim())
        : [
            String(item.optionA ?? item.option_a ?? '').trim(),
            String(item.optionB ?? item.option_b ?? '').trim(),
            String(item.optionC ?? item.option_c ?? '').trim(),
            String(item.optionD ?? item.option_d ?? '').trim(),
          ];
      const [optA = '', optB = '', optC = '', optD = ''] = opts;
      const parsedIdx = parseStrictCorrectIndex(
        item.correctIndex ?? item.correctOption ?? item.answer
      );
      const explanation = String(item.explanation ?? item.solution ?? '').trim();
      const shortcutTip = String(item.shortcutTip ?? item.shortcut_tip ?? item.tip ?? '').trim();

      if (!prompt) {
        skippedCount += 1;
        diagnostics.push({ rowNumber, status: 'skipped', reason: 'Missing prompt', preview: '(empty)' });
        return;
      }
      if (!optA || !optB || !optC || !optD) {
        skippedCount += 1;
        diagnostics.push({
          rowNumber,
          status: 'skipped',
          reason: 'Missing one or more options (optionA..optionD)',
          preview: prompt.slice(0, 70),
        });
        return;
      }
      if (parsedIdx === null) {
        skippedCount += 1;
        diagnostics.push({
          rowNumber,
          status: 'skipped',
          reason: 'correctIndex must be A/B/C/D or 0–3',
          preview: prompt.slice(0, 70),
        });
        return;
      }

      questions.push({
        id: `imp_${stamp}_${rowNumber}`,
        questionType: normalizeQuestionType(item.questionType),
        topic,
        prompt: prompt.slice(0, 1950),
        options: [optA.slice(0, 480), optB.slice(0, 480), optC.slice(0, 480), optD.slice(0, 480)],
        correctIndex: parsedIdx,
        explanation: (explanation || 'Verified answer explanation.').slice(0, 1950),
        ...(shortcutTip ? { shortcutTip: shortcutTip.slice(0, 500) } : {}),
      });
      previewRows.push({
        rowNumber,
        topic,
        prompt,
        optionA: optA,
        optionB: optB,
        optionC: optC,
        optionD: optD,
        correctIndex: parsedIdx,
        correctLetter: INDEX_LETTERS[parsedIdx],
        explanation: explanation || '—',
        shortcutTip: shortcutTip || '—',
      });
      diagnostics.push({ rowNumber, status: 'valid', preview: prompt.slice(0, 75) });
    });
  } else {
    const firstLine = trimmed.split(/\r?\n/)[0] || '';
    const tabCount = (firstLine.match(/\t/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const commaCount = (firstLine.match(/,/g) || []).length;
    const delimiter: ',' | '\t' | ';' =
      tabCount >= 4 && tabCount >= commaCount
        ? '\t'
        : semiCount >= 4 && semiCount > commaCount
          ? ';'
          : ',';

    const rows = parseDelimitedGrid(trimmed, delimiter);
    if (rows.length < 2) {
      throw new Error('CSV needs a header row and at least 1 question row.');
    }
    const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''));
    const findCol = (names: string[], fallback: number): number => {
      const idx = headers.findIndex((h) => names.includes(h));
      if (idx >= 0) return idx;
      const flat = names.map((n) => n.replace(/_/g, ''));
      const fIdx = headers.findIndex((h) => flat.includes(h.replace(/_/g, '')));
      return fIdx >= 0 ? fIdx : fallback;
    };

    const idxTopic = findCol(['topic', 'subject', 'section'], 0);
    const idxPrompt = findCol(['prompt', 'question', 'questiontext', 'question_text'], 1);
    const idxA = findCol(['optiona', 'option_a', 'opta', 'opt_a', 'a'], 2);
    const idxB = findCol(['optionb', 'option_b', 'optb', 'opt_b', 'b'], 3);
    const idxC = findCol(['optionc', 'option_c', 'optc', 'opt_c', 'c'], 4);
    const idxD = findCol(['optiond', 'option_d', 'optd', 'opt_d', 'd'], 5);
    const idxCorrect = findCol(['correctindex', 'correct_index', 'correctoption', 'answer'], 6);
    const idxExpl = findCol(['explanation', 'solution', 'rationale'], 7);
    const idxTip = findCol(['shortcuttip', 'shortcut_tip', 'tip', 'shortcut'], 8);

    for (let r = 1; r < rows.length; r += 1) {
      const cells = rows[r];
      const rowNumber = r + 1;
      const topic = (cells[idxTopic] || defaultTopic).trim().slice(0, 80) || defaultTopic;
      const prompt = (cells[idxPrompt] || '').trim();
      const optA = (cells[idxA] || '').trim();
      const optB = (cells[idxB] || '').trim();
      const optC = (cells[idxC] || '').trim();
      const optD = (cells[idxD] || '').trim();
      const parsedIdx = parseStrictCorrectIndex(cells[idxCorrect]);
      const explanation = (cells[idxExpl] || '').trim();
      const shortcutTip = (cells[idxTip] || '').trim();

      if (!prompt) {
        skippedCount += 1;
        diagnostics.push({ rowNumber, status: 'skipped', reason: 'Missing prompt', preview: '(empty)' });
        continue;
      }
      if (!optA || !optB || !optC || !optD) {
        skippedCount += 1;
        diagnostics.push({
          rowNumber,
          status: 'skipped',
          reason: 'All 4 options (optionA–optionD) are required',
          preview: prompt.slice(0, 70),
        });
        continue;
      }
      if (parsedIdx === null) {
        skippedCount += 1;
        diagnostics.push({
          rowNumber,
          status: 'skipped',
          reason: 'correctIndex must be A, B, C, or D (or 0–3)',
          preview: prompt.slice(0, 70),
        });
        continue;
      }

      questions.push({
        id: `imp_${stamp}_${rowNumber}`,
        questionType: 'single_mcq',
        topic,
        prompt: prompt.slice(0, 1950),
        options: [optA.slice(0, 480), optB.slice(0, 480), optC.slice(0, 480), optD.slice(0, 480)],
        correctIndex: parsedIdx,
        explanation: (explanation || 'Verified answer explanation.').slice(0, 1950),
        ...(shortcutTip ? { shortcutTip: shortcutTip.slice(0, 500) } : {}),
      });
      previewRows.push({
        rowNumber,
        topic,
        prompt,
        optionA: optA,
        optionB: optB,
        optionC: optC,
        optionD: optD,
        correctIndex: parsedIdx,
        correctLetter: INDEX_LETTERS[parsedIdx],
        explanation: explanation || '—',
        shortcutTip: shortcutTip || '—',
      });
      diagnostics.push({ rowNumber, status: 'valid', preview: prompt.slice(0, 75) });
    }
  }

  return {
    questions,
    validCount: questions.length,
    skippedCount,
    previewRows,
    diagnostics,
  };
}

export async function parseActiveRecallSheetFileAsync(
  rawText: string,
  format: 'csv' | 'json',
  defaultTopic = 'General'
): Promise<ActiveRecallSheetImportResult> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(`Uploaded ${format.toUpperCase()} file is empty.`);
  }
  await yieldFrame();

  const cards: FlashcardItem[] = [];
  const previewRows: ActiveRecallSheetPreviewRow[] = [];
  const diagnostics: ParseDiagnosticsRow[] = [];
  const topicSet = new Set<string>();
  const notesSet = new Set<string>();
  let skippedCount = 0;

  const pushCard = (
    rowNumber: number,
    rawTopic: string,
    rawFront: string,
    rawBack: string,
    rawHint: string,
    rawTags: string
  ) => {
    const front = rawFront.trim();
    const back = rawBack.trim();
    const topic = rawTopic.trim().slice(0, 80) || defaultTopic;
    const hint = rawHint.trim();
    const tags = rawTags.trim();

    if (!front || !back) {
      skippedCount += 1;
      diagnostics.push({
        rowNumber,
        status: 'skipped',
        reason: !front ? 'Missing front / prompt' : 'Missing back / answer',
        preview: (front || back || '(empty)').slice(0, 70),
      });
      return;
    }

    const firstTag = tags
      .split(/[,;|]/)
      .map((t) => t.trim())
      .filter(Boolean)[0];

    cards.push({
      id: `fc_${rowNumber}`,
      front: front.slice(0, 420),
      back: back.slice(0, 600),
      ...(hint ? { mnemonic: hint.slice(0, 300) } : {}),
      tag: (firstTag || topic).slice(0, 60),
    });

    topicSet.add(topic);
    if (notesSet.size < 8) {
      notesSet.add(`${front.slice(0, 90)} — ${back.slice(0, 120)}`);
    }

    previewRows.push({
      rowNumber,
      topic,
      front,
      back,
      hint: hint || '—',
      tags: tags || topic,
    });
    diagnostics.push({ rowNumber, status: 'valid', preview: front.slice(0, 75) });
  };

  if (format === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(
        `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Check quotes and commas.'}`
      );
    }

    let rawList: unknown[] = [];
    if (Array.isArray(parsed)) rawList = parsed;
    else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.cards)) rawList = obj.cards;
      else if (Array.isArray(obj.items)) rawList = obj.items;
      else if (Array.isArray(obj.rows)) rawList = obj.rows;
      else if (Array.isArray(obj.data)) rawList = obj.data;
    }

    if (rawList.length === 0) {
      throw new Error(
        'JSON must be an array of Active Recall cards or an object with a "cards" / "items" array.'
      );
    }

    rawList.forEach((rawItem, idx) => {
      const rowNumber = idx + 1;
      if (!rawItem || typeof rawItem !== 'object') {
        skippedCount += 1;
        diagnostics.push({
          rowNumber,
          status: 'skipped',
          reason: 'Entry is not a JSON object',
          preview: String(rawItem),
        });
        return;
      }
      const item = rawItem as Record<string, unknown>;
      const rawTags = Array.isArray(item.tags)
        ? item.tags.map((t) => String(t ?? '').trim()).filter(Boolean).join(', ')
        : String(item.tags ?? item.tag ?? item.shortcutTip ?? '');
      pushCard(
        rowNumber,
        String(item.topic ?? item.subject ?? defaultTopic),
        String(item.front ?? item.prompt ?? item.question ?? ''),
        String(item.back ?? item.answer ?? ''),
        String(item.hint ?? item.mnemonic ?? item.explanation ?? ''),
        rawTags
      );
    });
  } else {
    const firstLine = trimmed.split(/\r?\n/)[0] || '';
    const tabCount = (firstLine.match(/\t/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const commaCount = (firstLine.match(/,/g) || []).length;
    const delimiter: ',' | '\t' | ';' =
      tabCount >= 2 && tabCount >= commaCount
        ? '\t'
        : semiCount >= 2 && semiCount > commaCount
          ? ';'
          : ',';

    const rows = parseDelimitedGrid(trimmed, delimiter);
    if (rows.length < 2) {
      throw new Error('CSV needs a header row and at least 1 Active Recall row.');
    }

    const headers = rows[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9_]/g, ''));
    const findCol = (names: string[], fallback: number): number => {
      const idx = headers.findIndex((h) => names.includes(h));
      if (idx >= 0) return idx;
      const flat = names.map((n) => n.replace(/_/g, ''));
      const fIdx = headers.findIndex((h) => flat.includes(h.replace(/_/g, '')));
      return fIdx >= 0 ? fIdx : fallback;
    };

    const idxTopic = findCol(['topic', 'subject', 'section'], 0);
    const idxFront = findCol(['front', 'prompt', 'question', 'term', 'clue'], 1);
    const idxBack = findCol(['back', 'answer', 'definition', 'solution'], 2);
    const idxHint = findCol(['hint', 'mnemonic', 'explanation', 'note'], 3);
    const idxTags = findCol(['tags', 'tag', 'shortcuttip', 'shortcut_tip', 'keywords'], 4);

    for (let r = 1; r < rows.length; r += 1) {
      const cells = rows[r];
      pushCard(
        r + 1,
        cells[idxTopic] || defaultTopic,
        cells[idxFront] || '',
        cells[idxBack] || '',
        cells[idxHint] || '',
        cells[idxTags] || ''
      );
    }
  }

  return {
    payload: { kind: 'flashcards', cards },
    cards,
    notesSummary: Array.from(notesSet),
    topics: Array.from(topicSet),
    validCount: cards.length,
    skippedCount,
    previewRows,
    diagnostics,
  };
}
