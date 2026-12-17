import { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Check, Flame, Play, RotateCcw, Star, Trophy } from 'lucide-react';
import { getMoverMeta } from '../lib/gamification';
import type { TrackMoverStyle } from '../types/platform';

interface TrackNode {
  stage: number;
  x: number;
  y: number;
  row: number;
}

interface GamifiedJourneyTrackProps {
  trackTitle: string;
  moverStyle: TrackMoverStyle;
  totalLevels: number;
  currentStage: number;
  /** Optional stage to animate FROM (e.g. right after finishing a test: currentStage - 1 -> currentStage) */
  animateFromStage?: number;
  passedStages?: number[];
  completedStages?: number[];
  totalXp?: number;
  streakDays?: number;
  advanceWithoutPassing?: boolean;
  compact?: boolean;
  celebrationLabel?: string;
  onActionCta?: () => void;
  actionCtaLabel?: string;
}

/**
 * Custom crafted SVG artwork for each of the 4 unique ScoreVault track movers.
 * Oriented pointing right (+X) at 0 degrees so tangent rotation matches road direction naturally.
 */
export function TrackMoverSvg({
  style,
  size = 44,
}: {
  style: TrackMoverStyle;
  size?: number;
}) {
  if (style === 'scholar_rocket') {
    return (
      <svg width={size} height={size} viewBox="-26 -20 52 40" fill="none" aria-hidden="true">
        {/* Soft exhaust flame */}
        <path
          d="M-21 0 C-17 -5 -13 -4 -11 0 C-13 4 -17 5 -21 0 Z"
          fill="#F59E0B"
        />
        <path
          d="M-17 0 C-15 -2.5 -12.5 -2 -11 0 C-12.5 2 -15 2.5 -17 0 Z"
          fill="#FEF3C7"
        />
        {/* Fins */}
        <path d="M-11 -6 L-15 -13 L-4 -8 Z" fill="#4F46E5" />
        <path d="M-11 6 L-15 13 L-4 8 Z" fill="#4F46E5" />
        {/* Hull */}
        <path
          d="M-12 -7 C-4 -9 8 -8 20 0 C8 8 -4 9 -12 7 Z"
          fill="#FFFFFF"
          stroke="#1E293B"
          strokeWidth="1.8"
        />
        {/* Nose cone */}
        <path d="M10 -5.2 C14 -3.5 17.5 -1.6 20 0 C17.5 1.6 14 3.5 10 5.2 Z" fill="#0D9488" />
        {/* Porthole */}
        <circle cx="1" cy="0" r="4" fill="#EEF2FF" stroke="#4F46E5" strokeWidth="1.8" />
        <circle cx="2" cy="-1" r="1.2" fill="#FFFFFF" />
      </svg>
    );
  }

  if (style === 'golden_compass') {
    return (
      <svg width={size} height={size} viewBox="-24 -24 48 48" fill="none" aria-hidden="true">
        {/* Outer compass ring */}
        <circle cx="0" cy="0" r="16" fill="#FFFBEB" stroke="#D97706" strokeWidth="2.4" />
        <circle cx="0" cy="0" r="12" fill="#FFFFFF" stroke="#FCD34D" strokeWidth="1.4" />
        {/* Cardinal ticks */}
        <path d="M0 -15 V-12 M0 12 V15 M-15 0 H-12 M12 0 H15" stroke="#B45309" strokeWidth="1.6" />
        {/* Directional needle pointing right */}
        <path d="M13 0 L-2 -5 L1 0 L-2 5 Z" fill="#4F46E5" />
        <path d="M-11 0 L-2 -4 L-4 0 L-2 4 Z" fill="#D97706" />
        {/* Center jewel */}
        <circle cx="0" cy="0" r="3" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1.2" />
      </svg>
    );
  }

  if (style === 'phoenix_glider') {
    return (
      <svg width={size} height={size} viewBox="-26 -20 52 40" fill="none" aria-hidden="true">
        {/* Wind trail ribbon */}
        <path
          d="M-23 -4 C-19 -6 -16 -3 -12 -4 M-22 4 C-18 6 -15 3 -11 4"
          stroke="#14B8A6"
          strokeWidth="2"
          strokeLinecap="round"
        />
        {/* Origami glider wings */}
        <path
          d="M21 0 L-13 -13 L-7 0 L-13 13 Z"
          fill="#FFFFFF"
          stroke="#0284C7"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* Inner fold shadow */}
        <path d="M21 0 L-7 0 L-10 6 Z" fill="#BAE6FD" />
        <path d="M21 0 L-13 -13 L-7 0 Z" fill="#E0F2FE" />
        {/* Center spine */}
        <path d="M21 0 L-7 0" stroke="#0369A1" strokeWidth="1.6" />
      </svg>
    );
  }

  // Default: 'vault_cruiser' — sleek ScoreVault Speed Cruiser
  return (
    <svg width={size} height={size} viewBox="-26 -18 52 36" fill="none" aria-hidden="true">
      {/* Ground shadow */}
      <ellipse cx="0" cy="11" rx="18" ry="3.5" fill="#1E293B" fillOpacity="0.14" />
      {/* Chassis */}
      <path
        d="M-18 6 L-17 -1 C-16 -4 -12 -6 -7 -6 L-2 -12 C1 -14 8 -14 12 -9 L18 -5 C21 -3 22 1 21 5 C20.5 7 18.5 8 16 8 L-15 8 C-17.5 8 -18.5 7 -18 6 Z"
        fill="#4F46E5"
        stroke="#1E1B4B"
        strokeWidth="1.6"
      />
      {/* Gold racing stripe */}
      <path d="M-15 1.5 H19" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
      {/* Cabin glass */}
      <path
        d="M-5 -5.5 L-1 -10.5 C1.5 -11.8 6.5 -11.5 9.5 -8.2 L11.5 -5.5 Z"
        fill="#E0E7FF"
      />
      {/* Headlight */}
      <circle cx="19" cy="-1" r="2" fill="#FEF08A" />
      {/* Wheels */}
      <circle cx="-10" cy="8" r="4.6" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.4" />
      <circle cx="-10" cy="8" r="1.7" fill="#94A3B8" />
      <circle cx="11" cy="8" r="4.6" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.4" />
      <circle cx="11" cy="8" r="1.7" fill="#94A3B8" />
    </svg>
  );
}

