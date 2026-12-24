import * as XLSX from 'xlsx';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  FlashcardItem,
  UpscCategoryType,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../types/platform';
import {
  ACTIVE_RECALL_ROOT_ID,
  saveActiveRecallGame,
  saveActiveRecallTreeNode,
} from './activeRecallService';
import {
  UPSC_BOARD_ID,
  saveUpscBoardNode,
  saveUpscCategoryNode,
  saveUpscExamNode,
  saveUpscTestNodeChunked,
  splitQuestionsIntoSafeChunks,
} from './upscTreeService';

import {
  normalizeDifficulty,
  normalizeIsVisible,
  normalizeOptionalNumber,
  normalizeUnlockDate,
  type TestDifficultyLabel,
} from './testDisplayState';
import {
  completeSyncJob,
  failSyncJob,
  startSyncJob,
  updateSyncJob,
} from './syncProgress';

export const EXCEL_IMPORT_COLUMNS = [
  'category',
  'domain',
  'body',
  'exam',
  'section',
  'testId',
  'testTitle',
  'isFree',
  'isVisible',
  'unlockDate',
  'durationMins',
  'positiveMarks',
  'negativeMarks',
  'difficulty',
  'badgeText',
  'topic',
  'prompt',
  'optionA',
  'optionB',
  'optionC',
  'optionD',
  'correctIndex',
  'explanation',
  'shortcutTip',
] as const;

export type ExcelColumnKey = (typeof EXCEL_IMPORT_COLUMNS)[number];

export type ExcelImportProgress = (info: {
  percent: number;
  stage: string;
  detail?: string;
}) => void;

export interface ExcelInvalidRow {
  rowNumber: number;
  fileName: string;
  sheetName: string;
  reason: string;
  preview: string;
}

export interface ExcelPlannedNode {
  key: string;
  id: string;
  parentId: string;
  level: 'domain' | 'body' | 'exam' | 'section';
  title: string;
  pathLabel: string;
  categoryType?: UpscCategoryType;
  isNew: boolean;
}

export interface ExcelTestGroup {
  groupKey: string;
  firestoreId: string;
  isUpdate: boolean;
  domain: string;
  body: string;
  exam: string;
  section: string;
  category: string;
  sectionParentId: string;
  pathLabel: string;
  testId: string;
  testTitle: string;
  isFree: boolean;
  isVisible: boolean;
  unlockDate?: string; // YYYY-MM-DD
  difficulty?: TestDifficultyLabel;
  badgeText?: string;
  durationMinutes: number;
  marksPerCorrect: number;
  negativeMarks: number;
  questions: UpscTreeQuestion[];
  sourceFiles: string[];
}

export interface ExcelSheetSummary {
  fileName: string;
  selectedSheet: string;
  ignoredSheets: string[];
  rowCount: number;
}

export interface ExcelTestsImportPlan {
  sheets: ExcelSheetSummary[];
  totalRows: number;
  validRowCount: number;
  invalidRowCount: number;
  tests: ExcelTestGroup[];
  newNodes: ExcelPlannedNode[];
  allPlannedNodes: ExcelPlannedNode[];
  newTestCount: number;
  updateTestCount: number;
  freeTestCount: number;
  paidTestCount: number;
  totalPartsEstimate: number;
  invalidRows: ExcelInvalidRow[];
}

export interface ExcelRecallSheetGroup {
  groupKey: string;
  firestoreId: string;
  isUpdate: boolean;
  domain: string;
  body: string;
  exam: string;
  section: string;
  category: string;
  folderParentId: string;
  rootExamId: string;
  rootExamTitle: string;
  pathLabel: string;
  testId: string;
  testTitle: string;
  isFree: boolean;
  isVisible?: boolean;
  unlockDate?: string;
  difficulty?: TestDifficultyLabel;
  badgeText?: string;
  cards: FlashcardItem[];
  topics: string[];
  notesSummary: string[];
  sourceFiles: string[];
}

export interface ExcelActiveRecallImportPlan {
  sheets: ExcelSheetSummary[];
  totalRows: number;
  validRowCount: number;
  invalidRowCount: number;
  recallSheets: ExcelRecallSheetGroup[];
  newNodes: ExcelPlannedNode[];
  allPlannedNodes: ExcelPlannedNode[];
  newSheetCount: number;
  updateSheetCount: number;
  freeSheetCount: number;
  paidSheetCount: number;
  invalidRows: ExcelInvalidRow[];
}

const CHUNK_SIZE = 400;
const yieldToUi = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));

const IGNORED_SHEET_PATTERNS = [
  'summary',
  'instruction',
  'instructions',
  'guide',
  'readme',
  'overview',
  'schema',
  'legend',
  'notes',
  'help',
  'about',
  'cover',
  'index',
];

const HEADER_ALIASES: Record<ExcelColumnKey, string[]> = {
  category: ['category', 'track', 'vertical', 'stream'],
  domain: ['domain', 'group', 'board', 'maincategory', 'mainexam'],
  body: ['body', 'organization', 'organisation', 'agency', 'conductingbody', 'org', 'subboard'],
  exam: ['exam', 'examname', 'subexam', 'targetexam', 'post'],
  section: ['section', 'tab', 'series', 'testseries', 'testtype', 'sectionname'],
  testId: ['testid', 'test_id', 'testcode', 'paperid', 'setid', 'slug', 'uniqueid'],
  testTitle: ['testtitle', 'test_title', 'testname', 'papertitle', 'title', 'setname', 'sheettitle'],
  isFree: ['isfree', 'is_free', 'free', 'access', 'accesstier', 'tier', 'price_tier'],
  isVisible: ['isvisible', 'is_visible', 'visible', 'show', 'published', 'ispublished', 'status'],
  unlockDate: ['unlockdate', 'unlock_date', 'releasedate', 'availablefrom', 'launchdate', 'golivedate'],
  durationMins: ['durationmins', 'duration_mins', 'durationminutes', 'duration', 'timermins', 'minutes', 'time'],
  positiveMarks: ['positivemarks', 'positive_marks', 'markspercorrect', 'marks', 'plusmarks', 'posmarks'],
  negativeMarks: ['negativemarks', 'negative_marks', 'negmarks', 'penalty', 'minusmarks'],
  difficulty: ['difficulty', 'level', 'difficultylevel'],
  badgeText: ['badgetext', 'badge_text', 'badge', 'label', 'taglabel', 'ribbon'],
  topic: ['topic', 'subject', 'chapter', 'subtopic'],
  prompt: ['prompt', 'question', 'questiontext', 'stem', 'qtext', 'front'],
  optionA: ['optiona', 'option_a', 'opta', 'a', 'choicea'],
  optionB: ['optionb', 'option_b', 'optb', 'b', 'choiceb'],
  optionC: ['optionc', 'option_c', 'optc', 'c', 'choicec'],
  optionD: ['optiond', 'option_d', 'optd', 'd', 'choiced'],
  correctIndex: [
    'correctindex',
    'correct_index',
    'correctanswer',
    'correctoption',
    'answer',
    'ans',
    'correct',
    'key',
  ],
  explanation: ['explanation', 'solution', 'rationale', 'exp', 'back', 'note'],
  shortcutTip: ['shortcuttip', 'shortcut_tip', 'shortcut', 'tip', 'trick', 'hint'],
};

