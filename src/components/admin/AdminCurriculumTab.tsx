import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FileQuestion,
  Folder,
  FolderOpen,
  Layers,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  getChildExams,
  getDescendantExamIds,
  getExamAncestors,
  getNodeTypeLabel,
  getRootExams,
  sortExams,
  suggestChildNodeType,
} from '../../lib/examTree';
import {
  bulkUpdateTestPublish,
  deleteExamCascade,
  deleteSubject,
  deleteTestWithQuestions,
  duplicateTest,
  seedAllSixFlagshipCategories,
  seedOfficialExamPattern,
  upsertExam,
  upsertSubject,
  upsertTest,
} from '../../lib/platformService';
import { OFFICIAL_EXAM_PATTERNS } from '../../data/officialExamPatterns';
import type {
  Exam,
  ExamCategory,
  ExamNodeType,
  MockTest,
  SectionTimerConfig,
  Subject,
  TestType,
} from '../../types/platform';
import { COVER_OPTIONS } from '../QuizCover';

const EXAM_CATEGORY_OPTIONS: { value: ExamCategory; label: string }[] = [
  { value: 'banking', label: 'Bank Exam' },
  { value: 'ssc', label: 'SSC' },
  { value: 'upsc_psc', label: 'UPSC CSE' },
  { value: 'capf_ac', label: 'CAPF AC' },
  { value: 'state_psc', label: 'State PSCs' },
  { value: 'railways_insurance', label: 'Railways & Insurance' },
  { value: 'defence', label: 'Defence' },
  { value: 'other', label: 'Other Exam' },
];

const NODE_TYPE_OPTIONS: { value: ExamNodeType; label: string }[] = [
  { value: 'category', label: 'Exam Category (e.g. Bank Exam)' },
  { value: 'organization', label: 'Exam Body / Sub-Exam (e.g. SBI Exam)' },
  { value: 'exam', label: 'Exam Track (e.g. Clerk Exam, PO Exam)' },
];

const TEST_TYPE_LABELS: Record<TestType, string> = {
  subject: 'Topic-Wise',
  sectional: 'Sectional',
  full: 'Full-Length',
  pyp: 'PYP',
  gamified_sprint: 'Speed Blitz',
};

function generateShortCode(name: string, parentCode?: string): string {
  const cleaned = name
    .replace(/\b(exam|exams|test|tests|prelims|mains)\b/gi, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  let base = '';
  if (words.length === 1) {
    base = words[0].slice(0, 8).toUpperCase();
  } else if (words.length > 1) {
    base = words
      .map((w) => (w.length <= 4 ? w.toUpperCase() : w[0].toUpperCase()))
      .join(' ')
      .slice(0, 12);
  } else {
    base = name.slice(0, 8).toUpperCase();
  }
  if (parentCode && !base.includes(parentCode) && parentCode.length <= 5 && base.length <= 10) {
    return `${parentCode} ${base}`.slice(0, 20);
  }
  return (base || 'EXAM').slice(0, 20);
}

function inferCategoryFromName(name: string, fallback?: ExamCategory): ExamCategory {
  const hay = name.toLowerCase();
  if (hay.includes('bank') || hay.includes('sbi') || hay.includes('ibps') || hay.includes('rbi') || hay.includes('rrb')) {
    return 'banking';
  }
  if (hay.includes('ssc') || hay.includes('cgl') || hay.includes('chsl') || hay.includes('cpo')) {
    return fallback || 'ssc';
  }
  if (hay.includes('upsc') || hay.includes('psc') || hay.includes('ias')) {
    return 'upsc_psc';
  }
  if (hay.includes('capf') || hay.includes('cds') || hay.includes('nda') || hay.includes('defence')) {
    return 'defence';
  }
  return fallback || 'other';
}

function getQuickPresetsForNode(node: Exam | null): { name: string; shortCode: string; badge: string }[] {
  if (!node) {
    return [
      { name: 'SSC Exam', shortCode: 'SSC', badge: 'CGL · CHSL · CPO' },
      { name: 'Railway Exam', shortCode: 'RRB', badge: 'NTPC · ALP · Group D' },
      { name: 'UPSC Exam', shortCode: 'UPSC', badge: 'CSE · CDS · CAPF' },
      { name: 'Insurance Exam', shortCode: 'INSURANCE', badge: 'LIC · NIACL · UIIC' },
    ];
  }
  const hay = `${node.name} ${node.shortCode}`.toLowerCase();
  if (hay.includes('sbi')) {
    return [
      { name: 'Officer (PO) Exam', shortCode: 'SBI PO', badge: 'Probationary Officer' },
      { name: 'CPO Exam', shortCode: 'SBI CPO', badge: 'Circle / Central Officer' },
      { name: 'Specialist Officer (SO)', shortCode: 'SBI SO', badge: 'Specialist Cadre' },
      { name: 'Circle Based Officer (CBO)', shortCode: 'SBI CBO', badge: 'Experienced Cadre' },
    ];
  }
  if (hay.includes('ibps')) {
    return [
      { name: 'IBPS PO Exam', shortCode: 'IBPS PO', badge: 'Probationary Officer' },
      { name: 'IBPS Clerk Exam', shortCode: 'IBPS CLERK', badge: 'Clerical Cadre' },
      { name: 'IBPS SO Exam', shortCode: 'IBPS SO', badge: 'Specialist Officer' },
    ];
  }
  if (hay.includes('bank') && !node.parentId) {
    return [
      { name: 'IBPS Exam', shortCode: 'IBPS', badge: 'PO · Clerk · SO' },
      { name: 'RBI Exam', shortCode: 'RBI', badge: 'Grade B · Assistant' },
      { name: 'RRB Exam', shortCode: 'RRB', badge: 'Regional Rural Banks' },
      { name: 'NABARD Exam', shortCode: 'NABARD', badge: 'Grade A · Grade B' },
    ];
  }
  if (hay.includes('ssc')) {
    return [
      { name: 'SSC CGL Exam', shortCode: 'SSC CGL', badge: 'Graduate Level' },
      { name: 'SSC CHSL Exam', shortCode: 'SSC CHSL', badge: '10+2 Level' },
      { name: 'SSC CPO Exam', shortCode: 'SSC CPO', badge: 'Sub-Inspector' },
    ];
  }
  return [];
}

function parseSectionalTimersText(raw: string): SectionTimerConfig[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [sec, minsRaw] = part.split(':').map((s) => s.trim());
      const mins = Number(minsRaw);
      if (!sec || !Number.isFinite(mins) || mins <= 0) return null;
      return { section: sec, durationMinutes: Math.max(1, Math.min(180, Math.floor(mins))) };
    })
    .filter((item): item is SectionTimerConfig => item !== null);
}

function formatSectionalTimersText(timers?: SectionTimerConfig[]): string {
  if (!timers || timers.length === 0) return '';
  return timers.map((t) => `${t.section}:${t.durationMinutes}`).join(', ');
}

