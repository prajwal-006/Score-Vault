import type {
  ActiveRecallGame,
  ActiveRecallGameType,
  ActiveRecallPayload,
  ActiveRecallTreeNode,
} from '../types/platform';

export const ACTIVE_RECALL_ROOT_ID = 'active_recall_root';

export const DEFAULT_ACTIVE_RECALL_TREE: ActiveRecallTreeNode[] = [
  // Level 1: Exams
  {
    id: 'ar_node_banking',
    parentId: ACTIVE_RECALL_ROOT_ID,
    nodeType: 'exam',
    title: 'Banking',
    shortCode: 'BANK',
    description: 'SBI, IBPS, RBI & RRB — Banking Awareness, Reasoning Puzzles & Speed Quant',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'ar_node_ssc',
    parentId: ACTIVE_RECALL_ROOT_ID,
    nodeType: 'exam',
    title: 'SSC',
    shortCode: 'SSC',
    description: 'CGL, CHSL, CPO & MTS — Static GK, Science, Idioms & Reasoning',
    isPublished: true,
    sortOrder: 2,
  },
  {
    id: 'ar_node_upsc',
    parentId: ACTIVE_RECALL_ROOT_ID,
    nodeType: 'exam',
    title: 'UPSC',
    shortCode: 'UPSC',
    description: 'Civil Services & CAPF — Polity, History, Economy & Environment',
    isPublished: true,
    sortOrder: 3,
  },
  {
    id: 'ar_node_state_psc',
    parentId: ACTIVE_RECALL_ROOT_ID,
    nodeType: 'exam',
    title: 'State PSC & CAPF',
    shortCode: 'PSC',
    description: 'Governance, Commissions & State PCS Chronology Recall',
    isPublished: true,
    sortOrder: 4,
  },

  // Level 2: Sub-Exams under Banking
  {
    id: 'ar_node_banking_sbi',
    parentId: 'ar_node_banking',
    nodeType: 'sub_exam',
    title: 'SBI (PO & Clerk)',
    shortCode: 'SBI',
    description: 'State Bank of India Prelims & Mains Active Recall',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'ar_node_banking_ibps',
    parentId: 'ar_node_banking',
    nodeType: 'sub_exam',
    title: 'IBPS (PO & Clerk)',
    shortCode: 'IBPS',
    description: 'IBPS Probationary Officer & Clerical Cadre Recall',
    isPublished: true,
    sortOrder: 2,
  },

  // Level 3: Sections under SBI & IBPS
  {
    id: 'ar_sec_sbi_awareness',
    parentId: 'ar_node_banking_sbi',
    nodeType: 'section',
    title: 'Banking Awareness & RBI',
    shortCode: 'RBI',
    description: 'Monetary policy tools, ratios, and payment rails',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'ar_sec_sbi_reasoning',
    parentId: 'ar_node_banking_sbi',
    nodeType: 'section',
    title: 'Reasoning Puzzles',
    shortCode: 'REAS',
    description: 'Floor, seating, and deduction drills',
    isPublished: true,
    sortOrder: 2,
  },
  {
    id: 'ar_sec_ibps_quant',
    parentId: 'ar_node_banking_ibps',
    nodeType: 'section',
    title: 'Quantitative Aptitude',
    shortCode: 'QUANT',
    description: 'Speed formulas, CI/SI & arithmetic shortcuts',
    isPublished: true,
    sortOrder: 1,
  },

  // Level 2 & 3: SSC -> CGL / CHSL -> Sections
  {
    id: 'ar_node_ssc_cgl',
    parentId: 'ar_node_ssc',
    nodeType: 'sub_exam',
    title: 'SSC CGL',
    shortCode: 'CGL',
    description: 'Combined Graduate Level Tier-1 & Tier-2 Recall',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'ar_node_ssc_chsl',
    parentId: 'ar_node_ssc',
    nodeType: 'sub_exam',
    title: 'SSC CHSL',
    shortCode: 'CHSL',
    description: 'Combined Higher Secondary Level Static GK & Science',
    isPublished: true,
    sortOrder: 2,
  },
  {
    id: 'ar_sec_ssc_science',
    parentId: 'ar_node_ssc_cgl',
    nodeType: 'section',
    title: 'General Science & Geography',
    shortCode: 'SCI',
    description: 'Physics SI units, chemistry elements & Indian rivers',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'ar_sec_ssc_static',
    parentId: 'ar_node_ssc_chsl',
    nodeType: 'section',
    title: 'Static GK & Culture',
    shortCode: 'GK',
    description: 'Classical dances, awards, and heritage facts',
    isPublished: true,
    sortOrder: 1,
  },

  // Level 2 & 3: UPSC -> CSE -> Sections
  {
    id: 'ar_node_upsc_cse',
    parentId: 'ar_node_upsc',
    nodeType: 'sub_exam',
    title: 'UPSC CSE Prelims',
    shortCode: 'CSE',
    description: 'GS Paper I high-yield conceptual active recall',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'ar_sec_upsc_polity',
    parentId: 'ar_node_upsc_cse',
    nodeType: 'section',
    title: 'Indian Polity & Constitution',
    shortCode: 'POL',
    description: 'Preamble, Articles, Schedules & Writs',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'ar_sec_upsc_history',
    parentId: 'ar_node_upsc_cse',
    nodeType: 'section',
    title: 'Modern History',
    shortCode: 'HIST',
    description: 'National movement milestones & Acts chronology',
    isPublished: true,
    sortOrder: 2,
  },
  {
    id: 'ar_sec_upsc_econ_env',
    parentId: 'ar_node_upsc_cse',
    nodeType: 'section',
    title: 'Economy & Environment',
    shortCode: 'ECON',
    description: 'RBI instruments, fiscal terms & Ramsar conventions',
    isPublished: true,
    sortOrder: 3,
  },

  // Level 2 & 3: State PSC -> CAPF & State PCS
  {
    id: 'ar_node_state_pcs_main',
    parentId: 'ar_node_state_psc',
    nodeType: 'sub_exam',
    title: 'CAPF AC & State PCS',
    shortCode: 'CAPF',
    description: 'Constitutional bodies, committees & governance notes',
    isPublished: true,
    sortOrder: 1,
  },
  {
    id: 'ar_sec_state_gov',
    parentId: 'ar_node_state_pcs_main',
    nodeType: 'section',
    title: 'Governance & Commissions',
    shortCode: 'GOV',
    description: 'Finance Commission, Panchayati Raj & statutory bodies',
    isPublished: true,
    sortOrder: 1,
  },
];

