import { SITE_LANGUAGES, type SiteLanguageOption } from './siteTranslation';
import type { ExamCategory, SanitizedQuestion } from '../types/platform';

export interface ExamLanguagePolicy {
  languages: SiteLanguageOption[];
  policyLabel: string;
}

const LANG_BY_CODE = new Map<string, SiteLanguageOption>(
  SITE_LANGUAGES.map((lang) => [lang.code, lang])
);

function pickLanguages(codes: string[]): SiteLanguageOption[] {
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

const ALL_REGIONAL_PLUS_EN_HI = [
  'en',
  'hi',
  'kn',
  'ta',
  'te',
  'mr',
  'bn',
  'gu',
  'ml',
  'pa',
  'or',
  'as',
  'ur',
];

/**
 * Resolves the real-world official exam languages permitted for a given Indian competitive exam.
 * Only languages actually allowed by the real examination authority are returned.
 */
export function getAllowedExamLanguages(
  examName: string,
  testTitle = '',
  category?: ExamCategory | string
): ExamLanguagePolicy {
  const haystack = `${examName} ${testTitle} ${category ?? ''}`.toLowerCase();

  // 1. Strict English-only papers & exams
  if (
    /\bafcat\b|\bcat\b|\bxat\b|\bclat\b|\bgate\b|\bgmat\b|\bnmat\b|\biift\b/.test(haystack) ||
    /\benglish\s+(language|comprehension|compulsory|section|paper|grammar|vocab)\b/.test(haystack)
  ) {
    return {
      languages: pickLanguages(['en']),
      policyLabel: 'Official exam rule: English only',
    };
  }

  // 2. State PSCs & State Recruitment Boards (English + official state language)
  if (/\bkpsc\b|\bkarnataka\b|\bkas\b|\bkea\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'kn']),
      policyLabel: 'Official KPSC / Karnataka rule: English & Kannada',
    };
  }
  if (/\btnpsc\b|\btamil\s*nadu\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'ta']),
      policyLabel: 'Official TNPSC rule: English & Tamil',
    };
  }
  if (/\btspsc\b|\btgpsc\b|\btelangana\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'te', 'ur']),
      policyLabel: 'Official TGPSC / TSPSC rule: English, Telugu & Urdu',
    };
  }
  if (/\bappsc\b|\bandhra\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'te']),
      policyLabel: 'Official APPSC rule: English & Telugu',
    };
  }
  if (/\bmpsc\b|\bmaharashtra\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'mr']),
      policyLabel: 'Official MPSC rule: English & Marathi',
    };
  }
  if (/\bwbpsc\b|\bwbcs\b|\bwest\s*bengal\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'bn']),
      policyLabel: 'Official WBPSC rule: English & Bengali',
    };
  }
  if (/\bgpsc\b|\bgujarat\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'gu']),
      policyLabel: 'Official GPSC rule: English & Gujarati',
    };
  }
  if (/\bkerala\s*psc\b|\bkas\s*kerala\b|\bkerala\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'ml']),
      policyLabel: 'Official Kerala PSC rule: English & Malayalam',
    };
  }
  if (/\bppsc\b|\bpunjab\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'pa']),
      policyLabel: 'Official PPSC rule: English & Punjabi',
    };
  }
  if (/\bopsc\b|\bodisha\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'or']),
      policyLabel: 'Official OPSC rule: English & Odia',
    };
  }
  if (/\bapsc\b|\bassam\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'as']),
      policyLabel: 'Official APSC rule: English & Assamese',
    };
  }
  if (/\bjkpsc\b|\bjammu\b|\bkashmir\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'hi', 'ur']),
      policyLabel: 'Official JKPSC rule: English, Hindi & Urdu',
    };
  }
  if (/\buppsc\b|\bbpsc\b|\bmppsc\b|\brpsc\b|\bhpsc\b|\bukpsc\b|\bjpsc\b|\bcgpsc\b/.test(haystack)) {
    return {
      languages: pickLanguages(['en', 'hi']),
      policyLabel: 'Official State PSC rule: English & Hindi',
    };
  }

  // 3. Multilingual National Exams (IBPS Clerk, SBI Clerk, IBPS RRB, SSC MTS/GD/CHSL, RRB NTPC/Group D/ALP, NEET/JEE/CUET)
  if (
    /\b(ibps\s*clerk|sbi\s*clerk|junior\s*associate|ibps\s*rrb|rrb\s*po|rrb\s*clerk|office\s*assistant)\b/.test(
      haystack
    ) ||
    /\b(ssc\s*mts|ssc\s*gd|ssc\s*chsl|constable\s*gd)\b/.test(haystack) ||
    /\b(rrb\s*ntpc|rrb\s*group\s*d|rrb\s*alp|rrb\s*je|railway|railways)\b/.test(haystack) ||
    /\b(neet|jee|cuet)\b/.test(haystack) ||
    category === 'railways_insurance'
  ) {
    return {
      languages: pickLanguages(ALL_REGIONAL_PLUS_EN_HI),
      policyLabel: 'Official multilingual exam: English, Hindi & 11 Regional Languages',
    };
  }

  // 4. Bilingual National Exams (UPSC CSE, CAPF AC, CDS, NDA, EPFO, SBI PO, IBPS PO, RBI, SSC CGL/CPO, LIC)
  if (
    /\b(upsc|cse|ias|ips|ifs|csat|capf|cds|nda|epfo|ies|iss|rbi|sbi\s*po|ibps\s*po|lic|niacl|ssc\s*cgl|ssc\s*cpo|ssc\s*je|ssc\s*steno)\b/.test(
      haystack
    ) ||
    category === 'upsc_psc' ||
    category === 'capf_ac' ||
    category === 'defence' ||
    category === 'banking' ||
    category === 'ssc'
  ) {
    return {
      languages: pickLanguages(['en', 'hi']),
      policyLabel: 'Official exam rule: Bilingual (English & Hindi)',
    };
  }

  // 5. Generic State PSC fallback
  if (category === 'state_psc') {
    return {
      languages: pickLanguages(ALL_REGIONAL_PLUS_EN_HI),
      policyLabel: 'State PSC multilingual paper options',
    };
  }

  // Default for unspecified competitive exams
  return {
    languages: pickLanguages(['en', 'hi']),
    policyLabel: 'Official bilingual paper: English & Hindi',
  };
}

export interface TranslatedQuestionBundle {
  prompt: string;
  passageOrSetData?: string;
  statements?: string[];
  options: [string, string, string, string];
  explanation?: string;
  shortcutTip?: string;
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

  const cached = readCachedBundle(question.id, targetLang);
  if (
    cached &&
    (!practiceExtra?.explanation || Boolean(cached.explanation)) &&
    (!practiceExtra?.shortcutTip || Boolean(cached.shortcutTip))
  ) {
    return cached;
  }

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
