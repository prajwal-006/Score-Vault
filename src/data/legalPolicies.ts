import { SCORE_VAULT_BUSINESS } from './scoreVaultCatalog';

export interface PolicyItem {
  heading: string;
  body: string;
}

export const DEFAULT_POLICY_NOTES = {
  terms:
    'Score Vault is an independent exam preparation platform for personal, non-transferable study use. Prepaid passes are billed once in INR with no auto-renewal or hidden fees. Sharing accounts, scraping, copying, or reselling paid questions or notes is prohibited. Content is practice material only and is not affiliated with SBI, IBPS, RBI, UPSC, or any government body.',
  privacy:
    'Score Vault collects only your name, email address, test attempts, scores, active pass records, and payment reference IDs to operate your account and sync your progress. Payments are processed securely via Razorpay and UPI — card numbers, CVV, and UPI PINs are never stored on our servers. We never sell or rent your data. To request account or data deletion, email scorevault47@gmail.com (processed within 7 business days).',
  refund:
    '100% refund is issued for duplicate charges or failed payments where pass access was not activated. Unused prepaid passes are eligible for a full refund within 48 hours of purchase provided no paid test has been attempted. Once a paid test is started or attempted, the digital pass is non-refundable. Email scorevault47@gmail.com with your Order or Payment ID; approved refunds settle to the original payment method within 5–7 business days.',
} as const;

export const TERMS_ITEMS: PolicyItem[] = [
  {
    heading: 'Educational use & accounts',
    body: 'Access is granted for personal, non-transferable exam preparation. Sharing logins, copying, scraping, or reselling questions, solutions, or study notes is strictly prohibited.',
  },
  {
    heading: 'Prepaid INR pricing',
    body: 'All passes are transparent, one-time INR payments with fixed validity periods and zero hidden charges or automatic renewals.',
  },
  {
    heading: 'Independent platform',
    body: SCORE_VAULT_BUSINESS.nonAffiliationStatement,
  },
  {
    heading: 'Availability & updates',
    body: 'Mock tests, syllabus tags, and question sets may be updated periodically to reflect current exam patterns. Scheduled maintenance windows are minimized outside peak test hours.',
  },
  {
    heading: 'Governing law',
    body: 'These terms are governed by the laws of India. Any dispute will be resolved in good faith via support first, under the jurisdiction of Indian courts.',
  },
];

export const PRIVACY_ITEMS: PolicyItem[] = [
  {
    heading: 'Information we collect',
    body: 'Your Google sign-in name and email, mock-test attempts, accuracy and timing analytics, bookmarked questions, active pass status, and payment transaction IDs.',
  },
  {
    heading: 'Payment security',
    body: 'All online payments are processed by Razorpay or direct UPI verification. Score Vault never sees, collects, or stores your card number, CVV, net-banking password, or UPI PIN.',
  },
  {
    heading: 'Offline caching & browser storage',
    body: 'Active exam bundles and preferences may be cached locally in your browser (IndexedDB / localStorage) so timed tests stay smooth during brief network drops.',
  },
  {
    heading: 'No data selling',
    body: 'We never sell, trade, or rent student information to third-party advertisers. Essential data is used strictly to run Score Vault, prevent fraud, and send requested exam or expiry alerts.',
  },
  {
    heading: 'Data export & deletion',
    body: `Email ${SCORE_VAULT_BUSINESS.supportEmail} from your registered address to request a copy of your account records or permanent deletion. Requests are completed within 7 business days.`,
  },
];

export const REFUND_ITEMS: PolicyItem[] = [
  {
    heading: 'Duplicate or failed charges',
    body: 'If your account was charged twice or money was deducted without activating your pass, you receive a 100% refund after transaction verification.',
  },
  {
    heading: 'Unused pass window (48 hours)',
    body: 'If you purchased a pass by mistake and have not started or attempted any paid test inside it, request a full refund within 48 hours of payment.',
  },
  {
    heading: 'Used digital passes',
    body: 'Because full mock tests, answer keys, and PDF notes unlock immediately, passes become non-refundable once any paid test in the pass has been attempted.',
  },
  {
    heading: 'How to request a refund',
    body: `Send an email to ${SCORE_VAULT_BUSINESS.supportEmail} with your registered email, Payment / Order ID, and a short note describing the issue. Our team responds within 24–48 hours (${SCORE_VAULT_BUSINESS.supportHours}).`,
  },
  {
    heading: 'Refund timeline',
    body: 'Approved refunds are initiated back to your original Razorpay / UPI / bank payment source and typically reflect within 5–7 business days.',
  },
];
