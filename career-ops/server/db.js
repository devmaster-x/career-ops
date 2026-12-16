import initSqlJs from 'sql.js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(__dirname, '..', 'data', 'jobs.db');
const DATA_DIR = join(__dirname, '..', 'data');

let db;
let SQL;

export async function initDb() {
  SQL = await initSqlJs();

  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });

  if (existsSync(DB_PATH)) {
    const fileBuffer = readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS jobs (
      id          TEXT PRIMARY KEY,
      title       TEXT NOT NULL,
      company     TEXT NOT NULL,
      url         TEXT NOT NULL,
      location    TEXT,
      salary      TEXT,
      description TEXT,
      posted_date TEXT,
      source      TEXT,
      status      TEXT DEFAULT 'new',
      score       REAL,
      scanned_at  TEXT NOT NULL,
      applied_at  TEXT,
      notes       TEXT
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS applications (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id      TEXT REFERENCES jobs(id),
      applied_at  TEXT NOT NULL,
      status      TEXT,
      cv_pdf_path TEXT,
      form_data   TEXT,
      error       TEXT
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS scan_history (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      scanned_at TEXT NOT NULL,
      source     TEXT,
      jobs_found INTEGER,
      jobs_new   INTEGER
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  save();
  return db;
}

export function save() {
  if (!db) return;
  const data = db.export();
  writeFileSync(DB_PATH, Buffer.from(data));
}

export function getDb() {
  return db;
}

// --- Jobs ---

export function insertJob(job) {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO jobs (id, title, company, url, location, salary, description, posted_date, source, status, scanned_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)
  `);
  stmt.run([job.id, job.title, job.company, job.url, job.location || '', job.salary || '', job.description || '', job.posted_date || '', job.source || '', new Date().toISOString()]);
  stmt.free();
  save();
}

export function jobExists(id) {
  const stmt = db.prepare('SELECT id FROM jobs WHERE id = ?');
  const result = stmt.getAsObject([id]);
  stmt.free();
  return !!result.id;
}

export function getJobs(filters = {}) {
  let query = 'SELECT * FROM jobs WHERE 1=1';
  const params = [];
  if (filters.status) { query += ' AND status = ?'; params.push(filters.status); }
  if (filters.source) { query += ' AND source = ?'; params.push(filters.source); }
  if (filters.location) { query += ' AND location LIKE ?'; params.push(`%${filters.location}%`); }
  if (filters.search) { query += ' AND (title LIKE ? OR company LIKE ?)'; params.push(`%${filters.search}%`, `%${filters.search}%`); }
  query += ' ORDER BY scanned_at DESC';
  if (filters.limit) { query += ' LIMIT ?'; params.push(filters.limit); }

  const stmt = db.prepare(query);
  const rows = [];
  stmt.bind(params);
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

export function getJob(id) {
  const stmt = db.prepare('SELECT * FROM jobs WHERE id = ?');
  const row = stmt.getAsObject([id]);
  stmt.free();
  return row.id ? row : null;
}

export function updateJobStatus(id, status) {
  db.run('UPDATE jobs SET status = ? WHERE id = ?', [status, id]);
  save();
}

export function updateJobScore(id, score) {
  db.run('UPDATE jobs SET score = ? WHERE id = ?', [score, id]);
  save();
}

export function deleteJob(id) {
  db.run('DELETE FROM jobs WHERE id = ?', [id]);
  save();
}

// --- Applications ---

export function insertApplication(app) {
  db.run(
    'INSERT INTO applications (job_id, applied_at, status, cv_pdf_path, form_data, error) VALUES (?, ?, ?, ?, ?, ?)',
    [app.job_id, new Date().toISOString(), app.status, app.cv_pdf_path || '', JSON.stringify(app.form_data || {}), app.error || '']
  );
  save();
}

export function getApplications() {
  const stmt = db.prepare('SELECT a.*, j.title, j.company FROM applications a LEFT JOIN jobs j ON a.job_id = j.id ORDER BY a.applied_at DESC');
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

// --- Scan History ---

export function insertScanHistory(entry) {
  db.run(
    'INSERT INTO scan_history (scanned_at, source, jobs_found, jobs_new) VALUES (?, ?, ?, ?)',
    [new Date().toISOString(), entry.source || 'all', entry.jobs_found || 0, entry.jobs_new || 0]
  );
  save();
}

export function getScanHistory(limit = 20) {
  const stmt = db.prepare('SELECT * FROM scan_history ORDER BY scanned_at DESC LIMIT ?');
  const rows = [];
  stmt.bind([limit]);
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

// --- Settings ---

export function getSetting(key) {
  const stmt = db.prepare('SELECT value FROM settings WHERE key = ?');
  const row = stmt.getAsObject([key]);
  stmt.free();
  return row.value !== undefined ? JSON.parse(row.value) : null;
}

export function setSetting(key, value) {
  db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);
  save();
}

export function getAllSettings() {
  const stmt = db.prepare('SELECT key, value FROM settings');
  const result = {};
  while (stmt.step()) {
    const row = stmt.getAsObject();
    result[row.key] = JSON.parse(row.value);
  }
  stmt.free();
  return result;
}

// --- Stats ---

export function getStats() {
  const total = db.exec('SELECT COUNT(*) as count FROM jobs')[0]?.values[0][0] || 0;
  const byStatus = db.exec('SELECT status, COUNT(*) as count FROM jobs GROUP BY status');
  const today = new Date().toISOString().split('T')[0];
  const newToday = db.exec(`SELECT COUNT(*) as count FROM jobs WHERE scanned_at LIKE '${today}%'`)[0]?.values[0][0] || 0;
  const applied = db.exec("SELECT COUNT(*) as count FROM jobs WHERE status = 'applied'")[0]?.values[0][0] || 0;

  const statusMap = {};
  if (byStatus[0]) {
    byStatus[0].values.forEach(([status, count]) => { statusMap[status] = count; });
  }

  return { total, newToday, applied, byStatus: statusMap };
}
