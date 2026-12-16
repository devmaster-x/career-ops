/**
 * matcher.js — Score scanned jobs against the candidate's profile + CV
 *
 * Pure JS, no LLM needed. Runs instantly on every job in the DB.
 *
 * Scoring breakdown (100 pts max):
 *   Title match        — 35 pts  (roles from profile.target_roles, see below)
 *   Tech stack match   — 30 pts  (skills from cv.md vs job title/description)
 *   Seniority match    — 20 pts  (senior/staff/lead signals)
 *   Remote match       — 10 pts  (remote-friendly location)
 *   Recency bonus      —  5 pts  (posted within 7 days)
 *
 * How the title is matched against the target roles (primary roles and
 * archetype names from the profile):
 *   1. Each role is split into words. Words of 2+ letters are kept; the words
 *      of, and, the, for, to, in are ignored.
 *   2. Level words (senior, sr, junior, jr, staff, principal, lead, head) are
 *      ignored here. Seniority has its own 20 points.
 *   3. Role nouns (engineer, developer, programmer, architect, manager,
 *      specialist, consultant, analyst) are generic. Engineering counts as
 *      engineer.
 *   4. A word is found in the title only as a whole word, never inside another
 *      word ("data" is not found in "metadata"). A plural "s" is accepted.
 *   5. Full match, 35 pts: every remaining word of one role is in the title.
 *      "Backend Engineer" matches "Senior Backend Engineer"; "Senior Data
 *      Engineer" and "Backend Account Manager" do not match "Senior Backend
 *      Engineer".
 *   6. Partial match, only when there is no full match: count the distinctive
 *      words (not level words, not role nouns) of all roles that are in the
 *      title. Two or more give 20 pts, exactly one gives 10 pts. A title that
 *      shares only role nouns with the roles gets 0 pts.
 *
 * The "## Skills" section of cv.md is read by parseCvSkills(): it runs from
 * the line after the heading to the next "## " heading, or to the end of the
 * file when it is the last section.
 */

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

export const MATCH_SCORE_MAX = 100;

// ── Profile + CV loaders ─────────────────────────────────────────

function loadProfile() {
  const path = join(ROOT, 'config', 'profile.yml');
  if (!existsSync(path)) return {};
  return yaml.load(readFileSync(path, 'utf-8'));
}

