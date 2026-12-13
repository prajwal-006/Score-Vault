import { SITE_LANGUAGES, type SiteLanguageOption } from './siteTranslation';
import type {
  ExamCategory,
  QuestionTranslationsMap,
  SanitizedQuestion,
} from '../types/platform';

export interface ExamLanguagePolicy {
  policyKey: string;
  examLabel: string;
  languages: SiteLanguageOption[];
  allowedCodes: string[];
  allowedNames: string[];
  requiresStateCircle: boolean;
  selectedStateCircle?: string;
  isEnglishOnlySection: boolean;
  policyLabel: string;
}

export interface ExamLanguageRegistryEntry {
  key: string;
  label: string;
  category: string;
  mode: 'english_only' | 'bilingual_en_hi' | 'state_circle_regional' | 'fixed_regional';
  allowedCodes: string[];
  englishOnlySections: string[];
  matchRegex: RegExp;
  policyNote: string;
}

// ---------------------------------------------------------------------------
// 1. Official Indian State/UT/Circle Regional Language Mapping
//    Used for State/Circle Clerical & RRB Exams (SBI Clerk, IBPS Clerk, IBPS RRB PO & Clerk)
// ---------------------------------------------------------------------------
export const STATE_CIRCLE_REGIONAL_LANGUAGES: Record<string, string[]> = {
  'Andhra Pradesh': ['en', 'hi', 'te'],
  'Arunachal Pradesh': ['en', 'hi'],
  Assam: ['en', 'hi', 'as', 'bn'],
  Bihar: ['en', 'hi'],
  Chandigarh: ['en', 'hi', 'pa'],
  Chhattisgarh: ['en', 'hi'],
  'Delhi NCR': ['en', 'hi'],
  Goa: ['en', 'hi', 'mr'],
  Gujarat: ['en', 'hi', 'gu'],
  Haryana: ['en', 'hi'],
  'Himachal Pradesh': ['en', 'hi'],
  'Jammu & Kashmir': ['en', 'hi', 'ur'],
  Jharkhand: ['en', 'hi'],
  Karnataka: ['en', 'hi', 'kn'],
  Kerala: ['en', 'hi', 'ml'],
  Ladakh: ['en', 'hi', 'ur'],
  'Madhya Pradesh': ['en', 'hi'],
  Maharashtra: ['en', 'hi', 'mr'],
  Manipur: ['en', 'hi'],
  Meghalaya: ['en', 'hi'],
  Mizoram: ['en', 'hi'],
  Nagaland: ['en', 'hi'],
  Odisha: ['en', 'hi', 'or'],
  Puducherry: ['en', 'hi', 'ta', 'te', 'ml'],
  Punjab: ['en', 'hi', 'pa'],
  Rajasthan: ['en', 'hi'],
  Sikkim: ['en', 'hi'],
  'Tamil Nadu': ['en', 'hi', 'ta'],
  Telangana: ['en', 'hi', 'te', 'ur'],
  Tripura: ['en', 'hi', 'bn'],
  'Uttar Pradesh': ['en', 'hi'],
  Uttarakhand: ['en', 'hi'],
  'West Bengal': ['en', 'hi', 'bn'],
};

export const EXAM_STATE_CIRCLE_OPTIONS: string[] = Object.keys(STATE_CIRCLE_REGIONAL_LANGUAGES);

// ---------------------------------------------------------------------------
// 2. Structured EXAM_LANGUAGE_POLICY Registry
// ---------------------------------------------------------------------------
const STANDARD_ENGLISH_SECTIONS = [
  'english language',
  'english comprehension',
  'general english',
  'compulsory english',
  'descriptive english',
  'english grammar',
  'english vocabulary',
  'reading comprehension (english)',
];

