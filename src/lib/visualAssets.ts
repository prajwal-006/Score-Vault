import heroDaylight from '../assets/images/hero_stage_daylight_1798119979862.jpg';
import heroDarklight from '../assets/images/hero_stage_darklight_1798119979135.jpg';
import hubTestSeries from '../assets/images/hub_test_series_visual_1798119981265.jpg';
import hubActiveRecall from '../assets/images/hub_active_recall_visual_1798119980902.jpg';
import categoryBanking from '../assets/images/category_banking_visual_1798119981236.jpg';
import categoryCivilServices from '../assets/images/category_civil_services_visual_1798119979976.jpg';
import trackBankingExam from '../assets/images/track_banking_exam_1796569290190.jpg';
import trackUpscExam from '../assets/images/track_upsc_exam_1796569290508.jpg';
import quizEconomicsFinance from '../assets/images/quiz_economics_finance_1796405616036.jpg';
import quizIndianHistory from '../assets/images/quiz_indian_history_1796405614873.jpg';
import quizScienceSpace from '../assets/images/quiz_science_space_1796405615496.jpg';
import quizWebEngineering from '../assets/images/quiz_web_engineering_1796405617388.jpg';
import gamifyLevelEmblem from '../assets/images/gamify_level_emblem_1796569290912.jpg';

export const HERO_VISUAL_ASSETS = {
  daylight: heroDaylight,
  darklight: heroDarklight,
} as const;

export function getHubCardImage(title: string): string | null {
  const lower = title.trim().toLowerCase();
  if (lower.includes('recall') || lower.includes('flash') || lower.includes('memory') || lower.includes('game')) {
    return hubActiveRecall;
  }
  if (lower.includes('sql') || lower.includes('python') || lower.includes('code') || lower.includes('tech') || lower.includes('web') || lower.includes('computer')) {
    return quizWebEngineering;
  }
  if (lower.includes('econ') || lower.includes('finance') || lower.includes('commerce') || lower.includes('bank')) {
    return quizEconomicsFinance;
  }
  if (lower.includes('history') || lower.includes('polity') || lower.includes('gk') || lower.includes('current')) {
    return quizIndianHistory;
  }
  if (lower.includes('science') || lower.includes('rail') || lower.includes('rrb') || lower.includes('jee') || lower.includes('neet') || lower.includes('gate')) {
    return quizScienceSpace;
  }
  if (lower.includes('badge') || lower.includes('challenge') || lower.includes('leaderboard') || lower.includes('reward') || lower.includes('daily')) {
    return gamifyLevelEmblem;
  }
  if (
    lower.includes('test') ||
    lower.includes('mock') ||
    lower.includes('series') ||
    lower.includes('exam') ||
    lower.includes('quiz') ||
    lower.includes('all')
  ) {
    return hubTestSeries;
  }
  return hubTestSeries;
}

export function getCategoryCardImage(title: string): string | null {
  const lower = title.trim().toLowerCase();
  if (
    lower.includes('bank') ||
    lower.includes('sbi') ||
    lower.includes('ibps') ||
    lower.includes('rbi') ||
    lower.includes('nabard') ||
    lower.includes('sebi') ||
    lower.includes('sidbi') ||
    lower.includes('finance') ||
    lower.includes('insurance') ||
    lower.includes('lic') ||
    lower.includes('niacl')
  ) {
    return categoryBanking;
  }
  if (
    lower.includes('upsc') ||
    lower.includes('civil') ||
    lower.includes('ias') ||
    lower.includes('ips') ||
    lower.includes('psc') ||
    lower.includes('state') ||
    lower.includes('capf') ||
    lower.includes('cds') ||
    lower.includes('nda')
  ) {
    return categoryCivilServices;
  }
  if (
    lower.includes('ssc') ||
    lower.includes('cgl') ||
    lower.includes('chsl') ||
    lower.includes('mts') ||
    lower.includes('cpo')
  ) {
    return trackUpscExam;
  }
  if (
    lower.includes('sql') ||
    lower.includes('python') ||
    lower.includes('java') ||
    lower.includes('code') ||
    lower.includes('software') ||
    lower.includes('data') ||
    lower.includes('computer') ||
    lower.includes('it') ||
    lower.includes('tech') ||
    lower.includes('web')
  ) {
    return quizWebEngineering;
  }
  if (
    lower.includes('rail') ||
    lower.includes('rrb') ||
    lower.includes('ntpc') ||
    lower.includes('science') ||
    lower.includes('gate') ||
    lower.includes('jee') ||
    lower.includes('neet')
  ) {
    return quizScienceSpace;
  }
  if (
    lower.includes('econ') ||
    lower.includes('cat') ||
    lower.includes('mba') ||
    lower.includes('commerce') ||
    lower.includes('account')
  ) {
    return quizEconomicsFinance;
  }
  if (
    lower.includes('history') ||
    lower.includes('teach') ||
    lower.includes('ctet') ||
    lower.includes('ugc') ||
    lower.includes('net') ||
    lower.includes('law') ||
    lower.includes('clat') ||
    lower.includes('gk') ||
    lower.includes('general')
  ) {
    return quizIndianHistory;
  }
  return trackBankingExam;
}

export function getExamBannerImage(title: string): string | null {
  const lower = title.trim().toLowerCase();
  if (lower.includes('sbi') || lower.includes('ibps') || lower.includes('rbi') || lower.includes('bank') || lower.includes('lic') || lower.includes('insurance')) {
    return trackBankingExam;
  }
  if (lower.includes('upsc') || lower.includes('ias') || lower.includes('psc') || lower.includes('civil') || lower.includes('ssc')) {
    return trackUpscExam;
  }
  if (lower.includes('sql') || lower.includes('python') || lower.includes('code') || lower.includes('web') || lower.includes('tech')) {
    return quizWebEngineering;
  }
  if (lower.includes('rrb') || lower.includes('rail') || lower.includes('science') || lower.includes('jee') || lower.includes('neet') || lower.includes('gate')) {
    return quizScienceSpace;
  }
  if (lower.includes('econ') || lower.includes('finance') || lower.includes('cat') || lower.includes('mba')) {
    return quizEconomicsFinance;
  }
  return null;
}
