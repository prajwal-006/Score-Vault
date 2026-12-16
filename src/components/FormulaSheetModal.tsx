import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calculator,
  Landmark,
  Lightbulb,
  Percent,
  Printer,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { logStudyNoteDownload } from '../lib/noteDownloadService';

interface FormulaSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type SheetTab = 'speed_math' | 'fractions' | 'quant' | 'reasoning' | 'banking_awareness';

interface FormulaCardItem {
  title: string;
  tag: string;
  formula: string;
  example: string;
  tip?: string;
}

const SPEED_MATH_TRICKS: FormulaCardItem[] = [
  {
    title: 'Squaring Any Number Ending in 5',
    tag: '2-Sec Trick',
    formula: '(n5)² = [n × (n + 1)] | 25',
    example: '75² → (7 × 8) | 25 = 5625   ·   115² → (11 × 12) | 25 = 13225',
    tip: 'Works for 2-digit & 3-digit numbers instantly in Simplification.',
  },
  {
    title: 'Base-50 Squaring Shortcut (35 to 65)',
    tag: 'Vedic Math',
    formula: '(50 ± d)² = (25 ± d) | d²  (keep 2 digits on right)',
    example: '47² (d = -3) → (25 - 3) | 09 = 2209   ·   58² (d = +8) → (25 + 8) | 64 = 3364',
    tip: 'If d² has 3 digits (e.g., 12² = 144), carry 1 to the left side.',
  },
  {
    title: 'Base-100 Squaring Shortcut (80 to 120)',
    tag: 'Vedic Math',
    formula: '(100 ± d)² = (Number ± d) | d²  (2 digits on right)',
    example: '96² (d = -4) → (96 - 4) | 16 = 9216   ·   107² (d = +7) → (107 + 7) | 49 = 11449',
  },
  {
    title: '2-Digit Criss-Cross Multiplication (AB × CD)',
    tag: 'Speed Calc',
    formula: 'Step 1: B×D  →  Step 2: (A×D + B×C) + carry  →  Step 3: A×C + carry',
    example: '43 × 26 → 3×6=18 (8, c1) → 24+6+1=31 (1, c3) → 8+3=11 → 1118',
    tip: 'Also memorize: ×25 = ÷4 ×100, ×125 = ÷8 ×1000, ×5 = ÷2 ×10.',
  },
  {
    title: 'Instant Multiplication by 11',
    tag: '2-Sec Trick',
    formula: 'Keep outer digits; add adjacent pairs from right to left',
    example: '352 × 11 → 3 | (3+5) | (5+2) | 2 = 3872   ·   68 × 11 → 6 | 14 | 8 = 748',
  },
  {
    title: '3-Second Cube Root Extraction (Perfect Cubes)',
    tag: 'Simplification',
    formula: 'Last digit swap: 2↔8, 3↔7; all others (1,4,5,6,9,0) stay same. Drop last 3 digits & take nearest lower cube.',
    example: '∛175616 → Ends in 6 (→6). Remaining 175 lies between 5³(125) & 6³(216) → 56',
  },
  {
    title: 'Fast Square Root Extraction (Perfect Squares)',
    tag: 'Simplification',
    formula: 'Last digit pairs: 1→(1,9), 4→(2,8), 5→(5), 6→(4,6), 9→(3,7). Compare remaining with n×(n+1).',
    example: '√5476 → Ends in 6 (4 or 6). 54 > 7²(49) so tens=7. Since 54 < 7×8(56), pick smaller → 74',
  },
  {
    title: 'Unit Digit & Digital Sum (Mod-9) Elimination',
    tag: 'Option Elimination',
    formula: 'Sum digits repeatedly until 1–9 (ignore 9s). LHS Digital Sum MUST equal RHS Digital Sum.',
    example: '43 × 26 = 1118 → DS(43)=7, DS(26)=8 → 7×8=56 → DS=2. DS(1118)=1+1+1+8=11→2 ✓',
    tip: 'Avoid Digital Sum on Approximation questions; use ONLY on exact Simplification.',
  },
  {
    title: 'A% of B = B% of A (Percentage Reversal)',
    tag: 'Mental Math',
    formula: 'x% of y = y% of x  (split awkward % into 50%, 10%, 5%, 1%)',
    example: '36% of 25 = 25% of 36 = 9   ·   48% of 50 = 50% of 48 = 24',
  },
  {
    title: 'VBODMAS & Approximation Rounding Rules',
    tag: 'SBI / IBPS Prelims',
    formula: 'Vinculum (Bar) → Bracket → Of (multiply first!) → Division → Multiply → Add → Subtract',
    example: '24.92% of 399.8 + √624.9 ≈ 25% of 400 + √625 = 100 + 25 = 125',
  },
];