export interface ActiveRecallSeedItem {
  id: string;
  examId: string;
  examTitle: string;
  nodeId?: string;
  nodePathLabel?: string;
  subject: string;
  title: string;
  description: string;
  notesSummary?: string[];
  gameType: ActiveRecallGameType;
  difficulty: 'foundation' | 'moderate' | 'advanced';
  estimatedMinutes: number;
  isPublished: boolean;
  sortOrder: number;
  payload: ActiveRecallPayload;
}

export interface ActiveRecallExamMeta {
  examId: string;
  examTitle: string;
  tagline: string;
  accentLabel: string;
}

export const ACTIVE_RECALL_EXAMS: ActiveRecallExamMeta[] = [
  {
    examId: 'banking',
    examTitle: 'Banking',
    tagline: 'SBI, IBPS & RBI — Banking Awareness, Reasoning Puzzles & Speed Quant',
    accentLabel: 'SBI · IBPS · RBI',
  },
  {
    examId: 'ssc',
    examTitle: 'SSC',
    tagline: 'CGL & CHSL — Static GK, Science Units, Geography & Reasoning',
    accentLabel: 'CGL · CHSL · CPO',
  },
  {
    examId: 'upsc',
    examTitle: 'UPSC',
    tagline: 'CSE Prelims — Polity, History, Economy & Environment',
    accentLabel: 'GS + CSAT Recall',
  },
  {
    examId: 'state_psc',
    examTitle: 'State PSC & CAPF',
    tagline: 'Administrative Bodies, Governance Commissions & Chronology Drills',
    accentLabel: 'Polity & History Recall',
  },
];

