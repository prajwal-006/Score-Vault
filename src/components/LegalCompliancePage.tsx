import { useEffect, useState } from 'react';
import {
  ArrowLeft,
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
import type { LegalSectionId, SiteSettings } from '../types/platform';

interface LegalCompliancePageProps {
  siteSettings: SiteSettings;
  isSignedIn?: boolean;
  initialSection?: LegalSectionId;
  onBack: () => void;
}

type VisibleLegalTab = 'about' | 'contact' | 'terms' | 'privacy' | 'refund';

const LEGAL_TABS: { id: VisibleLegalTab; label: string; icon: typeof FileText }[] = [
  { id: 'about', label: 'About Us', icon: Building2 },
  { id: 'contact', label: 'Contact Us', icon: Mail },
  { id: 'terms', label: 'Terms & Conditions', icon: FileText },
  { id: 'privacy', label: 'Privacy Policy', icon: Lock },
  { id: 'refund', label: 'Refund & Cancellation', icon: CreditCard },
];

function normalizeTab(sec: LegalSectionId): VisibleLegalTab {
  if (sec === 'grievance') return 'contact';
  if (sec === 'disclaimer') return 'terms';
  return sec;
}

/**
 * Minimalist, Uncluttered Point-Wise Policy, Pricing & Contact Page for SCORE VAULT.
 * Keeps only essential, clear points covering entity details, fixed INR pricing,
 * free mock-test terms, essential rules, privacy/deletion, and 5–7 business days refund policy.
 */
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
  onBack,
}: LegalCompliancePageProps) {
  const [section, setSection] = useState<VisibleLegalTab>(() => normalizeTab(initialSection));

  useEffect(() => {
    setSection(normalizeTab(initialSection));
  }, [initialSection]);

  const brandName = siteSettings.businessBrandName?.trim() || SCORE_VAULT_BUSINESS.brandName;
  const showContact = siteSettings.showPublicContactInfo !== false;
  const supportEmail = showContact ? (siteSettings.supportEmail?.trim() || '') : '';
  const supportPhone = showContact ? (siteSettings.supportPhone?.trim() || '') : '';
  const supportHours = showContact
    ? (siteSettings.supportHours?.trim() || SCORE_VAULT_BUSINESS.supportHours)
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

  return (
    <div className="sv-container max-w-3xl py-10 space-y-6">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer mb-2"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to {brandName}
        </button>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-950 dark:text-white tracking-tight">
          {brandName} — Policies &amp; Contact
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
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-[10px] transition-all duration-200 cursor-pointer ${
                active
                  ? 'bg-[#3B5BDB] hover:bg-[#2563EB] text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-[#E5EAF2] dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-[#F7F9FC] dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Point-Wise Document Body */}
      <article className="sv-card p-6 sm:p-8 space-y-6 text-sm text-slate-700 dark:text-slate-300 leading-[1.65]">
        {/* 1. ABOUT US */}
        {section === 'about' && (
          <>
            <h2 className="text-lg font-extrabold text-slate-950 dark:text-white">
              About {brandName}
            </h2>

            <ul className="list-disc pl-5 space-y-2.5">
              <li>
                <strong>Educational Purpose:</strong> {brandName} is an independent Indian
                competitive exam preparation platform offering structured mock tests, sectional
                drills, previous year papers, and performance analytics.
              </li>
              {supportEmail && (
                <li>
                  <strong>Platform Support Email:</strong>{' '}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-mono font-semibold text-[#3B5BDB] dark:text-[#60A5FA] hover:underline"
                  >
                    {supportEmail}
                  </a>
                </li>
              )}
              {supportHours && (
                <li>
                  <strong>Support Hours:</strong> {supportHours}
                </li>
              )}
              <li>
                <strong>Strict Educational Standards:</strong> No gambling, betting, lotteries, cash
                prizes, or guaranteed selection claims. Independent platform not affiliated with
                SBI, IBPS, RBI, UPSC, or any government body.
              </li>
            </ul>

            {isSignedIn && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  Fixed Pass Pricing (INR ₹ — No Hidden Fees)
                </h3>
                <ul className="list-disc pl-5 space-y-1.5">
                  {FIXED_BANKING_COURSES.map((course) => (
                    <li key={course.id}>
                      <strong>{course.title}</strong> ({course.badgeText}) —{' '}
                      <span className="font-mono font-bold text-slate-950 dark:text-white">
                        {course.formattedPrice}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {/* 2. CONTACT US */}
        {section === 'contact' && (
          <>
            <h2 className="text-lg font-extrabold text-slate-950 dark:text-white">Contact Us</h2>

            <ul className="list-disc pl-5 space-y-2.5">
              <li>
                <strong>Platform:</strong> {brandName} — Online Exam Preparation &amp; Mock Test
                Platform (India)
              </li>
              {supportEmail && (
                <li>
                  <strong>Official Support &amp; Grievance Email:</strong>{' '}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-mono font-semibold text-[#3B5BDB] dark:text-[#60A5FA] hover:underline"
                  >
                    {supportEmail}
                  </a>{' '}
                  (typical reply within 24–48 business hours)
                </li>
              )}
              {supportPhone && (
                <li>
                  <strong className="inline-flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5" />
                    Support Phone / WhatsApp:
                  </strong>{' '}
                  <span className="font-mono font-semibold">{supportPhone}</span>
                </li>
              )}
              {websiteUrl && (
                <li>
                  <strong className="inline-flex items-center gap-1">
                    <Globe className="w-3.5 h-3.5" />
                    Official Website:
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
              {supportHours && (
                <li>
                  <strong>Support Hours:</strong> {supportHours}
                </li>
              )}
              <li>
                <strong>Quick In-Site Help:</strong> Check common answers on the{' '}
                <strong>FAQ</strong> page, or use the in-app support option to log a tracked
                request with a Reference ID.
              </li>
            </ul>

            {socialLinks.length > 0 && (
              <div className="pt-4 border-t border-[var(--sv-border)] space-y-3">
                <h3 className="text-sm font-bold text-[var(--sv-ink)]">Official Channels</h3>
                <div className="flex flex-wrap gap-2.5">
                  {socialLinks.map((item) => (
                    <a
                      key={item.label}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:border-[#0F766E] dark:hover:border-[#FACC15] text-xs font-bold text-[var(--sv-ink)] transition-colors"
                    >
                      <span>{item.label}</span>
                      <ExternalLink className="w-3 h-3 text-[var(--sv-ink-muted)]" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* 3. TERMS & CONDITIONS */}
        {section === 'terms' && (
          <>
            <h2 className="text-lg font-extrabold text-slate-950 dark:text-white">
              Terms &amp; Conditions
            </h2>

            <ul className="list-disc pl-5 space-y-2.5">
              <li>
                <strong>Operator:</strong> {brandName} (Independent online educational platform,
                India).
              </li>
              <li>
                <strong>Pure Educational Scope:</strong> All mock tests, study notes, and PDFs are
                strictly educational practice resources. We do not offer wagering, lotteries, cash
                prizes, or guaranteed exam selection.
              </li>
              <li>
                <strong>Non-Affiliation:</strong> {brandName} is an independent platform and is not
                affiliated with SBI, IBPS, RBI, UPSC, or any government recruitment body.
              </li>
              <li>
                <strong>Fixed Pricing &amp; Free Mocks:</strong>{' '}
                {isSignedIn
                  ? 'Paid courses carry exact one-time fixed INR prices (₹499, ₹999, ₹1,499) with zero hidden fees and no auto-renewal. '
                  : 'Paid courses carry transparent one-time prepaid pricing shown after sign-in, with zero hidden fees and no auto-renewal. '}
                Free Sample and Monthly Free All-India Mock Tests are strictly educational.
              </li>
              <li>
                <strong>Fair Use &amp; Accounts:</strong> Accounts are personal and
                non-transferable. Copying, scraping, or reselling mock tests or study PDFs is
                prohibited.
              </li>
              <li>
                <strong>Voluntary Support:</strong> Optional &ldquo;Back the Vault&rdquo; platform
                support is separate from course fees and is not a charitable/NGO or tax-deductible
                contribution.
              </li>
              <li>
                <strong>Jurisdiction:</strong> Governed by the laws of India.
              </li>
            </ul>

            {siteSettings.policyTermsNote?.trim() && (
              <p className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line">
                {siteSettings.policyTermsNote.trim()}
              </p>
            )}
          </>
        )}

        {/* 4. PRIVACY POLICY */}
        {section === 'privacy' && (
          <>
            <h2 className="text-lg font-extrabold text-slate-950 dark:text-white">
              Privacy Policy
            </h2>

            <ul className="list-disc pl-5 space-y-2.5">
              <li>
                <strong>What We Collect:</strong> Basic account details (name, email), mock-test
                attempts and scores, enrolled course status, and payment reference IDs.
              </li>
              <li>
                <strong>Payment Security:</strong> All payments are processed by Razorpay.{' '}
                {brandName} never views or stores your card number, CVV, bank password, or UPI PIN.
              </li>
              <li>
                <strong>How We Use Data:</strong> Only to sign you in, deliver mock tests and study
                materials, verify course enrollments, and respond to support queries.
              </li>
              <li>
                <strong>No Data Selling:</strong> We never sell, rent, or trade your personal
                information to third parties.
              </li>
              <li>
                <strong>Access &amp; Deletion:</strong>{' '}
                {supportEmail ? (
                  <>
                    Email{' '}
                    <a
                      href={`mailto:${supportEmail}`}
                      className="font-mono font-semibold text-[#3B5BDB] dark:text-[#60A5FA] hover:underline"
                    >
                      {supportEmail}
                    </a>{' '}
                    from your registered email
                  </>
                ) : (
                  'Submit a tracked request via the bottom-corner Query / Report button from your registered account'
                )}{' '}
                to request data correction or permanent account deletion (processed within 7 business
                days).
              </li>
            </ul>

            {siteSettings.policyPrivacyNote?.trim() && (
              <p className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line">
                {siteSettings.policyPrivacyNote.trim()}
              </p>
            )}
          </>
        )}

        {/* 5. REFUND & CANCELLATION POLICY */}
        {section === 'refund' && (
          <>
            <h2 className="text-lg font-extrabold text-slate-950 dark:text-white">
              Refund &amp; Cancellation Policy
            </h2>

            <ul className="list-disc pl-5 space-y-2.5">
              <li>
                <strong>Duplicate Charge / Failed Activation:</strong> 100% full refund if charged
                twice or if payment succeeded without unlocking your course.
              </li>
              <li>
                <strong>Unused Course Cancellation (48 Hours):</strong> Full refund within 48 hours
                of purchase if you have not attempted any paid mock test or downloaded any paid
                study PDF.
              </li>
              <li>
                <strong>Digital Content Rule:</strong> Once paid mock tests are attempted or paid
                study materials are accessed/downloaded, purchases are non-refundable (except
                verified duplicate billing or unresolved technical defects).
              </li>
              <li>
                <strong>Refund Timeline:</strong> Approved refunds are initiated back to your
                original payment method and reflect within <strong>5–7 business days</strong>.
              </li>
              <li>
                <strong>How to Request:</strong>{' '}
                {supportEmail ? (
                  <>
                    Email{' '}
                    <a
                      href={`mailto:${supportEmail}`}
                      className="font-mono font-semibold text-[#3B5BDB] dark:text-[#60A5FA] hover:underline"
                    >
                      {supportEmail}
                    </a>{' '}
                    or submit a tracked ticket via the bottom-corner Query button
                  </>
                ) : (
                  'Submit a tracked ticket via the bottom-corner Query / Report button'
                )}{' '}
                with your registered email, course name, and Razorpay Payment ID.
              </li>
            </ul>

            {siteSettings.policyRefundNote?.trim() && (
              <p className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line">
                {siteSettings.policyRefundNote.trim()}
              </p>
            )}
          </>
        )}
      </article>
    </div>
  );
}