const FRACTION_TABLE = [
  { frac: '1/2', pct: '50%' },
  { frac: '1/3', pct: '33.33%' },
  { frac: '2/3', pct: '66.67%' },
  { frac: '1/4', pct: '25%' },
  { frac: '3/4', pct: '75%' },
  { frac: '1/5', pct: '20%' },
  { frac: '2/5', pct: '40%' },
  { frac: '3/5', pct: '60%' },
  { frac: '4/5', pct: '80%' },
  { frac: '1/6', pct: '16.67%' },
  { frac: '5/6', pct: '83.33%' },
  { frac: '1/7', pct: '14.28%' },
  { frac: '2/7', pct: '28.56%' },
  { frac: '3/7', pct: '42.84%' },
  { frac: '1/8', pct: '12.5%' },
  { frac: '3/8', pct: '37.5%' },
  { frac: '5/8', pct: '62.5%' },
  { frac: '7/8', pct: '87.5%' },
  { frac: '1/9', pct: '11.11%' },
  { frac: '2/9', pct: '22.22%' },
  { frac: '4/9', pct: '44.44%' },
  { frac: '5/9', pct: '55.55%' },
  { frac: '1/10', pct: '10%' },
  { frac: '1/11', pct: '9.09%' },
  { frac: '2/11', pct: '18.18%' },
  { frac: '3/11', pct: '27.27%' },
  { frac: '1/12', pct: '8.33%' },
  { frac: '5/12', pct: '41.67%' },
  { frac: '1/13', pct: '7.69%' },
  { frac: '1/14', pct: '7.14%' },
  { frac: '1/15', pct: '6.67%' },
  { frac: '1/16', pct: '6.25%' },
  { frac: '1/17', pct: '5.88%' },
  { frac: '1/18', pct: '5.55%' },
  { frac: '1/19', pct: '5.26%' },
  { frac: '1/20', pct: '5%' },
];

const QUADRATIC_SIGN_TABLE = [
  { eqSigns: '+ , +', rootSigns: '− , −', example: 'x² + 5x + 6 = 0 → roots (−2, −3)' },
  { eqSigns: '− , +', rootSigns: '+ , +', example: 'x² − 5x + 6 = 0 → roots (+2, +3)' },
  { eqSigns: '+ , −', rootSigns: '− (big) , + (small)', example: 'x² + x − 6 = 0 → roots (−3, +2)' },
  { eqSigns: '− , −', rootSigns: '+ (big) , − (small)', example: 'x² − x − 6 = 0 → roots (+3, −2)' },
];

