import type {
  ActiveRecallGame,
  ActiveRecallTreeNode,
  FlashcardItem,
  UpscCategoryType,
  UpscTreeNode,
  UpscTreeQuestion,
} from '../types/platform';
import {
  EXCEL_IMPORT_COLUMNS,
  normalizeIsFree,
  parseStrictCorrectLetter,
  type ExcelActiveRecallImportPlan,
  type ExcelColumnKey,
  type ExcelImportProgress,
  type ExcelInvalidRow,
  type ExcelPlannedNode,
  type ExcelRecallSheetGroup,
  type ExcelTestGroup,
  type ExcelTestsImportPlan,
} from './excelBulkImporter';
import { ACTIVE_RECALL_ROOT_ID } from './activeRecallService';
import { UPSC_BOARD_ID, splitQuestionsIntoSafeChunks } from './upscTreeService';
import { auth, getAppCheckTokenHeader } from './firebase';
import {
  normalizeDifficulty,
  normalizeIsVisible,
  normalizeOptionalNumber,
  normalizeUnlockDate,
} from './testDisplayState';

export const DEFAULT_MASTER_SHEET_TABS = [
  'SBI_Clerk',
  'IBPS_PO',
  'UPSC_Prelims',
  'SSC_CGL',
  'Active_Recall',
] as const;

export const SAVED_GOOGLE_SHEET_STORAGE_KEY = 'sv_master_google_sheet_v1';

export interface SavedGoogleSheetConfig {
  sheetUrlOrId: string;
  tabs: string[];
  lastSyncedAt?: string;
}

export interface FetchedSheetTabResult {
  tabName: string;
  ok: boolean;
  csv: string;
  approxRows: number;
  error?: string;
}

export interface SheetsSyncPlan {
  tabsSummary: Array<{
    tabName: string;
    ok: boolean;
    error?: string;
    totalRows: number;
    validRows: number;
    invalidRows: number;
    testCount: number;
    recallCount: number;
  }>;
  totalRows: number;
  validRowCount: number;
  invalidRowCount: number;
  invalidRows: ExcelInvalidRow[];
  tests: ExcelTestGroup[];
  recallSheets: ExcelRecallSheetGroup[];
  newTestNodes: ExcelPlannedNode[];
  newRecallNodes: ExcelPlannedNode[];
  newTestCount: number;
  updateTestCount: number;
  newRecallCount: number;
  updateRecallCount: number;
  freeCount: number;
  paidCount: number;
  totalPartsEstimate: number;
}

export interface BackendSyncResult {
  writer: 'admin_sdk' | 'caller_token_rest';
  writtenDocs: number;
  createdDocs: number;
  updatedDocs: number;
  savedTests: number;
  savedRecallSheets: number;
  adminSdkNote?: string;
}

