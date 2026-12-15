import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Code2,
  Download,
  FileSpreadsheet,
  FileText,
  PenLine,
  Plus,
  Save,
  Sparkles,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import { auth } from '../../lib/firebase';
import {
  deduplicateUpscQuestions,
  parseDelimitedQuestionsAsync,
  parseJsonQuestionsAsync,
  parseSmartTextQuestionsAsync,
  SAMPLE_QUESTIONS_CSV,
  SAMPLE_QUESTIONS_JSON,
  SAMPLE_SMART_TEXT,
  SAMPLE_SPREADSHEET_TSV,
  type ParseDiagnosticsRow,
} from '../../lib/questionParsers';
import {
  saveUpscCategoryNode,
  saveUpscExamNode,
  saveUpscTestNode,
  UPSC_BOARD_ID,
} from '../../lib/upscTreeService';
import type { QuestionType, UpscCategoryType, UpscTreeNode, UpscTreeQuestion } from '../../types/platform';
import {
  appendOperationStep,
  createStartOperation,
  IDLE_OPERATION,
  QuestionProgressMonitor,
  type LiveOperationState,
} from './QuestionProgressMonitor';

interface AdminQuestionStudioTabProps {
  upscNodes: UpscTreeNode[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type CreationMethodId = 'ai' | 'csv' | 'json' | 'smart_text' | 'sheets' | 'manual';

interface CreationMethodDef {
  id: CreationMethodId;
  label: string;
  subtitle: string;
  icon: typeof Sparkles;
}

const CREATION_METHODS: CreationMethodDef[] = [
  { id: 'ai', label: 'AI Generator', subtitle: 'Parallel Gemini MCQs', icon: Sparkles },
  { id: 'csv', label: 'CSV Upload', subtitle: 'Bulk .csv file import', icon: FileSpreadsheet },
  { id: 'json', label: 'JSON Import', subtitle: 'Structured .json data', icon: Code2 },
  { id: 'smart_text', label: 'Paste Text / PDF', subtitle: 'Auto-extract raw Q&A', icon: FileText },
  { id: 'sheets', label: 'Excel / Sheets', subtitle: 'Paste spreadsheet cells', icon: Table2 },
  { id: 'manual', label: 'Manual Builder', subtitle: 'Craft single questions', icon: PenLine },
];

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

const QUICK_EXAMS = [
  { id: 'preset_sbi_clerk', label: 'SBI Clerk', shortCode: 'SBIC', pos: 1, neg: 0.25 },
  { id: 'preset_ibps_clerk', label: 'IBPS Clerk', shortCode: 'IBPSC', pos: 1, neg: 0.25 },
  { id: 'preset_sbi_po', label: 'SBI PO', shortCode: 'SBIPO', pos: 1, neg: 0.25 },
  { id: 'preset_ibps_po', label: 'IBPS PO', shortCode: 'IBPSPO', pos: 1, neg: 0.25 },
  { id: 'preset_upsc_cse', label: 'UPSC CSE', shortCode: 'UPSC', pos: 2, neg: 0.66 },
];

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const yieldStep = () => new Promise<void>((resolve) => setTimeout(resolve, 60));

export function AdminQuestionStudioTab({ upscNodes, onNotify }: AdminQuestionStudioTabProps) {
  const [activeMethod, setActiveMethod] = useState<CreationMethodId>('ai');

  // Destination configuration (append to existing test OR create new test)
  const [destinationMode, setDestinationMode] = useState<'existing' | 'new'>('existing');

  const nodeMap = useMemo(() => {
    const map = new Map<string, UpscTreeNode>();
    upscNodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [upscNodes]);

  const examNodes = useMemo(
    () =>
      upscNodes
        .filter((n) => n.nodeType === 'exam' || n.nodeType === 'sub_exam')
        .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)),
    [upscNodes]
  );

  const testOptions = useMemo(() => {
    return upscNodes
      .filter((n) => n.nodeType === 'test')
      .map((t) => {
        const cat = nodeMap.get(t.parentId);
        const exam = cat ? nodeMap.get(cat.parentId) : undefined;
        return {
          node: t,
          examTitle: exam?.title || 'Exam',
          categoryTitle: cat?.title || 'Tests',
          questionCount: Array.isArray(t.questions) ? t.questions.length : 0,
        };
      })
      .sort((a, b) => a.examTitle.localeCompare(b.examTitle) || a.node.title.localeCompare(b.node.title));
  }, [upscNodes, nodeMap]);

  const [selectedTestId, setSelectedTestId] = useState<string>(() => testOptions[0]?.node.id || '');
  const resolvedSelectedTestId = useMemo(() => {
    if (selectedTestId && testOptions.some((t) => t.node.id === selectedTestId)) {
      return selectedTestId;
    }
    return testOptions[0]?.node.id || '';
  }, [selectedTestId, testOptions]);

  const selectedTestNode = useMemo(
    () => testOptions.find((t) => t.node.id === resolvedSelectedTestId)?.node ?? null,
    [testOptions, resolvedSelectedTestId]
  );

  // New Test inline fields
  const [newExamKey, setNewExamKey] = useState<string>(
    () => examNodes[0]?.id || QUICK_EXAMS[0].id
  );
  const [newCategoryType, setNewCategoryType] = useState<UpscCategoryType>('full');
  const [newTestTitle, setNewTestTitle] = useState<string>('');
  const [newDuration, setNewDuration] = useState<number>(60);
  const [newMarksPos, setNewMarksPos] = useState<number>(1);
  const [newMarksNeg, setNewMarksNeg] = useState<number>(0.25);
  const [newIsFree, setNewIsFree] = useState<boolean>(false);
  const [newPublishImmediately, setNewPublishImmediately] = useState<boolean>(false);

  // Per-method dedicated Live Progress States (so every creation option tracks its own happenings)
  const [ops, setOps] = useState<Record<CreationMethodId, LiveOperationState>>({
    ai: IDLE_OPERATION,
    csv: IDLE_OPERATION,
    json: IDLE_OPERATION,
    smart_text: IDLE_OPERATION,
    sheets: IDLE_OPERATION,
    manual: IDLE_OPERATION,
  });
  const [saveOp, setSaveOp] = useState<LiveOperationState>(IDLE_OPERATION);

  const setMethodOp = (
    method: CreationMethodId,
    updater: (prev: LiveOperationState) => LiveOperationState
  ) => {
    setOps((prev) => ({ ...prev, [method]: updater(prev[method]) }));
  };

  // Shared Staged Question Queue (review & edit before committing to Firestore)
  const [stagedQuestions, setStagedQuestions] = useState<
    Array<UpscTreeQuestion & { _sourceMethod: CreationMethodId }>
  >([]);
  const [expandedEditIdx, setExpandedEditIdx] = useState<number | null>(null);

  // 1. AI Generator state
  const [aiExamLabel, setAiExamLabel] = useState<string>('SBI Clerk');
  const [aiSection, setAiSection] = useState<string>('Quantitative Aptitude');
  const [aiTopicFocus, setAiTopicFocus] = useState<string>('');
  const [aiDifficulty, setAiDifficulty] = useState<'easy' | 'moderate' | 'hard' | 'exam_exact'>('exam_exact');
  const [aiCount, setAiCount] = useState<number>(15);
  const [aiReferenceNotes, setAiReferenceNotes] = useState<string>('');
  const aiCancelRef = useRef(false);
  const aiAbortRef = useRef<AbortController | null>(null);

  // 2. CSV state
  const [csvText, setCsvText] = useState<string>('');
  const [csvFileName, setCsvFileName] = useState<string>('');
  const [csvDragging, setCsvDragging] = useState<boolean>(false);
  const [csvDiagnostics, setCsvDiagnostics] = useState<ParseDiagnosticsRow[]>([]);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  // 3. JSON state
  const [jsonText, setJsonText] = useState<string>('');
  const [jsonFileName, setJsonFileName] = useState<string>('');
  const [jsonDiagnostics, setJsonDiagnostics] = useState<ParseDiagnosticsRow[]>([]);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);

