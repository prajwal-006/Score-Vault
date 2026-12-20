import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
  Save,
  Share2,
} from 'lucide-react';
import { saveSiteSettings } from '../../lib/platformService';
import type { SiteSettings } from '../../types/platform';

interface AdminContactLinksTabProps {
  siteSettings: SiteSettings;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const SOCIAL_FIELDS: Array<{
  key: keyof Pick<
    SiteSettings,
    | 'socialInstagramUrl'
    | 'socialTelegramUrl'
    | 'socialFacebookUrl'
    | 'socialYouTubeUrl'
    | 'socialWhatsappUrl'
    | 'socialTwitterUrl'
    | 'socialLinkedInUrl'
  >;
  label: string;
  placeholder: string;
}> = [
  {
    key: 'socialInstagramUrl',
    label: 'Instagram',
    placeholder: 'https://instagram.com/yourhandle',
  },
  {
    key: 'socialTelegramUrl',
    label: 'Telegram',
    placeholder: 'https://t.me/yourchannel',
  },
  {
    key: 'socialFacebookUrl',
    label: 'Facebook',
    placeholder: 'https://facebook.com/yourpage',
  },
  {
    key: 'socialYouTubeUrl',
    label: 'YouTube',
    placeholder: 'https://youtube.com/@yourchannel',
  },
  {
    key: 'socialWhatsappUrl',
    label: 'WhatsApp Channel / Link',
    placeholder: 'https://whatsapp.com/channel/...',
  },
  {
    key: 'socialTwitterUrl',
    label: 'X (Twitter)',
    placeholder: 'https://x.com/yourhandle',
  },
  {
    key: 'socialLinkedInUrl',
    label: 'LinkedIn',
    placeholder: 'https://linkedin.com/company/yourpage',
  },
];

export function AdminContactLinksTab({ siteSettings, onNotify }: AdminContactLinksTabProps) {
  const buildState = (s: SiteSettings) => ({
    showPublicContactInfo: s.showPublicContactInfo !== false,
    supportEmail: s.supportEmail ?? '',
    supportPhone: s.supportPhone ?? '',
    supportHours: s.supportHours ?? 'Mon–Sat, 9:00 AM – 7:00 PM IST',
    publicWebsiteUrl: s.publicWebsiteUrl ?? '',
    socialInstagramUrl: s.socialInstagramUrl ?? '',
    socialTelegramUrl: s.socialTelegramUrl ?? '',
    socialFacebookUrl: s.socialFacebookUrl ?? '',
    socialYouTubeUrl: s.socialYouTubeUrl ?? '',
    socialWhatsappUrl: s.socialWhatsappUrl ?? '',
    socialTwitterUrl: s.socialTwitterUrl ?? '',
    socialLinkedInUrl: s.socialLinkedInUrl ?? '',
  });

  const [form, setForm] = useState(() => buildState(siteSettings));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(buildState(siteSettings));
  }, [siteSettings]);

  const activeSocialCount = SOCIAL_FIELDS.filter((f) => Boolean(form[f.key]?.trim())).length;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    const urlChecks: Array<[string, string]> = [
      ['Website URL', form.publicWebsiteUrl],
      ...SOCIAL_FIELDS.map((f): [string, string] => [f.label, form[f.key]]),
    ];

    for (const [label, val] of urlChecks) {
      if (val.trim() && !isSafeHttpUrl(val)) {
        onNotify(`${label} must start with https:// or http://`, 'error');
        return;
      }
    }

    setSaving(true);
    try {
      await saveSiteSettings({
        ...siteSettings,
        showPublicContactInfo: form.showPublicContactInfo,
        supportEmail: form.supportEmail.trim(),
        supportPhone: form.supportPhone.trim(),
        supportHours: form.supportHours.trim(),
        publicWebsiteUrl: form.publicWebsiteUrl.trim(),
        socialInstagramUrl: form.socialInstagramUrl.trim(),
        socialTelegramUrl: form.socialTelegramUrl.trim(),
        socialFacebookUrl: form.socialFacebookUrl.trim(),
        socialYouTubeUrl: form.socialYouTubeUrl.trim(),
        socialWhatsappUrl: form.socialWhatsappUrl.trim(),
        socialTwitterUrl: form.socialTwitterUrl.trim(),
        socialLinkedInUrl: form.socialLinkedInUrl.trim(),
      });
      onNotify('Saved Contact & Social Links.');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not save Contact & Social Links.',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-5 max-w-4xl">
      {/* Header + 1-Click Public Visibility Switch */}
      <div className="sv-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#0F766E] dark:text-[#FACC15] shrink-0" />
            <h3 className="text-base font-extrabold text-[var(--sv-ink)]">
              Contact &amp; Social Links
            </h3>
          </div>
          <p className="text-xs text-[var(--sv-ink-muted)] leading-relaxed">
            Manage your website contact details and every social link from this single screen.
            Leave any field blank to hide it from visitors.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setForm((prev) => ({
              ...prev,
              showPublicContactInfo: !prev.showPublicContactInfo,
            }))
          }
          className={`inline-flex items-center gap-2 h-10 px-4 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
            form.showPublicContactInfo
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-300'
              : 'bg-[var(--sv-surface-soft)] border-[var(--sv-border)] text-[var(--sv-ink-muted)]'
          }`}
        >
          {form.showPublicContactInfo ? (
            <>
              <Eye className="w-3.5 h-3.5" />
              Public: Visible
            </>
          ) : (
            <>
              <EyeOff className="w-3.5 h-3.5" />
              Public: Hidden
            </>
          )}
        </button>
      </div>

      {/* Direct Contact Details */}
      <div className="sv-card p-5 space-y-4">
        <h4 className="text-sm font-extrabold text-[var(--sv-ink)] flex items-center gap-2">
          <Mail className="w-4 h-4 text-[#0F766E] dark:text-[#38BDF8]" />
          Official Contact Details
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sv-ink)] flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[var(--sv-ink-muted)]" />
              Public Support Email
            </span>
            <input
              type="email"
              maxLength={120}
              value={form.supportEmail}
              onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
              placeholder="support@yourdomain.com (leave blank to hide)"
              className="w-full h-10 px-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] text-sm text-[var(--sv-ink)] font-mono focus:outline-none focus:border-[#0F766E] dark:focus:border-[#FACC15]"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sv-ink)] flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-[var(--sv-ink-muted)]" />
              Support Phone / WhatsApp Number
            </span>
            <input
              type="text"
              maxLength={32}
              value={form.supportPhone}
              onChange={(e) => setForm({ ...form, supportPhone: e.target.value })}
              placeholder="Optional (leave blank to keep private)"
              className="w-full h-10 px-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] text-sm text-[var(--sv-ink)] focus:outline-none focus:border-[#0F766E] dark:focus:border-[#FACC15]"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sv-ink)] flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5 text-[var(--sv-ink-muted)]" />
              Support Desk Hours
            </span>
            <input
              type="text"
              maxLength={120}
              value={form.supportHours}
              onChange={(e) => setForm({ ...form, supportHours: e.target.value })}
              placeholder="Mon–Sat, 9:00 AM – 7:00 PM IST"
              className="w-full h-10 px-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] text-sm text-[var(--sv-ink)] focus:outline-none focus:border-[#0F766E] dark:focus:border-[#FACC15]"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-semibold text-[var(--sv-ink)] flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[var(--sv-ink-muted)]" />
              Official Website URL
            </span>
            <input
              type="url"
              maxLength={260}
              value={form.publicWebsiteUrl}
              onChange={(e) => setForm({ ...form, publicWebsiteUrl: e.target.value })}
              placeholder="https://scorevault.web.app"
              className="w-full h-10 px-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] text-sm text-[var(--sv-ink)] focus:outline-none focus:border-[#0F766E] dark:focus:border-[#FACC15]"
            />
          </label>
        </div>
      </div>

      {/* Social Media Links */}
      <div className="sv-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-extrabold text-[var(--sv-ink)] flex items-center gap-2">
            <ExternalLink className="w-4 h-4 text-[#0F766E] dark:text-[#FACC15]" />
            Social Channels ({activeSocialCount} active)
          </h4>
          <span className="text-[11px] font-semibold text-[var(--sv-ink-muted)]">
            Only filled links appear on Contact Us
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {SOCIAL_FIELDS.map((field) => {
            const val = form[field.key];
            const valid = Boolean(val.trim()) && isSafeHttpUrl(val);
            return (
              <label key={field.key} className="space-y-1.5 block">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--sv-ink)]">{field.label}</span>
                  {valid && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" />
                      Active
                    </span>
                  )}
                </div>
                <input
                  type="url"
                  maxLength={260}
                  value={val}
                  onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}
                  placeholder={field.placeholder}
                  className="w-full h-10 px-3 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] text-xs text-[var(--sv-ink)] font-mono focus:outline-none focus:border-[#0F766E] dark:focus:border-[#FACC15]"
                />
              </label>
            );
          })}
        </div>
      </div>

      {/* Single Save Action */}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#0F766E] hover:bg-[#0D9488] dark:bg-[#FACC15] dark:hover:bg-[#FDE047] text-white dark:text-[#050914] text-sm font-extrabold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? 'Saving…' : 'Save Contact & Social Links'}
        </button>
      </div>
    </form>
  );
}