export const GOOGLE_APPS_SCRIPT_TEMPLATE = `/**
 * Score Vault — Per-Exam Google Sheet (36-Column CBT Schema), Drive Image Auto-Linker & Expiry Email Trigger
 *
 * EXACT 36-COLUMN SCHEMA PER EXAM SHEET:
 * category, domain, body, exam, section, sectionOrder, sectionDurationMins, sectionLockOneWay,
 * testId, testTitle, questionOrder, passageId, isFree, isVisible, unlockDate, durationMins,
 * positiveMarks, negativeMarks, difficulty, badgeText, topic, prompt, promptAltLang, tableData,
 * imageUrl, optionA, optionB, optionC, optionD, optionAAlt, optionBAlt, optionCAlt, optionDAlt,
 * correctIndex, explanation, shortcutTip
 *
 * DRIVE IMAGE AUTO-MATCHER (ZERO MANUAL URL PASTING):
 * 1. Set DRIVE_FOLDER_ID below to the exam's public Google Drive Image Folder ID.
 * 2. Name images as testId_Q#.png (e.g. sbi_clerk_mock_01_Q1.png) or passageId.png (e.g. di_set_01.png).
 * 3. Run "syncDriveImagesToSheet()" (or add a 5-min trigger) — it fills imageUrl with:
 *    https://drive.google.com/thumbnail?id=FILE_ID&sz=s1200
 *
 * AUTOMATED EXPIRY REMINDER EMAILS (FREE, NO AI):
 * Add a daily Time-Driven Trigger on "sendExpiryReminderEmails".
 */

var DRIVE_FOLDER_ID = 'PASTE_EXAM_DRIVE_FOLDER_ID_HERE';
var REMINDER_DAYS_BEFORE = [7, 1, 0];
var SITE_NAME = 'Score Vault';
var SITE_URL = 'https://scorevault.in';

var CBT_HEADERS = [
  'category', 'domain', 'body', 'exam', 'section',
  'sectionOrder', 'sectionDurationMins', 'sectionLockOneWay',
  'testId', 'testTitle', 'questionOrder', 'passageId',
  'isFree', 'isVisible', 'unlockDate', 'durationMins',
  'positiveMarks', 'negativeMarks', 'difficulty', 'badgeText',
  'topic', 'prompt', 'promptAltLang', 'tableData', 'imageUrl',
  'optionA', 'optionB', 'optionC', 'optionD',
  'optionAAlt', 'optionBAlt', 'optionCAlt', 'optionDAlt',
  'correctIndex', 'explanation', 'shortcutTip'
];

function syncDriveImagesToSheet() {
  if (!DRIVE_FOLDER_ID || DRIVE_FOLDER_ID.indexOf('PASTE_') === 0) {
    throw new Error('Set DRIVE_FOLDER_ID at the top of the script first.');
  }
  var folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  var files = folder.getFiles();
  var fileMap = {};
  while (files.hasNext()) {
    var f = files.next();
    var baseName = f.getName().replace(/\\.(png|jpg|jpeg|webp|gif)$/i, '').toLowerCase().trim();
    fileMap[baseName] = 'https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=s1200';
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.getSheets().forEach(function(sh) {
    var name = sh.getName();
    if (name === 'Dashboard' || name === 'Student_Access' || name === 'Access_Passes') return;
    var lastRow = sh.getLastRow();
    var lastCol = sh.getLastColumn();
    if (lastRow < 2 || lastCol < 5) return;

    var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function(h) {
      return String(h || '').trim().toLowerCase();
    });
    var iTest = headers.indexOf('testid');
    var iOrder = headers.indexOf('questionorder');
    var iPassage = headers.indexOf('passageid');
    var iImg = headers.indexOf('imageurl');
    if (iImg === -1 || iTest === -1) return;

    var data = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
    var updated = 0;
    for (var r = 0; r < data.length; r++) {
      var testId = String(data[r][iTest] || '').trim().toLowerCase();
      var qNum = iOrder >= 0 ? String(data[r][iOrder] || (r + 1)).trim() : String(r + 1);
      var passageId = iPassage >= 0 ? String(data[r][iPassage] || '').trim().toLowerCase() : '';
      var matchedUrl =
        fileMap[testId + '_q' + qNum] ||
        (passageId ? fileMap[passageId] : '') ||
        '';
      if (matchedUrl && String(data[r][iImg] || '').trim() !== matchedUrl) {
        sh.getRange(r + 2, iImg + 1).setValue(matchedUrl);
        updated++;
      }
    }
    Logger.log('Tab ' + name + ': linked ' + updated + ' Drive image(s).');
  });
}

function createScoreVaultMasterSheet() {
  var HEADERS = CBT_HEADERS;

  var TABS = [
    {
      name: 'SBI_Clerk',
      sample: [
        'Test Series', 'Banking', 'SBI', 'SBI Clerk Prelims', 'Quantitative Aptitude',
        1, 20, 'Yes',
        'sbi_clerk_prelims_mock_01', 'SBI Clerk Prelims Mock 1', 1, 'di_set_01',
        'Yes', 'Yes', '', 60,
        1, 0.25, 'Medium', 'New',
        'Data Interpretation',
        'What is the ratio of branch sales in 2024 to 2025 for Branch A?',
        'वर्ष 2024 से 2025 में शाखा A की बिक्री का अनुपात क्या है?',
        '{"headers":["Branch","2024","2025"],"rows":[["Branch A","120","150"],["Branch B","90","135"]]}',
        '',
        '4:5', '5:4', '3:4', '2:3',
        '4:5', '5:4', '3:4', '2:3',
        'A',
        'Branch A sales ratio = 120:150 = 4:5.',
        'Divide both by 30 directly.'
      ]
    },
    {
      name: 'IBPS_PO',
      sample: [
        'Test Series', 'Banking', 'IBPS', 'IBPS PO Prelims', 'Reasoning Ability',
        1, 20, 'Yes',
        'ibps_po_reason_01', 'IBPS PO Reasoning Drill 1', 1, '',
        'No', 'Yes', '2026-12-25', 45,
        1, 0.25, 'Hard', 'Live',
        'Coding-Decoding',
        'If CAT is coded as 24, what is DOG coded as?',
        '',
        '', '',
        '24', '26', '28', '30',
        '', '', '', '',
        'B',
        'C(3)+A(1)+T(20)=24. Similarly D(4)+O(15)+G(7)=26.',
        'Sum alphabet positions directly.'
      ]
    },
    {
      name: 'UPSC_Prelims',
      sample: [
        'Test Series', 'UPSC', 'Civil Services', 'UPSC Prelims', 'General Studies I',
        1, 120, 'No',
        'upsc_gs1_mock_01', 'UPSC GS Paper 1 Mock 1', 1, '',
        'Yes', 'Yes', '', 120,
        2, 0.66, 'Hard', 'PYQ 2025',
        'Indian Polity',
        'Which Article provides for the Finance Commission?',
        '',
        '', '',
        'Article 275', 'Article 280', 'Article 312', 'Article 324',
        '', '', '', '',
        'B',
        'Article 280 empowers the President to constitute a Finance Commission every five years.',
        '280 = Finance Commission, 324 = Election Commission.'
      ]
    },
    {
      name: 'SSC_CGL',
      sample: [
        'Test Series', 'SSC', 'SSC CGL', 'Tier I', 'Quantitative Aptitude',
        1, 15, 'No',
        'ssc_cgl_quant_01', 'SSC CGL Quant Sectional 1', 1, '',
        'Yes', 'Yes', '', 60,
        2, 0.5, 'Easy', 'Live',
        'Percentages',
        'A price rises by 20% and then drops by 20%. What is the net percentage change?',
        '',
        '', '',
        'No change', '4% increase', '4% decrease', '2% decrease',
        '', '', '', '',
        'C',
        'Net change = 20 - 20 - (20×20)/100 = -4% (4% decrease).',
        'Successive +x% and -x% is always -x²/100 %.'
      ]
    },
    {
      name: 'Active_Recall',
      sample: [
        'Active Recall', 'UPSC', '', 'UPSC Prelims', 'Polity Flashcards',
        1, 10, 'No',
        'ar_upsc_polity_01', 'Key Constitutional Articles', 1, '',
        'Yes', 'Yes', '', 10,
        1, 0, 'Easy', 'New',
        'Indian Polity',
        'Which Article guarantees Equality before Law in India?',
        '',
        '', '',
        'Article 12', 'Article 14', 'Article 17', 'Article 21',
        '', '', '', '',
        'B',
        'Article 14 guarantees equality before the law.',
        '14 = Equality, 17 = Untouchability, 21 = Life & Liberty.'
      ]
    }
  ];

  var ss = SpreadsheetApp.create('Score Vault — Master Question & Access Bank');
  var dash = ss.getSheets()[0];
  dash.setName('Dashboard');

  var yesNoRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['Yes', 'No'], true)
    .setAllowInvalid(false)
    .build();
  var difficultyRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['Easy', 'Medium', 'Hard'], true)
    .setAllowInvalid(false)
    .build();
  var correctRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(['A', 'B', 'C', 'D'], true)
    .setAllowInvalid(false)
    .build();

  TABS.forEach(function(tab) {
    var sh = ss.insertSheet(tab.name);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sh.getRange(2, 1, 1, HEADERS.length).setValues([tab.sample]);

    sh.getRange(1, 1, 1, HEADERS.length)
      .setBackground('#0F172A')
      .setFontColor('#FACC15')
      .setFontWeight('bold')
      .setHorizontalAlignment('left');
    sh.setFrozenRows(1);

    sh.getRange('H2:H1000').setDataValidation(yesNoRule);
    sh.getRange('M2:N1000').setDataValidation(yesNoRule);
    sh.getRange('S2:S1000').setDataValidation(difficultyRule);
    sh.getRange('AH2:AH1000').setDataValidation(correctRule);
    sh.getRange('O2:O1000').setNumberFormat('yyyy-mm-dd');
  });

  // Student_Access tab (manual purchase grants + auto-sorted expiry tracking + reminderSent)
  var sa = ss.insertSheet('Student_Access');
  var saHeaders = ['studentEmail', 'studentName', 'scope', 'purchasedOn', 'expiresAt', 'isActive', 'reminderSent'];
  sa.getRange(1, 1, 1, saHeaders.length).setValues([saHeaders]);
  sa.getRange(2, 1, 1, saHeaders.length).setValues([
    ['student@example.com', 'Sample Student', 'ALL', '2026-12-01', '2027-01-31', 'Yes', '']
  ]);
  sa.getRange(1, 1, 1, saHeaders.length)
    .setBackground('#064E3B').setFontColor('#FFFFFF').setFontWeight('bold');
  sa.setFrozenRows(1);
  sa.getRange('D2:E2000').setNumberFormat('yyyy-mm-dd');
  sa.getRange('F2:F2000').setDataValidation(yesNoRule);
  sa.setColumnWidth(1, 240);
  sa.setColumnWidth(2, 180);
  sa.setColumnWidth(3, 200);
  sa.setColumnWidth(4, 120);
  sa.setColumnWidth(5, 120);
  sa.setColumnWidth(6, 95);
  sa.setColumnWidth(7, 210);

  // Access_Passes tab (QR / deep-link / batch redeemable codes)
  var ap = ss.insertSheet('Access_Passes');
  var apHeaders = ['code', 'scope', 'isActive', 'maxUses', 'usedCount', 'expiresAt'];
  ap.getRange(1, 1, 1, apHeaders.length).setValues([apHeaders]);
  ap.getRange(2, 1, 1, apHeaders.length).setValues([
    ['SVBANK2026', 'Banking', 'Yes', 100, 0, '2027-03-31']
  ]);
  ap.getRange(1, 1, 1, apHeaders.length)
    .setBackground('#1E293B').setFontColor('#FACC15').setFontWeight('bold');
  ap.setFrozenRows(1);
  ap.getRange('C2:C1000').setDataValidation(yesNoRule);
  ap.getRange('F2:F1000').setNumberFormat('yyyy-mm-dd');
  ap.setColumnWidths(1, 6, 150);

  // Dashboard tab
  dash.getRange('A1:C1').setValues([['Score Vault — Master Question & Access Bank', '', '']]);
  dash.getRange('A1:C1').setBackground('#0F172A').setFontColor('#FACC15').setFontWeight('bold').setFontSize(14);
  dash.getRange('A3:C3').setValues([['Tab Name', 'Live Row Count', 'Notes']]);
  dash.getRange('A3:C3').setBackground('#E2E8F0').setFontWeight('bold');

  TABS.forEach(function(tab, i) {
    var r = 4 + i;
    dash.getRange(r, 1).setValue(tab.name);
    dash.getRange(r, 2).setFormula('=MAX(0, COUNTA(' + tab.name + '!Q2:Q10000))');
    dash.getRange(r, 3).setValue(
      tab.name === 'Active_Recall'
        ? 'Auto-generates Active Recall button & flashcards'
        : 'Auto-generates Test Series buttons, exams, sections & tests'
    );
  });
  dash.getRange(9, 1, 2, 3).setValues([
    ['Student_Access', '=MAX(0, COUNTA(Student_Access!A2:A10000))', 'Grant manual purchases here (set isActive=No to revoke)'],
    ['Access_Passes', '=MAX(0, COUNTA(Access_Passes!A2:A10000))', 'Redeemable QR/deep-link codes with atomic maxUses limit']
  ]);

  dash.getRange('A12').setValue('NEXT STEP: Share → General access → Anyone with the link (Viewer). Paste this Sheet URL in Score Vault Admin Panel → Google Sheets Settings.');
  dash.getRange('A12:C12').setWrap(true).setBackground('#FEF9C3').setFontWeight('bold');
  dash.setColumnWidth(1, 220);
  dash.setColumnWidth(2, 160);
  dash.setColumnWidth(3, 440);
  ss.setActiveSheet(dash);

  Logger.log('SUCCESS! Master Sheet URL: ' + ss.getUrl());
  Logger.log('Sheet ID: ' + ss.getId());
}

/**
 * Scheduled Trigger: Sends automated expiry reminders based on REMINDER_DAYS_BEFORE.
 * Automatically tracks sent flags (7D_SENT, 1D_SENT, EXPIRED_SENT) so duplicates never send.
 */
function sendExpiryReminderEmails() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('Student_Access');
  if (!sh) return;

  var lastRow = sh.getLastRow();
  if (lastRow < 2) return;
  var range = sh.getRange(2, 1, lastRow - 1, 7);
  var values = range.getValues();

  var today = new Date();
  today.setHours(0, 0, 0, 0);

  for (var i = 0; i < values.length; i++) {
    var email = String(values[i][0] || '').trim();
    var name = String(values[i][1] || 'Student').trim();
    var scope = String(values[i][2] || 'All Courses').trim();
    var rawExp = values[i][4];
    var isActive = String(values[i][5] || '').trim().toLowerCase();
    var sentRaw = String(values[i][6] || '').trim();

    if (!email || email.indexOf('@') === -1) continue;
    if (isActive === 'no' || isActive === 'false' || isActive === '0') continue;

    var expDate = rawExp instanceof Date ? new Date(rawExp) : new Date(String(rawExp));
    if (isNaN(expDate.getTime())) continue;
    expDate.setHours(0, 0, 0, 0);

    var daysLeft = Math.round((expDate.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
    var sentFlags = sentRaw ? sentRaw.split(/[,\\s|]+/).filter(Boolean) : [];

    for (var j = 0; j < REMINDER_DAYS_BEFORE.length; j++) {
      var targetDays = REMINDER_DAYS_BEFORE[j];
      var tag = targetDays === 0 ? 'EXPIRED_SENT' : targetDays + 'D_SENT';
      if (daysLeft === targetDays && sentFlags.indexOf(tag) === -1) {
        var subject = targetDays === 0
          ? '[' + SITE_NAME + '] Your ' + scope + ' pass expires today'
          : '[' + SITE_NAME + '] Reminder: ' + scope + ' pass expires in ' + targetDays + ' day' + (targetDays === 1 ? '' : 's');
        var body = 'Hi ' + name + ',\\n\\n'
          + 'Your ' + SITE_NAME + ' access for "' + scope + '" '
          + (targetDays === 0 ? 'expires today.' : 'expires in ' + targetDays + ' day(s).')
          + '\\n\\nVisit ' + SITE_URL + ' to continue preparing or renew your pass.\\n\\nBest regards,\\n' + SITE_NAME;

        MailApp.sendEmail(email, subject, body);
        sentFlags.push(tag);
        sh.getRange(i + 2, 7).setValue(sentFlags.join(', '));
      }
    }
  }
}

/**
 * Optional Web App Endpoint for live two-way write-back from Score Vault backend.
 * Actions: increment_pass_use, mark_reminder_sent
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var payload = JSON.parse((e.postData && e.postData.contents) || '{}');
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (payload.action === 'increment_pass_use') {
      var ap = ss.getSheetByName('Access_Passes');
      if (!ap) return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Missing Access_Passes tab' })).setMimeType(ContentService.MimeType.JSON);
      var codeTarget = String(payload.code || '').trim().toUpperCase();
      var rows = ap.getRange(2, 1, Math.max(0, ap.getLastRow() - 1), 6).getValues();
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i][0] || '').trim().toUpperCase() === codeTarget) {
          var nextCount = Number(payload.usedCount || (Number(rows[i][4] || 0) + 1));
          ap.getRange(i + 2, 5).setValue(nextCount);
          return ContentService.createTextOutput(JSON.stringify({ ok: true, usedCount: nextCount })).setMimeType(ContentService.MimeType.JSON);
        }
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Code not found' })).setMimeType(ContentService.MimeType.JSON);
    }

    if (payload.action === 'mark_reminder_sent') {
      var sa = ss.getSheetByName('Student_Access');
      if (!sa) return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Missing Student_Access tab' })).setMimeType(ContentService.MimeType.JSON);
      var targetEmail = String(payload.studentEmail || '').trim().toLowerCase();
      var targetScope = String(payload.scope || '').trim().toLowerCase();
      var flag = String(payload.tag || '').trim().toUpperCase();
      var saRows = sa.getRange(2, 1, Math.max(0, sa.getLastRow() - 1), 7).getValues();
      for (var k = 0; k < saRows.length; k++) {
        if (String(saRows[k][0] || '').trim().toLowerCase() === targetEmail &&
            String(saRows[k][2] || '').trim().toLowerCase() === targetScope) {
          var existing = String(saRows[k][6] || '').split(/[,\\s|]+/).filter(Boolean);
          if (flag && existing.indexOf(flag) === -1) {
            existing.push(flag);
            sa.getRange(k + 2, 7).setValue(existing.join(', '));
          }
          return ContentService.createTextOutput(JSON.stringify({ ok: true, reminderSent: existing })).setMimeType(ContentService.MimeType.JSON);
        }
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Row not found' })).setMimeType(ContentService.MimeType.JSON);
    }

    if (payload.action === 'mirror_error_flags') {
      var ef = ss.getSheetByName('Error_Flags');
      if (!ef) {
        ef = ss.insertSheet('Error_Flags');
        ef.appendRow(['Severity', 'Category', 'ErrorCode', 'Issue Summary', 'Affected', 'Role', 'Count', 'First Seen (IST)', 'Last Seen (IST)', 'Status', 'Fingerprint']);
        ef.setFrozenRows(1);
      }
      var alerts = Array.isArray(payload.alerts) ? payload.alerts : [];
      var existingVals = ef.getLastRow() >= 2 ? ef.getRange(2, 1, ef.getLastRow() - 1, 11).getValues() : [];
      var rowByFp = {};
      for (var m = 0; m < existingVals.length; m++) {
        rowByFp[String(existingVals[m][10] || '')] = m + 2;
      }
      alerts.forEach(function(a) {
        var fp = String(a.fingerprint || '').slice(0, 180);
        if (!fp) return;
        var rowData = [
          String(a.severity || 'INFO'),
          String(a.category || 'System'),
          String(a.errorCode || ''),
          String(a.summary || '').slice(0, 280),
          String(a.affectedLabel || ''),
          String(a.role || 'System'),
          Number(a.occurrenceCount || 1),
          String(a.firstSeenIST || ''),
          String(a.lastSeenIST || ''),
          String(a.status || 'open').toUpperCase(),
          fp
        ];
        if (rowByFp[fp]) {
          ef.getRange(rowByFp[fp], 1, 1, 11).setValues([rowData]);
        } else {
          ef.appendRow(rowData);
          rowByFp[fp] = ef.getLastRow();
        }
      });
      // Rolling retention cap: keep Sheet fast (max 200 alert rows)
      var totalRows = ef.getLastRow() - 1;
      if (totalRows > 200) {
        ef.deleteRows(2, totalRows - 200);
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: true, mirrored: alerts.length })).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unknown action' })).setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Scheduled Sheet & Drive Health Validator (FREE, NO AI)
 * Setup: Add a Time-Driven Trigger every 30-60 minutes on "auditSheetAndDriveHealth".
 * Catches missing headers, blank prompts/options, missing correctIndex, invalid IST dates,
 * duplicate testId+questionOrder, broken passageId, malformed tableData, and private Drive files
 * BEFORE students open the test. Writes deduplicated rows to Error_Flags and emails owner on CRITICAL.
 */
function formatNowIST_() {
  return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss') + ' IST';
}

function auditSheetAndDriveHealth() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var nowIst = formatNowIST_();
  var findings = [];
  var skipTabs = { Dashboard: 1, Student_Access: 1, Access_Passes: 1, Error_Flags: 1, Audit_Log: 1 };
  var requiredCols = ['category', 'domain', 'body', 'exam', 'section', 'testid', 'testtitle', 'prompt', 'optiona', 'optionb', 'correctindex'];
  var dateRe = /^\\d{4}-\\d{2}-\\d{2}$/;

  ss.getSheets().forEach(function(sh) {
    var tabName = sh.getName();
    if (skipTabs[tabName]) return;
    var lastRow = sh.getLastRow();
    var lastCol = sh.getLastColumn();
    if (lastRow < 1 || lastCol < 1) return;

    var rawHeaders = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    var headers = rawHeaders.map(function(h) { return String(h || '').trim().toLowerCase(); });
    var missing = requiredCols.filter(function(col) { return headers.indexOf(col) === -1; });
    if (missing.length > 0) {
      findings.push({
        severity: 'CRITICAL',
        category: 'Sheet',
        errorCode: 'HEADER_LOCK_MISMATCH',
        summary: 'Missing required column(s): ' + missing.join(', '),
        affectedLabel: tabName + ' (Header Row 1)',
        role: 'System',
        fingerprint: 'apps_script|header_lock|' + tabName.toLowerCase()
      });
      return;
    }
    if (lastRow < 2) return;

    var iTest = headers.indexOf('testid');
    var iOrder = headers.indexOf('questionorder');
    var iPassage = headers.indexOf('passageid');
    var iUnlock = headers.indexOf('unlockdate');
    var iPrompt = headers.indexOf('prompt');
    var iOptA = headers.indexOf('optiona');
    var iOptB = headers.indexOf('optionb');
    var iCorrect = headers.indexOf('correctindex');
    var iTable = headers.indexOf('tabledata');
    var iImg = headers.indexOf('imageurl');

    var rows = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
    var seenKeys = {};
    var passageSet = {};

    rows.forEach(function(r) {
      if (iPassage >= 0) {
        var pid = String(r[iPassage] || '').trim().toLowerCase();
        if (pid) passageSet[pid] = true;
      }
    });

    rows.forEach(function(r, idx) {
      var rowNum = idx + 2;
      var testId = String(r[iTest] || '').trim();
      var qOrder = iOrder >= 0 ? String(r[iOrder] || '').trim() : String(idx + 1);
      var prompt = String(r[iPrompt] || '').trim();
      if (!testId && !prompt) return;

      if (!prompt || !String(r[iOptA] || '').trim() || !String(r[iOptB] || '').trim()) {
        findings.push({
          severity: 'CRITICAL',
          category: 'Sheet',
          errorCode: 'BLANK_PROMPT_OR_OPTIONS',
          summary: 'Blank prompt or missing option A/B.',
          affectedLabel: tabName + ' | ' + (testId || '?') + ' | Row ' + rowNum,
          role: 'System',
          fingerprint: 'apps_script|blank_q|' + tabName.toLowerCase() + '|' + testId + '|r' + rowNum
        });
      }

      var corr = String(r[iCorrect] || '').trim().toUpperCase();
      if (!/^[A-D0-3]$/.test(corr)) {
        findings.push({
          severity: 'CRITICAL',
          category: 'Sheet',
          errorCode: 'MISSING_CORRECT_INDEX',
          summary: 'Invalid or blank correctIndex ("' + corr + '").',
          affectedLabel: tabName + ' | ' + testId + ' | Q' + qOrder + ' (Row ' + rowNum + ')',
          role: 'System',
          fingerprint: 'apps_script|correct_idx|' + tabName.toLowerCase() + '|' + testId + '|q' + qOrder
        });
      }

      if (iUnlock >= 0 && String(r[iUnlock] || '').trim()) {
        var uVal = r[iUnlock];
        var uStr = (uVal instanceof Date) ? Utilities.formatDate(uVal, 'Asia/Kolkata', 'yyyy-MM-dd') : String(uVal).trim();
        if (!dateRe.test(uStr)) {
          findings.push({
            severity: 'WARNING',
            category: 'Sheet',
            errorCode: 'INVALID_UNLOCK_DATE',
            summary: 'Invalid unlockDate "' + uStr + '" (expected YYYY-MM-DD IST).',
            affectedLabel: tabName + ' | ' + testId + ' | Row ' + rowNum,
            role: 'System',
            fingerprint: 'apps_script|unlock_date|' + tabName.toLowerCase() + '|' + testId + '|r' + rowNum
          });
        }
      }

      if (testId && qOrder) {
        var dupKey = testId.toLowerCase() + '::' + qOrder;
        if (seenKeys[dupKey]) {
          findings.push({
            severity: 'WARNING',
            category: 'Sheet',
            errorCode: 'DUPLICATE_QUESTION_ORDER',
            summary: 'Duplicate testId + questionOrder (' + testId + ' Q' + qOrder + ').',
            affectedLabel: tabName + ' | Row ' + seenKeys[dupKey] + ' & Row ' + rowNum,
            role: 'System',
            fingerprint: 'apps_script|dup_q|' + tabName.toLowerCase() + '|' + dupKey
          });
        } else {
          seenKeys[dupKey] = rowNum;
        }
      }

      if (iTable >= 0) {
        var tbl = String(r[iTable] || '').trim();
        if (tbl && (tbl.charAt(0) === '{' || tbl.charAt(0) === '[')) {
          try { JSON.parse(tbl); } catch (e) {
            findings.push({
              severity: 'WARNING',
              category: 'Sheet',
              errorCode: 'MALFORMED_TABLE_JSON',
              summary: 'Invalid JSON inside tableData cell.',
              affectedLabel: tabName + ' | ' + testId + ' | Row ' + rowNum,
              role: 'System',
              fingerprint: 'apps_script|table_json|' + tabName.toLowerCase() + '|' + testId + '|r' + rowNum
            });
          }
        }
      }

      if (iImg >= 0) {
        var imgUrl = String(r[iImg] || '').trim();
        var m = imgUrl.match(/[?&]id=([a-zA-Z0-9_-]{18,})/);
        if (m) {
          try {
            var file = DriveApp.getFileById(m[1]);
            var access = file.getSharingAccess();
            if (access === DriveApp.Access.PRIVATE) {
              findings.push({
                severity: 'WARNING',
                category: 'Network',
                errorCode: 'DRIVE_FILE_PRIVATE',
                summary: 'Drive diagram is PRIVATE — students will see a broken image.',
                affectedLabel: tabName + ' | ' + testId + ' | Q' + qOrder,
                role: 'System',
                fingerprint: 'apps_script|drive_priv|' + m[1]
              });
            }
          } catch (driveErr) {
            findings.push({
              severity: 'WARNING',
              category: 'Network',
              errorCode: 'DRIVE_FILE_INACCESSIBLE',
              summary: 'Drive diagram ID could not be opened or was deleted.',
              affectedLabel: tabName + ' | ' + testId + ' | Q' + qOrder,
              role: 'System',
              fingerprint: 'apps_script|drive_404|' + m[1]
            });
          }
        }
      }
    });
  });

  if (findings.length === 0) {
    Logger.log('[' + nowIst + '] Score Vault audit complete: 0 issues found.');
    return;
  }

  var ef = ss.getSheetByName('Error_Flags');
  if (!ef) {
    ef = ss.insertSheet('Error_Flags');
    ef.appendRow(['Severity', 'Category', 'ErrorCode', 'Issue Summary', 'Affected', 'Role', 'Count', 'First Seen (IST)', 'Last Seen (IST)', 'Status', 'Fingerprint']);
    ef.setFrozenRows(1);
  }
  findings.forEach(function(f) {
    ef.appendRow([f.severity, f.category, f.errorCode, f.summary, f.affectedLabel, f.role, 1, nowIst, nowIst, 'OPEN', f.fingerprint]);
  });
  var total = ef.getLastRow() - 1;
  if (total > 200) ef.deleteRows(2, total - 200);

  // Cooldown-throttled CRITICAL owner email (max once per 30 mins)
  var criticals = findings.filter(function(f) { return f.severity === 'CRITICAL'; });
  if (criticals.length > 0) {
    var props = PropertiesService.getScriptProperties();
    var lastAlertMs = Number(props.getProperty('SV_LAST_CRIT_EMAIL_MS') || '0');
    if (Date.now() - lastAlertMs > 30 * 60 * 1000) {
      var ownerEmail = Session.getEffectiveUser().getEmail();
      if (ownerEmail) {
        var body = 'Score Vault Automated Sheet Audit (' + nowIst + ') detected ' + criticals.length + ' CRITICAL issue(s):\\n\\n' +
          criticals.slice(0, 10).map(function(c) { return '- [' + c.errorCode + '] ' + c.affectedLabel + ': ' + c.summary; }).join('\\n');
        MailApp.sendEmail(ownerEmail, '[Score Vault CRITICAL] ' + criticals.length + ' Sheet Audit Alert(s)', body);
        props.setProperty('SV_LAST_CRIT_EMAIL_MS', String(Date.now()));
      }
    }
  }
}`;