const RECALL_EXTRA_ALIASES = {
  front: ['front', 'question', 'prompt', 'term', 'cue', 'cardfront'],
  back: ['back', 'answer', 'explanation', 'definition', 'solution', 'cardback'],
  hint: ['hint', 'shortcuttip', 'shortcut', 'tip', 'clue'],
  tags: ['tags', 'tag', 'keywords', 'label'],
};

function normalizeHeaderToken(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_()./]+/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function cleanText(raw: unknown, maxLen = 2000): string {
  return String(raw ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeNameKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function makeSlug(raw: string, maxLen = 48): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, maxLen) || 'item'
  );
}

function stableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function makeDeterministicId(prefix: string, uniqueSeed: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 14) || 'n';
  const slug = makeSlug(uniqueSeed, 56);
  const hash = stableHash(uniqueSeed.toLowerCase());
  return `${safePrefix}_${slug}_${hash}`.slice(0, 120);
}

function ensureMinTitle(raw: string, fallback: string): string {
  const t = raw.trim().slice(0, 120);
  if (t.length >= 2) return t;
  if (t.length === 1) return `${t} Section`;
  return fallback;
}

function makeShortCode(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2 && words.length <= 4) {
    const initials = words.map((w) => w[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (initials.length >= 2) return initials.slice(0, 12);
  }
  const clean = title.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (clean.slice(0, 10) || 'EX').slice(0, 20);
}

function inferCategoryType(sectionName: string, categoryHint = ''): UpscCategoryType {
  const s = `${sectionName} ${categoryHint}`.toLowerCase();
  if (s.includes('pyq') || s.includes('previous') || s.includes('past paper') || s.includes('pyp')) {
    return 'pyp';
  }
  if (
    s.includes('sectional') ||
    s.includes('subject') ||
    s.includes('topic') ||
    s.includes('chapter') ||
    s.includes('drill') ||
    s.includes('quant') ||
    s.includes('reason') ||
    s.includes('english') ||
    s.includes('polity') ||
    s.includes('economy') ||
    s.includes('history') ||
    s.includes('geography')
  ) {
    return 'sectional';
  }
  return 'full';
}

export function normalizeIsFree(raw: unknown): { value: boolean; recognized: boolean } {
  if (typeof raw === 'boolean') return { value: raw, recognized: true };
  if (typeof raw === 'number') {
    if (raw === 1) return { value: true, recognized: true };
    if (raw === 0) return { value: false, recognized: true };
  }
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return { value: true, recognized: true };
  if (['yes', 'y', 'true', '1', 'free', 'open', 'public', 'sample'].includes(s)) {
    return { value: true, recognized: true };
  }
  if (['no', 'n', 'false', '0', 'paid', 'locked', 'pro', 'premium', 'pass'].includes(s)) {
    return { value: false, recognized: true };
  }
  return { value: false, recognized: false };
}

export function parseStrictCorrectLetter(raw: unknown): {
  index: number;
  letter: 'A' | 'B' | 'C' | 'D';
} | null {
  const v = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/^[(\[\s]+|[)\]\s.]+$/g, '')
    .replace(/^OPTION\s*/i, '');
  if (v === 'A') return { index: 0, letter: 'A' };
  if (v === 'B') return { index: 1, letter: 'B' };
  if (v === 'C') return { index: 2, letter: 'C' };
  if (v === 'D') return { index: 3, letter: 'D' };
  return null;
}

function isIgnoredSheetName(name: string): boolean {
  const norm = name.trim().toLowerCase();
  return IGNORED_SHEET_PATTERNS.some((p) => norm === p || norm.startsWith(`${p} `) || norm.includes('summary') || norm.includes('instruction'));
}

function buildColumnMap(headerRow: unknown[]): Partial<Record<ExcelColumnKey, number>> {
  const map: Partial<Record<ExcelColumnKey, number>> = {};
  const normalizedHeaders = headerRow.map((h) => normalizeHeaderToken(h));

  for (const key of EXCEL_IMPORT_COLUMNS) {
    const aliases = HEADER_ALIASES[key].map((a) => normalizeHeaderToken(a));
    const idx = normalizedHeaders.findIndex((h) => h && aliases.includes(h));
    if (idx !== -1) {
      map[key] = idx;
    }
  }
  return map;
}

function buildRecallExtraMap(headerRow: unknown[]): Partial<Record<keyof typeof RECALL_EXTRA_ALIASES, number>> {
  const map: Partial<Record<keyof typeof RECALL_EXTRA_ALIASES, number>> = {};
  const normalizedHeaders = headerRow.map((h) => normalizeHeaderToken(h));
  (Object.keys(RECALL_EXTRA_ALIASES) as Array<keyof typeof RECALL_EXTRA_ALIASES>).forEach((k) => {
    const aliases = RECALL_EXTRA_ALIASES[k].map((a) => normalizeHeaderToken(a));
    const idx = normalizedHeaders.findIndex((h) => h && aliases.includes(h));
    if (idx !== -1) map[k] = idx;
  });
  return map;
}

function findHeaderRowIndex(matrix: unknown[][], isRecall = false): {
  headerIndex: number;
  score: number;
} {
  let bestIdx = 0;
  let bestScore = 0;
  const maxScan = Math.min(matrix.length, 15);
  for (let i = 0; i < maxScan; i++) {
    const row = Array.isArray(matrix[i]) ? matrix[i] : [];
    const colMap = buildColumnMap(row);
    let score = Object.keys(colMap).length;
    if (colMap.prompt !== undefined) score += 3;
    if (colMap.optionA !== undefined && colMap.optionB !== undefined) score += 3;
    if (colMap.correctIndex !== undefined) score += 2;
    if (isRecall) {
      const rMap = buildRecallExtraMap(row);
      if (rMap.front !== undefined && rMap.back !== undefined) score += 6;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return { headerIndex: bestIdx, score: bestScore };
}

function findBestImportSheet(workbook: XLSX.WorkBook, isRecall = false): {
  selectedSheet: string;
  ignoredSheets: string[];
  matrix: unknown[][];
  headerIndex: number;
} {
  const names = workbook.SheetNames || [];
  if (names.length === 0) {
    throw new Error('This Excel file contains no sheets.');
  }

  // Priority 1: Exact `Questions_Import` (case-insensitive, trimmed)
  const exactQuestionsSheet = names.find((n) => {
    const norm = n.trim().toLowerCase().replace(/\s+/g, '_');
    return norm === 'questions_import' || norm === 'question_import' || norm === 'questionsimport';
  });

  if (exactQuestionsSheet) {
    const ws = workbook.Sheets[exactQuestionsSheet];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: false });
    const { headerIndex } = findHeaderRowIndex(matrix, isRecall);
    return {
      selectedSheet: exactQuestionsSheet,
      ignoredSheets: names.filter((n) => n !== exactQuestionsSheet),
      matrix,
      headerIndex,
    };
  }

  // Priority 2: Best non-summary sheet with matching headers
  let bestSheet = '';
  let bestScore = -1;
  let bestMatrix: unknown[][] = [];
  let bestHeaderIdx = 0;

  for (const name of names) {
    if (isIgnoredSheetName(name)) continue;
    const ws = workbook.Sheets[name];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: false });
    if (matrix.length === 0) continue;
    const { headerIndex, score } = findHeaderRowIndex(matrix, isRecall);
    if (score > bestScore) {
      bestScore = score;
      bestSheet = name;
      bestMatrix = matrix;
      bestHeaderIdx = headerIndex;
    }
  }

  // Priority 3: Fallback to first sheet if every sheet had a summary-like name
  if (!bestSheet) {
    const fallbackName = names[0];
    const ws = workbook.Sheets[fallbackName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: false });
    const { headerIndex } = findHeaderRowIndex(matrix, isRecall);
    bestSheet = fallbackName;
    bestMatrix = matrix;
    bestHeaderIdx = headerIndex;
  }

  return {
    selectedSheet: bestSheet,
    ignoredSheets: names.filter((n) => n !== bestSheet),
    matrix: bestMatrix,
    headerIndex: bestHeaderIdx,
  };
}

