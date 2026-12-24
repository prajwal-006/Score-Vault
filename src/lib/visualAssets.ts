import heroDaylight from '../assets/images/hero_stage_daylight_1798119979862.jpg';
import heroDarklight from '../assets/images/hero_stage_darklight_1798119979135.jpg';
import hubTestSeries from '../assets/images/hub_test_series_visual_1798119981265.jpg';
import hubActiveRecall from '../assets/images/hub_active_recall_visual_1798119980902.jpg';
import categoryBanking from '../assets/images/category_banking_visual_1798119981236.jpg';
import categoryCivilServices from '../assets/images/category_civil_services_visual_1798119979976.jpg';

export const HERO_VISUAL_ASSETS = {
  daylight: heroDaylight,
  darklight: heroDarklight,
} as const;

export function getHubCardImage(title: string): string | null {
  const lower = title.trim().toLowerCase();
  if (lower.includes('recall') || lower.includes('flash') || lower.includes('memory')) {
    return hubActiveRecall;
  }
  if (
    lower.includes('test') ||
    lower.includes('mock') ||
    lower.includes('series') ||
    lower.includes('exam') ||
    lower.includes('quiz')
  ) {
    return hubTestSeries;
  }
  return null;
}

export function getCategoryCardImage(title: string): string | null {
  const lower = title.trim().toLowerCase();
  if (
    lower.includes('bank') ||
    lower.includes('sbi') ||
    lower.includes('ibps') ||
    lower.includes('rbi') ||
    lower.includes('finance') ||
    lower.includes('insurance') ||
    lower.includes('lic')
  ) {
    return categoryBanking;
  }
  if (
    lower.includes('upsc') ||
    lower.includes('civil') ||
    lower.includes('ias') ||
    lower.includes('psc') ||
    lower.includes('state') ||
    lower.includes('capf') ||
    lower.includes('cds') ||
    lower.includes('nda') ||
    lower.includes('ssc')
  ) {
    return categoryCivilServices;
  }
  return null;
}