export function loadSavedGoogleSheetConfig(): SavedGoogleSheetConfig {
  if (typeof window === 'undefined') {
    return { sheetUrlOrId: '', tabs: [...DEFAULT_MASTER_SHEET_TABS] };
  }
  try {
    const raw = window.localStorage.getItem(SAVED_GOOGLE_SHEET_STORAGE_KEY);
    if (!raw) return { sheetUrlOrId: '', tabs: [...DEFAULT_MASTER_SHEET_TABS] };
    const parsed = JSON.parse(raw) as Partial<SavedGoogleSheetConfig>;
    const tabs =
      Array.isArray(parsed.tabs) && parsed.tabs.length > 0
        ? parsed.tabs.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
        : [...DEFAULT_MASTER_SHEET_TABS];
    return {
      sheetUrlOrId: typeof parsed.sheetUrlOrId === 'string' ? parsed.sheetUrlOrId : '',
      tabs,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : undefined,
    };
  } catch {
    return { sheetUrlOrId: '', tabs: [...DEFAULT_MASTER_SHEET_TABS] };
  }
}

export function saveGoogleSheetConfig(cfg: SavedGoogleSheetConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SAVED_GOOGLE_SHEET_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export function extractGoogleSheetIdClient(input: string): string | null {
  const trimmed = String(input || '').trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{20,80}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'docs.google.com') {
      return null;
    }
    const pubMatch = parsed.pathname.match(/^\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]{20,140})\/pub$/i);
    if (pubMatch) return pubMatch[1];
    const idMatch = parsed.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,80})(?:\/|$)/i);
    if (idMatch) return idMatch[1];
  } catch {
    return null;
  }
  return null;
}

