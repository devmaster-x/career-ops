# Design: Automated Job Application System

## Overview

Transform career-ops from an AI-assistant-driven tool into a **standalone automated web application** with a UI dashboard. No AI chat interface required — everything controlled through a browser.

---

## High-Level Design

### System Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Web UI (React)                        │
│  Dashboard | Job List | Apply | Settings | Reports       │
└────────────────────┬────────────────────────────────────┘
                     │ HTTP REST API
┌────────────────────▼────────────────────────────────────┐
│                 API Server (Express.js)                  │
│  /api/jobs  /api/scan  /api/apply  /api/settings         │
└──────┬──────────────┬──────────────────┬────────────────┘
       │              │                  │
┌──────▼──────┐ ┌─────▼──────┐ ┌────────▼───────┐
│ Job Scanner │ │ Job Applier│ │  Excel Exporter │
│ (Playwright)│ │ (Playwright│ │  (ExcelJS)      │
└──────┬──────┘ └─────┬──────┘ └────────┬───────┘
       │              │                  │
┌──────▼──────────────▼──────────────────▼───────┐
│              SQLite Database                    │
│  jobs | applications | settings | scan_history  │
└─────────────────────────────────────────────────┘
```

### Components

| Component | Tech | Purpose |
|-----------|------|---------|
| Web UI | React + Vite + TailwindCSS | Control panel |
| API Server | Express.js | REST backend |
| Job Scanner | Playwright + existing scan.mjs logic | Scrape job portals |
| Job Applier | Playwright | Auto-fill & submit forms |
| Database | SQLite (better-sqlite3) | Persistent storage |
| Excel Export | ExcelJS | Export jobs to .xlsx |
| PDF Generator | Existing generate-pdf.mjs | Tailored CV PDFs |
| Scheduler | node-cron | Auto-scan on schedule |

### Data Flow

```
[Scan Trigger] → Scanner → Fetch Jobs → Deduplicate → Save to DB → Export Excel
[URL Paste]    → Applier → Load Page  → Fill Form   → Submit    → Update DB
[UI Action]    → API     → Process    → Return JSON → Update UI
```

---

## Low-Level Design

### Database Schema (SQLite)

```sql
-- Jobs discovered by scanner
CREATE TABLE jobs (
  id          TEXT PRIMARY KEY,  -- hash of company+role+url
  title       TEXT NOT NULL,
  company     TEXT NOT NULL,
  url         TEXT NOT NULL UNIQUE,
  location    TEXT,
  salary      TEXT,
  description TEXT,
  posted_date TEXT,
  source      TEXT,              -- greenhouse, lever, ashby, etc.
  status      TEXT DEFAULT 'new', -- new | evaluated | applied | rejected | discarded
  score       REAL,
  scanned_at  TEXT NOT NULL,
  applied_at  TEXT,
  notes       TEXT
);

-- Application attempts
CREATE TABLE applications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id      TEXT REFERENCES jobs(id),
  applied_at  TEXT NOT NULL,
  status      TEXT,              -- submitted | failed | pending
  cv_pdf_path TEXT,
  form_data   TEXT,              -- JSON of filled fields
  error       TEXT
);

-- Scan history for dedup
CREATE TABLE scan_history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  scanned_at TEXT NOT NULL,
  source     TEXT,
  jobs_found INTEGER,
  jobs_new   INTEGER
);

-- User settings
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
```

### Default Settings

```json
{
  "scan_days_back": 14,
  "scan_keywords": ["software engineer", "full stack", "backend", "frontend", "AI engineer"],
  "scan_location": "remote",
  "auto_scan_enabled": false,
  "auto_scan_interval_hours": 24,
  "min_score_to_apply": 4.0,
  "auto_apply_enabled": false
}
```

### API Endpoints

```
GET    /api/jobs              - List all jobs (with filters)
GET    /api/jobs/:id          - Get single job
POST   /api/jobs/scan         - Trigger manual scan
DELETE /api/jobs/:id          - Remove job

POST   /api/apply             - Apply to job by URL
GET    /api/applications      - List all applications

GET    /api/settings          - Get all settings
PUT    /api/settings          - Update settings

GET    /api/export/excel      - Download jobs as Excel
GET    /api/stats             - Dashboard stats
```

### Job Deduplication Logic

```js
function generateJobId(company, title, url) {
  // Normalize and hash to detect duplicates
  const normalized = `${company.toLowerCase().trim()}-${title.toLowerCase().trim()}`;
  return crypto.createHash('md5').update(normalized + url).digest('hex').slice(0, 12);
}
```

### Scanner Logic

```js
async function scanJobs(settings) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - settings.scan_days_back); // configurable

  const sources = ['greenhouse', 'ashby', 'lever', 'wellfound'];
  const allJobs = [];

  for (const source of sources) {
    const jobs = await scrapeSource(source, settings.scan_keywords, cutoffDate);
    allJobs.push(...jobs);
  }

  // Deduplicate against DB
  const newJobs = allJobs.filter(job => !db.exists(job.id));
  db.insertMany(newJobs);

  return { found: allJobs.length, new: newJobs.length };
}
```

### Auto-Apply Logic

```js
async function applyToJob(url) {
  const browser = await playwright.chromium.launch();
  const page = await browser.newPage();

  await page.goto(url);

  // Detect form type (Greenhouse, Lever, Ashby, Workday)
  const formType = await detectFormType(page);

  // Fill fields from cv.md + profile.yml
  await fillApplicationForm(page, formType, candidateData);

  // Upload CV PDF
  await uploadCV(page, cvPdfPath);

  // Submit (only if auto_apply_enabled = true)
  if (settings.auto_apply_enabled) {
    await page.click('[data-submit], button[type=submit]');
  }

  await browser.close();
}
```

### Excel Export Structure

```
Sheet: Jobs
Columns: #, Title, Company, URL, Location, Salary, Score, Status, Posted Date, Scanned Date, Notes
```

---

## Project Structure

```
career-ops/
├── server/                    # NEW: API backend
│   ├── index.js               # Express server entry
│   ├── db.js                  # SQLite setup
│   ├── routes/
│   │   ├── jobs.js
│   │   ├── apply.js
│   │   ├── settings.js
│   │   └── export.js
│   └── services/
│       ├── scanner.js         # Job scanning logic
│       ├── applier.js         # Form filling logic
│       └── exporter.js        # Excel export
├── ui/                        # NEW: React frontend
│   ├── src/
│   │   ├── pages/
│   │   │   ├── Dashboard.jsx
│   │   │   ├── Jobs.jsx
│   │   │   ├── Apply.jsx
│   │   │   └── Settings.jsx
│   │   └── components/
├── data/
│   └── jobs.db                # SQLite database
├── config/
│   └── profile.yml            # Existing user profile
├── cv.md                      # Existing CV
└── package.json               # Updated with new deps
```

---

## UI Pages

### Dashboard
- Stats: total jobs, new today, applied, pending
- Recent scan results
- Quick actions: Scan Now, Export Excel

### Jobs List
- Table with filters: status, source, score, date
- Columns: Title, Company, Score, Status, Date, Actions
- Actions: View, Apply, Discard

### Apply Page
- Paste URL input
- Preview job details
- One-click apply button
- Application status

### Settings
- `scan_days_back` (default: 14)
- Keywords list
- Auto-scan toggle + interval
- Auto-apply toggle
- Min score threshold
