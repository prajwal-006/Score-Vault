import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  FileText,
  Mail,
  Phone,
  RefreshCw,
  Scale,
  Shield,
} from 'lucide-react';
import type { LegalSectionId, SiteSettings } from '../types/platform';

interface LegalCompliancePageProps {
  siteSettings: SiteSettings;
  initialSection?: LegalSectionId;
  onBack: () => void;
}

const LEGAL_TABS: {
  id: LegalSectionId;
  label: string;
  shortLabel: string;
  icon: typeof FileText;
}[] = [
  { id: 'terms', label: 'Terms & Conditions', shortLabel: 'Terms', icon: FileText },
  { id: 'privacy', label: 'Privacy Policy (DPDP Act)', shortLabel: 'Privacy', icon: Shield },
  { id: 'refund', label: 'Refund & Cancellation', shortLabel: 'Refunds', icon: RefreshCw },
  { id: 'grievance', label: 'Grievance Redressal', shortLabel: 'Grievance', icon: Scale },
  { id: 'disclaimer', label: 'Exam Disclaimer', shortLabel: 'Disclaimer', icon: AlertCircle },
];

export function LegalCompliancePage({
  siteSettings,
  initialSection = 'terms',
  onBack,
}: LegalCompliancePageProps) {
  const [section, setSection] = useState<LegalSectionId>(initialSection);

  useEffect(() => {
    setSection(initialSection);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [initialSection]);

  const brand = siteSettings.siteTitle || 'ScoreVault';
  const domain = siteSettings.domain || 'scorevault.in';
  const supportEmail = siteSettings.supportEmail || 'support@scorevault.in';
  const supportPhone = siteSettings.supportPhone || '+91 98765 43210';
  const supportHours = siteSettings.supportHours || 'Mon–Sat, 9:00 AM – 8:00 PM IST';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#1D4ED8] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Exams
        </button>
        <p className="text-xs text-slate-500 font-mono">
          Last Updated: December 2026 · Governed by the Laws of India
        </p>
      </div>

      {/* Header */}
      <header className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#1D4ED8]">
            Trust, Transparency &amp; Indian Regulatory Compliance
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
            {brand} Legal &amp; Policy Center
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
            Clear policies aligned with the Information Technology Act, 2000, IT (Intermediary
            Guidelines &amp; Digital Media Ethics Code) Rules, 2021, Digital Personal Data
            Protection (DPDP) Act, 2023, and Consumer Protection (E-Commerce) Rules, 2020.
          </p>
        </div>

        {/* Clean Interactive Section Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
          {LEGAL_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white text-[#1D4ED8] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Policy Document Body */}
      <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6 text-sm text-slate-700 leading-relaxed">
        {section === 'terms' && (
          <div className="space-y-5">
            <h2 className="text-xl font-bold text-slate-900">1. Terms &amp; Conditions of Use</h2>
            <p>
              Welcome to <strong>{brand}</strong> ({domain}). By accessing this website, attempting
              mock tests, posting in discussions, or purchasing a Pass, you agree to these Terms
              and Conditions, which form a binding electronic record under the{' '}
              <strong>Information Technology Act, 2000</strong> and the{' '}
              <strong>Indian Contract Act, 1872</strong>.
            </p>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">1.1 Eligibility &amp; Accounts</h3>
              <p>
                You must be at least 18 years of age to create an account and purchase a Pass
                independently. Learners under 18 years of age may use {brand} strictly under the
                supervision and verifiable consent of a parent or legal guardian, who agrees to be
                bound by these Terms. Each account is strictly for single-learner personal
                preparation; account sharing or automated scraping is prohibited.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">
                1.2 Intellectual Property &amp; Fair Use
              </h3>
              <p>
                All mock test questions, explanations, analytics reports, formula sheets, and UI
                materials on {brand} are proprietary intellectual property protected under the{' '}
                <strong>Indian Copyright Act, 1957</strong>. You receive a limited, non-transferable
                license for personal exam preparation only. Copying, reselling, screenshotting for
                redistribution, or republishing test papers without written consent is strictly
                prohibited.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">
                1.3 Pricing, INR Billing, Coupons &amp; Referral Credits
              </h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  All Pass prices are displayed transparently in Indian Rupees (INR / ₹) inclusive
                  of applicable taxes unless specified otherwise at checkout.
                </li>
                <li>
                  Promotional coupon codes and Refer &amp; Earn wallet credits are valid solely for
                  discounts on {brand} Passes. Referral credits are promotional rewards, cannot be
                  withdrawn to a bank account or UPI, and cannot be transferred between accounts.
                </li>
                <li>
                  Self-referrals, duplicate fake accounts, or automated abuse of referral links will
                  result in forfeiture of promotional credits.
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">
                1.4 Community Comments &amp; Learner Discussions
              </h3>
              <p>
                In compliance with Rule 3(1)(b) of the{' '}
                <strong>IT (Intermediary Guidelines) Rules, 2021</strong>, learners posting comments
                or feedback must not publish content that is abusive, defamatory, obscene, infringes
                third-party copyright, impersonates another person, spreads misinformation, or
                violates any applicable Indian law. {brand} reserves the right to moderate or remove
                non-compliant comments promptly.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">
                1.5 Governing Law &amp; Jurisdiction
              </h3>
              <p>
                These Terms are governed by and construed in accordance with the laws of India. Any
                dispute not resolved amicably through our Grievance Officer shall be subject to the
                exclusive jurisdiction of competent courts in Bengaluru, Karnataka, India.
              </p>
            </div>
          </div>
        )}

        {section === 'privacy' && (
          <div className="space-y-5">
            <h2 className="text-xl font-bold text-slate-900">
              2. Privacy Policy (DPDP Act, 2023 Compliant)
            </h2>
            <p>
              <strong>{brand}</strong> acts as a Data Fiduciary under India&apos;s{' '}
              <strong>Digital Personal Data Protection (DPDP) Act, 2023</strong> and the{' '}
              <strong>Information Technology (Reasonable Security Practices and Procedures) Rules, 2011</strong>.
              We respect your privacy and collect only what is strictly necessary for your exam
              preparation.
            </p>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">2.1 Personal Data We Collect</h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Account Profile:</strong> Your name, verified email address, and profile
                  avatar provided when you sign in via Google Authentication.
                </li>
                <li>
                  <strong>Learning &amp; Performance Data:</strong> Mock test scores, accuracy,
                  time-per-question analytics, bookmarks, study planner items, and comments you
                  choose to post.
                </li>
                <li>
                  <strong>Transaction Records:</strong> Pass plan purchased, order ID, payment
                  reference ID, and validity period.{' '}
                  <strong>
                    We never collect or store your debit/credit card number, CVV, net-banking
                    password, or UPI PIN
                  </strong>{' '}
                  — all payments are processed securely by PCI-DSS compliant payment partners
                  (Razorpay).
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">
                2.2 Purpose Limitation &amp; Consent
              </h3>
              <p>
                Your data is used strictly to deliver mock tests, compute All-India percentiles and
                weak-topic insights, activate paid Passes, credit valid Refer &amp; Earn rewards,
                and provide learner support. We do <strong>not</strong> sell or rent your personal
                data to third-party telemarketers or data brokers.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">
                2.3 Your Rights Under the DPDP Act, 2023
              </h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Right to Access:</strong> Request a summary of personal data processed
                  under your account.
                </li>
                <li>
                  <strong>Right to Correction &amp; Erasure:</strong> Request correction of
                  inaccurate profile details or permanent deletion of your account and personal
                  data (subject to statutory tax/invoice retention requirements under Indian law).
                </li>
                <li>
                  <strong>Right to Withdraw Consent &amp; Grievance Redressal:</strong> Withdraw
                  optional consent or raise privacy complaints directly with our Grievance Officer
                  at <strong>{supportEmail}</strong>.
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">
                2.4 Cookies &amp; Local Storage
              </h3>
              <p>
                We use essential browser storage to keep you signed in securely, auto-save in-progress
                exam answers against power/network cuts, and remember your revision notes and
                preferences.
              </p>
            </div>
          </div>
        )}

        {section === 'refund' && (
          <div className="space-y-5">
            <h2 className="text-xl font-bold text-slate-900">
              3. Refund, Cancellation &amp; Billing Policy
            </h2>
            <p>
              In accordance with the{' '}
              <strong>Consumer Protection (E-Commerce) Rules, 2020</strong> and{' '}
              <strong>RBI Digital Payment Guidelines</strong>, we maintain transparent and fair
              billing practices with zero hidden charges.
            </p>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">
                3.1 No Hidden Auto-Renewal Mandates
              </h3>
              <p>
                All Passes on {brand} are one-time fixed-duration purchases (for example, 30 days,
                90 days, or 365 days). We do <strong>not</strong> automatically charge your bank
                account, UPI, or card when your Pass expires. You only pay again if you actively
                choose to renew.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">3.2 Refund Eligibility</h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Failed / Duplicate Payments:</strong> If money was debited from your bank
                  or UPI account due to a gateway timeout without Pass activation, or if you were
                  accidentally charged twice for the same Pass, you are eligible for a{' '}
                  <strong>100% full refund</strong> to the original payment source within{' '}
                  <strong>5–7 business days</strong>.
                </li>
                <li>
                  <strong>48-Hour Unused Pass Window:</strong> Because digital mock test Passes
                  grant immediate access to full test banks, refunds for activated Passes are
                  eligible within <strong>48 hours of purchase</strong> only if zero paid mock tests
                  have been attempted.
                </li>
                <li>
                  <strong>Free Preview Before Purchase:</strong> Learners are encouraged to try our
                  free mock tests and Free Preview Questions before buying a Pass so you can verify
                  interface and question quality upfront.
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">3.3 How to Request a Refund</h3>
              <p>
                Email <strong>{supportEmail}</strong> with your registered email address, Razorpay
                Payment ID / Order ID, and date of purchase. Verified refunds are initiated to your
                original UPI/card/bank method within 48 business hours and reflect within 5–7
                working days depending on your bank.
              </p>
            </div>
          </div>
        )}

        {section === 'grievance' && (
          <div className="space-y-5">
            <h2 className="text-xl font-bold text-slate-900">
              4. Grievance Redressal &amp; Nodal Contact (India)
            </h2>
            <p>
              In compliance with the{' '}
              <strong>
                Information Technology (Intermediary Guidelines and Digital Media Ethics Code)
                Rules, 2021
              </strong>
              , the <strong>Consumer Protection (E-Commerce) Rules, 2020</strong>, and the{' '}
              <strong>DPDP Act, 2023</strong>, any learner or visitor may contact our Grievance
              Officer regarding billing issues, privacy requests, copyright concerns, or
              inappropriate community comments.
            </p>

            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-[#1D4ED8]">
                Designated Grievance Officer Desk
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <p className="text-slate-500">Platform / Entity</p>
                  <p className="font-semibold text-slate-900 mt-0.5">
                    {brand} ({domain})
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Working Hours</p>
                  <p className="font-semibold text-slate-900 mt-0.5">{supportHours}</p>
                </div>
                <div className="flex items-start gap-2">
                  <Mail className="w-4 h-4 text-[#1D4ED8] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-slate-500">Grievance Email</p>
                    <p className="font-mono font-semibold text-slate-900 mt-0.5">{supportEmail}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Phone className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-slate-500">Support Helpline</p>
                    <p className="font-mono font-semibold text-slate-900 mt-0.5">{supportPhone}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">Statutory Resolution Timelines</h3>
              <ul className="list-disc pl-5 space-y-1.5">
                <li>
                  <strong>Acknowledgment:</strong> Every grievance receives a ticket acknowledgment
                  within <strong>24 hours</strong> of receipt.
                </li>
                <li>
                  <strong>Resolution:</strong> Standard billing, technical, and privacy grievances
                  are resolved within <strong>15 days</strong> from the date of receipt (and urgent
                  harmful content takedown requests within <strong>24–72 hours</strong> per IT
                  Rules, 2021).
                </li>
              </ul>
            </div>
          </div>
        )}

        {section === 'disclaimer' && (
          <div className="space-y-5">
            <h2 className="text-xl font-bold text-slate-900">
              5. Independent Exam Preparation Disclaimer
            </h2>
            <div className="p-5 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-950 space-y-2">
              <p className="font-bold text-sm">
                Non-Affiliation Notice (Government &amp; Banking Examinations)
              </p>
              <p className="text-xs leading-relaxed">
                <strong>{brand}</strong> ({domain}) is an independent private educational technology
                platform created solely to assist aspirants with practice mock tests, sectional
                drills, and performance analytics. We are <strong>NOT</strong> affiliated with,
                authorized by, endorsed by, or officially connected to the{' '}
                <strong>
                  Institute of Banking Personnel Selection (IBPS), State Bank of India (SBI),
                  Reserve Bank of India (RBI), Staff Selection Commission (SSC), Union Public
                  Service Commission (UPSC), Railway Recruitment Boards (RRB), NABARD
                </strong>
                , or any Central or State Government agency in India.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">Official Exam Notifications</h3>
              <p>
                All exam names, syllabus patterns, and cut-off estimates referenced on {brand} are
                strictly for educational guidance and practice simulation. Candidates must always
                verify official notifications, eligibility criteria, application deadlines, and
                admit cards directly on the respective official government or recruiting board
                websites.
              </p>
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-bold text-slate-900">No Guarantee of Selection</h3>
              <p>
                Mock test scores, predicted percentiles, and cut-off indicators on {brand} are
                statistical preparation aids based on learner performance pools and do not guarantee
                final selection or exact scores in actual examinations.
              </p>
            </div>
          </div>
        )}
      </article>
    </div>
  );
}