/**
 * Exact 36-column CBT schema headers shared across Google Sheets sync,
 * Apps Script auto-creator, Drive linker, and the downloadable starter template.
 */
const MASTER_TEMPLATE_36_HEADERS = [
  'category', 'domain', 'body', 'exam', 'section',
  'sectionOrder', 'sectionDurationMins', 'sectionLockOneWay',
  'testId', 'testTitle', 'questionOrder', 'passageId',
  'isFree', 'isVisible', 'unlockDate', 'durationMins',
  'positiveMarks', 'negativeMarks', 'difficulty', 'badgeText',
  'topic', 'prompt', 'promptAltLang', 'tableData', 'imageUrl',
  'optionA', 'optionB', 'optionC', 'optionD',
  'optionAAlt', 'optionBAlt', 'optionCAlt', 'optionDAlt',
  'correctIndex', 'explanation', 'shortcutTip',
] as const;

/**
 * Lightweight RFC-4180 CSV parser so Google Sheets live sync never pulls the
 * 271KB `xlsx` bundle into the initial modal load.
 */
function parseCsvToMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const input = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((v) => v.trim().length > 0)) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(cell);
      cell = '';
      if (row.some((v) => v.trim().length > 0)) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((v) => v.trim().length > 0)) rows.push(row);
  return rows;
}

/**
 * Downloads a multi-tab Master `.xlsx` template matching the exact 36-column
 * Google Sheets Live Sync structure. `xlsx` is dynamically imported on demand.
 */
export async function downloadMasterGoogleSheetTemplate(): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const headers = [...MASTER_TEMPLATE_36_HEADERS];

  const dashboardRows: unknown[][] = [
    ['Score Vault — Master Question Bank (36-Column CBT Google Sheets Template)'],
    [''],
    ['HOW TO USE THIS MASTER SHEET:'],
    ['1. Upload this file to Google Drive → Open with Google Sheets.'],
    ['2. Or click "Copy Auto-Creator Apps Script" in the Admin Panel to create this sheet with dropdown validations built in!'],
    ['3. isVisible = No hides a test completely. unlockDate (YYYY-MM-DD) in the future shows a locked "Coming Soon" card.'],
    ['4. Defaults if blank: isVisible = Yes, unlockDate = unlocked now, durationMins = 60, positiveMarks = 1, negativeMarks = 0.25.'],
    ['5. Optional CBT columns: sectionOrder, sectionDurationMins, sectionLockOneWay, passageId, promptAltLang, tableData, imageUrl, optionAAlt–optionDAlt.'],
    ['6. Click Share → General access → "Anyone with the link" (Viewer), then paste the Sheet URL in Admin Panel → Google Sheets Sync.'],
    [''],
    ['Tab Name', 'Destination', 'Notes'],
    ['SBI_Clerk', 'Test Series', 'Example: Live immediately (blank unlockDate) with sectional timing'],
    ['IBPS_PO', 'Test Series', 'Example: Future unlockDate (2026-12-25) shows Coming Soon'],
    ['UPSC_Prelims', 'Test Series', 'Example: Live PYQ with custom badge "PYQ 2025"'],
    ['SSC_CGL', 'Test Series', 'Example: isVisible = No (hidden draft)'],
    ['Active_Recall', 'Active Recall', 'Flashcard decks auto-created under Active Recall Hub'],
  ];

  const wsDash = XLSX.utils.aoa_to_sheet(dashboardRows);
  wsDash['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 68 }];
  XLSX.utils.book_append_sheet(wb, wsDash, 'Dashboard');

  const tabSamples: Array<{ name: string; rows: unknown[][] }> = [
    {
      name: 'SBI_Clerk',
      rows: [
        headers,
        [
          'Test Series', 'Banking', 'SBI', 'SBI Clerk Prelims', 'Quantitative Aptitude',
          1, 20, 'Yes',
          'sbi_clerk_prelims_mock_01', 'SBI Clerk Prelims Mock 1', 1, '',
          'Yes', 'Yes', '', 60,
          1, 0.25, 'Medium', 'New',
          'Percentages',
          'If 25% of a number is 75, what is 40% of the same number?', '', '', '',
          '100', '120', '135', '150',
          '', '', '', '',
          'B',
          '25% = 75 so 100% = 300. Therefore 40% of 300 = 120.',
          'Ratio shortcut: 40/25 × 75 = 120.',
        ],
        [
          'Test Series', 'Banking', 'SBI', 'SBI Clerk Prelims', 'English Language',
          2, 20, 'Yes',
          'sbi_clerk_prelims_mock_01', 'SBI Clerk Prelims Mock 1', 2, '',
          'Yes', 'Yes', '', 60,
          1, 0.25, 'Medium', 'New',
          'Vocabulary',
          'Choose the synonym of "ABUNDANT":', '', '', '',
          'Scarce', 'Plentiful', 'Fragile', 'Brief',
          '', '', '', '',
          'B',
          '"Abundant" means existing in large quantities — synonymous with plentiful.',
          'Eliminate opposites first.',
        ],
      ],
    },
    {
      name: 'IBPS_PO',
      rows: [
        headers,
        [
          'Test Series', 'Banking', 'IBPS', 'IBPS PO Prelims', 'Reasoning Drills',
          1, 20, 'No',
          'ibps_po_reason_01', 'IBPS PO Reasoning Drill 1', 1, '',
          'No', 'Yes', '2026-12-25', 45,
          1, 0.25, 'Hard', 'Live',
          'Coding-Decoding',
          'If CAT is coded as 24, what is DOG coded as?', '', '', '',
          '24', '26', '28', '30',
          '', '', '', '',
          'B',
          'C(3)+A(1)+T(20)=24. D(4)+O(15)+G(7)=26.',
          'Add alphabet positions.',
        ],
      ],
    },
    {
      name: 'UPSC_Prelims',
      rows: [
        headers,
        [
          'Test Series', 'UPSC', 'Civil Services', 'UPSC Prelims', 'Full Mock Tests',
          1, '', 'No',
          'upsc_gs1_mock_01', 'UPSC GS Paper 1 Mock 1', 1, '',
          'Yes', 'Yes', '', 120,
          2, 0.66, 'Hard', 'PYQ 2025',
          'Indian Polity',
          'Which Article of the Indian Constitution provides for the Finance Commission?', '', '', '',
          'Article 275', 'Article 280', 'Article 312', 'Article 324',
          '', '', '', '',
          'B',
          'Article 280 empowers the President to constitute a Finance Commission every five years.',
          '280 = Finance Commission, 324 = Election Commission.',
        ],
      ],
    },
    {
      name: 'SSC_CGL',
      rows: [
        headers,
        [
          'Test Series', 'SSC', 'SSC CGL', 'Tier I', 'Quant Sectionals',
          1, '', 'No',
          'ssc_cgl_quant_01', 'SSC CGL Quant Sectional 1', 1, '',
          'Yes', 'No', '', 60,
          2, 0.5, 'Easy', 'Draft',
          'Percentages',
          'A price rises by 20% and then drops by 20%. What is the net percentage change?', '', '', '',
          'No change', '4% increase', '4% decrease', '2% decrease',
          '', '', '', '',
          'C',
          'Net change = 20 - 20 - (20×20)/100 = -4% (4% decrease).',
          'Successive +x% and -x% always gives -x²/100 %.',
        ],
      ],
    },
    {
      name: 'Active_Recall',
      rows: [
        headers,
        [
          'Active Recall', 'UPSC', '', 'UPSC Prelims', 'Polity Flashcards',
          1, '', 'No',
          'ar_upsc_polity_01', 'Key Constitutional Articles', 1, '',
          'Yes', 'Yes', '', 10,
          1, 0, 'Easy', 'New',
          'Indian Polity',
          'Which Article guarantees Equality before Law in India?', '', '', '',
          'Article 12', 'Article 14', 'Article 17', 'Article 21',
          '', '', '', '',
          'B',
          'Article 14 guarantees equality before the law and equal protection of laws.',
          '14 = Equality, 17 = Untouchability, 21 = Life & Liberty.',
        ],
      ],
    },
  ];

  const colWidths = headers.map((h) => ({
    wch:
      h === 'prompt' || h === 'promptAltLang'
        ? 42
        : h === 'explanation' || h === 'tableData'
          ? 36
          : h === 'shortcutTip' || h === 'imageUrl'
            ? 28
            : 16,
  }));

  for (const t of tabSamples) {
    const ws = XLSX.utils.aoa_to_sheet(t.rows);
    ws['!cols'] = colWidths;
    XLSX.utils.book_append_sheet(wb, ws, t.name);
  }

  const wsStudentAccess = XLSX.utils.aoa_to_sheet([
    ['studentEmail', 'studentName', 'scope', 'purchasedOn', 'expiresAt', 'isActive', 'reminderSent'],
    ['student@example.com', 'Sample Student', 'ALL', '2026-12-01', '2027-01-31', 'Yes', ''],
  ]);
  wsStudentAccess['!cols'] = [{ wch: 28 }, { wch: 20 }, { wch: 20 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsStudentAccess, 'Student_Access');

  const wsAccessPasses = XLSX.utils.aoa_to_sheet([
    ['code', 'scope', 'isActive', 'maxUses', 'usedCount', 'expiresAt'],
    ['SVBANK2026', 'Banking', 'Yes', 100, 0, '2027-03-31'],
  ]);
  wsAccessPasses['!cols'] = [{ wch: 18 }, { wch: 20 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsAccessPasses, 'Access_Passes');

  XLSX.writeFile(wb, 'ScoreVault_Master_GoogleSheet_Template.xlsx');
}

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in as an Admin before syncing Google Sheets.');
  }
  const idToken = await user.getIdToken();
  const appCheckHeaders = await getAppCheckTokenHeader();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
    ...appCheckHeaders,
  };
}

export async function fetchGoogleSheetTabsViaBackend(
  sheetUrlOrId: string,
  tabs: string[]
): Promise<{ sheetId: string; mode: 'sheet_id' | 'published_csv'; results: FetchedSheetTabResult[] }> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/sheets/fetch', {
    method: 'POST',
    headers,
    body: JSON.stringify({ sheetUrlOrId, tabs }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    sheetId?: string;
    mode?: 'sheet_id' | 'published_csv';
    results?: FetchedSheetTabResult[];
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || `Failed to fetch Google Sheet (${resp.status}).`);
  }
  return {
    sheetId: json.sheetId || '',
    mode: json.mode || 'sheet_id',
    results: Array.isArray(json.results) ? json.results : [],
  };
}