function getCell(row: unknown[], idx: number | undefined): unknown {
  if (idx === undefined || idx < 0 || idx >= row.length) return '';
  return row[idx];
}

function rowHasAnyContent(row: unknown[]): boolean {
  return row.some((v) => String(v ?? '').trim().length > 0);
}

function buildFallbackGroupKey(domain: string, body: string, exam: string, section: string, testTitle: string): string {
  return [domain, body, exam, section, testTitle]
    .map((p) => makeSlug(p || 'general', 32))
    .join('__');
}

function ensureExcelExtension(fileName: string): void {
  const lower = fileName.toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
    throw new Error(`Unsupported file "${fileName}". Please upload an Excel file (.xlsx or .xls).`);
  }
}

export async function parseExcelWorkbookForTestsAsync(
  files: File[],
  existingNodes: UpscTreeNode[],
  defaults?: {
    durationMinutes?: number;
    marksPerCorrect?: number;
    negativeMarks?: number;
    defaultIsFree?: boolean;
  },
  onProgress?: ExcelImportProgress
): Promise<ExcelTestsImportPlan> {
  if (!files || files.length === 0) {
    throw new Error('Please choose at least one Excel (.xlsx or .xls) file.');
  }

  const sheets: ExcelSheetSummary[] = [];
  const invalidRows: ExcelInvalidRow[] = [];
  const groupsMap = new Map<string, ExcelTestGroup>();

  // Index existing non-board nodes by `(parentId, normalizedTitle)` so we merge/upsert without duplicates
  const existingByParentAndTitle = new Map<string, UpscTreeNode>();
  const existingById = new Map<string, UpscTreeNode>();
  for (const n of existingNodes) {
    existingById.set(n.id, n);
    if (n.nodeType !== 'board') {
      existingByParentAndTitle.set(`${n.parentId}::${normalizeNameKey(n.title)}`, n);
    }
  }

  // Track newly planned nodes during this import pass
  const plannedByKey = new Map<string, ExcelPlannedNode>();
  const ensurePlannedNode = (
    parentId: string,
    level: ExcelPlannedNode['level'],
    rawTitle: string,
    pathLabel: string,
    categoryHint = ''
  ): string => {
    const title = ensureMinTitle(rawTitle, level === 'section' ? 'Mock Tests' : 'General');
    const lookupKey = `${parentId}::${normalizeNameKey(title)}`;
    const existingPlanned = plannedByKey.get(lookupKey);
    if (existingPlanned) return existingPlanned.id;

    const existingNode = existingByParentAndTitle.get(lookupKey);
    if (existingNode) {
      plannedByKey.set(lookupKey, {
        key: lookupKey,
        id: existingNode.id,
        parentId,
        level,
        title: existingNode.title,
        pathLabel,
        categoryType:
          level === 'section' ? existingNode.categoryType || inferCategoryType(title, categoryHint) : undefined,
        isNew: false,
      });
      return existingNode.id;
    }

    const prefix =
      level === 'domain'
        ? 'dom'
        : level === 'body'
          ? 'body'
          : level === 'exam'
            ? 'exam'
            : 'sec';
    const id = makeDeterministicId(prefix, `${parentId}__${title}`);
    plannedByKey.set(lookupKey, {
      key: lookupKey,
      id,
      parentId,
      level,
      title,
      pathLabel,
      categoryType: level === 'section' ? inferCategoryType(title, categoryHint) : undefined,
      isNew: true,
    });
    return id;
  };

  let totalRows = 0;
  let validRowCount = 0;

  for (let fIdx = 0; fIdx < files.length; fIdx++) {
    const file = files[fIdx];
    ensureExcelExtension(file.name);
    onProgress?.({
      percent: Math.round(((fIdx) / Math.max(1, files.length)) * 20),
      stage: `Reading ${file.name}...`,
      detail: `File ${fIdx + 1} of ${files.length}`,
    });
    await yieldToUi();

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
    const { selectedSheet, ignoredSheets, matrix, headerIndex } = findBestImportSheet(workbook, false);

    if (matrix.length <= headerIndex + 1) {
      sheets.push({ fileName: file.name, selectedSheet, ignoredSheets, rowCount: 0 });
      continue;
    }

    const colMap = buildColumnMap(matrix[headerIndex] || []);
    const dataRows = matrix.slice(headerIndex + 1);
    sheets.push({
      fileName: file.name,
      selectedSheet,
      ignoredSheets,
      rowCount: dataRows.length,
    });

    const fallbackTestTitle = ensureMinTitle(
      file.name.replace(/\.(xlsx|xls)$/i, '').replace(/[_-]+/g, ' '),
      'Imported Mock Test'
    );

    for (let i = 0; i < dataRows.length; i++) {
      const row = Array.isArray(dataRows[i]) ? dataRows[i] : [];
      if (!rowHasAnyContent(row)) continue;

      totalRows++;
      const excelRowNumber = headerIndex + 2 + i; // 1-indexed Excel row number

      const category = cleanText(getCell(row, colMap.category), 60) || 'Test Series';
      const domain = cleanText(getCell(row, colMap.domain), 100);
      const body = cleanText(getCell(row, colMap.body), 100);
      const exam = cleanText(getCell(row, colMap.exam), 100);
      const section = cleanText(getCell(row, colMap.section), 100) || 'Full Mock Tests';
      const rawTestId = cleanText(getCell(row, colMap.testId), 90);
      const rawTestTitle = cleanText(getCell(row, colMap.testTitle), 140);
      const rawIsFree = getCell(row, colMap.isFree);
      const rawIsVisible = getCell(row, colMap.isVisible);
      const rawUnlockDate = getCell(row, colMap.unlockDate);
      const rawDurationMins = getCell(row, colMap.durationMins);
      const rawPosMarks = getCell(row, colMap.positiveMarks);
      const rawNegMarks = getCell(row, colMap.negativeMarks);
      const rawDifficulty = getCell(row, colMap.difficulty);
      const badgeText = cleanText(getCell(row, colMap.badgeText), 32);
      const topic = cleanText(getCell(row, colMap.topic), 80) || section;
      const prompt = cleanText(getCell(row, colMap.prompt), 1950);
      const optionA = cleanText(getCell(row, colMap.optionA), 480);
      const optionB = cleanText(getCell(row, colMap.optionB), 480);
      const optionC = cleanText(getCell(row, colMap.optionC), 480);
      const optionD = cleanText(getCell(row, colMap.optionD), 480);
      const rawCorrect = getCell(row, colMap.correctIndex);
      const explanation = cleanText(getCell(row, colMap.explanation), 1950);
      const shortcutTip = cleanText(getCell(row, colMap.shortcutTip), 500);

      const preview = (prompt || rawTestTitle || optionA || '').slice(0, 72);

      // Strict required fields validation
      const missing: string[] = [];
      if (!prompt) missing.push('prompt');
      if (!optionA) missing.push('optionA');
      if (!optionB) missing.push('optionB');
      if (!optionC) missing.push('optionC');
      if (!optionD) missing.push('optionD');
      if (colMap.testTitle !== undefined && !rawTestTitle) missing.push('testTitle');
      if (missing.length > 0) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Missing required field(s): ${missing.join(', ')}`,
          preview,
        });
        continue;
      }

      const parsedAnswer = parseStrictCorrectLetter(rawCorrect);
      if (!parsedAnswer) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid correctIndex "${String(rawCorrect ?? '').trim()}" — must be A, B, C, or D.`,
          preview,
        });
        continue;
      }

      const parsedFree = normalizeIsFree(rawIsFree);
      if (!parsedFree.recognized) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid isFree "${String(rawIsFree ?? '').trim()}" — use Yes/No, True/False, or 1/0.`,
          preview,
        });
        continue;
      }

      const parsedVisible = normalizeIsVisible(rawIsVisible);
      if (!parsedVisible.recognized) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid isVisible "${String(rawIsVisible ?? '').trim()}" — use Yes or No.`,
          preview,
        });
        continue;
      }

      const parsedUnlock = normalizeUnlockDate(rawUnlockDate);
      if (!parsedUnlock.valid) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid unlockDate "${String(rawUnlockDate ?? '').trim()}" — use YYYY-MM-DD (e.g. 2026-12-25).`,
          preview,
        });
        continue;
      }

      const parsedDuration = normalizeOptionalNumber(rawDurationMins, 1, 360);
      if (!parsedDuration.valid) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid durationMins "${String(rawDurationMins ?? '').trim()}" — must be a number 1–360.`,
          preview,
        });
        continue;
      }

      const parsedPos = normalizeOptionalNumber(rawPosMarks, 0.25, 20);
      if (!parsedPos.valid) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid positiveMarks "${String(rawPosMarks ?? '').trim()}" — must be 0.25–20.`,
          preview,
        });
        continue;
      }

      const parsedNeg = normalizeOptionalNumber(rawNegMarks, 0, 10);
      if (!parsedNeg.valid) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid negativeMarks "${String(rawNegMarks ?? '').trim()}" — must be 0–10.`,
          preview,
        });
        continue;
      }

      const parsedDiff = normalizeDifficulty(rawDifficulty);
      if (!parsedDiff.valid) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid difficulty "${String(rawDifficulty ?? '').trim()}" — use Easy, Medium, or Hard.`,
          preview,
        });
        continue;
      }

      const resolvedDomain = domain || 'General Exams';
      const resolvedBody = body;
      const resolvedExam = exam;
      const resolvedTestTitle = ensureMinTitle(rawTestTitle || fallbackTestTitle, fallbackTestTitle);
      const resolvedIsFree =
        colMap.isFree !== undefined && String(rawIsFree ?? '').trim() !== ''
          ? parsedFree.value
          : defaults?.defaultIsFree ?? true;
      const resolvedIsVisible =
        colMap.isVisible !== undefined && String(rawIsVisible ?? '').trim() !== ''
          ? parsedVisible.value
          : true;

      // Auto-resolve hierarchy: Test Series > [domain] > [body] > [exam] > [section]
      const domainId = ensurePlannedNode(
        UPSC_BOARD_ID,
        'domain',
        resolvedDomain,
        `Test Series > ${resolvedDomain}`
      );
      let currentParentId = domainId;
      let pathParts = ['Test Series', resolvedDomain];

      if (resolvedBody) {
        currentParentId = ensurePlannedNode(
          currentParentId,
          'body',
          resolvedBody,
          [...pathParts, resolvedBody].join(' > ')
        );
        pathParts = [...pathParts, resolvedBody];
      }

      if (resolvedExam && normalizeNameKey(resolvedExam) !== normalizeNameKey(resolvedBody)) {
        currentParentId = ensurePlannedNode(
          currentParentId,
          'exam',
          resolvedExam,
          [...pathParts, resolvedExam].join(' > ')
        );
        pathParts = [...pathParts, resolvedExam];
      }

      const sectionId = ensurePlannedNode(
        currentParentId,
        'section',
        section,
        [...pathParts, section].join(' > '),
        category
      );
      const testPathLabel = [...pathParts, section, resolvedTestTitle].join(' > ');

      // Unique grouping key: strictly testId if present, else full hierarchy + testTitle
      const groupKey = rawTestId
        ? `tid:${rawTestId.trim().toLowerCase()}`
        : `path:${buildFallbackGroupKey(resolvedDomain, resolvedBody, resolvedExam, section, resolvedTestTitle)}`;

      let group = groupsMap.get(groupKey);
      if (!group) {
        const firestoreId = rawTestId
          ? makeDeterministicId('test', rawTestId)
          : makeDeterministicId(
              'test',
              buildFallbackGroupKey(resolvedDomain, resolvedBody, resolvedExam, section, resolvedTestTitle)
            );
        group = {
          groupKey,
          firestoreId,
          isUpdate: existingById.has(firestoreId),
          domain: resolvedDomain,
          body: resolvedBody,
          exam: resolvedExam,
          section,
          category,
          sectionParentId: sectionId,
          pathLabel: testPathLabel,
          testId: rawTestId,
          testTitle: resolvedTestTitle,
          isFree: resolvedIsFree,
          isVisible: resolvedIsVisible,
          ...(parsedUnlock.value ? { unlockDate: parsedUnlock.value } : {}),
          ...(parsedDiff.value ? { difficulty: parsedDiff.value } : {}),
          ...(badgeText ? { badgeText } : {}),
          durationMinutes: parsedDuration.value
            ? Math.round(parsedDuration.value)
            : defaults?.durationMinutes ?? 60,
          marksPerCorrect: parsedPos.value ?? defaults?.marksPerCorrect ?? 1,
          negativeMarks: parsedNeg.value ?? defaults?.negativeMarks ?? 0.25,
          questions: [],
          sourceFiles: [file.name],
        };
        groupsMap.set(groupKey, group);
      } else {
        if (!group.sourceFiles.includes(file.name)) {
          group.sourceFiles.push(file.name);
        }
        // Respect explicit Paid lock if any row explicitly flags No/False/0
        if (colMap.isFree !== undefined && String(rawIsFree ?? '').trim() !== '' && !parsedFree.value) {
          group.isFree = false;
        }
        if (colMap.isVisible !== undefined && String(rawIsVisible ?? '').trim() !== '' && !parsedVisible.value) {
          group.isVisible = false;
        }
        if (!group.unlockDate && parsedUnlock.value) group.unlockDate = parsedUnlock.value;
        if (!group.difficulty && parsedDiff.value) group.difficulty = parsedDiff.value;
        if (!group.badgeText && badgeText) group.badgeText = badgeText;
      }

      group.questions.push({
        id: `q_${group.questions.length + 1}`,
        topic,
        questionType: 'single_mcq',
        prompt,
        options: [optionA, optionB, optionC, optionD],
        correctIndex: parsedAnswer.index,
        explanation: explanation || `Correct answer is Option ${parsedAnswer.letter}.`,
        ...(shortcutTip ? { shortcutTip } : {}),
      });
      validRowCount++;

      // Yield periodically so 10,000+ rows keep the UI completely responsive
      if (i > 0 && i % CHUNK_SIZE === 0) {
        const fileBase = (fIdx / Math.max(1, files.length)) * 80 + 20;
        const fileProgress = (i / Math.max(1, dataRows.length)) * (80 / Math.max(1, files.length));
        onProgress?.({
          percent: Math.min(98, Math.round(fileBase + fileProgress)),
          stage: `Validating ${file.name}...`,
          detail: `${i.toLocaleString('en-IN')} / ${dataRows.length.toLocaleString('en-IN')} rows`,
        });
        await yieldToUi();
      }
    }
  }

  const allPlannedNodes = Array.from(plannedByKey.values());
  const newNodes = allPlannedNodes.filter((n) => n.isNew);
  const tests = Array.from(groupsMap.values());
  const freeTestCount = tests.filter((t) => t.isFree).length;
  const paidTestCount = tests.length - freeTestCount;
  const newTestCount = tests.filter((t) => !t.isUpdate).length;
  const updateTestCount = tests.length - newTestCount;
  const totalPartsEstimate = tests.reduce(
    (sum, t) => sum + splitQuestionsIntoSafeChunks(t.questions).length,
    0
  );

  onProgress?.({
    percent: 100,
    stage: 'Ready to import',
    detail: `${validRowCount.toLocaleString('en-IN')} valid rows across ${tests.length} test${tests.length === 1 ? '' : 's'}`,
  });

  return {
    sheets,
    totalRows,
    validRowCount,
    invalidRowCount: invalidRows.length,
    tests,
    newNodes,
    allPlannedNodes,
    newTestCount,
    updateTestCount,
    freeTestCount,
    paidTestCount,
    totalPartsEstimate,
    invalidRows,
  };
}

export async function commitExcelTestsPlanAsync(
  plan: ExcelTestsImportPlan,
  existingNodes: UpscTreeNode[],
  options: { isPublished?: boolean },
  onProgress?: ExcelImportProgress
): Promise<{
  createdNodes: number;
  savedTests: number;
  updatedTests: number;
  totalQuestions: number;
  totalParts: number;
}> {
  const isPublished = options.isPublished !== false;
  const totalOps = Math.max(1, 1 + plan.newNodes.length + plan.tests.length);
  let completed = 0;

  startSyncJob({
    id: 'csv_upload',
    label: 'Question Import',
    stage: 'Uploading Questions',
    total: totalOps,
    unit: 'items',
  });

  // 1. Ensure Test Series root board exists (never overwrites existing createdAt)
  onProgress?.({
    percent: 2,
    stage: 'Checking Test Series root...',
  });
  const hasBoard = existingNodes.some((n) => n.id === UPSC_BOARD_ID);
  if (!hasBoard) {
    await saveUpscBoardNode({
      title: 'Test Series',
      shortCode: 'TEST',
      description: 'Structured mock tests, sectional drills, and previous year papers.',
    });
  }
  completed++;

  // 2. Create missing hierarchy nodes in strict top-down order
  const levelOrder: Record<ExcelPlannedNode['level'], number> = {
    domain: 0,
    body: 1,
    exam: 2,
    section: 3,
  };
  const sortedNewNodes = [...plan.newNodes].sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);

  // Track sibling counts so new folders appear cleanly in order
  const siblingCountByParent = new Map<string, number>();
  for (const n of existingNodes) {
    siblingCountByParent.set(n.parentId, (siblingCountByParent.get(n.parentId) || 0) + 1);
  }

  for (const node of sortedNewNodes) {
    const nextOrder = (siblingCountByParent.get(node.parentId) || 0) + 1;
    siblingCountByParent.set(node.parentId, nextOrder);

    onProgress?.({
      percent: Math.round((completed / totalOps) * 100),
      stage: `Creating ${node.level}: ${node.title}`,
      detail: node.pathLabel,
    });

    if (node.level === 'section') {
      await saveUpscCategoryNode({
        id: node.id,
        parentId: node.parentId,
        title: node.title,
        categoryType: node.categoryType || inferCategoryType(node.title),
        description: `${node.title} — auto-created from Excel import.`,
        sortOrder: nextOrder,
        isPublished,
      });
    } else {
      await saveUpscExamNode({
        id: node.id,
        parentId: node.parentId,
        nodeType: node.level === 'domain' ? 'exam' : 'sub_exam',
        title: node.title,
        shortCode: makeShortCode(node.title),
        description: `${node.title} mock tests, sectional drills, and PYQs.`,
        positiveMarks: node.title.toLowerCase().includes('upsc') ? 2 : 1,
        negativeMarks: node.title.toLowerCase().includes('upsc') ? 0.66 : 0.25,
        sortOrder: nextOrder,
        isPublished,
      });
    }
    completed++;
  }

  // 3. Upsert every test group using chunked saves (deterministic IDs merge cleanly)
  const existingById = new Map(existingNodes.map((n) => [n.id, n]));
  let totalQuestions = 0;
  let totalParts = 0;
  let updatedTests = 0;
  let savedTests = 0;

  for (const test of plan.tests) {
    const prev = existingById.get(test.firestoreId);
    const nextOrder = prev?.sortOrder ?? (siblingCountByParent.get(test.sectionParentId) || 0) + 1;
    if (!prev) siblingCountByParent.set(test.sectionParentId, nextOrder);

    onProgress?.({
      percent: Math.round((completed / totalOps) * 100),
      stage: `${prev ? 'Updating' : 'Publishing'} ${test.testTitle}`,
      detail: `${test.questions.length} question${test.questions.length === 1 ? '' : 's'} · ${test.isFree ? 'Free' : 'Paid'}`,
    });
    updateSyncJob('csv_upload', {
      stage: `Uploading ${test.testTitle}`,
      completed,
      total: totalOps,
      unit: 'items',
      percent: Math.round((completed / totalOps) * 100),
    });

    try {
      const chunkResult = await saveUpscTestNodeChunked({
        id: test.firestoreId,
        parentId: test.sectionParentId,
        title: test.testTitle,
        description: `${test.testTitle} (${test.questions.length} questions).`,
        sectionTag: test.section,
        durationMinutes: test.durationMinutes,
        marksPerCorrect: test.marksPerCorrect,
        negativeMarks: test.negativeMarks,
        isFree: test.isFree,
        isPublished,
        sortOrder: nextOrder,
        questions: test.questions,
        existingCreatedAt: prev?.createdAt,
      });

      totalQuestions += chunkResult.totalQuestions;
      totalParts += chunkResult.totalParts;
      if (prev) updatedTests++;
      else savedTests++;
      completed++;
    } catch (err) {
      failSyncJob('csv_upload', err instanceof Error ? err.message : 'Question upload failed.', {
        partial: savedTests + updatedTests > 0,
        stage: `Failed on ${test.testTitle}`,
      });
      throw err;
    }
  }

  onProgress?.({
    percent: 100,
    stage: 'Excel import complete!',
    detail: `${savedTests} new, ${updatedTests} updated, ${totalQuestions.toLocaleString('en-IN')} questions`,
  });
  completeSyncJob('csv_upload', 'Sync Complete', totalOps, totalOps);

  return {
    createdNodes: sortedNewNodes.length,
    savedTests,
    updatedTests,
    totalQuestions,
    totalParts,
  };
}

export async function parseExcelWorkbookForActiveRecallAsync(
  files: File[],
  existingNodes: ActiveRecallTreeNode[],
  existingGames: ActiveRecallGame[],
  defaults?: { defaultIsFree?: boolean },
  onProgress?: ExcelImportProgress
): Promise<ExcelActiveRecallImportPlan> {
  if (!files || files.length === 0) {
    throw new Error('Please choose at least one Excel (.xlsx or .xls) file.');
  }

  const sheets: ExcelSheetSummary[] = [];
  const invalidRows: ExcelInvalidRow[] = [];
  const groupsMap = new Map<string, ExcelRecallSheetGroup>();

  const existingByParentAndTitle = new Map<string, ActiveRecallTreeNode>();
  const existingGamesById = new Map(existingGames.map((g) => [g.id, g]));
  for (const n of existingNodes) {
    existingByParentAndTitle.set(`${n.parentId}::${normalizeNameKey(n.title)}`, n);
  }

  const plannedByKey = new Map<string, ExcelPlannedNode>();
  const ensureRecallNode = (
    parentId: string,
    level: ExcelPlannedNode['level'],
    rawTitle: string,
    pathLabel: string
  ): string => {
    const title = ensureMinTitle(rawTitle, level === 'section' ? 'Revision Notes' : 'General');
    const lookupKey = `${parentId}::${normalizeNameKey(title)}`;
    const existingPlanned = plannedByKey.get(lookupKey);
    if (existingPlanned) return existingPlanned.id;

    const existingNode = existingByParentAndTitle.get(lookupKey);
    if (existingNode) {
      plannedByKey.set(lookupKey, {
        key: lookupKey,
        id: existingNode.id,
        parentId,
        level,
        title: existingNode.title,
        pathLabel,
        isNew: false,
      });
      return existingNode.id;
    }

    const prefix = level === 'domain' ? 'ar_ex' : level === 'section' ? 'ar_sec' : 'ar_sub';
    const id = makeDeterministicId(prefix, `${parentId}__${title}`);
    plannedByKey.set(lookupKey, {
      key: lookupKey,
      id,
      parentId,
      level,
      title,
      pathLabel,
      isNew: true,
    });
    return id;
  };

  let totalRows = 0;
  let validRowCount = 0;

  for (let fIdx = 0; fIdx < files.length; fIdx++) {
    const file = files[fIdx];
    ensureExcelExtension(file.name);
    onProgress?.({
      percent: Math.round((fIdx / Math.max(1, files.length)) * 20),
      stage: `Reading ${file.name}...`,
      detail: `File ${fIdx + 1} of ${files.length}`,
    });
    await yieldToUi();

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
    const { selectedSheet, ignoredSheets, matrix, headerIndex } = findBestImportSheet(workbook, true);

    if (matrix.length <= headerIndex + 1) {
      sheets.push({ fileName: file.name, selectedSheet, ignoredSheets, rowCount: 0 });
      continue;
    }

    const headerRow = matrix[headerIndex] || [];
    const colMap = buildColumnMap(headerRow);
    const extraMap = buildRecallExtraMap(headerRow);
    const dataRows = matrix.slice(headerIndex + 1);
    sheets.push({ fileName: file.name, selectedSheet, ignoredSheets, rowCount: dataRows.length });

    const fallbackSheetTitle = ensureMinTitle(
      file.name.replace(/\.(xlsx|xls)$/i, '').replace(/[_-]+/g, ' '),
      'Active Recall Sheet'
    );

    for (let i = 0; i < dataRows.length; i++) {
      const row = Array.isArray(dataRows[i]) ? dataRows[i] : [];
      if (!rowHasAnyContent(row)) continue;

      totalRows++;
      const excelRowNumber = headerIndex + 2 + i;

      const category = cleanText(getCell(row, colMap.category), 60) || 'Active Recall';
      const domain = cleanText(getCell(row, colMap.domain), 100) || 'General Exams';
      const body = cleanText(getCell(row, colMap.body), 100);
      const exam = cleanText(getCell(row, colMap.exam), 100);
      const section = cleanText(getCell(row, colMap.section), 100) || 'Recall Sheets';
      const rawTestId = cleanText(getCell(row, colMap.testId), 90);
      const rawTestTitle = cleanText(getCell(row, colMap.testTitle), 140);
      const rawIsFree = getCell(row, colMap.isFree);
      const topic = cleanText(getCell(row, colMap.topic), 80) || section;

      // Support BOTH exact MCQ schema AND native recall front/back columns
      const frontRaw =
        cleanText(getCell(row, extraMap.front), 600) || cleanText(getCell(row, colMap.prompt), 600);
      const optA = cleanText(getCell(row, colMap.optionA), 300);
      const optB = cleanText(getCell(row, colMap.optionB), 300);
      const optC = cleanText(getCell(row, colMap.optionC), 300);
      const optD = cleanText(getCell(row, colMap.optionD), 300);
      const opts = [optA, optB, optC, optD];
      const hasOptions = opts.some(Boolean);
      const parsedAnswer = parseStrictCorrectLetter(getCell(row, colMap.correctIndex));
      const explanation = cleanText(getCell(row, colMap.explanation), 900);
      const directBack = cleanText(getCell(row, extraMap.back), 900);

      let back = directBack;
      if (hasOptions && parsedAnswer) {
        const answerText = opts[parsedAnswer.index] || '';
        back = answerText
          ? `${parsedAnswer.letter}) ${answerText}${explanation ? ` — ${explanation}` : ''}`
          : explanation;
      } else if (!back && explanation) {
        back = explanation;
      }

      const hint =
        cleanText(getCell(row, extraMap.hint), 300) || cleanText(getCell(row, colMap.shortcutTip), 300);
      const tagsRaw = cleanText(getCell(row, extraMap.tags), 240);
      const preview = (frontRaw || back || rawTestTitle).slice(0, 72);

      if (!frontRaw || !back) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: !frontRaw ? 'Missing prompt / front text.' : 'Missing explanation / back answer.',
          preview,
        });
        continue;
      }

      if (hasOptions && !parsedAnswer) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid correctIndex "${String(getCell(row, colMap.correctIndex) ?? '').trim()}" — must be A, B, C, or D.`,
          preview,
        });
        continue;
      }

      const parsedFree = normalizeIsFree(rawIsFree);
      if (!parsedFree.recognized) {
        invalidRows.push({
          rowNumber: excelRowNumber,
          fileName: file.name,
          sheetName: selectedSheet,
          reason: `Invalid isFree "${String(rawIsFree ?? '').trim()}" — use Yes/No, True/False, or 1/0.`,
          preview,
        });
        continue;
      }

      const resolvedTestTitle = ensureMinTitle(rawTestTitle || fallbackSheetTitle, fallbackSheetTitle);
      const resolvedIsFree =
        colMap.isFree !== undefined && String(rawIsFree ?? '').trim() !== ''
          ? parsedFree.value
          : defaults?.defaultIsFree ?? true;

      const rootExamId = ensureRecallNode(ACTIVE_RECALL_ROOT_ID, 'domain', domain, `Active Recall > ${domain}`);
      let currentParentId = rootExamId;
      let pathParts = ['Active Recall', domain];

      if (body) {
        currentParentId = ensureRecallNode(
          currentParentId,
          'body',
          body,
          [...pathParts, body].join(' > ')
        );
        pathParts = [...pathParts, body];
      }
      if (exam && normalizeNameKey(exam) !== normalizeNameKey(body)) {
        currentParentId = ensureRecallNode(
          currentParentId,
          'exam',
          exam,
          [...pathParts, exam].join(' > ')
        );
        pathParts = [...pathParts, exam];
      }
      const folderParentId = ensureRecallNode(
        currentParentId,
        'section',
        section,
        [...pathParts, section].join(' > ')
      );
      const pathLabel = [...pathParts, section, resolvedTestTitle].join(' > ');

      const groupKey = rawTestId
        ? `tid:${rawTestId.trim().toLowerCase()}`
        : `path:${buildFallbackGroupKey(domain, body, exam, section, resolvedTestTitle)}`;

      let group = groupsMap.get(groupKey);
      if (!group) {
        const firestoreId = rawTestId
          ? makeDeterministicId('ar_sh', rawTestId)
          : makeDeterministicId(
              'ar_sh',
              buildFallbackGroupKey(domain, body, exam, section, resolvedTestTitle)
            );
        group = {
          groupKey,
          firestoreId,
          isUpdate: existingGamesById.has(firestoreId),
          domain,
          body,
          exam,
          section,
          category,
          folderParentId,
          rootExamId,
          rootExamTitle: domain,
          pathLabel,
          testId: rawTestId,
          testTitle: resolvedTestTitle,
          isFree: resolvedIsFree,
          cards: [],
          topics: [],
          notesSummary: [],
          sourceFiles: [file.name],
        };
        groupsMap.set(groupKey, group);
      } else {
        if (!group.sourceFiles.includes(file.name)) group.sourceFiles.push(file.name);
        if (colMap.isFree !== undefined && String(rawIsFree ?? '').trim() !== '' && !parsedFree.value) {
          group.isFree = false;
        }
      }

      if (topic && !group.topics.includes(topic)) group.topics.push(topic);
      if (group.notesSummary.length < 4) {
        const summaryBit = hint ? `${topic}: ${hint}` : `${topic}: ${frontRaw.slice(0, 80)}`;
        if (!group.notesSummary.includes(summaryBit)) group.notesSummary.push(summaryBit);
      }

      group.cards.push({
        id: `fc_${group.cards.length + 1}`,
        front: frontRaw.slice(0, 420),
        back: back.slice(0, 720),
        ...(hint ? { hint: hint.slice(0, 260) } : {}),
        tag: (tagsRaw.split(',')[0] || topic).trim().slice(0, 32),
      });
      validRowCount++;

      if (i > 0 && i % CHUNK_SIZE === 0) {
        onProgress?.({
          percent: Math.min(
            98,
            Math.round(20 + ((fIdx + i / Math.max(1, dataRows.length)) / Math.max(1, files.length)) * 78)
          ),
          stage: `Validating ${file.name}...`,
          detail: `${i.toLocaleString('en-IN')} / ${dataRows.length.toLocaleString('en-IN')} rows`,
        });
        await yieldToUi();
      }
    }
  }

  const allPlannedNodes = Array.from(plannedByKey.values());
  const newNodes = allPlannedNodes.filter((n) => n.isNew);
  const recallSheets = Array.from(groupsMap.values());
  const freeSheetCount = recallSheets.filter((s) => s.isFree).length;

  onProgress?.({
    percent: 100,
    stage: 'Ready to import',
    detail: `${validRowCount.toLocaleString('en-IN')} valid cards across ${recallSheets.length} sheet${recallSheets.length === 1 ? '' : 's'}`,
  });

  return {
    sheets,
    totalRows,
    validRowCount,
    invalidRowCount: invalidRows.length,
    recallSheets,
    newNodes,
    allPlannedNodes,
    newSheetCount: recallSheets.filter((s) => !s.isUpdate).length,
    updateSheetCount: recallSheets.filter((s) => s.isUpdate).length,
    freeSheetCount,
    paidSheetCount: recallSheets.length - freeSheetCount,
    invalidRows,
  };
}

