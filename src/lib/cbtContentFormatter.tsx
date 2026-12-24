import { Fragment, type ReactNode } from 'react';
import { captureMonitorEvent } from './errorMonitor';

export interface ParsedExamTable {
  headers: string[];
  rows: string[][];
}

export const CBT_EXAM_SHEET_HEADERS = [
  'category',
  'domain',
  'body',
  'exam',
  'section',
  'sectionOrder',
  'sectionDurationMins',
  'sectionLockOneWay',
  'testId',
  'testTitle',
  'questionOrder',
  'passageId',
  'isFree',
  'isVisible',
  'unlockDate',
  'durationMins',
  'positiveMarks',
  'negativeMarks',
  'difficulty',
  'badgeText',
  'topic',
  'prompt',
  'promptAltLang',
  'tableData',
  'imageUrl',
  'optionA',
  'optionB',
  'optionC',
  'optionD',
  'optionAAlt',
  'optionBAlt',
  'optionCAlt',
  'optionDAlt',
  'correctIndex',
  'explanation',
  'shortcutTip',
] as const;

const DRIVE_ID_RE = /^[a-zA-Z0-9_-]{18,100}$/;

/**
 * Extracts a safe Google Drive Folder ID from either a full Drive folder URL or a raw ID.
 */
export function extractDriveFolderId(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (DRIVE_ID_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 'drive.google.com') return null;
    const folderMatch = parsed.pathname.match(/\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]{18,100})/i);
    if (folderMatch) return folderMatch[1];
    const idParam = parsed.searchParams.get('id');
    if (idParam && DRIVE_ID_RE.test(idParam)) return idParam;
  } catch {
    return null;
  }
  return null;
}

/**
 * Normalizes a Google Drive image link or raw Drive file ID into a fast thumbnail URL
 * (https://drive.google.com/thumbnail?id=FILE_ID&sz=s1200) and rejects unsafe schemes/hosts.
 */
export function normalizeDriveImageUrl(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  // Allow safe relative app assets
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  // Raw Drive file ID
  if (DRIVE_ID_RE.test(trimmed)) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(trimmed)}&sz=s1200`;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();

    if (host === 'drive.google.com') {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{18,100})/i);
      const id = fileMatch?.[1] || parsed.searchParams.get('id') || '';
      if (id && DRIVE_ID_RE.test(id)) {
        const sizeParam = parsed.searchParams.get('sz');
        const safeSize = sizeParam && /^s\d{3,4}$/i.test(sizeParam) ? sizeParam : 's1200';
        return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=${safeSize}`;
      }
      return '';
    }

    if (host === 'lh3.googleusercontent.com' || host === 'drive.usercontent.google.com') {
      return parsed.toString();
    }

    return '';
  } catch {
    return '';
  }
}