interface AdminCurriculumTabProps {
  exams: Exam[];
  subjects: Subject[];
  tests: MockTest[];
  onOpenQuestionBankForTest: (testId: string) => void;
  onCloneAndRegenerateWithAi?: (test: MockTest) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

type InspectorTab = 'subexams' | 'tests' | 'subjects' | 'settings';

interface ExamEditDraft {
  id: string;
  parentId: string;
  nodeType: ExamNodeType;
  name: string;
  shortCode: string;
  description: string;
  badgeText: string;
  coverKey: string;
  category: ExamCategory;
  isActive: boolean;
  sortOrder: number;
}

interface TestDraft {
  id?: string;
  examId: string;
  subjectId: string;
  title: string;
  description: string;
  testType: TestType;
  sectionLabel: string;
  topicLabel: string;
  durationMinutes: number;
  positiveMarks: number;
  negativeMarks: number;
  isFreeSample: boolean;
  freePreviewCount: number;
  isDailyDose: boolean;
  isPublished: boolean;
  expectedCutoff: number;
  sectionalTimersText: string;
  benchmarkAvgScore: number;
  benchmarkTopperScore: number;
}

export function AdminCurriculumTab({
  exams,
  subjects,
  tests,
  onOpenQuestionBankForTest,
  onCloneAndRegenerateWithAi,
  onNotify,
}: AdminCurriculumTabProps) {
  const [seedingPatternId, setSeedingPatternId] = useState<string | null>(null);
  const sortedExams = useMemo(() => sortExams(exams), [exams]);
  const rootExams = useMemo(() => getRootExams(sortedExams), [sortedExams]);
  const examsById = useMemo(() => new Map(sortedExams.map((e) => [e.id, e])), [sortedExams]);
  const subjectsById = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  // Tree Explorer State
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [treeSearch, setTreeSearch] = useState('');
  const [inlineAddParentId, setInlineAddParentId] = useState<string | null>(null); // '' = root
  const [inlineAddName, setInlineAddName] = useState('');

  // Inspector State
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('subexams');
  const [quickSubName, setQuickSubName] = useState('');
  const [quickSubCode, setQuickSubCode] = useState('');
  const [quickSubBadge, setQuickSubBadge] = useState('');

  // Quick Subject State
  const [quickSubjectName, setQuickSubjectName] = useState('');
  const [quickSubjectDesc, setQuickSubjectDesc] = useState('');
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [editSubjectName, setEditSubjectName] = useState('');
  const [editSubjectDesc, setEditSubjectDesc] = useState('');
  const [confirmDeleteSubjectId, setConfirmDeleteSubjectId] = useState<string | null>(null);

  // Test State
  const [testDraft, setTestDraft] = useState<TestDraft | null>(null);
  const [testTypeFilter, setTestTypeFilter] = useState<'all' | TestType>('all');
  const [testSearch, setTestSearch] = useState('');
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);
  const [confirmDeleteTestId, setConfirmDeleteTestId] = useState<string | null>(null);

  // Settings & Delete Tree State
  const [settingsDraft, setSettingsDraft] = useState<ExamEditDraft | null>(null);
  const [confirmDeleteTree, setConfirmDeleteTree] = useState(false);
  const [saving, setSaving] = useState(false);

