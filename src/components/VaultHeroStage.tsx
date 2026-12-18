import { useCallback, useEffect, useMemo, useRef, type MouseEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Pencil } from 'lucide-react';

interface VaultHeroStageProps {
  brandName: string;
  tagline: string;
  ctaLabel?: string;
  onExploreExams: () => void;
  onEditHomeSettings?: () => void;
}

const STAGE_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * ScoreVault First-Page Focus Stage:
 * Calm museum-grade studio lighting with zero looping eye-distraction.
 * Subtle overhead key light, whisper-soft cursor-reactive rim, clean
 * geometric corner framing, and a crisp word-by-word entrance that
 * settles quickly into rock-steady readability.
 */
export function VaultHeroStage({
  brandName,
  tagline,
  ctaLabel = 'Explore Exams',
  onExploreExams,
  onEditHomeSettings,
}: VaultHeroStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingCoordsRef = useRef<{ x: number; y: number } | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const brandWords = useMemo(
    () => brandName.trim().split(/\s+/).filter(Boolean),
    [brandName]
  );
  const taglineWords = useMemo(
    () => tagline.trim().split(/\s+/).filter(Boolean),
    [tagline]
  );

  const flushCoords = useCallback(() => {
    rafRef.current = null;
    const el = stageRef.current;
    const coords = pendingCoordsRef.current;
    if (!el || !coords) return;
    el.style.setProperty('--mx', `${coords.x.toFixed(1)}%`);
    el.style.setProperty('--my', `${coords.y.toFixed(1)}%`);
  }, []);

  const handlePointerMove = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pendingCoordsRef.current = {
        x: ((e.clientX - rect.left) / rect.width) * 100,
        y: ((e.clientY - rect.top) / rect.height) * 100,
      };
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(flushCoords);
      }
    },
    [flushCoords]
  );

  const handlePointerLeave = useCallback(() => {
    pendingCoordsRef.current = { x: 50, y: 34 };
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(flushCoords);
    }
  }, [flushCoords]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const ctaDelay = prefersReducedMotion
    ? 0
    : Math.min(0.54, 0.28 + taglineWords.length * 0.04);

  return (
    <div
      key="screen-portal"
      className="relative w-full max-w-5xl mx-auto min-h-[calc(100dvh-7rem)] sm:min-h-[calc(100dvh-8.5rem)] flex flex-col items-center justify-center py-2 sm:py-6"
    >
      <motion.div
        ref={stageRef}
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 14, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: prefersReducedMotion ? 0.01 : 0.5, ease: STAGE_EASE }}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        className="relative w-full rounded-2xl bg-gradient-to-b from-[#FFFFFF] via-[#FCFCFD] to-[#F5F7FA] dark:from-[#0B0E14] dark:via-[#080A0F] dark:to-[#06070B] border border-slate-200/90 dark:border-white/[0.14] overflow-hidden shadow-[0_24px_64px_-28px_rgba(15,23,42,0.12)] dark:shadow-[0_32px_88px_-28px_rgba(0,0,0,0.88)]"
      >
        {/* Whisper-Soft Cursor-Tracking Specular Rim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] p-[1px] sv-stage-specular-rim opacity-80"
        />

        {/* Subtle Overhead Zenith Key Light */}
        <motion.div
          aria-hidden="true"
          initial={prefersReducedMotion ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.65, ease: STAGE_EASE }}
          className="pointer-events-none absolute inset-x-16 top-0 h-px origin-center bg-gradient-to-r from-transparent via-amber-400/75 dark:via-[#FACC15]/70 to-transparent"
        />

        {/* Calm Studio Background Lighting & Static Architectural Framing */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="sv-hero-stage-light absolute inset-0" />
          <div className="sv-hero-beam absolute inset-x-0 -top-10 h-[62%]" />
          <div className="sv-hero-cursor-glow absolute inset-0 transition-opacity duration-300" />
          <div className="absolute inset-0 opacity-[0.22] dark:opacity-[0.12] bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_62%_58%_at_50%_46%,#000_20%,transparent_100%)]" />

          {/* Calm Subtle Floating Corner Frames (Ultra-Low Distraction) */}
          <div className="sv-float-a absolute top-5 left-5 sm:top-8 sm:left-8 lg:left-10 w-10 h-10 sm:w-16 sm:h-16 lg:w-20 lg:h-20 rounded-xl sm:rounded-2xl border border-slate-300/50 dark:border-white/[0.12] bg-white/30 dark:bg-white/[0.015]" />
          <div className="sv-float-b absolute bottom-5 right-5 sm:bottom-8 sm:right-8 lg:right-10 w-12 h-9 sm:w-20 sm:h-14 lg:w-24 lg:h-16 rounded-xl sm:rounded-2xl border border-slate-300/45 dark:border-white/[0.12] bg-white/25 dark:bg-white/[0.015]" />
        </div>

        {/* Admin Quick Edit Trigger */}
        {onEditHomeSettings && (
          <motion.button
            type="button"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.35, delay: 0.2, ease: STAGE_EASE }}
            onClick={onEditHomeSettings}
            className="absolute top-4 right-4 sm:top-5 sm:right-5 z-20 inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/95 dark:bg-[#11151E] hover:bg-slate-50 dark:hover:bg-[#181D28] border border-slate-200 dark:border-slate-700/80 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
          >
            <Pencil className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
            <span>Edit</span>
          </motion.button>
        )}

        {/* Centered Calm Focal Content */}
        <div className="relative z-10 px-5 sm:px-10 lg:px-16 py-20 sm:py-24 lg:py-28 text-center flex flex-col items-center">
          {/* Primary Brand Wordmark — Soft Settle Entrance, Then Rock-Steady */}
          <h1 className="font-display text-[clamp(2rem,6vw,4.75rem)] font-black tracking-[-0.04em] leading-[1.06] select-none flex flex-wrap items-center justify-center gap-x-2.5 sm:gap-x-4 text-balance">
            {brandWords.map((word, idx) => (
              <motion.span
                key={`${word}-${idx}`}
                initial={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 0, y: 18, filter: 'blur(4px)' }
                }
                animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                transition={{
                  duration: prefersReducedMotion ? 0.01 : 0.52,
                  delay: prefersReducedMotion ? 0 : 0.05 + idx * 0.08,
                  ease: STAGE_EASE,
                }}
                className="inline-block text-[#0F172A] dark:text-[#F8FAFC]"
              >
                {word}
              </motion.span>
            ))}
          </h1>

          {/* Quiet Gold Horizon Hairline */}
          <motion.div
            aria-hidden="true"
            initial={prefersReducedMotion ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.01 : 0.52,
              delay: prefersReducedMotion ? 0 : 0.18,
              ease: STAGE_EASE,
            }}
            className="mt-5 mb-4 h-[2px] w-24 sm:w-36 rounded-full bg-gradient-to-r from-transparent via-amber-500 dark:via-[#FACC15] to-transparent origin-center"
          />

          {/* Calm High-Contrast Tagline */}
          <p className="font-display text-[clamp(0.98rem,2.4vw,1.55rem)] font-semibold tracking-[-0.015em] text-slate-600 dark:text-slate-300 max-w-xl text-balance flex flex-wrap items-center justify-center gap-x-[0.32em] gap-y-1">
            {taglineWords.map((word, idx) => (
              <motion.span
                key={`${word}-${idx}`}
                initial={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 0, y: 10 }
                }
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: prefersReducedMotion ? 0.01 : 0.42,
                  delay: prefersReducedMotion ? 0 : 0.2 + idx * 0.04,
                  ease: STAGE_EASE,
                }}
                className="inline-block"
              >
                {word}
              </motion.span>
            ))}
          </p>

          {/* Single Clear Focal Action — Hover-Only Subtle Sheen, Zero Looping Glare */}
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0.01 : 0.46,
              delay: ctaDelay,
              ease: STAGE_EASE,
            }}
            className="mt-9 sm:mt-10"
          >
            <motion.button
              type="button"
              whileHover={prefersReducedMotion ? undefined : { y: -2 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              onClick={onExploreExams}
              className="group relative inline-flex items-center justify-center gap-2.5 h-12 sm:h-13 px-7 sm:px-9 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] dark:bg-[#FACC15] dark:hover:bg-[#FDE047] text-white dark:text-[#0B0E14] font-display font-bold text-sm sm:text-base tracking-tight shadow-[0_12px_30px_-10px_rgba(15,23,42,0.35)] dark:shadow-[0_12px_30px_-10px_rgba(250,204,21,0.28)] transition-colors duration-200 cursor-pointer whitespace-nowrap overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#080A0F]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 skew-x-[-22deg] bg-gradient-to-r from-transparent via-white/25 dark:via-white/45 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-[360%]"
              />
              <span className="relative z-10">{ctaLabel}</span>
              <ArrowRight className="relative z-10 w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
            </motion.button>
          </motion.div>
        </div>
      </motion.div>
    </div>
  );
}
