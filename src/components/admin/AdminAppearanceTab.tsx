import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CreditCard,
  FileText,
  LayoutTemplate,
  Megaphone,
  Save,
  Sliders,
} from 'lucide-react';
import { SCORE_VAULT_BUSINESS } from '../../data/scoreVaultCatalog';
import { DEFAULT_SITE_SETTINGS } from '../../data/seedPlatform';
import { saveSiteSettings } from '../../lib/platformService';
import type { MockTest, SiteSettings, UpscTreeNode } from '../../types/platform';

interface AdminAppearanceTabProps {
  siteSettings: SiteSettings;
  tests?: MockTest[];
  upscNodes?: UpscTreeNode[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function AdminAppearanceTab({
  siteSettings,
  onNotify,
}: AdminAppearanceTabProps) {
  const buildFormState = (s: SiteSettings) => ({
    siteTitle: s.siteTitle || DEFAULT_SITE_SETTINGS.siteTitle,
    domain: s.domain || DEFAULT_SITE_SETTINGS.domain || 'scorevault.in',
    heroKicker:
      s.heroKicker ??
      DEFAULT_SITE_SETTINGS.heroKicker ??
      'Structured Banking & Competitive Exam Preparation',
    heroHeadline: s.heroHeadline || DEFAULT_SITE_SETTINGS.heroHeadline,
    heroSubtitle: s.heroSubtitle || DEFAULT_SITE_SETTINGS.heroSubtitle,
    heroCtaLabel: s.heroCtaLabel ?? DEFAULT_SITE_SETTINGS.heroCtaLabel ?? 'Explore Exams',
    heroCtaNote:
      s.heroCtaNote ??
      DEFAULT_SITE_SETTINGS.heroCtaNote ??
      'Try the permanent Free Sample Mock Test or browse structured exam courses',
    footerDisclaimer:
      s.footerDisclaimer ??
      DEFAULT_SITE_SETTINGS.footerDisclaimer ??
      SCORE_VAULT_BUSINESS.nonAffiliationStatement,
    supportEmail:
      s.supportEmail ?? DEFAULT_SITE_SETTINGS.supportEmail ?? SCORE_VAULT_BUSINESS.supportEmail,
    supportHours:
      s.supportHours ?? DEFAULT_SITE_SETTINGS.supportHours ?? 'Mon–Sat, 9:00 AM – 7:00 PM IST',
    businessBrandName: s.businessBrandName || SCORE_VAULT_BUSINESS.brandName,
    businessProprietor: s.businessProprietor || SCORE_VAULT_BUSINESS.proprietor,
    businessUdyamNumber: s.businessUdyamNumber || SCORE_VAULT_BUSINESS.udyamNumber,
    businessAddress: s.businessAddress || SCORE_VAULT_BUSINESS.address,
    paymentGatewayStatus: (s.paymentGatewayStatus || 'active') as
      | 'active'
      | 'test_mode'
      | 'maintenance',
    policyTermsNote: s.policyTermsNote || '',
    policyPrivacyNote: s.policyPrivacyNote || '',
    policyRefundNote: s.policyRefundNote || '',
    announcementText: s.announcementText,
    showAnnouncement: s.showAnnouncement,
    freeTrialLimit: s.freeTrialLimit,
    maintenanceMode: s.maintenanceMode,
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
        supportPhone: '',
        dailyQuizEnabled: false,
        doubtSolverEnabled: false,
        chatbotEnabled: false,
      });
      onNotify('Site identity, business details, payment status, and policies saved live!');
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
          Site &amp; Policy Settings
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Manage global business entity details, official support email, payment gateway status,
          policy text notes, and homepage branding.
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
        {/* 1. Business Entity & Payment Gateway */}
        <div className="space-y-4">
          <div className="flex items-start gap-2.5">
            <Building2 className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Business Entity &amp; Official Legal Contact
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Displayed consistently in the legal footer and policy pages. Public phone numbers
                are disabled across all pages.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Enterprise / Brand Name
              </label>
              <input
                type="text"
                maxLength={80}
                value={form.businessBrandName}
                onChange={(e) => setForm({ ...form, businessBrandName: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Proprietor Name
              </label>
              <input
                type="text"
                maxLength={80}
                value={form.businessProprietor}
                onChange={(e) => setForm({ ...form, businessProprietor: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Udyam Registration Number
              </label>
              <input
                type="text"
                maxLength={40}
                value={form.businessUdyamNumber}
                onChange={(e) => setForm({ ...form, businessUdyamNumber: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Registered Office Address
            </label>
            <textarea
              rows={2}
              maxLength={320}
              value={form.businessAddress}
              onChange={(e) => setForm({ ...form, businessAddress: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Official Support Email
              </label>
              <input
                type="email"
                maxLength={120}
                value={form.supportEmail}
                onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
                className="w-full px-3.5 py-2 text-sm font-mono bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Support Desk Hours
              </label>
              <input
                type="text"
                maxLength={120}
                value={form.supportHours}
                onChange={(e) => setForm({ ...form, supportHours: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                Razorpay Gateway Status
              </label>
              <select
                value={form.paymentGatewayStatus}
                onChange={(e) =>
                  setForm({
                    ...form,
                    paymentGatewayStatus: e.target.value as 'active' | 'test_mode' | 'maintenance',
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              >
                <option value="active">Active (Live INR Checkout)</option>
                <option value="test_mode">Test Mode</option>
                <option value="maintenance">Maintenance</option>
              </select>
            </div>
          </div>
        </div>

        {/* 2. Policy Page Notes & Overrides */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-start gap-2.5">
            <FileText className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Policy Page Notes &amp; Legal Footer Disclaimer
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Optional custom clauses appended to Terms, Privacy, and Refund &amp; Cancellation
                pages.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Non-Affiliation &amp; Educational Footer Statement
            </label>
            <textarea
              rows={2}
              maxLength={300}
              value={form.footerDisclaimer}
              onChange={(e) => setForm({ ...form, footerDisclaimer: e.target.value })}
              className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Additional Terms &amp; Conditions Note (optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={form.policyTermsNote}
                onChange={(e) => setForm({ ...form, policyTermsNote: e.target.value })}
                placeholder="Optional notice appended to the Terms & Conditions page..."
                className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Additional Privacy Policy Note (optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={form.policyPrivacyNote}
                onChange={(e) => setForm({ ...form, policyPrivacyNote: e.target.value })}
                placeholder="Optional notice appended to the Privacy Policy page..."
                className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Additional Refund &amp; Cancellation Note (optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={form.policyRefundNote}
                onChange={(e) => setForm({ ...form, policyRefundNote: e.target.value })}
                placeholder="Optional notice appended to the Refund & Cancellation Policy page..."
                className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
              />
            </div>
          </div>
        </div>

        {/* 3. Homepage Hero & Branding */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-start gap-2.5">
            <LayoutTemplate className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Homepage Hero &amp; Website Identity
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Updates the live header, home banner text, and primary CTA button.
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
                Free Sample Allowance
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
              Main Hero Headline
            </label>
            <input
              type="text"
              required
              maxLength={160}
              value={form.heroHeadline}
              onChange={(e) => setForm({ ...form, heroHeadline: e.target.value })}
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
        </div>

        {/* 4. Live Platform Feature Switches */}
        <div className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#CA8A04] dark:text-[#FACC15]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Platform Modules &amp; Visibility Switches
              </h3>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Test Calendar &amp; Planner
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Show Test Calendar in sidebar
                </p>
              </div>
              {renderToggle(form.calendarEnabled, 'Enable Test Calendar', () =>
                setForm({ ...form, calendarEnabled: !form.calendarEnabled })
              )}
            </div>

            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Courses &amp; Pricing Store
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Show Courses &amp; Pricing in navigation
                </p>
              </div>
              {renderToggle(form.passesEnabled, 'Enable Courses & Pricing', () =>
                setForm({ ...form, passesEnabled: !form.passesEnabled })
              )}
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
              placeholder="e.g., Monthly Free All-India Live Banking Mock is now open!"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#EAB308]"
            />
          </div>
        </div>

        {/* 6. Maintenance Mode */}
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
