# Requirements: Automated Job Application System

## Functional Requirements

### R1 — Job Scanning
- R1.1: System scans job portals (Greenhouse, Ashby, Lever, Wellfound) automatically
- R1.2: Scan filters: remote jobs, software engineering roles, configurable date range (default 14 days)
- R1.3: `scan_days_back` is a configurable setting stored in the database
- R1.4: Duplicate jobs are detected by company+title+url hash and skipped
- R1.5: All discovered jobs are saved to SQLite database
- R1.6: Jobs can be exported to Excel (.xlsx) with all fields

### R2 — Job Application
- R2.1: User can paste a job URL to trigger application
- R2.2: System auto-detects form type (Greenhouse, Lever, Ashby, Workday)
- R2.3: System fills application form from cv.md and profile.yml
- R2.4: System uploads tailored CV PDF
- R2.5: Auto-submit is controlled by `auto_apply_enabled` setting (default: false)
- R2.6: Application result (success/fail) is saved to database

### R3 — Web UI
- R3.1: Dashboard shows stats: total jobs, new today, applied, pending
- R3.2: Jobs list page with filters (status, source, date, score)
- R3.3: Apply page with URL input and one-click apply
- R3.4: Settings page to configure all parameters
- R3.5: UI works without any AI assistant

### R4 — Settings
- R4.1: `scan_days_back` — how many days back to scan (default: 14)
- R4.2: `scan_keywords` — list of job title keywords
- R4.3: `auto_scan_enabled` — toggle scheduled scanning
- R4.4: `auto_apply_enabled` — toggle auto-submit (default: false)
- R4.5: `min_score_to_apply` — minimum score threshold

## Non-Functional Requirements
- Runs locally on user's machine
- No external services required (except job portals)
- UI accessible at http://localhost:3000
- API at http://localhost:3001