export async function commitExcelActiveRecallPlanAsync(
  plan: ExcelActiveRecallImportPlan,
  existingNodes: ActiveRecallTreeNode[],
  existingGames: ActiveRecallGame[],
  options: { isPublished?: boolean },
  onProgress?: ExcelImportProgress
): Promise<{
  createdNodes: number;
  savedSheets: number;
  updatedSheets: number;
  totalCards: number;
}> {
  const isPublished = options.isPublished !== false;
  const totalOps = Math.max(1, plan.newNodes.length + plan.recallSheets.length);
  let completed = 0;

  const levelOrder: Record<ExcelPlannedNode['level'], number> = {
    domain: 0,
    body: 1,
    exam: 2,
    section: 3,
  };
  const sortedNewNodes = [...plan.newNodes].sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);

  const siblingCountByParent = new Map<string, number>();
  for (const n of existingNodes) {
    siblingCountByParent.set(n.parentId, (siblingCountByParent.get(n.parentId) || 0) + 1);
  }

  for (const node of sortedNewNodes) {
    const nextOrder = (siblingCountByParent.get(node.parentId) || 0) + 1;
    siblingCountByParent.set(node.parentId, nextOrder);
    onProgress?.({
      percent: Math.round((completed / totalOps) * 100),
      stage: `Creating folder: ${node.title}`,
      detail: node.pathLabel,
    });
    await saveActiveRecallTreeNode({
      id: node.id,
      parentId: node.parentId,
      nodeType: node.level === 'domain' ? 'exam' : node.level === 'section' ? 'section' : 'sub_exam',
      title: node.title,
      shortCode: makeShortCode(node.title),
      description: `${node.title} recall flashcards and study sheets.`,
      isPublished,
      sortOrder: nextOrder,
    });
    completed++;
  }

  const existingGamesById = new Map(existingGames.map((g) => [g.id, g]));
  let savedSheets = 0;
  let updatedSheets = 0;
  let totalCards = 0;

  for (const sheet of plan.recallSheets) {
    const prev = existingGamesById.get(sheet.firestoreId);
    const cardCount = sheet.cards.length;
    onProgress?.({
      percent: Math.round((completed / totalOps) * 100),
      stage: `${prev ? 'Updating' : 'Publishing'} ${sheet.testTitle}`,
      detail: `${cardCount} flashcard${cardCount === 1 ? '' : 's'} · ${sheet.isFree ? 'Free' : 'Paid'}`,
    });

    await saveActiveRecallGame({
      id: sheet.firestoreId,
      examId: sheet.rootExamId,
      examTitle: sheet.rootExamTitle,
      nodeId: sheet.folderParentId,
      nodePathLabel: sheet.pathLabel,
      subject: sheet.topics[0] || sheet.section,
      title: sheet.testTitle,
      description: `Interactive Active Recall sheet with ${cardCount} flashcard${cardCount === 1 ? '' : 's'}.`,
      notesSummary: sheet.notesSummary,
      gameType: 'flashcards',
      difficulty: prev?.difficulty || 'moderate',
      estimatedMinutes: Math.max(2, Math.min(45, Math.ceil(cardCount / 2))),
      isFree: sheet.isFree,
      isPublished,
      sortOrder: prev?.sortOrder ?? existingGames.length + savedSheets + 1,
      createdByBot: false,
      botPrompt: '',
      payloadJson: JSON.stringify({
        cards: sheet.cards,
        deckTitle: sheet.testTitle,
      }),
    });

    totalCards += cardCount;
    if (prev) updatedSheets++;
    else savedSheets++;
    completed++;
  }

  onProgress?.({
    percent: 100,
    stage: 'Active Recall Excel import complete!',
    detail: `${savedSheets} new, ${updatedSheets} updated, ${totalCards.toLocaleString('en-IN')} flashcards`,
  });

  return {
    createdNodes: sortedNewNodes.length,
    savedSheets,
    updatedSheets,
    totalCards,
  };
}