// ---------------------------------------------------------------------------
// Parsing helpers (mirrors excelBulkImporter.ts rules cleanly)
// ---------------------------------------------------------------------------
const HEADER_ALIASES: Record<ExcelColumnKey, string[]> = {
  category: ['category', 'track', 'vertical', 'stream'],
  domain: ['domain', 'group', 'board', 'maincategory', 'mainexam'],
  body: ['body', 'organization', 'organisation', 'agency', 'conductingbody', 'org', 'subboard'],
  exam: ['exam', 'examname', 'subexam', 'targetexam', 'post'],
  section: ['section', 'tab', 'series', 'testseries', 'testtype', 'sectionname'],
  testId: ['testid', 'test_id', 'testcode', 'paperid', 'setid', 'slug', 'uniqueid'],
  testTitle: ['testtitle', 'test_title', 'testname', 'papertitle', 'title', 'setname', 'sheettitle'],
  isFree: ['isfree', 'is_free', 'free', 'access', 'accesstier', 'tier', 'price_tier'],
  isVisible: ['isvisible', 'is_visible', 'visible', 'show', 'published', 'ispublished', 'status'],
  unlockDate: ['unlockdate', 'unlock_date', 'releasedate', 'availablefrom', 'launchdate', 'golivedate'],
  durationMins: ['durationmins', 'duration_mins', 'durationminutes', 'duration', 'timermins', 'minutes', 'time'],
  positiveMarks: ['positivemarks', 'positive_marks', 'markspercorrect', 'marks', 'plusmarks', 'posmarks'],
  negativeMarks: ['negativemarks', 'negative_marks', 'negmarks', 'penalty', 'minusmarks'],
  difficulty: ['difficulty', 'level', 'difficultylevel'],
  badgeText: ['badgetext', 'badge_text', 'badge', 'label', 'taglabel', 'ribbon'],
  topic: ['topic', 'subject', 'chapter', 'subtopic'],
  prompt: ['prompt', 'question', 'questiontext', 'stem', 'qtext', 'front'],
  optionA: ['optiona', 'option_a', 'opta', 'a', 'choicea'],
  optionB: ['optionb', 'option_b', 'optb', 'b', 'choiceb'],
  optionC: ['optionc', 'option_c', 'optc', 'c', 'choicec'],
  optionD: ['optiond', 'option_d', 'optd', 'd', 'choiced'],
  correctIndex: ['correctindex', 'correct_index', 'correctanswer', 'correctoption', 'answer', 'ans', 'correct', 'key'],
  explanation: ['explanation', 'solution', 'rationale', 'exp', 'back', 'note'],
  shortcutTip: ['shortcuttip', 'shortcut_tip', 'shortcut', 'tip', 'trick', 'hint'],
};

const EXTRA_CBT_HEADER_ALIASES = {
  sectionOrder: ['sectionorder', 'section_order', 'secorder'],
  sectionDurationMins: ['sectiondurationmins', 'section_duration_mins', 'sectionduration', 'secduration'],
  sectionLockOneWay: ['sectionlockoneway', 'section_lock_one_way', 'sectionlock', 'onewaylock'],
  questionOrder: ['questionorder', 'question_order', 'qorder', 'qno', 'order'],
  passageId: ['passageid', 'passage_id', 'setkey', 'diid', 'groupid'],
  promptAltLang: ['promptaltlang', 'prompt_alt_lang', 'prompthindi', 'questionalt', 'questionhindi'],
  tableData: ['tabledata', 'table_data', 'tablejson', 'table'],
  imageUrl: ['imageurl', 'image_url', 'imgurl', 'diagramurl', 'image'],
  optionAAlt: ['optionaalt', 'option_a_alt', 'optionahindi', 'optaalt'],
  optionBAlt: ['optionbalt', 'option_b_alt', 'optionbhindi', 'optbalt'],
  optionCAlt: ['optioncalt', 'option_c_alt', 'optionchindi', 'optcalt'],
  optionDAlt: ['optiondalt', 'option_d_alt', 'optiondhindi', 'optdalt'],
} as const;

type ExtraCbtColumnKey = keyof typeof EXTRA_CBT_HEADER_ALIASES;

function buildExtraCbtColMap(headerRow: unknown[]): Partial<Record<ExtraCbtColumnKey, number>> {
  const map: Partial<Record<ExtraCbtColumnKey, number>> = {};
  const normalized = headerRow.map((h) => normHeader(h));
  (Object.keys(EXTRA_CBT_HEADER_ALIASES) as ExtraCbtColumnKey[]).forEach((key) => {
    const aliases = EXTRA_CBT_HEADER_ALIASES[key].map((a) => normHeader(a));
    const idx = normalized.findIndex((h) => h && aliases.includes(h));
    if (idx !== -1) map[key] = idx;
  });
  return map;
}

function normalizeDriveImageUrlClient(raw: unknown): string {
  const clean = String(raw ?? '').trim();
  if (!clean) return '';
  const match =
    clean.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/) ||
    clean.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]{10,})/);
  if (match && match[1]) {
    return `https://drive.google.com/thumbnail?id=${match[1]}&sz=s1200`;
  }
  return clean.slice(0, 1200);
}

function normHeader(v: unknown): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_()./]+/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function normKey(v: string): string {
  return v.trim().toLowerCase().replace(/\s+/g, ' ');
}

function cleanStr(v: unknown, maxLen = 1950): string {
  return String(v ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function makeSlug(raw: string, maxLen = 48): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, maxLen) || 'item'
  );
}

function stableHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function makeDeterministicId(prefix: string, seed: string): string {
  const p = prefix.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 14) || 'n';
  return `${p}_${makeSlug(seed, 56)}_${stableHash(seed.toLowerCase())}`.slice(0, 120);
}

function ensureTitle(raw: string, fallback: string): string {
  const t = raw.trim().slice(0, 120);
  if (t.length >= 2) return t;
  if (t.length === 1) return `${t} Section`;
  return fallback;
}

