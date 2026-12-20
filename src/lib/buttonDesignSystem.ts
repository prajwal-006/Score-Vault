/**
 * Score Vault — Immutable Locked Button Design System
 *
 * ALL navigation buttons, Page 2 hub track buttons, Exam/Sub-Exam branch buttons,
 * and horizontal section tabs generated from the Master Google Sheet MUST use these
 * exact immutable design tokens so shape, height, padding, typography, lighting,
 * elevation/shadow, and color states never drift across syncs.
 */

export const LOCKED_HUB_BUTTON_CLASS =
  'group relative w-full min-h-[92px] max-h-[108px] h-[96px] overflow-hidden text-left rounded-2xl border border-[var(--sv-border)] dark:border-[#38BDF8]/22 bg-[var(--sv-surface)] dark:bg-[#0F1A33] hover:bg-[#FFFDF9] dark:hover:bg-[#132242] hover:border-[#0F766E] dark:hover:border-[#38BDF8]/65 active:scale-[0.99] px-5 py-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_4px_14px_-4px_rgba(24,30,42,0.09)] dark:shadow-[inset_0_1px_0_rgba(186,230,253,0.08),0_14px_30px_-14px_rgba(0,0,0,0.72)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,1),0_12px_26px_-10px_rgba(15,118,110,0.22)] dark:hover:shadow-[inset_0_1px_0_rgba(186,230,253,0.14),0_18px_38px_-14px_rgba(0,0,0,0.85),0_0_26px_-12px_rgba(56,189,248,0.34)] transition-all duration-150 flex items-center justify-between gap-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#38BDF8]';

export const LOCKED_HUB_ICON_BOX_CLASS =
  'w-11 h-11 rounded-xl bg-gradient-to-br from-[#0F766E] to-[#0D9488] dark:from-[#FACC15] dark:to-amber-400 text-white dark:text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs transition-transform duration-150 group-hover:scale-105';

export const LOCKED_HUB_TITLE_CLASS =
  'font-display text-lg font-extrabold leading-tight tracking-tight text-[var(--sv-ink)] dark:text-white group-hover:text-[#0F766E] dark:group-hover:text-[#FACC15] transition-colors truncate';

export const LOCKED_HUB_SUBTITLE_CLASS =
  'text-xs font-medium leading-snug text-[var(--sv-ink-muted)] truncate';

export const LOCKED_HUB_ARROW_CLASS =
  'w-9 h-9 rounded-xl bg-[#DFF1ED] dark:bg-slate-800/90 group-hover:bg-[#0F766E] dark:group-hover:bg-[#FACC15] text-[#0F766E] group-hover:text-white dark:text-[#FACC15] dark:group-hover:text-[#0F172A] flex items-center justify-center shrink-0 transition-colors duration-150';

export const LOCKED_BRANCH_BUTTON_CLASS =
  'group relative overflow-hidden w-full min-h-[132px] h-full text-left rounded-2xl border border-[var(--sv-border)] dark:border-[#38BDF8]/22 bg-[var(--sv-surface)] dark:bg-[#0F1A33] hover:bg-[#FFFDF9] dark:hover:bg-[#132242] hover:border-[#0F766E] dark:hover:border-[#38BDF8]/65 active:scale-[0.99] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_4px_14px_-4px_rgba(24,30,42,0.09)] dark:shadow-[inset_0_1px_0_rgba(186,230,253,0.08),0_14px_30px_-14px_rgba(0,0,0,0.72)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,1),0_14px_30px_-12px_rgba(15,118,110,0.22)] dark:hover:shadow-[inset_0_1px_0_rgba(186,230,253,0.14),0_18px_38px_-14px_rgba(0,0,0,0.85),0_0_26px_-12px_rgba(56,189,248,0.34)] transition-all duration-150 flex flex-col justify-between gap-3.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#38BDF8]';

export const LOCKED_SECTION_TAB_BASE_CLASS =
  'relative h-11 px-4 rounded-t-xl text-sm font-bold leading-none whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border border-transparent transition-[color,background-color,border-color] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#38BDF8]';

export const LOCKED_SECTION_TAB_ACTIVE_CLASS =
  'text-[#0F766E] dark:text-[#FACC15] bg-[var(--sv-surface)] dark:bg-[#0F1A33] border-[var(--sv-border)] dark:border-[#38BDF8]/30 border-b-transparent';

export const LOCKED_SECTION_TAB_INACTIVE_CLASS =
  'text-[var(--sv-ink-muted)] hover:text-[var(--sv-ink)] dark:hover:text-white hover:bg-[var(--sv-surface-soft)]/70 dark:hover:bg-slate-800/50';

export const LOCKED_SECTION_TAB_INDICATOR_CLASS =
  'pointer-events-none absolute inset-x-0 bottom-0 h-[3px] rounded-t-full bg-[#0F766E] dark:bg-[#FACC15]';

export const LOCKED_ACTION_BUTTON_CLASS =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-gradient-to-r from-[#0F766E] to-[#0D9488] dark:from-[#FACC15] dark:to-[#F59E0B] hover:brightness-105 active:scale-[0.98] text-white dark:text-[#0F172A] text-xs font-extrabold leading-none shadow-xs transition-all duration-150 cursor-pointer whitespace-nowrap disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#FACC15]';

export const LOCKED_SECONDARY_BUTTON_CLASS =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[var(--sv-border)] dark:border-[#38BDF8]/25 bg-[var(--sv-surface)] dark:bg-[#0F1A33] hover:bg-[var(--sv-surface-soft)] dark:hover:bg-[#162442] text-[var(--sv-ink)] dark:text-slate-100 text-xs font-bold leading-none shadow-xs transition-colors duration-150 cursor-pointer whitespace-nowrap disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] dark:focus-visible:ring-[#38BDF8]';
