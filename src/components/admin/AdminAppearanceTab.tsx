import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Flame,
  LayoutTemplate,
  Megaphone,
  Mic,
  Save,
  Sliders,
} from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../data/seedPlatform';
import { saveSiteSettings } from '../../lib/platformService';
import type { MockTest, SiteSettings, UpscTreeNode } from '../../types/platform';

interface AdminAppearanceTabProps {
  siteSettings: SiteSettings;
  tests: MockTest[];
  upscNodes?: UpscTreeNode[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const DEFAULT_DAILY_QUIZ_TITLE = "Take Today's Daily Quiz";
const DEFAULT_DAILY_QUIZ_SUBTITLE =
  '5 quick exam-grade questions to keep your daily preparation sharp.';

export function AdminAppearanceTab({
  siteSettings,
  tests,
  upscNodes = [],
  onNotify,
}: AdminAppearanceTabProps) {
  const buildFormState = (s: SiteSettings) => ({
    siteTitle: s.siteTitle || DEFAULT_SITE_SETTINGS.siteTitle,
    domain: s.domain || DEFAULT_SITE_SETTINGS.domain || 'scorevault.in',
    heroKicker:
      s.heroKicker ?? DEFAULT_SITE_SETTINGS.heroKicker ?? 'Guided Coaching for All Competitive Exams',
    heroHeadline: s.heroHeadline || DEFAULT_SITE_SETTINGS.heroHeadline,
    heroSubtitle: s.heroSubtitle || DEFAULT_SITE_SETTINGS.heroSubtitle,
    heroCtaLabel: s.heroCtaLabel ?? DEFAULT_SITE_SETTINGS.heroCtaLabel ?? 'Explore Exams',
    heroCtaNote:
      s.heroCtaNote ??
      DEFAULT_SITE_SETTINGS.heroCtaNote ??
      'Step inside to browse exams, sections, and tests',
    footerDisclaimer:
      s.footerDisclaimer ??
      DEFAULT_SITE_SETTINGS.footerDisclaimer ??
      'Independent UPSC CBT exam preparation & mock test platform. Not affiliated with UPSC or any government body.',
    supportEmail: s.supportEmail ?? DEFAULT_SITE_SETTINGS.supportEmail ?? 'support@scorevault.in',
    supportPhone: s.supportPhone ?? DEFAULT_SITE_SETTINGS.supportPhone ?? '+91 98765 43210',
    supportHours:
      s.supportHours ?? DEFAULT_SITE_SETTINGS.supportHours ?? 'Mon–Sat, 9:00 AM – 8:00 PM IST',
    announcementText: s.announcementText,
    showAnnouncement: s.showAnnouncement,
    freeTrialLimit: s.freeTrialLimit,
    maintenanceMode: s.maintenanceMode,
    dailyQuizEnabled: s.dailyQuizEnabled !== false,
    dailyQuizTestId: s.dailyQuizTestId || '',
    dailyQuizTitle: s.dailyQuizTitle || DEFAULT_DAILY_QUIZ_TITLE,
    dailyQuizSubtitle: s.dailyQuizSubtitle || DEFAULT_DAILY_QUIZ_SUBTITLE,
    calendarEnabled: s.calendarEnabled !== false,
    passesEnabled: s.passesEnabled !== false,
    voiceInputEnabled: s.voiceInputEnabled !== false,
    requireMicPrePrompt: s.requireMicPrePrompt !== false,
  });

  const [form, setForm] = useState(() => buildFormState(siteSettings));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(buildFormState(siteSettings));
  }, [siteSettings]);

