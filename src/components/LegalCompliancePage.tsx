import { useEffect, useState } from 'react';
import {
  Building2,
  CreditCard,
  ExternalLink,
  FileText,
  Globe,
  Lock,
  Mail,
  Phone,
} from 'lucide-react';
import {
  FIXED_BANKING_COURSES,
  SCORE_VAULT_BUSINESS,
} from '../data/scoreVaultCatalog';
import {
  DEFAULT_POLICY_NOTES,
  PRIVACY_ITEMS,
  REFUND_ITEMS,
  TERMS_ITEMS,
} from '../data/legalPolicies';
import type { LegalSectionId, SiteSettings } from '../types/platform';

interface LegalCompliancePageProps {
  siteSettings: SiteSettings;
  isSignedIn?: boolean;
  initialSection?: LegalSectionId;
  onBack?: () => void;
}

type VisibleLegalTab = 'about' | 'contact' | 'terms' | 'privacy' | 'refund';

const LEGAL_TABS: { id: VisibleLegalTab; label: string; icon: typeof FileText }[] = [
  { id: 'about', label: 'About', icon: Building2 },
  { id: 'contact', label: 'Contact', icon: Mail },
  { id: 'terms', label: 'Terms', icon: FileText },
  { id: 'privacy', label: 'Privacy', icon: Lock },
  { id: 'refund', label: 'Refunds', icon: CreditCard },
];

function normalizeTab(sec: LegalSectionId): VisibleLegalTab {
  if (sec === 'grievance') return 'contact';
  if (sec === 'disclaimer') return 'terms';
  return sec;
}

