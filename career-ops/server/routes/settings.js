import { Router } from 'express';
import { getAllSettings, setSetting } from '../db.js';

const router = Router();

router.get('/', (req, res) => {
  res.json(getAllSettings());
});

router.put('/', (req, res) => {
  const updates = req.body;
  for (const [key, value] of Object.entries(updates)) {
    setSetting(key, value);
  }
  res.json({ success: true, settings: getAllSettings() });
});

export default router;