function makeShortCode(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2 && words.length <= 4) {
    const initials = words.map((w) => w[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (initials.length >= 2) return initials.slice(0, 12);
  }
  return (title.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'EX').slice(0, 20);
}

function inferCatType(sectionName: string, categoryHint = ''): UpscCategoryType {
  const s = `${sectionName} ${categoryHint}`.toLowerCase();
  if (s.includes('pyq') || s.includes('previous') || s.includes('past paper') || s.includes('pyp')) {
    return 'pyp';
  }
  if (
    s.includes('sectional') ||
    s.includes('subject') ||
    s.includes('topic') ||
    s.includes('drill') ||
    s.includes('quant') ||
    s.includes('reason') ||
    s.includes('english')
  ) {
    return 'sectional';
  }
  return 'full';
}

function inferMarking(domain: string, exam: string) {
  const s = `${domain} ${exam}`.toLowerCase();
  if (s.includes('upsc') || s.includes('civil service') || s.includes('cse')) {
    return { positive: 2, negative: 0.66, durationMinutes: 120 };
  }
  if (s.includes('ssc')) {
    return { positive: 2, negative: 0.5, durationMinutes: 60 };
  }
  return { positive: 1, negative: 0.25, durationMinutes: 60 };
}

function buildColMap(headerRow: unknown[]): Partial<Record<ExcelColumnKey, number>> {
  const map: Partial<Record<ExcelColumnKey, number>> = {};
  const normalized = headerRow.map((h) => normHeader(h));
  for (const key of EXCEL_IMPORT_COLUMNS) {
    const aliases = HEADER_ALIASES[key].map((a) => normHeader(a));
    const idx = normalized.findIndex((h) => h && aliases.includes(h));
    if (idx !== -1) map[key] = idx;
  }
  return map;
}

function getCell(row: unknown[], idx: number | undefined): unknown {
  if (idx === undefined || idx < 0 || idx >= row.length) return '';
  return row[idx];
}

function buildFallbackKey(domain: string, body: string, exam: string, section: string, title: string) {
  return [domain, body, exam, section, title].map((p) => makeSlug(p || 'general', 32)).join('__');
}

export function parseFetchedTabsToSyncPlan(
  tabResults: FetchedSheetTabResult[],
  existingUpscNodes: UpscTreeNode[],
  existingRecallNodes: ActiveRecallTreeNode[],
  existingRecallGames: ActiveRecallGame[]
): SheetsSyncPlan {
  const existingUpscByParentTitle = new Map<string, UpscTreeNode>();
  const existingUpscById = new Map<string, UpscTreeNode>();
  for (const n of existingUpscNodes) {
    existingUpscById.set(n.id, n);
    if (n.nodeType !== 'board') {
      existingUpscByParentTitle.set(`${n.parentId}::${normKey(n.title)}`, n);
    }
  }

  const existingRecallByParentTitle = new Map<string, ActiveRecallTreeNode>();
  const existingRecallGamesById = new Map(existingRecallGames.map((g) => [g.id, g]));
  for (const n of existingRecallNodes) {
    existingRecallByParentTitle.set(`${n.parentId}::${normKey(n.title)}`, n);
  }

  const plannedTestNodes = new Map<string, ExcelPlannedNode>();
  const plannedRecallNodes = new Map<string, ExcelPlannedNode>();

  const ensureTestNode = (
    parentId: string,
    level: ExcelPlannedNode['level'],
    rawTitle: string,
    pathLabel: string,
    categoryHint = ''
  ): string => {
    const title = ensureTitle(rawTitle, level === 'section' ? 'Mock Tests' : 'General');
    const key = `${parentId}::${normKey(title)}`;
    const cached = plannedTestNodes.get(key);
    if (cached) return cached.id;

    const existing = existingUpscByParentTitle.get(key);
    if (existing) {
      plannedTestNodes.set(key, {
        key,
        id: existing.id,
        parentId,
        level,
        title: existing.title,
        pathLabel,
        categoryType: level === 'section' ? existing.categoryType || inferCatType(title, categoryHint) : undefined,
        isNew: false,
      });
      return existing.id;
    }

    const prefix = level === 'domain' ? 'dom' : level === 'body' ? 'body' : level === 'exam' ? 'exam' : 'sec';
    const id = makeDeterministicId(prefix, `${parentId}__${title}`);
    plannedTestNodes.set(key, {
      key,
      id,
      parentId,
      level,
      title,
      pathLabel,
      categoryType: level === 'section' ? inferCatType(title, categoryHint) : undefined,
      isNew: true,
    });
    return id;
  };

  const ensureRecallNode = (
    parentId: string,
    level: ExcelPlannedNode['level'],
    rawTitle: string,
    pathLabel: string
  ): string => {
    const title = ensureTitle(rawTitle, level === 'section' ? 'Recall Sheets' : 'General');
    const key = `${parentId}::${normKey(title)}`;
    const cached = plannedRecallNodes.get(key);
    if (cached) return cached.id;

    const existing = existingRecallByParentTitle.get(key);
    if (existing) {
      plannedRecallNodes.set(key, {
        key,
        id: existing.id,
        parentId,
        level,
        title: existing.title,
        pathLabel,
        isNew: false,
      });
      return existing.id;
    }

    const prefix = level === 'domain' ? 'ar_ex' : level === 'section' ? 'ar_sec' : 'ar_sub';
    const id = makeDeterministicId(prefix, `${parentId}__${title}`);
    plannedRecallNodes.set(key, {
      key,
      id,
      parentId,
      level,
      title,
      pathLabel,
      isNew: true,
    });
    return id;
  };

  const testsMap = new Map<string, ExcelTestGroup>();
  const recallMap = new Map<string, ExcelRecallSheetGroup>();
  const invalidRows: ExcelInvalidRow[] = [];
  const tabsSummary: SheetsSyncPlan['tabsSummary'] = [];

  let totalRows = 0;
  let validRowCount = 0;

  for (const tab of tabResults) {
    if (!tab.ok || !tab.csv.trim()) {
      tabsSummary.push({
        tabName: tab.tabName,
        ok: false,
        error: tab.error || 'Empty or unreadable tab.',
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        testCount: 0,
        recallCount: 0,
      });
      continue;
    }

    const matrix = parseCsvToMatrix(tab.csv);
    if (matrix.length <= 1) {
      tabsSummary.push({
        tabName: tab.tabName,
        ok: true,
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        testCount: 0,
        recallCount: 0,
      });
      continue;
    }

    const colMap = buildColMap(matrix[0] || []);
    const extraColMap = buildExtraCbtColMap(matrix[0] || []);
    const dataRows = matrix.slice(1);
    const tabTestsSeen = new Set<string>();
    const tabRecallSeen = new Set<string>();
    let tabTotal = 0;
    let tabValid = 0;
    let tabInvalid = 0;
    const isTabRecallDefault = tab.tabName.toLowerCase().includes('recall');

    for (let i = 0; i < dataRows.length; i++) {
      const row = Array.isArray(dataRows[i]) ? dataRows[i] : [];
      if (!row.some((v) => String(v ?? '').trim().length > 0)) continue;

      totalRows++;
      tabTotal++;
      const rowNumber = i + 2;

      const rawCategory = cleanStr(getCell(row, colMap.category), 60);
      const isRecallRow = rawCategory
        ? rawCategory.toLowerCase().includes('recall')
        : isTabRecallDefault;
      const category = rawCategory || (isRecallRow ? 'Active Recall' : 'Test Series');

      const domain = cleanStr(getCell(row, colMap.domain), 100);
      const body = cleanStr(getCell(row, colMap.body), 100);
      const exam = cleanStr(getCell(row, colMap.exam), 100);
      const section = cleanStr(getCell(row, colMap.section), 100) || (isRecallRow ? 'Recall Sheets' : 'Full Mock Tests');
      const rawTestId = cleanStr(getCell(row, colMap.testId), 90);
      const rawTestTitle = cleanStr(getCell(row, colMap.testTitle), 140);
      const rawIsFree = getCell(row, colMap.isFree);
      const rawIsVisible = getCell(row, colMap.isVisible);
      const rawUnlockDate = getCell(row, colMap.unlockDate);
      const rawDurationMins = getCell(row, colMap.durationMins);
      const rawPosMarks = getCell(row, colMap.positiveMarks);
      const rawNegMarks = getCell(row, colMap.negativeMarks);
      const rawDifficulty = getCell(row, colMap.difficulty);
      const badgeText = cleanStr(getCell(row, colMap.badgeText), 32);
      const topic = cleanStr(getCell(row, colMap.topic), 80) || section;
      const prompt = cleanStr(getCell(row, colMap.prompt), 1950);
      const optA = cleanStr(getCell(row, colMap.optionA), 480);
      const optB = cleanStr(getCell(row, colMap.optionB), 480);
      const optC = cleanStr(getCell(row, colMap.optionC), 480);
      const optD = cleanStr(getCell(row, colMap.optionD), 480);
      const rawCorrect = getCell(row, colMap.correctIndex);
      const explanation = cleanStr(getCell(row, colMap.explanation), 1950);
      const shortcutTip = cleanStr(getCell(row, colMap.shortcutTip), 500);
      const preview = (prompt || rawTestTitle || optA).slice(0, 72);

      const parsedFree = normalizeIsFree(rawIsFree);
      if (!parsedFree.recognized) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Invalid isFree "${String(rawIsFree ?? '').trim()}" (use Yes/No).`,
          preview,
        });
        continue;
      }
      const isFree = String(rawIsFree ?? '').trim() !== '' ? parsedFree.value : true;

      const parsedVisible = normalizeIsVisible(rawIsVisible);
      if (!parsedVisible.recognized) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Invalid isVisible "${String(rawIsVisible ?? '').trim()}" (use Yes/No).`,
          preview,
        });
        continue;
      }
      const isVisible = String(rawIsVisible ?? '').trim() !== '' ? parsedVisible.value : true;

      const parsedUnlock = normalizeUnlockDate(rawUnlockDate);
      if (!parsedUnlock.valid) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Invalid unlockDate "${String(rawUnlockDate ?? '').trim()}" (use YYYY-MM-DD, e.g. 2026-12-25).`,
          preview,
        });
        continue;
      }

      const parsedDuration = normalizeOptionalNumber(rawDurationMins, 1, 360);
      if (!parsedDuration.valid) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Invalid durationMins "${String(rawDurationMins ?? '').trim()}" (1–360).`,
          preview,
        });
        continue;
      }

      const parsedPos = normalizeOptionalNumber(rawPosMarks, 0.25, 20);
      if (!parsedPos.valid) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Invalid positiveMarks "${String(rawPosMarks ?? '').trim()}" (0.25–20).`,
          preview,
        });
        continue;
      }

      const parsedNeg = normalizeOptionalNumber(rawNegMarks, 0, 10);
      if (!parsedNeg.valid) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Invalid negativeMarks "${String(rawNegMarks ?? '').trim()}" (0–10).`,
          preview,
        });
        continue;
      }

      const parsedDiff = normalizeDifficulty(rawDifficulty);
      if (!parsedDiff.valid) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Invalid difficulty "${String(rawDifficulty ?? '').trim()}" (use Easy, Medium, or Hard).`,
          preview,
        });
        continue;
      }

      if (isRecallRow) {
        const hasOpts = Boolean(optA || optB || optC || optD);
        const parsedAnswer = parseStrictCorrectLetter(rawCorrect);
        if (!prompt || (!explanation && !(hasOpts && parsedAnswer))) {
          tabInvalid++;
          invalidRows.push({
            rowNumber,
            fileName: 'Google Sheet',
            sheetName: tab.tabName,
            reason: !prompt ? 'Missing prompt / front text.' : 'Missing explanation / back answer.',
            preview,
          });
          continue;
        }
        if (hasOpts && !parsedAnswer) {
          tabInvalid++;
          invalidRows.push({
            rowNumber,
            fileName: 'Google Sheet',
            sheetName: tab.tabName,
            reason: `Invalid correctIndex "${String(rawCorrect ?? '').trim()}" — must be A, B, C, or D.`,
            preview,
          });
          continue;
        }

        const resolvedDomain = domain || tab.tabName.replace(/_/g, ' ') || 'General';
        const resolvedTitle = ensureTitle(rawTestTitle || `${tab.tabName.replace(/_/g, ' ')} Recall`, 'Active Recall Sheet');

        // Auto-build Active Recall folder path, skipping blank body/exam
        const rootExamId = ensureRecallNode(ACTIVE_RECALL_ROOT_ID, 'domain', resolvedDomain, `Active Recall > ${resolvedDomain}`);
        let curParent = rootExamId;
        const parts = ['Active Recall', resolvedDomain];
        if (body) {
          curParent = ensureRecallNode(curParent, 'body', body, [...parts, body].join(' > '));
          parts.push(body);
        }
        if (exam && normKey(exam) !== normKey(body)) {
          curParent = ensureRecallNode(curParent, 'exam', exam, [...parts, exam].join(' > '));
          parts.push(exam);
        }
        const folderId = ensureRecallNode(curParent, 'section', section, [...parts, section].join(' > '));
        const pathLabel = [...parts, section, resolvedTitle].join(' > ');

        const groupKey = rawTestId
          ? `tid:${rawTestId.toLowerCase()}`
          : `path:${buildFallbackKey(resolvedDomain, body, exam, section, resolvedTitle)}`;
        let group = recallMap.get(groupKey);
        if (!group) {
          const firestoreId = rawTestId
            ? makeDeterministicId('ar_sh', rawTestId)
            : makeDeterministicId('ar_sh', buildFallbackKey(resolvedDomain, body, exam, section, resolvedTitle));
          group = {
            groupKey,
            firestoreId,
            isUpdate: existingRecallGamesById.has(firestoreId),
            domain: resolvedDomain,
            body,
            exam,
            section,
            category,
            folderParentId: folderId,
            rootExamId,
            rootExamTitle: resolvedDomain,
            pathLabel,
            testId: rawTestId,
            testTitle: resolvedTitle,
            isFree,
            isVisible,
            ...(parsedUnlock.value ? { unlockDate: parsedUnlock.value } : {}),
            ...(parsedDiff.value ? { difficulty: parsedDiff.value } : {}),
            ...(badgeText ? { badgeText } : {}),
            cards: [],
            topics: [],
            notesSummary: [],
            sourceFiles: [tab.tabName],
          };
          recallMap.set(groupKey, group);
        } else {
          if (!group.sourceFiles.includes(tab.tabName)) group.sourceFiles.push(tab.tabName);
          if (String(rawIsFree ?? '').trim() !== '' && !parsedFree.value) group.isFree = false;
          if (String(rawIsVisible ?? '').trim() !== '' && !parsedVisible.value) group.isVisible = false;
          if (!group.unlockDate && parsedUnlock.value) group.unlockDate = parsedUnlock.value;
          if (!group.difficulty && parsedDiff.value) group.difficulty = parsedDiff.value;
          if (!group.badgeText && badgeText) group.badgeText = badgeText;
        }

        const opts = [optA, optB, optC, optD];
        const backText =
          hasOpts && parsedAnswer
            ? `${parsedAnswer.letter}) ${opts[parsedAnswer.index]}${explanation ? ` — ${explanation}` : ''}`
            : explanation;

        const card: FlashcardItem = {
          id: `fc_${group.cards.length + 1}`,
          front: prompt.slice(0, 420),
          back: backText.slice(0, 720),
          ...(shortcutTip ? { hint: shortcutTip.slice(0, 260) } : {}),
          tag: topic.slice(0, 32),
        };
        group.cards.push(card);
        if (topic && !group.topics.includes(topic)) group.topics.push(topic);
        if (group.notesSummary.length < 4) {
          group.notesSummary.push((shortcutTip ? `${topic}: ${shortcutTip}` : `${topic}: ${prompt}`).slice(0, 140));
        }

        tabRecallSeen.add(groupKey);
        tabValid++;
        validRowCount++;
        continue;
      }

      // Test Series row validation
      const missing: string[] = [];
      if (!prompt) missing.push('prompt');
      if (!optA) missing.push('optionA');
      if (!optB) missing.push('optionB');
      if (!optC) missing.push('optionC');
      if (!optD) missing.push('optionD');
      if (colMap.testTitle !== undefined && !rawTestTitle) missing.push('testTitle');
      if (missing.length > 0) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Missing required field(s): ${missing.join(', ')}`,
          preview,
        });
        continue;
      }

      const parsedAnswer = parseStrictCorrectLetter(rawCorrect);
      if (!parsedAnswer) {
        tabInvalid++;
        invalidRows.push({
          rowNumber,
          fileName: 'Google Sheet',
          sheetName: tab.tabName,
          reason: `Invalid correctIndex "${String(rawCorrect ?? '').trim()}" — must be A, B, C, or D.`,
          preview,
        });
        continue;
      }

      const resolvedDomain = domain || tab.tabName.replace(/_/g, ' ') || 'General Exams';
      const resolvedTitle = ensureTitle(rawTestTitle || `${tab.tabName.replace(/_/g, ' ')} Mock`, 'Imported Mock Test');

      // Auto-build website tree, cleanly skipping blank body/exam columns
      const domainId = ensureTestNode(UPSC_BOARD_ID, 'domain', resolvedDomain, `Test Series > ${resolvedDomain}`);
      let curParent = domainId;
      const parts = ['Test Series', resolvedDomain];
      if (body) {
        curParent = ensureTestNode(curParent, 'body', body, [...parts, body].join(' > '));
        parts.push(body);
      }
      if (exam && normKey(exam) !== normKey(body)) {
        curParent = ensureTestNode(curParent, 'exam', exam, [...parts, exam].join(' > '));
        parts.push(exam);
      }
      const sectionId = ensureTestNode(curParent, 'section', section, [...parts, section].join(' > '), category);
      const pathLabel = [...parts, section, resolvedTitle].join(' > ');

      const groupKey = rawTestId
        ? `tid:${rawTestId.toLowerCase()}`
        : `path:${buildFallbackKey(resolvedDomain, body, exam, section, resolvedTitle)}`;
      let group = testsMap.get(groupKey);
      if (!group) {
        const firestoreId = rawTestId
          ? makeDeterministicId('test', rawTestId)
          : makeDeterministicId('test', buildFallbackKey(resolvedDomain, body, exam, section, resolvedTitle));
        const marking = inferMarking(resolvedDomain, exam || body);
        group = {
          groupKey,
          firestoreId,
          isUpdate: existingUpscById.has(firestoreId),
          domain: resolvedDomain,
          body,
          exam,
          section,
          category,
          sectionParentId: sectionId,
          pathLabel,
          testId: rawTestId,
          testTitle: resolvedTitle,
          isFree,
          isVisible,
          ...(parsedUnlock.value ? { unlockDate: parsedUnlock.value } : {}),
          ...(parsedDiff.value ? { difficulty: parsedDiff.value } : {}),
          ...(badgeText ? { badgeText } : {}),
          durationMinutes: parsedDuration.value ? Math.round(parsedDuration.value) : marking.durationMinutes,
          marksPerCorrect: parsedPos.value ?? marking.positive,
          negativeMarks: parsedNeg.value ?? marking.negative,
          questions: [],
          sourceFiles: [tab.tabName],
        };
        testsMap.set(groupKey, group);
      } else {
        if (!group.sourceFiles.includes(tab.tabName)) group.sourceFiles.push(tab.tabName);
        if (String(rawIsFree ?? '').trim() !== '' && !parsedFree.value) group.isFree = false;
        if (String(rawIsVisible ?? '').trim() !== '' && !parsedVisible.value) group.isVisible = false;
        if (!group.unlockDate && parsedUnlock.value) group.unlockDate = parsedUnlock.value;
        if (!group.difficulty && parsedDiff.value) group.difficulty = parsedDiff.value;
        if (!group.badgeText && badgeText) group.badgeText = badgeText;
      }

      const rawSecOrder = extraColMap.sectionOrder !== undefined ? Number(getCell(row, extraColMap.sectionOrder)) : NaN;
      const rawSecDuration = extraColMap.sectionDurationMins !== undefined ? Number(getCell(row, extraColMap.sectionDurationMins)) : NaN;
      const rawSecLock = extraColMap.sectionLockOneWay !== undefined ? String(getCell(row, extraColMap.sectionLockOneWay) ?? '').trim().toLowerCase() : '';
      const rawQOrder = extraColMap.questionOrder !== undefined ? Number(getCell(row, extraColMap.questionOrder)) : NaN;
      const passageId = extraColMap.passageId !== undefined ? cleanStr(getCell(row, extraColMap.passageId), 80) : '';
      const promptAltLang = extraColMap.promptAltLang !== undefined ? cleanStr(getCell(row, extraColMap.promptAltLang), 1950) : '';
      const tableData = extraColMap.tableData !== undefined ? String(getCell(row, extraColMap.tableData) ?? '').trim().slice(0, 8000) : '';
      const imageUrl = extraColMap.imageUrl !== undefined ? normalizeDriveImageUrlClient(getCell(row, extraColMap.imageUrl)) : '';
      const optAAlt = extraColMap.optionAAlt !== undefined ? cleanStr(getCell(row, extraColMap.optionAAlt), 480) : '';
      const optBAlt = extraColMap.optionBAlt !== undefined ? cleanStr(getCell(row, extraColMap.optionBAlt), 480) : '';
      const optCAlt = extraColMap.optionCAlt !== undefined ? cleanStr(getCell(row, extraColMap.optionCAlt), 480) : '';
      const optDAlt = extraColMap.optionDAlt !== undefined ? cleanStr(getCell(row, extraColMap.optionDAlt), 480) : '';
      const hasAltOpts = Boolean(optAAlt || optBAlt || optCAlt || optDAlt);

      const q: UpscTreeQuestion = {
        id: `q_${group.questions.length + 1}`,
        topic,
        questionType: 'single_mcq',
        prompt,
        options: [optA, optB, optC, optD],
        correctIndex: parsedAnswer.index,
        explanation: explanation || `Correct answer is Option ${parsedAnswer.letter}.`,
        ...(shortcutTip ? { shortcutTip } : {}),
        ...(parsedDiff.value
          ? {
              difficulty: (parsedDiff.value.toLowerCase() === 'medium'
                ? 'moderate'
                : parsedDiff.value.toLowerCase()) as 'easy' | 'moderate' | 'hard',
            }
          : {}),
        ...(section ? { sectionName: section } : {}),
        ...(Number.isFinite(rawSecOrder) && rawSecOrder > 0 ? { sectionOrder: Math.floor(rawSecOrder) } : {}),
        ...(Number.isFinite(rawSecDuration) && rawSecDuration > 0 ? { sectionDurationMins: Math.round(rawSecDuration) } : {}),
        ...(rawSecLock === 'yes' || rawSecLock === 'true' || rawSecLock === '1' ? { sectionLockOneWay: true } : {}),
        ...(Number.isFinite(rawQOrder) && rawQOrder > 0 ? { questionOrder: Math.floor(rawQOrder) } : {}),
        ...(passageId ? { passageId } : {}),
        ...(promptAltLang ? { promptAltLang } : {}),
        ...(tableData ? { tableData } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(hasAltOpts ? { optionsAlt: [optAAlt, optBAlt, optCAlt, optDAlt] } : {}),
      };
      group.questions.push(q);
      tabTestsSeen.add(groupKey);
      tabValid++;
      validRowCount++;
    }

    tabsSummary.push({
      tabName: tab.tabName,
      ok: true,
      totalRows: tabTotal,
      validRows: tabValid,
      invalidRows: tabInvalid,
      testCount: tabTestsSeen.size,
      recallCount: tabRecallSeen.size,
    });
  }

  const tests = Array.from(testsMap.values()).map((t) => ({
    ...t,
    questions: [...t.questions]
      .sort((a, b) => (a.questionOrder ?? Number.MAX_SAFE_INTEGER) - (b.questionOrder ?? Number.MAX_SAFE_INTEGER))
      .map((q, idx) => ({ ...q, id: `q_${idx + 1}` })),
  }));
  const recallSheets = Array.from(recallMap.values());
  const newTestNodes = Array.from(plannedTestNodes.values()).filter((n) => n.isNew);
  const newRecallNodes = Array.from(plannedRecallNodes.values()).filter((n) => n.isNew);

  const freeCount = tests.filter((t) => t.isFree).length + recallSheets.filter((r) => r.isFree).length;
  const paidCount = tests.length + recallSheets.length - freeCount;

  return {
    tabsSummary,
    totalRows,
    validRowCount,
    invalidRowCount: invalidRows.length,
    invalidRows,
    tests,
    recallSheets,
    newTestNodes,
    newRecallNodes,
    newTestCount: tests.filter((t) => !t.isUpdate).length,
    updateTestCount: tests.filter((t) => t.isUpdate).length,
    newRecallCount: recallSheets.filter((r) => !r.isUpdate).length,
    updateRecallCount: recallSheets.filter((r) => r.isUpdate).length,
    freeCount,
    paidCount,
    totalPartsEstimate: tests.reduce((sum, t) => sum + splitQuestionsIntoSafeChunks(t.questions).length, 0),
  };
}