// Pure parser for the "## Skills" section of a CV in markdown (a deeper heading
// such as "### Skills" is accepted too).
// The heading may carry more words ("## Skills & Tools"); they are not skills.
// The section ends at the next line starting with "## " or at the end of the text.
export function parseCvSkills(markdown) {
  const md = String(markdown ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

  const skillsMatch = md.match(/^##+[ \t]+Skills\b[^\n]*\n?([\s\S]*?)(?=^##[ \t]|(?![\s\S]))/m);
  if (!skillsMatch) return [];

  const skillsText = skillsMatch[1];
  // Split on commas, newlines, and common separators
  return skillsText
    .split(/[\n,|·•]/)
    .map(s => s.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim().toLowerCase())
    .filter(s => s.length > 1 && !s.startsWith('#'));
}

function loadCvSkills() {
  const path = join(ROOT, 'cv.md');
  if (!existsSync(path)) return [];
  return parseCvSkills(readFileSync(path, 'utf-8'));
}

// ── Keyword sets ─────────────────────────────────────────────────

const SENIORITY_KEYWORDS = [
  'senior', 'sr.', 'sr ', 'staff', 'principal', 'lead', 'head of',
  'tech lead', 'technical lead', 'architect', 'founding engineer',
];

const REMOTE_KEYWORDS = [
  'remote', 'worldwide', 'anywhere', 'distributed', 'work from home',
  'wfh', 'fully remote', 'remote-first', 'remote first',
];

// These must match as whole words — not inside other words.
const NEGATIVE_PATTERNS = [
  { pattern: /\bjunior\b/,          label: 'junior'      },
  { pattern: /\bjr\b/,              label: 'jr'          },
  { pattern: /\binternship\b/,      label: 'internship'  },
  { pattern: /\bentry[\s-]level\b/, label: 'entry-level' },
  { pattern: /\bgraduate\b/,        label: 'graduate'    },
  { pattern: /\btrainee\b/,         label: 'trainee'     },
  // "intern" only as a standalone word — not "internal", "internship" (already above)
  { pattern: /\bintern\b/,          label: 'intern'      },
];

// ── Title / role matching ────────────────────────────────────────

const TITLE_FULL_POINTS = 35;
const TITLE_PARTIAL_POINTS = 20;
const TITLE_SINGLE_POINTS = 10;

const ROLE_STOP_WORDS = new Set(['of', 'and', 'the', 'for', 'to', 'in']);

// Seniority has its own score, so level words never count for the title.
const LEVEL_WORDS = new Set([
  'senior', 'sr', 'junior', 'jr', 'staff', 'principal', 'lead', 'head',
]);

// Generic nouns that many unrelated roles share.
const ROLE_NOUNS = new Set([
  'engineer', 'developer', 'programmer', 'architect',
  'manager', 'specialist', 'consultant', 'analyst',
]);

const WORD_ALIASES = { engineering: 'engineer' };

const WORD_CHARS = '\\p{L}\\p{N}';
const wordPatterns = new Map();

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Words of a role that the title has to match: 2+ characters, no stop words, no level words.
function titleWordsOfRole(role) {
  const words = String(role).toLowerCase()
    .split(/[^\p{L}\p{N}+#.]+/u)
    .map(word => word.replace(/^\.+|\.+$/g, ''))
    .map(word => WORD_ALIASES[word] || word)
    .filter(word => word.length >= 2 && !ROLE_STOP_WORDS.has(word) && !LEVEL_WORDS.has(word));
  return [...new Set(words)];
}

// True when `word` is in `text` as a whole word; a plural "s" is accepted.
// "engineer" also accepts "engineering".
function hasWholeWord(text, word) {
  let pattern = wordPatterns.get(word);
  if (!pattern) {
    const ending = word === 'engineer' ? '(?:ing|s)?' : 's?';
    pattern = new RegExp(`(?<![${WORD_CHARS}])${escapeRegex(word)}${ending}(?![${WORD_CHARS}])`, 'u');
    wordPatterns.set(word, pattern);
  }
  return pattern.test(text);
}

// Score the job title against the target roles. See the file header for the rules.
function scoreTitle(titleLower, targetRoles) {
  const matchedRoles = [];
  const distinctive = new Set();

  for (const role of targetRoles) {
    const words = titleWordsOfRole(role);
    if (words.length === 0) continue;
    if (words.every(word => hasWholeWord(titleLower, word))) matchedRoles.push(role);
    words.filter(word => !ROLE_NOUNS.has(word)).forEach(word => distinctive.add(word));
  }

  if (matchedRoles.length > 0) {
    return { points: TITLE_FULL_POINTS, matched: matchedRoles };
  }

  const found = [...distinctive].filter(word => hasWholeWord(titleLower, word));
  if (found.length >= 2) return { points: TITLE_PARTIAL_POINTS, matched: found };
  if (found.length === 1) return { points: TITLE_SINGLE_POINTS, matched: found };
  return { points: 0, matched: [] };
}

// ── Scorer ───────────────────────────────────────────────────────

export function scoreJob(job, profile, cvSkills) {
  const titleLower = (job.title || '').toLowerCase();
  const locationLower = (job.location || '').toLowerCase();
  const descLower = (job.description || '').toLowerCase();
  const searchText = `${titleLower} ${descLower}`;

  const reasons = [];
  let score = 0;

  // ── Hard disqualifiers ───────────────────────────────────────
  for (const { pattern, label } of NEGATIVE_PATTERNS) {
    if (pattern.test(titleLower)) {
      return { score: 0, reasons: [`Disqualified: ${label}`] };
    }
  }

  // ── 1. Title / role match (35 pts) ───────────────────────────
  const targetRoles = [
    ...(profile.target_roles?.primary || []),
    ...(profile.target_roles?.archetypes?.map(a => a.name) || []),
  ].map(r => r.toLowerCase());

  const { points: titleScore, matched: matchedRoles } = scoreTitle(titleLower, targetRoles);

  score += titleScore;
  if (matchedRoles.length > 0) {
    reasons.push(`Role match: ${[...new Set(matchedRoles)].slice(0, 2).join(', ')}`);
  }

  // ── 2. Tech stack match (30 pts) ────────────────────────────
  // When description is available, match skills against full text.
  // When only title is available, match against title only (worth less per hit).
  const hasDescription = descLower.length > 50;
  const techSearchText = hasDescription ? searchText : titleLower;
  const techMatches = cvSkills.filter(skill =>
    skill.length > 2 && techSearchText.includes(skill)
  );
  const uniqueTech = [...new Set(techMatches)].slice(0, 8);
  // Each tech hit is worth 5pts with description, 3pts title-only (max 30)
  const techScore = Math.min(30, uniqueTech.length * (hasDescription ? 5 : 3));
  score += techScore;

  if (uniqueTech.length > 0) {
    reasons.push(`Tech: ${uniqueTech.slice(0, 4).join(', ')}`);
  }

  // ── 3. Seniority match (20 pts) ─────────────────────────────
  const hasSeniority = SENIORITY_KEYWORDS.some(kw => titleLower.includes(kw));
  if (hasSeniority) {
    score += 20;
    const seniorityWord = SENIORITY_KEYWORDS.find(kw => titleLower.includes(kw));
    reasons.push(`Seniority: ${seniorityWord}`);
  }

  // ── 4. Remote match (10 pts) ─────────────────────────────────
  const isRemote = REMOTE_KEYWORDS.some(kw => locationLower.includes(kw));
  if (isRemote) {
    score += 10;
    reasons.push('Remote friendly');
  }

  // ── 5. Recency bonus (5 pts) ─────────────────────────────────
  if (job.posted_date || job.scanned_at) {
    try {
      const posted = new Date(job.posted_date || job.scanned_at);
      const daysAgo = (Date.now() - posted.getTime()) / (1000 * 60 * 60 * 24);
      if (daysAgo <= 7) {
        score += 5;
        reasons.push(`Posted ${Math.round(daysAgo)}d ago`);
      }
    } catch { /* ignore */ }
  }

  return { score: Math.min(MATCH_SCORE_MAX, Math.round(score)), reasons };
}

// ── Score all jobs (no filter, no limit) ────────────────────────

export function scoreAllJobs(jobs) {
  const profile  = loadProfile();
  const cvSkills = loadCvSkills();

  return jobs.map(job => {
    const { score, reasons } = scoreJob(job, profile, cvSkills);
    return { ...job, match_score: score, match_reasons: reasons };
  }).sort((a, b) => b.match_score - a.match_score);
}

// ── Main export: score all jobs and return sorted matches ────────

export function getBestMatches(jobs, limit = 20) {
  const profile  = loadProfile();
  const cvSkills = loadCvSkills();

  const scored = jobs
    .filter(job => job.status !== 'discarded' && job.status !== 'applied')
    .map(job => {
      const { score, reasons } = scoreJob(job, profile, cvSkills);
      return { ...job, match_score: score, match_reasons: reasons };
    })
    .filter(job => job.match_score >= 30)   // minimum threshold
    .sort((a, b) => b.match_score - a.match_score)
    .slice(0, limit);

  return scored;
}