/**
 * Generates clean serpentine track coordinates & smooth SVG cubic Bezier path
 * for 5..20 milestones arranged 5 per row.
 */
function buildSerpentineTrack(totalLevels: number) {
  const clamped = Math.max(5, Math.min(20, totalLevels));
  const perRow = 5;
  const rows = Math.ceil(clamped / perRow);

  const leftX = 84;
  const rightX = 776;
  const stepX = (rightX - leftX) / (perRow - 1);
  const topY = 66;
  const rowGap = 104;
  const width = 860;
  const height = topY + (rows - 1) * rowGap + 74;

  const nodes: TrackNode[] = [];
  for (let i = 0; i < clamped; i += 1) {
    const row = Math.floor(i / perRow);
    const colInRow = i % perRow;
    const isReversed = row % 2 === 1;
    const x = isReversed ? rightX - colInRow * stepX : leftX + colInRow * stepX;
    const y = topY + row * rowGap;
    nodes.push({ stage: i + 1, x, y, row });
  }

  let pathD = `M ${nodes[0].x} ${nodes[0].y}`;
  for (let i = 1; i < nodes.length; i += 1) {
    const prev = nodes[i - 1];
    const curr = nodes[i];
    if (prev.row === curr.row) {
      pathD += ` L ${curr.x} ${curr.y}`;
    } else {
      // Smooth wide U-turn arc connecting row end to next row start
      const isRightTurn = prev.row % 2 === 0;
      const bulgeX = isRightTurn ? prev.x + 68 : prev.x - 68;
      pathD += ` C ${bulgeX} ${prev.y}, ${bulgeX} ${curr.y}, ${curr.x} ${curr.y}`;
    }
  }

  return { nodes, pathD, width, height };
}

