/**
 * resume.js — Resume tailoring routes
 *
 * POST /api/resume/tailor   — analyze JD + tailor cv.md, return result + ATS score
 * POST /api/resume/download — generate PDF from tailored markdown, stream it
 */

import { Router } from 'express';
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { analyzeJD, tailorCv, isLLMAvailable } from '../services/llm.js';
import { generateTailoredPdf } from '../services/cvGenerator.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

const router = Router();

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

// ── ATS scorer ───────────────────────────────────────────────────
// Returns a breakdown of how well the CV matches the JD.
function scoreAts(cvMarkdown, jdAnalysis) {
  const cvLower = cvMarkdown.toLowerCase();
  const scores  = {};

  // 1. Required skills match
  const required = jdAnalysis.key_requirements || [];
  const reqMatched = required.filter(r => cvLower.includes(r.toLowerCase().slice(0, 20)));
  scores.required_skills = {
    matched: reqMatched,
    missing: required.filter(r => !reqMatched.includes(r)),
    score: required.length ? Math.round((reqMatched.length / required.length) * 100) : 100,
  };

  // 2. Tech stack match
  const tech = jdAnalysis.tech_stack || [];
  const techMatched = tech.filter(t => cvLower.includes(t.toLowerCase()));
  scores.tech_stack = {
    matched: techMatched,
    missing: tech.filter(t => !techMatched.includes(t)),
    score: tech.length ? Math.round((techMatched.length / tech.length) * 100) : 100,
  };

  // 3. Seniority match
  const seniority = (jdAnalysis.seniority || 'senior').toLowerCase();
  const senioritySignals = ['senior', 'staff', 'principal', 'lead', 'architect', 'head'];
  const hasSeniority = senioritySignals.some(s => cvLower.includes(s));
  scores.seniority = {
    required: seniority,
    matched: hasSeniority,
    score: hasSeniority ? 100 : 40,
  };

  // 4. Keywords density (nice-to-have)
  const niceToHave = jdAnalysis.nice_to_have || [];
  const nthMatched = niceToHave.filter(n => cvLower.includes(n.toLowerCase().slice(0, 15)));
  scores.nice_to_have = {
    matched: nthMatched,
    missing: niceToHave.filter(n => !nthMatched.includes(n)),
    score: niceToHave.length ? Math.round((nthMatched.length / niceToHave.length) * 100) : 100,
  };

  // Overall weighted score
  const overall = Math.round(
    scores.required_skills.score * 0.45 +
    scores.tech_stack.score      * 0.30 +
    scores.seniority.score       * 0.15 +
    scores.nice_to_have.score    * 0.10
  );

  return { overall, breakdown: scores };
}

// ── POST /api/resume/tailor ──────────────────────────────────────
router.post('/tailor', async (req, res) => {
  const { jd_text } = req.body;
  if (!jd_text || jd_text.trim().length < 50) {
    return res.status(400).json({ error: 'jd_text is required (min 50 chars)' });
  }

  const profile    = loadProfile();
  const cvOriginal = loadCv();

  if (!cvOriginal) {
    return res.status(500).json({ error: 'cv.md not found' });
  }

  try {
    // Step 1: Analyze JD
    const jdAnalysis = await analyzeJD(jd_text, '');

    // Step 2: Score original CV against JD
    const originalScore = scoreAts(cvOriginal, jdAnalysis);

    // Step 3: Tailor CV (if LLM available)
    let tailoredCv = cvOriginal;
    let tailoredScore = originalScore;
    const llmUsed = await isLLMAvailable();

    if (llmUsed) {
      tailoredCv    = await tailorCv(cvOriginal, jdAnalysis, profile);
      tailoredScore = scoreAts(tailoredCv, jdAnalysis);
    }

    res.json({
      success: true,
      llm_used: llmUsed,
      jd_analysis: jdAnalysis,
      original_cv: cvOriginal,
      tailored_cv: tailoredCv,
      original_score: originalScore,
      tailored_score: tailoredScore,
    });
  } catch (err) {
    console.error('Resume tailor error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/resume/download ────────────────────────────────────
router.post('/download', async (req, res) => {
  const { tailored_cv, filename } = req.body;
  if (!tailored_cv) return res.status(400).json({ error: 'tailored_cv required' });

  const tmpPath = join(ROOT, 'output', `cv-tailored-${Date.now()}.pdf`);
  try {
    await generateTailoredPdf(tailored_cv, tmpPath);
    const name = filename || 'cv-tailored.pdf';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    const { createReadStream } = await import('fs');
    const stream = createReadStream(tmpPath);
    stream.pipe(res);
    stream.on('end', () => {
      // Clean up temp file after sending
      import('fs').then(({ unlinkSync }) => { try { unlinkSync(tmpPath); } catch {} });
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
