import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calculator,
  CheckCircle2,
  Clock,
  Eraser,
  Expand,
  Eye,
  EyeOff,
  FileText,
  Flag,
  Globe,
  HelpCircle,
  Info,
  LayoutGrid,
  Loader2,
  Lock,
  Moon,
  Pause,
  PenTool,
  Play,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Star,
  Strikethrough,
  Sun,
  Timer,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ExamPaperLoader, SOFT_EASE, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import {
  getAllowedExamLanguages,
  translateExamQuestion,
  type TranslatedQuestionBundle,
} from '../lib/examLanguages';
import {
  isQuizAudioMuted,
  playCorrectFeedback,
  playCountdownPulseFeedback,
  playIncorrectFeedback,
  setQuizAudioMuted,
} from '../lib/quizAudio';
import {
  clearExamDraft,
  loadExamDraft,
  saveExamDraft,
  saveQuestionIssueReport,
} from '../lib/studyVault';
import {
  createAttemptLockController,
  LOCK_HEARTBEAT_MS,
} from '../lib/attemptLock';
import { captureMonitorEvent } from '../lib/errorMonitor';
import type { UserPreferences } from '../lib/userPreferences';
import type {
  ConfidenceTag,
  ExamCategory,
  ExamHallStyle,
  ExamMode,
  MockTest,
  SanitizedQuestion,
} from '../types/platform';
import { useTestContentGuard } from '../hooks/useTestContentGuard';
import {
  DistortionFreeTable,
  extractInlineMarkdownTable,
  formatExamText,
  normalizeDriveImageUrl,
  parseTableData,
} from '../lib/cbtContentFormatter';
import {
  attachOfflineSyncListeners,
  cacheTestBundle,
  clearOfflineDraft,
  enqueueAttemptSubmission,
  prefetchQuestionImages,
  saveOfflineDraft,
} from '../lib/offlineCbtStore';
import { getAdaptiveDriveImageUrl } from '../lib/resilientFetch';
import { ExamCalculator } from './ExamCalculator';
import { ExamScratchpad } from './ExamScratchpad';
import { TestShieldOverlay } from './TestShieldOverlay';

const MainsQcabRunner = lazy(() => import('./paper/MainsQcabRunner'));
const PrintablePaperModal = lazy(() => import('./paper/PrintablePaperModal'));

export interface ExamSubmissionPayload {
  answers: Record<string, number>;
  durationSeconds: number;
  questionTimes: Record<string, number>;
  bookmarkedIds: string[];
  tabSwitches: number;
  confidenceTags: Record<string, ConfidenceTag>;
  paperHallMode: ExamHallStyle;
}