export function GamifiedJourneyTrack({
  trackTitle,
  moverStyle,
  totalLevels,
  currentStage,
  animateFromStage,
  passedStages = [],
  completedStages = [],
  totalXp,
  streakDays,
  advanceWithoutPassing = true,
  compact = false,
  celebrationLabel,
  onActionCta,
  actionCtaLabel,
}: GamifiedJourneyTrackProps) {
  const safeTotal = Math.max(5, Math.min(20, totalLevels));
  const safeCurrent = Math.max(1, Math.min(safeTotal, currentStage));
  const startStage = Math.max(
    1,
    Math.min(safeTotal, animateFromStage !== undefined ? animateFromStage : safeCurrent)
  );

  const { nodes, pathD, width, height } = useMemo(
    () => buildSerpentineTrack(safeTotal),
    [safeTotal]
  );

  const pathRef = useRef<SVGPathElement | null>(null);
  const [replayNonce, setReplayNonce] = useState(0);
  const [moverPose, setMoverPose] = useState<{ x: number; y: number; angle: number; progressLen: number; totalLen: number }>({
    x: nodes[startStage - 1]?.x ?? 84,
    y: nodes[startStage - 1]?.y ?? 66,
    angle: 0,
    progressLen: 0,
    totalLen: 1,
  });

  const passedSet = useMemo(() => new Set(passedStages), [passedStages]);
  const completedSet = useMemo(() => new Set(completedStages), [completedStages]);
  const moverMeta = getMoverMeta(moverStyle);

  // Measure path length at each stage node and run smooth requestAnimationFrame drive
  useEffect(() => {
    const pathEl = pathRef.current;
    if (!pathEl) return;

    const totalLen = pathEl.getTotalLength();
    if (!Number.isFinite(totalLen) || totalLen <= 0) return;

    // Sample path lengths closest to each node
    const stageLengths: number[] = nodes.map((node, idx) => {
      if (idx === 0) return 0;
      if (idx === nodes.length - 1) return totalLen;
      let bestLen = (idx / (nodes.length - 1)) * totalLen;
      let bestDist = Infinity;
      const samples = 240;
      for (let s = 0; s <= samples; s += 1) {
        const len = (s / samples) * totalLen;
        const pt = pathEl.getPointAtLength(len);
        const dist = (pt.x - node.x) ** 2 + (pt.y - node.y) ** 2;
        if (dist < bestDist) {
          bestDist = dist;
          bestLen = len;
        }
      }
      return bestLen;
    });

    const fromIdx = Math.max(0, Math.min(nodes.length - 1, startStage - 1));
    const toIdx = Math.max(0, Math.min(nodes.length - 1, safeCurrent - 1));
    const fromLen = replayNonce > 0 && fromIdx === toIdx && toIdx > 0
      ? stageLengths[Math.max(0, toIdx - 1)]
      : stageLengths[fromIdx];
    const toLen = stageLengths[toIdx];

    const getPoseAt = (len: number) => {
      const clampedLen = Math.max(0, Math.min(totalLen, len));
      const pt = pathEl.getPointAtLength(clampedLen);
      const ahead = pathEl.getPointAtLength(Math.min(totalLen, clampedLen + 2));
      const behind = pathEl.getPointAtLength(Math.max(0, clampedLen - 2));
      const dx = ahead.x - behind.x;
      const dy = ahead.y - behind.y;
      const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
      // Keep cruiser/rocket gently oriented without flipping upside down on reverse rows
      return { x: pt.x, y: pt.y, angle: rawDeg, progressLen: clampedLen, totalLen };
    };

    if (Math.abs(toLen - fromLen) < 1) {
      setMoverPose(getPoseAt(toLen));
      return;
    }

    let rafId = 0;
    const durationMs = Math.min(1800, Math.max(850, Math.abs(toIdx - fromIdx) * 650));
    const startTs = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      // Ease out cubic for natural vehicle deceleration into checkpoint
      const eased = 1 - Math.pow(1 - t, 3);
      const currentLen = fromLen + (toLen - fromLen) * eased;
      setMoverPose(getPoseAt(currentLen));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [nodes, startStage, safeCurrent, replayNonce]);

  const progressRatio = moverPose.totalLen > 0 ? moverPose.progressLen / moverPose.totalLen : 0;
  const dashOffset = Math.max(0, moverPose.totalLen * (1 - progressRatio));

  return (
    <section
      aria-label="Gamified rank journey track"
      className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-slate-700 rounded-2xl overflow-hidden shadow-xs"
    >
      {/* Header strip */}
      <div
        className={`px-5 ${
          compact ? 'py-3.5' : 'py-4'
        } border-b border-amber-100 dark:border-slate-800 bg-gradient-to-r from-[#FFFBEB] via-white to-[#FEF9C3]/60 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/30 flex flex-wrap items-center justify-between gap-3`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Trophy className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white tracking-tight truncate">
              {trackTitle}
            </h3>
            <span className="font-mono text-xs font-bold text-[#0F172A] dark:text-[#FACC15] bg-[#FEF9C3] dark:bg-slate-800 border border-amber-300 dark:border-amber-700/60 px-2 py-0.5 rounded-md tabular-nums">
              Stage {safeCurrent} / {safeTotal}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
            {celebrationLabel ||
              `${moverMeta.name} · ${
                advanceWithoutPassing
                  ? 'Every completed test moves you forward — pass minimum marks to earn Gold Stars & Bonus XP.'
                  : 'Clear minimum pass marks on each mock test to drive to the next milestone.'
              }`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {typeof totalXp === 'number' && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-amber-200 dark:border-slate-700 text-xs">
              <Award className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FACC15]" />
              <span className="font-mono font-bold text-slate-950 dark:text-white tabular-nums">
                {totalXp.toLocaleString('en-IN')}
              </span>
              <span className="text-slate-500 dark:text-slate-400">XP</span>
            </div>
          )}

          {typeof streakDays === 'number' && streakDays > 0 && (
            <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FEF9C3] dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-xs font-bold text-[#0F172A] dark:text-amber-200">
              <Flame className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FACC15]" />
              <span className="font-mono tabular-nums">{streakDays}d</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setReplayNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
            title="Replay mover animation"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-700 dark:text-[#FACC15]" />
            Replay Drive
          </button>

          {onActionCta && actionCtaLabel && (
            <button
              type="button"
              onClick={onActionCta}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] rounded-lg cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {actionCtaLabel}
            </button>
          )}
        </div>
      </div>

      {/* Winding Game Circuit SVG Canvas */}
      <div className="px-3 sm:px-5 py-4 bg-[#FFFDF7] dark:bg-slate-950 overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[600px] h-auto select-none"
          role="img"
          aria-label={`${trackTitle} showing ${moverMeta.name} at Stage ${safeCurrent} of ${safeTotal}`}
        >
          <defs>
            <linearGradient id="sv-track-active" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0F172A" />
              <stop offset="50%" stopColor="#EAB308" />
              <stop offset="100%" stopColor="#FACC15" />
            </linearGradient>
          </defs>

          {/* Soft circuit base shoulder */}
          <path
            d={pathD}
            fill="none"
            strokeWidth="26"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-[#E2E8F0] dark:stroke-slate-700"
          />

          {/* Road surface */}
          <path
            d={pathD}
            fill="none"
            strokeWidth="18"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-[#F8FAFC] dark:stroke-slate-800"
          />

          {/* Subtle center lane dashes */}
          <path
            d={pathD}
            fill="none"
            strokeWidth="2"
            strokeDasharray="8 10"
            strokeLinecap="round"
            className="stroke-[#CBD5E1] dark:stroke-slate-600"
          />

          {/* Reference path for measurement & animated completed trail */}
          <path
            ref={pathRef}
            d={pathD}
            fill="none"
            stroke="url(#sv-track-active)"
            strokeWidth="10"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={moverPose.totalLen}
            strokeDashoffset={dashOffset}
          />

          {/* Milestone Checkpoints */}
          {nodes.map((node) => {
            const isCurrent = node.stage === safeCurrent;
            const isPassed = passedSet.has(node.stage);
            const isCompleted = completedSet.has(node.stage) || node.stage < safeCurrent;
            const isFinal = node.stage === safeTotal;

            return (
              <g key={node.stage} transform={`translate(${node.x}, ${node.y})`}>
                {/* Current halo ring */}
                {isCurrent && (
                  <circle
                    cx="0"
                    cy="0"
                    r="26"
                    fill="#FACC15"
                    fillOpacity="0.22"
                    stroke="#EAB308"
                    strokeWidth="1.8"
                    strokeDasharray="4 4"
                  />
                )}

                {/* Checkpoint disc */}
                <circle
                  cx="0"
                  cy="0"
                  r={isCurrent ? 19 : 16}
                  fill={
                    isCurrent
                      ? '#0F172A'
                      : isPassed
                      ? '#FEF08A'
                      : isCompleted
                      ? '#D1FAE5'
                      : '#FFFFFF'
                  }
                  stroke={
                    isCurrent
                      ? '#EAB308'
                      : isPassed
                      ? '#CA8A04'
                      : isCompleted
                      ? '#059669'
                      : '#CBD5E1'
                  }
                  strokeWidth={isCurrent ? 2.8 : 2}
                />

                {/* Stage Number or Gold Star / Check */}
                {isPassed && !isCurrent ? (
                  <g transform="translate(-7, -7)">
                    <Star
                      width={14}
                      height={14}
                      fill="#EAB308"
                      stroke="#A16207"
                      strokeWidth={1.6}
                    />
                  </g>
                ) : isCompleted && !isCurrent ? (
                  <g transform="translate(-7, -7)">
                    <Check width={14} height={14} stroke="#047857" strokeWidth={2.8} />
                  </g>
                ) : (
                  <text
                    x="0"
                    y="4.5"
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="700"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill={isCurrent ? '#FACC15' : '#475569'}
                  >
                    {node.stage}
                  </text>
                )}

                {/* Clean stage label beneath node */}
                <text
                  x="0"
                  y="33"
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight={isCurrent || isFinal ? '700' : '600'}
                  className={
                    isCurrent
                      ? 'fill-[#0F172A] dark:fill-[#FACC15]'
                      : isFinal
                      ? 'fill-[#A16207] dark:fill-amber-400'
                      : 'fill-[#64748B] dark:fill-slate-400'
                  }
                >
                  {isFinal ? `Lv.${node.stage} Goal` : `Lv.${node.stage}`}
                </text>
              </g>
            );
          })}

          {/* Animated Moving Token riding smoothly along the track */}
          <g
            transform={`translate(${moverPose.x}, ${moverPose.y - 14})`}
            style={{ filter: 'drop-shadow(0 4px 6px rgba(15, 23, 42, 0.2))' }}
          >
            <g
              transform={
                moverPose.angle > 90 || moverPose.angle < -90
                  ? `scale(-1, 1) rotate(${180 - moverPose.angle})`
                  : `rotate(${moverPose.angle})`
              }
            >
              <g transform="translate(-23, -23)">
                <TrackMoverSvg style={moverStyle} size={46} />
              </g>
            </g>
          </g>
        </svg>
      </div>

      {/* Compact Legend Strip */}
      <div className="px-5 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#FEF08A] border border-[#CA8A04]" />
            Gold Star (Passed Min. Marks)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#D1FAE5] border border-[#059669]" />
            Completed Stage
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-[#0F172A] border border-[#EAB308]" />
            Current Position
          </span>
        </div>
        <span className="font-medium text-slate-500 dark:text-slate-400">
          Mover: <strong className="text-slate-900 dark:text-white">{moverMeta.name}</strong>
        </span>
      </div>
    </section>
  );
}
