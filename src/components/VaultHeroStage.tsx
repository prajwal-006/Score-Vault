import { useCallback, useEffect, useMemo, useRef, type MouseEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { HERO_VISUAL_ASSETS } from '../lib/visualAssets';

interface VaultHeroStageProps {
  brandName: string;
  tagline: string;
  ctaLabel?: string;
  onExploreExams: () => void;
  onEditHomeSettings?: () => void;
}

const STAGE_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * ScoreVault First-Page Focus Stage (Distinct Daylight & Darklight Worlds):
 * - Daylight: Warm porcelain sunroom frame with botanical-teal, terracotta &
 *   honey-amber glass prisms and editorial drafting grid.
 * - Darklight: Midnight obsidian observatory frame with sapphire-cyan &
 *   vault-gold meridian rings and starlight dot grid.
 * Exact same animations & motion choreography in both modes.
 */
export function VaultHeroStage({
  brandName,
  tagline,
  ctaLabel = 'Explore Exams',
  onExploreExams,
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
    : Math.min(0.52, 0.26 + taglineWords.length * 0.04);

  return (
    <div
      key="screen-portal"
      className="relative w-full max-w-5xl mx-auto min-h-[calc(100dvh-7rem)] sm:min-h-[calc(100dvh-8.5rem)] flex flex-col items-center justify-center py-2 sm:py-6"
    >
      <motion.div
        ref={stageRef}
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 16, scale: 0.988 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: prefersReducedMotion ? 0.01 : 0.55, ease: STAGE_EASE }}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        className="relative w-full rounded-[28px] bg-[#FFFEFB] dark:bg-[#070C18] border border-[var(--sv-border)] dark:border-slate-700/70 overflow-hidden shadow-[0_28px_72px_-28px_rgba(24,28,38,0.16),0_10px_28px_-18px_rgba(15,118,110,0.14)] dark:shadow-[0_38px_96px_-28px_rgba(0,0,0,0.9),0_0_64px_-32px_rgba(56,189,248,0.22)]"
      >
        {/* Cursor-Tracking Specular Rim (Teal/Terracotta in Daylight · Sapphire/Gold in Darklight) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] p-[1px] sv-stage-specular-rim opacity-90"
        />

        {/* Edge Highlights */}
        <motion.div
          aria-hidden="true"
          initial={prefersReducedMotion ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.68, ease: STAGE_EASE }}
          className="pointer-events-none absolute inset-x-12 sm:inset-x-24 top-0 h-[1.5px] origin-center bg-gradient-to-r from-transparent via-[#EA580C]/70 dark:via-[#38BDF8]/85 to-transparent"
        />
        <motion.div
          aria-hidden="true"
          initial={prefersReducedMotion ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.72, delay: 0.1, ease: STAGE_EASE }}
          className="pointer-events-none absolute inset-x-20 sm:inset-x-36 bottom-0 h-[1.5px] origin-center bg-gradient-to-r from-transparent via-[#0F766E]/60 dark:via-[#FACC15]/60 to-transparent"
        />

        {/* Architectural Photography Backdrop + Mode-Specific Lighting & Scrims */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <motion.img
            src={HERO_VISUAL_ASSETS.daylight}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            initial={prefersReducedMotion ? { scale: 1, opacity: 0.92 } : { scale: 1.045, opacity: 0.72 }}
            animate={{ scale: 1, opacity: 0.92 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.9, ease: STAGE_EASE }}
            className="w-full h-full object-cover object-center dark:hidden will-change-transform"
          />
          <motion.img
            src={HERO_VISUAL_ASSETS.darklight}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            initial={prefersReducedMotion ? { scale: 1, opacity: 0.86 } : { scale: 1.045, opacity: 0.65 }}
            animate={{ scale: 1, opacity: 0.86 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.9, ease: STAGE_EASE }}
            className="hidden dark:block w-full h-full object-cover object-center will-change-transform"
          />

          {/* Measured contrast scrims keeping text razor-sharp (>7:1 contrast) */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#FFFEFB]/78 via-[#FFFEFB]/64 to-[#ECE8E0]/82 dark:from-[#070C18]/74 dark:via-[#070C18]/58 dark:to-[#070C18]/84" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_56%_at_50%_48%,rgba(255,254,251,0.52),transparent_78%)] dark:bg-[radial-gradient(ellipse_60%_56%_at_50%_48%,rgba(7,12,24,0.45),transparent_78%)]" />

          <div className="sv-hero-stage-light absolute inset-0 opacity-65" />
          <div className="sv-hero-beam absolute inset-x-0 -top-12 h-[60%] opacity-55" />
          <div className="sv-hero-cursor-glow absolute inset-0 transition-opacity duration-300 opacity-75" />

          {/* Calm Hairline Orbital Geometry behind Wordmark */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[260px] h-[260px] sm:w-[440px] sm:h-[440px] lg:w-[540px] lg:h-[540px]">
            <div className="sv-orbit-cw absolute inset-0 rounded-full border border-[#0F766E]/[0.14] dark:border-[#38BDF8]/[0.16]">
              <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#0F766E]/65 dark:bg-[#38BDF8]/75" />
            </div>
            <div className="sv-orbit-ccw absolute inset-8 sm:inset-14 rounded-full border border-dashed border-[#C26A27]/[0.2] dark:border-[#FACC15]/[0.18]">
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-[#C26A27]/65 dark:bg-[#FACC15]/75" />
            </div>
          </div>

          {/* Soft Translucent Corner Shapes */}
          <div className="sv-float-a hidden sm:block absolute top-8 left-8 lg:left-12 w-14 h-14 lg:w-18 lg:h-18 rounded-[20px] border border-white/60 dark:border-sky-300/15 bg-white/35 dark:bg-slate-900/35 backdrop-blur-md" />
          <div className="sv-float-b hidden sm:block absolute bottom-8 right-8 lg:right-12 w-20 h-14 rounded-[20px] border border-white/60 dark:border-amber-200/15 bg-[#0F766E]/[0.08] dark:bg-amber-400/[0.06] backdrop-blur-md" />
        </div>

        {/* Centered Focal Stage Content — Strictly Name + Tagline + Explore Exams */}
        <div className="relative z-10 px-5 sm:px-10 lg:px-16 py-20 sm:py-24 lg:py-28 text-center flex flex-col items-center">
          {/* Primary Brand Wordmark — Distinct Daylight & Darklight Accents */}
          <h1 className="font-display text-[clamp(2.25rem,6.4vw,5rem)] font-black tracking-[-0.04em] leading-[1.04] select-none flex flex-wrap items-center justify-center gap-x-2.5 sm:gap-x-4 text-balance">
            {brandWords.map((word, idx) => {
              const isAccentWord = brandWords.length === 1 || idx === brandWords.length - 1;
              return (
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
                  className={
                    isAccentWord
                      ? 'inline-block sv-brand-gradient'
                      : 'inline-block text-[#171923] dark:text-[#F8FAFC]'
                  }
                >
                  {word}
                </motion.span>
              );
            })}
          </h1>

          {/* Horizon Divider (Teal → Terracotta in Daylight · Sapphire → Vault Gold in Darklight) */}
          <motion.div
            aria-hidden="true"
            initial={prefersReducedMotion ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.01 : 0.55,
              delay: prefersReducedMotion ? 0 : 0.18,
              ease: STAGE_EASE,
            }}
            className="mt-5 mb-5 h-[2.5px] w-28 sm:w-40 rounded-full bg-gradient-to-r from-[#0F766E]/0 via-[#0F766E] to-[#EA580C] dark:from-[#38BDF8]/0 dark:via-[#38BDF8] dark:to-[#FACC15] origin-center"
          />

          {/* Balanced High-Contrast Tagline */}
          <p className="font-display text-[clamp(1rem,2.45vw,1.5rem)] font-semibold tracking-[-0.015em] text-[#454A59] dark:text-slate-300 max-w-xl text-balance flex flex-wrap items-center justify-center gap-x-[0.32em] gap-y-1">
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

          {/* Single Clear Focal Action */}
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
              whileHover={prefersReducedMotion ? undefined : { y: -2.5, scale: 1.015 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.978 }}
              transition={{ type: 'spring', stiffness: 420, damping: 26 }}
              onClick={onExploreExams}
              className="group relative inline-flex items-center justify-center gap-2.5 h-12 sm:h-13 px-8 sm:px-10 rounded-xl bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#1D4ED8] dark:from-[#FACC15] dark:via-[#FDE047] dark:to-[#F59E0B] text-white dark:text-[#050914] font-display font-bold text-sm sm:text-base tracking-tight shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_14px_34px_-10px_rgba(15,118,110,0.42)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.58),0_16px_38px_-10px_rgba(250,204,21,0.38)] transition-shadow duration-200 cursor-pointer whitespace-nowrap overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#FACC15] focus-visible:ring-offset-2 focus-visible:ring-offset-[#ECE8E0] dark:focus-visible:ring-offset-[#070C18]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 skew-x-[-22deg] bg-gradient-to-r from-transparent via-white/30 dark:via-white/55 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-[360%]"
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
