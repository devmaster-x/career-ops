import { Router } from 'express';
import { getJobs, getJob, updateJobStatus, deleteJob, getStats, getScanHistory } from '../db.js';
import { scanJobs } from '../services/scanner.js';
import { getBestMatches, scoreAllJobs } from '../services/matcher.js';

const router = Router();

router.get('/', (req, res) => {
  const { status, source, search, limit } = req.query;
  const jobs = getJobs({ status, source, search, limit: limit ? parseInt(limit) : undefined });
  res.json(jobs);
});

router.get('/stats', (req, res) => {
  res.json(getStats());
});

router.get('/scan-history', (req, res) => {
  res.json(getScanHistory(20));
});

router.get('/matches', (req, res) => {
  const limit = req.query.limit ? parseInt(req.query.limit) : 20;
  const jobs  = getJobs({});
  const matches = getBestMatches(jobs, limit);
  res.json(matches);
});

// Returns ALL jobs with match_score + match_reasons attached, sorted by score desc
router.get('/scored', (req, res) => {
  const jobs = getJobs({});
  const scored = scoreAllJobs(jobs);
  res.json(scored);
});

router.get('/countries', (req, res) => {
  // Extract unique countries/regions from location field
  const jobs = getJobs({});
  const countries = new Set();
  for (const job of jobs) {
    if (!job.location) continue;
    const loc = job.location.trim();
    if (loc) countries.add(loc);
  }
  res.json([...countries].sort());
});

router.post('/scan', async (req, res) => {
  try {
    const result = await scanJobs();
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

router.patch('/:id/status', (req, res) => {
  const { status } = req.body;
  if (!status) return res.status(400).json({ error: 'status required' });
  updateJobStatus(req.params.id, status);
  res.json({ success: true });
});

router.delete('/:id', (req, res) => {
  deleteJob(req.params.id);
  res.json({ success: true });
});

export default router;
