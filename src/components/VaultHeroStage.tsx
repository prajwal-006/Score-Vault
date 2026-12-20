import { useCallback, useEffect, useMemo, useRef, type MouseEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight } from 'lucide-react';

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
        className="relative w-full rounded-3xl bg-gradient-to-br from-[#FFFDF8]/96 via-[#FCF8F0]/94 to-[#F1F6F5]/92 dark:from-[#0C1529]/95 dark:via-[#080F20]/94 dark:to-[#050914]/96 backdrop-blur-xl border border-[#E5DDD0]/95 dark:border-[#38BDF8]/18 overflow-hidden shadow-[0_30px_80px_-28px_rgba(15,118,110,0.2),0_14px_34px_-20px_rgba(234,88,12,0.12)] dark:shadow-[0_38px_96px_-28px_rgba(0,0,0,0.92),0_0_72px_-28px_rgba(56,189,248,0.28)]"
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

        {/* Mode-Specific Lighting, Orbital Rings & Translucent Geometric Prisms */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="sv-hero-stage-light absolute inset-0" />
          <div className="sv-hero-beam absolute inset-x-0 -top-12 h-[66%]" />
          <div className="sv-hero-beam-secondary absolute inset-x-0 -bottom-10 h-[50%]" />
          <div className="sv-hero-cursor-glow absolute inset-0 transition-opacity duration-300" />
          {/* Light: delicate warm linen crosshatch · Dark: crisp observatory dot-matrix */}
          <div className="absolute inset-0 sv-daylight-grid opacity-55 dark:hidden" />
          <div className="hidden dark:block absolute inset-0 opacity-[0.26] bg-[radial-gradient(#7dd3fc_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_68%_62%_at_50%_48%,#000_18%,transparent_100%)]" />

          {/* Counter-Rotating Hairline Orbital Geometry behind Wordmark */}
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[260px] h-[260px] sm:w-[440px] sm:h-[440px] lg:w-[540px] lg:h-[540px]">
            <div className="sv-orbit-cw absolute inset-0 rounded-full border border-[#0F766E]/[0.18] dark:border-[#38BDF8]/[0.2]">
              <span className="absolute -top-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-[#0F766E]/75 dark:bg-[#38BDF8]/85 shadow-[0_0_12px_rgba(15,118,110,0.45)] dark:shadow-[0_0_16px_rgba(56,189,248,0.8)]" />
            </div>
            <div className="sv-orbit-ccw absolute inset-8 sm:inset-14 rounded-full border border-dashed border-[#EA580C]/[0.28] dark:border-[#FACC15]/[0.24]">
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rounded-full bg-[#EA580C]/75 dark:bg-[#FACC15]/85 shadow-[0_0_12px_rgba(234,88,12,0.45)] dark:shadow-[0_0_14px_rgba(250,204,21,0.75)]" />
            </div>
          </div>

          {/* Softly Drifting Translucent Geometric Prisms */}
          <div className="sv-float-a absolute top-6 left-5 sm:top-9 sm:left-9 lg:left-12 w-11 h-11 sm:w-16 sm:h-16 lg:w-20 lg:h-20 rounded-2xl border border-[#EA580C]/25 dark:border-[#38BDF8]/25 bg-gradient-to-br from-[#FFF7ED]/85 to-[#FED7AA]/40 dark:from-[#0C2540]/55 dark:to-[#1E1B4B]/30 backdrop-blur-sm shadow-[0_12px_28px_-14px_rgba(234,88,12,0.3)] dark:shadow-[0_12px_30px_-14px_rgba(56,189,248,0.32)]" />
          <div className="sv-float-b absolute bottom-6 right-5 sm:bottom-9 sm:right-9 lg:right-12 w-14 h-10 sm:w-24 sm:h-16 rounded-2xl border border-[#0F766E]/25 dark:border-[#FACC15]/25 bg-gradient-to-tr from-[#ECFDF5]/85 to-[#CCFBF1]/45 dark:from-[#1E293B]/45 dark:to-amber-500/[0.12] backdrop-blur-sm shadow-[0_12px_28px_-14px_rgba(15,118,110,0.28)] dark:shadow-[0_12px_30px_-14px_rgba(250,204,21,0.22)]" />
          <div className="sv-float-c hidden sm:block absolute bottom-12 left-12 lg:left-20 w-7 h-7 lg:w-9 lg:h-9 rounded-lg rotate-12 border border-[#D97706]/30 dark:border-[#818CF8]/30 bg-gradient-to-br from-[#FEF3C7]/80 to-white/50 dark:from-indigo-500/[0.18] dark:to-transparent" />
          <div className="sv-float-c hidden sm:block absolute top-14 right-14 lg:right-24 w-5 h-5 lg:w-6 lg:h-6 rounded-full border border-[#4338CA]/25 dark:border-[#38BDF8]/30 bg-[#EEF2FF]/80 dark:bg-sky-400/[0.16]" />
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
              className="group relative inline-flex items-center justify-center gap-2.5 h-12 sm:h-13 px-8 sm:px-10 rounded-xl bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#1D4ED8] dark:from-[#FACC15] dark:via-[#FDE047] dark:to-[#F59E0B] text-white dark:text-[#050914] font-display font-bold text-sm sm:text-base tracking-tight shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_14px_34px_-10px_rgba(15,118,110,0.48)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.58),0_16px_38px_-10px_rgba(250,204,21,0.42)] transition-shadow duration-200 cursor-pointer whitespace-nowrap overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#FACC15] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FAF7F2] dark:focus-visible:ring-offset-[#050914]"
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
