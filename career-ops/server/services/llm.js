/**
 * llm.js — LLM integration supporting Ollama (local) and Gemini (cloud)
 *
 * Priority:
 * 1. Ollama (local, free, no API key) — preferred
 * 2. Gemini (cloud, free tier) — fallback if Ollama not running
 */

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import nodeFetch from 'node-fetch';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

// Load .env
const envPath = join(ROOT, '.env');
if (existsSync(envPath)) {
  const envContent = readFileSync(envPath, 'utf-8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx < 0) continue;
    process.env[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
  }
}

const OLLAMA_URL            = process.env.OLLAMA_URL            || 'http://localhost:11434';
const OLLAMA_MODEL          = process.env.OLLAMA_MODEL          || 'llama3.1:8b';
const OLLAMA_FALLBACK_MODEL = process.env.OLLAMA_FALLBACK_MODEL || 'llama3.1:8b';
const GEMINI_KEY            = process.env.GEMINI_API_KEY;
const GEMINI_MODEL          = process.env.GEMINI_MODEL          || 'gemini-1.5-flash';

const MODEL_PREFERENCE = ['llama3.1:8b', 'qwen3.5:27b', 'qwen2.5:27b', 'qwen2.5:7b', 'llama3.2:3b', 'mistral:7b'];

let _resolvedModel = null; // cached after first discovery

let _ollamaAvailable = null;
let _genAI = null;

// ── Provider detection ───────────────────────────────────────────

async function checkOllama() {
  if (_ollamaAvailable !== null) return _ollamaAvailable;
  try {
    const res = await nodeFetch(`${OLLAMA_URL}/`, { timeout: 3000 });
    _ollamaAvailable = res.ok || res.status === 404;
  } catch {
    _ollamaAvailable = false;
  }
  return _ollamaAvailable;
}

// Discover the best available model from Ollama
async function resolveOllamaModel() {
  if (_resolvedModel) return _resolvedModel;
  try {
    const res = await nodeFetch(`${OLLAMA_URL}/api/tags`, { timeout: 5000 });
    if (res.ok) {
      const data = await res.json();
      const available = (data.models || []).map(m => m.name);
      if (available.length > 0) {
        // Check if configured model is available
        if (available.includes(OLLAMA_MODEL)) {
          _resolvedModel = OLLAMA_MODEL;
          return _resolvedModel;
        }
        // Find best from preference list
        for (const pref of MODEL_PREFERENCE) {
          const match = available.find(a => a === pref || a.startsWith(pref.split(':')[0] + ':'));
          if (match) { _resolvedModel = match; return _resolvedModel; }
        }
        // Use first available
        _resolvedModel = available[0];
        return _resolvedModel;
      }
    }
  } catch {}
  // Fallback to configured model
  _resolvedModel = OLLAMA_MODEL;
  return _resolvedModel;
}

export async function getProvider() {
  if (await checkOllama()) return 'ollama';
  if (GEMINI_KEY && GEMINI_KEY !== 'your_gemini_api_key_here') return 'gemini';
  return null;
}

export async function isLLMAvailable() {
  return (await getProvider()) !== null;
}

// ── Ask function — tries Ollama first, falls back to Gemini ──────

async function ask(prompt) {
  _ollamaAvailable = null; // recheck each time
  const provider = await getProvider();

  if (provider === 'ollama') {
    try {
      return await askOllama(prompt);
    } catch (err) {
      // If model not found, fall back to Gemini
      if (err.message.includes('OLLAMA_MODEL_NOT_FOUND') || err.message.includes('not found')) {
        console.warn('  Ollama model not found, falling back to Gemini...');
        if (GEMINI_KEY && GEMINI_KEY !== 'your_gemini_api_key_here') {
          return await askGemini(prompt);
        }
      }
      throw err;
    }
  } else if (provider === 'gemini') {
    return askGemini(prompt);
  } else {
    throw new Error('No LLM available. Start Ollama or set GEMINI_API_KEY in .env');
  }
}

async function askOllama(prompt) {
  const model = await resolveOllamaModel();
  console.log(`  Ollama using: ${model}`);
  // Estimate tokens needed: ~1 token per 4 chars of prompt + generous output budget
  const promptTokens = Math.ceil(prompt.length / 4);
  const numPredict = Math.min(8192, Math.max(4096, promptTokens));
  const res = await nodeFetch(`${OLLAMA_URL}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt,
      stream: false,
      options: { temperature: 0.3, num_predict: numPredict },
    }),
    timeout: 300000,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`OLLAMA_MODEL_NOT_FOUND: ${body.slice(0, 100)}`);
  }
  const data = await res.json();
  return data.response?.trim() || '';
}

async function askGemini(prompt) {
  if (!_genAI) {
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    _genAI = new GoogleGenerativeAI(GEMINI_KEY);
  }
  const model = _genAI.getGenerativeModel({ model: GEMINI_MODEL });
  const result = await model.generateContent(prompt);
  return result.response.text().trim();
}

function parseJson(raw) {
  // Strip markdown code fences if present
  const cleaned = raw.replace(/```json\n?|\n?```/g, '').trim();
  // Find first { or [ and last } or ]
  const start = cleaned.search(/[{[]/);
  const end   = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
  if (start === -1 || end === -1) throw new Error('No JSON found in response');
  return JSON.parse(cleaned.slice(start, end + 1));
}

// ── 1. Analyze JD ────────────────────────────────────────────────

export async function analyzeJD(jdText, urlHint = '') {
  const companyGuess = urlHint.match(/\/([^/?#]+)\/?(?:\?|#|$)/)?.[1] || 'the company';

  const prompt = `Analyze this job description. Return ONLY valid JSON, no explanation.

Job Description:
${jdText.slice(0, 4000)}

JSON format:
{
  "company": "company name from JD",
  "role": "exact job title",
  "mission": "1-2 sentences what company does",
  "tech_stack": ["specific technologies mentioned"],
  "key_requirements": ["top 5 must-have requirements"],
  "nice_to_have": ["nice-to-have skills"],
  "seniority": "junior/mid/senior/staff",
  "why_interesting": "what makes this role compelling"
}`;

  try {
    return parseJson(await ask(prompt));
  } catch (err) {
    console.warn('JD analysis failed:', err.message);
    return {
      company: companyGuess, role: 'Software Engineer',
      mission: '', tech_stack: [], key_requirements: [],
      nice_to_have: [], seniority: 'senior', why_interesting: ''
    };
  }
}

// ── Merge helper: take tailored summary, keep original body ──────
// When the LLM truncates bullets/jobs, we still want the tailored
// Professional Summary while preserving every original bullet point.
function mergeTailoredSummary(original, tailored) {
  // Extract the tailored Professional Summary section
  const summaryMatch = tailored.match(/## Professional Summary\s*([\s\S]*?)(?=\n## |\n---)/);
  if (!summaryMatch) return original; // can't extract, use original

  const tailoredSummary = summaryMatch[0];

  // Replace just the summary section in the original
  const merged = original.replace(
    /## Professional Summary\s*[\s\S]*?(?=\n## |\n---)/,
    tailoredSummary
  );
  return merged;
}

// ── 2. Tailor CV ─────────────────────────────────────────────────

export async function tailorCv(cvMarkdown, jdAnalysis, profile) {
  const origJobs    = (cvMarkdown.match(/^### /gm) || []).length;
  const origBullets = (cvMarkdown.match(/^- /gm) || []).length;

  const prompt = `Tailor this CV for a ${jdAnalysis.role} role at ${jdAnalysis.company}.

Required skills: ${jdAnalysis.key_requirements.join(', ')}
Tech stack: ${jdAnalysis.tech_stack.join(', ')}

ORIGINAL CV:
${cvMarkdown}

STRICT RULES — violating any of these makes the output unusable:
1. KEEP EVERY SINGLE bullet point (lines starting with "- "). Do NOT remove, merge, or summarise any bullet.
2. KEEP EVERY work experience entry (lines starting with "### "). Do NOT remove or merge any job.
3. Only REORDER bullets within a job section to put the most JD-relevant ones first.
4. You MAY rephrase a bullet to naturally include a JD keyword — but only if the meaning stays true.
5. Update the Professional Summary paragraph only — keep everything else structurally identical.
6. Output must contain exactly ${origJobs} "### " headings and at least ${origBullets} "- " bullet lines.
7. Return the COMPLETE CV in markdown. Do not truncate, summarise, or add "[continued]" markers.

Return ONLY the tailored CV markdown, nothing else.`;

  try {
    const tailored = await ask(prompt);

    // Validate: must have same number of jobs and at least as many bullets
    const tailoredJobs    = (tailored.match(/^### /gm) || []).length;
    const tailoredBullets = (tailored.match(/^- /gm) || []).length;

    if (tailoredJobs < origJobs) {
      console.warn(`  CV tailoring dropped jobs (${tailoredJobs}/${origJobs}) — merging tailored summary with original body`);
      return mergeTailoredSummary(cvMarkdown, tailored);
    }
    if (tailoredBullets < origBullets) {
      console.warn(`  CV tailoring dropped bullets (${tailoredBullets}/${origBullets}) — merging tailored summary with original body`);
      return mergeTailoredSummary(cvMarkdown, tailored);
    }

    return tailored;
  } catch (err) {
    console.warn('CV tailoring failed:', err.message);
    return cvMarkdown;
  }
}

// ── 3. Batch answer questions ────────────────────────────────────

export async function answerAllQuestions(questions, jdAnalysis, profile, cv) {
  if (!questions.length) return {};

  const c   = profile.candidate   || {};
  const qa  = profile.application_answers || {};
  const nar = profile.narrative    || {};
  const loc = profile.location     || {};
  const comp = profile.compensation || {};

  const yearsExp    = qa.years_of_experience || '8';
  const location    = c.location || `${loc.city || ''}, ${loc.country || ''}`.trim().replace(/^,\s*|,\s*$/, '');
  const visaStatus  = loc.visa_status || qa.work_authorization || 'Open to remote roles worldwide';
  const superpowers = (nar.superpowers || []).join(', ');
  const headline    = nar.headline || '';

  // Build a concise candidate summary from real profile data
  const recentRoles = cv.match(/### (.+?)\n\*\*(.+?)\*\*/g)
    ?.slice(0, 3)
    .map(m => {
      const [company, role] = m.replace(/### /, '').split('\n**');
      return `${role?.replace(/\*\*/g, '').trim()} at ${company?.split('—')[0].trim()}`;
    })
    .join(', ') || '';

  const prompt = `Answer these job application questions for ${c.full_name} applying to ${jdAnalysis.role} at ${jdAnalysis.company}.

Candidate profile:
- ${yearsExp}+ years experience in backend and mobile development
- Recent roles: ${recentRoles}
- Core strengths: ${superpowers}
- Location: ${location}
- Work preference: Remote only
- Visa/authorization: ${visaStatus}
- Target salary: ${comp.target_range || 'Negotiable'}

Company: ${jdAnalysis.company}
Mission: ${jdAnalysis.mission}
Why interesting: ${jdAnalysis.why_interesting}

CV highlights:
${cv.slice(0, 3000)}

Questions:
${questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}

Rules:
- Be specific to ${jdAnalysis.company} and their product/mission
- 2-4 sentences per answer, sound human not templated
- For yes/no work authorization questions: answer based on visa status above
- For salary questions: use ${comp.target_range || 'market rate'}
- Return ONLY valid JSON: {"question text": "answer", ...}`;

  try {
    return parseJson(await ask(prompt));
  } catch (err) {
    console.warn('Batch Q&A failed:', err.message);
    const fallback = {};
    for (const q of questions) {
      const lower = q.toLowerCase();
      if (lower.includes('authorized') || lower.includes('eligible') || lower.includes('right to work')) {
        fallback[q] = visaStatus;
      } else if (lower.includes('salary') || lower.includes('compensation')) {
        fallback[q] = comp.target_range || 'Negotiable';
      } else if (lower.includes('relocate')) {
        fallback[q] = qa.willing_to_relocate || 'No';
      } else if (lower.includes('start') || lower.includes('notice')) {
        fallback[q] = qa.start_date || 'Immediately';
      } else {
        fallback[q] = `With ${yearsExp}+ years of backend and mobile engineering experience, I am well-suited for this role at ${jdAnalysis.company}.`;
      }
    }
    return fallback;
  }
}

// ── 4. Generate cover letter ─────────────────────────────────────

export async function generateCoverLetter(jdAnalysis, profile, cv) {
  const c   = profile.candidate  || {};
  const nar = profile.narrative  || {};
  const qa  = profile.application_answers || {};

  // Use the profile cover letter as style reference if available
  const coverLetterRef = qa.cover_letter
    ? `\nStyle reference (candidate's own cover letter — use same voice):\n${qa.cover_letter.slice(0, 600)}`
    : '';

  const prompt = `Write a cover letter for ${c.full_name} applying to ${jdAnalysis.company} for ${jdAnalysis.role}.

Candidate headline: ${nar.headline || ''}
Key strengths: ${(nar.superpowers || []).slice(0, 3).join(', ')}
Location: ${c.location || 'Accra, Ghana'} — remote only
${coverLetterRef}

CV highlights:
${cv.slice(0, 3000)}

Company mission: ${jdAnalysis.mission}
Key requirements: ${jdAnalysis.key_requirements.slice(0, 4).join(', ')}

Rules:
- Start: "Dear ${jdAnalysis.company} Team,"
- 3 short paragraphs only
- Para 1: Why this specific company (their product/mission)
- Para 2: Most relevant experience from CV matching their requirements — use real company names and metrics
- Para 3: One sentence close with availability (remote, immediate start)
- No "I am passionate about" or generic phrases
- Sign off with candidate's full name
- Return ONLY the letter text`;

  try {
    return await ask(prompt);
  } catch (err) {
    console.warn('Cover letter failed:', err.message);
    return qa.cover_letter
      || `Dear ${jdAnalysis.company} Team,\n\nI am applying for the ${jdAnalysis.role} position.\n\nBest regards,\n${c.full_name}`;
  }
}

// ── Status endpoint ──────────────────────────────────────────────

export async function getLLMStatus() {
  const ollamaOk = await checkOllama();
  const geminiOk = !!(GEMINI_KEY && GEMINI_KEY !== 'your_gemini_api_key_here');

  return {
    provider: ollamaOk ? 'ollama' : geminiOk ? 'gemini' : 'none',
    ollama: { available: ollamaOk, url: OLLAMA_URL, model: OLLAMA_MODEL, fallback: OLLAMA_FALLBACK_MODEL },
    gemini: { available: geminiOk, model: GEMINI_MODEL },
  };
}