const QUANT_FORMULAS: FormulaCardItem[] = [
  {
    title: 'Quadratic Equations — 1-Second CND Golden Rule',
    tag: 'High-Weightage Prelims',
    formula: 'If constant term (c) is NEGATIVE in BOTH x and y equations → Answer is ALWAYS CND (Cannot Be Determined)!',
    example: 'x² − 7x − 18 = 0 & y² + 3y − 40 = 0 → Both c < 0 → Roots (+,−) & (−,+) → CND immediately!',
    tip: 'If a ≠ 1, cross-multiply coefficients instead of dividing fractions.',
  },
  {
    title: 'Number Series — 7 High-Frequency Banking Patterns',
    tag: '5 Marks Prelims',
    formula: '1) Double Diff  2) ×n ± k  3) ×0.5, ×1, ×1.5, ×2  4) n² ± n  5) n³ ± n  6) Prime Diff  7) Alternate',
    example: 'Half-drop then rise (e.g. 12, 6, 6, 9, 18, ?) → Always test ×0.5, ×1, ×1.5, ×2, ×2.5 = 45',
  },
  {
    title: 'Successive % Change (AB Rule) & Price-Consumption',
    tag: 'Percentages',
    formula: 'Net % = a + b + (ab / 100)   |   Constant Expenditure Reduction = [r / (100 + r)] × 100',
    example: '+25% price rise → reduce consumption by 25/125 = 20%   ·   +20% then −20% = −4% net',
  },
  {
    title: 'Compound Interest (CI) vs Simple Interest (SI) Shortcuts',
    tag: 'SI & CI',
    formula: '2-Yr Diff: P(R/100)²   |   3-Yr Diff: P(R/100)² × (3 + R/100)   |   2-Yr Effective CI = 2R + R²/100',
    example: 'At 10% p.a.: 2-yr CI = 21%, 3-yr CI = 33.1%. Ratio method: 2yr→2:1, 3yr→3:3:1, 4yr→4:6:4:1',
  },
  {
    title: 'Profit, Loss, Markup-Discount & Dishonest Dealer',
    tag: 'Profit & Loss',
    formula: 'CP / MP = (100 − D%) / (100 + P%)   |   False Weight Gain % = (Error / Delivered Weight) × 100',
    example: 'Uses 800g instead of 1000g → Gain = (200/800)×100 = 25%. Same SP at ±x% → Always x²/100 % Loss',
  },
  {
    title: 'Mixture, Alligation Cross & Repeated Replacement',
    tag: 'Alligation',
    formula: 'Ratio (Cheap : Dear) = (Dear − Mean) : (Mean − Cheap)   |   Final Pure = Initial × (1 − x/V)ⁿ',
    example: '40L milk, 4L replaced with water twice → Final Milk = 40 × (9/10)² = 32.4 L',
  },
  {
    title: 'Time & Work (LCM Method) + MDH Chain Rule',
    tag: 'Time & Work',
    formula: 'Efficiency = LCM(Days) / Individual Days   |   (M₁ × D₁ × H₁) / W₁ = (M₂ × D₂ × H₂) / W₂',
    example: 'A=12d, B=15d → Total Work = LCM(12,15)=60 units → Eff(A)=5, Eff(B)=4 → Together = 60/9 = 6⅔ days',
  },
  {
    title: 'Time, Speed, Distance, Trains & Boats',
    tag: 'TSD & Boats',
    formula: 'km/h × 5/18 = m/s   |   Avg Speed = 2xy/(x+y)   |   Boat u = (D+U)/2, Stream v = (D−U)/2',
    example: 'Same direction: subtract speeds; Opposite: add speeds. Crossing platform = (L_train + L_platform) / Speed',
  },
  {
    title: 'Data Interpretation (DI) Rapid Comparison',
    tag: '10–15 Marks DI',
    formula: '% More = (A−B)/B × 100  |  % Less = (B−A)/B × 100  |  Pie Chart: 1% = 3.6°  (100% = 360°)',
    example: 'Always convert raw DI ratios to % fractions first (e.g., 3/8 = 37.5%) to skip long division.',
  },
  {
    title: 'Mensuration 2D & 3D Essentials',
    tag: 'Mensuration',
    formula: 'Circle: πr², 2πr | Cylinder: πr²h, 2πrh | Cone: ⅓πr²h, πrl | Sphere: 4/3 πr³, 4πr² | Cube: a³, 6a²',
    example: 'If radius increases by r%, Area increases by (2r + r²/100)%. Diagonal of cube = a√3.',
  },
  {
    title: 'Permutation, Combination & Probability',
    tag: 'Modern Math',
    formula: 'ⁿPᵣ = n!/(n−r)!  |  ⁿCᵣ = n!/[r!(n−r)!]  |  P(E) = Favorable / Total  |  P(at least 1) = 1 − P(none)',
    example: '2 Dice sum=7 → 6/36 = 1/6. Deck of 52: 4 suits × 13 cards (12 face cards: J, Q, K).',
  },
];

