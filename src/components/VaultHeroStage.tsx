import type { MouseEvent } from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from 'motion/react';
import { ArrowRight, Pencil } from 'lucide-react';

interface VaultHeroStageProps {
  brandName: string;
  tagline: string;
  onExploreExams: () => void;
  onEditHomeSettings?: () => void;
}

/**
 * Grand, modern, softly lit interactive landing hero for SCORE VAULT.
 * Displays ONLY:
 * - Brand Heading ("SCORE VAULT")
 * - One catchy, magnetic tagline (zero exam names, zero filler text)
 * - One primary "Explore Exams" action button
 *
 * Uses compositor-only animations (transform & opacity) + spring-smoothed
 * cursor spotlight so motion stays buttery-smooth at 60fps.
 */
export function VaultHeroStage({
  brandName,
  tagline,
  onExploreExams,
  onEditHomeSettings,
}: VaultHeroStageProps) {
  const mouseX = useMotionValue(50);
  const mouseY = useMotionValue(42);
  const smoothX = useSpring(mouseX, { stiffness: 120, damping: 24, mass: 0.4 });
  const smoothY = useSpring(mouseY, { stiffness: 120, damping: 24, mass: 0.4 });

  const spotlightLight = useMotionTemplate`radial-gradient(520px circle at ${smoothX}% ${smoothY}%, rgba(250, 204, 21, 0.22), rgba(16, 185, 129, 0.08) 42%, transparent 74%)`;
  const spotlightDark = useMotionTemplate`radial-gradient(560px circle at ${smoothX}% ${smoothY}%, rgba(250, 204, 21, 0.18), rgba(56, 189, 248, 0.09) 45%, transparent 75%)`;

  const handlePointerMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100;
    mouseX.set(xPct);
    mouseY.set(yPct);
  };

  const handlePointerLeave = () => {
    mouseX.set(50);
    mouseY.set(42);
  };

  return (
    <div
      key="screen-portal"
      className="relative w-full max-w-5xl mx-auto min-h-[calc(100vh-9.5rem)] flex flex-col items-center justify-center py-4 sm:py-6"
    >
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        className="relative w-full rounded-[2.75rem] bg-gradient-to-b from-[#FFFDF7] via-[#FFFFFF] to-[#F2F6F8] dark:from-[#070C17] dark:via-[#0D1526] dark:to-[#070C16] border border-slate-200/85 dark:border-white/10 overflow-hidden shadow-[0_38px_100px_-34px_rgba(15,23,42,0.22)] dark:shadow-[0_42px_120px_-32px_rgba(0,0,0,0.85)]"
      >
        {/* Top & Bottom Specular Rim Lines */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/80 dark:via-[#FACC15]/70 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-20 bottom-0 h-px bg-gradient-to-r from-transparent via-emerald-400/40 dark:via-sky-400/35 to-transparent"
        />

        {/* Architectural Micro-Dot Lattice with Radial Vignette Mask */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.34] dark:opacity-[0.18] bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:26px_26px] [mask-image:radial-gradient(ellipse_68%_64%_at_50%_48%,#000_25%,transparent_100%)]"
        />

        {/* Interactive Cursor-Tracking Volumetric Spotlight (Light & Dark) */}
        <motion.div
          aria-hidden="true"
          style={{ background: spotlightLight }}
          className="pointer-events-none absolute inset-0 dark:hidden"
        />
        <motion.div
          aria-hidden="true"
          style={{ background: spotlightDark }}
          className="pointer-events-none absolute inset-0 hidden dark:block"
        />

        {/* Drifting Organic Aurora Lighting Clouds */}
        <motion.div
          aria-hidden="true"
          animate={{
            x: [-24, 28, -24],
            y: [-14, 16, -14],
            scale: [1, 1.09, 1],
            opacity: [0.46, 0.72, 0.46],
          }}
          transition={{ duration: 12, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 h-96 w-[44rem] rounded-full bg-gradient-to-r from-amber-300/45 via-yellow-200/40 to-orange-200/35 dark:from-amber-400/18 dark:via-[#FACC15]/14 dark:to-amber-500/10 blur-[110px]"
        />
        <motion.div
          aria-hidden="true"
          animate={{
            x: [22, -26, 22],
            y: [12, -18, 12],
            scale: [1.05, 0.96, 1.05],
            opacity: [0.34, 0.56, 0.34],
          }}
          transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute -bottom-36 -left-16 h-80 w-[28rem] rounded-full bg-emerald-300/35 dark:bg-emerald-500/14 blur-[115px]"
        />
        <motion.div
          aria-hidden="true"
          animate={{
            x: [-18, 22, -18],
            y: [-16, 14, -16],
            scale: [0.98, 1.08, 0.98],
            opacity: [0.3, 0.52, 0.3],
          }}
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none absolute -bottom-28 -right-12 h-80 w-[26rem] rounded-full bg-sky-300/35 dark:bg-sky-500/14 blur-[115px]"
        />

        {/* Precision Rotating Concentric Vault Halo Rings */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
        >
          {/* Outer Orbital Vault Ring */}
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 48, repeat: Infinity, ease: 'linear' }}
            className="absolute w-[340px] h-[340px] sm:w-[540px] sm:h-[540px] rounded-full border border-slate-900/[0.05] dark:border-white/[0.06]"
          >
            <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#FACC15] shadow-[0_0_18px_4px_rgba(250,204,21,0.75)]" />
            <span className="absolute bottom-8 right-12 w-2 h-2 rounded-full bg-emerald-400/90 shadow-[0_0_14px_3px_rgba(16,185,129,0.65)]" />
          </motion.div>

          {/* Middle Counter-Rotating Precision Ring */}
          <motion.div
            animate={{ rotate: -360 }}
            transition={{ duration: 34, repeat: Infinity, ease: 'linear' }}
            className="absolute w-[240px] h-[240px] sm:w-[390px] sm:h-[390px] rounded-full border border-dashed border-amber-500/20 dark:border-[#FACC15]/15"
          >
            <span className="absolute top-1/2 -left-1 -translate-y-1/2 w-2 h-2 rounded-full bg-sky-400/85 shadow-[0_0_12px_3px_rgba(56,189,248,0.65)]" />
          </motion.div>

          {/* Inner Breathing Luminous Halo */}
          <motion.div
            animate={{ scale: [0.95, 1.05, 0.95], opacity: [0.45, 0.78, 0.45] }}
            transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute w-[170px] h-[170px] sm:w-[250px] sm:h-[250px] rounded-full bg-gradient-to-tr from-amber-300/20 via-transparent to-emerald-300/15 dark:from-[#FACC15]/12 dark:via-transparent dark:to-sky-400/10 blur-xl"
          />
        </div>

        {/* Sculpted Floating Glassmorphic Prism Accents (Perimeter Only) */}
        <motion.div
          aria-hidden="true"
          animate={{ y: [-9, 9, -9], rotate: [12, 20, 12] }}
          transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none hidden sm:block absolute top-14 left-12 w-12 h-12 rounded-2xl bg-white/55 dark:bg-white/[0.04] backdrop-blur-md border border-white/80 dark:border-white/10 shadow-[0_12px_30px_-10px_rgba(15,23,42,0.12)]"
        />
        <motion.div
          aria-hidden="true"
          animate={{ y: [10, -10, 10], rotate: [-14, -6, -14] }}
          transition={{ duration: 9.5, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none hidden sm:block absolute bottom-16 right-14 w-14 h-14 rounded-[1.25rem] bg-gradient-to-br from-amber-200/45 to-white/40 dark:from-[#FACC15]/10 dark:to-white/[0.02] backdrop-blur-md border border-amber-300/45 dark:border-[#FACC15]/20 shadow-[0_14px_34px_-12px_rgba(234,179,8,0.22)]"
        />
        <motion.div
          aria-hidden="true"
          animate={{ y: [-7, 7, -7], rotate: [45, 53, 45] }}
          transition={{ duration: 7.5, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none hidden md:block absolute bottom-20 left-20 w-7 h-7 rounded-lg bg-emerald-300/35 dark:bg-emerald-400/12 backdrop-blur-sm border border-emerald-400/40 dark:border-emerald-400/25"
        />
        <motion.div
          aria-hidden="true"
          animate={{ y: [8, -8, 8], rotate: [45, 36, 45] }}
          transition={{ duration: 8.8, repeat: Infinity, ease: 'easeInOut' }}
          className="pointer-events-none hidden md:block absolute top-20 right-20 w-8 h-8 rounded-lg bg-sky-300/30 dark:bg-sky-400/12 backdrop-blur-sm border border-sky-400/35 dark:border-sky-400/20"
        />

        {/* Admin Quick Edit Trigger */}
        {onEditHomeSettings && (
          <button
            type="button"
            onClick={onEditHomeSettings}
            className="absolute top-5 right-5 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-900/75 backdrop-blur-md hover:bg-white dark:hover:bg-slate-800 border border-slate-200/80 dark:border-white/10 text-[11px] font-semibold text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
          >
            <Pencil className="w-3 h-3 text-amber-600 dark:text-[#FACC15]" />
            Edit
          </button>
        )}

        {/* Center Stage: Brand Name + Catchy Tagline + Magnetic Explore Exams CTA */}
        <div className="relative z-10 px-6 sm:px-16 py-28 sm:py-36 lg:py-40 text-center flex flex-col items-center">
          {/* Monumental Brand Wordmark */}
          <motion.h1
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.65, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
            className="font-display text-5xl sm:text-7xl lg:text-[5.75rem] font-black tracking-[-0.04em] bg-gradient-to-b from-[#090E1A] via-[#1E293B] to-[#334155] dark:from-[#FFFFFF] dark:via-[#FEF9C3] dark:to-[#CBD5E1] bg-clip-text text-transparent leading-[1.02] select-none drop-shadow-[0_2px_18px_rgba(250,204,21,0.12)]"
          >
            {brandName}
          </motion.h1>

          {/* Animated Luminous Horizon Divider */}
          <motion.div
            aria-hidden="true"
            initial={{ scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{ duration: 0.7, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="mt-6 mb-5 h-[2px] w-28 sm:w-36 rounded-full bg-gradient-to-r from-transparent via-amber-400 dark:via-[#FACC15] to-transparent origin-center"
          />

          {/* Single Catchy, Magnetic Tagline */}
          <motion.p
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="font-display text-xl sm:text-2xl lg:text-[1.7rem] font-bold tracking-[-0.02em] bg-gradient-to-r from-slate-700 via-[#0F172A] to-amber-700 dark:from-slate-200 dark:via-[#FEF08A] dark:to-[#FACC15] bg-clip-text text-transparent max-w-2xl text-balance"
          >
            {tagline}
          </motion.p>

          {/* Magnetic Animated-Border Primary CTA */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.32, ease: [0.16, 1, 0.3, 1] }}
            className="mt-10"
          >
            <motion.button
              type="button"
              whileHover={{ y: -3, scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              onClick={onExploreExams}
              className="group relative inline-flex items-center justify-center rounded-2xl p-[2px] overflow-hidden shadow-[0_22px_50px_-14px_rgba(15,23,42,0.45)] dark:shadow-[0_22px_55px_-14px_rgba(250,204,21,0.42)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-2"
            >
              {/* Rotating Luminous Border Beam */}
              <motion.span
                aria-hidden="true"
                animate={{ rotate: 360 }}
                transition={{ duration: 4.5, repeat: Infinity, ease: 'linear' }}
                className="pointer-events-none absolute -inset-[120%] bg-[conic-gradient(from_0deg,transparent_0deg,transparent_250deg,#FACC15_300deg,#34D399_335deg,transparent_360deg)] opacity-90"
              />

              {/* Inner Sculpted Button Surface */}
              <span className="relative min-w-[244px] inline-flex items-center justify-center gap-3 px-10 py-4 rounded-[14px] bg-[#0B1120] group-hover:bg-[#111B33] dark:bg-[#FACC15] dark:group-hover:bg-[#FDE047] text-white dark:text-[#0B1120] font-display font-extrabold text-base sm:text-[17px] tracking-tight transition-colors duration-200 whitespace-nowrap overflow-hidden">
                {/* Glossy Top Specular Sheen */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white/45 dark:via-white/80 to-transparent"
                />
                {/* Sweeping Light Glint on Hover */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 skew-x-[-22deg] bg-gradient-to-r from-transparent via-white/20 dark:via-white/45 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-[360%]"
                />
                <span className="relative z-10">Explore Exams</span>
                <ArrowRight className="relative z-10 w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1.5" />
              </span>
            </motion.button>
          </motion.div>
        </div>
      </motion.div>
    </div>
  );
}
