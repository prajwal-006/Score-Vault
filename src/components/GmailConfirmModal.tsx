import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  LogOut,
  Mail,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  connectGmail,
  disconnectGmail,
  GmailApiError,
  isValidEmailAddress,
  sendGmailMessage,
  subscribeGmailAuth,
  type SendGmailMessageInput,
} from '../lib/gmailService';

interface GmailConfirmModalProps {
  isOpen: boolean;
  draft: SendGmailMessageInput | null;
  heading?: string;
  onClose: () => void;
  onSent?: (result: { id: string; to: string }) => void;
}

export function GmailConfirmModal({
  isOpen,
  draft,
  heading = 'Confirm & Send Email via Gmail',
  onClose,
  onSent,
}: GmailConfirmModalProps) {
  const [gmailAuth, setGmailAuth] = useState<{ connected: boolean; email: string | null }>({
    connected: false,
    email: null,
  });
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [textBody, setTextBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentInfo, setSentInfo] = useState<{ id: string; to: string } | null>(null);

  useEffect(() => {
    return subscribeGmailAuth(setGmailAuth);
  }, []);

  useEffect(() => {
    if (!isOpen || !draft) return;
    setTo(draft.to);
    setSubject(draft.subject);
    setTextBody(draft.textBody);
    setError(null);
    setSentInfo(null);
    setBusy(false);
    setConnecting(false);
  }, [isOpen, draft]);

  if (!isOpen || !draft) return null;

  const handleConnectGmail = async () => {
    setError(null);
    setConnecting(true);
    try {
      await connectGmail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Gmail.');
    } finally {
      setConnecting(false);
    }
  };

  const handleConfirmSend = async () => {
    setError(null);
    const recipients = Array.from(
      new Set(
        to
          .split(/[\s,;]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
    if (recipients.length === 0 || recipients.some((email) => !isValidEmailAddress(email))) {
      setError('Please enter a valid recipient email address.');
      return;
    }
    if (!subject.trim()) {
      setError('Please enter a subject line.');
      return;
    }
    if (!textBody.trim()) {
      setError('Email content cannot be empty.');
      return;
    }

    setBusy(true);
    try {
      let lastId = '';
      // Always send individually 1-to-1 so no recipient ever sees another recipient's email or details
      for (const recipientEmail of recipients) {
        const res = await sendGmailMessage({
          to: recipientEmail,
          subject: subject.trim(),
          textBody: textBody.trim(),
        });
        lastId = res.id;
      }
      const summaryLabel =
        recipients.length === 1
          ? recipients[0]
          : `${recipients.length} recipients (sent individually)`;
      const info = { id: lastId, to: summaryLabel };
      setSentInfo(info);
      onSent?.(info);
    } catch (err) {
      if (err instanceof GmailApiError && err.requiresReconnect) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to send email via Gmail.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gmail-confirm-modal-title"
      onClick={() => {
        if (!busy && !connecting) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg my-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="gmail-confirm-modal-title"
                className="font-display text-base font-bold tracking-tight truncate"
              >
                {heading}
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                Review the recipient and message below before sending through Gmail
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy || connecting}
            onClick={onClose}
            aria-label="Close Gmail confirmation dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[78vh] overflow-y-auto space-y-4">
          {sentInfo ? (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h4 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                  Email Sent
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Sent to <strong className="font-mono">{sentInfo.to}</strong>.
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 px-5 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-xs font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Gmail Connection Bar */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                {gmailAuth.connected ? (
                  <>
                    <div className="flex items-center gap-2 min-w-0 text-xs">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-slate-600 dark:text-slate-300 truncate">
                        Sending from:{' '}
                        <strong className="font-mono text-slate-900 dark:text-white">
                          {gmailAuth.email}
                        </strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={disconnectGmail}
                      className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <LogOut className="w-3 h-3" />
                      Switch Account
                    </button>
                  </>
                ) : (
                  <>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Connect your Google account to send this confirmation email via Gmail.
                    </div>
                    <button
                      type="button"
                      disabled={connecting || busy}
                      onClick={() => void handleConnectGmail()}
                      className="h-8 px-3 rounded-lg bg-[#0F172A] dark:bg-[#FACC15] text-white dark:text-[#0F172A] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {connecting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Mail className="w-3.5 h-3.5" />
                      )}
                      <span>{connecting ? 'Connecting…' : 'Connect Gmail'}</span>
                    </button>
                  </>
                )}
              </div>

              {/* Recipient & Subject */}
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="gmail-confirm-to"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Recipient Email (To)
                  </label>
                  <input
                    id="gmail-confirm-to"
                    type="text"
                    value={to}
                    onChange={(e) => {
                      setTo(e.target.value);
                      setError(null);
                    }}
                    placeholder="student@example.com"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                  />
                </div>

                <div>
                  <label
                    htmlFor="gmail-confirm-subject"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Subject
                  </label>
                  <input
                    id="gmail-confirm-subject"
                    type="text"
                    value={subject}
                    onChange={(e) => {
                      setSubject(e.target.value);
                      setError(null);
                    }}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                  />
                </div>

                <div>
                  <label
                    htmlFor="gmail-confirm-body"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Message Preview
                  </label>
                  <textarea
                    id="gmail-confirm-body"
                    rows={8}
                    value={textBody}
                    onChange={(e) => {
                      setTextBody(e.target.value);
                      setError(null);
                    }}
                    className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-xs font-mono text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-600/40"
                  />
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Explicit Confirmation Footer */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={busy || connecting}
                  onClick={onClose}
                  className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || connecting}
                  onClick={() => void handleConfirmSend()}
                  className="h-10 px-4 rounded-xl bg-[#4A7C59] hover:bg-[#3d674a] disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Sending via Gmail…</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {gmailAuth.connected ? 'Confirm & Send Email' : 'Connect Gmail & Send'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