export const EXAM_LANGUAGE_POLICY: Record<string, ExamLanguageRegistryEntry> = {
  // Bilingual National Officer Banking (strictly English & Hindi; English section English-only)
  'sbi-po': {
    key: 'sbi-po',
    label: 'SBI PO',
    category: 'Banking',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bsbi[\s\-_]*po\b|\bsbi\s+probationary/i,
    policyNote: 'Official SBI PO rule: Bilingual (English & Hindi). English Language section stays in English.',
  },
  'ibps-po': {
    key: 'ibps-po',
    label: 'IBPS PO',
    category: 'Banking',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bibps[\s\-_]*po\b|\bibps\s+probationary/i,
    policyNote: 'Official IBPS PO rule: Bilingual (English & Hindi). English Language section stays in English.',
  },
  'rbi-grade-b': {
    key: 'rbi-grade-b',
    label: 'RBI Grade B',
    category: 'Banking',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\brbi[\s\-_]*grade[\s\-_]*b\b|\brbi\s+officer/i,
    policyNote: 'Official RBI Grade B rule: Bilingual (English & Hindi). English section stays in English.',
  },
  'nabard-grade-a': {
    key: 'nabard-grade-a',
    label: 'NABARD Grade A',
    category: 'Banking',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bnabard\b/i,
    policyNote: 'Official NABARD rule: Bilingual (English & Hindi).',
  },

  // State/Circle Clerical & RRB Exams (English + Hindi + State/Circle Regional Language)
  'sbi-clerk': {
    key: 'sbi-clerk',
    label: 'SBI Clerk (Junior Associate)',
    category: 'Banking',
    mode: 'state_circle_regional',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bsbi[\s\-_]*clerk\b|\bjunior[\s\-_]*associate\b/i,
    policyNote: 'Official SBI Clerk Circle rule: English, Hindi + selected Circle regional language.',
  },
  'ibps-clerk': {
    key: 'ibps-clerk',
    label: 'IBPS Clerk (CSA)',
    category: 'Banking',
    mode: 'state_circle_regional',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bibps[\s\-_]*clerk\b|\bibps[\s\-_]*csa\b/i,
    policyNote: 'Official IBPS Clerk State rule: English, Hindi + selected State regional language.',
  },
  'ibps-rrb-po': {
    key: 'ibps-rrb-po',
    label: 'IBPS RRB PO (Officer Scale-I)',
    category: 'Banking',
    mode: 'state_circle_regional',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bibps[\s\-_]*rrb[\s\-_]*po\b|\brrb[\s\-_]*po\b|\bofficer\s+scale/i,
    policyNote: 'Official IBPS RRB PO State rule: English, Hindi + selected State regional language.',
  },
  'ibps-rrb-clerk': {
    key: 'ibps-rrb-clerk',
    label: 'IBPS RRB Clerk (Office Assistant)',
    category: 'Banking',
    mode: 'state_circle_regional',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bibps[\s\-_]*rrb[\s\-_]*clerk\b|\brrb[\s\-_]*clerk\b|\boffice\s+assistant\b/i,
    policyNote: 'Official IBPS RRB Clerk State rule: English, Hindi + selected State regional language.',
  },

  // UPSC / CAPF / Defence
  'upsc-cse': {
    key: 'upsc-cse',
    label: 'UPSC CSE (IAS Prelims & Mains)',
    category: 'UPSC',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: ['compulsory english', 'english language', 'english comprehension'],
    matchRegex: /\bupsc[\s\-_]*cse\b|\bupsc\b|\bcivil\s+services\b|\bias\b|\bcsat\b/i,
    policyNote: 'Official UPSC CSE Prelims rule: Bilingual (English & Hindi).',
  },
  'capf-ac': {
    key: 'capf-ac',
    label: 'UPSC CAPF AC',
    category: 'CAPF',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bcapf\b|\bassistant\s+commandant\b/i,
    policyNote: 'Official UPSC CAPF AC rule: Bilingual (English & Hindi).',
  },
  cds: {
    key: 'cds',
    label: 'UPSC CDS / NDA',
    category: 'Defence',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bcds\b|\bnda\b/i,
    policyNote: 'Official UPSC Defence rule: Bilingual (English & Hindi). English paper stays in English.',
  },
  afcat: {
    key: 'afcat',
    label: 'AFCAT',
    category: 'Defence',
    mode: 'english_only',
    allowedCodes: ['en'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bafcat\b|\bcat\b|\bxat\b|\bclat\b|\bgate\b/i,
    policyNote: 'Official exam rule: English only.',
  },

  // SSC & Railways
  'ssc-cgl': {
    key: 'ssc-cgl',
    label: 'SSC CGL / CPO',
    category: 'SSC',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bssc[\s\-_]*cgl\b|\bssc[\s\-_]*cpo\b|\bssc[\s\-_]*je\b|\bssc[\s\-_]*steno\b/i,
    policyNote: 'Official SSC CGL / CPO rule: Bilingual (English & Hindi). English Comprehension stays in English.',
  },
  'ssc-chsl': {
    key: 'ssc-chsl',
    label: 'SSC CHSL / MTS / GD',
    category: 'SSC',
    mode: 'state_circle_regional',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bssc[\s\-_]*chsl\b|\bssc[\s\-_]*mts\b|\bssc[\s\-_]*gd\b|\bconstable\s+gd\b/i,
    policyNote: 'Official SSC CHSL/MTS/GD rule: English, Hindi + opted regional language.',
  },
  'rrb-ntpc': {
    key: 'rrb-ntpc',
    label: 'RRB NTPC / Group D / ALP',
    category: 'Railways',
    mode: 'state_circle_regional',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\brrb[\s\-_]*ntpc\b|\brrb[\s\-_]*group\b|\brrb[\s\-_]*alp\b|\brailway/i,
    policyNote: 'Official RRB Railways rule: English, Hindi + opted State regional language.',
  },

  // State PSCs
  'kpsc-kas': {
    key: 'kpsc-kas',
    label: 'KPSC KAS (Karnataka)',
    category: 'State PSC',
    mode: 'fixed_regional',
    allowedCodes: ['en', 'kn'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bkpsc\b|\bkarnataka\b|\bkea\b/i,
    policyNote: 'Official KPSC rule: English & Kannada.',
  },
  mpsc: {
    key: 'mpsc',
    label: 'MPSC (Maharashtra)',
    category: 'State PSC',
    mode: 'fixed_regional',
    allowedCodes: ['en', 'mr'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bmpsc\b|\bmaharashtra\b/i,
    policyNote: 'Official MPSC rule: English & Marathi.',
  },
  tnpsc: {
    key: 'tnpsc',
    label: 'TNPSC (Tamil Nadu)',
    category: 'State PSC',
    mode: 'fixed_regional',
    allowedCodes: ['en', 'ta'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\btnpsc\b|\btamil\s*nadu\b/i,
    policyNote: 'Official TNPSC rule: English & Tamil.',
  },
  'uppsc-bpsc': {
    key: 'uppsc-bpsc',
    label: 'UPPCS / BPSC / RAS / MPPSC',
    category: 'State PSC',
    mode: 'bilingual_en_hi',
    allowedCodes: ['en', 'hi'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\buppsc\b|\buppcs\b|\bbpsc\b|\bmppsc\b|\brpsc\b|\bras\b|\bhpsc\b|\bukpsc\b|\bjpsc\b|\bcgpsc\b/i,
    policyNote: 'Official State PSC rule: English & Hindi.',
  },
  wbcs: {
    key: 'wbcs',
    label: 'WBPSC / WBCS (West Bengal)',
    category: 'State PSC',
    mode: 'fixed_regional',
    allowedCodes: ['en', 'bn'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bwbpsc\b|\bwbcs\b|\bwest\s*bengal\b/i,
    policyNote: 'Official WBPSC rule: English & Bengali.',
  },
  gpsc: {
    key: 'gpsc',
    label: 'GPSC (Gujarat)',
    category: 'State PSC',
    mode: 'fixed_regional',
    allowedCodes: ['en', 'gu'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bgpsc\b|\bgujarat\b/i,
    policyNote: 'Official GPSC rule: English & Gujarati.',
  },
  opsc: {
    key: 'opsc',
    label: 'OPSC (Odisha)',
    category: 'State PSC',
    mode: 'fixed_regional',
    allowedCodes: ['en', 'or'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bopsc\b|\bodisha\b/i,
    policyNote: 'Official OPSC rule: English & Odia.',
  },
  appsc: {
    key: 'appsc',
    label: 'APPSC / TGPSC',
    category: 'State PSC',
    mode: 'fixed_regional',
    allowedCodes: ['en', 'te'],
    englishOnlySections: STANDARD_ENGLISH_SECTIONS,
    matchRegex: /\bappsc\b|\btgpsc\b|\btspsc\b|\bandhra\b|\btelangana\b/i,
    policyNote: 'Official APPSC / TGPSC rule: English & Telugu.',
  },
};

export const EXAM_LANGUAGE_POLICY_LIST: ExamLanguageRegistryEntry[] =
  Object.values(EXAM_LANGUAGE_POLICY);

const LANG_BY_CODE = new Map<string, SiteLanguageOption>(
  SITE_LANGUAGES.map((lang) => [lang.code, lang])
);

export function getLanguageLabelByCode(code: string): string {
  const found = LANG_BY_CODE.get(code);
  return found ? `${found.name} (${found.nativeName})` : code.toUpperCase();
}

export function pickLanguages(codes: string[]): SiteLanguageOption[] {
  const seen = new Set<string>();
  const out: SiteLanguageOption[] = [];
  for (const code of codes) {
    if (seen.has(code)) continue;
    const found = LANG_BY_CODE.get(code);
    if (found) {
      seen.add(code);
      out.push(found);
    }
  }
  return out.length > 0 ? out : [SITE_LANGUAGES[0]];
}

export function isEnglishOnlyExamSection(sectionOrTopic?: string | null): boolean {
  const text = (sectionOrTopic || '').trim().toLowerCase();
  if (!text) return false;
  return (
    /\benglish\s+(language|comprehension|compulsory|section|paper|grammar|vocab|usage|ability|skills)\b/.test(
      text
    ) ||
    /^english$/i.test(text) ||
    /\b(reading comprehension|cloze test|error spotting|para jumbles|sentence improvement|verbal ability)\b/.test(
      text
    )
  );
}

export function resolveExamRegistryEntry(
  examIdOrName: string,
  testTitle = '',
  category?: ExamCategory | string
): ExamLanguageRegistryEntry {
  const directKey = (examIdOrName || '').trim().toLowerCase();
  if (directKey && EXAM_LANGUAGE_POLICY[directKey]) {
    return EXAM_LANGUAGE_POLICY[directKey];
  }

  const haystack = `${examIdOrName} ${testTitle} ${category ?? ''}`.trim();

  // Order-sensitive checks: State/Circle clerical/RRB BEFORE generic banking/officer checks
  const priorityKeys = [
    'afcat',
    'sbi-clerk',
    'ibps-clerk',
    'ibps-rrb-po',
    'ibps-rrb-clerk',
    'sbi-po',
    'ibps-po',
    'rbi-grade-b',
    'nabard-grade-a',
    'kpsc-kas',
    'mpsc',
    'tnpsc',
    'wbcs',
    'gpsc',
    'opsc',
    'appsc',
    'uppsc-bpsc',
    'ssc-chsl',
    'ssc-cgl',
    'rrb-ntpc',
    'capf-ac',
    'cds',
    'upsc-cse',
  ];

  for (const key of priorityKeys) {
    const entry = EXAM_LANGUAGE_POLICY[key];
    if (entry && entry.matchRegex.test(haystack)) {
      return entry;
    }
  }

  const lowerCat = (category || '').toLowerCase();
  if (lowerCat.includes('bank')) return EXAM_LANGUAGE_POLICY['sbi-po'];
  if (lowerCat.includes('ssc')) return EXAM_LANGUAGE_POLICY['ssc-cgl'];
  if (lowerCat.includes('rail')) return EXAM_LANGUAGE_POLICY['rrb-ntpc'];
  if (lowerCat.includes('capf')) return EXAM_LANGUAGE_POLICY['capf-ac'];
  if (lowerCat.includes('defence')) return EXAM_LANGUAGE_POLICY['cds'];
  return EXAM_LANGUAGE_POLICY['upsc-cse'];
}

/**
 * Resolves the real-world official exam languages permitted for a given Indian competitive exam,
 * optional State/Circle (for Clerical & RRB exams), and optional Section/Topic (locking English sections to English).
 */
export function getAllowedExamLanguages(
  examName: string,
  testTitle = '',
  category?: ExamCategory | string,
  stateOrCircle?: string | null,
  sectionOrTopic?: string | null
): ExamLanguagePolicy {
  const entry = resolveExamRegistryEntry(examName, testTitle, category);

  // Automatic English-section lock (e.g., English Language in SBI PO / IBPS Clerk / SSC CGL)
  const isEngSection =
    entry.mode === 'english_only' ||
    isEnglishOnlyExamSection(sectionOrTopic) ||
    isEnglishOnlyExamSection(testTitle);

  if (isEngSection) {
    const langs = pickLanguages(['en']);
    return {
      policyKey: entry.key,
      examLabel: entry.label,
      languages: langs,
      allowedCodes: ['en'],
      allowedNames: ['English'],
      requiresStateCircle: entry.mode === 'state_circle_regional',
      selectedStateCircle: stateOrCircle || undefined,
      isEnglishOnlySection: true,
      policyLabel:
        entry.mode === 'english_only'
          ? entry.policyNote
          : 'English Language section is locked to English per official exam rules.',
    };
  }

  if (entry.mode === 'state_circle_regional') {
    const cleanState =
      stateOrCircle && STATE_CIRCLE_REGIONAL_LANGUAGES[stateOrCircle]
        ? stateOrCircle
        : '';
    const codes = cleanState
      ? STATE_CIRCLE_REGIONAL_LANGUAGES[cleanState]
      : ['en', 'hi'];
    const langs = pickLanguages(codes);
    return {
      policyKey: entry.key,
      examLabel: entry.label,
      languages: langs,
      allowedCodes: langs.map((l) => l.code),
      allowedNames: langs.map((l) => l.name),
      requiresStateCircle: true,
      selectedStateCircle: cleanState || undefined,
      isEnglishOnlySection: false,
      policyLabel: cleanState
        ? `${entry.label} (${cleanState}): ${langs.map((l) => l.name).join(', ')}`
        : `${entry.label}: English & Hindi (select State/Circle in Settings for regional language)`,
    };
  }

  const langs = pickLanguages(entry.allowedCodes);
  return {
    policyKey: entry.key,
    examLabel: entry.label,
    languages: langs,
    allowedCodes: langs.map((l) => l.code),
    allowedNames: langs.map((l) => l.name),
    requiresStateCircle: false,
    isEnglishOnlySection: false,
    policyLabel: entry.policyNote,
  };
}

/**
 * Strips any translation key not explicitly permitted by the exam's allowedCodes.
 */
export function filterTranslationsByPolicy(
  translations: QuestionTranslationsMap | undefined,
  allowedCodes: string[]
): QuestionTranslationsMap | undefined {
  if (!translations || typeof translations !== 'object') return undefined;
  const allowSet = new Set(allowedCodes.map((c) => c.toLowerCase()));
  const out: QuestionTranslationsMap = {};
  for (const [code, entry] of Object.entries(translations)) {
    const norm = code.toLowerCase();
    if (allowSet.has(norm) && entry && typeof entry.stem === 'string' && Array.isArray(entry.options)) {
      out[norm] = entry;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface TranslatedQuestionBundle {
  prompt: string;
  passageOrSetData?: string;
  statements?: string[];
  options: [string, string, string, string];
  explanation?: string;
  coreConcept?: string;
  stepByStepSolution?: string;
  shortcutTip?: string;
  commonTrapWarning?: string;
}

const memQuestionCache = new Map<string, TranslatedQuestionBundle>();
const STORAGE_PREFIX = 'sv_exam_q_tr_v1_';

function questionCacheKey(questionId: string, targetLang: string): string {
  return `${targetLang}::${questionId}`;
}

function readCachedBundle(questionId: string, targetLang: string): TranslatedQuestionBundle | null {
  const key = questionCacheKey(questionId, targetLang);
  const inMem = memQuestionCache.get(key);
  if (inMem) return inMem;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TranslatedQuestionBundle;
    if (parsed && typeof parsed.prompt === 'string' && Array.isArray(parsed.options)) {
      memQuestionCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // ignore storage read errors
  }
  return null;
}

function writeCachedBundle(
  questionId: string,
  targetLang: string,
  bundle: TranslatedQuestionBundle
): void {
  const key = questionCacheKey(questionId, targetLang);
  memQuestionCache.set(key, bundle);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(bundle));
  } catch {
    // ignore quota errors
  }
}

export async function translateExamQuestion(
  question: SanitizedQuestion,
  targetLang: string,
  practiceExtra?: { explanation?: string; shortcutTip?: string }
): Promise<TranslatedQuestionBundle> {
  if (!targetLang || targetLang === 'en') {
    return {
      prompt: question.prompt,
      passageOrSetData: question.passageOrSetData,
      statements: question.statements,
      options: question.options,
      explanation: practiceExtra?.explanation,
      shortcutTip: practiceExtra?.shortcutTip,
    };
  }

  // 1. Instant 0ms lookup from Auto-Language Bot pre-populated translations map!
  const stored = question.translations?.[targetLang];
  if (stored && stored.stem && Array.isArray(stored.options) && stored.options.length >= 4) {
    return {
      prompt: stored.stem,
      passageOrSetData: stored.passageOrSetData ?? question.passageOrSetData,
      statements: stored.statements ?? question.statements,
      options: [
        stored.options[0] || question.options[0],
        stored.options[1] || question.options[1],
        stored.options[2] || question.options[2],
        stored.options[3] || question.options[3],
      ],
      explanation: stored.explanation ?? practiceExtra?.explanation,
      coreConcept: stored.coreConcept,
      stepByStepSolution: stored.stepByStepSolution,
      shortcutTip: stored.shortcutTip ?? practiceExtra?.shortcutTip,
      commonTrapWarning: stored.commonTrapWarning,
    };
  }

  // 2. Local memory/storage cache
  const cached = readCachedBundle(question.id, targetLang);
  if (
    cached &&
    (!practiceExtra?.explanation || Boolean(cached.explanation)) &&
    (!practiceExtra?.shortcutTip || Boolean(cached.shortcutTip))
  ) {
    return cached;
  }

  // 3. Fallback runtime translation via server endpoint
  const texts: string[] = [];
  const push = (val?: string) => {
    const idx = texts.length;
    texts.push(val ?? '');
    return idx;
  };

  const promptIdx = push(question.prompt);
  const passageIdx = question.passageOrSetData?.trim() ? push(question.passageOrSetData) : -1;
  const stmtIndices = (question.statements || []).map((s) => push(s));
  const optIndices = question.options.map((o) => push(o));
  const expIdx = practiceExtra?.explanation?.trim() ? push(practiceExtra.explanation) : -1;
  const tipIdx = practiceExtra?.shortcutTip?.trim() ? push(practiceExtra.shortcutTip) : -1;

  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetLang, texts }),
    });
    if (!res.ok) throw new Error('Translation API unavailable');
    const data = (await res.json()) as { translations?: string[] };
    const tr = Array.isArray(data.translations) ? data.translations : texts;
    const pick = (i: number, fallback: string) =>
      i >= 0 && typeof tr[i] === 'string' && tr[i].trim() ? tr[i] : fallback;

    const bundle: TranslatedQuestionBundle = {
      prompt: pick(promptIdx, question.prompt),
      passageOrSetData:
        passageIdx >= 0 ? pick(passageIdx, question.passageOrSetData || '') : undefined,
      statements:
        stmtIndices.length > 0
          ? stmtIndices.map((idx, i) => pick(idx, question.statements?.[i] || ''))
          : undefined,
      options: [
        pick(optIndices[0], question.options[0]),
        pick(optIndices[1], question.options[1]),
        pick(optIndices[2], question.options[2]),
        pick(optIndices[3], question.options[3]),
      ],
      explanation: expIdx >= 0 ? pick(expIdx, practiceExtra?.explanation || '') : undefined,
      shortcutTip: tipIdx >= 0 ? pick(tipIdx, practiceExtra?.shortcutTip || '') : undefined,
    };

    writeCachedBundle(question.id, targetLang, bundle);
    return bundle;
  } catch {
    return {
      prompt: question.prompt,
      passageOrSetData: question.passageOrSetData,
      statements: question.statements,
      options: question.options,
      explanation: practiceExtra?.explanation,
      shortcutTip: practiceExtra?.shortcutTip,
    };
  }
}
