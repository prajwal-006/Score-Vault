import { memo } from 'react';

interface AmbientBackdropProps {
  effectiveTheme: 'light' | 'dark';
  isLandingPortal: boolean;
  examActive: boolean;
  lightSweepKey: number;
}

const OBSERVATORY_STARS: ReadonlyArray<{ x: number; y: number; r: number; o: number }> = [
  { x: 112, y: 84, r: 1.4, o: 0.7 },
  { x: 248, y: 152, r: 1.1, o: 0.48 },
  { x: 392, y: 62, r: 1.5, o: 0.62 },
  { x: 528, y: 128, r: 1.0, o: 0.44 },
  { x: 678, y: 48, r: 1.3, o: 0.58 },
  { x: 842, y: 106, r: 1.6, o: 0.72 },
  { x: 984, y: 58, r: 1.1, o: 0.5 },
  { x: 1126, y: 146, r: 1.4, o: 0.66 },
  { x: 1278, y: 74, r: 1.2, o: 0.54 },
  { x: 1364, y: 196, r: 1.5, o: 0.6 },
  { x: 190, y: 274, r: 1.0, o: 0.42 },
  { x: 320, y: 318, r: 1.2, o: 0.46 },
  { x: 1218, y: 312, r: 1.1, o: 0.46 },
  { x: 1320, y: 428, r: 1.3, o: 0.52 },
  { x: 86, y: 468, r: 1.3, o: 0.5 },
  { x: 166, y: 642, r: 1.2, o: 0.44 },
  { x: 1296, y: 688, r: 1.4, o: 0.56 },
  { x: 1084, y: 762, r: 1.0, o: 0.38 },
  { x: 344, y: 794, r: 1.2, o: 0.42 },
  { x: 742, y: 212, r: 1.0, o: 0.38 },
  { x: 588, y: 244, r: 1.1, o: 0.4 },
  { x: 916, y: 256, r: 1.0, o: 0.36 },
];

/**
 * Distinct Dual-World Ambient Backdrop (Identical Animations):
 * - Daylight ("Warm Botanical Sunroom"): Morning sunbeams, terracotta/honey-amber
 *   & botanical-teal compass arcs over a fine linen drafting grid.
 * - Darklight ("Obsidian Sapphire Observatory"): Zenith cyan-sapphire halo,
 *   celestial meridian arcs & static starfield over a dot-matrix grid.
 * Automatically unmounts during active CBT exam sessions.
 */
