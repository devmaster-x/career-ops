/**
 * applier.js — Full automated job application pipeline
 *
 * Pipeline:
 * 0. Skip a stored job whose match score is below min_score_to_apply
 * 0. Scrape JD text from job URL
 * 1. Gemini: Analyze JD (company, role, skills, requirements)
 * 2. Gemini: Tailor cv.md to match JD keywords
 * 3. Generate tailored PDF from tailored cv.md
 * 4. Open application form
 * 5. Fill basic fields (name, email, phone, links)
 * 6. Upload tailored PDF
 * 7. Gemini: Answer ALL custom questions in one batch call
 * 8. Submit (if auto_apply_enabled)
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { insertApplication, updateJobStatus, getAllSettings, getJob } from '../db.js';
import { scoreAllJobs } from './matcher.js';
import { checkMinScoreToApply, MIN_SCORE_TO_APPLY_MAX } from './applyGate.js';
import { analyzeJD, tailorCv, answerAllQuestions, generateCoverLetter, isLLMAvailable } from './llm.js';
import { generateTailoredPdf } from './cvGenerator.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

// Load browser channel from .env
const envPath = join(ROOT, '.env');
if (existsSync(envPath)) {
  readFileSync(envPath, 'utf-8').split('\n').forEach(line => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    const eq = trimmed.indexOf('=');
    if (eq > 0) process.env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  });
}
const BROWSER_CHANNEL = process.env.BROWSER_CHANNEL || 'chrome';

function loadProfile() {
  const path = join(ROOT, 'config', 'profile.yml');
  if (!existsSync(path)) return {};
  return yaml.load(readFileSync(path, 'utf-8'));
}

function loadCv() {
  const path = join(ROOT, 'cv.md');
  if (!existsSync(path)) return '';
  return readFileSync(path, 'utf-8');
}

// ── React-aware fill helpers ─────────────────────────────────────

async function reactFill(page, selector, value) {
  if (!value) return false;
  try {
    const el = await page.$(selector);
    if (!el) return false;
    if (!await el.isVisible().catch(() => false)) return false;
    await el.scrollIntoViewIfNeeded();
    await page.evaluate(({ sel, val }) => {
      const el = document.querySelector(sel);
      if (!el) return;
      const proto = el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, val);
      el.dispatchEvent(new Event('input',  { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur',   { bubbles: true }));
    }, { sel: selector, val: String(value) });
    return true;
  } catch { return false; }
}

async function fillByLabel(page, labelText, value) {
  if (!value) return false;
  try {
    return await page.evaluate(({ text, val }) => {
      const labels = Array.from(document.querySelectorAll('label, [class*="label"], [class*="Label"]'));
      const label = labels.find(l => l.textContent.toLowerCase().includes(text.toLowerCase()));
      if (!label) return false;
      const input = label.control || document.getElementById(label.htmlFor)
        || label.querySelector('input, textarea, select')
        || label.nextElementSibling?.querySelector('input, textarea, select')
        || label.parentElement?.querySelector('input, textarea, select');
      if (!input) return false;
      const tagName = input.tagName;
      const proto = tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype
        : tagName === 'SELECT' ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(input, val);
      input.dispatchEvent(new Event('input',  { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new Event('blur',   { bubbles: true }));
      return true;
    }, { text: labelText, val: String(value) });
  } catch { return false; }
}

// ── Static answer map ────────────────────────────────────────────

function buildStaticAnswers(profile) {
  const c    = profile.candidate || {};
  const comp = profile.compensation || {};
  const loc  = profile.location || {};
  const qa   = profile.application_answers || {};

  return {
    // Identity
    'first name':       c.full_name?.split(' ')[0],
    'last name':        c.full_name?.split(' ').slice(1).join(' '),
    'full name':        c.full_name,
    'name':             c.full_name,
    'email':            c.email,
    'phone':            c.phone,
    'location':         c.location,
    'city':             loc.city,
    'country':          loc.country,
    // Links
    'linkedin':         c.linkedin,
    'github':           c.github,
    'portfolio':        c.portfolio_url,
    'website':          c.portfolio_url,
    'twitter':          c.twitter,
    // Location/auth — yes/no selects
    'north america':    'Yes',
    'united states':    'Yes',
    'us-based':         'Yes',
    'currently located':'Yes',
    'authorized':       'Yes',
    'work authorization':'Yes',
    'legally authorized':'Yes',
    'eligible to work': 'Yes',
    'sponsorship':      'No',
    'require sponsorship':'No',
    'visa':             'No sponsorship needed',
    // Salary
    'salary':           comp.target_range || '$150K-200K',
    'compensation':     comp.target_range || '$150K-200K',
    'expected salary':  comp.target_range || '$150K-200K',
    'desired salary':   comp.target_range || '$150K-200K',
    'minimum salary':   comp.minimum || '$120K',
    // Experience
    'years of experience': qa.years_of_experience || '8',
    'years experience':    qa.years_of_experience || '8',
    'how many years':      qa.years_of_experience || '8',
    // Availability
    'start date':       qa.start_date || 'Immediately',
    'notice period':    qa.notice_period || '2 weeks',
    'when can you start': qa.start_date || 'Immediately',
    // Remote
    'remote':           'Yes',
    'willing to relocate': qa.willing_to_relocate || 'No',
    'relocation':       qa.willing_to_relocate || 'No',
    'work location':    qa.preferred_work_type || 'Remote',
    // Education
    'education':        qa.highest_education || 'Bachelor of Computer Science',
    'degree':           'Bachelor',
    'graduation':       '2018',
    // Diversity
    'gender':           'Prefer not to say',
    'race':             'Prefer not to say',
    'ethnicity':        'Prefer not to say',
    'veteran':          'No',
    'disability':       'No',
    'how did you hear': 'Online job board',
  };
}

// ── Upload CV PDF ────────────────────────────────────────────────

async function uploadCvPdf(page, pdfPath) {
  if (!existsSync(pdfPath)) {
    console.warn(`  No CV PDF at ${pdfPath}`);
    return false;
  }
  try {
    const fileInput = await page.$('input[type="file"]');
    if (fileInput) {
      await fileInput.setInputFiles(pdfPath);
      await page.waitForTimeout(1500);
      console.log('  ✓ CV PDF uploaded');
      return true;
    }
  } catch (err) {
    console.warn('  CV upload failed:', err.message);
  }
  return false;
}

// ── Redirect / login detection ───────────────────────────────────

function detectRedirect(originalUrl, currentUrl, pageTitle) {
  const loginSignals = [
    'sign in', 'log in', 'login', 'signin', 'create account',
    'register', 'authenticate', 'access denied', 'please log in',
  ];
  const titleLower = (pageTitle || '').toLowerCase();
  const urlLower   = currentUrl.toLowerCase();

  const needsLogin = loginSignals.some(s => titleLower.includes(s) || urlLower.includes(s));
  const redirected = currentUrl !== originalUrl &&
    !currentUrl.includes(new URL(originalUrl).hostname);

  return { needsLogin, redirected };
}

// ── RemoteYeah passthrough resolver ─────────────────────────────
// RemoteYeah is a job board — each listing has an "Apply now" button
// that links to the company's own ATS (Greenhouse, Lever, Ashby, etc.).
// We scrape that external URL and hand it off to the normal pipeline.

function isRemoteYeahUrl(url) {
  return url.includes('remoteyeah.com/jobs/');
}

async function resolveRemoteYeahApplyUrl(jobPageUrl, playwright) {
  console.log('  [RemoteYeah] Resolving external apply URL from job page...');
  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    // Block images/fonts/ads to speed up load
    await page.route('**/*.{png,jpg,jpeg,gif,webp,svg,woff,woff2,ttf}', r => r.abort());
    await page.goto(jobPageUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2000);

    // RemoteYeah job pages have two external links near the title:
    //   1. Company homepage link (logo/name) — e.g. https://company.com/?utm_source=remoteyeah.com
    //   2. Apply now button — links to the actual ATS application form
    //
    // The apply button is distinguishable because it points to an ATS domain
    // (greenhouse.io, lever.co, ashbyhq.com, workday.com, etc.) or a /jobs/ /careers/ path.
    // The company homepage link goes to the root domain with no path.

    const applyUrl = await page.evaluate(() => {
      const ATS_PATTERNS = [
        'greenhouse.io', 'boards.greenhouse', 'lever.co', 'ashbyhq.com',
        'workday.com', 'smartrecruiters.com', 'workable.com', 'jobvite.com',
        'icims.com', 'taleo.net', 'brassring.com', 'successfactors.com',
        'bamboohr.com', 'recruitee.com', 'personio.com', 'teamtailor.com',
        'pinpointhq.com', 'dover.com', 'rippling.com', 'apply.',
        '/jobs/', '/careers/', '/job/', '/apply', 'job-boards.',
      ];

      const SOCIAL_PATTERNS = [
        'x.com/intent', 'twitter.com/intent', 'bsky.app', 'linkedin.com/sharing',
        'facebook.com/sharer', 'reddit.com/submit', 'whatsapp', 'mastodon.social',
        'news.ycombinator.com/submitlink',
      ];

      const SKIP_PATTERNS = [
        'remoteyeah.com', ...SOCIAL_PATTERNS,
      ];

      const anchors = Array.from(document.querySelectorAll('a[href]'));

      // Strategy 1: anchor whose text contains "apply" (case-insensitive, tolerates images inside)
      const byText = anchors.find(a => {
        // Use innerText to get visible text only, stripping image alt text
        const text = (a.innerText || a.textContent || '').trim().toLowerCase();
        return text === 'apply now' || text === 'apply' ||
               text.startsWith('apply now') || text.startsWith('apply ');
      });
      if (byText && byText.href && !byText.href.includes('remoteyeah.com')) {
        return byText.href;
      }

      // Strategy 2: external link pointing to a known ATS domain or /jobs/ /careers/ path
      const byAts = anchors.find(a => {
        if (!a.href || SKIP_PATTERNS.some(p => a.href.includes(p))) return false;
        return ATS_PATTERNS.some(p => a.href.includes(p));
      });
      if (byAts) return byAts.href;

      // Strategy 3: external link with utm_source=remoteyeah that has a non-trivial path
      const byUtmPath = anchors.find(a => {
        if (!a.href.includes('utm_source=remoteyeah')) return false;
        if (a.href.includes('remoteyeah.com')) return false;
        try {
          const u = new URL(a.href);
          return u.pathname.length > 1;
        } catch { return false; }
      });
      if (byUtmPath) return byUtmPath.href;

      // Strategy 4: any external link with utm_source=remoteyeah (including root domain)
      // This is the company homepage — better than nothing, pipeline will handle it
      const byUtmAny = anchors.find(a => {
        if (!a.href.includes('utm_source=remoteyeah')) return false;
        if (a.href.includes('remoteyeah.com')) return false;
        return a.href.startsWith('http');
      });
      if (byUtmAny) return byUtmAny.href;

      return null;
    });

    if (applyUrl) {
      console.log(`  [RemoteYeah] Resolved apply URL: ${applyUrl}`);
      // Warn if we only got a company homepage (root path) — no ATS detected
      try {
        const u = new URL(applyUrl);
        if (u.pathname === '/' || u.pathname === '') {
          console.warn(`  [RemoteYeah] Warning: resolved URL is a company homepage, not a direct ATS link: ${applyUrl}`);
        }
      } catch { /* ignore */ }
      return applyUrl;
    }
    throw new Error('Could not find external apply URL on RemoteYeah job page');
  } finally {
    await browser.close();
  }
}