const REASONING_SHORTCUTS: FormulaCardItem[] = [
  {
    title: 'Syllogism — "Only" & "Only a Few" Bank Rules',
    tag: '3–5 Marks',
    formula: '"Only A are B" = All B are A (B cannot touch anything else)  |  "Only a few A are B" = Some A are B + Some A are NOT B',
    example: 'In "Only a few Banks are RBI": All Banks can NEVER be RBI, but All RBI CAN be Banks (Possibility ✓).',
  },
  {
    title: 'Syllogism — Either–Or 3-Condition Checklist',
    tag: 'High Accuracy',
    formula: '1) Both conclusions individually False  2) Same Subject & Predicate  3) Complementary pair: (Some + No) OR (Some + Some Not)',
    example: 'Remember: (All + No) is NEVER an Either-Or pair in Banking exams!',
  },
  {
    title: 'Inequality Open-Gate Priority & 3-Sign Either-Or',
    tag: '5 Marks in 90s',
    formula: 'Priority: > beats ≥ beats = (same for <, ≤, =). Opposite facing signs (> and <) = Blocked Gate (No Relation).',
    example: 'Blocked gate between A & B + conclusions have all 3 signs (>, <, =) → Either–Or! Same direction A ≥ B → (A > B) or (A = B) is Either–Or.',
  },
  {
    title: 'Alphabet Positions & Opposite Letter Pairs',
    tag: 'Coding-Decoding',
    formula: 'EJOTY = 5, 10, 15, 20, 25   |   CFILORUX = 3, 6, 9, 12, 15, 18, 21, 24   |   Opposite Sum = 27',
    example: 'Opposites: AZ, BY, CX, DW, EV, FU, GT, HS, IR, JQ, KP, LO, MN (A=1 + Z=26 = 27).',
  },
  {
    title: 'Alphanumeric Series L/R Quick Rule',
    tag: '3–5 Marks',
    formula: 'Same Direction (Left–Left or Right–Right) → SUBTRACT   |   Opposite Direction (Left–Right) → ADD',
    example: '"7th to the left of 15th from left end" → 15 − 7 = 8th from left end.',
  },
  {
    title: 'Order & Ranking Formulas',
    tag: 'Ranking',
    formula: 'Total = L + R − 1   |   Max Total = L + R + Between   |   Min (Overlap) = L + R − Between − 2',
    example: 'Overlap is possible ONLY when Between < min(L, R) − 1.',
  },
  {
    title: 'Direction Sense & Pythagorean Triplets',
    tag: '3 Marks',
    formula: 'Memorize Triplets: (3,4,5) · (5,12,13) · (8,15,17) · (7,24,25) · (6,8,10)',
    example: 'Morning (Sunrise East) → Shadow falls West. Evening (Sunset West) → Shadow falls East.',
  },
  {
    title: 'Seating & Puzzle Dual-Case Elimination Rule',
    tag: '15–20 Marks',
    formula: 'Never hold possibilities in your head — draw 2 parallel cases immediately and anchor definite floor/end clues first.',
    example: 'In Circular facing center: Right = Anti-Clockwise, Left = Clockwise. Facing outside: reverse!',
  },
];

const BANKING_AWARENESS_NOTES: FormulaCardItem[] = [
  {
    title: 'RBI Monetary Policy Tools (Liquidity Control)',
    tag: 'RBI Policy',
    formula: 'Repo (Short-term bank borrowing from RBI) · SDF (Collateral-free deposit at RBI) · MSF (Overnight emergency > Repo)',
    example: 'To control Inflation → RBI RAISES Repo/CRR (absorbs liquidity). To boost Growth → RBI CUTS rates.',
    tip: 'CRR (Cash Reserve Ratio) earns 0% interest; SLR (Statutory Liquidity Ratio) is held in Cash/Gold/G-Secs.',
  },
  {
    title: 'Digital Payment Systems & Limits (NPCI / RBI)',
    tag: 'Payments',
    formula: 'RTGS: Min ₹2 Lakh, No Max (24×7)  |  NEFT: No Min/Max (24×7 half-hourly)  |  IMPS: Up to ₹5 Lakh (instant)',
    example: 'UPI: General limit ₹1 Lakh/day (₹5 Lakh for tax/hospitals/education/IPO). UPI Lite: ₹500/txn offline wallet.',
  },
  {
    title: 'NPA Classification & Priority Sector Lending (PSL)',
    tag: 'Banking Terms',
    formula: 'NPA = Overdue > 90 days  →  Substandard (≤12m) → Doubtful (>12m) → Loss Asset',
    example: 'PSL Target for Domestic Scheduled Commercial Banks = 40% of ANBC (Agriculture 18%, Weaker Sections 12%).',
  },
  {
    title: 'Cheques, Negotiable Instruments Act 1881 & Codes',
    tag: 'NI Act 1881',
    formula: 'Sec 4: Promissory Note · Sec 5: Bill of Exchange · Sec 6: Cheque (Validity: 3 Months from date)',
    example: 'IFSC = 11 alphanumeric chars (first 4 bank, 5th is 0, last 6 branch). MICR = 9 digits (City-Bank-Branch).',
  },
  {
    title: 'Deposit Insurance & Key Regulators',
    tag: 'Mains GA',
    formula: 'DICGC insures up to ₹5 Lakh per depositor per bank (Principal + Interest combined)',
    example: 'RBI (Banks) · SEBI (Capital Markets) · IRDAI (Insurance) · PFRDA (Pension/NPS) · NABARD (Agri/Rural) · SIDBI (MSME).',
  },
  {
    title: 'Basel-III Norms & Key Financial Ratios',
    tag: 'Basel III',
    formula: 'CAR / CRAR = (Tier-1 + Tier-2 Capital) / Risk-Weighted Assets (RBI Min: 9% + 2.5% CCB = 11.5%)',
    example: 'CASA Ratio = (Current + Savings Deposits) / Total Deposits. Higher CASA = cheaper funds for bank.',
  },
];