function safeHttpHref(raw?: string): string {
  const cleaned = (raw || '').trim();
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function LegalCompliancePage({
  siteSettings,
  isSignedIn = false,
  initialSection = 'about',
}: LegalCompliancePageProps) {
  const [section, setSection] = useState<VisibleLegalTab>(() => normalizeTab(initialSection));

  useEffect(() => {
    setSection(normalizeTab(initialSection));
  }, [initialSection]);

  const brandName = siteSettings.businessBrandName?.trim() || SCORE_VAULT_BUSINESS.brandName;
  const showContact = siteSettings.showPublicContactInfo !== false;
  const supportEmail = showContact
    ? siteSettings.supportEmail?.trim() || SCORE_VAULT_BUSINESS.supportEmail
    : '';
  const supportPhone = showContact ? siteSettings.supportPhone?.trim() || '' : '';
  const supportHours = showContact
    ? siteSettings.supportHours?.trim() || SCORE_VAULT_BUSINESS.supportHours
    : '';
  const websiteUrl = showContact ? safeHttpHref(siteSettings.publicWebsiteUrl) : '';
  const socialLinks = showContact
    ? [
        { label: 'Instagram', href: safeHttpHref(siteSettings.socialInstagramUrl) },
        { label: 'Telegram', href: safeHttpHref(siteSettings.socialTelegramUrl) },
        { label: 'Facebook', href: safeHttpHref(siteSettings.socialFacebookUrl) },
        { label: 'YouTube', href: safeHttpHref(siteSettings.socialYouTubeUrl) },
        { label: 'WhatsApp', href: safeHttpHref(siteSettings.socialWhatsappUrl) },
        { label: 'X (Twitter)', href: safeHttpHref(siteSettings.socialTwitterUrl) },
        { label: 'LinkedIn', href: safeHttpHref(siteSettings.socialLinkedInUrl) },
      ].filter((item) => Boolean(item.href))
    : [];

  const extraTerms =
    siteSettings.policyTermsNote?.trim() &&
    siteSettings.policyTermsNote.trim() !== DEFAULT_POLICY_NOTES.terms
      ? siteSettings.policyTermsNote.trim()
      : '';
  const extraPrivacy =
    siteSettings.policyPrivacyNote?.trim() &&
    siteSettings.policyPrivacyNote.trim() !== DEFAULT_POLICY_NOTES.privacy
      ? siteSettings.policyPrivacyNote.trim()
      : '';
  const extraRefund =
    siteSettings.policyRefundNote?.trim() &&
    siteSettings.policyRefundNote.trim() !== DEFAULT_POLICY_NOTES.refund
      ? siteSettings.policyRefundNote.trim()
      : '';

  return (
    <div className="sv-container max-w-3xl py-8 space-y-5">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          Policies &amp; Support
        </h1>
      </div>

      {/* Minimal Tab Bar */}
      <div className="flex flex-wrap gap-2 border-b border-[#E5EAF2] dark:border-slate-800 pb-3">
        {LEGAL_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              aria-pressed={active}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-[10px] border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0F172A] border-[#0F172A] text-[#FACC15] dark:bg-[#FACC15] dark:border-[#FACC15] dark:text-[#0F172A] shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-[#E5EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-[#F7F9FC] dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Crisp Structured Document Body */}
      <article className="sv-card p-5 sm:p-6 space-y-5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
        {section === 'about' && (
          <>
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
              About {brandName}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {SCORE_VAULT_BUSINESS.positioningStatement}
            </p>
            <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm">
              <li>
                <strong>Exam Prep:</strong> Full-length CBT mock tests, sectional drills, detailed solutions, and mistake tracking.
              </li>
              <li>
                <strong>Transparent Pricing:</strong> One-time prepaid INR passes with fixed validity and no hidden renewals.
              </li>
              <li>
                <strong>Non-Affiliation:</strong> {SCORE_VAULT_BUSINESS.nonAffiliationStatement}
              </li>
              {supportEmail && (
                <li>
                  <strong>Support:</strong>{' '}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-mono font-semibold text-[#3B5BDB] dark:text-[#60A5FA] hover:underline"
                  >
                    {supportEmail}
                  </a>
                  {supportHours ? ` · ${supportHours}` : ''}
                </li>
              )}
            </ul>
            {isSignedIn && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Available Passes
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-xs sm:text-sm">
                  {FIXED_BANKING_COURSES.map((course) => (
                    <li key={course.id}>
                      <strong>{course.title}:</strong>{' '}
                      <span className="font-mono font-bold text-slate-950 dark:text-white">
                        {course.formattedPrice}
                      </span>{' '}
                      <span className="text-slate-500">({course.validityLabel})</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {section === 'contact' && (
          <>
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
              Contact &amp; Support Desk
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Reach out for payment verification, refund requests, account deletion, or exam test feedback. We respond within 24–48 hours on business days.
            </p>
            <ul className="list-disc pl-5 space-y-2 text-xs sm:text-sm">
              {supportEmail && (
                <li>
                  <strong>Email:</strong>{' '}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-mono font-semibold text-[#3B5BDB] dark:text-[#60A5FA] hover:underline"
                  >
                    {supportEmail}
                  </a>
                </li>
              )}
              {supportPhone && (
                <li>
                  <strong className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" />
                    Phone:
                  </strong>{' '}
                  <span className="font-mono font-semibold">{supportPhone}</span>
                </li>
              )}
              {supportHours && (
                <li>
                  <strong>Hours:</strong> {supportHours}
                </li>
              )}
              <li>
                <strong>Region:</strong> {SCORE_VAULT_BUSINESS.address}
              </li>
              {websiteUrl && (
                <li>
                  <strong className="inline-flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5" />
                    Site:
                  </strong>{' '}
                  <a
                    href={websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#3B5BDB] dark:text-[#60A5FA] hover:underline"
                  >
                    {websiteUrl}
                  </a>
                </li>
              )}
            </ul>

            {socialLinks.length > 0 && (
              <div className="pt-3 border-t border-[var(--sv-border)] flex flex-wrap gap-2">
                {socialLinks.map((item) => (
                  <a
                    key={item.label}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:border-[#0F766E] dark:hover:border-[#FACC15] text-xs font-bold text-[var(--sv-ink)]"
                  >
                    <span>{item.label}</span>
                    <ExternalLink className="w-3 h-3 text-[var(--sv-ink-muted)]" />
                  </a>
                ))}
              </div>
            )}
          </>
        )}

        {section === 'terms' && (
          <>
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
              Terms &amp; Conditions
            </h2>
            <ul className="list-disc pl-5 space-y-2.5 text-xs sm:text-sm">
              {TERMS_ITEMS.map((item) => (
                <li key={item.heading}>
                  <strong>{item.heading}:</strong> {item.body}
                </li>
              ))}
            </ul>
            {extraTerms && (
              <p className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line">
                {extraTerms}
              </p>
            )}
          </>
        )}

        {section === 'privacy' && (
          <>
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
              Privacy Policy
            </h2>
            <ul className="list-disc pl-5 space-y-2.5 text-xs sm:text-sm">
              {PRIVACY_ITEMS.map((item) => (
                <li key={item.heading}>
                  <strong>{item.heading}:</strong> {item.body}
                </li>
              ))}
            </ul>
            {extraPrivacy && (
              <p className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line">
                {extraPrivacy}
              </p>
            )}
          </>
        )}

        {section === 'refund' && (
          <>
            <h2 className="text-base font-extrabold text-slate-950 dark:text-white">
              Refund &amp; Cancellation Policy
            </h2>
            <ul className="list-disc pl-5 space-y-2.5 text-xs sm:text-sm">
              {REFUND_ITEMS.map((item) => (
                <li key={item.heading}>
                  <strong>{item.heading}:</strong> {item.body}
                </li>
              ))}
            </ul>
            {extraRefund && (
              <p className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line">
                {extraRefund}
              </p>
            )}
          </>
        )}
      </article>
    </div>
  );
}
