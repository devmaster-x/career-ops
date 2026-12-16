import express from 'express';
import cors from 'cors';
import cron from 'node-cron';
import { seedDefaults } from './seed.js';
import { getSetting } from './db.js';
import { scanJobs } from './services/scanner.js';
import jobsRouter from './routes/jobs.js';
import applyRouter from './routes/apply.js';
import settingsRouter from './routes/settings.js';
import exportRouter from './routes/export.js';
import resumeRouter from './routes/resume.js';

const PORT = process.env.PORT || 3001;

async function start() {
  await seedDefaults();

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.use('/api/jobs', jobsRouter);
  app.use('/api/apply', applyRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/export', exportRouter);
  app.use('/api/resume', resumeRouter);

  app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

  app.get('/api/llm-status', async (req, res) => {
    try {
      const { getLLMStatus } = await import('./services/llm.js');
      res.json(await getLLMStatus());
    } catch (err) {
      res.json({ provider: 'none', error: err.message });
    }
  });

  app.listen(PORT, () => {
    console.log(`Career-Ops API running at http://localhost:${PORT}`);
  });

  // Scheduled auto-scan
  cron.schedule('0 * * * *', async () => {
    const enabled = getSetting('auto_scan_enabled');
    if (!enabled) return;
    const intervalHours = getSetting('auto_scan_interval_hours') || 24;
    console.log(`[cron] Auto-scan triggered (every ${intervalHours}h)`);
    await scanJobs();
  });
}

start().catch(console.error);
