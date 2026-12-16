import { createHash } from 'crypto';
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import nodeFetch from 'node-fetch';
import { jobExists, insertJob, insertScanHistory, getAllSettings } from '../db.js';

// Use node-fetch for reliable HTTP in Node 24
const fetchUrl = nodeFetch;

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

export function generateJobId(company, title, url) {
  const normalized = `${company.toLowerCase().trim()}-${title.toLowerCase().trim()}-${url}`;
  return createHash('md5').update(normalized).digest('hex').slice(0, 16);
}

function loadPortals() {
  const portalsPath = join(ROOT, 'portals.yml');
  if (!existsSync(portalsPath)) return null;
  return yaml.load(readFileSync(portalsPath, 'utf-8'));
}

function isWithinDays(dateStr, days) {
  if (!dateStr) return true;
  try {
    const posted = new Date(dateStr);
    if (isNaN(posted.getTime())) return true;
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    return posted >= cutoff;
  } catch {
    return true;
  }
}

function matchesKeywords(title, keywords) {
  if (!title) return false;
  const lower = title.toLowerCase();
  return keywords.some(kw => lower.includes(kw.toLowerCase()));
}

function isRemote(location) {
  if (!location) return true;
  const l = location.toLowerCase();
  return l.includes('remote') || l.includes('anywhere') || l.includes('worldwide') || l === '';
}

// ── Greenhouse API ──────────────────────────────────────────────
async function scrapeGreenhouseApi(company, apiUrl, keywords, daysBack) {
  try {
    const res = await fetchUrl(apiUrl, { timeout: 15000 });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = [];
    for (const job of (data.jobs || [])) {
      const title = job.title || '';
      const location = job.location?.name || '';
      if (matchesKeywords(title, keywords) && isWithinDays(job.updated_at, daysBack)) {
        // Extract plain-text description from metadata if available
        const descHtml = job.metadata?.find(m => m.name === 'description')?.value || '';
        const description = descHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000);
        jobs.push({
          title, company,
          url: job.absolute_url || '',
          location: location || 'Remote',
          salary: '',
          description,
          posted_date: job.updated_at || '',
          source: 'greenhouse',
        });
      }
    }
    return jobs;
  } catch (err) {
    console.warn(`  Greenhouse API error for ${company}: ${err.message}`);
    return [];
  }
}

