import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Pencil } from 'lucide-react';
import { CircuitSolderPad } from './CircuitPrimitives';
import { useCircuitSignal } from '../lib/circuitGraph';

interface VaultHeroStageProps {
  brandName: string;
  tagline: string;
  onExploreExams: () => void;
  onEditHomeSettings?: () => void;
}

const STAGE_EASE = [0.16, 1, 0.3, 1] as const;

/**
 * ScoreVault First-Page Entrance Stage:
 * Volumetric architectural studio lighting, cursor-tracked specular rim,
 * floating glass prism planes, and choreographed word-by-word typography
 * reveal without rotational arc clutter.
 */
export function VaultHeroStage({
  brandName,
  tagline,
  onExploreExams,
  onEditHomeSettings,
}: VaultHeroStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const pendingCoordsRef = useRef<{ x: number; y: number } | null>(null);
  const [ctaEnergized, setCtaEnergized] = useState(false);
  const { energizeHover, triggerPulse } = useCircuitSignal();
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
    pendingCoordsRef.current = { x: 50, y: 38 };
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
    : Math.min(0.68, 0.34 + taglineWords.length * 0.045);

  return (
    <div
      key="screen-portal"
      className="relative w-full max-w-5xl mx-auto min-h-[calc(100vh-11.5rem)] sm:min-h-[calc(100vh-10rem)] flex flex-col items-center justify-center py-3 sm:py-6"
    >
      <motion.div
        ref={stageRef}
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 20, scale: 0.978 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: prefersReducedMotion ? 0.01 : 0.62, ease: STAGE_EASE }}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        className="relative w-full rounded-2xl bg-gradient-to-b from-[#FFFDF7] via-[#FFFFFF] to-[#F4F7FA] dark:from-[#070D1B] dark:via-[#0D172B] dark:to-[#070C18] border border-amber-200/75 dark:border-white/15 overflow-hidden shadow-[0_32px_90px_-30px_rgba(15,23,42,0.20),0_0_64px_-22px_rgba(250,204,21,0.28)] dark:shadow-[0_38px_110px_-28px_rgba(0,0,0,0.9),0_0_90px_-30px_rgba(250,204,21,0.22)]"
      >
        {/* Cursor-Tracking Specular Rim Highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] p-[1.5px] sv-stage-specular-rim opacity-75"
        />

        {/* Overhead Key-Light Architectural Rim + Zenith Halo */}
        <motion.div
          aria-hidden="true"
          initial={prefersReducedMotion ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.78, ease: STAGE_EASE }}
          className="pointer-events-none absolute inset-x-10 top-0 h-[2px] origin-center bg-gradient-to-r from-transparent via-[#EAB308] dark:via-[#FACC15] to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-16 top-0 h-20 bg-[radial-gradient(ellipse_62%_100%_at_50%_0%,rgba(250,204,21,0.32),transparent_78%)] dark:bg-[radial-gradient(ellipse_62%_100%_at_50%_0%,rgba(250,204,21,0.24),transparent_78%)]"
        />

        {/* Dual Volumetric Studio Light Cones (Overhead Key + Lower Fill Bounce) */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="sv-hero-stage-light absolute inset-0" />
          <div className="sv-hero-beam absolute inset-x-[-10%] -top-12 h-[78%]" />
          <div className="sv-hero-beam-secondary absolute inset-x-[-10%] -bottom-12 h-[66%]" />
          <div className="sv-hero-cursor-glow absolute inset-0 transition-opacity duration-300" />
          <div className="absolute inset-0 opacity-[0.26] dark:opacity-[0.16] bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_68%_64%_at_50%_48%,#000_25%,transparent_100%)]" />

          {/* Periodic Satin Light Sweep Across Stage */}
          {!prefersReducedMotion && (
            <div className="sv-stage-light-sweep absolute inset-y-[-10%] left-0 w-1/3 bg-gradient-to-r from-transparent via-amber-200/20 dark:via-amber-200/[0.08] to-transparent" />
          )}

          {/* Floating Kinetic Glass Prism Planes */}
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.8, delay: 0.15, ease: STAGE_EASE }}
            className="sv-float-a hidden sm:block absolute top-10 left-8 lg:left-12 w-24 h-24 rounded-2xl border border-amber-300/40 dark:border-[#FACC15]/20 bg-gradient-to-br from-amber-100/35 via-white/30 to-transparent dark:from-[#FACC15]/10 dark:via-white/[0.03] dark:to-transparent backdrop-blur-[2px]"
          />
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.8, delay: 0.24, ease: STAGE_EASE }}
            className="sv-float-b hidden sm:block absolute bottom-10 right-8 lg:right-12 w-28 h-20 rounded-2xl border border-emerald-300/40 dark:border-cyan-400/20 bg-gradient-to-tl from-emerald-100/30 via-white/25 to-transparent dark:from-cyan-400/10 dark:via-white/[0.03] dark:to-transparent backdrop-blur-[2px]"
          />

          {/* Ambient Rising Luminous Motes */}
          {!prefersReducedMotion && (
            <>
              <span
                className="sv-mote-rise absolute bottom-8 left-[14%] w-1.5 h-1.5 rounded-full bg-amber-400/75 dark:bg-[#FACC15]/80 shadow-[0_0_12px_3px_rgba(250,204,21,0.45)]"
                style={{ animationDelay: '0.4s', animationDuration: '11s' }}
              />
              <span
                className="sv-mote-rise absolute bottom-10 right-[16%] w-1.5 h-1.5 rounded-full bg-emerald-400/70 dark:bg-cyan-300/80 shadow-[0_0_12px_3px_rgba(56,189,248,0.4)]"
                style={{ animationDelay: '3.4s', animationDuration: '13s' }}
              />
              <span
                className="sv-mote-rise absolute bottom-6 left-[72%] w-1 h-1 rounded-full bg-amber-300/80 dark:bg-amber-200/80 shadow-[0_0_10px_2px_rgba(250,204,21,0.45)]"
                style={{ animationDelay: '6.2s', animationDuration: '12s' }}
              />
            </>
          )}
        </div>

        {/* Admin Quick Edit Trigger */}
        {onEditHomeSettings && (
          <motion.button
            type="button"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -10, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.01 : 0.45,
              delay: prefersReducedMotion ? 0 : 0.25,
              ease: STAGE_EASE,
            }}
            onMouseEnter={() => energizeHover('admin', 'portal')}
            onMouseLeave={() => energizeHover(null)}
            onClick={() => {
              triggerPulse('admin', 'portal');
              onEditHomeSettings();
            }}
            className="sv-circuit-node-btn absolute top-5 right-5 z-20 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white/95 dark:bg-slate-900/95 hover:bg-white dark:hover:bg-slate-800 border border-slate-200/90 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <CircuitSolderPad side="left" tone="gold" />
            <Pencil className="w-3 h-3 text-amber-600 dark:text-[#FACC15]" />
            <span>Edit</span>
            <CircuitSolderPad side="right" tone="gold" />
          </motion.button>
        )}

        {/* Center Illuminated Stage Content */}
        <div className="relative z-10 px-5 sm:px-12 lg:px-16 pt-20 pb-14 sm:pt-28 sm:pb-20 lg:pt-32 lg:pb-24 text-center flex flex-col items-center">
          {/* Monumental Brand Wordmark: Kinetic Vertical Depth Reveal */}
          <h1 className="font-display text-4xl sm:text-6xl lg:text-[5rem] font-black tracking-[-0.04em] leading-[1.06] select-none flex flex-wrap items-center justify-center gap-x-3 sm:gap-x-5 text-balance">
            {brandWords.map((word, idx) => (
              <motion.span
                key={`${word}-${idx}`}
                initial={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : {
                        opacity: 0,
                        y: 28,
                        scale: 0.95,
                        filter: 'blur(6px)',
                      }
                }
                animate={{
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  filter: 'blur(0px)',
                }}
                transition={{
                  duration: prefersReducedMotion ? 0.01 : 0.64,
                  delay: prefersReducedMotion ? 0 : 0.06 + idx * 0.11,
                  ease: STAGE_EASE,
                }}
                className="inline-block bg-gradient-to-b from-[#090E1A] via-[#1E293B] to-[#334155] dark:from-[#FFFFFF] dark:via-[#FEF9C3] dark:to-[#CBD5E1] bg-clip-text text-transparent drop-shadow-[0_6px_26px_rgba(250,204,21,0.22)]"
              >
                {word}
              </motion.span>
            ))}
          </h1>

          {/* Center-Out Luminous Gold Horizon Beam */}
          <motion.div
            aria-hidden="true"
            initial={prefersReducedMotion ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.01 : 0.62,
              delay: prefersReducedMotion ? 0 : 0.22,
              ease: STAGE_EASE,
            }}
            className="mt-5 mb-4 h-[2.5px] w-36 sm:w-52 rounded-full bg-gradient-to-r from-transparent via-[#EAB308] dark:via-[#FACC15] to-transparent origin-center shadow-[0_0_20px_rgba(250,204,21,0.52)]"
          />

          {/* Tagline: Staggered Vertical Lift + Focus Reveal */}
          <p className="font-display text-lg sm:text-2xl lg:text-[1.65rem] font-bold tracking-[-0.02em] text-slate-800 dark:text-[#FEF08A] max-w-2xl text-balance flex flex-wrap items-center justify-center gap-x-[0.34em] gap-y-1">
            {taglineWords.map((word, idx) => (
              <motion.span
                key={`${word}-${idx}`}
                initial={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : {
                        opacity: 0,
                        y: 16,
                        filter: 'blur(4px)',
                      }
                }
                animate={{
                  opacity: 1,
                  y: 0,
                  filter: 'blur(0px)',
                }}
                transition={{
                  duration: prefersReducedMotion ? 0.01 : 0.5,
                  delay: prefersReducedMotion ? 0 : 0.24 + idx * 0.045,
                  ease: STAGE_EASE,
                }}
                className="inline-block"
              >
                {word}
              </motion.span>
            ))}
          </p>

          {/* Primary CTA Button — Depth Settle + Orbiting Specular Light Beam */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 0, y: 20, scale: 0.94 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{
              duration: prefersReducedMotion ? 0.01 : 0.56,
              delay: ctaDelay,
              ease: STAGE_EASE,
            }}
            className="mt-9 relative flex flex-col items-center"
          >
            <div className="relative inline-flex items-center">
              {/* Left Incoming PCB Trace */}
              <svg
                aria-hidden="true"
                viewBox="0 0 42 16"
                className="hidden sm:block w-10 h-4 -mr-1 pointer-events-none overflow-visible"
              >
                <path d="M 0 8 L 22 8 L 28 8 L 42 8" className="sv-pcb-trace-base" />
                {ctaEnergized && (
                  <path d="M 0 8 L 22 8 L 28 8 L 42 8" className="sv-pcb-trace-active" />
                )}
              </svg>

              <motion.button
                type="button"
                whileHover={prefersReducedMotion ? undefined : { y: -3, scale: 1.03 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                onMouseEnter={() => {
                  setCtaEnergized(true);
                  energizeHover('hub', 'portal');
                }}
                onMouseLeave={() => {
                  setCtaEnergized(false);
                  energizeHover(null);
                }}
                onFocus={() => {
                  setCtaEnergized(true);
                  energizeHover('hub', 'portal');
                }}
                onBlur={() => {
                  setCtaEnergized(false);
                  energizeHover(null);
                }}
                onClick={() => {
                  triggerPulse('hub', 'portal');
                  onExploreExams();
                }}
                className="sv-circuit-node-btn group relative inline-flex items-center justify-center rounded-2xl p-[2px] overflow-visible shadow-[0_22px_52px_-14px_rgba(15,23,42,0.45)] dark:shadow-[0_24px_60px_-14px_rgba(250,204,21,0.44)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-2"
              >
                <CircuitSolderPad side="left" energized={ctaEnergized} tone="gold" className="z-20" />
                <CircuitSolderPad side="right" energized={ctaEnergized} tone="gold" className="z-20" />

                <span className="relative inline-flex items-center justify-center rounded-2xl p-[2px] overflow-hidden">
                  {/* Rotating Conic Gold Light Rim */}
                  <span
                    aria-hidden="true"
                    className="sv-cta-beam pointer-events-none absolute -inset-[120%] bg-[conic-gradient(from_0deg,rgba(250,204,21,0.12)_0deg,#CA8A04_60deg,#FACC15_120deg,#FEF08A_180deg,#FACC15_240deg,#CA8A04_300deg,rgba(250,204,21,0.12)_360deg)] opacity-95"
                  />

                  {/* Inner Sculpted Button Surface */}
                  <span className="relative min-w-[244px] inline-flex items-center justify-center gap-3 px-10 py-4 rounded-[14px] bg-[#0B1120] group-hover:bg-[#111B33] dark:bg-[#FACC15] dark:group-hover:bg-[#FDE047] text-white dark:text-[#0B1120] font-display font-extrabold text-base sm:text-[17px] tracking-tight transition-colors duration-200 whitespace-nowrap shrink-0 overflow-hidden">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/55 dark:via-white/90 to-transparent"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 skew-x-[-22deg] bg-gradient-to-r from-transparent via-white/25 dark:via-white/55 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-[360%]"
                    />
                    <span className="relative z-10">Explore Exams</span>
                    <ArrowRight className="relative z-10 w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1.5" />
                  </span>
                </span>
              </motion.button>

              {/* Right Outgoing PCB Trace */}
              <svg
                aria-hidden="true"
                viewBox="0 0 42 16"
                className="hidden sm:block w-10 h-4 -ml-1 pointer-events-none overflow-visible"
              >
                <path d="M 0 8 L 14 8 L 20 4 L 42 4" className="sv-pcb-trace-base" />
                {ctaEnergized && (
                  <path d="M 0 8 L 14 8 L 20 4 L 42 4" className="sv-pcb-trace-active" />
                )}
              </svg>
            </div>
          </motion.div>
        </div>
      </motion.div>
    </div>
  );
}
