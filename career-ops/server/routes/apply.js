import { Router } from 'express';
import { getApplications } from '../db.js';
import { applyToJob } from '../services/applier.js';

const router = Router();

router.post('/', async (req, res) => {
  const { job_id, url } = req.body;
  if (!url) return res.status(400).json({ error: 'url required' });

  try {
    const result = await applyToJob(job_id || 'manual', url);
    if (result.skipped) return res.status(422).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/', (req, res) => {
  res.json(getApplications());
});

export default router;
