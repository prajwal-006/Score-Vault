import { useState } from 'react';
import { CheckCircle2, HeartHandshake, Loader2, Mail } from 'lucide-react';
import type { UserProfile } from '../types/platform';
import {
  launchScoreVaultCheckout,
  resolvePatronTierForAmount,
  type ScoreVaultCheckoutSuccessResult,
} from '../utils/razorpayEngine';
import {
  buildVaultSupportReceiptEmail,
  type SendGmailMessageInput,
} from '../lib/gmailService';
import { GmailConfirmModal } from './GmailConfirmModal';

interface DonateEducationBoxProps {
  profile: UserProfile | null;
  onRequireAuth?: () => void;
  onSuccessToast?: (message: string) => void;
  compact?: boolean;
}

const PRESET_AMOUNTS = [100, 250, 500] as const;

export function DonateEducationBox({
  profile,
  onRequireAuth,
  onSuccessToast,
  compact = false,
}: DonateEducationBoxProps) {
  const [selected, setSelected] = useState<number>(250);
  const [customAmt, setCustomAmt] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ScoreVaultCheckoutSuccessResult | null>(null);
  const [gmailDraft, setGmailDraft] = useState<SendGmailMessageInput | null>(null);

  const handleSelectPreset = (amt: number) => {
    setCustomAmt('');
    setSelected(amt);
    setError(null);
  };

  const handleCustomChange = (val: string) => {
    setCustomAmt(val);
    const parsed = Math.floor(Number(val));
    setSelected(Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
    setError(null);
  };

  const handlePayNow = async () => {
    setError(null);
    if (selected < 10) {
      setError('Minimum platform support amount is ₹10.');
      return;
    }
    if (selected > 100000) {
      setError('Please enter an amount up to ₹1,00,000.');
      return;
    }

    setBusy(true);
    const tier = resolvePatronTierForAmount(selected);
    const started = await launchScoreVaultCheckout({
      paymentType: 'vault_fuel',
      itemId: `vault_support_${selected}`,
      title: `Back the Vault — Support SCORE VAULT (₹${selected})`,
      description: 'Voluntary educational platform & free mock-test hosting support',
      amountINR: selected,
      profile,
      metadata: {
        tierId: tier.id,
        tierLabel: tier.badgeLabel,
        amountPaise: selected * 100,
      },
      onRequireAuth: () => {
        setBusy(false);
        onRequireAuth?.();
      },
      onDismiss: () => {
        setBusy(false);
      },
      onFailure: (msg) => {
        setBusy(false);
        setError(msg);
      },
      onSuccess: (result) => {
        setBusy(false);
        setReceipt(result);
        onSuccessToast?.(`Thank you for backing SCORE VAULT (₹${result.amountINR})!`);
      },
    });

    if (!started) {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        compact
          ? 'space-y-3'
          : 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4'
      }
    >
      {!compact && (
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <HeartHandshake className="w-4 h-4 text-[#4A7C59] dark:text-emerald-400" />
            <span>Back the Vault — Support SCORE VAULT</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Optional platform support to keep Free Sample Mock Tests and Monthly Free All-India Mock
            Tests running smoothly. Separate from fixed course fees.
          </p>
        </div>
      )}

      {receipt ? (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-slate-900 dark:text-white">
                Thank you for backing SCORE VAULT (₹{receipt.amountINR.toLocaleString('en-IN')})!
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Receipt ID: {receipt.paymentId}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setGmailDraft(
                  buildVaultSupportReceiptEmail({
                    recipientName: profile?.displayName || 'Supporter',
                    recipientEmail: profile?.email || '',
                    amountINR: receipt.amountINR,
                    tierLabel: receipt.patronTier?.badgeLabel || 'Vault Backer',
                    paymentId: receipt.paymentId,
                  })
                )
              }
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-[#4A7C59]" />
              <span>Email Receipt</span>
            </button>
            <button
              type="button"
              onClick={() => setReceipt(null)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {PRESET_AMOUNTS.map((amt) => {
              const isActive = !customAmt.trim() && selected === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  onClick={() => handleSelectPreset(amt)}
                  className={`px-3.5 py-2 rounded-md border text-sm font-mono tabular-nums transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[#111827] dark:border-[#FACC15] bg-[#f3f4f6] dark:bg-slate-800 text-[#111827] dark:text-[#FACC15] font-semibold'
                      : 'border-[#d1d5db] dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:border-slate-400'
                  }`}
                >
                  ₹{amt}
                </button>
              );
            })}

            <input
              type="number"
              min={10}
              max={100000}
              value={customAmt}
              onChange={(e) => handleCustomChange(e.target.value)}
              placeholder="₹ Other"
              aria-label="Custom support amount in INR"
              className="w-[104px] px-3 py-2 rounded-md border border-[#d1d5db] dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-white placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-[#111827] dark:focus:border-[#FACC15]"
            />

            <button
              type="button"
              disabled={busy || selected < 10}
              onClick={() => void handlePayNow()}
              className="px-4 py-2 rounded-md bg-[#111827] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-white dark:text-[#0F172A] text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Opening Checkout…</span>
                </>
              ) : (
                <span>{selected > 0 ? `Support ₹${selected}` : 'Support SCORE VAULT'}</span>
              )}
            </button>
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>
          )}
        </div>
      )}

      <GmailConfirmModal
        isOpen={Boolean(gmailDraft)}
        draft={gmailDraft}
        heading="Send Support Receipt via Gmail"
        onClose={() => setGmailDraft(null)}
        onSent={({ to }) => onSuccessToast?.(`Receipt emailed to ${to} via Gmail.`)}
      />
    </div>
  );
}
