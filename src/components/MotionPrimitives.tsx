import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, type HTMLMotionProps } from 'motion/react';
import { BellOff, BellRing, Check, Pause, Play, RotateCcw, Send, Volume2, VolumeX, X } from 'lucide-react';

/**
 * Shared GPU-composited spring physics used across Score Vault's
 * sliding tab pills, tactile buttons, and lock/vault states.
 */
export const TAB_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.9,
};

export const TACTILE_HOVER = { y: -1.5 };
export const TACTILE_TAP = { scale: 0.97 };

export const SOFT_EASE = [0.22, 1, 0.36, 1] as const;

// ---------------------------------------------------------------------------
// 1. Tactile Button & Chip Primitives (GPU-composited transform/opacity only)
// ---------------------------------------------------------------------------
export interface TactileButtonProps extends HTMLMotionProps<'button'> {
  children: ReactNode;
}

export function TactileButton({
  children,
  disabled,
  whileHover,
  whileTap,
  transition,
  ...rest
}: TactileButtonProps) {
  return (
    <motion.button
      disabled={disabled}
      whileHover={disabled ? undefined : (whileHover ?? TACTILE_HOVER)}
      whileTap={disabled ? undefined : (whileTap ?? TACTILE_TAP)}
      transition={transition ?? { type: 'spring', stiffness: 520, damping: 30 }}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

// ---------------------------------------------------------------------------
// 2. Slot-Drum Rolling Digits (<RollingNumber />)
// ---------------------------------------------------------------------------
const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function RollingDigitColumn({ digit }: { digit: number }) {
  return (
    <span
      className="relative inline-flex h-[1.15em] overflow-hidden align-bottom leading-[1.15em]"
      aria-hidden="true"
    >
      <motion.span
        initial={{ y: '0%' }}
        animate={{ y: `-${digit * 10}%` }}
        transition={{
          type: 'spring',
          stiffness: 220,
          damping: 26,
          mass: 0.85,
        }}
        className="flex flex-col will-change-transform"
      >
        {DIGITS.map((d) => (
          <span key={d} className="h-[1.15em] flex items-center justify-center">
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
}

export interface RollingNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  useGrouping?: boolean;
  className?: string;
}

/**
 * Renders each digit in an independent vertical slot-drum track using
 * GPU-composited translateY transforms whenever mock scores, accuracy %,
 * Elo ratings, or study hours load or update.
 */
export function RollingNumber({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  useGrouping = false,
  className = '',
}: RollingNumberProps) {
  const safeVal = Number.isFinite(value) ? value : 0;
  const formatted = useMemo(() => {
    if (useGrouping) {
      return safeVal.toLocaleString('en-IN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
    }
    return safeVal.toFixed(decimals);
  }, [safeVal, decimals, useGrouping]);

  const chars = useMemo(() => formatted.split(''), [formatted]);

  return (
    <span
      className={`inline-flex items-baseline tabular-nums ${className}`}
      aria-label={`${prefix}${formatted}${suffix}`}
    >
      {prefix ? <span aria-hidden="true">{prefix}</span> : null}
      {chars.map((ch, idx) => {
        if (ch >= '0' && ch <= '9') {
          return (
            <RollingDigitColumn
              key={`d-${chars.length - idx}`}
              digit={Number(ch)}
            />
          );
        }
        return (
          <span key={`s-${idx}-${ch}`} aria-hidden="true" className="leading-[1.15em]">
            {ch}
          </span>
        );
      })}
      {suffix ? <span aria-hidden="true">{suffix}</span> : null}
    </span>
  );
}

// ---------------------------------------------------------------------------
// 3. Distinct Lock, Rattle, Lock-In & Unlock Padlock SVG
// ---------------------------------------------------------------------------
export type PadlockVisualState = 'locked' | 'rattle' | 'locking' | 'unlocking';

export function AnimatedPadlock({
  state = 'locked',
  size = 18,
  className = '',
  showShockwave = false,
}: {
  state?: PadlockVisualState;
  size?: number;
  className?: string;
  showShockwave?: boolean;
}) {
  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      {/* Soft-sage shockwave ring on Focus Vault Lock-In */}
      <AnimatePresence>
        {(showShockwave || state === 'locking') && (
          <motion.span
            key="sage-shockwave"
            initial={{ scale: 0.8, opacity: 0.45 }}
            animate={{ scale: 1.85, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute inset-[-6px] rounded-full border-2 border-[#6E9C87] dark:border-emerald-400"
          />
        )}
      </AnimatePresence>

      <motion.svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        animate={
          state === 'rattle'
            ? { x: [0, -5, 5, -3, 3, 0] }
            : state === 'locking'
            ? { y: [0, 1.5, -0.5, 0] }
            : { x: 0, y: 0 }
        }
        transition={
          state === 'rattle'
            ? { duration: 0.34, ease: 'easeInOut' }
            : { type: 'spring', stiffness: 460, damping: 20 }
        }
        className="overflow-visible will-change-transform"
      >
        {/* Padlock Shackle */}
        <motion.path
          d="M7 11V7a5 5 0 0 1 10 0v4"
          style={{ transformOrigin: '17px 11px' }}
          animate={
            state === 'unlocking'
              ? { rotate: -24, y: -3 }
              : state === 'locking'
              ? { y: [-3, 0.8, 0], rotate: 0 }
              : { rotate: 0, y: 0 }
          }
          transition={
            state === 'unlocking'
              ? { type: 'spring', stiffness: 360, damping: 20 }
              : { type: 'spring', stiffness: 520, damping: 22 }
          }
        />
        {/* Padlock Body */}
        <rect x="4" y="11" width="16" height="10" rx="2.5" />
        <circle cx="12" cy="16" r="1.2" fill="currentColor" stroke="none" />
      </motion.svg>
    </span>
  );
}

// ---------------------------------------------------------------------------
// 4. Diagonal Light-Sheen Sweep Overlay for Newly Unlocked Cards
// ---------------------------------------------------------------------------
export function UnlockSheenOverlay({ active }: { active: boolean }) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          key="unlock-sheen"
          aria-hidden="true"
          initial={{ x: '-130%', opacity: 0 }}
          animate={{ x: '150%', opacity: [0, 0.7, 0] }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.95, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-[inherit]"
        >
          <div className="w-1/2 h-full -skew-x-18 bg-gradient-to-r from-transparent via-emerald-200/45 dark:via-emerald-300/25 to-transparent" />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// 5. Top Slim Sage Progress Bar on Route Transitions / Reloads
// ---------------------------------------------------------------------------
export function RouteProgressBar({ routeKey }: { routeKey: string }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    setVisible(true);
    const t = window.setTimeout(() => setVisible(false), 480);
    return () => window.clearTimeout(t);
  }, [routeKey]);

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-[70] h-[2.5px] pointer-events-none overflow-hidden"
    >
      <AnimatePresence>
        {visible && (
          <motion.div
            key={routeKey}
            initial={{ scaleX: 0, opacity: 1 }}
            animate={{ scaleX: 1, opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              scaleX: { duration: 0.38, ease: SOFT_EASE },
              opacity: { duration: 0.18, delay: 0.28 },
            }}
            style={{ transformOrigin: '0% 50%' }}
            className="h-full w-full bg-gradient-to-r from-[#5C8D76] via-[#7FB39A] to-[#FACC15] will-change-transform"
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. Calm Breathing Concentric Rings Loader (App Hydration & Suspense)
// ---------------------------------------------------------------------------
export function BreathingVaultLoader({
  label = 'Preparing Score Vault...',
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-4 ${
        compact ? 'py-10' : 'min-h-[42vh] py-16'
      }`}
    >
      <div className="relative w-16 h-16 flex items-center justify-center">
        {[0, 1, 2].map((ring) => (
          <motion.span
            key={ring}
            aria-hidden="true"
            initial={{ scale: 0.65 + ring * 0.16, opacity: 0.16 }}
            animate={{
              scale: [0.65 + ring * 0.16, 1.05 + ring * 0.18, 0.65 + ring * 0.16],
              opacity: [0.16, 0.5 - ring * 0.11, 0.16],
            }}
            transition={{
              duration: 2.5,
              repeat: Infinity,
              delay: ring * 0.3,
              ease: 'easeInOut',
            }}
            className="absolute inset-0 rounded-full border-[1.75px] border-[#0F766E]/60 dark:border-sky-400/55 will-change-transform"
          />
        ))}
        <motion.span
          animate={{ scale: [0.94, 1.06, 0.94], opacity: [0.85, 1, 0.85] }}
          transition={{ duration: 2.5, repeat: Infinity, ease: 'easeInOut' }}
          className="w-4.5 h-4.5 rounded-full bg-[#0F766E] dark:bg-[#FACC15] shadow-xs"
        />
      </div>
      <p className="text-xs font-semibold tracking-wide text-[var(--sv-ink-muted)]">
        {label}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6b. Animated Exam Paper Skeleton Loader (Smooth In-Test Entry)
// ---------------------------------------------------------------------------
export function ExamPaperLoader({ title }: { title?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="min-h-[100dvh] bg-[var(--sv-canvas)] flex flex-col items-center justify-center p-5 sm:p-8 pb-safe"
    >
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.38, ease: SOFT_EASE }}
        className="w-full max-w-2xl sv-card overflow-hidden"
      >
        {/* Top Paper Header */}
        <div className="px-6 py-4.5 border-b border-[var(--sv-border)] dark:border-slate-700/70 flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-display text-sm sm:text-base font-bold text-[var(--sv-ink)] truncate">
              {title || 'Exam Paper'}
            </p>
            <p className="text-xs font-medium text-[var(--sv-ink-muted)]">
              Preparing your exam paper...
            </p>
          </div>
          <div className="w-20 h-7 rounded-lg sv-shimmer shrink-0" />
        </div>

        {/* Sweeping Calm Progress Rail */}
        <div className="relative h-1 w-full bg-[var(--sv-surface-soft)] dark:bg-slate-800 overflow-hidden">
          <div className="sv-loader-sweep absolute inset-y-0 left-0 w-2/5 bg-gradient-to-r from-transparent via-[#0F766E] dark:via-[#FACC15] to-transparent" />
        </div>

        {/* Question Prompt + Staggered Option Skeleton Cards */}
        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-2.5">
            <div className="h-5 w-16 rounded-md sv-shimmer" />
            <div className="h-4 w-24 rounded-md sv-shimmer" />
          </div>

          <div className="space-y-2.5">
            <div className="h-4 w-full rounded-md sv-shimmer" />
            <div className="h-4 w-[92%] rounded-md sv-shimmer" />
            <div className="h-4 w-[68%] rounded-md sv-shimmer" />
          </div>

          <div className="space-y-3 pt-1">
            {[0, 1, 2, 3].map((optIdx) => (
              <motion.div
                key={optIdx}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.3, delay: 0.06 + optIdx * 0.06, ease: SOFT_EASE }}
                className="flex items-center gap-3.5 p-3.5 rounded-2xl border border-[var(--sv-border)] dark:border-slate-700/60 bg-[var(--sv-surface-soft)]/55 dark:bg-slate-800/40"
              >
                <div className="w-7 h-7 rounded-full sv-shimmer shrink-0" />
                <div
                  className="h-3.5 rounded-md sv-shimmer"
                  style={{ width: `${58 + (optIdx % 3) * 14}%` }}
                />
              </motion.div>
            ))}
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 7. Staggered Warm-Sand Shimmer Skeletons for Data Lists
// ---------------------------------------------------------------------------
export function WarmSandSkeleton({
  rows = 3,
  className = '',
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div className={`space-y-3 ${className}`} aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, idx) => (
        <motion.div
          key={idx}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: idx * 0.06, ease: SOFT_EASE }}
          className="relative overflow-hidden rounded-2xl border border-[#EAE2D3] dark:border-slate-800 bg-[#FAF6EE] dark:bg-slate-900/70 p-4"
        >
          <motion.div
            aria-hidden="true"
            initial={{ x: '-100%' }}
            animate={{ x: '200%' }}
            transition={{
              duration: 1.65,
              repeat: Infinity,
              delay: idx * 0.15,
              ease: 'linear',
            }}
            className="pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/60 dark:via-slate-700/25 to-transparent will-change-transform"
          />
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-2 flex-1">
              <div className="h-3.5 w-2/5 rounded-md bg-[#E8DFCE] dark:bg-slate-800" />
              <div className="h-2.5 w-3/4 rounded-md bg-[#EFE8DA] dark:bg-slate-800/70" />
            </div>
            <div className="h-8 w-24 rounded-xl bg-[#E8DFCE] dark:bg-slate-800 shrink-0" />
          </div>
        </motion.div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 8. Scroll Choreography Card Wrapper (35ms stagger, viewport once: true, amount: "some")
// ---------------------------------------------------------------------------
export function StaggerGridItem({
  index,
  children,
  className = '',
}: {
  index: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{
        duration: 0.32,
        delay: Math.min(index, 12) * 0.035,
        ease: SOFT_EASE,
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// 9. Connect Paper-Plane Glide Button ("Connect" -> glide -> "Request Sent")
// ---------------------------------------------------------------------------
export function ConnectPaperPlaneButton({
  status,
  onConnect,
  className = '',
}: {
  status: 'idle' | 'sent' | 'connected';
  onConnect: () => void;
  className?: string;
}) {
  const [gliding, setGliding] = useState(false);

  const handleClick = () => {
    if (status !== 'idle' || gliding) return;
    setGliding(true);
    window.setTimeout(() => {
      onConnect();
      setGliding(false);
    }, 340);
  };

  if (status === 'connected') {
    return (
      <motion.span
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={TAB_SPRING}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold ${className}`}
      >
        <Check className="w-3.5 h-3.5" />
        Connected
      </motion.span>
    );
  }

  return (
    <TactileButton
      type="button"
      disabled={status === 'sent'}
      onClick={handleClick}
      className={`relative overflow-hidden inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
        status === 'sent'
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 cursor-default'
          : 'bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-white dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15]'
      } ${className}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {status === 'sent' ? (
          <motion.span
            key="sent"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="inline-flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            Request Sent
          </motion.span>
        ) : (
          <motion.span
            key="connect"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
            className="inline-flex items-center gap-1.5"
          >
            <motion.span
              animate={
                gliding
                  ? { x: 18, y: -12, rotate: -22, opacity: 0, scale: 0.85 }
                  : { x: 0, y: 0, rotate: 0, opacity: 1, scale: 1 }
              }
              transition={{ duration: 0.32, ease: SOFT_EASE }}
              className="inline-flex"
            >
              <Send className="w-3.5 h-3.5" />
            </motion.span>
            Connect
          </motion.span>
        )}
      </AnimatePresence>
    </TactileButton>
  );
}

// ---------------------------------------------------------------------------
// 10. Focus Vault Lock-In Calm Full-Screen Timer Modal (Custom Target + Alarm + Study Time Tracking)
// ---------------------------------------------------------------------------
const FOCUS_VAULT_DURATIONS = [
  { id: '25', label: '25m', minutes: 25 },
  { id: '40', label: '40m', minutes: 40 },
  { id: '50', label: '50m', minutes: 50 },
  { id: '90', label: '90m', minutes: 90 },
] as const;

export function playFocusAlarmTone(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [880, 1108.73, 1318.51];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.16, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.36);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Ignore autoplay/audio restriction errors
  }
}

export function FocusVaultModal({
  open,
  initialSeconds = 50 * 60,
  totalProfileStudyLabel,
  onClose,
  onRecordStudySeconds,
}: {
  open: boolean;
  initialSeconds?: number;
  totalProfileStudyLabel?: string;
  onClose: () => void;
  onRecordStudySeconds?: (deltaSeconds: number) => void;
}) {
  const [phase, setPhase] = useState<'locking' | 'active'>('locking');
  const [totalSeconds, setTotalSeconds] = useState(initialSeconds);
  const [customMinutesInput, setCustomMinutesInput] = useState(
    String(Math.max(1, Math.round(initialSeconds / 60)))
  );
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);
  const [running, setRunning] = useState(true);
  const [muted, setMuted] = useState(false);
  const [alarmRinging, setAlarmRinging] = useState(false);
  const [sessionLoggedSeconds, setSessionLoggedSeconds] = useState(0);

  const unflushedSecondsRef = useRef(0);
  const alarmIntervalRef = useRef<number | null>(null);

  const stopAlarm = useCallback(() => {
    if (alarmIntervalRef.current !== null) {
      window.clearInterval(alarmIntervalRef.current);
      alarmIntervalRef.current = null;
    }
    setAlarmRinging(false);
  }, []);

  const startAlarm = useCallback(() => {
    stopAlarm();
    setAlarmRinging(true);
    if (!muted) {
      playFocusAlarmTone();
      let rings = 0;
      alarmIntervalRef.current = window.setInterval(() => {
        rings += 1;
        if (rings >= 20) {
          stopAlarm();
          return;
        }
        playFocusAlarmTone();
      }, 1500);
    }
  }, [muted, stopAlarm]);

  const flushStudiedSeconds = useCallback(() => {
    const delta = unflushedSecondsRef.current;
    if (delta > 0) {
      unflushedSecondsRef.current = 0;
      onRecordStudySeconds?.(delta);
    }
  }, [onRecordStudySeconds]);

  useEffect(() => {
    if (!open) {
      flushStudiedSeconds();
      stopAlarm();
      return;
    }
    setPhase('locking');
    setTotalSeconds(initialSeconds);
    setSecondsLeft(initialSeconds);
    setCustomMinutesInput(String(Math.max(1, Math.round(initialSeconds / 60))));
    setRunning(true);
    setSessionLoggedSeconds(0);
    unflushedSecondsRef.current = 0;
    stopAlarm();
    const timer = window.setTimeout(() => setPhase('active'), 680);
    return () => window.clearTimeout(timer);
  }, [open, initialSeconds, flushStudiedSeconds, stopAlarm]);

  // Flush on page unload or component unmount so partial study time is never lost
  useEffect(() => {
    const onUnload = () => flushStudiedSeconds();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      flushStudiedSeconds();
      stopAlarm();
    };
  }, [flushStudiedSeconds, stopAlarm]);

  useEffect(() => {
    if (!open || phase !== 'active' || !running) return;
    const interval = window.setInterval(() => {
      unflushedSecondsRef.current += 1;
      setSessionLoggedSeconds((prev) => prev + 1);
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          flushStudiedSeconds();
          startAlarm();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [open, phase, running, flushStudiedSeconds, startAlarm]);

  const applyTargetMinutes = (minutesVal: number) => {
    const clamped = Math.max(1, Math.min(300, Math.round(minutesVal)));
    flushStudiedSeconds();
    stopAlarm();
    const nextSec = clamped * 60;
    setTotalSeconds(nextSec);
    setSecondsLeft(nextSec);
    setCustomMinutesInput(String(clamped));
    setRunning(false);
  };

  const handleRestart = () => {
    flushStudiedSeconds();
    stopAlarm();
    setSecondsLeft(totalSeconds);
    setRunning(true);
  };

  const handleClose = () => {
    flushStudiedSeconds();
    stopAlarm();
    onClose();
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const progress = totalSeconds > 0 ? (totalSeconds - secondsLeft) / totalSeconds : 0;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="focus-vault-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-[80] bg-[#0B1412]/96 text-[#F5F1E8] flex flex-col items-center justify-center p-6 backdrop-blur-md"
        >
          {/* Top bar */}
          <div className="absolute top-5 left-5 right-5 flex items-center justify-between max-w-4xl mx-auto gap-3">
            <div className="inline-flex items-center gap-2.5 text-xs font-semibold text-[#A7C4B5] min-w-0">
              <AnimatedPadlock state={phase === 'locking' ? 'locking' : 'locked'} size={16} />
              <span className="truncate">Focus Mode</span>
              {totalProfileStudyLabel && (
                <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-md bg-white/8 text-[11px] font-mono text-[#FACC15]">
                  Total Study: {totalProfileStudyLabel}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMuted((m) => {
                    const next = !m;
                    if (next) stopAlarm();
                    return next;
                  });
                }}
                aria-label={muted ? 'Unmute alarm' : 'Mute alarm'}
                className="p-2 rounded-xl bg-white/8 hover:bg-white/15 text-[#D8E5DE] transition-colors cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Exit Focus Mode"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-bold text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
                Save &amp; Exit
              </button>
            </div>
          </div>

          {/* Lock-In Transition OR Calm Active Focus Timer */}
          <AnimatePresence mode="wait">
            {phase === 'locking' ? (
              <motion.div
                key="lock-in-stage"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.04 }}
                transition={{ duration: 0.3 }}
                className="flex flex-col items-center justify-center gap-6"
              >
                <div className="relative w-24 h-24 rounded-3xl bg-[#162722] border border-[#6E9C87]/40 flex items-center justify-center text-[#94C9AF] shadow-2xl">
                  <AnimatedPadlock state="locking" size={44} showShockwave />
                </div>
                <div className="text-center space-y-1">
                  <p className="font-display text-xl font-bold text-white tracking-tight">
                    Entering Focus Mode
                  </p>
                  <p className="text-xs text-[#9BB5A8]">
                    Every studied minute is saved automatically to your profile
                  </p>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="active-timer-stage"
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.35, ease: SOFT_EASE }}
                className="w-full max-w-md flex flex-col items-center text-center space-y-6"
              >
                {alarmRinging && (
                  <button
                    type="button"
                    onClick={stopAlarm}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FACC15] text-[#0F172A] font-extrabold text-xs shadow-lg animate-pulse cursor-pointer"
                  >
                    <BellOff className="w-4 h-4" />
                    Alarm Ringing · Click to Stop Alarm
                  </button>
                )}

                {/* Calm breathing concentric ambient aura around timer */}
                <div className="relative w-60 h-60 sm:w-68 sm:h-68 flex items-center justify-center">
                  <motion.div
                    aria-hidden="true"
                    animate={
                      running
                        ? { scale: [0.96, 1.06, 0.96], opacity: [0.22, 0.42, 0.22] }
                        : { scale: 1, opacity: 0.2 }
                    }
                    transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute inset-0 rounded-full border border-[#6E9C87]/50 bg-[#6E9C87]/10 will-change-transform"
                  />
                  <svg
                    className="absolute inset-0 w-full h-full -rotate-90"
                    viewBox="0 0 240 240"
                    aria-hidden="true"
                  >
                    <circle
                      cx="120"
                      cy="120"
                      r="108"
                      fill="none"
                      stroke="rgba(167,196,181,0.16)"
                      strokeWidth="6"
                    />
                    <motion.circle
                      cx="120"
                      cy="120"
                      r="108"
                      fill="none"
                      stroke={alarmRinging ? '#FACC15' : '#7FB39A'}
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 108}
                      animate={{ strokeDashoffset: 2 * Math.PI * 108 * (1 - progress) }}
                      transition={{ duration: 0.4, ease: 'easeOut' }}
                    />
                  </svg>

                  <div className="relative z-10 flex flex-col items-center">
                    <span className="font-mono text-5xl sm:text-6xl font-bold tracking-tight text-white tabular-nums">
                      {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                    </span>
                    <span className="mt-2 text-xs font-medium text-[#A7C4B5] inline-flex items-center gap-1.5">
                      {alarmRinging ? (
                        <>
                          <BellRing className="w-3.5 h-3.5 text-[#FACC15]" />
                          Time&apos;s Up!
                        </>
                      ) : running ? (
                        `Studying · ${Math.floor(sessionLoggedSeconds / 60)}m ${sessionLoggedSeconds % 60}s logged`
                      ) : (
                        'Paused'
                      )}
                    </span>
                  </div>
                </div>

                {/* Custom Target Input + Quick Presets */}
                <div className="w-full space-y-2.5">
                  <div className="flex items-center justify-center gap-2">
                    <label className="text-xs font-semibold text-[#C8DAD0]" htmlFor="fv-custom-mins">
                      Set Target (mins):
                    </label>
                    <input
                      id="fv-custom-mins"
                      type="number"
                      min={1}
                      max={300}
                      value={customMinutesInput}
                      onChange={(e) => setCustomMinutesInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const parsed = Number(customMinutesInput);
                          if (Number.isFinite(parsed) && parsed >= 1) applyTargetMinutes(parsed);
                        }
                      }}
                      className="w-20 h-9 px-2.5 rounded-lg bg-white/10 border border-white/20 text-center font-mono text-sm font-bold text-white focus:outline-none focus:border-[#94C9AF]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = Number(customMinutesInput);
                        if (Number.isFinite(parsed) && parsed >= 1) applyTargetMinutes(parsed);
                      }}
                      className="h-9 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold text-white cursor-pointer"
                    >
                      Set
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/8 border border-white/10">
                    {FOCUS_VAULT_DURATIONS.map((preset) => {
                      const isSelected = totalSeconds === preset.minutes * 60;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyTargetMinutes(preset.minutes)}
                          className={`relative px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            isSelected ? 'text-[#0B1412]' : 'text-[#C8DAD0] hover:text-white'
                          }`}
                        >
                          {isSelected && (
                            <motion.span
                              layoutId="focus-vault-preset-pill"
                              transition={TAB_SPRING}
                              className="absolute inset-0 rounded-lg bg-[#94C9AF]"
                            />
                          )}
                          <span className="relative z-10">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Controls */}
                <div className="flex items-center gap-3">
                  <TactileButton
                    type="button"
                    onClick={() => {
                      stopAlarm();
                      if (secondsLeft === 0) {
                        setSecondsLeft(totalSeconds);
                        setRunning(true);
                      } else if (running) {
                        flushStudiedSeconds();
                        setRunning(false);
                      } else {
                        setRunning(true);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#94C9AF] hover:bg-[#A6D6BE] text-[#0B1412] text-sm font-extrabold cursor-pointer shadow-lg"
                  >
                    {running ? (
                      <>
                        <Pause className="w-4 h-4" />
                        Pause
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        {secondsLeft === 0 ? 'Start Again' : 'Start Focus'}
                      </>
                    )}
                  </TactileButton>

                  <TactileButton
                    type="button"
                    onClick={handleRestart}
                    title="Restart timer (keeps all time studied so far added to your profile)"
                    aria-label="Restart Focus Timer"
                    className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-bold text-white cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Restart</span>
                  </TactileButton>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