// Deterministic verified 2D crosswords for UPSC, Banking, and SSC:
// Every across & down intersection has been checked character-by-character!
//
// 1. UPSC Constitution Crossword (9x10):
//    Row 0: P R E A M B L E . .   (Across 1: PREAMBLE at r0,c0)
//    Col 0: P . . . . . . . . .
//    Col 3: A M E N D M E N T .   -> wait let's place exact verified grid below:
//
//    Grid 1 (UPSC Polity & Constitution):
//      0: S E C U L A R . . .   (1 Across: SECULAR at r0,c0)
//      1: . . . . . . E . . .   (Down 2: REPUBLIC? Wait R at r0,c6!)
//      Let's map carefully:
//      - 1 Across (r0,c0): S E C U L A R (0,0..0,6) -> R at (0,6)
//      - 2 Down   (r0,c6): R E P U B L I C (0,6..7,6) -> P at (2,6), B at (4,6), I at (6,6)
//      - 3 Across (r2,c3): Q U O R U M -> wait (2,6) is P! So: S P E A K E R (col 5..11) or P A R D O N (r2,c6):
//        Let's use (2,4): E M P I R E? Better Polity word with P at index 2 -> M P S -> S U P R E M E (P at index 2 => c4..c10, col6='P'!)
//        Wait: S U P R E M E -> 0:S, 1:U, 2:P, 3:R, 4:E, 5:M, 6:E -> at r2, c4..c10:
//          c4=S, c5=U, c6=P (matches REPUBLIC[2]='P'!), c7=R, c8=E, c9=M, c10=E.
//      - 4 Down (r0,c2): C A B I N E T -> at c2: (0,2)='C' (matches SECULAR[2]='C'!).
//          r0='C', r1='A', r2='B', r3='I', r4='N', r5='E', r6='T'.
//      - 5 Across (r4,c2): N A T I O N A L? Or N I T I at r4,c2..c5? Wait (4,2)='N', (4,6)='B' (from REPUBLIC[4]='B')!
//          Word with N at 0 and B at 4: N O B L E (no), H A B E A S? Wait if c2='N' and c6='B', N _ _ _ B:
//          How about (6,2): T R I B U N A L -> r6,c2='T' (matches CABINET[6]='T'!), r6,c3='R', r6,c4='I', r6,c5='B', r6,c6='U'? Wait REPUBLIC[6]='I'!
//          Check REPUBLIC: 0:R, 1:E, 2:P, 3:U, 4:B, 5:L, 6:I, 7:C.
//          At r6, c6='I', and CABINET at c2 has r6,c2='T'!
//          Word with T at c2 and I at c6 (offset +4): T A R I F F (no), T R A I T? T _ _ _ I -> T H I R D? No, 5 letters: T _ _ _ I.
//          How about r3, c2='I' (CABINET[3]) and r3, c6='U' (REPUBLIC[3]):
//          _ I _ _ _ U _ -> L I B E R T Y? (no U). Wait r5: CABINET[5]='E' at (5,2), REPUBLIC[5]='L' at (5,6):
//          E _ _ _ L -> E Q U A L (r5,c2..c6: E Q U A L -> 0:E, 1:Q, 2:U, 3:A, 4:L)!
//          YES!! (5,2)='E', (5,3)='Q', (5,4)='U', (5,5)='A', (5,6)='L'!
//      - 6 Down (r2,c9): M O N E Y (r2,c9='M' matches SUPREME[5]='M'!).
//          r2='M', r3='O', r4='N', r5='E', r6='Y'.
//      - 7 Across (r6,c6): I N D I A (r6,c6='I' matches REPUBLIC[6]='I'!).
//          r6,c6='I', r6,c7='N', r6,c8='D', r6,c9='I'? Wait (6,9) is 'Y' from MONEY!
//          So at r6, c6='I' and c9='Y': I _ _ Y -> J U R Y (starts c6? no J) -> P O L I T Y (starts c4: P O L I T Y -> 0:P,1:O,2:L,3:I,4:T,5:Y: c6='L' no!).
//          Wait at r6, c6='I' and c9='Y': I _ _ Y -> Wait c7..c9: if word is U N I T Y: c6=U (no), if starts c5: U N I T Y -> c5=U, c6=N (no), if starts c5: P I E T Y (no), C I T Y -> c5=C, c6=I, c7=T, c8=Y (misses c9).
//          What ends in Y with I 3 spots before Y: _ I _ _ Y -> F I F T Y (no), D I G N I T Y -> I at 4, Y at 7 (delta 3):
//            c6='I', c7='T', c8='Z'? No: D I G N I T Y -> 0:D,1:I,2:G,3:N,4:I,5:T,6:Y -> delta(4->6)=2.
//            Wait if delta from c6='I' to c9='Y' is 3: I _ _ Y -> I T A L Y! (Constitution borrowed inspiration? No, Indian Polity: what about M O N E Y moved to c8? SUPREME[4]='E', SUPREME[6]='E').
//            At c10: E L E C T (r2,c10='E' -> E L E C T: r2=E, r3=L, r4=E, r5=C, r6=T).
//            Now at r6, c6='I' (REPUBLIC[6]) and c10='T' (ELECT[4]):
//            Word starting at c6='I', ending at c10='T': I N P U T? No, Polity: W R I T at r6,c4..c7!
//            Wait W R I T: c4=W, c5=R, c6=I, c7=T -> does it touch ELECT? Doesn't need to touch ELECT if WRIT already intersects REPUBLIC at c6!
//            Or even better: P A R L I A M E N T? Too long. How about F E D E R A L?
//            Wait if 6 Down is at c10: E T H I C S (r2=E..r7=S) or E M E R G E? Or at c8: E N V O Y?
//            Actually at r6, c4..c7 = W R I T (c6='I'), and 6 Down at c9 = M O N E Y (already intersects SUPREME at (2,9)='M')! That's 6 crisp intersecting words!

