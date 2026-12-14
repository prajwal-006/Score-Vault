import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Crown,
  IndianRupee,
  Loader2,
  Mail,
  Shield,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { PatronPerksRecord, UserProfile, VaultPatronEntry } from '../types/platform';
import {
  launchScoreVaultCheckout,
  PATRON_TIERS,
  resolvePatronTierForAmount,
  type PatronTierConfig,
  type ScoreVaultCheckoutSuccessResult,
} from '../utils/razorpayEngine';
import {
  buildVaultSupportReceiptEmail,
  type SendGmailMessageInput,
} from '../lib/gmailService';
import { GmailConfirmModal } from './GmailConfirmModal';
import { PatronTierBadge } from './PatronBadge';
import { TACTILE_HOVER, TACTILE_TAP } from './MotionPrimitives';

interface FuelVaultModalProps {
  isOpen: boolean;
  profile: UserProfile | null;
  patronPerks?: PatronPerksRecord | null;
  vaultPatrons?: VaultPatronEntry[];
  onClose: () => void;
  onRequireAuth?: () => void;
  onSuccessToast?: (message: string) => void;
}

const STAR_BURST_PARTICLES = Array.from({ length: 14 }, (_, idx) => {
  const angle = (idx / 14) * Math.PI * 2;
  const radius = 56 + (idx % 3) * 18;
  return {
    id: idx,
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
    delay: (idx % 4) * 0.035,
    color: idx % 3 === 0 ? '#FACC15' : idx % 3 === 1 ? '#4A7C59' : '#34D399',
  };
});

