import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Pencil } from 'lucide-react';
import { CircuitSolderPad } from './CircuitPrimitives';
import { useCircuitSignal } from '../lib/circuitGraph';

interface VaultHeroStageProps {
  brandName: string;
  tagline: string;
  onExploreExams: () => void;
  onEditHomeSettings?: () => void;
}

/**
 * Grand, studio-lit interactive landing hero for SCORE VAULT.
 * Displays ONLY:
 * - Brand Heading ("SCORE VAULT")
 * - One catchy, magnetic tagline (zero exam names, zero filler text)
 * - One primary "Explore Exams" circuit-node action button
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
    pendingCoordsRef.current = { x: 50, y: 40 };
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

  return (
    <div
      key="screen-portal"
      className="relative w-full max-w-5xl mx-auto min-h-[calc(100vh-9.5rem)] flex flex-col items-center justify-center py-4 sm:py-6"
    >
      <motion.div
        ref={stageRef}
        initial={{ opacity: 0, y: 14, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        className="relative w-full rounded-[2.75rem] bg-gradient-to-b from-[#FFFDF7] via-[#FFFFFF] to-[#F4F7FA] dark:from-[#070D1B] dark:via-[#0D172B] dark:to-[#070C18] border border-amber-200/70 dark:border-white/12 overflow-hidden shadow-[0_32px_90px_-30px_rgba(15,23,42,0.20),0_0_60px_-24px_rgba(250,204,21,0.28)] dark:shadow-[0_38px_110px_-28px_rgba(0,0,0,0.88),0_0_80px_-32px_rgba(250,204,21,0.22)]"
      >
        {/* Top Luminous Gold Crown & Specular Rim Lines */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-amber-400/95 dark:via-[#FACC15]/85 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-24 top-0 h-10 bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(250,204,21,0.34),transparent_78%)] dark:bg-[radial-gradient(ellipse_60%_100%_at_50%_0%,rgba(250,204,21,0.28),transparent_78%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-20 bottom-0 h-px bg-gradient-to-r from-transparent via-emerald-400/50 dark:via-sky-400/45 to-transparent"
        />

        {/* Pure-Gradient Multi-Point Stage Lighting (Zero Blur Lag) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 sv-hero-stage-light"
        />

        {/* Volumetric Overhead Spotlight Cone + Counter-Breathing Horizon Prism */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 sv-hero-beam"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 sv-hero-beam-secondary"
        />

        {/* Architectural Micro-Dot Lattice with Soft Radial Vignette */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.30] dark:opacity-[0.16] bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:28px_28px] [mask-image:radial-gradient(ellipse_68%_64%_at_50%_48%,#000_25%,transparent_100%)]"
        />

        {/* Smooth rAF Cursor-Tracking Luminous Spotlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 sv-hero-cursor-glow transition-opacity duration-300"
        />

        {/* Smooth GPU-Composited Floating Perimeter Geometry & Rising Light Motes */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="sv-float-a hidden sm:block absolute top-12 left-10 w-11 h-11 rounded-2xl rotate-12 border border-amber-400/40 dark:border-[#FACC15]/25 bg-gradient-to-br from-amber-200/30 via-white/40 to-transparent dark:from-[#FACC15]/12 dark:via-white/[0.03] dark:to-transparent" />
          <div className="sv-float-b hidden sm:block absolute bottom-14 right-12 w-12 h-12 rounded-[1.15rem] -rotate-12 border border-sky-400/35 dark:border-sky-400/25 bg-gradient-to-br from-sky-200/28 via-white/35 to-transparent dark:from-sky-400/12 dark:via-white/[0.03] dark:to-transparent" />
          <div className="sv-float-c hidden md:block absolute bottom-16 left-16 w-7 h-7 rounded-lg rotate-45 border border-emerald-400/40 dark:border-emerald-400/25 bg-gradient-to-tr from-emerald-300/25 to-transparent dark:from-emerald-400/12" />
          <div className="sv-float-a hidden md:block absolute top-16 right-16 w-8 h-8 rounded-full border border-amber-400/35 dark:border-[#FACC15]/25 bg-gradient-to-tr from-amber-300/22 to-transparent dark:from-[#FACC15]/10" />
          <span
            className="sv-mote-rise absolute bottom-12 left-[24%] w-1.5 h-1.5 rounded-full bg-[#FACC15]/85 shadow-[0_0_12px_3px_rgba(250,204,21,0.65)]"
            style={{ animationDelay: '1.2s', animationDuration: '11s' }}
          />
          <span
            className="sv-mote-rise absolute bottom-10 right-[24%] w-1.5 h-1.5 rounded-full bg-emerald-400/85 shadow-[0_0_12px_3px_rgba(16,185,129,0.6)]"
            style={{ animationDelay: '4.5s', animationDuration: '13s' }}
          />
        </div>

        {/* GPU-Composited Concentric Vault Halo Rings */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
        >
          {/* Outer Orbital Vault Ring */}
          <div className="sv-orbit-cw absolute w-[340px] h-[340px] sm:w-[540px] sm:h-[540px] rounded-full border border-slate-900/[0.06] dark:border-white/[0.08]">
            <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#FACC15] shadow-[0_0_20px_5px_rgba(250,204,21,0.8)]" />
            <span className="absolute bottom-8 right-12 w-2.5 h-2.5 rounded-full bg-emerald-400/95 shadow-[0_0_16px_4px_rgba(16,185,129,0.7)]" />
          </div>

          {/* Middle Counter-Rotating Precision Ring */}
          <div className="sv-orbit-ccw absolute w-[240px] h-[240px] sm:w-[390px] sm:h-[390px] rounded-full border border-dashed border-amber-500/25 dark:border-[#FACC15]/20">
            <span className="absolute top-1/2 -left-1 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-sky-400/90 shadow-[0_0_16px_4px_rgba(56,189,248,0.72)]" />
          </div>

          {/* Inner Soft Radiant Core (Pure Radial Gradient, Zero Blur Filter) */}
          <div className="absolute w-[240px] h-[240px] sm:w-[340px] sm:h-[340px] rounded-full bg-[radial-gradient(circle,rgba(250,204,21,0.20)_0%,rgba(16,185,129,0.07)_48%,transparent_72%)] dark:bg-[radial-gradient(circle,rgba(250,204,21,0.16)_0%,rgba(56,189,248,0.09)_48%,transparent_72%)]" />
        </div>

        {/* Admin Quick Edit Trigger */}
        {onEditHomeSettings && (
          <button
            type="button"
            onMouseEnter={() => energizeHover('admin', 'portal')}
            onMouseLeave={() => energizeHover(null)}
            onClick={() => {
              triggerPulse('admin', 'portal');
              onEditHomeSettings();
            }}
            className="sv-circuit-node-btn absolute top-5 right-5 z-20 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white/85 dark:bg-slate-900/80 hover:bg-white dark:hover:bg-slate-800 border border-slate-200/80 dark:border-white/10 text-[11px] font-semibold text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
          >
            <CircuitSolderPad side="left" tone="gold" />
            <Pencil className="w-3 h-3 text-amber-600 dark:text-[#FACC15]" />
            <span>Edit</span>
            <CircuitSolderPad side="right" tone="gold" />
          </button>
        )}

        {/* Center Stage: Brand Name + Catchy Tagline + Magnetic Circuit Explore Exams CTA */}
        <div className="relative z-10 px-6 sm:px-16 py-28 sm:py-36 lg:py-40 text-center flex flex-col items-center">
          {/* Monumental Brand Wordmark */}
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
            className="font-display text-5xl sm:text-7xl lg:text-[5.75rem] font-black tracking-[-0.04em] bg-gradient-to-b from-[#090E1A] via-[#1E293B] to-[#334155] dark:from-[#FFFFFF] dark:via-[#FEF9C3] dark:to-[#CBD5E1] bg-clip-text text-transparent leading-[1.02] select-none drop-shadow-[0_2px_22px_rgba(250,204,21,0.18)]"
          >
            {brandName}
          </motion.h1>

          {/* Animated Luminous Horizon Divider */}
          <motion.div
            aria-hidden="true"
            initial={{ scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="mt-6 mb-5 h-[2px] w-32 sm:w-40 rounded-full bg-gradient-to-r from-transparent via-amber-400 dark:via-[#FACC15] to-transparent origin-center shadow-[0_0_16px_rgba(250,204,21,0.55)]"
          />

          {/* Single Catchy, Magnetic Tagline */}
          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="font-display text-xl sm:text-2xl lg:text-[1.7rem] font-bold tracking-[-0.02em] bg-gradient-to-r from-slate-700 via-[#0F172A] to-amber-700 dark:from-slate-200 dark:via-[#FEF08A] dark:to-[#FACC15] bg-clip-text text-transparent max-w-2xl text-balance"
          >
            {tagline}
          </motion.p>

          {/* Magnetic Circuit-Node Primary CTA + Outgoing Orthogonal PCB Trace Lead */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="mt-10 relative flex flex-col items-center"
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
                whileHover={{ y: -3, scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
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
                className="sv-circuit-node-btn group relative inline-flex items-center justify-center rounded-2xl p-[2px] overflow-visible shadow-[0_22px_50px_-14px_rgba(15,23,42,0.45)] dark:shadow-[0_22px_55px_-14px_rgba(250,204,21,0.44)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-2"
              >
                <CircuitSolderPad side="left" energized={ctaEnergized} tone="gold" className="z-20" />
                <CircuitSolderPad side="right" energized={ctaEnergized} tone="gold" className="z-20" />

                <span className="relative inline-flex items-center justify-center rounded-2xl p-[2px] overflow-hidden">
                  {/* Pure-CSS GPU-Composited Rotating Luminous Border Beam */}
                  <span
                    aria-hidden="true"
                    className="sv-cta-beam pointer-events-none absolute -inset-[120%] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_245deg,#FACC15_298deg,#34D399_335deg,transparent_360deg)] opacity-95"
                  />

                  {/* Inner Sculpted Button Surface */}
                  <span className="relative min-w-[244px] inline-flex items-center justify-center gap-3 px-10 py-4 rounded-[14px] bg-[#0B1120] group-hover:bg-[#111B33] dark:bg-[#FACC15] dark:group-hover:bg-[#FDE047] text-white dark:text-[#0B1120] font-display font-extrabold text-base sm:text-[17px] tracking-tight transition-colors duration-200 whitespace-nowrap overflow-hidden">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/50 dark:via-white/85 to-transparent"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 skew-x-[-22deg] bg-gradient-to-r from-transparent via-white/25 dark:via-white/50 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-[360%]"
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
