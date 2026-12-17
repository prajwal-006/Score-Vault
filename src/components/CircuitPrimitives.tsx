import React, { type ButtonHTMLAttributes, type ReactNode } from 'react';
import {
  CIRCUIT_NODES,
  useCircuitSignal,
  type CircuitNodeId,
} from '../lib/circuitGraph';

export type CircuitTone = 'gold' | 'emerald' | 'slate';

export function CircuitSolderPad({
  side,
  energized = false,
  tone = 'gold',
  className = '',
}: {
  side?: 'left' | 'right' | 'top' | 'bottom' | 'inline';
  energized?: boolean;
  tone?: CircuitTone;
  className?: string;
}) {
  const posClass =
    side === 'left'
      ? 'absolute -left-[3px] top-1/2 -translate-y-1/2'
      : side === 'right'
      ? 'absolute -right-[3px] top-1/2 -translate-y-1/2'
      : side === 'top'
      ? 'absolute left-1/2 -top-[3px] -translate-x-1/2'
      : side === 'bottom'
      ? 'absolute left-1/2 -bottom-[3px] -translate-x-1/2'
      : 'relative inline-block shrink-0';

  const toneClass =
    tone === 'emerald'
      ? energized
        ? 'sv-solder-pad-emerald text-emerald-500'
        : 'text-emerald-600/70 dark:text-emerald-400/70'
      : tone === 'slate'
      ? energized
        ? 'sv-solder-pad-energized text-amber-500'
        : 'text-slate-400 dark:text-slate-500'
      : energized
      ? 'sv-solder-pad-energized text-[#EAB308]'
      : 'text-amber-500/80 dark:text-[#FACC15]/80';

  return (
    <span
      aria-hidden="true"
      className={`sv-solder-pad ${posClass} ${toneClass} ${className}`}
    />
  );
}

export type CircuitButtonVariant = 'primary' | 'dark' | 'emerald' | 'secondary' | 'danger' | 'ghost';
export type CircuitButtonSize = 'sm' | 'md' | 'lg';

export interface CircuitButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: CircuitButtonVariant;
  size?: CircuitButtonSize;
  circuitFrom?: CircuitNodeId;
  circuitTo?: CircuitNodeId;
  showPins?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<CircuitButtonVariant, string> = {
  primary:
    'bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] border border-[#CA8A04]/60 shadow-xs',
  dark:
    'bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] border border-slate-700 dark:border-[#CA8A04]/70 shadow-xs',
  emerald:
    'bg-[#059669] hover:bg-[#047857] text-white border border-emerald-400/50 shadow-xs',
  secondary:
    'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0F172A] dark:text-slate-100 border border-slate-300/90 dark:border-slate-700 hover:border-[#EAB308] dark:hover:border-[#FACC15]',
  danger:
    'bg-red-600 hover:bg-red-700 text-white border border-red-400/50 shadow-xs',
  ghost:
    'bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-transparent hover:border-slate-200 dark:hover:border-slate-700',
};

const SIZE_CLASSES: Record<CircuitButtonSize, string> = {
  sm: 'h-9 px-3.5 text-xs',
  md: 'h-10 px-4 text-xs sm:text-sm',
  lg: 'h-11 px-5 text-sm',
};

