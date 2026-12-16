import { initDb, getSetting, setSetting } from './db.js';

export const DEFAULTS = {
  scan_days_back: 14,
  scan_keywords: [
    'backend engineer', 'backend developer', 'node.js engineer', 'node.js developer',
    'nestjs', 'typescript engineer', 'full stack engineer', 'fullstack engineer',
    'react native', 'mobile engineer', 'mobile developer', 'senior software engineer',
    'senior backend engineer', 'api engineer', 'microservices engineer',
    'fintech engineer', 'payments engineer', 'ai engineer',
  ],
  scan_location: 'remote',
  auto_scan_enabled: false,
  auto_scan_interval_hours: 24,
  min_score_to_apply: 4.0,
  auto_apply_enabled: false,
};

export async function seedDefaults() {
  await initDb();
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (getSetting(key) === null) {
      setSetting(key, value);
    }
  }
}