/**
 * Generates and downloads a real multi-sheet `.xlsx` sample template matching the exact
 * Score Vault bulk import schema (`Summary` guide tab + `Questions_Import` data tab).
 */
export function downloadSampleExcelTemplate(mode: 'tests' | 'active_recall' = 'tests'): void {
  const wb = XLSX.utils.book_new();

  const summaryRows = [
    ['Score Vault — Excel Bulk Import Guide'],
    [''],
    ['How to use this workbook:'],
    ['1. Fill your questions in the "Questions_Import" sheet (do not rename its headers).'],
    ['2. This "Summary" tab is automatically ignored during upload.'],
    ['3. Every missing folder in Test Series > domain > body > exam > section > testTitle is created automatically.'],
    ['4. Upload multiple Excel files (e.g., sbi_clerk.xlsx, ibps_po.xlsx) — they merge safely without wiping existing tests.'],
    ['5. Use a unique testId for each test so duplicate test names in different exams never collide.'],
    ['6. isFree / isVisible accept: Yes or No (blank isVisible = Yes, blank unlockDate = unlocked immediately).'],
    ['7. unlockDate format: YYYY-MM-DD (e.g. 2026-12-25). Future dates show as Coming Soon cards.'],
    ['8. durationMins defaults to 60; positiveMarks defaults to 1; negativeMarks defaults to 0.25.'],
    ['9. difficulty accepts Easy, Medium, or Hard. correctIndex MUST be A, B, C, or D.'],
    [''],
    ['Columns', EXCEL_IMPORT_COLUMNS.join(', ')],
  ];
  const summaryWs = XLSX.utils.aoa_to_sheet(summaryRows);
  summaryWs['!cols'] = [{ wch: 24 }, { wch: 110 }];
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');

  const sampleRows =
    mode === 'tests'
      ? [
          [...EXCEL_IMPORT_COLUMNS],
          [
            'Test Series', 'Banking', 'SBI', 'SBI Clerk', 'Full Mock Tests',
            'sbi_clerk_prelims_mock_01', 'SBI Clerk Prelims Mock 01',
            'Yes', 'Yes', '', 60, 1, 0.25, 'Medium', 'New',
            'Quantitative Aptitude',
            'A sum of Rs. 8,000 invested at 10% p.a. compounded annually amounts to how much after 2 years?',
            'Rs. 9,600', 'Rs. 9,680', 'Rs. 9,720', 'Rs. 9,800', 'B',
            'Effective 2-year CI rate at 10% is 10 + 10 + (10*10)/100 = 21%. Amount = 8000 x 1.21 = Rs. 9,680.',
            'Use successive % formula: a + b + (ab/100).',
          ],
          [
            'Test Series', 'Banking', 'IBPS', 'IBPS PO', 'Sectional Tests',
            'ibps_po_banking_sec_01', 'Banking Awareness Drill 01',
            'No', 'Yes', '2026-12-25', 45, 1, 0.25, 'Hard', 'Live',
            'Banking & RBI',
            'Which committee recommended the establishment of NABARD in India?',
            'Narasimham Committee', 'B. Sivaraman Committee', 'Rangarajan Committee', 'Urjit Patel Committee', 'B',
            'NABARD was established on 12 July 1982 based on the B. Sivaraman Committee (CRAFICARD).',
            'Sivaraman = Agriculture & Rural (NABARD 1982).',
          ],
          [
            'Test Series', 'UPSC', 'CSE', 'Prelims GS', 'PYQs',
            'upsc_cse_polity_pyq_01', 'UPSC Polity High-Yield PYQs',
            'No', 'No', '', 120, 2, 0.66, 'Hard', 'PYQ 2025',
            'Indian Polity',
            'Under which Article of the Indian Constitution is the Finance Commission constituted every 5 years?',
            'Article 265', 'Article 275', 'Article 280', 'Article 312', 'C',
            'Article 280 mandates the President to constitute a Finance Commission every five years.',
            '280 = Finance Commission tax sharing.',
          ],
        ]
      : [
          [...EXCEL_IMPORT_COLUMNS],
          [
            'Active Recall', 'Banking', 'RBI', 'RBI Grade B', 'Monetary Policy Cards',
            'rbi_policy_recall_01', 'RBI Policy Tools Recall Sheet',
            'Yes', 'Yes', '', 10, 1, 0, 'Easy', 'New',
            'Monetary Policy',
            'What is the Repo Rate in Indian banking?',
            'Long-term bond yield',
            'Rate at which RBI lends short-term funds to banks against G-Secs',
            'Rate banks charge depositors',
            'Cash kept with RBI at 0%',
            'B',
            'Repo (Repurchase Agreement) rate is RBI’s main policy rate for short-term liquidity.',
            'Higher Repo = Costlier loans = Lower inflation.',
          ],
        ];

  const dataWs = XLSX.utils.aoa_to_sheet(sampleRows);
  dataWs['!cols'] = EXCEL_IMPORT_COLUMNS.map((col) => ({
    wch:
      col === 'prompt' || col === 'explanation'
        ? 44
        : col === 'shortcutTip'
          ? 32
          : col === 'testId' || col === 'testTitle'
            ? 26
            : 15,
  }));
  XLSX.utils.book_append_sheet(wb, dataWs, 'Questions_Import');

  const filename =
    mode === 'tests'
      ? 'score_vault_questions_import_template.xlsx'
      : 'score_vault_active_recall_import_template.xlsx';
  XLSX.writeFile(wb, filename);
}
