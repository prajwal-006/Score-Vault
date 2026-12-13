import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Flame,
  HeartHandshake,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { fetchPaymentConfig, loadRazorpayCheckoutScript } from '../lib/platformService';
import { TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';
import type { UserProfile } from '../types/platform';

interface DonateModalProps {
  isOpen: boolean;
  profile: UserProfile | null;
  siteTitle?: string;
  onClose: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'error') => void;
}

interface RazorpayWindow {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
}

interface DonationReceipt {
  receiptId: string;
  amountInr: number;
  donorName: string;
  message: string;
  provider: 'razorpay' | 'demo';
}

export function DonateModal({
  isOpen,
  profile,
  siteTitle = 'Score Vault',
  onClose,
  onNotify,
}: DonateModalProps) {
  const [amountInput, setAmountInput] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<DonationReceipt | null>(null);
  const [razorpayConfigured, setRazorpayConfigured] = useState(false);

  // Automatically fetch donor identity from the signed-in profile
  const autoDonorName =
    profile?.displayName?.trim() ||
    (profile?.username ? `@${profile.username}` : '') ||
    'ScoreVault Supporter';

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setReceipt(null);
    setAmountInput('');
    setNote('');
    void fetchPaymentConfig()
      .then((cfg) => setRazorpayConfigured(cfg.razorpayConfigured))
      .catch(() => setRazorpayConfigured(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const parsedAmount = Number(amountInput.replace(/[^0-9]/g, ''));
  const finalAmountInr =
    amountInput.trim().length > 0 && Number.isFinite(parsedAmount)
      ? Math.floor(parsedAmount)
      : 0;

  const handlePay = async () => {
    setError(null);
    if (!Number.isFinite(finalAmountInr) || finalAmountInr < 1 || finalAmountInr > 100000) {
      setError('Please enter a valid amount in ₹ (between ₹1 and ₹1,00,000).');
      return;
    }

    setProcessing(true);
    try {
      const orderResp = await fetch('/api/donations/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountInr: finalAmountInr,
          donorName: autoDonorName,
          message: note.trim(),
        }),
      });
      const orderData = (await orderResp.json()) as {
        error?: string;
        mode?: 'razorpay' | 'demo';
        orderId?: string;
        amount?: number;
        amountInr?: number;
        currency?: string;
        keyId?: string | null;
      };

      if (!orderResp.ok || !orderData.orderId) {
        throw new Error(orderData.error || 'Could not initiate Razorpay checkout.');
      }

      if (orderData.mode === 'demo' || !orderData.keyId) {
        const verifyResp = await fetch('/api/donations/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'demo', orderId: orderData.orderId }),
        });
        const verified = (await verifyResp.json()) as DonationReceipt & {
          verified?: boolean;
          error?: string;
        };
        if (!verifyResp.ok || !verified.verified) {
          throw new Error(verified.error || 'Donation confirmation failed.');
        }
        setReceipt(verified);
        onNotify?.(
          `Thank you for donating ₹${verified.amountInr.toLocaleString('en-IN')} for the Education Revolution!`,
          'success'
        );
        setProcessing(false);
        return;
      }

      await loadRazorpayCheckoutScript();
      const Rzp = (window as unknown as RazorpayWindow).Razorpay;
      if (!Rzp) {
        throw new Error('Razorpay checkout could not load. Please retry.');
      }

      const rzp = new Rzp({
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency || 'INR',
        name: `${siteTitle} · Education Revolution`,
        description: 'Donate for Education Revolution',
        order_id: orderData.orderId,
        prefill: {
          name: autoDonorName,
          email: profile?.email || '',
          contact: profile?.phone || '',
        },
        notes: note.trim() ? { note: note.trim() } : undefined,
        theme: { color: '#0F172A' },
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyResp = await fetch('/api/donations/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                mode: 'razorpay',
                orderId: response.razorpay_order_id,
                paymentId: response.razorpay_payment_id,
                signature: response.razorpay_signature,
              }),
            });
            const verified = (await verifyResp.json()) as DonationReceipt & {
              verified?: boolean;
              error?: string;
            };
            if (!verifyResp.ok || !verified.verified) {
              throw new Error(verified.error || 'Payment verification failed.');
            }
            setReceipt(verified);
            onNotify?.(
              `Thank you for donating ₹${verified.amountInr.toLocaleString('en-IN')} for the Education Revolution!`,
              'success'
            );
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Verification failed.');
          } finally {
            setProcessing(false);
          }
        },
        modal: {
          ondismiss: () => setProcessing(false),
        },
      });
      rzp.open();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process donation.');
      setProcessing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="donate-modal-title"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* Mission Header */}
        <div className="relative bg-[#0F172A] text-white px-6 py-5 border-b border-slate-800">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#FACC15] to-transparent"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#FACC15]">
                <Flame className="w-3.5 h-3.5" />
                <span>Education Revolution</span>
              </p>
              <h2
                id="donate-modal-title"
                className="font-display text-xl font-extrabold tracking-tight text-white"
              >
                Donate for Education Revolution
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Contribute any amount you wish to help build accessible, exam-grade preparation for
                every learner.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close donation window"
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6">
          <AnimatePresence mode="wait">
            {receipt ? (
              <motion.div
                key="donate-receipt"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-center space-y-5 py-2"
              >
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    Contribution Received
                  </p>
                  <h3 className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white">
                    Thank You, {receipt.donorName}!
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Your contribution of{' '}
                    <span className="font-mono font-extrabold text-[#0F172A] dark:text-[#FACC15]">
                      ₹{receipt.amountInr.toLocaleString('en-IN')}
                    </span>{' '}
                    supports the Education Revolution.
                  </p>
                </div>

                <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 text-xs text-left space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Receipt ID</span>
                    <span className="font-mono font-bold text-[#0F172A] dark:text-white">
                      {receipt.receiptId}
                    </span>
                  </div>
                  {receipt.message && (
                    <p className="pt-2 border-t border-slate-200/70 dark:border-slate-800 text-slate-600 dark:text-slate-300 italic">
                      &ldquo;{receipt.message}&rdquo;
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full h-11 rounded-xl bg-[#0F172A] hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] text-[#FACC15] dark:text-[#0F172A] text-sm font-extrabold transition-colors cursor-pointer"
                >
                  Done
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="donate-form"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="space-y-4"
              >
                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Amount (₹) *
                  </span>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-base font-extrabold text-slate-500">
                      ₹
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      autoFocus
                      value={amountInput}
                      onChange={(e) => {
                        setAmountInput(e.target.value);
                        setError(null);
                      }}
                      placeholder="Enter any amount"
                      className="w-full h-12 pl-8 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-base font-mono font-bold text-[#0F172A] dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                    />
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Note (Optional)
                  </span>
                  <input
                    type="text"
                    maxLength={180}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Add a short note..."
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#0F172A] dark:focus:border-[#FACC15]"
                  />
                </label>

                {error && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-xl px-3.5 py-2.5">
                    {error}
                  </p>
                )}

                <motion.button
                  type="button"
                  disabled={processing}
                  whileHover={TACTILE_HOVER}
                  whileTap={TACTILE_TAP}
                  onClick={() => void handlePay()}
                  className="w-full h-12 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-[#0F172A] font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  {processing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <HeartHandshake className="w-4 h-4" />
                  )}
                  <span>
                    {processing
                      ? 'Opening Razorpay...'
                      : finalAmountInr > 0
                      ? `Pay ₹${finalAmountInr.toLocaleString('en-IN')} via Razorpay`
                      : 'Pay via Razorpay'}
                  </span>
                </motion.button>

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      {razorpayConfigured
                        ? 'Direct Razorpay UPI & Cards Checkout'
                        : 'Razorpay Checkout'}
                    </span>
                  </span>
                  <span className="truncate max-w-[150px] text-right">
                    As {autoDonorName}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
}