  const examTreeTestOptions = useMemo(() => {
    const byId = new Map(upscNodes.map((n) => [n.id, n]));
    const buildPath = (node: UpscTreeNode): string => {
      const parts: string[] = [];
      let cursor = byId.get(node.parentId);
      let guard = 0;
      while (cursor && cursor.nodeType !== 'board' && guard < 4) {
        parts.unshift(cursor.shortCode || cursor.title);
        cursor = byId.get(cursor.parentId);
        guard += 1;
      }
      return parts.join(' → ');
    };

    return upscNodes
      .filter((n) => n.nodeType === 'test')
      .sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title)
      )
      .map((node) => {
        const prefix = buildPath(node);
        const qCount = node.questions?.length ?? 0;
        const duration = node.durationMinutes ?? 15;
        return {
          id: node.id,
          label: `${prefix ? `${prefix} → ` : ''}${node.title} (${qCount} Qs · ${duration}m)`,
        };
      });
  }, [upscNodes]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.siteTitle.trim().length < 2) {
      onNotify('Website name must be at least 2 characters.', 'error');
      return;
    }
    if (form.heroHeadline.trim().length < 5) {
      onNotify('Hero headline must be at least 5 characters.', 'error');
      return;
    }
    if (form.heroSubtitle.trim().length < 10) {
      onNotify('Hero description must be at least 10 characters.', 'error');
      return;
    }
    setSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        ...form,
        dailyQuizTitle: form.dailyQuizTitle.trim() || DEFAULT_DAILY_QUIZ_TITLE,
        dailyQuizSubtitle: form.dailyQuizSubtitle.trim().slice(0, 180),
      });
      onNotify('Website text, hero, footer, and feature switches saved live!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save website settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const renderToggle = (
    checked: boolean,
    label: string,
    onToggle: () => void,
    amberTrack = false
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked
          ? amberTrack
            ? 'bg-[#D97706]'
            : 'bg-[#0F172A] dark:bg-[#FACC15]'
          : 'bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
          checked
            ? amberTrack
              ? 'translate-x-6 bg-white'
              : 'translate-x-6 bg-[#FACC15] dark:bg-[#0F172A]'
            : 'translate-x-1 bg-white'
        }`}
      />
    </button>
  );

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Site Look, Copy &amp; Live Features
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Edit your homepage hero, footer text, contact details, Daily Quiz, and turn platform
          modules on or off live for all users.
        </p>
      </div>

      {/* Live Announcement Bar Preview */}
      {form.showAnnouncement && form.announcementText.trim() && (
        <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800">
          <div className="bg-slate-100 dark:bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Live Top Notice Bar Preview
          </div>
          <div className="bg-[#0F172A] text-slate-100 px-4 py-2.5 text-xs flex items-center gap-2">
            <Megaphone className="w-3.5 h-3.5 text-[#FACC15] shrink-0" />
            <span>{form.announcementText}</span>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6"
      >
        {/* 1. First Page Hero & Branding */}
        <div className="space-y-4">
          <div className="flex items-start gap-2.5">
            <LayoutTemplate className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Homepage Hero &amp; Website Identity
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Updates the live header, home banner text, primary button, and default free test
                limit immediately.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Website Name
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={form.siteTitle}
                onChange={(e) => setForm({ ...form, siteTitle: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Website Domain
              </label>
              <input
                type="text"
                maxLength={100}
                value={form.domain}
                onChange={(e) => setForm({ ...form, domain: e.target.value })}
                placeholder="scorevault.in"
                className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Free Tests Before Pass
              </label>
              <input
                type="number"
                min={0}
                max={50}
                value={form.freeTrialLimit}
                onChange={(e) => setForm({ ...form, freeTrialLimit: Number(e.target.value) })}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Top Motto Line (Gold Kicker Above Headline)
            </label>
            <input
              type="text"
              maxLength={100}
              value={form.heroKicker}
              onChange={(e) => setForm({ ...form, heroKicker: e.target.value })}
              placeholder="Guided Coaching for All Competitive Exams"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Main Hero Headline (add a period to highlight the second part in gold)
            </label>
            <input
              type="text"
              required
              maxLength={160}
              value={form.heroHeadline}
              onChange={(e) => setForm({ ...form, heroHeadline: e.target.value })}
              placeholder="Prepare with Purpose. Rise with Clarity."
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Hero Supporting Description
            </label>
            <textarea
              rows={2}
              required
              maxLength={400}
              value={form.heroSubtitle}
              onChange={(e) => setForm({ ...form, heroSubtitle: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Primary Hero Button Text
              </label>
              <input
                type="text"
                maxLength={48}
                value={form.heroCtaLabel}
                onChange={(e) => setForm({ ...form, heroCtaLabel: e.target.value })}
                placeholder="Explore Exams"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Short Note Beside Primary Button
              </label>
              <input
                type="text"
                maxLength={140}
                value={form.heroCtaNote}
                onChange={(e) => setForm({ ...form, heroCtaNote: e.target.value })}
                placeholder="Step inside to browse exams, sections, and tests"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>
        </div>

        {/* 2. First Page Daily Quiz Controls */}
        <div className="rounded-xl border border-[#EAB308]/35 bg-[#FEFCE8]/60 dark:bg-slate-950/70 dark:border-[#FACC15]/25 p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <Flame className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Daily Quiz on First Page
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Appears neatly below Explore Exams. Turn it on or off, change its wording, or pick
                  any test from your Exam Tree.
                </p>
              </div>
            </div>
            {renderToggle(form.dailyQuizEnabled, 'Show Daily Quiz on First Page', () =>
              setForm({ ...form, dailyQuizEnabled: !form.dailyQuizEnabled })
            )}
          </div>

          <div
            className={`space-y-4 transition-opacity ${
              form.dailyQuizEnabled ? 'opacity-100' : 'opacity-50 pointer-events-none'
            }`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Daily Quiz Heading
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={form.dailyQuizTitle}
                  onChange={(e) => setForm({ ...form, dailyQuizTitle: e.target.value })}
                  placeholder={DEFAULT_DAILY_QUIZ_TITLE}
                  className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Which Test Opens When Students Click It
                </label>
                <select
                  value={form.dailyQuizTestId}
                  onChange={(e) => setForm({ ...form, dailyQuizTestId: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
                >
                  <option value="">Auto-pick 5-Question Daily Quiz</option>
                  {examTreeTestOptions.length > 0 && (
                    <optgroup label="Tests from Your Exam Tree">
                      {examTreeTestOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {tests.length > 0 && (
                    <optgroup label="Other Saved Tests">
                      {tests.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.questionCount} Qs{t.isDailyDose ? ' · Daily Dose' : ''})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Short 1-Line Note Under the Heading
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {form.dailyQuizSubtitle.length}/180
                </span>
              </div>
              <input
                type="text"
                maxLength={180}
                value={form.dailyQuizSubtitle}
                onChange={(e) => setForm({ ...form, dailyQuizSubtitle: e.target.value })}
                placeholder={DEFAULT_DAILY_QUIZ_SUBTITLE}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>
        </div>

        {/* 3. Live Platform Feature Switches */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Platform Modules &amp; Visibility Switches
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Turn major sections on or off across the navigation bar and sidebar instantly.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Test Calendar &amp; Planner
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Show Test Calendar in sidebar &amp; home banner
                </p>
              </div>
              {renderToggle(form.calendarEnabled, 'Enable Test Calendar', () =>
                setForm({ ...form, calendarEnabled: !form.calendarEnabled })
              )}
            </div>

            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Pro Passes &amp; Pricing
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Show Passes link in top navigation
                </p>
              </div>
              {renderToggle(form.passesEnabled, 'Enable Pro Passes', () =>
                setForm({ ...form, passesEnabled: !form.passesEnabled })
              )}
            </div>
          </div>
        </div>

        {/* 4. Footer Text & Support Desk Info */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Footer &amp; Support Desk Details
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Appears in the website footer, legal compliance pages, and FAQ page.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Footer Disclaimer / About Line
            </label>
            <textarea
              rows={2}
              maxLength={300}
              value={form.footerDisclaimer}
              onChange={(e) => setForm({ ...form, footerDisclaimer: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Support Email
              </label>
              <input
                type="email"
                maxLength={120}
                value={form.supportEmail}
                onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Support Phone
              </label>
              <input
                type="text"
                maxLength={40}
                value={form.supportPhone}
                onChange={(e) => setForm({ ...form, supportPhone: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Support Hours
              </label>
              <input
                type="text"
                maxLength={120}
                value={form.supportHours}
                onChange={(e) => setForm({ ...form, supportHours: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>
        </div>

        {/* 5. Top Notice Bar */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Show Top Notice Bar
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Displays a thin announcement strip above the header that students can dismiss.
              </p>
            </div>
            {renderToggle(form.showAnnouncement, 'Show Top Notice Bar', () =>
              setForm({ ...form, showAnnouncement: !form.showAnnouncement })
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Notice Bar Message
            </label>
            <input
              type="text"
              maxLength={240}
              value={form.announcementText}
              onChange={(e) => setForm({ ...form, announcementText: e.target.value })}
              placeholder="e.g., New UPSC Prelims Full-Length Mock Test is now live!"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>
        </div>

        {/* 6. Student Permission Switches */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Microphone &amp; Voice Rules
            </h3>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Allow Voice Typing in Support Chat
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Lets students speak their doubt instead of typing. Permission is never asked on
                website entry.
              </p>
            </div>
            {renderToggle(form.voiceInputEnabled, 'Allow Voice Typing in Support Chat', () =>
              setForm({ ...form, voiceInputEnabled: !form.voiceInputEnabled })
            )}
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Explain Before Asking for Microphone Access
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Shows a short note only when a student taps the mic button, and remembers their
                choice.
              </p>
            </div>
            {renderToggle(
              form.requireMicPrePrompt,
              'Explain Before Asking for Microphone Access',
              () => setForm({ ...form, requireMicPrePrompt: !form.requireMicPrePrompt })
            )}
          </div>
        </div>

        {/* 7. Maintenance Mode */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Pause Student Access Temporarily
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Turns on a short maintenance notice for students while you update tests. Admins are
                unaffected.
              </p>
            </div>
          </div>
          {renderToggle(
            form.maintenanceMode,
            'Pause Student Access Temporarily',
            () => setForm({ ...form, maintenanceMode: !form.maintenanceMode }),
            true
          )}
        </div>

        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-[#0F172A] bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-60 rounded-xl shadow-sm transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save & Publish Live'}
          </button>
        </div>
      </form>
    </div>
  );
}