  // 4. Smart Text Paste state
  const [smartText, setSmartText] = useState<string>('');
  const [smartDefaultTopic, setSmartDefaultTopic] = useState<string>('General Awareness');
  const [smartDiagnostics, setSmartDiagnostics] = useState<ParseDiagnosticsRow[]>([]);
  const smartFileInputRef = useRef<HTMLInputElement | null>(null);

  // 5. Excel / Sheets Paste state
  const [sheetsText, setSheetsText] = useState<string>('');
  const [sheetsDefaultTopic, setSheetsDefaultTopic] = useState<string>('Quantitative Aptitude');
  const [sheetsDiagnostics, setSheetsDiagnostics] = useState<ParseDiagnosticsRow[]>([]);

  // 6. Manual Builder state
  const [manualType, setManualType] = useState<QuestionType>('single_mcq');
  const [manualTopic, setManualTopic] = useState<string>('Banking Awareness');
  const [manualDifficulty, setManualDifficulty] = useState<'easy' | 'moderate' | 'hard'>('moderate');
  const [manualStatements, setManualStatements] = useState<string>('');
  const [manualPrompt, setManualPrompt] = useState<string>('');
  const [manualOptions, setManualOptions] = useState<[string, string, string, string]>(['', '', '', '']);
  const [manualCorrectIndex, setManualCorrectIndex] = useState<number>(0);
  const [manualExplanation, setManualExplanation] = useState<string>('');
  const [manualShortcutTip, setManualShortcutTip] = useState<string>('');

  const stageIncomingQuestions = (
    incoming: UpscTreeQuestion[],
    method: CreationMethodId
  ): { added: number; duplicates: number } => {
    const existingPrompts = [
      ...stagedQuestions,
      ...(destinationMode === 'existing' && selectedTestNode?.questions ? selectedTestNode.questions : []),
    ];
    const { unique, duplicateCount } = deduplicateUpscQuestions(incoming, existingPrompts);
    if (unique.length > 0) {
      setStagedQuestions((prev) => [
        ...prev,
        ...unique.map((q) => ({ ...q, _sourceMethod: method })),
      ]);
    }
    return { added: unique.length, duplicates: duplicateCount };
  };