function ensureAuthUserParam(url: string, ownerEmail = 'scorevault47@gmail.com'): string {
  const raw = url.trim();
  if (!raw || !/^https?:\/\//i.test(raw)) return '';
  const hashIdx = raw.indexOf('#');
  const hash = hashIdx >= 0 ? raw.slice(hashIdx) : '';
  const withoutHash = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
  const normalized = withoutHash
    .replace(/^(https:\/\/(?:docs|drive)\.google\.com\/(?:spreadsheets|document|presentation|drive))\/u\/\d+\//i, '$1/')
    .replace(/([?&])authuser=[^&]*&?/gi, '$1')
    .replace(/[?&]+$/, '')
    .replace(/\?&/, '?');
  const authQ = `authuser=${encodeURIComponent(ownerEmail)}`;
  return `${normalized}${normalized.includes('?') ? '&' : '?'}${authQ}${hash}`;
}

export function buildGeminiExamLinksPrompt(params: {
  examKey: string;
  label: string;
  sheetUrlOrId: string;
  docUrlOrId?: string;
  driveFolderUrlOrId: string;
}): string {
  const sheetRaw = params.sheetUrlOrId.trim();
  const sheetId = sheetRaw.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1] || sheetRaw;
  const sheetUrl = sheetRaw.startsWith('http')
    ? ensureAuthUserParam(sheetRaw)
    : sheetId
    ? ensureAuthUserParam(`https://docs.google.com/spreadsheets/d/${sheetId}/edit`)
    : '';

  const docRaw = (params.docUrlOrId || '').trim();
  const docId = docRaw.match(/\/document\/d\/([a-zA-Z0-9_-]+)/)?.[1] || (/^[a-zA-Z0-9_-]{16,120}$/.test(docRaw) ? docRaw : '');
  const docUrl = docRaw.startsWith('http')
    ? ensureAuthUserParam(docRaw)
    : docId
    ? ensureAuthUserParam(`https://docs.google.com/document/d/${docId}/edit`)
    : '';

  const folderRaw = params.driveFolderUrlOrId.trim();
  const folderId = extractDriveFolderId(folderRaw);
  const folderUrl = folderRaw.startsWith('http')
    ? ensureAuthUserParam(folderRaw)
    : folderId
    ? ensureAuthUserParam(`https://drive.google.com/drive/folders/${folderId}`)
    : '';

  return Array.from(new Set([sheetUrl, docUrl, folderUrl].filter(Boolean))).join('\n');
}

function isMarkdownSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

function splitPipeRow(line: string): string[] {
  const cleaned = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return cleaned.split('|').map((c) => c.trim());
}

/**
 * Parses tableData from JSON ({"headers":[...],"rows":[[...]]}), pipe-delimited rows,
 * or Markdown tables into structured headers + rows for distortion-free HTML table rendering.
 */
export function parseTableData(raw: string | undefined | null): ParsedExamTable | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;

  // 1. JSON {"headers":[...],"rows":[[...]]}
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as { headers?: unknown; rows?: unknown };
        if (Array.isArray(obj.headers) && Array.isArray(obj.rows)) {
          const headers = obj.headers.map((h) => String(h ?? '').trim());
          const rows = obj.rows
            .filter(Array.isArray)
            .map((r) => (r as unknown[]).map((c) => String(c ?? '').trim()));
          if (headers.length > 0 || rows.length > 0) {
            return { headers, rows };
          }
        }
      } else if (Array.isArray(parsed) && parsed.length > 0) {
        if (Array.isArray(parsed[0])) {
          const matrix = parsed.map((r) =>
            Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : [String(r ?? '').trim()]
          );
          return { headers: matrix[0], rows: matrix.slice(1) };
        }
      }
    } catch (err) {
      captureMonitorEvent({
        severity: 'WARNING',
        category: 'Sheet',
        source: 'table_data_parser',
        errorCode: 'MALFORMED_TABLE_JSON',
        summary: `Malformed tableData JSON fell back to pipe/Markdown parser: ${trimmed.slice(0, 80)}`,
        context: {
          extra: err instanceof Error ? err.message : 'Invalid JSON tableData',
        },
      });
      // Fall through to pipe/Markdown parser
    }
  }

  // 2. Pipe-delimited / Markdown table
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  // Support single-line semicolon-separated pipe rows if pasted into one Sheet cell
  const expandedLines =
    lines.length === 1 && lines[0].includes(';;')
      ? lines[0].split(';;').map((l) => l.trim()).filter(Boolean)
      : lines;

  if (!expandedLines.some((l) => l.includes('|'))) return null;

  const matrix = expandedLines
    .map(splitPipeRow)
    .filter((cells) => cells.some((c) => c.length > 0));
  if (matrix.length === 0) return null;

  const filtered = matrix.filter((cells, idx) => !(idx === 1 && isMarkdownSeparatorRow(cells)));
  if (filtered.length === 0) return null;

  const colCount = Math.max(...filtered.map((r) => r.length));
  if (colCount < 2) return null;

  const normalizeRow = (r: string[]) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return copy;
  };

  return {
    headers: normalizeRow(filtered[0]),
    rows: filtered.slice(1).map(normalizeRow),
  };
}

/**
 * Extracts an embedded Markdown table out of a prompt/passage string so it can be rendered
 * inside a distortion-free HTML table while keeping surrounding prose intact.
 */
export function extractInlineMarkdownTable(text: string): {
  before: string;
  table: ParsedExamTable | null;
  after: string;
} {
  if (!text || !text.includes('|')) {
    return { before: text, table: null, after: '' };
  }
  const lines = text.split(/\r?\n/);
  let start = -1;
  let end = -1;
  for (let i = 0; i < lines.length; i++) {
    const isTableLine = lines[i].includes('|') && splitPipeRow(lines[i]).length >= 2;
    if (isTableLine && start === -1) {
      start = i;
      end = i;
    } else if (isTableLine && start !== -1) {
      end = i;
    } else if (!isTableLine && start !== -1) {
      if (end - start >= 1) break;
      start = -1;
      end = -1;
    }
  }
  if (start === -1 || end - start < 1) {
    return { before: text, table: null, after: '' };
  }
  const candidate = lines.slice(start, end + 1).join('\n');
  const parsed = parseTableData(candidate);
  if (!parsed || parsed.rows.length === 0) {
    return { before: text, table: null, after: '' };
  }
  return {
    before: lines.slice(0, start).join('\n').trim(),
    table: parsed,
    after: lines.slice(end + 1).join('\n').trim(),
  };
}

function cleanLatexSymbols(input: string): string {
  return input
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\cdot/g, '·')
    .replace(/\\pm/g, '±')
    .replace(/\\leq|\\le\b/g, '≤')
    .replace(/\\geq|\\ge\b/g, '≥')
    .replace(/\\neq|\\ne\b/g, '≠')
    .replace(/\\approx/g, '≈')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\degree|\\circ/g, '°')
    .replace(/\\%/g, '%')
    .replace(/\\Rs\.?/g, '₹')
    .replace(/\\infty/g, '∞')
    .replace(/\\rightarrow|\\to\b/g, '→')
    .replace(/\$([^$\n]{1,120})\$/g, '$1');
}

/**
 * Safely renders exam text with fractions (\frac{a}{b}), exponents (x^2, 10^{-3}),
 * square roots (\sqrt{x}), and common symbols as pure React JSX (never raw LaTeX or HTML injection).
 */
