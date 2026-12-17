import { useState } from 'react';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import type { GradedResult, MockTest } from '../types/platform';

interface ShareScorecardModalProps {
  isOpen: boolean;
  siteTitle: string;
  domain: string;
  examName: string;
  test: MockTest;
  result: GradedResult;
  onClose: () => void;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

export function ShareScorecardModal({
  isOpen,
  siteTitle,
  domain,
  examName,
  test,
  result,
  onClose,
}: ShareScorecardModalProps) {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const resolvedDomain = (
    typeof window !== 'undefined' && window.location.host
      ? window.location.host
      : domain || 'scorevault.web.app'
  ).replace(/^https?:\/\//i, '');
  const resolvedShareUrl =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : `https://${resolvedDomain}`;

  const shareText = [
    `🏆 ${siteTitle} Scorecard (${resolvedDomain})`,
    `📘 ${examName} — ${test.title}`,
    `📊 Score: ${result.score}/${result.maxScore} (${result.clearedCutoff ? '✅ Cleared Cutoff' : `Target Cutoff: ${result.expectedCutoff}`})`,
    `🎯 Accuracy: ${result.accuracyPct}% | Percentile: ${result.percentile}%ile (Rank #${result.rank}/${result.totalCandidates})`,
    `✔️ ${result.correctCount} Correct · ❌ ${result.incorrectCount} Wrong · ⏭️ ${result.skippedCount} Skipped · ⏱️ ${formatDuration(result.durationSeconds)}`,
    `Practice latest-trend mocks at ${resolvedShareUrl}`,
  ].join('\n');

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = shareText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleDownloadPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clean cobalt-and-slate editorial card background
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, 1200, 630);

    // Top cobalt accent bar
    ctx.fillStyle = '#1D4ED8';
    ctx.fillRect(0, 0, 1200, 12);

    // White inner card surface
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(48, 48, 1104, 534, 24);
    ctx.fill();

    // Brand header
    ctx.fillStyle = '#1D4ED8';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(siteTitle, 92, 112);

    ctx.fillStyle = '#64748B';
    ctx.font = '500 20px monospace';
    ctx.fillText(resolvedDomain, 92, 144);

    // Cutoff badge text
    ctx.fillStyle = result.clearedCutoff ? '#059669' : '#D97706';
    ctx.font = 'bold 22px sans-serif';
    const badgeLabel = result.clearedCutoff
      ? `CLEARED CUTOFF (${result.expectedCutoff})`
      : `EXPECTED CUTOFF: ${result.expectedCutoff}`;
    const badgeW = ctx.measureText(badgeLabel).width;
    ctx.fillText(badgeLabel, 1108 - badgeW, 118);

    // Test title & exam name
    ctx.fillStyle = '#475569';
    ctx.font = '600 20px sans-serif';
    ctx.fillText(examName.toUpperCase(), 92, 206);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 34px sans-serif';
    const titleClipped = test.title.length > 52 ? `${test.title.slice(0, 49)}...` : test.title;
    ctx.fillText(titleClipped, 92, 250);

    // Divider
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(92, 282);
    ctx.lineTo(1108, 282);
    ctx.stroke();

    // 4 KPI Boxes
    const metrics = [
      {
        label: 'FINAL SCORE',
        value: `${result.score} / ${result.maxScore}`,
        color: '#0F172A',
      },
      {
        label: 'PERCENTILE & RANK',
        value: `${result.percentile}%ile · #${result.rank}`,
        color: '#1D4ED8',
      },
      {
        label: 'ACCURACY',
        value: `${result.accuracyPct}%`,
        color: '#059669',
      },
      {
        label: 'TIME TAKEN',
        value: formatDuration(result.durationSeconds),
        color: '#0F172A',
      },
    ];

    metrics.forEach((m, idx) => {
      const x = 92 + idx * 258;
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.roundRect(x, 314, 240, 148, 16);
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#64748B';
      ctx.font = '600 15px sans-serif';
      ctx.fillText(m.label, x + 20, 356);

      ctx.fillStyle = m.color;
      ctx.font = 'bold 30px monospace';
      ctx.fillText(m.value, x + 20, 412);
    });

    // Footer breakdown
    ctx.fillStyle = '#334155';
    ctx.font = '600 20px monospace';
    ctx.fillText(
      `Correct: ${result.correctCount}   |   Wrong: ${result.incorrectCount}   |   Skipped: ${result.skippedCount}   |   Avg Speed: ${result.avgTimePerQuestion}s/Q`,
      92,
      528
    );

    const url = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = url;
    link.download = `scorevault-${test.id}-scorecard.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Share ScoreVault Scorecard"
    >
      <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-[#1D4ED8] dark:text-[#FACC15]" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Share My Scorecard</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Visual Scorecard Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-[#0F172A] text-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-display font-bold text-base text-white">
                {siteTitle}{' '}
                <span className="font-mono text-[11px] font-normal text-slate-400">
                  · {resolvedDomain}
                </span>
              </span>
              <span
                className={`font-semibold ${
                  result.clearedCutoff ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {result.clearedCutoff ? 'Cleared Cutoff' : `Cutoff ${result.expectedCutoff}`}
              </span>
            </div>

            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">{examName}</p>
              <p className="text-base font-bold text-white mt-0.5 leading-snug">{test.title}</p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 pt-1 text-center">
              <div className="rounded-lg bg-slate-800/80 p-2.5">
                <p className="text-[10px] text-slate-400">Score</p>
                <p className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                  {result.score}/{result.maxScore}
                </p>
              </div>
              <div className="rounded-lg bg-slate-800/80 p-2.5">
                <p className="text-[10px] text-slate-400">Percentile</p>
                <p className="font-mono text-base font-bold text-blue-400 tabular-nums mt-0.5">
                  {result.percentile}%ile
                </p>
              </div>
              <div className="rounded-lg bg-slate-800/80 p-2.5">
                <p className="text-[10px] text-slate-400">Accuracy</p>
                <p className="font-mono text-base font-bold text-emerald-400 tabular-nums mt-0.5">
                  {result.accuracyPct}%
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-300 pt-1 border-t border-slate-800 tabular-nums">
              <span>Rank #{result.rank} of {result.totalCandidates}</span>
              <span>
                {result.correctCount}C · {result.incorrectCount}W · {result.skippedCount}S ·{' '}
                {formatDuration(result.durationSeconds)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4" />
                  Copied for WhatsApp / Telegram!
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Copy WhatsApp / Telegram Summary
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadPng}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download PNG Card
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
