import { memo } from 'react';

interface AmbientBackdropProps {
  effectiveTheme: 'light' | 'dark';
  isLandingPortal: boolean;
  examActive: boolean;
  lightSweepKey: number;
}

/**
 * Calm Studio Focus Backdrop:
 * Designed specifically for long study sessions without eye fatigue or visual distraction.
 * - Dark Mode: Matte obsidian base with whisper-soft precision dot grid and two ultra-slow
 *   breathing warm atmospheric pools.
 * - Light Mode: Clean alabaster canvas with subtle architectural hairline grid and a
 *   one-shot gentle daylight sweep only when switching into Light Mode.
 * - Automatically disabled during live exam runner sessions for 100% focus.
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

  void isLandingPortal;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden select-none"
    >
      {/* Calm atmospheric lighting base & ultra-slow breathing focus pools */}
      <div className="absolute inset-0 sv-ambient-stage" />
      <div className="absolute -inset-[4%] sv-ambient-drift" />
      <div className="absolute -inset-[4%] sv-ambient-drift-2" />

      {effectiveTheme === 'dark' ? (
        <div className="absolute inset-0 sv-obsidian-grid opacity-55" />
      ) : (
        <>
          <div className="absolute inset-0 sv-daylight-grid opacity-60" />
          {lightSweepKey > 0 && (
            <div key={lightSweepKey} className="sv-daylight-sweep-overlay" />
          )}
        </>
      )}
    </div>
  );
});