// ── Lever API ───────────────────────────────────────────────────
async function scrapeLeverApi(company, careersUrl, keywords, daysBack) {
  // Extract slug from lever URL: https://jobs.lever.co/company
  const match = careersUrl.match(/jobs\.lever\.co\/([^/?#]+)/);
  if (!match) return [];
  const slug = match[1];
  try {
    const res = await fetchUrl(`https://api.lever.co/v0/postings/${slug}?mode=json`, {
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = [];
    for (const job of (Array.isArray(data) ? data : [])) {
      const title = job.text || '';
      const location = job.categories?.location || job.workplaceType || '';
      const createdAt = job.createdAt ? new Date(job.createdAt).toISOString() : '';
      if (matchesKeywords(title, keywords) && isWithinDays(createdAt, daysBack)) {
        // Lever returns description as plain text in job.descriptionPlain or HTML in job.description
        const description = (job.descriptionPlain || job.description || '')
          .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000);
        jobs.push({
          title, company,
          url: job.hostedUrl || `https://jobs.lever.co/${slug}/${job.id}`,
          location: location || 'Remote',
          salary: job.salaryRange?.min ? `${job.salaryRange.min}-${job.salaryRange.max}` : '',
          description,
          posted_date: createdAt,
          source: 'lever',
        });
      }
    }
    return jobs;
  } catch (err) {
    console.warn(`  Lever API error for ${company}: ${err.message}`);
    return [];
  }
}

// ── Ashby API ───────────────────────────────────────────────────
async function scrapeAshbyApi(company, careersUrl, keywords, daysBack) {
  const match = careersUrl.match(/jobs\.ashbyhq\.com\/([^/?#]+)/);
  if (!match) return [];
  const slug = match[1];
  try {
    const res = await fetchUrl(`https://api.ashbyhq.com/posting-api/job-board/${slug}`, {
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = [];
    for (const job of (data.jobs || [])) {
      const title = job.title || '';
      const location = job.location || job.locationName || '';
      if (matchesKeywords(title, keywords) && isWithinDays(job.publishedDate, daysBack)) {
        // Ashby returns descriptionHtml or descriptionPlain
        const description = (job.descriptionPlain || job.descriptionHtml || '')
          .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000);
        jobs.push({
          title, company,
          url: job.jobUrl || `https://jobs.ashbyhq.com/${slug}/${job.id}`,
          location: location || 'Remote',
          salary: job.compensationTierSummary || '',
          description,
          posted_date: job.publishedDate || '',
          source: 'ashby',
        });
      }
    }
    return jobs;
  } catch (err) {
    console.warn(`  Ashby API error for ${company}: ${err.message}`);
    return [];
  }
}

// ── Remotive (public API, no key needed) ────────────────────────
async function scrapeRemotive(keywords, daysBack) {
  const jobs = [];
  const categories = ['software-dev', 'devops-sysadmin', 'data', 'product'];
  for (const cat of categories) {
    try {
      const res = await fetchUrl(`https://remotive.com/api/remote-jobs?category=${cat}&limit=100`, {
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) continue;
      const data = await res.json();
      for (const job of (data.jobs || [])) {
        if (matchesKeywords(job.title, keywords) && isWithinDays(job.publication_date, daysBack)) {
          jobs.push({
            title: job.title,
            company: job.company_name,
            url: job.url,
            location: job.candidate_required_location || 'Worldwide',
            salary: job.salary || '',
            posted_date: job.publication_date,
            source: 'remotive',
          });
        }
      }
    } catch (err) {
      console.warn(`  Remotive error for ${cat}: ${err.message}`);
    }
  }
  return jobs;
}

// ── RemoteOK (public API, no key needed) ────────────────────────
async function scrapeRemoteOK(keywords, daysBack) {
  try {
    const res = await fetchUrl('https://remoteok.com/api', {
      headers: { 'User-Agent': 'career-ops-scanner/1.0' },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = [];
    for (const job of (Array.isArray(data) ? data.slice(1) : [])) {
      if (!job.position) continue;
      const postedDate = job.date ? new Date(job.date * 1000).toISOString() : '';
      if (matchesKeywords(job.position, keywords) && isWithinDays(postedDate, daysBack)) {
        jobs.push({
          title: job.position,
          company: job.company || 'Unknown',
          url: job.url || `https://remoteok.com/remote-jobs/${job.id}`,
          location: 'Remote / Worldwide',
          salary: job.salary || '',
          posted_date: postedDate,
          source: 'remoteok',
        });
      }
    }
    return jobs;
  } catch (err) {
    console.warn(`  RemoteOK error: ${err.message}`);
    return [];
  }
}

// ── Wellfound / AngelList (public JSON) ─────────────────────────
async function scrapeWellfound(keywords, daysBack) {
  const jobs = [];
  for (const kw of keywords.slice(0, 3)) {
    try {
      const res = await fetchUrl(
        `https://wellfound.com/jobs?remote=true&role=${encodeURIComponent(kw)}`,
        { headers: { 'Accept': 'application/json' }, signal: AbortSignal.timeout(15000) }
      );
      if (!res.ok) continue;
      const text = await res.text();
      // Extract JSON from Next.js __NEXT_DATA__
      const match = text.match(/"jobListings":\s*(\[[\s\S]*?\])\s*,\s*"[a-z]/);
      if (!match) continue;
      const listings = JSON.parse(match[1]);
      for (const job of listings) {
        if (matchesKeywords(job.title || job.role, keywords) && isWithinDays(job.liveStartAt, daysBack)) {
          jobs.push({
            title: job.title || job.role,
            company: job.startup?.name || job.company || 'Unknown',
            url: `https://wellfound.com/jobs/${job.id}`,
            location: job.locationNames?.join(', ') || 'Remote',
            salary: job.compensation || '',
            posted_date: job.liveStartAt || '',
            source: 'wellfound',
          });
        }
      }
    } catch { /* wellfound may block, skip silently */ }
  }
  return jobs;
}

// ── DevJobs.pro (Playwright) ─────────────────────────────────────
async function scrapeDevJobsPro(keywords, daysBack) {
  let playwright;
  try { playwright = await import('playwright'); }
  catch { console.warn('Playwright not available'); return []; }

  const browser = await playwright.chromium.launch({ headless: true });
  const jobs = [];
  try {
    const page = await browser.newPage();
    await page.goto('https://devjobs.pro/live', {
      waitUntil: 'networkidle', timeout: 30000
    });
    await page.waitForTimeout(3000);

    const listings = await page.evaluate(() => {
      const items = [];
      // Try common job card selectors
      const cards = document.querySelectorAll(
        '[class*="job"], [class*="Job"], article, .listing, [data-job]'
      );
      cards.forEach(card => {
        const titleEl = card.querySelector('h2, h3, [class*="title"], [class*="Title"], a');
        const companyEl = card.querySelector('[class*="company"], [class*="Company"], [class*="employer"]');
        const locationEl = card.querySelector('[class*="location"], [class*="Location"], [class*="country"]');
        const linkEl = card.querySelector('a[href]');
        const dateEl = card.querySelector('time, [class*="date"], [class*="Date"]');

        const title = titleEl?.textContent?.trim();
        const url = linkEl?.href;
        if (!title || !url || title.length < 3) return;

        items.push({
          title,
          company: companyEl?.textContent?.trim() || 'Unknown',
          location: locationEl?.textContent?.trim() || 'Remote',
          url: url.startsWith('http') ? url : `https://devjobs.pro${url}`,
          posted_date: dateEl?.getAttribute('datetime') || dateEl?.textContent?.trim() || '',
        });
      });
      return items;
    });

    for (const job of listings) {
      if (matchesKeywords(job.title, keywords) && isWithinDays(job.posted_date, daysBack)) {
        jobs.push({ ...job, source: 'devjobs' });
      }
    }
    console.log(`  DevJobs.pro raw listings: ${listings.length}, matched: ${jobs.length}`);
  } catch (err) {
    console.warn(`  DevJobs.pro error: ${err.message}`);
  } finally {
    await browser.close();
  }
  return jobs;
}
async function scrapeRemoteYeah(keywords, daysBack) {
  let playwright;
  try { playwright = await import('playwright'); }
  catch { console.warn('Playwright not available'); return []; }

  const browser = await playwright.chromium.launch({ headless: true });
  const jobs = [];
  try {
    const page = await browser.newPage();
    for (const keyword of keywords.slice(0, 4)) {
      try {
        await page.goto(`https://remoteyeah.com/?search=${encodeURIComponent(keyword)}`, {
          waitUntil: 'domcontentloaded', timeout: 30000
        });
        await page.waitForTimeout(1500);
        const listings = await page.evaluate(() => {
          const items = [];
          document.querySelectorAll('a[href*="/jobs/"]').forEach(el => {
            const title = el.querySelector('h2,h3,[class*="title"]')?.textContent?.trim() || el.textContent?.trim();
            if (title && el.href && title.length > 5) {
              items.push({
                title,
                url: el.href,
                company: el.querySelector('[class*="company"]')?.textContent?.trim() || 'Unknown',
                location: el.querySelector('[class*="location"]')?.textContent?.trim() || 'Remote',
                salary: el.querySelector('[class*="salary"]')?.textContent?.trim() || '',
                posted_date: el.querySelector('time')?.getAttribute('datetime') || '',
              });
            }
          });
          return items;
        });
        for (const job of listings) {
          if (matchesKeywords(job.title, keywords) && isWithinDays(job.posted_date, daysBack)) {
            jobs.push({ ...job, source: 'remoteyeah' });
          }
        }
      } catch (err) {
        console.warn(`  RemoteYeah keyword "${keyword}" error: ${err.message}`);
      }
    }
  } finally {
    await browser.close();
  }
  return jobs;
}

// ── Main scan orchestrator ───────────────────────────────────────
export async function scanJobs() {
  const settings = getAllSettings();
  const daysBack = settings.scan_days_back ?? 14;
  const keywords = settings.scan_keywords ?? ['software engineer', 'full stack', 'backend', 'frontend'];
  const portals = loadPortals();
  const allJobs = [];
  const results = {};

  // 1. RemoteYeah (Playwright)
  console.log('\n[1/7] Scanning RemoteYeah...');
  const ryJobs = await scrapeRemoteYeah(keywords, daysBack);
  allJobs.push(...ryJobs);
  results.remoteyeah = ryJobs.length;
  console.log(`  → ${ryJobs.length} jobs`);

  // 2. DevJobs.pro (Playwright)
  console.log('[2/7] Scanning DevJobs.pro...');
  const djJobs = await scrapeDevJobsPro(keywords, daysBack);
  allJobs.push(...djJobs);
  results.devjobs = djJobs.length;
  console.log(`  → ${djJobs.length} jobs`);

  // 3. Remotive (free public API)
  console.log('[3/7] Scanning Remotive...');
  const rmJobs = await scrapeRemotive(keywords, daysBack);
  allJobs.push(...rmJobs);
  results.remotive = rmJobs.length;
  console.log(`  → ${rmJobs.length} jobs`);

  // 4. RemoteOK (free public API)
  console.log('[4/7] Scanning RemoteOK...');
  const rokJobs = await scrapeRemoteOK(keywords, daysBack);
  allJobs.push(...rokJobs);
  results.remoteok = rokJobs.length;
  console.log(`  → ${rokJobs.length} jobs`);

  // 5. Greenhouse API companies
  if (portals?.tracked_companies) {
    const ghCompanies = portals.tracked_companies.filter(c => c.enabled && c.api);
    console.log(`[5/7] Scanning ${ghCompanies.length} Greenhouse companies...`);
    for (const company of ghCompanies) {
      const jobs = await scrapeGreenhouseApi(company.name, company.api, keywords, daysBack);
      allJobs.push(...jobs);
      if (jobs.length) console.log(`  ${company.name}: ${jobs.length} jobs`);
    }
    results.greenhouse = allJobs.filter(j => j.source === 'greenhouse').length;
    console.log(`  → ${results.greenhouse} total Greenhouse jobs`);
  }

  // 6. Lever API companies
  if (portals?.tracked_companies) {
    const leverCompanies = portals.tracked_companies.filter(
      c => c.enabled && !c.api && c.careers_url?.includes('jobs.lever.co')
    );
    console.log(`[6/7] Scanning ${leverCompanies.length} Lever companies...`);
    for (const company of leverCompanies) {
      const jobs = await scrapeLeverApi(company.name, company.careers_url, keywords, daysBack);
      allJobs.push(...jobs);
      if (jobs.length) console.log(`  ${company.name}: ${jobs.length} jobs`);
    }
    results.lever = allJobs.filter(j => j.source === 'lever').length;
    console.log(`  → ${results.lever} total Lever jobs`);
  }

  // 7. Ashby API companies
  if (portals?.tracked_companies) {
    const ashbyCompanies = portals.tracked_companies.filter(
      c => c.enabled && !c.api && c.careers_url?.includes('jobs.ashbyhq.com')
    );
    console.log(`[7/7] Scanning ${ashbyCompanies.length} Ashby companies...`);
    for (const company of ashbyCompanies) {
      const jobs = await scrapeAshbyApi(company.name, company.careers_url, keywords, daysBack);
      allJobs.push(...jobs);
      if (jobs.length) console.log(`  ${company.name}: ${jobs.length} jobs`);
    }
    results.ashby = allJobs.filter(j => j.source === 'ashby').length;
    console.log(`  → ${results.ashby} total Ashby jobs`);
  }

  // Deduplicate and save
  let newCount = 0;
  for (const job of allJobs) {
    const id = generateJobId(job.company, job.title, job.url);
    if (!jobExists(id)) {
      insertJob({ ...job, id });
      newCount++;
    }
  }

  insertScanHistory({ jobs_found: allJobs.length, jobs_new: newCount, source: 'all' });

  console.log(`\n✅ Scan complete: ${allJobs.length} found, ${newCount} new`);
  console.log('Sources:', results);

  return { jobs_found: allJobs.length, jobs_new: newCount, sources: results };
}