  // Fast 1-Click Quick-Create Bar State (Category / Organization / Sub-Exam / Subject / Test)
  const [quickMode, setQuickMode] = useState<
    null | 'category' | 'organization' | 'exam' | 'subject' | 'test'
  >(null);
  const [quickParentId, setQuickParentId] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickTopicTag, setQuickTopicTag] = useState('');
  const [quickTestType, setQuickTestType] = useState<TestType>('subject');

  // Auto-select first exam & auto-expand all parent nodes on load
  useEffect(() => {
    if (sortedExams.length === 0) return;
    setExpandedIds((prev) => {
      if (prev.size > 0) return prev;
      const parents = new Set<string>();
      for (const ex of sortedExams) {
        if (ex.parentId) parents.add(ex.parentId);
        if (!ex.parentId) parents.add(ex.id);
      }
      return parents;
    });
    if (!selectedExamId || !examsById.has(selectedExamId)) {
      setSelectedExamId(rootExams[0]?.id || sortedExams[0].id);
    }
  }, [sortedExams, rootExams, selectedExamId, examsById]);

  const selectedExam = selectedExamId ? examsById.get(selectedExamId) ?? null : null;

  const selectedAncestors = useMemo(
    () => (selectedExam ? getExamAncestors(sortedExams, selectedExam.id) : []),
    [sortedExams, selectedExam]
  );

  const selectedChildren = useMemo(
    () => (selectedExam ? getChildExams(sortedExams, selectedExam.id) : []),
    [sortedExams, selectedExam]
  );

  const selectedSubtreeIds = useMemo(
    () => (selectedExam ? getDescendantExamIds(sortedExams, selectedExam.id) : new Set<string>()),
    [sortedExams, selectedExam]
  );

  const selectedExamTests = useMemo(
    () => (selectedExam ? tests.filter((t) => t.examId === selectedExam.id) : []),
    [tests, selectedExam]
  );

  const selectedExamSubjects = useMemo(
    () => (selectedExam ? subjects.filter((s) => s.examId === selectedExam.id) : []),
    [subjects, selectedExam]
  );

  // Sync settings draft & smart default inspector tab whenever selection changes
  useEffect(() => {
    if (!selectedExam) {
      setSettingsDraft(null);
      return;
    }
    setConfirmDeleteTree(false);
    setTestDraft(null);
    setSelectedTestIds([]);
    setQuickSubName('');
    setQuickSubCode('');
    setQuickSubBadge('');
    setSettingsDraft({
      id: selectedExam.id,
      parentId: selectedExam.parentId || '',
      nodeType: selectedExam.nodeType || (selectedExam.parentId ? 'exam' : 'category'),
      name: selectedExam.name,
      shortCode: selectedExam.shortCode,
      description: selectedExam.description,
      badgeText: selectedExam.badgeText,
      coverKey: selectedExam.coverKey,
      category: selectedExam.category || 'banking',
      isActive: selectedExam.isActive,
      sortOrder: selectedExam.sortOrder,
    });

    const hasChildren = getChildExams(sortedExams, selectedExam.id).length > 0;
    const isContainer = selectedExam.nodeType === 'category' || selectedExam.nodeType === 'organization';
    setInspectorTab(hasChildren || isContainer ? 'subexams' : 'tests');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedExam?.id]);

  // Tree search visibility
  const matchingTreeIds = useMemo(() => {
    const q = treeSearch.trim().toLowerCase();
    if (!q) return null;
    const ids = new Set<string>();
    for (const ex of sortedExams) {
      if (
        ex.name.toLowerCase().includes(q) ||
        ex.shortCode.toLowerCase().includes(q) ||
        ex.badgeText.toLowerCase().includes(q)
      ) {
        ids.add(ex.id);
        for (const anc of getExamAncestors(sortedExams, ex.id)) {
          ids.add(anc.id);
        }
      }
    }
    return ids;
  }, [sortedExams, treeSearch]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // --- Speed Create Exam Node (used by Inline Tree +, Sub-Exams Bar, and Preset Chips) ---
  const createExamNode = async (params: {
    parentId: string;
    name: string;
    shortCode?: string;
    badgeText?: string;
    selectAfter?: boolean;
  }) => {
    const cleanName = params.name.trim();
    if (cleanName.length < 2) {
      onNotify('Exam name must be at least 2 characters.', 'error');
      return;
    }

    const parent = params.parentId ? examsById.get(params.parentId) ?? null : null;
    const nodeType = suggestChildNodeType(parent);
    const siblings = parent
      ? getChildExams(sortedExams, parent.id)
      : getRootExams(sortedExams);
    const code = (
      params.shortCode?.trim() ||
      generateShortCode(cleanName, parent && parent.parentId ? parent.shortCode : undefined)
    ).toUpperCase();

    setSaving(true);
    try {
      const newId = await upsertExam({
        parentId: params.parentId,
        nodeType,
        name: cleanName,
        shortCode: code,
        description:
          nodeType === 'category'
            ? `All ${cleanName} organizations, tracks, topic-wise drills, sectional papers, and full-length mock tests.`
            : nodeType === 'organization'
            ? `Complete ${cleanName} test tracks covering all cadres with timed mock exams.`
            : `Topic-wise drills, sectional speed tests, and full-length mock exams for ${cleanName}.`,
        badgeText:
          params.badgeText?.trim() ||
          (nodeType === 'exam' ? 'Topic · Sectional · Full' : 'Active Track'),
        coverKey: parent?.coverKey || 'economics_finance',
        category: inferCategoryFromName(cleanName, parent?.category),
        isActive: true,
        sortOrder: siblings.length + 1,
      });

      if (parent) {
        setExpandedIds((prev) => new Set(prev).add(parent.id));
      }
      if (params.selectAfter) {
        setSelectedExamId(newId);
      }
      onNotify(parent ? `Added "${cleanName}" inside ${parent.name}.` : `Added root "${cleanName}".`);
      return newId;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create exam.', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleInlineTreeCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inlineAddParentId === null) return;
    const createdId = await createExamNode({
      parentId: inlineAddParentId,
      name: inlineAddName,
      selectAfter: inlineAddParentId === '',
    });
    if (createdId) {
      setInlineAddName('');
    }
  };

  const categoryNodes = useMemo(
    () => sortedExams.filter((e) => !e.parentId || e.nodeType === 'category'),
    [sortedExams]
  );
  const organizationNodes = useMemo(
    () =>
      sortedExams.filter(
        (e) =>
          e.nodeType === 'organization' ||
          (Boolean(e.parentId) && categoryNodes.some((c) => c.id === e.parentId))
      ),
    [sortedExams, categoryNodes]
  );
  const leafOrTrackNodes = useMemo(
    () =>
      sortedExams.filter(
        (e) => e.nodeType === 'exam' || getChildExams(sortedExams, e.id).length === 0
      ),
    [sortedExams]
  );

  const openFastCreator = (mode: 'category' | 'organization' | 'exam' | 'subject' | 'test') => {
    if (quickMode === mode) {
      setQuickMode(null);
      return;
    }
    setQuickMode(mode);
    setQuickName('');
    setQuickTopicTag('');
    if (mode === 'category') {
      setQuickParentId('');
    } else if (mode === 'organization') {
      setQuickParentId(
        selectedExam && (!selectedExam.parentId || selectedExam.nodeType === 'category')
          ? selectedExam.id
          : categoryNodes[0]?.id || ''
      );
    } else if (mode === 'exam') {
      setQuickParentId(
        selectedExam && selectedExam.nodeType === 'organization'
          ? selectedExam.id
          : organizationNodes[0]?.id || categoryNodes[0]?.id || ''
      );
    } else {
      setQuickParentId(
        selectedExam && selectedExam.nodeType === 'exam'
          ? selectedExam.id
          : leafOrTrackNodes[0]?.id || sortedExams[0]?.id || ''
      );
    }
  };

  const handleFastCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickMode) return;
    const cleanName = quickName.trim();
    if (cleanName.length < 2) {
      onNotify('Please enter at least 2 characters.', 'error');
      return;
    }

    if (quickMode === 'category' || quickMode === 'organization' || quickMode === 'exam') {
      const targetParent = quickMode === 'category' ? '' : quickParentId;
      if (quickMode !== 'category' && !targetParent) {
        onNotify('Please choose a parent exam node first.', 'error');
        return;
      }
      const createdId = await createExamNode({
        parentId: targetParent,
        name: cleanName,
        selectAfter: true,
      });
      if (createdId) {
        setQuickName('');
        setQuickMode(null);
      }
      return;
    }

    if (!quickParentId) {
      onNotify('Select a target exam track first.', 'error');
      return;
    }

    setSaving(true);
    try {
      if (quickMode === 'subject') {
        const examSubs = subjects.filter((s) => s.examId === quickParentId);
        await upsertSubject({
          examId: quickParentId,
          name: cleanName,
          description: `${cleanName} topic drills and practice tests.`,
          sortOrder: examSubs.length + 1,
        });
        setSelectedExamId(quickParentId);
        setInspectorTab('subjects');
        onNotify(`Added subject "${cleanName}".`);
      } else if (quickMode === 'test') {
        if (cleanName.length < 3) {
          onNotify('Test title must be at least 3 characters.', 'error');
          setSaving(false);
          return;
        }
        const targetExam = examsById.get(quickParentId);
        const examSubs = subjects.filter((s) => s.examId === quickParentId);
        const isBanking = (targetExam?.category || 'banking') === 'banking';
        await upsertTest({
          examId: quickParentId,
          subjectId: examSubs[0]?.id || '',
          title: cleanName,
          description: `${cleanName} — curated ${TEST_TYPE_LABELS[quickTestType]} mock test for ${targetExam?.name || 'exam preparation'}.`,
          testType: quickTestType,
          sectionLabel:
            quickTestType === 'full'
              ? 'Full-Length Mock'
              : examSubs[0]?.name || TEST_TYPE_LABELS[quickTestType],
          topicLabel: quickTopicTag.trim(),
          durationMinutes: quickTestType === 'full' ? 60 : quickTestType === 'sectional' ? 20 : 15,
          positiveMarks: isBanking ? 1 : 2,
          negativeMarks: isBanking ? 0.25 : 0.66,
          isFreeSample: false,
          freePreviewCount: 2,
          isDailyDose: false,
          isPublished: true,
          expectedCutoff: 0,
          sectionalTimers: [],
          benchmarkAvgScore: 55,
          benchmarkTopperScore: 85,
        });
        setSelectedExamId(quickParentId);
        setInspectorTab('tests');
        onNotify(`Created "${cleanName}" (${TEST_TYPE_LABELS[quickTestType]}).`);
      }
      setQuickName('');
      setQuickTopicTag('');
      setQuickMode(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Quick create failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickSubExamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam) return;
    const createdId = await createExamNode({
      parentId: selectedExam.id,
      name: quickSubName,
      shortCode: quickSubCode,
      badgeText: quickSubBadge,
      selectAfter: false,
    });
    if (createdId) {
      setQuickSubName('');
      setQuickSubCode('');
      setQuickSubBadge('');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    if (settingsDraft.name.trim().length < 2 || settingsDraft.shortCode.trim().length < 2) {
      onNotify('Exam name and short code are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      await upsertExam(settingsDraft);
      if (settingsDraft.parentId) {
        setExpandedIds((prev) => new Set(prev).add(settingsDraft.parentId));
      }
      onNotify(`Saved changes to "${settingsDraft.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update exam.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSelectedTree = async () => {
    if (!selectedExam) return;
    const fallbackParentId = selectedExam.parentId || '';
    setSaving(true);
    try {
      await deleteExamCascade(selectedExam.id, exams, subjects, tests);
      setConfirmDeleteTree(false);
      setSelectedExamId(fallbackParentId || rootExams.find((r) => r.id !== selectedExam.id)?.id || '');
      onNotify(`Deleted "${selectedExam.name}" and its nested contents.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete exam tree.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // --- Subject Handlers ---
  const handleQuickAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam || quickSubjectName.trim().length < 2) {
      onNotify('Subject name must be at least 2 characters.', 'error');
      return;
    }
    setSaving(true);
    try {
      await upsertSubject({
        examId: selectedExam.id,
        name: quickSubjectName.trim(),
        description: quickSubjectDesc.trim() || `${quickSubjectName.trim()} drills for ${selectedExam.name}.`,
        sortOrder: selectedExamSubjects.length + 1,
      });
      setQuickSubjectName('');
      setQuickSubjectDesc('');
      onNotify(`Added subject "${quickSubjectName.trim()}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not add subject.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditedSubject = async (subject: Subject) => {
    if (editSubjectName.trim().length < 2) return;
    setSaving(true);
    try {
      await upsertSubject({
        id: subject.id,
        examId: subject.examId,
        name: editSubjectName.trim(),
        description: editSubjectDesc.trim(),
        sortOrder: subject.sortOrder,
      });
      setEditingSubjectId(null);
      onNotify('Subject updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update subject.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSubject = async (subject: Subject) => {
    try {
      await deleteSubject(subject.id);
      setConfirmDeleteSubjectId(null);
      onNotify(`Deleted subject "${subject.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete subject.', 'error');
    }
  };

  // --- Test Handlers ---
  const openNewTestDraft = (presetType?: TestType) => {
    if (!selectedExam) return;
    const type: TestType =
      presetType || (testTypeFilter !== 'all' ? testTypeFilter : 'subject');
    const isBanking = (selectedExam.category || 'banking') === 'banking';
    setInspectorTab('tests');
    setTestDraft({
      examId: selectedExam.id,
      subjectId: selectedExamSubjects[0]?.id || '',
      title: '',
      description: '',
      testType: type,
      sectionLabel:
        type === 'full'
          ? 'Prelims Full Mock'
          : type === 'sectional'
          ? selectedExamSubjects[0]?.name || 'Sectional Speed Test'
          : selectedExamSubjects[0]?.name || 'Topic Drill',
      topicLabel: '',
      durationMinutes: type === 'full' ? 60 : type === 'sectional' ? 20 : 12,
      positiveMarks: isBanking ? 1 : 2,
      negativeMarks: isBanking ? 0.25 : 0.66,
      isFreeSample: selectedExamTests.length === 0,
      freePreviewCount: selectedExamTests.length === 0 ? 0 : 2,
      isDailyDose: false,
      isPublished: true,
      expectedCutoff: 0,
      sectionalTimersText:
        type === 'full' && isBanking
          ? 'English Language:20, Quantitative Aptitude:20, Reasoning Ability:20'
          : '',
      benchmarkAvgScore: 55,
      benchmarkTopperScore: 85,
    });
  };

  const handleSaveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testDraft) return;
    if (testDraft.title.trim().length < 3) {
      onNotify('Test title must be at least 3 characters.', 'error');
      return;
    }
    setSaving(true);
    try {
      const { sectionalTimersText, ...rest } = testDraft;
      const savedId = await upsertTest({
        ...rest,
        sectionalTimers: parseSectionalTimersText(sectionalTimersText),
      });
      onNotify(testDraft.id ? 'Test updated.' : 'Test created! Add questions anytime.');
      setTestDraft(null);
      if (!testDraft.id && savedId) {
        setTestTypeFilter('all');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save test.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicateTest = async (test: MockTest) => {
    setSaving(true);
    try {
      await duplicateTest(test);
      onNotify(`Duplicated "${test.title}" with all questions.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not duplicate test.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTestPublished = async (test: MockTest) => {
    try {
      await bulkUpdateTestPublish([test.id], !test.isPublished);
      onNotify(test.isPublished ? 'Moved to Draft.' : 'Published live.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update test.', 'error');
    }
  };

  const handleBulkPublish = async (publish: boolean) => {
    if (selectedTestIds.length === 0) return;
    setSaving(true);
    try {
      await bulkUpdateTestPublish(selectedTestIds, publish);
      onNotify(`${publish ? 'Published' : 'Unpublished'} ${selectedTestIds.length} test(s).`);
      setSelectedTestIds([]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bulk action failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTest = async (test: MockTest) => {
    try {
      await deleteTestWithQuestions(test.id);
      setConfirmDeleteTestId(null);
      setSelectedTestIds((prev) => prev.filter((id) => id !== test.id));
      onNotify(`Deleted test "${test.title}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete test.', 'error');
    }
  };

  const filteredTests = useMemo(() => {
    const q = testSearch.trim().toLowerCase();
    return selectedExamTests.filter((t) => {
      if (testTypeFilter !== 'all' && t.testType !== testTypeFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.sectionLabel.toLowerCase().includes(q) ||
        (t.topicLabel?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [selectedExamTests, testTypeFilter, testSearch]);

  const toggleTestSelection = (id: string) => {
    setSelectedTestIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Valid parent choices when moving a node (exclude self and descendants to prevent cycles)
  const validParentOptions = useMemo(() => {
    if (!selectedExam) return [];
    const forbidden = getDescendantExamIds(sortedExams, selectedExam.id);
    return sortedExams.filter((e) => !forbidden.has(e.id));
  }, [sortedExams, selectedExam]);

  // Preset suggestions for currently selected node (filtered to avoid duplicates)
  const existingChildNamesLower = useMemo(
    () => new Set(selectedChildren.map((c) => c.name.toLowerCase())),
    [selectedChildren]
  );
  const contextualPresets = useMemo(
    () =>
      getQuickPresetsForNode(selectedExam).filter(
        (p) => !existingChildNamesLower.has(p.name.toLowerCase())
      ),
    [selectedExam, existingChildNamesLower]
  );
  const existingRootNamesLower = useMemo(
    () => new Set(rootExams.map((r) => r.name.toLowerCase())),
    [rootExams]
  );
  const rootPresets = useMemo(
    () =>
      getQuickPresetsForNode(null).filter(
        (p) => !existingRootNamesLower.has(p.name.toLowerCase())
      ),
    [existingRootNamesLower]
  );

  // Recursive Tree Node Renderer
  const renderTreeNode = (node: Exam, depth: number) => {
    if (matchingTreeIds && !matchingTreeIds.has(node.id)) return null;
    const children = getChildExams(sortedExams, node.id);
    const hasChildren = children.length > 0;
    const isExpanded = expandedIds.has(node.id) || Boolean(matchingTreeIds);
    const isSelected = selectedExamId === node.id;
    const subtreeIds = getDescendantExamIds(sortedExams, node.id);
    const subtreeTestCount = tests.filter((t) => subtreeIds.has(t.examId)).length;
    const isAddingChildHere = inlineAddParentId === node.id;

    return (
      <div key={node.id}>
        <div
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
          className={`group flex items-center justify-between gap-1.5 pr-2 py-1.5 rounded-lg text-xs transition-colors ${
            isSelected
              ? 'bg-[#1D4ED8] text-white'
              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <div className="flex items-center gap-1 min-w-0 flex-1">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(node.id);
                }}
                className={`p-0.5 rounded cursor-pointer shrink-0 ${
                  isSelected ? 'hover:bg-white/15 text-white' : 'hover:bg-slate-200 text-slate-400'
                }`}
                aria-label={isExpanded ? 'Collapse' : 'Expand'}
              >
                {isExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}

            <button
              type="button"
              onClick={() => setSelectedExamId(node.id)}
              className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer py-0.5"
            >
              {hasChildren ? (
                isExpanded ? (
                  <FolderOpen
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-blue-200' : 'text-[#1D4ED8]'
                    }`}
                  />
                ) : (
                  <Folder
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-blue-200' : 'text-[#1D4ED8]'
                    }`}
                  />
                )
              ) : (
                <Layers
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isSelected ? 'text-blue-200' : 'text-slate-400'
                  }`}
                />
              )}
              <span className="font-semibold truncate">{node.name}</span>
              {!node.isActive && (
                <EyeOff
                  className={`w-3 h-3 shrink-0 ${isSelected ? 'text-blue-200' : 'text-slate-400'}`}
                />
              )}
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span
              className={`font-mono text-[11px] tabular-nums px-1 ${
                isSelected ? 'text-blue-100' : 'text-slate-400'
              }`}
            >
              {subtreeTestCount}
            </span>
            <button
              type="button"
              title={`Edit ${node.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setSelectedExamId(node.id);
                window.setTimeout(() => setInspectorTab('settings'), 0);
              }}
              className={`p-1 rounded transition-colors cursor-pointer ${
                isSelected
                  ? 'hover:bg-white/20 text-white'
                  : 'opacity-0 group-hover:opacity-100 hover:bg-slate-200 text-slate-500'
              }`}
            >
              <Edit3 className="w-3 h-3" />
            </button>
            <button
              type="button"
              title={`Add sub-exam inside ${node.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setExpandedIds((prev) => new Set(prev).add(node.id));
                setInlineAddParentId(isAddingChildHere ? null : node.id);
                setInlineAddName('');
              }}
              className={`p-1 rounded transition-colors cursor-pointer ${
                isSelected
                  ? 'hover:bg-white/20 text-white'
                  : 'opacity-70 group-hover:opacity-100 hover:bg-blue-100 hover:text-[#1D4ED8] text-slate-500'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Instant Inline Child Add Bar */}
        {isAddingChildHere && (
          <form
            onSubmit={(e) => void handleInlineTreeCreate(e)}
            style={{ paddingLeft: `${(depth + 1) * 14 + 12}px` }}
            className="pr-2 py-1.5 flex items-center gap-1.5"
          >
            <input
              type="text"
              autoFocus
              value={inlineAddName}
              onChange={(e) => setInlineAddName(e.target.value)}
              placeholder={`Add under ${node.name}...`}
              className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-white border border-[#1D4ED8] rounded-md focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving || inlineAddName.trim().length < 2}
              className="px-2 py-1 text-[11px] font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-md cursor-pointer shrink-0"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setInlineAddParentId(null)}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              aria-label="Cancel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        {/* Children */}
        {hasChildren && isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {children.map((child) => renderTreeNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Studio Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Exam Tree &amp; Test Studio</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Build unlimited exam hierarchies (Category → Organization → Exam Track) and manage
            Topic-Wise, Sectional, and Full-Length tests in seconds.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openFastCreator('category')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Add Exam Category
        </button>
      </div>

      {/* 1-Click Official Indian Exam Pattern Seeder */}
      <div className="bg-[#FFFDF7] border border-[#FDE68A] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-[#CA8A04]">
              1-Click Official Exam Pattern Presets
            </span>
            <p className="text-xs text-slate-600 mt-0.5">
              Instantly create authentic Bank, SSC, UPSC CSE, CAPF AC, State PSC, or Railway hierarchies + sample mocks with official marking schemes.
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(seedingPatternId)}
            onClick={async () => {
              setSeedingPatternId('all');
              try {
                const res = await seedAllSixFlagshipCategories();
                onNotify(
                  `Seeded ${res.examsAdded} exam nodes & ${res.testsAdded} tests across all 6 flagship categories!`
                );
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Seeding failed.', 'error');
              } finally {
                setSeedingPatternId(null);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-xl cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {seedingPatternId === 'all' ? 'Seeding All 6...' : 'Seed All 6 Categories'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {OFFICIAL_EXAM_PATTERNS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={Boolean(seedingPatternId)}
              onClick={async () => {
                setSeedingPatternId(preset.id);
                try {
                  const res = await seedOfficialExamPattern(preset.id);
                  onNotify(
                    `Seeded ${preset.label} (${res.testsAdded} tests, ${res.questionsAdded} sample questions).`
                  );
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Pattern seed failed.', 'error');
                } finally {
                  setSeedingPatternId(null);
                }
              }}
              className="px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-white hover:bg-[#FEF9C3] border border-[#FDE68A] rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              {seedingPatternId === preset.id ? 'Seeding...' : `+ ${preset.label} (${preset.markingSummary})`}
            </button>
          ))}
        </div>
      </div>

      {/* Super-Fast 1-Click Hierarchy & Content Quick-Create Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            1-Click Fast Add (No Code Required)
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'category', label: '+ Exam Category', hint: 'Bank, SSC, UPSC' },
                { id: 'organization', label: '+ Organization', hint: 'SBI, IBPS, RBI' },
                { id: 'exam', label: '+ Sub-Exam', hint: 'Clerk, PO, SO, CPO' },
                { id: 'subject', label: '+ Subject', hint: 'Quant, Reasoning' },
                { id: 'test', label: '+ Topic / Mock Test', hint: 'Topic-Wise, Sectional, Full' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => openFastCreator(btn.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  quickMode === btn.id
                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:text-[#1D4ED8] hover:border-[#1D4ED8]/40'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        {quickMode && (
          <form
            onSubmit={(e) => void handleFastCreateSubmit(e)}
            className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            {quickMode !== 'category' && (
              <div className="sm:col-span-3 space-y-1">
                <label className="text-[11px] font-semibold text-slate-600">
                  {quickMode === 'organization'
                    ? 'Under Category'
                    : quickMode === 'exam'
                    ? 'Under Organization'
                    : 'Under Sub-Exam'}
                </label>
                <select
                  value={quickParentId}
                  onChange={(e) => setQuickParentId(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                >
                  {(quickMode === 'organization'
                    ? categoryNodes
                    : quickMode === 'exam'
                    ? organizationNodes.length > 0
                      ? organizationNodes
                      : sortedExams
                    : leafOrTrackNodes.length > 0
                    ? leafOrTrackNodes
                    : sortedExams
                  ).map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.name} ({node.shortCode})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={quickMode === 'test' ? 'sm:col-span-3 space-y-1' : quickMode === 'category' ? 'sm:col-span-9 space-y-1' : 'sm:col-span-6 space-y-1'}>
              <label className="text-[11px] font-semibold text-slate-600">
                {quickMode === 'category'
                  ? 'Exam Category Name'
                  : quickMode === 'organization'
                  ? 'Organization Name'
                  : quickMode === 'exam'
                  ? 'Sub-Exam Name'
                  : quickMode === 'subject'
                  ? 'Subject Name'
                  : 'Test Title'}
              </label>
              <input
                type="text"
                autoFocus
                required
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                placeholder={
                  quickMode === 'category'
                    ? 'e.g. SSC Exam, UPSC Exam, Railway Exam'
                    : quickMode === 'organization'
                    ? 'e.g. IBPS Exam, RBI Exam, NABARD'
                    : quickMode === 'exam'
                    ? 'e.g. PO Exam, SO Exam, CPO Exam'
                    : quickMode === 'subject'
                    ? 'e.g. Quantitative Aptitude, Reasoning Ability'
                    : 'e.g. SBI Clerk Simplification Drill 1'
                }
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            {quickMode === 'test' && (
              <>
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600">Test Tab</label>
                  <select
                    value={quickTestType}
                    onChange={(e) => setQuickTestType(e.target.value as TestType)}
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  >
                    <option value="subject">Topic-Wise Tests</option>
                    <option value="sectional">Sectional Tests</option>
                    <option value="full">Full-Length Tests</option>
                    <option value="pyp">Previous Year (PYP)</option>
                  </select>
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600">Topic Tag</label>
                  <input
                    type="text"
                    value={quickTopicTag}
                    onChange={(e) => setQuickTopicTag(e.target.value)}
                    placeholder="e.g. Simplification"
                    className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
              </>
            )}

            <div className={quickMode === 'test' ? 'sm:col-span-2 flex items-center gap-1.5' : 'sm:col-span-3 flex items-center gap-1.5'}>
              <button
                type="submit"
                disabled={saving || quickName.trim().length < 2}
                className="flex-1 px-3 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
              >
                {saving ? 'Saving...' : 'Create Now'}
              </button>
              <button
                type="button"
                onClick={() => setQuickMode(null)}
                className="p-2 text-slate-400 hover:text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                aria-label="Close quick creator"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        )}
      </div>

      {/* 2-Pane Hierarchy Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANE: Collapsible Exam Tree Explorer */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-3 lg:sticky lg:top-24">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Exam Hierarchy ({sortedExams.length})
            </span>
            <button
              type="button"
              onClick={() => {
                setInlineAddParentId(inlineAddParentId === '' ? null : '');
                setInlineAddName('');
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              New Root
            </button>
          </div>

          {/* Tree Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={treeSearch}
              onChange={(e) => setTreeSearch(e.target.value)}
              placeholder="Filter exam tree..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
            />
          </div>

          {/* Instant Inline Root Creation Bar */}
          {inlineAddParentId === '' && (
            <form
              onSubmit={(e) => void handleInlineTreeCreate(e)}
              className="p-2 bg-blue-50/70 border border-[#1D4ED8]/30 rounded-lg flex items-center gap-1.5"
            >
              <input
                type="text"
                autoFocus
                value={inlineAddName}
                onChange={(e) => setInlineAddName(e.target.value)}
                placeholder="New root (e.g. SSC Exam)..."
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#1D4ED8]"
              />
              <button
                type="submit"
                disabled={saving || inlineAddName.trim().length < 2}
                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-md cursor-pointer shrink-0"
              >
                Add
              </button>
              <button
                type="button"
                onClick={() => setInlineAddParentId(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </form>
          )}

          {/* Recursive Tree List */}
          <div className="space-y-0.5 max-h-[55vh] overflow-y-auto pr-0.5">
            {rootExams.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No exams yet. Click &ldquo;New Root&rdquo; above to start.
              </p>
            ) : (
              rootExams.map((root) => renderTreeNode(root, 0))
            )}
          </div>

          {/* 1-Click Root Category Quick Presets */}
          {rootPresets.length > 0 && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <p className="text-[11px] font-semibold text-slate-400 inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-[#1D4ED8]" />
                1-Click Add Root Category
              </p>
              <div className="flex flex-wrap gap-1.5">
                {rootPresets.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void createExamNode({
                        parentId: '',
                        name: preset.name,
                        shortCode: preset.shortCode,
                        badgeText: preset.badge,
                        selectAfter: true,
                      })
                    }
                    className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 hover:bg-blue-50 hover:text-[#1D4ED8] border border-slate-200 hover:border-[#1D4ED8]/40 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    + {preset.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* RIGHT PANE: Contextual Node Inspector */}
        <section className="lg:col-span-8 space-y-4 min-w-0">
          {!selectedExam ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">Select an exam node from the tree</p>
              <p className="text-xs text-slate-500">
                Click any category, organization, or exam on the left to add sub-exams, subjects, or
                mock tests.
              </p>
            </div>
          ) : (
            <>
              {/* Inspector Header Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    {selectedAncestors.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedExamId(selectedAncestors[selectedAncestors.length - 2].id)
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        ← Back to {selectedAncestors[selectedAncestors.length - 2].name}
                      </button>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg sm:text-xl font-bold text-slate-900">
                        {selectedExam.name}
                      </h3>
                      <span className="font-mono text-xs font-semibold text-[#1D4ED8]">
                        {selectedExam.shortCode}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-xs text-slate-500">
                        {getNodeTypeLabel(selectedExam.nodeType)}
                      </span>
                      {!selectedExam.isActive && (
                        <>
                          <span className="text-xs text-slate-400">·</span>
                          <span className="text-xs font-semibold text-[#D97706]">Hidden</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Primary Inspector Speed Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setInspectorTab('settings')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit Details
                    </button>
                    <button
                      type="button"
                      onClick={() => setInspectorTab('subexams')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#1D4ED8]" />
                      Sub-Exam
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewTestDraft()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Test
                    </button>

                    {confirmDeleteTree ? (
                      <div className="flex items-center gap-1.5 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
                        <span className="text-[11px] font-semibold text-[#DC2626] whitespace-nowrap">
                          Delete {selectedSubtreeIds.size > 1 ? `(${selectedSubtreeIds.size} nodes)` : ''}?
                        </span>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleDeleteSelectedTree()}
                          className="px-2 py-0.5 text-[11px] font-semibold text-white bg-[#DC2626] rounded cursor-pointer"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTree(false)}
                          className="px-1.5 py-0.5 text-[11px] text-slate-600 cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTree(true)}
                        title="Delete this exam and its nested contents"
                        className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 4-Tab Inspector Navigation */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                  {(
                    [
                      { id: 'subexams', label: `Sub-Exams (${selectedChildren.length})` },
                      { id: 'tests', label: `Tests (${selectedExamTests.length})` },
                      { id: 'subjects', label: `Subjects (${selectedExamSubjects.length})` },
                      { id: 'settings', label: 'Details & Move' },
                    ] as { id: InspectorTab; label: string }[]
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setInspectorTab(tab.id)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        inspectorTab === tab.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* TAB 1: SUB-EXAMS (FAST INLINE ADD + 1-CLICK PRESETS) */}
              {inspectorTab === 'subexams' && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
                  <form onSubmit={(e) => void handleQuickSubExamSubmit(e)} className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-900">
                        Quick-Add Sub-Exam inside {selectedExam.name}
                      </label>
                      <span className="text-[11px] text-slate-400">Press Enter to add instantly</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <input
                        type="text"
                        required
                        value={quickSubName}
                        onChange={(e) => {
                          setQuickSubName(e.target.value);
                          if (!quickSubCode) {
                            // leave empty for auto-generation unless typed
                          }
                        }}
                        placeholder={
                          selectedExam.name.toLowerCase().includes('sbi')
                            ? 'e.g. Officer (PO) Exam or CPO Exam'
                            : selectedExam.name.toLowerCase().includes('bank')
                            ? 'e.g. IBPS Exam, RBI Exam, RRB Exam'
                            : `New sub-exam under ${selectedExam.name}`
                        }
                        className="sm:col-span-6 px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                      <input
                        type="text"
                        value={quickSubCode}
                        onChange={(e) => setQuickSubCode(e.target.value)}
                        placeholder="Short code (auto)"
                        className="sm:col-span-3 px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                      <button
                        type="submit"
                        disabled={saving || quickSubName.trim().length < 2}
                        className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Sub-Exam
                      </button>
                    </div>
                  </form>

                  {/* Contextual 1-Click Quick Chips (e.g. + IBPS Exam / + RBI Exam OR + Officer (PO) Exam / + CPO Exam) */}
                  {contextualPresets.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <p className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[#1D4ED8]" />
                        1-Click Add inside {selectedExam.name}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {contextualPresets.map((preset) => (
                          <button
                            key={preset.name}
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void createExamNode({
                                parentId: selectedExam.id,
                                name: preset.name,
                                shortCode: preset.shortCode,
                                badgeText: preset.badge,
                                selectAfter: false,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-blue-50 hover:text-[#1D4ED8] border border-slate-200 hover:border-[#1D4ED8]/40 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Plus className="w-3 h-3" />
                            {preset.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Existing Direct Children List */}
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    {selectedChildren.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        No sub-exams under {selectedExam.name} yet. Add one above, or switch to the{' '}
                        <button
                          type="button"
                          onClick={() => setInspectorTab('tests')}
                          className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                        >
                          Tests tab
                        </button>{' '}
                        to add Topic-Wise, Sectional, and Full-Length tests directly here.
                      </p>
                    ) : (
                      selectedChildren.map((child) => {
                        const childSubtree = getDescendantExamIds(sortedExams, child.id);
                        const childGrandChildren = getChildExams(sortedExams, child.id);
                        const childTestCount = tests.filter((t) => childSubtree.has(t.examId)).length;
                        return (
                          <div
                            key={child.id}
                            className="p-3.5 border border-slate-200 hover:border-[#1D4ED8]/40 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                          >
                            <div
                              onClick={() => setSelectedExamId(child.id)}
                              className="min-w-0 flex-1 cursor-pointer"
                            >
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-semibold text-[#1D4ED8]">
                                  {child.shortCode}
                                </span>
                                <span className="text-slate-300">·</span>
                                <span className="text-slate-500">
                                  {getNodeTypeLabel(child.nodeType)}
                                </span>
                                <span className="text-slate-300">·</span>
                                <span className="font-mono tabular-nums text-slate-600">
                                  {childGrandChildren.length > 0
                                    ? `${childGrandChildren.length} sub-exam(s) · `
                                    : ''}
                                  {childTestCount} tests
                                </span>
                              </div>
                              <p className="mt-1 text-sm font-bold text-slate-900 truncate">
                                {child.name}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedExamId(child.id);
                                  window.setTimeout(() => setInspectorTab('settings'), 0);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedExamId(child.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                Open
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: TESTS FOR SELECTED EXAM (TOPIC-WISE, SECTIONAL, FULL-LENGTH) */}
              {inspectorTab === 'tests' && (
                <div className="space-y-4">
                  {/* Toolbar */}
                  <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        {(
                          [
                            { id: 'all', label: `All (${selectedExamTests.length})` },
                            {
                              id: 'subject',
                              label: `Topic-Wise (${
                                selectedExamTests.filter((t) => t.testType === 'subject').length
                              })`,
                            },
                            {
                              id: 'sectional',
                              label: `Sectional (${
                                selectedExamTests.filter((t) => t.testType === 'sectional').length
                              })`,
                            },
                            {
                              id: 'full',
                              label: `Full-Length (${
                                selectedExamTests.filter((t) => t.testType === 'full').length
                              })`,
                            },
                            {
                              id: 'pyp',
                              label: `PYP (${
                                selectedExamTests.filter((t) => t.testType === 'pyp').length
                              })`,
                            },
                          ] as { id: 'all' | TestType; label: string }[]
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setTestTypeFilter(f.id)}
                            className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                              testTypeFilter === f.id
                                ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="search"
                            value={testSearch}
                            onChange={(e) => setTestSearch(e.target.value)}
                            placeholder="Filter tests..."
                            className="w-40 pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => openNewTestDraft()}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          New Test
                        </button>
                      </div>
                    </div>

                    {selectedTestIds.length > 0 && (
                      <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-700">
                          {selectedTestIds.length} test(s) selected
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleBulkPublish(true)}
                            className="px-2.5 py-1 text-xs font-semibold text-[#059669] bg-emerald-50 border border-emerald-200 rounded-md cursor-pointer"
                          >
                            Publish Selected
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleBulkPublish(false)}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-md cursor-pointer"
                          >
                            Move to Draft
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedTestIds([])}
                            className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Speed Test Create / Edit Form */}
                  {testDraft && (
                    <form
                      onSubmit={(e) => void handleSaveTest(e)}
                      className="bg-white border border-[#1D4ED8]/40 rounded-xl p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-slate-900">
                          {testDraft.id ? 'Edit Mock Test' : `Create Test in ${selectedExam.name}`}
                        </h4>
                        <button
                          type="button"
                          onClick={() => setTestDraft(null)}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Test Title
                          </label>
                          <input
                            type="text"
                            required
                            value={testDraft.title}
                            onChange={(e) => setTestDraft({ ...testDraft, title: e.target.value })}
                            placeholder="e.g. Simplification & Number Series Speed Drill"
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                          />
                        </div>

                        {testDraft.id && (
                          <div className="sm:col-span-2">
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Assigned Exam (Move Test to Any Exam Anytime)
                            </label>
                            <select
                              value={testDraft.examId}
                              onChange={(e) =>
                                setTestDraft({ ...testDraft, examId: e.target.value })
                              }
                              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                            >
                              {sortedExams.map((ex) => (
                                <option key={ex.id} value={ex.id}>
                                  {getExamAncestors(sortedExams, ex.id)
                                    .map((a) => a.name)
                                    .join(' / ')}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Test Format
                          </label>
                          <select
                            value={testDraft.testType}
                            onChange={(e) =>
                              setTestDraft({ ...testDraft, testType: e.target.value as TestType })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                          >
                            <option value="subject">Topic-Wise Test</option>
                            <option value="sectional">Sectional Test</option>
                            <option value="full">Full-Length Test</option>
                            <option value="pyp">Previous Year Paper (PYP)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Subject (for Topic-Wise / Sectional)
                          </label>
                          <select
                            value={testDraft.subjectId}
                            onChange={(e) =>
                              setTestDraft({ ...testDraft, subjectId: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                          >
                            <option value="">None / General</option>
                            {selectedExamSubjects.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Topic / Section Tag
                          </label>
                          <input
                            type="text"
                            value={testDraft.topicLabel}
                            onChange={(e) =>
                              setTestDraft({
                                ...testDraft,
                                topicLabel: e.target.value,
                                sectionLabel: e.target.value || testDraft.sectionLabel,
                              })
                            }
                            placeholder="e.g. Puzzles & Syllogism"
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                          />
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Minutes
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={360}
                              value={testDraft.durationMinutes}
                              onChange={(e) =>
                                setTestDraft({
                                  ...testDraft,
                                  durationMinutes: Number(e.target.value),
                                })
                              }
                              className="w-full px-2.5 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              +Marks
                            </label>
                            <input
                              type="number"
                              step="0.25"
                              min={0.25}
                              value={testDraft.positiveMarks}
                              onChange={(e) =>
                                setTestDraft({
                                  ...testDraft,
                                  positiveMarks: Number(e.target.value),
                                })
                              }
                              className="w-full px-2.5 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              -Neg
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              value={testDraft.negativeMarks}
                              onChange={(e) =>
                                setTestDraft({
                                  ...testDraft,
                                  negativeMarks: Number(e.target.value),
                                })
                              }
                              className="w-full px-2.5 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Expected Cutoff (Optional)
                          </label>
                          <input
                            type="number"
                            step="0.25"
                            min={0}
                            value={testDraft.expectedCutoff}
                            onChange={(e) =>
                              setTestDraft({
                                ...testDraft,
                                expectedCutoff: Number(e.target.value),
                              })
                            }
                            className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Sectional Timers (Optional: Section:Min, ...)
                          </label>
                          <input
                            type="text"
                            value={testDraft.sectionalTimersText}
                            onChange={(e) =>
                              setTestDraft({ ...testDraft, sectionalTimersText: e.target.value })
                            }
                            placeholder="Quant:20, Reasoning:20, English:20"
                            className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Description
                          </label>
                          <textarea
                            rows={2}
                            value={testDraft.description}
                            onChange={(e) =>
                              setTestDraft({ ...testDraft, description: e.target.value })
                            }
                            placeholder="Brief syllabus and difficulty notes..."
                            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                          />
                        </div>
                      </div>

                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center gap-5 text-xs">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={testDraft.isFreeSample}
                              onChange={(e) =>
                                setTestDraft({
                                  ...testDraft,
                                  isFreeSample: e.target.checked,
                                  freePreviewCount: e.target.checked ? 0 : testDraft.freePreviewCount,
                                })
                              }
                              className="accent-[#1D4ED8]"
                            />
                            <span className="font-semibold text-slate-700">
                              Full Free Sample Test (100% Unlocked)
                            </span>
                          </label>
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={testDraft.isDailyDose}
                              onChange={(e) =>
                                setTestDraft({ ...testDraft, isDailyDose: e.target.checked })
                              }
                              className="accent-[#1D4ED8]"
                            />
                            <span className="font-semibold text-slate-700">Daily Free Drill</span>
                          </label>
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={testDraft.isPublished}
                              onChange={(e) =>
                                setTestDraft({ ...testDraft, isPublished: e.target.checked })
                              }
                              className="accent-[#1D4ED8]"
                            />
                            <span className="font-semibold text-slate-700">Published Live</span>
                          </label>
                        </div>

                        {!testDraft.isFreeSample && !testDraft.isDailyDose && (
                          <div className="p-3.5 rounded-lg bg-amber-50/70 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <p className="text-xs font-bold text-slate-900">
                                Free Attempt Questions Before Lock
                              </p>
                              <p className="text-[11px] text-slate-600 mt-0.5">
                                Set <strong>0</strong> to lock all questions until payment, or{' '}
                                <strong>1, 2, 3...</strong> so learners can try the first N
                                questions free while remaining questions stay locked until Pass
                                purchase.
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {[0, 1, 2, 3].map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    setTestDraft({ ...testDraft, freePreviewCount: preset })
                                  }
                                  className={`px-2.5 py-1 text-xs font-mono font-semibold rounded-md border cursor-pointer ${
                                    testDraft.freePreviewCount === preset
                                      ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                                  }`}
                                >
                                  {preset === 0 ? '0 (Lock All)' : `${preset} Free`}
                                </button>
                              ))}
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={testDraft.freePreviewCount}
                                onChange={(e) =>
                                  setTestDraft({
                                    ...testDraft,
                                    freePreviewCount: Math.max(
                                      0,
                                      Math.min(100, Math.floor(Number(e.target.value) || 0))
                                    ),
                                  })
                                }
                                aria-label="Custom free preview question count"
                                className="w-16 px-2 py-1 text-xs font-mono text-center bg-white border border-slate-300 rounded-md"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setTestDraft(null)}
                          className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={saving}
                          className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
                        >
                          {saving ? 'Saving...' : testDraft.id ? 'Update Test' : 'Create Test'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Test List */}
                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {filteredTests.length === 0 ? (
                      <div className="p-8 text-center space-y-3">
                        <p className="text-sm text-slate-600">
                          No tests in this view under <strong>{selectedExam.name}</strong>.
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => openNewTestDraft('subject')}
                            className="px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                          >
                            + Topic-Wise Test
                          </button>
                          <button
                            type="button"
                            onClick={() => openNewTestDraft('sectional')}
                            className="px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                          >
                            + Sectional Test
                          </button>
                          <button
                            type="button"
                            onClick={() => openNewTestDraft('full')}
                            className="px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                          >
                            + Full-Length Test
                          </button>
                        </div>
                      </div>
                    ) : (
                      filteredTests.map((test) => {
                        const checked = selectedTestIds.includes(test.id);
                        const subjectName = subjectsById.get(test.subjectId)?.name;
                        return (
                          <div
                            key={test.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() => toggleTestSelection(test.id)}
                                className="mt-0.5 text-slate-400 hover:text-[#1D4ED8] cursor-pointer shrink-0"
                                aria-label="Select test"
                              >
                                {checked ? (
                                  <CheckSquare className="w-4 h-4 text-[#1D4ED8]" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
                                  <span className="font-sans font-semibold text-[#1D4ED8]">
                                    {TEST_TYPE_LABELS[test.testType]}
                                  </span>
                                  {subjectName && (
                                    <>
                                      <span>·</span>
                                      <span className="font-sans text-slate-600">{subjectName}</span>
                                    </>
                                  )}
                                  <span>·</span>
                                  <span>{test.questionCount} Qs</span>
                                  <span>·</span>
                                  <span>{test.durationMinutes}m</span>
                                  <span>·</span>
                                  <span
                                    className={
                                      test.isFreeSample
                                        ? 'font-sans font-semibold text-[#059669]'
                                        : 'font-sans font-semibold text-[#B45309]'
                                    }
                                  >
                                    {test.isFreeSample
                                      ? 'FREE'
                                      : (test.freePreviewCount ?? 0) > 0
                                      ? `PASS · ${test.freePreviewCount} FREE Q${(test.freePreviewCount ?? 0) === 1 ? '' : 's'}`
                                      : 'PASS ONLY'}
                                  </span>
                                  {!test.isPublished && (
                                    <>
                                      <span>·</span>
                                      <span className="font-sans font-semibold text-slate-400">
                                        DRAFT
                                      </span>
                                    </>
                                  )}
                                </div>
                                <p className="mt-0.5 text-sm font-bold text-slate-900 truncate">
                                  {test.title}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => onOpenQuestionBankForTest(test.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                <FileQuestion className="w-3.5 h-3.5" />
                                Questions ({test.questionCount})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setTestDraft({
                                    id: test.id,
                                    examId: test.examId,
                                    subjectId: test.subjectId || '',
                                    title: test.title,
                                    description: test.description,
                                    testType: test.testType,
                                    sectionLabel: test.sectionLabel,
                                    topicLabel: test.topicLabel || '',
                                    durationMinutes: test.durationMinutes,
                                    positiveMarks: test.positiveMarks,
                                    negativeMarks: test.negativeMarks,
                                    isFreeSample: test.isFreeSample,
                                    freePreviewCount: test.freePreviewCount ?? 0,
                                    isDailyDose: Boolean(test.isDailyDose),
                                    isPublished: test.isPublished,
                                    expectedCutoff: test.expectedCutoff ?? 0,
                                    sectionalTimersText: formatSectionalTimersText(
                                      test.sectionalTimers
                                    ),
                                    benchmarkAvgScore: test.benchmarkAvgScore,
                                    benchmarkTopperScore: test.benchmarkTopperScore,
                                  })
                                }
                                title="Edit test"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDuplicateTest(test)}
                                title="Duplicate test with questions"
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              {onCloneAndRegenerateWithAi && (
                                <button
                                  type="button"
                                  onClick={() => onCloneAndRegenerateWithAi(test)}
                                  title="Clone & Re-Generate fresh questions with AI Architect"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-[#0F172A] bg-[#FEF9C3] hover:bg-[#FACC15] border border-[#FDE68A] rounded-lg cursor-pointer whitespace-nowrap"
                                >
                                  <Sparkles className="w-3.5 h-3.5 text-[#CA8A04]" />
                                  Clone &amp; AI Regen
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleToggleTestPublished(test)}
                                title={test.isPublished ? 'Move to Draft' : 'Publish'}
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                              >
                                {test.isPublished ? (
                                  <Eye className="w-3.5 h-3.5 text-[#059669]" />
                                ) : (
                                  <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </button>
                              {confirmDeleteTestId === test.id ? (
                                <div className="flex items-center gap-1 bg-red-50 border border-red-200 rounded-md px-2 py-0.5 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteTest(test)}
                                    className="font-semibold text-[#DC2626] cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                  <span className="text-slate-300">|</span>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTestId(null)}
                                    className="text-slate-600 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTestId(test.id)}
                                  title="Delete test"
                                  className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-lg cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: SUBJECTS FOR SELECTED EXAM */}
              {inspectorTab === 'subjects' && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
                  <form onSubmit={(e) => void handleQuickAddSubject(e)} className="space-y-2.5">
                    <label className="text-xs font-bold text-slate-900 block">
                      Quick-Add Subject to {selectedExam.name}
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <input
                        type="text"
                        required
                        value={quickSubjectName}
                        onChange={(e) => setQuickSubjectName(e.target.value)}
                        placeholder="e.g. Quantitative Aptitude, Reasoning Ability, General Awareness"
                        className="sm:col-span-5 px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                      <input
                        type="text"
                        value={quickSubjectDesc}
                        onChange={(e) => setQuickSubjectDesc(e.target.value)}
                        placeholder="Key topics (optional)"
                        className="sm:col-span-5 px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                      <button
                        type="submit"
                        disabled={saving || quickSubjectName.trim().length < 2}
                        className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add
                      </button>
                    </div>
                  </form>

                  <div className="pt-3 border-t border-slate-100 divide-y divide-slate-100">
                    {selectedExamSubjects.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        No subjects added to {selectedExam.name} yet. Subjects group your Topic-Wise
                        tests cleanly.
                      </p>
                    ) : (
                      selectedExamSubjects.map((sub) => {
                        const isEditing = editingSubjectId === sub.id;
                        const subTestCount = selectedExamTests.filter(
                          (t) => t.subjectId === sub.id
                        ).length;
                        return (
                          <div
                            key={sub.id}
                            className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            {isEditing ? (
                              <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2">
                                <input
                                  type="text"
                                  value={editSubjectName}
                                  onChange={(e) => setEditSubjectName(e.target.value)}
                                  className="sm:col-span-4 px-2.5 py-1.5 text-xs border border-[#1D4ED8] rounded-md"
                                />
                                <input
                                  type="text"
                                  value={editSubjectDesc}
                                  onChange={(e) => setEditSubjectDesc(e.target.value)}
                                  className="sm:col-span-5 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                                />
                                <div className="sm:col-span-3 flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveEditedSubject(sub)}
                                    className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] rounded-md cursor-pointer"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingSubjectId(null)}
                                    className="px-2 py-1.5 text-xs text-slate-600 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-slate-900">
                                    {sub.name}{' '}
                                    <span className="font-mono text-xs font-normal text-slate-400 tabular-nums ml-1">
                                      ({subTestCount} tests)
                                    </span>
                                  </p>
                                  {sub.description && (
                                    <p className="text-xs text-slate-500 mt-0.5">
                                      {sub.description}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingSubjectId(sub.id);
                                      setEditSubjectName(sub.name);
                                      setEditSubjectDesc(sub.description);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                    Edit
                                  </button>
                                  {confirmDeleteSubjectId === sub.id ? (
                                    <div className="flex items-center gap-1 bg-red-50 border border-red-200 rounded-md px-2 py-0.5 text-[11px]">
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteSubject(sub)}
                                        className="font-semibold text-[#DC2626] cursor-pointer"
                                      >
                                        Delete
                                      </button>
                                      <span className="text-slate-300">|</span>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteSubjectId(null)}
                                        className="text-slate-600 cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteSubjectId(sub.id)}
                                      className="p-1.5 text-slate-400 hover:text-[#DC2626] hover:bg-red-50 rounded-lg cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: NODE DETAILS, HIERARCHY MOVE & APPEARANCE */}
              {inspectorTab === 'settings' && settingsDraft && (
                <form
                  onSubmit={(e) => void handleSaveSettings(e)}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Exam / Category Name
                      </label>
                      <input
                        type="text"
                        required
                        value={settingsDraft.name}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, name: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Short Code
                      </label>
                      <input
                        type="text"
                        required
                        value={settingsDraft.shortCode}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, shortCode: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Parent Exam Node (Move Anywhere in Tree)
                      </label>
                      <select
                        value={settingsDraft.parentId}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, parentId: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      >
                        <option value="">None — Top-Level Root Category</option>
                        {validParentOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {getExamAncestors(sortedExams, opt.id)
                              .map((a) => a.name)
                              .join(' / ')}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Hierarchy Level Type
                      </label>
                      <select
                        value={settingsDraft.nodeType}
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            nodeType: e.target.value as ExamNodeType,
                          })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      >
                        {NODE_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Badge / Subtitle Tag
                      </label>
                      <input
                        type="text"
                        value={settingsDraft.badgeText}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, badgeText: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Domain Tag
                        </label>
                        <select
                          value={settingsDraft.category}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              category: e.target.value as ExamCategory,
                            })
                          }
                          className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg"
                        >
                          {EXAM_CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Sort Order
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={1000}
                          value={settingsDraft.sortOrder}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              sortOrder: Number(e.target.value),
                            })
                          }
                          className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Cover Illustration
                      </label>
                      <select
                        value={settingsDraft.coverKey}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, coverKey: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                      >
                        {COVER_OPTIONS.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Description
                      </label>
                      <textarea
                        rows={2}
                        value={settingsDraft.description}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, description: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settingsDraft.isActive}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, isActive: e.target.checked })
                        }
                        className="accent-[#1D4ED8]"
                      />
                      Visible on Live Website
                    </label>

                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {saving ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