export function formatExamText(raw: string | undefined | null): ReactNode {
  if (!raw) return null;
  const cleaned = cleanLatexSymbols(String(raw));
  const lines = cleaned.split(/\r?\n/);

  return lines.map((line, lineIdx) => {
    const tokenRegex =
      /(\\frac\{[^{}]+\}\{[^{}]+\}|\\sqrt\{[^{}]+\}|\^\{[^{}]+\}|\^[a-zA-Z0-9+-]+|_\{[^{}]+\})/g;
    const parts = line.split(tokenRegex);

    const rendered = parts.map((part, idx) => {
      if (!part) return null;

      const fracMatch = part.match(/^\\frac\{([^{}]+)\}\{([^{}]+)\}$/);
      if (fracMatch) {
        return (
          <span
            key={idx}
            className="inline-flex flex-col items-center align-middle mx-0.5 leading-none text-[0.88em] tabular-nums"
          >
            <span className="border-b border-current px-1 pb-[1px]">{fracMatch[1]}</span>
            <span className="px-1 pt-[1px]">{fracMatch[2]}</span>
          </span>
        );
      }

      const sqrtMatch = part.match(/^\\sqrt\{([^{}]+)\}$/);
      if (sqrtMatch) {
        return (
          <span key={idx} className="inline-flex items-baseline whitespace-nowrap tabular-nums">
            <span className="mr-px font-semibold">√</span>
            <span className="border-t border-current px-0.5 leading-tight">{sqrtMatch[1]}</span>
          </span>
        );
      }

      const bracedSup = part.match(/^\^\{([^{}]+)\}$/);
      if (bracedSup) {
        return (
          <sup key={idx} className="text-[0.72em] leading-none font-semibold tabular-nums">
            {bracedSup[1]}
          </sup>
        );
      }

      const simpleSup = part.match(/^\^([a-zA-Z0-9+-]+)$/);
      if (simpleSup) {
        return (
          <sup key={idx} className="text-[0.72em] leading-none font-semibold tabular-nums">
            {simpleSup[1]}
          </sup>
        );
      }

      const bracedSub = part.match(/^_\{([^{}]+)\}$/);
      if (bracedSub) {
        return (
          <sub key={idx} className="text-[0.72em] leading-none font-medium tabular-nums">
            {bracedSub[1]}
          </sub>
        );
      }

      return <Fragment key={idx}>{part}</Fragment>;
    });

    return (
      <Fragment key={lineIdx}>
        {lineIdx > 0 && <br />}
        {rendered}
      </Fragment>
    );
  });
}

/**
 * Distortion-free semantic HTML table with sticky header, sticky first column,
 * tabular numerals, crisp cell borders, and horizontal scroll on narrow screens.
 */
export function DistortionFreeTable({
  data,
  caption,
  compact = false,
}: {
  data: ParsedExamTable;
  caption?: string;
  compact?: boolean;
}) {
  if (!data || (data.headers.length === 0 && data.rows.length === 0)) return null;
  const pad = compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs';

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-auto sv-scroll-pane rounded-[12px] border border-[#E5EAF2] dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xs">
      <table className="w-full min-w-max border-collapse text-left tabular-nums">
        {caption && (
          <caption className="caption-top px-3 py-1.5 text-left text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700">
            {formatExamText(caption)}
          </caption>
        )}
        {data.headers.length > 0 && (
          <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800">
            <tr>
              {data.headers.map((h, i) => (
                <th
                  key={i}
                  scope="col"
                  className={`${pad} font-bold text-slate-800 dark:text-slate-100 border-b border-r last:border-r-0 border-slate-300 dark:border-slate-700 whitespace-nowrap ${
                    i === 0 ? 'sticky left-0 z-30 bg-slate-100 dark:bg-slate-800 shadow-[1px_0_0_rgba(148,163,184,0.4)]' : ''
                  }`}
                >
                  {formatExamText(h)}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {data.rows.map((row, rIdx) => (
            <tr
              key={rIdx}
              className="odd:bg-white even:bg-slate-50/70 dark:odd:bg-slate-900 dark:even:bg-slate-800/40"
            >
              {row.map((cell, cIdx) => {
                const isFirst = cIdx === 0;
                return isFirst ? (
                  <th
                    key={cIdx}
                    scope="row"
                    className={`${pad} font-semibold text-slate-800 dark:text-slate-100 border-b border-r border-slate-200 dark:border-slate-700 whitespace-nowrap sticky left-0 z-10 ${
                      rIdx % 2 === 0
                        ? 'bg-white dark:bg-slate-900'
                        : 'bg-slate-50 dark:bg-slate-800'
                    } shadow-[1px_0_0_rgba(148,163,184,0.3)]`}
                  >
                    {formatExamText(cell)}
                  </th>
                ) : (
                  <td
                    key={cIdx}
                    className={`${pad} text-slate-700 dark:text-slate-200 border-b border-r last:border-r-0 border-slate-200 dark:border-slate-700 whitespace-nowrap`}
                  >
                    {formatExamText(cell)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
