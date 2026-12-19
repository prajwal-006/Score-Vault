import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderTree,
  Loader2,
  Lock,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  downloadSampleExcelTemplate,
  parseExcelWorkbookForActiveRecallAsync,
  parseExcelWorkbookForTestsAsync,
  type ExcelActiveRecallImportPlan,
  type ExcelTestsImportPlan,
} from '../../lib/excelBulkImporter';
import {
  commitExcelRecallPlanViaBackend,
  commitExcelTestsPlanViaBackend,
} from '../../lib/googleSheetsSync';
import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  UpscTreeNode,
} from '../../types/platform';

interface ExcelBulkImportModalProps {
  mode: 'tests' | 'active_recall';
  isOpen: boolean;
  onClose: () => void;
  existingUpscNodes?: UpscTreeNode[];
  existingRecallNodes?: ActiveRecallTreeNode[];
  existingRecallGames?: ActiveRecallGame[];
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  onLegacyFallback?: () => void;
}

export function ExcelBulkImportModal({
  mode,
  isOpen,
  onClose,
  existingUpscNodes = [],
  existingRecallNodes = [],
  existingRecallGames = [],
  onNotify,
  onLegacyFallback,
}: ExcelBulkImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [progressDetail, setProgressDetail] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPublished, setIsPublished] = useState(true);
  const [dragActive, setDragActive] = useState(false);

  const [testsPlan, setTestsPlan] = useState<ExcelTestsImportPlan | null>(null);
  const [recallPlan, setRecallPlan] = useState<ExcelActiveRecallImportPlan | null>(null);

  if (!isOpen) return null;

  const isTests = mode === 'tests';
  const busy = parsing || committing;

  const resetState = () => {
    setSelectedFiles([]);
    setTestsPlan(null);
    setRecallPlan(null);
    setErrorMsg(null);
    setProgressPct(0);
    setProgressStage('');
    setProgressDetail('');
  };

  const handleClose = () => {
    if (busy) return;
    resetState();
    onClose();
  };

  const handleFilesSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setParsing(true);
    setErrorMsg(null);
    setTestsPlan(null);
    setRecallPlan(null);
    setSelectedFiles(files.map((f) => f.name));
    setProgressPct(5);
    setProgressStage('Reading Excel file(s)...');
    setProgressDetail('');

    try {
      if (isTests) {
        const plan = await parseExcelWorkbookForTestsAsync(
          files,
          existingUpscNodes,
          {},
          (info) => {
            setProgressPct(info.percent);
            setProgressStage(info.stage);
            setProgressDetail(info.detail || '');
          }
        );
        setTestsPlan(plan);
        if (plan.validRowCount === 0) {
          setErrorMsg(
            'No valid questions found. Download the Sample Excel (.xlsx) template to check column names and make sure correctIndex is A, B, C, or D.'
          );
        }
      } else {
        const plan = await parseExcelWorkbookForActiveRecallAsync(
          files,
          existingRecallNodes,
          existingRecallGames,
          {},
          (info) => {
            setProgressPct(info.percent);
            setProgressStage(info.stage);
            setProgressDetail(info.detail || '');
          }
        );
        setRecallPlan(plan);
        if (plan.validRowCount === 0) {
          setErrorMsg(
            'No valid recall cards found. Download the Sample Excel (.xlsx) template to check the required columns.'
          );
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not read the uploaded Excel file.'
      );
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCommit = async () => {
    if (isTests && (!testsPlan || testsPlan.tests.length === 0)) return;
    if (!isTests && (!recallPlan || recallPlan.recallSheets.length === 0)) return;

    setCommitting(true);
    setErrorMsg(null);
    setProgressPct(1);
    setProgressStage('Preparing import...');
    setProgressDetail('');

    try {
      if (isTests && testsPlan) {
        const res = await commitExcelTestsPlanViaBackend(
          testsPlan,
          existingUpscNodes,
          { isPublished },
          (info) => {
            setProgressPct(info.percent);
            setProgressStage(info.stage);
            setProgressDetail(info.detail || '');
          }
        );
        onNotify(
          `Imported ${res.totalQuestions.toLocaleString('en-IN')} question${res.totalQuestions === 1 ? '' : 's'} — ${res.savedTests} new test${res.savedTests === 1 ? '' : 's'}, ${res.updatedTests} updated, ${res.createdNodes} new folder${res.createdNodes === 1 ? '' : 's'}.`,
          'success'
        );
      } else if (!isTests && recallPlan) {
        const res = await commitExcelRecallPlanViaBackend(
          recallPlan,
          existingRecallNodes,
          existingRecallGames,
          { isPublished },
          (info) => {
            setProgressPct(info.percent);
            setProgressStage(info.stage);
            setProgressDetail(info.detail || '');
          }
        );
        onNotify(
          `Imported ${res.totalCards.toLocaleString('en-IN')} card${res.totalCards === 1 ? '' : 's'} — ${res.savedSheets} new sheet${res.savedSheets === 1 ? '' : 's'}, ${res.updatedSheets} updated, ${res.createdNodes} new folder${res.createdNodes === 1 ? '' : 's'}.`,
          'success'
        );
      }
      resetState();
      onClose();
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Failed to save imported Excel data.';
      let msg = rawMsg;
      if (rawMsg.toLowerCase().includes('permission') || rawMsg.toLowerCase().includes('insufficient')) {
        msg =
          'Permission denied while saving to Firestore. Please make sure you are signed in with a verified admin account (e.g., Google sign-in with scorevault47@gmail.com) and try again.';
      }
      setErrorMsg(msg);
      onNotify(msg, 'error');
    } finally {
      setCommitting(false);
    }
  };

  const activePlan = isTests ? testsPlan : recallPlan;
  const canCommit = isTests
    ? Boolean(testsPlan && testsPlan.tests.length > 0 && testsPlan.validRowCount > 0)
    : Boolean(recallPlan && recallPlan.recallSheets.length > 0 && recallPlan.validRowCount > 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={isTests ? 'Import Excel Tests Workbook' : 'Import Excel Active Recall Workbook'}
    >
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-white truncate">
                {isTests ? 'Import Excel (.xlsx / .xls)' : 'Import Active Recall Excel (.xlsx / .xls)'}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 truncate">
                {isTests
                  ? 'Auto-creates Test Series > Domain > Body > Exam > Section > Test safely without wiping existing data.'
                  : 'Auto-creates Active Recall folders and merges flashcard sheets without wiping existing data.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            aria-label="Close Excel importer"
            className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Template Download Strip */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-amber-50/70 dark:bg-amber-950/20 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
              <p className="font-bold text-[#0F172A] dark:text-white">
                Use the standard Excel sheet (<span className="font-mono">Questions_Import</span>)
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                <span className="font-mono">Summary</span> and guide tabs are automatically ignored. Upload one or multiple files at once (e.g., <span className="font-mono">sbi_clerk.xlsx</span>, <span className="font-mono">ibps_po.xlsx</span>).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                downloadSampleExcelTemplate(mode);
                onNotify(`Downloaded Sample Excel (${isTests ? 'Tests' : 'Active Recall'}).`, 'success');
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 hover:border-[#0F172A] dark:hover:border-[#FACC15] text-xs font-extrabold text-[#0F172A] dark:text-white cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-amber-600 dark:text-[#FACC15]" />
              Download Sample Excel (.xlsx)
            </button>
          </div>

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (!busy) void handleFilesSelected(e.dataTransfer.files);
            }}
            className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
              dragActive
                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
              onChange={(e) => void handleFilesSelected(e.target.files)}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-2.5">
              <div className="w-11 h-11 rounded-2xl bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                {busy ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Upload className="w-5 h-5" />
                )}
              </div>
              <div>
                <p className="text-xs sm:text-sm font-extrabold text-[#0F172A] dark:text-white">
                  {selectedFiles.length > 0
                    ? `${selectedFiles.length} file${selectedFiles.length === 1 ? '' : 's'} selected: ${selectedFiles.join(', ')}`
                    : 'Drop your .xlsx or .xls file(s) here'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  category, domain, body, exam, section, testId, testTitle, isFree, topic, prompt, optionA–D, correctIndex, explanation, shortcutTip
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F172A] dark:bg-[#FACC15] hover:opacity-90 text-[#FACC15] dark:text-[#0F172A] text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="w-4 h-4" />
                {selectedFiles.length > 0 ? 'Choose Different Excel File(s)' : 'Choose Excel File(s)'}
              </button>
            </div>

            {/* Chunked Progress Bar */}
            {(busy || (progressPct > 0 && progressPct < 100)) && (
              <div className="mt-4 max-w-md mx-auto text-left space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  <span className="truncate pr-2">{progressStage}</span>
                  <span className="font-mono shrink-0">{progressPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-150"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                </div>
                {progressDetail && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {progressDetail}
                  </p>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Detected Sheets Banner */}
          {activePlan && activePlan.sheets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {activePlan.sheets.map((s) => (
                <div
                  key={`${s.fileName}-${s.selectedSheet}`}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-1.5 text-[11px] text-slate-700 dark:text-slate-300"
                >
                  <span className="font-bold text-[#0F172A] dark:text-white">{s.fileName}</span>
                  {' · sheet '}
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {s.selectedSheet}
                  </span>
                  {s.ignoredSheets.length > 0 && (
                    <span className="text-slate-500 dark:text-slate-400">
                      {' '}
                      (ignored: {s.ignoredSheets.join(', ')})
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Pre-Publish Summary Cards */}
          {activePlan && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-3">
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Total Rows</p>
                <p className="text-xl font-extrabold font-mono text-[#0F172A] dark:text-white mt-0.5">
                  {activePlan.totalRows.toLocaleString('en-IN')}
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5">
                  {activePlan.validRowCount.toLocaleString('en-IN')} valid
                  {activePlan.invalidRowCount > 0 ? ` · ${activePlan.invalidRowCount} invalid` : ''}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-3">
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {isTests ? 'Valid Tests' : 'Recall Sheets'}
                </p>
                <p className="text-xl font-extrabold font-mono text-[#0F172A] dark:text-white mt-0.5">
                  {isTests ? testsPlan!.tests.length : recallPlan!.recallSheets.length}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 font-semibold mt-0.5">
                  {isTests
                    ? `${testsPlan!.newTestCount} new · ${testsPlan!.updateTestCount} update`
                    : `${recallPlan!.newSheetCount} new · ${recallPlan!.updateSheetCount} update`}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-3">
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  New Folders / Sections
                </p>
                <p className="text-xl font-extrabold font-mono text-amber-700 dark:text-[#FACC15] mt-0.5">
                  {activePlan.newNodes.length}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 font-semibold mt-0.5">
                  {activePlan.newNodes.length > 0 ? 'Auto-created on import' : 'Merges into existing tree'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 p-3">
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Free vs. Paid</p>
                <p className="text-xl font-extrabold font-mono text-[#0F172A] dark:text-white mt-0.5">
                  {isTests
                    ? `${testsPlan!.freeTestCount} / ${testsPlan!.paidTestCount}`
                    : `${recallPlan!.freeSheetCount} / ${recallPlan!.paidSheetCount}`}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 font-semibold mt-0.5">
                  Free open · Paid pass-locked
                </p>
              </div>
            </div>
          )}

          {/* Auto-Created Tree Nodes Preview */}
          {activePlan && activePlan.newNodes.length > 0 && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-2">
              <p className="text-xs font-extrabold text-emerald-900 dark:text-emerald-300 inline-flex items-center gap-1.5">
                <FolderTree className="w-4 h-4" />
                New Folders to Auto-Create ({activePlan.newNodes.length})
              </p>
              <div className="max-h-28 overflow-y-auto space-y-1 text-[11px] font-mono text-emerald-900/90 dark:text-emerald-200">
                {activePlan.newNodes.map((n) => (
                  <div key={n.key} className="truncate">
                    + [{n.level}] {n.pathLabel}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grouped Tests / Sheets Preview Table */}
          {isTests && testsPlan && testsPlan.tests.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <div className="bg-slate-100 dark:bg-slate-800 px-3 py-2 flex items-center justify-between text-xs font-bold text-[#0F172A] dark:text-white">
                <span>
                  Tests to Import ({testsPlan.tests.length})
                  {testsPlan.totalPartsEstimate > testsPlan.tests.length
                    ? ` · Auto-splits oversized tests into ${testsPlan.totalPartsEstimate} fast parts`
                    : ''}
                </span>
              </div>
              <div className="max-h-60 overflow-auto">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 sticky top-0 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-bold">Test Title</th>
                      <th className="px-3 py-2 font-bold">Auto Path</th>
                      <th className="px-3 py-2 font-bold">Qs</th>
                      <th className="px-3 py-2 font-bold">Access</th>
                      <th className="px-3 py-2 font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                    {testsPlan.tests.map((t) => (
                      <tr key={t.groupKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-bold">
                          <div>{t.testTitle}</div>
                          {t.testId && (
                            <div className="font-mono text-[10px] text-slate-400">{t.testId}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {t.pathLabel}
                        </td>
                        <td className="px-3 py-2 font-mono font-bold">{t.questions.length}</td>
                        <td className="px-3 py-2">
                          {t.isFree ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                              <Unlock className="w-3 h-3" /> Free
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-[#FACC15] font-bold">
                              <Lock className="w-3 h-3" /> Paid
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-bold">
                          {t.isUpdate ? (
                            <span className="text-sky-700 dark:text-sky-400">Update</span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400">New</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!isTests && recallPlan && recallPlan.recallSheets.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <div className="bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-[#0F172A] dark:text-white">
                Active Recall Sheets to Import ({recallPlan.recallSheets.length})
              </div>
              <div className="max-h-60 overflow-auto">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 sticky top-0 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-bold">Sheet Title</th>
                      <th className="px-3 py-2 font-bold">Auto Path</th>
                      <th className="px-3 py-2 font-bold">Cards</th>
                      <th className="px-3 py-2 font-bold">Access</th>
                      <th className="px-3 py-2 font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                    {recallPlan.recallSheets.map((s) => (
                      <tr key={s.groupKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2 font-bold">{s.testTitle}</td>
                        <td className="px-3 py-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {s.pathLabel}
                        </td>
                        <td className="px-3 py-2 font-mono font-bold">{s.cards.length}</td>
                        <td className="px-3 py-2">
                          {s.isFree ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                              <Unlock className="w-3 h-3" /> Free
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-[#FACC15] font-bold">
                              <Lock className="w-3 h-3" /> Paid
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-bold">
                          {s.isUpdate ? (
                            <span className="text-sky-700 dark:text-sky-400">Update</span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400">New</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Invalid Rows Error Report */}
          {activePlan && activePlan.invalidRows.length > 0 && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/25 p-3 space-y-2">
              <p className="text-xs font-extrabold text-amber-900 dark:text-amber-300">
                Invalid Rows Skipped ({activePlan.invalidRows.length}) — fix these Excel row numbers if needed:
              </p>
              <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] font-mono text-amber-900 dark:text-amber-200">
                {activePlan.invalidRows.slice(0, 200).map((err, idx) => (
                  <div key={`${err.fileName}-${err.rowNumber}-${idx}`}>
                    {err.fileName} · Row {err.rowNumber}: {err.reason}
                    {err.preview ? ` — "${err.preview}"` : ''}
                  </div>
                ))}
                {activePlan.invalidRows.length > 200 && (
                  <div className="font-bold">
                    ...and {activePlan.invalidRows.length - 200} more invalid rows.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isPublished}
                disabled={busy}
                onChange={(e) => setIsPublished(e.target.checked)}
              />
              Publish live immediately
            </label>

            {onLegacyFallback && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  resetState();
                  onClose();
                  onLegacyFallback();
                }}
                className="text-[11px] font-semibold text-slate-500 hover:text-[#0F172A] dark:text-slate-400 dark:hover:text-white underline cursor-pointer disabled:opacity-50"
              >
                Use CSV / JSON instead
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canCommit || busy}
              onClick={() => void handleCommit()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-45"
            >
              {committing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {committing
                ? 'Importing...'
                : isTests
                  ? `Import ${testsPlan?.tests.length || 0} Test${testsPlan?.tests.length === 1 ? '' : 's'}`
                  : `Import ${recallPlan?.recallSheets.length || 0} Sheet${recallPlan?.recallSheets.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