async function postBackendSyncBatch(payload: Record<string, unknown>): Promise<BackendSyncResult> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/admin/sheets/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const json = (await resp.json().catch(() => ({}))) as Partial<BackendSyncResult> & {
    ok?: boolean;
    error?: string;
  };
  if (!resp.ok || !json.ok) {
    throw new Error(json.error || `Backend sync failed (HTTP ${resp.status}).`);
  }
  return {
    writer: json.writer === 'admin_sdk' ? 'admin_sdk' : 'caller_token_rest',
    writtenDocs: Number(json.writtenDocs || 0),
    createdDocs: Number(json.createdDocs || 0),
    updatedDocs: Number(json.updatedDocs || 0),
    savedTests: Number(json.savedTests || 0),
    savedRecallSheets: Number(json.savedRecallSheets || 0),
    adminSdkNote: json.adminSdkNote,
  };
}

function buildOrderedNodePayloads(
  newNodes: ExcelPlannedNode[],
  existingNodes: UpscTreeNode[],
  isPublished: boolean
) {
  const levelOrder: Record<ExcelPlannedNode['level'], number> = {
    domain: 0,
    body: 1,
    exam: 2,
    section: 3,
  };
  const siblingCounts = new Map<string, number>();
  for (const n of existingNodes) {
    siblingCounts.set(n.parentId, (siblingCounts.get(n.parentId) || 0) + 1);
  }

  const out: Array<Record<string, unknown>> = [];
  if (!existingNodes.some((n) => n.id === UPSC_BOARD_ID)) {
    out.push({
      id: UPSC_BOARD_ID,
      nodeType: 'board',
      parentId: '',
      title: 'Test Series',
      shortCode: 'TEST',
      description: 'Structured mock tests, sectional drills, and previous year question papers.',
      isPublished: true,
      sortOrder: 0,
    });
  }

  const sorted = [...newNodes].sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);
  for (const n of sorted) {
    const nextOrder = (siblingCounts.get(n.parentId) || 0) + 1;
    siblingCounts.set(n.parentId, nextOrder);
    if (n.level === 'section') {
      out.push({
        id: n.id,
        nodeType: 'category',
        parentId: n.parentId,
        title: n.title,
        categoryType: n.categoryType || inferCatType(n.title),
        description: `${n.title} — synced from Google Sheets.`,
        sortOrder: nextOrder,
        isPublished,
      });
    } else {
      out.push({
        id: n.id,
        nodeType: n.level === 'domain' ? 'exam' : 'sub_exam',
        parentId: n.parentId,
        title: n.title,
        shortCode: makeShortCode(n.title),
        description: `${n.title} mock tests, sectional drills, and PYQs.`,
        defaultMarking: {
          positive: n.title.toLowerCase().includes('upsc') ? 2 : 1,
          negative: n.title.toLowerCase().includes('upsc') ? 0.66 : 0.25,
        },
        sortOrder: nextOrder,
        isPublished,
      });
    }
  }
  return out;
}