export function CircuitButton({
  variant = 'primary',
  size = 'md',
  circuitFrom,
  circuitTo,
  showPins = true,
  fullWidth = false,
  className = '',
  disabled,
  onClick,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  children,
  ...rest
}: CircuitButtonProps) {
  const { activeNode, hoveredTarget, pulsingTarget, energizeHover, triggerPulse } =
    useCircuitSignal();

  const isTargetHighlighted = Boolean(
    circuitTo && (hoveredTarget === circuitTo || pulsingTarget === circuitTo)
  );
  const padTone: CircuitTone = variant === 'emerald' ? 'emerald' : 'gold';

  return (
    <button
      type={rest.type ?? 'button'}
      disabled={disabled}
      onMouseEnter={(e) => {
        if (circuitTo && !disabled) {
          energizeHover(circuitTo, circuitFrom ?? activeNode);
        }
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        if (circuitTo) {
          energizeHover(null);
        }
        onMouseLeave?.(e);
      }}
      onFocus={(e) => {
        if (circuitTo && !disabled) {
          energizeHover(circuitTo, circuitFrom ?? activeNode);
        }
        onFocus?.(e);
      }}
      onBlur={(e) => {
        if (circuitTo) {
          energizeHover(null);
        }
        onBlur?.(e);
      }}
      onClick={(e) => {
        if (circuitTo && !disabled) {
          triggerPulse(circuitTo, circuitFrom ?? activeNode);
        }
        onClick?.(e);
      }}
      className={`sv-circuit-node-btn ${
        variant === 'emerald' ? 'sv-circuit-node-btn-emerald' : ''
      } relative inline-flex items-center justify-center gap-2 rounded-xl font-extrabold transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] focus-visible:ring-offset-1 ${
        fullWidth ? 'w-full' : ''
      } ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${
        isTargetHighlighted ? 'sv-circuit-signal-flash' : ''
      } ${className}`}
      {...rest}
    >
      {showPins && <CircuitSolderPad side="left" energized={isTargetHighlighted} tone={padTone} />}
      {children}
      {showPins && <CircuitSolderPad side="right" energized={isTargetHighlighted} tone={padTone} />}
    </button>
  );
}

/** Orthogonal 45°/90° PCB Trace Connector SVG between two flow nodes */
function PcbSegmentConnector({
  active,
  tone = 'gold',
}: {
  active: boolean;
  tone?: 'gold' | 'emerald';
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 16"
      className="w-6 sm:w-8 h-4 shrink-0 overflow-visible"
      preserveAspectRatio="none"
    >
      <path d="M 0 8 L 10 8 L 16 4 L 24 4 L 30 8 L 40 8" className="sv-pcb-trace-base" />
      {active && (
        <path
          d="M 0 8 L 10 8 L 16 4 L 24 4 L 30 8 L 40 8"
          className={tone === 'emerald' ? 'sv-pcb-trace-emerald' : 'sv-pcb-trace-active'}
        />
      )}
    </svg>
  );
}

export interface CircuitFlowStep {
  nodeId: CircuitNodeId;
  label?: string;
  clickable?: boolean;
  onSelect?: () => void;
}

export interface CircuitFlowRailProps {
  title?: string;
  steps: CircuitFlowStep[];
  activeStepId?: CircuitNodeId;
  tone?: 'gold' | 'emerald';
  className?: string;
}

/**
 * Interactive Orthogonal PCB Trace Flow Rail.
 * Shows exact end-to-end flow wiring and lights up live when hovering/clicking any button
 * targeting a step in the circuit.
 */