// ── Form type detection ──────────────────────────────────────────

function detectFormType(url) {
  if (url.includes('greenhouse.io') || url.includes('boards.greenhouse')) return 'greenhouse';
  if (url.includes('lever.co')) return 'lever';
  if (url.includes('ashbyhq.com')) return 'ashby';
  if (url.includes('workday.com')) return 'workday';
  if (url.includes('smartrecruiters.com')) return 'smartrecruiters';
  if (url.includes('workable.com')) return 'workable';
  return 'generic';
}

// ── Fill basic identity fields ───────────────────────────────────

async function fillBasicFields(page, formType, c) {
  const firstName = c.full_name?.split(' ')[0] || '';
  const lastName  = c.full_name?.split(' ').slice(1).join(' ') || '';

  if (formType === 'greenhouse') {
    await page.waitForSelector('#first_name, #email', { timeout: 10000 }).catch(() => {});
    await reactFill(page, '#first_name', firstName);
    await reactFill(page, '#last_name', lastName);
    await reactFill(page, '#email', c.email);
    await reactFill(page, '#phone', c.phone);
    await reactFill(page, 'input[name="job_application[location]"]', c.location);
  } else if (formType === 'lever') {
    await page.waitForSelector('input[name="name"]', { timeout: 10000 }).catch(() => {});
    await reactFill(page, 'input[name="name"]', c.full_name);
    await reactFill(page, 'input[name="email"]', c.email);
    await reactFill(page, 'input[name="phone"]', c.phone);
    await reactFill(page, 'input[name="urls[LinkedIn]"]', c.linkedin);
    await reactFill(page, 'input[name="urls[Portfolio]"]', c.portfolio_url);
    await reactFill(page, 'input[name="urls[GitHub]"]', c.github);
  } else if (formType === 'ashby') {
    // Ashby uses a React SPA with random input IDs (e.g. _applicationFormField_xyz).
    // Fields are identified by their visible label text, not by name/id attributes.
    // Label association uses aria-labelledby or a wrapping div pattern, not htmlFor.
    await page.waitForSelector('input, textarea', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(2000);

    // Ashby-specific label-aware filler: walks the DOM to find label → input pairs
    const ashbyFill = async (labelText, value) => {
      if (!value) return false;
      return await page.evaluate(({ text, val }) => {
        // Find all visible text nodes that match the label
        const allEls = Array.from(document.querySelectorAll('label, [class*="label"], [class*="Label"], span, div, p'));
        const labelEl = allEls.find(el => {
          const t = el.textContent.trim().toLowerCase();
          // Strip asterisk (required marker) before comparing
          const clean = t.replace(/\s*\*\s*$/, '').trim();
          return clean === text.toLowerCase() || clean.startsWith(text.toLowerCase());
        });
        if (!labelEl) return false;

        // Walk up to find a container that holds an input/textarea
        let container = labelEl;
        for (let i = 0; i < 5; i++) {
          const input = container.querySelector('input:not([type="hidden"]):not([type="file"]), textarea');
          if (input) {
            const proto = input.tagName === 'TEXTAREA'
              ? window.HTMLTextAreaElement.prototype
              : window.HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(input, val);
            input.dispatchEvent(new Event('input',  { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            input.dispatchEvent(new Event('blur',   { bubbles: true }));
            return true;
          }
          // Also try aria-labelledby: find input whose aria-labelledby points to this element
          if (labelEl.id) {
            const byAria = document.querySelector(`[aria-labelledby="${labelEl.id}"] input, [aria-labelledby="${labelEl.id}"]`);
            if (byAria && (byAria.tagName === 'INPUT' || byAria.tagName === 'TEXTAREA')) {
              const proto = byAria.tagName === 'TEXTAREA'
                ? window.HTMLTextAreaElement.prototype
                : window.HTMLInputElement.prototype;
              const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
              if (setter) setter.call(byAria, val);
              byAria.dispatchEvent(new Event('input',  { bubbles: true }));
              byAria.dispatchEvent(new Event('change', { bubbles: true }));
              byAria.dispatchEvent(new Event('blur',   { bubbles: true }));
              return true;
            }
          }
          container = container.parentElement;
          if (!container) break;
        }
        return false;
      }, { text: labelText, val: String(value) });
    };

    // Ashby commonly uses a single "Name" field (not split first/last)
    const filledName = await ashbyFill('name', c.full_name);
    if (!filledName) {
      // Some Ashby forms do split first/last
      await ashbyFill('first name', firstName);
      await ashbyFill('last name', lastName);
    }
    await ashbyFill('email', c.email);
    await ashbyFill('phone', c.phone);
    await ashbyFill('linkedin', c.linkedin);
    await ashbyFill('linkedin url', c.linkedin);
    await ashbyFill('github', c.github);
    await ashbyFill('website', c.portfolio_url);
    await ashbyFill('portfolio', c.portfolio_url);
    await ashbyFill('location', c.location);
  } else {
    await page.waitForTimeout(2000);
    await fillByLabel(page, 'first name', firstName) || await fillByLabel(page, 'name', c.full_name);
    await fillByLabel(page, 'last name', lastName);
    await fillByLabel(page, 'email', c.email);
    await fillByLabel(page, 'phone', c.phone);
  }

  // Social links — common across all platforms
  await fillByLabel(page, 'linkedin', c.linkedin);
  await fillByLabel(page, 'github', c.github);
  await fillByLabel(page, 'portfolio', c.portfolio_url);
  await fillByLabel(page, 'website', c.portfolio_url);
  await fillByLabel(page, 'location', c.location);
}

// ── Fill additional/custom questions ────────────────────────────

async function fillAdditionalQuestions(page, staticAnswers, llmAnswers) {
  const filled = [];

  const fields = await page.evaluate(() => {
    const results = [];
    const inputs = Array.from(document.querySelectorAll(
      'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]), textarea, select'
    ));
    for (const input of inputs) {
      if (!input.offsetParent) continue;
      const id = input.id || input.name || '';
      let labelText = '';
      if (id) {
        const lbl = document.querySelector(`label[for="${id}"]`);
        if (lbl) labelText = lbl.textContent.trim();
      }
      if (!labelText) {
        let el = input.parentElement;
        for (let i = 0; i < 4; i++) {
          if (!el) break;
          const lbl = el.querySelector('label') || (el.tagName === 'LABEL' ? el : null);
          if (lbl) { labelText = lbl.textContent.trim(); break; }
          el = el.parentElement;
        }
      }
      if (!labelText) labelText = input.placeholder || '';
      results.push({
        id, type: input.type || input.tagName.toLowerCase(),
        labelText: labelText.toLowerCase().trim(),
        tagName: input.tagName,
        hasValue: (input.value || '').length > 0,
        options: input.tagName === 'SELECT'
          ? Array.from(input.options).map(o => ({ value: o.value, text: o.text }))
          : [],
      });
    }
    return results;
  });

  for (const field of fields) {
    if (field.hasValue) continue;
    const label = field.labelText;
    if (!label || label.length < 2) continue;

    // Find answer: static map first, then LLM answers
    let answer = null;
    for (const [key, val] of Object.entries(staticAnswers)) {
      if (label.includes(key.toLowerCase())) { answer = val; break; }
    }
    if (!answer) {
      // Check LLM answers (match by substring)
      for (const [q, a] of Object.entries(llmAnswers)) {
        if (label.includes(q.toLowerCase().slice(0, 30)) || q.toLowerCase().includes(label.slice(0, 30))) {
          answer = a; break;
        }
      }
    }
    if (!answer) continue;

    // Fill by field type
    if (field.tagName === 'SELECT') {
      const matched = await page.evaluate(({ fid, ans }) => {
        const sel = document.getElementById(fid) || document.querySelector(`select[name="${fid}"]`);
        if (!sel) return false;
        const opt = Array.from(sel.options).find(o =>
          o.text.toLowerCase().includes(ans.toLowerCase()) ||
          ans.toLowerCase().includes(o.text.toLowerCase().trim()) ||
          o.value.toLowerCase() === ans.toLowerCase()
        );
        if (opt) { sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); return true; }
        if (/^yes$/i.test(ans)) {
          const y = Array.from(sel.options).find(o => /^yes$/i.test(o.text.trim()));
          if (y) { sel.value = y.value; sel.dispatchEvent(new Event('change', { bubbles: true })); return true; }
        }
        if (/^no$/i.test(ans)) {
          const n = Array.from(sel.options).find(o => /^no$/i.test(o.text.trim()));
          if (n) { sel.value = n.value; sel.dispatchEvent(new Event('change', { bubbles: true })); return true; }
        }
        return false;
      }, { fid: field.id, ans: String(answer) });
      if (matched) { filled.push({ label, answer: String(answer) }); console.log(`  ✓ Select "${label.slice(0,40)}" → "${answer}"`); }

    } else if (field.type === 'radio' || field.type === 'checkbox') {
      await page.evaluate(({ ans }) => {
        const inputs = Array.from(document.querySelectorAll('input[type="radio"], input[type="checkbox"]'));
        for (const r of inputs) {
          const lbl = document.querySelector(`label[for="${r.id}"]`);
          const text = (lbl?.textContent || r.value || '').toLowerCase().trim();
          if (text === ans.toLowerCase() || text.startsWith(ans.toLowerCase())) { r.click(); break; }
        }
      }, { ans: String(answer) });
      filled.push({ label, answer: String(answer) });

    } else {
      const selector = field.id ? `#${field.id}` : null;
      const ok = selector
        ? await reactFill(page, selector, answer)
        : await fillByLabel(page, label, answer);
      if (ok) {
        filled.push({ label, answer: String(answer).slice(0, 80) });
        console.log(`  ✓ "${label.slice(0,40)}" → "${String(answer).slice(0,50)}"`);
      }
    }
  }

  return filled;
}

// ── Main entry ───────────────────────────────────────────────────

export async function applyToJob(jobId, jobUrl) {
  const settings   = getAllSettings();
  const profile    = loadProfile();
  const cvOriginal = loadCv();
  const c          = profile.candidate || {};
  const autoSubmit = !!settings.auto_apply_enabled;

  // ── Minimum score gate: min_score_to_apply (0–5) against the match score (0–100)
  const storedJob = jobId && jobId !== 'manual' ? getJob(jobId) : null;
  if (storedJob) {
    const matchScore = scoreAllJobs([storedJob])[0].match_score;
    const gate = checkMinScoreToApply(matchScore, settings);
    const threshold = `min_score_to_apply ${gate.minScoreToApply}/${MIN_SCORE_TO_APPLY_MAX} (needs ${gate.requiredMatchScore}/100)`;
    if (!gate.eligible) {
      console.log(`[apply] Skipped ${storedJob.company} — ${storedJob.title}: match score ${gate.matchScore} is below ${threshold}`);
      return {
        success: false,
        skipped: true,
        reason: 'below_min_score_to_apply',
        matchScore: gate.matchScore,
        minScoreToApply: gate.minScoreToApply,
        requiredMatchScore: gate.requiredMatchScore,
        message: `Skipped: match score ${gate.matchScore} is below ${threshold}. Lower min_score_to_apply in Settings to apply to this job.`,
      };
    }
    console.log(`[apply] Match score ${gate.matchScore} meets ${threshold}`);
  } else {
    console.log('[apply] No stored job for this request; min_score_to_apply is not checked for a pasted URL');
  }

  const useLLM     = await isLLMAvailable();

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new Error('Playwright not installed. Run: npx playwright install chromium');
  }

  // ── RemoteYeah passthrough: resolve the real external apply URL ──
  if (isRemoteYeahUrl(jobUrl)) {
    console.log('\n[RemoteYeah] Detected RemoteYeah job page — resolving external apply URL...');
    try {
      jobUrl = await resolveRemoteYeahApplyUrl(jobUrl, playwright);
      console.log(`[RemoteYeah] Continuing with resolved URL: ${jobUrl}\n`);
    } catch (err) {
      console.warn(`[RemoteYeah] Could not resolve apply URL: ${err.message}`);
      console.log('[RemoteYeah] Opening job page in browser for manual apply...');
      // Open the RemoteYeah job page directly so the user can click Apply themselves
      const browser = await playwright.chromium.launch({ headless: false, slowMo: 30, channel: 'chrome' })
        .catch(() => playwright.chromium.launch({ headless: false, slowMo: 30 }));
      const page = await browser.newPage();
      await page.goto(jobUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      return {
        success: false,
        needsManual: true,
        browser_open: true,
        message: `Could not auto-detect the apply link. Browser opened at: ${jobUrl} — click "Apply now" to proceed.`,
      };
    }
  }

  // ── Step 0: Pre-flight — scrape JD and prepare tailored CV ──────
  let jdAnalysis = {
    company: 'the company', role: 'Software Engineer',
    mission: '', tech_stack: [], key_requirements: [],
    nice_to_have: [], why_interesting: ''
  };
  let tailoredCvMarkdown = cvOriginal;
  let tailoredPdfPath = join(ROOT, 'output', 'cv.pdf');

  if (useLLM) {
    console.log('\n[Pre-flight] Fetching JD for analysis...');
    try {
      // Fetch JD text — use chromium headless (no login needed for JD page)
      const headlessBrowser = await playwright.chromium.launch({ headless: true });
      const headlessPage = await headlessBrowser.newPage();
      await headlessPage.goto(jobUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await headlessPage.waitForTimeout(2000);
      const jdText = await headlessPage.evaluate(() => document.body.innerText);
      await headlessBrowser.close();

      console.log('[1/3] Analyzing JD with LLM...');
      jdAnalysis = await analyzeJD(jdText, jobUrl);
      console.log(`  Company: ${jdAnalysis.company} | Role: ${jdAnalysis.role}`);
      console.log(`  Tech stack: ${jdAnalysis.tech_stack.slice(0, 5).join(', ')}`);

      console.log('[2/3] Tailoring CV to match JD...');
      tailoredCvMarkdown = await tailorCv(cvOriginal, jdAnalysis, profile);

      console.log('[3/3] Generating tailored PDF...');
      const outputDir = join(ROOT, 'output');
      if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
      const slug = jdAnalysis.company.toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 20);
      tailoredPdfPath = join(outputDir, `cv-${slug}-${Date.now()}.pdf`);
      await generateTailoredPdf(tailoredCvMarkdown, tailoredPdfPath);
      console.log('  Pre-flight complete.\n');
    } catch (err) {
      console.warn('[Pre-flight] Failed, using original CV:', err.message);
      tailoredPdfPath = join(ROOT, 'output', 'cv.pdf');
    }
  }

  // ── Open application form — use Chrome with saved profile/logins ─
  const chromeUserDataDir = process.env.CHROME_USER_DATA_DIR
    || `C:\\Users\\${process.env.USERNAME || 'WW'}\\AppData\\Local\\Google\\Chrome\\User Data`;

  let context;
  let browserRef;

  try {
    context = await playwright.chromium.launchPersistentContext(chromeUserDataDir, {
      headless: false,
      slowMo: 30,
      channel: 'chrome',
      args: ['--no-first-run', '--no-default-browser-check'],
    });
    browserRef = context;
    console.log('  Using Chrome with saved profile (logins preserved)');
  } catch (err) {
    // Chrome profile locked (Chrome already running) — open Chrome without persistent profile
    console.warn(`  Chrome profile locked (close Chrome first for saved logins)`);
    try {
      const browser = await playwright.chromium.launch({
        headless: false, slowMo: 30, channel: 'chrome',
      });
      context = await browser.newContext();
      browserRef = browser;
      console.log('  Using Chrome (no saved profile — close Chrome first next time)');
    } catch {
      // Final fallback: Chromium
      const browser = await playwright.chromium.launch({ headless: false, slowMo: 30 });
      context = await browser.newContext();
      browserRef = browser;
      console.log('  Using Chromium (fallback)');
    }
  }

  const page = await context.newPage();

  try {
    console.log(`Opening application form: ${jobUrl}`);
    await page.goto(jobUrl, { waitUntil: 'networkidle', timeout: 45000 });
    await page.waitForTimeout(2000);

    // ── Detect redirect / login wall ──────────────────────────────
    const currentUrl = page.url();
    const redirectInfo = detectRedirect(jobUrl, currentUrl, await page.title());
    if (redirectInfo.needsLogin) {
      await browserRef.close();
      return {
        success: false,
        needsLogin: true,
        redirectUrl: currentUrl,
        message: `This job requires login at: ${currentUrl}. Please apply manually.`,
      };
    }
    const formType = detectFormType(page.url());
    console.log(`Form type: ${formType}`);

    // ── Step 1: Fill basic fields ──────────────────────────────────
    console.log('\nStep 1: Filling basic fields...');
    await fillBasicFields(page, formType, c);
    await page.waitForTimeout(800);

    // ── Step 2: Upload tailored CV PDF ─────────────────────────────
    console.log('Step 2: Uploading tailored CV PDF...');
    await uploadCvPdf(page, tailoredPdfPath);
    await page.waitForTimeout(800);

    // ── Step 3: Collect all unfilled fields for LLM ────────────────
    console.log('Step 3: Answering additional questions...');
    const staticAnswers = buildStaticAnswers(profile);

    let llmAnswers = {};
    if (useLLM) {
      // Collect all textarea/essay fields that need LLM answers
      const essayFields = await page.evaluate(() => {
        const results = [];
        document.querySelectorAll('textarea').forEach(ta => {
          if (!ta.offsetParent || ta.value) return;
          let labelText = '';
          const id = ta.id || ta.name;
          if (id) {
            const lbl = document.querySelector(`label[for="${id}"]`);
            if (lbl) labelText = lbl.textContent.trim();
          }
          if (!labelText) {
            let el = ta.parentElement;
            for (let i = 0; i < 4; i++) {
              if (!el) break;
              const lbl = el.querySelector('label') || (el.tagName === 'LABEL' ? el : null);
              if (lbl) { labelText = lbl.textContent.trim(); break; }
              el = el.parentElement;
            }
          }
          if (labelText && labelText.length > 3) results.push(labelText);
        });
        return results;
      });

      // Also check for long text inputs that look like custom questions
      const customInputs = await page.evaluate(() => {
        const results = [];
        document.querySelectorAll('input[type="text"]').forEach(inp => {
          if (!inp.offsetParent || inp.value) return;
          const id = inp.id || inp.name;
          let labelText = '';
          if (id) {
            const lbl = document.querySelector(`label[for="${id}"]`);
            if (lbl) labelText = lbl.textContent.trim();
          }
          // Only include if it looks like a custom question (long label)
          if (labelText && labelText.length > 25) results.push(labelText);
        });
        return results;
      });

      const allQuestions = [...new Set([...essayFields, ...customInputs])];

      if (allQuestions.length > 0) {
        console.log(`  Sending ${allQuestions.length} questions to LLM...`);
        llmAnswers = await answerAllQuestions(allQuestions, jdAnalysis, profile, tailoredCvMarkdown);
      }

      // Generate cover letter if there's a cover letter field
      const hasCoverLetter = essayFields.some(f => f.toLowerCase().includes('cover letter'));
      if (hasCoverLetter) {
        console.log('  Generating tailored cover letter...');
        const cl = await generateCoverLetter(jdAnalysis, profile, tailoredCvMarkdown);
        llmAnswers['cover letter'] = cl;
      }
    }

    const additionalFilled = await fillAdditionalQuestions(page, staticAnswers, llmAnswers);
    console.log(`  ${additionalFilled.length} additional fields filled`);
    await page.waitForTimeout(800);

    // ── Collect unanswered fields for manual review ────────────────
    const unanswered = await page.evaluate(() => {
      const results = [];
      document.querySelectorAll(
        'input:not([type="hidden"]):not([type="file"]):not([type="submit"]):not([type="button"]), textarea'
      ).forEach(input => {
        if (!input.offsetParent || input.value) return;
        const id = input.id || input.name;
        let labelText = '';
        if (id) {
          const lbl = document.querySelector(`label[for="${id}"]`);
          if (lbl) labelText = lbl.textContent.trim();
        }
        if (!labelText) {
          let el = input.parentElement;
          for (let i = 0; i < 4; i++) {
            if (!el) break;
            const lbl = el.querySelector('label') || (el.tagName === 'LABEL' ? el : null);
            if (lbl) { labelText = lbl.textContent.trim(); break; }
            el = el.parentElement;
          }
        }
        if (labelText && labelText.length > 2) {
          results.push({ id, label: labelText, type: input.type || input.tagName.toLowerCase() });
        }
      });
      return results;
    });

    if (unanswered.length > 0) {
      console.log(`  ⚠️  ${unanswered.length} fields still need manual input`);
    }

    // ── Step 4: Submit ─────────────────────────────────────────────
    if (autoSubmit) {
      console.log('\nStep 4: Auto-submitting...');
      await page.waitForTimeout(1500);
      const submitBtn = await page.$(
        'button[type="submit"]:visible, input[type="submit"]:visible, ' +
        'button:has-text("Submit Application"), button:has-text("Submit"), ' +
        'button:has-text("Apply Now"), button:has-text("Apply")'
      );
      if (submitBtn) {
        await submitBtn.scrollIntoViewIfNeeded();
        await submitBtn.click();
        await page.waitForTimeout(4000);
        console.log('Submitted!');
      } else {
        console.warn('Submit button not found — leaving browser open for manual submit');
      }
      await browserRef.close();
    }

    insertApplication({
      job_id: jobId,
      status: autoSubmit ? 'submitted' : 'filled',
      form_data: {
        company: jdAnalysis.company,
        role: jdAnalysis.role,
        cv_tailored: useLLM,
        additional_answered: additionalFilled.length,
      },
    });
    if (jobId && jobId !== 'manual') updateJobStatus(jobId, 'applied');

    return {
      success: true,
      formType,
      company: jdAnalysis.company,
      role: jdAnalysis.role,
      cvTailored: useLLM,
      fieldsAnswered: additionalFilled.length,
      unansweredFields: unanswered,
      message: autoSubmit
        ? `Application submitted to ${jdAnalysis.company}. CV tailored: ${useLLM ? 'Yes' : 'No'}. ${additionalFilled.length} questions answered.`
        : `Form filled for ${jdAnalysis.company} — ${jdAnalysis.role}. CV tailored: ${useLLM ? 'Yes' : 'No'}. ${additionalFilled.length} answered${unanswered.length ? `, ${unanswered.length} need manual input` : ''}. Review in browser and submit.`,
      browser_open: !autoSubmit,
    };

  } catch (err) {
    console.error('Apply error:', err.message);
    insertApplication({ job_id: jobId, status: 'failed', error: err.message });
    try { await browserRef.close(); } catch {}
    throw err;
  }
}