function buildOrderedRecallNodePayloads(
  newNodes: ExcelPlannedNode[],
  existingNodes: ActiveRecallTreeNode[],
  isPublished: boolean
) {
  const levelOrder: Record<ExcelPlannedNode['level'], number> = {
    domain: 0,
    body: 1,
    exam: 2,
    section: 3,
  };
  const siblingCounts = new Map<string, number>();
  for (const n of existingNodes) {
    siblingCounts.set(n.parentId, (siblingCounts.get(n.parentId) || 0) + 1);
  }
  return [...newNodes]
    .sort((a, b) => levelOrder[a.level] - levelOrder[b.level])
    .map((n) => {
      const nextOrder = (siblingCounts.get(n.parentId) || 0) + 1;
      siblingCounts.set(n.parentId, nextOrder);
      return {
        id: n.id,
        parentId: n.parentId,
        nodeType: n.level === 'domain' ? 'exam' : n.level === 'section' ? 'section' : 'sub_exam',
        title: n.title,
        shortCode: makeShortCode(n.title),
        description: `${n.title} recall flashcards and study sheets.`,
        isPublished,
        sortOrder: nextOrder,
      };
    });
}

function buildTestPayloadItem(
  test: ExcelTestGroup,
  existingById: Map<string, UpscTreeNode>,
  siblingCounts: Map<string, number>,
  isPublished: boolean
) {
  const prev = existingById.get(test.firestoreId);
  const nextOrder = prev?.sortOrder ?? (siblingCounts.get(test.sectionParentId) || 0) + 1;
  if (!prev) siblingCounts.set(test.sectionParentId, nextOrder);
  return {
    id: test.firestoreId,
    parentId: test.sectionParentId,
    title: test.testTitle,
    description: `${test.testTitle} (${test.questions.length} questions).`,
    sectionTag: test.section,
    durationMinutes: test.durationMinutes,
    marksPerCorrect: test.marksPerCorrect,
    negativeMarks: test.negativeMarks,
    isFree: test.isFree,
    isPublished: test.isVisible !== false && isPublished,
    ...(test.unlockDate ? { unlockDate: test.unlockDate } : {}),
    ...(test.difficulty ? { difficulty: test.difficulty } : {}),
    ...(test.badgeText ? { badgeText: test.badgeText } : {}),
    sortOrder: nextOrder,
    questions: test.questions,
  };
}

function buildRecallSheetPayloadItem(
  sheet: ExcelRecallSheetGroup,
  existingById: Map<string, ActiveRecallGame>,
  totalExisting: number,
  idx: number,
  isPublished: boolean
) {
  const prev = existingById.get(sheet.firestoreId);
  const cardCount = sheet.cards.length;
  // Cap serialized JSON safely under 24,000 chars for Firestore rule bounds
  let cardsToSave = [...sheet.cards];
  let payloadJson = JSON.stringify({ cards: cardsToSave, deckTitle: sheet.testTitle });
  while (payloadJson.length > 23500 && cardsToSave.length > 1) {
    cardsToSave = cardsToSave.slice(0, Math.floor(cardsToSave.length * 0.85));
    payloadJson = JSON.stringify({ cards: cardsToSave, deckTitle: sheet.testTitle });
  }
  return {
    id: sheet.firestoreId,
    examId: sheet.rootExamId,
    examTitle: sheet.rootExamTitle,
    nodeId: sheet.folderParentId,
    nodePathLabel: sheet.pathLabel,
    subject: sheet.topics[0] || sheet.section,
    title: sheet.testTitle,
    description: `Interactive Active Recall sheet with ${cardsToSave.length} flashcard${cardsToSave.length === 1 ? '' : 's'}.`,
    notesSummary: sheet.notesSummary,
    difficulty: prev?.difficulty || 'moderate',
    estimatedMinutes: Math.max(2, Math.min(45, Math.ceil(cardsToSave.length / 2))),
    isFree: sheet.isFree,
    isPublished,
    sortOrder: prev?.sortOrder ?? totalExisting + idx + 1,
    payloadJson,
  };
}

export async function commitSyncPlanViaBackend(
  plan: SheetsSyncPlan,
  existingUpscNodes: UpscTreeNode[],
  existingRecallNodes: ActiveRecallTreeNode[],
  existingRecallGames: ActiveRecallGame[],
  options: { isPublished?: boolean },
  onProgress?: ExcelImportProgress
): Promise<BackendSyncResult> {
  const isPublished = options.isPublished !== false;
  const shouldSyncTestTree = plan.newTestNodes.length > 0 || plan.tests.length > 0;
  const nodePayloads = shouldSyncTestTree
    ? buildOrderedNodePayloads(plan.newTestNodes, existingUpscNodes, isPublished)
    : [];
  const recallNodePayloads = buildOrderedRecallNodePayloads(
    plan.newRecallNodes,
    existingRecallNodes,
    isPublished
  );

  const existingUpscById = new Map(existingUpscNodes.map((n) => [n.id, n]));
  const siblingCounts = new Map<string, number>();
  for (const n of existingUpscNodes) {
    siblingCounts.set(n.parentId, (siblingCounts.get(n.parentId) || 0) + 1);
  }
  const existingRecallById = new Map(existingRecallGames.map((g) => [g.id, g]));

  const TEST_BATCH_SIZE = 5;
  const RECALL_BATCH_SIZE = 10;

  const batches: Array<{ label: string; payload: Record<string, unknown> }> = [];
  if (nodePayloads.length > 0 || recallNodePayloads.length > 0) {
    for (let i = 0; i < Math.max(nodePayloads.length, 1); i += 80) {
      const nChunk = nodePayloads.slice(i, i + 80);
      const rChunk = i === 0 ? recallNodePayloads.slice(0, 80) : [];
      if (nChunk.length > 0 || rChunk.length > 0) {
        batches.push({
          label: `Creating ${nChunk.length + rChunk.length} folder(s) & sections...`,
          payload: { nodes: nChunk, recallNodes: rChunk, isPublished },
        });
      }
    }
    for (let i = 80; i < recallNodePayloads.length; i += 80) {
      batches.push({
        label: 'Creating Active Recall folders...',
        payload: { recallNodes: recallNodePayloads.slice(i, i + 80), isPublished },
      });
    }
  }

  for (let i = 0; i < plan.tests.length; i += TEST_BATCH_SIZE) {
    const slice = plan.tests.slice(i, i + TEST_BATCH_SIZE);
    batches.push({
      label: `Syncing tests ${i + 1}–${i + slice.length} of ${plan.tests.length}...`,
      payload: {
        tests: slice.map((t) => buildTestPayloadItem(t, existingUpscById, siblingCounts, isPublished)),
        isPublished,
      },
    });
  }

  for (let i = 0; i < plan.recallSheets.length; i += RECALL_BATCH_SIZE) {
    const slice = plan.recallSheets.slice(i, i + RECALL_BATCH_SIZE);
    batches.push({
      label: `Syncing Active Recall sheets ${i + 1}–${i + slice.length} of ${plan.recallSheets.length}...`,
      payload: {
        recallSheets: slice.map((s, idx) =>
          buildRecallSheetPayloadItem(s, existingRecallById, existingRecallGames.length, i + idx, isPublished)
        ),
        isPublished,
      },
    });
  }

  let writer: 'admin_sdk' | 'caller_token_rest' = 'caller_token_rest';
  let writtenDocs = 0;
  let createdDocs = 0;
  let updatedDocs = 0;
  let savedTests = 0;
  let savedRecallSheets = 0;
  let adminSdkNote: string | undefined;

  for (let b = 0; b < batches.length; b++) {
    onProgress?.({
      percent: Math.round((b / Math.max(1, batches.length)) * 95),
      stage: batches[b].label,
      detail: `Batch ${b + 1} of ${batches.length}`,
    });
    const res = await postBackendSyncBatch(batches[b].payload);
    writer = res.writer;
    writtenDocs += res.writtenDocs;
    createdDocs += res.createdDocs;
    updatedDocs += res.updatedDocs;
    savedTests += res.savedTests;
    savedRecallSheets += res.savedRecallSheets;
    if (res.adminSdkNote) adminSdkNote = res.adminSdkNote;
  }

  onProgress?.({
    percent: 100,
    stage: 'Google Sheets sync complete!',
    detail: `${savedTests} test(s), ${savedRecallSheets} recall sheet(s), ${writtenDocs} docs synced`,
  });

  return {
    writer,
    writtenDocs,
    createdDocs,
    updatedDocs,
    savedTests,
    savedRecallSheets,
    adminSdkNote,
  };
}

/**
 * Backend-powered committers for direct Excel (.xlsx/.xls) imports too,
 * preventing browser-side Firestore permission errors.
 */
export async function commitExcelTestsPlanViaBackend(
  plan: ExcelTestsImportPlan,
  existingNodes: UpscTreeNode[],
  options: { isPublished?: boolean },
  onProgress?: ExcelImportProgress
): Promise<{
  createdNodes: number;
  savedTests: number;
  updatedTests: number;
  totalQuestions: number;
  totalParts: number;
}> {
  const syncPlan: SheetsSyncPlan = {
    tabsSummary: [],
    totalRows: plan.totalRows,
    validRowCount: plan.validRowCount,
    invalidRowCount: plan.invalidRowCount,
    invalidRows: plan.invalidRows,
    tests: plan.tests,
    recallSheets: [],
    newTestNodes: plan.newNodes,
    newRecallNodes: [],
    newTestCount: plan.newTestCount,
    updateTestCount: plan.updateTestCount,
    newRecallCount: 0,
    updateRecallCount: 0,
    freeCount: plan.freeTestCount,
    paidCount: plan.paidTestCount,
    totalPartsEstimate: plan.totalPartsEstimate,
  };
  await commitSyncPlanViaBackend(syncPlan, existingNodes, [], [], options, onProgress);
  const totalQuestions = plan.tests.reduce((sum, t) => sum + t.questions.length, 0);
  return {
    createdNodes: plan.newNodes.length,
    savedTests: plan.newTestCount,
    updatedTests: plan.updateTestCount,
    totalQuestions,
    totalParts: plan.totalPartsEstimate,
  };
}

export async function commitExcelRecallPlanViaBackend(
  plan: ExcelActiveRecallImportPlan,
  existingNodes: ActiveRecallTreeNode[],
  existingGames: ActiveRecallGame[],
  options: { isPublished?: boolean },
  onProgress?: ExcelImportProgress
): Promise<{
  createdNodes: number;
  savedSheets: number;
  updatedSheets: number;
  totalCards: number;
}> {
  const syncPlan: SheetsSyncPlan = {
    tabsSummary: [],
    totalRows: plan.totalRows,
    validRowCount: plan.validRowCount,
    invalidRowCount: plan.invalidRowCount,
    invalidRows: plan.invalidRows,
    tests: [],
    recallSheets: plan.recallSheets,
    newTestNodes: [],
    newRecallNodes: plan.newNodes,
    newTestCount: 0,
    updateTestCount: 0,
    newRecallCount: plan.newSheetCount,
    updateRecallCount: plan.updateSheetCount,
    freeCount: plan.freeSheetCount,
    paidCount: plan.paidSheetCount,
    totalPartsEstimate: 0,
  };
  await commitSyncPlanViaBackend(syncPlan, [], existingNodes, existingGames, options, onProgress);
  const totalCards = plan.recallSheets.reduce((sum, s) => sum + s.cards.length, 0);
  return {
    createdNodes: plan.newNodes.length,
    savedSheets: plan.newSheetCount,
    updatedSheets: plan.updateSheetCount,
    totalCards,
  };
}
