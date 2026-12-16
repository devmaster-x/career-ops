# Tasks: Automated Job Application System

## Phase 1 — Backend Foundation

- [x] 1. Initialize server project structure
  - [x] 1.1 Create `server/` directory with Express.js setup
  - [x] 1.2 Install dependencies: express, better-sqlite3, exceljs, node-cron, cors
  - [x] 1.3 Create `server/db.js` with SQLite schema (jobs, applications, settings, scan_history)
  - [x] 1.4 Seed default settings (scan_days_back=14, keywords, etc.)

- [x] 2. Job scanning service
  - [x] 2.1 Create `server/services/scanner.js` adapting existing scan.mjs logic
  - [x] 2.2 Implement job deduplication using MD5 hash of company+title+url
  - [x] 2.3 Implement date filtering using `scan_days_back` setting
  - [x] 2.4 Create scan API route: POST /api/jobs/scan
  - [x] 2.5 Save scan results to scan_history table

- [x] 3. Excel export service
  - [x] 3.1 Create `server/services/exporter.js` using ExcelJS
  - [x] 3.2 Create export API route: GET /api/export/excel
  - [x] 3.3 Include all job fields in export sheet

- [ ] 4. Jobs CRUD API
  - [ ] 4.1 GET /api/jobs with filters (status, source, date range)
  - [ ] 4.2 GET /api/jobs/:id
  - [ ] 4.3 DELETE /api/jobs/:id
  - [ ] 4.4 GET /api/stats

- [ ] 5. Settings API
  - [ ] 5.1 GET /api/settings
  - [ ] 5.2 PUT /api/settings

## Phase 2 — Application Automation

- [ ] 6. Job applier service
  - [ ] 6.1 Create `server/services/applier.js` using Playwright
  - [ ] 6.2 Implement form type detection (Greenhouse, Lever, Ashby, Workday)
  - [ ] 6.3 Implement form field filling from cv.md + profile.yml
  - [ ] 6.4 Implement CV PDF upload
  - [ ] 6.5 Implement conditional auto-submit based on `auto_apply_enabled` setting

- [ ] 7. Apply API
  - [ ] 7.1 POST /api/apply with job URL
  - [ ] 7.2 GET /api/applications list

## Phase 3 — React UI

- [-] 8. Initialize React frontend
  - [ ] 8.1 Create `ui/` with Vite + React + TailwindCSS
  - [ ] 8.2 Setup API client (axios or fetch wrapper)
  - [ ] 8.3 Setup routing (react-router-dom)

- [ ] 9. Dashboard page
  - [ ] 9.1 Stats cards: total, new today, applied, pending
  - [ ] 9.2 Recent jobs table
  - [ ] 9.3 Scan Now button
  - [ ] 9.4 Export Excel button

- [ ] 10. Jobs list page
  - [ ] 10.1 Table with all jobs
  - [ ] 10.2 Filter by status, source, date
  - [ ] 10.3 Apply / Discard actions per row

- [ ] 11. Apply page
  - [ ] 11.1 URL input field
  - [ ] 11.2 Job preview after URL fetch
  - [ ] 11.3 Apply button with status feedback

- [ ] 12. Settings page
  - [ ] 12.1 Form for all settings (scan_days_back, keywords, toggles)
  - [ ] 12.2 Save settings to API

## Phase 4 — Integration & Polish

- [ ] 13. Scheduler
  - [ ] 13.1 Implement node-cron job using auto_scan_interval_hours setting
  - [ ] 13.2 Toggle on/off via auto_scan_enabled setting

- [x] 14. Startup script
  - [x] 14.1 Single `npm start` command that starts both server and UI
  - [x] 14.2 Update root package.json with start scripts