  // -------------------------------------------------------------------------
  // OPTION 1: AI GENERATOR (Parallel Batches + Live Step-by-Step Progress Bar)
  // -------------------------------------------------------------------------
  const handleRunAiGenerator = async () => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      onNotify('Admin session expired. Please sign in again.', 'error');
      return;
    }

    const totalRequested = Math.max(1, Math.min(50, Math.floor(aiCount) || 10));
    const chunkSize = 10;
    const batchCounts: number[] = [];
    let rem = totalRequested;
    while (rem > 0) {
      const c = Math.min(chunkSize, rem);
      batchCounts.push(c);
      rem -= c;
    }

    aiCancelRef.current = false;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    const sectionLabel = aiTopicFocus.trim()
      ? `${aiSection} — ${aiTopicFocus.trim()}`
      : aiSection;

    setMethodOp('ai', () =>
      createStartOperation(
        `AI Question Generator (${totalRequested} Qs)`,
        'Authenticated admin session & prepared prompt payload',
        `${aiExamLabel} · ${sectionLabel}`
      )
    );

    const resultsByIdx: UpscTreeQuestion[][] = Array.from({ length: batchCounts.length }, () => []);
    let completedBatches = 0;
    let receivedCount = 0;
    let nextIdx = 0;
    const workerCount = Math.min(3, batchCounts.length);

    setMethodOp('ai', (prev) =>
      appendOperationStep(
        prev,
        18,
        batchCounts.length > 1
          ? `Dispatching ${batchCounts.length} fast parallel Gemini batches (${workerCount}× speed)`
          : `Requesting ${totalRequested} structured MCQs from Gemini`,
        `Difficulty: ${aiDifficulty.replace('_', ' ')}`
      )
    );

    try {
      const runWorker = async () => {
        while (true) {
          if (aiCancelRef.current) return;
          const idx = nextIdx;
          if (idx >= batchCounts.length) return;
          nextIdx += 1;
          const countNow = batchCounts[idx];

          let data: {
            error?: string;
            questions?: UpscTreeQuestion[];
          } = {};
          let lastStatus = 0;
          let succeeded = false;

          for (let attempt = 0; attempt < 2; attempt++) {
            let resp: Response;
            try {
              resp = await fetch('/api/admin/auto-batch-generate-test', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                signal: controller.signal,
                body: JSON.stringify({
                  examName: aiExamLabel.trim() || 'SBI Clerk',
                  mode: aiReferenceNotes.trim() ? 'pyq' : 'sectional',
                  section: sectionLabel,
                  allSections: [sectionLabel],
                  difficulty: aiDifficulty,
                  questionCount: countNow,
                  chunkIndex: idx,
                  includeMeta: false,
                  marksPerCorrect: newMarksPos,
                  negativeMarks: newMarksNeg,
                  testIndex: 1,
                  totalTests: 1,
                  pyqSourceText: aiReferenceNotes.trim(),
                }),
              });
            } catch (err) {
              if (aiCancelRef.current || (err instanceof DOMException && err.name === 'AbortError')) {
                return;
              }
              if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 700));
                continue;
              }
              throw err;
            }

            lastStatus = resp.status;
            data = (await resp.json().catch(() => ({}))) as typeof data;
            if (resp.ok) {
              succeeded = true;
              break;
            }
            if (attempt === 0 && (resp.status === 502 || resp.status === 503 || resp.status === 504)) {
              await new Promise((r) => setTimeout(r, 800));
              continue;
            }
            break;
          }

          if (!succeeded) {
            throw new Error(data.error || `AI request failed (HTTP ${lastStatus || 503}).`);
          }

          const batchQs = Array.isArray(data.questions) ? data.questions : [];
          resultsByIdx[idx] = batchQs;
          completedBatches += 1;
          receivedCount += batchQs.length;

          const pct = Math.min(82, 22 + Math.round((completedBatches / batchCounts.length) * 60));
          setMethodOp('ai', (prev) =>
            appendOperationStep(
              prev,
              pct,
              `Batch ${completedBatches} of ${batchCounts.length} received`,
              `Parsed ${receivedCount} structured question${receivedCount === 1 ? '' : 's'} with solutions`
            )
          );
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

      const combined = resultsByIdx.flat();
      if (aiCancelRef.current) {
        const { added } = stageIncomingQuestions(combined, 'ai');
        setMethodOp('ai', (prev) =>
          appendOperationStep(
            prev,
            prev.percent,
            'Stopped by admin',
            added > 0 ? `Kept ${added} completed question(s) in staging queue` : 'No questions staged',
            'cancelled'
          )
        );
        return;
      }

      if (combined.length === 0) {
        throw new Error('Gemini returned 0 valid questions. Try narrowing the topic and retry.');
      }

      setMethodOp('ai', (prev) =>
        appendOperationStep(prev, 90, 'Validating options & deduplicating against queue', `${combined.length} questions checked`)
      );
      await yieldStep();

      const { added, duplicates } = stageIncomingQuestions(combined, 'ai');
      setMethodOp('ai', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Added ${added} AI question${added === 1 ? '' : 's'} to Review Queue`,
          duplicates > 0
            ? `${duplicates} duplicate prompt(s) filtered · Ready to Save to Test`
            : 'All questions validated and ready to save',
          'success'
        )
      );
      onNotify(`Generated ${added} AI question${added === 1 ? '' : 's'} into the Review Queue.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI generation failed.';
      setMethodOp('ai', (prev) =>
        appendOperationStep(prev, prev.percent, 'AI generation failed', msg, 'error')
      );
      onNotify(msg, 'error');
    } finally {
      aiAbortRef.current = null;
    }
  };

  // -------------------------------------------------------------------------
  // OPTION 2: CSV FILE UPLOAD (Drag & Drop + Live Parsing Bar)
  // -------------------------------------------------------------------------
  const processCsvContent = async (raw: string, fileLabel: string) => {
    setCsvDiagnostics([]);
    setMethodOp('csv', () =>
      createStartOperation(
        `CSV Importer (${fileLabel})`,
        'Starting CSV parser',
        `${(raw.length / 1024).toFixed(1)} KB payload`
      )
    );

    try {
      const result = await parseDelimitedQuestionsAsync(raw, {
        defaultTopic: selectedTestNode?.sectionTag || 'General Studies',
        sourceLabel: 'CSV',
        onProgress: (pct, label, detail) => {
          setMethodOp('csv', (prev) => appendOperationStep(prev, Math.min(92, pct), label, detail));
        },
      });

      setCsvDiagnostics(result.diagnostics);
      const { added, duplicates } = stageIncomingQuestions(result.questions, 'csv');

      setMethodOp('csv', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Staged ${added} CSV question${added === 1 ? '' : 's'} into Review Queue`,
          [
            result.skippedCount > 0 ? `${result.skippedCount} skipped` : null,
            duplicates > 0 ? `${duplicates} duplicate(s) filtered` : null,
            'Review below and click Save to Test',
          ]
            .filter(Boolean)
            .join(' · '),
          'success'
        )
      );
      onNotify(`Parsed ${added} question${added === 1 ? '' : 's'} from ${fileLabel}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not parse CSV file.';
      setMethodOp('csv', (prev) =>
        appendOperationStep(prev, prev.percent, 'CSV parsing failed', msg, 'error')
      );
      onNotify(msg, 'error');
    }
  };

  const handleCsvFileSelected = async (file: File | null) => {
    if (!file) return;
    setCsvFileName(file.name);
    setMethodOp('csv', () =>
      createStartOperation(
        `CSV Upload (${file.name})`,
        `Reading local file "${file.name}"`,
        `${(file.size / 1024).toFixed(1)} KB`
      )
    );
    try {
      const text = await file.text();
      setCsvText(text);
      await processCsvContent(text, file.name);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to read CSV file.';
      setMethodOp('csv', (prev) => appendOperationStep(prev, 20, 'File read error', msg, 'error'));
      onNotify(msg, 'error');
    } finally {
      if (csvFileInputRef.current) csvFileInputRef.current.value = '';
    }
  };

  // -------------------------------------------------------------------------
  // OPTION 3: JSON IMPORT (File or Paste + Live Parsing Bar)
  // -------------------------------------------------------------------------
  const processJsonContent = async (raw: string, label: string) => {
    setJsonDiagnostics([]);
    setMethodOp('json', () =>
      createStartOperation(`JSON Importer (${label})`, 'Validating JSON syntax', `${(raw.length / 1024).toFixed(1)} KB`)
    );

    try {
      const result = await parseJsonQuestionsAsync(raw, {
        defaultTopic: selectedTestNode?.sectionTag || 'General Studies',
        onProgress: (pct, stepLabel, detail) => {
          setMethodOp('json', (prev) => appendOperationStep(prev, Math.min(92, pct), stepLabel, detail));
        },
      });
      setJsonDiagnostics(result.diagnostics);
      const { added, duplicates } = stageIncomingQuestions(result.questions, 'json');
      setMethodOp('json', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Staged ${added} JSON question${added === 1 ? '' : 's'} into Review Queue`,
          duplicates > 0
            ? `${duplicates} duplicate(s) filtered · Ready to Save`
            : `${result.skippedCount} skipped · Ready to Save`,
          'success'
        )
      );
      onNotify(`Imported ${added} question${added === 1 ? '' : 's'} from JSON.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'JSON import failed.';
      setMethodOp('json', (prev) => appendOperationStep(prev, prev.percent, 'JSON import failed', msg, 'error'));
      onNotify(msg, 'error');
    }
  };

  const handleJsonFileSelected = async (file: File | null) => {
    if (!file) return;
    setJsonFileName(file.name);
    try {
      const text = await file.text();
      setJsonText(text);
      await processJsonContent(text, file.name);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to read JSON file.', 'error');
    } finally {
      if (jsonFileInputRef.current) jsonFileInputRef.current.value = '';
    }
  };

  // -------------------------------------------------------------------------
  // OPTION 4: SMART TEXT / PDF PASTE PARSER (Live Extraction Bar)
  // -------------------------------------------------------------------------
  const handleParseSmartText = async (rawOverride?: string, label = 'Pasted Text') => {
    const content = rawOverride ?? smartText;
    setSmartDiagnostics([]);
    setMethodOp('smart_text', () =>
      createStartOperation(`Text Extractor (${label})`, 'Analyzing document structure', `${content.length.toLocaleString()} chars`)
    );
    try {
      const result = await parseSmartTextQuestionsAsync(content, {
        defaultTopic: smartDefaultTopic.trim() || 'General Studies',
        onProgress: (pct, stepLabel, detail) => {
          setMethodOp('smart_text', (prev) => appendOperationStep(prev, Math.min(92, pct), stepLabel, detail));
        },
      });
      setSmartDiagnostics(result.diagnostics);
      const { added, duplicates } = stageIncomingQuestions(result.questions, 'smart_text');
      setMethodOp('smart_text', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Extracted ${added} MCQ${added === 1 ? '' : 's'} into Review Queue`,
          [
            result.skippedCount > 0 ? `${result.skippedCount} block(s) skipped` : null,
            duplicates > 0 ? `${duplicates} duplicate(s) filtered` : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'Ready to Save to Test',
          'success'
        )
      );
      onNotify(`Extracted ${added} MCQ${added === 1 ? '' : 's'} from text.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Text extraction failed.';
      setMethodOp('smart_text', (prev) =>
        appendOperationStep(prev, prev.percent, 'Text extraction failed', msg, 'error')
      );
      onNotify(msg, 'error');
    }
  };

  const handleSmartTextFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setSmartText(text);
      await handleParseSmartText(text, file.name);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to read text file.', 'error');
    } finally {
      if (smartFileInputRef.current) smartFileInputRef.current.value = '';
    }
  };

  // -------------------------------------------------------------------------
  // OPTION 5: EXCEL / GOOGLE SHEETS PASTE (TSV Live Grid Bar)
  // -------------------------------------------------------------------------
  const handleParseSheets = async (rawOverride?: string) => {
    const content = rawOverride ?? sheetsText;
    setSheetsDiagnostics([]);
    setMethodOp('sheets', () =>
      createStartOperation('Excel / Sheets Importer', 'Reading pasted spreadsheet grid', `${content.length.toLocaleString()} chars`)
    );
    try {
      const result = await parseDelimitedQuestionsAsync(content, {
        defaultTopic: sheetsDefaultTopic.trim() || 'General Studies',
        sourceLabel: 'Spreadsheet',
        onProgress: (pct, stepLabel, detail) => {
          setMethodOp('sheets', (prev) => appendOperationStep(prev, Math.min(92, pct), stepLabel, detail));
        },
      });
      setSheetsDiagnostics(result.diagnostics);
      const { added, duplicates } = stageIncomingQuestions(result.questions, 'sheets');
      setMethodOp('sheets', (prev) =>
        appendOperationStep(
          prev,
          100,
          `Imported ${added} spreadsheet row${added === 1 ? '' : 's'} into Review Queue`,
          [
            result.skippedCount > 0 ? `${result.skippedCount} incomplete row(s) skipped` : null,
            duplicates > 0 ? `${duplicates} duplicate(s) filtered` : null,
          ]
            .filter(Boolean)
            .join(' · ') || 'Ready to Save to Test',
          'success'
        )
      );
      onNotify(`Parsed ${added} question${added === 1 ? '' : 's'} from spreadsheet cells.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Spreadsheet parsing failed.';
      setMethodOp('sheets', (prev) =>
        appendOperationStep(prev, prev.percent, 'Spreadsheet parse failed', msg, 'error')
      );
      onNotify(msg, 'error');
    }
  };

  // -------------------------------------------------------------------------
  // OPTION 6: MANUAL BUILDER (Readiness Meter + Live Stage Progress Bar)
  // -------------------------------------------------------------------------
  const manualReadiness = useMemo(() => {
    let score = 0;
    if (manualTopic.trim().length >= 2) score += 15;
    if (manualPrompt.trim().length >= 5) score += 25;
    const filledOpts = manualOptions.filter((o) => o.trim().length > 0).length;
    score += filledOpts * 10; // up to 40
    if (manualExplanation.trim().length >= 5) score += 20;
    return Math.min(100, score);
  }, [manualTopic, manualPrompt, manualOptions, manualExplanation]);

  const handleAddManualQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setMethodOp('manual', () =>
      createStartOperation('Manual Question Builder', 'Validating question fields', manualTopic || 'General')
    );
    await yieldStep();

    if (manualPrompt.trim().length < 5) {
      setMethodOp('manual', (prev) =>
        appendOperationStep(prev, 25, 'Validation blocked', 'Question prompt must be at least 5 characters.', 'error')
      );
      onNotify('Question prompt must be at least 5 characters.', 'error');
      return;
    }
    if (manualOptions.some((o) => o.trim().length === 0)) {
      setMethodOp('manual', (prev) =>
        appendOperationStep(prev, 45, 'Validation blocked', 'Please fill in all 4 options (A–D).', 'error')
      );
      onNotify('Please fill in all 4 options (A–D).', 'error');
      return;
    }

    setMethodOp('manual', (prev) =>
      appendOperationStep(prev, 68, 'Checking duplicates & formatting statements', `Correct Answer: Option ${OPTION_LETTERS[manualCorrectIndex]}`)
    );
    await yieldStep();

    const parsedStatements = manualStatements
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const nextQ: UpscTreeQuestion = {
      id: `manual_${Date.now().toString(36)}`,
      questionType: manualType,
      topic: manualTopic.trim() || 'General Studies',
      ...(parsedStatements.length > 0 ? { statements: parsedStatements } : {}),
      prompt: manualPrompt.trim(),
      options: [
        manualOptions[0].trim(),
        manualOptions[1].trim(),
        manualOptions[2].trim(),
        manualOptions[3].trim(),
      ],
      correctIndex: manualCorrectIndex,
      explanation: manualExplanation.trim() || 'Verified answer explanation.',
      ...(manualShortcutTip.trim() ? { shortcutTip: manualShortcutTip.trim() } : {}),
      difficulty: manualDifficulty,
    };

    const { added, duplicates } = stageIncomingQuestions([nextQ], 'manual');
    if (added === 0 && duplicates > 0) {
      setMethodOp('manual', (prev) =>
        appendOperationStep(prev, 85, 'Duplicate detected', 'An identical question already exists in this test or queue.', 'error')
      );
      onNotify('This exact question is already in the queue or destination test.', 'error');
      return;
    }

    setManualPrompt('');
    setManualStatements('');
    setManualOptions(['', '', '', '']);
    setManualExplanation('');
    setManualShortcutTip('');

    setMethodOp('manual', (prev) =>
      appendOperationStep(
        prev,
        100,
        'Question added to Review Queue',
        `Option ${OPTION_LETTERS[manualCorrectIndex]} marked correct · Form reset for next question`,
        'success'
      )
    );
    onNotify('Manual question added to the Review Queue.');
  };

  // -------------------------------------------------------------------------
  // UNIFIED FIRESTORE COMMIT (Dedicated Save Loading Bar)
  // -------------------------------------------------------------------------
  const handleSaveQueueToFirestore = async () => {
    if (stagedQuestions.length === 0) {
      onNotify('Add at least 1 question using any option above before saving.', 'error');
      return;
    }

    if (destinationMode === 'existing' && !selectedTestNode) {
      onNotify('Select a destination test or switch to Create New Test.', 'error');
      return;
    }

    if (destinationMode === 'new' && newTestTitle.trim().length < 3) {
      onNotify('Enter a title for the new test (min 3 characters).', 'error');
      return;
    }

    const cleanIncoming: UpscTreeQuestion[] = stagedQuestions.map(
      ({ _sourceMethod: _ignored, ...q }) => q
    );

    setSaveOp(
      createStartOperation(
        `Saving ${cleanIncoming.length} Question${cleanIncoming.length === 1 ? '' : 's'} to Firestore`,
        'Verifying destination test & admin permissions',
        destinationMode === 'existing' ? selectedTestNode?.title : newTestTitle.trim()
      )
    );
    await yieldStep();

    try {
      if (destinationMode === 'existing' && selectedTestNode) {
        const existingQs = Array.isArray(selectedTestNode.questions)
          ? selectedTestNode.questions
          : [];

        setSaveOp((prev) =>
          appendOperationStep(
            prev,
            35,
            'Deduplicating against existing test questions',
            `${existingQs.length} existing + ${cleanIncoming.length} incoming`
          )
        );
        await yieldStep();

        const { unique, duplicateCount } = deduplicateUpscQuestions(cleanIncoming, existingQs);
        const merged = [...existingQs, ...unique].slice(0, 150);

        setSaveOp((prev) =>
          appendOperationStep(
            prev,
            72,
            `Writing ${merged.length} questions to Firestore`,
            `Updating "${selectedTestNode.title}"`
          )
        );

        await saveUpscTestNode({
          id: selectedTestNode.id,
          parentId: selectedTestNode.parentId,
          title: selectedTestNode.title,
          description: selectedTestNode.description || `${selectedTestNode.title} practice test`,
          sectionTag: selectedTestNode.sectionTag,
          testStage: selectedTestNode.testStage || 'prelims_mcq',
          isLiveWindow: selectedTestNode.isLiveWindow,
          liveWindow: selectedTestNode.liveWindow,
          durationMinutes: selectedTestNode.durationMinutes || 60,
          marksPerCorrect: selectedTestNode.marksPerCorrect || 1,
          negativeMarks: selectedTestNode.negativeMarks ?? 0.25,
          isFree: Boolean(selectedTestNode.isFree),
          singlePriceINR: selectedTestNode.singlePriceINR,
          isPublished: selectedTestNode.isPublished !== false,
          sortOrder: selectedTestNode.sortOrder,
          questions: merged,
          mainsPrompts: selectedTestNode.mainsPrompts,
          existingCreatedAt: selectedTestNode.createdAt,
        });

        setStagedQuestions([]);
        setExpandedEditIdx(null);
        setSaveOp((prev) =>
          appendOperationStep(
            prev,
            100,
            `Saved ${unique.length} new question${unique.length === 1 ? '' : 's'} to "${selectedTestNode.title}"`,
            duplicateCount > 0
              ? `Test now has ${merged.length} total questions (${duplicateCount} duplicates skipped)`
              : `Test now has ${merged.length} total questions synced live`,
            'success'
          )
        );
        onNotify(`Saved ${unique.length} question(s) into "${selectedTestNode.title}".`);
      } else {
        // Create New Test Mode
        setSaveOp((prev) =>
          appendOperationStep(prev, 28, 'Resolving Exam & Category folder in Exam Tree')
        );
        const existingExam = examNodes.find((n) => n.id === newExamKey);
        let resolvedExamId = existingExam?.id || '';
        let resolvedExamTitle = existingExam?.title || '';

        if (!resolvedExamId) {
          const preset = QUICK_EXAMS.find((p) => p.id === newExamKey) || QUICK_EXAMS[0];
          const byTitle = examNodes.find(
            (n) => n.title.toLowerCase() === preset.label.toLowerCase()
          );
          if (byTitle) {
            resolvedExamId = byTitle.id;
            resolvedExamTitle = byTitle.title;
          } else {
            resolvedExamId = await saveUpscExamNode({
              parentId: UPSC_BOARD_ID,
              nodeType: 'exam',
              title: preset.label,
              shortCode: preset.shortCode,
              description: `${preset.label} mock tests and practice sets.`,
              positiveMarks: preset.pos,
              negativeMarks: preset.neg,
              isPublished: true,
            });
            resolvedExamTitle = preset.label;
          }
        }

        let categoryId = upscNodes.find(
          (n) =>
            n.nodeType === 'category' &&
            n.parentId === resolvedExamId &&
            n.categoryType === newCategoryType
        )?.id;

        if (!categoryId) {
          const catTitle =
            newCategoryType === 'full'
              ? 'Full-Length Mock Tests'
              : newCategoryType === 'sectional'
              ? 'Sectional Tests'
              : 'Previous Year Papers (PYQ)';
          categoryId = await saveUpscCategoryNode({
            parentId: resolvedExamId,
            title: catTitle,
            categoryType: newCategoryType,
            description: `${catTitle} for ${resolvedExamTitle}.`,
            isPublished: true,
          });
        }

        setSaveOp((prev) =>
          appendOperationStep(
            prev,
            68,
            `Creating test document with ${cleanIncoming.length} questions`,
            newPublishImmediately ? 'Status: Published Live' : 'Status: Saved as Draft'
          )
        );

        const createdId = await saveUpscTestNode({
          parentId: categoryId,
          title: newTestTitle.trim(),
          description: `${resolvedExamTitle} — ${newTestTitle.trim()} (${cleanIncoming.length} questions).`,
          sectionTag: cleanIncoming[0]?.topic || 'General Studies',
          testStage: 'prelims_mcq',
          durationMinutes: Math.max(5, Math.min(360, Number(newDuration) || 60)),
          marksPerCorrect: Math.max(0.25, Number(newMarksPos) || 1),
          negativeMarks: Math.max(0, Number(newMarksNeg) || 0),
          isFree: newIsFree,
          isPublished: newPublishImmediately,
          questions: cleanIncoming.slice(0, 150),
        });

        setStagedQuestions([]);
        setExpandedEditIdx(null);
        setSelectedTestId(createdId);
        setDestinationMode('existing');
        setNewTestTitle('');
        setSaveOp((prev) =>
          appendOperationStep(
            prev,
            100,
            `Created "${newTestTitle.trim()}" (${cleanIncoming.length} Qs)`,
            newPublishImmediately ? 'Live on the website now' : 'Saved as Draft for review',
            'success'
          )
        );
        onNotify(`Created test with ${cleanIncoming.length} question(s) in ${resolvedExamTitle}.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save questions to Firestore.';
      setSaveOp((prev) =>
        appendOperationStep(prev, prev.percent, 'Firestore save failed', msg, 'error')
      );
      onNotify(msg, 'error');
    }
  };

  const activeOp = ops[activeMethod];
  const isAiRunning = ops.ai.status === 'running';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-extrabold text-slate-950 dark:text-white">
            Question Creation Studio
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Create questions using AI, CSV upload, JSON import, pasted Word/PDF text, Excel/Sheets, or Manual Builder — with live step-by-step progress tracking for every method.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
          <span>
            Staged Queue:{' '}
            <strong className="text-slate-950 dark:text-white">{stagedQuestions.length} Qs</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Available Tests:{' '}
            <strong className="text-slate-950 dark:text-white">{testOptions.length}</strong>
          </span>
        </div>
      </div>

      {/* Destination Test Bar */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              1. Choose Destination Test
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Append created questions to an existing test or create a new test right here.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setDestinationMode('existing')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                destinationMode === 'existing'
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Existing Test ({testOptions.length})
            </button>
            <button
              type="button"
              onClick={() => setDestinationMode('new')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                destinationMode === 'new'
                  ? 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Create New Test
            </button>
          </div>
        </div>

        {destinationMode === 'existing' ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div className="md:col-span-2 space-y-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Target Mock Test
              </label>
              <select
                value={resolvedSelectedTestId}
                onChange={(e) => setSelectedTestId(e.target.value)}
                className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {testOptions.length === 0 && (
                  <option value="">No tests found — switch to Create New Test</option>
                )}
                {testOptions.map((item) => (
                  <option key={item.node.id} value={item.node.id}>
                    {item.examTitle} / {item.categoryTitle} — {item.node.title} ({item.questionCount} Qs)
                  </option>
                ))}
              </select>
            </div>
            {selectedTestNode && (
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pb-2">
                Current bank:{' '}
                <strong className="text-slate-900 dark:text-white">
                  {selectedTestNode.questions?.length ?? 0} / 150 Qs
                </strong>{' '}
                · {selectedTestNode.isPublished === false ? 'Draft' : 'Live'}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 space-y-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Exam
              </label>
              <select
                value={newExamKey}
                onChange={(e) => setNewExamKey(e.target.value)}
                className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                {examNodes.length > 0 && (
                  <optgroup label="Existing Exams">
                    {examNodes.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Quick Presets">
                  {QUICK_EXAMS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                value={newCategoryType}
                onChange={(e) => setNewCategoryType(e.target.value as UpscCategoryType)}
                className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              >
                <option value="full">Full-Length</option>
                <option value="sectional">Sectional</option>
                <option value="pyq">PYQ Paper</option>
              </select>
            </div>
            <div className="lg:col-span-3 space-y-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                New Test Title
              </label>
              <input
                type="text"
                value={newTestTitle}
                onChange={(e) => setNewTestTitle(e.target.value)}
                placeholder="e.g. SBI Clerk Prelims — Full Mock #4"
                className="w-full h-10 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Duration (min)
              </label>
              <input
                type="number"
                min={5}
                max={360}
                value={newDuration}
                onChange={(e) => setNewDuration(Number(e.target.value) || 60)}
                className="w-full h-9 px-3 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                + Marks
              </label>
              <input
                type="number"
                step="0.25"
                min={0.25}
                value={newMarksPos}
                onChange={(e) => setNewMarksPos(Number(e.target.value) || 1)}
                className="w-full h-9 px-3 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                - Negative
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={newMarksNeg}
                onChange={(e) => setNewMarksNeg(Number(e.target.value) || 0)}
                className="w-full h-9 px-3 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-3 flex flex-wrap items-center gap-5 pt-4 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsFree}
                  onChange={(e) => setNewIsFree(e.target.checked)}
                />
                Free for all users
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newPublishImmediately}
                  onChange={(e) => setNewPublishImmediately(e.target.checked)}
                />
                Publish live immediately (unchecked = Draft)
              </label>
            </div>
          </div>
        )}
      </section>

      {/* Creation Method Selector */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              2. Pick a Question Creation Method
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Each method has its own live loading bar &amp; step log
            </span>
          </div>
          <div
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2"
            role="tablist"
            aria-label="Question creation options"
          >
            {CREATION_METHODS.map((m) => {
              const Icon = m.icon;
              const active = activeMethod === m.id;
              const opStatus = ops[m.id].status;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveMethod(m.id)}
                  className={`text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0F172A] dark:bg-[#FACC15] border-[#0F172A] dark:border-[#FACC15] text-white dark:text-[#0F172A]'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#FACC15] dark:text-[#0F172A]' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    {opStatus === 'running' && (
                      <span className="font-mono text-[10px] font-bold tabular-nums">
                        {ops[m.id].percent}%
                      </span>
                    )}
                    {opStatus === 'success' && (
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-emerald-400 dark:text-emerald-800' : 'text-emerald-600'
                        }`}
                      />
                    )}
                  </div>
                  <p className="text-xs font-bold mt-1.5 whitespace-nowrap truncate">{m.label}</p>
                  <p
                    className={`text-[10px] mt-0.5 truncate ${
                      active ? 'text-slate-300 dark:text-slate-800' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {m.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Method Workspace */}
        <div className="p-6 space-y-5">
          {/* Dedicated Live Progress Monitor for Active Creation Option */}
          {activeOp.status !== 'idle' && (
            <QuestionProgressMonitor
              operation={activeOp}
              onStop={
                activeMethod === 'ai' && isAiRunning
                  ? () => {
                      aiCancelRef.current = true;
                      aiAbortRef.current?.abort();
                    }
                  : undefined
              }
              onDismiss={() => setMethodOp(activeMethod, () => IDLE_OPERATION)}
            />
          )}

          {/* MODE 1: AI GENERATOR */}
          {activeMethod === 'ai' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Exam Name
                  </label>
                  <input
                    type="text"
                    value={aiExamLabel}
                    disabled={isAiRunning}
                    onChange={(e) => setAiExamLabel(e.target.value)}
                    placeholder="SBI Clerk / IBPS PO / UPSC CSE"
                    className="w-full h-10 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Section / Subject
                  </label>
                  <input
                    type="text"
                    value={aiSection}
                    disabled={isAiRunning}
                    onChange={(e) => setAiSection(e.target.value)}
                    placeholder="Quantitative Aptitude, Polity, Reasoning"
                    className="w-full h-10 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Difficulty
                  </label>
                  <select
                    value={aiDifficulty}
                    disabled={isAiRunning}
                    onChange={(e) =>
                      setAiDifficulty(e.target.value as 'easy' | 'moderate' | 'hard' | 'exam_exact')
                    }
                    className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    <option value="exam_exact">Exam Exact (Latest Trend)</option>
                    <option value="easy">Easy / Foundation</option>
                    <option value="moderate">Moderate / Prelims</option>
                    <option value="hard">Hard / Mains &amp; PO</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Questions (1–50)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    disabled={isAiRunning}
                    value={aiCount}
                    onChange={(e) => setAiCount(Math.max(1, Math.min(50, Number(e.target.value) || 5)))}
                    className="w-full h-10 px-3 text-sm font-mono font-bold tabular-nums rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Specific Topic Focus (optional)
                  </label>
                  <input
                    type="text"
                    value={aiTopicFocus}
                    disabled={isAiRunning}
                    onChange={(e) => setAiTopicFocus(e.target.value)}
                    placeholder="e.g. Simplification & Percentages, RBI Monetary Policy, Puzzles"
                    className="w-full h-10 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Optional Reference Notes / PYQ Source Text
                  </label>
                  <input
                    type="text"
                    value={aiReferenceNotes}
                    disabled={isAiRunning}
                    onChange={(e) => setAiReferenceNotes(e.target.value)}
                    placeholder="Paste syllabus notes, passage, or previous year themes (optional)"
                    className="w-full h-10 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Runs in parallel batches of up to 25 questions with concise exam solutions.
                </span>
                <button
                  type="button"
                  disabled={isAiRunning}
                  onClick={() => void handleRunAiGenerator()}
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4" />
                  {isAiRunning ? 'Generating with AI…' : `Generate ${aiCount} Questions with AI`}
                </button>
              </div>
            </div>
          )}

          {/* MODE 2: CSV FILE UPLOAD */}
          {activeMethod === 'csv' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Upload CSV File or Paste CSV Rows
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Expected columns:{' '}
                    <code className="font-mono text-slate-700 dark:text-slate-300">
                      topic, prompt, optionA, optionB, optionC, optionD, correctIndex (A–D or 0–3), explanation, shortcutTip
                    </code>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    downloadTextFile(
                      'scorevault_questions_template.csv',
                      SAMPLE_QUESTIONS_CSV,
                      'text/csv;charset=utf-8;'
                    );
                    onNotify('Downloaded scorevault_questions_template.csv.');
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-slate-400 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Sample CSV
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setCsvDragging(true);
                }}
                onDragLeave={() => setCsvDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setCsvDragging(false);
                  const file = e.dataTransfer.files?.[0] || null;
                  void handleCsvFileSelected(file);
                }}
                className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
                  csvDragging
                    ? 'border-[#0F172A] dark:border-[#FACC15] bg-amber-50/50 dark:bg-amber-950/20'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
                }`}
              >
                <input
                  ref={csvFileInputRef}
                  type="file"
                  accept=".csv,.tsv,text/csv,text/tab-separated-values"
                  onChange={(e) => void handleCsvFileSelected(e.target.files?.[0] || null)}
                  className="hidden"
                />
                <Upload className="w-6 h-6 mx-auto text-slate-400 mb-2" />
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {csvFileName ? `Selected file: ${csvFileName}` : 'Drag and drop your .csv file here'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Automatically validates every row and tracks progress live.
                </p>
                <button
                  type="button"
                  onClick={() => csvFileInputRef.current?.click()}
                  className="mt-3 inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Browse CSV File
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Or Paste CSV Content Directly
                  </label>
                  <button
                    type="button"
                    onClick={() => setCsvText(SAMPLE_QUESTIONS_CSV)}
                    className="text-[11px] font-bold text-slate-600 dark:text-[#FACC15] hover:underline cursor-pointer"
                  >
                    Load Sample CSV
                  </button>
                </div>
                <textarea
                  rows={5}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="topic,prompt,optionA,optionB,optionC,optionD,correctIndex,explanation"
                  className="w-full px-3 py-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!csvText.trim() || ops.csv.status === 'running'}
                    onClick={() => void processCsvContent(csvText, csvFileName || 'Pasted CSV')}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Parse &amp; Add CSV Rows to Queue
                  </button>
                </div>
              </div>

              {csvDiagnostics.length > 0 && (
                <DiagnosticsPreview rows={csvDiagnostics} />
              )}
            </div>
          )}

          {/* MODE 3: JSON IMPORT */}
          {activeMethod === 'json' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Import Structured JSON Questions
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Accepts a JSON array or <code className="font-mono">{'{ "questions": [...] }'}</code> with options array or optionA–optionD keys.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={jsonFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={(e) => void handleJsonFileSelected(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      downloadTextFile(
                        'scorevault_sample_questions.json',
                        SAMPLE_QUESTIONS_JSON,
                        'application/json;charset=utf-8;'
                      );
                      onNotify('Downloaded scorevault_sample_questions.json.');
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Sample JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => jsonFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload .json
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    JSON Payload {jsonFileName ? `(${jsonFileName})` : ''}
                  </label>
                  <button
                    type="button"
                    onClick={() => setJsonText(SAMPLE_QUESTIONS_JSON)}
                    className="text-[11px] font-bold text-slate-600 dark:text-[#FACC15] hover:underline cursor-pointer"
                  >
                    Load Sample JSON
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  placeholder='{"questions": [{"topic": "Polity", "prompt": "...", "options": ["A","B","C","D"], "correctIndex": 1, "explanation": "..."}]}'
                  className="w-full px-3 py-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!jsonText.trim() || ops.json.status === 'running'}
                    onClick={() => void processJsonContent(jsonText, jsonFileName || 'JSON Payload')}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    Parse &amp; Stage JSON Questions
                  </button>
                </div>
              </div>

              {jsonDiagnostics.length > 0 && <DiagnosticsPreview rows={jsonDiagnostics} />}
            </div>
          )}

          {/* MODE 4: SMART TEXT / PDF PASTE PARSER */}
          {activeMethod === 'smart_text' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Smart Text / Word / PDF Copy-Paste Extractor
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Paste numbered questions with A) B) C) D), Answer:, and Explanation: — or upload a .txt / .md file.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={smartFileInputRef}
                    type="file"
                    accept=".txt,.md,text/plain"
                    onChange={(e) => void handleSmartTextFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => setSmartText(SAMPLE_SMART_TEXT)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Load Sample Text
                  </button>
                  <button
                    type="button"
                    onClick={() => smartFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload .txt / .md
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Default Topic Tag
                  </label>
                  <input
                    type="text"
                    value={smartDefaultTopic}
                    onChange={(e) => setSmartDefaultTopic(e.target.value)}
                    placeholder="e.g. General Awareness"
                    className="w-full h-9 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <textarea
                rows={9}
                value={smartText}
                onChange={(e) => setSmartText(e.target.value)}
                placeholder={`Q1. Your question text here?\nA) First option\nB) Second option\nC) Third option\nD) Fourth option\nAnswer: B\nExplanation: Why option B is right.`}
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!smartText.trim() || ops.smart_text.status === 'running'}
                  onClick={() => void handleParseSmartText()}
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Extract Questions from Text
                </button>
              </div>

              {smartDiagnostics.length > 0 && <DiagnosticsPreview rows={smartDiagnostics} />}
            </div>
          )}

          {/* MODE 5: EXCEL / GOOGLE SHEETS PASTE */}
          {activeMethod === 'sheets' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Direct Copy-Paste from Excel or Google Sheets
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Select cells (including header row) in Excel/Google Sheets, press Ctrl+C, and paste straight below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSheetsText(SAMPLE_SPREADSHEET_TSV)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  <Table2 className="w-3.5 h-3.5" />
                  Load Sample Sheet Rows
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Default Topic (if blank in sheet)
                  </label>
                  <input
                    type="text"
                    value={sheetsDefaultTopic}
                    onChange={(e) => setSheetsDefaultTopic(e.target.value)}
                    className="w-full h-9 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <textarea
                rows={7}
                value={sheetsText}
                onChange={(e) => setSheetsText(e.target.value)}
                placeholder={'topic\tprompt\toptionA\toptionB\toptionC\toptionD\tcorrectIndex\texplanation'}
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white whitespace-pre"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!sheetsText.trim() || ops.sheets.status === 'running'}
                  onClick={() => void handleParseSheets()}
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold disabled:opacity-40 cursor-pointer"
                >
                  <Table2 className="w-3.5 h-3.5" />
                  Parse Spreadsheet Grid
                </button>
              </div>

              {sheetsDiagnostics.length > 0 && <DiagnosticsPreview rows={sheetsDiagnostics} />}
            </div>
          )}

          {/* MODE 6: MANUAL BUILDER */}
          {activeMethod === 'manual' && (
            <form onSubmit={(e) => void handleAddManualQuestion(e)} className="space-y-4">
              {/* Live Form Readiness Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    Question Readiness
                  </span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {manualReadiness}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      manualReadiness === 100
                        ? 'bg-emerald-600'
                        : 'bg-[#0F172A] dark:bg-[#FACC15]'
                    }`}
                    style={{ width: `${manualReadiness}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Question Format
                  </label>
                  <select
                    value={manualType}
                    onChange={(e) => setManualType(e.target.value as QuestionType)}
                    className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    <option value="single_mcq">Single MCQ</option>
                    <option value="multi_statement">Multi-Statement (1, 2, 3)</option>
                    <option value="pair_matching">Pair Matching</option>
                    <option value="assertion_reason">Assertion–Reason</option>
                    <option value="passage_set">Passage / DI Set</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Topic / Section
                  </label>
                  <input
                    type="text"
                    value={manualTopic}
                    onChange={(e) => setManualTopic(e.target.value)}
                    placeholder="e.g. Banking Awareness"
                    className="w-full h-10 px-3 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Difficulty
                  </label>
                  <select
                    value={manualDifficulty}
                    onChange={(e) =>
                      setManualDifficulty(e.target.value as 'easy' | 'moderate' | 'hard')
                    }
                    className="w-full h-10 px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    <option value="easy">Easy</option>
                    <option value="moderate">Moderate</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </div>

              {manualType !== 'single_mcq' && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Statements / Passage Lines (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={manualStatements}
                    onChange={(e) => setManualStatements(e.target.value)}
                    placeholder="1. First statement...\n2. Second statement..."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Question Prompt
                </label>
                <textarea
                  rows={3}
                  value={manualPrompt}
                  onChange={(e) => setManualPrompt(e.target.value)}
                  placeholder="Write the exact question stem here..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {OPTION_LETTERS.map((letter, idx) => (
                  <div
                    key={letter}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border ${
                      manualCorrectIndex === idx
                        ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/25'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950'
                    }`}
                  >
                    <input
                      type="radio"
                      name="studio_manual_correct"
                      checked={manualCorrectIndex === idx}
                      onChange={() => setManualCorrectIndex(idx)}
                      className="accent-emerald-600 cursor-pointer"
                    />
                    <span className="font-mono text-xs font-bold text-slate-500">{letter}.</span>
                    <input
                      type="text"
                      value={manualOptions[idx]}
                      onChange={(e) => {
                        const copy: [string, string, string, string] = [...manualOptions];
                        copy[idx] = e.target.value;
                        setManualOptions(copy);
                      }}
                      placeholder={`Option ${letter}`}
                      className="flex-1 text-xs bg-transparent text-slate-900 dark:text-white focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Step-by-Step Explanation
                  </label>
                  <textarea
                    rows={2}
                    value={manualExplanation}
                    onChange={(e) => setManualExplanation(e.target.value)}
                    placeholder="Concise reasoning or calculation steps..."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Shortcut / Memory Tip (optional)
                  </label>
                  <textarea
                    rows={2}
                    value={manualShortcutTip}
                    onChange={(e) => setManualShortcutTip(e.target.value)}
                    placeholder="Quick exam trick or formula..."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Question to Review Queue
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Live Firestore Save Progress Monitor */}
      {saveOp.status !== 'idle' && (
        <QuestionProgressMonitor
          operation={saveOp}
          onDismiss={() => setSaveOp(IDLE_OPERATION)}
        />
      )}

      {/* 3. Shared Staged Review Queue & Save to Firestore */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              3. Review Queue &amp; Save to Test ({stagedQuestions.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Questions created across all 6 methods land here. Edit any item, then save everything to Firestore in one click.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {stagedQuestions.length > 0 && (
              <button
                type="button"
                disabled={saveOp.status === 'running'}
                onClick={() => {
                  setStagedQuestions([]);
                  setExpandedEditIdx(null);
                }}
                className="h-9 px-3 text-xs font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
              >
                Clear Queue
              </button>
            )}
            <button
              type="button"
              disabled={stagedQuestions.length === 0 || saveOp.status === 'running'}
              onClick={() => void handleSaveQueueToFirestore()}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              {saveOp.status === 'running'
                ? 'Saving to Firestore…'
                : destinationMode === 'existing'
                ? `Save ${stagedQuestions.length} Qs to Selected Test`
                : `Create Test with ${stagedQuestions.length} Qs`}
            </button>
          </div>
        </div>

        {stagedQuestions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            No questions staged yet. Use AI Generator, CSV Upload, JSON Import, Smart Text Paste, Excel/Sheets, or Manual Builder above to populate your queue.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
            {stagedQuestions.map((q, idx) => {
              const isEditing = expandedEditIdx === idx;
              const methodLabel =
                CREATION_METHODS.find((m) => m.id === q._sourceMethod)?.label || q._sourceMethod;
              return (
                <div key={q.id || idx} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        <span className="font-bold text-slate-900 dark:text-white">Q{idx + 1}</span>
                        <span aria-hidden="true">·</span>
                        <span>{q.topic}</span>
                        <span aria-hidden="true">·</span>
                        <span>Source: {methodLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                          Ans: {OPTION_LETTERS[q.correctIndex] || 'A'}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white mt-1 whitespace-pre-line">
                        {q.prompt}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedEditIdx(isEditing ? null : idx)}
                        className="text-xs font-semibold text-slate-600 dark:text-[#FACC15] hover:underline cursor-pointer"
                      >
                        {isEditing ? 'Done' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStagedQuestions((prev) => prev.filter((_, i) => i !== idx));
                          if (expandedEditIdx === idx) setExpandedEditIdx(null);
                        }}
                        aria-label={`Remove question ${idx + 1}`}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {!isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                      {q.options.map((opt, optIdx) => (
                        <div
                          key={optIdx}
                          className={`px-2.5 py-1.5 rounded-lg border ${
                            optIdx === q.correctIndex
                              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 font-semibold text-slate-900 dark:text-white'
                              : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          <span className="font-mono mr-1.5">{OPTION_LETTERS[optIdx]}.</span>
                          {opt}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <textarea
                        rows={2}
                        value={q.prompt}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStagedQuestions((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, prompt: val } : item))
                          );
                        }}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {OPTION_LETTERS.map((letter, optIdx) => (
                          <div
                            key={letter}
                            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                          >
                            <input
                              type="radio"
                              name={`staged_correct_${idx}`}
                              checked={q.correctIndex === optIdx}
                              onChange={() =>
                                setStagedQuestions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, correctIndex: optIdx } : item
                                  )
                                )
                              }
                              className="accent-emerald-600"
                            />
                            <span className="font-mono text-[11px] font-bold text-slate-500">
                              {letter}
                            </span>
                            <input
                              type="text"
                              value={q.options[optIdx] || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setStagedQuestions((prev) =>
                                  prev.map((item, i) => {
                                    if (i !== idx) return item;
                                    const nextOpts: [string, string, string, string] = [
                                      item.options[0] || '',
                                      item.options[1] || '',
                                      item.options[2] || '',
                                      item.options[3] || '',
                                    ];
                                    nextOpts[optIdx] = val;
                                    return { ...item, options: nextOpts };
                                  })
                                );
                              }}
                              className="flex-1 text-xs bg-transparent text-slate-900 dark:text-white focus:outline-none"
                            />
                          </div>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        value={q.explanation}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStagedQuestions((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, explanation: val } : item))
                          );
                        }}
                        placeholder="Explanation"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function DiagnosticsPreview({ rows }: { rows: ParseDiagnosticsRow[] }) {
  const skipped = rows.filter((r) => r.status === 'skipped');
  if (rows.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] font-mono tabular-nums">
        <span className="font-bold text-slate-700 dark:text-slate-300">
          Row Validation Report ({rows.length} rows)
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          {rows.length - skipped.length} valid · {skipped.length} skipped
        </span>
      </div>
      <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
        {rows.slice(0, 50).map((row) => (
          <div
            key={`${row.rowNumber}_${row.status}`}
            className={`px-3.5 py-1.5 flex items-center justify-between gap-3 ${
              row.status === 'skipped' ? 'bg-rose-50/50 dark:bg-rose-950/20' : ''
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-slate-400 shrink-0">#{row.rowNumber}</span>
              <span className="truncate text-slate-700 dark:text-slate-300">{row.preview}</span>
            </div>
            <span
              className={`font-semibold shrink-0 ${
                row.status === 'valid'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {row.status === 'valid' ? 'Valid' : row.reason || 'Skipped'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
