interface ExamBrandMarkProps {
  label: string;
  kind?: 'hub' | 'category' | 'exam' | 'sub_exam' | 'stage' | 'division';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ExamBrandMarkProps['size']>, string> = {
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-11 h-11 rounded-xl',
  lg: 'w-12 h-12 rounded-2xl',
};

const PALETTES = [
  { bg: 'linear-gradient(135deg, #0F766E 0%, #0D9488 100%)', fg: '#FFFFFF', ring: '#99F6E4' },
  { bg: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 100%)', fg: '#FFFFFF', ring: '#BFDBFE' },
  { bg: 'linear-gradient(135deg, #312E81 0%, #4F46E5 100%)', fg: '#FFFFFF', ring: '#C7D2FE' },
  { bg: 'linear-gradient(135deg, #7C2D12 0%, #EA580C 100%)', fg: '#FFFFFF', ring: '#FED7AA' },
  { bg: 'linear-gradient(135deg, #064E3B 0%, #059669 100%)', fg: '#FFFFFF', ring: '#A7F3D0' },
  { bg: 'linear-gradient(135deg, #4C1D95 0%, #7C3AED 100%)', fg: '#FFFFFF', ring: '#DDD6FE' },
  { bg: 'linear-gradient(135deg, #881337 0%, #E11D48 100%)', fg: '#FFFFFF', ring: '#FECDD3' },
  { bg: 'linear-gradient(135deg, #0C4A6E 0%, #0284C7 100%)', fg: '#FFFFFF', ring: '#BAE6FD' },
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function getShortMonogram(label: string): string {
  const words = label
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'EX';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  if (words[0].length <= 4 && words[0] === words[0].toUpperCase()) return words[0];
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

export function ExamBrandMark({
  label,
  kind = 'exam',
  size = 'md',
  className = '',
}: ExamBrandMarkProps) {
  const norm = label.trim().toLowerCase();
  const boxCls = `${SIZE_CLASSES[size]} inline-flex items-center justify-center shrink-0 overflow-hidden shadow-xs select-none ${className}`;

  // SBI — Iconic SBI keyhole circle mark
  if (norm.includes('sbi') || norm.includes('state bank')) {
    return (
      <span
        className={`${boxCls} bg-[#280071]`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 40 40" className="w-[74%] h-[74%]">
          <circle cx="20" cy="20" r="17" fill="#00A9E0" />
          <circle cx="20" cy="18.2" r="5.3" fill="#FFFFFF" />
          <rect x="17.8" y="21.5" width="4.4" height="15.8" fill="#FFFFFF" />
        </svg>
      </span>
    );
  }

  // RBI — Regal navy & gold Reserve Bank emblem
  if (norm.includes('rbi') || norm.includes('reserve bank')) {
    return (
      <span className={`${boxCls} bg-[#0F2942] border border-[#D4AF37]/60`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[78%] h-[78%]">
          <circle cx="20" cy="20" r="16" fill="none" stroke="#D4AF37" strokeWidth="2.2" />
          <circle cx="20" cy="20" r="12" fill="none" stroke="#FDE68A" strokeWidth="1" strokeDasharray="2.5 2" />
          <path d="M20 9 L20 27 M20 12 C16 12 13 14 13 16 C16 15 18 14 20 14 C22 14 24 15 27 16 C27 14 24 12 20 12 Z" fill="#FDE68A" stroke="#D4AF37" strokeWidth="1.2" />
          <rect x="14" y="26.5" width="12" height="2.4" rx="1" fill="#D4AF37" />
        </svg>
      </span>
    );
  }

  // IBPS — Royal blue & gold shield monogram
  if (norm.includes('ibps')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#1E3A8A] to-[#0E4B99] border border-amber-300/50`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[78%] h-[78%]">
          <path d="M20 4 L34 9.5 V19.5 C34 27.8 27.8 33.4 20 36 C12.2 33.4 6 27.8 6 19.5 V9.5 Z" fill="#0B2A63" stroke="#FBBF24" strokeWidth="2" />
          <text x="20" y="23.5" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="900" fontFamily="system-ui, sans-serif" letterSpacing="0.4">
            IBPS
          </text>
        </svg>
      </span>
    );
  }

  // LIC / Insurance — Sapphire blue & golden protective hands crest
  if (norm.includes('lic') || norm.includes('niacl') || norm.includes('uiic') || norm.includes('oicl') || norm.includes('insurance')) {
    return (
      <span className={`${boxCls} bg-[#004C97] border border-[#FBBF24]/50`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[78%] h-[78%]">
          <path d="M20 8 C17 12.5 17 17.5 20 21 C23 17.5 23 12.5 20 8 Z" fill="#FBBF24" />
          <path d="M8 21 C12 20 15.5 22 18 26.5 L15 29 C12 27.5 9.5 25 8 21 Z" fill="#FFFFFF" />
          <path d="M32 21 C28 20 24.5 22 22 26.5 L25 29 C28 27.5 30.5 25 32 21 Z" fill="#FFFFFF" />
          <rect x="13" y="30" width="14" height="2.4" rx="1.2" fill="#FBBF24" />
        </svg>
      </span>
    );
  }

  // NABARD / SEBI / SIDBI
  if (norm.includes('nabard') || norm.includes('sebi') || norm.includes('sidbi')) {
    const tag = norm.includes('nabard') ? 'NAB' : norm.includes('sebi') ? 'SEBI' : 'SIDBI';
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#065F46] to-[#047857] border border-amber-300/50`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[80%] h-[80%]">
          <circle cx="20" cy="20" r="15.5" fill="none" stroke="#FCD34D" strokeWidth="1.8" />
          <text x="20" y="23.5" textAnchor="middle" fill="#FFFFFF" fontSize="8.8" fontWeight="900" fontFamily="system-ui, sans-serif">
            {tag}
          </text>
        </svg>
      </span>
    );
  }

  // UPSC / Civil Services / IAS / IPS / IFS
  if (norm.includes('upsc') || norm.includes('civil') || norm.includes('ias') || norm.includes('ips') || norm.includes('cse')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#334155] border border-amber-400/70`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[78%] h-[78%]">
          <path d="M9 11 H31" stroke="#F59E0B" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M9 29 H31" stroke="#10B981" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="20" cy="20" r="6.5" fill="none" stroke="#FFFFFF" strokeWidth="1.8" />
          <circle cx="20" cy="20" r="2" fill="#FACC15" />
          <path d="M20 13.5 V26.5 M13.5 20 H26.5 M15.4 15.4 L24.6 24.6 M24.6 15.4 L15.4 24.6" stroke="#FFFFFF" strokeWidth="1.1" />
        </svg>
      </span>
    );
  }

  // SSC (CGL / CHSL / MTS / GD / CPO)
  if (norm.includes('ssc') || norm.includes('cgl') || norm.includes('chsl') || norm.includes('mts')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#1D4ED8] to-[#0F172A] border border-sky-300/50`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[80%] h-[80%]">
          <circle cx="20" cy="20" r="15.5" fill="none" stroke="#FACC15" strokeWidth="2" />
          <path d="M10 14 H30" stroke="#FB923C" strokeWidth="1.8" />
          <text x="20" y="24" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="900" fontFamily="system-ui, sans-serif" letterSpacing="0.5">
            SSC
          </text>
          <path d="M12 28 H28" stroke="#34D399" strokeWidth="1.8" />
        </svg>
      </span>
    );
  }

  // Railways / RRB (NTPC / Group D / ALP / JE)
  if (norm.includes('rrb') || norm.includes('rail') || norm.includes('ntpc') || norm.includes('group d') || norm.includes('alp')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#991B1B] to-[#DC2626] border border-amber-200/50`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[78%] h-[78%]">
          <circle cx="20" cy="20" r="14" fill="none" stroke="#FFFFFF" strokeWidth="2.2" />
          <circle cx="20" cy="20" r="5" fill="#FDE68A" />
          <path d="M20 6 V34 M6 20 H34 M10 10 L30 30 M30 10 L10 30" stroke="#FFFFFF" strokeWidth="1.6" />
        </svg>
      </span>
    );
  }

  // Defence (NDA / CDS / AFCAT / CAPF / Army / Navy / Air Force)
  if (norm.includes('nda') || norm.includes('cds') || norm.includes('afcat') || norm.includes('capf') || norm.includes('defen') || norm.includes('army')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#365314] to-[#1A2E05] border border-amber-300/60`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[76%] h-[76%]">
          <path d="M20 6 L23.8 15.2 L33.8 16 L26.2 22.4 L28.5 32.2 L20 26.8 L11.5 32.2 L13.8 22.4 L6.2 16 L16.2 15.2 Z" fill="#FACC15" stroke="#FEF08A" strokeWidth="1" />
        </svg>
      </span>
    );
  }

