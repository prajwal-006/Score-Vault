import { memo } from 'react';

interface AmbientBackdropProps {
  effectiveTheme: 'light' | 'dark';
  isLandingPortal: boolean;
  examActive: boolean;
  lightSweepKey: number;
}

/**
 * Dual-Theme Architectural Backdrop:
 * - Dark Mode ("Obsidian Vault & Precision Telemetry"):
 *   Deep #090C14 obsidian base, 24px coordinate dot grid, slow-drifting low-opacity
 *   emerald / cyan / indigo geometric vault rings & luminous orbs.
 * - Light Mode ("Daylight Studio & Tactile Prism"):
 *   Crisp #F7F9FC alabaster canvas, architectural hairline grid, translucent glass/prism
 *   geometric planes, warm-sky & mint ambient gradients, and diagonal sunlight-sweep
 *   shimmer triggered cleanly whenever toggling into Light Mode.
 * - Automatically paused & dimmed during live exam runner sessions for zero distraction.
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

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden select-none"
    >
      {/* Theme-specific base gradients & architectural grid */}
      <div className="absolute inset-0 sv-ambient-stage" />
      <div className="absolute -inset-[6%] sv-ambient-drift" />
      <div className="absolute -inset-[6%] sv-ambient-drift-2" />

      {effectiveTheme === 'dark' ? (
        <>
          {/* Obsidian Vault 24px Precision Coordinate Dot Grid */}
          <div className="absolute inset-0 sv-obsidian-grid" />

          {/* Slow-Drifting Low-Opacity Geometric Vault Rings (Emerald / Cyan / Indigo) */}
          <div className="sv-orbit-cw absolute -top-28 -right-28 w-[420px] h-[420px] rounded-full border border-emerald-400/[0.08]" />
          <div className="sv-orbit-ccw absolute -top-16 -right-16 w-[310px] h-[310px] rounded-full border border-dashed border-cyan-400/[0.09]" />
          <div className="sv-orbit-ccw absolute -bottom-36 -left-32 w-[460px] h-[460px] rounded-full border border-indigo-400/[0.08]" />

          {/* Ambient Vault Orbs */}
          <div className="sv-float-c absolute top-[14%] left-[8%] w-56 h-56 rounded-full bg-[radial-gradient(circle,rgba(16,185,129,0.14)_0%,rgba(16,185,129,0.03)_50%,transparent_72%)]" />
          <div className="sv-float-b absolute top-[20%] right-[6%] w-56 h-56 rounded-full bg-[radial-gradient(circle,rgba(34,211,238,0.13)_0%,rgba(99,102,241,0.04)_52%,transparent_74%)]" />
          <div className="sv-float-a absolute bottom-[12%] left-[12%] w-60 h-60 rounded-full bg-[radial-gradient(circle,rgba(99,102,241,0.12)_0%,transparent_72%)]" />

          {isLandingPortal && (
            <>
              <div className="absolute -inset-[10%] sv-ambient-rays" />
              <div className="sv-float-a hidden md:block absolute top-[24%] left-[10%] w-16 h-16 rounded-2xl rotate-12 border border-emerald-400/20 bg-gradient-to-br from-emerald-400/10 to-transparent" />
              <div className="sv-float-b hidden md:block absolute bottom-[22%] right-[11%] w-18 h-18 rounded-full border border-cyan-400/20 bg-gradient-to-tr from-cyan-400/10 to-transparent" />
              <span
                className="sv-mote-rise absolute bottom-[18%] left-[18%] w-1.5 h-1.5 rounded-full bg-emerald-400/80 shadow-[0_0_12px_3px_rgba(16,185,129,0.5)]"
                style={{ animationDelay: '0s', animationDuration: '12s' }}
              />
              <span
                className="sv-mote-rise absolute bottom-[26%] right-[18%] w-1.5 h-1.5 rounded-full bg-cyan-400/80 shadow-[0_0_12px_3px_rgba(34,211,238,0.5)]"
                style={{ animationDelay: '3.2s', animationDuration: '14s' }}
              />
              <span
                className="sv-mote-rise absolute bottom-[14%] left-[46%] w-1.5 h-1.5 rounded-full bg-indigo-400/80 shadow-[0_0_12px_3px_rgba(99,102,241,0.5)]"
                style={{ animationDelay: '6.1s', animationDuration: '13s' }}
              />
            </>
          )}
        </>
      ) : (
        <>
          {/* Daylight Studio Architectural Hairline Grid */}
          <div className="absolute inset-0 sv-daylight-grid" />

          {/* Translucent Glass / Prism Geometric Planes */}
          <div className="sv-float-a hidden md:block absolute top-[12%] right-[9%] w-40 h-40 rounded-3xl rotate-12 border border-white/80 bg-gradient-to-br from-sky-200/35 via-white/45 to-emerald-100/25 shadow-[0_18px_40px_-22px_rgba(15,23,42,0.12)] backdrop-blur-[2px]" />
          <div className="sv-float-b hidden md:block absolute bottom-[14%] left-[7%] w-36 h-36 rounded-3xl -rotate-12 border border-white/80 bg-gradient-to-tr from-emerald-200/30 via-white/45 to-sky-100/25 shadow-[0_18px_40px_-22px_rgba(15,23,42,0.10)] backdrop-blur-[2px]" />
          <div className="sv-float-c absolute top-[32%] left-[4%] w-56 h-56 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.12)_0%,transparent_72%)]" />
          <div className="sv-float-c absolute bottom-[18%] right-[6%] w-60 h-60 rounded-full bg-[radial-gradient(circle,rgba(16,185,129,0.11)_0%,transparent_72%)]" />

          {isLandingPortal && (
            <>
              <div className="absolute -inset-[10%] sv-ambient-rays" />
              <div className="sv-float-a hidden lg:block absolute top-[26%] left-[15%] w-14 h-14 rounded-2xl rotate-45 border border-sky-300/45 bg-white/55 shadow-sm" />
              <div className="sv-float-b hidden lg:block absolute bottom-[26%] right-[16%] w-16 h-16 rounded-full border border-emerald-300/45 bg-white/50 shadow-sm" />
            </>
          )}

          {/* One-Shot Diagonal Sunlight-Sweep Shimmer when Toggling into Light Mode */}
          {lightSweepKey > 0 && (
            <div key={lightSweepKey} className="sv-daylight-sweep-overlay" />
          )}
        </>
      )}
    </div>
  );
});
