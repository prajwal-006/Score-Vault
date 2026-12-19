/**
 * Score Vault — Immutable Locked Button Design System
 *
 * ALL navigation buttons, Page 2 hub track buttons, Exam/Sub-Exam branch buttons,
 * and horizontal section tabs generated from the Master Google Sheet MUST use these
 * exact immutable design tokens so shape, height, padding, typography, lighting,
 * elevation/shadow, and color states never drift across syncs.
 */

export const LOCKED_HUB_BUTTON_CLASS =
  'group relative w-full min-h-[88px] max-h-[104px] h-[96px] overflow-hidden text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/90 hover:border-[#0F172A] dark:hover:border-[#FACC15] active:bg-slate-100 dark:active:bg-slate-800 px-5 py-4 shadow-sm hover:shadow-md transition-[background-color,border-color,box-shadow] duration-150 flex items-center justify-between gap-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]';

export const LOCKED_HUB_ICON_BOX_CLASS =
  'w-12 h-12 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-[#FACC15] dark:text-[#0F172A] flex items-center justify-center shrink-0 shadow-xs';

export const LOCKED_HUB_TITLE_CLASS =
  'font-display text-lg font-extrabold leading-tight tracking-tight text-[#0F172A] dark:text-white truncate';

export const LOCKED_HUB_SUBTITLE_CLASS =
  'text-xs font-medium leading-snug text-slate-500 dark:text-slate-400 truncate';

export const LOCKED_HUB_ARROW_CLASS =
  'w-9 h-9 rounded-xl bg-[#FEF9C3] dark:bg-slate-800 group-hover:bg-[#FACC15] text-[#0F172A] dark:text-[#FACC15] dark:group-hover:text-[#0F172A] flex items-center justify-center shrink-0 transition-colors duration-150';

export const LOCKED_BRANCH_BUTTON_CLASS =
  'group w-full min-h-[124px] max-h-[156px] text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/90 hover:border-[#0F172A] dark:hover:border-[#FACC15] active:bg-slate-100 dark:active:bg-slate-800 p-5 shadow-sm hover:shadow-md transition-[background-color,border-color,box-shadow] duration-150 flex flex-col justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]';

export const LOCKED_SECTION_TAB_BASE_CLASS =
  'relative h-11 px-4 rounded-t-xl text-sm font-bold leading-none whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border border-transparent transition-[color,background-color,border-color] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]';

export const LOCKED_SECTION_TAB_ACTIVE_CLASS =
  'text-[#0F172A] dark:text-[#FACC15] bg-amber-50/70 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700/80 border-b-transparent';

export const LOCKED_SECTION_TAB_INACTIVE_CLASS =
  'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-slate-800/40';

export const LOCKED_SECTION_TAB_INDICATOR_CLASS =
  'pointer-events-none absolute inset-x-0 bottom-0 h-[3px] rounded-t-full bg-[#0F172A] dark:bg-[#FACC15]';

export const LOCKED_ACTION_BUTTON_CLASS =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] active:bg-[#CA8A04] text-[#0F172A] text-xs font-extrabold leading-none shadow-xs transition-colors duration-150 cursor-pointer whitespace-nowrap disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A] dark:focus-visible:ring-[#FACC15]';

export const LOCKED_SECONDARY_BUTTON_CLASS =
  'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0F172A] dark:text-slate-100 text-xs font-bold leading-none shadow-xs transition-colors duration-150 cursor-pointer whitespace-nowrap disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]';
