import { useState } from 'react';
import { Check, ClipboardCopy, ExternalLink } from 'lucide-react';
import { GOOGLE_PRODUCT_LINKS } from '../../lib/googleProductLinks';

interface AdminEnvVarsTabProps {
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const ENV_GROUPS: ReadonlyArray<{
  title: string;
  keys: readonly string[];
  links?: ReadonlyArray<{ label: string; url: string }>;
}> = [
  {
    title: 'Core',
    keys: [
      'ADMIN_EMAILS',
      'APP_URL',
      'ENFORCE_APP_CHECK',
      'FIREBASE_API_KEY',
      'PUBLIC_SITE_URL',
      'VITE_RECAPTCHA_PROVIDER',
      'VITE_RECAPTCHA_SITE_KEY',
    ],
    links: [
      { label: 'Firebase App Check', url: GOOGLE_PRODUCT_LINKS.firebaseAppCheck },
      { label: 'reCAPTCHA', url: GOOGLE_PRODUCT_LINKS.recaptchaAdmin },
    ],
  },
  {
    title: 'Payments',
    keys: [
      'RAZORPAY_KEY_ID',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_PLAN_MONTHLY_PRO',
      'RAZORPAY_PLAN_MONTHLY_STARTER',
      'RAZORPAY_PLAN_QUARTERLY_PRO',
      'RAZORPAY_WEBHOOK_SECRET',
      'VITE_PAYMENT_VERIFY_ENDPOINT',
      'VITE_RAZORPAY_KEY_ID',
    ],
  },
  {
    title: 'Push',
    keys: [
      'VAPID_PRIVATE_KEY',
      'VAPID_PUBLIC_KEY',
      'VAPID_SUBJECT',
    ],
  },
  {
    title: 'Maps & AI',
    keys: [
      'GEMINI_API_KEY',
      'GOOGLE_MAPS_API_KEY',
      'VITE_GOOGLE_MAPS_API_KEY',
    ],
    links: [
      { label: 'Maps API', url: GOOGLE_PRODUCT_LINKS.mapsCredentials },
      { label: 'AI Studio', url: GOOGLE_PRODUCT_LINKS.aiStudioKeys },
    ],
  },
];

const ALL_KEYS = ENV_GROUPS.flatMap((g) => g.keys);

export function AdminEnvVarsTab({ onNotify }: AdminEnvVarsTabProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = (text: string, marker: string, msg: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedKey(marker);
        onNotify(msg);
        window.setTimeout(() => {
          setCopiedKey((prev) => (prev === marker ? null : prev));
        }, 1600);
      })
      .catch(() => onNotify('Could not copy.', 'error'));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
          Env Vars
        </h2>
        <button
          type="button"
          onClick={() => copyText(ALL_KEYS.map((k) => `${k}=`).join('\n'), '__all__', 'Copied all variable names.')}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
        >
          {copiedKey === '__all__' ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
          Copy All
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {ENV_GROUPS.map((group) => (
          <section
            key={group.title}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
          >
            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {group.title}
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {group.keys.length}
                </span>
              </div>
              {group.links && group.links.length > 0 && (
                <div className="flex items-center gap-2.5 shrink-0">
                  {group.links.map((lk) => (
                    <a
                      key={lk.label}
                      href={lk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                    >
                      {lk.label}
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  ))}
                </div>
              )}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {group.keys.map((key) => (
                <div
                  key={key}
                  className="px-4 py-2 flex items-center justify-between gap-2"
                >
                  <code className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate">
                    {key}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(key, key, `Copied ${key}.`)}
                    aria-label={`Copy ${key}`}
                    className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                  >
                    {copiedKey === key ? <Check className="w-3 h-3 text-emerald-600" /> : <ClipboardCopy className="w-3 h-3" />}
                    Copy
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