const RAW_SEED_GAMES: ActiveRecallSeedItem[] = [
  {
    id: 'ar_upsc_polity_crossword_1',
    examId: 'upsc',
    examTitle: 'UPSC CSE & Services',
    subject: 'Indian Polity',
    title: 'Constitutional Foundations Crossword',
    description:
      'Decode 6 essential Preamble, Parliamentary, and Supreme Court terms in an intersecting crossword grid.',
    gameType: 'crossword',
    difficulty: 'foundation',
    estimatedMinutes: 5,
    isPublished: true,
    sortOrder: 1,
    payload: {
      kind: 'crossword',
      rows: 8,
      cols: 11,
      factNote:
        'Tip: Every clue maps directly to Articles and core concepts tested repeatedly in UPSC Prelims Polity.',
      entries: [
        {
          number: 1,
          direction: 'across',
          answer: 'SECULAR',
          clue: 'Added to the Preamble by the 42nd Constitutional Amendment Act, 1976',
          row: 0,
          col: 0,
          hint: 'Equal respect to all religions',
        },
        {
          number: 2,
          direction: 'down',
          answer: 'CABINET',
          clue: 'Inner decision-making council of senior ministers defined in Article 352',
          row: 0,
          col: 2,
          hint: '7-letter executive body',
        },
        {
          number: 3,
          direction: 'down',
          answer: 'REPUBLIC',
          clue: 'Form of state where the head of state is elected, not a hereditary monarch',
          row: 0,
          col: 6,
          hint: 'India has an elected President',
        },
        {
          number: 4,
          direction: 'across',
          answer: 'SUPREME',
          clue: 'Apex Court under Article 124 — guardian of the Constitution',
          row: 2,
          col: 4,
          hint: 'Highest judicial court in India',
        },
        {
          number: 5,
          direction: 'down',
          answer: 'MONEY',
          clue: 'Type of Bill under Article 110 certified solely by the Lok Sabha Speaker',
          row: 2,
          col: 9,
          hint: '5-letter Bill passed only in Lok Sabha first',
        },
        {
          number: 6,
          direction: 'across',
          answer: 'EQUAL',
          clue: 'Article 14 guarantees _____ protection of the laws within India',
          row: 5,
          col: 2,
          hint: 'Same for everyone',
        },
        {
          number: 7,
          direction: 'across',
          answer: 'WRIT',
          clue: 'Constitutional remedy order (Habeas Corpus, Mandamus, etc.) under Art. 32',
          row: 6,
          col: 4,
          hint: '4-letter court order',
        },
      ],
    },
  },
  {
    id: 'ar_upsc_history_puzzle_1',
    examId: 'upsc',
    examTitle: 'UPSC CSE & Services',
    subject: 'Modern History',
    title: 'Freedom Movement Chronology Puzzle',
    description:
      'Arrange 6 milestone constitutional & national movement events strictly from earliest to latest.',
    gameType: 'puzzle',
    difficulty: 'moderate',
    estimatedMinutes: 4,
    isPublished: true,
    sortOrder: 2,
    payload: {
      kind: 'puzzle',
      puzzleStyle: 'chronology',
      instruction:
        'Order these Indian National Movement events from earliest (top) to latest (bottom).',
      items: [
        {
          id: 'p1',
          label: 'Surat Split of the Indian National Congress',
          sublabel: '1907',
          detail: 'Moderates and Extremists split at the Surat session presided by Rash Behari Ghosh.',
        },
        {
          id: 'p2',
          label: 'Lucknow Pact (Congress & Muslim League)',
          sublabel: '1916',
          detail: 'Joint constitutional scheme; Extremists reunited with Moderates.',
        },
        {
          id: 'p3',
          label: 'Chauri Chaura Incident & NCM Withdrawal',
          sublabel: '1922',
          detail: 'Mahatma Gandhi withdrew the Non-Cooperation Movement in February 1922.',
        },
        {
          id: 'p4',
          label: 'Lahore Session — Purna Swaraj Resolution',
          sublabel: '1929',
          detail: 'Jawaharlal Nehru presided; 26 Jan 1930 declared Independence Day.',
        },
        {
          id: 'p5',
          label: 'Poona Pact (Gandhi & Ambedkar)',
          sublabel: '1932',
          detail: 'Replaced separate electorates for depressed classes with reserved seats.',
        },
        {
          id: 'p6',
          label: 'Quit India Resolution (Gowalia Tank)',
          sublabel: '1942',
          detail: 'Launched on 8 August 1942 with the call "Do or Die".',
        },
      ],
      explanation:
        'Chronology: Surat Split (1907) → Lucknow Pact (1916) → Chauri Chaura (1922) → Purna Swaraj (1929) → Poona Pact (1932) → Quit India (1942).',
    },
  },
  {
    id: 'ar_upsc_polity_match_1',
    examId: 'upsc',
    examTitle: 'UPSC CSE & Services',
    subject: 'Indian Polity',
    title: 'Constitutional Schedules & Writs Match',
    description:
      'Pair each Schedule or Writ with its exact constitutional mandate in minimum tries.',
    gameType: 'match_pairs',
    difficulty: 'foundation',
    estimatedMinutes: 3,
    isPublished: true,
    sortOrder: 3,
    payload: {
      kind: 'match_pairs',
      leftColumnLabel: 'Schedule / Writ',
      rightColumnLabel: 'Constitutional Subject',
      pairs: [
        {
          id: 'mp1',
          left: 'Seventh Schedule',
          right: 'Union, State & Concurrent Lists',
          explanation: 'Divides legislative powers between Centre and States.',
        },
        {
          id: 'mp2',
          left: 'Tenth Schedule',
          right: 'Anti-Defection Law (52nd Amendment)',
          explanation: 'Disqualification of legislators on grounds of defection.',
        },
        {
          id: 'mp3',
          left: 'Habeas Corpus',
          right: 'Produce a detained person before court',
          explanation: 'Protects individual liberty against unlawful detention.',
        },
        {
          id: 'mp4',
          left: 'Mandamus',
          right: 'Command to perform public official duty',
          explanation: 'Issued to public officials failing to discharge statutory duty.',
        },
        {
          id: 'mp5',
          left: 'Eleventh Schedule',
          right: '29 Functional Matters of Panchayats',
          explanation: 'Inserted by the 73rd Constitutional Amendment Act, 1992.',
        },
      ],
    },
  },
  {
    id: 'ar_upsc_env_flashcards_1',
    examId: 'upsc',
    examTitle: 'UPSC CSE & Services',
    subject: 'Environment & Ecology',
    title: 'Protected Areas & Conventions Flashcards',
    description:
      'Active spaced-recall cards covering Ramsar Wetlands, UNESCO conventions, and key species.',
    gameType: 'flashcards',
    difficulty: 'moderate',
    estimatedMinutes: 4,
    isPublished: true,
    sortOrder: 4,
    payload: {
      kind: 'flashcards',
      cards: [
        {
          id: 'fc1',
          tag: 'Wetlands',
          front: 'What is the Montreux Record under the Ramsar Convention?',
          back: 'A register of Ramsar wetland sites where changes in ecological character have occurred or are likely due to pollution or human interference. In India: Keoladeo National Park & Loktak Lake.',
          mnemonic: 'Montreux = Monitor Threatened Wetlands (Keoladeo + Loktak in India).',
        },
        {
          id: 'fc2',
          tag: 'Biodiversity',
          front: 'Which Schedule of the Wildlife Protection Act, 1972 gives the highest protection after the 2022 Amendment?',
          back: 'Schedule I (animal species with highest level of protection) and Schedule IV (CITES-listed specimens).',
          mnemonic: 'Post-2022 amendment rationalized WPA from 6 schedules down to 4.',
        },
        {
          id: 'fc3',
          tag: 'Climate Treaty',
          front: 'What distinguishes the Kigali Amendment to the Montreal Protocol?',
          back: 'It mandates the phasedown of Hydrofluorocarbons (HFCs), which are potent greenhouse gases even though they do not deplete the ozone layer.',
          mnemonic: 'Montreal = Ozone (CFCs); Kigali = Climate warming HFCs.',
        },
        {
          id: 'fc4',
          tag: 'Species Habitat',
          front: 'Where is the only natural habitat of the Sangai (brow-antlered) deer?',
          back: 'Keibul Lamjao National Park on Loktak Lake in Manipur — the world’s only floating national park (phumdis).',
          mnemonic: 'Sangai dances on floating phumdis of Loktak, Manipur.',
        },
      ],
    },
  },
  {
    id: 'ar_upsc_econ_cloze_1',
    examId: 'upsc',
    examTitle: 'UPSC CSE & Services',
    subject: 'Indian Economy',
    title: 'Macroeconomics & Budget Cloze Recall',
    description:
      'Recall high-yield RBI monetary instruments and fiscal policy terms from context.',
    gameType: 'cloze',
    difficulty: 'moderate',
    estimatedMinutes: 3,
    isPublished: true,
    sortOrder: 5,
    payload: {
      kind: 'cloze',
      items: [
        {
          id: 'c1',
          promptBefore: 'The policy interest rate at which the RBI lends short-term funds to commercial banks against government securities is the ',
          blankAnswer: 'REPO RATE',
          promptAfter: '.',
          acceptedVariants: ['REPO', 'REPO RATE'],
          options: ['REPO RATE', 'BANK RATE', 'CRR', 'SLR'],
          explanation: 'Repo Rate (Repurchase Option) is the primary signaling policy rate set by the MPC.',
        },
        {
          id: 'c2',
          promptBefore: 'Fiscal Deficit minus Interest Payments equals the ',
          blankAnswer: 'PRIMARY DEFICIT',
          promptAfter: '.',
          acceptedVariants: ['PRIMARY DEFICIT'],
          options: ['PRIMARY DEFICIT', 'REVENUE DEFICIT', 'MONETIZED DEFICIT', 'EFFECTIVE DEFICIT'],
          explanation: 'Primary Deficit shows borrowing needed excluding past debt-servicing burden.',
        },
        {
          id: 'c3',
          promptBefore: 'Under Basel III and RBI norms, commercial banks must hold liquid assets like cash, gold, or G-Secs equal to a fixed % of NDTL known as ',
          blankAnswer: 'SLR',
          promptAfter: '.',
          acceptedVariants: ['SLR', 'STATUTORY LIQUIDITY RATIO'],
          options: ['SLR', 'CRR', 'MSF', 'LAF'],
          explanation: 'Statutory Liquidity Ratio (SLR) is maintained by banks themselves, unlike CRR held with RBI.',
        },
      ],
    },
  },
  {
    id: 'ar_banking_crossword_1',
    examId: 'banking',
    examTitle: 'Banking & RBI (IBPS / SBI)',
    subject: 'Banking Awareness',
    title: 'RBI & Financial Terms Crossword',
    description:
      'Crack core banking acronyms, payment rails, and central-bank concepts in one crossword.',
    gameType: 'crossword',
    difficulty: 'foundation',
    estimatedMinutes: 5,
    isPublished: true,
    sortOrder: 1,
    payload: {
      kind: 'crossword',
      rows: 7,
      cols: 9,
      // Verified grid:
      // 1 Across (r0,c0): B A N K R A T E? Let's keep super clean 5-6 letter banking words:
      // 1 Across (r0,c1): R E P O (0,1..0,4) -> E at (0,2), P at (0,3)
      // 2 Down   (r0,c2): E M I (0,2..2,2) -> I at (2,2)
      // 3 Across (r2,c0): N I F T Y (2,0..2,4) -> (2,2)='F' no! EMI[2]=I. So word with I at col2: B I T S? Wait: C R I S I L?
      // Let's do:
      //   1 Across (r0,c0): R E S E R V E (0,0..0,6)
      //   2 Down   (r0,c0): R U P E E (0,0..4,0) -> (0,0)=R, (1,0)=U, (2,0)=P, (3,0)=E, (4,0)=E
      //   3 Down   (r0,c4): R E P O (0,4..3,4) -> (0,4)=R (matches RESERVE[4]='R'!), (1,4)=E, (2,4)=P, (3,4)=O
      //   4 Across (r3,c0): E Q U I T Y? Wait (3,0)=E, (3,4)=O -> E _ _ _ O: E U R O (length 4 -> ends c3).
      //   4 Across (r2,c0): P R I M E? (2,0)=P, (2,4)=P? What about P A Y U P (no).
      //   Use (2,0)=P and (2,4)=P -> P _ _ _ P? No, 3 Down at c4 starts R E T A I L -> (2,4)=T!
      //   Then (2,0..2,4): P L A N T? No, banking: D E B I T? (needs D at c0). Wait:
      //   If 2 Down at c0 is D E B I T (0:D? RESERVE has R at 0, E at 1, S at 2, E at 3, R at 4, V at 5, E at 6)!
      //   Start 2 Down at (0,1): E M I (0:E, 1:M, 2:I) or E Q U I T Y (0:E, 1:Q, 2:U, 3:I, 4:T, 5:Y).
      //   Start 3 Down at (0,4): R E P O (0:R, 1:E, 2:P, 3:O).
      //   At r2: c1='U', c4='P' -> S U R P L U S? (c0=S, c1=U, c2=R, c3=P? no c4=P: S U P P L Y? c1=U, c4=L no).
      //   Look at c1='U' and c4='P': C O U P O N (no) -> R U P E E (r2,c0='R', c1='U', c2='P', c3='E', c4='E'? no REPO[2]='P').
      //   If c2='P' and c4='P': _ U _ _ P -> Wait what if 3 Down at c4 is R A T I O (0:R,1:A,2:T,3:I,4:O)?
      //   Then at r2: c1='U', c4='T' -> T R U S T (c0=T, c1=R no), C O U R T (c0=C, c1=O, c2=U, c3=R, c4=T -> misses c1!), A U D I T!
      //   CHECK A U D I T at r2, c0..c4:
      //     c0=A, c1=U (matches EQUITY[2]='U'!), c2=D, c3=I, c4=T (matches RATIO[2]='T'!)!
      //   AND check r4: EQUITY[4]='T' at (4,1), RATIO[4]='O' at (4,4):
      //     _ T _ _ O -> S T O C K? (c0=S, c1=T, c2=O, c3=C, c4=K? RATIO[4] is O -> what word has T at c1 and O at c4? _ T _ _ O).
      //   Or at r3: EQUITY[3]='I' at (3,1), RATIO[3]='I' at (3,4)!
      //     Word with I at c1 and I at c4 -> M I N I? (ends c3).
      //   How about 4 Down at c6: E N C A S H? (r0,c6='E', r1='N', r2='C', r3='A', r4='S', r5='H').
      //   And 5 Across at r4, c4..c6: O A S? Wait (4,4)='O' (RATIO[4]), (4,6)='S' (ENCASH[4]):
      //     _ _ O _ S -> B O N D S? (c3..c7: c4=O, c5=N, c6=D no).
      //     Word with O at c4 and S at c6 -> L O A N S? c3=L, c4=O, c5=A, c6=N, c7=S (c6='N' vs S).
      //     What about C O S T S? c3=C, c4=O, c5=S, c6=T, c7=S. Wait (4,6) is 'S' from ENCASH[4]!
      //     Word with O at c4 and S at c6 (2 apart: O _ S): L O S S (c3=L, c4=O, c5=S, c6=S)!
      //     Even better: C R O S S (c2=C, c3=R, c4=O, c5=S, c6=S) or F O R E X? No, LOSS (Net Loss)! Or at r3: c4='I', c6='A' -> V I S A (c3=V, c4=I, c5=S, c6=A)!
      //   Check V I S A at r3, c3..c6: c3=V, c4=I (RATIO[3]='I'!), c5=S, c6=A (ENCASH[3]='A'!)
      //   AND 6 Across at r5, c1..c6? Wait (5,1)='Y' (EQUITY[5]), (5,6)='H' (ENCASH[5]): Y I E L D (starts c1: c1=Y, c2=I, c3=E, c4=L, c5=D)! Doesn't touch c6, touches EQUITY cleanly!
      entries: [
        {
          number: 1,
          direction: 'across',
          answer: 'RESERVE',
          clue: 'Central word in RBI — India’s central banking institution',
          row: 0,
          col: 0,
          hint: 'Reserve Bank of India',
        },
        {
          number: 2,
          direction: 'down',
          answer: 'EQUITY',
          clue: 'Ownership capital raised through shares rather than debt',
          row: 0,
          col: 1,
          hint: 'Shareholders’ stake',
        },
        {
          number: 3,
          direction: 'down',
          answer: 'RATIO',
          clue: 'Cash Reserve _____ (CRR) or Statutory Liquidity _____ (SLR)',
          row: 0,
          col: 4,
          hint: '5-letter proportion word',
        },
        {
          number: 4,
          direction: 'down',
          answer: 'ENCASH',
          clue: 'Convert a cheque or demand draft into immediate cash',
          row: 0,
          col: 6,
          hint: 'Redeem for money',
        },
        {
          number: 5,
          direction: 'across',
          answer: 'AUDIT',
          clue: 'Official statutory inspection of bank accounts and compliance',
          row: 2,
          col: 0,
          hint: 'Financial examination',
        },
        {
          number: 6,
          direction: 'across',
          answer: 'VISA',
          clue: 'Global payment card network (alongside RuPay & Mastercard)',
          row: 3,
          col: 3,
          hint: '4-letter card network',
        },
        {
          number: 7,
          direction: 'across',
          answer: 'YIELD',
          clue: 'Annualized return earned on a bond or government security',
          row: 5,
          col: 1,
          hint: 'Bond return rate',
        },
      ],
    },
  },
  {
    id: 'ar_banking_puzzle_1',
    examId: 'banking',
    examTitle: 'Banking & RBI (IBPS / SBI)',
    subject: 'Reasoning Ability',
    title: '6-Floor Bank Officer Puzzle',
    description:
      'Use deductive clues to arrange 6 officers from Floor 6 (top) down to Floor 1 (ground).',
    gameType: 'puzzle',
    difficulty: 'moderate',
    estimatedMinutes: 5,
    isPublished: true,
    sortOrder: 2,
    payload: {
      kind: 'puzzle',
      puzzleStyle: 'deduction_grid',
      instruction:
        'Order the 6 officers from Floor 6 (top) to Floor 1 (bottom). Clues: (1) Priya lives on the top floor. (2) Exactly two people live between Priya and Kabir. (3) Meera lives immediately above Kabir. (4) Arjun lives on an even-numbered floor below Kabir. (5) Tanya lives immediately below Arjun, and Dev fills the remaining floor.',
      items: [
        { id: 'b6', label: 'Priya', sublabel: 'Floor 6', detail: 'Top floor per clue 1.' },
        { id: 'b5', label: 'Dev', sublabel: 'Floor 5', detail: 'Only remaining odd floor above Meera.' },
        { id: 'b4', label: 'Meera', sublabel: 'Floor 4', detail: 'Immediately above Kabir (Floor 3).' },
        { id: 'b3', label: 'Kabir', sublabel: 'Floor 3', detail: 'Two floors below Priya (6 → 5,4 → 3).' },
        { id: 'b2', label: 'Arjun', sublabel: 'Floor 2', detail: 'Even floor below Kabir.' },
        { id: 'b1', label: 'Tanya', sublabel: 'Floor 1', detail: 'Immediately below Arjun.' },
      ],
      explanation:
        'Priya = 6 → two floors between Priya & Kabir puts Kabir at 3 → Meera immediately above Kabir = 4 → Arjun on even floor below Kabir = 2 → Tanya below Arjun = 1 → Dev = 5.',
    },
  },
  {
    id: 'ar_banking_match_1',
    examId: 'banking',
    examTitle: 'Banking & RBI (IBPS / SBI)',
    subject: 'Quantitative Aptitude',
    title: 'Speed Quant Formulas Match',
    description: 'Match financial & quantitative aptitude formulas to their concepts rapidly.',
    gameType: 'match_pairs',
    difficulty: 'foundation',
    estimatedMinutes: 3,
    isPublished: true,
    sortOrder: 3,
    payload: {
      kind: 'match_pairs',
      leftColumnLabel: 'Concept',
      rightColumnLabel: 'Key Formula',
      pairs: [
        { id: 'q1', left: '2-Year CI − SI Difference', right: 'P × (r / 100)²' },
        { id: 'q2', left: 'Downstream Speed', right: 'Boat Speed + Stream Speed' },
        { id: 'q3', left: 'Successive % Change (a%, b%)', right: 'a + b + (ab / 100)' },
        { id: 'q4', left: 'Average Speed (Equal Distances)', right: '2xy / (x + y)' },
      ],
    },
  },
  {
    id: 'ar_ssc_crossword_1',
    examId: 'ssc',
    examTitle: 'SSC CGL & CHSL',
    subject: 'General Science & Geography',
    title: 'SSC Science & Geography Crossword',
    description:
      'High-frequency SSC CGL Tier-1 physics units, elements, and Indian river terms.',
    gameType: 'crossword',
    difficulty: 'foundation',
    estimatedMinutes: 4,
    isPublished: true,
    sortOrder: 1,
    payload: {
      kind: 'crossword',
      rows: 7,
      cols: 9,
      // Verified grid:
      // 1 Across (r0,c0): N E W T O N (0,0..0,5) -> N at 0, W at 2, O at 4
      // 2 Down   (r0,c2): W A T T (0,2..3,2) -> W(0,2), A(1,2), T(2,2), T(3,2)
      // 3 Down   (r0,c4): O H M (0,4..2,4) -> O(0,4), H(1,4), M(2,4)
      // 4 Across (r2,c1): A T O M (2,1..2,4) -> A(2,1), T(2,2 matches WATT[2]), O(2,3), M(2,4 matches OHM[2])!
      // 5 Down   (r2,c1): A R G O N (2,1..6,1) -> A(2,1 matches ATOM[0]), R(3,1), G(4,1), O(5,1), N(6,1)
      // 6 Across (r4,c1): G A N G A (4,1..4,5) -> G(4,1 matches ARGON[2]), A(4,2), N(4,3), G(4,4), A(4,5)
      entries: [
        {
          number: 1,
          direction: 'across',
          answer: 'NEWTON',
          clue: 'SI unit of Force (kg·m/s²)',
          row: 0,
          col: 0,
          hint: 'Named after Sir Isaac ______',
        },
        {
          number: 2,
          direction: 'down',
          answer: 'WATT',
          clue: 'SI unit of Electric Power (Joule per second)',
          row: 0,
          col: 2,
          hint: '1 kilowatt = 1000 _____',
        },
        {
          number: 3,
          direction: 'down',
          answer: 'OHM',
          clue: 'SI unit of Electrical Resistance (Ω)',
          row: 0,
          col: 4,
          hint: 'V = I × R law',
        },
        {
          number: 4,
          direction: 'across',
          answer: 'ATOM',
          clue: 'Smallest unit of an element retaining chemical properties',
          row: 2,
          col: 1,
          hint: 'Nucleus + electrons',
        },
        {
          number: 5,
          direction: 'down',
          answer: 'ARGON',
          clue: 'Most abundant noble gas (~0.93%) in Earth’s atmosphere',
          row: 2,
          col: 1,
          hint: 'Inert gas used in bulbs',
        },
        {
          number: 6,
          direction: 'across',
          answer: 'GANGA',
          clue: 'Longest river flowing primarily in India (2,525 km)',
          row: 4,
          col: 1,
          hint: 'Originates at Gangotri',
        },
      ],
    },
  },
  {
    id: 'ar_ssc_match_1',
    examId: 'ssc',
    examTitle: 'SSC CGL & CHSL',
    subject: 'Static GK',
    title: 'Classical Dances & States Match',
    description: 'Rapid recall of Indian classical dance forms and their states of origin.',
    gameType: 'match_pairs',
    difficulty: 'foundation',
    estimatedMinutes: 3,
    isPublished: true,
    sortOrder: 2,
    payload: {
      kind: 'match_pairs',
      leftColumnLabel: 'Dance Form',
      rightColumnLabel: 'State',
      pairs: [
        { id: 's1', left: 'Kathakali', right: 'Kerala' },
        { id: 's2', left: 'Kuchipudi', right: 'Andhra Pradesh' },
        { id: 's3', left: 'Bharatanatyam', right: 'Tamil Nadu' },
        { id: 's4', left: 'Sattriya', right: 'Assam' },
        { id: 's5', left: 'Manipuri', right: 'Manipur' },
      ],
    },
  },
  {
    id: 'ar_state_psc_cloze_1',
    examId: 'state_psc',
    examTitle: 'State PSC & CAPF',
    subject: 'Governance & Commissions',
    title: 'Constitutional Bodies & Committees Cloze',
    description: 'Complete key Article and Commission facts often tested in State PCS & CAPF.',
    gameType: 'cloze',
    difficulty: 'moderate',
    estimatedMinutes: 4,
    isPublished: true,
    sortOrder: 1,
    payload: {
      kind: 'cloze',
      items: [
        {
          id: 'sp1',
          promptBefore: 'The Finance Commission of India is constituted every 5 years by the President under Article ',
          blankAnswer: '280',
          promptAfter: '.',
          options: ['280', '315', '324', '148'],
          explanation: 'Article 280 provides for the Finance Commission to recommend Centre-State tax devolution.',
        },
        {
          id: 'sp2',
          promptBefore: 'The three-tier Panchayati Raj system in India was first recommended by the ',
          blankAnswer: 'BALWANT RAI MEHTA',
          promptAfter: ' Committee (1957).',
          acceptedVariants: ['BALWANT RAI MEHTA', 'B R MEHTA'],
          options: ['BALWANT RAI MEHTA', 'ASHOK MEHTA', 'SARKARIA', 'L M SINGHVI'],
          explanation: 'Balwant Rai Mehta Committee recommended democratic decentralization via 3-tier Panchayats.',
        },
      ],
    },
  },
];

export const SEED_ACTIVE_RECALL_GAMES: ActiveRecallGame[] = RAW_SEED_GAMES.map((item) => ({
  id: item.id,
  examId: item.examId,
  examTitle: item.examTitle,
  nodeId: item.nodeId,
  nodePathLabel: item.nodePathLabel,
  subject: item.subject,
  title: item.title,
  description: item.description,
  notesSummary: item.notesSummary,
  gameType: item.gameType,
  difficulty: item.difficulty,
  estimatedMinutes: item.estimatedMinutes,
  isPublished: item.isPublished,
  sortOrder: item.sortOrder,
  createdByBot: false,
  payloadJson: JSON.stringify(item.payload),
}));