  // Banking general category
  if (norm.includes('bank')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#0F2942] to-[#0284C7] border border-sky-200/40`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[74%] h-[74%]">
          <path d="M6 16 L20 7 L34 16 Z" fill="#FACC15" />
          <rect x="9" y="18.5" width="4" height="10" rx="1" fill="#FFFFFF" />
          <rect x="18" y="18.5" width="4" height="10" rx="1" fill="#FFFFFF" />
          <rect x="27" y="18.5" width="4" height="10" rx="1" fill="#FFFFFF" />
          <rect x="6" y="30" width="28" height="3.2" rx="1.2" fill="#E0F2FE" />
        </svg>
      </span>
    );
  }

  // Tech / SQL / Database / Python / Code
  if (norm.includes('sql') || norm.includes('database') || norm.includes('dbms')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#0E7490] to-[#1E3A8A] border border-cyan-200/50`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[74%] h-[74%]">
          <ellipse cx="20" cy="11" rx="11" ry="4.5" fill="#67E8F9" />
          <path d="M9 11 V20 C9 22.5 13.9 24.5 20 24.5 C26.1 24.5 31 22.5 31 20 V11" fill="none" stroke="#FFFFFF" strokeWidth="2.2" />
          <path d="M9 20 V29 C9 31.5 13.9 33.5 20 33.5 C26.1 33.5 31 31.5 31 29 V20" fill="none" stroke="#CFFAFE" strokeWidth="2.2" />
        </svg>
      </span>
    );
  }

  if (norm.includes('python') || norm.includes('java') || norm.includes('code') || norm.includes('web') || norm.includes('software')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#1E293B] to-[#3730A3] border border-indigo-300/40`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[74%] h-[74%]">
          <path d="M15 12 L7 20 L15 28" fill="none" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M25 12 L33 20 L25 28" fill="none" stroke="#FACC15" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M22.5 10 L17.5 30" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  // Active Recall / Games
  if (norm.includes('active recall') || norm.includes('recall') || norm.includes('flash') || norm.includes('puzzle') || norm.includes('game')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#5B21B6] to-[#9333EA] border border-purple-200/50`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[74%] h-[74%]">
          <path d="M22 5 L10 22 H19 L17 35 L30 18 H21 Z" fill="#FDE047" stroke="#FFFFFF" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  // Teaching / CTET / NET / Education
  if (norm.includes('ctet') || norm.includes('tet') || norm.includes('ugc') || norm.includes('net') || norm.includes('teach') || norm.includes('kvs')) {
    return (
      <span className={`${boxCls} bg-gradient-to-br from-[#047857] to-[#065F46] border border-emerald-200/50`} aria-hidden="true">
        <svg viewBox="0 0 40 40" className="w-[76%] h-[76%]">
          <path d="M20 11 C15 9 10 9.5 7 11.5 V29 C10 27 15 26.5 20 28.5 C25 26.5 30 27 33 29 V11.5 C30 9.5 25 9 20 11 Z" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M20 11 V28.5" stroke="#FCD34D" strokeWidth="2" />
        </svg>
      </span>
    );
  }

  // Stages: Prelims / Tier 1 / Phase 1 vs Mains / Tier 2 / Phase 2
  if (kind === 'stage' || norm === 'prelims' || norm === 'mains' || norm.startsWith('tier ') || norm.startsWith('phase ')) {
    const isMains = norm.includes('main') || norm.includes('tier 2') || norm.includes('tier-2') || norm.includes('phase 2') || norm.includes('phase ii');
    const isInterview = norm.includes('interview');
    if (isInterview) {
      return (
        <span className={`${boxCls} bg-gradient-to-br from-[#7C2D12] to-[#C2410C] text-white font-display font-black text-sm`} aria-hidden="true">
          III
        </span>
      );
    }
    return (
      <span
        className={`${boxCls} ${
          isMains
            ? 'bg-gradient-to-br from-[#047857] to-[#0F766E]'
            : 'bg-gradient-to-br from-[#0284C7] to-[#1D4ED8]'
        } text-white font-display font-black text-sm border border-white/25`}
        aria-hidden="true"
      >
        {isMains ? 'II' : 'I'}
      </span>
    );
  }

  // Default: rich brand monogram emblem (never a bland generic folder icon!)
  const palette = PALETTES[hashString(norm || 'exam') % PALETTES.length];
  const mono = getShortMonogram(label);
  const fontSize = mono.length >= 4 ? 'text-[10px]' : mono.length === 3 ? 'text-xs' : 'text-sm';

  return (
    <span
      className={`${boxCls} border border-white/25`}
      style={{ background: palette.bg, color: palette.fg }}
      aria-hidden="true"
    >
      <span className={`font-display font-black tracking-tight leading-none ${fontSize}`}>
        {mono}
      </span>
    </span>
  );
}
