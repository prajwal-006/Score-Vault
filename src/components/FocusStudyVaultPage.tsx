import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  CloudRain,
  Copy,
  Crown,
  Flame,
  Lock,
  Maximize2,
  Minimize2,
  Palette,
  ShieldCheck,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  Waves,
  Zap,
} from 'lucide-react';
import { focusAudioEngine, type AmbientSoundMode } from '../lib/focusAudioEngine';
import {
  buildQuickRecallQuestionsForSubject,
  CIVIL_SERVICES_QUOTES,
  createEmptyStudyStats,
  createSilentFocusRoom,
  fetchMyStudyStats,
  formatMinutesAsHours,
  joinSilentFocusRoom,
  recordCompletedFocusSession,
  subscribeToSilentFocusRoom,
  updateSilentFocusRoomState,
} from '../lib/focusService';
import {
  FOCUS_SUBJECT_TAGS,
  type FocusRoomRecord,
  type FocusSubjectTag,
  type PatronPerksRecord,
  type TestQuestion,
  type UpscTreeNode,
  type UserProfile,
  type UserStudyStats,
} from '../types/platform';

interface FocusStudyVaultPageProps {
  user: User | null;
  profile: UserProfile | null;
  patronPerks?: PatronPerksRecord | null;
  friendsEnabled?: boolean;
  donationsEnabled?: boolean;
  initialRoomCode?: string;
  upscNodes: UpscTreeNode[];
  onBack: () => void;
  onOpenAuth: () => void;
  onOpenRivals: () => void;
  onOpenFuelVault?: () => void;
  onStartQuickRecall: (subject: FocusSubjectTag, questions: TestQuestion[]) => void;
}

type VaultPhase = 'setup' | 'focusing' | 'completed' | 'interrupted';
type FocusThemeId = 'classic_dark' | 'warm_sepia' | 'sage_sanctuary' | 'midnight_gold';

interface FocusThemePalette {
  id: FocusThemeId;
  label: string;
  patronOnly: boolean;
  bgClass: string;
  textClass: string;
  mutedTextClass: string;
  cardBgClass: string;
  ringTrack: string;
  ringStroke: string;
}

const FOCUS_VAULT_THEMES: FocusThemePalette[] = [
  {
    id: 'classic_dark',
    label: 'Classic Dark',
    patronOnly: false,
    bgClass: 'bg-[#1E2022]',
    textClass: 'text-[#F3F1EC]',
    mutedTextClass: 'text-[#A5A198]',
    cardBgClass: 'bg-[#272A2D] border-[#35393D]',
    ringTrack: '#2E3236',
    ringStroke: '#6FA680',
  },
  {
    id: 'warm_sepia',
    label: 'Warm Sepia',
    patronOnly: false,
    bgClass: 'bg-[#26211C]',
    textClass: 'text-[#F6EFE2]',
    mutedTextClass: 'text-[#C2B6A3]',
    cardBgClass: 'bg-[#322B24] border-[#463C32]',
    ringTrack: '#3D342C',
    ringStroke: '#D99B66',
  },
  {
    id: 'sage_sanctuary',
    label: 'Sage Sanctuary',
    patronOnly: true,
    bgClass: 'bg-[#14231B]',
    textClass: 'text-[#ECF5EF]',
    mutedTextClass: 'text-[#9CB8A6]',
    cardBgClass: 'bg-[#1D3126] border-[#2E4D3B]',
    ringTrack: '#233B2E',
    ringStroke: '#6FCF97',
  },
  {
    id: 'midnight_gold',
    label: 'Midnight Gold',
    patronOnly: true,
    bgClass: 'bg-[#111524]',
    textClass: 'text-[#FAF5E4]',
    mutedTextClass: 'text-[#C8B98D]',
    cardBgClass: 'bg-[#1A2036] border-[#3B3321]',
    ringTrack: '#242C47',
    ringStroke: '#FACC15',
  },
];

const PRESET_DURATIONS = [25, 50, 90] as const;
const STRICT_AWAY_GRACE_SECONDS = 10;

function formatTimerMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function FocusStudyVaultPage({
  user,
  profile,
  patronPerks,
  friendsEnabled = true,
  donationsEnabled = true,
  initialRoomCode,
  upscNodes,
  onBack,
  onOpenAuth,
  onOpenRivals,
  onOpenFuelVault,
  onStartQuickRecall,
}: FocusStudyVaultPageProps) {
  const hasRainyLibraryPerk = Boolean(patronPerks?.hasRainyLibraryAudio);
  const hasGuardianThemesPerk = Boolean(patronPerks?.hasGuardianThemes);
  const myUsername =
    (profile?.username || user?.displayName || user?.email?.split('@')[0] || 'aspirant')
      .replace(/^@/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 20) || 'aspirant';

  // Setup state
  const [subject, setSubject] = useState<FocusSubjectTag>('Polity');
  const [readingGoal, setReadingGoal] = useState('');
  const [durationMinutes, setDurationMinutes] = useState<number>(50);
  const [customMinutesInput, setCustomMinutesInput] = useState<string>('');
  const [strictMode, setStrictMode] = useState<boolean>(true);
  const [ambientMode, setAmbientMode] = useState<AmbientSoundMode>('off');
  const [ambientVolume, setAmbientVolume] = useState<number>(0.35);
  const [focusThemeId, setFocusThemeId] = useState<FocusThemeId>('classic_dark');

  const activeTheme =
    FOCUS_VAULT_THEMES.find((t) => t.id === focusThemeId) || FOCUS_VAULT_THEMES[0];

  // Vault runtime state
  const [phase, setPhase] = useState<VaultPhase>('setup');
  const [secondsLeft, setSecondsLeft] = useState<number>(50 * 60);
  const [totalSessionSeconds, setTotalSessionSeconds] = useState<number>(50 * 60);
  const [quoteIdx, setQuoteIdx] = useState<number>(() =>
    Math.floor(Math.random() * CIVIL_SERVICES_QUOTES.length)
  );
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [strictWarningText, setStrictWarningText] = useState<string | null>(null);
  const [awayDurationSeconds, setAwayDurationSeconds] = useState<number>(0);

  // Completion & personal stats
  const [studyStats, setStudyStats] = useState<UserStudyStats>(() =>
    createEmptyStudyStats(user?.uid || 'guest', myUsername)
  );
  const [lastXpAwarded, setLastXpAwarded] = useState<number>(0);
  const [syncedToCloud, setSyncedToCloud] = useState<boolean>(false);

  // Silent Co-Study room state (NO chat box)
  const [activeRoomCode, setActiveRoomCode] = useState<string>(
    initialRoomCode ? initialRoomCode.toUpperCase() : ''
  );
  const [roomData, setRoomData] = useState<FocusRoomRecord | null>(null);
  const [roomLoading, setRoomLoading] = useState<boolean>(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // Refs for accurate timing and strict-mode visibility tracking
  const endTimeMsRef = useRef<number>(0);
  const hiddenSinceMsRef = useRef<number | null>(null);
  const completionHandledRef = useRef<boolean>(false);
  const latestStatsRef = useRef<UserStudyStats>(studyStats);
  latestStatsRef.current = studyStats;

  // Load personal study stats on mount / auth change
  useEffect(() => {
    let active = true;
    void fetchMyStudyStats(user?.uid || '', myUsername).then((stats) => {
      if (active) setStudyStats(stats);
    });
    return () => {
      active = false;
    };
  }, [user?.uid, myUsername]);

  // Sync URL roomCode prop when navigated via /focus?room=CODE
  useEffect(() => {
    if (initialRoomCode && initialRoomCode.trim()) {
      setActiveRoomCode(initialRoomCode.trim().toUpperCase());
    }
  }, [initialRoomCode]);

  // Subscribe to Silent Co-Study room when activeRoomCode is set
  useEffect(() => {
    if (!activeRoomCode || !user) {
      setRoomData(null);
      return;
    }
    const unsub = subscribeToSilentFocusRoom(
      activeRoomCode,
      (room) => {
        setRoomData(room);
        if (!room) {
          setRoomError('This Focus Room code could not be found or has ended.');
        } else {
          setRoomError(null);
        }
      },
      () => {
        setRoomError('Sign in to sync with a Study Together room.');
      }
    );
    return () => unsub();
  }, [activeRoomCode, user]);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      focusAudioEngine.dispose();
    };
  }, []);

  const exitFullscreenSafe = useCallback(() => {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const handleToggleAmbient = useCallback(
    (next: AmbientSoundMode) => {
      if (next === 'rainy_library' && !hasRainyLibraryPerk) {
        onOpenFuelVault?.();
        return;
      }
      const target = ambientMode === next ? 'off' : next;
      setAmbientMode(target);
      focusAudioEngine.setAmbientMode(target, ambientVolume);
    },
    [ambientMode, ambientVolume, hasRainyLibraryPerk, onOpenFuelVault]
  );

  const handleSelectFocusTheme = useCallback(
    (theme: FocusThemePalette) => {
      if (theme.patronOnly && !hasGuardianThemesPerk) {
        onOpenFuelVault?.();
        return;
      }
      setFocusThemeId(theme.id);
    },
    [hasGuardianThemesPerk, onOpenFuelVault]
  );

  const handleVolumeChange = useCallback((vol: number) => {
    setAmbientVolume(vol);
    focusAudioEngine.setVolume(vol);
  }, []);

  // Complete session handler — executes ONLY 1 Firestore write
  const handleSessionCompleted = useCallback(async () => {
    if (completionHandledRef.current) return;
    completionHandledRef.current = true;

    focusAudioEngine.stopAmbient();
    setAmbientMode('off');
    focusAudioEngine.playTempleBellAlarm();
    exitFullscreenSafe();
    setPhase('completed');

    const completedMinutes = Math.max(1, Math.round(totalSessionSeconds / 60));
    const result = await recordCompletedFocusSession({
      uid: user?.uid || null,
      usernameLower: myUsername,
      subject,
      durationMinutes: completedMinutes,
      previousStats: latestStatsRef.current,
    });

    setStudyStats(result.updatedStats);
    setLastXpAwarded(result.xpAwarded);
    setSyncedToCloud(result.syncedToCloud);

    // If inside a co-study room, gently mark room/guest status as completed
    if (activeRoomCode && roomData && user) {
      const isHost = roomData.hostUid === user.uid;
      void updateSilentFocusRoomState({
        roomCode: activeRoomCode,
        isHost,
        status: isHost ? 'completed' : undefined,
        guestStatus: !isHost ? 'completed' : undefined,
      }).catch(() => {});
    }
  }, [
    activeRoomCode,
    exitFullscreenSafe,
    myUsername,
    roomData,
    subject,
    totalSessionSeconds,
    user,
  ]);

  // Trigger interruption when Strict Mode tab-switch exceeds 10s
  const triggerStrictInterruption = useCallback(
    (awaySec: number) => {
      if (completionHandledRef.current) return;
      completionHandledRef.current = true;
      focusAudioEngine.stopAmbient();
      setAmbientMode('off');
      exitFullscreenSafe();
      setAwayDurationSeconds(awaySec);
      setPhase('interrupted');

      if (activeRoomCode && roomData && user && roomData.hostUid !== user.uid) {
        void updateSilentFocusRoomState({
          roomCode: activeRoomCode,
          isHost: false,
          guestStatus: 'interrupted',
        }).catch(() => {});
      }
    },
    [activeRoomCode, exitFullscreenSafe, roomData, user]
  );

  // Strict Mode visibilitychange listener (>10s away = Interrupted, 0 Focus XP)
  useEffect(() => {
    if (phase !== 'focusing' || !strictMode) {
      hiddenSinceMsRef.current = null;
      return;
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        hiddenSinceMsRef.current = Date.now();
      } else if (hiddenSinceMsRef.current !== null) {
        const awaySec = Math.floor((Date.now() - hiddenSinceMsRef.current) / 1000);
        hiddenSinceMsRef.current = null;
        if (awaySec > STRICT_AWAY_GRACE_SECONDS) {
          triggerStrictInterruption(awaySec);
        } else if (awaySec >= 2) {
          setStrictWarningText(
            `Returned after ${awaySec}s. Leaving for more than 10s interrupts Focus XP.`
          );
          window.setTimeout(() => setStrictWarningText(null), 5000);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [phase, strictMode, triggerStrictInterruption]);

  // Countdown tick (purely client-side — ZERO Firestore writes during countdown)
  useEffect(() => {
    if (phase !== 'focusing') return;

    const interval = window.setInterval(() => {
      // Also catch prolonged hidden state even if user hasn't returned yet
      if (strictMode && hiddenSinceMsRef.current !== null) {
        const awaySec = Math.floor((Date.now() - hiddenSinceMsRef.current) / 1000);
        if (awaySec > STRICT_AWAY_GRACE_SECONDS) {
          triggerStrictInterruption(awaySec);
          return;
        }
      }

      const remaining = Math.max(0, Math.ceil((endTimeMsRef.current - Date.now()) / 1000));
      setSecondsLeft(remaining);

      if (remaining <= 0) {
        window.clearInterval(interval);
        void handleSessionCompleted();
      }
    }, 500);

    return () => window.clearInterval(interval);
  }, [phase, strictMode, handleSessionCompleted, triggerStrictInterruption]);

  // Synchronize timer if a co-study room is already focusing when joined
  const enterFocusVault = useCallback(async () => {
    const cleanMinutes = Math.max(5, Math.min(240, Math.round(durationMinutes)));
    let totalSec = cleanMinutes * 60;
    let targetEndMs = Date.now() + totalSec * 1000;

    if (activeRoomCode && user) {
      try {
        if (roomData && roomData.hostUid === user.uid) {
          const startedAtMs = roomData.startedAtMs > 0 ? roomData.startedAtMs : Date.now();
          totalSec = roomData.durationMinutes * 60;
          targetEndMs = startedAtMs + totalSec * 1000;
          if (targetEndMs <= Date.now()) {
            const freshStart = Date.now();
            targetEndMs = freshStart + cleanMinutes * 60 * 1000;
            totalSec = cleanMinutes * 60;
            await updateSilentFocusRoomState({
              roomCode: activeRoomCode,
              isHost: true,
              status: 'focusing',
              startedAtMs: freshStart,
              subject,
            });
          } else {
            await updateSilentFocusRoomState({
              roomCode: activeRoomCode,
              isHost: true,
              status: 'focusing',
              startedAtMs,
              subject,
            });
          }
        } else if (roomData) {
          const joined = await joinSilentFocusRoom({
            roomCode: activeRoomCode,
            guestUid: user.uid,
            guestUsername: myUsername,
            guestSubject: subject,
          });
          if (joined) {
            totalSec = joined.durationMinutes * 60;
            const startedMs = joined.startedAtMs > 0 ? joined.startedAtMs : Date.now();
            const remainingMs = startedMs + totalSec * 1000 - Date.now();
            targetEndMs = remainingMs > 5000 ? startedMs + totalSec * 1000 : Date.now() + totalSec * 1000;
          }
        }
      } catch (err) {
        console.warn('Co-study sync fallback to solo mode:', err);
      }
    }

    completionHandledRef.current = false;
    hiddenSinceMsRef.current = null;
    setStrictWarningText(null);
    setTotalSessionSeconds(totalSec);
    endTimeMsRef.current = targetEndMs;
    setSecondsLeft(Math.max(1, Math.ceil((targetEndMs - Date.now()) / 1000)));
    setQuoteIdx(Math.floor(Math.random() * CIVIL_SERVICES_QUOTES.length));
    setPhase('focusing');

    if (ambientMode !== 'off') {
      focusAudioEngine.setAmbientMode(ambientMode, ambientVolume);
    }

    // Request fullscreen gently (browsers ignore if blocked)
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, [activeRoomCode, ambientMode, ambientVolume, durationMinutes, myUsername, roomData, subject, user]);

  const handleCreateCoStudyLink = useCallback(async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setRoomLoading(true);
    setRoomError(null);
    try {
      const room = await createSilentFocusRoom({
        hostUid: user.uid,
        hostUsername: myUsername,
        hostSubject: subject,
        hostGoal: readingGoal || `Focused ${subject} revision`,
        durationMinutes,
        strictMode,
        startImmediately: false,
      });
      setActiveRoomCode(room.roomCode);
      setRoomData(room);
      const url = `${window.location.origin}/focus?room=${encodeURIComponent(room.roomCode)}`;
      await navigator.clipboard?.writeText(url).catch(() => {});
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 3000);
      window.history.replaceState(null, '', `/focus?room=${encodeURIComponent(room.roomCode)}`);
    } catch (err) {
      console.error('Failed to create Focus Room:', err);
      setRoomError('Could not create a Study Together link right now. Please try again.');
    } finally {
      setRoomLoading(false);
    }
  }, [durationMinutes, myUsername, onOpenAuth, readingGoal, strictMode, subject, user]);

  const handleCopyCurrentRoomLink = useCallback(async () => {
    if (!activeRoomCode) return;
    const url = `${window.location.origin}/focus?room=${encodeURIComponent(activeRoomCode)}`;
    await navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2600);
  }, [activeRoomCode]);

  const handleExitEarly = useCallback(() => {
    focusAudioEngine.stopAmbient();
    setAmbientMode('off');
    exitFullscreenSafe();
    setPhase('setup');
  }, [exitFullscreenSafe]);

  const handleLaunchQuickRecall = useCallback(() => {
    const questions = buildQuickRecallQuestionsForSubject(subject, upscNodes);
    onStartQuickRecall(subject, questions);
  }, [onStartQuickRecall, subject, upscNodes]);

  const activeQuote = CIVIL_SERVICES_QUOTES[quoteIdx % CIVIL_SERVICES_QUOTES.length];

  // Determine co-study partner info (NO chat — only @username, subject tag, and live Focusing status)
  const partnerInfo = useMemo(() => {
    if (!roomData || !user) return null;
    if (roomData.hostUid === user.uid) {
      if (!roomData.guestUid) {
        return { waiting: true as const, username: '', subject: '', status: 'Waiting for partner…' };
      }
      return {
        waiting: false as const,
        username: roomData.guestUsername,
        subject: roomData.guestSubject || roomData.hostSubject,
        status:
          roomData.guestStatus === 'focusing'
            ? 'Focusing'
            : roomData.guestStatus === 'completed'
              ? 'Completed'
              : roomData.guestStatus === 'interrupted'
                ? 'Interrupted'
                : 'Joined',
      };
    }
    return {
      waiting: false as const,
      username: roomData.hostUsername,
      subject: roomData.hostSubject,
      status:
        roomData.status === 'focusing'
          ? 'Focusing'
          : roomData.status === 'completed'
            ? 'Completed'
            : 'Ready',
    };
  }, [roomData, user]);

  // SVG countdown ring geometry
  const ringRadius = 128;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const progressRatio =
    totalSessionSeconds > 0
      ? Math.max(0, Math.min(1, (totalSessionSeconds - secondsLeft) / totalSessionSeconds))
      : 0;
  const strokeDashoffset = ringCircumference * (1 - progressRatio);

  // =========================================================================
  // PHASE 2: DISTRACTION-FREE WARM-SEPIA / DARK MINIMALIST FOCUS VAULT SCREEN
  // =========================================================================
  if (phase === 'focusing') {
    return (
      <div
        className={`fixed inset-0 z-50 flex flex-col items-center justify-between px-6 py-8 ${activeTheme.bgClass} ${activeTheme.textClass} select-none overflow-y-auto transition-colors duration-300`}
      >
        {/* Subtle Top Bar: Subject Pill + Silent Co-Study Partner Status + Exit */}
        <div className="w-full max-w-3xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold text-[#C8DEC9] ${activeTheme.cardBgClass}`}>
              <span className="w-2 h-2 rounded-full bg-[#6FA680] animate-pulse" />
              {subject}
            </span>
            {strictMode && (
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium text-[#D98A6C] ${activeTheme.cardBgClass}`}>
                <ShieldCheck className="w-3.5 h-3.5" />
                Strict Mode
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleFullscreen}
              className={`w-9 h-9 rounded-full border text-[#B8B4AC] hover:text-white flex items-center justify-center transition-colors cursor-pointer ${activeTheme.cardBgClass}`}
              title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleExitEarly}
              className={`rounded-full border px-4 py-2 text-xs font-medium text-[#B8B4AC] hover:text-white hover:border-[#4A7C59] transition-colors cursor-pointer ${activeTheme.cardBgClass}`}
            >
              Leave Vault
            </button>
          </div>
        </div>

        {/* Centerpiece: Countdown Ring + 1-Line Reading Goal + Silent Co-Study Partner */}
        <div className="flex flex-col items-center text-center my-auto py-6 max-w-xl w-full">
          {/* Silent Co-Study Side-by-Side Status (Strictly NO chat box) */}
          {partnerInfo && (
            <div className={`mb-6 inline-flex items-center gap-3 rounded-full border px-5 py-2 text-xs ${activeTheme.cardBgClass}`}>
              <Users className="w-3.5 h-3.5 text-[#87B596]" />
              {partnerInfo.waiting ? (
                <span className={activeTheme.mutedTextClass}>
                  Co-Study Room <strong className={activeTheme.textClass}>{activeRoomCode}</strong> · Waiting for partner
                </span>
              ) : (
                <span className={`flex items-center gap-2 ${activeTheme.textClass}`}>
                  <span className="font-semibold">@{partnerInfo.username}</span>
                  <span className="text-[#6E737A]">·</span>
                  <span className="text-[#A6BDD0]">{partnerInfo.subject}</span>
                  <span className="text-[#6E737A]">·</span>
                  <span className="inline-flex items-center gap-1.5 text-[#87B596] font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#87B596] animate-pulse" />
                    {partnerInfo.status}
                  </span>
                </span>
              )}
            </div>
          )}

          {/* Minimalist SVG Countdown Ring */}
          <div className="relative w-72 h-72 sm:w-80 sm:h-80 flex items-center justify-center">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 288 288">
              <circle
                cx="144"
                cy="144"
                r={ringRadius}
                fill="none"
                stroke={activeTheme.ringTrack}
                strokeWidth="8"
              />
              <circle
                cx="144"
                cy="144"
                r={ringRadius}
                fill="none"
                stroke={activeTheme.ringStroke}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6">
              <span className={`font-mono text-5xl sm:text-6xl font-semibold tracking-tight tabular-nums ${activeTheme.textClass}`}>
                {formatTimerMMSS(secondsLeft)}
              </span>
              <span className={`mt-2.5 text-xs uppercase tracking-[0.2em] ${activeTheme.mutedTextClass}`}>
                Deep Reading
              </span>
            </div>
          </div>

          {/* 1-Line Reading Goal */}
          <h1 className="mt-7 text-xl sm:text-2xl font-serif font-medium text-[#F5F2EB] leading-snug max-w-lg">
            {readingGoal.trim() || `Calm ${subject} Reading & Revision`}
          </h1>

          {/* Inspiring Civil-Services Quote */}
          <p className="mt-4 text-sm text-[#A5A198] italic max-w-md leading-relaxed">
            “{activeQuote.text}”
          </p>
          <span className="mt-1.5 text-[11px] text-[#78746C] tracking-wide">
            — {activeQuote.author}
          </span>

          {strictWarningText && (
            <div className="mt-5 rounded-full bg-[#3A2D28] border border-[#D98A6C]/40 px-4 py-2 text-xs text-[#F2B8A2]">
              {strictWarningText}
            </div>
          )}
        </div>

        {/* Gentle Ambient Sound Controls (Pure Web Audio API) */}
        <div className="w-full max-w-xl flex flex-wrap items-center justify-center gap-3 pt-4 border-t border-[#2D3135]">
          <button
            type="button"
            onClick={() => handleToggleAmbient('brown_noise')}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 cursor-pointer ${
              ambientMode === 'brown_noise'
                ? 'bg-[#4A7C59] text-white shadow-sm'
                : 'bg-[#272A2D] text-[#B8B4AC] border border-[#35393D] hover:text-[#E8E6E1]'
            }`}
          >
            <Waves className="w-3.5 h-3.5" />
            Brown Noise
          </button>

          <button
            type="button"
            onClick={() => handleToggleAmbient('soft_rain')}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 cursor-pointer ${
              ambientMode === 'soft_rain'
                ? 'bg-[#526D82] text-white shadow-sm'
                : 'bg-[#272A2D] text-[#B8B4AC] border border-[#35393D] hover:text-[#E8E6E1]'
            }`}
          >
            <CloudRain className="w-3.5 h-3.5" />
            Soft Rain
          </button>

          <button
            type="button"
            onClick={() => handleToggleAmbient('rainy_library')}
            title={
              hasRainyLibraryPerk
                ? 'Exclusive Mock Patron Soundscape'
                : 'Unlock Rainy Library via Fuel the Vault (₹99+ Mock Patron)'
            }
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 cursor-pointer ${
              ambientMode === 'rainy_library'
                ? 'bg-[#4A7C59] text-white ring-1 ring-amber-300/60 shadow-sm'
                : hasRainyLibraryPerk
                  ? 'bg-[#272A2D] text-[#E8E6E1] border border-[#4A7C59]/60 hover:border-[#6FA680]'
                  : 'bg-[#272A2D]/70 text-[#8B8780] border border-[#35393D] hover:border-amber-400/60'
            }`}
          >
            {hasRainyLibraryPerk ? (
              <BookOpen className="w-3.5 h-3.5 text-amber-300" />
            ) : (
              <Lock className="w-3 h-3 text-amber-400" />
            )}
            Rainy Library
          </button>

          {ambientMode !== 'off' ? (
            <div className="inline-flex items-center gap-2 rounded-full bg-[#272A2D] border border-[#35393D] px-3.5 py-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#A5A198]" />
              <input
                type="range"
                min={0.08}
                max={0.85}
                step={0.05}
                value={ambientVolume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="Ambient volume"
                className="w-20 accent-[#6FA680] cursor-pointer"
              />
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#7C7870] px-2">
              <VolumeX className="w-3.5 h-3.5" />
              Silent
            </span>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // PHASE 3: SESSION COMPLETE CARD (With Optional 5-Question Quick Recall)
  // =========================================================================
  if (phase === 'completed') {
    const completedMins = Math.max(1, Math.round(totalSessionSeconds / 60));
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-8 text-center">
          <div className="w-16 h-16 mx-auto rounded-full bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] flex items-center justify-center mb-5">
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] px-4 py-1 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            Focus Session Complete
          </span>

          <h1 className="mt-4 text-2xl sm:text-3xl font-serif font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
            {completedMins} calm minutes invested in {subject}
          </h1>

          {readingGoal.trim() && (
            <p className="mt-2 text-sm text-[#646A73] dark:text-[#A5A198]">
              Goal completed: “{readingGoal.trim()}”
            </p>
          )}

          {/* Earned Focus XP, Daily Study Hours & Focus Streak */}
          <div className="mt-7 grid grid-cols-3 gap-4">
            <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-4">
              <div className="text-xs font-medium text-[#646A73] dark:text-[#A5A198]">Focus XP</div>
              <div className="mt-1 text-2xl font-bold text-[#4A7C59] dark:text-[#87B596]">
                +{lastXpAwarded} XP
              </div>
            </div>
            <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-4">
              <div className="text-xs font-medium text-[#646A73] dark:text-[#A5A198]">Today’s Focus</div>
              <div className="mt-1 text-2xl font-bold text-[#2A2D34] dark:text-[#E8E6E1]">
                {formatMinutesAsHours(studyStats.todayMinutes)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#FDF2EE] dark:bg-[#332925] border border-[#E6E2D8] dark:border-[#4A3830] p-4">
              <div className="text-xs font-medium text-[#646A73] dark:text-[#C8B2A8]">Focus Streak</div>
              <div className="mt-1 text-2xl font-bold text-[#D98A6C] flex items-center justify-center gap-1">
                <Flame className="w-5 h-5" />
                {studyStats.focusStreak}d
              </div>
            </div>
          </div>

          <p className="mt-4 text-xs text-[#646A73] dark:text-[#9B978E]">
            {syncedToCloud
              ? 'Saved to your private Study Hours card (visible only to you and accepted Friends).'
              : 'Saved on this device. Sign in anytime to sync Focus Hours with your Study Friends.'}
          </p>

          {/* Primary Action: Optional 5-Question Quick Recall */}
          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleLaunchQuickRecall}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white px-6 py-3.5 text-sm font-semibold shadow-sm transition-all duration-200 cursor-pointer"
            >
              <Zap className="w-4 h-4" />
              Take a 5-Question Quick Recall ({subject})
            </button>
            <button
              type="button"
              onClick={() => setPhase('setup')}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#F3F1EC] dark:bg-[#1E2022] hover:bg-[#E6E2D8] dark:hover:bg-[#32363A] text-[#2A2D34] dark:text-[#E8E6E1] border border-[#E6E2D8] dark:border-[#35393D] px-6 py-3.5 text-sm font-medium transition-all duration-200 cursor-pointer"
            >
              Start Another Session
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PHASE 4: STRICT MODE INTERRUPTED CARD (0 XP Awarded)
  // =========================================================================
  if (phase === 'interrupted') {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-10">
        <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-8 text-center">
          <div className="w-16 h-16 mx-auto rounded-full bg-[#FDF0F0] dark:bg-[#3A2828] text-[#C85A5A] flex items-center justify-center mb-5">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FDF0F0] dark:bg-[#3A2828] text-[#C85A5A] px-4 py-1 text-xs font-semibold">
            Session Interrupted · 0 Focus XP
          </span>
          <h1 className="mt-4 text-2xl font-serif font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
            Focus Vault paused gently
          </h1>
          <p className="mt-3 text-sm text-[#646A73] dark:text-[#A5A198] leading-relaxed">
            Strict Mode noticed you left the tab for {awayDurationSeconds} seconds (over the 10-second
            grace window). No Focus XP was awarded for this round — take a breath and begin fresh.
          </p>
          <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setPhase('setup')}
              className="w-full sm:w-auto rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white px-6 py-3 text-sm font-semibold transition-all duration-200 cursor-pointer"
            >
              Reset & Try Again
            </button>
            <button
              type="button"
              onClick={onBack}
              className="w-full sm:w-auto rounded-full bg-[#F3F1EC] dark:bg-[#1E2022] text-[#2A2D34] dark:text-[#E8E6E1] border border-[#E6E2D8] dark:border-[#35393D] px-6 py-3 text-sm font-medium transition-all duration-200 cursor-pointer"
            >
              Back to Study Hub
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PHASE 1: SETUP & LOCK-IN SCREEN (Calm Warm Paper & Sage)
  // =========================================================================
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 mb-6">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-full bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] px-4 py-2 text-xs font-medium text-[#646A73] dark:text-[#B8B4AC] hover:text-[#2A2D34] dark:hover:text-[#E8E6E1] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>

        {friendsEnabled && (
          <button
            type="button"
            onClick={onOpenRivals}
            className="inline-flex items-center gap-2 rounded-full bg-[#EDF2F6] dark:bg-[#27313A] text-[#526D82] dark:text-[#A6BDD0] px-4 py-2 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            Friends Study Hours
          </button>
        )}
      </div>

      {/* Header & Personal Calm Metrics */}
      <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-6 sm:p-8 mb-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] px-3.5 py-1 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Focus Study Vault
            </span>
            <h1 className="mt-3 text-2xl sm:text-3xl font-serif font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
              Calm, uninterrupted daily reading
            </h1>
            <p className="mt-1.5 text-sm text-[#646A73] dark:text-[#A5A198]">
              Lock in one chapter, silence distractions, and earn 1 Focus XP for every completed minute.
            </p>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] px-4 py-3 min-w-[96px]">
              <div className="text-[11px] font-medium text-[#646A73] dark:text-[#9B978E]">Today</div>
              <div className="text-lg font-bold text-[#2A2D34] dark:text-[#E8E6E1]">
                {formatMinutesAsHours(studyStats.todayMinutes)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] px-4 py-3 min-w-[96px]">
              <div className="text-[11px] font-medium text-[#646A73] dark:text-[#9B978E]">This Week</div>
              <div className="text-lg font-bold text-[#526D82] dark:text-[#A6BDD0]">
                {formatMinutesAsHours(studyStats.weeklyMinutes)}
              </div>
            </div>
            <div className="rounded-2xl bg-[#FDF2EE] dark:bg-[#332925] border border-[#E6E2D8] dark:border-[#4A3830] px-4 py-3 min-w-[92px]">
              <div className="text-[11px] font-medium text-[#646A73] dark:text-[#C8B2A8]">Streak</div>
              <div className="text-lg font-bold text-[#D98A6C] flex items-center gap-1">
                <Flame className="w-4 h-4" />
                {studyStats.focusStreak}d
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Setup Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Columns: Lock-In Controls */}
        <div
          className={`${
            friendsEnabled ? 'lg:col-span-2' : 'lg:col-span-3'
          } rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-6 sm:p-7 space-y-6`}
        >
          {/* 1. Subject Tag */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#646A73] dark:text-[#9B978E] mb-3">
              1. Choose Subject Tag
            </label>
            <div className="flex flex-wrap gap-2">
              {FOCUS_SUBJECT_TAGS.map((tag) => {
                const active = subject === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSubject(tag)}
                    className={`rounded-full px-4 py-2 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                      active
                        ? 'bg-[#4A7C59] text-white shadow-sm'
                        : 'bg-[#F3F1EC] dark:bg-[#1E2022] text-[#2A2D34] dark:text-[#D4D1C9] border border-[#E6E2D8] dark:border-[#35393D] hover:border-[#4A7C59]/50'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. 1-Line Reading Goal */}
          <div>
            <label
              htmlFor="focus-reading-goal"
              className="block text-xs font-semibold uppercase tracking-wider text-[#646A73] dark:text-[#9B978E] mb-2.5"
            >
              2. One-Line Reading Goal
            </label>
            <input
              id="focus-reading-goal"
              type="text"
              maxLength={140}
              value={readingGoal}
              onChange={(e) => setReadingGoal(e.target.value)}
              placeholder="e.g., Finish Parliament Chapter in Laxmikanth"
              className="w-full rounded-full bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] px-5 py-3 text-sm text-[#2A2D34] dark:text-[#E8E6E1] placeholder:text-[#8E949D] focus:outline-none focus:ring-2 focus:ring-[#4A7C59]/35 focus:border-[#4A7C59]"
            />
          </div>

          {/* 3. Duration Selector */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#646A73] dark:text-[#9B978E] mb-3">
              3. Session Duration
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              {PRESET_DURATIONS.map((mins) => {
                const active = durationMinutes === mins && customMinutesInput === '';
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setDurationMinutes(mins);
                      setCustomMinutesInput('');
                    }}
                    className={`rounded-full px-5 py-2.5 text-sm font-semibold transition-all duration-200 cursor-pointer ${
                      active
                        ? 'bg-[#4A7C59] text-white shadow-sm'
                        : 'bg-[#F3F1EC] dark:bg-[#1E2022] text-[#2A2D34] dark:text-[#D4D1C9] border border-[#E6E2D8] dark:border-[#35393D] hover:border-[#4A7C59]/50'
                    }`}
                  >
                    {mins}m
                  </button>
                );
              })}

              <div className="inline-flex items-center gap-2 rounded-full bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] px-4 py-2">
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={customMinutesInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomMinutesInput(val);
                    const parsed = Number(val);
                    if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 180) {
                      setDurationMinutes(Math.round(parsed));
                    }
                  }}
                  placeholder="Custom"
                  className="w-16 bg-transparent text-sm font-semibold text-[#2A2D34] dark:text-[#E8E6E1] focus:outline-none"
                />
                <span className="text-xs text-[#646A73] dark:text-[#9B978E]">min</span>
              </div>
            </div>
          </div>

          {/* 4. Strict Mode + Ambient Sound Pre-Select */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <button
              type="button"
              onClick={() => setStrictMode((prev) => !prev)}
              className={`rounded-2xl border p-4 text-left transition-all duration-200 cursor-pointer ${
                strictMode
                  ? 'bg-[#EBF3ED]/70 dark:bg-[#26342A] border-[#4A7C59]/40'
                  : 'bg-[#FAF9F6] dark:bg-[#1E2022] border-[#E6E2D8] dark:border-[#35393D]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
                  <ShieldCheck className="w-4 h-4 text-[#4A7C59] dark:text-[#87B596]" />
                  Strict Mode
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    strictMode
                      ? 'bg-[#4A7C59] text-white'
                      : 'bg-[#E6E2D8] dark:bg-[#35393D] text-[#646A73] dark:text-[#B8B4AC]'
                  }`}
                >
                  {strictMode ? 'ON' : 'OFF'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[#646A73] dark:text-[#A5A198] leading-relaxed">
                Leaving this tab for over 10 seconds interrupts the session and withholds Focus XP.
              </p>
            </button>

            <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
                  Ambient Soundscape
                </span>
                {!hasRainyLibraryPerk && donationsEnabled && onOpenFuelVault && (
                  <button
                    type="button"
                    onClick={onOpenFuelVault}
                    className="text-[11px] font-bold text-[#4A7C59] dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Unlock Patron Audio ⚡
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleAmbient('brown_noise')}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-full py-2 px-3 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                    ambientMode === 'brown_noise'
                      ? 'bg-[#4A7C59] text-white'
                      : 'bg-white dark:bg-[#272A2D] text-[#646A73] dark:text-[#B8B4AC] border border-[#E6E2D8] dark:border-[#35393D]'
                  }`}
                >
                  <Waves className="w-3.5 h-3.5" />
                  Brown
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleAmbient('soft_rain')}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-full py-2 px-3 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                    ambientMode === 'soft_rain'
                      ? 'bg-[#526D82] text-white'
                      : 'bg-white dark:bg-[#272A2D] text-[#646A73] dark:text-[#B8B4AC] border border-[#E6E2D8] dark:border-[#35393D]'
                  }`}
                >
                  <CloudRain className="w-3.5 h-3.5" />
                  Rain
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleAmbient('rainy_library')}
                  title={
                    hasRainyLibraryPerk
                      ? 'Mock Patron Exclusive: Rainy Library'
                      : 'Fuel ₹99+ (Mock Patron) to unlock Rainy Library'
                  }
                  className={`w-full inline-flex items-center justify-center gap-1.5 rounded-full py-2 px-3 text-xs font-semibold transition-all duration-200 cursor-pointer ${
                    ambientMode === 'rainy_library'
                      ? 'bg-[#4A7C59] text-white ring-1 ring-amber-400/70'
                      : hasRainyLibraryPerk
                        ? 'bg-white dark:bg-[#272A2D] text-[#2E553A] dark:text-emerald-300 border border-[#4A7C59]/45'
                        : 'bg-white/70 dark:bg-[#272A2D]/60 text-[#646A73] dark:text-[#9B978E] border border-dashed border-[#D6D2C8] dark:border-[#42474C] hover:border-[#4A7C59]'
                  }`}
                >
                  {hasRainyLibraryPerk ? (
                    <BookOpen className="w-3.5 h-3.5 text-[#4A7C59] dark:text-emerald-400" />
                  ) : (
                    <Lock className="w-3 h-3 text-amber-500" />
                  )}
                  <span>Rainy Library</span>
                  {!hasRainyLibraryPerk && (
                    <span className="text-[10px] font-bold text-amber-600 dark:text-amber-300">
                      · ₹99 Patron
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* 5. Focus Vault Theme Selector (Guardian Patron Themes at ₹199+) */}
          <div className="rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#646A73] dark:text-[#9B978E]">
                <Palette className="w-3.5 h-3.5 text-[#4A7C59]" />
                Vault Screen Theme
              </span>
              {!hasGuardianThemesPerk && donationsEnabled && onOpenFuelVault && (
                <button
                  type="button"
                  onClick={onOpenFuelVault}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:underline cursor-pointer"
                >
                  <Crown className="w-3 h-3" />
                  Unlock Guardian Themes (₹199+)
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {FOCUS_VAULT_THEMES.map((t) => {
                const locked = t.patronOnly && !hasGuardianThemesPerk;
                const active = focusThemeId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectFocusTheme(t)}
                    className={`rounded-xl px-3 py-2 text-xs font-semibold border text-left transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                      active
                        ? 'border-[#4A7C59] bg-[#4A7C59]/12 text-[#2E553A] dark:text-emerald-300 ring-1 ring-[#4A7C59]/40'
                        : locked
                          ? 'border-dashed border-[#D6D2C8] dark:border-[#3D4247] bg-white/60 dark:bg-[#272A2D]/60 text-[#7A7E85] hover:border-amber-400'
                          : 'border-[#E6E2D8] dark:border-[#35393D] bg-white dark:bg-[#272A2D] text-[#2A2D34] dark:text-[#E8E6E1]'
                    }`}
                  >
                    <span className="truncate">{t.label}</span>
                    {locked ? (
                      <Lock className="w-3 h-3 text-amber-500 shrink-0" />
                    ) : t.patronOnly ? (
                      <Crown className="w-3 h-3 text-amber-500 shrink-0" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Lock-In Button */}
          <button
            type="button"
            onClick={() => void enterFocusVault()}
            className="w-full rounded-full bg-[#4A7C59] hover:bg-[#3D684A] text-white py-4 px-6 text-base font-semibold shadow-sm hover:-translate-y-0.5 transition-all duration-200 flex items-center justify-center gap-2.5 cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
            Enter Focus Vault ({durationMinutes} min · +{durationMinutes} XP)
          </button>
        </div>

        {/* Right Column: Silent Co-Study with a Rival (@username) */}
        {friendsEnabled && (
        <div className="rounded-3xl bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] shadow-[0_8px_30px_rgb(0,0,0,0.04)] p-6 flex flex-col justify-between gap-5">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDF2F6] dark:bg-[#27313A] text-[#526D82] dark:text-[#A6BDD0] px-3 py-1 text-[11px] font-semibold">
              <Users className="w-3.5 h-3.5" />
              Silent Co-Study
            </span>
            <h2 className="mt-3 text-lg font-serif font-semibold text-[#2A2D34] dark:text-[#E8E6E1]">
              Study Together in Silence
            </h2>
            <p className="mt-1.5 text-xs text-[#646A73] dark:text-[#A5A198] leading-relaxed">
              Share a synchronized focus room with a friend or rival. You see only each other’s{' '}
              <strong className="text-[#2A2D34] dark:text-[#E8E6E1]">@username</strong>, subject tag,
              and live Focusing status — zero chat box, zero distraction.
            </p>

            {/* Active / Joined Room Status Card */}
            {activeRoomCode && (
              <div className="mt-4 rounded-2xl bg-[#FAF9F6] dark:bg-[#1E2022] border border-[#E6E2D8] dark:border-[#35393D] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#646A73] dark:text-[#9B978E]">
                    Active Room
                  </span>
                  <span className="font-mono text-xs font-bold text-[#4A7C59] dark:text-[#87B596]">
                    {activeRoomCode}
                  </span>
                </div>

                {roomData ? (
                  <div className="space-y-1.5 text-xs text-[#2A2D34] dark:text-[#E8E6E1]">
                    <div className="flex items-center justify-between">
                      <span>@{roomData.hostUsername}</span>
                      <span className="rounded-full bg-[#EDF2F6] dark:bg-[#27313A] text-[#526D82] dark:text-[#A6BDD0] px-2.5 py-0.5 text-[10px] font-semibold">
                        {roomData.hostSubject}
                      </span>
                    </div>
                    {roomData.guestUsername ? (
                      <div className="flex items-center justify-between">
                        <span>@{roomData.guestUsername}</span>
                        <span className="rounded-full bg-[#EBF3ED] dark:bg-[#2B3A30] text-[#4A7C59] dark:text-[#87B596] px-2.5 py-0.5 text-[10px] font-semibold">
                          {roomData.guestSubject || 'Joined'}
                        </span>
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#646A73] dark:text-[#9B978E]">
                        Waiting for your study partner to open the link…
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-[#646A73] dark:text-[#9B978E]">
                    {user ? 'Syncing room details…' : 'Sign in to join this silent room.'}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyCurrentRoomLink()}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-white dark:bg-[#272A2D] border border-[#E6E2D8] dark:border-[#35393D] py-2 text-xs font-semibold text-[#2A2D34] dark:text-[#E8E6E1] hover:border-[#4A7C59] transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#4A7C59]" />
                      Link Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy /focus?room={activeRoomCode}
                    </>
                  )}
                </button>
              </div>
            )}

            {roomError && (
              <div className="mt-3 rounded-2xl bg-[#FDF0F0] dark:bg-[#3A2828] px-3.5 py-2.5 text-xs text-[#C85A5A]">
                {roomError}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={roomLoading}
              onClick={() => void handleCreateCoStudyLink()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#EDF2F6] dark:bg-[#27313A] hover:bg-[#DFE8F0] dark:hover:bg-[#313E4A] text-[#526D82] dark:text-[#C5D6E4] py-3 px-4 text-xs font-semibold transition-all duration-200 cursor-pointer disabled:opacity-60"
            >
              <Copy className="w-3.5 h-3.5" />
              {roomLoading
                ? 'Creating Room…'
                : activeRoomCode
                  ? 'Create Fresh Study Together Link'
                  : 'Copy “Study Together” Link'}
            </button>

            {!user && (
              <p className="text-[11px] text-center text-[#646A73] dark:text-[#9B978E]">
                Solo Focus Vault works without login. Sign in to sync cloud hours or co-study rooms.
              </p>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