interface ExamRunnerProps {
  userId?: string | null;
  test: MockTest;
  examName: string;
  examCategory?: ExamCategory | string;
  mode: ExamMode;
  initialHallStyle?: ExamHallStyle;
  initialExamLanguage?: string;
  userPrefs?: UserPreferences;
  questions: SanitizedQuestion[];
  /** Answer key map (questionId -> correctIndex) supplied only in Practice Mode for subtle instant audio feedback */
  practiceAnswerKey?: Record<string, number>;
  /** Optional explanation map (questionId -> { correctIndex, explanation, shortcutTip }) shown only in Practice Mode */
  practiceExplanations?: Record<
    string,
    { correctIndex: number; explanation: string; shortcutTip?: string }
  >;
  totalTestQuestions?: number;
  isPreviewLocked?: boolean;
  loading: boolean;
  submitting: boolean;
  onExit: () => void;
  onUnlockPass?: () => void;
  onSubmit: (payload: ExamSubmissionPayload) => Promise<void>;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

type PaletteStatus = 'not_visited' | 'not_answered' | 'answered' | 'marked' | 'answered_marked';
type FontScale = 'sm' | 'md' | 'lg';

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ExamRunner({
  userId,
  test,
  examName,
  examCategory,
  mode,
  initialExamLanguage = 'en',
  userPrefs,
  questions,
  practiceAnswerKey,
  practiceExplanations,
  totalTestQuestions,
  isPreviewLocked = false,
  loading,
  submitting,
  onExit,
  onUnlockPass,
  onSubmit,
}: ExamRunnerProps) {
  const totalLimitSeconds = Math.max(60, test.durationMinutes * 60);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [confidenceTags, setConfidenceTags] = useState<Record<string, ConfidenceTag>>({});
  const [audioMuted, setAudioMuted] = useState<boolean>(() => isQuizAudioMuted());
  const [visitedIds, setVisitedIds] = useState<Set<string>>(new Set());
  const [markedIds, setMarkedIds] = useState<Set<string>>(new Set());
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [eliminated, setEliminated] = useState<Record<string, number[]>>({});
  const [questionTimes, setQuestionTimes] = useState<Record<string, number>>({});
  const [revealedPracticeIds, setRevealedPracticeIds] = useState<Record<string, boolean>>({});
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  // Clean CBT mode for all standard MCQ tests (Mains QCAB still uses its dedicated runner)
  const resolvedInitialHall: ExamHallStyle =
    test.testStage === 'mains_qcab' ? 'paper_mains' : 'cbt';
  const [hallStyle, setHallStyle] = useState<ExamHallStyle>(resolvedInitialHall);
  const [sealOpen, setSealOpen] = useState<boolean>(false);
  const [omrWarningMsg, setOmrWarningMsg] = useState<string | null>(null);
  const [printableOmrOpen, setPrintableOmrOpen] = useState(false);

  // Clean CBT controls
  const [nightExamMode, setNightExamMode] = useState(
    userPrefs?.paperSurface === 'charcoal' || userPrefs?.theme === 'dark'
  );
  const [fontScale, setFontScale] = useState<FontScale>(userPrefs?.fontScale ?? 'md');
  useEffect(() => {
    if (userPrefs?.fontScale) {
      setFontScale(userPrefs.fontScale);
    }
  }, [userPrefs?.fontScale]);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [paperViewOpen, setPaperViewOpen] = useState(false);
  const [toastNotice, setToastNotice] = useState<{
    message: string;
    tone: 'info' | 'warning' | 'success';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const fiveMinToastShownRef = useRef(false);
  const showToast = useCallback(
    (message: string, tone: 'info' | 'warning' | 'success' = 'info', durationMs = 3200) => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToastNotice({ message, tone });
      if (durationMs > 0) {
        toastTimerRef.current = window.setTimeout(() => {
          setToastNotice(null);
          toastTimerRef.current = null;
        }, durationMs);
      }
    },
    []
  );
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  );
  const [fullscreenLockBroken, setFullscreenLockBroken] = useState(false);
  const [fullscreenUnsupported, setFullscreenUnsupported] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Wrong Answer Key / Option');
  const [reportDetails, setReportDetails] = useState('');
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [restoredDraftBanner, setRestoredDraftBanner] = useState(false);
  const [lockedPaywallOpen, setLockedPaywallOpen] = useState(false);
  const [lockedSectionIndex, setLockedSectionIndex] = useState(0);
  const [pendingSectionAdvanceOpen, setPendingSectionAdvanceOpen] = useState(false);
  const [attemptConflict, setAttemptConflict] = useState(false);
  const lockControllerRef = useRef<ReturnType<typeof createAttemptLockController> | null>(null);
  const attemptIdRef = useRef<string>(`${test.id}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
  const [failedImgUrl, setFailedImgUrl] = useState<string | null>(null);
  const [imgRetryCount, setImgRetryCount] = useState(0);

  // Real-world official exam languages for this specific exam
  const languagePolicy = useMemo(
    () => getAllowedExamLanguages(examName, test.title, examCategory || test.category),
    [examName, test.title, examCategory, test.category]
  );
  const [examLanguage, setExamLanguage] = useState<string>(() => {
    const allowed = getAllowedExamLanguages(examName, test.title, examCategory || test.category)
      .languages.map((l) => l.code);
    return allowed.includes(initialExamLanguage) ? initialExamLanguage : allowed[0] || 'en';
  });
  const [translatedBundles, setTranslatedBundles] = useState<Record<string, TranslatedQuestionBundle>>({});
  const [translatingQuestion, setTranslatingQuestion] = useState(false);

  // Wall-clock deadlines so timer continues even after force-close / device shutdown
  const startedAtMsRef = useRef<number>(Date.now());
  const examEndsAtMsRef = useRef<number>(Date.now() + totalLimitSeconds * 1000);

  const effectiveTotalQuestions = Math.max(
    questions.length,
    totalTestQuestions ?? test.questionCount ?? questions.length
  );
  const lockedQuestionsCount = isPreviewLocked
    ? Math.max(0, effectiveTotalQuestions - questions.length)
    : 0;

  // Derive ordered section groups early so strict sectional lock & per-section timers can share them
  const sectionGroups = useMemo(() => {
    const groups: Array<{
      name: string;
      firstIndex: number;
      lastIndex: number;
      total: number;
      answered: number;
      durationMinutes?: number;
    }> = [];
    const byName = new Map<string, (typeof groups)[number]>();
    questions.forEach((q, idx) => {
      const name = q.sectionName || q.topic || 'General';
      let entry = byName.get(name);
      if (!entry) {
        entry = {
          name,
          firstIndex: idx,
          lastIndex: idx,
          total: 0,
          answered: 0,
          durationMinutes: q.sectionDurationMins,
        };
        byName.set(name, entry);
        groups.push(entry);
      }
      entry.lastIndex = idx;
      entry.total += 1;
      if (!entry.durationMinutes && q.sectionDurationMins) {
        entry.durationMinutes = q.sectionDurationMins;
      }
      if (answers[q.id] !== undefined) entry.answered += 1;
    });
    return groups;
  }, [questions, answers]);

  const [manualStrictSectionLock, setManualStrictSectionLock] = useState(false);

  const strictSectionLock =
    mode === 'timed' &&
    (test.allowSectionSwitching === false || test.sectionLockOneWay === true || manualStrictSectionLock) &&
    sectionGroups.length > 1;
  const activeLockedSection = strictSectionLock
    ? sectionGroups[Math.min(lockedSectionIndex, Math.max(0, sectionGroups.length - 1))]
    : null;

  const [secondsLeft, setSecondsLeft] = useState(totalLimitSeconds);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [tabSwitches, setTabSwitches] = useState(0);
  const [sectionSecondsLeft, setSectionSecondsLeft] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    (test.sectionalTimers || []).forEach((s) => {
      map[s.section] = Math.max(60, Math.floor(s.durationMinutes) * 60);
    });
    return map;
  });

  // Ensure every section in strict sectional lock has an active countdown
  useEffect(() => {
    if (!strictSectionLock || sectionGroups.length === 0) return;
    setSectionSecondsLeft((prev) => {
      let changed = false;
      const next = { ...prev };
      const fallbackPerSection = Math.max(60, Math.floor(totalLimitSeconds / sectionGroups.length));
      sectionGroups.forEach((sec) => {
        const matched = (test.sectionalTimers || []).find(
          (st) =>
            sec.name.toLowerCase().includes(st.section.toLowerCase()) ||
            st.section.toLowerCase().includes(sec.name.toLowerCase())
        );
        const key = matched?.section || sec.name;
        const ruleMins = matched?.durationMinutes || sec.durationMinutes || 0;
        if (next[key] === undefined) {
          next[key] = ruleMins > 0 ? Math.max(60, Math.floor(ruleMins) * 60) : fallbackPerSection;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [strictSectionLock, sectionGroups, test.sectionalTimers, totalLimitSeconds]);

  const autoSubmittedRef = useRef(false);
  const draftLoadedRef = useRef(false);
  const lastTimerAlertSecRef = useRef<number | null>(null);
  const lastSectionAlertKeyRef = useRef<string | null>(null);

  const testGuardActive =
    !submitting &&
    (hallStyle === 'paper_mains' ||
      (!loading && questions.length > 0 && !(hallStyle === 'paper_prelims' && sealOpen)));
  const { privacyVeilActive, shieldNotice, dismissPrivacyVeil } =
    useTestContentGuard(testGuardActive);

  // Refs for stable submission & autosave without resetting intervals every second
  const latestRef = useRef({
    answers,
    elapsedSeconds,
    secondsLeft,
    currentIndex,
    questionTimes,
    markedIds,
    visitedIds,
    bookmarkedIds,
    eliminated,
    tabSwitches,
    confidenceTags,
    hallStyle,
    examLanguage,
  });
  latestRef.current = {
    answers,
    elapsedSeconds,
    secondsLeft,
    currentIndex,
    questionTimes,
    markedIds,
    visitedIds,
    bookmarkedIds,
    eliminated,
    tabSwitches,
    confidenceTags,
    hallStyle,
    examLanguage,
  };

  const persistCurrentDraft = useCallback(() => {
    if (questions.length === 0 || submitting || autoSubmittedRef.current) return;
    const snap = latestRef.current;
    const now = Date.now();
    const liveSecondsLeft =
      mode === 'timed'
        ? Math.max(0, Math.floor((examEndsAtMsRef.current - now) / 1000))
        : snap.secondsLeft;
    saveExamDraft(userId, {
      testId: test.id,
      testTitle: test.title,
      totalQuestions: questions.length,
      mode,
      hallStyle: snap.hallStyle,
      examLanguage: snap.examLanguage,
      currentIndex: snap.currentIndex,
      answers: snap.answers,
      confidenceTags: snap.confidenceTags,
      visitedIds: Array.from(snap.visitedIds),
      markedIds: Array.from(snap.markedIds),
      bookmarkedIds: Array.from(snap.bookmarkedIds),
      eliminated: snap.eliminated,
      questionTimes: snap.questionTimes,
      elapsedSeconds: snap.elapsedSeconds,
      secondsLeft: liveSecondsLeft,
      startedAtMs: startedAtMsRef.current,
      examEndsAtMs: examEndsAtMsRef.current,
      tabSwitches: snap.tabSwitches,
      updatedAt: now,
    });
  }, [questions.length, submitting, userId, test.id, test.title, mode]);

  const currentQuestion = questions[currentIndex];

  // Translate current question + prefetch next question when non-English allowed exam language is active
  useEffect(() => {
    if (loading || !currentQuestion || examLanguage === 'en') {
      setTranslatingQuestion(false);
      return;
    }
    const cacheId = `${examLanguage}::${currentQuestion.id}`;
    const practiceExtra = practiceExplanations?.[currentQuestion.id];
    let cancelled = false;
    if (!translatedBundles[cacheId]) {
      setTranslatingQuestion(true);
    }
    void translateExamQuestion(currentQuestion, examLanguage, practiceExtra).then((bundle) => {
      if (cancelled) return;
      setTranslatedBundles((prev) => ({ ...prev, [cacheId]: bundle }));
      setTranslatingQuestion(false);
    });

    // Background prefetch next question for instant turn-the-page speed
    const nextQ = questions[currentIndex + 1];
    if (nextQ) {
      const nextCacheId = `${examLanguage}::${nextQ.id}`;
      if (!translatedBundles[nextCacheId]) {
        void translateExamQuestion(nextQ, examLanguage, practiceExplanations?.[nextQ.id]).then(
          (nextBundle) => {
            if (cancelled) return;
            setTranslatedBundles((prev) => ({ ...prev, [nextCacheId]: nextBundle }));
          }
        );
      }
    }

    // Prefetch next 1–3 upcoming question images (skips offset 0 because the active <img> already loads it)
    const upcomingImageUrls: string[] = [];
    for (let offset = 1; offset <= 3; offset++) {
      const targetQ = questions[currentIndex + offset];
      if (!targetQ) continue;
      const peerImg =
        !targetQ.imageUrl && targetQ.passageId
          ? questions.find((p) => p.passageId === targetQ.passageId && p.imageUrl)?.imageUrl
          : undefined;
      const rawUrl = targetQ.imageUrl || peerImg;
      if (rawUrl) {
        const normalized = normalizeDriveImageUrl(rawUrl);
        if (normalized) upcomingImageUrls.push(normalized);
      }
    }
    if (upcomingImageUrls.length > 0) {
      prefetchQuestionImages(upcomingImageUrls);
    }

    return () => {
      cancelled = true;
    };
  }, [loading, currentQuestion, currentIndex, questions, examLanguage, practiceExplanations]);

  const releaseFullscreenAndKeyboard = useCallback(() => {
    try {
      const navKb = (
        navigator as Navigator & { keyboard?: { unlock?: () => void } }
      ).keyboard;
      navKb?.unlock?.();
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // Ignore release errors
    }
  }, []);

  const enterLockedFullscreen = useCallback(async () => {
    try {
      if (typeof document !== 'undefined' && document.documentElement.requestFullscreen) {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        }
        setIsFullscreen(true);
        setFullscreenLockBroken(false);
        setFullscreenUnsupported(false);
        const navKb = (
          navigator as Navigator & { keyboard?: { lock?: (keys?: string[]) => Promise<void> } }
        ).keyboard;
        if (navKb?.lock) {
          void navKb.lock(['Escape']).catch(() => {});
        }
      } else {
        setFullscreenUnsupported(true);
        setFullscreenLockBroken(false);
      }
    } catch {
      // Browser/iframe blocked programmatic fullscreen — keep viewport strictly locked (no minimize/exit)
      setFullscreenUnsupported(true);
      setFullscreenLockBroken(false);
    }
  }, []);

  const triggerSubmit = useCallback(
    (opts?: { autoSubmitted?: boolean }) => {
      if (submitting || autoSubmittedRef.current) return;
      autoSubmittedRef.current = true;
      setConfirmOpen(false);
      setPendingSectionAdvanceOpen(false);
      setFullscreenLockBroken(false);
      clearExamDraft(userId, test.id, mode);
      void clearOfflineDraft(test.id, userId || 'anon');
      lockControllerRef.current?.release();
      releaseFullscreenAndKeyboard();
      const submitPayload: ExamSubmissionPayload = {
        answers: latestRef.current.answers,
        durationSeconds: Math.max(1, latestRef.current.elapsedSeconds),
        questionTimes: latestRef.current.questionTimes,
        bookmarkedIds: Array.from(latestRef.current.bookmarkedIds),
        tabSwitches: latestRef.current.tabSwitches,
        confidenceTags: latestRef.current.confidenceTags,
        paperHallMode: latestRef.current.hallStyle,
      };
      // Queue idempotent server-side timestamp verification with automatic offline retry & Background Sync
      const isCurrentlyOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      void enqueueAttemptSubmission({
        clientAttemptId: attemptIdRef.current,
        testId: test.id,
        userId: userId || 'anon',
        submittedAtClient: new Date().toISOString(),
        tabSwitchCount: submitPayload.tabSwitches,
        answersCount: Object.keys(submitPayload.answers).length,
        totalQuestions: questions.length,
        elapsedSeconds: submitPayload.durationSeconds,
        sectionTimes: latestRef.current.questionTimes,
        payload: { testId: test.id },
      });
      const execute = () => {
        void onSubmit(submitPayload).catch((err) => {
          captureMonitorEvent({
            severity: 'CRITICAL',
            category: 'Backend',
            source: 'exam_submit',
            errorCode: 'TEST_SUBMIT_FAILED',
            summary: `Test submission failed for "${test.title}": ${err instanceof Error ? err.message : 'Unknown error'}`,
            affected: { exam: examName || test.category, testId: test.id },
            role: 'Student',
            context: {
              stack: err instanceof Error ? err.stack : undefined,
              actionContext: 'Submitting test answers',
              extra: `Answered ${Object.keys(submitPayload.answers).length}/${questions.length}`,
            },
          });
        });
      };
      if (isCurrentlyOffline) {
        showToast('Submitted Locally — Will Sync When Online.', 'warning', 4500);
        window.setTimeout(execute, 700);
      } else if (opts?.autoSubmitted) {
        showToast('Time is up — auto-submitting your test now.', 'warning', 4000);
        window.setTimeout(execute, 900);
      } else {
        execute();
      }
    },
    [onSubmit, submitting, userId, test.id, mode, releaseFullscreenAndKeyboard, showToast]
  );

  // Auto-recover saved session draft after force-close, tab kill, or device shutdown
  // Wall-clock deadline keeps running even while the browser/computer is closed!
  useEffect(() => {
    if (loading || questions.length === 0 || draftLoadedRef.current) return;
    draftLoadedRef.current = true;
    const saved = loadExamDraft(userId, test.id, mode);
    const now = Date.now();
    if (saved && (saved.elapsedSeconds >= 1 || Object.keys(saved.answers || {}).length > 0 || saved.examEndsAtMs)) {
      const restoredAnswers = saved.answers || {};
      const restoredEndsAt =
        typeof saved.examEndsAtMs === 'number' && saved.examEndsAtMs > 0
          ? saved.examEndsAtMs
          : (saved.updatedAt || now) + Math.max(0, saved.secondsLeft) * 1000;
      const restoredStartedAt =
        typeof saved.startedAtMs === 'number' && saved.startedAtMs > 0
          ? saved.startedAtMs
          : restoredEndsAt - totalLimitSeconds * 1000;

      startedAtMsRef.current = restoredStartedAt;
      examEndsAtMsRef.current = restoredEndsAt;

      const wallRemaining = Math.max(0, Math.floor((restoredEndsAt - now) / 1000));
      const wallElapsed = Math.max(
        saved.elapsedSeconds || 0,
        Math.min(totalLimitSeconds, Math.floor((now - restoredStartedAt) / 1000))
      );

      setCurrentIndex(Math.min(saved.currentIndex, Math.max(0, questions.length - 1)));
      setAnswers(restoredAnswers);
      if (saved.confidenceTags) setConfidenceTags(saved.confidenceTags);
      if (Array.isArray(saved.visitedIds) && saved.visitedIds.length > 0) {
        setVisitedIds(new Set(saved.visitedIds));
      }
      setMarkedIds(new Set(saved.markedIds || []));
      setBookmarkedIds(new Set(saved.bookmarkedIds || []));
      setEliminated(saved.eliminated || {});
      setQuestionTimes(saved.questionTimes || {});
      setElapsedSeconds(wallElapsed);
      setHallStyle(test.testStage === 'mains_qcab' ? 'paper_mains' : 'cbt');
      setSealOpen(false);
      if (saved.examLanguage) {
        const allowedCodes = languagePolicy.languages.map((l) => l.code);
        if (allowedCodes.includes(saved.examLanguage)) {
          setExamLanguage(saved.examLanguage);
        }
      }
      setTabSwitches(saved.tabSwitches || 0);

      if (mode === 'timed') {
        setSecondsLeft(Math.min(totalLimitSeconds, wallRemaining));
        if (wallRemaining <= 0) {
          latestRef.current = {
            ...latestRef.current,
            answers: restoredAnswers,
            elapsedSeconds: totalLimitSeconds,
            secondsLeft: 0,
            questionTimes: saved.questionTimes || {},
            bookmarkedIds: new Set(saved.bookmarkedIds || []),
            tabSwitches: saved.tabSwitches || 0,
            confidenceTags: saved.confidenceTags || {},
            hallStyle: 'cbt',
          };
          window.setTimeout(() => triggerSubmit({ autoSubmitted: true }), 120);
          return;
        }
      }

      setRestoredDraftBanner(true);
      window.setTimeout(() => setRestoredDraftBanner(false), 6000);
    } else {
      startedAtMsRef.current = now;
      examEndsAtMsRef.current = now + totalLimitSeconds * 1000;
      persistCurrentDraft();
    }
  }, [
    loading,
    questions.length,
    userId,
    test.id,
    mode,
    totalLimitSeconds,
    languagePolicy.languages,
    triggerSubmit,
    persistCurrentDraft,
  ]);

  // Instant auto-save on every answer / mark / visit / elimination / navigation / language change
  useEffect(() => {
    attachOfflineSyncListeners();
  }, []);

  // Pre-cache current test JSON, passageData, and tableData into IndexedDB for 0ms offline reload
  useEffect(() => {
    if (loading || questions.length === 0) return;
    void cacheTestBundle(test.id, {
      testId: test.id,
      title: test.title,
      cachedAt: Date.now(),
      questions,
    });
  }, [loading, test.id, test.title, questions]);

  useEffect(() => {
    if (loading || questions.length === 0 || submitting || !draftLoadedRef.current) return;
    persistCurrentDraft();
    void saveOfflineDraft({
      testId: test.id,
      userId: userId || 'anon',
      updatedAt: Date.now(),
      answers,
      markedForReview: Array.from(markedIds),
      visitedIds: Array.from(visitedIds),
      currentIndex,
      elapsedSeconds,
      activeSectionIndex: lockedSectionIndex,
      tabSwitchCount: tabSwitches,
    });
  }, [
    loading,
    questions.length,
    submitting,
    test.id,
    userId,
    answers,
    visitedIds,
    markedIds,
    bookmarkedIds,
    eliminated,
    confidenceTags,
    currentIndex,
    examLanguage,
    elapsedSeconds,
    lockedSectionIndex,
    tabSwitches,
    persistCurrentDraft,
  ]);

  // Continuous 5-second auto-save + synchronous save on force-close / shutdown / tab hide
  useEffect(() => {
    if (loading || questions.length === 0 || submitting) return;
    const id = window.setInterval(() => {
      persistCurrentDraft();
    }, 5000);
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      persistCurrentDraft();
      if (!autoSubmittedRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const onPageHide = () => persistCurrentDraft();
    const onVisSave = () => {
      if (document.hidden) persistCurrentDraft();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisSave);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisSave);
    };
  }, [loading, questions.length, submitting, persistCurrentDraft]);

  // Mark visited questions
  useEffect(() => {
    if (!currentQuestion) return;
    setVisitedIds((prev) => {
      if (prev.has(currentQuestion.id)) return prev;
      const next = new Set(prev);
      next.add(currentQuestion.id);
      return next;
    });
  }, [currentQuestion]);

  // Focus integrity tracker in Timed Exam Mode
  useEffect(() => {
    if (loading || mode !== 'timed' || submitting) return;
    const onVisibilityChange = () => {
      if (document.hidden) {
        setTabSwitches((prev) => prev + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [loading, mode, submitting]);

  const advanceToNextLockedSection = useCallback(() => {
    if (!strictSectionLock) return;
    if (lockedSectionIndex + 1 < sectionGroups.length) {
      const prevSecName = sectionGroups[lockedSectionIndex]?.name || 'Previous section';
      const nextSecIdx = lockedSectionIndex + 1;
      const nextSecName = sectionGroups[nextSecIdx]?.name || 'Next section';
      setLockedSectionIndex(nextSecIdx);
      setCurrentIndex(sectionGroups[nextSecIdx].firstIndex);
      showToast(`${prevSecName} locked — moving to ${nextSecName}.`, 'info', 3500);
    } else {
      triggerSubmit({ autoSubmitted: true });
    }
  }, [strictSectionLock, lockedSectionIndex, sectionGroups, triggerSubmit, showToast]);

  // Single-active-attempt guard: block opening the same test simultaneously in a second tab
  useEffect(() => {
    if (loading || questions.length === 0 || submitting) return;
    const controller = createAttemptLockController(userId || 'guest', test.id);
    lockControllerRef.current = controller;

    const acquired = controller.acquire(false);
    setAttemptConflict(!acquired);
    if (!acquired) {
      captureMonitorEvent({
        severity: 'INFO',
        category: 'User',
        source: 'attempt_lock',
        errorCode: 'DUPLICATE_TAB_BLOCKED',
        summary: `Blocked duplicate open tab for "${test.title}" to protect timer and autosaves.`,
        affected: { exam: examName || test.category, testId: test.id },
        role: 'Student',
      });
    }

    const unsubscribe = controller.subscribe(() => {
      setAttemptConflict(true);
    });

    const handlePageExit = () => {
      controller.release();
    };
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);

    return () => {
      unsubscribe();
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      controller.release();
      if (lockControllerRef.current === controller) {
        lockControllerRef.current = null;
      }
    };
  }, [loading, questions.length, submitting, userId, test.id]);

  // Send heartbeat only while this tab owns the active attempt lock
  useEffect(() => {
    if (loading || questions.length === 0 || submitting || attemptConflict) return;
    const id = window.setInterval(() => {
      lockControllerRef.current?.heartbeat();
    }, LOCK_HEARTBEAT_MS);
    return () => window.clearInterval(id);
  }, [loading, questions.length, submitting, attemptConflict]);

  // Master 1-second wall-clock timer + per-question stopwatch + per-section countdown
  useEffect(() => {
    if (loading || questions.length === 0 || submitting || paused || attemptConflict || sealOpen || hallStyle === 'paper_mains') return;
    const currentQ = questions[currentIndex];
    const currentQId = currentQ?.id;
    const currentSecLabel = currentQ?.sectionName || currentQ?.topic || '';
    const matchedTimerKey =
      mode === 'timed' && currentQ && (strictSectionLock || (test.sectionalTimers && test.sectionalTimers.length > 1))
        ? (test.sectionalTimers || []).find(
            (s) =>
              s.section.toLowerCase() === currentSecLabel.toLowerCase() ||
              currentSecLabel.toLowerCase().includes(s.section.toLowerCase()) ||
              s.section.toLowerCase().includes(currentSecLabel.toLowerCase())
          )?.section || (strictSectionLock ? activeLockedSection?.name : undefined)
        : undefined;

    const interval = window.setInterval(() => {
      if (mode === 'timed') {
        const wallRem = Math.max(0, Math.floor((examEndsAtMsRef.current - Date.now()) / 1000));
        const wallElap = Math.max(0, totalLimitSeconds - wallRem);
        setElapsedSeconds(wallElap);
        setSecondsLeft(wallRem);
        if (wallRem <= 0) {
          window.clearInterval(interval);
          triggerSubmit({ autoSubmitted: true });
          return;
        }
        if (wallRem <= 300 && !fiveMinToastShownRef.current && totalLimitSeconds > 300) {
          fiveMinToastShownRef.current = true;
          showToast('5 minutes remaining. Review your marked questions before time runs out.', 'warning', 5000);
        }
        if (lastTimerAlertSecRef.current !== wallRem) {
          if (wallRem === 300 || wallRem === 120 || wallRem === 60 || wallRem === 30) {
            lastTimerAlertSecRef.current = wallRem;
            playCountdownPulseFeedback('warning', audioMuted);
          } else if (wallRem === 10 || (wallRem <= 5 && wallRem >= 1)) {
            lastTimerAlertSecRef.current = wallRem;
            playCountdownPulseFeedback('urgent', audioMuted);
          }
        }
      } else {
        setElapsedSeconds((prev) => prev + 1);
      }
      if (currentQId && (typeof document === 'undefined' || !document.hidden)) {
        setQuestionTimes((prev) => ({
          ...prev,
          [currentQId]: (prev[currentQId] ?? 0) + 1,
        }));
      }
      if (matchedTimerKey) {
        setSectionSecondsLeft((prev) => {
          const cur = prev[matchedTimerKey] ?? 0;
          const nextRem = cur - 1;
          if (cur <= 1) {
            if (strictSectionLock) {
              window.setTimeout(() => advanceToNextLockedSection(), 0);
            }
            return { ...prev, [matchedTimerKey]: 0 };
          }
          const alertToken = `${matchedTimerKey}:${nextRem}`;
          if (lastSectionAlertKeyRef.current !== alertToken) {
            if (nextRem === 60) {
              lastSectionAlertKeyRef.current = alertToken;
              playCountdownPulseFeedback('warning', audioMuted);
            } else if (nextRem === 10 || (nextRem <= 3 && nextRem >= 1)) {
              lastSectionAlertKeyRef.current = alertToken;
              playCountdownPulseFeedback('urgent', audioMuted);
            }
          }
          return { ...prev, [matchedTimerKey]: nextRem };
        });
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [
    loading,
    questions,
    currentIndex,
    submitting,
    paused,
    attemptConflict,
    sealOpen,
    hallStyle,
    mode,
    totalLimitSeconds,
    triggerSubmit,
    test.sectionalTimers,
    strictSectionLock,
    activeLockedSection?.name,
    advanceToNextLockedSection,
    audioMuted,
    showToast,
  ]);

  const getQuestionStatus = useCallback(
    (qId: string): PaletteStatus => {
      const hasAns = answers[qId] !== undefined;
      const isMarked = markedIds.has(qId);
      const isVisited = visitedIds.has(qId);
      if (hasAns && isMarked) return 'answered_marked';
      if (isMarked) return 'marked';
      if (hasAns) return 'answered';
      if (isVisited) return 'not_answered';
      return 'not_visited';
    },
    [answers, markedIds, visitedIds]
  );

  // Authentic 5-state TCS-iON / NTA / IBPS live counters
  const stats = useMemo(() => {
    let answered = 0;
    let notAnswered = 0;
    let marked = 0;
    let answeredMarked = 0;
    let notVisited = 0;
    questions.forEach((q) => {
      const st = getQuestionStatus(q.id);
      if (st === 'answered') answered += 1;
      else if (st === 'answered_marked') answeredMarked += 1;
      else if (st === 'marked') marked += 1;
      else if (st === 'not_answered') notAnswered += 1;
      else notVisited += 1;
    });
    return { answered, notAnswered, marked, answeredMarked, notVisited };
  }, [questions, getQuestionStatus]);

  // Strict Full-Screen Lock enforcement: enter on start, block Escape, lock curtain if exited
  useEffect(() => {
    if (loading || questions.length === 0 || submitting || autoSubmittedRef.current) return;
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      void enterLockedFullscreen();
    } else if (typeof document !== 'undefined' && document.fullscreenElement) {
      setIsFullscreen(true);
      setFullscreenLockBroken(false);
    }
  }, [loading, questions.length, submitting, enterLockedFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsFullscreen(activeFs);
      if (!activeFs && !submitting && !autoSubmittedRef.current && questions.length > 0) {
        setFullscreenLockBroken(true);
      } else if (activeFs) {
        setFullscreenLockBroken(false);
      }
    };
    const onCaptureEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'F11') {
        e.preventDefault();
        e.stopPropagation();
        if (!submitting && !autoSubmittedRef.current && !fullscreenUnsupported && !document.fullscreenElement) {
          setFullscreenLockBroken(true);
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onCaptureEscape, true);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onCaptureEscape, true);
    };
  }, [submitting, questions.length, fullscreenUnsupported]);

  useEffect(() => {
    return () => {
      releaseFullscreenAndKeyboard();
    };
  }, [releaseFullscreenAndKeyboard]);

  const isIndexInActiveSection = useCallback(
    (idx: number) => {
      if (!strictSectionLock || !activeLockedSection) return true;
      const q = questions[idx];
      return (q?.sectionName || q?.topic || 'General') === activeLockedSection.name;
    },
    [strictSectionLock, activeLockedSection, questions]
  );

  const getAdjacentIndex = useCallback(
    (fromIdx: number, direction: 1 | -1): number | null => {
      let probe = fromIdx + direction;
      while (probe >= 0 && probe < questions.length) {
        if (isIndexInActiveSection(probe)) return probe;
        probe += direction;
      }
      return null;
    },
    [questions.length, isIndexInActiveSection]
  );

  const selectOption = useCallback(
    (optIndex: number, targetQuestionId?: string) => {
      const qId = targetQuestionId ?? currentQuestion?.id;
      if (!qId || paused) return;
      // OMR Discipline Warning in Prelims Paper Hall mode when modifying an already-darkened bubble
      const previousAns = answers[qId];
      if (
        hallStyle === 'paper_prelims' &&
        (userPrefs?.omrDisciplineWarning ?? true) &&
        previousAns !== undefined &&
        previousAns !== optIndex
      ) {
        setOmrWarningMsg(
          `OMR Discipline Alert: Changed (${OPTION_LETTERS[previousAns]}) → (${OPTION_LETTERS[optIndex]}). In real UPSC Prelims, inked OMR bubbles cannot be erased.`
        );
        window.setTimeout(() => setOmrWarningMsg(null), 4500);
      }
      // If user picks an eliminated option, un-eliminate it cleanly
      setEliminated((prev) => {
        const list = prev[qId];
        if (!list || !list.includes(optIndex)) return prev;
        return { ...prev, [qId]: list.filter((i) => i !== optIndex) };
      });
      setAnswers((prev) => ({ ...prev, [qId]: optIndex }));
      if (
        mode === 'practice' &&
        revealedPracticeIds[qId] &&
        practiceAnswerKey &&
        typeof practiceAnswerKey[qId] === 'number'
      ) {
        if (optIndex === practiceAnswerKey[qId]) {
          playCorrectFeedback(audioMuted);
        } else {
          playIncorrectFeedback(audioMuted);
        }
      }
    },
    [
      currentQuestion,
      paused,
      answers,
      hallStyle,
      userPrefs?.omrDisciplineWarning,
      mode,
      practiceAnswerKey,
      revealedPracticeIds,
      audioMuted,
    ]
  );

  const toggleConfidenceTag = useCallback(
    (tag: ConfidenceTag) => {
      if (!currentQuestion || paused) return;
      setConfidenceTags((prev) => {
        if (prev[currentQuestion.id] === tag) {
          const next = { ...prev };
          delete next[currentQuestion.id];
          return next;
        }
        return { ...prev, [currentQuestion.id]: tag };
      });
    },
    [currentQuestion, paused]
  );

  const toggleEliminateOption = useCallback(
    (optIndex: number) => {
      if (!currentQuestion || paused) return;
      setEliminated((prev) => {
        const list = prev[currentQuestion.id] ?? [];
        const exists = list.includes(optIndex);
        const nextList = exists ? list.filter((i) => i !== optIndex) : [...list, optIndex];
        return { ...prev, [currentQuestion.id]: nextList };
      });
      // If eliminating the currently selected answer, clear selection too
      setAnswers((prev) => {
        if (prev[currentQuestion.id] !== optIndex) return prev;
        const next = { ...prev };
        delete next[currentQuestion.id];
        return next;
      });
    },
    [currentQuestion, paused]
  );

  const clearResponse = useCallback(() => {
    if (!currentQuestion) return;
    if (
      hallStyle === 'paper_prelims' &&
      (userPrefs?.omrDisciplineWarning ?? true) &&
      answers[currentQuestion.id] !== undefined
    ) {
      setOmrWarningMsg(
        'OMR Discipline Note: Cleared bubble digitally. On real paper OMR, double-marking invalidates the response.'
      );
      window.setTimeout(() => setOmrWarningMsg(null), 4000);
    }
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[currentQuestion.id];
      return next;
    });
    setConfidenceTags((prev) => {
      if (!prev[currentQuestion.id]) return prev;
      const next = { ...prev };
      delete next[currentQuestion.id];
      return next;
    });
  }, [currentQuestion, hallStyle, userPrefs?.omrDisciplineWarning, answers]);

  const saveAndNext = useCallback(() => {
    if (!currentQuestion) return;
    setMarkedIds((prev) => {
      if (!prev.has(currentQuestion.id)) return prev;
      const next = new Set(prev);
      next.delete(currentQuestion.id);
      return next;
    });
    const nextIdx = getAdjacentIndex(currentIndex, 1);
    if (nextIdx !== null) {
      setCurrentIndex(nextIdx);
    }
  }, [currentQuestion, currentIndex, getAdjacentIndex]);

  const saveAndMarkForReview = useCallback(() => {
    if (!currentQuestion) return;
    if (answers[currentQuestion.id] === undefined) {
      showToast('Select an option first to save & mark for review.', 'info', 2600);
      return;
    }
    setMarkedIds((prev) => {
      const next = new Set(prev);
      next.add(currentQuestion.id);
      return next;
    });
    showToast('Answer saved and marked for review.', 'success', 2200);
    const nextIdx = getAdjacentIndex(currentIndex, 1);
    if (nextIdx !== null) {
      setCurrentIndex(nextIdx);
    }
  }, [currentQuestion, answers, currentIndex, getAdjacentIndex, showToast]);

  const markForReviewAndNext = useCallback(() => {
    if (!currentQuestion) return;
    setMarkedIds((prev) => {
      const next = new Set(prev);
      next.add(currentQuestion.id);
      return next;
    });
    const nextIdx = getAdjacentIndex(currentIndex, 1);
    if (nextIdx !== null) {
      setCurrentIndex(nextIdx);
    }
  }, [currentQuestion, currentIndex, getAdjacentIndex]);

  const toggleBookmark = useCallback(() => {
    if (!currentQuestion) return;
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(currentQuestion.id)) next.delete(currentQuestion.id);
      else next.add(currentQuestion.id);
      return next;
    });
  }, [currentQuestion]);

  // Keyboard shortcuts
  useEffect(() => {
    if (loading || !currentQuestion || confirmOpen || paused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShortcutsOpen(false);
        setInstructionsOpen(false);
        setCalculatorOpen(false);
        setScratchpadOpen(false);
        setPaperViewOpen(false);
        setReportModalOpen(false);
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        selectOption(Number(e.key) - 1);
      } else if (['a', 'b', 'c', 'd'].includes(e.key.toLowerCase()) && !e.ctrlKey && !e.metaKey) {
        const idx = ['a', 'b', 'c', 'd'].indexOf(e.key.toLowerCase());
        if (idx >= 0) selectOption(idx);
      } else if (e.key.toLowerCase() === 's' || e.key.toLowerCase() === 'n') {
        e.preventDefault();
        saveAndNext();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        markForReviewAndNext();
      } else if (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'x' || e.key === 'Delete') {
        e.preventDefault();
        clearResponse();
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        toggleBookmark();
      } else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setMarkedIds((prev) => {
          const next = new Set(prev);
          if (next.has(currentQuestion.id)) next.delete(currentQuestion.id);
          else next.add(currentQuestion.id);
          return next;
        });
      } else if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const prevIdx = getAdjacentIndex(currentIndex, -1);
        if (prevIdx !== null) setCurrentIndex(prevIdx);
      } else if (e.key === 'ArrowRight') {
        const nextIdx = getAdjacentIndex(currentIndex, 1);
        if (nextIdx !== null) setCurrentIndex(nextIdx);
      } else if (e.key === 'ArrowLeft') {
        const prevIdx = getAdjacentIndex(currentIndex, -1);
        if (prevIdx !== null) setCurrentIndex(prevIdx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    loading,
    currentQuestion,
    confirmOpen,
    paused,
    selectOption,
    saveAndNext,
    markForReviewAndNext,
    clearResponse,
    toggleBookmark,
    currentIndex,
    getAdjacentIndex,
  ]);

  // Lazy-loaded UPSC Mains QCAB Mode view
  if (hallStyle === 'paper_mains') {
    return (
      <>
        <TestShieldOverlay
          privacyVeilActive={privacyVeilActive}
          shieldNotice={shieldNotice}
          onDismissVeil={dismissPrivacyVeil}
        />
        <div className={privacyVeilActive ? 'blur-xl pointer-events-none select-none' : ''}>
          <Suspense
            fallback={
              <div className="min-h-[100dvh] bg-[#FAF8F5] dark:bg-[#0B1120] flex items-center justify-center p-6 pb-safe">
                <div className="flex items-center gap-2.5 text-sm font-semibold text-[#0F172A] dark:text-white">
                  <Loader2 className="w-5 h-5 animate-spin text-[#EAB308]" />
                  Loading UPSC Mains QCAB Booklet...
                </div>
              </div>
            }
          >
            <MainsQcabRunner
              paperTitle={test.title}
              prompts={test.mainsPrompts}
              initialPaperSurface={nightExamMode ? 'charcoal' : 'paper'}
              onSwitchToPrelims={
                questions.length > 0 ? () => setHallStyle('paper_prelims') : undefined
              }
              onExit={onExit}
            />
          </Suspense>
        </div>
      </>
    );
  }

  if (loading) {
    return <ExamPaperLoader title={test.title} />;
  }

  if (attemptConflict) {
    return (
      <div className="min-h-[100dvh] bg-[var(--sv-canvas)] flex items-center justify-center p-6 pb-safe">
        <div className="max-w-md w-full sv-card p-7 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="font-display text-xl font-extrabold text-[var(--sv-ink)]">
              Test Active in Another Tab
            </h2>
            <p className="text-sm text-[var(--sv-ink-muted)] leading-relaxed">
              To keep your countdown timer and autosave log conflict-free, only one active session is allowed for <span className="font-semibold text-[var(--sv-ink)]">{test.title}</span> at a time.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                lockControllerRef.current?.acquire(true);
                setAttemptConflict(false);
              }}
              className="w-full sm:w-auto px-4 h-10 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-xs font-extrabold cursor-pointer transition-colors"
            >
              Take Over in This Tab
            </button>
            <button
              type="button"
              onClick={onExit}
              className="w-full sm:w-auto px-4 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (questions.length === 0 || !currentQuestion) {
    return (
      <div className="min-h-[100dvh] bg-[var(--sv-canvas)] flex items-center justify-center p-6 pb-safe">
        <div className="max-w-md w-full sv-card p-8 text-center space-y-4">
          <h2 className="font-display text-lg font-bold text-[var(--sv-ink)]">No questions available</h2>
          <p className="text-sm text-[var(--sv-ink-muted)]">
            This test does not contain any published questions yet.
          </p>
          <button
            type="button"
            onClick={onExit}
            className="px-5 h-10 text-sm font-bold text-white dark:text-[#070C18] bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#FACC15] dark:hover:bg-[#EAB308] rounded-xl cursor-pointer transition-colors"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const paperCodeLabel = 'CBT';

  const answeredCount = Object.keys(answers).length;
  const progressPct = questions.length > 0 ? (answeredCount / questions.length) * 100 : 0;
  const selectedForCurrent = answers[currentQuestion.id];
  const confidenceForCurrent = confidenceTags[currentQuestion.id];
  const eliminatedForCurrent = eliminated[currentQuestion.id] ?? [];
  const isCurrentBookmarked = bookmarkedIds.has(currentQuestion.id);
  const currentQSeconds = questionTimes[currentQuestion.id] ?? 0;
  const prevQuestionIdx = getAdjacentIndex(currentIndex, -1);
  const nextQuestionIdx = getAdjacentIndex(currentIndex, 1);
  const activeTranslatedBundle =
    examLanguage !== 'en'
      ? translatedBundles[`${examLanguage}::${currentQuestion.id}`]
      : undefined;
  const useSheetAltLang =
    examLanguage !== 'en' &&
    Boolean(currentQuestion.promptAltLang?.trim() || currentQuestion.optionsAlt?.some(Boolean));
  const currentPassageId =
    typeof currentQuestion.passageId === 'string' ? currentQuestion.passageId.trim() : '';
  const sharedPassagePeer = currentPassageId
    ? questions.find(
        (q) =>
          typeof q.passageId === 'string' &&
          q.passageId.trim() === currentPassageId &&
          (q.passageOrSetData?.trim() || q.tableData?.trim() || q.imageUrl?.trim())
      )
    : undefined;
  const displayPassage =
    activeTranslatedBundle?.passageOrSetData ??
    currentQuestion.passageOrSetData ??
    sharedPassagePeer?.passageOrSetData ??
    '';
  const displayPrompt =
    String(
      (useSheetAltLang && currentQuestion.promptAltLang?.trim()
        ? currentQuestion.promptAltLang
        : activeTranslatedBundle?.prompt) ??
        currentQuestion.prompt ??
        ''
    );
  const displayStatements = Array.isArray(activeTranslatedBundle?.statements ?? currentQuestion.statements)
    ? (activeTranslatedBundle?.statements ?? currentQuestion.statements)
    : undefined;
  const rawDisplayOptions =
    (useSheetAltLang && Array.isArray(currentQuestion.optionsAlt) && currentQuestion.optionsAlt.some(Boolean)
      ? currentQuestion.optionsAlt
      : activeTranslatedBundle?.options) ?? currentQuestion.options;
  const displayOptions = Array.isArray(rawDisplayOptions) ? rawDisplayOptions : [];
  const displayTableDataRaw =
    (typeof currentQuestion.tableData === 'string' ? currentQuestion.tableData.trim() : '') ||
    (typeof sharedPassagePeer?.tableData === 'string' ? sharedPassagePeer.tableData.trim() : '') ||
    '';
  const displayTableParsed = displayTableDataRaw ? parseTableData(displayTableDataRaw) : null;
  const inlineTableExtract = !displayTableParsed && displayPassage.trim()
    ? extractInlineMarkdownTable(displayPassage)
    : { before: displayPassage, table: null, after: '' };
  const resolvedPassageTable = displayTableParsed || inlineTableExtract.table;
  const rawImgCandidate =
    (typeof currentQuestion.imageUrl === 'string' ? currentQuestion.imageUrl.trim() : '') ||
    (typeof sharedPassagePeer?.imageUrl === 'string' ? sharedPassagePeer.imageUrl.trim() : '') ||
    '';
  const displayImageUrl = rawImgCandidate
    ? getAdaptiveDriveImageUrl(normalizeDriveImageUrl(rawImgCandidate))
    : '';
  const displayImageRenderSrc =
    displayImageUrl && imgRetryCount > 0
      ? `${displayImageUrl}${displayImageUrl.includes('?') ? '&' : '?'}retry=${imgRetryCount}`
      : displayImageUrl;
  const displayExplanation =
    activeTranslatedBundle?.explanation ?? practiceExplanations?.[currentQuestion.id]?.explanation;
  const displayShortcutTip =
    activeTranslatedBundle?.shortcutTip ?? practiceExplanations?.[currentQuestion.id]?.shortcutTip;
  const currentCorrectIndex =
    practiceExplanations?.[currentQuestion.id]?.correctIndex ??
    practiceAnswerKey?.[currentQuestion.id];
  const isCurrentAnswerRevealed = Boolean(
    mode === 'practice' && revealedPracticeIds[currentQuestion.id]
  );
  const handleTogglePracticeAnswer = useCallback(() => {
    if (mode !== 'practice' || !currentQuestion) return;
    const qId = currentQuestion.id;
    const nextOpen = !revealedPracticeIds[qId];
    setRevealedPracticeIds((prev) => ({ ...prev, [qId]: nextOpen }));
    if (
      nextOpen &&
      typeof answers[qId] === 'number' &&
      typeof currentCorrectIndex === 'number'
    ) {
      if (answers[qId] === currentCorrectIndex) {
        playCorrectFeedback(audioMuted);
      } else {
        playIncorrectFeedback(audioMuted);
      }
    }
  }, [mode, currentQuestion, revealedPracticeIds, answers, currentCorrectIndex, audioMuted]);
  const handleSafeExitClick = useCallback(() => {
    persistCurrentDraft();
    const hasAnswers = Object.keys(answers).length > 0;
    if (mode === 'timed' && hasAnswers) {
      setExitConfirmOpen(true);
      return;
    }
    releaseFullscreenAndKeyboard();
    onExit();
  }, [persistCurrentDraft, answers, mode, releaseFullscreenAndKeyboard, onExit]);
  const hasPassagePane = Boolean(
    displayPassage.trim() || resolvedPassageTable || (currentPassageId && displayImageUrl)
  );

  // Unified calm, realistic CBT theme tokens
  const dark = nightExamMode;
  const pageBg = dark
    ? 'bg-[#0B1120] text-slate-100'
    : 'bg-[#F8FAFC] text-[#0F172A]';
  const surfaceBg = dark
    ? 'bg-[#0F172A] border-slate-800'
    : 'bg-white border-slate-200';
  const mutedText = dark ? 'text-slate-400' : 'text-slate-500';
  const headingText = dark ? 'text-slate-100' : 'text-[#0F172A]';
  const dividerCls = dark ? 'border-slate-800' : 'border-slate-200';
  const toolBtnCls = dark
    ? 'text-slate-200 hover:bg-slate-800 border-slate-700'
    : 'text-slate-700 hover:bg-slate-100 border-slate-200';
  const isTimerUrgent = mode === 'timed' && secondsLeft > 0 && secondsLeft <= 300;

  const promptTextSize =
    fontScale === 'sm'
      ? 'text-base sm:text-lg'
      : fontScale === 'lg'
      ? 'text-xl sm:text-2xl'
      : 'text-lg sm:text-xl';
  const optionTextSize =
    fontScale === 'sm'
      ? 'text-xs sm:text-sm'
      : fontScale === 'lg'
      ? 'text-base sm:text-lg'
      : 'text-sm sm:text-base';
  const passageTextSize =
    fontScale === 'sm' ? 'text-xs sm:text-sm' : fontScale === 'lg' ? 'text-base sm:text-lg' : 'text-sm';

  const hasHindiOption = languagePolicy.languages.some((l) => l.code === 'hi');

  const renderPaletteBody = () => (
    <div className="space-y-4">
      {/* Question Number Grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <p className={`text-xs font-semibold ${mutedText}`}>
            {strictSectionLock && activeLockedSection
              ? `${activeLockedSection.name} Palette`
              : 'Jump to Question'}
          </p>
          {strictSectionLock && (
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 inline-flex items-center gap-1">
              <Lock className="w-3 h-3" /> Section Locked
            </span>
          )}
        </div>
        <div className="grid grid-cols-5 gap-2">
          {questions.map((q, idx) => {
            const inActiveSec = isIndexInActiveSection(idx);
            const st = getQuestionStatus(q.id);
            const isCurrent = idx === currentIndex;
            const isBookmarked = bookmarkedIds.has(q.id);

            let stateCls = dark
              ? 'rounded-[10px] bg-slate-800/85 text-slate-200 border border-[#94A3B8]/55 hover:bg-slate-700'
              : 'rounded-[10px] bg-slate-100 text-slate-700 border border-[#94A3B8]/70 hover:bg-slate-200/80';
            let stateLabel = 'Not Visited';

            if (st === 'answered') {
              stateCls =
                'rounded-[8px] bg-[#10B981] text-white border border-[#059669] hover:bg-[#059669]';
              stateLabel = 'Answered & Saved';
            } else if (st === 'answered_marked') {
              stateCls =
                'rounded-full bg-[#7C3AED] text-white border border-[#6D28D9] hover:bg-[#6D28D9]';
              stateLabel = 'Answered & Marked for Review';
            } else if (st === 'marked') {
              stateCls =
                'rounded-full bg-[#F59E0B] text-[#0F172A] border border-[#D97706] hover:bg-[#D97706] hover:text-white';
              stateLabel = 'Marked for Review';
            } else if (st === 'not_answered') {
              stateCls =
                'rounded-tr-[12px] rounded-bl-[12px] rounded-tl-[4px] rounded-br-[4px] bg-[#EF4444] text-white border border-[#DC2626] hover:bg-[#DC2626]';
              stateLabel = 'Not Answered / Visited';
            }

            return (
              <button
                key={q.id}
                type="button"
                disabled={!inActiveSec}
                onClick={() => {
                  if (!inActiveSec) return;
                  setLockedPaywallOpen(false);
                  setCurrentIndex(idx);
                  setMobilePaletteOpen(false);
                }}
                aria-label={`Question ${idx + 1} — ${stateLabel}${isCurrent ? ' (Current)' : ''}`}
                title={!inActiveSec ? 'Locked until current section timer finishes' : `Q${idx + 1}: ${stateLabel}`}
                className={`sv-palette-cell relative w-full aspect-square flex items-center justify-center font-mono text-xs font-semibold tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B5BDB] dark:focus-visible:ring-[#60A5FA] ${
                  inActiveSec ? 'cursor-pointer' : 'opacity-35 cursor-not-allowed'
                } ${stateCls} ${
                  isCurrent && !lockedPaywallOpen
                    ? `ring-2 ring-offset-2 ring-[#3B5BDB] dark:ring-[#60A5FA] ${
                        dark ? 'ring-offset-[#111827]' : 'ring-offset-white'
                      }`
                    : ''
                }`}
              >
                {idx + 1}
                {st === 'answered_marked' && (
                  <span
                    aria-hidden="true"
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#10B981] border-2 ${
                      dark ? 'border-[#111827]' : 'border-white'
                    }`}
                  />
                )}
                {isBookmarked && st !== 'answered_marked' && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#F59E0B] border border-slate-900"
                  />
                )}
              </button>
            );
          })}
          {lockedQuestionsCount > 0 &&
            Array.from({ length: Math.min(lockedQuestionsCount, 40) }).map((_, offset) => {
              const qNum = questions.length + offset + 1;
              return (
                <button
                  key={`locked_${qNum}`}
                  type="button"
                  onClick={() => {
                    setLockedPaywallOpen(true);
                    setMobilePaletteOpen(false);
                  }}
                  title={`Question ${qNum} — Locked (Pass required)`}
                  className={`sv-palette-cell relative w-full aspect-square rounded-[10px] border font-mono text-[11px] font-semibold tabular-nums flex items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                    dark
                      ? 'bg-slate-950 text-amber-400/80 border-amber-900/60 hover:border-amber-600'
                      : 'bg-amber-50/70 text-amber-800 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>{qNum}</span>
                </button>
              );
            })}
        </div>
        {lockedQuestionsCount > 0 && (
          <div
            className={`mt-3 p-3 rounded-lg border text-xs space-y-2 ${
              dark
                ? 'bg-amber-950/30 border-amber-900/60 text-amber-200'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <p className="font-semibold">
              {lockedQuestionsCount} remaining question{lockedQuestionsCount === 1 ? '' : 's'} locked
            </p>
            <button
              type="button"
              onClick={() => onUnlockPass?.()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#3B5BDB] hover:bg-[#2563EB] rounded-[10px] cursor-pointer"
            >
              <Unlock className="w-3.5 h-3.5" />
              Unlock All {effectiveTotalQuestions} Questions
            </button>
          </div>
        )}
      </div>

      {/* Compact Live Legend & Counters (Color + Shape matched) */}
      <div className={`border-t pt-3.5 space-y-2 ${dividerCls}`}>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
          <div className={`flex items-center gap-2 ${dark ? 'text-slate-200' : 'text-slate-700'}`}>
            <span className="w-5 h-5 rounded-[6px] flex items-center justify-center border border-[#059669] bg-[#10B981] text-white font-mono text-[10px] font-bold tabular-nums shrink-0">
              {stats.answered}
            </span>
            <span className="truncate">Answered</span>
          </div>

          <div className={`flex items-center gap-2 ${dark ? 'text-slate-200' : 'text-slate-700'}`}>
            <span className="w-5 h-5 rounded-tr-[9px] rounded-bl-[9px] rounded-tl-[3px] rounded-br-[3px] flex items-center justify-center border border-[#DC2626] bg-[#EF4444] text-white font-mono text-[10px] font-bold tabular-nums shrink-0">
              {stats.notAnswered}
            </span>
            <span className="truncate">Not Answered</span>
          </div>

          <div className={`flex items-center gap-2 ${dark ? 'text-slate-200' : 'text-slate-700'}`}>
            <span className="w-5 h-5 rounded-full flex items-center justify-center border border-[#D97706] bg-[#F59E0B] text-[#0F172A] font-mono text-[10px] font-bold tabular-nums shrink-0">
              {stats.marked}
            </span>
            <span className="truncate">Marked</span>
          </div>

          <div className={`flex items-center gap-2 ${dark ? 'text-slate-200' : 'text-slate-700'}`}>
            <span className="relative w-5 h-5 rounded-full flex items-center justify-center border border-[#6D28D9] bg-[#7C3AED] text-white font-mono text-[10px] font-bold tabular-nums shrink-0">
              {stats.answeredMarked}
              <span
                aria-hidden="true"
                className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#10B981] border ${dark ? 'border-[#111827]' : 'border-white'}`}
              />
            </span>
            <span className="truncate">Ans. &amp; Marked</span>
          </div>

          <div className={`col-span-2 flex items-center gap-2 ${dark ? 'text-slate-200' : 'text-slate-700'}`}>
            <span className={`w-5 h-5 rounded-[4px] flex items-center justify-center border font-mono text-[10px] font-bold tabular-nums shrink-0 ${dark ? 'bg-slate-800/85 border-[#94A3B8]/55 text-slate-200' : 'bg-slate-100 border-[#94A3B8]/70 text-slate-700'}`}>
              {stats.notVisited}
            </span>
            <span className="truncate">Not Visited</span>
          </div>
        </div>

        <p className={`pt-2 border-t text-[11px] ${dividerCls} ${mutedText}`}>
          Answers auto-save locally. Press <kbd className="font-mono font-semibold">?</kbd> for shortcuts.
        </p>
      </div>
    </div>
  );

  return (
    <>
      <TestShieldOverlay
        privacyVeilActive={privacyVeilActive}
        shieldNotice={shieldNotice}
        onDismissVeil={dismissPrivacyVeil}
      />
      <div
        className={`min-h-[100svh] overflow-x-clip flex flex-col transition-colors ${pageBg} ${
          privacyVeilActive ? 'blur-xl pointer-events-none select-none' : ''
        }`}
      >
      {/* Clean Realistic CBT Top Bar */}
      <header className="sticky top-0 z-30 border-b sv-glass-header pt-[env(safe-area-inset-top,0px)]">
        <div className="sv-container h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleSafeExitClick}
              title="Exit and return to test list"
              aria-label="Exit test and return to test list"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer shrink-0 ${toolBtnCls}`}
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Exit</span>
            </button>
            <div className="min-w-0">
              <p className={`text-xs truncate ${mutedText}`}>
                {examName} · {mode === 'timed' ? 'Timed Mode' : 'Practice Mode'}
              </p>
              <h1 className={`text-sm sm:text-base font-bold truncate ${headingText}`}>
                {test.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Instant Bilingual Toggle (EN / हिं) */}
            {hasHindiOption && (
              <button
                type="button"
                onClick={() => setExamLanguage((prev) => (prev === 'hi' ? 'en' : 'hi'))}
                title="Switch English / Hindi — preserves answers & timer"
                className={`notranslate inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  examLanguage === 'hi'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100'
                    : toolBtnCls
                }`}
                translate="no"
              >
                <span>{examLanguage === 'hi' ? 'हिं → EN' : 'EN / हिं'}</span>
                {translatingQuestion && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </button>
            )}

            {languagePolicy.languages.length > 2 && (
              <div
                className={`notranslate hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium ${toolBtnCls}`}
                translate="no"
                title={languagePolicy.policyLabel}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <select
                  aria-label="Exam paper language"
                  value={examLanguage}
                  onChange={(e) => setExamLanguage(e.target.value)}
                  className="bg-transparent text-xs font-semibold focus:outline-none cursor-pointer max-w-[105px]"
                >
                  {languagePolicy.languages.map((lang) => (
                    <option
                      key={lang.code}
                      value={lang.code}
                      className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    >
                      {lang.code === 'en' ? 'English' : `${lang.name} (${lang.nativeName})`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Countdown Clock (Timed Mode ONLY — zero timing UI in Practice Mode) */}
            {mode === 'timed' ? (
              <div
                role="timer"
                aria-live={isTimerUrgent ? 'polite' : 'off'}
                title={
                  isTimerUrgent
                    ? 'Less than 5 minutes remaining'
                    : 'Time remaining'
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-sm font-semibold tabular-nums transition-colors ${
                  isTimerUrgent
                    ? 'bg-red-50 dark:bg-red-950/75 border-red-400 dark:border-red-500 text-red-700 dark:text-red-300 font-bold sv-timer-urgent'
                    : dark
                    ? 'bg-slate-800 border-slate-700 text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
              >
                <Clock
                  className={`w-4 h-4 shrink-0 ${
                    isTimerUrgent ? 'text-red-600 dark:text-red-400' : ''
                  }`}
                />
                <span>{formatClock(secondsLeft)}</span>
                <span
                  className={`text-[11px] font-sans font-medium hidden xl:inline ${
                    isTimerUrgent ? 'text-red-700 dark:text-red-300' : mutedText
                  }`}
                >
                  {isTimerUrgent ? 'left!' : 'left'}
                </span>
              </div>
            ) : (
              <div
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold ${
                  dark
                    ? 'bg-emerald-950/50 border-emerald-800/70 text-emerald-300'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Practice</span>
              </div>
            )}

            {/* Single Clean Tools Menu (Calculator, Rough Sheet, View, Mute, Instructions) */}
            <button
              type="button"
              onClick={() => setMobileToolsOpen(true)}
              className={`inline-flex items-center gap-1.5 p-2 sm:px-2.5 border rounded-lg text-xs font-semibold cursor-pointer transition-colors ${toolBtnCls}`}
              aria-label="Open exam tools"
              title="Tools"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">Tools</span>
            </button>

            {/* Mobile Question Palette Toggle */}
            <button
              type="button"
              onClick={() => setMobilePaletteOpen(true)}
              className={`lg:hidden inline-flex items-center gap-1.5 px-2.5 py-2 border rounded-lg text-xs font-semibold cursor-pointer ${toolBtnCls}`}
              aria-label="Open question palette"
            >
              <LayoutGrid className="w-4 h-4" />
              <span className="hidden sm:inline">Palette</span>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span className="hidden sm:inline">Submitting...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Submit</span>
                  <span className="hidden sm:inline">Test</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Edge-to-Edge Corner-to-Corner Countdown Bar (smoothly turns red in final 5 minutes) */}
        <div
          className={`w-full overflow-hidden transition-colors ${
            isTimerUrgent
              ? 'h-1 bg-red-100 dark:bg-red-950/60'
              : `h-0.5 ${dark ? 'bg-slate-800' : 'bg-slate-200'}`
          }`}
          aria-hidden="true"
        >
          <div
            className={`h-full origin-left transition-transform duration-700 ease-linear ${
              isTimerUrgent
                ? 'bg-red-600 dark:bg-red-500 sv-timer-urgent'
                : 'bg-[#15803D] dark:bg-[#10B981]'
            }`}
            style={{
              transform: `scaleX(${Math.max(
                0.005,
                Math.min(
                  1,
                  mode === 'timed'
                    ? (totalLimitSeconds - secondsLeft) / Math.max(1, totalLimitSeconds)
                    : progressPct / 100
                )
              )})`,
            }}
          />
        </div>

        {/* Fixed Sectional Division Strip — stays pinned below header when scrolling or switching questions */}
        {sectionGroups.length > 1 &&
          (strictSectionLock ||
            (mode === 'timed' && test.sectionalTimers && test.sectionalTimers.length > 1)) && (
          <div className={`border-t ${dark ? 'bg-slate-900/95 border-slate-800' : 'bg-white/95 border-slate-200'}`}>
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-2.5 overflow-x-auto text-xs">
              <span className={`font-semibold shrink-0 ${mutedText}`}>Sections:</span>
              {mode === 'timed' && sectionGroups.length > 1 && test.allowSectionSwitching !== false && (
                <button
                  type="button"
                  onClick={() => setManualStrictSectionLock((prev) => !prev)}
                  title="Simulate strict IBPS/SBI sectional timer lock (cannot switch sections until current section finishes)"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-bold shrink-0 cursor-pointer transition-colors ${
                    manualStrictSectionLock
                      ? 'bg-amber-600 text-white border-amber-600'
                      : dark
                      ? 'bg-slate-800 border-slate-700 text-slate-300 hover:border-amber-500'
                      : 'bg-slate-50 border-slate-300 text-slate-700 hover:border-amber-500'
                  }`}
                >
                  {manualStrictSectionLock ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  <span>{manualStrictSectionLock ? 'Sectional Lock ON' : 'Sectional Lock'}</span>
                </button>
              )}
              {sectionGroups.map((sec, secIdx) => {
                const isCurrentSection = strictSectionLock
                  ? secIdx === lockedSectionIndex
                  : (currentQuestion.sectionName || currentQuestion.topic || 'General') === sec.name;
                const isSectionLocked = strictSectionLock && secIdx !== lockedSectionIndex;
                const isSectionFinished = strictSectionLock && secIdx < lockedSectionIndex;
                const matchedTimer = (test.sectionalTimers || []).find(
                  (st) =>
                    sec.name.toLowerCase().includes(st.section.toLowerCase()) ||
                    st.section.toLowerCase().includes(sec.name.toLowerCase())
                );
                const timerKey = matchedTimer?.section || sec.name;
                const secRem =
                  sectionSecondsLeft[timerKey] !== undefined
                    ? sectionSecondsLeft[timerKey]
                    : matchedTimer
                    ? matchedTimer.durationMinutes * 60
                    : null;
                return (
                  <button
                    key={sec.name}
                    type="button"
                    disabled={isSectionLocked}
                    onClick={() => {
                      if (isSectionLocked) return;
                      setCurrentIndex(sec.firstIndex);
                    }}
                    title={
                      isSectionFinished
                        ? 'Section completed and locked'
                        : isSectionLocked
                        ? 'Unlocks automatically after current section timer ends'
                        : `Switch to ${sec.name}`
                    }
                    className={`inline-flex items-center gap-2 px-3 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      isCurrentSection
                        ? 'border-[#0F172A] bg-[#FACC15] text-[#0F172A] font-bold cursor-pointer'
                        : isSectionLocked
                        ? dark
                          ? 'border-slate-800 bg-slate-950 text-slate-500 cursor-not-allowed opacity-70'
                          : 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                        : dark
                        ? 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-600 cursor-pointer'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    {isSectionLocked && <Lock className="w-3 h-3 shrink-0" />}
                    <span>{sec.name}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {sec.answered}/{sec.total}
                    </span>
                    {mode === 'timed' && secRem !== null && (
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          secRem > 0 && secRem < 120 && isCurrentSection
                            ? 'text-[#DC2626] dark:text-red-400 font-bold animate-pulse'
                            : ''
                        }`}
                      >
                        · {formatClock(secRem)}
                      </span>
                    )}
                  </button>
                );
              })}
              {strictSectionLock && lockedSectionIndex + 1 < sectionGroups.length && (
                <button
                  type="button"
                  onClick={() => setPendingSectionAdvanceOpen(true)}
                  className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-slate-900 text-white hover:bg-slate-800 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Submit Section &amp; Next
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Non-Blocking Confirmation & Timer Toast */}
      <AnimatePresence>
        {toastNotice && (
          <motion.div
            key="cbt-toast"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.18 }}
            className={`fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl border shadow-lg text-xs sm:text-sm font-semibold flex items-center gap-2 max-w-[92vw] ${
              toastNotice.tone === 'warning'
                ? 'bg-red-50 border-red-300 text-red-800 dark:bg-red-950 dark:border-red-700 dark:text-red-200'
                : toastNotice.tone === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950 dark:border-emerald-700 dark:text-emerald-200'
                : 'bg-white border-slate-300 text-slate-900 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-100'
            }`}
          >
            {toastNotice.tone === 'warning' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{toastNotice.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Free Preview Mode Notice Strip */}
      {lockedQuestionsCount > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Lock className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
              <strong>Free Preview Mode:</strong> Attempting first {questions.length} free question
              {questions.length === 1 ? '' : 's'} — Questions {questions.length + 1}–
              {effectiveTotalQuestions} unlock immediately after Pass payment.
            </span>
            {onUnlockPass && (
              <button
                type="button"
                onClick={onUnlockPass}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-md cursor-pointer whitespace-nowrap"
              >
                <Unlock className="w-3 h-3" />
                Unlock All {effectiveTotalQuestions} Qs
              </button>
            )}
          </div>
        </div>
      )}

      {/* Auto-Save Recovery Notice */}
      {restoredDraftBanner && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-[#0F172A] text-center font-medium">
          Resumed from your saved question, answers, and remaining timer.
        </div>
      )}

      {/* Tab-Switch Focus Integrity Warning Banner */}
      {mode === 'timed' && tabSwitches > 0 && (
        <div
          role="alert"
          className={`border-b px-4 py-2 text-xs font-semibold flex flex-wrap items-center justify-center gap-2 ${
            tabSwitches >= 3
              ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
          }`}
        >
          <span className="font-mono tabular-nums font-bold">
            Tab switch detected: {tabSwitches}/3
          </span>
          <span className="font-normal">
            {tabSwitches >= 3
              ? 'Multiple window exits recorded in this exam session.'
              : 'Stay in full-screen exam mode to simulate real UPSC hall discipline.'}
          </span>
        </div>
      )}

      {/* Main Split CBT Workspace */}
      <div className="flex-1 sv-container py-6 sm:py-8 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8">
        <div className="grid grid-cols-1 gap-6 items-start lg:grid-cols-12">
          {/* Question Stage */}
          <div className="lg:col-span-8 min-w-0">
            <div
              data-protected-question="true"
              className={`relative border rounded-[12px] p-4 sm:p-6 lg:p-8 space-y-6 sv-protected-question ${surfaceBg}`}
            >
              {/* Paused Veil (Timed Mode only) */}
              {mode === 'timed' && paused && (
                <div className="absolute inset-0 z-20 rounded-xl bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center text-white space-y-4">
                  <Pause className="w-8 h-8 text-blue-400" />
                  <div>
                    <h2 className="text-xl font-bold">Test Paused</h2>
                    <p className="text-sm text-slate-300 mt-1">
                      Take a breather—your answers are safely saved.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPaused(false)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Resume Test
                  </button>
                </div>
              )}

              {/* Inline Locked Remaining Questions Paywall Overlay */}
              {lockedPaywallOpen && lockedQuestionsCount > 0 && (
                <div className="absolute inset-0 z-20 rounded-xl bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-6 sm:p-10 text-center text-white space-y-5">
                  <div className="w-12 h-12 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
                    <Lock className="w-6 h-6 text-amber-400" />
                  </div>
                  <div className="max-w-md space-y-2">
                    <p className="text-xs font-mono uppercase tracking-wider text-amber-300">
                      Free Preview Limit Reached ({questions.length} of {effectiveTotalQuestions} Qs)
                    </p>
                    <h2 className="text-xl sm:text-2xl font-bold">
                      Unlock All {effectiveTotalQuestions} Questions with Score Vault Pass
                    </h2>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      Questions {questions.length + 1} to {effectiveTotalQuestions} are locked until
                      payment. Activate a Pass (use a coupon code or referral wallet balance at
                      checkout!) to unlock the full paper immediately.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {onUnlockPass && (
                      <button
                        type="button"
                        onClick={onUnlockPass}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                      >
                        <Unlock className="w-4 h-4" />
                        Unlock Full Test Now
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setLockedPaywallOpen(false);
                        setConfirmOpen(true);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#059669] hover:bg-emerald-700 rounded-lg cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      Submit {questions.length} Free Qs for Score
                    </button>
                    <button
                      type="button"
                      onClick={() => setLockedPaywallOpen(false)}
                      className="px-4 py-2.5 text-sm font-medium text-slate-300 hover:text-white cursor-pointer"
                    >
                      Back to Free Qs
                    </button>
                  </div>
                </div>
              )}

              {/* Question Header with Per-Question Stopwatch */}
              <div className={`flex flex-wrap items-center justify-between gap-3 border-b pb-4 ${dividerCls}`}>
                <div className={`flex flex-wrap items-center gap-2 text-xs ${mutedText}`}>
                  <span className={`font-mono font-semibold tabular-nums ${headingText}`}>
                    Question {currentIndex + 1} of {effectiveTotalQuestions}
                    {lockedQuestionsCount > 0 ? ` (${questions.length} Free)` : ''}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#B45309]">{currentQuestion.topic}</span>
                  {currentQuestion.pyqTag && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] font-semibold text-slate-600">
                        {currentQuestion.pyqTag}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    +{test.positiveMarks} /{' '}
                    {test.negativeMarks > 0 ? `-${test.negativeMarks}` : '0'}
                  </span>
                  {mode === 'timed' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono tabular-nums ${mutedText}`}
                        title="Time spent on this question"
                      >
                        <Timer className="w-3.5 h-3.5" />
                        {formatClock(currentQSeconds)}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReportReason('Wrong Answer Key / Option');
                      setReportDetails('');
                      setReportModalOpen(true);
                    }}
                    title="Report an issue with this question"
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                      reportedIds.has(currentQuestion.id)
                        ? 'border-emerald-300 bg-emerald-50 text-[#059669]'
                        : toolBtnCls
                    }`}
                  >
                    {reportedIds.has(currentQuestion.id) ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Reported
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Report</span>
                      </>
                    )}
                  </button>

                  <motion.button
                    type="button"
                    whileHover={TACTILE_HOVER}
                    whileTap={TACTILE_TAP}
                    onClick={toggleBookmark}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                      isCurrentBookmarked
                        ? 'border-[#EAB308] bg-[#FEF9C3] text-[#0F172A]'
                        : toolBtnCls
                    }`}
                  >
                    <motion.span
                      key={`star_${currentQuestion.id}_${isCurrentBookmarked}`}
                      initial={false}
                      animate={
                        isCurrentBookmarked
                          ? { scale: [1, 1.35, 0.92, 1], rotate: [0, 14, -8, 0] }
                          : { scale: 1, rotate: 0 }
                      }
                      transition={{ duration: 0.42, ease: SOFT_EASE }}
                      className="inline-flex will-change-transform"
                    >
                      <Star
                        className={`w-3.5 h-3.5 ${
                          isCurrentBookmarked ? 'fill-[#EAB308] text-[#B45309]' : ''
                        }`}
                      />
                    </motion.span>
                    {isCurrentBookmarked ? 'Saved' : 'Save'}
                  </motion.button>
                </div>
              </div>

              {/* Animated Question Prompt & Options (with Split-Pane Passage/DI & Statements Support) */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentQuestion.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.14 }}
                  className={`notranslate ${
                    hasPassagePane
                      ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start'
                      : 'space-y-6'
                  }`}
                  translate="no"
                >
                  {hasPassagePane && (
                    <div
                      className={`xl:col-span-5 min-w-0 xl:sticky xl:top-24 xl:max-h-[68vh] xl:overflow-y-auto sv-scroll-pane rounded-[12px] border p-4 space-y-3 ${
                        dark
                          ? 'bg-slate-950/70 border-slate-800 text-slate-200'
                          : 'bg-[#FFFDF7] border-amber-200/80 text-slate-800'
                      }`}
                    >
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#B45309]">
                        Directions / Passage / Data Set
                        {currentQuestion.passageId ? ` · ${currentQuestion.passageId}` : ''}
                      </p>
                      {displayPassage && (
                        <div className={`${passageTextSize} sv-reading-measure whitespace-pre-line font-sans`}>
                          {formatExamText(
                            !displayTableParsed && inlineTableExtract.table
                              ? inlineTableExtract.before
                              : displayPassage
                          )}
                        </div>
                      )}
                      {resolvedPassageTable && (
                        <DistortionFreeTable data={resolvedPassageTable} compact />
                      )}
                      {!displayTableParsed && inlineTableExtract.after && (
                        <div className={`${passageTextSize} leading-relaxed whitespace-pre-line font-sans`}>
                          {formatExamText(inlineTableExtract.after)}
                        </div>
                      )}
                      {displayImageUrl && (
                        failedImgUrl === displayImageUrl ? (
                          <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-4 text-center space-y-2">
                            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                              Chart image couldn&apos;t load on this connection. You can still read &amp; answer normally.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setFailedImgUrl(null);
                                setImgRetryCount((n) => n + 1);
                              }}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer"
                            >
                              Retry Image
                            </button>
                          </div>
                        ) : (
                          <img
                            key={displayImageRenderSrc}
                            src={displayImageRenderSrc}
                            alt={`Reference chart or diagram for question ${currentIndex + 1}`}
                            loading="lazy"
                            decoding="async"
                            onError={() => {
                              setFailedImgUrl(displayImageUrl);
                              captureMonitorEvent({
                                severity: 'WARNING',
                                category: 'Network',
                                source: 'drive_image',
                                errorCode: 'DRIVE_IMG_403_OR_404',
                                summary: `Passage/DI chart failed to load for ${test.title} Q${currentIndex + 1}. Verify Drive sharing.`,
                                affected: {
                                  exam: examName || test.category,
                                  testId: test.id,
                                  questionNumber: currentIndex + 1,
                                },
                                context: { url: displayImageUrl },
                              });
                            }}
                            className="w-full h-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white object-contain"
                          />
                        )
                      )}
                    </div>
                  )}

                  <div className={hasPassagePane ? 'xl:col-span-7 min-w-0 space-y-5' : 'min-w-0 space-y-6'}>
                    <h2
                      className={`${promptTextSize} font-semibold sv-reading-measure whitespace-pre-line ${headingText}`}
                    >
                      {formatExamText(displayPrompt)}
                    </h2>

                    {!hasPassagePane && displayImageUrl && (
                      failedImgUrl === displayImageUrl ? (
                        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-4 text-center space-y-2">
                          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            Diagram timed out on this connection. You can still answer the question.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setFailedImgUrl(null);
                              setImgRetryCount((n) => n + 1);
                            }}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer"
                          >
                            Retry Image
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2 overflow-hidden">
                          <img
                            key={displayImageRenderSrc}
                            src={displayImageRenderSrc}
                            alt={`Diagram for question ${currentIndex + 1}`}
                            loading="lazy"
                            decoding="async"
                            onError={() => {
                              setFailedImgUrl(displayImageUrl);
                              captureMonitorEvent({
                                severity: 'WARNING',
                                category: 'Network',
                                source: 'drive_image',
                                errorCode: 'DRIVE_IMG_403_OR_404',
                                summary: `Question diagram failed to load for ${test.title} Q${currentIndex + 1}. Verify Drive sharing.`,
                                affected: {
                                  exam: examName || test.category,
                                  testId: test.id,
                                  questionNumber: currentIndex + 1,
                                },
                                context: { url: displayImageUrl },
                              });
                            }}
                            className="max-h-80 w-auto mx-auto rounded-lg object-contain"
                          />
                        </div>
                      )
                    )}

                    {displayStatements && displayStatements.length > 0 && (
                      <div
                        className={`rounded-xl border p-4 space-y-2 ${
                          dark
                            ? 'bg-slate-950/60 border-slate-800 text-slate-200'
                            : 'bg-slate-50/80 border-slate-200 text-slate-800'
                        }`}
                      >
                        {displayStatements.map((stmt, sIdx) => (
                          <p key={sIdx} className={`${optionTextSize} leading-relaxed`}>
                            <span className="font-mono font-bold text-[#B45309] mr-2">
                              {sIdx + 1}.
                            </span>
                            {formatExamText(stmt)}
                          </p>
                        ))}
                      </div>
                    )}

                    <div className="space-y-3" role="radiogroup" aria-label="Answer options">
                      {displayOptions.map((opt, idx) => {
                        const isSelected = selectedForCurrent === idx;
                        const isEliminated = eliminatedForCurrent.includes(idx);
                        const isRevealedCorrect =
                          isCurrentAnswerRevealed &&
                          typeof currentCorrectIndex === 'number' &&
                          idx === currentCorrectIndex;
                        const isRevealedWrong =
                          isCurrentAnswerRevealed &&
                          typeof currentCorrectIndex === 'number' &&
                          isSelected &&
                          idx !== currentCorrectIndex;

                        const cardStyle = isRevealedCorrect
                          ? dark
                            ? 'border-emerald-500 bg-emerald-950/45 ring-1 ring-emerald-500 text-emerald-50'
                            : 'border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600 text-emerald-950'
                          : isRevealedWrong
                          ? dark
                            ? 'border-red-500 bg-red-950/40 ring-1 ring-red-500 text-red-50'
                            : 'border-red-500 bg-red-50 ring-1 ring-red-500 text-red-950'
                          : isSelected
                          ? dark
                            ? 'border-[#FACC15] bg-amber-950/40 ring-1 ring-[#FACC15] text-white'
                            : 'border-[#0F172A] bg-[#FEF9C3]/75 ring-1 ring-[#0F172A] text-[#0F172A]'
                          : dark
                          ? 'border-slate-800 bg-slate-900/70 hover:border-slate-700 text-slate-200'
                          : 'border-slate-200 bg-white hover:border-amber-300 hover:bg-amber-50/30 text-slate-800';

                        return (
                          <motion.div
                            key={idx}
                            whileTap={{ scale: 0.985 }}
                            animate={
                              isSelected
                                ? { scale: [0.985, 1.006, 1] }
                                : { scale: 1 }
                            }
                            transition={{ type: 'spring', stiffness: 480, damping: 28 }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              toggleEliminateOption(idx);
                            }}
                            className={`group w-full rounded-xl border transition-colors flex items-center gap-2 pr-2.5 will-change-transform ${cardStyle}`}
                          >
                            <button
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              onClick={() => selectOption(idx)}
                              className="flex-1 text-left p-4 flex items-start gap-3.5 cursor-pointer"
                            >
                              <motion.span
                                key={`radio_${currentQuestion.id}_${idx}_${isSelected}_${isCurrentAnswerRevealed}`}
                                initial={false}
                                animate={
                                  isSelected || isRevealedCorrect
                                    ? { scale: [0.75, 1.18, 1] }
                                    : { scale: 1 }
                                }
                                transition={{ type: 'spring', stiffness: 520, damping: 18 }}
                                className={`font-mono text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 border will-change-transform ${
                                  isRevealedCorrect
                                    ? 'bg-emerald-600 border-emerald-700 text-white shadow-xs'
                                    : isRevealedWrong
                                    ? 'bg-red-600 border-red-700 text-white shadow-xs'
                                    : isSelected
                                    ? 'bg-[#FACC15] border-[#0F172A] text-[#0F172A] shadow-xs'
                                    : dark
                                    ? 'bg-slate-800 border-slate-700 text-slate-300'
                                    : 'bg-slate-50 border-slate-300 text-slate-700'
                                }`}
                              >
                                {isRevealedCorrect ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  OPTION_LETTERS[idx]
                                )}
                              </motion.span>
                              <span
                                className={`${optionTextSize} leading-relaxed flex-1 transition-opacity ${
                                  isEliminated ? 'line-through opacity-40' : ''
                                }`}
                              >
                                {formatExamText(opt)}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleEliminateOption(idx)}
                              title={
                                isEliminated
                                  ? 'Restore option'
                                  : 'Eliminate option (or right-click)'
                              }
                              aria-label={`Eliminate option ${OPTION_LETTERS[idx]}`}
                              className={`p-2 rounded-lg transition-colors shrink-0 cursor-pointer ${
                                isEliminated
                                  ? 'text-[#DC2626] bg-red-500/10'
                                  : dark
                                  ? 'text-slate-600 hover:text-slate-300 hover:bg-slate-800 opacity-70 group-hover:opacity-100'
                                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 opacity-60 group-hover:opacity-100'
                              }`}
                            >
                              <Strikethrough className="w-3.5 h-3.5" />
                            </button>
                          </motion.div>
                        );
                      })}
                    </div>

                    {/* Practice Mode: Per-Question Show Answer Button (reveals only on click) */}
                    {mode === 'practice' &&
                      (typeof currentCorrectIndex === 'number' ||
                        Boolean(displayExplanation?.trim())) && (
                        <div className="space-y-2.5 pt-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <button
                              type="button"
                              onClick={handleTogglePracticeAnswer}
                              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold border transition-colors cursor-pointer ${
                                isCurrentAnswerRevealed
                                  ? dark
                                    ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                                    : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
                                  : dark
                                  ? 'bg-[#FACC15] border-[#FACC15] text-[#0F172A] hover:bg-[#EAB308]'
                                  : 'bg-[#0F172A] border-[#0F172A] text-[#FACC15] hover:bg-slate-800'
                              }`}
                            >
                              {isCurrentAnswerRevealed ? (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" />
                                  <span>Hide Answer</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Show Answer</span>
                                </>
                              )}
                            </button>

                            {isCurrentAnswerRevealed &&
                              typeof currentCorrectIndex === 'number' && (
                                <span
                                  className={`inline-flex items-center gap-1.5 text-xs font-extrabold ${
                                    selectedForCurrent === currentCorrectIndex
                                      ? 'text-emerald-700 dark:text-emerald-300'
                                      : selectedForCurrent !== undefined
                                      ? 'text-red-700 dark:text-red-300'
                                      : 'text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {selectedForCurrent === currentCorrectIndex ? (
                                    <>
                                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                                      <span>Correct! Option {OPTION_LETTERS[currentCorrectIndex]}</span>
                                    </>
                                  ) : selectedForCurrent !== undefined ? (
                                    <>
                                      <AlertCircle className="w-4 h-4 shrink-0" />
                                      <span>
                                        Incorrect · Answer: Option {OPTION_LETTERS[currentCorrectIndex]}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <Sparkles className="w-4 h-4 shrink-0" />
                                      <span>
                                        Correct Answer: Option {OPTION_LETTERS[currentCorrectIndex]}
                                      </span>
                                    </>
                                  )}
                                </span>
                              )}
                          </div>

                          <AnimatePresence initial={false}>
                            {isCurrentAnswerRevealed && (
                              <motion.div
                                key={`practice-answer-${currentQuestion.id}`}
                                initial={{ opacity: 0, y: -6, scaleY: 0.96 }}
                                animate={{ opacity: 1, y: 0, scaleY: 1 }}
                                exit={{ opacity: 0, y: -4, scaleY: 0.96 }}
                                style={{ transformOrigin: 'top center' }}
                                transition={{ duration: 0.22, ease: SOFT_EASE }}
                                className={`rounded-xl border px-4 py-3.5 text-xs leading-relaxed space-y-2 ${
                                  dark
                                    ? 'border-emerald-800/70 bg-emerald-950/35 text-slate-100'
                                    : 'border-emerald-200 bg-emerald-50/80 text-slate-800'
                                }`}
                              >
                                {typeof currentCorrectIndex === 'number' &&
                                  displayOptions[currentCorrectIndex] && (
                                    <p className="font-bold text-emerald-800 dark:text-emerald-300">
                                      Option {OPTION_LETTERS[currentCorrectIndex]}:{' '}
                                      {formatExamText(displayOptions[currentCorrectIndex])}
                                    </p>
                                  )}
                                {displayExplanation?.trim() ? (
                                  <p>{formatExamText(displayExplanation)}</p>
                                ) : (
                                  <p className={mutedText}>
                                    No detailed explanation added for this question yet.
                                  </p>
                                )}
                                {displayShortcutTip?.trim() && (
                                  <p className="font-semibold text-amber-800 dark:text-[#FACC15]">
                                    Tip: {formatExamText(displayShortcutTip)}
                                  </p>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      )}

                    {/* Real-Exam OMR Discipline Inline Alert */}
                    {omrWarningMsg && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200">
                        <ShieldAlert className="w-4 h-4 text-[#D97706] dark:text-[#FACC15] shrink-0 mt-0.5" />
                        <span>{omrWarningMsg}</span>
                      </div>
                    )}

                    {/* Subtle Optional Confidence Selector */}
                    <div className={`pt-2 flex items-center justify-end gap-1.5 border-t ${dividerCls}`} role="group" aria-label="Confidence">
                      {(
                        [
                          { id: 'sure' as ConfidenceTag, label: 'Sure', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                          { id: 'fifty_fifty' as ConfidenceTag, label: '50:50', activeCls: 'bg-[#FACC15] text-[#0F172A] border-[#0F172A]' },
                          { id: 'guess' as ConfidenceTag, label: 'Guess', activeCls: 'bg-red-600 text-white border-red-600' },
                        ]
                      ).map((c) => {
                        const isActive = confidenceForCurrent === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => toggleConfidenceTag(c.id)}
                            className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                              isActive
                                ? c.activeCls
                                : dark
                                ? 'border-slate-800 text-slate-400 hover:border-slate-600'
                                : 'border-slate-200 text-slate-500 hover:border-slate-400'
                            }`}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>

              {/* Spacious, Uncrowded CBT Action Controls Bar */}
              <div className={`pt-5 border-t space-y-3 ${dividerCls}`}>
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={prevQuestionIdx === null}
                      onClick={() => {
                        if (prevQuestionIdx !== null) setCurrentIndex(prevQuestionIdx);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:opacity-40 border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${toolBtnCls}`}
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Previous</span>
                    </button>

                    <button
                      type="button"
                      onClick={clearResponse}
                      disabled={selectedForCurrent === undefined}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:opacity-40 border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${toolBtnCls}`}
                    >
                      <Eraser className="w-3.5 h-3.5" />
                      <span>Clear Response</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={markForReviewAndNext}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        dark
                          ? 'text-indigo-200 bg-indigo-950/55 hover:bg-indigo-900/60 border-indigo-500/60'
                          : 'text-[#4338CA] bg-indigo-50 hover:bg-indigo-100 border-indigo-300'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>Mark for Review &amp; Next</span>
                    </button>

                    <button
                      type="button"
                      onClick={saveAndMarkForReview}
                      disabled={selectedForCurrent === undefined}
                      title={
                        selectedForCurrent === undefined
                          ? 'Select an option first to save & mark for review'
                          : 'Keep answer saved and flag for review'
                      }
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:opacity-45 border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        dark
                          ? 'text-emerald-200 bg-emerald-950/55 hover:bg-emerald-900/60 border-indigo-400/70'
                          : 'text-[#166534] bg-emerald-50 hover:bg-emerald-100 border-indigo-300'
                      }`}
                    >
                      <Bookmark className="w-3.5 h-3.5 text-[#6366F1]" />
                      <span>Save &amp; Mark for Review</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-800/80">
                  {strictSectionLock && lockedSectionIndex + 1 < sectionGroups.length && nextQuestionIdx === null ? (
                    <button
                      type="button"
                      onClick={() => setPendingSectionAdvanceOpen(true)}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span>Submit Section &amp; Next</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : nextQuestionIdx !== null ? (
                    <button
                      type="button"
                      onClick={saveAndNext}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] dark:bg-[#059669] dark:hover:bg-[#047857] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span>Save &amp; Next</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : lockedQuestionsCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setLockedPaywallOpen(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Unlock Remaining ({lockedQuestionsCount})</span>
                    </button>
                  ) : (
                    <span className={`text-xs ${mutedText}`}>
                      Last question — review palette or submit your test.
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit Test</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right-Side Question Palette (Desktop) */}
          <aside className={`hidden lg:block lg:col-span-4 border rounded-xl p-5 sticky top-20 ${surfaceBg}`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className={`text-sm font-bold ${headingText}`}>Question Palette</h3>
              <span className={`font-mono text-xs font-medium tabular-nums ${mutedText}`}>
                {answeredCount}/{questions.length} Attempted
              </span>
            </div>
            {renderPaletteBody()}
          </aside>
        </div>
      </div>

      {/* Sticky Bottom Mobile Action Bar */}
      <div
        className={`md:hidden fixed bottom-0 inset-x-0 z-30 border-t px-3 py-2.5 pb-safe flex items-center justify-between gap-2 ${
          dark ? 'bg-slate-900/95 border-slate-800' : 'bg-white/95 border-slate-200'
        } backdrop-blur-sm`}
      >
        <button
          type="button"
          disabled={prevQuestionIdx === null}
          onClick={() => {
            if (prevQuestionIdx !== null) setCurrentIndex(prevQuestionIdx);
          }}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-2.5 text-xs font-semibold rounded-lg border disabled:opacity-40 cursor-pointer ${toolBtnCls}`}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Previous</span>
        </button>

        <button
          type="button"
          onClick={markForReviewAndNext}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-2.5 text-xs font-semibold rounded-lg border cursor-pointer ${
            dark
              ? 'text-indigo-200 bg-indigo-950/60 border-indigo-500/60'
              : 'text-[#4338CA] bg-indigo-50 border-indigo-300'
          }`}
        >
          <Flag className="w-3.5 h-3.5" />
          <span>Review</span>
        </button>

        {nextQuestionIdx !== null ? (
          <button
            type="button"
            onClick={saveAndNext}
            className="flex-[1.35] inline-flex items-center justify-center gap-1 py-2.5 text-xs font-semibold text-white bg-[#15803D] rounded-lg cursor-pointer"
          >
            <span>Save &amp; Next</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="flex-[1.35] inline-flex items-center justify-center gap-1 py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 rounded-lg cursor-pointer"
          >
            <span>Submit Test</span>
            <Send className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Floating Calculator Drawer */}
      {calculatorOpen && (
        <ExamCalculator dark={dark} onClose={() => setCalculatorOpen(false)} />
      )}

      {/* Floating Digital Rough Sheet / Scratchpad */}
      {scratchpadOpen && (
        <ExamScratchpad dark={dark} onClose={() => setScratchpadOpen(false)} />
      )}

      {/* Full Question Paper Overview Modal (TCS iON / Banking Exam Standard) */}
      {paperViewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setPaperViewOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`max-w-3xl w-full max-h-[85vh] border rounded-xl shadow-xl flex flex-col overflow-hidden ${surfaceBg}`}
          >
            <div className={`px-6 py-4 border-b flex items-center justify-between gap-3 ${dividerCls}`}>
              <div>
                <h2 className={`text-base sm:text-lg font-bold ${headingText}`}>
                  Question Paper Overview ({questions.length} Questions)
                </h2>
                <p className={`text-xs ${mutedText}`}>
                  Click any question below to jump directly to it in the exam hall.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaperViewOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3">
              {questions.map((q, idx) => {
                const st = getQuestionStatus(q.id);
                const statusLabel =
                  st === 'answered'
                    ? 'Answered'
                    : st === 'answered_marked'
                    ? 'Answered & Marked'
                    : st === 'marked'
                    ? 'Marked'
                    : st === 'not_answered'
                    ? 'Visited'
                    : 'Not Visited';
                const statusColor =
                  st === 'answered'
                    ? 'text-[#059669]'
                    : st === 'marked' || st === 'answered_marked'
                    ? 'text-[#D97706]'
                    : st === 'not_answered'
                    ? 'text-[#DC2626]'
                    : mutedText;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIndex(idx);
                      setPaperViewOpen(false);
                    }}
                    className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      idx === currentIndex
                        ? 'border-[#1D4ED8] bg-blue-500/10'
                        : dark
                        ? 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                        : 'border-slate-200 bg-slate-50/60 hover:border-[#1D4ED8]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-xs mb-1.5">
                      <span className="font-mono font-semibold text-[#1D4ED8]">
                        Q{idx + 1} · {q.topic}
                      </span>
                      <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                    </div>
                    <p className={`text-sm leading-relaxed line-clamp-2 ${headingText}`}>
                      {q.prompt}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Report Question Issue Modal */}
      {reportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setReportModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`max-w-md w-full border rounded-xl shadow-xl p-6 space-y-4 ${surfaceBg}`}
          >
            <div className="flex items-center justify-between">
              <h2 className={`text-base font-bold ${headingText}`}>
                Report Issue · Question {currentIndex + 1}
              </h2>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="p-1 rounded hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className={`font-semibold ${headingText}`}>Issue</span>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border ${
                    dark
                      ? 'bg-slate-950 border-slate-700 text-slate-100'
                      : 'bg-white border-slate-200 text-slate-900'
                  }`}
                >
                  <option value="Wrong Answer Key / Option">Wrong Answer Key / Option</option>
                  <option value="Typo / Spelling Error">Typo / Spelling Error</option>
                  <option value="Incomplete Data or Ambiguous Prompt">
                    Incomplete Data or Ambiguous Prompt
                  </option>
                  <option value="Wrong Subject / Topic Tag">Wrong Subject / Topic Tag</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className={`font-semibold ${headingText}`}>Details</span>
                <textarea
                  rows={3}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Write details..."
                  className={`w-full px-3 py-2 rounded-lg border resize-none ${
                    dark
                      ? 'bg-slate-950 border-slate-700 text-slate-100'
                      : 'bg-white border-slate-200 text-slate-900'
                  }`}
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className={`px-3.5 py-2 text-xs font-medium cursor-pointer ${mutedText}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  saveQuestionIssueReport(userId, {
                    testId: test.id,
                    questionId: currentQuestion.id,
                    questionNumber: currentIndex + 1,
                    reason: reportReason,
                    details: reportDetails.trim(),
                  });
                  setReportedIds((prev) => new Set(prev).add(currentQuestion.id));
                  setReportModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                Submit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Palette Drawer */}
      {mobilePaletteOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex justify-end lg:hidden"
          onClick={() => setMobilePaletteOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-80 max-w-full h-full p-5 pb-safe overflow-y-auto space-y-4 ${dark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'}`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Question Palette</h3>
              <button
                type="button"
                onClick={() => setMobilePaletteOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-500/15 cursor-pointer"
                aria-label="Close question palette"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderPaletteBody()}
          </div>
        </div>
      )}

      {/* Phone & Tablet Exam Tools Bottom Sheet (unlocks every exam feature cleanly) */}
      {mobileToolsOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Exam Tools"
          onClick={() => setMobileToolsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-lg max-h-[88dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border shadow-2xl p-5 pb-safe space-y-4 ${
              dark
                ? 'bg-slate-900 border-slate-700 text-slate-100'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Tools</h3>
              </div>
              <button
                type="button"
                onClick={() => setMobileToolsOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-500/15 cursor-pointer"
                aria-label="Close exam tools"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Text Zoom */}
            <div className="space-y-2">
              <p className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
                Text Size
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'sm', label: 'A- Compact' },
                    { id: 'md', label: 'A Default' },
                    { id: 'lg', label: 'A+ Large' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFontScale(item.id)}
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      fontScale === item.id
                        ? 'bg-[#FACC15] text-[#0F172A] border-[#EAB308]'
                        : toolBtnCls
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Utility Actions Grid */}
            <div className="space-y-2">
              <p className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
                Study &amp; Hall Utilities
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setScratchpadOpen(false);
                    setCalculatorOpen((p) => !p);
                    setMobileToolsOpen(false);
                  }}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                    calculatorOpen
                      ? 'bg-[#FACC15] text-[#0F172A] border-[#EAB308]'
                      : toolBtnCls
                  }`}
                >
                  <Calculator className="w-4 h-4 shrink-0" />
                  <span>Quick Calculator</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCalculatorOpen(false);
                    setScratchpadOpen((p) => !p);
                    setMobileToolsOpen(false);
                  }}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                    scratchpadOpen
                      ? 'bg-[#FACC15] text-[#0F172A] border-[#EAB308]'
                      : toolBtnCls
                  }`}
                >
                  <PenTool className="w-4 h-4 shrink-0" />
                  <span>Rough Sheet</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    setPaperViewOpen(true);
                  }}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${toolBtnCls}`}
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>Full Paper View</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    setInstructionsOpen(true);
                  }}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${toolBtnCls}`}
                >
                  <Info className="w-4 h-4 shrink-0" />
                  <span>Marking &amp; Rules</span>
                </button>

                <button
                  type="button"
                  onClick={() => setNightExamMode((p) => !p)}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${toolBtnCls}`}
                >
                  {dark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
                  <span>{dark ? 'Light Mode' : 'Dark Mode'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAudioMuted((prev) => {
                      const next = !prev;
                      setQuizAudioMuted(next);
                      return next;
                    });
                  }}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${toolBtnCls}`}
                >
                  {audioMuted ? <VolumeX className="w-4 h-4 shrink-0" /> : <Volume2 className="w-4 h-4 shrink-0" />}
                  <span>{audioMuted ? 'Unmute Alerts' : 'Mute Alerts'}</span>
                </button>

                {!isFullscreen && !fullscreenUnsupported && (
                  <button
                    type="button"
                    onClick={() => {
                      void enterLockedFullscreen();
                      setMobileToolsOpen(false);
                    }}
                    className="min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]"
                  >
                    <Expand className="w-4 h-4 shrink-0" />
                    <span>Full Screen</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    setShortcutsOpen(true);
                  }}
                  className={`col-span-2 min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${toolBtnCls}`}
                >
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  <span>Shortcuts</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Instructions & Marking Legend Modal */}
      {instructionsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setInstructionsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`max-w-lg w-full border rounded-xl shadow-xl p-6 space-y-4 ${surfaceBg}`}
          >
            <div className="flex items-center justify-between">
              <h2 className={`text-lg font-bold ${headingText}`}>
                Exam Instructions &amp; Marking Scheme
              </h2>
              <button
                type="button"
                onClick={() => setInstructionsOpen(false)}
                className="p-1 rounded hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className={`space-y-3 text-xs leading-relaxed ${mutedText}`}>
              <div className={`p-3.5 rounded-lg border space-y-1 ${dark ? 'bg-slate-950 border-slate-800' : 'bg-[#FFFDF7] border-amber-200'}`}>
                <p className={`font-bold ${headingText}`}>{test.title}</p>
                <p className="font-mono tabular-nums">
                  Questions: {effectiveTotalQuestions}
                  {mode === 'timed' ? ` · Duration: ${test.durationMinutes} min` : ' · Practice Mode'} · Correct: +{test.positiveMarks} · Wrong:{' '}
                  {test.negativeMarks > 0 ? `-${test.negativeMarks}` : '0'}
                </p>
                {strictSectionLock && (
                  <p className="font-semibold text-[#B45309]">
                    Strict Sectional Timing Enabled: Sections unlock sequentially and auto-advance when each section clock ends.
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <p className={`font-semibold ${headingText}`}>Question Palette Key:</p>
                <ul className="space-y-1">
                  <li><strong className="text-[#15803D] dark:text-emerald-400">Green Circle (Attempted):</strong> Answered and saved for evaluation.</li>
                  <li><strong className="text-amber-700 dark:text-amber-300">Amber Box (Not Answered / Left):</strong> Visited without saving an answer.</li>
                  <li><strong className="text-[#4338CA] dark:text-indigo-300">Indigo Ring (Marked for Review):</strong> Flagged for revisit with no saved answer.</li>
                  <li><strong className="text-[#15803D] dark:text-emerald-400">Green Circle + Indigo Dot (Answered &amp; Marked):</strong> Saved AND flagged; will be evaluated.</li>
                  <li><strong>Gray Box (Not Visited):</strong> Not yet opened.</li>
                </ul>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInstructionsOpen(false)}
                className="px-4 py-2 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Modal */}
      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className={`max-w-md w-full border rounded-xl shadow-xl p-6 space-y-4 ${surfaceBg}`}>
            <div className="flex items-center justify-between">
              <h2 className={`text-lg font-bold ${headingText}`}>Exam Keyboard Shortcuts</h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="p-1 rounded hover:bg-slate-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-slate-200/50 text-xs space-y-2">
              {[
                ['1–4 or A–D', 'Select option A, B, C, or D'],
                ['Right-Click Option', 'Strike-through / eliminate distractor'],
                ['S / N', 'Save response & move to next question'],
                ['M', 'Mark for review & move to next question'],
                ['X / Delete', 'Clear selected response'],
                ['K', 'Bookmark current question for revision'],
                ['R', 'Open/close Digital Rough Sheet scratchpad'],
                ['P', 'Open Full Question Paper overview'],
                ['← / →', 'Jump to previous / next question'],
              ].map(([keyLabel, desc]) => (
                <div key={keyLabel} className="pt-2 flex items-center justify-between gap-4">
                  <span className={mutedText}>{desc}</span>
                  <kbd
                    className={`px-2 py-0.5 rounded border font-mono font-semibold shrink-0 ${
                      dark ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-slate-100 border-slate-200 text-slate-800'
                    }`}
                  >
                    {keyLabel}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Safe Exit Confirmation Modal (Timed Mode with saved answers) */}
      {exitConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className={`max-w-md w-full border rounded-2xl shadow-xl p-6 space-y-4 ${surfaceBg}`}>
            <div className="space-y-1">
              <h2 className={`text-lg font-extrabold ${headingText}`}>Pause &amp; Exit Test?</h2>
              <p className={`text-xs sm:text-sm ${mutedText}`}>
                Your {Object.keys(answers).length} saved{' '}
                {Object.keys(answers).length === 1 ? 'answer is' : 'answers are'} kept safely. You
                will return straight to this test list and can resume anytime.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setExitConfirmOpen(false)}
                className={`px-4 py-2 rounded-lg border text-xs font-bold cursor-pointer ${toolBtnCls}`}
              >
                Continue Test
              </button>
              <button
                type="button"
                onClick={() => {
                  persistCurrentDraft();
                  setExitConfirmOpen(false);
                  releaseFullscreenAndKeyboard();
                  onExit();
                }}
                className="px-4 py-2 rounded-lg bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer"
              >
                Save &amp; Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal (Standard 5-Metric EdTech Summary + Irreversible Lock Notice) */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className={`max-w-lg w-full border rounded-2xl shadow-xl p-6 space-y-5 ${surfaceBg}`}>
            <div>
              <h2 className={`text-xl font-extrabold ${headingText}`}>Submit Final Test Attempt?</h2>
              <p className={`text-xs sm:text-sm mt-1 ${mutedText}`}>
                Final submission is permanent and locks this attempt immediately. Your Performance
                Autopsy and solutions will open right away.
              </p>
            </div>

            <div
              className={`grid grid-cols-2 sm:grid-cols-5 gap-2.5 border rounded-xl p-3.5 text-center text-xs ${
                dark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="p-1.5">
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                  Total Qs
                </p>
                <p className={`font-mono text-lg font-extrabold tabular-nums mt-0.5 ${headingText}`}>
                  {questions.length}
                </p>
              </div>
              <div className="p-1.5">
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                  Attempted
                </p>
                <p className="font-mono text-lg font-extrabold text-[#15803D] dark:text-emerald-400 tabular-nums mt-0.5">
                  {answeredCount}
                </p>
              </div>
              <div className="p-1.5">
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                  Not Answered
                </p>
                <p className="font-mono text-lg font-extrabold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
                  {stats.notAnswered}
                </p>
              </div>
              <div className="p-1.5">
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                  Marked
                </p>
                <p className="font-mono text-lg font-extrabold text-[#4338CA] dark:text-indigo-300 tabular-nums mt-0.5">
                  {stats.marked + stats.answeredMarked}
                </p>
              </div>
              <div className="p-1.5 col-span-2 sm:col-span-1">
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                  Not Visited
                </p>
                <p className={`font-mono text-lg font-extrabold tabular-nums mt-0.5 ${mutedText}`}>
                  {stats.notVisited}
                </p>
              </div>
            </div>

            {stats.answeredMarked > 0 && (
              <p className={`text-[11px] ${mutedText}`}>
                Note: <strong className="font-mono">{stats.answeredMarked}</strong> question
                {stats.answeredMarked === 1 ? ' is' : 's are'} Answered &amp; Marked for Review and{' '}
                will be counted for evaluation.
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className={`px-4 py-2 text-sm font-semibold cursor-pointer ${mutedText}`}
              >
                Continue Test
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => triggerSubmit()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 rounded-xl cursor-pointer"
              >
                Confirm &amp; Submit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Strict Full-Screen Lock Curtain — Appears whenever Escape / Fullscreen Exit is attempted */}
      {fullscreenLockBroken && !submitting && !autoSubmittedRef.current && (
        <div
          className="fixed inset-0 z-[95] bg-[#0B1120]/98 backdrop-blur-xl flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fs-lock-title"
        >
          <div className="max-w-md w-full rounded-3xl bg-[#0F172A] border-2 border-[#FACC15]/70 p-7 text-center text-white shadow-2xl space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-[#FACC15]/15 border border-[#FACC15]/40 text-[#FACC15] flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#FACC15]">
                Full-Screen Exam Lock Active
              </p>
              <h2 id="fs-lock-title" className="text-xl font-extrabold text-white">
                Exam Cannot Be Minimized
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                {mode === 'timed'
                  ? `Your answers are continuously auto-saved and the exam timer (${formatClock(secondsLeft)}) continues running. Return to full-screen mode to resume or submit your test.`
                  : 'Your answers are continuously auto-saved. Return to full-screen mode to continue or submit your practice session.'}
              </p>
            </div>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => void enterLockedFullscreen()}
                className="w-full h-12 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Expand className="w-4 h-4" />
                <span>Resume Full-Screen Test</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setFullscreenLockBroken(false);
                  setConfirmOpen(true);
                }}
                className="w-full h-11 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Submit Test</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lazy-Loaded Printable UPSC Prelims OMR Sheet Modal */}
      {printableOmrOpen && (
        <Suspense fallback={null}>
          <PrintablePaperModal
            open={printableOmrOpen}
            variant="omr"
            paperTitle={test.title}
            paperCode={paperCodeLabel}
            questionCount={effectiveTotalQuestions}
            answers={answers}
            questionIds={questions.map((q) => q.id)}
            onClose={() => setPrintableOmrOpen(false)}
          />
        </Suspense>
      )}
      {/* Confirmation Modal for One-Way Section Lock ("Submit Section & Next") */}
      {pendingSectionAdvanceOpen && strictSectionLock && activeLockedSection && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setPendingSectionAdvanceOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`max-w-md w-full rounded-2xl border shadow-2xl p-6 space-y-4 ${surfaceBg}`}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-amber-700 dark:text-amber-300" />
              </div>
              <div>
                <h2 className={`text-base font-bold ${headingText}`}>
                  Submit &amp; Lock {activeLockedSection.name}?
                </h2>
                <p className={`text-xs mt-1 leading-relaxed ${mutedText}`}>
                  This exam uses one-way sectional locking. Once you proceed to the next section, you cannot return to edit {activeLockedSection.name}.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className={`rounded-lg border p-2.5 ${dividerCls}`}>
                <p className={mutedText}>Answered</p>
                <p className={`text-sm font-bold tabular-nums ${headingText}`}>
                  {activeLockedSection.answered} / {activeLockedSection.total}
                </p>
              </div>
              <div className={`rounded-lg border p-2.5 ${dividerCls}`}>
                <p className={mutedText}>Unanswered</p>
                <p className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
                  {Math.max(0, activeLockedSection.total - activeLockedSection.answered)}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingSectionAdvanceOpen(false)}
                className={`px-4 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${toolBtnCls}`}
              >
                Stay in Section
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingSectionAdvanceOpen(false);
                  advanceToNextLockedSection();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-xs font-bold cursor-pointer"
              >
                <span>Lock &amp; Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      </div>
    </>
  );
}