const TABS: { id: SheetTab; label: string; icon: typeof Zap }[] = [
  { id: 'speed_math', label: 'Vedic & Speed Tricks', icon: Zap },
  { id: 'fractions', label: 'Fractions, % & Powers', icon: Percent },
  { id: 'quant', label: 'Banking Quant & DI', icon: Calculator },
  { id: 'reasoning', label: 'Reasoning Shortcuts', icon: Lightbulb },
  { id: 'banking_awareness', label: 'Banking Awareness', icon: Landmark },
];

export function FormulaSheetModal({ isOpen, onClose }: FormulaSheetModalProps) {
  const [tab, setTab] = useState<SheetTab>('speed_math');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const activeTabMeta = TABS.find((t) => t.id === tab);
    void logStudyNoteDownload({
      noteId: `formula_sheet_${tab}`,
      noteTitle: `${activeTabMeta?.label || 'Formula Sheet'} — Banking Notes`,
      examOrCategory: 'Banking',
      actionType: 'viewed',
    });
  }, [isOpen, tab]);

  const handlePrintFormulaSheet = () => {
    const activeTabMeta = TABS.find((t) => t.id === tab);
    void logStudyNoteDownload({
      noteId: `formula_sheet_${tab}`,
      noteTitle: `${activeTabMeta?.label || 'Formula Sheet'} — Banking Notes`,
      examOrCategory: 'Banking',
      actionType: 'printed',
    });
    window.print();
  };

  const q = search.trim().toLowerCase();

  const filterCards = (items: FormulaCardItem[]) => {
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q) ||
        item.formula.toLowerCase().includes(q) ||
        item.example.toLowerCase().includes(q) ||
        (item.tip?.toLowerCase().includes(q) ?? false)
    );
  };

  const filteredSpeed = useMemo(() => filterCards(SPEED_MATH_TRICKS), [q]);
  const filteredQuant = useMemo(() => filterCards(QUANT_FORMULAS), [q]);
  const filteredReasoning = useMemo(() => filterCards(REASONING_SHORTCUTS), [q]);
  const filteredAwareness = useMemo(() => filterCards(BANKING_AWARENESS_NOTES), [q]);
  const filteredFractions = useMemo(
    () =>
      !q
        ? FRACTION_TABLE
        : FRACTION_TABLE.filter(
            (r) => r.frac.toLowerCase().includes(q) || r.pct.toLowerCase().includes(q)
          ),
    [q]
  );

  if (!isOpen) return null;

  const renderFormulaCards = (items: FormulaCardItem[]) => {
    if (items.length === 0) {
      return (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No formulas or short tricks matched "{search}". Try another keyword or switch tabs.
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map((item) => (
          <div
            key={item.title}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 hover:border-blue-300 dark:hover:border-blue-700 transition-colors"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                {item.title}
              </p>
              <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300 border border-blue-100 dark:border-blue-800">
                {item.tag}
              </span>
            </div>
            <p className="font-mono text-xs font-semibold text-[#1D4ED8] dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 rounded-lg px-3 py-2 leading-relaxed">
              {item.formula}
            </p>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <strong className="text-slate-900 dark:text-white">Example:</strong> {item.example}
            </p>
            {item.tip && (
              <p className="text-[11px] text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-100 dark:border-emerald-800 rounded-md px-2.5 py-1.5 inline-flex items-start gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                <span>{item.tip}</span>
              </p>
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="formula-sheet-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 dark:bg-slate-950 text-white flex items-start justify-between gap-4 shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 id="formula-sheet-title" className="text-lg font-bold tracking-tight">
                Banking Formulas, Vedic Speed Math &amp; Short Tricks Vault
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Complete Prelims + Mains reference for SBI Clerk/PO, IBPS, RRB &amp; RBI exams
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={handlePrintFormulaSheet}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close formula vault"
              className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sticky Tabs + Live Search Bar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex flex-col md:flex-row md:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 md:pb-0">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1D4ED8] text-white shadow-sm'
                      : 'text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search formula, trick, RBI, CI..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-[#1D4ED8] dark:focus:border-blue-400"
            />
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5 bg-slate-50/40 dark:bg-slate-950/60">
          {tab === 'speed_math' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Master these 10 high-speed mental calculation shortcuts to clear 10–15 Simplification
                &amp; Approximation questions in under 4 minutes in SBI / IBPS Prelims.
              </p>
              {renderFormulaCards(filteredSpeed)}
            </div>
          )}

          {tab === 'fractions' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                  High-Frequency Fraction ↔ Percentage Table (1/2 to 1/20 &amp; Key Multiples)
                </h3>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                  {filteredFractions.map((row) => (
                    <div
                      key={row.frac}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2.5 text-center"
                    >
                      <p className="font-mono text-sm font-bold text-[#1D4ED8] dark:text-blue-400 tabular-nums">
                        {row.frac}
                      </p>
                      <p className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5">
                        {row.pct}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                    Squares (1² to 35²)
                  </h3>
                  <div className="grid grid-cols-5 sm:grid-cols-7 gap-2">
                    {Array.from({ length: 35 }, (_, i) => i + 1).map((n) => (
                      <div
                        key={n}
                        className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-1.5 text-center"
                      >
                        <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {n}²
                        </p>
                        <p className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                          {n * n}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                    Cubes (1³ to 20³)
                  </h3>
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                    {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
                      <div
                        key={n}
                        className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-2 text-center"
                      >
                        <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {n}³
                        </p>
                        <p className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                          {n * n * n}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'quant' && (
            <div className="space-y-5">
              {/* Quadratic Sign Table Highlight */}
              {(!q || 'quadratic sign table roots equation'.includes(q)) && (
                <div className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900 rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-blue-50 dark:bg-blue-950/50 border-b border-blue-100 dark:border-blue-900 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      Quadratic Equation 5-Second Sign Conversion Table (ax² + bx + c = 0)
                    </span>
                    <span className="text-[10px] font-bold uppercase text-[#1D4ED8] dark:text-blue-400">
                      SBI / IBPS Prelims Must-Know
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="py-2 px-4 font-semibold">Equation Signs (b , c)</th>
                          <th className="py-2 px-4 font-semibold">Final Root Signs</th>
                          <th className="py-2 px-4 font-semibold">Quick Example</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                        {QUADRATIC_SIGN_TABLE.map((row) => (
                          <tr key={row.eqSigns}>
                            <td className="py-2 px-4 font-bold text-slate-900 dark:text-white">
                              {row.eqSigns}
                            </td>
                            <td className="py-2 px-4 font-bold text-[#1D4ED8] dark:text-blue-400">
                              {row.rootSigns}
                            </td>
                            <td className="py-2 px-4 text-slate-600 dark:text-slate-300 font-sans">
                              {row.example}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {renderFormulaCards(filteredQuant)}
            </div>
          )}

          {tab === 'reasoning' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Zero-confusion rules for Banking Syllogisms, Inequalities, Alphanumeric Series, and
                Seating Arrangements.
              </p>
              {renderFormulaCards(filteredReasoning)}
            </div>
          )}

          {tab === 'banking_awareness' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                High-yield RBI Policy, NPCI Payment Systems, Negotiable Instruments &amp; Basel-III
                cheat sheet for SBI/IBPS/RRB Mains General &amp; Financial Awareness.
              </p>
              {renderFormulaCards(filteredAwareness)}
            </div>
          )}
        </div>

        <div className="px-6 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <span>Tip: Press Esc or click outside to jump straight back to your Banking mock test.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-[#FACC15] dark:hover:bg-[#EAB308] dark:text-[#0F172A] rounded-lg cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