export const AmbientBackdrop = memo(function AmbientBackdrop({
  effectiveTheme,
  isLandingPortal,
  examActive,
  lightSweepKey,
}: AmbientBackdropProps) {
  if (examActive) {
    return null;
  }

  const isDark = effectiveTheme === 'dark';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden select-none"
    >
      {/* Shared gentle drifting lighting layers — distinct palette per mode in CSS */}
      <div className="absolute inset-0 sv-ambient-stage" />
      <div className="absolute -inset-[6%] sv-ambient-drift" />
      <div className="absolute -inset-[6%] sv-ambient-drift-2" />
      <div
        className={`absolute inset-x-0 -top-[18%] h-[82%] sv-ambient-rays ${
          isLandingPortal ? 'opacity-90' : 'opacity-60'
        }`}
      />
      {/* Soft morphing architectural light-shapes (compositor-only, calm low contrast) */}
      <div
        className={`sv-organic-shape hidden md:block absolute -top-28 -left-24 w-[460px] h-[420px] blur-3xl ${
          isDark
            ? 'bg-gradient-to-br from-sky-500/[0.08] via-indigo-500/[0.05] to-transparent'
            : 'bg-gradient-to-br from-teal-500/[0.09] via-emerald-300/[0.06] to-transparent'
        }`}
      />
      <div
        className={`sv-organic-shape-alt hidden md:block absolute -bottom-32 -right-24 w-[520px] h-[460px] blur-3xl ${
          isDark
            ? 'bg-gradient-to-tl from-indigo-500/[0.09] via-amber-400/[0.04] to-transparent'
            : 'bg-gradient-to-tl from-amber-300/[0.11] via-teal-400/[0.06] to-transparent'
        }`}
      />

      {isDark ? (
        <>
          {/* Darklight: Observatory Meridian Arcs & Static Starlight Field */}
          <svg
            viewBox="0 0 1440 900"
            preserveAspectRatio="xMidYMid slice"
            className="absolute inset-0 w-full h-full opacity-[0.42]"
          >
            <defs>
              <linearGradient id="sv-obs-arc-a" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="transparent" />
                <stop offset="32%" stopColor="#38BDF8" stopOpacity="0.58" />
                <stop offset="68%" stopColor="#FACC15" stopOpacity="0.4" />
                <stop offset="100%" stopColor="transparent" />
              </linearGradient>
              <linearGradient id="sv-obs-arc-b" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="transparent" />
                <stop offset="46%" stopColor="#818CF8" stopOpacity="0.42" />
                <stop offset="82%" stopColor="#38BDF8" stopOpacity="0.24" />
                <stop offset="100%" stopColor="transparent" />
              </linearGradient>
            </defs>
            {/* Horizon celestial arcs */}
            <circle cx="720" cy="1160" r="1020" fill="none" stroke="url(#sv-obs-arc-a)" strokeWidth="1.15" />
            <circle
              cx="720"
              cy="1210"
              r="1160"
              fill="none"
              stroke="url(#sv-obs-arc-b)"
              strokeWidth="1"
              strokeDasharray="5 11"
            />
            {/* Upper observatory azimuth rings */}
            <circle cx="720" cy="-160" r="490" fill="none" stroke="url(#sv-obs-arc-a)" strokeWidth="0.9" opacity="0.55" />
            <circle cx="1290" cy="150" r="260" fill="none" stroke="url(#sv-obs-arc-b)" strokeWidth="0.85" opacity="0.5" />
            <circle cx="140" cy="740" r="300" fill="none" stroke="url(#sv-obs-arc-b)" strokeWidth="0.85" opacity="0.48" />
            {/* Static non-pulsing starfield pinpoints */}
            {OBSERVATORY_STARS.map((star, idx) => (
              <circle
                key={idx}
                cx={star.x}
                cy={star.y}
                r={star.r}
                fill={idx % 4 === 0 ? '#FDE047' : '#BAE6FD'}
                opacity={star.o}
              />
            ))}
          </svg>
          <div className="absolute inset-0 sv-obsidian-grid opacity-65" />
        </>
      ) : (
        <>
          {/* Daylight: Morning Sunroom Prism Beams & Botanical-Terracotta Sundial Arcs */}
          <svg
            viewBox="0 0 1440 900"
            preserveAspectRatio="xMidYMid slice"
            className="absolute inset-0 w-full h-full opacity-[0.46]"
          >
            <defs>
              <linearGradient id="sv-sun-arc-a" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#EA580C" stopOpacity="0.48" />
                <stop offset="48%" stopColor="#D97706" stopOpacity="0.32" />
                <stop offset="100%" stopColor="transparent" />
              </linearGradient>
              <linearGradient id="sv-sun-arc-b" x1="100%" y1="100%" x2="0%" y2="0%">
                <stop offset="0%" stopColor="#0F766E" stopOpacity="0.42" />
                <stop offset="52%" stopColor="#4338CA" stopOpacity="0.22" />
                <stop offset="100%" stopColor="transparent" />
              </linearGradient>
              <linearGradient id="sv-sun-beam" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FDBA74" stopOpacity="0.22" />
                <stop offset="55%" stopColor="#FEF3C7" stopOpacity="0.09" />
                <stop offset="100%" stopColor="transparent" />
              </linearGradient>
            </defs>
            {/* Diagonal morning sunlight shafts */}
            <polygon points="-60,-20 340,-20 860,920 380,920" fill="url(#sv-sun-beam)" />
            <polygon points="180,-20 440,-20 1160,920 840,920" fill="url(#sv-sun-beam)" opacity="0.65" />
            {/* Upper-left sunlit compass/sundial rings */}
            <circle cx="140" cy="40" r="340" fill="none" stroke="url(#sv-sun-arc-a)" strokeWidth="1.15" />
            <circle
              cx="140"
              cy="40"
              r="520"
              fill="none"
              stroke="url(#sv-sun-arc-a)"
              strokeWidth="0.95"
              strokeDasharray="7 11"
            />
            {/* Lower-right botanical teal balancing arcs */}
            <circle cx="1320" cy="860" r="390" fill="none" stroke="url(#sv-sun-arc-b)" strokeWidth="1.15" />
            <circle
              cx="1320"
              cy="860"
              r="600"
              fill="none"
              stroke="url(#sv-sun-arc-b)"
              strokeWidth="0.9"
              strokeDasharray="5 10"
            />
          </svg>
          <div className="absolute inset-0 sv-daylight-grid opacity-75" />
          {lightSweepKey > 0 && (
            <div key={lightSweepKey} className="sv-daylight-sweep-overlay" />
          )}
        </>
      )}
    </div>
  );
});