export function FuelVaultModal({
  isOpen,
  profile,
  patronPerks,
  vaultPatrons = [],
  onClose,
  onRequireAuth,
  onSuccessToast,
}: FuelVaultModalProps) {
  const [selectedAmount, setSelectedAmount] = useState<number>(99);
  const [customInput, setCustomInput] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [celebrationResult, setCelebrationResult] =
    useState<ScoreVaultCheckoutSuccessResult | null>(null);
  const [gmailDraft, setGmailDraft] = useState<SendGmailMessageInput | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCelebrationResult(null);
    setGmailDraft(null);
    setBusy(false);
  }, [isOpen]);

  const effectiveAmount = useMemo(() => {
    const parsed = Math.floor(Number(customInput));
    if (customInput.trim() && Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return selectedAmount;
  }, [customInput, selectedAmount]);

  const previewTier: PatronTierConfig = useMemo(
    () => resolvePatronTierForAmount(effectiveAmount),
    [effectiveAmount]
  );

  const wallOfGuardians = useMemo(() => {
    const seen = new Set<string>();
    return vaultPatrons
      .filter((entry) => entry.tierId === 'vault_guardian')
      .filter((entry) => {
        const key = entry.uid || entry.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 12);
  }, [vaultPatrons]);

  const handleLaunchFuel = async () => {
    setError(null);
    if (effectiveAmount < 10) {
      setError('Minimum Vault Fuel amount is ₹10.');
      return;
    }
    if (effectiveAmount > 100000) {
      setError('Please enter an amount up to ₹1,00,000.');
      return;
    }

    setBusy(true);
    const tier = resolvePatronTierForAmount(effectiveAmount);
    const started = await launchScoreVaultCheckout({
      paymentType: 'vault_fuel',
      itemId: `vault_fuel_${tier.id}`,
      title: `Fuel the Vault — ${tier.title}`,
      description: `Voluntary platform & server support (${tier.badgeLabel} Patron Perk)`,
      amountINR: effectiveAmount,
      profile,
      metadata: {
        tierId: tier.id,
        tierLabel: tier.badgeLabel,
      },
      onRequireAuth: () => {
        setBusy(false);
        onClose();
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
        setCelebrationResult(result);
        onSuccessToast?.(
          `Vault Fueled (₹${result.amountINR})! ${result.patronTier?.badgeLabel || 'Patron'} perks are now live.`
        );
      },
    });

    if (!started) {
      setBusy(false);
    }
  };

  return (
    <>
      <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fuel-vault-modal-title"
          onClick={() => {
            if (!busy) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl my-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#4A7C59] text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Zap className="w-5 h-5 fill-current" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="fuel-vault-modal-title"
                    className="font-display text-lg font-extrabold tracking-tight flex items-center gap-2"
                  >
                    <span>Fuel the Vault</span>
                    <span className="text-[#FACC15]">⚡</span>
                  </h2>
                  <p className="text-xs text-slate-300 truncate">
                    Voluntary server &amp; platform support — unlock cosmetic Patron perks
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                aria-label="Close Fuel the Vault"
                className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 max-h-[82vh] overflow-y-auto space-y-5">
              {celebrationResult ? (
                /* Elastic Star-Burst Celebration State */
                <div className="py-6 text-center space-y-5">
                  <div className="relative w-32 h-32 mx-auto flex items-center justify-center">
                    {STAR_BURST_PARTICLES.map((p) => (
                      <motion.span
                        key={p.id}
                        initial={{ opacity: 1, scale: 0.2, x: 0, y: 0 }}
                        animate={{
                          opacity: [1, 1, 0],
                          scale: [0.3, 1.25, 0.4],
                          x: p.x,
                          y: p.y,
                        }}
                        transition={{
                          duration: 0.95,
                          delay: p.delay,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        style={{ backgroundColor: p.color }}
                        className="absolute w-2.5 h-2.5 rounded-full pointer-events-none"
                      />
                    ))}

                    <motion.div
                      initial={{ scale: 0.4, rotate: -18 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: 'spring', stiffness: 320, damping: 16 }}
                      className="w-20 h-20 rounded-2xl bg-gradient-to-br from-[#4A7C59] to-emerald-600 text-white flex items-center justify-center shadow-lg border-2 border-amber-300"
                    >
                      <CheckCircle2 className="w-10 h-10" />
                    </motion.div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-center">
                      <PatronTierBadge tierId={celebrationResult.patronTier?.id} />
                    </div>
                    <h3 className="font-display text-2xl font-extrabold text-slate-950 dark:text-white">
                      Vault Fueled — Thank You!
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                      Your ₹{celebrationResult.amountINR.toLocaleString('en-IN')} boost helps keep
                      ScoreVault fast, calm, and packed with quality mocks.
                    </p>
                  </div>

                  {celebrationResult.patronTier && (
                    <div className="rounded-xl border border-[#4A7C59]/30 bg-[#4A7C59]/5 dark:bg-[#4A7C59]/10 p-4 text-left max-w-md mx-auto space-y-2">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#2E553A] dark:text-emerald-300">
                        Unlocked Perks Active Now
                      </p>
                      <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                        {celebrationResult.patronTier.perks.map((perk) => (
                          <li key={perk} className="flex items-center gap-2">
                            <Sparkles className="w-3.5 h-3.5 text-[#4A7C59] shrink-0" />
                            <span>{perk}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        Receipt ID: {celebrationResult.paymentId}
                      </p>
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                    <motion.button
                      type="button"
                      whileHover={TACTILE_HOVER}
                      whileTap={TACTILE_TAP}
                      onClick={() =>
                        setGmailDraft(
                          buildVaultSupportReceiptEmail({
                            recipientName: profile?.displayName || 'Supporter',
                            recipientEmail: profile?.email || '',
                            amountINR: celebrationResult.amountINR,
                            tierLabel:
                              celebrationResult.patronTier?.badgeLabel || 'Vault Supporter',
                            paymentId: celebrationResult.paymentId,
                          })
                        )
                      }
                      className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-white text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Mail className="w-4 h-4 text-[#4A7C59]" />
                      <span>Email Receipt via Gmail</span>
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={TACTILE_HOVER}
                      whileTap={TACTILE_TAP}
                      onClick={onClose}
                      className="px-6 py-2.5 rounded-xl bg-[#4A7C59] hover:bg-[#3d674a] text-white text-sm font-bold transition-colors cursor-pointer"
                    >
                      Back to ScoreVault
                    </motion.button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Current Patron Status Banner (if already a Patron) */}
                  {patronPerks && patronPerks.tierId !== 'none' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-[#4A7C59]/10 dark:bg-[#4A7C59]/15 border border-[#4A7C59]/30">
                      <div className="flex items-center gap-2">
                        <PatronTierBadge tierId={patronPerks.tierId} />
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          Total Vault Fuel:{' '}
                          <strong className="font-mono tabular-nums">
                            ₹{patronPerks.totalFuelINR.toLocaleString('en-IN')}
                          </strong>
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-[#2E553A] dark:text-emerald-300">
                        All earned perks stay permanently unlocked
                      </span>
                    </div>
                  )}

                  {/* 4 Gamified Patron Tier Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {PATRON_TIERS.map((tier) => {
                      const isSelected =
                        !customInput.trim() && selectedAmount === tier.suggestedAmountINR;
                      const isGuardian = tier.id === 'vault_guardian';
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          onClick={() => {
                            setCustomInput('');
                            setSelectedAmount(tier.suggestedAmountINR);
                            setError(null);
                          }}
                          className={`text-left p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                            isSelected
                              ? isGuardian
                                ? 'border-amber-400 bg-amber-50/70 dark:bg-amber-500/10 ring-2 ring-amber-400/40'
                                : 'border-[#4A7C59] bg-[#4A7C59]/8 dark:bg-[#4A7C59]/15 ring-2 ring-[#4A7C59]/30'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-extrabold text-slate-950 dark:text-white flex items-center gap-1.5">
                                <span>{tier.emoji}</span>
                                <span>{tier.title}</span>
                              </p>
                              <p className="text-[11px] font-bold text-[#4A7C59] dark:text-emerald-400 mt-0.5">
                                {tier.badgeLabel}
                              </p>
                            </div>
                            <span className="font-mono text-base font-extrabold text-slate-950 dark:text-white tabular-nums shrink-0">
                              ₹{tier.suggestedAmountINR}
                              {isGuardian ? '+' : ''}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {tier.perkSummary}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom Amount Input (Min ₹10) */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="vault-fuel-custom-amount"
                        className="text-xs font-bold text-slate-700 dark:text-slate-200"
                      >
                        Or enter a custom Vault Fuel amount (min ₹10)
                      </label>
                      <span className="text-[11px] font-semibold text-[#4A7C59] dark:text-emerald-400">
                        Unlocks: {previewTier.emoji} {previewTier.badgeLabel}
                      </span>
                    </div>
                    <div className="relative">
                      <IndianRupee className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="vault-fuel-custom-amount"
                        type="number"
                        min={10}
                        max={100000}
                        step={1}
                        value={customInput}
                        onChange={(e) => {
                          setCustomInput(e.target.value);
                          setError(null);
                        }}
                        placeholder={`Custom amount (currently ₹${effectiveAmount})`}
                        className="w-full h-10 pl-9 pr-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono font-bold text-slate-950 dark:text-white placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#4A7C59]"
                      />
                    </div>
                  </div>

                  {error && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs font-semibold text-rose-700 dark:text-rose-300">
                      {error}
                    </div>
                  )}

                  {/* Primary Action */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug max-w-xs">
                      100% voluntary server support. Strictly cosmetic perks — zero exam score or
                      ranking advantage.
                    </p>
                    <motion.button
                      type="button"
                      whileHover={busy ? undefined : TACTILE_HOVER}
                      whileTap={busy ? undefined : TACTILE_TAP}
                      disabled={busy}
                      onClick={() => void handleLaunchFuel()}
                      className="h-11 px-6 rounded-xl bg-[#4A7C59] hover:bg-[#3d674a] disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Opening Razorpay…</span>
                        </>
                      ) : (
                        <>
                          <Zap className="w-4 h-4 fill-current" />
                          <span>
                            Fuel ₹{Math.max(10, effectiveAmount).toLocaleString('en-IN')} Now
                          </span>
                        </>
                      )}
                    </motion.button>
                  </div>

                  {/* Public Wall of Vault Guardians Strip */}
                  <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                        <Crown className="w-3.5 h-3.5 text-amber-500" />
                        <span>Wall of Vault Guardians</span>
                      </p>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        ₹199+ Founding Patrons
                      </span>
                    </div>
                    {wallOfGuardians.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {wallOfGuardians.map((guardian) => (
                          <div
                            key={guardian.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-300/70 dark:border-amber-500/40 bg-amber-50/70 dark:bg-amber-500/10 text-xs"
                          >
                            <Crown className="w-3 h-3 text-amber-600 dark:text-amber-300 shrink-0" />
                            <span className="font-bold text-slate-900 dark:text-amber-100">
                              {guardian.username ? `@${guardian.username}` : guardian.displayName}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 rounded-lg px-3 py-2.5">
                        <Shield className="w-4 h-4 text-[#4A7C59] shrink-0" />
                        <span>
                          Be the first Founding Vault Guardian to claim your gold-trimmed spot here.
                        </span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
      <GmailConfirmModal
        isOpen={Boolean(gmailDraft)}
        draft={gmailDraft}
        heading="Send Contribution Receipt via Gmail"
        onClose={() => setGmailDraft(null)}
        onSent={({ to }) => onSuccessToast?.(`Confirmation receipt sent to ${to} via Gmail.`)}
      />
    </>
  );
}
