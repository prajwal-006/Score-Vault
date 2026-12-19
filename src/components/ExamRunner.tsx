import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eraser,
  Expand,
  FastForward,
  FileDown,
  FileText,
  Flag,
  Globe,
  HelpCircle,
  Info,
  LayoutGrid,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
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
import { SOFT_EASE, TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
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
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ExamRunner({
  userId,
  test,
  examName,
  examCategory,
  mode,
  initialHallStyle,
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
  const [explanationOpen, setExplanationOpen] = useState(false);

  useEffect(() => {
    setExplanationOpen(false);
  }, [currentIndex]);

  // UPSC Paper Hall Mode & Authentic Prelims/Mains Controls
  const resolvedInitialHall: ExamHallStyle =
    test.testStage === 'mains_qcab'
      ? 'paper_mains'
      : initialHallStyle ?? (userPrefs?.defaultPaperHallMode ? 'paper_prelims' : 'cbt');
  const [hallStyle, setHallStyle] = useState<ExamHallStyle>(resolvedInitialHall);
  const [sealOpen, setSealOpen] = useState<boolean>(
    resolvedInitialHall === 'paper_prelims' && (userPrefs?.showBookletSeal ?? true)
  );
  const [sealCountdown, setSealCountdown] = useState<number>(15);
  const [omrWarningMsg, setOmrWarningMsg] = useState<string | null>(null);
  const [printableOmrOpen, setPrintableOmrOpen] = useState(false);

  // Modern exam-hall controls
  const [focusMode, setFocusMode] = useState(false);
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
  const [autoAdvance, setAutoAdvance] = useState(Boolean(userPrefs?.autoAdvance));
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
    }> = [];
    const byName = new Map<string, (typeof groups)[number]>();
    questions.forEach((q, idx) => {
      const name = q.topic || 'General';
      let entry = byName.get(name);
      if (!entry) {
        entry = { name, firstIndex: idx, lastIndex: idx, total: 0, answered: 0 };
        byName.set(name, entry);
        groups.push(entry);
      }
      entry.lastIndex = idx;
      entry.total += 1;
      if (answers[q.id] !== undefined) entry.answered += 1;
    });
    return groups;
  }, [questions, answers]);

  const [runnerTheme, setRunnerTheme] = useState<'calm' | 'tcs_cbt'>('calm');
  const [manualStrictSectionLock, setManualStrictSectionLock] = useState(false);

  const strictSectionLock =
    mode === 'timed' &&
    (test.allowSectionSwitching === false || manualStrictSectionLock) &&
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
        if (next[key] === undefined) {
          next[key] = matched ? Math.max(60, Math.floor(matched.durationMinutes) * 60) : fallbackPerSection;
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

  // Optional 15-second Booklet Seal cover countdown
  useEffect(() => {
    if (!sealOpen || loading || hallStyle !== 'paper_prelims') return;
    const id = window.setInterval(() => {
      setSealCountdown((prev) => {
        if (prev <= 1) {
          setSealOpen(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sealOpen, loading, hallStyle]);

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

  const triggerSubmit = useCallback(() => {
    if (submitting || autoSubmittedRef.current) return;
    autoSubmittedRef.current = true;
    setConfirmOpen(false);
    setFullscreenLockBroken(false);
    clearExamDraft(userId, test.id, mode);
    releaseFullscreenAndKeyboard();
    void onSubmit({
      answers: latestRef.current.answers,
      durationSeconds: Math.max(1, latestRef.current.elapsedSeconds),
      questionTimes: latestRef.current.questionTimes,
      bookmarkedIds: Array.from(latestRef.current.bookmarkedIds),
      tabSwitches: latestRef.current.tabSwitches,
      confidenceTags: latestRef.current.confidenceTags,
      paperHallMode: latestRef.current.hallStyle,
    });
  }, [onSubmit, submitting, userId, test.id, mode, releaseFullscreenAndKeyboard]);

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
      if (saved.hallStyle) {
        setHallStyle(saved.hallStyle);
        setSealOpen(false);
      }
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
            hallStyle: saved.hallStyle || latestRef.current.hallStyle,
          };
          window.setTimeout(() => triggerSubmit(), 120);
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

  // Instant auto-save on every answer / mark / navigation / language change
  useEffect(() => {
    if (loading || questions.length === 0 || submitting || !draftLoadedRef.current) return;
    persistCurrentDraft();
  }, [
    loading,
    questions.length,
    submitting,
    answers,
    markedIds,
    bookmarkedIds,
    confidenceTags,
    currentIndex,
    examLanguage,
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
      const nextSecIdx = lockedSectionIndex + 1;
      setLockedSectionIndex(nextSecIdx);
      setCurrentIndex(sectionGroups[nextSecIdx].firstIndex);
    } else {
      triggerSubmit();
    }
  }, [strictSectionLock, lockedSectionIndex, sectionGroups, triggerSubmit]);

  // Master 1-second wall-clock timer + per-question stopwatch + per-section countdown
  useEffect(() => {
    if (loading || questions.length === 0 || submitting || paused || sealOpen || hallStyle === 'paper_mains') return;
    const currentQ = questions[currentIndex];
    const currentQId = currentQ?.id;
    const matchedTimerKey =
      mode === 'timed' && currentQ
        ? (test.sectionalTimers || []).find(
            (s) =>
              s.section.toLowerCase() === currentQ.topic.toLowerCase() ||
              currentQ.topic.toLowerCase().includes(s.section.toLowerCase()) ||
              s.section.toLowerCase().includes(currentQ.topic.toLowerCase())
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
          triggerSubmit();
          return;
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
      return (questions[idx]?.topic || 'General') === activeLockedSection.name;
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
      if (mode === 'practice' && practiceAnswerKey && typeof practiceAnswerKey[qId] === 'number') {
        if (optIndex === practiceAnswerKey[qId]) {
          playCorrectFeedback(audioMuted);
        } else {
          playIncorrectFeedback(audioMuted);
        }
      }
      if (autoAdvance && (!targetQuestionId || targetQuestionId === currentQuestion?.id)) {
        const nextIdx = getAdjacentIndex(currentIndex, 1);
        if (nextIdx !== null) {
          window.setTimeout(() => {
            setCurrentIndex(nextIdx);
          }, 220);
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
      audioMuted,
      autoAdvance,
      currentIndex,
      getAdjacentIndex,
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
      } else if (e.key.toLowerCase() === 'x' || e.key === 'Delete') {
        e.preventDefault();
        clearResponse();
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        toggleBookmark();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFocusMode((prev) => !prev);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setCalculatorOpen(false);
        setScratchpadOpen((prev) => !prev);
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPaperViewOpen((prev) => !prev);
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
              <div className="min-h-screen bg-[#FAF8F5] dark:bg-[#0B1120] flex items-center justify-center p-6">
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
    return (
      <div className="min-h-screen bg-[#FAF8F5] dark:bg-[#0B1120] flex items-center justify-center p-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 flex items-center gap-3 text-sm font-medium text-slate-700 dark:text-slate-200">
          <Loader2 className="w-5 h-5 text-[#EAB308] animate-spin" />
          Preparing exam paper securely...
        </div>
      </div>
    );
  }

  if (questions.length === 0 || !currentQuestion) {
    return (
      <div className="min-h-screen bg-[#FAF8F5] dark:bg-[#0B1120] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">No questions available</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            This test does not contain any published questions yet.
          </p>
          <button
            type="button"
            onClick={onExit}
            className="px-4 py-2 text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg cursor-pointer"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const isPrelimsPaper = hallStyle === 'paper_prelims';
  const isCsatPaper = /csat|paper\s*ii|paper\s*2|aptitude/i.test(
    `${test.title} ${test.sectionLabel}`
  );
  const paperCodeLabel = isCsatPaper ? 'CSAT · SERIES B' : 'GS PAPER I · SERIES A';
  const maxPaperMarks = Number((effectiveTotalQuestions * test.positiveMarks).toFixed(2));

  // Optional 15-second UPSC Prelims Booklet Seal & Instructions Cover Card
  if (isPrelimsPaper && sealOpen) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-4 sm:p-6 ${
          nightExamMode ? 'bg-[#0B1120] text-slate-100' : 'bg-[#FAF8F5] text-[#0F172A]'
        }`}
      >
        <div
          className={`max-w-2xl w-full rounded-2xl border-2 p-6 sm:p-9 shadow-xl space-y-6 ${
            nightExamMode
              ? 'bg-[#0F172A] border-[#FACC15]/70'
              : 'bg-white border-[#0F172A]'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-current/20 pb-4">
            <div>
              <p className="font-mono text-xs font-extrabold uppercase tracking-[0.16em] text-amber-700 dark:text-[#FACC15]">
                TEST BOOKLET SEAL · DO NOT OPEN UNTIL READY
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold mt-1">
                {test.title}
              </h1>
            </div>
            <span className="px-3 py-1.5 rounded-lg bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A] font-mono text-xs font-extrabold">
              {paperCodeLabel}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center font-mono">
            <div
              className={`rounded-xl border p-3.5 ${
                nightExamMode ? 'bg-slate-950 border-slate-800' : 'bg-[#FAF8F5] border-slate-200'
              }`}
            >
              <p className="text-[11px] opacity-70">Maximum Marks</p>
              <p className="text-lg font-extrabold mt-0.5 tabular-nums">{maxPaperMarks}</p>
            </div>
            <div
              className={`rounded-xl border p-3.5 ${
                nightExamMode ? 'bg-slate-950 border-slate-800' : 'bg-[#FAF8F5] border-slate-200'
              }`}
            >
              <p className="text-[11px] opacity-70">Time Allowed</p>
              <p className="text-lg font-extrabold mt-0.5 tabular-nums">
                {test.durationMinutes} Mins
              </p>
            </div>
            <div
              className={`rounded-xl border p-3.5 ${
                nightExamMode ? 'bg-slate-950 border-slate-800' : 'bg-[#FAF8F5] border-slate-200'
              }`}
            >
              <p className="text-[11px] opacity-70">Negative Marking</p>
              <p className="text-lg font-extrabold mt-0.5 text-red-600 dark:text-red-400 tabular-nums">
                -{test.negativeMarks || (isCsatPaper ? 0.83 : 0.66)}
              </p>
            </div>
          </div>

          <div
            className={`rounded-xl border p-4 text-xs leading-relaxed space-y-2 ${
              nightExamMode
                ? 'bg-slate-950/70 border-slate-800 text-slate-300'
                : 'bg-[#FEFCE8] border-amber-300/80 text-slate-800'
            }`}
          >
            <p className="font-bold uppercase tracking-wider text-[11px] text-amber-800 dark:text-[#FACC15]">
              Official UPSC Prelims Marking &amp; OMR Discipline Rules
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <strong>1/3rd Penalty for Wrong Answers:</strong>{' '}
                {isCsatPaper
                  ? 'CSAT deducts -0.83 marks (+2.50 correct) for every wrong response.'
                  : 'GS Paper I deducts -0.66 marks (+2.00 correct) for every wrong response.'}
              </li>
              <li>
                <strong>Digital OMR Discipline:</strong> Darken bubbles carefully on the OMR strip;
                modifying an already-marked bubble triggers an exam-hall discipline alert.
              </li>
              <li>
                <strong>Confidence Tagging:</strong> Tag answers as <em>100% Sure</em>,{' '}
                <em>50:50 Logic</em>, or <em>Guess</em> to calculate your Negative-Mark Leakage
                after submission.
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="font-mono text-xs opacity-75 tabular-nums">
              Seal opens automatically in <strong>{sealCountdown}s</strong>
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onExit}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setSealOpen(false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] text-sm font-extrabold cursor-pointer shadow-xs"
              >
                Break Seal &amp; Begin Paper
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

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
  const displayPassage = activeTranslatedBundle?.passageOrSetData ?? currentQuestion.passageOrSetData;
  const displayPrompt = activeTranslatedBundle?.prompt ?? currentQuestion.prompt;
  const displayStatements = activeTranslatedBundle?.statements ?? currentQuestion.statements;
  const displayOptions = activeTranslatedBundle?.options ?? currentQuestion.options;
  const displayExplanation =
    activeTranslatedBundle?.explanation ?? practiceExplanations?.[currentQuestion.id]?.explanation;
  const displayShortcutTip =
    activeTranslatedBundle?.shortcutTip ?? practiceExplanations?.[currentQuestion.id]?.shortcutTip;
  const hasPassagePane = Boolean(displayPassage?.trim());

  // Theme tokens for Real Exam-Hall CBT (TCS iON / IBPS) vs Night Exam Mode vs Calm Warm-Paper
  const isTcsCbt = runnerTheme === 'tcs_cbt';
  const dark = !isTcsCbt && nightExamMode;
  const pageBg = isTcsCbt
    ? 'bg-[#EEF2F6] text-[#111827]'
    : dark
    ? 'bg-[#0B1120] text-slate-100'
    : isPrelimsPaper
    ? 'bg-[#FAF8F5] text-[#0F172A]'
    : 'bg-[#FFFDF7] text-[#0F172A]';
  const surfaceBg = isTcsCbt
    ? 'bg-white border-[#CBD5E1]'
    : dark
    ? 'bg-[#0F172A] border-slate-800'
    : isPrelimsPaper
    ? 'bg-[#FFFEFA] border-slate-300'
    : 'bg-white border-slate-200';
  const mutedText = isTcsCbt ? 'text-slate-600' : dark ? 'text-slate-400' : 'text-slate-500';
  const headingText = isTcsCbt ? 'text-[#0F172A]' : dark ? 'text-slate-100' : 'text-[#0F172A]';
  const dividerCls = isTcsCbt ? 'border-[#CBD5E1]' : dark ? 'border-slate-800' : 'border-slate-200/80';
  const toolBtnCls = isTcsCbt
    ? 'text-white/95 hover:bg-white/15 border-white/25'
    : dark
    ? 'text-slate-300 hover:bg-slate-800 border-slate-700'
    : 'text-slate-700 hover:bg-amber-50/70 border-slate-200';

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
    <div className="space-y-5">
      {/* Authentic 5-State TCS-iON / NTA / IBPS Legend Counters */}
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div className={`flex items-center gap-2 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
          <span
            className={`w-6 h-5 bg-[#16A34A] text-white font-mono text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0 ${
              isTcsCbt ? 'rounded-t-[10px] rounded-b-[2px]' : 'rounded-md bg-[#059669]'
            }`}
          >
            {stats.answered}
          </span>
          <span>Answered</span>
        </div>
        <div className={`flex items-center gap-2 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
          <span
            className={`w-6 h-5 bg-[#EA580C] text-white font-mono text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0 ${
              isTcsCbt ? 'rounded-b-[10px] rounded-t-[2px]' : 'rounded-md bg-[#DC2626]'
            }`}
          >
            {stats.notAnswered}
          </span>
          <span>Not Answered</span>
        </div>
        <div className={`flex items-center gap-2 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
          <span
            className={`w-6 h-6 bg-[#7C3AED] text-white font-mono text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0 ${
              isTcsCbt ? 'rounded-full' : 'rounded-md w-5 h-5'
            }`}
          >
            {stats.marked}
          </span>
          <span>Marked for Review</span>
        </div>
        <div className={`flex items-center gap-2 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
          <span
            className={`w-6 h-5 font-mono text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0 ${
              isTcsCbt
                ? 'rounded-[3px] bg-[#E5E7EB] border border-slate-400 text-slate-800'
                : dark
                ? 'rounded-md bg-slate-800 text-slate-300'
                : 'rounded-md bg-slate-200 text-slate-700'
            }`}
          >
            {stats.notVisited}
          </span>
          <span>Not Visited</span>
        </div>
        <div className={`col-span-2 flex items-center gap-2 ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
          <span
            className={`relative w-6 h-6 bg-[#7C3AED] text-white font-mono text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0 ${
              isTcsCbt ? 'rounded-full' : 'rounded-md w-5 h-5'
            }`}
          >
            {stats.answeredMarked}
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#16A34A] border border-white" />
          </span>
          <span>Answered &amp; Marked for Review (Evaluated)</span>
        </div>
      </div>

      <div className={`border-t pt-4 ${dark ? 'border-slate-800' : 'border-slate-200'}`}>
        <div className="flex items-center justify-between mb-3">
          <p className={`text-xs font-semibold ${mutedText}`}>
            {strictSectionLock && activeLockedSection
              ? `${activeLockedSection.name} Palette`
              : 'Jump to Question'}
          </p>
          {strictSectionLock && (
            <span className="text-[10px] font-semibold text-amber-700 inline-flex items-center gap-1">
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

            let bgClass = isTcsCbt
              ? 'bg-[#E5E7EB] text-slate-800 border-slate-400 hover:bg-slate-300 rounded-[3px]'
              : dark
              ? 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
              : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200';
            if (st === 'answered') {
              bgClass = isTcsCbt
                ? 'bg-[#16A34A] text-white border-[#15803D] rounded-t-[10px] rounded-b-[2px]'
                : 'bg-[#059669] text-white border-[#059669]';
            } else if (st === 'answered_marked' || st === 'marked') {
              bgClass = isTcsCbt
                ? 'bg-[#7C3AED] text-white border-[#6D28D9] rounded-full'
                : 'bg-[#7C3AED] text-white border-[#7C3AED]';
            } else if (st === 'not_answered') {
              bgClass = isTcsCbt
                ? 'bg-[#EA580C] text-white border-[#C2410C] rounded-b-[10px] rounded-t-[2px]'
                : 'bg-[#DC2626] text-white border-[#DC2626]';
            }

            return (
              <motion.button
                key={`${q.id}_${st}`}
                type="button"
                disabled={!inActiveSec}
                initial={false}
                animate={
                  st !== 'not_visited'
                    ? { rotateY: [0, 18, 0], scale: [1, 1.09, 1] }
                    : { rotateY: 0, scale: 1 }
                }
                whileHover={inActiveSec ? TACTILE_HOVER : undefined}
                whileTap={inActiveSec ? TACTILE_TAP : undefined}
                transition={{ duration: 0.34, ease: SOFT_EASE }}
                style={{ perspective: 400 }}
                onClick={() => {
                  if (!inActiveSec) return;
                  setLockedPaywallOpen(false);
                  setCurrentIndex(idx);
                  setMobilePaletteOpen(false);
                }}
                title={!inActiveSec ? 'Locked until current section timer finishes' : `Question ${idx + 1}`}
                className={`relative h-10 rounded-lg border font-mono text-xs font-semibold tabular-nums transition-colors will-change-transform ${
                  inActiveSec ? 'cursor-pointer' : 'opacity-35 cursor-not-allowed'
                } ${bgClass} ${
                  isCurrent && !lockedPaywallOpen
                    ? `ring-2 ring-offset-2 ring-[#EAB308] ${dark ? 'ring-offset-slate-900' : ''}`
                    : ''
                }`}
              >
                {idx + 1}
                {st === 'answered_marked' && (
                  <span
                    title="Answered & Marked for Review (Will be evaluated)"
                    className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#10B981] border border-white"
                  />
                )}
                {isBookmarked && (
                  <span
                    title="Bookmarked"
                    className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#FACC15] border border-[#0F172A]"
                  />
                )}
              </motion.button>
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
                  className={`relative h-10 rounded-lg border font-mono text-[11px] font-semibold tabular-nums flex items-center justify-center gap-0.5 transition-all cursor-pointer ${
                    dark
                      ? 'bg-slate-950 text-amber-400/80 border-amber-900/60 hover:border-amber-600'
                      : 'bg-amber-50/70 text-[#B45309] border-amber-200 hover:bg-amber-100'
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
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-md cursor-pointer"
            >
              <Unlock className="w-3.5 h-3.5" />
              Unlock All {effectiveTotalQuestions} Questions
            </button>
          </div>
        )}
      </div>

      {/* Exam Hall Quick Tips */}
      <div className={`border-t pt-4 text-[11px] space-y-1 ${dark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
        <p>Right-click any option (or click strike icon) to eliminate distractors.</p>
        <p>Press <kbd className="font-mono font-semibold">?</kbd> anytime for keyboard shortcuts.</p>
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
        className={`min-h-screen flex flex-col transition-colors ${pageBg} ${
          privacyVeilActive ? 'blur-xl pointer-events-none select-none' : ''
        }`}
      >
      {/* Top Distraction-Free Locked Exam Bar (Calm Score Vault UI or Official TCS iON / IBPS CBT Bar) */}
      <header
        className={`sticky top-0 z-30 border-b ${
          isTcsCbt ? 'bg-[#1D4ED8] text-white border-[#1E40AF]' : surfaceBg
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              title="Full-screen locked exam session — answers auto-save continuously until you submit"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold shrink-0 ${
                isTcsCbt
                  ? 'border-white/30 bg-white/15 text-white'
                  : dark
                  ? 'border-amber-500/40 bg-amber-500/10 text-[#FACC15]'
                  : 'border-amber-300 bg-amber-50 text-[#92400E]'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isTcsCbt ? 'CBT Hall' : 'Exam Locked'}</span>
            </span>
            <div className="min-w-0">
              <p className={`text-xs truncate ${isTcsCbt ? 'text-blue-100' : mutedText}`}>{examName}</p>
              <h1 className={`text-sm sm:text-base font-bold truncate ${isTcsCbt ? 'text-white' : headingText}`}>
                {test.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Dual-Theme Toggle: Calm Score Vault UI vs Real Exam-Hall CBT (TCS iON / IBPS) */}
            <div
              className={`inline-flex items-center rounded-lg border overflow-hidden ${
                isTcsCbt
                  ? 'border-white/30 bg-[#1E40AF]'
                  : dark
                  ? 'border-slate-700 bg-slate-800/70'
                  : 'border-slate-200 bg-slate-50'
              }`}
              role="group"
              aria-label="Test runner interface theme"
            >
              <button
                type="button"
                onClick={() => setRunnerTheme('calm')}
                title="Calm Score Vault Warm-Paper Interface"
                className={`px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  !isTcsCbt
                    ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A]'
                    : 'text-blue-100 hover:bg-white/10'
                }`}
              >
                Calm UI
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunnerTheme('tcs_cbt');
                  setHallStyle('cbt');
                }}
                title="Real Exam-Hall TCS iON / IBPS CBT Interface"
                className={`px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  isTcsCbt
                    ? 'bg-white text-[#1E3A8A]'
                    : dark
                    ? 'text-slate-300 hover:bg-slate-700'
                    : 'text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                Exam-Hall CBT
              </button>
            </div>

            {/* Instant 1-Click Bilingual Toggle (EN / हिं) + Full Language Switcher */}
            {hasHindiOption && (
              <button
                type="button"
                onClick={() => setExamLanguage((prev) => (prev === 'hi' ? 'en' : 'hi'))}
                title="Instant Bilingual Switch (English / Hindi) — preserves answers & timers"
                className={`notranslate inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-extrabold transition-colors cursor-pointer whitespace-nowrap ${
                  examLanguage === 'hi'
                    ? isTcsCbt
                      ? 'bg-[#FACC15] text-[#0F172A] border-[#FACC15]'
                      : 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                    : isTcsCbt
                    ? 'bg-white/10 text-white border-white/30 hover:bg-white/20'
                    : dark
                    ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                    : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                }`}
                translate="no"
              >
                <span>{examLanguage === 'hi' ? 'हिं → EN' : 'EN / हिं'}</span>
                {translatingQuestion && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
              </button>
            )}

            {languagePolicy.languages.length > 2 ? (
              <div
                className={`notranslate hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
                  isTcsCbt
                    ? 'bg-white/10 border-white/25 text-white'
                    : dark
                    ? 'bg-slate-800 border-slate-700 text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-900'
                }`}
                translate="no"
                title={languagePolicy.policyLabel}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                <select
                  aria-label="Exam paper language"
                  value={examLanguage}
                  onChange={(e) => setExamLanguage(e.target.value)}
                  className="bg-transparent text-xs font-bold focus:outline-none cursor-pointer max-w-[105px]"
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
            ) : !hasHindiOption ? (
              <span
                title={languagePolicy.policyLabel}
                className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
                  isTcsCbt
                    ? 'bg-white/10 border-white/25 text-blue-100'
                    : dark
                    ? 'bg-slate-800/80 border-slate-700 text-slate-300'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <Globe className="w-3 h-3 shrink-0" />
                <span>EN Only</span>
              </span>
            ) : null}
            {/* Master Timer — visual pulsing urgency animation when < 2 minutes remain */}
            <div
              role="timer"
              aria-live={mode === 'timed' && secondsLeft > 0 && secondsLeft < 120 ? 'polite' : 'off'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-sm font-semibold tabular-nums transition-colors ${
                mode === 'timed' && secondsLeft > 0 && secondsLeft < 120
                  ? 'bg-red-50 dark:bg-red-950/70 border-red-400 dark:border-red-500 text-[#DC2626] dark:text-red-300 font-bold sv-timer-urgent'
                  : dark
                  ? 'bg-slate-800 border-slate-700 text-slate-100'
                  : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            >
              <Clock
                className={`w-4 h-4 ${
                  mode === 'timed' && secondsLeft > 0 && secondsLeft < 120
                    ? 'text-[#DC2626] dark:text-red-400 animate-pulse'
                    : ''
                }`}
              />
              {mode === 'timed' ? formatClock(secondsLeft) : formatClock(elapsedSeconds)}
              <span
                className={`text-[11px] font-sans font-normal hidden xl:inline ${
                  mode === 'timed' && secondsLeft > 0 && secondsLeft < 120
                    ? 'text-[#DC2626] dark:text-red-300 font-semibold'
                    : mutedText
                }`}
              >
                {mode === 'timed' ? 'left' : paused ? 'paused' : 'elapsed'}
              </span>
            </div>

            {/* Subtle Answer & Timer Audio Feedback Toggle (all modes) */}
            <button
              type="button"
              onClick={() => {
                setAudioMuted((prev) => {
                  const next = !prev;
                  setQuizAudioMuted(next);
                  return next;
                });
              }}
              title={
                audioMuted
                  ? 'Unmute audio feedback (chimes & timer alerts)'
                  : 'Mute audio feedback (chimes & timer alerts)'
              }
              aria-label={
                audioMuted
                  ? 'Unmute audio feedback (chimes & timer alerts)'
                  : 'Mute audio feedback (chimes & timer alerts)'
              }
              className={`p-2 rounded-lg border transition-colors cursor-pointer ${toolBtnCls}`}
            >
              {audioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {/* Pause/Resume in Practice Mode */}
            {mode === 'practice' && (
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                title={paused ? 'Resume Practice Timer' : 'Pause Practice Timer'}
                className={`p-2 rounded-lg border transition-colors cursor-pointer ${toolBtnCls}`}
              >
                {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
            )}

            {/* Calculator Toggle */}
            <button
              type="button"
              onClick={() => {
                setScratchpadOpen(false);
                setCalculatorOpen((p) => !p);
              }}
              title="Toggle Quick Calculator"
              className={`hidden sm:inline-flex p-2 rounded-lg border transition-colors cursor-pointer ${
                calculatorOpen
                  ? 'bg-[#FACC15] text-[#0F172A] border-[#EAB308]'
                  : toolBtnCls
              }`}
              aria-label="Toggle calculator"
            >
              <Calculator className="w-4 h-4" />
            </button>

            {/* Rough Sheet / Scratchpad Toggle */}
            <button
              type="button"
              onClick={() => {
                setCalculatorOpen(false);
                setScratchpadOpen((p) => !p);
              }}
              title="Toggle Digital Rough Sheet (R)"
              className={`hidden sm:inline-flex p-2 rounded-lg border transition-colors cursor-pointer ${
                scratchpadOpen
                  ? 'bg-[#FACC15] text-[#0F172A] border-[#EAB308]'
                  : toolBtnCls
              }`}
              aria-label="Toggle rough sheet scratchpad"
            >
              <PenTool className="w-4 h-4" />
            </button>

            {/* Full Question Paper Overview */}
            <button
              type="button"
              onClick={() => setPaperViewOpen(true)}
              title="Full Question Paper View (P)"
              className={`hidden md:inline-flex p-2 rounded-lg border transition-colors cursor-pointer ${toolBtnCls}`}
              aria-label="View full question paper"
            >
              <FileText className="w-4 h-4" />
            </button>

            {/* Instructions & Marking Legend */}
            <button
              type="button"
              onClick={() => setInstructionsOpen(true)}
              title="Exam Instructions & Marking Legend"
              className={`hidden md:inline-flex p-2 rounded-lg border transition-colors cursor-pointer ${toolBtnCls}`}
              aria-label="Exam instructions and marking scheme"
            >
              <Info className="w-4 h-4" />
            </button>

            {/* Auto-Advance Speed Toggle */}
            <button
              type="button"
              onClick={() => setAutoAdvance((p) => !p)}
              title={
                autoAdvance
                  ? 'Auto-Advance ON (jumps to next question on option select)'
                  : 'Enable Auto-Advance for rapid speed drills'
              }
              className={`hidden xl:inline-flex p-2 rounded-lg border transition-colors cursor-pointer ${
                autoAdvance
                  ? 'bg-[#059669] text-white border-[#059669]'
                  : toolBtnCls
              }`}
              aria-label="Toggle auto-advance"
            >
              <FastForward className="w-4 h-4" />
            </button>

            {/* Paper Hall Mode Toggle (CBT | Prelims Paper | Mains QCAB) */}
            <div
              className={`hidden sm:inline-flex items-center rounded-lg border overflow-hidden ${
                dark ? 'border-slate-700 bg-slate-800/60' : 'border-slate-200 bg-slate-50'
              }`}
              role="group"
              aria-label="Paper Hall Mode toggle"
            >
              {(
                [
                  { id: 'cbt' as ExamHallStyle, label: 'CBT' },
                  { id: 'paper_prelims' as ExamHallStyle, label: 'Paper' },
                  { id: 'paper_mains' as ExamHallStyle, label: 'QCAB' },
                ]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setHallStyle(item.id);
                    if (item.id === 'paper_prelims') {
                      setSealOpen(false);
                    }
                  }}
                  title={
                    item.id === 'cbt'
                      ? 'Standard Digital CBT View'
                      : item.id === 'paper_prelims'
                      ? 'UPSC Prelims Paper Booklet + Digital OMR'
                      : 'UPSC Mains QCAB Answer Writing Mode'
                  }
                  className={`px-2 py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                    hallStyle === item.id
                      ? 'bg-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:text-[#0F172A]'
                      : dark
                      ? 'text-slate-300 hover:bg-slate-700'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {isPrelimsPaper && (
              <button
                type="button"
                onClick={() => setPrintableOmrOpen(true)}
                title="Download Printable UPSC OMR Sheet"
                className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer ${
                  dark
                    ? 'border-[#FACC15]/40 bg-amber-500/15 text-[#FACC15] hover:bg-amber-500/25'
                    : 'border-amber-300 bg-[#FEF9C3] text-[#0F172A] hover:bg-[#FACC15]'
                }`}
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>OMR</span>
              </button>
            )}

            {/* Explicit A- / A / A+ Text Zoom Controls */}
            <div
              className={`hidden md:inline-flex items-center rounded-lg border overflow-hidden ${
                dark ? 'border-slate-700 bg-slate-800/60' : 'border-slate-200 bg-slate-50'
              }`}
              role="group"
              aria-label="Font zoom controls"
            >
              {(
                [
                  { id: 'sm', label: 'A-' },
                  { id: 'md', label: 'A' },
                  { id: 'lg', label: 'A+' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFontScale(item.id)}
                  title={`Text size: ${item.label}`}
                  className={`px-2 py-1.5 text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                    fontScale === item.id
                      ? 'bg-[#FACC15] text-[#0F172A]'
                      : dark
                      ? 'text-slate-300 hover:bg-slate-700'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Dark Eye-Care Mode Toggle */}
            <button
              type="button"
              onClick={() => setNightExamMode((p) => !p)}
              title={dark ? 'Switch to Warm Paper Sheet' : 'Switch to Dark Charcoal Mode'}
              className={`inline-flex p-2 rounded-lg border transition-colors cursor-pointer ${toolBtnCls}`}
              aria-label="Toggle paper dark mode"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Browser Fullscreen Re-Lock Button (only enters fullscreen, never exits/minimizes) */}
            {!isFullscreen && !fullscreenUnsupported && (
              <button
                type="button"
                onClick={() => void enterLockedFullscreen()}
                title="Enter Full-Screen Exam Lock"
                className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A] text-xs font-bold transition-colors cursor-pointer"
                aria-label="Enter full-screen exam lock"
              >
                <Expand className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Shortcuts Guide */}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard Shortcuts (?)"
              className={`hidden md:inline-flex p-2 rounded-lg border transition-colors cursor-pointer ${toolBtnCls}`}
              aria-label="Keyboard shortcuts"
            >
              <HelpCircle className="w-4 h-4" />
            </button>

            {/* Focus Mode Toggle */}
            <button
              type="button"
              onClick={() => setFocusMode((prev) => !prev)}
              title="Toggle Focus Mode (F)"
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${toolBtnCls}`}
            >
              {focusMode ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  Palette
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  Focus
                </>
              )}
            </button>

            {/* Phone & Tablet Exam Tools Drawer Toggle (exposes all tools hidden below xl) */}
            <button
              type="button"
              onClick={() => setMobileToolsOpen(true)}
              className={`xl:hidden relative inline-flex items-center gap-1 px-2.5 py-2 border rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                calculatorOpen || scratchpadOpen || autoAdvance || isFullscreen
                  ? 'bg-[#FACC15] text-[#0F172A] border-[#EAB308]'
                  : toolBtnCls
              }`}
              aria-label="Open exam tools"
              title="All Exam Tools (Calculator, Rough Sheet, Paper View, Mode, Zoom & More)"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">Tools</span>
            </button>

            {/* Mobile Palette Toggle */}
            <button
              type="button"
              onClick={() => setMobilePaletteOpen(true)}
              className={`lg:hidden p-2 border rounded-lg cursor-pointer ${toolBtnCls}`}
              aria-label="Open question palette"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer shadow-xs"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span className="hidden sm:inline">Grading...</span>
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

        {/* Official TCS iON / IBPS Candidate Sub-Header Strip when Exam-Hall CBT is Active */}
        {isTcsCbt && (
          <div className="bg-[#0F2C6B] border-t border-blue-800/80 text-blue-100">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span>
                CBT INTERFACE · {examName} · Marking: +{test.positiveMarks} / -{test.negativeMarks}
              </span>
              <span>
                Answered: {stats.answered}/{questions.length} · Marked: {stats.marked + stats.answeredMarked} · Question Timer: {currentQSeconds}s
              </span>
            </div>
          </div>
        )}

        {/* Live Progress Track */}
        <div
          className={`h-1 w-full overflow-hidden ${
            isTcsCbt ? 'bg-blue-950' : dark ? 'bg-slate-800' : 'bg-amber-100/70'
          }`}
        >
          <div
            className={`h-full transition-transform duration-200 origin-left ${
              isTcsCbt ? 'bg-[#38BDF8]' : 'bg-[#EAB308]'
            }`}
            style={{ transform: `scaleX(${Math.max(0.02, progressPct / 100)})` }}
          />
        </div>
      </header>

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

      {/* Live Section Switcher & Strict Sectional Lock Strip */}
      {(sectionGroups.length > 1 ||
        (mode === 'timed' && test.sectionalTimers && test.sectionalTimers.length > 0)) && (
        <div className={`border-b ${dark ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200'}`}>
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
                : currentQuestion.topic === sec.name;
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
                onClick={advanceToNextLockedSection}
                className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-slate-900 text-white hover:bg-slate-800 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Next Section
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Split Exam Workspace */}
      <div
        className={`flex-1 w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 md:pb-8 ${
          focusMode ? 'max-w-3xl' : 'max-w-7xl'
        }`}
      >
        <div className={`grid grid-cols-1 gap-6 items-start ${focusMode ? '' : 'lg:grid-cols-12'}`}>
          {/* Question Stage */}
          <div className={focusMode ? '' : 'lg:col-span-8'}>
            <div
              data-protected-question="true"
              className={`relative border rounded-xl p-6 sm:p-8 space-y-6 sv-protected-question ${surfaceBg}`}
            >
              {/* Paused Veil in Practice Mode */}
              {paused && (
                <div className="absolute inset-0 z-20 rounded-xl bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center text-white space-y-4">
                  <Pause className="w-8 h-8 text-blue-400" />
                  <div>
                    <h2 className="text-xl font-bold">Practice Timer Paused</h2>
                    <p className="text-sm text-slate-300 mt-1">
                      Take a breather—your answers and elapsed clock are safely paused.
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
                  <span aria-hidden="true">·</span>
                  <span
                    className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                      currentQSeconds >= 45 ? 'text-[#D97706] font-semibold' : mutedText
                    }`}
                    title="Time spent on this question"
                  >
                    <Timer className="w-3.5 h-3.5" />
                    {formatClock(currentQSeconds)}
                  </span>
                  {mode === 'timed' && currentQSeconds >= 75 && (
                    <span className="text-[11px] font-semibold text-[#D97706]">
                      · Pace alert: consider marking &amp; moving on
                    </span>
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
                      className={`xl:col-span-5 xl:max-h-[58vh] xl:overflow-y-auto rounded-xl border p-4 space-y-2 ${
                        dark
                          ? 'bg-slate-950/70 border-slate-800 text-slate-200'
                          : 'bg-[#FFFDF7] border-amber-200/80 text-slate-800'
                      }`}
                    >
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#B45309]">
                        Directions / Passage / Data Set
                      </p>
                      <div className={`${passageTextSize} leading-relaxed whitespace-pre-line font-sans`}>
                        {displayPassage}
                      </div>
                    </div>
                  )}

                  <div className={hasPassagePane ? 'xl:col-span-7 space-y-5' : 'space-y-6'}>
                    <h2
                      className={`${promptTextSize} font-semibold leading-relaxed whitespace-pre-line ${headingText}`}
                    >
                      {displayPrompt}
                    </h2>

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
                            {stmt}
                          </p>
                        ))}
                      </div>
                    )}

                    <div className="space-y-3" role="radiogroup" aria-label="Answer options">
                      {displayOptions.map((opt, idx) => {
                        const isSelected = selectedForCurrent === idx;
                        const isEliminated = eliminatedForCurrent.includes(idx);

                        const cardStyle = isSelected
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
                                key={`radio_${currentQuestion.id}_${idx}_${isSelected}`}
                                initial={false}
                                animate={
                                  isSelected
                                    ? { scale: [0.75, 1.18, 1] }
                                    : { scale: 1 }
                                }
                                transition={{ type: 'spring', stiffness: 520, damping: 18 }}
                                className={`font-mono text-xs font-bold w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 border will-change-transform ${
                                  isSelected
                                    ? 'bg-[#FACC15] border-[#0F172A] text-[#0F172A] shadow-xs'
                                    : dark
                                    ? 'bg-slate-800 border-slate-700 text-slate-300'
                                    : 'bg-slate-50 border-slate-300 text-slate-700'
                                }`}
                              >
                                {OPTION_LETTERS[idx]}
                              </motion.span>
                              <span
                                className={`${optionTextSize} leading-relaxed flex-1 transition-opacity ${
                                  isEliminated ? 'line-through opacity-40' : ''
                                }`}
                              >
                                {opt}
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

                    {/* Smooth Practice-Mode Explanation Drawer (GPU transform/opacity reveal) */}
                    {mode === 'practice' &&
                      selectedForCurrent !== undefined &&
                      practiceExplanations?.[currentQuestion.id] && (
                        <div
                          className={`rounded-xl border overflow-hidden ${
                            dark
                              ? 'border-emerald-800/70 bg-emerald-950/30'
                              : 'border-[#6E9C87]/45 bg-[#F3F8F5]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setExplanationOpen((o) => !o)}
                            className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-bold cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                              <Sparkles className="w-3.5 h-3.5" />
                              {selectedForCurrent ===
                              practiceExplanations[currentQuestion.id].correctIndex
                                ? 'Correct! View Explanation'
                                : `Correct Answer: Option ${
                                    OPTION_LETTERS[
                                      practiceExplanations[currentQuestion.id].correctIndex
                                    ]
                                  } · View Explanation`}
                            </span>
                            <motion.span
                              animate={{ rotate: explanationOpen ? 180 : 0 }}
                              transition={{ duration: 0.2 }}
                              className="inline-flex text-slate-500"
                            >
                              <ChevronDown className="w-4 h-4" />
                            </motion.span>
                          </button>
                          <AnimatePresence initial={false}>
                            {explanationOpen && (
                              <motion.div
                                key="explanation-body"
                                initial={{ opacity: 0, y: -6, scaleY: 0.96 }}
                                animate={{ opacity: 1, y: 0, scaleY: 1 }}
                                exit={{ opacity: 0, y: -4, scaleY: 0.96 }}
                                style={{ transformOrigin: 'top center' }}
                                transition={{ duration: 0.22, ease: SOFT_EASE }}
                                className={`px-4 pb-3.5 pt-1 text-xs leading-relaxed border-t ${
                                  dark
                                    ? 'border-emerald-900/50 text-slate-200'
                                    : 'border-[#6E9C87]/25 text-slate-700'
                                }`}
                              >
                                <p>{displayExplanation}</p>
                                {displayShortcutTip && (
                                  <p className="mt-2 font-semibold text-emerald-800 dark:text-emerald-300">
                                    Shortcut: {displayShortcutTip}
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

                    {/* Clean 3-Level In-Test Confidence Selector (Single Compact Row) */}
                    <div
                      className={`pt-2 flex flex-wrap items-center justify-between gap-2.5 border-t ${dividerCls}`}
                    >
                      <span className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
                        Confidence Tag
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Confidence tag">
                        {(
                          [
                            { id: 'sure' as ConfidenceTag, label: '100% Sure', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                            { id: 'fifty_fifty' as ConfidenceTag, label: '50:50 Logic', activeCls: 'bg-[#FACC15] text-[#0F172A] border-[#0F172A]' },
                            { id: 'guess' as ConfidenceTag, label: 'Guess', activeCls: 'bg-red-600 text-white border-red-600' },
                          ]
                        ).map((c) => {
                          const isActive = confidenceForCurrent === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => toggleConfidenceTag(c.id)}
                              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                                isActive
                                  ? c.activeCls
                                  : dark
                                  ? 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-400'
                              }`}
                            >
                              {c.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>

              {/* Action Controls Bar */}
              <div className={`pt-4 border-t flex flex-wrap items-center justify-between gap-3 ${dividerCls}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={prevQuestionIdx === null}
                    onClick={() => {
                      if (prevQuestionIdx !== null) setCurrentIndex(prevQuestionIdx);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium disabled:opacity-40 border rounded-lg cursor-pointer ${toolBtnCls}`}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Previous
                  </button>

                  <button
                    type="button"
                    onClick={clearResponse}
                    disabled={selectedForCurrent === undefined}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium disabled:opacity-40 border rounded-lg cursor-pointer ${toolBtnCls}`}
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Clear
                  </button>

                  <button
                    type="button"
                    onClick={markForReviewAndNext}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border rounded-lg cursor-pointer ${
                      dark
                        ? 'text-purple-200 bg-purple-950/60 hover:bg-purple-950 border-purple-700'
                        : 'text-[#6D28D9] bg-purple-50 hover:bg-purple-100 border-purple-200'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    Mark &amp; Next
                  </button>
                </div>

                {nextQuestionIdx !== null ? (
                  <button
                    type="button"
                    onClick={saveAndNext}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg transition-colors whitespace-nowrap cursor-pointer shadow-xs"
                  >
                    Save &amp; Next
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : strictSectionLock && lockedSectionIndex + 1 < sectionGroups.length ? (
                  <button
                    type="button"
                    onClick={advanceToNextLockedSection}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Submit Section &amp; Continue
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : lockedQuestionsCount > 0 ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setLockedPaywallOpen(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Unlock Remaining ({lockedQuestionsCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmOpen(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#059669] hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Submit Preview
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(true)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#059669] hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Review &amp; Submit
                    <Send className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right-Side Question Palette or Digital OMR Bubble Strip (Desktop) */}
          {!focusMode && (
            <aside className={`hidden lg:block lg:col-span-4 border rounded-xl p-5 sticky top-24 ${surfaceBg}`}>
              {isPrelimsPaper ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-current/10">
                    <div>
                      <h3 className={`text-sm font-extrabold tracking-tight ${headingText}`}>
                        Digital OMR Bubble Strip
                      </h3>
                      <p className={`text-[11px] font-mono ${mutedText}`}>{paperCodeLabel}</p>
                    </div>
                    <span className={`font-mono text-xs font-bold tabular-nums ${headingText}`}>
                      {answeredCount}/{questions.length}
                    </span>
                  </div>

                  <div className="max-h-[52vh] overflow-y-auto pr-1 space-y-1.5">
                    {questions.map((q, idx) => {
                      const markedOpt = answers[q.id];
                      const isCur = idx === currentIndex;
                      return (
                        <div
                          key={q.id}
                          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border transition-colors ${
                            isCur
                              ? dark
                                ? 'border-[#FACC15] bg-amber-500/10'
                                : 'border-[#0F172A] bg-[#FEF9C3]/70'
                              : dark
                              ? 'border-slate-800/80 bg-slate-950/40'
                              : 'border-slate-200/70 bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setCurrentIndex(idx)}
                            className={`font-mono text-xs font-bold tabular-nums w-8 text-left cursor-pointer ${headingText}`}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </button>
                          <div className="flex items-center gap-2">
                            {OPTION_LETTERS.map((ltr, optIdx) => {
                              const filled = markedOpt === optIdx;
                              return (
                                <button
                                  key={ltr}
                                  type="button"
                                  onClick={() => {
                                    setCurrentIndex(idx);
                                    selectOption(optIdx, q.id);
                                  }}
                                  aria-label={`Q${idx + 1} option ${ltr}`}
                                  className={`w-6 h-6 rounded-full border-2 text-[10px] font-mono font-extrabold flex items-center justify-center transition-all cursor-pointer ${
                                    filled
                                      ? 'bg-[#0F172A] border-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:border-[#FACC15] dark:text-[#0F172A] scale-105'
                                      : dark
                                      ? 'border-slate-600 text-slate-400 hover:border-[#FACC15]'
                                      : 'border-slate-400 text-slate-600 hover:border-[#0F172A]'
                                  }`}
                                >
                                  {ltr}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPrintableOmrOpen(true)}
                    className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold transition-colors cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Download Printable OMR Sheet
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between mb-4">
                    <h3 className={`text-sm font-bold ${headingText}`}>Question Palette</h3>
                    <span className={`font-mono text-xs tabular-nums ${mutedText}`}>
                      {answeredCount}/{questions.length} answered
                    </span>
                  </div>
                  {renderPaletteBody()}
                </>
              )}
            </aside>
          )}
        </div>
      </div>

      {/* Sticky Bottom Mobile Action Bar (Previous | Mark | Save & Next) */}
      <div
        className={`md:hidden fixed bottom-0 inset-x-0 z-30 border-t px-3 py-2.5 flex items-center justify-between gap-2 ${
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
          Previous
        </button>

        <button
          type="button"
          onClick={markForReviewAndNext}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-2.5 text-xs font-semibold rounded-lg border cursor-pointer ${
            dark
              ? 'text-purple-200 bg-purple-950/60 border-purple-700'
              : 'text-[#6D28D9] bg-purple-50 border-purple-200'
          }`}
        >
          <Flag className="w-3.5 h-3.5" />
          Mark
        </button>

        {nextQuestionIdx !== null ? (
          <button
            type="button"
            onClick={saveAndNext}
            className="flex-[1.35] inline-flex items-center justify-center gap-1 py-2.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] rounded-lg cursor-pointer"
          >
            Save &amp; Next
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : strictSectionLock && lockedSectionIndex + 1 < sectionGroups.length ? (
          <button
            type="button"
            onClick={advanceToNextLockedSection}
            className="flex-[1.35] inline-flex items-center justify-center gap-1 py-2.5 text-xs font-bold text-white bg-[#0F172A] rounded-lg cursor-pointer"
          >
            Next Section
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="flex-[1.35] inline-flex items-center justify-center gap-1 py-2.5 text-xs font-semibold text-white bg-[#059669] rounded-lg cursor-pointer"
          >
            Submit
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
                <span className={`font-semibold ${headingText}`}>Issue Category</span>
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
                <span className={`font-semibold ${headingText}`}>Optional Note</span>
                <textarea
                  rows={3}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Briefly describe what looks incorrect..."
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
                Submit Feedback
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
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4 xl:hidden"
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
                <h3 className="text-base font-bold">Exam Tools &amp; View</h3>
                <p className={`text-xs ${mutedText}`}>
                  All test utilities available on phone &amp; tablet
                </p>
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

            {/* Paper Hall Mode */}
            <div className="space-y-2">
              <p className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
                Paper Mode
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'cbt' as ExamHallStyle, label: 'CBT Screen' },
                    { id: 'paper_prelims' as ExamHallStyle, label: 'Prelims Paper' },
                    { id: 'paper_mains' as ExamHallStyle, label: 'Mains QCAB' },
                  ]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setHallStyle(item.id);
                      if (item.id === 'paper_prelims') setSealOpen(false);
                      setMobileToolsOpen(false);
                    }}
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      hallStyle === item.id
                        ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A] dark:border-[#FACC15]'
                        : toolBtnCls
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {isPrelimsPaper && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen(false);
                    setPrintableOmrOpen(true);
                  }}
                  className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold rounded-xl border cursor-pointer ${
                    dark
                      ? 'border-[#FACC15]/40 bg-amber-500/15 text-[#FACC15]'
                      : 'border-amber-300 bg-[#FEF9C3] text-[#0F172A]'
                  }`}
                >
                  <FileDown className="w-4 h-4" />
                  Download Printable OMR Sheet
                </button>
              )}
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
                  onClick={() => setAutoAdvance((p) => !p)}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                    autoAdvance
                      ? 'bg-[#059669] text-white border-[#059669]'
                      : toolBtnCls
                  }`}
                >
                  <FastForward className="w-4 h-4 shrink-0" />
                  <span>Auto-Advance: {autoAdvance ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setNightExamMode((p) => !p)}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${toolBtnCls}`}
                >
                  {dark ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
                  <span>{dark ? 'Light Paper' : 'Dark Eye-Care'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFocusMode((p) => !p);
                    setMobileToolsOpen(false);
                  }}
                  className={`min-h-[46px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold text-left cursor-pointer ${
                    focusMode
                      ? 'bg-[#0F172A] text-[#FACC15] border-[#0F172A] dark:bg-[#FACC15] dark:text-[#0F172A]'
                      : toolBtnCls
                  }`}
                >
                  {focusMode ? (
                    <Minimize2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <Maximize2 className="w-4 h-4 shrink-0" />
                  )}
                  <span>{focusMode ? 'Exit Focus' : 'Focus Mode'}</span>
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
                    <span>Enter Full-Screen Lock</span>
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
                  <span>Keyboard Shortcuts Guide</span>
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
                  Questions: {effectiveTotalQuestions} · Duration: {test.durationMinutes} min · Correct: +{test.positiveMarks} · Wrong:{' '}
                  {test.negativeMarks > 0 ? `-${test.negativeMarks}` : '0'}
                </p>
                {strictSectionLock && (
                  <p className="font-semibold text-[#B45309]">
                    Strict Sectional Timing Enabled: Sections unlock sequentially and auto-advance when each section clock ends.
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <p className={`font-semibold ${headingText}`}>TCS-iON / NTA Palette Color Key:</p>
                <ul className="space-y-1">
                  <li><strong className="text-[#059669]">Green (Answered):</strong> Saved and counted for scoring.</li>
                  <li><strong className="text-[#DC2626]">Red (Not Answered):</strong> Visited without selecting an option.</li>
                  <li><strong className="text-[#7C3AED]">Purple (Marked for Review):</strong> Flagged for revisit; not evaluated unless answered.</li>
                  <li><strong className="text-[#7C3AED]">Purple + Green Dot (Answered &amp; Marked):</strong> Flagged AND considered for evaluation if left saved.</li>
                  <li><strong>Grey (Not Visited):</strong> Not yet opened.</li>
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
                ['F', 'Toggle Focus Mode (hide/show palette)'],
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
                  Answered
                </p>
                <p className="font-mono text-lg font-extrabold text-[#059669] tabular-nums mt-0.5">
                  {answeredCount}
                </p>
              </div>
              <div className="p-1.5">
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                  Not Answered
                </p>
                <p className="font-mono text-lg font-extrabold text-[#DC2626] tabular-nums mt-0.5">
                  {stats.notAnswered}
                </p>
              </div>
              <div className="p-1.5">
                <p className={`text-[10px] font-semibold uppercase tracking-wide ${mutedText}`}>
                  Marked
                </p>
                <p className="font-mono text-lg font-extrabold text-[#7C3AED] tabular-nums mt-0.5">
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
                onClick={triggerSubmit}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-extrabold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-xl cursor-pointer shadow-xs"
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
                Your answers are continuously auto-saved and the exam timer ({mode === 'timed' ? formatClock(secondsLeft) : formatClock(elapsedSeconds)}) continues running. Return to full-screen mode to resume or submit your test.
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
      </div>
    </>
  );
}