export function CircuitFlowRail({
  title,
  steps,
  activeStepId,
  tone = 'gold',
  className = '',
}: CircuitFlowRailProps) {
  const { activeNode, hoveredTarget, pulsingTarget, energizeHover, navigateToNode } =
    useCircuitSignal();

  const currentId = activeStepId ?? activeNode;
  const activeIdx = steps.findIndex((s) => s.nodeId === currentId);

  return (
    <nav
      aria-label={title || 'Navigation circuit'}
      className={`rounded-2xl border border-slate-200/85 dark:border-slate-800/90 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md px-3.5 py-2.5 overflow-x-auto scrollbar-thin ${className}`}
    >
      <div className="flex items-center gap-1 min-w-max">
        {title && (
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-2 shrink-0">
            {title}
          </span>
        )}
        {steps.map((step, idx) => {
          const def = CIRCUIT_NODES[step.nodeId];
          const label = step.label || def?.shortLabel || step.nodeId;
          const isCurrent = currentId === step.nodeId;
          const isPassed = activeIdx > idx;
          const isSignalTarget =
            hoveredTarget === step.nodeId || pulsingTarget === step.nodeId;
          const canClick = step.clickable !== false;
          const prevEdgeActive =
            isCurrent ||
            isPassed ||
            hoveredTarget === step.nodeId ||
            pulsingTarget === step.nodeId;

          return (
            <React.Fragment key={step.nodeId}>
              {idx > 0 && (
                <PcbSegmentConnector
                  active={prevEdgeActive}
                  tone={tone}
                />
              )}
              <button
                type="button"
                disabled={!canClick}
                onMouseEnter={() => {
                  if (canClick) energizeHover(step.nodeId, currentId);
                }}
                onMouseLeave={() => energizeHover(null)}
                onFocus={() => {
                  if (canClick) energizeHover(step.nodeId, currentId);
                }}
                onBlur={() => energizeHover(null)}
                onClick={() => {
                  if (!canClick) return;
                  if (step.onSelect) {
                    step.onSelect();
                  } else {
                    navigateToNode(step.nodeId);
                  }
                }}
                className={`relative h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-bold border transition-all whitespace-nowrap shrink-0 ${
                  canClick ? 'cursor-pointer' : 'cursor-default opacity-80'
                } ${
                  isCurrent
                    ? tone === 'emerald'
                      ? 'bg-[#059669] text-white border-emerald-500 shadow-xs'
                      : 'bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] border-[#0F172A] dark:border-[#FACC15] shadow-xs'
                    : isSignalTarget
                    ? 'bg-amber-50 dark:bg-amber-500/15 text-[#0F172A] dark:text-[#FACC15] border-[#EAB308] ring-2 ring-[#FACC15]/40'
                    : isPassed
                    ? 'bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-300/70 dark:border-emerald-500/35 hover:border-emerald-500'
                    : 'bg-slate-50/80 dark:bg-slate-950/60 text-slate-600 dark:text-slate-300 border-slate-200/90 dark:border-slate-800 hover:border-[#FACC15] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                <CircuitSolderPad
                  side="inline"
                  energized={isCurrent || isSignalTarget}
                  tone={isPassed && !isCurrent ? 'emerald' : tone}
                />
                <span>{label}</span>
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </nav>
  );
}

/** Architectural PCB Corner Trace + Solder-Pad Overlay for uniform Cards */
export function CircuitCardCorners({
  energized = false,
  tone = 'gold',
}: {
  energized?: boolean;
  tone?: CircuitTone;
}) {
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 44 20"
        className="pointer-events-none absolute top-0 left-3 w-11 h-5 opacity-75"
      >
        <path
          d="M 0 1 L 24 1 L 32 9 L 42 9"
          className={
            energized
              ? tone === 'emerald'
                ? 'sv-pcb-trace-emerald'
                : 'sv-pcb-trace-active'
              : 'sv-pcb-trace-base'
          }
        />
        <circle
          cx="42"
          cy="9"
          r="2.5"
          className={
            energized
              ? tone === 'emerald'
                ? 'fill-emerald-500'
                : 'fill-[#FACC15]'
              : 'fill-slate-300 dark:fill-slate-700'
          }
        />
      </svg>
      <svg
        aria-hidden="true"
        viewBox="0 0 44 20"
        className="pointer-events-none absolute bottom-0 right-3 w-11 h-5 opacity-75"
      >
        <path
          d="M 44 19 L 20 19 L 12 11 L 2 11"
          className={
            energized
              ? tone === 'emerald'
                ? 'sv-pcb-trace-emerald'
                : 'sv-pcb-trace-active'
              : 'sv-pcb-trace-base'
          }
        />
        <circle
          cx="2"
          cy="11"
          r="2.5"
          className={
            energized
              ? tone === 'emerald'
                ? 'fill-emerald-500'
                : 'fill-[#FACC15]'
              : 'fill-slate-300 dark:fill-slate-700'
          }
        />
      </svg>
    </>
  );
}
